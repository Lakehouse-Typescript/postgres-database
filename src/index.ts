// The package on Node.js: embedded databases, and the server for everybody else.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { Database, type Backend, type ClientOptions, type SessionSettings } from './client/client.ts';
import { RemoteBackend, type Port } from './embed/pipe.ts';
import { holdLock, openHere, type Place } from './node/embedded.ts';
import { initdb as makeFolder, type Program } from './node/initdb.ts';
import type { InitdbOptions } from './node/types.ts';
import { workerArgs } from './node/load.ts';
import { NodeServer } from './node/server.ts';
export * from './client/index.ts';
export type { InitdbOptions } from './node/types.ts';

const dist = path.dirname(fileURLToPath(import.meta.url)), program: Program = { worker: path.join(dist, 'thread.mjs'), program: path.resolve(dist, '../bin/postgres') };

export interface OpenOptions extends ClientOptions, SessionSettings {
  /** Start with a database that `save()` made. */
  load?: Blob | ArrayBuffer | Uint8Array;
  /** Run in a thread of its own, so that long queries do not hold up the program. */
  worker?: boolean;
  /** Lines of the server log. */
  onLog?: (line: string) => void;
}
const bytesOf = async (b: Blob | ArrayBuffer | Uint8Array): Promise<Uint8Array> => (b instanceof Uint8Array ? b : new Uint8Array(b instanceof Blob ? await b.arrayBuffer() : b));

/** A PostgreSQL database inside this process. */
export class Postgres extends Database {
  private constructor(b: Backend, o: OpenOptions) { super(b, o); }
  /** Open a database in memory, or in a data folder. A new one is made when there is none. */
  static async open(where: string | URL = 'memory://', options: OpenOptions = {}): Promise<Postgres> {
    const { load, worker, database, settings, onLog } = options, place: Place = { dist, program: program.program, dataDir: where === 'memory://' ? null : where instanceof URL || where.startsWith('file:') ? fileURLToPath(where) : path.resolve(where), database, settings, load: load && (await bytesOf(load)) };
    if (typeof where === 'string' && /^[a-z]{2,}:\/\//.test(where) && !/^(memory|file):/.test(where)) throw new TypeError(`"${where}" is no place for a database on Node.js: use memory:// or a folder`); if (!worker) return new Postgres(await openHere(place, onLog), options);
    const w = new Worker(path.join(dist, 'worker-node.mjs'), { execArgv: workerArgs(), resourceLimits: { stackSizeMb: 64, maxOldGenerationSizeMb: 8192 } });
    const port: Port = { post: (m, move) => w.postMessage(m, (move ?? []) as any[]), listen: (f, failed) => { w.on('message', (m) => { if (m.log !== undefined) onLog?.(m.log); else f(m); }); w.on('error', failed); w.on('exit', () => failed(new Error('the database is closed'))); }, end: () => { void w.terminate(); } }; const backend = await RemoteBackend.open(port, { ...place, log: onLog !== undefined }); if (place.dataDir !== null) w.on('exit', holdLock(place.dataDir)); return new Postgres(backend, options);
  }
}

/** Make a new data folder, as the initdb command does. */
export async function initdb(options: InitdbOptions): Promise<void> { await makeFolder(program, options); }

export interface ServerOptions {
  /** The data folder. It is made when it is missing or empty. */
  dataDir: string;
  /** Default: 5432. With 0 a free port is chosen. */
  port?: number;
  /** Addresses to listen on, separated by commas. Default: localhost. */
  host?: string;
  /** Folder for the Unix socket, or null for none. Default: none. */
  socketDir?: string | null;
  /** Name and password of the superuser, and more, for a new folder. Default name: postgres. */
  init?: Omit<InitdbOptions, 'dataDir'>;
  /** Server settings, as in postgresql.conf. */
  settings?: Record<string, string | number | boolean>;
  /** Where the server log goes: to standard error, nowhere, or into a file. Default: nowhere. */
  log?: 'inherit' | 'ignore' | (string & {});
}

/** A PostgreSQL server in this process, for psql and every driver. Each connection has a thread of its own. */
export class Server {
  readonly dataDir: string; readonly host: string; readonly port: number; /** Resolves with the exit code when the server has ended. */ readonly ended: Promise<number>;
  readonly #server: NodeServer; readonly #user: string;
  private constructor(server: NodeServer, o: { dataDir: string; host: string; port: number; user: string }) { this.#server = server; this.ended = server.ended; this.dataDir = o.dataDir; this.host = o.host; this.port = o.port; this.#user = o.user; }

  /** Start a server and wait until it accepts connections. */
  static async start(o: ServerOptions): Promise<Server> {
    const dataDir = path.resolve(o.dataDir), host = o.host ?? 'localhost', port = o.port === 0 ? await freePort(host.split(',')[0].trim()) : o.port ?? 5432; if (!fs.existsSync(path.join(dataDir, 'PG_VERSION'))) await makeFolder(program, { username: 'postgres', ...(o.init?.password !== undefined && { authLocal: 'scram-sha-256', authHost: 'scram-sha-256' }), ...o.init, dataDir });
    const args = ['-D', dataDir, '-p', String(port), '-h', host, '-k', o.socketDir ?? '']; for (const [k, v] of Object.entries(o.settings ?? {})) args.push('-c', `${k}=${typeof v === 'boolean' ? (v ? 'on' : 'off') : v}`);
    const log = o.log ?? 'ignore', fd = log === 'inherit' ? 2 : fs.openSync(log === 'ignore' ? os.devNull : log, 'a'); const server = new NodeServer({ ...program, args, output: fd }); let over: number | null = null; void server.ended.then((c) => { over = c; if (fd !== 2) fs.closeSync(fd); });
    for (;;) {
      if (over !== null) throw new Error(`the server could not start, exit code ${over}${log === 'ignore' ? "; start it with log: 'inherit' to see why" : ''}`);
      // A different server may already have a ready file in this folder.
      if (server.listening) {
        try {
          const lines = fs.readFileSync(path.join(dataDir, 'postmaster.pid'), 'utf8').split('\n');
          if (Number(lines[0]) === server.pid && /^(ready|standby)\s*$/.test(lines[7] ?? '')) break;
        } catch { /* the file is being updated */ }
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    return new Server(server, { dataDir, host, port, user: o.init?.username ?? 'postgres' });
  }
  /** Address for drivers. */
  get url(): string { const h = this.host.split(',')[0].trim(); return `postgresql://${encodeURIComponent(this.#user)}@${h === '*' || h === '0.0.0.0' ? 'localhost' : h.includes(':') ? `[${h}]` : h}:${this.port}/postgres`; }
  /** Read the configuration files again. */
  reload(): void { this.#server.signal(os.constants.signals.SIGHUP); }
  /** Stop the server. `smart` waits for the clients to leave, `fast` disconnects them, `immediate` leaves recovery to the next start. */
  async stop(mode: 'smart' | 'fast' | 'immediate' = 'fast'): Promise<void> { this.#server.signal(os.constants.signals[mode === 'smart' ? 'SIGTERM' : mode === 'fast' ? 'SIGINT' : 'SIGQUIT']); await this.ended; }
  [Symbol.asyncDispose](): Promise<void> { return this.stop(); }
}
const freePort = (host: string): Promise<number> => new Promise((ok, no) => { const s = net.createServer(); s.once('error', no); s.listen(0, host === '*' ? undefined : host, () => { const { port } = s.address() as net.AddressInfo; s.close(() => ok(port)); }); });
