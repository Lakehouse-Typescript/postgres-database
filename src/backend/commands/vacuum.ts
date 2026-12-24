// vacuum.c
//   The postgres vacuum cleaner.
//
// This file includes (a) control and dispatch code for VACUUM and ANALYZE
// commands, (b) code to compute various vacuum thresholds, and (c) index
// vacuum code.
//
// VACUUM for heap AM is implemented in vacuumlazy.c, parallel vacuum in
// vacuumparallel.c, ANALYZE in analyze.c, and VACUUM FULL is a variant of
// REPACK, handled in repack.c.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/vacuum.c
import { heap_freetuple } from '../access/common/heaptuple.ts';
import { relation_close, try_relation_open } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { TidStoreIsMember } from '../access/common/tidstore.ts';
import { heap_getnext } from '../access/heap/heapam.ts';
import { systable_beginscan, systable_endscan, systable_getnext, systable_inplace_update_begin, systable_inplace_update_cancel, systable_inplace_update_finish } from '../access/index/genam.ts';
import { index_bulk_delete, index_close, index_open, index_vacuum_cleanup } from '../access/index/indexam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_beginscan_catalog } from '../access/table/tableam.ts';
import { TruncateCLOG } from '../access/transam/clog.ts';
import { AdvanceOldestCommitTsXid, TruncateCommitTs } from '../access/transam/commit_ts.ts';
import { GetOldestMultiXactId, MultiXactMemberFreezeThreshold, ReadNextMultiXactId, SetMultiXactIdLimit, TruncateMultiXact } from '../access/transam/multixact.ts';
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { ForceTransactionIdLimitUpdate, SetTransactionIdLimit } from '../access/transam/varsup.ts';
import { CommandCounterIncrement, CommitTransactionCommand, IsInTransactionBlock, PreventInTransactionBlock, StartTransactionCommand } from '../access/transam/xact.ts';
import { object_ownercheck, pg_class_aclcheck } from '../catalog/aclchk.ts';
import { RangeVarGetRelidExtended, isTempOrTempToastNamespace } from '../catalog/namespace.ts';
import { find_all_inheritors } from '../catalog/pg_inherits.ts';
import { analyze_rel } from './analyze.ts';
import { AsyncNotifyFreezeXids } from './async.ts';
import { database_is_invalid_form } from './dbcommands.ts';
import { defGetBoolean, defGetInt32, defGetString } from './define.ts';
import { cluster_rel } from './repack.ts';
import { parallel_vacuum_propagate_shared_delay_params, parallel_vacuum_update_shared_delay_params } from './vacuumparallel.ts';
import { lappend, list_concat, list_free } from '../nodes/list.ts';
import { makeVacuumRelation } from '../nodes/makefuncs.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { AutoVacuumUpdateCostLimit, VacuumUpdateCosts, autovacuum_freeze_max_age, autovacuum_multixact_freeze_max_age } from '../postmaster/autovacuum.ts';
import { ConfigReloadPending, set_ConfigReloadPending } from '../postmaster/interrupt.ts';
import { GetAccessStrategyWithSize } from '../storage/buffer/freelist.ts';
import { PostmasterIsAliveInternal } from '../storage/ipc/pmsignal.ts';
import { GetOldestNonRemovableTransactionId } from '../storage/ipc/procarray.ts';
import { ConditionalLockRelationOid, LockDatabaseFrozenIds, LockRelationIdForSession, UnlockRelationIdForSession, UnlockRelationOid } from '../storage/lmgr/lmgr.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../storage/lmgr/lwlock.ts';
import { MyProc, ProcGlobal } from '../storage/lmgr/proc.ts';
import { pgstat_progress_incr_param, pgstat_progress_parallel_incr_param } from '../utils/activity/backend_progress.ts';
import { RelationGetIndexList } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errhint_internal, errmsg, errmsg_internal, format_elog_string, pre_format_elog_string } from '../utils/error/elog.ts';
import { CritSectionCount, InterruptHoldoffCount, InterruptPending, IsUnderPostmaster, MyDatabaseId, QueryCancelHoldoffCount, VacuumBufferUsageLimit, VacuumCostActive, VacuumCostBalance, set_VacuumCostActive, set_VacuumCostBalance } from '../utils/init/globals.ts';
import { GetUserId, GetUserIdAndSecContext, MyBackendType, SetUserIdAndSecContext } from '../utils/init/miscinit.ts';
import { AtEOXact_GUC, NewGUCNestLevel, RestrictSearchPath, parse_int, set_GUC_check_errdetail_string } from '../utils/misc/guc.ts';
import { ProcessConfigFile } from '../utils/misc/guc-file.ts';
import { InjectionPointRun } from '../utils/misc/injection_point.ts';
import { MemoryContextDelete, PortalContext } from '../utils/mmgr/mcxt.ts';
import { ActiveSnapshotSet, GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot } from '../utils/time/snapmgr.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FirstMultiXactId } from '../../include/access/multixact.ts';
import { MultiXactIdPrecedes, MultiXactIdPrecedesOrEquals } from '../../include/access/multixact.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { table_endscan, table_relation_vacuum } from '../../include/access/tableam.inline.ts';
import { FirstNormalTransactionId } from '../../include/access/transam.ts';
import { ReadNextTransactionId, TransactionIdPrecedes, TransactionIdPrecedesOrEquals } from '../../include/access/transam.inline.ts';
import { RVR_SKIP_LOCKED } from '../../include/catalog/namespace.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { Anum_pg_class_oid, ClassOidIndexId, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_TOASTVALUE, RELPERSISTENCE_TEMP, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_database } from '../../include/catalog/pg_database.ts';
import { Anum_pg_database_oid, DatabaseOidIndexId, DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { RELOID } from '../../include/catalog/syscache_ids.ts';
import { PROGRESS_ANALYZE_DELAY_TIME, PROGRESS_VACUUM_DELAY_TIME } from '../../include/commands/progress.ts';
import { CLUOPT_VERBOSE, ClusterParams } from '../../include/commands/repack.ts';
import { VACOPTVALUE_AUTO, VACOPTVALUE_DISABLED, VACOPTVALUE_ENABLED, VACOPTVALUE_UNSPECIFIED, VACOPT_ANALYZE, VACOPT_DISABLE_PAGE_SKIPPING, VACOPT_FREEZE, VACOPT_FULL, VACOPT_ONLY_DATABASE_STATS, VACOPT_PROCESS_MAIN, VACOPT_PROCESS_TOAST, VACOPT_SKIP_DATABASE_STATS, VACOPT_SKIP_LOCKED, VACOPT_VACUUM, VACOPT_VERBOSE, VacuumParams } from '../../include/commands/vacuum.ts';
import { B_AUTOVAC_WORKER, MAX_BAS_VAC_RING_SIZE_KB, MIN_BAS_VAC_RING_SIZE_KB, SECURITY_RESTRICTED_OPERATION } from '../../include/miscadmin.ts';
import { ACL_MAINTAIN, REPACK_COMMAND_VACUUMFULL } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { instr_time } from '../../include/portability/instr_time.ts';
import { PG_TERNARY_TRUE, PG_TERNARY_UNSET } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { MAX_PARALLEL_WORKER_LIMIT } from '../../include/postmaster/bgworker_internals.ts';
import { BAS_VACUUM } from '../../include/storage/bufmgr.ts';
import { AccessExclusiveLock, AccessShareLock, ExclusiveLock, NoLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../include/storage/lwlock.ts';
import { PROC_IN_VACUUM, PROC_VACUUM_FOR_WRAPAROUND } from '../../include/storage/proc.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { LOG, WARNING } from '../../include/utils/elog.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { GUC_UNIT_KB, PGC_SIGHUP } from '../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { LockRelId, STDRD_OPTION_VACUUM_INDEX_CLEANUP_AUTO, STDRD_OPTION_VACUUM_INDEX_CLEANUP_ON, StdRdOptions } from '../../include/utils/rel.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_VACUUM_DELAY } from '../../include/utils/wait_event_types.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { pg_atomic_add_fetch_u32, pg_atomic_read_u32, pg_atomic_sub_fetch_u32 } from '../../runtime/atomics.ts';
import { $, Arr, Ptr, allocArray, firstOf, newArray, refAt, setPlain } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport, finallyError, tryStart } from '../../runtime/error.ts';
import { errno, floor, strcmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, exit, pg_usleep } from '../../runtime/process.ts';
import { pg_get_ticks, pg_ticks_to_ns } from '../../runtime/sys.ts';
import { testing } from '../../runtime/testing.ts';
import type { TidStore } from '../access/common/tidstore.ts';
import type { BufferAccessStrategyData } from '../storage/buffer/freelist.ts';
import type { IndexBulkDeleteResult, IndexVacuumInfo } from '../../include/access/genam.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData, TableScanDescData } from '../../include/access/relscan.ts';
import type { MultiXactId, TransactionId } from '../../include/c.ts';
import type { VacDeadItemsInfo, VacOptValue, VacuumCutoffs } from '../../include/commands/vacuum.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { DefElem, VacuumRelation, VacuumStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { pg_atomic_uint32 } from '../../include/port/atomics.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { ItemPointerData } from '../../include/storage/itemptr.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { GucSource } from '../../include/utils/guc.ts';
import type { RelationData, StdRdOptIndexCleanup } from '../../include/utils/rel.ts';

export const PARALLEL_VACUUM_DELAY_REPORT_INTERVAL_NS = 1000000000;

/** For error reports. */
const $c = 'vacuum.c';

// Minimum interval for cost-based vacuum delay reports from a parallel worker.
// This aims to avoid sending too many messages and waking up the leader too
// frequently.
// GUC parameters
export let vacuum_freeze_min_age: number = 0;
export function set_vacuum_freeze_min_age(v: number): number { return (vacuum_freeze_min_age = v); }

export let vacuum_freeze_table_age: number = 0;
export function set_vacuum_freeze_table_age(v: number): number { return (vacuum_freeze_table_age = v); }

export let vacuum_multixact_freeze_min_age: number = 0;
export function set_vacuum_multixact_freeze_min_age(v: number): number { return (vacuum_multixact_freeze_min_age = v); }

export let vacuum_multixact_freeze_table_age: number = 0;
export function set_vacuum_multixact_freeze_table_age(v: number): number { return (vacuum_multixact_freeze_table_age = v); }

export let vacuum_failsafe_age: number = 0;
export function set_vacuum_failsafe_age(v: number): number { return (vacuum_failsafe_age = v); }

export let vacuum_multixact_failsafe_age: number = 0;
export function set_vacuum_multixact_failsafe_age(v: number): number { return (vacuum_multixact_failsafe_age = v); }

export let vacuum_max_eager_freeze_failure_rate: number = 0;
export function set_vacuum_max_eager_freeze_failure_rate(v: number): number { return (vacuum_max_eager_freeze_failure_rate = v); }

export let track_cost_delay_timing: boolean = false;
export function set_track_cost_delay_timing(v: boolean): boolean { return (track_cost_delay_timing = v); }

export let vacuum_truncate: boolean = false;
export function set_vacuum_truncate(v: boolean): boolean { return (vacuum_truncate = v); }

// Variables for cost-based vacuum delay. The defaults differ between
// autovacuum and vacuum. They should be set with the appropriate GUC value in
// vacuum code. They are initialized here to the defaults for client backends
// executing VACUUM or ANALYZE.
export let vacuum_cost_delay: number = 0;
export function set_vacuum_cost_delay(v: number): number { return (vacuum_cost_delay = v); }

export let vacuum_cost_limit: number = 200;
export function set_vacuum_cost_limit(v: number): number { return (vacuum_cost_limit = v); }

// Variable for reporting cost-based vacuum delay from parallel workers.
export let parallel_vacuum_worker_delay_ns: bigint = 0n;
export function set_parallel_vacuum_worker_delay_ns(v: bigint): bigint { return (parallel_vacuum_worker_delay_ns = v); }

// VacuumFailsafeActive is a defined as a global so that we can determine
// whether or not to re-enable cost-based vacuum delay when vacuuming a table.
// If failsafe mode has been engaged, we will not re-enable cost-based delay
// for the table until after vacuuming has completed, regardless of other
// settings.
//
// Only VACUUM code should inspect this variable and only table access methods
// should set it to true. In Table AM-agnostic VACUUM code, this variable is
// inspected to determine whether or not to allow cost-based delays. Table AMs
// are free to set it if they desire this behavior, but it is false by default
// and reset to false in between vacuuming each relation.
export let VacuumFailsafeActive: boolean = false;
export function set_VacuumFailsafeActive(v: boolean): boolean { return (VacuumFailsafeActive = v); }

// Variables for cost-based parallel vacuum.  See comments atop
// compute_parallel_delay to understand how it works.
export let VacuumSharedCostBalance: pg_atomic_uint32 = null;
export function set_VacuumSharedCostBalance(v: pg_atomic_uint32): pg_atomic_uint32 { return (VacuumSharedCostBalance = v); }

export let VacuumActiveNWorkers: pg_atomic_uint32 = null;
export function set_VacuumActiveNWorkers(v: pg_atomic_uint32): pg_atomic_uint32 { return (VacuumActiveNWorkers = v); }

