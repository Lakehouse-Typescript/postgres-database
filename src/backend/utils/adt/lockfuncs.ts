// lockfuncs.c
//   Functions for SQL access to various lock-manager capabilities.
//
// Copyright (c) 2002-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/adt/lockfuncs.c
import { heap_form_tuple } from '../../access/common/heaptuple.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../../access/common/tupdesc.ts';
import { BlessTupleDesc } from '../../executor/execTuples.ts';
import { GetBlockerStatusData, GetLockStatusData, GetLockTagsMethodTable, GetLockmodeName, LockAcquire, LockRelease, LockReleaseSession } from '../../storage/lmgr/lock.ts';
import { GetPredicateLockStatusData, GetSafeSnapshotBlockingPids } from '../../storage/lmgr/predicate.ts';
import { construct_array_builtin } from './arrayfuncs.ts';
import { cstring_to_text } from './varlena.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { MaxBackends, MyDatabaseId } from '../init/globals.ts';
import { BOOLOID, INT2OID, INT4OID, OIDOID, TEXTOID, TIMESTAMPTZOID, XIDOID } from '../../../include/catalog/pg_type_d.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { BlockedProcData, LOCKACQUIRE_NOT_AVAIL, LockInstanceData, MAX_LOCKMODES } from '../../../include/storage/lock.ts';
import { ExclusiveLock, NoLock, ShareLock } from '../../../include/storage/lockdefs.ts';
import { LOCKTAG, LOCKTAG_ADVISORY, LOCKTAG_APPLY_TRANSACTION, LOCKTAG_DATABASE_FROZEN_IDS, LOCKTAG_LAST_TYPE, LOCKTAG_OBJECT, LOCKTAG_PAGE, LOCKTAG_RELATION, LOCKTAG_RELATION_EXTEND, LOCKTAG_SPECULATIVE_TOKEN, LOCKTAG_TRANSACTION, LOCKTAG_TUPLE, LOCKTAG_USERLOCK, LOCKTAG_VIRTUALTRANSACTION, USER_LOCKMETHOD } from '../../../include/storage/locktag.ts';
import { PREDICATELOCKTARGETTAG, PREDLOCKTAG_PAGE, PREDLOCKTAG_RELATION, PREDLOCKTAG_TUPLE, SERIALIZABLEXACT } from '../../../include/storage/predicate_internals.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, newArray, newBytes, numbers, padArray, subArr, toInt16 } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetInt64, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum, TransactionIdGetDatum, UInt16GetDatum, UInt32GetDatum } from '../../../runtime/datum.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { LocalTransactionId } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockedProcsData, LockAcquireResult, LockData, LockMethodData } from '../../../include/storage/lock.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { PredicateLockData, PredicateLockTargetType } from '../../../include/storage/predicate_internals.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';

export const NUM_LOCK_STATUS_COLUMNS = 16;

/** Working status for pg_lock_status */
export class PG_Lock_Status extends Struct {
  /** state data from lmgr */
  lockData: LockData = null;
  /** current PROCLOCK index */
  currIdx: number = 0;
  /** state data for pred locks */
  predLockData: PredicateLockData = null;
  /** current index for pred lock */
  predLockIdx: number = 0;
  $copy(s: any): void { this.lockData = s.lockData; this.currIdx = s.currIdx; this.predLockData = s.predLockData; this.predLockIdx = s.predLockIdx; }
  $clear(): void { this.lockData = null; this.currIdx = 0; this.predLockData = null; this.predLockIdx = 0; }
  static at(p: PG_Lock_Status, i: number): PG_Lock_Status { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["lockData", 0, "ptr", 0], ["currIdx", 8, "i32", 0], ["predLockData", 16, "ptr", 0], ["predLockIdx", 24, "i32", 0]];
}

// This must match enum LockTagType!  Also, be sure to document any changes
// in the docs for the pg_locks view and update the WaitEventLOCK section in
// src/backend/utils/activity/wait_event_names.txt.
export const LockTagTypeNames: Arr<Ptr> = [$("relation"), $("extend"), $("frozenid"), $("page"), $("tuple"), $("transactionid"), $("virtualxid"), $("spectoken"), $("object"), $("userlock"), $("advisory"), $("applytransaction")];

// This must match enum PredicateLockTargetType (predicate_internals.h)
export const PredicateLockTagTypeNames: Arr<Ptr> = [$("relation"), $("page"), $("tuple")];

