import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';

export const MinSizeOfXactRunningXacts = 24;
export const NUM_RECOVERY_CONFLICT_REASONS = 8;
export const SUBXIDS_IN_ARRAY: number = 0;
export const SUBXIDS_MISSING: number = 1;
export const SUBXIDS_IN_SUBTRANS: number = 2;

/** Recovery conflict reasons */

export const RECOVERY_CONFLICT_DATABASE: number = 0;
export const RECOVERY_CONFLICT_TABLESPACE: number = 1;
export const RECOVERY_CONFLICT_LOCK: number = 2;
export const RECOVERY_CONFLICT_SNAPSHOT: number = 3;
export const RECOVERY_CONFLICT_LOGICALSLOT: number = 4;
export const RECOVERY_CONFLICT_BUFFERPIN: number = 5;
export const RECOVERY_CONFLICT_STARTUP_DEADLOCK: number = 6;
export const RECOVERY_CONFLICT_BUFFERPIN_DEADLOCK: number = 7;
export type subxids_array_status = number;
export type RecoveryConflictReason = number;

export class RunningTransactionsData extends Struct {
  /** # of xact ids in xids[] */
  xcnt: number = 0;
  /** # of subxact ids in xids[] */
  subxcnt: number = 0;
  subxid_status: subxids_array_status = 0;
  /** xid from TransamVariables->nextXid */
  nextXid: TransactionId = 0;
  /** *not* oldestXmin */
  oldestRunningXid: TransactionId = 0;
  oldestDatabaseRunningXid: TransactionId = 0;
  /** so we can set xmax */
  latestCompletedXid: TransactionId = 0;
  /** array of (sub)xids still running */
  xids: Arr<TransactionId> = null;
  $copy(s: any): void { this.xcnt = s.xcnt; this.subxcnt = s.subxcnt; this.subxid_status = s.subxid_status; this.nextXid = s.nextXid; this.oldestRunningXid = s.oldestRunningXid; this.oldestDatabaseRunningXid = s.oldestDatabaseRunningXid; this.latestCompletedXid = s.latestCompletedXid; this.xids = s.xids; }
  $clear(): void { this.xcnt = 0; this.subxcnt = 0; this.subxid_status = 0; this.nextXid = 0; this.oldestRunningXid = 0; this.oldestDatabaseRunningXid = 0; this.latestCompletedXid = 0; this.xids = null; }
  static at(p: RunningTransactionsData, i: number): RunningTransactionsData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["xcnt", 0, "i32", 0], ["subxcnt", 4, "i32", 0], ["subxid_status", 8, "e32", 0], ["nextXid", 12, "u32", 0], ["oldestRunningXid", 16, "u32", 0], ["oldestDatabaseRunningXid", 20, "u32", 0], ["latestCompletedXid", 24, "u32", 0], ["xids", 32, "ptr", 0]];
}
