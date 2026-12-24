import { Layout, Struct, elemAt } from '../../runtime/c.ts';

/** Result codes for XLogReadBufferForRedo[Extended] */

export const BLK_NEEDS_REDO: number = 0;
export const BLK_DONE: number = 1;
export const BLK_RESTORED: number = 2;
export const BLK_NOTFOUND: number = 3;

/**
 * Like InRecovery, standbyState is only valid in the startup process.
 * In all other processes it will have the value STANDBY_DISABLED (so
 * InHotStandby will read as false).
 *
 * In DISABLED state, we're performing crash recovery or hot standby was
 * disabled in postgresql.conf.
 *
 * In INITIALIZED state, we've run InitRecoveryTransactionEnvironment, but
 * we haven't yet processed a RUNNING_XACTS or shutdown-checkpoint WAL record
 * to initialize our primary-transaction tracking system.
 *
 * When the transaction tracking is initialized, we enter the SNAPSHOT_PENDING
 * state. The tracked information might still be incomplete, so we can't allow
 * connections yet, but redo functions must update the in-memory state when
 * appropriate.
 *
 * In SNAPSHOT_READY mode, we have full knowledge of transactions that are
 * (or were) running on the primary at the current WAL location. Snapshots
 * can be taken, and read-only queries can be run.
 */

export const STANDBY_DISABLED: number = 0;
export const STANDBY_INITIALIZED: number = 1;
export const STANDBY_SNAPSHOT_PENDING: number = 2;
export const STANDBY_SNAPSHOT_READY: number = 3;
export type XLogRedoAction = number;
export type HotStandbyState = number;

/** Private data of the read_local_xlog_page_no_wait callback. */
export class ReadLocalXLogPageNoWaitPrivate extends Struct {
  /** true, when end of WAL is reached */
  end_of_wal: boolean = false;
  $copy(s: any): void { this.end_of_wal = s.end_of_wal; }
  $clear(): void { this.end_of_wal = false; }
  static at(p: ReadLocalXLogPageNoWaitPrivate, i: number): ReadLocalXLogPageNoWaitPrivate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1;
  static $layout: Layout = [["end_of_wal", 0, "bool", 0]];
}
