// geo_ops.c
//   2D geometric operations
//
// This module implements the geometric functions and operators.  The
// geometric types are (from simple to more complicated):
//
// - point
// - line
// - line segment
// - box
// - circle
// - polygon
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/geo_ops.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgbyte, pq_getmsgfloat8, pq_getmsgint, pq_sendfloat8 } from '../../libpq/pqformat.ts';
import { float8in_internal, float8out_internal } from './float.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendbyte, pq_sendint32 } from '../../../include/libpq/pqformat.inline.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { INT_MAX, M_PI, _ISspace } from '../../../include/system.ts';
import { float8_div, float8_div_safe, float8_eq, float8_gt, float8_lt, float8_max, float8_mi, float8_mi_safe, float8_min, float8_mul, float8_mul_safe, float8_pl, float8_pl_safe, get_float8_infinity, get_float8_nan } from '../../../include/utils/float.inline.ts';
import { BOX, CIRCLE, LINE, LSEG, PATH, POLYGON, Point } from '../../../include/utils/geo_decls.ts';
import { BoxPGetDatum, CirclePGetDatum, DatumGetBoxP, DatumGetCircleP, DatumGetLineP, DatumGetLsegP, DatumGetPathP, DatumGetPathPCopy, DatumGetPointP, DatumGetPolygonP, FPeq, FPge, FPgt, FPle, FPlt, FPne, LinePGetDatum, LsegPGetDatum, PathPGetDatum, PointPGetDatum, PolygonPGetDatum } from '../../../include/utils/geo_decls.inline.ts';
import { $, Arr, Datum, Mem, Ptr, isinf, memOf, offOf, ptrTo, refAt, samePtr, setPlain, sizeof } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetFloat8, DatumGetInt32, DatumGetPointer, Float8GetDatum, Int32GetDatum, SET_VARSIZE } from '../../../runtime/datum.ts';
import { ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, cos, fabs, hypot, sin, sqrt, strchr, strrchr } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';

export const LDELIM = 40;
export const DELIM = 44;
export const RDELIM = 41;
export const LDELIM_EP = 91;
export const RDELIM_EP = 93;
export const RDELIM_L = 125;
export const LDELIM_L = 123;
export const LDELIM_C = 60;
export const RDELIM_C = 62;
export const POINT_ON_POLYGON = 2147483647;

export type path_delim = number;
export const PATH_NONE: number = 0;
export const PATH_OPEN: number = 1;
export const PATH_CLOSED: number = 2;

/** For error reports. */
const $c = 'geo_ops.c';

// * Type constructors have this form:
//   void type_construct(Type *result, ...);
//
// * Operators commonly have signatures such as
//   void type1_operator_type2(Type *result, Type1 *obj1, Type2 *obj2);
//
// Common operators are:
// * Intersection point:
//   bool type1_interpt_type2(Point *result, Type1 *obj1, Type2 *obj2);
//   Return whether the two objects intersect. If *result is not NULL,
//   it is set to the intersection point.
//
// * Containment:
//   bool type1_contain_type2(Type1 *obj1, Type2 *obj2);
//   Return whether obj1 contains obj2.
//   bool type1_contain_type2(Type1 *contains_obj, Type1 *contained_obj);
//   Return whether obj1 contains obj2 (used when types are the same)
//
// * Distance of closest point in or on obj1 to obj2:
//   float8 type1_closept_type2(Point *result, Type1 *obj1, Type2 *obj2);
//   Returns the shortest distance between two objects.  If *result is not
//   NULL, it is set to the closest point in or on obj1 to obj2.
//
// These functions may be used to implement multiple SQL-level operators.  For
// example, determining whether two lines are parallel is done by checking
// whether they don't intersect.

// Internal routines

// Routines for points

// Routines for lines

// Routines for line segments

// Routines for boxes

// Routines for circles

// Routines for polygons

// Routines for encoding and decoding

// Delimiters for input and output strings.
// LDELIM, RDELIM, and DELIM are left, right, and separator delimiters, respectively.
// LDELIM_EP, RDELIM_EP are left and right delimiters for paths with endpoints.

/**
 * Geometric data types are composed of points.
 * This code tries to support a common format throughout the data types,
 * to allow for more predictable usage and data type conversion.
 * The fundamental unit is the point. Other units are line segments,
 * open paths, boxes, closed paths, and polygons (which should be considered
 * non-intersecting closed paths).
 *
 * Data representation is as follows:
 * point:        (x,y)
 * line segment:    [(x1,y1),(x2,y2)]
 * box:        (x1,y1),(x2,y2)
 * open path:      [(x1,y1),...,(xn,yn)]
 * closed path:    ((x1,y1),...,(xn,yn))
 * polygon:      ((x1,y1),...,(xn,yn))
 *
 * For boxes, the points are opposite corners with the first point at the top right.
 * For closed paths and polygons, the points should be reordered to allow
 * fast and correct equality comparisons.
 *
 * XXX perhaps points in complex shapes should be reordered internally
 * to allow faster internal operations, but should keep track of input order
 * and restore that order for text output - tgl 97/01/16
 */
export function single_decode(num: Ptr, x: Arr<number>, endptr_p: Arr<Ptr>, type_name: Ptr, orig_string: Ptr, escontext: Node): boolean {
  x[0] = float8in_internal(num, endptr_p, type_name, orig_string, escontext);
  return !(escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred);
}

export function single_encode(x: number, str: StringInfoData): void {
  const xstr: Ptr = float8out_internal(x);
  appendStringInfoString(str, xstr);
  pfree(xstr);
}

export function pair_decode(str_in: Ptr, x: Arr<number>, y: Arr<number>, endptr_p: Arr<Ptr>, type_name: Ptr, orig_string: Ptr, escontext: Node): boolean {
  const str = [str_in];
  let has_delim: boolean = false;
  fail: {
    while (__ctype_b_loc()[0][str[0].$i8(0) & 0xff] & _ISspace) {
      str[0] = str[0].$add(1);
    }
    if (has_delim = str[0].$i8(0) === LDELIM) {
      str[0] = str[0].$add(1);
    }
    if (!single_decode(str[0], x, str, type_name, orig_string, escontext)) {
      return false;
    }
    if ((str[0] = str[0].$add(1), str[0].$add(-1)).$i8(0) !== DELIM) {
      break fail;
    }
    if (!single_decode(str[0], y, str, type_name, orig_string, escontext)) {
      return false;
    }
    if (has_delim) {
      if ((str[0] = str[0].$add(1), str[0].$add(-1)).$i8(0) !== RDELIM) {
        break fail;
      }
      while (__ctype_b_loc()[0][str[0].$i8(0) & 0xff] & _ISspace) {
        str[0] = str[0].$add(1);
      }
    }
    // report stopping point if wanted, else complain if not end of string
    if (endptr_p) {
      endptr_p[0] = str[0];
    } else if (str[0].$i8(0) !== 0 /* \x0 */) {
      break fail;
    }
    return true;
  }
  errsave(escontext, $c, 249, 'pair_decode')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", type_name, orig_string));
  return false;
}

export function pair_encode(x: number, y: number, str: StringInfoData): void {
  const xstr: Ptr = float8out_internal(x);
  const ystr: Ptr = float8out_internal(y);
  appendStringInfo(str, "%s,%s", xstr, ystr);
  pfree(xstr);
  pfree(ystr);
}

export function path_decode(str_in: Ptr, opentype: boolean, npts: number, p: Point, isopen: Arr<boolean>, endptr_p: Arr<Ptr>, type_name: Ptr, orig_string: Ptr, escontext: Node): boolean {
  let $tmp: Ptr;
  const str = [str_in];
  let depth: number = 0;
  let cp$: Mem = null, cp = 0;
  let i: number = 0;
  fail: {
    depth = 0;
    while (__ctype_b_loc()[0][str[0].$i8(0) & 0xff] & _ISspace) {
      str[0] = str[0].$add(1);
    }
    if (isopen[0] = str[0].$i8(0) === LDELIM_EP) {
      // no open delimiter allowed?
      if (!opentype) {
        break fail;
      }
      depth++;
      str[0] = str[0].$add(1);
    } else if (str[0].$i8(0) === LDELIM) {
      cp$ = memOf($tmp = str[0].$add(1)), cp = offOf($tmp);
      while (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISspace) {
        cp++;
      }
      if (cp$.i8[cp] === LDELIM) {
        depth++;
        str[0] = ptrTo(cp$, cp);
      } else if (samePtr(strrchr(str[0], LDELIM), str[0])) {
        depth++;
        str[0] = ptrTo(cp$, cp);
      }
    }
    for (i = 0; i < npts; i++) {
      if (!pair_decode(str[0], refAt(p, 0, "f64"), refAt(p, 8, "f64"), str, type_name, orig_string, escontext)) {
        return false;
      }
      if (str[0].$i8(0) === DELIM) {
        str[0] = str[0].$add(1);
      }
      p = Point.at(p, 1);
    }
    while (depth > 0) {
      if (str[0].$i8(0) === RDELIM || str[0].$i8(0) === RDELIM_EP && isopen[0] && depth === 1) {
        depth--;
        str[0] = str[0].$add(1);
        while (__ctype_b_loc()[0][str[0].$i8(0) & 0xff] & _ISspace) {
          str[0] = str[0].$add(1);
        }
      } else {
        break fail;
      }
    }
    // report stopping point if wanted, else complain if not end of string
    if (endptr_p) {
      endptr_p[0] = str[0];
    } else if (str[0].$i8(0) !== 0 /* \x0 */) {
      break fail;
    }
    return true;
  }
  errsave(escontext, $c, 334, 'path_decode')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", type_name, orig_string));
  return false;
}

export function path_encode(path_delim: number, npts: number, pt: Point): Ptr {
  let i: number = 0;
  const str = new StringInfoData();
  initStringInfo(str);
  switch (path_delim) {
    case PATH_CLOSED:
      appendStringInfoChar(str, LDELIM);
      break;
    case PATH_OPEN:
      appendStringInfoChar(str, LDELIM_EP);
      break;
    case PATH_NONE:
      break;
  }
  for (i = 0; i < npts; i++) {
    if (i > 0) {
      appendStringInfoChar(str, DELIM);
    }
    appendStringInfoChar(str, LDELIM);
    pair_encode(pt.x, pt.y, str);
    appendStringInfoChar(str, RDELIM);
    pt = Point.at(pt, 1);
  }
  switch (path_delim) {
    case PATH_CLOSED:
      appendStringInfoChar(str, RDELIM);
      break;
    case PATH_OPEN:
      appendStringInfoChar(str, RDELIM_EP);
      break;
    case PATH_NONE:
      break;
  }
  return str.data;
}

/**
 * pair_count - count the number of points
 * allow the following notation:
 * '((1,2),(3,4))'
 * '(1,3,2,4)'
 * require an odd number of delim characters in the string
 */
export function pair_count(s_in: Ptr, delim: number): number {
  let $tmp: Ptr;
  let s$ = memOf(s_in), s = offOf(s_in);
  let ndelim: number = 0;
  while ((s$ = memOf($tmp = strchr(ptrTo(s$, s), delim)), s = offOf($tmp), $tmp) !== null) {
    ndelim++;
    s++;
  }
  return ndelim % 2 ? Math.trunc((ndelim + 1) / 2) : -1;
}

// *
// *    Routines for two-dimensional boxes.
// *

// Formatting and conversion routines.

/**
 * box_in  -    convert a string to internal form.
 *
 *   External format: (two corners of box)
 *       "(f8, f8), (f8, f8)"
 *       also supports the older style "(f8, f8, f8, f8)"
 */
export function box_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const box: BOX = BOX.palloc();
  const isopen = [false];
  let x: number = 0;
  let y: number = 0;
  if (!path_decode(str, false, 2, box, isopen, null, $("box"), str, escontext)) {
    fcinfo.isnull = true;
    return 0;
  }
  // reorder corners if necessary...
  if (float8_lt(box.$m.getF64(box.$o /* high.x */), box.$m.getF64(box.$o + 16 /* low.x */))) {
    x = box.$m.getF64(box.$o /* high.x */);
    box.$m.setF64(box.$o /* high.x */, box.$m.getF64(box.$o + 16 /* low.x */));
    box.$m.setF64(box.$o + 16 /* low.x */, x);
  }
  if (float8_lt(box.$m.getF64(box.$o + 8 /* high.y */), box.$m.getF64(box.$o + 24 /* low.y */))) {
    y = box.$m.getF64(box.$o + 8 /* high.y */);
    box.$m.setF64(box.$o + 8 /* high.y */, box.$m.getF64(box.$o + 24 /* low.y */));
    box.$m.setF64(box.$o + 24 /* low.y */, y);
  }
  return BoxPGetDatum(box);
}

/** box_out -    convert a box to external form. */
export function box_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  return CStringGetDatum(path_encode(PATH_NONE, 2, box));
}

/** box_recv      - converts external binary format to box */
export function box_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let box: BOX = null;
  let x: number = 0;
  let y: number = 0;
  box = BOX.palloc();
  box.$m.setF64(box.$o /* high.x */, pq_getmsgfloat8(buf));
  box.$m.setF64(box.$o + 8 /* high.y */, pq_getmsgfloat8(buf));
  box.$m.setF64(box.$o + 16 /* low.x */, pq_getmsgfloat8(buf));
  box.$m.setF64(box.$o + 24 /* low.y */, pq_getmsgfloat8(buf));
  // reorder corners if necessary...
  if (float8_lt(box.$m.getF64(box.$o /* high.x */), box.$m.getF64(box.$o + 16 /* low.x */))) {
    x = box.$m.getF64(box.$o /* high.x */);
    box.$m.setF64(box.$o /* high.x */, box.$m.getF64(box.$o + 16 /* low.x */));
    box.$m.setF64(box.$o + 16 /* low.x */, x);
  }
  if (float8_lt(box.$m.getF64(box.$o + 8 /* high.y */), box.$m.getF64(box.$o + 24 /* low.y */))) {
    y = box.$m.getF64(box.$o + 8 /* high.y */);
    box.$m.setF64(box.$o + 8 /* high.y */, box.$m.getF64(box.$o + 24 /* low.y */));
    box.$m.setF64(box.$o + 24 /* low.y */, y);
  }
  return BoxPGetDatum(box);
}

/** box_send      - converts box to binary format */
export function box_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendfloat8(buf, box.$m.getF64(box.$o /* high.x */));
  pq_sendfloat8(buf, box.$m.getF64(box.$o + 8 /* high.y */));
  pq_sendfloat8(buf, box.$m.getF64(box.$o + 16 /* low.x */));
  pq_sendfloat8(buf, box.$m.getF64(box.$o + 24 /* low.y */));
  return pq_endtypsend(buf) ?? 0;
}

/** box_construct  -    fill in a new box. */
export function box_construct(result: BOX, pt1: Point, pt2: Point): void {
  if (float8_gt(pt1.x, pt2.x)) {
    result.$m.setF64(result.$o /* high.x */, pt1.x);
    result.$m.setF64(result.$o + 16 /* low.x */, pt2.x);
  } else {
    result.$m.setF64(result.$o /* high.x */, pt2.x);
    result.$m.setF64(result.$o + 16 /* low.x */, pt1.x);
  }
  if (float8_gt(pt1.y, pt2.y)) {
    result.$m.setF64(result.$o + 8 /* high.y */, pt1.y);
    result.$m.setF64(result.$o + 24 /* low.y */, pt2.y);
  } else {
    result.$m.setF64(result.$o + 8 /* high.y */, pt2.y);
    result.$m.setF64(result.$o + 24 /* low.y */, pt1.y);
  }
}

// Relational operators for BOXes.
//   <, >, <=, >=, and == are based on box area.

/** box_same    -    are two boxes identical? */
export function box_same(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(point_eq_point(box1, box2) && point_eq_point(box1.low, box2.low));
}

/** box_overlap    -    does box1 overlap box2? */
export function box_overlap(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(box_ov(box1, box2));
}

export function box_ov(box1: BOX, box2: BOX): boolean {
  return FPle(box1.$m.getF64(box1.$o + 16 /* low.x */), box2.$m.getF64(box2.$o /* high.x */)) && FPle(box2.$m.getF64(box2.$o + 16 /* low.x */), box1.$m.getF64(box1.$o /* high.x */)) && FPle(box1.$m.getF64(box1.$o + 24 /* low.y */), box2.$m.getF64(box2.$o + 8 /* high.y */)) && FPle(box2.$m.getF64(box2.$o + 24 /* low.y */), box1.$m.getF64(box1.$o + 8 /* high.y */));
}

/** box_left    -    is box1 strictly left of box2? */
export function box_left(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPlt(box1.$m.getF64(box1.$o /* high.x */), box2.$m.getF64(box2.$o + 16 /* low.x */)));
}

/**
 * box_overleft  -    is the right edge of box1 at or left of
 *               the right edge of box2?
 *
 *   This is "less than or equal" for the end of a time range,
 *   when time ranges are stored as rectangles.
 */
export function box_overleft(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPle(box1.$m.getF64(box1.$o /* high.x */), box2.$m.getF64(box2.$o /* high.x */)));
}

/** box_right    -    is box1 strictly right of box2? */
export function box_right(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPgt(box1.$m.getF64(box1.$o + 16 /* low.x */), box2.$m.getF64(box2.$o /* high.x */)));
}

