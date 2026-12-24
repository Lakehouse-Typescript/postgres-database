// spgquadtreeproc.c
//   implementation of quad tree over points for SP-GiST
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/spgist/spgquadtreeproc.c
import { box_copy, spg_key_orderbys_distances } from './spgproc.ts';
import { box_contain_pt, point_above, point_below, point_eq, point_horiz, point_left, point_right, point_vert } from '../../utils/adt/geo_ops.ts';
import { DirectFunctionCall2Coll } from '../../utils/fmgr/fmgr.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { spgMatchNode } from '../../../include/access/spgist.ts';
import { RTAboveStrategyNumber, RTBelowStrategyNumber, RTContainedByStrategyNumber, RTLeftStrategyNumber, RTOldAboveStrategyNumber, RTOldBelowStrategyNumber, RTRightStrategyNumber, RTSameStrategyNumber } from '../../../include/access/stratnum.ts';
import { POINTOID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { get_float8_infinity } from '../../../include/utils/float.inline.ts';
import { BOX, Point } from '../../../include/utils/geo_decls.ts';
import { BoxPGetDatum, DatumGetBoxP, DatumGetPointP, FPeq, FPgt, FPlt, PointPGetDatum } from '../../../include/utils/geo_decls.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Datum, newArray, numbers, setPlain, sizeof, toInt16 } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetPointer } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import type { spgChooseIn, spgChooseOut, spgConfigOut, spgInnerConsistentIn, spgInnerConsistentOut, spgLeafConsistentIn, spgLeafConsistentOut, spgPickSplitIn, spgPickSplitOut } from '../../../include/access/spgist.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';

/** For error reports. */
const $c = 'spgquadtreeproc.c';

export function spg_quad_config(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfg: spgConfigOut = DatumGetPointer(fcinfo.args[1].value);
  cfg.prefixType = POINTOID;
  cfg.labelType = VOIDOID; // we don't need node labels
  cfg.canReturnData = true;
  cfg.longValuesOK = false;
  return 0;
}

/** Compare one coordinate of a point against that of the centroid */
export function getAxisSide(tst: number, centroid: number): number {
  // Test FPeq first so that points on a centroid axis get the same result
  // as getQuadrant.
  if (FPeq(tst, centroid)) {
    return 0;
  }
  if (FPgt(tst, centroid)) {
    return 1;
  }
  if (FPlt(tst, centroid)) {
    return -1;
  }
  // fall back to exact comparison
  if (tst > centroid) {
    return 1;
  }
  if (tst < centroid) {
    return -1;
  }
  throw elog(21, $c, 66, 'getAxisSide')("getQuadrant: impossible case");
  return 0;
}

/**
 * Determine which quadrant a point falls into, relative to the centroid.
 *
 * Quadrants are identified like this:
 *
 *  4  |  1
 * ----+-----
 *  3  |  2
 *
 * Points on one of the axes are taken to lie in the lowest-numbered
 * adjacent quadrant.
 */
export function getQuadrant(centroid: Point, tst: Point): number {
  let xside: number = 0;
  let yside: number = 0;
  if ((DatumGetBool(DirectFunctionCall2Coll(point_above, 0, PointPGetDatum(tst), PointPGetDatum(centroid))) || DatumGetBool(DirectFunctionCall2Coll(point_horiz, 0, PointPGetDatum(tst), PointPGetDatum(centroid)))) && (DatumGetBool(DirectFunctionCall2Coll(point_right, 0, PointPGetDatum(tst), PointPGetDatum(centroid))) || DatumGetBool(DirectFunctionCall2Coll(point_vert, 0, PointPGetDatum(tst), PointPGetDatum(centroid))))) {
    return 1;
  }
  if (DatumGetBool(DirectFunctionCall2Coll(point_below, 0, PointPGetDatum(tst), PointPGetDatum(centroid))) && (DatumGetBool(DirectFunctionCall2Coll(point_right, 0, PointPGetDatum(tst), PointPGetDatum(centroid))) || DatumGetBool(DirectFunctionCall2Coll(point_vert, 0, PointPGetDatum(tst), PointPGetDatum(centroid))))) {
    return 2;
  }
  if ((DatumGetBool(DirectFunctionCall2Coll(point_below, 0, PointPGetDatum(tst), PointPGetDatum(centroid))) || DatumGetBool(DirectFunctionCall2Coll(point_horiz, 0, PointPGetDatum(tst), PointPGetDatum(centroid)))) && DatumGetBool(DirectFunctionCall2Coll(point_left, 0, PointPGetDatum(tst), PointPGetDatum(centroid)))) {
    return 3;
  }
  if (DatumGetBool(DirectFunctionCall2Coll(point_above, 0, PointPGetDatum(tst), PointPGetDatum(centroid))) && DatumGetBool(DirectFunctionCall2Coll(point_left, 0, PointPGetDatum(tst), PointPGetDatum(centroid)))) {
    return 4;
  }
  // The fuzzy tests above can all fail on one axis, because FPeq() rounds a
  // difference while FPlt() and FPgt() round a sum.  Compare exactly only
  // on that axis.  On the other axis, keep the result of the fuzzy tests,
  // because searches route by that result too.
  xside = getAxisSide(tst.x, centroid.x);
  yside = getAxisSide(tst.y, centroid.y);
  if (xside >= 0) {
    return toInt16(yside >= 0 ? 1 : 2);
  }
  return toInt16(yside <= 0 ? 3 : 4);
}

/** Returns bounding box of a given quadrant inside given bounding box */
export function getQuadrantArea(bbox: BOX, centroid: Point, quadrant: number): BOX {
  const result: BOX = BOX.palloc();
  switch (quadrant) {
    case 1:
      setPlain(result, bbox, 16);
      setPlain(result.low, centroid, 16);
      break;
    case 2:
      result.$m.setF64(result.$o /* high.x */, bbox.$m.getF64(bbox.$o /* high.x */));
      result.$m.setF64(result.$o + 8 /* high.y */, centroid.y);
      result.$m.setF64(result.$o + 16 /* low.x */, centroid.x);
      result.$m.setF64(result.$o + 24 /* low.y */, bbox.$m.getF64(bbox.$o + 24 /* low.y */));
      break;
    case 3:
      setPlain(result, centroid, 16);
      setPlain(result.low, bbox.low, 16);
      break;
    case 4:
      result.$m.setF64(result.$o /* high.x */, centroid.x);
      result.$m.setF64(result.$o + 8 /* high.y */, bbox.$m.getF64(bbox.$o + 8 /* high.y */));
      result.$m.setF64(result.$o + 16 /* low.x */, bbox.$m.getF64(bbox.$o + 16 /* low.x */));
      result.$m.setF64(result.$o + 24 /* low.y */, centroid.y);
      break;
  }
  return result;
}

export function spg_quad_choose(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgChooseIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgChooseOut = DatumGetPointer(fcinfo.args[1].value);
  const inPoint: Point = DatumGetPointP(in_.datum);
  let centroid: Point = null;
  if (in_.allTheSame) {
    out.resultType = spgMatchNode;
    // nodeN will be set by core
    out.result.matchNode.levelAdd = 0;
    out.result.matchNode.restDatum = PointPGetDatum(inPoint);
    return 0;
  }
  centroid = DatumGetPointP(in_.prefixDatum);
  out.resultType = spgMatchNode;
  out.result.matchNode.nodeN = getQuadrant(centroid, inPoint) - 1;
  out.result.matchNode.levelAdd = 0;
  out.result.matchNode.restDatum = PointPGetDatum(inPoint);
  return 0;
}

export function spg_quad_picksplit(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgPickSplitIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgPickSplitOut = DatumGetPointer(fcinfo.args[1].value);
  let i: number = 0;
  let centroid: Point = null;
  // Use the average values of x and y as the centroid point
  centroid = Point.palloc();
  for (i = 0; i < in_.nTuples; i++) {
    centroid.x += DatumGetPointP(in_.datums[i]).x;
    centroid.y += DatumGetPointP(in_.datums[i]).y;
  }
  centroid.x /= in_.nTuples;
  centroid.y /= in_.nTuples;
  out.hasPrefix = true;
  out.prefixDatum = PointPGetDatum(centroid);
  out.nNodes = 4;
  out.nodeLabels = null; // we don't need node labels
  out.mapTuplesToNodes = numbers(Int32Array, in_.nTuples);
  out.leafTupleDatums = newArray<Datum>(in_.nTuples, 0);
  for (i = 0; i < in_.nTuples; i++) {
    const p: Point = DatumGetPointP(in_.datums[i]);
    const quadrant: number = getQuadrant(centroid, p) - 1;
    out.leafTupleDatums[i] = PointPGetDatum(p);
    out.mapTuplesToNodes[i] = quadrant;
  }
  return 0;
}

export function spg_quad_inner_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgInnerConsistentIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgInnerConsistentOut = DatumGetPointer(fcinfo.args[1].value);
  let centroid: Point = null;
  let bbox: BOX = null;
  let which: number = 0;
  let i: number = 0;
  centroid = DatumGetPointP(in_.prefixDatum);
  // When ordering scan keys are specified, we've to calculate distance for
  // them.  In order to do that, we need calculate bounding boxes for all
  // children nodes.  Calculation of those bounding boxes on non-zero level
  // require knowledge of bounding box of upper node.  So, we save bounding
  // boxes to traversalValues.
  if (in_.norderbys > 0) {
    out.distances = newArray(in_.nNodes, null);
    out.traversalValues = newArray(in_.nNodes, null);
    if (in_.level === 0) {
      const inf: number = get_float8_infinity();
      const infbbox = BOX.alloc();
      infbbox.$m.setF64(infbbox.$o /* high.x */, inf);
      infbbox.$m.setF64(infbbox.$o + 8 /* high.y */, inf);
      infbbox.$m.setF64(infbbox.$o + 16 /* low.x */, -inf);
      infbbox.$m.setF64(infbbox.$o + 24 /* low.y */, -inf);
      bbox = infbbox;
    } else {
      bbox = BOX.of(in_.traversalValue);
    }
  }
  if (in_.allTheSame) {
    // Report that all nodes should be visited
    out.nNodes = in_.nNodes;
    out.nodeNumbers = numbers(Int32Array, in_.nNodes);
    for (i = 0; i < in_.nNodes; i++) {
      out.nodeNumbers[i] = i;
      if (in_.norderbys > 0) {
        const oldCtx: MemoryContextData = MemoryContextSwitchTo(in_.traversalMemoryContext);
        // Use parent quadrant box as traversalValue
        const quadrant: BOX = box_copy(bbox);
        MemoryContextSwitchTo(oldCtx);
        out.traversalValues[i] = quadrant;
        out.distances[i] = spg_key_orderbys_distances(BoxPGetDatum(quadrant), false, in_.orderbys, in_.norderbys);
      }
    }
    return 0;
  }
  // "which" is a bitmask of quadrants that satisfy all constraints
  which = 30;
  for (i = 0; i < in_.nkeys; i++) {
    const query: Point = DatumGetPointP(ScanKeyData.at(in_.scankeys, i).sk_argument);
    let boxQuery: BOX = null;
    switch (ScanKeyData.at(in_.scankeys, i).sk_strategy) {
      case RTLeftStrategyNumber:
        if (DatumGetBool(DirectFunctionCall2Coll(point_right, 0, PointPGetDatum(centroid), PointPGetDatum(query)))) {
          which &= 24;
        }
        break;
      case RTRightStrategyNumber:
        if (DatumGetBool(DirectFunctionCall2Coll(point_left, 0, PointPGetDatum(centroid), PointPGetDatum(query)))) {
          which &= 6;
        }
        break;
      case RTSameStrategyNumber:
        which &= 1 << getQuadrant(centroid, query);
        break;
      case RTBelowStrategyNumber:
      case RTOldBelowStrategyNumber:
        if (DatumGetBool(DirectFunctionCall2Coll(point_above, 0, PointPGetDatum(centroid), PointPGetDatum(query)))) {
          which &= 12;
        }
        break;
      case RTAboveStrategyNumber:
      case RTOldAboveStrategyNumber:
        if (DatumGetBool(DirectFunctionCall2Coll(point_below, 0, PointPGetDatum(centroid), PointPGetDatum(query)))) {
          which &= 18;
        }
        break;
      case RTContainedByStrategyNumber:
        // For this operator, the query is a box not a point.  We
        // cheat to the extent of assuming that DatumGetPointP won't
        // do anything that would be bad for a pointer-to-box.
        boxQuery = DatumGetBoxP(ScanKeyData.at(in_.scankeys, i).sk_argument);
        if (DatumGetBool(DirectFunctionCall2Coll(box_contain_pt, 0, boxQuery ?? 0, centroid ?? 0))) {
          // centroid is in box, so all quadrants are OK
        } else {
          // identify quadrant(s) containing all corners of box
          let r: number = 0;
          let p = Point.alloc();
          setPlain(p, boxQuery.low, 16);
          r |= 1 << getQuadrant(centroid, p);
          p.y = boxQuery.$m.getF64(boxQuery.$o + 8 /* high.y */);
          r |= 1 << getQuadrant(centroid, p);
          setPlain(p, boxQuery, 16);
          r |= 1 << getQuadrant(centroid, p);
          p.y = boxQuery.$m.getF64(boxQuery.$o + 24 /* low.y */);
          r |= 1 << getQuadrant(centroid, p);
          which &= r;
        }
        break;
      default:
        throw elog(21, $c, 403, 'spg_quad_inner_consistent')("unrecognized strategy number: %d", ScanKeyData.at(in_.scankeys, i).sk_strategy);
        break;
    }
    if (which === 0) {
      break;
    }
    // no need to consider remaining conditions
  }
  out.levelAdds = numbers(Int32Array, 4);
  for (i = 0; i < 4; ++i) {
    out.levelAdds[i] = 1;
  }
  // We must descend into the quadrant(s) identified by which
  out.nodeNumbers = numbers(Int32Array, 4);
  out.nNodes = 0;
  for (i = 1; i <= 4; i++) {
    if (which & 1 << i) {
      out.nodeNumbers[out.nNodes] = i - 1;
      if (in_.norderbys > 0) {
        const oldCtx: MemoryContextData = MemoryContextSwitchTo(in_.traversalMemoryContext);
        const quadrant: BOX = getQuadrantArea(bbox, centroid, i);
        MemoryContextSwitchTo(oldCtx);
        out.traversalValues[out.nNodes] = quadrant;
        out.distances[out.nNodes] = spg_key_orderbys_distances(BoxPGetDatum(quadrant), false, in_.orderbys, in_.norderbys);
      }
      out.nNodes++;
    }
  }
  return 0;
}

