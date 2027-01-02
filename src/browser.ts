/// <reference lib="dom" />
// The package in a browser: databases in memory or in IndexedDB, in the page
// itself or in a worker.
import { Database, type Backend, type ClientOptions, type SessionSettings } from './client/client.ts';
import { openInMemory, type Assets } from './embed/backend.ts';
import { browserEngine, releaseBrowserEngine } from './browser-engine.ts';
import { RemoteBackend, type Port } from './embed/pipe.ts';
import { IndexedDbStore } from './embed/store.ts';
import { SharedDatabase } from './embed/shared.ts';
export type { SharedDatabase } from './embed/shared.ts';
export * from './client/index.ts';

export interface OpenOptions extends ClientOptions, SessionSettings {
  /** Start with a database that `save()` made. */
  load?: Blob | ArrayBuffer | Uint8Array;
  /** Run in a worker, so that long queries do not hold up the page. A worker of your own has to import `postgres-database/worker`. */
  worker?: boolean | Worker;
  /** `strict` waits until the browser has written to disk, `relaxed` hands the data over sooner. Default: strict. */
  durability?: IDBTransactionDurability;
  /** Where the files of the package are, when they are not next to it. */
  assets?: string | URL;
  /** Lines of the server log. */
  onLog?: (line: string) => void;
}
export interface SharedOptions extends Omit<OpenOptions, 'worker' | 'load'> {
  /** Run each session in its own dedicated worker. */
  worker?: boolean;
}
type Remote = SessionSettings & Pick<OpenOptions, 'durability'> & { where: string; load?: Uint8Array; assets?: string; log: boolean; procs?: Int32Array; waitForLock?: boolean };

const random = (b: Uint8Array): void => { crypto.getRandomValues(b as Uint8Array<ArrayBuffer>); };
async function asset(name: 'share.bin' | 'template.bin', base?: string): Promise<Uint8Array> {
  const url = base ? new URL(name, base) : name === 'share.bin' ? new URL('./share.bin', import.meta.url) : new URL('./template.bin', import.meta.url); const r = await fetch(url); if (!r.ok) throw new Error(`could not load ${url}: ${r.status} ${r.statusText}`); return new Uint8Array(await r.arrayBuffer());
}

const assets = (base?: string): Assets => ({ engine: () => browserEngine(base), share: () => asset('share.bin', base), template: () => asset('template.bin', base) });
const placeOf = (where: string): string | null => { if (where === 'memory://') return null; const m = /^idb:\/\/(.+)$/.exec(where); if (!m) throw new TypeError(`"${where}" is no place for a database: use memory:// or idb://name`); return m[1]; };

/** Open a database in this thread. */
export async function openHere(o: Remote, onLog?: (line: string) => void, signal?: AbortSignal): Promise<Backend> {
  const name = placeOf(o.where);
  const store = name === null ? null : await IndexedDbStore.open(name, o.durability, o.waitForLock ? { signal } : undefined);
  const b = await openInMemory(assets(o.assets), { ...o, onLog, random, pid: 1 }, store), closed = b.closed;
  b.closed = async () => { await closed?.(); releaseBrowserEngine(b.engine, o.assets); };
  return b;
}

function portOf(w: Worker, onLog?: (line: string) => void): Port { return { post: (m, move) => w.postMessage(m, move ?? []), listen: (f, failed) => { w.onmessage = (e) => { if (e.data.log !== undefined) onLog?.(e.data.log); else f(e.data); }; w.onerror = (e) => failed(new Error(e.message || 'the worker could not be started')); }, end: () => w.terminate() }; }
const bytesOf = async (b: Blob | ArrayBuffer | Uint8Array): Promise<Uint8Array> => (b instanceof Uint8Array ? b : new Uint8Array(b instanceof Blob ? await b.arrayBuffer() : b));

/** A PostgreSQL database inside this page. */
export class Postgres extends Database {
  private constructor(b: Backend, o: OpenOptions) { super(b, o); }
  /** Open a database: `memory://` lasts as long as the page, `idb://name` is kept in IndexedDB. A new one is made when there is none. */
  static async open(where = 'memory://', options: OpenOptions = {}): Promise<Postgres> {
    return Postgres.#connect(where, options);
  }

  /** Share a persistent database across tabs. Each operation waits for exclusive ownership. */
  static shared(where: string, options: SharedOptions = {}): SharedDatabase {
    if (placeOf(where) === null) throw new TypeError('shared databases use idb://name');
    if ('load' in options || (options.worker !== undefined && typeof options.worker !== 'boolean'))
      throw new TypeError('initialize with Postgres.open() first and use a boolean worker option for shared sessions');
    const config = { ...options };
    return new SharedDatabase(signal => Postgres.#connect(where, config, signal));
  }

  static async #connect(where: string, options: OpenOptions, waiting?: AbortSignal): Promise<Postgres> {
    placeOf(where);
    const { load, worker, durability, database, settings, onLog } = options;
    const assets = options.assets && new URL(options.assets, globalThis.location?.href).href.replace(/\/?$/, '/');
    const remote: Remote = { where, durability, database, settings, assets, load: load && (await bytesOf(load)),
      log: onLog !== undefined, waitForLock: !!waiting };
    if (!worker) return new Postgres(await openHere(remote, onLog, waiting), options);
    const port = portOf(worker === true ? new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' }) : worker, onLog);
    const opening = RemoteBackend.open(port, remote);
    if (!waiting) return new Postgres(await opening, options);

    // A worker owns its own Web Lock. Termination withdraws its queued request.
    let abort!: () => void;
    const canceled = new Promise<never>((_, reject) => {
      abort = () => { port.end(); reject(waiting.reason); };
      if (waiting.aborted) abort();
      else waiting.addEventListener('abort', abort, { once: true });
    });
    try { return new Postgres(await Promise.race([opening, canceled]), options); }
    finally { waiting.removeEventListener('abort', abort); }
  }
  /** Delete a stored database, such as `idb://name`. */
  static async delete(where: string): Promise<void> { const name = placeOf(where); if (name !== null) await IndexedDbStore.remove(name); }
}
