// gistutil.c
//   utilities routines for the postgres GiST index access method.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gist/gistutil.c
import { heap_form_tuple } from '../common/heaptuple.ts';
import { index_form_tuple } from '../common/indextuple.ts';
import { build_reloptions } from '../common/reloptions.ts';
import { gistXLogPageReuse } from './gistxlog.ts';
import { wal_level } from '../transam/xlog.ts';
import { BufferGetBlockNumber, ConditionalLockBuffer, ExtendBufferedRel, ReadBuffer, ReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { GetFreeIndexPage } from '../../storage/freespace/indexfsm.ts';
import { GlobalVisCheckRemovableFullXid } from '../../storage/ipc/procarray.ts';
import { PageAddItemExtended, PageGetFreeSpace, PageInit } from '../../storage/page/bufpage.ts';
import { get_index_column_opclass, get_opclass_opfamily_and_input_type, get_opfamily_proc } from '../../utils/cache/lsyscache.ts';
import { SearchSysCacheExists } from '../../utils/cache/syscache.ts';
import { errcode, errhint, errmsg } from '../../utils/error/elog.ts';
import { FunctionCall1Coll, FunctionCall2Coll, FunctionCall3Coll, OidFunctionCall1Coll } from '../../utils/fmgr/fmgr.ts';
import { pg_global_prng_state, pg_prng_bool } from '../../../common/pg_prng.ts';
import { AMPROP_DISTANCE_ORDERABLE, AMPROP_RETURNABLE } from '../../../include/access/amapi.ts';
import { COMPARE_CONTAINED_BY, COMPARE_EQ, COMPARE_GE, COMPARE_GT, COMPARE_LE, COMPARE_LT, COMPARE_OVERLAP } from '../../../include/access/cmptype.ts';
import { GEVHDRSZ, GISTENTRY, GISTPageOpaqueData, GIST_DISTANCE_PROC, GIST_FETCH_PROC, GIST_PAGE_ID, GIST_TRANSLATE_CMPTYPE_PROC, GistEntryVector } from '../../../include/access/gist.ts';
import { GistPageGetDeleteXid } from '../../../include/access/gist.inline.ts';
import { GIST_UNLOCK, GiSTOptions, GiSTPageSize } from '../../../include/access/gist_private.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize, index_getattr } from '../../../include/access/itup.inline.ts';
import { RELOPT_KIND_GIST, RELOPT_TYPE_ENUM, RELOPT_TYPE_INT, relopt_parse_elt } from '../../../include/access/reloptions.ts';
import { InvalidStrategy } from '../../../include/access/stratnum.ts';
import { FullTransactionId } from '../../../include/access/transam.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { ANYOID } from '../../../include/catalog/pg_type_d.ts';
import { AMPROCNUM } from '../../../include/catalog/syscache_ids.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BufferManagerRelation, EB_LOCK_FIRST } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageGetSpecialSize, PageIsEmpty, PageIsNew, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerSetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { get_float4_infinity } from '../../../include/utils/float.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocArray, allocOf, copyAs, elemAt, firstOf, memOf, memcpy, newArray, newBytes, numbers, offOf, ptrTo, reallocArr, setArr, setPlain, sizeof, struct, structArray, subArr, zeroArr } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, DatumGetUInt16, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum, UInt16GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { palloc } from '../../../runtime/memory.ts';
import type { IndexAMProperty } from '../../../include/access/amapi.ts';
import type { CompareType } from '../../../include/access/cmptype.ts';
import type { GISTSTATE } from '../../../include/access/gist_private.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** we need a GistEntryVector with room for exactly 2 elements */
export class Anon_gistutil_c_239 extends Struct {
  $gev: GistEntryVector = undefined;
  get gev(): GistEntryVector { return (this.$gev ??= new GistEntryVector()); }
  set gev(v: GistEntryVector) { this.gev.$set(v); }
  padding: Ptr = newBytes(72);
  $copy(s: any): void { if (s.$gev !== undefined) this.gev.$set(s.$gev); setArr(this.padding, s.padding, 72); }
  $clear(): void { this.$gev = undefined; zeroArr(this.padding, "mem", 72, null); }
  static at(p: Anon_gistutil_c_239, i: number): Anon_gistutil_c_239 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["gev", 0, "lazy", 0], ["padding", 0, "mem[]", 72]];
}

/** For error reports. */
const $c = 'gistutil.c';

