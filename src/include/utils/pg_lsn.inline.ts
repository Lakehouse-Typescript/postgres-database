import { Datum } from '../../runtime/c.ts';
import { DatumGetInt64, Int64GetDatum } from '../../runtime/datum.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';

export function DatumGetLSN(X: Datum): XLogRecPtr {
  return Number(BigInt.asUintN(64, DatumGetInt64(X)));
}

export function LSNGetDatum(X: XLogRecPtr): Datum {
  return Int64GetDatum(BigInt(X));
}
