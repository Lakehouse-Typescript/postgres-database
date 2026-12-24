// wait_event.c
//   Wait event reporting infrastructure.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/activity/wait_event.c
//
// NOTES
//
// To make pgstat_report_wait_start() and pgstat_report_wait_end() as
// lightweight as possible, they do not check if shared memory (MyProc
// specifically, where the wait event is stored) is already available. Instead
// we initially set my_wait_event_info to a process local variable, which then
// is redirected to shared memory using pgstat_set_wait_event_storage(). For
// the same reason pgstat_track_activities is not checked - the check adds
// more work than it saves.
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { ShmemRequestHashWithOpts } from '../../storage/ipc/shmem_hash.ts';
import { GetLockNameFromTagType } from '../../storage/lmgr/lmgr.ts';
import { GetLWLockIdentifier, LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { ShmemCallbacks, ShmemHashOpts, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { HASH_ENTER, HASH_FIND, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { PG_WAIT_ACTIVITY, PG_WAIT_BUFFER, PG_WAIT_CLIENT, PG_WAIT_EXTENSION, PG_WAIT_INJECTIONPOINT, PG_WAIT_IO, PG_WAIT_IPC, PG_WAIT_LOCK, PG_WAIT_LWLOCK, PG_WAIT_TIMEOUT } from '../../../include/utils/wait_classes.ts';
import { WAIT_EVENT_AIO_IO_COMPLETION, WAIT_EVENT_AIO_IO_URING_EXECUTION, WAIT_EVENT_AIO_IO_URING_SUBMIT, WAIT_EVENT_APPEND_READY, WAIT_EVENT_ARCHIVER_MAIN, WAIT_EVENT_ARCHIVE_CLEANUP_COMMAND, WAIT_EVENT_ARCHIVE_COMMAND, WAIT_EVENT_AUTOVACUUM_MAIN, WAIT_EVENT_BACKEND_TERMINATION, WAIT_EVENT_BACKUP_WAIT_WAL_ARCHIVE, WAIT_EVENT_BASEBACKUP_READ, WAIT_EVENT_BASEBACKUP_SYNC, WAIT_EVENT_BASEBACKUP_WRITE, WAIT_EVENT_BASE_BACKUP_THROTTLE, WAIT_EVENT_BGWORKER_SHUTDOWN, WAIT_EVENT_BGWORKER_STARTUP, WAIT_EVENT_BGWRITER_HIBERNATE, WAIT_EVENT_BGWRITER_MAIN, WAIT_EVENT_BTREE_PAGE, WAIT_EVENT_BUFFER_CLEANUP, WAIT_EVENT_BUFFER_EXCLUSIVE, WAIT_EVENT_BUFFER_IO, WAIT_EVENT_BUFFER_SHARED, WAIT_EVENT_BUFFER_SHARE_EXCLUSIVE, WAIT_EVENT_BUFFILE_READ, WAIT_EVENT_BUFFILE_TRUNCATE, WAIT_EVENT_BUFFILE_WRITE, WAIT_EVENT_CHECKPOINTER_MAIN, WAIT_EVENT_CHECKPOINTER_SHUTDOWN, WAIT_EVENT_CHECKPOINT_DELAY_COMPLETE, WAIT_EVENT_CHECKPOINT_DELAY_START, WAIT_EVENT_CHECKPOINT_DONE, WAIT_EVENT_CHECKPOINT_START, WAIT_EVENT_CHECKPOINT_WRITE_DELAY, WAIT_EVENT_CLIENT_READ, WAIT_EVENT_CLIENT_WRITE, WAIT_EVENT_COMMIT_DELAY, WAIT_EVENT_CONTROL_FILE_READ, WAIT_EVENT_CONTROL_FILE_SYNC, WAIT_EVENT_CONTROL_FILE_SYNC_UPDATE, WAIT_EVENT_CONTROL_FILE_WRITE, WAIT_EVENT_CONTROL_FILE_WRITE_UPDATE, WAIT_EVENT_COPY_FILE_COPY, WAIT_EVENT_COPY_FILE_READ, WAIT_EVENT_COPY_FILE_WRITE, WAIT_EVENT_COPY_FROM_READ, WAIT_EVENT_COPY_TO_WRITE, WAIT_EVENT_DATA_FILE_EXTEND, WAIT_EVENT_DATA_FILE_FLUSH, WAIT_EVENT_DATA_FILE_IMMEDIATE_SYNC, WAIT_EVENT_DATA_FILE_PREFETCH, WAIT_EVENT_DATA_FILE_READ, WAIT_EVENT_DATA_FILE_SYNC, WAIT_EVENT_DATA_FILE_TRUNCATE, WAIT_EVENT_DATA_FILE_WRITE, WAIT_EVENT_DSM_ALLOCATE, WAIT_EVENT_DSM_FILL_ZERO_WRITE, WAIT_EVENT_EXECUTE_GATHER, WAIT_EVENT_GSS_OPEN_SERVER, WAIT_EVENT_HASH_BATCH_ALLOCATE, WAIT_EVENT_HASH_BATCH_ELECT, WAIT_EVENT_HASH_BATCH_LOAD, WAIT_EVENT_HASH_BUILD_ALLOCATE, WAIT_EVENT_HASH_BUILD_ELECT, WAIT_EVENT_HASH_BUILD_HASH_INNER, WAIT_EVENT_HASH_BUILD_HASH_OUTER, WAIT_EVENT_HASH_GROW_BATCHES_DECIDE, WAIT_EVENT_HASH_GROW_BATCHES_ELECT, WAIT_EVENT_HASH_GROW_BATCHES_FINISH, WAIT_EVENT_HASH_GROW_BATCHES_REALLOCATE, WAIT_EVENT_HASH_GROW_BATCHES_REPARTITION, WAIT_EVENT_HASH_GROW_BUCKETS_ELECT, WAIT_EVENT_HASH_GROW_BUCKETS_REALLOCATE, WAIT_EVENT_HASH_GROW_BUCKETS_REINSERT, WAIT_EVENT_IO_WORKER_MAIN, WAIT_EVENT_LIBPQWALRECEIVER_CONNECT, WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE, WAIT_EVENT_LOCK_FILE_ADDTODATADIR_READ, WAIT_EVENT_LOCK_FILE_ADDTODATADIR_SYNC, WAIT_EVENT_LOCK_FILE_ADDTODATADIR_WRITE, WAIT_EVENT_LOCK_FILE_CREATE_READ, WAIT_EVENT_LOCK_FILE_CREATE_SYNC, WAIT_EVENT_LOCK_FILE_CREATE_WRITE, WAIT_EVENT_LOCK_FILE_RECHECKDATADIR_READ, WAIT_EVENT_LOGICAL_APPLY_MAIN, WAIT_EVENT_LOGICAL_APPLY_SEND_DATA, WAIT_EVENT_LOGICAL_LAUNCHER_MAIN, WAIT_EVENT_LOGICAL_PARALLEL_APPLY_MAIN, WAIT_EVENT_LOGICAL_PARALLEL_APPLY_STATE_CHANGE, WAIT_EVENT_LOGICAL_REWRITE_CHECKPOINT_SYNC, WAIT_EVENT_LOGICAL_REWRITE_MAPPING_SYNC, WAIT_EVENT_LOGICAL_REWRITE_MAPPING_WRITE, WAIT_EVENT_LOGICAL_REWRITE_SYNC, WAIT_EVENT_LOGICAL_REWRITE_TRUNCATE, WAIT_EVENT_LOGICAL_REWRITE_WRITE, WAIT_EVENT_LOGICAL_SYNC_DATA, WAIT_EVENT_LOGICAL_SYNC_STATE_CHANGE, WAIT_EVENT_MESSAGE_QUEUE_INTERNAL, WAIT_EVENT_MESSAGE_QUEUE_PUT_MESSAGE, WAIT_EVENT_MESSAGE_QUEUE_RECEIVE, WAIT_EVENT_MESSAGE_QUEUE_SEND, WAIT_EVENT_MULTIXACT_CREATION, WAIT_EVENT_PARALLEL_BITMAP_SCAN, WAIT_EVENT_PARALLEL_CREATE_INDEX_SCAN, WAIT_EVENT_PARALLEL_FINISH, WAIT_EVENT_PG_SLEEP, WAIT_EVENT_PROCARRAY_GROUP_UPDATE, WAIT_EVENT_PROC_SIGNAL_BARRIER, WAIT_EVENT_PROMOTE, WAIT_EVENT_RECOVERY_APPLY_DELAY, WAIT_EVENT_RECOVERY_CONFLICT_SNAPSHOT, WAIT_EVENT_RECOVERY_CONFLICT_TABLESPACE, WAIT_EVENT_RECOVERY_END_COMMAND, WAIT_EVENT_RECOVERY_PAUSE, WAIT_EVENT_RECOVERY_RETRIEVE_RETRY_INTERVAL, WAIT_EVENT_RECOVERY_WAL_STREAM, WAIT_EVENT_REGISTER_SYNC_REQUEST, WAIT_EVENT_RELATION_MAP_READ, WAIT_EVENT_RELATION_MAP_REPLACE, WAIT_EVENT_RELATION_MAP_WRITE, WAIT_EVENT_REORDER_BUFFER_READ, WAIT_EVENT_REORDER_BUFFER_WRITE, WAIT_EVENT_REORDER_LOGICAL_MAPPING_READ, WAIT_EVENT_REPACK_WORKER_EXPORT, WAIT_EVENT_REPLICATION_ORIGIN_DROP, WAIT_EVENT_REPLICATION_SLOTSYNC_MAIN, WAIT_EVENT_REPLICATION_SLOTSYNC_SHUTDOWN, WAIT_EVENT_REPLICATION_SLOT_DROP, WAIT_EVENT_REPLICATION_SLOT_READ, WAIT_EVENT_REPLICATION_SLOT_RESTORE_SYNC, WAIT_EVENT_REPLICATION_SLOT_SYNC, WAIT_EVENT_REPLICATION_SLOT_WRITE, WAIT_EVENT_RESTORE_COMMAND, WAIT_EVENT_SAFE_SNAPSHOT, WAIT_EVENT_SLRU_FLUSH_SYNC, WAIT_EVENT_SLRU_READ, WAIT_EVENT_SLRU_SYNC, WAIT_EVENT_SLRU_WRITE, WAIT_EVENT_SNAPBUILD_READ, WAIT_EVENT_SNAPBUILD_SYNC, WAIT_EVENT_SNAPBUILD_WRITE, WAIT_EVENT_SPIN_DELAY, WAIT_EVENT_SSL_OPEN_SERVER, WAIT_EVENT_SYNC_REP, WAIT_EVENT_SYSLOGGER_MAIN, WAIT_EVENT_TIMELINE_HISTORY_FILE_SYNC, WAIT_EVENT_TIMELINE_HISTORY_FILE_WRITE, WAIT_EVENT_TIMELINE_HISTORY_READ, WAIT_EVENT_TIMELINE_HISTORY_SYNC, WAIT_EVENT_TIMELINE_HISTORY_WRITE, WAIT_EVENT_TWOPHASE_FILE_READ, WAIT_EVENT_TWOPHASE_FILE_SYNC, WAIT_EVENT_TWOPHASE_FILE_WRITE, WAIT_EVENT_VACUUM_DELAY, WAIT_EVENT_VACUUM_TRUNCATE, WAIT_EVENT_VERSION_FILE_SYNC, WAIT_EVENT_VERSION_FILE_WRITE, WAIT_EVENT_WAIT_FOR_STANDBY_CONFIRMATION, WAIT_EVENT_WAIT_FOR_WAL_FLUSH, WAIT_EVENT_WAIT_FOR_WAL_REPLAY, WAIT_EVENT_WAIT_FOR_WAL_WRITE, WAIT_EVENT_WALSENDER_TIMELINE_HISTORY_READ, WAIT_EVENT_WAL_BOOTSTRAP_SYNC, WAIT_EVENT_WAL_BOOTSTRAP_WRITE, WAIT_EVENT_WAL_COPY_READ, WAIT_EVENT_WAL_COPY_SYNC, WAIT_EVENT_WAL_COPY_WRITE, WAIT_EVENT_WAL_INIT_SYNC, WAIT_EVENT_WAL_INIT_WRITE, WAIT_EVENT_WAL_READ, WAIT_EVENT_WAL_RECEIVER_EXIT, WAIT_EVENT_WAL_RECEIVER_MAIN, WAIT_EVENT_WAL_RECEIVER_UPSTREAM_CATCHUP, WAIT_EVENT_WAL_RECEIVER_WAIT_START, WAIT_EVENT_WAL_SENDER_MAIN, WAIT_EVENT_WAL_SENDER_WAIT_FOR_WAL, WAIT_EVENT_WAL_SENDER_WRITE_DATA, WAIT_EVENT_WAL_SUMMARIZER_ERROR, WAIT_EVENT_WAL_SUMMARIZER_WAL, WAIT_EVENT_WAL_SUMMARY_READ, WAIT_EVENT_WAL_SUMMARY_READY, WAIT_EVENT_WAL_SUMMARY_WRITE, WAIT_EVENT_WAL_SYNC, WAIT_EVENT_WAL_SYNC_METHOD_ASSIGN, WAIT_EVENT_WAL_WRITE, WAIT_EVENT_WAL_WRITER_MAIN, WAIT_EVENT_XACT_GROUP_UPDATE } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Mem, Ptr, View, allocator, asView, globalRef, newArray, refAt, reserve, reserved, scalarBox, setArr, struct, typed, viewRef } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_get_num_entries, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { strlcpy, strlen } from '../../../runtime/libc.ts';
import { SpinLockInit, spinOff, spinOn } from '../../../runtime/process.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';
import type { WaitEventActivity, WaitEventBuffer, WaitEventClient, WaitEventIO, WaitEventIPC, WaitEventTimeout } from '../../../include/utils/wait_event_types.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const WAIT_EVENT_CUSTOM_INITIAL_ID = 1;
export const WAIT_EVENT_CLASS_MASK = 4278190080;
export const WAIT_EVENT_CUSTOM_HASH_SIZE = 128;
export const WAIT_EVENT_ID_MASK = 65535;

/** hash table entries */
export class WaitEventCustomEntryByInfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** hash key */
  get wait_event_info(): number { return this.$m.getU32(this.$o); }
  set wait_event_info(v: number) { this.$m.setU32(this.$o, v); }
  /** custom wait event name */
  wait_event_name$at(i: number): number { return this.$m.getI8(this.$o + 4 + i); }
  wait_event_name$put(i: number, v: number): number { this.$m.setI8(this.$o + 4 + i, v); return v; }
  get wait_event_name(): Ptr { return new Ptr(this.$m, this.$o + 4); }
  set wait_event_name(v: Ptr) { setArr(this.wait_event_name, v, 64); }
  static of(p: any): WaitEventCustomEntryByInfo { return p === null || p.constructor === WaitEventCustomEntryByInfo ? p : p.$m !== undefined ? new WaitEventCustomEntryByInfo(p.$m, p.$o) : asView(WaitEventCustomEntryByInfo, p); }
  static at(p: Ptr, i: number): WaitEventCustomEntryByInfo { return new WaitEventCustomEntryByInfo(p.$m, p.$o + i * 68); }
  static from(p: Ptr, n: number): WaitEventCustomEntryByInfo { return new WaitEventCustomEntryByInfo(p.$m, p.$o + n); }
  static alloc(n: number = 68): WaitEventCustomEntryByInfo { const o = reserve(n); return new WaitEventCustomEntryByInfo(reserved, o); }
  static palloc(n: number = 68): WaitEventCustomEntryByInfo { const o = allocator.take(allocator.current(), n); return new WaitEventCustomEntryByInfo(reserved, o); }
  static $size = 68;
}

export class WaitEventCustomEntryByName extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** hash key */
  wait_event_name$at(i: number): number { return this.$m.getI8(this.$o + i); }
  wait_event_name$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get wait_event_name(): Ptr { return new Ptr(this.$m, this.$o); }
  set wait_event_name(v: Ptr) { setArr(this.wait_event_name, v, 64); }
  get wait_event_info(): number { return this.$m.getU32(this.$o + 64); }
  set wait_event_info(v: number) { this.$m.setU32(this.$o + 64, v); }
  static of(p: any): WaitEventCustomEntryByName { return p === null || p.constructor === WaitEventCustomEntryByName ? p : p.$m !== undefined ? new WaitEventCustomEntryByName(p.$m, p.$o) : asView(WaitEventCustomEntryByName, p); }
  static at(p: Ptr, i: number): WaitEventCustomEntryByName { return new WaitEventCustomEntryByName(p.$m, p.$o + i * 68); }
  static from(p: Ptr, n: number): WaitEventCustomEntryByName { return new WaitEventCustomEntryByName(p.$m, p.$o + n); }
  static alloc(n: number = 68): WaitEventCustomEntryByName { const o = reserve(n); return new WaitEventCustomEntryByName(reserved, o); }
  static palloc(n: number = 68): WaitEventCustomEntryByName { const o = allocator.take(allocator.current(), n); return new WaitEventCustomEntryByName(reserved, o); }
  static $size = 68;
}

