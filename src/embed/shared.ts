import { captureCopy, captureQuery, Queryable, type Database, type QueryOptions, type Result, type Row, type Sql, type Transaction, type TransactionOptions } from '../client/client.ts';

/** Short-lived sessions that take turns owning one IndexedDB database across tabs. */
export class SharedDatabase extends Queryable {
  readonly #connect: (signal: AbortSignal) => Promise<Database>;
  readonly #stop = new AbortController();
  readonly #pending = new Set<Promise<unknown>>();

  constructor(connect: (signal: AbortSignal) => Promise<Database>) {
    super();
    this.#connect = connect;
  }

  get closed(): boolean { return this.#stop.signal.aborted; }

  /** Keep one session and the database lock for the whole callback, including cleanup. */
  async withSession<T>(work: (db: Database) => Promise<T> | T, signal?: AbortSignal): Promise<T> {
    if (this.closed) throw new Error('the shared database is closed');
    const waiting = signal ? AbortSignal.any([this.#stop.signal, signal]) : this.#stop.signal;
    waiting.throwIfAborted();
    const task = this.#connect(waiting).then(async db => {
      try {
        waiting.throwIfAborted();
        return await work(db);
      } finally { await db.close(); }
    });
    this.#pending.add(task);
    try { return await task; }
    finally { this.#pending.delete(task); }
  }

  async query<T = Row>(query: string | Sql, params?: readonly any[], options?: QueryOptions): Promise<Result<T>> {
    const input = captureQuery(query, params);
    return this.withSession(db => db.query<T>(input.text, input.params, options), options?.signal);
  }
  exec(script: string, options?: QueryOptions): Promise<Result[]> {
    return this.withSession(db => db.exec(script, options), options?.signal);
  }
  async copyFrom(command: string, data: Parameters<Database['copyFrom']>[1]): Promise<number> {
    const input = captureCopy(data);
    return this.withSession(db => db.copyFrom(command, input));
  }
  copyTo(command: string): Promise<Uint8Array> {
    return this.withSession(db => db.copyTo(command));
  }
  transaction<T>(work: (tx: Transaction) => Promise<T> | T, options?: TransactionOptions): Promise<T> {
    return this.withSession(db => db.transaction(work, options));
  }

  /** Withdraw queued lock requests and let the current session finish. */
  async close(): Promise<void> {
    this.#stop.abort();
    await Promise.allSettled(this.#pending);
  }
  [Symbol.asyncDispose](): Promise<void> { return this.close(); }
}
