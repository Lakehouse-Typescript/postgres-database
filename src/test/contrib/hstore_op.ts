// contrib/hstore/hstore_op.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { BlessTupleDesc } from '../../backend/executor/execTuples.ts';
import { construct_array_builtin, construct_empty_array, construct_md_array, deconstruct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { cstring_to_text_with_len } from '../../backend/utils/adt/varlena.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { DirectFunctionCall2Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../../backend/utils/fmgr/funcapi.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { TEXTOID, TYPALIGN_INT } from '../../include/catalog/pg_type_d.ts';
import { hash_any, hash_any_extended } from '../../include/common/hashfn.inline.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { MaxAllocSize } from '../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Arr, Datum, Mem, Ptr, allocArr, allocObjs, arrAt, memOf, memcmp, memcpy, memmove, newArray, offOf, or64, ptrTo, samePtr, struct } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetInt64, DatumGetPointer, Int32GetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { HEntry, HSHRDSIZE, HStore, Pairs } from './hstore.ts';
import { hstoreUpgrade } from './hstore_compat.ts';
import { hstorePairs, hstoreUniquePairs } from './hstore_io.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';

/** For error reports. */
const $c = 'hstore_op.c';

/** old names for C functions */
let pg_finfo_fetchval$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_fetchval(): Pg_finfo_record {
  return pg_finfo_fetchval$my_finfo;
}

export function fetchval(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_fetchval(fcinfo);
}

let pg_finfo_exists$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_exists(): Pg_finfo_record {
  return pg_finfo_exists$my_finfo;
}

export function exists(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_exists(fcinfo);
}

let pg_finfo_defined$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_defined(): Pg_finfo_record {
  return pg_finfo_defined$my_finfo;
}

export function defined(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_defined(fcinfo);
}

let pg_finfo_delete$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_delete(): Pg_finfo_record {
  return pg_finfo_delete$my_finfo;
}

export function delete_(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_delete(fcinfo);
}

let pg_finfo_hs_concat$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hs_concat(): Pg_finfo_record {
  return pg_finfo_hs_concat$my_finfo;
}

export function hs_concat(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_concat(fcinfo);
}

let pg_finfo_hs_contains$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hs_contains(): Pg_finfo_record {
  return pg_finfo_hs_contains$my_finfo;
}

export function hs_contains(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_contains(fcinfo);
}

let pg_finfo_hs_contained$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hs_contained(): Pg_finfo_record {
  return pg_finfo_hs_contained$my_finfo;
}

export function hs_contained(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_contained(fcinfo);
}

let pg_finfo_akeys$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_akeys(): Pg_finfo_record {
  return pg_finfo_akeys$my_finfo;
}

export function akeys(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_akeys(fcinfo);
}

let pg_finfo_avals$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_avals(): Pg_finfo_record {
  return pg_finfo_avals$my_finfo;
}

export function avals(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_avals(fcinfo);
}

let pg_finfo_skeys$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_skeys(): Pg_finfo_record {
  return pg_finfo_skeys$my_finfo;
}

export function skeys(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_skeys(fcinfo);
}

let pg_finfo_svals$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_svals(): Pg_finfo_record {
  return pg_finfo_svals$my_finfo;
}

export function svals(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_svals(fcinfo);
}

let pg_finfo_each$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_each(): Pg_finfo_record {
  return pg_finfo_each$my_finfo;
}

export function each(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_each(fcinfo);
}

/**
 * We're often finding a sequence of keys in ascending order. The
 * "lowbound" parameter is used to cache lower bounds of searches
 * between calls, based on this assumption. Pass NULL for it for
 * one-off or unordered searches.
 */
export function hstoreFindKey(hs: HStore, lowbound: Arr<number>, key: Ptr, keylen: number): number {
  const entries: HEntry = HEntry.of(HStore.at(hs, 1));
  let stopLow: number = lowbound ? lowbound[0] : 0;
  let stopHigh: number = hs.size_ & 0xfffffff | 0;
  let stopMiddle: number = 0;
  const base: Ptr = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
  while (stopLow < stopHigh) {
    let difference: number = 0;
    stopMiddle = stopLow + Math.trunc((stopHigh - stopLow) / 2);
    if (((HEntry.at(entries, 2 * stopMiddle).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * stopMiddle).entry & 0x3fffffff : ((HEntry.at(entries, 2 * stopMiddle).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * stopMiddle), -1).entry & 0x3fffffff)) >>> 0) === keylen >>> 0) {
      difference = memcmp(base.$add((HEntry.at(entries, 2 * stopMiddle).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * stopMiddle), -1).entry & 0x3fffffff), key, keylen);
    } else {
      difference = ((HEntry.at(entries, 2 * stopMiddle).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * stopMiddle).entry & 0x3fffffff : ((HEntry.at(entries, 2 * stopMiddle).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * stopMiddle), -1).entry & 0x3fffffff)) >>> 0) > keylen >>> 0 ? 1 : -1;
    }
    if (difference === 0) {
      if (lowbound) {
        lowbound[0] = stopMiddle + 1;
      }
      return stopMiddle;
    } else if (difference < 0) {
      stopLow = stopMiddle + 1;
    } else {
      stopHigh = stopMiddle;
    }
  }
  if (lowbound) {
    lowbound[0] = stopLow;
  }
  return -1;
}

export function hstoreArrayToPairs(a: ArrayType, npairs: Arr<number>): Pairs {
  const key_datums = [null] as Arr<Arr<Datum>>;
  const key_nulls = [null] as Arr<Arr<boolean>>;
  const key_count = [0];
  let key_pairs: Pairs = null;
  const bufsiz = [0];
  let i: number = 0;
  let j: number = 0;
  deconstruct_array_builtin(a, TEXTOID, key_datums, key_nulls, key_count);
  if (key_count[0] === 0) {
    npairs[0] = 0;
    return null;
  }
  // A text array uses at least eight bytes per element, so any overflow in
  // "key_count * sizeof(Pairs)" is small enough for palloc() to catch.
  // However, credible improvements to the array format could invalidate
  // that assumption.  Therefore, use an explicit check rather than relying
  // on palloc() to complain.
  if (key_count[0] > Math.trunc(MaxAllocSize / Pairs.$size)) {
    throw ereport(21, $c, 99, 'hstoreArrayToPairs')(errcode(261), errmsg("number of pairs (%d) exceeds the maximum allowed (%d)", key_count[0], 26843545));
  }
  key_pairs = allocObjs(Pairs, key_count[0]);
  for (i = 0, j = 0; i < key_count[0]; i++) {
    if (!key_nulls[0][i]) {
      Pairs.at(key_pairs, j).key = VARDATA(DatumGetPointer(key_datums[0][i]));
      Pairs.at(key_pairs, j).keylen = VARSIZE(DatumGetPointer(key_datums[0][i])) - VARHDRSZ;
      Pairs.at(key_pairs, j).val = null;
      Pairs.at(key_pairs, j).vallen = 0;
      Pairs.at(key_pairs, j).needfree = false;
      Pairs.at(key_pairs, j).isnull = true;
      j++;
    }
  }
  npairs[0] = hstoreUniquePairs(key_pairs, j, bufsiz);
  return key_pairs;
}