/**
 * box_overright  -    is the left edge of box1 at or right of
 *               the left edge of box2?
 *
 *   This is "greater than or equal" for time ranges, when time ranges
 *   are stored as rectangles.
 */
export function box_overright(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPge(box1.$m.getF64(box1.$o + 16 /* low.x */), box2.$m.getF64(box2.$o + 16 /* low.x */)));
}

/** box_below    -    is box1 strictly below box2? */
export function box_below(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPlt(box1.$m.getF64(box1.$o + 8 /* high.y */), box2.$m.getF64(box2.$o + 24 /* low.y */)));
}

/**
 * box_overbelow  -    is the upper edge of box1 at or below
 *               the upper edge of box2?
 */
export function box_overbelow(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPle(box1.$m.getF64(box1.$o + 8 /* high.y */), box2.$m.getF64(box2.$o + 8 /* high.y */)));
}

/** box_above    -    is box1 strictly above box2? */
export function box_above(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPgt(box1.$m.getF64(box1.$o + 24 /* low.y */), box2.$m.getF64(box2.$o + 8 /* high.y */)));
}

/**
 * box_overabove  -    is the lower edge of box1 at or above
 *               the lower edge of box2?
 */
export function box_overabove(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPge(box1.$m.getF64(box1.$o + 24 /* low.y */), box2.$m.getF64(box2.$o + 24 /* low.y */)));
}

/** box_contained  -    is box1 contained by box2? */
export function box_contained(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(box_contain_box(box2, box1));
}

/** box_contain    -    does box1 contain box2? */
export function box_contain(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(box_contain_box(box1, box2));
}

/** Check whether the second box is in the first box or on its border */
export function box_contain_box(contains_box: BOX, contained_box: BOX): boolean {
  return FPge(contains_box.$m.getF64(contains_box.$o /* high.x */), contained_box.$m.getF64(contained_box.$o /* high.x */)) && FPle(contains_box.$m.getF64(contains_box.$o + 16 /* low.x */), contained_box.$m.getF64(contained_box.$o + 16 /* low.x */)) && FPge(contains_box.$m.getF64(contains_box.$o + 8 /* high.y */), contained_box.$m.getF64(contained_box.$o + 8 /* high.y */)) && FPle(contains_box.$m.getF64(contains_box.$o + 24 /* low.y */), contained_box.$m.getF64(contained_box.$o + 24 /* low.y */));
}

/**
 * box_positionop  -
 *       is box1 entirely {above,below} box2?
 *
 * box_below_eq and box_above_eq are obsolete versions that (probably
 * erroneously) accept the equal-boundaries case.  Since these are not
 * in sync with the box_left and box_right code, they are deprecated and
 * not supported in the PG 8.1 rtree operator class extension.
 */
export function box_below_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPle(box1.$m.getF64(box1.$o + 8 /* high.y */), box2.$m.getF64(box2.$o + 24 /* low.y */)));
}

export function box_above_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPge(box1.$m.getF64(box1.$o + 24 /* low.y */), box2.$m.getF64(box2.$o + 8 /* high.y */)));
}

/**
 * box_relop    -    is area(box1) relop area(box2), within
 *               our accuracy constraint?
 */
export function box_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPlt(box_ar(box1), box_ar(box2)));
}

export function box_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPgt(box_ar(box1), box_ar(box2)));
}

export function box_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPeq(box_ar(box1), box_ar(box2)));
}

export function box_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPle(box_ar(box1), box_ar(box2)));
}

export function box_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(FPge(box_ar(box1), box_ar(box2)));
}

// "Arithmetic" operators on boxes.

/** box_area    -    returns the area of the box. */
export function box_area(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  return Float8GetDatum(box_ar(box));
}

/**
 * box_width    -    returns the width of the box
 *                 (horizontal magnitude).
 */
export function box_width(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  return Float8GetDatum(box_wd(box));
}

/**
 * box_height    -    returns the height of the box
 *                 (vertical magnitude).
 */
export function box_height(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  return Float8GetDatum(box_ht(box));
}

/**
 * box_distance  -    returns the distance between the
 *                 center points of two boxes.
 */
export function box_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  const a = Point.alloc();
  box_cn(a, box1, null);
  const b = Point.alloc();
  box_cn(b, box2, null);
  return Float8GetDatum(point_dt(a, b, null));
}

/** box_center    -    returns the center point of the box. */
export function box_center(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const result: Point = Point.palloc();
  box_cn(result, box, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return PointPGetDatum(result);
}

/** box_ar  -    returns the area of the box. */
export function box_ar(box: BOX): number {
  return float8_mul(box_wd(box), box_ht(box));
}

/** box_cn  -    stores the centerpoint of the box into *center. */
export function box_cn(center: Point, box: BOX, escontext: Node): void {
  let x: number = 0;
  let y: number = 0;
  x = float8_pl_safe(box.$m.getF64(box.$o /* high.x */), box.$m.getF64(box.$o + 16 /* low.x */), escontext);
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return;
  }
  center.x = float8_div_safe(x, 2, escontext);
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return;
  }
  y = float8_pl_safe(box.$m.getF64(box.$o + 8 /* high.y */), box.$m.getF64(box.$o + 24 /* low.y */), escontext);
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return;
  }
  center.y = float8_div_safe(y, 2, escontext);
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return;
  }
}

/**
 * box_wd  -    returns the width (length) of the box
 *                 (horizontal magnitude).
 */
export function box_wd(box: BOX): number {
  return float8_mi(box.$m.getF64(box.$o /* high.x */), box.$m.getF64(box.$o + 16 /* low.x */));
}

/**
 * box_ht  -    returns the height of the box
 *                 (vertical magnitude).
 */
export function box_ht(box: BOX): number {
  return float8_mi(box.$m.getF64(box.$o + 8 /* high.y */), box.$m.getF64(box.$o + 24 /* low.y */));
}

// Funky operations.

/**
 * box_intersect  -
 *       returns the overlapping portion of two boxes,
 *         or NULL if they do not intersect.
 */
export function box_intersect(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  let result: BOX = null;
  if (!box_ov(box1, box2)) {
    fcinfo.isnull = true;
    return 0;
  }
  result = BOX.palloc();
  result.$m.setF64(result.$o /* high.x */, float8_min(box1.$m.getF64(box1.$o /* high.x */), box2.$m.getF64(box2.$o /* high.x */)));
  result.$m.setF64(result.$o + 16 /* low.x */, float8_max(box1.$m.getF64(box1.$o + 16 /* low.x */), box2.$m.getF64(box2.$o + 16 /* low.x */)));
  result.$m.setF64(result.$o + 8 /* high.y */, float8_min(box1.$m.getF64(box1.$o + 8 /* high.y */), box2.$m.getF64(box2.$o + 8 /* high.y */)));
  result.$m.setF64(result.$o + 24 /* low.y */, float8_max(box1.$m.getF64(box1.$o + 24 /* low.y */), box2.$m.getF64(box2.$o + 24 /* low.y */)));
  return BoxPGetDatum(result);
}

/**
 * box_diagonal  -
 *       returns a line segment which happens to be the
 *         positive-slope diagonal of "box".
 */
export function box_diagonal(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const result: LSEG = LSEG.palloc();
  statlseg_construct(result, box, box.low);
  return LsegPGetDatum(result);
}

/**
 * *
 * *    Routines for 2D lines.
 * *
 */
export function line_decode(s_in: Ptr, str: Ptr, line: LINE, escontext: Node): boolean {
  const s = [s_in];
  fail: {
    // s was already advanced over leading '{'
    if (!single_decode(s[0], refAt(line, 0, "f64"), s, $("line"), str, escontext)) {
      return false;
    }
    if ((s[0] = s[0].$add(1), s[0].$add(-1)).$i8(0) !== DELIM) {
      break fail;
    }
    if (!single_decode(s[0], refAt(line, 8, "f64"), s, $("line"), str, escontext)) {
      return false;
    }
    if ((s[0] = s[0].$add(1), s[0].$add(-1)).$i8(0) !== DELIM) {
      break fail;
    }
    if (!single_decode(s[0], refAt(line, 16, "f64"), s, $("line"), str, escontext)) {
      return false;
    }
    if ((s[0] = s[0].$add(1), s[0].$add(-1)).$i8(0) !== RDELIM_L) {
      break fail;
    }
    while (__ctype_b_loc()[0][s[0].$i8(0) & 0xff] & _ISspace) {
      s[0] = s[0].$add(1);
    }
    if (s[0].$i8(0) !== 0 /* \x0 */) {
      break fail;
    }
    return true;
  }
  errsave(escontext, $c, 1018, 'line_decode')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "line", str));
  return false;
}

export function line_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const line: LINE = LINE.palloc();
  const isopen = [false];
  let s$: Mem = null, s = 0;
  s$ = memOf(str), s = offOf(str);
  while (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) {
    s++;
  }
  if (s$.i8[s] === LDELIM_L) {
    if (!line_decode(ptrTo(s$, s + 1), str, line, escontext)) {
      fcinfo.isnull = true;
      return 0;
    }
    if (fabs(line.A) <= 0.000001 && fabs(line.B) <= 0.000001) {
      errsave(escontext, $c, 1042, 'line_in')?.(errcode(33685634), errmsg("invalid line specification: A and B cannot both be zero"));
      return 0;
    }
  } else {
    const lseg = LSEG.alloc();
    if (!path_decode(ptrTo(s$, s), true, 2, lseg.p, isopen, null, $("line"), str, escontext)) {
      fcinfo.isnull = true;
      return 0;
    }
    if (point_eq_point(lseg.p, Point.at(lseg.p, 1))) {
      errsave(escontext, $c, 1052, 'line_in')?.(errcode(33685634), errmsg("invalid line specification: must be two distinct points"));
      return 0;
    }
    // XXX lseg_sl() and line_construct() can throw overflow/underflow
    // errors.  Eventually we should allow those to be soft, but the
    // notational pain seems to outweigh the value for now.
    line_construct(line, lseg.p, lseg_sl(lseg));
  }
  return LinePGetDatum(line);
}

export function line_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const line: LINE = DatumGetLineP(fcinfo.args[0].value);
  const astr: Ptr = float8out_internal(line.A);
  const bstr: Ptr = float8out_internal(line.B);
  const cstr_: Ptr = float8out_internal(line.C);
  return CStringGetDatum(psprintf("%c%s%c%s%c%s%c", 123 /* '{' */, astr, 44 /* ',' */, bstr, 44 /* ',' */, cstr_, 125 /* '}' */));
}

/** line_recv      - converts external binary format to line */
export function line_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let line: LINE = null;
  line = LINE.palloc();
  line.A = pq_getmsgfloat8(buf);
  line.B = pq_getmsgfloat8(buf);
  line.C = pq_getmsgfloat8(buf);
  if (fabs(line.A) <= 0.000001 && fabs(line.B) <= 0.000001) {
    throw ereport(21, $c, 1096, 'line_recv')(errcode(50462850), errmsg("invalid line specification: A and B cannot both be zero"));
  }
  return LinePGetDatum(line);
}

/** line_send      - converts line to binary format */
export function line_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const line: LINE = DatumGetLineP(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendfloat8(buf, line.A);
  pq_sendfloat8(buf, line.B);
  pq_sendfloat8(buf, line.C);
  return pq_endtypsend(buf) ?? 0;
}

// Conversion routines from one line formula to internal.
//   Internal form:  Ax+By+C=0

/** Fill already-allocated LINE struct from the point and the slope */
export function line_construct(result: LINE, pt: Point, m: number): void {
  if (isinf(m)) {
    // vertical - use "x = C"
    result.A = -1;
    result.B = 0;
    result.C = pt.x;
  } else if (m === 0) {
    // horizontal - use "y = C"
    result.A = 0;
    result.B = -1;
    result.C = pt.y;
  } else {
    // use "mx - y + yinter = 0"
    result.A = m;
    result.B = -1;
    result.C = float8_mi(pt.y, float8_mul(m, pt.x));
    // on some platforms, the preceding expression tends to produce -0
    if (result.C === 0) {
      result.C = 0;
    }
  }
}

/**
 * line_construct_pp()
 * two points
 */
export function line_construct_pp(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  const result: LINE = LINE.palloc();
  if (point_eq_point(pt1, pt2)) {
    throw ereport(21, $c, 1169, 'line_construct_pp')(errcode(50856066), errmsg("invalid line specification: must be two distinct points"));
  }
  line_construct(result, pt1, point_sl(pt1, pt2));
  return LinePGetDatum(result);
}

/** Relative position routines. */
export function line_intersect(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LINE = DatumGetLineP(fcinfo.args[0].value);
  const l2: LINE = DatumGetLineP(fcinfo.args[1].value);
  return BoolGetDatum(line_interpt_line(null, l1, l2));
}

export function line_parallel(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LINE = DatumGetLineP(fcinfo.args[0].value);
  const l2: LINE = DatumGetLineP(fcinfo.args[1].value);
  return BoolGetDatum(!line_interpt_line(null, l1, l2));
}

export function line_perp(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LINE = DatumGetLineP(fcinfo.args[0].value);
  const l2: LINE = DatumGetLineP(fcinfo.args[1].value);
  if (fabs(l1.A) <= 0.000001) {
    return BoolGetDatum(fabs(l2.B) <= 0.000001);
  }
  if (fabs(l2.A) <= 0.000001) {
    return BoolGetDatum(fabs(l1.B) <= 0.000001);
  }
  if (fabs(l1.B) <= 0.000001) {
    return BoolGetDatum(fabs(l2.A) <= 0.000001);
  }
  if (fabs(l2.B) <= 0.000001) {
    return BoolGetDatum(fabs(l1.A) <= 0.000001);
  }
  return BoolGetDatum(FPeq(float8_div(float8_mul(l1.A, l2.A), float8_mul(l1.B, l2.B)), -1));
}

export function line_vertical(fcinfo: FunctionCallInfoBaseData): Datum {
  const line: LINE = DatumGetLineP(fcinfo.args[0].value);
  return BoolGetDatum(fabs(line.B) <= 0.000001);
}

export function line_horizontal(fcinfo: FunctionCallInfoBaseData): Datum {
  const line: LINE = DatumGetLineP(fcinfo.args[0].value);
  return BoolGetDatum(fabs(line.A) <= 0.000001);
}

/** Check whether the two lines are the same */
export function line_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LINE = DatumGetLineP(fcinfo.args[0].value);
  const l2: LINE = DatumGetLineP(fcinfo.args[1].value);
  let ratio: number = 0;
  // If any NaNs are involved, insist on exact equality
  if (Number.isNaN(l1.A) || Number.isNaN(l1.B) || Number.isNaN(l1.C) || Number.isNaN(l2.A) || Number.isNaN(l2.B) || Number.isNaN(l2.C)) {
    return BoolGetDatum(float8_eq(l1.A, l2.A) && float8_eq(l1.B, l2.B) && float8_eq(l1.C, l2.C));
  }
  // Otherwise, lines whose parameters are proportional are the same
  if (!(fabs(l2.A) <= 0.000001)) {
    ratio = float8_div(l1.A, l2.A);
  } else if (!(fabs(l2.B) <= 0.000001)) {
    ratio = float8_div(l1.B, l2.B);
  } else if (!(fabs(l2.C) <= 0.000001)) {
    ratio = float8_div(l1.C, l2.C);
  } else {
    ratio = 1;
  }
  return BoolGetDatum(FPeq(l1.A, float8_mul(ratio, l2.A)) && FPeq(l1.B, float8_mul(ratio, l2.B)) && FPeq(l1.C, float8_mul(ratio, l2.C)));
}

// Line arithmetic routines.

/** Return slope of the line */
export function line_sl(line: LINE): number {
  if (fabs(line.A) <= 0.000001) {
    return 0;
  }
  if (fabs(line.B) <= 0.000001) {
    return get_float8_infinity();
  }
  return float8_div(line.A, -line.B);
}

/** Return inverse slope of the line */
export function line_invsl(line: LINE): number {
  if (fabs(line.A) <= 0.000001) {
    return get_float8_infinity();
  }
  if (fabs(line.B) <= 0.000001) {
    return 0;
  }
  return float8_div(line.B, line.A);
}

/**
 * line_distance()
 * Distance between two lines.
 */
export function line_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LINE = DatumGetLineP(fcinfo.args[0].value);
  const l2: LINE = DatumGetLineP(fcinfo.args[1].value);
  let ratio: number = 0;
  if (line_interpt_line(null, l1, l2)) { // intersecting?
    return Float8GetDatum(0);
  }
  if (!(fabs(l1.A) <= 0.000001) && !Number.isNaN(l1.A) && !(fabs(l2.A) <= 0.000001) && !Number.isNaN(l2.A)) {
    ratio = float8_div(l1.A, l2.A);
  } else if (!(fabs(l1.B) <= 0.000001) && !Number.isNaN(l1.B) && !(fabs(l2.B) <= 0.000001) && !Number.isNaN(l2.B)) {
    ratio = float8_div(l1.B, l2.B);
  } else {
    ratio = 1;
  }
  return Float8GetDatum(float8_div(fabs(float8_mi(l1.C, float8_mul(ratio, l2.C))), hypot(l1.A, l1.B)));
}

/**
 * line_interpt()
 * Point where two lines l1, l2 intersect (if any)
 */
