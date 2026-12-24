// numeric.c
//   An exact numeric data type for the Postgres database system
//
// Original coding 1998, Jan Wieck.  Heavily revised 2003, Tom Lane.
//
// Many of the algorithmic ideas are borrowed from David M. Smith's "FM"
// multiple-precision math library, most recently published as Algorithm
// 786: Multiple-Precision Complex Arithmetic and Functions, ACM
// Transactions on Mathematical Software, Vol. 24, No. 4, December 1998,
// pages 359-367.
//
// Copyright (c) 1998-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/adt/numeric.c
import { AggCheckCallContext } from '../../executor/nodeAgg.ts';
import { addHyperLogLog, estimateHyperLogLog, initHyperLogLog } from '../../lib/hyperloglog.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgend, pq_getmsgint, pq_getmsgint64 } from '../../libpq/pqformat.ts';
import { exprTypmod, relabel_to_typmod } from '../../nodes/nodeFuncs.ts';
import { estimate_expression_value } from '../../optimizer/util/clauses.ts';
import { ArrayGetIntegerTypmods } from './arrayutils.ts';
import { float4in, float8in } from './float.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll, DirectInputFunctionCallSafe, pg_detoast_datum, pg_detoast_datum_copy, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { CurrentMemoryContext, pstrdup } from '../mmgr/mcxt.ts';
import { trace_sort } from '../sort/tuplesort.ts';
import { pg_prng_uint64_range } from '../../../common/pg_prng.ts';
import { PG_INT32_MAX, PG_INT32_MIN, PG_INT64_MAX, PG_UINT64_MAX, VARHDRSZ } from '../../../include/c.ts';
import { hash_any, hash_any_extended, hash_uint32 } from '../../../include/common/hashfn.inline.ts';
import { pg_abs_s32, pg_abs_s64 } from '../../../include/common/int.inline.ts';
import { int128_add_int128, int128_add_int64, int128_add_int64_mul_int64, int128_div_mod_int32, int128_is_zero, int128_sign, int128_sub_int64, int128_sub_int64_mul_int64, int64_to_int128, make_int128 } from '../../../include/common/int128.inline.ts';
import { hyperLogLogState } from '../../../include/lib/hyperloglog.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { initReadOnlyStringInfo } from '../../../include/lib/stringinfo.inline.ts';
import { pq_sendint16, pq_sendint32, pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { is_funcclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { T_Const, T_ErrorSaveContext, T_SupportRequestRows, T_SupportRequestSimplify } from '../../../include/nodes/nodes.ts';
import { list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { DBL_DIG, FLT_DIG, HUGE_VAL, UINT_MAX, _ISdigit, _ISspace, _ISxdigit } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { get_float4_infinity, get_float4_nan, get_float8_infinity, get_float8_nan } from '../../../include/utils/float.inline.ts';
import { NUMERIC_MAX_DISPLAY_SCALE, NUMERIC_MAX_PRECISION, NUMERIC_MAX_RESULT_SCALE, NUMERIC_MAX_SCALE, NUMERIC_MIN_SCALE, NUMERIC_MIN_SIG_DIGITS } from '../../../include/utils/numeric.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { VARATT_SHORT_MAX, VARHDRSZ_SHORT } from '../../../include/varatt.ts';
import { pg_strncasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, alignDown, allocArr, allocator, arrIn, asView, bare, bytesOf, cloneAs, copyNumbers, elemAt, fieldBox, fillAs, isinf, memOf, memcpy, memset, newBytes, numbers, offOf, ptrTo, recast, reserve, reserved, samePtr, scalarBox, setArr, sizeof, struct, subArr, toInt16, toInt8, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetFloat4, DatumGetFloat8, DatumGetInt16, DatumGetInt32, DatumGetInt64, DatumGetPointer, DatumGetUInt32, DatumGetUInt64, Float4GetDatum, Float8GetDatum, Int16GetDatum, Int32GetDatum, Int64GetDatum, SET_VARSIZE, UInt32GetDatum, UInt64GetDatum, VARATT_IS_SHORT, VARDATA, VARDATA_ANY, VARDATA_SHORT, VARSIZE, VARSIZE_ANY_EXHDR, VARSIZE_SHORT } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, abs, fabs, labs, llabs, log, log10, sqrt, strchr, strlen, strtod } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { addToSum, compareNumerics, hashedDigits, integerVar, loadVar, scaleOf, shortDouble, shortInteger, shortParse, shortProduct, shortQuotient, shortRound, shortSum, storeVar, writeNumeric } from '../../../runtime/number.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { INT128 } from '../../../include/common/int128.ts';
import type { pg_prng_state } from '../../../include/common/pg_prng.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Const, FuncExpr } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestRows, SupportRequestSimplify } from '../../../include/nodes/supportnodes.ts';
import type { PgStat_Counter } from '../../../include/pgstat.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

export const NUMERIC_POS = 0;
export const NUMERIC_NEG = 16384;
export const NUMERIC_NAN = 49152;
export const NUMERIC_PINF = 53248;
export const NUMERIC_NINF = 61440;
export const DEC_DIGITS = 4;
export const NUMERIC_HDRSZ = 8;
export const NUMERIC_DSCALE_MASK = 16383;
export const NBASE = 10000;
export const NUMERIC_SHORT_DSCALE_MASK = 8064;
export const NUMERIC_SHORT_DSCALE_SHIFT = 7;
export const NUMERIC_SHORT_SIGN_MASK = 8192;
export const NUMERIC_INF_SIGN_MASK = 8192;
export const NUMERIC_DSCALE_MAX = 16383;
export const NUMERIC_WEIGHT_MAX = 32767;
export const NUMERIC_SIGN_MASK = 49152;
export const NUMERIC_SPECIAL = 49152;
export const NUMERIC_HDRSZ_SHORT = 6;
export const NUMERIC_SHORT = 32768;
export const NUMERIC_SHORT_WEIGHT_SIGN_MASK = 64;
export const NUMERIC_SHORT_WEIGHT_MASK = 63;
export const MUL_GUARD_DIGITS = 2;
export const NBASE_SQR = 100000000;
export const DIV_GUARD_DIGITS = 4;
export const HALF_NBASE = 5000;

export type NumericDigit = number;

export class NumericShort extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Sign + display scale + weight */
  get n_header(): number { return this.$m.getU16(this.$o); }
  set n_header(v: number) { this.$m.setU16(this.$o, v); }
  /** Digits */
  n_data$at(i: number): number { return this.$m.getI16(this.$o + 2 + i * 2); }
  n_data$put(i: number, v: number): number { this.$m.setI16(this.$o + 2 + i * 2, v); return v; }
  get n_data(): Arr<number> { return arrIn(this.$m, this.$o + 2, "i16", -1) as any; }
  set n_data(v: Arr<number>) { setArr(this.n_data, v, -1); }
  static of(p: any): NumericShort { return p === null || p.constructor === NumericShort ? p : p.$m !== undefined ? new NumericShort(p.$m, p.$o) : asView(NumericShort, p); }
  static at(p: Ptr, i: number): NumericShort { return new NumericShort(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): NumericShort { return new NumericShort(p.$m, p.$o + n); }
  static alloc(n: number = 2): NumericShort { const o = reserve(n); return new NumericShort(reserved, o); }
  static palloc(n: number = 2): NumericShort { const o = allocator.take(allocator.current(), n); return new NumericShort(reserved, o); }
  static $size = 2;
}

export class NumericLong extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Sign + display scale */
  get n_sign_dscale(): number { return this.$m.getU16(this.$o); }
  set n_sign_dscale(v: number) { this.$m.setU16(this.$o, v); }
  /** Weight of 1st digit */
  get n_weight(): number { return this.$m.getI16(this.$o + 2); }
  set n_weight(v: number) { this.$m.setI16(this.$o + 2, v); }
  /** Digits */
  n_data$at(i: number): number { return this.$m.getI16(this.$o + 4 + i * 2); }
  n_data$put(i: number, v: number): number { this.$m.setI16(this.$o + 4 + i * 2, v); return v; }
  get n_data(): Arr<number> { return arrIn(this.$m, this.$o + 4, "i16", -1) as any; }
  set n_data(v: Arr<number>) { setArr(this.n_data, v, -1); }
  static of(p: any): NumericLong { return p === null || p.constructor === NumericLong ? p : p.$m !== undefined ? new NumericLong(p.$m, p.$o) : asView(NumericLong, p); }
  static at(p: Ptr, i: number): NumericLong { return new NumericLong(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): NumericLong { return new NumericLong(p.$m, p.$o + n); }
  static alloc(n: number = 4): NumericLong { const o = reserve(n); return new NumericLong(reserved, o); }
  static palloc(n: number = 4): NumericLong { const o = allocator.take(allocator.current(), n); return new NumericLong(reserved, o); }
  static $size = 4;
}

export class NumericChoice extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Header word */
  get n_header(): number { return this.$m.getU16(this.$o); }
  set n_header(v: number) { this.$m.setU16(this.$o, v); }
  /** Long form (4-byte header) */
  get n_long(): NumericLong { return new NumericLong(this.$m, this.$o); }
  set n_long(v: NumericLong) { this.n_long.$set(v); }
  /** Short form (2-byte header) */
  get n_short(): NumericShort { return new NumericShort(this.$m, this.$o); }
  set n_short(v: NumericShort) { this.n_short.$set(v); }
  static of(p: any): NumericChoice { return p === null || p.constructor === NumericChoice ? p : p.$m !== undefined ? new NumericChoice(p.$m, p.$o) : asView(NumericChoice, p); }
  static at(p: Ptr, i: number): NumericChoice { return new NumericChoice(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): NumericChoice { return new NumericChoice(p.$m, p.$o + n); }
  static alloc(n: number = 4): NumericChoice { const o = reserve(n); return new NumericChoice(reserved, o); }
  static palloc(n: number = 4): NumericChoice { const o = allocator.take(allocator.current(), n); return new NumericChoice(reserved, o); }
  static $size = 4;
}

export class NumericData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** choice of format */
  get choice(): NumericChoice { return new NumericChoice(this.$m, this.$o + 4); }
  set choice(v: NumericChoice) { this.choice.$set(v); }
  static of(p: any): NumericData { return p === null || p.constructor === NumericData ? p : p.$m !== undefined ? new NumericData(p.$m, p.$o) : asView(NumericData, p); }
  static at(p: Ptr, i: number): NumericData { return new NumericData(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): NumericData { return new NumericData(p.$m, p.$o + n); }
  static alloc(n: number = 8): NumericData { const o = reserve(n); return new NumericData(reserved, o); }
  static palloc(n: number = 8): NumericData { const o = allocator.take(allocator.current(), n); return new NumericData(reserved, o); }
  static $size = 8;
}

/**
 * NumericVar is the format we use for arithmetic.  The digit-array part
 * is the same as the NumericData storage format, but the header is more
 * complex.
 *
 * The value represented by a NumericVar is determined by the sign, weight,
 * ndigits, and digits[] array.  If it is a "special" value (NaN or Inf)
 * then only the sign field matters; ndigits should be zero, and the weight
 * and dscale fields are ignored.
 *
 * Note: the first digit of a NumericVar's value is assumed to be multiplied
 * by NBASE ** weight.  Another way to say it is that there are weight+1
 * digits before the decimal point.  It is possible to have weight < 0.
 *
 * buf points at the physical start of the palloc'd digit buffer for the
 * NumericVar.  digits points at the first digit in actual use (the one
 * with the specified weight).  We normally leave an unused digit or two
 * (preset to zeroes) between buf and digits, so that there is room to store
 * a carry out of the top digit without reallocating space.  We just need to
 * decrement digits (and increment weight) to make room for the carry digit.
 * (There is no such extra space in a numeric value stored in the database,
 * only in a NumericVar in memory.)
 *
 * If buf is NULL then the digit buffer isn't actually palloc'd and should
 * not be freed --- see the constants below for an example.
 *
 * dscale, or display scale, is the nominal precision expressed as number
 * of digits after the decimal point (it must always be >= 0 at present).
 * dscale may be more than the number of physically stored fractional digits,
 * implying that we have suppressed storage of significant trailing zeroes.
 * It should never be less than the number of stored digits, since that would
 * imply hiding digits that are present.  NOTE that dscale is always expressed
 * in *decimal* digits, and so it may correspond to a fractional number of
 * base-NBASE digits --- divide by DEC_DIGITS to convert to NBASE digits.
 *
 * rscale, or result scale, is the target precision for a computation.
 * Like dscale it is expressed as number of *decimal* digits after the decimal
 * point, and is always >= 0 at present.
 * Note that rscale is not stored in variables --- it's figured on-the-fly
 * from the dscales of the inputs.
 *
 * While we consistently use "weight" to refer to the base-NBASE weight of
 * a numeric value, it is convenient in some scale-related calculations to
 * make use of the base-10 weight (ie, the approximate log10 of the value).
 * To avoid confusion, such a decimal-units weight is called a "dweight".
 *
 * NB: All the variable-level functions are written in a style that makes it
 * possible to give one and the same variable as argument and destination.
 * This is feasible because the digit buffer is separate from the variable.
 */
export class NumericVar extends Struct {
  /** # of digits in digits[] - can be 0! */
  ndigits: number = 0;
  /** weight of first digit */
  weight: number = 0;
  /** NUMERIC_POS, _NEG, _NAN, _PINF, or _NINF */
  sign: number = 0;
  /** display scale */
  dscale: number = 0;
  /** start of palloc'd space for digits[] */
  buf: Arr<number> = null;
  /** base-NBASE digits */
  digits$: Arr<number> = null;
  digits: number = 0;
  $copy(s: any): void { this.ndigits = s.ndigits; this.weight = s.weight; this.sign = s.sign; this.dscale = s.dscale; this.buf = s.buf; this.digits$ = s.digits$; this.digits = s.digits; }
  $clear(): void { this.ndigits = 0; this.weight = 0; this.sign = 0; this.dscale = 0; this.buf = null; this.digits$ = null; this.digits = 0; }
  static at(p: NumericVar, i: number): NumericVar { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["ndigits", 0, "i32", 0], ["weight", 4, "i32", 0], ["sign", 8, "i32", 0], ["dscale", 12, "i32", 0], ["buf", 16, "ptr", 0], ["digits$", 24, "ptr", 0], ["digits", 24, "i32", 0]];
}

/** Data for generate_series */
export class generate_series_numeric_fctx extends bare(NumericVar) {
  stop: NumericVar = new NumericVar();
  step: NumericVar = new NumericVar();
  constructor() { super(); this.ndigits = 0; this.weight = 0; this.sign = 0; this.dscale = 0; this.buf = null; this.digits$ = null; this.digits = 0; }
  $copy(s: any): void { super.$copy(s); this.stop.$set(s.stop); this.step.$set(s.step); }
  $clear(): void { super.$clear(); this.stop.$zero(); this.step.$zero(); }
  static at(p: generate_series_numeric_fctx, i: number): generate_series_numeric_fctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["stop", 32, "obj", 0, () => NumericVar], ["step", 64, "obj", 0, () => NumericVar]];
}

/** Sort support. */
export class NumericSortSupport extends Struct {
  /** buffer for short varlenas */
  buf: any = null;
  /** number of non-null values seen */
  input_count: bigint = 0n;
  /** true if estimating cardinality */
  estimating: boolean = false;
  /** cardinality estimator */
  abbr_card: hyperLogLogState = new hyperLogLogState();
  $copy(s: any): void { this.buf = s.buf; this.input_count = s.input_count; this.estimating = s.estimating; this.abbr_card.$set(s.abbr_card); }
  $clear(): void { this.buf = null; this.input_count = 0n; this.estimating = false; this.abbr_card.$zero(); }
  static at(p: NumericSortSupport, i: number): NumericSortSupport { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["buf", 0, "ptr", 0], ["input_count", 8, "i64", 0], ["estimating", 16, "bool", 0], ["abbr_card", 24, "obj", 0, () => hyperLogLogState]];
}

/**
 * Fast sum accumulator.
 *
 * NumericSumAccum is used to implement SUM(), and other standard aggregates
 * that track the sum of input values.  It uses 32-bit integers to store the
 * digits, instead of the normal 16-bit integers (with NBASE=10000).  This
 * way, we can safely accumulate up to NBASE - 1 values without propagating
 * carry, before risking overflow of any of the digits.  'num_uncarried'
 * tracks how many values have been accumulated without propagating carry.
 *
 * Positive and negative values are accumulated separately, in 'pos_digits'
 * and 'neg_digits'.  This is simpler and faster than deciding whether to add
 * or subtract from the current value, for each new value (see sub_var() for
 * the logic we avoid by doing this).  Both buffers are of same size, and
 * have the same weight and scale.  In accum_sum_final(), the positive and
 * negative sums are added together to produce the final result.
 *
 * When a new value has a larger ndigits or weight than the accumulator
 * currently does, the accumulator is enlarged to accommodate the new value.
 * We normally have one zero digit reserved for carry propagation, and that
 * is indicated by the 'have_carry_space' flag.  When accum_sum_carry() uses
 * up the reserved digit, it clears the 'have_carry_space' flag.  The next
 * call to accum_sum_add() will enlarge the buffer, to make room for the
 * extra digit, and set the flag again.
 *
 * To initialize a new accumulator, simply reset all fields to zeros.
 *
 * The accumulator does not handle NaNs.
 */
export class NumericSumAccum extends Struct {
  ndigits: number = 0;
  weight: number = 0;
  dscale: number = 0;
  num_uncarried: number = 0;
  have_carry_space: boolean = false;
  pos_digits: Arr<number> = null;
  neg_digits: Arr<number> = null;
  $copy(s: any): void { this.ndigits = s.ndigits; this.weight = s.weight; this.dscale = s.dscale; this.num_uncarried = s.num_uncarried; this.have_carry_space = s.have_carry_space; this.pos_digits = s.pos_digits; this.neg_digits = s.neg_digits; }
  $clear(): void { this.ndigits = 0; this.weight = 0; this.dscale = 0; this.num_uncarried = 0; this.have_carry_space = false; this.pos_digits = null; this.neg_digits = null; }
  static at(p: NumericSumAccum, i: number): NumericSumAccum { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["ndigits", 0, "i32", 0], ["weight", 4, "i32", 0], ["dscale", 8, "i32", 0], ["num_uncarried", 12, "i32", 0], ["have_carry_space", 16, "bool", 0], ["pos_digits", 24, "ptr", 0], ["neg_digits", 32, "ptr", 0]];
}

export class NumericAggState extends Struct {
  /** if true, calculate sumX2 */
  calcSumX2: boolean = false;
  /** context we're calculating in */
  agg_context: MemoryContextData = null;
  /** count of processed numbers */
  N: PgStat_Counter = 0;
  /** sum of processed numbers */
  sumX: NumericSumAccum = new NumericSumAccum();
  /** sum of squares of processed numbers */
  sumX2: NumericSumAccum = new NumericSumAccum();
  /** maximum scale seen so far */
  maxScale: number = 0;
  /** number of values seen with maximum scale */
  maxScaleCount: PgStat_Counter = 0;
  /** count of NaN values */
  NaNcount: PgStat_Counter = 0;
  /** count of +Inf values */
  pInfcount: PgStat_Counter = 0;
  /** count of -Inf values */
  nInfcount: PgStat_Counter = 0;
  $copy(s: any): void { this.calcSumX2 = s.calcSumX2; this.agg_context = s.agg_context; this.N = s.N; this.sumX.$set(s.sumX); this.sumX2.$set(s.sumX2); this.maxScale = s.maxScale; this.maxScaleCount = s.maxScaleCount; this.NaNcount = s.NaNcount; this.pInfcount = s.pInfcount; this.nInfcount = s.nInfcount; }
  $clear(): void { this.calcSumX2 = false; this.agg_context = null; this.N = 0; this.sumX.$zero(); this.sumX2.$zero(); this.maxScale = 0; this.maxScaleCount = 0; this.NaNcount = 0; this.pInfcount = 0; this.nInfcount = 0; }
  static at(p: NumericAggState, i: number): NumericAggState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["calcSumX2", 0, "bool", 0], ["agg_context", 8, "ptr", 0], ["N", 16, "n64", 0], ["sumX", 24, "obj", 0, () => NumericSumAccum], ["sumX2", 64, "obj", 0, () => NumericSumAccum], ["maxScale", 104, "i32", 0], ["maxScaleCount", 112, "n64", 0], ["NaNcount", 120, "n64", 0], ["pInfcount", 128, "n64", 0], ["nInfcount", 136, "n64", 0]];
}

export class Int128AggState extends Struct {
  /** if true, calculate sumX2 */
  calcSumX2: boolean = false;
  /** count of processed numbers */
  N: PgStat_Counter = 0;
  /** sum of processed numbers */
  sumX$v: INT128 = 0n;
  sumX$p: Arr<INT128> = null;
  get sumX(): INT128 { const p = this.sumX$p; return p === null ? this.sumX$v : p[0]; }
  set sumX(v: INT128) { const p = this.sumX$p; if (p === null) this.sumX$v = v; else p[0] = v; }
  get sumX$(): Arr<INT128> { return (this.sumX$p ??= fieldBox(this.sumX$v, "i128")); }
  /** sum of squares of processed numbers */
  sumX2$v: INT128 = 0n;
  sumX2$p: Arr<INT128> = null;
  get sumX2(): INT128 { const p = this.sumX2$p; return p === null ? this.sumX2$v : p[0]; }
  set sumX2(v: INT128) { const p = this.sumX2$p; if (p === null) this.sumX2$v = v; else p[0] = v; }
  get sumX2$(): Arr<INT128> { return (this.sumX2$p ??= fieldBox(this.sumX2$v, "i128")); }
  $copy(s: any): void { this.calcSumX2 = s.calcSumX2; this.N = s.N; this.sumX = s.sumX; this.sumX2 = s.sumX2; }
  $clear(): void { this.calcSumX2 = false; this.N = 0; this.sumX = 0n; this.sumX2 = 0n; }
  static at(p: Int128AggState, i: number): Int128AggState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["calcSumX2", 0, "bool", 0], ["N", 8, "n64", 0], ["sumX", 16, "i128", 0], ["sumX2", 32, "i128", 0]];
}

export class Int8TransTypeData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get count(): bigint { return this.$m.getI64(this.$o); }
  set count(v: bigint) { this.$m.setI64(this.$o, v); }
  get sum(): bigint { return this.$m.getI64(this.$o + 8); }
  set sum(v: bigint) { this.$m.setI64(this.$o + 8, v); }
  static of(p: any): Int8TransTypeData { return p === null || p.constructor === Int8TransTypeData ? p : p.$m !== undefined ? new Int8TransTypeData(p.$m, p.$o) : asView(Int8TransTypeData, p); }
  static at(p: Ptr, i: number): Int8TransTypeData { return new Int8TransTypeData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): Int8TransTypeData { return new Int8TransTypeData(p.$m, p.$o + n); }
  static alloc(n: number = 16): Int8TransTypeData { const o = reserve(n); return new Int8TransTypeData(reserved, o); }
  static palloc(n: number = 16): Int8TransTypeData { const o = allocator.take(allocator.current(), n); return new Int8TransTypeData(reserved, o); }
  static $size = 16;
}

/** For error reports. */
const $c = 'numeric.c';

// Uncomment the following to enable compilation of dump_numeric()
// and dump_var() and to get a dump of any result produced by make_result().
// #define NUMERIC_DEBUG
// Local data types
//
// Numeric values are represented in a base-NBASE floating point format.
// Each "digit" ranges from 0 to NBASE-1.  The type NumericDigit is signed
// and wide enough to store a digit.  We assume that NBASE*NBASE can fit in
// an int.  Although the purely calculational routines could handle any even
// NBASE that's less than sqrt(INT_MAX), in practice we are only interested
// in NBASE a power of ten, so that I/O conversions and decimal rounding
// are easy.  Also, it's actually more efficient if NBASE is rather less than
// sqrt(INT_MAX), so that there is "headroom" for mul_var and div_var to
// postpone processing carries.
//
// Values of NBASE other than 10000 are considered of historical interest only
// and are no longer supported in any sense; no mechanism exists for the client
// to discover the base, so every client supporting binary mode expects the
// base-10000 format.  If you plan to change this, also note the numeric
// abbreviation code, which assumes NBASE=10000.
// decimal digits per NBASE digit
// these are measured in NBASE digits
// The Numeric type as stored on disk.
//
// If the high bits of the first word of a NumericChoice (n_header, or
// n_short.n_header, or n_long.n_sign_dscale) are NUMERIC_SHORT, then the
// numeric follows the NumericShort format; if they are NUMERIC_POS or
// NUMERIC_NEG, it follows the NumericLong format. If they are NUMERIC_SPECIAL,
// the value is a NaN or Infinity.  We currently always store SPECIAL values
// using just two bytes (i.e. only n_header), but previous releases used only
// the NumericLong format, so we might find 4-byte NaNs (though not infinities)
// on disk if a database has been migrated using pg_upgrade.  In either case,
// the low-order bits of a special value's header are reserved and currently
// should always be set to zero.
//
// In the NumericShort format, the remaining 14 bits of the header word
// (n_short.n_header) are allocated as follows: 1 for sign (positive or
// negative), 6 for dynamic scale, and 7 for weight.  In practice, most
// commonly-encountered values can be represented this way.
//
// In the NumericLong format, the remaining 14 bits of the header word
// (n_long.n_sign_dscale) represent the display scale; and the weight is
// stored separately in n_weight.
//
// NOTE: by convention, values in the packed form have been stripped of
// all leading and trailing zero digits (where a "digit" is of base NBASE).
// In particular, if the value is zero, there will be no digits at all!
// The weight is arbitrary in that case, but we normally set it to zero.
// Sign + display scale + weight
// Digits
// Sign + display scale
// Weight of 1st digit
// Digits
// Header word
// Long form (4-byte header)
// Short form (2-byte header)
// varlena header (do not touch directly!)
// choice of format
// Interpretation of high bits.
// If the flag bits are NUMERIC_SHORT or NUMERIC_SPECIAL, we want the short
// header; otherwise, we want the long one.  Instead of testing against each
// value, we can just look at the high bit, for a slight efficiency gain.
// Definitions for special values (NaN, positive infinity, negative infinity).
//
// The two bits after the NUMERIC_SPECIAL bits are 00 for NaN, 01 for positive
// infinity, 11 for negative infinity.  (This makes the sign bit match where
// it is in a short-format value, though we make no use of that at present.)
// We could mask off the remaining bits before testing the active bits, but
// currently those bits must be zeroes, so masking would just add cycles.
// high bits plus NaN/Inf flag bits
// Short format definitions.
// Extract sign, display scale, weight.  These macros extract field values
// suitable for the NumericVar format from the Numeric (on-disk) format.
//
// Note that we don't trouble to ensure that dscale and weight read as zero
// for an infinity; however, that doesn't matter since we never convert
// "special" numerics to NumericVar form.  Only the constants defined below
// (const_nan, etc) ever represent a non-finite value as a NumericVar.
// Maximum weight of a stored Numeric value (based on the use of int16 for the
// weight in NumericLong).  Note that intermediate values held in NumericVar
// and NumericSumAccum variables may have much larger weights.
// NumericVar is the format we use for arithmetic.  The digit-array part
// is the same as the NumericData storage format, but the header is more
// complex.
//
// The value represented by a NumericVar is determined by the sign, weight,
// ndigits, and digits[] array.  If it is a "special" value (NaN or Inf)
// then only the sign field matters; ndigits should be zero, and the weight
// and dscale fields are ignored.
//
// Note: the first digit of a NumericVar's value is assumed to be multiplied
// by NBASE ** weight.  Another way to say it is that there are weight+1
// digits before the decimal point.  It is possible to have weight < 0.
//
// buf points at the physical start of the palloc'd digit buffer for the
// NumericVar.  digits points at the first digit in actual use (the one
// with the specified weight).  We normally leave an unused digit or two
// (preset to zeroes) between buf and digits, so that there is room to store
// a carry out of the top digit without reallocating space.  We just need to
// decrement digits (and increment weight) to make room for the carry digit.
// (There is no such extra space in a numeric value stored in the database,
// only in a NumericVar in memory.)
//
// If buf is NULL then the digit buffer isn't actually palloc'd and should
// not be freed --- see the constants below for an example.
//
// dscale, or display scale, is the nominal precision expressed as number
// of digits after the decimal point (it must always be >= 0 at present).
// dscale may be more than the number of physically stored fractional digits,
// implying that we have suppressed storage of significant trailing zeroes.
// It should never be less than the number of stored digits, since that would
// imply hiding digits that are present.  NOTE that dscale is always expressed
// in *decimal* digits, and so it may correspond to a fractional number of
// base-NBASE digits --- divide by DEC_DIGITS to convert to NBASE digits.
//
// rscale, or result scale, is the target precision for a computation.
// Like dscale it is expressed as number of *decimal* digits after the decimal
// point, and is always >= 0 at present.
// Note that rscale is not stored in variables --- it's figured on-the-fly
// from the dscales of the inputs.
//
// While we consistently use "weight" to refer to the base-NBASE weight of
// a numeric value, it is convenient in some scale-related calculations to
// make use of the base-10 weight (ie, the approximate log10 of the value).
// To avoid confusion, such a decimal-units weight is called a "dweight".
//
// NB: All the variable-level functions are written in a style that makes it
// possible to give one and the same variable as argument and destination.
// This is feasible because the digit buffer is separate from the variable.
// # of digits in digits[] - can be 0!
// weight of first digit
// NUMERIC_POS, _NEG, _NAN, _PINF, or _NINF
// display scale
// start of palloc'd space for digits[]
// base-NBASE digits
// Data for generate_series
// Sort support.
// buffer for short varlenas
// number of non-null values seen
// true if estimating cardinality
// cardinality estimator
// Fast sum accumulator.
//
// NumericSumAccum is used to implement SUM(), and other standard aggregates
// that track the sum of input values.  It uses 32-bit integers to store the
// digits, instead of the normal 16-bit integers (with NBASE=10000).  This
// way, we can safely accumulate up to NBASE - 1 values without propagating
// carry, before risking overflow of any of the digits.  'num_uncarried'
// tracks how many values have been accumulated without propagating carry.
//
// Positive and negative values are accumulated separately, in 'pos_digits'
// and 'neg_digits'.  This is simpler and faster than deciding whether to add
// or subtract from the current value, for each new value (see sub_var() for
// the logic we avoid by doing this).  Both buffers are of same size, and
// have the same weight and scale.  In accum_sum_final(), the positive and
// negative sums are added together to produce the final result.
//
// When a new value has a larger ndigits or weight than the accumulator
// currently does, the accumulator is enlarged to accommodate the new value.
// We normally have one zero digit reserved for carry propagation, and that
// is indicated by the 'have_carry_space' flag.  When accum_sum_carry() uses
// up the reserved digit, it clears the 'have_carry_space' flag.  The next
// call to accum_sum_add() will enlarge the buffer, to make room for the
// extra digit, and set the flag again.
//
// To initialize a new accumulator, simply reset all fields to zeros.
//
// The accumulator does not handle NaNs.
// We define our own macros for packing and unpacking abbreviated-key
// representations, just to have a notational indication that that's
// what we're doing.  Now that sizeof(Datum) is always 8, we can rely
// on fitting an int64 into Datum.
//
// The range of abbreviations for finite values is from +PG_INT64_MAX
// to -PG_INT64_MAX.  NaN has the abbreviation PG_INT64_MIN, and we
// define the sort ordering to make that work out properly (see further
// comments below).  PINF and NINF share the abbreviations of the largest
// and smallest finite abbreviation classes.
// Some preinitialized constants
export const const_zero_data: Arr<number> = new Int16Array([0]);
export const const_zero: NumericVar = struct(NumericVar, { ndigits: 0, weight: 0, sign: NUMERIC_POS, dscale: 0, buf: null, digits$: const_zero_data });
export const const_one_data: Arr<number> = new Int16Array([1]);
export const const_one: NumericVar = struct(NumericVar, { ndigits: 1, weight: 0, sign: NUMERIC_POS, dscale: 0, buf: null, digits$: const_one_data });
export const const_minus_one: NumericVar = struct(NumericVar, { ndigits: 1, weight: 0, sign: NUMERIC_NEG, dscale: 0, buf: null, digits$: const_one_data });
export const const_two_data: Arr<number> = new Int16Array([2]);
export const const_two: NumericVar = struct(NumericVar, { ndigits: 1, weight: 0, sign: NUMERIC_POS, dscale: 0, buf: null, digits$: const_two_data });
export const const_zero_point_nine_data: Arr<number> = new Int16Array([9000]);
export const const_zero_point_nine: NumericVar = struct(NumericVar, { ndigits: 1, weight: -1, sign: NUMERIC_POS, dscale: 1, buf: null, digits$: const_zero_point_nine_data });
export const const_one_point_one_data: Arr<number> = new Int16Array([1, 1000]);
export const const_one_point_one: NumericVar = struct(NumericVar, { ndigits: 2, weight: 0, sign: NUMERIC_POS, dscale: 1, buf: null, digits$: const_one_point_one_data });
export const const_nan: NumericVar = struct(NumericVar, { ndigits: 0, weight: 0, sign: NUMERIC_NAN, dscale: 0, buf: null, digits$: null });
export const const_pinf: NumericVar = struct(NumericVar, { ndigits: 0, weight: 0, sign: NUMERIC_PINF, dscale: 0, buf: null, digits$: null });
export const const_ninf: NumericVar = struct(NumericVar, { ndigits: 0, weight: 0, sign: NUMERIC_NINF, dscale: 0, buf: null, digits$: null });
export const round_powers: Arr<number> = new Int32Array([0, 1000, 100, 10]);

// Local functions

// Input-, output- and rounding-functions

/**
 * numeric_in() -
 *
 * Input function for numeric data type
 */
export function numeric_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const quick = shortParse(DatumGetCString(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[2].value));
  if (quick !== null) {
    return quick;
  }
  let str: Ptr = null;
  let typmod: number = 0;
  let escontext: Node = null;
  let res: NumericData = null;
  let cp = [null] as Arr<Ptr>;
  let numstart: Ptr = null;
  let sign: number = 0;
  invalid_syntax: {
    str = DatumGetCString(fcinfo.args[0].value);
    typmod = DatumGetInt32(fcinfo.args[2].value);
    escontext = fcinfo.context;
    // Skip leading spaces
    cp[0] = str;
    while (cp[0].$i8(0)) {
      if ((__ctype_b_loc()[0][cp[0].$i8(0) & 0xff] & _ISspace) === 0) {
        break;
      }
      cp[0] = cp[0].$add(1);
    }
    // Process the number's sign. This duplicates logic in set_var_from_str(),
    // but it's worth doing here, since it simplifies the handling of
    // infinities and non-decimal integers.
    numstart = cp[0];
    sign = NUMERIC_POS;
    if (cp[0].$i8(0) === 43 /* '+' */) {
      cp[0] = cp[0].$add(1);
    } else if (cp[0].$i8(0) === 45 /* '-' */) {
      sign = NUMERIC_NEG;
      cp[0] = cp[0].$add(1);
    }
    // Check for NaN and infinities.  We recognize the same strings allowed by
    // float8in().
    //
    // Since all other legal inputs have a digit or a decimal point after the
    // sign, we need only check for NaN/infinity if that's not the case.
    if ((__ctype_b_loc()[0][cp[0].$i8(0) & 0xff] & _ISdigit) === 0 && cp[0].$i8(0) !== 46 /* '.' */) {
      // The number must be NaN or infinity; anything else can only be a
      // syntax error. Note that NaN mustn't have a sign.
      if (pg_strncasecmp(numstart, $("NaN"), 3) === 0) {
        res = make_result(const_nan);
        cp[0] = numstart.$add(3);
      } else if (pg_strncasecmp(cp[0], $("Infinity"), 8) === 0) {
        res = make_result(sign === NUMERIC_POS ? const_pinf : const_ninf);
        cp[0] = cp[0].$add(8);
      } else if (pg_strncasecmp(cp[0], $("inf"), 3) === 0) {
        res = make_result(sign === NUMERIC_POS ? const_pinf : const_ninf);
        cp[0] = cp[0].$add(3);
      } else {
        break invalid_syntax;
      }
      // Check for trailing junk; there should be nothing left but spaces.
      //
      // We intentionally do this check before applying the typmod because
      // we would like to throw any trailing-junk syntax error before any
      // semantic error resulting from apply_typmod_special().
      while (cp[0].$i8(0)) {
        if ((__ctype_b_loc()[0][cp[0].$i8(0) & 0xff] & _ISspace) === 0) {
          break invalid_syntax;
        }
        cp[0] = cp[0].$add(1);
      }
      if (!apply_typmod_special(res, typmod, escontext)) {
        fcinfo.isnull = true;
        return 0;
      }
    } else {
      // We have a normal numeric value, which may be a non-decimal integer
      // or a regular decimal number.
      let base: number = 0;
      const value = new NumericVar();
      // Determine the number's base by looking for a non-decimal prefix
      // indicator ("0x", "0o", or "0b").
      if (cp[0].$i8(0) === 48 /* '0' */) {
        switch (cp[0].$i8(1)) {
          case 120 /* 'x' */:
          case 88 /* 'X' */:
            base = 16;
            break;
          case 111 /* 'o' */:
          case 79 /* 'O' */:
            base = 8;
            break;
          case 98 /* 'b' */:
          case 66 /* 'B' */:
            base = 2;
            break;
          default:
            base = 10;
        }
      } else {
        base = 10;
      }
      // Parse the rest of the number and apply the sign
      if (base === 10) {
        if (!set_var_from_str(str, cp[0], value, cp, escontext)) {
          fcinfo.isnull = true;
          return 0;
        }
        value.sign = sign;
      } else {
        if (!set_var_from_non_decimal_integer_str(str, cp[0].$add(2), sign, base, value, cp, escontext)) {
          fcinfo.isnull = true;
          return 0;
        }
      }
      // Should be nothing left but spaces. As above, throw any typmod error
      // after finishing syntax check.
      while (cp[0].$i8(0)) {
        if ((__ctype_b_loc()[0][cp[0].$i8(0) & 0xff] & _ISspace) === 0) {
          break invalid_syntax;
        }
        cp[0] = cp[0].$add(1);
      }
      if (!apply_typmod(value, typmod, escontext)) {
        fcinfo.isnull = true;
        return 0;
      }
      res = make_result_safe(value, escontext);
      free_var(value);
    }
    return NumericGetDatum(res);
  }
  errsave(escontext, $c, 786, 'numeric_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "numeric", str));
  return 0;
}

/**
 * numeric_out() -
 *
 * Output function for numeric data type
 */
export function numeric_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let str: Ptr = null;
  // Handle NaN and infinities
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xd000) {
      return CStringGetDatum(pstrdup($("Infinity")));
    } else if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xf000) {
      return CStringGetDatum(pstrdup($("-Infinity")));
    } else {
      return CStringGetDatum(pstrdup($("NaN")));
    }
  }
  const x = new NumericVar();
  // Get the number in the variable format.
  init_var_from_num(num, x);
  str = get_str_from_var(x);
  return CStringGetDatum(str);
}

/**
 * numeric_is_nan() -
 *
 * Is Numeric value a NaN?
 */
export function numeric_is_nan(num: NumericData): boolean {
  return num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xc000;
}

/**
 * numeric_is_inf() -
 *
 * Is Numeric value an infinity?
 */
export function numeric_is_inf(num: NumericData): boolean {
  return (num.$m.getU16(num.$o + 4 /* choice.n_header */) & -8193) === 0xd000;
}

/**
 * numeric_is_integral() -
 *
 * Is Numeric value integral?
 */
export function numeric_is_integral(num: NumericData): boolean {
  // Reject NaN, but infinities are considered integral
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xc000) {
      return false;
    }
    return true;
  }
  const arg = new NumericVar();
  // Integral if there are no digits to the right of the decimal point
  init_var_from_num(num, arg);
  return arg.ndigits === 0 || arg.ndigits <= arg.weight + 1;
}

/**
 * make_numeric_typmod() -
 *
 * Pack numeric precision and scale values into a typmod.  The upper 16 bits
 * are used for the precision (though actually not all these bits are needed,
 * since the maximum allowed precision is 1000).  The lower 16 bits are for
 * the scale, but since the scale is constrained to the range [-1000, 1000],
 * we use just the lower 11 of those 16 bits, and leave the remaining 5 bits
 * unset, for possible future use.
 *
 * For purely historical reasons VARHDRSZ is then added to the result, thus
 * the unused space in the upper 16 bits is not all as freely available as it
 * might seem.  (We can't let the result overflow to a negative int32, as
 * other parts of the system would interpret that as not-a-valid-typmod.)
 */
export function make_numeric_typmod(precision: number, scale: number): number {
  return (precision << 16 | scale & 0x7ff) + VARHDRSZ;
}

/** Because of the offset, valid numeric typmods are at least VARHDRSZ */
export function is_valid_numeric_typmod(typmod: number): boolean {
  return typmod >= VARHDRSZ;
}

/**
 * numeric_typmod_precision() -
 *
 * Extract the precision from a numeric typmod --- see make_numeric_typmod().
 */
export function numeric_typmod_precision(typmod: number): number {
  return typmod - VARHDRSZ >> 16 & 0xffff;
}

/**
 * numeric_typmod_scale() -
 *
 * Extract the scale from a numeric typmod --- see make_numeric_typmod().
 *
 * Note that the scale may be negative, so we must do sign extension when
 * unpacking it.  We do this using the bit hack (x^1024)-1024, which sign
 * extends an 11-bit two's complement number x.
 */
export function numeric_typmod_scale(typmod: number): number {
  return (typmod - VARHDRSZ & 0x7ff ^ 1024) - 1024;
}

/**
 * numeric_maximum_size() -
 *
 * Maximum size of a numeric with given typmod, or -1 if unlimited/unknown.
 */
export function numeric_maximum_size(typmod: number): number {
  let precision: number = 0;
  let numeric_digits: number = 0;
  if (!is_valid_numeric_typmod(typmod)) {
    return -1;
  }
  // precision (ie, max # of digits) is in upper bits of typmod
  precision = numeric_typmod_precision(typmod);
  // This formula computes the maximum number of NumericDigits we could need
  // in order to store the specified number of decimal digits. Because the
  // weight is stored as a number of NumericDigits rather than a number of
  // decimal digits, it's possible that the first NumericDigit will contain
  // only a single decimal digit.  Thus, the first two decimal digits can
  // require two NumericDigits to store, but it isn't until we reach
  // DEC_DIGITS + 2 decimal digits that we potentially need a third
  // NumericDigit.
  numeric_digits = Math.trunc((precision + 6) / DEC_DIGITS);
  // In most cases, the size of a numeric will be smaller than the value
  // computed below, because the varlena header will typically get toasted
  // down to a single byte before being stored on disk, and it may also be
  // possible to use a short numeric header.  But our job here is to compute
  // the worst case.
  return NUMERIC_HDRSZ + numeric_digits * 2 | 0;
}

/**
 * numeric_out_sci() -
 *
 * Output function for numeric data type in scientific notation.
 */
export function numeric_out_sci(num: NumericData, scale: number): Ptr {
  let str: Ptr = null;
  // Handle NaN and infinities
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xd000) {
      return pstrdup($("Infinity"));
    } else if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xf000) {
      return pstrdup($("-Infinity"));
    } else {
      return pstrdup($("NaN"));
    }
  }
  const x = new NumericVar();
  init_var_from_num(num, x);
  str = get_str_from_var_sci(x, scale);
  return str;
}

/**
 * numeric_normalize() -
 *
 * Output function for numeric data type, suppressing insignificant trailing
 * zeroes and then any trailing decimal point.  The intent of this is to
 * produce strings that are equal if and only if the input numeric values
 * compare equal.
 */
export function numeric_normalize(num: NumericData): Ptr {
  let str: Ptr = null;
  let last: number = 0;
  // Handle NaN and infinities
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xd000) {
      return pstrdup($("Infinity"));
    } else if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xf000) {
      return pstrdup($("-Infinity"));
    } else {
      return pstrdup($("NaN"));
    }
  }
  const x = new NumericVar();
  init_var_from_num(num, x);
  str = get_str_from_var(x);
  // If there's no decimal point, there's certainly nothing to remove.
  if (strchr(str, 46 /* '.' */) !== null) {
    // Back up over trailing fractional zeroes.  Since there is a decimal
    // point, this loop will terminate safely.
    last = strlen(str) - 1 | 0;
    while (str.$m.i8[str.$o + last] === 48 /* '0' */) {
      last--;
    }
    // We want to get rid of the decimal point too, if it's now last.
    if (str.$m.i8[str.$o + last] === 46 /* '.' */) {
      last--;
    }
    // Delete whatever we backed up over.
    str.$m.i8[str.$o + (last + 1)] = 0 /* \x0 */;
  }
  return str;
}

/**
 *   numeric_recv      - converts external binary format to numeric
 *
 * External format is a sequence of int16's:
 * ndigits, weight, sign, dscale, NumericDigits.
 */
export function numeric_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  let res: NumericData = null;
  let len: number = 0;
  let i: number = 0;
  const value = new NumericVar();
  len = pq_getmsgint(buf, 2) & 0xffff;
  alloc_var(value, len);
  value.weight = toInt16(pq_getmsgint(buf, 2));
  // we allow any int16 for weight --- OK?
  value.sign = pq_getmsgint(buf, 2) & 0xffff;
  if (!(value.sign === NUMERIC_POS || value.sign === NUMERIC_NEG || value.sign === NUMERIC_NAN || value.sign === NUMERIC_PINF || value.sign === NUMERIC_NINF)) {
    throw ereport(21, $c, 1089, 'numeric_recv')(errcode(50462850), errmsg("invalid sign in external \"numeric\" value"));
  }
  value.dscale = pq_getmsgint(buf, 2) & 0xffff;
  if ((value.dscale & NUMERIC_DSCALE_MASK) !== value.dscale) {
    throw ereport(21, $c, 1095, 'numeric_recv')(errcode(50462850), errmsg("invalid scale in external \"numeric\" value"));
  }
  for (i = 0; i < len; i++) {
    const d: number = toInt16(pq_getmsgint(buf, 2));
    if (d < 0 || d >= NBASE) {
      throw ereport(21, $c, 1104, 'numeric_recv')(errcode(50462850), errmsg("invalid digit in external \"numeric\" value"));
    }
    value.digits$[value.digits + i] = d;
  }
  // If the given dscale would hide any digits, truncate those digits away.
  // We could alternatively throw an error, but that would take a bunch of
  // extra code (about as much as trunc_var involves), and it might cause
  // client compatibility issues.  Be careful not to apply trunc_var to
  // special values, as it could do the wrong thing; we don't need it
  // anyway, since make_result will ignore all but the sign field.
  //
  // After doing that, be sure to check the typmod restriction.
  if (value.sign === NUMERIC_POS || value.sign === NUMERIC_NEG) {
    trunc_var(value, value.dscale);
    apply_typmod(value, typmod, null);
    res = make_result(value);
  } else {
    // apply_typmod_special wants us to make the Numeric first
    res = make_result(value);
    apply_typmod_special(res, typmod, null);
  }
  free_var(value);
  return NumericGetDatum(res);
}

/** numeric_send      - converts numeric to binary format */
export function numeric_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let i: number = 0;
  const x = new NumericVar();
  init_var_from_num(num, x);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint16(buf, x.ndigits & 0xffff);
  pq_sendint16(buf, x.weight & 0xffff);
  pq_sendint16(buf, x.sign & 0xffff);
  pq_sendint16(buf, x.dscale & 0xffff);
  for (i = 0; i < x.ndigits; i++) {
    pq_sendint16(buf, x.digits$[x.digits + i] & 0xffff);
  }
  return pq_endtypsend(buf) ?? 0;
}

/**
 * numeric_support()
 *
 * Planner support function for the numeric() length coercion function.
 *
 * Flatten calls that solely represent increases in allowable precision.
 * Scale changes mutate every datum, so they are unoptimizable.  Some values,
 * e.g. 1E-1001, can only fit into an unconstrained numeric, so a change from
 * an unconstrained numeric to any constrained numeric is also unoptimizable.
 */
export function numeric_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestSimplify) {
    const req: SupportRequestSimplify = rawreq as any as SupportRequestSimplify;
    const expr: FuncExpr = req.fcall;
    let typmod: Node = null;
    typmod = list_nth_cell(expr.args, 1).ptr_value;
    if (typmod.type === T_Const && !(typmod as any as Const).constisnull) {
      const source: Node = list_nth_cell(expr.args, 0).ptr_value;
      const old_typmod: number = exprTypmod(source);
      const new_typmod: number = DatumGetInt32((typmod as any as Const).constvalue);
      const old_scale: number = numeric_typmod_scale(old_typmod);
      const new_scale: number = numeric_typmod_scale(new_typmod);
      const old_precision: number = numeric_typmod_precision(old_typmod);
      const new_precision: number = numeric_typmod_precision(new_typmod);
      // If new_typmod is invalid, the destination is unconstrained;
      // that's always OK.  If old_typmod is valid, the source is
      // constrained, and we're OK if the scale is unchanged and the
      // precision is not decreasing.  See further notes in function
      // header comment.
      if (!is_valid_numeric_typmod(new_typmod) || is_valid_numeric_typmod(old_typmod) && new_scale === old_scale && new_precision >= old_precision) {
        ret = relabel_to_typmod(source, new_typmod);
      }
    }
  }
  return ret ?? 0;
}

/**
 * numeric() -
 *
 * This is a special function called by the Postgres database system
 * before a value is stored in a tuple's attribute. The precision and
 * scale of the attribute have to be applied on the value.
 */
export function numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const typmod: number = DatumGetInt32(fcinfo.args[1].value);
  let new_: NumericData = null;
  let precision: number = 0;
  let scale: number = 0;
  let ddigits: number = 0;
  let maxdigits: number = 0;
  let dscale: number = 0;
  // Handle NaN and infinities: if apply_typmod_special doesn't complain,
  // just return a copy of the input.
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (!apply_typmod_special(num, typmod, fcinfo.context)) {
      fcinfo.isnull = true;
      return 0;
    }
    return NumericGetDatum(duplicate_numeric(num));
  }
  // If the value isn't a valid type modifier, simply return a copy of the
  // input value
  if (!is_valid_numeric_typmod(typmod)) {
    return NumericGetDatum(duplicate_numeric(num));
  }
  // Get the precision and scale out of the typmod value
  precision = numeric_typmod_precision(typmod);
  scale = numeric_typmod_scale(typmod);
  maxdigits = precision - scale;
  // The target display scale is non-negative
  dscale = scale > 0 ? scale : 0;
  // If the number is certainly in bounds and due to the target scale no
  // rounding could be necessary, just make a copy of the input and modify
  // its scale fields, unless the larger scale forces us to abandon the
  // short representation.  (Note we assume the existing dscale is
  // honest...)
  ddigits = (((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x40 ? -64 : 0) | num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x3f : num.$m.getI16(num.$o + 6 /* choice.n_long.n_weight */)) + 1) * DEC_DIGITS;
  if (ddigits <= maxdigits && scale >= ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x1f80) >> 7 : num.$m.getU16(num.$o + 4 /* choice.n_long.n_sign_dscale */) & 0x3fff) && (dscale <= 63 && ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x40 ? -64 : 0) | num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x3f : num.$m.getI16(num.$o + 6 /* choice.n_long.n_weight */)) <= 0x3f && ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x40 ? -64 : 0) | num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x3f : num.$m.getI16(num.$o + 6 /* choice.n_long.n_weight */)) >= -64 || !((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0x8000))) {
    new_ = duplicate_numeric(num);
    if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0x8000) {
      new_.$m.setU16(new_.$o + 4 /* choice.n_short.n_header */, (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & ~NUMERIC_SHORT_DSCALE_MASK | dscale << NUMERIC_SHORT_DSCALE_SHIFT) & 0xffff);
    } else {
      new_.$m.setU16(new_.$o + 4 /* choice.n_long.n_sign_dscale */, (((new_.$m.getU16(new_.$o + 4 /* choice.n_header */) & 0xc000) === 0x8000 ? new_.$m.getU16(new_.$o + 4 /* choice.n_short.n_header */) & 0x2000 ? 0x4000 : 0x0 : (new_.$m.getU16(new_.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 ? new_.$m.getU16(new_.$o + 4 /* choice.n_header */) & 0xf000 : new_.$m.getU16(new_.$o + 4 /* choice.n_header */) & 0xc000) | dscale & 0xffff & NUMERIC_DSCALE_MASK) & 0xffff);
    }
    return NumericGetDatum(new_);
  }
  const var_ = new NumericVar();
  // We really need to fiddle with things - unpack the number into a
  // variable and let apply_typmod() do it.
  set_var_from_num(num, var_);
  if (!apply_typmod(var_, typmod, fcinfo.context)) {
    fcinfo.isnull = true;
    return 0;
  }
  new_ = make_result_safe(var_, fcinfo.context);
  free_var(var_);
  return NumericGetDatum(new_);
}

/**
 * make_numeric_typmod_safe() -
 *
 * Validate a numeric precision/scale and pack them into a typmod value,
 * with soft error handling.
 */
export function make_numeric_typmod_safe(precision: number, scale: number, escontext: Node): number {
  if (precision < 1 || precision > NUMERIC_MAX_PRECISION) {
    errsave(escontext, $c, 1318, 'make_numeric_typmod_safe')?.(errcode(50856066), errmsg("NUMERIC precision %d must be between 1 and %d", precision, 1000));
    return -1;
  }
  if (scale < NUMERIC_MIN_SCALE || scale > NUMERIC_MAX_SCALE) {
    errsave(escontext, $c, 1323, 'make_numeric_typmod_safe')?.(errcode(50856066), errmsg("NUMERIC scale %d must be between %d and %d", scale, -1000, 1000));
    return -1;
  }
  return make_numeric_typmod(precision, scale);
}

export function numerictypmodin(fcinfo: FunctionCallInfoBaseData): Datum {
  const ta: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let tl: Arr<number> = null;
  const n = [0];
  let typmod: number = 0;
  tl = ArrayGetIntegerTypmods(ta, n);
  if (n[0] === 2) {
    typmod = make_numeric_typmod_safe(tl[0], tl[1], null);
  } else if (n[0] === 1) {
    // scale defaults to zero
    typmod = make_numeric_typmod_safe(tl[0], 0, null);
  } else {
    throw ereport(21, $c, 1350, 'numerictypmodin')(errcode(50856066), errmsg("invalid NUMERIC type modifier"));
    typmod = 0; // keep compiler quiet
  }
  return Int32GetDatum(typmod);
}

export function numerictypmodout(fcinfo: FunctionCallInfoBaseData): Datum {
  const typmod: number = DatumGetInt32(fcinfo.args[0].value);
  const res: Ptr = palloc(64);
  if (is_valid_numeric_typmod(typmod)) {
    pg_snprintf(res, 64, "(%d,%d)", numeric_typmod_precision(typmod), numeric_typmod_scale(typmod));
  } else {
    res.$m.i8[res.$o] = 0 /* \x0 */;
  }
  return CStringGetDatum(res);
}

/** Sign manipulation, rounding and the like */
export function numeric_abs(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let res: NumericData = null;
  // Do it the easy way directly on the packed format
  res = duplicate_numeric(num);
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0x8000) {
    res.$m.setU16(res.$o + 4 /* choice.n_short.n_header */, (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & ~NUMERIC_SHORT_SIGN_MASK) & 0xffff);
  } else if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    // This changes -Inf to Inf, and doesn't affect NaN
    res.$m.setU16(res.$o + 4 /* choice.n_short.n_header */, (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & ~NUMERIC_INF_SIGN_MASK) & 0xffff);
  } else {
    res.$m.setU16(res.$o + 4 /* choice.n_long.n_sign_dscale */, (NUMERIC_POS | ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x1f80) >> 7 : num.$m.getU16(num.$o + 4 /* choice.n_long.n_sign_dscale */) & 0x3fff)) & 0xffff);
  }
  return NumericGetDatum(res);
}

export function numeric_uminus(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let res: NumericData = null;
  // Do it the easy way directly on the packed format
  res = duplicate_numeric(num);
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    // Flip the sign, if it's Inf or -Inf
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) !== 0xc000) {
      res.$m.setU16(res.$o + 4 /* choice.n_short.n_header */, (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) ^ NUMERIC_INF_SIGN_MASK) & 0xffff);
    }
  // The packed format is known to be totally zero digit trimmed always. So
  // once we've eliminated specials, we can identify a zero by the fact that
  // there are no digits at all. Do nothing to a zero.
  } else if (Math.trunc((VARSIZE(num) - (6 + ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2) !== 0) {
    // Else, flip the sign
    if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0x8000) {
      res.$m.setU16(res.$o + 4 /* choice.n_short.n_header */, (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) ^ NUMERIC_SHORT_SIGN_MASK) & 0xffff);
    } else if (((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0x8000 ? num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x2000 ? 0x4000 : 0x0 : (num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 ? num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xf000 : num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === NUMERIC_POS) {
      res.$m.setU16(res.$o + 4 /* choice.n_long.n_sign_dscale */, (NUMERIC_NEG | ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x1f80) >> 7 : num.$m.getU16(num.$o + 4 /* choice.n_long.n_sign_dscale */) & 0x3fff)) & 0xffff);
    } else {
      res.$m.setU16(res.$o + 4 /* choice.n_long.n_sign_dscale */, (NUMERIC_POS | ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x1f80) >> 7 : num.$m.getU16(num.$o + 4 /* choice.n_long.n_sign_dscale */) & 0x3fff)) & 0xffff);
    }
  }
  return NumericGetDatum(res);
}

export function numeric_uplus(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  return NumericGetDatum(duplicate_numeric(num));
}

/**
 * numeric_sign_internal() -
 *
 * Returns -1 if the argument is less than 0, 0 if the argument is equal
 * to 0, and 1 if the argument is greater than zero.  Caller must have
 * taken care of the NaN case, but we can handle infinities here.
 */
export function numeric_sign_internal(num: NumericData): number {
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    // Must be Inf or -Inf
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xd000) {
      return 1;
    } else {
      return -1;
    }
  // The packed format is known to be totally zero digit trimmed always. So
  // once we've eliminated specials, we can identify a zero by the fact that
  // there are no digits at all.
  } else if (Math.trunc((VARSIZE(num) - (6 + ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2) === 0) {
    return 0;
  } else if (((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0x8000 ? num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x2000 ? 0x4000 : 0x0 : (num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 ? num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xf000 : num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === NUMERIC_NEG) {
    return -1;
  } else {
    return 1;
  }
}

/**
 * numeric_sign() -
 *
 * returns -1 if the argument is less than 0, 0 if the argument is equal
 * to 0, and 1 if the argument is greater than zero.
 */
export function numeric_sign(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  // Handle NaN (infinities can be handled normally)
  if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xc000) {
    return NumericGetDatum(make_result(const_nan));
  }
  switch (numeric_sign_internal(num)) {
    case 0:
      return NumericGetDatum(make_result(const_zero));
    case 1:
      return NumericGetDatum(make_result(const_one));
    case -1:
      return NumericGetDatum(make_result(const_minus_one));
  }
  return 0;
}

/**
 * numeric_round() -
 *
 * Round a value to have 'scale' digits after the decimal point.
 * We allow negative 'scale', implying rounding before the decimal
 * point --- Oracle interprets rounding that way.
 */
export function numeric_round(fcinfo: FunctionCallInfoBaseData): Datum {
  const quick = shortRound(DatumGetNumeric(fcinfo.args[0].value), 99, DatumGetInt32(fcinfo.args[1].value));
  if (quick !== null) {
    return quick;
  }
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let scale: number = DatumGetInt32(fcinfo.args[1].value);
  let res: NumericData = null;
  // Handle NaN and infinities
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    return NumericGetDatum(duplicate_numeric(num));
  }
  // Limit the scale value to avoid possible overflow in calculations.
  //
  // These limits are based on the maximum number of digits a Numeric value
  // can have before and after the decimal point, but we must allow for one
  // extra digit before the decimal point, in case the most significant
  // digit rounds up; we must check if that causes Numeric overflow.
  scale = scale > -131073 ? scale : -131073;
  scale = scale < 0x3fff ? scale : 0x3fff;
  const arg = new NumericVar();
  // Unpack the argument and round it at the proper digit position
  set_var_from_num(num, arg);
  round_var(arg, scale);
  // We don't allow negative output dscale
  if (scale < 0) {
    arg.dscale = 0;
  }
  // Return the rounded result
  res = make_result(arg);
  free_var(arg);
  return NumericGetDatum(res);
}

/**
 * numeric_trunc() -
 *
 * Truncate a value to have 'scale' digits after the decimal point.
 * We allow negative 'scale', implying a truncation before the decimal
 * point --- Oracle interprets truncation that way.
 */
export function numeric_trunc(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let scale: number = DatumGetInt32(fcinfo.args[1].value);
  let res: NumericData = null;
  // Handle NaN and infinities
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    return NumericGetDatum(duplicate_numeric(num));
  }
  // Limit the scale value to avoid possible overflow in calculations.
  //
  // These limits are based on the maximum number of digits a Numeric value
  // can have before and after the decimal point.
  scale = scale > -131072 ? scale : -131072;
  scale = scale < 0x3fff ? scale : 0x3fff;
  const arg = new NumericVar();
  // Unpack the argument and truncate it at the proper digit position
  set_var_from_num(num, arg);
  trunc_var(arg, scale);
  // We don't allow negative output dscale
  if (scale < 0) {
    arg.dscale = 0;
  }
  // Return the truncated result
  res = make_result(arg);
  free_var(arg);
  return NumericGetDatum(res);
}

/**
 * numeric_ceil() -
 *
 * Return the smallest integer greater than or equal to the argument
 */
export function numeric_ceil(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let res: NumericData = null;
  // Handle NaN and infinities
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    return NumericGetDatum(duplicate_numeric(num));
  }
  const result = new NumericVar();
  init_var_from_num(num, result);
  ceil_var(result, result);
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

/**
 * numeric_floor() -
 *
 * Return the largest integer equal to or less than the argument
 */
export function numeric_floor(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let res: NumericData = null;
  // Handle NaN and infinities
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    return NumericGetDatum(duplicate_numeric(num));
  }
  const result = new NumericVar();
  init_var_from_num(num, result);
  floor_var(result, result);
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

/**
 * generate_series_numeric() -
 *
 * Generate series of numeric.
 */
export function generate_series_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  return generate_series_step_numeric(fcinfo);
}

export function generate_series_step_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  let fctx: generate_series_numeric_fctx = null;
  let funcctx: FuncCallContext = null;
  let oldcontext: MemoryContextData = null;
  if (fcinfo.flinfo.fn_extra === null) {
    const start_num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
    const stop_num: NumericData = DatumGetNumeric(fcinfo.args[1].value);
    const steploc = cloneAs(NumericVar, const_one);
    // Reject NaN and infinities in start and stop values
    if ((start_num.$m.getU16(start_num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
      if (start_num.$m.getU16(start_num.$o + 4 /* choice.n_header */) === 0xc000) {
        throw ereport(21, $c, 1716, 'generate_series_step_numeric')(errcode(50856066), errmsg("start value cannot be NaN"));
      } else {
        throw ereport(21, $c, 1720, 'generate_series_step_numeric')(errcode(50856066), errmsg("start value cannot be infinity"));
      }
    }
    if ((stop_num.$m.getU16(stop_num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
      if (stop_num.$m.getU16(stop_num.$o + 4 /* choice.n_header */) === 0xc000) {
        throw ereport(21, $c, 1727, 'generate_series_step_numeric')(errcode(50856066), errmsg("stop value cannot be NaN"));
      } else {
        throw ereport(21, $c, 1731, 'generate_series_step_numeric')(errcode(50856066), errmsg("stop value cannot be infinity"));
      }
    }
    // see if we were given an explicit step size
    if (fcinfo.nargs === 3) {
      const step_num: NumericData = DatumGetNumeric(fcinfo.args[2].value);
      if ((step_num.$m.getU16(step_num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
        if (step_num.$m.getU16(step_num.$o + 4 /* choice.n_header */) === 0xc000) {
          throw ereport(21, $c, 1744, 'generate_series_step_numeric')(errcode(50856066), errmsg("step size cannot be NaN"));
        } else {
          throw ereport(21, $c, 1748, 'generate_series_step_numeric')(errcode(50856066), errmsg("step size cannot be infinity"));
        }
      }
      init_var_from_num(step_num, steploc);
      if (cmp_var(steploc, const_zero) === 0) {
        throw ereport(21, $c, 1756, 'generate_series_step_numeric')(errcode(50856066), errmsg("step size cannot equal zero"));
      }
    }
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // Switch to memory context appropriate for multiple function calls.
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // allocate memory for user context
    fctx = new generate_series_numeric_fctx();
    // Use fctx to keep state from call to call. Seed current with the
    // original start value. We must copy the start_num and stop_num
    // values rather than pointing to them, since we may have detoasted
    // them in the per-call context.
    fctx.stop.$zero();
    fctx.step.$zero();
    set_var_from_num(start_num, fctx);
    set_var_from_num(stop_num, fctx.stop);
    set_var_from_var(steploc, fctx.step);
    funcctx.user_fctx = fctx;
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  // Get the saved state and use current state as the result of this
  // iteration.
  fctx = funcctx.user_fctx;
  if (fctx.step.sign === NUMERIC_POS && cmp_var(fctx, fctx.stop) <= 0 || fctx.step.sign === NUMERIC_NEG && cmp_var(fctx, fctx.stop) >= 0) {
    const result: NumericData = make_result(fctx);
    // switch to memory context appropriate for iteration calculation
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // increment current in preparation for next iteration
    add_var(fctx, fctx.step, fctx);
    MemoryContextSwitchTo(oldcontext);
    // do when there is more left to send
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return NumericGetDatum(result);
    }
  } else {
    // do when there is no more left
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, funcctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
}

/** Planner support function for generate_series(numeric, numeric [, numeric]) */
export function generate_series_numeric_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestRows) {
    // Try to estimate the number of rows returned
    const req: SupportRequestRows = rawreq as any as SupportRequestRows;
    if (is_funcclause(req.node)) { // be paranoid
      const args: List = (req.node as any as FuncExpr).args;
      let arg1: Node = null;
      let arg2: Node = null;
      let arg3: Node = null;
      // We can use estimated argument values here
      arg1 = estimate_expression_value(req.root, list_nth_cell(args, 0).ptr_value);
      arg2 = estimate_expression_value(req.root, list_nth_cell(args, 1).ptr_value);
      if (list_length(args) >= 3) {
        arg3 = estimate_expression_value(req.root, list_nth_cell(args, 2).ptr_value);
      } else {
        arg3 = null;
      }
      // If any argument is constant NULL, we can safely assume that
      // zero rows are returned.  Otherwise, if they're all non-NULL
      // constants, we can calculate the number of rows that will be
      // returned.
      if (arg1.type === T_Const && (arg1 as any as Const).constisnull || arg2.type === T_Const && (arg2 as any as Const).constisnull || arg3 !== null && arg3.type === T_Const && (arg3 as any as Const).constisnull) {
        req.rows = 0;
        ret = req as any as Node;
      } else if (arg1.type === T_Const && arg2.type === T_Const && (arg3 === null || arg3.type === T_Const)) {
        let start_num: NumericData = null;
        let stop_num: NumericData = null;
        const step = cloneAs(NumericVar, const_one);
        // If any argument is NaN or infinity, generate_series() will
        // error out, so we needn't produce an estimate.
        start_num = DatumGetNumeric((arg1 as any as Const).constvalue);
        stop_num = DatumGetNumeric((arg2 as any as Const).constvalue);
        if ((start_num.$m.getU16(start_num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (stop_num.$m.getU16(stop_num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
          return 0;
        }
        if (arg3) {
          let step_num: NumericData = null;
          step_num = DatumGetNumeric((arg3 as any as Const).constvalue);
          if ((step_num.$m.getU16(step_num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
            return 0;
          }
          init_var_from_num(step_num, step);
        }
        // The number of rows that will be returned is given by
        // floor((stop - start) / step) + 1, if the sign of step
        // matches the sign of stop - start.  Otherwise, no rows will
        // be returned.
        if (cmp_var(step, const_zero) !== 0) {
          const start = new NumericVar();
          init_var_from_num(start_num, start);
          const stop = new NumericVar();
          init_var_from_num(stop_num, stop);
          const res = new NumericVar();
          sub_var(stop, start, res);
          if (step.sign !== res.sign) {
            // no rows will be returned
            req.rows = 0;
            ret = req as any as Node;
          } else {
            if (arg3) {
              div_var(res, step, res, 0, false, false);
            } else {
              trunc_var(res, 0); // step = 1
            }
            req.rows = numericvar_to_double_no_overflow(res) + 1;
            ret = req as any as Node;
          }
          free_var(res);
        }
      }
    }
  }
  return ret ?? 0;
}

/**
 * Implements the numeric version of the width_bucket() function
 * defined by SQL2003. See also width_bucket_float8().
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
export function width_bucket_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  const operand: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const bound1: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  const bound2: NumericData = DatumGetNumeric(fcinfo.args[2].value);
  const count: number = DatumGetInt32(fcinfo.args[3].value);
  const result = [0];
  if (count <= 0) {
    throw ereport(21, $c, 1969, 'width_bucket_numeric')(errcode(386138242), errmsg("count must be greater than zero"));
  }
  if ((bound1.$m.getU16(bound1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (bound2.$m.getU16(bound2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (bound1.$m.getU16(bound1.$o + 4 /* choice.n_header */) === 0xc000 || bound2.$m.getU16(bound2.$o + 4 /* choice.n_header */) === 0xc000) {
      throw ereport(21, $c, 1976, 'width_bucket_numeric')(errcode(386138242), errmsg("lower and upper bounds cannot be NaN"));
    }
    if ((bound1.$m.getU16(bound1.$o + 4 /* choice.n_header */) & -8193) === 0xd000 || (bound2.$m.getU16(bound2.$o + 4 /* choice.n_header */) & -8193) === 0xd000) {
      throw ereport(21, $c, 1981, 'width_bucket_numeric')(errcode(386138242), errmsg("lower and upper bounds must be finite"));
    }
  }
  const result_var = new NumericVar();
  const count_var = new NumericVar();
  // Convert 'count' to a numeric, for ease of use later
  int64_to_numericvar(BigInt(count), count_var);
  switch (cmp_numerics(bound1, bound2)) {
    case 0:
      throw ereport(21, $c, 1995, 'width_bucket_numeric')(errcode(386138242), errmsg("lower bound cannot equal upper bound"));
      break;
    // bound1 < bound2
    case -1:
      if (cmp_numerics(operand, bound1) < 0) {
        set_var_from_var(const_zero, result_var);
      } else if (cmp_numerics(operand, bound2) >= 0) {
        add_var(count_var, const_one, result_var);
      } else {
        compute_bucket(operand, bound1, bound2, count_var, result_var);
      }
      break;
    // bound1 > bound2
    case 1:
      if (cmp_numerics(operand, bound1) > 0) {
        set_var_from_var(const_zero, result_var);
      } else if (cmp_numerics(operand, bound2) <= 0) {
        add_var(count_var, const_one, result_var);
      } else {
        compute_bucket(operand, bound1, bound2, count_var, result_var);
      }
      break;
  }
  // if result exceeds the range of a legal int4, we ereport here
  if (!numericvar_to_int32(result_var, result)) {
    throw ereport(21, $c, 2025, 'width_bucket_numeric')(errcode(50331778), errmsg("integer out of range"));
  }
  free_var(count_var);
  free_var(result_var);
  return Int32GetDatum(result[0]);
}

/**
 * 'operand' is inside the bucket range, so determine the correct
 * bucket for it to go in. The calculations performed by this function
 * are derived directly from the SQL2003 spec. Note however that we
 * multiply by count before dividing, to avoid unnecessary roundoff error.
 */
export function compute_bucket(operand: NumericData, bound1: NumericData, bound2: NumericData, count_var: NumericVar, result_var: NumericVar): void {
  const bound1_var = new NumericVar();
  init_var_from_num(bound1, bound1_var);
  const bound2_var = new NumericVar();
  init_var_from_num(bound2, bound2_var);
  const operand_var = new NumericVar();
  init_var_from_num(operand, operand_var);
  // Per spec, bound1 is inclusive and bound2 is exclusive, and so we have
  // bound1 <= operand < bound2 or bound1 >= operand > bound2.  Either way,
  // the result is ((operand - bound1) * count) / (bound2 - bound1) + 1,
  // where the quotient is computed using floor division (i.e., division to
  // zero decimal places with truncation), which guarantees that the result
  // is in the range [1, count].  Reversing the bounds doesn't affect the
  // computation, because the signs cancel out when dividing.
  sub_var(operand_var, bound1_var, operand_var);
  sub_var(bound2_var, bound1_var, bound2_var);
  mul_var(operand_var, count_var, operand_var, operand_var.dscale + count_var.dscale);
  div_var(operand_var, bound2_var, result_var, 0, false, true);
  add_var(result_var, const_one, result_var);
  free_var(bound1_var);
  free_var(bound2_var);
  free_var(operand_var);
}

// Comparison functions
//
// Note: btree indexes need these routines not to leak memory; therefore,
// be careful to free working copies of toasted datums.  Most places don't
// need to be so careful.
//
// Sort support:
//
// We implement the sortsupport strategy routine in order to get the benefit of
// abbreviation. The ordinary numeric comparison can be quite slow as a result
// of palloc/pfree cycles (due to detoasting packed values for alignment);
// while this could be worked on itself, the abbreviation strategy gives more
// speedup in many common cases.
//
// The abbreviated format is an int64. The representation is negated relative
// to the original value, because we use the largest negative value for NaN,
// which sorts higher than other values. We convert the absolute value of the
// numeric to a 63-bit positive value, and then negate it if the original
// number was positive.
//
// We abort the abbreviation process if the abbreviation cardinality is below
// 0.01% of the row count (1 per 10k non-null rows).  The actual break-even
// point is somewhat below that, perhaps 1 per 30k (at 1 per 100k there's a
// very small penalty), but we don't want to build up too many abbreviated
// values before first testing for abort, so we take the slightly pessimistic
// number.  We make no attempt to estimate the cardinality of the real values,
// since it plays no part in the cost model here (if the abbreviation is equal,
// the cost of comparing equal and unequal underlying values is comparable).
// We discontinue even checking for abort (saving us the hashing overhead) if
// the estimated cardinality gets to 100k; that would be enough to support many
// billions of rows while doing no worse than breaking even.

/** Sort support strategy routine. */
export function numeric_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = numeric_fast_cmp;
  if (ssup.abbreviate) {
    let nss: NumericSortSupport = null;
    const oldcontext: MemoryContextData = MemoryContextSwitchTo(ssup.ssup_cxt);
    nss = new NumericSortSupport();
    // palloc a buffer for handling unaligned packed values in addition to
    // the support struct
    nss.buf = palloc(132);
    nss.input_count = 0n;
    nss.estimating = true;
    initHyperLogLog(nss.abbr_card, 10);
    ssup.ssup_extra = nss;
    ssup.abbrev_full_comparator = ssup.comparator;
    ssup.comparator = numeric_cmp_abbrev;
    ssup.abbrev_converter = numeric_abbrev_convert;
    ssup.abbrev_abort = numeric_abbrev_abort;
    MemoryContextSwitchTo(oldcontext);
  }
  return 0;
}

/**
 * Abbreviate a numeric datum, handling NaNs and detoasting
 * (must not leak memory!)
 */
export function numeric_abbrev_convert(original_datum: Datum, ssup: SortSupportData): Datum {
  const nss: NumericSortSupport = ssup.ssup_extra;
  const original_varatt: any = pg_detoast_datum_packed(DatumGetPointer(original_datum));
  let value: NumericData = null;
  let result: Datum = 0;
  nss.input_count = BigInt.asIntN(64, nss.input_count + 1n);
  // This is to handle packed datums without needing a palloc/pfree cycle;
  // we keep and reuse a buffer large enough to handle any short datum.
  if (VARATT_IS_SHORT(original_varatt)) {
    const buf: any = nss.buf;
    const sz: number = VARSIZE_SHORT(original_varatt) - VARHDRSZ_SHORT;
    SET_VARSIZE(buf, VARHDRSZ + sz);
    memcpy(VARDATA(buf), VARDATA_SHORT(original_varatt), sz);
    value = NumericData.of(buf);
  } else {
    value = NumericData.of(original_varatt);
  }
  if ((value.$m.getU16(value.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (value.$m.getU16(value.$o + 4 /* choice.n_header */) === 0xd000) {
      result = Int64GetDatum(-9223372036854775807n);
    } else if (value.$m.getU16(value.$o + 4 /* choice.n_header */) === 0xf000) {
      result = Int64GetDatum(9223372036854775807n);
    } else {
      result = Int64GetDatum(-9223372036854775808n);
    }
  } else {
    const var_ = new NumericVar();
    init_var_from_num(value, var_);
    result = numeric_abbrev_convert_var(var_, nss);
  }
  // should happen only for external/compressed toasts
  if (!samePtr(original_varatt, DatumGetPointer(original_datum))) {
    pfree(original_varatt);
  }
  return result;
}

/**
 * Consider whether to abort abbreviation.
 *
 * We pay no attention to the cardinality of the non-abbreviated data. There is
 * no reason to do so: unlike text, we have no fast check for equal values, so
 * we pay the full overhead whenever the abbreviations are equal regardless of
 * whether the underlying values are also equal.
 */
export function numeric_abbrev_abort(memtupcount: number, ssup: SortSupportData): boolean {
  const nss: NumericSortSupport = ssup.ssup_extra;
  let abbr_card: number = 0;
  if (memtupcount < 10000 || nss.input_count < 10000n || !nss.estimating) {
    return false;
  }
  abbr_card = estimateHyperLogLog(nss.abbr_card);
  // If we have >100k distinct values, then even if we were sorting many
  // billion rows we'd likely still break even, and the penalty of undoing
  // that many rows of abbrevs would probably not be worth it. Stop even
  // counting at that point.
  if (abbr_card > 100000) {
    if (trace_sort) {
      elog(15, $c, 2238, 'numeric_abbrev_abort')?.("numeric_abbrev: estimation ends at cardinality %f after %ld values (%d rows)", abbr_card, nss.input_count, memtupcount);
    }
    nss.estimating = false;
    return false;
  }
  // Target minimum cardinality is 1 per ~10k of non-null inputs.  (The
  // break even point is somewhere between one per 100k rows, where
  // abbreviation has a very slight penalty, and 1 per 10k where it wins by
  // a measurable percentage.)  We use the relatively pessimistic 10k
  // threshold, and add a 0.5 row fudge factor, because it allows us to
  // abort earlier on genuinely pathological data where we've had exactly
  // one abbreviated value in the first 10k (non-null) rows.
  if (abbr_card < Number(nss.input_count) / 10000 + 0.5) {
    if (trace_sort) {
      elog(15, $c, 2258, 'numeric_abbrev_abort')?.("numeric_abbrev: aborting abbreviation at cardinality %f below threshold %f after %ld values (%d rows)", abbr_card, Number(nss.input_count) / 10000 + 0.5, nss.input_count, memtupcount);
    }
    return true;
  }
  if (trace_sort) {
    elog(15, $c, 2267, 'numeric_abbrev_abort')?.("numeric_abbrev: cardinality %f after %ld values (%d rows)", abbr_card, nss.input_count, memtupcount);
  }
  return false;
}

/**
 * Non-fmgr interface to the comparison routine to allow sortsupport to elide
 * the fmgr call.  The saving here is small given how slow numeric comparisons
 * are, but it is a required part of the sort support API when abbreviations
 * are performed.
 *
 * Two palloc/pfree cycles could be saved here by using persistent buffers for
 * aligning short-varlena inputs, but this has not so far been considered to
 * be worth the effort.
 */
export function numeric_fast_cmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const nx: NumericData = DatumGetNumeric(x);
  const ny: NumericData = DatumGetNumeric(y);
  let result: number = 0;
  result = cmp_numerics(nx, ny);
  if (!samePtr(nx, NumericData.of(DatumGetPointer(x)))) {
    pfree(nx);
  }
  if (!samePtr(ny, NumericData.of(DatumGetPointer(y)))) {
    pfree(ny);
  }
  return result;
}

/**
 * Compare abbreviations of values. (Abbreviations may be equal where the true
 * values differ, but if the abbreviations differ, they must reflect the
 * ordering of the true values.)
 */
export function numeric_cmp_abbrev(x: Datum, y: Datum, ssup: SortSupportData): number {
  // NOTE WELL: this is intentionally backwards, because the abbreviation is
  // negated relative to the original value, to handle NaN/infinity cases.
  if (DatumGetInt64(x) < DatumGetInt64(y)) {
    return 1;
  }
  if (DatumGetInt64(x) > DatumGetInt64(y)) {
    return -1;
  }
  return 0;
}

/**
 * Abbreviate a NumericVar into the 64-bit sortsupport size.
 *
 * The 31-bit value is constructed as:
 *
 * 0 + 7bits digit weight + 24 bits digit value
 *
 * where the digit weight is in single decimal digits, not digit words, and
 * stored in excess-44 representation[1]. The 24-bit digit value is the 7 most
 * significant decimal digits of the value converted to binary. Values whose
 * weights would fall outside the representable range are rounded off to zero
 * (which is also used to represent actual zeros) or to 0x7FFFFFFF (which
 * otherwise cannot occur). Abbreviation therefore fails to gain any advantage
 * where values are outside the range 10^-44 to 10^83, which is not considered
 * to be a serious limitation, or when values are of the same magnitude and
 * equal in the first 7 decimal digits, which is considered to be an
 * unavoidable limitation given the available bits. (Stealing three more bits
 * to compare another digit would narrow the range of representable weights by
 * a factor of 8, which starts to look like a real limiting factor.)
 *
 * (The value 44 for the excess is essentially arbitrary)
 *
 * The 63-bit value is constructed as:
 *
 * 0 + 7bits weight + 4 x 14-bit packed digit words
 *
 * The weight in this case is again stored in excess-44, but this time it is
 * the original weight in digit words (i.e. powers of 10000). The first four
 * digit words of the value (if present; trailing zeros are assumed as needed)
 * are packed into 14 bits each to form the rest of the value. Again,
 * out-of-range values are rounded off to 0 or 0x7FFFFFFFFFFFFFFF. The
 * representable range in this case is 10^-176 to 10^332, which is considered
 * to be good enough for all practical purposes, and comparison of 4 words
 * means that at least 13 decimal digits are compared, which is considered to
 * be a reasonable compromise between effectiveness and efficiency in computing
 * the abbreviation.
 *
 * (The value 44 for the excess is even more arbitrary here, it was chosen just
 * to match the value used in the 31-bit case)
 *
 * [1] - Excess-k representation means that the value is offset by adding 'k'
 * and then treated as unsigned, so the smallest representable value is stored
 * with all bits zero. This allows simple comparisons to work on the composite
 * value.
 */
export function numeric_abbrev_convert_var(var_: NumericVar, nss: NumericSortSupport): Datum {
  const ndigits: number = var_.ndigits;
  const weight: number = var_.weight;
  let result: bigint = 0n;
  if (ndigits === 0 || weight < -44) {
    result = 0n;
  } else if (weight > 83) {
    result = PG_INT64_MAX;
  } else {
    result = BigInt.asIntN(64, BigInt(weight + 44) << 56n);
    switch (ndigits) {
      default:
        result = result | BigInt(var_.digits$[var_.digits + 3]);
      case 3:
        result = result | BigInt.asIntN(64, BigInt(var_.digits$[var_.digits + 2]) << 14n);
      case 2:
        result = result | BigInt.asIntN(64, BigInt(var_.digits$[var_.digits + 1]) << 28n);
      case 1:
        result = result | BigInt.asIntN(64, BigInt(var_.digits$[var_.digits]) << 42n);
        break;
    }
  }
  // the abbrev is negated relative to the original
  if (var_.sign === NUMERIC_POS) {
    result = BigInt.asIntN(64, -result);
  }
  if (nss.estimating) {
    const tmp: number = (Number(BigInt.asUintN(32, result)) ^ Number(BigInt.asUintN(32, BigInt.asUintN(64, result) >> 32n))) >>> 0;
    addHyperLogLog(nss.abbr_card, DatumGetUInt32(hash_uint32(tmp)));
  }
  return Int64GetDatum(result);
}

/** Ordinary (non-sortsupport) comparisons follow. */
export function numeric_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let result: number = 0;
  result = cmp_numerics(num1, num2);
  if (!samePtr(num1, NumericData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(num1);
  }
  if (!samePtr(num2, NumericData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(num2);
  }
  return Int32GetDatum(result);
}

export function numeric_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let result: boolean = false;
  result = cmp_numerics(num1, num2) === 0;
  if (!samePtr(num1, NumericData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(num1);
  }
  if (!samePtr(num2, NumericData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(num2);
  }
  return BoolGetDatum(result);
}

export function numeric_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let result: boolean = false;
  result = cmp_numerics(num1, num2) !== 0;
  if (!samePtr(num1, NumericData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(num1);
  }
  if (!samePtr(num2, NumericData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(num2);
  }
  return BoolGetDatum(result);
}

export function numeric_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let result: boolean = false;
  result = cmp_numerics(num1, num2) > 0;
  if (!samePtr(num1, NumericData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(num1);
  }
  if (!samePtr(num2, NumericData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(num2);
  }
  return BoolGetDatum(result);
}

export function numeric_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let result: boolean = false;
  result = cmp_numerics(num1, num2) >= 0;
  if (!samePtr(num1, NumericData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(num1);
  }
  if (!samePtr(num2, NumericData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(num2);
  }
  return BoolGetDatum(result);
}

export function numeric_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let result: boolean = false;
  result = cmp_numerics(num1, num2) < 0;
  if (!samePtr(num1, NumericData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(num1);
  }
  if (!samePtr(num2, NumericData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(num2);
  }
  return BoolGetDatum(result);
}

export function numeric_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let result: boolean = false;
  result = cmp_numerics(num1, num2) <= 0;
  if (!samePtr(num1, NumericData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(num1);
  }
  if (!samePtr(num2, NumericData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(num2);
  }
  return BoolGetDatum(result);
}

export function cmp_numerics(num1: NumericData, num2: NumericData): number {
  if ((num1.$m.getU16(num1.$o + 4) & 0xc000) !== 0xc000 && (num2.$m.getU16(num2.$o + 4) & 0xc000) !== 0xc000) {
    return compareNumerics(num1, num2);
  }
  let result: number = 0;
  // We consider all NANs to be equal and larger than any non-NAN (including
  // Infinity).  This is somewhat arbitrary; the important thing is to have
  // a consistent sort order.
  if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xc000) {
      if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xc000) {
        result = 0; // NAN = NAN
      } else {
        result = 1; // NAN > non-NAN
      }
    } else if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xd000) {
      if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xc000) {
        result = -1; // PINF < NAN
      } else if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xd000) {
        result = 0; // PINF = PINF
      } else {
        result = 1; // PINF > anything else
      }
    } else {
      // num1 must be NINF
      if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xf000) {
        result = 0; // NINF = NINF
      } else {
        result = -1; // NINF < anything else
      }
    }
  } else if ((num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xf000) {
      result = 1; // normal > NINF
    } else {
      result = -1; // normal < NAN or PINF
    }
  } else {
    result = cmp_var_common((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? num1.choice.n_short.n_data : num1.choice.n_long.n_data, Math.trunc((VARSIZE(num1) - (6 + ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2) | 0, (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (num1.$m.getU16(num1.$o + 4 /* choice.n_short.n_header */) & 0x40 ? -64 : 0) | num1.$m.getU16(num1.$o + 4 /* choice.n_short.n_header */) & 0x3f : num1.$m.getI16(num1.$o + 6 /* choice.n_long.n_weight */), (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0x8000 ? num1.$m.getU16(num1.$o + 4 /* choice.n_short.n_header */) & 0x2000 ? 0x4000 : 0x0 : (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 ? num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xf000 : num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000, (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? num2.choice.n_short.n_data : num2.choice.n_long.n_data, Math.trunc((VARSIZE(num2) - (6 + ((num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2) | 0, (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (num2.$m.getU16(num2.$o + 4 /* choice.n_short.n_header */) & 0x40 ? -64 : 0) | num2.$m.getU16(num2.$o + 4 /* choice.n_short.n_header */) & 0x3f : num2.$m.getI16(num2.$o + 6 /* choice.n_long.n_weight */), (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0x8000 ? num2.$m.getU16(num2.$o + 4 /* choice.n_short.n_header */) & 0x2000 ? 0x4000 : 0x0 : (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 ? num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xf000 : num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000);
  }
  return result;
}

/** in_range support function for numeric. */
export function in_range_numeric_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const base: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  const offset: NumericData = DatumGetNumeric(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let result: boolean = false;
  // Reject negative (including -Inf) or NaN offset.  Negative is per spec,
  // and NaN is because appropriate semantics for that seem non-obvious.
  if (offset.$m.getU16(offset.$o + 4 /* choice.n_header */) === 0xc000 || offset.$m.getU16(offset.$o + 4 /* choice.n_header */) === 0xf000 || ((offset.$m.getU16(offset.$o + 4 /* choice.n_header */) & 0xc000) === 0x8000 ? offset.$m.getU16(offset.$o + 4 /* choice.n_short.n_header */) & 0x2000 ? 0x4000 : 0x0 : (offset.$m.getU16(offset.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 ? offset.$m.getU16(offset.$o + 4 /* choice.n_header */) & 0xf000 : offset.$m.getU16(offset.$o + 4 /* choice.n_header */) & 0xc000) === NUMERIC_NEG) {
    throw ereport(21, $c, 2602, 'in_range_numeric_numeric')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
  }
  // Deal with cases where val and/or base is NaN, following the rule that
  // NaN sorts after non-NaN (cf cmp_numerics).  The offset cannot affect
  // the conclusion.
  if (val.$m.getU16(val.$o + 4 /* choice.n_header */) === 0xc000) {
    if (base.$m.getU16(base.$o + 4 /* choice.n_header */) === 0xc000) {
      result = true; // NAN = NAN
    } else {
      result = !less; // NAN > non-NAN
    }
  } else if (base.$m.getU16(base.$o + 4 /* choice.n_header */) === 0xc000) {
    result = less; // non-NAN < NAN
  // Deal with infinite offset (necessarily +Inf, at this point).
  } else if ((offset.$m.getU16(offset.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (sub ? base.$m.getU16(base.$o + 4 /* choice.n_header */) === 0xd000 : base.$m.getU16(base.$o + 4 /* choice.n_header */) === 0xf000) {
      // base +/- offset would produce NaN, so return true for any val
      // (see in_range_float8_float8() for reasoning).
      result = true;
    } else if (sub) {
      // base - offset must be -inf
      if (less) {
        result = val.$m.getU16(val.$o + 4 /* choice.n_header */) === 0xf000; // only -inf is <= sum
      } else {
        result = true; // any val is >= sum
      }
    } else {
      // base + offset must be +inf
      if (less) {
        result = true; // any val is <= sum
      } else {
        result = val.$m.getU16(val.$o + 4 /* choice.n_header */) === 0xd000; // only +inf is >= sum
      }
    }
  // Deal with cases where val and/or base is infinite.  The offset, being
  // now known finite, cannot affect the conclusion.
  } else if ((val.$m.getU16(val.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (val.$m.getU16(val.$o + 4 /* choice.n_header */) === 0xd000) {
      if (base.$m.getU16(base.$o + 4 /* choice.n_header */) === 0xd000) {
        result = true; // PINF = PINF
      } else {
        result = !less; // PINF > any other non-NAN
      }
    } else {
      // val must be NINF
      if (base.$m.getU16(base.$o + 4 /* choice.n_header */) === 0xf000) {
        result = true; // NINF = NINF
      } else {
        result = less; // NINF < anything else
      }
    }
  } else if ((base.$m.getU16(base.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (base.$m.getU16(base.$o + 4 /* choice.n_header */) === 0xf000) {
      result = !less; // normal > NINF
    } else {
      result = less; // normal < PINF
    }
  } else {
    // Otherwise go ahead and compute base +/- offset.  While it's
    // possible for this to overflow the numeric format, it's unlikely
    // enough that we don't take measures to prevent it.
    const valv = new NumericVar();
    init_var_from_num(val, valv);
    const basev = new NumericVar();
    init_var_from_num(base, basev);
    const offsetv = new NumericVar();
    init_var_from_num(offset, offsetv);
    const sum = new NumericVar();
    if (sub) {
      sub_var(basev, offsetv, sum);
    } else {
      add_var(basev, offsetv, sum);
    }
    if (less) {
      result = cmp_var(valv, sum) <= 0;
    } else {
      result = cmp_var(valv, sum) >= 0;
    }
    free_var(sum);
  }
  if (!samePtr(val, NumericData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(val);
  }
  if (!samePtr(base, NumericData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(base);
  }
  if (!samePtr(offset, NumericData.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(offset);
  }
  return BoolGetDatum(result);
}

export function hash_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  if ((num.$m.getU16(num.$o + 4) & 0xc000) !== 0xc000) {
    const d = hashedDigits(num);
    // For the case of all-zero values, the weight and digits are ignored
    return d === null ? UInt32GetDatum(4294967295) : hash_any(d.digits, d.length) ^ d.weight;
  }
  const key: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let digit_hash: Datum = 0;
  let result: Datum = 0;
  let weight: number = 0;
  let start_offset: number = 0;
  let end_offset: number = 0;
  let i: number = 0;
  let hash_len: number = 0;
  let digits: Arr<number> = null;
  // If it's NaN or infinity, don't try to hash the rest of the fields
  if ((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    return UInt32GetDatum(0);
  }
  weight = (key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (key.$m.getU16(key.$o + 4 /* choice.n_short.n_header */) & 0x40 ? -64 : 0) | key.$m.getU16(key.$o + 4 /* choice.n_short.n_header */) & 0x3f : key.$m.getI16(key.$o + 6 /* choice.n_long.n_weight */);
  start_offset = 0;
  end_offset = 0;
  // Omit any leading or trailing zeros from the input to the hash. The
  // numeric implementation *should* guarantee that leading and trailing
  // zeros are suppressed, but we're paranoid. Note that we measure the
  // starting and ending offsets in units of NumericDigits, not bytes.
  digits = (key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? key.choice.n_short.n_data : key.choice.n_long.n_data;
  for (i = 0; i < Math.trunc((VARSIZE(key) - (6 + ((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2); i++) {
    if (digits[i] !== 0) {
      break;
    }
    start_offset++;
    // The weight is effectively the # of digits before the decimal point,
    // so decrement it for each leading zero we skip.
    weight--;
  }
  // If there are no non-zero digits, then the value of the number is zero,
  // regardless of any other fields.
  if (Math.trunc((VARSIZE(key) - (6 + ((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2) === start_offset) {
    return UInt32GetDatum(4294967295);
  }
  for (i = Math.trunc((VARSIZE(key) - (6 + ((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2) - 1 | 0; i >= 0; i--) {
    if (digits[i] !== 0) {
      break;
    }
    end_offset++;
  }
  // If we get here, there should be at least one non-zero digit
  // Note that we don't hash on the Numeric's scale, since two numerics can
  // compare equal but have different scales. We also don't hash on the
  // sign, although we could: since a sign difference implies inequality,
  // this shouldn't affect correctness.
  hash_len = Math.trunc((VARSIZE(key) - (6 + ((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2) - start_offset - end_offset | 0;
  digit_hash = hash_any(bytesOf(subArr((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? key.choice.n_short.n_data : key.choice.n_long.n_data, start_offset), "i16"), hash_len * 2 | 0);
  // Mix in the weight, via XOR
  result = digit_hash ^ weight;
  return result;
}

/**
 * Returns 64-bit value by hashing a value to a 64-bit value, with a seed.
 * Otherwise, similar to hash_numeric.
 */
export function hash_numeric_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const seed: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value));
  let digit_hash: Datum = 0;
  let result: Datum = 0;
  let weight: number = 0;
  let start_offset: number = 0;
  let end_offset: number = 0;
  let i: number = 0;
  let hash_len: number = 0;
  let digits: Arr<number> = null;
  // If it's NaN or infinity, don't try to hash the rest of the fields
  if ((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    return UInt64GetDatum(seed);
  }
  weight = (key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (key.$m.getU16(key.$o + 4 /* choice.n_short.n_header */) & 0x40 ? -64 : 0) | key.$m.getU16(key.$o + 4 /* choice.n_short.n_header */) & 0x3f : key.$m.getI16(key.$o + 6 /* choice.n_long.n_weight */);
  start_offset = 0;
  end_offset = 0;
  digits = (key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? key.choice.n_short.n_data : key.choice.n_long.n_data;
  for (i = 0; i < Math.trunc((VARSIZE(key) - (6 + ((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2); i++) {
    if (digits[i] !== 0) {
      break;
    }
    start_offset++;
    weight--;
  }
  if (Math.trunc((VARSIZE(key) - (6 + ((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2) === start_offset) {
    return UInt64GetDatum(BigInt.asUintN(64, seed - 1n));
  }
  for (i = Math.trunc((VARSIZE(key) - (6 + ((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2) - 1 | 0; i >= 0; i--) {
    if (digits[i] !== 0) {
      break;
    }
    end_offset++;
  }
  hash_len = Math.trunc((VARSIZE(key) - (6 + ((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? 0 : 2))) / 2) - start_offset - end_offset | 0;
  digit_hash = hash_any_extended(bytesOf(subArr((key.$m.getU16(key.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? key.choice.n_short.n_data : key.choice.n_long.n_data, start_offset), "i16"), hash_len * 2 | 0, seed);
  result = UInt64GetDatum(DatumGetUInt64(digit_hash) ^ BigInt.asUintN(64, BigInt(weight)));
  return result;
}

// Basic arithmetic functions

/**
 * numeric_add() -
 *
 * Add two numerics
 */
export function numeric_add(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let res: NumericData = null;
  res = numeric_add_safe(num1, num2, null);
  return NumericGetDatum(res);
}

/**
 * numeric_add_safe() -
 *
 * Internal version of numeric_add() with support for soft error reporting.
 */
export function numeric_add_safe(num1: NumericData, num2: NumericData, escontext: Node): NumericData {
  const quick = shortSum(num1, num2, false);
  if (quick !== null) {
    return NumericData.of(quick);
  }
  let res: NumericData = null;
  // Handle NaN and infinities
  if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xc000 || num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xc000) {
      return make_result(const_nan);
    }
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xd000) {
      if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xf000) {
        return make_result(const_nan); // Inf + -Inf
      } else {
        return make_result(const_pinf);
      }
    }
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xf000) {
      if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xd000) {
        return make_result(const_nan); // -Inf + Inf
      } else {
        return make_result(const_ninf);
      }
    }
    // by here, num1 must be finite, so num2 is not
    if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xd000) {
      return make_result(const_pinf);
    }
    return make_result(const_ninf);
  }
  const arg1 = new NumericVar();
  // Unpack the values, let add_var() compute the result and return it.
  init_var_from_num(num1, arg1);
  const arg2 = new NumericVar();
  init_var_from_num(num2, arg2);
  const result = new NumericVar();
  add_var(arg1, arg2, result);
  res = make_result_safe(result, escontext);
  free_var(result);
  return res;
}

/**
 * numeric_sub() -
 *
 * Subtract one numeric from another
 */
export function numeric_sub(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let res: NumericData = null;
  res = numeric_sub_safe(num1, num2, null);
  return NumericGetDatum(res);
}

/**
 * numeric_sub_safe() -
 *
 * Internal version of numeric_sub() with support for soft error reporting.
 */
export function numeric_sub_safe(num1: NumericData, num2: NumericData, escontext: Node): NumericData {
  const quick = shortSum(num1, num2, true);
  if (quick !== null) {
    return NumericData.of(quick);
  }
  let res: NumericData = null;
  // Handle NaN and infinities
  if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xc000 || num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xc000) {
      return make_result(const_nan);
    }
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xd000) {
      if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xd000) {
        return make_result(const_nan); // Inf - Inf
      } else {
        return make_result(const_pinf);
      }
    }
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xf000) {
      if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xf000) {
        return make_result(const_nan); // -Inf - -Inf
      } else {
        return make_result(const_ninf);
      }
    }
    // by here, num1 must be finite, so num2 is not
    if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xd000) {
      return make_result(const_ninf);
    }
    return make_result(const_pinf);
  }
  const arg1 = new NumericVar();
  // Unpack the values, let sub_var() compute the result and return it.
  init_var_from_num(num1, arg1);
  const arg2 = new NumericVar();
  init_var_from_num(num2, arg2);
  const result = new NumericVar();
  sub_var(arg1, arg2, result);
  res = make_result_safe(result, escontext);
  free_var(result);
  return res;
}

/**
 * numeric_mul() -
 *
 * Calculate the product of two numerics
 */
export function numeric_mul(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let res: NumericData = null;
  res = numeric_mul_safe(num1, num2, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return NumericGetDatum(res);
}

/**
 * numeric_mul_safe() -
 *
 * Internal version of numeric_mul() with support for soft error reporting.
 */
export function numeric_mul_safe(num1: NumericData, num2: NumericData, escontext: Node): NumericData {
  const quick = shortProduct(num1, num2);
  if (quick !== null) {
    return NumericData.of(quick);
  }
  let res: NumericData = null;
  // Handle NaN and infinities
  if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xc000 || num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xc000) {
      return make_result(const_nan);
    }
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xd000) {
      switch (numeric_sign_internal(num2)) {
        case 0:
          return make_result(const_nan); // Inf * 0
        case 1:
          return make_result(const_pinf);
        case -1:
          return make_result(const_ninf);
      }
    }
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xf000) {
      switch (numeric_sign_internal(num2)) {
        case 0:
          return make_result(const_nan); // -Inf * 0
        case 1:
          return make_result(const_ninf);
        case -1:
          return make_result(const_pinf);
      }
    }
    // by here, num1 must be finite, so num2 is not
    if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xd000) {
      switch (numeric_sign_internal(num1)) {
        case 0:
          return make_result(const_nan); // 0 * Inf
        case 1:
          return make_result(const_pinf);
        case -1:
          return make_result(const_ninf);
      }
    }
    switch (numeric_sign_internal(num1)) {
      case 0:
        return make_result(const_nan); // 0 * -Inf
      case 1:
        return make_result(const_ninf);
      case -1:
        return make_result(const_pinf);
    }
  }
  const arg1 = new NumericVar();
  // Unpack the values, let mul_var() compute the result and return it.
  // Unlike add_var() and sub_var(), mul_var() will round its result. In the
  // case of numeric_mul(), which is invoked for the * operator on numerics,
  // we request exact representation for the product (rscale = sum(dscale of
  // arg1, dscale of arg2)).  If the exact result has more digits after the
  // decimal point than can be stored in a numeric, we round it.  Rounding
  // after computing the exact result ensures that the final result is
  // correctly rounded (rounding in mul_var() using a truncated product
  // would not guarantee this).
  init_var_from_num(num1, arg1);
  const arg2 = new NumericVar();
  init_var_from_num(num2, arg2);
  const result = new NumericVar();
  mul_var(arg1, arg2, result, arg1.dscale + arg2.dscale);
  if (result.dscale > NUMERIC_DSCALE_MAX) {
    round_var(result, NUMERIC_DSCALE_MAX);
  }
  res = make_result_safe(result, escontext);
  free_var(result);
  return res;
}

/**
 * numeric_div() -
 *
 * Divide one numeric into another
 */
export function numeric_div(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let res: NumericData = null;
  res = numeric_div_safe(num1, num2, null);
  return NumericGetDatum(res);
}

/**
 * numeric_div_safe() -
 *
 * Internal version of numeric_div() with support for soft error reporting.
 */
export function numeric_div_safe(num1: NumericData, num2: NumericData, escontext: Node): NumericData {
  let arg1: NumericVar;
  let arg2: NumericVar;
  let result: NumericVar;
  let res: NumericData = null;
  let rscale: number = 0;
  division_by_zero: {
    arg1 = new NumericVar();
    arg2 = new NumericVar();
    result = new NumericVar();
    // Handle NaN and infinities
    if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
      if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xc000 || num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xc000) {
        return make_result(const_nan);
      }
      if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xd000) {
        if ((num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
          return make_result(const_nan); // Inf / [-]Inf
        }
        switch (numeric_sign_internal(num2)) {
          case 0:
            break division_by_zero;
          case 1:
            return make_result(const_pinf);
          case -1:
            return make_result(const_ninf);
        }
      }
      if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xf000) {
        if ((num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
          return make_result(const_nan); // -Inf / [-]Inf
        }
        switch (numeric_sign_internal(num2)) {
          case 0:
            break division_by_zero;
          case 1:
            return make_result(const_ninf);
          case -1:
            return make_result(const_pinf);
        }
      }
      // by here, num1 must be finite, so num2 is not
      // POSIX would have us return zero or minus zero if num1 is zero, and
      // otherwise throw an underflow error.  But the numeric type doesn't
      // really do underflow, so let's just return zero.
      return make_result(const_zero);
    }
    // Unpack the arguments
    init_var_from_num(num1, arg1);
    init_var_from_num(num2, arg2);
    result.$zero();
    // Select scale for division result
    rscale = select_div_scale(arg1, arg2);
    // Check for division by zero
    if (arg2.ndigits === 0 || arg2.digits$[arg2.digits] === 0) {
      break division_by_zero;
    }
    // Do the divide and return the result
    div_var(arg1, arg2, result, rscale, true, true);
    res = make_result_safe(result, escontext);
    free_var(result);
    return res;
  }
  errsave(escontext, $c, 3247, 'numeric_div_safe')?.(errcode(33816706), errmsg("division by zero"));
  return null;
}

/**
 * numeric_div_trunc() -
 *
 * Divide one numeric into another, truncating the result to an integer
 */
export function numeric_div_trunc(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let res: NumericData = null;
  // Handle NaN and infinities
  if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xc000 || num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xc000) {
      return NumericGetDatum(make_result(const_nan));
    }
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xd000) {
      if ((num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
        return NumericGetDatum(make_result(const_nan)); // Inf / [-]Inf
      }
      switch (numeric_sign_internal(num2)) {
        case 0:
          throw ereport(21, $c, 3282, 'numeric_div_trunc')(errcode(33816706), errmsg("division by zero"));
          break;
        case 1:
          return NumericGetDatum(make_result(const_pinf));
        case -1:
          return NumericGetDatum(make_result(const_ninf));
      }
    }
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xf000) {
      if ((num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
        return NumericGetDatum(make_result(const_nan)); // -Inf / [-]Inf
      }
      switch (numeric_sign_internal(num2)) {
        case 0:
          throw ereport(21, $c, 3300, 'numeric_div_trunc')(errcode(33816706), errmsg("division by zero"));
          break;
        case 1:
          return NumericGetDatum(make_result(const_ninf));
        case -1:
          return NumericGetDatum(make_result(const_pinf));
      }
    }
    // by here, num1 must be finite, so num2 is not
    // POSIX would have us return zero or minus zero if num1 is zero, and
    // otherwise throw an underflow error.  But the numeric type doesn't
    // really do underflow, so let's just return zero.
    return NumericGetDatum(make_result(const_zero));
  }
  const arg1 = new NumericVar();
  // Unpack the arguments
  init_var_from_num(num1, arg1);
  const arg2 = new NumericVar();
  init_var_from_num(num2, arg2);
  const result = new NumericVar();
  // Do the divide and return the result
  div_var(arg1, arg2, result, 0, false, true);
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

/**
 * numeric_mod() -
 *
 * Calculate the modulo of two numerics
 */
export function numeric_mod(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let res: NumericData = null;
  res = numeric_mod_safe(num1, num2, null);
  return NumericGetDatum(res);
}

/**
 * numeric_mod_safe() -
 *
 * Internal version of numeric_mod() with support for soft error reporting.
 */
export function numeric_mod_safe(num1: NumericData, num2: NumericData, escontext: Node): NumericData {
  let res: NumericData = null;
  let arg1: NumericVar;
  let arg2: NumericVar;
  let result: NumericVar;
  division_by_zero: {
    arg1 = new NumericVar();
    arg2 = new NumericVar();
    result = new NumericVar();
    // Handle NaN and infinities.  We follow POSIX fmod() on this, except that
    // POSIX treats x-is-infinite and y-is-zero identically, raising EDOM and
    // returning NaN.  We choose to throw error only for y-is-zero.
    if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
      if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xc000 || num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xc000) {
        return make_result(const_nan);
      }
      if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & -8193) === 0xd000) {
        if (numeric_sign_internal(num2) === 0) {
          break division_by_zero;
        }
        // Inf % any nonzero = NaN
        return make_result(const_nan);
      }
      // num2 must be [-]Inf; result is num1 regardless of sign of num2
      return duplicate_numeric(num1);
    }
    init_var_from_num(num1, arg1);
    init_var_from_num(num2, arg2);
    result.$zero();
    // Check for division by zero
    if (arg2.ndigits === 0 || arg2.digits$[arg2.digits] === 0) {
      break division_by_zero;
    }
    mod_var(arg1, arg2, result);
    res = make_result_safe(result, escontext);
    free_var(result);
    return res;
  }
  errsave(escontext, $c, 3412, 'numeric_mod_safe')?.(errcode(33816706), errmsg("division by zero"));
  return null;
}

/**
 * numeric_inc() -
 *
 * Increment a number by one
 */
export function numeric_inc(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let res: NumericData = null;
  // Handle NaN and infinities
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    return NumericGetDatum(duplicate_numeric(num));
  }
  const arg = new NumericVar();
  // Compute the result and return it
  init_var_from_num(num, arg);
  add_var(arg, const_one, arg);
  res = make_result(arg);
  free_var(arg);
  return NumericGetDatum(res);
}

/**
 * numeric_smaller() -
 *
 * Return the smaller of two numbers
 */
export function numeric_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  // Use cmp_numerics so that this will agree with the comparison operators,
  // particularly as regards comparisons involving NaN.
  if (cmp_numerics(num1, num2) < 0) {
    return NumericGetDatum(num1);
  } else {
    return NumericGetDatum(num2);
  }
}

/**
 * numeric_larger() -
 *
 * Return the larger of two numbers
 */
export function numeric_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  // Use cmp_numerics so that this will agree with the comparison operators,
  // particularly as regards comparisons involving NaN.
  if (cmp_numerics(num1, num2) > 0) {
    return NumericGetDatum(num1);
  } else {
    return NumericGetDatum(num2);
  }
}

// Advanced math functions

/**
 * numeric_gcd() -
 *
 * Calculate the greatest common divisor of two numerics
 */
export function numeric_gcd(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let res: NumericData = null;
  // Handle NaN and infinities: we consider the result to be NaN in all such
  // cases.
  if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    return NumericGetDatum(make_result(const_nan));
  }
  const arg1 = new NumericVar();
  // Unpack the arguments
  init_var_from_num(num1, arg1);
  const arg2 = new NumericVar();
  init_var_from_num(num2, arg2);
  const result = new NumericVar();
  // Find the GCD and return the result
  gcd_var(arg1, arg2, result);
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

/**
 * numeric_lcm() -
 *
 * Calculate the least common multiple of two numerics
 */
export function numeric_lcm(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let res: NumericData = null;
  // Handle NaN and infinities: we consider the result to be NaN in all such
  // cases.
  if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    return NumericGetDatum(make_result(const_nan));
  }
  const arg1 = new NumericVar();
  // Unpack the arguments
  init_var_from_num(num1, arg1);
  const arg2 = new NumericVar();
  init_var_from_num(num2, arg2);
  const result = new NumericVar();
  // Compute the result using lcm(x, y) = abs(x / gcd(x, y) * y), returning
  // zero if either input is zero.
  //
  // Note that the division is guaranteed to be exact, returning an integer
  // result, so the LCM is an integral multiple of both x and y.  A display
  // scale of Min(x.dscale, y.dscale) would be sufficient to represent it,
  // but as with other numeric functions, we choose to return a result whose
  // display scale is no smaller than either input.
  if (arg1.ndigits === 0 || arg2.ndigits === 0) {
    set_var_from_var(const_zero, result);
  } else {
    gcd_var(arg1, arg2, result);
    div_var(arg1, result, result, 0, false, true);
    mul_var(arg2, result, result, arg2.dscale);
    result.sign = NUMERIC_POS;
  }
  result.dscale = arg1.dscale > arg2.dscale ? arg1.dscale : arg2.dscale;
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

/**
 * numeric_fac()
 *
 * Compute factorial
 */
export function numeric_fac(fcinfo: FunctionCallInfoBaseData): Datum {
  let num: bigint = DatumGetInt64(fcinfo.args[0].value);
  let res: NumericData = null;
  if (num < 0n) {
    throw ereport(21, $c, 3619, 'numeric_fac')(errcode(50331778), errmsg("factorial of a negative number is undefined"));
  }
  if (num <= 1n) {
    res = make_result(const_one);
    return NumericGetDatum(res);
  }
  // Fail immediately if the result would overflow
  if (num > 32177n) {
    throw ereport(21, $c, 3629, 'numeric_fac')(errcode(50331778), errmsg("value overflows numeric format"));
  }
  const fact = new NumericVar();
  const result = new NumericVar();
  int64_to_numericvar(num, result);
  for (num = BigInt.asIntN(64, num - 1n); num > 1n; num--) {
    // this loop can take awhile, so allow it to be interrupted
    CHECK_FOR_INTERRUPTS();
    int64_to_numericvar(num, fact);
    mul_var(result, fact, result, 0);
  }
  res = make_result(result);
  free_var(fact);
  free_var(result);
  return NumericGetDatum(res);
}

/**
 * numeric_sqrt() -
 *
 * Compute the square root of a numeric.
 */
export function numeric_sqrt(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let res: NumericData = null;
  let sweight: number = 0;
  let rscale: number = 0;
  // Handle NaN and infinities
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    // error should match that in sqrt_var()
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xf000) {
      throw ereport(21, $c, 3679, 'numeric_sqrt')(errcode(369361026), errmsg("cannot take square root of a negative number"));
    }
    // For NAN or PINF, just duplicate the input
    return NumericGetDatum(duplicate_numeric(num));
  }
  const arg = new NumericVar();
  // Unpack the argument and determine the result scale.  We choose a scale
  // to give at least NUMERIC_MIN_SIG_DIGITS significant digits; but in any
  // case not less than the input's dscale.
  init_var_from_num(num, arg);
  const result = new NumericVar();
  // Assume the input was normalized, so arg.weight is accurate.  The result
  // then has at least sweight = floor(arg.weight * DEC_DIGITS / 2 + 1)
  // digits before the decimal point.  When DEC_DIGITS is even, we can save
  // a few cycles, since the division is exact and there is no need to round
  // towards negative infinity.
  sweight = Math.trunc(arg.weight * DEC_DIGITS / 2) + 1;
  rscale = NUMERIC_MIN_SIG_DIGITS - sweight;
  rscale = rscale > arg.dscale ? rscale : arg.dscale;
  rscale = rscale > 0 ? rscale : 0;
  rscale = rscale < 1000 ? rscale : 1000;
  // Let sqrt_var() do the calculation and return the result.
  sqrt_var(arg, result, rscale);
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

/**
 * numeric_exp() -
 *
 * Raise e to the power of x
 */
export function numeric_exp(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let res: NumericData = null;
  let rscale: number = 0;
  let val: number = 0;
  // Handle NaN and infinities
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    // Per POSIX, exp(-Inf) is zero
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xf000) {
      return NumericGetDatum(make_result(const_zero));
    }
    // For NAN or PINF, just duplicate the input
    return NumericGetDatum(duplicate_numeric(num));
  }
  const arg = new NumericVar();
  // Unpack the argument and determine the result scale.  We choose a scale
  // to give at least NUMERIC_MIN_SIG_DIGITS significant digits; but in any
  // case not less than the input's dscale.
  init_var_from_num(num, arg);
  const result = new NumericVar();
  // convert input to float8, ignoring overflow
  val = numericvar_to_double_no_overflow(arg);
  // log10(result) = num * log10(e), so this is approximately the decimal
  // weight of the result:
  val *= 0.434294481903252;
  // limit to something that won't cause integer overflow
  val = val > -2000 ? val : -2000;
  val = val < 2000 ? val : 2000;
  rscale = NUMERIC_MIN_SIG_DIGITS - Math.trunc(val);
  rscale = rscale > arg.dscale ? rscale : arg.dscale;
  rscale = rscale > 0 ? rscale : 0;
  rscale = rscale < 1000 ? rscale : 1000;
  // Let exp_var() do the calculation and return the result.
  exp_var(arg, result, rscale);
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

/**
 * numeric_ln() -
 *
 * Compute the natural logarithm of x
 */
export function numeric_ln(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let res: NumericData = null;
  let ln_dweight: number = 0;
  let rscale: number = 0;
  // Handle NaN and infinities
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xf000) {
      throw ereport(21, $c, 3817, 'numeric_ln')(errcode(352583810), errmsg("cannot take logarithm of a negative number"));
    }
    // For NAN or PINF, just duplicate the input
    return NumericGetDatum(duplicate_numeric(num));
  }
  const arg = new NumericVar();
  init_var_from_num(num, arg);
  const result = new NumericVar();
  // Estimated dweight of logarithm
  ln_dweight = estimate_ln_dweight(arg);
  rscale = NUMERIC_MIN_SIG_DIGITS - ln_dweight;
  rscale = rscale > arg.dscale ? rscale : arg.dscale;
  rscale = rscale > 0 ? rscale : 0;
  rscale = rscale < 1000 ? rscale : 1000;
  ln_var(arg, result, rscale);
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

/**
 * numeric_log() -
 *
 * Compute the logarithm of x in a given base
 */
export function numeric_log(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let res: NumericData = null;
  // Handle NaN and infinities
  if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    let sign1: number = 0;
    let sign2: number = 0;
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xc000 || num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xc000) {
      return NumericGetDatum(make_result(const_nan));
    }
    // fail on negative inputs including -Inf, as log_var would
    sign1 = numeric_sign_internal(num1);
    sign2 = numeric_sign_internal(num2);
    if (sign1 < 0 || sign2 < 0) {
      throw ereport(21, $c, 3874, 'numeric_log')(errcode(352583810), errmsg("cannot take logarithm of a negative number"));
    }
    // fail on zero inputs, as log_var would
    if (sign1 === 0 || sign2 === 0) {
      throw ereport(21, $c, 3879, 'numeric_log')(errcode(352583810), errmsg("cannot take logarithm of zero"));
    }
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xd000) {
      // log(Inf, Inf) reduces to Inf/Inf, so it's NaN
      if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xd000) {
        return NumericGetDatum(make_result(const_nan));
      }
      // log(Inf, finite-positive) is zero (we don't throw underflow)
      return NumericGetDatum(make_result(const_zero));
    }
    // log(finite-positive, Inf) is Inf
    return NumericGetDatum(make_result(const_pinf));
  }
  const arg1 = new NumericVar();
  // Initialize things
  init_var_from_num(num1, arg1);
  const arg2 = new NumericVar();
  init_var_from_num(num2, arg2);
  const result = new NumericVar();
  // Call log_var() to compute and return the result; note it handles scale
  // selection itself.
  log_var(arg1, arg2, result);
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

/**
 * numeric_power() -
 *
 * Raise x to the power of y
 */
export function numeric_power(fcinfo: FunctionCallInfoBaseData): Datum {
  const num1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const num2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let res: NumericData = null;
  let sign1: number = 0;
  let sign2: number = 0;
  const arg2 = new NumericVar();
  const arg1 = new NumericVar();
  // Handle NaN and infinities
  if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000 || (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    // We follow the POSIX spec for pow(3), which says that NaN ^ 0 = 1,
    // and 1 ^ NaN = 1, while all other cases with NaN inputs yield NaN
    // (with no error).
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xc000) {
      if (!((num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000)) {
        init_var_from_num(num2, arg2);
        if (cmp_var(arg2, const_zero) === 0) {
          return NumericGetDatum(make_result(const_one));
        }
      }
      return NumericGetDatum(make_result(const_nan));
    }
    if (num2.$m.getU16(num2.$o + 4 /* choice.n_header */) === 0xc000) {
      if (!((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000)) {
        init_var_from_num(num1, arg1);
        if (cmp_var(arg1, const_one) === 0) {
          return NumericGetDatum(make_result(const_one));
        }
      }
      return NumericGetDatum(make_result(const_nan));
    }
    // At least one input is infinite, but error rules still apply
    sign1 = numeric_sign_internal(num1);
    sign2 = numeric_sign_internal(num2);
    if (sign1 === 0 && sign2 < 0) {
      throw ereport(21, $c, 3967, 'numeric_power')(errcode(369361026), errmsg("zero raised to a negative power is undefined"));
    }
    if (sign1 < 0 && !numeric_is_integral(num2)) {
      throw ereport(21, $c, 3971, 'numeric_power')(errcode(369361026), errmsg("a negative number raised to a non-integer power yields a complex result"));
    }
    // POSIX gives this series of rules for pow(3) with infinite inputs:
    //
    // For any value of y, if x is +1, 1.0 shall be returned.
    if (!((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000)) {
      init_var_from_num(num1, arg1);
      if (cmp_var(arg1, const_one) === 0) {
        return NumericGetDatum(make_result(const_one));
      }
    }
    // For any value of x, if y is [-]0, 1.0 shall be returned.
    if (sign2 === 0) {
      return NumericGetDatum(make_result(const_one));
    }
    // For any odd integer value of y > 0, if x is [-]0, [-]0 shall be
    // returned.  For y > 0 and not an odd integer, if x is [-]0, +0 shall
    // be returned.  (Since we don't deal in minus zero, we need not
    // distinguish these two cases.)
    if (sign1 === 0 && sign2 > 0) {
      return NumericGetDatum(make_result(const_zero));
    }
    // If x is -1, and y is [-]Inf, 1.0 shall be returned.
    //
    // For |x| < 1, if y is -Inf, +Inf shall be returned.
    //
    // For |x| > 1, if y is -Inf, +0 shall be returned.
    //
    // For |x| < 1, if y is +Inf, +0 shall be returned.
    //
    // For |x| > 1, if y is +Inf, +Inf shall be returned.
    if ((num2.$m.getU16(num2.$o + 4 /* choice.n_header */) & -8193) === 0xd000) {
      let abs_x_gt_one: boolean = false;
      if ((num1.$m.getU16(num1.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
        abs_x_gt_one = true; // x is either Inf or -Inf
      } else {
        init_var_from_num(num1, arg1);
        if (cmp_var(arg1, const_minus_one) === 0) {
          return NumericGetDatum(make_result(const_one));
        }
        arg1.sign = NUMERIC_POS; // now arg1 = abs(x)
        abs_x_gt_one = cmp_var(arg1, const_one) > 0;
      }
      if (abs_x_gt_one === sign2 > 0) {
        return NumericGetDatum(make_result(const_pinf));
      } else {
        return NumericGetDatum(make_result(const_zero));
      }
    }
    // For y < 0, if x is +Inf, +0 shall be returned.
    //
    // For y > 0, if x is +Inf, +Inf shall be returned.
    if (num1.$m.getU16(num1.$o + 4 /* choice.n_header */) === 0xd000) {
      if (sign2 > 0) {
        return NumericGetDatum(make_result(const_pinf));
      } else {
        return NumericGetDatum(make_result(const_zero));
      }
    }
    // For y an odd integer < 0, if x is -Inf, -0 shall be returned.  For
    // y < 0 and not an odd integer, if x is -Inf, +0 shall be returned.
    // (Again, we need not distinguish these two cases.)
    if (sign2 < 0) {
      return NumericGetDatum(make_result(const_zero));
    }
    // For y an odd integer > 0, if x is -Inf, -Inf shall be returned. For
    // y > 0 and not an odd integer, if x is -Inf, +Inf shall be returned.
    init_var_from_num(num2, arg2);
    if (arg2.ndigits > 0 && arg2.ndigits === arg2.weight + 1 && (arg2.digits$[arg2.digits + (arg2.ndigits - 1)] & 1) !== 0) {
      return NumericGetDatum(make_result(const_ninf));
    } else {
      return NumericGetDatum(make_result(const_pinf));
    }
  }
  // The SQL spec requires that we emit a particular SQLSTATE error code for
  // certain error conditions.  Specifically, we don't return a
  // divide-by-zero error code for 0 ^ -1.  Raising a negative number to a
  // non-integer power must produce the same error code, but that case is
  // handled in power_var().
  sign1 = numeric_sign_internal(num1);
  sign2 = numeric_sign_internal(num2);
  if (sign1 === 0 && sign2 < 0) {
    throw ereport(21, $c, 4079, 'numeric_power')(errcode(369361026), errmsg("zero raised to a negative power is undefined"));
  }
  const result = new NumericVar();
  // Initialize things
  init_var_from_num(num1, arg1);
  init_var_from_num(num2, arg2);
  // Call power_var() to compute and return the result; note it handles
  // scale selection itself.
  power_var(arg1, arg2, result);
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

/**
 * numeric_scale() -
 *
 * Returns the scale, i.e. the count of decimal digits in the fractional part
 */
export function numeric_scale(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int32GetDatum((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (num.$m.getU16(num.$o + 4 /* choice.n_short.n_header */) & 0x1f80) >> 7 : num.$m.getU16(num.$o + 4 /* choice.n_long.n_sign_dscale */) & 0x3fff);
}

/** Calculate minimum scale for value. */
export function get_min_scale(var_: NumericVar): number {
  let min_scale: number = 0;
  let last_digit_pos: number = 0;
  // Ordinarily, the input value will be "stripped" so that the last
  // NumericDigit is nonzero.  But we don't want to get into an infinite
  // loop if it isn't, so explicitly find the last nonzero digit.
  last_digit_pos = var_.ndigits - 1;
  while (last_digit_pos >= 0 && var_.digits$[var_.digits + last_digit_pos] === 0) {
    last_digit_pos--;
  }
  if (last_digit_pos >= 0) {
    // compute min_scale assuming that last ndigit has no zeroes
    min_scale = (last_digit_pos - var_.weight) * DEC_DIGITS;
    // We could get a negative result if there are no digits after the
    // decimal point.  In this case the min_scale must be zero.
    if (min_scale > 0) {
      // Reduce min_scale if trailing digit(s) in last NumericDigit are
      // zero.
      let last_digit: number = var_.digits$[var_.digits + last_digit_pos];
      while (last_digit % 10 === 0) {
        min_scale--;
        last_digit = toInt16(Math.trunc(last_digit / 10));
      }
    } else {
      min_scale = 0;
    }
  } else {
    min_scale = 0; // result if input is zero
  }
  return min_scale;
}

/** Returns minimum scale required to represent supplied value without loss. */
export function numeric_min_scale(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let min_scale: number = 0;
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    fcinfo.isnull = true;
    return 0;
  }
  const arg = new NumericVar();
  init_var_from_num(num, arg);
  min_scale = get_min_scale(arg);
  free_var(arg);
  return Int32GetDatum(min_scale);
}

/** Reduce scale of numeric value to represent supplied value without loss. */
export function numeric_trim_scale(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let res: NumericData = null;
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    return NumericGetDatum(duplicate_numeric(num));
  }
  const result = new NumericVar();
  init_var_from_num(num, result);
  result.dscale = get_min_scale(result);
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

/** Return a random numeric value in the range [rmin, rmax]. */
export function random_numeric(state_: pg_prng_state, rmin: NumericData, rmax: NumericData): NumericData {
  let res: NumericData = null;
  // Range bounds must not be NaN/infinity
  if ((rmin.$m.getU16(rmin.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (rmin.$m.getU16(rmin.$o + 4 /* choice.n_header */) === 0xc000) {
      throw ereport(21, $c, 4226, 'random_numeric')(errcode(50856066), errmsg("lower bound cannot be NaN"));
    } else {
      throw ereport(21, $c, 4230, 'random_numeric')(errcode(50856066), errmsg("lower bound cannot be infinity"));
    }
  }
  if ((rmax.$m.getU16(rmax.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (rmax.$m.getU16(rmax.$o + 4 /* choice.n_header */) === 0xc000) {
      throw ereport(21, $c, 4237, 'random_numeric')(errcode(50856066), errmsg("upper bound cannot be NaN"));
    } else {
      throw ereport(21, $c, 4241, 'random_numeric')(errcode(50856066), errmsg("upper bound cannot be infinity"));
    }
  }
  const rmin_var = new NumericVar();
  // Return a random value in the range [rmin, rmax]
  init_var_from_num(rmin, rmin_var);
  const rmax_var = new NumericVar();
  init_var_from_num(rmax, rmax_var);
  const result = new NumericVar();
  random_var(state_, rmin_var, rmax_var, result);
  res = make_result(result);
  free_var(result);
  return res;
}

/** Type conversion functions */
export function int64_to_numeric(val: bigint): NumericData {
  const quick = shortQuotient(val, 0);
  if (quick !== null) {
    return NumericData.of(quick);
  }
  let res: NumericData = null;
  const result = new NumericVar();
  int64_to_numericvar(val, result);
  res = make_result(result);
  free_var(result);
  return res;
}

/**
 * Convert val1/(10**log10val2) to numeric.  This is much faster than normal
 * numeric division.
 */
let int64_div_fast_to_numeric$pow10: Arr<number> = new Int32Array([1, 10, 100, 1000]);

export function int64_div_fast_to_numeric(val1: bigint, log10val2: number): NumericData {
  const quick = shortQuotient(val1, log10val2);
  if (quick !== null) {
    return NumericData.of(quick);
  }
  let $b: bigint;
  let res: NumericData = null;
  let rscale: number = 0;
  let w: number = 0;
  let m: number = 0;
  const result = new NumericVar();
  // result scale
  rscale = log10val2 < 0 ? 0 : log10val2;
  // how much to decrease the weight by
  w = Math.trunc(log10val2 / DEC_DIGITS);
  // how much is left to divide by
  m = log10val2 % DEC_DIGITS;
  if (m < 0) {
    m += DEC_DIGITS;
    w--;
  }
  // If there is anything left to divide by (10^m with 0 < m < DEC_DIGITS),
  // multiply the dividend by 10^(DEC_DIGITS - m), and shift the weight by
  // one more.
  if (m > 0) {
    const factor: bigint = BigInt(int64_div_fast_to_numeric$pow10[DEC_DIGITS - m]);
    let new_val1: bigint = 0n;
    if (($b = val1 * factor) !== (new_val1 = BigInt.asIntN(64, $b))) {
      // do the multiplication using 128-bit integers
      const tmp = [0n];
      tmp[0] = int64_to_int128(0n);
      int128_add_int64_mul_int64(tmp, val1, factor);
      int128_to_numericvar(tmp[0], result);
    } else {
      int64_to_numericvar(new_val1, result);
    }
    w++;
  } else {
    int64_to_numericvar(val1, result);
  }
  result.weight -= w;
  result.dscale = rscale;
  res = make_result(result);
  free_var(result);
  return res;
}

export function int4_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: number = DatumGetInt32(fcinfo.args[0].value);
  return NumericGetDatum(int64_to_numeric(BigInt(val)));
}

/** Internal version of numeric_int4() with support for soft error reporting. */
export function numeric_int4_safe(num: NumericData, escontext: Node): number {
  const quick = shortInteger(num);
  if (quick >= -0x80000000 && quick <= 0x7fffffff) {
    return quick;
  }
  const result = [0];
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xc000) {
      errsave(escontext, $c, 4383, 'numeric_int4_safe')?.(errcode(1088), errmsg("cannot convert NaN to %s", "integer"));
      return 0;
    } else {
      errsave(escontext, $c, 4387, 'numeric_int4_safe')?.(errcode(1088), errmsg("cannot convert infinity to %s", "integer"));
      return 0;
    }
  }
  const x = new NumericVar();
  // Convert to variable format, then convert to int4
  init_var_from_num(num, x);
  if (!numericvar_to_int32(x, result)) {
    errsave(escontext, $c, 4396, 'numeric_int4_safe')?.(errcode(50331778), errmsg("integer out of range"));
    return 0;
  }
  return result[0];
}

export function numeric_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let result: number = 0;
  result = numeric_int4_safe(num, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int32GetDatum(result);
}

/**
 * Given a NumericVar, convert it to an int32. If the NumericVar
 * exceeds the range of an int32, false is returned, otherwise true is returned.
 * The input NumericVar is *not* free'd.
 */
export function numericvar_to_int32(var_: NumericVar, result: Arr<number>): boolean {
  const val = [0n];
  if (!numericvar_to_int64(var_, val)) {
    return false;
  }
  if (val[0] < -2147483648n || val[0] > 2147483647n) {
    return false;
  }
  // Down-convert to int4
  result[0] = Number(BigInt.asIntN(32, val[0]));
  return true;
}

export function int8_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: bigint = DatumGetInt64(fcinfo.args[0].value);
  return NumericGetDatum(int64_to_numeric(val));
}

/** Internal version of numeric_int8() with support for soft error reporting. */
export function numeric_int8_safe(num: NumericData, escontext: Node): bigint {
  const quick = shortInteger(num);
  if (!Number.isNaN(quick)) {
    return BigInt(quick);
  }
  const result = [0n];
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xc000) {
      errsave(escontext, $c, 4459, 'numeric_int8_safe')?.(errcode(1088), errmsg("cannot convert NaN to %s", "bigint"));
      return 0n;
    } else {
      errsave(escontext, $c, 4463, 'numeric_int8_safe')?.(errcode(1088), errmsg("cannot convert infinity to %s", "bigint"));
      return 0n;
    }
  }
  const x = new NumericVar();
  // Convert to variable format, then convert to int8
  init_var_from_num(num, x);
  if (!numericvar_to_int64(x, result)) {
    errsave(escontext, $c, 4472, 'numeric_int8_safe')?.(errcode(50331778), errmsg("bigint out of range"));
    return 0n;
  }
  return result[0];
}

export function numeric_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let result: bigint = 0n;
  result = numeric_int8_safe(num, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int64GetDatum(result);
}

export function int2_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: number = DatumGetInt16(fcinfo.args[0].value);
  return NumericGetDatum(int64_to_numeric(BigInt(val)));
}

export function numeric_int2(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const val = [0n];
  let result: number = 0;
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xc000) {
      errsave(fcinfo.context, $c, 4514, 'numeric_int2')?.(errcode(1088), errmsg("cannot convert NaN to %s", "smallint"));
      return 0;
    } else {
      errsave(fcinfo.context, $c, 4518, 'numeric_int2')?.(errcode(1088), errmsg("cannot convert infinity to %s", "smallint"));
      return 0;
    }
  }
  const x = new NumericVar();
  // Convert to variable format and thence to int8
  init_var_from_num(num, x);
  if (!numericvar_to_int64(x, val)) {
    errsave(fcinfo.context, $c, 4527, 'numeric_int2')?.(errcode(50331778), errmsg("smallint out of range"));
    return 0;
  }
  if (val[0] < -32768n || val[0] > 32767n) {
    errsave(fcinfo.context, $c, 4532, 'numeric_int2')?.(errcode(50331778), errmsg("smallint out of range"));
    return 0;
  }
  // Down-convert to int2
  result = Number(BigInt.asIntN(16, val[0]));
  return Int16GetDatum(result);
}

export function float8_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: number = DatumGetFloat8(fcinfo.args[0].value);
  let res: NumericData = null;
  const endptr = [null] as Arr<Ptr>;
  if (Number.isNaN(val)) {
    return NumericGetDatum(make_result(const_nan));
  }
  if (isinf(val)) {
    if (val < 0) {
      return NumericGetDatum(make_result(const_ninf));
    } else {
      return NumericGetDatum(make_result(const_pinf));
    }
  }
  const buf = newBytes(115);
  pg_snprintf(buf, 115, "%.*g", DBL_DIG, val);
  const result = new NumericVar();
  // Assume we need not worry about leading/trailing spaces
  if (!set_var_from_str(buf, buf, result, endptr, fcinfo.context)) {
    fcinfo.isnull = true;
    return 0;
  }
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

export function numeric_float8(fcinfo: FunctionCallInfoBaseData): Datum {
  const quick = shortDouble(DatumGetNumeric(fcinfo.args[0].value));
  if (!Number.isNaN(quick)) {
    return Float8GetDatum(quick);
  }
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let tmp: Ptr = null;
  const result: Datum[] = [0];
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xd000) {
      return Float8GetDatum(get_float8_infinity());
    } else if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xf000) {
      return Float8GetDatum(-get_float8_infinity());
    } else {
      return Float8GetDatum(get_float8_nan());
    }
  }
  tmp = DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(num)));
  if (!DirectInputFunctionCallSafe(float8in, tmp, InvalidOid, -1, fcinfo.context, result)) {
    pfree(tmp);
    fcinfo.isnull = true;
    return 0;
  }
  return result[0];
}

/**
 * Convert numeric to float8; if out of range, return +/- HUGE_VAL
 *
 * (internal helper function, not directly callable from SQL)
 */
export function numeric_float8_no_overflow(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let val: number = 0;
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xd000) {
      val = HUGE_VAL;
    } else if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xf000) {
      val = -HUGE_VAL;
    } else {
      val = get_float8_nan();
    }
  } else {
    const x = new NumericVar();
    init_var_from_num(num, x);
    val = numericvar_to_double_no_overflow(x);
  }
  return Float8GetDatum(val);
}

export function float4_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: number = DatumGetFloat4(fcinfo.args[0].value);
  let res: NumericData = null;
  const endptr = [null] as Arr<Ptr>;
  if (Number.isNaN(val)) {
    return NumericGetDatum(make_result(const_nan));
  }
  if (isinf(val)) {
    if (val < Math.fround(0)) {
      return NumericGetDatum(make_result(const_ninf));
    } else {
      return NumericGetDatum(make_result(const_pinf));
    }
  }
  const buf = newBytes(106);
  pg_snprintf(buf, 106, "%.*g", FLT_DIG, val);
  const result = new NumericVar();
  // Assume we need not worry about leading/trailing spaces
  if (!set_var_from_str(buf, buf, result, endptr, fcinfo.context)) {
    fcinfo.isnull = true;
    return 0;
  }
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

export function numeric_float4(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  let tmp: Ptr = null;
  const result: Datum[] = [0];
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xd000) {
      return Float4GetDatum(get_float4_infinity());
    } else if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xf000) {
      return Float4GetDatum(-get_float4_infinity());
    } else {
      return Float4GetDatum(get_float4_nan());
    }
  }
  tmp = DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(num)));
  if (!DirectInputFunctionCallSafe(float4in, tmp, InvalidOid, -1, fcinfo.context, result)) {
    pfree(tmp);
    fcinfo.isnull = true;
    return 0;
  }
  pfree(tmp);
  return result[0];
}

export function numeric_pg_lsn(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const result = scalarBox("u64", 0n);
  if ((num.$m.getU16(num.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xc000) {
      throw ereport(21, $c, 4723, 'numeric_pg_lsn')(errcode(1088), errmsg("cannot convert NaN to %s", "pg_lsn"));
    } else {
      throw ereport(21, $c, 4727, 'numeric_pg_lsn')(errcode(1088), errmsg("cannot convert infinity to %s", "pg_lsn"));
    }
  }
  const x = new NumericVar();
  // Convert to variable format and thence to pg_lsn
  init_var_from_num(num, x);
  if (!numericvar_to_uint64(x, result)) {
    throw ereport(21, $c, 4736, 'numeric_pg_lsn')(errcode(50856066), errmsg("pg_lsn out of range"));
  }
  return UInt64GetDatum(result[0]);
}

// Aggregate functions
//
// The transition datatype for all these aggregates is declared as INTERNAL.
// Actually, it's a pointer to a NumericAggState allocated in the aggregate
// context.  The digit buffers for the NumericVars will be there too.
//
// For integer inputs, some aggregates use special-purpose 64-bit or 128-bit
// integer based transition datatypes to speed up calculations.

// if true, calculate sumX2

// context we're calculating in

// count of processed numbers

// sum of processed numbers

// sum of squares of processed numbers

// maximum scale seen so far

// number of values seen with maximum scale

// These counts are *not* included in N!  Use NA_TOTAL_COUNT() as needed

// count of NaN values

// count of +Inf values

// count of -Inf values

/**
 * Prepare state data for a numeric aggregate function that needs to compute
 * sum, count and optionally sum of squares of the input.
 */
export function makeNumericAggState(fcinfo: FunctionCallInfoBaseData, calcSumX2: boolean): NumericAggState {
  let state_: NumericAggState = null;
  const agg_context = [null] as Arr<MemoryContextData>;
  let old_context: MemoryContextData = null;
  if (AggCheckCallContext(fcinfo, agg_context) === 0) {
    throw elog(21, $c, 4788, 'makeNumericAggState')("aggregate function called in non-aggregate context");
  }
  old_context = MemoryContextSwitchTo(agg_context[0]);
  state_ = new NumericAggState();
  state_.calcSumX2 = calcSumX2;
  state_.agg_context = agg_context[0];
  MemoryContextSwitchTo(old_context);
  return state_;
}

/**
 * Like makeNumericAggState(), but allocate the state in the current memory
 * context.
 */
export function makeNumericAggStateCurrentContext(calcSumX2: boolean): NumericAggState {
  let state_: NumericAggState = null;
  state_ = new NumericAggState();
  state_.calcSumX2 = calcSumX2;
  state_.agg_context = CurrentMemoryContext;
  return state_;
}

/** Accumulate a new input value for numeric aggregate functions. */
export function do_numeric_accum(state_: NumericAggState, newval: NumericData): void {
  const h = newval.$m.getU16(newval.$o + 4);
  if (!state_.calcSumX2 && (h & 0xc000) !== 0xc000 && addToSum(state_.sumX, newval)) {
    const scale = scaleOf(h);
    if (scale > state_.maxScale) {
      state_.maxScale = scale;
      state_.maxScaleCount = 1;
    } else if (scale === state_.maxScale) {
      state_.maxScaleCount++;
    }
    state_.N++;
    return;
  }
  let old_context: MemoryContextData = null;
  // Count NaN/infinity inputs separately from all else
  if ((newval.$m.getU16(newval.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (newval.$m.getU16(newval.$o + 4 /* choice.n_header */) === 0xd000) {
      state_.pInfcount++;
    } else if (newval.$m.getU16(newval.$o + 4 /* choice.n_header */) === 0xf000) {
      state_.nInfcount++;
    } else {
      state_.NaNcount++;
    }
    return;
  }
  const X = new NumericVar();
  // load processed number in short-lived context
  init_var_from_num(newval, X);
  // Track the highest input dscale that we've seen, to support inverse
  // transitions (see do_numeric_discard).
  if (X.dscale > state_.maxScale) {
    state_.maxScale = X.dscale;
    state_.maxScaleCount = 1;
  } else if (X.dscale === state_.maxScale) {
    state_.maxScaleCount++;
  }
  const X2 = new NumericVar();
  // if we need X^2, calculate that in short-lived context
  if (state_.calcSumX2) {
    X2.$zero();
    mul_var(X, X, X2, X.dscale * 2);
  }
  // The rest of this needs to work in the aggregate context
  old_context = MemoryContextSwitchTo(state_.agg_context);
  state_.N++;
  // Accumulate sums
  accum_sum_add(state_.sumX, X);
  if (state_.calcSumX2) {
    accum_sum_add(state_.sumX2, X2);
  }
  MemoryContextSwitchTo(old_context);
}

/**
 * Attempt to remove an input value from the aggregated state.
 *
 * If the value cannot be removed then the function will return false; the
 * possible reasons for failing are described below.
 *
 * If we aggregate the values 1.01 and 2 then the result will be 3.01.
 * If we are then asked to un-aggregate the 1.01 then we must fail as we
 * won't be able to tell what the new aggregated value's dscale should be.
 * We don't want to return 2.00 (dscale = 2), since the sum's dscale would
 * have been zero if we'd really aggregated only 2.
 *
 * Note: alternatively, we could count the number of inputs with each possible
 * dscale (up to some sane limit).  Not yet clear if it's worth the trouble.
 */
export function do_numeric_discard(state_: NumericAggState, newval: NumericData): boolean {
  let old_context: MemoryContextData = null;
  // Count NaN/infinity inputs separately from all else
  if ((newval.$m.getU16(newval.$o + 4 /* choice.n_header */) & 0xc000) === 0xc000) {
    if (newval.$m.getU16(newval.$o + 4 /* choice.n_header */) === 0xd000) {
      state_.pInfcount--;
    } else if (newval.$m.getU16(newval.$o + 4 /* choice.n_header */) === 0xf000) {
      state_.nInfcount--;
    } else {
      state_.NaNcount--;
    }
    return true;
  }
  const X = new NumericVar();
  // load processed number in short-lived context
  init_var_from_num(newval, X);
  // state->sumX's dscale is the maximum dscale of any of the inputs.
  // Removing the last input with that dscale would require us to recompute
  // the maximum dscale of the *remaining* inputs, which we cannot do unless
  // no more non-NaN inputs remain at all.  So we report a failure instead,
  // and force the aggregation to be redone from scratch.
  if (X.dscale === state_.maxScale) {
    if (state_.maxScaleCount > 1 || state_.maxScale === 0) {
      // Some remaining inputs have same dscale, or dscale hasn't gotten
      // above zero anyway
      state_.maxScaleCount--;
    } else if (state_.N === 1) {
      // No remaining non-NaN inputs at all, so reset maxScale
      state_.maxScale = 0;
      state_.maxScaleCount = 0;
    } else {
      // Correct new maxScale is uncertain, must fail
      return false;
    }
  }
  const X2 = new NumericVar();
  // if we need X^2, calculate that in short-lived context
  if (state_.calcSumX2) {
    X2.$zero();
    mul_var(X, X, X2, X.dscale * 2);
  }
  // The rest of this needs to work in the aggregate context
  old_context = MemoryContextSwitchTo(state_.agg_context);
  if ((state_.N--) > 1) {
    // Negate X, to subtract it from the sum
    X.sign = X.sign === NUMERIC_POS ? NUMERIC_NEG : NUMERIC_POS;
    accum_sum_add(state_.sumX, X);
    if (state_.calcSumX2) {
      // Negate X^2. X^2 is always positive
      X2.sign = NUMERIC_NEG;
      accum_sum_add(state_.sumX2, X2);
    }
  } else {
    // Zero the sums
    accum_sum_reset(state_.sumX);
    if (state_.calcSumX2) {
      accum_sum_reset(state_.sumX2);
    }
  }
  MemoryContextSwitchTo(old_context);
  return true;
}

/** Generic transition function for numeric aggregates that require sumX2. */
export function numeric_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Create the state data on the first call
  if (state_ === null) {
    state_ = makeNumericAggState(fcinfo, true);
  }
  if (!fcinfo.args[1].isnull) {
    do_numeric_accum(state_, DatumGetNumeric(fcinfo.args[1].value));
  }
  return state_ ?? 0;
}

/** Generic combine function for numeric aggregates which require sumX2 */
export function numeric_combine(fcinfo: FunctionCallInfoBaseData): Datum {
  let state1: NumericAggState = null;
  let state2: NumericAggState = null;
  const agg_context = [null] as Arr<MemoryContextData>;
  let old_context: MemoryContextData = null;
  if (AggCheckCallContext(fcinfo, agg_context) === 0) {
    throw elog(21, $c, 5012, 'numeric_combine')("aggregate function called in non-aggregate context");
  }
  state1 = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  state2 = fcinfo.args[1].isnull ? null : DatumGetPointer(fcinfo.args[1].value);
  if (state2 === null) {
    // NULL state2 is easy, just return state1, which we know is already
    // in the agg_context
    if (state1 === null) {
      fcinfo.isnull = true;
      return 0;
    }
    return state1 ?? 0;
  }
  // manually copy all fields from state2 to state1
  if (state1 === null) {
    old_context = MemoryContextSwitchTo(agg_context[0]);
    state1 = makeNumericAggStateCurrentContext(true);
    state1.N = state2.N;
    state1.NaNcount = state2.NaNcount;
    state1.pInfcount = state2.pInfcount;
    state1.nInfcount = state2.nInfcount;
    state1.maxScale = state2.maxScale;
    state1.maxScaleCount = state2.maxScaleCount;
    accum_sum_copy(state1.sumX, state2.sumX);
    accum_sum_copy(state1.sumX2, state2.sumX2);
    MemoryContextSwitchTo(old_context);
    return state1 ?? 0;
  }
  state1.N += state2.N;
  state1.NaNcount += state2.NaNcount;
  state1.pInfcount += state2.pInfcount;
  state1.nInfcount += state2.nInfcount;
  if (state2.N > 0) {
    // These are currently only needed for moving aggregates, but let's do
    // the right thing anyway...
    if (state2.maxScale > state1.maxScale) {
      state1.maxScale = state2.maxScale;
      state1.maxScaleCount = state2.maxScaleCount;
    } else if (state2.maxScale === state1.maxScale) {
      state1.maxScaleCount += state2.maxScaleCount;
    }
    // The rest of this needs to work in the aggregate context
    old_context = MemoryContextSwitchTo(agg_context[0]);
    // Accumulate sums
    accum_sum_combine(state1.sumX, state2.sumX);
    accum_sum_combine(state1.sumX2, state2.sumX2);
    MemoryContextSwitchTo(old_context);
  }
  return state1 ?? 0;
}

/** Generic transition function for numeric aggregates that don't require sumX2. */
export function numeric_avg_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Create the state data on the first call
  if (state_ === null) {
    state_ = makeNumericAggState(fcinfo, false);
  }
  if (!fcinfo.args[1].isnull) {
    do_numeric_accum(state_, DatumGetNumeric(fcinfo.args[1].value));
  }
  return state_ ?? 0;
}

/** Combine function for numeric aggregates which don't require sumX2 */
export function numeric_avg_combine(fcinfo: FunctionCallInfoBaseData): Datum {
  let state1: NumericAggState = null;
  let state2: NumericAggState = null;
  const agg_context = [null] as Arr<MemoryContextData>;
  let old_context: MemoryContextData = null;
  if (AggCheckCallContext(fcinfo, agg_context) === 0) {
    throw elog(21, $c, 5112, 'numeric_avg_combine')("aggregate function called in non-aggregate context");
  }
  state1 = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  state2 = fcinfo.args[1].isnull ? null : DatumGetPointer(fcinfo.args[1].value);
  if (state2 === null) {
    // NULL state2 is easy, just return state1, which we know is already
    // in the agg_context
    if (state1 === null) {
      fcinfo.isnull = true;
      return 0;
    }
    return state1 ?? 0;
  }
  // manually copy all fields from state2 to state1
  if (state1 === null) {
    old_context = MemoryContextSwitchTo(agg_context[0]);
    state1 = makeNumericAggStateCurrentContext(false);
    state1.N = state2.N;
    state1.NaNcount = state2.NaNcount;
    state1.pInfcount = state2.pInfcount;
    state1.nInfcount = state2.nInfcount;
    state1.maxScale = state2.maxScale;
    state1.maxScaleCount = state2.maxScaleCount;
    accum_sum_copy(state1.sumX, state2.sumX);
    MemoryContextSwitchTo(old_context);
    return state1 ?? 0;
  }
  state1.N += state2.N;
  state1.NaNcount += state2.NaNcount;
  state1.pInfcount += state2.pInfcount;
  state1.nInfcount += state2.nInfcount;
  if (state2.N > 0) {
    // These are currently only needed for moving aggregates, but let's do
    // the right thing anyway...
    if (state2.maxScale > state1.maxScale) {
      state1.maxScale = state2.maxScale;
      state1.maxScaleCount = state2.maxScaleCount;
    } else if (state2.maxScale === state1.maxScale) {
      state1.maxScaleCount += state2.maxScaleCount;
    }
    // The rest of this needs to work in the aggregate context
    old_context = MemoryContextSwitchTo(agg_context[0]);
    // Accumulate sums
    accum_sum_combine(state1.sumX, state2.sumX);
    MemoryContextSwitchTo(old_context);
  }
  return state1 ?? 0;
}

/**
 * numeric_avg_serialize
 *   Serialize NumericAggState for numeric aggregates that don't require
 *   sumX2.
 */
export function numeric_avg_serialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  let result: Ptr = null;
  // Ensure we disallow calling when not in aggregate context
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 5193, 'numeric_avg_serialize')("aggregate function called in non-aggregate context");
  }
  state_ = DatumGetPointer(fcinfo.args[0].value);
  const tmp_var = new NumericVar();
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  // N
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.N)));
  // sumX
  accum_sum_final(state_.sumX, tmp_var);
  numericvar_serialize(buf, tmp_var);
  // maxScale
  pq_sendint32(buf, state_.maxScale >>> 0);
  // maxScaleCount
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.maxScaleCount)));
  // NaNcount
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.NaNcount)));
  // pInfcount
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.pInfcount)));
  // nInfcount
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.nInfcount)));
  result = pq_endtypsend(buf);
  free_var(tmp_var);
  return result ?? 0;
}

/**
 * numeric_avg_deserialize
 *   Deserialize bytea into NumericAggState for numeric aggregates that
 *   don't require sumX2.
 */
export function numeric_avg_deserialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let sstate: Ptr = null;
  let result: NumericAggState = null;
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 5244, 'numeric_avg_deserialize')("aggregate function called in non-aggregate context");
  }
  sstate = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const tmp_var = new NumericVar();
  const buf = new StringInfoData();
  // Initialize a StringInfo so that we can "receive" it using the standard
  // recv-function infrastructure.
  initReadOnlyStringInfo(buf, VARDATA_ANY(sstate), VARSIZE_ANY_EXHDR(sstate) | 0);
  result = makeNumericAggStateCurrentContext(false);
  // N
  result.N = Number(pq_getmsgint64(buf));
  // sumX
  numericvar_deserialize(buf, tmp_var);
  accum_sum_add(result.sumX, tmp_var);
  // maxScale
  result.maxScale = pq_getmsgint(buf, 4) | 0;
  // maxScaleCount
  result.maxScaleCount = Number(pq_getmsgint64(buf));
  // NaNcount
  result.NaNcount = Number(pq_getmsgint64(buf));
  // pInfcount
  result.pInfcount = Number(pq_getmsgint64(buf));
  // nInfcount
  result.nInfcount = Number(pq_getmsgint64(buf));
  pq_getmsgend(buf);
  free_var(tmp_var);
  return result ?? 0;
}

/**
 * numeric_serialize
 *   Serialization function for NumericAggState for numeric aggregates that
 *   require sumX2.
 */
export function numeric_serialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  let result: Ptr = null;
  // Ensure we disallow calling when not in aggregate context
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 5303, 'numeric_serialize')("aggregate function called in non-aggregate context");
  }
  state_ = DatumGetPointer(fcinfo.args[0].value);
  const tmp_var = new NumericVar();
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  // N
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.N)));
  // sumX
  accum_sum_final(state_.sumX, tmp_var);
  numericvar_serialize(buf, tmp_var);
  // sumX2
  accum_sum_final(state_.sumX2, tmp_var);
  numericvar_serialize(buf, tmp_var);
  // maxScale
  pq_sendint32(buf, state_.maxScale >>> 0);
  // maxScaleCount
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.maxScaleCount)));
  // NaNcount
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.NaNcount)));
  // pInfcount
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.pInfcount)));
  // nInfcount
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.nInfcount)));
  result = pq_endtypsend(buf);
  free_var(tmp_var);
  return result ?? 0;
}

/**
 * numeric_deserialize
 *   Deserialization function for NumericAggState for numeric aggregates that
 *   require sumX2.
 */
export function numeric_deserialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let sstate: Ptr = null;
  let result: NumericAggState = null;
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 5358, 'numeric_deserialize')("aggregate function called in non-aggregate context");
  }
  sstate = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const tmp_var = new NumericVar();
  const buf = new StringInfoData();
  // Initialize a StringInfo so that we can "receive" it using the standard
  // recv-function infrastructure.
  initReadOnlyStringInfo(buf, VARDATA_ANY(sstate), VARSIZE_ANY_EXHDR(sstate) | 0);
  result = makeNumericAggStateCurrentContext(true);
  // N
  result.N = Number(pq_getmsgint64(buf));
  // sumX
  numericvar_deserialize(buf, tmp_var);
  accum_sum_add(result.sumX, tmp_var);
  // sumX2
  numericvar_deserialize(buf, tmp_var);
  accum_sum_add(result.sumX2, tmp_var);
  // maxScale
  result.maxScale = pq_getmsgint(buf, 4) | 0;
  // maxScaleCount
  result.maxScaleCount = Number(pq_getmsgint64(buf));
  // NaNcount
  result.NaNcount = Number(pq_getmsgint64(buf));
  // pInfcount
  result.pInfcount = Number(pq_getmsgint64(buf));
  // nInfcount
  result.nInfcount = Number(pq_getmsgint64(buf));
  pq_getmsgend(buf);
  free_var(tmp_var);
  return result ?? 0;
}

/**
 * Generic inverse transition function for numeric aggregates
 * (with or without requirement for X^2).
 */
export function numeric_accum_inv(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Should not get here with no state
  if (state_ === null) {
    throw elog(21, $c, 5419, 'numeric_accum_inv')("numeric_accum_inv called with NULL state");
  }
  if (!fcinfo.args[1].isnull) {
    // If we fail to perform the inverse transition, return NULL
    if (!do_numeric_discard(state_, DatumGetNumeric(fcinfo.args[1].value))) {
      fcinfo.isnull = true;
      return 0;
    }
  }
  return state_ ?? 0;
}

// Integer data types in general use Numeric accumulators to share code and
// avoid risk of overflow.  However for performance reasons optimized
// special-purpose accumulator routines are used when possible:
//
// For 16-bit and 32-bit inputs, N and sum(X) fit into 64-bit, so 64-bit
// accumulators are used for SUM and AVG of these data types.
//
// For 16-bit and 32-bit inputs, sum(X^2) fits into 128-bit, so 128-bit
// accumulators are used for STDDEV_POP, STDDEV_SAMP, VAR_POP, and VAR_SAMP of
// these data types.
//
// For 64-bit inputs, sum(X) fits into 128-bit, so a 128-bit accumulator is
// used for SUM(int8) and AVG(int8).

// if true, calculate sumX2

// count of processed numbers

// sum of processed numbers

// sum of squares of processed numbers

/**
 * Prepare state data for a 128-bit aggregate function that needs to compute
 * sum, count and optionally sum of squares of the input.
 */
export function makeInt128AggState(fcinfo: FunctionCallInfoBaseData, calcSumX2: boolean): Int128AggState {
  let state_: Int128AggState = null;
  const agg_context = [null] as Arr<MemoryContextData>;
  let old_context: MemoryContextData = null;
  if (AggCheckCallContext(fcinfo, agg_context) === 0) {
    throw elog(21, $c, 5468, 'makeInt128AggState')("aggregate function called in non-aggregate context");
  }
  old_context = MemoryContextSwitchTo(agg_context[0]);
  state_ = new Int128AggState();
  state_.calcSumX2 = calcSumX2;
  MemoryContextSwitchTo(old_context);
  return state_;
}

/**
 * Like makeInt128AggState(), but allocate the state in the current memory
 * context.
 */
export function makeInt128AggStateCurrentContext(calcSumX2: boolean): Int128AggState {
  let state_: Int128AggState = null;
  state_ = new Int128AggState();
  state_.calcSumX2 = calcSumX2;
  return state_;
}

/** Accumulate a new input value for 128-bit aggregate functions. */
export function do_int128_accum(state_: Int128AggState, newval: bigint): void {
  if (state_.calcSumX2) {
    int128_add_int64_mul_int64(state_.sumX2$, newval, newval);
  }
  int128_add_int64(state_.sumX$, newval);
  state_.N++;
}

/** Remove an input value from the aggregated state. */
export function do_int128_discard(state_: Int128AggState, newval: bigint): void {
  if (state_.calcSumX2) {
    int128_sub_int64_mul_int64(state_.sumX2$, newval, newval);
  }
  int128_sub_int64(state_.sumX$, newval);
  state_.N--;
}

export function int2_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Create the state data on the first call
  if (state_ === null) {
    state_ = makeInt128AggState(fcinfo, true);
  }
  if (!fcinfo.args[1].isnull) {
    do_int128_accum(state_, BigInt(DatumGetInt16(fcinfo.args[1].value)));
  }
  return state_ ?? 0;
}

export function int4_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Create the state data on the first call
  if (state_ === null) {
    state_ = makeInt128AggState(fcinfo, true);
  }
  if (!fcinfo.args[1].isnull) {
    do_int128_accum(state_, BigInt(DatumGetInt32(fcinfo.args[1].value)));
  }
  return state_ ?? 0;
}

export function int8_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Create the state data on the first call
  if (state_ === null) {
    state_ = makeNumericAggState(fcinfo, true);
  }
  if (!fcinfo.args[1].isnull) {
    do_numeric_accum(state_, int64_to_numeric(DatumGetInt64(fcinfo.args[1].value)));
  }
  return state_ ?? 0;
}

/** Combine function for Int128AggState for aggregates which require sumX2 */
export function numeric_poly_combine(fcinfo: FunctionCallInfoBaseData): Datum {
  let state1: Int128AggState = null;
  let state2: Int128AggState = null;
  const agg_context = [null] as Arr<MemoryContextData>;
  let old_context: MemoryContextData = null;
  if (AggCheckCallContext(fcinfo, agg_context) === 0) {
    throw elog(21, $c, 5584, 'numeric_poly_combine')("aggregate function called in non-aggregate context");
  }
  state1 = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  state2 = fcinfo.args[1].isnull ? null : DatumGetPointer(fcinfo.args[1].value);
  if (state2 === null) {
    // NULL state2 is easy, just return state1, which we know is already
    // in the agg_context
    if (state1 === null) {
      fcinfo.isnull = true;
      return 0;
    }
    return state1 ?? 0;
  }
  // manually copy all fields from state2 to state1
  if (state1 === null) {
    old_context = MemoryContextSwitchTo(agg_context[0]);
    state1 = makeInt128AggState(fcinfo, true);
    state1.N = state2.N;
    state1.sumX = state2.sumX;
    state1.sumX2 = state2.sumX2;
    MemoryContextSwitchTo(old_context);
    return state1 ?? 0;
  }
  if (state2.N > 0) {
    state1.N += state2.N;
    int128_add_int128(state1.sumX$, state2.sumX);
    int128_add_int128(state1.sumX2$, state2.sumX2);
  }
  return state1 ?? 0;
}

/** int128_serialize - serialize a 128-bit integer to binary format */
export function int128_serialize(buf: StringInfoData, val: INT128): void {
  pq_sendint64(buf, BigInt.asUintN(64, BigInt.asIntN(64, val >> 64n)));
  pq_sendint64(buf, BigInt.asUintN(64, val));
}

/** int128_deserialize - deserialize binary format to a 128-bit integer. */
export function int128_deserialize(buf: StringInfoData): INT128 {
  const hi: bigint = pq_getmsgint64(buf);
  const lo: bigint = BigInt.asUintN(64, pq_getmsgint64(buf));
  return make_int128(hi, lo);
}

/**
 * numeric_poly_serialize
 *   Serialize Int128AggState into bytea for aggregate functions which
 *   require sumX2.
 */
export function numeric_poly_serialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  let result: Ptr = null;
  // Ensure we disallow calling when not in aggregate context
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 5660, 'numeric_poly_serialize')("aggregate function called in non-aggregate context");
  }
  state_ = DatumGetPointer(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  // N
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.N)));
  // sumX
  int128_serialize(buf, state_.sumX);
  // sumX2
  int128_serialize(buf, state_.sumX2);
  result = pq_endtypsend(buf);
  return result ?? 0;
}

/**
 * numeric_poly_deserialize
 *   Deserialize Int128AggState from bytea for aggregate functions which
 *   require sumX2.
 */
export function numeric_poly_deserialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let sstate: Ptr = null;
  let result: Int128AggState = null;
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 5693, 'numeric_poly_deserialize')("aggregate function called in non-aggregate context");
  }
  sstate = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const buf = new StringInfoData();
  // Initialize a StringInfo so that we can "receive" it using the standard
  // recv-function infrastructure.
  initReadOnlyStringInfo(buf, VARDATA_ANY(sstate), VARSIZE_ANY_EXHDR(sstate) | 0);
  result = makeInt128AggStateCurrentContext(true);
  // N
  result.N = Number(pq_getmsgint64(buf));
  // sumX
  result.sumX = int128_deserialize(buf);
  // sumX2
  result.sumX2 = int128_deserialize(buf);
  pq_getmsgend(buf);
  return result ?? 0;
}

/** Transition function for int8 input when we don't need sumX2. */
export function int8_avg_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Create the state data on the first call
  if (state_ === null) {
    state_ = makeInt128AggState(fcinfo, false);
  }
  if (!fcinfo.args[1].isnull) {
    do_int128_accum(state_, DatumGetInt64(fcinfo.args[1].value));
  }
  return state_ ?? 0;
}

/**
 * Combine function for Int128AggState for aggregates which don't require
 * sumX2
 */
export function int8_avg_combine(fcinfo: FunctionCallInfoBaseData): Datum {
  let state1: Int128AggState = null;
  let state2: Int128AggState = null;
  const agg_context = [null] as Arr<MemoryContextData>;
  let old_context: MemoryContextData = null;
  if (AggCheckCallContext(fcinfo, agg_context) === 0) {
    throw elog(21, $c, 5753, 'int8_avg_combine')("aggregate function called in non-aggregate context");
  }
  state1 = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  state2 = fcinfo.args[1].isnull ? null : DatumGetPointer(fcinfo.args[1].value);
  if (state2 === null) {
    // NULL state2 is easy, just return state1, which we know is already
    // in the agg_context
    if (state1 === null) {
      fcinfo.isnull = true;
      return 0;
    }
    return state1 ?? 0;
  }
  // manually copy all fields from state2 to state1
  if (state1 === null) {
    old_context = MemoryContextSwitchTo(agg_context[0]);
    state1 = makeInt128AggState(fcinfo, false);
    state1.N = state2.N;
    state1.sumX = state2.sumX;
    MemoryContextSwitchTo(old_context);
    return state1 ?? 0;
  }
  if (state2.N > 0) {
    state1.N += state2.N;
    int128_add_int128(state1.sumX$, state2.sumX);
  }
  return state1 ?? 0;
}

/**
 * int8_avg_serialize
 *   Serialize Int128AggState into bytea for aggregate functions which
 *   don't require sumX2.
 */
export function int8_avg_serialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  let result: Ptr = null;
  // Ensure we disallow calling when not in aggregate context
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 5805, 'int8_avg_serialize')("aggregate function called in non-aggregate context");
  }
  state_ = DatumGetPointer(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  // N
  pq_sendint64(buf, BigInt.asUintN(64, BigInt(state_.N)));
  // sumX
  int128_serialize(buf, state_.sumX);
  result = pq_endtypsend(buf);
  return result ?? 0;
}

/**
 * int8_avg_deserialize
 *   Deserialize Int128AggState from bytea for aggregate functions which
 *   don't require sumX2.
 */
export function int8_avg_deserialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let sstate: Ptr = null;
  let result: Int128AggState = null;
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 5835, 'int8_avg_deserialize')("aggregate function called in non-aggregate context");
  }
  sstate = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const buf = new StringInfoData();
  // Initialize a StringInfo so that we can "receive" it using the standard
  // recv-function infrastructure.
  initReadOnlyStringInfo(buf, VARDATA_ANY(sstate), VARSIZE_ANY_EXHDR(sstate) | 0);
  result = makeInt128AggStateCurrentContext(false);
  // N
  result.N = Number(pq_getmsgint64(buf));
  // sumX
  result.sumX = int128_deserialize(buf);
  pq_getmsgend(buf);
  return result ?? 0;
}

/** Inverse transition functions to go with the above. */
export function int2_accum_inv(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Should not get here with no state
  if (state_ === null) {
    throw elog(21, $c, 5872, 'int2_accum_inv')("int2_accum_inv called with NULL state");
  }
  if (!fcinfo.args[1].isnull) {
    do_int128_discard(state_, BigInt(DatumGetInt16(fcinfo.args[1].value)));
  }
  return state_ ?? 0;
}

export function int4_accum_inv(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Should not get here with no state
  if (state_ === null) {
    throw elog(21, $c, 5889, 'int4_accum_inv')("int4_accum_inv called with NULL state");
  }
  if (!fcinfo.args[1].isnull) {
    do_int128_discard(state_, BigInt(DatumGetInt32(fcinfo.args[1].value)));
  }
  return state_ ?? 0;
}

export function int8_accum_inv(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Should not get here with no state
  if (state_ === null) {
    throw elog(21, $c, 5906, 'int8_accum_inv')("int8_accum_inv called with NULL state");
  }
  if (!fcinfo.args[1].isnull) {
    // Should never fail, all inputs have dscale 0
    if (!do_numeric_discard(state_, int64_to_numeric(DatumGetInt64(fcinfo.args[1].value)))) {
      throw elog(21, $c, 5912, 'int8_accum_inv')("do_numeric_discard failed unexpectedly");
    }
  }
  return state_ ?? 0;
}

export function int8_avg_accum_inv(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Should not get here with no state
  if (state_ === null) {
    throw elog(21, $c, 5927, 'int8_avg_accum_inv')("int8_avg_accum_inv called with NULL state");
  }
  if (!fcinfo.args[1].isnull) {
    do_int128_discard(state_, DatumGetInt64(fcinfo.args[1].value));
  }
  return state_ ?? 0;
}

export function numeric_poly_sum(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  let res: NumericData = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // If there were no non-null inputs, return NULL
  if (state_ === null || state_.N === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  const result = new NumericVar();
  int128_to_numericvar(state_.sumX, result);
  res = make_result(result);
  free_var(result);
  return NumericGetDatum(res);
}

export function numeric_poly_avg(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  let countd: Datum = 0;
  let sumd: Datum = 0;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // If there were no non-null inputs, return NULL
  if (state_ === null || state_.N === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  const result = new NumericVar();
  int128_to_numericvar(state_.sumX, result);
  countd = NumericGetDatum(int64_to_numeric(BigInt(state_.N)));
  sumd = NumericGetDatum(make_result(result));
  free_var(result);
  return DirectFunctionCall2Coll(numeric_div, 0, sumd, countd);
}

export function numeric_avg(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  let N_datum: Datum = 0;
  let sumX_datum: Datum = 0;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // If there were no non-null inputs, return NULL
  if (state_ === null || BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asIntN(64, BigInt(state_.N) + BigInt(state_.NaNcount)) + BigInt(state_.pInfcount)) + BigInt(state_.nInfcount)) === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  if (state_.NaNcount > 0) {
    // there was at least one NaN input
    return NumericGetDatum(make_result(const_nan));
  }
  // adding plus and minus infinities gives NaN
  if (state_.pInfcount > 0 && state_.nInfcount > 0) {
    return NumericGetDatum(make_result(const_nan));
  }
  if (state_.pInfcount > 0) {
    return NumericGetDatum(make_result(const_pinf));
  }
  if (state_.nInfcount > 0) {
    return NumericGetDatum(make_result(const_ninf));
  }
  N_datum = NumericGetDatum(int64_to_numeric(BigInt(state_.N)));
  const sumX_var = new NumericVar();
  accum_sum_final(state_.sumX, sumX_var);
  sumX_datum = NumericGetDatum(make_result(sumX_var));
  free_var(sumX_var);
  return DirectFunctionCall2Coll(numeric_div, 0, sumX_datum, N_datum);
}

export function numeric_sum(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  let result: NumericData = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // If there were no non-null inputs, return NULL
  if (state_ === null || BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asIntN(64, BigInt(state_.N) + BigInt(state_.NaNcount)) + BigInt(state_.pInfcount)) + BigInt(state_.nInfcount)) === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  if (state_.NaNcount > 0) {
    // there was at least one NaN input
    return NumericGetDatum(make_result(const_nan));
  }
  // adding plus and minus infinities gives NaN
  if (state_.pInfcount > 0 && state_.nInfcount > 0) {
    return NumericGetDatum(make_result(const_nan));
  }
  if (state_.pInfcount > 0) {
    return NumericGetDatum(make_result(const_pinf));
  }
  if (state_.nInfcount > 0) {
    return NumericGetDatum(make_result(const_ninf));
  }
  const sumX_var = new NumericVar();
  accum_sum_final(state_.sumX, sumX_var);
  result = make_result(sumX_var);
  free_var(sumX_var);
  return NumericGetDatum(result);
}

/**
 * Workhorse routine for the standard deviance and variance
 * aggregates. 'state' is aggregate's transition state.
 * 'variance' specifies whether we should calculate the
 * variance or the standard deviation. 'sample' indicates whether the
 * caller is interested in the sample or the population
 * variance/stddev.
 *
 * If appropriate variance statistic is undefined for the input,
 * *is_null is set to true and NULL is returned.
 */
export function numeric_stddev_internal(state_: NumericAggState, variance: boolean, sample: boolean, is_null: Arr<boolean>): NumericData {
  let res: NumericData = null;
  let totCount: bigint = 0n;
  let rscale: number = 0;
  // Sample stddev and variance are undefined when N <= 1; population stddev
  // is undefined when N == 0.  Return NULL in either case (note that NaNs
  // and infinities count as normal inputs for this purpose).
  if (state_ === null || (totCount = BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asIntN(64, BigInt(state_.N) + BigInt(state_.NaNcount)) + BigInt(state_.pInfcount)) + BigInt(state_.nInfcount))) === 0n) {
    is_null[0] = true;
    return null;
  }
  if (sample && totCount <= 1n) {
    is_null[0] = true;
    return null;
  }
  is_null[0] = false;
  // Deal with NaN and infinity cases.  By analogy to the behavior of the
  // float8 functions, any infinity input produces NaN output.
  if (state_.NaNcount > 0 || state_.pInfcount > 0 || state_.nInfcount > 0) {
    return make_result(const_nan);
  }
  const vN = new NumericVar();
  // OK, normal calculation applies
  const vsumX = new NumericVar();
  const vsumX2 = new NumericVar();
  int64_to_numericvar(BigInt(state_.N), vN);
  accum_sum_final(state_.sumX, vsumX);
  accum_sum_final(state_.sumX2, vsumX2);
  const vNminus1 = new NumericVar();
  sub_var(vN, const_one, vNminus1);
  // compute rscale for mul_var calls
  rscale = vsumX.dscale * 2;
  mul_var(vsumX, vsumX, vsumX, rscale); // vsumX = sumX * sumX
  mul_var(vN, vsumX2, vsumX2, rscale); // vsumX2 = N * sumX2
  sub_var(vsumX2, vsumX, vsumX2); // N * sumX2 - sumX * sumX
  if (cmp_var(vsumX2, const_zero) <= 0) {
    // Watch out for roundoff error producing a negative numerator
    res = make_result(const_zero);
  } else {
    if (sample) {
      mul_var(vN, vNminus1, vNminus1, 0); // N * (N - 1)
    } else {
      mul_var(vN, vN, vNminus1, 0); // N * N
    }
    rscale = select_div_scale(vsumX2, vNminus1);
    div_var(vsumX2, vNminus1, vsumX, rscale, true, true); // variance
    if (!variance) {
      sqrt_var(vsumX, vsumX, rscale); // stddev
    }
    res = make_result(vsumX);
  }
  free_var(vNminus1);
  free_var(vsumX);
  free_var(vsumX2);
  return res;
}

export function numeric_var_samp(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  let res: NumericData = null;
  const is_null = [false];
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  res = numeric_stddev_internal(state_, true, true, is_null);
  if (is_null[0]) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return NumericGetDatum(res);
  }
}

export function numeric_stddev_samp(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  let res: NumericData = null;
  const is_null = [false];
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  res = numeric_stddev_internal(state_, false, true, is_null);
  if (is_null[0]) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return NumericGetDatum(res);
  }
}

export function numeric_var_pop(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  let res: NumericData = null;
  const is_null = [false];
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  res = numeric_stddev_internal(state_, true, false, is_null);
  if (is_null[0]) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return NumericGetDatum(res);
  }
}

export function numeric_stddev_pop(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: NumericAggState = null;
  let res: NumericData = null;
  const is_null = [false];
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  res = numeric_stddev_internal(state_, false, false, is_null);
  if (is_null[0]) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return NumericGetDatum(res);
  }
}

export function numeric_poly_stddev_internal(state_: Int128AggState, variance: boolean, sample: boolean, is_null: Arr<boolean>): NumericData {
  let res: NumericData = null;
  const numstate = new NumericAggState();
  // Initialize an empty agg state
  if (state_) {
    numstate.N = state_.N;
    const tmp_var = new NumericVar();
    int128_to_numericvar(state_.sumX, tmp_var);
    accum_sum_add(numstate.sumX, tmp_var);
    int128_to_numericvar(state_.sumX2, tmp_var);
    accum_sum_add(numstate.sumX2, tmp_var);
    free_var(tmp_var);
  }
  res = numeric_stddev_internal(numstate, variance, sample, is_null);
  if (numstate.sumX.ndigits > 0) {
    pfree(typed(numstate.sumX.pos_digits, "i32"));
    pfree(typed(numstate.sumX.neg_digits, "i32"));
  }
  if (numstate.sumX2.ndigits > 0) {
    pfree(typed(numstate.sumX2.pos_digits, "i32"));
    pfree(typed(numstate.sumX2.neg_digits, "i32"));
  }
  return res;
}

export function numeric_poly_var_samp(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  let res: NumericData = null;
  const is_null = [false];
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  res = numeric_poly_stddev_internal(state_, true, true, is_null);
  if (is_null[0]) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return NumericGetDatum(res);
  }
}

export function numeric_poly_stddev_samp(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  let res: NumericData = null;
  const is_null = [false];
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  res = numeric_poly_stddev_internal(state_, false, true, is_null);
  if (is_null[0]) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return NumericGetDatum(res);
  }
}

export function numeric_poly_var_pop(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  let res: NumericData = null;
  const is_null = [false];
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  res = numeric_poly_stddev_internal(state_, true, false, is_null);
  if (is_null[0]) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return NumericGetDatum(res);
  }
}

export function numeric_poly_stddev_pop(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: Int128AggState = null;
  let res: NumericData = null;
  const is_null = [false];
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  res = numeric_poly_stddev_internal(state_, false, false, is_null);
  if (is_null[0]) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return NumericGetDatum(res);
  }
}

/**
 * SUM transition functions for integer datatypes.
 *
 * To avoid overflow, we use accumulators wider than the input datatype.
 * A Numeric accumulator is needed for int8 input; for int4 and int2
 * inputs, we use int8 accumulators which should be sufficient for practical
 * purposes.  (The latter two therefore don't really belong in this file,
 * but we keep them here anyway.)
 *
 * Because SQL defines the SUM() of no values to be NULL, not zero,
 * the initial condition of the transition data value needs to be NULL. This
 * means we can't rely on ExecAgg to automatically insert the first non-null
 * data value into the transition data: it doesn't know how to do the type
 * conversion.  The upshot is that these routines have to be marked non-strict
 * and handle substitution of the first non-null input themselves.
 *
 * Note: these functions are used only in plain aggregation mode.
 * In moving-aggregate mode, we use intX_avg_accum and intX_avg_accum_inv.
 */
export function int2_sum(fcinfo: FunctionCallInfoBaseData): Datum {
  let oldsum: bigint = 0n;
  let newval: bigint = 0n;
  if (fcinfo.args[0].isnull) {
    // No non-null input seen so far...
    if (fcinfo.args[1].isnull) {
      fcinfo.isnull = true; // still no non-null
      return 0;
    }
    // This is the first non-null input.
    newval = BigInt(DatumGetInt16(fcinfo.args[1].value));
    return Int64GetDatum(newval);
  }
  oldsum = DatumGetInt64(fcinfo.args[0].value);
  // Leave sum unchanged if new input is null.
  if (fcinfo.args[1].isnull) {
    return Int64GetDatum(oldsum);
  }
  // OK to do the addition.
  newval = BigInt.asIntN(64, oldsum + BigInt(DatumGetInt16(fcinfo.args[1].value)));
  return Int64GetDatum(newval);
}

export function int4_sum(fcinfo: FunctionCallInfoBaseData): Datum {
  let oldsum: bigint = 0n;
  let newval: bigint = 0n;
  if (fcinfo.args[0].isnull) {
    // No non-null input seen so far...
    if (fcinfo.args[1].isnull) {
      fcinfo.isnull = true; // still no non-null
      return 0;
    }
    // This is the first non-null input.
    newval = BigInt(DatumGetInt32(fcinfo.args[1].value));
    return Int64GetDatum(newval);
  }
  oldsum = DatumGetInt64(fcinfo.args[0].value);
  // Leave sum unchanged if new input is null.
  if (fcinfo.args[1].isnull) {
    return Int64GetDatum(oldsum);
  }
  // OK to do the addition.
  newval = BigInt.asIntN(64, oldsum + BigInt(DatumGetInt32(fcinfo.args[1].value)));
  return Int64GetDatum(newval);
}

/** Note: this function is obsolete, it's no longer used for SUM(int8). */
export function int8_sum(fcinfo: FunctionCallInfoBaseData): Datum {
  let oldsum: NumericData = null;
  if (fcinfo.args[0].isnull) {
    // No non-null input seen so far...
    if (fcinfo.args[1].isnull) {
      fcinfo.isnull = true; // still no non-null
      return 0;
    }
    // This is the first non-null input.
    return NumericGetDatum(int64_to_numeric(DatumGetInt64(fcinfo.args[1].value)));
  }
  // Note that we cannot special-case the aggregate case here, as we do for
  // int2_sum and int4_sum: numeric is of variable size, so we cannot modify
  // our first parameter in-place.
  oldsum = DatumGetNumeric(fcinfo.args[0].value);
  // Leave sum unchanged if new input is null.
  if (fcinfo.args[1].isnull) {
    return NumericGetDatum(oldsum);
  }
  // OK to do the addition.
  return DirectFunctionCall2Coll(numeric_add, 0, NumericGetDatum(oldsum), NumericGetDatum(int64_to_numeric(DatumGetInt64(fcinfo.args[1].value))));
}

/**
 * Routines for avg(int2) and avg(int4).  The transition datatype
 * is a two-element int8 array, holding count and sum.
 *
 * These functions are also used for sum(int2) and sum(int4) when
 * operating in moving-aggregate mode, since for correct inverse transitions
 * we need to count the inputs.
 */
export function int2_avg_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  let transarray: ArrayType = null;
  const newval: number = DatumGetInt16(fcinfo.args[1].value);
  let transdata: Int8TransTypeData = null;
  // If we're invoked as an aggregate, we can cheat and modify our first
  // parameter in-place to reduce palloc overhead. Otherwise we need to make
  // a copy of it before scribbling on it.
  if (AggCheckCallContext(fcinfo, null)) {
    transarray = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  } else {
    transarray = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value)));
  }
  if (transarray.dataoffset !== 0 || VARSIZE(transarray) !== 40) {
    throw elog(21, $c, 6473, 'int2_avg_accum')("expected 2-element int8 array");
  }
  transdata = Int8TransTypeData.from(transarray, transarray.dataoffset !== 0 ? transarray.dataoffset : alignDown(ArrayType.$size + 8 * transarray.ndim + 7, 8));
  transdata.count++;
  transdata.sum = BigInt.asIntN(64, transdata.sum + BigInt(newval));
  return transarray ?? 0;
}

export function int4_avg_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  let transarray: ArrayType = null;
  const newval: number = DatumGetInt32(fcinfo.args[1].value);
  let transdata: Int8TransTypeData = null;
  // If we're invoked as an aggregate, we can cheat and modify our first
  // parameter in-place to reduce palloc overhead. Otherwise we need to make
  // a copy of it before scribbling on it.
  if (AggCheckCallContext(fcinfo, null)) {
    transarray = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  } else {
    transarray = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value)));
  }
  if (transarray.dataoffset !== 0 || VARSIZE(transarray) !== 40) {
    throw elog(21, $c, 6501, 'int4_avg_accum')("expected 2-element int8 array");
  }
  transdata = Int8TransTypeData.from(transarray, transarray.dataoffset !== 0 ? transarray.dataoffset : alignDown(ArrayType.$size + 8 * transarray.ndim + 7, 8));
  transdata.count++;
  transdata.sum = BigInt.asIntN(64, transdata.sum + BigInt(newval));
  return transarray ?? 0;
}

export function int4_avg_combine(fcinfo: FunctionCallInfoBaseData): Datum {
  let transarray1: ArrayType = null;
  let transarray2: ArrayType = null;
  let state1: Int8TransTypeData = null;
  let state2: Int8TransTypeData = null;
  if (AggCheckCallContext(fcinfo, null) === 0) {
    throw elog(21, $c, 6519, 'int4_avg_combine')("aggregate function called in non-aggregate context");
  }
  transarray1 = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  transarray2 = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  if (transarray1.dataoffset !== 0 || VARSIZE(transarray1) !== 40) {
    throw elog(21, $c, 6526, 'int4_avg_combine')("expected 2-element int8 array");
  }
  if (transarray2.dataoffset !== 0 || VARSIZE(transarray2) !== 40) {
    throw elog(21, $c, 6530, 'int4_avg_combine')("expected 2-element int8 array");
  }
  state1 = Int8TransTypeData.from(transarray1, transarray1.dataoffset !== 0 ? transarray1.dataoffset : alignDown(ArrayType.$size + 8 * transarray1.ndim + 7, 8));
  state2 = Int8TransTypeData.from(transarray2, transarray2.dataoffset !== 0 ? transarray2.dataoffset : alignDown(ArrayType.$size + 8 * transarray2.ndim + 7, 8));
  state1.count = BigInt.asIntN(64, state1.count + state2.count);
  state1.sum = BigInt.asIntN(64, state1.sum + state2.sum);
  return transarray1 ?? 0;
}

export function int2_avg_accum_inv(fcinfo: FunctionCallInfoBaseData): Datum {
  let transarray: ArrayType = null;
  const newval: number = DatumGetInt16(fcinfo.args[1].value);
  let transdata: Int8TransTypeData = null;
  // If we're invoked as an aggregate, we can cheat and modify our first
  // parameter in-place to reduce palloc overhead. Otherwise we need to make
  // a copy of it before scribbling on it.
  if (AggCheckCallContext(fcinfo, null)) {
    transarray = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  } else {
    transarray = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value)));
  }
  if (transarray.dataoffset !== 0 || VARSIZE(transarray) !== 40) {
    throw elog(21, $c, 6560, 'int2_avg_accum_inv')("expected 2-element int8 array");
  }
  transdata = Int8TransTypeData.from(transarray, transarray.dataoffset !== 0 ? transarray.dataoffset : alignDown(ArrayType.$size + 8 * transarray.ndim + 7, 8));
  transdata.count--;
  transdata.sum = BigInt.asIntN(64, transdata.sum - BigInt(newval));
  return transarray ?? 0;
}

export function int4_avg_accum_inv(fcinfo: FunctionCallInfoBaseData): Datum {
  let transarray: ArrayType = null;
  const newval: number = DatumGetInt32(fcinfo.args[1].value);
  let transdata: Int8TransTypeData = null;
  // If we're invoked as an aggregate, we can cheat and modify our first
  // parameter in-place to reduce palloc overhead. Otherwise we need to make
  // a copy of it before scribbling on it.
  if (AggCheckCallContext(fcinfo, null)) {
    transarray = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  } else {
    transarray = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value)));
  }
  if (transarray.dataoffset !== 0 || VARSIZE(transarray) !== 40) {
    throw elog(21, $c, 6588, 'int4_avg_accum_inv')("expected 2-element int8 array");
  }
  transdata = Int8TransTypeData.from(transarray, transarray.dataoffset !== 0 ? transarray.dataoffset : alignDown(ArrayType.$size + 8 * transarray.ndim + 7, 8));
  transdata.count--;
  transdata.sum = BigInt.asIntN(64, transdata.sum - BigInt(newval));
  return transarray ?? 0;
}

export function int8_avg(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transdata: Int8TransTypeData = null;
  let countd: Datum = 0;
  let sumd: Datum = 0;
  if (transarray.dataoffset !== 0 || VARSIZE(transarray) !== 40) {
    throw elog(21, $c, 6607, 'int8_avg')("expected 2-element int8 array");
  }
  transdata = Int8TransTypeData.from(transarray, transarray.dataoffset !== 0 ? transarray.dataoffset : alignDown(ArrayType.$size + 8 * transarray.ndim + 7, 8));
  // SQL defines AVG of no values to be NULL
  if (transdata.count === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  countd = NumericGetDatum(int64_to_numeric(transdata.count));
  sumd = NumericGetDatum(int64_to_numeric(transdata.sum));
  return DirectFunctionCall2Coll(numeric_div, 0, sumd, countd);
}

/**
 * SUM(int2) and SUM(int4) both return int8, so we can use this
 * final function for both.
 */
export function int2int4_sum(fcinfo: FunctionCallInfoBaseData): Datum {
  const transarray: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let transdata: Int8TransTypeData = null;
  if (transarray.dataoffset !== 0 || VARSIZE(transarray) !== 40) {
    throw elog(21, $c, 6632, 'int2int4_sum')("expected 2-element int8 array");
  }
  transdata = Int8TransTypeData.from(transarray, transarray.dataoffset !== 0 ? transarray.dataoffset : alignDown(ArrayType.$size + 8 * transarray.ndim + 7, 8));
  // SQL defines SUM of no values to be NULL
  if (transdata.count === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int64GetDatum(transdata.sum);
}

// Debug support

// NUMERIC_DEBUG

// Local functions follow
//
// In general, these do not support "special" (NaN or infinity) inputs;
// callers should handle those possibilities first.
// (There are one or two exceptions, noted in their header comments.)

/**
 * alloc_var() -
 *
 * Allocate a digit buffer of ndigits digits (plus a spare digit for rounding)
 */
export function alloc_var(var_: NumericVar, ndigits: number): void {
  if (var_.buf !== null) {
    pfree(typed(var_.buf, "i16"));
  }
  var_.buf = numbers(Int16Array, ndigits + 1);
  var_.buf[0] = 0; // spare digit for rounding
  var_.digits$ = var_.buf, var_.digits = 1;
  var_.ndigits = ndigits;
}

/**
 * free_var() -
 *
 * Return the digit buffer of a variable to the free pool
 */
export function free_var(var_: NumericVar): void {
  if (var_.buf !== null) {
    pfree(typed(var_.buf, "i16"));
  }
  var_.buf = null;
  var_.digits$ = null, var_.digits = 0;
  var_.sign = NUMERIC_NAN;
}

/**
 * zero_var() -
 *
 * Set a variable to ZERO.
 * Note: its dscale is not touched.
 */
export function zero_var(var_: NumericVar): void {
  if (var_.buf !== null) {
    pfree(typed(var_.buf, "i16"));
  }
  var_.buf = null;
  var_.digits$ = null, var_.digits = 0;
  var_.ndigits = 0;
  var_.weight = 0; // by convention; doesn't really matter
  var_.sign = NUMERIC_POS; // anything but NAN...
}

/**
 * set_var_from_str()
 *
 * Parse a string and put the number into a variable
 *
 * This function does not handle leading or trailing spaces.  It returns
 * the end+1 position parsed into *endptr, so that caller can check for
 * trailing spaces/garbage if deemed necessary.
 *
 * cp is the place to actually start parsing; str is what to use in error
 * reports.  (Typically cp would be the same except advanced over spaces.)
 *
 * Returns true on success, false on failure (if escontext points to an
 * ErrorSaveContext; otherwise errors are thrown).
 */
export function set_var_from_str(str: Ptr, cp_in: Ptr, dest: NumericVar, endptr: Arr<Ptr>, escontext: Node): boolean {
  let cp$ = memOf(cp_in), cp = offOf(cp_in);
  let have_dp: boolean = false;
  let i: number = 0;
  let decdigits: Ptr = null;
  let sign: number = 0;
  let dweight: number = 0;
  let ddigits: number = 0;
  let dscale: number = 0;
  let weight: number = 0;
  let ndigits: number = 0;
  let offset: number = 0;
  let digits$: Arr<number> = null, digits = 0;
  invalid_syntax: {
    out_of_range: {
      have_dp = false;
      sign = NUMERIC_POS;
      dweight = -1;
      dscale = 0;
      // We first parse the string to extract decimal digits and determine the
      // correct decimal weight.  Then convert to NBASE representation.
      switch (cp$.i8[cp]) {
        case 43 /* '+' */:
          sign = NUMERIC_POS;
          cp++;
          break;
        case 45 /* '-' */:
          sign = NUMERIC_NEG;
          cp++;
          break;
      }
      if (cp$.i8[cp] === 46 /* '.' */) {
        have_dp = true;
        cp++;
      }
      if ((__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) === 0) {
        break invalid_syntax;
      }
      decdigits = palloc(strlen(ptrTo(cp$, cp)) + DEC_DIGITS * 2);
      // leading padding for digit alignment later
      memset(decdigits, 0, DEC_DIGITS);
      i = DEC_DIGITS;
      while (cp$.i8[cp]) {
        if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) {
          decdigits.$m.u8[decdigits.$o + i++] = cp$.i8[cp++] - 48 /* '0' */ & 0xff;
          if (!have_dp) {
            dweight++;
          } else {
            dscale++;
          }
        } else if (cp$.i8[cp] === 46 /* '.' */) {
          if (have_dp) {
            break invalid_syntax;
          }
          have_dp = true;
          cp++;
          // decimal point must not be followed by underscore
          if (cp$.i8[cp] === 95 /* '_' */) {
            break invalid_syntax;
          }
        } else if (cp$.i8[cp] === 95 /* '_' */) {
          // underscore must be followed by more digits
          cp++;
          if ((__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) === 0) {
            break invalid_syntax;
          }
        } else {
          break;
        }
      }
      ddigits = i - DEC_DIGITS;
      // trailing padding for digit alignment later
      memset(decdigits.$add(i), 0, DEC_DIGITS - 1);
      // Handle exponent, if any
      if (cp$.i8[cp] === 101 /* 'e' */ || cp$.i8[cp] === 69 /* 'E' */) {
        let exponent: bigint = 0n;
        let neg: boolean = false;
        // At this point, dweight and dscale can't be more than about
        // INT_MAX/2 due to the MaxAllocSize limit on string length, so
        // constraining the exponent similarly should be enough to prevent
        // integer overflow in this function.  If the value is too large to
        // fit in storage format, make_result() will complain about it later;
        // for consistency use the same ereport errcode/text as make_result().
        // exponent sign
        cp++;
        if (cp$.i8[cp] === 43 /* '+' */) {
          cp++;
        } else if (cp$.i8[cp] === 45 /* '-' */) {
          neg = true;
          cp++;
        }
        // exponent digits
        if ((__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) === 0) {
          break invalid_syntax;
        }
        while (cp$.i8[cp]) {
          if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) {
            exponent = BigInt.asIntN(64, BigInt.asIntN(64, exponent * 10n) + BigInt(cp$.i8[cp++] - 48 /* '0' */));
            if (exponent > 1073741823n) {
              break out_of_range;
            }
          } else if (cp$.i8[cp] === 95 /* '_' */) {
            // underscore must be followed by more digits
            cp++;
            if ((__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISdigit) === 0) {
              break invalid_syntax;
            }
          } else {
            break;
          }
        }
        if (neg) {
          exponent = BigInt.asIntN(64, -exponent);
        }
        dweight += Number(BigInt.asIntN(32, exponent));
        dscale -= Number(BigInt.asIntN(32, exponent));
        if (dscale < 0) {
          dscale = 0;
        }
      }
      // Okay, convert pure-decimal representation to base NBASE.  First we need
      // to determine the converted weight and ndigits.  offset is the number of
      // decimal zeroes to insert before the first given digit to have a
      // correctly aligned first NBASE digit.
      if (dweight >= 0) {
        weight = Math.trunc((dweight + 1 + DEC_DIGITS - 1) / DEC_DIGITS) - 1;
      } else {
        weight = -(Math.trunc((-dweight - 1) / DEC_DIGITS) + 1);
      }
      offset = (weight + 1) * DEC_DIGITS - (dweight + 1);
      ndigits = Math.trunc((ddigits + offset + DEC_DIGITS - 1) / DEC_DIGITS);
      alloc_var(dest, ndigits);
      dest.sign = sign;
      dest.weight = weight;
      dest.dscale = dscale;
      i = DEC_DIGITS - offset;
      digits$ = dest.digits$, digits = dest.digits;
      while (ndigits-- > 0) {
        digits$[digits++] = toInt16(((decdigits.$m.u8[decdigits.$o + i] * 10 + decdigits.$m.u8[decdigits.$o + (i + 1)]) * 10 + decdigits.$m.u8[decdigits.$o + (i + 2)]) * 10 + decdigits.$m.u8[decdigits.$o + (i + 3)]);
        i += DEC_DIGITS;
      }
      pfree(decdigits);
      // Strip any leading/trailing zeroes, and normalize weight if zero
      strip_var(dest);
      // Return end+1 position for caller
      endptr[0] = ptrTo(cp$, cp);
      return true;
    }
    errsave(escontext, $c, 6997, 'set_var_from_str')?.(errcode(50331778), errmsg("value overflows numeric format"));
    return false;
  }
  errsave(escontext, $c, 7002, 'set_var_from_str')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "numeric", str));
  return false;
}

/** Return the numeric value of a single hex digit. */
export function xdigit_value(dig: number): number {
  return dig >= 48 /* '0' */ && dig <= 57 /* '9' */ ? dig - 48 /* '0' */ : dig >= 97 /* 'a' */ && dig <= 102 /* 'f' */ ? dig - 97 /* 'a' */ + 10 : dig >= 65 /* 'A' */ && dig <= 70 /* 'F' */ ? dig - 65 /* 'A' */ + 10 : -1;
}

/**
 * set_var_from_non_decimal_integer_str()
 *
 * Parse a string containing a non-decimal integer
 *
 * This function does not handle leading or trailing spaces.  It returns
 * the end+1 position parsed into *endptr, so that caller can check for
 * trailing spaces/garbage if deemed necessary.
 *
 * cp is the place to actually start parsing; str is what to use in error
 * reports.  The number's sign and base prefix indicator (e.g., "0x") are
 * assumed to have already been parsed, so cp should point to the number's
 * first digit in the base specified.
 *
 * base is expected to be 2, 8 or 16.
 *
 * Returns true on success, false on failure (if escontext points to an
 * ErrorSaveContext; otherwise errors are thrown).
 */
export function set_var_from_non_decimal_integer_str(str: Ptr, cp_in: Ptr, sign: number, base: number, dest: NumericVar, endptr: Arr<Ptr>, escontext: Node): boolean {
  let cp$ = memOf(cp_in), cp = offOf(cp_in);
  let firstdigit: Ptr = null;
  let tmp: bigint = 0n;
  let mul: bigint = 0n;
  let tmp_var: NumericVar;
  invalid_syntax: {
    out_of_range: {
      firstdigit = ptrTo(cp$, cp);
      tmp_var = new NumericVar();
      zero_var(dest);
      // Process input digits in groups that fit in int64.  Here "tmp" is the
      // value of the digits in the group, and "mul" is base^n, where n is the
      // number of digits in the group.  Thus tmp < mul, and we must start a new
      // group when mul * base threatens to overflow PG_INT64_MAX.
      tmp = 0n;
      mul = 1n;
      if (base === 16) {
        while (cp$.i8[cp]) {
          if (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISxdigit) {
            if (mul > 576460752303423487n) {
              // Add the contribution from this group of digits
              int64_to_numericvar(mul, tmp_var);
              mul_var(dest, tmp_var, dest, 0);
              int64_to_numericvar(tmp, tmp_var);
              add_var(dest, tmp_var, dest);
              // Result will overflow if weight overflows int16
              if (dest.weight > NUMERIC_WEIGHT_MAX) {
                break out_of_range;
              }
              // Begin a new group
              tmp = 0n;
              mul = 1n;
            }
            tmp = BigInt.asIntN(64, BigInt.asIntN(64, tmp * 16n) + BigInt(xdigit_value(cp$.i8[cp++])));
            mul = BigInt.asIntN(64, mul * 16n);
          } else if (cp$.i8[cp] === 95 /* '_' */) {
            // Underscore must be followed by more digits
            cp++;
            if ((__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISxdigit) === 0) {
              break invalid_syntax;
            }
          } else {
            break;
          }
        }
      } else if (base === 8) {
        while (cp$.i8[cp]) {
          if (cp$.i8[cp] >= 48 /* '0' */ && cp$.i8[cp] <= 55 /* '7' */) {
            if (mul > 1152921504606846975n) {
              // Add the contribution from this group of digits
              int64_to_numericvar(mul, tmp_var);
              mul_var(dest, tmp_var, dest, 0);
              int64_to_numericvar(tmp, tmp_var);
              add_var(dest, tmp_var, dest);
              // Result will overflow if weight overflows int16
              if (dest.weight > NUMERIC_WEIGHT_MAX) {
                break out_of_range;
              }
              // Begin a new group
              tmp = 0n;
              mul = 1n;
            }
            tmp = BigInt.asIntN(64, BigInt.asIntN(64, tmp * 8n) + BigInt(cp$.i8[cp++] - 48 /* '0' */));
            mul = BigInt.asIntN(64, mul * 8n);
          } else if (cp$.i8[cp] === 95 /* '_' */) {
            // Underscore must be followed by more digits
            cp++;
            if (cp$.i8[cp] < 48 /* '0' */ || cp$.i8[cp] > 55 /* '7' */) {
              break invalid_syntax;
            }
          } else {
            break;
          }
        }
      } else if (base === 2) {
        while (cp$.i8[cp]) {
          if (cp$.i8[cp] >= 48 /* '0' */ && cp$.i8[cp] <= 49 /* '1' */) {
            if (mul > 4611686018427387903n) {
              // Add the contribution from this group of digits
              int64_to_numericvar(mul, tmp_var);
              mul_var(dest, tmp_var, dest, 0);
              int64_to_numericvar(tmp, tmp_var);
              add_var(dest, tmp_var, dest);
              // Result will overflow if weight overflows int16
              if (dest.weight > NUMERIC_WEIGHT_MAX) {
                break out_of_range;
              }
              // Begin a new group
              tmp = 0n;
              mul = 1n;
            }
            tmp = BigInt.asIntN(64, BigInt.asIntN(64, tmp * 2n) + BigInt(cp$.i8[cp++] - 48 /* '0' */));
            mul = BigInt.asIntN(64, mul * 2n);
          } else if (cp$.i8[cp] === 95 /* '_' */) {
            // Underscore must be followed by more digits
            cp++;
            if (cp$.i8[cp] < 48 /* '0' */ || cp$.i8[cp] > 49 /* '1' */) {
              break invalid_syntax;
            }
          } else {
            break;
          }
        }
      } else {
        // Should never happen; treat as invalid input
        break invalid_syntax;
      }
      // Check that we got at least one digit
      if (samePtr(ptrTo(cp$, cp), firstdigit)) {
        break invalid_syntax;
      }
      // Add the contribution from the final group of digits
      int64_to_numericvar(mul, tmp_var);
      mul_var(dest, tmp_var, dest, 0);
      int64_to_numericvar(tmp, tmp_var);
      add_var(dest, tmp_var, dest);
      if (dest.weight > NUMERIC_WEIGHT_MAX) {
        break out_of_range;
      }
      dest.sign = sign;
      free_var(tmp_var);
      // Return end+1 position for caller
      endptr[0] = ptrTo(cp$, cp);
      return true;
    }
    errsave(escontext, $c, 7200, 'set_var_from_non_decimal_integer_str')?.(errcode(50331778), errmsg("value overflows numeric format"));
    return false;
  }
  errsave(escontext, $c, 7205, 'set_var_from_non_decimal_integer_str')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "numeric", str));
  return false;
}

/**
 * set_var_from_num() -
 *
 * Convert the packed db format into a variable
 */
export function set_var_from_num(num: NumericData, dest: NumericVar): void {
  loadVar(num, dest, 1);
}

/**
 * init_var_from_num() -
 *
 * Initialize a variable from packed db format. The digits array is not
 * copied, which saves some cycles when the resulting var is not modified.
 * Also, there's no need to call free_var(), as long as you don't assign any
 * other value to it (with set_var_* functions, or by using the var as the
 * destination of a function like add_var())
 *
 * CAUTION: Do not modify the digits buffer of a var initialized with this
 * function, e.g by calling round_var() or trunc_var(), as the changes will
 * propagate to the original Numeric! It's OK to use it as the destination
 * argument of one of the calculational functions, though.
 */
export function init_var_from_num(num: NumericData, dest: NumericVar): void {
  loadVar(num, dest, 0);
}

/**
 * set_var_from_var() -
 *
 * Copy one variable into another
 */
export function set_var_from_var(value: NumericVar, dest: NumericVar): void {
  let newbuf: Arr<number> = null;
  newbuf = numbers(Int16Array, value.ndigits + 1);
  newbuf[0] = 0; // spare digit for rounding
  if (value.ndigits > 0) {
    // else value->digits might be null
    copyNumbers(newbuf, 1, value.digits$, value.digits, "i16", value.ndigits * 2);
  }
  if (dest.buf !== null) {
    pfree(typed(dest.buf, "i16"));
  }
  dest.$set(value);
  dest.buf = newbuf;
  dest.digits$ = newbuf, dest.digits = 1;
}

/**
 * get_str_from_var() -
 *
 * Convert a var to text representation (guts of numeric_out).
 * The var is displayed to the number of digits indicated by its dscale.
 * Returns a palloc'd string.
 */
export function get_str_from_var(var_: NumericVar): Ptr {
  return writeNumeric(var_);
}

/**
 * get_str_from_var_sci() -
 *
 * Convert a var to a normalised scientific notation text representation.
 * This function does the heavy lifting for numeric_out_sci().
 *
 * This notation has the general form a * 10^b, where a is known as the
 * "significand" and b is known as the "exponent".
 *
 * Because we can't do superscript in ASCII (and because we want to copy
 * printf's behaviour) we display the exponent using E notation, with a
 * minimum of two exponent digits.
 *
 * For example, the value 1234 could be output as 1.2e+03.
 *
 * We assume that the exponent can fit into an int32.
 *
 * rscale is the number of decimal digits desired after the decimal point in
 * the output, negative values will be treated as meaning zero.
 *
 * Returns a palloc'd string.
 */
export function get_str_from_var_sci(var_: NumericVar, rscale: number): Ptr {
  let exponent: number = 0;
  let len: number = 0;
  let str: Ptr = null;
  let sig_out: Ptr = null;
  if (rscale < 0) {
    rscale = 0;
  }
  // Determine the exponent of this number in normalised form.
  //
  // This is the exponent required to represent the number with only one
  // significant digit before the decimal place.
  if (var_.ndigits > 0) {
    exponent = (var_.weight + 1) * DEC_DIGITS;
    // Compensate for leading decimal zeroes in the first numeric digit by
    // decrementing the exponent.
    exponent -= DEC_DIGITS - Math.trunc(log10(var_.digits$[var_.digits]));
  } else {
    // If var has no digits, then it must be zero.
    //
    // Zero doesn't technically have a meaningful exponent in normalised
    // notation, but we just display the exponent as zero for consistency
    // of output.
    exponent = 0;
  }
  const tmp_var = new NumericVar();
  // Divide var by 10^exponent to get the significand, rounding to rscale
  // decimal digits in the process.
  power_ten_int(exponent, tmp_var);
  div_var(var_, tmp_var, tmp_var, rscale, true, true);
  sig_out = get_str_from_var(tmp_var);
  free_var(tmp_var);
  // Allocate space for the result.
  //
  // In addition to the significand, we need room for the exponent
  // decoration ("e"), the sign of the exponent, up to 10 digits for the
  // exponent itself, and of course the null terminator.
  len = strlen(sig_out) + 13;
  str = palloc(len);
  pg_snprintf(str, len, "%se%+03d", sig_out, exponent);
  pfree(sig_out);
  return str;
}

/**
 * numericvar_serialize - serialize NumericVar to binary format
 *
 * At variable level, no checks are performed on the weight or dscale, allowing
 * us to pass around intermediate values with higher precision than supported
 * by the numeric type.  Note: this is incompatible with numeric_send/recv(),
 * which use 16-bit integers for these fields.
 */
export function numericvar_serialize(buf: StringInfoData, var_: NumericVar): void {
  let i: number = 0;
  pq_sendint32(buf, var_.ndigits >>> 0);
  pq_sendint32(buf, var_.weight >>> 0);
  pq_sendint32(buf, var_.sign >>> 0);
  pq_sendint32(buf, var_.dscale >>> 0);
  for (i = 0; i < var_.ndigits; i++) {
    pq_sendint16(buf, var_.digits$[var_.digits + i] & 0xffff);
  }
}

/** numericvar_deserialize - deserialize binary format to NumericVar */
export function numericvar_deserialize(buf: StringInfoData, var_: NumericVar): void {
  let len: number = 0;
  let i: number = 0;
  len = pq_getmsgint(buf, 4) | 0;
  alloc_var(var_, len); // sets var->ndigits
  var_.weight = pq_getmsgint(buf, 4) | 0;
  var_.sign = pq_getmsgint(buf, 4) | 0;
  var_.dscale = pq_getmsgint(buf, 4) | 0;
  for (i = 0; i < len; i++) {
    var_.digits$[var_.digits + i] = toInt16(pq_getmsgint(buf, 2));
  }
}

/**
 * duplicate_numeric() - copy a packed-format Numeric
 *
 * This will handle NaN and Infinity cases.
 */
export function duplicate_numeric(num: NumericData): NumericData {
  let res: NumericData = null;
  res = NumericData.palloc(VARSIZE(num));
  memcpy(res, num, VARSIZE(num));
  return res;
}

/**
 * make_result_safe() -
 *
 * Create the packed db numeric format in palloc()'d memory from
 * a variable.  This will handle NaN and Infinity cases.
 */
export function make_result_safe(var_: NumericVar, escontext: Node): NumericData {
  if ((var_.sign & NUMERIC_SIGN_MASK) !== NUMERIC_SPECIAL) {
    // truncate leading and trailing zeroes
    const d = var_.digits$;
    let at: number = var_.digits, n: number = var_.ndigits, weight: number = var_.weight;
    while (n > 0 && d[at] === 0) {
      at++;
      weight--;
      n--;
    }
    while (n > 0 && d[at + n - 1] === 0) {
      n--;
    }
    if (n === 0) {
      weight = 0;
    }
    if (weight >= -0x8000 && weight <= 0x7fff && var_.dscale <= NUMERIC_DSCALE_MAX) {
      return NumericData.of(storeVar(d, at, n, weight, n > 0 && var_.sign === NUMERIC_NEG, var_.dscale));
    }
  }
  let result: NumericData = null;
  let digits$: Arr<number> = var_.digits$, digits = var_.digits;
  let weight: number = var_.weight;
  let sign: number = var_.sign;
  let n: number = 0;
  let len: number = 0;
  if ((sign & NUMERIC_SIGN_MASK) === NUMERIC_SPECIAL) {
    // Verify valid special value.  This could be just an Assert, perhaps,
    // but it seems worthwhile to expend a few cycles to ensure that we
    // never write any nonzero reserved bits to disk.
    if (!(sign === NUMERIC_NAN || sign === NUMERIC_PINF || sign === NUMERIC_NINF)) {
      throw elog(21, $c, 7596, 'make_result_safe')("invalid numeric sign value 0x%x", sign);
    }
    result = NumericData.palloc(NUMERIC_HDRSZ_SHORT);
    SET_VARSIZE(result, NUMERIC_HDRSZ_SHORT);
    result.$m.setU16(result.$o + 4 /* choice.n_header */, sign & 0xffff);
    // the header word is all we need
    return result;
  }
  n = var_.ndigits;
  // truncate leading zeroes
  while (n > 0 && digits$[digits] === 0) {
    digits++;
    weight--;
    n--;
  }
  // truncate trailing zeroes
  while (n > 0 && digits$[digits + (n - 1)] === 0) {
    n--;
  }
  // If zero result, force to weight=0 and positive sign
  if (n === 0) {
    weight = 0;
    sign = NUMERIC_POS;
  }
  // Build the result
  if (var_.dscale <= 63 && weight <= 0x3f && weight >= -64) {
    len = NUMERIC_HDRSZ_SHORT + n * 2;
    result = NumericData.palloc(len);
    SET_VARSIZE(result, len);
    result.$m.setU16(result.$o + 4 /* choice.n_short.n_header */, ((sign === NUMERIC_NEG ? NUMERIC_SHORT | NUMERIC_SHORT_SIGN_MASK : NUMERIC_SHORT) | var_.dscale << NUMERIC_SHORT_DSCALE_SHIFT | (weight < 0 ? NUMERIC_SHORT_WEIGHT_SIGN_MASK : 0) | weight & NUMERIC_SHORT_WEIGHT_MASK) & 0xffff);
  } else {
    len = NUMERIC_HDRSZ + n * 2;
    result = NumericData.palloc(len);
    SET_VARSIZE(result, len);
    result.$m.setU16(result.$o + 4 /* choice.n_long.n_sign_dscale */, (sign | var_.dscale & NUMERIC_DSCALE_MASK) & 0xffff);
    result.$m.setI16(result.$o + 6 /* choice.n_long.n_weight */, toInt16(weight));
  }
  if (n > 0) {
    copyNumbers((result.$m.getU16(result.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? result.choice.n_short.n_data : result.choice.n_long.n_data, 0, digits$, digits, "i16", n * 2);
  }
  // Check for overflow of int16 fields
  if (((result.$m.getU16(result.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (result.$m.getU16(result.$o + 4 /* choice.n_short.n_header */) & 0x40 ? -64 : 0) | result.$m.getU16(result.$o + 4 /* choice.n_short.n_header */) & 0x3f : result.$m.getI16(result.$o + 6 /* choice.n_long.n_weight */)) !== weight || ((result.$m.getU16(result.$o + 4 /* choice.n_header */) & 0x8000) !== 0 ? (result.$m.getU16(result.$o + 4 /* choice.n_short.n_header */) & 0x1f80) >> 7 : result.$m.getU16(result.$o + 4 /* choice.n_long.n_sign_dscale */) & 0x3fff) !== var_.dscale) {
    errsave(escontext, $c, 7658, 'make_result_safe')?.(errcode(50331778), errmsg("value overflows numeric format"));
    return null;
  }
  return result;
}

/**
 * make_result() -
 *
 * An interface to make_result_safe() without "escontext" argument.
 */
export function make_result(var_: NumericVar): NumericData {
  return make_result_safe(var_, null);
}

/**
 * apply_typmod() -
 *
 * Do bounds checking and rounding according to the specified typmod.
 * Note that this is only applied to normal finite values.
 *
 * Returns true on success, false on failure (if escontext points to an
 * ErrorSaveContext; otherwise errors are thrown).
 */
export function apply_typmod(var_: NumericVar, typmod: number, escontext: Node): boolean {
  let precision: number = 0;
  let scale: number = 0;
  let maxdigits: number = 0;
  let ddigits: number = 0;
  let i: number = 0;
  // Do nothing if we have an invalid typmod
  if (!is_valid_numeric_typmod(typmod)) {
    return true;
  }
  precision = numeric_typmod_precision(typmod);
  scale = numeric_typmod_scale(typmod);
  maxdigits = precision - scale;
  // Round to target scale (and set var->dscale)
  round_var(var_, scale);
  // but don't allow var->dscale to be negative
  if (var_.dscale < 0) {
    var_.dscale = 0;
  }
  // Check for overflow - note we can't do this before rounding, because
  // rounding could raise the weight.  Also note that the var's weight could
  // be inflated by leading zeroes, which will be stripped before storage
  // but perhaps might not have been yet. In any case, we must recognize a
  // true zero, whose weight doesn't mean anything.
  ddigits = (var_.weight + 1) * DEC_DIGITS;
  if (ddigits > maxdigits) {
    // Determine true weight; and check for all-zero result
    for (i = 0; i < var_.ndigits; i++) {
      const dig: number = var_.digits$[var_.digits + i];
      if (dig) {
        // Adjust for any high-order decimal zero digits
        if (dig < 10) {
          ddigits -= 3;
        } else if (dig < 100) {
          ddigits -= 2;
        } else if (dig < 1000) {
          ddigits -= 1;
        }
        if (ddigits > maxdigits) {
          errsave(escontext, $c, 7746, 'apply_typmod')?.(errcode(50331778), errmsg("numeric field overflow"), errdetail("A field with precision %d, scale %d must round to an absolute value less than %s%d.", precision, scale, maxdigits ? $("10^") : $(""), maxdigits ? maxdigits : 1));
          return false;
        }
        // Display 10^0 as 1
        break;
      }
      ddigits -= DEC_DIGITS;
    }
  }
  return true;
}

/**
 * apply_typmod_special() -
 *
 * Do bounds checking according to the specified typmod, for an Inf or NaN.
 * For convenience of most callers, the value is presented in packed form.
 *
 * Returns true on success, false on failure (if escontext points to an
 * ErrorSaveContext; otherwise errors are thrown).
 */
export function apply_typmod_special(num: NumericData, typmod: number, escontext: Node): boolean {
  let precision: number = 0;
  let scale: number = 0; // caller error if not
  // NaN is allowed regardless of the typmod; that's rather dubious perhaps,
  // but it's a longstanding behavior.  Inf is rejected if we have any
  // typmod restriction, since an infinity shouldn't be claimed to fit in
  // any finite number of digits.
  if (num.$m.getU16(num.$o + 4 /* choice.n_header */) === 0xc000) {
    return true;
  }
  // Do nothing if we have a default typmod (-1)
  if (!is_valid_numeric_typmod(typmod)) {
    return true;
  }
  precision = numeric_typmod_precision(typmod);
  scale = numeric_typmod_scale(typmod);
  errsave(escontext, $c, 7797, 'apply_typmod_special')?.(errcode(50331778), errmsg("numeric field overflow"), errdetail("A field with precision %d, scale %d cannot hold an infinite value.", precision, scale));
  return false;
}

/**
 * Convert numeric to int8, rounding if needed.
 *
 * If overflow, return false (no error is raised).  Return true if okay.
 */
export function numericvar_to_int64(var_: NumericVar, result: Arr<bigint>): boolean {
  let $b: bigint;
  let digits$: Arr<number> = null, digits = 0;
  let ndigits: number = 0;
  let weight: number = 0;
  let i: number = 0;
  let val: bigint = 0n;
  let neg: boolean = false;
  const rounded = new NumericVar();
  // Round to nearest integer
  set_var_from_var(var_, rounded);
  round_var(rounded, 0);
  // Check for zero input
  strip_var(rounded);
  ndigits = rounded.ndigits;
  if (ndigits === 0) {
    result[0] = 0n;
    free_var(rounded);
    return true;
  }
  // For input like 10000000000, we must treat stripped digits as real. So
  // the loop assumes there are weight+1 digits before the decimal point.
  weight = rounded.weight;
  // Construct the result. To avoid issues with converting a value
  // corresponding to INT64_MIN (which can't be represented as a positive 64
  // bit two's complement integer), accumulate value as a negative number.
  digits$ = rounded.digits$, digits = rounded.digits;
  neg = rounded.sign === NUMERIC_NEG;
  val = BigInt(-digits$[digits]);
  for (i = 1; i <= weight; i++) {
    if (($b = val * 10000n) !== (val = BigInt.asIntN(64, $b))) {
      free_var(rounded);
      return false;
    }
    if (i < ndigits) {
      if (($b = val - BigInt(digits$[digits + i])) !== (val = BigInt.asIntN(64, $b))) {
        free_var(rounded);
        return false;
      }
    }
  }
  free_var(rounded);
  if (!neg) {
    if (val === -9223372036854775808n) {
      return false;
    }
    val = BigInt.asIntN(64, -val);
  }
  result[0] = val;
  return true;
}

/** Convert int8 value to numeric. */
export function int64_to_numericvar(val: bigint, var_: NumericVar): void {
  if (integerVar(val, var_)) {
    return;
  }
  let uval: bigint = 0n;
  let newuval: bigint = 0n;
  let ptr$: Arr<number> = null, ptr = 0;
  let ndigits: number = 0;
  // int64 can require at most 19 decimal digits; add one for safety
  alloc_var(var_, Math.trunc(20 / DEC_DIGITS));
  if (val < 0n) {
    var_.sign = NUMERIC_NEG;
    uval = pg_abs_s64(val);
  } else {
    var_.sign = NUMERIC_POS;
    uval = BigInt.asUintN(64, val);
  }
  var_.dscale = 0;
  if (val === 0n) {
    var_.ndigits = 0;
    var_.weight = 0;
    return;
  }
  ptr$ = var_.digits$, ptr = var_.digits + var_.ndigits;
  ndigits = 0;
  do {
    ptr--;
    ndigits++;
    newuval = uval / 10000n;
    ptr$[ptr] = Number(BigInt.asIntN(16, BigInt.asUintN(64, uval - BigInt.asUintN(64, newuval * 10000n))));
    uval = newuval;
  } while (uval);
  var_.digits$ = ptr$, var_.digits = ptr;
  var_.ndigits = ndigits;
  var_.weight = ndigits - 1;
}

/**
 * Convert numeric to uint64, rounding if needed.
 *
 * If overflow, return false (no error is raised).  Return true if okay.
 */
export function numericvar_to_uint64(var_: NumericVar, result: Arr<bigint>): boolean {
  let $b: bigint;
  let digits$: Arr<number> = null, digits = 0;
  let ndigits: number = 0;
  let weight: number = 0;
  let i: number = 0;
  let val: bigint = 0n;
  const rounded = new NumericVar();
  // Round to nearest integer
  set_var_from_var(var_, rounded);
  round_var(rounded, 0);
  // Check for zero input
  strip_var(rounded);
  ndigits = rounded.ndigits;
  if (ndigits === 0) {
    result[0] = 0n;
    free_var(rounded);
    return true;
  }
  // Check for negative input
  if (rounded.sign === NUMERIC_NEG) {
    free_var(rounded);
    return false;
  }
  // For input like 10000000000, we must treat stripped digits as real. So
  // the loop assumes there are weight+1 digits before the decimal point.
  weight = rounded.weight;
  // Construct the result
  digits$ = rounded.digits$, digits = rounded.digits;
  val = BigInt.asUintN(64, BigInt(digits$[digits]));
  for (i = 1; i <= weight; i++) {
    if (($b = val * 10000n) !== (val = BigInt.asUintN(64, $b))) {
      free_var(rounded);
      return false;
    }
    if (i < ndigits) {
      if (($b = val + BigInt.asUintN(64, BigInt(digits$[digits + i]))) !== (val = BigInt.asUintN(64, $b))) {
        free_var(rounded);
        return false;
      }
    }
  }
  free_var(rounded);
  result[0] = val;
  return true;
}

/** Convert 128 bit integer to numeric. */
export function int128_to_numericvar(val_in: INT128, var_: NumericVar): void {
  const val = [val_in];
  let sign: number = 0;
  let ptr$: Arr<number> = null, ptr = 0;
  let ndigits: number = 0;
  const dig = [0];
  // int128 can require at most 39 decimal digits; add one for safety
  alloc_var(var_, Math.trunc(40 / DEC_DIGITS));
  sign = int128_sign(val[0]);
  var_.sign = sign < 0 ? NUMERIC_NEG : NUMERIC_POS;
  var_.dscale = 0;
  if (sign === 0) {
    var_.ndigits = 0;
    var_.weight = 0;
    return;
  }
  ptr$ = var_.digits$, ptr = var_.digits + var_.ndigits;
  ndigits = 0;
  do {
    ptr--;
    ndigits++;
    int128_div_mod_int32(val, NBASE, dig);
    ptr$[ptr] = toInt16(abs(dig[0]));
  } while (!int128_is_zero(val[0]));
  var_.digits$ = ptr$, var_.digits = ptr;
  var_.ndigits = ndigits;
  var_.weight = ndigits - 1;
}

/** Convert a NumericVar to float8; if out of range, return +/- HUGE_VAL */
export function numericvar_to_double_no_overflow(var_: NumericVar): number {
  let tmp: Ptr = null;
  let val: number = 0;
  const endptr = [null] as Arr<Ptr>;
  tmp = get_str_from_var(var_);
  // unlike float8in, we ignore ERANGE from strtod
  val = strtod(tmp, endptr);
  if (endptr[0].$i8(0) !== 0 /* \x0 */) {
    // shouldn't happen ...
    throw ereport(21, $c, 8052, 'numericvar_to_double_no_overflow')(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "double precision", tmp));
  }
  pfree(tmp);
  return val;
}

/**
 * cmp_var() -
 *
 * Compare two values on variable level.  We assume zeroes have been
 * truncated to no digits.
 */
export function cmp_var(var1: NumericVar, var2: NumericVar): number {
  return cmp_var_common(subArr(var1.digits$, var1.digits), var1.ndigits, var1.weight, var1.sign, subArr(var2.digits$, var2.digits), var2.ndigits, var2.weight, var2.sign);
}

/**
 * cmp_var_common() -
 *
 * Main routine of cmp_var(). This function can be used by both
 * NumericVar and Numeric.
 */
export function cmp_var_common(var1digits: Arr<number>, var1ndigits: number, var1weight: number, var1sign: number, var2digits: Arr<number>, var2ndigits: number, var2weight: number, var2sign: number): number {
  if (var1ndigits === 0) {
    if (var2ndigits === 0) {
      return 0;
    }
    if (var2sign === NUMERIC_NEG) {
      return 1;
    }
    return -1;
  }
  if (var2ndigits === 0) {
    if (var1sign === NUMERIC_POS) {
      return 1;
    }
    return -1;
  }
  if (var1sign === NUMERIC_POS) {
    if (var2sign === NUMERIC_NEG) {
      return 1;
    }
    return cmp_abs_common(var1digits, var1ndigits, var1weight, var2digits, var2ndigits, var2weight);
  }
  if (var2sign === NUMERIC_POS) {
    return -1;
  }
  return cmp_abs_common(var2digits, var2ndigits, var2weight, var1digits, var1ndigits, var1weight);
}

/**
 * add_var() -
 *
 * Full version of add functionality on variable level (handling signs).
 * result might point to one of the operands too without danger.
 */
export function add_var(var1: NumericVar, var2: NumericVar, result: NumericVar): void {
  // Decide on the signs of the two variables what to do
  if (var1.sign === NUMERIC_POS) {
    if (var2.sign === NUMERIC_POS) {
      // Both are positive result = +(ABS(var1) + ABS(var2))
      add_abs(var1, var2, result);
      result.sign = NUMERIC_POS;
    } else {
      // var1 is positive, var2 is negative Must compare absolute values
      switch (cmp_abs(var1, var2)) {
        case 0:
          // ABS(var1) == ABS(var2)
          // result = ZERO
          zero_var(result);
          result.dscale = var1.dscale > var2.dscale ? var1.dscale : var2.dscale;
          break;
        case 1:
          // ABS(var1) > ABS(var2)
          // result = +(ABS(var1) - ABS(var2))
          sub_abs(var1, var2, result);
          result.sign = NUMERIC_POS;
          break;
        case -1:
          // ABS(var1) < ABS(var2)
          // result = -(ABS(var2) - ABS(var1))
          sub_abs(var2, var1, result);
          result.sign = NUMERIC_NEG;
          break;
      }
    }
  } else {
    if (var2.sign === NUMERIC_POS) {
      // var1 is negative, var2 is positive
      // Must compare absolute values
      switch (cmp_abs(var1, var2)) {
        case 0:
          // ABS(var1) == ABS(var2)
          // result = ZERO
          zero_var(result);
          result.dscale = var1.dscale > var2.dscale ? var1.dscale : var2.dscale;
          break;
        case 1:
          // ABS(var1) > ABS(var2)
          // result = -(ABS(var1) - ABS(var2))
          sub_abs(var1, var2, result);
          result.sign = NUMERIC_NEG;
          break;
        case -1:
          // ABS(var1) < ABS(var2)
          // result = +(ABS(var2) - ABS(var1))
          sub_abs(var2, var1, result);
          result.sign = NUMERIC_POS;
          break;
      }
    } else {
      // Both are negative
      // result = -(ABS(var1) + ABS(var2))
      add_abs(var1, var2, result);
      result.sign = NUMERIC_NEG;
    }
  }
}

/**
 * sub_var() -
 *
 * Full version of sub functionality on variable level (handling signs).
 * result might point to one of the operands too without danger.
 */
export function sub_var(var1: NumericVar, var2: NumericVar, result: NumericVar): void {
  // Decide on the signs of the two variables what to do
  if (var1.sign === NUMERIC_POS) {
    if (var2.sign === NUMERIC_NEG) {
      // var1 is positive, var2 is negative
      // result = +(ABS(var1) + ABS(var2))
      add_abs(var1, var2, result);
      result.sign = NUMERIC_POS;
    } else {
      // Both are positive
      // Must compare absolute values
      switch (cmp_abs(var1, var2)) {
        case 0:
          // ABS(var1) == ABS(var2)
          // result = ZERO
          zero_var(result);
          result.dscale = var1.dscale > var2.dscale ? var1.dscale : var2.dscale;
          break;
        case 1:
          // ABS(var1) > ABS(var2)
          // result = +(ABS(var1) - ABS(var2))
          sub_abs(var1, var2, result);
          result.sign = NUMERIC_POS;
          break;
        case -1:
          // ABS(var1) < ABS(var2)
          // result = -(ABS(var2) - ABS(var1))
          sub_abs(var2, var1, result);
          result.sign = NUMERIC_NEG;
          break;
      }
    }
  } else {
    if (var2.sign === NUMERIC_NEG) {
      // Both are negative
      // Must compare absolute values
      switch (cmp_abs(var1, var2)) {
        case 0:
          // ABS(var1) == ABS(var2)
          // result = ZERO
          zero_var(result);
          result.dscale = var1.dscale > var2.dscale ? var1.dscale : var2.dscale;
          break;
        case 1:
          // ABS(var1) > ABS(var2)
          // result = -(ABS(var1) - ABS(var2))
          sub_abs(var1, var2, result);
          result.sign = NUMERIC_NEG;
          break;
        case -1:
          // ABS(var1) < ABS(var2)
          // result = +(ABS(var2) - ABS(var1))
          sub_abs(var2, var1, result);
          result.sign = NUMERIC_POS;
          break;
      }
    } else {
      // var1 is negative, var2 is positive
      // result = -(ABS(var1) + ABS(var2))
      add_abs(var1, var2, result);
      result.sign = NUMERIC_NEG;
    }
  }
}

/**
 * mul_var() -
 *
 * Multiplication on variable level. Product of var1 * var2 is stored
 * in result.  Result is rounded to no more than rscale fractional digits.
 */
export function mul_var(var1: NumericVar, var2: NumericVar, result: NumericVar, rscale: number): void {
  if (var1.ndigits > var2.ndigits) {
    [var1, var2] = [var2, var1];
  }
  const var1ndigits: number = var1.ndigits, var2ndigits: number = var2.ndigits;
  const var1digits = var1.digits$, at1 = var1.digits, var2digits = var2.digits$, at2 = var2.digits;
  if (var1ndigits === 0) {
    zero_var(result);
    result.dscale = rscale;
    return;
  }
  // If var1 has 1-6 digits and the exact result was requested, delegate to mul_var_short() which uses a faster direct multiplication algorithm.
  if (var1ndigits <= 6 && rscale === var1.dscale + var2.dscale) {
    mul_var_short(var1, var2, result);
    return;
  }
  const res_sign = var1.sign === var2.sign ? NUMERIC_POS : NUMERIC_NEG;
  // Determine the number of result digit pairs to compute, as mul_var() in C does.
  const var1ndigitpairs = (var1ndigits + 1) >> 1, var2ndigitpairs = (var2ndigits + 1) >> 1;
  let res_ndigits = var1ndigits + var2ndigits, res_ndigitpairs = (res_ndigits >> 1) + 1;
  const pair_offset = res_ndigitpairs - var1ndigitpairs - var2ndigitpairs + 1;
  const res_weight = var1.weight + var2.weight + 1 + 2 * res_ndigitpairs - res_ndigits - (var1ndigits & 1) - (var2ndigits & 1);
  const maxdigits = res_weight + 1 + Math.trunc((rscale + DEC_DIGITS - 1) / DEC_DIGITS) + MUL_GUARD_DIGITS;
  res_ndigitpairs = Math.min(res_ndigitpairs, Math.trunc(maxdigits / 2) + 1);
  res_ndigits = 2 * res_ndigitpairs;
  if (res_ndigitpairs <= pair_offset) {
    // All input digits will be ignored; so result is zero
    zero_var(result);
    result.dscale = rscale;
    return;
  }
  const sum = new Float64Array(res_ndigits);
  for (let i1 = Math.min(var1ndigitpairs, res_ndigitpairs - pair_offset) * 2 - 1; i1 >= 0; i1--) {
    const digit = i1 < var1ndigits ? var1digits[at1 + i1] : 0;
    if (digit === 0) {
      continue;
    }
    const at = 2 * pair_offset + i1 - 1, n = Math.min(var2ndigits, 2 * (res_ndigitpairs - (i1 >> 1) - pair_offset));
    for (let i2 = 0; i2 < n; i2++) {
      sum[at + i2] += digit * var2digits[at2 + i2];
    }
  }
  // Now do the carry propagation
  alloc_var(result, res_ndigits);
  const res_digits = result.digits$, at = result.digits;
  let carry = 0;
  for (let i = res_ndigits - 1; i >= 0; i--) {
    const newdig = sum[i] + carry;
    carry = Math.floor(newdig / NBASE);
    res_digits[at + i] = newdig - carry * NBASE;
  }
  // Finally, round the result to the requested precision.
  result.weight = res_weight;
  result.sign = res_sign;
  round_var(result, rscale);
  strip_var(result);
}

/**
 * mul_var_short() -
 *
 * Special-case multiplication function used when var1 has 1-6 digits, var2
 * has at least as many digits as var1, and the exact product var1 * var2 is
 * requested.
 */
export function mul_var_short(var1: NumericVar, var2: NumericVar, result: NumericVar): void {
  const var1ndigits: number = var1.ndigits;
  const var2ndigits: number = var2.ndigits;
  let var1digits$: Arr<number> = var1.digits$, var1digits = var1.digits;
  let var2digits$: Arr<number> = var2.digits$, var2digits = var2.digits;
  let res_sign: number = 0;
  let res_weight: number = 0;
  let res_ndigits: number = 0;
  let res_buf: Arr<number> = null;
  let res_digits$: Arr<number> = null, res_digits = 0;
  let carry: number = 0;
  let term: number = 0;
  // Check preconditions
  // Determine the result sign, weight, and number of digits to calculate.
  // The weight figured here is correct if the product has no leading zero
  // digits; otherwise strip_var() will fix things up.  Note that, unlike
  // mul_var(), we do not need to allocate an extra output digit, because we
  // are not rounding here.
  if (var1.sign === var2.sign) {
    res_sign = NUMERIC_POS;
  } else {
    res_sign = NUMERIC_NEG;
  }
  res_weight = var1.weight + var2.weight + 1;
  res_ndigits = var1ndigits + var2ndigits;
  // Allocate result digit array
  res_buf = numbers(Int16Array, res_ndigits + 1);
  res_buf[0] = 0; // spare digit for later rounding
  res_digits$ = res_buf, res_digits = 1;
  // Compute the result digits in reverse, in one pass, propagating the
  // carry up as we go.  The i'th result digit consists of the sum of the
  // products var1digits[i1] * var2digits[i2] for which i = i1 + i2 + 1.
  switch (var1ndigits) {
    case 1:
      // 1-digit case:
      //   var1ndigits = 1
      //   var2ndigits >= 1
      //   res_ndigits = var2ndigits + 1
      for (let i: number = var2ndigits - 1; i >= 0; i--) {
        term = ((var1digits$[var1digits] * var2digits$[var2digits + i] >>> 0) + carry) >>> 0;
        res_digits$[res_digits + (i + 1)] = toInt16(term % NBASE);
        carry = (term / NBASE) >>> 0;
      }
      res_digits$[res_digits] = toInt16(carry);
      break;
    case 2:
      // 2-digit case:
      //   var1ndigits = 2
      //   var2ndigits >= 2
      //   res_ndigits = var2ndigits + 2
      // last result digit and carry
      term = var1digits$[var1digits + 1] * var2digits$[var2digits + (var2ndigits - 1)] >>> 0;
      res_digits$[res_digits + (res_ndigits - 1)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      // remaining digits, except for the first two
      for (let i: number = var2ndigits - 1; i >= 1; i--) {
        term = ((var1digits$[var1digits] * var2digits$[var2digits + i] + var1digits$[var1digits + 1] * var2digits$[var2digits + (i - 1)] >>> 0) + carry) >>> 0;
        res_digits$[res_digits + (i + 1)] = toInt16(term % NBASE);
        carry = (term / NBASE) >>> 0;
      }
      break;
    case 3:
      // 3-digit case:
      //   var1ndigits = 3
      //   var2ndigits >= 3
      //   res_ndigits = var2ndigits + 3
      // last two result digits
      term = var1digits$[var1digits + 2] * var2digits$[var2digits + (var2ndigits - 1)] >>> 0;
      res_digits$[res_digits + (res_ndigits - 1)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      term = ((var1digits$[var1digits + 1] * var2digits$[var2digits + (var2ndigits - 1)] + var1digits$[var1digits + 2] * var2digits$[var2digits + (var2ndigits - 1 - 1)] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + (res_ndigits - 2)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      // remaining digits, except for the first three
      for (let i: number = var2ndigits - 1; i >= 2; i--) {
        term = ((var1digits$[var1digits] * var2digits$[var2digits + i] + var1digits$[var1digits + 1] * var2digits$[var2digits + (i - 1)] + var1digits$[var1digits + 2] * var2digits$[var2digits + (i - 2)] >>> 0) + carry) >>> 0;
        res_digits$[res_digits + (i + 1)] = toInt16(term % NBASE);
        carry = (term / NBASE) >>> 0;
      }
      break;
    case 4:
      // 4-digit case:
      //   var1ndigits = 4
      //   var2ndigits >= 4
      //   res_ndigits = var2ndigits + 4
      // last three result digits
      term = var1digits$[var1digits + 3] * var2digits$[var2digits + (var2ndigits - 1)] >>> 0;
      res_digits$[res_digits + (res_ndigits - 1)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      term = ((var1digits$[var1digits + 2] * var2digits$[var2digits + (var2ndigits - 1)] + var1digits$[var1digits + 3] * var2digits$[var2digits + (var2ndigits - 1 - 1)] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + (res_ndigits - 2)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      term = ((var1digits$[var1digits + 1] * var2digits$[var2digits + (var2ndigits - 1)] + var1digits$[var1digits + 2] * var2digits$[var2digits + (var2ndigits - 1 - 1)] + var1digits$[var1digits + 3] * var2digits$[var2digits + (var2ndigits - 1 - 2)] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + (res_ndigits - 3)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      // remaining digits, except for the first four
      for (let i: number = var2ndigits - 1; i >= 3; i--) {
        term = ((var1digits$[var1digits] * var2digits$[var2digits + i] + var1digits$[var1digits + 1] * var2digits$[var2digits + (i - 1)] + var1digits$[var1digits + 2] * var2digits$[var2digits + (i - 2)] + var1digits$[var1digits + 3] * var2digits$[var2digits + (i - 3)] >>> 0) + carry) >>> 0;
        res_digits$[res_digits + (i + 1)] = toInt16(term % NBASE);
        carry = (term / NBASE) >>> 0;
      }
      break;
    case 5:
      // 5-digit case:
      //   var1ndigits = 5
      //   var2ndigits >= 5
      //   res_ndigits = var2ndigits + 5
      // last four result digits
      term = var1digits$[var1digits + 4] * var2digits$[var2digits + (var2ndigits - 1)] >>> 0;
      res_digits$[res_digits + (res_ndigits - 1)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      term = ((var1digits$[var1digits + 3] * var2digits$[var2digits + (var2ndigits - 1)] + var1digits$[var1digits + 4] * var2digits$[var2digits + (var2ndigits - 1 - 1)] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + (res_ndigits - 2)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      term = ((var1digits$[var1digits + 2] * var2digits$[var2digits + (var2ndigits - 1)] + var1digits$[var1digits + 3] * var2digits$[var2digits + (var2ndigits - 1 - 1)] + var1digits$[var1digits + 4] * var2digits$[var2digits + (var2ndigits - 1 - 2)] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + (res_ndigits - 3)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      term = ((var1digits$[var1digits + 1] * var2digits$[var2digits + (var2ndigits - 1)] + var1digits$[var1digits + 2] * var2digits$[var2digits + (var2ndigits - 1 - 1)] + var1digits$[var1digits + 3] * var2digits$[var2digits + (var2ndigits - 1 - 2)] + var1digits$[var1digits + 4] * var2digits$[var2digits + (var2ndigits - 1 - 3)] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + (res_ndigits - 4)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      // remaining digits, except for the first five
      for (let i: number = var2ndigits - 1; i >= 4; i--) {
        term = ((var1digits$[var1digits] * var2digits$[var2digits + i] + var1digits$[var1digits + 1] * var2digits$[var2digits + (i - 1)] + var1digits$[var1digits + 2] * var2digits$[var2digits + (i - 2)] + var1digits$[var1digits + 3] * var2digits$[var2digits + (i - 3)] + var1digits$[var1digits + 4] * var2digits$[var2digits + (i - 4)] >>> 0) + carry) >>> 0;
        res_digits$[res_digits + (i + 1)] = toInt16(term % NBASE);
        carry = (term / NBASE) >>> 0;
      }
      break;
    case 6:
      // 6-digit case:
      //   var1ndigits = 6
      //   var2ndigits >= 6
      //   res_ndigits = var2ndigits + 6
      // last five result digits
      term = var1digits$[var1digits + 5] * var2digits$[var2digits + (var2ndigits - 1)] >>> 0;
      res_digits$[res_digits + (res_ndigits - 1)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      term = ((var1digits$[var1digits + 4] * var2digits$[var2digits + (var2ndigits - 1)] + var1digits$[var1digits + 5] * var2digits$[var2digits + (var2ndigits - 1 - 1)] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + (res_ndigits - 2)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      term = ((var1digits$[var1digits + 3] * var2digits$[var2digits + (var2ndigits - 1)] + var1digits$[var1digits + 4] * var2digits$[var2digits + (var2ndigits - 1 - 1)] + var1digits$[var1digits + 5] * var2digits$[var2digits + (var2ndigits - 1 - 2)] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + (res_ndigits - 3)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      term = ((var1digits$[var1digits + 2] * var2digits$[var2digits + (var2ndigits - 1)] + var1digits$[var1digits + 3] * var2digits$[var2digits + (var2ndigits - 1 - 1)] + var1digits$[var1digits + 4] * var2digits$[var2digits + (var2ndigits - 1 - 2)] + var1digits$[var1digits + 5] * var2digits$[var2digits + (var2ndigits - 1 - 3)] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + (res_ndigits - 4)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      term = ((var1digits$[var1digits + 1] * var2digits$[var2digits + (var2ndigits - 1)] + var1digits$[var1digits + 2] * var2digits$[var2digits + (var2ndigits - 1 - 1)] + var1digits$[var1digits + 3] * var2digits$[var2digits + (var2ndigits - 1 - 2)] + var1digits$[var1digits + 4] * var2digits$[var2digits + (var2ndigits - 1 - 3)] + var1digits$[var1digits + 5] * var2digits$[var2digits + (var2ndigits - 1 - 4)] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + (res_ndigits - 5)] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
      // remaining digits, except for the first six
      for (let i: number = var2ndigits - 1; i >= 5; i--) {
        term = ((var1digits$[var1digits] * var2digits$[var2digits + i] + var1digits$[var1digits + 1] * var2digits$[var2digits + (i - 1)] + var1digits$[var1digits + 2] * var2digits$[var2digits + (i - 2)] + var1digits$[var1digits + 3] * var2digits$[var2digits + (i - 3)] + var1digits$[var1digits + 4] * var2digits$[var2digits + (i - 4)] + var1digits$[var1digits + 5] * var2digits$[var2digits + (i - 5)] >>> 0) + carry) >>> 0;
        res_digits$[res_digits + (i + 1)] = toInt16(term % NBASE);
        carry = (term / NBASE) >>> 0;
      }
      break;
  }
  // Finally, for var1ndigits > 1, compute the remaining var1ndigits most
  // significant result digits.
  switch (var1ndigits) {
    case 6:
      term = ((var1digits$[var1digits] * var2digits$[var2digits + 4] + var1digits$[var1digits + 1] * var2digits$[var2digits + 3] + var1digits$[var1digits + 2] * var2digits$[var2digits + 2] + var1digits$[var1digits + 3] * var2digits$[var2digits + 1] + var1digits$[var1digits + 4] * var2digits$[var2digits] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + 5] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
    case 5:
      term = ((var1digits$[var1digits] * var2digits$[var2digits + 3] + var1digits$[var1digits + 1] * var2digits$[var2digits + 2] + var1digits$[var1digits + 2] * var2digits$[var2digits + 1] + var1digits$[var1digits + 3] * var2digits$[var2digits] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + 4] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
    case 4:
      term = ((var1digits$[var1digits] * var2digits$[var2digits + 2] + var1digits$[var1digits + 1] * var2digits$[var2digits + 1] + var1digits$[var1digits + 2] * var2digits$[var2digits] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + 3] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
    case 3:
      term = ((var1digits$[var1digits] * var2digits$[var2digits + 1] + var1digits$[var1digits + 1] * var2digits$[var2digits] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + 2] = toInt16(term % NBASE);
      carry = (term / NBASE) >>> 0;
    case 2:
      term = ((var1digits$[var1digits] * var2digits$[var2digits] >>> 0) + carry) >>> 0;
      res_digits$[res_digits + 1] = toInt16(term % NBASE);
      res_digits$[res_digits] = toInt16((term / NBASE) >>> 0);
      break;
  }
  // Store the product in result
  if (result.buf !== null) {
    pfree(typed(result.buf, "i16"));
  }
  result.ndigits = res_ndigits;
  result.buf = res_buf;
  result.digits$ = res_digits$, result.digits = res_digits;
  result.weight = res_weight;
  result.sign = res_sign;
  result.dscale = var1.dscale + var2.dscale;
  // Strip leading and trailing zeroes
  strip_var(result);
}

/**
 * div_var() -
 *
 * Compute the quotient var1 / var2 to rscale fractional digits.
 *
 * If "round" is true, the result is rounded at the rscale'th digit; if
 * false, it is truncated (towards zero) at that digit.
 *
 * If "exact" is true, the exact result is computed to the specified rscale;
 * if false, successive quotient digits are approximated up to rscale plus
 * DIV_GUARD_DIGITS extra digits, ignoring all contributions from digits to
 * the right of that, before rounding or truncating to the specified rscale.
 * This can be significantly faster, and usually gives the same result as the
 * exact computation, but it may occasionally be off by one in the final
 * digit, if contributions from the ignored digits would have propagated
 * through the guard digits.  This is good enough for the transcendental
 * functions, where small errors are acceptable.
 */
export function div_var(var1: NumericVar, var2: NumericVar, result: NumericVar, rscale: number, round: boolean, exact: boolean): void {
  const var1ndigits: number = var1.ndigits;
  const var2ndigits: number = var2.ndigits;
  let res_sign: number = 0;
  let res_weight: number = 0;
  let res_ndigits: number = 0;
  let var1ndigitpairs: number = 0;
  let var2ndigitpairs: number = 0;
  let res_ndigitpairs: number = 0;
  let div_ndigitpairs: number = 0;
  let dividend: Arr<bigint> = null;
  let divisor$: Arr<number> = null, divisor = 0;
  let fdivisor: number = 0;
  let fdivisorinverse: number = 0;
  let fdividend: number = 0;
  let fquotient: number = 0;
  let maxdiv: bigint = 0n;
  let qi: number = 0;
  let qdigit: number = 0;
  let carry: bigint = 0n;
  let newdig: bigint = 0n;
  let remainder: Arr<bigint> = null;
  let res_digits$: Arr<number> = null, res_digits = 0;
  let i: number = 0;
  // First of all division by zero check; we must not be handed an
  // unnormalized divisor.
  if (var2ndigits === 0 || var2.digits$[var2.digits] === 0) {
    throw ereport(21, $c, 8977, 'div_var')(errcode(33816706), errmsg("division by zero"));
  }
  // If the divisor has just one or two digits, delegate to div_var_int(),
  // which uses fast short division.
  //
  // Similarly, on platforms with 128-bit integer support, delegate to
  // div_var_int64() for divisors with three or four digits.
  if (var2ndigits <= 2) {
    let idivisor: number = 0;
    let idivisor_weight: number = 0;
    idivisor = var2.digits$[var2.digits];
    idivisor_weight = var2.weight;
    if (var2ndigits === 2) {
      idivisor = idivisor * NBASE + var2.digits$[var2.digits + 1];
      idivisor_weight--;
    }
    if (var2.sign === NUMERIC_NEG) {
      idivisor = -idivisor;
    }
    div_var_int(var1, idivisor, idivisor_weight, result, rscale, round);
    return;
  }
  if (var2ndigits <= 4) {
    let idivisor: bigint = 0n;
    let idivisor_weight: number = 0;
    idivisor = BigInt(var2.digits$[var2.digits]);
    idivisor_weight = var2.weight;
    for (i = 1; i < var2ndigits; i++) {
      idivisor = BigInt.asIntN(64, BigInt.asIntN(64, idivisor * 10000n) + BigInt(var2.digits$[var2.digits + i]));
      idivisor_weight--;
    }
    if (var2.sign === NUMERIC_NEG) {
      idivisor = BigInt.asIntN(64, -idivisor);
    }
    div_var_int64(var1, idivisor, idivisor_weight, result, rscale, round);
    return;
  }
  // Otherwise, perform full long division.
  // Result zero check
  if (var1ndigits === 0) {
    zero_var(result);
    result.dscale = rscale;
    return;
  }
  // The approximate computation can be significantly faster than the exact
  // one, since the working dividend is var2ndigitpairs base-NBASE^2 digits
  // shorter below.  However, that comes with the tradeoff of computing
  // DIV_GUARD_DIGITS extra base-NBASE result digits.  Ignoring all other
  // overheads, that suggests that, in theory, the approximate computation
  // will only be faster than the exact one when var2ndigits is greater than
  // 2 * (DIV_GUARD_DIGITS + 1), independent of the size of var1.
  //
  // Thus, we're better off doing an exact computation when var2 is shorter
  // than this.  Empirically, it has been found that the exact threshold is
  // a little higher, due to other overheads in the outer division loop.
  if (var2ndigits <= 12) {
    exact = true;
  }
  // Determine the result sign, weight and number of digits to calculate.
  // The weight figured here is correct if the emitted quotient has no
  // leading zero digits; otherwise strip_var() will fix things up.
  if (var1.sign === var2.sign) {
    res_sign = NUMERIC_POS;
  } else {
    res_sign = NUMERIC_NEG;
  }
  res_weight = var1.weight - var2.weight + 1;
  // The number of accurate result digits we need to produce:
  res_ndigits = res_weight + 1 + Math.trunc((rscale + DEC_DIGITS - 1) / DEC_DIGITS);
  // ... but always at least 1
  res_ndigits = res_ndigits > 1 ? res_ndigits : 1;
  // If rounding needed, figure one more digit to ensure correct result
  if (round) {
    res_ndigits++;
  }
  // Add guard digits for roundoff error when producing approx result
  if (!exact) {
    res_ndigits += DIV_GUARD_DIGITS;
  }
  // The computation itself is done using base-NBASE^2 arithmetic, so we
  // actually process the input digits in pairs, producing a base-NBASE^2
  // intermediate result.  This significantly improves performance, since
  // the computation is O(N^2) in the number of input digits, and working in
  // base NBASE^2 effectively halves "N".
  var1ndigitpairs = Math.trunc((var1ndigits + 1) / 2);
  var2ndigitpairs = Math.trunc((var2ndigits + 1) / 2);
  res_ndigitpairs = Math.trunc((res_ndigits + 1) / 2);
  res_ndigits = 2 * res_ndigitpairs;
  // We do the arithmetic in an array "dividend[]" of signed 64-bit
  // integers.  Since PG_INT64_MAX is much larger than NBASE^4, this gives
  // us a lot of headroom to avoid normalizing carries immediately.
  //
  // When performing an exact computation, the working dividend requires
  // res_ndigitpairs + var2ndigitpairs digits.  If var1 is larger than that,
  // the extra digits do not contribute to the result, and are ignored.
  //
  // When performing an approximate computation, the working dividend only
  // requires res_ndigitpairs digits (which includes the extra guard
  // digits).  All input digits beyond that are ignored.
  if (exact) {
    div_ndigitpairs = res_ndigitpairs + var2ndigitpairs;
    var1ndigitpairs = var1ndigitpairs < div_ndigitpairs ? var1ndigitpairs : div_ndigitpairs;
  } else {
    div_ndigitpairs = res_ndigitpairs;
    var1ndigitpairs = var1ndigitpairs < div_ndigitpairs ? var1ndigitpairs : div_ndigitpairs;
    var2ndigitpairs = var2ndigitpairs < div_ndigitpairs ? var2ndigitpairs : div_ndigitpairs;
  }
  // Allocate room for the working dividend (div_ndigitpairs 64-bit digits)
  // plus the divisor (var2ndigitpairs 32-bit base-NBASE^2 digits).
  //
  // For convenience, we allocate one extra dividend digit, which is set to
  // zero and not counted in div_ndigitpairs, so that the main loop below
  // can safely read and write the (qi+1)'th digit in the approximate case.
  dividend = allocArr("i64", (div_ndigitpairs + 1) * 8 + var2ndigitpairs * 4);
  divisor$ = recast(subArr(subArr(dividend, div_ndigitpairs), 1), "i32"), divisor = 0;
  // load var1 into dividend[0 .. var1ndigitpairs-1], zeroing the rest
  for (i = 0; i < var1ndigitpairs - 1; i++) {
    dividend[i] = BigInt(var1.digits$[var1.digits + 2 * i] * NBASE + var1.digits$[var1.digits + (2 * i + 1)]);
  }
  if (2 * i + 1 < var1ndigits) {
    dividend[i] = BigInt(var1.digits$[var1.digits + 2 * i] * NBASE + var1.digits$[var1.digits + (2 * i + 1)]);
  } else {
    dividend[i] = BigInt(var1.digits$[var1.digits + 2 * i] * NBASE);
  }
  fillAs(subArr(subArr(dividend, i), 1), "i64", 0, (div_ndigitpairs - i) * 8);
  // load var2 into divisor[0 .. var2ndigitpairs-1]
  for (i = 0; i < var2ndigitpairs - 1; i++) {
    divisor$[divisor + i] = var2.digits$[var2.digits + 2 * i] * NBASE + var2.digits$[var2.digits + (2 * i + 1)];
  }
  if (2 * i + 1 < var2ndigits) {
    divisor$[divisor + i] = var2.digits$[var2.digits + 2 * i] * NBASE + var2.digits$[var2.digits + (2 * i + 1)];
  } else {
    divisor$[divisor + i] = var2.digits$[var2.digits + 2 * i] * NBASE;
  }
  // We estimate each quotient digit using floating-point arithmetic, taking
  // the first 2 base-NBASE^2 digits of the (current) dividend and divisor.
  // This must be float to avoid overflow.
  //
  // Since the floating-point dividend and divisor use 4 base-NBASE input
  // digits, they include roughly 40-53 bits of information from their
  // respective inputs (assuming NBASE is 10000), which fits well in IEEE
  // double-precision variables.  The relative error in the floating-point
  // quotient digit will then be less than around 2/NBASE^3, so the
  // estimated base-NBASE^2 quotient digit will typically be correct, and
  // should not be off by more than one from the correct value.
  fdivisor = divisor$[divisor] * NBASE_SQR;
  if (var2ndigitpairs > 1) {
    fdivisor += divisor$[divisor + 1];
  }
  fdivisorinverse = 1 / fdivisor;
  // maxdiv tracks the maximum possible absolute value of any dividend[]
  // entry; when this threatens to exceed PG_INT64_MAX, we take the time to
  // propagate carries.  Furthermore, we need to ensure that overflow
  // doesn't occur during the carry propagation passes either.  The carry
  // values may have an absolute value as high as PG_INT64_MAX/NBASE^2 + 1,
  // so really we must normalize when digits threaten to exceed PG_INT64_MAX
  // - PG_INT64_MAX/NBASE^2 - 1.
  //
  // To avoid overflow in maxdiv itself, it represents the max absolute
  // value divided by NBASE^2-1, i.e., at the top of the loop it is known
  // that no dividend[] entry has an absolute value exceeding maxdiv *
  // (NBASE^2-1).
  //
  // Actually, though, that holds good only for dividend[] entries after
  // dividend[qi]; the adjustment done at the bottom of the loop may cause
  // dividend[qi + 1] to exceed the maxdiv limit, so that dividend[qi] in
  // the next iteration is beyond the limit.  This does not cause problems,
  // as explained below.
  maxdiv = 1n;
  // Outer loop computes next quotient digit, which goes in dividend[qi].
  for (qi = 0; qi < res_ndigitpairs; qi++) {
    // Approximate the current dividend value
    fdividend = Number(dividend[qi]) * NBASE_SQR;
    fdividend += Number(dividend[qi + 1]);
    // Compute the (approximate) quotient digit
    fquotient = fdividend * fdivisorinverse;
    qdigit = fquotient >= 0 ? Math.trunc(fquotient) : Math.trunc(fquotient) - 1; // truncate towards -infinity
    if (qdigit !== 0) {
      // Do we need to normalize now?
      maxdiv = BigInt.asIntN(64, maxdiv + BigInt(labs(qdigit)));
      if (maxdiv > BigInt.asIntN(64, BigInt.asIntN(64, PG_INT64_MAX - PG_INT64_MAX / 100000000n) - 1n) / 99999999n) {
        // Yes, do it.  Note that if var2ndigitpairs is much smaller
        // than div_ndigitpairs, we can save a significant amount of
        // effort here by noting that we only need to normalise those
        // dividend[] entries touched where prior iterations
        // subtracted multiples of the divisor.
        carry = 0n;
        for (i = qi + var2ndigitpairs - 2 < div_ndigitpairs - 1 ? qi + var2ndigitpairs - 2 : div_ndigitpairs - 1; i > qi; i--) {
          newdig = BigInt.asIntN(64, dividend[i] + carry);
          if (newdig < 0n) {
            carry = BigInt.asIntN(64, BigInt.asIntN(64, -(BigInt.asIntN(64, BigInt.asIntN(64, -newdig) - 1n) / 100000000n)) - 1n);
            newdig = BigInt.asIntN(64, newdig - BigInt.asIntN(64, carry * 100000000n));
          } else if (newdig >= 100000000n) {
            carry = newdig / 100000000n;
            newdig = BigInt.asIntN(64, newdig - BigInt.asIntN(64, carry * 100000000n));
          } else {
            carry = 0n;
          }
          dividend[i] = newdig;
        }
        dividend[qi] = BigInt.asIntN(64, dividend[qi] + carry);
        // All the dividend[] digits except possibly dividend[qi] are
        // now in the range 0..NBASE^2-1.  We do not need to consider
        // dividend[qi] in the maxdiv value anymore, so we can reset
        // maxdiv to 1.
        maxdiv = 1n;
        // Recompute the quotient digit since new info may have
        // propagated into the top two dividend digits.
        fdividend = Number(dividend[qi]) * NBASE_SQR;
        fdividend += Number(dividend[qi + 1]);
        fquotient = fdividend * fdivisorinverse;
        qdigit = fquotient >= 0 ? Math.trunc(fquotient) : Math.trunc(fquotient) - 1; // truncate towards -infinity
        maxdiv = BigInt.asIntN(64, maxdiv + BigInt(labs(qdigit)));
      }
      // Subtract off the appropriate multiple of the divisor.
      //
      // The digits beyond dividend[qi] cannot overflow, because we know
      // they will fall within the maxdiv limit.  As for dividend[qi]
      // itself, note that qdigit is approximately trunc(dividend[qi] /
      // divisor[0]), which would make the new value simply dividend[qi]
      // mod divisor[0].  The lower-order terms in qdigit can change
      // this result by not more than about twice PG_INT64_MAX/NBASE^2,
      // so overflow is impossible.
      //
      // This inner loop is the performance bottleneck for division, so
      // code it in the same way as the inner loop of mul_var() so that
      // it can be auto-vectorized.
      if (qdigit !== 0) {
        const istop: number = var2ndigitpairs < div_ndigitpairs - qi ? var2ndigitpairs : div_ndigitpairs - qi;
        const dividend_qi: Arr<bigint> = subArr(dividend, qi);
        for (i = 0; i < istop; i++) {
          dividend_qi[i] = BigInt.asIntN(64, dividend_qi[i] - BigInt.asIntN(64, BigInt(qdigit) * BigInt(divisor$[divisor + i])));
        }
      }
    }
    // The dividend digit we are about to replace might still be nonzero.
    // Fold it into the next digit position.
    //
    // There is no risk of overflow here, although proving that requires
    // some care.  Much as with the argument for dividend[qi] not
    // overflowing, if we consider the first two terms in the numerator
    // and denominator of qdigit, we can see that the final value of
    // dividend[qi + 1] will be approximately a remainder mod
    // (divisor[0]*NBASE^2 + divisor[1]).  Accounting for the lower-order
    // terms is a bit complicated but ends up adding not much more than
    // PG_INT64_MAX/NBASE^2 to the possible range.  Thus, dividend[qi + 1]
    // cannot overflow here, and in its role as dividend[qi] in the next
    // loop iteration, it can't be large enough to cause overflow in the
    // carry propagation step (if any), either.
    //
    // But having said that: dividend[qi] can be more than
    // PG_INT64_MAX/NBASE^2, as noted above, which means that the product
    // dividend[qi] * NBASE^2 *can* overflow.  When that happens, adding
    // it to dividend[qi + 1] will always cause a canceling overflow so
    // that the end result is correct.  We could avoid the intermediate
    // overflow by doing the multiplication and addition using unsigned
    // int64 arithmetic, which is modulo 2^64, but so far there appears no
    // need.
    dividend[qi + 1] = BigInt.asIntN(64, dividend[qi + 1] + BigInt.asIntN(64, dividend[qi] * 100000000n));
    dividend[qi] = BigInt(qdigit);
  }
  // If an exact result was requested, use the remainder to correct the
  // approximate quotient.  The remainder is in dividend[], immediately
  // after the quotient digits.  Note, however, that although the remainder
  // starts at dividend[qi = res_ndigitpairs], the first digit is the result
  // of folding two remainder digits into one above, and the remainder
  // currently only occupies var2ndigitpairs - 1 digits (the last digit of
  // the working dividend was untouched by the computation above).  Thus we
  // expand the remainder down by one base-NBASE^2 digit when we normalize
  // it, so that it completely fills the last var2ndigitpairs digits of the
  // dividend array.
  if (exact) {
    // Normalize the remainder, expanding it down by one digit
    remainder = subArr(dividend, qi);
    carry = 0n;
    for (i = var2ndigitpairs - 2; i >= 0; i--) {
      newdig = BigInt.asIntN(64, remainder[i] + carry);
      if (newdig < 0n) {
        carry = BigInt.asIntN(64, BigInt.asIntN(64, -(BigInt.asIntN(64, BigInt.asIntN(64, -newdig) - 1n) / 100000000n)) - 1n);
        newdig = BigInt.asIntN(64, newdig - BigInt.asIntN(64, carry * 100000000n));
      } else if (newdig >= 100000000n) {
        carry = newdig / 100000000n;
        newdig = BigInt.asIntN(64, newdig - BigInt.asIntN(64, carry * 100000000n));
      } else {
        carry = 0n;
      }
      remainder[i + 1] = newdig;
    }
    remainder[0] = carry;
    if (remainder[0] < 0n) {
      // The remainder is negative, so the approximate quotient is too
      // large.  Correct by reducing the quotient by one and adding the
      // divisor to the remainder until the remainder is positive.  We
      // expect the quotient to be off by at most one, which has been
      // borne out in all testing, but not conclusively proven, so we
      // allow for larger corrections, just in case.
      do {
        // Add the divisor to the remainder
        carry = 0n;
        for (i = var2ndigitpairs - 1; i > 0; i--) {
          newdig = BigInt.asIntN(64, BigInt.asIntN(64, remainder[i] + BigInt(divisor$[divisor + i])) + carry);
          if (newdig >= 100000000n) {
            remainder[i] = BigInt.asIntN(64, newdig - 100000000n);
            carry = 1n;
          } else {
            remainder[i] = newdig;
            carry = 0n;
          }
        }
        remainder[0] = BigInt.asIntN(64, remainder[0] + BigInt.asIntN(64, BigInt(divisor$[divisor]) + carry));
        // Subtract 1 from the quotient (propagating carries later)
        dividend[qi - 1]--;
      } while (remainder[0] < 0n);
    } else {
      // The remainder is nonnegative.  If it's greater than or equal to
      // the divisor, then the approximate quotient is too small and
      // must be corrected.  As above, we don't expect to have to apply
      // more than one correction, but allow for it just in case.
      while (true) {
        let less: boolean = false;
        // Is remainder < divisor?
        for (i = 0; i < var2ndigitpairs; i++) {
          if (remainder[i] < BigInt(divisor$[divisor + i])) {
            less = true;
            break;
          }
          if (remainder[i] > BigInt(divisor$[divisor + i])) {
            break;
          }
          // remainder > divisor
        }
        if (less) {
          break;
        }
        // quotient is correct
        // Subtract the divisor from the remainder
        carry = 0n;
        for (i = var2ndigitpairs - 1; i > 0; i--) {
          newdig = BigInt.asIntN(64, BigInt.asIntN(64, remainder[i] - BigInt(divisor$[divisor + i])) + carry);
          if (newdig < 0n) {
            remainder[i] = BigInt.asIntN(64, newdig + 100000000n);
            carry = -1n;
          } else {
            remainder[i] = newdig;
            carry = 0n;
          }
        }
        remainder[0] = BigInt.asIntN(64, BigInt.asIntN(64, remainder[0] - BigInt(divisor$[divisor])) + carry);
        // Add 1 to the quotient (propagating carries later)
        dividend[qi - 1]++;
      }
    }
  }
  // Because the quotient digits were estimates that might have been off by
  // one (and we didn't bother propagating carries when adjusting the
  // quotient above), some quotient digits might be out of range, so do a
  // final carry propagation pass to normalize back to base NBASE^2, and
  // construct the base-NBASE result digits.  Note that this is still done
  // at full precision w/guard digits.
  alloc_var(result, res_ndigits);
  res_digits$ = result.digits$, res_digits = result.digits;
  carry = 0n;
  for (i = res_ndigitpairs - 1; i >= 0; i--) {
    newdig = BigInt.asIntN(64, dividend[i] + carry);
    if (newdig < 0n) {
      carry = BigInt.asIntN(64, BigInt.asIntN(64, -(BigInt.asIntN(64, BigInt.asIntN(64, -newdig) - 1n) / 100000000n)) - 1n);
      newdig = BigInt.asIntN(64, newdig - BigInt.asIntN(64, carry * 100000000n));
    } else if (newdig >= 100000000n) {
      carry = newdig / 100000000n;
      newdig = BigInt.asIntN(64, newdig - BigInt.asIntN(64, carry * 100000000n));
    } else {
      carry = 0n;
    }
    res_digits$[res_digits + (2 * i + 1)] = toInt16(Number(BigInt.asUintN(32, newdig)) % NBASE);
    res_digits$[res_digits + 2 * i] = toInt16((Number(BigInt.asUintN(32, newdig)) / NBASE) >>> 0);
  }
  pfree(typed(dividend, "i64"));
  // Finally, round or truncate the result to the requested precision.
  result.weight = res_weight;
  result.sign = res_sign;
  // Round or truncate to target rscale (and set result->dscale)
  if (round) {
    round_var(result, rscale);
  } else {
    trunc_var(result, rscale);
  }
  // Strip leading and trailing zeroes
  strip_var(result);
}

/**
 * div_var_int() -
 *
 * Divide a numeric variable by a 32-bit integer with the specified weight.
 * The quotient var / (ival * NBASE^ival_weight) is stored in result.
 */
export function div_var_int(var_: NumericVar, ival: number, ival_weight: number, result: NumericVar, rscale: number, round: boolean): void {
  let var_digits$: Arr<number> = var_.digits$, var_digits = var_.digits;
  const var_ndigits: number = var_.ndigits;
  let res_sign: number = 0;
  let res_weight: number = 0;
  let res_ndigits: number = 0;
  let res_buf: Arr<number> = null;
  let res_digits$: Arr<number> = null, res_digits = 0;
  let divisor: number = 0;
  let i: number = 0;
  // Guard against division by zero
  if (ival === 0) {
    throw ereport(21, $c, 9501, 'div_var_int')(errcode(33816706), errmsg("division by zero"));
  }
  // Result zero check
  if (var_ndigits === 0) {
    zero_var(result);
    result.dscale = rscale;
    return;
  }
  // Determine the result sign, weight and number of digits to calculate.
  // The weight figured here is correct if the emitted quotient has no
  // leading zero digits; otherwise strip_var() will fix things up.
  if (var_.sign === NUMERIC_POS) {
    res_sign = ival > 0 ? NUMERIC_POS : NUMERIC_NEG;
  } else {
    res_sign = ival > 0 ? NUMERIC_NEG : NUMERIC_POS;
  }
  res_weight = var_.weight - ival_weight;
  // The number of accurate result digits we need to produce:
  res_ndigits = res_weight + 1 + Math.trunc((rscale + DEC_DIGITS - 1) / DEC_DIGITS);
  // ... but always at least 1
  res_ndigits = res_ndigits > 1 ? res_ndigits : 1;
  // If rounding needed, figure one more digit to ensure correct result
  if (round) {
    res_ndigits++;
  }
  res_buf = numbers(Int16Array, res_ndigits + 1);
  res_buf[0] = 0; // spare digit for later rounding
  res_digits$ = res_buf, res_digits = 1;
  // Now compute the quotient digits.  This is the short division algorithm
  // described in Knuth volume 2, section 4.3.1 exercise 16, except that we
  // allow the divisor to exceed the internal base.
  //
  // In this algorithm, the carry from one digit to the next is at most
  // divisor - 1.  Therefore, while processing the next digit, carry may
  // become as large as divisor * NBASE - 1, and so it requires a 64-bit
  // integer if this exceeds UINT_MAX.
  divisor = abs(ival) >>> 0;
  if (divisor <= (UINT_MAX / NBASE) >>> 0) {
    // carry cannot overflow 32 bits
    let carry: number = 0;
    for (i = 0; i < res_ndigits; i++) {
      carry = ((Math.imul(carry, NBASE) >>> 0) + ((i < var_ndigits ? var_digits$[var_digits + i] : 0) >>> 0)) >>> 0;
      res_digits$[res_digits + i] = toInt16((carry / divisor) >>> 0);
      carry = carry % divisor;
    }
  } else {
    // carry may exceed 32 bits
    let carry: bigint = 0n;
    for (i = 0; i < res_ndigits; i++) {
      carry = BigInt.asUintN(64, BigInt.asUintN(64, carry * 10000n) + BigInt.asUintN(64, BigInt(i < var_ndigits ? var_digits$[var_digits + i] : 0)));
      res_digits$[res_digits + i] = Number(BigInt.asIntN(16, carry / BigInt(divisor)));
      carry = carry % BigInt(divisor);
    }
  }
  // Store the quotient in result
  if (result.buf !== null) {
    pfree(typed(result.buf, "i16"));
  }
  result.ndigits = res_ndigits;
  result.buf = res_buf;
  result.digits$ = res_digits$, result.digits = res_digits;
  result.weight = res_weight;
  result.sign = res_sign;
  // Round or truncate to target rscale (and set result->dscale)
  if (round) {
    round_var(result, rscale);
  } else {
    trunc_var(result, rscale);
  }
  // Strip leading/trailing zeroes
  strip_var(result);
}

/**
 * div_var_int64() -
 *
 * Divide a numeric variable by a 64-bit integer with the specified weight.
 * The quotient var / (ival * NBASE^ival_weight) is stored in result.
 *
 * This duplicates the logic in div_var_int(), so any changes made there
 * should be made here too.
 */
export function div_var_int64(var_: NumericVar, ival: bigint, ival_weight: number, result: NumericVar, rscale: number, round: boolean): void {
  let var_digits$: Arr<number> = var_.digits$, var_digits = var_.digits;
  const var_ndigits: number = var_.ndigits;
  let res_sign: number = 0;
  let res_weight: number = 0;
  let res_ndigits: number = 0;
  let res_buf: Arr<number> = null;
  let res_digits$: Arr<number> = null, res_digits = 0;
  let divisor: bigint = 0n;
  let i: number = 0;
  // Guard against division by zero
  if (ival === 0n) {
    throw ereport(21, $c, 9617, 'div_var_int64')(errcode(33816706), errmsg("division by zero"));
  }
  // Result zero check
  if (var_ndigits === 0) {
    zero_var(result);
    result.dscale = rscale;
    return;
  }
  // Determine the result sign, weight and number of digits to calculate.
  // The weight figured here is correct if the emitted quotient has no
  // leading zero digits; otherwise strip_var() will fix things up.
  if (var_.sign === NUMERIC_POS) {
    res_sign = ival > 0n ? NUMERIC_POS : NUMERIC_NEG;
  } else {
    res_sign = ival > 0n ? NUMERIC_NEG : NUMERIC_POS;
  }
  res_weight = var_.weight - ival_weight;
  // The number of accurate result digits we need to produce:
  res_ndigits = res_weight + 1 + Math.trunc((rscale + DEC_DIGITS - 1) / DEC_DIGITS);
  // ... but always at least 1
  res_ndigits = res_ndigits > 1 ? res_ndigits : 1;
  // If rounding needed, figure one more digit to ensure correct result
  if (round) {
    res_ndigits++;
  }
  res_buf = numbers(Int16Array, res_ndigits + 1);
  res_buf[0] = 0; // spare digit for later rounding
  res_digits$ = res_buf, res_digits = 1;
  // Now compute the quotient digits.  This is the short division algorithm
  // described in Knuth volume 2, section 4.3.1 exercise 16, except that we
  // allow the divisor to exceed the internal base.
  //
  // In this algorithm, the carry from one digit to the next is at most
  // divisor - 1.  Therefore, while processing the next digit, carry may
  // become as large as divisor * NBASE - 1, and so it requires a 128-bit
  // integer if this exceeds PG_UINT64_MAX.
  divisor = BigInt.asUintN(64, llabs(ival));
  if (divisor <= 1844674407370955n) {
    // carry cannot overflow 64 bits
    let carry: bigint = 0n;
    for (i = 0; i < res_ndigits; i++) {
      carry = BigInt.asUintN(64, BigInt.asUintN(64, carry * 10000n) + BigInt.asUintN(64, BigInt(i < var_ndigits ? var_digits$[var_digits + i] : 0)));
      res_digits$[res_digits + i] = Number(BigInt.asIntN(16, carry / divisor));
      carry = carry % divisor;
    }
  } else {
    // carry may exceed 64 bits
    let carry: bigint = 0n;
    for (i = 0; i < res_ndigits; i++) {
      carry = BigInt.asUintN(128, BigInt.asUintN(128, carry * 10000n) + BigInt(i < var_ndigits ? var_digits$[var_digits + i] : 0));
      res_digits$[res_digits + i] = Number(BigInt.asIntN(16, carry / divisor));
      carry = carry % divisor;
    }
  }
  // Store the quotient in result
  if (result.buf !== null) {
    pfree(typed(result.buf, "i16"));
  }
  result.ndigits = res_ndigits;
  result.buf = res_buf;
  result.digits$ = res_digits$, result.digits = res_digits;
  result.weight = res_weight;
  result.sign = res_sign;
  // Round or truncate to target rscale (and set result->dscale)
  if (round) {
    round_var(result, rscale);
  } else {
    trunc_var(result, rscale);
  }
  // Strip leading/trailing zeroes
  strip_var(result);
}

/**
 * Default scale selection for division
 *
 * Returns the appropriate result scale for the division result.
 */
export function select_div_scale(var1: NumericVar, var2: NumericVar): number {
  let weight1: number = 0;
  let weight2: number = 0;
  let qweight: number = 0;
  let i: number = 0;
  let firstdigit1: number = 0;
  let firstdigit2: number = 0;
  let rscale: number = 0;
  // The result scale of a division isn't specified in any SQL standard. For
  // PostgreSQL we select a result scale that will give at least
  // NUMERIC_MIN_SIG_DIGITS significant digits, so that numeric gives a
  // result no less accurate than float8; but use a scale not less than
  // either input's display scale.
  // Get the actual (normalized) weight and first digit of each input
  weight1 = 0; // values to use if var1 is zero
  firstdigit1 = 0;
  for (i = 0; i < var1.ndigits; i++) {
    firstdigit1 = var1.digits$[var1.digits + i];
    if (firstdigit1 !== 0) {
      weight1 = var1.weight - i;
      break;
    }
  }
  weight2 = 0; // values to use if var2 is zero
  firstdigit2 = 0;
  for (i = 0; i < var2.ndigits; i++) {
    firstdigit2 = var2.digits$[var2.digits + i];
    if (firstdigit2 !== 0) {
      weight2 = var2.weight - i;
      break;
    }
  }
  // Estimate weight of quotient.  If the two first digits are equal, we
  // can't be sure, but assume that var1 is less than var2.
  qweight = weight1 - weight2;
  if (firstdigit1 <= firstdigit2) {
    qweight--;
  }
  // Select result scale
  rscale = NUMERIC_MIN_SIG_DIGITS - qweight * DEC_DIGITS;
  rscale = rscale > var1.dscale ? rscale : var1.dscale;
  rscale = rscale > var2.dscale ? rscale : var2.dscale;
  rscale = rscale > 0 ? rscale : 0;
  rscale = rscale < 1000 ? rscale : 1000;
  return rscale;
}

/**
 * mod_var() -
 *
 * Calculate the modulo of two numerics at variable level
 */
export function mod_var(var1: NumericVar, var2: NumericVar, result: NumericVar): void {
  const tmp = new NumericVar();
  // We do this using the equation
  //   mod(x,y) = x - trunc(x/y)*y
  // div_var can be persuaded to give us trunc(x/y) directly.
  div_var(var1, var2, tmp, 0, false, true);
  mul_var(var2, tmp, tmp, var2.dscale);
  sub_var(var1, tmp, result);
  free_var(tmp);
}

/**
 * div_mod_var() -
 *
 * Calculate the truncated integer quotient and numeric remainder of two
 * numeric variables.  The remainder is precise to var2's dscale.
 */
export function div_mod_var(var1: NumericVar, var2: NumericVar, quot: NumericVar, rem: NumericVar): void {
  const q = new NumericVar();
  const r = new NumericVar();
  // Use div_var() with exact = false to get an initial estimate for the
  // integer quotient (truncated towards zero).  This might be slightly
  // inaccurate, but we correct it below.
  div_var(var1, var2, q, 0, false, false);
  // Compute initial estimate of remainder using the quotient estimate.
  mul_var(var2, q, r, var2.dscale);
  sub_var(var1, r, r);
  // Adjust the results if necessary --- the remainder should have the same
  // sign as var1, and its absolute value should be less than the absolute
  // value of var2.
  while (r.ndigits !== 0 && r.sign !== var1.sign) {
    // The absolute value of the quotient is too large
    if (var1.sign === var2.sign) {
      sub_var(q, const_one, q);
      add_var(r, var2, r);
    } else {
      add_var(q, const_one, q);
      sub_var(r, var2, r);
    }
  }
  while (cmp_abs(r, var2) >= 0) {
    // The absolute value of the quotient is too small
    if (var1.sign === var2.sign) {
      add_var(q, const_one, q);
      sub_var(r, var2, r);
    } else {
      sub_var(q, const_one, q);
      add_var(r, var2, r);
    }
  }
  set_var_from_var(q, quot);
  set_var_from_var(r, rem);
  free_var(q);
  free_var(r);
}

/**
 * ceil_var() -
 *
 * Return the smallest integer greater than or equal to the argument
 * on variable level
 */
export function ceil_var(var_: NumericVar, result: NumericVar): void {
  const tmp = new NumericVar();
  set_var_from_var(var_, tmp);
  trunc_var(tmp, 0);
  if (var_.sign === NUMERIC_POS && cmp_var(var_, tmp) !== 0) {
    add_var(tmp, const_one, tmp);
  }
  set_var_from_var(tmp, result);
  free_var(tmp);
}

/**
 * floor_var() -
 *
 * Return the largest integer equal to or less than the argument
 * on variable level
 */
export function floor_var(var_: NumericVar, result: NumericVar): void {
  const tmp = new NumericVar();
  set_var_from_var(var_, tmp);
  trunc_var(tmp, 0);
  if (var_.sign === NUMERIC_NEG && cmp_var(var_, tmp) !== 0) {
    sub_var(tmp, const_one, tmp);
  }
  set_var_from_var(tmp, result);
  free_var(tmp);
}

/**
 * gcd_var() -
 *
 * Calculate the greatest common divisor of two numerics at variable level
 */
export function gcd_var(var1: NumericVar, var2: NumericVar, result: NumericVar): void {
  let res_dscale: number = 0;
  let cmp: number = 0;
  res_dscale = var1.dscale > var2.dscale ? var1.dscale : var2.dscale;
  // Arrange for var1 to be the number with the greater absolute value.
  //
  // This would happen automatically in the loop below, but avoids an
  // expensive modulo operation.
  cmp = cmp_abs(var1, var2);
  if (cmp < 0) {
    const tmp: NumericVar = var1;
    var1 = var2;
    var2 = tmp;
  }
  // Also avoid the taking the modulo if the inputs have the same absolute
  // value, or if the smaller input is zero.
  if (cmp === 0 || var2.ndigits === 0) {
    set_var_from_var(var1, result);
    result.sign = NUMERIC_POS;
    result.dscale = res_dscale;
    return;
  }
  const tmp_arg = new NumericVar();
  const mod = new NumericVar();
  // Use the Euclidean algorithm to find the GCD
  set_var_from_var(var1, tmp_arg);
  set_var_from_var(var2, result);
  for (;;) {
    // this loop can take a while, so allow it to be interrupted
    CHECK_FOR_INTERRUPTS();
    mod_var(tmp_arg, result, mod);
    if (mod.ndigits === 0) {
      break;
    }
    set_var_from_var(result, tmp_arg);
    set_var_from_var(mod, result);
  }
  result.sign = NUMERIC_POS;
  result.dscale = res_dscale;
  free_var(tmp_arg);
  free_var(mod);
}

/**
 * sqrt_var() -
 *
 * Compute the square root of x using the Karatsuba Square Root algorithm.
 * NOTE: we allow rscale < 0 here, implying rounding before the decimal
 * point.
 */
export function sqrt_var(arg: NumericVar, result: NumericVar, rscale: number): void {
  let stat: number = 0;
  let res_weight: number = 0;
  let res_ndigits: number = 0;
  let src_ndigits: number = 0;
  let step: number = 0;
  let blen: number = 0;
  let arg_int64: bigint = 0n;
  let src_idx: number = 0;
  let s_int64: bigint = 0n;
  let r_int64: bigint = 0n;
  stat = cmp_var(arg, const_zero);
  if (stat === 0) {
    zero_var(result);
    result.dscale = rscale;
    return;
  }
  // SQL2003 defines sqrt() in terms of power, so we need to emit the right
  // SQLSTATE error code if the operand is negative.
  if (stat < 0) {
    throw ereport(21, $c, 10032, 'sqrt_var')(errcode(369361026), errmsg("cannot take square root of a negative number"));
  }
  const s_var = new NumericVar();
  const r_var = new NumericVar();
  const a0_var = new NumericVar();
  const a1_var = new NumericVar();
  const q_var = new NumericVar();
  const u_var = new NumericVar();
  // The result weight is half the input weight, rounded towards minus
  // infinity --- res_weight = floor(arg->weight / 2).
  if (arg.weight >= 0) {
    res_weight = Math.trunc(arg.weight / 2);
  } else {
    res_weight = -(Math.trunc((-arg.weight - 1) / 2) + 1);
  }
  // Number of NBASE digits to compute.  To ensure correct rounding, compute
  // at least 1 extra decimal digit.  We explicitly allow rscale to be
  // negative here, but must always compute at least 1 NBASE digit.  Thus
  // res_ndigits = res_weight + 1 + ceil((rscale + 1) / DEC_DIGITS) or 1.
  if (rscale + 1 >= 0) {
    res_ndigits = res_weight + 1 + Math.trunc((rscale + DEC_DIGITS) / DEC_DIGITS);
  } else {
    res_ndigits = res_weight + 1 - Math.trunc((-rscale - 1) / DEC_DIGITS);
  }
  res_ndigits = res_ndigits > 1 ? res_ndigits : 1;
  // Number of source NBASE digits logically required to produce a result
  // with this precision --- every digit before the decimal point, plus 2
  // for each result digit after the decimal point (or minus 2 for each
  // result digit we round before the decimal point).
  src_ndigits = arg.weight + 1 + (res_ndigits - res_weight - 1) * 2;
  src_ndigits = src_ndigits > 1 ? src_ndigits : 1;
  // From this point on, we treat the input and the result as integers and
  // compute the integer square root and remainder using the Karatsuba
  // Square Root algorithm, which may be written recursively as follows:
  //
  // SqrtRem(n = a3*b^3 + a2*b^2 + a1*b + a0):
  //   [ for some base b, and coefficients a0,a1,a2,a3 chosen so that
  //     0 <= a0,a1,a2 < b and a3 >= b/4 ]
  //   Let (s,r) = SqrtRem(a3*b + a2)
  //   Let (q,u) = DivRem(r*b + a1, 2*s)
  //   Let s = s*b + q
  //   Let r = u*b + a0 - q^2
  //   If r < 0 Then
  //     Let r = r + s
  //     Let s = s - 1
  //     Let r = r + s
  //   Return (s,r)
  //
  // See "Karatsuba Square Root", Paul Zimmermann, INRIA Research Report
  // RR-3805, November 1999.  At the time of writing this was available
  // on the net at <https://hal.inria.fr/inria-00072854>.
  //
  // The way to read the assumption "n = a3*b^3 + a2*b^2 + a1*b + a0" is
  // "choose a base b such that n requires at least four base-b digits to
  // express; then those digits are a3,a2,a1,a0, with a3 possibly larger
  // than b".  For optimal performance, b should have approximately a
  // quarter the number of digits in the input, so that the outer square
  // root computes roughly twice as many digits as the inner one.  For
  // simplicity, we choose b = NBASE^blen, an integer power of NBASE.
  //
  // We implement the algorithm iteratively rather than recursively, to
  // allow the working variables to be reused.  With this approach, each
  // digit of the input is read precisely once --- src_idx tracks the number
  // of input digits used so far.
  //
  // The array ndigits[] holds the number of NBASE digits of the input that
  // will have been used at the end of each iteration, which roughly doubles
  // each time.  Note that the array elements are stored in reverse order,
  // so if the final iteration requires src_ndigits = 37 input digits, the
  // array will contain [37,19,11,7,5,3], and we would start by computing
  // the square root of the 3 most significant NBASE digits.
  //
  // In each iteration, we choose blen to be the largest integer for which
  // the input number has a3 >= b/4, when written in the form above.  In
  // general, this means blen = src_ndigits / 4 (truncated), but if
  // src_ndigits is a multiple of 4, that might lead to the coefficient a3
  // being less than b/4 (if the first input digit is less than NBASE/4), in
  // which case we choose blen = src_ndigits / 4 - 1.  The number of digits
  // in the inner square root is then src_ndigits - 2*blen.  So, for
  // example, if we have src_ndigits = 26 initially, the array ndigits[]
  // will be either [26,14,8,4] or [26,14,8,6,4], depending on the size of
  // the first input digit.
  //
  // Additionally, we can put an upper bound on the number of steps required
  // as follows --- suppose that the number of source digits is an n-bit
  // number in the range [2^(n-1), 2^n-1], then blen will be in the range
  // [2^(n-3)-1, 2^(n-2)-1] and the number of digits in the inner square
  // root will be in the range [2^(n-2), 2^(n-1)+1].  In the next step, blen
  // will be in the range [2^(n-4)-1, 2^(n-3)] and the number of digits in
  // the next inner square root will be in the range [2^(n-3), 2^(n-2)+1].
  // This pattern repeats, and in the worst case the array ndigits[] will
  // contain [2^n-1, 2^(n-1)+1, 2^(n-2)+1, ... 9, 5, 3], and the computation
  // will require n steps.  Therefore, since all digit array sizes are
  // signed 32-bit integers, the number of steps required is guaranteed to
  // be less than 32.
  step = 0;
  const ndigits = numbers(Int32Array, 32);
  while ((ndigits[step] = src_ndigits) > 4) {
    // Choose b so that a3 >= b/4, as described above
    blen = Math.trunc(src_ndigits / 4);
    if (blen * 4 === src_ndigits && arg.digits$[arg.digits] < Math.trunc(NBASE / 4)) {
      blen--;
    }
    // Number of digits in the next step (inner square root)
    src_ndigits -= 2 * blen;
    step++;
  }
  // First iteration (innermost square root and remainder):
  //
  // Here src_ndigits <= 4, and the input fits in an int64.  Its square root
  // has at most 9 decimal digits, so estimate it using double precision
  // arithmetic, which will in fact almost certainly return the correct
  // result with no further correction required.
  arg_int64 = BigInt(arg.digits$[arg.digits]);
  for (src_idx = 1; src_idx < src_ndigits; src_idx++) {
    arg_int64 = BigInt.asIntN(64, arg_int64 * 10000n);
    if (src_idx < arg.ndigits) {
      arg_int64 = BigInt.asIntN(64, arg_int64 + BigInt(arg.digits$[arg.digits + src_idx]));
    }
  }
  s_int64 = BigInt(Math.trunc(sqrt(Number(arg_int64))));
  r_int64 = BigInt.asIntN(64, arg_int64 - BigInt.asIntN(64, s_int64 * s_int64));
  // Use Newton's method to correct the result, if necessary.
  //
  // This uses integer division with truncation to compute the truncated
  // integer square root by iterating using the formula x -> (x + n/x) / 2.
  // This is known to converge to isqrt(n), unless n+1 is a perfect square.
  // If n+1 is a perfect square, the sequence will oscillate between the two
  // values isqrt(n) and isqrt(n)+1, so we can be assured of convergence by
  // checking the remainder.
  while (r_int64 < 0n || r_int64 > BigInt.asIntN(64, 2n * s_int64)) {
    s_int64 = BigInt.asIntN(64, s_int64 + arg_int64 / s_int64) / 2n;
    r_int64 = BigInt.asIntN(64, arg_int64 - BigInt.asIntN(64, s_int64 * s_int64));
  }
  // Iterations with src_ndigits <= 8:
  //
  // The next 1 or 2 iterations compute larger (outer) square roots with
  // src_ndigits <= 8, so the result still fits in an int64 (even though the
  // input no longer does) and we can continue to compute using int64
  // variables to avoid more expensive numeric computations.
  //
  // It is fairly easy to see that there is no risk of the intermediate
  // values below overflowing 64-bit integers.  In the worst case, the
  // previous iteration will have computed a 3-digit square root (of a
  // 6-digit input less than NBASE^6 / 4), so at the start of this
  // iteration, s will be less than NBASE^3 / 2 = 10^12 / 2, and r will be
  // less than 10^12.  In this case, blen will be 1, so numer will be less
  // than 10^17, and denom will be less than 10^12 (and hence u will also be
  // less than 10^12).  Finally, since q^2 = u*b + a0 - r, we can also be
  // sure that q^2 < 10^17.  Therefore all these quantities fit comfortably
  // in 64-bit integers.
  step--;
  while (step >= 0 && (src_ndigits = ndigits[step]) <= 8) {
    let b: number = 0;
    let a0: number = 0;
    let a1: number = 0;
    let i: number = 0;
    let numer: bigint = 0n;
    let denom: bigint = 0n;
    let q: bigint = 0n;
    let u: bigint = 0n;
    blen = Math.trunc((src_ndigits - src_idx) / 2);
    // Extract a1 and a0, and compute b
    a0 = 0;
    a1 = 0;
    b = 1;
    for (i = 0; i < blen; i++, src_idx++) {
      b = b * NBASE;
      a1 = a1 * NBASE;
      if (src_idx < arg.ndigits) {
        a1 += arg.digits$[arg.digits + src_idx];
      }
    }
    for (i = 0; i < blen; i++, src_idx++) {
      a0 = a0 * NBASE;
      if (src_idx < arg.ndigits) {
        a0 += arg.digits$[arg.digits + src_idx];
      }
    }
    // Compute (q,u) = DivRem(r*b + a1, 2*s)
    numer = BigInt.asIntN(64, BigInt.asIntN(64, r_int64 * BigInt(b)) + BigInt(a1));
    denom = BigInt.asIntN(64, 2n * s_int64);
    q = numer / denom;
    u = BigInt.asIntN(64, numer - BigInt.asIntN(64, q * denom));
    // Compute s = s*b + q and r = u*b + a0 - q^2
    s_int64 = BigInt.asIntN(64, BigInt.asIntN(64, s_int64 * BigInt(b)) + q);
    r_int64 = BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asIntN(64, u * BigInt(b)) + BigInt(a0)) - BigInt.asIntN(64, q * q));
    if (r_int64 < 0n) {
      // s is too large by 1; set r += s, s--, r += s
      r_int64 = BigInt.asIntN(64, r_int64 + s_int64);
      s_int64--;
      r_int64 = BigInt.asIntN(64, r_int64 + s_int64);
    } // All input digits consumed
    step--;
  }
  // On platforms with 128-bit integer support, we can further delay the
  // need to use numeric variables.
  if (step >= 0) {
    let s_int128: bigint = 0n;
    let r_int128: bigint = 0n;
    s_int128 = s_int64;
    r_int128 = r_int64;
    // Iterations with src_ndigits <= 16:
    //
    // The result fits in an int128 (even though the input doesn't) so we
    // use int128 variables to avoid more expensive numeric computations.
    while (step >= 0 && (src_ndigits = ndigits[step]) <= 16) {
      let b: bigint = 0n;
      let a0: bigint = 0n;
      let a1: bigint = 0n;
      let i: bigint = 0n;
      let numer: bigint = 0n;
      let denom: bigint = 0n;
      let q: bigint = 0n;
      let u: bigint = 0n;
      blen = Math.trunc((src_ndigits - src_idx) / 2);
      // Extract a1 and a0, and compute b
      a0 = 0n;
      a1 = 0n;
      b = 1n;
      for (i = 0n; i < BigInt(blen); i++, src_idx++) {
        b = BigInt.asIntN(64, b * 10000n);
        a1 = BigInt.asIntN(64, a1 * 10000n);
        if (src_idx < arg.ndigits) {
          a1 = BigInt.asIntN(64, a1 + BigInt(arg.digits$[arg.digits + src_idx]));
        }
      }
      for (i = 0n; i < BigInt(blen); i++, src_idx++) {
        a0 = BigInt.asIntN(64, a0 * 10000n);
        if (src_idx < arg.ndigits) {
          a0 = BigInt.asIntN(64, a0 + BigInt(arg.digits$[arg.digits + src_idx]));
        }
      }
      // Compute (q,u) = DivRem(r*b + a1, 2*s)
      numer = BigInt.asIntN(128, BigInt.asIntN(128, r_int128 * b) + a1);
      denom = BigInt.asIntN(128, 2n * s_int128);
      q = numer / denom;
      u = BigInt.asIntN(128, numer - BigInt.asIntN(128, q * denom));
      // Compute s = s*b + q and r = u*b + a0 - q^2
      s_int128 = BigInt.asIntN(128, BigInt.asIntN(128, s_int128 * b) + q);
      r_int128 = BigInt.asIntN(128, BigInt.asIntN(128, BigInt.asIntN(128, u * b) + a0) - BigInt.asIntN(128, q * q));
      if (r_int128 < 0n) {
        // s is too large by 1; set r += s, s--, r += s
        r_int128 = BigInt.asIntN(128, r_int128 + s_int128);
        s_int128--;
        r_int128 = BigInt.asIntN(128, r_int128 + s_int128);
      } // All input digits consumed
      step--;
    }
    // All remaining iterations require numeric variables.  Convert the
    // integer values to NumericVar and continue.  Note that in the final
    // iteration we don't need the remainder, so we can save a few cycles
    // there by not fully computing it.
    int128_to_numericvar(s_int128, s_var);
    if (step >= 0) {
      int128_to_numericvar(r_int128, r_var);
    }
  } else {
    int64_to_numericvar(s_int64, s_var);
    // step < 0, so we certainly don't need r
  }
  // !HAVE_INT128
  // HAVE_INT128
  // The remaining iterations with src_ndigits > 8 (or 16, if have int128)
  // use numeric variables.
  while (step >= 0) {
    let tmp_len: number = 0;
    src_ndigits = ndigits[step];
    blen = Math.trunc((src_ndigits - src_idx) / 2);
    // Extract a1 and a0
    if (src_idx < arg.ndigits) {
      tmp_len = blen < arg.ndigits - src_idx ? blen : arg.ndigits - src_idx;
      alloc_var(a1_var, tmp_len);
      copyNumbers(a1_var.digits$, a1_var.digits, arg.digits$, arg.digits + src_idx, "i16", tmp_len * 2);
      a1_var.weight = blen - 1;
      a1_var.sign = NUMERIC_POS;
      a1_var.dscale = 0;
      strip_var(a1_var);
    } else {
      zero_var(a1_var);
      a1_var.dscale = 0;
    }
    src_idx += blen;
    if (src_idx < arg.ndigits) {
      tmp_len = blen < arg.ndigits - src_idx ? blen : arg.ndigits - src_idx;
      alloc_var(a0_var, tmp_len);
      copyNumbers(a0_var.digits$, a0_var.digits, arg.digits$, arg.digits + src_idx, "i16", tmp_len * 2);
      a0_var.weight = blen - 1;
      a0_var.sign = NUMERIC_POS;
      a0_var.dscale = 0;
      strip_var(a0_var);
    } else {
      zero_var(a0_var);
      a0_var.dscale = 0;
    }
    src_idx += blen;
    // Compute (q,u) = DivRem(r*b + a1, 2*s)
    set_var_from_var(r_var, q_var);
    q_var.weight += blen;
    add_var(q_var, a1_var, q_var);
    add_var(s_var, s_var, u_var);
    div_mod_var(q_var, u_var, q_var, u_var);
    // Compute s = s*b + q
    s_var.weight += blen;
    add_var(s_var, q_var, s_var);
    // Compute r = u*b + a0 - q^2.
    //
    // In the final iteration, we don't actually need r; we just need to
    // know whether it is negative, so that we know whether to adjust s.
    // So instead of the final subtraction we can just compare.
    u_var.weight += blen;
    add_var(u_var, a0_var, u_var);
    mul_var(q_var, q_var, q_var, 0);
    if (step > 0) {
      // Need r for later iterations
      sub_var(u_var, q_var, r_var);
      if (r_var.sign === NUMERIC_NEG) {
        // s is too large by 1; set r += s, s--, r += s
        add_var(r_var, s_var, r_var);
        sub_var(s_var, const_one, s_var);
        add_var(r_var, s_var, r_var);
      }
    } else {
      // Don't need r anymore, except to test if s is too large by 1
      if (cmp_var(u_var, q_var) < 0) {
        sub_var(s_var, const_one, s_var);
      }
    } // All input digits consumed
    step--;
  }
  // Construct the final result, rounding it to the requested precision.
  set_var_from_var(s_var, result);
  result.weight = res_weight;
  result.sign = NUMERIC_POS;
  // Round to target rscale (and set result->dscale)
  round_var(result, rscale);
  // Strip leading and trailing zeroes
  strip_var(result);
  free_var(s_var);
  free_var(r_var);
  free_var(a0_var);
  free_var(a1_var);
  free_var(q_var);
  free_var(u_var);
}

/**
 * exp_var() -
 *
 * Raise e to the power of x, computed to rscale fractional digits
 */
export function exp_var(arg: NumericVar, result: NumericVar, rscale: number): void {
  let ni: number = 0;
  let val: number = 0;
  let dweight: number = 0;
  let ndiv2: number = 0;
  let sig_digits: number = 0;
  let local_rscale: number = 0;
  const x = new NumericVar();
  const elem = new NumericVar();
  set_var_from_var(arg, x);
  // Estimate the dweight of the result using floating point arithmetic, so
  // that we can choose an appropriate local rscale for the calculation.
  val = numericvar_to_double_no_overflow(x);
  // Guard against overflow/underflow
  // If you change this limit, see also power_var()'s limit
  if (fabs(val) >= NUMERIC_MAX_RESULT_SCALE * 3) {
    if (val > 0) {
      throw ereport(21, $c, 10506, 'exp_var')(errcode(50331778), errmsg("value overflows numeric format"));
    }
    zero_var(result);
    result.dscale = rscale;
    return;
  }
  // decimal weight = log10(e^x) = x * log10(e)
  dweight = Math.trunc(val * 0.434294481903252);
  // Reduce x to the range -0.01 <= x <= 0.01 (approximately) by dividing by
  // 2^ndiv2, to improve the convergence rate of the Taylor series.
  //
  // Note that the overflow check above ensures that fabs(x) < 6000, which
  // means that ndiv2 <= 20 here.
  if (fabs(val) > 0.01) {
    ndiv2 = 1;
    val /= 2;
    while (fabs(val) > 0.01) {
      ndiv2++;
      val /= 2;
    }
    local_rscale = x.dscale + ndiv2;
    div_var_int(x, 1 << ndiv2, 0, x, local_rscale, true);
  } else {
    ndiv2 = 0;
  }
  // Set the scale for the Taylor series expansion.  The final result has
  // (dweight + rscale + 1) significant digits.  In addition, we have to
  // raise the Taylor series result to the power 2^ndiv2, which introduces
  // an error of up to around log10(2^ndiv2) digits, so work with this many
  // extra digits of precision (plus a few more for good measure).
  sig_digits = 1 + dweight + rscale + Math.trunc(ndiv2 * 0.301029995663981);
  sig_digits = (sig_digits > 0 ? sig_digits : 0) + 8;
  local_rscale = sig_digits - 1;
  // Use the Taylor series
  //
  // exp(x) = 1 + x + x^2/2! + x^3/3! + ...
  //
  // Given the limited range of x, this should converge reasonably quickly.
  // We run the series until the terms fall below the local_rscale limit.
  add_var(const_one, x, result);
  mul_var(x, x, elem, local_rscale);
  ni = 2;
  div_var_int(elem, ni, 0, elem, local_rscale, true);
  while (elem.ndigits !== 0) {
    add_var(result, elem, result);
    mul_var(elem, x, elem, local_rscale);
    ni++;
    div_var_int(elem, ni, 0, elem, local_rscale, true);
  }
  // Compensate for the argument range reduction.  Since the weight of the
  // result doubles with each multiplication, we can reduce the local rscale
  // as we proceed.
  while (ndiv2-- > 0) {
    local_rscale = sig_digits - result.weight * 2 * DEC_DIGITS;
    local_rscale = local_rscale > 0 ? local_rscale : 0;
    mul_var(result, result, result, local_rscale);
  }
  // Round to requested rscale
  round_var(result, rscale);
  free_var(x);
  free_var(elem);
}

/**
 * Estimate the dweight of the most significant decimal digit of the natural
 * logarithm of a number.
 *
 * Essentially, we're approximating log10(abs(ln(var))).  This is used to
 * determine the appropriate rscale when computing natural logarithms.
 *
 * Note: many callers call this before range-checking the input.  Therefore,
 * we must be robust against values that are invalid to apply ln() to.
 * We don't wish to throw an error here, so just return zero in such cases.
 */
export function estimate_ln_dweight(var_: NumericVar): number {
  let ln_dweight: number = 0;
  // Caller should fail on ln(negative), but for the moment return zero
  if (var_.sign !== NUMERIC_POS) {
    return 0;
  }
  if (cmp_var(var_, const_zero_point_nine) >= 0 && cmp_var(var_, const_one_point_one) <= 0) {
    // 0.9 <= var <= 1.1
    //
    // ln(var) has a negative weight (possibly very large).  To get a
    // reasonably accurate result, estimate it using ln(1+x) ~= x.
    const x = new NumericVar();
    sub_var(var_, const_one, x);
    if (x.ndigits > 0) {
      // Use weight of most significant decimal digit of x
      ln_dweight = x.weight * DEC_DIGITS + Math.trunc(log10(x.digits$[x.digits]));
    } else {
      // x = 0.  Since ln(1) = 0 exactly, we don't need extra digits
      ln_dweight = 0;
    }
    free_var(x);
  } else {
    // Estimate the logarithm using the first couple of digits from the
    // input number.  This will give an accurate result whenever the input
    // is not too close to 1.
    if (var_.ndigits > 0) {
      let digits: number = 0;
      let dweight: number = 0;
      let ln_var: number = 0;
      digits = var_.digits$[var_.digits];
      dweight = var_.weight * DEC_DIGITS;
      if (var_.ndigits > 1) {
        digits = digits * NBASE + var_.digits$[var_.digits + 1];
        dweight -= DEC_DIGITS;
      }
      // We have var ~= digits * 10^dweight
      // so ln(var) ~= ln(digits) + dweight * ln(10)
      ln_var = log(digits) + dweight * 2.302585092994046;
      ln_dweight = Math.trunc(log10(fabs(ln_var)));
    } else {
      // Caller should fail on ln(0), but for the moment return zero
      ln_dweight = 0;
    }
  }
  return ln_dweight;
}

/**
 * ln_var() -
 *
 * Compute the natural log of x
 */
export function ln_var(arg: NumericVar, result: NumericVar, rscale: number): void {
  let ni: number = 0;
  let nsqrt: number = 0;
  let local_rscale: number = 0;
  let cmp: number = 0;
  cmp = cmp_var(arg, const_zero);
  if (cmp === 0) {
    throw ereport(21, $c, 10703, 'ln_var')(errcode(352583810), errmsg("cannot take logarithm of zero"));
  } else if (cmp < 0) {
    throw ereport(21, $c, 10707, 'ln_var')(errcode(352583810), errmsg("cannot take logarithm of a negative number"));
  }
  const x = new NumericVar();
  const xx = new NumericVar();
  const elem = new NumericVar();
  const fact = new NumericVar();
  set_var_from_var(arg, x);
  set_var_from_var(const_two, fact);
  // Reduce input into range 0.9 < x < 1.1 with repeated sqrt() operations.
  //
  // The final logarithm will have up to around rscale+6 significant digits.
  // Each sqrt() will roughly halve the weight of x, so adjust the local
  // rscale as we work so that we keep this many significant digits at each
  // step (plus a few more for good measure).
  //
  // Note that we allow local_rscale < 0 during this input reduction
  // process, which implies rounding before the decimal point.  sqrt_var()
  // explicitly supports this, and it significantly reduces the work
  // required to reduce very large inputs to the required range.  Once the
  // input reduction is complete, x.weight will be 0 and its display scale
  // will be non-negative again.
  nsqrt = 0;
  while (cmp_var(x, const_zero_point_nine) <= 0) {
    local_rscale = rscale - Math.trunc(x.weight * DEC_DIGITS / 2) + 8;
    sqrt_var(x, x, local_rscale);
    mul_var(fact, const_two, fact, 0);
    nsqrt++;
  }
  while (cmp_var(x, const_one_point_one) >= 0) {
    local_rscale = rscale - Math.trunc(x.weight * DEC_DIGITS / 2) + 8;
    sqrt_var(x, x, local_rscale);
    mul_var(fact, const_two, fact, 0);
    nsqrt++;
  }
  // We use the Taylor series for 0.5 * ln((1+z)/(1-z)),
  //
  // z + z^3/3 + z^5/5 + ...
  //
  // where z = (x-1)/(x+1) is in the range (approximately) -0.053 .. 0.048
  // due to the above range-reduction of x.
  //
  // The convergence of this is not as fast as one would like, but is
  // tolerable given that z is small.
  //
  // The Taylor series result will be multiplied by 2^(nsqrt+1), which has a
  // decimal weight of (nsqrt+1) * log10(2), so work with this many extra
  // digits of precision (plus a few more for good measure).
  local_rscale = rscale + Math.trunc((nsqrt + 1) * 0.301029995663981) + 8;
  sub_var(x, const_one, result);
  add_var(x, const_one, elem);
  div_var(result, elem, result, local_rscale, true, false);
  set_var_from_var(result, xx);
  mul_var(result, result, x, local_rscale);
  ni = 1;
  for (;;) {
    ni += 2;
    mul_var(xx, x, xx, local_rscale);
    div_var_int(xx, ni, 0, elem, local_rscale, true);
    if (elem.ndigits === 0) {
      break;
    }
    add_var(result, elem, result);
    if (elem.weight < result.weight - Math.trunc(local_rscale * 2 / DEC_DIGITS)) {
      break;
    }
  }
  // Compensate for argument range reduction, round to requested rscale
  mul_var(result, fact, result, rscale);
  free_var(x);
  free_var(xx);
  free_var(elem);
  free_var(fact);
}

/**
 * log_var() -
 *
 * Compute the logarithm of num in a given base.
 *
 * Note: this routine chooses dscale of the result.
 */
export function log_var(base: NumericVar, num: NumericVar, result: NumericVar): void {
  let ln_base_dweight: number = 0;
  let ln_num_dweight: number = 0;
  let result_dweight: number = 0;
  let rscale: number = 0;
  let ln_base_rscale: number = 0;
  let ln_num_rscale: number = 0;
  const ln_base = new NumericVar();
  const ln_num = new NumericVar();
  // Estimated dweights of ln(base), ln(num) and the final result
  ln_base_dweight = estimate_ln_dweight(base);
  ln_num_dweight = estimate_ln_dweight(num);
  result_dweight = ln_num_dweight - ln_base_dweight;
  // Select the scale of the result so that it will have at least
  // NUMERIC_MIN_SIG_DIGITS significant digits and is not less than either
  // input's display scale.
  rscale = NUMERIC_MIN_SIG_DIGITS - result_dweight;
  rscale = rscale > base.dscale ? rscale : base.dscale;
  rscale = rscale > num.dscale ? rscale : num.dscale;
  rscale = rscale > 0 ? rscale : 0;
  rscale = rscale < 1000 ? rscale : 1000;
  // Set the scales for ln(base) and ln(num) so that they each have more
  // significant digits than the final result.
  ln_base_rscale = rscale + result_dweight - ln_base_dweight + 8;
  ln_base_rscale = ln_base_rscale > 0 ? ln_base_rscale : 0;
  ln_num_rscale = rscale + result_dweight - ln_num_dweight + 8;
  ln_num_rscale = ln_num_rscale > 0 ? ln_num_rscale : 0;
  // Form natural logarithms
  ln_var(base, ln_base, ln_base_rscale);
  ln_var(num, ln_num, ln_num_rscale);
  // Divide and round to the required scale
  div_var(ln_num, ln_base, result, rscale, true, false);
  free_var(ln_num);
  free_var(ln_base);
}

/**
 * power_var() -
 *
 * Raise base to the power of exp
 *
 * Note: this routine chooses dscale of the result.
 */
export function power_var(base: NumericVar, exp: NumericVar, result: NumericVar): void {
  let res_sign: number = 0;
  let ln_dweight: number = 0;
  let rscale: number = 0;
  let sig_digits: number = 0;
  let local_rscale: number = 0;
  let val: number = 0;
  // If exp can be represented as an integer, use power_var_int
  if (exp.ndigits === 0 || exp.ndigits <= exp.weight + 1) {
    // exact integer, but does it fit in int?
    const expval64 = [0n];
    if (numericvar_to_int64(exp, expval64)) {
      if (expval64[0] >= -2147483648n && expval64[0] <= 2147483647n) {
        // Okay, use power_var_int
        power_var_int(base, Number(BigInt.asIntN(32, expval64[0])), exp.dscale, result);
        return;
      }
    }
  }
  // This avoids log(0) for cases of 0 raised to a non-integer.  0 ^ 0 is
  // handled by power_var_int().
  if (cmp_var(base, const_zero) === 0) {
    set_var_from_var(const_zero, result);
    result.dscale = NUMERIC_MIN_SIG_DIGITS; // no need to round
    return;
  }
  const abs_base = new NumericVar();
  const ln_base = new NumericVar();
  const ln_num = new NumericVar();
  // If base is negative, insist that exp be an integer.  The result is then
  // positive if exp is even and negative if exp is odd.
  if (base.sign === NUMERIC_NEG) {
    // Check that exp is an integer.  This error code is defined by the
    // SQL standard, and matches other errors in numeric_power().
    if (exp.ndigits > 0 && exp.ndigits > exp.weight + 1) {
      throw ereport(21, $c, 10923, 'power_var')(errcode(369361026), errmsg("a negative number raised to a non-integer power yields a complex result"));
    }
    // Test if exp is odd or even
    if (exp.ndigits > 0 && exp.ndigits === exp.weight + 1 && (exp.digits$[exp.digits + (exp.ndigits - 1)] & 1) !== 0) {
      res_sign = NUMERIC_NEG;
    } else {
      res_sign = NUMERIC_POS;
    }
    // Then work with abs(base) below
    set_var_from_var(base, abs_base);
    abs_base.sign = NUMERIC_POS;
    base = abs_base;
  } else {
    res_sign = NUMERIC_POS;
  }
  // Decide on the scale for the ln() calculation.  For this we need an
  // estimate of the weight of the result, which we obtain by doing an
  // initial low-precision calculation of exp * ln(base).
  //
  // We want result = e ^ (exp * ln(base))
  // so result dweight = log10(result) = exp * ln(base) * log10(e)
  //
  // We also perform a crude overflow test here so that we can exit early if
  // the full-precision result is sure to overflow, and to guard against
  // integer overflow when determining the scale for the real calculation.
  // exp_var() supports inputs up to NUMERIC_MAX_RESULT_SCALE * 3, so the
  // result will overflow if exp * ln(base) >= NUMERIC_MAX_RESULT_SCALE * 3.
  // Since the values here are only approximations, we apply a small fuzz
  // factor to this overflow test and let exp_var() determine the exact
  // overflow threshold so that it is consistent for all inputs.
  ln_dweight = estimate_ln_dweight(base);
  // Set the scale for the low-precision calculation, computing ln(base) to
  // around 8 significant digits.  Note that ln_dweight may be as small as
  // -NUMERIC_DSCALE_MAX, so the scale may exceed NUMERIC_MAX_DISPLAY_SCALE
  // here.
  local_rscale = 8 - ln_dweight;
  local_rscale = local_rscale > 0 ? local_rscale : 0;
  ln_var(base, ln_base, local_rscale);
  mul_var(ln_base, exp, ln_num, local_rscale);
  val = numericvar_to_double_no_overflow(ln_num);
  // initial overflow/underflow test with fuzz factor
  if (fabs(val) > NUMERIC_MAX_RESULT_SCALE * 3.01) {
    if (val > 0) {
      throw ereport(21, $c, 10981, 'power_var')(errcode(50331778), errmsg("value overflows numeric format"));
    }
    zero_var(result);
    result.dscale = NUMERIC_MAX_DISPLAY_SCALE;
    return;
  }
  val *= 0.434294481903252; // approximate decimal result weight
  // choose the result scale
  rscale = NUMERIC_MIN_SIG_DIGITS - Math.trunc(val);
  rscale = rscale > base.dscale ? rscale : base.dscale;
  rscale = rscale > exp.dscale ? rscale : exp.dscale;
  rscale = rscale > 0 ? rscale : 0;
  rscale = rscale < 1000 ? rscale : 1000;
  // significant digits required in the result
  sig_digits = rscale + Math.trunc(val);
  sig_digits = sig_digits > 0 ? sig_digits : 0;
  // set the scale for the real exp * ln(base) calculation
  local_rscale = sig_digits - ln_dweight + 8;
  local_rscale = local_rscale > 0 ? local_rscale : 0;
  // and do the real calculation
  ln_var(base, ln_base, local_rscale);
  mul_var(ln_base, exp, ln_num, local_rscale);
  exp_var(ln_num, result, rscale);
  if (res_sign === NUMERIC_NEG && result.ndigits > 0) {
    result.sign = NUMERIC_NEG;
  }
  free_var(ln_num);
  free_var(ln_base);
  free_var(abs_base);
}

/**
 * power_var_int() -
 *
 * Raise base to the power of exp, where exp is an integer.
 *
 * Note: this routine chooses dscale of the result.
 */
export function power_var_int(base: NumericVar, exp: number, exp_dscale: number, result: NumericVar): void {
  let f: number = 0;
  let p: number = 0;
  let i: number = 0;
  let rscale: number = 0;
  let sig_digits: number = 0;
  let mask: number = 0;
  let neg: boolean = false;
  let local_rscale: number = 0;
  // Choose the result scale.  For this we need an estimate of the decimal
  // weight of the result, which we obtain by approximating using double
  // precision arithmetic.
  //
  // We also perform crude overflow/underflow tests here so that we can exit
  // early if the result is sure to overflow/underflow, and to guard against
  // integer overflow when choosing the result scale.
  if (base.ndigits !== 0) {
    // Choose f (double) and p (int) such that base ~= f * 10^p.
    // Then log10(result) = log10(base^exp) ~= exp * (log10(f) + p).
    f = base.digits$[base.digits];
    p = base.weight * DEC_DIGITS;
    for (i = 1; i < base.ndigits && i * DEC_DIGITS < 16; i++) {
      f = f * NBASE + base.digits$[base.digits + i];
      p -= DEC_DIGITS;
    }
    f = exp * (log10(f) + p); // approximate decimal result weight
  } else {
    f = 0; // result is 0 or 1 (weight 0), or error
  }
  // overflow/underflow tests with fuzz factors
  if (f > (NUMERIC_WEIGHT_MAX + 1) * DEC_DIGITS) {
    throw ereport(21, $c, 11075, 'power_var_int')(errcode(50331778), errmsg("value overflows numeric format"));
  }
  if (f + 1 < -NUMERIC_MAX_DISPLAY_SCALE) {
    zero_var(result);
    result.dscale = NUMERIC_MAX_DISPLAY_SCALE;
    return;
  }
  // Choose the result scale in the same way as power_var(), so it has at
  // least NUMERIC_MIN_SIG_DIGITS significant digits and is not less than
  // either input's display scale.
  rscale = NUMERIC_MIN_SIG_DIGITS - Math.trunc(f);
  rscale = rscale > base.dscale ? rscale : base.dscale;
  rscale = rscale > exp_dscale ? rscale : exp_dscale;
  rscale = rscale > 0 ? rscale : 0;
  rscale = rscale < 1000 ? rscale : 1000;
  // Handle some common special cases, as well as corner cases
  switch (exp) {
    case 0:
      // While 0 ^ 0 can be either 1 or indeterminate (error), we treat
      // it as 1 because most programming languages do this. SQL:2003
      // also requires a return value of 1.
      // https://en.wikipedia.org/wiki/Exponentiation#Zero_to_the_zero_power
      set_var_from_var(const_one, result);
      result.dscale = rscale; // no need to round
      return;
    case 1:
      set_var_from_var(base, result);
      round_var(result, rscale);
      return;
    case -1:
      div_var(const_one, base, result, rscale, true, true);
      return;
    case 2:
      mul_var(base, base, result, rscale);
      return;
    default:
      break;
  }
  // Handle the special case where the base is zero
  if (base.ndigits === 0) {
    if (exp < 0) {
      throw ereport(21, $c, 11128, 'power_var_int')(errcode(33816706), errmsg("division by zero"));
    }
    zero_var(result);
    result.dscale = rscale;
    return;
  }
  // The general case repeatedly multiplies base according to the bit
  // pattern of exp.
  //
  // The local rscale used for each multiplication is varied to keep a fixed
  // number of significant digits, sufficient to give the required result
  // scale.
  // Approximate number of significant digits in the result.  Note that the
  // underflow test above, together with the choice of rscale, ensures that
  // this approximation is necessarily > 0.
  sig_digits = 1 + rscale + Math.trunc(f);
  // The multiplications to produce the result may introduce an error of up
  // to around log10(abs(exp)) digits, so work with this many extra digits
  // of precision (plus a few more for good measure).
  sig_digits += Math.trunc(log(fabs(exp))) + 8;
  // Now we can proceed with the multiplications.
  neg = exp < 0;
  mask = pg_abs_s32(exp);
  const base_prod = new NumericVar();
  set_var_from_var(base, base_prod);
  if (mask & 1) {
    set_var_from_var(base, result);
  } else {
    set_var_from_var(const_one, result);
  }
  while ((mask = mask >>> 1) > 0) {
    // Do the multiplications using rscales large enough to hold the
    // results to the required number of significant digits, but don't
    // waste time by exceeding the scales of the numbers themselves.
    local_rscale = sig_digits - 2 * base_prod.weight * DEC_DIGITS;
    local_rscale = local_rscale < 2 * base_prod.dscale ? local_rscale : 2 * base_prod.dscale;
    local_rscale = local_rscale > 0 ? local_rscale : 0;
    mul_var(base_prod, base_prod, base_prod, local_rscale);
    if (mask & 1) {
      local_rscale = sig_digits - (base_prod.weight + result.weight) * DEC_DIGITS;
      local_rscale = local_rscale < base_prod.dscale + result.dscale ? local_rscale : base_prod.dscale + result.dscale;
      local_rscale = local_rscale > 0 ? local_rscale : 0;
      mul_var(base_prod, result, result, local_rscale);
    }
    // When abs(base) > 1, the number of digits to the left of the decimal
    // point in base_prod doubles at each iteration, so if exp is large we
    // could easily spend large amounts of time and memory space doing the
    // multiplications.  But once the weight exceeds what will fit in
    // int16, the final result is guaranteed to overflow (or underflow, if
    // exp < 0), so we can give up before wasting too many cycles.
    if (base_prod.weight > NUMERIC_WEIGHT_MAX || result.weight > NUMERIC_WEIGHT_MAX) {
      // overflow, unless neg, in which case result should be 0
      if (!neg) {
        throw ereport(21, $c, 11210, 'power_var_int')(errcode(50331778), errmsg("value overflows numeric format"));
      }
      zero_var(result);
      neg = false;
      break;
    }
  }
  free_var(base_prod);
  // Compensate for input sign, and round to requested rscale
  if (neg) {
    div_var(const_one, result, result, rscale, true, false);
  } else {
    round_var(result, rscale);
  }
}

/**
 * power_ten_int() -
 *
 * Raise ten to the power of exp, where exp is an integer.  Note that unlike
 * power_var_int(), this does no overflow/underflow checking or rounding.
 */
export function power_ten_int(exp: number, result: NumericVar): void {
  // Construct the result directly, starting from 10^0 = 1
  set_var_from_var(const_one, result);
  // Scale needed to represent the result exactly
  result.dscale = exp < 0 ? -exp : 0;
  // Base-NBASE weight of result and remaining exponent
  if (exp >= 0) {
    result.weight = Math.trunc(exp / DEC_DIGITS);
  } else {
    result.weight = Math.trunc((exp + 1) / DEC_DIGITS) - 1;
  }
  exp -= result.weight * DEC_DIGITS;
  // Final adjustment of the result's single NBASE digit
  while (exp-- > 0) {
    result.digits$[result.digits] = toInt16(result.digits$[result.digits] * 10);
  }
}

/** random_var() - return a random value in the range [rmin, rmax]. */
export function random_var(state_: pg_prng_state, rmin: NumericVar, rmax: NumericVar, result: NumericVar): void {
  let rscale: number = 0;
  let res_ndigits: number = 0;
  let n: number = 0;
  let pow10: number = 0;
  let i: number = 0;
  let rlen64: bigint = 0n;
  let rlen64_ndigits: number = 0;
  rscale = rmin.dscale > rmax.dscale ? rmin.dscale : rmax.dscale;
  const rlen = new NumericVar();
  // Compute rlen = rmax - rmin and check the range bounds
  sub_var(rmax, rmin, rlen);
  if (rlen.sign === NUMERIC_NEG) {
    throw ereport(21, $c, 11279, 'random_var')(errcode(50856066), errmsg("lower bound must be less than or equal to upper bound"));
  }
  // Special case for an empty range
  if (rlen.ndigits === 0) {
    set_var_from_var(rmin, result);
    result.dscale = rscale;
    free_var(rlen);
    return;
  }
  // Otherwise, select a random value in the range [0, rlen = rmax - rmin],
  // and shift it to the required range by adding rmin.
  // Required result digits
  res_ndigits = rlen.weight + 1 + Math.trunc((rscale + DEC_DIGITS - 1) / DEC_DIGITS);
  // To get the required rscale, the final result digit must be a multiple
  // of pow10 = 10^n, where n = (-rscale) mod DEC_DIGITS.
  n = Math.trunc((rscale + DEC_DIGITS - 1) / DEC_DIGITS) * DEC_DIGITS - rscale;
  pow10 = 1;
  for (i = 0; i < n; i++) {
    pow10 = pow10 * 10;
  }
  // To choose a random value uniformly from the range [0, rlen], we choose
  // from the slightly larger range [0, rlen2], where rlen2 is formed from
  // rlen by copying the first 4 NBASE digits, and setting all remaining
  // decimal digits to "9".
  //
  // Without loss of generality, we can ignore the weight of rlen2 and treat
  // it as a pure integer for the purposes of this discussion.  The process
  // above gives rlen2 + 1 = rlen64 * 10^N, for some integer N, where rlen64
  // is a 64-bit integer formed from the first 4 NBASE digits copied from
  // rlen.  Since this trivially factors into smaller pieces that fit in
  // 64-bit integers, the task of choosing a random value uniformly from the
  // rlen2 + 1 possible values in [0, rlen2] is much simpler.
  //
  // If the random value selected is too large, it is rejected, and we try
  // again until we get a result <= rlen, ensuring that the overall result
  // is uniform (no particular value is any more likely than any other).
  //
  // Since rlen64 holds 4 NBASE digits from rlen, it contains at least
  // DEC_DIGITS * 3 + 1 decimal digits (i.e., at least 13 decimal digits,
  // when DEC_DIGITS is 4). Therefore the probability of needing to reject
  // the value chosen and retry is less than 1e-13.
  rlen64 = BigInt.asUintN(64, BigInt(rlen.digits$[rlen.digits]));
  rlen64_ndigits = 1;
  while (rlen64_ndigits < res_ndigits && rlen64_ndigits < 4) {
    rlen64 = BigInt.asUintN(64, rlen64 * 10000n);
    if (rlen64_ndigits < rlen.ndigits) {
      rlen64 = BigInt.asUintN(64, rlen64 + BigInt.asUintN(64, BigInt(rlen.digits$[rlen.digits + rlen64_ndigits])));
    }
    rlen64_ndigits++;
  }
  // Loop until we get a result <= rlen
  do {
    let res_digits$: Arr<number> = null, res_digits = 0;
    let rand: bigint = 0n;
    let whole_ndigits: number = 0;
    alloc_var(result, res_ndigits);
    result.sign = NUMERIC_POS;
    result.weight = rlen.weight;
    result.dscale = rscale;
    res_digits$ = result.digits$, res_digits = result.digits;
    // Set the first rlen64_ndigits using a random value in [0, rlen64].
    //
    // If this is the whole result, and rscale is not a multiple of
    // DEC_DIGITS (pow10 from above is not 1), then we need this to be a
    // multiple of pow10.
    if (rlen64_ndigits === res_ndigits && pow10 !== 1) {
      rand = BigInt.asUintN(64, pg_prng_uint64_range(state_, 0n, rlen64 / BigInt.asUintN(64, BigInt(pow10))) * BigInt.asUintN(64, BigInt(pow10)));
    } else {
      rand = pg_prng_uint64_range(state_, 0n, rlen64);
    }
    for (i = rlen64_ndigits - 1; i >= 0; i--) {
      res_digits$[res_digits + i] = Number(BigInt.asIntN(16, rand % 10000n));
      rand = rand / 10000n;
    }
    // Set the remaining digits to random values in range [0, NBASE),
    // noting that the last digit needs to be a multiple of pow10.
    whole_ndigits = res_ndigits;
    if (pow10 !== 1) {
      whole_ndigits--;
    }
    // Set whole digits in groups of 4 for best performance
    i = rlen64_ndigits;
    while (i < whole_ndigits - 3) {
      rand = pg_prng_uint64_range(state_, 0n, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, 10000n * 10000n) * 10000n) * 10000n) - 1n));
      res_digits$[res_digits + i++] = Number(BigInt.asIntN(16, rand % 10000n));
      rand = rand / 10000n;
      res_digits$[res_digits + i++] = Number(BigInt.asIntN(16, rand % 10000n));
      rand = rand / 10000n;
      res_digits$[res_digits + i++] = Number(BigInt.asIntN(16, rand % 10000n));
      rand = rand / 10000n;
      res_digits$[res_digits + i++] = Number(BigInt.asIntN(16, rand));
    }
    // Remaining whole digits
    while (i < whole_ndigits) {
      rand = pg_prng_uint64_range(state_, 0n, 9999n);
      res_digits$[res_digits + i++] = Number(BigInt.asIntN(16, rand));
    }
    // Final partial digit (multiple of pow10)
    if (i < res_ndigits) {
      rand = BigInt.asUintN(64, pg_prng_uint64_range(state_, 0n, BigInt.asUintN(64, BigInt(Math.trunc(NBASE / pow10) - 1))) * BigInt.asUintN(64, BigInt(pow10)));
      res_digits$[res_digits + i] = Number(BigInt.asIntN(16, rand));
    }
    // Remove leading/trailing zeroes
    strip_var(result);
    // If result > rlen, try again
  } while (cmp_var(result, rlen) > 0);
  // Offset the result to the required range
  add_var(result, rmin, result);
  free_var(rlen);
}

// Following are the lowest level functions that operate unsigned
// on the variable level

/**
 * cmp_abs() -
 *
 * Compare the absolute values of var1 and var2
 * Returns:  -1 for ABS(var1) < ABS(var2)
 *       0  for ABS(var1) == ABS(var2)
 *       1  for ABS(var1) > ABS(var2)
 */
export function cmp_abs(var1: NumericVar, var2: NumericVar): number {
  return cmp_abs_common(subArr(var1.digits$, var1.digits), var1.ndigits, var1.weight, subArr(var2.digits$, var2.digits), var2.ndigits, var2.weight);
}

/**
 * cmp_abs_common() -
 *
 * Main routine of cmp_abs(). This function can be used by both
 * NumericVar and Numeric.
 */
export function cmp_abs_common(var1digits: Arr<number>, var1ndigits: number, var1weight: number, var2digits: Arr<number>, var2ndigits: number, var2weight: number): number {
  let i1: number = 0;
  let i2: number = 0;
  // Check any digits before the first common digit
  while (var1weight > var2weight && i1 < var1ndigits) {
    if (var1digits[i1++] !== 0) {
      return 1;
    }
    var1weight--;
  }
  while (var2weight > var1weight && i2 < var2ndigits) {
    if (var2digits[i2++] !== 0) {
      return -1;
    }
    var2weight--;
  }
  // At this point, either w1 == w2 or we've run out of digits
  if (var1weight === var2weight) {
    while (i1 < var1ndigits && i2 < var2ndigits) {
      const stat: number = var1digits[i1++] - var2digits[i2++];
      if (stat) {
        if (stat > 0) {
          return 1;
        }
        return -1;
      }
    }
  }
  // At this point, we've run out of digits on one side or the other; so any
  // remaining nonzero digits imply that side is larger
  while (i1 < var1ndigits) {
    if (var1digits[i1++] !== 0) {
      return 1;
    }
  }
  while (i2 < var2ndigits) {
    if (var2digits[i2++] !== 0) {
      return -1;
    }
  }
  return 0;
}

/**
 * add_abs() -
 *
 * Add the absolute values of two variables into result.
 * result might point to one of the operands without danger.
 */
export function add_abs(var1: NumericVar, var2: NumericVar, result: NumericVar): void {
  let res_buf: Arr<number> = null;
  let res_digits$: Arr<number> = null, res_digits = 0;
  let res_ndigits: number = 0;
  let res_weight: number = 0;
  let res_rscale: number = 0;
  let rscale1: number = 0;
  let rscale2: number = 0;
  let res_dscale: number = 0;
  let i: number = 0;
  let i1: number = 0;
  let i2: number = 0;
  let carry: number = 0;
  // copy these values into local vars for speed in inner loop
  const var1ndigits: number = var1.ndigits;
  const var2ndigits: number = var2.ndigits;
  let var1digits$: Arr<number> = var1.digits$, var1digits = var1.digits;
  let var2digits$: Arr<number> = var2.digits$, var2digits = var2.digits;
  res_weight = (var1.weight > var2.weight ? var1.weight : var2.weight) + 1;
  res_dscale = var1.dscale > var2.dscale ? var1.dscale : var2.dscale;
  // Note: here we are figuring rscale in base-NBASE digits
  rscale1 = var1.ndigits - var1.weight - 1;
  rscale2 = var2.ndigits - var2.weight - 1;
  res_rscale = rscale1 > rscale2 ? rscale1 : rscale2;
  res_ndigits = res_rscale + res_weight + 1;
  if (res_ndigits <= 0) {
    res_ndigits = 1;
  }
  res_buf = numbers(Int16Array, res_ndigits + 1);
  res_buf[0] = 0; // spare digit for later rounding
  res_digits$ = res_buf, res_digits = 1;
  i1 = res_rscale + var1.weight + 1;
  i2 = res_rscale + var2.weight + 1;
  for (i = res_ndigits - 1; i >= 0; i--) {
    i1--;
    i2--;
    if (i1 >= 0 && i1 < var1ndigits) {
      carry += var1digits$[var1digits + i1];
    }
    if (i2 >= 0 && i2 < var2ndigits) {
      carry += var2digits$[var2digits + i2];
    }
    if (carry >= NBASE) {
      res_digits$[res_digits + i] = toInt16(carry - NBASE);
      carry = 1;
    } else {
      res_digits$[res_digits + i] = toInt16(carry);
      carry = 0;
    }
  } // else we failed to allow for carry out
  if (result.buf !== null) {
    pfree(typed(result.buf, "i16"));
  }
  result.ndigits = res_ndigits;
  result.buf = res_buf;
  result.digits$ = res_digits$, result.digits = res_digits;
  result.weight = res_weight;
  result.dscale = res_dscale;
  // Remove leading/trailing zeroes
  strip_var(result);
}

/**
 * sub_abs()
 *
 * Subtract the absolute value of var2 from the absolute value of var1
 * and store in result. result might point to one of the operands
 * without danger.
 *
 * ABS(var1) MUST BE GREATER OR EQUAL ABS(var2) !!!
 */
export function sub_abs(var1: NumericVar, var2: NumericVar, result: NumericVar): void {
  let res_buf: Arr<number> = null;
  let res_digits$: Arr<number> = null, res_digits = 0;
  let res_ndigits: number = 0;
  let res_weight: number = 0;
  let res_rscale: number = 0;
  let rscale1: number = 0;
  let rscale2: number = 0;
  let res_dscale: number = 0;
  let i: number = 0;
  let i1: number = 0;
  let i2: number = 0;
  let borrow: number = 0;
  // copy these values into local vars for speed in inner loop
  const var1ndigits: number = var1.ndigits;
  const var2ndigits: number = var2.ndigits;
  let var1digits$: Arr<number> = var1.digits$, var1digits = var1.digits;
  let var2digits$: Arr<number> = var2.digits$, var2digits = var2.digits;
  res_weight = var1.weight;
  res_dscale = var1.dscale > var2.dscale ? var1.dscale : var2.dscale;
  // Note: here we are figuring rscale in base-NBASE digits
  rscale1 = var1.ndigits - var1.weight - 1;
  rscale2 = var2.ndigits - var2.weight - 1;
  res_rscale = rscale1 > rscale2 ? rscale1 : rscale2;
  res_ndigits = res_rscale + res_weight + 1;
  if (res_ndigits <= 0) {
    res_ndigits = 1;
  }
  res_buf = numbers(Int16Array, res_ndigits + 1);
  res_buf[0] = 0; // spare digit for later rounding
  res_digits$ = res_buf, res_digits = 1;
  i1 = res_rscale + var1.weight + 1;
  i2 = res_rscale + var2.weight + 1;
  for (i = res_ndigits - 1; i >= 0; i--) {
    i1--;
    i2--;
    if (i1 >= 0 && i1 < var1ndigits) {
      borrow += var1digits$[var1digits + i1];
    }
    if (i2 >= 0 && i2 < var2ndigits) {
      borrow -= var2digits$[var2digits + i2];
    }
    if (borrow < 0) {
      res_digits$[res_digits + i] = toInt16(borrow + NBASE);
      borrow = -1;
    } else {
      res_digits$[res_digits + i] = toInt16(borrow);
      borrow = 0;
    }
  } // else caller gave us var1 < var2
  if (result.buf !== null) {
    pfree(typed(result.buf, "i16"));
  }
  result.ndigits = res_ndigits;
  result.buf = res_buf;
  result.digits$ = res_digits$, result.digits = res_digits;
  result.weight = res_weight;
  result.dscale = res_dscale;
  // Remove leading/trailing zeroes
  strip_var(result);
}

/**
 * round_var
 *
 * Round the value of a variable to no more than rscale decimal digits
 * after the decimal point.  NOTE: we allow rscale < 0 here, implying
 * rounding before the decimal point.
 */
export function round_var(var_: NumericVar, rscale: number): void {
  let digits$: Arr<number> = var_.digits$, digits = var_.digits;
  let di: number = 0;
  let ndigits: number = 0;
  let carry: number = 0;
  var_.dscale = rscale;
  // decimal digits wanted
  di = (var_.weight + 1) * DEC_DIGITS + rscale;
  // If di = 0, the value loses all digits, but could round up to 1 if its
  // first extra digit is >= 5.  If di < 0 the result must be 0.
  if (di < 0) {
    var_.ndigits = 0;
    var_.weight = 0;
    var_.sign = NUMERIC_POS;
  } else {
    // NBASE digits wanted
    ndigits = Math.trunc((di + DEC_DIGITS - 1) / DEC_DIGITS);
    // 0, or number of decimal digits to keep in last NBASE digit
    di = di % DEC_DIGITS;
    if (ndigits < var_.ndigits || ndigits === var_.ndigits && di > 0) {
      var_.ndigits = ndigits;
      if (di === 0) {
        carry = digits$[digits + ndigits] >= HALF_NBASE ? 1 : 0;
      } else {
        // Must round within last NBASE digit
        let extra: number = 0;
        let pow10: number = 0;
        pow10 = round_powers[di];
        extra = digits$[digits + --ndigits] % pow10;
        digits$[digits + ndigits] = toInt16(digits$[digits + ndigits] - extra);
        carry = 0;
        if (extra >= Math.trunc(pow10 / 2)) {
          pow10 += digits$[digits + ndigits];
          if (pow10 >= NBASE) {
            pow10 -= NBASE;
            carry = 1;
          }
          digits$[digits + ndigits] = toInt16(pow10);
        }
      }
      // Propagate carry if needed
      while (carry) {
        carry += digits$[digits + --ndigits];
        if (carry >= NBASE) {
          digits$[digits + ndigits] = toInt16(carry - NBASE);
          carry = 1;
        } else {
          digits$[digits + ndigits] = toInt16(carry);
          carry = 0;
        }
      }
      if (ndigits < 0) { // better not have added > 1 digit
        var_.digits--;
        var_.ndigits++;
        var_.weight++;
      }
    }
  }
}

/**
 * trunc_var
 *
 * Truncate (towards zero) the value of a variable at rscale decimal digits
 * after the decimal point.  NOTE: we allow rscale < 0 here, implying
 * truncation before the decimal point.
 */
export function trunc_var(var_: NumericVar, rscale: number): void {
  let di: number = 0;
  let ndigits: number = 0;
  var_.dscale = rscale;
  // decimal digits wanted
  di = (var_.weight + 1) * DEC_DIGITS + rscale;
  // If di <= 0, the value loses all digits.
  if (di <= 0) {
    var_.ndigits = 0;
    var_.weight = 0;
    var_.sign = NUMERIC_POS;
  } else {
    // NBASE digits wanted
    ndigits = Math.trunc((di + DEC_DIGITS - 1) / DEC_DIGITS);
    if (ndigits <= var_.ndigits) {
      var_.ndigits = ndigits;
      // 0, or number of decimal digits to keep in last NBASE digit
      di = di % DEC_DIGITS;
      if (di > 0) {
        // Must truncate within last NBASE digit
        let digits$: Arr<number> = var_.digits$, digits = var_.digits;
        let extra: number = 0;
        let pow10: number = 0;
        pow10 = round_powers[di];
        extra = digits$[digits + --ndigits] % pow10;
        digits$[digits + ndigits] = toInt16(digits$[digits + ndigits] - extra);
      }
    }
  }
}

/**
 * strip_var
 *
 * Strip any leading and trailing zeroes from a numeric variable
 */
export function strip_var(var_: NumericVar): void {
  let digits$: Arr<number> = var_.digits$, digits = var_.digits;
  let ndigits: number = var_.ndigits;
  // Strip leading zeroes
  while (ndigits > 0 && digits$[digits] === 0) {
    digits++;
    var_.weight--;
    ndigits--;
  }
  // Strip trailing zeroes
  while (ndigits > 0 && digits$[digits + (ndigits - 1)] === 0) {
    ndigits--;
  }
  // If it's zero, normalize the sign and weight
  if (ndigits === 0) {
    var_.sign = NUMERIC_POS;
    var_.weight = 0;
  }
  var_.digits$ = digits$, var_.digits = digits;
  var_.ndigits = ndigits;
}

// Fast sum accumulator functions

/**
 * Reset the accumulator's value to zero.  The buffers to hold the digits
 * are not free'd.
 */
export function accum_sum_reset(accum: NumericSumAccum): void {
  let i: number = 0;
  accum.dscale = 0;
  for (i = 0; i < accum.ndigits; i++) {
    accum.pos_digits[i] = 0;
    accum.neg_digits[i] = 0;
  }
}

/** Accumulate a new value. */
export function accum_sum_add(accum: NumericSumAccum, val: NumericVar): void {
  let accum_digits: Arr<number> = null;
  let i: number = 0;
  let val_i: number = 0;
  let val_ndigits: number = 0;
  let val_digits$: Arr<number> = null, val_digits = 0;
  // If we have accumulated too many values since the last carry
  // propagation, do it now, to avoid overflowing.  (We could allow more
  // than NBASE - 1, if we reserved two extra digits, rather than one, for
  // carry propagation.  But even with NBASE - 1, this needs to be done so
  // seldom, that the performance difference is negligible.)
  if (accum.num_uncarried === NBASE - 1) {
    accum_sum_carry(accum);
  }
  // Adjust the weight or scale of the old value, so that it can accommodate
  // the new value.
  accum_sum_rescale(accum, val);
  if (val.sign === NUMERIC_POS) {
    accum_digits = accum.pos_digits;
  } else {
    accum_digits = accum.neg_digits;
  }
  // copy these values into local vars for speed in loop
  val_ndigits = val.ndigits;
  val_digits$ = val.digits$, val_digits = val.digits;
  i = accum.weight - val.weight;
  for (val_i = 0; val_i < val_ndigits; val_i++) {
    accum_digits[i] += val_digits$[val_digits + val_i];
    i++;
  }
  accum.num_uncarried++;
}

/** Propagate carries. */
export function accum_sum_carry(accum: NumericSumAccum): void {
  let i: number = 0;
  let ndigits: number = 0;
  let dig: Arr<number> = null;
  let carry: number = 0;
  let newdig: number = 0;
  // If no new values have been added since last carry propagation, nothing
  // to do.
  if (accum.num_uncarried === 0) {
    return;
  }
  // We maintain that the weight of the accumulator is always one larger
  // than needed to hold the current value, before carrying, to make sure
  // there is enough space for the possible extra digit when carry is
  // propagated.  We cannot expand the buffer here, unless we require
  // callers of accum_sum_final() to switch to the right memory context.
  ndigits = accum.ndigits;
  // Propagate carry in the positive sum
  dig = accum.pos_digits;
  carry = 0;
  for (i = ndigits - 1; i >= 0; i--) {
    newdig = dig[i] + carry;
    if (newdig >= NBASE) {
      carry = Math.trunc(newdig / NBASE);
      newdig -= carry * NBASE;
    } else {
      carry = 0;
    }
    dig[i] = newdig;
  }
  // Did we use up the digit reserved for carry propagation?
  if (newdig > 0) {
    accum.have_carry_space = false;
  }
  // And the same for the negative sum
  dig = accum.neg_digits;
  carry = 0;
  for (i = ndigits - 1; i >= 0; i--) {
    newdig = dig[i] + carry;
    if (newdig >= NBASE) {
      carry = Math.trunc(newdig / NBASE);
      newdig -= carry * NBASE;
    } else {
      carry = 0;
    }
    dig[i] = newdig;
  }
  if (newdig > 0) {
    accum.have_carry_space = false;
  }
  accum.num_uncarried = 0;
}

/**
 * Re-scale accumulator to accommodate new value.
 *
 * If the new value has more digits than the current digit buffers in the
 * accumulator, enlarge the buffers.
 */
export function accum_sum_rescale(accum: NumericSumAccum, val: NumericVar): void {
  const old_weight: number = accum.weight;
  const old_ndigits: number = accum.ndigits;
  let accum_ndigits: number = 0;
  let accum_weight: number = 0;
  let accum_rscale: number = 0;
  let val_rscale: number = 0;
  accum_weight = old_weight;
  accum_ndigits = old_ndigits;
  // Does the new value have a larger weight? If so, enlarge the buffers,
  // and shift the existing value to the new weight, by adding leading
  // zeros.
  //
  // We enforce that the accumulator always has a weight one larger than
  // needed for the inputs, so that we have space for an extra digit at the
  // final carry-propagation phase, if necessary.
  if (val.weight >= accum_weight) {
    accum_weight = val.weight + 1;
    accum_ndigits = accum_ndigits + (accum_weight - old_weight);
  // Even though the new value is small, we might've used up the space
  // reserved for the carry digit in the last call to accum_sum_carry().  If
  // so, enlarge to make room for another one.
  } else if (!accum.have_carry_space) {
    accum_weight++;
    accum_ndigits++;
  }
  // Is the new value wider on the right side?
  accum_rscale = accum_ndigits - accum_weight - 1;
  val_rscale = val.ndigits - val.weight - 1;
  if (val_rscale > accum_rscale) {
    accum_ndigits = accum_ndigits + (val_rscale - accum_rscale);
  }
  if (accum_ndigits !== old_ndigits || accum_weight !== old_weight) {
    let new_pos_digits: Arr<number> = null;
    let new_neg_digits: Arr<number> = null;
    let weightdiff: number = 0;
    weightdiff = accum_weight - old_weight;
    new_pos_digits = numbers(Int32Array, accum_ndigits);
    new_neg_digits = numbers(Int32Array, accum_ndigits);
    if (accum.pos_digits) {
      copyNumbers(new_pos_digits, weightdiff, accum.pos_digits, 0, "i32", old_ndigits * 4);
      pfree(typed(accum.pos_digits, "i32"));
      copyNumbers(new_neg_digits, weightdiff, accum.neg_digits, 0, "i32", old_ndigits * 4);
      pfree(typed(accum.neg_digits, "i32"));
    }
    accum.pos_digits = new_pos_digits;
    accum.neg_digits = new_neg_digits;
    accum.weight = accum_weight;
    accum.ndigits = accum_ndigits;
    accum.have_carry_space = true;
  }
  if (val.dscale > accum.dscale) {
    accum.dscale = val.dscale;
  }
}

/**
 * Return the current value of the accumulator.  This perform final carry
 * propagation, and adds together the positive and negative sums.
 *
 * Unlike all the other routines, the caller is not required to switch to
 * the memory context that holds the accumulator.
 */
export function accum_sum_final(accum: NumericSumAccum, result: NumericVar): void {
  let i: number = 0;
  if (accum.ndigits === 0) {
    set_var_from_var(const_zero, result);
    return;
  }
  // Perform final carry
  accum_sum_carry(accum);
  const pos_var = new NumericVar();
  // Create NumericVars representing the positive and negative sums
  const neg_var = new NumericVar();
  pos_var.ndigits = neg_var.ndigits = accum.ndigits;
  pos_var.weight = neg_var.weight = accum.weight;
  pos_var.dscale = neg_var.dscale = accum.dscale;
  pos_var.sign = NUMERIC_POS;
  neg_var.sign = NUMERIC_NEG;
  pos_var.buf = (pos_var.digits$ = numbers(Int16Array, accum.ndigits), pos_var.digits = 0, pos_var.digits$);
  neg_var.buf = (neg_var.digits$ = numbers(Int16Array, accum.ndigits), neg_var.digits = 0, neg_var.digits$);
  for (i = 0; i < accum.ndigits; i++) {
    pos_var.digits$[pos_var.digits + i] = toInt16(accum.pos_digits[i]);
    neg_var.digits$[neg_var.digits + i] = toInt16(accum.neg_digits[i]);
  }
  // And add them together
  add_var(pos_var, neg_var, result);
  // Remove leading/trailing zeroes
  strip_var(result);
}

/**
 * Copy an accumulator's state.
 *
 * 'dst' is assumed to be uninitialized beforehand.  No attempt is made at
 * freeing old values.
 */
export function accum_sum_copy(dst: NumericSumAccum, src: NumericSumAccum): void {
  dst.pos_digits = numbers(Int32Array, src.ndigits);
  dst.neg_digits = numbers(Int32Array, src.ndigits);
  copyNumbers(dst.pos_digits, 0, src.pos_digits, 0, "i32", src.ndigits * 4);
  copyNumbers(dst.neg_digits, 0, src.neg_digits, 0, "i32", src.ndigits * 4);
  dst.num_uncarried = src.num_uncarried;
  dst.ndigits = src.ndigits;
  dst.weight = src.weight;
  dst.dscale = src.dscale;
}

/** Add the current value of 'accum2' into 'accum'. */
export function accum_sum_combine(accum: NumericSumAccum, accum2: NumericSumAccum): void {
  const tmp_var = new NumericVar();
  accum_sum_final(accum2, tmp_var);
  accum_sum_add(accum, tmp_var);
  free_var(tmp_var);
}
