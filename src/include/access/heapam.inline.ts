import { XLH_FREEZE_XVAC, XLH_INVALID_XVAC } from './heapam_xlog.ts';
import { HeapTupleHeaderSetXmax, HeapTupleHeaderSetXvac } from './htup_details.inline.ts';
import { FrozenTransactionId, InvalidTransactionId } from './transam.ts';
import type { HeapTupleFreeze } from './heapam.ts';
import type { HeapTupleHeaderData } from './htup_details.ts';

/**
 * heap_execute_freeze_tuple
 *   Execute the prepared freezing of a tuple with caller's freeze plan.
 *
 * Caller is responsible for ensuring that no other backend can access the
 * storage underlying this tuple, either by holding an exclusive lock on the
 * buffer containing it (which is what lazy VACUUM does), or by having it be
 * in private storage (which is what CLUSTER and friends do).
 */
export function heap_execute_freeze_tuple(tuple: HeapTupleHeaderData, frz: HeapTupleFreeze): void {
  HeapTupleHeaderSetXmax(tuple, frz.xmax);
  if (frz.frzflags & XLH_FREEZE_XVAC) {
    HeapTupleHeaderSetXvac(tuple, FrozenTransactionId);
  }
  if (frz.frzflags & XLH_INVALID_XVAC) {
    HeapTupleHeaderSetXvac(tuple, InvalidTransactionId);
  }
  tuple.t_infomask = frz.t_infomask;
  tuple.t_infomask2 = frz.t_infomask2;
}
