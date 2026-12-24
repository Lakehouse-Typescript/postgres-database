import { pg_atomic_uint64 } from '../port/atomics.ts';
import { ConditionVariable } from '../storage/condition_variable.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { WalReceiverConn } from '../../backend/replication/libpqwalreceiver/libpqwalreceiver.ts';
import type { Tuplestorestate } from '../../backend/utils/sort/tuplestore.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { TimeLineID, XLogRecPtr } from '../access/xlogdefs.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { List } from '../nodes/pg_list.ts';
import type { pg_time_t } from '../pgtime.ts';
import type { pgsocket } from '../port.ts';
import type { Oid } from '../postgres_ext.ts';
import type { CRSSnapshotAction } from './walsender.ts';
import type { ProcNumber } from '../storage/procnumber.ts';
import type { slock_t } from '../storage/s_lock.ts';

export const MAXCONNINFO = 1024;

/**
 * Status of walreceiver query execution.
 *
 * We only define statuses that are currently used.
 */

export const WALRCV_ERROR: number = 0;
export const WALRCV_OK_COMMAND: number = 1;
export const WALRCV_OK_TUPLES: number = 2;
export const WALRCV_OK_COPY_IN: number = 3;
export const WALRCV_OK_COPY_OUT: number = 4;
export const WALRCV_OK_COPY_BOTH: number = 5;

/** Values for WalRcv->walRcvState. */

export const WALRCV_STOPPED: number = 0;
export const WALRCV_STARTING: number = 1;
export const WALRCV_CONNECTING: number = 2;
export const WALRCV_STREAMING: number = 3;
export const WALRCV_WAITING: number = 4;
export const WALRCV_RESTARTING: number = 5;
export const WALRCV_STOPPING: number = 6;
export type walrcv_exec_fn = (a0: WalReceiverConn, a1: Ptr, a2: number, a3: Arr<Oid>) => WalRcvExecResult;
export type WalRcvExecStatus = number;
export type walrcv_check_conninfo_fn = (a0: Ptr, a1: boolean) => void;
export type walrcv_connect_fn = (a0: Ptr, a1: boolean, a2: boolean, a3: boolean, a4: Ptr, a5: Arr<Ptr>) => WalReceiverConn;
export type walrcv_create_slot_fn = (a0: WalReceiverConn, a1: Ptr, a2: boolean, a3: boolean, a4: boolean, a5: CRSSnapshotAction, a6: Arr<XLogRecPtr>) => Ptr;
export type walrcv_disconnect_fn = (a0: WalReceiverConn) => void;
export type walrcv_server_version_fn = (a0: WalReceiverConn) => number;
export type walrcv_alter_slot_fn = (a0: WalReceiverConn, a1: Ptr, a2: Arr<boolean>, a3: Arr<boolean>) => void;
export type walrcv_get_conninfo_fn = (a0: WalReceiverConn) => Ptr;
export type walrcv_get_senderinfo_fn = (a0: WalReceiverConn, a1: Arr<Ptr>, a2: Arr<number>) => void;
export type walrcv_identify_system_fn = (a0: WalReceiverConn, a1: Arr<TimeLineID>, a2: Arr<XLogRecPtr>) => Ptr;
export type walrcv_get_dbname_from_conninfo_fn = (a0: Ptr) => Ptr;
export type walrcv_readtimelinehistoryfile_fn = (a0: WalReceiverConn, a1: TimeLineID, a2: Arr<Ptr>, a3: Arr<Ptr>, a4: Arr<number>) => void;
export type walrcv_startstreaming_fn = (a0: WalReceiverConn, a1: WalRcvStreamOptions) => boolean;
export type walrcv_endstreaming_fn = (a0: WalReceiverConn, a1: Arr<TimeLineID>) => void;
export type walrcv_receive_fn = (a0: WalReceiverConn, a1: Arr<Ptr>, a2: Arr<pgsocket>) => number;
export type walrcv_send_fn = (a0: WalReceiverConn, a1: Ptr, a2: number) => void;
export type walrcv_get_backend_pid_fn = (a0: WalReceiverConn) => number;
export type WalRcvState = number;

