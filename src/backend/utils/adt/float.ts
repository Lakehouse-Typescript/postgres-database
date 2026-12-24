// float.c
//   Functions for the built-in floating-point types.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/float.c
import { AggCheckCallContext } from '../../executor/nodeAgg.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgfloat4, pq_getmsgfloat8, pq_sendfloat4, pq_sendfloat8 } from '../../libpq/pqformat.ts';
import { construct_array_builtin } from './arrayfuncs.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum } from '../fmgr/fmgr.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { double_to_shortest_decimal_buf } from '../../../common/d2s.ts';
import { float_to_shortest_decimal_buf } from '../../../common/f2s.ts';
import { FLOAT8OID } from '../../../include/catalog/pg_type_d.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { DBL_DIG, EDOM, ERANGE, FLT_DIG, HUGE_VAL, HUGE_VALF, _ISspace } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { RADIANS_PER_DEGREE } from '../../../include/utils/float.ts';
import { float4_div, float4_eq, float4_ge, float4_gt, float4_le, float4_lt, float4_mi, float4_mul, float4_ne, float4_pl, float8_div, float8_eq, float8_ge, float8_gt, float8_le, float8_lt, float8_mi, float8_mul, float8_ne, float8_pl, get_float4_infinity, get_float4_nan, get_float8_infinity, get_float8_nan } from '../../../include/utils/float.inline.ts';
import { pg_strncasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, arrAt, elemAt, isinf, memOf, newArray, offOf, ptrTo, readI32, samePtr, toInt16 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetFloat4, DatumGetFloat8, DatumGetInt16, DatumGetInt32, DatumGetPointer, Float4GetDatum, Float8GetDatum, Int16GetDatum, Int32GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, acos, acosh, asin, asinh, atan, atan2, atanh, cbrt, ceil, cos, cosh, erf, erfc, errno, exp, fabs, fabsf, floor, fmod, frexp, ldexp, lgamma, log, log10, pow, rint, set_errno, sin, sinh, sqrt, strtod, strtof, tan, tanh, tgamma } from '../../../runtime/libc.ts';
import { palloc } from '../../../runtime/memory.ts';
import { pg_strfromd } from '../../../runtime/printf.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

/** For error reports. */
const $c = 'float.c';

// Reject building with gcc's -ffast-math switch.  It breaks our handling of
// float Infinity and NaN values (via -ffinite-math-only), causes results to
// be less accurate than expected (via -funsafe-math-optimizations and
// -fexcess-precision=fast), and causes some math error reports to be missed
// (via -fno-math-errno).  Unfortunately we can't easily detect cases where
// those options were given individually, but this at least catches the most
// obvious case.
//
// We test this only here, not in any header file, to allow extensions to use
// -ffast-math if they need to.  But the inline functions in float.h will
// misbehave in such an extension, so its authors had better be careful.
// Configurable GUC parameter
//
// If >0, use shortest-decimal format for output; this is both the default and
// allows for compatibility with clients that explicitly set a value here to
// get round-trip-accurate results. If 0 or less, then use the old, slow,
// decimal rounding method.
export let extra_float_digits: number = 1;
export function set_extra_float_digits(v: number): number { return (extra_float_digits = v); }

// Cached constants for degree-based trig functions
export let degree_consts_set: boolean = false;
export function set_degree_consts_set(v: boolean): boolean { return (degree_consts_set = v); }

export let sin_30: number = 0;
export function set_sin_30(v: number): number { return (sin_30 = v); }

export let one_minus_cos_60: number = 0;
export function set_one_minus_cos_60(v: number): number { return (one_minus_cos_60 = v); }

export let asin_0_5: number = 0;
export function set_asin_0_5(v: number): number { return (asin_0_5 = v); }

export let acos_0_5: number = 0;
export function set_acos_0_5(v: number): number { return (acos_0_5 = v); }

export let atan_1_0: number = 0;
export function set_atan_1_0(v: number): number { return (atan_1_0 = v); }

export let tan_45: number = 0;
export function set_tan_45(v: number): number { return (tan_45 = v); }

export let cot_45: number = 0;
export function set_cot_45(v: number): number { return (cot_45 = v); }

// These are intentionally not static; don't "fix" them.  They will never
// be referenced by other files, much less changed; but we don't want the
// compiler to know that, else it might try to precompute expressions
// involving them.  See comments for init_degree_constants().
//
// The additional extern declarations are to silence
// -Wmissing-variable-declarations.
export let degree_c_thirty: number = 30;
export function set_degree_c_thirty(v: number): number { return (degree_c_thirty = v); }

export let degree_c_forty_five: number = 45;
export function set_degree_c_forty_five(v: number): number { return (degree_c_forty_five = v); }

export let degree_c_sixty: number = 60;
export function set_degree_c_sixty(v: number): number { return (degree_c_sixty = v); }

export let degree_c_one_half: number = 0.5;
export function set_degree_c_one_half(v: number): number { return (degree_c_one_half = v); }

export let degree_c_one: number = 1;
export function set_degree_c_one(v: number): number { return (degree_c_one = v); }

// Local function prototypes

/**
 * We use these out-of-line ereport() calls to report float overflow,
 * underflow, and zero-divide, because following our usual practice of
 * repeating them at each call site would lead to a lot of code bloat.
 *
 * This does mean that you don't get a useful error location indicator.
 */
export function float_overflow_error(): never {
  throw ereport(21, $c, 105, 'float_overflow_error')(errcode(50331778), errmsg("value out of range: overflow"));
}

export function float_underflow_error(): never {
  throw ereport(21, $c, 113, 'float_underflow_error')(errcode(50331778), errmsg("value out of range: underflow"));
}

export function float_zero_divide_error(): never {
  throw ereport(21, $c, 121, 'float_zero_divide_error')(errcode(33816706), errmsg("division by zero"));
}

export function float_overflow_error_ext(escontext: Node): number {
  errsave(escontext, $c, 129, 'float_overflow_error_ext')?.(errcode(50331778), errmsg("value out of range: overflow"));
  return 0;
}

export function float_underflow_error_ext(escontext: Node): number {
  errsave(escontext, $c, 137, 'float_underflow_error_ext')?.(errcode(50331778), errmsg("value out of range: underflow"));
  return 0;
}

export function float_zero_divide_error_ext(escontext: Node): number {
  errsave(escontext, $c, 145, 'float_zero_divide_error_ext')?.(errcode(33816706), errmsg("division by zero"));
  return 0;
}

/**
 * Returns -1 if 'val' represents negative infinity, 1 if 'val'
 * represents (positive) infinity, and 0 otherwise. On some platforms,
 * this is equivalent to the isinf() macro, but not everywhere: C99
 * does not specify that isinf() needs to distinguish between positive
 * and negative infinity.
 */
export function is_infinite(val: number): number {
  const inf: number = isinf(val);
  if (inf === 0) {
    return 0;
  } else if (val > 0) {
    return 1;
  } else {
    return -1;
  }
}

// ========== USER I/O ROUTINES ==========

/**
 *   float4in    - converts "num" to float4
 *
 * Note that this code now uses strtof(), where it used to use strtod().
 *
 * The motivation for using strtof() is to avoid a double-rounding problem:
 * for certain decimal inputs, if you round the input correctly to a double,
 * and then round the double to a float, the result is incorrect in that it
 * does not match the result of rounding the decimal value to float directly.
 *
 * One of the best examples is 7.038531e-26:
 *
 * 0xAE43FDp-107 = 7.03853069185120912085...e-26
 *      midpoint   7.03853100000000022281...e-26
 * 0xAE43FEp-107 = 7.03853130814879132477...e-26
 *
 * making 0xAE43FDp-107 the correct float result, but if you do the conversion
 * via a double, you get
 *
 * 0xAE43FD.7FFFFFF8p-107 = 7.03853099999999907487...e-26
 *               midpoint   7.03853099999999964884...e-26
 * 0xAE43FD.80000000p-107 = 7.03853100000000022281...e-26
 * 0xAE43FD.80000008p-107 = 7.03853100000000137076...e-26
 *
 * so the value rounds to the double exactly on the midpoint between the two
 * nearest floats, and then rounding again to a float gives the incorrect
 * result of 0xAE43FEp-107.
 */
export function float4in(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: Ptr = DatumGetCString(fcinfo.args[0].value);
  return Float4GetDatum(float4in_internal(num, null, $("real"), num, fcinfo.context));
}

/**
 * float4in_internal - guts of float4in()
 *
 * This is exposed for use by functions that want a reasonably
 * platform-independent way of inputting floats. The behavior is
 * essentially like strtof + ereturn on error.
 *
 * Uses the same API as float8in_internal below, so most of its
 * comments also apply here, except regarding use in geometric types.
 */
export function float4in_internal(num_in: Ptr, endptr_p: Arr<Ptr>, type_name: Ptr, orig_string: Ptr, escontext: Node): number {
  let num$ = memOf(num_in), num = offOf(num_in);
  let val: number = 0;
  const endptr = [null] as Arr<Ptr>;
  // endptr points to the first character _after_ the sequence we recognized
  // as a valid floating point number. orig_string points to the original
  // input string.
  // skip leading whitespace
  while (num$.i8[num] !== 0 /* \x0 */ && (__ctype_b_loc()[0][num$.i8[num] & 0xff] & _ISspace) !== 0) {
    num++;
  }
  // Check for an empty-string input to begin with, to avoid the vagaries of
  // strtod() on different platforms.
  if (num$.i8[num] === 0 /* \x0 */) {
    errsave(escontext, $c, 246, 'float4in_internal')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", type_name, orig_string));
    return Math.fround(0);
  }
  set_errno(0);
  val = strtof(ptrTo(num$, num), endptr);
  // did we not see anything that looks like a double?
  if (samePtr(endptr[0], ptrTo(num$, num)) || errno !== 0) {
    const save_errno: number = errno;
    // C99 requires that strtof() accept NaN, [+-]Infinity, and [+-]Inf,
    // but not all platforms support all of these (and some accept them
    // but set ERANGE anyway...)  Therefore, we check for these inputs
    // ourselves if strtof() fails.
    //
    // Note: C99 also requires hexadecimal input as well as some extended
    // forms of NaN, but we consider these forms unportable and don't try
    // to support them.  You can use 'em if your strtof() takes 'em.
    if (pg_strncasecmp(ptrTo(num$, num), $("NaN"), 3) === 0) {
      val = get_float4_nan();
      endptr[0] = ptrTo(num$, num + 3);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("Infinity"), 8) === 0) {
      val = get_float4_infinity();
      endptr[0] = ptrTo(num$, num + 8);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("+Infinity"), 9) === 0) {
      val = get_float4_infinity();
      endptr[0] = ptrTo(num$, num + 9);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("-Infinity"), 9) === 0) {
      val = -get_float4_infinity();
      endptr[0] = ptrTo(num$, num + 9);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("inf"), 3) === 0) {
      val = get_float4_infinity();
      endptr[0] = ptrTo(num$, num + 3);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("+inf"), 4) === 0) {
      val = get_float4_infinity();
      endptr[0] = ptrTo(num$, num + 4);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("-inf"), 4) === 0) {
      val = -get_float4_infinity();
      endptr[0] = ptrTo(num$, num + 4);
    } else if (save_errno === ERANGE) {
      // Some platforms return ERANGE for denormalized numbers (those
      // that are not zero, but are too close to zero to have full
      // precision).  We'd prefer not to throw error for that, so try to
      // detect whether it's a "real" out-of-range condition by checking
      // to see if the result is zero or huge.
      if (val === 0 || (val >= HUGE_VALF || val <= -HUGE_VALF)) {
        // see comments in float8in_internal for rationale
        const errnumber: Ptr = pstrdup(ptrTo(num$, num));
        errnumber.$m.i8[errnumber.$o + (endptr[0].$o - num)] = 0 /* \x0 */;
        errsave(escontext, $c, 326, 'float4in_internal')?.(errcode(50331778), errmsg("\"%s\" is out of range for type real", errnumber));
        return Math.fround(0);
      }
    } else {
      errsave(escontext, $c, 333, 'float4in_internal')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", type_name, orig_string));
      return Math.fround(0);
    }
  }
  // skip trailing whitespace
  while (endptr[0].$i8(0) !== 0 /* \x0 */ && (__ctype_b_loc()[0][endptr[0].$i8(0) & 0xff] & _ISspace) !== 0) {
    endptr[0] = endptr[0].$add(1);
  }
  // report stopping point if wanted, else complain if not end of string
  if (endptr_p) {
    endptr_p[0] = endptr[0];
  } else if (endptr[0].$i8(0) !== 0 /* \x0 */) {
    errsave(escontext, $c, 347, 'float4in_internal')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", type_name, orig_string));
    return Math.fround(0);
  }
  return val;
}

/**
 *   float4out    - converts a float4 number to a string
 *             using a standard output format
 */
export function float4out(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: number = DatumGetFloat4(fcinfo.args[0].value);
  const ascii: Ptr = palloc(32);
  const ndig: number = FLT_DIG + extra_float_digits;
  if (extra_float_digits > 0) {
    float_to_shortest_decimal_buf(num, ascii);
    return CStringGetDatum(ascii);
  }
  pg_strfromd(ascii, 32, ndig, num);
  return CStringGetDatum(ascii);
}

/** float4recv      - converts external binary format to float4 */
export function float4recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return Float4GetDatum(pq_getmsgfloat4(buf));
}

