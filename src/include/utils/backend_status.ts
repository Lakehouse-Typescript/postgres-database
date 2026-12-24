import { SockAddr } from '../libpq/pqcomm.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asView, elemAt, fieldBox, getPtr, memset, reserve, reserved, setArr, setPtr } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { BackendType } from '../miscadmin.ts';
import type { Oid } from '../postgres_ext.ts';
import type { ProcNumber } from '../storage/procnumber.ts';
import type { ProgressCommandType } from './backend_progress.ts';

/** Backend states */

export const STATE_UNDEFINED: number = 0;
export const STATE_STARTING: number = 1;
export const STATE_IDLE: number = 2;
export const STATE_RUNNING: number = 3;
export const STATE_IDLEINTRANSACTION: number = 4;
export const STATE_FASTPATH: number = 5;
export const STATE_IDLEINTRANSACTION_ABORTED: number = 6;
export const STATE_DISABLED: number = 7;
export type BackendState = number;

/**
 * PgBackendSSLStatus
 *
 * For each backend, we keep the SSL status in a separate struct, that
 * is only filled in if SSL is enabled.
 *
 * All char arrays must be null-terminated.
 */
export class PgBackendSSLStatus extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ssl_bits(): number { return this.$m.getI32(this.$o); }
  set ssl_bits(v: number) { this.$m.setI32(this.$o, v); }
  ssl_version$at(i: number): number { return this.$m.getI8(this.$o + 4 + i); }
  ssl_version$put(i: number, v: number): number { this.$m.setI8(this.$o + 4 + i, v); return v; }
  get ssl_version(): Ptr { return new Ptr(this.$m, this.$o + 4); }
  set ssl_version(v: Ptr) { setArr(this.ssl_version, v, 64); }
  ssl_cipher$at(i: number): number { return this.$m.getI8(this.$o + 68 + i); }
  ssl_cipher$put(i: number, v: number): number { this.$m.setI8(this.$o + 68 + i, v); return v; }
  get ssl_cipher(): Ptr { return new Ptr(this.$m, this.$o + 68); }
  set ssl_cipher(v: Ptr) { setArr(this.ssl_cipher, v, 64); }
  ssl_client_dn$at(i: number): number { return this.$m.getI8(this.$o + 132 + i); }
  ssl_client_dn$put(i: number, v: number): number { this.$m.setI8(this.$o + 132 + i, v); return v; }
  get ssl_client_dn(): Ptr { return new Ptr(this.$m, this.$o + 132); }
  set ssl_client_dn(v: Ptr) { setArr(this.ssl_client_dn, v, 64); }
  ssl_client_serial$at(i: number): number { return this.$m.getI8(this.$o + 196 + i); }
  ssl_client_serial$put(i: number, v: number): number { this.$m.setI8(this.$o + 196 + i, v); return v; }
  get ssl_client_serial(): Ptr { return new Ptr(this.$m, this.$o + 196); }
  set ssl_client_serial(v: Ptr) { setArr(this.ssl_client_serial, v, 64); }
  ssl_issuer_dn$at(i: number): number { return this.$m.getI8(this.$o + 260 + i); }
  ssl_issuer_dn$put(i: number, v: number): number { this.$m.setI8(this.$o + 260 + i, v); return v; }
  get ssl_issuer_dn(): Ptr { return new Ptr(this.$m, this.$o + 260); }
  set ssl_issuer_dn(v: Ptr) { setArr(this.ssl_issuer_dn, v, 64); }
  static of(p: any): PgBackendSSLStatus { return p === null || p.constructor === PgBackendSSLStatus ? p : p.$m !== undefined ? new PgBackendSSLStatus(p.$m, p.$o) : asView(PgBackendSSLStatus, p); }
  static at(p: Ptr, i: number): PgBackendSSLStatus { return new PgBackendSSLStatus(p.$m, p.$o + i * 324); }
  static from(p: Ptr, n: number): PgBackendSSLStatus { return new PgBackendSSLStatus(p.$m, p.$o + n); }
  static alloc(n: number = 324): PgBackendSSLStatus { const o = reserve(n); return new PgBackendSSLStatus(reserved, o); }
  static palloc(n: number = 324): PgBackendSSLStatus { const o = allocator.take(allocator.current(), n); return new PgBackendSSLStatus(reserved, o); }
  static $size = 324;
}

