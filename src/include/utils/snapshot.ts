import { pairingheap_node } from '../lib/pairingheap.ts';
import { Arr, Layout, Struct, elemAt, owned } from '../../runtime/c.ts';
import type { GlobalVisState } from '../../backend/storage/ipc/procarray.ts';
import type { CommandId, TransactionId } from '../c.ts';

/**
 * The different snapshot types.  We use SnapshotData structures to represent
 * both "regular" (MVCC) snapshots and "special" snapshots that have non-MVCC
 * semantics.  The specific semantics of a snapshot are encoded by its type.
 *
 * The behaviour of each type of snapshot should be documented alongside its
 * enum value, best in terms that are not specific to an individual table AM.
 *
 * The reason the snapshot type rather than a callback as it used to be is
 * that that allows to use the same snapshot for different table AMs without
 * having one callback per AM.
 */

export const SNAPSHOT_MVCC: number = 0;
export const SNAPSHOT_SELF: number = 1;
export const SNAPSHOT_ANY: number = 2;
export const SNAPSHOT_TOAST: number = 3;
export const SNAPSHOT_DIRTY: number = 4;
export const SNAPSHOT_HISTORIC_MVCC: number = 5;
export const SNAPSHOT_NON_VACUUMABLE: number = 6;
export type SnapshotType = number;

/**
 * Struct representing all kind of possible snapshots.
 *
 * There are several different kinds of snapshots:
 * * Normal MVCC snapshots
 * * MVCC snapshots taken during recovery (in Hot-Standby mode)
 * * Historic MVCC snapshots used during logical decoding
 * * snapshots passed to HeapTupleSatisfiesDirty()
 * * snapshots passed to HeapTupleSatisfiesNonVacuumable()
 * * snapshots used for SatisfiesAny, Toast, Self where no members are
 *  accessed.
 *
 * TODO: It's probably a good idea to split this struct using a NodeTag
 * similar to how parser and executor nodes are handled, with one type for
 * each different kind of snapshot to avoid overloading the meaning of
 * individual fields.
 */
export class SnapshotData extends Struct {
  /** type of snapshot */
  snapshot_type: SnapshotType = 0;
  /** all XID < xmin are visible to me */
  xmin: TransactionId = 0;
  /** all XID >= xmax are invisible to me */
  xmax: TransactionId = 0;
  xip: Arr<TransactionId> = null;
  /** # of xact ids in xip[] */
  xcnt: number = 0;
  subxip: Arr<TransactionId> = null;
  /** # of xact ids in subxip[] */
  subxcnt: number = 0;
  /** has the subxip array overflowed? */
  suboverflowed: boolean = false;
  /** recovery-shaped snapshot? */
  takenDuringRecovery: boolean = false;
  /** false if it's a static snapshot */
  copied: boolean = false;
  /** in my xact, CID < curcid are visible */
  curcid: CommandId = 0;
  speculativeToken: number = 0;
  vistest: GlobalVisState = null;
  /** refcount on ActiveSnapshot stack */
  active_count: number = 0;
  /** refcount on RegisteredSnapshots */
  regd_count: number = 0;
  /** link in the RegisteredSnapshots heap */
  ph_node: pairingheap_node = owned(new pairingheap_node(), this);
  snapXactCompletionCount: bigint = 0n;
  $copy(s: any): void { this.snapshot_type = s.snapshot_type; this.xmin = s.xmin; this.xmax = s.xmax; this.xip = s.xip; this.xcnt = s.xcnt; this.subxip = s.subxip; this.subxcnt = s.subxcnt; this.suboverflowed = s.suboverflowed; this.takenDuringRecovery = s.takenDuringRecovery; this.copied = s.copied; this.curcid = s.curcid; this.speculativeToken = s.speculativeToken; this.vistest = s.vistest; this.active_count = s.active_count; this.regd_count = s.regd_count; this.ph_node.$set(s.ph_node); this.snapXactCompletionCount = s.snapXactCompletionCount; }
  $clear(): void { this.snapshot_type = 0; this.xmin = 0; this.xmax = 0; this.xip = null; this.xcnt = 0; this.subxip = null; this.subxcnt = 0; this.suboverflowed = false; this.takenDuringRecovery = false; this.copied = false; this.curcid = 0; this.speculativeToken = 0; this.vistest = null; this.active_count = 0; this.regd_count = 0; this.ph_node.$zero(); this.snapXactCompletionCount = 0n; }
  static at(p: SnapshotData, i: number): SnapshotData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["snapshot_type", 0, "e32", 0], ["xmin", 4, "u32", 0], ["xmax", 8, "u32", 0], ["xip", 16, "ptr", 0], ["xcnt", 24, "u32", 0], ["subxip", 32, "ptr", 0], ["subxcnt", 40, "i32", 0], ["suboverflowed", 44, "bool", 0], ["takenDuringRecovery", 45, "bool", 0], ["copied", 46, "bool", 0], ["curcid", 48, "u32", 0], ["speculativeToken", 52, "u32", 0], ["vistest", 56, "ptr", 0], ["active_count", 64, "u32", 0], ["regd_count", 68, "u32", 0], ["ph_node", 72, "obj", 0, () => pairingheap_node], ["snapXactCompletionCount", 96, "u64", 0]];
}
