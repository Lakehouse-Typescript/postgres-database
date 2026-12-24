// The embedded database: one backend without a server around it. Protocol
// messages go in as bytes, and the answers come back as bytes.
import { host } from '../runtime/host.ts';
import { addFd } from '../runtime/io.ts';
import { ProcExit, setIdle } from '../runtime/error.ts';
import { utf8 } from '../runtime/c.ts';
import { ClientSocket } from '../include/libpq/libpq-be.ts';
import { pq_init, pq_buffer_remaining_data } from '../backend/libpq/pqcomm.ts';
import { PostgresLoop, set_embedded_idle_hook, set_embedded_start_hook, set_whereToSendOutput } from '../backend/tcop/postgres.ts';
import { set_FrontendProtocol, set_MyProcPort } from '../backend/utils/init/globals.ts';
import { lappend } from '../backend/nodes/list.ts';
import { DestRemote } from '../include/tcop/dest.ts';
import { GetRedoRecPtr, GetXLogInsertRecPtr, XLogBackgroundFlush } from '../backend/access/transam/xlog.ts';
import { CommitTransactionCommand, IsTransactionOrTransactionBlock, StartTransactionCommand } from '../backend/access/transam/xact.ts';
import { RequestCheckpoint } from '../backend/postmaster/checkpointer.ts';
import { CHECKPOINT_FAST, CHECKPOINT_FORCE, CHECKPOINT_WAIT } from '../include/access/xlog.ts';
import { closeFiles, runMain } from './run.ts';

const NONE = new Uint8Array(0);
/** CopyFail, for a COPY that wants more data than it was given. */
const NO_MORE = (() => { const t = new TextEncoder().encode('the data ended too early\0'); return new Uint8Array([102, 0, 0, 0, t.length + 4, ...t]); })();
/** What the main loop is left with when it has nothing to read. */
class Idle extends Error {}
const idle = new Idle('nothing to read');

export interface SessionOptions { dataDir: string; database: string; settings?: Record<string, string>; /** Encoding of the texts that go in and out. */ clientEncoding?: string }

export class Session {
  /** Exit code of the backend, once it has ended. */
  ended: number | null = null;
  #left: Uint8Array = NONE; #out: Uint8Array[] = []; #written = 0;

  /** Open the data folder. Returns what the server says before the first command, ending with ReadyForQuery, or an error. */
  start(o: SessionOptions): Uint8Array {
    const post = host.post; host.post = (m) => { if (m.write !== undefined) this.#out.push(m.bytes); else post(m); }; setIdle(idle);
    set_embedded_idle_hook(() => { if (this.#left.length === 0 && pq_buffer_remaining_data() === 0) throw idle; });
    set_embedded_start_hook(() => this.#connect(o));
    const args = ['--single', '-D', o.dataDir]; for (const [k, v] of Object.entries(o.settings ?? {})) args.push('-c', `${k}=${v}`);
    return this.#guard(() => { this.ended = runMain([...args, o.database]); });
  }
  /** Run these messages; the last one has to be complete. */
  send(messages: Uint8Array): Uint8Array { if (this.ended !== null) throw new Error('the database is closed'); this.#left = messages; return this.#guard(() => PostgresLoop(true)); }

  /** What the other processes of a server do now and then: write the log out, and a checkpoint when the log since the last one is longer than this. */
  tidy(limit: number): void {
    if (this.ended !== null) return; const now = performance.now(); if (now - this.#written >= 10) { this.#written = now; XLogBackgroundFlush(); }
    if (IsTransactionOrTransactionBlock() || GetXLogInsertRecPtr() - GetRedoRecPtr() < limit) return; StartTransactionCommand(); RequestCheckpoint(CHECKPOINT_FAST | CHECKPOINT_FORCE | CHECKPOINT_WAIT); CommitTransactionCommand();
  }

  #guard(f: () => void): Uint8Array {
    try { f(); } catch (e) { if (e instanceof ProcExit) this.ended = e.code; else if (e !== idle) throw e; }
    if (this.ended !== null) closeFiles(); const all = this.#out; this.#out = []; if (all.length === 1) return all[0];
    const b = new Uint8Array(all.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of all) { b.set(x, at); at += x.length; } return b;
  }
  /** What the postmaster and the startup packet do for an ordinary connection. */
  #connect(o: SessionOptions): void {
    const take = (b: Uint8Array): number => { if (this.#left.length === 0) this.#left = NO_MORE; const n = Math.min(b.length, this.#left.length); b.set(this.#left.subarray(0, n)); this.#left = this.#left.subarray(n); return n; };
    const input: any = { read: take, asked: () => false, size: 0, ended: 1 }; Object.defineProperty(input, 'used', { get: () => this.#left.length });
    const s = new ClientSocket(); s.sock = addFd({ kind: 'socket', ch: { buf: null as any, id: 1, local: '', remote: '' }, in: input, out: { room: 1, abandoned: 0 } as any, refs: 1, family: 1, opts: new Map() });
    s.raddr.salen = 2; s.raddr.ss_family = 1; const port = pq_init(s); port.proto = 196610; set_FrontendProtocol(196610); set_MyProcPort(port);
    port.database_name = utf8(o.database); port.user_name = utf8('postgres'); port.remote_host = utf8('[local]'); port.remote_port = utf8('');
    for (const x of ['client_encoding', o.clientEncoding ?? 'UTF8']) port.guc_options = lappend(port.guc_options, utf8(x)); set_whereToSendOutput(DestRemote);
  }
}
