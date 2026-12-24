// spgproc.c
//   Common supporting procedures for SP-GiST opclasses.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/spgist/spgproc.c
import { point_distance } from '../../utils/adt/geo_ops.ts';
import { DirectFunctionCall2Coll } from '../../utils/fmgr/fmgr.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { get_float8_nan } from '../../../include/utils/float.inline.ts';
import { BOX } from '../../../include/utils/geo_decls.ts';
import { DatumGetBoxP, DatumGetPointP, PointPGetDatum } from '../../../include/utils/geo_decls.inline.ts';
import { Arr, Datum, numbers, setPlain, sizeof } from '../../../runtime/c.ts';
import { DatumGetFloat8 } from '../../../runtime/datum.ts';
import { hypot } from '../../../runtime/libc.ts';
import type { Point } from '../../../include/utils/geo_decls.ts';

/** Point-box distance in the assumption that box is aligned by axis */
export function point_box_distance(point: Point, box: BOX): number {
  let dx: number = 0;
  let dy: number = 0;
  if (Number.isNaN(point.x) || Number.isNaN(box.$m.getF64(box.$o + 16 /* low.x */)) || Number.isNaN(point.y) || Number.isNaN(box.$m.getF64(box.$o + 24 /* low.y */))) {
    return get_float8_nan();
  }
  if (point.x < box.$m.getF64(box.$o + 16 /* low.x */)) {
    dx = box.$m.getF64(box.$o + 16 /* low.x */) - point.x;
  } else if (point.x > box.$m.getF64(box.$o /* high.x */)) {
    dx = point.x - box.$m.getF64(box.$o /* high.x */);
  } else {
    dx = 0;
  }
  if (point.y < box.$m.getF64(box.$o + 24 /* low.y */)) {
    dy = box.$m.getF64(box.$o + 24 /* low.y */) - point.y;
  } else if (point.y > box.$m.getF64(box.$o + 8 /* high.y */)) {
    dy = point.y - box.$m.getF64(box.$o + 8 /* high.y */);
  } else {
    dy = 0;
  }
  return hypot(dx, dy);
}

/**
 * Returns distances from given key to array of ordering scan keys.  Leaf key
 * is expected to be point, non-leaf key is expected to be box.  Scan key
 * arguments are expected to be points.
 */
export function spg_key_orderbys_distances(key: Datum, isLeaf: boolean, orderbys: ScanKeyData, norderbys: number): Arr<number> {
  let sk_num: number = 0;
  const distances: Arr<number> = numbers(Float64Array, norderbys);
  let distance$: Arr<number> = distances, distance = 0;
  for (sk_num = 0; sk_num < norderbys; ++sk_num, orderbys = ScanKeyData.at(orderbys, 1), ++distance) {
    const point: Point = DatumGetPointP(orderbys.sk_argument);
    distance$[distance] = isLeaf ? DatumGetFloat8(DirectFunctionCall2Coll(point_distance, 0, PointPGetDatum(point), PointPGetDatum(DatumGetPointP(key)))) : point_box_distance(point, DatumGetBoxP(key));
  }
  return distances;
}

export function box_copy(orig: BOX): BOX {
  const result: BOX = BOX.palloc();
  setPlain(result, orig, 32);
  return result;
}
