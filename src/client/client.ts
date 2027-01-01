// The database as a program uses it: queries, transactions, notifications and
// copies. Behind it is anything that takes protocol messages and answers them.
import { Reader, Writer } from './messages.ts';
import { parserFor, serialize, type Parser, type Serializer } from './types.ts';

/** Deliver the pending reply, then provide the next complete frontend message, or null to cancel COPY. */
export type ProtocolInput = (reply: Uint8Array) => Uint8Array | null | Promise<Uint8Array | null>;

/** Where the messages go. */
export interface Backend {
  /** What the server said when the session began. */
  readonly greeting: Uint8Array;
  /** Send whole messages. A managed callback protects its savepoint, or the outer transaction for ''. */
  send(messages: Uint8Array, scope?: string, more?: (reply: Uint8Array) => Uint8Array | null): Uint8Array | Promise<Uint8Array>;
  /** In a worker, wait for more bytes during COPY while the caller can service its socket. */
  sendWithInput?(messages: Uint8Array, scope: string | undefined, read: ProtocolInput, failed: (reason: unknown) => void): Promise<Uint8Array>;
  /** The session ended during the last exchange, even if Terminate had no reply. */
  readonly sessionEnded?: boolean;
  /** Stop the statements that are sent, until it is called with false. */
  interrupt?(on: boolean): void;
  /** Set false when an interrupt hook is present but unavailable on this host. */
  readonly supportsInterrupt?: boolean;
  /** A database checkpoint, compressed by default. */
  save(compression?: SaveOptions['compression']): Promise<Uint8Array>;
  saveIncremental?(): Promise<IncrementalCheckpoint>;
  close(): Promise<void>;
}

/** How the session begins. */
export interface SessionSettings { /** Database to connect to. Default: postgres. */ database?: string; /** Server settings, as in postgresql.conf. */ settings?: Record<string, string | number | boolean> }

export type CopyInput = string | Uint8Array | Iterable<string | Uint8Array> | AsyncIterable<string | Uint8Array>;
export type Row = Record<string, any>;
export interface Field { name: string; /** Type number, see `types`. */ type: number; /** Table and column the values come from, or 0. */ table: number; column: number; modifier: number }
export interface Result<T = Row> { rows: T[]; fields: Field[]; /** Rows returned or changed. */ rowCount: number; /** What ran, such as INSERT or CREATE TABLE. */ command: string }
export interface QueryOptions { /** Rows as arrays instead of objects. */ array?: boolean; /** Readers for some types, by type number, on top of those of the database. */ parsers?: Record<number, Parser>; /** Stops the statement, when the database runs in a worker. */ signal?: AbortSignal }
export interface Notice { severity: string; code: string; message: string; detail?: string; hint?: string; where?: string }
export interface TransactionOptions { isolation?: 'read uncommitted' | 'read committed' | 'repeatable read' | 'serializable'; readOnly?: boolean; deferrable?: boolean }
export interface SaveOptions {
  /** Gzip by default. Choose 'none' for a raw checkpoint ready for local transfer or page storage. */
  compression?: 'gzip' | 'none';
}
/** A PGP1 image split into its directory and a mix of borrowed and new pages. */
export interface IncrementalCheckpoint {
  /** Padded directory, copied as the prefix of the raw image. */
  header: Uint8Array;
  /** One entry per output page. Positive values are one-based page numbers in the previous image. */
  references: Uint32Array;
  /** Consecutive 8192-byte pages, one per zero in references, in order. */
  pages: Uint8Array;
}
export interface ClientOptions {
  /** Readers for types, by type number. They come before the usual ones. */
  parsers?: Record<number, Parser>;
  /** Writers for parameters, by type number. */
  serializers?: Record<number, Serializer>;
  /** Called with notices and warnings of the server. */
  onNotice?: (notice: Notice) => void;
  /** Clean up and analyze tables that changed a lot while the database is idle. Default: true. */
  autovacuum?: boolean;
}

/** An error the database reports. `code` is the SQLSTATE, such as 23505 for a duplicate key. */
export class DatabaseError extends Error {
  readonly severity: string; readonly code: string; readonly detail?: string; readonly hint?: string; /** Where in the query, from 1. */ readonly position?: number; readonly where?: string;
  readonly schema?: string; readonly table?: string; readonly column?: string; readonly dataType?: string; readonly constraint?: string; /** The query that failed. */ query?: string;
  /** Everything the server said, by the letters of the protocol. */
  readonly fields!: Record<string, string>;
  constructor(f: Record<string, string>) {
    super(f.M); Object.defineProperty(this, 'fields', { value: f }); this.name = 'DatabaseError'; this.severity = f.V ?? f.S; this.code = f.C; if (f.D) this.detail = f.D; if (f.H) this.hint = f.H; if (f.P) this.position = Number(f.P); if (f.W) this.where = f.W; if (f.s) this.schema = f.s; if (f.t) this.table = f.t; if (f.c) this.column = f.c; if (f.d) this.dataType = f.d; if (f.n) this.constraint = f.n;
  }
}

