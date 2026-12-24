// slot.c
//    Replication slot management.
//
//
// Copyright (c) 2012-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/replication/slot.c
//
// NOTES
//
// Replication slots are used to keep state about replication streams
// originating from this cluster.  Their primary purpose is to prevent the
// premature removal of WAL or of old tuple versions in a manner that would
// interfere with replication; they are also useful for monitoring purposes.
// Slots need to be permanent (to allow restarts), crash-safe, and allocatable
// on standbys (to support cascading setups).  The requirement that slots be
// usable on standbys precludes storing them in the system catalogs.
//
// Each replication slot gets its own directory inside the directory
// $PGDATA / PG_REPLSLOT_DIR.  Inside that directory the state file will
// contain the slot's own data.  Additional data can be stored alongside that
// file if required.  While the server is running, the state data is also
// cached in memory for efficiency.
//
// ReplicationSlotAllocationLock must be taken in exclusive mode to allocate
// or free a slot. ReplicationSlotControlLock must be taken in shared mode
// to iterate over the slots, and in exclusive mode to change the in_use flag
// of a slot.  The remaining data in each slot is protected by its mutex.
import { EnableHotStandby, GetRedoRecPtr, GetXLogInsertRecPtr, RecoveryInProgress, XLogFlush, XLogGetLastRemovedSegno, XLogSetReplicationSlotMinimumLSN, wal_level, wal_segment_size } from '../access/transam/xlog.ts';
import { GetXLogReplayRecPtr, StandbyMode } from '../access/transam/xlogrecovery.ts';
import { list_free } from '../nodes/list.ts';
import { ConfigReloadPending, set_ConfigReloadPending } from '../postmaster/interrupt.ts';
import { IsLogicalLauncher } from './logical/launcher.ts';
import { RequestDisableLogicalDecoding } from './logical/logicalctl.ts';
import { IsSyncingReplicationSlots } from './logical/slotsync.ts';
import { WalSndCtl, am_walsender, log_replication_commands } from './walsender.ts';
import { AllocateDir, CloseTransientFile, FreeDir, MakePGDirectory, OpenTransientFile, ReadDir, fsync_fname, pg_fsync } from '../storage/file/fd.ts';
import { before_shmem_exit } from '../storage/ipc/ipc.ts';
import { ProcArraySetReplicationSlotXmin, SignalRecoveryConflict } from '../storage/ipc/procarray.ts';
import { ShmemRequestStructWithOpts } from '../storage/ipc/shmem.ts';
import { LogStandbySnapshot } from '../storage/ipc/standby.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariablePrepareToSleep, ConditionVariableSleep, ConditionVariableTimedSleep } from '../storage/lmgr/condition_variable.ts';
import { LWLockAcquire, LWLockInitialize, LWLockRelease, MainLWLockArray } from '../storage/lmgr/lwlock.ts';
import { MyProc, ProcGlobal } from '../storage/lmgr/proc.ts';
import { pgstat_acquire_replslot, pgstat_create_replslot, pgstat_drop_replslot } from '../utils/activity/pgstat_replslot.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { GetCurrentTimestamp, TimestampDifference, TimestampDifferenceExceedsSeconds } from '../utils/adt/timestamp.ts';
import { SplitIdentifierString } from '../utils/adt/varlena.ts';
import { errcode, errcode_for_file_access, errdetail, errdetail_internal, errhint, errhint_internal, errmsg, errmsg_internal, format_elog_string, pre_format_elog_string } from '../utils/error/elog.ts';
import { CritSectionCount, IsBinaryUpgrade, IsUnderPostmaster, MyDatabaseId, MyProcNumber, set_CritSectionCount } from '../utils/init/globals.ts';
import { GetUserId, MyBackendType, has_rolreplication } from '../utils/init/miscinit.ts';
import { GUC_check_errcode, set_GUC_check_errdetail_string, set_GUC_check_errhint_string } from '../utils/misc/guc.ts';
import { ProcessConfigFile } from '../utils/misc/guc-file.ts';
import { InjectionPointRun, IsInjectionPointAttached } from '../utils/misc/injection_point.ts';
import { add_size, mul_size, pstrdup } from '../utils/mmgr/mcxt.ts';
import { get_dirent_type } from '../../common/file_utils.ts';
import { psprintf } from '../../common/psprintf.ts';
import { rmtree } from '../../common/rmtree.ts';
import { pg_str_endswith } from '../../common/string.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidTransactionId } from '../../include/access/transam.ts';
import { TransactionIdPrecedes, TransactionIdPrecedesOrEquals } from '../../include/access/transam.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { NameData, PG_BINARY } from '../../include/c.ts';
import { PGFILETYPE_DIR, PGFILETYPE_ERROR } from '../../include/common/file_utils.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { B_STARTUP } from '../../include/miscadmin.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RS_EPHEMERAL, RS_INVAL_HORIZON, RS_INVAL_IDLE_TIMEOUT, RS_INVAL_MAX_CAUSES, RS_INVAL_NONE, RS_INVAL_WAL_LEVEL, RS_INVAL_WAL_REMOVED, RS_PERSISTENT, RS_TEMPORARY, ReplicationSlot, ReplicationSlotCtlData, ReplicationSlotPersistentData, SS_SKIP_NONE } from '../../include/replication/slot.ts';
import { ReplicationSlotSetInactiveSince } from '../../include/replication/slot.inline.ts';
import { LWLockPadded, LWTRANCHE_REPLICATION_SLOT_IO, LW_EXCLUSIVE, LW_SHARED } from '../../include/storage/lwlock.ts';
import { PGPROC, PROC_IN_LOGICAL_DECODING } from '../../include/storage/proc.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../include/storage/shmem.ts';
import { RECOVERY_CONFLICT_LOGICALSLOT } from '../../include/storage/standby.ts';
import { ENOENT, ENOSPC, O_CREAT, O_EXCL, O_RDWR, O_WRONLY, SIGTERM, stat_ } from '../../include/system.ts';
import { DEBUG1, ERROR, LOG, WARNING } from '../../include/utils/elog.ts';
import { ERRCODE_INVALID_NAME, ERRCODE_NAME_TOO_LONG, ERRCODE_RESERVED_NAME } from '../../include/utils/errcodes.ts';
import { PGC_SIGHUP } from '../../include/utils/guc.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_REPLICATION_SLOT_DROP, WAIT_EVENT_REPLICATION_SLOT_READ, WAIT_EVENT_REPLICATION_SLOT_RESTORE_SYNC, WAIT_EVENT_REPLICATION_SLOT_SYNC, WAIT_EVENT_REPLICATION_SLOT_WRITE, WAIT_EVENT_WAIT_FOR_STANDBY_CONFIRMATION } from '../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocSome, allocator, asView, elemAt, globalRef, intPtr, memOf, memcpy, memset, newBytes, offOf, ptrTo, refAt, reserve, reserved, setPlain, shr64, signed64, sizeof, struct, structArray, viewRef } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { read, rename, stat, unlink, write } from '../../runtime/io.ts';
import { errno, set_errno, strcmp, strcpy, strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, abort, kill, spinOff, spinOn } from '../../runtime/process.ts';
import { pg_comp_crc32c_sb8 } from '../../runtime/sums.ts';
import { testing } from '../../runtime/testing.ts';
import type { XLogRecPtr, XLogSegNo } from '../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../include/c.ts';
import type { PGFileType } from '../../include/common/file_utils.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { pg_crc32c } from '../../include/port/pg_crc32c.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ReplicationSlotInvalidationCause, ReplicationSlotPersistency } from '../../include/replication/slot.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';
import type { DIR, dirent } from '../../include/system.ts';
import type { GucSource } from '../../include/utils/guc.ts';

export const SLOT_MAGIC = 17112225;
export const SLOT_VERSION = 5;
export const ReplicationSlotOnDiskV2Size = 184;
export const ReplicationSlotOnDiskConstantSize = 16;

/** Replication slot on-disk data structure. */
export class ReplicationSlotOnDisk extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get magic(): number { return this.$m.getU32(this.$o); }
  set magic(v: number) { this.$m.setU32(this.$o, v); }
  get checksum(): pg_crc32c { return this.$m.getU32(this.$o + 4); }
  set checksum(v: pg_crc32c) { this.$m.setU32(this.$o + 4, v); }
  get version(): number { return this.$m.getU32(this.$o + 8); }
  set version(v: number) { this.$m.setU32(this.$o + 8, v); }
  get length(): number { return this.$m.getU32(this.$o + 12); }
  set length(v: number) { this.$m.setU32(this.$o + 12, v); }
  get slotdata(): ReplicationSlotPersistentData { return new ReplicationSlotPersistentData(this.$m, this.$o + 16); }
  set slotdata(v: ReplicationSlotPersistentData) { this.slotdata.$set(v); }
  static of(p: any): ReplicationSlotOnDisk { return p === null || p.constructor === ReplicationSlotOnDisk ? p : p.$m !== undefined ? new ReplicationSlotOnDisk(p.$m, p.$o) : asView(ReplicationSlotOnDisk, p); }
  static at(p: Ptr, i: number): ReplicationSlotOnDisk { return new ReplicationSlotOnDisk(p.$m, p.$o + i * 200); }
  static from(p: Ptr, n: number): ReplicationSlotOnDisk { return new ReplicationSlotOnDisk(p.$m, p.$o + n); }
  static alloc(n: number = 200): ReplicationSlotOnDisk { const o = reserve(n); return new ReplicationSlotOnDisk(reserved, o); }
  static palloc(n: number = 200): ReplicationSlotOnDisk { const o = allocator.take(allocator.current(), n); return new ReplicationSlotOnDisk(reserved, o); }
  static $size = 200;
}

/**
 * Struct for the configuration of synchronized_standby_slots.
 *
 * Note: this must be a flat representation that can be held in a single chunk
 * of guc_malloc'd memory, so that it can be stored as the "extra" data for the
 * synchronized_standby_slots GUC.
 */
export class SyncStandbySlotsConfigData extends Struct {
  nslotnames: number = 0;
  slot_names: Ptr = null;
  $copy(s: any): void { this.nslotnames = s.nslotnames; }
  $clear(): void { this.nslotnames = 0; }
  static at(p: SyncStandbySlotsConfigData, i: number): SyncStandbySlotsConfigData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["nslotnames", 0, "i32", 0], ["slot_names", 4, "mem[]", -1]];
}

/** Lookup table for slot invalidation causes. */
export class SlotInvalidationCauseMap extends Struct {
  cause: ReplicationSlotInvalidationCause = 0;
  cause_name: Ptr = null;
  $copy(s: any): void { this.cause = s.cause; this.cause_name = s.cause_name; }
  $clear(): void { this.cause = 0; this.cause_name = null; }
  static at(p: SlotInvalidationCauseMap, i: number): SlotInvalidationCauseMap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cause", 0, "e32", 0], ["cause_name", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'slot.c';

// Replication slot on-disk data structure.
// first part of this struct needs to be version independent
// data not covered by checksum
// data covered by checksum
// The actual data in the slot that follows can differ based on the above
// 'version'.
// Struct for the configuration of synchronized_standby_slots.
//
// Note: this must be a flat representation that can be held in a single chunk
// of guc_malloc'd memory, so that it can be stored as the "extra" data for the
// synchronized_standby_slots GUC.
// Number of slot names in the slot_names[]
// slot_names contains 'nslotnames' consecutive null-terminated C strings.
// Lookup table for slot invalidation causes.
export const SlotInvalidationCauses: SlotInvalidationCauseMap[] = structArray(SlotInvalidationCauseMap, 5, [{ cause: RS_INVAL_NONE, cause_name: $("none") }, { cause: RS_INVAL_WAL_REMOVED, cause_name: $("wal_removed") }, { cause: RS_INVAL_HORIZON, cause_name: $("rows_removed") }, { cause: RS_INVAL_WAL_LEVEL, cause_name: $("wal_level_insufficient") }, { cause: RS_INVAL_IDLE_TIMEOUT, cause_name: $("idle_timeout") }]);

// Ensure that the lookup table is up-to-date with the enums defined in
// ReplicationSlotInvalidationCause.
// size of version independent data
// size of the part of the slot not covered by the checksum
// size of the part covered by the checksum
// size of the slot data that is version dependent
// format identifier
// version for new files
// Control array for replication slot management
export let ReplicationSlotCtl: ReplicationSlotCtlData = null;
export function set_ReplicationSlotCtl(v: ReplicationSlotCtlData): ReplicationSlotCtlData { return (ReplicationSlotCtl = v); }

export const ReplicationSlotsShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: ReplicationSlotsShmemRequest, init_fn: ReplicationSlotsShmemInit });

// My backend's replication slot in the shared memory array
export let MyReplicationSlot: ReplicationSlot = null;
export function set_MyReplicationSlot(v: ReplicationSlot): ReplicationSlot { return (MyReplicationSlot = v); }

// GUC variables
export let max_replication_slots: number = 10;
export function set_max_replication_slots(v: number): number { return (max_replication_slots = v); }

// the maximum number of replication
// slots
export let max_repack_replication_slots: number = 5;
export function set_max_repack_replication_slots(v: number): number { return (max_repack_replication_slots = v); }

// the maximum number of slots
// for REPACK
// Invalidate replication slots that have remained idle longer than this
// duration; '0' disables it.
export let idle_replication_slot_timeout_secs: number = 0;
export function set_idle_replication_slot_timeout_secs(v: number): number { return (idle_replication_slot_timeout_secs = v); }

// This GUC lists streaming replication standby server slot names that
// logical WAL sender processes will wait for.
export let synchronized_standby_slots: Ptr = null;
export function set_synchronized_standby_slots(v: Ptr): Ptr { return (synchronized_standby_slots = v); }

// This is the parsed and cached configuration for synchronized_standby_slots
export let synchronized_standby_slots_config: SyncStandbySlotsConfigData = null;
export function set_synchronized_standby_slots_config(v: SyncStandbySlotsConfigData): SyncStandbySlotsConfigData { return (synchronized_standby_slots_config = v); }

// Oldest LSN that has been confirmed to be flushed to the standbys
// corresponding to the physical slots specified in the synchronized_standby_slots GUC.
export let ss_oldest_flush_lsn: XLogRecPtr = InvalidXLogRecPtr;
export function set_ss_oldest_flush_lsn(v: XLogRecPtr): XLogRecPtr { return (ss_oldest_flush_lsn = v); }

