// windowfuncs.c
//   Standard window functions defined in SQL spec.
//
// Portions Copyright (c) 2000-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/windowfuncs.c
import { WinCheckAndInitializeNullTreatment, WinGetCurrentPosition, WinGetFuncArgCurrent, WinGetFuncArgInFrame, WinGetFuncArgInPartition, WinGetPartitionLocalMemory, WinGetPartitionRowCount, WinRowsArePeers, WinSetMarkPosition } from '../../executor/nodeWindowAgg.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { get_fn_expr_arg_stable } from '../fmgr/fmgr.ts';
import { T_SupportRequestOptimizeWindowClause, T_SupportRequestWFuncMonotonic } from '../../../include/nodes/nodes.ts';
import { FRAMEOPTION_END_CURRENT_ROW, FRAMEOPTION_NONDEFAULT, FRAMEOPTION_ROWS, FRAMEOPTION_START_UNBOUNDED_PRECEDING } from '../../../include/nodes/parsenodes.ts';
import { MONOTONICFUNC_INCREASING } from '../../../include/nodes/plannodes.ts';
import { WINDOW_SEEK_CURRENT, WINDOW_SEEK_HEAD, WINDOW_SEEK_TAIL } from '../../../include/windowapi.ts';
import { Datum, Layout, Struct, asObj, elemAt } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Float8GetDatum, Int32GetDatum, Int64GetDatum } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import type { WindowObjectData } from '../../executor/nodeWindowAgg.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { SupportRequestOptimizeWindowClause, SupportRequestWFuncMonotonic } from '../../../include/nodes/supportnodes.ts';

/** ranking process information */
export class rank_context extends Struct {
  /** current rank */
  rank: bigint = 0n;
  $copy(s: any): void { this.rank = s.rank; }
  $clear(): void { this.rank = 0n; }
  static at(p: rank_context, i: number): rank_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["rank", 0, "i64", 0]];
}

/** ntile process information */
export class ntile_context extends Struct {
  /** current result */
  ntile: number = 0;
  /** row number of current bucket */
  rows_per_bucket: bigint = 0n;
  /** how many rows should be in the bucket */
  boundary: bigint = 0n;
  /** (total rows) % (bucket num) */
  remainder: bigint = 0n;
  $copy(s: any): void { this.ntile = s.ntile; this.rows_per_bucket = s.rows_per_bucket; this.boundary = s.boundary; this.remainder = s.remainder; }
  $clear(): void { this.ntile = 0; this.rows_per_bucket = 0n; this.boundary = 0n; this.remainder = 0n; }
  static at(p: ntile_context, i: number): ntile_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["ntile", 0, "i32", 0], ["rows_per_bucket", 8, "i64", 0], ["boundary", 16, "i64", 0], ["remainder", 24, "i64", 0]];
}

/** For error reports. */
const $c = 'windowfuncs.c';

// ranking process information

// current rank

// ntile process information

// current result

// row number of current bucket

// how many rows should be in the bucket

// (total rows) % (bucket num)

/** utility routine for *_rank functions. */
export function rank_up(winobj: WindowObjectData): boolean {
  let up: boolean = false; // should rank increase?
  const curpos: bigint = WinGetCurrentPosition(winobj);
  let context: rank_context = null;
  context = asObj(rank_context, WinGetPartitionLocalMemory(winobj, rank_context.$size));
  if (context.rank === 0n) {
    // first call: rank of first row is always 1
    context.rank = 1n;
  } else {
    // do current and prior tuples match by ORDER BY clause?
    if (!WinRowsArePeers(winobj, BigInt.asIntN(64, curpos - 1n), curpos)) {
      up = true;
    }
  }
  // We can advance the mark, but only *after* access to prior row
  WinSetMarkPosition(winobj, curpos);
  return up;
}

/**
 * row_number
 * just increment up from 1 until current partition finishes.
 */
export function window_row_number(fcinfo: FunctionCallInfoBaseData): Datum {
  const winobj: WindowObjectData = fcinfo.context as any as WindowObjectData;
  const curpos: bigint = WinGetCurrentPosition(winobj);
  WinCheckAndInitializeNullTreatment(winobj, false, fcinfo);
  WinSetMarkPosition(winobj, curpos);
  return Int64GetDatum(BigInt.asIntN(64, curpos + 1n));
}

/**
 * window_row_number_support
 *   prosupport function for window_row_number()
 */
