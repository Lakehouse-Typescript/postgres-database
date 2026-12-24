// slotfuncs.c
//    Support functions for replication slots
//
// Copyright (c) 2012-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/slotfuncs.c
import { heap_form_tuple } from '../access/common/heaptuple.ts';
import { GetFlushRecPtr, GetWALAvailability, GetXLogWriteRecPtr, RecoveryInProgress, max_slot_wal_keep_size_mb, wal_keep_size_mb, wal_segment_size } from '../access/transam/xlog.ts';
import { GetXLogReplayRecPtr, PrimaryConnInfo } from '../access/transam/xlogrecovery.ts';
import { read_local_xlog_page, wal_segment_close, wal_segment_open } from '../access/transam/xlogutils.ts';
import { CheckLogicalDecodingRequirements, CreateInitDecodingContext, DecodingContextFindStartpoint, FreeDecodingContext, LogicalSlotAdvanceAndCheckSnapState } from './logical/logical.ts';
import { EnsureLogicalDecodingEnabled } from './logical/logicalctl.ts';
import { CheckAndGetDbnameFromConninfo, SyncReplicationSlots, ValidateSlotSyncParams } from './logical/slotsync.ts';
import { CheckSlotPermissions, CheckSlotRequirements, GetSlotInvalidationCauseName, MyReplicationSlot, ReplicationSlotAcquire, ReplicationSlotCreate, ReplicationSlotCtl, ReplicationSlotDrop, ReplicationSlotMarkDirty, ReplicationSlotPersist, ReplicationSlotRelease, ReplicationSlotReserveWal, ReplicationSlotSave, ReplicationSlotsComputeRequiredLSN, ReplicationSlotsComputeRequiredXmin, max_repack_replication_slots, max_replication_slots } from './slot.ts';
import { WalReceiverFunctions } from './walreceiver.ts';
import { PhysicalWakeupLogicalWalSnd } from './walsender.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../storage/lmgr/lwlock.ts';
import { ProcGlobal } from '../storage/lmgr/proc.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { load_file } from '../utils/fmgr/dfmgr.ts';
import { InitMaterializedSRF, get_call_result_type } from '../utils/fmgr/funcapi.ts';
import { cluster_name } from '../utils/misc/guc_tables.ts';
import { tuplestore_putvalues } from '../utils/sort/tuplestore.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidTransactionId } from '../../include/access/transam.ts';
import { WALAVAIL_EXTENDED, WALAVAIL_INVALID_LSN, WALAVAIL_REMOVED, WALAVAIL_RESERVED, WALAVAIL_UNRESERVED } from '../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { XLogReaderRoutine } from '../../include/access/xlogreader.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RS_EPHEMERAL, RS_INVAL_HORIZON, RS_INVAL_NONE, RS_INVAL_WAL_LEVEL, RS_PERSISTENT, RS_TEMPORARY, ReplicationSlot, SS_SKIP_NONE } from '../../include/replication/slot.ts';
import { LWLockPadded, LW_SHARED } from '../../include/storage/lwlock.ts';
import { PGPROC } from '../../include/storage/proc.ts';
import { ERROR } from '../../include/utils/elog.ts';
import { DatumGetLSN, LSNGetDatum } from '../../include/utils/pg_lsn.inline.ts';
import { TimestampTzGetDatum } from '../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, fillAs, newArray, refAt, setPlain, shr64, struct } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetName, Int32GetDatum, Int64GetDatum, NameGetDatum, ObjectIdGetDatum, TransactionIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { spinOff, spinOn } from '../../runtime/process.ts';
import type { WalReceiverConn } from './libpqwalreceiver/libpqwalreceiver.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { WALAvailability } from '../../include/access/xlog.ts';
import type { XLogRecPtr, XLogSegNo } from '../../include/access/xlogdefs.ts';
import type { NameData, TransactionId } from '../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { LogicalDecodingContext } from '../../include/replication/logical.ts';
import type { ReplicationSlotInvalidationCause } from '../../include/replication/slot.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';

/** For error reports. */
const $c = 'slotfuncs.c';

// Map SlotSyncSkipReason enum values to human-readable names.
export const SlotSyncSkipReasonNames: Arr<Ptr> = [$("none"), $("wal_not_flushed"), $("wal_or_rows_removed"), $("no_consistent_snapshot"), $("slot_invalidated")];

/**
 * Helper function for creating a new physical replication slot with
 * given arguments. Note that this function doesn't release the created
 * slot.
 *
 * If restart_lsn is a valid value, we use it without WAL reservation
 * routine. So the caller must guarantee that WAL is available.
 */
