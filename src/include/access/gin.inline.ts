import { Datum, toInt8 } from '../../runtime/c.ts';
import type { GinTernaryValue } from './gin.ts';

export function DatumGetGinTernaryValue(X: Datum): GinTernaryValue {
  return toInt8(X);
}

export function GinTernaryValueGetDatum(X: GinTernaryValue): Datum {
  return X;
}