export function line_interpt(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LINE = DatumGetLineP(fcinfo.args[0].value);
  const l2: LINE = DatumGetLineP(fcinfo.args[1].value);
  let result: Point = null;
  result = Point.palloc();
  if (!line_interpt_line(result, l1, l2)) {
    fcinfo.isnull = true;
    return 0;
  }
  return PointPGetDatum(result);
}

/**
 * Internal version of line_interpt
 *
 * Return whether two lines intersect. If *result is not NULL, it is set to
 * the intersection point.
 *
 * NOTE: If the lines are identical then we will find they are parallel
 * and report "no intersection".  This is a little weird, but since
 * there's no *unique* intersection, maybe it's appropriate behavior.
 *
 * If the lines have NaN constants, we will return true, and the intersection
 * point would have NaN coordinates.  We shouldn't return false in this case
 * because that would mean the lines are parallel.
 */
export function line_interpt_line(result: Point, l1: LINE, l2: LINE): boolean {
  let x: number = 0;
  let y: number = 0;
  if (!(fabs(l1.B) <= 0.000001)) {
    if (FPeq(l2.A, float8_mul(l1.A, float8_div(l2.B, l1.B)))) {
      return false;
    }
    x = float8_div(float8_mi(float8_mul(l1.B, l2.C), float8_mul(l2.B, l1.C)), float8_mi(float8_mul(l1.A, l2.B), float8_mul(l2.A, l1.B)));
    y = float8_div(-float8_pl(float8_mul(l1.A, x), l1.C), l1.B);
  } else if (!(fabs(l2.B) <= 0.000001)) {
    if (FPeq(l1.A, float8_mul(l2.A, float8_div(l1.B, l2.B)))) {
      return false;
    }
    x = float8_div(float8_mi(float8_mul(l2.B, l1.C), float8_mul(l1.B, l2.C)), float8_mi(float8_mul(l2.A, l1.B), float8_mul(l1.A, l2.B)));
    y = float8_div(-float8_pl(float8_mul(l2.A, x), l2.C), l2.B);
  } else {
    return false;
  }
  // On some platforms, the preceding expressions tend to produce -0.
  if (x === 0) {
    x = 0;
  }
  if (y === 0) {
    y = 0;
  }
  if (result !== null) {
    point_construct(result, x, y);
  }
  return true;
}

// *
// *    Routines for 2D paths (sequences of line segments, also
// *        called `polylines').
// *
// *        This is not a general package for geometric paths,
// *        which of course include polygons; the emphasis here
// *        is on (for example) usefulness in wire layout.
// *

/**
 * String to path / path to string conversion.
 *   External format:
 *       "((xcoord, ycoord),... )"
 *       "[(xcoord, ycoord),... ]"
 *       "(xcoord, ycoord),... "
 *       "[xcoord, ycoord,... ]"
 *   Also support older format:
 *       "(closed, npts, xcoord, ycoord,... )"
 */
export function path_area(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathP(fcinfo.args[0].value);
  let area: number = 0;
  let i: number = 0;
  let j: number = 0;
  if (path.closed === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  for (i = 0; i < path.npts; i++) {
    j = (i + 1) % path.npts;
    area = float8_pl(area, float8_mul(Point.at(path.p, i).x, Point.at(path.p, j).y));
    area = float8_mi(area, float8_mul(Point.at(path.p, i).y, Point.at(path.p, j).x));
  }
  return Float8GetDatum(float8_div(fabs(area), 2));
}

export function path_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  let path: PATH = null;
  const isopen = [false];
  const s = [null] as Arr<Ptr>;
  let npts: number = 0;
  let size: number = 0;
  let base_size: number = 0;
  let depth: number = 0;
  if ((npts = pair_count(str, 44 /* ',' */)) <= 0) {
    errsave(escontext, $c, 1464, 'path_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "path", str));
    return 0;
  }
  s[0] = str;
  while (__ctype_b_loc()[0][s[0].$i8(0) & 0xff] & _ISspace) {
    s[0] = s[0].$add(1);
  }
  // skip single leading paren
  if (s[0].$i8(0) === LDELIM && samePtr(strrchr(s[0], LDELIM), s[0])) {
    s[0] = s[0].$add(1);
    depth++;
  }
  base_size = Point.$size * npts | 0;
  size = 16 /* p */ + base_size | 0;
  // Check for integer overflow
  if (Math.trunc(base_size / npts) !== Point.$size || size <= base_size) {
    errsave(escontext, $c, 1485, 'path_in')?.(errcode(261), errmsg("too many points requested"));
    return 0;
  }
  path = PATH.palloc(size);
  SET_VARSIZE(path, size);
  path.npts = npts;
  if (!path_decode(s[0], true, npts, path.p, isopen, s, $("path"), str, escontext)) {
    fcinfo.isnull = true;
    return 0;
  }
  if (depth >= 1) {
    if ((s[0] = s[0].$add(1), s[0].$add(-1)).$i8(0) !== RDELIM) {
      errsave(escontext, $c, 1501, 'path_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "path", str));
      return 0;
    }
    while (__ctype_b_loc()[0][s[0].$i8(0) & 0xff] & _ISspace) {
      s[0] = s[0].$add(1);
    }
  }
  if (s[0].$i8(0) !== 0 /* \x0 */) {
    errsave(escontext, $c, 1509, 'path_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "path", str));
    return 0;
  }
  path.closed = +!isopen[0];
  // prevent instability in unused pad bytes
  path.dummy = 0;
  return PathPGetDatum(path);
}

export function path_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathP(fcinfo.args[0].value);
  return CStringGetDatum(path_encode((path.closed ? PATH_CLOSED : PATH_OPEN) >>> 0, path.npts, path.p));
}

/**
 *   path_recv      - converts external binary format to path
 *
 * External representation is closed flag (a boolean byte), int32 number
 * of points, and the points.
 */
export function path_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let path: PATH = null;
  let closed: number = 0;
  let npts: number = 0;
  let i: number = 0;
  let size: number = 0;
  closed = pq_getmsgbyte(buf);
  npts = pq_getmsgint(buf, 4) | 0;
  if (npts <= 0 || npts >= 134217726) {
    throw ereport(21, $c, 1549, 'path_recv')(errcode(50462850), errmsg("invalid number of points in external \"path\" value"));
  }
  size = 16 /* p */ + Point.$size * npts | 0;
  path = PATH.palloc(size);
  SET_VARSIZE(path, size);
  path.npts = npts;
  path.closed = closed ? 1 : 0;
  // prevent instability in unused pad bytes
  path.dummy = 0;
  for (i = 0; i < npts; i++) {
    Point.at(path.p, i).x = pq_getmsgfloat8(buf);
    Point.at(path.p, i).y = pq_getmsgfloat8(buf);
  }
  return PathPGetDatum(path);
}

/** path_send      - converts path to binary format */
export function path_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathP(fcinfo.args[0].value);
  let i: number = 0;
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendbyte(buf, (path.closed ? 1 : 0) & 0xff);
  pq_sendint32(buf, path.npts >>> 0);
  for (i = 0; i < path.npts; i++) {
    pq_sendfloat8(buf, Point.at(path.p, i).x);
    pq_sendfloat8(buf, Point.at(path.p, i).y);
  }
  return pq_endtypsend(buf) ?? 0;
}

/**
 * Relational operators.
 *   These are based on the path cardinality,
 *   as stupid as that sounds.
 *
 *   Better relops and access methods coming soon.
 */
export function path_n_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: PATH = DatumGetPathP(fcinfo.args[0].value);
  const p2: PATH = DatumGetPathP(fcinfo.args[1].value);
  return BoolGetDatum(p1.npts < p2.npts);
}

export function path_n_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: PATH = DatumGetPathP(fcinfo.args[0].value);
  const p2: PATH = DatumGetPathP(fcinfo.args[1].value);
  return BoolGetDatum(p1.npts > p2.npts);
}

export function path_n_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: PATH = DatumGetPathP(fcinfo.args[0].value);
  const p2: PATH = DatumGetPathP(fcinfo.args[1].value);
  return BoolGetDatum(p1.npts === p2.npts);
}

export function path_n_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: PATH = DatumGetPathP(fcinfo.args[0].value);
  const p2: PATH = DatumGetPathP(fcinfo.args[1].value);
  return BoolGetDatum(p1.npts <= p2.npts);
}

export function path_n_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: PATH = DatumGetPathP(fcinfo.args[0].value);
  const p2: PATH = DatumGetPathP(fcinfo.args[1].value);
  return BoolGetDatum(p1.npts >= p2.npts);
}

/** Conversion operators. */
export function path_isclosed(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathP(fcinfo.args[0].value);
  return BoolGetDatum(path.closed !== 0);
}

export function path_isopen(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathP(fcinfo.args[0].value);
  return BoolGetDatum(path.closed === 0);
}

export function path_npoints(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathP(fcinfo.args[0].value);
  return Int32GetDatum(path.npts);
}

export function path_close(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathPCopy(fcinfo.args[0].value);
  path.closed = 1;
  return PathPGetDatum(path);
}

export function path_open(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathPCopy(fcinfo.args[0].value);
  path.closed = 0;
  return PathPGetDatum(path);
}

/**
 * path_inter -
 *   Does p1 intersect p2 at any point?
 *   Use bounding boxes for a quick (O(n)) check, then do a
 *   O(n^2) iterative edge check.
 */
export function path_inter(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: PATH = DatumGetPathP(fcinfo.args[0].value);
  const p2: PATH = DatumGetPathP(fcinfo.args[1].value);
  let i: number = 0;
  let j: number = 0;
  const b1 = BOX.alloc();
  b1.$m.setF64(b1.$o /* high.x */, b1.$m.setF64(b1.$o + 16 /* low.x */, p1.p.x));
  b1.$m.setF64(b1.$o + 8 /* high.y */, b1.$m.setF64(b1.$o + 24 /* low.y */, p1.p.y));
  for (i = 1; i < p1.npts; i++) {
    b1.$m.setF64(b1.$o /* high.x */, float8_max(Point.at(p1.p, i).x, b1.$m.getF64(b1.$o /* high.x */)));
    b1.$m.setF64(b1.$o + 8 /* high.y */, float8_max(Point.at(p1.p, i).y, b1.$m.getF64(b1.$o + 8 /* high.y */)));
    b1.$m.setF64(b1.$o + 16 /* low.x */, float8_min(Point.at(p1.p, i).x, b1.$m.getF64(b1.$o + 16 /* low.x */)));
    b1.$m.setF64(b1.$o + 24 /* low.y */, float8_min(Point.at(p1.p, i).y, b1.$m.getF64(b1.$o + 24 /* low.y */)));
  }
  const b2 = BOX.alloc();
  b2.$m.setF64(b2.$o /* high.x */, b2.$m.setF64(b2.$o + 16 /* low.x */, p2.p.x));
  b2.$m.setF64(b2.$o + 8 /* high.y */, b2.$m.setF64(b2.$o + 24 /* low.y */, p2.p.y));
  for (i = 1; i < p2.npts; i++) {
    b2.$m.setF64(b2.$o /* high.x */, float8_max(Point.at(p2.p, i).x, b2.$m.getF64(b2.$o /* high.x */)));
    b2.$m.setF64(b2.$o + 8 /* high.y */, float8_max(Point.at(p2.p, i).y, b2.$m.getF64(b2.$o + 8 /* high.y */)));
    b2.$m.setF64(b2.$o + 16 /* low.x */, float8_min(Point.at(p2.p, i).x, b2.$m.getF64(b2.$o + 16 /* low.x */)));
    b2.$m.setF64(b2.$o + 24 /* low.y */, float8_min(Point.at(p2.p, i).y, b2.$m.getF64(b2.$o + 24 /* low.y */)));
  }
  if (!box_ov(b1, b2)) {
    return BoolGetDatum(false);
  }
  const seg1 = LSEG.alloc();
  const seg2 = LSEG.alloc();
  // pairwise check lseg intersections
  for (i = 0; i < p1.npts; i++) {
    let iprev: number = 0;
    if (i > 0) {
      iprev = i - 1;
    } else {
      if (p1.closed === 0) {
        continue;
      }
      iprev = p1.npts - 1; // include the closure segment
    }
    for (j = 0; j < p2.npts; j++) {
      let jprev: number = 0;
      if (j > 0) {
        jprev = j - 1;
      } else {
        if (p2.closed === 0) {
          continue;
        }
        jprev = p2.npts - 1; // include the closure segment
      }
      statlseg_construct(seg1, Point.at(p1.p, iprev), Point.at(p1.p, i));
      statlseg_construct(seg2, Point.at(p2.p, jprev), Point.at(p2.p, j));
      if (lseg_interpt_lseg(null, seg1, seg2)) {
        return BoolGetDatum(true);
      }
    }
  }
  // if we dropped through, no two segs intersected
  return BoolGetDatum(false);
}

/**
 * path_distance()
 * This essentially does a cartesian product of the lsegs in the
 * two paths, and finds the min distance between any two lsegs
 */
export function path_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: PATH = DatumGetPathP(fcinfo.args[0].value);
  const p2: PATH = DatumGetPathP(fcinfo.args[1].value);
  let min: number = 0; // initialize to keep compiler quiet
  let have_min: boolean = false;
  let tmp: number = 0;
  let i: number = 0;
  let j: number = 0;
  const seg1 = LSEG.alloc();
  const seg2 = LSEG.alloc();
  for (i = 0; i < p1.npts; i++) {
    let iprev: number = 0;
    if (i > 0) {
      iprev = i - 1;
    } else {
      if (p1.closed === 0) {
        continue;
      }
      iprev = p1.npts - 1; // include the closure segment
    }
    for (j = 0; j < p2.npts; j++) {
      let jprev: number = 0;
      if (j > 0) {
        jprev = j - 1;
      } else {
        if (p2.closed === 0) {
          continue;
        }
        jprev = p2.npts - 1; // include the closure segment
      }
      statlseg_construct(seg1, Point.at(p1.p, iprev), Point.at(p1.p, i));
      statlseg_construct(seg2, Point.at(p2.p, jprev), Point.at(p2.p, j));
      tmp = lseg_closept_lseg(null, seg1, seg2);
      if (!have_min || float8_lt(tmp, min)) {
        min = tmp;
        have_min = true;
      }
    }
  }
  if (!have_min) {
    fcinfo.isnull = true;
    return 0;
  }
  return Float8GetDatum(min);
}

/** "Arithmetic" operations. */
export function path_length(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathP(fcinfo.args[0].value);
  let result: number = 0;
  let i: number = 0;
  for (i = 0; i < path.npts; i++) {
    let iprev: number = 0;
    if (i > 0) {
      iprev = i - 1;
    } else {
      if (path.closed === 0) {
        continue;
      }
      iprev = path.npts - 1; // include the closure segment
    }
    result = float8_pl(result, point_dt(Point.at(path.p, iprev), Point.at(path.p, i), null));
  }
  return Float8GetDatum(result);
}

// *
// *    Routines for 2D points.
// *

/**
 * String to point, point to string conversion.
 *   External format:
 *       "(x,y)"
 *       "x,y"
 */
export function point_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const point: Point = Point.palloc();
  // Ignore failure from pair_decode, since our return value won't matter
  pair_decode(str, refAt(point, 0, "f64"), refAt(point, 8, "f64"), null, $("point"), str, fcinfo.context);
  return PointPGetDatum(point);
}

export function point_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  return CStringGetDatum(path_encode(PATH_NONE, 1, pt));
}

/** point_recv      - converts external binary format to point */
export function point_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let point: Point = null;
  point = Point.palloc();
  point.x = pq_getmsgfloat8(buf);
  point.y = pq_getmsgfloat8(buf);
  return PointPGetDatum(point);
}

/** point_send      - converts point to binary format */
export function point_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendfloat8(buf, pt.x);
  pq_sendfloat8(buf, pt.y);
  return pq_endtypsend(buf) ?? 0;
}

/** Initialize a point */
export function point_construct(result: Point, x: number, y: number): void {
  result.x = x;
  result.y = y;
}

/**
 * Relational operators for Points.
 *   Since we do have a sense of coordinates being
 *   "equal" to a given accuracy (point_vert, point_horiz),
 *   the other ops must preserve that sense.  This means
 *   that results may, strictly speaking, be a lie (unless
 *   EPSILON = 0.0).
 */
export function point_left(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  return BoolGetDatum(FPlt(pt1.x, pt2.x));
}

export function point_right(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  return BoolGetDatum(FPgt(pt1.x, pt2.x));
}

export function point_above(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  return BoolGetDatum(FPgt(pt1.y, pt2.y));
}

export function point_below(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  return BoolGetDatum(FPlt(pt1.y, pt2.y));
}

export function point_vert(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  return BoolGetDatum(FPeq(pt1.x, pt2.x));
}

export function point_horiz(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  return BoolGetDatum(FPeq(pt1.y, pt2.y));
}

export function point_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  return BoolGetDatum(point_eq_point(pt1, pt2));
}

export function point_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  return BoolGetDatum(!point_eq_point(pt1, pt2));
}

/** Check whether the two points are the same */
export function point_eq_point(pt1: Point, pt2: Point): boolean {
  // If any NaNs are involved, insist on exact equality
  if (Number.isNaN(pt1.x) || Number.isNaN(pt1.y) || Number.isNaN(pt2.x) || Number.isNaN(pt2.y)) {
    return float8_eq(pt1.x, pt2.x) && float8_eq(pt1.y, pt2.y);
  }
  return FPeq(pt1.x, pt2.x) && FPeq(pt1.y, pt2.y);
}