/**
 * PgBackendGSSStatus
 *
 * For each backend, we keep the GSS status in a separate struct, that
 * is only filled in if GSS is enabled.
 *
 * All char arrays must be null-terminated.
 */
export class PgBackendGSSStatus extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** GSSAPI Principal used to auth */
  gss_princ$at(i: number): number { return this.$m.getI8(this.$o + i); }
  gss_princ$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get gss_princ(): Ptr { return new Ptr(this.$m, this.$o); }
  set gss_princ(v: Ptr) { setArr(this.gss_princ, v, 64); }
  /** If GSSAPI authentication was used */
  get gss_auth(): boolean { return this.$m.getBool(this.$o + 64); }
  set gss_auth(v: boolean) { this.$m.setBool(this.$o + 64, v); }
  /** If encryption is being used */
  get gss_enc(): boolean { return this.$m.getBool(this.$o + 65); }
  set gss_enc(v: boolean) { this.$m.setBool(this.$o + 65, v); }
  /** If credentials delegated */
  get gss_delegation(): boolean { return this.$m.getBool(this.$o + 66); }
  set gss_delegation(v: boolean) { this.$m.setBool(this.$o + 66, v); }
  static of(p: any): PgBackendGSSStatus { return p === null || p.constructor === PgBackendGSSStatus ? p : p.$m !== undefined ? new PgBackendGSSStatus(p.$m, p.$o) : asView(PgBackendGSSStatus, p); }
  static at(p: Ptr, i: number): PgBackendGSSStatus { return new PgBackendGSSStatus(p.$m, p.$o + i * 67); }
  static from(p: Ptr, n: number): PgBackendGSSStatus { return new PgBackendGSSStatus(p.$m, p.$o + n); }
  static alloc(n: number = 67): PgBackendGSSStatus { const o = reserve(n); return new PgBackendGSSStatus(reserved, o); }
  static palloc(n: number = 67): PgBackendGSSStatus { const o = allocator.take(allocator.current(), n); return new PgBackendGSSStatus(reserved, o); }
  static $size = 67;
}

/**
 * PgBackendStatus
 *
 * Each live backend maintains a PgBackendStatus struct in shared memory
 * showing its current activity.  (The structs are allocated according to
 * ProcNumber, but that is not critical.)  Note that this is unrelated to the
 * cumulative stats system (i.e. pgstat.c et al).
 *
 * Each auxiliary process also maintains a PgBackendStatus struct in shared
 * memory.
 */
