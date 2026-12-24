import { ItemPointerData } from '../storage/itemptr.ts';
import { Arr, Datum, Layout, Ptr, Struct, elemAt, memset } from '../../runtime/c.ts';
import type { ReadStream } from '../../backend/storage/aio/read_stream.ts';
import type { BufferAccessStrategyData } from '../../backend/storage/buffer/freelist.ts';
import type { BulkInsertStateData } from './hio.ts';
import type { IndexFetchTableData, ParallelTableScanDescData, TableScanDescData } from './relscan.ts';
import type { ScanDirection } from './sdir.ts';
import type { ScanKeyData } from './skey.ts';
import type { CommandId, MultiXactId, TransactionId } from '../c.ts';
import type { ValidateIndexState } from '../catalog/index.ts';
import type { VacuumParams } from '../commands/vacuum.ts';
import type { ForkNumber } from '../common/relpath.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../executor/tuptable.ts';
import type { IndexInfo, SampleScanState } from '../nodes/execnodes.ts';
import type { LockTupleMode, LockWaitPolicy } from '../nodes/lockoptions.ts';
import type { NodeTag } from '../nodes/nodes.ts';
import type { Oid } from '../postgres_ext.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { OffsetNumber } from '../storage/off.ts';
import type { RelFileLocator } from '../storage/relfilelocator.ts';
import type { RelationData } from '../utils/rel.ts';
import type { SnapshotData } from '../utils/snapshot.ts';

export const TABLE_DELETE_CHANGING_PARTITION = 1;
export const TABLE_DELETE_NO_LOGICAL = 2;
export const TABLE_UPDATE_NO_LOGICAL = 1;
export const TUPLE_LOCK_FLAG_LOCK_UPDATE_IN_PROGRESS = 1;
export const TUPLE_LOCK_FLAG_FIND_LAST_VERSION = 2;
export const TABLE_INSERT_SKIP_FSM = 2;
export const TABLE_INSERT_FROZEN = 4;
export const TABLE_INSERT_NO_LOGICAL = 8;

/** Bitmask values for the flags argument to the scan_begin callback. */

export type ScanOptions = number;
export const SO_NONE: number = 0;
export const SO_TYPE_SEQSCAN: number = 1;
export const SO_TYPE_BITMAPSCAN: number = 2;
export const SO_TYPE_SAMPLESCAN: number = 4;
export const SO_TYPE_TIDSCAN: number = 8;
export const SO_TYPE_TIDRANGESCAN: number = 16;
export const SO_TYPE_ANALYZE: number = 32;
export const SO_ALLOW_STRAT: number = 64;
export const SO_ALLOW_SYNC: number = 128;
export const SO_ALLOW_PAGEMODE: number = 256;
export const SO_TEMP_SNAPSHOT: number = 512;
export const SO_HINT_REL_READ_ONLY: number = 1024;
export const SO_SCAN_INSTRUMENT: number = 2048;

/**
 * Result codes for table_{update,delete,lock_tuple}, and for visibility
 * routines inside table AMs.
 */

export const TM_Ok: number = 0;
export const TM_Invisible: number = 1;
export const TM_SelfModified: number = 2;
export const TM_Updated: number = 3;
export const TM_Deleted: number = 4;
export const TM_BeingModified: number = 5;
export const TM_WouldBlock: number = 6;

/**
 * Result codes for table_update(..., update_indexes*..).
 * Used to determine which indexes to update.
 */

export const TU_None: number = 0;
export const TU_All: number = 1;
export const TU_Summarizing: number = 2;
export type IndexBuildCallback = (a0: RelationData, a1: ItemPointerData, a2: Arr<Datum>, a3: Arr<boolean>, a4: boolean, a5: any) => void;
export type TM_Result = number;
export type TU_UpdateIndexes = number;

