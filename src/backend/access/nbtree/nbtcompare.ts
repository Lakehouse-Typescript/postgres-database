// nbtcompare.c
//   Comparison functions for btree access method.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/nbtree/nbtcompare.c
//
// NOTES
//
// These functions are stored in pg_amproc.  For each operator class
// defined on btrees, they compute
//
//       compare(a, b):
//           < 0 if a < b,
//           = 0 if a == b,
//           > 0 if a > b.
//
// The result is always an int32 regardless of the input datatype.
//
// Although any negative int32 is acceptable for reporting "<",
// and any positive int32 is acceptable for reporting ">", routines
// that work on 32-bit or wider datatypes can't just return "a - b".
// That could overflow and give the wrong answer.
//
// NOTE: it is critical that the comparison function impose a total order
// on all non-NULL values of the data type, and that the datatype's
// boolean comparison operators (= < >= etc) yield results consistent
// with the comparison routine.  Otherwise bad behavior may ensue.
// (For example, the comparison operators must NOT punt when faced with
// NAN or other funny values; you must devise some collation sequence for
// all such values.)  If the datatype is not trivial, this is most
// reliably done by having the boolean operators invoke the same
// three-way comparison code that the btree function does.  Therefore,
// this file contains only btree support for "trivial" datatypes ---
// all others are in the /utils/adt/ files that implement their datatypes.
//
// NOTE: these routines must not leak memory, since memory allocated
// during an index access won't be recovered till end of query.  This
// primarily affects comparison routines for toastable datatypes;
// they have to be careful to free any detoasted copy of an input datum.
//
// NOTE: we used to forbid comparison functions from returning INT_MIN,
// but that proves to be too error-prone because some platforms' versions
// of memcmp() etc can return INT_MIN.  As a means of stress-testing
// callers, this file can be compiled with STRESS_SORT_INT_MIN defined
// to cause many of these functions to return INT_MIN or INT_MAX instead of
// their customary -1/+1.  For production, though, that's not a good idea
// since users or third-party code might expect the traditional results.
import { check_valid_oidvector } from '../../utils/adt/oid.ts';
import { ssup_datum_int32_cmp, ssup_datum_signed_cmp } from '../../utils/sort/tuplesort.ts';
import { InvalidOid8, OID8_MAX, PG_INT16_MAX, PG_INT32_MAX, PG_INT32_MIN, PG_INT64_MAX, oidvector } from '../../../include/c.ts';
import { InvalidOid, OID_MAX } from '../../../include/postgres_ext.ts';
import { UCHAR_MAX } from '../../../include/system.ts';
import { Arr, Datum, toInt16, toInt8 } from '../../../runtime/c.ts';
import { BoolGetDatum, CharGetDatum, DatumGetBool, DatumGetChar, DatumGetInt16, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetObjectId8, DatumGetPointer, DatumGetUInt8, Int16GetDatum, Int32GetDatum, Int64GetDatum, ObjectId8GetDatum, ObjectIdGetDatum, UInt8GetDatum } from '../../../runtime/datum.ts';
import type { Oid8 } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SkipSupportData } from '../../../include/utils/skipsupport.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

export const A_GREATER_THAN_B = 1;
export const A_LESS_THAN_B = -1;

export function btboolcmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: boolean = DatumGetBool(fcinfo.args[0].value);
  const b: boolean = DatumGetBool(fcinfo.args[1].value);
  return Int32GetDatum(+a - +b);
}

export function bool_decrement(rel: RelationData, existing: Datum, underflow: Arr<boolean>): Datum {
  const bexisting: boolean = DatumGetBool(existing);
  if (bexisting === false) {
    // return value is undefined
    underflow[0] = true;
    return 0;
  }
  underflow[0] = false;
  return BoolGetDatum(+bexisting - 1 !== 0);
}

export function bool_increment(rel: RelationData, existing: Datum, overflow: Arr<boolean>): Datum {
  const bexisting: boolean = DatumGetBool(existing);
  if (bexisting === true) {
    // return value is undefined
    overflow[0] = true;
    return 0;
  }
  overflow[0] = false;
  return BoolGetDatum(+bexisting + 1 !== 0);
}

