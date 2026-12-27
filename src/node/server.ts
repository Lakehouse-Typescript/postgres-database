// The main thread of a server on Node.js. It owns the listening sockets, the
// connections and the worker threads; the server processes run in the workers
// and talk to it through shared rings and short messages.
import v8 from 'node:v8';
import net from 'node:net';
import dns from 'node:dns';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { ERRNO } from '../runtime/host.ts';
import { ringMemory, ringIn, ringOut, QUEUE, type Ring } from '../runtime/shared.ts';
import { PROC_COLS, WAKE, STATE, RUNNING, FIRST_PID, LAST_PID, newProcessIn, newProcessTable, processEnded, signalIn, slotIn } from '../runtime/shared.ts';
import type { Birth } from '../runtime/launch.ts';
import type { Role } from '../engine/run.ts';
import type { TlsReport, TlsRequest } from '../runtime/host.ts';
import { findEngine, workerArgs, type EngineSource } from './load.ts';
import { handshake } from './tls.ts';

/** What a worker is started with, and what tells a waiting one who it is. */
export interface WorkerStart { /** Descriptor for what the server prints to standard output and error, if it is not those. */ output: number | null; engine: EngineSource; procs: Int32Array; program: string; env: [string, string][]; cwd: string }

export interface ServerOptions {
  /** Path of the postgres program; its folder's neighbours are share and lib. */
  program: string;
  /** Command line, without the program name. */
  args: string[];
  /** File the threads run; the engine is next to it. */
  worker: string;
  env?: Record<string, string | undefined>;
  cwd?: string;
  /** Descriptor that gets what the server prints. */
  output?: number;
  /** Threads started ahead of the next connection. */
  spares?: number;
  /** Threads kept for later once their process has ended. */
  keep?: number;
}

const KEEP = Math.min(8, Math.max(2, os.availableParallelism()));
/** Threads that wait for this many milliseconds are let go, all but one. */
const LONG = 60_000;
const errno = (e: any): number => -(ERRNO[e?.code] ?? ERRNO.EIO);
const addressOf = (ip: string | undefined, port: number | undefined): string => (ip === undefined ? '' : `${ip} ${port ?? 0}`);

/** Puts an answer where a server process waits for it. */
const replyIn = (cell: SharedArrayBuffer) => (v: any): void => { const h = new Int32Array(cell, 0, 2), b = new TextEncoder().encode(JSON.stringify(v)); new Uint8Array(cell, 8).set(b); h[1] = b.length; Atomics.store(h, 0, 1); Atomics.notify(h, 0); };