export function create_physical_replication_slot(name: Ptr, immediately_reserve: boolean, temporary: boolean, restart_lsn: XLogRecPtr): void {
  // acquire replication slot, this will check for conflicting names
  ReplicationSlotCreate(name, false, (temporary ? RS_TEMPORARY : RS_PERSISTENT) >>> 0, false, false, false, false);
  if (immediately_reserve) {
    // Reserve WAL as the user asked for it
    if (restart_lsn === 0) {
      ReplicationSlotReserveWal();
    } else {
      MyReplicationSlot.$m.setUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */, restart_lsn);
    }
    // Write this slot to disk
    ReplicationSlotMarkDirty();
    ReplicationSlotSave();
  }
}

/**
 * SQL function for creating a new physical (streaming replication)
 * replication slot.
 */
export function pg_create_physical_replication_slot(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: NameData = DatumGetName(fcinfo.args[0].value);
  const immediately_reserve: boolean = DatumGetBool(fcinfo.args[1].value);
  const temporary: boolean = DatumGetBool(fcinfo.args[2].value);
  const tupdesc = [null] as Arr<TupleDescData>;
  let tuple: HeapTupleData = null;
  let result: Datum = 0;
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 89, 'pg_create_physical_replication_slot')("return type must be a row type");
  }
  CheckSlotPermissions();
  CheckSlotRequirements(false);
  create_physical_replication_slot(name.data, immediately_reserve, temporary, InvalidXLogRecPtr);
  const values = newArray<Datum>(2, 0);
  values[0] = NameGetDatum(MyReplicationSlot.data);
  const nulls = newArray(2, false);
  nulls[0] = false;
  if (immediately_reserve) {
    values[1] = LSNGetDatum(MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */));
    nulls[1] = false;
  } else {
    nulls[1] = true;
  }
  tuple = heap_form_tuple(tupdesc[0], values, nulls);
  result = HeapTupleGetDatum(tuple);
  ReplicationSlotRelease();
  return result;
}

/**
 * Helper function for creating a new logical replication slot with
 * given arguments. Note that this function doesn't release the created
 * slot.
 *
 * When find_startpoint is false, the slot's confirmed_flush is not set; it's
 * caller's responsibility to ensure it's set to something sensible.
 */
export function create_logical_replication_slot(name: Ptr, plugin: Ptr, temporary: boolean, two_phase: boolean, failover: boolean, restart_lsn: XLogRecPtr, find_startpoint: boolean): void {
  let ctx: LogicalDecodingContext = null;
  // Acquire a logical decoding slot, this will check for conflicting names.
  // Initially create persistent slot as ephemeral - that allows us to
  // nicely handle errors during initialization because it'll get dropped if
  // this transaction fails. We'll make it persistent at the end. Temporary
  // slots can be created as temporary from beginning as they get dropped on
  // error as well.
  ReplicationSlotCreate(name, true, (temporary ? RS_TEMPORARY : RS_EPHEMERAL) >>> 0, two_phase, false, failover, false);
  // Ensure the logical decoding is enabled before initializing the logical
  // decoding context.
  EnsureLogicalDecodingEnabled();
  // Outside of recovery, holding a valid logical slot prevents logical
  // decoding from being disabled. During recovery, however, replaying a
  // status change record can disable it at any time regardless of slot
  // existence, so we cannot assert that it is still enabled here. That is
  // harmless: such a replay invalidates slots, so this slot creation fails
  // afterwards.
  // Create logical decoding context to find start point or, if we don't
  // need it, to 1) bump slot's restart_lsn and xmin 2) check plugin sanity.
  //
  // Note: when !find_startpoint this is still important, because it's at
  // this point that the output plugin is validated.
  ctx = CreateInitDecodingContext(plugin, null, false, false, restart_lsn, struct(XLogReaderRoutine, { page_read: read_local_xlog_page, segment_open: wal_segment_open, segment_close: wal_segment_close }), null, null, null);
  // just catalogs is OK
  // not repack
  // If caller needs us to determine the decoding start point, do so now.
  // This might take a while.
  if (find_startpoint) {
    DecodingContextFindStartpoint(ctx);
  }
  // don't need the decoding context anymore
  FreeDecodingContext(ctx);
}