let pg_finfo_hstore_fetchval$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_fetchval(): Pg_finfo_record {
  return pg_finfo_hstore_fetchval$my_finfo;
}

export function hstore_fetchval(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const entries: HEntry = HEntry.of(HStore.at(hs, 1));
  let out: Ptr = null;
  const idx: number = hstoreFindKey(hs, null, VARDATA_ANY(key), VARSIZE_ANY_EXHDR(key) | 0);
  if (idx < 0 || (HEntry.at(entries, 2 * idx + 1).entry & 0x40000000) !== 0) {
    fcinfo.isnull = true;
    return 0;
  }
  out = cstring_to_text_with_len(HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0).$add((HEntry.at(entries, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * idx + 1), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * idx + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * idx + 1), -1).entry & 0x3fffffff)) >>> 0) | 0);
  return out ?? 0;
}

let pg_finfo_hstore_exists$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_exists(): Pg_finfo_record {
  return pg_finfo_hstore_exists$my_finfo;
}

export function hstore_exists(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const idx: number = hstoreFindKey(hs, null, VARDATA_ANY(key), VARSIZE_ANY_EXHDR(key) | 0);
  return BoolGetDatum(idx >= 0);
}

let pg_finfo_hstore_exists_any$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_exists_any(): Pg_finfo_record {
  return pg_finfo_hstore_exists_any$my_finfo;
}

export function hstore_exists_any(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const keys: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const nkeys = [0];
  const key_pairs: Pairs = hstoreArrayToPairs(keys, nkeys);
  let i: number = 0;
  const lowbound = [0];
  let res: boolean = false;
  // we exploit the fact that the pairs list is already sorted into strictly
  // increasing order to narrow the hstoreFindKey search; each search can
  // start one entry past the previous "found" entry, or at the lower bound
  // of the last search.
  for (i = 0; i < nkeys[0]; i++) {
    const idx: number = hstoreFindKey(hs, lowbound, Pairs.at(key_pairs, i).key, Pairs.at(key_pairs, i).keylen | 0);
    if (idx >= 0) {
      res = true;
      break;
    }
  }
  return BoolGetDatum(res);
}

let pg_finfo_hstore_exists_all$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_exists_all(): Pg_finfo_record {
  return pg_finfo_hstore_exists_all$my_finfo;
}

export function hstore_exists_all(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const keys: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const nkeys = [0];
  const key_pairs: Pairs = hstoreArrayToPairs(keys, nkeys);
  let i: number = 0;
  const lowbound = [0];
  let res: boolean = true;
  // we exploit the fact that the pairs list is already sorted into strictly
  // increasing order to narrow the hstoreFindKey search; each search can
  // start one entry past the previous "found" entry, or at the lower bound
  // of the last search.
  for (i = 0; i < nkeys[0]; i++) {
    const idx: number = hstoreFindKey(hs, lowbound, Pairs.at(key_pairs, i).key, Pairs.at(key_pairs, i).keylen | 0);
    if (idx < 0) {
      res = false;
      break;
    }
  }
  return BoolGetDatum(res);
}

let pg_finfo_hstore_defined$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_defined(): Pg_finfo_record {
  return pg_finfo_hstore_defined$my_finfo;
}

export function hstore_defined(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const entries: HEntry = HEntry.of(HStore.at(hs, 1));
  const idx: number = hstoreFindKey(hs, null, VARDATA_ANY(key), VARSIZE_ANY_EXHDR(key) | 0);
  const res: boolean = idx >= 0 && !((HEntry.at(entries, 2 * idx + 1).entry & 0x40000000) !== 0);
  return BoolGetDatum(res);
}

let pg_finfo_hstore_delete$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_delete(): Pg_finfo_record {
  return pg_finfo_hstore_delete$my_finfo;
}

