import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';

export const XLOG_INCLUDE_ORIGIN = 1;
export const XLOG_MARK_UNIMPORTANT = 2;
export const CHECKPOINT_CAUSE_XLOG = 128;
export const CHECKPOINT_FORCE = 8;
export const CHECKPOINT_END_OF_RECOVERY = 2;
export const CHECKPOINT_FAST = 4;
export const CHECKPOINT_WAIT = 32;
export const CHECKPOINT_IS_SHUTDOWN = 1;
export const CHECKPOINT_CAUSE_TIME = 256;
export const CHECKPOINT_FLUSH_UNLOGGED = 16;
export const CHECKPOINT_REQUESTED = 64;
export const WAL_COMPRESSION_ON = 3;

/** WAL levels */

export const WAL_LEVEL_MINIMAL: number = 0;
export const WAL_LEVEL_REPLICA: number = 1;
export const WAL_LEVEL_LOGICAL: number = 2;

/** Archive modes */

export type ArchiveMode = number;
export const ARCHIVE_MODE_OFF: number = 0;
export const ARCHIVE_MODE_ON: number = 1;
export const ARCHIVE_MODE_ALWAYS: number = 2;

/** Compression algorithms for WAL */

export const WAL_COMPRESSION_NONE: number = 0;
export const WAL_COMPRESSION_PGLZ: number = 1;
export const WAL_COMPRESSION_LZ4: number = 2;
export const WAL_COMPRESSION_ZSTD: number = 3;

/** Sync methods */

export type WalSyncMethod = number;
export const WAL_SYNC_METHOD_FSYNC: number = 0;
export const WAL_SYNC_METHOD_FDATASYNC: number = 1;
export const WAL_SYNC_METHOD_OPEN: number = 2;
export const WAL_SYNC_METHOD_FSYNC_WRITETHROUGH: number = 3;
export const WAL_SYNC_METHOD_OPEN_DSYNC: number = 4;

/**
 * Session-level status of base backups
 *
 * This is used in parallel with the shared memory status to control parallel
 * execution of base backup functions for a given session, be it a backend
 * dedicated to replication or a normal backend connected to a database. The
 * update of the session-level status happens at the same time as the shared
 * memory counters to keep a consistent global and local state of the backups
 * running.
 */

export const SESSION_BACKUP_NONE: number = 0;
export const SESSION_BACKUP_RUNNING: number = 1;

/** Recovery states */

export const RECOVERY_STATE_CRASH: number = 0;
export const RECOVERY_STATE_ARCHIVE: number = 1;
export const RECOVERY_STATE_DONE: number = 2;

/** GetWALAvailability return codes */

export const WALAVAIL_INVALID_LSN: number = 0;
export const WALAVAIL_RESERVED: number = 1;
export const WALAVAIL_EXTENDED: number = 2;
export const WALAVAIL_UNRESERVED: number = 3;
export const WALAVAIL_REMOVED: number = 4;
export type SessionBackupState = number;
export type RecoveryState = number;
export type WalLevel = number;
export type WALAvailability = number;
export type WalCompression = number;

/** Checkpoint statistics */
export class CheckpointStatsData extends Struct {
  /** start of checkpoint */
  ckpt_start_t: TimestampTz = 0n;
  /** start of flushing buffers */
  ckpt_write_t: TimestampTz = 0n;
  /** start of fsyncs */
  ckpt_sync_t: TimestampTz = 0n;
  /** end of fsyncs */
  ckpt_sync_end_t: TimestampTz = 0n;
  /** end of checkpoint */
  ckpt_end_t: TimestampTz = 0n;
  /** # of buffers written */
  ckpt_bufs_written: number = 0;
  /** # of SLRU buffers written */
  ckpt_slru_written: number = 0;
  /** # of new xlog segments created */
  ckpt_segs_added: number = 0;
  /** # of xlog segments deleted */
  ckpt_segs_removed: number = 0;
  /** # of xlog segments recycled */
  ckpt_segs_recycled: number = 0;
  /** # of relations synced */
  ckpt_sync_rels: number = 0;
  /** Longest sync for one relation */
  ckpt_longest_sync: bigint = 0n;
  ckpt_agg_sync_time: bigint = 0n;
  $copy(s: any): void { this.ckpt_start_t = s.ckpt_start_t; this.ckpt_write_t = s.ckpt_write_t; this.ckpt_sync_t = s.ckpt_sync_t; this.ckpt_sync_end_t = s.ckpt_sync_end_t; this.ckpt_end_t = s.ckpt_end_t; this.ckpt_bufs_written = s.ckpt_bufs_written; this.ckpt_slru_written = s.ckpt_slru_written; this.ckpt_segs_added = s.ckpt_segs_added; this.ckpt_segs_removed = s.ckpt_segs_removed; this.ckpt_segs_recycled = s.ckpt_segs_recycled; this.ckpt_sync_rels = s.ckpt_sync_rels; this.ckpt_longest_sync = s.ckpt_longest_sync; this.ckpt_agg_sync_time = s.ckpt_agg_sync_time; }
  $clear(): void { this.ckpt_start_t = 0n; this.ckpt_write_t = 0n; this.ckpt_sync_t = 0n; this.ckpt_sync_end_t = 0n; this.ckpt_end_t = 0n; this.ckpt_bufs_written = 0; this.ckpt_slru_written = 0; this.ckpt_segs_added = 0; this.ckpt_segs_removed = 0; this.ckpt_segs_recycled = 0; this.ckpt_sync_rels = 0; this.ckpt_longest_sync = 0n; this.ckpt_agg_sync_time = 0n; }
  static at(p: CheckpointStatsData, i: number): CheckpointStatsData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["ckpt_start_t", 0, "i64", 0], ["ckpt_write_t", 8, "i64", 0], ["ckpt_sync_t", 16, "i64", 0], ["ckpt_sync_end_t", 24, "i64", 0], ["ckpt_end_t", 32, "i64", 0], ["ckpt_bufs_written", 40, "i32", 0], ["ckpt_slru_written", 44, "i32", 0], ["ckpt_segs_added", 48, "i32", 0], ["ckpt_segs_removed", 52, "i32", 0], ["ckpt_segs_recycled", 56, "i32", 0], ["ckpt_sync_rels", 60, "i32", 0], ["ckpt_longest_sync", 64, "u64", 0], ["ckpt_agg_sync_time", 72, "u64", 0]];
}