/** Write itup vector to page, has no control of free space. */
export function gistfillbuffer(page: Ptr, itup: Arr<IndexTupleData>, len: number, off: OffsetNumber): void {
  let i: number = 0;
  if (off === InvalidOffsetNumber) {
    off = (PageIsEmpty(page) ? FirstOffsetNumber : 1 + PageGetMaxOffsetNumber(page) & 0xffff) & 0xffff;
  }
  for (i = 0; i < len; i++) {
    const sz: number = IndexTupleSize(itup[i]);
    let l: OffsetNumber = 0;
    l = PageAddItemExtended(page, itup[i], sz, off, 0);
    if (l === InvalidOffsetNumber) {
      throw elog(21, $c, 49, 'gistfillbuffer')("failed to add item to GiST index page, item %d out of %d, size %zu bytes", i, len, sz);
    }
    off++;
  }
}

/** Check space for itup vector on page */
export function gistnospace(page: Ptr, itvec: Arr<IndexTupleData>, len: number, todelete: OffsetNumber, freespace: number): boolean {
  let size: number = freespace >>> 0;
  let deleted: number = 0;
  let i: number = 0;
  for (i = 0; i < len; i++) {
    size = size + (IndexTupleSize(itvec[i]) + ItemIdData.$size) >>> 0;
  }
  if (todelete !== InvalidOffsetNumber) {
    const itup: IndexTupleData = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, todelete)));
    deleted = IndexTupleSize(itup) + ItemIdData.$size >>> 0;
  }
  return PageGetFreeSpace(page) + deleted < size;
}

export function gistfitpage(itvec: Arr<IndexTupleData>, len: number): boolean {
  let i: number = 0;
  let size: number = 0;
  for (i = 0; i < len; i++) {
    size += IndexTupleSize(itvec[i]) + ItemIdData.$size;
  }
  // TODO: Consider fillfactor
  return size <= GiSTPageSize;
}

/** Read buffer into itup vector */
export function gistextractpage(page: Ptr, len: Arr<number>): Arr<IndexTupleData> {
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let itvec: Arr<IndexTupleData> = null;
  maxoff = PageGetMaxOffsetNumber(page);
  len[0] = maxoff;
  itvec = newArray(maxoff, null);
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    itvec[i - FirstOffsetNumber] = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, i)));
  }
  return itvec;
}

/** join two vectors into one */
export function gistjoinvector(itvec: Arr<IndexTupleData>, len: Arr<number>, additvec: Arr<IndexTupleData>, addlen: number): Arr<IndexTupleData> {
  itvec = reallocArr(itvec, "ptr", 8 * (len[0] + addlen));
  copyAs(subArr(itvec, len[0]), "ptr", additvec, "ptr", 8 * addlen);
  len[0] += addlen;
  return itvec;
}

/** make plain IndexTuple vector */
export function gistfillitupvec(vec: Arr<IndexTupleData>, veclen: number, memlen: Arr<number>): IndexTupleData {
  let $tmp: Ptr;
  let ptr$: Mem = null, ptr = 0;
  let ret: Ptr = null;
  let i: number = 0;
  memlen[0] = 0;
  for (i = 0; i < veclen; i++) {
    memlen[0] = memlen[0] + IndexTupleSize(vec[i]) | 0;
  }
  ptr$ = memOf($tmp = ret = palloc(memlen[0])), ptr = offOf($tmp);
  for (i = 0; i < veclen; i++) {
    memcpy(ptrTo(ptr$, ptr), vec[i], IndexTupleSize(vec[i]));
    ptr += IndexTupleSize(vec[i]);
  }
  return IndexTupleData.of(ret);
}

/**
 * Make unions of keys in IndexTuple vector (one union datum per index column).
 * Union Datums are returned into the attr/isnull arrays.
 * Resulting Datums aren't compressed.
 */