/** dynamic allocation counter for custom wait events */
export class WaitEventCustomCounterData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** next ID to assign */
  get nextId(): number { return this.$m.getI32(this.$o); }
  set nextId(v: number) { this.$m.setI32(this.$o, v); }
  /** protects the counter */
  get mutex(): slock_t { return this.$m.getI32(this.$o + 4); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): WaitEventCustomCounterData { return p === null || p.constructor === WaitEventCustomCounterData ? p : p.$m !== undefined ? new WaitEventCustomCounterData(p.$m, p.$o) : asView(WaitEventCustomCounterData, p); }
  static at(p: Ptr, i: number): WaitEventCustomCounterData { return new WaitEventCustomCounterData(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): WaitEventCustomCounterData { return new WaitEventCustomCounterData(p.$m, p.$o + n); }
  static alloc(n: number = 8): WaitEventCustomCounterData { const o = reserve(n); return new WaitEventCustomCounterData(reserved, o); }
  static palloc(n: number = 8): WaitEventCustomCounterData { const o = allocator.take(allocator.current(), n); return new WaitEventCustomCounterData(reserved, o); }
  static $size = 8;
}

/** For error reports. */
const $c = 'wait_event.c';

export function pgstat_get_wait_activity(w: WaitEventActivity): Ptr {
  let event_name: Ptr = $("unknown wait event");
  switch (w) {
    case WAIT_EVENT_ARCHIVER_MAIN:
      event_name = $("ArchiverMain");
      break;
    case WAIT_EVENT_AUTOVACUUM_MAIN:
      event_name = $("AutovacuumMain");
      break;
    case WAIT_EVENT_BGWRITER_HIBERNATE:
      event_name = $("BgwriterHibernate");
      break;
    case WAIT_EVENT_BGWRITER_MAIN:
      event_name = $("BgwriterMain");
      break;
    case WAIT_EVENT_CHECKPOINTER_MAIN:
      event_name = $("CheckpointerMain");
      break;
    case WAIT_EVENT_CHECKPOINTER_SHUTDOWN:
      event_name = $("CheckpointerShutdown");
      break;
    case WAIT_EVENT_IO_WORKER_MAIN:
      event_name = $("IoWorkerMain");
      break;
    case WAIT_EVENT_LOGICAL_APPLY_MAIN:
      event_name = $("LogicalApplyMain");
      break;
    case WAIT_EVENT_LOGICAL_LAUNCHER_MAIN:
      event_name = $("LogicalLauncherMain");
      break;
    case WAIT_EVENT_LOGICAL_PARALLEL_APPLY_MAIN:
      event_name = $("LogicalParallelApplyMain");
      break;
    case WAIT_EVENT_RECOVERY_WAL_STREAM:
      event_name = $("RecoveryWalStream");
      break;
    case WAIT_EVENT_REPLICATION_SLOTSYNC_MAIN:
      event_name = $("ReplicationSlotsyncMain");
      break;
    case WAIT_EVENT_REPLICATION_SLOTSYNC_SHUTDOWN:
      event_name = $("ReplicationSlotsyncShutdown");
      break;
    case WAIT_EVENT_SYSLOGGER_MAIN:
      event_name = $("SysloggerMain");
      break;
    case WAIT_EVENT_WAL_RECEIVER_MAIN:
      event_name = $("WalReceiverMain");
      break;
    case WAIT_EVENT_WAL_SENDER_MAIN:
      event_name = $("WalSenderMain");
      break;
    case WAIT_EVENT_WAL_SUMMARIZER_WAL:
      event_name = $("WalSummarizerWal");
      break;
    case WAIT_EVENT_WAL_WRITER_MAIN:
      event_name = $("WalWriterMain");
      break;
  }
  return event_name;
}