export function btboolskipsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const sksup: SkipSupportData = DatumGetPointer(fcinfo.args[0].value);
  sksup.decrement = bool_decrement;
  sksup.increment = bool_increment;
  sksup.low_elem = BoolGetDatum(false);
  sksup.high_elem = BoolGetDatum(true);
  return 0;
}

export function btint2cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: number = DatumGetInt16(fcinfo.args[0].value);
  const b: number = DatumGetInt16(fcinfo.args[1].value);
  return Int32GetDatum(a - b);
}

export function btint2fastcmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const a: number = DatumGetInt16(x);
  const b: number = DatumGetInt16(y);
  return a - b;
}

export function btint2sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = btint2fastcmp;
  return 0;
}

export function int2_decrement(rel: RelationData, existing: Datum, underflow: Arr<boolean>): Datum {
  const iexisting: number = DatumGetInt16(existing);
  if (iexisting === -32768) {
    // return value is undefined
    underflow[0] = true;
    return 0;
  }
  underflow[0] = false;
  return Int16GetDatum(toInt16(iexisting - 1));
}

export function int2_increment(rel: RelationData, existing: Datum, overflow: Arr<boolean>): Datum {
  const iexisting: number = DatumGetInt16(existing);
  if (iexisting === PG_INT16_MAX) {
    // return value is undefined
    overflow[0] = true;
    return 0;
  }
  overflow[0] = false;
  return Int16GetDatum(toInt16(iexisting + 1));
}

export function btint2skipsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const sksup: SkipSupportData = DatumGetPointer(fcinfo.args[0].value);
  sksup.decrement = int2_decrement;
  sksup.increment = int2_increment;
  sksup.low_elem = Int16GetDatum(-32768);
  sksup.high_elem = Int16GetDatum(PG_INT16_MAX);
  return 0;
}

export function btint4cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: number = DatumGetInt32(fcinfo.args[0].value);
  const b: number = DatumGetInt32(fcinfo.args[1].value);
  if (a > b) {
    return Int32GetDatum(1);
  } else if (a === b) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

export function btint4sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = ssup_datum_int32_cmp;
  return 0;
}

export function int4_decrement(rel: RelationData, existing: Datum, underflow: Arr<boolean>): Datum {
  const iexisting: number = DatumGetInt32(existing);
  if (iexisting === PG_INT32_MIN) {
    // return value is undefined
    underflow[0] = true;
    return 0;
  }
  underflow[0] = false;
  return Int32GetDatum(iexisting - 1);
}

export function int4_increment(rel: RelationData, existing: Datum, overflow: Arr<boolean>): Datum {
  const iexisting: number = DatumGetInt32(existing);
  if (iexisting === PG_INT32_MAX) {
    // return value is undefined
    overflow[0] = true;
    return 0;
  }
  overflow[0] = false;
  return Int32GetDatum(iexisting + 1);
}

export function btint4skipsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const sksup: SkipSupportData = DatumGetPointer(fcinfo.args[0].value);
  sksup.decrement = int4_decrement;
  sksup.increment = int4_increment;
  sksup.low_elem = Int32GetDatum(PG_INT32_MIN);
  sksup.high_elem = Int32GetDatum(PG_INT32_MAX);
  return 0;
}

export function btint8cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: bigint = DatumGetInt64(fcinfo.args[0].value);
  const b: bigint = DatumGetInt64(fcinfo.args[1].value);
  if (a > b) {
    return Int32GetDatum(1);
  } else if (a === b) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

export function btint8sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = ssup_datum_signed_cmp;
  return 0;
}

export function int8_decrement(rel: RelationData, existing: Datum, underflow: Arr<boolean>): Datum {
  const iexisting: bigint = DatumGetInt64(existing);
  if (iexisting === -9223372036854775808n) {
    // return value is undefined
    underflow[0] = true;
    return 0;
  }
  underflow[0] = false;
  return Int64GetDatum(BigInt.asIntN(64, iexisting - 1n));
}