export function hstore_delete(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const keyptr: Ptr = VARDATA_ANY(key);
  const keylen: number = VARSIZE_ANY_EXHDR(key) | 0;
  const out: HStore = HStore.palloc(VARSIZE(hs));
  let bufs: Ptr = null;
  let bufd: Ptr = null;
  let ptrd$: Mem = null, ptrd = 0;
  let es: HEntry = null;
  let ed: HEntry = null;
  let i: number = 0;
  const count: number = hs.size_ & 0xfffffff | 0;
  let outcount: number = 0;
  SET_VARSIZE(out, VARSIZE(hs));
  out.size_ = (count >>> 0 | 0x80000000) >>> 0; // temporary!
  bufs = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
  es = HEntry.of(HStore.at(hs, 1));
  bufd = (ptrd$ = memOf($tmp = HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0)), ptrd = offOf($tmp), $tmp);
  ed = HEntry.of(HStore.at(out, 1));
  for (i = 0; i < count; ++i) {
    const len: number = ((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i).entry & 0x3fffffff : ((HEntry.at(es, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0;
    const ptrs: Ptr = bufs.$add((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff);
    if (!(len === keylen && memcmp(ptrs, keyptr, keylen) === 0)) {
      const vallen: number = ((HEntry.at(es, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(es, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0;
      memcpy(ptrTo(ptrd$, ptrd), ptrs, len + vallen);
      ptrd += len + vallen;
      (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = (ptrd - bufd.$o - vallen & 0x3fffffff) >>> 0;
      (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = or64(ptrd - bufd.$o & 0x3fffffff, (HEntry.at(es, 2 * i + 1).entry & 0x40000000) !== 0 ? 0x40000000 : 0) >>> 0;
      ++outcount;
    }
  }
  {
    const _buflen: number = ptrd - bufd.$o | 0;
    if (outcount) {
      HEntry.of(HStore.at(out, 1)).entry = (HEntry.of(HStore.at(out, 1)).entry | 0x80000000) >>> 0;
    }
    if (outcount >>> 0 !== (out.size_ & 0xfffffff)) {
      out.size_ = (outcount >>> 0 | 0x80000000) >>> 0;
      memmove(HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0), bufd, _buflen);
    }
    SET_VARSIZE(out, outcount * 2 * HEntry.$size + HStore.$size + _buflen);
  }
  return out ?? 0;
}

let pg_finfo_hstore_delete_array$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_delete_array(): Pg_finfo_record {
  return pg_finfo_hstore_delete_array$my_finfo;
}

export function hstore_delete_array(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const out: HStore = HStore.palloc(VARSIZE(hs));
  const hs_count: number = hs.size_ & 0xfffffff | 0;
  let ps: Ptr = null;
  let bufd: Ptr = null;
  let pd$: Mem = null, pd = 0;
  let es: HEntry = null;
  let ed: HEntry = null;
  let i: number = 0;
  let j: number = 0;
  let outcount: number = 0;
  const key_array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const nkeys = [0];
  const key_pairs: Pairs = hstoreArrayToPairs(key_array, nkeys);
  SET_VARSIZE(out, VARSIZE(hs));
  out.size_ = (hs_count >>> 0 | 0x80000000) >>> 0; // temporary!
  ps = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
  es = HEntry.of(HStore.at(hs, 1));
  bufd = (pd$ = memOf($tmp = HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0)), pd = offOf($tmp), $tmp);
  ed = HEntry.of(HStore.at(out, 1));
  if (nkeys[0] === 0) {
    // return a copy of the input, unchanged
    memcpy(out, hs, VARSIZE(hs));
    {
      const bl: number = (hs_count ? HEntry.at(HEntry.of(HStore.at(out, 1)), 2 * hs_count - 1).entry & 0x3fffffff : 0) | 0;
      SET_VARSIZE(out, hs_count * 2 * HEntry.$size + HStore.$size + bl);
    }
    out.size_ = (hs_count >>> 0 | 0x80000000) >>> 0;
    return out ?? 0;
  }
  // this is in effect a merge between hs and key_pairs, both of which are
  // already sorted by (keylen,key); we take keys from hs only
  for (i = j = 0; i < hs_count; ) {
    let difference: number = 0;
    if (j >= nkeys[0]) {
      difference = -1;
    } else {
      const skeylen: number = ((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i).entry & 0x3fffffff : ((HEntry.at(es, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0;
      if (skeylen === Pairs.at(key_pairs, j).keylen) {
        difference = memcmp(ps.$add((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff), Pairs.at(key_pairs, j).key, Pairs.at(key_pairs, j).keylen);
      } else {
        difference = skeylen > Pairs.at(key_pairs, j).keylen ? 1 : -1;
      }
    }
    if (difference > 0) {
      ++j;
    } else if (difference === 0) {
      ++i, ++j;
    } else {
      memcpy(ptrTo(pd$, pd), ps.$add((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff), (((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i).entry & 0x3fffffff : ((HEntry.at(es, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff)) >>> 0) + ((HEntry.at(es, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(es, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0)) >>> 0);
      pd += (((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i).entry & 0x3fffffff : ((HEntry.at(es, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff)) >>> 0) + ((HEntry.at(es, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(es, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0)) >>> 0;
      (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = (pd - bufd.$o - ((HEntry.at(es, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(es, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) & 0x3fffffff) >>> 0;
      (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = or64(pd - bufd.$o & 0x3fffffff, (HEntry.at(es, 2 * i + 1).entry & 0x40000000) !== 0 ? 0x40000000 : 0) >>> 0;
      ++outcount;
      ++i;
    }
  }
  {
    const _buflen: number = pd - bufd.$o | 0;
    if (outcount) {
      HEntry.of(HStore.at(out, 1)).entry = (HEntry.of(HStore.at(out, 1)).entry | 0x80000000) >>> 0;
    }
    if (outcount >>> 0 !== (out.size_ & 0xfffffff)) {
      out.size_ = (outcount >>> 0 | 0x80000000) >>> 0;
      memmove(HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0), bufd, _buflen);
    }
    SET_VARSIZE(out, outcount * 2 * HEntry.$size + HStore.$size + _buflen);
  }
  return out ?? 0;
}

let pg_finfo_hstore_delete_hstore$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_delete_hstore(): Pg_finfo_record {
  return pg_finfo_hstore_delete_hstore$my_finfo;
}

export function hstore_delete_hstore(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const hs2: HStore = hstoreUpgrade(fcinfo.args[1].value);
  const out: HStore = HStore.palloc(VARSIZE(hs));
  const hs_count: number = hs.size_ & 0xfffffff | 0;
  const hs2_count: number = hs2.size_ & 0xfffffff | 0;
  let ps: Ptr = null;
  let ps2: Ptr = null;
  let bufd: Ptr = null;
  let pd$: Mem = null, pd = 0;
  let es: HEntry = null;
  let es2: HEntry = null;
  let ed: HEntry = null;
  let i: number = 0;
  let j: number = 0;
  let outcount: number = 0;
  SET_VARSIZE(out, VARSIZE(hs));
  out.size_ = (hs_count >>> 0 | 0x80000000) >>> 0; // temporary!
  ps = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
  es = HEntry.of(HStore.at(hs, 1));
  ps2 = HEntry.at(HEntry.of(HStore.at(hs2, 1)), Math.imul(hs2.size_ & 0xfffffff, 2) >>> 0);
  es2 = HEntry.of(HStore.at(hs2, 1));
  bufd = (pd$ = memOf($tmp = HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0)), pd = offOf($tmp), $tmp);
  ed = HEntry.of(HStore.at(out, 1));
  if (hs2_count === 0) {
    // return a copy of the input, unchanged
    memcpy(out, hs, VARSIZE(hs));
    {
      const bl: number = (hs_count ? HEntry.at(HEntry.of(HStore.at(out, 1)), 2 * hs_count - 1).entry & 0x3fffffff : 0) | 0;
      SET_VARSIZE(out, hs_count * 2 * HEntry.$size + HStore.$size + bl);
    }
    out.size_ = (hs_count >>> 0 | 0x80000000) >>> 0;
    return out ?? 0;
  }
  // this is in effect a merge between hs and hs2, both of which are already
  // sorted by (keylen,key); we take keys from hs only; for equal keys, we
  // take the value from hs unless the values are equal
  for (i = j = 0; i < hs_count; ) {
    let difference: number = 0;
    if (j >= hs2_count) {
      difference = -1;
    } else {
      const skeylen: number = ((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i).entry & 0x3fffffff : ((HEntry.at(es, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0;
      const s2keylen: number = ((HEntry.at(es2, 2 * j).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es2, 2 * j).entry & 0x3fffffff : ((HEntry.at(es2, 2 * j).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es2, 2 * j), -1).entry & 0x3fffffff)) >>> 0) | 0;
      if (skeylen === s2keylen) {
        difference = memcmp(ps.$add((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff), ps2.$add((HEntry.at(es2, 2 * j).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es2, 2 * j), -1).entry & 0x3fffffff), skeylen);
      } else {
        difference = skeylen > s2keylen ? 1 : -1;
      }
    }
    if (difference > 0) {
      ++j;
    } else if (difference === 0) {
      const svallen: number = ((HEntry.at(es, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(es, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0;
      const snullval: number = +((HEntry.at(es, 2 * i + 1).entry & 0x40000000) !== 0);
      if (snullval !== +((HEntry.at(es2, 2 * j + 1).entry & 0x40000000) !== 0) || snullval === 0 && (svallen >>> 0 !== ((HEntry.at(es2, 2 * j + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es2, 2 * j + 1).entry & 0x3fffffff : ((HEntry.at(es2, 2 * j + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es2, 2 * j + 1), -1).entry & 0x3fffffff)) >>> 0) || memcmp(ps.$add((HEntry.at(es, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es, 2 * i + 1), -1).entry & 0x3fffffff), ps2.$add((HEntry.at(es2, 2 * j + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es2, 2 * j + 1), -1).entry & 0x3fffffff), svallen) !== 0)) {
        memcpy(ptrTo(pd$, pd), ps.$add((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff), (((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i).entry & 0x3fffffff : ((HEntry.at(es, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff)) >>> 0) + (svallen >>> 0)) >>> 0);
        pd += (((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i).entry & 0x3fffffff : ((HEntry.at(es, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff)) >>> 0) + (svallen >>> 0)) >>> 0;
        (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = (pd - bufd.$o - svallen & 0x3fffffff) >>> 0;
        (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = or64(pd - bufd.$o & 0x3fffffff, snullval ? 0x40000000 : 0) >>> 0;
        ++outcount;
      }
      ++i, ++j;
    } else {
      memcpy(ptrTo(pd$, pd), ps.$add((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff), (((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i).entry & 0x3fffffff : ((HEntry.at(es, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff)) >>> 0) + ((HEntry.at(es, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(es, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0)) >>> 0);
      pd += (((HEntry.at(es, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i).entry & 0x3fffffff : ((HEntry.at(es, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i), -1).entry & 0x3fffffff)) >>> 0) + ((HEntry.at(es, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(es, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0)) >>> 0;
      (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = (pd - bufd.$o - ((HEntry.at(es, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(es, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) & 0x3fffffff) >>> 0;
      (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = or64(pd - bufd.$o & 0x3fffffff, (HEntry.at(es, 2 * i + 1).entry & 0x40000000) !== 0 ? 0x40000000 : 0) >>> 0;
      ++outcount;
      ++i;
    }
  }
  {
    const _buflen: number = pd - bufd.$o | 0;
    if (outcount) {
      HEntry.of(HStore.at(out, 1)).entry = (HEntry.of(HStore.at(out, 1)).entry | 0x80000000) >>> 0;
    }
    if (outcount >>> 0 !== (out.size_ & 0xfffffff)) {
      out.size_ = (outcount >>> 0 | 0x80000000) >>> 0;
      memmove(HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0), bufd, _buflen);
    }
    SET_VARSIZE(out, outcount * 2 * HEntry.$size + HStore.$size + _buflen);
  }
  return out ?? 0;
}

let pg_finfo_hstore_concat$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_concat(): Pg_finfo_record {
  return pg_finfo_hstore_concat$my_finfo;
}

export function hstore_concat(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const s1: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const s2: HStore = hstoreUpgrade(fcinfo.args[1].value);
  const out: HStore = HStore.palloc(VARSIZE(s1) + VARSIZE(s2));
  let ps1: Ptr = null;
  let ps2: Ptr = null;
  let bufd: Ptr = null;
  let pd$: Mem = null, pd = 0;
  let es1: HEntry = null;
  let es2: HEntry = null;
  let ed: HEntry = null;
  let s1idx: number = 0;
  let s2idx: number = 0;
  const s1count: number = s1.size_ & 0xfffffff | 0;
  const s2count: number = s2.size_ & 0xfffffff | 0;
  let outcount: number = 0;
  SET_VARSIZE(out, VARSIZE(s1) + VARSIZE(s2) - HSHRDSIZE);
  out.size_ = (s1count + s2count >>> 0 | 0x80000000) >>> 0;
  if (s1count === 0) {
    // return a copy of the input, unchanged
    memcpy(out, s2, VARSIZE(s2));
    {
      const bl: number = (s2count ? HEntry.at(HEntry.of(HStore.at(out, 1)), 2 * s2count - 1).entry & 0x3fffffff : 0) | 0;
      SET_VARSIZE(out, s2count * 2 * HEntry.$size + HStore.$size + bl);
    }
    out.size_ = (s2count >>> 0 | 0x80000000) >>> 0;
    return out ?? 0;
  }
  if (s2count === 0) {
    // return a copy of the input, unchanged
    memcpy(out, s1, VARSIZE(s1));
    {
      const bl: number = (s1count ? HEntry.at(HEntry.of(HStore.at(out, 1)), 2 * s1count - 1).entry & 0x3fffffff : 0) | 0;
      SET_VARSIZE(out, s1count * 2 * HEntry.$size + HStore.$size + bl);
    }
    out.size_ = (s1count >>> 0 | 0x80000000) >>> 0;
    return out ?? 0;
  }
  ps1 = HEntry.at(HEntry.of(HStore.at(s1, 1)), Math.imul(s1.size_ & 0xfffffff, 2) >>> 0);
  ps2 = HEntry.at(HEntry.of(HStore.at(s2, 1)), Math.imul(s2.size_ & 0xfffffff, 2) >>> 0);
  bufd = (pd$ = memOf($tmp = HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0)), pd = offOf($tmp), $tmp);
  es1 = HEntry.of(HStore.at(s1, 1));
  es2 = HEntry.of(HStore.at(s2, 1));
  ed = HEntry.of(HStore.at(out, 1));
  // this is in effect a merge between s1 and s2, both of which are already
  // sorted by (keylen,key); we take s2 for equal keys
  for (s1idx = s2idx = 0; s1idx < s1count || s2idx < s2count; ++outcount) {
    let difference: number = 0;
    if (s1idx >= s1count) {
      difference = 1;
    } else if (s2idx >= s2count) {
      difference = -1;
    } else {
      const s1keylen: number = ((HEntry.at(es1, 2 * s1idx).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx), -1).entry & 0x3fffffff)) >>> 0) | 0;
      const s2keylen: number = ((HEntry.at(es2, 2 * s2idx).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es2, 2 * s2idx).entry & 0x3fffffff : ((HEntry.at(es2, 2 * s2idx).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es2, 2 * s2idx), -1).entry & 0x3fffffff)) >>> 0) | 0;
      if (s1keylen === s2keylen) {
        difference = memcmp(ps1.$add((HEntry.at(es1, 2 * s1idx).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es1, 2 * s1idx), -1).entry & 0x3fffffff), ps2.$add((HEntry.at(es2, 2 * s2idx).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es2, 2 * s2idx), -1).entry & 0x3fffffff), s1keylen);
      } else {
        difference = s1keylen > s2keylen ? 1 : -1;
      }
    }
    if (difference >= 0) {
      memcpy(ptrTo(pd$, pd), ps2.$add((HEntry.at(es2, 2 * s2idx).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es2, 2 * s2idx), -1).entry & 0x3fffffff), (((HEntry.at(es2, 2 * s2idx).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es2, 2 * s2idx).entry & 0x3fffffff : ((HEntry.at(es2, 2 * s2idx).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es2, 2 * s2idx), -1).entry & 0x3fffffff)) >>> 0) + ((HEntry.at(es2, 2 * s2idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es2, 2 * s2idx + 1).entry & 0x3fffffff : ((HEntry.at(es2, 2 * s2idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es2, 2 * s2idx + 1), -1).entry & 0x3fffffff)) >>> 0)) >>> 0);
      pd += (((HEntry.at(es2, 2 * s2idx).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es2, 2 * s2idx).entry & 0x3fffffff : ((HEntry.at(es2, 2 * s2idx).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es2, 2 * s2idx), -1).entry & 0x3fffffff)) >>> 0) + ((HEntry.at(es2, 2 * s2idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es2, 2 * s2idx + 1).entry & 0x3fffffff : ((HEntry.at(es2, 2 * s2idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es2, 2 * s2idx + 1), -1).entry & 0x3fffffff)) >>> 0)) >>> 0;
      (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = (pd - bufd.$o - ((HEntry.at(es2, 2 * s2idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es2, 2 * s2idx + 1).entry & 0x3fffffff : ((HEntry.at(es2, 2 * s2idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es2, 2 * s2idx + 1), -1).entry & 0x3fffffff)) >>> 0) & 0x3fffffff) >>> 0;
      (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = or64(pd - bufd.$o & 0x3fffffff, (HEntry.at(es2, 2 * s2idx + 1).entry & 0x40000000) !== 0 ? 0x40000000 : 0) >>> 0;
      ++s2idx;
      if (difference === 0) {
        ++s1idx;
      }
    } else {
      memcpy(ptrTo(pd$, pd), ps1.$add((HEntry.at(es1, 2 * s1idx).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es1, 2 * s1idx), -1).entry & 0x3fffffff), (((HEntry.at(es1, 2 * s1idx).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx), -1).entry & 0x3fffffff)) >>> 0) + ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx + 1), -1).entry & 0x3fffffff)) >>> 0)) >>> 0);
      pd += (((HEntry.at(es1, 2 * s1idx).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx), -1).entry & 0x3fffffff)) >>> 0) + ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx + 1), -1).entry & 0x3fffffff)) >>> 0)) >>> 0;
      (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = (pd - bufd.$o - ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx + 1), -1).entry & 0x3fffffff)) >>> 0) & 0x3fffffff) >>> 0;
      (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = or64(pd - bufd.$o & 0x3fffffff, (HEntry.at(es1, 2 * s1idx + 1).entry & 0x40000000) !== 0 ? 0x40000000 : 0) >>> 0;
      ++s1idx;
    }
  }
  {
    const _buflen: number = pd - bufd.$o | 0;
    if (outcount) {
      HEntry.of(HStore.at(out, 1)).entry = (HEntry.of(HStore.at(out, 1)).entry | 0x80000000) >>> 0;
    }
    if (outcount >>> 0 !== (out.size_ & 0xfffffff)) {
      out.size_ = (outcount >>> 0 | 0x80000000) >>> 0;
      memmove(HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0), bufd, _buflen);
    }
    SET_VARSIZE(out, outcount * 2 * HEntry.$size + HStore.$size + _buflen);
  }
  return out ?? 0;
}

let pg_finfo_hstore_slice_to_array$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_slice_to_array(): Pg_finfo_record {
  return pg_finfo_hstore_slice_to_array$my_finfo;
}

export function hstore_slice_to_array(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const entries: HEntry = HEntry.of(HStore.at(hs, 1));
  const ptr: Ptr = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
  const key_array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  let aout: ArrayType = null;
  const key_datums = [null] as Arr<Arr<Datum>>;
  const key_nulls = [null] as Arr<Arr<boolean>>;
  let out_datums: Arr<Datum> = null;
  let out_nulls: Arr<boolean> = null;
  const key_count = [0];
  let i: number = 0;
  deconstruct_array_builtin(key_array, TEXTOID, key_datums, key_nulls, key_count);
  if (key_count[0] === 0) {
    aout = construct_empty_array(TEXTOID);
    return aout ?? 0;
  }
  out_datums = newArray<Datum>(key_count[0], 0);
  out_nulls = newArray(key_count[0], false);
  for (i = 0; i < key_count[0]; ++i) {
    const key: Ptr = DatumGetPointer(key_datums[0][i]);
    let idx: number = 0;
    if (key_nulls[0][i]) {
      idx = -1;
    } else {
      idx = hstoreFindKey(hs, null, VARDATA(key), VARSIZE(key) - VARHDRSZ | 0);
    }
    if (idx < 0 || (HEntry.at(entries, 2 * idx + 1).entry & 0x40000000) !== 0) {
      out_nulls[i] = true;
      out_datums[i] = 0;
    } else {
      out_datums[i] = cstring_to_text_with_len(ptr.$add((HEntry.at(entries, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * idx + 1), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * idx + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * idx + 1), -1).entry & 0x3fffffff)) >>> 0) | 0) ?? 0;
      out_nulls[i] = false;
    }
  }
  aout = construct_md_array(out_datums, out_nulls, key_array.ndim, arrAt(key_array.$add(ArrayType.$size), "i32"), arrAt(key_array.$add(ArrayType.$size + (4 * key_array.ndim)), "i32"), TEXTOID, -1, false, TYPALIGN_INT);
  return aout ?? 0;
}

let pg_finfo_hstore_slice_to_hstore$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_slice_to_hstore(): Pg_finfo_record {
  return pg_finfo_hstore_slice_to_hstore$my_finfo;
}

export function hstore_slice_to_hstore(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const entries: HEntry = HEntry.of(HStore.at(hs, 1));
  const ptr: Ptr = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
  const key_array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  let out: HStore = null;
  const nkeys = [0];
  const key_pairs: Pairs = hstoreArrayToPairs(key_array, nkeys);
  let out_pairs: Pairs = null;
  let bufsiz: number = 0;
  const lastidx = [0];
  let i: number = 0;
  let out_count: number = 0;
  if (nkeys[0] === 0) {
    out = hstorePairs(null, 0, 0);
    return out ?? 0;
  }
  // hstoreArrayToPairs() checked overflow
  out_pairs = allocObjs(Pairs, nkeys[0]);
  bufsiz = 0;
  // we exploit the fact that the pairs list is already sorted into strictly
  // increasing order to narrow the hstoreFindKey search; each search can
  // start one entry past the previous "found" entry, or at the lower bound
  // of the last search.
  for (i = 0; i < nkeys[0]; ++i) {
    const idx: number = hstoreFindKey(hs, lastidx, Pairs.at(key_pairs, i).key, Pairs.at(key_pairs, i).keylen | 0);
    if (idx >= 0) {
      Pairs.at(out_pairs, out_count).key = Pairs.at(key_pairs, i).key;
      bufsiz = bufsiz + (Pairs.at(out_pairs, out_count).keylen = Pairs.at(key_pairs, i).keylen) | 0;
      Pairs.at(out_pairs, out_count).val = ptr.$add((HEntry.at(entries, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * idx + 1), -1).entry & 0x3fffffff);
      bufsiz = bufsiz + (Pairs.at(out_pairs, out_count).vallen = (HEntry.at(entries, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * idx + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * idx + 1), -1).entry & 0x3fffffff)) >>> 0) | 0;
      Pairs.at(out_pairs, out_count).isnull = (HEntry.at(entries, 2 * idx + 1).entry & 0x40000000) !== 0;
      Pairs.at(out_pairs, out_count).needfree = false;
      ++out_count;
    }
  }
  // we don't use hstoreUniquePairs here because we know that the pairs list
  // is already sorted and uniq'ed.
  out = hstorePairs(out_pairs, out_count, bufsiz);
  return out ?? 0;
}

let pg_finfo_hstore_akeys$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_akeys(): Pg_finfo_record {
  return pg_finfo_hstore_akeys$my_finfo;
}

export function hstore_akeys(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  let d: Arr<Datum> = null;
  let a: ArrayType = null;
  const entries: HEntry = HEntry.of(HStore.at(hs, 1));
  const base: Ptr = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
  const count: number = hs.size_ & 0xfffffff | 0;
  let i: number = 0;
  if (count === 0) {
    a = construct_empty_array(TEXTOID);
    return a ?? 0;
  }
  d = newArray<Datum>(count, 0);
  for (i = 0; i < count; ++i) {
    const t: Ptr = cstring_to_text_with_len(base.$add((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0);
    d[i] = t ?? 0;
  }
  a = construct_array_builtin(d, count, TEXTOID);
  return a ?? 0;
}

let pg_finfo_hstore_avals$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_avals(): Pg_finfo_record {
  return pg_finfo_hstore_avals$my_finfo;
}

export function hstore_avals(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  let d: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let a: ArrayType = null;
  const entries: HEntry = HEntry.of(HStore.at(hs, 1));
  const base: Ptr = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
  const count = [hs.size_ & 0xfffffff | 0];
  const lb = [1];
  let i: number = 0;
  if (count[0] === 0) {
    a = construct_empty_array(TEXTOID);
    return a ?? 0;
  }
  d = newArray<Datum>(count[0], 0);
  nulls = newArray(count[0], false);
  for (i = 0; i < count[0]; ++i) {
    if ((HEntry.at(entries, 2 * i + 1).entry & 0x40000000) !== 0) {
      d[i] = 0;
      nulls[i] = true;
    } else {
      const item: Ptr = cstring_to_text_with_len(base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0);
      d[i] = item ?? 0;
      nulls[i] = false;
    }
  }
  a = construct_md_array(d, nulls, 1, count, lb, TEXTOID, -1, false, TYPALIGN_INT);
  return a ?? 0;
}

export function hstore_to_array_internal(hs: HStore, ndims: number): ArrayType {
  const entries: HEntry = HEntry.of(HStore.at(hs, 1));
  const base: Ptr = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
  const count: number = hs.size_ & 0xfffffff | 0;
  let out_datums: Arr<Datum> = null;
  let out_nulls: Arr<boolean> = null;
  let i: number = 0;
  if (count === 0 || ndims === 0) {
    return construct_empty_array(TEXTOID);
  }
  const out_size = new Int32Array([0, 2]);
  out_size[0] = Math.trunc(count * 2 / ndims);
  out_datums = allocArr("datum", 8 * count * 2);
  out_nulls = allocArr("bool", 1 * count * 2);
  for (i = 0; i < count; ++i) {
    const key: Ptr = cstring_to_text_with_len(base.$add((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0);
    out_datums[i * 2] = key ?? 0;
    out_nulls[i * 2] = false;
    if ((HEntry.at(entries, 2 * i + 1).entry & 0x40000000) !== 0) {
      out_datums[i * 2 + 1] = 0;
      out_nulls[i * 2 + 1] = true;
    } else {
      const item: Ptr = cstring_to_text_with_len(base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0);
      out_datums[i * 2 + 1] = item ?? 0;
      out_nulls[i * 2 + 1] = false;
    }
  }
  const lb = new Int32Array([1, 1]);
  return construct_md_array(out_datums, out_nulls, ndims, out_size, lb, TEXTOID, -1, false, TYPALIGN_INT);
}

let pg_finfo_hstore_to_array$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_to_array(): Pg_finfo_record {
  return pg_finfo_hstore_to_array$my_finfo;
}

export function hstore_to_array(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const out: ArrayType = hstore_to_array_internal(hs, 1);
  return out ?? 0;
}

let pg_finfo_hstore_to_matrix$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_to_matrix(): Pg_finfo_record {
  return pg_finfo_hstore_to_matrix$my_finfo;
}

export function hstore_to_matrix(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const out: ArrayType = hstore_to_array_internal(hs, 2);
  return out ?? 0;
}

/**
 * Common initialization function for the various set-returning
 * funcs. fcinfo is only passed if the function is to return a
 * composite; it will be used to look up the return tupledesc.
 * we stash a copy of the hstore in the multi-call context in
 * case it was originally toasted. (At least I assume that's why;
 * there was no explanatory comment in the original code. --AG)
 */
export function setup_firstcall(funcctx: FuncCallContext, hs: HStore, fcinfo: FunctionCallInfoBaseData): void {
  let oldcontext: MemoryContextData = null;
  let st: HStore = null;
  oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
  st = HStore.palloc(VARSIZE(hs));
  memcpy(st, hs, VARSIZE(hs));
  funcctx.user_fctx = st;
  if (fcinfo) {
    const tupdesc = [null] as Arr<TupleDescData>;
    // Build a tuple descriptor for our result type
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 869, 'setup_firstcall')("return type must be a row type");
    }
    funcctx.tuple_desc = BlessTupleDesc(tupdesc[0]);
  }
  MemoryContextSwitchTo(oldcontext);
}

let pg_finfo_hstore_skeys$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_skeys(): Pg_finfo_record {
  return pg_finfo_hstore_skeys$my_finfo;
}

export function hstore_skeys(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let hs: HStore = null;
  let i: number = 0;
  if (fcinfo.flinfo.fn_extra === null) {
    hs = hstoreUpgrade(fcinfo.args[0].value);
    funcctx = init_MultiFuncCall(fcinfo);
    setup_firstcall(funcctx, hs, null);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  hs = HStore.of(funcctx.user_fctx);
  i = Number(BigInt.asIntN(32, funcctx.call_cntr));
  if (i >>> 0 < (hs.size_ & 0xfffffff)) {
    const entries: HEntry = HEntry.of(HStore.at(hs, 1));
    let item: Ptr = null;
    item = cstring_to_text_with_len(HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0).$add((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return item ?? 0;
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

let pg_finfo_hstore_svals$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_svals(): Pg_finfo_record {
  return pg_finfo_hstore_svals$my_finfo;
}

export function hstore_svals(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let hs: HStore = null;
  let i: number = 0;
  if (fcinfo.flinfo.fn_extra === null) {
    hs = hstoreUpgrade(fcinfo.args[0].value);
    funcctx = init_MultiFuncCall(fcinfo);
    setup_firstcall(funcctx, hs, null);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  hs = HStore.of(funcctx.user_fctx);
  i = Number(BigInt.asIntN(32, funcctx.call_cntr));
  if (i >>> 0 < (hs.size_ & 0xfffffff)) {
    const entries: HEntry = HEntry.of(HStore.at(hs, 1));
    if ((HEntry.at(entries, 2 * i + 1).entry & 0x40000000) !== 0) {
      let rsi: ReturnSetInfo = null;
      // ugly ugly ugly. why no macro for this?
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      fcinfo.isnull = true;
      return 0;
    } else {
      let item: Ptr = null;
      item = cstring_to_text_with_len(HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0).$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0);
      {
        let rsi: ReturnSetInfo = null;
        funcctx.call_cntr++;
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprMultipleResult;
        return item ?? 0;
      }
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

let pg_finfo_hstore_contains$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_contains(): Pg_finfo_record {
  return pg_finfo_hstore_contains$my_finfo;
}

export function hstore_contains(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const tmpl: HStore = hstoreUpgrade(fcinfo.args[1].value);
  let res: boolean = true;
  const te: HEntry = HEntry.of(HStore.at(tmpl, 1));
  const tstr: Ptr = HEntry.at(HEntry.of(HStore.at(tmpl, 1)), Math.imul(tmpl.size_ & 0xfffffff, 2) >>> 0);
  const ve: HEntry = HEntry.of(HStore.at(val, 1));
  const vstr: Ptr = HEntry.at(HEntry.of(HStore.at(val, 1)), Math.imul(val.size_ & 0xfffffff, 2) >>> 0);
  const tcount: number = tmpl.size_ & 0xfffffff | 0;
  const lastidx = [0];
  let i: number = 0;
  // we exploit the fact that keys in "tmpl" are in strictly increasing
  // order to narrow the hstoreFindKey search; each search can start one
  // entry past the previous "found" entry, or at the lower bound of the
  // search
  for (i = 0; res && i < tcount; ++i) {
    const idx: number = hstoreFindKey(val, lastidx, tstr.$add((HEntry.at(te, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(te, 2 * i), -1).entry & 0x3fffffff), ((HEntry.at(te, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(te, 2 * i).entry & 0x3fffffff : ((HEntry.at(te, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(te, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0);
    if (idx >= 0) {
      const nullval: boolean = (HEntry.at(te, 2 * i + 1).entry & 0x40000000) !== 0;
      const vallen: number = ((HEntry.at(te, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(te, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(te, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(te, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0;
      if (nullval !== ((HEntry.at(ve, 2 * idx + 1).entry & 0x40000000) !== 0) || !nullval && (vallen >>> 0 !== ((HEntry.at(ve, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(ve, 2 * idx + 1).entry & 0x3fffffff : ((HEntry.at(ve, 2 * idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(ve, 2 * idx + 1), -1).entry & 0x3fffffff)) >>> 0) || memcmp(tstr.$add((HEntry.at(te, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(te, 2 * i + 1), -1).entry & 0x3fffffff), vstr.$add((HEntry.at(ve, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(ve, 2 * idx + 1), -1).entry & 0x3fffffff), vallen) !== 0)) {
        res = false;
      }
    } else {
      res = false;
    }
  }
  return BoolGetDatum(res);
}

let pg_finfo_hstore_contained$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_contained(): Pg_finfo_record {
  return pg_finfo_hstore_contained$my_finfo;
}

export function hstore_contained(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall2Coll(hstore_contains, 0, fcinfo.args[1].value, fcinfo.args[0].value);
}

let pg_finfo_hstore_each$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_each(): Pg_finfo_record {
  return pg_finfo_hstore_each$my_finfo;
}

export function hstore_each(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let hs: HStore = null;
  let i: number = 0;
  if (fcinfo.flinfo.fn_extra === null) {
    hs = hstoreUpgrade(fcinfo.args[0].value);
    funcctx = init_MultiFuncCall(fcinfo);
    setup_firstcall(funcctx, hs, fcinfo);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  hs = HStore.of(funcctx.user_fctx);
  i = Number(BigInt.asIntN(32, funcctx.call_cntr));
  if (i >>> 0 < (hs.size_ & 0xfffffff)) {
    const entries: HEntry = HEntry.of(HStore.at(hs, 1));
    const ptr: Ptr = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
    let res: Datum = 0;
    let item: Ptr = null;
    let tuple: HeapTupleData = null;
    item = cstring_to_text_with_len(ptr.$add((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0);
    const dvalues = newArray<Datum>(2, 0);
    dvalues[0] = item ?? 0;
    const nulls = [false, false];
    if ((HEntry.at(entries, 2 * i + 1).entry & 0x40000000) !== 0) {
      dvalues[1] = 0;
      nulls[1] = true;
    } else {
      item = cstring_to_text_with_len(ptr.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0);
      dvalues[1] = item ?? 0;
    }
    tuple = heap_form_tuple(funcctx.tuple_desc, dvalues, nulls);
    res = HeapTupleGetDatum(tuple);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return res;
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
 * btree sort order for hstores isn't intended to be useful; we really only
 * care about equality versus non-equality.  we compare the entire string
 * buffer first, then the entry pos array.
 */
let pg_finfo_hstore_cmp$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_cmp(): Pg_finfo_record {
  return pg_finfo_hstore_cmp$my_finfo;
}

export function hstore_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs1: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const hs2: HStore = hstoreUpgrade(fcinfo.args[1].value);
  const hcount1: number = hs1.size_ & 0xfffffff | 0;
  const hcount2: number = hs2.size_ & 0xfffffff | 0;
  let res: number = 0;
  if (hcount1 === 0 || hcount2 === 0) {
    // if either operand is empty, and the other is nonempty, the nonempty
    // one is larger. If both are empty they are equal.
    if (hcount1 > 0) {
      res = 1;
    } else if (hcount2 > 0) {
      res = -1;
    }
  } else {
    // here we know both operands are nonempty
    const str1: Ptr = HEntry.at(HEntry.of(HStore.at(hs1, 1)), Math.imul(hs1.size_ & 0xfffffff, 2) >>> 0);
    const str2: Ptr = HEntry.at(HEntry.of(HStore.at(hs2, 1)), Math.imul(hs2.size_ & 0xfffffff, 2) >>> 0);
    const ent1: HEntry = HEntry.of(HStore.at(hs1, 1));
    const ent2: HEntry = HEntry.of(HStore.at(hs2, 1));
    const len1: number = HEntry.at(ent1, 2 * hcount1 - 1).entry & 0x3fffffff;
    const len2: number = HEntry.at(ent2, 2 * hcount2 - 1).entry & 0x3fffffff;
    res = memcmp(str1, str2, len1 < len2 ? len1 : len2);
    if (res === 0) {
      if (len1 > len2) {
        res = 1;
      } else if (len1 < len2) {
        res = -1;
      } else if (hcount1 > hcount2) {
        res = 1;
      } else if (hcount2 > hcount1) {
        res = -1;
      } else {
        const count: number = hcount1 * 2;
        let i: number = 0;
        for (i = 0; i < count; ++i) {
          if ((HEntry.at(ent1, i).entry & 0x3fffffff) !== (HEntry.at(ent2, i).entry & 0x3fffffff) || (HEntry.at(ent1, i).entry & 0x40000000) !== 0 !== ((HEntry.at(ent2, i).entry & 0x40000000) !== 0)) {
            break;
          }
        }
        if (i < count) {
          if ((HEntry.at(ent1, i).entry & 0x3fffffff) < (HEntry.at(ent2, i).entry & 0x3fffffff)) {
            res = -1;
          } else if ((HEntry.at(ent1, i).entry & 0x3fffffff) > (HEntry.at(ent2, i).entry & 0x3fffffff)) {
            res = 1;
          } else if ((HEntry.at(ent1, i).entry & 0x40000000) !== 0) {
            res = 1;
          } else if ((HEntry.at(ent2, i).entry & 0x40000000) !== 0) {
            res = -1;
          }
        }
      }
    } else {
      res = res > 0 ? 1 : -1;
    }
  }
  // this is a btree support function; this is one of the few places where
  // memory needs to be explicitly freed.
  if (!samePtr(hs1, HStore.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(hs1);
  }
  if (!samePtr(hs2, HStore.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(hs2);
  }
  return Int32GetDatum(res);
}

let pg_finfo_hstore_eq$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_eq(): Pg_finfo_record {
  return pg_finfo_hstore_eq$my_finfo;
}

export function hstore_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const res: number = DatumGetInt32(DirectFunctionCall2Coll(hstore_cmp, 0, fcinfo.args[0].value, fcinfo.args[1].value));
  return BoolGetDatum(res === 0);
}

let pg_finfo_hstore_ne$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_ne(): Pg_finfo_record {
  return pg_finfo_hstore_ne$my_finfo;
}

export function hstore_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const res: number = DatumGetInt32(DirectFunctionCall2Coll(hstore_cmp, 0, fcinfo.args[0].value, fcinfo.args[1].value));
  return BoolGetDatum(res !== 0);
}

let pg_finfo_hstore_gt$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_gt(): Pg_finfo_record {
  return pg_finfo_hstore_gt$my_finfo;
}

export function hstore_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const res: number = DatumGetInt32(DirectFunctionCall2Coll(hstore_cmp, 0, fcinfo.args[0].value, fcinfo.args[1].value));
  return BoolGetDatum(res > 0);
}

let pg_finfo_hstore_ge$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_ge(): Pg_finfo_record {
  return pg_finfo_hstore_ge$my_finfo;
}

export function hstore_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const res: number = DatumGetInt32(DirectFunctionCall2Coll(hstore_cmp, 0, fcinfo.args[0].value, fcinfo.args[1].value));
  return BoolGetDatum(res >= 0);
}

let pg_finfo_hstore_lt$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_lt(): Pg_finfo_record {
  return pg_finfo_hstore_lt$my_finfo;
}

export function hstore_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const res: number = DatumGetInt32(DirectFunctionCall2Coll(hstore_cmp, 0, fcinfo.args[0].value, fcinfo.args[1].value));
  return BoolGetDatum(res < 0);
}

let pg_finfo_hstore_le$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_le(): Pg_finfo_record {
  return pg_finfo_hstore_le$my_finfo;
}

export function hstore_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const res: number = DatumGetInt32(DirectFunctionCall2Coll(hstore_cmp, 0, fcinfo.args[0].value, fcinfo.args[1].value));
  return BoolGetDatum(res <= 0);
}

let pg_finfo_hstore_hash$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_hash(): Pg_finfo_record {
  return pg_finfo_hstore_hash$my_finfo;
}

export function hstore_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const hval: Datum = hash_any(VARDATA(hs), VARSIZE(hs) - VARHDRSZ | 0);
  // This (along with hstore_hash_extended) is the only place in the code
  // that cares whether the overall varlena size exactly matches the true
  // data size; this assertion should be maintained by all the other code,
  // but we make it explicit here.
  if (!samePtr(hs, HStore.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(hs);
  }
  return hval;
}

let pg_finfo_hstore_hash_extended$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_hash_extended(): Pg_finfo_record {
  return pg_finfo_hstore_hash_extended$my_finfo;
}

export function hstore_hash_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const seed: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value));
  let hval: Datum = 0;
  hval = hash_any_extended(VARDATA(hs), VARSIZE(hs) - VARHDRSZ | 0, seed);
  // See comment in hstore_hash
  if (!samePtr(hs, HStore.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(hs);
  }
  return hval;
}
