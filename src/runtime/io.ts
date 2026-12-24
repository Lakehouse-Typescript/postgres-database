// Files, pipes and sockets under their C names, over the Host's file system and
// rings of shared memory. Paths and file contents are bytes; errors go to errno.
import { host, ERRNO, type FileStat, type TlsReport, type TlsRequest } from './host.ts';
import { elemAt, Ptr, newBytes, fromUtf8, utf8, cstring, copyAs, forgetObjects, memcpy, type Arr } from './c.ts';
import { set_errno, strlen } from './libc.ts';
import { wakeCount, sleep, runSignals, PID, WAKE, STATE, PROC_COLS, RUNNING, getpid } from './process.ts';
import type { dirent, iovec, pollfd, stat_ } from '../include/system.ts';
import { dirent as Dirent } from '../include/system.ts';

/** Negative results are errno values, as the kernel reports them. */
const done = (r: number): number => { if (r < 0) { set_errno(-r); return -1; } return r; };
const fail = (e: keyof typeof ERRNO | number): number => { set_errno(typeof e === 'number' ? e : ERRNO[e]); return -1; };

export { Ring, ringIn, ringOut, QUEUE, type Channel } from './shared.ts';
import { ringMemory, QUEUE, Ring, ringIn, ringOut, type Channel } from './shared.ts';
const isShared = (): boolean => typeof SharedArrayBuffer !== 'undefined' && (host === null || !host.alone);
export const newChannelBuffer = (): ArrayBufferLike => ringMemory(isShared());
export const shareable = (n: number): ArrayBufferLike => (isShared() ? new SharedArrayBuffer(n) : new ArrayBuffer(n));

function wakeSlot(slot: number): void { const t = host.procs; const i = slot * PROC_COLS + WAKE; Atomics.add(t, i, 1); Atomics.notify(t, i); }

// ---------------------------------------------------------------- descriptors

export type Fd =
  | { kind: 'file'; h: number; refs: number; path: string; pos: number; append: boolean }
  | { kind: 'std'; n: number; refs: number }
  | { kind: 'pipe'; end: 0 | 1; buf: ArrayBufferLike; ring: Ring; owner: number; ownerSlot: number; refs: number }
  | { kind: 'socket'; ch: Channel | null; in: Ring; out: Ring; refs: number; family: number; closing?: boolean; opts: Map<number, number> }
  | { kind: 'listen'; q: Int32Array | null; id: number; family: number; path: string; host: string; port: number; refs: number; opts: Map<number, number> };
export const fds: (Fd | undefined)[] = [{ kind: 'std', n: 0, refs: 1 }, { kind: 'std', n: 1, refs: 1 }, { kind: 'std', n: 2, refs: 1 }];
export function addFd(f: Fd, from = 3): number { let i = from; while (fds[i] !== undefined) i++; fds[i] = f; return i; }
const fileOf = (fd: number): number => { const f = fds[fd]; return f && f.kind === 'file' ? f.h : -ERRNO.EBADF; };

let mask = 0o22;
export function umask(m: number): number { const old = mask; mask = m & 0o777; return old; }
/** A C path as text, made absolute. */
export function pathOf(p: Ptr | string): string { const s = typeof p === 'string' ? p : fromUtf8(p); return s === '' || s[0] === '/' || /^[a-z]:/i.test(s) ? s : `${host.cwd}/${s}`; }
export function chdir(p: Ptr): number { const path = pathOf(p); const s = host.fs.stat(path); if (typeof s === 'number') return done(s); if ((s.mode & 0o170000) !== 0o040000) return fail('ENOTDIR'); host.cwd = path; if (!host.alone) host.post({ folder: path }); return 0; }
export function getcwd(buf: Ptr, size: number): Ptr { const s = utf8(host.cwd); const n = strlen(s); if (n + 1 > size) { set_errno(ERRNO.ERANGE); return null as any; } memcpy(buf, s, n + 1); return buf; }

