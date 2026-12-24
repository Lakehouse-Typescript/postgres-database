// Memory that the threads of one server share: the table of processes and the
// rings that connections are made of. It depends on nothing else, so the main
// thread can use it without the engine.

// ---------------------------------------------------------------- process table

/** Columns of the process table. */
export const PID = 0, WAKE = 1, SIGNALS = 2, STATE = 3, STATUS = 4, PARENT = 5, SENDER = 6, PROC_COLS = 8;
/** Values of STATE. */
export const FREE = 0, RUNNING = 1, EXITED = 2;
/** The first row holds shared counters: [0] last process id used, [1] set while a message to the main thread is on its way. */
export const LAST_PID = 0, MAIN_WAKE = 1;
/** Server processes are threads. Their numbers start above any that the operating system gives, so that a kill command cannot hit another program. */
export const FIRST_PID = 1 << 22;
export const MAX_PROCS = 2048;

const SIGCHLD = 17;

const at = (slot: number, col: number): number => slot * PROC_COLS + col;
export const newProcessTable = (shared: boolean, rows = MAX_PROCS): Int32Array => { const n = rows * PROC_COLS * 4; return new Int32Array(shared ? new SharedArrayBuffer(n) : new ArrayBuffer(n)); };
/** The rows are taken in turn: one that was just left stays empty for a while, and the number of a process says where to look first. */
const rowsOf = (t: Int32Array): number => t.length / PROC_COLS - 1;
export function slotIn(t: Int32Array, pid: number): number { for (let i = 0, n = rowsOf(t); i < n; i++) { const s = 1 + (pid + i) % n; if (t[at(s, PID)] === pid && t[at(s, STATE)] !== FREE) return s; } return 0; }
/** The number goes first. What still arrives about the old process must not hit the next one in this row. */
export function freeRow(t: Int32Array, slot: number): void { Atomics.store(t, at(slot, PID), 0); Atomics.store(t, at(slot, STATE), FREE); }
/** Take a free row for a new process: a thread, or the program itself with its own number. */
export function newProcessIn(t: Int32Array, parent: number, own = 0): { pid: number; slot: number } {
  const pid = own || Atomics.add(t, LAST_PID, 1) + 1;
  for (let i = 0, n = rowsOf(t); i < n; i++) { const s = 1 + (pid + i) % n; if (Atomics.compareExchange(t, at(s, STATE), FREE, RUNNING) === FREE) { t[at(s, SIGNALS)] = 0; t[at(s, STATUS)] = 0; t[at(s, PARENT)] = parent; Atomics.store(t, at(s, PID), pid); return { pid, slot: s }; } }
  return { pid: -1, slot: 0 };
}
/** Send a signal from outside of the server. */
export function signalIn(t: Int32Array, slot: number, sig: number): void { t[at(slot, SENDER)] = 0; Atomics.or(t, at(slot, SIGNALS), 1 << sig); Atomics.add(t, at(slot, WAKE), 1); Atomics.notify(t, at(slot, WAKE)); }
/** Take back a signal that nobody has seen yet. */
export function unsignalIn(t: Int32Array, slot: number, sig: number): void { Atomics.and(t, at(slot, SIGNALS), ~(1 << sig)); }
/** Record the end of a process and tell its parent. status is what waitpid reports. */
export function processEnded(t: Int32Array, slot: number, status: number): void {
  if (Atomics.compareExchange(t, at(slot, STATE), RUNNING, EXITED) !== RUNNING) return;
  Atomics.store(t, at(slot, STATUS), status); const parent = t[at(slot, PARENT)]; const pid = t[at(slot, PID)];
  for (let s = 1; s * PROC_COLS < t.length; s++) if (t[at(s, STATE)] === RUNNING) { if (parent !== 0 && t[at(s, PID)] === parent) { t[at(s, SENDER)] = pid; Atomics.or(t, at(s, SIGNALS), 1 << SIGCHLD); } Atomics.add(t, at(s, WAKE), 1); Atomics.notify(t, at(s, WAKE)); }
}