export let VacuumCostBalanceLocal: number = 0;
export function set_VacuumCostBalanceLocal(v: number): number { return (VacuumCostBalanceLocal = v); }

// non-export function prototypes

/**
 * GUC check function to ensure GUC value specified is within the allowable
 * range.
 */
export function check_vacuum_buffer_usage_limit(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  // Value upper and lower hard limits are inclusive
  if (newval[0] === 0 || newval[0] >= MIN_BAS_VAC_RING_SIZE_KB && newval[0] <= MAX_BAS_VAC_RING_SIZE_KB) {
    return true;
  }
  // Value does not fall within any allowable range
  pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"%s\" must be 0 or between %d kB and %d kB.", "vacuum_buffer_usage_limit", MIN_BAS_VAC_RING_SIZE_KB, MAX_BAS_VAC_RING_SIZE_KB));
  return false;
}

/**
 * Primary entry point for manual VACUUM and ANALYZE commands
 *
 * This is mainly a preparation wrapper for the real operations that will
 * happen in vacuum().
 */
export function ExecVacuum(pstate: ParseState, vacstmt: VacuumStmt, isTopLevel: boolean): void {
  let bstrategy: BufferAccessStrategyData = null;
  let verbose: boolean = false;
  let skip_locked: boolean = false;
  let analyze: boolean = false;
  let freeze: boolean = false;
  let full: boolean = false;
  let disable_page_skipping: boolean = false;
  let process_main: boolean = true;
  let process_toast: boolean = true;
  let ring_size: number = 0;
  let skip_database_stats: boolean = false;
  let only_database_stats: boolean = false;
  let vac_context: MemoryContextData = null;
  let lc: ListCell = null;
  const params = new VacuumParams();
  // index_cleanup and truncate values unspecified for now
  params.index_cleanup = VACOPTVALUE_UNSPECIFIED;
  params.truncate = VACOPTVALUE_UNSPECIFIED;
  // By default parallel vacuum is enabled
  params.nworkers = 0;
  // Will be set later if we recurse to a TOAST table.
  params.toast_parent = InvalidOid;
  // Set this to an invalid value so it is clear whether or not a
  // BUFFER_USAGE_LIMIT was specified when making the access strategy.
  ring_size = -1;
  // Parse options list
  for (let lc__state = { l: vacstmt.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const opt: DefElem = lc.ptr_value;
    // Parse common options for VACUUM and ANALYZE
    if (strcmp(opt.defname, $("verbose")) === 0) {
      verbose = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("skip_locked")) === 0) {
      skip_locked = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("buffer_usage_limit")) === 0) {
      const hintmsg = [null] as Arr<Ptr>;
      const result = [0];
      let vac_buffer_size: Ptr = null;
      vac_buffer_size = defGetString(opt);
      // Check that the specified value is valid and the size falls
      // within the hard upper and lower limits if it is not 0.
      if (!parse_int(vac_buffer_size, result, GUC_UNIT_KB, hintmsg) || result[0] !== 0 && (result[0] < MIN_BAS_VAC_RING_SIZE_KB || result[0] > MAX_BAS_VAC_RING_SIZE_KB)) {
        throw ereport(21, $c, 223, 'ExecVacuum')(errcode(50856066), errmsg("%s option must be 0 or between %d kB and %d kB", "BUFFER_USAGE_LIMIT", 128, 16777216), hintmsg[0] ? errhint_internal("%s", hintmsg[0]) : 0);
      }
      ring_size = result[0];
    } else if (!vacstmt.is_vacuumcmd) {
      throw ereport(21, $c, 234, 'ExecVacuum')(errcode(16801924), errmsg("unrecognized %s option \"%s\"", "ANALYZE", opt.defname), parser_errposition(pstate, opt.location));
    // Parse options available on VACUUM
    } else if (strcmp(opt.defname, $("analyze")) === 0) {
      analyze = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("freeze")) === 0) {
      freeze = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("full")) === 0) {
      full = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("disable_page_skipping")) === 0) {
      disable_page_skipping = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("index_cleanup")) === 0) {
      // Interpret no string as the default, which is 'auto'
      if (opt.arg === null) {
        params.index_cleanup = VACOPTVALUE_AUTO;
      } else {
        const sval: Ptr = defGetString(opt);
        // Try matching on 'auto' string, or fall back on boolean
        if (pg_strcasecmp(sval, $("auto")) === 0) {
          params.index_cleanup = VACOPTVALUE_AUTO;
        } else {
          params.index_cleanup = get_vacoptval_from_boolean(opt);
        }
      }
    } else if (strcmp(opt.defname, $("process_main")) === 0) {
      process_main = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("process_toast")) === 0) {
      process_toast = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("truncate")) === 0) {
      params.truncate = get_vacoptval_from_boolean(opt);
    } else if (strcmp(opt.defname, $("parallel")) === 0) {
      const nworkers: number = defGetInt32(opt);
      if (nworkers < 0 || nworkers > MAX_PARALLEL_WORKER_LIMIT) {
        throw ereport(21, $c, 276, 'ExecVacuum')(errcode(16801924), errmsg("%s option must be between 0 and %d", "PARALLEL", 1024), parser_errposition(pstate, opt.location));
      }
      // Disable parallel vacuum, if user has specified parallel degree
      // as zero.
      if (nworkers === 0) {
        params.nworkers = -1;
      } else {
        params.nworkers = nworkers;
      }
    } else if (strcmp(opt.defname, $("skip_database_stats")) === 0) {
      skip_database_stats = defGetBoolean(opt);
    } else if (strcmp(opt.defname, $("only_database_stats")) === 0) {
      only_database_stats = defGetBoolean(opt);
    } else {
      throw ereport(21, $c, 297, 'ExecVacuum')(errcode(16801924), errmsg("unrecognized %s option \"%s\"", "VACUUM", opt.defname), parser_errposition(pstate, opt.location));
    }
  }
  // Set vacuum options
  params.options = ((vacstmt.is_vacuumcmd ? VACOPT_VACUUM : VACOPT_ANALYZE) | (verbose ? VACOPT_VERBOSE : 0) | (skip_locked ? VACOPT_SKIP_LOCKED : 0) | (analyze ? VACOPT_ANALYZE : 0) | (freeze ? VACOPT_FREEZE : 0) | (full ? VACOPT_FULL : 0) | (disable_page_skipping ? VACOPT_DISABLE_PAGE_SKIPPING : 0) | (process_main ? VACOPT_PROCESS_MAIN : 0) | (process_toast ? VACOPT_PROCESS_TOAST : 0) | (skip_database_stats ? VACOPT_SKIP_DATABASE_STATS : 0) | (only_database_stats ? VACOPT_ONLY_DATABASE_STATS : 0)) >>> 0;
  // sanity checks on options
  if ((params.options & VACOPT_FULL) !== 0 && params.nworkers > 0) {
    throw ereport(21, $c, 324, 'ExecVacuum')(errcode(1088), errmsg("VACUUM FULL cannot be performed in parallel"));
  }
  // BUFFER_USAGE_LIMIT does nothing for VACUUM (FULL) so just raise an
  // ERROR for that case.  VACUUM (FULL, ANALYZE) does make use of it, so
  // we'll permit that.
  if (ring_size !== -1 && (params.options & VACOPT_FULL) !== 0 && (params.options & VACOPT_ANALYZE) === 0) {
    throw ereport(21, $c, 335, 'ExecVacuum')(errcode(1088), errmsg("BUFFER_USAGE_LIMIT cannot be specified for VACUUM FULL"));
  }
  // Make sure VACOPT_ANALYZE is specified if any column lists are present.
  if ((params.options & VACOPT_ANALYZE) === 0) {
    for (let lc__state = { l: vacstmt.rels, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const vrel: VacuumRelation = lc.ptr_value;
      if (vrel.va_cols !== null) {
        throw ereport(21, $c, 349, 'ExecVacuum')(errcode(1088), errmsg("ANALYZE option must be specified when a column list is provided"));
      }
    }
  }
  // Sanity check DISABLE_PAGE_SKIPPING option.
  if ((params.options & VACOPT_FULL) !== 0 && (params.options & VACOPT_DISABLE_PAGE_SKIPPING) !== 0) {
    throw ereport(21, $c, 360, 'ExecVacuum')(errcode(1088), errmsg("VACUUM option DISABLE_PAGE_SKIPPING cannot be used with FULL"));
  }
  // sanity check for PROCESS_TOAST
  if ((params.options & VACOPT_FULL) !== 0 && (params.options & VACOPT_PROCESS_TOAST) === 0) {
    throw ereport(21, $c, 367, 'ExecVacuum')(errcode(1088), errmsg("PROCESS_TOAST required with VACUUM FULL"));
  }
  // sanity check for ONLY_DATABASE_STATS
  if (params.options & VACOPT_ONLY_DATABASE_STATS) {
    if (vacstmt.rels !== null) {
      throw ereport(21, $c, 376, 'ExecVacuum')(errcode(1088), errmsg("ONLY_DATABASE_STATS cannot be specified with a list of tables"));
    }
    // don't require people to turn off PROCESS_TOAST/MAIN explicitly
    if ((params.options & 4294966074) >>> 0) {
      throw ereport(21, $c, 385, 'ExecVacuum')(errcode(1088), errmsg("ONLY_DATABASE_STATS cannot be specified with other VACUUM options"));
    }
  }
  // All freeze ages are zero if the FREEZE option is given; otherwise pass
  // them as -1 which means to use the default values.
  if (params.options & VACOPT_FREEZE) {
    params.freeze_min_age = 0;
    params.freeze_table_age = 0;
    params.multixact_freeze_min_age = 0;
    params.multixact_freeze_table_age = 0;
  } else {
    params.freeze_min_age = -1;
    params.freeze_table_age = -1;
    params.multixact_freeze_min_age = -1;
    params.multixact_freeze_table_age = -1;
  }
  // user-invoked vacuum is never "for wraparound"
  params.is_wraparound = false;
  // user-invoked vacuum uses VACOPT_VERBOSE instead of
  // log_vacuum_min_duration and log_analyze_min_duration
  params.log_vacuum_min_duration = -1;
  params.log_analyze_min_duration = -1;
  // Later, in vacuum_rel(), we check if a reloption override was specified.
  params.max_eager_freeze_failure_rate = vacuum_max_eager_freeze_failure_rate;
  // Create special memory context for cross-transaction storage.
  //
  // Since it is a child of PortalContext, it will go away eventually even
  // if we suffer an error; there's no need for special abort cleanup logic.
  vac_context = AllocSetContextCreateInternal(PortalContext, $("Vacuum"), 0, 8192, 8388608);
  // Make a buffer strategy object in the cross-transaction memory context.
  // We needn't bother making this for VACUUM (FULL) or VACUUM
  // (ONLY_DATABASE_STATS) as they'll not make use of it.  VACUUM (FULL,
  // ANALYZE) is possible, so we'd better ensure that we make a strategy
  // when we see ANALYZE.
  if ((params.options & (VACOPT_ONLY_DATABASE_STATS | VACOPT_FULL)) === 0 || (params.options & VACOPT_ANALYZE) !== 0) {
    const old_context: MemoryContextData = MemoryContextSwitchTo(vac_context);
    // If BUFFER_USAGE_LIMIT was specified by the VACUUM or ANALYZE
    // command, it overrides the value of VacuumBufferUsageLimit.  Either
    // value may be 0, in which case GetAccessStrategyWithSize() will
    // return NULL, effectively allowing full use of shared buffers.
    if (ring_size === -1) {
      ring_size = VacuumBufferUsageLimit;
    }
    bstrategy = GetAccessStrategyWithSize(BAS_VACUUM, ring_size);
    MemoryContextSwitchTo(old_context);
  }
  // Now go through the common routine
  vacuum(vacstmt.rels, params, bstrategy, vac_context, isTopLevel);
  // Finally, clean up the vacuum memory context
  MemoryContextDelete(vac_context);
}

/**
 * Internal entry point for autovacuum and the VACUUM / ANALYZE commands.
 *
 * relations, if not NIL, is a list of VacuumRelation to process; otherwise,
 * we process all relevant tables in the database.  For each VacuumRelation,
 * if a valid OID is supplied, the table with that OID is what to process;
 * otherwise, the VacuumRelation's RangeVar indicates what to process.
 *
 * params contains a set of parameters that can be used to customize the
 * behavior.
 *
 * bstrategy may be passed in as NULL when the caller does not want to
 * restrict the number of shared_buffers that VACUUM / ANALYZE can use,
 * otherwise, the caller must build a BufferAccessStrategy with the number of
 * shared_buffers that VACUUM / ANALYZE should try to limit themselves to
 * using.
 *
 * isTopLevel should be passed down from ProcessUtility.
 *
 * It is the caller's responsibility that all parameters are allocated in a
 * memory context that will not disappear at transaction commit.
 */
let vacuum$in_vacuum: boolean = false;

