import { pg_prng_state } from '../../include/common/pg_prng.ts';
import { PQExpBufferData } from '../../include/interfaces/libpq/pqexpbuffer.ts';
import { SockAddr } from '../../include/libpq/pqcomm.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, fieldBox, getPtr, memset, newArray, newBytes, reserve, reserved, setArr, setPtr, zeroArr } from '../../runtime/c.ts';
import type { PGEventProc } from '../../include/interfaces/libpq/libpq-events.ts';
import type { AddrInfo, ProtocolVersion } from '../../include/libpq/pqcomm.ts';
import type { pgsocket } from '../../include/port.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { pg_fe_sasl_mech } from './fe-auth-sasl.ts';
import type { ConnStatusType, ExecStatusType, PGContextVisibility, PGTransactionStatusType, PGVerbosity, PGnotify, PGpipelineStatus, PGresAttDesc, PQnoticeProcessor, PQnoticeReceiver, PostgresPollingStatusType } from './libpq-fe.ts';
import type { SSL, X509 } from '../../runtime/openssl.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const AUTH_RESPONSE_SASL_INITIAL = 73;
export const AUTH_RESPONSE_SASL = 83;
export const AUTH_RESPONSE_PASSWORD = 80;
export const ENC_SSL = 4;
export const ENC_GSSAPI = 2;
export const ENC_ERROR = 0;
export const ENC_PLAINTEXT = 1;
export const NULL_LEN = -1;
export const OUTBUFFER_THRESHOLD = 65536;
export const CMDSTATUS_LEN = 64;
export const AUTH_RESPONSE_GSS = 71;

/** PGAsyncStatusType defines the state of the query-execution state machine */

export const PGASYNC_IDLE: number = 0;
export const PGASYNC_BUSY: number = 1;
export const PGASYNC_READY: number = 2;
export const PGASYNC_READY_MORE: number = 3;
export const PGASYNC_COPY_IN: number = 4;
export const PGASYNC_COPY_OUT: number = 5;
export const PGASYNC_COPY_BOTH: number = 6;
export const PGASYNC_PIPELINE_IDLE: number = 7;

/** Target server type (decoded value of target_session_attrs) */

export const SERVER_TYPE_ANY: number = 0;
export const SERVER_TYPE_READ_WRITE: number = 1;
export const SERVER_TYPE_READ_ONLY: number = 2;
export const SERVER_TYPE_PRIMARY: number = 3;
export const SERVER_TYPE_STANDBY: number = 4;
export const SERVER_TYPE_PREFER_STANDBY: number = 5;
export const SERVER_TYPE_PREFER_STANDBY_PASS2: number = 6;

/** Target server type (decoded value of load_balance_hosts) */

export const LOAD_BALANCE_DISABLE: number = 0;
export const LOAD_BALANCE_RANDOM: number = 1;

/** Boolean value plus a not-known state, for GUCs we might have to fetch */

export const PG_BOOL_UNKNOWN: number = 0;
export const PG_BOOL_YES: number = 1;
export const PG_BOOL_NO: number = 2;

/** Host address type enum for struct pg_conn_host */

export const CHT_HOST_NAME: number = 0;
export const CHT_HOST_ADDRESS: number = 1;
export const CHT_UNIX_SOCKET: number = 2;

/**
 * PGQueryClass tracks which query protocol is in use for each command queue
 * entry, or special operation in execution
 */

export const PGQUERY_SIMPLE: number = 0;
export const PGQUERY_EXTENDED: number = 1;
export const PGQUERY_PREPARE: number = 2;
export const PGQUERY_DESCRIBE: number = 3;
export const PGQUERY_SYNC: number = 4;
export const PGQUERY_CLOSE: number = 5;
export type PGAsyncStatusType = number;
export type PGTargetServerType = number;
export type PGLoadBalanceType = number;
export type PGTernaryBool = number;
export type pg_conn_host_type = number;
export type PGQueryClass = number;

export class PGresult_data extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** link to next block, or NULL */
  get next(): PGresult_data { return getPtr(this.$m, this.$o, PGresult_data) as any; }
  set next(v: PGresult_data) { setPtr(this.$m, this.$o, v); }
  /** dummy for accessing block as bytes */
  space$at(i: number): number { return this.$m.getI8(this.$o + i); }
  space$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get space(): Ptr { return new Ptr(this.$m, this.$o); }
  set space(v: Ptr) { setArr(this.space, v, 1); }
  static of(p: any): PGresult_data { return p === null || p.constructor === PGresult_data ? p : p.$m !== undefined ? new PGresult_data(p.$m, p.$o) : asView(PGresult_data, p); }
  static at(p: Ptr, i: number): PGresult_data { return new PGresult_data(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): PGresult_data { return new PGresult_data(p.$m, p.$o + n); }
  static alloc(n: number = 8): PGresult_data { const o = reserve(n); return new PGresult_data(reserved, o); }
  static palloc(n: number = 8): PGresult_data { const o = allocator.take(allocator.current(), n); return new PGresult_data(reserved, o); }
  static $size = 8;
}

/** Data about a single parameter of a prepared statement */
export class PGresParamDesc extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** type id */
  get typid(): Oid { return this.$m.getU32(this.$o); }
  set typid(v: Oid) { this.$m.setU32(this.$o, v); }
  static of(p: any): PGresParamDesc { return p === null || p.constructor === PGresParamDesc ? p : p.$m !== undefined ? new PGresParamDesc(p.$m, p.$o) : asView(PGresParamDesc, p); }
  static at(p: Ptr, i: number): PGresParamDesc { return new PGresParamDesc(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): PGresParamDesc { return new PGresParamDesc(p.$m, p.$o + n); }
  static alloc(n: number = 4): PGresParamDesc { const o = reserve(n); return new PGresParamDesc(reserved, o); }
  static palloc(n: number = 4): PGresParamDesc { const o = allocator.take(allocator.current(), n); return new PGresParamDesc(reserved, o); }
  static $size = 4;
}

export class PGresAttValue extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** length in bytes of the value */
  get len(): number { return this.$m.getI32(this.$o); }
  set len(v: number) { this.$m.setI32(this.$o, v); }
  /** actual value, plus terminating zero byte */
  get value(): Ptr { return getPtr(this.$m, this.$o + 8, Ptr) as any; }
  set value(v: Ptr) { setPtr(this.$m, this.$o + 8, v); }
  static of(p: any): PGresAttValue { return p === null || p.constructor === PGresAttValue ? p : p.$m !== undefined ? new PGresAttValue(p.$m, p.$o) : asView(PGresAttValue, p); }
  static at(p: Ptr, i: number): PGresAttValue { return new PGresAttValue(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): PGresAttValue { return new PGresAttValue(p.$m, p.$o + n); }
  static alloc(n: number = 16): PGresAttValue { const o = reserve(n); return new PGresAttValue(reserved, o); }
  static palloc(n: number = 16): PGresAttValue { const o = allocator.take(allocator.current(), n); return new PGresAttValue(reserved, o); }
  static $size = 16;
}