/** float4send      - converts float4 to binary format */
export function float4send(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: number = DatumGetFloat4(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendfloat4(buf, num);
  return pq_endtypsend(buf) ?? 0;
}

/** float8in    - converts "num" to float8 */
export function float8in(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: Ptr = DatumGetCString(fcinfo.args[0].value);
  return Float8GetDatum(float8in_internal(num, null, $("double precision"), num, fcinfo.context));
}

/**
 * float8in_internal - guts of float8in()
 *
 * This is exposed for use by functions that want a reasonably
 * platform-independent way of inputting doubles.  The behavior is
 * essentially like strtod + ereturn on error, but note the following
 * differences:
 * 1. Both leading and trailing whitespace are skipped.
 * 2. If endptr_p is NULL, we report error if there's trailing junk.
 * Otherwise, it's up to the caller to complain about trailing junk.
 * 3. In event of a syntax error, the report mentions the given type_name
 * and prints orig_string as the input; this is meant to support use of
 * this function with types such as "box" and "point", where what we are
 * parsing here is just a substring of orig_string.
 *
 * If escontext points to an ErrorSaveContext node, that is filled instead
 * of throwing an error; the caller must check SOFT_ERROR_OCCURRED()
 * to detect errors.
 *
 * "num" could validly be declared "const char *", but that results in an
 * unreasonable amount of extra casting both here and in callers, so we don't.
 */
export function float8in_internal(num_in: Ptr, endptr_p: Arr<Ptr>, type_name: Ptr, orig_string: Ptr, escontext: Node): number {
  let num$ = memOf(num_in), num = offOf(num_in);
  let val: number = 0;
  const endptr = [null] as Arr<Ptr>;
  // skip leading whitespace
  while (num$.i8[num] !== 0 /* \x0 */ && (__ctype_b_loc()[0][num$.i8[num] & 0xff] & _ISspace) !== 0) {
    num++;
  }
  // Check for an empty-string input to begin with, to avoid the vagaries of
  // strtod() on different platforms.
  if (num$.i8[num] === 0 /* \x0 */) {
    errsave(escontext, $c, 452, 'float8in_internal')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", type_name, orig_string));
    return 0;
  }
  set_errno(0);
  val = strtod(ptrTo(num$, num), endptr);
  // did we not see anything that looks like a double?
  if (samePtr(endptr[0], ptrTo(num$, num)) || errno !== 0) {
    const save_errno: number = errno;
    // C99 requires that strtod() accept NaN, [+-]Infinity, and [+-]Inf,
    // but not all platforms support all of these (and some accept them
    // but set ERANGE anyway...)  Therefore, we check for these inputs
    // ourselves if strtod() fails.
    //
    // Note: C99 also requires hexadecimal input as well as some extended
    // forms of NaN, but we consider these forms unportable and don't try
    // to support them.  You can use 'em if your strtod() takes 'em.
    if (pg_strncasecmp(ptrTo(num$, num), $("NaN"), 3) === 0) {
      val = get_float8_nan();
      endptr[0] = ptrTo(num$, num + 3);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("Infinity"), 8) === 0) {
      val = get_float8_infinity();
      endptr[0] = ptrTo(num$, num + 8);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("+Infinity"), 9) === 0) {
      val = get_float8_infinity();
      endptr[0] = ptrTo(num$, num + 9);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("-Infinity"), 9) === 0) {
      val = -get_float8_infinity();
      endptr[0] = ptrTo(num$, num + 9);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("inf"), 3) === 0) {
      val = get_float8_infinity();
      endptr[0] = ptrTo(num$, num + 3);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("+inf"), 4) === 0) {
      val = get_float8_infinity();
      endptr[0] = ptrTo(num$, num + 4);
    } else if (pg_strncasecmp(ptrTo(num$, num), $("-inf"), 4) === 0) {
      val = -get_float8_infinity();
      endptr[0] = ptrTo(num$, num + 4);
    } else if (save_errno === ERANGE) {
      // Some platforms return ERANGE for denormalized numbers (those
      // that are not zero, but are too close to zero to have full
      // precision).  We'd prefer not to throw error for that, so try to
      // detect whether it's a "real" out-of-range condition by checking
      // to see if the result is zero or huge.
      //
      // On error, we intentionally complain about double precision not
      // the given type name, and we print only the part of the string
      // that is the current number.
      if (val === 0 || val >= HUGE_VAL || val <= -HUGE_VAL) {
        const errnumber: Ptr = pstrdup(ptrTo(num$, num));
        errnumber.$m.i8[errnumber.$o + (endptr[0].$o - num)] = 0 /* \x0 */;
        errsave(escontext, $c, 528, 'float8in_internal')?.(errcode(50331778), errmsg("\"%s\" is out of range for type double precision", errnumber));
        return 0;
      }
    } else {
      errsave(escontext, $c, 535, 'float8in_internal')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", type_name, orig_string));
      return 0;
    }
  }
  // skip trailing whitespace
  while (endptr[0].$i8(0) !== 0 /* \x0 */ && (__ctype_b_loc()[0][endptr[0].$i8(0) & 0xff] & _ISspace) !== 0) {
    endptr[0] = endptr[0].$add(1);
  }
  // report stopping point if wanted, else complain if not end of string
  if (endptr_p) {
    endptr_p[0] = endptr[0];
  } else if (endptr[0].$i8(0) !== 0 /* \x0 */) {
    errsave(escontext, $c, 549, 'float8in_internal')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", type_name, orig_string));
    return 0;
  }
  return val;
}

/**
 *   float8out    - converts float8 number to a string
 *             using a standard output format
 */
export function float8out(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: number = DatumGetFloat8(fcinfo.args[0].value);
  return CStringGetDatum(float8out_internal(num));
}

/**
 * float8out_internal - guts of float8out()
 *
 * This is exposed for use by functions that want a reasonably
 * platform-independent way of outputting doubles.
 * The result is always palloc'd.
 */
export function float8out_internal(num: number): Ptr {
  const ascii: Ptr = palloc(32);
  const ndig: number = DBL_DIG + extra_float_digits;
  if (extra_float_digits > 0) {
    double_to_shortest_decimal_buf(num, ascii);
    return ascii;
  }
  pg_strfromd(ascii, 32, ndig, num);
  return ascii;
}

/** float8recv      - converts external binary format to float8 */
export function float8recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return Float8GetDatum(pq_getmsgfloat8(buf));
}

/** float8send      - converts float8 to binary format */
export function float8send(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: number = DatumGetFloat8(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendfloat8(buf, num);
  return pq_endtypsend(buf) ?? 0;
}

// ========== PUBLIC ROUTINES ==========

//   ======================
//   FLOAT4 BASE OPERATIONS
//   ======================

/** float4abs    - returns |arg1| (absolute value) */
export function float4abs(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  return Float4GetDatum(fabsf(arg1));
}

/** float4um    - returns -arg1 (unary minus) */
export function float4um(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  let result: number = 0;
  result = -arg1;
  return Float4GetDatum(result);
}

export function float4up(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: number = DatumGetFloat4(fcinfo.args[0].value);
  return Float4GetDatum(arg);
}

export function float4larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  let result: number = 0;
  if (float4_gt(arg1, arg2)) {
    result = arg1;
  } else {
    result = arg2;
  }
  return Float4GetDatum(result);
}

export function float4smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  let result: number = 0;
  if (float4_lt(arg1, arg2)) {
    result = arg1;
  } else {
    result = arg2;
  }
  return Float4GetDatum(result);
}

//   ======================
//   FLOAT8 BASE OPERATIONS
//   ======================

/** float8abs    - returns |arg1| (absolute value) */
export function float8abs(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  return Float8GetDatum(fabs(arg1));
}

/** float8um    - returns -arg1 (unary minus) */
export function float8um(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  result = -arg1;
  return Float8GetDatum(result);
}

export function float8up(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: number = DatumGetFloat8(fcinfo.args[0].value);
  return Float8GetDatum(arg);
}

export function float8larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  let result: number = 0;
  if (float8_gt(arg1, arg2)) {
    result = arg1;
  } else {
    result = arg2;
  }
  return Float8GetDatum(result);
}

export function float8smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  let result: number = 0;
  if (float8_lt(arg1, arg2)) {
    result = arg1;
  } else {
    result = arg2;
  }
  return Float8GetDatum(result);
}

//   ====================
//   ARITHMETIC OPERATORS
//   ====================

/**
 *   float4pl    - returns arg1 + arg2
 *   float4mi    - returns arg1 - arg2
 *   float4mul    - returns arg1 * arg2
 *   float4div    - returns arg1 / arg2
 */
export function float4pl(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return Float4GetDatum(float4_pl(arg1, arg2));
}

export function float4mi(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return Float4GetDatum(float4_mi(arg1, arg2));
}

export function float4mul(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return Float4GetDatum(float4_mul(arg1, arg2));
}

export function float4div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return Float4GetDatum(float4_div(arg1, arg2));
}

/**
 *   float8pl    - returns arg1 + arg2
 *   float8mi    - returns arg1 - arg2
 *   float8mul    - returns arg1 * arg2
 *   float8div    - returns arg1 / arg2
 */
export function float8pl(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return Float8GetDatum(float8_pl(arg1, arg2));
}

export function float8mi(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return Float8GetDatum(float8_mi(arg1, arg2));
}

export function float8mul(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return Float8GetDatum(float8_mul(arg1, arg2));
}

export function float8div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return Float8GetDatum(float8_div(arg1, arg2));
}

//   ====================
//   COMPARISON OPERATORS
//   ====================

/** float4{eq,ne,lt,le,gt,ge}    - float4/float4 comparison operations */
export function float4_cmp_internal(a: number, b: number): number {
  if (float4_gt(a, b)) {
    return 1;
  }
  if (float4_lt(a, b)) {
    return -1;
  }
  return 0;
}

export function float4eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float4_eq(arg1, arg2));
}

export function float4ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float4_ne(arg1, arg2));
}

export function float4lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float4_lt(arg1, arg2));
}

export function float4le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float4_le(arg1, arg2));
}

export function float4gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float4_gt(arg1, arg2));
}

export function float4ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float4_ge(arg1, arg2));
}

export function btfloat4cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return Int32GetDatum(float4_cmp_internal(arg1, arg2));
}

export function btfloat4fastcmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const arg1: number = DatumGetFloat4(x);
  const arg2: number = DatumGetFloat4(y);
  return float4_cmp_internal(arg1, arg2);
}

export function btfloat4sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = btfloat4fastcmp;
  return 0;
}

/** float8{eq,ne,lt,le,gt,ge}    - float8/float8 comparison operations */
export function float8_cmp_internal(a: number, b: number): number {
  if (float8_gt(a, b)) {
    return 1;
  }
  if (float8_lt(a, b)) {
    return -1;
  }
  return 0;
}

export function float8eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_eq(arg1, arg2));
}

export function float8ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_ne(arg1, arg2));
}

export function float8lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_lt(arg1, arg2));
}

export function float8le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_le(arg1, arg2));
}

export function float8gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_gt(arg1, arg2));
}

export function float8ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_ge(arg1, arg2));
}

export function btfloat8cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return Int32GetDatum(float8_cmp_internal(arg1, arg2));
}

export function btfloat8fastcmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const arg1: number = DatumGetFloat8(x);
  const arg2: number = DatumGetFloat8(y);
  return float8_cmp_internal(arg1, arg2);
}

export function btfloat8sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = btfloat8fastcmp;
  return 0;
}

export function btfloat48cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  // widen float4 to float8 and then compare
  return Int32GetDatum(float8_cmp_internal(arg1, arg2));
}

export function btfloat84cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  // widen float4 to float8 and then compare
  return Int32GetDatum(float8_cmp_internal(arg1, arg2));
}

/**
 * in_range support function for float8.
 *
 * Note: we needn't supply a float8_float4 variant, as implicit coercion
 * of the offset value takes care of that scenario just as well.
 */