/** SQL function for creating a new logical replication slot. */
export function pg_create_logical_replication_slot(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: NameData = DatumGetName(fcinfo.args[0].value);
  const plugin: NameData = DatumGetName(fcinfo.args[1].value);
  const temporary: boolean = DatumGetBool(fcinfo.args[2].value);
  const two_phase: boolean = DatumGetBool(fcinfo.args[3].value);
  const failover: boolean = DatumGetBool(fcinfo.args[4].value);
  let result: Datum = 0;
  const tupdesc = [null] as Arr<TupleDescData>;
  let tuple: HeapTupleData = null;
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 212, 'pg_create_logical_replication_slot')("return type must be a row type");
  }
  CheckSlotPermissions();
  CheckLogicalDecodingRequirements(false);
  create_logical_replication_slot(name.data, plugin.data, temporary, two_phase, failover, InvalidXLogRecPtr, true);
  const values = newArray<Datum>(2, 0);
  values[0] = NameGetDatum(MyReplicationSlot.data);
  values[1] = LSNGetDatum(MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 120 /* data.confirmed_flush */));
  const nulls = newArray(2, false);
  fillAs(nulls, "bool", 0, 2);
  tuple = heap_form_tuple(tupdesc[0], values, nulls);
  result = HeapTupleGetDatum(tuple);
  // ok, slot is now fully created, mark it as persistent if needed
  if (!temporary) {
    ReplicationSlotPersist();
  }
  ReplicationSlotRelease();
  return result;
}

/** SQL function for dropping a replication slot. */
export function pg_drop_replication_slot(fcinfo: FunctionCallInfoBaseData): Datum {
  const name: NameData = DatumGetName(fcinfo.args[0].value);
  CheckSlotPermissions();
  CheckSlotRequirements(false);
  ReplicationSlotDrop(name.data, true);
  return 0;
}

/**
 * pg_get_replication_slots - SQL SRF showing all replication slots
 * that currently exist on the database cluster.
 */
