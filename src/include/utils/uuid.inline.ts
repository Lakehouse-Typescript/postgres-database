import { pg_uuid_t } from './uuid.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';

/** fmgr interface macros */
export function UUIDPGetDatum(X: pg_uuid_t): Datum {
  return X ?? 0;
}

export function DatumGetUUIDP(X: Datum): pg_uuid_t {
  return pg_uuid_t.of(DatumGetPointer(X));
}