export class PgBackendStatus extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get st_changecount(): number { return this.$m.getI32(this.$o); }
  set st_changecount(v: number) { this.$m.setI32(this.$o, v); }
  get st_procpid(): number { return this.$m.getI32(this.$o + 4); }
  set st_procpid(v: number) { this.$m.setI32(this.$o + 4, v); }
  get st_backendType(): BackendType { return this.$m.getI32(this.$o + 8); }
  set st_backendType(v: BackendType) { this.$m.setI32(this.$o + 8, v); }
  get st_proc_start_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 16); }
  set st_proc_start_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 16, v); }
  get st_xact_start_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 24); }
  set st_xact_start_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 24, v); }
  get st_activity_start_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 32); }
  set st_activity_start_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 32, v); }
  get st_state_start_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 40); }
  set st_state_start_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 40, v); }
  get st_databaseid(): Oid { return this.$m.getU32(this.$o + 48); }
  set st_databaseid(v: Oid) { this.$m.setU32(this.$o + 48, v); }
  get st_userid(): Oid { return this.$m.getU32(this.$o + 52); }
  set st_userid(v: Oid) { this.$m.setU32(this.$o + 52, v); }
  get st_clientaddr(): SockAddr { return new SockAddr(this.$m, this.$o + 56); }
  set st_clientaddr(v: SockAddr) { this.st_clientaddr.$set(v); }
  /** MUST be null-terminated */
  get st_clienthostname(): Ptr { return getPtr(this.$m, this.$o + 192, Ptr) as any; }
  set st_clienthostname(v: Ptr) { setPtr(this.$m, this.$o + 192, v); }
  get st_ssl(): boolean { return this.$m.getBool(this.$o + 200); }
  set st_ssl(v: boolean) { this.$m.setBool(this.$o + 200, v); }
  get st_sslstatus(): PgBackendSSLStatus { return getPtr(this.$m, this.$o + 208, PgBackendSSLStatus) as any; }
  set st_sslstatus(v: PgBackendSSLStatus) { setPtr(this.$m, this.$o + 208, v); }
  get st_gss(): boolean { return this.$m.getBool(this.$o + 216); }
  set st_gss(v: boolean) { this.$m.setBool(this.$o + 216, v); }
  get st_gssstatus(): PgBackendGSSStatus { return getPtr(this.$m, this.$o + 224, PgBackendGSSStatus) as any; }
  set st_gssstatus(v: PgBackendGSSStatus) { setPtr(this.$m, this.$o + 224, v); }
  get st_state(): BackendState { return this.$m.getI32(this.$o + 232); }
  set st_state(v: BackendState) { this.$m.setI32(this.$o + 232, v); }
  get st_appname(): Ptr { return getPtr(this.$m, this.$o + 240, Ptr) as any; }
  set st_appname(v: Ptr) { setPtr(this.$m, this.$o + 240, v); }
  get st_activity_raw(): Ptr { return getPtr(this.$m, this.$o + 248, Ptr) as any; }
  set st_activity_raw(v: Ptr) { setPtr(this.$m, this.$o + 248, v); }
  get st_progress_command(): ProgressCommandType { return this.$m.getI32(this.$o + 256); }
  set st_progress_command(v: ProgressCommandType) { this.$m.setI32(this.$o + 256, v); }
  get st_progress_command_target(): Oid { return this.$m.getU32(this.$o + 260); }
  set st_progress_command_target(v: Oid) { this.$m.setU32(this.$o + 260, v); }
  st_progress_param$at(i: number): bigint { return this.$m.getI64(this.$o + 264 + i * 8); }
  st_progress_param$put(i: number, v: bigint): bigint { this.$m.setI64(this.$o + 264 + i * 8, v); return v; }
  get st_progress_param(): Arr<bigint> { return arrIn(this.$m, this.$o + 264, "i64", 20) as any; }
  set st_progress_param(v: Arr<bigint>) { setArr(this.st_progress_param, v, 20); }
  get st_query_id(): bigint { return this.$m.getI64(this.$o + 424); }
  set st_query_id(v: bigint) { this.$m.setI64(this.$o + 424, v); }
  get st_plan_id(): bigint { return this.$m.getI64(this.$o + 432); }
  set st_plan_id(v: bigint) { this.$m.setI64(this.$o + 432, v); }
  static of(p: any): PgBackendStatus { return p === null || p.constructor === PgBackendStatus ? p : p.$m !== undefined ? new PgBackendStatus(p.$m, p.$o) : asView(PgBackendStatus, p); }
  static at(p: Ptr, i: number): PgBackendStatus { return new PgBackendStatus(p.$m, p.$o + i * 440); }
  static from(p: Ptr, n: number): PgBackendStatus { return new PgBackendStatus(p.$m, p.$o + n); }
  static alloc(n: number = 440): PgBackendStatus { const o = reserve(n); return new PgBackendStatus(reserved, o); }
  static palloc(n: number = 440): PgBackendStatus { const o = allocator.take(allocator.current(), n); return new PgBackendStatus(reserved, o); }
  static $size = 440;
}