export function in_range_float8_float8(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: number = DatumGetFloat8(fcinfo.args[0].value);
  const base: number = DatumGetFloat8(fcinfo.args[1].value);
  const offset: number = DatumGetFloat8(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let sum: number = 0;
  // Reject negative or NaN offset.  Negative is per spec, and NaN is
  // because appropriate semantics for that seem non-obvious.
  if (Number.isNaN(offset) || offset < 0) {
    throw ereport(21, $c, 1082, 'in_range_float8_float8')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
  }
  // Deal with cases where val and/or base is NaN, following the rule that
  // NaN sorts after non-NaN (cf float8_cmp_internal).  The offset cannot
  // affect the conclusion.
  if (Number.isNaN(val)) {
    if (Number.isNaN(base)) {
      return BoolGetDatum(true); // NAN = NAN
    } else {
      return BoolGetDatum(!less); // NAN > non-NAN
    }
  } else if (Number.isNaN(base)) {
    return BoolGetDatum(less); // non-NAN < NAN
  }
  // Deal with cases where both base and offset are infinite, and computing
  // base +/- offset would produce NaN.  This corresponds to a window frame
  // whose boundary infinitely precedes +inf or infinitely follows -inf,
  // which is not well-defined.  For consistency with other cases involving
  // infinities, such as the fact that +inf infinitely follows +inf, we
  // choose to assume that +inf infinitely precedes +inf and -inf infinitely
  // follows -inf, and therefore that all finite and infinite values are in
  // such a window frame.
  //
  // offset is known positive, so we need only check the sign of base in
  // this test.
  if (isinf(offset) !== 0 && isinf(base) !== 0 && (sub ? base > 0 : base < 0)) {
    return BoolGetDatum(true);
  }
  // Otherwise it should be safe to compute base +/- offset.  We trust the
  // FPU to cope if an input is +/-inf or the true sum would overflow, and
  // produce a suitably signed infinity, which will compare properly against
  // val whether or not that's infinity.
  if (sub) {
    sum = base - offset;
  } else {
    sum = base + offset;
  }
  if (less) {
    return BoolGetDatum(val <= sum);
  } else {
    return BoolGetDatum(val >= sum);
  }
}

/**
 * in_range support function for float4.
 *
 * We would need a float4_float8 variant in any case, so we supply that and
 * let implicit coercion take care of the float4_float4 case.
 */
export function in_range_float4_float8(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: number = DatumGetFloat4(fcinfo.args[0].value);
  const base: number = DatumGetFloat4(fcinfo.args[1].value);
  const offset: number = DatumGetFloat8(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let sum: number = 0;
  // Reject negative or NaN offset.  Negative is per spec, and NaN is
  // because appropriate semantics for that seem non-obvious.
  if (Number.isNaN(offset) || offset < 0) {
    throw ereport(21, $c, 1158, 'in_range_float4_float8')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
  }
  // Deal with cases where val and/or base is NaN, following the rule that
  // NaN sorts after non-NaN (cf float8_cmp_internal).  The offset cannot
  // affect the conclusion.
  if (Number.isNaN(val)) {
    if (Number.isNaN(base)) {
      return BoolGetDatum(true); // NAN = NAN
    } else {
      return BoolGetDatum(!less); // NAN > non-NAN
    }
  } else if (Number.isNaN(base)) {
    return BoolGetDatum(less); // non-NAN < NAN
  }
  // Deal with cases where both base and offset are infinite, and computing
  // base +/- offset would produce NaN.  This corresponds to a window frame
  // whose boundary infinitely precedes +inf or infinitely follows -inf,
  // which is not well-defined.  For consistency with other cases involving
  // infinities, such as the fact that +inf infinitely follows +inf, we
  // choose to assume that +inf infinitely precedes +inf and -inf infinitely
  // follows -inf, and therefore that all finite and infinite values are in
  // such a window frame.
  //
  // offset is known positive, so we need only check the sign of base in
  // this test.
  if (isinf(offset) !== 0 && isinf(base) !== 0 && (sub ? base > Math.fround(0) : base < Math.fround(0))) {
    return BoolGetDatum(true);
  }
  // Otherwise it should be safe to compute base +/- offset.  We trust the
  // FPU to cope if an input is +/-inf or the true sum would overflow, and
  // produce a suitably signed infinity, which will compare properly against
  // val whether or not that's infinity.
  if (sub) {
    sum = base - offset;
  } else {
    sum = base + offset;
  }
  if (less) {
    return BoolGetDatum(val <= sum);
  } else {
    return BoolGetDatum(val >= sum);
  }
}

//   ===================
//   CONVERSION ROUTINES
//   ===================

/** ftod      - converts a float4 number to a float8 number */
export function ftod(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: number = DatumGetFloat4(fcinfo.args[0].value);
  return Float8GetDatum(num);
}

/** dtof      - converts a float8 number to a float4 number */
export function dtof(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  result = Math.fround(num);
  if (isinf(result) !== 0 && isinf(num) === 0) {
    float_overflow_error_ext(fcinfo.context);
  }
  if (result === 0 && num !== 0) {
    float_underflow_error_ext(fcinfo.context);
  }
  return Float4GetDatum(result);
}

/** dtoi4      - converts a float8 number to an int4 number */
export function dtoi4(fcinfo: FunctionCallInfoBaseData): Datum {
  let num: number = DatumGetFloat8(fcinfo.args[0].value);
  // Get rid of any fractional part in the input.  This is so we don't fail
  // on just-out-of-range values that would round into range.  Note
  // assumption that rint() will pass through a NaN or Inf unchanged.
  num = rint(num);
  // Range check
  if (Number.isNaN(num) || !(num >= -2147483648 && num < -(-2147483648))) {
    errsave(fcinfo.context, $c, 1268, 'dtoi4')?.(errcode(50331778), errmsg("integer out of range"));
    return 0;
  }
  return Int32GetDatum(Math.trunc(num));
}

/** dtoi2      - converts a float8 number to an int2 number */
export function dtoi2(fcinfo: FunctionCallInfoBaseData): Datum {
  let num: number = DatumGetFloat8(fcinfo.args[0].value);
  // Get rid of any fractional part in the input.  This is so we don't fail
  // on just-out-of-range values that would round into range.  Note
  // assumption that rint() will pass through a NaN or Inf unchanged.
  num = rint(num);
  // Range check
  if (Number.isNaN(num) || !(num >= -32768 && num < -(-32768))) {
    errsave(fcinfo.context, $c, 1293, 'dtoi2')?.(errcode(50331778), errmsg("smallint out of range"));
    return 0;
  }
  return Int16GetDatum(toInt16(Math.trunc(num)));
}

/** i4tod      - converts an int4 number to a float8 number */
export function i4tod(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: number = DatumGetInt32(fcinfo.args[0].value);
  return Float8GetDatum(num);
}

/** i2tod      - converts an int2 number to a float8 number */
export function i2tod(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: number = DatumGetInt16(fcinfo.args[0].value);
  return Float8GetDatum(num);
}

/** ftoi4      - converts a float4 number to an int4 number */
export function ftoi4(fcinfo: FunctionCallInfoBaseData): Datum {
  let num: number = DatumGetFloat4(fcinfo.args[0].value);
  // Get rid of any fractional part in the input.  This is so we don't fail
  // on just-out-of-range values that would round into range.  Note
  // assumption that rint() will pass through a NaN or Inf unchanged.
  num = Math.fround(rint(num));
  // Range check
  if (Number.isNaN(num) || !(num >= Math.fround(-2147483648) && num < -Math.fround(-2147483648))) {
    errsave(fcinfo.context, $c, 1342, 'ftoi4')?.(errcode(50331778), errmsg("integer out of range"));
    return 0;
  }
  return Int32GetDatum(Math.trunc(num));
}

/** ftoi2      - converts a float4 number to an int2 number */
export function ftoi2(fcinfo: FunctionCallInfoBaseData): Datum {
  let num: number = DatumGetFloat4(fcinfo.args[0].value);
  // Get rid of any fractional part in the input.  This is so we don't fail
  // on just-out-of-range values that would round into range.  Note
  // assumption that rint() will pass through a NaN or Inf unchanged.
  num = Math.fround(rint(num));
  // Range check
  if (Number.isNaN(num) || !(num >= Math.fround(-32768) && num < -Math.fround(-32768))) {
    errsave(fcinfo.context, $c, 1367, 'ftoi2')?.(errcode(50331778), errmsg("smallint out of range"));
    return 0;
  }
  return Int16GetDatum(toInt16(Math.trunc(num)));
}

/** i4tof      - converts an int4 number to a float4 number */
export function i4tof(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: number = DatumGetInt32(fcinfo.args[0].value);
  return Float4GetDatum(Math.fround(num));
}

/** i2tof      - converts an int2 number to a float4 number */
export function i2tof(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: number = DatumGetInt16(fcinfo.args[0].value);
  return Float4GetDatum(Math.fround(num));
}

//   =======================
//   RANDOM FLOAT8 OPERATORS
//   =======================

/** dround      - returns  ROUND(arg1) */
export function dround(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  return Float8GetDatum(rint(arg1));
}

/**
 *   dceil      - returns the smallest integer greater than or
 *             equal to the specified float
 */
export function dceil(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  return Float8GetDatum(ceil(arg1));
}

/**
 *   dfloor      - returns the largest integer lesser than or
 *             equal to the specified float
 */
export function dfloor(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  return Float8GetDatum(floor(arg1));
}

/**
 *   dsign      - returns -1 if the argument is less than 0, 0
 *             if the argument is equal to 0, and 1 if the
 *             argument is greater than zero.
 */
export function dsign(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  if (arg1 > 0) {
    result = 1;
  } else if (arg1 < 0) {
    result = -1;
  } else {
    result = 0;
  }
  return Float8GetDatum(result);
}

/**
 *   dtrunc      - returns truncation-towards-zero of arg1,
 *             arg1 >= 0 ... the greatest integer less
 *                   than or equal to arg1
 *             arg1 < 0  ... the least integer greater
 *                   than or equal to arg1
 */
export function dtrunc(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  if (arg1 >= 0) {
    result = floor(arg1);
  } else {
    result = -floor(-arg1);
  }
  return Float8GetDatum(result);
}

/** dsqrt      - returns square root of arg1 */
export function dsqrt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  if (arg1 < 0) {
    throw ereport(21, $c, 1493, 'dsqrt')(errcode(369361026), errmsg("cannot take square root of a negative number"));
  }
  result = sqrt(arg1);
  if (isinf(result) !== 0 && isinf(arg1) === 0) {
    float_overflow_error();
  }
  if (result === 0 && arg1 !== 0) {
    float_underflow_error();
  }
  return Float8GetDatum(result);
}

/** dcbrt      - returns cube root of arg1 */
export function dcbrt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  result = cbrt(arg1);
  if (isinf(result) !== 0 && isinf(arg1) === 0) {
    float_overflow_error();
  }
  if (result === 0 && arg1 !== 0) {
    float_underflow_error();
  }
  return Float8GetDatum(result);
}

/** dpow      - returns pow(arg1,arg2) */
export function dpow(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  let result: number = 0;
  // The POSIX spec says that NaN ^ 0 = 1, and 1 ^ NaN = 1, while all other
  // cases with NaN inputs yield NaN (with no error).  Many older platforms
  // get one or more of these cases wrong, so deal with them via explicit
  // logic rather than trusting pow(3).
  if (Number.isNaN(arg1)) {
    if (Number.isNaN(arg2) || arg2 !== 0) {
      return Float8GetDatum(get_float8_nan());
    }
    return Float8GetDatum(1);
  }
  if (Number.isNaN(arg2)) {
    if (arg1 !== 1) {
      return Float8GetDatum(get_float8_nan());
    }
    return Float8GetDatum(1);
  }
  // The SQL spec requires that we emit a particular SQLSTATE error code for
  // certain error conditions.  Specifically, we don't return a
  // divide-by-zero error code for 0 ^ -1.
  if (arg1 === 0 && arg2 < 0) {
    throw ereport(21, $c, 1561, 'dpow')(errcode(369361026), errmsg("zero raised to a negative power is undefined"));
  }
  if (arg1 < 0 && floor(arg2) !== arg2) {
    throw ereport(21, $c, 1565, 'dpow')(errcode(369361026), errmsg("a negative number raised to a non-integer power yields a complex result"));
  }
  // We don't trust the platform's pow() to handle infinity cases per POSIX
  // spec either, so deal with those explicitly too.  It's easier to handle
  // infinite y first, so that it doesn't matter if x is also infinite.
  if (isinf(arg2)) {
    const absx: number = fabs(arg1);
    if (absx === 1) {
      result = 1;
    } else if (arg2 > 0) {
      // y = +Inf
      if (absx > 1) {
        result = arg2;
      } else {
        result = 0;
      }
    } else {
      // y = -Inf
      if (absx > 1) {
        result = 0;
      } else {
        result = -arg2;
      }
    }
  } else if (isinf(arg1)) {
    if (arg2 === 0) {
      result = 1;
    } else if (arg1 > 0) {
      // x = +Inf
      if (arg2 > 0) {
        result = arg1;
      } else {
        result = 0;
      }
    } else {
      // x = -Inf
      // Per POSIX, the sign of the result depends on whether y is an
      // odd integer.  Since x < 0, we already know from the previous
      // domain check that y is an integer.  It is odd if y/2 is not
      // also an integer.
      const halfy: number = arg2 / 2; // should be computed exactly
      const yisoddinteger: boolean = floor(halfy) !== halfy;
      if (arg2 > 0) {
        result = yisoddinteger ? arg1 : -arg1;
      } else {
        result = yisoddinteger ? -0 : 0;
      }
    }
  } else {
    // pow() sets errno on only some platforms, depending on whether it
    // follows _IEEE_, _POSIX_, _XOPEN_, or _SVID_, so we must check both
    // errno and invalid output values.  (We can't rely on just the
    // latter, either; some old platforms return a large-but-finite
    // HUGE_VAL when reporting overflow.)
    set_errno(0);
    result = pow(arg1, arg2);
    if (errno === EDOM || Number.isNaN(result)) {
      // We handled all possible domain errors above, so this should be
      // impossible.  However, old glibc versions on x86 have a bug that
      // causes them to fail this way for abs(y) greater than 2^63:
      //
      // https://sourceware.org/bugzilla/show_bug.cgi?id=3866
      //
      // Hence, if we get here, assume y is finite but large (large
      // enough to be certainly even). The result should be 0 if x == 0,
      // 1.0 if abs(x) == 1.0, otherwise an overflow or underflow error.
      if (arg1 === 0) {
        result = 0; // we already verified y is positive
      } else {
        const absx: number = fabs(arg1);
        if (absx === 1) {
          result = 1;
        } else if (arg2 >= 0 ? absx > 1 : absx < 1) {
          float_overflow_error();
        } else {
          float_underflow_error();
        }
      }
    } else if (errno === ERANGE) {
      if (result !== 0) {
        float_overflow_error();
      } else {
        float_underflow_error();
      }
    } else {
      if (isinf(result) !== 0) {
        float_overflow_error();
      }
      if (result === 0 && arg1 !== 0) {
        float_underflow_error();
      }
    }
  }
  return Float8GetDatum(result);
}

/** dexp      - returns the exponential function of arg1 */
export function dexp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Handle NaN and Inf cases explicitly.  This avoids needing to assume
  // that the platform's exp() conforms to POSIX for these cases, and it
  // removes some edge cases for the overflow checks below.
  if (Number.isNaN(arg1)) {
    result = arg1;
  } else if (isinf(arg1)) {
    // Per POSIX, exp(-Inf) is 0
    result = arg1 > 0 ? arg1 : 0;
  } else {
    // On some platforms, exp() will not set errno but just return Inf or
    // zero to report overflow/underflow; therefore, test both cases.
    set_errno(0);
    result = exp(arg1);
    if (errno === 34) {
      if (result !== 0) {
        float_overflow_error();
      } else {
        float_underflow_error();
      }
    } else if (isinf(result) !== 0) {
      float_overflow_error();
    } else if (result === 0) {
      float_underflow_error();
    }
  }
  return Float8GetDatum(result);
}