export function vacuum(relations: List, params: VacuumParams, bstrategy: BufferAccessStrategyData, vac_context: MemoryContextData, isTopLevel: boolean): void {
  let stmttype: Ptr = null;
  let in_outer_xact: boolean = false;
  let use_own_xacts: boolean = false;
  stmttype = params.options & VACOPT_VACUUM ? $("VACUUM") : $("ANALYZE");
  // We cannot run VACUUM inside a user transaction block; if we were inside
  // a transaction, then our commit- and start-transaction-command calls
  // would not have the intended effect!  There are numerous other subtle
  // dependencies on this, too.
  //
  // ANALYZE (without VACUUM) can run either way.
  if (params.options & VACOPT_VACUUM) {
    PreventInTransactionBlock(isTopLevel, stmttype);
    in_outer_xact = false;
  } else {
    in_outer_xact = IsInTransactionBlock(isTopLevel);
  }
  // Check for and disallow recursive calls.  This could happen when VACUUM
  // FULL or ANALYZE calls a hostile index expression that itself calls
  // ANALYZE.
  if (vacuum$in_vacuum) {
    throw ereport(21, $c, 527, 'vacuum')(errcode(1088), errmsg("%s cannot be executed from VACUUM or ANALYZE", stmttype));
  }
  // Build list of relation(s) to process, putting any new data in
  // vac_context for safekeeping.
  if (params.options & VACOPT_ONLY_DATABASE_STATS) {
    // We don't process any tables in this case
  } else if (relations !== null) {
    let newrels: List = null;
    let lc: ListCell = null;
    for (let lc__state = { l: relations, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const vrel: VacuumRelation = lc.ptr_value;
      let sublist: List = null;
      let old_context: MemoryContextData = null;
      sublist = expand_vacuum_rel(vrel, vac_context, params.options | 0);
      old_context = MemoryContextSwitchTo(vac_context);
      newrels = list_concat(newrels, sublist);
      MemoryContextSwitchTo(old_context);
    }
    relations = newrels;
  } else {
    relations = get_all_vacuum_rels(vac_context, params.options | 0);
  }
  // Decide whether we need to start/commit our own transactions.
  //
  // For VACUUM (with or without ANALYZE): always do so, so that we can
  // release locks as soon as possible.  (We could possibly use the outer
  // transaction for a one-table VACUUM, but handling TOAST tables would be
  // problematic.)
  //
  // For ANALYZE (no VACUUM): if inside a transaction block, we cannot
  // start/commit our own transactions.  Also, there's no need to do so if
  // only processing one relation.  For multiple relations when not within a
  // transaction block, and also in an autovacuum worker, use own
  // transactions so we can release locks sooner.
  if (params.options & VACOPT_VACUUM) {
    use_own_xacts = true;
  } else {
    if (MyBackendType === B_AUTOVAC_WORKER) {
      use_own_xacts = true;
    } else if (in_outer_xact) {
      use_own_xacts = false;
    } else if (list_length(relations) > 1) {
      use_own_xacts = true;
    } else {
      use_own_xacts = false;
    }
  }
  // vacuum_rel expects to be entered with no transaction active; it will
  // start and commit its own transaction.  But we are called by an SQL
  // command, and so we are executing inside a transaction already. We
  // commit the transaction started in PostgresMain() here, and start
  // another one before exiting to match the commit waiting for us back in
  // PostgresMain().
  if (use_own_xacts) {
    // ActiveSnapshot is not set by autovacuum
    if (ActiveSnapshotSet()) {
      PopActiveSnapshot();
    }
    // matches the StartTransaction in PostgresMain()
    CommitTransactionCommand();
  }
  // Turn vacuum cost accounting on or off, and set/clear in_vacuum
  const $ctx1 = tryStart();
  try {
    {
      let cur: ListCell = null;
      vacuum$in_vacuum = true;
      VacuumFailsafeActive = false;
      VacuumUpdateCosts();
      set_VacuumCostBalance(0);
      VacuumCostBalanceLocal = 0;
      VacuumSharedCostBalance = null;
      VacuumActiveNWorkers = null;
      // Loop to process each selected relation.
      for (let cur__state = { l: relations, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length ? (cur = ListCell.at(cur__state.l.elements, cur__state.i), 1) : (cur = null, 0); cur__state.i++) {
        const vrel: VacuumRelation = cur.ptr_value;
        if (params.options & VACOPT_VACUUM) {
          if (!vacuum_rel(vrel.oid, vrel.relation, params.$clone(), bstrategy, isTopLevel)) {
            continue;
          }
        }
        if (params.options & VACOPT_ANALYZE) {
          // If using separate xacts, start one for analyze. Otherwise,
          // we can use the outer transaction.
          if (use_own_xacts) {
            StartTransactionCommand();
            // functions in indexes may want a snapshot set
            PushActiveSnapshot(GetTransactionSnapshot());
          }
          analyze_rel(vrel.oid, vrel.relation, params, vrel.va_cols, in_outer_xact, bstrategy);
          if (use_own_xacts) {
            PopActiveSnapshot();
            // standard_ProcessUtility() does CCI if !use_own_xacts
            CommandCounterIncrement();
            CommitTransactionCommand();
          } else {
            // If we're not using separate xacts, better separate the
            // ANALYZE actions with CCIs.  This avoids trouble if user
            // says "ANALYZE t, t".
            CommandCounterIncrement();
          }
        }
        // Ensure VacuumFailsafeActive has been reset before vacuuming the
        // next relation.
        VacuumFailsafeActive = false;
      }
    }
  } finally {
    finallyError($ctx1);
    {
      vacuum$in_vacuum = false;
      set_VacuumCostActive(false);
      VacuumFailsafeActive = false;
      set_VacuumCostBalance(0);
    }
  }
  // Finish up processing.
  if (use_own_xacts) {
    // here, we are not in a transaction
    // This matches the CommitTransaction waiting for us in
    // PostgresMain().
    StartTransactionCommand();
  }
  if ((params.options & VACOPT_VACUUM) !== 0 && (params.options & VACOPT_SKIP_DATABASE_STATS) === 0) {
    // Update pg_database.datfrozenxid, and truncate pg_xact if possible.
    vac_update_datfrozenxid();
  }
}

/**
 * Check if the current user has privileges to vacuum or analyze the relation.
 * If not, issue a WARNING log message and return false to let the caller
 * decide what to do with this relation.  This routine is used to decide if a
 * relation can be processed for VACUUM or ANALYZE.
 */
export function vacuum_is_permitted_for_relation(relid: Oid, reltuple: FormData_pg_class, options: number): boolean {
  let relname: Ptr = null;
  // A role has privileges to vacuum or analyze the relation if any of the
  // following are true:
  //   - the role owns the current database and the relation is not shared
  //   - the role has the MAINTAIN privilege on the relation
  if (object_ownercheck(DatabaseRelationId, MyDatabaseId, GetUserId()) && !reltuple.relisshared || pg_class_aclcheck(relid, GetUserId(), 16384n) === ACLCHECK_OK) {
    return true;
  }
  relname = reltuple.relname.data;
  if ((options & VACOPT_VACUUM) !== 0) {
    ereport(19, $c, 743, 'vacuum_is_permitted_for_relation')?.(errmsg("permission denied to vacuum \"%s\", skipping it", relname));
    // For VACUUM ANALYZE, both logs could show up, but just generate
    // information for VACUUM as that would be the first one to be
    // processed.
    return false;
  }
  if ((options & VACOPT_ANALYZE) !== 0) {
    ereport(19, $c, 756, 'vacuum_is_permitted_for_relation')?.(errmsg("permission denied to analyze \"%s\", skipping it", relname));
  }
  return false;
}

/**
 * vacuum_open_relation
 *
 * This routine is used for attempting to open and lock a relation which
 * is going to be vacuumed or analyzed.  If the relation cannot be opened
 * or locked, a log is emitted if possible.
 */
export function vacuum_open_relation(relid: Oid, relation: RangeVar, options: number, verbose: boolean, lmode: LOCKMODE): RelationData {
  let rel: RelationData = null;
  let rel_lock: boolean = true;
  let elevel: number = 0;
  // Open the relation and get the appropriate lock on it.
  //
  // There's a race condition here: the relation may have gone away since
  // the last time we saw it.  If so, we don't need to vacuum or analyze it.
  //
  // If we've been asked not to wait for the relation lock, acquire it first
  // in non-blocking mode, before calling try_relation_open().
  if ((options & VACOPT_SKIP_LOCKED) === 0) {
    rel = try_relation_open(relid, lmode);
  } else if (ConditionalLockRelationOid(relid, lmode)) {
    rel = try_relation_open(relid, NoLock);
  } else {
    rel = null;
    rel_lock = false;
  }
  // if relation is opened, leave
  if (rel) {
    return rel;
  }
  // Relation could not be opened, hence generate if possible a log
  // informing on the situation.
  //
  // If the RangeVar is not defined, we do not have enough information to
  // provide a meaningful log statement.  Chances are that the caller has
  // intentionally not provided this information so that this logging is
  // skipped, anyway.
  if (relation === null) {
    return null;
  }
  // Determine the log level.
  //
  // For manual VACUUM or ANALYZE, we emit a WARNING to match the log
  // statements in the permission checks; otherwise, only log if the caller
  // so requested.
  if (MyBackendType !== B_AUTOVAC_WORKER) {
    elevel = WARNING;
  } else if (verbose) {
    elevel = LOG;
  } else {
    return null;
  }
  if ((options & VACOPT_VACUUM) !== 0) {
    if (!rel_lock) {
      ereport(elevel, $c, 833, 'vacuum_open_relation')?.(errcode(50463045), errmsg("skipping vacuum of \"%s\" --- lock not available", relation.relname));
    } else {
      ereport(elevel, $c, 838, 'vacuum_open_relation')?.(errcode(16908420), errmsg("skipping vacuum of \"%s\" --- relation no longer exists", relation.relname));
    }
    // For VACUUM ANALYZE, both logs could show up, but just generate
    // information for VACUUM as that would be the first one to be
    // processed.
    return null;
  }
  if ((options & VACOPT_ANALYZE) !== 0) {
    if (!rel_lock) {
      ereport(elevel, $c, 854, 'vacuum_open_relation')?.(errcode(50463045), errmsg("skipping analyze of \"%s\" --- lock not available", relation.relname));
    } else {
      ereport(elevel, $c, 859, 'vacuum_open_relation')?.(errcode(16908420), errmsg("skipping analyze of \"%s\" --- relation no longer exists", relation.relname));
    }
  }
  return null;
}

/**
 * Given a VacuumRelation, fill in the table OID if it wasn't specified,
 * and optionally add VacuumRelations for partitions or inheritance children.
 *
 * If a VacuumRelation does not have an OID supplied and is a partitioned
 * table, an extra entry will be added to the output for each partition.
 * Presently, only autovacuum supplies OIDs when calling vacuum(), and
 * it does not want us to expand partitioned tables.
 *
 * We take care not to modify the input data structure, but instead build
 * new VacuumRelation(s) to return.  (But note that they will reference
 * unmodified parts of the input, eg column lists.)  New data structures
 * are made in vac_context.
 */
export function expand_vacuum_rel(vrel: VacuumRelation, vac_context: MemoryContextData, options: number): List {
  let vacrels: List = null;
  let oldcontext: MemoryContextData = null;
  // If caller supplied OID, there's nothing we need do here.
  if (vrel.oid !== 0) {
    oldcontext = MemoryContextSwitchTo(vac_context);
    vacrels = lappend(vacrels, vrel);
    MemoryContextSwitchTo(oldcontext);
  } else {
    // Process a specific relation, and possibly partitions or child
    // tables thereof.
    let relid: Oid = 0;
    let tuple: HeapTupleData = null;
    let classForm: FormData_pg_class = null;
    let include_children: boolean = false;
    let is_partitioned_table: boolean = false;
    let rvr_opts: number = 0;
    // Since autovacuum workers supply OIDs when calling vacuum(), no
    // autovacuum worker should reach this code.
    // We transiently take AccessShareLock to protect the syscache lookup
    // below, as well as find_all_inheritors's expectation that the caller
    // holds some lock on the starting relation.
    rvr_opts = options & VACOPT_SKIP_LOCKED ? RVR_SKIP_LOCKED : 0;
    relid = RangeVarGetRelidExtended(vrel.relation, AccessShareLock, rvr_opts >>> 0, null, null);
    // If the lock is unavailable, emit the same log statement that
    // vacuum_rel() and analyze_rel() would.
    if (relid === 0) {
      if (options & VACOPT_VACUUM) {
        ereport(19, $c, 934, 'expand_vacuum_rel')?.(errcode(50463045), errmsg("skipping vacuum of \"%s\" --- lock not available", vrel.relation.relname));
      } else {
        ereport(19, $c, 939, 'expand_vacuum_rel')?.(errcode(50463045), errmsg("skipping analyze of \"%s\" --- lock not available", vrel.relation.relname));
      }
      return vacrels;
    }
    // To check whether the relation is a partitioned table and its
    // ownership, fetch its syscache entry.
    tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
    if (tuple === null) {
      throw elog(21, $c, 952, 'expand_vacuum_rel')("cache lookup failed for relation %u", relid);
    }
    classForm = FormData_pg_class.of(GETSTRUCT(tuple));
    // Make a returnable VacuumRelation for this rel if the user has the
    // required privileges.
    if (vacuum_is_permitted_for_relation(relid, classForm, options >>> 0)) {
      oldcontext = MemoryContextSwitchTo(vac_context);
      vacrels = lappend(vacrels, makeVacuumRelation(vrel.relation, relid, vrel.va_cols));
      MemoryContextSwitchTo(oldcontext);
    }
    // Vacuuming a partitioned table with ONLY will not do anything since
    // the partitioned table itself is empty.  Issue a warning if the user
    // requests this.
    include_children = vrel.relation.inh;
    is_partitioned_table = classForm.relkind === RELKIND_PARTITIONED_TABLE;
    if ((options & VACOPT_VACUUM) !== 0 && is_partitioned_table && !include_children) {
      ereport(19, $c, 976, 'expand_vacuum_rel')?.(errmsg("VACUUM ONLY of partitioned table \"%s\" has no effect", vrel.relation.relname));
    }
    ReleaseSysCache(tuple);
    // Unless the user has specified ONLY, make relation list entries for
    // its partitions or inheritance child tables.  Note that the list
    // returned by find_all_inheritors() includes the passed-in OID, so we
    // have to skip that.  There's no point in taking locks on the
    // individual partitions or child tables yet, and doing so would just
    // add unnecessary deadlock risk.  For this last reason, we do not yet
    // check the ownership of the partitions/tables, which get added to
    // the list to process.  Ownership will be checked later on anyway.
    if (include_children) {
      const part_oids: List = find_all_inheritors(relid, NoLock, null);
      let part_lc: ListCell = null;
      for (let part_lc__state = { l: part_oids, i: 0 } as ForEachState; part_lc__state.l !== null && part_lc__state.i < part_lc__state.l.length ? (part_lc = ListCell.at(part_lc__state.l.elements, part_lc__state.i), 1) : (part_lc = null, 0); part_lc__state.i++) {
        const part_oid: Oid = part_lc.oid_value;
        if (part_oid === relid) {
          continue;
        }
        // ignore original table
        // We omit a RangeVar since it wouldn't be appropriate to
        // complain about failure to open one of these relations
        // later.
        oldcontext = MemoryContextSwitchTo(vac_context);
        vacrels = lappend(vacrels, makeVacuumRelation(null, part_oid, vrel.va_cols));
        MemoryContextSwitchTo(oldcontext);
      }
    }
    // Release lock again.  This means that by the time we actually try to
    // process the table, it might be gone or renamed.  In the former case
    // we'll silently ignore it; in the latter case we'll process it
    // anyway, but we must beware that the RangeVar doesn't necessarily
    // identify it anymore.  This isn't ideal, perhaps, but there's little
    // practical alternative, since we're typically going to commit this
    // transaction and begin a new one between now and then.  Moreover,
    // holding locks on multiple relations would create significant risk
    // of deadlock.
    UnlockRelationOid(relid, AccessShareLock);
  }
  return vacrels;
}

/**
 * Construct a list of VacuumRelations for all vacuumable rels in
 * the current database.  The list is built in vac_context.
 */
export function get_all_vacuum_rels(vac_context: MemoryContextData, options: number): List {
  let vacrels: List = null;
  let pgclass: RelationData = null;
  let scan: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  pgclass = table_open(RelationRelationId, AccessShareLock);
  scan = table_beginscan_catalog(pgclass, 0, null);
  while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const classForm: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tuple));
    let oldcontext: MemoryContextData = null;
    const relid: Oid = classForm.oid;
    // We include partitioned tables here; depending on which operation is
    // to be performed, caller will decide whether to process or ignore
    // them.
    if (classForm.relkind !== RELKIND_RELATION && classForm.relkind !== RELKIND_MATVIEW && classForm.relkind !== RELKIND_PARTITIONED_TABLE) {
      continue;
    }
    // Skip temp relations belonging to other sessions
    if (classForm.relpersistence === RELPERSISTENCE_TEMP && !isTempOrTempToastNamespace(classForm.relnamespace)) {
      continue;
    }
    // check permissions of relation
    if (!vacuum_is_permitted_for_relation(relid, classForm, options >>> 0)) {
      continue;
    }
    // Build VacuumRelation(s) specifying the table OIDs to be processed.
    // We omit a RangeVar since it wouldn't be appropriate to complain
    // about failure to open one of these relations later.
    oldcontext = MemoryContextSwitchTo(vac_context);
    vacrels = lappend(vacrels, makeVacuumRelation(null, relid, null));
    MemoryContextSwitchTo(oldcontext);
  }
  table_endscan(scan);
  table_close(pgclass, AccessShareLock);
  return vacrels;
}