/** Shared memory area for management of walreceiver process */
export class WalRcvData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get procno(): ProcNumber { return this.$m.getI32(this.$o); }
  set procno(v: ProcNumber) { this.$m.setI32(this.$o, v); }
  get pid(): number { return this.$m.getI32(this.$o + 4); }
  set pid(v: number) { this.$m.setI32(this.$o + 4, v); }
  get walRcvState(): WalRcvState { return this.$m.getI32(this.$o + 8); }
  set walRcvState(v: WalRcvState) { this.$m.setI32(this.$o + 8, v); }
  get walRcvStoppedCV(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 12); }
  set walRcvStoppedCV(v: ConditionVariable) { this.walRcvStoppedCV.$set(v); }
  get startTime(): pg_time_t { return this.$m.getN64(this.$o + 24); }
  set startTime(v: pg_time_t) { this.$m.setN64(this.$o + 24, v); }
  get receiveStart(): XLogRecPtr { return this.$m.getUn64(this.$o + 32); }
  set receiveStart(v: XLogRecPtr) { this.$m.setUn64(this.$o + 32, v); }
  get receiveStartTLI(): TimeLineID { return this.$m.getU32(this.$o + 40); }
  set receiveStartTLI(v: TimeLineID) { this.$m.setU32(this.$o + 40, v); }
  get flushedUpto(): XLogRecPtr { return this.$m.getUn64(this.$o + 48); }
  set flushedUpto(v: XLogRecPtr) { this.$m.setUn64(this.$o + 48, v); }
  get receivedTLI(): TimeLineID { return this.$m.getU32(this.$o + 56); }
  set receivedTLI(v: TimeLineID) { this.$m.setU32(this.$o + 56, v); }
  get latestChunkStart(): XLogRecPtr { return this.$m.getUn64(this.$o + 64); }
  set latestChunkStart(v: XLogRecPtr) { this.$m.setUn64(this.$o + 64, v); }
  get lastMsgSendTime(): TimestampTz { return this.$m.getI64(this.$o + 72); }
  set lastMsgSendTime(v: TimestampTz) { this.$m.setI64(this.$o + 72, v); }
  get lastMsgReceiptTime(): TimestampTz { return this.$m.getI64(this.$o + 80); }
  set lastMsgReceiptTime(v: TimestampTz) { this.$m.setI64(this.$o + 80, v); }
  get latestWalEnd(): XLogRecPtr { return this.$m.getUn64(this.$o + 88); }
  set latestWalEnd(v: XLogRecPtr) { this.$m.setUn64(this.$o + 88, v); }
  get latestWalEndTime(): TimestampTz { return this.$m.getI64(this.$o + 96); }
  set latestWalEndTime(v: TimestampTz) { this.$m.setI64(this.$o + 96, v); }
  conninfo$at(i: number): number { return this.$m.getI8(this.$o + 104 + i); }
  conninfo$put(i: number, v: number): number { this.$m.setI8(this.$o + 104 + i, v); return v; }
  get conninfo(): Ptr { return new Ptr(this.$m, this.$o + 104); }
  set conninfo(v: Ptr) { setArr(this.conninfo, v, 1024); }
  sender_host$at(i: number): number { return this.$m.getI8(this.$o + 1128 + i); }
  sender_host$put(i: number, v: number): number { this.$m.setI8(this.$o + 1128 + i, v); return v; }
  get sender_host(): Ptr { return new Ptr(this.$m, this.$o + 1128); }
  set sender_host(v: Ptr) { setArr(this.sender_host, v, 1025); }
  get sender_port(): number { return this.$m.getI32(this.$o + 2156); }
  set sender_port(v: number) { this.$m.setI32(this.$o + 2156, v); }
  slotname$at(i: number): number { return this.$m.getI8(this.$o + 2160 + i); }
  slotname$put(i: number, v: number): number { this.$m.setI8(this.$o + 2160 + i, v); return v; }
  get slotname(): Ptr { return new Ptr(this.$m, this.$o + 2160); }
  set slotname(v: Ptr) { setArr(this.slotname, v, 64); }
  get is_temp_slot(): boolean { return this.$m.getBool(this.$o + 2224); }
  set is_temp_slot(v: boolean) { this.$m.setBool(this.$o + 2224, v); }
  get ready_to_display(): boolean { return this.$m.getBool(this.$o + 2225); }
  set ready_to_display(v: boolean) { this.$m.setBool(this.$o + 2225, v); }
  /** locks shared variables shown above */
  get mutex(): slock_t { return this.$m.getI32(this.$o + 2228); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 2228, v); }
  get writtenUpto(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 2232); }
  set writtenUpto(v: pg_atomic_uint64) { this.writtenUpto.$set(v); }
  /** used as a bool */
  get apply_reply_requested(): number { return this.$m.getI32(this.$o + 2240); }
  set apply_reply_requested(v: number) { this.$m.setI32(this.$o + 2240, v); }
  static of(p: any): WalRcvData { return p === null || p.constructor === WalRcvData ? p : p.$m !== undefined ? new WalRcvData(p.$m, p.$o) : asView(WalRcvData, p); }
  static at(p: Ptr, i: number): WalRcvData { return new WalRcvData(p.$m, p.$o + i * 2248); }
  static from(p: Ptr, n: number): WalRcvData { return new WalRcvData(p.$m, p.$o + n); }
  static alloc(n: number = 2248): WalRcvData { const o = reserve(n); return new WalRcvData(reserved, o); }
  static palloc(n: number = 2248): WalRcvData { const o = allocator.take(allocator.current(), n); return new WalRcvData(reserved, o); }
  static $size = 2248;
}