/** dlog1      - returns the natural logarithm of arg1 */
export function dlog1(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Emit particular SQLSTATE error codes for ln(). This is required by the
  // SQL standard.
  if (arg1 === 0) {
    throw ereport(21, $c, 1741, 'dlog1')(errcode(352583810), errmsg("cannot take logarithm of zero"));
  }
  if (arg1 < 0) {
    throw ereport(21, $c, 1745, 'dlog1')(errcode(352583810), errmsg("cannot take logarithm of a negative number"));
  }
  result = log(arg1);
  if (isinf(result) !== 0 && isinf(arg1) === 0) {
    float_overflow_error();
  }
  if (result === 0 && arg1 !== 1) {
    float_underflow_error();
  }
  return Float8GetDatum(result);
}

/** dlog10      - returns the base 10 logarithm of arg1 */
export function dlog10(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Emit particular SQLSTATE error codes for log(). The SQL spec doesn't
  // define log(), but it does define ln(), so it makes sense to emit the
  // same error code for an analogous error condition.
  if (arg1 === 0) {
    throw ereport(21, $c, 1774, 'dlog10')(errcode(352583810), errmsg("cannot take logarithm of zero"));
  }
  if (arg1 < 0) {
    throw ereport(21, $c, 1778, 'dlog10')(errcode(352583810), errmsg("cannot take logarithm of a negative number"));
  }
  result = log10(arg1);
  if (isinf(result) !== 0 && isinf(arg1) === 0) {
    float_overflow_error();
  }
  if (result === 0 && arg1 !== 1) {
    float_underflow_error();
  }
  return Float8GetDatum(result);
}

