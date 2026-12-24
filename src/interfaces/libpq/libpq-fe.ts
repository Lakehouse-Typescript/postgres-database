import { Arr, Layout, Mem, Ptr, Struct, View, allocator, asView, bare, elemAt, getPtr, reserve, reserved, setPtr } from '../../runtime/c.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { PGconn, PGresult } from './libpq-int.ts';

export const PG_COPYRES_ATTRS = 1;
export const PG_COPYRES_TUPLES = 2;
export const PG_COPYRES_NOTICEHOOKS = 8;
export const PG_COPYRES_EVENTS = 4;
export const PQ_QUERY_PARAM_MAX_LIMIT = 65535;
export const PQTRACE_SUPPRESS_TIMESTAMPS = 1;
export const PQTRACE_REGRESS_MODE = 2;
export const CONNECTION_OK: number = 0;
export const CONNECTION_BAD: number = 1;
export const CONNECTION_STARTED: number = 2;
export const CONNECTION_MADE: number = 3;
export const CONNECTION_AWAITING_RESPONSE: number = 4;
export const CONNECTION_AUTH_OK: number = 5;
export const CONNECTION_SETENV: number = 6;
export const CONNECTION_SSL_STARTUP: number = 7;
export const CONNECTION_NEEDED: number = 8;
export const CONNECTION_CHECK_WRITABLE: number = 9;
export const CONNECTION_CONSUME: number = 10;
export const CONNECTION_GSS_STARTUP: number = 11;
export const CONNECTION_CHECK_TARGET: number = 12;
export const CONNECTION_CHECK_STANDBY: number = 13;
export const CONNECTION_ALLOCATED: number = 14;
export const CONNECTION_AUTHENTICATING: number = 15;
export const PGRES_EMPTY_QUERY: number = 0;
export const PGRES_COMMAND_OK: number = 1;
export const PGRES_TUPLES_OK: number = 2;
export const PGRES_COPY_OUT: number = 3;
export const PGRES_COPY_IN: number = 4;
export const PGRES_BAD_RESPONSE: number = 5;
export const PGRES_NONFATAL_ERROR: number = 6;
export const PGRES_FATAL_ERROR: number = 7;
export const PGRES_COPY_BOTH: number = 8;
export const PGRES_SINGLE_TUPLE: number = 9;
export const PGRES_PIPELINE_SYNC: number = 10;
export const PGRES_PIPELINE_ABORTED: number = 11;
export const PGRES_TUPLES_CHUNK: number = 12;
export const PGRES_POLLING_FAILED: number = 0;
export const PGRES_POLLING_READING: number = 1;
export const PGRES_POLLING_WRITING: number = 2;
export const PGRES_POLLING_OK: number = 3;
export const PGRES_POLLING_ACTIVE: number = 4;
export const PQAUTHDATA_PROMPT_OAUTH_DEVICE: number = 0;
export const PQAUTHDATA_OAUTH_BEARER_TOKEN: number = 1;
export const PQAUTHDATA_OAUTH_BEARER_TOKEN_V2: number = 2;
export const PQTRANS_IDLE: number = 0;
export const PQTRANS_ACTIVE: number = 1;
export const PQTRANS_INTRANS: number = 2;
export const PQTRANS_INERROR: number = 3;
export const PQTRANS_UNKNOWN: number = 4;

/** PGpipelineStatus - Current status of pipeline mode */

export const PQ_PIPELINE_OFF: number = 0;
export const PQ_PIPELINE_ON: number = 1;
export const PQ_PIPELINE_ABORTED: number = 2;
export const PQERRORS_TERSE: number = 0;
export const PQERRORS_DEFAULT: number = 1;
export const PQERRORS_VERBOSE: number = 2;
export const PQERRORS_SQLSTATE: number = 3;
export const PQSHOW_CONTEXT_NEVER: number = 0;
export const PQSHOW_CONTEXT_ERRORS: number = 1;
export const PQSHOW_CONTEXT_ALWAYS: number = 2;
export const PQPING_OK: number = 0;
export const PQPING_REJECT: number = 1;
export const PQPING_NO_RESPONSE: number = 2;
export const PQPING_NO_ATTEMPT: number = 3;
export type PQnoticeReceiver = (a0: any, a1: PGresult) => void;
export type ConnStatusType = number;
export type ExecStatusType = number;
export type PostgresPollingStatusType = number;
export type PQauthDataHook_type = (a0: PGauthData, a1: PGconn, a2: any) => number;
export type PGauthData = number;
export type PGTransactionStatusType = number;
export type PGpipelineStatus = number;
export type PGVerbosity = number;
export type PGContextVisibility = number;
export type PQnoticeProcessor = (a0: any, a1: Ptr) => void;
export type pgthreadlock_t = (a0: number) => void;
export type PGPing = number;
export type pg_usec_time_t = bigint;
export type PQsslKeyPassHook_OpenSSL_type = (a0: Ptr, a1: number, a2: PGconn) => number;