export function gistMakeUnionItVec(giststate: GISTSTATE, itvec: Arr<IndexTupleData>, len: number, attr: Arr<Datum>, isnull: Arr<boolean>): void {
  let i: number = 0;
  let evec: GistEntryVector = null;
  const attrsize = [0]; // silence compiler warning
  evec = allocOf(GistEntryVector, (len + 2) * GISTENTRY.$size + GEVHDRSZ);
  for (i = 0; i < giststate.nonLeafTupdesc.natts; i++) {
    let j: number = 0;
    // Collect non-null datums for this column
    evec.n = 0;
    for (j = 0; j < len; j++) {
      let datum: Datum = 0;
      const IsNull = [false];
      datum = index_getattr(itvec[j], i + 1, giststate.leafTupdesc, IsNull);
      if (IsNull[0]) {
        continue;
      }
      gistdentryinit(giststate, i, GISTENTRY.at(firstOf(evec.vector), evec.n), datum, null, null, 0, false, IsNull[0]);
      evec.n++;
    }
    // If this column was all NULLs, the union is NULL
    if (evec.n === 0) {
      attr[i] = 0;
      isnull[i] = true;
    } else {
      if (evec.n === 1) {
        // unionFn may expect at least two inputs
        evec.n = 2;
        evec.vector[1].$set(evec.vector[0]);
      }
      // Make union and store in attr array
      attr[i] = FunctionCall2Coll(giststate.unionFn[i], giststate.supportCollation[i], evec ?? 0, attrsize ?? 0);
      isnull[i] = false;
    }
  }
}

/**
 * Return an IndexTuple containing the result of applying the "union"
 * method to the specified IndexTuple vector.
 */
export function gistunion(r: RelationData, itvec: Arr<IndexTupleData>, len: number, giststate: GISTSTATE): IndexTupleData {
  const isnull = newArray(32, false);
  const attr = newArray<Datum>(32, 0);
  gistMakeUnionItVec(giststate, itvec, len, attr, isnull);
  return gistFormTuple(giststate, r, attr, isnull, false);
}

/** makes union of two key */
export function gistMakeUnionKey(giststate: GISTSTATE, attno: number, entry1: GISTENTRY, isnull1: boolean, entry2: GISTENTRY, isnull2: boolean, dst: Arr<Datum>, dstisnull: Arr<boolean>): void {
  // we need a GistEntryVector with room for exactly 2 elements
  const evec: GistEntryVector = allocOf(GistEntryVector, GEVHDRSZ + 2 * sizeof(GISTENTRY));
  const dstsize = [0]; // silence compiler warning
  evec.n = 2;
  if (isnull1 && isnull2) {
    dstisnull[0] = true;
    dst[0] = 0;
  } else {
    if (isnull1 === false && isnull2 === false) {
      evec.vector[0].$set(entry1);
      evec.vector[1].$set(entry2);
    } else if (isnull1 === false) {
      evec.vector[0].$set(entry1);
      evec.vector[1].$set(entry1);
    } else {
      evec.vector[0].$set(entry2);
      evec.vector[1].$set(entry2);
    }
    dstisnull[0] = false;
    dst[0] = FunctionCall2Coll(giststate.unionFn[attno], giststate.supportCollation[attno], evec ?? 0, dstsize ?? 0);
  }
}

export function gistKeyIsEQ(giststate: GISTSTATE, attno: number, a: Datum, b: Datum): boolean {
  const result = [false]; // silence compiler warning
  FunctionCall3Coll(giststate.equalFn[attno], giststate.supportCollation[attno], a, b, result ?? 0);
  return result[0];
}

/** Decompress all keys in tuple */
export function gistDeCompressAtt(giststate: GISTSTATE, r: RelationData, tuple: IndexTupleData, p: Ptr, o: OffsetNumber, attdata: GISTENTRY, isnull: Arr<boolean>): void {
  let i: number = 0;
  for (i = 0; i < r.rd_index.indnkeyatts; i++) {
    let datum: Datum = 0;
    datum = index_getattr(tuple, i + 1, giststate.leafTupdesc, subArr(isnull, i));
    gistdentryinit(giststate, i, GISTENTRY.at(attdata, i), datum, r, p, o, false, isnull[i]);
  }
}