// Working status for pg_lock_status

// state data from lmgr

// current PROCLOCK index

// state data for pred locks

// current index for pred lock

// Number of columns in pg_locks output

/**
 * VXIDGetDatum - Construct a text representation of a VXID
 *
 * This is currently only used in pg_lock_status, so we put it here.
 */
export function VXIDGetDatum(procNumber: ProcNumber, lxid: LocalTransactionId): Datum {
  // The representation is "<procNumber>/<lxid>", decimal and unsigned
  // decimal respectively.  Note that elog.c also knows how to format a
  // vxid.
  const vxidstr = newBytes(32);
  pg_snprintf(vxidstr, 32, "%d/%u", procNumber, lxid);
  return cstring_to_text(vxidstr) ?? 0;
}

/** pg_lock_status - produce a view with one row per held or awaited lock mode */
export function pg_lock_status(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let mystatus: PG_Lock_Status = null;
  let lockData: LockData = null;
  let predLockData: PredicateLockData = null;
  if (fcinfo.flinfo.fn_extra === null) {
    let tupdesc: TupleDescData = null;
    let oldcontext: MemoryContextData = null;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // build tupdesc for result tuples
    // this had better match function's declaration in pg_proc.h
    tupdesc = CreateTemplateTupleDesc(NUM_LOCK_STATUS_COLUMNS);
    TupleDescInitEntry(tupdesc, 1, $("locktype"), TEXTOID, -1, 0);
    TupleDescInitEntry(tupdesc, 2, $("database"), OIDOID, -1, 0);
    TupleDescInitEntry(tupdesc, 3, $("relation"), OIDOID, -1, 0);
    TupleDescInitEntry(tupdesc, 4, $("page"), INT4OID, -1, 0);
    TupleDescInitEntry(tupdesc, 5, $("tuple"), INT2OID, -1, 0);
    TupleDescInitEntry(tupdesc, 6, $("virtualxid"), TEXTOID, -1, 0);
    TupleDescInitEntry(tupdesc, 7, $("transactionid"), XIDOID, -1, 0);
    TupleDescInitEntry(tupdesc, 8, $("classid"), OIDOID, -1, 0);
    TupleDescInitEntry(tupdesc, 9, $("objid"), OIDOID, -1, 0);
    TupleDescInitEntry(tupdesc, 10, $("objsubid"), INT2OID, -1, 0);
    TupleDescInitEntry(tupdesc, 11, $("virtualtransaction"), TEXTOID, -1, 0);
    TupleDescInitEntry(tupdesc, 12, $("pid"), INT4OID, -1, 0);
    TupleDescInitEntry(tupdesc, 13, $("mode"), TEXTOID, -1, 0);
    TupleDescInitEntry(tupdesc, 14, $("granted"), BOOLOID, -1, 0);
    TupleDescInitEntry(tupdesc, 15, $("fastpath"), BOOLOID, -1, 0);
    TupleDescInitEntry(tupdesc, 16, $("waitstart"), TIMESTAMPTZOID, -1, 0);
    TupleDescFinalize(tupdesc);
    funcctx.tuple_desc = BlessTupleDesc(tupdesc);
    // Collect all the locking information that we will format and send
    // out as a result set.
    mystatus = new PG_Lock_Status();
    funcctx.user_fctx = mystatus;
    mystatus.lockData = GetLockStatusData();
    mystatus.currIdx = 0;
    mystatus.predLockData = GetPredicateLockStatusData();
    mystatus.predLockIdx = 0;
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  mystatus = funcctx.user_fctx;
  lockData = mystatus.lockData;
  while (mystatus.currIdx < lockData.nelements) {
    let granted: boolean = false;
    let mode: LOCKMODE = 0;
    let locktypename: Ptr = null;
    let tuple: HeapTupleData = null;
    let result: Datum = 0;
    let instance: LockInstanceData = null;
    instance = LockInstanceData.at(lockData.locks, mystatus.currIdx);
    // Look to see if there are any held lock modes in this PROCLOCK. If
    // so, report, and destructively modify lockData so we don't report
    // again.
    granted = false;
    if (instance.holdMask) {
      for (mode = 0; mode < MAX_LOCKMODES; mode++) {
        if (instance.holdMask & 1 << mode) {
          granted = true;
          instance.holdMask &= ~(1 << mode);
          break;
        }
      }
    }
    // If no (more) held modes to report, see if PROC is waiting for a
    // lock on this lock.
    if (!granted) {
      if (instance.waitLockMode !== NoLock) {
        // Yes, so report it with proper mode
        mode = instance.waitLockMode;
        // We are now done with this PROCLOCK, so advance pointer to
        // continue with next one on next call.
        mystatus.currIdx++;
      } else {
        // Okay, we've displayed all the locks associated with this
        // PROCLOCK, proceed to the next one.
        mystatus.currIdx++;
        continue;
      }
    }
    // Form tuple with appropriate data.
    if (instance.locktag.locktag_type <= LOCKTAG_LAST_TYPE) {
      locktypename = LockTagTypeNames[instance.locktag.locktag_type];
    } else {
      const tnbuf = newBytes(32);
      pg_snprintf(tnbuf, 32, "unknown %d", instance.locktag.locktag_type);
      locktypename = tnbuf;
    }
    const values = padArray(newArray<Datum>(16, 0), [0]);
    values[0] = cstring_to_text(locktypename) ?? 0;
    const nulls = padArray(newArray(16, false), [false]);
    switch (instance.locktag.locktag_type) {
      case LOCKTAG_RELATION:
      case LOCKTAG_RELATION_EXTEND:
        values[1] = ObjectIdGetDatum(instance.locktag.locktag_field1);
        values[2] = ObjectIdGetDatum(instance.locktag.locktag_field2);
        nulls[3] = true;
        nulls[4] = true;
        nulls[5] = true;
        nulls[6] = true;
        nulls[7] = true;
        nulls[8] = true;
        nulls[9] = true;
        break;
      case LOCKTAG_DATABASE_FROZEN_IDS:
        values[1] = ObjectIdGetDatum(instance.locktag.locktag_field1);
        nulls[2] = true;
        nulls[3] = true;
        nulls[4] = true;
        nulls[5] = true;
        nulls[6] = true;
        nulls[7] = true;
        nulls[8] = true;
        nulls[9] = true;
        break;
      case LOCKTAG_PAGE:
        values[1] = ObjectIdGetDatum(instance.locktag.locktag_field1);
        values[2] = ObjectIdGetDatum(instance.locktag.locktag_field2);
        values[3] = UInt32GetDatum(instance.locktag.locktag_field3);
        nulls[4] = true;
        nulls[5] = true;
        nulls[6] = true;
        nulls[7] = true;
        nulls[8] = true;
        nulls[9] = true;
        break;
      case LOCKTAG_TUPLE:
        values[1] = ObjectIdGetDatum(instance.locktag.locktag_field1);
        values[2] = ObjectIdGetDatum(instance.locktag.locktag_field2);
        values[3] = UInt32GetDatum(instance.locktag.locktag_field3);
        values[4] = UInt16GetDatum(instance.locktag.locktag_field4);
        nulls[5] = true;
        nulls[6] = true;
        nulls[7] = true;
        nulls[8] = true;
        nulls[9] = true;
        break;
      case LOCKTAG_TRANSACTION:
        values[6] = TransactionIdGetDatum(instance.locktag.locktag_field1);
        nulls[1] = true;
        nulls[2] = true;
        nulls[3] = true;
        nulls[4] = true;
        nulls[5] = true;
        nulls[7] = true;
        nulls[8] = true;
        nulls[9] = true;
        break;
      case LOCKTAG_VIRTUALTRANSACTION:
        values[5] = VXIDGetDatum(instance.locktag.locktag_field1 | 0, instance.locktag.locktag_field2);
        nulls[1] = true;
        nulls[2] = true;
        nulls[3] = true;
        nulls[4] = true;
        nulls[6] = true;
        nulls[7] = true;
        nulls[8] = true;
        nulls[9] = true;
        break;
      case LOCKTAG_SPECULATIVE_TOKEN:
        values[6] = TransactionIdGetDatum(instance.locktag.locktag_field1);
        values[8] = ObjectIdGetDatum(instance.locktag.locktag_field2);
        nulls[1] = true;
        nulls[2] = true;
        nulls[3] = true;
        nulls[4] = true;
        nulls[5] = true;
        nulls[7] = true;
        nulls[9] = true;
        break;
      case LOCKTAG_APPLY_TRANSACTION:
        values[1] = ObjectIdGetDatum(instance.locktag.locktag_field1);
        values[8] = ObjectIdGetDatum(instance.locktag.locktag_field2);
        values[6] = ObjectIdGetDatum(instance.locktag.locktag_field3);
        values[9] = Int16GetDatum(toInt16(instance.locktag.locktag_field4));
        nulls[2] = true;
        nulls[3] = true;
        nulls[4] = true;
        nulls[5] = true;
        nulls[7] = true;
        break;
      case LOCKTAG_OBJECT:
      case LOCKTAG_USERLOCK:
      case LOCKTAG_ADVISORY:
      default: // treat unknown locktags like OBJECT
        values[1] = ObjectIdGetDatum(instance.locktag.locktag_field1);
        values[7] = ObjectIdGetDatum(instance.locktag.locktag_field2);
        values[8] = ObjectIdGetDatum(instance.locktag.locktag_field3);
        values[9] = Int16GetDatum(toInt16(instance.locktag.locktag_field4));
        nulls[2] = true;
        nulls[3] = true;
        nulls[4] = true;
        nulls[5] = true;
        nulls[6] = true;
        break;
    }
    values[10] = VXIDGetDatum(instance.vxid.procNumber, instance.vxid.localTransactionId);
    if (instance.pid !== 0) {
      values[11] = Int32GetDatum(instance.pid);
    } else {
      nulls[11] = true;
    }
    values[12] = cstring_to_text(GetLockmodeName(instance.locktag.locktag_lockmethodid, mode)) ?? 0;
    values[13] = BoolGetDatum(granted);
    values[14] = BoolGetDatum(instance.fastpath);
    if (!granted && instance.waitStart !== 0n) {
      values[15] = TimestampTzGetDatum(instance.waitStart);
    } else {
      nulls[15] = true;
    }
    tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
    result = HeapTupleGetDatum(tuple);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  // Have returned all regular locks. Now start on the SIREAD predicate
  // locks.
  predLockData = mystatus.predLockData;
  if (mystatus.predLockIdx < predLockData.nelements) {
    let lockType: PredicateLockTargetType = 0;
    const predTag: PREDICATELOCKTARGETTAG = PREDICATELOCKTARGETTAG.at(predLockData.locktags, mystatus.predLockIdx);
    const xact: SERIALIZABLEXACT = SERIALIZABLEXACT.at(predLockData.xacts, mystatus.predLockIdx);
    let tuple: HeapTupleData = null;
    let result: Datum = 0;
    mystatus.predLockIdx++;
    // Form tuple with appropriate data.
    // lock type
    lockType = (predTag.locktag_field4 !== 0 ? PREDLOCKTAG_TUPLE : predTag.locktag_field3 !== 0xffffffff ? PREDLOCKTAG_PAGE : PREDLOCKTAG_RELATION) >>> 0;
    const values = padArray(newArray<Datum>(16, 0), [0]);
    values[0] = cstring_to_text(PredicateLockTagTypeNames[lockType]) ?? 0;
    // lock target
    values[1] = ObjectIdGetDatum(predTag.locktag_field1);
    values[2] = ObjectIdGetDatum(predTag.locktag_field2);
    const nulls = padArray(newArray(16, false), [false]);
    if (lockType === PREDLOCKTAG_TUPLE) {
      values[4] = UInt16GetDatum(predTag.locktag_field4 & 0xffff);
    } else {
      nulls[4] = true;
    }
    if (lockType === PREDLOCKTAG_TUPLE || lockType === PREDLOCKTAG_PAGE) {
      values[3] = UInt32GetDatum(predTag.locktag_field3);
    } else {
      nulls[3] = true;
    }
    // these fields are targets for other types of locks
    nulls[5] = true; // virtualxid
    nulls[6] = true; // transactionid
    nulls[7] = true; // classid
    nulls[8] = true; // objid
    nulls[9] = true; // objsubid
    // lock holder
    values[10] = VXIDGetDatum(xact.$m.getI32(xact.$o /* vxid.procNumber */), xact.$m.getU32(xact.$o + 4 /* vxid.localTransactionId */));
    if (xact.pid !== 0) {
      values[11] = Int32GetDatum(xact.pid);
    } else {
      nulls[11] = true;
    }
    // Lock mode. Currently all predicate locks are SIReadLocks, which are
    // always held (never waiting) and have no fast path
    values[12] = cstring_to_text($("SIReadLock")) ?? 0;
    values[13] = BoolGetDatum(true);
    values[14] = BoolGetDatum(false);
    nulls[15] = true;
    tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
    result = HeapTupleGetDatum(tuple);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * pg_blocking_pids - produce an array of the PIDs blocking given PID
 *
 * The reported PIDs are those that hold a lock conflicting with blocked_pid's
 * current request (hard block), or are requesting such a lock and are ahead
 * of blocked_pid in the lock's wait queue (soft block).
 *
 * In parallel-query cases, we report all PIDs blocking any member of the
 * given PID's lock group, and the reported PIDs are those of the blocking
 * PIDs' lock group leaders.  This allows callers to compare the result to
 * lists of clients' pg_backend_pid() results even during a parallel query.
 *
 * Parallel query makes it possible for there to be duplicate PIDs in the
 * result (either because multiple waiters are blocked by same PID, or
 * because multiple blockers have same group leader PID).  We do not bother
 * to eliminate such duplicates from the result.
 *
 * We need not consider predicate locks here, since those don't block anything.
 */
export function pg_blocking_pids(fcinfo: FunctionCallInfoBaseData): Datum {
  const blocked_pid: number = DatumGetInt32(fcinfo.args[0].value);
  let arrayelems: Arr<Datum> = null;
  let narrayelems: number = 0;
  let lockData: BlockedProcsData = null; // state data from lmgr
  let i: number = 0;
  let j: number = 0;
  // Collect a snapshot of lock manager state
  lockData = GetBlockerStatusData(blocked_pid);
  // We can't need more output entries than there are reported PROCLOCKs
  arrayelems = newArray<Datum>(lockData.nlocks, 0);
  narrayelems = 0;
  // For each blocked proc in the lock group ...
  for (i = 0; i < lockData.nprocs; i++) {
    const bproc: BlockedProcData = BlockedProcData.at(lockData.procs, i);
    const instances: LockInstanceData = LockInstanceData.at(lockData.locks, bproc.first_lock);
    const preceding_waiters: Arr<number> = subArr(lockData.waiter_pids, bproc.first_waiter);
    let blocked_instance: LockInstanceData = null;
    let lockMethodTable: LockMethodData = null;
    let conflictMask: number = 0;
    // Locate the blocked proc's own entry in the LockInstanceData array.
    // There should be exactly one matching entry.
    blocked_instance = null;
    for (j = 0; j < bproc.num_locks; j++) {
      const instance: LockInstanceData = LockInstanceData.at(instances, j);
      if (instance.pid === bproc.pid) {
        blocked_instance = instance;
      }
    }
    lockMethodTable = GetLockTagsMethodTable(blocked_instance.locktag);
    conflictMask = lockMethodTable.conflictTab[blocked_instance.waitLockMode];
    // Now scan the PROCLOCK data for conflicting procs
    for (j = 0; j < bproc.num_locks; j++) {
      const instance: LockInstanceData = LockInstanceData.at(instances, j);
      // A proc never blocks itself, so ignore that entry
      if (instance === blocked_instance) {
        continue;
      }
      // Members of the same lock group don't block each other, either,
      // except on relation extension locks (see LockCheckConflicts()).
      if (instance.leaderPid === blocked_instance.leaderPid && blocked_instance.locktag.locktag_type !== LOCKTAG_RELATION_EXTEND) {
        continue;
      }
      if (conflictMask & instance.holdMask) {
        // hard block: blocked by lock already held by this entry
      } else if (instance.waitLockMode !== NoLock && (conflictMask & 1 << instance.waitLockMode) !== 0) {
        // conflict in lock requests; who's in front in wait queue?
        let ahead: boolean = false;
        let k: number = 0;
        for (k = 0; k < bproc.num_waiters; k++) {
          if (preceding_waiters[k] === instance.pid) {
            // soft block: this entry is ahead of blocked proc
            ahead = true;
            break;
          }
        }
        if (!ahead) {
          continue;
        }
        // not blocked by this entry
      } else {
        // not blocked by this entry
        continue;
      }
      // blocked by this entry, so emit a record
      arrayelems[narrayelems++] = Int32GetDatum(instance.leaderPid);
    }
  }
  // Assert we didn't overrun arrayelems[]
  return construct_array_builtin(arrayelems, narrayelems, 23) ?? 0;
}

/**
 * pg_safe_snapshot_blocking_pids - produce an array of the PIDs blocking
 * given PID from getting a safe snapshot
 *
 * XXX this does not consider parallel-query cases; not clear how big a
 * problem that is in practice
 */
export function pg_safe_snapshot_blocking_pids(fcinfo: FunctionCallInfoBaseData): Datum {
  const blocked_pid: number = DatumGetInt32(fcinfo.args[0].value);
  let blockers: Arr<number> = null;
  let num_blockers: number = 0;
  let blocker_datums: Arr<Datum> = null;
  // A buffer big enough for any possible blocker list without truncation
  blockers = numbers(Int32Array, MaxBackends);
  // Collect a snapshot of processes waited for by GetSafeSnapshot
  num_blockers = GetSafeSnapshotBlockingPids(blocked_pid, blockers, MaxBackends);
  // Convert int array to Datum array
  if (num_blockers > 0) {
    let i: number = 0;
    blocker_datums = newArray<Datum>(num_blockers, 0);
    for (i = 0; i < num_blockers; ++i) {
      blocker_datums[i] = Int32GetDatum(blockers[i]);
    }
  } else {
    blocker_datums = null;
  }
  return construct_array_builtin(blocker_datums, num_blockers, 23) ?? 0;
}

// Functions for manipulating advisory locks
//
// We make use of the locktag fields as follows:
//
// field1: MyDatabaseId ... ensures locks are local to each database
// field2: first of 2 int4 keys, or high-order half of an int8 key
// field3: second of 2 int4 keys, or low-order half of an int8 key
// field4: 1 if using an int8 key, 2 if using 2 int4 keys

/** pg_advisory_lock(int8) - acquire exclusive lock on an int8 key */
export function pg_advisory_lock_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: bigint = DatumGetInt64(fcinfo.args[0].value);
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = Number(BigInt.asUintN(32, key >> 32n)), tag.locktag_field3 = Number(BigInt.asUintN(32, key)), tag.locktag_field4 = 1, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  LockAcquire(tag, ExclusiveLock, true, false);
  return 0;
}

/**
 * pg_advisory_xact_lock(int8) - acquire xact scoped
 * exclusive lock on an int8 key
 */
export function pg_advisory_xact_lock_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: bigint = DatumGetInt64(fcinfo.args[0].value);
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = Number(BigInt.asUintN(32, key >> 32n)), tag.locktag_field3 = Number(BigInt.asUintN(32, key)), tag.locktag_field4 = 1, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  LockAcquire(tag, ExclusiveLock, false, false);
  return 0;
}

/** pg_advisory_lock_shared(int8) - acquire share lock on an int8 key */
export function pg_advisory_lock_shared_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: bigint = DatumGetInt64(fcinfo.args[0].value);
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = Number(BigInt.asUintN(32, key >> 32n)), tag.locktag_field3 = Number(BigInt.asUintN(32, key)), tag.locktag_field4 = 1, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  LockAcquire(tag, ShareLock, true, false);
  return 0;
}

/**
 * pg_advisory_xact_lock_shared(int8) - acquire xact scoped
 * share lock on an int8 key
 */
export function pg_advisory_xact_lock_shared_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: bigint = DatumGetInt64(fcinfo.args[0].value);
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = Number(BigInt.asUintN(32, key >> 32n)), tag.locktag_field3 = Number(BigInt.asUintN(32, key)), tag.locktag_field4 = 1, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  LockAcquire(tag, ShareLock, false, false);
  return 0;
}