// internal persistency functions

/** Register shared memory space needed for replication slots. */
export function ReplicationSlotsShmemRequest(arg: any): void {
  let size: number = 0;
  if (max_replication_slots + max_repack_replication_slots === 0) {
    return;
  }
  size = 0 /* replication_slots */;
  size = add_size(size, mul_size(max_replication_slots + max_repack_replication_slots, ReplicationSlot.$size));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("ReplicationSlot Ctl"), size: signed64(size), ptr: viewRef(globalRef(() => ReplicationSlotCtl, (v) => { ReplicationSlotCtl = v; }, "ptr"), ReplicationSlotCtlData) }));
}

/** Initialize shared memory for replication slots. */
export function ReplicationSlotsShmemInit(arg: any): void {
  for (let i: number = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    const slot: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    // everything else is zeroed by the memset above
    slot.active_proc = -1;
    SpinLockInit(refAt(slot, 0, "i32"));
    LWLockInitialize(slot.io_in_progress_lock, LWTRANCHE_REPLICATION_SLOT_IO);
    ConditionVariableInit(slot.active_cv);
  }
}

/** Register the callback for replication slot cleanup and releasing. */
export function ReplicationSlotInitialize(): void {
  before_shmem_exit(ReplicationSlotShmemExit, 0);
}

/** Release and cleanup replication slots. */
export function ReplicationSlotShmemExit(code: number, arg: Datum): void {
  // Make sure active replication slots are released
  if (MyReplicationSlot !== null) {
    ReplicationSlotRelease();
  }
  // Also cleanup all the temporary slots.
  ReplicationSlotCleanup(false);
}

/**
 * Check whether the passed slot name is valid and report errors at elevel.
 *
 * See comments for ReplicationSlotValidateNameInternal().
 */
export function ReplicationSlotValidateName(name: Ptr, allow_reserved_name: boolean, elevel: number): boolean {
  const err_code = [0];
  const err_msg = [null] as Arr<Ptr>;
  const err_hint = [null] as Arr<Ptr>;
  if (!ReplicationSlotValidateNameInternal(name, allow_reserved_name, err_code, err_msg, err_hint)) {
    // Use errmsg_internal() and errhint_internal() instead of errmsg()
    // and errhint(), since the messages from
    // ReplicationSlotValidateNameInternal() are already translated. This
    // avoids double translation.
    ereport(elevel, $c, 281, 'ReplicationSlotValidateName')?.(errcode(err_code[0]), errmsg_internal("%s", err_msg[0]), err_hint[0] !== null ? errhint_internal("%s", err_hint[0]) : 0);
    pfree(err_msg[0]);
    if (err_hint[0] !== null) {
      pfree(err_hint[0]);
    }
    return false;
  }
  return true;
}

/**
 * Check whether the passed slot name is valid.
 *
 * An error will be reported for a reserved replication slot name if
 * allow_reserved_name is set to false.
 *
 * Slot names may consist out of [a-z0-9_]{1,NAMEDATALEN-1} which should allow
 * the name to be used as a directory name on every supported OS.
 *
 * Returns true if the slot name is valid. Otherwise, returns false and stores
 * the error code, error message, and optional hint in err_code, err_msg, and
 * err_hint, respectively. The caller is responsible for freeing err_msg and
 * err_hint, which are palloc'd.
 */
export function ReplicationSlotValidateNameInternal(name: Ptr, allow_reserved_name: boolean, err_code: Arr<number>, err_msg: Arr<Ptr>, err_hint: Arr<Ptr>): boolean {
  let cp$: Mem = null, cp = 0;
  if (strlen(name) === 0) {
    err_code[0] = ERRCODE_INVALID_NAME;
    err_msg[0] = psprintf("replication slot name \"%s\" is too short", name);
    err_hint[0] = null;
    return false;
  }
  if (strlen(name) >= NAMEDATALEN) {
    err_code[0] = ERRCODE_NAME_TOO_LONG;
    err_msg[0] = psprintf("replication slot name \"%s\" is too long", name);
    err_hint[0] = null;
    return false;
  }
  for (cp$ = memOf(name), cp = offOf(name); cp$.i8[cp]; ptrTo(cp$, cp++)) {
    if (!(cp$.i8[cp] >= 97 /* 'a' */ && cp$.i8[cp] <= 122 /* 'z' */ || cp$.i8[cp] >= 48 /* '0' */ && cp$.i8[cp] <= 57 /* '9' */ || cp$.i8[cp] === 95 /* '_' */)) {
      err_code[0] = ERRCODE_INVALID_NAME;
      err_msg[0] = psprintf("replication slot name \"%s\" contains invalid character", name);
      err_hint[0] = psprintf("Replication slot names may only contain lower case letters, numbers, and the underscore character.");
      return false;
    }
  }
  if (!allow_reserved_name && IsSlotForConflictCheck(name)) {
    err_code[0] = ERRCODE_RESERVED_NAME;
    err_msg[0] = psprintf("replication slot name \"%s\" is reserved", name);
    err_hint[0] = psprintf("The name \"%s\" is reserved for the conflict detection slot.", "pg_conflict_detection");
    return false;
  }
  return true;
}

/** Return true if the replication slot name is "pg_conflict_detection". */
export function IsSlotForConflictCheck(name: Ptr): boolean {
  return strcmp(name, $("pg_conflict_detection")) === 0;
}

/**
 * Create a new replication slot and mark it as used by this backend.
 *
 * name: Name of the slot
 * db_specific: logical decoding is db specific; if the slot is going to
 *    be used for that pass true, otherwise false.
 * two_phase: If enabled, allows decoding of prepared transactions.
 * repack: If true, use a slot from the pool for REPACK.
 * failover: If enabled, allows the slot to be synced to standbys so
 *     that logical replication can be resumed after failover.
 * synced: True if the slot is synchronized from the primary server.
 */
export function ReplicationSlotCreate(name: Ptr, db_specific: boolean, persistency: ReplicationSlotPersistency, two_phase: boolean, repack: boolean, failover: boolean, synced: boolean): void {
  let slot: ReplicationSlot = null;
  let startpoint: number = 0;
  let endpoint: number = 0;
  // The logical launcher or pg_upgrade may create or migrate an internal
  // slot, so using a reserved name is allowed in these cases.
  ReplicationSlotValidateName(name, IsBinaryUpgrade || IsLogicalLauncher(), ERROR);
  if (failover) {
    // Do not allow users to create the failover enabled slots on the
    // standby as we do not support sync to the cascading standby.
    //
    // However, failover enabled slots can be created during slot
    // synchronization because we need to retain the same values as the
    // remote slot.
    if (RecoveryInProgress() && !IsSyncingReplicationSlots()) {
      throw ereport(21, $c, 406, 'ReplicationSlotCreate')(errcode(1088), errmsg("cannot enable failover for a replication slot created on the standby"));
    }
    // Do not allow users to create failover enabled temporary slots,
    // because temporary slots will not be synced to the standby.
    //
    // However, failover enabled temporary slots can be created during
    // slot synchronization. See the comments atop slotsync.c for details.
    if (persistency === RS_TEMPORARY && !IsSyncingReplicationSlots()) {
      throw ereport(21, $c, 418, 'ReplicationSlotCreate')(errcode(1088), errmsg("cannot enable failover for a temporary replication slot"));
    }
  }
  if (testing) {
    InjectionPointRun($("replication-slot-create-begin"), null);
  }
  // If some other backend ran this code concurrently with us, we'd likely
  // both allocate the same slot, and that would be bad.  We'd also be at
  // risk of missing a name collision.  Also, we don't want to try to create
  // a new slot while somebody's busy cleaning up an old one, because we
  // might both be monkeying with the same directory.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 36).lock, LW_EXCLUSIVE);
  // Check for name collision (across the whole array), and identify an
  // allocatable slot (in the array slice specific to our current use case:
  // either general, or REPACK only).  We need to hold
  // ReplicationSlotControlLock in shared mode for this, so that nobody else
  // can change the in_use flags while we're looking at them.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  startpoint = !repack ? 0 : max_replication_slots;
  endpoint = max_replication_slots + (repack ? max_repack_replication_slots : 0);
  for (let i: number = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    const s: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    if (s.in_use && strcmp(name, s.data.data) === 0) {
      throw ereport(21, $c, 449, 'ReplicationSlotCreate')(errcode(290948), errmsg("replication slot \"%s\" already exists", name));
    }
    if (i >= startpoint && i < endpoint && !s.in_use && slot === null) {
      slot = s;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  // If all slots are in use, we're out of luck.
  if (slot === null) {
    throw ereport(21, $c, 461, 'ReplicationSlotCreate')(errcode(16581), errmsg("all replication slots are in use"), errhint("Free one or increase \"%s\".", repack ? $("max_repack_replication_slots") : $("max_replication_slots")));
  }
  // Since this slot is not in use, nobody should be looking at any part of
  // it other than the in_use field unless they're trying to allocate it.
  // And since we hold ReplicationSlotAllocationLock, nobody except us can
  // be doing that.  So it's safe to initialize the slot.
  // first initialize persistent data
  memset(slot.data, 0, sizeof(ReplicationSlotPersistentData));
  namestrcpy(slot.data, name);
  slot.$m.setU32(slot.$o + 88 /* data.database */, db_specific ? MyDatabaseId : InvalidOid);
  slot.$m.setI32(slot.$o + 92 /* data.persistency */, persistency);
  slot.$m.setBool(slot.$o + 136 /* data.two_phase */, two_phase);
  slot.$m.setUn64(slot.$o + 128 /* data.two_phase_at */, InvalidXLogRecPtr);
  slot.$m.setBool(slot.$o + 202 /* data.failover */, failover);
  slot.$m.setBool(slot.$o + 201 /* data.synced */, synced);
  // and then data only present in shared memory
  slot.just_dirtied = false;
  slot.dirty = false;
  slot.effective_xmin = InvalidTransactionId;
  slot.effective_catalog_xmin = InvalidTransactionId;
  slot.candidate_catalog_xmin = InvalidTransactionId;
  slot.candidate_xmin_lsn = InvalidXLogRecPtr;
  slot.candidate_restart_valid = InvalidXLogRecPtr;
  slot.candidate_restart_lsn = InvalidXLogRecPtr;
  slot.last_saved_confirmed_flush = InvalidXLogRecPtr;
  slot.last_saved_restart_lsn = InvalidXLogRecPtr;
  slot.inactive_since = 0n;
  slot.slotsync_skip_reason = SS_SKIP_NONE;
  // Create the slot on disk.  We haven't actually marked the slot allocated
  // yet, so no special cleanup is required if this errors out.
  CreateSlotOnDisk(slot);
  // We need to briefly prevent any other backend from iterating over the
  // slots while we flip the in_use flag. We also need to set the active
  // flag while holding the ControlLock as otherwise a concurrent
  // ReplicationSlotAcquire() could acquire the slot as well.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_EXCLUSIVE);
  slot.in_use = true;
  // We can now mark the slot active, and that makes it our slot.
  spinOn(slot.$m, slot.$o);
  slot.active_proc = MyProcNumber;
  spinOff(slot.$m, slot.$o);
  MyReplicationSlot = slot;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  // Create statistics entry for the new logical slot. We don't collect any
  // stats for physical slots, so no need to create an entry for the same.
  // See ReplicationSlotDropPtr for why we need to do this before releasing
  // ReplicationSlotAllocationLock.
  if (slot.$m.getU32(slot.$o + 88 /* data.database */) !== 0) {
    pgstat_create_replslot(slot);
  }
  // Now that the slot has been marked as in_use and active, it's safe to
  // let somebody else try to allocate a slot.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 36).lock);
  // Let everybody know we've modified this slot
  ConditionVariableBroadcast(slot.active_cv);
}

/**
 * Search for the named replication slot.
 *
 * Return the replication slot if found, otherwise NULL.
 */
export function SearchNamedReplicationSlot(name: Ptr, need_lock: boolean): ReplicationSlot {
  let i: number = 0;
  let slot: ReplicationSlot = null;
  if (need_lock) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  }
  for (i = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    const s: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    if (s.in_use && strcmp(name, s.data.data) === 0) {
      slot = s;
      break;
    }
  }
  if (need_lock) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  }
  return slot;
}

/**
 * Return the index of the replication slot in
 * ReplicationSlotCtl->replication_slots.
 *
 * This is mainly useful to have an efficient key for storing replication slot
 * stats.
 */
export function ReplicationSlotIndex(slot: ReplicationSlot): number {
  return (slot.$o - ReplicationSlotCtl.replication_slots.$o) / 296 | 0;
}

/**
 * If the slot at 'index' is unused, return false. Otherwise 'name' is set to
 * the slot's name and true is returned.
 *
 * This likely is only useful for pgstat_replslot.c during shutdown, in other
 * cases there are obvious TOCTOU issues.
 */
export function ReplicationSlotName(index: number, name: NameData): boolean {
  let slot: ReplicationSlot = null;
  let found: boolean = false;
  slot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, index);
  // Ensure that the slot cannot be dropped while we copy the name. Don't
  // need the spinlock as the name of an existing slot cannot change.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  found = slot.in_use;
  if (slot.in_use) {
    namestrcpy(name, slot.data.data);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  return found;
}

/**
 * Find a previously created slot and mark it as used by this process.
 *
 * An error is raised if nowait is true and the slot is currently in use. If
 * nowait is false, we sleep until the slot is released by the owning process.
 *
 * An error is raised if error_if_invalid is true and the slot is found to
 * be invalid. It should always be set to true, except when we are temporarily
 * acquiring the slot and don't intend to change it.
 */
