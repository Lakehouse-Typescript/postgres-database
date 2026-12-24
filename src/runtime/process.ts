// Processes, signals, sleeping, spinlocks and semaphores.
//
// Every server process is one JavaScript thread. They share a small table with
// one row per process; a process sleeps on the counter in its row, and whoever
// has news for it adds one to that counter.
import { host, ERRNO } from './host.ts';
import { PID, WAKE, SIGNALS, STATE, STATUS, PARENT, SENDER, PROC_COLS, RUNNING, EXITED, slotIn, newProcessIn, freeRow } from './shared.ts';
export * from './shared.ts';
import { throwExit } from './error.ts';
import { set_errno } from './libc.ts';
import { fflush } from './stdio.ts';
import { InterruptPending } from '../backend/utils/init/globals.ts';
import { ProcessInterrupts } from '../backend/tcop/postgres.ts';
import { pg_signal_info } from '../include/c.ts';
import type { __sigset_t, itimerval } from '../include/system.ts';
import type { Arr, Mem } from './c.ts';
import { Ptr } from './c.ts';

const at = (slot: number, col: number): number => slot * PROC_COLS + col;
export const slotOf = (pid: number): number => slotIn(host.procs, pid);
export function isRunning(pid: number): boolean { const s = slotOf(pid); return s !== 0 && Atomics.load(host.procs, at(s, STATE)) === RUNNING; }
/** Take a free row for a new process. */
export const newProcess = (parent: number): { pid: number; slot: number } => newProcessIn(host.procs, parent);
export function wake(slot: number): void { const t = host.procs; Atomics.add(t, at(slot, WAKE), 1); Atomics.notify(t, at(slot, WAKE)); }

export function getpid(): number { return host.procs[at(host.slot, PID)]; }
export function getppid(): number { return host.procs[at(host.slot, PARENT)]; }

// ---------------------------------------------------------------- signals

const SIGKILL = 9, SIGALRM = 14, SIGCHLD = 17, SIGURG = 23, SIG_IGN: any = 1;
type Handler = (sig: number, info: pg_signal_info) => void;
const handlers: (Handler | null)[] = new Array(32).fill(null);
let blocked = 0;

export function pqsignal_be(sig: number, handler: any): void { handlers[sig] = handler; }
export function kill(pid: number, sig: number): number {
  pid = Math.abs(pid); const s = slotOf(pid); if (s === 0 && sig === 0 && host.alive?.(pid)) return 0; if (s === 0 || Atomics.load(host.procs, at(s, STATE)) !== RUNNING) { set_errno(ERRNO.ESRCH); return -1; }
  if (sig === 0) return 0; if (sig === SIGKILL) { host.post({ kill: pid }); return 0; }
  const t = host.procs; t[at(s, SENDER)] = getpid(); Atomics.or(t, at(s, SIGNALS), 1 << sig); if (s === host.slot) runSignals(); else wake(s); return 0;
}
/** Run the handlers of signals that arrived and are not blocked. True if there were any. */
export function runSignals(): boolean {
  if (alarmAt !== 0 && performance.now() >= alarmAt) { if (alarmEvery > 0) alarmAt = performance.now() + alarmEvery; else alarmAt = 0; Atomics.or(host.procs, at(host.slot, SIGNALS), 1 << SIGALRM); }
  let any = false; const cell = at(host.slot, SIGNALS);
  for (;;) {
    const ready = Atomics.load(host.procs, cell) & ~blocked; if (ready === 0) return any;
    const sig = 31 - Math.clz32(ready & -ready); Atomics.and(host.procs, cell, ~(1 << sig)); any = true;
    const h = handlers[sig]; if ((h as any) === SIG_IGN) continue;
    if (h === null) { if (sig === SIGCHLD || sig === SIGURG || sig === 18 || sig === 28) continue; host.procs[at(host.slot, STATUS)] = sig; throwExit(128 + sig); }
    const info = new pg_signal_info(); info.pid = host.procs[at(host.slot, SENDER)]; const was = blocked; blocked |= 1 << sig; try { h(sig, info); } finally { blocked = was; }
  }
}
/** A child starts with every signal blocked, as the postmaster has them while it forks. */
export function blockSignals(): void { blocked = -1; }
const signalBit = (s: number) => 1 << s;
export function sigemptyset(s: __sigset_t): number { s.__val[0] = 0; return 0; }
export function sigfillset(s: __sigset_t): number { s.__val[0] = -1; return 0; }
export function sigaddset(s: __sigset_t, sig: number): number { s.__val[0] |= signalBit(sig); return 0; }
export function sigdelset(s: __sigset_t, sig: number): number { s.__val[0] &= ~signalBit(sig); return 0; }
export function sigprocmask(how: number, set: __sigset_t, old: __sigset_t): number {
  if (old) old.__val[0] = blocked; if (set) { blocked = how === 2 ? set.__val[0] : how === 0 ? blocked | set.__val[0] : blocked & ~set.__val[0]; runSignals(); } return 0;
}

