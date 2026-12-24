// basebackup_progress.c
//   Basebackup sink implementing progress tracking, including but not
//   limited to command progress reporting.
//
// This should be used even if the PROGRESS option to the replication
// command BASE_BACKUP is not specified. Without that option, we won't
// have tallied up the size of the files that are going to need to be
// backed up, but we can still report to the command progress reporting
// facility how much data we've processed.
//
// Moreover, we also use this as a convenient place to update certain
// fields of the bbsink_state. That work is accurately described as
// keeping track of our progress, but it's not just for introspection.
// We need those fields to be updated properly in order for base backups
// to work.
//
// This particular basebackup sink requires extra callbacks that most base
// backup sinks don't. Rather than cramming those into the interface, we just
// have a few extra functions here that basebackup.c can call. (We could put
// the logic directly into that file as it's fairly simple, but it seems
// cleaner to have everything related to progress reporting in one place.)
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/backup/basebackup_progress.c
import { bbsink_forward_archive_contents, bbsink_forward_begin_archive, bbsink_forward_begin_backup, bbsink_forward_begin_manifest, bbsink_forward_cleanup, bbsink_forward_end_archive, bbsink_forward_end_backup, bbsink_forward_end_manifest, bbsink_forward_manifest_contents } from './basebackup_sink.ts';
import { pgstat_progress_end_command, pgstat_progress_start_command, pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../utils/activity/backend_progress.ts';
import { bbsink, bbsink_ops } from '../../include/backup/basebackup_sink.ts';
import { PROGRESS_BASEBACKUP_BACKUP_STREAMED, PROGRESS_BASEBACKUP_BACKUP_TOTAL, PROGRESS_BASEBACKUP_BACKUP_TYPE, PROGRESS_BASEBACKUP_BACKUP_TYPE_FULL, PROGRESS_BASEBACKUP_BACKUP_TYPE_INCREMENTAL, PROGRESS_BASEBACKUP_PHASE, PROGRESS_BASEBACKUP_PHASE_ESTIMATE_BACKUP_SIZE, PROGRESS_BASEBACKUP_PHASE_STREAM_BACKUP, PROGRESS_BASEBACKUP_PHASE_TRANSFER_WAL, PROGRESS_BASEBACKUP_PHASE_WAIT_CHECKPOINT, PROGRESS_BASEBACKUP_PHASE_WAIT_WAL_ARCHIVE, PROGRESS_BASEBACKUP_TBLSPC_STREAMED, PROGRESS_BASEBACKUP_TBLSPC_TOTAL } from '../../include/commands/progress.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { PROGRESS_COMMAND_BASEBACKUP } from '../../include/utils/backend_progress.ts';
import { Arr, struct } from '../../runtime/c.ts';
import type { bbsink_state } from '../../include/backup/basebackup_sink.ts';

export const bbsink_progress_ops: bbsink_ops = struct(bbsink_ops, { begin_backup: bbsink_progress_begin_backup, begin_archive: bbsink_forward_begin_archive, archive_contents: bbsink_progress_archive_contents, end_archive: bbsink_progress_end_archive, begin_manifest: bbsink_forward_begin_manifest, manifest_contents: bbsink_forward_manifest_contents, end_manifest: bbsink_forward_end_manifest, end_backup: bbsink_forward_end_backup, cleanup: bbsink_progress_cleanup });

/**
 * Create a new basebackup sink that performs progress tracking functions and
 * forwards data to a successor sink.
 */
export function bbsink_progress_new(next: bbsink, estimate_backup_size: boolean, incremental: boolean): bbsink {
  let sink: bbsink = null;
  sink = new bbsink();
  sink.bbs_ops$[0] = bbsink_progress_ops;
  sink.bbs_next = next;
  // Report that a base backup is in progress, and set the total size of the
  // backup to -1, which will get translated to NULL. If we're estimating
  // the backup size, we'll insert the real estimate when we have it. Also,
  // the backup type is set.
  pgstat_progress_start_command(PROGRESS_COMMAND_BASEBACKUP, InvalidOid);
  pgstat_progress_update_param(PROGRESS_BASEBACKUP_BACKUP_TOTAL, -1n);
  pgstat_progress_update_param(PROGRESS_BASEBACKUP_BACKUP_TYPE, BigInt(incremental ? PROGRESS_BASEBACKUP_BACKUP_TYPE_INCREMENTAL : PROGRESS_BASEBACKUP_BACKUP_TYPE_FULL));
  return sink;
}

/** Progress reporting at start of backup. */
export function bbsink_progress_begin_backup(sink: bbsink): void {
  const val = new BigInt64Array(3);
  // Report that we are now streaming database files as a base backup. Also
  // advertise the number of tablespaces, and, if known, the estimated total
  // backup size.
  val[0] = 3n;
  if (sink.bbs_state.bytes_total_is_valid) {
    val[1] = BigInt.asIntN(64, sink.bbs_state.bytes_total);
  } else {
    val[1] = -1n;
  }
  val[2] = BigInt(list_length(sink.bbs_state.tablespaces));
  const index = new Int32Array([PROGRESS_BASEBACKUP_PHASE, PROGRESS_BASEBACKUP_BACKUP_TOTAL, PROGRESS_BASEBACKUP_TBLSPC_TOTAL]);
  pgstat_progress_update_multi_param(3, index, val);
  // Delegate to next sink.
  bbsink_forward_begin_backup(sink);
}

/** End-of archive progress reporting. */
export function bbsink_progress_end_archive(sink: bbsink): void {
  // We expect one archive per tablespace, so reaching the end of an archive
  // also means reaching the end of a tablespace. (Some day we might have a
  // reason to decouple these concepts.)
  //
  // If WAL is included in the backup, we'll mark the last tablespace
  // complete before the last archive is complete, so we need a guard here
  // to ensure that the number of tablespaces streamed doesn't exceed the
  // total.
  if (sink.bbs_state.tablespace_num < list_length(sink.bbs_state.tablespaces)) {
    pgstat_progress_update_param(PROGRESS_BASEBACKUP_TBLSPC_STREAMED, BigInt(sink.bbs_state.tablespace_num + 1));
  }
  // Delegate to next sink.
  bbsink_forward_end_archive(sink);
  // This is a convenient place to update the bbsink_state's notion of which
  // is the current tablespace. Note that the bbsink_state object is shared
  // across all bbsink objects involved, but we're the outermost one and
  // this is the very last thing we do.
  sink.bbs_state.tablespace_num++;
}

/**
 * Handle progress tracking for new archive contents.
 *
 * Increment the counter for the amount of data already streamed
 * by the given number of bytes, and update the progress report for
 * pg_stat_progress_basebackup.
 */
export function bbsink_progress_archive_contents(sink: bbsink, len: number): void {
  const state_: bbsink_state = sink.bbs_state;
  let nparam: number = 0;
  // First update bbsink_state with # of bytes done.
  state_.bytes_done = BigInt.asUintN(64, state_.bytes_done + BigInt(len));
  // Now forward to next sink.
  bbsink_forward_archive_contents(sink, len);
  const val = new BigInt64Array(2);
  // Prepare to set # of bytes done for command progress reporting.
  val[nparam++] = BigInt.asIntN(64, state_.bytes_done);
  // We may also want to update # of total bytes, to avoid overflowing past
  // 100% or the full size. This may make the total size number change as we
  // approach the end of the backup (the estimate will always be wrong if
  // WAL is included), but that's better than having the done column be
  // bigger than the total.
  if (state_.bytes_total_is_valid && state_.bytes_done > state_.bytes_total) {
    val[nparam++] = BigInt.asIntN(64, state_.bytes_done);
  }
  const index = new Int32Array([PROGRESS_BASEBACKUP_BACKUP_STREAMED, PROGRESS_BASEBACKUP_BACKUP_TOTAL]);
  pgstat_progress_update_multi_param(nparam, index, val);
}

/** Clean up progress reporting. */
export function bbsink_progress_cleanup(sink: bbsink): void {
  pgstat_progress_end_command();
  bbsink_forward_cleanup(sink);
}

/** Advertise that we are waiting for the start-of-backup checkpoint. */
export function basebackup_progress_wait_checkpoint(): void {
  pgstat_progress_update_param(PROGRESS_BASEBACKUP_PHASE, 1n);
}

/** Advertise that we are estimating the backup size. */
export function basebackup_progress_estimate_backup_size(): void {
  pgstat_progress_update_param(PROGRESS_BASEBACKUP_PHASE, 2n);
}

/** Advertise that we are waiting for WAL archiving at end-of-backup. */
export function basebackup_progress_wait_wal_archive(state_: bbsink_state): void {
  const val = new BigInt64Array(2);
  // We report having finished all tablespaces at this point, even if the
  // archive for the main tablespace is still open, because what's going to
  // be added is WAL files, not files that are really from the main
  // tablespace.
  val[0] = 4n;
  val[1] = BigInt(list_length(state_.tablespaces));
  const index = new Int32Array([PROGRESS_BASEBACKUP_PHASE, PROGRESS_BASEBACKUP_TBLSPC_STREAMED]);
  pgstat_progress_update_multi_param(2, index, val);
}

/** Advertise that we are transferring WAL files into the final archive. */
export function basebackup_progress_transfer_wal(): void {
  pgstat_progress_update_param(PROGRESS_BASEBACKUP_PHASE, 5n);
}