/** dacos      - returns the arccos of arg1 (radians) */
export function dacos(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Per the POSIX spec, return NaN if the input is NaN
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  // The principal branch of the inverse cosine function maps values in the
  // range [-1, 1] to values in the range [0, Pi], so we should reject any
  // inputs outside that range and the result will always be finite.
  if (arg1 < -1 || arg1 > 1) {
    throw ereport(21, $c, 1811, 'dacos')(errcode(50331778), errmsg("input is out of range"));
  }
  result = acos(arg1);
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** dasin      - returns the arcsin of arg1 (radians) */
export function dasin(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Per the POSIX spec, return NaN if the input is NaN
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  // The principal branch of the inverse sine function maps values in the
  // range [-1, 1] to values in the range [-Pi/2, Pi/2], so we should reject
  // any inputs outside that range and the result will always be finite.
  if (arg1 < -1 || arg1 > 1) {
    throw ereport(21, $c, 1842, 'dasin')(errcode(50331778), errmsg("input is out of range"));
  }
  result = asin(arg1);
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** datan      - returns the arctan of arg1 (radians) */
export function datan(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Per the POSIX spec, return NaN if the input is NaN
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  // The principal branch of the inverse tangent function maps all inputs to
  // values in the range [-Pi/2, Pi/2], so the result should always be
  // finite, even if the input is infinite.
  result = atan(arg1);
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** atan2      - returns the arctan of arg1/arg2 (radians) */
export function datan2(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  let result: number = 0;
  // Per the POSIX spec, return NaN if either input is NaN
  if (Number.isNaN(arg1) || Number.isNaN(arg2)) {
    return Float8GetDatum(get_float8_nan());
  }
  // atan2 maps all inputs to values in the range [-Pi, Pi], so the result
  // should always be finite, even if the inputs are infinite.
  result = atan2(arg1, arg2);
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** dcos      - returns the cosine of arg1 (radians) */
export function dcos(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Per the POSIX spec, return NaN if the input is NaN
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  // cos() is periodic and so theoretically can work for all finite inputs,
  // but some implementations may choose to throw error if the input is so
  // large that there are no significant digits in the result.  So we should
  // check for errors.  POSIX allows an error to be reported either via
  // errno or via fetestexcept(), but currently we only support checking
  // errno.  (fetestexcept() is rumored to report underflow unreasonably
  // early on some platforms, so it's not clear that believing it would be a
  // net improvement anyway.)
  //
  // For infinite inputs, POSIX specifies that the trigonometric functions
  // should return a domain error; but we won't notice that unless the
  // platform reports via errno, so also explicitly test for infinite
  // inputs.
  set_errno(0);
  result = cos(arg1);
  if (errno !== 0 || isinf(arg1) !== 0) {
    throw ereport(21, $c, 1937, 'dcos')(errcode(50331778), errmsg("input is out of range"));
  }
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** dcot      - returns the cotangent of arg1 (radians) */
export function dcot(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Per the POSIX spec, return NaN if the input is NaN
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  // Be sure to throw an error if the input is infinite --- see dcos()
  set_errno(0);
  result = tan(arg1);
  if (errno !== 0 || isinf(arg1) !== 0) {
    throw ereport(21, $c, 1964, 'dcot')(errcode(50331778), errmsg("input is out of range"));
  }
  result = 1 / result;
  // Not checking for overflow because cot(0) == Inf
  return Float8GetDatum(result);
}

/** dsin      - returns the sine of arg1 (radians) */
export function dsin(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Per the POSIX spec, return NaN if the input is NaN
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  // Be sure to throw an error if the input is infinite --- see dcos()
  set_errno(0);
  result = sin(arg1);
  if (errno !== 0 || isinf(arg1) !== 0) {
    throw ereport(21, $c, 1992, 'dsin')(errcode(50331778), errmsg("input is out of range"));
  }
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** dtan      - returns the tangent of arg1 (radians) */
export function dtan(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Per the POSIX spec, return NaN if the input is NaN
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  // Be sure to throw an error if the input is infinite --- see dcos()
  set_errno(0);
  result = tan(arg1);
  if (errno !== 0 || isinf(arg1) !== 0) {
    throw ereport(21, $c, 2019, 'dtan')(errcode(50331778), errmsg("input is out of range"));
  }
  // Not checking for overflow because tan(pi/2) == Inf
  return Float8GetDatum(result);
}

// ========== DEGREE-BASED TRIGONOMETRIC FUNCTIONS ==========

/**
 * Initialize the cached constants declared at the head of this file
 * (sin_30 etc).  The fact that we need those at all, let alone need this
 * Rube-Goldberg-worthy method of initializing them, is because there are
 * compilers out there that will precompute expressions such as sin(constant)
 * using a sin() function different from what will be used at runtime.  If we
 * want exact results, we must ensure that none of the scaling constants used
 * in the degree-based trig functions are computed that way.  To do so, we
 * compute them from the variables degree_c_thirty etc, which are also really
 * constants, but the compiler cannot assume that.
 *
 * Other hazards we are trying to forestall with this kluge include the
 * possibility that compilers will rearrange the expressions, or compute
 * some intermediate results in registers wider than a standard double.
 *
 * In the places where we use these constants, the typical pattern is like
 *   volatile float8 sin_x = sin(x * RADIANS_PER_DEGREE);
 *   return (sin_x / sin_30);
 * where we hope to get a value of exactly 1.0 from the division when x = 30.
 * The volatile temporary variable is needed on machines with wide float
 * registers, to ensure that the result of sin(x) is rounded to double width
 * the same as the value of sin_30 has been.  Experimentation with gcc shows
 * that marking the temp variable volatile is necessary to make the store and
 * reload actually happen; hopefully the same trick works for other compilers.
 * (gcc's documentation suggests using the -ffloat-store compiler switch to
 * ensure this, but that is compiler-specific and it also pessimizes code in
 * many places where we don't care about this.)
 */
export function init_degree_constants(): void {
  sin_30 = sin(degree_c_thirty * RADIANS_PER_DEGREE);
  one_minus_cos_60 = 1 - cos(degree_c_sixty * RADIANS_PER_DEGREE);
  asin_0_5 = asin(degree_c_one_half);
  acos_0_5 = acos(degree_c_one_half);
  atan_1_0 = atan(degree_c_one);
  tan_45 = sind_q1(degree_c_forty_five) / cosd_q1(degree_c_forty_five);
  cot_45 = cosd_q1(degree_c_forty_five) / sind_q1(degree_c_forty_five);
  degree_consts_set = true;
}

/**
 *   asind_q1    - returns the inverse sine of x in degrees, for x in
 *             the range [0, 1].  The result is an angle in the
 *             first quadrant --- [0, 90] degrees.
 *
 *             For the 3 special case inputs (0, 0.5 and 1), this
 *             function will return exact values (0, 30 and 90
 *             degrees respectively).
 */
export function asind_q1(x: number): number {
  // Stitch together inverse sine and cosine functions for the ranges [0,
  // 0.5] and (0.5, 1].  Each expression below is guaranteed to return
  // exactly 30 for x=0.5, so the result is a continuous monotonic function
  // over the full range.
  if (x <= 0.5) {
    const asin_x: number = asin(x);
    return asin_x / asin_0_5 * 30;
  } else {
    const acos_x: number = acos(x);
    return 90 - acos_x / acos_0_5 * 60;
  }
}

/**
 *   acosd_q1    - returns the inverse cosine of x in degrees, for x in
 *             the range [0, 1].  The result is an angle in the
 *             first quadrant --- [0, 90] degrees.
 *
 *             For the 3 special case inputs (0, 0.5 and 1), this
 *             function will return exact values (0, 60 and 90
 *             degrees respectively).
 */
export function acosd_q1(x: number): number {
  // Stitch together inverse sine and cosine functions for the ranges [0,
  // 0.5] and (0.5, 1].  Each expression below is guaranteed to return
  // exactly 60 for x=0.5, so the result is a continuous monotonic function
  // over the full range.
  if (x <= 0.5) {
    const asin_x: number = asin(x);
    return 90 - asin_x / asin_0_5 * 30;
  } else {
    const acos_x: number = acos(x);
    return acos_x / acos_0_5 * 60;
  }
}

/** dacosd      - returns the arccos of arg1 (degrees) */
export function dacosd(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Per the POSIX spec, return NaN if the input is NaN
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  if (!degree_consts_set) {
    init_degree_constants();
  }
  // The principal branch of the inverse cosine function maps values in the
  // range [-1, 1] to values in the range [0, 180], so we should reject any
  // inputs outside that range and the result will always be finite.
  if (arg1 < -1 || arg1 > 1) {
    throw ereport(21, $c, 2166, 'dacosd')(errcode(50331778), errmsg("input is out of range"));
  }
  if (arg1 >= 0) {
    result = acosd_q1(arg1);
  } else {
    result = 90 + asind_q1(-arg1);
  }
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** dasind      - returns the arcsin of arg1 (degrees) */
export function dasind(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Per the POSIX spec, return NaN if the input is NaN
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  if (!degree_consts_set) {
    init_degree_constants();
  }
  // The principal branch of the inverse sine function maps values in the
  // range [-1, 1] to values in the range [-90, 90], so we should reject any
  // inputs outside that range and the result will always be finite.
  if (arg1 < -1 || arg1 > 1) {
    throw ereport(21, $c, 2203, 'dasind')(errcode(50331778), errmsg("input is out of range"));
  }
  if (arg1 >= 0) {
    result = asind_q1(arg1);
  } else {
    result = -asind_q1(-arg1);
  }
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** datand      - returns the arctan of arg1 (degrees) */
export function datand(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  let atan_arg1: number = 0;
  // Per the POSIX spec, return NaN if the input is NaN
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  if (!degree_consts_set) {
    init_degree_constants();
  }
  // The principal branch of the inverse tangent function maps all inputs to
  // values in the range [-90, 90], so the result should always be finite,
  // even if the input is infinite.  Additionally, we take care to ensure
  // than when arg1 is 1, the result is exactly 45.
  atan_arg1 = atan(arg1);
  result = atan_arg1 / atan_1_0 * 45;
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** atan2d      - returns the arctan of arg1/arg2 (degrees) */
export function datan2d(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  let result: number = 0;
  let atan2_arg1_arg2: number = 0;
  // Per the POSIX spec, return NaN if either input is NaN
  if (Number.isNaN(arg1) || Number.isNaN(arg2)) {
    return Float8GetDatum(get_float8_nan());
  }
  if (!degree_consts_set) {
    init_degree_constants();
  }
  // atan2d maps all inputs to values in the range [-180, 180], so the
  // result should always be finite, even if the inputs are infinite.
  //
  // Note: this coding assumes that atan(1.0) is a suitable scaling constant
  // to get an exact result from atan2().  This might well fail on us at
  // some point, requiring us to decide exactly what inputs we think we're
  // going to guarantee an exact result for.
  atan2_arg1_arg2 = atan2(arg1, arg2);
  result = atan2_arg1_arg2 / atan_1_0 * 45;
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/**
 *   sind_0_to_30  - returns the sine of an angle that lies between 0 and
 *             30 degrees.  This will return exactly 0 when x is 0,
 *             and exactly 0.5 when x is 30 degrees.
 */
export function sind_0_to_30(x: number): number {
  const sin_x: number = sin(x * RADIANS_PER_DEGREE);
  return sin_x / sin_30 / 2;
}

/**
 *   cosd_0_to_60  - returns the cosine of an angle that lies between 0
 *             and 60 degrees.  This will return exactly 1 when x
 *             is 0, and exactly 0.5 when x is 60 degrees.
 */
export function cosd_0_to_60(x: number): number {
  const one_minus_cos_x: number = 1 - cos(x * RADIANS_PER_DEGREE);
  return 1 - one_minus_cos_x / one_minus_cos_60 / 2;
}

/**
 *   sind_q1      - returns the sine of an angle in the first quadrant
 *             (0 to 90 degrees).
 */
export function sind_q1(x: number): number {
  // Stitch together the sine and cosine functions for the ranges [0, 30]
  // and (30, 90].  These guarantee to return exact answers at their
  // endpoints, so the overall result is a continuous monotonic function
  // that gives exact results when x = 0, 30 and 90 degrees.
  if (x <= 30) {
    return sind_0_to_30(x);
  } else {
    return cosd_0_to_60(90 - x);
  }
}

/**
 *   cosd_q1      - returns the cosine of an angle in the first quadrant
 *             (0 to 90 degrees).
 */
export function cosd_q1(x: number): number {
  // Stitch together the sine and cosine functions for the ranges [0, 60]
  // and (60, 90].  These guarantee to return exact answers at their
  // endpoints, so the overall result is a continuous monotonic function
  // that gives exact results when x = 0, 60 and 90 degrees.
  if (x <= 60) {
    return cosd_0_to_60(x);
  } else {
    return sind_0_to_30(90 - x);
  }
}

/** dcosd      - returns the cosine of arg1 (degrees) */
export function dcosd(fcinfo: FunctionCallInfoBaseData): Datum {
  let arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  let sign: number = 1;
  // Per the POSIX spec, return NaN if the input is NaN and throw an error
  // if the input is infinite.
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  if (isinf(arg1)) {
    throw ereport(21, $c, 2373, 'dcosd')(errcode(50331778), errmsg("input is out of range"));
  }
  if (!degree_consts_set) {
    init_degree_constants();
  }
  // Reduce the range of the input to [0,90] degrees
  arg1 = fmod(arg1, 360);
  if (arg1 < 0) {
    // cosd(-x) = cosd(x)
    arg1 = -arg1;
  }
  if (arg1 > 180) {
    // cosd(360-x) = cosd(x)
    arg1 = 360 - arg1;
  }
  if (arg1 > 90) {
    // cosd(180-x) = -cosd(x)
    arg1 = 180 - arg1;
    sign = -sign;
  }
  result = sign * cosd_q1(arg1);
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** dcotd      - returns the cotangent of arg1 (degrees) */
export function dcotd(fcinfo: FunctionCallInfoBaseData): Datum {
  let arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  let cot_arg1: number = 0;
  let sign: number = 1;
  // Per the POSIX spec, return NaN if the input is NaN and throw an error
  // if the input is infinite.
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  if (isinf(arg1)) {
    throw ereport(21, $c, 2429, 'dcotd')(errcode(50331778), errmsg("input is out of range"));
  }
  if (!degree_consts_set) {
    init_degree_constants();
  }
  // Reduce the range of the input to [0,90] degrees
  arg1 = fmod(arg1, 360);
  if (arg1 < 0) {
    // cotd(-x) = -cotd(x)
    arg1 = -arg1;
    sign = -sign;
  }
  if (arg1 > 180) {
    // cotd(360-x) = -cotd(x)
    arg1 = 360 - arg1;
    sign = -sign;
  }
  if (arg1 > 90) {
    // cotd(180-x) = -cotd(x)
    arg1 = 180 - arg1;
    sign = -sign;
  }
  cot_arg1 = cosd_q1(arg1) / sind_q1(arg1);
  result = sign * (cot_arg1 / cot_45);
  // On some machines we get cotd(270) = minus zero, but this isn't always
  // true.  For portability, and because the user constituency for this
  // function probably doesn't want minus zero, force it to plain zero.
  if (result === 0) {
    result = 0;
  }
  // Not checking for overflow because cotd(0) == Inf
  return Float8GetDatum(result);
}

/** dsind      - returns the sine of arg1 (degrees) */
export function dsind(fcinfo: FunctionCallInfoBaseData): Datum {
  let arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  let sign: number = 1;
  // Per the POSIX spec, return NaN if the input is NaN and throw an error
  // if the input is infinite.
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  if (isinf(arg1)) {
    throw ereport(21, $c, 2494, 'dsind')(errcode(50331778), errmsg("input is out of range"));
  }
  if (!degree_consts_set) {
    init_degree_constants();
  }
  // Reduce the range of the input to [0,90] degrees
  arg1 = fmod(arg1, 360);
  if (arg1 < 0) {
    // sind(-x) = -sind(x)
    arg1 = -arg1;
    sign = -sign;
  }
  if (arg1 > 180) {
    // sind(360-x) = -sind(x)
    arg1 = 360 - arg1;
    sign = -sign;
  }
  if (arg1 > 90) {
    // sind(180-x) = sind(x)
    arg1 = 180 - arg1;
  }
  result = sign * sind_q1(arg1);
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** dtand      - returns the tangent of arg1 (degrees) */
export function dtand(fcinfo: FunctionCallInfoBaseData): Datum {
  let arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  let tan_arg1: number = 0;
  let sign: number = 1;
  // Per the POSIX spec, return NaN if the input is NaN and throw an error
  // if the input is infinite.
  if (Number.isNaN(arg1)) {
    return Float8GetDatum(get_float8_nan());
  }
  if (isinf(arg1)) {
    throw ereport(21, $c, 2551, 'dtand')(errcode(50331778), errmsg("input is out of range"));
  }
  if (!degree_consts_set) {
    init_degree_constants();
  }
  // Reduce the range of the input to [0,90] degrees
  arg1 = fmod(arg1, 360);
  if (arg1 < 0) {
    // tand(-x) = -tand(x)
    arg1 = -arg1;
    sign = -sign;
  }
  if (arg1 > 180) {
    // tand(360-x) = -tand(x)
    arg1 = 360 - arg1;
    sign = -sign;
  }
  if (arg1 > 90) {
    // tand(180-x) = -tand(x)
    arg1 = 180 - arg1;
    sign = -sign;
  }
  tan_arg1 = sind_q1(arg1) / cosd_q1(arg1);
  result = sign * (tan_arg1 / tan_45);
  // On some machines we get tand(180) = minus zero, but this isn't always
  // true.  For portability, and because the user constituency for this
  // function probably doesn't want minus zero, force it to plain zero.
  if (result === 0) {
    result = 0;
  }
  // Not checking for overflow because tand(90) == Inf
  return Float8GetDatum(result);
}

/** degrees    - returns degrees converted from radians */
export function degrees(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  return Float8GetDatum(float8_div(arg1, 0.017453292519943295));
}

/** dpi        - returns the constant PI */
export function dpi(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(3.141592653589793);
}

/** radians    - returns radians converted from degrees */
export function radians(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  return Float8GetDatum(float8_mul(arg1, 0.017453292519943295));
}

// ========== HYPERBOLIC FUNCTIONS ==========

/** dsinh      - returns the hyperbolic sine of arg1 */
export function dsinh(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  set_errno(0);
  result = sinh(arg1);
  // if an ERANGE error occurs, it means there is an overflow.  For sinh,
  // the result should be either -infinity or infinity, depending on the
  // sign of arg1.
  if (errno === ERANGE) {
    if (arg1 < 0) {
      result = -get_float8_infinity();
    } else {
      result = get_float8_infinity();
    }
  }
  return Float8GetDatum(result);
}

/** dcosh      - returns the hyperbolic cosine of arg1 */
export function dcosh(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  set_errno(0);
  result = cosh(arg1);
  // if an ERANGE error occurs, it means there is an overflow.  As cosh is
  // always positive, it always means the result is positive infinity.
  if (errno === ERANGE) {
    result = get_float8_infinity();
  }
  if (result === 0) {
    float_underflow_error();
  }
  return Float8GetDatum(result);
}

/** dtanh      - returns the hyperbolic tangent of arg1 */
export function dtanh(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // For tanh, we don't need an errno check because it never overflows.
  result = tanh(arg1);
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** dasinh      - returns the inverse hyperbolic sine of arg1 */
export function dasinh(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // For asinh, we don't need an errno check because it never overflows.
  result = asinh(arg1);
  return Float8GetDatum(result);
}

/** dacosh      - returns the inverse hyperbolic cosine of arg1 */
export function dacosh(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // acosh is only defined for inputs >= 1.0.  By checking this ourselves,
  // we need not worry about checking for an EDOM error, which is a good
  // thing because some implementations will report that for NaN. Otherwise,
  // no error is possible.
  if (arg1 < 1) {
    throw ereport(21, $c, 2742, 'dacosh')(errcode(50331778), errmsg("input is out of range"));
  }
  result = acosh(arg1);
  return Float8GetDatum(result);
}

/** datanh      - returns the inverse hyperbolic tangent of arg1 */
export function datanh(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // atanh is only defined for inputs between -1 and 1.  By checking this
  // ourselves, we need not worry about checking for an EDOM error, which is
  // a good thing because some implementations will report that for NaN.
  if (arg1 < -1 || arg1 > 1) {
    throw ereport(21, $c, 2766, 'datanh')(errcode(50331778), errmsg("input is out of range"));
  }
  // Also handle the infinity cases ourselves; this is helpful because old
  // glibc versions may produce the wrong errno for this.  All other inputs
  // cannot produce an error.
  if (arg1 === -1) {
    result = -get_float8_infinity();
  } else if (arg1 === 1) {
    result = get_float8_infinity();
  } else {
    result = atanh(arg1);
  }
  return Float8GetDatum(result);
}

// ========== ERROR FUNCTIONS ==========

/** derf      - returns the error function: erf(arg1) */
export function derf(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // For erf, we don't need an errno check because it never overflows.
  result = erf(arg1);
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/** derfc      - returns the complementary error function: 1 - erf(arg1) */
export function derfc(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // For erfc, we don't need an errno check because it never overflows.
  result = erfc(arg1);
  if (isinf(result) !== 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

// ========== GAMMA FUNCTIONS ==========

/** dgamma      - returns the gamma function of arg1 */
export function dgamma(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // Handle NaN and Inf cases explicitly.  This simplifies the overflow
  // checks on platforms that do not set errno.
  if (Number.isNaN(arg1)) {
    result = arg1;
  } else if (isinf(arg1)) {
    // Per POSIX, an input of -Inf causes a domain error
    if (arg1 < 0) {
      float_overflow_error();
      result = get_float8_nan(); // keep compiler quiet
    } else {
      result = arg1;
    }
  } else {
    // Note: the POSIX/C99 gamma function is called "tgamma", not "gamma".
    //
    // On some platforms, tgamma() will not set errno but just return Inf,
    // NaN, or zero to report overflow/underflow; therefore, test those
    // cases explicitly (note that, like the exponential function, the
    // gamma function has no zeros).
    set_errno(0);
    result = tgamma(arg1);
    if (errno !== 0 || isinf(result) !== 0 || Number.isNaN(result)) {
      if (result !== 0) {
        float_overflow_error();
      } else {
        float_underflow_error();
      }
    } else if (result === 0) {
      float_underflow_error();
    }
  }
  return Float8GetDatum(result);
}

/** dlgamma      - natural logarithm of absolute value of gamma of arg1 */
export function dlgamma(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  let result: number = 0;
  // On some versions of AIX, lgamma(NaN) fails with ERANGE
  // Note: lgamma may not be thread-safe because it may write to a global
  // variable signgam, which may not be thread-local. However, this doesn't
  // matter to us, since we don't use signgam.
  set_errno(0);
  result = lgamma(arg1);
  // If an ERANGE error occurs, it means there was an overflow or a pole
  // error (which happens for zero and negative integer inputs).
  //
  // On some platforms, lgamma() will not set errno but just return infinity
  // to report overflow, but it should never underflow.
  if (errno === ERANGE || isinf(result) !== 0 && isinf(arg1) === 0) {
    float_overflow_error();
  }
  return Float8GetDatum(result);
}

/**
 *   =========================
 *   FLOAT AGGREGATE OPERATORS
 *   =========================
 *
 *   float8_accum    - accumulate for AVG(), variance aggregates, etc.
 *   float4_accum    - same, but input data is float4
 *   float8_avg      - produce final result for float AVG()
 *   float8_var_samp    - produce final result for float VAR_SAMP()
 *   float8_var_pop    - produce final result for float VAR_POP()
 *   float8_stddev_samp  - produce final result for float STDDEV_SAMP()
 *   float8_stddev_pop  - produce final result for float STDDEV_POP()
 *
 * The naive schoolbook implementation of these aggregates works by
 * accumulating sum(X) and sum(X^2).  However, this approach suffers from
 * large rounding errors in the final computation of quantities like the
 * population variance (N*sum(X^2) - sum(X)^2) / N^2, since each of the
 * intermediate terms is potentially very large, while the difference is often
 * quite small.
 *
 * Instead we use the Youngs-Cramer algorithm [1] which works by accumulating
 * Sx=sum(X) and Sxx=sum((X-Sx/N)^2), using a numerically stable algorithm to
 * incrementally update those quantities.  The final computations of each of
 * the aggregate values is then trivial and gives more accurate results (for
 * example, the population variance is just Sxx/N).  This algorithm is also
 * fairly easy to generalize to allow parallel execution without loss of
 * precision (see, for example, [2]).  For more details, and a comparison of
 * this with other algorithms, see [3].
 *
 * The transition datatype for all these aggregates is a 3-element array
 * of float8, holding the values N, Sx, Sxx in that order.
 *
 * Note that we represent N as a float to avoid having to build a special
 * datatype.  Given a reasonable floating-point implementation, there should
 * be no accuracy loss unless N exceeds 2 ^ 52 or so (by which time the
 * user will have doubtless lost interest anyway...)
 *
 * [1] Some Results Relevant to Choice of Sum and Sum-of-Product Algorithms,
 * E. A. Youngs and E. M. Cramer, Technometrics Vol 13, No 3, August 1971.
 *
 * [2] Updating Formulae and a Pairwise Algorithm for Computing Sample
 * Variances, T. F. Chan, G. H. Golub & R. J. LeVeque, COMPSTAT 1982.
 *
 * [3] Numerically Stable Parallel Computation of (Co-)Variance, Erich
 * Schubert and Michael Gertz, Proceedings of the 30th International
 * Conference on Scientific and Statistical Database Management, 2018.
 */
export function check_float8_array(transarray: ArrayType, caller: Ptr, n: number): Arr<number> {
  // We expect the input to be an N-element float array; verify that. We
  // don't need to use deconstruct_array() since the array data is just
  // going to look like a C array of N float8 values.
  if (transarray.ndim !== 1 || readI32(transarray.$add(ArrayType.$size)) !== n || transarray.dataoffset !== 0 || transarray.elemtype !== FLOAT8OID) {
    throw elog(21, $c, 2985, 'check_float8_array')("%s: expected %d-element float8 array", caller, n);
  }
  return arrAt(transarray.$add(transarray.dataoffset !== 0 ? transarray.dataoffset : alignDown(ArrayType.$size + 8 * transarray.ndim + 7, 8)), "f64");
}

/**
 * float8_combine
 *
 * An aggregate combine function used to combine two 3 fields
 * aggregate transition data into a single transition data.
 * This function is used only in two stage aggregation and
 * shouldn't be called outside aggregate context.
 */
export function float8_combine(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray1: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const transarray2: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  let transvalues1: Arr<number> = null;
  let transvalues2: Arr<number> = null;
  let N1: number = 0;
  let Sx1: number = 0;
  let Sxx1: number = 0;
  let N2: number = 0;
  let Sx2: number = 0;
  let Sxx2: number = 0;
  let tmp: number = 0;
  let N: number = 0;
  let Sx: number = 0;
  let Sxx: number = 0;
  transvalues1 = check_float8_array(transarray1, $("float8_combine"), 3);
  transvalues2 = check_float8_array(transarray2, $("float8_combine"), 3);
  N1 = transvalues1[0];
  Sx1 = transvalues1[1];
  Sxx1 = transvalues1[2];
  N2 = transvalues2[0];
  Sx2 = transvalues2[1];
  Sxx2 = transvalues2[2];
  // The transition values combine using a generalization of the
  // Youngs-Cramer algorithm as follows:
  //
  // N = N1 + N2
  // Sx = Sx1 + Sx2
  // Sxx = Sxx1 + Sxx2 + N1 * N2 * (Sx1/N1 - Sx2/N2)^2 / N;
  //
  // It's worth handling the special cases N1 = 0 and N2 = 0 separately
  // since those cases are trivial, and we then don't need to worry about
  // division-by-zero errors in the general case.
  if (N1 === 0) {
    N = N2;
    Sx = Sx2;
    Sxx = Sxx2;
  } else if (N2 === 0) {
    N = N1;
    Sx = Sx1;
    Sxx = Sxx1;
  } else {
    N = N1 + N2;
    Sx = float8_pl(Sx1, Sx2);
    tmp = Sx1 / N1 - Sx2 / N2;
    Sxx = Sxx1 + Sxx2 + N1 * N2 * tmp * tmp / N;
    if (isinf(Sxx) !== 0 && isinf(Sxx1) === 0 && isinf(Sxx2) === 0) {
      float_overflow_error();
    }
  }
  // If we're invoked as an aggregate, we can cheat and modify our first
  // parameter in-place to reduce palloc overhead. Otherwise we construct a
  // new array with the updated transition data and return it.
  if (AggCheckCallContext(fcinfo, null)) {
    transvalues1[0] = N;
    transvalues1[1] = Sx;
    transvalues1[2] = Sxx;
    return transarray1 ?? 0;
  } else {
    let result: ArrayType = null;
    const transdatums = newArray<Datum>(3, 0);
    transdatums[0] = Float8GetDatum(N);
    transdatums[1] = Float8GetDatum(Sx);
    transdatums[2] = Float8GetDatum(Sxx);
    result = construct_array_builtin(transdatums, 3, FLOAT8OID);
    return result ?? 0;
  }
}

export function float8_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const newval: number = DatumGetFloat8(fcinfo.args[1].value);
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sx: number = 0;
  let Sxx: number = 0;
  let tmp: number = 0;
  transvalues = check_float8_array(transarray, $("float8_accum"), 3);
  N = transvalues[0];
  Sx = transvalues[1];
  Sxx = transvalues[2];
  // Use the Youngs-Cramer algorithm to incorporate the new value into the
  // transition values.
  N += 1;
  Sx += newval;
  if (transvalues[0] > 0) {
    tmp = newval * N - Sx;
    Sxx += tmp * tmp / (N * transvalues[0]);
    // Overflow check.  We only report an overflow error when finite
    // inputs lead to infinite results.  Note also that Sxx should be NaN
    // if any of the inputs are infinite, so we intentionally prevent Sxx
    // from becoming infinite.
    if (isinf(Sx) !== 0 || isinf(Sxx) !== 0) {
      if (isinf(transvalues[1]) === 0 && isinf(newval) === 0) {
        float_overflow_error();
      }
      Sxx = get_float8_nan();
    }
  } else {
    // At the first input, we normally can leave Sxx as 0.  However, if
    // the first input is Inf or NaN, we'd better force Sxx to NaN;
    // otherwise we will falsely report variance zero when there are no
    // more inputs.
    if (Number.isNaN(newval) || isinf(newval) !== 0) {
      Sxx = get_float8_nan();
    }
  }
  // If we're invoked as an aggregate, we can cheat and modify our first
  // parameter in-place to reduce palloc overhead. Otherwise we construct a
  // new array with the updated transition data and return it.
  if (AggCheckCallContext(fcinfo, null)) {
    transvalues[0] = N;
    transvalues[1] = Sx;
    transvalues[2] = Sxx;
    return transarray ?? 0;
  } else {
    let result: ArrayType = null;
    const transdatums = newArray<Datum>(3, 0);
    transdatums[0] = Float8GetDatum(N);
    transdatums[1] = Float8GetDatum(Sx);
    transdatums[2] = Float8GetDatum(Sxx);
    result = construct_array_builtin(transdatums, 3, FLOAT8OID);
    return result ?? 0;
  }
}

export function float4_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  // do computations as float8
  const newval: number = DatumGetFloat4(fcinfo.args[1].value);
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sx: number = 0;
  let Sxx: number = 0;
  let tmp: number = 0;
  transvalues = check_float8_array(transarray, $("float4_accum"), 3);
  N = transvalues[0];
  Sx = transvalues[1];
  Sxx = transvalues[2];
  // Use the Youngs-Cramer algorithm to incorporate the new value into the
  // transition values.
  N += 1;
  Sx += newval;
  if (transvalues[0] > 0) {
    tmp = newval * N - Sx;
    Sxx += tmp * tmp / (N * transvalues[0]);
    // Overflow check.  We only report an overflow error when finite
    // inputs lead to infinite results.  Note also that Sxx should be NaN
    // if any of the inputs are infinite, so we intentionally prevent Sxx
    // from becoming infinite.
    if (isinf(Sx) !== 0 || isinf(Sxx) !== 0) {
      if (isinf(transvalues[1]) === 0 && isinf(newval) === 0) {
        float_overflow_error();
      }
      Sxx = get_float8_nan();
    }
  } else {
    // At the first input, we normally can leave Sxx as 0.  However, if
    // the first input is Inf or NaN, we'd better force Sxx to NaN;
    // otherwise we will falsely report variance zero when there are no
    // more inputs.
    if (Number.isNaN(newval) || isinf(newval) !== 0) {
      Sxx = get_float8_nan();
    }
  }
  // If we're invoked as an aggregate, we can cheat and modify our first
  // parameter in-place to reduce palloc overhead. Otherwise we construct a
  // new array with the updated transition data and return it.
  if (AggCheckCallContext(fcinfo, null)) {
    transvalues[0] = N;
    transvalues[1] = Sx;
    transvalues[2] = Sxx;
    return transarray ?? 0;
  } else {
    let result: ArrayType = null;
    const transdatums = newArray<Datum>(3, 0);
    transdatums[0] = Float8GetDatum(N);
    transdatums[1] = Float8GetDatum(Sx);
    transdatums[2] = Float8GetDatum(Sxx);
    result = construct_array_builtin(transdatums, 3, FLOAT8OID);
    return result ?? 0;
  }
}

export function float8_avg(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sx: number = 0;
  transvalues = check_float8_array(transarray, $("float8_avg"), 3);
  N = transvalues[0];
  Sx = transvalues[1];
  // ignore Sxx
  // SQL defines AVG of no values to be NULL
  if (N === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return Float8GetDatum(Sx / N);
}

export function float8_var_pop(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sxx: number = 0;
  transvalues = check_float8_array(transarray, $("float8_var_pop"), 3);
  N = transvalues[0];
  // ignore Sx
  Sxx = transvalues[2];
  // Population variance is undefined when N is 0, so return NULL
  if (N === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  // Note that Sxx is guaranteed to be non-negative
  return Float8GetDatum(Sxx / N);
}

export function float8_var_samp(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sxx: number = 0;
  transvalues = check_float8_array(transarray, $("float8_var_samp"), 3);
  N = transvalues[0];
  // ignore Sx
  Sxx = transvalues[2];
  // Sample variance is undefined when N is 0 or 1, so return NULL
  if (N <= 1) {
    fcinfo.isnull = true;
    return 0;
  }
  // Note that Sxx is guaranteed to be non-negative
  return Float8GetDatum(Sxx / (N - 1));
}

export function float8_stddev_pop(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sxx: number = 0;
  transvalues = check_float8_array(transarray, $("float8_stddev_pop"), 3);
  N = transvalues[0];
  // ignore Sx
  Sxx = transvalues[2];
  // Population stddev is undefined when N is 0, so return NULL
  if (N === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  // Note that Sxx is guaranteed to be non-negative
  return Float8GetDatum(sqrt(Sxx / N));
}

export function float8_stddev_samp(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sxx: number = 0;
  transvalues = check_float8_array(transarray, $("float8_stddev_samp"), 3);
  N = transvalues[0];
  // ignore Sx
  Sxx = transvalues[2];
  // Sample stddev is undefined when N is 0 or 1, so return NULL
  if (N <= 1) {
    fcinfo.isnull = true;
    return 0;
  }
  // Note that Sxx is guaranteed to be non-negative
  return Float8GetDatum(sqrt(Sxx / (N - 1)));
}

/**
 *   =========================
 *   SQL2003 BINARY AGGREGATES
 *   =========================
 *
 * As with the preceding aggregates, we use the Youngs-Cramer algorithm to
 * reduce rounding errors in the aggregate final functions.
 *
 * The transition datatype for all these aggregates is an 8-element array of
 * float8, holding the values N, Sx=sum(X), Sxx=sum((X-Sx/N)^2), Sy=sum(Y),
 * Syy=sum((Y-Sy/N)^2), Sxy=sum((X-Sx/N)*(Y-Sy/N)), commonX, and commonY
 * in that order.
 *
 * commonX is defined as the common X value if all the X values were the same,
 * else NaN; likewise for commonY.  This is useful for deciding whether corr()
 * and related functions should return NULL.  This representation cannot
 * distinguish the-values-were-all-NaN from the-values-were-not-all-the-same,
 * but that's okay because for this purpose we use the IEEE float arithmetic
 * principle that two NaNs are never equal.  The SQL standard doesn't mention
 * NaNs, but it says that NULL is to be returned when N*sum(X*X) equals
 * sum(X)*sum(X) (etc), and that shouldn't be considered true for NaNs.
 * Testing this as written in the spec would be highly subject to roundoff
 * error, so instead we directly track whether all the inputs are equal.
 *
 * Note that Y is the first argument to all these aggregates!
 *
 * It might seem attractive to optimize this by having multiple accumulator
 * functions that only calculate the sums actually needed.  But on most
 * modern machines, a couple of extra floating-point multiplies will be
 * insignificant compared to the other per-tuple overhead, so I've chosen
 * to minimize code space instead.
 */
export function float8_regr_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const newvalY: number = DatumGetFloat8(fcinfo.args[1].value);
  const newvalX: number = DatumGetFloat8(fcinfo.args[2].value);
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sx: number = 0;
  let Sxx: number = 0;
  let Sy: number = 0;
  let Syy: number = 0;
  let Sxy: number = 0;
  let commonX: number = 0;
  let commonY: number = 0;
  let tmpX: number = 0;
  let tmpY: number = 0;
  let scale: number = 0;
  transvalues = check_float8_array(transarray, $("float8_regr_accum"), 8);
  N = transvalues[0];
  Sx = transvalues[1];
  Sxx = transvalues[2];
  Sy = transvalues[3];
  Syy = transvalues[4];
  Sxy = transvalues[5];
  commonX = transvalues[6];
  commonY = transvalues[7];
  // Use the Youngs-Cramer algorithm to incorporate the new values into the
  // transition values.
  N += 1;
  Sx += newvalX;
  Sy += newvalY;
  if (transvalues[0] > 0) {
    // Check to see if we have seen distinct inputs.  We can use a test
    // that's a bit cheaper than float8_ne() because if commonX is already
    // NaN, it does not matter whether the != test returns true or not.
    if (newvalX !== commonX || Number.isNaN(newvalX)) {
      commonX = get_float8_nan();
    }
    if (newvalY !== commonY || Number.isNaN(newvalY)) {
      commonY = get_float8_nan();
    }
    tmpX = newvalX * N - Sx;
    tmpY = newvalY * N - Sy;
    scale = 1 / (N * transvalues[0]);
    // If we have not seen distinct inputs, then Sxx, Syy, and/or Sxy
    // should remain zero (since Sx's exact value would be N * commonX,
    // etc).  Updating them would just create the possibility of injecting
    // roundoff error, and we need exact zero results so that the final
    // functions will return NULL in the right cases.
    if (Number.isNaN(commonX)) {
      Sxx += tmpX * tmpX * scale;
    }
    if (Number.isNaN(commonY)) {
      Syy += tmpY * tmpY * scale;
    }
    if (Number.isNaN(commonX) && Number.isNaN(commonY)) {
      Sxy += tmpX * tmpY * scale;
    } else if (Number.isNaN(newvalX) || isinf(newvalX) !== 0 || Number.isNaN(newvalY) || isinf(newvalY) !== 0) {
      // If one input has been constant so far, but the other one is Inf
      // or NaN this time, we must force Sxy to NaN to avoid falsely
      // reporting variance zero (compare the special case for the first
      // inputs, below).  Sxx and Syy don't have this issue.
      Sxy = get_float8_nan();
    }
    // Overflow check.  We only report an overflow error when finite
    // inputs lead to infinite results.  Note also that Sxx, Syy and Sxy
    // should be NaN if any of the relevant inputs are infinite, so we
    // intentionally prevent them from becoming infinite.
    if (isinf(Sx) !== 0 || isinf(Sxx) !== 0 || isinf(Sy) !== 0 || isinf(Syy) !== 0 || isinf(Sxy) !== 0) {
      if ((isinf(Sx) !== 0 || isinf(Sxx) !== 0) && isinf(transvalues[1]) === 0 && isinf(newvalX) === 0 || (isinf(Sy) !== 0 || isinf(Syy) !== 0) && isinf(transvalues[3]) === 0 && isinf(newvalY) === 0 || isinf(Sxy) !== 0 && isinf(transvalues[1]) === 0 && isinf(newvalX) === 0 && isinf(transvalues[3]) === 0 && isinf(newvalY) === 0) {
        float_overflow_error();
      }
      if (isinf(Sxx)) {
        Sxx = get_float8_nan();
      }
      if (isinf(Syy)) {
        Syy = get_float8_nan();
      }
      if (isinf(Sxy)) {
        Sxy = get_float8_nan();
      }
    }
  } else {
    // At the first input, we normally can leave Sxx et al as 0.  However,
    // if the first input is Inf or NaN, we'd better force the dependent
    // sums to NaN; otherwise we will falsely report variance zero when
    // there are no more inputs.
    if (Number.isNaN(newvalX) || isinf(newvalX) !== 0) {
      Sxx = Sxy = get_float8_nan();
    }
    if (Number.isNaN(newvalY) || isinf(newvalY) !== 0) {
      Syy = Sxy = get_float8_nan();
    }
    commonX = newvalX;
    commonY = newvalY;
  }
  // If we're invoked as an aggregate, we can cheat and modify our first
  // parameter in-place to reduce palloc overhead. Otherwise we construct a
  // new array with the updated transition data and return it.
  if (AggCheckCallContext(fcinfo, null)) {
    transvalues[0] = N;
    transvalues[1] = Sx;
    transvalues[2] = Sxx;
    transvalues[3] = Sy;
    transvalues[4] = Syy;
    transvalues[5] = Sxy;
    transvalues[6] = commonX;
    transvalues[7] = commonY;
    return transarray ?? 0;
  } else {
    let result: ArrayType = null;
    const transdatums = newArray<Datum>(8, 0);
    transdatums[0] = Float8GetDatum(N);
    transdatums[1] = Float8GetDatum(Sx);
    transdatums[2] = Float8GetDatum(Sxx);
    transdatums[3] = Float8GetDatum(Sy);
    transdatums[4] = Float8GetDatum(Syy);
    transdatums[5] = Float8GetDatum(Sxy);
    transdatums[6] = Float8GetDatum(commonX);
    transdatums[7] = Float8GetDatum(commonY);
    result = construct_array_builtin(transdatums, 8, FLOAT8OID);
    return result ?? 0;
  }
}

/**
 * float8_regr_combine
 *
 * An aggregate combine function used to combine two 8-fields
 * aggregate transition data into a single transition data.
 * This function is used only in two stage aggregation and
 * shouldn't be called outside aggregate context.
 */
export function float8_regr_combine(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray1: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const transarray2: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  let transvalues1: Arr<number> = null;
  let transvalues2: Arr<number> = null;
  let N1: number = 0;
  let Sx1: number = 0;
  let Sxx1: number = 0;
  let Sy1: number = 0;
  let Syy1: number = 0;
  let Sxy1: number = 0;
  let Cx1: number = 0;
  let Cy1: number = 0;
  let N2: number = 0;
  let Sx2: number = 0;
  let Sxx2: number = 0;
  let Sy2: number = 0;
  let Syy2: number = 0;
  let Sxy2: number = 0;
  let Cx2: number = 0;
  let Cy2: number = 0;
  let tmp1: number = 0;
  let tmp2: number = 0;
  let N: number = 0;
  let Sx: number = 0;
  let Sxx: number = 0;
  let Sy: number = 0;
  let Syy: number = 0;
  let Sxy: number = 0;
  let Cx: number = 0;
  let Cy: number = 0;
  transvalues1 = check_float8_array(transarray1, $("float8_regr_combine"), 8);
  transvalues2 = check_float8_array(transarray2, $("float8_regr_combine"), 8);
  N1 = transvalues1[0];
  Sx1 = transvalues1[1];
  Sxx1 = transvalues1[2];
  Sy1 = transvalues1[3];
  Syy1 = transvalues1[4];
  Sxy1 = transvalues1[5];
  Cx1 = transvalues1[6];
  Cy1 = transvalues1[7];
  N2 = transvalues2[0];
  Sx2 = transvalues2[1];
  Sxx2 = transvalues2[2];
  Sy2 = transvalues2[3];
  Syy2 = transvalues2[4];
  Sxy2 = transvalues2[5];
  Cx2 = transvalues2[6];
  Cy2 = transvalues2[7];
  // The transition values combine using a generalization of the
  // Youngs-Cramer algorithm as follows:
  //
  // N = N1 + N2
  // Sx = Sx1 + Sx2
  // Sxx = Sxx1 + Sxx2 + N1 * N2 * (Sx1/N1 - Sx2/N2)^2 / N
  // Sy = Sy1 + Sy2
  // Syy = Syy1 + Syy2 + N1 * N2 * (Sy1/N1 - Sy2/N2)^2 / N
  // Sxy = Sxy1 + Sxy2 + N1 * N2 * (Sx1/N1 - Sx2/N2) * (Sy1/N1 - Sy2/N2) / N
  //
  // It's worth handling the special cases N1 = 0 and N2 = 0 separately
  // since those cases are trivial, and we then don't need to worry about
  // division-by-zero errors in the general case.
  if (N1 === 0) {
    N = N2;
    Sx = Sx2;
    Sxx = Sxx2;
    Sy = Sy2;
    Syy = Syy2;
    Sxy = Sxy2;
    Cx = Cx2;
    Cy = Cy2;
  } else if (N2 === 0) {
    N = N1;
    Sx = Sx1;
    Sxx = Sxx1;
    Sy = Sy1;
    Syy = Syy1;
    Sxy = Sxy1;
    Cx = Cx1;
    Cy = Cy1;
  } else {
    N = N1 + N2;
    Sx = Sx1 + Sx2;
    Sy = Sy1 + Sy2;
    // Check to see if we have seen distinct inputs
    if (float8_eq(Cx1, Cx2)) {
      Cx = Cx1;
    } else {
      Cx = get_float8_nan();
    }
    if (float8_eq(Cy1, Cy2)) {
      Cy = Cy1;
    } else {
      Cy = get_float8_nan();
    }
    tmp1 = Sx1 / N1 - Sx2 / N2;
    tmp2 = Sy1 / N1 - Sy2 / N2;
    // As in float8_regr_accum, if we have not seen distinct inputs for X
    // (or Y) in either state, the corresponding sums should remain
    // exactly zero: both means are then exactly Cx, and computing the
    // correction terms from the rounded sums Sx1 and Sx2 would just
    // inject roundoff error.  We need exact zero results so that the
    // final functions will return NULL in the right cases.
    Sxx = Sxx1 + Sxx2;
    if (Number.isNaN(Cx)) {
      Sxx += N1 * N2 * tmp1 * tmp1 / N;
    }
    Syy = Syy1 + Syy2;
    if (Number.isNaN(Cy)) {
      Syy += N1 * N2 * tmp2 * tmp2 / N;
    }
    Sxy = Sxy1 + Sxy2;
    if (Number.isNaN(Cx) && Number.isNaN(Cy)) {
      Sxy += N1 * N2 * tmp1 * tmp2 / N;
    } else if (Number.isNaN(Sx) || isinf(Sx) !== 0 || Number.isNaN(Sy) || isinf(Sy) !== 0) {
      // If one input has been constant so far, but the other one has
      // been Inf or NaN, we must force Sxy to NaN to avoid falsely
      // reporting variance zero.  (We can't see individual X/Y values
      // from here, but if any one has been Inf or NaN, the sum Sx/Sy
      // must now be Inf or NaN.)  Sxx and Syy don't have this issue.
      Sxy = get_float8_nan();
    }
    // Overflow check, same logic as in float8_regr_accum.  (Some of this
    // is dead code here, but it's simpler to just make it match.)
    if (isinf(Sx) !== 0 || isinf(Sxx) !== 0 || isinf(Sy) !== 0 || isinf(Syy) !== 0 || isinf(Sxy) !== 0) {
      if ((isinf(Sx) !== 0 || isinf(Sxx) !== 0) && isinf(Sx1) === 0 && isinf(Sx2) === 0 || (isinf(Sy) !== 0 || isinf(Syy) !== 0) && isinf(Sy1) === 0 && isinf(Sy2) === 0 || isinf(Sxy) !== 0 && isinf(Sx1) === 0 && isinf(Sx2) === 0 && isinf(Sy1) === 0 && isinf(Sy2) === 0) {
        float_overflow_error();
      }
      if (isinf(Sxx)) {
        Sxx = get_float8_nan();
      }
      if (isinf(Syy)) {
        Syy = get_float8_nan();
      }
      if (isinf(Sxy)) {
        Sxy = get_float8_nan();
      }
    }
  }
  // If we're invoked as an aggregate, we can cheat and modify our first
  // parameter in-place to reduce palloc overhead. Otherwise we construct a
  // new array with the updated transition data and return it.
  if (AggCheckCallContext(fcinfo, null)) {
    transvalues1[0] = N;
    transvalues1[1] = Sx;
    transvalues1[2] = Sxx;
    transvalues1[3] = Sy;
    transvalues1[4] = Syy;
    transvalues1[5] = Sxy;
    transvalues1[6] = Cx;
    transvalues1[7] = Cy;
    return transarray1 ?? 0;
  } else {
    let result: ArrayType = null;
    const transdatums = newArray<Datum>(8, 0);
    transdatums[0] = Float8GetDatum(N);
    transdatums[1] = Float8GetDatum(Sx);
    transdatums[2] = Float8GetDatum(Sxx);
    transdatums[3] = Float8GetDatum(Sy);
    transdatums[4] = Float8GetDatum(Syy);
    transdatums[5] = Float8GetDatum(Sxy);
    transdatums[6] = Float8GetDatum(Cx);
    transdatums[7] = Float8GetDatum(Cy);
    result = construct_array_builtin(transdatums, 8, FLOAT8OID);
    return result ?? 0;
  }
}

export function float8_regr_sxx(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sxx: number = 0;
  transvalues = check_float8_array(transarray, $("float8_regr_sxx"), 8);
  N = transvalues[0];
  Sxx = transvalues[2];
  // if N is 0 we should return NULL
  if (N < 1) {
    fcinfo.isnull = true;
    return 0;
  }
  // Note that Sxx is guaranteed to be non-negative
  return Float8GetDatum(Sxx);
}

export function float8_regr_syy(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Syy: number = 0;
  transvalues = check_float8_array(transarray, $("float8_regr_syy"), 8);
  N = transvalues[0];
  Syy = transvalues[4];
  // if N is 0 we should return NULL
  if (N < 1) {
    fcinfo.isnull = true;
    return 0;
  }
  // Note that Syy is guaranteed to be non-negative
  return Float8GetDatum(Syy);
}

export function float8_regr_sxy(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sxy: number = 0;
  transvalues = check_float8_array(transarray, $("float8_regr_sxy"), 8);
  N = transvalues[0];
  Sxy = transvalues[5];
  // if N is 0 we should return NULL
  if (N < 1) {
    fcinfo.isnull = true;
    return 0;
  }
  // A negative result is valid here
  return Float8GetDatum(Sxy);
}

export function float8_regr_avgx(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sx: number = 0;
  let commonX: number = 0;
  transvalues = check_float8_array(transarray, $("float8_regr_avgx"), 8);
  N = transvalues[0];
  Sx = transvalues[1];
  commonX = transvalues[6];
  // if N is 0 we should return NULL
  if (N < 1) {
    fcinfo.isnull = true;
    return 0;
  }
  // if all inputs were the same just return that, avoiding roundoff error
  if (!Number.isNaN(commonX)) {
    return Float8GetDatum(commonX);
  }
  return Float8GetDatum(Sx / N);
}

export function float8_regr_avgy(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sy: number = 0;
  let commonY: number = 0;
  transvalues = check_float8_array(transarray, $("float8_regr_avgy"), 8);
  N = transvalues[0];
  Sy = transvalues[3];
  commonY = transvalues[7];
  // if N is 0 we should return NULL
  if (N < 1) {
    fcinfo.isnull = true;
    return 0;
  }
  // if all inputs were the same just return that, avoiding roundoff error
  if (!Number.isNaN(commonY)) {
    return Float8GetDatum(commonY);
  }
  return Float8GetDatum(Sy / N);
}

export function float8_covar_pop(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sxy: number = 0;
  transvalues = check_float8_array(transarray, $("float8_covar_pop"), 8);
  N = transvalues[0];
  Sxy = transvalues[5];
  // if N is 0 we should return NULL
  if (N < 1) {
    fcinfo.isnull = true;
    return 0;
  }
  return Float8GetDatum(Sxy / N);
}

export function float8_covar_samp(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sxy: number = 0;
  transvalues = check_float8_array(transarray, $("float8_covar_samp"), 8);
  N = transvalues[0];
  Sxy = transvalues[5];
  // if N is <= 1 we should return NULL
  if (N < 2) {
    fcinfo.isnull = true;
    return 0;
  }
  return Float8GetDatum(Sxy / (N - 1));
}

export function float8_corr(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sxx: number = 0;
  let Syy: number = 0;
  let Sxy: number = 0;
  let product: number = 0;
  let sqrtproduct: number = 0;
  let result: number = 0;
  transvalues = check_float8_array(transarray, $("float8_corr"), 8);
  N = transvalues[0];
  Sxx = transvalues[2];
  Syy = transvalues[4];
  Sxy = transvalues[5];
  // if N is 0 we should return NULL
  if (N < 1) {
    fcinfo.isnull = true;
    return 0;
  }
  // Note that Sxx and Syy are guaranteed to be non-negative
  // per spec, return NULL for horizontal and vertical lines
  if (Sxx === 0 || Syy === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  // The product Sxx * Syy might underflow or overflow.  If so, we can
  // recover by computing sqrt(Sxx) * sqrt(Syy) instead of sqrt(Sxx * Syy).
  // However, the double sqrt() calculation is a bit slower and less
  // accurate, so don't do it if we don't have to.
  product = Sxx * Syy;
  if (product === 0 || isinf(product) !== 0) {
    sqrtproduct = sqrt(Sxx) * sqrt(Syy);
  } else {
    sqrtproduct = sqrt(product);
  }
  result = Sxy / sqrtproduct;
  // Despite all these precautions, this formula can yield results outside
  // [-1, 1] due to roundoff error.  Clamp it to the expected range.
  if (result < -1) {
    result = -1;
  } else if (result > 1) {
    result = 1;
  }
  return Float8GetDatum(result);
}

export function float8_regr_r2(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sxx: number = 0;
  let Syy: number = 0;
  let Sxy: number = 0;
  let numerator: number = 0;
  let denominator: number = 0;
  let sqrtdenominator: number = 0;
  let sqrtresult: number = 0;
  let result: number = 0;
  transvalues = check_float8_array(transarray, $("float8_regr_r2"), 8);
  N = transvalues[0];
  Sxx = transvalues[2];
  Syy = transvalues[4];
  Sxy = transvalues[5];
  // if N is 0 we should return NULL
  if (N < 1) {
    fcinfo.isnull = true;
    return 0;
  }
  // Note that Sxx and Syy are guaranteed to be non-negative
  // per spec, return NULL for a vertical line
  if (Sxx === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  // per spec, return 1.0 for a horizontal line
  if (Syy === 0) {
    return Float8GetDatum(1);
  }
  // The products Sxy * Sxy and/or Sxx * Syy might underflow or overflow. If
  // so, we can recover by computing Sxy / (sqrt(Sxx) * sqrt(Syy)) and
  // squaring it instead.  However, the double sqrt() calculation is a bit
  // slower and less accurate, so don't do it if we don't have to.
  numerator = Sxy * Sxy;
  denominator = Sxx * Syy;
  if (numerator === 0 || isinf(numerator) !== 0 || denominator === 0 || isinf(denominator) !== 0) {
    sqrtdenominator = sqrt(Sxx) * sqrt(Syy);
    sqrtresult = Sxy / sqrtdenominator;
    result = sqrtresult * sqrtresult;
  } else {
    result = numerator / denominator;
  }
  // Despite all these precautions, this formula can yield results outside
  // [0, 1] due to roundoff error.  Clamp it to the expected range.
  //
  // Note that result is guaranteed to be non-negative because Sxx and Syy
  // are non-negative, so we only need to clamp the upper end of the range.
  if (result > 1) {
    result = 1;
  }
  return Float8GetDatum(result);
}

export function float8_regr_slope(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sxx: number = 0;
  let Sxy: number = 0;
  transvalues = check_float8_array(transarray, $("float8_regr_slope"), 8);
  N = transvalues[0];
  Sxx = transvalues[2];
  Sxy = transvalues[5];
  // if N is 0 we should return NULL
  if (N < 1) {
    fcinfo.isnull = true;
    return 0;
  }
  // Note that Sxx is guaranteed to be non-negative
  // per spec, return NULL for a vertical line
  if (Sxx === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return Float8GetDatum(Sxy / Sxx);
}

export function float8_regr_intercept(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transvalues: Arr<number> = null;
  let N: number = 0;
  let Sx: number = 0;
  let Sxx: number = 0;
  let Sy: number = 0;
  let Sxy: number = 0;
  let dy: number = 0;
  transvalues = check_float8_array(transarray, $("float8_regr_intercept"), 8);
  N = transvalues[0];
  Sx = transvalues[1];
  Sxx = transvalues[2];
  Sy = transvalues[3];
  Sxy = transvalues[5];
  // if N is 0 we should return NULL
  if (N < 1) {
    fcinfo.isnull = true;
    return 0;
  }
  // Note that Sxx is guaranteed to be non-negative
  // per spec, return NULL for a vertical line
  if (Sxx === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  // The intercept is given by (Sy - dy) / N, where dy = Sx * Sxy / Sxx.
  // However, when computing dy, the intermediate product Sx * Sxy might
  // underflow or overflow.  If so, we can recover by decomposing Sx, Sxy,
  // and Sxx into normalized mantissa and integer power-of-two components,
  // computing the corresponding components of dy, and then recomposing dy.
  // We avoid doing this if Sx, Sxy, or Sxx are infinite or NaN, since the
  // exponent returned by frexp() is unspecified in those cases (and the
  // final result would be the same in any case).
  dy = Sx * Sxy / Sxx;
  if ((dy === 0 || isinf(dy) !== 0) && !(isinf(Sx) !== 0 || isinf(Sxy) !== 0 || isinf(Sxx) !== 0 || Number.isNaN(Sx) || Number.isNaN(Sxy) || Number.isNaN(Sxx))) {
    let m_Sx: number = 0;
    let m_Sxy: number = 0;
    let m_Sxx: number = 0;
    let m_dy: number = 0;
    const n_Sx = [0];
    const n_Sxy = [0];
    const n_Sxx = [0];
    let n_dy: number = 0;
    m_Sx = frexp(Sx, n_Sx);
    m_Sxy = frexp(Sxy, n_Sxy);
    m_Sxx = frexp(Sxx, n_Sxx);
    m_dy = m_Sx * m_Sxy / m_Sxx;
    n_dy = n_Sx[0] + n_Sxy[0] - n_Sxx[0];
    dy = ldexp(m_dy, n_dy);
  }
  return Float8GetDatum((Sy - dy) / N);
}

//   ====================================
//   MIXED-PRECISION ARITHMETIC OPERATORS
//   ====================================

/**
 *   float48pl    - returns arg1 + arg2
 *   float48mi    - returns arg1 - arg2
 *   float48mul    - returns arg1 * arg2
 *   float48div    - returns arg1 / arg2
 */
export function float48pl(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return Float8GetDatum(float8_pl(arg1, arg2));
}

export function float48mi(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return Float8GetDatum(float8_mi(arg1, arg2));
}

export function float48mul(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return Float8GetDatum(float8_mul(arg1, arg2));
}

export function float48div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return Float8GetDatum(float8_div(arg1, arg2));
}

/**
 *   float84pl    - returns arg1 + arg2
 *   float84mi    - returns arg1 - arg2
 *   float84mul    - returns arg1 * arg2
 *   float84div    - returns arg1 / arg2
 */
export function float84pl(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return Float8GetDatum(float8_pl(arg1, arg2));
}

export function float84mi(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return Float8GetDatum(float8_mi(arg1, arg2));
}

export function float84mul(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return Float8GetDatum(float8_mul(arg1, arg2));
}

export function float84div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return Float8GetDatum(float8_div(arg1, arg2));
}

//   ====================
//   COMPARISON OPERATORS
//   ====================

/** float48{eq,ne,lt,le,gt,ge}    - float4/float8 comparison operations */
export function float48eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_eq(arg1, arg2));
}

export function float48ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_ne(arg1, arg2));
}

export function float48lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_lt(arg1, arg2));
}

export function float48le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_le(arg1, arg2));
}

export function float48gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_gt(arg1, arg2));
}

export function float48ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat4(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat8(fcinfo.args[1].value);
  return BoolGetDatum(float8_ge(arg1, arg2));
}

/** float84{eq,ne,lt,le,gt,ge}    - float8/float4 comparison operations */
export function float84eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float8_eq(arg1, arg2));
}

export function float84ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float8_ne(arg1, arg2));
}

export function float84lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float8_lt(arg1, arg2));
}

export function float84le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float8_le(arg1, arg2));
}