export function pg_get_replication_slots(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let currlsn: XLogRecPtr = 0;
  let slotno: number = 0;
  // We don't require any special permission to see this function's data
  // because nothing should be sensitive. The most critical being the slot
  // name, which shouldn't contain anything particularly sensitive.
  InitMaterializedSRF(fcinfo, 0);
  currlsn = GetXLogWriteRecPtr();
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  for (slotno = 0; slotno < max_replication_slots + max_repack_replication_slots; slotno++) {
    const slot: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, slotno);
    let walstate: WALAvailability = 0;
    let i: number = 0;
    let cause: ReplicationSlotInvalidationCause = 0;
    if (!slot.in_use) {
      continue;
    }
    // Copy slot contents while holding spinlock, then examine at leisure
    spinOn(slot.$m, slot.$o);
    let slot_contents = ReplicationSlot.alloc();
    setPlain(slot_contents, slot, 296);
    spinOff(slot.$m, slot.$o);
    const values = newArray<Datum>(21, 0);
    fillAs(values, "datum", 0, 168);
    const nulls = newArray(21, false);
    fillAs(nulls, "bool", 0, 21);
    i = 0;
    values[i++] = NameGetDatum(slot_contents.data);
    if (slot_contents.$m.getU32(slot_contents.$o + 88 /* data.database */) === InvalidOid) {
      nulls[i++] = true;
    } else {
      values[i++] = NameGetDatum(slot_contents.data.plugin);
    }
    if (slot_contents.$m.getU32(slot_contents.$o + 88 /* data.database */) === InvalidOid) {
      values[i++] = cstring_to_text($("physical")) ?? 0;
    } else {
      values[i++] = cstring_to_text($("logical")) ?? 0;
    }
    if (slot_contents.$m.getU32(slot_contents.$o + 88 /* data.database */) === InvalidOid) {
      nulls[i++] = true;
    } else {
      values[i++] = ObjectIdGetDatum(slot_contents.$m.getU32(slot_contents.$o + 88 /* data.database */));
    }
    values[i++] = BoolGetDatum(slot_contents.$m.getI32(slot_contents.$o + 92 /* data.persistency */) === RS_TEMPORARY);
    values[i++] = BoolGetDatum(slot_contents.active_proc !== -1);
    if (slot_contents.active_proc !== -1) {
      values[i++] = Int32GetDatum(PGPROC.at(ProcGlobal.allProcs, slot_contents.active_proc).pid);
    } else {
      nulls[i++] = true;
    }
    if (slot_contents.$m.getU32(slot_contents.$o + 96 /* data.xmin */) !== InvalidTransactionId) {
      values[i++] = TransactionIdGetDatum(slot_contents.$m.getU32(slot_contents.$o + 96 /* data.xmin */));
    } else {
      nulls[i++] = true;
    }
    if (slot_contents.$m.getU32(slot_contents.$o + 100 /* data.catalog_xmin */) !== InvalidTransactionId) {
      values[i++] = TransactionIdGetDatum(slot_contents.$m.getU32(slot_contents.$o + 100 /* data.catalog_xmin */));
    } else {
      nulls[i++] = true;
    }
    if (slot_contents.$m.getUn64(slot_contents.$o + 104 /* data.restart_lsn */) !== 0) {
      values[i++] = LSNGetDatum(slot_contents.$m.getUn64(slot_contents.$o + 104 /* data.restart_lsn */));
    } else {
      nulls[i++] = true;
    }
    if (slot_contents.$m.getUn64(slot_contents.$o + 120 /* data.confirmed_flush */) !== 0) {
      values[i++] = LSNGetDatum(slot_contents.$m.getUn64(slot_contents.$o + 120 /* data.confirmed_flush */));
    } else {
      nulls[i++] = true;
    }
    // If the slot has not been invalidated, test availability from
    // restart_lsn.
    if (slot_contents.$m.getI32(slot_contents.$o + 112 /* data.invalidated */) !== RS_INVAL_NONE) {
      walstate = WALAVAIL_REMOVED;
    } else {
      walstate = GetWALAvailability(slot_contents.$m.getUn64(slot_contents.$o + 104 /* data.restart_lsn */));
    }
    switch (walstate) {
      case WALAVAIL_INVALID_LSN:
        nulls[i++] = true;
        break;
      case WALAVAIL_RESERVED:
        values[i++] = cstring_to_text($("reserved")) ?? 0;
        break;
      case WALAVAIL_EXTENDED:
        values[i++] = cstring_to_text($("extended")) ?? 0;
        break;
      case WALAVAIL_UNRESERVED:
        values[i++] = cstring_to_text($("unreserved")) ?? 0;
        break;
      case WALAVAIL_REMOVED:
        // If we read the restart_lsn long enough ago, maybe that file
        // has been removed by now.  However, the walsender could have
        // moved forward enough that it jumped to another file after
        // we looked.  If checkpointer signalled the process to
        // termination, then it's definitely lost; but if a process is
        // still alive, then "unreserved" seems more appropriate.
        //
        // If we do change it, save the state for safe_wal_size below.
        if (slot_contents.$m.getUn64(slot_contents.$o + 104 /* data.restart_lsn */) !== 0) {
          let procno: ProcNumber = 0;
          spinOn(slot.$m, slot.$o);
          procno = slot.active_proc;
          slot_contents.$m.setUn64(slot_contents.$o + 104 /* data.restart_lsn */, slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */));
          spinOff(slot.$m, slot.$o);
          if (procno !== -1) {
            values[i++] = cstring_to_text($("unreserved")) ?? 0;
            walstate = WALAVAIL_UNRESERVED;
            break;
          }
        }
        values[i++] = cstring_to_text($("lost")) ?? 0;
        break;
    }
    // safe_wal_size is only computed for slots that have not been lost,
    // and only if there's a configured maximum size.
    if (walstate === WALAVAIL_REMOVED || max_slot_wal_keep_size_mb < 0) {
      nulls[i++] = true;
    } else {
      let targetSeg: XLogSegNo = 0;
      let slotKeepSegs: bigint = 0n;
      let keepSegs: bigint = 0n;
      let failSeg: XLogSegNo = 0;
      let failLSN: XLogRecPtr = 0;
      targetSeg = Math.trunc(slot_contents.$m.getUn64(slot_contents.$o + 104 /* data.restart_lsn */) / wal_segment_size);
      // determine how many segments can be kept by slots
      slotKeepSegs = BigInt.asUintN(64, BigInt(Math.trunc(max_slot_wal_keep_size_mb / Math.trunc(wal_segment_size / 1048576))));
      // ditto for wal_keep_size
      keepSegs = BigInt.asUintN(64, BigInt(Math.trunc(wal_keep_size_mb / Math.trunc(wal_segment_size / 1048576))));
      // if currpos reaches failLSN, we lose our segment
      failSeg = Number(BigInt.asUintN(64, BigInt.asUintN(64, BigInt(targetSeg) + (slotKeepSegs > keepSegs ? slotKeepSegs : keepSegs)) + 1n));
      failLSN = failSeg * wal_segment_size + 0;
      values[i++] = Int64GetDatum(BigInt(failLSN - currlsn));
    }
    values[i++] = BoolGetDatum(slot_contents.$m.getBool(slot_contents.$o + 136 /* data.two_phase */));
    if (slot_contents.$m.getBool(slot_contents.$o + 136 /* data.two_phase */) && slot_contents.$m.getUn64(slot_contents.$o + 128 /* data.two_phase_at */) !== 0) {
      values[i++] = LSNGetDatum(slot_contents.$m.getUn64(slot_contents.$o + 128 /* data.two_phase_at */));
    } else {
      nulls[i++] = true;
    }
    if (slot_contents.inactive_since > 0n) {
      values[i++] = TimestampTzGetDatum(slot_contents.inactive_since);
    } else {
      nulls[i++] = true;
    }
    cause = slot_contents.$m.getI32(slot_contents.$o + 112 /* data.invalidated */);
    if (slot_contents.$m.getU32(slot_contents.$o + 88 /* data.database */) === 0) {
      nulls[i++] = true;
    } else {
      // rows_removed and wal_level_insufficient are the only two
      // reasons for the logical slot's conflict with recovery.
      if (cause === RS_INVAL_HORIZON || cause === RS_INVAL_WAL_LEVEL) {
        values[i++] = BoolGetDatum(true);
      } else {
        values[i++] = BoolGetDatum(false);
      }
    }
    if (cause === RS_INVAL_NONE) {
      nulls[i++] = true;
    } else {
      values[i++] = cstring_to_text(GetSlotInvalidationCauseName(cause)) ?? 0;
    }
    values[i++] = BoolGetDatum(slot_contents.$m.getBool(slot_contents.$o + 202 /* data.failover */));
    values[i++] = BoolGetDatum(slot_contents.$m.getBool(slot_contents.$o + 201 /* data.synced */));
    if (slot_contents.slotsync_skip_reason === SS_SKIP_NONE) {
      nulls[i++] = true;
    } else {
      values[i++] = cstring_to_text(SlotSyncSkipReasonNames[slot_contents.slotsync_skip_reason]) ?? 0;
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  return 0;
}

