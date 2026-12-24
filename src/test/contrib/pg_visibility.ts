// pg_visibility.c
//   display visibility map information and page-level visibility bits
//
// Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
//   contrib/pg_visibility/pg_visibility.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { relation_close, relation_open } from '../../backend/access/common/relation.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../../backend/access/common/tupdesc.ts';
import { heap_tuple_needs_eventual_freeze } from '../../backend/access/heap/heapam.ts';
import { HeapTupleSatisfiesVacuum } from '../../backend/access/heap/heapam_visibility.ts';
import { visibilitymap_count, visibilitymap_get_status, visibilitymap_prepare_truncate } from '../../backend/access/heap/visibilitymap.ts';
import { TransamVariables } from '../../backend/access/transam/varsup.ts';
import { RecoveryInProgress, XLogFlush, wal_level } from '../../backend/access/transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData } from '../../backend/access/transam/xloginsert.ts';
import { errdetail_relkind_not_supported } from '../../backend/catalog/pg_class.ts';
import { BlessTupleDesc } from '../../backend/executor/execTuples.ts';
import { block_range_read_stream_cb, read_stream_begin_relation, read_stream_end, read_stream_next_buffer } from '../../backend/storage/aio/read_stream.ts';
import { BufferGetBlockNumber, ReadBuffer, RelationGetNumberOfBlocksInFork, ReleaseBuffer, UnlockReleaseBuffer } from '../../backend/storage/buffer/bufmgr.ts';
import { GetAccessStrategy } from '../../backend/storage/buffer/freelist.ts';
import { GetOldestNonRemovableTransactionId, GetRunningTransactionData } from '../../backend/storage/ipc/procarray.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../backend/storage/lmgr/lwlock.ts';
import { MyProc } from '../../backend/storage/lmgr/proc.ts';
import { smgrnblocks, smgrtruncate } from '../../backend/storage/smgr/smgr.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../../backend/utils/fmgr/funcapi.ts';
import { CritSectionCount, set_CritSectionCount } from '../../backend/utils/init/globals.ts';
import { HEAPTUPLE_LIVE } from '../../include/access/heapam.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import { HeapTupleHeaderGetXmin } from '../../include/access/htup_details.inline.ts';
import { RM_SMGR_ID } from '../../include/access/rmgr.ts';
import { InvalidTransactionId } from '../../include/access/transam.ts';
import { TransactionIdPrecedes } from '../../include/access/transam.inline.ts';
import { VISIBILITYMAP_ALL_FROZEN, VISIBILITYMAP_ALL_VISIBLE } from '../../include/access/visibilitymapdefs.ts';
import { WAL_LEVEL_REPLICA } from '../../include/access/xlog.ts';
import { XLR_SPECIAL_REL_UPDATE } from '../../include/access/xlogrecord.ts';
import { BOOLOID, INT8OID } from '../../include/catalog/pg_type_d.ts';
import { SMGR_TRUNCATE_VM, XLOG_SMGR_TRUNCATE, xl_smgr_truncate } from '../../include/catalog/storage_xlog.ts';
import { MAIN_FORKNUM, VISIBILITYMAP_FORKNUM } from '../../include/common/relpath.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { InvalidBlockNumber, MaxBlockNumber } from '../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../include/storage/buf.ts';
import { BAS_BULKREAD, BUFFER_LOCK_SHARE } from '../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../include/storage/bufmgr.inline.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsAllVisible } from '../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerSet } from '../../include/storage/itemptr.inline.ts';
import { AccessExclusiveLock, AccessShareLock } from '../../include/storage/lockdefs.ts';
import { LWLockPadded, LW_SHARED } from '../../include/storage/lwlock.ts';
import { FirstOffsetNumber } from '../../include/storage/off.ts';
import { DELAY_CHKPT_COMPLETE, DELAY_CHKPT_START } from '../../include/storage/proc.ts';
import { BlockRangeReadStreamPrivate, READ_STREAM_FULL, READ_STREAM_USE_BATCHING } from '../../include/storage/read_stream.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { RelationGetSmgr } from '../../include/utils/rel.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocOf, charArray, elemAt, fieldBox, newArray, padArray, reallocOf, setPlain, sizeof, struct } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt64, DatumGetObjectId, Int64GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { ReadStream } from '../../backend/storage/aio/read_stream.ts';
import type { BufferAccessStrategyData } from '../../backend/storage/buffer/freelist.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HTSV_Result } from '../../include/access/heapam.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../include/c.ts';
import type { ForkNumber } from '../../include/common/relpath.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { ItemIdData } from '../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { RunningTransactionsData } from '../../include/storage/standby.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export class vbits extends Struct {
  next: BlockNumber = 0;
  count: BlockNumber = 0;
  bits: Ptr = null;
  $copy(s: any): void { this.next = s.next; this.count = s.count; }
  $clear(): void { this.next = 0; this.count = 0; }
  static at(p: vbits, i: number): vbits { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["next", 0, "u32", 0], ["count", 4, "u32", 0], ["bits", 8, "mem[]", -1]];
}