export function pgstat_get_wait_buffer(w: WaitEventBuffer): Ptr {
  let event_name: Ptr = $("unknown wait event");
  switch (w) {
    case WAIT_EVENT_BUFFER_CLEANUP:
      event_name = $("BufferCleanup");
      break;
    case WAIT_EVENT_BUFFER_EXCLUSIVE:
      event_name = $("BufferExclusive");
      break;
    case WAIT_EVENT_BUFFER_SHARED:
      event_name = $("BufferShared");
      break;
    case WAIT_EVENT_BUFFER_SHARE_EXCLUSIVE:
      event_name = $("BufferShareExclusive");
      break;
  }
  return event_name;
}

export function pgstat_get_wait_client(w: WaitEventClient): Ptr {
  let event_name: Ptr = $("unknown wait event");
  switch (w) {
    case WAIT_EVENT_CLIENT_READ:
      event_name = $("ClientRead");
      break;
    case WAIT_EVENT_CLIENT_WRITE:
      event_name = $("ClientWrite");
      break;
    case WAIT_EVENT_GSS_OPEN_SERVER:
      event_name = $("GssOpenServer");
      break;
    case WAIT_EVENT_LIBPQWALRECEIVER_CONNECT:
      event_name = $("LibpqwalreceiverConnect");
      break;
    case WAIT_EVENT_LIBPQWALRECEIVER_RECEIVE:
      event_name = $("LibpqwalreceiverReceive");
      break;
    case WAIT_EVENT_SSL_OPEN_SERVER:
      event_name = $("SslOpenServer");
      break;
    case WAIT_EVENT_WAIT_FOR_STANDBY_CONFIRMATION:
      event_name = $("WaitForStandbyConfirmation");
      break;
    case WAIT_EVENT_WAL_SENDER_WAIT_FOR_WAL:
      event_name = $("WalSenderWaitForWal");
      break;
    case WAIT_EVENT_WAL_SENDER_WRITE_DATA:
      event_name = $("WalSenderWriteData");
      break;
  }
  return event_name;
}