/**
 * vacuum_get_cutoffs() -- compute OldestXmin and freeze cutoff points
 *
 * The target relation and VACUUM parameters are our inputs.
 *
 * Output parameters are the cutoffs that VACUUM caller should use.
 *
 * Return value indicates if vacuumlazy.c caller should make its VACUUM
 * operation aggressive.  An aggressive VACUUM must advance relfrozenxid up to
 * FreezeLimit (at a minimum), and relminmxid up to MultiXactCutoff (at a
 * minimum).
 */
export function vacuum_get_cutoffs(rel: RelationData, params: VacuumParams, cutoffs: VacuumCutoffs): boolean {
  let freeze_min_age: number = 0;
  let multixact_freeze_min_age: number = 0;
  let freeze_table_age: number = 0;
  let multixact_freeze_table_age: number = 0;
  let effective_multixact_freeze_max_age: number = 0;
  let nextXID: TransactionId = 0;
  let safeOldestXmin: TransactionId = 0;
  let aggressiveXIDCutoff: TransactionId = 0;
  let nextMXID: MultiXactId = 0;
  let safeOldestMxact: MultiXactId = 0;
  let aggressiveMXIDCutoff: MultiXactId = 0;
  // Use mutable copies of freeze age parameters
  freeze_min_age = params.freeze_min_age;
  multixact_freeze_min_age = params.multixact_freeze_min_age;
  freeze_table_age = params.freeze_table_age;
  multixact_freeze_table_age = params.multixact_freeze_table_age;
  // Set pg_class fields in cutoffs
  cutoffs.relfrozenxid = rel.rd_rel.relfrozenxid;
  cutoffs.relminmxid = rel.rd_rel.relminmxid;
  // Acquire OldestXmin.
  //
  // We can always ignore processes running lazy vacuum.  This is because we
  // use these values only for deciding which tuples we must keep in the
  // tables.  Since lazy vacuum doesn't write its XID anywhere (usually no
  // XID assigned), it's safe to ignore it.  In theory it could be
  // problematic to ignore lazy vacuums in a full vacuum, but keep in mind
  // that only one vacuum process can be working on a particular table at
  // any time, and that each vacuum is always an independent transaction.
  cutoffs.OldestXmin = GetOldestNonRemovableTransactionId(rel);
  // Acquire OldestMxact
  cutoffs.OldestMxact = GetOldestMultiXactId();
  // Acquire next XID/next MXID values used to apply age-based settings
  nextXID = ReadNextTransactionId();
  nextMXID = ReadNextMultiXactId();
  // Also compute the multixact age for which freezing is urgent.  This is
  // normally autovacuum_multixact_freeze_max_age, but may be less if
  // multixact members are bloated.
  effective_multixact_freeze_max_age = MultiXactMemberFreezeThreshold();
  // Almost ready to set freeze output parameters; check if OldestXmin or
  // OldestMxact are held back to an unsafe degree before we start on that
  safeOldestXmin = (nextXID - (autovacuum_freeze_max_age >>> 0)) >>> 0;
  if (!(safeOldestXmin >= 3)) {
    safeOldestXmin = FirstNormalTransactionId;
  }
  safeOldestMxact = (nextMXID - (effective_multixact_freeze_max_age >>> 0)) >>> 0;
  if (safeOldestMxact < FirstMultiXactId) {
    safeOldestMxact = FirstMultiXactId;
  }
  if (TransactionIdPrecedes(cutoffs.OldestXmin, safeOldestXmin)) {
    ereport(19, $c, 1172, 'vacuum_get_cutoffs')?.(errmsg("cutoff for removing and freezing tuples is far in the past"), errhint("Close open transactions soon to avoid wraparound problems.\nYou might also need to commit or roll back old prepared transactions, or drop stale replication slots."));
  }
  if (MultiXactIdPrecedes(cutoffs.OldestMxact, safeOldestMxact)) {
    ereport(19, $c, 1177, 'vacuum_get_cutoffs')?.(errmsg("cutoff for freezing multixacts is far in the past"), errhint("Close open transactions soon to avoid wraparound problems.\nYou might also need to commit or roll back old prepared transactions."));
  }
  // Determine the minimum freeze age to use: as specified by the caller, or
  // vacuum_freeze_min_age, but in any case not more than half
  // autovacuum_freeze_max_age, so that autovacuums to prevent XID
  // wraparound won't occur too frequently.
  if (freeze_min_age < 0) {
    freeze_min_age = vacuum_freeze_min_age;
  }
  freeze_min_age = freeze_min_age < Math.trunc(autovacuum_freeze_max_age / 2) ? freeze_min_age : Math.trunc(autovacuum_freeze_max_age / 2);
  // Compute FreezeLimit, being careful to generate a normal XID
  cutoffs.FreezeLimit = (nextXID - (freeze_min_age >>> 0)) >>> 0;
  if (!(cutoffs.FreezeLimit >= 3)) {
    cutoffs.FreezeLimit = FirstNormalTransactionId;
  }
  // FreezeLimit must always be <= OldestXmin
  if (TransactionIdPrecedes(cutoffs.OldestXmin, cutoffs.FreezeLimit)) {
    cutoffs.FreezeLimit = cutoffs.OldestXmin;
  }
  // Determine the minimum multixact freeze age to use: as specified by
  // caller, or vacuum_multixact_freeze_min_age, but in any case not more
  // than half effective_multixact_freeze_max_age, so that autovacuums to
  // prevent MultiXact wraparound won't occur too frequently.
  if (multixact_freeze_min_age < 0) {
    multixact_freeze_min_age = vacuum_multixact_freeze_min_age;
  }
  multixact_freeze_min_age = multixact_freeze_min_age < Math.trunc(effective_multixact_freeze_max_age / 2) ? multixact_freeze_min_age : Math.trunc(effective_multixact_freeze_max_age / 2);
  // Compute MultiXactCutoff, being careful to generate a valid value
  cutoffs.MultiXactCutoff = (nextMXID - (multixact_freeze_min_age >>> 0)) >>> 0;
  if (cutoffs.MultiXactCutoff < FirstMultiXactId) {
    cutoffs.MultiXactCutoff = FirstMultiXactId;
  }
  // MultiXactCutoff must always be <= OldestMxact
  if (MultiXactIdPrecedes(cutoffs.OldestMxact, cutoffs.MultiXactCutoff)) {
    cutoffs.MultiXactCutoff = cutoffs.OldestMxact;
  }
  // Finally, figure out if caller needs to do an aggressive VACUUM or not.
  //
  // Determine the table freeze age to use: as specified by the caller, or
  // the value of the vacuum_freeze_table_age GUC, but in any case not more
  // than autovacuum_freeze_max_age * 0.95, so that if you have e.g nightly
  // VACUUM schedule, the nightly VACUUM gets a chance to freeze XIDs before
  // anti-wraparound autovacuum is launched.
  if (freeze_table_age < 0) {
    freeze_table_age = vacuum_freeze_table_age;
  }
  freeze_table_age = Math.trunc(freeze_table_age < autovacuum_freeze_max_age * 0.95 ? freeze_table_age : autovacuum_freeze_max_age * 0.95);
  aggressiveXIDCutoff = (nextXID - (freeze_table_age >>> 0)) >>> 0;
  if (!(aggressiveXIDCutoff >= 3)) {
    aggressiveXIDCutoff = FirstNormalTransactionId;
  }
  if (TransactionIdPrecedesOrEquals(cutoffs.relfrozenxid, aggressiveXIDCutoff)) {
    return true;
  }
  // Similar to the above, determine the table freeze age to use for
  // multixacts: as specified by the caller, or the value of the
  // vacuum_multixact_freeze_table_age GUC, but in any case not more than
  // effective_multixact_freeze_max_age * 0.95, so that if you have e.g.
  // nightly VACUUM schedule, the nightly VACUUM gets a chance to freeze
  // multixacts before anti-wraparound autovacuum is launched.
  if (multixact_freeze_table_age < 0) {
    multixact_freeze_table_age = vacuum_multixact_freeze_table_age;
  }
  multixact_freeze_table_age = Math.trunc(multixact_freeze_table_age < effective_multixact_freeze_max_age * 0.95 ? multixact_freeze_table_age : effective_multixact_freeze_max_age * 0.95);
  aggressiveMXIDCutoff = (nextMXID - (multixact_freeze_table_age >>> 0)) >>> 0;
  if (aggressiveMXIDCutoff < FirstMultiXactId) {
    aggressiveMXIDCutoff = FirstMultiXactId;
  }
  if (MultiXactIdPrecedesOrEquals(cutoffs.relminmxid, aggressiveMXIDCutoff)) {
    return true;
  }
  // Non-aggressive VACUUM
  return false;
}