/** Forms union of oldtup and addtup, if union == oldtup then return NULL */
export function gistgetadjusted(r: RelationData, oldtup: IndexTupleData, addtup: IndexTupleData, giststate: GISTSTATE): IndexTupleData {
  let neednew: boolean = false;
  let newtup: IndexTupleData = null;
  let i: number = 0;
  const oldisnull = newArray(32, false);
  const oldentries = allocArray(GISTENTRY, 32);
  gistDeCompressAtt(giststate, r, oldtup, null, 0, firstOf(oldentries), oldisnull);
  const addisnull = newArray(32, false);
  const addentries = allocArray(GISTENTRY, 32);
  gistDeCompressAtt(giststate, r, addtup, null, 0, firstOf(addentries), addisnull);
  const isnull = newArray(32, false);
  const attr = newArray<Datum>(32, 0);
  for (i = 0; i < r.rd_index.indnkeyatts; i++) {
    gistMakeUnionKey(giststate, i, GISTENTRY.at(firstOf(oldentries), i), oldisnull[i], GISTENTRY.at(firstOf(addentries), i), addisnull[i], subArr(attr, i), subArr(isnull, i));
    if (neednew) {
      // we already need new key, so we can skip check
      continue;
    }
    if (isnull[i]) {
      // union of key may be NULL if and only if both keys are NULL
      continue;
    }
    if (!addisnull[i]) {
      if (oldisnull[i] || !gistKeyIsEQ(giststate, i, oldentries[i].key, attr[i])) {
        neednew = true;
      }
    }
  }
  if (neednew) {
    // need to update key
    newtup = gistFormTuple(giststate, r, attr, isnull, false);
    setPlain(newtup, oldtup, 6);
  }
  return newtup;
}

/**
 * Search an upper index page for the entry with lowest penalty for insertion
 * of the new index key contained in "it".
 *
 * Returns the index of the page entry to insert into.
 */
export function gistchoose(r: RelationData, p: Ptr, it: IndexTupleData, giststate: GISTSTATE): OffsetNumber {
  let result: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let i: OffsetNumber = 0;
  let keep_current_best: number = 0;
  const isnull = newArray(32, false);
  const identry = allocArray(GISTENTRY, 32);
  gistDeCompressAtt(giststate, r, it, null, 0, firstOf(identry), isnull);
  // we'll return FirstOffsetNumber if page is empty (shouldn't happen)
  result = FirstOffsetNumber;
  const best_penalty = numbers(Float32Array, 32);
  // The index may have multiple columns, and there's a penalty value for
  // each column.  The penalty associated with a column that appears earlier
  // in the index definition is strictly more important than the penalty of
  // a column that appears later in the index definition.
  //
  // best_penalty[j] is the best penalty we have seen so far for column j,
  // or -1 when we haven't yet examined column j.  Array entries to the
  // right of the first -1 are undefined.
  best_penalty[0] = Math.fround(-1);
  // If we find a tuple that's exactly as good as the currently best one, we
  // could use either one.  When inserting a lot of tuples with the same or
  // similar keys, it's preferable to descend down the same path when
  // possible, as that's more cache-friendly.  On the other hand, if all
  // inserts land on the same leaf page after a split, we're never going to
  // insert anything to the other half of the split, and will end up using
  // only 50% of the available space.  Distributing the inserts evenly would
  // lead to better space usage, but that hurts cache-locality during
  // insertion.  To get the best of both worlds, when we find a tuple that's
  // exactly as good as the previous best, choose randomly whether to stick
  // to the old best, or use the new one.  Once we decide to stick to the
  // old best, we keep sticking to it for any subsequent equally good tuples
  // we might find.  This favors tuples with low offsets, but still allows
  // some inserts to go to other equally-good subtrees.
  //
  // keep_current_best is -1 if we haven't yet had to make a random choice
  // whether to keep the current best tuple.  If we have done so, and
  // decided to keep it, keep_current_best is 1; if we've decided to
  // replace, keep_current_best is 0.  (This state will be reset to -1 as
  // soon as we've made the replacement, but sometimes we make the choice in
  // advance of actually finding a replacement best tuple.)
  keep_current_best = -1;
  // Loop over tuples on page.
  maxoff = PageGetMaxOffsetNumber(p);
  const entry = new GISTENTRY();
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    const itup: IndexTupleData = IndexTupleData.of(PageGetItem(p, PageGetItemId(p, i)));
    let zero_penalty: boolean = false;
    let j: number = 0;
    zero_penalty = true;
    // Loop over index attributes.
    for (j = 0; j < r.rd_index.indnkeyatts; j++) {
      let datum: Datum = 0;
      let usize: number = 0;
      const IsNull = [false];
      // Compute penalty for this column.
      datum = index_getattr(itup, j + 1, giststate.leafTupdesc, IsNull);
      gistdentryinit(giststate, j, entry, datum, r, p, i, false, IsNull[0]);
      usize = gistpenalty(giststate, j, entry, IsNull[0], identry[j], isnull[j]);
      if (usize > Math.fround(0)) {
        zero_penalty = false;
      }
      if (best_penalty[j] < Math.fround(0) || usize < best_penalty[j]) {
        // New best penalty for column.  Tentatively select this tuple
        // as the target, and record the best penalty.  Then reset the
        // next column's penalty to "unknown" (and indirectly, the
        // same for all the ones to its right).  This will force us to
        // adopt this tuple's penalty values as the best for all the
        // remaining columns during subsequent loop iterations.
        result = i;
        best_penalty[j] = usize;
        if (j < r.rd_index.indnkeyatts - 1) {
          best_penalty[j + 1] = Math.fround(-1);
        }
        // we have new best, so reset keep-it decision
        keep_current_best = -1;
      } else if (best_penalty[j] === usize) {
        // The current tuple is exactly as good for this column as the
        // best tuple seen so far.  The next iteration of this loop
        // will compare the next column.
      } else {
        // The current tuple is worse for this column than the best
        // tuple seen so far.  Skip the remaining columns and move on
        // to the next tuple, if any.
        zero_penalty = false; // so outer loop won't exit
        break;
      }
    }
    // If we looped past the last column, and did not update "result",
    // then this tuple is exactly as good as the prior best tuple.
    if (j === r.rd_index.indnkeyatts && result !== i) {
      if (keep_current_best === -1) {
        // we didn't make the random choice yet for this old best
        keep_current_best = pg_prng_bool(pg_global_prng_state) ? 1 : 0;
      }
      if (keep_current_best === 0) {
        // we choose to use the new tuple
        result = i;
        // choose again if there are even more exactly-as-good ones
        keep_current_best = -1;
      }
    }
    // If we find a tuple with zero penalty for all columns, and we've
    // decided we don't want to search for another tuple with equal
    // penalty, there's no need to examine remaining tuples; just break
    // out of the loop and return it.
    if (zero_penalty) {
      if (keep_current_best === -1) {
        // we didn't make the random choice yet for this old best
        keep_current_best = pg_prng_bool(pg_global_prng_state) ? 1 : 0;
      }
      if (keep_current_best === 1) {
        break;
      }
    }
  }
  return result;
}

