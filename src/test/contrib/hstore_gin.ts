// contrib/hstore/hstore_gin.c
import { deconstruct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { DirectFunctionCall2Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { GIN_SEARCH_MODE_ALL } from '../../include/access/gin.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { Arr, Datum, Ptr, allocArr, asArr, memcpy, newArray, struct } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetPointer, DatumGetUInt16, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { palloc } from '../../runtime/memory.ts';
import { HEntry, HStore, HStoreContainsStrategyNumber, HStoreExistsAllStrategyNumber, HStoreExistsAnyStrategyNumber, HStoreExistsStrategyNumber } from './hstore.ts';
import { hstoreUpgrade } from './hstore_compat.ts';
import type { StrategyNumber } from '../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

export const KEYFLAG = 75;
export const NULLFLAG = 78;
export const VALFLAG = 86;

/** For error reports. */
const $c = 'hstore_gin.c';

/**
 * When using a GIN index for hstore, we choose to index both keys and values.
 * The storage format is "text" values, with K, V, or N prepended to the string
 * to indicate key, value, or null values.  (As of 9.1 it might be better to
 * store null values as nulls, but we'll keep it this way for on-disk
 * compatibility.)
 */
let pg_finfo_gin_extract_hstore$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_gin_extract_hstore(): Pg_finfo_record {
  return pg_finfo_gin_extract_hstore$my_finfo;
}

/** Build an indexable text value */
export function makeitem(str: Ptr, len: number, flag: number): Ptr {
  let item: Ptr = null;
  item = palloc(VARHDRSZ + len + 1);
  SET_VARSIZE(item, VARHDRSZ + len + 1);
  VARDATA(item).$put(0, flag);
  if (str !== null && len > 0) {
    memcpy(VARDATA(item).$add(1), str, len);
  }
  return item;
}

export function gin_extract_hstore(fcinfo: FunctionCallInfoBaseData): Datum {
  const hs: HStore = hstoreUpgrade(fcinfo.args[0].value);
  const nentries: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  let entries: Arr<Datum> = null;
  const hsent: HEntry = HEntry.of(HStore.at(hs, 1));
  const ptr: Ptr = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
  const count: number = hs.size_ & 0xfffffff | 0;
  let i: number = 0;
  nentries[0] = 2 * count;
  if (count) {
    entries = allocArr("datum", 16 * count);
  }
  for (i = 0; i < count; ++i) {
    let item: Ptr = null;
    item = makeitem(ptr.$add((HEntry.at(hsent, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(hsent, 2 * i), -1).entry & 0x3fffffff), ((HEntry.at(hsent, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(hsent, 2 * i).entry & 0x3fffffff : ((HEntry.at(hsent, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(hsent, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0, KEYFLAG);
    entries[2 * i] = item ?? 0;
    if ((HEntry.at(hsent, 2 * i + 1).entry & 0x40000000) !== 0) {
      item = makeitem(null, 0, NULLFLAG);
    } else {
      item = makeitem(ptr.$add((HEntry.at(hsent, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(hsent, 2 * i + 1), -1).entry & 0x3fffffff), ((HEntry.at(hsent, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(hsent, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(hsent, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(hsent, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0, VALFLAG);
    }
    entries[2 * i + 1] = item ?? 0;
  }
  return entries ?? 0;
}

let pg_finfo_gin_extract_hstore_query$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_gin_extract_hstore_query(): Pg_finfo_record {
  return pg_finfo_gin_extract_hstore_query$my_finfo;
}

export function gin_extract_hstore_query(fcinfo: FunctionCallInfoBaseData): Datum {
  const nentries: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const searchMode: Arr<number> = asArr(DatumGetPointer(fcinfo.args[6].value), "i32");
  let entries: Arr<Datum> = null;
  if (strategy === HStoreContainsStrategyNumber) {
    // Query is an hstore, so just apply gin_extract_hstore...
    entries = DatumGetPointer(DirectFunctionCall2Coll(gin_extract_hstore, 0, fcinfo.args[0].value, nentries ?? 0));
    // ... except that "contains {}" requires a full index scan
    if (entries === null) {
      searchMode[0] = GIN_SEARCH_MODE_ALL;
    }
  } else if (strategy === HStoreExistsStrategyNumber) {
    const query: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    let item: Ptr = null;
    nentries[0] = 1;
    entries = newArray<Datum>(1, 0);
    item = makeitem(VARDATA_ANY(query), VARSIZE_ANY_EXHDR(query) | 0, KEYFLAG);
    entries[0] = item ?? 0;
  } else if (strategy === HStoreExistsAnyStrategyNumber || strategy === HStoreExistsAllStrategyNumber) {
    const query: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
    const key_datums = [null] as Arr<Arr<Datum>>;
    const key_nulls = [null] as Arr<Arr<boolean>>;
    const key_count = [0];
    let i: number = 0;
    let j: number = 0;
    let item: Ptr = null;
    deconstruct_array_builtin(query, TEXTOID, key_datums, key_nulls, key_count);
    entries = newArray<Datum>(key_count[0], 0);
    for (i = 0, j = 0; i < key_count[0]; ++i) {
      // Nulls in the array are ignored, cf hstoreArrayToPairs
      if (key_nulls[0][i]) {
        continue;
      }
      item = makeitem(VARDATA(DatumGetPointer(key_datums[0][i])), VARSIZE(DatumGetPointer(key_datums[0][i])) - VARHDRSZ | 0, KEYFLAG);
      entries[j++] = item ?? 0;
    }
    nentries[0] = j;
    // ExistsAll with no keys should match everything
    if (j === 0 && strategy === HStoreExistsAllStrategyNumber) {
      searchMode[0] = GIN_SEARCH_MODE_ALL;
    }
  } else {
    throw elog(21, $c, 141, 'gin_extract_hstore_query')("unrecognized strategy number: %d", strategy);
    entries = null; // keep compiler quiet
  }
  return entries ?? 0;
}

let pg_finfo_gin_consistent_hstore$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_gin_consistent_hstore(): Pg_finfo_record {
  return pg_finfo_gin_consistent_hstore$my_finfo;
}

export function gin_consistent_hstore(fcinfo: FunctionCallInfoBaseData): Datum {
  const check: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[0].value), "bool");
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[1].value);
  const nkeys: number = DatumGetInt32(fcinfo.args[3].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[5].value), "bool");
  let res: boolean = true;
  let i: number = 0;
  if (strategy === HStoreContainsStrategyNumber) {
    // Index doesn't have information about correspondence of keys and
    // values, so we need recheck.  However, if not all the keys are
    // present, we can fail at once.
    recheck[0] = true;
    for (i = 0; i < nkeys; i++) {
      if (!check[i]) {
        res = false;
        break;
      }
    }
  } else if (strategy === HStoreExistsStrategyNumber) {
    // Existence of key is guaranteed in default search mode
    recheck[0] = false;
    res = true;
  } else if (strategy === HStoreExistsAnyStrategyNumber) {
    // Existence of key is guaranteed in default search mode
    recheck[0] = false;
    res = true;
  } else if (strategy === HStoreExistsAllStrategyNumber) {
    // Testing for all the keys being present gives an exact result
    recheck[0] = false;
    for (i = 0; i < nkeys; i++) {
      if (!check[i]) {
        res = false;
        break;
      }
    }
  } else {
    throw elog(21, $c, 209, 'gin_consistent_hstore')("unrecognized strategy number: %d", strategy);
  }
  return BoolGetDatum(res);
}
