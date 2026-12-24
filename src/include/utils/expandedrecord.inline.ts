import { expanded_record_fetch_field } from '../../backend/utils/adt/expandedrecord.ts';
import { EOHPGetRODatum, EOHPGetRWDatum } from './expandeddatum.inline.ts';
import { ER_FLAG_DVALUES_VALID } from './expandedrecord.ts';
import { Arr, Datum } from '../../runtime/c.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { ExpandedRecordHeader } from './expandedrecord.ts';

/** fmgr functions and macros for expanded record objects */
export function ExpandedRecordGetDatum(erh: ExpandedRecordHeader): Datum {
  return EOHPGetRWDatum(erh);
}

export function ExpandedRecordGetRODatum(erh: ExpandedRecordHeader): Datum {
  return EOHPGetRODatum(erh);
}

/** Get the tupdesc for the expanded record's actual type */
export function expanded_record_get_tupdesc(erh: ExpandedRecordHeader): TupleDescData {
  return erh.er_tupdesc;
}

/** Get value of record field */
export function expanded_record_get_field(erh: ExpandedRecordHeader, fnumber: number, isnull: Arr<boolean>): Datum {
  if ((erh.flags & ER_FLAG_DVALUES_VALID) !== 0 && (fnumber > 0 && fnumber <= erh.nfields)) {
    isnull[0] = erh.dnulls[fnumber - 1];
    return erh.dvalues[fnumber - 1];
  } else {
    return expanded_record_fetch_field(erh, fnumber, isnull);
  }
}
