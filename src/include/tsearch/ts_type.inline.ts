import { pg_detoast_datum, pg_detoast_datum_copy } from '../../backend/utils/fmgr/fmgr.ts';
import { TSQueryData, TSVectorData } from './ts_type.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';

export function DatumGetTSVector(X: Datum): TSVectorData {
  return TSVectorData.of(pg_detoast_datum(DatumGetPointer(X)));
}

export function DatumGetTSVectorCopy(X: Datum): TSVectorData {
  return TSVectorData.of(pg_detoast_datum_copy(DatumGetPointer(X)));
}

export function TSVectorGetDatum(X: TSVectorData): Datum {
  return X ?? 0;
}

export function DatumGetTSQuery(X: Datum): TSQueryData {
  return TSQueryData.of(DatumGetPointer(X));
}

export function DatumGetTSQueryCopy(X: Datum): TSQueryData {
  return TSQueryData.of(pg_detoast_datum_copy(DatumGetPointer(X)));
}

export function TSQueryGetDatum(X: TSQueryData): Datum {
  return X ?? 0;
}