/** "Arithmetic" operators on points. */
export function point_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  return Float8GetDatum(point_dt(pt1, pt2, null));
}

export function point_dt(pt1: Point, pt2: Point, escontext: Node): number {
  let x: number = 0;
  let y: number = 0;
  x = float8_mi_safe(pt1.x, pt2.x, escontext);
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return 0;
  }
  y = float8_mi_safe(pt1.y, pt2.y, escontext);
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return 0;
  }
  return hypot(x, y);
}

export function point_slope(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  return Float8GetDatum(point_sl(pt1, pt2));
}

/**
 * Return slope of two points
 *
 * Note that this function returns Inf when the points are the same.
 */
export function point_sl(pt1: Point, pt2: Point): number {
  if (FPeq(pt1.x, pt2.x)) {
    return get_float8_infinity();
  }
  if (FPeq(pt1.y, pt2.y)) {
    return 0;
  }
  return float8_div(float8_mi(pt1.y, pt2.y), float8_mi(pt1.x, pt2.x));
}

/**
 * Return inverse slope of two points
 *
 * Note that this function returns 0.0 when the points are the same.
 */
export function point_invsl(pt1: Point, pt2: Point): number {
  if (FPeq(pt1.x, pt2.x)) {
    return 0;
  }
  if (FPeq(pt1.y, pt2.y)) {
    return get_float8_infinity();
  }
  return float8_div(float8_mi(pt1.x, pt2.x), float8_mi(pt2.y, pt1.y));
}

// *
// *    Routines for 2D line segments.
// *

/**
 * String to lseg, lseg to string conversion.
 *   External forms: "[(x1, y1), (x2, y2)]"
 *           "(x1, y1), (x2, y2)"
 *           "x1, y1, x2, y2"
 *   closed form ok  "((x1, y1), (x2, y2))"
 *   (old form)    "(x1, y1, x2, y2)"
 */
export function lseg_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const lseg: LSEG = LSEG.palloc();
  const isopen = [false];
  if (!path_decode(str, true, 2, lseg.p, isopen, null, $("lseg"), str, escontext)) {
    fcinfo.isnull = true;
    return 0;
  }
  return LsegPGetDatum(lseg);
}

export function lseg_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const ls: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  return CStringGetDatum(path_encode(PATH_OPEN, 2, ls.p));
}

/** lseg_recv      - converts external binary format to lseg */
export function lseg_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let lseg: LSEG = null;
  lseg = LSEG.palloc();
  lseg.p.x = pq_getmsgfloat8(buf);
  lseg.p.y = pq_getmsgfloat8(buf);
  Point.at(lseg.p, 1).x = pq_getmsgfloat8(buf);
  Point.at(lseg.p, 1).y = pq_getmsgfloat8(buf);
  return LsegPGetDatum(lseg);
}

/** lseg_send      - converts lseg to binary format */
export function lseg_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const ls: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendfloat8(buf, ls.p.x);
  pq_sendfloat8(buf, ls.p.y);
  pq_sendfloat8(buf, Point.at(ls.p, 1).x);
  pq_sendfloat8(buf, Point.at(ls.p, 1).y);
  return pq_endtypsend(buf) ?? 0;
}

/**
 * lseg_construct -
 *   form a LSEG from two Points.
 */
export function lseg_construct(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt1: Point = DatumGetPointP(fcinfo.args[0].value);
  const pt2: Point = DatumGetPointP(fcinfo.args[1].value);
  const result: LSEG = LSEG.palloc();
  statlseg_construct(result, pt1, pt2);
  return LsegPGetDatum(result);
}

/** like lseg_construct, but assume space already allocated */
export function statlseg_construct(lseg: LSEG, pt1: Point, pt2: Point): void {
  lseg.p.x = pt1.x;
  lseg.p.y = pt1.y;
  Point.at(lseg.p, 1).x = pt2.x;
  Point.at(lseg.p, 1).y = pt2.y;
}

/** Return slope of the line segment */
export function lseg_sl(lseg: LSEG): number {
  return point_sl(lseg.p, Point.at(lseg.p, 1));
}

/** Return inverse slope of the line segment */
export function lseg_invsl(lseg: LSEG): number {
  return point_invsl(lseg.p, Point.at(lseg.p, 1));
}

export function lseg_length(fcinfo: FunctionCallInfoBaseData): Datum {
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  return Float8GetDatum(point_dt(lseg.p, Point.at(lseg.p, 1), null));
}

// Relative position routines.

/**
 *  find intersection of the two lines, and see if it falls on
 *  both segments.
 */
export function lseg_intersect(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return BoolGetDatum(lseg_interpt_lseg(null, l1, l2));
}

export function lseg_parallel(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return BoolGetDatum(FPeq(lseg_sl(l1), lseg_sl(l2)));
}

/** Determine if two line segments are perpendicular. */
export function lseg_perp(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return BoolGetDatum(FPeq(lseg_sl(l1), lseg_invsl(l2)));
}

export function lseg_vertical(fcinfo: FunctionCallInfoBaseData): Datum {
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  return BoolGetDatum(FPeq(lseg.p.x, Point.at(lseg.p, 1).x));
}

export function lseg_horizontal(fcinfo: FunctionCallInfoBaseData): Datum {
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  return BoolGetDatum(FPeq(lseg.p.y, Point.at(lseg.p, 1).y));
}

export function lseg_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return BoolGetDatum(point_eq_point(l1.p, l2.p) && point_eq_point(Point.at(l1.p, 1), Point.at(l2.p, 1)));
}

export function lseg_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return BoolGetDatum(!point_eq_point(l1.p, l2.p) || !point_eq_point(Point.at(l1.p, 1), Point.at(l2.p, 1)));
}

export function lseg_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return BoolGetDatum(FPlt(point_dt(l1.p, Point.at(l1.p, 1), null), point_dt(l2.p, Point.at(l2.p, 1), null)));
}

export function lseg_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return BoolGetDatum(FPle(point_dt(l1.p, Point.at(l1.p, 1), null), point_dt(l2.p, Point.at(l2.p, 1), null)));
}

export function lseg_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return BoolGetDatum(FPgt(point_dt(l1.p, Point.at(l1.p, 1), null), point_dt(l2.p, Point.at(l2.p, 1), null)));
}

export function lseg_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return BoolGetDatum(FPge(point_dt(l1.p, Point.at(l1.p, 1), null), point_dt(l2.p, Point.at(l2.p, 1), null)));
}

// Line arithmetic routines.

/**
 * lseg_distance -
 *   If two segments don't intersect, then the closest
 *   point will be from one of the endpoints to the other
 *   segment.
 */
export function lseg_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return Float8GetDatum(lseg_closept_lseg(null, l1, l2));
}

