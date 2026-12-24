// verify_heapam.c
//   Functions to check postgresql heap relations for corruption
//
// Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
//   contrib/amcheck/verify_heapam.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { relation_close, relation_open } from '../../backend/access/common/relation.ts';
import { ScanKeyInit } from '../../backend/access/common/scankey.ts';
import { get_toast_snapshot, toast_close_indexes, toast_open_indexes } from '../../backend/access/common/toast_internals.ts';
import { HeapTupleGetUpdateXid } from '../../backend/access/heap/heapam.ts';
import { visibilitymap_get_status } from '../../backend/access/heap/visibilitymap.ts';
import { systable_beginscan_ordered, systable_endscan_ordered, systable_getnext_ordered } from '../../backend/access/index/genam.ts';
import { table_close, table_open } from '../../backend/access/table/table.ts';
import { ReadMultiXactIdRange } from '../../backend/access/transam/multixact.ts';
import { TransactionIdDidCommit } from '../../backend/access/transam/transam.ts';
import { TransamVariables } from '../../backend/access/transam/varsup.ts';
import { TransactionIdIsCurrentTransactionId } from '../../backend/access/transam/xact.ts';
import { RecoveryInProgress } from '../../backend/access/transam/xlog.ts';
import { errdetail_relkind_not_supported } from '../../backend/catalog/pg_class.ts';
import { lappend, list_free_deep } from '../../backend/nodes/list.ts';
import { block_range_read_stream_cb, read_stream_begin_relation, read_stream_end, read_stream_next_buffer } from '../../backend/storage/aio/read_stream.ts';
import { BufferGetBlockNumber, RelationGetNumberOfBlocksInFork, ReleaseBuffer, UnlockReleaseBuffer } from '../../backend/storage/buffer/bufmgr.ts';
import { GetAccessStrategy } from '../../backend/storage/buffer/freelist.ts';
import { TransactionIdIsInProgress } from '../../backend/storage/ipc/procarray.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../backend/storage/lmgr/lwlock.ts';
import { cstring_to_text, text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { errcode, errhint, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../../backend/utils/fmgr/funcapi.ts';
import { pstrdup } from '../../backend/utils/mmgr/mcxt.ts';
import { tuplestore_puttuple } from '../../backend/utils/sort/tuplestore.ts';
import { GetTransactionSnapshot } from '../../backend/utils/time/snapmgr.ts';
import { psprintf } from '../../common/psprintf.ts';
import { TOAST_MAX_CHUNK_SIZE } from '../../include/access/heaptoast.ts';
import { HEAP_HASEXTERNAL, HEAP_HASNULL, HEAP_HOT_UPDATED, HEAP_MOVED_IN, HEAP_MOVED_OFF, HEAP_UPDATED, HEAP_XMAX_COMMITTED, HEAP_XMAX_INVALID, HEAP_XMAX_IS_MULTI, HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import { BITMAPLEN, HEAP_XMAX_IS_LOCKED_ONLY, HeapTupleHeaderGetRawXmax, HeapTupleHeaderGetUpdateXid, HeapTupleHeaderGetXmin, HeapTupleHeaderGetXvac, HeapTupleHeaderIsDatum, HeapTupleHeaderIsHeapOnly, HeapTupleHeaderIsHotUpdated, HeapTupleHeaderXminCommitted, HeapTupleHeaderXminInvalid, fastgetattr } from '../../include/access/htup_details.inline.ts';
import { MultiXactIdPrecedes, MultiXactIdPrecedesOrEquals } from '../../include/access/multixact.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { TOAST_INVALID_COMPRESSION_ID, TOAST_LZ4_COMPRESSION_ID, TOAST_PGLZ_COMPRESSION_ID } from '../../include/access/toast_compression.ts';
import { toast_compress_header } from '../../include/access/toast_internals.ts';
import { BootstrapTransactionId, FirstNormalTransactionId, FrozenTransactionId, FullTransactionId, InvalidTransactionId } from '../../include/access/transam.ts';
import { FullTransactionIdFromEpochAndXid, FullTransactionIdFromU64, TransactionIdPrecedes } from '../../include/access/transam.inline.ts';
import { TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { VISIBILITYMAP_ALL_FROZEN, VISIBILITYMAP_ALL_VISIBLE } from '../../include/access/visibilitymapdefs.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { HEAP_TABLE_AM_OID } from '../../include/catalog/pg_am_d.ts';
import { RELKIND_SEQUENCE, RELPERSISTENCE_UNLOGGED } from '../../include/catalog/pg_class_d.ts';
import { MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../include/storage/block.ts';
import { InvalidBuffer } from '../../include/storage/buf.ts';
import { BAS_BULKREAD, BUFFER_LOCK_SHARE } from '../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../include/storage/bufmgr.inline.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber } from '../../include/storage/bufpage.inline.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../include/storage/itemptr.inline.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { LWLockPadded, LW_SHARED } from '../../include/storage/lwlock.ts';
import { FirstOffsetNumber, InvalidOffsetNumber, MaxOffsetNumber } from '../../include/storage/off.ts';
import { BlockRangeReadStreamPrivate, READ_STREAM_DEFAULT, READ_STREAM_FULL, READ_STREAM_SEQUENTIAL, READ_STREAM_USE_BATCHING } from '../../include/storage/read_stream.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { VARHDRSZ_SHORT, VARTAG_ONDISK, varatt_external } from '../../include/varatt.ts';
import { VARATT_EXTERNAL_GET_EXTSIZE, VARATT_EXTERNAL_IS_COMPRESSED } from '../../include/varatt.inline.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, bare, elemAt, fieldBox, fillAs, memcpy, memset, newArray, numbers, padArray, refAt, setPlain, struct, subArr } from '../../runtime/c.ts';
import { DatumGetBool, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum, VARATT_IS_EXTENDED, VARATT_IS_EXTERNAL, VARATT_IS_SHORT, VARDATA_EXTERNAL, VARSIZE, VARSIZE_ANY, VARSIZE_SHORT, VARTAG_EXTERNAL, att_isnull, fetch_att } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { ReadStream } from '../../backend/storage/aio/read_stream.ts';
import type { BufferAccessStrategyData } from '../../backend/storage/buffer/freelist.ts';
import type { Tuplestorestate } from '../../backend/utils/sort/tuplestore.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { ToastCompressionId } from '../../include/access/toast_compression.ts';
import type { CompactAttribute, TupleDescData } from '../../include/access/tupdesc.ts';
import type { MultiXactId, TransactionId } from '../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { ItemIdData } from '../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { ReadStreamBlockNumberCB } from '../../include/storage/read_stream.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const VARLENA_SIZE_LIMIT = 1073741823;

/**
 * Despite the name, we use this for reporting problems with both XIDs and
 * MXIDs.
 */

export const XID_INVALID: number = 0;
export const XID_IN_FUTURE: number = 1;
export const XID_PRECEDES_CLUSTERMIN: number = 2;
export const XID_PRECEDES_RELMIN: number = 3;
export const XID_BOUNDS_OK: number = 4;
export const XID_COMMITTED: number = 0;
export const XID_IS_CURRENT_XID: number = 1;
export const XID_IN_PROGRESS: number = 2;
export const XID_ABORTED: number = 3;
export const SKIP_PAGES_ALL_FROZEN: number = 0;
export const SKIP_PAGES_ALL_VISIBLE: number = 1;
export const SKIP_PAGES_NONE: number = 2;

export type XidBoundsViolation = number;

export type XidCommitStatus = number;

export type SkipPages = number;

/**
 * Struct holding information about a toasted attribute sufficient to both
 * check the toasted attribute and, if found to be corrupt, to report where it
 * was encountered in the main table.
 */
export class ToastedAttribute extends Struct {
  toast_pointer: varatt_external = varatt_external.alloc();
  /** block in main table */
  blkno: BlockNumber = 0;
  /** offset in main table */
  offnum: OffsetNumber = 0;
  /** attribute in main table */
  attnum: AttrNumber = 0;
  $copy(s: any): void { this.toast_pointer.$set(s.toast_pointer); this.blkno = s.blkno; this.offnum = s.offnum; this.attnum = s.attnum; }
  $clear(): void { memset(this.toast_pointer, 0, varatt_external.$size); this.blkno = 0; this.offnum = 0; this.attnum = 0; }
  static at(p: ToastedAttribute, i: number): ToastedAttribute { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["toast_pointer", 0, "mem", 0, () => varatt_external], ["blkno", 16, "u32", 0], ["offnum", 20, "u16", 0], ["attnum", 22, "i16", 0]];
}

/**
 * Struct holding the running context information during
 * a lifetime of a verify_heapam execution.
 */
export class HeapCheckContext extends Struct {
  /** TransamVariables->nextXid */
  next_fxid: FullTransactionId = FullTransactionId.alloc();
  /** 32-bit version of next_fxid */
  next_xid: TransactionId = 0;
  /** TransamVariables->oldestXid */
  oldest_xid: TransactionId = 0;
  oldest_fxid: FullTransactionId = FullTransactionId.alloc();
  safe_xmin: TransactionId = 0;
  /** MultiXactState->nextMXact */
  next_mxact$v: MultiXactId = 0;
  next_mxact$p: Arr<MultiXactId> = null;
  get next_mxact(): MultiXactId { const p = this.next_mxact$p; return p === null ? this.next_mxact$v : p[0]; }
  set next_mxact(v: MultiXactId) { const p = this.next_mxact$p; if (p === null) this.next_mxact$v = v; else p[0] = v; }
  get next_mxact$(): Arr<MultiXactId> { return (this.next_mxact$p ??= fieldBox(this.next_mxact$v, "u32")); }
  /** MultiXactState->oldestMultiXactId */
  oldest_mxact$v: MultiXactId = 0;
  oldest_mxact$p: Arr<MultiXactId> = null;
  get oldest_mxact(): MultiXactId { const p = this.oldest_mxact$p; return p === null ? this.oldest_mxact$v : p[0]; }
  set oldest_mxact(v: MultiXactId) { const p = this.oldest_mxact$p; if (p === null) this.oldest_mxact$v = v; else p[0] = v; }
  get oldest_mxact$(): Arr<MultiXactId> { return (this.oldest_mxact$p ??= fieldBox(this.oldest_mxact$v, "u32")); }
  cached_xid: TransactionId = 0;
  cached_status: number = 0;
  rel: RelationData = null;
  relfrozenxid: TransactionId = 0;
  relfrozenfxid: FullTransactionId = FullTransactionId.alloc();
  relminmxid: TransactionId = 0;
  toast_rel: RelationData = null;
  toast_indexes$v: Arr<RelationData> = null;
  toast_indexes$p: Arr<Arr<RelationData>> = null;
  get toast_indexes(): Arr<RelationData> { const p = this.toast_indexes$p; return p === null ? this.toast_indexes$v : p[0]; }
  set toast_indexes(v: Arr<RelationData>) { const p = this.toast_indexes$p; if (p === null) this.toast_indexes$v = v; else p[0] = v; }
  get toast_indexes$(): Arr<Arr<RelationData>> { return (this.toast_indexes$p ??= fieldBox(this.toast_indexes$v, "ptr")); }
  valid_toast_index: RelationData = null;
  num_toast_indexes$v: number = 0;
  num_toast_indexes$p: Arr<number> = null;
  get num_toast_indexes(): number { const p = this.num_toast_indexes$p; return p === null ? this.num_toast_indexes$v : p[0]; }
  set num_toast_indexes(v: number) { const p = this.num_toast_indexes$p; if (p === null) this.num_toast_indexes$v = v; else p[0] = v; }
  get num_toast_indexes$(): Arr<number> { return (this.num_toast_indexes$p ??= fieldBox(this.num_toast_indexes$v, "i32")); }
  blkno: BlockNumber = 0;
  bstrategy: BufferAccessStrategyData = null;
  buffer: Buffer = 0;
  page: Ptr = null;
  offnum: OffsetNumber = 0;
  itemid: ItemIdData = null;
  lp_len: number = 0;
  lp_off: number = 0;
  tuphdr: HeapTupleHeaderData = null;
  natts: number = 0;
  /** offset in tuple data */
  offset: number = 0;
  attnum: AttrNumber = 0;
  tuple_could_be_pruned: boolean = false;
  toasted_attributes: List = null;
  is_corrupt: boolean = false;
  tupdesc: TupleDescData = null;
  tupstore: Tuplestorestate = null;
  $copy(s: any): void { this.next_fxid.$set(s.next_fxid); this.next_xid = s.next_xid; this.oldest_xid = s.oldest_xid; this.oldest_fxid.$set(s.oldest_fxid); this.safe_xmin = s.safe_xmin; this.next_mxact = s.next_mxact; this.oldest_mxact = s.oldest_mxact; this.cached_xid = s.cached_xid; this.cached_status = s.cached_status; this.rel = s.rel; this.relfrozenxid = s.relfrozenxid; this.relfrozenfxid.$set(s.relfrozenfxid); this.relminmxid = s.relminmxid; this.toast_rel = s.toast_rel; this.toast_indexes = s.toast_indexes; this.valid_toast_index = s.valid_toast_index; this.num_toast_indexes = s.num_toast_indexes; this.blkno = s.blkno; this.bstrategy = s.bstrategy; this.buffer = s.buffer; this.page = s.page; this.offnum = s.offnum; this.itemid = s.itemid; this.lp_len = s.lp_len; this.lp_off = s.lp_off; this.tuphdr = s.tuphdr; this.natts = s.natts; this.offset = s.offset; this.attnum = s.attnum; this.tuple_could_be_pruned = s.tuple_could_be_pruned; this.toasted_attributes = s.toasted_attributes; this.is_corrupt = s.is_corrupt; this.tupdesc = s.tupdesc; this.tupstore = s.tupstore; }
  $clear(): void { memset(this.next_fxid, 0, FullTransactionId.$size); this.next_xid = 0; this.oldest_xid = 0; memset(this.oldest_fxid, 0, FullTransactionId.$size); this.safe_xmin = 0; this.next_mxact = 0; this.oldest_mxact = 0; this.cached_xid = 0; this.cached_status = 0; this.rel = null; this.relfrozenxid = 0; memset(this.relfrozenfxid, 0, FullTransactionId.$size); this.relminmxid = 0; this.toast_rel = null; this.toast_indexes = null; this.valid_toast_index = null; this.num_toast_indexes = 0; this.blkno = 0; this.bstrategy = null; this.buffer = 0; this.page = null; this.offnum = 0; this.itemid = null; this.lp_len = 0; this.lp_off = 0; this.tuphdr = null; this.natts = 0; this.offset = 0; this.attnum = 0; this.tuple_could_be_pruned = false; this.toasted_attributes = null; this.is_corrupt = false; this.tupdesc = null; this.tupstore = null; }
  static at(p: HeapCheckContext, i: number): HeapCheckContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 216;
  static $layout: Layout = [["next_fxid", 0, "mem", 0, () => FullTransactionId], ["next_xid", 8, "u32", 0], ["oldest_xid", 12, "u32", 0], ["oldest_fxid", 16, "mem", 0, () => FullTransactionId], ["safe_xmin", 24, "u32", 0], ["next_mxact", 28, "u32", 0], ["oldest_mxact", 32, "u32", 0], ["cached_xid", 36, "u32", 0], ["cached_status", 40, "e32", 0], ["rel", 48, "ptr", 0], ["relfrozenxid", 56, "u32", 0], ["relfrozenfxid", 64, "mem", 0, () => FullTransactionId], ["relminmxid", 72, "u32", 0], ["toast_rel", 80, "ptr", 0], ["toast_indexes", 88, "ptr", 0], ["valid_toast_index", 96, "ptr", 0], ["num_toast_indexes", 104, "i32", 0], ["blkno", 108, "u32", 0], ["bstrategy", 112, "ptr", 0], ["buffer", 120, "i32", 0], ["page", 128, "ptr", 0], ["offnum", 136, "u16", 0], ["itemid", 144, "ptr", 0], ["lp_len", 152, "u16", 0], ["lp_off", 154, "u16", 0], ["tuphdr", 160, "ptr", 0], ["natts", 168, "i32", 0], ["offset", 172, "u32", 0], ["attnum", 176, "i16", 0], ["tuple_could_be_pruned", 178, "bool", 0], ["toasted_attributes", 184, "ptr", 0], ["is_corrupt", 192, "bool", 0], ["tupdesc", 200, "ptr", 0], ["tupstore", 208, "ptr", 0]];
}

/**
 * The per-relation data provided to the read stream API for heap amcheck to
 * use in its callback for the SKIP_PAGES_ALL_FROZEN and
 * SKIP_PAGES_ALL_VISIBLE options.
 */
export class HeapCheckReadStreamData extends bare(BlockRangeReadStreamPrivate) {
  skip_option: number = 0;
  rel: RelationData = null;
  vmbuffer: Arr<Buffer> = null;
  constructor() { super(); this.current_blocknum = 0; this.last_exclusive = 0; }
  $copy(s: any): void { super.$copy(s); this.skip_option = s.skip_option; this.rel = s.rel; this.vmbuffer = s.vmbuffer; }
  $clear(): void { super.$clear(); this.skip_option = 0; this.rel = null; this.vmbuffer = null; }
  static at(p: HeapCheckReadStreamData, i: number): HeapCheckReadStreamData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["skip_option", 8, "e32", 0], ["rel", 16, "ptr", 0], ["vmbuffer", 24, "ptr", 0]];
}

/** For error reports. */
const $c = 'verify_heapam.c';

let pg_finfo_verify_heapam$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_verify_heapam(): Pg_finfo_record {
  return pg_finfo_verify_heapam$my_finfo;
}

// The number of columns in tuples returned by verify_heapam

// The largest valid toast va_rawsize

// Despite the name, we use this for reporting problems with both XIDs and
// MXIDs.

// Struct holding information about a toasted attribute sufficient to both
// check the toasted attribute and, if found to be corrupt, to report where it
// was encountered in the main table.

// block in main table

// offset in main table

// attribute in main table

// Struct holding the running context information during
// a lifetime of a verify_heapam execution.

// Cached copies of values from TransamVariables and computed values from
// them.

// TransamVariables->nextXid

// 32-bit version of next_fxid

// TransamVariables->oldestXid

// 64-bit version of oldest_xid, computed
// relative to next_fxid

// this XID and newer ones can't become
// all-visible while we're running

// Cached copy of value from MultiXactState

// MultiXactState->nextMXact

// MultiXactState->oldestMultiXactId

// Cached copies of the most recently checked xid and its status.

// Values concerning the heap relation being checked

// Values for iterating over pages in the relation. `blkno` is the most
// recent block in the buffer yielded by the read stream API.

// Values for iterating over tuples within a page

// Values for iterating over attributes within the tuple

// offset in tuple data

// True if tuple's xmax makes it eligible for pruning

// List of ToastedAttribute structs for toasted attributes which are not
// eligible for pruning and should be checked

// Whether verify_heapam has yet encountered any corrupt tuples

// The descriptor and tuplestore for verify_heapam's result tuples

// The per-relation data provided to the read stream API for heap amcheck to
// use in its callback for the SKIP_PAGES_ALL_FROZEN and
// SKIP_PAGES_ALL_VISIBLE options.

// `range` is used by all SkipPages options. SKIP_PAGES_NONE uses the
// default read stream callback, block_range_read_stream_cb(), which takes
// a BlockRangeReadStreamPrivate as its callback_private_data. `range`
// keeps track of the current block number across
// read_stream_next_buffer() invocations.

// Internal implementation

/**
 * Scan and report corruption in heap pages, optionally reconciling toasted
 * attributes with entries in the associated toast table.  Intended to be
 * called from SQL with the following parameters:
 *
 *   relation:
 *     The Oid of the heap relation to be checked.
 *
 *   on_error_stop:
 *     Whether to stop at the end of the first page for which errors are
 *     detected.  Note that multiple rows may be returned.
 *
 *   check_toast:
 *     Whether to check each toasted attribute against the toast table to
 *     verify that it can be found there.
 *
 *   skip:
 *     What kinds of pages in the heap relation should be skipped.  Valid
 *     options are "all-visible", "all-frozen", and "none".
 *
 * Returns to the SQL caller a set of tuples, each containing the location
 * and a description of a corruption found in the heap.
 *
 * This code goes to some trouble to avoid crashing the server even if the
 * table pages are badly corrupted, but it's probably not perfect. If
 * check_toast is true, we'll use regular index lookups to try to fetch TOAST
 * tuples, which can certainly cause crashes if the right kind of corruption
 * exists in the toast table or index. No matter what parameters you pass,
 * we can't protect against crashes that might occur trying to look up the
 * commit status of transaction IDs (though we avoid trying to do such lookups
 * for transaction IDs that can't legally appear in the table).
 */
export function verify_heapam(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  const vmbuffer = [InvalidBuffer];
  let relid: Oid = 0;
  let on_error_stop: boolean = false;
  let check_toast: boolean = false;
  let skip_option: number = SKIP_PAGES_NONE;
  let first_block: BlockNumber = 0;
  let last_block: BlockNumber = 0;
  let nblocks: BlockNumber = 0;
  let skip: Ptr = null;
  let stream: ReadStream = null;
  let stream_flags: number = 0;
  let stream_cb: ReadStreamBlockNumberCB = null;
  let stream_data: any = null;
  // Check supplied arguments
  if (fcinfo.args[0].isnull) {
    throw ereport(21, $c, 273, 'verify_heapam')(errcode(50856066), errmsg("relation cannot be null"));
  }
  relid = DatumGetObjectId(fcinfo.args[0].value);
  if (fcinfo.args[1].isnull) {
    throw ereport(21, $c, 279, 'verify_heapam')(errcode(50856066), errmsg("on_error_stop cannot be null"));
  }
  on_error_stop = DatumGetBool(fcinfo.args[1].value);
  if (fcinfo.args[2].isnull) {
    throw ereport(21, $c, 285, 'verify_heapam')(errcode(50856066), errmsg("check_toast cannot be null"));
  }
  check_toast = DatumGetBool(fcinfo.args[2].value);
  if (fcinfo.args[3].isnull) {
    throw ereport(21, $c, 291, 'verify_heapam')(errcode(50856066), errmsg("skip cannot be null"));
  }
  skip = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)));
  if (pg_strcasecmp(skip, $("all-visible")) === 0) {
    skip_option = SKIP_PAGES_ALL_VISIBLE;
  } else if (pg_strcasecmp(skip, $("all-frozen")) === 0) {
    skip_option = SKIP_PAGES_ALL_FROZEN;
  } else if (pg_strcasecmp(skip, $("none")) === 0) {
    skip_option = SKIP_PAGES_NONE;
  } else {
    throw ereport(21, $c, 302, 'verify_heapam')(errcode(50856066), errmsg("invalid skip option"), errhint("Valid skip options are \"all-visible\", \"all-frozen\", and \"none\"."));
  }
  const ctx = new HeapCheckContext();
  ctx.cached_xid = InvalidTransactionId;
  ctx.toasted_attributes = null;
  // Any xmin newer than the xmin of our snapshot can't become all-visible
  // while we're running.
  ctx.safe_xmin = GetTransactionSnapshot().xmin;
  // If we report corruption when not examining some individual attribute,
  // we need attnum to be reported as NULL.  Set that up before any
  // corruption reporting might happen.
  ctx.attnum = -1;
  // Construct the tuplestore and tuple descriptor
  InitMaterializedSRF(fcinfo, 0);
  ctx.tupdesc = rsinfo.setDesc;
  ctx.tupstore = rsinfo.setResult;
  // Open relation, check relkind and access method
  ctx.rel = relation_open(relid, AccessShareLock);
  // Check that a relation's relkind and access method are both supported.
  if (!(ctx.rel.rd_rel.relkind === 114 /* 'r' */ || ctx.rel.rd_rel.relkind === 116 /* 't' */ || ctx.rel.rd_rel.relkind === 109 /* 'm' */) && ctx.rel.rd_rel.relkind !== RELKIND_SEQUENCE) {
    throw ereport(21, $c, 337, 'verify_heapam')(errcode(151027844), errmsg("cannot check relation \"%s\"", ctx.rel.rd_rel.relname.data), errdetail_relkind_not_supported(ctx.rel.rd_rel.relkind));
  }
  // Sequences always use heap AM, but they don't show that in the catalogs.
  // Other relkinds might be using a different AM, so check.
  if (ctx.rel.rd_rel.relkind !== RELKIND_SEQUENCE && ctx.rel.rd_rel.relam !== HEAP_TABLE_AM_OID) {
    throw ereport(21, $c, 349, 'verify_heapam')(errcode(1088), errmsg("only heap AM is supported"));
  }
  // Early exit for unlogged relations during recovery.  These will have no
  // relation fork, so there won't be anything to check.  We behave as if
  // the relation is empty.
  if (ctx.rel.rd_rel.relpersistence === RELPERSISTENCE_UNLOGGED && RecoveryInProgress()) {
    ereport(14, $c, 361, 'verify_heapam')?.(errcode(100663618), errmsg("cannot verify unlogged relation \"%s\" during recovery, skipping", ctx.rel.rd_rel.relname.data));
    relation_close(ctx.rel, AccessShareLock);
    fcinfo.isnull = true;
    return 0;
  }
  // Early exit if the relation is empty
  nblocks = RelationGetNumberOfBlocksInFork(ctx.rel, MAIN_FORKNUM);
  if (nblocks === 0) {
    relation_close(ctx.rel, AccessShareLock);
    fcinfo.isnull = true;
    return 0;
  }
  ctx.bstrategy = GetAccessStrategy(BAS_BULKREAD);
  ctx.buffer = InvalidBuffer;
  ctx.page = null;
  // Validate block numbers, or handle nulls.
  if (fcinfo.args[4].isnull) {
    first_block = 0;
  } else {
    const fb: bigint = DatumGetInt64(fcinfo.args[4].value);
    if (fb < 0n || fb >= BigInt(nblocks)) {
      throw ereport(21, $c, 389, 'verify_heapam')(errcode(50856066), errmsg("starting block number must be between 0 and %u", (nblocks - 1) >>> 0));
    }
    first_block = Number(BigInt.asUintN(32, fb));
  }
  if (fcinfo.args[5].isnull) {
    last_block = (nblocks - 1) >>> 0;
  } else {
    const lb: bigint = DatumGetInt64(fcinfo.args[5].value);
    if (lb < 0n || lb >= BigInt(nblocks)) {
      throw ereport(21, $c, 402, 'verify_heapam')(errcode(50856066), errmsg("ending block number must be between 0 and %u", (nblocks - 1) >>> 0));
    }
    last_block = Number(BigInt.asUintN(32, lb));
  }
  // Optionally open the toast relation, if any.
  if (ctx.rel.rd_rel.reltoastrelid !== 0 && check_toast) {
    let offset: number = 0;
    // Main relation has associated toast relation
    ctx.toast_rel = table_open(ctx.rel.rd_rel.reltoastrelid, AccessShareLock);
    offset = toast_open_indexes(ctx.toast_rel, AccessShareLock, ctx.toast_indexes$, ctx.num_toast_indexes$);
    ctx.valid_toast_index = ctx.toast_indexes[offset];
  } else {
    // Main relation has no associated toast relation, or we're
    // intentionally skipping it.
    ctx.toast_rel = null;
    ctx.toast_indexes = null;
    ctx.num_toast_indexes = 0;
  }
  update_cached_xid_range(ctx);
  update_cached_mxid_range(ctx);
  ctx.relfrozenxid = ctx.rel.rd_rel.relfrozenxid;
  setPlain(ctx.relfrozenfxid, FullTransactionIdFromXidAndCtx(ctx.relfrozenxid, ctx), 8);
  ctx.relminmxid = ctx.rel.rd_rel.relminmxid;
  if (ctx.relfrozenxid >= 3) {
    ctx.oldest_xid = ctx.relfrozenxid;
  }
  const stream_skip_data = new HeapCheckReadStreamData();
  // Now that `ctx` is set up, set up the read stream
  stream_skip_data.current_blocknum = first_block;
  stream_skip_data.last_exclusive = (last_block + 1) >>> 0;
  stream_skip_data.skip_option = skip_option;
  stream_skip_data.rel = ctx.rel;
  stream_skip_data.vmbuffer = vmbuffer;
  if (skip_option === SKIP_PAGES_NONE) {
    // It is safe to use batchmode as block_range_read_stream_cb takes no
    // locks.
    stream_cb = block_range_read_stream_cb;
    stream_flags = READ_STREAM_SEQUENTIAL | READ_STREAM_FULL | READ_STREAM_USE_BATCHING;
    stream_data = stream_skip_data;
  } else {
    // It would not be safe to naively use batchmode, as
    // heapcheck_read_stream_next_unskippable takes locks. It shouldn't be
    // too hard to convert though.
    stream_cb = heapcheck_read_stream_next_unskippable;
    stream_flags = READ_STREAM_DEFAULT;
    stream_data = stream_skip_data;
  }
  stream = read_stream_begin_relation(stream_flags, ctx.bstrategy, ctx.rel, MAIN_FORKNUM, stream_cb, stream_data, 0);
  while ((ctx.buffer = read_stream_next_buffer(stream, null)) !== InvalidBuffer) {
    let maxoff: OffsetNumber = 0;
    CHECK_FOR_INTERRUPTS();
    const predecessor = numbers(Uint16Array, 2048);
    fillAs(predecessor, "u16", 0, 2 * MaxOffsetNumber);
    // Lock the next page.
    LockBuffer(ctx.buffer, BUFFER_LOCK_SHARE);
    ctx.blkno = BufferGetBlockNumber(ctx.buffer);
    ctx.page = BufferGetPage(ctx.buffer);
    // Perform tuple checks
    maxoff = PageGetMaxOffsetNumber(ctx.page);
    const xmin_commit_status = numbers(Int32Array, 2048);
    const xmin_commit_status_ok = newArray(2048, false);
    const lp_valid = newArray(2048, false);
    const successor = numbers(Uint16Array, 2048);
    for (ctx.offnum = FirstOffsetNumber; ctx.offnum <= maxoff; ctx.offnum = 1 + ctx.offnum & 0xffff) {
      let nextblkno: BlockNumber = 0;
      let nextoffnum: OffsetNumber = 0;
      successor[ctx.offnum] = InvalidOffsetNumber;
      lp_valid[ctx.offnum] = false;
      xmin_commit_status_ok[ctx.offnum] = false;
      ctx.itemid = PageGetItemId(ctx.page, ctx.offnum);
      // Skip over unused/dead line pointers
      if (!((ctx.itemid.lp_flags | 0) !== 0) || (ctx.itemid.lp_flags | 0) === 3) {
        continue;
      }
      // If this line pointer has been redirected, check that it
      // redirects to a valid offset within the line pointer array
      if ((ctx.itemid.lp_flags | 0) === 2) {
        const rdoffnum: OffsetNumber = ctx.itemid.lp_off & 0xffff;
        let rditem: ItemIdData = null;
        if (rdoffnum < FirstOffsetNumber) {
          report_corruption(ctx, psprintf("line pointer redirection to item at offset %d precedes minimum offset %d", rdoffnum, FirstOffsetNumber));
          continue;
        }
        if (rdoffnum > maxoff) {
          report_corruption(ctx, psprintf("line pointer redirection to item at offset %d exceeds maximum offset %d", rdoffnum, maxoff));
          continue;
        }
        // Since we've checked that this redirect points to a line
        // pointer between FirstOffsetNumber and maxoff, it should now
        // be safe to fetch the referenced line pointer. We expect it
        // to be LP_NORMAL; if not, that's corruption.
        rditem = PageGetItemId(ctx.page, rdoffnum);
        if (!((rditem.lp_flags | 0) !== 0)) {
          report_corruption(ctx, psprintf("redirected line pointer points to an unused item at offset %d", rdoffnum));
          continue;
        } else if ((rditem.lp_flags | 0) === 3) {
          report_corruption(ctx, psprintf("redirected line pointer points to a dead item at offset %d", rdoffnum));
          continue;
        } else if ((rditem.lp_flags | 0) === 2) {
          report_corruption(ctx, psprintf("redirected line pointer points to another redirected line pointer at offset %d", rdoffnum));
          continue;
        }
        // Record the fact that this line pointer has passed basic
        // sanity checking, and also the offset number to which it
        // points.
        lp_valid[ctx.offnum] = true;
        successor[ctx.offnum] = rdoffnum;
        continue;
      }
      // Sanity-check the line pointer's offset and length values
      ctx.lp_len = ctx.itemid.lp_len & 0xffff;
      ctx.lp_off = ctx.itemid.lp_off & 0xffff;
      if (ctx.lp_off !== alignDown(ctx.lp_off + 7, 8)) {
        report_corruption(ctx, psprintf("line pointer to page offset %u is not maximally aligned", ctx.lp_off));
        continue;
      }
      if (ctx.lp_len < 24) {
        report_corruption(ctx, psprintf("line pointer length %u is less than the minimum tuple header size %u", ctx.lp_len, 24));
        continue;
      }
      if (ctx.lp_off + ctx.lp_len > BLCKSZ) {
        report_corruption(ctx, psprintf("line pointer to page offset %u with length %u ends beyond maximum page offset %d", ctx.lp_off, ctx.lp_len, BLCKSZ));
        continue;
      }
      // It should be safe to examine the tuple's header, at least
      lp_valid[ctx.offnum] = true;
      ctx.tuphdr = HeapTupleHeaderData.of(PageGetItem(ctx.page, ctx.itemid));
      ctx.natts = ctx.tuphdr.t_infomask2 & 0x7ff;
      // Ok, ready to check this next tuple
      check_tuple(ctx, subArr(xmin_commit_status_ok, ctx.offnum), subArr(xmin_commit_status, ctx.offnum));
      // If the CTID field of this tuple seems to point to another tuple
      // on the same page, record that tuple as the successor of this
      // one.
      nextblkno = ItemPointerGetBlockNumber(ctx.tuphdr.t_ctid);
      nextoffnum = ItemPointerGetOffsetNumber(ctx.tuphdr.t_ctid);
      if (nextblkno === ctx.blkno && nextoffnum !== ctx.offnum && nextoffnum >= FirstOffsetNumber && nextoffnum <= maxoff) {
        successor[ctx.offnum] = nextoffnum;
      }
    }
    // Update chain validation. Check each line pointer that's got a valid
    // successor against that successor.
    ctx.attnum = -1;
    for (ctx.offnum = FirstOffsetNumber; ctx.offnum <= maxoff; ctx.offnum = 1 + ctx.offnum & 0xffff) {
      let curr_lp: ItemIdData = null;
      let next_lp: ItemIdData = null;
      let curr_htup: HeapTupleHeaderData = null;
      let next_htup: HeapTupleHeaderData = null;
      let curr_xmin: TransactionId = 0;
      let curr_xmax: TransactionId = 0;
      let next_xmin: TransactionId = 0;
      const nextoffnum: OffsetNumber = successor[ctx.offnum];
      // The current line pointer may not have a successor, either
      // because it's not valid or because it didn't point to anything.
      // In either case, we have to give up.
      //
      // If the current line pointer does point to something, it's
      // possible that the target line pointer isn't valid. We have to
      // give up in that case, too.
      if (nextoffnum === InvalidOffsetNumber || !lp_valid[nextoffnum]) {
        continue;
      }
      // We have two valid line pointers that we can examine.
      curr_lp = PageGetItemId(ctx.page, ctx.offnum);
      next_lp = PageGetItemId(ctx.page, nextoffnum);
      // Handle the cases where the current line pointer is a redirect.
      if ((curr_lp.lp_flags | 0) === 2) {
        // We should not have set successor[ctx.offnum] to a value
        // other than InvalidOffsetNumber unless that line pointer is
        // LP_NORMAL.
        // Can only redirect to a HOT tuple.
        next_htup = HeapTupleHeaderData.of(PageGetItem(ctx.page, next_lp));
        if (!HeapTupleHeaderIsHeapOnly(next_htup)) {
          report_corruption(ctx, psprintf("redirected line pointer points to a non-heap-only tuple at offset %d", nextoffnum));
        }
        // HOT chains should not intersect.
        if (predecessor[nextoffnum] !== InvalidOffsetNumber) {
          report_corruption(ctx, psprintf("redirect line pointer points to offset %d, but offset %d also points there", nextoffnum, predecessor[nextoffnum]));
          continue;
        }
        // This redirect and the tuple to which it points seem to be
        // part of an update chain.
        predecessor[nextoffnum] = ctx.offnum;
        continue;
      }
      // If the next line pointer is a redirect, or if it's a tuple but
      // the XMAX of this tuple doesn't match the XMIN of the next
      // tuple, then the two aren't part of the same update chain and
      // there is nothing more to do.
      if ((next_lp.lp_flags | 0) === 2) {
        continue;
      }
      curr_htup = HeapTupleHeaderData.of(PageGetItem(ctx.page, curr_lp));
      curr_xmax = HeapTupleHeaderGetUpdateXid(curr_htup);
      next_htup = HeapTupleHeaderData.of(PageGetItem(ctx.page, next_lp));
      next_xmin = HeapTupleHeaderGetXmin(next_htup);
      if (curr_xmax === 0 || curr_xmax !== next_xmin) {
        continue;
      }
      // HOT chains should not intersect.
      if (predecessor[nextoffnum] !== InvalidOffsetNumber) {
        report_corruption(ctx, psprintf("tuple points to new version at offset %d, but offset %d also points there", nextoffnum, predecessor[nextoffnum]));
        continue;
      }
      // This tuple and the tuple to which it points seem to be part of
      // an update chain.
      predecessor[nextoffnum] = ctx.offnum;
      // If the current tuple is marked as HOT-updated, then the next
      // tuple should be marked as a heap-only tuple. Conversely, if the
      // current tuple isn't marked as HOT-updated, then the next tuple
      // shouldn't be marked as a heap-only tuple.
      //
      // NB: Can't use HeapTupleHeaderIsHotUpdated() as it checks if
      // hint bits indicate xmin/xmax aborted.
      if ((curr_htup.t_infomask2 & HEAP_HOT_UPDATED) === 0 && HeapTupleHeaderIsHeapOnly(next_htup)) {
        report_corruption(ctx, psprintf("non-heap-only update produced a heap-only tuple at offset %d", nextoffnum));
      }
      if ((curr_htup.t_infomask2 & HEAP_HOT_UPDATED) !== 0 && !HeapTupleHeaderIsHeapOnly(next_htup)) {
        report_corruption(ctx, psprintf("heap-only update produced a non-heap only tuple at offset %d", nextoffnum));
      }
      // If the current tuple's xmin is still in progress but the
      // successor tuple's xmin is committed, that's corruption.
      //
      // NB: We recheck the commit status of the current tuple's xmin
      // here, because it might have committed after we checked it and
      // before we checked the commit status of the successor tuple's
      // xmin. This should be safe because the xmin itself can't have
      // changed, only its commit status.
      curr_xmin = HeapTupleHeaderGetXmin(curr_htup);
      if (xmin_commit_status_ok[ctx.offnum] && xmin_commit_status[ctx.offnum] === XID_IN_PROGRESS && xmin_commit_status_ok[nextoffnum] && xmin_commit_status[nextoffnum] === XID_COMMITTED && TransactionIdIsInProgress(curr_xmin)) {
        report_corruption(ctx, psprintf("tuple with in-progress xmin %u was updated to produce a tuple at offset %d with committed xmin %u", curr_xmin, ctx.offnum, next_xmin));
      }
      // If the current tuple's xmin is aborted but the successor
      // tuple's xmin is in-progress or committed, that's corruption.
      if (xmin_commit_status_ok[ctx.offnum] && xmin_commit_status[ctx.offnum] === XID_ABORTED && xmin_commit_status_ok[nextoffnum]) {
        if (xmin_commit_status[nextoffnum] === XID_IN_PROGRESS) {
          report_corruption(ctx, psprintf("tuple with aborted xmin %u was updated to produce a tuple at offset %d with in-progress xmin %u", curr_xmin, ctx.offnum, next_xmin));
        } else if (xmin_commit_status[nextoffnum] === XID_COMMITTED) {
          report_corruption(ctx, psprintf("tuple with aborted xmin %u was updated to produce a tuple at offset %d with committed xmin %u", curr_xmin, ctx.offnum, next_xmin));
        }
      }
    }
    // An update chain can start either with a non-heap-only tuple or with
    // a redirect line pointer, but not with a heap-only tuple.
    //
    // (This check is in a separate loop because we need the predecessor
    // array to be fully populated before we can perform it.)
    for (ctx.offnum = FirstOffsetNumber; ctx.offnum <= maxoff; ctx.offnum = 1 + ctx.offnum & 0xffff) {
      if (xmin_commit_status_ok[ctx.offnum] && (xmin_commit_status[ctx.offnum] === XID_COMMITTED || xmin_commit_status[ctx.offnum] === XID_IN_PROGRESS) && predecessor[ctx.offnum] === InvalidOffsetNumber) {
        let curr_lp: ItemIdData = null;
        curr_lp = PageGetItemId(ctx.page, ctx.offnum);
        if (!((curr_lp.lp_flags | 0) === 2)) {
          let curr_htup: HeapTupleHeaderData = null;
          curr_htup = HeapTupleHeaderData.of(PageGetItem(ctx.page, curr_lp));
          if (HeapTupleHeaderIsHeapOnly(curr_htup)) {
            report_corruption(ctx, psprintf("tuple is root of chain but is marked as heap-only tuple"));
          }
        }
      }
    }
    // clean up
    UnlockReleaseBuffer(ctx.buffer);
    // Check any toast pointers from the page whose lock we just released
    if (ctx.toasted_attributes !== null) {
      let cell: ListCell = null;
      for (let cell__state = { l: ctx.toasted_attributes, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
        check_toasted_attribute(ctx, cell.ptr_value);
      }
      list_free_deep(ctx.toasted_attributes);
      ctx.toasted_attributes = null;
    }
    if (on_error_stop && ctx.is_corrupt) {
      break;
    }
  }
  read_stream_end(stream);
  if (vmbuffer[0] !== InvalidBuffer) {
    ReleaseBuffer(vmbuffer[0]);
  }
  // Close the associated toast table and indexes, if any.
  if (ctx.toast_indexes) {
    toast_close_indexes(ctx.toast_indexes, ctx.num_toast_indexes, AccessShareLock);
  }
  if (ctx.toast_rel) {
    table_close(ctx.toast_rel, AccessShareLock);
  }
  // Close the main relation
  relation_close(ctx.rel, AccessShareLock);
  fcinfo.isnull = true;
  return 0;
}

/**
 * Heap amcheck's read stream callback for getting the next unskippable block.
 * This callback is only used when 'all-visible' or 'all-frozen' is provided
 * as the skip option to verify_heapam(). With the default 'none',
 * block_range_read_stream_cb() is used instead.
 */
export function heapcheck_read_stream_next_unskippable(stream: ReadStream, callback_private_data: any, per_buffer_data: any): BlockNumber {
  const p: HeapCheckReadStreamData = callback_private_data;
  // Loops over [current_blocknum, last_exclusive) blocks
  for (let i: BlockNumber = 0; (i = p.current_blocknum++) < p.last_exclusive; ) {
    const mapbits: number = visibilitymap_get_status(p.rel, i, p.vmbuffer);
    if (p.skip_option === SKIP_PAGES_ALL_FROZEN) {
      if ((mapbits & VISIBILITYMAP_ALL_FROZEN) !== 0) {
        continue;
      }
    }
    if (p.skip_option === SKIP_PAGES_ALL_VISIBLE) {
      if ((mapbits & VISIBILITYMAP_ALL_VISIBLE) !== 0) {
        continue;
      }
    }
    return i;
  }
  return InvalidBlockNumber;
}

/**
 * Shared internal implementation for report_corruption and
 * report_toast_corruption.
 */
export function report_corruption_internal(tupstore: Tuplestorestate, tupdesc: TupleDescData, blkno: BlockNumber, offnum: OffsetNumber, attnum: AttrNumber, msg: Ptr): void {
  let tuple: HeapTupleData = null;
  const values = padArray(newArray<Datum>(4, 0), [0]);
  values[0] = Int64GetDatum(BigInt(blkno));
  values[1] = Int32GetDatum(offnum);
  values[2] = Int32GetDatum(attnum);
  const nulls = padArray(newArray(4, false), [false]);
  nulls[2] = attnum < 0;
  values[3] = cstring_to_text(msg) ?? 0;
  // In principle, there is nothing to prevent a scan over a large, highly
  // corrupted table from using work_mem worth of memory building up the
  // tuplestore.  That's ok, but if we also leak the msg argument memory
  // until the end of the query, we could exceed work_mem by more than a
  // trivial amount.  Therefore, free the msg argument each time we are
  // called rather than waiting for our current memory context to be freed.
  pfree(msg);
  tuple = heap_form_tuple(tupdesc, values, nulls);
  tuplestore_puttuple(tupstore, tuple);
}

/**
 * Record a single corruption found in the main table.  The values in ctx should
 * indicate the location of the corruption, and the msg argument should contain
 * a human-readable description of the corruption.
 *
 * The msg argument is pfree'd by this function.
 */
export function report_corruption(ctx: HeapCheckContext, msg: Ptr): void {
  report_corruption_internal(ctx.tupstore, ctx.tupdesc, ctx.blkno, ctx.offnum, ctx.attnum, msg);
  ctx.is_corrupt = true;
}

/**
 * Record corruption found in the toast table.  The values in ta should
 * indicate the location in the main table where the toast pointer was
 * encountered, and the msg argument should contain a human-readable
 * description of the toast table corruption.
 *
 * As above, the msg argument is pfree'd by this function.
 */
export function report_toast_corruption(ctx: HeapCheckContext, ta: ToastedAttribute, msg: Ptr): void {
  report_corruption_internal(ctx.tupstore, ctx.tupdesc, ta.blkno, ta.offnum, ta.attnum, msg);
  ctx.is_corrupt = true;
}

/**
 * Check for tuple header corruption.
 *
 * Some kinds of corruption make it unsafe to check the tuple attributes, for
 * example when the line pointer refers to a range of bytes outside the page.
 * In such cases, we return false (not checkable) after recording appropriate
 * corruption messages.
 *
 * Some other kinds of tuple header corruption confuse the question of where
 * the tuple attributes begin, or how long the nulls bitmap is, etc., making it
 * unreasonable to attempt to check attributes, even if all candidate answers
 * to those questions would not result in reading past the end of the line
 * pointer or page.  In such cases, like above, we record corruption messages
 * about the header and then return false.
 *
 * Other kinds of tuple header corruption do not bear on the question of
 * whether the tuple attributes can be checked, so we record corruption
 * messages for them but we do not return false merely because we detected
 * them.
 *
 * Returns whether the tuple is sufficiently sensible to undergo visibility and
 * attribute checks.
 */
export function check_tuple_header(ctx: HeapCheckContext): boolean {
  const tuphdr: HeapTupleHeaderData = ctx.tuphdr;
  const infomask: number = tuphdr.t_infomask;
  const curr_xmax: TransactionId = HeapTupleHeaderGetUpdateXid(tuphdr);
  let result: boolean = true;
  let expected_hoff: number = 0;
  if (ctx.tuphdr.t_hoff > ctx.lp_len) {
    report_corruption(ctx, psprintf("data begins at offset %u beyond the tuple length %u", ctx.tuphdr.t_hoff, ctx.lp_len));
    result = false;
  }
  if ((ctx.tuphdr.t_infomask & HEAP_XMAX_COMMITTED) !== 0 && (ctx.tuphdr.t_infomask & HEAP_XMAX_IS_MULTI) !== 0) {
    report_corruption(ctx, pstrdup($("multixact should not be marked committed")));
    // This condition is clearly wrong, but it's not enough to justify
    // skipping further checks, because we don't rely on this to determine
    // whether the tuple is visible or to interpret other relevant header
    // fields.
  }
  if (HeapTupleHeaderIsDatum(ctx.tuphdr)) {
    report_corruption(ctx, pstrdup($("tuple marked as datum tuple in table")));
    // Here again, we can still perform further checks.
  }
  if (curr_xmax === 0 && HeapTupleHeaderIsHotUpdated(tuphdr)) {
    report_corruption(ctx, psprintf("tuple has been HOT updated, but xmax is 0"));
    // As above, even though this shouldn't happen, it's not sufficient
    // justification for skipping further checks, we should still be able
    // to perform sensibly.
  }
  if (HeapTupleHeaderIsHeapOnly(tuphdr) && (tuphdr.t_infomask & HEAP_UPDATED) === 0) {
    report_corruption(ctx, psprintf("tuple is heap only, but not the result of an update"));
    // Here again, we can still perform further checks.
  }
  if (infomask & HEAP_HASNULL) {
    expected_hoff = alignDown(23 /* t_bits */ + BITMAPLEN(ctx.natts) + 7, 8) >>> 0;
  } else {
    expected_hoff = 24;
  }
  if (ctx.tuphdr.t_hoff !== expected_hoff) {
    if ((infomask & HEAP_HASNULL) !== 0 && ctx.natts === 1) {
      report_corruption(ctx, psprintf("tuple data should begin at byte %u, but actually begins at byte %u (1 attribute, has nulls)", expected_hoff, ctx.tuphdr.t_hoff));
    } else if (infomask & HEAP_HASNULL) {
      report_corruption(ctx, psprintf("tuple data should begin at byte %u, but actually begins at byte %u (%u attributes, has nulls)", expected_hoff, ctx.tuphdr.t_hoff, ctx.natts));
    } else if (ctx.natts === 1) {
      report_corruption(ctx, psprintf("tuple data should begin at byte %u, but actually begins at byte %u (1 attribute, no nulls)", expected_hoff, ctx.tuphdr.t_hoff));
    } else {
      report_corruption(ctx, psprintf("tuple data should begin at byte %u, but actually begins at byte %u (%u attributes, no nulls)", expected_hoff, ctx.tuphdr.t_hoff, ctx.natts));
    }
    result = false;
  }
  return result;
}

/**
 * Checks tuple visibility so we know which further checks are safe to
 * perform.
 *
 * If a tuple could have been inserted by a transaction that also added a
 * column to the table, but which ultimately did not commit, or which has not
 * yet committed, then the table's current TupleDesc might differ from the one
 * used to construct this tuple, so we must not check it.
 *
 * As a special case, if our own transaction inserted the tuple, even if we
 * added a column to the table, our TupleDesc should match.  We could check the
 * tuple, but choose not to do so.
 *
 * If a tuple has been updated or deleted, we can still read the old tuple for
 * corruption checking purposes, as long as we are careful about concurrent
 * vacuums.  The main table tuple itself cannot be vacuumed away because we
 * hold a buffer lock on the page, but if the deleting transaction is older
 * than our transaction snapshot's xmin, then vacuum could remove the toast at
 * any time, so we must not try to follow TOAST pointers.
 *
 * If xmin or xmax values are older than can be checked against clog, or appear
 * to be in the future (possibly due to wrap-around), then we cannot make a
 * determination about the visibility of the tuple, so we skip further checks.
 *
 * Returns true if the tuple itself should be checked, false otherwise.  Sets
 * ctx->tuple_could_be_pruned if the tuple -- and thus also any associated
 * TOAST tuples -- are eligible for pruning.
 *
 * Sets *xmin_commit_status_ok to true if the commit status of xmin is known
 * and false otherwise. If it's set to true, then also set *xmin_commit_status
 * to the actual commit status.
 */
export function check_tuple_visibility(ctx: HeapCheckContext, xmin_commit_status_ok: Arr<boolean>, xmin_commit_status: Arr<number>): boolean {
  let xmin: TransactionId = 0;
  let xvac: TransactionId = 0;
  let xmax: TransactionId = 0;
  const xmin_status = [0];
  const xvac_status = [0];
  const xmax_status = [0];
  const tuphdr: HeapTupleHeaderData = ctx.tuphdr;
  ctx.tuple_could_be_pruned = true; // have not yet proven otherwise
  xmin_commit_status_ok[0] = false; // have not yet proven otherwise
  // If xmin is normal, it should be within valid range
  xmin = HeapTupleHeaderGetXmin(tuphdr);
  switch (get_xid_status(xmin, ctx, xmin_status)) {
    case XID_INVALID:
      // Could be the result of a speculative insertion that aborted.
      return false;
    case XID_BOUNDS_OK:
      xmin_commit_status_ok[0] = true;
      xmin_commit_status[0] = xmin_status[0];
      break;
    case XID_IN_FUTURE:
      report_corruption(ctx, psprintf("xmin %u equals or exceeds next valid transaction ID %u:%u", xmin, Number(BigInt.asUintN(32, ctx.next_fxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.next_fxid.value))));
      return false;
    case XID_PRECEDES_CLUSTERMIN:
      report_corruption(ctx, psprintf("xmin %u precedes oldest valid transaction ID %u:%u", xmin, Number(BigInt.asUintN(32, ctx.oldest_fxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.oldest_fxid.value))));
      return false;
    case XID_PRECEDES_RELMIN:
      report_corruption(ctx, psprintf("xmin %u precedes relation freeze threshold %u:%u", xmin, Number(BigInt.asUintN(32, ctx.relfrozenfxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.relfrozenfxid.value))));
      return false;
  }
  // Has inserting transaction committed?
  if (!HeapTupleHeaderXminCommitted(tuphdr)) {
    if (HeapTupleHeaderXminInvalid(tuphdr)) {
      return false; // inserter aborted, don't check
    // Used by pre-9.0 binary upgrades
    } else if (tuphdr.t_infomask & HEAP_MOVED_OFF) {
      xvac = HeapTupleHeaderGetXvac(tuphdr);
      switch (get_xid_status(xvac, ctx, xvac_status)) {
        case XID_INVALID:
          report_corruption(ctx, pstrdup($("old-style VACUUM FULL transaction ID for moved off tuple is invalid")));
          return false;
        case XID_IN_FUTURE:
          report_corruption(ctx, psprintf("old-style VACUUM FULL transaction ID %u for moved off tuple equals or exceeds next valid transaction ID %u:%u", xvac, Number(BigInt.asUintN(32, ctx.next_fxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.next_fxid.value))));
          return false;
        case XID_PRECEDES_RELMIN:
          report_corruption(ctx, psprintf("old-style VACUUM FULL transaction ID %u for moved off tuple precedes relation freeze threshold %u:%u", xvac, Number(BigInt.asUintN(32, ctx.relfrozenfxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.relfrozenfxid.value))));
          return false;
        case XID_PRECEDES_CLUSTERMIN:
          report_corruption(ctx, psprintf("old-style VACUUM FULL transaction ID %u for moved off tuple precedes oldest valid transaction ID %u:%u", xvac, Number(BigInt.asUintN(32, ctx.oldest_fxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.oldest_fxid.value))));
          return false;
        case XID_BOUNDS_OK:
          break;
      }
      switch (xvac_status[0]) {
        case XID_IS_CURRENT_XID:
          report_corruption(ctx, psprintf("old-style VACUUM FULL transaction ID %u for moved off tuple matches our current transaction ID", xvac));
          return false;
        case XID_IN_PROGRESS:
          report_corruption(ctx, psprintf("old-style VACUUM FULL transaction ID %u for moved off tuple appears to be in progress", xvac));
          return false;
        case XID_COMMITTED:
          // The tuple is dead, because the xvac transaction moved
          // it off and committed. It's checkable, but also
          // prunable.
          return true;
        case XID_ABORTED:
          // The original xmin must have committed, because the xvac
          // transaction tried to move it later. Since xvac is
          // aborted, whether it's still alive now depends on the
          // status of xmax.
          break;
      }
    // Used by pre-9.0 binary upgrades
    } else if (tuphdr.t_infomask & HEAP_MOVED_IN) {
      xvac = HeapTupleHeaderGetXvac(tuphdr);
      switch (get_xid_status(xvac, ctx, xvac_status)) {
        case XID_INVALID:
          report_corruption(ctx, pstrdup($("old-style VACUUM FULL transaction ID for moved in tuple is invalid")));
          return false;
        case XID_IN_FUTURE:
          report_corruption(ctx, psprintf("old-style VACUUM FULL transaction ID %u for moved in tuple equals or exceeds next valid transaction ID %u:%u", xvac, Number(BigInt.asUintN(32, ctx.next_fxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.next_fxid.value))));
          return false;
        case XID_PRECEDES_RELMIN:
          report_corruption(ctx, psprintf("old-style VACUUM FULL transaction ID %u for moved in tuple precedes relation freeze threshold %u:%u", xvac, Number(BigInt.asUintN(32, ctx.relfrozenfxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.relfrozenfxid.value))));
          return false;
        case XID_PRECEDES_CLUSTERMIN:
          report_corruption(ctx, psprintf("old-style VACUUM FULL transaction ID %u for moved in tuple precedes oldest valid transaction ID %u:%u", xvac, Number(BigInt.asUintN(32, ctx.oldest_fxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.oldest_fxid.value))));
          return false;
        case XID_BOUNDS_OK:
          break;
      }
      switch (xvac_status[0]) {
        case XID_IS_CURRENT_XID:
          report_corruption(ctx, psprintf("old-style VACUUM FULL transaction ID %u for moved in tuple matches our current transaction ID", xvac));
          return false;
        case XID_IN_PROGRESS:
          report_corruption(ctx, psprintf("old-style VACUUM FULL transaction ID %u for moved in tuple appears to be in progress", xvac));
          return false;
        case XID_COMMITTED:
          // The original xmin must have committed, because the xvac
          // transaction moved it later. Whether it's still alive
          // now depends on the status of xmax.
          break;
        case XID_ABORTED:
          // The tuple is dead, because the xvac transaction moved
          // it off and committed. It's checkable, but also
          // prunable.
          return true;
      }
    } else if (xmin_status[0] !== XID_COMMITTED) {
      // Inserting transaction is not in progress, and not committed, so
      // it might have changed the TupleDesc in ways we don't know
      // about. Thus, don't try to check the tuple structure.
      //
      // If xmin_status happens to be XID_IS_CURRENT_XID, then in theory
      // any such DDL changes ought to be visible to us, so perhaps we
      // could check anyway in that case. But, for now, let's be
      // conservative and treat this like any other uncommitted insert.
      return false;
    }
  }
  // Okay, the inserter committed, so it was good at some point.  Now what
  // about the deleting transaction?
  if (tuphdr.t_infomask & HEAP_XMAX_IS_MULTI) {
    // xmax is a multixact, so sanity-check the MXID. Note that we do this
    // prior to checking for HEAP_XMAX_INVALID or
    // HEAP_XMAX_IS_LOCKED_ONLY. This might therefore complain about
    // things that wouldn't actually be a problem during a normal scan,
    // but eventually we're going to have to freeze, and that process will
    // ignore hint bits.
    //
    // Even if the MXID is out of range, we still know that the original
    // insert committed, so we can check the tuple itself. However, we
    // can't rule out the possibility that this tuple is dead, so don't
    // clear ctx->tuple_could_be_pruned. Possibly we should go ahead and
    // clear that flag anyway if HEAP_XMAX_INVALID is set or if
    // HEAP_XMAX_IS_LOCKED_ONLY is true, but for now we err on the side of
    // avoiding possibly-bogus complaints about missing TOAST entries.
    xmax = HeapTupleHeaderGetRawXmax(tuphdr);
    switch (check_mxid_valid_in_rel(xmax, ctx)) {
      case XID_INVALID:
        report_corruption(ctx, pstrdup($("multitransaction ID is invalid")));
        return true;
      case XID_PRECEDES_RELMIN:
        report_corruption(ctx, psprintf("multitransaction ID %u precedes relation minimum multitransaction ID threshold %u", xmax, ctx.relminmxid));
        return true;
      case XID_PRECEDES_CLUSTERMIN:
        report_corruption(ctx, psprintf("multitransaction ID %u precedes oldest valid multitransaction ID threshold %u", xmax, ctx.oldest_mxact));
        return true;
      case XID_IN_FUTURE:
        report_corruption(ctx, psprintf("multitransaction ID %u equals or exceeds next valid multitransaction ID %u", xmax, ctx.next_mxact));
        return true;
      case XID_BOUNDS_OK:
        break;
    }
  }
  if (tuphdr.t_infomask & HEAP_XMAX_INVALID) {
    // This tuple is live.  A concurrently running transaction could
    // delete it before we get around to checking the toast, but any such
    // running transaction is surely not less than our safe_xmin, so the
    // toast cannot be vacuumed out from under us.
    ctx.tuple_could_be_pruned = false;
    return true;
  }
  if (HEAP_XMAX_IS_LOCKED_ONLY(tuphdr.t_infomask)) {
    // "Deleting" xact really only locked it, so the tuple is live in any
    // case.  As above, a concurrently running transaction could delete
    // it, but it cannot be vacuumed out from under us.
    ctx.tuple_could_be_pruned = false;
    return true;
  }
  if (tuphdr.t_infomask & HEAP_XMAX_IS_MULTI) {
    // We already checked above that this multixact is within limits for
    // this table.  Now check the update xid from this multixact.
    xmax = HeapTupleGetUpdateXid(tuphdr);
    switch (get_xid_status(xmax, ctx, xmax_status)) {
      case XID_INVALID:
        // not LOCKED_ONLY, so it has to have an xmax
        report_corruption(ctx, pstrdup($("update xid is invalid")));
        return true;
      case XID_IN_FUTURE:
        report_corruption(ctx, psprintf("update xid %u equals or exceeds next valid transaction ID %u:%u", xmax, Number(BigInt.asUintN(32, ctx.next_fxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.next_fxid.value))));
        return true;
      case XID_PRECEDES_RELMIN:
        report_corruption(ctx, psprintf("update xid %u precedes relation freeze threshold %u:%u", xmax, Number(BigInt.asUintN(32, ctx.relfrozenfxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.relfrozenfxid.value))));
        return true;
      case XID_PRECEDES_CLUSTERMIN:
        report_corruption(ctx, psprintf("update xid %u precedes oldest valid transaction ID %u:%u", xmax, Number(BigInt.asUintN(32, ctx.oldest_fxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.oldest_fxid.value))));
        return true;
      case XID_BOUNDS_OK:
        break;
    }
    switch (xmax_status[0]) {
      case XID_IS_CURRENT_XID:
      case XID_IN_PROGRESS:
        // The delete is in progress, so it cannot be visible to our
        // snapshot.
        ctx.tuple_could_be_pruned = false;
        break;
      case XID_COMMITTED:
        // The delete committed.  Whether the toast can be vacuumed
        // away depends on how old the deleting transaction is.
        ctx.tuple_could_be_pruned = TransactionIdPrecedes(xmax, ctx.safe_xmin);
        break;
      case XID_ABORTED:
        // The delete aborted or crashed.  The tuple is still live.
        ctx.tuple_could_be_pruned = false;
        break;
    }
    // Tuple itself is checkable even if it's dead.
    return true;
  }
  // xmax is an XID, not a MXID. Sanity check it.
  xmax = HeapTupleHeaderGetRawXmax(tuphdr);
  switch (get_xid_status(xmax, ctx, xmax_status)) {
    case XID_INVALID:
      ctx.tuple_could_be_pruned = false;
      return true;
    case XID_IN_FUTURE:
      report_corruption(ctx, psprintf("xmax %u equals or exceeds next valid transaction ID %u:%u", xmax, Number(BigInt.asUintN(32, ctx.next_fxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.next_fxid.value))));
      return false; // corrupt
    case XID_PRECEDES_RELMIN:
      report_corruption(ctx, psprintf("xmax %u precedes relation freeze threshold %u:%u", xmax, Number(BigInt.asUintN(32, ctx.relfrozenfxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.relfrozenfxid.value))));
      return false; // corrupt
    case XID_PRECEDES_CLUSTERMIN:
      report_corruption(ctx, psprintf("xmax %u precedes oldest valid transaction ID %u:%u", xmax, Number(BigInt.asUintN(32, ctx.oldest_fxid.value >> 32n)), Number(BigInt.asUintN(32, ctx.oldest_fxid.value))));
      return false; // corrupt
    case XID_BOUNDS_OK:
      break;
  }
  // Whether the toast can be vacuumed away depends on how old the deleting
  // transaction is.
  switch (xmax_status[0]) {
    case XID_IS_CURRENT_XID:
    case XID_IN_PROGRESS:
      // The delete is in progress, so it cannot be visible to our
      // snapshot.
      ctx.tuple_could_be_pruned = false;
      break;
    case XID_COMMITTED:
      // The delete committed.  Whether the toast can be vacuumed away
      // depends on how old the deleting transaction is.
      ctx.tuple_could_be_pruned = TransactionIdPrecedes(xmax, ctx.safe_xmin);
      break;
    case XID_ABORTED:
      // The delete aborted or crashed.  The tuple is still live.
      ctx.tuple_could_be_pruned = false;
      break;
  }
  // Tuple itself is checkable even if it's dead.
  return true;
}

/**
 * Check the current toast tuple against the state tracked in ctx, recording
 * any corruption found in ctx->tupstore.
 *
 * This is not equivalent to running verify_heapam on the toast table itself,
 * and is not hardened against corruption of the toast table.  Rather, when
 * validating a toasted attribute in the main table, the sequence of toast
 * tuples that store the toasted value are retrieved and checked in order, with
 * each toast tuple being checked against where we are in the sequence, as well
 * as each toast tuple having its varlena structure sanity checked.
 *
 * On entry, *expected_chunk_seq should be the chunk_seq value that we expect
 * to find in toasttup. On exit, it will be updated to the value the next call
 * to this function should expect to see.
 */
export function check_toast_tuple(toasttup: HeapTupleData, ctx: HeapCheckContext, ta: ToastedAttribute, expected_chunk_seq: Arr<number>, extsize: number): void {
  let chunk_seq: number = 0;
  const last_chunk_seq: number = Math.trunc(((extsize - 1) >>> 0) / TOAST_MAX_CHUNK_SIZE) | 0;
  let chunk: any = null;
  const isnull = [false];
  let chunksize: number = 0;
  let expected_size: number = 0;
  // Sanity-check the sequence number.
  chunk_seq = DatumGetInt32(fastgetattr(toasttup, 2, ctx.toast_rel.rd_att, isnull));
  if (isnull[0]) {
    report_toast_corruption(ctx, ta, psprintf("toast value %u has toast chunk with null sequence number", ta.toast_pointer.va_valueid));
    return;
  }
  if (chunk_seq !== expected_chunk_seq[0]) {
    // Either the TOAST index is corrupt, or we don't have all chunks.
    report_toast_corruption(ctx, ta, psprintf("toast value %u index scan returned chunk %d when expecting chunk %d", ta.toast_pointer.va_valueid, chunk_seq, expected_chunk_seq[0]));
  }
  expected_chunk_seq[0] = chunk_seq + 1;
  // Sanity-check the chunk data.
  chunk = DatumGetPointer(fastgetattr(toasttup, 3, ctx.toast_rel.rd_att, isnull));
  if (isnull[0]) {
    report_toast_corruption(ctx, ta, psprintf("toast value %u chunk %d has null data", ta.toast_pointer.va_valueid, chunk_seq));
    return;
  }
  if (!VARATT_IS_EXTENDED(chunk)) {
    chunksize = VARSIZE(chunk) - VARHDRSZ | 0;
  } else if (VARATT_IS_SHORT(chunk)) {
    // could happen due to heap_form_tuple doing its thing
    chunksize = VARSIZE_SHORT(chunk) - VARHDRSZ_SHORT | 0;
  } else {
    // should never happen
    const header: number = refAt(chunk, 0, "u32")[0];
    report_toast_corruption(ctx, ta, psprintf("toast value %u chunk %d has invalid varlena header %0x", ta.toast_pointer.va_valueid, chunk_seq, header));
    return;
  }
  // Some checks on the data we've found
  if (chunk_seq > last_chunk_seq) {
    report_toast_corruption(ctx, ta, psprintf("toast value %u chunk %d follows last expected chunk %d", ta.toast_pointer.va_valueid, chunk_seq, last_chunk_seq));
    return;
  }
  expected_size = (chunk_seq < last_chunk_seq ? TOAST_MAX_CHUNK_SIZE : extsize - last_chunk_seq * TOAST_MAX_CHUNK_SIZE) | 0;
  if (chunksize !== expected_size) {
    report_toast_corruption(ctx, ta, psprintf("toast value %u chunk %d has size %u, but expected size %u", ta.toast_pointer.va_valueid, chunk_seq, chunksize, expected_size));
  }
}

/**
 * Check the current attribute as tracked in ctx, recording any corruption
 * found in ctx->tupstore.
 *
 * This function follows the logic performed by heap_deform_tuple(), and in the
 * case of a toasted value, optionally stores the toast pointer so later it can
 * be checked following the logic of detoast_external_attr(), checking for any
 * conditions that would result in either of those functions Asserting or
 * crashing the backend.  The checks performed by Asserts present in those two
 * functions are also performed here and in check_toasted_attribute.  In cases
 * where those two functions are a bit cavalier in their assumptions about data
 * being correct, we perform additional checks not present in either of those
 * two functions.  Where some condition is checked in both of those functions,
 * we perform it here twice, as we parallel the logical flow of those two
 * functions.  The presence of duplicate checks seems a reasonable price to pay
 * for keeping this code tightly coupled with the code it protects.
 *
 * Returns true if the tuple attribute is sane enough for processing to
 * continue on to the next attribute, false otherwise.
 */
export function check_tuple_attribute(ctx: HeapCheckContext): boolean {
  let attdatum: Datum = 0;
  let attr: Ptr = null;
  let tp: Ptr = null; // pointer to the tuple data
  let infomask: number = 0;
  let thisatt: CompactAttribute = null;
  infomask = ctx.tuphdr.t_infomask;
  thisatt = TupleDescCompactAttr(ctx.rel.rd_att, ctx.attnum);
  tp = ctx.tuphdr.$add(ctx.tuphdr.t_hoff);
  if ((ctx.tuphdr.t_hoff + ctx.offset) >>> 0 > ctx.lp_len) {
    report_corruption(ctx, psprintf("attribute with length %u starts at offset %u beyond total tuple length %u", thisatt.attlen, (ctx.tuphdr.t_hoff + ctx.offset) >>> 0, ctx.lp_len));
    return false;
  }
  // Skip null values
  if ((infomask & HEAP_HASNULL) !== 0 && att_isnull(ctx.attnum, ctx.tuphdr.t_bits)) {
    return true;
  }
  // Skip non-varlena values, but update offset first
  if (thisatt.attlen !== -1) {
    ctx.offset = alignDown(ctx.offset + (thisatt.attalignby - 1), thisatt.attalignby) >>> 0;
    ctx.offset = (thisatt.attlen > 0 ? (ctx.offset + (thisatt.attlen >>> 0)) >>> 0 : thisatt.attlen === -1 ? ctx.offset + VARSIZE_ANY(tp.$add(ctx.offset)) : ctx.offset + (strlen(tp.$add(ctx.offset)) + 1)) >>> 0;
    if ((ctx.tuphdr.t_hoff + ctx.offset) >>> 0 > ctx.lp_len) {
      report_corruption(ctx, psprintf("attribute with length %u ends at offset %u beyond total tuple length %u", thisatt.attlen, (ctx.tuphdr.t_hoff + ctx.offset) >>> 0, ctx.lp_len));
      return false;
    }
    return true;
  }
  // Ok, we're looking at a varlena attribute.
  ctx.offset = (tp.$add(ctx.offset).$u8(0) !== 0 ? ctx.offset : alignDown(ctx.offset + (thisatt.attalignby - 1), thisatt.attalignby)) >>> 0;
  // Get the (possibly corrupt) varlena datum
  attdatum = fetch_att(tp.$add(ctx.offset), thisatt.attbyval, thisatt.attlen);
  // We have the datum, but we cannot decode it carelessly, as it may still
  // be corrupt.
  // Check that VARTAG_SIZE won't hit an Assert on a corrupt va_tag before
  // risking a call into att_addlength_pointer
  if (VARATT_IS_EXTERNAL(tp.$add(ctx.offset))) {
    const va_tag: number = VARTAG_EXTERNAL(tp.$add(ctx.offset)) & 0xff;
    if (va_tag !== VARTAG_ONDISK) {
      report_corruption(ctx, psprintf("toasted attribute has unexpected TOAST tag %u", va_tag));
      // We can't know where the next attribute begins
      return false;
    }
  }
  // Ok, should be safe now
  ctx.offset = (thisatt.attlen > 0 ? (ctx.offset + (thisatt.attlen >>> 0)) >>> 0 : thisatt.attlen === -1 ? ctx.offset + VARSIZE_ANY(tp.$add(ctx.offset)) : ctx.offset + (strlen(tp.$add(ctx.offset)) + 1)) >>> 0;
  if ((ctx.tuphdr.t_hoff + ctx.offset) >>> 0 > ctx.lp_len) {
    report_corruption(ctx, psprintf("attribute with length %u ends at offset %u beyond total tuple length %u", thisatt.attlen, (ctx.tuphdr.t_hoff + ctx.offset) >>> 0, ctx.lp_len));
    return false;
  }
  // heap_deform_tuple would be done with this attribute at this point,
  // having stored it in values[], and would continue to the next attribute.
  // We go further, because we need to check if the toast datum is corrupt.
  attr = DatumGetPointer(attdatum);
  // Now we follow the logic of detoast_external_attr(), with the same
  // caveats about being paranoid about corruption.
  // Skip values that are not external
  if (!VARATT_IS_EXTERNAL(attr)) {
    return true;
  }
  const toast_pointer = varatt_external.alloc();
  // It is external, and we're looking at a page on disk
  // Must copy attr into toast_pointer for alignment considerations
  {
    const attre: Ptr = attr;
    memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
  }
  // Toasted attributes too large to be untoasted should never be stored
  if (toast_pointer.va_rawsize > VARLENA_SIZE_LIMIT) {
    report_corruption(ctx, psprintf("toast value %u rawsize %d exceeds limit %d", toast_pointer.va_valueid, toast_pointer.va_rawsize, VARLENA_SIZE_LIMIT));
  }
  if (VARATT_EXTERNAL_IS_COMPRESSED(setPlain(varatt_external.alloc(), toast_pointer, 16))) {
    let cmid: ToastCompressionId = 0;
    let valid: boolean = false;
    // Compressed attributes should have a valid compression method
    cmid = toast_compress_header.of(toast_pointer).tcinfo >>> 30;
    switch (cmid) {
      // List of all valid compression method IDs
      case TOAST_PGLZ_COMPRESSION_ID:
      case TOAST_LZ4_COMPRESSION_ID:
        valid = true;
        break;
      // Recognized but invalid compression method ID
      case TOAST_INVALID_COMPRESSION_ID:
        break;
    }
    // Intentionally no default here
    if (!valid) {
      report_corruption(ctx, psprintf("toast value %u has invalid compression method id %d", toast_pointer.va_valueid, cmid));
    }
  }
  // The tuple header better claim to contain toasted values
  if ((infomask & HEAP_HASEXTERNAL) === 0) {
    report_corruption(ctx, psprintf("toast value %u is external but tuple header flag HEAP_HASEXTERNAL not set", toast_pointer.va_valueid));
    return true;
  }
  // The relation better have a toast table
  if (ctx.rel.rd_rel.reltoastrelid === 0) {
    report_corruption(ctx, psprintf("toast value %u is external but relation has no toast relation", toast_pointer.va_valueid));
    return true;
  }
  // If we were told to skip toast checking, then we're done.
  if (ctx.toast_rel === null) {
    return true;
  }
  // If this tuple is eligible to be pruned, we cannot check the toast.
  // Otherwise, we push a copy of the toast tuple so we can check it after
  // releasing the main table buffer lock.
  if (!ctx.tuple_could_be_pruned) {
    let ta: ToastedAttribute = null;
    ta = new ToastedAttribute();
    {
      const attre: Ptr = attr;
      memcpy(ta.toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
    }
    ta.blkno = ctx.blkno;
    ta.offnum = ctx.offnum;
    ta.attnum = ctx.attnum;
    ctx.toasted_attributes = lappend(ctx.toasted_attributes, ta);
  }
  return true;
}

/**
 * For each attribute collected in ctx->toasted_attributes, look up the value
 * in the toast table and perform checks on it.  This function should only be
 * called on toast pointers which cannot be vacuumed away during our
 * processing.
 */
export function check_toasted_attribute(ctx: HeapCheckContext, ta: ToastedAttribute): void {
  let toastscan: SysScanDescData = null;
  let found_toasttup: boolean = false;
  let toasttup: HeapTupleData = null;
  let extsize: number = 0;
  const expected_chunk_seq = [0];
  let last_chunk_seq: number = 0;
  extsize = VARATT_EXTERNAL_GET_EXTSIZE(setPlain(varatt_external.alloc(), ta.toast_pointer, 16)) >>> 0;
  last_chunk_seq = Math.trunc(((extsize - 1) >>> 0) / TOAST_MAX_CHUNK_SIZE) | 0;
  const toastkey = new ScanKeyData();
  // Setup a scan key to find chunks in toast table with matching va_valueid
  ScanKeyInit(toastkey, 1, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(ta.toast_pointer.va_valueid));
  // Check if any chunks for this toasted object exist in the toast table,
  // accessible via the index.
  toastscan = systable_beginscan_ordered(ctx.toast_rel, ctx.valid_toast_index, get_toast_snapshot(), 1, toastkey);
  found_toasttup = false;
  while ((toasttup = systable_getnext_ordered(toastscan, ForwardScanDirection)) !== null) {
    found_toasttup = true;
    check_toast_tuple(toasttup, ctx, ta, expected_chunk_seq, extsize);
  }
  systable_endscan_ordered(toastscan);
  if (!found_toasttup) {
    report_toast_corruption(ctx, ta, psprintf("toast value %u not found in toast table", ta.toast_pointer.va_valueid));
  } else if (expected_chunk_seq[0] <= last_chunk_seq) {
    report_toast_corruption(ctx, ta, psprintf("toast value %u was expected to end at chunk %d, but ended while expecting chunk %d", ta.toast_pointer.va_valueid, last_chunk_seq, expected_chunk_seq[0]));
  }
}

/**
 * Check the current tuple as tracked in ctx, recording any corruption found in
 * ctx->tupstore.
 *
 * We return some information about the status of xmin to aid in validating
 * update chains.
 */
export function check_tuple(ctx: HeapCheckContext, xmin_commit_status_ok: Arr<boolean>, xmin_commit_status: Arr<number>): void {
  // Check various forms of tuple header corruption, and if the header is
  // too corrupt, do not continue with other checks.
  if (!check_tuple_header(ctx)) {
    return;
  }
  // Check tuple visibility.  If the inserting transaction aborted, we
  // cannot assume our relation description matches the tuple structure, and
  // therefore cannot check it.
  if (!check_tuple_visibility(ctx, xmin_commit_status_ok, xmin_commit_status)) {
    return;
  }
  // The tuple is visible, so it must be compatible with the current version
  // of the relation descriptor. It might have fewer columns than are
  // present in the relation descriptor, but it cannot have more.
  if (ctx.rel.rd_att.natts < ctx.natts) {
    report_corruption(ctx, psprintf("number of attributes %u exceeds maximum %u expected for table", ctx.natts, ctx.rel.rd_att.natts));
    return;
  }
  // Check each attribute unless we hit corruption that confuses what to do
  // next, at which point we abort further attribute checks for this tuple.
  // Note that we don't abort for all types of corruption, only for those
  // types where we don't know how to continue.  We also don't abort the
  // checking of toasted attributes collected from the tuple prior to
  // aborting.  Those will still be checked later along with other toasted
  // attributes collected from the page.
  ctx.offset = 0;
  for (ctx.attnum = 0; ctx.attnum < ctx.natts; ctx.attnum++) {
    if (!check_tuple_attribute(ctx)) {
      break;
    }
  }
  // cannot continue
  // revert attnum to -1 until we again examine individual attributes
  ctx.attnum = -1;
}

/**
 * Convert a TransactionId into a FullTransactionId using our cached values of
 * the valid transaction ID range.  It is the caller's responsibility to have
 * already updated the cached values, if necessary.  This is akin to
 * FullTransactionIdFromAllowableAt(), but it tolerates corruption in the form
 * of an xid before epoch 0.
 */
export function FullTransactionIdFromXidAndCtx(xid: TransactionId, ctx: HeapCheckContext): FullTransactionId {
  let nextfxid_i: bigint = 0n;
  let diff: number = 0;
  if (!(xid >= 3)) {
    return FullTransactionIdFromEpochAndXid(0, xid);
  }
  nextfxid_i = ctx.next_fxid.value;
  // compute the 32bit modulo difference
  diff = (ctx.next_xid - xid) >>> 0 | 0;
  let fxid = FullTransactionId.alloc();
  // In cases of corruption we might see a 32bit xid that is before epoch 0.
  // We can't represent that as a 64bit xid, due to 64bit xids being
  // unsigned integers, without the modulo arithmetic of 32bit xid. There's
  // no really nice way to deal with that, but it works ok enough to use
  // FirstNormalFullTransactionId in that case, as a freshly initdb'd
  // cluster already has a newer horizon.
  if (diff > 0 && BigInt.asUintN(64, nextfxid_i - 3n) < BigInt.asUintN(64, BigInt(diff))) {
    setPlain(fxid, FullTransactionIdFromEpochAndXid(0, 3), 8);
  } else {
    setPlain(fxid, FullTransactionIdFromU64(BigInt.asUintN(64, nextfxid_i - BigInt.asUintN(64, BigInt(diff)))), 8);
  }
  return fxid;
}

/** Update our cached range of valid transaction IDs. */
export function update_cached_xid_range(ctx: HeapCheckContext): void {
  // Make cached copies
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_SHARED);
  setPlain(ctx.next_fxid, TransamVariables.nextXid, 8);
  ctx.oldest_xid = TransamVariables.oldestXid;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
  // And compute alternate versions of the same
  ctx.next_xid = Number(BigInt.asUintN(32, ctx.next_fxid.value));
  setPlain(ctx.oldest_fxid, FullTransactionIdFromXidAndCtx(ctx.oldest_xid, ctx), 8);
}

/** Update our cached range of valid multitransaction IDs. */
export function update_cached_mxid_range(ctx: HeapCheckContext): void {
  ReadMultiXactIdRange(ctx.oldest_mxact$, ctx.next_mxact$);
}

/**
 * Return whether the given FullTransactionId is within our cached valid
 * transaction ID range.
 */
export function fxid_in_cached_range(fxid: FullTransactionId, ctx: HeapCheckContext): boolean {
  return ctx.oldest_fxid.value <= fxid.value && fxid.value < ctx.next_fxid.value;
}

/**
 * Checks whether a multitransaction ID is in the cached valid range, returning
 * the nature of the range violation, if any.
 */
export function check_mxid_in_range(mxid: MultiXactId, ctx: HeapCheckContext): number {
  if (mxid === 0) {
    return XID_INVALID;
  }
  if (MultiXactIdPrecedes(mxid, ctx.relminmxid)) {
    return XID_PRECEDES_RELMIN;
  }
  if (MultiXactIdPrecedes(mxid, ctx.oldest_mxact)) {
    return XID_PRECEDES_CLUSTERMIN;
  }
  if (MultiXactIdPrecedesOrEquals(ctx.next_mxact, mxid)) {
    return XID_IN_FUTURE;
  }
  return XID_BOUNDS_OK;
}

/**
 * Checks whether the given mxid is valid to appear in the heap being checked,
 * returning the nature of the range violation, if any.
 *
 * This function attempts to return quickly by caching the known valid mxid
 * range in ctx.  Callers should already have performed the initial setup of
 * the cache prior to the first call to this function.
 */
export function check_mxid_valid_in_rel(mxid: MultiXactId, ctx: HeapCheckContext): number {
  let result: number = 0;
  result = check_mxid_in_range(mxid, ctx);
  if (result === XID_BOUNDS_OK) {
    return XID_BOUNDS_OK;
  }
  // The range may have advanced.  Recheck.
  update_cached_mxid_range(ctx);
  return check_mxid_in_range(mxid, ctx);
}

/**
 * Checks whether the given transaction ID is (or was recently) valid to appear
 * in the heap being checked, or whether it is too old or too new to appear in
 * the relation, returning information about the nature of the bounds violation.
 *
 * We cache the range of valid transaction IDs.  If xid is in that range, we
 * conclude that it is valid, even though concurrent changes to the table might
 * invalidate it under certain corrupt conditions.  (For example, if the table
 * contains corrupt all-frozen bits, a concurrent vacuum might skip the page(s)
 * containing the xid and then truncate clog and advance the relfrozenxid
 * beyond xid.) Reporting the xid as valid under such conditions seems
 * acceptable, since if we had checked it earlier in our scan it would have
 * truly been valid at that time.
 *
 * If the status argument is not NULL, and if and only if the transaction ID
 * appears to be valid in this relation, the status argument will be set with
 * the commit status of the transaction ID.
 */
export function get_xid_status(xid: TransactionId, ctx: HeapCheckContext, status: Arr<number>): number {
  // Quick check for special xids
  if (xid === 0) {
    return XID_INVALID;
  } else if (xid === BootstrapTransactionId || xid === FrozenTransactionId) {
    if (status !== null) {
      status[0] = XID_COMMITTED;
    }
    return XID_BOUNDS_OK;
  }
  let fxid = FullTransactionId.alloc();
  // Check if the xid is within bounds
  setPlain(fxid, FullTransactionIdFromXidAndCtx(xid, ctx), 8);
  if (!fxid_in_cached_range(setPlain(FullTransactionId.alloc(), fxid, 8), ctx)) {
    // We may have been checking against stale values.  Update the cached
    // range to be sure, and since we relied on the cached range when we
    // performed the full xid conversion, reconvert.
    update_cached_xid_range(ctx);
    setPlain(fxid, FullTransactionIdFromXidAndCtx(xid, ctx), 8);
  }
  if (ctx.next_fxid.value <= fxid.value) {
    return XID_IN_FUTURE;
  }
  if (fxid.value < ctx.oldest_fxid.value) {
    return XID_PRECEDES_CLUSTERMIN;
  }
  if (fxid.value < ctx.relfrozenfxid.value) {
    return XID_PRECEDES_RELMIN;
  }
  // Early return if the caller does not request clog checking
  if (status === null) {
    return XID_BOUNDS_OK;
  }
  // Early return if we just checked this xid in a prior call
  if (xid === ctx.cached_xid) {
    status[0] = ctx.cached_status;
    return XID_BOUNDS_OK;
  }
  status[0] = XID_COMMITTED;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 44).lock, LW_SHARED);
  let clog_horizon = FullTransactionId.alloc();
  setPlain(clog_horizon, FullTransactionIdFromXidAndCtx(TransamVariables.oldestClogXid, ctx), 8);
  if (clog_horizon.value <= fxid.value) {
    if (TransactionIdIsCurrentTransactionId(xid)) {
      status[0] = XID_IS_CURRENT_XID;
    } else if (TransactionIdIsInProgress(xid)) {
      status[0] = XID_IN_PROGRESS;
    } else if (TransactionIdDidCommit(xid)) {
      status[0] = XID_COMMITTED;
    } else {
      status[0] = XID_ABORTED;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 44).lock);
  ctx.cached_xid = xid;
  ctx.cached_status = status[0];
  return XID_BOUNDS_OK;
}