export function ReplicationSlotAcquire(name: Ptr, nowait: boolean, error_if_invalid: boolean): void {
  let s: ReplicationSlot = null;
  let active_proc: ProcNumber = 0;
  let active_pid: number = 0;
  retry$again: for (;;) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
    // Check if the slot exists with the given name.
    s = SearchNamedReplicationSlot(name, false);
    if (s === null || !s.in_use) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
      throw ereport(21, $c, 650, 'ReplicationSlotAcquire')(errcode(67137668), errmsg("replication slot \"%s\" does not exist", name));
    }
    // Do not allow users to acquire the reserved slot. This scenario may
    // occur if the launcher that owns the slot has terminated unexpectedly
    // due to an error, and a backend process attempts to reuse the slot.
    if (!IsLogicalLauncher() && IsSlotForConflictCheck(name)) {
      throw ereport(21, $c, 662, 'ReplicationSlotAcquire')(errcode(67137668), errmsg("cannot acquire replication slot \"%s\"", name), errdetail("The slot is reserved for conflict detection and can only be acquired by logical replication launcher."));
    }
    // This is the slot we want; check if it's active under some other
    // process.  In single user mode, we don't need this check.
    if (IsUnderPostmaster) {
      // Get ready to sleep on the slot in case it is active.  (We may end
      // up not sleeping, but we don't want to do this while holding the
      // spinlock.)
      if (!nowait) {
        ConditionVariablePrepareToSleep(s.active_cv);
      }
      // It is important to reset the inactive_since under spinlock here to
      // avoid race conditions with slot invalidation. See comments related
      // to inactive_since in InvalidatePossiblyObsoleteSlot.
      spinOn(s.$m, s.$o);
      if (s.active_proc === -1) {
        s.active_proc = MyProcNumber;
      }
      active_proc = s.active_proc;
      ReplicationSlotSetInactiveSince(s, 0n, false);
      spinOff(s.$m, s.$o);
    } else {
      s.active_proc = active_proc = MyProcNumber;
      ReplicationSlotSetInactiveSince(s, 0n, true);
    }
    active_pid = PGPROC.at(ProcGlobal.allProcs, active_proc).pid;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
    // If we found the slot but it's already active in another process, we
    // wait until the owning process signals us that it's been released, or
    // error out.
    if (active_proc !== MyProcNumber) {
      if (!nowait) {
        // Wait here until we get signaled, and then restart
        ConditionVariableSleep(s.active_cv, WAIT_EVENT_REPLICATION_SLOT_DROP);
        ConditionVariableCancelSleep();
        continue retry$again;
      }
      throw ereport(21, $c, 717, 'ReplicationSlotAcquire')(errcode(100663621), errmsg("replication slot \"%s\" is active for PID %d", s.data.data, active_pid));
    } else if (!nowait) {
      ConditionVariableCancelSleep(); // no sleep needed after all
    }
    // We made this slot active, so it's ours now.
    MyReplicationSlot = s;
    // We need to check for invalidation after making the slot ours to avoid
    // the possible race condition with the checkpointer that can otherwise
    // invalidate the slot immediately after the check.
    if (error_if_invalid && s.$m.getI32(s.$o + 112 /* data.invalidated */) !== RS_INVAL_NONE) {
      throw ereport(21, $c, 734, 'ReplicationSlotAcquire')(errcode(325), errmsg("can no longer access replication slot \"%s\"", s.data.data), errdetail("This replication slot has been invalidated due to \"%s\".", GetSlotInvalidationCauseName(s.$m.getI32(s.$o + 112 /* data.invalidated */))));
    }
    // Let everybody know we've modified this slot
    ConditionVariableBroadcast(s.active_cv);
    // The call to pgstat_acquire_replslot() protects against stats for a
    // different slot, from before a restart or such, being present during
    // pgstat_report_replslot().
    if (s.$m.getU32(s.$o + 88 /* data.database */) !== 0) {
      pgstat_acquire_replslot(s);
    }
    if (am_walsender) {
      ereport(log_replication_commands ? 15 : 14, $c, 755, 'ReplicationSlotAcquire')?.(s.$m.getU32(s.$o + 88 /* data.database */) !== 0 ? errmsg("acquired logical replication slot \"%s\"", s.data.data) : errmsg("acquired physical replication slot \"%s\"", s.data.data));
    }
    break;
  }
}

/**
 * Release the replication slot that this backend considers to own.
 *
 * This or another backend can re-acquire the slot later.
 * Resources this slot requires will be preserved.
 */
export function ReplicationSlotRelease(): void {
  const slot: ReplicationSlot = MyReplicationSlot;
  let slotname: Ptr = null; // keep compiler quiet
  let is_logical: boolean = false;
  let now: TimestampTz = 0n;
  is_logical = slot.$m.getU32(slot.$o + 88 /* data.database */) !== 0;
  if (am_walsender) {
    slotname = pstrdup(slot.data.data);
  }
  if (slot.$m.getI32(slot.$o + 92 /* data.persistency */) === RS_EPHEMERAL) {
    // If slot is ephemeral, we drop it upon release, and request logical
    // decoding be disabled.
    ReplicationSlotDropAcquired(is_logical);
  } else {
    // If slot needed to temporarily restrain both data and catalog xmin
    // to create the catalog snapshot, remove that temporary constraint.
    // Snapshots can only be exported while the initial snapshot is still
    // acquired.
    if (slot.$m.getU32(slot.$o + 96 /* data.xmin */) === 0 && slot.effective_xmin !== 0) {
      spinOn(slot.$m, slot.$o);
      slot.effective_xmin = InvalidTransactionId;
      spinOff(slot.$m, slot.$o);
      ReplicationSlotsComputeRequiredXmin(false);
    }
    // Set the time since the slot has become inactive. We get the current
    // time beforehand to avoid system call while holding the spinlock.
    now = GetCurrentTimestamp();
    if (slot.$m.getI32(slot.$o + 92 /* data.persistency */) === RS_PERSISTENT) {
      // Mark persistent slot inactive.  We're not freeing it, just
      // disconnecting, but wake up others that may be waiting for it.
      spinOn(slot.$m, slot.$o);
      slot.active_proc = -1;
      ReplicationSlotSetInactiveSince(slot, now, false);
      spinOff(slot.$m, slot.$o);
      ConditionVariableBroadcast(slot.active_cv);
    } else {
      ReplicationSlotSetInactiveSince(slot, now, true);
    }
    MyReplicationSlot = null;
  }
  // Update statusFlags only if PROC_IN_LOGICAL_DECODING is set.  An
  // auxiliary process (checkpointer or startup process) may invalidate a
  // slot.  Auxiliary processes are not in the proc array, and pgxactoff
  // would point at something which is not its own.
  if (MyProc.statusFlags & PROC_IN_LOGICAL_DECODING) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
    MyProc.statusFlags &= ~PROC_IN_LOGICAL_DECODING;
    ProcGlobal.statusFlags.$put(MyProc.pgxactoff, MyProc.statusFlags);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  }
  if (am_walsender) {
    ereport(log_replication_commands ? 15 : 14, $c, 850, 'ReplicationSlotRelease')?.(is_logical ? errmsg("released logical replication slot \"%s\"", slotname) : errmsg("released physical replication slot \"%s\"", slotname));
    pfree(slotname);
  }
}

/**
 * Cleanup temporary slots created in current session.
 *
 * Cleanup only synced temporary slots if 'synced_only' is true, else
 * cleanup all temporary slots.
 *
 * If it drops the last logical slot in the cluster, requests to disable
 * logical decoding.
 */
export function ReplicationSlotCleanup(synced_only: boolean): void {
  let i: number = 0;
  let found_valid_logicalslot: boolean = false;
  let dropped_logical: boolean = false;
  dropped_logical = false;
  restart$again: for (;;) {
    found_valid_logicalslot = false;
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
    for (i = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
      const s: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
      if (!s.in_use) {
        continue;
      }
      spinOn(s.$m, s.$o);
      found_valid_logicalslot = (+found_valid_logicalslot | +(s.$m.getU32(s.$o + 88 /* data.database */) !== 0 && s.$m.getI32(s.$o + 112 /* data.invalidated */) === RS_INVAL_NONE)) !== 0;
      if (s.active_proc === MyProcNumber && (!synced_only || s.$m.getBool(s.$o + 201 /* data.synced */))) {
        spinOff(s.$m, s.$o);
        LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock); // avoid deadlock
        if (s.$m.getU32(s.$o + 88 /* data.database */) !== 0) {
          dropped_logical = true;
        }
        ReplicationSlotDropPtr(s);
        ConditionVariableBroadcast(s.active_cv);
        continue restart$again;
      } else {
        spinOff(s.$m, s.$o);
      }
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
    if (dropped_logical && !found_valid_logicalslot) {
      RequestDisableLogicalDecoding();
    }
    break;
  }
}

/**
 * Permanently drop the replication slot identified by the passed-in name.
 *
 * If this is a logical slot, request that logical decoding be disabled.
 */
export function ReplicationSlotDrop(name: Ptr, nowait: boolean): void {
  ReplicationSlotAcquire(name, nowait, false);
  // Do not allow users to drop the slots which are currently being synced
  // from the primary to the standby.
  if (RecoveryInProgress() && MyReplicationSlot.$m.getBool(MyReplicationSlot.$o + 201 /* data.synced */)) {
    throw ereport(21, $c, 934, 'ReplicationSlotDrop')(errcode(325), errmsg("cannot drop replication slot \"%s\"", name), errdetail("This replication slot is being synchronized from the primary server."));
  }
  ReplicationSlotDropAcquired(MyReplicationSlot.$m.getU32(MyReplicationSlot.$o + 88 /* data.database */) !== 0);
}

/**
 * Change the definition of the slot identified by the specified name.
 *
 * Altering the two_phase property of a slot requires caution on the
 * client-side. Enabling it at any random point during decoding has the
 * risk that transactions prepared before this change may be skipped by
 * the decoder, leading to missing prepare records on the client. So, we
 * enable it for subscription related slots only once the initial tablesync
 * is finished. See comments atop worker.c. Disabling it is safe only when
 * there are no pending prepared transaction, otherwise, the changes of
 * already prepared transactions can be replicated again along with their
 * corresponding commit leading to duplicate data or errors.
 */
export function ReplicationSlotAlter(name: Ptr, failover: Arr<boolean>, two_phase: Arr<boolean>): void {
  let update_slot: boolean = false;
  ReplicationSlotAcquire(name, false, true);
  if (MyReplicationSlot.$m.getU32(MyReplicationSlot.$o + 88 /* data.database */) === 0) {
    throw ereport(21, $c, 967, 'ReplicationSlotAlter')(errcode(1088), errmsg("cannot use %s with a physical replication slot", "ALTER_REPLICATION_SLOT"));
  }
  if (RecoveryInProgress()) {
    // Do not allow users to alter the slots which are currently being
    // synced from the primary to the standby.
    if (MyReplicationSlot.$m.getBool(MyReplicationSlot.$o + 201 /* data.synced */)) {
      throw ereport(21, $c, 979, 'ReplicationSlotAlter')(errcode(325), errmsg("cannot alter replication slot \"%s\"", name), errdetail("This replication slot is being synchronized from the primary server."));
    }
    // Do not allow users to enable failover on the standby as we do not
    // support sync to the cascading standby.
    if (failover !== null && failover[0]) {
      throw ereport(21, $c, 989, 'ReplicationSlotAlter')(errcode(1088), errmsg("cannot enable failover for a replication slot on the standby"));
    }
  }
  if (failover) {
    // Do not allow users to enable failover for temporary slots as we do
    // not support syncing temporary slots to the standby.
    if (failover[0] && MyReplicationSlot.$m.getI32(MyReplicationSlot.$o + 92 /* data.persistency */) === RS_TEMPORARY) {
      throw ereport(21, $c, 1002, 'ReplicationSlotAlter')(errcode(1088), errmsg("cannot enable failover for a temporary replication slot"));
    }
    if (MyReplicationSlot.$m.getBool(MyReplicationSlot.$o + 202 /* data.failover */) !== failover[0]) {
      spinOn(MyReplicationSlot.$m, MyReplicationSlot.$o);
      MyReplicationSlot.$m.setBool(MyReplicationSlot.$o + 202 /* data.failover */, failover[0]);
      spinOff(MyReplicationSlot.$m, MyReplicationSlot.$o);
      update_slot = true;
    }
  }
  if (two_phase !== null && MyReplicationSlot.$m.getBool(MyReplicationSlot.$o + 136 /* data.two_phase */) !== two_phase[0]) {
    spinOn(MyReplicationSlot.$m, MyReplicationSlot.$o);
    MyReplicationSlot.$m.setBool(MyReplicationSlot.$o + 136 /* data.two_phase */, two_phase[0]);
    spinOff(MyReplicationSlot.$m, MyReplicationSlot.$o);
    update_slot = true;
  }
  if (update_slot) {
    ReplicationSlotMarkDirty();
    ReplicationSlotSave();
  }
  ReplicationSlotRelease();
}

/**
 * Permanently drop the currently acquired replication slot.
 *
 * If caller requests it, have checkpointer attempt to disable logical
 * decoding.  Obviously, this should only be done if the slot is logical.
 */
export function ReplicationSlotDropAcquired(try_disable: boolean): void {
  let slot: ReplicationSlot = null;
  slot = MyReplicationSlot;
  // Can only disable logical decoding if slot is logical
  // slot isn't acquired anymore
  MyReplicationSlot = null;
  ReplicationSlotDropPtr(slot);
  if (try_disable) {
    RequestDisableLogicalDecoding();
  }
}

/**
 * Permanently drop the replication slot which will be released by the point
 * this function returns.
 */