export function lseg_center(fcinfo: FunctionCallInfoBaseData): Datum {
  let lseg: LSEG = null;
  let result: Point = null;
  let x: number = 0;
  let y: number = 0;
  fail: {
    lseg = DatumGetLsegP(fcinfo.args[0].value);
    result = Point.palloc();
    x = float8_pl_safe(lseg.p.x, Point.at(lseg.p, 1).x, fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    result.x = float8_div_safe(x, 2, fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    y = float8_pl_safe(lseg.p.y, Point.at(lseg.p, 1).y, fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    result.y = float8_div_safe(y, 2, fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    return PointPGetDatum(result);
  }
  fcinfo.isnull = true;
  return 0;
}

/**
 * Return whether the two segments intersect. If *result is not NULL,
 * it is set to the intersection point.
 *
 * This function is almost perfectly symmetric, even though it doesn't look
 * like it.  See lseg_interpt_line() for the other half of it.
 */
export function lseg_interpt_lseg(result: Point, l1: LSEG, l2: LSEG): boolean {
  const tmp = LINE.alloc();
  line_construct(tmp, l2.p, lseg_sl(l2));
  const interpt = Point.alloc();
  if (!lseg_interpt_line(interpt, l1, tmp)) {
    return false;
  }
  // If the line intersection point isn't within l2, there is no valid
  // segment intersection point at all.
  if (!lseg_contain_point(l2, interpt)) {
    return false;
  }
  if (result !== null) {
    setPlain(result, interpt, 16);
  }
  return true;
}

export function lseg_interpt(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  let result: Point = null;
  result = Point.palloc();
  if (!lseg_interpt_lseg(result, l1, l2)) {
    fcinfo.isnull = true;
    return 0;
  }
  return PointPGetDatum(result);
}

// *
// *    Routines for position comparisons of differently-typed
// *        2D objects.
// *

//   dist_
//       Minimum distance from one object to another.

/** Distance from a point to a line */
export function dist_pl(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const line: LINE = DatumGetLineP(fcinfo.args[1].value);
  return Float8GetDatum(line_closept_point(null, line, pt));
}

/** Distance from a line to a point */
export function dist_lp(fcinfo: FunctionCallInfoBaseData): Datum {
  const line: LINE = DatumGetLineP(fcinfo.args[0].value);
  const pt: Point = DatumGetPointP(fcinfo.args[1].value);
  return Float8GetDatum(line_closept_point(null, line, pt));
}

/** Distance from a point to a lseg */
export function dist_ps(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return Float8GetDatum(lseg_closept_point(null, lseg, pt));
}

/** Distance from a lseg to a point */
export function dist_sp(fcinfo: FunctionCallInfoBaseData): Datum {
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const pt: Point = DatumGetPointP(fcinfo.args[1].value);
  return Float8GetDatum(lseg_closept_point(null, lseg, pt));
}

export function dist_ppath_internal(pt: Point, path: PATH): number {
  let result: number = 0; // keep compiler quiet
  let have_min: boolean = false;
  let tmp: number = 0;
  let i: number = 0;
  const lseg = LSEG.alloc();
  // The distance from a point to a path is the smallest distance from the
  // point to any of its constituent segments.
  for (i = 0; i < path.npts; i++) {
    let iprev: number = 0;
    if (i > 0) {
      iprev = i - 1;
    } else {
      if (path.closed === 0) {
        continue;
      }
      iprev = path.npts - 1; // Include the closure segment
    }
    statlseg_construct(lseg, Point.at(path.p, iprev), Point.at(path.p, i));
    tmp = lseg_closept_point(null, lseg, pt);
    if (!have_min || float8_lt(tmp, result)) {
      result = tmp;
      have_min = true;
    }
  }
  return result;
}

/** Distance from a point to a path */
export function dist_ppath(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const path: PATH = DatumGetPathP(fcinfo.args[1].value);
  return Float8GetDatum(dist_ppath_internal(pt, path));
}

/** Distance from a path to a point */
export function dist_pathp(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathP(fcinfo.args[0].value);
  const pt: Point = DatumGetPointP(fcinfo.args[1].value);
  return Float8GetDatum(dist_ppath_internal(pt, path));
}

/** Distance from a point to a box */
export function dist_pb(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const box: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return Float8GetDatum(box_closept_point(null, box, pt));
}

/** Distance from a box to a point */
export function dist_bp(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const pt: Point = DatumGetPointP(fcinfo.args[1].value);
  return Float8GetDatum(box_closept_point(null, box, pt));
}

/** Distance from a lseg to a line */
export function dist_sl(fcinfo: FunctionCallInfoBaseData): Datum {
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const line: LINE = DatumGetLineP(fcinfo.args[1].value);
  return Float8GetDatum(lseg_closept_line(null, lseg, line));
}

/** Distance from a line to a lseg */
export function dist_ls(fcinfo: FunctionCallInfoBaseData): Datum {
  const line: LINE = DatumGetLineP(fcinfo.args[0].value);
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return Float8GetDatum(lseg_closept_line(null, lseg, line));
}

/** Distance from a lseg to a box */
export function dist_sb(fcinfo: FunctionCallInfoBaseData): Datum {
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const box: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return Float8GetDatum(box_closept_lseg(null, box, lseg));
}

/** Distance from a box to a lseg */
export function dist_bs(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return Float8GetDatum(box_closept_lseg(null, box, lseg));
}

export function dist_cpoly_internal(circle: CIRCLE, poly: POLYGON): number {
  let result: number = 0;
  // calculate distance to center, and subtract radius
  result = float8_mi(dist_ppoly_internal(circle, poly), circle.radius);
  if (result < 0) {
    result = 0;
  }
  return result;
}

/** Distance from a circle to a polygon */
export function dist_cpoly(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  return Float8GetDatum(dist_cpoly_internal(circle, poly));
}

/** Distance from a polygon to a circle */
export function dist_polyc(fcinfo: FunctionCallInfoBaseData): Datum {
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return Float8GetDatum(dist_cpoly_internal(circle, poly));
}

/** Distance from a point to a polygon */
export function dist_ppoly(fcinfo: FunctionCallInfoBaseData): Datum {
  const point: Point = DatumGetPointP(fcinfo.args[0].value);
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  return Float8GetDatum(dist_ppoly_internal(point, poly));
}

export function dist_polyp(fcinfo: FunctionCallInfoBaseData): Datum {
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const point: Point = DatumGetPointP(fcinfo.args[1].value);
  return Float8GetDatum(dist_ppoly_internal(point, poly));
}

export function dist_ppoly_internal(pt: Point, poly: POLYGON): number {
  let result: number = 0;
  let d: number = 0;
  let i: number = 0;
  if (point_inside(pt, poly.npts, poly.p) !== 0) {
    return 0;
  }
  const seg = LSEG.alloc();
  // initialize distance with segment between first and last points
  seg.p.x = poly.p.x;
  seg.p.y = poly.p.y;
  Point.at(seg.p, 1).x = Point.at(poly.p, poly.npts - 1).x;
  Point.at(seg.p, 1).y = Point.at(poly.p, poly.npts - 1).y;
  result = lseg_closept_point(null, seg, pt);
  // check distances for other segments
  for (i = 0; i < poly.npts - 1; i++) {
    seg.p.x = Point.at(poly.p, i).x;
    seg.p.y = Point.at(poly.p, i).y;
    Point.at(seg.p, 1).x = Point.at(poly.p, i + 1).x;
    Point.at(seg.p, 1).y = Point.at(poly.p, i + 1).y;
    d = lseg_closept_point(null, seg, pt);
    if (float8_lt(d, result)) {
      result = d;
    }
  }
  return result;
}

//   interpt_
//       Intersection point of objects.
//       We choose to ignore the "point" of intersection between
//         lines and boxes, since there are typically two.

/**
 * Return whether the line segment intersect with the line. If *result is not
 * NULL, it is set to the intersection point.
 */
export function lseg_interpt_line(result: Point, lseg: LSEG, line: LINE): boolean {
  const tmp = LINE.alloc();
  // First, we promote the line segment to a line, because we know how to
  // find the intersection point of two lines.  If they don't have an
  // intersection point, we are done.
  line_construct(tmp, lseg.p, lseg_sl(lseg));
  const interpt = Point.alloc();
  if (!line_interpt_line(interpt, tmp, line)) {
    return false;
  }
  // Then, we check whether the intersection point is actually on the line
  // segment.
  if (!lseg_contain_point(lseg, interpt)) {
    return false;
  }
  if (result !== null) {
    // If there is an intersection, then check explicitly for matching
    // endpoints since there may be rounding effects with annoying LSB
    // residue.
    if (point_eq_point(lseg.p, interpt)) {
      setPlain(result, lseg.p, 16);
    } else if (point_eq_point(Point.at(lseg.p, 1), interpt)) {
      setPlain(result, Point.at(lseg.p, 1), 16);
    } else {
      setPlain(result, interpt, 16);
    }
  }
  return true;
}

//   close_
//       Point of closest proximity between objects.

/**
 * If *result is not NULL, it is set to the intersection point of a
 * perpendicular of the line through the point.  Returns the distance
 * of those two points.
 */
export function line_closept_point(result: Point, line: LINE, point: Point): number {
  const tmp = LINE.alloc();
  // We drop a perpendicular to find the intersection point.  Ordinarily we
  // should always find it, but that can fail in the presence of NaN
  // coordinates, and perhaps even from simple roundoff issues.
  line_construct(tmp, point, line_invsl(line));
  const closept = Point.alloc();
  if (!line_interpt_line(closept, tmp, line)) {
    if (result !== null) {
      setPlain(result, point, 16);
    }
    return get_float8_nan();
  }
  if (result !== null) {
    setPlain(result, closept, 16);
  }
  return point_dt(closept, point, null);
}

export function close_pl(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const line: LINE = DatumGetLineP(fcinfo.args[1].value);
  let result: Point = null;
  result = Point.palloc();
  if (Number.isNaN(line_closept_point(result, line, pt))) {
    fcinfo.isnull = true;
    return 0;
  }
  return PointPGetDatum(result);
}

/**
 * Closest point on line segment to specified point.
 *
 * If *result is not NULL, set it to the closest point on the line segment
 * to the point.  Returns the distance of the two points.
 */
export function lseg_closept_point(result: Point, lseg: LSEG, pt: Point): number {
  const tmp = LINE.alloc();
  // To find the closest point, we draw a perpendicular line from the point
  // to the line segment.
  line_construct(tmp, pt, point_invsl(lseg.p, Point.at(lseg.p, 1)));
  const closept = Point.alloc();
  lseg_closept_line(closept, lseg, tmp);
  if (result !== null) {
    setPlain(result, closept, 16);
  }
  return point_dt(closept, pt, null);
}

export function close_ps(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  let result: Point = null;
  result = Point.palloc();
  if (Number.isNaN(lseg_closept_point(result, lseg, pt))) {
    fcinfo.isnull = true;
    return 0;
  }
  return PointPGetDatum(result);
}

/** Closest point on line segment to line segment */
export function lseg_closept_lseg(result: Point, on_lseg: LSEG, to_lseg: LSEG): number {
  let dist: number = 0;
  let d: number = 0;
  // First, we handle the case when the line segments are intersecting.
  if (lseg_interpt_lseg(result, on_lseg, to_lseg)) {
    return 0;
  }
  // Then, we find the closest points from the endpoints of the second line
  // segment, and keep the closest one.
  dist = lseg_closept_point(result, on_lseg, to_lseg.p);
  const point = Point.alloc();
  d = lseg_closept_point(point, on_lseg, Point.at(to_lseg.p, 1));
  if (float8_lt(d, dist)) {
    dist = d;
    if (result !== null) {
      setPlain(result, point, 16);
    }
  }
  // The closest point can still be one of the endpoints, so we test them.
  d = lseg_closept_point(null, to_lseg, on_lseg.p);
  if (float8_lt(d, dist)) {
    dist = d;
    if (result !== null) {
      setPlain(result, on_lseg.p, 16);
    }
  }
  d = lseg_closept_point(null, to_lseg, Point.at(on_lseg.p, 1));
  if (float8_lt(d, dist)) {
    dist = d;
    if (result !== null) {
      setPlain(result, Point.at(on_lseg.p, 1), 16);
    }
  }
  return dist;
}

export function close_lseg(fcinfo: FunctionCallInfoBaseData): Datum {
  const l1: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const l2: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  let result: Point = null;
  if (lseg_sl(l1) === lseg_sl(l2)) {
    fcinfo.isnull = true;
    return 0;
  }
  result = Point.palloc();
  if (Number.isNaN(lseg_closept_lseg(result, l2, l1))) {
    fcinfo.isnull = true;
    return 0;
  }
  return PointPGetDatum(result);
}

/**
 * Closest point on or in box to specified point.
 *
 * If *result is not NULL, set it to the closest point on the box to the
 * given point, and return the distance of the two points.
 */
export function box_closept_point(result: Point, box: BOX, pt: Point): number {
  let dist: number = 0;
  let d: number = 0;
  if (box_contain_point(box, pt)) {
    if (result !== null) {
      setPlain(result, pt, 16);
    }
    return 0;
  }
  const point = Point.alloc();
  // pairwise check lseg distances
  point.x = box.$m.getF64(box.$o + 16 /* low.x */);
  point.y = box.$m.getF64(box.$o + 8 /* high.y */);
  const lseg = LSEG.alloc();
  statlseg_construct(lseg, box.low, point);
  dist = lseg_closept_point(result, lseg, pt);
  statlseg_construct(lseg, box, point);
  const closept = Point.alloc();
  d = lseg_closept_point(closept, lseg, pt);
  if (float8_lt(d, dist)) {
    dist = d;
    if (result !== null) {
      setPlain(result, closept, 16);
    }
  }
  point.x = box.$m.getF64(box.$o /* high.x */);
  point.y = box.$m.getF64(box.$o + 24 /* low.y */);
  statlseg_construct(lseg, box.low, point);
  d = lseg_closept_point(closept, lseg, pt);
  if (float8_lt(d, dist)) {
    dist = d;
    if (result !== null) {
      setPlain(result, closept, 16);
    }
  }
  statlseg_construct(lseg, box, point);
  d = lseg_closept_point(closept, lseg, pt);
  if (float8_lt(d, dist)) {
    dist = d;
    if (result !== null) {
      setPlain(result, closept, 16);
    }
  }
  return dist;
}

export function close_pb(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const box: BOX = DatumGetBoxP(fcinfo.args[1].value);
  let result: Point = null;
  result = Point.palloc();
  if (Number.isNaN(box_closept_point(result, box, pt))) {
    fcinfo.isnull = true;
    return 0;
  }
  return PointPGetDatum(result);
}

/**
 * Closest point on line segment to line.
 *
 * Return the distance between the line and the closest point of the line
 * segment to the line.  If *result is not NULL, set it to that point.
 *
 * NOTE: When the lines are parallel, endpoints of one of the line segment
 * are FPeq(), in presence of NaN or Infinite coordinates, or perhaps =
 * even because of simple roundoff issues, there may not be a single closest
 * point.  We are likely to set the result to the second endpoint in these
 * cases.
 */
export function lseg_closept_line(result: Point, lseg: LSEG, line: LINE): number {
  let dist1: number = 0;
  let dist2: number = 0;
  if (lseg_interpt_line(result, lseg, line)) {
    return 0;
  }
  dist1 = line_closept_point(null, line, lseg.p);
  dist2 = line_closept_point(null, line, Point.at(lseg.p, 1));
  if (dist1 < dist2) {
    if (result !== null) {
      setPlain(result, lseg.p, 16);
    }
    return dist1;
  } else {
    if (result !== null) {
      setPlain(result, Point.at(lseg.p, 1), 16);
    }
    return dist2;
  }
}

export function close_ls(fcinfo: FunctionCallInfoBaseData): Datum {
  const line: LINE = DatumGetLineP(fcinfo.args[0].value);
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  let result: Point = null;
  if (lseg_sl(lseg) === line_sl(line)) {
    fcinfo.isnull = true;
    return 0;
  }
  result = Point.palloc();
  if (Number.isNaN(lseg_closept_line(result, lseg, line))) {
    fcinfo.isnull = true;
    return 0;
  }
  return PointPGetDatum(result);
}

/**
 * Closest point on or in box to line segment.
 *
 * Returns the distance between the closest point on or in the box to
 * the line segment.  If *result is not NULL, it is set to that point.
 */
export function box_closept_lseg(result: Point, box: BOX, lseg: LSEG): number {
  let dist: number = 0;
  let d: number = 0;
  if (box_interpt_lseg(result, box, lseg)) {
    return 0;
  }
  const point = Point.alloc();
  // pairwise check lseg distances
  point.x = box.$m.getF64(box.$o + 16 /* low.x */);
  point.y = box.$m.getF64(box.$o + 8 /* high.y */);
  const bseg = LSEG.alloc();
  statlseg_construct(bseg, box.low, point);
  dist = lseg_closept_lseg(result, bseg, lseg);
  statlseg_construct(bseg, box, point);
  const closept = Point.alloc();
  d = lseg_closept_lseg(closept, bseg, lseg);
  if (float8_lt(d, dist)) {
    dist = d;
    if (result !== null) {
      setPlain(result, closept, 16);
    }
  }
  point.x = box.$m.getF64(box.$o /* high.x */);
  point.y = box.$m.getF64(box.$o + 24 /* low.y */);
  statlseg_construct(bseg, box.low, point);
  d = lseg_closept_lseg(closept, bseg, lseg);
  if (float8_lt(d, dist)) {
    dist = d;
    if (result !== null) {
      setPlain(result, closept, 16);
    }
  }
  statlseg_construct(bseg, box, point);
  d = lseg_closept_lseg(closept, bseg, lseg);
  if (float8_lt(d, dist)) {
    dist = d;
    if (result !== null) {
      setPlain(result, closept, 16);
    }
  }
  return dist;
}

export function close_sb(fcinfo: FunctionCallInfoBaseData): Datum {
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const box: BOX = DatumGetBoxP(fcinfo.args[1].value);
  let result: Point = null;
  result = Point.palloc();
  if (Number.isNaN(box_closept_lseg(result, box, lseg))) {
    fcinfo.isnull = true;
    return 0;
  }
  return PointPGetDatum(result);
}

//   on_
//       Whether one object lies completely within another.

/** Does the point satisfy the equation? */
export function line_contain_point(line: LINE, point: Point): boolean {
  return fabs(float8_pl(float8_pl(float8_mul(line.A, point.x), float8_mul(line.B, point.y)), line.C)) <= 0.000001;
}

export function on_pl(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const line: LINE = DatumGetLineP(fcinfo.args[1].value);
  return BoolGetDatum(line_contain_point(line, pt));
}

/**
 *   Determine colinearity by detecting a triangle inequality.
 * This algorithm seems to behave nicely even with lsb residues - tgl 1997-07-09
 */
export function lseg_contain_point(lseg: LSEG, pt: Point): boolean {
  return FPeq(point_dt(pt, lseg.p, null) + point_dt(pt, Point.at(lseg.p, 1), null), point_dt(lseg.p, Point.at(lseg.p, 1), null));
}

export function on_ps(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[1].value);
  return BoolGetDatum(lseg_contain_point(lseg, pt));
}

/** Check whether the point is in the box or on its border */
export function box_contain_point(box: BOX, point: Point): boolean {
  return box.$m.getF64(box.$o /* high.x */) >= point.x && box.$m.getF64(box.$o + 16 /* low.x */) <= point.x && box.$m.getF64(box.$o + 8 /* high.y */) >= point.y && box.$m.getF64(box.$o + 24 /* low.y */) <= point.y;
}

export function on_pb(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const box: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(box_contain_point(box, pt));
}

export function box_contain_pt(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const pt: Point = DatumGetPointP(fcinfo.args[1].value);
  return BoolGetDatum(box_contain_point(box, pt));
}

/**
 * on_ppath -
 *   Whether a point lies within (on) a polyline.
 *   If open, we have to (groan) check each segment.
 * (uses same algorithm as for point intersecting segment - tgl 1997-07-09)
 *   If closed, we use the old O(n) ray method for point-in-polygon.
 *       The ray is horizontal, from pt out to the right.
 *       Each segment that crosses the ray counts as an
 *       intersection; note that an endpoint or edge may touch
 *       but not cross.
 *       (we can do p-in-p in lg(n), but it takes preprocessing)
 */
export function on_ppath(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  const path: PATH = DatumGetPathP(fcinfo.args[1].value);
  let i: number = 0;
  let n: number = 0;
  let a: number = 0;
  let b: number = 0;
  // -- OPEN --
  if (path.closed === 0) {
    n = path.npts - 1;
    a = point_dt(pt, path.p, null);
    for (i = 0; i < n; i++) {
      b = point_dt(pt, Point.at(path.p, i + 1), null);
      if (FPeq(float8_pl(a, b), point_dt(Point.at(path.p, i), Point.at(path.p, i + 1), null))) {
        return BoolGetDatum(true);
      }
      a = b;
    }
    return BoolGetDatum(false);
  }
  // -- CLOSED --
  return BoolGetDatum(point_inside(pt, path.npts, path.p) !== 0);
}

/**
 * Check whether the line segment is on the line or close enough
 *
 * It is, if both of its points are on the line or close enough.
 */
export function on_sl(fcinfo: FunctionCallInfoBaseData): Datum {
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const line: LINE = DatumGetLineP(fcinfo.args[1].value);
  return BoolGetDatum(line_contain_point(line, lseg.p) && line_contain_point(line, Point.at(lseg.p, 1)));
}

/**
 * Check whether the line segment is in the box or on its border
 *
 * It is, if both of its points are in the box or on its border.
 */
export function box_contain_lseg(box: BOX, lseg: LSEG): boolean {
  return box_contain_point(box, lseg.p) && box_contain_point(box, Point.at(lseg.p, 1));
}

export function on_sb(fcinfo: FunctionCallInfoBaseData): Datum {
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const box: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(box_contain_lseg(box, lseg));
}

/**
 *   inter_
 *       Whether one object intersects another.
 */
export function inter_sl(fcinfo: FunctionCallInfoBaseData): Datum {
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const line: LINE = DatumGetLineP(fcinfo.args[1].value);
  return BoolGetDatum(lseg_interpt_line(null, lseg, line));
}

/**
 * Do line segment and box intersect?
 *
 * Segment completely inside box counts as intersection.
 * If you want only segments crossing box boundaries,
 * try converting box to path first.
 *
 * This function also sets the *result to the closest point on the line
 * segment to the center of the box when they overlap and the result is
 * not NULL.  It is somewhat arbitrary, but maybe the best we can do as
 * there are typically two points they intersect.
 *
 * Optimize for non-intersection by checking for box intersection first.
 * - thomas 1998-01-30
 */
export function box_interpt_lseg(result: Point, box: BOX, lseg: LSEG): boolean {
  const lbox = BOX.alloc();
  lbox.$m.setF64(lbox.$o + 16 /* low.x */, float8_min(lseg.p.x, Point.at(lseg.p, 1).x));
  lbox.$m.setF64(lbox.$o + 24 /* low.y */, float8_min(lseg.p.y, Point.at(lseg.p, 1).y));
  lbox.$m.setF64(lbox.$o /* high.x */, float8_max(lseg.p.x, Point.at(lseg.p, 1).x));
  lbox.$m.setF64(lbox.$o + 8 /* high.y */, float8_max(lseg.p.y, Point.at(lseg.p, 1).y));
  // nothing close to overlap? then not going to intersect
  if (!box_ov(lbox, box)) {
    return false;
  }
  const point = Point.alloc();
  if (result !== null) {
    box_cn(point, box, null);
    lseg_closept_point(result, lseg, point);
  }
  // an endpoint of segment is inside box? then clearly intersects
  if (box_contain_point(box, lseg.p) || box_contain_point(box, Point.at(lseg.p, 1))) {
    return true;
  }
  // pairwise check lseg intersections
  point.x = box.$m.getF64(box.$o + 16 /* low.x */);
  point.y = box.$m.getF64(box.$o + 8 /* high.y */);
  const bseg = LSEG.alloc();
  statlseg_construct(bseg, box.low, point);
  if (lseg_interpt_lseg(null, bseg, lseg)) {
    return true;
  }
  statlseg_construct(bseg, box, point);
  if (lseg_interpt_lseg(null, bseg, lseg)) {
    return true;
  }
  point.x = box.$m.getF64(box.$o /* high.x */);
  point.y = box.$m.getF64(box.$o + 24 /* low.y */);
  statlseg_construct(bseg, box.low, point);
  if (lseg_interpt_lseg(null, bseg, lseg)) {
    return true;
  }
  statlseg_construct(bseg, box, point);
  if (lseg_interpt_lseg(null, bseg, lseg)) {
    return true;
  }
  // if we dropped through, no two segs intersected
  return false;
}

export function inter_sb(fcinfo: FunctionCallInfoBaseData): Datum {
  const lseg: LSEG = DatumGetLsegP(fcinfo.args[0].value);
  const box: BOX = DatumGetBoxP(fcinfo.args[1].value);
  return BoolGetDatum(box_interpt_lseg(null, box, lseg));
}

/**
 * inter_lb()
 * Do line and box intersect?
 */
export function inter_lb(fcinfo: FunctionCallInfoBaseData): Datum {
  const line: LINE = DatumGetLineP(fcinfo.args[0].value);
  const box: BOX = DatumGetBoxP(fcinfo.args[1].value);
  const p1 = Point.alloc();
  // pairwise check lseg intersections
  p1.x = box.$m.getF64(box.$o + 16 /* low.x */);
  p1.y = box.$m.getF64(box.$o + 24 /* low.y */);
  const p2 = Point.alloc();
  p2.x = box.$m.getF64(box.$o + 16 /* low.x */);
  p2.y = box.$m.getF64(box.$o + 8 /* high.y */);
  const bseg = LSEG.alloc();
  statlseg_construct(bseg, p1, p2);
  if (lseg_interpt_line(null, bseg, line)) {
    return BoolGetDatum(true);
  }
  p1.x = box.$m.getF64(box.$o /* high.x */);
  p1.y = box.$m.getF64(box.$o + 8 /* high.y */);
  statlseg_construct(bseg, p1, p2);
  if (lseg_interpt_line(null, bseg, line)) {
    return BoolGetDatum(true);
  }
  p2.x = box.$m.getF64(box.$o /* high.x */);
  p2.y = box.$m.getF64(box.$o + 24 /* low.y */);
  statlseg_construct(bseg, p1, p2);
  if (lseg_interpt_line(null, bseg, line)) {
    return BoolGetDatum(true);
  }
  p1.x = box.$m.getF64(box.$o + 16 /* low.x */);
  p1.y = box.$m.getF64(box.$o + 24 /* low.y */);
  statlseg_construct(bseg, p1, p2);
  if (lseg_interpt_line(null, bseg, line)) {
    return BoolGetDatum(true);
  }
  // if we dropped through, no intersection
  return BoolGetDatum(false);
}

// The following routines define a data type and operator class for
// POLYGONS .... Part of which (the polygon's bounding box) is built on
// top of the BOX data type.
//
// make_bound_box - create the bounding box for the input polygon

/** Make the smallest bounding box for the given polygon. */
export function make_bound_box(poly: POLYGON): void {
  let i: number = 0;
  let x1: number = 0;
  let y1: number = 0;
  let x2: number = 0;
  let y2: number = 0;
  x1 = x2 = poly.p.x;
  y2 = y1 = poly.p.y;
  for (i = 1; i < poly.npts; i++) {
    if (float8_lt(Point.at(poly.p, i).x, x1)) {
      x1 = Point.at(poly.p, i).x;
    }
    if (float8_gt(Point.at(poly.p, i).x, x2)) {
      x2 = Point.at(poly.p, i).x;
    }
    if (float8_lt(Point.at(poly.p, i).y, y1)) {
      y1 = Point.at(poly.p, i).y;
    }
    if (float8_gt(Point.at(poly.p, i).y, y2)) {
      y2 = Point.at(poly.p, i).y;
    }
  }
  poly.$m.setF64(poly.$o + 24 /* boundbox.low.x */, x1);
  poly.$m.setF64(poly.$o + 8 /* boundbox.high.x */, x2);
  poly.$m.setF64(poly.$o + 32 /* boundbox.low.y */, y1);
  poly.$m.setF64(poly.$o + 16 /* boundbox.high.y */, y2);
}

/**
 * poly_in - read in the polygon from a string specification
 *
 *   External format:
 *       "((x0,y0),...,(xn,yn))"
 *       "x0,y0,...,xn,yn"
 *       also supports the older style "(x1,...,xn,y1,...yn)"
 */
export function poly_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  let poly: POLYGON = null;
  let npts: number = 0;
  let size: number = 0;
  let base_size: number = 0;
  const isopen = [false];
  if ((npts = pair_count(str, 44 /* ',' */)) <= 0) {
    errsave(escontext, $c, 3510, 'poly_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "polygon", str));
    return 0;
  }
  base_size = Point.$size * npts | 0;
  size = 40 /* p */ + base_size | 0;
  // Check for integer overflow
  if (Math.trunc(base_size / npts) !== Point.$size || size <= base_size) {
    errsave(escontext, $c, 3520, 'poly_in')?.(errcode(261), errmsg("too many points requested"));
    return 0;
  }
  poly = POLYGON.palloc(size); // zero any holes
  SET_VARSIZE(poly, size);
  poly.npts = npts;
  if (!path_decode(str, false, npts, poly.p, isopen, null, $("polygon"), str, escontext)) {
    fcinfo.isnull = true;
    return 0;
  }
  make_bound_box(poly);
  return PolygonPGetDatum(poly);
}

/**
 * poly_out - convert internal POLYGON representation to the
 *       character string format "((f8,f8),...,(f8,f8))"
 */
export function poly_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  return CStringGetDatum(path_encode(PATH_CLOSED, poly.npts, poly.p));
}

/**
 *   poly_recv      - converts external binary format to polygon
 *
 * External representation is int32 number of points, and the points.
 * We recompute the bounding box on read, instead of trusting it to
 * be valid.  (Checking it would take just as long, so may as well
 * omit it from external representation.)
 */
export function poly_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let poly: POLYGON = null;
  let npts: number = 0;
  let i: number = 0;
  let size: number = 0;
  npts = pq_getmsgint(buf, 4) | 0;
  if (npts <= 0 || npts >= 134217725) {
    throw ereport(21, $c, 3569, 'poly_recv')(errcode(50462850), errmsg("invalid number of points in external \"polygon\" value"));
  }
  size = 40 /* p */ + Point.$size * npts | 0;
  poly = POLYGON.palloc(size); // zero any holes
  SET_VARSIZE(poly, size);
  poly.npts = npts;
  for (i = 0; i < npts; i++) {
    Point.at(poly.p, i).x = pq_getmsgfloat8(buf);
    Point.at(poly.p, i).y = pq_getmsgfloat8(buf);
  }
  make_bound_box(poly);
  return PolygonPGetDatum(poly);
}

/** poly_send      - converts polygon to binary format */
export function poly_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  let i: number = 0;
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, poly.npts >>> 0);
  for (i = 0; i < poly.npts; i++) {
    pq_sendfloat8(buf, Point.at(poly.p, i).x);
    pq_sendfloat8(buf, Point.at(poly.p, i).y);
  }
  return pq_endtypsend(buf) ?? 0;
}