/**
 * pg_try_advisory_lock(int8) - acquire exclusive lock on an int8 key, no wait
 *
 * Returns true if successful, false if lock not available
 */
export function pg_try_advisory_lock_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: bigint = DatumGetInt64(fcinfo.args[0].value);
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = Number(BigInt.asUintN(32, key >> 32n)), tag.locktag_field3 = Number(BigInt.asUintN(32, key)), tag.locktag_field4 = 1, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockAcquire(tag, ExclusiveLock, true, true);
  return BoolGetDatum(res !== LOCKACQUIRE_NOT_AVAIL);
}

/**
 * pg_try_advisory_xact_lock(int8) - acquire xact scoped
 * exclusive lock on an int8 key, no wait
 *
 * Returns true if successful, false if lock not available
 */
export function pg_try_advisory_xact_lock_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: bigint = DatumGetInt64(fcinfo.args[0].value);
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = Number(BigInt.asUintN(32, key >> 32n)), tag.locktag_field3 = Number(BigInt.asUintN(32, key)), tag.locktag_field4 = 1, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockAcquire(tag, ExclusiveLock, false, true);
  return BoolGetDatum(res !== LOCKACQUIRE_NOT_AVAIL);
}

/**
 * pg_try_advisory_lock_shared(int8) - acquire share lock on an int8 key, no wait
 *
 * Returns true if successful, false if lock not available
 */
