import { dclist_head, dlist_head, dlist_node } from '../lib/ilist.ts';
import { pairingheap_node } from '../lib/pairingheap.ts';
import { ItemPointerData } from '../storage/itemptr.ts';
import { RelFileLocator } from '../storage/relfilelocator.ts';
import { Arr, Layout, Ptr, Struct, elemAt, fieldBox, memset, owned } from '../../runtime/c.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { ReplOriginId, XLogRecPtr } from '../access/xlogdefs.ts';
import type { CommandId, TransactionId } from '../c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { pairingheap } from '../lib/pairingheap.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Oid } from '../postgres_ext.ts';
import type { SharedInvalidationMessage } from '../storage/sinval.ts';
import type { RelationData } from '../utils/rel.ts';
import type { SnapshotData } from '../utils/snapshot.ts';
import type { HTAB } from '../../runtime/hash.ts';

export const RBTXN_HAS_PARTIAL_CHANGE = 32;
export const RBTXN_HAS_STREAMABLE_CHANGE = 256;
export const RBTXN_IS_SUBXACT = 2;
export const RBTXN_IS_SERIALIZED = 4;
export const RBTXN_IS_SERIALIZED_CLEAR = 8;
export const RBTXN_IS_COMMITTED = 1024;
export const RBTXN_IS_ABORTED = 2048;
export const RBTXN_SENT_PREPARE = 512;
export const RBTXN_IS_STREAMED = 16;
export const RBTXN_IS_PREPARED = 64;
export const RBTXN_SKIPPED_PREPARE = 128;
export const RBTXN_DISTR_INVAL_OVERFLOWED = 4096;
export const RBTXN_HAS_CATALOG_CHANGES = 1;

/**
 * Types of the change passed to a 'change' callback.
 *
 * For efficiency and simplicity reasons we want to keep Snapshots, CommandIds
 * and ComboCids in the same list with the user visible INSERT/UPDATE/DELETE
 * changes. Users of the decoding facilities will never see changes with
 * *_INTERNAL_* actions.
 *
 * The INTERNAL_SPEC_INSERT and INTERNAL_SPEC_CONFIRM, and INTERNAL_SPEC_ABORT
 * changes concern "speculative insertions", their confirmation, and abort
 * respectively.  They're used by INSERT .. ON CONFLICT .. UPDATE.  Users of
 * logical decoding don't have to care about these.
 */

export const REORDER_BUFFER_CHANGE_INSERT: number = 0;
export const REORDER_BUFFER_CHANGE_UPDATE: number = 1;
export const REORDER_BUFFER_CHANGE_DELETE: number = 2;
export const REORDER_BUFFER_CHANGE_MESSAGE: number = 3;
export const REORDER_BUFFER_CHANGE_INVALIDATION: number = 4;
export const REORDER_BUFFER_CHANGE_INTERNAL_SNAPSHOT: number = 5;
export const REORDER_BUFFER_CHANGE_INTERNAL_COMMAND_ID: number = 6;
export const REORDER_BUFFER_CHANGE_INTERNAL_TUPLECID: number = 7;
export const REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT: number = 8;
export const REORDER_BUFFER_CHANGE_INTERNAL_SPEC_CONFIRM: number = 9;
export const REORDER_BUFFER_CHANGE_INTERNAL_SPEC_ABORT: number = 10;
export const REORDER_BUFFER_CHANGE_TRUNCATE: number = 11;

/** possible values for debug_logical_replication_streaming */

