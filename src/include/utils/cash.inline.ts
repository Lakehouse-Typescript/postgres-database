import { Datum } from '../../runtime/c.ts';
import { DatumGetInt64, Int64GetDatum } from '../../runtime/datum.ts';
import type { Cash } from './cash.ts';

/** Cash is pass-by-reference if and only if int64 is */
export function DatumGetCash(X: Datum): Cash {
  return DatumGetInt64(X);
}

export function CashGetDatum(X: Cash): Datum {
  return Int64GetDatum(X);
}