export function pgstat_get_wait_io(w: WaitEventIO): Ptr {
  let event_name: Ptr = $("unknown wait event");
  switch (w) {
    case WAIT_EVENT_AIO_IO_COMPLETION:
      event_name = $("AioIoCompletion");
      break;
    case WAIT_EVENT_AIO_IO_URING_EXECUTION:
      event_name = $("AioIoUringExecution");
      break;
    case WAIT_EVENT_AIO_IO_URING_SUBMIT:
      event_name = $("AioIoUringSubmit");
      break;
    case WAIT_EVENT_BASEBACKUP_READ:
      event_name = $("BasebackupRead");
      break;
    case WAIT_EVENT_BASEBACKUP_SYNC:
      event_name = $("BasebackupSync");
      break;
    case WAIT_EVENT_BASEBACKUP_WRITE:
      event_name = $("BasebackupWrite");
      break;
    case WAIT_EVENT_BUFFILE_READ:
      event_name = $("BuffileRead");
      break;
    case WAIT_EVENT_BUFFILE_TRUNCATE:
      event_name = $("BuffileTruncate");
      break;
    case WAIT_EVENT_BUFFILE_WRITE:
      event_name = $("BuffileWrite");
      break;
    case WAIT_EVENT_CONTROL_FILE_READ:
      event_name = $("ControlFileRead");
      break;
    case WAIT_EVENT_CONTROL_FILE_SYNC:
      event_name = $("ControlFileSync");
      break;
    case WAIT_EVENT_CONTROL_FILE_SYNC_UPDATE:
      event_name = $("ControlFileSyncUpdate");
      break;
    case WAIT_EVENT_CONTROL_FILE_WRITE:
      event_name = $("ControlFileWrite");
      break;
    case WAIT_EVENT_CONTROL_FILE_WRITE_UPDATE:
      event_name = $("ControlFileWriteUpdate");
      break;
    case WAIT_EVENT_COPY_FILE_COPY:
      event_name = $("CopyFileCopy");
      break;
    case WAIT_EVENT_COPY_FILE_READ:
      event_name = $("CopyFileRead");
      break;
    case WAIT_EVENT_COPY_FILE_WRITE:
      event_name = $("CopyFileWrite");
      break;
    case WAIT_EVENT_COPY_FROM_READ:
      event_name = $("CopyFromRead");
      break;
    case WAIT_EVENT_COPY_TO_WRITE:
      event_name = $("CopyToWrite");
      break;
    case WAIT_EVENT_DATA_FILE_EXTEND:
      event_name = $("DataFileExtend");
      break;
    case WAIT_EVENT_DATA_FILE_FLUSH:
      event_name = $("DataFileFlush");
      break;
    case WAIT_EVENT_DATA_FILE_IMMEDIATE_SYNC:
      event_name = $("DataFileImmediateSync");
      break;
    case WAIT_EVENT_DATA_FILE_PREFETCH:
      event_name = $("DataFilePrefetch");
      break;
    case WAIT_EVENT_DATA_FILE_READ:
      event_name = $("DataFileRead");
      break;
    case WAIT_EVENT_DATA_FILE_SYNC:
      event_name = $("DataFileSync");
      break;
    case WAIT_EVENT_DATA_FILE_TRUNCATE:
      event_name = $("DataFileTruncate");
      break;
    case WAIT_EVENT_DATA_FILE_WRITE:
      event_name = $("DataFileWrite");
      break;
    case WAIT_EVENT_DSM_ALLOCATE:
      event_name = $("DsmAllocate");
      break;
    case WAIT_EVENT_DSM_FILL_ZERO_WRITE:
      event_name = $("DsmFillZeroWrite");
      break;
    case WAIT_EVENT_LOCK_FILE_ADDTODATADIR_READ:
      event_name = $("LockFileAddtodatadirRead");
      break;
    case WAIT_EVENT_LOCK_FILE_ADDTODATADIR_SYNC:
      event_name = $("LockFileAddtodatadirSync");
      break;
    case WAIT_EVENT_LOCK_FILE_ADDTODATADIR_WRITE:
      event_name = $("LockFileAddtodatadirWrite");
      break;
    case WAIT_EVENT_LOCK_FILE_CREATE_READ:
      event_name = $("LockFileCreateRead");
      break;
    case WAIT_EVENT_LOCK_FILE_CREATE_SYNC:
      event_name = $("LockFileCreateSync");
      break;
    case WAIT_EVENT_LOCK_FILE_CREATE_WRITE:
      event_name = $("LockFileCreateWrite");
      break;
    case WAIT_EVENT_LOCK_FILE_RECHECKDATADIR_READ:
      event_name = $("LockFileRecheckdatadirRead");
      break;
    case WAIT_EVENT_LOGICAL_REWRITE_CHECKPOINT_SYNC:
      event_name = $("LogicalRewriteCheckpointSync");
      break;
    case WAIT_EVENT_LOGICAL_REWRITE_MAPPING_SYNC:
      event_name = $("LogicalRewriteMappingSync");
      break;
    case WAIT_EVENT_LOGICAL_REWRITE_MAPPING_WRITE:
      event_name = $("LogicalRewriteMappingWrite");
      break;
    case WAIT_EVENT_LOGICAL_REWRITE_SYNC:
      event_name = $("LogicalRewriteSync");
      break;
    case WAIT_EVENT_LOGICAL_REWRITE_TRUNCATE:
      event_name = $("LogicalRewriteTruncate");
      break;
    case WAIT_EVENT_LOGICAL_REWRITE_WRITE:
      event_name = $("LogicalRewriteWrite");
      break;
    case WAIT_EVENT_RELATION_MAP_READ:
      event_name = $("RelationMapRead");
      break;
    case WAIT_EVENT_RELATION_MAP_REPLACE:
      event_name = $("RelationMapReplace");
      break;
    case WAIT_EVENT_RELATION_MAP_WRITE:
      event_name = $("RelationMapWrite");
      break;
    case WAIT_EVENT_REORDER_BUFFER_READ:
      event_name = $("ReorderBufferRead");
      break;
    case WAIT_EVENT_REORDER_BUFFER_WRITE:
      event_name = $("ReorderBufferWrite");
      break;
    case WAIT_EVENT_REORDER_LOGICAL_MAPPING_READ:
      event_name = $("ReorderLogicalMappingRead");
      break;
    case WAIT_EVENT_REPLICATION_SLOT_READ:
      event_name = $("ReplicationSlotRead");
      break;
    case WAIT_EVENT_REPLICATION_SLOT_RESTORE_SYNC:
      event_name = $("ReplicationSlotRestoreSync");
      break;
    case WAIT_EVENT_REPLICATION_SLOT_SYNC:
      event_name = $("ReplicationSlotSync");
      break;
    case WAIT_EVENT_REPLICATION_SLOT_WRITE:
      event_name = $("ReplicationSlotWrite");
      break;
    case WAIT_EVENT_SLRU_FLUSH_SYNC:
      event_name = $("SlruFlushSync");
      break;
    case WAIT_EVENT_SLRU_READ:
      event_name = $("SlruRead");
      break;
    case WAIT_EVENT_SLRU_SYNC:
      event_name = $("SlruSync");
      break;
    case WAIT_EVENT_SLRU_WRITE:
      event_name = $("SlruWrite");
      break;
    case WAIT_EVENT_SNAPBUILD_READ:
      event_name = $("SnapbuildRead");
      break;
    case WAIT_EVENT_SNAPBUILD_SYNC:
      event_name = $("SnapbuildSync");
      break;
    case WAIT_EVENT_SNAPBUILD_WRITE:
      event_name = $("SnapbuildWrite");
      break;
    case WAIT_EVENT_TIMELINE_HISTORY_FILE_SYNC:
      event_name = $("TimelineHistoryFileSync");
      break;
    case WAIT_EVENT_TIMELINE_HISTORY_FILE_WRITE:
      event_name = $("TimelineHistoryFileWrite");
      break;
    case WAIT_EVENT_TIMELINE_HISTORY_READ:
      event_name = $("TimelineHistoryRead");
      break;
    case WAIT_EVENT_TIMELINE_HISTORY_SYNC:
      event_name = $("TimelineHistorySync");
      break;
    case WAIT_EVENT_TIMELINE_HISTORY_WRITE:
      event_name = $("TimelineHistoryWrite");
      break;
    case WAIT_EVENT_TWOPHASE_FILE_READ:
      event_name = $("TwophaseFileRead");
      break;
    case WAIT_EVENT_TWOPHASE_FILE_SYNC:
      event_name = $("TwophaseFileSync");
      break;
    case WAIT_EVENT_TWOPHASE_FILE_WRITE:
      event_name = $("TwophaseFileWrite");
      break;
    case WAIT_EVENT_VERSION_FILE_SYNC:
      event_name = $("VersionFileSync");
      break;
    case WAIT_EVENT_VERSION_FILE_WRITE:
      event_name = $("VersionFileWrite");
      break;
    case WAIT_EVENT_WALSENDER_TIMELINE_HISTORY_READ:
      event_name = $("WalsenderTimelineHistoryRead");
      break;
    case WAIT_EVENT_WAL_BOOTSTRAP_SYNC:
      event_name = $("WalBootstrapSync");
      break;
    case WAIT_EVENT_WAL_BOOTSTRAP_WRITE:
      event_name = $("WalBootstrapWrite");
      break;
    case WAIT_EVENT_WAL_COPY_READ:
      event_name = $("WalCopyRead");
      break;
    case WAIT_EVENT_WAL_COPY_SYNC:
      event_name = $("WalCopySync");
      break;
    case WAIT_EVENT_WAL_COPY_WRITE:
      event_name = $("WalCopyWrite");
      break;
    case WAIT_EVENT_WAL_INIT_SYNC:
      event_name = $("WalInitSync");
      break;
    case WAIT_EVENT_WAL_INIT_WRITE:
      event_name = $("WalInitWrite");
      break;
    case WAIT_EVENT_WAL_READ:
      event_name = $("WalRead");
      break;
    case WAIT_EVENT_WAL_SUMMARY_READ:
      event_name = $("WalSummaryRead");
      break;
    case WAIT_EVENT_WAL_SUMMARY_WRITE:
      event_name = $("WalSummaryWrite");
      break;
    case WAIT_EVENT_WAL_SYNC:
      event_name = $("WalSync");
      break;
    case WAIT_EVENT_WAL_SYNC_METHOD_ASSIGN:
      event_name = $("WalSyncMethodAssign");
      break;
    case WAIT_EVENT_WAL_WRITE:
      event_name = $("WalWrite");
      break;
  }
  return event_name;
}