export function window_row_number_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  if (rawreq.type === T_SupportRequestWFuncMonotonic) {
    const req: SupportRequestWFuncMonotonic = rawreq as any as SupportRequestWFuncMonotonic;
    // row_number() is monotonically increasing
    req.monotonic = MONOTONICFUNC_INCREASING;
    return req ?? 0;
  }
  if (rawreq.type === T_SupportRequestOptimizeWindowClause) {
    const req: SupportRequestOptimizeWindowClause = rawreq as any as SupportRequestOptimizeWindowClause;
    // The frame options can always become "ROWS BETWEEN UNBOUNDED
    // PRECEDING AND CURRENT ROW".  row_number() always just increments by
    // 1 with each row in the partition.  Using ROWS instead of RANGE
    // saves effort checking peer rows during execution.
    req.frameOptions = FRAMEOPTION_NONDEFAULT | FRAMEOPTION_ROWS | FRAMEOPTION_START_UNBOUNDED_PRECEDING | FRAMEOPTION_END_CURRENT_ROW;
    return req ?? 0;
  }
  return 0;
}

/**
 * rank
 * Rank changes when key columns change.
 * The new rank number is the current row number.
 */
export function window_rank(fcinfo: FunctionCallInfoBaseData): Datum {
  const winobj: WindowObjectData = fcinfo.context as any as WindowObjectData;
  let context: rank_context = null;
  let up: boolean = false;
  WinCheckAndInitializeNullTreatment(winobj, false, fcinfo);
  up = rank_up(winobj);
  context = asObj(rank_context, WinGetPartitionLocalMemory(winobj, rank_context.$size));
  if (up) {
    context.rank = BigInt.asIntN(64, WinGetCurrentPosition(winobj) + 1n);
  }
  return Int64GetDatum(context.rank);
}

/**
 * window_rank_support
 *   prosupport function for window_rank()
 */
export function window_rank_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  if (rawreq.type === T_SupportRequestWFuncMonotonic) {
    const req: SupportRequestWFuncMonotonic = rawreq as any as SupportRequestWFuncMonotonic;
    // rank() is monotonically increasing
    req.monotonic = MONOTONICFUNC_INCREASING;
    return req ?? 0;
  }
  if (rawreq.type === T_SupportRequestOptimizeWindowClause) {
    const req: SupportRequestOptimizeWindowClause = rawreq as any as SupportRequestOptimizeWindowClause;
    // rank() is coded in such a way that it returns "(COUNT (*) OVER
    // (<opt> RANGE UNBOUNDED PRECEDING) - COUNT (*) OVER (<opt> RANGE
    // CURRENT ROW) + 1)" regardless of the frame options.  We'll set the
    // frame options to "ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW"
    // so they agree with what window_row_number_support() optimized the
    // frame options to be.  Using ROWS instead of RANGE saves from doing
    // peer row checks during execution.
    req.frameOptions = FRAMEOPTION_NONDEFAULT | FRAMEOPTION_ROWS | FRAMEOPTION_START_UNBOUNDED_PRECEDING | FRAMEOPTION_END_CURRENT_ROW;
    return req ?? 0;
  }
  return 0;
}

/**
 * dense_rank
 * Rank increases by 1 when key columns change.
 */
export function window_dense_rank(fcinfo: FunctionCallInfoBaseData): Datum {
  const winobj: WindowObjectData = fcinfo.context as any as WindowObjectData;
  let context: rank_context = null;
  let up: boolean = false;
  WinCheckAndInitializeNullTreatment(winobj, false, fcinfo);
  up = rank_up(winobj);
  context = asObj(rank_context, WinGetPartitionLocalMemory(winobj, rank_context.$size));
  if (up) {
    context.rank++;
  }
  return Int64GetDatum(context.rank);
}

/**
 * window_dense_rank_support
 *   prosupport function for window_dense_rank()
 */
export function window_dense_rank_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  if (rawreq.type === T_SupportRequestWFuncMonotonic) {
    const req: SupportRequestWFuncMonotonic = rawreq as any as SupportRequestWFuncMonotonic;
    // dense_rank() is monotonically increasing
    req.monotonic = MONOTONICFUNC_INCREASING;
    return req ?? 0;
  }
  if (rawreq.type === T_SupportRequestOptimizeWindowClause) {
    const req: SupportRequestOptimizeWindowClause = rawreq as any as SupportRequestOptimizeWindowClause;
    // dense_rank() is unaffected by the frame options.  Here we set the
    // frame options to match what's done in row_number's support
    // function.  Using ROWS instead of RANGE (the default) saves the
    // executor from having to check for peer rows.
    req.frameOptions = FRAMEOPTION_NONDEFAULT | FRAMEOPTION_ROWS | FRAMEOPTION_START_UNBOUNDED_PRECEDING | FRAMEOPTION_END_CURRENT_ROW;
    return req ?? 0;
  }
  return 0;
}