/**
 * vacuum_xid_failsafe_check() -- Used by VACUUM's wraparound failsafe
 * mechanism to determine if its table's relfrozenxid and relminmxid are now
 * dangerously far in the past.
 *
 * When we return true, VACUUM caller triggers the failsafe.
 */
export function vacuum_xid_failsafe_check(cutoffs: VacuumCutoffs): boolean {
  const relfrozenxid: TransactionId = cutoffs.relfrozenxid;
  const relminmxid: MultiXactId = cutoffs.relminmxid;
  let xid_skip_limit: TransactionId = 0;
  let multi_skip_limit: MultiXactId = 0;
  let skip_index_vacuum: number = 0;
  // Determine the index skipping age to use. In any case no less than
  // autovacuum_freeze_max_age * 1.05.
  skip_index_vacuum = Math.trunc(vacuum_failsafe_age > autovacuum_freeze_max_age * 1.05 ? vacuum_failsafe_age : autovacuum_freeze_max_age * 1.05);
  xid_skip_limit = (ReadNextTransactionId() - (skip_index_vacuum >>> 0)) >>> 0;
  if (!(xid_skip_limit >= 3)) {
    xid_skip_limit = FirstNormalTransactionId;
  }
  if (TransactionIdPrecedes(relfrozenxid, xid_skip_limit)) {
    // The table's relfrozenxid is too old
    return true;
  }
  // Similar to above, determine the index skipping age to use for
  // multixact. In any case no less than autovacuum_multixact_freeze_max_age *
  // 1.05.
  skip_index_vacuum = Math.trunc(vacuum_multixact_failsafe_age > autovacuum_multixact_freeze_max_age * 1.05 ? vacuum_multixact_failsafe_age : autovacuum_multixact_freeze_max_age * 1.05);
  multi_skip_limit = (ReadNextMultiXactId() - (skip_index_vacuum >>> 0)) >>> 0;
  if (multi_skip_limit < FirstMultiXactId) {
    multi_skip_limit = FirstMultiXactId;
  }
  if (MultiXactIdPrecedes(relminmxid, multi_skip_limit)) {
    // The table's relminmxid is too old
    return true;
  }
  return false;
}

/**
 * vac_estimate_reltuples() -- estimate the new value for pg_class.reltuples
 *
 *   If we scanned the whole relation then we should just use the count of
 *   live tuples seen; but if we did not, we should not blindly extrapolate
 *   from that number, since VACUUM may have scanned a quite nonrandom
 *   subset of the table.  When we have only partial information, we take
 *   the old value of pg_class.reltuples/pg_class.relpages as a measurement
 *   of the tuple density in the unscanned pages.
 *
 *   scanned_new_pages is the number of scanned PageIsNew blocks. Such
 *   blocks contain no tuples and are not a representative sample, so
 *   exclude them from the sampled pages and sampleable population used to
 *   extrapolate reltuples.
 *
 *   Note: scanned_tuples should count only *live* tuples, since
 *   pg_class.reltuples is defined that way.
 */
export function vac_estimate_reltuples(relation: RelationData, total_pages: BlockNumber, scanned_pages: BlockNumber, scanned_new_pages: BlockNumber, scanned_tuples: number): number {
  const old_rel_pages: BlockNumber = relation.rd_rel.relpages >>> 0;
  let sampled_pages: BlockNumber = 0;
  let sampleable_pages: BlockNumber = 0;
  const old_rel_tuples: number = relation.rd_rel.reltuples;
  let old_density: number = 0;
  let unscanned_pages: number = 0;
  let total_tuples: number = 0;
  // If we did scan the whole table, just use the count as-is
  if (scanned_pages >= total_pages) {
    return scanned_tuples;
  }
  sampled_pages = (scanned_pages - scanned_new_pages) >>> 0;
  sampleable_pages = (total_pages - scanned_new_pages) >>> 0;
  // With no prior density, a tiny non-random sample is not sufficient to
  // estimate the relation's tuple count. This can happen when on-access
  // pruning marks most pages all-visible before the first VACUUM.
  if (old_rel_tuples < 0 || old_rel_pages === 0) {
    if (sampled_pages <= 1 || sampled_pages < sampleable_pages * 0.02) {
      return -1;
    }
    return floor(scanned_tuples / sampled_pages * sampleable_pages + 0.5);
  }
  // When successive VACUUM commands scan the same few pages again and
  // again, without anything from the table really changing, there is a risk
  // that our beliefs about tuple density will gradually become distorted.
  // This might be caused by vacuumlazy.c implementation details, such as
  // its tendency to always scan the last heap page.  Handle that here.
  //
  // If the relation is _exactly_ the same size according to the existing
  // pg_class entry, and only a few of its pages (less than 2%) were
  // scanned, keep the existing value of reltuples.  Also keep the existing
  // value when at most one page was scanned.  When the relation size has
  // changed, use the old density to account for the added or removed pages
  // instead of preserving a stale tuple count.
  if (old_rel_pages === total_pages && (sampled_pages <= 1 || sampled_pages < sampleable_pages * 0.02)) {
    return old_rel_tuples;
  }
  // Okay, we've covered the corner cases.  The normal calculation is to
  // convert the old measurement to a density (tuples per page), then
  // estimate the number of tuples in the unscanned pages using that figure,
  // and finally add on the number of tuples in the scanned pages.
  old_density = old_rel_tuples / old_rel_pages;
  unscanned_pages = sampleable_pages - sampled_pages;
  total_tuples = old_density * unscanned_pages + scanned_tuples;
  return floor(total_tuples + 0.5);
}

/**
 * vac_update_relstats() -- update statistics for one relation
 *
 *   Update the whole-relation statistics that are kept in its pg_class
 *   row.  There are additional stats that will be updated if we are
 *   doing ANALYZE, but we always update these stats.  This routine works
 *   for both index and heap relation entries in pg_class.
 *
 *   We violate transaction semantics here by overwriting the rel's
 *   existing pg_class tuple with the new values.  This is reasonably
 *   safe as long as we're sure that the new values are correct whether or
 *   not this transaction commits.  The reason for doing this is that if
 *   we updated these tuples in the usual way, vacuuming pg_class itself
 *   wouldn't work very well --- by the time we got done with a vacuum
 *   cycle, most of the tuples in pg_class would've been obsoleted.  Of
 *   course, this only works for fixed-size not-null columns, but these are.
 *
 *   Another reason for doing it this way is that when we are in a lazy
 *   VACUUM and have PROC_IN_VACUUM set, we mustn't do any regular updates.
 *   Somebody vacuuming pg_class might think they could delete a tuple
 *   marked with xmin = our xid.
 *
 *   In addition to fundamentally nontransactional statistics such as
 *   relpages and relallvisible, we try to maintain certain lazily-updated
 *   DDL flags such as relhasindex, by clearing them if no longer correct.
 *   It's safe to do this in VACUUM, which can't run in parallel with
 *   CREATE INDEX/RULE/TRIGGER and can't be part of a transaction block.
 *   However, it's *not* safe to do it in an ANALYZE that's within an
 *   outer transaction, because for example the current transaction might
 *   have dropped the last index; then we'd think relhasindex should be
 *   cleared, but if the transaction later rolls back this would be wrong.
 *   So we refrain from updating the DDL flags if we're inside an outer
 *   transaction.  This is OK since postponing the flag maintenance is
 *   always allowable.
 *
 *   Note: num_tuples should count only *live* tuples, since
 *   pg_class.reltuples is defined that way.
 *
 *   This routine is shared by VACUUM and ANALYZE.
 */