const O_APPEND = 0o2000;
export function open(path: Ptr, flags: number, mode = 0): number {
  const p = pathOf(path); if (p === '') return fail('ENOENT'); const h = host.fs.open(p, flags, mode & ~mask); return h < 0 ? done(h) : addFd({ kind: 'file', h, refs: 1, path: p, pos: 0, append: (flags & O_APPEND) !== 0 });
}
export function close(fd: number): number {
  const f = fds[fd]; if (!f) return fail('EBADF'); fds[fd] = undefined; if (--f.refs > 0) return 0;
  if (f.kind === 'file') return done(host.fs.close(f.h));
  if (f.kind === 'pipe') { if (f.end === 1 && f.owner === getpid()) { f.ring.end(); const s = f.ring.slot(4); if (s) wakeSlot(s); } else if (f.end === 0) f.ring.abandon(); }
  if (f.kind === 'socket' && f.ch) { f.out.end(); host.post({ closed: f.ch.id }); }
  if (f.kind === 'listen' && f.q) host.post({ unlisten: f.id });
  return 0;
}
export function dup(fd: number): number { const f = fds[fd]; if (!f) return fail('EBADF'); f.refs++; return addFd(f); }
export function dup2(from: number, to: number): number { const f = fds[from]; if (!f) return fail('EBADF'); if (from === to) return to; if (fds[to]) close(to); f.refs++; fds[to] = f; return to; }

/** Run f on n bytes that end up in x, whatever x points at. */
function into(x: any, n: number, f: (b: Uint8Array) => number): number { if (x instanceof Ptr) { forgetObjects(x, n); return f(x.$m.u8.subarray(x.$o, x.$o + n)); } const t = newBytes(n); const r = f(t.$bytes(n)); if (r > 0) copyAs(x, 'any', t, 'mem', r); return r; }
export function bytesFrom(x: any, n: number): Uint8Array { if (x instanceof Ptr) return x.$m.u8.subarray(x.$o, x.$o + n); const t = newBytes(n); copyAs(t, 'mem', x, 'any', n); return t.$bytes(n); }

const EOF_ON_EXIT = (f: { owner: number; ownerSlot: number }): boolean => { const t = host.procs; return t[f.ownerSlot * PROC_COLS + PID] !== f.owner || t[f.ownerSlot * PROC_COLS + STATE] !== RUNNING; };
let typedIn: Uint8Array | null = null;
export function read(fd: number, buf: any, n: number): number {
  const f = fds[fd]; if (!f) return fail('EBADF');
  if (f.kind === 'file') { const r = into(buf, n, (b) => host.fs.read(f.h, b, f.pos)); if (r > 0) f.pos += r; return done(r); }
  if (f.kind === 'pipe') return into(buf, n, (b) => { const r = f.ring.read(b); return r > 0 || f.ring.ended || EOF_ON_EXIT(f) ? r : fail('EAGAIN'); });
  if (f.kind === 'std' && f.n === 0) return into(buf, n, (b) => { if (typedIn === null || typedIn.length === 0) typedIn = host.input(); if (typedIn === null) return 0; const k = Math.min(b.length, typedIn.length); b.set(typedIn.subarray(0, k)); typedIn = typedIn.subarray(k); return k; });
  if (f.kind === 'socket') return recv(fd, buf, n, 0);
  return fail('EBADF');
}
export function write(fd: number, buf: any, n: number): number {
  const f = fds[fd]; if (!f) return fail('EBADF'); const b = bytesFrom(buf, n);
  if (f.kind === 'file') { if (f.append) f.pos = host.fs.size(f.h); const r = host.fs.write(f.h, b, f.pos); if (r > 0) f.pos += r; return done(r); }
  if (f.kind === 'std') { host.print(f.n, b.slice()); return n; }
  if (f.kind === 'pipe') { const r = writePipe(f.ring, b); const s = f.ring.slot(4); if (r > 0 && s) wakeSlot(s); return r > 0 || n === 0 ? r : fail('EAGAIN'); }
  if (f.kind === 'socket') return send(fd, buf, n, 0);
  return fail('EBADF');
}
export function pread(fd: number, buf: any, n: number, pos: number): number { const h = fileOf(fd); if (h < 0) return done(h); return done(into(buf, n, (b) => host.fs.read(h, b, pos))); }
export function pwrite(fd: number, buf: any, n: number, pos: number): number { const h = fileOf(fd); return h < 0 ? done(h) : done(host.fs.write(h, bytesFrom(buf, n), pos)); }
export function pg_preadv(fd: number, iov: iovec, count: number, pos: number): number { let sum = 0; for (let i = 0; i < count; i++) { const v = elemAt(iov, i); const r = pread(fd, v.iov_base, v.iov_len, pos + sum); if (r < 0) return sum || -1; sum += r; if (r < v.iov_len) break; } return sum; }
export function pg_pwritev(fd: number, iov: iovec, count: number, pos: number): number { let sum = 0; for (let i = 0; i < count; i++) { const v = elemAt(iov, i); const r = pwrite(fd, v.iov_base, v.iov_len, pos + sum); if (r < 0) return sum || -1; sum += r; if (r < v.iov_len) break; } return sum; }
export const preadv = pg_preadv, pwritev = pg_pwritev;
export function lseek(fd: number, off: number, whence: number): number { const f = fds[fd]; if (!f) return fail('EBADF'); if (f.kind !== 'file') return fail('ESPIPE'); if (whence === 2) { const s = host.fs.size(f.h); if (s < 0) return done(s); off += s; } else if (whence === 1) off += f.pos; if (off < 0) return fail('EINVAL'); f.pos = off; return off; }
export function ftruncate(fd: number, size: number): number { const h = fileOf(fd); return h < 0 ? done(h) : done(host.fs.truncate(h, size)); }
export function truncate(path: Ptr, size: number): number { const h = host.fs.open(pathOf(path), 1, 0); if (h < 0) return done(h); const r = host.fs.truncate(h, size); host.fs.close(h); return done(r); }
export function fsync(fd: number): number { const h = fileOf(fd); return h < 0 ? done(h) : done(host.fs.sync(h)); }
export const fdatasync = fsync;
/** Asking the system to start writing early is only a hint. */
export function pg_flush_data(_fd: number, _off: number, _n: number): void {}
export function fcntl(fd: number, _cmd: number, _arg?: any): number { return fds[fd] ? 0 : fail('EBADF'); }
export function pg_set_noblock(fd: number): boolean { return fds[fd] !== undefined; }
export function ioctl(): number { return fail('ENOSYS'); }
export function isatty(_fd: number): number { return 0; }

