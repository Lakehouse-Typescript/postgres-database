// ginscan.c
//   routines to manage scans of inverted index relations
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/ginscan.c
import { ginInitConsistentFunction } from './ginlogic.ts';
import { ginGetStats, initGinState } from './ginutil.ts';
import { RelationGetIndexScan } from '../index/genam.ts';
import { tbm_end_private_iterate, tbm_free } from '../../nodes/tidbitmap.ts';
import { ReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { pgstat_assoc_relation } from '../../utils/activity/pgstat_relation.ts';
import { errcode, errhint, errmsg } from '../../utils/error/elog.ts';
import { FunctionCall7Coll } from '../../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { GIN_SEARCH_MODE_ALL, GIN_SEARCH_MODE_DEFAULT, GIN_SEARCH_MODE_EVERYTHING, GIN_SEARCH_MODE_INCLUDE_EMPTY, GinStatsData } from '../../../include/access/gin.ts';
import { GinScanEntryData, GinScanKeyData, GinScanOpaqueData } from '../../../include/access/gin_private.ts';
import { ginCompareEntries } from '../../../include/access/gin_private.inline.ts';
import { GIN_CAT_EMPTY_ITEM, GIN_CAT_EMPTY_QUERY, GIN_CAT_NULL_KEY } from '../../../include/access/ginblock.ts';
import { SK_ISNULL, ScanKeyData } from '../../../include/access/skey.ts';
import { InvalidStrategy } from '../../../include/access/stratnum.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { ItemPointerSet } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Ptr, allocObjs, copyAs, newArray, padArray, reallocArr } from '../../../runtime/c.ts';
import { DatumGetPointer, UInt16GetDatum } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, palloc0, palloc0_mul, pfree } from '../../../runtime/memory.ts';
import type { GinState } from '../../../include/access/gin_private.ts';
import type { GinNullCategory } from '../../../include/access/ginblock.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'ginscan.c';

export function ginbeginscan(rel: RelationData, nkeys: number, norderbys: number): IndexScanDescData {
  let scan: IndexScanDescData = null;
  let so: GinScanOpaqueData = null;
  // no order by operators allowed
  scan = RelationGetIndexScan(rel, nkeys, norderbys);
  // allocate private workspace
  so = new GinScanOpaqueData();
  so.keys = null;
  so.nkeys = 0;
  so.tempCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("Gin scan temporary context"), 0, 8192, 8388608);
  so.keyCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("Gin scan key context"), 0, 8192, 8388608);
  initGinState(so.ginstate, scan.indexRelation);
  scan.opaque = so;
  return scan;
}

/**
 * Create a new GinScanEntry, unless an equivalent one already exists,
 * in which case just return it
 */
export function ginFillScanEntry(so: GinScanOpaqueData, attnum: OffsetNumber, strategy: StrategyNumber, searchMode: number, queryKey: Datum, queryCategory: GinNullCategory, isPartialMatch: boolean, extra_data: any): GinScanEntryData {
  const ginstate: GinState = so.ginstate;
  let scanEntry: GinScanEntryData = null;
  let i: number = 0;
  // Look for an existing equivalent entry.
  //
  // Entries with non-null extra_data are never considered identical, since
  // we can't know exactly what the opclass might be doing with that.
  //
  // Also, give up de-duplication once we have 100 entries.  That avoids
  // spending O(N^2) time on probably-fruitless de-duplication of large
  // search-key sets.  The threshold of 100 is arbitrary but matches
  // predtest.c's threshold for what's a large array.
  if (extra_data === null && so.totalentries < 100) {
    for (i = 0; i < so.totalentries; i++) {
      const prevEntry: GinScanEntryData = so.entries[i];
      if (prevEntry.extra_data === null && prevEntry.isPartialMatch === isPartialMatch && prevEntry.strategy === strategy && prevEntry.searchMode === searchMode && prevEntry.attnum === attnum && ginCompareEntries(ginstate, attnum, prevEntry.queryKey, prevEntry.queryCategory, queryKey, queryCategory) === 0) {
        // Successful match
        return prevEntry;
      }
    }
  }
  // Nope, create a new entry
  scanEntry = new GinScanEntryData();
  scanEntry.queryKey = queryKey;
  scanEntry.queryCategory = queryCategory;
  scanEntry.isPartialMatch = isPartialMatch;
  scanEntry.extra_data = extra_data;
  scanEntry.strategy = strategy;
  scanEntry.searchMode = searchMode;
  scanEntry.attnum = attnum;
  scanEntry.buffer = InvalidBuffer;
  ItemPointerSet(scanEntry.curItem, 0, 0);
  scanEntry.matchBitmap = null;
  scanEntry.matchIterator = null;
  scanEntry.matchResult.blockno = InvalidBlockNumber;
  scanEntry.matchNtuples = -1;
  scanEntry.list = null;
  scanEntry.nlist = 0;
  scanEntry.offset = InvalidOffsetNumber;
  scanEntry.isFinished = false;
  scanEntry.reduceResult = false;
  // Add it to so's array
  if (so.totalentries >= so.allocentries) {
    so.allocentries = Math.imul(so.allocentries, 2) >>> 0;
    so.entries = reallocArr(so.entries, "ptr", 8 * so.allocentries);
  }
  so.entries[so.totalentries++] = scanEntry;
  return scanEntry;
}

