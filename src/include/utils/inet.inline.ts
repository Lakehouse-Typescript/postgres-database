import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { inet, macaddr, macaddr8 } from './inet.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';

/** fmgr interface macros */
export function DatumGetInetPP(X: Datum): inet {
  return inet.of(pg_detoast_datum_packed(DatumGetPointer(X)));
}

export function InetPGetDatum(X: inet): Datum {
  return X ?? 0;
}

/** macaddr is a fixed-length pass-by-reference datatype */
export function DatumGetMacaddrP(X: Datum): macaddr {
  return macaddr.of(DatumGetPointer(X));
}

export function MacaddrPGetDatum(X: macaddr): Datum {
  return X ?? 0;
}

/** macaddr8 is a fixed-length pass-by-reference datatype */
export function DatumGetMacaddr8P(X: Datum): macaddr8 {
  return macaddr8.of(DatumGetPointer(X));
}

export function Macaddr8PGetDatum(X: macaddr8): Datum {
  return X ?? 0;
}
