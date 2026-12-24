import { RS_INVAL_NONE } from './slot.ts';
import { refAt } from '../../runtime/c.ts';
import { spinOff, spinOn } from '../../runtime/process.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { ReplicationSlot } from './slot.ts';

/** Set slot's inactive_since property unless it was previously invalidated. */
export function ReplicationSlotSetInactiveSince(s: ReplicationSlot, ts: TimestampTz, acquire_lock: boolean): void {
  if (acquire_lock) {
    spinOn(s.$m, s.$o);
  }
  if (s.$m.getI32(s.$o + 112 /* data.invalidated */) === RS_INVAL_NONE) {
    s.inactive_since = ts;
  }
  if (acquire_lock) {
    spinOff(s.$m, s.$o);
  }
}