// Threads and SIGPIPE, which the client library knows about. One process is one thread here.
export function pthread_mutex_lock(_m: any): number { return 0; }
export function pthread_mutex_unlock(_m: any): number { return 0; }
export const pthread_sigmask = sigprocmask;
export function sigismember(s: __sigset_t, sig: number): number { return s.__val[0] & signalBit(sig) ? 1 : 0; }
export function sigpending(s: __sigset_t): number { return sigemptyset(s); }
export function sigwait(_s: __sigset_t, _out: Arr<number>): number { return 0; }

let alarmAt = 0, alarmEvery = 0;
export function setitimer(_which: number, now: itimerval, _old: any): number { const v = now.it_value; const ms = v.tv_sec * 1000 + v.tv_usec / 1000; alarmAt = ms > 0 ? performance.now() + ms : 0; alarmEvery = now.tv_sec * 1000 + now.tv_usec / 1000; return 0; }

let calls = 0;
/** Called all over the server, wherever it is safe to stop. */
export function CHECK_FOR_INTERRUPTS(): void {
  if (Atomics.load(host.procs, host.slot * PROC_COLS + SIGNALS) !== 0 || (alarmAt !== 0 && (++calls & 63) === 0)) runSignals();
  if (InterruptPending) ProcessInterrupts();
}

// ---------------------------------------------------------------- sleeping

/** The value to sleep on: read it, look for work, then call sleep with it. */
export const wakeCount = (): number => Atomics.load(host.procs, at(host.slot, WAKE));
/** Sleep until someone adds to our counter, a signal arrives or ms pass. ms < 0 means no limit. */
export function sleep(seen: number, ms: number): void {
  let limit = ms < 0 ? Infinity : ms; if (alarmAt !== 0) limit = Math.min(limit, Math.max(0, alarmAt - performance.now()));
  if (host.alone) { if (limit === Infinity) throw new Error('nothing can wake this process'); rest(limit, seen); return; }
  Atomics.wait(host.procs, at(host.slot, WAKE), seen, limit);
}
/** Let time pass while there is nobody but the client who can wake us. The main thread of a web page may not wait and has to count. */
function rest(ms: number, seen: number): void { const t = host.procs; try { if (t.buffer instanceof ArrayBuffer) Atomics.wait(nap, 0, 0, ms); else Atomics.wait(t, at(host.slot, WAKE), seen, ms); } catch { const end = performance.now() + ms; while (performance.now() < end); } }
export function pg_usleep(microsec: number): void { if (microsec <= 0) return; const seen = wakeCount(); if (runSignals()) return; sleep(seen, microsec / 1000); runSignals(); }

// ---------------------------------------------------------------- process ends

const atExit: (() => void)[] = [];
export function atexit(f: () => void): number { atExit.push(f); return 0; }
export function exit(code: number): never { while (atExit.length) atExit.pop()!(); fflush(null as any); return _exit(code); }
export function _exit(code: number): never { host.procs[at(host.slot, STATUS)] = (code & 255) << 8; throwExit(code & 255); }
export function abort(): never { fflush(null as any); host.procs[at(host.slot, STATUS)] = 6; throwExit(134); }
/** Status of a child that ended, or 0 when there is none. */
export function waitpid(_pid: number, status: Arr<number>, _options: number): number {
  const t = host.procs; const me = getpid();
  for (let s = 1; s * PROC_COLS < t.length; s++) if (t[at(s, PARENT)] === me && Atomics.load(t, at(s, STATE)) === EXITED) { const pid = t[at(s, PID)]; status[0] = t[at(s, STATUS)]; t[at(s, PARENT)] = 0; freeRow(t, s); return pid; }
  return 0;
}
export function setsid(): number { return getpid(); }
export function fork(): number { set_errno(ERRNO.ENOSYS); return -1; }
export function execv(_path: any, _argv: any): number { set_errno(ERRNO.ENOSYS); return -1; }