export class WalRcvStreamOptions extends Struct {
  logical: boolean = false;
  /** Name of the replication slot or NULL. */
  slotname: Ptr = null;
  /** LSN of starting point. */
  startpoint: XLogRecPtr = 0;
  proto: WalRcvStreamOptions_proto = new WalRcvStreamOptions_proto();
  $copy(s: any): void { this.logical = s.logical; this.slotname = s.slotname; this.startpoint = s.startpoint; this.proto.$set(s.proto); }
  $clear(): void { this.logical = false; this.slotname = null; this.startpoint = 0; this.proto.$zero(); }
  static at(p: WalRcvStreamOptions, i: number): WalRcvStreamOptions { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["logical", 0, "bool", 0], ["slotname", 8, "ptr", 0], ["startpoint", 16, "un64", 0], ["proto", 24, "obj", 0, () => WalRcvStreamOptions_proto]];
}

export class WalRcvStreamOptions_proto extends Struct {
  $physical: WalRcvStreamOptions_proto_physical = undefined;
  get physical(): WalRcvStreamOptions_proto_physical { return (this.$physical ??= new WalRcvStreamOptions_proto_physical()); }
  set physical(v: WalRcvStreamOptions_proto_physical) { this.physical.$set(v); }
  $logical: WalRcvStreamOptions_proto_logical = undefined;
  get logical(): WalRcvStreamOptions_proto_logical { return (this.$logical ??= new WalRcvStreamOptions_proto_logical()); }
  set logical(v: WalRcvStreamOptions_proto_logical) { this.logical.$set(v); }
  $copy(s: any): void { if (s.$physical !== undefined) this.physical.$set(s.$physical); if (s.$logical !== undefined) this.logical.$set(s.$logical); }
  $clear(): void { this.$physical = undefined; this.$logical = undefined; }
  static at(p: WalRcvStreamOptions_proto, i: number): WalRcvStreamOptions_proto { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["physical", 0, "lazy", 0], ["logical", 0, "lazy", 0]];
}

export class WalRcvStreamOptions_proto_physical extends Struct {
  /** Starting timeline */
  startpointTLI: TimeLineID = 0;
  $copy(s: any): void { this.startpointTLI = s.startpointTLI; }
  $clear(): void { this.startpointTLI = 0; }
  static at(p: WalRcvStreamOptions_proto_physical, i: number): WalRcvStreamOptions_proto_physical { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["startpointTLI", 0, "u32", 0]];
}

export class WalRcvStreamOptions_proto_logical extends Struct {
  /** Logical protocol version */
  proto_version: number = 0;
  /** String list of publications */
  publication_names: List = null;
  /** Ask publisher to use binary */
  binary: boolean = false;
  /** Streaming of large transactions */
  streaming_str: Ptr = null;
  twophase: boolean = false;
  origin: Ptr = null;
  $copy(s: any): void { this.proto_version = s.proto_version; this.publication_names = s.publication_names; this.binary = s.binary; this.streaming_str = s.streaming_str; this.twophase = s.twophase; this.origin = s.origin; }
  $clear(): void { this.proto_version = 0; this.publication_names = null; this.binary = false; this.streaming_str = null; this.twophase = false; this.origin = null; }
  static at(p: WalRcvStreamOptions_proto_logical, i: number): WalRcvStreamOptions_proto_logical { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["proto_version", 0, "u32", 0], ["publication_names", 8, "ptr", 0], ["binary", 16, "bool", 0], ["streaming_str", 24, "ptr", 0], ["twophase", 32, "bool", 0], ["origin", 40, "ptr", 0]];
}

/**
 * Return value for walrcv_exec, returns the status of the execution and
 * tuples if any.
 */
export class WalRcvExecResult extends Struct {
  status: WalRcvExecStatus = 0;
  sqlstate: number = 0;
  err: Ptr = null;
  tuplestore: Tuplestorestate = null;
  tupledesc: TupleDescData = null;
  $copy(s: any): void { this.status = s.status; this.sqlstate = s.sqlstate; this.err = s.err; this.tuplestore = s.tuplestore; this.tupledesc = s.tupledesc; }
  $clear(): void { this.status = 0; this.sqlstate = 0; this.err = null; this.tuplestore = null; this.tupledesc = null; }
  static at(p: WalRcvExecResult, i: number): WalRcvExecResult { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["status", 0, "e32", 0], ["sqlstate", 4, "i32", 0], ["err", 8, "ptr", 0], ["tuplestore", 16, "ptr", 0], ["tupledesc", 24, "ptr", 0]];
}

