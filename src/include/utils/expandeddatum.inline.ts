import { Datum } from '../../runtime/c.ts';
import type { ExpandedObjectHeader } from './expandeddatum.ts';

export function EOHPGetRWDatum(eohptr: ExpandedObjectHeader): Datum {
  return eohptr.eoh_rw_ptr ?? 0;
}

export function EOHPGetRODatum(eohptr: ExpandedObjectHeader): Datum {
  return eohptr.eoh_ro_ptr ?? 0;
}
