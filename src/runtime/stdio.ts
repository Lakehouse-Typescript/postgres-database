// Buffered files (FILE *) and commands started through the shell.
import { Ptr, VaList, copyAs, memcpy, newBytes, cstring, latin1, fromUtf8, Struct, rawOf } from './c.ts';
import { host, ERRNO } from './host.ts';
import { open, close, read, write, lseek, bytesFrom, fds } from './io.ts';
import { set_errno } from './libc.ts';
import { format, scan, scanned } from './printf.ts';

const SIZE = 8192;
export class FILE {
  fd: number;
  $in: Ptr | null = null; $at = 0; $end = 0;
  $out: Ptr | null = null; $n = 0;
  $eof = false; $err = false; $unbuffered: boolean;
  /** A command: what it still has to read, or what it printed. */
  $command: { text: string; input: Uint8Array[] | null; output: Uint8Array; at: number; status: number } | null = null;
  constructor(fd: number, unbuffered = false) { this.fd = fd; this.$unbuffered = unbuffered; }
}
export let stdin: FILE = new FILE(0);
export function set_stdin(f: FILE): FILE { return (stdin = f); }
export let stdout: FILE = new FILE(1);
export function set_stdout(f: FILE): FILE { return (stdout = f); }
export let stderr: FILE = new FILE(2, true);
export function set_stderr(f: FILE): FILE { return (stderr = f); }

const EOF = -1;
const RDWR = 2, WRONLY = 1, CREAT = 0o100, TRUNC = 0o1000, APPEND = 0o2000;
function flagsOf(mode: string): number { const both = mode.includes('+'); return mode[0] === 'r' ? (both ? RDWR : 0) : mode[0] === 'w' ? (both ? RDWR : WRONLY) | CREAT | TRUNC : (both ? RDWR : WRONLY) | CREAT | APPEND; }
export function fopen(path: Ptr, mode: Ptr): FILE { const fd = open(path, flagsOf(cstring(mode)), 0o666); return fd < 0 ? null as any : new FILE(fd); }
export function fdopen(fd: number, _mode: Ptr): FILE { return fds[fd] ? new FILE(fd) : (set_errno(ERRNO.EBADF), null as any); }
export function freopen(path: Ptr, mode: Ptr, f: FILE): FILE { fflush(f); const fd = open(path, flagsOf(cstring(mode)), 0o666); if (fd < 0) return null as any; close(f.fd); f.fd = fd; f.$eof = f.$err = false; return f; }
export function fileno(f: FILE): number { return f.fd; }
export function setvbuf(f: FILE, _buf: Ptr, mode: number, _size: number): number { f.$unbuffered = mode !== 0; return 0; }
export function feof(f: FILE): number { return f.$eof ? 1 : 0; }
export function ferror(f: FILE): number { return f.$err ? 1 : 0; }
export function clearerr(f: FILE): void { f.$eof = f.$err = false; }

export function fflush(f: FILE): number {
  if (f === null) { fflush(stdout); return fflush(stderr); }
  if (f.$n > 0) { let at = 0; while (at < f.$n) { const r = write(f.fd, f.$out!.$add(at), f.$n - at); if (r < 0) { f.$err = true; f.$n = 0; return EOF; } at += r; } f.$n = 0; } return 0;
}
export function fclose(f: FILE): number { const r = fflush(f); return close(f.fd) < 0 ? EOF : r; }

function put(f: FILE, b: Uint8Array): boolean {
  if (f.$command?.input) { f.$command.input.push(b.slice()); return true; }
  if (f.$end > f.$at) { lseek(f.fd, f.$at - f.$end, 1); f.$at = f.$end = 0; }
  f.$out ??= newBytes(SIZE); if (f.$n + b.length > SIZE && fflush(f) !== 0) return false;
  if (b.length > SIZE) { const p = new Ptr({ u8: b } as any, 0); for (let at = 0; at < b.length; ) { const r = write(f.fd, p.$add(at), b.length - at); if (r < 0) { f.$err = true; return false; } at += r; } return true; }
  f.$out.$m.u8.set(b, f.$out.$o + f.$n); f.$n += b.length; return f.$unbuffered ? fflush(f) === 0 : true;
}
const latinBytes = (s: string): Uint8Array => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
export function fwrite(p: any, size: number, n: number, f: FILE): number { return size * n === 0 ? 0 : put(f, bytesFrom(p, size * n)) ? n : 0; }
export function fputs(s: Ptr, f: FILE): number { return put(f, latinBytes(cstring(s))) ? 1 : EOF; }
export function puts(s: Ptr): number { return put(stdout, latinBytes(`${cstring(s)}\n`)) ? 1 : EOF; }
export function fputc(c: number, f: FILE): number { return put(f, new Uint8Array([c])) ? c & 255 : EOF; }
export const putc = fputc;
export function pg_fprintf(f: FILE, fmt: Ptr | string, ...args: any[]): number { return pg_vfprintf(f, fmt, new VaList(args)); }
export function pg_vfprintf(f: FILE, fmt: Ptr | string, ap: VaList): number { const s = format(fmt, ap); return put(f, latinBytes(s)) ? s.length : -1; }
export function pg_printf(fmt: Ptr | string, ...args: any[]): number { return pg_vfprintf(stdout, fmt, new VaList(args)); }