/**
 * When table_tuple_update, table_tuple_delete, or table_tuple_lock fail
 * because the target tuple is already outdated, they fill in this struct to
 * provide information to the caller about what happened. When those functions
 * succeed, the contents of this struct should not be relied upon, except for
 * `traversed`, which may be set in both success and failure cases.
 *
 * ctid is the target's ctid link: it is the same as the target's TID if the
 * target was deleted, or the location of the replacement tuple if the target
 * was updated.
 *
 * xmax is the outdating transaction's XID.  If the caller wants to visit the
 * replacement tuple, it must check that this matches before believing the
 * replacement is really a match.  This is InvalidTransactionId if the target
 * was !LP_NORMAL (expected only for a TID retrieved from syscache).
 *
 * cmax is the outdating command's CID, but only when the failure code is
 * TM_SelfModified (i.e., something in the current transaction outdated the
 * tuple); otherwise cmax is zero.  (We make this restriction because
 * HeapTupleHeaderGetCmax doesn't work for tuples outdated in other
 * transactions.)
 *
 * traversed indicates if an update chain was followed in order to try to lock
 * the target tuple.  (This may be set in both success and failure cases.)
 */
export class TM_FailureData extends Struct {
  ctid: ItemPointerData = ItemPointerData.alloc();
  xmax: TransactionId = 0;
  cmax: CommandId = 0;
  traversed: boolean = false;
  $copy(s: any): void { this.ctid.$set(s.ctid); this.xmax = s.xmax; this.cmax = s.cmax; this.traversed = s.traversed; }
  $clear(): void { memset(this.ctid, 0, ItemPointerData.$size); this.xmax = 0; this.cmax = 0; this.traversed = false; }
  static at(p: TM_FailureData, i: number): TM_FailureData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["ctid", 0, "mem", 0, () => ItemPointerData], ["xmax", 8, "u32", 0], ["cmax", 12, "u32", 0], ["traversed", 16, "bool", 0]];
}

/**
 * State used when calling table_index_delete_tuples().
 *
 * Represents the status of table tuples, referenced by table TID and taken by
 * index AM from index tuples.  State consists of high level parameters of the
 * deletion operation, plus two mutable palloc()'d arrays for information
 * about the status of individual table tuples.  These are conceptually one
 * single array.  Using two arrays keeps the TM_IndexDelete struct small,
 * which makes sorting the first array (the deltids array) fast.
 *
 * Some index AM callers perform simple index tuple deletion (by specifying
 * bottomup = false), and include only known-dead deltids.  These known-dead
 * entries are all marked knowndeletable = true directly (typically these are
 * TIDs from LP_DEAD-marked index tuples), but that isn't strictly required.
 *
 * Callers that specify bottomup = true are "bottom-up index deletion"
 * callers.  The considerations for the tableam are more subtle with these
 * callers because they ask the tableam to perform highly speculative work,
 * and might only expect the tableam to check a small fraction of all entries.
 * Caller is not allowed to specify knowndeletable = true for any entry
 * because everything is highly speculative.  Bottom-up caller provides
 * context and hints to tableam -- see comments below for details on how index
 * AMs and tableams should coordinate during bottom-up index deletion.
 *
 * Simple index deletion callers may ask the tableam to perform speculative
 * work, too.  This is a little like bottom-up deletion, but not too much.
 * The tableam will only perform speculative work when it's practically free
 * to do so in passing for simple deletion caller (while always performing
 * whatever work is needed to enable knowndeletable/LP_DEAD index tuples to
 * be deleted within index AM).  This is the real reason why it's possible for
 * simple index deletion caller to specify knowndeletable = false up front
 * (this means "check if it's possible for me to delete corresponding index
 * tuple when it's cheap to do so in passing").  The index AM should only
 * include "extra" entries for index tuples whose TIDs point to a table block
 * that tableam is expected to have to visit anyway (in the event of a block
 * orientated tableam).  The tableam isn't strictly obligated to check these
 * "extra" TIDs, but a block-based AM should always manage to do so in
 * practice.
 *
 * The final contents of the deltids/status arrays are interesting to callers
 * that ask tableam to perform speculative work (i.e. when _any_ items have
 * knowndeletable set to false up front).  These index AM callers will
 * naturally need to consult final state to determine which index tuples are
 * in fact deletable.
 *
 * The index AM can keep track of which index tuple relates to which deltid by
 * setting idxoffnum (and/or relying on each entry being uniquely identifiable
 * using tid), which is important when the final contents of the array will
 * need to be interpreted -- the array can shrink from initial size after
 * tableam processing and/or have entries in a new order (tableam may sort
 * deltids array for its own reasons).  Bottom-up callers may find that final
 * ndeltids is 0 on return from call to tableam, in which case no index tuple
 * deletions are possible.  Simple deletion callers can rely on any entries
 * they know to be deletable appearing in the final array as deletable.
 */