export class corrupt_items extends Struct {
  next: BlockNumber = 0;
  count: BlockNumber = 0;
  tids: ItemPointerData = null;
  $copy(s: any): void { this.next = s.next; this.count = s.count; this.tids = s.tids; }
  $clear(): void { this.next = 0; this.count = 0; this.tids = null; }
  static at(p: corrupt_items, i: number): corrupt_items { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["next", 0, "u32", 0], ["count", 4, "u32", 0], ["tids", 8, "ptr", 0]];
}

/** for collect_corrupt_items_read_stream_next_block */
export class collect_corrupt_items_read_stream_private extends Struct {
  all_frozen: boolean = false;
  all_visible: boolean = false;
  current_blocknum: BlockNumber = 0;
  last_exclusive: BlockNumber = 0;
  rel: RelationData = null;
  vmbuffer$v: Buffer = 0;
  vmbuffer$p: Arr<Buffer> = null;
  get vmbuffer(): Buffer { const p = this.vmbuffer$p; return p === null ? this.vmbuffer$v : p[0]; }
  set vmbuffer(v: Buffer) { const p = this.vmbuffer$p; if (p === null) this.vmbuffer$v = v; else p[0] = v; }
  get vmbuffer$(): Arr<Buffer> { return (this.vmbuffer$p ??= fieldBox(this.vmbuffer$v, "i32")); }
  $copy(s: any): void { this.all_frozen = s.all_frozen; this.all_visible = s.all_visible; this.current_blocknum = s.current_blocknum; this.last_exclusive = s.last_exclusive; this.rel = s.rel; this.vmbuffer = s.vmbuffer; }
  $clear(): void { this.all_frozen = false; this.all_visible = false; this.current_blocknum = 0; this.last_exclusive = 0; this.rel = null; this.vmbuffer = 0; }
  static at(p: collect_corrupt_items_read_stream_private, i: number): collect_corrupt_items_read_stream_private { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["all_frozen", 0, "bool", 0], ["all_visible", 1, "bool", 0], ["current_blocknum", 4, "u32", 0], ["last_exclusive", 8, "u32", 0], ["rel", 16, "ptr", 0], ["vmbuffer", 24, "i32", 0]];
}

/** For error reports. */
const $c = 'pg_visibility.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("pg_visibility"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/** for collect_corrupt_items_read_stream_next_block */
let pg_finfo_pg_visibility_map$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_visibility_map(): Pg_finfo_record {
  return pg_finfo_pg_visibility_map$my_finfo;
}

let pg_finfo_pg_visibility_map_rel$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_visibility_map_rel(): Pg_finfo_record {
  return pg_finfo_pg_visibility_map_rel$my_finfo;
}

let pg_finfo_pg_visibility$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_visibility(): Pg_finfo_record {
  return pg_finfo_pg_visibility$my_finfo;
}

let pg_finfo_pg_visibility_rel$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_visibility_rel(): Pg_finfo_record {
  return pg_finfo_pg_visibility_rel$my_finfo;
}

let pg_finfo_pg_visibility_map_summary$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_visibility_map_summary(): Pg_finfo_record {
  return pg_finfo_pg_visibility_map_summary$my_finfo;
}

let pg_finfo_pg_check_frozen$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_check_frozen(): Pg_finfo_record {
  return pg_finfo_pg_check_frozen$my_finfo;
}

let pg_finfo_pg_check_visible$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_check_visible(): Pg_finfo_record {
  return pg_finfo_pg_check_visible$my_finfo;
}

let pg_finfo_pg_truncate_visibility_map$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_truncate_visibility_map(): Pg_finfo_record {
  return pg_finfo_pg_truncate_visibility_map$my_finfo;
}

/**
 * Visibility map information for a single block of a relation.
 *
 * Note: the VM code will silently return zeroes for pages past the end
 * of the map, so we allow probes up to MaxBlockNumber regardless of the
 * actual relation size.
 */
