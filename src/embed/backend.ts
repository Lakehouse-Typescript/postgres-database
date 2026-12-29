// An engine in this thread, as the client sees it.
import type { Engine } from './parts.ts';
import type { Host } from '../runtime/host.ts';
import { newProcessIn, newProcessTable } from '../runtime/shared.ts';
import { startupError, type Backend, type IncrementalCheckpoint, type SaveOptions, type SessionSettings } from '../client/client.ts';
import { MemoryFiles } from './memfiles.ts';
import { compress, decompress, pack, packIncremental, unpack } from './pack.ts';
import { asShutDown, reset } from './reset.ts';
import { MAJOR } from '../initdb/core.ts';

export type { Engine };
/** Folders of a database that lives in memory. */
export const HOME = '/postgres', DATA = `${HOME}/data`, SHARE = `${HOME}/share`;

/** What an embedded engine is given; a host that has nothing outside to talk to. It runs as the one process `pid`. The parent stays unknown: Postgres takes a lock with the number of its parent for an old one, and here the parent may be a program with the same folder open. */
export function embeddedHost(pid: number, procs: Int32Array | undefined, over: Pick<Host, 'fs' | 'program' | 'random'> & Partial<Host>): Host { procs ??= newProcessTable(false, 2); const { slot } = newProcessIn(procs, 0, pid); return { env: new Map(), cwd: '/', user: 'postgres', uid: 1000, print: () => {}, input: () => null, post: () => {}, ...over, procs, slot, alone: true }; }

/** Log written since the last checkpoint that makes a new one worth its time. */
const CHECKPOINT_AFTER = 16 << 20;

