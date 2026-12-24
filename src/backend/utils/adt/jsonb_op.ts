// jsonb_op.c
//  Special operators for jsonb only, used by various index access methods
//
// Copyright (c) 2014-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/jsonb_op.c
import { deconstruct_array_builtin } from './arrayfuncs.ts';
import { JsonbDeepContains, JsonbHashScalarValue, JsonbHashScalarValueExtended, JsonbIteratorInit, JsonbIteratorNext, compareJsonbContainers, findJsonbValueFromContainer } from './jsonb_util.ts';
import { pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { JB_FARRAY, JB_FOBJECT, Jsonb, JsonbValue, WJB_BEGIN_ARRAY, WJB_BEGIN_OBJECT, WJB_DONE, WJB_ELEM, WJB_END_ARRAY, WJB_END_OBJECT, WJB_KEY, WJB_VALUE, jbvString } from '../../../include/utils/jsonb.ts';
import { DatumGetJsonbP } from '../../../include/utils/jsonb.inline.ts';
import { Arr, Datum, Ptr, arrAt, readU32, samePtr } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt64, DatumGetPointer, Int32GetDatum, UInt64GetDatum, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { JsonbIterator, JsonbIteratorToken } from '../../../include/utils/jsonb.ts';

/** For error reports. */
const $c = 'jsonb_op.c';

export function jsonb_exists(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let v: JsonbValue = null;
  const kval = new JsonbValue();
  // We only match Object keys (which are naturally always Strings), or
  // string elements in arrays.  In particular, we do not match non-string
  // scalar elements.  Existence of a key/element is only considered at the
  // top level.  No recursion occurs.
  kval.type = jbvString;
  kval.val.string.val = VARDATA_ANY(key);
  kval.val.string.len = VARSIZE_ANY_EXHDR(key) | 0;
  v = findJsonbValueFromContainer(jb.root, JB_FOBJECT | JB_FARRAY, kval);
  return BoolGetDatum(v !== null);
}

export function jsonb_exists_any(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const keys: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  let i: number = 0;
  const key_datums = [null] as Arr<Arr<Datum>>;
  const key_nulls = [null] as Arr<Arr<boolean>>;
  const elem_count = [0];
  deconstruct_array_builtin(keys, TEXTOID, key_datums, key_nulls, elem_count);
  for (i = 0; i < elem_count[0]; i++) {
    if (key_nulls[0][i]) {
      continue;
    }
    const strVal = new JsonbValue();
    strVal.type = jbvString;
    // We rely on the array elements not being toasted
    strVal.val.string.val = VARDATA_ANY(DatumGetPointer(key_datums[0][i]));
    strVal.val.string.len = VARSIZE_ANY_EXHDR(DatumGetPointer(key_datums[0][i])) | 0;
    if (findJsonbValueFromContainer(jb.root, JB_FOBJECT | JB_FARRAY, strVal) !== null) {
      return BoolGetDatum(true);
    }
  }
  return BoolGetDatum(false);
}

export function jsonb_exists_all(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const keys: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  let i: number = 0;
  const key_datums = [null] as Arr<Arr<Datum>>;
  const key_nulls = [null] as Arr<Arr<boolean>>;
  const elem_count = [0];
  deconstruct_array_builtin(keys, TEXTOID, key_datums, key_nulls, elem_count);
  for (i = 0; i < elem_count[0]; i++) {
    if (key_nulls[0][i]) {
      continue;
    }
    const strVal = new JsonbValue();
    strVal.type = jbvString;
    // We rely on the array elements not being toasted
    strVal.val.string.val = VARDATA_ANY(DatumGetPointer(key_datums[0][i]));
    strVal.val.string.len = VARSIZE_ANY_EXHDR(DatumGetPointer(key_datums[0][i])) | 0;
    if (findJsonbValueFromContainer(jb.root, JB_FOBJECT | JB_FARRAY, strVal) === null) {
      return BoolGetDatum(false);
    }
  }
  return BoolGetDatum(true);
}

export function jsonb_contains(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const tmpl: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  const it1 = [null] as Arr<JsonbIterator>;
  const it2 = [null] as Arr<JsonbIterator>;
  if ((readU32(VARDATA(val)) & 0x20000000) !== 0 !== ((readU32(VARDATA(tmpl)) & 0x20000000) !== 0)) {
    return BoolGetDatum(false);
  }
  it1[0] = JsonbIteratorInit(val.root);
  it2[0] = JsonbIteratorInit(tmpl.root);
  return BoolGetDatum(JsonbDeepContains(it1, it2));
}

export function jsonb_contained(fcinfo: FunctionCallInfoBaseData): Datum {
  // Commutator of "contains"
  const tmpl: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const val: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  const it1 = [null] as Arr<JsonbIterator>;
  const it2 = [null] as Arr<JsonbIterator>;
  if ((readU32(VARDATA(val)) & 0x20000000) !== 0 !== ((readU32(VARDATA(tmpl)) & 0x20000000) !== 0)) {
    return BoolGetDatum(false);
  }
  it1[0] = JsonbIteratorInit(val.root);
  it2[0] = JsonbIteratorInit(tmpl.root);
  return BoolGetDatum(JsonbDeepContains(it1, it2));
}

export function jsonb_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const jba: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jbb: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  let res: boolean = false;
  res = compareJsonbContainers(jba.root, jbb.root) !== 0;
  if (!samePtr(jba, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jba);
  }
  if (!samePtr(jbb, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jbb);
  }
  return BoolGetDatum(res);
}