export function pg_try_advisory_lock_shared_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: bigint = DatumGetInt64(fcinfo.args[0].value);
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = Number(BigInt.asUintN(32, key >> 32n)), tag.locktag_field3 = Number(BigInt.asUintN(32, key)), tag.locktag_field4 = 1, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockAcquire(tag, ShareLock, true, true);
  return BoolGetDatum(res !== LOCKACQUIRE_NOT_AVAIL);
}

/**
 * pg_try_advisory_xact_lock_shared(int8) - acquire xact scoped
 * share lock on an int8 key, no wait
 *
 * Returns true if successful, false if lock not available
 */
export function pg_try_advisory_xact_lock_shared_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: bigint = DatumGetInt64(fcinfo.args[0].value);
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = Number(BigInt.asUintN(32, key >> 32n)), tag.locktag_field3 = Number(BigInt.asUintN(32, key)), tag.locktag_field4 = 1, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockAcquire(tag, ShareLock, false, true);
  return BoolGetDatum(res !== LOCKACQUIRE_NOT_AVAIL);
}

/**
 * pg_advisory_unlock(int8) - release exclusive lock on an int8 key
 *
 * Returns true if successful, false if lock was not held
 */
export function pg_advisory_unlock_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: bigint = DatumGetInt64(fcinfo.args[0].value);
  let res: boolean = false;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = Number(BigInt.asUintN(32, key >> 32n)), tag.locktag_field3 = Number(BigInt.asUintN(32, key)), tag.locktag_field4 = 1, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockRelease(tag, ExclusiveLock, true);
  return BoolGetDatum(res);
}

