// contrib/pageinspect/btreefuncs.c
//
//
// btreefuncs.c
//
// Copyright (c) 2006 Satoshi Nagayasu <nagayasus@nttdata.co.jp>
//
// Permission to use, copy, modify, and distribute this software and
// its documentation for any purpose, without fee, and without a
// written agreement is hereby granted, provided that the above
// copyright notice and this paragraph and the following two
// paragraphs appear in all copies.
//
// IN NO EVENT SHALL THE AUTHOR BE LIABLE TO ANY PARTY FOR DIRECT,
// INDIRECT, SPECIAL, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, INCLUDING
// LOST PROFITS, ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS
// DOCUMENTATION, EVEN IF THE UNIVERSITY OF CALIFORNIA HAS BEEN ADVISED
// OF THE POSSIBILITY OF SUCH DAMAGE.
//
// THE AUTHOR SPECIFICALLY DISCLAIMS ANY WARRANTIES, INCLUDING, BUT NOT
// LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
// A PARTICULAR PURPOSE.  THE SOFTWARE PROVIDED HEREUNDER IS ON AN "AS
// IS" BASIS, AND THE AUTHOR HAS NO OBLIGATIONS TO PROVIDE MAINTENANCE,
// SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS.
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { relation_close, relation_open, relation_openrv } from '../../backend/access/common/relation.ts';
import { makeRangeVarFromNameList } from '../../backend/catalog/namespace.ts';
import { BlessTupleDesc, BuildTupleFromCStrings, TupleDescGetAttInMetadata } from '../../backend/executor/execTuples.ts';
import { ReadBuffer, RelationGetNumberOfBlocksInFork, UnlockReleaseBuffer } from '../../backend/storage/buffer/bufmgr.ts';
import { PageGetFreeSpace } from '../../backend/storage/page/bufpage.ts';
import { construct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { cstring_to_text, textToQualifiedNameList } from '../../backend/utils/adt/varlena.ts';
import { errcode, errdetail, errhint, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum, pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../../backend/utils/fmgr/funcapi.ts';
import { superuser } from '../../backend/utils/misc/superuser.ts';
import { psprintf } from '../../common/psprintf.ts';
import { INDEX_SIZE_MASK, IndexTupleData } from '../../include/access/itup.ts';
import { IndexInfoFindDataOffset, IndexTupleHasNulls, IndexTupleHasVarwidths, IndexTupleSize } from '../../include/access/itup.inline.ts';
import { BTMetaPageData, BTPageOpaqueData, BTREE_NOVAC_VERSION, P_HIKEY } from '../../include/access/nbtree.ts';
import { BTPageGetDeleteXid, BTreeTupleGetHeapTID, BTreeTupleGetNPosting, BTreeTupleGetPosting, BTreeTupleGetPostingOffset, BTreeTupleIsPivot, BTreeTupleIsPosting } from '../../include/access/nbtree.inline.ts';
import { MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { InvalidBlockNumber, MaxBlockNumber } from '../../include/storage/block.ts';
import { BUFFER_LOCK_SHARE } from '../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../include/storage/bufmgr.inline.ts';
import { PageHeaderData, SizeOfPageHeaderData } from '../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageGetPageSize, PageGetSpecialSize, PageIsNew, PageValidateSpecialPointer } from '../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerGetDatum } from '../../include/storage/itemptr.inline.ts';
import { AccessShareLock, NoLock } from '../../include/storage/lockdefs.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../include/storage/off.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, elemAt, fillAs, memOf, memcpy, newArray, offOf, ptrTo, sizeof, struct, toInt16 } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt64, DatumGetPointer, DatumGetUInt32, Int16GetDatum, Int32GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { palloc, palloc0, pfree } from '../../runtime/memory.ts';
import { pg_sprintf } from '../../runtime/printf.ts';
import { PAGEINSPECT_V1_8, PAGEINSPECT_V1_9 } from './pageinspect.ts';
import { get_page_from_raw } from './rawpage.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { BTCycleId } from '../../include/access/nbtree.ts';
import type { FullTransactionId } from '../../include/access/transam.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { ItemIdData } from '../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const BT_METAP_COLS_V1_8 = 9;

/** structure for single btree page statistics */
export class BTPageStat extends Struct {
  blkno: number = 0;
  live_items: number = 0;
  dead_items: number = 0;
  page_size: number = 0;
  max_avail: number = 0;
  free_size: number = 0;
  avg_item_size: number = 0;
  type: number = 0;
  btpo_prev: BlockNumber = 0;
  btpo_next: BlockNumber = 0;
  btpo_level: number = 0;
  btpo_flags: number = 0;
  btpo_cycleid: BTCycleId = 0;
  $copy(s: any): void { this.blkno = s.blkno; this.live_items = s.live_items; this.dead_items = s.dead_items; this.page_size = s.page_size; this.max_avail = s.max_avail; this.free_size = s.free_size; this.avg_item_size = s.avg_item_size; this.type = s.type; this.btpo_prev = s.btpo_prev; this.btpo_next = s.btpo_next; this.btpo_level = s.btpo_level; this.btpo_flags = s.btpo_flags; this.btpo_cycleid = s.btpo_cycleid; }
  $clear(): void { this.blkno = 0; this.live_items = 0; this.dead_items = 0; this.page_size = 0; this.max_avail = 0; this.free_size = 0; this.avg_item_size = 0; this.type = 0; this.btpo_prev = 0; this.btpo_next = 0; this.btpo_level = 0; this.btpo_flags = 0; this.btpo_cycleid = 0; }
  static at(p: BTPageStat, i: number): BTPageStat { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["blkno", 0, "u32", 0], ["live_items", 4, "u32", 0], ["dead_items", 8, "u32", 0], ["page_size", 12, "u32", 0], ["max_avail", 16, "u32", 0], ["free_size", 20, "u32", 0], ["avg_item_size", 24, "u32", 0], ["type", 28, "i8", 0], ["btpo_prev", 32, "u32", 0], ["btpo_next", 36, "u32", 0], ["btpo_level", 40, "u32", 0], ["btpo_flags", 44, "u16", 0], ["btpo_cycleid", 46, "u16", 0]];
}

/** cross-call data structure for SRF for page stats */
export class ua_page_stats extends Struct {
  relid: Oid = 0;
  blkno: bigint = 0n;
  blk_count: bigint = 0n;
  allpages: boolean = false;
  $copy(s: any): void { this.relid = s.relid; this.blkno = s.blkno; this.blk_count = s.blk_count; this.allpages = s.allpages; }
  $clear(): void { this.relid = 0; this.blkno = 0n; this.blk_count = 0n; this.allpages = false; }
  static at(p: ua_page_stats, i: number): ua_page_stats { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["relid", 0, "u32", 0], ["blkno", 8, "i64", 0], ["blk_count", 16, "i64", 0], ["allpages", 24, "bool", 0]];
}

/** cross-call data structure for SRF for page items */
export class ua_page_items extends Struct {
  page: Ptr = null;
  offset: OffsetNumber = 0;
  leafpage: boolean = false;
  rightmost: boolean = false;
  tupd: TupleDescData = null;
  $copy(s: any): void { this.page = s.page; this.offset = s.offset; this.leafpage = s.leafpage; this.rightmost = s.rightmost; this.tupd = s.tupd; }
  $clear(): void { this.page = null; this.offset = 0; this.leafpage = false; this.rightmost = false; this.tupd = null; }
  static at(p: ua_page_items, i: number): ua_page_items { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["page", 0, "ptr", 0], ["offset", 8, "u16", 0], ["leafpage", 10, "bool", 0], ["rightmost", 11, "bool", 0], ["tupd", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'btreefuncs.c';

let pg_finfo_bt_metap$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_bt_metap(): Pg_finfo_record {
  return pg_finfo_bt_metap$my_finfo;
}

let pg_finfo_bt_page_items_1_9$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_bt_page_items_1_9(): Pg_finfo_record {
  return pg_finfo_bt_page_items_1_9$my_finfo;
}

let pg_finfo_bt_page_items$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_bt_page_items(): Pg_finfo_record {
  return pg_finfo_bt_page_items$my_finfo;
}

let pg_finfo_bt_page_items_bytea$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_bt_page_items_bytea(): Pg_finfo_record {
  return pg_finfo_bt_page_items_bytea$my_finfo;
}

let pg_finfo_bt_page_stats_1_9$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_bt_page_stats_1_9(): Pg_finfo_record {
  return pg_finfo_bt_page_stats_1_9$my_finfo;
}

let pg_finfo_bt_page_stats$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_bt_page_stats(): Pg_finfo_record {
  return pg_finfo_bt_page_stats$my_finfo;
}

let pg_finfo_bt_multi_page_stats$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_bt_multi_page_stats(): Pg_finfo_record {
  return pg_finfo_bt_multi_page_stats$my_finfo;
}

// structure for single btree page statistics

// opaque data

// cross-call data structure for SRF for page stats

// cross-call data structure for SRF for page items

/**
 * GetBTPageStatistics()
 *
 * Collect statistics of single b-tree page
 */
export function GetBTPageStatistics(blkno: BlockNumber, buffer: Buffer, stat: BTPageStat): void {
  const page: Ptr = BufferGetPage(buffer);
  const phdr: PageHeaderData = PageHeaderData.of(page);
  let maxoff: OffsetNumber = PageGetMaxOffsetNumber(page);
  const opaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  let item_size: number = 0;
  let off: number = 0;
  stat.blkno = blkno;
  stat.max_avail = BLCKSZ - (BLCKSZ - phdr.pd_special + SizeOfPageHeaderData) >>> 0;
  stat.dead_items = stat.live_items = 0;
  stat.page_size = PageGetPageSize(page) >>> 0;
  // page type (flags)
  if ((opaque.btpo_flags & 4) !== 0) {
    // We divide deleted pages into leaf ('d') or internal ('D')
    if ((opaque.btpo_flags & 1) !== 0 || !((opaque.btpo_flags & 256) !== 0)) {
      stat.type = 100 /* 'd' */;
    } else {
      stat.type = 68 /* 'D' */;
    }
    // Report safexid in a deleted page.
    //
    // Handle pg_upgrade'd deleted pages that used the previous safexid
    // representation in btpo_level field (this used to be a union type
    // called "bpto").
    if ((opaque.btpo_flags & 256) !== 0) {
      const safexid = BTPageGetDeleteXid(page);
      elog(13, $c, 146, 'GetBTPageStatistics')?.("deleted page from block %u has safexid %u:%u", blkno, Number(BigInt.asUintN(32, safexid.value >> 32n)), Number(BigInt.asUintN(32, safexid.value)));
    } else {
      elog(13, $c, 151, 'GetBTPageStatistics')?.("deleted page from block %u has safexid %u", blkno, opaque.btpo_level);
    }
    // Don't interpret BTDeletedPageData as index tuples
    maxoff = InvalidOffsetNumber;
  } else if ((opaque.btpo_flags & 20) !== 0) {
    stat.type = 101 /* 'e' */;
  } else if ((opaque.btpo_flags & 1) !== 0) {
    stat.type = 108 /* 'l' */;
  } else if ((opaque.btpo_flags & 2) !== 0) {
    stat.type = 114 /* 'r' */;
  } else {
    stat.type = 105 /* 'i' */;
  }
  // btpage opaque data
  stat.btpo_prev = opaque.btpo_prev;
  stat.btpo_next = opaque.btpo_next;
  stat.btpo_level = opaque.btpo_level;
  stat.btpo_flags = opaque.btpo_flags;
  stat.btpo_cycleid = opaque.btpo_cycleid;
  // count live and dead tuples, and free space
  for (off = FirstOffsetNumber; off <= maxoff; off++) {
    let itup: IndexTupleData = null;
    const id: ItemIdData = PageGetItemId(page, off & 0xffff);
    itup = IndexTupleData.of(PageGetItem(page, id));
    item_size = item_size + IndexTupleSize(itup) | 0;
    if (!((id.lp_flags | 0) === 3)) {
      stat.live_items = (stat.live_items + 1) >>> 0;
    } else {
      stat.dead_items = (stat.dead_items + 1) >>> 0;
    }
  }
  stat.free_size = PageGetFreeSpace(page) >>> 0;
  if ((stat.live_items + stat.dead_items) >>> 0 > 0) {
    stat.avg_item_size = ((item_size >>> 0) / ((stat.live_items + stat.dead_items) >>> 0)) >>> 0;
  } else {
    stat.avg_item_size = 0;
  }
}

/**
 * check_relation_block_range()
 *
 * Verify that a block number (given as int64) is valid for the relation.
 */
export function check_relation_block_range(rel: RelationData, blkno: bigint): void {
  // Ensure we can cast to BlockNumber
  if (blkno < 0n || blkno > 4294967294n) {
    throw ereport(21, $c, 208, 'check_relation_block_range')(errcode(50856066), errmsg("invalid block number %ld", blkno));
  }
  if (Number(BigInt.asUintN(32, blkno)) >= RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM)) {
    throw ereport(21, $c, 213, 'check_relation_block_range')(errcode(50856066), errmsg("block number %ld is out of range", blkno));
  }
}

/**
 * bt_index_block_validate()
 *
 * Validate index type is btree and block number
 * is valid (and not the metapage).
 */
export function bt_index_block_validate(rel: RelationData, blkno: bigint): void {
  if (rel.rd_rel.relkind !== 105 /* 'i' */ || rel.rd_rel.relam !== 403) {
    throw ereport(21, $c, 229, 'bt_index_block_validate')(errcode(151027844), errmsg("\"%s\" is not a %s index", rel.rd_rel.relname.data, "btree"));
  }
  // Reject attempts to read non-local temporary relations; we would be
  // likely to get wrong data since we have no visibility into the owning
  // session's local buffers.
  if (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp) {
    throw ereport(21, $c, 240, 'bt_index_block_validate')(errcode(1088), errmsg("cannot access temporary tables of other sessions"));
  }
  if (blkno === 0n) {
    throw ereport(21, $c, 245, 'bt_index_block_validate')(errcode(50856066), errmsg("block 0 is a meta page"));
  }
  check_relation_block_range(rel, blkno);
}

/**
 * bt_page_stats()
 *
 * Usage: SELECT * FROM bt_page_stats('t1_pkey', 1);
 * Arguments are index relation name and block number
 */
export function bt_page_stats_internal(fcinfo: FunctionCallInfoBaseData, ext_version: number): Datum {
  const relname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const blkno: bigint = ext_version === PAGEINSPECT_V1_8 ? BigInt(DatumGetUInt32(fcinfo.args[1].value)) : DatumGetInt64(fcinfo.args[1].value);
  let buffer: Buffer = 0;
  let rel: RelationData = null;
  let relrv: RangeVar = null;
  let result: Datum = 0;
  let tuple: HeapTupleData = null;
  const tupleDesc = [null] as Arr<TupleDescData>;
  let j: number = 0;
  if (!superuser()) {
    throw ereport(21, $c, 275, 'bt_page_stats_internal')(errcode(16797828), errmsg("must be superuser to use pageinspect functions"));
  }
  relrv = makeRangeVarFromNameList(textToQualifiedNameList(relname));
  rel = relation_openrv(relrv, AccessShareLock);
  bt_index_block_validate(rel, blkno);
  buffer = ReadBuffer(rel, Number(BigInt.asUintN(32, blkno)));
  LockBuffer(buffer, BUFFER_LOCK_SHARE);
  const stat = new BTPageStat();
  // keep compiler quiet
  stat.btpo_prev = stat.btpo_next = InvalidBlockNumber;
  stat.btpo_flags = (stat.free_size = stat.avg_item_size = 0) & 0xffff;
  GetBTPageStatistics(Number(BigInt.asUintN(32, blkno)), buffer, stat);
  UnlockReleaseBuffer(buffer);
  relation_close(rel, AccessShareLock);
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupleDesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 298, 'bt_page_stats_internal')("return type must be a row type");
  }
  j = 0;
  const values: Arr<Ptr> = newArray(11, null);
  values[j++] = psprintf("%u", stat.blkno);
  values[j++] = psprintf("%c", stat.type);
  values[j++] = psprintf("%u", stat.live_items);
  values[j++] = psprintf("%u", stat.dead_items);
  values[j++] = psprintf("%u", stat.avg_item_size);
  values[j++] = psprintf("%u", stat.page_size);
  values[j++] = psprintf("%u", stat.free_size);
  values[j++] = psprintf("%u", stat.btpo_prev);
  values[j++] = psprintf("%u", stat.btpo_next);
  values[j++] = psprintf("%u", stat.btpo_level);
  values[j++] = psprintf("%d", stat.btpo_flags);
  tuple = BuildTupleFromCStrings(TupleDescGetAttInMetadata(tupleDesc[0]), values);
  result = HeapTupleGetDatum(tuple);
  return result;
}

export function bt_page_stats_1_9(fcinfo: FunctionCallInfoBaseData): Datum {
  return bt_page_stats_internal(fcinfo, PAGEINSPECT_V1_9);
}

/** entry point for old extension version */
export function bt_page_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  return bt_page_stats_internal(fcinfo, PAGEINSPECT_V1_8);
}

/**
 * bt_multi_page_stats()
 *
 * Usage: SELECT * FROM bt_page_stats('t1_pkey', 1, 2);
 * Arguments are index relation name, first block number, number of blocks
 * (but number of blocks can be negative to mean "read all the rest")
 */
export function bt_multi_page_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  let rel: RelationData = null;
  let uargs: ua_page_stats = null;
  let fctx: FuncCallContext = null;
  let mctx: MemoryContextData = null;
  if (!superuser()) {
    throw ereport(21, $c, 352, 'bt_multi_page_stats')(errcode(16797828), errmsg("must be superuser to use pageinspect functions"));
  }
  if (fcinfo.flinfo.fn_extra === null) {
    const relname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    const blkno: bigint = DatumGetInt64(fcinfo.args[1].value);
    const blk_count: bigint = DatumGetInt64(fcinfo.args[2].value);
    let relrv: RangeVar = null;
    fctx = init_MultiFuncCall(fcinfo);
    relrv = makeRangeVarFromNameList(textToQualifiedNameList(relname));
    rel = relation_openrv(relrv, AccessShareLock);
    // Check that rel is a valid btree index and 1st block number is OK
    bt_index_block_validate(rel, blkno);
    // Check if upper bound of the specified range is valid. If only one
    // page is requested, skip as we've already validated the page. (Also,
    // it's important to skip this if blk_count is negative.)
    if (blk_count > 1n) {
      check_relation_block_range(rel, BigInt.asIntN(64, BigInt.asIntN(64, blkno + blk_count) - 1n));
    }
    // Save arguments for reuse
    mctx = MemoryContextSwitchTo(fctx.multi_call_memory_ctx);
    uargs = new ua_page_stats();
    uargs.relid = rel.rd_id;
    uargs.blkno = blkno;
    uargs.blk_count = blk_count;
    uargs.allpages = blk_count < 0n;
    fctx.user_fctx = uargs;
    MemoryContextSwitchTo(mctx);
    // To avoid possibly leaking a relcache reference if the SRF isn't run
    // to completion, we close and re-open the index rel each time
    // through, using the index's OID for re-opens to ensure we get the
    // same rel.  Keep the AccessShareLock though, to ensure it doesn't go
    // away underneath us.
    relation_close(rel, NoLock);
  }
  fctx = per_MultiFuncCall(fcinfo);
  uargs = fctx.user_fctx;
  // We should have lock already
  rel = relation_open(uargs.relid, NoLock);
  // In all-pages mode, recheck the index length each time
  if (uargs.allpages) {
    uargs.blk_count = BigInt.asIntN(64, BigInt(RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM)) - uargs.blkno);
  }
  if (uargs.blk_count > 0n) {
    // We need to fetch next block statistics
    let buffer: Buffer = 0;
    let result: Datum = 0;
    let tuple: HeapTupleData = null;
    let j: number = 0;
    const tupleDesc = [null] as Arr<TupleDescData>;
    buffer = ReadBuffer(rel, Number(BigInt.asUintN(32, uargs.blkno)));
    LockBuffer(buffer, BUFFER_LOCK_SHARE);
    const stat = new BTPageStat();
    // keep compiler quiet
    stat.btpo_prev = stat.btpo_next = InvalidBlockNumber;
    stat.btpo_flags = (stat.free_size = stat.avg_item_size = 0) & 0xffff;
    GetBTPageStatistics(Number(BigInt.asUintN(32, uargs.blkno)), buffer, stat);
    UnlockReleaseBuffer(buffer);
    relation_close(rel, NoLock);
    // Build a tuple descriptor for our result type
    if (get_call_result_type(fcinfo, null, tupleDesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 438, 'bt_multi_page_stats')("return type must be a row type");
    }
    j = 0;
    const values: Arr<Ptr> = newArray(11, null);
    values[j++] = psprintf("%u", stat.blkno);
    values[j++] = psprintf("%c", stat.type);
    values[j++] = psprintf("%u", stat.live_items);
    values[j++] = psprintf("%u", stat.dead_items);
    values[j++] = psprintf("%u", stat.avg_item_size);
    values[j++] = psprintf("%u", stat.page_size);
    values[j++] = psprintf("%u", stat.free_size);
    values[j++] = psprintf("%u", stat.btpo_prev);
    values[j++] = psprintf("%u", stat.btpo_next);
    values[j++] = psprintf("%u", stat.btpo_level);
    values[j++] = psprintf("%d", stat.btpo_flags);
    // Construct tuple to be returned
    tuple = BuildTupleFromCStrings(TupleDescGetAttInMetadata(tupleDesc[0]), values);
    result = HeapTupleGetDatum(tuple);
    // Move to the next block number and decrement the number of blocks
    // still to be fetched
    uargs.blkno++;
    uargs.blk_count--;
    {
      let rsi: ReturnSetInfo = null;
      fctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  // Done, so finally we can release the index lock
  relation_close(rel, AccessShareLock);
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, fctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * bt_page_print_tuples()
 *
 * Form a tuple describing index tuple at a given offset
 */
export function bt_page_print_tuples(uargs: ua_page_items): Datum {
  let $tmp: Ptr;
  const page: Ptr = uargs.page;
  const offset: OffsetNumber = uargs.offset;
  const leafpage: boolean = uargs.leafpage;
  const rightmost: boolean = uargs.rightmost;
  let ispivottuple: boolean = false;
  let tuple: HeapTupleData = null;
  let id: ItemIdData = null;
  let itup: IndexTupleData = null;
  let j: number = 0;
  let off: number = 0;
  let dlen: number = 0;
  let dump$: Mem = null, dump = 0;
  let datacstring: Ptr = null;
  let ptr: Ptr = null;
  let htid: ItemPointerData = null;
  id = PageGetItemId(page, offset);
  if (id === null) {
    throw elog(21, $c, 504, 'bt_page_print_tuples')("invalid ItemId");
  }
  itup = IndexTupleData.of(PageGetItem(page, id));
  j = 0;
  const nulls = newArray(9, false);
  fillAs(nulls, "bool", 0, 9);
  const values = newArray<Datum>(9, 0);
  values[j++] = Int16GetDatum(toInt16(offset));
  values[j++] = ItemPointerGetDatum(itup);
  values[j++] = Int32GetDatum(IndexTupleSize(itup) | 0);
  values[j++] = BoolGetDatum(IndexTupleHasNulls(itup));
  values[j++] = BoolGetDatum(IndexTupleHasVarwidths(itup));
  ptr = itup.$add(IndexInfoFindDataOffset(itup.t_info));
  dlen = IndexTupleSize(itup) - IndexInfoFindDataOffset(itup.t_info) | 0;
  // Make sure that "data" column does not include posting list or pivot
  // tuple representation of heap TID(s).
  //
  // Note: BTreeTupleIsPivot() won't work reliably on !heapkeyspace indexes
  // (those built before BTREE_VERSION 4), but we have no way of determining
  // if this page came from a !heapkeyspace index.  We may only have a bytea
  // nbtree page image to go on, so in general there is no metapage that we
  // can check.
  //
  // That's okay here because BTreeTupleIsPivot() can only return false for
  // a !heapkeyspace pivot, never true for a !heapkeyspace non-pivot.  Since
  // heap TID isn't part of the keyspace in a !heapkeyspace index anyway,
  // there cannot possibly be a pivot tuple heap TID representation that we
  // fail to make an adjustment for.  A !heapkeyspace index can have
  // BTreeTupleIsPivot() return true (due to things like suffix truncation
  // for INCLUDE indexes in Postgres v11), but when that happens
  // BTreeTupleGetHeapTID() can be trusted to work reliably (i.e. return
  // NULL).
  //
  // Note: BTreeTupleIsPosting() always works reliably, even with
  // !heapkeyspace indexes.
  if (BTreeTupleIsPosting(itup)) {
    dlen = dlen - (IndexTupleSize(itup) - BTreeTupleGetPostingOffset(itup)) | 0;
  } else if (BTreeTupleIsPivot(itup) && BTreeTupleGetHeapTID(itup) !== null) {
    dlen = dlen - 8 | 0;
  }
  if (dlen < 0 || dlen > INDEX_SIZE_MASK) {
    throw elog(21, $c, 548, 'bt_page_print_tuples')("invalid tuple length %d for tuple at offset number %u", dlen, offset);
  }
  dump$ = memOf($tmp = palloc0(dlen * 3 + 1)), dump = offOf($tmp);
  datacstring = ptrTo(dump$, dump);
  for (off = 0; off < dlen; off++) {
    if (off > 0) {
      dump$.i8[dump++] = 32 /* ' ' */;
    }
    pg_sprintf(ptrTo(dump$, dump), "%02x", ptr.$add(off).$i8(0) & 0xff);
    dump += 2;
  }
  values[j++] = cstring_to_text(datacstring) ?? 0;
  pfree(datacstring);
  // We need to work around the BTreeTupleIsPivot() !heapkeyspace limitation
  // again.  Deduce whether or not tuple must be a pivot tuple based on
  // whether or not the page is a leaf page, as well as the page offset
  // number of the tuple.
  ispivottuple = !leafpage || !rightmost && offset === P_HIKEY;
  // LP_DEAD bit can never be set for pivot tuples, so show a NULL there
  if (!ispivottuple) {
    values[j++] = BoolGetDatum((id.lp_flags | 0) === 3);
  } else {
    nulls[j++] = true;
  }
  htid = BTreeTupleGetHeapTID(itup);
  if (ispivottuple && !BTreeTupleIsPivot(itup)) {
    // Don't show bogus heap TID in !heapkeyspace pivot tuple
    htid = null;
  }
  if (htid) {
    values[j++] = ItemPointerGetDatum(htid);
  } else {
    nulls[j++] = true;
  }
  if (BTreeTupleIsPosting(itup)) {
    // Build an array of item pointers
    let tids: ItemPointerData = null;
    let tids_datum: Arr<Datum> = null;
    let nposting: number = 0;
    tids = BTreeTupleGetPosting(itup);
    nposting = BTreeTupleGetNPosting(itup);
    tids_datum = newArray<Datum>(nposting, 0);
    for (let i: number = 0; i < nposting; i++) {
      tids_datum[i] = ItemPointerGetDatum(ItemPointerData.at(tids, i));
    }
    values[j++] = construct_array_builtin(tids_datum, nposting, 27) ?? 0;
    pfree(tids_datum);
  } else {
    nulls[j++] = true;
  }
  // Build and return the result tuple
  tuple = heap_form_tuple(uargs.tupd, values, nulls);
  return HeapTupleGetDatum(tuple);
}

/**
 * bt_page_items()
 *
 * Get IndexTupleData set in a btree page
 *
 * Usage: SELECT * FROM bt_page_items('t1_pkey', 1);
 */
export function bt_page_items_internal(fcinfo: FunctionCallInfoBaseData, ext_version: number): Datum {
  const relname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const blkno: bigint = ext_version === PAGEINSPECT_V1_8 ? BigInt(DatumGetUInt32(fcinfo.args[1].value)) : DatumGetInt64(fcinfo.args[1].value);
  let result: Datum = 0;
  let fctx: FuncCallContext = null;
  let mctx: MemoryContextData = null;
  let uargs: ua_page_items = null;
  if (!superuser()) {
    throw ereport(21, $c, 634, 'bt_page_items_internal')(errcode(16797828), errmsg("must be superuser to use pageinspect functions"));
  }
  if (fcinfo.flinfo.fn_extra === null) {
    let relrv: RangeVar = null;
    let rel: RelationData = null;
    let buffer: Buffer = 0;
    let opaque: BTPageOpaqueData = null;
    const tupleDesc = [null] as Arr<TupleDescData>;
    fctx = init_MultiFuncCall(fcinfo);
    relrv = makeRangeVarFromNameList(textToQualifiedNameList(relname));
    rel = relation_openrv(relrv, AccessShareLock);
    bt_index_block_validate(rel, blkno);
    buffer = ReadBuffer(rel, Number(BigInt.asUintN(32, blkno)));
    LockBuffer(buffer, BUFFER_LOCK_SHARE);
    // We copy the page into local storage to avoid holding pin on the
    // buffer longer than we must, and possibly failing to release it at
    // all if the calling query doesn't fetch all rows.
    mctx = MemoryContextSwitchTo(fctx.multi_call_memory_ctx);
    uargs = new ua_page_items();
    uargs.page = palloc(BLCKSZ);
    memcpy(uargs.page, BufferGetPage(buffer), BLCKSZ);
    UnlockReleaseBuffer(buffer);
    relation_close(rel, AccessShareLock);
    uargs.offset = FirstOffsetNumber;
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(uargs.page), uargs.page.$add(PageHeaderData.of(uargs.page).pd_special)));
    if (!((opaque.btpo_flags & 4) !== 0)) {
      fctx.max_calls = BigInt(PageGetMaxOffsetNumber(uargs.page));
    } else {
      // Don't interpret BTDeletedPageData as index tuples
      elog(18, $c, 680, 'bt_page_items_internal')?.("page from block %ld is deleted", blkno);
      fctx.max_calls = 0n;
    }
    uargs.leafpage = (opaque.btpo_flags & 1) !== 0;
    uargs.rightmost = opaque.btpo_next === 0;
    // Build a tuple descriptor for our result type
    if (get_call_result_type(fcinfo, null, tupleDesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 688, 'bt_page_items_internal')("return type must be a row type");
    }
    tupleDesc[0] = BlessTupleDesc(tupleDesc[0]);
    uargs.tupd = tupleDesc[0];
    fctx.user_fctx = uargs;
    MemoryContextSwitchTo(mctx);
  }
  fctx = per_MultiFuncCall(fcinfo);
  uargs = fctx.user_fctx;
  if (fctx.call_cntr < fctx.max_calls) {
    result = bt_page_print_tuples(uargs);
    uargs.offset++;
    {
      let rsi: ReturnSetInfo = null;
      fctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, fctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

export function bt_page_items_1_9(fcinfo: FunctionCallInfoBaseData): Datum {
  return bt_page_items_internal(fcinfo, PAGEINSPECT_V1_9);
}

/** entry point for old extension version */
export function bt_page_items(fcinfo: FunctionCallInfoBaseData): Datum {
  return bt_page_items_internal(fcinfo, PAGEINSPECT_V1_8);
}

/**
 * bt_page_items_bytea()
 *
 * Get IndexTupleData set in a btree page
 *
 * Usage: SELECT * FROM bt_page_items(get_raw_page('t1_pkey', 1));
 */
export function bt_page_items_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let result: Datum = 0;
  let fctx: FuncCallContext = null;
  let uargs: ua_page_items = null;
  if (!superuser()) {
    throw ereport(21, $c, 742, 'bt_page_items_bytea')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  if (fcinfo.flinfo.fn_extra === null) {
    let opaque: BTPageOpaqueData = null;
    let mctx: MemoryContextData = null;
    const tupleDesc = [null] as Arr<TupleDescData>;
    fctx = init_MultiFuncCall(fcinfo);
    mctx = MemoryContextSwitchTo(fctx.multi_call_memory_ctx);
    uargs = new ua_page_items();
    uargs.page = get_page_from_raw(raw_page);
    if (PageIsNew(uargs.page)) {
      MemoryContextSwitchTo(mctx);
      fcinfo.isnull = true;
      return 0;
    }
    uargs.offset = FirstOffsetNumber;
    // verify the special space has the expected size
    if (PageGetSpecialSize(uargs.page) !== 16) {
      throw ereport(21, $c, 769, 'bt_page_items_bytea')(errcode(50856066), errmsg("input page is not a valid %s page", "btree"), errdetail("Expected special size %d, got %d.", 16, PageGetSpecialSize(uargs.page)));
    }
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(uargs.page), uargs.page.$add(PageHeaderData.of(uargs.page).pd_special)));
    if ((opaque.btpo_flags & 8) !== 0) {
      throw ereport(21, $c, 779, 'bt_page_items_bytea')(errcode(50856066), errmsg("block is a meta page"));
    }
    if ((opaque.btpo_flags & 1) !== 0 && opaque.btpo_level !== 0) {
      throw ereport(21, $c, 784, 'bt_page_items_bytea')(errcode(50856066), errmsg("block is not a valid btree leaf page"));
    }
    if ((opaque.btpo_flags & 4) !== 0) {
      elog(18, $c, 789, 'bt_page_items_bytea')?.("page is deleted");
    }
    if (!((opaque.btpo_flags & 4) !== 0)) {
      fctx.max_calls = BigInt(PageGetMaxOffsetNumber(uargs.page));
    } else {
      // Don't interpret BTDeletedPageData as index tuples
      elog(18, $c, 796, 'bt_page_items_bytea')?.("page from block is deleted");
      fctx.max_calls = 0n;
    }
    uargs.leafpage = (opaque.btpo_flags & 1) !== 0;
    uargs.rightmost = opaque.btpo_next === 0;
    // Build a tuple descriptor for our result type
    if (get_call_result_type(fcinfo, null, tupleDesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 804, 'bt_page_items_bytea')("return type must be a row type");
    }
    tupleDesc[0] = BlessTupleDesc(tupleDesc[0]);
    uargs.tupd = tupleDesc[0];
    fctx.user_fctx = uargs;
    MemoryContextSwitchTo(mctx);
  }
  fctx = per_MultiFuncCall(fcinfo);
  uargs = fctx.user_fctx;
  if (fctx.call_cntr < fctx.max_calls) {
    result = bt_page_print_tuples(uargs);
    uargs.offset++;
    {
      let rsi: ReturnSetInfo = null;
      fctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, fctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

// Number of output arguments (columns) for bt_metap()

/**
 * bt_metap()
 *
 * Get a btree's meta-page information
 *
 * Usage: SELECT * FROM bt_metap('t1_pkey')
 */
export function bt_metap(fcinfo: FunctionCallInfoBaseData): Datum {
  const relname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let result: Datum = 0;
  let rel: RelationData = null;
  let relrv: RangeVar = null;
  let metad: BTMetaPageData = null;
  const tupleDesc = [null] as Arr<TupleDescData>;
  let j: number = 0;
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let tuple: HeapTupleData = null;
  if (!superuser()) {
    throw ereport(21, $c, 854, 'bt_metap')(errcode(16797828), errmsg("must be superuser to use pageinspect functions"));
  }
  relrv = makeRangeVarFromNameList(textToQualifiedNameList(relname));
  rel = relation_openrv(relrv, AccessShareLock);
  if (rel.rd_rel.relkind !== 105 /* 'i' */ || rel.rd_rel.relam !== 403) {
    throw ereport(21, $c, 862, 'bt_metap')(errcode(151027844), errmsg("\"%s\" is not a %s index", rel.rd_rel.relname.data, "btree"));
  }
  // Reject attempts to read non-local temporary relations; we would be
  // likely to get wrong data since we have no visibility into the owning
  // session's local buffers.
  if (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp) {
    throw ereport(21, $c, 873, 'bt_metap')(errcode(1088), errmsg("cannot access temporary tables of other sessions"));
  }
  buffer = ReadBuffer(rel, 0);
  LockBuffer(buffer, BUFFER_LOCK_SHARE);
  page = BufferGetPage(buffer);
  metad = BTMetaPageData.of(PageGetContents(page));
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupleDesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 885, 'bt_metap')("return type must be a row type");
  }
  // We need a kluge here to detect API versions prior to 1.8.  Earlier
  // versions incorrectly used int4 for certain columns.
  //
  // There is no way to reliably avoid the problems created by the old
  // function definition at this point, so insist that the user update the
  // extension.
  if (tupleDesc[0].natts < BT_METAP_COLS_V1_8) {
    throw ereport(21, $c, 896, 'bt_metap')(errcode(50724996), errmsg("function has wrong number of declared columns"), errhint("To resolve the problem, update the \"pageinspect\" extension to the latest version."));
  }
  j = 0;
  const values: Arr<Ptr> = newArray(9, null);
  values[j++] = psprintf("%d", metad.btm_magic);
  values[j++] = psprintf("%d", metad.btm_version);
  values[j++] = psprintf("%u", metad.btm_root);
  values[j++] = psprintf("%u", metad.btm_level);
  values[j++] = psprintf("%u", metad.btm_fastroot);
  values[j++] = psprintf("%u", metad.btm_fastlevel);
  // Get values of extended metadata if available, use default values
  // otherwise.  Note that we rely on the assumption that btm_allequalimage
  // is initialized to zero with indexes that were built on versions prior
  // to Postgres 13 (just like _bt_metaversion()).
  if (metad.btm_version >= BTREE_NOVAC_VERSION) {
    values[j++] = psprintf("%u", metad.btm_last_cleanup_num_delpages);
    values[j++] = psprintf("%f", metad.btm_last_cleanup_num_heap_tuples);
    values[j++] = metad.btm_allequalimage ? $("t") : $("f");
  } else {
    values[j++] = $("0");
    values[j++] = $("-1");
    values[j++] = $("f");
  }
  tuple = BuildTupleFromCStrings(TupleDescGetAttInMetadata(tupleDesc[0]), values);
  result = HeapTupleGetDatum(tuple);
  UnlockReleaseBuffer(buffer);
  relation_close(rel, AccessShareLock);
  return result;
}
