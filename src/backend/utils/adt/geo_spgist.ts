// geo_spgist.c
//   SP-GiST implementation of 4-dimensional quad tree over boxes
//
// This module provides SP-GiST implementation for boxes using quad tree
// analogy in 4-dimensional space.  SP-GiST doesn't allow indexing of
// overlapping objects.  We are making 2D objects never-overlapping in
// 4D space.  This technique has some benefits compared to traditional
// R-Tree which is implemented as GiST.  The performance tests reveal
// that this technique especially beneficial with too much overlapping
// objects, so called "spaghetti data".
//
// Unlike the original quad tree, we are splitting the tree into 16
// quadrants in 4D space.  It is easier to imagine it as splitting space
// two times into 4:
//
//       |     |
//       |     |
//       | -----+-----
//       |     |
//       |     |
// -------------+-------------
//       |
//       |
//       |
//       |
//       |
//
// We are using box datatype as the prefix, but we are treating them
// as points in 4-dimensional space, because 2D boxes are not enough
// to represent the quadrant boundaries in 4D space.  They however are
// sufficient to point out the additional boundaries of the next
// quadrant.
//
// We are using traversal values provided by SP-GiST to calculate and
// to store the bounds of the quadrants, while traversing into the tree.
// Traversal value has all the boundaries in the 4D space, and is capable
// of transferring the required boundaries to the following traversal
// values.  In conclusion, three things are necessary to calculate the
// next traversal value:
//
// (1) the traversal value of the parent
// (2) the quadrant of the current node
// (3) the prefix of the current node
//
// If we visualize them on our simplified drawing (see the drawing above);
// transferred boundaries of (1) would be the outer axis, relevant part
// of (2) would be the up right part of the other axis, and (3) would be
// the inner axis.
//
// For example, consider the case of overlapping.  When recursion
// descends deeper and deeper down the tree, all quadrants in
// the current node will be checked for overlapping.  The boundaries
// will be re-calculated for all quadrants.  Overlap check answers
// the question: can any box from this quadrant overlap with the given
// box?  If yes, then this quadrant will be walked.  If no, then this
// quadrant will be skipped.
//
// This method provides restrictions for minimum and maximum values of
// every dimension of every corner of the box on every level of the tree
// except the root.  For the root node, we are setting the boundaries
// that we don't yet have as infinity.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/utils/adt/geo_spgist.c
import { spg_key_orderbys_distances } from '../../access/spgist/spgproc.ts';
import { box_above, box_below, box_contain, box_contained, box_left, box_overabove, box_overbelow, box_overlap, box_overleft, box_overright, box_right, box_same } from './geo_ops.ts';
import { DirectFunctionCall2Coll } from '../fmgr/fmgr.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { spgMatchNode } from '../../../include/access/spgist.ts';
import { RTAboveStrategyNumber, RTBelowStrategyNumber, RTContainedByStrategyNumber, RTContainsStrategyNumber, RTLeftStrategyNumber, RTOverAboveStrategyNumber, RTOverBelowStrategyNumber, RTOverLeftStrategyNumber, RTOverRightStrategyNumber, RTOverlapStrategyNumber, RTRightStrategyNumber, RTSameStrategyNumber } from '../../../include/access/stratnum.ts';
import { BOXOID, POLYGONOID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { get_float8_infinity } from '../../../include/utils/float.inline.ts';
import { F_DIST_POLYP } from '../../../include/utils/fmgroids.ts';
import { BOX } from '../../../include/utils/geo_decls.ts';
import { BoxPGetDatum, DatumGetBoxP, DatumGetPointP, DatumGetPolygonP, FPge, FPgt, FPle, FPlt } from '../../../include/utils/geo_decls.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Datum, Layout, Struct, asArr, bare, copyNumbers, elemAt, newArray, numbers, setPlain, sizeof, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetPointer } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { hypot } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { spgChooseIn, spgChooseOut, spgConfigOut, spgInnerConsistentIn, spgInnerConsistentOut, spgLeafConsistentIn, spgLeafConsistentOut, spgPickSplitIn, spgPickSplitOut } from '../../../include/access/spgist.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { POLYGON, Point } from '../../../include/utils/geo_decls.ts';

export class Range extends Struct {
  low: number = 0;
  high: number = 0;
  $copy(s: any): void { this.low = s.low; this.high = s.high; }
  $clear(): void { this.low = 0; this.high = 0; }
  static at(p: Range, i: number): Range { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["low", 0, "f64", 0], ["high", 8, "f64", 0]];
}

export class RangeBox extends bare(Range) {
  right: Range = new Range();
  constructor() { super(); this.low = 0; this.high = 0; }
  $copy(s: any): void { super.$copy(s); this.right.$set(s.right); }
  $clear(): void { super.$clear(); this.right.$zero(); }
  static at(p: RangeBox, i: number): RangeBox { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["right", 16, "obj", 0, () => Range]];
}

export class RectBox extends bare(RangeBox) {
  range_box_y: RangeBox = new RangeBox();
  constructor() { super(); this.low = 0; this.high = 0; this.right = new Range(); }
  $copy(s: any): void { super.$copy(s); this.range_box_y.$set(s.range_box_y); }
  $clear(): void { super.$clear(); this.range_box_y.$zero(); }
  static at(p: RectBox, i: number): RectBox { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["range_box_y", 32, "obj", 0, () => RangeBox]];
}

/** For error reports. */
const $c = 'geo_spgist.c';

/**
 * Comparator for qsort
 *
 * We don't need to use the floating point macros in here, because this
 * is only going to be used in a place to effect the performance
 * of the index, not the correctness.
 */
export function compareDoubles(a: any, b: any): number {
  const x: number = asArr(a, "f64")[0];
  const y: number = asArr(b, "f64")[0];
  if (x === y) {
    return 0;
  }
  return x > y ? 1 : -1;
}

/**
 * Calculate the quadrant
 *
 * The quadrant is 8 bit unsigned integer with 4 least bits in use.
 * This function accepts BOXes as input.  They are not casted to
 * RangeBoxes, yet.  All 4 bits are set by comparing a corner of the box.
 * This makes 16 quadrants in total.
 */
export function getQuadrant(centroid: BOX, inBox: BOX): number {
  let quadrant: number = 0;
  if (inBox.$m.getF64(inBox.$o + 16 /* low.x */) > centroid.$m.getF64(centroid.$o + 16 /* low.x */)) {
    quadrant |= 0x8;
  }
  if (inBox.$m.getF64(inBox.$o /* high.x */) > centroid.$m.getF64(centroid.$o /* high.x */)) {
    quadrant |= 0x4;
  }
  if (inBox.$m.getF64(inBox.$o + 24 /* low.y */) > centroid.$m.getF64(centroid.$o + 24 /* low.y */)) {
    quadrant |= 0x2;
  }
  if (inBox.$m.getF64(inBox.$o + 8 /* high.y */) > centroid.$m.getF64(centroid.$o + 8 /* high.y */)) {
    quadrant |= 0x1;
  }
  return quadrant;
}

/**
 * Get RangeBox using BOX
 *
 * We are turning the BOX to our structures to emphasize their function
 * of representing points in 4D space.  It also is more convenient to
 * access the values with this structure.
 */
export function getRangeBox(box: BOX): RangeBox {
  const range_box: RangeBox = new RangeBox();
  range_box.low = box.$m.getF64(box.$o + 16 /* low.x */);
  range_box.high = box.$m.getF64(box.$o /* high.x */);
  range_box.right.low = box.$m.getF64(box.$o + 24 /* low.y */);
  range_box.right.high = box.$m.getF64(box.$o + 8 /* high.y */);
  return range_box;
}

/**
 * Initialize the traversal value
 *
 * In the beginning, we don't have any restrictions.  We have to
 * initialize the struct to cover the whole 4D space.
 */
export function initRectBox(): RectBox {
  const rect_box: RectBox = new RectBox();
  const infinity: number = get_float8_infinity();
  rect_box.low = -infinity;
  rect_box.high = infinity;
  rect_box.right.low = -infinity;
  rect_box.right.high = infinity;
  rect_box.range_box_y.low = -infinity;
  rect_box.range_box_y.high = infinity;
  rect_box.range_box_y.right.low = -infinity;
  rect_box.range_box_y.right.high = infinity;
  return rect_box;
}

/**
 * Calculate the next traversal value
 *
 * All centroids are bounded by RectBox, but SP-GiST only keeps
 * boxes.  When we are traversing the tree, we must calculate RectBox,
 * using centroid and quadrant.
 */
export function nextRectBox(rect_box: RectBox, centroid: RangeBox, quadrant: number): RectBox {
  const next_rect_box: RectBox = new RectBox();
  next_rect_box.$set(rect_box);
  if (quadrant & 0x8) {
    next_rect_box.low = centroid.low;
  } else {
    next_rect_box.high = centroid.low;
  }
  if (quadrant & 0x4) {
    next_rect_box.right.low = centroid.high;
  } else {
    next_rect_box.right.high = centroid.high;
  }
  if (quadrant & 0x2) {
    next_rect_box.range_box_y.low = centroid.right.low;
  } else {
    next_rect_box.range_box_y.high = centroid.right.low;
  }
  if (quadrant & 0x1) {
    next_rect_box.range_box_y.right.low = centroid.right.high;
  } else {
    next_rect_box.range_box_y.right.high = centroid.right.high;
  }
  return next_rect_box;
}

/** Can any range from range_box overlap with this argument? */
export function overlap2D(range_box: RangeBox, query: Range): boolean {
  return FPge(range_box.right.high, query.low) && FPle(range_box.low, query.high);
}

/** Can any rectangle from rect_box overlap with this argument? */
export function overlap4D(rect_box: RectBox, query: RangeBox): boolean {
  return overlap2D(rect_box, query) && overlap2D(rect_box.range_box_y, query.right);
}

/** Can any range from range_box contain this argument? */
export function contain2D(range_box: RangeBox, query: Range): boolean {
  return FPge(range_box.right.high, query.high) && FPle(range_box.low, query.low);
}

/** Can any rectangle from rect_box contain this argument? */
export function contain4D(rect_box: RectBox, query: RangeBox): boolean {
  return contain2D(rect_box, query) && contain2D(rect_box.range_box_y, query.right);
}

/** Can any range from range_box be contained by this argument? */
export function contained2D(range_box: RangeBox, query: Range): boolean {
  return FPle(range_box.low, query.high) && FPge(range_box.high, query.low) && FPle(range_box.right.low, query.high) && FPge(range_box.right.high, query.low);
}

/** Can any rectangle from rect_box be contained by this argument? */
export function contained4D(rect_box: RectBox, query: RangeBox): boolean {
  return contained2D(rect_box, query) && contained2D(rect_box.range_box_y, query.right);
}

/** Can any range from range_box to be lower than this argument? */
export function lower2D(range_box: RangeBox, query: Range): boolean {
  return FPlt(range_box.low, query.low) && FPlt(range_box.right.low, query.low);
}

/** Can any range from range_box not extend to the right side of the query? */
export function overLower2D(range_box: RangeBox, query: Range): boolean {
  return FPle(range_box.low, query.high) && FPle(range_box.right.low, query.high);
}

/** Can any range from range_box to be higher than this argument? */
export function higher2D(range_box: RangeBox, query: Range): boolean {
  return FPgt(range_box.high, query.high) && FPgt(range_box.right.high, query.high);
}

/** Can any range from range_box not extend to the left side of the query? */
export function overHigher2D(range_box: RangeBox, query: Range): boolean {
  return FPge(range_box.high, query.low) && FPge(range_box.right.high, query.low);
}

/** Can any rectangle from rect_box be left of this argument? */
export function left4D(rect_box: RectBox, query: RangeBox): boolean {
  return lower2D(rect_box, query);
}

/** Can any rectangle from rect_box does not extend the right of this argument? */
export function overLeft4D(rect_box: RectBox, query: RangeBox): boolean {
  return overLower2D(rect_box, query);
}

/** Can any rectangle from rect_box be right of this argument? */
export function right4D(rect_box: RectBox, query: RangeBox): boolean {
  return higher2D(rect_box, query);
}

/** Can any rectangle from rect_box does not extend the left of this argument? */
export function overRight4D(rect_box: RectBox, query: RangeBox): boolean {
  return overHigher2D(rect_box, query);
}

/** Can any rectangle from rect_box be below of this argument? */
export function below4D(rect_box: RectBox, query: RangeBox): boolean {
  return lower2D(rect_box.range_box_y, query.right);
}

/** Can any rectangle from rect_box does not extend above this argument? */
export function overBelow4D(rect_box: RectBox, query: RangeBox): boolean {
  return overLower2D(rect_box.range_box_y, query.right);
}

/** Can any rectangle from rect_box be above of this argument? */
export function above4D(rect_box: RectBox, query: RangeBox): boolean {
  return higher2D(rect_box.range_box_y, query.right);
}

/** Can any rectangle from rect_box does not extend below of this argument? */
export function overAbove4D(rect_box: RectBox, query: RangeBox): boolean {
  return overHigher2D(rect_box.range_box_y, query.right);
}

/** Lower bound for the distance between point and rect_box */
export function pointToRectBoxDistance(point: Point, rect_box: RectBox): number {
  let dx: number = 0;
  let dy: number = 0;
  if (point.x < rect_box.low) {
    dx = rect_box.low - point.x;
  } else if (point.x > rect_box.right.high) {
    dx = point.x - rect_box.right.high;
  } else {
    dx = 0;
  }
  if (point.y < rect_box.range_box_y.low) {
    dy = rect_box.range_box_y.low - point.y;
  } else if (point.y > rect_box.range_box_y.right.high) {
    dy = point.y - rect_box.range_box_y.right.high;
  } else {
    dy = 0;
  }
  return hypot(dx, dy);
}

/** SP-GiST config function */
export function spg_box_quad_config(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfg: spgConfigOut = DatumGetPointer(fcinfo.args[1].value);
  cfg.prefixType = BOXOID;
  cfg.labelType = VOIDOID; // We don't need node labels.
  cfg.canReturnData = true;
  cfg.longValuesOK = false;
  return 0;
}

/** SP-GiST choose function */
export function spg_box_quad_choose(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgChooseIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgChooseOut = DatumGetPointer(fcinfo.args[1].value);
  const centroid: BOX = DatumGetBoxP(in_.prefixDatum);
  const box: BOX = DatumGetBoxP(in_.leafDatum);
  out.resultType = spgMatchNode;
  out.result.matchNode.restDatum = BoxPGetDatum(box);
  // nodeN will be set by core, when allTheSame.
  if (!in_.allTheSame) {
    out.result.matchNode.nodeN = getQuadrant(centroid, box);
  }
  return 0;
}

/**
 * SP-GiST pick-split function
 *
 * It splits a list of boxes into quadrants by choosing a central 4D
 * point as the median of the coordinates of the boxes.
 */
export function spg_box_quad_picksplit(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgPickSplitIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgPickSplitOut = DatumGetPointer(fcinfo.args[1].value);
  let centroid: BOX = null;
  let median: number = 0;
  let i: number = 0;
  const lowXs: Arr<number> = numbers(Float64Array, in_.nTuples);
  const highXs: Arr<number> = numbers(Float64Array, in_.nTuples);
  const lowYs: Arr<number> = numbers(Float64Array, in_.nTuples);
  const highYs: Arr<number> = numbers(Float64Array, in_.nTuples);
  // Calculate median of all 4D coordinates
  for (i = 0; i < in_.nTuples; i++) {
    const box: BOX = DatumGetBoxP(in_.datums[i]);
    lowXs[i] = box.$m.getF64(box.$o + 16 /* low.x */);
    highXs[i] = box.$m.getF64(box.$o /* high.x */);
    lowYs[i] = box.$m.getF64(box.$o + 24 /* low.y */);
    highYs[i] = box.$m.getF64(box.$o + 8 /* high.y */);
  }
  pg_qsort(typed(lowXs, "f64"), in_.nTuples, 8, compareDoubles);
  pg_qsort(typed(highXs, "f64"), in_.nTuples, 8, compareDoubles);
  pg_qsort(typed(lowYs, "f64"), in_.nTuples, 8, compareDoubles);
  pg_qsort(typed(highYs, "f64"), in_.nTuples, 8, compareDoubles);
  median = Math.trunc(in_.nTuples / 2);
  centroid = BOX.palloc();
  centroid.$m.setF64(centroid.$o + 16 /* low.x */, lowXs[median]);
  centroid.$m.setF64(centroid.$o /* high.x */, highXs[median]);
  centroid.$m.setF64(centroid.$o + 24 /* low.y */, lowYs[median]);
  centroid.$m.setF64(centroid.$o + 8 /* high.y */, highYs[median]);
  // Fill the output
  out.hasPrefix = true;
  out.prefixDatum = BoxPGetDatum(centroid);
  out.nNodes = 16;
  out.nodeLabels = null; // We don't need node labels.
  out.mapTuplesToNodes = numbers(Int32Array, in_.nTuples);
  out.leafTupleDatums = newArray<Datum>(in_.nTuples, 0);
  // Assign ranges to corresponding nodes according to quadrants relative to
  // the "centroid" range
  for (i = 0; i < in_.nTuples; i++) {
    const box: BOX = DatumGetBoxP(in_.datums[i]);
    const quadrant: number = getQuadrant(centroid, box);
    out.leafTupleDatums[i] = BoxPGetDatum(box);
    out.mapTuplesToNodes[i] = quadrant;
  }
  return 0;
}

/** Check if result of consistent method based on bounding box is exact. */
export function is_bounding_box_test_exact(strategy: StrategyNumber): boolean {
  switch (strategy) {
    case RTLeftStrategyNumber:
    case RTOverLeftStrategyNumber:
    case RTOverRightStrategyNumber:
    case RTRightStrategyNumber:
    case RTOverBelowStrategyNumber:
    case RTBelowStrategyNumber:
    case RTAboveStrategyNumber:
    case RTOverAboveStrategyNumber:
      return true;
    default:
      return false;
  }
}

/** Get bounding box for ScanKey. */
export function spg_box_quad_get_scankey_bbox(sk: ScanKeyData, recheck: Arr<boolean>): BOX {
  switch (sk.sk_subtype) {
    case BOXOID:
      return DatumGetBoxP(sk.sk_argument);
    case POLYGONOID:
      if (recheck !== null && !is_bounding_box_test_exact(sk.sk_strategy)) {
        recheck[0] = true;
      }
      return DatumGetPolygonP(sk.sk_argument).boundbox;
    default:
      throw elog(21, $c, 544, 'spg_box_quad_get_scankey_bbox')("unrecognized scankey subtype: %d", sk.sk_subtype);
      return null;
  }
}

/** SP-GiST inner consistent function */
export function spg_box_quad_inner_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgInnerConsistentIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgInnerConsistentOut = DatumGetPointer(fcinfo.args[1].value);
  let i: number = 0;
  let old_ctx: MemoryContextData = null;
  let rect_box: RectBox = null;
  let quadrant: number = 0;
  let centroid: RangeBox = null;
  let queries: Arr<RangeBox> = null;
  // We are saving the traversal value or initialize it an unbounded one, if
  // we have just begun to walk the tree.
  if (in_.traversalValue) {
    rect_box = in_.traversalValue;
  } else {
    rect_box = initRectBox();
  }
  if (in_.allTheSame) {
    // Report that all nodes should be visited
    out.nNodes = in_.nNodes;
    out.nodeNumbers = numbers(Int32Array, in_.nNodes);
    for (i = 0; i < in_.nNodes; i++) {
      out.nodeNumbers[i] = i;
    }
    if (in_.norderbys > 0 && in_.nNodes > 0) {
      const distances: Arr<number> = numbers(Float64Array, in_.norderbys);
      let j: number = 0;
      for (j = 0; j < in_.norderbys; j++) {
        const pt: Point = DatumGetPointP(ScanKeyData.at(in_.orderbys, j).sk_argument);
        distances[j] = pointToRectBoxDistance(pt, rect_box);
      }
      out.distances = newArray(in_.nNodes, null);
      out.distances[0] = distances;
      for (i = 1; i < in_.nNodes; i++) {
        out.distances[i] = numbers(Float64Array, in_.norderbys);
        copyNumbers(out.distances[i], 0, distances, 0, "f64", 8 * in_.norderbys);
      }
    }
    return 0;
  }
  // We are casting the prefix and queries to RangeBoxes for ease of the
  // following operations.
  centroid = getRangeBox(DatumGetBoxP(in_.prefixDatum));
  queries = newArray(in_.nkeys, null);
  for (i = 0; i < in_.nkeys; i++) {
    const box: BOX = spg_box_quad_get_scankey_bbox(ScanKeyData.at(in_.scankeys, i), null);
    queries[i] = getRangeBox(box);
  }
  // Allocate enough memory for nodes
  out.nNodes = 0;
  out.nodeNumbers = numbers(Int32Array, in_.nNodes);
  out.traversalValues = newArray(in_.nNodes, null);
  if (in_.norderbys > 0) {
    out.distances = newArray(in_.nNodes, null);
  }
  // We switch memory context, because we want to allocate memory for new
  // traversal values (next_rect_box) and pass these pieces of memory to
  // further call of this function.
  old_ctx = MemoryContextSwitchTo(in_.traversalMemoryContext);
  for (quadrant = 0; quadrant < in_.nNodes; quadrant++) {
    const next_rect_box: RectBox = nextRectBox(rect_box, centroid, quadrant);
    let flag: boolean = true;
    for (i = 0; i < in_.nkeys; i++) {
      const strategy: StrategyNumber = ScanKeyData.at(in_.scankeys, i).sk_strategy;
      switch (strategy) {
        case RTOverlapStrategyNumber:
          flag = overlap4D(next_rect_box, queries[i]);
          break;
        case RTContainsStrategyNumber:
          flag = contain4D(next_rect_box, queries[i]);
          break;
        case RTSameStrategyNumber:
        case RTContainedByStrategyNumber:
          flag = contained4D(next_rect_box, queries[i]);
          break;
        case RTLeftStrategyNumber:
          flag = left4D(next_rect_box, queries[i]);
          break;
        case RTOverLeftStrategyNumber:
          flag = overLeft4D(next_rect_box, queries[i]);
          break;
        case RTRightStrategyNumber:
          flag = right4D(next_rect_box, queries[i]);
          break;
        case RTOverRightStrategyNumber:
          flag = overRight4D(next_rect_box, queries[i]);
          break;
        case RTAboveStrategyNumber:
          flag = above4D(next_rect_box, queries[i]);
          break;
        case RTOverAboveStrategyNumber:
          flag = overAbove4D(next_rect_box, queries[i]);
          break;
        case RTBelowStrategyNumber:
          flag = below4D(next_rect_box, queries[i]);
          break;
        case RTOverBelowStrategyNumber:
          flag = overBelow4D(next_rect_box, queries[i]);
          break;
        default:
          throw elog(21, $c, 691, 'spg_box_quad_inner_consistent')("unrecognized strategy: %d", strategy);
      }
      // If any check is failed, we have found our answer.
      if (!flag) {
        break;
      }
    }
    if (flag) {
      out.traversalValues[out.nNodes] = next_rect_box;
      out.nodeNumbers[out.nNodes] = quadrant;
      if (in_.norderbys > 0) {
        const distances: Arr<number> = numbers(Float64Array, in_.norderbys);
        let j: number = 0;
        out.distances[out.nNodes] = distances;
        for (j = 0; j < in_.norderbys; j++) {
          const pt: Point = DatumGetPointP(ScanKeyData.at(in_.orderbys, j).sk_argument);
          distances[j] = pointToRectBoxDistance(pt, next_rect_box);
        }
      }
      out.nNodes++;
    } else {
      // If this node is not selected, we don't need to keep the next
      // traversal value in the memory context.
      pfree(next_rect_box);
    }
  }
  // Switch back
  MemoryContextSwitchTo(old_ctx);
  return 0;
}