/**
 * Is polygon A strictly left of polygon B? i.e. is
 * the right most point of A left of the left most point
 * of B?
 */
export function poly_left(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  result = polya.$m.getF64(polya.$o + 8 /* boundbox.high.x */) < polyb.$m.getF64(polyb.$o + 24 /* boundbox.low.x */);
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

/**
 * Is polygon A overlapping or left of polygon B? i.e. is
 * the right most point of A at or left of the right most point
 * of B?
 */
export function poly_overleft(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  result = polya.$m.getF64(polya.$o + 8 /* boundbox.high.x */) <= polyb.$m.getF64(polyb.$o + 8 /* boundbox.high.x */);
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

/**
 * Is polygon A strictly right of polygon B? i.e. is
 * the left most point of A right of the right most point
 * of B?
 */
export function poly_right(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  result = polya.$m.getF64(polya.$o + 24 /* boundbox.low.x */) > polyb.$m.getF64(polyb.$o + 8 /* boundbox.high.x */);
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

/**
 * Is polygon A overlapping or right of polygon B? i.e. is
 * the left most point of A at or right of the left most point
 * of B?
 */
export function poly_overright(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  result = polya.$m.getF64(polya.$o + 24 /* boundbox.low.x */) >= polyb.$m.getF64(polyb.$o + 24 /* boundbox.low.x */);
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

/**
 * Is polygon A strictly below polygon B? i.e. is
 * the upper most point of A below the lower most point
 * of B?
 */
export function poly_below(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  result = polya.$m.getF64(polya.$o + 16 /* boundbox.high.y */) < polyb.$m.getF64(polyb.$o + 32 /* boundbox.low.y */);
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

/**
 * Is polygon A overlapping or below polygon B? i.e. is
 * the upper most point of A at or below the upper most point
 * of B?
 */
export function poly_overbelow(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  result = polya.$m.getF64(polya.$o + 16 /* boundbox.high.y */) <= polyb.$m.getF64(polyb.$o + 16 /* boundbox.high.y */);
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

/**
 * Is polygon A strictly above polygon B? i.e. is
 * the lower most point of A above the upper most point
 * of B?
 */
export function poly_above(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  result = polya.$m.getF64(polya.$o + 32 /* boundbox.low.y */) > polyb.$m.getF64(polyb.$o + 16 /* boundbox.high.y */);
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

/**
 * Is polygon A overlapping or above polygon B? i.e. is
 * the lower most point of A at or above the lower most point
 * of B?
 */
export function poly_overabove(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  result = polya.$m.getF64(polya.$o + 32 /* boundbox.low.y */) >= polyb.$m.getF64(polyb.$o + 32 /* boundbox.low.y */);
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

/**
 * Is polygon A the same as polygon B? i.e. are all the
 * points the same?
 * Check all points for matches in both forward and reverse
 * direction since polygons are non-directional and are
 * closed shapes.
 */
export function poly_same(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  if (polya.npts !== polyb.npts) {
    result = false;
  } else {
    result = plist_same(polya.npts, polya.p, polyb.p);
  }
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

/** Determine if polygon A overlaps polygon B */
export function poly_overlap_internal(polya: POLYGON, polyb: POLYGON): boolean {
  let result: boolean = false;
  // Quick check by bounding box
  result = box_ov(polya.boundbox, polyb.boundbox);
  // Brute-force algorithm - try to find intersected edges, if so then
  // polygons are overlapped else check is one polygon inside other or not
  // by testing single point of them.
  if (result) {
    let ia: number = 0;
    let ib: number = 0;
    const sa = LSEG.alloc();
    // Init first of polya's edge with last point
    setPlain(sa.p, Point.at(polya.p, polya.npts - 1), 16);
    result = false;
    const sb = LSEG.alloc();
    for (ia = 0; ia < polya.npts && !result; ia++) {
      // Second point of polya's edge is a current one
      setPlain(Point.at(sa.p, 1), Point.at(polya.p, ia), 16);
      // Init first of polyb's edge with last point
      setPlain(sb.p, Point.at(polyb.p, polyb.npts - 1), 16);
      for (ib = 0; ib < polyb.npts && !result; ib++) {
        setPlain(Point.at(sb.p, 1), Point.at(polyb.p, ib), 16);
        result = lseg_interpt_lseg(null, sa, sb);
        setPlain(sb.p, Point.at(sb.p, 1), 16);
      }
      // move current endpoint to the first point of next edge
      setPlain(sa.p, Point.at(sa.p, 1), 16);
    }
    if (!result) {
      result = point_inside(polya.p, polyb.npts, polyb.p) !== 0 || point_inside(polyb.p, polya.npts, polya.p) !== 0;
    }
  }
  return result;
}

export function poly_overlap(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  result = poly_overlap_internal(polya, polyb);
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

/**
 * Tests special kind of segment for in/out of polygon.
 * Special kind means:
 * - point a should be on segment s
 * - segment (a,b) should not be contained by s
 * Returns true if:
 * - segment (a,b) is collinear to s and (a,b) is in polygon
 * - segment (a,b) s not collinear to s. Note: that doesn't
 *   mean that segment is in polygon!
 */
export function touched_lseg_inside_poly(a: Point, b: Point, s: LSEG, poly: POLYGON, start: number): boolean {
  // point a is on s, b is not
  const t = LSEG.alloc();
  setPlain(t.p, a, 16);
  setPlain(Point.at(t.p, 1), b, 16);
  if (point_eq_point(a, s.p)) {
    if (lseg_contain_point(t, Point.at(s.p, 1))) {
      return lseg_inside_poly(b, Point.at(s.p, 1), poly, start);
    }
  } else if (point_eq_point(a, Point.at(s.p, 1))) {
    if (lseg_contain_point(t, s.p)) {
      return lseg_inside_poly(b, s.p, poly, start);
    }
  } else if (lseg_contain_point(t, s.p)) {
    return lseg_inside_poly(b, s.p, poly, start);
  } else if (lseg_contain_point(t, Point.at(s.p, 1))) {
    return lseg_inside_poly(b, Point.at(s.p, 1), poly, start);
  }
  return true; // may be not true, but that will check later
}

/**
 * Returns true if segment (a,b) is in polygon, option
 * start is used for optimization - function checks
 * polygon's edges starting from start
 */
export function lseg_inside_poly(a: Point, b: Point, poly: POLYGON, start: number): boolean {
  let i: number = 0;
  let res: boolean = true;
  let intersection: boolean = false;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  const t = LSEG.alloc();
  setPlain(t.p, a, 16);
  setPlain(Point.at(t.p, 1), b, 16);
  const s = LSEG.alloc();
  setPlain(s.p, Point.at(poly.p, start === 0 ? poly.npts - 1 : start - 1), 16);
  for (i = start; i < poly.npts && res; i++) {
    CHECK_FOR_INTERRUPTS();
    setPlain(Point.at(s.p, 1), Point.at(poly.p, i), 16);
    if (lseg_contain_point(s, t.p)) {
      if (lseg_contain_point(s, Point.at(t.p, 1))) {
        return true; // t is contained by s
      }
      // Y-cross
      res = touched_lseg_inside_poly(t.p, Point.at(t.p, 1), s, poly, i + 1);
    } else {
      if (lseg_contain_point(s, Point.at(t.p, 1))) {
        // Y-cross
        res = touched_lseg_inside_poly(Point.at(t.p, 1), t.p, s, poly, i + 1);
      } else {
        const interpt = Point.alloc();
        if (lseg_interpt_lseg(interpt, t, s)) {
          // segments are X-crossing, go to check each subsegment
          intersection = true;
          res = lseg_inside_poly(t.p, interpt, poly, i + 1);
          if (res) {
            res = lseg_inside_poly(Point.at(t.p, 1), interpt, poly, i + 1);
          }
        }
      }
    }
    setPlain(s.p, Point.at(s.p, 1), 16);
  }
  if (res && !intersection) {
    const p = Point.alloc();
    // if X-intersection wasn't found, then check central point of tested
    // segment. In opposite case we already check all subsegments
    p.x = float8_div(float8_pl(t.p.x, Point.at(t.p, 1).x), 2);
    p.y = float8_div(float8_pl(t.p.y, Point.at(t.p, 1).y), 2);
    res = point_inside(p, poly.npts, poly.p) !== 0;
  }
  return res;
}

/** Check whether the first polygon contains the second */
export function poly_contain_poly(contains_poly: POLYGON, contained_poly: POLYGON): boolean {
  let i: number = 0;
  // Quick check to see if contained's bounding box is contained in
  // contains' bb.
  if (!box_contain_box(contains_poly.boundbox, contained_poly.boundbox)) {
    return false;
  }
  const s = LSEG.alloc();
  setPlain(s.p, Point.at(contained_poly.p, contained_poly.npts - 1), 16);
  for (i = 0; i < contained_poly.npts; i++) {
    setPlain(Point.at(s.p, 1), Point.at(contained_poly.p, i), 16);
    if (!lseg_inside_poly(s.p, Point.at(s.p, 1), contains_poly, 0)) {
      return false;
    }
    setPlain(s.p, Point.at(s.p, 1), 16);
  }
  return true;
}

export function poly_contain(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  result = poly_contain_poly(polya, polyb);
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

/** Determine if polygon A is contained by polygon B */
export function poly_contained(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let result: boolean = false;
  // Just switch the arguments and pass it off to poly_contain
  result = poly_contain_poly(polyb, polya);
  // Avoid leaking memory for toasted inputs ... needed for rtree indexes
  if (!samePtr(polya, POLYGON.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(polya);
  }
  if (!samePtr(polyb, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(polyb);
  }
  return BoolGetDatum(result);
}

export function poly_contain_pt(fcinfo: FunctionCallInfoBaseData): Datum {
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const p: Point = DatumGetPointP(fcinfo.args[1].value);
  return BoolGetDatum(point_inside(p, poly.npts, poly.p) !== 0);
}

export function pt_contained_poly(fcinfo: FunctionCallInfoBaseData): Datum {
  const p: Point = DatumGetPointP(fcinfo.args[0].value);
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  return BoolGetDatum(point_inside(p, poly.npts, poly.p) !== 0);
}

export function poly_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const polya: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  const polyb: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  let min: number = 0; // initialize to keep compiler quiet
  let have_min: boolean = false;
  let tmp: number = 0;
  let i: number = 0;
  let j: number = 0;
  // Distance is zero if polygons overlap.  We must check this because the
  // path distance will not give the right answer if one poly is entirely
  // within the other.
  if (poly_overlap_internal(polya, polyb)) {
    return Float8GetDatum(0);
  }
  const seg1 = LSEG.alloc();
  const seg2 = LSEG.alloc();
  // When they don't overlap, the distance calculation is identical to that
  // for closed paths (i.e., we needn't care about the fact that polygons
  // include their contained areas).  See path_distance().
  for (i = 0; i < polya.npts; i++) {
    let iprev: number = 0;
    if (i > 0) {
      iprev = i - 1;
    } else {
      iprev = polya.npts - 1;
    }
    for (j = 0; j < polyb.npts; j++) {
      let jprev: number = 0;
      if (j > 0) {
        jprev = j - 1;
      } else {
        jprev = polyb.npts - 1;
      }
      statlseg_construct(seg1, Point.at(polya.p, iprev), Point.at(polya.p, i));
      statlseg_construct(seg2, Point.at(polyb.p, jprev), Point.at(polyb.p, j));
      tmp = lseg_closept_lseg(null, seg1, seg2);
      if (!have_min || float8_lt(tmp, min)) {
        min = tmp;
        have_min = true;
      }
    }
  }
  if (!have_min) {
    fcinfo.isnull = true;
    return 0;
  }
  return Float8GetDatum(min);
}

/**
 * *
 * *    Routines for 2D points.
 * *
 */
export function construct_point(fcinfo: FunctionCallInfoBaseData): Datum {
  const x: number = DatumGetFloat8(fcinfo.args[0].value);
  const y: number = DatumGetFloat8(fcinfo.args[1].value);
  let result: Point = null;
  result = Point.palloc();
  point_construct(result, x, y);
  return PointPGetDatum(result);
}

export function point_add_point(result: Point, pt1: Point, pt2: Point, escontext: Node): void {
  let x: number = 0;
  let y: number = 0;
  x = float8_pl_safe(pt1.x, pt2.x, escontext);
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return;
  }
  y = float8_pl_safe(pt1.y, pt2.y, escontext);
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return;
  }
  point_construct(result, x, y);
}

export function point_add(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: Point = DatumGetPointP(fcinfo.args[0].value);
  const p2: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: Point = null;
  result = Point.palloc();
  point_add_point(result, p1, p2, null);
  return PointPGetDatum(result);
}

export function point_sub_point(result: Point, pt1: Point, pt2: Point): void {
  point_construct(result, float8_mi(pt1.x, pt2.x), float8_mi(pt1.y, pt2.y));
}

export function point_sub(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: Point = DatumGetPointP(fcinfo.args[0].value);
  const p2: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: Point = null;
  result = Point.palloc();
  point_sub_point(result, p1, p2);
  return PointPGetDatum(result);
}

export function point_mul_point(result: Point, pt1: Point, pt2: Point): void {
  point_construct(result, float8_mi(float8_mul(pt1.x, pt2.x), float8_mul(pt1.y, pt2.y)), float8_pl(float8_mul(pt1.x, pt2.y), float8_mul(pt1.y, pt2.x)));
}

export function point_mul(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: Point = DatumGetPointP(fcinfo.args[0].value);
  const p2: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: Point = null;
  result = Point.palloc();
  point_mul_point(result, p1, p2);
  return PointPGetDatum(result);
}

export function point_div_point(result: Point, pt1: Point, pt2: Point): void {
  let div: number = 0;
  div = float8_pl(float8_mul(pt2.x, pt2.x), float8_mul(pt2.y, pt2.y));
  point_construct(result, float8_div(float8_pl(float8_mul(pt1.x, pt2.x), float8_mul(pt1.y, pt2.y)), div), float8_div(float8_mi(float8_mul(pt1.y, pt2.x), float8_mul(pt1.x, pt2.y)), div));
}

export function point_div(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: Point = DatumGetPointP(fcinfo.args[0].value);
  const p2: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: Point = null;
  result = Point.palloc();
  point_div_point(result, p1, p2);
  return PointPGetDatum(result);
}

/**
 * *
 * *    Routines for 2D boxes.
 * *
 */
export function points_box(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: Point = DatumGetPointP(fcinfo.args[0].value);
  const p2: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: BOX = null;
  result = BOX.palloc();
  box_construct(result, p1, p2);
  return BoxPGetDatum(result);
}

export function box_add(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const p: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: BOX = null;
  result = BOX.palloc();
  point_add_point(result, box, p, null);
  point_add_point(result.low, box.low, p, null);
  return BoxPGetDatum(result);
}

export function box_sub(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const p: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: BOX = null;
  result = BOX.palloc();
  point_sub_point(result, box, p);
  point_sub_point(result.low, box.low, p);
  return BoxPGetDatum(result);
}

export function box_mul(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const p: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: BOX = null;
  result = BOX.palloc();
  const high = Point.alloc();
  point_mul_point(high, box, p);
  const low = Point.alloc();
  point_mul_point(low, box.low, p);
  box_construct(result, high, low);
  return BoxPGetDatum(result);
}

export function box_div(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const p: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: BOX = null;
  result = BOX.palloc();
  const high = Point.alloc();
  point_div_point(high, box, p);
  const low = Point.alloc();
  point_div_point(low, box.low, p);
  box_construct(result, high, low);
  return BoxPGetDatum(result);
}

/** Convert point to empty box */
export function point_box(fcinfo: FunctionCallInfoBaseData): Datum {
  const pt: Point = DatumGetPointP(fcinfo.args[0].value);
  let box: BOX = null;
  box = BOX.palloc();
  box.$m.setF64(box.$o /* high.x */, pt.x);
  box.$m.setF64(box.$o + 16 /* low.x */, pt.x);
  box.$m.setF64(box.$o + 8 /* high.y */, pt.y);
  box.$m.setF64(box.$o + 24 /* low.y */, pt.y);
  return BoxPGetDatum(box);
}

/** Smallest bounding box that includes both of the given boxes */
export function boxes_bound_box(fcinfo: FunctionCallInfoBaseData): Datum {
  const box1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const box2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  let container: BOX = null;
  container = BOX.palloc();
  container.$m.setF64(container.$o /* high.x */, float8_max(box1.$m.getF64(box1.$o /* high.x */), box2.$m.getF64(box2.$o /* high.x */)));
  container.$m.setF64(container.$o + 16 /* low.x */, float8_min(box1.$m.getF64(box1.$o + 16 /* low.x */), box2.$m.getF64(box2.$o + 16 /* low.x */)));
  container.$m.setF64(container.$o + 8 /* high.y */, float8_max(box1.$m.getF64(box1.$o + 8 /* high.y */), box2.$m.getF64(box2.$o + 8 /* high.y */)));
  container.$m.setF64(container.$o + 24 /* low.y */, float8_min(box1.$m.getF64(box1.$o + 24 /* low.y */), box2.$m.getF64(box2.$o + 24 /* low.y */)));
  return BoxPGetDatum(container);
}

// *
// *    Routines for 2D paths.
// *

/**
 * path_add()
 * Concatenate two paths (only if they are both open).
 */
export function path_add(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: PATH = DatumGetPathP(fcinfo.args[0].value);
  const p2: PATH = DatumGetPathP(fcinfo.args[1].value);
  let result: PATH = null;
  let size: number = 0;
  let base_size: number = 0;
  let i: number = 0;
  if (p1.closed !== 0 || p2.closed !== 0) {
    fcinfo.isnull = true;
    return 0;
  }
  base_size = Point.$size * (p1.npts + p2.npts) | 0;
  size = 16 /* p */ + base_size | 0;
  // Check for integer overflow
  if (Math.trunc(base_size / Point.$size) !== p1.npts + p2.npts || size <= base_size) {
    throw ereport(21, $c, 4460, 'path_add')(errcode(261), errmsg("too many points requested"));
  }
  result = PATH.palloc(size);
  SET_VARSIZE(result, size);
  result.npts = p1.npts + p2.npts;
  result.closed = p1.closed;
  // prevent instability in unused pad bytes
  result.dummy = 0;
  for (i = 0; i < p1.npts; i++) {
    Point.at(result.p, i).x = Point.at(p1.p, i).x;
    Point.at(result.p, i).y = Point.at(p1.p, i).y;
  }
  for (i = 0; i < p2.npts; i++) {
    Point.at(result.p, i + p1.npts).x = Point.at(p2.p, i).x;
    Point.at(result.p, i + p1.npts).y = Point.at(p2.p, i).y;
  }
  return PathPGetDatum(result);
}

/**
 * path_add_pt()
 * Translation operators.
 */
export function path_add_pt(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathPCopy(fcinfo.args[0].value);
  const point: Point = DatumGetPointP(fcinfo.args[1].value);
  let i: number = 0;
  for (i = 0; i < path.npts; i++) {
    point_add_point(Point.at(path.p, i), Point.at(path.p, i), point, null);
  }
  return PathPGetDatum(path);
}

export function path_sub_pt(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathPCopy(fcinfo.args[0].value);
  const point: Point = DatumGetPointP(fcinfo.args[1].value);
  let i: number = 0;
  for (i = 0; i < path.npts; i++) {
    point_sub_point(Point.at(path.p, i), Point.at(path.p, i), point);
  }
  return PathPGetDatum(path);
}

/**
 * path_mul_pt()
 * Rotation and scaling operators.
 */
export function path_mul_pt(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathPCopy(fcinfo.args[0].value);
  const point: Point = DatumGetPointP(fcinfo.args[1].value);
  let i: number = 0;
  for (i = 0; i < path.npts; i++) {
    point_mul_point(Point.at(path.p, i), Point.at(path.p, i), point);
  }
  return PathPGetDatum(path);
}

export function path_div_pt(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathPCopy(fcinfo.args[0].value);
  const point: Point = DatumGetPointP(fcinfo.args[1].value);
  let i: number = 0;
  for (i = 0; i < path.npts; i++) {
    point_div_point(Point.at(path.p, i), Point.at(path.p, i), point);
  }
  return PathPGetDatum(path);
}

export function path_poly(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: PATH = DatumGetPathP(fcinfo.args[0].value);
  let poly: POLYGON = null;
  let size: number = 0;
  let i: number = 0;
  // This is not very consistent --- other similar cases return NULL ...
  if (path.closed === 0) {
    errsave(fcinfo.context, $c, 4557, 'path_poly')?.(errcode(50856066), errmsg("open path cannot be converted to polygon"));
    return 0;
  }
  // Never overflows: the old size fit in MaxAllocSize, and the new size is
  // just a small constant larger.
  size = 40 /* p */ + Point.$size * path.npts | 0;
  poly = POLYGON.palloc(size);
  SET_VARSIZE(poly, size);
  poly.npts = path.npts;
  for (i = 0; i < path.npts; i++) {
    Point.at(poly.p, i).x = Point.at(path.p, i).x;
    Point.at(poly.p, i).y = Point.at(path.p, i).y;
  }
  make_bound_box(poly);
  return PolygonPGetDatum(poly);
}

/**
 * *
 * *    Routines for 2D polygons.
 * *
 */
export function poly_npoints(fcinfo: FunctionCallInfoBaseData): Datum {
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  return Int32GetDatum(poly.npts);
}

export function poly_center(fcinfo: FunctionCallInfoBaseData): Datum {
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  let result: Point = null;
  result = Point.palloc();
  const circle = CIRCLE.alloc();
  poly_to_circle(circle, poly, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  setPlain(result, circle, 16);
  return PointPGetDatum(result);
}

export function poly_box(fcinfo: FunctionCallInfoBaseData): Datum {
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  let box: BOX = null;
  box = BOX.palloc();
  setPlain(box, poly.boundbox, 32);
  return BoxPGetDatum(box);
}

/**
 * box_poly()
 * Convert a box to a polygon.
 */
export function box_poly(fcinfo: FunctionCallInfoBaseData): Datum {
  const box: BOX = DatumGetBoxP(fcinfo.args[0].value);
  let poly: POLYGON = null;
  let size: number = 0;
  // map four corners of the box to a polygon
  size = 104;
  poly = POLYGON.palloc(size);
  SET_VARSIZE(poly, size);
  poly.npts = 4;
  poly.p.x = box.$m.getF64(box.$o + 16 /* low.x */);
  poly.p.y = box.$m.getF64(box.$o + 24 /* low.y */);
  Point.at(poly.p, 1).x = box.$m.getF64(box.$o + 16 /* low.x */);
  Point.at(poly.p, 1).y = box.$m.getF64(box.$o + 8 /* high.y */);
  Point.at(poly.p, 2).x = box.$m.getF64(box.$o /* high.x */);
  Point.at(poly.p, 2).y = box.$m.getF64(box.$o + 8 /* high.y */);
  Point.at(poly.p, 3).x = box.$m.getF64(box.$o /* high.x */);
  Point.at(poly.p, 3).y = box.$m.getF64(box.$o + 24 /* low.y */);
  box_construct(poly.boundbox, box, box.low);
  return PolygonPGetDatum(poly);
}

export function poly_path(fcinfo: FunctionCallInfoBaseData): Datum {
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  let path: PATH = null;
  let size: number = 0;
  let i: number = 0;
  // Never overflows: the old size fit in MaxAllocSize, and the new size is
  // smaller by a small constant.
  size = 16 /* p */ + Point.$size * poly.npts | 0;
  path = PATH.palloc(size);
  SET_VARSIZE(path, size);
  path.npts = poly.npts;
  path.closed = 1;
  // prevent instability in unused pad bytes
  path.dummy = 0;
  for (i = 0; i < poly.npts; i++) {
    Point.at(path.p, i).x = Point.at(poly.p, i).x;
    Point.at(path.p, i).y = Point.at(poly.p, i).y;
  }
  return PathPGetDatum(path);
}

// *
// *    Routines for circles.
// *

// Formatting and conversion routines.

/**
 * circle_in    -    convert a string to internal form.
 *
 *   External format: (center and radius of circle)
 *       "<(f8,f8),f8>"
 *       also supports quick entry style "f8,f8,f8"
 */
export function circle_in(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const circle: CIRCLE = CIRCLE.palloc();
  const s = [null] as Arr<Ptr>;
  let cp$: Mem = null, cp = 0;
  let depth: number = 0;
  s[0] = str;
  while (__ctype_b_loc()[0][s[0].$i8(0) & 0xff] & _ISspace) {
    s[0] = s[0].$add(1);
  }
  if (s[0].$i8(0) === LDELIM_C) {
    depth++, s[0] = s[0].$add(1);
  } else if (s[0].$i8(0) === LDELIM) {
    // If there are two left parens, consume the first one
    cp$ = memOf($tmp = s[0].$add(1)), cp = offOf($tmp);
    while (__ctype_b_loc()[0][cp$.i8[cp] & 0xff] & _ISspace) {
      cp++;
    }
    if (cp$.i8[cp] === LDELIM) {
      depth++, s[0] = ptrTo(cp$, cp);
    }
  }
  // pair_decode will consume parens around the pair, if any
  if (!pair_decode(s[0], refAt(circle, 0, "f64"), refAt(circle, 8, "f64"), s, $("circle"), str, escontext)) {
    fcinfo.isnull = true;
    return 0;
  }
  if (s[0].$i8(0) === DELIM) {
    s[0] = s[0].$add(1);
  }
  if (!single_decode(s[0], refAt(circle, 16, "f64"), s, $("circle"), str, escontext)) {
    fcinfo.isnull = true;
    return 0;
  }
  // We have to accept NaN.
  if (circle.radius < 0) {
    errsave(escontext, $c, 4749, 'circle_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "circle", str));
    return 0;
  }
  while (depth > 0) {
    if (s[0].$i8(0) === RDELIM || s[0].$i8(0) === RDELIM_C && depth === 1) {
      depth--;
      s[0] = s[0].$add(1);
      while (__ctype_b_loc()[0][s[0].$i8(0) & 0xff] & _ISspace) {
        s[0] = s[0].$add(1);
      }
    } else {
      errsave(escontext, $c, 4764, 'circle_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "circle", str));
      return 0;
    }
  }
  if (s[0].$i8(0) !== 0 /* \x0 */) {
    errsave(escontext, $c, 4771, 'circle_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "circle", str));
    return 0;
  }
  return CirclePGetDatum(circle);
}

/** circle_out    -    convert a circle to external form. */
export function circle_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const str = new StringInfoData();
  initStringInfo(str);
  appendStringInfoChar(str, LDELIM_C);
  appendStringInfoChar(str, LDELIM);
  pair_encode(circle.$m.getF64(circle.$o /* center.x */), circle.$m.getF64(circle.$o + 8 /* center.y */), str);
  appendStringInfoChar(str, RDELIM);
  appendStringInfoChar(str, DELIM);
  single_encode(circle.radius, str);
  appendStringInfoChar(str, RDELIM_C);
  return CStringGetDatum(str.data);
}

/** circle_recv      - converts external binary format to circle */
export function circle_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let circle: CIRCLE = null;
  circle = CIRCLE.palloc();
  circle.$m.setF64(circle.$o /* center.x */, pq_getmsgfloat8(buf));
  circle.$m.setF64(circle.$o + 8 /* center.y */, pq_getmsgfloat8(buf));
  circle.radius = pq_getmsgfloat8(buf);
  // We have to accept NaN.
  if (circle.radius < 0) {
    throw ereport(21, $c, 4818, 'circle_recv')(errcode(50462850), errmsg("invalid radius in external \"circle\" value"));
  }
  return CirclePGetDatum(circle);
}

/** circle_send      - converts circle to binary format */
export function circle_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendfloat8(buf, circle.$m.getF64(circle.$o /* center.x */));
  pq_sendfloat8(buf, circle.$m.getF64(circle.$o + 8 /* center.y */));
  pq_sendfloat8(buf, circle.radius);
  return pq_endtypsend(buf) ?? 0;
}

// Relational operators for CIRCLEs.
//   <, >, <=, >=, and == are based on circle area.

/**
 * circles identical?
 *
 * We consider NaNs values to be equal to each other to let those circles
 * to be found.
 */
export function circle_same(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum((Number.isNaN(circle1.radius) && Number.isNaN(circle2.radius) || FPeq(circle1.radius, circle2.radius)) && point_eq_point(circle1, circle2));
}

/** circle_overlap  -    does circle1 overlap circle2? */
export function circle_overlap(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPle(point_dt(circle1, circle2, null), float8_pl(circle1.radius, circle2.radius)));
}

/**
 * circle_overleft -    is the right edge of circle1 at or left of
 *               the right edge of circle2?
 */
export function circle_overleft(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPle(float8_pl(circle1.$m.getF64(circle1.$o /* center.x */), circle1.radius), float8_pl(circle2.$m.getF64(circle2.$o /* center.x */), circle2.radius)));
}

/** circle_left    -    is circle1 strictly left of circle2? */
export function circle_left(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPlt(float8_pl(circle1.$m.getF64(circle1.$o /* center.x */), circle1.radius), float8_mi(circle2.$m.getF64(circle2.$o /* center.x */), circle2.radius)));
}

/** circle_right  -    is circle1 strictly right of circle2? */
export function circle_right(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPgt(float8_mi(circle1.$m.getF64(circle1.$o /* center.x */), circle1.radius), float8_pl(circle2.$m.getF64(circle2.$o /* center.x */), circle2.radius)));
}

/**
 * circle_overright  -  is the left edge of circle1 at or right of
 *               the left edge of circle2?
 */
export function circle_overright(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPge(float8_mi(circle1.$m.getF64(circle1.$o /* center.x */), circle1.radius), float8_mi(circle2.$m.getF64(circle2.$o /* center.x */), circle2.radius)));
}

/** circle_contained    -    is circle1 contained by circle2? */
export function circle_contained(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPle(point_dt(circle1, circle2, null), float8_mi(circle2.radius, circle1.radius)));
}

/** circle_contain  -    does circle1 contain circle2? */
export function circle_contain(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPle(point_dt(circle1, circle2, null), float8_mi(circle1.radius, circle2.radius)));
}

/** circle_below    -    is circle1 strictly below circle2? */
export function circle_below(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPlt(float8_pl(circle1.$m.getF64(circle1.$o + 8 /* center.y */), circle1.radius), float8_mi(circle2.$m.getF64(circle2.$o + 8 /* center.y */), circle2.radius)));
}

/** circle_above  -    is circle1 strictly above circle2? */
export function circle_above(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPgt(float8_mi(circle1.$m.getF64(circle1.$o + 8 /* center.y */), circle1.radius), float8_pl(circle2.$m.getF64(circle2.$o + 8 /* center.y */), circle2.radius)));
}

/**
 * circle_overbelow -    is the upper edge of circle1 at or below
 *               the upper edge of circle2?
 */
export function circle_overbelow(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPle(float8_pl(circle1.$m.getF64(circle1.$o + 8 /* center.y */), circle1.radius), float8_pl(circle2.$m.getF64(circle2.$o + 8 /* center.y */), circle2.radius)));
}

/**
 * circle_overabove  -  is the lower edge of circle1 at or above
 *               the lower edge of circle2?
 */
export function circle_overabove(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPge(float8_mi(circle1.$m.getF64(circle1.$o + 8 /* center.y */), circle1.radius), float8_mi(circle2.$m.getF64(circle2.$o + 8 /* center.y */), circle2.radius)));
}