/**
 * LocalPgBackendStatus
 *
 * When we build the backend status array, we use LocalPgBackendStatus to be
 * able to add new values to the struct when needed without adding new fields
 * to the shared memory. It contains the backend status as a first member.
 */
export class LocalPgBackendStatus extends Struct {
  backendStatus: PgBackendStatus = PgBackendStatus.alloc();
  proc_number: ProcNumber = 0;
  backend_xid$v: TransactionId = 0;
  backend_xid$p: Arr<TransactionId> = null;
  get backend_xid(): TransactionId { const p = this.backend_xid$p; return p === null ? this.backend_xid$v : p[0]; }
  set backend_xid(v: TransactionId) { const p = this.backend_xid$p; if (p === null) this.backend_xid$v = v; else p[0] = v; }
  get backend_xid$(): Arr<TransactionId> { return (this.backend_xid$p ??= fieldBox(this.backend_xid$v, "u32")); }
  backend_xmin$v: TransactionId = 0;
  backend_xmin$p: Arr<TransactionId> = null;
  get backend_xmin(): TransactionId { const p = this.backend_xmin$p; return p === null ? this.backend_xmin$v : p[0]; }
  set backend_xmin(v: TransactionId) { const p = this.backend_xmin$p; if (p === null) this.backend_xmin$v = v; else p[0] = v; }
  get backend_xmin$(): Arr<TransactionId> { return (this.backend_xmin$p ??= fieldBox(this.backend_xmin$v, "u32")); }
  backend_subxact_count$v: number = 0;
  backend_subxact_count$p: Arr<number> = null;
  get backend_subxact_count(): number { const p = this.backend_subxact_count$p; return p === null ? this.backend_subxact_count$v : p[0]; }
  set backend_subxact_count(v: number) { const p = this.backend_subxact_count$p; if (p === null) this.backend_subxact_count$v = v; else p[0] = v; }
  get backend_subxact_count$(): Arr<number> { return (this.backend_subxact_count$p ??= fieldBox(this.backend_subxact_count$v, "i32")); }
  backend_subxact_overflowed$v: boolean = false;
  backend_subxact_overflowed$p: Arr<boolean> = null;
  get backend_subxact_overflowed(): boolean { const p = this.backend_subxact_overflowed$p; return p === null ? this.backend_subxact_overflowed$v : p[0]; }
  set backend_subxact_overflowed(v: boolean) { const p = this.backend_subxact_overflowed$p; if (p === null) this.backend_subxact_overflowed$v = v; else p[0] = v; }
  get backend_subxact_overflowed$(): Arr<boolean> { return (this.backend_subxact_overflowed$p ??= fieldBox(this.backend_subxact_overflowed$v, "bool")); }
  $copy(s: any): void { this.backendStatus.$set(s.backendStatus); this.proc_number = s.proc_number; this.backend_xid = s.backend_xid; this.backend_xmin = s.backend_xmin; this.backend_subxact_count = s.backend_subxact_count; this.backend_subxact_overflowed = s.backend_subxact_overflowed; }
  $clear(): void { memset(this.backendStatus, 0, PgBackendStatus.$size); this.proc_number = 0; this.backend_xid = 0; this.backend_xmin = 0; this.backend_subxact_count = 0; this.backend_subxact_overflowed = false; }
  static at(p: LocalPgBackendStatus, i: number): LocalPgBackendStatus { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 464;
  static $layout: Layout = [["backendStatus", 0, "mem", 0, () => PgBackendStatus], ["proc_number", 440, "i32", 0], ["backend_xid", 444, "u32", 0], ["backend_xmin", 448, "u32", 0], ["backend_subxact_count", 452, "i32", 0], ["backend_subxact_overflowed", 456, "bool", 0]];
}