export function ReplicationSlotDropPtr(slot: ReplicationSlot): void {
  // If some other backend ran this code concurrently with us, we might try
  // to delete a slot with a certain name while someone else was trying to
  // create a slot with the same name.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 36).lock, LW_EXCLUSIVE);
  const path = newBytes(1024);
  // Generate pathnames.
  pg_sprintf(path, "%s/%s", "pg_replslot", slot.data.data);
  const tmppath = newBytes(1024);
  pg_sprintf(tmppath, "%s/%s.tmp", "pg_replslot", slot.data.data);
  // Rename the slot directory on disk, so that we'll no longer recognize
  // this as a valid slot.  Note that if this fails, we've got to mark the
  // slot inactive before bailing out.  If we're dropping an ephemeral or a
  // temporary slot, we better never fail hard as the caller won't expect
  // the slot to survive and this might get called during error handling.
  if (rename(path, tmppath) === 0) {
    // We need to fsync() the directory we just renamed and its parent to
    // make sure that our changes are on disk in a crash-safe fashion.  If
    // fsync() fails, we can't be sure whether the changes are on disk or
    // not.  For now, we handle that by panicking;
    // StartupReplicationSlots() will try to straighten it out after
    // restart.
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    fsync_fname(tmppath, true);
    fsync_fname($("pg_replslot"), true);
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
  } else {
    const fail_softly: boolean = slot.$m.getI32(slot.$o + 92 /* data.persistency */) !== RS_PERSISTENT;
    spinOn(slot.$m, slot.$o);
    slot.active_proc = -1;
    spinOff(slot.$m, slot.$o);
    // wake up anyone waiting on this slot
    ConditionVariableBroadcast(slot.active_cv);
    ereport(fail_softly ? 19 : 21, $c, 1114, 'ReplicationSlotDropPtr')?.(errcode_for_file_access(), errmsg("could not rename file \"%s\" to \"%s\": %m", path, tmppath));
  }
  // The slot is definitely gone.  Lock out concurrent scans of the array
  // long enough to kill it.  It's OK to clear the active PID here without
  // grabbing the mutex because nobody else can be scanning the array here,
  // and nobody can be attached to this slot and thus access it without
  // scanning the array.
  //
  // Also wake up processes waiting for it.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_EXCLUSIVE);
  slot.active_proc = -1;
  slot.in_use = false;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  ConditionVariableBroadcast(slot.active_cv);
  // Slot is dead and doesn't prevent resource removal anymore, recompute
  // limits.
  ReplicationSlotsComputeRequiredXmin(false);
  ReplicationSlotsComputeRequiredLSN();
  // If removing the directory fails, the worst thing that will happen is
  // that the user won't be able to create a new slot with the same name
  // until the next server restart.  We warn about it, but that's all.
  if (!rmtree(tmppath, true)) {
    ereport(19, $c, 1148, 'ReplicationSlotDropPtr')?.(errmsg("could not remove directory \"%s\"", tmppath));
  }
  // Drop the statistics entry for the replication slot.  Do this while
  // holding ReplicationSlotAllocationLock so that we don't drop a
  // statistics entry for another slot with the same name just created in
  // another session.
  if (slot.$m.getU32(slot.$o + 88 /* data.database */) !== 0) {
    pgstat_drop_replslot(slot);
  }
  // We release this at the very end, so that nobody starts trying to create
  // a slot while we're still cleaning up the detritus of the old one.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 36).lock);
}

/**
 * Serialize the currently acquired slot's state from memory to disk, thereby
 * guaranteeing the current state will survive a crash.
 */
export function ReplicationSlotSave(): void {
  const path = newBytes(1024);
  pg_sprintf(path, "%s/%s", "pg_replslot", MyReplicationSlot.data.data);
  SaveSlotToPath(MyReplicationSlot, path, ERROR);
}

/**
 * Signal that it would be useful if the currently acquired slot would be
 * flushed out to disk.
 *
 * Note that the actual flush to disk can be delayed for a long time, if
 * required for correctness explicitly do a ReplicationSlotSave().
 */
export function ReplicationSlotMarkDirty(): void {
  const slot: ReplicationSlot = MyReplicationSlot;
  spinOn(slot.$m, slot.$o);
  MyReplicationSlot.just_dirtied = true;
  MyReplicationSlot.dirty = true;
  spinOff(slot.$m, slot.$o);
}

/**
 * Convert a slot that's marked as RS_EPHEMERAL or RS_TEMPORARY to a
 * RS_PERSISTENT slot, guaranteeing it will be there after an eventual crash.
 */
export function ReplicationSlotPersist(): void {
  const slot: ReplicationSlot = MyReplicationSlot;
  spinOn(slot.$m, slot.$o);
  slot.$m.setI32(slot.$o + 92 /* data.persistency */, RS_PERSISTENT);
  spinOff(slot.$m, slot.$o);
  ReplicationSlotMarkDirty();
  ReplicationSlotSave();
}

/**
 * Compute the oldest xmin across all slots and store it in the ProcArray.
 *
 * If already_locked is true, both the ReplicationSlotControlLock and the
 * ProcArrayLock have already been acquired exclusively. It is crucial that the
 * caller first acquires the ReplicationSlotControlLock, followed by the
 * ProcArrayLock, to prevent any undetectable deadlocks since this function
 * acquires them in that order.
 */
export function ReplicationSlotsComputeRequiredXmin(already_locked: boolean): void {
  let i: number = 0;
  let agg_xmin: TransactionId = InvalidTransactionId;
  let agg_catalog_xmin: TransactionId = InvalidTransactionId;
  // Hold the ReplicationSlotControlLock until after updating the slot xmin
  // values, so no backend updates the initial xmin for newly created slot
  // concurrently. A shared lock is used here to minimize lock contention,
  // especially when many slots exist and advancements occur frequently.
  // This is safe since an exclusive lock is taken during initial slot xmin
  // update in slot creation.
  //
  // One might think that we can hold the ProcArrayLock exclusively and
  // update the slot xmin values, but it could increase lock contention on
  // the ProcArrayLock, which is not great since this function can be called
  // at non-negligible frequency.
  //
  // Concurrent invocation of this function may cause the computed slot xmin
  // to regress. However, this is harmless because tuples prior to the most
  // recent xmin are no longer useful once advancement occurs (see
  // LogicalConfirmReceivedLocation where the slot's xmin value is flushed
  // before updating the effective_xmin). Thus, such regression merely
  // prevents VACUUM from prematurely removing tuples without causing the
  // early deletion of required data.
  if (!already_locked) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  }
  for (i = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    const s: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    let effective_xmin: TransactionId = 0;
    let effective_catalog_xmin: TransactionId = 0;
    let invalidated: boolean = false;
    if (!s.in_use) {
      continue;
    }
    spinOn(s.$m, s.$o);
    effective_xmin = s.effective_xmin;
    effective_catalog_xmin = s.effective_catalog_xmin;
    invalidated = s.$m.getI32(s.$o + 112 /* data.invalidated */) !== RS_INVAL_NONE;
    spinOff(s.$m, s.$o);
    // invalidated slots need not apply
    if (invalidated) {
      continue;
    }
    // check the data xmin
    if (effective_xmin !== 0 && (agg_xmin === 0 || TransactionIdPrecedes(effective_xmin, agg_xmin))) {
      agg_xmin = effective_xmin;
    }
    // check the catalog xmin
    if (effective_catalog_xmin !== 0 && (agg_catalog_xmin === 0 || TransactionIdPrecedes(effective_catalog_xmin, agg_catalog_xmin))) {
      agg_catalog_xmin = effective_catalog_xmin;
    }
  }
  ProcArraySetReplicationSlotXmin(agg_xmin, agg_catalog_xmin, already_locked);
  if (!already_locked) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  }
}

/**
 * Compute the oldest restart LSN across all slots and inform xlog module.
 *
 * Note: while max_slot_wal_keep_size is theoretically relevant for this
 * purpose, we don't try to account for that, because this module doesn't
 * know what to compare against.
 */
