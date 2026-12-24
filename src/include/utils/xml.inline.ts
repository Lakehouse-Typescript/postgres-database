import { pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { Datum, Ptr } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';

export function DatumGetXmlP(X: Datum): Ptr {
  return pg_detoast_datum(DatumGetPointer(X));
}