/**
 * pg_advisory_unlock_shared(int8) - release share lock on an int8 key
 *
 * Returns true if successful, false if lock was not held
 */
export function pg_advisory_unlock_shared_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: bigint = DatumGetInt64(fcinfo.args[0].value);
  let res: boolean = false;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = Number(BigInt.asUintN(32, key >> 32n)), tag.locktag_field3 = Number(BigInt.asUintN(32, key)), tag.locktag_field4 = 1, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockRelease(tag, ShareLock, true);
  return BoolGetDatum(res);
}

/** pg_advisory_lock(int4, int4) - acquire exclusive lock on 2 int4 keys */
export function pg_advisory_lock_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const key1: number = DatumGetInt32(fcinfo.args[0].value);
  const key2: number = DatumGetInt32(fcinfo.args[1].value);
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = key1 >>> 0, tag.locktag_field3 = key2 >>> 0, tag.locktag_field4 = 2, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  LockAcquire(tag, ExclusiveLock, true, false);
  return 0;
}

/**
 * pg_advisory_xact_lock(int4, int4) - acquire xact scoped
 * exclusive lock on 2 int4 keys
 */
export function pg_advisory_xact_lock_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const key1: number = DatumGetInt32(fcinfo.args[0].value);
  const key2: number = DatumGetInt32(fcinfo.args[1].value);
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = key1 >>> 0, tag.locktag_field3 = key2 >>> 0, tag.locktag_field4 = 2, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  LockAcquire(tag, ExclusiveLock, false, false);
  return 0;
}