export function int8_increment(rel: RelationData, existing: Datum, overflow: Arr<boolean>): Datum {
  const iexisting: bigint = DatumGetInt64(existing);
  if (iexisting === PG_INT64_MAX) {
    // return value is undefined
    overflow[0] = true;
    return 0;
  }
  overflow[0] = false;
  return Int64GetDatum(BigInt.asIntN(64, iexisting + 1n));
}

export function btint8skipsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const sksup: SkipSupportData = DatumGetPointer(fcinfo.args[0].value);
  sksup.decrement = int8_decrement;
  sksup.increment = int8_increment;
  sksup.low_elem = Int64GetDatum(-9223372036854775808n);
  sksup.high_elem = Int64GetDatum(PG_INT64_MAX);
  return 0;
}

export function btint48cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: number = DatumGetInt32(fcinfo.args[0].value);
  const b: bigint = DatumGetInt64(fcinfo.args[1].value);
  if (BigInt(a) > b) {
    return Int32GetDatum(1);
  } else if (BigInt(a) === b) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

export function btint84cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: bigint = DatumGetInt64(fcinfo.args[0].value);
  const b: number = DatumGetInt32(fcinfo.args[1].value);
  if (a > BigInt(b)) {
    return Int32GetDatum(1);
  } else if (a === BigInt(b)) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

export function btint24cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: number = DatumGetInt16(fcinfo.args[0].value);
  const b: number = DatumGetInt32(fcinfo.args[1].value);
  if (a > b) {
    return Int32GetDatum(1);
  } else if (a === b) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

export function btint42cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: number = DatumGetInt32(fcinfo.args[0].value);
  const b: number = DatumGetInt16(fcinfo.args[1].value);
  if (a > b) {
    return Int32GetDatum(1);
  } else if (a === b) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

export function btint28cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: number = DatumGetInt16(fcinfo.args[0].value);
  const b: bigint = DatumGetInt64(fcinfo.args[1].value);
  if (BigInt(a) > b) {
    return Int32GetDatum(1);
  } else if (BigInt(a) === b) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

export function btint82cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: bigint = DatumGetInt64(fcinfo.args[0].value);
  const b: number = DatumGetInt16(fcinfo.args[1].value);
  if (a > BigInt(b)) {
    return Int32GetDatum(1);
  } else if (a === BigInt(b)) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

export function btoidcmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const b: Oid = DatumGetObjectId(fcinfo.args[1].value);
  if (a > b) {
    return Int32GetDatum(1);
  } else if (a === b) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

export function btoidfastcmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const a: Oid = DatumGetObjectId(x);
  const b: Oid = DatumGetObjectId(y);
  if (a > b) {
    return A_GREATER_THAN_B;
  } else if (a === b) {
    return 0;
  } else {
    return A_LESS_THAN_B;
  }
}

export function btoidsortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = btoidfastcmp;
  return 0;
}

export function oid_decrement(rel: RelationData, existing: Datum, underflow: Arr<boolean>): Datum {
  const oexisting: Oid = DatumGetObjectId(existing);
  if (oexisting === InvalidOid) {
    // return value is undefined
    underflow[0] = true;
    return 0;
  }
  underflow[0] = false;
  return ObjectIdGetDatum((oexisting - 1) >>> 0);
}

export function oid_increment(rel: RelationData, existing: Datum, overflow: Arr<boolean>): Datum {
  const oexisting: Oid = DatumGetObjectId(existing);
  if (oexisting === OID_MAX) {
    // return value is undefined
    overflow[0] = true;
    return 0;
  }
  overflow[0] = false;
  return ObjectIdGetDatum((oexisting + 1) >>> 0);
}

export function btoidskipsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const sksup: SkipSupportData = DatumGetPointer(fcinfo.args[0].value);
  sksup.decrement = oid_decrement;
  sksup.increment = oid_increment;
  sksup.low_elem = ObjectIdGetDatum(InvalidOid);
  sksup.high_elem = ObjectIdGetDatum(OID_MAX);
  return 0;
}