/** Typedef for message-field list entries */
export class PGMessageField extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** list link */
  get next(): PGMessageField { return getPtr(this.$m, this.$o, PGMessageField) as any; }
  set next(v: PGMessageField) { setPtr(this.$m, this.$o, v); }
  /** field code */
  get code(): number { return this.$m.getI8(this.$o + 8); }
  set code(v: number) { this.$m.setI8(this.$o + 8, v); }
  /** value, nul-terminated */
  contents$at(i: number): number { return this.$m.getI8(this.$o + 9 + i); }
  contents$put(i: number, v: number): number { this.$m.setI8(this.$o + 9 + i, v); return v; }
  get contents(): Ptr { return new Ptr(this.$m, this.$o + 9); }
  set contents(v: Ptr) { setArr(this.contents, v, -1); }
  static of(p: any): PGMessageField { return p === null || p.constructor === PGMessageField ? p : p.$m !== undefined ? new PGMessageField(p.$m, p.$o) : asView(PGMessageField, p); }
  static at(p: Ptr, i: number): PGMessageField { return new PGMessageField(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): PGMessageField { return new PGMessageField(p.$m, p.$o + n); }
  static alloc(n: number = 16): PGMessageField { const o = reserve(n); return new PGMessageField(reserved, o); }
  static palloc(n: number = 16): PGMessageField { const o = allocator.take(allocator.current(), n); return new PGMessageField(reserved, o); }
  static $size = 16;
}

/** Fields needed for notice handling */
export class PGNoticeHooks extends Struct {
  /** notice message receiver */
  noticeRec: PQnoticeReceiver = null;
  noticeRecArg: any = null;
  /** notice message processor */
  noticeProc: PQnoticeProcessor = null;
  noticeProcArg: any = null;
  $copy(s: any): void { this.noticeRec = s.noticeRec; this.noticeRecArg = s.noticeRecArg; this.noticeProc = s.noticeProc; this.noticeProcArg = s.noticeProcArg; }
  $clear(): void { this.noticeRec = null; this.noticeRecArg = null; this.noticeProc = null; this.noticeProcArg = null; }
  static at(p: PGNoticeHooks, i: number): PGNoticeHooks { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["noticeRec", 0, "ptr", 0], ["noticeRecArg", 8, "ptr", 0], ["noticeProc", 16, "ptr", 0], ["noticeProcArg", 24, "ptr", 0]];
}

export class PGEvent extends Struct {
  /** the function to call on events */
  proc: PGEventProc = null;
  /** used only for error messages */
  name: Ptr = null;
  /** pointer supplied at registration time */
  passThrough: any = null;
  /** optional state (instance) data */
  data: any = null;
  /** T if RESULTCREATE/COPY succeeded */
  resultInitialized: boolean = false;
  $copy(s: any): void { this.proc = s.proc; this.name = s.name; this.passThrough = s.passThrough; this.data = s.data; this.resultInitialized = s.resultInitialized; }
  $clear(): void { this.proc = null; this.name = null; this.passThrough = null; this.data = null; this.resultInitialized = false; }
  static at(p: PGEvent, i: number): PGEvent { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["proc", 0, "ptr", 0], ["name", 8, "ptr", 0], ["passThrough", 16, "ptr", 0], ["data", 24, "ptr", 0], ["resultInitialized", 32, "bool", 0]];
}