/**
 * PGnotify represents the occurrence of a NOTIFY message.
 * Ideally this would be an opaque typedef, but it's so simple that it's
 * unlikely to change.
 * NOTE: in Postgres 6.4 and later, the be_pid is the notifying backend's,
 * whereas in earlier versions it was always your own backend's PID.
 */
export class PGnotify extends Struct {
  /** notification condition name */
  relname: Ptr = null;
  /** process ID of notifying server process */
  be_pid: number = 0;
  /** notification parameter */
  extra: Ptr = null;
  /** list link */
  next: PGnotify = null;
  $copy(s: any): void { this.relname = s.relname; this.be_pid = s.be_pid; this.extra = s.extra; this.next = s.next; }
  $clear(): void { this.relname = null; this.be_pid = 0; this.extra = null; this.next = null; }
  static at(p: PGnotify, i: number): PGnotify { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["relname", 0, "ptr", 0], ["be_pid", 8, "i32", 0], ["extra", 16, "ptr", 0], ["next", 24, "ptr", 0]];
}

/**
 * Structure for the conninfo parameter definitions returned by PQconndefaults
 * or PQconninfoParse.
 *
 * All fields except "val" point at static strings which must not be altered.
 * "val" is either NULL or a malloc'd current-value string.  PQconninfoFree()
 * will release both the val strings and the PQconninfoOption array itself.
 */
export class PQconninfoOption extends Struct {
  /** The keyword of the option */
  keyword: Ptr = null;
  /** Fallback environment variable name */
  envvar: Ptr = null;
  /** Fallback compiled in default value */
  compiled: Ptr = null;
  /** Option's current value, or NULL */
  val: Ptr = null;
  /** Label for field in connect dialog */
  label: Ptr = null;
  dispchar: Ptr = null;
  /** Field size in characters for dialog */
  dispsize: number = 0;
  $copy(s: any): void { this.keyword = s.keyword; this.envvar = s.envvar; this.compiled = s.compiled; this.val = s.val; this.label = s.label; this.dispchar = s.dispchar; this.dispsize = s.dispsize; }
  $clear(): void { this.keyword = null; this.envvar = null; this.compiled = null; this.val = null; this.label = null; this.dispchar = null; this.dispsize = 0; }
  static at(p: PQconninfoOption, i: number): PQconninfoOption { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["keyword", 0, "ptr", 0], ["envvar", 8, "ptr", 0], ["compiled", 16, "ptr", 0], ["val", 24, "ptr", 0], ["label", 32, "ptr", 0], ["dispchar", 40, "ptr", 0], ["dispsize", 48, "i32", 0]];
}

/** PQArgBlock -- structure for PQfn() arguments */
export class PQArgBlock extends Struct {
  len: number = 0;
  isint: number = 0;
  u: PQArgBlock_u = new PQArgBlock_u();
  $copy(s: any): void { this.len = s.len; this.isint = s.isint; this.u.$set(s.u); }
  $clear(): void { this.len = 0; this.isint = 0; this.u.$zero(); }
  static at(p: PQArgBlock, i: number): PQArgBlock { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["len", 0, "i32", 0], ["isint", 4, "i32", 0], ["u", 8, "obj", 0, () => PQArgBlock_u]];
}