export function pgstat_get_wait_ipc(w: WaitEventIPC): Ptr {
  let event_name: Ptr = $("unknown wait event");
  switch (w) {
    case WAIT_EVENT_APPEND_READY:
      event_name = $("AppendReady");
      break;
    case WAIT_EVENT_ARCHIVE_CLEANUP_COMMAND:
      event_name = $("ArchiveCleanupCommand");
      break;
    case WAIT_EVENT_ARCHIVE_COMMAND:
      event_name = $("ArchiveCommand");
      break;
    case WAIT_EVENT_BACKEND_TERMINATION:
      event_name = $("BackendTermination");
      break;
    case WAIT_EVENT_BACKUP_WAIT_WAL_ARCHIVE:
      event_name = $("BackupWaitWalArchive");
      break;
    case WAIT_EVENT_BGWORKER_SHUTDOWN:
      event_name = $("BgworkerShutdown");
      break;
    case WAIT_EVENT_BGWORKER_STARTUP:
      event_name = $("BgworkerStartup");
      break;
    case WAIT_EVENT_BTREE_PAGE:
      event_name = $("BtreePage");
      break;
    case WAIT_EVENT_BUFFER_IO:
      event_name = $("BufferIo");
      break;
    case WAIT_EVENT_CHECKPOINT_DELAY_COMPLETE:
      event_name = $("CheckpointDelayComplete");
      break;
    case WAIT_EVENT_CHECKPOINT_DELAY_START:
      event_name = $("CheckpointDelayStart");
      break;
    case WAIT_EVENT_CHECKPOINT_DONE:
      event_name = $("CheckpointDone");
      break;
    case WAIT_EVENT_CHECKPOINT_START:
      event_name = $("CheckpointStart");
      break;
    case WAIT_EVENT_EXECUTE_GATHER:
      event_name = $("ExecuteGather");
      break;
    case WAIT_EVENT_HASH_BATCH_ALLOCATE:
      event_name = $("HashBatchAllocate");
      break;
    case WAIT_EVENT_HASH_BATCH_ELECT:
      event_name = $("HashBatchElect");
      break;
    case WAIT_EVENT_HASH_BATCH_LOAD:
      event_name = $("HashBatchLoad");
      break;
    case WAIT_EVENT_HASH_BUILD_ALLOCATE:
      event_name = $("HashBuildAllocate");
      break;
    case WAIT_EVENT_HASH_BUILD_ELECT:
      event_name = $("HashBuildElect");
      break;
    case WAIT_EVENT_HASH_BUILD_HASH_INNER:
      event_name = $("HashBuildHashInner");
      break;
    case WAIT_EVENT_HASH_BUILD_HASH_OUTER:
      event_name = $("HashBuildHashOuter");
      break;
    case WAIT_EVENT_HASH_GROW_BATCHES_DECIDE:
      event_name = $("HashGrowBatchesDecide");
      break;
    case WAIT_EVENT_HASH_GROW_BATCHES_ELECT:
      event_name = $("HashGrowBatchesElect");
      break;
    case WAIT_EVENT_HASH_GROW_BATCHES_FINISH:
      event_name = $("HashGrowBatchesFinish");
      break;
    case WAIT_EVENT_HASH_GROW_BATCHES_REALLOCATE:
      event_name = $("HashGrowBatchesReallocate");
      break;
    case WAIT_EVENT_HASH_GROW_BATCHES_REPARTITION:
      event_name = $("HashGrowBatchesRepartition");
      break;
    case WAIT_EVENT_HASH_GROW_BUCKETS_ELECT:
      event_name = $("HashGrowBucketsElect");
      break;
    case WAIT_EVENT_HASH_GROW_BUCKETS_REALLOCATE:
      event_name = $("HashGrowBucketsReallocate");
      break;
    case WAIT_EVENT_HASH_GROW_BUCKETS_REINSERT:
      event_name = $("HashGrowBucketsReinsert");
      break;
    case WAIT_EVENT_LOGICAL_APPLY_SEND_DATA:
      event_name = $("LogicalApplySendData");
      break;
    case WAIT_EVENT_LOGICAL_PARALLEL_APPLY_STATE_CHANGE:
      event_name = $("LogicalParallelApplyStateChange");
      break;
    case WAIT_EVENT_LOGICAL_SYNC_DATA:
      event_name = $("LogicalSyncData");
      break;
    case WAIT_EVENT_LOGICAL_SYNC_STATE_CHANGE:
      event_name = $("LogicalSyncStateChange");
      break;
    case WAIT_EVENT_MESSAGE_QUEUE_INTERNAL:
      event_name = $("MessageQueueInternal");
      break;
    case WAIT_EVENT_MESSAGE_QUEUE_PUT_MESSAGE:
      event_name = $("MessageQueuePutMessage");
      break;
    case WAIT_EVENT_MESSAGE_QUEUE_RECEIVE:
      event_name = $("MessageQueueReceive");
      break;
    case WAIT_EVENT_MESSAGE_QUEUE_SEND:
      event_name = $("MessageQueueSend");
      break;
    case WAIT_EVENT_MULTIXACT_CREATION:
      event_name = $("MultixactCreation");
      break;
    case WAIT_EVENT_PARALLEL_BITMAP_SCAN:
      event_name = $("ParallelBitmapScan");
      break;
    case WAIT_EVENT_PARALLEL_CREATE_INDEX_SCAN:
      event_name = $("ParallelCreateIndexScan");
      break;
    case WAIT_EVENT_PARALLEL_FINISH:
      event_name = $("ParallelFinish");
      break;
    case WAIT_EVENT_PROCARRAY_GROUP_UPDATE:
      event_name = $("ProcarrayGroupUpdate");
      break;
    case WAIT_EVENT_PROC_SIGNAL_BARRIER:
      event_name = $("ProcSignalBarrier");
      break;
    case WAIT_EVENT_PROMOTE:
      event_name = $("Promote");
      break;
    case WAIT_EVENT_RECOVERY_CONFLICT_SNAPSHOT:
      event_name = $("RecoveryConflictSnapshot");
      break;
    case WAIT_EVENT_RECOVERY_CONFLICT_TABLESPACE:
      event_name = $("RecoveryConflictTablespace");
      break;
    case WAIT_EVENT_RECOVERY_END_COMMAND:
      event_name = $("RecoveryEndCommand");
      break;
    case WAIT_EVENT_RECOVERY_PAUSE:
      event_name = $("RecoveryPause");
      break;
    case WAIT_EVENT_REPACK_WORKER_EXPORT:
      event_name = $("RepackWorkerExport");
      break;
    case WAIT_EVENT_REPLICATION_ORIGIN_DROP:
      event_name = $("ReplicationOriginDrop");
      break;
    case WAIT_EVENT_REPLICATION_SLOT_DROP:
      event_name = $("ReplicationSlotDrop");
      break;
    case WAIT_EVENT_RESTORE_COMMAND:
      event_name = $("RestoreCommand");
      break;
    case WAIT_EVENT_SAFE_SNAPSHOT:
      event_name = $("SafeSnapshot");
      break;
    case WAIT_EVENT_SYNC_REP:
      event_name = $("SyncRep");
      break;
    case WAIT_EVENT_WAIT_FOR_WAL_FLUSH:
      event_name = $("WaitForWalFlush");
      break;
    case WAIT_EVENT_WAIT_FOR_WAL_REPLAY:
      event_name = $("WaitForWalReplay");
      break;
    case WAIT_EVENT_WAIT_FOR_WAL_WRITE:
      event_name = $("WaitForWalWrite");
      break;
    case WAIT_EVENT_WAL_RECEIVER_EXIT:
      event_name = $("WalReceiverExit");
      break;
    case WAIT_EVENT_WAL_RECEIVER_UPSTREAM_CATCHUP:
      event_name = $("WalReceiverUpstreamCatchup");
      break;
    case WAIT_EVENT_WAL_RECEIVER_WAIT_START:
      event_name = $("WalReceiverWaitStart");
      break;
    case WAIT_EVENT_WAL_SUMMARY_READY:
      event_name = $("WalSummaryReady");
      break;
    case WAIT_EVENT_XACT_GROUP_UPDATE:
      event_name = $("XactGroupUpdate");
      break;
  }
  return event_name;
}