export function spg_quad_leaf_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgLeafConsistentIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgLeafConsistentOut = DatumGetPointer(fcinfo.args[1].value);
  const datum: Point = DatumGetPointP(in_.leafDatum);
  let res: boolean = false;
  let i: number = 0;
  // all tests are exact
  out.recheck = false;
  // leafDatum is what it is...
  out.leafValue = in_.leafDatum;
  // Perform the required comparison(s)
  res = true;
  for (i = 0; i < in_.nkeys; i++) {
    const query: Point = DatumGetPointP(ScanKeyData.at(in_.scankeys, i).sk_argument);
    switch (ScanKeyData.at(in_.scankeys, i).sk_strategy) {
      case RTLeftStrategyNumber:
        res = DatumGetBool(DirectFunctionCall2Coll(point_left, 0, PointPGetDatum(datum), PointPGetDatum(query)));
        break;
      case RTRightStrategyNumber:
        res = DatumGetBool(DirectFunctionCall2Coll(point_right, 0, PointPGetDatum(datum), PointPGetDatum(query)));
        break;
      case RTSameStrategyNumber:
        res = DatumGetBool(DirectFunctionCall2Coll(point_eq, 0, PointPGetDatum(datum), PointPGetDatum(query)));
        break;
      case RTBelowStrategyNumber:
      case RTOldBelowStrategyNumber:
        res = DatumGetBool(DirectFunctionCall2Coll(point_below, 0, PointPGetDatum(datum), PointPGetDatum(query)));
        break;
      case RTAboveStrategyNumber:
      case RTOldAboveStrategyNumber:
        res = DatumGetBool(DirectFunctionCall2Coll(point_above, 0, PointPGetDatum(datum), PointPGetDatum(query)));
        break;
      case RTContainedByStrategyNumber:
        // For this operator, the query is a box not a point.  We
        // cheat to the extent of assuming that DatumGetPointP won't
        // do anything that would be bad for a pointer-to-box.
        res = DatumGetBool(DirectFunctionCall2Coll(box_contain_pt, 0, PointPGetDatum(query), PointPGetDatum(datum)));
        break;
      default:
        throw elog(21, $c, 497, 'spg_quad_leaf_consistent')("unrecognized strategy number: %d", ScanKeyData.at(in_.scankeys, i).sk_strategy);
        break;
    }
    if (!res) {
      break;
    }
  }
  if (res && in_.norderbys > 0) {
    // ok, it passes -> let's compute the distances
    out.distances = spg_key_orderbys_distances(in_.leafDatum, true, in_.orderbys, in_.norderbys);
  }
  return BoolGetDatum(res);
}