export function btoid8cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: Oid8 = DatumGetObjectId8(fcinfo.args[0].value);
  const b: Oid8 = DatumGetObjectId8(fcinfo.args[1].value);
  if (a > b) {
    return Int32GetDatum(1);
  } else if (a === b) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

export function btoid8fastcmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const a: Oid8 = DatumGetObjectId8(x);
  const b: Oid8 = DatumGetObjectId8(y);
  if (a > b) {
    return A_GREATER_THAN_B;
  } else if (a === b) {
    return 0;
  } else {
    return A_LESS_THAN_B;
  }
}

export function btoid8sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = btoid8fastcmp;
  return 0;
}

export function oid8_decrement(rel: RelationData, existing: Datum, underflow: Arr<boolean>): Datum {
  const oexisting: Oid8 = DatumGetObjectId8(existing);
  if (oexisting === 0n) {
    // return value is undefined
    underflow[0] = true;
    return 0;
  }
  underflow[0] = false;
  return ObjectId8GetDatum(BigInt.asUintN(64, oexisting - 1n));
}

export function oid8_increment(rel: RelationData, existing: Datum, overflow: Arr<boolean>): Datum {
  const oexisting: Oid8 = DatumGetObjectId8(existing);
  if (oexisting === 18446744073709551615n) {
    // return value is undefined
    overflow[0] = true;
    return 0;
  }
  overflow[0] = false;
  return ObjectId8GetDatum(BigInt.asUintN(64, oexisting + 1n));
}

export function btoid8skipsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const sksup: SkipSupportData = DatumGetPointer(fcinfo.args[0].value);
  sksup.decrement = oid8_decrement;
  sksup.increment = oid8_increment;
  sksup.low_elem = ObjectId8GetDatum(0n);
  sksup.high_elem = ObjectId8GetDatum(18446744073709551615n);
  return 0;
}

export function btoidvectorcmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: oidvector = oidvector.of(DatumGetPointer(fcinfo.args[0].value));
  const b: oidvector = oidvector.of(DatumGetPointer(fcinfo.args[1].value));
  let i: number = 0;
  check_valid_oidvector(a);
  check_valid_oidvector(b);
  // We arbitrarily choose to sort first by vector length
  if (a.dim1 !== b.dim1) {
    return Int32GetDatum(a.dim1 - b.dim1);
  }
  for (i = 0; i < a.dim1; i++) {
    if (a.values$at(i) !== b.values$at(i)) {
      if (a.values$at(i) > b.values$at(i)) {
        return Int32GetDatum(1);
      } else {
        return Int32GetDatum(-1);
      }
    }
  }
  return Int32GetDatum(0);
}

export function btcharcmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: number = DatumGetChar(fcinfo.args[0].value);
  const b: number = DatumGetChar(fcinfo.args[1].value);
  // Be careful to compare chars as unsigned
  return Int32GetDatum((a & 0xff) - (b & 0xff));
}

export function char_decrement(rel: RelationData, existing: Datum, underflow: Arr<boolean>): Datum {
  const cexisting: number = DatumGetUInt8(existing);
  if (cexisting === 0) {
    // return value is undefined
    underflow[0] = true;
    return 0;
  }
  underflow[0] = false;
  return CharGetDatum(toInt8(cexisting - 1));
}

export function char_increment(rel: RelationData, existing: Datum, overflow: Arr<boolean>): Datum {
  const cexisting: number = DatumGetUInt8(existing);
  if (cexisting === UCHAR_MAX) {
    // return value is undefined
    overflow[0] = true;
    return 0;
  }
  overflow[0] = false;
  return CharGetDatum(toInt8(cexisting + 1));
}

export function btcharskipsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const sksup: SkipSupportData = DatumGetPointer(fcinfo.args[0].value);
  sksup.decrement = char_decrement;
  sksup.increment = char_increment;
  // btcharcmp compares chars as unsigned
  sksup.low_elem = UInt8GetDatum(0);
  sksup.high_elem = UInt8GetDatum(UCHAR_MAX);
  return 0;
}
