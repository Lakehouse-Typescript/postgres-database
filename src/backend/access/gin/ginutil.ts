// ginutil.c
//   Utility routines for the Postgres inverted index access method.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/ginutil.c
import { build_reloptions } from '../common/reloptions.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry, TupleDescInitEntryCollation } from '../common/tupdesc.ts';
import { gingetbitmap } from './ginget.ts';
import { ginbuild, ginbuildempty, gininsert } from './gininsert.ts';
import { ginbeginscan, ginendscan, ginrescan } from './ginscan.ts';
import { GinPageIsRecyclable, ginbulkdelete, ginvacuumcleanup } from './ginvacuum.ts';
import { ginadjustmembers, ginvalidate } from './ginvalidate.ts';
import { index_getprocid, index_getprocinfo } from '../index/indexam.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { ConditionalLockBuffer, ExtendBufferedRel, MarkBufferDirty, ReadBuffer, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { GetFreeIndexPage } from '../../storage/freespace/indexfsm.ts';
import { PageInit } from '../../storage/page/bufpage.ts';
import { format_type_be } from '../../utils/adt/format_type.ts';
import { gincostestimate } from '../../utils/adt/selfuncs.ts';
import { lookup_type_cache } from '../../utils/cache/typcache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { FunctionCall2Coll, FunctionCall3Coll, fmgr_info_copy } from '../../utils/fmgr/fmgr.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { CurrentMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { IndexAmRoutine } from '../../../include/access/amapi.ts';
import { GINNProcs, GIN_COMPARE_PARTIAL_PROC, GIN_COMPARE_PROC, GIN_CONSISTENT_PROC, GIN_EXTRACTQUERY_PROC, GIN_EXTRACTVALUE_PROC, GIN_OPTIONS_PROC, GIN_TRICONSISTENT_PROC, PROGRESS_GIN_PHASE_INDEXBUILD_TABLESCAN, PROGRESS_GIN_PHASE_MERGE_1, PROGRESS_GIN_PHASE_MERGE_2, PROGRESS_GIN_PHASE_PERFORMSORT_1, PROGRESS_GIN_PHASE_PERFORMSORT_2 } from '../../../include/access/gin.ts';
import { GIN_EXCLUSIVE, GIN_SHARE, GIN_UNLOCK, GinOptions, GinState } from '../../../include/access/gin_private.ts';
import { GIN_CAT_EMPTY_ITEM, GIN_CAT_NORM_KEY, GIN_CAT_NULL_ITEM, GIN_CAT_NULL_KEY, GIN_CURRENT_VERSION, GIN_META, GIN_METAPAGE_BLKNO, GinMetaPageData, GinPageOpaqueData } from '../../../include/access/ginblock.ts';
import { XLOG_GIN_UPDATE_META_PAGE, ginxlogUpdateMeta } from '../../../include/access/ginxlog.ts';
import { IndexInfoFindDataOffset, index_getattr } from '../../../include/access/itup.inline.ts';
import { RELOPT_KIND_GIN, RELOPT_TYPE_BOOL, RELOPT_TYPE_INT, relopt_parse_elt } from '../../../include/access/reloptions.ts';
import { RM_GIN_ID } from '../../../include/access/rmgr.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD, REGBUF_WILL_INIT } from '../../../include/access/xloginsert.ts';
import { DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { INT2OID } from '../../../include/catalog/pg_type_d.ts';
import { PROGRESS_CREATEIDX_SUBPHASE_INITIALIZE } from '../../../include/commands/progress.ts';
import { VACUUM_OPTION_PARALLEL_BULKDEL, VACUUM_OPTION_PARALLEL_CLEANUP } from '../../../include/commands/vacuum.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { T_IndexAmRoutine } from '../../../include/nodes/nodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BufferManagerRelation, EB_LOCK_FIRST } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferGetPageSize, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { TYPECACHE_CMP_PROC_FINFO } from '../../../include/utils/typcache.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, arrDiff, elemAt, firstOf, memcpy, newArray, setPlain, sizeof, struct, structArray, subArr, toInt16 } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, DatumGetUInt16 } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { palloc, palloc0_mul } from '../../../runtime/memory.ts';
import { qsort_arg, qunique_arg } from '../../../runtime/sort.ts';
import type { GinStatsData } from '../../../include/access/gin.ts';
import type { IndexTupleData } from '../../../include/access/itup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { FmgrInfo, FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

export const ST_POINTER_STEP = 1;

/**
 * Support for sorting key datums and detecting duplicates in
 * ginExtractEntries
 */
export class cmpEntriesArg extends Struct {
  cmpDatumFunc: FmgrInfo = null;
  collation: Oid = 0;
  haveDups: boolean = false;
  $copy(s: any): void { this.cmpDatumFunc = s.cmpDatumFunc; this.collation = s.collation; this.haveDups = s.haveDups; }
  $clear(): void { this.cmpDatumFunc = null; this.collation = 0; this.haveDups = false; }
  static at(p: cmpEntriesArg, i: number): cmpEntriesArg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cmpDatumFunc", 0, "ptr", 0], ["collation", 8, "u32", 0], ["haveDups", 12, "bool", 0]];
}

/** For error reports. */
const $c = 'ginutil.c';

export function qsort_arg_entries_med3(a: Arr<Datum>, b: Arr<Datum>, c: Arr<Datum>, arg: cmpEntriesArg): Arr<Datum> {
  return cmpEntries(a, b, arg) < 0 ? cmpEntries(b, c, arg) < 0 ? b : cmpEntries(a, c, arg) < 0 ? c : a : cmpEntries(b, c, arg) > 0 ? b : cmpEntries(a, c, arg) < 0 ? a : c;
}

export function qsort_arg_entries_swap(a: Arr<Datum>, b: Arr<Datum>): void {
  const tmp: Datum = a[0];
  a[0] = b[0];
  b[0] = tmp;
}

export function qsort_arg_entries_swapn(a: Arr<Datum>, b: Arr<Datum>, n: number): void {
  for (let i: number = 0; i < n; ++i) {
    qsort_arg_entries_swap(subArr(a, i), subArr(b, i));
  }
}

export function qsort_arg_entries(data: Arr<Datum>, n: number, arg: cmpEntriesArg): void {
  qsort_arg(data, n, 8, cmpEntries, arg);
}

/**
 * GIN handler function: return IndexAmRoutine with access method parameters
 * and callbacks.
 */
let ginhandler$amroutine: IndexAmRoutine = struct(IndexAmRoutine, { type: T_IndexAmRoutine, amstrategies: 0, amsupport: GINNProcs, amoptsprocnum: GIN_OPTIONS_PROC, amcanorder: false, amcanorderbyop: false, amcanhash: false, amconsistentequality: false, amconsistentordering: false, amcanbackward: false, amcanunique: false, amcanmulticol: true, amoptionalkey: true, amsearcharray: false, amsearchnulls: false, amstorage: true, amclusterable: false, ampredlocks: true, amcanparallel: false, amcanbuildparallel: true, amcaninclude: false, amusemaintenanceworkmem: true, amsummarizing: false, amparallelvacuumoptions: VACUUM_OPTION_PARALLEL_BULKDEL | VACUUM_OPTION_PARALLEL_CLEANUP, amkeytype: InvalidOid, ambuild: ginbuild, ambuildempty: ginbuildempty, aminsert: gininsert, aminsertcleanup: null, ambulkdelete: ginbulkdelete, amvacuumcleanup: ginvacuumcleanup, amcanreturn: null, amcostestimate: gincostestimate, amgettreeheight: null, amoptions: ginoptions, amproperty: null, ambuildphasename: ginbuildphasename, amvalidate: ginvalidate, amadjustmembers: ginadjustmembers, ambeginscan: ginbeginscan, amrescan: ginrescan, amgettuple: null, amgetbitmap: gingetbitmap, amendscan: ginendscan, ammarkpos: null, amrestrpos: null, amestimateparallelscan: null, aminitparallelscan: null, amparallelrescan: null });

export function ginhandler(fcinfo: FunctionCallInfoBaseData): Datum {
  return ginhandler$amroutine ?? 0;
}

/**
 * initGinState: fill in an empty GinState struct to describe the index
 *
 * Note: assorted subsidiary data is allocated in the CurrentMemoryContext.
 */
export function initGinState(state_: GinState, index: RelationData): void {
  const origTupdesc: TupleDescData = index.rd_att;
  let i: number = 0;
  state_.$zero();
  state_.index = index;
  state_.oneCol = origTupdesc.natts === 1;
  state_.origTupdesc = origTupdesc;
  for (i = 0; i < origTupdesc.natts; i++) {
    const attr: FormData_pg_attribute = TupleDescAttr(origTupdesc, i);
    if (state_.oneCol) {
      state_.tupdesc[i] = state_.origTupdesc;
    } else {
      state_.tupdesc[i] = CreateTemplateTupleDesc(2);
      TupleDescInitEntry(state_.tupdesc[i], 1, null, INT2OID, -1, 0);
      TupleDescInitEntry(state_.tupdesc[i], 2, null, attr.atttypid, attr.atttypmod, attr.attndims);
      TupleDescInitEntryCollation(state_.tupdesc[i], 2, attr.attcollation);
      TupleDescFinalize(state_.tupdesc[i]);
    }
    // If the compare proc isn't specified in the opclass definition, look
    // up the index key type's default btree comparator.
    if (index_getprocid(index, toInt16(i + 1), GIN_COMPARE_PROC) !== InvalidOid) {
      fmgr_info_copy(state_.compareFn[i], index_getprocinfo(index, toInt16(i + 1), GIN_COMPARE_PROC), CurrentMemoryContext);
    } else {
      let typentry: TypeCacheEntry = null;
      typentry = lookup_type_cache(attr.atttypid, TYPECACHE_CMP_PROC_FINFO);
      if (typentry.cmp_proc_finfo.fn_oid === 0) {
        throw ereport(21, $c, 153, 'initGinState')(errcode(52461700), errmsg("could not identify a comparison function for type %s", format_type_be(attr.atttypid)));
      }
      fmgr_info_copy(state_.compareFn[i], typentry.cmp_proc_finfo, CurrentMemoryContext);
    }
    // Opclass must always provide extract procs
    fmgr_info_copy(state_.extractValueFn[i], index_getprocinfo(index, toInt16(i + 1), GIN_EXTRACTVALUE_PROC), CurrentMemoryContext);
    fmgr_info_copy(state_.extractQueryFn[i], index_getprocinfo(index, toInt16(i + 1), GIN_EXTRACTQUERY_PROC), CurrentMemoryContext);
    // Check opclass capability to do tri-state or binary logic consistent
    // check.
    if (index_getprocid(index, toInt16(i + 1), GIN_TRICONSISTENT_PROC) !== InvalidOid) {
      fmgr_info_copy(state_.triConsistentFn[i], index_getprocinfo(index, toInt16(i + 1), GIN_TRICONSISTENT_PROC), CurrentMemoryContext);
    }
    if (index_getprocid(index, toInt16(i + 1), GIN_CONSISTENT_PROC) !== InvalidOid) {
      fmgr_info_copy(state_.consistentFn[i], index_getprocinfo(index, toInt16(i + 1), GIN_CONSISTENT_PROC), CurrentMemoryContext);
    }
    if (state_.consistentFn[i].fn_oid === InvalidOid && state_.triConsistentFn[i].fn_oid === InvalidOid) {
      throw elog(21, $c, 191, 'initGinState')("missing GIN support function (%d or %d) for attribute %d of index \"%s\"", 4, 6, i + 1, index.rd_rel.relname.data);
    }
    // Check opclass capability to do partial match.
    if (index_getprocid(index, toInt16(i + 1), GIN_COMPARE_PARTIAL_PROC) !== InvalidOid) {
      fmgr_info_copy(state_.comparePartialFn[i], index_getprocinfo(index, toInt16(i + 1), GIN_COMPARE_PARTIAL_PROC), CurrentMemoryContext);
      state_.canPartialMatch[i] = true;
    } else {
      state_.canPartialMatch[i] = false;
    }
    // If the index column has a specified collation, we should honor that
    // while doing comparisons.  However, we may have a collatable storage
    // type for a noncollatable indexed data type (for instance, hstore
    // uses text index entries).  If there's no index collation then
    // specify default collation in case the support functions need
    // collation.  This is harmless if the support functions don't care
    // about collation, so we just do it unconditionally.  (We could
    // alternatively call get_typcollation, but that seems like expensive
    // overkill --- there aren't going to be any cases where a GIN storage
    // type has a nondefault collation.)
    if (index.rd_indcollation[i] !== 0) {
      state_.supportCollation[i] = index.rd_indcollation[i];
    } else {
      state_.supportCollation[i] = DEFAULT_COLLATION_OID;
    }
  }
}

/** Extract attribute (column) number of stored entry from GIN tuple */
export function gintuple_get_attrnum(ginstate: GinState, tuple: IndexTupleData): OffsetNumber {
  let colN: OffsetNumber = 0;
  if (ginstate.oneCol) {
    // column number is not stored explicitly
    colN = FirstOffsetNumber;
  } else {
    let res: Datum = 0;
    const isnull = [false];
    // First attribute is always int16, so we can safely use any tuple
    // descriptor to obtain first attribute of tuple
    res = index_getattr(tuple, FirstOffsetNumber, ginstate.tupdesc[0], isnull);
    colN = DatumGetUInt16(res);
  }
  return colN;
}

/** Extract stored datum (and possible null category) from GIN tuple */
export function gintuple_get_key(ginstate: GinState, tuple: IndexTupleData, category: Ptr): Datum {
  let res: Datum = 0;
  const isnull = [false];
  if (ginstate.oneCol) {
    // Single column index doesn't store attribute numbers in tuples
    res = index_getattr(tuple, FirstOffsetNumber, ginstate.origTupdesc, isnull);
  } else {
    // Since the datum type depends on which index column it's from, we
    // must be careful to use the right tuple descriptor here.
    const colN: OffsetNumber = gintuple_get_attrnum(ginstate, tuple);
    res = index_getattr(tuple, 2, ginstate.tupdesc[colN - 1], isnull);
  }
  if (isnull[0]) {
    category.$m.i8[category.$o] = tuple.$add(IndexInfoFindDataOffset(tuple.t_info) + (ginstate.oneCol ? 0 : 2)).$i8(0);
  } else {
    category.$m.i8[category.$o] = GIN_CAT_NORM_KEY;
  }
  return res;
}

/**
 * Allocate a new page (either by recycling, or by extending the index file)
 * The returned buffer is already pinned and exclusive-locked
 * Caller is responsible for initializing the page by calling GinInitBuffer
 */
export function GinNewBuffer(index: RelationData): Buffer {
  let buffer: Buffer = 0;
  // First, try to get a page from FSM
  for (;;) {
    const blkno: BlockNumber = GetFreeIndexPage(index);
    if (blkno === InvalidBlockNumber) {
      break;
    }
    buffer = ReadBuffer(index, blkno);
    // We have to guard against the possibility that someone else already
    // recycled this page; the buffer may be locked if so.
    if (ConditionalLockBuffer(buffer)) {
      if (GinPageIsRecyclable(BufferGetPage(buffer))) {
        return buffer; // OK to use
      }
      LockBuffer(buffer, GIN_UNLOCK);
    }
    // Can't use it, so release buffer and try again
    ReleaseBuffer(buffer);
  }
  // Must extend the file
  buffer = ExtendBufferedRel(struct(BufferManagerRelation, { rel: index }), MAIN_FORKNUM, null, EB_LOCK_FIRST);
  return buffer;
}

export function GinInitPage(page: Ptr, f: number, pageSize: number): void {
  let opaque: GinPageOpaqueData = null;
  PageInit(page, pageSize, GinPageOpaqueData.$size);
  opaque = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  opaque.flags = f & 0xffff;
  opaque.rightlink = InvalidBlockNumber;
}

export function GinInitBuffer(b: Buffer, f: number): void {
  GinInitPage(BufferGetPage(b), f, BufferGetPageSize(b));
}

export function GinInitMetabuffer(b: Buffer): void {
  let metadata: GinMetaPageData = null;
  const page: Ptr = BufferGetPage(b);
  GinInitPage(page, GIN_META, BufferGetPageSize(b));
  metadata = GinMetaPageData.of(PageGetContents(page));
  metadata.head = metadata.tail = InvalidBlockNumber;
  metadata.tailFreeSize = 0;
  metadata.nPendingPages = 0;
  metadata.nPendingHeapTuples = 0n;
  metadata.nTotalPages = 0;
  metadata.nEntryPages = 0;
  metadata.nDataPages = 0;
  metadata.nEntries = 0n;
  metadata.ginVersion = GIN_CURRENT_VERSION;
  // Set pd_lower just past the end of the metadata.  This is essential,
  // because without doing so, metadata will be lost if xlog.c compresses
  // the page.
  PageHeaderData.of(page).pd_lower = metadata.$add(GinMetaPageData.$size).$o - page.$o & 0xffff;
}

/**
 * Support for sorting key datums and detecting duplicates in
 * ginExtractEntries
 */
export function cmpEntries(a: any, b: any, arg: any): number {
  const aa: Arr<Datum> = a;
  const bb: Arr<Datum> = b;
  const data: cmpEntriesArg = arg;
  let res: number = 0;
  res = DatumGetInt32(FunctionCall2Coll(data.cmpDatumFunc, data.collation, aa[0], bb[0]));
  // Detect if we have any duplicates.  If there are equal keys, qsort must
  // compare them at some point, else it wouldn't know whether one should go
  // before or after the other.
  if (res === 0) {
    data.haveDups = true;
  }
  return res;
}

/**
 * Extract the index key values from an indexable item
 *
 * The resulting key values are sorted, and any duplicates are removed.
 * This avoids generating redundant index entries.
 */
export function ginExtractEntries(ginstate: GinState, attnum: OffsetNumber, value: Datum, isNull: boolean, nentries_p: Arr<number>, categories_p: Arr<Ptr>): Arr<Datum> {
  let entries: Arr<Datum> = null;
  const nullFlags = [null] as Arr<Arr<boolean>>;
  let categories: Ptr = null;
  let hasNull: boolean = false;
  const nentries = [0];
  // We don't call the extractValueFn on a null item.  Instead generate a
  // placeholder.
  if (isNull) {
    nentries_p[0] = 1;
    entries = newArray<Datum>(1, 0);
    entries[0] = 0;
    categories_p[0] = palloc(1);
    categories_p[0].$put(0, GIN_CAT_NULL_ITEM);
    return entries;
  }
  // OK, call the opclass's extractValueFn
  nullFlags[0] = null; // in case extractValue doesn't set it
  nentries[0] = 0;
  entries = DatumGetPointer(FunctionCall3Coll(ginstate.extractValueFn[attnum - 1], ginstate.supportCollation[attnum - 1], value, nentries ?? 0, nullFlags ?? 0));
  // Generate a placeholder if the item contained no keys.
  if (entries === null || nentries[0] <= 0) {
    nentries_p[0] = 1;
    entries = newArray<Datum>(1, 0);
    entries[0] = 0;
    categories_p[0] = palloc(1);
    categories_p[0].$put(0, GIN_CAT_EMPTY_ITEM);
    return entries;
  }
  // Scan the items for any NULLs.  All NULLs are considered equal, so we
  // just need to check and remember if there are any.  We remove them from
  // the array here, and after deduplication, put back one NULL entry to
  // represent them all.
  hasNull = false;
  if (nullFlags[0]) {
    let numNonNulls: number = 0;
    for (let i: number = 0; i < nentries[0]; i++) {
      if (nullFlags[0][i]) {
        hasNull = true;
      } else {
        entries[numNonNulls] = entries[i];
        numNonNulls++;
      }
    }
    nentries[0] = numNonNulls;
  }
  // If there's more than one key, sort and unique-ify.
  //
  // XXX Using qsort here is notationally painful, and the overhead is
  // pretty bad too.  For small numbers of keys it'd likely be better to use
  // a simple insertion sort.
  if (nentries[0] > 1) {
    const arg = new cmpEntriesArg();
    arg.cmpDatumFunc = ginstate.compareFn[attnum - 1];
    arg.collation = ginstate.supportCollation[attnum - 1];
    arg.haveDups = false;
    qsort_arg_entries(entries, nentries[0], arg);
    if (arg.haveDups) {
      nentries[0] = qunique_arg(entries, nentries[0], 8, cmpEntries, arg) | 0;
    }
  }
  {
    // Create GinNullCategory representation.
    // palloc0 sets all entries to GIN_CAT_NORM_KEY
    categories = palloc0_mul(1, nentries[0] + (hasNull ? 1 : 0));
  }
  // Put back a NULL entry, if there were any
  if (hasNull) {
    entries[nentries[0]] = 0;
    categories.$m.i8[categories.$o + nentries[0]] = GIN_CAT_NULL_KEY;
    nentries[0]++;
  }
  nentries_p[0] = nentries[0];
  categories_p[0] = categories;
  return entries;
}

let ginoptions$tab: relopt_parse_elt[] = structArray(relopt_parse_elt, 2, [{ optname: $("fastupdate"), opttype: RELOPT_TYPE_BOOL, offset: 4 /* useFastUpdate */ }, { optname: $("gin_pending_list_limit"), opttype: RELOPT_TYPE_INT, offset: 8 /* pendingListCleanupSize */ }]);

export function ginoptions(reloptions: Datum, validate: boolean): Ptr {
  return build_reloptions(reloptions, validate, RELOPT_KIND_GIN, GinOptions.$size, firstOf(ginoptions$tab), 2);
}

/**
 * Fetch index's statistical data into *stats
 *
 * Note: in the result, nPendingPages can be trusted to be up-to-date,
 * as can ginVersion; but the other fields are as of the last VACUUM.
 */
export function ginGetStats(index: RelationData, stats: GinStatsData): void {
  let metabuffer: Buffer = 0;
  let metapage: Ptr = null;
  let metadata: GinMetaPageData = null;
  metabuffer = ReadBuffer(index, GIN_METAPAGE_BLKNO);
  LockBuffer(metabuffer, GIN_SHARE);
  metapage = BufferGetPage(metabuffer);
  metadata = GinMetaPageData.of(PageGetContents(metapage));
  stats.nPendingPages = metadata.nPendingPages;
  stats.nTotalPages = metadata.nTotalPages;
  stats.nEntryPages = metadata.nEntryPages;
  stats.nDataPages = metadata.nDataPages;
  stats.nEntries = metadata.nEntries;
  stats.ginVersion = metadata.ginVersion;
  UnlockReleaseBuffer(metabuffer);
}

/**
 * Write the given statistics to the index's metapage
 *
 * Note: nPendingPages and ginVersion are *not* copied over
 */
export function ginUpdateStats(index: RelationData, stats: GinStatsData, is_build: boolean): void {
  let metabuffer: Buffer = 0;
  let metapage: Ptr = null;
  let metadata: GinMetaPageData = null;
  metabuffer = ReadBuffer(index, GIN_METAPAGE_BLKNO);
  LockBuffer(metabuffer, GIN_EXCLUSIVE);
  metapage = BufferGetPage(metabuffer);
  metadata = GinMetaPageData.of(PageGetContents(metapage));
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  metadata.nTotalPages = stats.nTotalPages;
  metadata.nEntryPages = stats.nEntryPages;
  metadata.nDataPages = stats.nDataPages;
  metadata.nEntries = stats.nEntries;
  // Set pd_lower just past the end of the metadata.  This is essential,
  // because without doing so, metadata will be lost if xlog.c compresses
  // the page.  (We must do this here because pre-v11 versions of PG did not
  // set the metapage's pd_lower correctly, so a pg_upgraded index might
  // contain the wrong value.)
  PageHeaderData.of(metapage).pd_lower = metadata.$add(GinMetaPageData.$size).$o - metapage.$o & 0xffff;
  MarkBufferDirty(metabuffer);
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0) && !is_build) {
    let recptr: XLogRecPtr = 0;
    const data = ginxlogUpdateMeta.alloc();
    setPlain(data, index.rd_locator, 12);
    data.ntuples = 0;
    data.newRightlink = data.prevTail = InvalidBlockNumber;
    memcpy(data.metadata, metadata, GinMetaPageData.$size);
    XLogBeginInsert();
    XLogRegisterData(data, sizeof(ginxlogUpdateMeta));
    XLogRegisterBuffer(0, metabuffer, REGBUF_WILL_INIT | REGBUF_STANDARD);
    recptr = XLogInsert(RM_GIN_ID, XLOG_GIN_UPDATE_META_PAGE);
    PageSetLSN(metapage, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(metabuffer);
}

/** ginbuildphasename() -- Return name of index build phase. */
export function ginbuildphasename(phasenum: bigint): Ptr {
  switch (Number(phasenum)) {
    case 1:
      return $("initializing");
    case 2:
      return $("scanning table");
    case 3:
      return $("sorting tuples (workers)");
    case 4:
      return $("merging tuples (workers)");
    case 5:
      return $("sorting tuples");
    case 6:
      return $("merging tuples");
    default:
      return null;
  }
}