export function pg_visibility_map(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const blkno: bigint = DatumGetInt64(fcinfo.args[1].value);
  let mapbits: number = 0;
  let rel: RelationData = null;
  const vmbuffer = [InvalidBuffer];
  let tupdesc: TupleDescData = null;
  rel = relation_open(relid, AccessShareLock);
  // Only some relkinds have a visibility map
  check_relation_relkind(rel);
  if (blkno < 0n || blkno > 4294967294n) {
    throw ereport(21, $c, 101, 'pg_visibility_map')(errcode(50856066), errmsg("invalid block number"));
  }
  tupdesc = pg_visibility_tupdesc(false, false);
  mapbits = visibilitymap_get_status(rel, Number(BigInt.asUintN(32, blkno)), vmbuffer);
  if (vmbuffer[0] !== InvalidBuffer) {
    ReleaseBuffer(vmbuffer[0]);
  }
  const values = newArray<Datum>(2, 0);
  values[0] = BoolGetDatum((mapbits & VISIBILITYMAP_ALL_VISIBLE) !== 0);
  values[1] = BoolGetDatum((mapbits & VISIBILITYMAP_ALL_FROZEN) !== 0);
  relation_close(rel, AccessShareLock);
  const nulls = padArray(newArray(2, false), [false]);
  return HeapTupleGetDatum(heap_form_tuple(tupdesc, values, nulls));
}

/**
 * Visibility map information for a single block of a relation, plus the
 * page-level information for the same block.
 */
export function pg_visibility(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const blkno: bigint = DatumGetInt64(fcinfo.args[1].value);
  let mapbits: number = 0;
  let rel: RelationData = null;
  const vmbuffer = [InvalidBuffer];
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let tupdesc: TupleDescData = null;
  rel = relation_open(relid, AccessShareLock);
  // Only some relkinds have a visibility map
  check_relation_relkind(rel);
  if (blkno < 0n || blkno > 4294967294n) {
    throw ereport(21, $c, 142, 'pg_visibility')(errcode(50856066), errmsg("invalid block number"));
  }
  tupdesc = pg_visibility_tupdesc(false, true);
  mapbits = visibilitymap_get_status(rel, Number(BigInt.asUintN(32, blkno)), vmbuffer);
  if (vmbuffer[0] !== InvalidBuffer) {
    ReleaseBuffer(vmbuffer[0]);
  }
  const values = newArray<Datum>(3, 0);
  values[0] = BoolGetDatum((mapbits & VISIBILITYMAP_ALL_VISIBLE) !== 0);
  values[1] = BoolGetDatum((mapbits & VISIBILITYMAP_ALL_FROZEN) !== 0);
  // Here we have to explicitly check rel size ...
  if (blkno < BigInt(RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM))) {
    buffer = ReadBuffer(rel, Number(BigInt.asUintN(32, blkno)));
    LockBuffer(buffer, BUFFER_LOCK_SHARE);
    page = BufferGetPage(buffer);
    values[2] = BoolGetDatum(PageIsAllVisible(page));
    UnlockReleaseBuffer(buffer);
  } else {
    // As with the vismap, silently return 0 for pages past EOF
    values[2] = BoolGetDatum(false);
  }
  relation_close(rel, AccessShareLock);
  const nulls = padArray(newArray(3, false), [false]);
  return HeapTupleGetDatum(heap_form_tuple(tupdesc, values, nulls));
}