export function vac_update_relstats(relation: RelationData, num_pages: BlockNumber, num_tuples: number, num_all_visible_pages: BlockNumber, num_all_frozen_pages: BlockNumber, hasindex: boolean, frozenxid: TransactionId, minmulti: MultiXactId, frozenxid_updated: Arr<boolean>, minmulti_updated: Arr<boolean>, in_outer_xact: boolean): void {
  const relid: Oid = relation.rd_id;
  let rd: RelationData = null;
  const ctup = [null] as Arr<HeapTupleData>;
  const inplace_state = [null] as Arr<any>;
  let pgcform: FormData_pg_class = null;
  let dirty: boolean = false;
  let futurexid: boolean = false;
  let futuremxid: boolean = false;
  let oldfrozenxid: TransactionId = 0;
  let oldminmulti: MultiXactId = 0;
  rd = table_open(RelationRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 1);
  // Fetch a copy of the tuple to scribble on
  ScanKeyInit(key[0], Anum_pg_class_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  systable_inplace_update_begin(rd, ClassOidIndexId, true, null, 1, firstOf(key), ctup, inplace_state);
  if (ctup[0] === null) {
    throw elog(21, $c, 1483, 'vac_update_relstats')("pg_class entry for relid %u vanished during vacuuming", relid);
  }
  pgcform = FormData_pg_class.of(GETSTRUCT(ctup[0]));
  // Apply statistical updates, if any, to copied tuple
  dirty = false;
  if (pgcform.relpages !== (num_pages | 0)) {
    pgcform.relpages = num_pages | 0;
    dirty = true;
  }
  if (pgcform.reltuples !== Math.fround(num_tuples)) {
    pgcform.reltuples = Math.fround(num_tuples);
    dirty = true;
  }
  if (pgcform.relallvisible !== (num_all_visible_pages | 0)) {
    pgcform.relallvisible = num_all_visible_pages | 0;
    dirty = true;
  }
  if (pgcform.relallfrozen !== (num_all_frozen_pages | 0)) {
    pgcform.relallfrozen = num_all_frozen_pages | 0;
    dirty = true;
  }
  // Apply DDL updates, but not inside an outer transaction (see above)
  if (!in_outer_xact) {
    // If we didn't find any indexes, reset relhasindex.
    if (pgcform.relhasindex && !hasindex) {
      pgcform.relhasindex = false;
      dirty = true;
    }
    // We also clear relhasrules and relhastriggers if needed
    if (pgcform.relhasrules && relation.rd_rules === null) {
      pgcform.relhasrules = false;
      dirty = true;
    }
    if (pgcform.relhastriggers && relation.trigdesc === null) {
      pgcform.relhastriggers = false;
      dirty = true;
    }
  }
  // Update relfrozenxid, unless caller passed InvalidTransactionId
  // indicating it has no new data.
  //
  // Ordinarily, we don't let relfrozenxid go backwards.  However, if the
  // stored relfrozenxid is "in the future" then it seems best to assume
  // it's corrupt, and overwrite with the oldest remaining XID in the table.
  // This should match vac_update_datfrozenxid() concerning what we consider
  // to be "in the future".
  oldfrozenxid = pgcform.relfrozenxid;
  futurexid = false;
  if (frozenxid_updated) {
    frozenxid_updated[0] = false;
  }
  if (frozenxid >= 3 && oldfrozenxid !== frozenxid) {
    let update: boolean = false;
    if (TransactionIdPrecedes(oldfrozenxid, frozenxid)) {
      update = true;
    } else if (TransactionIdPrecedes(ReadNextTransactionId(), oldfrozenxid)) {
      futurexid = update = true;
    }
    if (update) {
      pgcform.relfrozenxid = frozenxid;
      dirty = true;
      if (frozenxid_updated) {
        frozenxid_updated[0] = true;
      }
    }
  }
  // Similarly for relminmxid
  oldminmulti = pgcform.relminmxid;
  futuremxid = false;
  if (minmulti_updated) {
    minmulti_updated[0] = false;
  }
  if (minmulti !== 0 && oldminmulti !== minmulti) {
    let update: boolean = false;
    if (MultiXactIdPrecedes(oldminmulti, minmulti)) {
      update = true;
    } else if (MultiXactIdPrecedes(ReadNextMultiXactId(), oldminmulti)) {
      futuremxid = update = true;
    }
    if (update) {
      pgcform.relminmxid = minmulti;
      dirty = true;
      if (minmulti_updated) {
        minmulti_updated[0] = true;
      }
    }
  }
  // If anything changed, write out the tuple.
  if (dirty) {
    systable_inplace_update_finish(inplace_state[0], ctup[0]);
  } else {
    systable_inplace_update_cancel(inplace_state[0]);
  }
  table_close(rd, RowExclusiveLock);
  if (futurexid) {
    ereport(19, $c, 1601, 'vac_update_relstats')?.(errcode(16779816), errmsg_internal("overwrote invalid relfrozenxid value %u with new value %u for table \"%s\"", oldfrozenxid, frozenxid, relation.rd_rel.relname.data));
  }
  if (futuremxid) {
    ereport(19, $c, 1607, 'vac_update_relstats')?.(errcode(16779816), errmsg_internal("overwrote invalid relminmxid value %u with new value %u for table \"%s\"", oldminmulti, minmulti, relation.rd_rel.relname.data));
  }
}

/**
 * vac_update_datfrozenxid() -- update pg_database.datfrozenxid for our DB
 *
 *   Update pg_database's datfrozenxid entry for our database to be the
 *   minimum of the pg_class.relfrozenxid values.
 *
 *   Similarly, update our datminmxid to be the minimum of the
 *   pg_class.relminmxid values.
 *
 *   If we are able to advance either pg_database value, also try to
 *   truncate pg_xact and pg_multixact.
 *
 *   We violate transaction semantics here by overwriting the database's
 *   existing pg_database tuple with the new values.  This is reasonably
 *   safe since the new values are correct whether or not this transaction
 *   commits.  As with vac_update_relstats, this avoids leaving dead tuples
 *   behind after a VACUUM.
 */
export function vac_update_datfrozenxid(): void {
  const tuple = [null] as Arr<HeapTupleData>;
  let dbform: FormData_pg_database = null;
  let relation: RelationData = null;
  let scan: SysScanDescData = null;
  let classTup: HeapTupleData = null;
  let newFrozenXid: TransactionId = 0;
  let newMinMulti: MultiXactId = 0;
  let lastSaneFrozenXid: TransactionId = 0;
  let lastSaneMinMulti: MultiXactId = 0;
  let bogus: boolean = false;
  let dirty: boolean = false;
  const inplace_state = [null] as Arr<any>;
  // Restrict this task to one backend per database.  This avoids race
  // conditions that would move datfrozenxid or datminmxid backward.  It
  // avoids calling vac_truncate_clog() with a datfrozenxid preceding a
  // datfrozenxid passed to an earlier vac_truncate_clog() call.
  LockDatabaseFrozenIds(ExclusiveLock);
  // Initialize the "min" calculation with
  // GetOldestNonRemovableTransactionId(), which is a reasonable
  // approximation to the minimum relfrozenxid for not-yet-committed
  // pg_class entries for new tables; see AddNewRelationTuple().  So we
  // cannot produce a wrong minimum by starting with this.
  newFrozenXid = GetOldestNonRemovableTransactionId(null);
  // Similarly, initialize the MultiXact "min" with the value that would be
  // used on pg_class for new tables.  See AddNewRelationTuple().
  newMinMulti = GetOldestMultiXactId();
  // Identify the latest relfrozenxid and relminmxid values that we could
  // validly see during the scan.  These are conservative values, but it's
  // not really worth trying to be more exact.
  lastSaneFrozenXid = ReadNextTransactionId();
  lastSaneMinMulti = ReadNextMultiXactId();
  // We must seqscan pg_class to find the minimum Xid, because there is no
  // index that can help us here.
  //
  // See vac_truncate_clog() for the race condition to prevent.
  relation = table_open(RelationRelationId, AccessShareLock);
  scan = systable_beginscan(relation, InvalidOid, false, null, 0, null);
  while ((classTup = systable_getnext(scan)) !== null) {
    const classForm: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(classTup));
    const relfrozenxid_p: Arr<TransactionId> = refAt(classForm, 136, "u32");
    const relminmxid_p: Arr<TransactionId> = refAt(classForm, 140, "u32");
    const relfrozenxid: TransactionId = relfrozenxid_p[0];
    const relminmxid: TransactionId = relminmxid_p[0];
    // Only consider relations able to hold unfrozen XIDs (anything else
    // should have InvalidTransactionId in relfrozenxid anyway).
    if (classForm.relkind !== RELKIND_RELATION && classForm.relkind !== RELKIND_MATVIEW && classForm.relkind !== RELKIND_TOASTVALUE) {
      continue;
    }
    // Some table AMs might not need per-relation xid / multixid horizons.
    // It therefore seems reasonable to allow relfrozenxid and relminmxid
    // to not be set (i.e. set to their respective Invalid*Id)
    // independently. Thus validate and compute horizon for each only if
    // set.
    //
    // If things are working properly, no relation should have a
    // relfrozenxid or relminmxid that is "in the future".  However, such
    // cases have been known to arise due to bugs in pg_upgrade.  If we
    // see any entries that are "in the future", chicken out and don't do
    // anything.  This ensures we won't truncate clog & multixact SLRUs
    // before those relations have been scanned and cleaned up.
    if (relfrozenxid !== 0) {
      // check for values in the future
      if (TransactionIdPrecedes(lastSaneFrozenXid, relfrozenxid)) {
        bogus = true;
        break;
      }
      // determine new horizon
      if (TransactionIdPrecedes(relfrozenxid, newFrozenXid)) {
        newFrozenXid = relfrozenxid;
      }
    }
    if (relminmxid !== 0) {
      // check for values in the future
      if (MultiXactIdPrecedes(lastSaneMinMulti, relminmxid)) {
        bogus = true;
        break;
      }
      // determine new horizon
      if (MultiXactIdPrecedes(relminmxid, newMinMulti)) {
        newMinMulti = relminmxid;
      }
    }
  }
  // we're done with pg_class
  systable_endscan(scan);
  table_close(relation, AccessShareLock);
  // chicken out if bogus data found
  if (bogus) {
    return;
  }
  // Now fetch the pg_database tuple we need to update.
  relation = table_open(DatabaseRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 1);
  // Fetch a copy of the tuple to scribble on.  We could check the syscache
  // tuple first.  If that concluded !dirty, we'd avoid waiting on
  // concurrent heap_update() and would avoid exclusive-locking the buffer.
  // For now, don't optimize that.
  ScanKeyInit(key[0], Anum_pg_database_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(MyDatabaseId));
  systable_inplace_update_begin(relation, DatabaseOidIndexId, true, null, 1, firstOf(key), tuple, inplace_state);
  if (tuple[0] === null) {
    throw elog(21, $c, 1788, 'vac_update_datfrozenxid')("could not find tuple for database %u", MyDatabaseId);
  }
  dbform = FormData_pg_database.of(GETSTRUCT(tuple[0]));
  // As in vac_update_relstats(), we ordinarily don't want to let
  // datfrozenxid go backward; but if it's "in the future" then it must be
  // corrupt and it seems best to overwrite it.
  if (dbform.datfrozenxid !== newFrozenXid && (TransactionIdPrecedes(dbform.datfrozenxid, newFrozenXid) || TransactionIdPrecedes(lastSaneFrozenXid, dbform.datfrozenxid))) {
    dbform.datfrozenxid = newFrozenXid;
    dirty = true;
  } else {
    newFrozenXid = dbform.datfrozenxid;
  }
  // Ditto for datminmxid
  if (dbform.datminmxid !== newMinMulti && (MultiXactIdPrecedes(dbform.datminmxid, newMinMulti) || MultiXactIdPrecedes(lastSaneMinMulti, dbform.datminmxid))) {
    dbform.datminmxid = newMinMulti;
    dirty = true;
  } else {
    newMinMulti = dbform.datminmxid;
  }
  if (dirty) {
    systable_inplace_update_finish(inplace_state[0], tuple[0]);
  } else {
    systable_inplace_update_cancel(inplace_state[0]);
  }
  heap_freetuple(tuple[0]);
  table_close(relation, RowExclusiveLock);
  // If we were able to advance datfrozenxid or datminmxid, see if we can
  // truncate pg_xact and/or pg_multixact.  Also do it if the shared
  // XID-wrap-limit info is stale, since this action will update that too.
  if (dirty || ForceTransactionIdLimitUpdate()) {
    vac_truncate_clog(newFrozenXid, newMinMulti, lastSaneFrozenXid, lastSaneMinMulti);
  }
}

/**
 * vac_truncate_clog() -- attempt to truncate the commit log
 *
 *   Scan pg_database to determine the system-wide oldest datfrozenxid,
 *   and use it to truncate the transaction commit log (pg_xact).
 *   Also update the XID wrap limit info maintained by varsup.c.
 *   Likewise for datminmxid.
 *
 *   The passed frozenXID and minMulti are the updated values for my own
 *   pg_database entry. They're used to initialize the "min" calculations.
 *   The caller also passes the "last sane" XID and MXID, since it has
 *   those at hand already.
 *
 *   This routine is only invoked when we've managed to change our
 *   DB's datfrozenxid/datminmxid values, or we found that the shared
 *   XID-wrap-limit info is stale.
 */
export function vac_truncate_clog(frozenXID: TransactionId, minMulti: MultiXactId, lastSaneFrozenXid: TransactionId, lastSaneMinMulti: MultiXactId): void {
  const nextXID: TransactionId = ReadNextTransactionId();
  let relation: RelationData = null;
  let scan: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  let oldestxid_datoid: Oid = 0;
  let minmulti_datoid: Oid = 0;
  let bogus: boolean = false;
  let frozenAlreadyWrapped: boolean = false;
  // Restrict task to one backend per cluster; see SimpleLruTruncate().
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 46).lock, LW_EXCLUSIVE);
  // init oldest datoids to sync with my frozenXID/minMulti values
  oldestxid_datoid = MyDatabaseId;
  minmulti_datoid = MyDatabaseId;
  // Scan pg_database to compute the minimum datfrozenxid/datminmxid
  //
  // Since vac_update_datfrozenxid updates datfrozenxid/datminmxid in-place,
  // the values could change while we look at them.  Fetch each one just
  // once to ensure sane behavior of the comparison logic.  (Here, as in
  // many other places, we assume that fetching or updating an XID in shared
  // storage is atomic.)
  //
  // Note: we need not worry about a race condition with new entries being
  // inserted by CREATE DATABASE.  Any such entry will have a copy of some
  // existing DB's datfrozenxid, and that source DB cannot be ours because
  // of the interlock against copying a DB containing an active backend.
  // Hence the new entry will not reduce the minimum.  Also, if two VACUUMs
  // concurrently modify the datfrozenxid's of different databases, the
  // worst possible outcome is that pg_xact is not truncated as aggressively
  // as it could be.
  relation = table_open(DatabaseRelationId, AccessShareLock);
  scan = table_beginscan_catalog(relation, 0, null);
  while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const dbform: FormData_pg_database = FormData_pg_database.of(GETSTRUCT(tuple));
    const datfrozenxid_p: Arr<TransactionId> = refAt(dbform, 84, "u32");
    const datminmxid_p: Arr<TransactionId> = refAt(dbform, 88, "u32");
    const datfrozenxid: TransactionId = datfrozenxid_p[0];
    const datminmxid: TransactionId = datminmxid_p[0];
    // If database is in the process of getting dropped, or has been
    // interrupted while doing so, no connections to it are possible
    // anymore. Therefore we don't need to take it into account here.
    // Which is good, because it can't be processed by autovacuum either.
    if (database_is_invalid_form(dbform)) {
      elog(13, $c, 1917, 'vac_truncate_clog')?.("skipping invalid database \"%s\" while computing relfrozenxid", dbform.datname.data);
      continue;
    }
    // If things are working properly, no database should have a
    // datfrozenxid or datminmxid that is "in the future".  However, such
    // cases have been known to arise due to bugs in pg_upgrade.  If we
    // see any entries that are "in the future", chicken out and don't do
    // anything.  This ensures we won't truncate clog before those
    // databases have been scanned and cleaned up.  (We will issue the
    // "already wrapped" warning if appropriate, though.)
    if (TransactionIdPrecedes(lastSaneFrozenXid, datfrozenxid) || MultiXactIdPrecedes(lastSaneMinMulti, datminmxid)) {
      bogus = true;
    }
    if (TransactionIdPrecedes(nextXID, datfrozenxid)) {
      frozenAlreadyWrapped = true;
    } else if (TransactionIdPrecedes(datfrozenxid, frozenXID)) {
      frozenXID = datfrozenxid;
      oldestxid_datoid = dbform.oid;
    }
    if (MultiXactIdPrecedes(datminmxid, minMulti)) {
      minMulti = datminmxid;
      minmulti_datoid = dbform.oid;
    }
  }
  table_endscan(scan);
  table_close(relation, AccessShareLock);
  // Do not truncate CLOG if we seem to have suffered wraparound already;
  // the computed minimum XID might be bogus.  This case should now be
  // impossible due to the defenses in GetNewTransactionId, but we keep the
  // test anyway.
  if (frozenAlreadyWrapped) {
    ereport(19, $c, 1963, 'vac_truncate_clog')?.(errmsg("some databases have not been vacuumed in over 2 billion transactions"), errdetail("You might have already suffered transaction-wraparound data loss."));
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 46).lock);
    return;
  }
  // chicken out if data is bogus in any other way
  if (bogus) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 46).lock);
    return;
  }
  // Freeze any old transaction IDs in the async notification queue before
  // CLOG truncation.
  AsyncNotifyFreezeXids(frozenXID);
  // Advance the oldest value for commit timestamps before truncating, so
  // that if a user requests a timestamp for a transaction we're truncating
  // away right after this point, they get NULL instead of an ugly "file not
  // found" error from slru.c.  This doesn't matter for xact/multixact
  // because they are not subject to arbitrary lookups from users.
  AdvanceOldestCommitTsXid(frozenXID);
  // Truncate CLOG, multixact and CommitTs to the oldest computed value.
  TruncateCLOG(frozenXID, oldestxid_datoid);
  TruncateCommitTs(frozenXID);
  TruncateMultiXact(minMulti, minmulti_datoid);
  // Update the wrap limit for GetNewTransactionId and creation of new
  // MultiXactIds.  Note: these functions will also signal the postmaster
  // for an(other) autovac cycle if needed.   XXX should we avoid possibly
  // signaling twice?
  SetTransactionIdLimit(frozenXID, oldestxid_datoid);
  SetMultiXactIdLimit(minMulti, minmulti_datoid);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 46).lock);
}

