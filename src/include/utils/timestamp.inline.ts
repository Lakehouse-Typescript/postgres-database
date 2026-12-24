import { Interval } from '../datatype/timestamp.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetInt64, DatumGetPointer, Int64GetDatum } from '../../runtime/datum.ts';
import type { Timestamp, TimestampTz } from '../datatype/timestamp.ts';

/**
 * Functions for fmgr-callable functions.
 *
 * For Timestamp, we make use of the same support routines as for int64.
 * Therefore Timestamp is pass-by-reference if and only if int64 is!
 */
export function DatumGetTimestamp(X: Datum): Timestamp {
  return DatumGetInt64(X);
}

export function DatumGetTimestampTz(X: Datum): TimestampTz {
  return DatumGetInt64(X);
}

export function DatumGetIntervalP(X: Datum): Interval {
  return Interval.of(DatumGetPointer(X));
}

export function TimestampGetDatum(X: Timestamp): Datum {
  return Int64GetDatum(X);
}

export function TimestampTzGetDatum(X: TimestampTz): Datum {
  return Int64GetDatum(X);
}

export function IntervalPGetDatum(X: Interval): Datum {
  return X ?? 0;
}

/** Helper for simple subtraction between two timestamps */
export function TimestampDifferenceMicroseconds(start_time: TimestampTz, stop_time: TimestampTz): bigint {
  if (start_time >= stop_time) {
    return 0n;
  }
  return BigInt.asUintN(64, BigInt.asUintN(64, stop_time) - BigInt.asUintN(64, start_time));
}