/** A socket and the two rings that stand for it inside the server. */
class Link {
  id: number; sock: net.Socket; buf = ringMemory(true); in: Ring; out: Ring; owner: number; left: Uint8Array[] = []; closing = false; full = false; table: Int32Array; remote = ''; local = '';
  constructor(id: number, sock: net.Socket, owner: number, table: Int32Array, onGone: () => void) {
    this.id = id; this.sock = sock; this.owner = owner; this.table = table; this.onGone = onGone; this.in = ringIn(this.buf); this.out = ringOut(this.buf); this.out.ask();
    sock.setNoDelay(true); this.listen(sock);
  }
  private onGone: () => void;
  /** The handshake is on its way. */
  private busy = false;
  private readonly events: [string, (x: any) => void][] = [
    ['data', (b: Buffer) => { this.left.push(b); this.fill(); }],
    ['end', () => this.finished(1)],
    ['error', (e) => this.finished(e.code === 'ECONNRESET' || e.code === 'EPIPE' ? 2 : 1)],
    ['close', () => { this.finished(1); this.out.abandon(); this.wake(5); this.onGone(); }],
    ['drain', () => { this.full = false; this.flush(); }],
  ];
  private listen(sock: net.Socket): void { for (const [name, f] of this.events) sock.on(name, f); }
  /** From here on the connection is encrypted; the rings go on with plain text. */
  secure(request: TlsRequest, early: Uint8Array, reply: (r: TlsReport) => void): void {
    const raw = this.sock; this.full = false; this.flush(); raw.pause(); for (const [name, f] of this.events) raw.off(name, f);
    const waiting = new Uint8Array(this.in.used); this.in.read(waiting); const first = Buffer.concat([early, waiting, ...this.left]); this.left = [];
    const report = (r: TlsReport) => { reply(r); this.in.tell(true); this.wake(4); };
    if (this.over || raw.destroyed) { this.listen(raw); report({ error: { code: 0, reason: 'end of file' } }); return; }
    if (first.length) raw.unshift(first); this.busy = true;
    handshake(raw, request, (r, sock) => { this.busy = false; if (sock) this.sock = sock; this.listen(this.sock); report(r); if (this.sock.destroyed) this.events[3][1](null); });
  }
  over = 0;
  private finished(how: number): void { if (this.over === 0 || how === 2) this.over = how; this.fill(); }
  private wake(who: 4 | 5): void { const ring = who === 4 ? this.in : this.out; const s = ring.slot(who); if (s) { Atomics.add(this.table, s * PROC_COLS + WAKE, 1); Atomics.notify(this.table, s * PROC_COLS + WAKE); } }
  /** Move what arrived into the ring; the socket waits while there is no room. */
  fill(): void {
    let moved = false;
    while (this.left.length) { const b = this.left[0], n = this.in.write(b); if (n > 0) moved = true; if (n === b.length) this.left.shift(); else { this.left[0] = b.subarray(n); this.in.ask(); if (this.in.room === 0) break; } }
    if (this.left.length) this.sock.pause(); else { if (this.sock.isPaused()) this.sock.resume(); if (this.over) { this.in.end(this.over); moved = true; } }
    if (moved) this.wake(4);
  }
  /** Send what the server wrote. */
  flush(): void {
    let moved = false;
    for (;;) {
      if (this.full && !this.closing) break; const n = this.out.used;
      if (n === 0) { this.out.ask(); if (this.out.used === 0) break; this.out.asked(); continue; }
      const b = Buffer.allocUnsafe(Math.min(n, 65536)); this.out.read(b); moved = true; if (!this.sock.destroyed && !this.sock.write(b)) this.full = true;
    }
    if (moved) this.wake(5);
  }
  close(): void { if (this.closing) return; this.closing = true; this.flush(); this.out.abandon(); if (this.busy) this.sock.destroy(); else if (!this.sock.destroyed) this.sock.end(() => this.sock.destroySoon()); }
}

class Listener {
  server: net.Server; q: Int32Array; slot: number; owner: number; waiting: Link[] = []; table: Int32Array;
  constructor(server: net.Server, q: ArrayBufferLike, slot: number, owner: number, table: Int32Array) { this.server = server; this.q = new Int32Array(q); this.slot = slot; this.owner = owner; this.table = table; }
  offer(l: Link): void { this.waiting.push(l); this.push(); }
  push(): void {
    let any = false;
    while (this.waiting.length) {
      const w = Atomics.load(this.q, 1); if (w - Atomics.load(this.q, 0) >= QUEUE) break; const l = this.waiting.shift()!; const at = 16 + (w % QUEUE) * 144;
      const b = new TextEncoder().encode(JSON.stringify([l.remote, l.local])); this.q[at] = l.id; this.q[at + 1] = b.length; new Uint8Array(this.q.buffer, (at + 2) * 4, b.length).set(b); Atomics.store(this.q, 1, w + 1); any = true;
    }
    if (any) { Atomics.add(this.table, this.slot * PROC_COLS + WAKE, 1); Atomics.notify(this.table, this.slot * PROC_COLS + WAKE); }
  }
}