/**
 * Helper function for advancing our physical replication slot forward.
 *
 * The LSN position to move to is compared simply to the slot's restart_lsn,
 * knowing that any position older than that would be removed by successive
 * checkpoints.
 */
export function pg_physical_replication_slot_advance(moveto: XLogRecPtr): XLogRecPtr {
  const startlsn: XLogRecPtr = MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */);
  let retlsn: XLogRecPtr = startlsn;
  if (startlsn < moveto) {
    spinOn(MyReplicationSlot.$m, MyReplicationSlot.$o);
    MyReplicationSlot.$m.setUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */, moveto);
    spinOff(MyReplicationSlot.$m, MyReplicationSlot.$o);
    retlsn = moveto;
    // Dirty the slot so as it is written out at the next checkpoint. Note
    // that the LSN position advanced may still be lost in the event of a
    // crash, but this makes the data consistent after a clean shutdown.
    ReplicationSlotMarkDirty();
    // Wake up logical walsenders holding logical failover slots after
    // updating the restart_lsn of the physical slot.
    PhysicalWakeupLogicalWalSnd();
  }
  return retlsn;
}

/**
 * Advance our logical replication slot forward. See
 * LogicalSlotAdvanceAndCheckSnapState for details.
 */
export function pg_logical_replication_slot_advance(moveto: XLogRecPtr): XLogRecPtr {
  return LogicalSlotAdvanceAndCheckSnapState(moveto, null);
}

/** SQL function for moving the position in a replication slot. */
export function pg_replication_slot_advance(fcinfo: FunctionCallInfoBaseData): Datum {
  const slotname: NameData = DatumGetName(fcinfo.args[0].value);
  let moveto: XLogRecPtr = DatumGetLSN(fcinfo.args[1].value);
  let endlsn: XLogRecPtr = 0;
  let minlsn: XLogRecPtr = 0;
  const tupdesc = [null] as Arr<TupleDescData>;
  let tuple: HeapTupleData = null;
  let result: Datum = 0;
  CheckSlotPermissions();
  if (moveto === 0) {
    throw ereport(21, $c, 561, 'pg_replication_slot_advance')(errcode(50856066), errmsg("invalid target WAL LSN"));
  }
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 567, 'pg_replication_slot_advance')("return type must be a row type");
  }
  // We can't move slot past what's been flushed/replayed so clamp the
  // target position accordingly.
  if (!RecoveryInProgress()) {
    moveto = moveto < GetFlushRecPtr(null) ? moveto : GetFlushRecPtr(null);
  } else {
    moveto = moveto < GetXLogReplayRecPtr(null) ? moveto : GetXLogReplayRecPtr(null);
  }
  // Acquire the slot so we "own" it
  ReplicationSlotAcquire(slotname.data, true, true);
  // A slot whose restart_lsn has never been reserved cannot be advanced
  if (MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */) === 0) {
    throw ereport(21, $c, 583, 'pg_replication_slot_advance')(errcode(325), errmsg("replication slot \"%s\" cannot be advanced", slotname.data), errdetail("This slot has never previously reserved WAL, or it has been invalidated."));
  }
  // Check if the slot is not moving backwards.  Physical slots rely simply
  // on restart_lsn as a minimum point, while logical slots have confirmed
  // consumption up to confirmed_flush, meaning that in both cases data
  // older than that is not available anymore.
  if (MyReplicationSlot.$m.getU32(MyReplicationSlot.$o + 88 /* data.database */) !== 0) {
    minlsn = MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 120 /* data.confirmed_flush */);
  } else {
    minlsn = MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */);
  }
  if (moveto < minlsn) {
    throw ereport(21, $c, 601, 'pg_replication_slot_advance')(errcode(325), errmsg("cannot advance replication slot to %X/%08X, minimum is %X/%08X", shr64(moveto, 32) >>> 0, moveto >>> 0, shr64(minlsn, 32) >>> 0, minlsn >>> 0));
  }
  // Do the actual slot update, depending on the slot type
  if (MyReplicationSlot.$m.getU32(MyReplicationSlot.$o + 88 /* data.database */) !== 0) {
    endlsn = pg_logical_replication_slot_advance(moveto);
  } else {
    endlsn = pg_physical_replication_slot_advance(moveto);
  }
  const values = newArray<Datum>(2, 0);
  values[0] = NameGetDatum(MyReplicationSlot.data);
  const nulls = newArray(2, false);
  nulls[0] = false;
  // Recompute the minimum LSN and xmin across all slots to adjust with the
  // advancing potentially done.
  ReplicationSlotsComputeRequiredXmin(false);
  ReplicationSlotsComputeRequiredLSN();
  ReplicationSlotRelease();
  // Return the reached position.
  values[1] = LSNGetDatum(endlsn);
  nulls[1] = false;
  tuple = heap_form_tuple(tupdesc[0], values, nulls);
  result = HeapTupleGetDatum(tuple);
  return result;
}

