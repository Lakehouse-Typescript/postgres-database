import { pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { MultirangeType } from './multirangetypes.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';

/** fmgr functions for multirange type objects */
export function DatumGetMultirangeTypeP(X: Datum): MultirangeType {
  return MultirangeType.of(pg_detoast_datum(DatumGetPointer(X)));
}

export function MultirangeTypePGetDatum(X: MultirangeType): Datum {
  return X ?? 0;
}