export function ReplicationSlotsComputeRequiredLSN(): void {
  let i: number = 0;
  let min_required: XLogRecPtr = InvalidXLogRecPtr;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  for (i = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    const s: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    let restart_lsn: XLogRecPtr = 0;
    let last_saved_restart_lsn: XLogRecPtr = 0;
    let invalidated: boolean = false;
    let persistency: ReplicationSlotPersistency = 0;
    if (!s.in_use) {
      continue;
    }
    spinOn(s.$m, s.$o);
    persistency = s.$m.getI32(s.$o + 92 /* data.persistency */);
    restart_lsn = s.$m.getUn64(s.$o + 104 /* data.restart_lsn */);
    invalidated = s.$m.getI32(s.$o + 112 /* data.invalidated */) !== RS_INVAL_NONE;
    last_saved_restart_lsn = s.last_saved_restart_lsn;
    spinOff(s.$m, s.$o);
    // invalidated slots need not apply
    if (invalidated) {
      continue;
    }
    // For persistent slot use last_saved_restart_lsn to compute the
    // oldest LSN for removal of WAL segments.  The segments between
    // last_saved_restart_lsn and restart_lsn might be needed by a
    // persistent slot in the case of database crash.  Non-persistent
    // slots can't survive the database crash, so we don't care about
    // last_saved_restart_lsn for them.
    if (persistency === RS_PERSISTENT) {
      if (last_saved_restart_lsn !== 0 && restart_lsn > last_saved_restart_lsn) {
        restart_lsn = last_saved_restart_lsn;
      }
    }
    if (restart_lsn !== 0 && (min_required === 0 || restart_lsn < min_required)) {
      min_required = restart_lsn;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  XLogSetReplicationSlotMinimumLSN(min_required);
}

/**
 * Compute the oldest WAL LSN required by *logical* decoding slots..
 *
 * Returns InvalidXLogRecPtr if logical decoding is disabled or no logical
 * slots exist.
 *
 * NB: this returns a value >= ReplicationSlotsComputeRequiredLSN(), since it
 * ignores physical replication slots.
 *
 * The results aren't required frequently, so we don't maintain a precomputed
 * value like we do for ComputeRequiredLSN() and ComputeRequiredXmin().
 */
export function ReplicationSlotsComputeLogicalRestartLSN(): XLogRecPtr {
  let result: XLogRecPtr = InvalidXLogRecPtr;
  let i: number = 0;
  if (max_replication_slots + max_repack_replication_slots <= 0) {
    return InvalidXLogRecPtr;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  for (i = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    let s: ReplicationSlot = null;
    let restart_lsn: XLogRecPtr = 0;
    let last_saved_restart_lsn: XLogRecPtr = 0;
    let invalidated: boolean = false;
    let persistency: ReplicationSlotPersistency = 0;
    s = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    // cannot change while ReplicationSlotCtlLock is held
    if (!s.in_use) {
      continue;
    }
    // we're only interested in logical slots
    if (s.$m.getU32(s.$o + 88 /* data.database */) === 0) {
      continue;
    }
    // read once, it's ok if it increases while we're checking
    spinOn(s.$m, s.$o);
    persistency = s.$m.getI32(s.$o + 92 /* data.persistency */);
    restart_lsn = s.$m.getUn64(s.$o + 104 /* data.restart_lsn */);
    invalidated = s.$m.getI32(s.$o + 112 /* data.invalidated */) !== RS_INVAL_NONE;
    last_saved_restart_lsn = s.last_saved_restart_lsn;
    spinOff(s.$m, s.$o);
    // invalidated slots need not apply
    if (invalidated) {
      continue;
    }
    // For persistent slot use last_saved_restart_lsn to compute the
    // oldest LSN for removal of WAL segments.  The segments between
    // last_saved_restart_lsn and restart_lsn might be needed by a
    // persistent slot in the case of database crash.  Non-persistent
    // slots can't survive the database crash, so we don't care about
    // last_saved_restart_lsn for them.
    if (persistency === RS_PERSISTENT) {
      if (last_saved_restart_lsn !== 0 && restart_lsn > last_saved_restart_lsn) {
        restart_lsn = last_saved_restart_lsn;
      }
    }
    if (restart_lsn === 0) {
      continue;
    }
    if (result === 0 || restart_lsn < result) {
      result = restart_lsn;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  return result;
}

/**
 * ReplicationSlotsCountDBSlots -- count the number of slots that refer to the
 * passed database oid.
 *
 * Returns true if there are any slots referencing the database. *nslots will
 * be set to the absolute number of slots in the database, *nactive to ones
 * currently active.
 */
export function ReplicationSlotsCountDBSlots(dboid: Oid, nslots: Arr<number>, nactive: Arr<number>): boolean {
  let i: number = 0;
  nslots[0] = nactive[0] = 0;
  if (max_replication_slots + max_repack_replication_slots <= 0) {
    return false;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  for (i = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    let s: ReplicationSlot = null;
    s = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    // cannot change while ReplicationSlotCtlLock is held
    if (!s.in_use) {
      continue;
    }
    // only logical slots are database specific, skip
    if (s.$m.getU32(s.$o + 88 /* data.database */) === 0) {
      continue;
    }
    // not our database, skip
    if (s.$m.getU32(s.$o + 88 /* data.database */) !== dboid) {
      continue;
    }
    // NB: intentionally counting invalidated slots
    // count slots with spinlock held
    spinOn(s.$m, s.$o);
    nslots[0]++;
    if (s.active_proc !== -1) {
      nactive[0]++;
    }
    spinOff(s.$m, s.$o);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  if (nslots[0] > 0) {
    return true;
  }
  return false;
}

/**
 * ReplicationSlotsDropDBSlots -- Drop all db-specific slots relating to the
 * passed database oid. The caller should hold an exclusive lock on the
 * pg_database oid for the database to prevent creation of new slots on the db
 * or replay from existing slots.
 *
 * Another session that concurrently acquires an existing slot on the target DB
 * (most likely to drop it) may cause this function to ERROR. If that happens
 * it may have dropped some but not all slots.
 *
 * This routine isn't as efficient as it could be - but we don't drop
 * databases often, especially databases with lots of slots.
 *
 * If the last logical slot in the cluster is dropped, request to disable
 * logical decoding.
 */
export function ReplicationSlotsDropDBSlots(dboid: Oid): void {
  let i: number = 0;
  let found_valid_logicalslot: boolean = false;
  let dropped: boolean = false;
  dropped = false;
  if (max_replication_slots + max_repack_replication_slots <= 0) {
    return;
  }
  restart$again: for (;;) {
    found_valid_logicalslot = false;
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
    for (i = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
      let s: ReplicationSlot = null;
      let slotname: Ptr = null;
      let active_proc: ProcNumber = 0;
      s = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
      // cannot change while ReplicationSlotCtlLock is held
      if (!s.in_use) {
        continue;
      }
      // only logical slots are database specific, skip
      if (s.$m.getU32(s.$o + 88 /* data.database */) === 0) {
        continue;
      }
      // Check logical slots on other databases too so we can disable
      // logical decoding only if no slots in the cluster.
      spinOn(s.$m, s.$o);
      found_valid_logicalslot = (+found_valid_logicalslot | +(s.$m.getI32(s.$o + 112 /* data.invalidated */) === RS_INVAL_NONE)) !== 0;
      spinOff(s.$m, s.$o);
      // not our database, skip
      if (s.$m.getU32(s.$o + 88 /* data.database */) !== dboid) {
        continue;
      }
      // NB: intentionally including invalidated slots to drop
      // acquire slot, so ReplicationSlotDropAcquired can be reused
      spinOn(s.$m, s.$o);
      // can't change while ReplicationSlotControlLock is held
      slotname = s.data.data;
      active_proc = s.active_proc;
      if (active_proc === -1) {
        MyReplicationSlot = s;
        s.active_proc = MyProcNumber;
      }
      spinOff(s.$m, s.$o);
      // Even though we hold an exclusive lock on the database object a
      // logical slot for that DB can still be active, e.g. if it's
      // concurrently being dropped by a backend connected to another DB.
      //
      // That's fairly unlikely in practice, so we'll just bail out.
      //
      // The slot sync worker holds a shared lock on the database before
      // operating on synced logical slots to avoid conflict with the drop
      // happening here. The persistent synced slots are thus safe but there
      // is a possibility that the slot sync worker has created a temporary
      // slot (which stays active even on release) and we are trying to drop
      // that here. In practice, the chances of hitting this scenario are
      // less as during slot synchronization, the temporary slot is
      // immediately converted to persistent and thus is safe due to the
      // shared lock taken on the database. So, we'll just bail out in such
      // a case.
      //
      // XXX: We can consider shutting down the slot sync worker before
      // trying to drop synced temporary slots here.
      if (active_proc !== -1) {
        throw ereport(21, $c, 1600, 'ReplicationSlotsDropDBSlots')(errcode(100663621), errmsg("replication slot \"%s\" is active for PID %d", slotname, PGPROC.at(ProcGlobal.allProcs, active_proc).pid));
      }
      // To avoid duplicating ReplicationSlotDropAcquired() and to avoid
      // holding ReplicationSlotControlLock over filesystem operations,
      // release ReplicationSlotControlLock and use
      // ReplicationSlotDropAcquired.
      //
      // As that means the set of slots could change, restart scan from the
      // beginning each time we release the lock.
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
      ReplicationSlotDropAcquired(false);
      dropped = true;
      continue restart$again;
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
    if (dropped && !found_valid_logicalslot) {
      RequestDisableLogicalDecoding();
    }
    break;
  }
}

/** Returns true if there is at least one in-use valid logical replication slot. */
export function CheckLogicalSlotExists(): boolean {
  let found: boolean = false;
  if (max_replication_slots + max_repack_replication_slots <= 0) {
    return false;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  for (let i: number = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    let s: ReplicationSlot = null;
    let invalidated: boolean = false;
    s = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    // cannot change while ReplicationSlotCtlLock is held
    if (!s.in_use) {
      continue;
    }
    if (s.$m.getU32(s.$o + 88 /* data.database */) === 0) {
      continue;
    }
    spinOn(s.$m, s.$o);
    invalidated = s.$m.getI32(s.$o + 112 /* data.invalidated */) !== RS_INVAL_NONE;
    spinOff(s.$m, s.$o);
    if (invalidated) {
      continue;
    }
    found = true;
    break;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  return found;
}

/**
 * Check whether the server's configuration supports using replication
 * slots.
 */
export function CheckSlotRequirements(repack: boolean): void {
  // NB: Adding a new requirement likely means that RestoreSlotFromDisk()
  // needs the same check.
  if (!repack && max_replication_slots === 0) {
    throw ereport(21, $c, 1679, 'CheckSlotRequirements')(errcode(325), errmsg("replication slots can only be used if \"%s\" > 0", "max_replication_slots"));
  }
  if (repack && max_repack_replication_slots === 0) {
    throw ereport(21, $c, 1685, 'CheckSlotRequirements')(errcode(325), errmsg("REPACK can only be used if \"%s\" > 0", "max_repack_replication_slots"));
  }
  if (wal_level < WAL_LEVEL_REPLICA) {
    throw ereport(21, $c, 1691, 'CheckSlotRequirements')(errcode(325), errmsg("replication slots can only be used if \"wal_level\" >= \"replica\""));
  }
}

/** Check whether the user has privilege to use replication slots. */
export function CheckSlotPermissions(): void {
  if (!has_rolreplication(GetUserId())) {
    throw ereport(21, $c, 1703, 'CheckSlotPermissions')(errcode(16797828), errmsg("permission denied to use replication slots"), errdetail("Only roles with the %s attribute may use replication slots.", "REPLICATION"));
  }
}

/**
 * Reserve WAL for the currently active slot.
 *
 * Compute and set restart_lsn in a manner that's appropriate for the type of
 * the slot and concurrency safe.
 */
export function ReplicationSlotReserveWal(): void {
  const slot: ReplicationSlot = MyReplicationSlot;
  let segno: XLogSegNo = 0;
  let restart_lsn: XLogRecPtr = 0;
  // The replication slot mechanism is used to prevent the removal of
  // required WAL.
  //
  // Acquire an exclusive lock to prevent the checkpoint process from
  // concurrently computing the minimum slot LSN (see
  // CheckPointReplicationSlots). This ensures that the WAL reserved for
  // replication cannot be removed during a checkpoint.
  //
  // The mechanism is reliable because if WAL reservation occurs first, the
  // checkpoint must wait for the restart_lsn update before determining the
  // minimum non-removable LSN. On the other hand, if the checkpoint happens
  // first, subsequent WAL reservations will select positions at or beyond
  // the redo pointer of that checkpoint.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 36).lock, LW_EXCLUSIVE);
  // For logical slots log a standby snapshot and start logical decoding at
  // exactly that position. That allows the slot to start up more quickly.
  // But on a standby we cannot do WAL writes, so just use the replay
  // pointer; effectively, an attempt to create a logical slot on standby
  // will cause it to wait for an xl_running_xact record to be logged
  // independently on the primary, so that a snapshot can be built using the
  // record.
  //
  // None of this is needed (or indeed helpful) for physical slots as
  // they'll start replay at the last logged checkpoint anyway. Instead,
  // return the location of the last redo LSN, where a base backup has to
  // start replay at.
  if (slot.$m.getU32(slot.$o + 88 /* data.database */) === 0) {
    restart_lsn = GetRedoRecPtr();
  } else if (RecoveryInProgress()) {
    restart_lsn = GetXLogReplayRecPtr(null);
  } else {
    restart_lsn = GetXLogInsertRecPtr();
  }
  spinOn(slot.$m, slot.$o);
  slot.$m.setUn64(slot.$o + 104 /* data.restart_lsn */, restart_lsn);
  spinOff(slot.$m, slot.$o);
  // prevent WAL removal as fast as possible
  ReplicationSlotsComputeRequiredLSN();
  // Checkpoint shouldn't remove the required WAL.
  segno = Math.trunc(slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */) / wal_segment_size);
  if (XLogGetLastRemovedSegno() >= segno) {
    throw elog(21, $c, 1775, 'ReplicationSlotReserveWal')("WAL required by replication slot %s has been removed concurrently", slot.data.data);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 36).lock);
  if (!RecoveryInProgress() && slot.$m.getU32(slot.$o + 88 /* data.database */) !== 0) {
    let flushptr: XLogRecPtr = 0;
    // make sure we have enough information to start
    flushptr = LogStandbySnapshot();
    // and make sure it's fsynced to disk
    XLogFlush(flushptr);
  }
}

/** Report that replication slot needs to be invalidated */
export function ReportSlotInvalidation(cause: ReplicationSlotInvalidationCause, terminating: boolean, pid: number, slotname: NameData, restart_lsn: XLogRecPtr, oldestLSN: XLogRecPtr, snapshotConflictHorizon: TransactionId, slot_idle_seconds: number): void {
  const err_detail = new StringInfoData();
  initStringInfo(err_detail);
  const err_hint = new StringInfoData();
  initStringInfo(err_hint);
  switch (cause) {
    case RS_INVAL_WAL_REMOVED:
      {
        const ex: bigint = BigInt(oldestLSN - restart_lsn);
        appendStringInfo(err_detail, ex === 1n ? "The slot's restart_lsn %X/%08X exceeds the limit by %lu byte." : "The slot's restart_lsn %X/%08X exceeds the limit by %lu bytes.", shr64(restart_lsn, 32) >>> 0, restart_lsn >>> 0, ex);
        // translator: %s is a GUC variable name
        appendStringInfo(err_hint, "You might need to increase \"%s\".", "max_slot_wal_keep_size");
        break;
      }
    case RS_INVAL_HORIZON:
      appendStringInfo(err_detail, "The slot conflicted with xid horizon %u.", snapshotConflictHorizon);
      break;
    case RS_INVAL_WAL_LEVEL:
      appendStringInfoString(err_detail, $("Logical decoding on standby requires the primary server to either set \"wal_level\" >= \"logical\" or have at least one logical slot when \"wal_level\" = \"replica\"."));
      break;
    case RS_INVAL_IDLE_TIMEOUT:
      {
        // translator: %s is a GUC variable name
        appendStringInfo(err_detail, "The slot's idle time of %lds exceeds the configured \"%s\" duration of %ds.", slot_idle_seconds, "idle_replication_slot_timeout", idle_replication_slot_timeout_secs);
        // translator: %s is a GUC variable name
        appendStringInfo(err_hint, "You might need to increase \"%s\".", "idle_replication_slot_timeout");
        break;
      }
    case RS_INVAL_NONE:
      abort();
  }
  ereport(15, $c, 1852, 'ReportSlotInvalidation')?.(terminating ? errmsg("terminating process %d to release replication slot \"%s\"", pid, slotname.data) : errmsg("invalidating obsolete replication slot \"%s\"", slotname.data), errdetail_internal("%s", err_detail.data), err_hint.len ? errhint("%s", err_hint.data) : 0);
  pfree(err_detail.data);
  pfree(err_hint.data);
}

/**
 * Can we invalidate an idle replication slot?
 *
 * Idle timeout invalidation is allowed only when:
 *
 * 1. Idle timeout is set
 * 2. Slot has reserved WAL
 * 3. Slot is inactive
 * 4. The slot is not being synced from the primary while the server is in
 *   recovery. This is because synced slots are always considered to be
 *   inactive because they don't perform logical decoding to produce changes.
 */
export function CanInvalidateIdleSlot(s: ReplicationSlot): boolean {
  return idle_replication_slot_timeout_secs !== 0 && s.$m.getUn64(s.$o + 104 /* data.restart_lsn */) !== 0 && s.inactive_since > 0n && !(RecoveryInProgress() && s.$m.getBool(s.$o + 201 /* data.synced */));
}

/**
 * DetermineSlotInvalidationCause - Determine the cause for which a slot
 * becomes invalid among the given possible causes.
 *
 * This function sequentially checks all possible invalidation causes and
 * returns the first one for which the slot is eligible for invalidation.
 */
export function DetermineSlotInvalidationCause(possible_causes: number, s: ReplicationSlot, oldestLSN: XLogRecPtr, dboid: Oid, snapshotConflictHorizon: TransactionId, inactive_since: Arr<TimestampTz>, now: TimestampTz): ReplicationSlotInvalidationCause {
  if (possible_causes & RS_INVAL_WAL_REMOVED) {
    const restart_lsn: XLogRecPtr = s.$m.getUn64(s.$o + 104 /* data.restart_lsn */);
    if (restart_lsn !== 0 && restart_lsn < oldestLSN) {
      return RS_INVAL_WAL_REMOVED;
    }
  }
  if (possible_causes & RS_INVAL_HORIZON) {
    // invalid DB oid signals a shared relation
    if (s.$m.getU32(s.$o + 88 /* data.database */) !== 0 && (dboid === InvalidOid || dboid === s.$m.getU32(s.$o + 88 /* data.database */))) {
      const effective_xmin: TransactionId = s.effective_xmin;
      const catalog_effective_xmin: TransactionId = s.effective_catalog_xmin;
      if (effective_xmin !== 0 && TransactionIdPrecedesOrEquals(effective_xmin, snapshotConflictHorizon)) {
        return RS_INVAL_HORIZON;
      } else if (catalog_effective_xmin !== 0 && TransactionIdPrecedesOrEquals(catalog_effective_xmin, snapshotConflictHorizon)) {
        return RS_INVAL_HORIZON;
      }
    }
  }
  if (possible_causes & RS_INVAL_WAL_LEVEL) {
    if (s.$m.getU32(s.$o + 88 /* data.database */) !== 0) {
      return RS_INVAL_WAL_LEVEL;
    }
  }
  if (possible_causes & RS_INVAL_IDLE_TIMEOUT) {
    if (CanInvalidateIdleSlot(s)) {
      // Simulate the invalidation due to idle_timeout to test the
      // timeout behavior promptly, without waiting for it to trigger
      // naturally.
      if (testing && IsInjectionPointAttached($("slot-timeout-inval"))) {
        inactive_since[0] = 0n; // since the beginning of time
        return RS_INVAL_IDLE_TIMEOUT;
      }
      // Check if the slot needs to be invalidated due to
      // idle_replication_slot_timeout GUC.
      if (TimestampDifferenceExceedsSeconds(s.inactive_since, now, idle_replication_slot_timeout_secs)) {
        inactive_since[0] = s.inactive_since;
        return RS_INVAL_IDLE_TIMEOUT;
      }
    }
  }
  return RS_INVAL_NONE;
}

/**
 * Helper for InvalidateObsoleteReplicationSlots
 *
 * Acquires the given slot and mark it invalid, if necessary and possible.
 *
 * Returns true if the slot was invalidated.
 *
 * Set *released_lock_out if ReplicationSlotControlLock was released in the
 * interim (and in that case we're not holding the lock at return, otherwise
 * we are).
 *
 * This is inherently racy, because we release the LWLock
 * for syscalls, so caller must restart if we return true.
 */
export function InvalidatePossiblyObsoleteSlot(possible_causes: number, s: ReplicationSlot, oldestLSN: XLogRecPtr, dboid: Oid, snapshotConflictHorizon: TransactionId, released_lock_out: Arr<boolean>): boolean {
  let last_signaled_pid: number = 0;
  let released_lock: boolean = false;
  let invalidated: boolean = false;
  const inactive_since = [0n];
  for (;;) {
    let restart_lsn: XLogRecPtr = 0;
    let active_proc: ProcNumber = 0;
    let active_pid: number = 0;
    let invalidation_cause: ReplicationSlotInvalidationCause = RS_INVAL_NONE;
    let now: TimestampTz = 0n;
    const slot_idle_secs = [0];
    if (!s.in_use) {
      if (released_lock) {
        LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
      }
      break;
    }
    if (possible_causes & RS_INVAL_IDLE_TIMEOUT) {
      // Assign the current time here to avoid system call overhead
      // while holding the spinlock in subsequent code.
      now = GetCurrentTimestamp();
    }
    // Check if the slot needs to be invalidated. If it needs to be
    // invalidated, and is not currently acquired, acquire it and mark it
    // as having been invalidated.  We do this with the spinlock held to
    // avoid race conditions -- for example the restart_lsn could move
    // forward, or the slot could be dropped.
    spinOn(s.$m, s.$o);
    restart_lsn = s.$m.getUn64(s.$o + 104 /* data.restart_lsn */);
    // we do nothing if the slot is already invalid
    if (s.$m.getI32(s.$o + 112 /* data.invalidated */) === RS_INVAL_NONE) {
      invalidation_cause = DetermineSlotInvalidationCause(possible_causes, s, oldestLSN, dboid, snapshotConflictHorizon, inactive_since, now);
    }
    // if there's no invalidation, we're done
    if (invalidation_cause === RS_INVAL_NONE) {
      spinOff(s.$m, s.$o);
      if (released_lock) {
        LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
      }
      break;
    }
    let slotname = NameData.alloc();
    setPlain(slotname, s.data, 64);
    active_proc = s.active_proc;
    // If the slot can be acquired, do so and mark it invalidated
    // immediately.  Otherwise we'll signal the owning process, below, and
    // retry.
    //
    // Note: Unlike other slot attributes, slot's inactive_since can't be
    // changed until the acquired slot is released or the owning process
    // is terminated. So, the inactive slot can only be invalidated
    // immediately without being terminated.
    if (active_proc === -1) {
      MyReplicationSlot = s;
      s.active_proc = MyProcNumber;
      s.$m.setI32(s.$o + 112 /* data.invalidated */, invalidation_cause);
      // XXX: We should consider not overwriting restart_lsn and instead
      // just rely on .invalidated.
      if (invalidation_cause === RS_INVAL_WAL_REMOVED) {
        s.$m.setUn64(s.$o + 104 /* data.restart_lsn */, InvalidXLogRecPtr);
        s.last_saved_restart_lsn = InvalidXLogRecPtr;
      }
      // Let caller know
      invalidated = true;
    } else {
      active_pid = PGPROC.at(ProcGlobal.allProcs, active_proc).pid;
    }
    spinOff(s.$m, s.$o);
    // Calculate the idle time duration of the slot if slot is marked
    // invalidated with RS_INVAL_IDLE_TIMEOUT.
    if (invalidation_cause === RS_INVAL_IDLE_TIMEOUT) {
      const slot_idle_usecs = [0];
      TimestampDifference(inactive_since[0], now, slot_idle_secs, slot_idle_usecs);
    }
    if (active_proc !== -1) {
      // Prepare the sleep on the slot's condition variable before
      // releasing the lock, to close a possible race condition if the
      // slot is released before the sleep below.
      ConditionVariablePrepareToSleep(s.active_cv);
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
      released_lock = true;
      // Signal to terminate the process that owns the slot, if we
      // haven't already signalled it.  (Avoidance of repeated
      // signalling is the only reason for there to be a loop in this
      // routine; otherwise we could rely on caller's restart loop.)
      //
      // There is the race condition that other process may own the slot
      // after its current owner process is terminated and before this
      // process owns it. To handle that, we signal only if the PID of
      // the owning process has changed from the previous time. (This
      // logic assumes that the same PID is not reused very quickly.)
      if (last_signaled_pid !== active_pid) {
        ReportSlotInvalidation(invalidation_cause, true, active_pid, setPlain(NameData.alloc(), slotname, 64), restart_lsn, oldestLSN, snapshotConflictHorizon, slot_idle_secs[0]);
        if (MyBackendType === B_STARTUP) {
          SignalRecoveryConflict(PGPROC.at(ProcGlobal.allProcs, active_proc), active_pid, RECOVERY_CONFLICT_LOGICALSLOT);
        } else {
          kill(active_pid, SIGTERM);
        }
        last_signaled_pid = active_pid;
      }
      // Wait until the slot is released.
      ConditionVariableSleep(s.active_cv, WAIT_EVENT_REPLICATION_SLOT_DROP);
      // Re-acquire lock and start over; we expect to invalidate the
      // slot next time (unless another process acquires the slot in the
      // meantime).
      //
      // Note: It is possible for a slot to advance its restart_lsn or
      // xmin values sufficiently between when we release the mutex and
      // when we recheck, moving from a conflicting state to a non
      // conflicting state.  This is intentional and safe: if the slot
      // has caught up while we're busy here, the resources we were
      // concerned about (WAL segments or tuples) have not yet been
      // removed, and there's no reason to invalidate the slot.
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
      continue;
    } else {
      // We hold the slot now and have already invalidated it; flush it
      // to ensure that state persists.
      //
      // Don't want to hold ReplicationSlotControlLock across file
      // system operations, so release it now but be sure to tell caller
      // to restart from scratch.
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
      released_lock = true;
      // Make sure the invalidated state persists across server restart
      ReplicationSlotMarkDirty();
      ReplicationSlotSave();
      ReplicationSlotRelease();
      ReportSlotInvalidation(invalidation_cause, false, active_pid, setPlain(NameData.alloc(), slotname, 64), restart_lsn, oldestLSN, snapshotConflictHorizon, slot_idle_secs[0]);
      // done with this slot for now
      break;
    }
  }
  released_lock_out[0] = released_lock;
  return invalidated;
}

/**
 * Invalidate slots that require resources about to be removed.
 *
 * Returns true when any slot have got invalidated.
 *
 * Whether a slot needs to be invalidated depends on the invalidation cause.
 * A slot is invalidated if it:
 * - RS_INVAL_WAL_REMOVED: requires a LSN older than the given segment
 * - RS_INVAL_HORIZON: requires a snapshot <= the given horizon in the given
 *   db; dboid may be InvalidOid for shared relations
 * - RS_INVAL_WAL_LEVEL: is a logical slot and effective_wal_level is not
 *   logical.
 * - RS_INVAL_IDLE_TIMEOUT: has been idle longer than the configured
 *   "idle_replication_slot_timeout" duration.
 *
 * Note: This function attempts to invalidate the slot for multiple possible
 * causes in a single pass, minimizing redundant iterations. The "cause"
 * parameter can be a MASK representing one or more of the defined causes.
 *
 * If it invalidates the last logical slot in the cluster, it requests to
 * disable logical decoding.
 *
 * NB - this runs as part of checkpoint, so avoid raising errors if possible.
 */
export function InvalidateObsoleteReplicationSlots(possible_causes: number, oldestSegno: XLogSegNo, dboid: Oid, snapshotConflictHorizon: TransactionId): boolean {
  let oldestLSN: XLogRecPtr = 0;
  let invalidated: boolean = false;
  let invalidated_logical: boolean = false;
  let found_valid_logicalslot: boolean = false;
  invalidated = false;
  invalidated_logical = false;
  if (max_replication_slots === 0 && max_repack_replication_slots === 0) {
    return invalidated;
  }
  oldestLSN = oldestSegno * wal_segment_size + 0;
  restart$again: for (;;) {
    found_valid_logicalslot = false;
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
    for (let i: number = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
      const s: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
      const released_lock = [false];
      if (!s.in_use) {
        continue;
      }
      // Prevent invalidation of logical slots during binary upgrade
      if (s.$m.getU32(s.$o + 88 /* data.database */) !== 0 && IsBinaryUpgrade) {
        spinOn(s.$m, s.$o);
        found_valid_logicalslot = (+found_valid_logicalslot | +(s.$m.getI32(s.$o + 112 /* data.invalidated */) === RS_INVAL_NONE)) !== 0;
        spinOff(s.$m, s.$o);
        continue;
      }
      if (InvalidatePossiblyObsoleteSlot(possible_causes, s, oldestLSN, dboid, snapshotConflictHorizon, released_lock)) {
        // Remember we have invalidated a physical or logical slot
        invalidated = true;
        // Additionally, remember we have invalidated a logical slot as we
        // can request disabling logical decoding later.
        if (s.$m.getU32(s.$o + 88 /* data.database */) !== 0) {
          invalidated_logical = true;
        }
      } else {
        // We need to check if the slot is invalidated here since
        // InvalidatePossiblyObsoleteSlot() returns false also if the slot
        // is already invalidated.
        spinOn(s.$m, s.$o);
        found_valid_logicalslot = (+found_valid_logicalslot | +(s.$m.getU32(s.$o + 88 /* data.database */) !== 0 && s.$m.getI32(s.$o + 112 /* data.invalidated */) === RS_INVAL_NONE)) !== 0;
        spinOff(s.$m, s.$o);
      }
      // if the lock was released, start from scratch
      if (released_lock[0]) {
        continue restart$again;
      }
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
    // If any slots have been invalidated, recalculate the resource limits.
    if (invalidated) {
      ReplicationSlotsComputeRequiredXmin(false);
      ReplicationSlotsComputeRequiredLSN();
    }
    // Request the checkpointer to disable logical decoding if no valid
    // logical slots remain. If called by the checkpointer during a
    // checkpoint, only the request is initiated; actual deactivation is
    // deferred until after the checkpoint completes.
    if (invalidated_logical && !found_valid_logicalslot) {
      RequestDisableLogicalDecoding();
    }
    return invalidated;
  }
}

/**
 * Flush all replication slots to disk.
 *
 * It is convenient to flush dirty replication slots at the time of checkpoint.
 * Additionally, in case of a shutdown checkpoint, we also identify the slots
 * for which the confirmed_flush LSN has been updated since the last time it
 * was saved and flush them.
 */
export function CheckPointReplicationSlots(is_shutdown: boolean): void {
  let i: number = 0;
  let last_saved_restart_lsn_updated: boolean = false;
  elog(14, $c, 2335, 'CheckPointReplicationSlots')?.("performing replication slot checkpoint");
  // Prevent any slot from being created/dropped while we're active. As we
  // explicitly do *not* want to block iterating over replication_slots or
  // acquiring a slot we cannot take the control lock - but that's OK,
  // because holding ReplicationSlotAllocationLock is strictly stronger, and
  // enough to guarantee that nobody can change the in_use bits on us.
  //
  // Additionally, acquiring the Allocation lock is necessary to serialize
  // the slot flush process with concurrent slot WAL reservation. This
  // ensures that the WAL position being reserved is either flushed to disk
  // or is beyond or equal to the redo pointer of the current checkpoint
  // (See ReplicationSlotReserveWal for details).
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 36).lock, LW_SHARED);
  for (i = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    const s: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    if (!s.in_use) {
      continue;
    }
    const path = newBytes(1024);
    // save the slot to disk, locking is handled in SaveSlotToPath()
    pg_sprintf(path, "%s/%s", "pg_replslot", s.data.data);
    // Slot's data is not flushed each time the confirmed_flush LSN is
    // updated as that could lead to frequent writes.  However, we decide
    // to force a flush of all logical slot's data at the time of shutdown
    // if the confirmed_flush LSN is changed since we last flushed it to
    // disk.  This helps in avoiding an unnecessary retreat of the
    // confirmed_flush LSN after restart.
    if (is_shutdown && s.$m.getU32(s.$o + 88 /* data.database */) !== 0) {
      spinOn(s.$m, s.$o);
      if (s.$m.getI32(s.$o + 112 /* data.invalidated */) === RS_INVAL_NONE && s.$m.getUn64(s.$o + 120 /* data.confirmed_flush */) > s.last_saved_confirmed_flush) {
        s.just_dirtied = true;
        s.dirty = true;
      }
      spinOff(s.$m, s.$o);
    }
    // Track if we're going to update slot's last_saved_restart_lsn. We
    // need this to know if we need to recompute the required LSN.
    if (s.last_saved_restart_lsn !== s.$m.getUn64(s.$o + 104 /* data.restart_lsn */)) {
      last_saved_restart_lsn_updated = true;
    }
    SaveSlotToPath(s, path, LOG);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 36).lock);
  // Recompute the required LSN if SaveSlotToPath() updated
  // last_saved_restart_lsn for any slot.
  if (last_saved_restart_lsn_updated) {
    ReplicationSlotsComputeRequiredLSN();
  }
}

/**
 * Load all replication slots from disk into memory at server startup. This
 * needs to be run before we start crash recovery.
 */
export function StartupReplicationSlots(): void {
  let replication_dir: DIR = null;
  let replication_de: dirent = null;
  elog(14, $c, 2413, 'StartupReplicationSlots')?.("starting up replication slots");
  // restore all slots by iterating over all on-disk entries
  replication_dir = AllocateDir($("pg_replslot"));
  while ((replication_de = ReadDir(replication_dir, $("pg_replslot"))) !== null) {
    let de_type: PGFileType = 0;
    if (strcmp(replication_de.d_name, $(".")) === 0 || strcmp(replication_de.d_name, $("..")) === 0) {
      continue;
    }
    const path = newBytes(1036);
    pg_snprintf(path, 1036, "%s/%s", "pg_replslot", replication_de.d_name);
    de_type = get_dirent_type(path, replication_de, false, DEBUG1);
    // we're only creating directories here, skip if it's not our's
    if (de_type !== PGFILETYPE_ERROR && de_type !== PGFILETYPE_DIR) {
      continue;
    }
    // we crashed while a slot was being setup or deleted, clean up
    if (pg_str_endswith(replication_de.d_name, $(".tmp"))) {
      if (!rmtree(path, true)) {
        ereport(19, $c, 2438, 'StartupReplicationSlots')?.(errmsg("could not remove directory \"%s\"", path));
        continue;
      }
      fsync_fname($("pg_replslot"), true);
      continue;
    }
    // looks like a slot in a normal state, restore
    RestoreSlotFromDisk(replication_de.d_name);
  }
  FreeDir(replication_dir);
  // currently no slots exist, we're done.
  if (max_replication_slots + max_repack_replication_slots <= 0) {
    return;
  }
  // Now that we have recovered all the data, compute replication xmin
  ReplicationSlotsComputeRequiredXmin(false);
  ReplicationSlotsComputeRequiredLSN();
}

/**
 * Manipulation of on-disk state of replication slots
 *
 * NB: none of the routines below should take any notice whether a slot is the
 * current one or not, that's all handled a layer above.
 */
export function CreateSlotOnDisk(slot: ReplicationSlot): void {
  const path = newBytes(1024);
  // No need to take out the io_in_progress_lock, nobody else can see this
  // slot yet, so nobody else will write. We're reusing SaveSlotToPath which
  // takes out the lock, if we'd take the lock here, we'd deadlock.
  pg_sprintf(path, "%s/%s", "pg_replslot", slot.data.data);
  const tmppath = newBytes(1024);
  pg_sprintf(tmppath, "%s/%s.tmp", "pg_replslot", slot.data.data);
  const st = new stat_();
  // It's just barely possible that some previous effort to create or drop a
  // slot with this name left a temp directory lying around. If that seems
  // to be the case, try to remove it.  If the rmtree() fails, we'll error
  // out at the MakePGDirectory() below, so we don't bother checking
  // success.
  if (stat(tmppath, st) === 0 && (st.st_mode & 61440) === 16384) {
    rmtree(tmppath, true);
  }
  // Create and fsync the temporary slot directory.
  if (MakePGDirectory(tmppath) < 0) {
    throw ereport(21, $c, 2496, 'CreateSlotOnDisk')(errcode_for_file_access(), errmsg("could not create directory \"%s\": %m", tmppath));
  }
  fsync_fname(tmppath, true);
  // Write the actual state file.
  slot.dirty = true; // signal that we really need to write
  SaveSlotToPath(slot, tmppath, ERROR);
  // Rename the directory into place.
  if (rename(tmppath, path) !== 0) {
    throw ereport(21, $c, 2508, 'CreateSlotOnDisk')(errcode_for_file_access(), errmsg("could not rename file \"%s\" to \"%s\": %m", tmppath, path));
  }
  // If we'd now fail - really unlikely - we wouldn't know whether this slot
  // would persist after an OS crash or not - so, force a restart. The
  // restart would try to fsync this again till it works.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  fsync_fname(path, true);
  fsync_fname($("pg_replslot"), true);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/** Shared functionality between saving and creating a replication slot. */
export function SaveSlotToPath(slot: ReplicationSlot, dir: Ptr, elevel: number): void {
  let fd: number = 0;
  let was_dirty: boolean = false;
  // first check whether there's something to write out
  spinOn(slot.$m, slot.$o);
  was_dirty = slot.dirty;
  slot.just_dirtied = false;
  spinOff(slot.$m, slot.$o);
  // and don't do anything if there's nothing to write
  if (!was_dirty) {
    return;
  }
  LWLockAcquire(slot.io_in_progress_lock, LW_EXCLUSIVE);
  const cp = ReplicationSlotOnDisk.alloc();
  // silence valgrind :(
  memset(cp, 0, ReplicationSlotOnDisk.$size);
  const tmppath = newBytes(1024);
  pg_sprintf(tmppath, "%s/state.tmp", dir);
  const path = newBytes(1024);
  pg_sprintf(path, "%s/state", dir);
  fd = OpenTransientFile(tmppath, O_CREAT | O_EXCL | O_WRONLY | PG_BINARY);
  if (fd < 0) {
    // If not an ERROR, then release the lock before returning.  In case
    // of an ERROR, the error recovery path automatically releases the
    // lock, but no harm in explicitly releasing even in that case.  Note
    // that LWLockRelease() could affect errno.
    const save_errno: number = errno;
    LWLockRelease(slot.io_in_progress_lock);
    set_errno(save_errno);
    ereport(elevel, $c, 2569, 'SaveSlotToPath')?.(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", tmppath));
    return;
  }
  cp.magic = SLOT_MAGIC;
  cp.checksum = 0xffffffff;
  cp.version = SLOT_VERSION;
  cp.length = ReplicationSlotOnDiskV2Size;
  spinOn(slot.$m, slot.$o);
  memcpy(cp.slotdata, slot.data, sizeof(ReplicationSlotPersistentData));
  spinOff(slot.$m, slot.$o);
  cp.checksum = pg_comp_crc32c_sb8(cp.checksum, cp.$add(8 /* version */), 192);
  cp.checksum = (cp.checksum ^ 0xffffffff) >>> 0;
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_REPLICATION_SLOT_WRITE);
  if (write(fd, cp, ReplicationSlotOnDisk.$size) !== ReplicationSlotOnDisk.$size) {
    const save_errno: number = errno;
    pgstat_report_wait_end();
    CloseTransientFile(fd);
    unlink(tmppath);
    LWLockRelease(slot.io_in_progress_lock);
    // if write didn't set errno, assume problem is no disk space
    set_errno(save_errno ? save_errno : ENOSPC);
    ereport(elevel, $c, 2605, 'SaveSlotToPath')?.(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", tmppath));
    return;
  }
  pgstat_report_wait_end();
  // fsync the temporary file
  pgstat_report_wait_start(WAIT_EVENT_REPLICATION_SLOT_SYNC);
  if (pg_fsync(fd) !== 0) {
    const save_errno: number = errno;
    pgstat_report_wait_end();
    CloseTransientFile(fd);
    unlink(tmppath);
    LWLockRelease(slot.io_in_progress_lock);
    set_errno(save_errno);
    ereport(elevel, $c, 2625, 'SaveSlotToPath')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", tmppath));
    return;
  }
  pgstat_report_wait_end();
  if (CloseTransientFile(fd) !== 0) {
    const save_errno: number = errno;
    unlink(tmppath);
    LWLockRelease(slot.io_in_progress_lock);
    set_errno(save_errno);
    ereport(elevel, $c, 2641, 'SaveSlotToPath')?.(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", tmppath));
    return;
  }
  // rename to permanent file, fsync file and directory
  if (rename(tmppath, path) !== 0) {
    const save_errno: number = errno;
    unlink(tmppath);
    LWLockRelease(slot.io_in_progress_lock);
    set_errno(save_errno);
    ereport(elevel, $c, 2657, 'SaveSlotToPath')?.(errcode_for_file_access(), errmsg("could not rename file \"%s\" to \"%s\": %m", tmppath, path));
    return;
  }
  // Check CreateSlotOnDisk() for the reasoning of using a critical section.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  fsync_fname(path, false);
  fsync_fname(dir, true);
  fsync_fname($("pg_replslot"), true);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Successfully wrote, unset dirty bit, unless somebody dirtied again
  // already and remember the confirmed_flush LSN value.
  spinOn(slot.$m, slot.$o);
  if (!slot.just_dirtied) {
    slot.dirty = false;
  }
  slot.last_saved_confirmed_flush = cp.$m.getUn64(cp.$o + 112 /* slotdata.confirmed_flush */);
  slot.last_saved_restart_lsn = cp.$m.getUn64(cp.$o + 96 /* slotdata.restart_lsn */);
  spinOff(slot.$m, slot.$o);
  LWLockRelease(slot.io_in_progress_lock);
}

/** Load a single slot from disk into memory. */
export function RestoreSlotFromDisk(name: Ptr): void {
  let i: number = 0;
  let fd: number = 0;
  let restored: boolean = false;
  let readBytes: number = 0;
  let checksum: pg_crc32c = 0;
  let now: TimestampTz = 0n;
  const slotdir = newBytes(1036);
  // no need to lock here, no concurrent access allowed yet
  // delete temp file if it exists
  pg_sprintf(slotdir, "%s/%s", "pg_replslot", name);
  const path = newBytes(1046);
  pg_sprintf(path, "%s/state.tmp", slotdir);
  if (unlink(path) < 0 && errno !== ENOENT) {
    throw ereport(24, $c, 2711, 'RestoreSlotFromDisk')(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", path));
  }
  pg_sprintf(path, "%s/state", slotdir);
  elog(14, $c, 2717, 'RestoreSlotFromDisk')?.("restoring replication slot from \"%s\"", path);
  // on some operating systems fsyncing a file requires O_RDWR
  fd = OpenTransientFile(path, O_RDWR | PG_BINARY);
  // We do not need to handle this as we are rename()ing the directory into
  // place only after we fsync()ed the state file.
  if (fd < 0) {
    throw ereport(24, $c, 2727, 'RestoreSlotFromDisk')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  }
  // Sync state file before we're reading from it. We might have crashed
  // while it wasn't synced yet and we shouldn't continue on that basis.
  pgstat_report_wait_start(WAIT_EVENT_REPLICATION_SLOT_RESTORE_SYNC);
  if (pg_fsync(fd) !== 0) {
    throw ereport(24, $c, 2737, 'RestoreSlotFromDisk')(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", path));
  }
  pgstat_report_wait_end();
  // Also sync the parent directory
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  fsync_fname(slotdir, true);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // read part of statefile that's guaranteed to be version independent
  pgstat_report_wait_start(WAIT_EVENT_REPLICATION_SLOT_READ);
  const cp = ReplicationSlotOnDisk.alloc();
  readBytes = read(fd, cp, ReplicationSlotOnDiskConstantSize) | 0;
  pgstat_report_wait_end();
  if (readBytes !== ReplicationSlotOnDiskConstantSize) {
    if (readBytes < 0) {
      throw ereport(24, $c, 2755, 'RestoreSlotFromDisk')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", path));
    } else {
      throw ereport(24, $c, 2759, 'RestoreSlotFromDisk')(errcode(16779816), errmsg("could not read file \"%s\": read %d of %zu", path, readBytes, 16 /* slotdata */));
    }
  }
  // verify magic
  if (cp.magic !== SLOT_MAGIC) {
    throw ereport(24, $c, 2768, 'RestoreSlotFromDisk')(errcode(16779816), errmsg("replication slot file \"%s\" has wrong magic number: %u instead of %u", path, cp.magic, 0x1051ca1));
  }
  // verify version
  if (cp.version !== SLOT_VERSION) {
    throw ereport(24, $c, 2775, 'RestoreSlotFromDisk')(errcode(16779816), errmsg("replication slot file \"%s\" has unsupported version %u", path, cp.version));
  }
  // boundary check on length
  if (cp.length !== ReplicationSlotOnDiskV2Size) {
    throw ereport(24, $c, 2782, 'RestoreSlotFromDisk')(errcode(16779816), errmsg("replication slot file \"%s\" has corrupted length %u", path, cp.length));
  }
  // Now that we know the size, read the entire file
  pgstat_report_wait_start(WAIT_EVENT_REPLICATION_SLOT_READ);
  readBytes = read(fd, cp.$add(ReplicationSlotOnDiskConstantSize), cp.length) | 0;
  pgstat_report_wait_end();
  if (readBytes >>> 0 !== cp.length) {
    if (readBytes < 0) {
      throw ereport(24, $c, 2796, 'RestoreSlotFromDisk')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", path));
    } else {
      throw ereport(24, $c, 2800, 'RestoreSlotFromDisk')(errcode(16779816), errmsg("could not read file \"%s\": read %d of %zu", path, readBytes, cp.length));
    }
  }
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(24, $c, 2807, 'RestoreSlotFromDisk')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", path));
  }
  // now verify the CRC
  checksum = 0xffffffff;
  checksum = pg_comp_crc32c_sb8(checksum, cp.$add(8 /* version */), 192);
  checksum = (checksum ^ 0xffffffff) >>> 0;
  if (checksum !== cp.checksum) {
    throw ereport(24, $c, 2819, 'RestoreSlotFromDisk')(errmsg("checksum mismatch for replication slot file \"%s\": is %u, should be %u", path, checksum, cp.checksum));
  }
  // If we crashed with an ephemeral slot active, don't restore but delete
  // it.
  if (cp.$m.getI32(cp.$o + 84 /* slotdata.persistency */) !== RS_PERSISTENT) {
    if (!rmtree(slotdir, true)) {
      ereport(19, $c, 2831, 'RestoreSlotFromDisk')?.(errmsg("could not remove directory \"%s\"", slotdir));
    }
    fsync_fname($("pg_replslot"), true);
    return;
  }
  // Verify that requirements for the specific slot type are met. That's
  // important because if these aren't met we're not guaranteed to retain
  // all the necessary resources for the slot.
  //
  // NB: We have to do so *after* the above checks for ephemeral slots,
  // because otherwise a slot that shouldn't exist anymore could prevent
  // restarts.
  //
  // NB: Changing the requirements here also requires adapting
  // CheckSlotRequirements() and CheckLogicalDecodingRequirements().
  if (cp.$m.getU32(cp.$o + 80 /* slotdata.database */) !== InvalidOid) {
    if (wal_level < WAL_LEVEL_REPLICA) {
      throw ereport(22, $c, 2854, 'RestoreSlotFromDisk')(errcode(325), errmsg("logical replication slot \"%s\" exists, but \"wal_level\" < \"replica\"", cp.slotdata.data), errhint("Change \"wal_level\" to be \"replica\" or higher."));
    }
    // In standby mode, the hot standby must be enabled. This check is
    // necessary to ensure logical slots are invalidated when they become
    // incompatible due to insufficient wal_level. Otherwise, if the
    // primary reduces effective_wal_level < logical while hot standby is
    // disabled, primary disable logical decoding while hot standby is
    // disabled, logical slots would remain valid even after promotion.
    if (StandbyMode && !EnableHotStandby) {
      throw ereport(22, $c, 2869, 'RestoreSlotFromDisk')(errcode(325), errmsg("logical replication slot \"%s\" exists on the standby, but \"hot_standby\" = \"off\"", cp.slotdata.data), errhint("Change \"hot_standby\" to be \"on\"."));
    }
  } else if (wal_level < WAL_LEVEL_REPLICA) {
    throw ereport(22, $c, 2876, 'RestoreSlotFromDisk')(errcode(325), errmsg("physical replication slot \"%s\" exists, but \"wal_level\" < \"replica\"", cp.slotdata.data), errhint("Change \"wal_level\" to be \"replica\" or higher."));
  }
  // Nothing can be active yet, don't lock anything.  Note we iterate up to
  // max_replication_slots instead of adding max_repack_replication_slots as
  // in all other places, because we must enforce the GUC value in case
  // there were more slots before the shutdown than what it is set up to
  // now.
  for (i = 0; i < max_replication_slots; i++) {
    let slot: ReplicationSlot = null;
    slot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    if (slot.in_use) {
      continue;
    }
    // restore the entire set of persistent data
    memcpy(slot.data, cp.slotdata, sizeof(ReplicationSlotPersistentData));
    // initialize in memory state
    slot.effective_xmin = cp.$m.getU32(cp.$o + 88 /* slotdata.xmin */);
    slot.effective_catalog_xmin = cp.$m.getU32(cp.$o + 92 /* slotdata.catalog_xmin */);
    slot.last_saved_confirmed_flush = cp.$m.getUn64(cp.$o + 112 /* slotdata.confirmed_flush */);
    slot.last_saved_restart_lsn = cp.$m.getUn64(cp.$o + 96 /* slotdata.restart_lsn */);
    slot.candidate_catalog_xmin = InvalidTransactionId;
    slot.candidate_xmin_lsn = InvalidXLogRecPtr;
    slot.candidate_restart_lsn = InvalidXLogRecPtr;
    slot.candidate_restart_valid = InvalidXLogRecPtr;
    slot.in_use = true;
    slot.active_proc = -1;
    // Set the time since the slot has become inactive after loading the
    // slot from the disk into memory. Whoever acquires the slot i.e.
    // makes the slot active will reset it. Use the same inactive_since
    // time for all the slots.
    if (now === 0n) {
      now = GetCurrentTimestamp();
    }
    ReplicationSlotSetInactiveSince(slot, now, false);
    restored = true;
    break;
  }
  if (!restored) {
    throw ereport(22, $c, 2932, 'RestoreSlotFromDisk')(errmsg("too many replication slots active before shutdown"), errhint("Increase \"max_replication_slots\" and try again."));
  }
}

/**
 * Maps an invalidation reason for a replication slot to
 * ReplicationSlotInvalidationCause.
 */
export function GetSlotInvalidationCause(cause_name: Ptr): ReplicationSlotInvalidationCause {
  // Search lookup table for the cause having this name
  for (let i: number = 0; i <= RS_INVAL_MAX_CAUSES; i++) {
    if (strcmp(SlotInvalidationCauses[i].cause_name, cause_name) === 0) {
      return SlotInvalidationCauses[i].cause;
    }
  }
  return RS_INVAL_NONE; // to keep compiler quiet
}

/**
 * Maps a ReplicationSlotInvalidationCause to the invalidation
 * reason for a replication slot.
 */
export function GetSlotInvalidationCauseName(cause: ReplicationSlotInvalidationCause): Ptr {
  // Search lookup table for the name of this cause
  for (let i: number = 0; i <= RS_INVAL_MAX_CAUSES; i++) {
    if (SlotInvalidationCauses[i].cause === cause) {
      return SlotInvalidationCauses[i].cause_name;
    }
  }
  return $("none"); // to keep compiler quiet
}

/**
 * A helper function to validate slots specified in GUC synchronized_standby_slots.
 *
 * The rawname will be parsed, and the result will be saved into *elemlist.
 */
export function validate_sync_standby_slots(rawname: Ptr, elemlist: Arr<List>): boolean {
  // Verify syntax and parse string into a list of identifiers
  if (!SplitIdentifierString(rawname, 44 /* ',' */, elemlist)) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("List syntax is invalid."));
    return false;
  }
  // Iterate the list to validate each slot name
  {
    let name: Ptr = null;
    let name__outerloop: Ptr = intPtr(1);
    for (; name__outerloop; name__outerloop = null) {
      for (let name__state = { l: elemlist[0], i: 0 } as ForEachState; name__state.l !== null && name__state.i < name__state.l.length && (name = ListCell.at(name__state.l.elements, name__state.i).ptr_value, true); name__state.i++) {
        const err_code = [0];
        const err_msg = [null] as Arr<Ptr>;
        const err_hint = [null] as Arr<Ptr>;
        if (!ReplicationSlotValidateNameInternal(name, false, err_code, err_msg, err_hint)) {
          GUC_check_errcode(err_code[0]);
          pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("%s", err_msg[0]));
          if (err_hint[0] !== null) {
            pre_format_elog_string(errno, null), set_GUC_check_errhint_string(format_elog_string("%s", err_hint[0]));
          }
          return false;
        }
      }
    }
  }
  return true;
}

/** GUC check_hook for synchronized_standby_slots */
export function check_synchronized_standby_slots(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let $tmp: Ptr;
  let rawname: Ptr = null;
  let ptr$: Mem = null, ptr = 0;
  const elemlist = [null] as Arr<List>;
  let size: number = 0;
  let ok: boolean = false;
  let config: SyncStandbySlotsConfigData = null;
  if (newval[0].$i8(0) === 0 /* \x0 */) {
    return true;
  }
  // Need a modifiable copy of the GUC string
  rawname = pstrdup(newval[0]);
  // Now verify if the specified slots exist and have correct type
  ok = validate_sync_standby_slots(rawname, elemlist);
  if (!ok || elemlist[0] === null) {
    pfree(rawname);
    list_free(elemlist[0]);
    return ok;
  }
  // Compute the size required for the SyncStandbySlotsConfigData struct
  size = 4 /* slot_names */;
  {
    let slot_name: Ptr = null;
    let slot_name__outerloop: Ptr = intPtr(1);
    for (; slot_name__outerloop; slot_name__outerloop = null) {
      for (let slot_name__state = { l: elemlist[0], i: 0 } as ForEachState; slot_name__state.l !== null && slot_name__state.i < slot_name__state.l.length && (slot_name = ListCell.at(slot_name__state.l.elements, slot_name__state.i).ptr_value, true); slot_name__state.i++) {
        size = size + (strlen(slot_name) + 1) | 0;
      }
    }
  }
  // GUC extra value must be guc_malloc'd, not palloc'd
  config = allocSome(SyncStandbySlotsConfigData, size);
  if (config === null) {
    return false;
  }
  // Transform the data into SyncStandbySlotsConfigData
  config.nslotnames = list_length(elemlist[0]);
  ptr$ = memOf($tmp = config.slot_names), ptr = offOf($tmp);
  {
    let slot_name: Ptr = null;
    let slot_name__outerloop: Ptr = intPtr(1);
    for (; slot_name__outerloop; slot_name__outerloop = null) {
      for (let slot_name__state = { l: elemlist[0], i: 0 } as ForEachState; slot_name__state.l !== null && slot_name__state.i < slot_name__state.l.length && (slot_name = ListCell.at(slot_name__state.l.elements, slot_name__state.i).ptr_value, true); slot_name__state.i++) {
        strcpy(ptrTo(ptr$, ptr), slot_name);
        ptr += strlen(slot_name) + 1;
      }
    }
  }
  extra[0] = config;
  pfree(rawname);
  list_free(elemlist[0]);
  return true;
}

/** GUC assign_hook for synchronized_standby_slots */
export function assign_synchronized_standby_slots(newval: Ptr, extra: any): void {
  // The standby slots may have changed, so we must recompute the oldest
  // LSN.
  ss_oldest_flush_lsn = InvalidXLogRecPtr;
  synchronized_standby_slots_config = extra;
}

/** Check if the passed slot_name is specified in the synchronized_standby_slots GUC. */
export function SlotExistsInSyncStandbySlots(slot_name: Ptr): boolean {
  let $tmp: Ptr;
  let standby_slot_name$: Mem = null, standby_slot_name = 0;
  // Return false if there is no value in synchronized_standby_slots
  if (synchronized_standby_slots_config === null) {
    return false;
  }
  // XXX: We are not expecting this list to be long so a linear search
  // shouldn't hurt but if that turns out not to be true then we can cache
  // this information for each WalSender as well.
  standby_slot_name$ = memOf($tmp = synchronized_standby_slots_config.slot_names), standby_slot_name = offOf($tmp);
  for (let i: number = 0; i < synchronized_standby_slots_config.nslotnames; i++) {
    if (strcmp(ptrTo(standby_slot_name$, standby_slot_name), slot_name) === 0) {
      return true;
    }
    standby_slot_name += strlen(ptrTo(standby_slot_name$, standby_slot_name)) + 1;
  }
  return false;
}

/**
 * Return true if the slots specified in synchronized_standby_slots have caught up to
 * the given WAL location, false otherwise.
 *
 * The elevel parameter specifies the error level used for logging messages
 * related to slots that do not exist, are invalidated, or are inactive.
 */
export function StandbySlotsHaveCaughtup(wait_for_lsn: XLogRecPtr, elevel: number): boolean {
  let $tmp: Ptr;
  let name$: Mem = null, name = 0;
  let caught_up_slot_num: number = 0;
  let min_restart_lsn: XLogRecPtr = InvalidXLogRecPtr;
  // Don't need to wait for the standbys to catch up if there is no value in
  // synchronized_standby_slots.
  if (synchronized_standby_slots_config === null) {
    return true;
  }
  // Don't need to wait for the standbys to catch up if we are on a standby
  // server, since we do not support syncing slots to cascading standbys.
  if (RecoveryInProgress()) {
    return true;
  }
  // Don't need to wait for the standbys to catch up if they are already
  // beyond the specified WAL location.
  if (ss_oldest_flush_lsn !== 0 && ss_oldest_flush_lsn >= wait_for_lsn) {
    return true;
  }
  // To prevent concurrent slot dropping and creation while filtering the
  // slots, take the ReplicationSlotControlLock outside of the loop.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  name$ = memOf($tmp = synchronized_standby_slots_config.slot_names), name = offOf($tmp);
  for (let i: number = 0; i < synchronized_standby_slots_config.nslotnames; i++) {
    let restart_lsn: XLogRecPtr = 0;
    let invalidated: boolean = false;
    let inactive: boolean = false;
    let slot: ReplicationSlot = null;
    slot = SearchNamedReplicationSlot(ptrTo(name$, name), false);
    // If a slot name provided in synchronized_standby_slots does not
    // exist, report a message and exit the loop.
    if (slot === null) {
      ereport(elevel, $c, 3169, 'StandbySlotsHaveCaughtup')?.(errcode(50856066), errmsg("replication slot \"%s\" specified in parameter \"%s\" does not exist", ptrTo(name$, name), "synchronized_standby_slots"), errdetail("Logical replication is waiting on the standby associated with replication slot \"%s\".", ptrTo(name$, name)), errhint("Create the replication slot \"%s\" or amend parameter \"%s\".", ptrTo(name$, name), "synchronized_standby_slots"));
      break;
    }
    // Same as above: if a slot is not physical, exit the loop.
    if (slot.$m.getU32(slot.$o + 88 /* data.database */) !== 0) {
      ereport(elevel, $c, 3183, 'StandbySlotsHaveCaughtup')?.(errcode(50856066), errmsg("cannot specify logical replication slot \"%s\" in parameter \"%s\"", ptrTo(name$, name), "synchronized_standby_slots"), errdetail("Logical replication is waiting for correction on replication slot \"%s\".", ptrTo(name$, name)), errhint("Remove the logical replication slot \"%s\" from parameter \"%s\".", ptrTo(name$, name), "synchronized_standby_slots"));
      break;
    }
    spinOn(slot.$m, slot.$o);
    restart_lsn = slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */);
    invalidated = slot.$m.getI32(slot.$o + 112 /* data.invalidated */) !== RS_INVAL_NONE;
    inactive = slot.active_proc === -1;
    spinOff(slot.$m, slot.$o);
    if (invalidated) {
      // Specified physical slot has been invalidated
      ereport(elevel, $c, 3203, 'StandbySlotsHaveCaughtup')?.(errcode(325), errmsg("physical replication slot \"%s\" specified in parameter \"%s\" has been invalidated", ptrTo(name$, name), "synchronized_standby_slots"), errdetail("Logical replication is waiting on the standby associated with replication slot \"%s\".", ptrTo(name$, name)), errhint("Drop and recreate the replication slot \"%s\", or amend parameter \"%s\".", ptrTo(name$, name), "synchronized_standby_slots"));
      break;
    }
    if (restart_lsn === 0 || restart_lsn < wait_for_lsn) {
      // Log a message if no active_pid for this physical slot
      if (inactive) {
        ereport(elevel, $c, 3218, 'StandbySlotsHaveCaughtup')?.(errcode(325), errmsg("replication slot \"%s\" specified in parameter \"%s\" does not have active_pid", ptrTo(name$, name), "synchronized_standby_slots"), errdetail("Logical replication is waiting on the standby associated with replication slot \"%s\".", ptrTo(name$, name)), errhint("Start the standby associated with the replication slot \"%s\", or amend parameter \"%s\".", ptrTo(name$, name), "synchronized_standby_slots"));
      }
      // Continue if the current slot hasn't caught up.
      break;
    }
    if (min_restart_lsn === 0 || min_restart_lsn > restart_lsn) {
      min_restart_lsn = restart_lsn;
    }
    caught_up_slot_num++;
    name += strlen(ptrTo(name$, name)) + 1;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  // Return false if not all the standbys have caught up to the specified
  // WAL location.
  if (caught_up_slot_num !== synchronized_standby_slots_config.nslotnames) {
    return false;
  }
  // The ss_oldest_flush_lsn must not retreat.
  ss_oldest_flush_lsn = min_restart_lsn;
  return true;
}

/**
 * Wait for physical standbys to confirm receiving the given lsn.
 *
 * Used by logical decoding SQL functions. It waits for physical standbys
 * corresponding to the physical slots specified in the synchronized_standby_slots GUC.
 */
export function WaitForStandbyConfirmation(wait_for_lsn: XLogRecPtr): void {
  // Don't need to wait for the standby to catch up if the current acquired
  // slot is not a logical failover slot, or there is no value in
  // synchronized_standby_slots.
  if (!MyReplicationSlot.$m.getBool(MyReplicationSlot.$o + 202 /* data.failover */) || synchronized_standby_slots_config === null) {
    return;
  }
  ConditionVariablePrepareToSleep(WalSndCtl.wal_confirm_rcv_cv);
  for (;;) {
    CHECK_FOR_INTERRUPTS();
    if (ConfigReloadPending) {
      set_ConfigReloadPending(0);
      ProcessConfigFile(PGC_SIGHUP);
    }
    // Exit if done waiting for every slot.
    if (StandbySlotsHaveCaughtup(wait_for_lsn, WARNING)) {
      break;
    }
    // Wait for the slots in the synchronized_standby_slots to catch up,
    // but use a timeout (1s) so we can also check if the
    // synchronized_standby_slots has been changed.
    ConditionVariableTimedSleep(WalSndCtl.wal_confirm_rcv_cv, 1000, WAIT_EVENT_WAIT_FOR_STANDBY_CONFIRMATION);
  }
  ConditionVariableCancelSleep();
}