export class PGresult extends Struct {
  ntups: number = 0;
  numAttributes$v: number = 0;
  numAttributes$p: Arr<number> = null;
  get numAttributes(): number { const p = this.numAttributes$p; return p === null ? this.numAttributes$v : p[0]; }
  set numAttributes(v: number) { const p = this.numAttributes$p; if (p === null) this.numAttributes$v = v; else p[0] = v; }
  get numAttributes$(): Arr<number> { return (this.numAttributes$p ??= fieldBox(this.numAttributes$v, "i32")); }
  attDescs: PGresAttDesc = null;
  tuples: Arr<PGresAttValue> = null;
  /** allocated size of tuples array */
  tupArrSize: number = 0;
  numParameters$v: number = 0;
  numParameters$p: Arr<number> = null;
  get numParameters(): number { const p = this.numParameters$p; return p === null ? this.numParameters$v : p[0]; }
  set numParameters(v: number) { const p = this.numParameters$p; if (p === null) this.numParameters$v = v; else p[0] = v; }
  get numParameters$(): Arr<number> { return (this.numParameters$p ??= fieldBox(this.numParameters$v, "i32")); }
  paramDescs: PGresParamDesc = null;
  resultStatus: ExecStatusType = 0;
  /** cmd status from the query */
  cmdStatus: Ptr = newBytes(64);
  binary: number = 0;
  noticeHooks: PGNoticeHooks = new PGNoticeHooks();
  events: PGEvent = null;
  nEvents: number = 0;
  /** encoding id */
  client_encoding: number = 0;
  /** error message, or NULL if no error */
  errMsg: Ptr = null;
  /** message broken into fields */
  errFields: PGMessageField = null;
  /** text of triggering query, if available */
  errQuery: Ptr = null;
  null_field: Ptr = newBytes(1);
  /** most recently allocated block */
  curBlock: PGresult_data = null;
  /** start offset of free space in block */
  curOffset: number = 0;
  /** number of free bytes remaining in block */
  spaceLeft: number = 0;
  /** total space allocated for this PGresult */
  memorySize$v: number = 0;
  memorySize$p: Arr<number> = null;
  get memorySize(): number { const p = this.memorySize$p; return p === null ? this.memorySize$v : p[0]; }
  set memorySize(v: number) { const p = this.memorySize$p; if (p === null) this.memorySize$v = v; else p[0] = v; }
  get memorySize$(): Arr<number> { return (this.memorySize$p ??= fieldBox(this.memorySize$v, "un64")); }
  $copy(s: any): void { this.ntups = s.ntups; this.numAttributes = s.numAttributes; this.attDescs = s.attDescs; this.tuples = s.tuples; this.tupArrSize = s.tupArrSize; this.numParameters = s.numParameters; this.paramDescs = s.paramDescs; this.resultStatus = s.resultStatus; setArr(this.cmdStatus, s.cmdStatus, 64); this.binary = s.binary; this.noticeHooks.$set(s.noticeHooks); this.events = s.events; this.nEvents = s.nEvents; this.client_encoding = s.client_encoding; this.errMsg = s.errMsg; this.errFields = s.errFields; this.errQuery = s.errQuery; setArr(this.null_field, s.null_field, 1); this.curBlock = s.curBlock; this.curOffset = s.curOffset; this.spaceLeft = s.spaceLeft; this.memorySize = s.memorySize; }
  $clear(): void { this.ntups = 0; this.numAttributes = 0; this.attDescs = null; this.tuples = null; this.tupArrSize = 0; this.numParameters = 0; this.paramDescs = null; this.resultStatus = 0; zeroArr(this.cmdStatus, "mem", 64, null); this.binary = 0; this.noticeHooks.$zero(); this.events = null; this.nEvents = 0; this.client_encoding = 0; this.errMsg = null; this.errFields = null; this.errQuery = null; zeroArr(this.null_field, "mem", 1, null); this.curBlock = null; this.curOffset = 0; this.spaceLeft = 0; this.memorySize = 0; }
  static at(p: PGresult, i: number): PGresult { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 216;
  static $layout: Layout = [["ntups", 0, "i32", 0], ["numAttributes", 4, "i32", 0], ["attDescs", 8, "ptr", 0], ["tuples", 16, "ptr", 0], ["tupArrSize", 24, "i32", 0], ["numParameters", 28, "i32", 0], ["paramDescs", 32, "ptr", 0], ["resultStatus", 40, "e32", 0], ["cmdStatus", 44, "mem[]", 64], ["binary", 108, "i32", 0], ["noticeHooks", 112, "obj", 0, () => PGNoticeHooks], ["events", 144, "ptr", 0], ["nEvents", 152, "i32", 0], ["client_encoding", 156, "i32", 0], ["errMsg", 160, "ptr", 0], ["errFields", 168, "ptr", 0], ["errQuery", 176, "ptr", 0], ["null_field", 184, "mem[]", 1], ["curBlock", 192, "ptr", 0], ["curOffset", 200, "i32", 0], ["spaceLeft", 204, "i32", 0], ["memorySize", 208, "un64", 0]];
}

/** Typedef for the EnvironmentOptions[] array */
export class PQEnvironmentOption extends Struct {
  /** name of an environment variable */
  envName: Ptr = null;
  /** name of corresponding SET variable */
  pgName: Ptr = null;
  $copy(s: any): void { this.envName = s.envName; this.pgName = s.pgName; }
  $clear(): void { this.envName = null; this.pgName = null; }
  static at(p: PQEnvironmentOption, i: number): PQEnvironmentOption { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["envName", 0, "ptr", 0], ["pgName", 8, "ptr", 0]];
}

/** Typedef for parameter-status list entries */
export class pgParameterStatus extends Struct {
  /** list link */
  next: pgParameterStatus = null;
  /** parameter name */
  name: Ptr = null;
  /** parameter value */
  value: Ptr = null;
  $copy(s: any): void { this.next = s.next; this.name = s.name; this.value = s.value; }
  $clear(): void { this.next = null; this.name = null; this.value = null; }
  static at(p: pgParameterStatus, i: number): pgParameterStatus { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["next", 0, "ptr", 0], ["name", 8, "ptr", 0], ["value", 16, "ptr", 0]];
}

/** large-object-access data ... allocated only if large-object code is used. */
export class PGlobjfuncs extends Struct {
  /** OID of backend function lo_open */
  fn_lo_open: Oid = 0;
  /** OID of backend function lo_close */
  fn_lo_close: Oid = 0;
  /** OID of backend function lo_creat */
  fn_lo_creat: Oid = 0;
  /** OID of backend function lo_create */
  fn_lo_create: Oid = 0;
  /** OID of backend function lo_unlink */
  fn_lo_unlink: Oid = 0;
  /** OID of backend function lo_lseek */
  fn_lo_lseek: Oid = 0;
  /** OID of backend function lo_lseek64 */
  fn_lo_lseek64: Oid = 0;
  /** OID of backend function lo_tell */
  fn_lo_tell: Oid = 0;
  /** OID of backend function lo_tell64 */
  fn_lo_tell64: Oid = 0;
  /** OID of backend function lo_truncate */
  fn_lo_truncate: Oid = 0;
  /** OID of function lo_truncate64 */
  fn_lo_truncate64: Oid = 0;
  /** OID of backend function LOread */
  fn_lo_read: Oid = 0;
  /** OID of backend function LOwrite */
  fn_lo_write: Oid = 0;
  $copy(s: any): void { this.fn_lo_open = s.fn_lo_open; this.fn_lo_close = s.fn_lo_close; this.fn_lo_creat = s.fn_lo_creat; this.fn_lo_create = s.fn_lo_create; this.fn_lo_unlink = s.fn_lo_unlink; this.fn_lo_lseek = s.fn_lo_lseek; this.fn_lo_lseek64 = s.fn_lo_lseek64; this.fn_lo_tell = s.fn_lo_tell; this.fn_lo_tell64 = s.fn_lo_tell64; this.fn_lo_truncate = s.fn_lo_truncate; this.fn_lo_truncate64 = s.fn_lo_truncate64; this.fn_lo_read = s.fn_lo_read; this.fn_lo_write = s.fn_lo_write; }
  $clear(): void { this.fn_lo_open = 0; this.fn_lo_close = 0; this.fn_lo_creat = 0; this.fn_lo_create = 0; this.fn_lo_unlink = 0; this.fn_lo_lseek = 0; this.fn_lo_lseek64 = 0; this.fn_lo_tell = 0; this.fn_lo_tell64 = 0; this.fn_lo_truncate = 0; this.fn_lo_truncate64 = 0; this.fn_lo_read = 0; this.fn_lo_write = 0; }
  static at(p: PGlobjfuncs, i: number): PGlobjfuncs { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 52;
  static $layout: Layout = [["fn_lo_open", 0, "u32", 0], ["fn_lo_close", 4, "u32", 0], ["fn_lo_creat", 8, "u32", 0], ["fn_lo_create", 12, "u32", 0], ["fn_lo_unlink", 16, "u32", 0], ["fn_lo_lseek", 20, "u32", 0], ["fn_lo_lseek64", 24, "u32", 0], ["fn_lo_tell", 28, "u32", 0], ["fn_lo_tell64", 32, "u32", 0], ["fn_lo_truncate", 36, "u32", 0], ["fn_lo_truncate64", 40, "u32", 0], ["fn_lo_read", 44, "u32", 0], ["fn_lo_write", 48, "u32", 0]];
}

/**
 * PGdataValue represents a data field value being passed to a row processor.
 * It could be either text or binary data; text data is not zero-terminated.
 * A SQL NULL is represented by len < 0; then value is still valid but there
 * are no data bytes there.
 */
export class PGdataValue extends Struct {
  /** data length in bytes, or <0 if NULL */
  len: number = 0;
  /** data value, without zero-termination */
  value: Ptr = null;
  $copy(s: any): void { this.len = s.len; this.value = s.value; }
  $clear(): void { this.len = 0; this.value = null; }
  static at(p: PGdataValue, i: number): PGdataValue { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["len", 0, "i32", 0], ["value", 8, "ptr", 0]];
}

/** An entry in the pending command queue. */
export class PGcmdQueueEntry extends Struct {
  /** Query type */
  queryclass: PGQueryClass = 0;
  /** SQL command, or NULL if none/unknown/OOM */
  query: Ptr = null;
  /** list link */
  next: PGcmdQueueEntry = null;
  $copy(s: any): void { this.queryclass = s.queryclass; this.query = s.query; this.next = s.next; }
  $clear(): void { this.queryclass = 0; this.query = null; this.next = null; }
  static at(p: PGcmdQueueEntry, i: number): PGcmdQueueEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["queryclass", 0, "e32", 0], ["query", 8, "ptr", 0], ["next", 16, "ptr", 0]];
}

/**
 * pg_conn_host stores all information about each of possibly several hosts
 * mentioned in the connection string.  Most fields are derived by splitting
 * the relevant connection parameter (e.g., pghost) at commas.
 */
export class pg_conn_host extends Struct {
  /** type of host address */
  type: pg_conn_host_type = 0;
  /** host name or socket path */
  host: Ptr = null;
  /** host numeric IP address */
  hostaddr: Ptr = null;
  port: Ptr = null;
  password: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.host = s.host; this.hostaddr = s.hostaddr; this.port = s.port; this.password = s.password; }
  $clear(): void { this.type = 0; this.host = null; this.hostaddr = null; this.port = null; this.password = null; }
  static at(p: pg_conn_host, i: number): pg_conn_host { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["host", 8, "ptr", 0], ["hostaddr", 16, "ptr", 0], ["port", 24, "ptr", 0], ["password", 32, "ptr", 0]];
}