/**
 * circle_relop  -    is area(circle1) relop area(circle2), within
 *               our accuracy constraint?
 */
export function circle_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPeq(circle_ar(circle1), circle_ar(circle2)));
}

export function circle_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPne(circle_ar(circle1), circle_ar(circle2)));
}

export function circle_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPlt(circle_ar(circle1), circle_ar(circle2)));
}

export function circle_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPgt(circle_ar(circle1), circle_ar(circle2)));
}

export function circle_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPle(circle_ar(circle1), circle_ar(circle2)));
}

export function circle_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return BoolGetDatum(FPge(circle_ar(circle1), circle_ar(circle2)));
}

// "Arithmetic" operators on circles.

/**
 * circle_add_pt()
 * Translation operator.
 */
export function circle_add_pt(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const point: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: CIRCLE = null;
  result = CIRCLE.palloc();
  point_add_point(result, circle, point, null);
  result.radius = circle.radius;
  return CirclePGetDatum(result);
}

export function circle_sub_pt(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const point: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: CIRCLE = null;
  result = CIRCLE.palloc();
  point_sub_point(result, circle, point);
  result.radius = circle.radius;
  return CirclePGetDatum(result);
}

/**
 * circle_mul_pt()
 * Rotation and scaling operators.
 */
export function circle_mul_pt(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const point: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: CIRCLE = null;
  result = CIRCLE.palloc();
  point_mul_point(result, circle, point);
  result.radius = float8_mul(circle.radius, hypot(point.x, point.y));
  return CirclePGetDatum(result);
}

