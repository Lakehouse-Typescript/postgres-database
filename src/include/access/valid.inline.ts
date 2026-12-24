import { FunctionCall2Coll } from '../../backend/utils/fmgr/fmgr.ts';
import { heap_getattr } from './htup_details.inline.ts';
import { SK_ISNULL, ScanKeyData } from './skey.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetBool } from '../../runtime/datum.ts';
import type { HeapTupleData } from './htup.ts';
import type { TupleDescData } from './tupdesc.ts';

/**
 *   HeapKeyTest
 *
 *   Test a heap tuple to see if it satisfies a scan key.
 */
export function HeapKeyTest(tuple: HeapTupleData, tupdesc: TupleDescData, nkeys: number, keys: ScanKeyData): boolean {
  let cur_nkeys: number = nkeys;
  let cur_key: ScanKeyData = keys;
  for (; cur_nkeys--; cur_key = ScanKeyData.at(cur_key, 1)) {
    let atp: Datum = 0;
    const isnull = [false];
    let test: Datum = 0;
    if (cur_key.sk_flags & SK_ISNULL) {
      return false;
    }
    atp = heap_getattr(tuple, cur_key.sk_attno, tupdesc, isnull);
    if (isnull[0]) {
      return false;
    }
    test = FunctionCall2Coll(cur_key.sk_func, cur_key.sk_collation, atp, cur_key.sk_argument);
    if (!DatumGetBool(test)) {
      return false;
    }
  }
  return true;
}