// ---------------------------------------------------------------- spinlocks

export function SpinLockInit(l: any): void { l[0] = 0; }
export function spinOn(m: Mem, o: number): void { if (!m.shared) m.setI32(o, 1); else if (Atomics.compareExchange(m.i32, o >> 2, 0, 1) !== 0) SpinLockAcquire(new Ptr(m, o)); }
export function spinOff(m: Mem, o: number): void { if (m.shared) Atomics.store(m.i32, o >> 2, 0); else m.setI32(o, 0); }
export function SpinLockAcquire(l: any): void {
  const m = l.$m; if (m === undefined || !m.shared) { l[0] = 1; return; } const i = l.$o >> 2; let n = 0;
  while (Atomics.compareExchange(m.i32, i, 0, 1) !== 0) if (++n > 100) { Atomics.wait(nap, 0, 0, 0.05); }
}
export function SpinLockRelease(l: any): void { const m = l.$m; if (m === undefined || !m.shared) { l[0] = 0; return; } Atomics.store(m.i32, l.$o >> 2, 0); }
const nap = new Int32Array(typeof SharedArrayBuffer === 'undefined' ? new ArrayBuffer(4) : new SharedArrayBuffer(4));
export function init_spin_delay(status: any): void { status.spins = 0; }
export function perform_spin_delay(status: any): void { if (++status.spins > 100) { if (nap.buffer instanceof ArrayBuffer) throw new Error('waiting for a lock that nobody holds'); Atomics.wait(nap, 0, 0, 0.05); } }
export function finish_spin_delay(_status: any): void {}
export function set_spins_per_delay(_n: number): void {}
export function update_spins_per_delay(n: number): number { return n; }
export function pg_memory_barrier(): void { Atomics.add(nap, 0, 0); }
export const pg_read_barrier = pg_memory_barrier, pg_write_barrier = pg_memory_barrier;
export function pg_compiler_barrier(): void {}

// ---------------------------------------------------------------- semaphores

import { PGSemaphoreData } from './semaphore.ts';
let semaphores: PGSemaphoreData = null as any; let nextSem = 0;
export function useSemaphores(p: PGSemaphoreData): void { semaphores = p; nextSem = 0; }
export function PGSemaphoreInit(_max: number): void { nextSem = 0; }
export function PGSemaphoreCreate(): PGSemaphoreData { const s = new PGSemaphoreData(semaphores.$m, semaphores.$o + nextSem++ * PGSemaphoreData.$size); Atomics.store(s.$m.i32, s.$o >> 2, 1); return s; }
export function PGSemaphoreReset(s: PGSemaphoreData): void { Atomics.store(s.$m.i32, s.$o >> 2, 0); }
export function PGSemaphoreLock(s: PGSemaphoreData): void { const a = s.$m.i32, i = s.$o >> 2; for (;;) { const n = Atomics.load(a, i); if (n > 0) { if (Atomics.compareExchange(a, i, n, n - 1) === n) return; } else if (!s.$m.shared) throw new Error('waiting for a semaphore that nobody will raise'); else Atomics.wait(a, i, 0); } }
export function PGSemaphoreUnlock(s: PGSemaphoreData): void { const a = s.$m.i32, i = s.$o >> 2; Atomics.add(a, i, 1); Atomics.notify(a, i, 1); }
export function PGSemaphoreTryLock(s: PGSemaphoreData): boolean { const a = s.$m.i32, i = s.$o >> 2; const n = Atomics.load(a, i); return n > 0 && Atomics.compareExchange(a, i, n, n - 1) === n; }