export function circle_div_pt(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const point: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: CIRCLE = null;
  result = CIRCLE.palloc();
  point_div_point(result, circle, point);
  result.radius = float8_div(circle.radius, hypot(point.x, point.y));
  return CirclePGetDatum(result);
}

/** circle_area    -    returns the area of the circle. */
export function circle_area(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  return Float8GetDatum(circle_ar(circle));
}

/** circle_diameter -    returns the diameter of the circle. */
export function circle_diameter(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  return Float8GetDatum(float8_mul(circle.radius, 2));
}

/** circle_radius  -    returns the radius of the circle. */
export function circle_radius(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  return Float8GetDatum(circle.radius);
}

/**
 * circle_distance -    returns the distance between
 *                 two circles.
 */
export function circle_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle1: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const circle2: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  let result: number = 0;
  result = float8_mi(point_dt(circle1, circle2, null), float8_pl(circle1.radius, circle2.radius));
  if (result < 0) {
    result = 0;
  }
  return Float8GetDatum(result);
}

export function circle_contain_pt(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const point: Point = DatumGetPointP(fcinfo.args[1].value);
  let d: number = 0;
  d = point_dt(circle, point, null);
  return BoolGetDatum(d <= circle.radius);
}

export function pt_contained_circle(fcinfo: FunctionCallInfoBaseData): Datum {
  const point: Point = DatumGetPointP(fcinfo.args[0].value);
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  let d: number = 0;
  d = point_dt(circle, point, null);
  return BoolGetDatum(d <= circle.radius);
}

/**
 * dist_pc -    returns the distance between
 *             a point and a circle.
 */
export function dist_pc(fcinfo: FunctionCallInfoBaseData): Datum {
  const point: Point = DatumGetPointP(fcinfo.args[0].value);
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  let result: number = 0;
  result = float8_mi(point_dt(point, circle, null), circle.radius);
  if (result < 0) {
    result = 0;
  }
  return Float8GetDatum(result);
}

/** Distance from a circle to a point */
export function dist_cpoint(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  const point: Point = DatumGetPointP(fcinfo.args[1].value);
  let result: number = 0;
  result = float8_mi(point_dt(point, circle, null), circle.radius);
  if (result < 0) {
    result = 0;
  }
  return Float8GetDatum(result);
}

/** circle_center  -    returns the center point of the circle. */
export function circle_center(fcinfo: FunctionCallInfoBaseData): Datum {
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  let result: Point = null;
  result = Point.palloc();
  result.x = circle.$m.getF64(circle.$o /* center.x */);
  result.y = circle.$m.getF64(circle.$o + 8 /* center.y */);
  return PointPGetDatum(result);
}

/** circle_ar    -    returns the area of the circle. */
export function circle_ar(circle: CIRCLE): number {
  return float8_mul(float8_mul(circle.radius, circle.radius), M_PI);
}

/** Conversion operators. */
export function cr_circle(fcinfo: FunctionCallInfoBaseData): Datum {
  const center: Point = DatumGetPointP(fcinfo.args[0].value);
  const radius: number = DatumGetFloat8(fcinfo.args[1].value);
  let result: CIRCLE = null;
  result = CIRCLE.palloc();
  result.$m.setF64(result.$o /* center.x */, center.x);
  result.$m.setF64(result.$o + 8 /* center.y */, center.y);
  result.radius = radius;
  return CirclePGetDatum(result);
}

export function circle_box(fcinfo: FunctionCallInfoBaseData): Datum {
  let circle: CIRCLE = null;
  let box: BOX = null;
  let delta: number = 0;
  fail: {
    circle = DatumGetCircleP(fcinfo.args[0].value);
    box = BOX.palloc();
    delta = float8_div_safe(circle.radius, sqrt(2), fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    box.$m.setF64(box.$o /* high.x */, float8_pl_safe(circle.$m.getF64(circle.$o /* center.x */), delta, fcinfo.context));
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    box.$m.setF64(box.$o + 16 /* low.x */, float8_mi_safe(circle.$m.getF64(circle.$o /* center.x */), delta, fcinfo.context));
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    box.$m.setF64(box.$o + 8 /* high.y */, float8_pl_safe(circle.$m.getF64(circle.$o + 8 /* center.y */), delta, fcinfo.context));
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    box.$m.setF64(box.$o + 24 /* low.y */, float8_mi_safe(circle.$m.getF64(circle.$o + 8 /* center.y */), delta, fcinfo.context));
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    return BoxPGetDatum(box);
  }
  fcinfo.isnull = true;
  return 0;
}

/**
 * box_circle()
 * Convert a box to a circle.
 */
export function box_circle(fcinfo: FunctionCallInfoBaseData): Datum {
  let box: BOX = null;
  let circle: CIRCLE = null;
  let x: number = 0;
  let y: number = 0;
  fail: {
    box = DatumGetBoxP(fcinfo.args[0].value);
    circle = CIRCLE.palloc();
    x = float8_pl_safe(box.$m.getF64(box.$o /* high.x */), box.$m.getF64(box.$o + 16 /* low.x */), fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    circle.$m.setF64(circle.$o /* center.x */, float8_div_safe(x, 2, fcinfo.context));
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    y = float8_pl_safe(box.$m.getF64(box.$o + 8 /* high.y */), box.$m.getF64(box.$o + 24 /* low.y */), fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    circle.$m.setF64(circle.$o + 8 /* center.y */, float8_div_safe(y, 2, fcinfo.context));
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    circle.radius = point_dt(circle, box, fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      break fail;
    }
    return CirclePGetDatum(circle);
  }
  fcinfo.isnull = true;
  return 0;
}

export function circle_poly_internal(npts: number, circle: CIRCLE, fcinfo: FunctionCallInfoBaseData): POLYGON {
  let poly: POLYGON = null;
  let base_size: number = 0;
  let size: number = 0;
  let i: number = 0;
  let angle: number = 0;
  let anglestep: number = 0;
  if (fabs(circle.radius) <= 0.000001) {
    errsave(fcinfo.context, $c, 5398, 'circle_poly_internal')?.(errcode(1088), errmsg("cannot convert circle with radius zero to polygon"));
    return null;
  }
  if (npts < 2) {
    errsave(fcinfo.context, $c, 5403, 'circle_poly_internal')?.(errcode(50856066), errmsg("must request at least 2 points"));
    return null;
  }
  base_size = Point.$size * npts | 0;
  size = 40 /* p */ + base_size | 0;
  // Check for integer overflow
  if (Math.trunc(base_size / npts) !== Point.$size || size <= base_size) {
    errsave(fcinfo.context, $c, 5412, 'circle_poly_internal')?.(errcode(261), errmsg("too many points requested"));
    return null;
  }
  poly = POLYGON.palloc(size); // zero any holes
  SET_VARSIZE(poly, size);
  poly.npts = npts;
  anglestep = float8_div(2 * M_PI, npts);
  for (i = 0; i < npts; i++) {
    let temp: number = 0;
    angle = float8_mul_safe(anglestep, i, fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      return null;
    }
    temp = float8_mul_safe(circle.radius, cos(angle), fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      return null;
    }
    Point.at(poly.p, i).x = float8_mi_safe(circle.$m.getF64(circle.$o /* center.x */), temp, fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      return null;
    }
    temp = float8_mul_safe(circle.radius, sin(angle), fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      return null;
    }
    Point.at(poly.p, i).y = float8_pl_safe(circle.$m.getF64(circle.$o + 8 /* center.y */), temp, fcinfo.context);
    if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
      return null;
    }
  }
  make_bound_box(poly);
  return poly;
}

export function circle_poly(fcinfo: FunctionCallInfoBaseData): Datum {
  const npts: number = DatumGetInt32(fcinfo.args[0].value);
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  return PolygonPGetDatum(circle_poly_internal(npts, circle, fcinfo));
}

/** convert circle to 12-vertex polygon */
export function circle_to_poly(fcinfo: FunctionCallInfoBaseData): Datum {
  const npts: number = 12;
  const circle: CIRCLE = DatumGetCircleP(fcinfo.args[0].value);
  return PolygonPGetDatum(circle_poly_internal(npts, circle, fcinfo));
}

/**
 * Convert polygon to circle
 *
 * The result must be preallocated.
 *
 * XXX This algorithm should use weighted means of line segments
 * rather than straight average values of points - tgl 97/01/21.
 */
export function poly_to_circle(result: CIRCLE, poly: POLYGON, escontext: Node): void {
  let i: number = 0;
  let x: number = 0;
  result.$m.setF64(result.$o /* center.x */, 0);
  result.$m.setF64(result.$o + 8 /* center.y */, 0);
  result.radius = 0;
  for (i = 0; i < poly.npts; i++) {
    point_add_point(result, result, Point.at(poly.p, i), escontext);
    if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
      return;
    }
  }
  result.$m.setF64(result.$o /* center.x */, float8_div_safe(result.$m.getF64(result.$o /* center.x */), poly.npts, escontext));
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return;
  }
  result.$m.setF64(result.$o + 8 /* center.y */, float8_div_safe(result.$m.getF64(result.$o + 8 /* center.y */), poly.npts, escontext));
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return;
  }
  for (i = 0; i < poly.npts; i++) {
    x = point_dt(Point.at(poly.p, i), result, escontext);
    if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
      return;
    }
    result.radius = float8_pl_safe(result.radius, x, escontext);
    if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
      return;
    }
  }
  result.radius = float8_div_safe(result.radius, poly.npts, escontext);
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return;
  }
}

export function poly_circle(fcinfo: FunctionCallInfoBaseData): Datum {
  const poly: POLYGON = DatumGetPolygonP(fcinfo.args[0].value);
  let result: CIRCLE = null;
  result = CIRCLE.palloc();
  poly_to_circle(result, poly, fcinfo.context);
  if (fcinfo.context !== null && fcinfo.context.type === T_ErrorSaveContext && (fcinfo.context as any as ErrorSaveContext).error_occurred) {
    fcinfo.isnull = true;
    return 0;
  }
  return CirclePGetDatum(result);
}

// *
// *    Private routines for multiple types.
// *

/**
 * Test to see if the point is inside the polygon, returns 1/0, or 2 if
 * the point is on the polygon.
 * Code adapted but not copied from integer-based routines in WN: A
 * Server for the HTTP
 * version 1.15.1, file wn/image.c
 * http://hopf.math.northwestern.edu/index.html
 * Description of algorithm:  http://www.linuxjournal.com/article/2197
 *                http://www.linuxjournal.com/article/2029
 */
export function point_inside(p: Point, npts: number, plist: Point): number {
  let x0: number = 0;
  let y0: number = 0;
  let prev_x: number = 0;
  let prev_y: number = 0;
  let i: number = 0;
  let x: number = 0;
  let y: number = 0;
  let cross: number = 0;
  let total_cross: number = 0;
  // compute first polygon point relative to single point
  x0 = float8_mi(plist.x, p.x);
  y0 = float8_mi(plist.y, p.y);
  prev_x = x0;
  prev_y = y0;
  // loop over polygon points and aggregate total_cross
  for (i = 1; i < npts; i++) {
    // compute next polygon point relative to single point
    x = float8_mi(Point.at(plist, i).x, p.x);
    y = float8_mi(Point.at(plist, i).y, p.y);
    // compute previous to current point crossing
    if ((cross = lseg_crossing(x, y, prev_x, prev_y)) === POINT_ON_POLYGON) {
      return 2;
    }
    total_cross += cross;
    prev_x = x;
    prev_y = y;
  }
  // now do the first point
  if ((cross = lseg_crossing(x0, y0, prev_x, prev_y)) === POINT_ON_POLYGON) {
    return 2;
  }
  total_cross += cross;
  if (total_cross !== 0) {
    return 1;
  }
  return 0;
}

/**
 * lseg_crossing()
 * Returns +/-2 if line segment crosses the positive X-axis in a +/- direction.
 * Returns +/-1 if one point is on the positive X-axis.
 * Returns 0 if both points are on the positive X-axis, or there is no crossing.
 * Returns POINT_ON_POLYGON if the segment contains (0,0).
 * Wow, that is one confusing API, but it is used above, and when summed,
 * can tell is if a point is in a polygon.
 */
export function lseg_crossing(x: number, y: number, prev_x: number, prev_y: number): number {
  let z: number = 0;
  let y_sign: number = 0;
  if (fabs(y) <= 0.000001) {
    // y == 0, on X axis
    if (fabs(x) <= 0.000001) {
      // (x,y) is (0,0)?
      return POINT_ON_POLYGON;
    } else if (FPgt(x, 0)) {
      // x > 0
      if (fabs(prev_y) <= 0.000001) {
        // y and prev_y are zero
        // prev_x > 0?
        return FPgt(prev_x, 0) ? 0 : POINT_ON_POLYGON;
      }
      return FPlt(prev_y, 0) ? 1 : -1;
    } else {
      // x < 0, x not on positive X axis
      if (fabs(prev_y) <= 0.000001) {
        // prev_x < 0?
        return FPlt(prev_x, 0) ? 0 : POINT_ON_POLYGON;
      }
      return 0;
    }
  } else {
    // y != 0
    // compute y crossing direction from previous point
    y_sign = FPgt(y, 0) ? 1 : -1;
    if (fabs(prev_y) <= 0.000001) {
      // previous point was on X axis, so new point is either off or on
      return FPlt(prev_x, 0) ? 0 : y_sign;
    } else if (y_sign < 0 && FPlt(prev_y, 0) || y_sign > 0 && FPgt(prev_y, 0)) {
      // both above or below X axis
      return 0; // same sign
    } else {
      // y and prev_y cross X-axis
      if (FPge(x, 0) && FPgt(prev_x, 0)) {
        // both non-negative so cross positive X-axis
        return 2 * y_sign;
      }
      if (FPlt(x, 0) && FPle(prev_x, 0)) {
        // both non-positive so do not cross positive X-axis
        return 0;
      }
      // x and y cross axes, see URL above point_inside()
      z = float8_mi(float8_mul(float8_mi(x, prev_x), y), float8_mul(float8_mi(y, prev_y), x));
      if (fabs(z) <= 0.000001) {
        return POINT_ON_POLYGON;
      }
      if (y_sign < 0 && FPlt(z, 0) || y_sign > 0 && FPgt(z, 0)) {
        return 0;
      }
      return 2 * y_sign;
    }
  }
}

export function plist_same(npts: number, p1: Point, p2: Point): boolean {
  let i: number = 0;
  let ii: number = 0;
  let j: number = 0;
  // find match for first point
  for (i = 0; i < npts; i++) {
    if (point_eq_point(Point.at(p2, i), p1)) {
      // match found? then look forward through remaining points
      for (ii = 1, j = i + 1; ii < npts; ii++, j++) {
        if (j >= npts) {
          j = 0;
        }
        if (!point_eq_point(Point.at(p2, j), Point.at(p1, ii))) {
          break;
        }
      }
      if (ii === npts) {
        return true;
      }
      // match not found forwards? then look backwards
      for (ii = 1, j = i - 1; ii < npts; ii++, j--) {
        if (j < 0) {
          j = npts - 1;
        }
        if (!point_eq_point(Point.at(p2, j), Point.at(p1, ii))) {
          break;
        }
      }
      if (ii === npts) {
        return true;
      }
    }
  }
  return false;
}
