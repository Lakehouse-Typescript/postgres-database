import { FunctionCall2Coll } from '../../backend/utils/fmgr/fmgr.ts';
import { GIN_CAT_NORM_KEY } from './ginblock.ts';
import { pg_cmp_u64 } from '../common/int.inline.ts';
import { ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumberNoCheck } from '../storage/itemptr.inline.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetInt32 } from '../../runtime/datum.ts';
import type { GinState } from './gin_private.ts';
import type { GinNullCategory } from './ginblock.ts';
import type { ItemPointerData } from '../storage/itemptr.ts';
import type { OffsetNumber } from '../storage/off.ts';

/**
 * Merging the results of several gin scans compares item pointers a lot,
 * so we want this to be inlined.
 */
export function ginCompareItemPointers(a: ItemPointerData, b: ItemPointerData): number {
  const ia: bigint = BigInt.asUintN(64, BigInt(ItemPointerGetBlockNumberNoCheck(a)) << 32n) | BigInt(ItemPointerGetOffsetNumberNoCheck(a));
  const ib: bigint = BigInt.asUintN(64, BigInt(ItemPointerGetBlockNumberNoCheck(b)) << 32n) | BigInt(ItemPointerGetOffsetNumberNoCheck(b));
  return pg_cmp_u64(ia, ib);
}

/** Compare two keys of the same index column */
export function ginCompareEntries(ginstate: GinState, attnum: OffsetNumber, a: Datum, categorya: GinNullCategory, b: Datum, categoryb: GinNullCategory): number {
  if (categorya !== categoryb) {
    return categorya < categoryb ? -1 : 1;
  }
  if (categorya !== GIN_CAT_NORM_KEY) {
    return 0;
  }
  return DatumGetInt32(FunctionCall2Coll(ginstate.compareFn[attnum - 1], ginstate.supportCollation[attnum - 1], a, b));
}

/** Compare two keys of possibly different index columns */
export function ginCompareAttEntries(ginstate: GinState, attnuma: OffsetNumber, a: Datum, categorya: GinNullCategory, attnumb: OffsetNumber, b: Datum, categoryb: GinNullCategory): number {
  if (attnuma !== attnumb) {
    return attnuma < attnumb ? -1 : 1;
  }
  return ginCompareEntries(ginstate, attnuma, a, categorya, b, categoryb);
}
