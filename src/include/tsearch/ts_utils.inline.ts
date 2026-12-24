import { Datum } from '../../runtime/c.ts';
import { DatumGetInt64, Int64GetDatum } from '../../runtime/datum.ts';
import type { TSQuerySign } from './ts_utils.ts';

export function TSQuerySignGetDatum(X: TSQuerySign): Datum {
  return Int64GetDatum(BigInt.asIntN(64, X));
}

export function DatumGetTSQuerySign(X: Datum): TSQuerySign {
  return BigInt.asUintN(64, DatumGetInt64(X));
}