/** initialize a GiST entry with a decompressed version of key */
export function gistdentryinit(giststate: GISTSTATE, nkey: number, e: GISTENTRY, k: Datum, r: RelationData, pg: Ptr, o: OffsetNumber, l: boolean, isNull: boolean): void {
  if (!isNull) {
    let dep: GISTENTRY = null;
    e.key = k;
    e.rel = r;
    e.page = pg;
    e.offset = o;
    e.leafkey = l;
    // there may not be a decompress function in opclass
    if (giststate.decompressFn[nkey].fn_oid === 0) {
      return;
    }
    dep = DatumGetPointer(FunctionCall1Coll(giststate.decompressFn[nkey], giststate.supportCollation[nkey], e ?? 0));
    // decompressFn may just return the given pointer
    if (dep !== e) {
      e.key = dep.key;
      e.rel = dep.rel;
      e.page = dep.page;
      e.offset = dep.offset;
      e.leafkey = dep.leafkey;
    }
  } else {
    e.key = 0;
    e.rel = r;
    e.page = pg;
    e.offset = o;
    e.leafkey = l;
  }
}

export function gistFormTuple(giststate: GISTSTATE, r: RelationData, attdata: Arr<Datum>, isnull: Arr<boolean>, isleaf: boolean): IndexTupleData {
  let res: IndexTupleData = null;
  const compatt = newArray<Datum>(32, 0);
  gistCompressValues(giststate, r, attdata, isnull, isleaf, compatt);
  res = index_form_tuple(isleaf ? giststate.leafTupdesc : giststate.nonLeafTupdesc, compatt, isnull);
  // The offset number on tuples on internal pages is unused. For historical
  // reasons, it is set to 0xffff.
  ItemPointerSetOffsetNumber(res, 0xffff);
  return res;
}