/** pg_advisory_lock_shared(int4, int4) - acquire share lock on 2 int4 keys */
export function pg_advisory_lock_shared_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const key1: number = DatumGetInt32(fcinfo.args[0].value);
  const key2: number = DatumGetInt32(fcinfo.args[1].value);
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = key1 >>> 0, tag.locktag_field3 = key2 >>> 0, tag.locktag_field4 = 2, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  LockAcquire(tag, ShareLock, true, false);
  return 0;
}

/**
 * pg_advisory_xact_lock_shared(int4, int4) - acquire xact scoped
 * share lock on 2 int4 keys
 */
export function pg_advisory_xact_lock_shared_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const key1: number = DatumGetInt32(fcinfo.args[0].value);
  const key2: number = DatumGetInt32(fcinfo.args[1].value);
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = key1 >>> 0, tag.locktag_field3 = key2 >>> 0, tag.locktag_field4 = 2, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  LockAcquire(tag, ShareLock, false, false);
  return 0;
}

/**
 * pg_try_advisory_lock(int4, int4) - acquire exclusive lock on 2 int4 keys, no wait
 *
 * Returns true if successful, false if lock not available
 */
export function pg_try_advisory_lock_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const key1: number = DatumGetInt32(fcinfo.args[0].value);
  const key2: number = DatumGetInt32(fcinfo.args[1].value);
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = key1 >>> 0, tag.locktag_field3 = key2 >>> 0, tag.locktag_field4 = 2, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockAcquire(tag, ExclusiveLock, true, true);
  return BoolGetDatum(res !== LOCKACQUIRE_NOT_AVAIL);
}