/** B-Tree operator class operators, support function */
export function jsonb_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const jba: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jbb: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  let res: boolean = false;
  res = compareJsonbContainers(jba.root, jbb.root) < 0;
  if (!samePtr(jba, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jba);
  }
  if (!samePtr(jbb, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jbb);
  }
  return BoolGetDatum(res);
}

export function jsonb_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const jba: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jbb: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  let res: boolean = false;
  res = compareJsonbContainers(jba.root, jbb.root) > 0;
  if (!samePtr(jba, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jba);
  }
  if (!samePtr(jbb, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jbb);
  }
  return BoolGetDatum(res);
}

export function jsonb_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const jba: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jbb: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  let res: boolean = false;
  res = compareJsonbContainers(jba.root, jbb.root) <= 0;
  if (!samePtr(jba, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jba);
  }
  if (!samePtr(jbb, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jbb);
  }
  return BoolGetDatum(res);
}

export function jsonb_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const jba: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jbb: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  let res: boolean = false;
  res = compareJsonbContainers(jba.root, jbb.root) >= 0;
  if (!samePtr(jba, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jba);
  }
  if (!samePtr(jbb, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jbb);
  }
  return BoolGetDatum(res);
}

export function jsonb_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const jba: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jbb: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  let res: boolean = false;
  res = compareJsonbContainers(jba.root, jbb.root) === 0;
  if (!samePtr(jba, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jba);
  }
  if (!samePtr(jbb, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jbb);
  }
  return BoolGetDatum(res);
}

export function jsonb_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const jba: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jbb: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  let res: number = 0;
  res = compareJsonbContainers(jba.root, jbb.root);
  if (!samePtr(jba, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jba);
  }
  if (!samePtr(jbb, Jsonb.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jbb);
  }
  return Int32GetDatum(res);
}

/** Hash operator class jsonb hashing function */
export function jsonb_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const it = [null] as Arr<JsonbIterator>;
  let r: JsonbIteratorToken = 0;
  const hash = [0];
  if ((jb.root.header & 0xfffffff) === 0) {
    return Int32GetDatum(0);
  }
  it[0] = JsonbIteratorInit(jb.root);
  const v = new JsonbValue();
  while ((r = JsonbIteratorNext(it, v, false)) !== WJB_DONE) {
    switch (r) {
      // Rotation is left to JsonbHashScalarValue()
      case WJB_BEGIN_ARRAY:
        hash[0] = (hash[0] ^ JB_FARRAY) >>> 0;
        break;
      case WJB_BEGIN_OBJECT:
        hash[0] = (hash[0] ^ JB_FOBJECT) >>> 0;
        break;
      case WJB_KEY:
      case WJB_VALUE:
      case WJB_ELEM:
        JsonbHashScalarValue(v, hash);
        break;
      case WJB_END_ARRAY:
      case WJB_END_OBJECT:
        break;
      default:
        throw elog(21, $c, 286, 'jsonb_hash')("invalid JsonbIteratorNext rc: %d", r | 0);
    }
  }
  if (!samePtr(jb, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jb);
  }
  return Int32GetDatum(hash[0] | 0);
}

export function jsonb_hash_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const seed: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value));
  const it = [null] as Arr<JsonbIterator>;
  let r: JsonbIteratorToken = 0;
  const hash = [0n];
  if ((jb.root.header & 0xfffffff) === 0) {
    return UInt64GetDatum(seed);
  }
  it[0] = JsonbIteratorInit(jb.root);
  const v = new JsonbValue();
  while ((r = JsonbIteratorNext(it, v, false)) !== WJB_DONE) {
    switch (r) {
      // Rotation is left to JsonbHashScalarValueExtended()
      case WJB_BEGIN_ARRAY:
        hash[0] = hash[0] ^ 4611686019501129728n;
        break;
      case WJB_BEGIN_OBJECT:
        hash[0] = hash[0] ^ 2305843009750564864n;
        break;
      case WJB_KEY:
      case WJB_VALUE:
      case WJB_ELEM:
        JsonbHashScalarValueExtended(v, hash, seed);
        break;
      case WJB_END_ARRAY:
      case WJB_END_OBJECT:
        break;
      default:
        throw elog(21, $c, 329, 'jsonb_hash_extended')("invalid JsonbIteratorNext rc: %d", r | 0);
    }
  }
  if (!samePtr(jb, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jb);
  }
  return UInt64GetDatum(hash[0]);
}