/**
 * Append hidden scan entry of given category to the scan key.
 *
 * NB: this had better be called at most once per scan key, since
 * ginFillScanKey leaves room for only one hidden entry.  Currently,
 * it seems sufficiently clear that this is true that we don't bother
 * with any cross-check logic.
 */
export function ginScanKeyAddHiddenEntry(so: GinScanOpaqueData, key: GinScanKeyData, queryCategory: GinNullCategory): void {
  const i: number = key.nentries++ | 0;
  // strategy is of no interest because this is not a partial-match item
  key.scanEntry[i] = ginFillScanEntry(so, key.attnum, InvalidStrategy, key.searchMode, 0, queryCategory, false, null);
}

/** Initialize the next GinScanKey using the output from the extractQueryFn */
export function ginFillScanKey(so: GinScanOpaqueData, attnum: OffsetNumber, strategy: StrategyNumber, searchMode: number, query: Datum, nQueryValues: number, queryValues: Arr<Datum>, queryCategories: Ptr, partial_matches: Arr<boolean>, extra_data: Arr<any>): void {
  const key: GinScanKeyData = GinScanKeyData.at(so.keys, so.nkeys++);
  const ginstate: GinState = so.ginstate;
  let i: number = 0;
  key.nentries = nQueryValues;
  key.nuserentries = nQueryValues;
  // Allocate one extra array slot for possible "hidden" entry
  key.scanEntry = newArray((nQueryValues + 1) >>> 0, null);
  key.entryRes = palloc0_mul(1, (nQueryValues + 1) >>> 0);
  key.query = query;
  key.queryValues = queryValues;
  key.queryCategories = queryCategories;
  key.extra_data = extra_data;
  key.strategy = strategy;
  key.searchMode = searchMode;
  key.attnum = attnum;
  // Initially, scan keys of GIN_SEARCH_MODE_ALL mode are marked
  // excludeOnly.  This might get changed later.
  key.excludeOnly = searchMode === GIN_SEARCH_MODE_ALL;
  ItemPointerSet(key.curItem, 0, 0);
  key.curItemMatches = false;
  key.recheckCurItem = false;
  key.isFinished = false;
  key.nrequired = 0;
  key.nadditional = 0;
  key.requiredEntries = null;
  key.additionalEntries = null;
  ginInitConsistentFunction(ginstate, key);
  // Set up normal scan entries using extractQueryFn's outputs
  for (i = 0; i < nQueryValues; i++) {
    let queryKey: Datum = 0;
    let queryCategory: GinNullCategory = 0;
    let isPartialMatch: boolean = false;
    let this_extra: any = null;
    queryKey = queryValues[i];
    queryCategory = queryCategories.$m.i8[queryCategories.$o + i];
    isPartialMatch = ginstate.canPartialMatch[attnum - 1] && partial_matches !== null ? partial_matches[i] : false;
    this_extra = extra_data ? extra_data[i] : null;
    key.scanEntry[i] = ginFillScanEntry(so, attnum, strategy, searchMode, queryKey, queryCategory, isPartialMatch, this_extra);
  }
  // For GIN_SEARCH_MODE_INCLUDE_EMPTY and GIN_SEARCH_MODE_EVERYTHING search
  // modes, we add the "hidden" entry immediately.  GIN_SEARCH_MODE_ALL is
  // handled later, since we might be able to omit the hidden entry for it.
  if (searchMode === GIN_SEARCH_MODE_INCLUDE_EMPTY) {
    ginScanKeyAddHiddenEntry(so, key, GIN_CAT_EMPTY_ITEM);
  } else if (searchMode === GIN_SEARCH_MODE_EVERYTHING) {
    ginScanKeyAddHiddenEntry(so, key, GIN_CAT_EMPTY_QUERY);
  }
}