/** The error a session ended with before it began, if it did. */
export function startupError(greeting: Uint8Array): DatabaseError | null { const r = new Reader(greeting); while (r.next()) if (r.kind === 'E') return new DatabaseError(r.fields()); return null; }

/** SQL text with its values, made by the `sql` tag. Parts can be put into each other. */
export class Sql {
  readonly strings: readonly string[]; readonly values: readonly any[];
  constructor(strings: readonly string[], values: readonly any[]) { this.strings = strings; this.values = values; }
  /** The text with $1, $2, … and the values for them. */
  compile(): { text: string; params: any[] } {
    const params: any[] = []; const add = (q: Sql): string => { let t = q.strings[0]; q.values.forEach((v, i) => { t += (v instanceof Sql ? add(v) : `$${params.push(v)}`) + q.strings[i + 1]; }); return t; }; return { text: add(this), params };
  }
}
export const sql = (strings: TemplateStringsArray, ...values: any[]): Sql => new Sql(strings, values);
/** A name, such as a table or a column, inside of an `sql` text. */
export const identifier = (...names: string[]): Sql => new Sql([names.map(quoteIdentifier).join('.')], []);
/** Text that goes into an `sql` text as it is. */
export const raw = (text: string): Sql => new Sql([text], []);
/** Several parts with something between them. */
export const join = (parts: readonly any[], between = ', '): Sql => new Sql(parts.length ? ['', ...parts.slice(1).map(() => between), ''] : [''], parts);
export const quoteIdentifier = (name: string): string => `"${name.replace(/"/g, '""')}"`;
export const quoteLiteral = (text: string): string => (text.includes('\\') ? ` E'${text.replace(/\\/g, '\\\\').replace(/'/g, "''")}'` : `'${text.replace(/'/g, "''")}'`);

// PostgreSQL tells us each parameter type during Describe. Preserve ordinary
// input data until then, and leave custom classes intact for their serializers.
export function captureQuery(query: string | Sql, params: readonly any[] = []) {
  const input = query instanceof Sql ? query.compile() : { text: query, params };
  if (input.params.length > 65535) throw new RangeError('a query can bind at most 65535 parameters');
  if (!input.params.length) return { text: input.text, params: [] };
  const copies = new WeakMap<object, any>();
  function copy(value: any): any {
    if (value === null || typeof value !== 'object') return value;
    if (copies.has(value)) return copies.get(value);
    const prototype = Object.getPrototypeOf(value);
    if (prototype === Uint8Array.prototype || (typeof Buffer !== 'undefined' && prototype === Buffer.prototype)) {
      return Uint8Array.prototype.slice.call(value);
    }
    if (prototype === ArrayBuffer.prototype) return value.slice(0);
    if (prototype === Date.prototype) return new Date(value.getTime());
    if (prototype === Array.prototype && Array.isArray(value)) {
      const array = new Array(value.length);
      copies.set(value, array);
      for (let i = 0; i < array.length; i++) if (i in value) array[i] = copy(value[i]);
      return array;
    }
    if (prototype !== Object.prototype && prototype !== null) return value;
    // Raw JSON has an immutable internal brand. Objects with a serialization
    // hook can also depend on identity or non-enumerable state.
    if ((JSON as any).isRawJSON?.(value) || typeof value.toJSON === 'function') return value;
    const record = Object.create(prototype);
    copies.set(value, record);
    for (const key of Object.keys(value)) {
      Object.defineProperty(record, key, { value: copy(value[key]), enumerable: true, writable: true, configurable: true });
    }
    return record;
  }
  return { text: input.text, params: input.params.map(copy) };
}

// Buffer.slice() can share memory. Copy only inline data and let producers
// supply their chunks once the queued command starts reading.
export function captureCopy(data: CopyInput): CopyInput {
  const copy = (part: string | Uint8Array) => part instanceof Uint8Array ? new Uint8Array(part) : part;
  if (data instanceof Uint8Array) return copy(data);
  if (Array.isArray(data) && data[Symbol.iterator] === Array.prototype[Symbol.iterator]) return data.map(copy);
  return data;
}