/**
 * pg_try_advisory_xact_lock(int4, int4) - acquire xact scoped
 * exclusive lock on 2 int4 keys, no wait
 *
 * Returns true if successful, false if lock not available
 */
export function pg_try_advisory_xact_lock_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const key1: number = DatumGetInt32(fcinfo.args[0].value);
  const key2: number = DatumGetInt32(fcinfo.args[1].value);
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = key1 >>> 0, tag.locktag_field3 = key2 >>> 0, tag.locktag_field4 = 2, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockAcquire(tag, ExclusiveLock, false, true);
  return BoolGetDatum(res !== LOCKACQUIRE_NOT_AVAIL);
}

/**
 * pg_try_advisory_lock_shared(int4, int4) - acquire share lock on 2 int4 keys, no wait
 *
 * Returns true if successful, false if lock not available
 */
export function pg_try_advisory_lock_shared_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const key1: number = DatumGetInt32(fcinfo.args[0].value);
  const key2: number = DatumGetInt32(fcinfo.args[1].value);
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = key1 >>> 0, tag.locktag_field3 = key2 >>> 0, tag.locktag_field4 = 2, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockAcquire(tag, ShareLock, true, true);
  return BoolGetDatum(res !== LOCKACQUIRE_NOT_AVAIL);
}