// ---------------------------------------------------------------- shared rings

/** One direction of a connection. Positions only grow; their difference is what is waiting. */
export class Ring {
  static readonly HEAD = 8;
  h: Int32Array; data: Uint8Array; base: number; size: number;
  // header: 0 read position, 1 write position, 2 writer is done, 3 reader is gone, 4 slot of the reader, 5 slot of the writer, 6 the main thread has to be told: it sleeps until there is data, or has more than there was room for, 7 there is news
  constructor(buf: ArrayBufferLike, headAt: number, dataAt: number, size: number) { this.h = new Int32Array(buf); this.data = new Uint8Array(buf); this.base = headAt; this.size = size; this.from = dataAt; }
  from: number;
  get used(): number { return (Atomics.load(this.h, this.base + 1) - Atomics.load(this.h, this.base)) | 0; }
  get room(): number { return this.size - this.used; }
  get ended(): number { return Atomics.load(this.h, this.base + 2); }
  get abandoned(): boolean { return Atomics.load(this.h, this.base + 3) !== 0; }
  end(how = 1): void { Atomics.store(this.h, this.base + 2, how); }
  abandon(): void { Atomics.store(this.h, this.base + 3, 1); }
  /** The main thread asks to be told; the other side finds out once. */
  ask(): void { Atomics.store(this.h, this.base + 6, 1); }
  asked(): boolean { return Atomics.load(this.h, this.base + 6) === 1 && Atomics.exchange(this.h, this.base + 6, 0) === 1; }
  /** Something other than data that the reader waits for. */
  get news(): boolean { return Atomics.load(this.h, this.base + 7) !== 0; }
  tell(on: boolean): void { Atomics.store(this.h, this.base + 7, on ? 1 : 0); }
  slot(who: 4 | 5): number { return Atomics.load(this.h, this.base + who); }
  setSlot(who: 4 | 5, s: number): void { Atomics.store(this.h, this.base + who, s); }
  write(src: Uint8Array): number {
    const n = Math.min(src.length, this.room); if (n <= 0) return 0; const w = Atomics.load(this.h, this.base + 1); const p = (w >>> 0) % this.size; const a = Math.min(n, this.size - p);
    this.data.set(src.subarray(0, a), this.from + p); if (a < n) this.data.set(src.subarray(a, n), this.from); Atomics.store(this.h, this.base + 1, (w + n) | 0); return n;
  }
  read(dst: Uint8Array, peek = false): number {
    const n = Math.min(dst.length, this.used); if (n <= 0) return 0; const r = Atomics.load(this.h, this.base); const p = (r >>> 0) % this.size; const a = Math.min(n, this.size - p);
    dst.set(this.data.subarray(this.from + p, this.from + p + a)); if (a < n) dst.set(this.data.subarray(this.from, this.from + n - a), a); if (!peek) Atomics.store(this.h, this.base, (r + n) | 0); return n;
  }
}
const RING = 131072, HEAD_BYTES = 128;
/** Memory of one connection: a ring in each direction. */
export interface Channel { buf: ArrayBufferLike; id: number; local: string; remote: string }
export const ringMemory = (shared: boolean): ArrayBufferLike => (shared ? new SharedArrayBuffer(HEAD_BYTES + RING * 2) : new ArrayBuffer(HEAD_BYTES + RING * 2));
export const ringIn = (b: ArrayBufferLike): Ring => new Ring(b, 0, HEAD_BYTES, RING);
export const ringOut = (b: ArrayBufferLike): Ring => new Ring(b, 16, HEAD_BYTES + RING, RING);
/** Connections that can wait in the queue of a listening socket. */
export const QUEUE = 7;

/** Which buffer a page was in the last time, by a hash of its place: only a hint, see BufferAlloc(). */
export const recent = new Int32Array(1024).fill(-1);