const time_ = (t: { tv_sec: number; tv_nsec: number }, ms: number): void => { t.tv_sec = Math.floor(ms / 1000); t.tv_nsec = Math.floor((ms - t.tv_sec * 1000) * 1e6); };
function fill(st: stat_, s: FileStat | number): number { if (typeof s === 'number') return done(s); st.st_mode = s.mode; st.st_size = s.size; st.st_ino = s.ino; st.st_dev = s.dev; st.st_nlink = s.nlink; st.st_uid = s.uid; st.st_gid = s.gid; st.st_blksize = 4096; st.st_blocks = Math.ceil(s.size / 512); time_(st.st_atim, s.atimeMs); time_(st.st_mtim, s.mtimeMs); time_(st.st_ctim, s.ctimeMs); return 0; }
/** Loadable modules are part of the program; their files exist for whoever asks. */
export const modules = new Map<string, any>();
export function moduleAt(path: string): string | null { const m = /\/lib(?:\/postgresql)?\/([\w-]+)\.so$/.exec(path); return m && modules.has(m[1]) ? m[1] : null; }
const moduleStat = (name: string): FileStat => ({ mode: 0o100755, size: 0, ino: 1000 + [...modules.keys()].indexOf(name), dev: 999, nlink: 1, uid: 0, gid: 0, atimeMs: 0, mtimeMs: 0, ctimeMs: 0 });
function look(path: Ptr): FileStat | number { const p = pathOf(path); const m = moduleAt(p); return m === null ? host.fs.stat(p) : moduleStat(m); }
export function stat(path: Ptr, st: stat_): number { return fill(st, look(path)); }
export function lstat(path: Ptr, st: stat_): number { return fill(st, host.fs.lstat(pathOf(path))); }
export function fstat(fd: number, st: stat_): number { const f = fds[fd]; if (f?.kind === 'std') { st.st_mode = 0o020620; return 0; } const h = fileOf(fd); return h < 0 ? done(h) : fill(st, host.fs.fstat(h)); }
export function access(path: Ptr, _mode: number): number { const s = look(path); return typeof s === 'number' ? done(s) : 0; }
export function mkdir(path: Ptr, mode: number): number { return done(host.fs.mkdir(pathOf(path), mode & ~mask)); }
export function rmdir(path: Ptr): number { return done(host.fs.rmdir(pathOf(path))); }
export function unlink(path: Ptr): number { return done(host.fs.unlink(pathOf(path))); }
export function rename(a: Ptr, b: Ptr): number { return done(host.fs.rename(pathOf(a), pathOf(b))); }
export function link(a: Ptr, b: Ptr): number { return done(host.fs.link(pathOf(a), pathOf(b))); }
export function symlink(target: Ptr, path: Ptr): number { return done(host.fs.symlink(fromUtf8(target), pathOf(path))); }
export function readlink(path: Ptr, buf: Ptr, size: number): number { const r = host.fs.readlink(pathOf(path)); if (typeof r === 'number') return done(r); const b = utf8(r); const n = Math.min(size, strlen(b)); memcpy(buf, b, n); return n; }
export function chmod(path: Ptr, mode: number): number { return done(host.fs.chmod(pathOf(path), mode)); }
export function chown(_path: Ptr, _uid: number, _gid: number): number { return 0; }
export function utime(path: Ptr, _t: any): number { return done(host.fs.touch(pathOf(path))); }