export class EngineBackend implements Backend {
  readonly greeting: Uint8Array; readonly engine: Engine; readonly #session: InstanceType<Engine['Session']>; readonly #saved: (() => Uint8Array) | null; readonly #limit: number;
  #failed = false;
  saveIncremental?: () => Promise<IncrementalCheckpoint>;
  /** Called after messages were answered, and after the end. */
  afterwards: (() => void | Promise<void>) | null = null; closed: (() => void | Promise<void>) | null = null;
  constructor(engine: Engine, host: Host, dataDir: string, o: SessionSettings, lines: Lines, saved: (() => Uint8Array) | null = null, limit = CHECKPOINT_AFTER) {
    this.engine = engine; engine.boot(host); this.#session = new engine.Session(); this.#saved = saved; this.#limit = limit; const settings: Record<string, string> = {}; for (const [k, v] of Object.entries(o.settings ?? {})) settings[k] = typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v);
    this.greeting = this.#session.start({ dataDir, database: o.database ?? 'postgres', settings }); if (this.#session.ended !== null) throw startupError(this.greeting) ?? new Error(`the database could not be opened${lines.reason ? `: ${lines.reason}` : ''}`);
  }
  get sessionEnded(): boolean { return this.#session.ended !== null; }
  async send(messages: Uint8Array, scope?: string, more?: (reply: Uint8Array) => Uint8Array | null): Promise<Uint8Array> {
    if (this.#failed) throw new Error('the database is closed');
    try {
      const out = this.#session.send(messages, scope, more);
      if (this.#session.ended === null) this.#session.tidy(this.#limit);
      const later = this.afterwards?.();
      if (later) await later;
      return out;
    } catch (error) {
      this.#failed = true;
      throw error;
    }
  }
  async save(compression: SaveOptions['compression'] = 'gzip'): Promise<Uint8Array> {
    if (!this.#saved) throw new Error('save() works for databases in memory and in the browser; a data folder can be copied after close()');
    const bytes = this.#saved();
    return compression === 'none' ? bytes : compress(bytes);
  }
  async close(): Promise<void> {
    try {
      if (this.#session.ended === null) this.#session.send(new Uint8Array([88, 0, 0, 0, 4]));
      // Shutdown writes a checkpoint. Persisting it would revive a rejected commit.
      if (!this.#failed) await this.afterwards?.();
    } finally { await this.closed?.(); }
  }
}

/** What the next start makes anew. It is left out of a saved database. */
const TEMPORARY = new RegExp(`^${SHARE}$|^${DATA}/(postmaster\\.(pid|opts)$|(pg_wal|pg_stat_tmp|pg_dynshmem|pg_notify|pg_subtrans)/)|/pgsql_tmp|/pg_internal\\.init|/t\\d+_\\d+[^/]*$`);
const CONTROL = `${DATA}/global/pg_control`;
/** The files as of the checkpoint that was just written. The log is left out: nothing in it is newer. */
const skip = (path: string) => TEMPORARY.test(path);
const overrides = (fs: MemoryFiles) => new Map([[CONTROL, asShutDown(readFile(fs, CONTROL))]]);
function snapshot(fs: MemoryFiles): Uint8Array { return pack(fs, '', skip, overrides(fs)); }

/** Give a database that was just unpacked its own identity and an empty log. */
export function renew(fs: MemoryFiles, random: (b: Uint8Array) => void, segmentSize: number): void {
  const version = `${DATA}/PG_VERSION`;
  if (fs.at(version)?.size !== MAJOR.length + 1 || new TextDecoder().decode(readFile(fs, version)) !== `${MAJOR}\n`) {
    throw new Error(`the snapshot must contain PostgreSQL version ${MAJOR}`);
  }
  if (fs.at(CONTROL)?.size !== 8192) throw new Error('incomplete snapshot control file');
  const whole = readFile(fs, CONTROL), r = reset(whole.subarray(0, 312), segmentSize, random); whole.set(r.control); writeFile(fs, CONTROL, whole);
  for (const d of ['pg_wal', 'pg_wal/archive_status', 'pg_wal/summaries', 'pg_stat_tmp', 'pg_dynshmem', 'pg_notify', 'pg_subtrans']) if (!fs.at(`${DATA}/${d}`)) fs.mkdir(`${DATA}/${d}`, 0o700); writeFile(fs, `${DATA}/pg_wal/${r.segment}`, r.page, segmentSize);
}
export function readFile(fs: MemoryFiles, path: string): Uint8Array { const fd = fs.open(path, 0, 0); if (fd < 0) throw new Error(`could not read ${path}`); const b = new Uint8Array(fs.size(fd)); fs.read(fd, b, 0); fs.close(fd); return b; }
export function writeFile(fs: MemoryFiles, path: string, b: Uint8Array, size = b.length): void { const fd = fs.open(path, 0o1102, 0o600); if (fd < 0) throw new Error(`could not write ${path}`); fs.write(fd, b, 0); if (size !== b.length) fs.truncate(fd, size); fs.close(fd); }

/** Keeps the files of a database between runs. */
export interface FileStore {
  /** The pack the stored database started from. */
  base(): Promise<Uint8Array | undefined>;
  started(fs: MemoryFiles): void; load(fs: MemoryFiles): Promise<void>; flush(fs: MemoryFiles, pack?: Uint8Array): Promise<void>; close(): void;
}
/** Where the parts of the package come from. */
export interface Assets { engine(): Promise<Engine>; /** Time zones, dictionaries and the like. */ share(): Promise<Uint8Array>; /** A data folder that initdb made. */ template(): Promise<Uint8Array> }

export interface MemoryOptions extends SessionSettings { load?: Uint8Array; random: (b: Uint8Array) => void; /** Number of this program. */ pid: number; /** Shared with the client, who can stop a statement with it. */ procs?: Int32Array; /** What the operating system has to offer. */ system?: Partial<Host>; onLog?: (line: string) => void }
/** Open a database whose files are in memory, and in the store if there is one. */
export async function openInMemory(a: Assets, o: MemoryOptions, store: FileStore | null = null): Promise<EngineBackend> {
  try {
    const fs = new MemoryFiles(), old = await store?.base();
    if (old && o.load) throw new Error('this database exists already, so nothing can be loaded into it');
    // Observe every asset request immediately, including when several fail together.
    const [engine, files, pack] = await Promise.all([a.engine(), a.share().then(decompress), old ?? o.load ?? a.template()]);
    if (o.load) fs.checkpointPages = new WeakMap();
    unpack(fs, await decompress(pack));
    store?.started(fs);
    if (old) await store!.load(fs);
    else { if (store) fs.track(); renew(fs, o.random, 1 << 20); }
    // Share assets have a separate page numbering and are excluded from snapshots.
    const base = fs.checkpointPages;
    fs.checkpointPages = undefined;
    fs.quietly(() => unpack(fs, files));
    fs.checkpointPages = base;
    if (store && !fs.changes) fs.track();
    const lines = new Lines(o.onLog), host = embeddedHost(o.pid, o.procs, { ...o.system, fs, program: `${HOME}/bin/postgres`, random: o.random, print: (_fd, b) => lines.add(b) });
    const b = new EngineBackend(engine, host, DATA, { ...o, settings: { ...(store ? STORED : IN_MEMORY), ...o.settings } }, lines, () => snapshot(fs));
    b.saveIncremental = async () => packIncremental(fs, skip, overrides(fs));
    if (!store) return b;
    // Publish the base and startup writes together, once the session is usable.
    await store.flush(fs, old ? undefined : pack);
    b.afterwards = () => { const c = fs.changes!; return c.tree || c.blocks.size || c.gone.size ? store.flush(fs) : undefined; };
    b.closed = () => store.close();
    return b;
  } catch (e) { store?.close(); throw e; }
}
/** Cuts what the server prints into lines. */
export class Lines {
  #left = ''; readonly #d = new TextDecoder(); readonly #f: ((line: string) => void) | undefined;
  /** Why the server gave up, if it did. */
  reason = '';
  constructor(f?: (line: string) => void) { this.#f = f; }
  add(b: Uint8Array): void {
    const l = (this.#left + this.#d.decode(b, { stream: true })).split('\n'); this.#left = l.pop()!;
    for (const x of l) { const m = /(?:^|\s)(FATAL|PANIC|DETAIL|HINT):\s+(.*)/.exec(x); if (m) this.reason = m[1] === 'FATAL' || m[1] === 'PANIC' ? m[2] : this.reason && `${this.reason}. ${m[2]}`; this.#f?.(x); }
  }
}

/** Settings that suit a database in memory. Nothing has to survive a power cut there, and there is one session. */
export const IN_MEMORY = { shared_buffers: '32MB', max_connections: 10, superuser_reserved_connections: 0, reserved_connections: 0, wal_level: 'minimal', max_wal_senders: 0, fsync: false, full_page_writes: false, synchronous_commit: false, wal_writer_delay: 10, wal_init_zero: false, wal_recycle: false, max_wal_size: '32MB', min_wal_size: '2MB', wal_buffers: '1MB', log_checkpoints: false } as const;
/** The same for one that is stored between runs: the log has to be complete when a query is answered. */
export const STORED = { ...IN_MEMORY, synchronous_commit: true } as const;
