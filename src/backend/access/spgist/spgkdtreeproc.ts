// spgkdtreeproc.c
//   implementation of k-d tree over points for SP-GiST
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/spgist/spgkdtreeproc.c
import { box_copy, spg_key_orderbys_distances } from './spgproc.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { spgMatchNode } from '../../../include/access/spgist.ts';
import { RTAboveStrategyNumber, RTBelowStrategyNumber, RTContainedByStrategyNumber, RTLeftStrategyNumber, RTOldAboveStrategyNumber, RTOldBelowStrategyNumber, RTRightStrategyNumber, RTSameStrategyNumber } from '../../../include/access/stratnum.ts';
import { FLOAT8OID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { get_float8_infinity } from '../../../include/utils/float.inline.ts';
import { BOX } from '../../../include/utils/geo_decls.ts';
import { BoxPGetDatum, DatumGetBoxP, DatumGetPointP, FPgt, FPlt, PointPGetDatum } from '../../../include/utils/geo_decls.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Datum, Layout, Struct, allocObjs, elemAt, newArray, numbers, setPlain } from '../../../runtime/c.ts';
import { DatumGetFloat8, DatumGetPointer, Float8GetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { spgChooseIn, spgChooseOut, spgConfigOut, spgInnerConsistentIn, spgInnerConsistentOut, spgPickSplitIn, spgPickSplitOut } from '../../../include/access/spgist.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Point } from '../../../include/utils/geo_decls.ts';

export class SortedPoint extends Struct {
  p: Point = null;
  i: number = 0;
  $copy(s: any): void { this.p = s.p; this.i = s.i; }
  $clear(): void { this.p = null; this.i = 0; }
  static at(p: SortedPoint, i: number): SortedPoint { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["p", 0, "ptr", 0], ["i", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'spgkdtreeproc.c';

export function spg_kd_config(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfg: spgConfigOut = DatumGetPointer(fcinfo.args[1].value);
  cfg.prefixType = FLOAT8OID;
  cfg.labelType = VOIDOID; // we don't need node labels
  cfg.canReturnData = true;
  cfg.longValuesOK = false;
  return 0;
}

export function getSide(coord: number, isX: boolean, tst: Point): number {
  const tstcoord: number = isX ? tst.x : tst.y;
  if (coord === tstcoord) {
    return 0;
  } else if (coord > tstcoord) {
    return 1;
  } else {
    return -1;
  }
}

export function spg_kd_choose(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgChooseIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgChooseOut = DatumGetPointer(fcinfo.args[1].value);
  const inPoint: Point = DatumGetPointP(in_.datum);
  let coord: number = 0;
  if (in_.allTheSame) {
    throw elog(21, $c, 64, 'spg_kd_choose')("allTheSame should not occur for k-d trees");
  }
  coord = DatumGetFloat8(in_.prefixDatum);
  out.resultType = spgMatchNode;
  out.result.matchNode.nodeN = getSide(coord, in_.level % 2 !== 0, inPoint) > 0 ? 0 : 1;
  out.result.matchNode.levelAdd = 1;
  out.result.matchNode.restDatum = PointPGetDatum(inPoint);
  return 0;
}

export function x_cmp(a: any, b: any): number {
  const pa: SortedPoint = a;
  const pb: SortedPoint = b;
  if (pa.p.x === pb.p.x) {
    return 0;
  }
  return pa.p.x > pb.p.x ? 1 : -1;
}

export function y_cmp(a: any, b: any): number {
  const pa: SortedPoint = a;
  const pb: SortedPoint = b;
  if (pa.p.y === pb.p.y) {
    return 0;
  }
  return pa.p.y > pb.p.y ? 1 : -1;
}

export function spg_kd_picksplit(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgPickSplitIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgPickSplitOut = DatumGetPointer(fcinfo.args[1].value);
  let i: number = 0;
  let middle: number = 0;
  let sorted: SortedPoint = null;
  let coord: number = 0;
  sorted = allocObjs(SortedPoint, in_.nTuples);
  for (i = 0; i < in_.nTuples; i++) {
    SortedPoint.at(sorted, i).p = DatumGetPointP(in_.datums[i]);
    SortedPoint.at(sorted, i).i = i;
  }
  pg_qsort(sorted, in_.nTuples, SortedPoint.$size, in_.level % 2 ? x_cmp : y_cmp);
  middle = in_.nTuples >> 1;
  coord = in_.level % 2 ? SortedPoint.at(sorted, middle).p.x : SortedPoint.at(sorted, middle).p.y;
  out.hasPrefix = true;
  out.prefixDatum = Float8GetDatum(coord);
  out.nNodes = 2;
  out.nodeLabels = null; // we don't need node labels
  out.mapTuplesToNodes = numbers(Int32Array, in_.nTuples);
  out.leafTupleDatums = newArray<Datum>(in_.nTuples, 0);
  // Note: points that have coordinates exactly equal to coord may get
  // classified into either node, depending on where they happen to fall in
  // the sorted list.  This is okay as long as the inner_consistent function
  // descends into both sides for such cases.  This is better than the
  // alternative of trying to have an exact boundary, because it keeps the
  // tree balanced even when we have many instances of the same point value.
  // So we should never trigger the allTheSame logic.
  for (i = 0; i < in_.nTuples; i++) {
    const p: Point = SortedPoint.at(sorted, i).p;
    const n: number = SortedPoint.at(sorted, i).i;
    out.mapTuplesToNodes[n] = i < middle ? 0 : 1;
    out.leafTupleDatums[n] = PointPGetDatum(p);
  }
  return 0;
}

export function spg_kd_inner_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgInnerConsistentIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgInnerConsistentOut = DatumGetPointer(fcinfo.args[1].value);
  let coord: number = 0;
  let which: number = 0;
  let i: number = 0;
  coord = DatumGetFloat8(in_.prefixDatum);
  if (in_.allTheSame) {
    throw elog(21, $c, 175, 'spg_kd_inner_consistent')("allTheSame should not occur for k-d trees");
  }
  // "which" is a bitmask of children that satisfy all constraints
  which = 6;
  for (i = 0; i < in_.nkeys; i++) {
    const query: Point = DatumGetPointP(ScanKeyData.at(in_.scankeys, i).sk_argument);
    let boxQuery: BOX = null;
    switch (ScanKeyData.at(in_.scankeys, i).sk_strategy) {
      case RTLeftStrategyNumber:
        if (in_.level % 2 !== 0 && FPlt(query.x, coord)) {
          which &= 2;
        }
        break;
      case RTRightStrategyNumber:
        if (in_.level % 2 !== 0 && FPgt(query.x, coord)) {
          which &= 4;
        }
        break;
      case RTSameStrategyNumber:
        if (in_.level % 2 !== 0) {
          if (FPlt(query.x, coord)) {
            which &= 2;
          } else if (FPgt(query.x, coord)) {
            which &= 4;
          }
        } else {
          if (FPlt(query.y, coord)) {
            which &= 2;
          } else if (FPgt(query.y, coord)) {
            which &= 4;
          }
        }
        break;
      case RTBelowStrategyNumber:
      case RTOldBelowStrategyNumber:
        if (in_.level % 2 === 0 && FPlt(query.y, coord)) {
          which &= 2;
        }
        break;
      case RTAboveStrategyNumber:
      case RTOldAboveStrategyNumber:
        if (in_.level % 2 === 0 && FPgt(query.y, coord)) {
          which &= 4;
        }
        break;
      case RTContainedByStrategyNumber:
        // For this operator, the query is a box not a point.  We
        // cheat to the extent of assuming that DatumGetPointP won't
        // do anything that would be bad for a pointer-to-box.
        boxQuery = DatumGetBoxP(ScanKeyData.at(in_.scankeys, i).sk_argument);
        if (in_.level % 2 !== 0) {
          if (FPlt(boxQuery.$m.getF64(boxQuery.$o /* high.x */), coord)) {
            which &= 2;
          } else if (FPgt(boxQuery.$m.getF64(boxQuery.$o + 16 /* low.x */), coord)) {
            which &= 4;
          }
        } else {
          if (FPlt(boxQuery.$m.getF64(boxQuery.$o + 8 /* high.y */), coord)) {
            which &= 2;
          } else if (FPgt(boxQuery.$m.getF64(boxQuery.$o + 24 /* low.y */), coord)) {
            which &= 4;
          }
        }
        break;
      default:
        throw elog(21, $c, 248, 'spg_kd_inner_consistent')("unrecognized strategy number: %d", ScanKeyData.at(in_.scankeys, i).sk_strategy);
        break;
    }
    if (which === 0) {
      break;
    }
    // no need to consider remaining conditions
  }
  // We must descend into the children identified by which
  out.nNodes = 0;
  // Fast-path for no matching children
  if (which === 0) {
    return 0;
  }
  out.nodeNumbers = numbers(Int32Array, 2);
  const bboxes = BOX.array(2);
  // When ordering scan keys are specified, we've to calculate distance for
  // them.  In order to do that, we need calculate bounding boxes for both
  // children nodes.  Calculation of those bounding boxes on non-zero level
  // require knowledge of bounding box of upper node.  So, we save bounding
  // boxes to traversalValues.
  if (in_.norderbys > 0) {
    let area: BOX = null;
    out.distances = newArray(in_.nNodes, null);
    out.traversalValues = newArray(in_.nNodes, null);
    if (in_.level === 0) {
      const inf: number = get_float8_infinity();
      const infArea = BOX.alloc();
      infArea.$m.setF64(infArea.$o /* high.x */, inf);
      infArea.$m.setF64(infArea.$o + 8 /* high.y */, inf);
      infArea.$m.setF64(infArea.$o + 16 /* low.x */, -inf);
      infArea.$m.setF64(infArea.$o + 24 /* low.y */, -inf);
      area = infArea;
    } else {
      area = BOX.of(in_.traversalValue);
    }
    setPlain(bboxes.low, area.low, 16);
    setPlain(BOX.at(bboxes, 1), area, 16);
    if (in_.level % 2) {
      // split box by x
      bboxes.$m.setF64(bboxes.$o /* high.x */, BOX.at(bboxes, 1).low.x = coord);
      bboxes.$m.setF64(bboxes.$o + 8 /* high.y */, area.$m.getF64(area.$o + 8 /* high.y */));
      BOX.at(bboxes, 1).low.y = area.$m.getF64(area.$o + 24 /* low.y */);
    } else {
      // split box by y
      bboxes.$m.setF64(bboxes.$o + 8 /* high.y */, BOX.at(bboxes, 1).low.y = coord);
      bboxes.$m.setF64(bboxes.$o /* high.x */, area.$m.getF64(area.$o /* high.x */));
      BOX.at(bboxes, 1).low.x = area.$m.getF64(area.$o + 16 /* low.x */);
    }
  }
  for (i = 1; i <= 2; i++) {
    if (which & 1 << i) {
      out.nodeNumbers[out.nNodes] = i - 1;
      if (in_.norderbys > 0) {
        const oldCtx: MemoryContextData = MemoryContextSwitchTo(in_.traversalMemoryContext);
        const box: BOX = box_copy(BOX.at(bboxes, i - 1));
        MemoryContextSwitchTo(oldCtx);
        out.traversalValues[out.nNodes] = box;
        out.distances[out.nNodes] = spg_key_orderbys_distances(BoxPGetDatum(box), false, in_.orderbys, in_.norderbys);
      }
      out.nNodes++;
    }
  }
  // Set up level increments, too
  out.levelAdds = numbers(Int32Array, 2);
  out.levelAdds[0] = 1;
  out.levelAdds[1] = 1;
  return 0;
}