export type DebugLogicalRepStreamingMode = number;
export const DEBUG_LOGICAL_REP_STREAMING_BUFFERED: number = 0;
export const DEBUG_LOGICAL_REP_STREAMING_IMMEDIATE: number = 1;
export type ReorderBufferBeginCB = (a0: ReorderBuffer, a1: ReorderBufferTXN) => void;
export type ReorderBufferApplyChangeCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: RelationData, a3: ReorderBufferChange) => void;
export type ReorderBufferApplyTruncateCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: number, a3: Arr<RelationData>, a4: ReorderBufferChange) => void;
export type ReorderBufferCommitCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type ReorderBufferMessageCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr, a3: boolean, a4: Ptr, a5: number, a6: Ptr) => void;
export type ReorderBufferPrepareCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type ReorderBufferCommitPreparedCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type ReorderBufferRollbackPreparedCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr, a3: TimestampTz) => void;
export type ReorderBufferStreamStartCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type ReorderBufferStreamStopCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type ReorderBufferStreamAbortCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type ReorderBufferStreamPrepareCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type ReorderBufferStreamCommitCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type ReorderBufferStreamChangeCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: RelationData, a3: ReorderBufferChange) => void;
export type ReorderBufferStreamMessageCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr, a3: boolean, a4: Ptr, a5: number, a6: Ptr) => void;
export type ReorderBufferStreamTruncateCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: number, a3: Arr<RelationData>, a4: ReorderBufferChange) => void;
export type ReorderBufferUpdateProgressTxnCB = (a0: ReorderBuffer, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type ReorderBufferChangeType = number;

/**
 * a single 'change', can be an insert (with one tuple), an update (old, new),
 * or a delete (old).
 *
 * The same struct is also used internally for other purposes but that should
 * never be visible outside reorderbuffer.c.
 */
export class ReorderBufferChange extends Struct {
  lsn: XLogRecPtr = 0;
  action: ReorderBufferChangeType = 0;
  txn: ReorderBufferTXN = null;
  origin_id: ReplOriginId = 0;
  data: ReorderBufferChange_data = new ReorderBufferChange_data();
  node: dlist_node = owned(new dlist_node(), this);
  $copy(s: any): void { this.lsn = s.lsn; this.action = s.action; this.txn = s.txn; this.origin_id = s.origin_id; this.data.$set(s.data); this.node.$set(s.node); }
  $clear(): void { this.lsn = 0; this.action = 0; this.txn = null; this.origin_id = 0; this.data.$zero(); this.node.$zero(); }
  static at(p: ReorderBufferChange, i: number): ReorderBufferChange { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["lsn", 0, "un64", 0], ["action", 8, "e32", 0], ["txn", 16, "ptr", 0], ["origin_id", 24, "u16", 0], ["data", 32, "obj", 0, () => ReorderBufferChange_data], ["node", 72, "obj", 0, () => dlist_node]];
}

/**
 * Context data for the change. Which part of the union is valid depends
 * on action.
 */
export class ReorderBufferChange_data extends Struct {
  $tp: ReorderBufferChange_data_tp = undefined;
  get tp(): ReorderBufferChange_data_tp { return (this.$tp ??= new ReorderBufferChange_data_tp()); }
  set tp(v: ReorderBufferChange_data_tp) { this.tp.$set(v); }
  $truncate: ReorderBufferChange_data_truncate = undefined;
  get truncate(): ReorderBufferChange_data_truncate { return (this.$truncate ??= new ReorderBufferChange_data_truncate()); }
  set truncate(v: ReorderBufferChange_data_truncate) { this.truncate.$set(v); }
  $msg: ReorderBufferChange_data_msg = undefined;
  get msg(): ReorderBufferChange_data_msg { return (this.$msg ??= new ReorderBufferChange_data_msg()); }
  set msg(v: ReorderBufferChange_data_msg) { this.msg.$set(v); }
  snapshot: SnapshotData = null;
  command_id: CommandId = 0;
  $tuplecid: ReorderBufferChange_data_tuplecid = undefined;
  get tuplecid(): ReorderBufferChange_data_tuplecid { return (this.$tuplecid ??= new ReorderBufferChange_data_tuplecid()); }
  set tuplecid(v: ReorderBufferChange_data_tuplecid) { this.tuplecid.$set(v); }
  $inval: ReorderBufferChange_data_inval = undefined;
  get inval(): ReorderBufferChange_data_inval { return (this.$inval ??= new ReorderBufferChange_data_inval()); }
  set inval(v: ReorderBufferChange_data_inval) { this.inval.$set(v); }
  $copy(s: any): void { if (s.$tp !== undefined) this.tp.$set(s.$tp); if (s.$truncate !== undefined) this.truncate.$set(s.$truncate); if (s.$msg !== undefined) this.msg.$set(s.$msg); this.snapshot = s.snapshot; this.command_id = s.command_id; if (s.$tuplecid !== undefined) this.tuplecid.$set(s.$tuplecid); if (s.$inval !== undefined) this.inval.$set(s.$inval); }
  $clear(): void { this.$tp = undefined; this.$truncate = undefined; this.$msg = undefined; this.snapshot = null; this.command_id = 0; this.$tuplecid = undefined; this.$inval = undefined; }
  static at(p: ReorderBufferChange_data, i: number): ReorderBufferChange_data { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["tp", 0, "lazy", 0], ["truncate", 0, "lazy", 0], ["msg", 0, "lazy", 0], ["snapshot", 0, "ptr", 0], ["command_id", 0, "u32", 0], ["tuplecid", 0, "lazy", 0], ["inval", 0, "lazy", 0]];
}

/** Old, new tuples when action == *_INSERT|UPDATE|DELETE */
export class ReorderBufferChange_data_tp extends Struct {
  rlocator: RelFileLocator = RelFileLocator.alloc();
  clear_toast_afterwards: boolean = false;
  oldtuple: HeapTupleData = null;
  newtuple: HeapTupleData = null;
  $copy(s: any): void { this.rlocator.$set(s.rlocator); this.clear_toast_afterwards = s.clear_toast_afterwards; this.oldtuple = s.oldtuple; this.newtuple = s.newtuple; }
  $clear(): void { memset(this.rlocator, 0, RelFileLocator.$size); this.clear_toast_afterwards = false; this.oldtuple = null; this.newtuple = null; }
  static at(p: ReorderBufferChange_data_tp, i: number): ReorderBufferChange_data_tp { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["rlocator", 0, "mem", 0, () => RelFileLocator], ["clear_toast_afterwards", 12, "bool", 0], ["oldtuple", 16, "ptr", 0], ["newtuple", 24, "ptr", 0]];
}

/**
 * Truncate data for REORDER_BUFFER_CHANGE_TRUNCATE representing one
 * set of relations to be truncated.
 */
export class ReorderBufferChange_data_truncate extends Struct {
  nrelids: number = 0;
  cascade: boolean = false;
  restart_seqs: boolean = false;
  relids: Arr<Oid> = null;
  $copy(s: any): void { this.nrelids = s.nrelids; this.cascade = s.cascade; this.restart_seqs = s.restart_seqs; this.relids = s.relids; }
  $clear(): void { this.nrelids = 0; this.cascade = false; this.restart_seqs = false; this.relids = null; }
  static at(p: ReorderBufferChange_data_truncate, i: number): ReorderBufferChange_data_truncate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["nrelids", 0, "un64", 0], ["cascade", 8, "bool", 0], ["restart_seqs", 9, "bool", 0], ["relids", 16, "ptr", 0]];
}