/**
 * percent_rank
 * return fraction between 0 and 1 inclusive,
 * which is described as (RK - 1) / (NR - 1), where RK is the current row's
 * rank and NR is the total number of rows, per spec.
 */
export function window_percent_rank(fcinfo: FunctionCallInfoBaseData): Datum {
  const winobj: WindowObjectData = fcinfo.context as any as WindowObjectData;
  let context: rank_context = null;
  let up: boolean = false;
  const totalrows: bigint = WinGetPartitionRowCount(winobj);
  WinCheckAndInitializeNullTreatment(winobj, false, fcinfo);
  up = rank_up(winobj);
  context = asObj(rank_context, WinGetPartitionLocalMemory(winobj, rank_context.$size));
  if (up) {
    context.rank = BigInt.asIntN(64, WinGetCurrentPosition(winobj) + 1n);
  }
  // return zero if there's only one row, per spec
  if (totalrows <= 1n) {
    return Float8GetDatum(0);
  }
  return Float8GetDatum(Number(BigInt.asIntN(64, context.rank - 1n)) / Number(BigInt.asIntN(64, totalrows - 1n)));
}

/**
 * window_percent_rank_support
 *   prosupport function for window_percent_rank()
 */
export function window_percent_rank_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  if (rawreq.type === T_SupportRequestWFuncMonotonic) {
    const req: SupportRequestWFuncMonotonic = rawreq as any as SupportRequestWFuncMonotonic;
    // percent_rank() is monotonically increasing
    req.monotonic = MONOTONICFUNC_INCREASING;
    return req ?? 0;
  }
  if (rawreq.type === T_SupportRequestOptimizeWindowClause) {
    const req: SupportRequestOptimizeWindowClause = rawreq as any as SupportRequestOptimizeWindowClause;
    // percent_rank() is unaffected by the frame options.  Here we set the
    // frame options to match what's done in row_number's support
    // function.  Using ROWS instead of RANGE (the default) saves the
    // executor from having to check for peer rows.
    req.frameOptions = FRAMEOPTION_NONDEFAULT | FRAMEOPTION_ROWS | FRAMEOPTION_START_UNBOUNDED_PRECEDING | FRAMEOPTION_END_CURRENT_ROW;
    return req ?? 0;
  }
  return 0;
}

/**
 * cume_dist
 * return fraction between 0 and 1 inclusive,
 * which is described as NP / NR, where NP is the number of rows preceding or
 * peers to the current row, and NR is the total number of rows, per spec.
 */
export function window_cume_dist(fcinfo: FunctionCallInfoBaseData): Datum {
  const winobj: WindowObjectData = fcinfo.context as any as WindowObjectData;
  let context: rank_context = null;
  let up: boolean = false;
  const totalrows: bigint = WinGetPartitionRowCount(winobj);
  WinCheckAndInitializeNullTreatment(winobj, false, fcinfo);
  up = rank_up(winobj);
  context = asObj(rank_context, WinGetPartitionLocalMemory(winobj, rank_context.$size));
  if (up || context.rank === 1n) {
    // The current row is not peer to prior row or is just the first, so
    // count up the number of rows that are peer to the current.
    let row: bigint = 0n;
    context.rank = BigInt.asIntN(64, WinGetCurrentPosition(winobj) + 1n);
    // start from current + 1
    for (row = context.rank; row < totalrows; row++) {
      if (!WinRowsArePeers(winobj, BigInt.asIntN(64, row - 1n), row)) {
        break;
      }
      context.rank++;
    }
  }
  return Float8GetDatum(Number(context.rank) / Number(totalrows));
}

/**
 * window_cume_dist_support
 *   prosupport function for window_cume_dist()
 */
export function window_cume_dist_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  if (rawreq.type === T_SupportRequestWFuncMonotonic) {
    const req: SupportRequestWFuncMonotonic = rawreq as any as SupportRequestWFuncMonotonic;
    // cume_dist() is monotonically increasing
    req.monotonic = MONOTONICFUNC_INCREASING;
    return req ?? 0;
  }
  if (rawreq.type === T_SupportRequestOptimizeWindowClause) {
    const req: SupportRequestOptimizeWindowClause = rawreq as any as SupportRequestOptimizeWindowClause;
    // cume_dist() is unaffected by the frame options.  Here we set the
    // frame options to match what's done in row_number's support
    // function.  Using ROWS instead of RANGE (the default) saves the
    // executor from having to check for peer rows.
    req.frameOptions = FRAMEOPTION_NONDEFAULT | FRAMEOPTION_ROWS | FRAMEOPTION_START_UNBOUNDED_PRECEDING | FRAMEOPTION_END_CURRENT_ROW;
    return req ?? 0;
  }
  return 0;
}