/** Visibility map information for every block in a relation. */
export function pg_visibility_map_rel(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let info: vbits = null;
  if (fcinfo.flinfo.fn_extra === null) {
    const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
    let oldcontext: MemoryContextData = null;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    funcctx.tuple_desc = pg_visibility_tupdesc(true, false);
    // collect_visibility_data will verify the relkind
    funcctx.user_fctx = collect_visibility_data(relid, false);
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  info = funcctx.user_fctx;
  if (info.next < info.count) {
    let tuple: HeapTupleData = null;
    const values = newArray<Datum>(3, 0);
    values[0] = Int64GetDatum(BigInt(info.next));
    values[1] = BoolGetDatum((info.bits.$u8(info.next) & 1) !== 0);
    values[2] = BoolGetDatum((info.bits.$u8(info.next) & 2) !== 0);
    info.next = (info.next + 1) >>> 0;
    const nulls = padArray(newArray(3, false), [false]);
    tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return HeapTupleGetDatum(tuple);
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * Visibility map information for every block in a relation, plus the page
 * level information for each block.
 */
export function pg_visibility_rel(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let info: vbits = null;
  if (fcinfo.flinfo.fn_extra === null) {
    const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
    let oldcontext: MemoryContextData = null;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    funcctx.tuple_desc = pg_visibility_tupdesc(true, true);
    // collect_visibility_data will verify the relkind
    funcctx.user_fctx = collect_visibility_data(relid, true);
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  info = funcctx.user_fctx;
  if (info.next < info.count) {
    let tuple: HeapTupleData = null;
    const values = newArray<Datum>(4, 0);
    values[0] = Int64GetDatum(BigInt(info.next));
    values[1] = BoolGetDatum((info.bits.$u8(info.next) & 1) !== 0);
    values[2] = BoolGetDatum((info.bits.$u8(info.next) & 2) !== 0);
    values[3] = BoolGetDatum((info.bits.$u8(info.next) & 4) !== 0);
    info.next = (info.next + 1) >>> 0;
    const nulls = padArray(newArray(4, false), [false]);
    tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return HeapTupleGetDatum(tuple);
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * Count the number of all-visible and all-frozen pages in the visibility
 * map for a particular relation.
 */
export function pg_visibility_map_summary(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let rel: RelationData = null;
  const all_visible = [0];
  const all_frozen = [0];
  const tupdesc = [null] as Arr<TupleDescData>;
  rel = relation_open(relid, AccessShareLock);
  // Only some relkinds have a visibility map
  check_relation_relkind(rel);
  visibilitymap_count(rel, all_visible, all_frozen);
  relation_close(rel, AccessShareLock);
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 289, 'pg_visibility_map_summary')("return type must be a row type");
  }
  const values = newArray<Datum>(2, 0);
  values[0] = Int64GetDatum(BigInt(all_visible[0]));
  values[1] = Int64GetDatum(BigInt(all_frozen[0]));
  const nulls = padArray(newArray(2, false), [false]);
  return HeapTupleGetDatum(heap_form_tuple(tupdesc[0], values, nulls));
}

/**
 * Return the TIDs of non-frozen tuples present in pages marked all-frozen
 * in the visibility map.  We hope no one will ever find any, but there could
 * be bugs, database corruption, etc.
 */
export function pg_check_frozen(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let items: corrupt_items = null;
  if (fcinfo.flinfo.fn_extra === null) {
    const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
    let oldcontext: MemoryContextData = null;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // collect_corrupt_items will verify the relkind
    funcctx.user_fctx = collect_corrupt_items(relid, false, true);
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  items = funcctx.user_fctx;
  if (items.next < items.count) {
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return ItemPointerData.at(items.tids, items.next++) ?? 0;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * Return the TIDs of not-all-visible tuples in pages marked all-visible
 * in the visibility map.  We hope no one will ever find any, but there could
 * be bugs, database corruption, etc.
 */
export function pg_check_visible(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let items: corrupt_items = null;
  if (fcinfo.flinfo.fn_extra === null) {
    const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
    let oldcontext: MemoryContextData = null;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // collect_corrupt_items will verify the relkind
    funcctx.user_fctx = collect_corrupt_items(relid, true, false);
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  items = funcctx.user_fctx;
  if (items.next < items.count) {
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return ItemPointerData.at(items.tids, items.next++) ?? 0;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * Remove the visibility map fork for a relation.  If there turn out to be
 * any bugs in the visibility map code that require rebuilding the VM, this
 * provides users with a way to do it that is cleaner than shutting down the
 * server and removing files by hand.
 *
 * This is a cut-down version of RelationTruncate.
 */
export function pg_truncate_visibility_map(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let rel: RelationData = null;
  const fork = [0];
  const block = [0];
  const old_block = [0];
  rel = relation_open(relid, AccessExclusiveLock);
  // Only some relkinds have a visibility map
  check_relation_relkind(rel);
  // Forcibly reset cached file size
  RelationGetSmgr(rel).smgr_cached_nblocks[VISIBILITYMAP_FORKNUM] = InvalidBlockNumber;
  // Compute new and old size before entering critical section.
  fork[0] = VISIBILITYMAP_FORKNUM;
  block[0] = visibilitymap_prepare_truncate(rel, 0);
  old_block[0] = BlockNumberIsValid(block[0]) ? smgrnblocks(RelationGetSmgr(rel), fork[0]) : 0;
  // WAL-logging, buffer dropping, file truncation must be atomic and all on
  // one side of a checkpoint.  See RelationTruncate() for discussion.
  MyProc.delayChkptFlags |= DELAY_CHKPT_START | DELAY_CHKPT_COMPLETE;
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
    let lsn: XLogRecPtr = 0;
    const xlrec = xl_smgr_truncate.alloc();
    xlrec.blkno = 0;
    setPlain(xlrec.rlocator, rel.rd_locator, 12);
    xlrec.flags = SMGR_TRUNCATE_VM;
    XLogBeginInsert();
    XLogRegisterData(xlrec, xl_smgr_truncate.$size);
    lsn = XLogInsert(RM_SMGR_ID, XLOG_SMGR_TRUNCATE | XLR_SPECIAL_REL_UPDATE);
    XLogFlush(lsn);
  }
  if (BlockNumberIsValid(block[0])) {
    smgrtruncate(RelationGetSmgr(rel), fork, 1, old_block, block);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  MyProc.delayChkptFlags &= -4;
  // Release the lock right away, not at commit time.
  //
  // It would be a problem to release the lock prior to commit if this
  // truncate operation sends any transactional invalidation messages. Other
  // backends would potentially be able to lock the relation without
  // processing them in the window of time between when we release the lock
  // here and when we sent the messages at our eventual commit.  However,
  // we're currently only sending a non-transactional smgr invalidation,
  // which will have been posted to shared memory immediately from within
  // smgr_truncate.  Therefore, there should be no race here.
  //
  // The reason why it's desirable to release the lock early here is because
  // of the possibility that someone will need to use this to blow away many
  // visibility map forks at once.  If we can't release the lock until
  // commit time, the transaction doing this will accumulate
  // AccessExclusiveLocks on all of those relations at the same time, which
  // is undesirable. However, if this turns out to be unsafe we may have no
  // choice...
  relation_close(rel, AccessExclusiveLock);
  // Nothing to return.
  return 0;
}

/**
 * Helper function to construct whichever TupleDesc we need for a particular
 * call.
 */
export function pg_visibility_tupdesc(include_blkno: boolean, include_pd: boolean): TupleDescData {
  let tupdesc: TupleDescData = null;
  let maxattr: AttrNumber = 2;
  let a: AttrNumber = 0;
  if (include_blkno) {
    ++maxattr;
  }
  if (include_pd) {
    ++maxattr;
  }
  tupdesc = CreateTemplateTupleDesc(maxattr);
  if (include_blkno) {
    TupleDescInitEntry(tupdesc, ++a, $("blkno"), INT8OID, -1, 0);
  }
  TupleDescInitEntry(tupdesc, ++a, $("all_visible"), BOOLOID, -1, 0);
  TupleDescInitEntry(tupdesc, ++a, $("all_frozen"), BOOLOID, -1, 0);
  if (include_pd) {
    TupleDescInitEntry(tupdesc, ++a, $("pd_all_visible"), BOOLOID, -1, 0);
  }
  TupleDescFinalize(tupdesc);
  return BlessTupleDesc(tupdesc);
}

/**
 * Collect visibility data about a relation.
 *
 * Checks relkind of relid and will throw an error if the relation does not
 * have a VM.
 */
export function collect_visibility_data(relid: Oid, include_pd: boolean): vbits {
  let rel: RelationData = null;
  let nblocks: BlockNumber = 0;
  let info: vbits = null;
  let blkno: BlockNumber = 0;
  const vmbuffer = [InvalidBuffer];
  const bstrategy: BufferAccessStrategyData = GetAccessStrategy(BAS_BULKREAD);
  let stream: ReadStream = null;
  rel = relation_open(relid, AccessShareLock);
  // Only some relkinds have a visibility map
  check_relation_relkind(rel);
  nblocks = RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM);
  info = allocOf(vbits, 8 /* bits */ + nblocks);
  info.next = 0;
  info.count = nblocks;
  // Create a stream if reading main fork.
  if (include_pd) {
    const p = new BlockRangeReadStreamPrivate();
    p.current_blocknum = 0;
    p.last_exclusive = nblocks;
    // It is safe to use batchmode as block_range_read_stream_cb takes no
    // locks.
    stream = read_stream_begin_relation(READ_STREAM_FULL | READ_STREAM_USE_BATCHING, bstrategy, rel, MAIN_FORKNUM, block_range_read_stream_cb, p, 0);
  }
  for (blkno = 0; blkno < nblocks; ++blkno) {
    let mapbits: number = 0;
    // Make sure we are interruptible.
    CHECK_FOR_INTERRUPTS();
    // Get map info.
    mapbits = visibilitymap_get_status(rel, blkno, vmbuffer);
    if ((mapbits & VISIBILITYMAP_ALL_VISIBLE) !== 0) {
      info.bits.$put(blkno, (info.bits.$u8(blkno) | 1) & 0xff);
    }
    if ((mapbits & VISIBILITYMAP_ALL_FROZEN) !== 0) {
      info.bits.$put(blkno, (info.bits.$u8(blkno) | 2) & 0xff);
    }
    // Page-level data requires reading every block, so only get it if the
    // caller needs it.  Use a buffer access strategy, too, to prevent
    // cache-trashing.
    if (include_pd) {
      let buffer: Buffer = 0;
      let page: Ptr = null;
      buffer = read_stream_next_buffer(stream, null);
      LockBuffer(buffer, BUFFER_LOCK_SHARE);
      page = BufferGetPage(buffer);
      if (PageIsAllVisible(page)) {
        info.bits.$put(blkno, (info.bits.$u8(blkno) | 4) & 0xff);
      }
      UnlockReleaseBuffer(buffer);
    }
  }
  if (include_pd) {
    read_stream_end(stream);
  }
  // Clean up.
  if (vmbuffer[0] !== InvalidBuffer) {
    ReleaseBuffer(vmbuffer[0]);
  }
  relation_close(rel, AccessShareLock);
  return info;
}

/**
 * The "strict" version of GetOldestNonRemovableTransactionId().  The
 * pg_visibility check can tolerate false positives (don't report some of the
 * errors), but can't tolerate false negatives (report false errors). Normally,
 * horizons move forwards, but there are cases when it could move backward
 * (see comment for ComputeXidHorizons()).
 *
 * This is why we have to implement our own function for xid horizon, which
 * would be guaranteed to be newer or equal to any xid horizon computed before.
 * We have to do the following to achieve this.
 *
 * 1. Ignore processes xmin's, because they consider connection to other
 *    databases that were ignored before.
 * 2. Ignore KnownAssignedXids, as they are not database-aware. Although we
 *    now perform minimal checking on a standby by always using nextXid, this
 *    approach is better than nothing and will at least catch extremely broken
 *    cases where a xid is in the future.
 * 3. Ignore walsender xmin, because it could go backward if some replication
 *    connections don't use replication slots.
 *
 * While it might seem like we could use KnownAssignedXids for shared
 * catalogs, since shared catalogs rely on a global horizon rather than a
 * database-specific one - there are potential edge cases.  For example, a
 * transaction may crash on the primary without writing a commit/abort record.
 * This would lead to a situation where it appears to still be running on the
 * standby, even though it has already ended on the primary.  For this reason,
 * it's safer to ignore KnownAssignedXids, even for shared catalogs.
 *
 * As a result, we're using only currently running xids to compute the horizon.
 * Surely these would significantly sacrifice accuracy.  But we have to do so
 * to avoid reporting false errors.
 */
export function GetStrictOldestNonRemovableTransactionId(rel: RelationData): TransactionId {
  let runningTransactions: RunningTransactionsData = null;
  if (RecoveryInProgress()) {
    let result: TransactionId = 0;
    // As we ignore KnownAssignedXids on standby, just pick nextXid
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_SHARED);
    result = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */)));
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
    return result;
  } else if (rel === null || rel.rd_rel.relisshared) {
    // Shared relation: take into account all running xids
    runningTransactions = GetRunningTransactionData();
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
    return runningTransactions.oldestRunningXid;
  } else if (!(rel.rd_islocaltemp || rel.rd_createSubid !== 0)) {
    // Normal relation: take into account xids running within the current
    // database
    runningTransactions = GetRunningTransactionData();
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
    return runningTransactions.oldestDatabaseRunningXid;
  } else {
    // For temporary relations, ComputeXidHorizons() uses only
    // TransamVariables->latestCompletedXid and MyProc->xid.  These two
    // shouldn't go backwards.  So we're fine with this horizon.
    return GetOldestNonRemovableTransactionId(rel);
  }
}

/**
 * Callback function to get next block for read stream object used in
 * collect_corrupt_items() function.
 */
export function collect_corrupt_items_read_stream_next_block(stream: ReadStream, callback_private_data: any, per_buffer_data: any): BlockNumber {
  const p: collect_corrupt_items_read_stream_private = callback_private_data;
  for (; p.current_blocknum < p.last_exclusive; p.current_blocknum++) {
    let check_frozen: boolean = false;
    let check_visible: boolean = false;
    // Make sure we are interruptible.
    CHECK_FOR_INTERRUPTS();
    if (p.all_frozen && (visibilitymap_get_status(p.rel, p.current_blocknum, p.vmbuffer$) & 0x2) !== 0) {
      check_frozen = true;
    }
    if (p.all_visible && (visibilitymap_get_status(p.rel, p.current_blocknum, p.vmbuffer$) & 0x1) !== 0) {
      check_visible = true;
    }
    if (!check_visible && !check_frozen) {
      continue;
    }
    return p.current_blocknum++;
  }
  return InvalidBlockNumber;
}

/**
 * Returns a list of items whose visibility map information does not match
 * the status of the tuples on the page.
 *
 * If all_visible is passed as true, this will include all items which are
 * on pages marked as all-visible in the visibility map but which do not
 * seem to in fact be all-visible.
 *
 * If all_frozen is passed as true, this will include all items which are
 * on pages marked as all-frozen but which do not seem to in fact be frozen.
 *
 * Checks relkind of relid and will throw an error if the relation does not
 * have a VM.
 */
export function collect_corrupt_items(relid: Oid, all_visible: boolean, all_frozen: boolean): corrupt_items {
  let rel: RelationData = null;
  let items: corrupt_items = null;
  const vmbuffer = [InvalidBuffer];
  const bstrategy: BufferAccessStrategyData = GetAccessStrategy(BAS_BULKREAD);
  let OldestXmin: TransactionId = InvalidTransactionId;
  let stream: ReadStream = null;
  let buffer: Buffer = 0;
  rel = relation_open(relid, AccessShareLock);
  // Only some relkinds have a visibility map
  check_relation_relkind(rel);
  if (all_visible) {
    OldestXmin = GetStrictOldestNonRemovableTransactionId(rel);
  }
  // Guess an initial array size. We don't expect many corrupted tuples, so
  // start with a small array.  This function uses the "next" field to track
  // the next offset where we can store an item (which is the same thing as
  // the number of items found so far) and the "count" field to track the
  // number of entries allocated.  We'll repurpose these fields before
  // returning.
  items = new corrupt_items();
  items.next = 0;
  items.count = 64;
  items.tids = ItemPointerData.palloc(items.count * sizeof(ItemPointerData));
  const p = new collect_corrupt_items_read_stream_private();
  p.current_blocknum = 0;
  p.last_exclusive = RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM);
  p.rel = rel;
  p.vmbuffer = InvalidBuffer;
  p.all_frozen = all_frozen;
  p.all_visible = all_visible;
  stream = read_stream_begin_relation(READ_STREAM_FULL, bstrategy, rel, MAIN_FORKNUM, collect_corrupt_items_read_stream_next_block, p, 0);
  // Loop over every block in the relation.
  while ((buffer = read_stream_next_buffer(stream, null)) !== InvalidBuffer) {
    let check_frozen: boolean = all_frozen;
    let check_visible: boolean = all_visible;
    let page: Ptr = null;
    let offnum: OffsetNumber = 0;
    let maxoff: OffsetNumber = 0;
    let blkno: BlockNumber = 0;
    // Make sure we are interruptible.
    CHECK_FOR_INTERRUPTS();
    LockBuffer(buffer, BUFFER_LOCK_SHARE);
    page = BufferGetPage(buffer);
    maxoff = PageGetMaxOffsetNumber(page);
    blkno = BufferGetBlockNumber(buffer);
    // The visibility map bits might have changed while we were acquiring
    // the page lock.  Recheck to avoid returning spurious results.
    if (check_frozen && !((visibilitymap_get_status(rel, blkno, vmbuffer) & 0x2) !== 0)) {
      check_frozen = false;
    }
    if (check_visible && !((visibilitymap_get_status(rel, blkno, vmbuffer) & 0x1) !== 0)) {
      check_visible = false;
    }
    if (!check_visible && !check_frozen) {
      UnlockReleaseBuffer(buffer);
      continue;
    }
    // Iterate over each tuple on the page.
    for (offnum = FirstOffsetNumber; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
      let itemid: ItemIdData = null;
      itemid = PageGetItemId(page, offnum);
      // Unused or redirect line pointers are of no interest.
      if (!((itemid.lp_flags | 0) !== 0) || (itemid.lp_flags | 0) === 2) {
        continue;
      }
      const tuple = new HeapTupleData();
      // Dead line pointers are neither all-visible nor frozen.
      if ((itemid.lp_flags | 0) === 3) {
        ItemPointerSet(tuple.t_self, blkno, offnum);
        record_corrupt_item(items, tuple.t_self);
        continue;
      }
      // Initialize a HeapTupleData structure for checks below.
      ItemPointerSet(tuple.t_self, blkno, offnum);
      tuple.t_data = HeapTupleHeaderData.of(PageGetItem(page, itemid));
      tuple.t_len = itemid.lp_len;
      tuple.t_tableOid = relid;
      // If we're checking whether the page is all-visible, we expect
      // the tuple to be all-visible.
      if (check_visible && !tuple_all_visible(tuple, OldestXmin, buffer)) {
        let RecomputedOldestXmin: TransactionId = 0;
        // Time has passed since we computed OldestXmin, so it's
        // possible that this tuple is all-visible in reality even
        // though it doesn't appear so based on our
        // previously-computed value.  Let's compute a new value so we
        // can be certain whether there is a problem.
        //
        // From a concurrency point of view, it sort of sucks to
        // retake ProcArrayLock here while we're holding the buffer
        // locked in shared mode, but it should be safe against
        // deadlocks, because surely
        // GetStrictOldestNonRemovableTransactionId() should never
        // take a buffer lock. And this shouldn't happen often, so
        // it's worth being careful so as to avoid false positives.
        RecomputedOldestXmin = GetStrictOldestNonRemovableTransactionId(rel);
        if (!TransactionIdPrecedes(OldestXmin, RecomputedOldestXmin)) {
          record_corrupt_item(items, tuple.t_self);
        } else {
          OldestXmin = RecomputedOldestXmin;
          if (!tuple_all_visible(tuple, OldestXmin, buffer)) {
            record_corrupt_item(items, tuple.t_self);
          }
        }
      }
      // If we're checking whether the page is all-frozen, we expect the
      // tuple to be in a state where it will never need freezing.
      if (check_frozen) {
        if (heap_tuple_needs_eventual_freeze(tuple.t_data)) {
          record_corrupt_item(items, tuple.t_self);
        }
      }
    }
    UnlockReleaseBuffer(buffer);
  }
  read_stream_end(stream);
  // Clean up.
  if (vmbuffer[0] !== InvalidBuffer) {
    ReleaseBuffer(vmbuffer[0]);
  }
  if (p.vmbuffer !== InvalidBuffer) {
    ReleaseBuffer(p.vmbuffer);
  }
  relation_close(rel, AccessShareLock);
  // Before returning, repurpose the fields to match caller's expectations.
  // next is now the next item that should be read (rather than written) and
  // count is now the number of items we wrote (rather than the number we
  // allocated).
  items.count = items.next;
  items.next = 0;
  return items;
}

/** Remember one corrupt item. */
export function record_corrupt_item(items: corrupt_items, tid: ItemPointerData): void {
  // enlarge output array if needed.
  if (items.next >= items.count) {
    items.count = Math.imul(items.count, 2) >>> 0;
    items.tids = reallocOf(items.tids, ItemPointerData, items.count * sizeof(ItemPointerData));
  }
  // and add the new item
  setPlain(ItemPointerData.at(items.tids, items.next++), tid, 6);
}

/**
 * Check whether a tuple is all-visible relative to a given OldestXmin value.
 * The buffer should contain the tuple and should be locked and pinned.
 */
export function tuple_all_visible(tup: HeapTupleData, OldestXmin: TransactionId, buffer: Buffer): boolean {
  let state_: HTSV_Result = 0;
  let xmin: TransactionId = 0;
  state_ = HeapTupleSatisfiesVacuum(tup, OldestXmin, buffer);
  if (state_ !== HEAPTUPLE_LIVE) {
    return false; // all-visible implies live
  }
  // Neither lazy_scan_heap nor heap_page_is_all_visible will mark a page
  // all-visible unless every tuple is hinted committed. However, those hint
  // bits could be lost after a crash, so we can't be certain that they'll
  // be set here.  So just check the xmin.
  xmin = HeapTupleHeaderGetXmin(tup.t_data);
  if (!TransactionIdPrecedes(xmin, OldestXmin)) {
    return false; // xmin not old enough for all to see
  }
  return true;
}

/**
 * check_relation_relkind - convenience routine to check that relation
 * is of the relkind supported by the callers
 */
export function check_relation_relkind(rel: RelationData): void {
  if (!(rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */)) {
    throw ereport(21, $c, 928, 'check_relation_relkind')(errcode(151027844), errmsg("relation \"%s\" is of wrong relation kind", rel.rd_rel.relname.data), errdetail_relkind_not_supported(rel.rd_rel.relkind));
  }
}