/** Release current scan keys, if any. */
export function ginFreeScanKeys(so: GinScanOpaqueData): void {
  let i: number = 0;
  if (so.keys === null) {
    return;
  }
  for (i = 0; i < so.totalentries; i++) {
    const entry: GinScanEntryData = so.entries[i];
    if (entry.buffer !== InvalidBuffer) {
      ReleaseBuffer(entry.buffer);
    }
    if (entry.list) {
      pfree(entry.list);
    }
    if (entry.matchIterator) {
      tbm_end_private_iterate(entry.matchIterator);
    }
    if (entry.matchBitmap) {
      tbm_free(entry.matchBitmap);
    }
  }
  MemoryContextReset(so.keyCtx);
  so.keys = null;
  so.nkeys = 0;
  so.entries = null;
  so.totalentries = 0;
}

export function ginNewScanKey(scan: IndexScanDescData): void {
  const scankey: ScanKeyData = scan.keyData;
  const so: GinScanOpaqueData = scan.opaque;
  let i: number = 0;
  let numExcludeOnly: number = 0;
  let hasNullQuery: boolean = false;
  let oldCtx: MemoryContextData = null;
  // Allocate all the scan key information in the key context. (If
  // extractQuery leaks anything there, it won't be reset until the end of
  // scan or rescan, but that's OK.)
  oldCtx = MemoryContextSwitchTo(so.keyCtx);
  // if no scan keys provided, allocate extra EVERYTHING GinScanKey
  so.keys = allocObjs(GinScanKeyData, scan.numberOfKeys > 1 ? scan.numberOfKeys : 1);
  so.nkeys = 0;
  // initialize expansible array of GinScanEntry pointers
  so.totalentries = 0;
  so.allocentries = 32;
  so.entries = newArray(so.allocentries, null);
  so.isVoidRes = false;
  const attrHasNormalScan = padArray(newArray(32, false), [false]);
  for (i = 0; i < scan.numberOfKeys; i++) {
    const skey: ScanKeyData = ScanKeyData.at(scankey, i);
    let queryValues: Arr<Datum> = null;
    const nQueryValues = [0];
    const partial_matches = [null] as Arr<Arr<boolean>>;
    const extra_data = [null] as Arr<Arr<any>>;
    const nullFlags = [null] as Arr<Arr<boolean>>;
    let categories: Ptr = null;
    const searchMode = [GIN_SEARCH_MODE_DEFAULT];
    // We assume that GIN-indexable operators are strict, so a null query
    // argument means an unsatisfiable query.
    if (skey.sk_flags & SK_ISNULL) {
      so.isVoidRes = true;
      break;
    }
    // OK to call the extractQueryFn
    queryValues = DatumGetPointer(FunctionCall7Coll(so.ginstate.extractQueryFn[skey.sk_attno - 1], so.ginstate.supportCollation[skey.sk_attno - 1], skey.sk_argument, nQueryValues ?? 0, UInt16GetDatum(skey.sk_strategy), partial_matches ?? 0, extra_data ?? 0, nullFlags ?? 0, searchMode ?? 0));
    // If bogus searchMode is returned, treat as GIN_SEARCH_MODE_ALL; note
    // in particular we don't allow extractQueryFn to select
    // GIN_SEARCH_MODE_EVERYTHING.
    if (searchMode[0] < GIN_SEARCH_MODE_DEFAULT || searchMode[0] > GIN_SEARCH_MODE_ALL) {
      searchMode[0] = GIN_SEARCH_MODE_ALL;
    }
    // Non-default modes require the index to have placeholders
    if (searchMode[0] !== GIN_SEARCH_MODE_DEFAULT) {
      hasNullQuery = true;
    }
    // In default mode, no keys means an unsatisfiable query.
    if (queryValues === null || nQueryValues[0] <= 0) {
      if (searchMode[0] === GIN_SEARCH_MODE_DEFAULT) {
        so.isVoidRes = true;
        break;
      }
      nQueryValues[0] = 0; // ensure sane value
    }
    // Create GinNullCategory representation.  If the extractQueryFn
    // didn't create a nullFlags array, we assume everything is non-null.
    // While at it, detect whether any null keys are present.
    categories = palloc0(nQueryValues[0] * 1);
    if (nullFlags[0]) {
      let j: number = 0;
      for (j = 0; j < nQueryValues[0]; j++) {
        if (nullFlags[0][j]) {
          categories.$m.i8[categories.$o + j] = GIN_CAT_NULL_KEY;
          hasNullQuery = true;
        }
      }
    }
    ginFillScanKey(so, skey.sk_attno & 0xffff, skey.sk_strategy, searchMode[0], skey.sk_argument, nQueryValues[0] >>> 0, queryValues, categories, partial_matches[0], extra_data[0]);
    // Remember if we had any non-excludeOnly keys
    if (searchMode[0] !== GIN_SEARCH_MODE_ALL) {
      attrHasNormalScan[skey.sk_attno - 1] = true;
    }
  }
  // Processing GIN_SEARCH_MODE_ALL scan keys requires us to make a second
  // pass over the scan keys.  Above we marked each such scan key as
  // excludeOnly.  If the involved column has any normal (not excludeOnly)
  // scan key as well, then we can leave it like that.  Otherwise, one
  // excludeOnly scan key must receive a GIN_CAT_EMPTY_QUERY hidden entry
  // and be set to normal (excludeOnly = false).
  numExcludeOnly = 0;
  for (i = 0; i >>> 0 < so.nkeys; i++) {
    const key: GinScanKeyData = GinScanKeyData.at(so.keys, i);
    if (key.searchMode !== GIN_SEARCH_MODE_ALL) {
      continue;
    }
    if (!attrHasNormalScan[key.attnum - 1]) {
      key.excludeOnly = false;
      ginScanKeyAddHiddenEntry(so, key, GIN_CAT_EMPTY_QUERY);
      attrHasNormalScan[key.attnum - 1] = true;
    } else {
      numExcludeOnly++;
    }
  }
  // If we left any excludeOnly scan keys as-is, move them to the end of the
  // scan key array: they must appear after normal key(s).
  if (numExcludeOnly > 0) {
    let tmpkeys: GinScanKeyData = null;
    let iNormalKey: number = 0;
    let iExcludeOnly: number = 0;
    // We'd better have made at least one normal key
    // Make a temporary array to hold the re-ordered scan keys
    tmpkeys = allocObjs(GinScanKeyData, so.nkeys);
    // Re-order the keys ...
    iNormalKey = 0;
    iExcludeOnly = (so.nkeys - (numExcludeOnly >>> 0)) >>> 0 | 0;
    for (i = 0; i >>> 0 < so.nkeys; i++) {
      const key: GinScanKeyData = GinScanKeyData.at(so.keys, i);
      if (key.excludeOnly) {
        (GinScanKeyData.at(tmpkeys, iExcludeOnly)).$set(key);
        iExcludeOnly++;
      } else {
        (GinScanKeyData.at(tmpkeys, iNormalKey)).$set(key);
        iNormalKey++;
      }
    }
    // ... and copy them back to so->keys[]
    copyAs(so.keys, "obj", tmpkeys, "obj", so.nkeys * GinScanKeyData.$size);
    pfree(tmpkeys);
  }
  // If there are no regular scan keys, generate an EVERYTHING scankey to
  // drive a full-index scan.
  if (so.nkeys === 0 && !so.isVoidRes) {
    hasNullQuery = true;
    ginFillScanKey(so, FirstOffsetNumber, InvalidStrategy, GIN_SEARCH_MODE_EVERYTHING, 0, 0, null, null, null, null);
  }
  // If the index is version 0, it may be missing null and placeholder
  // entries, which would render searches for nulls and full-index scans
  // unreliable.  Throw an error if so.
  if (hasNullQuery && !so.isVoidRes) {
    const ginStats = new GinStatsData();
    ginGetStats(scan.indexRelation, ginStats);
    if (ginStats.ginVersion < 1) {
      throw ereport(21, $c, 476, 'ginNewScanKey')(errcode(1088), errmsg("old GIN indexes do not support whole-index scans nor searches for nulls"), errhint("To fix this, do REINDEX INDEX \"%s\".", scan.indexRelation.rd_rel.relname.data));
    }
  }
  MemoryContextSwitchTo(oldCtx);
  if (scan.indexRelation.pgstat_info !== null ? 1 : scan.indexRelation.pgstat_enabled ? (pgstat_assoc_relation(scan.indexRelation), 1) : 0) {
    scan.indexRelation.pgstat_info.counts.numscans++;
  }
  if (scan.instrument) {
    scan.instrument.nsearches++;
  }
}

export function ginrescan(scan: IndexScanDescData, scankey: ScanKeyData, nscankeys: number, orderbys: ScanKeyData, norderbys: number): void {
  const so: GinScanOpaqueData = scan.opaque;
  ginFreeScanKeys(so);
  if (scankey !== null && scan.numberOfKeys > 0) {
    copyAs(scan.keyData, "obj", scankey, "obj", scan.numberOfKeys * ScanKeyData.$size);
  }
}

export function ginendscan(scan: IndexScanDescData): void {
  const so: GinScanOpaqueData = scan.opaque;
  ginFreeScanKeys(so);
  MemoryContextDelete(so.tempCtx);
  MemoryContextDelete(so.keyCtx);
  pfree(so);
}