export function gistCompressValues(giststate: GISTSTATE, r: RelationData, attdata: Arr<Datum>, isnull: Arr<boolean>, isleaf: boolean, compatt: Arr<Datum>): void {
  let i: number = 0;
  // Call the compress method on each attribute.
  for (i = 0; i < r.rd_index.indnkeyatts; i++) {
    if (isnull[i]) {
      compatt[i] = 0;
    } else {
      let cep: GISTENTRY = null;
      const centry = new GISTENTRY();
      centry.key = attdata[i];
      centry.rel = r;
      centry.page = null;
      centry.offset = 0;
      centry.leafkey = isleaf;
      // there may not be a compress function in opclass
      if (giststate.compressFn[i].fn_oid !== 0) {
        cep = DatumGetPointer(FunctionCall1Coll(giststate.compressFn[i], giststate.supportCollation[i], centry ?? 0));
      } else {
        cep = centry;
      }
      compatt[i] = cep.key;
    }
  }
  if (isleaf) {
    // Emplace each included attribute if any.
    for (; i < r.rd_att.natts; i++) {
      if (isnull[i]) {
        compatt[i] = 0;
      } else {
        compatt[i] = attdata[i];
      }
    }
  }
}

/** initialize a GiST entry with fetched value in key field */
export function gistFetchAtt(giststate: GISTSTATE, nkey: number, k: Datum, r: RelationData): Datum {
  let fep: GISTENTRY = null;
  const fentry = new GISTENTRY();
  fentry.key = k;
  fentry.rel = r;
  fentry.page = null;
  fentry.offset = 0;
  fentry.leafkey = false;
  fep = DatumGetPointer(FunctionCall1Coll(giststate.fetchFn[nkey], giststate.supportCollation[nkey], fentry ?? 0));
  // fetchFn set 'key', return it to the caller
  return fep.key;
}

/**
 * Fetch all keys in tuple.
 * Returns a new HeapTuple containing the originally-indexed data.
 */
export function gistFetchTuple(giststate: GISTSTATE, r: RelationData, tuple: IndexTupleData): HeapTupleData {
  const oldcxt: MemoryContextData = MemoryContextSwitchTo(giststate.tempCxt);
  let i: number = 0;
  const isnull = newArray(32, false);
  const fetchatt = newArray<Datum>(32, 0);
  for (i = 0; i < r.rd_index.indnkeyatts; i++) {
    let datum: Datum = 0;
    datum = index_getattr(tuple, i + 1, giststate.leafTupdesc, subArr(isnull, i));
    if (giststate.fetchFn[i].fn_oid !== InvalidOid) {
      if (!isnull[i]) {
        fetchatt[i] = gistFetchAtt(giststate, i, datum, r);
      } else {
        fetchatt[i] = 0;
      }
    } else if (giststate.compressFn[i].fn_oid === InvalidOid) {
      // If opclass does not provide compress method that could change
      // original value, att is necessarily stored in original form.
      if (!isnull[i]) {
        fetchatt[i] = datum;
      } else {
        fetchatt[i] = 0;
      }
    } else {
      // Index-only scans not supported for this column. Since the
      // planner chose an index-only scan anyway, it is not interested
      // in this column, and we can replace it with a NULL.
      isnull[i] = true;
      fetchatt[i] = 0;
    }
  }
  // Get each included attribute.
  for (; i < r.rd_att.natts; i++) {
    fetchatt[i] = index_getattr(tuple, i + 1, giststate.leafTupdesc, subArr(isnull, i));
  }
  MemoryContextSwitchTo(oldcxt);
  return heap_form_tuple(giststate.fetchTupdesc, fetchatt, isnull);
}

export function gistpenalty(giststate: GISTSTATE, attno: number, orig: GISTENTRY, isNullOrig: boolean, add: GISTENTRY, isNullAdd: boolean): number {
  const penalty = [Math.fround(0)];
  if (giststate.penaltyFn[attno].fn_strict === false || isNullOrig === false && isNullAdd === false) {
    FunctionCall3Coll(giststate.penaltyFn[attno], giststate.supportCollation[attno], orig ?? 0, add ?? 0, penalty ?? 0);
    // disallow negative or NaN penalty
    if (Number.isNaN(penalty[0]) || penalty[0] < 0) {
      penalty[0] = Math.fround(0);
    }
  } else if (isNullOrig && isNullAdd) {
    penalty[0] = Math.fround(0);
  } else {
    // try to prevent mixing null and non-null values
    penalty[0] = get_float4_infinity();
  }
  return penalty[0];
}

/** Initialize a new index page */
export function gistinitpage(page: Ptr, f: number): void {
  let opaque: GISTPageOpaqueData = null;
  PageInit(page, BLCKSZ, sizeof(GISTPageOpaqueData));
  opaque = GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  opaque.rightlink = InvalidBlockNumber;
  opaque.flags = f & 0xffff;
  opaque.gist_page_id = GIST_PAGE_ID;
}

