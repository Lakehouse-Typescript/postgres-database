// backend_progress.c
//
// Command progress reporting infrastructure.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// src/backend/utils/activity/backend_progress.c
import { ParallelWorkerNumber } from '../../access/transam/parallel.ts';
import { pq_beginmessage, pq_endmessage } from '../../libpq/pqformat.ts';
import { MyBEEntry, pgstat_track_activities } from './backend_status.ts';
import { CritSectionCount, set_CritSectionCount } from '../init/globals.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint32, pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { PqMsg_Progress } from '../../../include/libpq/protocol.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { PROGRESS_COMMAND_INVALID } from '../../../include/utils/backend_progress.ts';
import { Arr, fillAs } from '../../../runtime/c.ts';
import { pg_write_barrier } from '../../../runtime/process.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ProgressCommandType } from '../../../include/utils/backend_progress.ts';
import type { PgBackendStatus } from '../../../include/utils/backend_status.ts';

/**
 * pgstat_progress_start_command() -
 *
 * Set st_progress_command (and st_progress_command_target) in own backend
 * entry.  Also, zero-initialize st_progress_param array.
 */
export function pgstat_progress_start_command(cmdtype: ProgressCommandType, relid: Oid): void {
  const beentry: PgBackendStatus = MyBEEntry;
  if (beentry === null || !pgstat_track_activities) {
    return;
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  beentry.st_progress_command = cmdtype;
  beentry.st_progress_command_target = relid;
  fillAs(beentry.st_progress_param, "i64", 0, 160);
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * pgstat_progress_update_param() -
 *
 * Update index'th member in st_progress_param[] of own backend entry.
 */
export function pgstat_progress_update_param(index: number, val: bigint): void {
  const beentry: PgBackendStatus = MyBEEntry;
  if (beentry === null || !pgstat_track_activities) {
    return;
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  beentry.st_progress_param$put(index, val);
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * pgstat_progress_incr_param() -
 *
 * Increment index'th member in st_progress_param[] of own backend entry.
 */
export function pgstat_progress_incr_param(index: number, incr: bigint): void {
  const beentry: PgBackendStatus = MyBEEntry;
  if (beentry === null || !pgstat_track_activities) {
    return;
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  beentry.st_progress_param$put(index, BigInt.asIntN(64, beentry.st_progress_param$at(index) + incr));
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * pgstat_progress_parallel_incr_param() -
 *
 * A variant of pgstat_progress_incr_param to allow a worker to poke at
 * a leader to do an incremental progress update.
 */
let pgstat_progress_parallel_incr_param$progress_message: StringInfoData = new StringInfoData();

export function pgstat_progress_parallel_incr_param(index: number, incr: bigint): void {
  // Parallel workers notify a leader through a PqMsg_Progress message to
  // update progress, passing the progress index and incremented value.
  // Leaders can just call pgstat_progress_incr_param directly.
  if (ParallelWorkerNumber >= 0) {
    pq_beginmessage(pgstat_progress_parallel_incr_param$progress_message, PqMsg_Progress);
    pq_sendint32(pgstat_progress_parallel_incr_param$progress_message, index >>> 0);
    pq_sendint64(pgstat_progress_parallel_incr_param$progress_message, BigInt.asUintN(64, incr));
    pq_endmessage(pgstat_progress_parallel_incr_param$progress_message);
  } else {
    pgstat_progress_incr_param(index, incr);
  }
}

/**
 * pgstat_progress_update_multi_param() -
 *
 * Update multiple members in st_progress_param[] of own backend entry.
 * This is atomic; readers won't see intermediate states.
 */
export function pgstat_progress_update_multi_param(nparam: number, index: Arr<number>, val: Arr<bigint>): void {
  const beentry: PgBackendStatus = MyBEEntry;
  let i: number = 0;
  if (beentry === null || !pgstat_track_activities || nparam === 0) {
    return;
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  for (i = 0; i < nparam; ++i) {
    beentry.st_progress_param$put(index[i], val[i]);
  }
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * pgstat_progress_end_command() -
 *
 * Reset st_progress_command (and st_progress_command_target) in own backend
 * entry.  This signals the end of the command.
 */
export function pgstat_progress_end_command(): void {
  const beentry: PgBackendStatus = MyBEEntry;
  if (beentry === null || !pgstat_track_activities) {
    return;
  }
  if (beentry.st_progress_command === PROGRESS_COMMAND_INVALID) {
    return;
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  beentry.st_changecount++;
  pg_write_barrier();
  beentry.st_progress_command = PROGRESS_COMMAND_INVALID;
  beentry.st_progress_command_target = InvalidOid;
  pg_write_barrier();
  beentry.st_changecount++;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}