/** Message with arbitrary data. */
export class ReorderBufferChange_data_msg extends Struct {
  prefix: Ptr = null;
  message_size$v: number = 0;
  message_size$p: Arr<number> = null;
  get message_size(): number { const p = this.message_size$p; return p === null ? this.message_size$v : p[0]; }
  set message_size(v: number) { const p = this.message_size$p; if (p === null) this.message_size$v = v; else p[0] = v; }
  get message_size$(): Arr<number> { return (this.message_size$p ??= fieldBox(this.message_size$v, "un64")); }
  message: Ptr = null;
  $copy(s: any): void { this.prefix = s.prefix; this.message_size = s.message_size; this.message = s.message; }
  $clear(): void { this.prefix = null; this.message_size = 0; this.message = null; }
  static at(p: ReorderBufferChange_data_msg, i: number): ReorderBufferChange_data_msg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["prefix", 0, "ptr", 0], ["message_size", 8, "un64", 0], ["message", 16, "ptr", 0]];
}

/**
 * tuplecid changes are used to follow catalog tuple movements (i.e.,
 * DDL changes); we need them to create the HistoricTupleCidHash table
 * used with historical snapshots.  For historical reasons we store
 * these with the toplevel txn, not each subtxn; and yet we need to
 * remove them on subxact aborts, so we record the subxid separately.
 * Set when action == *_INTERNAL_TUPLECID.
 */