interface Prepared { name: string; params: number[]; fields: Field[] }
/** Only a server error during Bind can authorize a fresh attempt. */
class StalePlan {
  readonly error: DatabaseError;
  constructor(error: DatabaseError) { this.error = error; }
}
const KEEP_PREPARED = 100, KEEPS_PLANS = new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE', 'FETCH', 'MOVE', 'COPY', 'NOTIFY', 'LISTEN', 'UNLISTEN', 'CLOSE CURSOR', 'DECLARE CURSOR', 'START TRANSACTION', 'EXPLAIN', 'SHOW']);

/** What a database and a transaction have in common. */
export abstract class Queryable {
  /** Run one statement. Values go in as $1, $2, … */
  abstract query<T = Row>(query: string | Sql, params?: readonly any[], options?: QueryOptions): Promise<Result<T>>;
  /** Run any number of statements that have no parameters. */
  abstract exec(script: string, options?: QueryOptions): Promise<Result[]>;
  /** Run COPY … FROM STDIN with this data. Gives the number of rows. */
  abstract copyFrom(command: string, data: CopyInput): Promise<number>;
  /** Run COPY … TO STDOUT and get the data. */
  abstract copyTo(command: string): Promise<Uint8Array>;
  /** Run statements that take effect together. An error in the function takes everything back. */
  abstract transaction<T>(work: (tx: Transaction) => Promise<T> | T, options?: TransactionOptions): Promise<T>;
  /** Run a statement written as a template: db.sql`select * from t where id = ${id}`. */
  sql<T = Row>(strings: TemplateStringsArray, ...values: any[]): Promise<Result<T>> { return this.query<T>(new Sql(strings, values)); }
}

const drain = Symbol('drain');