export interface Dir { names: { name: string; type: string }[]; i: number; entry: dirent }
/** The folder of the modules is there even when nobody made one. */
const isLibrary = (p: string): boolean => { const top = host.program.replace(/\/[^/]*\/[^/]*$/, ""); return p === `${top}/lib` || p === `${top}/lib/postgresql`; };
export function opendir(path: Ptr): any { const p = pathOf(path); let r = host.fs.readdir(p); if (r === -ERRNO.ENOENT && isLibrary(p)) r = [...modules.keys()].map((n) => ({ name: `${n}.so`, type: 'file' as const })); if (typeof r === 'number') { done(r); return null; } return { names: [{ name: '.', type: 'dir' }, { name: '..', type: 'dir' }, ...r], i: 0, entry: new Dirent() }; }
export function readdir(d: Dir): dirent { const e = d.names[d.i++]; if (!e) return null as any; const b = utf8(e.name); memcpy(d.entry.d_name, b, strlen(b) + 1); d.entry.d_type = e.type === 'dir' ? 4 : e.type === 'file' ? 8 : e.type === 'link' ? 10 : 0; return d.entry; }
export function closedir(_d: Dir): number { return 0; }

// ---------------------------------------------------------------- pipes

export function pipe(out: Arr<number>): number {
  const buf = shareable(64 + 65536); const ring = new Ring(buf, 0, 64, 65536); const owner = getpid(), ownerSlot = host.slot; ring.setSlot(4, ownerSlot);
  out[0] = addFd({ kind: 'pipe', end: 0, buf, ring, owner, ownerSlot, refs: 1 }); out[1] = addFd({ kind: 'pipe', end: 1, buf, ring, owner, ownerSlot, refs: 1 }); return 0;
}

/** A pipe that came from the parent. */
export function adoptPipe(p: { end: 0 | 1; buf: ArrayBufferLike; owner: number; ownerSlot: number }): Fd { return { kind: 'pipe', ring: new Ring(p.buf, 0, 64, 65536), refs: 1, ...p }; }
/** Several processes may write to one pipe; each block stays in one piece, and waits for room. */
function writePipe(ring: Ring, b: Uint8Array): number {
  const h = ring.h, lock = ring.base + 7; while (Atomics.compareExchange(h, lock, 0, 1) !== 0) Atomics.wait(h, lock, 1, 1);
  try { while (ring.room < b.length) { if (ring.abandoned || h.buffer instanceof ArrayBuffer) return 0; const s = ring.slot(4); if (s) wakeSlot(s); Atomics.wait(h, ring.base, Atomics.load(h, ring.base), 5); } return ring.write(b); } finally { Atomics.store(h, lock, 0); Atomics.notify(h, lock); }
}

// ---------------------------------------------------------------- waiting