/** Helper function of copying a replication slot. */
export function copy_replication_slot(fcinfo: FunctionCallInfoBaseData, logical_slot: boolean): Datum {
  const src_name: NameData = DatumGetName(fcinfo.args[0].value);
  const dst_name: NameData = DatumGetName(fcinfo.args[1].value);
  let src: ReplicationSlot = null;
  let src_restart_lsn: XLogRecPtr = 0;
  let src_islogical: boolean = false;
  let temporary: boolean = false;
  let plugin: Ptr = null;
  let result: Datum = 0;
  const tupdesc = [null] as Arr<TupleDescData>;
  let tuple: HeapTupleData = null;
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 656, 'copy_replication_slot')("return type must be a row type");
  }
  CheckSlotPermissions();
  if (logical_slot) {
    CheckLogicalDecodingRequirements(false);
  } else {
    CheckSlotRequirements(false);
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  let first_slot_contents = ReplicationSlot.alloc();
  // We need to prevent the source slot's reserved WAL from being removed,
  // but we don't want to lock that slot for very long, and it can advance
  // in the meantime.  So obtain the source slot's data, and create a new
  // slot using its restart_lsn.  Afterwards we lock the source slot again
  // and verify that the data we copied (name, type) has not changed
  // incompatibly.  No inconvenient WAL removal can occur once the new slot
  // is created -- but since WAL removal could have occurred before we
  // managed to create the new slot, we advance the new slot's restart_lsn
  // to the source slot's updated restart_lsn the second time we lock it.
  for (let i: number = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    const s: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    if (s.in_use && strcmp(s.data.data, src_name.data) === 0) {
      // Copy the slot contents while holding spinlock
      spinOn(s.$m, s.$o);
      setPlain(first_slot_contents, s, 296);
      spinOff(s.$m, s.$o);
      src = s;
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  if (src === null) {
    throw ereport(21, $c, 696, 'copy_replication_slot')(errcode(67137668), errmsg("replication slot \"%s\" does not exist", src_name.data));
  }
  src_islogical = first_slot_contents.$m.getU32(first_slot_contents.$o + 88 /* data.database */) !== 0;
  src_restart_lsn = first_slot_contents.$m.getUn64(first_slot_contents.$o + 104 /* data.restart_lsn */);
  temporary = first_slot_contents.$m.getI32(first_slot_contents.$o + 92 /* data.persistency */) === RS_TEMPORARY;
  plugin = logical_slot ? first_slot_contents.data.plugin.data : null;
  // Check type of replication slot
  if (src_islogical !== logical_slot) {
    throw ereport(21, $c, 707, 'copy_replication_slot')(errcode(1088), src_islogical ? errmsg("cannot copy physical replication slot \"%s\" as a logical replication slot", src_name.data) : errmsg("cannot copy logical replication slot \"%s\" as a physical replication slot", src_name.data));
  }
  // Copying non-reserved slot doesn't make sense
  if (src_restart_lsn === 0) {
    throw ereport(21, $c, 717, 'copy_replication_slot')(errcode(325), errmsg("cannot copy a replication slot that doesn't reserve WAL"));
  }
  // Cannot copy an invalidated replication slot
  if (first_slot_contents.$m.getI32(first_slot_contents.$o + 112 /* data.invalidated */) !== RS_INVAL_NONE) {
    throw ereport(21, $c, 723, 'copy_replication_slot')(errcode(325), errmsg("cannot copy invalidated replication slot \"%s\"", src_name.data));
  }
  // Overwrite params from optional arguments
  if (fcinfo.nargs >= 3) {
    temporary = DatumGetBool(fcinfo.args[2].value);
  }
  if (fcinfo.nargs >= 4) {
    plugin = DatumGetName(fcinfo.args[3].value).data;
  }
  // Create new slot and acquire it
  if (logical_slot) {
    // We must not try to read WAL, since we haven't reserved it yet --
    // hence pass find_startpoint false.  confirmed_flush will be set
    // below, by copying from the source slot.
    //
    // We don't copy the failover option to prevent potential issues with
    // slot synchronization. For instance, if a slot was synchronized to
    // the standby, then dropped on the primary, and immediately recreated
    // by copying from another existing slot with much earlier restart_lsn
    // and confirmed_flush_lsn, the slot synchronization would only
    // observe the LSN of the same slot moving backward. As slot
    // synchronization does not copy the restart_lsn and
    // confirmed_flush_lsn backward (see update_local_synced_slot() for
    // details), if a failover happens before the primary's slot catches
    // up, logical replication cannot continue using the synchronized slot
    // on the promoted standby because the slot retains the restart_lsn
    // and confirmed_flush_lsn that are much later than expected.
    create_logical_replication_slot(dst_name.data, plugin, temporary, false, false, src_restart_lsn, false);
  } else {
    create_physical_replication_slot(dst_name.data, true, temporary, src_restart_lsn);
  }
  {
    // Update the destination slot to current values of the source slot;
    // recheck that the source slot is still the one we saw previously.
    let copy_effective_xmin: TransactionId = 0;
    let copy_effective_catalog_xmin: TransactionId = 0;
    let copy_xmin: TransactionId = 0;
    let copy_catalog_xmin: TransactionId = 0;
    let copy_restart_lsn: XLogRecPtr = 0;
    let copy_confirmed_flush: XLogRecPtr = 0;
    let copy_islogical: boolean = false;
    let copy_name: Ptr = null;
    // Copy data of source slot again
    spinOn(src.$m, src.$o);
    let second_slot_contents = ReplicationSlot.alloc();
    setPlain(second_slot_contents, src, 296);
    spinOff(src.$m, src.$o);
    copy_effective_xmin = second_slot_contents.effective_xmin;
    copy_effective_catalog_xmin = second_slot_contents.effective_catalog_xmin;
    copy_xmin = second_slot_contents.$m.getU32(second_slot_contents.$o + 96 /* data.xmin */);
    copy_catalog_xmin = second_slot_contents.$m.getU32(second_slot_contents.$o + 100 /* data.catalog_xmin */);
    copy_restart_lsn = second_slot_contents.$m.getUn64(second_slot_contents.$o + 104 /* data.restart_lsn */);
    copy_confirmed_flush = second_slot_contents.$m.getUn64(second_slot_contents.$o + 120 /* data.confirmed_flush */);
    // for existence check
    copy_name = second_slot_contents.data.data;
    copy_islogical = second_slot_contents.$m.getU32(second_slot_contents.$o + 88 /* data.database */) !== 0;
    // Check if the source slot still exists and is valid. We regard it as
    // invalid if the type of replication slot or name has been changed,
    // or the restart_lsn either is invalid or has gone backward. (The
    // restart_lsn could go backwards if the source slot is dropped and
    // copied from an older slot during installation.)
    //
    // Since erroring out will release and drop the destination slot we
    // don't need to release it here.
    if (copy_restart_lsn < src_restart_lsn || src_islogical !== copy_islogical || strcmp(copy_name, src_name.data) !== 0) {
      throw ereport(21, $c, 816, 'copy_replication_slot')(errmsg("could not copy replication slot \"%s\"", src_name.data), errdetail("The source replication slot was modified incompatibly during the copy operation."));
    }
    // The source slot must have a consistent snapshot
    if (src_islogical && copy_confirmed_flush === 0) {
      throw ereport(21, $c, 823, 'copy_replication_slot')(errcode(1088), errmsg("cannot copy unfinished logical replication slot \"%s\"", src_name.data), errhint("Retry when the source replication slot's confirmed_flush_lsn is valid."));
    }
    // Copying an invalid slot doesn't make sense. Note that the source
    // slot can become invalid after we create the new slot and copy the
    // data of source slot. This is possible because the operations in
    // InvalidateObsoleteReplicationSlots() are not serialized with this
    // function. Even though we can't detect such a case here, the copied
    // slot will become invalid in the next checkpoint cycle.
    if (second_slot_contents.$m.getI32(second_slot_contents.$o + 112 /* data.invalidated */) !== RS_INVAL_NONE) {
      throw ereport(21, $c, 838, 'copy_replication_slot')(errmsg("cannot copy replication slot \"%s\"", src_name.data), errdetail("The source replication slot was invalidated during the copy operation."));
    }
    // Install copied values again
    spinOn(MyReplicationSlot.$m, MyReplicationSlot.$o);
    MyReplicationSlot.effective_xmin = copy_effective_xmin;
    MyReplicationSlot.effective_catalog_xmin = copy_effective_catalog_xmin;
    MyReplicationSlot.$m.setU32(MyReplicationSlot.$o + 96 /* data.xmin */, copy_xmin);
    MyReplicationSlot.$m.setU32(MyReplicationSlot.$o + 100 /* data.catalog_xmin */, copy_catalog_xmin);
    MyReplicationSlot.$m.setUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */, copy_restart_lsn);
    MyReplicationSlot.$m.setUn64(MyReplicationSlot.$o + 120 /* data.confirmed_flush */, copy_confirmed_flush);
    spinOff(MyReplicationSlot.$m, MyReplicationSlot.$o);
    ReplicationSlotMarkDirty();
    ReplicationSlotsComputeRequiredXmin(false);
    ReplicationSlotsComputeRequiredLSN();
    ReplicationSlotSave();
  }
  // target slot fully created, mark as persistent if needed
  if (logical_slot && !temporary) {
    ReplicationSlotPersist();
  }
  const values = newArray<Datum>(2, 0);
  // All done.  Set up the return values
  values[0] = NameGetDatum(dst_name);
  const nulls = newArray(2, false);
  nulls[0] = false;
  if (MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 120 /* data.confirmed_flush */) !== 0) {
    values[1] = LSNGetDatum(MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 120 /* data.confirmed_flush */));
    nulls[1] = false;
  } else {
    nulls[1] = true;
  }
  tuple = heap_form_tuple(tupdesc[0], values, nulls);
  result = HeapTupleGetDatum(tuple);
  ReplicationSlotRelease();
  return result;
}