export function pgstat_get_wait_timeout(w: WaitEventTimeout): Ptr {
  let event_name: Ptr = $("unknown wait event");
  switch (w) {
    case WAIT_EVENT_BASE_BACKUP_THROTTLE:
      event_name = $("BaseBackupThrottle");
      break;
    case WAIT_EVENT_CHECKPOINT_WRITE_DELAY:
      event_name = $("CheckpointWriteDelay");
      break;
    case WAIT_EVENT_COMMIT_DELAY:
      event_name = $("CommitDelay");
      break;
    case WAIT_EVENT_PG_SLEEP:
      event_name = $("PgSleep");
      break;
    case WAIT_EVENT_RECOVERY_APPLY_DELAY:
      event_name = $("RecoveryApplyDelay");
      break;
    case WAIT_EVENT_RECOVERY_RETRIEVE_RETRY_INTERVAL:
      event_name = $("RecoveryRetrieveRetryInterval");
      break;
    case WAIT_EVENT_REGISTER_SYNC_REQUEST:
      event_name = $("RegisterSyncRequest");
      break;
    case WAIT_EVENT_SPIN_DELAY:
      event_name = $("SpinDelay");
      break;
    case WAIT_EVENT_VACUUM_DELAY:
      event_name = $("VacuumDelay");
      break;
    case WAIT_EVENT_VACUUM_TRUNCATE:
      event_name = $("VacuumTruncate");
      break;
    case WAIT_EVENT_WAL_SUMMARIZER_ERROR:
      event_name = $("WalSummarizerError");
      break;
  }
  return event_name;
}

