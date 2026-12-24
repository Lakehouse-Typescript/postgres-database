// First file of every thread of a server. The thread waits to be told which
// server process it is, and runs it with an engine of its own.
import v8 from 'node:v8';
import { parentPort, workerData } from 'node:worker_threads';
import { nodeHost } from './host.ts';
import { loadEngine, type EngineSource } from './load.ts';
import type { WorkerStart } from './server.ts';
import type { Role } from '../engine/run.ts';
import { newProcessIn } from '../runtime/shared.ts';

/** One run of the program in a thread of its own: `postgres --boot`, `--single` and the like. */
export interface OneRun { program: string; args: string[]; env?: [string, string][]; cwd?: string; input?: string; quiet?: boolean }
const source = workerData.engine as EngineSource, file = loadEngine(source), first = !source.cached;
/** A thread that grew beyond this is not worth keeping. */
const HEAVY = 400 * 2 ** 20;
/** After this many milliseconds without work a thread gives back the memory of its last run. */
const IDLE = 500;
const debug = { showErrors: Boolean(process.env.SHOW), traceErrors: Boolean(process.env.TRACE) };

function runOnce(o: OneRun): void {
  let left: Uint8Array | null = o.input === undefined ? null : new TextEncoder().encode(o.input); const host = nodeHost({ program: o.program });
  if (o.env) host.env = new Map(o.env); if (o.cwd) host.cwd = o.cwd;
  if (o.input !== undefined) host.input = () => { const b = left; left = null; return b && b.length ? b : null; };
  if (o.quiet) { const print = host.print; host.print = (fd, b) => { if (fd !== 1) print(fd, b); }; }
  host.slot = newProcessIn(host.procs, 0, process.pid).slot; const engine = file.make(); engine.boot(host, debug); process.exit(engine.runMain(o.args));
}
function serve(s: WorkerStart): void {
  const port = parentPort!; let told = false;
  // one engine for all runs of the thread: what is compiled stays
  const engine = file.make();
  const next = (saved: boolean): void => {
    if (told) engine.reset(); const host = nodeHost({ program: s.program, env: new Map(s.env), cwd: s.cwd, procs: s.procs, slot: 0, alone: false, post: (m) => port.postMessage(m) }); if (s.output !== null) { const print = host.print; host.print = (_fd, b) => print(s.output!, b); } engine.boot(host, debug); port.postMessage({ ready: true, saved: saved || (first && !told && file.save()), full: file.loaded > 1 });
    const idle = told ? setTimeout(() => (globalThis as { gc?: () => void }).gc?.(), IDLE) : undefined;
    const take = (role: Role | { load: number }): void => {
      if ('load' in role) { engine.load(role.load); port.once('message', take); return; } clearTimeout(idle); told = true;
      engine.play(role); const h = v8.getHeapStatistics(); if (h.total_heap_size + h.external_memory > HEAVY) process.exit(0);
      engine.closeFiles(); port.postMessage({ done: true }); setImmediate(() => next((role.save === true || file.fresh) && file.save()));
    }; port.once('message', take);
  };
  next(false);
}
Error.stackTraceLimit = 30; if (workerData.once) runOnce(workerData.once); else serve(workerData);
