import { pg_detoast_datum, pg_detoast_datum_copy } from '../../backend/utils/fmgr/fmgr.ts';
import { BOX, CIRCLE, EPSILON, LINE, LSEG, PATH, POLYGON, Point } from './geo_decls.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import { fabs } from '../../runtime/libc.ts';

export function FPeq(A: number, B: number): boolean {
  return A === B || fabs(A - B) <= EPSILON;
}

export function FPne(A: number, B: number): boolean {
  return A !== B && fabs(A - B) > EPSILON;
}

export function FPlt(A: number, B: number): boolean {
  return A + EPSILON < B;
}

export function FPle(A: number, B: number): boolean {
  return A <= B + EPSILON;
}

export function FPgt(A: number, B: number): boolean {
  return A > B + EPSILON;
}

export function FPge(A: number, B: number): boolean {
  return A + EPSILON >= B;
}

export function DatumGetPointP(X: Datum): Point {
  return Point.of(DatumGetPointer(X));
}

export function PointPGetDatum(X: Point): Datum {
  return X ?? 0;
}

export function DatumGetLsegP(X: Datum): LSEG {
  return LSEG.of(DatumGetPointer(X));
}

export function LsegPGetDatum(X: LSEG): Datum {
  return X ?? 0;
}

export function DatumGetPathP(X: Datum): PATH {
  return PATH.of(pg_detoast_datum(DatumGetPointer(X)));
}

export function DatumGetPathPCopy(X: Datum): PATH {
  return PATH.of(pg_detoast_datum_copy(DatumGetPointer(X)));
}

export function PathPGetDatum(X: PATH): Datum {
  return X ?? 0;
}

export function DatumGetLineP(X: Datum): LINE {
  return LINE.of(DatumGetPointer(X));
}

export function LinePGetDatum(X: LINE): Datum {
  return X ?? 0;
}

export function DatumGetBoxP(X: Datum): BOX {
  return BOX.of(DatumGetPointer(X));
}

export function BoxPGetDatum(X: BOX): Datum {
  return X ?? 0;
}

export function DatumGetPolygonP(X: Datum): POLYGON {
  return POLYGON.of(pg_detoast_datum(DatumGetPointer(X)));
}

export function PolygonPGetDatum(X: POLYGON): Datum {
  return X ?? 0;
}

export function DatumGetCircleP(X: Datum): CIRCLE {
  return CIRCLE.of(DatumGetPointer(X));
}

export function CirclePGetDatum(X: CIRCLE): Datum {
  return X ?? 0;
}