export let local_my_wait_event_info: number = 0;
export function set_local_my_wait_event_info(v: number): number { return (local_my_wait_event_info = v); }

export let my_wait_event_info: Arr<number> = globalRef(() => local_my_wait_event_info, (v) => { local_my_wait_event_info = v; }, "u32");
export function set_my_wait_event_info(v: Arr<number>): Arr<number> { return (my_wait_event_info = v); }

// Hash tables for storing custom wait event ids and their names in
// shared memory.
//
// WaitEventCustomHashByInfo is used to find the name from wait event
// information.  Any backend can search it to find custom wait events.
//
// WaitEventCustomHashByName is used to find the wait event information from a
// name.  It is used to ensure that no duplicated entries are registered.
//
// For simplicity, we use the same ID counter across types of custom events.
// We could end that anytime the need arises.
//
// The size of the hash table is based on the assumption that usually only a
// handful of entries are needed, but since it's small in absolute terms
// anyway, we leave a generous amount of headroom.
export let WaitEventCustomHashByInfo: HTAB = null; // find names from infos
export function set_WaitEventCustomHashByInfo(v: HTAB): HTAB { return (WaitEventCustomHashByInfo = v); }

export let WaitEventCustomHashByName: HTAB = null; // find infos from names
export function set_WaitEventCustomHashByName(v: HTAB): HTAB { return (WaitEventCustomHashByName = v); }

// hash table entries
// hash key
// custom wait event name
// hash key
// dynamic allocation counter for custom wait events
// next ID to assign
// protects the counter
// pointer to the shared memory
export let WaitEventCustomCounter: WaitEventCustomCounterData = null;
export function set_WaitEventCustomCounter(v: WaitEventCustomCounterData): WaitEventCustomCounterData { return (WaitEventCustomCounter = v); }

// first event ID of custom wait events
export const WaitEventCustomShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: WaitEventCustomShmemRequest, init_fn: WaitEventCustomShmemInit });

/** Register shmem space for dynamic shared hash and dynamic allocation counter. */
export function WaitEventCustomShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("WaitEventCustomCounterData"), size: WaitEventCustomCounterData.$size, ptr: viewRef(globalRef(() => WaitEventCustomCounter, (v) => { WaitEventCustomCounter = v; }, "ptr"), WaitEventCustomCounterData) }));
  ShmemRequestHashWithOpts(struct(ShmemHashOpts, { name_: $("WaitEventCustom hash by wait event information"), nelems: 128n, hash_info: { keysize: 4, entrysize: WaitEventCustomEntryByInfo.$size }, hash_flags: 40, ptr_: globalRef(() => WaitEventCustomHashByInfo, (v) => { WaitEventCustomHashByInfo = v; }, "ptr") }));
  ShmemRequestHashWithOpts(struct(ShmemHashOpts, { name_: $("WaitEventCustom hash by name"), nelems: 128n, hash_info: { keysize: 64, entrysize: WaitEventCustomEntryByName.$size }, hash_flags: 24, ptr_: globalRef(() => WaitEventCustomHashByName, (v) => { WaitEventCustomHashByName = v; }, "ptr") }));
  // key is a NULL-terminated string
}

export function WaitEventCustomShmemInit(arg: any): void {
  // initialize the allocation counter and its spinlock.
  WaitEventCustomCounter.nextId = WAIT_EVENT_CUSTOM_INITIAL_ID;
  SpinLockInit(refAt(WaitEventCustomCounter, 4, "i32"));
}

/**
 * Allocate a new event ID and return the wait event info.
 *
 * If the wait event name is already defined, this does not allocate a new
 * entry; it returns the wait event information associated to the name.
 */
export function WaitEventExtensionNew(wait_event_name: Ptr): number {
  return WaitEventCustomNew(PG_WAIT_EXTENSION, wait_event_name);
}

export function WaitEventInjectionPointNew(wait_event_name: Ptr): number {
  return WaitEventCustomNew(PG_WAIT_INJECTIONPOINT, wait_event_name);
}

export function WaitEventCustomNew(classId: number, wait_event_name: Ptr): number {
  let eventId: number = 0;
  const found = [false];
  let entry_by_name: WaitEventCustomEntryByName = null;
  let entry_by_info: WaitEventCustomEntryByInfo = null;
  const wait_event_info = scalarBox("u32", 0);
  // Check the limit of the length of the event name
  if (strlen(wait_event_name) >= NAMEDATALEN) {
    throw elog(21, $c, 171, 'WaitEventCustomNew')("cannot use custom wait event string longer than %u characters", 63);
  }
  // Check if the wait event info associated to the name is already defined,
  // and return it if so.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 48).lock, LW_SHARED);
  entry_by_name = WaitEventCustomEntryByName.of(hash_search(WaitEventCustomHashByName, wait_event_name, HASH_FIND, found));
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 48).lock);
  if (found[0]) {
    let oldClassId: number = 0;
    oldClassId = (entry_by_name.wait_event_info & WAIT_EVENT_CLASS_MASK) >>> 0;
    if (oldClassId !== classId) {
      throw ereport(21, $c, 190, 'WaitEventCustomNew')(errcode(290948), errmsg("wait event \"%s\" already exists in type \"%s\"", wait_event_name, pgstat_get_wait_event_type(entry_by_name.wait_event_info)));
    }
    return entry_by_name.wait_event_info;
  }
  // Allocate and register a new wait event.  Recheck if the event name
  // exists, as it could be possible that a concurrent process has inserted
  // one with the same name since the LWLock acquired again here was
  // previously released.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 48).lock, LW_EXCLUSIVE);
  entry_by_name = WaitEventCustomEntryByName.of(hash_search(WaitEventCustomHashByName, wait_event_name, HASH_FIND, found));
  if (found[0]) {
    let oldClassId: number = 0;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 48).lock);
    oldClassId = (entry_by_name.wait_event_info & WAIT_EVENT_CLASS_MASK) >>> 0;
    if (oldClassId !== classId) {
      throw ereport(21, $c, 215, 'WaitEventCustomNew')(errcode(290948), errmsg("wait event \"%s\" already exists in type \"%s\"", wait_event_name, pgstat_get_wait_event_type(entry_by_name.wait_event_info)));
    }
    return entry_by_name.wait_event_info;
  }
  // Allocate a new event Id
  spinOn(WaitEventCustomCounter.$m, WaitEventCustomCounter.$o + 4);
  if (WaitEventCustomCounter.nextId >= WAIT_EVENT_CUSTOM_HASH_SIZE) {
    spinOff(WaitEventCustomCounter.$m, WaitEventCustomCounter.$o + 4);
    throw ereport(21, $c, 229, 'WaitEventCustomNew')(errcode(261), errmsg("too many custom wait events"));
  }
  eventId = WaitEventCustomCounter.nextId++ & 0xffff;
  spinOff(WaitEventCustomCounter.$m, WaitEventCustomCounter.$o + 4);
  // Register the new wait event
  wait_event_info[0] = (classId | eventId) >>> 0;
  entry_by_info = WaitEventCustomEntryByInfo.of(hash_search(WaitEventCustomHashByInfo, typed(wait_event_info, "u32"), HASH_ENTER, found));
  strlcpy(entry_by_info.wait_event_name, wait_event_name, 64);
  entry_by_name = WaitEventCustomEntryByName.of(hash_search(WaitEventCustomHashByName, wait_event_name, HASH_ENTER, found));
  entry_by_name.wait_event_info = wait_event_info[0];
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 48).lock);
  return wait_event_info[0];
}