/**
 * pg_try_advisory_xact_lock_shared(int4, int4) - acquire xact scoped
 * share lock on 2 int4 keys, no wait
 *
 * Returns true if successful, false if lock not available
 */
export function pg_try_advisory_xact_lock_shared_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const key1: number = DatumGetInt32(fcinfo.args[0].value);
  const key2: number = DatumGetInt32(fcinfo.args[1].value);
  let res: LockAcquireResult = 0;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = key1 >>> 0, tag.locktag_field3 = key2 >>> 0, tag.locktag_field4 = 2, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockAcquire(tag, ShareLock, false, true);
  return BoolGetDatum(res !== LOCKACQUIRE_NOT_AVAIL);
}

/**
 * pg_advisory_unlock(int4, int4) - release exclusive lock on 2 int4 keys
 *
 * Returns true if successful, false if lock was not held
 */
export function pg_advisory_unlock_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const key1: number = DatumGetInt32(fcinfo.args[0].value);
  const key2: number = DatumGetInt32(fcinfo.args[1].value);
  let res: boolean = false;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = key1 >>> 0, tag.locktag_field3 = key2 >>> 0, tag.locktag_field4 = 2, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockRelease(tag, ExclusiveLock, true);
  return BoolGetDatum(res);
}

/**
 * pg_advisory_unlock_shared(int4, int4) - release share lock on 2 int4 keys
 *
 * Returns true if successful, false if lock was not held
 */
export function pg_advisory_unlock_shared_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const key1: number = DatumGetInt32(fcinfo.args[0].value);
  const key2: number = DatumGetInt32(fcinfo.args[1].value);
  let res: boolean = false;
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = key1 >>> 0, tag.locktag_field3 = key2 >>> 0, tag.locktag_field4 = 2, tag.locktag_type = LOCKTAG_ADVISORY, tag.locktag_lockmethodid = 2;
  res = LockRelease(tag, ShareLock, true);
  return BoolGetDatum(res);
}

/** pg_advisory_unlock_all() - release all advisory locks */
export function pg_advisory_unlock_all(fcinfo: FunctionCallInfoBaseData): Datum {
  LockReleaseSession(USER_LOCKMETHOD);
  return 0;
}
