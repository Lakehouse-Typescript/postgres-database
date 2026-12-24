// hashfunc.c
//   Support functions for hash access method.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/hash/hashfunc.c
//
// NOTES
//   These functions are stored in pg_amproc.  For each operator class
//   defined for hash indexes, they compute the hash value of the argument.
//
//   Additional hash functions appear in /utils/adt/ files for various
//   specialized datatypes.
//
//   It is expected that every bit of a hash function's 32-bit result is
//   as random as every other; failure to ensure this is likely to lead
//   to poor performance of hash joins, for example.  In most cases a hash
//   function should use hash_any() or its variant hash_uint32().
import { check_valid_oidvector } from '../../utils/adt/oid.ts';
import { pg_newlocale_from_collation, pg_strnxfrm } from '../../utils/adt/pg_locale.ts';
import { errcode, errhint, errmsg } from '../../utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../../utils/fmgr/fmgr.ts';
import { oidvector } from '../../../include/c.ts';
import { hash_any, hash_any_extended, hash_uint32, hash_uint32_extended } from '../../../include/common/hashfn.inline.ts';
import { get_float8_nan } from '../../../include/utils/float.inline.ts';
import { Datum, Ptr, bytesOf, samePtr, scalarBox } from '../../../runtime/c.ts';
import { DatumGetChar, DatumGetFloat4, DatumGetFloat8, DatumGetInt16, DatumGetInt32, DatumGetInt64, DatumGetName, DatumGetObjectId, DatumGetPointer, UInt32GetDatum, UInt64GetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { pg_locale_struct } from '../../../include/utils/pg_locale.ts';

/** For error reports. */
const $c = 'hashfunc.c';

// Datatype-specific hash functions.
//
// These support both hash indexes and hash joins.
//
// NOTE: some of these are also used by catcache operations, without
// any direct connection to hash indexes.  Also, the common hash_any
// routine is also used by dynahash tables.

/** Note: this is used for both "char" and boolean datatypes */
export function hashchar(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32(DatumGetChar(fcinfo.args[0].value) >>> 0);
}

export function hashcharextended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32_extended(DatumGetChar(fcinfo.args[0].value) >>> 0, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

export function hashint2(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32(DatumGetInt16(fcinfo.args[0].value) >>> 0);
}

export function hashint2extended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32_extended(DatumGetInt16(fcinfo.args[0].value) >>> 0, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

export function hashint4(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32(DatumGetInt32(fcinfo.args[0].value) >>> 0);
}

export function hashint4extended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32_extended(DatumGetInt32(fcinfo.args[0].value) >>> 0, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

export function hashint8(fcinfo: FunctionCallInfoBaseData): Datum {
  // The idea here is to produce a hash value compatible with the values
  // produced by hashint4 and hashint2 for logically equal inputs; this is
  // necessary to support cross-type hash joins across these input types.
  // Since all three types are signed, we can xor the high half of the int8
  // value if the sign is positive, or the complement of the high half when
  // the sign is negative.
  const val: bigint = DatumGetInt64(fcinfo.args[0].value);
  let lohalf: number = Number(BigInt.asUintN(32, val));
  const hihalf: number = Number(BigInt.asUintN(32, val >> 32n));
  lohalf = (lohalf ^ (val >= 0n ? hihalf : ~hihalf >>> 0)) >>> 0;
  return hash_uint32(lohalf);
}

export function hashint8extended(fcinfo: FunctionCallInfoBaseData): Datum {
  // Same approach as hashint8
  const val: bigint = DatumGetInt64(fcinfo.args[0].value);
  let lohalf: number = Number(BigInt.asUintN(32, val));
  const hihalf: number = Number(BigInt.asUintN(32, val >> 32n));
  lohalf = (lohalf ^ (val >= 0n ? hihalf : ~hihalf >>> 0)) >>> 0;
  return hash_uint32_extended(lohalf, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

export function hashoid(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32(DatumGetObjectId(fcinfo.args[0].value));
}

export function hashoidextended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32_extended(DatumGetObjectId(fcinfo.args[0].value), BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

export function hashenum(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32(DatumGetObjectId(fcinfo.args[0].value));
}

export function hashenumextended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32_extended(DatumGetObjectId(fcinfo.args[0].value), BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

export function hashfloat4(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: number = DatumGetFloat4(fcinfo.args[0].value);
  const key8 = scalarBox("f64", 0);
  // On IEEE-float machines, minus zero and zero have different bit patterns
  // but should compare as equal.  We must ensure that they have the same
  // hash value, which is most reliably done this way:
  if (key === Math.fround(0)) {
    return UInt32GetDatum(0);
  }
  // To support cross-type hashing of float8 and float4, we want to return
  // the same hash value hashfloat8 would produce for an equal float8 value.
  // So, widen the value to float8 and hash that.  (We must do this rather
  // than have hashfloat8 try to narrow its value to float4; that could fail
  // on overflow.)
  key8[0] = key;
  // Similarly, NaNs can have different bit patterns but they should all
  // compare as equal.  For backwards-compatibility reasons we force them to
  // have the hash value of a standard float8 NaN.  (You'd think we could
  // replace key with a float4 NaN and then widen it; but on some old
  // platforms, that way produces a different bit pattern.)
  if (Number.isNaN(key8[0])) {
    key8[0] = get_float8_nan();
  }
  return hash_any(bytesOf(key8, "f64"), 8);
}

export function hashfloat4extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: number = DatumGetFloat4(fcinfo.args[0].value);
  const seed: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value));
  const key8 = scalarBox("f64", 0);
  // Same approach as hashfloat4
  if (key === Math.fround(0)) {
    return UInt64GetDatum(seed);
  }
  key8[0] = key;
  if (Number.isNaN(key8[0])) {
    key8[0] = get_float8_nan();
  }
  return hash_any_extended(bytesOf(key8, "f64"), 8, seed);
}

export function hashfloat8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key = scalarBox("f64", DatumGetFloat8(fcinfo.args[0].value));
  // On IEEE-float machines, minus zero and zero have different bit patterns
  // but should compare as equal.  We must ensure that they have the same
  // hash value, which is most reliably done this way:
  if (key[0] === 0) {
    return UInt32GetDatum(0);
  }
  // Similarly, NaNs can have different bit patterns but they should all
  // compare as equal.  For backwards-compatibility reasons we force them to
  // have the hash value of a standard NaN.
  if (Number.isNaN(key[0])) {
    key[0] = get_float8_nan();
  }
  return hash_any(bytesOf(key, "f64"), 8);
}

export function hashfloat8extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key = scalarBox("f64", DatumGetFloat8(fcinfo.args[0].value));
  const seed: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value));
  // Same approach as hashfloat8
  if (key[0] === 0) {
    return UInt64GetDatum(seed);
  }
  if (Number.isNaN(key[0])) {
    key[0] = get_float8_nan();
  }
  return hash_any_extended(bytesOf(key, "f64"), 8, seed);
}

export function hashoidvector(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: oidvector = oidvector.of(DatumGetPointer(fcinfo.args[0].value));
  check_valid_oidvector(key);
  return hash_any(bytesOf(key.values, "u32"), key.dim1 * 4 | 0);
}

export function hashoidvectorextended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: oidvector = oidvector.of(DatumGetPointer(fcinfo.args[0].value));
  check_valid_oidvector(key);
  return hash_any_extended(bytesOf(key.values, "u32"), key.dim1 * 4 | 0, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

export function hashname(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: Ptr = DatumGetName(fcinfo.args[0].value).data;
  return hash_any(key, strlen(key) | 0);
}

export function hashnameextended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: Ptr = DatumGetName(fcinfo.args[0].value).data;
  return hash_any_extended(key, strlen(key) | 0, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

export function hashtext(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const collid: Oid = fcinfo.fncollation;
  let mylocale: pg_locale_struct = null;
  let result: Datum = 0;
  if (collid === 0) {
    throw ereport(21, $c, 278, 'hashtext')(errcode(34209924), errmsg("could not determine which collation to use for string hashing"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  mylocale = pg_newlocale_from_collation(collid);
  if (mylocale.deterministic) {
    result = hash_any(VARDATA_ANY(key), VARSIZE_ANY_EXHDR(key) | 0);
  } else {
    let bsize: number = 0;
    let rsize: number = 0;
    let buf: Ptr = null;
    const keydata: Ptr = VARDATA_ANY(key);
    const keylen: number = VARSIZE_ANY_EXHDR(key);
    bsize = pg_strnxfrm(null, 0, keydata, keylen, mylocale);
    buf = palloc(bsize + 1);
    rsize = pg_strnxfrm(buf, bsize + 1, keydata, keylen, mylocale);
    // the second call may return a smaller value than the first
    if (rsize > bsize) {
      throw elog(21, $c, 306, 'hashtext')("pg_strnxfrm() returned unexpected result");
    }
    // In principle, there's no reason to include the terminating NUL
    // character in the hash, but it was done before and the behavior must
    // be preserved.
    result = hash_any(buf, rsize + 1 | 0);
    pfree(buf);
  }
  // Avoid leaking memory for toasted inputs
  if (!samePtr(key, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(key);
  }
  return result;
}

export function hashtextextended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const collid: Oid = fcinfo.fncollation;
  let mylocale: pg_locale_struct = null;
  let result: Datum = 0;
  if (collid === 0) {
    throw ereport(21, $c, 333, 'hashtextextended')(errcode(34209924), errmsg("could not determine which collation to use for string hashing"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  mylocale = pg_newlocale_from_collation(collid);
  if (mylocale.deterministic) {
    result = hash_any_extended(VARDATA_ANY(key), VARSIZE_ANY_EXHDR(key) | 0, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
  } else {
    let bsize: number = 0;
    let rsize: number = 0;
    let buf: Ptr = null;
    const keydata: Ptr = VARDATA_ANY(key);
    const keylen: number = VARSIZE_ANY_EXHDR(key);
    bsize = pg_strnxfrm(null, 0, keydata, keylen, mylocale);
    buf = palloc(bsize + 1);
    rsize = pg_strnxfrm(buf, bsize + 1, keydata, keylen, mylocale);
    // the second call may return a smaller value than the first
    if (rsize > bsize) {
      throw elog(21, $c, 361, 'hashtextextended')("pg_strnxfrm() returned unexpected result");
    }
    // In principle, there's no reason to include the terminating NUL
    // character in the hash, but it was done before and the behavior must
    // be preserved.
    result = hash_any_extended(buf, rsize + 1 | 0, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
    pfree(buf);
  }
  if (!samePtr(key, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(key);
  }
  return result;
}

/**
 * hashvarlena() can be used for any varlena datatype in which there are
 * no non-significant bits, ie, distinct bitpatterns never compare as equal.
 *
 * (However, you need to define an SQL-level wrapper function around it with
 * the concrete input data type; otherwise hashvalidate() won't accept it.
 * Moreover, at least for built-in types, a C-level wrapper function is also
 * recommended; otherwise, the opr_sanity test will get upset.)
 */
export function hashvarlena(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let result: Datum = 0;
  result = hash_any(VARDATA_ANY(key), VARSIZE_ANY_EXHDR(key) | 0);
  // Avoid leaking memory for toasted inputs
  if (!samePtr(key, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(key);
  }
  return result;
}

export function hashvarlenaextended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let result: Datum = 0;
  result = hash_any_extended(VARDATA_ANY(key), VARSIZE_ANY_EXHDR(key) | 0, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
  if (!samePtr(key, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(key);
  }
  return result;
}

export function hashbytea(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashvarlena(fcinfo);
}

export function hashbyteaextended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashvarlenaextended(fcinfo);
}