/** A thread and the server process it runs; pid 0 means none. */
interface Thread { worker: Worker; pid: number; slot: number; crash: any; /** Has it loaded what sessions need? */ full: boolean; /** Since when it waits. */ since: number }

export class NodeServer {
  readonly procs = newProcessTable(true);
  private readonly start: WorkerStart; private readonly options: ServerOptions;
  private segment: ArrayBufferLike | null = null;
  private readonly links = new Map<number, Link>(); private readonly listeners = new Map<number, Listener>(); private nextId = 1;
  private readonly running = new Map<number, Thread>(); private readonly spares = new Set<Thread>(); private readonly resting = new Set<Thread>();
  /** Without compiled code from an earlier run, the first thread makes it for all others. */
  private waiting = true;
  /** When a process should next leave its compiled code for later threads; there is more of it as time goes on. */
  private saveAt = 0; private saveEvery = 5000; private quiet: NodeJS.Timeout | undefined; private readonly tidying: NodeJS.Timeout;
  private first = 0; private folder = ''; private stopping = false; private code = 0; private done!: (code: number) => void;
  /** Resolves with the exit code once the server and all its workers are gone. */
  readonly ended = new Promise<number>((r) => { this.done = r; });

  constructor(options: ServerOptions) {
    this.options = options; this.procs[LAST_PID] = Number(options.env?.POSTGRES_FIRST_PID ?? process.env.POSTGRES_FIRST_PID ?? FIRST_PID);
    v8.setFlagsFromString('--expose-gc'); // for threads that wait, see thread.ts; it comes before the cache is read, which depends on the flags
    this.start = { output: options.output ?? null, engine: findEngine(path.dirname(options.worker)), procs: this.procs, program: options.program, env: Object.entries(options.env ?? process.env).filter((e) => e[1] !== undefined) as [string, string][], cwd: options.cwd ?? process.cwd() };
    const { pid, slot } = newProcessIn(this.procs, 0, process.pid); this.first = pid; this.run(pid, { slot, args: options.args, segment: null, birth: null, channel: null }); this.refill(); this.tidying = setInterval(() => this.tidy(), LONG / 4).unref();
  }
  get pid(): number { return this.first; }
  /** The postmaster changes into the active data directory before it listens. */
  get dataDir(): string { return this.folder; }
  get listening(): boolean { return this.listeners.size > 0; }
  /** Send a signal to the first process of the server. */
  signal(sig: number): void { if (sig === os.constants.signals.SIGUSR1) this.orders(); this.signalTo(this.first, sig); }
  /** Signals for single processes, which pg_ctl leaves in the data folder because the operating system can't reach a thread. */
  private orders(): void {
    if (!this.folder) return; const file = path.join(this.folder, 'kill'); let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return; }
    const [pid, sig] = text.split(' ').map(Number); if (!this.running.has(pid)) { fs.truncateSync(file); return; }
    fs.rmSync(file, { force: true }); if (sig === os.constants.signals.SIGKILL) this.kill(pid); else this.signalTo(pid, sig);
  }
  private kill(pid: number): void { const r = this.running.get(pid); if (r) { void r.worker.terminate(); Atomics.add(this.procs, r.slot * PROC_COLS + WAKE, 1); Atomics.notify(this.procs, r.slot * PROC_COLS + WAKE); } }
  private signalTo(pid: number, sig: number): void { const s = slotIn(this.procs, pid); if (s) signalIn(this.procs, s, sig); }

  private newThread(): Thread {
    const worker = new Worker(this.options.worker, { execArgv: workerArgs(), workerData: this.start, resourceLimits: { stackSizeMb: 64, maxOldGenerationSizeMb: 8192, maxYoungGenerationSizeMb: 12 }, env: this.options.env as NodeJS.ProcessEnv ?? process.env });
    const t: Thread = { worker, pid: 0, slot: 0, crash: null, full: false, since: Date.now() }; worker.unref();
    // these listeners stay: taking the last one off would stop the channel
    worker.on('message', (m) => { if (m.ready) this.ready(t, m); else if (m.done) this.over(t); else this.message(t.pid, m); });
    worker.on('error', (e) => { t.crash = e; if (t.pid) console.error(e); });
    worker.on('exit', () => { this.spares.delete(t); this.resting.delete(t); if (t.pid) this.over(t); });
    return t;
  }
  private refill(): void {
    if (this.stopping) return; if (this.waiting && !this.start.engine.cached) { setTimeout(() => this.refill(), 50).unref(); return; }
    const want = this.options.spares ?? 1; while (this.spares.size + this.resting.size < want) this.spares.add(this.newThread());
    clearTimeout(this.quiet); this.quiet = setTimeout(() => this.settle(), 300).unref();
  }
  /** When nothing has started for a moment, one thread gets ready for a session. */
  private settle(): void {
    if (this.stopping || [...this.spares].some((t) => t.full)) return; const [t] = this.spares; if (t) { t.full = true; t.worker.postMessage({ load: 1 }); }
  }
  private tidy(): void {
    const all = [...this.spares], last = all.findLast((t) => t.full); if (!last) return;
    for (const t of all) if (t !== last && this.spares.size > (this.options.spares ?? 1) && Date.now() - t.since > LONG) { this.spares.delete(t); void t.worker.terminate(); }
  }
  private run(pid: number, role: Role): void {
    const light = role.birth?.light ?? true; let t: Thread | undefined;
    // the one that worked last, so that the others get old
    for (const x of this.spares) if ((!x.full || !light) && (!t || x.full || !t.full)) t = x;
    if (t) this.spares.delete(t); else t = this.newThread(); t.pid = pid; t.slot = role.slot; t.worker.ref(); this.running.set(pid, t);
    if (pid !== this.first && Date.now() >= this.saveAt) { role.save = true; this.saveAt = Date.now() + this.saveEvery; this.saveEvery *= 6; }
    t.worker.postMessage(role); setTimeout(() => this.refill(), 5).unref();
  }
  /** A server process has ended. Its thread, if it is still there, loads a clean engine and then says that it is ready. */
  private over(t: Thread): void {
    const { pid, slot } = t; t.pid = 0; this.running.delete(pid); for (const l of [...this.links.values()]) if (l.owner === pid) l.close();
    for (const [id, l] of this.listeners) if (l.owner === pid) { l.server.close(); this.listeners.delete(id); }
    if (slotIn(this.procs, pid) === slot && this.procs[slot * PROC_COLS + STATE] === RUNNING) processEnded(this.procs, slot, t.crash ? 6 : 9);
    if (pid === this.first) { if (t.crash) this.code = 1; this.stopping = true; for (const x of this.spares) void x.worker.terminate(); this.spares.clear(); clearInterval(this.tidying); }
    t.worker.unref(); if (this.stopping) void t.worker.terminate(); else this.resting.add(t);
    if (this.stopping && this.running.size === 0) { for (const l of this.links.values()) l.sock.destroy(); this.done(this.code); }
  }
  private ready(t: Thread, m: any): void {
    if (m.saved) this.start.engine.cached = true; this.waiting = false; t.full ||= m.full; if (!this.resting.delete(t)) return;
    if (this.stopping || this.spares.size >= (this.options.keep ?? KEEP)) void t.worker.terminate(); else { t.since = Date.now(); this.spares.add(t); }
  }

  private message(from: number, m: any): void {
    if (m.data !== undefined) this.links.get(m.data)?.flush();
    else if (m.room !== undefined) this.links.get(m.room)?.fill();
    else if (m.closed !== undefined) { const l = this.links.get(m.closed); if (l && l.owner === from) l.close(); }
    else if (m.spawn !== undefined) {
      const b = m.spawn as Birth; const l = b.socket ? this.links.get(b.socket) : undefined; if (l) l.owner = b.pid;
      this.run(b.pid, { slot: b.slot, args: [`--forkchild=${b.kind}`, 'variables'], segment: this.segment, birth: b, channel: l ? { buf: l.buf, id: l.id, local: l.local, remote: l.remote } : null });
    } else if (m.accepted !== undefined) this.listeners.get(m.accepted)?.push();
    else if (m.write !== undefined) { const l = this.links.get(m.write); if (l && !l.sock.destroyed) l.sock.write(m.bytes); }
    else if (m.segment !== undefined) this.segment = m.segment;
    else if (m.unlisten !== undefined) { const l = this.listeners.get(m.unlisten); if (l) { l.server.close(); this.listeners.delete(m.unlisten); } }
    else if (m.kill !== undefined) this.kill(m.kill);
    else if (m.folder !== undefined) { if (from === this.first) this.folder = m.folder; }
    else if (m.exit !== undefined) { if (from === this.first) this.code = m.exit; }
    else if (m.tls !== undefined) { const l = this.links.get(m.tls); const reply = replyIn(m.cell); if (l) l.secure(m.request, m.early, reply); else reply({ error: { code: 0, reason: 'end of file' } }); }
    else if (m.ask !== undefined) this.answer(from, m);
  }
  private answer(from: number, m: any): void {
    const reply = replyIn(m.cell), a = m.ask;
    if (a.listen) {
      const server = net.createServer({ allowHalfOpen: true, noDelay: true }); const id = this.nextId++; const listener = new Listener(server, a.q, a.slot, a.pid, this.procs);
      server.once('error', (e) => { this.listeners.delete(id); reply(errno(e)); });
      server.on('connection', (sock) => { const l = this.link(sock, a.pid); l.remote = a.listen.path ? '' : addressOf(sock.remoteAddress, sock.remotePort); l.local = a.listen.path || addressOf(sock.localAddress, sock.localPort); listener.offer(l); });
      server.listen(a.listen.path ? { path: a.listen.path, backlog: 511 } : { host: a.listen.host, port: a.listen.port, ipv6Only: a.listen.family === 10, backlog: 511 }, () => { this.listeners.set(id, listener); const at = server.address(); server.on('error', () => {}); reply({ id, port: typeof at === 'object' && at ? at.port : 0 }); });
    } else if (a.connect !== undefined) {
      const path = a.connect[0] === '/'; const [ip, port] = a.connect.split(' '); const sock = net.connect(path ? { path: a.connect, allowHalfOpen: true } : { host: ip, port: Number(port), allowHalfOpen: true }); const bad = (e: any) => reply(errno(e)); sock.once('error', bad);
      sock.once('connect', () => { sock.off('error', bad); const l = this.link(sock, from, a.buf); l.remote = a.connect; l.local = path ? '' : addressOf(sock.localAddress, sock.localPort); reply({ id: l.id, local: l.local, remote: l.remote }); });
    } else if (a.resolve !== undefined) dns.lookup(a.resolve, { all: true }, (e, found) => reply(e ? -(e.code === 'ENOTFOUND' ? ERRNO.ENOENT : ERRNO.EAGAIN) : found.map((x) => x.address)));
    else if (a.reverse !== undefined) dns.reverse(a.reverse, (e, names) => reply(e || !names.length ? -ERRNO.ENOENT : names[0]));
    else if (a.interfaces) reply(Object.values(os.networkInterfaces()).flatMap((l) => l!.map((x) => [x.address, x.netmask])));
    else reply(-ERRNO.ENOSYS);
  }
  private link(sock: net.Socket, owner: number, buf?: ArrayBufferLike): Link { const id = this.nextId++; const l = new Link(id, sock, owner, this.procs, () => this.links.delete(id)); if (buf) { l.buf = buf; l.in = ringIn(buf); l.out = ringOut(buf); l.out.ask(); } this.links.set(id, l); return l; }
}
