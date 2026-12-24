// hashfuncs.c
//   Functions to investigate the content of HASH indexes
//
// Copyright (c) 2017-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/pageinspect/hashfuncs.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { relation_close, relation_open } from '../../backend/access/common/relation.ts';
import { _hash_ovflblkno_to_bitno } from '../../backend/access/hash/hashovfl.ts';
import { _hash_getbuf, _hash_relbuf } from '../../backend/access/hash/hashpage.ts';
import { _hash_get_indextuple_hashkey } from '../../backend/access/hash/hashutil.ts';
import { BlessTupleDesc, TupleDescGetAttInMetadata } from '../../backend/executor/execTuples.ts';
import { RelationGetNumberOfBlocksInFork } from '../../backend/storage/buffer/bufmgr.ts';
import { PageGetFreeSpace } from '../../backend/storage/page/bufpage.ts';
import { construct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { cstring_to_text } from '../../backend/utils/adt/varlena.ts';
import { errcode, errdetail, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../../backend/utils/fmgr/funcapi.ts';
import { superuser } from '../../backend/utils/misc/superuser.ts';
import { HASHO_PAGE_ID, HASH_MAGIC, HASH_MAX_BITMAPS, HASH_MAX_SPLITPOINTS, HASH_METAPAGE, HASH_READ, HASH_VERSION, HashMetaPageData, HashPageOpaqueData, LH_BITMAP_PAGE, LH_BUCKET_PAGE, LH_META_PAGE, LH_OVERFLOW_PAGE, LH_PAGE_TYPE, LH_UNUSED_PAGE } from '../../include/access/hash.ts';
import { IndexTupleData } from '../../include/access/itup.ts';
import { MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { InvalidBlockNumber, MaxBlockNumber } from '../../include/storage/block.ts';
import { BufferGetPage } from '../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageGetPageSize, PageGetSpecialSize, PageIsNew, PageValidateSpecialPointer } from '../../include/storage/bufpage.inline.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { FirstOffsetNumber } from '../../include/storage/off.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, arrAt, elemAt, newArray, padArray, struct } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt64, DatumGetObjectId, DatumGetPointer, Float8GetDatum, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { get_page_from_raw } from './rawpage.ts';
import type { Bucket } from '../../include/access/hash.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { ItemIdData } from '../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** structure for single hash page statistics */
export class HashPageStat extends Struct {
  live_items: number = 0;
  dead_items: number = 0;
  page_size: number = 0;
  free_size: number = 0;
  hasho_prevblkno: BlockNumber = 0;
  hasho_nextblkno: BlockNumber = 0;
  hasho_bucket: Bucket = 0;
  hasho_flag: number = 0;
  hasho_page_id: number = 0;
  $copy(s: any): void { this.live_items = s.live_items; this.dead_items = s.dead_items; this.page_size = s.page_size; this.free_size = s.free_size; this.hasho_prevblkno = s.hasho_prevblkno; this.hasho_nextblkno = s.hasho_nextblkno; this.hasho_bucket = s.hasho_bucket; this.hasho_flag = s.hasho_flag; this.hasho_page_id = s.hasho_page_id; }
  $clear(): void { this.live_items = 0; this.dead_items = 0; this.page_size = 0; this.free_size = 0; this.hasho_prevblkno = 0; this.hasho_nextblkno = 0; this.hasho_bucket = 0; this.hasho_flag = 0; this.hasho_page_id = 0; }
  static at(p: HashPageStat, i: number): HashPageStat { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["live_items", 0, "i32", 0], ["dead_items", 4, "i32", 0], ["page_size", 8, "i32", 0], ["free_size", 12, "i32", 0], ["hasho_prevblkno", 16, "u32", 0], ["hasho_nextblkno", 20, "u32", 0], ["hasho_bucket", 24, "u32", 0], ["hasho_flag", 28, "u16", 0], ["hasho_page_id", 30, "u16", 0]];
}

/** cross-call data structure for SRF */
export class user_args extends Struct {
  page: Ptr = null;
  offset: OffsetNumber = 0;
  $copy(s: any): void { this.page = s.page; this.offset = s.offset; }
  $clear(): void { this.page = null; this.offset = 0; }
  static at(p: user_args, i: number): user_args { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["page", 0, "ptr", 0], ["offset", 8, "u16", 0]];
}

/** For error reports. */
const $c = 'hashfuncs.c';

let pg_finfo_hash_page_type$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hash_page_type(): Pg_finfo_record {
  return pg_finfo_hash_page_type$my_finfo;
}

let pg_finfo_hash_page_stats$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hash_page_stats(): Pg_finfo_record {
  return pg_finfo_hash_page_stats$my_finfo;
}

let pg_finfo_hash_page_items$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hash_page_items(): Pg_finfo_record {
  return pg_finfo_hash_page_items$my_finfo;
}

let pg_finfo_hash_bitmap_info$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hash_bitmap_info(): Pg_finfo_record {
  return pg_finfo_hash_bitmap_info$my_finfo;
}

let pg_finfo_hash_metapage_info$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hash_metapage_info(): Pg_finfo_record {
  return pg_finfo_hash_metapage_info$my_finfo;
}

// structure for single hash page statistics

// opaque data

/**
 * Verify that the given bytea contains a HASH page, or die in the attempt.
 * A pointer to a palloc'd, properly aligned copy of the page is returned.
 */
export function verify_hash_page(raw_page: Ptr, flags: number): Ptr {
  const page: Ptr = get_page_from_raw(raw_page);
  let pagetype: number = LH_UNUSED_PAGE;
  // Treat new pages as unused.
  if (!PageIsNew(page)) {
    let pageopaque: HashPageOpaqueData = null;
    if (PageGetSpecialSize(page) !== 16) {
      throw ereport(21, $c, 70, 'verify_hash_page')(errcode(50856066), errmsg("input page is not a valid %s page", "hash"), errdetail("Expected special size %d, got %d.", 16, PageGetSpecialSize(page)));
    }
    pageopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    if (pageopaque.hasho_page_id !== HASHO_PAGE_ID) {
      throw ereport(21, $c, 79, 'verify_hash_page')(errcode(50856066), errmsg("input page is not a valid %s page", "hash"), errdetail("Expected %08x, got %08x.", 0xff80, pageopaque.hasho_page_id));
    }
    pagetype = pageopaque.hasho_flag & LH_PAGE_TYPE;
  }
  // Check that page type is sane.
  if (pagetype !== LH_OVERFLOW_PAGE && pagetype !== LH_BUCKET_PAGE && pagetype !== LH_BITMAP_PAGE && pagetype !== LH_META_PAGE && pagetype !== LH_UNUSED_PAGE) {
    throw ereport(21, $c, 92, 'verify_hash_page')(errcode(50856066), errmsg("invalid hash page type %08x", pagetype));
  }
  // If requested, verify page type.
  if (flags !== 0 && (pagetype & flags) === 0) {
    switch (flags) {
      case LH_META_PAGE:
        throw ereport(21, $c, 102, 'verify_hash_page')(errcode(50856066), errmsg("page is not a hash meta page"));
        break;
      case LH_BUCKET_PAGE | LH_OVERFLOW_PAGE:
        throw ereport(21, $c, 107, 'verify_hash_page')(errcode(50856066), errmsg("page is not a hash bucket or overflow page"));
        break;
      case LH_OVERFLOW_PAGE:
        throw ereport(21, $c, 112, 'verify_hash_page')(errcode(50856066), errmsg("page is not a hash overflow page"));
        break;
      default:
        throw elog(21, $c, 117, 'verify_hash_page')("hash page of type %08x not in mask %08x", pagetype, flags);
        break;
    }
  }
  // If it is the metapage, also verify magic number and version.
  if (pagetype === LH_META_PAGE) {
    const metap: HashMetaPageData = HashMetaPageData.of(PageGetContents(page));
    if (metap.hashm_magic !== HASH_MAGIC) {
      throw ereport(21, $c, 132, 'verify_hash_page')(errcode(33557032), errmsg("invalid magic number for metadata"), errdetail("Expected 0x%08x, got 0x%08x.", 0x6440640, metap.hashm_magic));
    }
    if (metap.hashm_version !== HASH_VERSION) {
      throw ereport(21, $c, 139, 'verify_hash_page')(errcode(33557032), errmsg("invalid version for metadata"), errdetail("Expected %d, got %d.", 4, metap.hashm_version));
    }
  }
  return page;
}

/**
 * GetHashPageStatistics()
 *
 * Collect statistics of single hash page
 */
export function GetHashPageStatistics(page: Ptr, stat: HashPageStat): void {
  const maxoff: OffsetNumber = PageGetMaxOffsetNumber(page);
  const opaque: HashPageOpaqueData = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  let off: number = 0;
  stat.dead_items = stat.live_items = 0;
  stat.page_size = PageGetPageSize(page) | 0;
  // hash page opaque data
  stat.hasho_prevblkno = opaque.hasho_prevblkno;
  stat.hasho_nextblkno = opaque.hasho_nextblkno;
  stat.hasho_bucket = opaque.hasho_bucket;
  stat.hasho_flag = opaque.hasho_flag;
  stat.hasho_page_id = opaque.hasho_page_id;
  // count live and dead tuples, and free space
  for (off = FirstOffsetNumber; off <= maxoff; off++) {
    const id: ItemIdData = PageGetItemId(page, off & 0xffff);
    if (!((id.lp_flags | 0) === 3)) {
      stat.live_items++;
    } else {
      stat.dead_items++;
    }
  }
  stat.free_size = PageGetFreeSpace(page) | 0;
}

/**
 * hash_page_type()
 *
 * Usage: SELECT hash_page_type(get_raw_page('con_hash_index', 1));
 */
export function hash_page_type(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let page: Ptr = null;
  let opaque: HashPageOpaqueData = null;
  let pagetype: number = 0;
  let type: Ptr = null;
  if (!superuser()) {
    throw ereport(21, $c, 201, 'hash_page_type')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  page = verify_hash_page(raw_page, 0);
  if (PageIsNew(page)) {
    type = $("unused");
  } else {
    opaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    // page type (flags)
    pagetype = opaque.hasho_flag & LH_PAGE_TYPE;
    if (pagetype === LH_META_PAGE) {
      type = $("metapage");
    } else if (pagetype === LH_OVERFLOW_PAGE) {
      type = $("overflow");
    } else if (pagetype === LH_BUCKET_PAGE) {
      type = $("bucket");
    } else if (pagetype === LH_BITMAP_PAGE) {
      type = $("bitmap");
    } else {
      type = $("unused");
    }
  }
  return cstring_to_text(type) ?? 0;
}

/**
 * hash_page_stats()
 *
 * Usage: SELECT * FROM hash_page_stats(get_raw_page('con_hash_index', 1));
 */
export function hash_page_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let page: Ptr = null;
  let j: number = 0;
  let tuple: HeapTupleData = null;
  const tupleDesc = [null] as Arr<TupleDescData>;
  if (!superuser()) {
    throw ereport(21, $c, 249, 'hash_page_stats')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  page = verify_hash_page(raw_page, LH_BUCKET_PAGE | LH_OVERFLOW_PAGE);
  const stat = new HashPageStat();
  // keep compiler quiet
  stat.hasho_prevblkno = stat.hasho_nextblkno = InvalidBlockNumber;
  stat.hasho_flag = stat.hasho_page_id = (stat.free_size = 0) & 0xffff;
  GetHashPageStatistics(page, stat);
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupleDesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 263, 'hash_page_stats')("return type must be a row type");
  }
  tupleDesc[0] = BlessTupleDesc(tupleDesc[0]);
  j = 0;
  const values = newArray<Datum>(9, 0);
  values[j++] = Int32GetDatum(stat.live_items);
  values[j++] = Int32GetDatum(stat.dead_items);
  values[j++] = Int32GetDatum(stat.page_size);
  values[j++] = Int32GetDatum(stat.free_size);
  values[j++] = Int64GetDatum(BigInt(stat.hasho_prevblkno));
  values[j++] = Int64GetDatum(BigInt(stat.hasho_nextblkno));
  values[j++] = Int64GetDatum(BigInt(stat.hasho_bucket));
  values[j++] = Int32GetDatum(stat.hasho_flag);
  values[j++] = Int32GetDatum(stat.hasho_page_id);
  const nulls = padArray(newArray(9, false), [false]);
  tuple = heap_form_tuple(tupleDesc[0], values, nulls);
  return HeapTupleGetDatum(tuple);
}

// cross-call data structure for SRF

/**
 * hash_page_items()
 *
 * Get IndexTupleData set in a hash page
 *
 * Usage: SELECT * FROM hash_page_items(get_raw_page('con_hash_index', 1));
 */
export function hash_page_items(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let page: Ptr = null;
  let result: Datum = 0;
  let hashkey: number = 0;
  let tuple: HeapTupleData = null;
  let fctx: FuncCallContext = null;
  let mctx: MemoryContextData = null;
  let uargs: user_args = null;
  if (!superuser()) {
    throw ereport(21, $c, 314, 'hash_page_items')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  if (fcinfo.flinfo.fn_extra === null) {
    const tupleDesc = [null] as Arr<TupleDescData>;
    fctx = init_MultiFuncCall(fcinfo);
    mctx = MemoryContextSwitchTo(fctx.multi_call_memory_ctx);
    page = verify_hash_page(raw_page, LH_BUCKET_PAGE | LH_OVERFLOW_PAGE);
    uargs = new user_args();
    uargs.page = page;
    uargs.offset = FirstOffsetNumber;
    fctx.max_calls = BigInt(PageGetMaxOffsetNumber(uargs.page));
    // Build a tuple descriptor for our result type
    if (get_call_result_type(fcinfo, null, tupleDesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 338, 'hash_page_items')("return type must be a row type");
    }
    tupleDesc[0] = BlessTupleDesc(tupleDesc[0]);
    fctx.attinmeta = TupleDescGetAttInMetadata(tupleDesc[0]);
    fctx.user_fctx = uargs;
    MemoryContextSwitchTo(mctx);
  }
  fctx = per_MultiFuncCall(fcinfo);
  uargs = fctx.user_fctx;
  if (fctx.call_cntr < fctx.max_calls) {
    let id: ItemIdData = null;
    let itup: IndexTupleData = null;
    let j: number = 0;
    id = PageGetItemId(uargs.page, uargs.offset);
    if (id === null) {
      throw elog(21, $c, 360, 'hash_page_items')("invalid ItemId");
    }
    itup = IndexTupleData.of(PageGetItem(uargs.page, id));
    j = 0;
    const values = newArray<Datum>(3, 0);
    values[j++] = Int32GetDatum(uargs.offset);
    values[j++] = itup ?? 0;
    hashkey = _hash_get_indextuple_hashkey(itup);
    values[j] = Int64GetDatum(BigInt(hashkey));
    const nulls = padArray(newArray(3, false), [false]);
    tuple = heap_form_tuple(fctx.attinmeta.tupdesc, values, nulls);
    result = HeapTupleGetDatum(tuple);
    uargs.offset = uargs.offset + 1 & 0xffff;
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

/**
 * hash_bitmap_info()
 *
 * Get bitmap information for a particular overflow page
 *
 * Usage: SELECT * FROM hash_bitmap_info('con_hash_index'::regclass, 5);
 */
export function hash_bitmap_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const indexRelid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const ovflblkno: bigint = DatumGetInt64(fcinfo.args[1].value);
  let metap: HashMetaPageData = null;
  let metabuf: Buffer = 0;
  let mapbuf: Buffer = 0;
  let bitmapblkno: BlockNumber = 0;
  let mappage: Ptr = null;
  let bit: boolean = false;
  const tupleDesc = [null] as Arr<TupleDescData>;
  let indexRel: RelationData = null;
  let ovflbitno: number = 0;
  let bitmappage: number = 0;
  let bitmapbit: number = 0;
  let tuple: HeapTupleData = null;
  let i: number = 0;
  let j: number = 0;
  let freep: Arr<number> = null;
  if (!superuser()) {
    throw ereport(21, $c, 414, 'hash_bitmap_info')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  // This uses relation_open() and not index_open().  The latter allows
  // partitioned indexes, and these are forbidden here.
  indexRel = relation_open(indexRelid, AccessShareLock);
  if (indexRel.rd_rel.relkind !== 105 /* 'i' */ || indexRel.rd_rel.relam !== 405) {
    throw ereport(21, $c, 425, 'hash_bitmap_info')(errcode(151027844), errmsg("\"%s\" is not a %s index", indexRel.rd_rel.relname.data, "hash"));
  }
  if (indexRel.rd_rel.relpersistence === 116 /* 't' */ && !indexRel.rd_islocaltemp) {
    throw ereport(21, $c, 431, 'hash_bitmap_info')(errcode(1088), errmsg("cannot access temporary tables of other sessions"));
  }
  if (ovflblkno < 0n || ovflblkno > 4294967294n) {
    throw ereport(21, $c, 436, 'hash_bitmap_info')(errcode(50856066), errmsg("invalid block number"));
  }
  if (ovflblkno >= BigInt(RelationGetNumberOfBlocksInFork(indexRel, MAIN_FORKNUM))) {
    throw ereport(21, $c, 441, 'hash_bitmap_info')(errcode(50856066), errmsg("block number %ld is out of range for relation \"%s\"", ovflblkno, indexRel.rd_rel.relname.data));
  }
  // Read the metapage so we can determine which bitmap page to use
  metabuf = _hash_getbuf(indexRel, HASH_METAPAGE, HASH_READ, LH_META_PAGE);
  metap = HashMetaPageData.of(PageGetContents(BufferGetPage(metabuf)));
  // Reject attempt to read the bit for a metapage or bitmap page; this is
  // only meaningful for overflow pages.
  if (ovflblkno === 0n) {
    throw ereport(21, $c, 455, 'hash_bitmap_info')(errcode(50856066), errmsg("invalid overflow block number %u", Number(BigInt.asUintN(32, ovflblkno))));
  }
  for (i = 0; i >>> 0 < metap.hashm_nmaps; i++) {
    if (BigInt(metap.hashm_mapp$at(i)) === ovflblkno) {
      throw ereport(21, $c, 461, 'hash_bitmap_info')(errcode(50856066), errmsg("invalid overflow block number %u", Number(BigInt.asUintN(32, ovflblkno))));
    }
  }
  // Identify overflow bit number.  This will error out for primary bucket
  // pages, and we've already rejected the metapage and bitmap pages above.
  ovflbitno = _hash_ovflblkno_to_bitno(metap, Number(BigInt.asUintN(32, ovflblkno)));
  bitmappage = ovflbitno >>> metap.hashm_bmshift | 0;
  bitmapbit = (ovflbitno & (metap.hashm_bmsize << 3) - 1 >>> 0) >>> 0 | 0;
  if (bitmappage >>> 0 >= metap.hashm_nmaps) {
    throw ereport(21, $c, 476, 'hash_bitmap_info')(errcode(50856066), errmsg("invalid overflow block number %u", Number(BigInt.asUintN(32, ovflblkno))));
  }
  bitmapblkno = metap.hashm_mapp$at(bitmappage);
  _hash_relbuf(indexRel, metabuf);
  // Check the status of bitmap bit for overflow page
  mapbuf = _hash_getbuf(indexRel, bitmapblkno, HASH_READ, LH_BITMAP_PAGE);
  mappage = BufferGetPage(mapbuf);
  freep = arrAt(PageGetContents(mappage), "u32");
  bit = (freep[Math.trunc(bitmapbit / 32)] & 1 << bitmapbit % 32 >>> 0) >>> 0 !== 0;
  _hash_relbuf(indexRel, mapbuf);
  relation_close(indexRel, AccessShareLock);
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupleDesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 497, 'hash_bitmap_info')("return type must be a row type");
  }
  tupleDesc[0] = BlessTupleDesc(tupleDesc[0]);
  j = 0;
  const values = newArray<Datum>(3, 0);
  values[j++] = Int64GetDatum(BigInt(bitmapblkno));
  values[j++] = Int32GetDatum(bitmapbit);
  values[j++] = BoolGetDatum(bit);
  const nulls = padArray(newArray(3, false), [false]);
  tuple = heap_form_tuple(tupleDesc[0], values, nulls);
  return HeapTupleGetDatum(tuple);
}

/**
 * hash_metapage_info()
 *
 * Get the meta-page information for a hash index
 *
 * Usage: SELECT * FROM hash_metapage_info(get_raw_page('con_hash_index', 0))
 */
export function hash_metapage_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  let page: Ptr = null;
  let metad: HashMetaPageData = null;
  const tupleDesc = [null] as Arr<TupleDescData>;
  let tuple: HeapTupleData = null;
  let i: number = 0;
  let j: number = 0;
  if (!superuser()) {
    throw ereport(21, $c, 534, 'hash_metapage_info')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  page = verify_hash_page(raw_page, LH_META_PAGE);
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupleDesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 542, 'hash_metapage_info')("return type must be a row type");
  }
  tupleDesc[0] = BlessTupleDesc(tupleDesc[0]);
  metad = HashMetaPageData.of(PageGetContents(page));
  j = 0;
  const values = newArray<Datum>(16, 0);
  values[j++] = Int64GetDatum(BigInt(metad.hashm_magic));
  values[j++] = Int64GetDatum(BigInt(metad.hashm_version));
  values[j++] = Float8GetDatum(metad.hashm_ntuples);
  values[j++] = Int32GetDatum(metad.hashm_ffactor);
  values[j++] = Int32GetDatum(metad.hashm_bsize);
  values[j++] = Int32GetDatum(metad.hashm_bmsize);
  values[j++] = Int32GetDatum(metad.hashm_bmshift);
  values[j++] = Int64GetDatum(BigInt(metad.hashm_maxbucket));
  values[j++] = Int64GetDatum(BigInt(metad.hashm_highmask));
  values[j++] = Int64GetDatum(BigInt(metad.hashm_lowmask));
  values[j++] = Int64GetDatum(BigInt(metad.hashm_ovflpoint));
  values[j++] = Int64GetDatum(BigInt(metad.hashm_firstfree));
  values[j++] = Int64GetDatum(BigInt(metad.hashm_nmaps));
  values[j++] = ObjectIdGetDatum(metad.hashm_procid);
  const spares = newArray<Datum>(98, 0);
  for (i = 0; i < HASH_MAX_SPLITPOINTS; i++) {
    spares[i] = Int64GetDatum(BigInt(metad.hashm_spares$at(i)));
  }
  values[j++] = construct_array_builtin(spares, 98, 20) ?? 0;
  const mapp = newArray<Datum>(1024, 0);
  for (i = 0; i < HASH_MAX_BITMAPS; i++) {
    mapp[i] = Int64GetDatum(BigInt(metad.hashm_mapp$at(i)));
  }
  values[j++] = construct_array_builtin(mapp, 1024, 20) ?? 0;
  const nulls = padArray(newArray(16, false), [false]);
  tuple = heap_form_tuple(tupleDesc[0], values, nulls);
  return HeapTupleGetDatum(tuple);
}