/**
 * vacuum_rel() -- vacuum one heap relation
 *
 *   relid identifies the relation to vacuum.  If relation is supplied,
 *   use the name therein for reporting any failure to open/lock the rel;
 *   do not use it once we've successfully opened the rel, since it might
 *   be stale.
 *
 *   Returns true if it's okay to proceed with a requested ANALYZE
 *   operation on this table.
 *
 *   Doing one heap at a time incurs extra overhead, since we need to
 *   check that the heap exists again just before we vacuum it.  The
 *   reason that we do this is so that vacuuming can be spread across
 *   many small transactions.  Otherwise, two-phase locking would require
 *   us to lock the entire database during one pass of the vacuum cleaner.
 *
 *   At entry and exit, we are not inside a transaction.
 */
export function vacuum_rel(relid: Oid, relation: RangeVar, params: VacuumParams, bstrategy: BufferAccessStrategyData, isTopLevel: boolean): boolean {
  let lmode: LOCKMODE = 0;
  let rel: RelationData = null;
  let priv_relid: Oid = 0;
  let toast_relid: Oid = 0;
  const save_userid = [0];
  const save_sec_context = [0];
  let save_nestlevel: number = 0;
  const toast_vacuum_params = new VacuumParams();
  // This function scribbles on the parameters, so make a copy early to
  // avoid affecting the TOAST table (if we do end up recursing to it).
  toast_vacuum_params.$set(params);
  // Begin a transaction for vacuuming this relation
  StartTransactionCommand();
  if ((params.options & VACOPT_FULL) === 0) {
    // In lazy vacuum, we can set the PROC_IN_VACUUM flag, which lets
    // other concurrent VACUUMs know that they can ignore this one while
    // determining their OldestXmin.  (The reason we don't set it during a
    // full VACUUM is exactly that we may have to run user-defined
    // functions for functional indexes, and we want to make sure that if
    // they use the snapshot set above, any tuples it requires can't get
    // removed from other tables.  An index function that depends on the
    // contents of other tables is arguably broken, but we won't break it
    // here by violating transaction semantics.)
    //
    // We also set the VACUUM_FOR_WRAPAROUND flag, which is passed down by
    // autovacuum; it's used to avoid canceling a vacuum that was invoked
    // in an emergency.
    //
    // Note: these flags remain set until CommitTransaction or
    // AbortTransaction.  We don't want to clear them until we reset
    // MyProc->xid/xmin, otherwise GetOldestNonRemovableTransactionId()
    // might appear to go backwards, which is probably Not Good.  (We also
    // set PROC_IN_VACUUM *before* taking our own snapshot, so that our
    // xmin doesn't become visible ahead of setting the flag.)
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
    MyProc.statusFlags |= PROC_IN_VACUUM;
    if (params.is_wraparound) {
      MyProc.statusFlags |= PROC_VACUUM_FOR_WRAPAROUND;
    }
    ProcGlobal.statusFlags.$put(MyProc.pgxactoff, MyProc.statusFlags);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  }
  // Need to acquire a snapshot to prevent pg_subtrans from being truncated,
  // cutoff xids in local memory wrapping around, and to have updated xmin
  // horizons.
  PushActiveSnapshot(GetTransactionSnapshot());
  // Check for user-requested abort.  Note we want this to be inside a
  // transaction, so xact.c doesn't issue useless WARNING.
  CHECK_FOR_INTERRUPTS();
  // Determine the type of lock we want --- hard exclusive lock for a FULL
  // vacuum, but just ShareUpdateExclusiveLock for concurrent vacuum. Either
  // way, we can be sure that no other backend is vacuuming the same table.
  lmode = params.options & VACOPT_FULL ? AccessExclusiveLock : ShareUpdateExclusiveLock;
  // open the relation and get the appropriate lock on it
  rel = vacuum_open_relation(relid, relation, params.options, params.log_vacuum_min_duration >= 0, lmode);
  // leave if relation could not be opened or locked
  if (rel === null) {
    PopActiveSnapshot();
    CommitTransactionCommand();
    return false;
  }
  // When recursing to a TOAST table, check privileges on the parent.  NB:
  // This is only safe to do because we hold a session lock on the main
  // relation that prevents concurrent deletion.
  if (params.toast_parent !== 0) {
    priv_relid = params.toast_parent;
  } else {
    priv_relid = rel.rd_id;
  }
  // Check if relation needs to be skipped based on privileges.  This check
  // happens also when building the relation list to vacuum for a manual
  // operation, and needs to be done additionally here as VACUUM could
  // happen across multiple transactions where privileges could have changed
  // in-between.  Make sure to only generate logs for VACUUM in this case.
  if (!vacuum_is_permitted_for_relation(priv_relid, rel.rd_rel, (params.options & 4294967293) >>> 0)) {
    relation_close(rel, lmode);
    PopActiveSnapshot();
    CommitTransactionCommand();
    return false;
  }
  // Check that it's of a vacuumable relkind.
  if (rel.rd_rel.relkind !== RELKIND_RELATION && rel.rd_rel.relkind !== RELKIND_MATVIEW && rel.rd_rel.relkind !== RELKIND_TOASTVALUE && rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    ereport(19, $c, 2154, 'vacuum_rel')?.(errmsg("skipping \"%s\" --- cannot vacuum non-tables or special system tables", rel.rd_rel.relname.data));
    relation_close(rel, lmode);
    PopActiveSnapshot();
    CommitTransactionCommand();
    return false;
  }
  // Silently ignore tables that are temp tables of other backends ---
  // trying to vacuum these will lead to great unhappiness, since their
  // contents are probably not up-to-date on disk.  (We don't throw a
  // warning here; it would just lead to chatter during a database-wide
  // VACUUM.)
  if (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp) {
    relation_close(rel, lmode);
    PopActiveSnapshot();
    CommitTransactionCommand();
    return false;
  }
  // Silently ignore partitioned tables as there is no work to be done.  The
  // useful work is on their child partitions, which have been queued up for
  // us separately.
  if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    relation_close(rel, lmode);
    PopActiveSnapshot();
    CommitTransactionCommand();
    // It's OK to proceed with ANALYZE on this table
    return true;
  }
  let lockrelid = LockRelId.alloc();
  // Get a session-level lock too. This will protect our access to the
  // relation across multiple transactions, so that we can vacuum the
  // relation's TOAST table (if any) secure in the knowledge that no one is
  // deleting the parent relation.
  //
  // NOTE: this cannot block, even if someone else is waiting for access,
  // because the lock manager knows that both lock requests are from the
  // same process.
  setPlain(lockrelid, rel.rd_lockInfo.lockRelId, 8);
  LockRelationIdForSession(lockrelid, lmode);
  // Set index_cleanup option based on index_cleanup reloption if it wasn't
  // specified in VACUUM command, or when running in an autovacuum worker
  if (params.index_cleanup === VACOPTVALUE_UNSPECIFIED) {
    let vacuum_index_cleanup: StdRdOptIndexCleanup = 0;
    if (rel.rd_options === null) {
      vacuum_index_cleanup = STDRD_OPTION_VACUUM_INDEX_CLEANUP_AUTO;
    } else {
      vacuum_index_cleanup = StdRdOptions.of(rel.rd_options).vacuum_index_cleanup;
    }
    if (vacuum_index_cleanup === STDRD_OPTION_VACUUM_INDEX_CLEANUP_AUTO) {
      params.index_cleanup = VACOPTVALUE_AUTO;
    } else if (vacuum_index_cleanup === STDRD_OPTION_VACUUM_INDEX_CLEANUP_ON) {
      params.index_cleanup = VACOPTVALUE_ENABLED;
    } else {
      params.index_cleanup = VACOPTVALUE_DISABLED;
    }
  }
  if (params.index_cleanup === VACOPTVALUE_AUTO) {
    if (testing) {
      InjectionPointRun($("vacuum-index-cleanup-auto"), null);
    }
  } else if (params.index_cleanup === VACOPTVALUE_DISABLED) {
    if (testing) {
      InjectionPointRun($("vacuum-index-cleanup-disabled"), null);
    }
  } else if (params.index_cleanup === VACOPTVALUE_ENABLED) {
    if (testing) {
      InjectionPointRun($("vacuum-index-cleanup-enabled"), null);
    }
  }
  // Check if the vacuum_max_eager_freeze_failure_rate table storage
  // parameter was specified. This overrides the GUC value.
  if (rel.rd_options !== null && StdRdOptions.of(rel.rd_options).vacuum_max_eager_freeze_failure_rate >= 0) {
    params.max_eager_freeze_failure_rate = StdRdOptions.of(rel.rd_options).vacuum_max_eager_freeze_failure_rate;
  }
  // Set truncate option based on truncate reloption or GUC if it wasn't
  // specified in VACUUM command, or when running in an autovacuum worker
  if (params.truncate === VACOPTVALUE_UNSPECIFIED) {
    const opts: StdRdOptions = StdRdOptions.of(rel.rd_options);
    if (opts !== null && (opts.vacuum_truncate | 0) !== PG_TERNARY_UNSET) {
      if ((opts.vacuum_truncate | 0) === PG_TERNARY_TRUE) {
        params.truncate = VACOPTVALUE_ENABLED;
      } else {
        params.truncate = VACOPTVALUE_DISABLED;
      }
    } else if (vacuum_truncate) {
      params.truncate = VACOPTVALUE_ENABLED;
    } else {
      params.truncate = VACOPTVALUE_DISABLED;
    }
  }
  if (params.truncate === VACOPTVALUE_AUTO) {
    if (testing) {
      InjectionPointRun($("vacuum-truncate-auto"), null);
    }
  } else if (params.truncate === VACOPTVALUE_DISABLED) {
    if (testing) {
      InjectionPointRun($("vacuum-truncate-disabled"), null);
    }
  } else if (params.truncate === VACOPTVALUE_ENABLED) {
    if (testing) {
      InjectionPointRun($("vacuum-truncate-enabled"), null);
    }
  }
  // Remember the relation's TOAST relation for later, if the caller asked
  // us to process it.  In VACUUM FULL, though, the toast table is
  // automatically rebuilt by cluster_rel so we shouldn't recurse to it,
  // unless PROCESS_MAIN is disabled.
  if ((params.options & VACOPT_PROCESS_TOAST) !== 0 && ((params.options & VACOPT_FULL) === 0 || (params.options & VACOPT_PROCESS_MAIN) === 0)) {
    toast_relid = rel.rd_rel.reltoastrelid;
  } else {
    toast_relid = InvalidOid;
  }
  // Switch to the table owner's userid, so that any index functions are run
  // as that user.  Also lock down security-restricted operations and
  // arrange to make GUC variable changes local to this command. (This is
  // unnecessary, but harmless, for lazy VACUUM.)
  GetUserIdAndSecContext(save_userid, save_sec_context);
  SetUserIdAndSecContext(rel.rd_rel.relowner, save_sec_context[0] | SECURITY_RESTRICTED_OPERATION);
  save_nestlevel = NewGUCNestLevel();
  RestrictSearchPath();
  // If PROCESS_MAIN is set (the default), it's time to vacuum the main
  // relation.  Otherwise, we can skip this part.  If processing the TOAST
  // table is required (e.g., PROCESS_TOAST is set), we force PROCESS_MAIN
  // to be set when we recurse to the TOAST table.
  if (params.options & VACOPT_PROCESS_MAIN) {
    // Do the actual work --- either FULL or "lazy" vacuum
    if (params.options & VACOPT_FULL) {
      const cluster_params = new ClusterParams();
      if ((params.options & VACOPT_VERBOSE) !== 0) {
        cluster_params.options = (cluster_params.options | CLUOPT_VERBOSE) >>> 0;
      }
      // VACUUM FULL is a variant of REPACK; see repack.c
      cluster_rel(REPACK_COMMAND_VACUUMFULL, rel, InvalidOid, cluster_params, isTopLevel);
      // cluster_rel closes the relation, but keeps lock
      rel = null;
    } else {
      table_relation_vacuum(rel, params, bstrategy);
    }
  }
  // Roll back any GUC changes executed by index functions
  AtEOXact_GUC(false, save_nestlevel);
  // Restore userid and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  // all done with this class, but hold lock until commit
  if (rel) {
    relation_close(rel, NoLock);
  }
  // Complete the transaction and free all temporary memory used.
  PopActiveSnapshot();
  CommitTransactionCommand();
  // If the relation has a secondary toast rel, vacuum that too while we
  // still hold the session lock on the main table.  Note however that
  // "analyze" will not get done on the toast table.  This is good, because
  // the toaster always uses hardcoded index access and statistics are
  // totally unimportant for toast relations.
  if (toast_relid !== InvalidOid) {
    // Force VACOPT_PROCESS_MAIN so vacuum_rel() processes it.  Likewise,
    // set toast_parent so that the privilege checks are done on the main
    // relation.  NB: This is only safe to do because we hold a session
    // lock on the main relation that prevents concurrent deletion.
    toast_vacuum_params.options = (toast_vacuum_params.options | VACOPT_PROCESS_MAIN) >>> 0;
    toast_vacuum_params.toast_parent = relid;
    vacuum_rel(toast_relid, null, toast_vacuum_params.$clone(), bstrategy, isTopLevel);
  }
  // Now release the session-level lock on the main table.
  UnlockRelationIdForSession(lockrelid, lmode);
  // Report that we really did it.
  return true;
}

