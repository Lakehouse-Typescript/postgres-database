import { pg_detoast_datum, pg_detoast_datum_copy } from '../../backend/utils/fmgr/fmgr.ts';
import { JsonPath } from './jsonpath.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';

export function DatumGetJsonPathP(d: Datum): JsonPath {
  return JsonPath.of(pg_detoast_datum(DatumGetPointer(d)));
}

export function DatumGetJsonPathPCopy(d: Datum): JsonPath {
  return JsonPath.of(pg_detoast_datum_copy(DatumGetPointer(d)));
}