export class ReorderBufferChange_data_tuplecid extends Struct {
  locator: RelFileLocator = RelFileLocator.alloc();
  tid: ItemPointerData = ItemPointerData.alloc();
  cmin: CommandId = 0;
  cmax: CommandId = 0;
  combocid: CommandId = 0;
  subxid: TransactionId = 0;
  $copy(s: any): void { this.locator.$set(s.locator); this.tid.$set(s.tid); this.cmin = s.cmin; this.cmax = s.cmax; this.combocid = s.combocid; this.subxid = s.subxid; }
  $clear(): void { memset(this.locator, 0, RelFileLocator.$size); memset(this.tid, 0, ItemPointerData.$size); this.cmin = 0; this.cmax = 0; this.combocid = 0; this.subxid = 0; }
  static at(p: ReorderBufferChange_data_tuplecid, i: number): ReorderBufferChange_data_tuplecid { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 36;
  static $layout: Layout = [["locator", 0, "mem", 0, () => RelFileLocator], ["tid", 12, "mem", 0, () => ItemPointerData], ["cmin", 20, "u32", 0], ["cmax", 24, "u32", 0], ["combocid", 28, "u32", 0], ["subxid", 32, "u32", 0]];
}

/** Invalidation. */
export class ReorderBufferChange_data_inval extends Struct {
  /** Number of messages */
  ninvalidations: number = 0;
  /** invalidation message */
  invalidations: SharedInvalidationMessage = null;
  $copy(s: any): void { this.ninvalidations = s.ninvalidations; this.invalidations = s.invalidations; }
  $clear(): void { this.ninvalidations = 0; this.invalidations = null; }
  static at(p: ReorderBufferChange_data_inval, i: number): ReorderBufferChange_data_inval { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["ninvalidations", 0, "u32", 0], ["invalidations", 8, "ptr", 0]];
}

export class ReorderBufferTXN extends Struct {
  txn_flags: number = 0;
  xid$v: TransactionId = 0;
  xid$p: Arr<TransactionId> = null;
  get xid(): TransactionId { const p = this.xid$p; return p === null ? this.xid$v : p[0]; }
  set xid(v: TransactionId) { const p = this.xid$p; if (p === null) this.xid$v = v; else p[0] = v; }
  get xid$(): Arr<TransactionId> { return (this.xid$p ??= fieldBox(this.xid$v, "u32")); }
  toplevel_xid: TransactionId = 0;
  gid: Ptr = null;
  first_lsn: XLogRecPtr = 0;
  final_lsn: XLogRecPtr = 0;
  end_lsn: XLogRecPtr = 0;
  toptxn: ReorderBufferTXN = null;
  restart_decoding_lsn: XLogRecPtr = 0;
  origin_id: ReplOriginId = 0;
  origin_lsn: XLogRecPtr = 0;
  commit_time: TimestampTz = 0n;
  get prepare_time(): TimestampTz { return this.commit_time; }
  set prepare_time(v: TimestampTz) { this.commit_time = v; }
  get abort_time(): TimestampTz { return this.commit_time; }
  set abort_time(v: TimestampTz) { this.commit_time = v; }
  base_snapshot: SnapshotData = null;
  base_snapshot_lsn: XLogRecPtr = 0;
  /** link in txns_by_base_snapshot_lsn */
  base_snapshot_node: dlist_node = owned(new dlist_node(), this);
  snapshot_now: SnapshotData = null;
  command_id: CommandId = 0;
  nentries: bigint = 0n;
  nentries_mem: bigint = 0n;
  changes: dlist_head = new dlist_head();
  tuplecids: dlist_head = new dlist_head();
  ntuplecids: bigint = 0n;
  tuplecid_hash: HTAB = null;
  toast_hash: HTAB = null;
  subtxns: dlist_head = new dlist_head();
  nsubtxns: number = 0;
  ninvalidations$v: number = 0;
  ninvalidations$p: Arr<number> = null;
  get ninvalidations(): number { const p = this.ninvalidations$p; return p === null ? this.ninvalidations$v : p[0]; }
  set ninvalidations(v: number) { const p = this.ninvalidations$p; if (p === null) this.ninvalidations$v = v; else p[0] = v; }
  get ninvalidations$(): Arr<number> { return (this.ninvalidations$p ??= fieldBox(this.ninvalidations$v, "u32")); }
  invalidations$v: SharedInvalidationMessage = null;
  invalidations$p: Arr<SharedInvalidationMessage> = null;
  get invalidations(): SharedInvalidationMessage { const p = this.invalidations$p; return p === null ? this.invalidations$v : p[0]; }
  set invalidations(v: SharedInvalidationMessage) { const p = this.invalidations$p; if (p === null) this.invalidations$v = v; else p[0] = v; }
  get invalidations$(): Arr<SharedInvalidationMessage> { return (this.invalidations$p ??= fieldBox(this.invalidations$v, "ptr")); }
  ninvalidations_distributed$v: number = 0;
  ninvalidations_distributed$p: Arr<number> = null;
  get ninvalidations_distributed(): number { const p = this.ninvalidations_distributed$p; return p === null ? this.ninvalidations_distributed$v : p[0]; }
  set ninvalidations_distributed(v: number) { const p = this.ninvalidations_distributed$p; if (p === null) this.ninvalidations_distributed$v = v; else p[0] = v; }
  get ninvalidations_distributed$(): Arr<number> { return (this.ninvalidations_distributed$p ??= fieldBox(this.ninvalidations_distributed$v, "u32")); }
  invalidations_distributed$v: SharedInvalidationMessage = null;
  invalidations_distributed$p: Arr<SharedInvalidationMessage> = null;
  get invalidations_distributed(): SharedInvalidationMessage { const p = this.invalidations_distributed$p; return p === null ? this.invalidations_distributed$v : p[0]; }
  set invalidations_distributed(v: SharedInvalidationMessage) { const p = this.invalidations_distributed$p; if (p === null) this.invalidations_distributed$v = v; else p[0] = v; }
  get invalidations_distributed$(): Arr<SharedInvalidationMessage> { return (this.invalidations_distributed$p ??= fieldBox(this.invalidations_distributed$v, "ptr")); }
  node: dlist_node = owned(new dlist_node(), this);
  catchange_node: dlist_node = owned(new dlist_node(), this);
  txn_node: pairingheap_node = owned(new pairingheap_node(), this);
  size: number = 0;
  total_size: number = 0;
  output_plugin_private: any = null;
  $copy(s: any): void { this.txn_flags = s.txn_flags; this.xid = s.xid; this.toplevel_xid = s.toplevel_xid; this.gid = s.gid; this.first_lsn = s.first_lsn; this.final_lsn = s.final_lsn; this.end_lsn = s.end_lsn; this.toptxn = s.toptxn; this.restart_decoding_lsn = s.restart_decoding_lsn; this.origin_id = s.origin_id; this.origin_lsn = s.origin_lsn; this.commit_time = s.commit_time; this.base_snapshot = s.base_snapshot; this.base_snapshot_lsn = s.base_snapshot_lsn; this.base_snapshot_node.$set(s.base_snapshot_node); this.snapshot_now = s.snapshot_now; this.command_id = s.command_id; this.nentries = s.nentries; this.nentries_mem = s.nentries_mem; this.changes.$set(s.changes); this.tuplecids.$set(s.tuplecids); this.ntuplecids = s.ntuplecids; this.tuplecid_hash = s.tuplecid_hash; this.toast_hash = s.toast_hash; this.subtxns.$set(s.subtxns); this.nsubtxns = s.nsubtxns; this.ninvalidations = s.ninvalidations; this.invalidations = s.invalidations; this.ninvalidations_distributed = s.ninvalidations_distributed; this.invalidations_distributed = s.invalidations_distributed; this.node.$set(s.node); this.catchange_node.$set(s.catchange_node); this.txn_node.$set(s.txn_node); this.size = s.size; this.total_size = s.total_size; this.output_plugin_private = s.output_plugin_private; }
  $clear(): void { this.txn_flags = 0; this.xid = 0; this.toplevel_xid = 0; this.gid = null; this.first_lsn = 0; this.final_lsn = 0; this.end_lsn = 0; this.toptxn = null; this.restart_decoding_lsn = 0; this.origin_id = 0; this.origin_lsn = 0; this.commit_time = 0n; this.base_snapshot = null; this.base_snapshot_lsn = 0; this.base_snapshot_node.$zero(); this.snapshot_now = null; this.command_id = 0; this.nentries = 0n; this.nentries_mem = 0n; this.changes.$zero(); this.tuplecids.$zero(); this.ntuplecids = 0n; this.tuplecid_hash = null; this.toast_hash = null; this.subtxns.$zero(); this.nsubtxns = 0; this.ninvalidations = 0; this.invalidations = null; this.ninvalidations_distributed = 0; this.invalidations_distributed = null; this.node.$zero(); this.catchange_node.$zero(); this.txn_node.$zero(); this.size = 0; this.total_size = 0; this.output_plugin_private = null; }
  static at(p: ReorderBufferTXN, i: number): ReorderBufferTXN { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 336;
  static $layout: Layout = [["txn_flags", 0, "u32", 0], ["xid", 4, "u32", 0], ["toplevel_xid", 8, "u32", 0], ["gid", 16, "ptr", 0], ["first_lsn", 24, "un64", 0], ["final_lsn", 32, "un64", 0], ["end_lsn", 40, "un64", 0], ["toptxn", 48, "ptr", 0], ["restart_decoding_lsn", 56, "un64", 0], ["origin_id", 64, "u16", 0], ["origin_lsn", 72, "un64", 0], ["commit_time", 80, "i64", 0], ["base_snapshot", 88, "ptr", 0], ["base_snapshot_lsn", 96, "un64", 0], ["base_snapshot_node", 104, "obj", 0, () => dlist_node], ["snapshot_now", 120, "ptr", 0], ["command_id", 128, "u32", 0], ["nentries", 136, "u64", 0], ["nentries_mem", 144, "u64", 0], ["changes", 152, "obj", 0, () => dlist_head], ["tuplecids", 168, "obj", 0, () => dlist_head], ["ntuplecids", 184, "u64", 0], ["tuplecid_hash", 192, "ptr", 0], ["toast_hash", 200, "ptr", 0], ["subtxns", 208, "obj", 0, () => dlist_head], ["nsubtxns", 224, "u32", 0], ["ninvalidations", 228, "u32", 0], ["invalidations", 232, "ptr", 0], ["ninvalidations_distributed", 240, "u32", 0], ["invalidations_distributed", 248, "ptr", 0], ["node", 256, "obj", 0, () => dlist_node], ["catchange_node", 272, "obj", 0, () => dlist_node], ["txn_node", 288, "obj", 0, () => pairingheap_node], ["size", 312, "un64", 0], ["total_size", 320, "un64", 0], ["output_plugin_private", 328, "ptr", 0]];
}

/**
 * Commit or Prepare time, only known when we read the actual commit or
 * prepare record.
 */
export class ReorderBufferTXN_u11 extends Struct {
  commit_time: TimestampTz = 0n;
  get prepare_time(): TimestampTz { return this.commit_time; }
  set prepare_time(v: TimestampTz) { this.commit_time = v; }
  get abort_time(): TimestampTz { return this.commit_time; }
  set abort_time(v: TimestampTz) { this.commit_time = v; }
  $copy(s: any): void { this.commit_time = s.commit_time; }
  $clear(): void { this.commit_time = 0n; }
  static at(p: ReorderBufferTXN_u11, i: number): ReorderBufferTXN_u11 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["commit_time", 0, "i64", 0]];
}

export class ReorderBuffer extends Struct {
  by_txn: HTAB = null;
  toplevel_by_lsn: dlist_head = new dlist_head();
  txns_by_base_snapshot_lsn: dlist_head = new dlist_head();
  catchange_txns: dclist_head = new dclist_head();
  by_txn_last_xid: TransactionId = 0;
  by_txn_last_txn: ReorderBufferTXN = null;
  begin: ReorderBufferBeginCB = null;
  apply_change: ReorderBufferApplyChangeCB = null;
  apply_truncate: ReorderBufferApplyTruncateCB = null;
  commit: ReorderBufferCommitCB = null;
  message: ReorderBufferMessageCB = null;
  begin_prepare: ReorderBufferBeginCB = null;
  prepare: ReorderBufferPrepareCB = null;
  commit_prepared: ReorderBufferCommitPreparedCB = null;
  rollback_prepared: ReorderBufferRollbackPreparedCB = null;
  stream_start: ReorderBufferStreamStartCB = null;
  stream_stop: ReorderBufferStreamStopCB = null;
  stream_abort: ReorderBufferStreamAbortCB = null;
  stream_prepare: ReorderBufferStreamPrepareCB = null;
  stream_commit: ReorderBufferStreamCommitCB = null;
  stream_change: ReorderBufferStreamChangeCB = null;
  stream_message: ReorderBufferStreamMessageCB = null;
  stream_truncate: ReorderBufferStreamTruncateCB = null;
  update_progress_txn: ReorderBufferUpdateProgressTxnCB = null;
  private_data: any = null;
  output_rewrites: boolean = false;
  context: MemoryContextData = null;
  change_context: MemoryContextData = null;
  txn_context: MemoryContextData = null;
  tup_context: MemoryContextData = null;
  current_restart_decoding_lsn: XLogRecPtr = 0;
  outbuf: Ptr = null;
  outbufsize: number = 0;
  size: number = 0;
  txn_heap: pairingheap = null;
  /** number of transactions spilled to disk */
  spillTxns: bigint = 0n;
  /** spill-to-disk invocation counter */
  spillCount: bigint = 0n;
  /** amount of data spilled to disk */
  spillBytes: bigint = 0n;
  /** number of transactions streamed */
  streamTxns: bigint = 0n;
  /** streaming invocation counter */
  streamCount: bigint = 0n;
  /** amount of data decoded */
  streamBytes: bigint = 0n;
  memExceededCount: bigint = 0n;
  /** total number of transactions sent */
  totalTxns: bigint = 0n;
  /** total amount of data decoded */
  totalBytes: bigint = 0n;
  $copy(s: any): void { this.by_txn = s.by_txn; this.toplevel_by_lsn.$set(s.toplevel_by_lsn); this.txns_by_base_snapshot_lsn.$set(s.txns_by_base_snapshot_lsn); this.catchange_txns.$set(s.catchange_txns); this.by_txn_last_xid = s.by_txn_last_xid; this.by_txn_last_txn = s.by_txn_last_txn; this.begin = s.begin; this.apply_change = s.apply_change; this.apply_truncate = s.apply_truncate; this.commit = s.commit; this.message = s.message; this.begin_prepare = s.begin_prepare; this.prepare = s.prepare; this.commit_prepared = s.commit_prepared; this.rollback_prepared = s.rollback_prepared; this.stream_start = s.stream_start; this.stream_stop = s.stream_stop; this.stream_abort = s.stream_abort; this.stream_prepare = s.stream_prepare; this.stream_commit = s.stream_commit; this.stream_change = s.stream_change; this.stream_message = s.stream_message; this.stream_truncate = s.stream_truncate; this.update_progress_txn = s.update_progress_txn; this.private_data = s.private_data; this.output_rewrites = s.output_rewrites; this.context = s.context; this.change_context = s.change_context; this.txn_context = s.txn_context; this.tup_context = s.tup_context; this.current_restart_decoding_lsn = s.current_restart_decoding_lsn; this.outbuf = s.outbuf; this.outbufsize = s.outbufsize; this.size = s.size; this.txn_heap = s.txn_heap; this.spillTxns = s.spillTxns; this.spillCount = s.spillCount; this.spillBytes = s.spillBytes; this.streamTxns = s.streamTxns; this.streamCount = s.streamCount; this.streamBytes = s.streamBytes; this.memExceededCount = s.memExceededCount; this.totalTxns = s.totalTxns; this.totalBytes = s.totalBytes; }
  $clear(): void { this.by_txn = null; this.toplevel_by_lsn.$zero(); this.txns_by_base_snapshot_lsn.$zero(); this.catchange_txns.$zero(); this.by_txn_last_xid = 0; this.by_txn_last_txn = null; this.begin = null; this.apply_change = null; this.apply_truncate = null; this.commit = null; this.message = null; this.begin_prepare = null; this.prepare = null; this.commit_prepared = null; this.rollback_prepared = null; this.stream_start = null; this.stream_stop = null; this.stream_abort = null; this.stream_prepare = null; this.stream_commit = null; this.stream_change = null; this.stream_message = null; this.stream_truncate = null; this.update_progress_txn = null; this.private_data = null; this.output_rewrites = false; this.context = null; this.change_context = null; this.txn_context = null; this.tup_context = null; this.current_restart_decoding_lsn = 0; this.outbuf = null; this.outbufsize = 0; this.size = 0; this.txn_heap = null; this.spillTxns = 0n; this.spillCount = 0n; this.spillBytes = 0n; this.streamTxns = 0n; this.streamCount = 0n; this.streamBytes = 0n; this.memExceededCount = 0n; this.totalTxns = 0n; this.totalBytes = 0n; }
  static at(p: ReorderBuffer, i: number): ReorderBuffer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 384;
  static $layout: Layout = [["by_txn", 0, "ptr", 0], ["toplevel_by_lsn", 8, "obj", 0, () => dlist_head], ["txns_by_base_snapshot_lsn", 24, "obj", 0, () => dlist_head], ["catchange_txns", 40, "obj", 0, () => dclist_head], ["by_txn_last_xid", 64, "u32", 0], ["by_txn_last_txn", 72, "ptr", 0], ["begin", 80, "ptr", 0], ["apply_change", 88, "ptr", 0], ["apply_truncate", 96, "ptr", 0], ["commit", 104, "ptr", 0], ["message", 112, "ptr", 0], ["begin_prepare", 120, "ptr", 0], ["prepare", 128, "ptr", 0], ["commit_prepared", 136, "ptr", 0], ["rollback_prepared", 144, "ptr", 0], ["stream_start", 152, "ptr", 0], ["stream_stop", 160, "ptr", 0], ["stream_abort", 168, "ptr", 0], ["stream_prepare", 176, "ptr", 0], ["stream_commit", 184, "ptr", 0], ["stream_change", 192, "ptr", 0], ["stream_message", 200, "ptr", 0], ["stream_truncate", 208, "ptr", 0], ["update_progress_txn", 216, "ptr", 0], ["private_data", 224, "ptr", 0], ["output_rewrites", 232, "bool", 0], ["context", 240, "ptr", 0], ["change_context", 248, "ptr", 0], ["txn_context", 256, "ptr", 0], ["tup_context", 264, "ptr", 0], ["current_restart_decoding_lsn", 272, "un64", 0], ["outbuf", 280, "ptr", 0], ["outbufsize", 288, "un64", 0], ["size", 296, "un64", 0], ["txn_heap", 304, "ptr", 0], ["spillTxns", 312, "i64", 0], ["spillCount", 320, "i64", 0], ["spillBytes", 328, "i64", 0], ["streamTxns", 336, "i64", 0], ["streamCount", 344, "i64", 0], ["streamBytes", 352, "i64", 0], ["memExceededCount", 360, "i64", 0], ["totalTxns", 368, "i64", 0], ["totalBytes", 376, "i64", 0]];
}