/** SP-GiST inner consistent function */
export function spg_box_quad_leaf_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: spgLeafConsistentIn = DatumGetPointer(fcinfo.args[0].value);
  const out: spgLeafConsistentOut = DatumGetPointer(fcinfo.args[1].value);
  const leaf: Datum = in_.leafDatum;
  let flag: boolean = true;
  let i: number = 0;
  // All tests are exact.
  out.recheck = false;
  // Don't return leafValue unless told to; this is used for both box and
  // polygon opclasses, and in the latter case the leaf datum is not even of
  // the right type to return.
  if (in_.returnData) {
    out.leafValue = leaf;
  }
  // Perform the required comparison(s)
  for (i = 0; i < in_.nkeys; i++) {
    const strategy: StrategyNumber = ScanKeyData.at(in_.scankeys, i).sk_strategy;
    const box: BOX = spg_box_quad_get_scankey_bbox(ScanKeyData.at(in_.scankeys, i), out.recheck$);
    const query: Datum = BoxPGetDatum(box);
    switch (strategy) {
      case RTOverlapStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_overlap, 0, leaf, query));
        break;
      case RTContainsStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_contain, 0, leaf, query));
        break;
      case RTContainedByStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_contained, 0, leaf, query));
        break;
      case RTSameStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_same, 0, leaf, query));
        break;
      case RTLeftStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_left, 0, leaf, query));
        break;
      case RTOverLeftStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_overleft, 0, leaf, query));
        break;
      case RTRightStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_right, 0, leaf, query));
        break;
      case RTOverRightStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_overright, 0, leaf, query));
        break;
      case RTAboveStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_above, 0, leaf, query));
        break;
      case RTOverAboveStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_overabove, 0, leaf, query));
        break;
      case RTBelowStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_below, 0, leaf, query));
        break;
      case RTOverBelowStrategyNumber:
        flag = DatumGetBool(DirectFunctionCall2Coll(box_overbelow, 0, leaf, query));
        break;
      default:
        throw elog(21, $c, 831, 'spg_box_quad_leaf_consistent')("unrecognized strategy: %d", strategy);
    }
    // If any check is failed, we have found our answer.
    if (!flag) {
      break;
    }
  }
  if (flag && in_.norderbys > 0) {
    const distfnoid: Oid = in_.orderbys.sk_func.fn_oid;
    out.distances = spg_key_orderbys_distances(leaf, false, in_.orderbys, in_.norderbys);
    // Recheck is necessary when computing distance to polygon
    out.recheckDistances = distfnoid === F_DIST_POLYP;
  }
  return BoolGetDatum(flag);
}

/**
 * SP-GiST config function for 2-D types that are lossy represented by their
 * bounding boxes
 */
export function spg_bbox_quad_config(fcinfo: FunctionCallInfoBaseData): Datum {
  const cfg: spgConfigOut = DatumGetPointer(fcinfo.args[1].value);
  cfg.prefixType = BOXOID; // A type represented by its bounding box
  cfg.labelType = VOIDOID; // We don't need node labels.
  cfg.leafType = BOXOID;
  cfg.canReturnData = false;
  cfg.longValuesOK = false;
  return 0;
}

/** SP-GiST compress function for polygons */
export function spg_poly_quad_compress(fcinfo: FunctionCallInfoBaseData): Datum {
  const polygon: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  let box: BOX = null;
  box = BOX.palloc();
  setPlain(box, polygon.boundbox, 32);
  return BoxPGetDatum(box);
}