export function float84gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float8_gt(arg1, arg2));
}

export function float84ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetFloat8(fcinfo.args[0].value);
  const arg2: number = DatumGetFloat4(fcinfo.args[1].value);
  return BoolGetDatum(float8_ge(arg1, arg2));
}

/**
 * Implements the float8 version of the width_bucket() function
 * defined by SQL2003. See also width_bucket_numeric().
 *
 * 'bound1' and 'bound2' are the lower and upper bounds of the
 * histogram's range, respectively. 'count' is the number of buckets
 * in the histogram. width_bucket() returns an integer indicating the
 * bucket number that 'operand' belongs to in an equiwidth histogram
 * with the specified characteristics. An operand smaller than the
 * lower bound is assigned to bucket 0. An operand greater than or equal
 * to the upper bound is assigned to an additional bucket (with number
 * count+1). We don't allow the histogram bounds to be NaN or +/- infinity,
 * but we do allow those values for the operand (taking NaN to be larger
 * than any other value, as we do in comparisons).
 */
export function width_bucket_float8(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const operand: number = DatumGetFloat8(fcinfo.args[0].value);
  const bound1: number = DatumGetFloat8(fcinfo.args[1].value);
  const bound2: number = DatumGetFloat8(fcinfo.args[2].value);
  const count: number = DatumGetInt32(fcinfo.args[3].value);
  let result: number = 0;
  if (count <= 0) {
    throw ereport(21, $c, 4364, 'width_bucket_float8')(errcode(386138242), errmsg("count must be greater than zero"));
  }
  if (Number.isNaN(bound1) || Number.isNaN(bound2)) {
    throw ereport(21, $c, 4369, 'width_bucket_float8')(errcode(386138242), errmsg("lower and upper bounds cannot be NaN"));
  }
  if (isinf(bound1) !== 0 || isinf(bound2) !== 0) {
    throw ereport(21, $c, 4374, 'width_bucket_float8')(errcode(386138242), errmsg("lower and upper bounds must be finite"));
  }
  if (bound1 < bound2) {
    if (Number.isNaN(operand) || operand >= bound2) {
      if (($n = count + 1) !== (result = $n | 0)) {
        throw ereport(21, $c, 4383, 'width_bucket_float8')(errcode(50331778), errmsg("integer out of range"));
      }
    } else if (operand < bound1) {
      result = 0;
    } else {
      if (isinf(bound2 - bound1) === 0) {
        // The quotient is surely in [0,1], so this can't overflow
        result = Math.trunc(count * ((operand - bound1) / (bound2 - bound1)));
      } else {
        // We get here if bound2 - bound1 overflows DBL_MAX.  Since
        // both bounds are finite, their difference can't exceed twice
        // DBL_MAX; so we can perform the computation without overflow
        // by dividing all the inputs by 2.  That should be exact too,
        // except in the case where a very small operand underflows to
        // zero, which would have negligible impact on the result
        // given such large bounds.
        result = Math.trunc(count * ((operand / 2 - bound1 / 2) / (bound2 / 2 - bound1 / 2)));
      }
      // The quotient could round to 1.0, which would be a lie
      if (result >= count) {
        result = count - 1;
      }
      // Having done that, we can add 1 without fear of overflow
      result++;
    }
  } else if (bound1 > bound2) {
    if (Number.isNaN(operand) || operand > bound1) {
      result = 0;
    } else if (operand <= bound2) {
      if (($n = count + 1) !== (result = $n | 0)) {
        throw ereport(21, $c, 4423, 'width_bucket_float8')(errcode(50331778), errmsg("integer out of range"));
      }
    } else {
      if (isinf(bound1 - bound2) === 0) {
        result = Math.trunc(count * ((bound1 - operand) / (bound1 - bound2)));
      } else {
        result = Math.trunc(count * ((bound1 / 2 - operand / 2) / (bound1 / 2 - bound2 / 2)));
      }
      if (result >= count) {
        result = count - 1;
      }
      result++;
    }
  } else {
    throw ereport(21, $c, 4440, 'width_bucket_float8')(errcode(386138242), errmsg("lower bound cannot equal upper bound"));
    result = 0; // keep the compiler quiet
  }
  return Int32GetDatum(result);
}
