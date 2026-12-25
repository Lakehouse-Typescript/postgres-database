// A database in a worker of the browser or a thread of Node.js: the client's
// side, which passes messages on, and the worker's side, which answers them.
import { DatabaseError, type Backend } from '../client/client.ts';
import { newProcessTable, signalIn, unsignalIn } from '../runtime/shared.ts';

/** What Worker of the browser and Worker of node:worker_threads have in common, once wrapped. */
export interface Port { post(m: any, move?: ArrayBuffer[]): void; listen(f: (m: any) => void, failed: (e: Error) => void): void; end(): void }
const SIGINT = 2;
type Call = { id: number; open?: any; send?: Uint8Array; save?: true; close?: true };

export class RemoteBackend implements Backend {
  greeting!: Uint8Array; readonly #port: Port; #id = 0; #failed: Error | null = null; #timer: any = null; readonly #waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  private constructor(port: Port) {
    this.#port = port; port.listen((m) => { const w = this.#waiting.get(m.id); if (!w) return; this.#waiting.delete(m.id); if (m.fields) w.no(new DatabaseError(m.fields)); else if (m.error) w.no(m.error); else w.ok(m.value); }, (e) => { this.#failed = e; for (const w of this.#waiting.values()) w.no(e); this.#waiting.clear(); });
  }
  static async open(port: Port, options: any): Promise<RemoteBackend> { const b = new RemoteBackend(port); try { b.greeting = await b.#call({ open: { ...options, procs: b.#procs } }); return b; } catch (e) { port.end(); throw e; } }
  #call(c: Omit<Call, 'id'>, move?: ArrayBuffer[]): Promise<any> { if (this.#failed) return Promise.reject(this.#failed); const id = ++this.#id; return new Promise((ok, no) => { this.#waiting.set(id, { ok, no }); this.#port.post({ id, ...c }, move); }); }
  send(messages: Uint8Array): Promise<Uint8Array> { return this.#call({ send: messages }, [messages.buffer as ArrayBuffer]); }
  save(): Promise<Uint8Array> { return this.#call({ save: true }); }
  /** The process table of the engine, where memory can be shared. */
  readonly #procs = typeof SharedArrayBuffer === 'undefined' ? undefined : newProcessTable(true, 2);
  get supportsInterrupt(): boolean { return this.#procs !== undefined; }
  /** Stop statements from now on, until told otherwise. The signal is repeated, since one that comes before the statement has begun counts for nothing. */
  interrupt(on: boolean): void { const t = this.#procs; if (!t) return; clearInterval(this.#timer); if (on) { signalIn(t, 1, SIGINT); this.#timer = setInterval(() => signalIn(t, 1, SIGINT), 10); } else unsignalIn(t, 1, SIGINT); }
  async close(): Promise<void> { try { await this.#call({ close: true }); } finally { this.#port.end(); } }
}

/** Answer the calls of a RemoteBackend with a backend opened here. */
export function serve(port: Omit<Port, 'end'>, open: (options: any) => Promise<Backend>): void {
  let backend: Promise<Backend>; let last: Promise<unknown> = Promise.resolve();
  port.listen((c: Call) => {
    if (c.open !== undefined) backend = open(c.open);
    last = last.then(async () => {
      try { const b = await backend, value = c.open !== undefined ? b.greeting : c.send ? await b.send(c.send) : c.save ? await b.save() : await b.close(); port.post({ id: c.id, value }); } catch (e) { port.post(e instanceof DatabaseError ? { id: c.id, fields: e.fields } : { id: c.id, error: e instanceof Error ? e : new Error(String(e)) }); }
    });
  }, () => {});
}