export class PQArgBlock_u extends Struct {
  /** can't use void (dec compiler barfs) */
  ptr: Arr<number> = null;
  integer: number = 0;
  $copy(s: any): void { this.ptr = s.ptr; this.integer = s.integer; }
  $clear(): void { this.ptr = null; this.integer = 0; }
  static at(p: PQArgBlock_u, i: number): PQArgBlock_u { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ptr", 0, "ptr", 0], ["integer", 0, "i32", 0]];
}

/** PGresAttDesc -- Data about a single attribute (column) of a query result */
export class PGresAttDesc extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** column name */
  get name(): Ptr { return getPtr(this.$m, this.$o, Ptr) as any; }
  set name(v: Ptr) { setPtr(this.$m, this.$o, v); }
  /** source table, if known */
  get tableid(): Oid { return this.$m.getU32(this.$o + 8); }
  set tableid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  /** source column, if known */
  get columnid(): number { return this.$m.getI32(this.$o + 12); }
  set columnid(v: number) { this.$m.setI32(this.$o + 12, v); }
  /** format code for value (text/binary) */
  get format(): number { return this.$m.getI32(this.$o + 16); }
  set format(v: number) { this.$m.setI32(this.$o + 16, v); }
  /** type id */
  get typid(): Oid { return this.$m.getU32(this.$o + 20); }
  set typid(v: Oid) { this.$m.setU32(this.$o + 20, v); }
  /** type size */
  get typlen(): number { return this.$m.getI32(this.$o + 24); }
  set typlen(v: number) { this.$m.setI32(this.$o + 24, v); }
  /** type-specific modifier info */
  get atttypmod(): number { return this.$m.getI32(this.$o + 28); }
  set atttypmod(v: number) { this.$m.setI32(this.$o + 28, v); }
  static of(p: any): PGresAttDesc { return p === null || p.constructor === PGresAttDesc ? p : p.$m !== undefined ? new PGresAttDesc(p.$m, p.$o) : asView(PGresAttDesc, p); }
  static at(p: Ptr, i: number): PGresAttDesc { return new PGresAttDesc(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): PGresAttDesc { return new PGresAttDesc(p.$m, p.$o + n); }
  static alloc(n: number = 32): PGresAttDesc { const o = reserve(n); return new PGresAttDesc(reserved, o); }
  static palloc(n: number = 32): PGresAttDesc { const o = allocator.take(allocator.current(), n); return new PGresAttDesc(reserved, o); }
  static $size = 32;
}

/** Authdata for PQAUTHDATA_OAUTH_BEARER_TOKEN */
export class PGoauthBearerRequest extends Struct {
  /** OIDC discovery URI */
  openid_configuration: Ptr = null;
  /** required scope(s), or NULL */
  scope: Ptr = null;
  async: (a0: PGconn, a1: PGoauthBearerRequest, a2: Arr<number>) => PostgresPollingStatusType = null;
  cleanup: (a0: PGconn, a1: PGoauthBearerRequest) => void = null;
  token: Ptr = null;
  user: any = null;
  $copy(s: any): void { this.openid_configuration = s.openid_configuration; this.scope = s.scope; this.async = s.async; this.cleanup = s.cleanup; this.token = s.token; this.user = s.user; }
  $clear(): void { this.openid_configuration = null; this.scope = null; this.async = null; this.cleanup = null; this.token = null; this.user = null; }
  static at(p: PGoauthBearerRequest, i: number): PGoauthBearerRequest { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["openid_configuration", 0, "ptr", 0], ["scope", 8, "ptr", 0], ["async", 16, "ptr", 0], ["cleanup", 24, "ptr", 0], ["token", 32, "ptr", 0], ["user", 40, "ptr", 0]];
}

/** Authdata for PQAUTHDATA_OAUTH_BEARER_TOKEN_V2 */
export class PGoauthBearerRequestV2 extends bare(PGoauthBearerRequest) {
  issuer: Ptr = null;
  error: Ptr = null;
  constructor() { super(); this.openid_configuration = null; this.scope = null; this.async = null; this.cleanup = null; this.token = null; this.user = null; }
  $copy(s: any): void { super.$copy(s); this.issuer = s.issuer; this.error = s.error; }
  $clear(): void { super.$clear(); this.issuer = null; this.error = null; }
  static at(p: PGoauthBearerRequestV2, i: number): PGoauthBearerRequestV2 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["issuer", 48, "ptr", 0], ["error", 56, "ptr", 0]];
}
