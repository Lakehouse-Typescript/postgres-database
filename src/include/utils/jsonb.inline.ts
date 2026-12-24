import { pg_detoast_datum, pg_detoast_datum_copy } from '../../backend/utils/fmgr/fmgr.ts';
import { Jsonb } from './jsonb.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';

/** Convenience macros */
export function DatumGetJsonbP(d: Datum): Jsonb {
  return Jsonb.of(pg_detoast_datum(DatumGetPointer(d)));
}

export function DatumGetJsonbPCopy(d: Datum): Jsonb {
  return Jsonb.of(pg_detoast_datum_copy(DatumGetPointer(d)));
}

export function JsonbPGetDatum(p: Jsonb): Datum {
  return p ?? 0;
}