/** Initialize a new index buffer */
export function GISTInitBuffer(b: Buffer, f: number): void {
  let page: Ptr = null;
  page = BufferGetPage(b);
  gistinitpage(page, f);
}

/** Verify that a freshly-read page looks sane. */
export function gistcheckpage(rel: RelationData, buf: Buffer): void {
  const page: Ptr = BufferGetPage(buf);
  // ReadBuffer verifies that every newly-read page passes
  // PageHeaderIsValid, which means it either contains a reasonably sane
  // page header or is all-zero.  We have to defend against the all-zero
  // case, however.
  if (PageIsNew(page)) {
    throw ereport(21, $c, 796, 'gistcheckpage')(errcode(33557032), errmsg("index \"%s\" contains unexpected zero page at block %u", rel.rd_rel.relname.data, BufferGetBlockNumber(buf)), errhint("Please REINDEX it."));
  }
  // Additionally check that the special area looks sane.
  if (PageGetSpecialSize(page) !== 16) {
    throw ereport(21, $c, 807, 'gistcheckpage')(errcode(33557032), errmsg("index \"%s\" contains corrupted page at block %u", rel.rd_rel.relname.data, BufferGetBlockNumber(buf)), errhint("Please REINDEX it."));
  }
}

/**
 * Allocate a new page (either by recycling, or by extending the index file)
 *
 * The returned buffer is already pinned and exclusive-locked
 *
 * Caller is responsible for initializing the page by calling GISTInitBuffer
 */
export function gistNewBuffer(r: RelationData, heaprel: RelationData): Buffer {
  let buffer: Buffer = 0;
  // First, try to get a page from FSM
  for (;;) {
    const blkno: BlockNumber = GetFreeIndexPage(r);
    if (blkno === InvalidBlockNumber) {
      break;
    }
    // nothing left in FSM
    buffer = ReadBuffer(r, blkno);
    // We have to guard against the possibility that someone else already
    // recycled this page; the buffer may be locked if so.
    if (ConditionalLockBuffer(buffer)) {
      const page: Ptr = BufferGetPage(buffer);
      // If the page was never initialized, it's OK to use.
      if (PageIsNew(page)) {
        return buffer;
      }
      gistcheckpage(r, buffer);
      // Otherwise, recycle it if deleted, and too old to have any
      // processes interested in it.
      if (gistPageRecyclable(page)) {
        // If we are generating WAL for Hot Standby then create a WAL
        // record that will allow us to conflict with queries running
        // on standby, in case they have snapshots older than the
        // page's deleteXid.
        if (wal_level >= WAL_LEVEL_REPLICA && (r.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || r.rd_createSubid === 0 && r.rd_firstRelfilelocatorSubid === 0))) {
          gistXLogPageReuse(r, heaprel, blkno, GistPageGetDeleteXid(page));
        }
        return buffer;
      }
      LockBuffer(buffer, GIST_UNLOCK);
    }
    // Can't use it, so release buffer and try again
    ReleaseBuffer(buffer);
  }
  // Must extend the file
  buffer = ExtendBufferedRel(struct(BufferManagerRelation, { rel: r }), MAIN_FORKNUM, null, EB_LOCK_FIRST);
  return buffer;
}

/** Can this page be recycled yet? */
export function gistPageRecyclable(page: Ptr): boolean {
  if (PageIsNew(page)) {
    return true;
  }
  if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) {
    // The page was deleted, but when? If it was just deleted, a scan
    // might have seen the downlink to it, and will read the page later.
    // As long as that can happen, we must keep the deleted page around as
    // a tombstone.
    //
    // For that check if the deletion XID could still be visible to
    // anyone. If not, then no scan that's still in progress could have
    // seen its downlink, and we can recycle it.
    const deletexid_full = GistPageGetDeleteXid(page);
    return GlobalVisCheckRemovableFullXid(null, setPlain(FullTransactionId.alloc(), deletexid_full, 8));
  }
  return false;
}

let gistoptions$tab: relopt_parse_elt[] = structArray(relopt_parse_elt, 2, [{ optname: $("fillfactor"), opttype: RELOPT_TYPE_INT, offset: 4 /* fillfactor */ }, { optname: $("buffering"), opttype: RELOPT_TYPE_ENUM, offset: 8 /* buffering_mode */ }]);

