import { pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { RangeType } from './rangetypes.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';

/** fmgr functions for range type objects */
export function DatumGetRangeTypeP(X: Datum): RangeType {
  return RangeType.of(pg_detoast_datum(DatumGetPointer(X)));
}

export function RangeTypePGetDatum(X: RangeType): Datum {
  return X ?? 0;
}