/** More bytes in the buffer; false at the end. */
function more(f: FILE): boolean {
  if (f.$n > 0) fflush(f); f.$in ??= newBytes(SIZE);
  const c = f.$command; if (c) { const n = Math.min(SIZE, c.output.length - c.at); if (n === 0) { f.$eof = true; return false; } f.$in.$m.u8.set(c.output.subarray(c.at, c.at + n), f.$in.$o); c.at += n; f.$at = 0; f.$end = n; return true; }
  const n = read(f.fd, f.$in, SIZE); f.$at = 0; f.$end = Math.max(0, n); if (n === 0) f.$eof = true; else if (n < 0) f.$err = true; return n > 0;
}
export function fgetc(f: FILE): number { if (f.$at >= f.$end && !more(f)) return EOF; return f.$in!.$u8(f.$at++); }
export const getc = fgetc;
export function ungetc(c: number, f: FILE): number { if (f.$at > 0) f.$at--; return c; }
export function fgets(buf: Ptr, size: number, f: FILE): Ptr {
  let n = 0; while (n < size - 1) { if (f.$at >= f.$end && !more(f)) break; const c = f.$in!.$u8(f.$at++); buf.$put(n++, c); if (c === 10) break; }
  if (n === 0 || f.$err) return null as any; buf.$put(n, 0); return buf;
}
export function fread(p: any, size: number, n: number, f: FILE): number {
  const want = size * n; if (want === 0) return 0; const dst = p instanceof Ptr ? p : newBytes(want); let got = 0;
  while (got < want) { if (f.$at >= f.$end && !more(f)) break; const k = Math.min(want - got, f.$end - f.$at); dst.$m.u8.set(f.$in!.$m.u8.subarray(f.$in!.$o + f.$at, f.$in!.$o + f.$at + k), dst.$o + got); f.$at += k; got += k; }
  if (dst !== p && got > 0) { copyAs(p, 'any', dst, 'mem', got); const size0 = p instanceof Struct ? (p.constructor as any).$size : got; if (got > size0 && p.$rawSize >= got) memcpy(rawOf(p).$add(size0), dst.$add(size0), got - size0); } return Math.floor(got / size);
}
export function fseek(f: FILE, off: number, whence: number): number { fflush(f); if (whence === 1) off -= f.$end - f.$at; f.$at = f.$end = 0; f.$eof = false; return lseek(f.fd, off, whence) < 0 ? -1 : 0; }
export const fseeko = fseek;
export function ftello(f: FILE): number { const p = lseek(f.fd, 0, 1); return p < 0 ? p : p + f.$n - (f.$end - f.$at); }
export const ftell = ftello;
export function fscanf(f: FILE, fmt: Ptr | string, ...out: any[]): number {
  let s = ''; for (;;) { if (f.$at < f.$end) { s += latin1(f.$in!.$m.u8, f.$in!.$o + f.$at, f.$in!.$o + f.$end); f.$at = f.$end; } if (!more(f)) break; }
  const r = scan(s, fmt, out); if (scanned < s.length) fseek(f, scanned - s.length, 1); return r;
}

// ---------------------------------------------------------------- commands

export function popen(command: Ptr, mode: Ptr): FILE {
  if (!host.run) { set_errno(ERRNO.ENOSYS); return null as any; } const f = new FILE(-1); const text = fromUtf8(command);
  if (cstring(mode)[0] === 'r') { const r = host.run(text, null, true); f.$command = { text, input: null, output: r.output, at: 0, status: r.status }; } else f.$command = { text, input: [], output: new Uint8Array(0), at: 0, status: 0 };
  return f;
}
export function pclose(f: FILE): number {
  const c = f.$command!; if (c.input === null) return c.status; let n = 0; for (const b of c.input) n += b.length; const all = new Uint8Array(n); n = 0; for (const b of c.input) { all.set(b, n); n += b.length; } return host.run!(c.text, all, false).status;
}
export function system(command: Ptr): number { if (!host.run) { set_errno(ERRNO.ENOSYS); return -1; } return host.run(fromUtf8(command), null, false).status; }