const POLLIN = 1, POLLOUT = 4, POLLHUP = 16, POLLNVAL = 32, POLLRDHUP = 8192;
function readiness(f: Fd | undefined, want: number): number {
  if (!f) return POLLNVAL; let r = 0;
  switch (f.kind) {
    case 'file': case 'std': return want & (POLLIN | POLLOUT);
    case 'pipe': if (f.end === 0) { if (f.owner !== getpid()) f.ring.setSlot(4, host.slot); if (f.ring.used > 0) r |= POLLIN; else if (f.ring.ended || EOF_ON_EXIT(f)) r |= POLLHUP; } else r |= POLLOUT; return r & (want | POLLHUP);
    case 'socket': { if (!f.ch) return POLLHUP; if (f.in.used > 0 || f.in.ended || f.in.news) r |= POLLIN; if (f.in.ended) r |= POLLRDHUP; if (f.out.room > 0 || f.out.abandoned) r |= POLLOUT; return r & want; }
    case 'listen': return f.q && Atomics.load(f.q, 1) !== Atomics.load(f.q, 0) ? want & POLLIN : 0;
  }
}
export function poll(list: pollfd, n: number, timeout: number): number {
  const all: pollfd[] = []; for (let i = 0; i < n; i++) all.push(elemAt(list, i)); const end = timeout < 0 ? Infinity : performance.now() + timeout;
  for (;;) {
    const seen = wakeCount(); if (runSignals()) return fail('EINTR');
    let hits = 0; for (let i = 0; i < n; i++) { const p = all[i]; p.revents = p.fd < 0 ? 0 : readiness(fds[p.fd], p.events); if (p.revents !== 0) hits++; }
    if (hits > 0) return hits; const left = end - performance.now(); if (left <= 0) return 0; sleep(seen, left === Infinity ? -1 : left);
  }
}

// ---------------------------------------------------------------- sockets

/** "1.2.3.4 5432", "::1 5432" or "/tmp/.s.PGSQL.5432" to and from the bytes of a socket address. */
export function putAddress(p: Ptr, text: string): number {
  const m = p.$m, o = p.$o; m.u8.fill(0, o, o + 28);
  if (text[0] === '/' || text === '') { m.setU16(o, 1); const b = utf8(text); const n = strlen(b); m.u8.fill(0, o, o + 110); m.setU16(o, 1); for (let i = 0; i < n && i < 107; i++) m.u8[o + 2 + i] = b.$u8(i); return n ? 3 + n : 2; }
  const [ip, port] = text.split(' '); const po = Number(port); const v6 = ip.includes(':'); m.setU16(o, v6 ? 10 : 2); m.u8[o + 2] = po >> 8; m.u8[o + 3] = po & 255;
  if (!v6) { ip.split('.').forEach((x, i) => { m.u8[o + 4 + i] = Number(x); }); return 16; }
  parseIp6(ip).forEach((x, i) => { m.u8[o + 8 + i] = x; }); return 28;
}
export function parseIp6(s: string): number[] {
  s = s.replace(/%.*/, ''); const v4 = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s); if (v4) s = `${v4[1]}${((+v4[2] << 8) | +v4[3]).toString(16)}:${((+v4[4] << 8) | +v4[5]).toString(16)}`;
  const [a, b] = s.split('::'); const head = a ? a.split(':') : [], tail = b ? b.split(':') : []; const mid = b === undefined ? [] : new Array(8 - head.length - tail.length).fill('0'); return [...head, ...mid, ...tail].flatMap((x) => { const n = parseInt(x, 16); return [n >> 8, n & 255]; });
}
export function formatIp6(b: ArrayLike<number>): string {
  const w: number[] = []; for (let i = 0; i < 16; i += 2) w.push((b[i] << 8) | b[i + 1]); let best = -1, len = 0; for (let i = 0; i < 8; ) { let j = i; while (j < 8 && w[j] === 0) j++; if (j - i > len && j - i > 1) { best = i; len = j - i; } i = Math.max(j, i + 1); }
  if (w.slice(0, 5).every((x) => x === 0) && w[5] === 0xffff) return `::ffff:${b[12]}.${b[13]}.${b[14]}.${b[15]}`;
  const h = w.map((x) => x.toString(16)); return best < 0 ? h.join(':') : `${h.slice(0, best).join(':')}::${h.slice(best + len).join(':')}`;
}
/** One to four numbers in decimal, octal or hexadecimal; the last one fills the rest. */
export function inet_aton(text: Ptr, to: Ptr): number {
  const parts = cstring(text).trim().split('.'); if (parts.length > 4 || parts.some((x) => !/^(0x[0-9a-f]+|0[0-7]*|[1-9]\d*)$/i.test(x))) return 0; const n = parts.map((x) => (/^0[0-7]+$/.test(x) ? parseInt(x, 8) : Number(x))); const last = n.pop()!;
  if (n.some((x) => x > 255) || last >= 256 ** (4 - n.length)) return 0; for (let i = 0; i < 4; i++) to.$m.u8[to.$o + i] = i < n.length ? n[i] : Math.floor(last / 256 ** (3 - i)) & 255; return 1;
}
export function inet_pton(family: number, text: Ptr, to: Ptr): number {
  const s = cstring(text); let b: number[];
  if (family === 2) { if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return 0; b = s.split('.').map(Number); if (b.some((x) => x > 255)) return 0; } else { if (!/^[0-9a-f:.]+$/i.test(s) || !s.includes(':') || /:::|::.*::|[0-9a-f]{5}/i.test(s)) return 0; b = parseIp6(s); if (b.length !== 16) return 0; }
  to.$m.u8.set(b, to.$o); return 1;
}
/** Text of the socket address at p. */
export function addressText(p: Ptr): string { const m = p.$m, o = p.$o; const fam = m.getU16(o); if (fam === 1) return fromUtf8(p.$add(2)); const port = (m.u8[o + 2] << 8) | m.u8[o + 3]; return fam === 2 ? `${m.u8[o + 4]}.${m.u8[o + 5]}.${m.u8[o + 6]}.${m.u8[o + 7]} ${port}` : `${formatIp6(m.u8.subarray(o + 8, o + 24))} ${port}`; }
const sa = (x: any): Ptr => { const p = x instanceof Ptr ? x : (x.__sockaddr__ ?? x); return p instanceof Ptr ? p : (p as any).$raw; };

