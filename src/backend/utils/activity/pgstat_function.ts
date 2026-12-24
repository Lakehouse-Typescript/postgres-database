// pgstat_function.c
//   Implementation of function statistics.
//
// This file contains the implementation of function statistics. It is kept
// separate from pgstat.c to enforce the line between the statistics access /
// storage implementation and the details about individual types of
// statistics.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_function.c
import { pgstat_fetch_entry, pgstat_fetch_pending_entry, pgstat_prep_pending_entry } from './pgstat.ts';
import { pgstat_drop_entry, pgstat_lock_entry, pgstat_unlock_entry } from './pgstat_shmem.ts';
import { pgstat_create_transactional, pgstat_drop_transactional } from './pgstat_xact.ts';
import { AcceptInvalidationMessages } from '../cache/inval.ts';
import { SearchSysCacheExists } from '../cache/syscache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { MyDatabaseId } from '../init/globals.ts';
import { PROCOID } from '../../../include/catalog/syscache_ids.ts';
import { PgStat_FunctionCounts, PgStat_StatFuncEntry, TRACK_FUNC_OFF } from '../../../include/pgstat.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { PgStatShared_Function } from '../../../include/utils/pgstat_internal.ts';
import { PGSTAT_KIND_FUNCTION } from '../../../include/utils/pgstat_kind.ts';
import { ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { pg_get_ticks, pg_ticks_to_ns } from '../../../runtime/sys.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { PgStat_FunctionCallUsage } from '../../../include/pgstat.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { PgStatShared_Common, PgStat_EntryRef } from '../../../include/utils/pgstat_internal.ts';

/** For error reports. */
const $c = 'pgstat_function.c';

// GUC parameters
export let pgstat_track_functions: number = TRACK_FUNC_OFF;
export function set_pgstat_track_functions(v: number): number { return (pgstat_track_functions = v); }

// Total time charged to functions so far in the current backend.
// We use this to help separate "self" and "other" time charges.
// (We assume this initializes to zero.)
export const total_func_time: instr_time = new instr_time();

/** Ensure that stats are dropped if transaction aborts. */
export function pgstat_create_function(proid: Oid): void {
  pgstat_create_transactional(PGSTAT_KIND_FUNCTION, MyDatabaseId, BigInt(proid));
}

/**
 * Ensure that stats are dropped if transaction commits.
 *
 * NB: This is only reliable because pgstat_init_function_usage() does some
 * extra work. If other places start emitting function stats they likely need
 * similar logic.
 */
export function pgstat_drop_function(proid: Oid): void {
  pgstat_drop_transactional(PGSTAT_KIND_FUNCTION, MyDatabaseId, BigInt(proid));
}

/**
 * Initialize function call usage data.
 * Called by the executor before invoking a function.
 */
export function pgstat_init_function_usage(fcinfo: FunctionCallInfoBaseData, fcu: PgStat_FunctionCallUsage): void {
  let entry_ref: PgStat_EntryRef = null;
  let pending: PgStat_FunctionCounts = null;
  const created_entry = [false];
  if (pgstat_track_functions <= fcinfo.flinfo.fn_stats) {
    // stats not wanted
    fcu.fs = null;
    return;
  }
  entry_ref = pgstat_prep_pending_entry(PGSTAT_KIND_FUNCTION, MyDatabaseId, BigInt(fcinfo.flinfo.fn_oid), created_entry);
  // If no shared entry already exists, check if the function has been
  // deleted concurrently. This can go unnoticed until here because
  // executing a statement that just calls a function, does not trigger
  // cache invalidation processing. The reason we care about this case is
  // that otherwise we could create a new stats entry for an already dropped
  // function (for relations etc this is not possible because emitting stats
  // requires a lock for the relation to already have been acquired).
  //
  // It's somewhat ugly to have a behavioral difference based on
  // track_functions being enabled/disabled. But it seems acceptable, given
  // that there's already behavioral differences depending on whether the
  // function is the caches etc.
  //
  // For correctness it'd be sufficient to set ->dropped to true. However,
  // the accepted invalidation will commonly cause "low level" failures in
  // PL code, with an OID in the error message. Making this harder to
  // test...
  if (created_entry[0]) {
    AcceptInvalidationMessages();
    if (!SearchSysCacheExists(PROCOID, ObjectIdGetDatum(fcinfo.flinfo.fn_oid), 0, 0, 0)) {
      pgstat_drop_entry(PGSTAT_KIND_FUNCTION, MyDatabaseId, BigInt(fcinfo.flinfo.fn_oid), true);
      throw ereport(21, $c, 117, 'pgstat_init_function_usage')(errcode(52461700), errmsg("function call to dropped function"));
    }
  }
  pending = PgStat_FunctionCounts.of(entry_ref.pending);
  fcu.fs = pending;
  // save stats for this function, later used to compensate for recursion
  fcu.save_f_total_time.$set(pending.total_time);
  // save current backend-wide total time
  fcu.save_total.$set(total_func_time);
  // get clock time as of function start
  fcu.start.$set(pg_get_ticks());
}

/**
 * Calculate function call usage and update stat counters.
 * Called by the executor after invoking a function.
 *
 * In the case of a set-returning function that runs in value-per-call mode,
 * we will see multiple pgstat_init_function_usage/pgstat_end_function_usage
 * calls for what the user considers a single call of the function.  The
 * finalize flag should be TRUE on the last call.
 */
export function pgstat_end_function_usage(fcu: PgStat_FunctionCallUsage, finalize: boolean): void {
  const fs: PgStat_FunctionCounts = fcu.fs;
  // stats not wanted?
  if (fs === null) {
    return;
  }
  let total = new instr_time();
  // total elapsed time in this function call
  total.$set(pg_get_ticks());
  total.ticks = BigInt.asIntN(64, total.ticks - fcu.start.ticks);
  let others = new instr_time();
  // self usage: elapsed minus anything already charged to other calls
  others.$set(total_func_time);
  others.ticks = BigInt.asIntN(64, others.ticks - fcu.save_total.ticks);
  let self = new instr_time();
  self.$set(total);
  self.ticks = BigInt.asIntN(64, self.ticks - others.ticks);
  // update backend-wide total time
  total_func_time.ticks = BigInt.asIntN(64, total_func_time.ticks + self.ticks);
  // Compute the new total_time as the total elapsed time added to the
  // pre-call value of total_time.  This is necessary to avoid
  // double-counting any time taken by recursive calls of myself.  (We do
  // not need any similar kluge for self time, since that already excludes
  // any recursive calls.)
  total.ticks = BigInt.asIntN(64, total.ticks + fcu.save_f_total_time.ticks);
  // update counters in function stats table
  if (finalize) {
    fs.numcalls++;
  }
  fs.total_time.$set(total);
  fs.self_time.ticks = BigInt.asIntN(64, fs.self_time.ticks + self.ticks);
}

/**
 * Flush out pending stats for the entry
 *
 * If nowait is true and the lock could not be immediately acquired, returns
 * false without flushing the entry.  Otherwise returns true.
 */
export function pgstat_function_flush_cb(entry_ref: PgStat_EntryRef, nowait: boolean): boolean {
  let localent: PgStat_FunctionCounts = null;
  let shfuncent: PgStatShared_Function = null;
  localent = PgStat_FunctionCounts.of(entry_ref.pending);
  shfuncent = PgStatShared_Function.of(entry_ref.shared_stats);
  // localent always has non-zero content
  if (!pgstat_lock_entry(entry_ref, nowait)) {
    return false;
  }
  shfuncent.$m.setN64(shfuncent.$o + 24 /* stats.numcalls */, shfuncent.$m.getN64(shfuncent.$o + 24 /* stats.numcalls */) + localent.numcalls);
  shfuncent.$m.setN64(shfuncent.$o + 32 /* stats.total_time */, Number(BigInt.asIntN(64, BigInt(shfuncent.$m.getN64(shfuncent.$o + 32 /* stats.total_time */)) + pg_ticks_to_ns(localent.total_time.ticks) / 1000n)));
  shfuncent.$m.setN64(shfuncent.$o + 40 /* stats.self_time */, Number(BigInt.asIntN(64, BigInt(shfuncent.$m.getN64(shfuncent.$o + 40 /* stats.self_time */)) + pg_ticks_to_ns(localent.self_time.ticks) / 1000n)));
  pgstat_unlock_entry(entry_ref);
  return true;
}

export function pgstat_function_reset_timestamp_cb(header: PgStatShared_Common, ts: TimestampTz): void {
  PgStatShared_Function.of(header).stats.stat_reset_timestamp = ts;
}

/**
 * find any existing PgStat_FunctionCounts entry for specified function
 *
 * If no entry, return NULL, don't create a new one
 */
export function find_funcstat_entry(func_id: Oid): PgStat_FunctionCounts {
  let entry_ref: PgStat_EntryRef = null;
  entry_ref = pgstat_fetch_pending_entry(PGSTAT_KIND_FUNCTION, MyDatabaseId, BigInt(func_id));
  if (entry_ref) {
    return PgStat_FunctionCounts.of(entry_ref.pending);
  }
  return null;
}

/**
 * Support function for the SQL-callable pgstat* functions. Returns
 * the collected statistics for one function or NULL.
 */
export function pgstat_fetch_stat_funcentry(func_id: Oid): PgStat_StatFuncEntry {
  return PgStat_StatFuncEntry.of(pgstat_fetch_entry(PGSTAT_KIND_FUNCTION, MyDatabaseId, BigInt(func_id), null));
}