export class WalReceiverFunctionsType extends Struct {
  walrcv_connect: walrcv_connect_fn = null;
  walrcv_check_conninfo: walrcv_check_conninfo_fn = null;
  walrcv_get_conninfo: walrcv_get_conninfo_fn = null;
  walrcv_get_senderinfo: walrcv_get_senderinfo_fn = null;
  walrcv_identify_system: walrcv_identify_system_fn = null;
  walrcv_get_dbname_from_conninfo: walrcv_get_dbname_from_conninfo_fn = null;
  walrcv_server_version: walrcv_server_version_fn = null;
  walrcv_readtimelinehistoryfile: walrcv_readtimelinehistoryfile_fn = null;
  walrcv_startstreaming: walrcv_startstreaming_fn = null;
  walrcv_endstreaming: walrcv_endstreaming_fn = null;
  walrcv_receive: walrcv_receive_fn = null;
  walrcv_send: walrcv_send_fn = null;
  walrcv_create_slot: walrcv_create_slot_fn = null;
  walrcv_alter_slot: walrcv_alter_slot_fn = null;
  walrcv_get_backend_pid: walrcv_get_backend_pid_fn = null;
  walrcv_exec: walrcv_exec_fn = null;
  walrcv_disconnect: walrcv_disconnect_fn = null;
  $copy(s: any): void { this.walrcv_connect = s.walrcv_connect; this.walrcv_check_conninfo = s.walrcv_check_conninfo; this.walrcv_get_conninfo = s.walrcv_get_conninfo; this.walrcv_get_senderinfo = s.walrcv_get_senderinfo; this.walrcv_identify_system = s.walrcv_identify_system; this.walrcv_get_dbname_from_conninfo = s.walrcv_get_dbname_from_conninfo; this.walrcv_server_version = s.walrcv_server_version; this.walrcv_readtimelinehistoryfile = s.walrcv_readtimelinehistoryfile; this.walrcv_startstreaming = s.walrcv_startstreaming; this.walrcv_endstreaming = s.walrcv_endstreaming; this.walrcv_receive = s.walrcv_receive; this.walrcv_send = s.walrcv_send; this.walrcv_create_slot = s.walrcv_create_slot; this.walrcv_alter_slot = s.walrcv_alter_slot; this.walrcv_get_backend_pid = s.walrcv_get_backend_pid; this.walrcv_exec = s.walrcv_exec; this.walrcv_disconnect = s.walrcv_disconnect; }
  $clear(): void { this.walrcv_connect = null; this.walrcv_check_conninfo = null; this.walrcv_get_conninfo = null; this.walrcv_get_senderinfo = null; this.walrcv_identify_system = null; this.walrcv_get_dbname_from_conninfo = null; this.walrcv_server_version = null; this.walrcv_readtimelinehistoryfile = null; this.walrcv_startstreaming = null; this.walrcv_endstreaming = null; this.walrcv_receive = null; this.walrcv_send = null; this.walrcv_create_slot = null; this.walrcv_alter_slot = null; this.walrcv_get_backend_pid = null; this.walrcv_exec = null; this.walrcv_disconnect = null; }
  static at(p: WalReceiverFunctionsType, i: number): WalReceiverFunctionsType { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["walrcv_connect", 0, "ptr", 0], ["walrcv_check_conninfo", 8, "ptr", 0], ["walrcv_get_conninfo", 16, "ptr", 0], ["walrcv_get_senderinfo", 24, "ptr", 0], ["walrcv_identify_system", 32, "ptr", 0], ["walrcv_get_dbname_from_conninfo", 40, "ptr", 0], ["walrcv_server_version", 48, "ptr", 0], ["walrcv_readtimelinehistoryfile", 56, "ptr", 0], ["walrcv_startstreaming", 64, "ptr", 0], ["walrcv_endstreaming", 72, "ptr", 0], ["walrcv_receive", 80, "ptr", 0], ["walrcv_send", 88, "ptr", 0], ["walrcv_create_slot", 96, "ptr", 0], ["walrcv_alter_slot", 104, "ptr", 0], ["walrcv_get_backend_pid", 112, "ptr", 0], ["walrcv_exec", 120, "ptr", 0], ["walrcv_disconnect", 128, "ptr", 0]];
}