/**
 * ntile
 * compute an exact numeric value with scale 0 (zero),
 * ranging from 1 (one) to n, per spec.
 */
export function window_ntile(fcinfo: FunctionCallInfoBaseData): Datum {
  const winobj: WindowObjectData = fcinfo.context as any as WindowObjectData;
  let context: ntile_context = null;
  WinCheckAndInitializeNullTreatment(winobj, false, fcinfo);
  context = asObj(ntile_context, WinGetPartitionLocalMemory(winobj, ntile_context.$size));
  if (context.ntile === 0) {
    // first call
    let total: bigint = 0n;
    let nbuckets: number = 0;
    const isnull = [false];
    total = WinGetPartitionRowCount(winobj);
    nbuckets = DatumGetInt32(WinGetFuncArgCurrent(winobj, 0, isnull));
    // per spec: If NT is the null value, then the result is the null
    // value.
    if (isnull[0]) {
      fcinfo.isnull = true;
      return 0;
    }
    // per spec: If NT is less than or equal to 0 (zero), then an
    // exception condition is raised.
    if (nbuckets <= 0) {
      throw ereport(21, $c, 447, 'window_ntile')(errcode(67371138), errmsg("argument of ntile must be greater than zero"));
    }
    context.ntile = 1;
    context.rows_per_bucket = 0n;
    context.boundary = total / BigInt(nbuckets);
    if (context.boundary <= 0n) {
      context.boundary = 1n;
    } else {
      // If the total number is not divisible, add 1 row to leading
      // buckets.
      context.remainder = total % BigInt(nbuckets);
      if (context.remainder !== 0n) {
        context.boundary++;
      }
    }
  }
  context.rows_per_bucket++;
  if (context.boundary < context.rows_per_bucket) {
    // ntile up
    if (context.remainder !== 0n && BigInt(context.ntile) === context.remainder) {
      context.remainder = 0n;
      context.boundary = BigInt.asIntN(64, context.boundary - 1n);
    }
    context.ntile += 1;
    context.rows_per_bucket = 1n;
  }
  return Int32GetDatum(context.ntile);
}

/**
 * window_ntile_support
 *   prosupport function for window_ntile()
 */
export function window_ntile_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  if (rawreq.type === T_SupportRequestWFuncMonotonic) {
    const req: SupportRequestWFuncMonotonic = rawreq as any as SupportRequestWFuncMonotonic;
    // ntile() is monotonically increasing as the number of buckets cannot
    // change after the first call
    req.monotonic = MONOTONICFUNC_INCREASING;
    return req ?? 0;
  }
  if (rawreq.type === T_SupportRequestOptimizeWindowClause) {
    const req: SupportRequestOptimizeWindowClause = rawreq as any as SupportRequestOptimizeWindowClause;
    // ntile() is unaffected by the frame options.  Here we set the frame
    // options to match what's done in row_number's support function.
    // Using ROWS instead of RANGE (the default) saves the executor from
    // having to check for peer rows.
    req.frameOptions = FRAMEOPTION_NONDEFAULT | FRAMEOPTION_ROWS | FRAMEOPTION_START_UNBOUNDED_PRECEDING | FRAMEOPTION_END_CURRENT_ROW;
    return req ?? 0;
  }
  return 0;
}

/**
 * leadlag_common
 * common operation of lead() and lag()
 * For lead() forward is true, whereas for lag() it is false.
 * withoffset indicates we have an offset second argument.
 * withdefault indicates we have a default third argument.
 */