/** Ask the main thread and wait for its answer. Negative numbers are errors. */
export function ask(request: any): any {
  if (host.alone) return -ERRNO.ENOSYS; const cell = new SharedArrayBuffer(8 + 65536); const h = new Int32Array(cell, 0, 2); host.post({ ask: request, cell });
  while (Atomics.load(h, 0) === 0) Atomics.wait(h, 0, 0); return JSON.parse(new TextDecoder().decode(new Uint8Array(cell, 8, h[1]).slice()));
}
/** Have the main thread encrypt a connection from here on. early is what came in already. The socket becomes readable when the result is there. */
export function startTls(fd: number, request: TlsRequest, early: Uint8Array): (() => TlsReport | null) | null {
  const f = fds[fd]; if (!f || f.kind !== 'socket' || !f.ch || !f.ch.buf || host.alone) return null;
  const cell = new SharedArrayBuffer(8 + 262144); const h = new Int32Array(cell, 0, 2); host.post({ tls: f.ch.id, request, early, cell });
  return () => { if (Atomics.load(h, 0) === 0) return null; f.in.tell(false); return JSON.parse(new TextDecoder().decode(new Uint8Array(cell, 8, h[1]).slice())); };
}
export function socket(family: number, _type: number, _proto: number): number { return addFd({ kind: 'listen', q: null, id: 0, family, path: '', host: '', port: 0, refs: 1, opts: new Map() }); }
const listening = (fd: number): Extract<Fd, { kind: 'listen' }> | null => { const f = fds[fd]; return f && f.kind === 'listen' ? f : null; };
export function bind(fd: number, addr: any, _len: number): number { const f = listening(fd); if (!f) return fail('EBADF'); const t = addressText(sa(addr)); if (f.family === 1) f.path = pathOf(t); else { const [h, p] = t.split(' '); f.host = h; f.port = Number(p); } return start(f); }
/** Address and backlog go to the main thread together; errors belong to bind. */
function start(f: Extract<Fd, { kind: 'listen' }>): number { const q = shareable(4096); const r = ask({ listen: { path: f.path, host: f.host, port: f.port, family: f.family }, q, slot: host.slot, pid: getpid() }); if (typeof r === 'number') return done(r); f.id = r.id; if (r.port) f.port = r.port; f.q = new Int32Array(q); return 0; }
export function listen(fd: number, _backlog: number): number { return listening(fd) ? 0 : fail('EBADF'); }
/** A row of the accept queue is 1 KB: connection id and the two addresses. */
export function accept(fd: number, addr: any, len: any): number {
  const f = listening(fd); if (!f?.q) return fail('EBADF'); const r = Atomics.load(f.q, 0); if (r === Atomics.load(f.q, 1)) return fail('EAGAIN'); const at = 16 + (r % QUEUE) * 144; const id = f.q[at], n = f.q[at + 1]; const [remote, local] = JSON.parse(new TextDecoder().decode(new Uint8Array(f.q.buffer, (at + 2) * 4, n).slice())); Atomics.store(f.q, 0, r + 1); host.post({ accepted: f.id });
  if (addr) { const k = putAddress(sa(addr), remote); if (len) len[0] = k; } const none = new Ring(new ArrayBuffer(64), 0, 64, 0); return addFd({ kind: 'socket', ch: { buf: null as any, id, local, remote }, in: none, out: none, refs: 1, family: f.family, opts: new Map() });
}
export function connect(fd: number, addr: any, _len: number): number {
  const f = listening(fd); if (!f) return fail('EBADF'); const buf = newChannelBuffer(); const inn = ringIn(buf), out = ringOut(buf); inn.setSlot(4, host.slot); out.setSlot(5, host.slot); const r = ask({ connect: addressText(sa(addr)), buf });
  if (typeof r === 'number') return done(r); const old = f.refs; fds[fd] = { kind: 'socket', ch: { buf, id: r.id, local: r.local, remote: r.remote }, in: inn, out, refs: old, family: f.family, opts: f.opts }; return 0;
}
/** Make a connection that the main thread already holds usable as fd. */
export function adoptSocket(ch: Channel): Fd { const inn = ringIn(ch.buf), out = ringOut(ch.buf); inn.setSlot(4, host.slot); out.setSlot(5, host.slot); return { kind: 'socket', ch, in: inn, out, refs: 1, family: ch.remote.includes(':') ? 10 : ch.remote.includes('.') && ch.remote[0] !== '/' ? 2 : 1, opts: new Map() }; }
export function recv(fd: number, buf: any, n: number, flags: number): number {
  const f = fds[fd]; if (!f || f.kind !== 'socket') return fail('EBADF'); const r = into(buf, n, (b) => f.in.read(b, (flags & 2) !== 0));
  if (r > 0) { if (f.ch && f.in.used <= f.in.size / 2 && f.in.asked()) host.post({ room: f.ch.id }); return r; } if (f.in.ended === 2) return fail('ECONNRESET'); return f.in.ended ? 0 : fail('EAGAIN');
}
export function send(fd: number, buf: any, n: number, _flags: number): number {
  const f = fds[fd]; if (!f || f.kind !== 'socket' || !f.ch) return fail('EBADF'); const b = bytesFrom(buf, n);
  if (!f.ch.buf) { host.post({ write: f.ch.id, bytes: b.slice() }); return n; } if (f.out.abandoned) return fail('EPIPE'); const r = f.out.write(b);
  if (r > 0 && f.out.asked()) host.post({ data: f.ch.id }); return r > 0 ? r : fail('EAGAIN');
}
export function getsockname(fd: number, addr: any, len: any): number { const f = fds[fd]; if (f?.kind === 'socket' && f.ch) { len[0] = putAddress(sa(addr), f.ch.local); return 0; } if (f?.kind === 'listen') { len[0] = putAddress(sa(addr), f.path || `${f.host} ${f.port}`); return 0; } return fail('EBADF'); }
const optKey = (level: number, name: number) => level * 1000 + name;
export function setsockopt(fd: number, level: number, name: number, val: any, _len: number): number { const f = fds[fd]; if (!f || (f.kind !== 'socket' && f.kind !== 'listen')) return fail('EBADF'); f.opts.set(optKey(level, name), val instanceof Ptr ? val.$m.getI32(val.$o) : val[0]); return 0; }
const OPT_DEFAULT = new Map([[optKey(6, 4), 7200], [optKey(6, 5), 75], [optKey(6, 6), 9], [optKey(6, 18), 0]]);
export function getsockopt(fd: number, level: number, name: number, val: any, len: any): number { const f = fds[fd]; if (!f || (f.kind !== 'socket' && f.kind !== 'listen')) return fail('EBADF'); const v = f.opts.get(optKey(level, name)) ?? OPT_DEFAULT.get(optKey(level, name)) ?? 0; if (val instanceof Ptr) val.$m.setI32(val.$o, v); else val[0] = v; if (len) len[0] = 4; return 0; }
export function getpeereid(_fd: number, uid: Arr<number>, gid: Arr<number>): number { uid[0] = host.uid; gid[0] = host.uid; return 0; }