/**
 * Open all the vacuumable indexes of the given relation, obtaining the
 * specified kind of lock on each.  Return an array of Relation pointers for
 * the indexes into *Irel, and the number of indexes into *nindexes.
 *
 * We consider an index vacuumable if it is marked insertable (indisready).
 * If it isn't, probably a CREATE INDEX CONCURRENTLY command failed early in
 * execution, and what we have is too corrupt to be processable.  We will
 * vacuum even if the index isn't indisvalid; this is important because in a
 * unique index, uniqueness checks will be performed anyway and had better not
 * hit dangling index pointers.
 */
export function vac_open_indexes(relation: RelationData, lockmode: LOCKMODE, nindexes: Arr<number>, Irel: Arr<Arr<RelationData>>): void {
  let indexoidlist: List = null;
  let indexoidscan: ListCell = null;
  let i: number = 0;
  indexoidlist = RelationGetIndexList(relation);
  // allocate enough memory for all indexes
  i = list_length(indexoidlist);
  if (i > 0) {
    Irel[0] = newArray(i, null);
  } else {
    Irel[0] = null;
  }
  // collect just the ready indexes
  i = 0;
  for (let indexoidscan__state = { l: indexoidlist, i: 0 } as ForEachState; indexoidscan__state.l !== null && indexoidscan__state.i < indexoidscan__state.l.length ? (indexoidscan = ListCell.at(indexoidscan__state.l.elements, indexoidscan__state.i), 1) : (indexoidscan = null, 0); indexoidscan__state.i++) {
    const indexoid: Oid = indexoidscan.oid_value;
    let indrel: RelationData = null;
    indrel = index_open(indexoid, lockmode);
    if (indrel.rd_index.indisready) {
      Irel[0][i++] = indrel;
    } else {
      index_close(indrel, lockmode);
    }
  }
  nindexes[0] = i;
  list_free(indexoidlist);
}

/**
 * Release the resources acquired by vac_open_indexes.  Optionally release
 * the locks (say NoLock to keep 'em).
 */
export function vac_close_indexes(nindexes: number, Irel: Arr<RelationData>, lockmode: LOCKMODE): void {
  if (Irel === null) {
    return;
  }
  while (nindexes--) {
    const ind: RelationData = Irel[nindexes];
    index_close(ind, lockmode);
  }
  pfree(Irel);
}

/**
 * vacuum_delay_point --- check for interrupts and cost-based delay.
 *
 * This should be called in each major loop of VACUUM processing,
 * typically once per page processed.
 */
let vacuum_delay_point$last_report_time: instr_time = new instr_time();

export function vacuum_delay_point(is_analyze: boolean): void {
  let msec: number = 0;
  // If we're holding locks or holding interrupts for some other reason,
  // don't sleep, because we don't want to hold locks any longer than
  // necessary.
  if (!(InterruptHoldoffCount === 0 && CritSectionCount === 0 && QueryCancelHoldoffCount === 0)) {
    return;
  }
  // Always check for interrupts
  CHECK_FOR_INTERRUPTS();
  if (InterruptPending) {
    return;
  }
  if (ParallelWorkerNumber >= 0) {
    // Update cost-based vacuum delay parameters for a parallel autovacuum
    // worker if any changes are detected. It might enable cost-based
    // delay so it needs to be called before VacuumCostActive check.
    parallel_vacuum_update_shared_delay_params();
  }
  if (!VacuumCostActive && ConfigReloadPending === 0) {
    return;
  }
  // Autovacuum workers should reload the configuration file if requested.
  // This allows changes to [autovacuum_]vacuum_cost_limit and
  // [autovacuum_]vacuum_cost_delay to take effect while a table is being
  // vacuumed or analyzed.
  if (ConfigReloadPending !== 0 && MyBackendType === B_AUTOVAC_WORKER) {
    set_ConfigReloadPending(0);
    ProcessConfigFile(PGC_SIGHUP);
    VacuumUpdateCosts();
    // Propagate cost-based vacuum delay parameters to shared memory if
    // any of them have changed during the config reload.
    parallel_vacuum_propagate_shared_delay_params();
  }
  // If we disabled cost-based delays after reloading the config file,
  // return.
  if (!VacuumCostActive) {
    return;
  }
  // For parallel vacuum, the delay is computed based on the shared cost
  // balance.  See compute_parallel_delay.
  if (VacuumSharedCostBalance !== null) {
    msec = compute_parallel_delay();
  } else if (VacuumCostBalance >= vacuum_cost_limit) {
    msec = vacuum_cost_delay * VacuumCostBalance / vacuum_cost_limit;
    // Avoid uselessly long delays. The cost can accumulate far higher
    // than the limit, as delays are not applied while critical locks are
    // held or interrupts are pending.
    msec = msec < vacuum_cost_delay * 4 ? msec : vacuum_cost_delay * 4;
  }
  // Nap if appropriate
  if (msec > 0) {
    let delay_start = new instr_time();
    if (track_cost_delay_timing) {
      delay_start.$set(pg_get_ticks());
    }
    pgstat_report_wait_start(WAIT_EVENT_VACUUM_DELAY);
    pg_usleep(Math.trunc(msec * 1000));
    pgstat_report_wait_end();
    if (track_cost_delay_timing) {
      let delay_end = new instr_time();
      delay_end.$set(pg_get_ticks());
      const delay = new instr_time();
      delay.ticks = 0n;
      delay.ticks = BigInt.asIntN(64, delay.ticks + BigInt.asIntN(64, delay_end.ticks - delay_start.ticks));
      // For parallel workers, we only report the delay time every once
      // in a while to avoid overloading the leader with messages and
      // interrupts.
      if (ParallelWorkerNumber >= 0) {
        // Accumulate the delay time
        parallel_vacuum_worker_delay_ns = BigInt.asIntN(64, parallel_vacuum_worker_delay_ns + pg_ticks_to_ns(delay.ticks));
        const time_since_last_report = new instr_time();
        // Calculate interval since last report
        time_since_last_report.ticks = 0n;
        time_since_last_report.ticks = BigInt.asIntN(64, time_since_last_report.ticks + BigInt.asIntN(64, delay_end.ticks - vacuum_delay_point$last_report_time.ticks));
        // If we haven't reported in a while, do so now
        if (pg_ticks_to_ns(time_since_last_report.ticks) >= 1000000000n) {
          pgstat_progress_parallel_incr_param(PROGRESS_VACUUM_DELAY_TIME, parallel_vacuum_worker_delay_ns);
          // Reset variables
          vacuum_delay_point$last_report_time.$set(delay_end);
          parallel_vacuum_worker_delay_ns = 0n;
        }
      } else if (is_analyze) {
        pgstat_progress_incr_param(PROGRESS_ANALYZE_DELAY_TIME, pg_ticks_to_ns(delay.ticks));
      } else {
        pgstat_progress_incr_param(PROGRESS_VACUUM_DELAY_TIME, pg_ticks_to_ns(delay.ticks));
      }
    }
    // We don't want to ignore postmaster death during very long vacuums
    // with vacuum_cost_delay configured.  We can't use the usual
    // WaitLatch() approach here because we want microsecond-based sleep
    // durations above.
    if (IsUnderPostmaster && !PostmasterIsAliveInternal()) {
      exit(1);
    }
    set_VacuumCostBalance(0);
    // Balance and update limit values for autovacuum workers. We must do
    // this periodically, as the number of workers across which we are
    // balancing the limit may have changed.
    //
    // TODO: There may be better criteria for determining when to do this
    // besides "check after napping".
    AutoVacuumUpdateCostLimit();
    if (MyBackendType === B_AUTOVAC_WORKER) {
      parallel_vacuum_propagate_shared_delay_params();
    }
    // Might have gotten an interrupt while sleeping
    CHECK_FOR_INTERRUPTS();
  }
}

/**
 * Computes the vacuum delay for parallel workers.
 *
 * The basic idea of a cost-based delay for parallel vacuum is to allow each
 * worker to sleep in proportion to the share of work it's done.  We achieve this
 * by allowing all parallel vacuum workers including the leader process to
 * have a shared view of cost related parameters (mainly VacuumCostBalance).
 * We allow each worker to update it as and when it has incurred any cost and
 * then based on that decide whether it needs to sleep.  We compute the time
 * to sleep for a worker based on the cost it has incurred
 * (VacuumCostBalanceLocal) and the number of active workers, as the cost
 * limit is for the whole vacuum and not for each worker, and then reduce the
 * VacuumSharedCostBalance by that amount. This avoids putting to sleep those
 * workers which have done less I/O than other workers and therefore ensure
 * that workers which are doing more I/O got throttled more.
 *
 * We allow a worker to sleep only if it has performed I/O above a certain
 * threshold, which is calculated based on the number of active workers
 * (VacuumActiveNWorkers), and the overall cost balance is more than
 * VacuumCostLimit set by the system.  Testing reveals that we achieve
 * the required throttling if we force a worker that has done more than 50%
 * of its share of work to sleep.
 */
export function compute_parallel_delay(): number {
  let msec: number = 0;
  let shared_balance: number = 0;
  let nworkers: number = 0;
  // Parallel vacuum must be active
  nworkers = pg_atomic_read_u32(VacuumActiveNWorkers) | 0;
  // At least count itself
  // Update the shared cost balance value atomically
  shared_balance = pg_atomic_add_fetch_u32(VacuumSharedCostBalance, VacuumCostBalance);
  // Compute the total local balance for the current worker
  VacuumCostBalanceLocal += VacuumCostBalance;
  if (shared_balance >= vacuum_cost_limit >>> 0 && VacuumCostBalanceLocal > 0.5 * (vacuum_cost_limit / nworkers)) {
    // Compute sleep time based on the local cost balance and nworkers
    msec = vacuum_cost_delay * VacuumCostBalanceLocal * nworkers / vacuum_cost_limit;
    // Avoid uselessly long delays, as in a non-parallel vacuum. Also
    // never sleep more than 1s at once, as sleeping any longer in
    // pg_usleep() keeps the process from responding to latches and
    // signals promptly.
    msec = msec < (vacuum_cost_delay * 4 * nworkers < 1000 ? vacuum_cost_delay * 4 * nworkers : 1000) ? msec : vacuum_cost_delay * 4 * nworkers < 1000 ? vacuum_cost_delay * 4 * nworkers : 1000;
    pg_atomic_sub_fetch_u32(VacuumSharedCostBalance, VacuumCostBalanceLocal);
    VacuumCostBalanceLocal = 0;
  }
  // Reset the local balance as we accumulated it into the shared value.
  set_VacuumCostBalance(0);
  return msec;
}

/**
 * A wrapper function of defGetBoolean().
 *
 * This function returns VACOPTVALUE_ENABLED and VACOPTVALUE_DISABLED instead
 * of true and false.
 */
export function get_vacoptval_from_boolean(def: DefElem): VacOptValue {
  return (defGetBoolean(def) ? VACOPTVALUE_ENABLED : VACOPTVALUE_DISABLED) >>> 0;
}

/**
 * vac_bulkdel_one_index() -- bulk-deletion for index relation.
 *
 * Returns bulk delete stats derived from input stats
 */
export function vac_bulkdel_one_index(ivinfo: IndexVacuumInfo, istat: IndexBulkDeleteResult, dead_items: TidStore, dead_items_info: VacDeadItemsInfo): IndexBulkDeleteResult {
  // Do bulk deletion
  istat = index_bulk_delete(ivinfo, istat, vac_tid_reaped, dead_items);
  ereport(ivinfo.message_level, $c, 2718, 'vac_bulkdel_one_index')?.(errmsg("scanned index \"%s\" to remove %ld row versions", ivinfo.index.rd_rel.relname.data, dead_items_info.num_items));
  return istat;
}

/**
 * vac_cleanup_one_index() -- do post-vacuum cleanup for index relation.
 *
 * Returns bulk delete stats derived from input stats
 */
export function vac_cleanup_one_index(ivinfo: IndexVacuumInfo, istat: IndexBulkDeleteResult): IndexBulkDeleteResult {
  istat = index_vacuum_cleanup(ivinfo, istat);
  if (istat) {
    ereport(ivinfo.message_level, $c, 2737, 'vac_cleanup_one_index')?.(errmsg("index \"%s\" now contains %.0f row versions in %u pages", ivinfo.index.rd_rel.relname.data, istat.num_index_tuples, istat.num_pages), errdetail("%.0f index row versions were removed.\n%u index pages were newly deleted.\n%u index pages are currently deleted, of which %u are currently reusable.", istat.tuples_removed, istat.pages_newly_deleted, istat.pages_deleted, istat.pages_free));
  }
  return istat;
}

/**
 * vac_tid_reaped() -- is a particular tid deletable?
 *
 *   This has the right signature to be an IndexBulkDeleteCallback.
 */
export function vac_tid_reaped(itemptr: ItemPointerData, state_: any): boolean {
  const dead_items: TidStore = state_;
  return TidStoreIsMember(dead_items, itemptr);
}
