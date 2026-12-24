import { NumericData } from '../../backend/utils/adt/numeric.ts';
import { pg_detoast_datum, pg_detoast_datum_copy } from '../../backend/utils/fmgr/fmgr.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';

export function DatumGetNumeric(X: Datum): NumericData {
  return NumericData.of(pg_detoast_datum(DatumGetPointer(X)));
}

export function DatumGetNumericCopy(X: Datum): NumericData {
  return NumericData.of(pg_detoast_datum_copy(DatumGetPointer(X)));
}

export function NumericGetDatum(X: NumericData): Datum {
  return X ?? 0;
}