export class Transaction extends Queryable {
  /** True once it is over. */
  get closed(): boolean { return this.#closed; }
  #closed = false; readonly #s: Session; readonly #depth: number;
  #last: Promise<void> = Promise.resolve();
  constructor(s: Session, depth: number) { super(); this.#s = s; this.#depth = depth; }

  // Parse and Bind share one unnamed statement. A nested transaction also needs
  // the session to itself from SAVEPOINT through RELEASE.
  #alone<T>(work: (s: Session) => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error('the transaction is over'));
    const run = this.#last.then(() => work(this.#s));
    this.#last = run.then(() => {}, () => {});
    return run;
  }
  // Only the callback's statements carry a scope. The transaction helper
  // itself still needs to release its savepoint or finish the transaction.
  #statement<T>(work: (s: Session) => Promise<T>): Promise<T> {
    return this.#alone(async s => {
      s.scope = savepoint(this.#depth);
      try { return await work(s); }
      finally { s.scope = undefined; }
    });
  }
  [drain](): Promise<void> { this.#closed = true; return this.#last; }
  async query<T = Row>(query: string | Sql, params?: readonly any[], options?: QueryOptions): Promise<Result<T>> {
    const input = captureQuery(query, params);
    return this.#statement((s) => stoppable(s, options?.signal, () => s.query<T>(input.text, input.params, options)));
  }
  exec(script: string, options?: QueryOptions): Promise<Result[]> { return this.#statement((s) => stoppable(s, options?.signal, () => s.exec(script, options))); }
  async copyFrom(command: string, data: CopyInput): Promise<number> {
    const input = captureCopy(data);
    return this.#statement((s) => s.copyFrom(command, input));
  }
  copyTo(command: string): Promise<Uint8Array> { return this.#statement((s) => s.copyTo(command)); }
  /** Undo everything so far and end the transaction. */
  rollback(): Promise<void> {
    const done = this.#alone(async (s) => { await s.exec(rollbackSql(this.#depth)); });
    this.#closed = true;
    return done;
  }
  /** A part that can fail without the rest, as a savepoint. */
  transaction<T>(work: (tx: Transaction) => Promise<T> | T): Promise<T> { return this.#alone((s) => runTransaction(s, work, this.#depth + 1)); }
}

const savepoint = (depth: number) => depth ? `tx_${depth}` : '';
const rollbackSql = (depth: number) => depth ? `rollback to savepoint ${savepoint(depth)}; release savepoint ${savepoint(depth)}` : 'rollback';

/** Do the work until the signal comes. */
async function stoppable<T>(s: Session, signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
  if (!signal) return work(); signal.throwIfAborted(); const stop = () => s.interrupt(true); signal.addEventListener('abort', stop);
  try { return await work(); } catch (e) { if (signal.aborted && e instanceof DatabaseError && e.code === '57014') throw signal.reason; throw e; } finally { signal.removeEventListener('abort', stop); if (signal.aborted) s.interrupt(false); }
}

async function runTransaction<T>(s: Session, work: (tx: Transaction) => Promise<T> | T, depth: number, options: TransactionOptions = {}): Promise<T> {
  // BEGIN inside a transaction only warns. Our COMMIT or ROLLBACK would
  // then end the caller's transaction, including work done before this call.
  if (depth === 0 && s.status !== 'I') throw new Error('a transaction is already open, finish it before calling db.transaction()');
  if (depth) await s.exec(`savepoint ${savepoint(depth)}`);
  else {
    const { isolation, readOnly, deferrable } = options;
    let begin = 'begin';
    if (isolation !== undefined) {
      const level = typeof isolation === 'string' && isolation.trim().toLowerCase();
      if (!level || !['read uncommitted', 'read committed', 'repeatable read', 'serializable'].includes(level)) throw new TypeError('invalid transaction isolation level');
      begin += ` isolation level ${level}`;
    }
    if (readOnly !== undefined) begin += readOnly ? ' read only' : ' read write';
    if (deferrable !== undefined) begin += deferrable ? ' deferrable' : ' not deferrable';
    await s.exec(begin);
  }
  const tx = new Transaction(s, depth);
  try {
    const result = await work(tx);
    const rolledBack = tx.closed;
    await tx[drain]();
    if (!rolledBack) {
      const [done] = await s.exec(depth ? `release savepoint ${savepoint(depth)}` : 'commit');
      if (done.command === 'ROLLBACK') throw new Error('a statement failed, so the transaction was rolled back');
    }
    return result;
  } catch (e) {
    const rollback = !tx.closed;
    await tx[drain]();
    if (!s.ended && (rollback || s.status === 'E')) await s.exec(rollbackSql(depth));
    throw e;
  }
}

const encoder = new TextEncoder();
/** One conversation with the server, for one caller at a time. */
class Session {
  scope?: string;
  /** I: idle, T: in a transaction, E: in a transaction that failed. */
  status = 'I'; ended = false; changed = false; readonly parameters = new Map<string, string>(); readonly listeners = new Map<string, Set<(payload: string) => void>>();
  readonly #backend: Backend; readonly #o: ClientOptions; readonly #w = new Writer(); readonly #prepared = new Map<string, Prepared>(); readonly #seen = new Set<string>(); #count = 0; #parsers = new Map<number, Parser | null>();
  constructor(backend: Backend, o: ClientOptions) { this.#backend = backend; this.#o = o; const r = new Reader(backend.greeting); while (r.next()) this.#common(r, true); }

  /** Messages that can come at any time. Returns the error, if it is one. */
  #common(r: Reader, first = false): DatabaseError | null {
    switch (r.kind) {
      case 'Z': this.status = String.fromCharCode(r.byte()); break;
      case 'S': this.parameters.set(r.string(), r.string()); break;
      case 'N': { const f = r.fields(); if (!first) this.#o.onNotice?.({ severity: f.V ?? f.S, code: f.C, message: f.M, ...(f.D && { detail: f.D }), ...(f.H && { hint: f.H }), ...(f.W && { where: f.W }) }); break; }
      case 'A': { r.int32(); const channel = r.string(), payload = r.string(); for (const f of this.listeners.get(channel) ?? []) queueMicrotask(() => f(payload)); break; }
      case 'E': { const e = new DatabaseError(r.fields()); if (e.severity === 'FATAL' || e.severity === 'PANIC') this.ended = true; return e; }
    }
    return null;
  }
  #closing: Promise<void> | null = null;
  async #exchange(messages: Uint8Array, input?: { read: ProtocolInput; failed: (reason: unknown) => void }): Promise<Uint8Array> {
    if (input && !this.#backend.sendWithInput) throw new Error('protocolWithInput requires a worker backend with shared memory');
    if (this.ended) throw new Error('the database is closed');
    try {
      const reply = input ? await this.#backend.sendWithInput!(messages, this.scope, input.read, input.failed) : await this.#backend.send(messages, this.scope);
      if (this.#backend.sessionEnded) this.ended = true;
      return reply;
    }
    catch (error) {
      // SQL errors arrive as messages. A failed exchange leaves the session state unknown.
      await this.close().catch(() => {});
      throw error;
    }
  }
  async #send(): Promise<Reader> { return new Reader(await this.#exchange(this.#w.take())); }
  /** Bytes in, bytes out, while still noticing what the answer says about the session. */
  async protocol(messages: Uint8Array, read?: ProtocolInput): Promise<Uint8Array> {
    if (this.ended) throw new Error('the database is closed');
    // A worker transfers the buffer. Keep the caller's bytes usable and defer
    // closing our plans until the next ordinary request, outside this exchange.
    let failure: { reason: unknown } | undefined;
    const out = await this.#exchange(new Uint8Array(messages), read && {
      read: reply => { this.#observe(reply); return read(reply); },
      failed: reason => { failure = { reason }; },
    });
    this.#forget(); this.changed = true;
    this.#observe(out);
    // A failed producer cancels COPY. PostgreSQL still reports the transaction
    // status, so consume that reply before returning the producer's own error.
    if (failure) throw failure.reason;
    return out;
  }
  #observe(out: Uint8Array): void {
    const r = new Reader(out);
    while (r.next()) if ('ZSAE'.includes(r.kind)) this.#common(r);
  }

  #fields(r: Reader): Field[] { const n = r.uint16(), out: Field[] = []; for (let i = 0; i < n; i++) { const name = r.string(), table = r.uint32(), column = r.int16(), type = r.uint32(); r.int16(); const modifier = r.int32(); r.int16(); out.push({ name, type, table, column, modifier }); } return out; }
  #readers(fields: Field[], o: QueryOptions | undefined): (Parser | null)[] {
    return fields.map(({ type }) => {
      const own = o?.parsers;
      if (own) return parserFor(type, { ...this.#o.parsers, ...own });
      const cached = this.#parsers.get(type);
      if (cached !== undefined) return cached;
      const parser = parserFor(type, this.#o.parsers ?? {});
      this.#parsers.set(type, parser);
      return parser;
    });
  }
  /** Read the results of statements up to the end of the answer. */
  #results(r: Reader, known: Field[] | null, o: QueryOptions | undefined, copied?: Uint8Array[]): Result[] {
    const out: Result[] = []; let fields = known ?? [], read = this.#readers(fields, o), rows: any[] = [], error: DatabaseError | null = null;
    let bound = false;
    // A parser or notice handler can throw before the server reports its
    // settings and transaction status. Finish reading those messages first.
    let callbackError: { cause: unknown } | undefined;
    while (r.next()) switch (r.kind) {
      case '2': bound = true; break;
      case 'T': fields = this.#fields(r); read = this.#readers(fields, o); break;
      case 'D': {
        if (callbackError) break;
        const n = r.uint16(), row = o?.array ? new Array(n) : {} as Row;
        try {
          for (let i = 0; i < n; i++) {
            const len = r.int32(), p = read[i], v = len < 0 ? null : p ? p(r.text(len)) : r.text(len);
            const name = o?.array ? i : fields[i].name;
            if (name === '__proto__') Object.defineProperty(row, name, { value: v, enumerable: true, writable: true, configurable: true });
            else row[name] = v;
          }
          rows.push(row);
        } catch (cause) { callbackError = { cause }; }
        break;
      }
      case 'N':
        if (!callbackError) try { this.#common(r); } catch (cause) { callbackError = { cause }; }
        break;
      case 'C': { const m = /^(.*?)(?: (\d+))?(?: (\d+))?$/.exec(r.string())!, command = m[1]; out.push({ rows, fields, rowCount: Number(m[3] ?? m[2] ?? 0), command }); rows = []; fields = []; if (command !== 'SELECT') this.changed = true; if (!KEEPS_PLANS.has(command)) this.#forget(); break; }
      case 'I': out.push({ rows: [], fields: [], rowCount: 0, command: '' }); break;
      case 'd': copied?.push(r.rest().slice()); break;
      default: { const e = this.#common(r); if (e) error ??= e; }
    }
    if (callbackError) throw callbackError.cause;
    if (error) {
      // Functions can raise the same SQLSTATEs, even while planning. Check
      // both the protocol phase and the PostgreSQL routine that reported it.
      if (known && !bound && (
        (error.code === '26000' && error.fields.R === 'FetchPreparedStatement') ||
        (error.code === '0A000' && error.fields.R === 'RevalidateCachedQuery')
      )) throw new StalePlan(error);
      throw error;
    }
    return out;
  }
  /** Statements that change tables or settings can change what a prepared statement means. */
  #forget(): void { for (const p of this.#prepared.values()) this.#w.closeStatement(p.name); this.#prepared.clear(); }

  /** Parse and describe leave the command cycle open for the following Bind. */
  async #describe(name: string, text: string): Promise<Prepared> {
    const w = this.#w, p: Prepared = { name, params: [], fields: [] };
    w.parse(name, text).describe('S', name).flush();
    const r = await this.#send();
    let parsed = false, failure: { cause: unknown } | undefined;
    while (r.next()) {
      if (r.kind === '1') parsed = true;
      else if (r.kind === 't') {
        const n = r.uint16();
        for (let i = 0; i < n; i++) p.params.push(r.uint32());
      } else if (r.kind === 'T') p.fields = this.#fields(r);
      else if (!failure || r.kind !== 'N') {
        try {
          const error = this.#common(r);
          if (error) failure ??= { cause: error };
        } catch (cause) { failure ??= { cause }; }
      }
    }
    if (failure) {
      if (!this.ended) {
        w.sync();
        // After a protocol error the server ignores messages until Sync.
        if (parsed && name) w.closeStatement(name).sync();
        this.#results(await this.#send(), null, undefined);
      }
      throw failure.cause;
    }
    return p;
  }

  async query<T>(text: string, params: readonly any[] = [], o?: QueryOptions, again = false): Promise<Result<T>> {
    try {
      let p = this.#prepared.get(text); const w = this.#w;
      if (!p) {
        const often = this.#seen.has(text), name = often ? `s${++this.#count}` : ''; if (this.#seen.size > 1000) this.#seen.clear(); this.#seen.add(text);
        if (!often && params.length === 0) { w.parse('', text).bind('', '', []).describe('P', '').execute('').sync(); return this.#one(this.#results(await this.#send(), null, o)) as Result<T>; }
        p = await this.#describe(name, text);
        if (often) { if (this.#prepared.size >= KEEP_PREPARED) { const [first, old] = this.#prepared.entries().next().value!; this.#prepared.delete(first); w.closeStatement(old.name); } this.#prepared.set(text, p); }
      }
      if (params.length !== p.params.length) { w.sync(); this.#results(await this.#send(), null, o); throw new TypeError(`the statement has ${p.params.length} parameters, but ${params.length} values were given`); }
      const start = w.position;
      try { const values = params.map((v, i) => serialize(v, p.params[i], this.#o.serializers ?? {})); w.bind('', p.name, values); } catch (e) { w.rewind(start); w.sync(); this.#results(await this.#send(), null, o); throw e; }
      w.execute('').sync();
      const fields = p.name ? p.fields.map(field => ({ ...field })) : p.fields;
      return this.#one(this.#results(await this.#send(), fields, o)) as Result<T>;
    } catch (e) {
      // a plan that no longer fits: make a new one, when that changes nothing for the caller
      if (e instanceof StalePlan) {
        e = e.error;
        const stale = this.#prepared.get(text);
        if (stale) {
          this.#prepared.delete(text);
          if (e.code !== '26000') this.#w.closeStatement(stale.name);
          if (!again && this.status === 'I') return this.query<T>(text, params, o, true);
        }
      }
      if (e instanceof DatabaseError) { e.query = text; if (e.code === '42601' && e.message.includes('multiple commands')) (e as any).hint ??= 'Use exec() to run several statements.'; } throw e;
    }
  }
  #one(r: Result[]): Result { return r.at(-1) ?? { rows: [], fields: [], rowCount: 0, command: '' }; }
  async exec(script: string, o?: QueryOptions): Promise<Result[]> { try { this.#w.query(script); return this.#results(await this.#send(), null, o); } catch (e) { if (e instanceof DatabaseError) e.query = script; throw e; } }
  async copyFrom(command: string, data: CopyInput): Promise<number> {
    const w = this.#w, start = w.position;
    const add = (bytes: Uint8Array) => {
      if (!(bytes instanceof Uint8Array)) throw new TypeError('COPY input must contain strings or bytes');
      for (let i = 0; i < bytes.length; i += 65536) w.copyData(bytes.subarray(i, i + 65536));
    };
    try {
      w.query(command);
      // The producer can reuse its buffer as soon as the next chunk is requested.
      if (typeof data === 'string') add(encoder.encode(data));
      else if (data instanceof Uint8Array) add(data);
      else {
        // A string producer may split a UTF-16 surrogate pair between chunks.
        let pending = '';
        for await (const chunk of data) {
          if (typeof chunk === 'string') {
            const text = pending + chunk, last = text.charCodeAt(text.length - 1);
            pending = last >= 0xd800 && last <= 0xdbff ? text.slice(-1) : '';
            add(encoder.encode(pending ? text.slice(0, -1) : text));
          } else {
            if (pending && chunk.length) { add(encoder.encode(pending)); pending = ''; }
            add(chunk);
          }
        }
        if (pending) add(encoder.encode(pending));
      }
      w.copyDone();
    } catch (e) { w.rewind(start); throw e; }
    try { return this.#one(this.#results(await this.#send(), null, undefined)).rowCount; } catch (e) { if (e instanceof DatabaseError) e.query = command; throw e; }
  }
  async copyTo(command: string): Promise<Uint8Array> { const parts: Uint8Array[] = []; this.#w.query(command); try { this.#results(await this.#send(), null, undefined, parts); } catch (e) { if (e instanceof DatabaseError) e.query = command; throw e; } const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all; }
  get supportsInterrupt(): boolean {
    return typeof this.#backend.interrupt === 'function' && this.#backend.supportsInterrupt !== false;
  }
  interrupt(on: boolean): void { if (this.supportsInterrupt) this.#backend.interrupt?.(on); }
  close(): Promise<void> {
    this.ended = true;
    this.#closing ??= this.#backend.close();
    return this.#closing;
  }
  save(compression: SaveOptions['compression']): Promise<Uint8Array> { return this.#backend.save(compression); }
  saveIncremental(): Promise<IncrementalCheckpoint> {
    if (!this.#backend.saveIncremental) throw new Error('this backend does not support incremental checkpoints');
    return this.#backend.saveIncremental();
  }
}

const IDLE = 2000;
const STALE = `select format('%I.%I', schemaname, s.relname) as name, n_dead_tup > 50 + 0.2 * greatest(reltuples, 0) or n_ins_since_vacuum > 1000 + 0.2 * greatest(reltuples, 0) as vacuum, n_mod_since_analyze > 50 + 0.1 * greatest(reltuples, 0) and s.schemaname <> 'pg_toast' as analyze from pg_catalog.pg_stat_all_tables s join pg_catalog.pg_class c on c.oid = s.relid where c.relpersistence <> 't'`;

/** An open database. Calls run one after the other, in the order they are made. */
export class Database extends Queryable {
  readonly #s: Session; #last: Promise<unknown> = Promise.resolve(); #closing: Promise<void> | null = null; #timer: any = null; readonly #tidy: boolean;
  constructor(backend: Backend, options: ClientOptions = {}) { super(); this.#s = new Session(backend, options); this.#tidy = options.autovacuum !== false; }

  /** Wait for those who came first, then have the session alone. */
  #alone<T>(work: (s: Session) => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error('the database is closed')); clearTimeout(this.#timer);
    const run = this.#last.then(async () => {
      if (this.#s.ended) throw new Error('the database is closed');
      try { return await work(this.#s); }
      finally {
        // The last reply can itself end the session. Release workers and
        // storage locks before the caller can try to reopen the database.
        if (this.#s.ended) await this.#s.close().catch(() => {});
        else if (!this.closed && this.#tidy && this.#s.changed) this.#later();
      }
    });
    this.#last = run.catch(() => {});
    return run;
  }
  #later(): void { clearTimeout(this.#timer); this.#timer = setTimeout(() => { if (!this.#closing) this.#last = this.#last.then(() => this.#clean()); }, IDLE); (this.#timer as any).unref?.(); }
  /** What autovacuum does on a server. */
  async #clean(): Promise<void> {
    const s = this.#s;
    if (s.ended || s.status !== 'I' || this.#closing) return;
    try {
      const { rows } = await s.query<{ name: string; vacuum: boolean; analyze: boolean }>(STALE);
      for (const t of rows) if ((t.vacuum || t.analyze) && !this.#closing) await s.query(`${t.vacuum ? `vacuum${t.analyze ? ' (analyze)' : ''}` : 'analyze'} ${t.name}`);
    } catch { /* it is tried again after the next change */ }
    s.changed = false;
    if (s.ended) await s.close().catch(() => {});
  }

  /** Signals are checked before execution. Interruptible backends can also stop a running statement. */
  get cancellation(): 'before-start' | 'in-flight' {
    return this.#s.supportsInterrupt ? 'in-flight' : 'before-start';
  }
  /** True once close() was called or the server ended the session. */
  get closed(): boolean { return this.#closing !== null || this.#s.ended; }
  /** Settings the server reports, such as server_version and TimeZone. */
  get parameters(): ReadonlyMap<string, string> { return this.#s.parameters; }
  async query<T = Row>(query: string | Sql, params?: readonly any[], options?: QueryOptions): Promise<Result<T>> {
    const input = captureQuery(query, params);
    return this.#alone((s) => stoppable(s, options?.signal, () => s.query<T>(input.text, input.params, options)));
  }
  exec(script: string, options?: QueryOptions): Promise<Result[]> { return this.#alone((s) => stoppable(s, options?.signal, () => s.exec(script, options))); }
  async copyFrom(command: string, data: CopyInput): Promise<number> {
    const input = captureCopy(data);
    return this.#alone((s) => s.copyFrom(command, input));
  }
  copyTo(command: string): Promise<Uint8Array> { return this.#alone((s) => s.copyTo(command)); }
  transaction<T>(work: (tx: Transaction) => Promise<T> | T, options?: TransactionOptions): Promise<T> { return this.#alone((s) => runTransaction(s, work, 0, options)); }
  /** Call a function for every NOTIFY on a channel. Gives a function that stops it. */
  async listen(channel: string, callback: (payload: string) => void): Promise<() => Promise<void>> {
    // LISTEN and UNLISTEN take effect at commit. Keep the callback registry
    // in step with the server, including when the same function is used twice.
    const listener = (payload: string) => callback(payload);
    await this.#alone(async s => {
      if (s.status !== 'I') throw new Error('finish the open transaction before calling db.listen()');
      const set = s.listeners.get(channel) ?? new Set();
      if (!set.size) await s.exec(`listen ${quoteIdentifier(channel)}`);
      set.add(listener);
      s.listeners.set(channel, set);
    });
    return () => this.#alone(async s => {
      const set = s.listeners.get(channel);
      if (!set?.has(listener)) return;
      if (s.status !== 'I') throw new Error('finish the open transaction before stopping a listener');
      if (set.size === 1) {
        await s.exec(`unlisten ${quoteIdentifier(channel)}`);
        s.listeners.delete(channel);
      }
      set.delete(listener);
    });
  }
  /** Send messages of the PostgreSQL protocol and get the answer, for drivers and proxies. The startup message is already done. */
  protocol(messages: Uint8Array): Promise<Uint8Array> { return this.#alone((s) => s.protocol(messages)); }
  /** A worker can accept COPY data after sending CopyInResponse. The callback gets
   * each intermediate reply exactly once. Return one complete frontend message
   * per call, or null for end of input. The promise returns the final reply. */
  protocolWithInput(messages: Uint8Array, read: ProtocolInput): Promise<Uint8Array> {
    return this.#alone(s => s.protocol(messages, read));
  }
  /** A gzip or raw checkpoint. Both formats can be passed to `open` as `load`. */
  save({ compression = 'gzip' }: SaveOptions = {}): Promise<Uint8Array> {
    return this.#alone(async (s) => {
      if (compression !== 'gzip' && compression !== 'none') throw new TypeError("compression must be 'gzip' or 'none'");
      if (s.status !== 'I') throw new Error('a transaction is open');
      await s.exec('checkpoint (flush_unlogged)');
      return s.save(compression);
    });
  }
  /** Relative to the preceding incremental checkpoint or the original load image.
   * A fresh database starts with all pages. Ordinary save() calls leave this chain intact. */
  saveIncremental(): Promise<IncrementalCheckpoint> {
    return this.#alone(async s => {
      if (s.status !== 'I') throw new Error('a transaction is open');
      await s.exec('checkpoint (flush_unlogged)');
      return s.saveIncremental();
    });
  }
  /** Finish what is running and shut the database down. */
  close(): Promise<void> { if (!this.#closing) { clearTimeout(this.#timer); this.#closing = this.#last.then(() => this.#s.close()); } return this.#closing; }
  [Symbol.asyncDispose](): Promise<void> { return this.close(); }
}

/** Match DatabaseError and optionally narrow its SQLSTATE. */
export function isDatabaseError<Code extends DatabaseError['code']>(
  error: unknown, code: Code, ...others: Code[]
): error is DatabaseError & { readonly code: Code };
export function isDatabaseError(
  error: unknown, ...codes: DatabaseError['code'][]
): error is DatabaseError;
export function isDatabaseError(
  error: unknown, ...codes: DatabaseError['code'][]
): error is DatabaseError {
  return error instanceof DatabaseError &&
    (codes.length === 0 || codes.includes(error.code));
}