export class TM_IndexDelete extends Struct {
  /** table TID from index tuple */
  tid: ItemPointerData = ItemPointerData.alloc();
  /** Offset into TM_IndexStatus array */
  id: number = 0;
  $copy(s: any): void { this.tid.$set(s.tid); this.id = s.id; }
  $clear(): void { memset(this.tid, 0, ItemPointerData.$size); this.id = 0; }
  static at(p: TM_IndexDelete, i: number): TM_IndexDelete { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["tid", 0, "mem", 0, () => ItemPointerData], ["id", 6, "i16", 0]];
}

export class TM_IndexStatus extends Struct {
  /** Index am page offset number */
  idxoffnum: OffsetNumber = 0;
  /** Currently known to be deletable? */
  knowndeletable: boolean = false;
  /** Promising (duplicate) index tuple? */
  promising: boolean = false;
  /** Space freed in index if deleted */
  freespace: number = 0;
  $copy(s: any): void { this.idxoffnum = s.idxoffnum; this.knowndeletable = s.knowndeletable; this.promising = s.promising; this.freespace = s.freespace; }
  $clear(): void { this.idxoffnum = 0; this.knowndeletable = false; this.promising = false; this.freespace = 0; }
  static at(p: TM_IndexStatus, i: number): TM_IndexStatus { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 6;
  static $layout: Layout = [["idxoffnum", 0, "u16", 0], ["knowndeletable", 2, "bool", 0], ["promising", 3, "bool", 0], ["freespace", 4, "i16", 0]];
}

/**
 * Index AM/tableam coordination is central to the design of bottom-up index
 * deletion.  The index AM provides hints about where to look to the tableam
 * by marking some entries as "promising".  Index AM does this with duplicate
 * index tuples that are strongly suspected to be old versions left behind by
 * UPDATEs that did not logically modify indexed values.  Index AM may find it
 * helpful to only mark entries as promising when they're thought to have been
 * affected by such an UPDATE in the recent past.
 *
 * Bottom-up index deletion casts a wide net at first, usually by including
 * all TIDs on a target index page.  It is up to the tableam to worry about
 * the cost of checking transaction status information.  The tableam is in
 * control, but needs careful guidance from the index AM.  Index AM requests
 * that bottomupfreespace target be met, while tableam measures progress
 * towards that goal by tallying the per-entry freespace value for known
 * deletable entries. (All !bottomup callers can just set these space related
 * fields to zero.)
 */
export class TM_IndexDeleteOp extends Struct {
  /** Target index relation */
  irel: RelationData = null;
  /** Index block number (for error reports) */
  iblknum: BlockNumber = 0;
  /** Bottom-up (not simple) deletion? */
  bottomup: boolean = false;
  /** Bottom-up space target */
  bottomupfreespace: number = 0;
  /** Current # of deltids/status elements */
  ndeltids: number = 0;
  deltids: TM_IndexDelete = null;
  status: TM_IndexStatus = null;
  $copy(s: any): void { this.irel = s.irel; this.iblknum = s.iblknum; this.bottomup = s.bottomup; this.bottomupfreespace = s.bottomupfreespace; this.ndeltids = s.ndeltids; this.deltids = s.deltids; this.status = s.status; }
  $clear(): void { this.irel = null; this.iblknum = 0; this.bottomup = false; this.bottomupfreespace = 0; this.ndeltids = 0; this.deltids = null; this.status = null; }
  static at(p: TM_IndexDeleteOp, i: number): TM_IndexDeleteOp { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["irel", 0, "ptr", 0], ["iblknum", 8, "u32", 0], ["bottomup", 12, "bool", 0], ["bottomupfreespace", 16, "i32", 0], ["ndeltids", 20, "i32", 0], ["deltids", 24, "ptr", 0], ["status", 32, "ptr", 0]];
}

/**
 * API struct for a table AM.  Note this must be allocated in a
 * server-lifetime manner, typically as a static const struct, which then gets
 * returned by FormData_pg_am.amhandler.
 *
 * In most cases it's not appropriate to call the callbacks directly, use the
 * table_* wrapper functions instead.
 *
 * GetTableAmRoutine() asserts that required callbacks are filled in, remember
 * to update when adding a callback.
 */
export class TableAmRoutine extends Struct {
  type: NodeTag = 0;
  slot_callbacks: (a0: RelationData) => TupleTableSlotOps = null;
  scan_begin: (a0: RelationData, a1: SnapshotData, a2: number, a3: ScanKeyData, a4: ParallelTableScanDescData, a5: number) => TableScanDescData = null;
  scan_end: (a0: TableScanDescData) => void = null;
  scan_rescan: (a0: TableScanDescData, a1: ScanKeyData, a2: boolean, a3: boolean, a4: boolean, a5: boolean) => void = null;
  scan_getnextslot: (a0: TableScanDescData, a1: ScanDirection, a2: TupleTableSlot) => boolean = null;
  scan_set_tidrange: (a0: TableScanDescData, a1: ItemPointerData, a2: ItemPointerData) => void = null;
  scan_getnextslot_tidrange: (a0: TableScanDescData, a1: ScanDirection, a2: TupleTableSlot) => boolean = null;
  parallelscan_estimate: (a0: RelationData) => number = null;
  parallelscan_initialize: (a0: RelationData, a1: ParallelTableScanDescData) => number = null;
  parallelscan_reinitialize: (a0: RelationData, a1: ParallelTableScanDescData) => void = null;
  index_fetch_begin: (a0: RelationData, a1: number) => IndexFetchTableData = null;
  index_fetch_reset: (a0: IndexFetchTableData) => void = null;
  index_fetch_end: (a0: IndexFetchTableData) => void = null;
  index_fetch_tuple: (a0: IndexFetchTableData, a1: ItemPointerData, a2: SnapshotData, a3: TupleTableSlot, a4: Arr<boolean>, a5: Arr<boolean>) => boolean = null;
  tuple_fetch_row_version: (a0: RelationData, a1: ItemPointerData, a2: SnapshotData, a3: TupleTableSlot) => boolean = null;
  tuple_tid_valid: (a0: TableScanDescData, a1: ItemPointerData) => boolean = null;
  tuple_get_latest_tid: (a0: TableScanDescData, a1: ItemPointerData) => void = null;
  tuple_satisfies_snapshot: (a0: RelationData, a1: TupleTableSlot, a2: SnapshotData) => boolean = null;
  index_delete_tuples: (a0: RelationData, a1: TM_IndexDeleteOp) => TransactionId = null;
  tuple_insert: (a0: RelationData, a1: TupleTableSlot, a2: CommandId, a3: number, a4: BulkInsertStateData) => void = null;
  tuple_insert_speculative: (a0: RelationData, a1: TupleTableSlot, a2: CommandId, a3: number, a4: BulkInsertStateData, a5: number) => void = null;
  tuple_complete_speculative: (a0: RelationData, a1: TupleTableSlot, a2: number, a3: boolean) => void = null;
  multi_insert: (a0: RelationData, a1: Arr<TupleTableSlot>, a2: number, a3: CommandId, a4: number, a5: BulkInsertStateData) => void = null;
  tuple_delete: (a0: RelationData, a1: ItemPointerData, a2: CommandId, a3: number, a4: SnapshotData, a5: SnapshotData, a6: boolean, a7: TM_FailureData) => TM_Result = null;
  tuple_update: (a0: RelationData, a1: ItemPointerData, a2: TupleTableSlot, a3: CommandId, a4: number, a5: SnapshotData, a6: SnapshotData, a7: boolean, a8: TM_FailureData, a9: Arr<LockTupleMode>, a10: Arr<TU_UpdateIndexes>) => TM_Result = null;
  tuple_lock: (a0: RelationData, a1: ItemPointerData, a2: SnapshotData, a3: TupleTableSlot, a4: CommandId, a5: LockTupleMode, a6: LockWaitPolicy, a7: number, a8: TM_FailureData) => TM_Result = null;
  finish_bulk_insert: (a0: RelationData, a1: number) => void = null;
  relation_set_new_filelocator: (a0: RelationData, a1: RelFileLocator, a2: number, a3: Arr<TransactionId>, a4: Arr<MultiXactId>) => void = null;
  relation_nontransactional_truncate: (a0: RelationData) => void = null;
  relation_copy_data: (a0: RelationData, a1: RelFileLocator) => void = null;
  relation_copy_for_cluster: (a0: RelationData, a1: RelationData, a2: RelationData, a3: boolean, a4: TransactionId, a5: SnapshotData, a6: Arr<TransactionId>, a7: Arr<MultiXactId>, a8: Arr<number>, a9: Arr<number>, a10: Arr<number>) => void = null;
  relation_vacuum: (a0: RelationData, a1: VacuumParams, a2: BufferAccessStrategyData) => void = null;
  scan_analyze_next_block: (a0: TableScanDescData, a1: ReadStream) => boolean = null;
  scan_analyze_next_tuple: (a0: TableScanDescData, a1: Arr<number>, a2: Arr<number>, a3: TupleTableSlot) => boolean = null;
  index_build_range_scan: (a0: RelationData, a1: RelationData, a2: IndexInfo, a3: boolean, a4: boolean, a5: boolean, a6: BlockNumber, a7: BlockNumber, a8: IndexBuildCallback, a9: any, a10: TableScanDescData) => number = null;
  index_validate_scan: (a0: RelationData, a1: RelationData, a2: IndexInfo, a3: SnapshotData, a4: ValidateIndexState) => void = null;
  relation_size: (a0: RelationData, a1: ForkNumber) => bigint = null;
  relation_needs_toast_table: (a0: RelationData) => boolean = null;
  relation_toast_am: (a0: RelationData) => Oid = null;
  relation_fetch_toast_slice: (a0: RelationData, a1: Oid, a2: number, a3: number, a4: number, a5: Ptr) => void = null;
  relation_estimate_size: (a0: RelationData, a1: Arr<number>, a2: Arr<BlockNumber>, a3: Arr<number>, a4: Arr<number>) => void = null;
  scan_bitmap_next_tuple: (a0: TableScanDescData, a1: TupleTableSlot, a2: Arr<boolean>, a3: Arr<bigint>, a4: Arr<bigint>) => boolean = null;
  scan_sample_next_block: (a0: TableScanDescData, a1: SampleScanState) => boolean = null;
  scan_sample_next_tuple: (a0: TableScanDescData, a1: SampleScanState, a2: TupleTableSlot) => boolean = null;
  $copy(s: any): void { this.type = s.type; this.slot_callbacks = s.slot_callbacks; this.scan_begin = s.scan_begin; this.scan_end = s.scan_end; this.scan_rescan = s.scan_rescan; this.scan_getnextslot = s.scan_getnextslot; this.scan_set_tidrange = s.scan_set_tidrange; this.scan_getnextslot_tidrange = s.scan_getnextslot_tidrange; this.parallelscan_estimate = s.parallelscan_estimate; this.parallelscan_initialize = s.parallelscan_initialize; this.parallelscan_reinitialize = s.parallelscan_reinitialize; this.index_fetch_begin = s.index_fetch_begin; this.index_fetch_reset = s.index_fetch_reset; this.index_fetch_end = s.index_fetch_end; this.index_fetch_tuple = s.index_fetch_tuple; this.tuple_fetch_row_version = s.tuple_fetch_row_version; this.tuple_tid_valid = s.tuple_tid_valid; this.tuple_get_latest_tid = s.tuple_get_latest_tid; this.tuple_satisfies_snapshot = s.tuple_satisfies_snapshot; this.index_delete_tuples = s.index_delete_tuples; this.tuple_insert = s.tuple_insert; this.tuple_insert_speculative = s.tuple_insert_speculative; this.tuple_complete_speculative = s.tuple_complete_speculative; this.multi_insert = s.multi_insert; this.tuple_delete = s.tuple_delete; this.tuple_update = s.tuple_update; this.tuple_lock = s.tuple_lock; this.finish_bulk_insert = s.finish_bulk_insert; this.relation_set_new_filelocator = s.relation_set_new_filelocator; this.relation_nontransactional_truncate = s.relation_nontransactional_truncate; this.relation_copy_data = s.relation_copy_data; this.relation_copy_for_cluster = s.relation_copy_for_cluster; this.relation_vacuum = s.relation_vacuum; this.scan_analyze_next_block = s.scan_analyze_next_block; this.scan_analyze_next_tuple = s.scan_analyze_next_tuple; this.index_build_range_scan = s.index_build_range_scan; this.index_validate_scan = s.index_validate_scan; this.relation_size = s.relation_size; this.relation_needs_toast_table = s.relation_needs_toast_table; this.relation_toast_am = s.relation_toast_am; this.relation_fetch_toast_slice = s.relation_fetch_toast_slice; this.relation_estimate_size = s.relation_estimate_size; this.scan_bitmap_next_tuple = s.scan_bitmap_next_tuple; this.scan_sample_next_block = s.scan_sample_next_block; this.scan_sample_next_tuple = s.scan_sample_next_tuple; }
  $clear(): void { this.type = 0; this.slot_callbacks = null; this.scan_begin = null; this.scan_end = null; this.scan_rescan = null; this.scan_getnextslot = null; this.scan_set_tidrange = null; this.scan_getnextslot_tidrange = null; this.parallelscan_estimate = null; this.parallelscan_initialize = null; this.parallelscan_reinitialize = null; this.index_fetch_begin = null; this.index_fetch_reset = null; this.index_fetch_end = null; this.index_fetch_tuple = null; this.tuple_fetch_row_version = null; this.tuple_tid_valid = null; this.tuple_get_latest_tid = null; this.tuple_satisfies_snapshot = null; this.index_delete_tuples = null; this.tuple_insert = null; this.tuple_insert_speculative = null; this.tuple_complete_speculative = null; this.multi_insert = null; this.tuple_delete = null; this.tuple_update = null; this.tuple_lock = null; this.finish_bulk_insert = null; this.relation_set_new_filelocator = null; this.relation_nontransactional_truncate = null; this.relation_copy_data = null; this.relation_copy_for_cluster = null; this.relation_vacuum = null; this.scan_analyze_next_block = null; this.scan_analyze_next_tuple = null; this.index_build_range_scan = null; this.index_validate_scan = null; this.relation_size = null; this.relation_needs_toast_table = null; this.relation_toast_am = null; this.relation_fetch_toast_slice = null; this.relation_estimate_size = null; this.scan_bitmap_next_tuple = null; this.scan_sample_next_block = null; this.scan_sample_next_tuple = null; }
  static at(p: TableAmRoutine, i: number): TableAmRoutine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 360;
  static $layout: Layout = [["type", 0, "e32", 0], ["slot_callbacks", 8, "ptr", 0], ["scan_begin", 16, "ptr", 0], ["scan_end", 24, "ptr", 0], ["scan_rescan", 32, "ptr", 0], ["scan_getnextslot", 40, "ptr", 0], ["scan_set_tidrange", 48, "ptr", 0], ["scan_getnextslot_tidrange", 56, "ptr", 0], ["parallelscan_estimate", 64, "ptr", 0], ["parallelscan_initialize", 72, "ptr", 0], ["parallelscan_reinitialize", 80, "ptr", 0], ["index_fetch_begin", 88, "ptr", 0], ["index_fetch_reset", 96, "ptr", 0], ["index_fetch_end", 104, "ptr", 0], ["index_fetch_tuple", 112, "ptr", 0], ["tuple_fetch_row_version", 120, "ptr", 0], ["tuple_tid_valid", 128, "ptr", 0], ["tuple_get_latest_tid", 136, "ptr", 0], ["tuple_satisfies_snapshot", 144, "ptr", 0], ["index_delete_tuples", 152, "ptr", 0], ["tuple_insert", 160, "ptr", 0], ["tuple_insert_speculative", 168, "ptr", 0], ["tuple_complete_speculative", 176, "ptr", 0], ["multi_insert", 184, "ptr", 0], ["tuple_delete", 192, "ptr", 0], ["tuple_update", 200, "ptr", 0], ["tuple_lock", 208, "ptr", 0], ["finish_bulk_insert", 216, "ptr", 0], ["relation_set_new_filelocator", 224, "ptr", 0], ["relation_nontransactional_truncate", 232, "ptr", 0], ["relation_copy_data", 240, "ptr", 0], ["relation_copy_for_cluster", 248, "ptr", 0], ["relation_vacuum", 256, "ptr", 0], ["scan_analyze_next_block", 264, "ptr", 0], ["scan_analyze_next_tuple", 272, "ptr", 0], ["index_build_range_scan", 280, "ptr", 0], ["index_validate_scan", 288, "ptr", 0], ["relation_size", 296, "ptr", 0], ["relation_needs_toast_table", 304, "ptr", 0], ["relation_toast_am", 312, "ptr", 0], ["relation_fetch_toast_slice", 320, "ptr", 0], ["relation_estimate_size", 328, "ptr", 0], ["scan_bitmap_next_tuple", 336, "ptr", 0], ["scan_sample_next_block", 344, "ptr", 0], ["scan_sample_next_tuple", 352, "ptr", 0]];
}