export function leadlag_common(fcinfo: FunctionCallInfoBaseData, forward: boolean, withoffset: boolean, withdefault: boolean): Datum {
  const winobj: WindowObjectData = fcinfo.context as any as WindowObjectData;
  let offset: number = 0;
  let const_offset: boolean = false;
  let result: Datum = 0;
  const isnull = [false];
  const isout = [false];
  WinCheckAndInitializeNullTreatment(winobj, true, fcinfo);
  if (withoffset) {
    offset = DatumGetInt32(WinGetFuncArgCurrent(winobj, 1, isnull));
    if (isnull[0]) {
      fcinfo.isnull = true;
      return 0;
    }
    const_offset = get_fn_expr_arg_stable(fcinfo.flinfo, 1);
  } else {
    offset = 1;
    const_offset = true;
  }
  result = WinGetFuncArgInPartition(winobj, 0, forward ? offset : -offset, WINDOW_SEEK_CURRENT, const_offset, isnull, isout);
  if (isout[0]) {
    // target row is out of the partition; supply default value if
    // provided.  otherwise it'll stay NULL
    if (withdefault) {
      result = WinGetFuncArgCurrent(winobj, 2, isnull);
    }
  }
  if (isnull[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return result;
}

/**
 * lag
 * returns the value of VE evaluated on a row that is 1
 * row before the current row within a partition,
 * per spec.
 */
export function window_lag(fcinfo: FunctionCallInfoBaseData): Datum {
  return leadlag_common(fcinfo, false, false, false);
}

/**
 * lag_with_offset
 * returns the value of VE evaluated on a row that is OFFSET
 * rows before the current row within a partition,
 * per spec.
 */
export function window_lag_with_offset(fcinfo: FunctionCallInfoBaseData): Datum {
  return leadlag_common(fcinfo, false, true, false);
}

/**
 * lag_with_offset_and_default
 * same as lag_with_offset but accepts default value
 * as its third argument.
 */
export function window_lag_with_offset_and_default(fcinfo: FunctionCallInfoBaseData): Datum {
  return leadlag_common(fcinfo, false, true, true);
}

/**
 * lead
 * returns the value of VE evaluated on a row that is 1
 * row after the current row within a partition,
 * per spec.
 */
export function window_lead(fcinfo: FunctionCallInfoBaseData): Datum {
  return leadlag_common(fcinfo, true, false, false);
}

/**
 * lead_with_offset
 * returns the value of VE evaluated on a row that is OFFSET
 * number of rows after the current row within a partition,
 * per spec.
 */
export function window_lead_with_offset(fcinfo: FunctionCallInfoBaseData): Datum {
  return leadlag_common(fcinfo, true, true, false);
}

/**
 * lead_with_offset_and_default
 * same as lead_with_offset but accepts default value
 * as its third argument.
 */
export function window_lead_with_offset_and_default(fcinfo: FunctionCallInfoBaseData): Datum {
  return leadlag_common(fcinfo, true, true, true);
}

/**
 * first_value
 * return the value of VE evaluated on the first row of the
 * window frame, per spec.
 */
export function window_first_value(fcinfo: FunctionCallInfoBaseData): Datum {
  const winobj: WindowObjectData = fcinfo.context as any as WindowObjectData;
  let result: Datum = 0;
  const isnull = [false];
  WinCheckAndInitializeNullTreatment(winobj, true, fcinfo);
  result = WinGetFuncArgInFrame(winobj, 0, 0, WINDOW_SEEK_HEAD, true, isnull, null);
  if (isnull[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return result;
}

/**
 * last_value
 * return the value of VE evaluated on the last row of the
 * window frame, per spec.
 */
export function window_last_value(fcinfo: FunctionCallInfoBaseData): Datum {
  const winobj: WindowObjectData = fcinfo.context as any as WindowObjectData;
  let result: Datum = 0;
  const isnull = [false];
  WinCheckAndInitializeNullTreatment(winobj, true, fcinfo);
  result = WinGetFuncArgInFrame(winobj, 0, 0, WINDOW_SEEK_TAIL, true, isnull, null);
  if (isnull[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return result;
}

/**
 * nth_value
 * return the value of VE evaluated on the n-th row from the first
 * row of the window frame, per spec.
 */
export function window_nth_value(fcinfo: FunctionCallInfoBaseData): Datum {
  const winobj: WindowObjectData = fcinfo.context as any as WindowObjectData;
  let const_offset: boolean = false;
  let result: Datum = 0;
  const isnull = [false];
  let nth: number = 0;
  WinCheckAndInitializeNullTreatment(winobj, true, fcinfo);
  nth = DatumGetInt32(WinGetFuncArgCurrent(winobj, 1, isnull));
  if (isnull[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  const_offset = get_fn_expr_arg_stable(fcinfo.flinfo, 1);
  if (nth <= 0) {
    throw ereport(21, $c, 715, 'window_nth_value')(errcode(100925570), errmsg("argument of nth_value must be greater than zero"));
  }
  result = WinGetFuncArgInFrame(winobj, 0, nth - 1, WINDOW_SEEK_HEAD, const_offset, isnull, null);
  if (isnull[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return result;
}
