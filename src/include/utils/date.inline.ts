import { TimeTzADT } from './date.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetInt64, DatumGetPointer, Int32GetDatum, Int64GetDatum } from '../../runtime/datum.ts';
import type { DateADT, TimeADT } from './date.ts';

/**
 * Functions for fmgr-callable functions.
 *
 * For TimeADT, we make use of the same support routines as for int64.
 * Therefore TimeADT is pass-by-reference if and only if int64 is!
 */
export function DatumGetDateADT(X: Datum): DateADT {
  return DatumGetInt32(X);
}

export function DatumGetTimeADT(X: Datum): TimeADT {
  return DatumGetInt64(X);
}

export function DatumGetTimeTzADTP(X: Datum): TimeTzADT {
  return TimeTzADT.of(DatumGetPointer(X));
}

export function DateADTGetDatum(X: DateADT): Datum {
  return Int32GetDatum(X);
}

export function TimeADTGetDatum(X: TimeADT): Datum {
  return Int64GetDatum(X);
}

export function TimeTzADTPGetDatum(X: TimeTzADT): Datum {
  return X ?? 0;
}