/** The wrappers below are all to appease opr_sanity */
export function pg_copy_logical_replication_slot_a(fcinfo: FunctionCallInfoBaseData): Datum {
  return copy_replication_slot(fcinfo, true);
}

export function pg_copy_logical_replication_slot_b(fcinfo: FunctionCallInfoBaseData): Datum {
  return copy_replication_slot(fcinfo, true);
}

export function pg_copy_logical_replication_slot_c(fcinfo: FunctionCallInfoBaseData): Datum {
  return copy_replication_slot(fcinfo, true);
}

export function pg_copy_physical_replication_slot_a(fcinfo: FunctionCallInfoBaseData): Datum {
  return copy_replication_slot(fcinfo, false);
}

export function pg_copy_physical_replication_slot_b(fcinfo: FunctionCallInfoBaseData): Datum {
  return copy_replication_slot(fcinfo, false);
}

/**
 * Synchronize failover enabled replication slots to a standby server
 * from the primary server.
 */
export function pg_sync_replication_slots(fcinfo: FunctionCallInfoBaseData): Datum {
  let wrconn: WalReceiverConn = null;
  const err = [null] as Arr<Ptr>;
  CheckSlotPermissions();
  if (!RecoveryInProgress()) {
    throw ereport(21, $c, 938, 'pg_sync_replication_slots')(errcode(325), errmsg("replication slots can only be synchronized to a standby server"));
  }
  ValidateSlotSyncParams(ERROR);
  // Load the libpq-specific functions
  load_file($("libpqwalreceiver"), false);
  CheckAndGetDbnameFromConninfo();
  const app_name = new StringInfoData();
  initStringInfo(app_name);
  if (cluster_name.$m.i8[cluster_name.$o]) {
    appendStringInfo(app_name, "%s_slotsync", cluster_name);
  } else {
    appendStringInfoString(app_name, $("slotsync"));
  }
  // Connect to the primary server.
  wrconn = WalReceiverFunctions.walrcv_connect(PrimaryConnInfo, false, false, false, app_name.data, err);
  if (wrconn === null) {
    throw ereport(21, $c, 960, 'pg_sync_replication_slots')(errcode(100663808), errmsg("synchronization worker \"%s\" could not connect to the primary server: %s", app_name.data, err[0]));
  }
  pfree(app_name.data);
  SyncReplicationSlots(wrconn);
  WalReceiverFunctions.walrcv_disconnect(wrconn);
  return 0;
}