/** Return the name of a custom wait event information. */
export function GetWaitEventCustomIdentifier(wait_event_info_in: number): Ptr {
  const wait_event_info = scalarBox("u32", wait_event_info_in);
  const found = [false];
  let entry: WaitEventCustomEntryByInfo = null;
  // Built-in event?
  if (wait_event_info[0] === PG_WAIT_EXTENSION) {
    return $("Extension");
  }
  // It is a user-defined wait event, so lookup hash table.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 48).lock, LW_SHARED);
  entry = WaitEventCustomEntryByInfo.of(hash_search(WaitEventCustomHashByInfo, typed(wait_event_info, "u32"), HASH_FIND, found));
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 48).lock);
  if (entry === null) {
    throw elog(21, $c, 279, 'GetWaitEventCustomIdentifier')("could not find custom name for wait event information %u", wait_event_info[0]);
  }
  return entry.wait_event_name;
}

/**
 * Returns a list of currently defined custom wait event names.  The result is
 * a palloc'd array, with the number of elements saved in *nwaitevents.
 */
export function GetWaitEventCustomNames(classId: number, nwaitevents: Arr<number>): Arr<Ptr> {
  let waiteventnames: Arr<Ptr> = null;
  let hentry: WaitEventCustomEntryByName = null;
  let index: number = 0;
  let els: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 48).lock, LW_SHARED);
  // Now we can safely count the number of entries
  els = Number(BigInt.asIntN(32, hash_get_num_entries(WaitEventCustomHashByName)));
  // Allocate enough space for all entries
  waiteventnames = newArray(els, null);
  const hash_seq = new HASH_SEQ_STATUS();
  // Now scan the hash table to copy the data
  hash_seq_init(hash_seq, WaitEventCustomHashByName);
  index = 0;
  while ((hentry = WaitEventCustomEntryByName.of(hash_seq_search(hash_seq))) !== null) {
    if ((hentry.wait_event_info & WAIT_EVENT_CLASS_MASK) >>> 0 !== classId) {
      continue;
    }
    waiteventnames[index] = pstrdup(hentry.wait_event_name);
    index++;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 48).lock);
  nwaitevents[0] = index;
  return waiteventnames;
}

/**
 * Configure wait event reporting to report wait events to *wait_event_info.
 * *wait_event_info needs to be valid until pgstat_reset_wait_event_storage()
 * is called.
 *
 * Expected to be called during backend startup, to point my_wait_event_info
 * into shared memory.
 */
export function pgstat_set_wait_event_storage(wait_event_info: Arr<number>): void {
  my_wait_event_info = wait_event_info;
}

/**
 * Reset wait event storage location.
 *
 * Expected to be called during backend shutdown, before the location set up
 * pgstat_set_wait_event_storage() becomes invalid.
 */
export function pgstat_reset_wait_event_storage(): void {
  my_wait_event_info = globalRef(() => local_my_wait_event_info, (v) => { local_my_wait_event_info = v; }, "u32");
}

/**
 * pgstat_get_wait_event_type() -
 *
 * Return a string representing the current wait event type, backend is
 * waiting on.
 */
export function pgstat_get_wait_event_type(wait_event_info: number): Ptr {
  let classId: number = 0;
  let event_type: Ptr = null;
  // report process as not waiting.
  if (wait_event_info === 0) {
    return null;
  }
  classId = (wait_event_info & WAIT_EVENT_CLASS_MASK) >>> 0;
  switch (classId) {
    case PG_WAIT_LWLOCK:
      event_type = $("LWLock");
      break;
    case PG_WAIT_LOCK:
      event_type = $("Lock");
      break;
    case PG_WAIT_BUFFER:
      event_type = $("Buffer");
      break;
    case PG_WAIT_ACTIVITY:
      event_type = $("Activity");
      break;
    case PG_WAIT_CLIENT:
      event_type = $("Client");
      break;
    case PG_WAIT_EXTENSION:
      event_type = $("Extension");
      break;
    case PG_WAIT_IPC:
      event_type = $("IPC");
      break;
    case PG_WAIT_TIMEOUT:
      event_type = $("Timeout");
      break;
    case PG_WAIT_IO:
      event_type = $("IO");
      break;
    case PG_WAIT_INJECTIONPOINT:
      event_type = $("InjectionPoint");
      break;
    default:
      event_type = $("???");
      break;
  }
  return event_type;
}

/**
 * pgstat_get_wait_event() -
 *
 * Return a string representing the current wait event, backend is
 * waiting on.
 */
export function pgstat_get_wait_event(wait_event_info: number): Ptr {
  let classId: number = 0;
  let eventId: number = 0;
  let event_name: Ptr = null;
  // report process as not waiting.
  if (wait_event_info === 0) {
    return null;
  }
  classId = (wait_event_info & WAIT_EVENT_CLASS_MASK) >>> 0;
  eventId = (wait_event_info & WAIT_EVENT_ID_MASK) & 0xffff;
  switch (classId) {
    case PG_WAIT_LWLOCK:
      event_name = GetLWLockIdentifier(classId, eventId);
      break;
    case PG_WAIT_LOCK:
      event_name = GetLockNameFromTagType(eventId);
      break;
    case PG_WAIT_EXTENSION:
    case PG_WAIT_INJECTIONPOINT:
      event_name = GetWaitEventCustomIdentifier(wait_event_info);
      break;
    case PG_WAIT_BUFFER:
      {
        const w: WaitEventBuffer = wait_event_info;
        event_name = pgstat_get_wait_buffer(w);
        break;
      }
    case PG_WAIT_ACTIVITY:
      {
        const w: WaitEventActivity = wait_event_info;
        event_name = pgstat_get_wait_activity(w);
        break;
      }
    case PG_WAIT_CLIENT:
      {
        const w: WaitEventClient = wait_event_info;
        event_name = pgstat_get_wait_client(w);
        break;
      }
    case PG_WAIT_IPC:
      {
        const w: WaitEventIPC = wait_event_info;
        event_name = pgstat_get_wait_ipc(w);
        break;
      }
    case PG_WAIT_TIMEOUT:
      {
        const w: WaitEventTimeout = wait_event_info;
        event_name = pgstat_get_wait_timeout(w);
        break;
      }
    case PG_WAIT_IO:
      {
        const w: WaitEventIO = wait_event_info;
        event_name = pgstat_get_wait_io(w);
        break;
      }
    default:
      event_name = $("unknown wait event");
      break;
  }
  return event_name;
}