export function gistoptions(reloptions: Datum, validate: boolean): Ptr {
  return build_reloptions(reloptions, validate, RELOPT_KIND_GIST, GiSTOptions.$size, firstOf(gistoptions$tab), 2);
}

/**
 * gistproperty() -- Check boolean properties of indexes.
 *
 * This is optional for most AMs, but is required for GiST because the core
 * property code doesn't support AMPROP_DISTANCE_ORDERABLE.  We also handle
 * AMPROP_RETURNABLE here to save opening the rel to call gistcanreturn.
 */
export function gistproperty(index_oid: Oid, attno: number, prop: IndexAMProperty, propname: Ptr, res: Arr<boolean>, isnull: Arr<boolean>): boolean {
  let opclass: Oid = 0;
  const opfamily = [0];
  const opcintype = [0];
  let procno: number = 0;
  // Only answer column-level inquiries
  if (attno === 0) {
    return false;
  }
  // Currently, GiST distance-ordered scans require that there be a distance
  // function in the opclass with the default types (i.e. the one loaded
  // into the relcache entry, see initGISTstate).  So we assume that if such
  // a function exists, then there's a reason for it (rather than grubbing
  // through all the opfamily's operators to find an ordered one).
  //
  // Essentially the same code can test whether we support returning the
  // column data, since that's true if the opclass provides a fetch proc.
  switch (prop) {
    case AMPROP_DISTANCE_ORDERABLE:
      procno = GIST_DISTANCE_PROC;
      break;
    case AMPROP_RETURNABLE:
      procno = GIST_FETCH_PROC;
      break;
    default:
      return false;
  }
  // First we need to know the column's opclass.
  opclass = get_index_column_opclass(index_oid, attno);
  if (opclass === 0) {
    isnull[0] = true;
    return true;
  }
  // Now look up the opclass family and input datatype.
  if (!get_opclass_opfamily_and_input_type(opclass, opfamily, opcintype)) {
    isnull[0] = true;
    return true;
  }
  // And now we can check whether the function is provided.
  res[0] = SearchSysCacheExists(AMPROCNUM, ObjectIdGetDatum(opfamily[0]), ObjectIdGetDatum(opcintype[0]), ObjectIdGetDatum(opcintype[0]), Int16GetDatum(procno));
  // Special case: even without a fetch function, AMPROP_RETURNABLE is true
  // if the opclass has no compress function.
  if (prop === AMPROP_RETURNABLE && !res[0]) {
    res[0] = !SearchSysCacheExists(AMPROCNUM, ObjectIdGetDatum(opfamily[0]), ObjectIdGetDatum(opcintype[0]), ObjectIdGetDatum(opcintype[0]), Int16GetDatum(3));
  }
  isnull[0] = false;
  return true;
}

/**
 * This is a stratnum translation support function for GiST opclasses that use
 * the RT*StrategyNumber constants.
 */
export function gist_translate_cmptype_common(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmptype: CompareType = DatumGetInt32(fcinfo.args[0].value) >>> 0;
  switch (cmptype) {
    case COMPARE_EQ:
      return UInt16GetDatum(18);
    case COMPARE_LT:
      return UInt16GetDatum(20);
    case COMPARE_LE:
      return UInt16GetDatum(21);
    case COMPARE_GT:
      return UInt16GetDatum(22);
    case COMPARE_GE:
      return UInt16GetDatum(23);
    case COMPARE_OVERLAP:
      return UInt16GetDatum(3);
    case COMPARE_CONTAINED_BY:
      return UInt16GetDatum(8);
    default:
      return UInt16GetDatum(0);
  }
}

/**
 * Returns the opclass's private stratnum used for the given compare type.
 *
 * Calls the opclass's GIST_TRANSLATE_CMPTYPE_PROC support function, if any,
 * and returns the result.  Returns InvalidStrategy if the function is not
 * defined.
 */
export function gisttranslatecmptype(cmptype: CompareType, opfamily: Oid): StrategyNumber {
  let funcid: Oid = 0;
  let result: Datum = 0;
  // Check whether the function is provided.
  funcid = get_opfamily_proc(opfamily, ANYOID, ANYOID, GIST_TRANSLATE_CMPTYPE_PROC);
  if (funcid === 0) {
    return InvalidStrategy;
  }
  // Ask the translation function
  result = OidFunctionCall1Coll(funcid, InvalidOid, Int32GetDatum(cmptype | 0));
  return DatumGetUInt16(result);
}
