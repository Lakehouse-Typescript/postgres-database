// waitfuncs.c
//   Functions for SQL access to syntheses of multiple contention types.
//
// Copyright (c) 2002-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/adt/waitfuncs.c
import { BackendPidGetProc } from '../../storage/ipc/procarray.ts';
import { GetSafeSnapshotBlockingPids } from '../../storage/lmgr/predicate.ts';
import { pgstat_get_wait_event_type } from '../activity/wait_event.ts';
import { array_contains_nulls } from './arrayfuncs.ts';
import { ArrayGetNItems } from './arrayutils.ts';
import { pg_blocking_pids } from './lockfuncs.ts';
import { DirectFunctionCall1Coll, pg_detoast_datum } from '../fmgr/fmgr.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { $, Arr, Datum, Ptr, alignDown, arrAt, refAt } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetPointer, Int32GetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';

/** For error reports. */
const $c = 'waitfuncs.c';

/**
 * pg_isolation_test_session_is_blocked - support function for isolationtester
 *
 * Check if specified PID is blocked by any of the PIDs listed in the second
 * argument.  Currently, this looks for blocking caused by waiting for
 * injection points, heavyweight locks, or safe snapshots.  We ignore blockage
 * caused by PIDs not directly under the isolationtester's control, eg
 * autovacuum.
 *
 * This is an undocumented function intended for use by the isolation tester,
 * and may change in future releases as required for testing purposes.
 */
export function pg_isolation_test_session_is_blocked(fcinfo: FunctionCallInfoBaseData): Datum {
  const blocked_pid: number = DatumGetInt32(fcinfo.args[0].value);
  const interesting_pids_a: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  let proc: PGPROC = null;
  let wait_event_type: Ptr = null;
  let blocking_pids_a: ArrayType = null;
  let interesting_pids: Arr<number> = null;
  let blocking_pids: Arr<number> = null;
  let num_interesting_pids: number = 0;
  let num_blocking_pids: number = 0;
  const dummy = [0];
  let i: number = 0;
  let j: number = 0;
  // Check if blocked_pid is in an injection point.
  proc = BackendPidGetProc(blocked_pid);
  if (proc === null) {
    return BoolGetDatum(false); // session gone: definitely unblocked
  }
  wait_event_type = pgstat_get_wait_event_type(refAt(proc, 856, "u32")[0]);
  if (wait_event_type !== null && strcmp($("InjectionPoint"), wait_event_type) === 0) {
    return BoolGetDatum(true);
  }
  // Validate the passed-in array
  if (array_contains_nulls(interesting_pids_a)) {
    throw elog(21, $c, 66, 'pg_isolation_test_session_is_blocked')("array must not contain nulls");
  }
  interesting_pids = arrAt(interesting_pids_a.$add(interesting_pids_a.dataoffset !== 0 ? interesting_pids_a.dataoffset : alignDown(ArrayType.$size + 8 * interesting_pids_a.ndim + 7, 8)), "i32");
  num_interesting_pids = ArrayGetNItems(interesting_pids_a.ndim, arrAt(interesting_pids_a.$add(ArrayType.$size), "i32"));
  // Get the PIDs of all sessions blocking the given session's attempt to
  // acquire heavyweight locks.
  blocking_pids_a = ArrayType.of(pg_detoast_datum(DatumGetPointer(DirectFunctionCall1Coll(pg_blocking_pids, 0, Int32GetDatum(blocked_pid)))));
  blocking_pids = arrAt(blocking_pids_a.$add(blocking_pids_a.dataoffset !== 0 ? blocking_pids_a.dataoffset : alignDown(ArrayType.$size + 8 * blocking_pids_a.ndim + 7, 8)), "i32");
  num_blocking_pids = ArrayGetNItems(blocking_pids_a.ndim, arrAt(blocking_pids_a.$add(ArrayType.$size), "i32"));
  // Check if any of these are in the list of interesting PIDs, that being
  // the sessions that the isolation tester is running.  We don't use
  // "arrayoverlaps" here, because it would lead to cache lookups and one of
  // our goals is to run quickly with debug_discard_caches > 0.  We expect
  // blocking_pids to be usually empty and otherwise a very small number in
  // isolation tester cases, so make that the outer loop of a naive search
  // for a match.
  for (i = 0; i < num_blocking_pids; i++) {
    for (j = 0; j < num_interesting_pids; j++) {
      if (blocking_pids[i] === interesting_pids[j]) {
        return BoolGetDatum(true);
      }
    }
  }
  // Check if blocked_pid is waiting for a safe snapshot.  We could in
  // theory check the resulting array of blocker PIDs against the
  // interesting PIDs list, but since there is no danger of autovacuum
  // blocking GetSafeSnapshot there seems to be no point in expending cycles
  // on allocating a buffer and searching for overlap; so it's presently
  // sufficient for the isolation tester's purposes to use a single element
  // buffer and check if the number of safe snapshot blockers is non-zero.
  if (GetSafeSnapshotBlockingPids(blocked_pid, dummy, 1) > 0) {
    return BoolGetDatum(true);
  }
  return BoolGetDatum(false);
}