/**
 * PGconn stores all the state data associated with a single connection
 * to a backend.
 */
export class PGconn extends Struct {
  pghost: Ptr = null;
  pghostaddr: Ptr = null;
  pgport: Ptr = null;
  /** connection timeout (numeric string) */
  connect_timeout: Ptr = null;
  /** tcp user timeout (numeric string) */
  pgtcp_user_timeout: Ptr = null;
  /** encoding to use */
  client_encoding_initial: Ptr = null;
  /** options to start the backend with */
  pgoptions: Ptr = null;
  /** application name */
  appname: Ptr = null;
  /** fallback application name */
  fbappname: Ptr = null;
  /** database name */
  dbName: Ptr = null;
  /** connect as the replication standby? */
  replication: Ptr = null;
  /** Postgres service, if any */
  pgservice: Ptr = null;
  /** Postgres username and password, if any */
  pguser: Ptr = null;
  pgpass: Ptr = null;
  /** path to a file containing password(s) */
  pgpassfile: Ptr = null;
  channel_binding: Ptr = null;
  /** use TCP keepalives? */
  keepalives: Ptr = null;
  /** time between TCP keepalives */
  keepalives_idle: Ptr = null;
  keepalives_interval: Ptr = null;
  keepalives_count: Ptr = null;
  /** SSL mode (require,prefer,allow,disable) */
  sslmode: Ptr = null;
  /** SSL initiation style (postgres,direct) */
  sslnegotiation: Ptr = null;
  /** SSL compression (0 or 1) */
  sslcompression: Ptr = null;
  /** client key filename */
  sslkey: Ptr = null;
  /** client certificate filename */
  sslcert: Ptr = null;
  /** client key file password */
  sslpassword: Ptr = null;
  /** client cert mode (require,allow,disable) */
  sslcertmode: Ptr = null;
  /** root certificate filename */
  sslrootcert: Ptr = null;
  /** certificate revocation list filename */
  sslcrl: Ptr = null;
  /** certificate revocation list directory name */
  sslcrldir: Ptr = null;
  /** use SSL SNI extension (0 or 1) */
  sslsni: Ptr = null;
  /** required peer credentials for local sockets */
  requirepeer: Ptr = null;
  /** GSS mode (require,prefer,disable) */
  gssencmode: Ptr = null;
  /** Kerberos service name */
  krbsrvname: Ptr = null;
  gsslib: Ptr = null;
  /** Try to delegate GSS credentials? (0 or 1) */
  gssdelegation: Ptr = null;
  /** minimum used protocol version */
  min_protocol_version: Ptr = null;
  /** maximum used protocol version */
  max_protocol_version: Ptr = null;
  /** minimum TLS protocol version */
  ssl_min_protocol_version: Ptr = null;
  /** maximum TLS protocol version */
  ssl_max_protocol_version: Ptr = null;
  /** desired session properties */
  target_session_attrs: Ptr = null;
  /** name of the expected auth method */
  require_auth: Ptr = null;
  /** load balance over hosts */
  load_balance_hosts: Ptr = null;
  /** base64-encoded SCRAM client key */
  scram_client_key: Ptr = null;
  /** base64-encoded SCRAM server key */
  scram_server_key: Ptr = null;
  /** where should the client write ssl keylogs */
  sslkeylogfile: Ptr = null;
  cancelRequest: boolean = false;
  /** token issuer/URL */
  oauth_issuer: Ptr = null;
  /** token issuer identifier */
  oauth_issuer_id: Ptr = null;
  oauth_discovery_uri: Ptr = null;
  /** client identifier */
  oauth_client_id: Ptr = null;
  /** client secret */
  oauth_client_secret: Ptr = null;
  /** access token scope */
  oauth_scope: Ptr = null;
  /** access token */
  oauth_token: Ptr = null;
  /** CA file path */
  oauth_ca_file: Ptr = null;
  /** should we retry on failure? */
  oauth_want_retry: boolean = false;
  Pfdebug: FILE = null;
  traceFlags: number = 0;
  noticeHooks: PGNoticeHooks = new PGNoticeHooks();
  /** expandable array of event data */
  events: PGEvent = null;
  /** number of active events */
  nEvents: number = 0;
  /** allocated array size */
  eventArraySize: number = 0;
  status: ConnStatusType = 0;
  asyncStatus: PGAsyncStatusType = 0;
  /** never changes to ACTIVE */
  xactStatus: PGTransactionStatusType = 0;
  /** last reported SQLSTATE */
  last_sqlstate: Ptr = newBytes(6);
  /** true if OK to attempt connection */
  options_valid: boolean = false;
  nonblocking: boolean = false;
  /** status of pipeline mode */
  pipelineStatus: PGpipelineStatus = 0;
  /** true if single-row or chunked mode */
  partialResMode: boolean = false;
  /** return current query result row-by-row? */
  singleRowMode: boolean = false;
  maxChunkSize: number = 0;
  /** 1 = copy binary, 0 = copy text */
  copy_is_binary: number = 0;
  /** # bytes already returned in COPY OUT */
  copy_already_done: number = 0;
  /** oldest unreported Notify msg */
  notifyHead: PGnotify = null;
  /** newest unreported Notify msg */
  notifyTail: PGnotify = null;
  /** # of hosts named in conn string */
  nconnhost: number = 0;
  /** host we're currently trying/connected to */
  whichhost: number = 0;
  /** details about each named host */
  connhost: pg_conn_host = null;
  /** IP address for current network connection */
  connip: Ptr = null;
  cmd_queue_head: PGcmdQueueEntry = null;
  cmd_queue_tail: PGcmdQueueEntry = null;
  cmd_queue_recycle: PGcmdQueueEntry = null;
  sock: pgsocket = 0;
  /** Local address */
  laddr: SockAddr = SockAddr.alloc();
  /** Remote address */
  raddr: SockAddr = SockAddr.alloc();
  /** FE/BE protocol version in use */
  pversion: ProtocolVersion = 0;
  /** server version, e.g. 70401 for 7.4.1 */
  sversion: number = 0;
  pversion_negotiated: boolean = false;
  /** true if any type of auth req received */
  auth_req_received: boolean = false;
  /** true if server demanded a password */
  password_needed: boolean = false;
  /** true if authenticated via gssapi */
  gssapi_used: boolean = false;
  /** have we masked SIGPIPE via SO_NOSIGPIPE? */
  sigpipe_so: boolean = false;
  /** can we mask SIGPIPE via MSG_NOSIGNAL? */
  sigpipe_flag: boolean = false;
  /** have we had a write failure on sock? */
  write_failed: boolean = false;
  /** write error message, or NULL if OOM */
  write_err_msg: Ptr = null;
  auth_required: boolean = false;
  allowed_auth_methods: number = 0;
  allowed_sasl_mechs: Arr<pg_fe_sasl_mech> = newArray(2, null);
  client_finished_auth: boolean = false;
  current_auth_response: number = 0;
  async_auth: (a0: PGconn) => PostgresPollingStatusType = null;
  cleanup_async_auth: (a0: PGconn) => void = null;
  /** alternative socket for client to poll */
  altsock$v: pgsocket = 0;
  altsock$p: Arr<pgsocket> = null;
  get altsock(): pgsocket { const p = this.altsock$p; return p === null ? this.altsock$v : p[0]; }
  set altsock(v: pgsocket) { const p = this.altsock$p; if (p === null) this.altsock$v = v; else p[0] = v; }
  get altsock$(): Arr<pgsocket> { return (this.altsock$p ??= fieldBox(this.altsock$v, "i32")); }
  /** desired session properties */
  target_server_type: PGTargetServerType = 0;
  load_balance_type: PGLoadBalanceType = 0;
  /** time to advance to next address/host? */
  try_next_addr: boolean = false;
  /** time to advance to next connhost[]? */
  try_next_host: boolean = false;
  /** number of addresses returned by getaddrinfo */
  naddr: number = 0;
  /** the address currently being tried */
  whichaddr: number = 0;
  addr: AddrInfo = null;
  /** okay to send application_name? */
  send_appname: boolean = false;
  scram_client_key_len: number = 0;
  /** binary SCRAM client key */
  scram_client_key_binary: Ptr = null;
  scram_server_key_len: number = 0;
  /** binary SCRAM server key */
  scram_server_key_binary: Ptr = null;
  /** protocol version to request */
  min_pversion$v: ProtocolVersion = 0;
  min_pversion$p: Arr<ProtocolVersion> = null;
  get min_pversion(): ProtocolVersion { const p = this.min_pversion$p; return p === null ? this.min_pversion$v : p[0]; }
  set min_pversion(v: ProtocolVersion) { const p = this.min_pversion$p; if (p === null) this.min_pversion$v = v; else p[0] = v; }
  get min_pversion$(): Arr<ProtocolVersion> { return (this.min_pversion$p ??= fieldBox(this.min_pversion$v, "u32")); }
  /** protocol version to request */
  max_pversion$v: ProtocolVersion = 0;
  max_pversion$p: Arr<ProtocolVersion> = null;
  get max_pversion(): ProtocolVersion { const p = this.max_pversion$p; return p === null ? this.max_pversion$v : p[0]; }
  set max_pversion(v: ProtocolVersion) { const p = this.max_pversion$p; if (p === null) this.max_pversion$v = v; else p[0] = v; }
  get max_pversion$(): Arr<ProtocolVersion> { return (this.max_pversion$p ??= fieldBox(this.max_pversion$v, "u32")); }
  /** PID of backend --- needed for cancels */
  be_pid$v: number = 0;
  be_pid$p: Arr<number> = null;
  get be_pid(): number { const p = this.be_pid$p; return p === null ? this.be_pid$v : p[0]; }
  set be_pid(v: number) { const p = this.be_pid$p; if (p === null) this.be_pid$v = v; else p[0] = v; }
  get be_pid$(): Arr<number> { return (this.be_pid$p ??= fieldBox(this.be_pid$v, "i32")); }
  be_cancel_key_len: number = 0;
  /** query cancellation key */
  be_cancel_key: Ptr = null;
  /** ParameterStatus data */
  pstatus: pgParameterStatus = null;
  /** encoding id */
  client_encoding: number = 0;
  /** standard_conforming_strings */
  std_strings: boolean = false;
  /** default_transaction_read_only */
  default_transaction_read_only: PGTernaryBool = 0;
  /** in_hot_standby */
  in_hot_standby: PGTernaryBool = 0;
  /** error/notice message verbosity */
  verbosity: PGVerbosity = 0;
  /** whether to show CONTEXT field */
  show_context: PGContextVisibility = 0;
  /** private state for large-object access fns */
  lobjfuncs: PGlobjfuncs = null;
  /** prng state for load balancing connections */
  prng_state: pg_prng_state = new pg_prng_state();
  /** currently allocated buffer */
  inBuffer: Ptr = null;
  /** allocated size of buffer */
  inBufSize: number = 0;
  /** offset to first unconsumed data in buffer */
  inStart: number = 0;
  /** next byte to tentatively consume */
  inCursor: number = 0;
  /** offset to first position after avail data */
  inEnd: number = 0;
  /** currently allocated buffer */
  outBuffer: Ptr = null;
  /** allocated size of buffer */
  outBufSize: number = 0;
  /** number of chars waiting in buffer */
  outCount: number = 0;
  outMsgStart: number = 0;
  /** offset to msg end (so far) */
  outMsgEnd: number = 0;
  /** array for passing values to rowProcessor */
  rowBuf: PGdataValue = null;
  /** number of entries allocated in rowBuf */
  rowBufLen: number = 0;
  /** result being constructed */
  result: PGresult = null;
  /** do we need to make an ERROR result? */
  error_result: boolean = false;
  /** original, empty result in partialResMode */
  saved_result: PGresult = null;
  sasl: pg_fe_sasl_mech = null;
  sasl_state: any = null;
  scram_sha_256_iterations: number = 0;
  allowed_enc_methods: number = 0;
  failed_enc_methods: number = 0;
  current_enc_method: number = 0;
  ssl_in_use: boolean = false;
  ssl_handshake_started: boolean = false;
  /** Did the server ask us for a cert? */
  ssl_cert_requested: boolean = false;
  /** Did we send one in reply? */
  ssl_cert_sent: boolean = false;
  last_read_was_eof: boolean = false;
  /** SSL status, if have SSL connection */
  ssl: SSL = null;
  /** X509 cert of server */
  peer: X509 = null;
  engine: any = null;
  /** expansible string */
  errorMessage: PQExpBufferData = new PQExpBufferData();
  /** # bytes of string already reported */
  errorReported: number = 0;
  /** expansible string */
  workBuffer: PQExpBufferData = new PQExpBufferData();
  $copy(s: any): void { this.pghost = s.pghost; this.pghostaddr = s.pghostaddr; this.pgport = s.pgport; this.connect_timeout = s.connect_timeout; this.pgtcp_user_timeout = s.pgtcp_user_timeout; this.client_encoding_initial = s.client_encoding_initial; this.pgoptions = s.pgoptions; this.appname = s.appname; this.fbappname = s.fbappname; this.dbName = s.dbName; this.replication = s.replication; this.pgservice = s.pgservice; this.pguser = s.pguser; this.pgpass = s.pgpass; this.pgpassfile = s.pgpassfile; this.channel_binding = s.channel_binding; this.keepalives = s.keepalives; this.keepalives_idle = s.keepalives_idle; this.keepalives_interval = s.keepalives_interval; this.keepalives_count = s.keepalives_count; this.sslmode = s.sslmode; this.sslnegotiation = s.sslnegotiation; this.sslcompression = s.sslcompression; this.sslkey = s.sslkey; this.sslcert = s.sslcert; this.sslpassword = s.sslpassword; this.sslcertmode = s.sslcertmode; this.sslrootcert = s.sslrootcert; this.sslcrl = s.sslcrl; this.sslcrldir = s.sslcrldir; this.sslsni = s.sslsni; this.requirepeer = s.requirepeer; this.gssencmode = s.gssencmode; this.krbsrvname = s.krbsrvname; this.gsslib = s.gsslib; this.gssdelegation = s.gssdelegation; this.min_protocol_version = s.min_protocol_version; this.max_protocol_version = s.max_protocol_version; this.ssl_min_protocol_version = s.ssl_min_protocol_version; this.ssl_max_protocol_version = s.ssl_max_protocol_version; this.target_session_attrs = s.target_session_attrs; this.require_auth = s.require_auth; this.load_balance_hosts = s.load_balance_hosts; this.scram_client_key = s.scram_client_key; this.scram_server_key = s.scram_server_key; this.sslkeylogfile = s.sslkeylogfile; this.cancelRequest = s.cancelRequest; this.oauth_issuer = s.oauth_issuer; this.oauth_issuer_id = s.oauth_issuer_id; this.oauth_discovery_uri = s.oauth_discovery_uri; this.oauth_client_id = s.oauth_client_id; this.oauth_client_secret = s.oauth_client_secret; this.oauth_scope = s.oauth_scope; this.oauth_token = s.oauth_token; this.oauth_ca_file = s.oauth_ca_file; this.oauth_want_retry = s.oauth_want_retry; this.Pfdebug = s.Pfdebug; this.traceFlags = s.traceFlags; this.noticeHooks.$set(s.noticeHooks); this.events = s.events; this.nEvents = s.nEvents; this.eventArraySize = s.eventArraySize; this.status = s.status; this.asyncStatus = s.asyncStatus; this.xactStatus = s.xactStatus; setArr(this.last_sqlstate, s.last_sqlstate, 6); this.options_valid = s.options_valid; this.nonblocking = s.nonblocking; this.pipelineStatus = s.pipelineStatus; this.partialResMode = s.partialResMode; this.singleRowMode = s.singleRowMode; this.maxChunkSize = s.maxChunkSize; this.copy_is_binary = s.copy_is_binary; this.copy_already_done = s.copy_already_done; this.notifyHead = s.notifyHead; this.notifyTail = s.notifyTail; this.nconnhost = s.nconnhost; this.whichhost = s.whichhost; this.connhost = s.connhost; this.connip = s.connip; this.cmd_queue_head = s.cmd_queue_head; this.cmd_queue_tail = s.cmd_queue_tail; this.cmd_queue_recycle = s.cmd_queue_recycle; this.sock = s.sock; this.laddr.$set(s.laddr); this.raddr.$set(s.raddr); this.pversion = s.pversion; this.sversion = s.sversion; this.pversion_negotiated = s.pversion_negotiated; this.auth_req_received = s.auth_req_received; this.password_needed = s.password_needed; this.gssapi_used = s.gssapi_used; this.sigpipe_so = s.sigpipe_so; this.sigpipe_flag = s.sigpipe_flag; this.write_failed = s.write_failed; this.write_err_msg = s.write_err_msg; this.auth_required = s.auth_required; this.allowed_auth_methods = s.allowed_auth_methods; setArr(this.allowed_sasl_mechs, s.allowed_sasl_mechs, 2); this.client_finished_auth = s.client_finished_auth; this.current_auth_response = s.current_auth_response; this.async_auth = s.async_auth; this.cleanup_async_auth = s.cleanup_async_auth; this.altsock = s.altsock; this.target_server_type = s.target_server_type; this.load_balance_type = s.load_balance_type; this.try_next_addr = s.try_next_addr; this.try_next_host = s.try_next_host; this.naddr = s.naddr; this.whichaddr = s.whichaddr; this.addr = s.addr; this.send_appname = s.send_appname; this.scram_client_key_len = s.scram_client_key_len; this.scram_client_key_binary = s.scram_client_key_binary; this.scram_server_key_len = s.scram_server_key_len; this.scram_server_key_binary = s.scram_server_key_binary; this.min_pversion = s.min_pversion; this.max_pversion = s.max_pversion; this.be_pid = s.be_pid; this.be_cancel_key_len = s.be_cancel_key_len; this.be_cancel_key = s.be_cancel_key; this.pstatus = s.pstatus; this.client_encoding = s.client_encoding; this.std_strings = s.std_strings; this.default_transaction_read_only = s.default_transaction_read_only; this.in_hot_standby = s.in_hot_standby; this.verbosity = s.verbosity; this.show_context = s.show_context; this.lobjfuncs = s.lobjfuncs; this.prng_state.$set(s.prng_state); this.inBuffer = s.inBuffer; this.inBufSize = s.inBufSize; this.inStart = s.inStart; this.inCursor = s.inCursor; this.inEnd = s.inEnd; this.outBuffer = s.outBuffer; this.outBufSize = s.outBufSize; this.outCount = s.outCount; this.outMsgStart = s.outMsgStart; this.outMsgEnd = s.outMsgEnd; this.rowBuf = s.rowBuf; this.rowBufLen = s.rowBufLen; this.result = s.result; this.error_result = s.error_result; this.saved_result = s.saved_result; this.sasl = s.sasl; this.sasl_state = s.sasl_state; this.scram_sha_256_iterations = s.scram_sha_256_iterations; this.allowed_enc_methods = s.allowed_enc_methods; this.failed_enc_methods = s.failed_enc_methods; this.current_enc_method = s.current_enc_method; this.ssl_in_use = s.ssl_in_use; this.ssl_handshake_started = s.ssl_handshake_started; this.ssl_cert_requested = s.ssl_cert_requested; this.ssl_cert_sent = s.ssl_cert_sent; this.last_read_was_eof = s.last_read_was_eof; this.ssl = s.ssl; this.peer = s.peer; this.engine = s.engine; this.errorMessage.$set(s.errorMessage); this.errorReported = s.errorReported; this.workBuffer.$set(s.workBuffer); }
  $clear(): void { this.pghost = null; this.pghostaddr = null; this.pgport = null; this.connect_timeout = null; this.pgtcp_user_timeout = null; this.client_encoding_initial = null; this.pgoptions = null; this.appname = null; this.fbappname = null; this.dbName = null; this.replication = null; this.pgservice = null; this.pguser = null; this.pgpass = null; this.pgpassfile = null; this.channel_binding = null; this.keepalives = null; this.keepalives_idle = null; this.keepalives_interval = null; this.keepalives_count = null; this.sslmode = null; this.sslnegotiation = null; this.sslcompression = null; this.sslkey = null; this.sslcert = null; this.sslpassword = null; this.sslcertmode = null; this.sslrootcert = null; this.sslcrl = null; this.sslcrldir = null; this.sslsni = null; this.requirepeer = null; this.gssencmode = null; this.krbsrvname = null; this.gsslib = null; this.gssdelegation = null; this.min_protocol_version = null; this.max_protocol_version = null; this.ssl_min_protocol_version = null; this.ssl_max_protocol_version = null; this.target_session_attrs = null; this.require_auth = null; this.load_balance_hosts = null; this.scram_client_key = null; this.scram_server_key = null; this.sslkeylogfile = null; this.cancelRequest = false; this.oauth_issuer = null; this.oauth_issuer_id = null; this.oauth_discovery_uri = null; this.oauth_client_id = null; this.oauth_client_secret = null; this.oauth_scope = null; this.oauth_token = null; this.oauth_ca_file = null; this.oauth_want_retry = false; this.Pfdebug = null; this.traceFlags = 0; this.noticeHooks.$zero(); this.events = null; this.nEvents = 0; this.eventArraySize = 0; this.status = 0; this.asyncStatus = 0; this.xactStatus = 0; zeroArr(this.last_sqlstate, "mem", 6, null); this.options_valid = false; this.nonblocking = false; this.pipelineStatus = 0; this.partialResMode = false; this.singleRowMode = false; this.maxChunkSize = 0; this.copy_is_binary = 0; this.copy_already_done = 0; this.notifyHead = null; this.notifyTail = null; this.nconnhost = 0; this.whichhost = 0; this.connhost = null; this.connip = null; this.cmd_queue_head = null; this.cmd_queue_tail = null; this.cmd_queue_recycle = null; this.sock = 0; memset(this.laddr, 0, SockAddr.$size); memset(this.raddr, 0, SockAddr.$size); this.pversion = 0; this.sversion = 0; this.pversion_negotiated = false; this.auth_req_received = false; this.password_needed = false; this.gssapi_used = false; this.sigpipe_so = false; this.sigpipe_flag = false; this.write_failed = false; this.write_err_msg = null; this.auth_required = false; this.allowed_auth_methods = 0; zeroArr(this.allowed_sasl_mechs, "ptr", 2, null); this.client_finished_auth = false; this.current_auth_response = 0; this.async_auth = null; this.cleanup_async_auth = null; this.altsock = 0; this.target_server_type = 0; this.load_balance_type = 0; this.try_next_addr = false; this.try_next_host = false; this.naddr = 0; this.whichaddr = 0; this.addr = null; this.send_appname = false; this.scram_client_key_len = 0; this.scram_client_key_binary = null; this.scram_server_key_len = 0; this.scram_server_key_binary = null; this.min_pversion = 0; this.max_pversion = 0; this.be_pid = 0; this.be_cancel_key_len = 0; this.be_cancel_key = null; this.pstatus = null; this.client_encoding = 0; this.std_strings = false; this.default_transaction_read_only = 0; this.in_hot_standby = 0; this.verbosity = 0; this.show_context = 0; this.lobjfuncs = null; this.prng_state.$zero(); this.inBuffer = null; this.inBufSize = 0; this.inStart = 0; this.inCursor = 0; this.inEnd = 0; this.outBuffer = null; this.outBufSize = 0; this.outCount = 0; this.outMsgStart = 0; this.outMsgEnd = 0; this.rowBuf = null; this.rowBufLen = 0; this.result = null; this.error_result = false; this.saved_result = null; this.sasl = null; this.sasl_state = null; this.scram_sha_256_iterations = 0; this.allowed_enc_methods = 0; this.failed_enc_methods = 0; this.current_enc_method = 0; this.ssl_in_use = false; this.ssl_handshake_started = false; this.ssl_cert_requested = false; this.ssl_cert_sent = false; this.last_read_was_eof = false; this.ssl = null; this.peer = null; this.engine = null; this.errorMessage.$zero(); this.errorReported = 0; this.workBuffer.$zero(); }
  static at(p: PGconn, i: number): PGconn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1320;
  static $layout: Layout = [["pghost", 0, "ptr", 0], ["pghostaddr", 8, "ptr", 0], ["pgport", 16, "ptr", 0], ["connect_timeout", 24, "ptr", 0], ["pgtcp_user_timeout", 32, "ptr", 0], ["client_encoding_initial", 40, "ptr", 0], ["pgoptions", 48, "ptr", 0], ["appname", 56, "ptr", 0], ["fbappname", 64, "ptr", 0], ["dbName", 72, "ptr", 0], ["replication", 80, "ptr", 0], ["pgservice", 88, "ptr", 0], ["pguser", 96, "ptr", 0], ["pgpass", 104, "ptr", 0], ["pgpassfile", 112, "ptr", 0], ["channel_binding", 120, "ptr", 0], ["keepalives", 128, "ptr", 0], ["keepalives_idle", 136, "ptr", 0], ["keepalives_interval", 144, "ptr", 0], ["keepalives_count", 152, "ptr", 0], ["sslmode", 160, "ptr", 0], ["sslnegotiation", 168, "ptr", 0], ["sslcompression", 176, "ptr", 0], ["sslkey", 184, "ptr", 0], ["sslcert", 192, "ptr", 0], ["sslpassword", 200, "ptr", 0], ["sslcertmode", 208, "ptr", 0], ["sslrootcert", 216, "ptr", 0], ["sslcrl", 224, "ptr", 0], ["sslcrldir", 232, "ptr", 0], ["sslsni", 240, "ptr", 0], ["requirepeer", 248, "ptr", 0], ["gssencmode", 256, "ptr", 0], ["krbsrvname", 264, "ptr", 0], ["gsslib", 272, "ptr", 0], ["gssdelegation", 280, "ptr", 0], ["min_protocol_version", 288, "ptr", 0], ["max_protocol_version", 296, "ptr", 0], ["ssl_min_protocol_version", 304, "ptr", 0], ["ssl_max_protocol_version", 312, "ptr", 0], ["target_session_attrs", 320, "ptr", 0], ["require_auth", 328, "ptr", 0], ["load_balance_hosts", 336, "ptr", 0], ["scram_client_key", 344, "ptr", 0], ["scram_server_key", 352, "ptr", 0], ["sslkeylogfile", 360, "ptr", 0], ["cancelRequest", 368, "bool", 0], ["oauth_issuer", 376, "ptr", 0], ["oauth_issuer_id", 384, "ptr", 0], ["oauth_discovery_uri", 392, "ptr", 0], ["oauth_client_id", 400, "ptr", 0], ["oauth_client_secret", 408, "ptr", 0], ["oauth_scope", 416, "ptr", 0], ["oauth_token", 424, "ptr", 0], ["oauth_ca_file", 432, "ptr", 0], ["oauth_want_retry", 440, "bool", 0], ["Pfdebug", 448, "ptr", 0], ["traceFlags", 456, "i32", 0], ["noticeHooks", 464, "obj", 0, () => PGNoticeHooks], ["events", 496, "ptr", 0], ["nEvents", 504, "i32", 0], ["eventArraySize", 508, "i32", 0], ["status", 512, "e32", 0], ["asyncStatus", 516, "e32", 0], ["xactStatus", 520, "e32", 0], ["last_sqlstate", 524, "mem[]", 6], ["options_valid", 530, "bool", 0], ["nonblocking", 531, "bool", 0], ["pipelineStatus", 532, "e32", 0], ["partialResMode", 536, "bool", 0], ["singleRowMode", 537, "bool", 0], ["maxChunkSize", 540, "i32", 0], ["copy_is_binary", 544, "i8", 0], ["copy_already_done", 548, "i32", 0], ["notifyHead", 552, "ptr", 0], ["notifyTail", 560, "ptr", 0], ["nconnhost", 568, "i32", 0], ["whichhost", 572, "i32", 0], ["connhost", 576, "ptr", 0], ["connip", 584, "ptr", 0], ["cmd_queue_head", 592, "ptr", 0], ["cmd_queue_tail", 600, "ptr", 0], ["cmd_queue_recycle", 608, "ptr", 0], ["sock", 616, "i32", 0], ["laddr", 624, "mem", 0, () => SockAddr], ["raddr", 760, "mem", 0, () => SockAddr], ["pversion", 896, "u32", 0], ["sversion", 900, "i32", 0], ["pversion_negotiated", 904, "bool", 0], ["auth_req_received", 905, "bool", 0], ["password_needed", 906, "bool", 0], ["gssapi_used", 907, "bool", 0], ["sigpipe_so", 908, "bool", 0], ["sigpipe_flag", 909, "bool", 0], ["write_failed", 910, "bool", 0], ["write_err_msg", 912, "ptr", 0], ["auth_required", 920, "bool", 0], ["allowed_auth_methods", 924, "u32", 0], ["allowed_sasl_mechs", 928, "ptr[]", 2], ["client_finished_auth", 944, "bool", 0], ["current_auth_response", 945, "i8", 0], ["async_auth", 952, "ptr", 0], ["cleanup_async_auth", 960, "ptr", 0], ["altsock", 968, "i32", 0], ["target_server_type", 972, "e32", 0], ["load_balance_type", 976, "e32", 0], ["try_next_addr", 980, "bool", 0], ["try_next_host", 981, "bool", 0], ["naddr", 984, "i32", 0], ["whichaddr", 988, "i32", 0], ["addr", 992, "ptr", 0], ["send_appname", 1000, "bool", 0], ["scram_client_key_len", 1008, "un64", 0], ["scram_client_key_binary", 1016, "ptr", 0], ["scram_server_key_len", 1024, "un64", 0], ["scram_server_key_binary", 1032, "ptr", 0], ["min_pversion", 1040, "u32", 0], ["max_pversion", 1044, "u32", 0], ["be_pid", 1048, "i32", 0], ["be_cancel_key_len", 1052, "i32", 0], ["be_cancel_key", 1056, "ptr", 0], ["pstatus", 1064, "ptr", 0], ["client_encoding", 1072, "i32", 0], ["std_strings", 1076, "bool", 0], ["default_transaction_read_only", 1080, "e32", 0], ["in_hot_standby", 1084, "e32", 0], ["verbosity", 1088, "e32", 0], ["show_context", 1092, "e32", 0], ["lobjfuncs", 1096, "ptr", 0], ["prng_state", 1104, "obj", 0, () => pg_prng_state], ["inBuffer", 1120, "ptr", 0], ["inBufSize", 1128, "i32", 0], ["inStart", 1132, "i32", 0], ["inCursor", 1136, "i32", 0], ["inEnd", 1140, "i32", 0], ["outBuffer", 1144, "ptr", 0], ["outBufSize", 1152, "i32", 0], ["outCount", 1156, "i32", 0], ["outMsgStart", 1160, "i32", 0], ["outMsgEnd", 1164, "i32", 0], ["rowBuf", 1168, "ptr", 0], ["rowBufLen", 1176, "i32", 0], ["result", 1184, "ptr", 0], ["error_result", 1192, "bool", 0], ["saved_result", 1200, "ptr", 0], ["sasl", 1208, "ptr", 0], ["sasl_state", 1216, "ptr", 0], ["scram_sha_256_iterations", 1224, "i32", 0], ["allowed_enc_methods", 1228, "u8", 0], ["failed_enc_methods", 1229, "u8", 0], ["current_enc_method", 1230, "u8", 0], ["ssl_in_use", 1231, "bool", 0], ["ssl_handshake_started", 1232, "bool", 0], ["ssl_cert_requested", 1233, "bool", 0], ["ssl_cert_sent", 1234, "bool", 0], ["last_read_was_eof", 1235, "bool", 0], ["ssl", 1240, "ptr", 0], ["peer", 1248, "ptr", 0], ["engine", 1256, "ptr", 0], ["errorMessage", 1264, "obj", 0, () => PQExpBufferData], ["errorReported", 1288, "i32", 0], ["workBuffer", 1296, "obj", 0, () => PQExpBufferData]];
}
