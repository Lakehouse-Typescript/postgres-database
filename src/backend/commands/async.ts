// async.c
//   Asynchronous notification: NOTIFY, LISTEN, UNLISTEN
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/commands/async.c
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { SimpleLruReadPage, SimpleLruReadPage_ReadOnly, SimpleLruRequestWithOpts, SimpleLruTruncate, SimpleLruZeroPage, SlruScanDirCbDeleteAll, SlruScanDirectory, check_slru_buffers } from '../access/transam/slru.ts';
import { TransactionIdDidCommit } from '../access/transam/transam.ts';
import { CommitTransactionCommand, GetCurrentTransactionId, GetCurrentTransactionNestLevel, IsTransactionOrTransactionBlock, StartTransactionCommand } from '../access/transam/xact.ts';
import { dshash_attach, dshash_create, dshash_delete_current, dshash_delete_entry, dshash_find, dshash_find_or_insert_extended, dshash_get_hash_table_handle, dshash_memcmp, dshash_memcpy, dshash_release_lock, dshash_seq_init, dshash_seq_next, dshash_seq_term } from '../lib/dshash.ts';
import { PqCommMethods } from '../libpq/pqcomm.ts';
import { pq_beginmessage, pq_endmessage, pq_sendstring } from '../libpq/pqformat.ts';
import { lappend, list_concat, list_make1_impl } from '../nodes/list.ts';
import { before_shmem_exit } from '../storage/ipc/ipc.ts';
import { SendProcSignal } from '../storage/ipc/procsignal.ts';
import { ShmemRequestStructWithOpts } from '../storage/ipc/shmem.ts';
import { LockSharedObject } from '../storage/lmgr/lmgr.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../storage/lmgr/lwlock.ts';
import { whereToSendOutput } from '../tcop/postgres.ts';
import { PreventCommandDuringRecovery } from '../tcop/utility.ts';
import { GetCurrentTimestamp, TimestampDifferenceExceeds } from '../utils/adt/timestamp.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../utils/fmgr/funcapi.ts';
import { ExitOnAnyError, MaxBackends, MyDatabaseId, MyProcNumber, MyProcPid, notify_buffers, set_ExitOnAnyError } from '../utils/init/globals.ts';
import { dsa_allocate_extended, dsa_attach, dsa_create_ext, dsa_free, dsa_get_address, dsa_get_handle, dsa_pin, dsa_pin_mapping } from '../utils/mmgr/dsa.ts';
import { CurTransactionContext, TopMemoryContext, TopTransactionContext, add_size, mul_size } from '../utils/mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../utils/sort/tuplestore.ts';
import { GetLatestSnapshot, RegisterSnapshot, UnregisterSnapshot, XidInMVCCSnapshot } from '../utils/time/snapmgr.ts';
import { SlruDesc, SlruOpts } from '../../include/access/slru.ts';
import { SimpleLruGetBankLock } from '../../include/access/slru.inline.ts';
import { FrozenTransactionId, InvalidTransactionId } from '../../include/access/transam.ts';
import { TransactionIdPrecedes } from '../../include/access/transam.inline.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { hash_any, hash_uint32 } from '../../include/common/hashfn.inline.ts';
import { MAT_SRF_USE_EXPECTED_DESC } from '../../include/funcapi.ts';
import { DSHASH_HANDLE_INVALID, dshash_parameters, dshash_seq_status } from '../../include/lib/dshash.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { pq_sendint32 } from '../../include/libpq/pqformat.inline.ts';
import { PqMsg_NotificationResponse } from '../../include/libpq/protocol.ts';
import { InvalidPid } from '../../include/miscadmin.ts';
import { T_List } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_ptr_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN, SLRU_PAGES_PER_SEGMENT } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock } from '../../include/storage/lockdefs.ts';
import { LWLockPadded, LWTRANCHE_NOTIFY_BUFFER, LWTRANCHE_NOTIFY_CHANNEL_HASH, LWTRANCHE_NOTIFY_SLRU, LW_EXCLUSIVE, LW_SHARED } from '../../include/storage/lwlock.ts';
import { PROCSIG_NOTIFY_INTERRUPT } from '../../include/storage/procsignal.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../include/storage/shmem.ts';
import { SYNC_HANDLER_NONE } from '../../include/storage/sync.ts';
import { DestRemote } from '../../include/tcop/dest.ts';
import { DSA_HANDLE_INVALID, InvalidDsaPointer } from '../../include/utils/dsa.ts';
import { HASHCTL, HASH_COMPARE, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_FUNCTION, HASH_REMOVE, HASH_SEQ_STATUS, HASH_STRINGS } from '../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { set_ps_display } from '../../include/utils/ps_status.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, alignDown, allocOf, allocator, asView, bare, elemAt, globalRef, intPtr, memOf, memcmp, memcpy, memmove, memset, newArray, newBytes, numbers, offOf, ptrTo, reserve, reserved, samePtr, setArr, setPlain, signed64, sizeof, struct, viewRef, zeroArr } from '../../runtime/c.ts';
import { DatumGetPointer, DatumGetUInt32, Float8GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { hash_create, hash_destroy, hash_get_num_entries, hash_search, hash_seq_init, hash_seq_search } from '../../runtime/hash.ts';
import { strcmp, strcpy, strlcpy, strlen, strnlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { dshash_table } from '../lib/dshash.ts';
import type { dsa_area } from '../utils/mmgr/dsa.ts';
import type { TransactionId } from '../../include/c.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { dshash_hash, dshash_table_handle } from '../../include/lib/dshash.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LWLock } from '../../include/storage/lwlock.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';
import type { dsa_handle, dsa_pointer } from '../../include/utils/dsa.ts';
import type { GucSource } from '../../include/utils/guc.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';
import type { HTAB } from '../../runtime/hash.ts';

export const NOTIFY_PAYLOAD_MAX_LENGTH = 8000;
export const INITIAL_LISTENERS_ARRAY_SIZE = 4;
export const QUEUE_PAGESIZE = 8192;
export const AsyncQueueEntryEmptySize = 18;
export const QUEUE_CLEANUP_DELAY = 4;
export const QUEUE_FULL_WARN_INTERVAL = 5000;
export const MIN_HASHABLE_NOTIFIES = 16;

/**
 * State for pending LISTEN/UNLISTEN actions consists of an ordered list of
 * all actions requested in the current transaction.  As explained above,
 * we don't actually change listen state until we reach transaction commit.
 *
 * The list is kept in CurTransactionContext.  In subtransactions, each
 * subtransaction has its own list in its own CurTransactionContext, but
 * successful subtransactions attach their lists to their parent's list.
 * Failed subtransactions simply discard their lists.
 */

export const LISTEN_LISTEN: number = 0;
export const LISTEN_UNLISTEN: number = 1;
export const LISTEN_UNLISTEN_ALL: number = 2;

/**
 * Hash table recording the final listen/unlisten intent per channel for
 * the current transaction.  Key is channel name, value is PENDING_LISTEN or
 * PENDING_UNLISTEN.  This keeps critical commit/abort processing to one step
 * per channel instead of replaying every action.  This is built from the
 * pendingActions list by PreCommit_Notify, then used by AtCommit_Notify or
 * AtAbort_Notify.
 */

export const PENDING_LISTEN: number = 0;
export const PENDING_UNLISTEN: number = 1;

export type ListenActionKind = number;

export type PendingListenAction = number;

/**
 * Struct representing an entry in the global notify queue
 *
 * This struct declaration has the maximal length, but in a real queue entry
 * the data area is only big enough for the actual channel and payload strings
 * (each null-terminated).  AsyncQueueEntryEmptySize is the minimum possible
 * entry size, if both channel and payload strings are empty (but note it
 * doesn't include alignment padding).
 *
 * The "length" field should always be rounded up to the next QUEUEALIGN
 * multiple so that all fields are properly aligned.
 */
export class AsyncQueueEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** total allocated length of entry */
  get length(): number { return this.$m.getI32(this.$o); }
  set length(v: number) { this.$m.setI32(this.$o, v); }
  /** sender's database OID */
  get dboid(): Oid { return this.$m.getU32(this.$o + 4); }
  set dboid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** sender's XID */
  get xid(): TransactionId { return this.$m.getU32(this.$o + 8); }
  set xid(v: TransactionId) { this.$m.setU32(this.$o + 8, v); }
  /** sender's PID */
  get srcPid(): number { return this.$m.getI32(this.$o + 12); }
  set srcPid(v: number) { this.$m.setI32(this.$o + 12, v); }
  data$at(i: number): number { return this.$m.getI8(this.$o + 16 + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + 16 + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o + 16); }
  set data(v: Ptr) { setArr(this.data, v, 8064); }
  static of(p: any): AsyncQueueEntry { return p === null || p.constructor === AsyncQueueEntry ? p : p.$m !== undefined ? new AsyncQueueEntry(p.$m, p.$o) : asView(AsyncQueueEntry, p); }
  static at(p: Ptr, i: number): AsyncQueueEntry { return new AsyncQueueEntry(p.$m, p.$o + i * 8080); }
  static from(p: Ptr, n: number): AsyncQueueEntry { return new AsyncQueueEntry(p.$m, p.$o + n); }
  static alloc(n: number = 8080): AsyncQueueEntry { const o = reserve(n); return new AsyncQueueEntry(reserved, o); }
  static palloc(n: number = 8080): AsyncQueueEntry { const o = allocator.take(allocator.current(), n); return new AsyncQueueEntry(reserved, o); }
  static $size = 8080;
}

/** Struct describing a queue position, and assorted macros for working with it */
export class QueuePosition extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** SLRU page number */
  get page(): bigint { return this.$m.getI64(this.$o); }
  set page(v: bigint) { this.$m.setI64(this.$o, v); }
  /** byte offset within page */
  get offset(): number { return this.$m.getI32(this.$o + 8); }
  set offset(v: number) { this.$m.setI32(this.$o + 8, v); }
  static of(p: any): QueuePosition { return p === null || p.constructor === QueuePosition ? p : p.$m !== undefined ? new QueuePosition(p.$m, p.$o) : asView(QueuePosition, p); }
  static at(p: Ptr, i: number): QueuePosition { return new QueuePosition(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): QueuePosition { return new QueuePosition(p.$m, p.$o + n); }
  static alloc(n: number = 16): QueuePosition { const o = reserve(n); return new QueuePosition(reserved, o); }
  static palloc(n: number = 16): QueuePosition { const o = allocator.take(allocator.current(), n); return new QueuePosition(reserved, o); }
  static $size = 16;
}

/** Struct describing a listening backend's status */
export class QueueBackendStatus extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** either a PID or InvalidPid */
  get pid(): number { return this.$m.getI32(this.$o); }
  set pid(v: number) { this.$m.setI32(this.$o, v); }
  /** backend's database OID, or InvalidOid */
  get dboid(): Oid { return this.$m.getU32(this.$o + 4); }
  set dboid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** id of next listener, or INVALID_PROC_NUMBER */
  get nextListener(): ProcNumber { return this.$m.getI32(this.$o + 8); }
  set nextListener(v: ProcNumber) { this.$m.setI32(this.$o + 8, v); }
  /** backend has read queue up to here */
  get pos(): QueuePosition { return new QueuePosition(this.$m, this.$o + 16); }
  set pos(v: QueuePosition) { this.pos.$set(v); }
  /** signal sent to backend, not yet processed */
  get wakeupPending(): boolean { return this.$m.getBool(this.$o + 32); }
  set wakeupPending(v: boolean) { this.$m.setBool(this.$o + 32, v); }
  /** backend is advancing its position */
  get isAdvancing(): boolean { return this.$m.getBool(this.$o + 33); }
  set isAdvancing(v: boolean) { this.$m.setBool(this.$o + 33, v); }
  static of(p: any): QueueBackendStatus { return p === null || p.constructor === QueueBackendStatus ? p : p.$m !== undefined ? new QueueBackendStatus(p.$m, p.$o) : asView(QueueBackendStatus, p); }
  static at(p: Ptr, i: number): QueueBackendStatus { return new QueueBackendStatus(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): QueueBackendStatus { return new QueueBackendStatus(p.$m, p.$o + n); }
  static alloc(n: number = 40): QueueBackendStatus { const o = reserve(n); return new QueueBackendStatus(reserved, o); }
  static palloc(n: number = 40): QueueBackendStatus { const o = allocator.take(allocator.current(), n); return new QueueBackendStatus(reserved, o); }
  static $size = 40;
}

/**
 * Shared memory state for LISTEN/NOTIFY (excluding its SLRU stuff)
 *
 * The AsyncQueueControl structure is protected by the NotifyQueueLock and
 * NotifyQueueTailLock.
 *
 * When holding NotifyQueueLock in SHARED mode, backends may only inspect
 * their own entries as well as the head and tail pointers. Consequently we
 * can allow a backend to update its own record while holding only SHARED lock
 * (since no other backend will inspect it).
 *
 * When holding NotifyQueueLock in EXCLUSIVE mode, backends can inspect the
 * entries of other backends and also change the head pointer. They can
 * also advance other backends' queue positions, unless the other backend
 * has isAdvancing set (i.e., is in process of doing that itself).
 *
 * When holding both NotifyQueueLock and NotifyQueueTailLock in EXCLUSIVE
 * mode, backends can change the tail pointers.
 *
 * SLRU buffer pool is divided in banks and bank wise SLRU lock is used as
 * the control lock for the pg_notify SLRU buffers.
 * In order to avoid deadlocks, whenever we need multiple locks, we first get
 * NotifyQueueTailLock, then NotifyQueueLock, then SLRU bank lock, and lastly
 * globalChannelTable partition locks.
 *
 * Each backend uses the backend[] array entry with index equal to its
 * ProcNumber.  We rely on this to make SendProcSignal fast.
 *
 * The backend[] array entries for actively-listening backends are threaded
 * together using firstListener and the nextListener links, so that we can
 * scan them without having to iterate over inactive entries.  We keep this
 * list in order by ProcNumber so that the scan is cache-friendly when there
 * are many active entries.
 */
export class AsyncQueueControl extends bare(QueuePosition) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get tail(): QueuePosition { return new QueuePosition(this.$m, this.$o + 16); }
  set tail(v: QueuePosition) { this.tail.$set(v); }
  get stopPage(): bigint { return this.$m.getI64(this.$o + 32); }
  set stopPage(v: bigint) { this.$m.setI64(this.$o + 32, v); }
  get firstListener(): ProcNumber { return this.$m.getI32(this.$o + 40); }
  set firstListener(v: ProcNumber) { this.$m.setI32(this.$o + 40, v); }
  /** time of last queue-full msg */
  get lastQueueFillWarn(): TimestampTz { return this.$m.getI64(this.$o + 48); }
  set lastQueueFillWarn(v: TimestampTz) { this.$m.setI64(this.$o + 48, v); }
  /** global channel table's DSA handle */
  get globalChannelTableDSA(): dsa_handle { return this.$m.getU32(this.$o + 56); }
  set globalChannelTableDSA(v: dsa_handle) { this.$m.setU32(this.$o + 56, v); }
  /** and its dshash handle */
  get globalChannelTableDSH(): dshash_table_handle { return this.$m.getU32(this.$o + 60); }
  set globalChannelTableDSH(v: dshash_table_handle) { this.$m.setU32(this.$o + 60, v); }
  get backend(): QueueBackendStatus { return new QueueBackendStatus(this.$m, this.$o + 64); }
  set backend(v: QueueBackendStatus) { setArr(this.backend, v, -1); }
  static of(p: any): AsyncQueueControl { return p === null || p.constructor === AsyncQueueControl ? p : p.$m !== undefined ? new AsyncQueueControl(p.$m, p.$o) : asView(AsyncQueueControl, p); }
  static at(p: Ptr, i: number): AsyncQueueControl { return new AsyncQueueControl(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): AsyncQueueControl { return new AsyncQueueControl(p.$m, p.$o + n); }
  static alloc(n: number = 64): AsyncQueueControl { const o = reserve(n); return new AsyncQueueControl(reserved, o); }
  static palloc(n: number = 64): AsyncQueueControl { const o = allocator.take(allocator.current(), n); return new AsyncQueueControl(reserved, o); }
  static $size = 64;
}

export class GlobalChannelKey extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get dboid(): Oid { return this.$m.getU32(this.$o); }
  set dboid(v: Oid) { this.$m.setU32(this.$o, v); }
  channel$at(i: number): number { return this.$m.getI8(this.$o + 4 + i); }
  channel$put(i: number, v: number): number { this.$m.setI8(this.$o + 4 + i, v); return v; }
  get channel(): Ptr { return new Ptr(this.$m, this.$o + 4); }
  set channel(v: Ptr) { setArr(this.channel, v, 64); }
  static of(p: any): GlobalChannelKey { return p === null || p.constructor === GlobalChannelKey ? p : p.$m !== undefined ? new GlobalChannelKey(p.$m, p.$o) : asView(GlobalChannelKey, p); }
  static at(p: Ptr, i: number): GlobalChannelKey { return new GlobalChannelKey(p.$m, p.$o + i * 68); }
  static from(p: Ptr, n: number): GlobalChannelKey { return new GlobalChannelKey(p.$m, p.$o + n); }
  static alloc(n: number = 68): GlobalChannelKey { const o = reserve(n); return new GlobalChannelKey(reserved, o); }
  static palloc(n: number = 68): GlobalChannelKey { const o = allocator.take(allocator.current(), n); return new GlobalChannelKey(reserved, o); }
  static $size = 68;
}

export class ListenerEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** listener's ProcNumber */
  get procNo(): ProcNumber { return this.$m.getI32(this.$o); }
  set procNo(v: ProcNumber) { this.$m.setI32(this.$o, v); }
  /** remove entry if current xact aborts */
  get removeOnAbort(): boolean { return this.$m.getBool(this.$o + 4); }
  set removeOnAbort(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  static of(p: any): ListenerEntry { return p === null || p.constructor === ListenerEntry ? p : p.$m !== undefined ? new ListenerEntry(p.$m, p.$o) : asView(ListenerEntry, p); }
  static at(p: Ptr, i: number): ListenerEntry { return new ListenerEntry(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): ListenerEntry { return new ListenerEntry(p.$m, p.$o + n); }
  static alloc(n: number = 8): ListenerEntry { const o = reserve(n); return new ListenerEntry(reserved, o); }
  static palloc(n: number = 8): ListenerEntry { const o = allocator.take(allocator.current(), n); return new ListenerEntry(reserved, o); }
  static $size = 8;
}

export class GlobalChannelEntry extends bare(GlobalChannelKey) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** DSA pointer to ListenerEntry array */
  get listenersArray(): dsa_pointer { return this.$m.getU32(this.$o + 68); }
  set listenersArray(v: dsa_pointer) { this.$m.setU32(this.$o + 68, v); }
  /** Number of listeners currently stored */
  get numListeners(): number { return this.$m.getI32(this.$o + 72); }
  set numListeners(v: number) { this.$m.setI32(this.$o + 72, v); }
  /** Allocated size of array */
  get allocatedListeners(): number { return this.$m.getI32(this.$o + 76); }
  set allocatedListeners(v: number) { this.$m.setI32(this.$o + 76, v); }
  static of(p: any): GlobalChannelEntry { return p === null || p.constructor === GlobalChannelEntry ? p : p.$m !== undefined ? new GlobalChannelEntry(p.$m, p.$o) : asView(GlobalChannelEntry, p); }
  static at(p: Ptr, i: number): GlobalChannelEntry { return new GlobalChannelEntry(p.$m, p.$o + i * 80); }
  static from(p: Ptr, n: number): GlobalChannelEntry { return new GlobalChannelEntry(p.$m, p.$o + n); }
  static alloc(n: number = 80): GlobalChannelEntry { const o = reserve(n); return new GlobalChannelEntry(reserved, o); }
  static palloc(n: number = 80): GlobalChannelEntry { const o = allocator.take(allocator.current(), n); return new GlobalChannelEntry(reserved, o); }
  static $size = 80;
}

export class ListenAction extends Struct {
  action: number = 0;
  /** nul-terminated string */
  channel: Ptr = null;
  $copy(s: any): void { this.action = s.action; }
  $clear(): void { this.action = 0; }
  static at(p: ListenAction, i: number): ListenAction { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["action", 0, "e32", 0], ["channel", 4, "mem[]", -1]];
}

export class ActionList extends Struct {
  /** current transaction nesting depth */
  nestingLevel: number = 0;
  /** list of ListenAction structs */
  actions: List = null;
  /** details for upper transaction levels */
  upper: ActionList = null;
  $copy(s: any): void { this.nestingLevel = s.nestingLevel; this.actions = s.actions; this.upper = s.upper; }
  $clear(): void { this.nestingLevel = 0; this.actions = null; this.upper = null; }
  static at(p: ActionList, i: number): ActionList { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["nestingLevel", 0, "i32", 0], ["actions", 8, "ptr", 0], ["upper", 16, "ptr", 0]];
}

export class PendingListenEntry extends Struct {
  /** hash key */
  channel: Ptr = newBytes(64);
  /** which action should we perform? */
  action: number = 0;
  $copy(s: any): void { setArr(this.channel, s.channel, 64); this.action = s.action; }
  $clear(): void { zeroArr(this.channel, "mem", 64, null); this.action = 0; }
  static at(p: PendingListenEntry, i: number): PendingListenEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 68;
  static $layout: Layout = [["channel", 0, "mem[]", 64], ["action", 64, "e32", 0]];
}

/**
 * State for outbound notifies consists of a list of all channels+payloads
 * NOTIFYed in the current transaction.  We do not actually perform a NOTIFY
 * until and unless the transaction commits.  pendingNotifies is NULL if no
 * NOTIFYs have been done in the current (sub) transaction.
 *
 * We discard duplicate notify events issued in the same transaction.
 * Hence, in addition to the list proper (which we need to track the order
 * of the events, since we guarantee to deliver them in order), we build a
 * hash table which we can probe to detect duplicates.  Since building the
 * hash table is somewhat expensive, we do so only once we have at least
 * MIN_HASHABLE_NOTIFIES events queued in the current (sub) transaction;
 * before that we just scan the events linearly.
 *
 * The list is kept in CurTransactionContext.  In subtransactions, each
 * subtransaction has its own list in its own CurTransactionContext, but
 * successful subtransactions add their entries to their parent's list.
 * Failed subtransactions simply discard their lists.  Since these lists
 * are independent, there may be notify events in a subtransaction's list
 * that duplicate events in some ancestor (sub) transaction; we get rid of
 * the dups when merging the subtransaction's list into its parent's.
 *
 * Note: the action and notify lists do not interact within a transaction.
 * In particular, if a transaction does NOTIFY and then LISTEN on the same
 * condition name, it will get a self-notify at commit.  This is a bit odd
 * but is consistent with our historical behavior.
 */
export class Notification extends Struct {
  /** length of channel-name string */
  channel_len: number = 0;
  /** length of payload string */
  payload_len: number = 0;
  data: Ptr = null;
  $copy(s: any): void { this.channel_len = s.channel_len; this.payload_len = s.payload_len; }
  $clear(): void { this.channel_len = 0; this.payload_len = 0; }
  static at(p: Notification, i: number): Notification { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["channel_len", 0, "u16", 0], ["payload_len", 2, "u16", 0], ["data", 4, "mem[]", -1]];
}

export class NotificationList extends Struct {
  /** current transaction nesting depth */
  nestingLevel: number = 0;
  /** list of Notification structs */
  events: List = null;
  /** hash of NotificationHash structs, or NULL */
  hashtab: HTAB = null;
  /** unique channel names being notified */
  uniqueChannelNames: List = null;
  /** hash of unique channel names, or NULL */
  uniqueChannelHash: HTAB = null;
  /** details for upper transaction levels */
  upper: NotificationList = null;
  $copy(s: any): void { this.nestingLevel = s.nestingLevel; this.events = s.events; this.hashtab = s.hashtab; this.uniqueChannelNames = s.uniqueChannelNames; this.uniqueChannelHash = s.uniqueChannelHash; this.upper = s.upper; }
  $clear(): void { this.nestingLevel = 0; this.events = null; this.hashtab = null; this.uniqueChannelNames = null; this.uniqueChannelHash = null; this.upper = null; }
  static at(p: NotificationList, i: number): NotificationList { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["nestingLevel", 0, "i32", 0], ["events", 8, "ptr", 0], ["hashtab", 16, "ptr", 0], ["uniqueChannelNames", 24, "ptr", 0], ["uniqueChannelHash", 32, "ptr", 0], ["upper", 40, "ptr", 0]];
}

export class NotificationHash extends Struct {
  /** => the actual Notification struct */
  event: Notification = null;
  $copy(s: any): void { this.event = s.event; }
  $clear(): void { this.event = null; }
  static at(p: NotificationHash, i: number): NotificationHash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["event", 0, "ptr", 0]];
}

/**
 * Hash entry in NotificationList.uniqueChannelHash or localChannelTable
 * (both just carry the channel name, with no payload).
 */
export class ChannelName extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** hash key */
  channel$at(i: number): number { return this.$m.getI8(this.$o + i); }
  channel$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get channel(): Ptr { return new Ptr(this.$m, this.$o); }
  set channel(v: Ptr) { setArr(this.channel, v, 64); }
  static of(p: any): ChannelName { return p === null || p.constructor === ChannelName ? p : p.$m !== undefined ? new ChannelName(p.$m, p.$o) : asView(ChannelName, p); }
  static at(p: Ptr, i: number): ChannelName { return new ChannelName(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): ChannelName { return new ChannelName(p.$m, p.$o + n); }
  static alloc(n: number = 64): ChannelName { const o = reserve(n); return new ChannelName(reserved, o); }
  static palloc(n: number = 64): ChannelName { const o = allocator.take(allocator.current(), n); return new ChannelName(reserved, o); }
  static $size = 64;
}

/** For error reports. */
const $c = 'async.c';

// Async Notification Model as of v19:
//
// 1. Multiple backends on same machine.  Multiple backends may be listening
//   on each of several channels.
//
// 2. There is one central queue in disk-based storage (directory pg_notify/),
//   with actively-used pages mapped into shared memory by the slru.c module.
//   All notification messages are placed in the queue and later read out
//   by listening backends.  The single queue allows us to guarantee that
//   notifications are received in commit order.
//
//   Although there is only one queue, notifications are treated as being
//   database-local; this is done by including the sender's database OID
//   in each notification message.  Listening backends ignore messages
//   that don't match their database OID.  This is important because it
//   ensures senders and receivers have the same database encoding and won't
//   misinterpret non-ASCII text in the channel name or payload string.
//
//   Since notifications are not expected to survive database crashes,
//   we can simply clean out the pg_notify data at any reboot, and there
//   is no need for WAL support or fsync'ing.
//
// 3. Every backend that is listening on at least one channel registers by
//   entering its PID into the array in AsyncQueueControl. It then scans all
//   incoming notifications in the central queue and first compares the
//   database OID of the notification with its own database OID and then
//   compares the notified channel with the list of channels that it listens
//   to. In case there is a match it delivers the notification event to its
//   frontend.  Non-matching events are simply skipped.
//
// 4. The NOTIFY statement (routine Async_Notify) stores the notification in
//   a backend-local list which will not be processed until transaction end.
//
//   Duplicate notifications from the same transaction are sent out as one
//   notification only. This is done to save work when for example a trigger
//   on a 2 million row table fires a notification for each row that has been
//   changed. If the application needs to receive every single notification
//   that has been sent, it can easily add some unique string into the extra
//   payload parameter.
//
//   When the transaction is ready to commit, PreCommit_Notify() adds the
//   pending notifications to the head of the queue. The head pointer of the
//   queue always points to the next free position and a position is just a
//   page number and the offset in that page. This is done before marking the
//   transaction as committed in clog. If we run into problems writing the
//   notifications, we can still call elog(ERROR, ...) and the transaction
//   will roll back safely.
//
//   Once we have put all of the notifications into the queue, we return to
//   CommitTransaction() which will then do the actual transaction commit.
//
//   After commit we are called another time (AtCommit_Notify()). Here we
//   make any required updates to the effective listen state (see below).
//   Then we signal any backends that may be interested in our messages
//   (including our own backend, if listening).  This is done by
//   SignalBackends(), which sends a PROCSIG_NOTIFY_INTERRUPT signal to
//   each relevant backend, as described below.
//
//   Finally, after we are out of the transaction altogether and about to go
//   idle, we scan the queue for messages that need to be sent to our
//   frontend (which might be notifies from other backends, or self-notifies
//   from our own).  This step is not part of the CommitTransaction sequence
//   for two important reasons.  First, we could get errors while sending
//   data to our frontend, and it's really bad for errors to happen in
//   post-commit cleanup.  Second, in cases where a procedure issues commits
//   within a single frontend command, we don't want to send notifies to our
//   frontend until the command is done; but notifies to other backends
//   should go out immediately after each commit.
//
// 5. Upon receipt of a PROCSIG_NOTIFY_INTERRUPT signal, the signal handler
//   sets the process's latch, which triggers the event to be processed
//   immediately if this backend is idle (i.e., it is waiting for a frontend
//   command and is not within a transaction block. C.f.
//   ProcessClientReadInterrupt()).  Otherwise the handler may only set a
//   flag, which will cause the processing to occur just before we next go
//   idle.
//
//   Inbound-notify processing consists of reading all of the notifications
//   that have arrived since scanning last time. We read every notification
//   until we reach either a notification from an uncommitted transaction or
//   the head pointer's position.
//
// 6. To limit disk space consumption, the tail pointer needs to be advanced
//   so that old pages can be truncated. This is relatively expensive
//   (notably, it requires an exclusive lock), so we don't want to do it
//   often. We make sending backends do this work if they advanced the queue
//   head into a new page, but only once every QUEUE_CLEANUP_DELAY pages.
//
// 7. So far we have not discussed how backends change their listening state,
//   nor how notification senders know which backends to awaken.  To handle
//   the latter, we maintain a global channel table (implemented as a dynamic
//   shared hash table, or dshash) that maps channel names to the set of
//   backends listening on each channel.  This table is created lazily on the
//   first LISTEN command and grows dynamically as needed.  There is also a
//   local channel table (a plain dynahash table) in each listening backend,
//   tracking which channels that backend is listening to.  The local table
//   serves to reduce the number of accesses needed to the shared table.
//
//   If the current transaction has executed any LISTEN/UNLISTEN actions,
//   PreCommit_Notify() prepares to commit those.  For LISTEN, it
//   pre-allocates entries in both the per-backend localChannelTable and the
//   shared globalChannelTable, marking new shared entries removeOnAbort.
//   It also records the final per-channel intent in pendingListenActions,
//   so post-commit/abort processing can apply that in a single step.
//   Since all these allocations happen before committing to clog, we can
//   safely abort the transaction on failure.
//
//   After commit, AtCommit_Notify() runs through pendingListenActions and
//   applies the final per-channel listen/unlisten state.  This happens
//   before sending signals.
//
//   SignalBackends() consults the shared global channel table to identify
//   listeners for the channels that the current transaction sent
//   notification(s) to.  Each selected backend is marked as having a wakeup
//   pending to avoid duplicate signals, and a PROCSIG_NOTIFY_INTERRUPT
//   signal is sent to it.
//
// 8. While writing notifications, PreCommit_Notify() records the queue head
//   position both before and after the write.  Because all writers serialize
//   on a cluster-wide heavyweight lock, no other backend can insert entries
//   between these two points.  SignalBackends() uses this fact to directly
//   advance the queue pointer for any backend that is still positioned at
//   the old head, or within the range written, but is not interested in any
//   of our notifications.  This avoids unnecessary wakeups for idle
//   listeners that have nothing to read.  Backends that are not interested
//   in our notifications, but cannot be directly advanced, are signaled only
//   if they are far behind the current queue head; that is to ensure that
//   we can advance the queue tail without undue delay.
//
// An application that listens on the same channel it notifies will get
// NOTIFY messages for its own NOTIFYs.  These can be ignored, if not useful,
// by comparing be_pid in the NOTIFY message to the application's own backend's
// PID.  (As of FE/BE protocol 2.0, the backend's PID is provided to the
// frontend during startup.)  The above design guarantees that notifies from
// other backends will never be missed by ignoring self-notifies.
//
// The amount of shared memory used for notify management (notify_buffers)
// can be varied without affecting anything but performance.  The maximum
// amount of notification data that can be queued at one time is determined
// by the max_notify_queue_pages GUC.
// Maximum size of a NOTIFY payload, including terminating NULL.  This
// must be kept small enough so that a notification message fits on one
// SLRU page.  The magic fudge factor here is noncritical as long as it's
// more than AsyncQueueEntryEmptySize --- we make it significantly bigger
// than that, so changes in that data structure won't affect user-visible
// restrictions.
// Struct representing an entry in the global notify queue
//
// This struct declaration has the maximal length, but in a real queue entry
// the data area is only big enough for the actual channel and payload strings
// (each null-terminated).  AsyncQueueEntryEmptySize is the minimum possible
// entry size, if both channel and payload strings are empty (but note it
// doesn't include alignment padding).
//
// The "length" field should always be rounded up to the next QUEUEALIGN
// multiple so that all fields are properly aligned.
// total allocated length of entry
// sender's database OID
// sender's XID
// sender's PID
// Currently, no field of AsyncQueueEntry requires more than int alignment
// Struct describing a queue position, and assorted macros for working with it
// SLRU page number
// byte offset within page
// choose logically smaller QueuePosition
// choose logically larger QueuePosition
// returns true if x comes before y in queue order
// Parameter determining how often we try to advance the tail pointer:
// we do that after every QUEUE_CLEANUP_DELAY pages of NOTIFY data.  This is
// also the distance by which a backend that's not interested in our
// notifications needs to be behind before we'll decide we need to wake it
// up so it can advance its pointer.
//
// Resist the temptation to make this really large.  While that would save
// work in some places, it would add cost in others.  In particular, this
// should likely be less than notify_buffers, to ensure that backends
// catch up before the pages they'll need to read fall out of SLRU cache.
// Struct describing a listening backend's status
// either a PID or InvalidPid
// backend's database OID, or InvalidOid
// id of next listener, or INVALID_PROC_NUMBER
// backend has read queue up to here
// signal sent to backend, not yet processed
// backend is advancing its position
// Shared memory state for LISTEN/NOTIFY (excluding its SLRU stuff)
//
// The AsyncQueueControl structure is protected by the NotifyQueueLock and
// NotifyQueueTailLock.
//
// When holding NotifyQueueLock in SHARED mode, backends may only inspect
// their own entries as well as the head and tail pointers. Consequently we
// can allow a backend to update its own record while holding only SHARED lock
// (since no other backend will inspect it).
//
// When holding NotifyQueueLock in EXCLUSIVE mode, backends can inspect the
// entries of other backends and also change the head pointer. They can
// also advance other backends' queue positions, unless the other backend
// has isAdvancing set (i.e., is in process of doing that itself).
//
// When holding both NotifyQueueLock and NotifyQueueTailLock in EXCLUSIVE
// mode, backends can change the tail pointers.
//
// SLRU buffer pool is divided in banks and bank wise SLRU lock is used as
// the control lock for the pg_notify SLRU buffers.
// In order to avoid deadlocks, whenever we need multiple locks, we first get
// NotifyQueueTailLock, then NotifyQueueLock, then SLRU bank lock, and lastly
// globalChannelTable partition locks.
//
// Each backend uses the backend[] array entry with index equal to its
// ProcNumber.  We rely on this to make SendProcSignal fast.
//
// The backend[] array entries for actively-listening backends are threaded
// together using firstListener and the nextListener links, so that we can
// scan them without having to iterate over inactive entries.  We keep this
// list in order by ProcNumber so that the scan is cache-friendly when there
// are many active entries.
// head points to the next free location
// tail must be <= the queue position of every
// listening backend
// oldest unrecycled page; must be <=
// tail.page
// id of first listener, or
// INVALID_PROC_NUMBER
// time of last queue-full msg
// global channel table's DSA handle
// and its dshash handle
// Array with room for MaxBackends entries:
export let asyncQueueControl: AsyncQueueControl = null;
export function set_asyncQueueControl(v: AsyncQueueControl): AsyncQueueControl { return (asyncQueueControl = v); }

export const AsyncShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: AsyncShmemRequest, init_fn: AsyncShmemInit });

// The SLRU buffer area through which we access the notification queue
export const NotifySlruDesc: SlruDesc = new SlruDesc();

// warn at most once every 5s
// Global channel table definitions
//
// This hash table maps (database OID, channel name) keys to arrays of
// ProcNumbers representing the backends listening or about to listen
// on each channel.  The removeOnAbort flags allow us to create hash table
// entries pre-commit and not have to assume that creating them post-commit
// will succeed.
// listener's ProcNumber
// remove entry if current xact aborts
// hash key
// DSA pointer to ListenerEntry array
// Number of listeners currently stored
// Allocated size of array
export let globalChannelTable: dshash_table = null;
export function set_globalChannelTable(v: dshash_table): dshash_table { return (globalChannelTable = v); }

export let globalChannelDSA: dsa_area = null;
export function set_globalChannelDSA(v: dsa_area): dsa_area { return (globalChannelDSA = v); }

// localChannelTable caches the channel names this backend is listening on
// (including those we have staged to be listened on, but not yet committed).
// Used by IsListeningOn() for fast lookups when reading notifications.
export let localChannelTable: HTAB = null;
export function set_localChannelTable(v: HTAB): HTAB { return (localChannelTable = v); }

// We test this condition to detect that we're not listening at all
// State for pending LISTEN/UNLISTEN actions consists of an ordered list of
// all actions requested in the current transaction.  As explained above,
// we don't actually change listen state until we reach transaction commit.
//
// The list is kept in CurTransactionContext.  In subtransactions, each
// subtransaction has its own list in its own CurTransactionContext, but
// successful subtransactions attach their lists to their parent's list.
// Failed subtransactions simply discard their lists.
// nul-terminated string
// current transaction nesting depth
// list of ListenAction structs
// details for upper transaction levels
export let pendingActions: ActionList = null;
export function set_pendingActions(v: ActionList): ActionList { return (pendingActions = v); }

// Hash table recording the final listen/unlisten intent per channel for
// the current transaction.  Key is channel name, value is PENDING_LISTEN or
// PENDING_UNLISTEN.  This keeps critical commit/abort processing to one step
// per channel instead of replaying every action.  This is built from the
// pendingActions list by PreCommit_Notify, then used by AtCommit_Notify or
// AtAbort_Notify.
// hash key
// which action should we perform?
export let pendingListenActions: HTAB = null;
export function set_pendingListenActions(v: HTAB): HTAB { return (pendingListenActions = v); }

// State for outbound notifies consists of a list of all channels+payloads
// NOTIFYed in the current transaction.  We do not actually perform a NOTIFY
// until and unless the transaction commits.  pendingNotifies is NULL if no
// NOTIFYs have been done in the current (sub) transaction.
//
// We discard duplicate notify events issued in the same transaction.
// Hence, in addition to the list proper (which we need to track the order
// of the events, since we guarantee to deliver them in order), we build a
// hash table which we can probe to detect duplicates.  Since building the
// hash table is somewhat expensive, we do so only once we have at least
// MIN_HASHABLE_NOTIFIES events queued in the current (sub) transaction;
// before that we just scan the events linearly.
//
// The list is kept in CurTransactionContext.  In subtransactions, each
// subtransaction has its own list in its own CurTransactionContext, but
// successful subtransactions add their entries to their parent's list.
// Failed subtransactions simply discard their lists.  Since these lists
// are independent, there may be notify events in a subtransaction's list
// that duplicate events in some ancestor (sub) transaction; we get rid of
// the dups when merging the subtransaction's list into its parent's.
//
// Note: the action and notify lists do not interact within a transaction.
// In particular, if a transaction does NOTIFY and then LISTEN on the same
// condition name, it will get a self-notify at commit.  This is a bit odd
// but is consistent with our historical behavior.
// length of channel-name string
// length of payload string
// null-terminated channel name, then null-terminated payload follow
// current transaction nesting depth
// list of Notification structs
// hash of NotificationHash structs, or NULL
// unique channel names being notified
// hash of unique channel names, or NULL
// details for upper transaction levels
// threshold to build hashtab
// => the actual Notification struct
export let pendingNotifies: NotificationList = null;
export function set_pendingNotifies(v: NotificationList): NotificationList { return (pendingNotifies = v); }

// Hash entry in NotificationList.uniqueChannelHash or localChannelTable
// (both just carry the channel name, with no payload).
// hash key
// Inbound notifications are initially processed by HandleNotifyInterrupt(),
// called from inside a signal handler. That just sets the
// notifyInterruptPending flag and sets the process
// latch. ProcessNotifyInterrupt() will then be called whenever it's safe to
// actually deal with the interrupt.
export let notifyInterruptPending: number = 0;
export function set_notifyInterruptPending(v: number): number { return (notifyInterruptPending = v); }

// True if we've registered an on_shmem_exit cleanup
export let unlistenExitRegistered: boolean = false;
export function set_unlistenExitRegistered(v: boolean): boolean { return (unlistenExitRegistered = v); }

// True if we're currently registered as a listener in asyncQueueControl
export let amRegisteredListener: boolean = false;
export function set_amRegisteredListener(v: boolean): boolean { return (amRegisteredListener = v); }

// Queue head positions for direct advancement.
// These are captured during PreCommit_Notify while holding the heavyweight
// lock on database 0, ensuring no other backend can insert notifications
// between them.  SignalBackends uses these to advance idle backends.
export const queueHeadBeforeWrite: QueuePosition = QueuePosition.alloc();
export const queueHeadAfterWrite: QueuePosition = QueuePosition.alloc();

// Workspace arrays for SignalBackends.  These are preallocated in
// PreCommit_Notify to avoid needing memory allocation after committing to
// clog.
export let signalPids: Arr<number> = null;
export function set_signalPids(v: Arr<number>): Arr<number> { return (signalPids = v); }

export let signalProcnos: Arr<ProcNumber> = null;
export function set_signalProcnos(v: Arr<ProcNumber>): Arr<ProcNumber> { return (signalProcnos = v); }

// have we advanced to a page that's a multiple of QUEUE_CLEANUP_DELAY?
export let tryAdvanceTail: boolean = false;
export function set_tryAdvanceTail(v: boolean): boolean { return (tryAdvanceTail = v); }

// GUC parameters
export let Trace_notify: boolean = false;
export function set_Trace_notify(v: boolean): boolean { return (Trace_notify = v); }

// For 8 KB pages this gives 8 GB of disk space
export let max_notify_queue_pages: number = 1048576;
export function set_max_notify_queue_pages(v: number): number { return (max_notify_queue_pages = v); }

/** local function prototypes */
export function asyncQueueErrdetailForIoError(opaque_data: any): number {
  const position: QueuePosition = QueuePosition.of(opaque_data);
  return errdetail("Could not access async queue at page %ld, offset %d.", position.page, position.offset);
}

/**
 * Compute the difference between two queue page numbers.
 * Previously this function accounted for a wraparound.
 */
export function asyncQueuePageDiff(p: bigint, q: bigint): bigint {
  return BigInt.asIntN(64, p - q);
}

/**
 * Determines whether p precedes q.
 * Previously this function accounted for a wraparound.
 */
export function asyncQueuePagePrecedes(p: bigint, q: bigint): boolean {
  return p < q;
}

/**
 * GlobalChannelKeyInit
 *   Prepare a global channel table key for hashing.
 */
export function GlobalChannelKeyInit(key: GlobalChannelKey, dboid: Oid, channel: Ptr): void {
  memset(key, 0, GlobalChannelKey.$size);
  key.dboid = dboid;
  strlcpy(key.channel, channel, NAMEDATALEN);
}

/**
 * globalChannelTableHash
 *   Hash function for global channel table keys.
 */
export function globalChannelTableHash(key: any, size: number, arg: any): dshash_hash {
  const k: GlobalChannelKey = GlobalChannelKey.of(key);
  let h: dshash_hash = 0;
  h = DatumGetUInt32(hash_uint32(k.dboid));
  h = (h ^ DatumGetUInt32(hash_any(k.channel, strnlen(k.channel, NAMEDATALEN) | 0))) >>> 0;
  return h;
}

// parameters for the global channel table
export const globalChannelTableDSHParams: dshash_parameters = struct(dshash_parameters, { key_size: GlobalChannelKey.$size, entry_size: sizeof(GlobalChannelEntry), compare_function: dshash_memcmp, hash_function: globalChannelTableHash, copy_function: dshash_memcpy, tranche_id: LWTRANCHE_NOTIFY_CHANNEL_HASH });

/**
 * initGlobalChannelTable
 *   Lazy initialization of the global channel table.
 */
export function initGlobalChannelTable(): void {
  let oldcontext: MemoryContextData = null;
  // Quick exit if we already did this
  if (asyncQueueControl.globalChannelTableDSH !== DSHASH_HANDLE_INVALID && globalChannelTable !== null) {
    return;
  }
  // Otherwise, use a lock to ensure only one process creates the table
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_EXCLUSIVE);
  // Be sure any local memory allocated by DSA routines is persistent
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  if (asyncQueueControl.globalChannelTableDSH === DSHASH_HANDLE_INVALID) {
    // Initialize dynamic shared hash table for global channels
    globalChannelDSA = dsa_create_ext(LWTRANCHE_NOTIFY_CHANNEL_HASH, 1048576, 134217728);
    dsa_pin(globalChannelDSA);
    dsa_pin_mapping(globalChannelDSA);
    globalChannelTable = dshash_create(globalChannelDSA, globalChannelTableDSHParams, null);
    // Store handles in shared memory for other backends to use
    asyncQueueControl.globalChannelTableDSA = dsa_get_handle(globalChannelDSA);
    asyncQueueControl.globalChannelTableDSH = dshash_get_hash_table_handle(globalChannelTable);
  } else if (globalChannelTable === null) {
    // Attach to existing dynamic shared hash table
    globalChannelDSA = dsa_attach(asyncQueueControl.globalChannelTableDSA);
    dsa_pin_mapping(globalChannelDSA);
    globalChannelTable = dshash_attach(globalChannelDSA, globalChannelTableDSHParams, asyncQueueControl.globalChannelTableDSH, null);
  }
  MemoryContextSwitchTo(oldcontext);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
}

/**
 * initLocalChannelTable
 *   Lazy initialization of the local channel table.
 *   Once created, this table lasts for the life of the session.
 */
export function initLocalChannelTable(): void {
  // Quick exit if we already did this
  if (localChannelTable !== null) {
    return;
  }
  const hash_ctl = new HASHCTL();
  // Initialize local hash table for this backend's listened channels
  hash_ctl.keysize = NAMEDATALEN;
  hash_ctl.entrysize = ChannelName.$size, hash_ctl.$entry = ChannelName;
  localChannelTable = hash_create($("Local Listen Channels"), 64n, hash_ctl, HASH_ELEM | HASH_STRINGS);
}

/**
 * initPendingListenActions
 *   Lazy initialization of the pending listen actions hash table.
 *   This is allocated in CurTransactionContext during PreCommit_Notify,
 *   and destroyed at transaction end.
 */
export function initPendingListenActions(): void {
  if (pendingListenActions !== null) {
    return;
  }
  const hash_ctl = new HASHCTL();
  hash_ctl.keysize = NAMEDATALEN;
  hash_ctl.entrysize = PendingListenEntry.$size, hash_ctl.$entry = PendingListenEntry;
  hash_ctl.hcxt = CurTransactionContext;
  pendingListenActions = hash_create($("Pending Listen Actions"), BigInt(list_length(pendingActions.actions)), hash_ctl, HASH_ELEM | HASH_STRINGS | HASH_CONTEXT);
}

/** Register our shared memory needs */
export function AsyncShmemRequest(arg: any): void {
  let size: number = 0;
  size = mul_size(MaxBackends, QueueBackendStatus.$size);
  size = add_size(size, 64 /* backend */);
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Async Queue Control"), size: signed64(size), ptr: viewRef(globalRef(() => asyncQueueControl, (v) => { asyncQueueControl = v; }, "ptr"), AsyncQueueControl) }));
  SimpleLruRequestWithOpts(struct(SlruOpts, { name_: $("notify"), desc: NotifySlruDesc, nslots: notify_buffers, sync_handler: SYNC_HANDLER_NONE, Dir: $("pg_notify"), long_segment_names: true, PagePrecedes: asyncQueuePagePrecedes, errdetail_for_io_error: asyncQueueErrdetailForIoError, buffer_tranche_id: LWTRANCHE_NOTIFY_BUFFER, bank_tranche_id: LWTRANCHE_NOTIFY_SLRU }));
  // long segment names are used in order to avoid wraparound
}

export function AsyncShmemInit(arg: any): void {
  asyncQueueControl.$m.setI64(asyncQueueControl.$o /* head.page */, 0n);
  asyncQueueControl.$m.setI32(asyncQueueControl.$o + 8 /* head.offset */, 0);
  asyncQueueControl.$m.setI64(asyncQueueControl.$o + 16 /* tail.page */, 0n);
  asyncQueueControl.$m.setI32(asyncQueueControl.$o + 24 /* tail.offset */, 0);
  asyncQueueControl.stopPage = 0n;
  asyncQueueControl.firstListener = -1;
  asyncQueueControl.lastQueueFillWarn = 0n;
  asyncQueueControl.globalChannelTableDSA = DSA_HANDLE_INVALID;
  asyncQueueControl.globalChannelTableDSH = DSHASH_HANDLE_INVALID;
  for (let i: number = 0; i < MaxBackends; i++) {
    QueueBackendStatus.at(asyncQueueControl.backend, i).pid = InvalidPid;
    QueueBackendStatus.at(asyncQueueControl.backend, i).dboid = InvalidOid;
    QueueBackendStatus.at(asyncQueueControl.backend, i).nextListener = -1;
    QueueBackendStatus.at(asyncQueueControl.backend, i).pos.page = 0n;
    QueueBackendStatus.at(asyncQueueControl.backend, i).pos.offset = 0;
    QueueBackendStatus.at(asyncQueueControl.backend, i).wakeupPending = false;
    QueueBackendStatus.at(asyncQueueControl.backend, i).isAdvancing = false;
  }
  // During start or reboot, clean out the pg_notify directory.
  SlruScanDirectory(NotifySlruDesc, SlruScanDirCbDeleteAll, null);
}

/**
 * pg_notify -
 *   SQL function to send a notification event
 */
export function pg_notify(fcinfo: FunctionCallInfoBaseData): Datum {
  let channel: Ptr = null;
  let payload: Ptr = null;
  if (fcinfo.args[0].isnull) {
    channel = $("");
  } else {
    channel = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  }
  if (fcinfo.args[1].isnull) {
    payload = $("");
  } else {
    payload = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  }
  // For NOTIFY as a statement, this is checked in ProcessUtility
  PreventCommandDuringRecovery($("NOTIFY"));
  Async_Notify(channel, payload);
  return 0;
}

/**
 * Async_Notify
 *
 *   This is executed by the SQL notify command.
 *
 *   Adds the message to the list of pending notifies.
 *   Actual notification happens during transaction commit.
 *   ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
 */
export function Async_Notify(channel: Ptr, payload: Ptr): void {
  const my_level: number = GetCurrentTransactionNestLevel();
  let channel_len: number = 0;
  let payload_len: number = 0;
  let n: Notification = null;
  let oldcontext: MemoryContextData = null;
  if (ParallelWorkerNumber >= 0) {
    throw elog(21, $c, 904, 'Async_Notify')("cannot send notifications from a parallel worker");
  }
  if (Trace_notify) {
    elog(14, $c, 907, 'Async_Notify')?.("Async_Notify(%s)", channel);
  }
  channel_len = channel ? strlen(channel) : 0;
  payload_len = payload ? strlen(payload) : 0;
  // a channel name must be specified
  if (channel_len === 0) {
    throw ereport(21, $c, 914, 'Async_Notify')(errcode(50856066), errmsg("channel name cannot be empty"));
  }
  // enforce length limits
  if (channel_len >= NAMEDATALEN) {
    throw ereport(21, $c, 920, 'Async_Notify')(errcode(50856066), errmsg("channel name too long"));
  }
  if (payload_len >= NOTIFY_PAYLOAD_MAX_LENGTH) {
    throw ereport(21, $c, 925, 'Async_Notify')(errcode(50856066), errmsg("payload string too long"));
  }
  // We must construct the Notification entry, even if we end up not using
  // it, in order to compare it cheaply to existing list entries.
  //
  // The notification list needs to live until end of transaction, so store
  // it in the transaction context.
  oldcontext = MemoryContextSwitchTo(CurTransactionContext);
  n = allocOf(Notification, 4 /* data */ + channel_len + payload_len + 2);
  n.channel_len = channel_len & 0xffff;
  n.payload_len = payload_len & 0xffff;
  strcpy(n.data, channel);
  if (payload) {
    strcpy(n.data.$add(channel_len + 1), payload);
  } else {
    n.data.$put(channel_len + 1, 0 /* \x0 */);
  }
  if (pendingNotifies === null || my_level > pendingNotifies.nestingLevel) {
    let notifies: NotificationList = null;
    // First notify event in current (sub)xact. Note that we allocate the
    // NotificationList in TopTransactionContext; the nestingLevel might
    // get changed later by AtSubCommit_Notify.
    notifies = new NotificationList();
    notifies.nestingLevel = my_level;
    notifies.events = list_make1_impl(T_List, list_make_ptr_cell(n));
    // We certainly don't need a hashtable yet
    notifies.hashtab = null;
    // We won't build uniqueChannelNames/Hash till later, either
    notifies.uniqueChannelNames = null;
    notifies.uniqueChannelHash = null;
    notifies.upper = pendingNotifies;
    pendingNotifies = notifies;
  } else {
    // Now check for duplicates
    if (AsyncExistsPendingNotify(n)) {
      // It's a dup, so forget it
      pfree(n);
      MemoryContextSwitchTo(oldcontext);
      return;
    }
    // Append more events to existing list
    AddEventToPendingNotifies(n);
  }
  MemoryContextSwitchTo(oldcontext);
}

/**
 * queue_listen
 *   Common code for listen, unlisten, unlisten all commands.
 *
 *   Adds the request to the list of pending actions.
 *   Actual update of localChannelTable and globalChannelTable happens during
 *   PreCommit_Notify, with staged changes committed in AtCommit_Notify.
 */
export function queue_listen(action: number, channel: Ptr): void {
  let oldcontext: MemoryContextData = null;
  let actrec: ListenAction = null;
  const my_level: number = GetCurrentTransactionNestLevel();
  // Unlike Async_Notify, we don't try to collapse out duplicates here. We
  // keep the ordered list to preserve interactions like UNLISTEN ALL; the
  // final per-channel intent is computed during PreCommit_Notify.
  oldcontext = MemoryContextSwitchTo(CurTransactionContext);
  // space for terminating null is included in sizeof(ListenAction)
  actrec = allocOf(ListenAction, 4 /* channel */ + strlen(channel) + 1);
  actrec.action = action;
  strcpy(actrec.channel, channel);
  if (pendingActions === null || my_level > pendingActions.nestingLevel) {
    let actions: ActionList = null;
    // First action in current sub(xact). Note that we allocate the
    // ActionList in TopTransactionContext; the nestingLevel might get
    // changed later by AtSubCommit_Notify.
    actions = new ActionList();
    actions.nestingLevel = my_level;
    actions.actions = list_make1_impl(T_List, list_make_ptr_cell(actrec));
    actions.upper = pendingActions;
    pendingActions = actions;
  } else {
    pendingActions.actions = lappend(pendingActions.actions, actrec);
  }
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Async_Listen
 *
 *   This is executed by the SQL listen command.
 */
export function Async_Listen(channel: Ptr): void {
  if (Trace_notify) {
    elog(14, $c, 1047, 'Async_Listen')?.("Async_Listen(%s,%d)", channel, MyProcPid);
  }
  queue_listen(LISTEN_LISTEN, channel);
}

/**
 * Async_Unlisten
 *
 *   This is executed by the SQL unlisten command.
 */
export function Async_Unlisten(channel: Ptr): void {
  if (Trace_notify) {
    elog(14, $c, 1061, 'Async_Unlisten')?.("Async_Unlisten(%s,%d)", channel, MyProcPid);
  }
  // If we couldn't possibly be listening, no need to queue anything
  if (pendingActions === null && !unlistenExitRegistered) {
    return;
  }
  queue_listen(LISTEN_UNLISTEN, channel);
}

/**
 * Async_UnlistenAll
 *
 *   This is invoked by UNLISTEN * command, and also at backend exit.
 */
export function Async_UnlistenAll(): void {
  if (Trace_notify) {
    elog(14, $c, 1079, 'Async_UnlistenAll')?.("Async_UnlistenAll(%d)", MyProcPid);
  }
  // If we couldn't possibly be listening, no need to queue anything
  if (pendingActions === null && !unlistenExitRegistered) {
    return;
  }
  queue_listen(LISTEN_UNLISTEN_ALL, $(""));
}

/**
 * SQL function: return a set of the channel names this backend is actively
 * listening to.
 */
export function pg_listening_channels(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  InitMaterializedSRF(fcinfo, MAT_SRF_USE_EXPECTED_DESC);
  // Complete the hash scan in one call, since the caller might not fetch
  // all the rows and would otherwise leave the scan registered until
  // transaction end.
  if (localChannelTable !== null) {
    let channelEntry: ChannelName = null;
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, localChannelTable);
    while ((channelEntry = ChannelName.of(hash_seq_search(status))) !== null) {
      const values = newArray<Datum>(1, 0);
      values[0] = cstring_to_text(channelEntry.channel) ?? 0;
      const nulls = newArray(1, false);
      nulls[0] = false;
      tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
    }
  }
  return 0;
}

/**
 * Async_UnlistenOnExit
 *
 * This is executed at backend exit if we have done any LISTENs in this
 * backend.  It might not be necessary anymore, if the user UNLISTENed
 * everything, but we don't try to detect that case.
 */
export function Async_UnlistenOnExit(code: number, arg: Datum): void {
  CleanupListenersOnExit();
  asyncQueueUnregister();
}

/**
 * AtPrepare_Notify
 *
 *   This is called at the prepare phase of a two-phase
 *   transaction.  Save the state for possible commit later.
 */
export function AtPrepare_Notify(): void {
  // It's not allowed to have any pending LISTEN/UNLISTEN/NOTIFY actions
  if (pendingActions !== null || pendingNotifies !== null) {
    throw ereport(21, $c, 1150, 'AtPrepare_Notify')(errcode(1088), errmsg("cannot PREPARE a transaction that has executed LISTEN, UNLISTEN, or NOTIFY"));
  }
}

/**
 * PreCommit_Notify
 *
 *   This is called at transaction commit, before actually committing to
 *   clog.
 *
 *   If there are pending LISTEN actions, make sure we are listed in the
 *   shared-memory listener array.  This must happen before commit to
 *   ensure we don't miss any notifies from transactions that commit
 *   just after ours.
 *
 *   If there are outbound notify requests in the pendingNotifies list,
 *   add them to the global queue.  We do that before commit so that
 *   we can still throw error if we run out of queue space.
 */
export function PreCommit_Notify(): void {
  let p: ListCell = null;
  if (pendingActions === null && pendingNotifies === null) {
    return; // no relevant statements in this xact
  }
  if (Trace_notify) {
    elog(14, $c, 1179, 'PreCommit_Notify')?.("PreCommit_Notify");
  }
  // Preflight for any pending listen/unlisten actions
  initGlobalChannelTable();
  if (pendingActions !== null) {
    // Ensure we have a local channel table
    initLocalChannelTable();
    // Create pendingListenActions hash table for this transaction
    initPendingListenActions();
    // Stage all the actions this transaction wants to perform
    for (let p__state = { l: pendingActions.actions, i: 0 } as ForEachState; p__state.l !== null && p__state.i < p__state.l.length ? (p = ListCell.at(p__state.l.elements, p__state.i), 1) : (p = null, 0); p__state.i++) {
      const actrec: ListenAction = p.ptr_value;
      switch (actrec.action) {
        case LISTEN_LISTEN:
          BecomeRegisteredListener();
          PrepareTableEntriesForListen(actrec.channel);
          break;
        case LISTEN_UNLISTEN:
          PrepareTableEntriesForUnlisten(actrec.channel);
          break;
        case LISTEN_UNLISTEN_ALL:
          PrepareTableEntriesForUnlistenAll();
          break;
      }
    }
  }
  // Queue any pending notifies (must happen after the above)
  if (pendingNotifies) {
    let nextNotify: ListCell = null;
    let firstIteration: boolean = true;
    // Build list of unique channel names being notified for use by
    // SignalBackends().
    //
    // If uniqueChannelHash is available, use it to efficiently get the
    // unique channels.  Otherwise, fall back to the O(N^2) approach.
    pendingNotifies.uniqueChannelNames = null;
    if (pendingNotifies.uniqueChannelHash !== null) {
      let channelEntry: ChannelName = null;
      const status = new HASH_SEQ_STATUS();
      hash_seq_init(status, pendingNotifies.uniqueChannelHash);
      while ((channelEntry = ChannelName.of(hash_seq_search(status))) !== null) {
        pendingNotifies.uniqueChannelNames = lappend(pendingNotifies.uniqueChannelNames, channelEntry.channel);
      }
    } else {
      // O(N^2) approach is better for small number of notifications
      {
        let n: Notification = null;
        let n__outerloop: Notification = intPtr(1);
        for (; n__outerloop; n__outerloop = null) {
          for (let n__state = { l: pendingNotifies.events, i: 0 } as ForEachState; n__state.l !== null && n__state.i < n__state.l.length && (n = ListCell.at(n__state.l.elements, n__state.i).ptr_value, true); n__state.i++) {
            const channel: Ptr = n.data;
            let found: boolean = false;
            // Name present in list?
            {
              let oldchan: Ptr = null;
              let oldchan__outerloop: Ptr = intPtr(1);
              for (; oldchan__outerloop; oldchan__outerloop = null) {
                for (let oldchan__state = { l: pendingNotifies.uniqueChannelNames, i: 0 } as ForEachState; oldchan__state.l !== null && oldchan__state.i < oldchan__state.l.length && (oldchan = ListCell.at(oldchan__state.l.elements, oldchan__state.i).ptr_value, true); oldchan__state.i++) {
                  if (strcmp(oldchan, channel) === 0) {
                    found = true;
                    break;
                  }
                }
              }
            }
            // Add if not already in list
            if (!found) {
              pendingNotifies.uniqueChannelNames = lappend(pendingNotifies.uniqueChannelNames, channel);
            }
          }
        }
      }
    }
    // Preallocate workspace that will be needed by SignalBackends()
    if (signalPids === null) {
      signalPids = numbers(Int32Array, MaxBackends);
    }
    if (signalProcnos === null) {
      signalProcnos = numbers(Int32Array, MaxBackends);
    }
    // Make sure that we have an XID assigned to the current transaction.
    // GetCurrentTransactionId is cheap if we already have an XID, but not
    // so cheap if we don't, and we'd prefer not to do that work while
    // holding NotifyQueueLock.
    GetCurrentTransactionId();
    // Serialize writers by acquiring a special lock that we hold till
    // after commit.  This ensures that queue entries appear in commit
    // order, and in particular that there are never uncommitted queue
    // entries ahead of committed ones, so an uncommitted transaction
    // can't block delivery of deliverable notifications.
    //
    // We use a heavyweight lock so that it'll automatically be released
    // after either commit or abort.  This also allows deadlocks to be
    // detected, though really a deadlock shouldn't be possible here.
    //
    // The lock is on "database 0", which is pretty ugly but it doesn't
    // seem worth inventing a special locktag category just for this.
    // (Historical note: before PG 9.0, a similar lock on "database 0" was
    // used by the flatfiles mechanism.)
    LockSharedObject(DatabaseRelationId, InvalidOid, 0, AccessExclusiveLock);
    // For the direct advancement optimization in SignalBackends(), we
    // need to ensure that no other backend can insert queue entries
    // between queueHeadBeforeWrite and queueHeadAfterWrite.  The
    // heavyweight lock above provides this guarantee, since it serializes
    // all writers.
    //
    // Note: if the heavyweight lock were ever removed for scalability
    // reasons, we could achieve the same guarantee by holding
    // NotifyQueueLock in EXCLUSIVE mode across all our insertions, rather
    // than releasing and reacquiring it for each page as we do below.
    // Initialize values to a safe default in case list is empty
    queueHeadBeforeWrite.page = 0n;
    queueHeadBeforeWrite.offset = 0;
    queueHeadAfterWrite.page = 0n;
    queueHeadAfterWrite.offset = 0;
    // Now push the notifications into the queue
    nextNotify = list_head(pendingNotifies.events);
    while (nextNotify !== null) {
      // Add the pending notifications to the queue.  We acquire and
      // release NotifyQueueLock once per page, which might be overkill
      // but it does allow readers to get in while we're doing this.
      //
      // A full queue is very uncommon and should really not happen,
      // given that we have so much space available in the SLRU pages.
      // Nevertheless we need to deal with this possibility. Note that
      // when we get here we are in the process of committing our
      // transaction, but we have not yet committed to clog, so at this
      // point in time we can still roll the transaction back.
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_EXCLUSIVE);
      if (firstIteration) {
        setPlain(queueHeadBeforeWrite, asyncQueueControl, 16);
        firstIteration = false;
      }
      asyncQueueFillWarning();
      if (asyncQueueIsFull()) {
        throw ereport(21, $c, 1339, 'PreCommit_Notify')(errcode(261), errmsg("too many notifications in the NOTIFY queue"));
      }
      nextNotify = asyncQueueAddEntries(nextNotify);
      setPlain(queueHeadAfterWrite, asyncQueueControl, 16);
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
    }
    // Note that we don't clear pendingNotifies; AtCommit_Notify will.
  }
}

/**
 * AtCommit_Notify
 *
 *   This is called at transaction commit, after committing to clog.
 *
 *   Apply pending listen/unlisten changes and clear transaction-local state.
 *
 *   If we issued any notifications in the transaction, send signals to
 *   listening backends (possibly including ourselves) to process them.
 *   Also, if we filled enough queue pages with new notifies, try to
 *   advance the queue tail pointer.
 */
export function AtCommit_Notify(): void {
  // Allow transactions that have not executed LISTEN/UNLISTEN/NOTIFY to
  // return as soon as possible
  if (pendingActions === null && pendingNotifies === null) {
    return;
  }
  if (Trace_notify) {
    elog(14, $c, 1374, 'AtCommit_Notify')?.("AtCommit_Notify");
  }
  // Apply staged listen/unlisten changes
  ApplyPendingListenActions(true);
  // If no longer listening to anything, get out of listener array
  if (amRegisteredListener && (localChannelTable === null || hash_get_num_entries(localChannelTable) === 0n)) {
    asyncQueueUnregister();
  }
  // Send signals to listening backends.  We need do this only if there are
  // pending notifies, which were previously added to the shared queue by
  // PreCommit_Notify().
  if (pendingNotifies !== null) {
    SignalBackends();
  }
  // If it's time to try to advance the global tail pointer, do that.
  //
  // (It might seem odd to do this in the sender, when more than likely the
  // listeners won't yet have read the messages we just sent.  However,
  // there's less contention if only the sender does it, and there is little
  // need for urgency in advancing the global tail.  So this typically will
  // be clearing out messages that were sent some time ago.)
  if (tryAdvanceTail) {
    tryAdvanceTail = false;
    asyncQueueAdvanceTail();
  }
  // And clean up
  ClearPendingActionsAndNotifies();
}

/**
 * BecomeRegisteredListener --- subroutine for PreCommit_Notify
 *
 * This function must make sure we are ready to catch any incoming messages.
 */
export function BecomeRegisteredListener(): void {
  let prevListener: ProcNumber = 0;
  // Nothing to do if we are already listening to something, nor if we
  // already ran this routine in this transaction.
  if (amRegisteredListener) {
    return;
  }
  if (Trace_notify) {
    elog(14, $c, 1430, 'BecomeRegisteredListener')?.("BecomeRegisteredListener(%d)", MyProcPid);
  }
  // Before registering, make sure we will unlisten before dying. (Note:
  // this action does not get undone if we abort later.)
  if (!unlistenExitRegistered) {
    before_shmem_exit(Async_UnlistenOnExit, 0);
    unlistenExitRegistered = true;
  }
  // This is our first LISTEN, so establish our pointer.
  //
  // We set our pointer to the global tail pointer and then move it forward
  // over already-committed notifications.  This ensures we cannot miss any
  // not-yet-committed notifications.  We might get a few more but that
  // doesn't hurt.
  //
  // In some scenarios there might be a lot of committed notifications that
  // have not yet been pruned away (because some backend is being lazy about
  // reading them).  To reduce our startup time, we can look at other
  // backends and adopt the maximum "pos" pointer of any backend that's in
  // our database; any notifications it's already advanced over are surely
  // committed and need not be re-examined by us.  (We must consider only
  // backends connected to our DB, because others will not have bothered to
  // check committed-ness of notifications in our DB.)
  //
  // We need exclusive lock here so we can look at other backends' entries
  // and manipulate the list links.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_EXCLUSIVE);
  let head = QueuePosition.alloc();
  setPlain(head, asyncQueueControl, 16);
  let max = QueuePosition.alloc();
  setPlain(max, asyncQueueControl.tail, 16);
  prevListener = -1;
  for (let i: ProcNumber = asyncQueueControl.firstListener; i !== -1; i = QueueBackendStatus.at(asyncQueueControl.backend, i).nextListener) {
    if (QueueBackendStatus.at(asyncQueueControl.backend, i).dboid === MyDatabaseId) {
      setPlain(max, asyncQueuePagePrecedes(max.page, QueueBackendStatus.at(asyncQueueControl.backend, i).pos.page) ? QueueBackendStatus.at(asyncQueueControl.backend, i).pos : max.page !== QueueBackendStatus.at(asyncQueueControl.backend, i).pos.page ? max : max.offset > QueueBackendStatus.at(asyncQueueControl.backend, i).pos.offset ? max : QueueBackendStatus.at(asyncQueueControl.backend, i).pos, 16);
    }
    // Also find last listening backend before this one
    if (i < MyProcNumber) {
      prevListener = i;
    }
  }
  setPlain(QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).pos, max, 16);
  QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).pid = MyProcPid;
  QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).dboid = MyDatabaseId;
  QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).wakeupPending = false;
  QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).isAdvancing = false;
  // Insert backend into list of listeners at correct position
  if (prevListener !== -1) {
    QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).nextListener = QueueBackendStatus.at(asyncQueueControl.backend, prevListener).nextListener;
    QueueBackendStatus.at(asyncQueueControl.backend, prevListener).nextListener = MyProcNumber;
  } else {
    QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).nextListener = asyncQueueControl.firstListener;
    asyncQueueControl.firstListener = MyProcNumber;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
  // Now we are listed in the global array, so remember we're listening
  amRegisteredListener = true;
  // Try to move our pointer forward as far as possible.  This will skip
  // over already-committed notifications, which we want to do because they
  // might be quite stale.  Note that we are not yet listening on anything,
  // so we won't deliver such notifications to our frontend.  Also, although
  // our transaction might have executed NOTIFY, those message(s) aren't
  // queued yet so we won't skip them here.
  if (!(max.page === head.page && max.offset === head.offset)) {
    asyncQueueReadAllNotifications();
  }
}

/**
 * PrepareTableEntriesForListen --- subroutine for PreCommit_Notify
 *
 * Prepare a LISTEN by recording it in pendingListenActions, pre-allocating
 * an entry in localChannelTable, and pre-allocating an entry in the shared
 * globalChannelTable with removeOnAbort set.  AtCommit_Notify will clear
 * removeOnAbort; abort processing will remove entries still marked so.
 */
export function PrepareTableEntriesForListen(channel: Ptr): void {
  let entry: GlobalChannelEntry = null;
  const found = [false];
  let listeners: ListenerEntry = null;
  let pending: PendingListenEntry = null;
  // Record in local pending hash that we want to LISTEN, overwriting any
  // earlier attempt to UNLISTEN.
  pending = hash_search(pendingListenActions, channel, HASH_ENTER, null);
  pending.action = PENDING_LISTEN;
  // Ensure that there is an entry for the channel in localChannelTable.
  // (Should this fail, we can just roll back.)  If the transaction fails
  // after this point, we will remove the entry if appropriate during
  // ApplyPendingListenActions.  Note that this entry allows IsListeningOn()
  // to return TRUE; we assume nothing is going to consult that before
  // AtCommit_Notify/AtAbort_Notify.  However, if later actions attempt to
  // UNLISTEN this channel or UNLISTEN *, we need to have the local entry
  // present to ensure they do the right things; see
  // PrepareTableEntriesForUnlisten and PrepareTableEntriesForUnlistenAll.
  hash_search(localChannelTable, channel, HASH_ENTER, null);
  const key = GlobalChannelKey.alloc();
  // Pre-allocate entry in shared globalChannelTable
  GlobalChannelKeyInit(key, MyDatabaseId, channel);
  entry = GlobalChannelEntry.of(dshash_find_or_insert_extended(globalChannelTable, key, found, 0));
  if (!found[0]) {
    // New channel entry, so initialize it to a safe state
    entry.listenersArray = InvalidDsaPointer;
    entry.numListeners = 0;
    entry.allocatedListeners = 0;
  }
  // Create listenersArray if entry doesn't have one.  It's tempting to fold
  // this into the !found case, but this coding allows us to cope in case
  // dsa_allocate() failed in an earlier attempt.
  if (entry.listenersArray === 0) {
    entry.listenersArray = dsa_allocate_extended(globalChannelDSA, 32, 0);
    entry.allocatedListeners = INITIAL_LISTENERS_ARRAY_SIZE;
  }
  listeners = ListenerEntry.of(dsa_get_address(globalChannelDSA, entry.listenersArray));
  // Check if we already have a ListenerEntry (possibly from earlier in this
  // transaction)
  for (let i: number = 0; i < entry.numListeners; i++) {
    if (ListenerEntry.at(listeners, i).procNo === MyProcNumber) {
      // Already have an entry; leave removeOnAbort as-is
      dshash_release_lock(globalChannelTable, entry);
      return;
    }
  }
  // Need to add a new entry; grow array if necessary
  if (entry.numListeners >= entry.allocatedListeners) {
    const new_size: number = entry.allocatedListeners * 2;
    const old_array: dsa_pointer = entry.listenersArray;
    const new_array: dsa_pointer = dsa_allocate_extended(globalChannelDSA, ListenerEntry.$size * new_size, 0);
    const new_listeners: ListenerEntry = ListenerEntry.of(dsa_get_address(globalChannelDSA, new_array));
    memcpy(new_listeners, listeners, ListenerEntry.$size * entry.numListeners);
    entry.listenersArray = new_array;
    entry.allocatedListeners = new_size;
    dsa_free(globalChannelDSA, old_array);
    listeners = new_listeners;
  }
  ListenerEntry.at(listeners, entry.numListeners).procNo = MyProcNumber;
  ListenerEntry.at(listeners, entry.numListeners).removeOnAbort = true;
  entry.numListeners++;
  dshash_release_lock(globalChannelTable, entry);
}

/**
 * PrepareTableEntriesForUnlisten --- subroutine for PreCommit_Notify
 *
 * Prepare an UNLISTEN by recording it in pendingListenActions, but only if
 * we're currently listening (committed or staged).  We don't touch
 * globalChannelTable yet - the listener keeps receiving signals until
 * commit, when the entry is removed.
 */
export function PrepareTableEntriesForUnlisten(channel: Ptr): void {
  let pending: PendingListenEntry = null;
  // If the channel name is not in localChannelTable, then we are neither
  // listening on it nor preparing to listen on it, so we don't need to
  // record an UNLISTEN action.
  if (hash_search(localChannelTable, channel, HASH_FIND, null) === null) {
    return;
  }
  // Record in local pending hash that we want to UNLISTEN, overwriting any
  // earlier attempt to LISTEN.  Don't touch localChannelTable or
  // globalChannelTable yet - we keep receiving signals until commit.
  pending = hash_search(pendingListenActions, channel, HASH_ENTER, null);
  pending.action = PENDING_UNLISTEN;
}

/**
 * PrepareTableEntriesForUnlistenAll --- subroutine for PreCommit_Notify
 *
 * Prepare UNLISTEN * by recording an UNLISTEN for all listened or
 * about-to-be-listened channels in pendingListenActions.
 */
export function PrepareTableEntriesForUnlistenAll(): void {
  let channelEntry: ChannelName = null;
  let pending: PendingListenEntry = null;
  const seq = new HASH_SEQ_STATUS();
  // Scan localChannelTable, which will have the names of all channels that
  // we are listening on or have prepared to listen on.  Record an UNLISTEN
  // action for each one, overwriting any earlier attempt to LISTEN.
  hash_seq_init(seq, localChannelTable);
  while ((channelEntry = ChannelName.of(hash_seq_search(seq))) !== null) {
    pending = hash_search(pendingListenActions, channelEntry.channel, HASH_ENTER, null);
    pending.action = PENDING_UNLISTEN;
  }
}

/**
 * RemoveListenerFromChannel --- remove idx'th listener from global channel entry
 *
 * Decrements numListeners, compacts the array, and frees the entry if empty.
 * Sets *entry_ptr to NULL if the entry was deleted.
 *
 * We could get the listeners pointer from the entry, but all callers
 * already have it at hand.
 */
export function RemoveListenerFromChannel(entry_ptr: Arr<GlobalChannelEntry>, listeners: ListenerEntry, idx: number): void {
  const entry: GlobalChannelEntry = entry_ptr[0];
  entry.numListeners--;
  if (idx < entry.numListeners) {
    memmove(ListenerEntry.at(listeners, idx), ListenerEntry.at(listeners, idx + 1), ListenerEntry.$size * (entry.numListeners - idx));
  }
  if (entry.numListeners === 0) {
    dsa_free(globalChannelDSA, entry.listenersArray);
    dshash_delete_entry(globalChannelTable, entry);
    // tells caller not to release the entry's lock:
    entry_ptr[0] = null;
  }
}

/**
 * ApplyPendingListenActions
 *
 * Apply, or revert, staged listen/unlisten changes to the local and global
 * hash tables.
 */
export function ApplyPendingListenActions(isCommit: boolean): void {
  let pending: PendingListenEntry = null;
  // Quick exit if nothing to do
  if (pendingListenActions === null) {
    return;
  }
  // We made a globalChannelTable before building pendingListenActions
  if (globalChannelTable === null) {
    throw elog(24, $c, 1716, 'ApplyPendingListenActions')("global channel table missing post-commit/abort");
  }
  const seq = new HASH_SEQ_STATUS();
  // For each staged action ...
  hash_seq_init(seq, pendingListenActions);
  while ((pending = hash_seq_search(seq)) !== null) {
    const entry = [null] as Arr<GlobalChannelEntry>;
    let removeLocal: boolean = true;
    let foundListener: boolean = false;
    const key = GlobalChannelKey.alloc();
    // Find the global entry for this channel.  If isCommit, it had better
    // exist (it was created in PreCommit).  In an abort, it might not
    // exist, in which case we are not listening and should discard any
    // local entry that PreCommit may have managed to create.
    GlobalChannelKeyInit(key, MyDatabaseId, pending.channel);
    entry[0] = GlobalChannelEntry.of(dshash_find(globalChannelTable, key, true));
    if (entry[0] !== null) {
      // Scan entry to find the ListenerEntry for this backend
      let listeners: ListenerEntry = null;
      listeners = ListenerEntry.of(dsa_get_address(globalChannelDSA, entry[0].listenersArray));
      for (let i: number = 0; i < entry[0].numListeners; i++) {
        if (ListenerEntry.at(listeners, i).procNo !== MyProcNumber) {
          continue;
        }
        foundListener = true;
        if (isCommit) {
          if (pending.action === PENDING_LISTEN) {
            // LISTEN being committed: entry is now permanent.
            // localChannelTable entry was created during
            // PreCommit and should be kept.
            ListenerEntry.at(listeners, i).removeOnAbort = false;
            removeLocal = false;
          } else {
            // UNLISTEN being committed: remove pre-allocated
            // entries from both tables.
            RemoveListenerFromChannel(entry, listeners, i);
          }
        } else {
          // Note: this part is reachable only if the transaction
          // aborts after PreCommit_Notify() has made some
          // pendingListenActions entries, so it's pretty hard to
          // test.
          if (ListenerEntry.at(listeners, i).removeOnAbort) {
            // Staged LISTEN (or LISTEN+UNLISTEN) being aborted,
            // so remove pre-allocated entries from both tables.
            RemoveListenerFromChannel(entry, listeners, i);
          } else {
            // Entry predates this transaction, so keep the
            // localChannelTable entry.
            removeLocal = false;
          }
        }
        break;
        // there shouldn't be another match
      }
      // We might have already released the entry by removing it
      if (entry[0] !== null) {
        dshash_release_lock(globalChannelTable, entry[0]);
      }
    }
    // If we're committing a LISTEN action, we should have found a
    // matching ListenerEntry, but otherwise it's okay if we didn't.
    if (isCommit && pending.action === PENDING_LISTEN && !foundListener) {
      throw elog(24, $c, 1807, 'ApplyPendingListenActions')("could not find listener entry for channel \"%s\" backend %d", pending.channel, MyProcNumber);
    }
    // If we did not find a globalChannelTable entry for our backend, or
    // if we are unlistening, remove any localChannelTable entry that may
    // exist.  (Note in particular that this cleans up if we created a
    // localChannelTable entry and then failed while trying to create a
    // globalChannelTable entry.)
    if (removeLocal && localChannelTable !== null) {
      hash_search(localChannelTable, pending.channel, HASH_REMOVE, null);
    }
  }
}

/**
 * CleanupListenersOnExit --- called from Async_UnlistenOnExit
 *
 *   Remove this backend from all channels in the shared global table.
 */
export function CleanupListenersOnExit(): void {
  let entry: GlobalChannelEntry = null;
  if (Trace_notify) {
    elog(14, $c, 1835, 'CleanupListenersOnExit')?.("CleanupListenersOnExit(%d)", MyProcPid);
  }
  // Clear our local cache (not really necessary, but be consistent)
  if (localChannelTable !== null) {
    hash_destroy(localChannelTable);
    localChannelTable = null;
  }
  // Now remove our entries from the shared globalChannelTable
  if (globalChannelTable === null) {
    return;
  }
  const status = new dshash_seq_status();
  dshash_seq_init(status, globalChannelTable, true);
  while ((entry = GlobalChannelEntry.of(dshash_seq_next(status))) !== null) {
    let listeners: ListenerEntry = null;
    if (entry.$m.getU32(entry.$o /* key.dboid */) !== MyDatabaseId) {
      continue;
    }
    // not relevant
    listeners = ListenerEntry.of(dsa_get_address(globalChannelDSA, entry.listenersArray));
    for (let i: number = 0; i < entry.numListeners; i++) {
      if (ListenerEntry.at(listeners, i).procNo === MyProcNumber) {
        entry.numListeners--;
        if (i < entry.numListeners) {
          memmove(ListenerEntry.at(listeners, i), ListenerEntry.at(listeners, i + 1), ListenerEntry.$size * (entry.numListeners - i));
        }
        if (entry.numListeners === 0) {
          dsa_free(globalChannelDSA, entry.listenersArray);
          dshash_delete_current(status);
        }
        break;
      }
    }
  }
  dshash_seq_term(status);
}

/**
 * Test whether we are actively listening on the given channel name.
 *
 * Note: this function is executed for every notification found in the queue.
 */
export function IsListeningOn(channel: Ptr): boolean {
  if (localChannelTable === null) {
    return false;
  }
  return hash_search(localChannelTable, channel, HASH_FIND, null) !== null;
}

/**
 * Remove our entry from the listeners array when we are no longer listening
 * on any channel.  NB: must not fail if we're already not listening.
 */
export function asyncQueueUnregister(): void {
  // else caller error
  if (!amRegisteredListener) { // nothing to do
    return;
  }
  // Need exclusive lock here to manipulate list links.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_EXCLUSIVE);
  // Mark our entry as invalid
  QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).pid = InvalidPid;
  QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).dboid = InvalidOid;
  QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).wakeupPending = false;
  QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).isAdvancing = false;
  // and remove it from the list
  if (asyncQueueControl.firstListener === MyProcNumber) {
    asyncQueueControl.firstListener = QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).nextListener;
  } else {
    for (let i: ProcNumber = asyncQueueControl.firstListener; i !== -1; i = QueueBackendStatus.at(asyncQueueControl.backend, i).nextListener) {
      if (QueueBackendStatus.at(asyncQueueControl.backend, i).nextListener === MyProcNumber) {
        QueueBackendStatus.at(asyncQueueControl.backend, i).nextListener = QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).nextListener;
        break;
      }
    }
  }
  QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).nextListener = -1;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
  // mark ourselves as no longer listed in the global array
  amRegisteredListener = false;
}

/**
 * Test whether there is room to insert more notification messages.
 *
 * Caller must hold at least shared NotifyQueueLock.
 */
export function asyncQueueIsFull(): boolean {
  const headPage: bigint = asyncQueueControl.$m.getI64(asyncQueueControl.$o /* head.page */);
  const tailPage: bigint = asyncQueueControl.$m.getI64(asyncQueueControl.$o + 16 /* tail.page */);
  const occupied: bigint = BigInt.asIntN(64, headPage - tailPage);
  return occupied >= BigInt(max_notify_queue_pages);
}

/**
 * Advance the QueuePosition to the next entry, assuming that the current
 * entry is of length entryLength.  If we jump to a new page the function
 * returns true, else false.
 */
export function asyncQueueAdvance(position: QueuePosition, entryLength: number): boolean {
  let pageno: bigint = position.page;
  let offset: number = position.offset;
  let pageJump: boolean = false;
  // Move to the next writing position: First jump over what we have just
  // written or read.
  offset += entryLength;
  // In a second step check if another entry can possibly be written to the
  // page. If so, stay here, we have reached the next position. If not, then
  // we need to move on to the next page.
  if (offset + 20 > QUEUE_PAGESIZE) {
    pageno++;
    offset = 0;
    pageJump = true;
  }
  position.page = pageno;
  position.offset = offset;
  return pageJump;
}

/** Fill the AsyncQueueEntry at *qe with an outbound notification message. */
export function asyncQueueNotificationToEntry(n: Notification, qe: AsyncQueueEntry): void {
  const channellen: number = n.channel_len;
  const payloadlen: number = n.payload_len;
  let entryLength: number = 0;
  // The terminators are already included in AsyncQueueEntryEmptySize
  entryLength = AsyncQueueEntryEmptySize + payloadlen + channellen | 0;
  entryLength = alignDown(entryLength + 3, 4) | 0;
  qe.length = entryLength;
  qe.dboid = MyDatabaseId;
  qe.xid = GetCurrentTransactionId();
  qe.srcPid = MyProcPid;
  memcpy(qe.data, n.data, channellen + payloadlen + 2);
}

/**
 * Add pending notifications to the queue.
 *
 * We go page by page here, i.e. we stop once we have to go to a new page but
 * we will be called again and then fill that next page. If an entry does not
 * fit into the current page, we write a dummy entry with an InvalidOid as the
 * database OID in order to fill the page. So every page is always used up to
 * the last byte which simplifies reading the page later.
 *
 * We are passed the list cell (in pendingNotifies->events) containing the next
 * notification to write and return the first still-unwritten cell back.
 * Eventually we will return NULL indicating all is done.
 *
 * We are holding NotifyQueueLock already from the caller and grab
 * page specific SLRU bank lock locally in this function.
 */
export function asyncQueueAddEntries(nextNotify: ListCell): ListCell {
  let pageno: bigint = 0n;
  let offset: number = 0;
  let slotno: number = 0;
  let prevlock: LWLock = null;
  let queue_head = QueuePosition.alloc();
  // We work with a local copy of QUEUE_HEAD, which we write back to shared
  // memory upon exiting.  The reason for this is that if we have to advance
  // to a new page, SimpleLruZeroPage might fail (out of disk space, for
  // instance), and we must not advance QUEUE_HEAD if it does.  (Otherwise,
  // subsequent insertions would try to put entries into a page that slru.c
  // thinks doesn't exist yet.)  So, use a local position variable.  Note
  // that if we do fail, any already-inserted queue entries are forgotten;
  // this is okay, since they'd be useless anyway after our transaction
  // rolls back.
  setPlain(queue_head, asyncQueueControl, 16);
  // If this is the first write since the postmaster started, we need to
  // initialize the first page of the async SLRU.  Otherwise, the current
  // page should be initialized already, so just fetch it.
  pageno = queue_head.page;
  prevlock = SimpleLruGetBankLock(NotifySlruDesc, pageno);
  // We hold both NotifyQueueLock and SLRU bank lock during this operation
  LWLockAcquire(prevlock, LW_EXCLUSIVE);
  if (queue_head.page === 0n && queue_head.offset === 0) {
    slotno = SimpleLruZeroPage(NotifySlruDesc, pageno);
  } else {
    slotno = SimpleLruReadPage(NotifySlruDesc, pageno, true, queue_head);
  }
  // Note we mark the page dirty before writing in it
  NotifySlruDesc.shared.page_dirty[slotno] = true;
  const qe = AsyncQueueEntry.alloc();
  while (nextNotify !== null) {
    const n: Notification = nextNotify.ptr_value;
    // Construct a valid queue entry in local variable qe
    asyncQueueNotificationToEntry(n, qe);
    offset = queue_head.offset;
    // Check whether the entry really fits on the current page
    if (offset + qe.length <= QUEUE_PAGESIZE) {
      // OK, so advance nextNotify past this item
      nextNotify = lnext(pendingNotifies.events, nextNotify);
    } else {
      // Write a dummy entry to fill up the page. Actually readers will
      // only check dboid and since it won't match any reader's database
      // OID, they will ignore this entry and move on.
      qe.length = QUEUE_PAGESIZE - offset;
      qe.dboid = InvalidOid;
      qe.xid = InvalidTransactionId;
      qe.data$put(0, 0 /* \x0 */); // empty channel
      qe.data$put(1, 0 /* \x0 */); // empty payload
    }
    // Now copy qe into the shared buffer page
    memcpy(NotifySlruDesc.shared.page_buffer[slotno].$add(offset), qe, qe.length);
    // Advance queue_head appropriately, and detect if page is full
    if (asyncQueueAdvance(queue_head, qe.length)) {
      let lock: LWLock = null;
      pageno = queue_head.page;
      lock = SimpleLruGetBankLock(NotifySlruDesc, pageno);
      if (!samePtr(lock, prevlock)) {
        LWLockRelease(prevlock);
        LWLockAcquire(lock, LW_EXCLUSIVE);
        prevlock = lock;
      }
      // Page is full, so we're done here, but first fill the next page
      // with zeroes.  The reason to do this is to ensure that slru.c's
      // idea of the head page is always the same as ours, which avoids
      // boundary problems in SimpleLruTruncate.  The test in
      // asyncQueueIsFull() ensured that there is room to create this
      // page without overrunning the queue.
      slotno = SimpleLruZeroPage(NotifySlruDesc, queue_head.page);
      // If the new page address is a multiple of QUEUE_CLEANUP_DELAY,
      // set flag to remember that we should try to advance the tail
      // pointer (we don't want to actually do that right here).
      if (queue_head.page % 4n === 0n) {
        tryAdvanceTail = true;
      }
      // And exit the loop
      break;
    }
  }
  // Success, so update the global QUEUE_HEAD
  setPlain(asyncQueueControl, queue_head, 16);
  LWLockRelease(prevlock);
  return nextNotify;
}

/**
 * SQL function to return the fraction of the notification queue currently
 * occupied.
 */
export function pg_notification_queue_usage(fcinfo: FunctionCallInfoBaseData): Datum {
  let usage: number = 0;
  // Advance the queue tail so we don't report a too-large result
  asyncQueueAdvanceTail();
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_SHARED);
  usage = asyncQueueUsage();
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
  return Float8GetDatum(usage);
}

/**
 * Return the fraction of the queue that is currently occupied.
 *
 * The caller must hold NotifyQueueLock in (at least) shared mode.
 *
 * Note: we measure the distance to the logical tail page, not the physical
 * tail page.  In some sense that's wrong, but the relative position of the
 * physical tail is affected by details such as SLRU segment boundaries,
 * so that a result based on that is unpleasantly unstable.
 */
export function asyncQueueUsage(): number {
  const headPage: bigint = asyncQueueControl.$m.getI64(asyncQueueControl.$o /* head.page */);
  const tailPage: bigint = asyncQueueControl.$m.getI64(asyncQueueControl.$o + 16 /* tail.page */);
  const occupied: bigint = BigInt.asIntN(64, headPage - tailPage);
  if (occupied === 0n) {
    return 0; // fast exit for common case
  }
  return Number(occupied) / max_notify_queue_pages;
}

/**
 * Check whether the queue is at least half full, and emit a warning if so.
 *
 * This is unlikely given the size of the queue, but possible.
 * The warnings show up at most once every QUEUE_FULL_WARN_INTERVAL.
 *
 * Caller must hold exclusive NotifyQueueLock.
 */
export function asyncQueueFillWarning(): void {
  let fillDegree: number = 0;
  let t: TimestampTz = 0n;
  fillDegree = asyncQueueUsage();
  if (fillDegree < 0.5) {
    return;
  }
  t = GetCurrentTimestamp();
  if (TimestampDifferenceExceeds(asyncQueueControl.lastQueueFillWarn, t, QUEUE_FULL_WARN_INTERVAL)) {
    let min = setPlain(QueuePosition.alloc(), asyncQueueControl, 16);
    let minPid: number = InvalidPid;
    for (let i: ProcNumber = asyncQueueControl.firstListener; i !== -1; i = QueueBackendStatus.at(asyncQueueControl.backend, i).nextListener) {
      setPlain(min, asyncQueuePagePrecedes(min.page, QueueBackendStatus.at(asyncQueueControl.backend, i).pos.page) ? min : min.page !== QueueBackendStatus.at(asyncQueueControl.backend, i).pos.page ? QueueBackendStatus.at(asyncQueueControl.backend, i).pos : min.offset < QueueBackendStatus.at(asyncQueueControl.backend, i).pos.offset ? min : QueueBackendStatus.at(asyncQueueControl.backend, i).pos, 16);
      if (min.page === QueueBackendStatus.at(asyncQueueControl.backend, i).pos.page && min.offset === QueueBackendStatus.at(asyncQueueControl.backend, i).pos.offset) {
        minPid = QueueBackendStatus.at(asyncQueueControl.backend, i).pid;
      }
    }
    ereport(19, $c, 2222, 'asyncQueueFillWarning')?.(errmsg("NOTIFY queue is %.0f%% full", fillDegree * 100), minPid !== -1 ? errdetail("The server process with PID %d is among those with the oldest transactions.", minPid) : 0, minPid !== -1 ? errhint("The NOTIFY queue cannot be emptied until that process ends its current transaction.") : 0);
    asyncQueueControl.lastQueueFillWarn = t;
  }
}

/**
 * Send signals to listening backends.
 *
 * Normally we signal only backends that are interested in the notifies that
 * we just sent.  However, that will leave idle listeners falling further and
 * further behind.  Waken them anyway if they're far enough behind, so they'll
 * advance their queue position pointers, allowing the global tail to advance.
 *
 * Since we know the ProcNumber and the Pid the signaling is quite cheap.
 *
 * This is called during CommitTransaction(), so it's important for it
 * to have very low probability of failure.
 */
export function SignalBackends(): void {
  let count: number = 0;
  // Can't get here without PreCommit_Notify having made the global table
  // It should have set up these arrays, too
  // Identify backends that we need to signal.  We don't want to send
  // signals while holding the NotifyQueueLock, so this part just builds a
  // list of target PIDs in signalPids[] and signalProcnos[].
  count = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_EXCLUSIVE);
  // Scan each channel name that we notified in this transaction
  {
    let channel: Ptr = null;
    let channel__outerloop: Ptr = intPtr(1);
    for (; channel__outerloop; channel__outerloop = null) {
      for (let channel__state = { l: pendingNotifies.uniqueChannelNames, i: 0 } as ForEachState; channel__state.l !== null && channel__state.i < channel__state.l.length && (channel = ListCell.at(channel__state.l.elements, channel__state.i).ptr_value, true); channel__state.i++) {
        let entry: GlobalChannelEntry = null;
        let listeners: ListenerEntry = null;
        const key = GlobalChannelKey.alloc();
        GlobalChannelKeyInit(key, MyDatabaseId, channel);
        entry = GlobalChannelEntry.of(dshash_find(globalChannelTable, key, false));
        if (entry === null) {
          continue;
        }
        // nobody is listening
        listeners = ListenerEntry.of(dsa_get_address(globalChannelDSA, entry.listenersArray));
        // Identify listeners that now need waking, add them to arrays.
        //
        // Note that we signal listeners regardless of the state of their
        // removeOnAbort flags.  Hence a new listener that reached PreCommit,
        // but then failed before AtCommit_Notify, can receive a signal even
        // though it was never really listening.  This is okay because it will
        // not do anything in response to that signal.  If we did not do it
        // like this then a new listener might miss some messages due to the
        // direct-advance logic below.
        for (let j: number = 0; j < entry.numListeners; j++) {
          const i: ProcNumber = ListenerEntry.at(listeners, j).procNo;
          let pid: number = 0;
          if (QueueBackendStatus.at(asyncQueueControl.backend, i).wakeupPending) {
            continue;
          }
          // already signaled, no need to repeat
          pid = QueueBackendStatus.at(asyncQueueControl.backend, i).pid;
          let pos = QueuePosition.alloc();
          setPlain(pos, QueueBackendStatus.at(asyncQueueControl.backend, i).pos, 16);
          if (pos.page === asyncQueueControl.$m.getI64(asyncQueueControl.$o /* head.page */) && pos.offset === asyncQueueControl.$m.getI32(asyncQueueControl.$o + 8 /* head.offset */)) {
            continue;
          }
          // it's fully caught up already
          QueueBackendStatus.at(asyncQueueControl.backend, i).wakeupPending = true;
          signalPids[count] = pid;
          signalProcnos[count] = i;
          count++;
        }
        dshash_release_lock(globalChannelTable, entry);
      }
    }
  }
  // Scan all listeners.  Any that are not already pending wakeup must not
  // be interested in our notifications (else we'd have set their wakeup
  // flags above).  Check to see if we can directly advance their queue
  // pointers to save a wakeup.  Otherwise, if they are far behind, wake
  // them anyway so they will catch up.
  for (let i: ProcNumber = asyncQueueControl.firstListener; i !== -1; i = QueueBackendStatus.at(asyncQueueControl.backend, i).nextListener) {
    let pid: number = 0;
    if (QueueBackendStatus.at(asyncQueueControl.backend, i).wakeupPending) {
      continue;
    }
    // If it's currently advancing, we should not touch it
    if (QueueBackendStatus.at(asyncQueueControl.backend, i).isAdvancing) {
      continue;
    }
    pid = QueueBackendStatus.at(asyncQueueControl.backend, i).pid;
    let pos = QueuePosition.alloc();
    setPlain(pos, QueueBackendStatus.at(asyncQueueControl.backend, i).pos, 16);
    // We can directly advance the other backend's queue pointer if it's
    // not currently advancing (else there are race conditions), and its
    // current pointer is not behind queueHeadBeforeWrite (else we'd make
    // it miss some older messages), and we'd not be moving the pointer
    // backward.
    if (!(asyncQueuePagePrecedes(pos.page, queueHeadBeforeWrite.page) || pos.page === queueHeadBeforeWrite.page && pos.offset < queueHeadBeforeWrite.offset) && (asyncQueuePagePrecedes(pos.page, queueHeadAfterWrite.page) || pos.page === queueHeadAfterWrite.page && pos.offset < queueHeadAfterWrite.offset)) {
      // We can directly advance its pointer past what we wrote
      setPlain(QueueBackendStatus.at(asyncQueueControl.backend, i).pos, queueHeadAfterWrite, 16);
    } else if (asyncQueuePageDiff(asyncQueueControl.$m.getI64(asyncQueueControl.$o /* head.page */), pos.page) >= 4n) {
      // It's idle and far behind, so wake it up
      QueueBackendStatus.at(asyncQueueControl.backend, i).wakeupPending = true;
      signalPids[count] = pid;
      signalProcnos[count] = i;
      count++;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
  // Now send signals
  for (let i: number = 0; i < count; i++) {
    const pid: number = signalPids[i];
    // If we are signaling our own process, no need to involve the kernel;
    // just set the flag directly.
    if (pid === MyProcPid) {
      notifyInterruptPending = 1;
      continue;
    }
    // Note: assuming things aren't broken, a signal failure here could
    // only occur if the target backend exited since we released
    // NotifyQueueLock; which is unlikely but certainly possible. So we
    // just log a low-level debug message if it happens.
    if (SendProcSignal(pid, PROCSIG_NOTIFY_INTERRUPT, signalProcnos[i]) < 0) {
      elog(12, $c, 2392, 'SignalBackends')?.("could not signal backend with PID %d: %m", pid);
    }
  }
}

/**
 * AtAbort_Notify
 *
 * This is called at transaction abort.
 *
 * Revert any staged listen/unlisten changes and clean up transaction state.
 */
export function AtAbort_Notify(): void {
  // If we failed during asyncQueueReadAllNotifications(), clear our
  // isAdvancing flag, else SignalBackends() would never wake us again.
  // Since only our own process changes this flag, it is safe to check it
  // without the lock.
  if (amRegisteredListener && QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).isAdvancing) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_SHARED);
    QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).isAdvancing = false;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
  }
  // Revert any staged listen/unlisten changes
  ApplyPendingListenActions(false);
  // If we're no longer listening on anything, unregister
  if (amRegisteredListener && (localChannelTable === null || hash_get_num_entries(localChannelTable) === 0n)) {
    asyncQueueUnregister();
  }
  // And clean up
  ClearPendingActionsAndNotifies();
}

/**
 * AtSubCommit_Notify() --- Take care of subtransaction commit.
 *
 * Reassign all items in the pending lists to the parent transaction.
 */
export function AtSubCommit_Notify(): void {
  const my_level: number = GetCurrentTransactionNestLevel();
  // If there are actions at our nesting level, we must reparent them.
  if (pendingActions !== null && pendingActions.nestingLevel >= my_level) {
    if (pendingActions.upper === null || pendingActions.upper.nestingLevel < my_level - 1) {
      // nothing to merge; give the whole thing to the parent
      --pendingActions.nestingLevel;
    } else {
      const childPendingActions: ActionList = pendingActions;
      pendingActions = pendingActions.upper;
      // Mustn't try to eliminate duplicates here --- see queue_listen()
      pendingActions.actions = list_concat(pendingActions.actions, childPendingActions.actions);
      pfree(childPendingActions);
    }
  }
  // If there are notifies at our nesting level, we must reparent them.
  if (pendingNotifies !== null && pendingNotifies.nestingLevel >= my_level) {
    if (pendingNotifies.upper === null || pendingNotifies.upper.nestingLevel < my_level - 1) {
      // nothing to merge; give the whole thing to the parent
      --pendingNotifies.nestingLevel;
    } else {
      // Formerly, we didn't bother to eliminate duplicates here, but
      // now we must, else we fall foul of "Assert(!found)", either here
      // or during a later attempt to build the parent-level hashtable.
      const childPendingNotifies: NotificationList = pendingNotifies;
      let l: ListCell = null;
      pendingNotifies = pendingNotifies.upper;
      // Insert all the subxact's events into parent, except for dups
      for (let l__state = { l: childPendingNotifies.events, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const childn: Notification = l.ptr_value;
        if (!AsyncExistsPendingNotify(childn)) {
          AddEventToPendingNotifies(childn);
        }
      }
      pfree(childPendingNotifies);
    }
  }
}

/** AtSubAbort_Notify() --- Take care of subtransaction abort. */
export function AtSubAbort_Notify(): void {
  const my_level: number = GetCurrentTransactionNestLevel();
  // All we have to do is pop the stack --- the actions/notifies made in
  // this subxact are no longer interesting, and the space will be freed
  // when CurTransactionContext is recycled. We still have to free the
  // ActionList and NotificationList objects themselves, though, because
  // those are allocated in TopTransactionContext.
  //
  // Note that there might be no entries at all, or no entries for the
  // current subtransaction level, either because none were ever created, or
  // because we reentered this routine due to trouble during subxact abort.
  while (pendingActions !== null && pendingActions.nestingLevel >= my_level) {
    const childPendingActions: ActionList = pendingActions;
    pendingActions = pendingActions.upper;
    pfree(childPendingActions);
  }
  while (pendingNotifies !== null && pendingNotifies.nestingLevel >= my_level) {
    const childPendingNotifies: NotificationList = pendingNotifies;
    pendingNotifies = pendingNotifies.upper;
    pfree(childPendingNotifies);
  }
}

/**
 * HandleNotifyInterrupt
 *
 *   Signal handler portion of interrupt handling. Let the backend know
 *   that there's a pending notify interrupt. If we're currently reading
 *   from the client, this will interrupt the read and
 *   ProcessClientReadInterrupt() will call ProcessNotifyInterrupt().
 */
export function HandleNotifyInterrupt(): void {
  // Note: this is called by a SIGNAL HANDLER. You must be very wary what
  // you do here.
  // signal that work needs to be done
  notifyInterruptPending = 1;
  // latch will be set by procsignal_sigusr1_handler
}

/**
 * ProcessNotifyInterrupt
 *
 *   This is called if we see notifyInterruptPending set, just before
 *   transmitting ReadyForQuery at the end of a frontend command, and
 *   also if a notify signal occurs while reading from the frontend.
 *   HandleNotifyInterrupt() will cause the read to be interrupted
 *   via the process's latch, and this routine will get called.
 *   If we are truly idle (ie, *not* inside a transaction block),
 *   process the incoming notifies.
 *
 *   If "flush" is true, force any frontend messages out immediately.
 *   This can be false when being called at the end of a frontend command,
 *   since we'll flush after sending ReadyForQuery.
 */
export function ProcessNotifyInterrupt(flush: boolean): void {
  if (IsTransactionOrTransactionBlock()) {
    return; // not really idle
  }
  // Loop in case another signal arrives while sending messages
  while (notifyInterruptPending) {
    ProcessIncomingNotify(flush);
  }
}

/**
 * Read all pending notifications from the queue, and deliver appropriate
 * ones to my frontend.  Stop when we reach queue head or an uncommitted
 * notification.
 */
export function asyncQueueReadAllNotifications(): void {
  let snapshot: SnapshotData = null;
  // Fetch current state, indicate to others that we have woken up, and that
  // we are in process of advancing our position.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_SHARED);
  // Assert checks that we have a valid state entry
  QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).wakeupPending = false;
  let pos = QueuePosition.alloc();
  setPlain(pos, QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).pos, 16);
  let head = QueuePosition.alloc();
  setPlain(head, asyncQueueControl, 16);
  if (pos.page === head.page && pos.offset === head.offset) {
    // Nothing to do, we have read all notifications already.
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
    return;
  }
  QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).isAdvancing = true;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
  // Get snapshot we'll use to decide which xacts are still in progress.
  // This is trickier than it might seem, because of race conditions.
  // Consider the following example:
  //
  // Backend 1:           Backend 2:
  //
  // transaction starts
  // UPDATE foo SET ...;
  // NOTIFY foo;
  // commit starts
  // queue the notify message
  //                transaction starts
  //                LISTEN foo;  -- first LISTEN in session
  //                SELECT * FROM foo WHERE ...;
  // commit to clog
  //                commit starts
  //                add backend 2 to array of listeners
  //                advance to queue head (this code)
  //                commit to clog
  //
  // Transaction 2's SELECT has not seen the UPDATE's effects, since that
  // wasn't committed yet.  Ideally we'd ensure that client 2 would
  // eventually get transaction 1's notify message, but there's no way
  // to do that; until we're in the listener array, there's no guarantee
  // that the notify message doesn't get removed from the queue.
  //
  // Therefore the coding technique transaction 2 is using is unsafe:
  // applications must commit a LISTEN before inspecting database state,
  // if they want to ensure they will see notifications about subsequent
  // changes to that state.
  //
  // What we do guarantee is that we'll see all notifications from
  // transactions committing after the snapshot we take here.
  // BecomeRegisteredListener has already added us to the listener array,
  // so no not-yet-committed messages can be removed from the queue
  // before we see them.
  snapshot = RegisterSnapshot(GetLatestSnapshot());
  {
    // It is possible that we fail while trying to send a message to our
    // frontend (for example, because of encoding conversion failure).  If
    // that happens it is critical that we not try to send the same message
    // over and over again.  Therefore, we set ExitOnAnyError to upgrade any
    // ERRORs to FATAL, causing the client connection to be closed on error.
    //
    // We used to only skip over the offending message and try to soldier on,
    // but it was somewhat questionable to lose a notification and give the
    // client an ERROR instead.  A client application is not be prepared for
    // that and can't tell that a notification was missed.  It was also not
    // very useful in practice because notifications are often processed while
    // a connection is idle and reading a message from the client, and in that
    // state, any error is upgraded to FATAL anyway.  Closing the connection
    // is a clear signal to the application that it might have missed
    // notifications.
    const save_ExitOnAnyError: boolean = ExitOnAnyError;
    let reachedStop: boolean = false;
    set_ExitOnAnyError(true);
    do {
      // Process messages up to the stop position, end of page, or an
      // uncommitted message.
      //
      // Our stop position is what we found to be the head's position
      // when we entered this function. It might have changed already.
      // But if it has, we will receive (or have already received and
      // queued) another signal and come here again.
      //
      // We are not holding NotifyQueueLock here! The queue can only
      // extend beyond the head pointer (see above) and we leave our
      // backend's pointer where it is so nobody will truncate or
      // rewrite pages under us. Especially we don't want to hold a lock
      // while sending the notifications to the frontend.
      reachedStop = asyncQueueProcessPageEntries(pos, setPlain(QueuePosition.alloc(), head, 16), snapshot);
    } while (!reachedStop);
    // Update shared state
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_SHARED);
    setPlain(QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).pos, pos, 16);
    QueueBackendStatus.at(asyncQueueControl.backend, MyProcNumber).isAdvancing = false;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
    set_ExitOnAnyError(save_ExitOnAnyError);
  }
  // Done with snapshot
  UnregisterSnapshot(snapshot);
}

/**
 * Fetch notifications from the shared queue, beginning at position current,
 * and deliver relevant ones to my frontend.
 *
 * The function returns true once we have reached the stop position or an
 * uncommitted notification, and false if we have finished with the page.
 * In other words: once it returns true there is no need to look further.
 * The QueuePosition *current is advanced past all processed messages.
 */
export function asyncQueueProcessPageEntries(current: QueuePosition, stop: QueuePosition, snapshot: SnapshotData): boolean {
  const curpage: bigint = current.page;
  let slotno: number = 0;
  let page_buffer: Ptr = null;
  let reachedStop: boolean = false;
  let reachedEndOfPage: boolean = false;
  // We copy the entries into a local buffer to avoid holding the SLRU lock
  // while we transmit them to our frontend.  The local buffer must be
  // adequately aligned.
  const local_buf = newBytes(8192);
  let local_buf_end$: Mem = memOf(local_buf), local_buf_end = offOf(local_buf);
  slotno = SimpleLruReadPage_ReadOnly(NotifySlruDesc, curpage, current);
  page_buffer = NotifySlruDesc.shared.page_buffer[slotno];
  do {
    const thisentry = setPlain(QueuePosition.alloc(), current, 16);
    let qe: AsyncQueueEntry = null;
    if (thisentry.page === stop.page && thisentry.offset === stop.offset) {
      break;
    }
    qe = AsyncQueueEntry.from(page_buffer, thisentry.offset);
    // Advance *current over this message, possibly to the next page. As
    // noted in the comments for asyncQueueReadAllNotifications, we must
    // do this before possibly failing while processing the message.
    reachedEndOfPage = asyncQueueAdvance(current, qe.length);
    // Ignore messages destined for other databases
    if (qe.dboid === MyDatabaseId) {
      if (XidInMVCCSnapshot(qe.xid, snapshot)) {
        // The source transaction is still in progress, so we can't
        // process this message yet.  Break out of the loop, but first
        // back up *current so we will reprocess the message next
        // time.  (Note: it is unlikely but not impossible for
        // TransactionIdDidCommit to fail, so we can't really avoid
        // this advance-then-back-up behavior when dealing with an
        // uncommitted message.)
        //
        // Note that we must test XidInMVCCSnapshot before we test
        // TransactionIdDidCommit, else we might return a message from
        // a transaction that is not yet visible to snapshots; compare
        // the comments at the head of heapam_visibility.c.
        //
        // Also, while our own xact won't be listed in the snapshot,
        // we need not check for TransactionIdIsCurrentTransactionId
        // because our transaction cannot (yet) have queued any
        // messages.
        setPlain(current, thisentry, 16);
        reachedStop = true;
        break;
      }
      // Quick check for the case that we're not listening on any
      // channels, before calling TransactionIdDidCommit().  This makes
      // that case a little faster, but more importantly, it ensures
      // that if there's a bad entry in the queue for which
      // TransactionIdDidCommit() fails for some reason, we can skip
      // over it on the first LISTEN in a session, and not get stuck on
      // it indefinitely.  (This is a little trickier than it looks: it
      // works because BecomeRegisteredListener runs this code before we
      // have made the first entry in localChannelTable.)
      if (localChannelTable === null || hash_get_num_entries(localChannelTable) === 0n) {
        continue;
      }
      if (TransactionIdDidCommit(qe.xid)) {
        memcpy(ptrTo(local_buf_end$, local_buf_end), qe, qe.length);
        local_buf_end += qe.length;
      }
      // The source transaction aborted or crashed, so we just
      // ignore its notifications.
    }
    // Loop back if we're not at end of page
  } while (!reachedEndOfPage);
  // Release lock that we got from SimpleLruReadPage_ReadOnly()
  LWLockRelease(SimpleLruGetBankLock(NotifySlruDesc, curpage));
  // Now that we have let go of the SLRU bank lock, send the notifications
  // to our backend
  for (let p$: Mem = memOf(local_buf), p = offOf(local_buf); p < local_buf_end; ) {
    const qe: AsyncQueueEntry = AsyncQueueEntry.of(ptrTo(p$, p));
    // qe->data is the null-terminated channel name
    const channel: Ptr = qe.data;
    if (IsListeningOn(channel)) {
      // payload follows channel name
      const payload: Ptr = qe.data.$add(strlen(channel) + 1);
      NotifyMyFrontEnd(channel, payload, qe.srcPid);
    }
    p += qe.length;
  }
  if (current.page === stop.page && current.offset === stop.offset) {
    reachedStop = true;
  }
  return reachedStop;
}

/**
 * Advance the shared queue tail variable to the minimum of all the
 * per-backend tail pointers.  Truncate pg_notify space if possible.
 *
 * This is (usually) called during CommitTransaction(), so it's important for
 * it to have very low probability of failure.
 */
export function asyncQueueAdvanceTail(): void {
  let oldtailpage: bigint = 0n;
  let newtailpage: bigint = 0n;
  let boundary: bigint = 0n;
  // Restrict task to one backend per cluster; see SimpleLruTruncate().
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 47).lock, LW_EXCLUSIVE);
  // Compute the new tail.  Pre-v13, it's essential that QUEUE_TAIL be exact
  // (ie, exactly match at least one backend's queue position), so it must
  // be updated atomically with the actual computation.  Since v13, we could
  // get away with not doing it like that, but it seems prudent to keep it
  // so.
  //
  // Also, because incoming backends will scan forward from QUEUE_TAIL, that
  // must be advanced before we can truncate any data.  Thus, QUEUE_TAIL is
  // the logical tail, while QUEUE_STOP_PAGE is the physical tail, or oldest
  // un-truncated page.  When QUEUE_STOP_PAGE != QUEUE_POS_PAGE(QUEUE_TAIL),
  // there are pages we can truncate but haven't yet finished doing so.
  //
  // For concurrency's sake, we don't want to hold NotifyQueueLock while
  // performing SimpleLruTruncate.  This is OK because no backend will try
  // to access the pages we are in the midst of truncating.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_EXCLUSIVE);
  let min = QueuePosition.alloc();
  setPlain(min, asyncQueueControl, 16);
  for (let i: ProcNumber = asyncQueueControl.firstListener; i !== -1; i = QueueBackendStatus.at(asyncQueueControl.backend, i).nextListener) {
    setPlain(min, asyncQueuePagePrecedes(min.page, QueueBackendStatus.at(asyncQueueControl.backend, i).pos.page) ? min : min.page !== QueueBackendStatus.at(asyncQueueControl.backend, i).pos.page ? QueueBackendStatus.at(asyncQueueControl.backend, i).pos : min.offset < QueueBackendStatus.at(asyncQueueControl.backend, i).pos.offset ? min : QueueBackendStatus.at(asyncQueueControl.backend, i).pos, 16);
  }
  setPlain(asyncQueueControl.tail, min, 16);
  oldtailpage = asyncQueueControl.stopPage;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
  // We can truncate something if the global tail advanced across an SLRU
  // segment boundary.
  //
  // XXX it might be better to truncate only once every several segments, to
  // reduce the number of directory scans.
  newtailpage = min.page;
  boundary = BigInt.asIntN(64, newtailpage - newtailpage % 32n);
  if (asyncQueuePagePrecedes(oldtailpage, boundary)) {
    // SimpleLruTruncate() will ask for SLRU bank locks but will also
    // release the lock again.
    SimpleLruTruncate(NotifySlruDesc, newtailpage);
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_EXCLUSIVE);
    asyncQueueControl.stopPage = newtailpage;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 47).lock);
}

/**
 * AsyncNotifyFreezeXids
 *
 * Prepare the async notification queue for CLOG truncation by freezing
 * transaction IDs that are about to become inaccessible.
 *
 * This function is called by VACUUM before advancing datfrozenxid. It scans
 * the notification queue and replaces XIDs that would become inaccessible
 * after CLOG truncation with special markers:
 * - Committed transactions are set to FrozenTransactionId
 * - Aborted/crashed transactions are set to InvalidTransactionId
 *
 * Only XIDs < newFrozenXid are processed, as those are the ones whose CLOG
 * pages will be truncated. If XID < newFrozenXid, it cannot still be running
 * (or it would have held back newFrozenXid through ProcArray).
 * Therefore, if TransactionIdDidCommit returns false, we know the transaction
 * either aborted explicitly or crashed, and we can safely mark it invalid.
 */
export function AsyncNotifyFreezeXids(newFrozenXid: TransactionId): void {
  let curpage: bigint = -1n;
  let slotno: number = -1;
  let page_buffer: Ptr = null;
  let page_dirty: boolean = false;
  // Acquire locks in the correct order to avoid deadlocks. As per the
  // locking protocol: NotifyQueueTailLock, then NotifyQueueLock, then SLRU
  // bank locks.
  //
  // We only need SHARED mode since we're just reading the head/tail
  // positions, not modifying them.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 47).lock, LW_SHARED);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 27).lock, LW_SHARED);
  let pos = QueuePosition.alloc();
  setPlain(pos, asyncQueueControl.tail, 16);
  let head = QueuePosition.alloc();
  setPlain(head, asyncQueueControl, 16);
  // Release NotifyQueueLock early, we only needed to read the positions
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 27).lock);
  // Scan the queue from tail to head, freezing XIDs as needed. We hold
  // NotifyQueueTailLock throughout to ensure the tail doesn't move while
  // we're working.
  while (!(pos.page === head.page && pos.offset === head.offset)) {
    let qe: AsyncQueueEntry = null;
    let xid: TransactionId = 0;
    const pageno: bigint = pos.page;
    const offset: number = pos.offset;
    // If we need a different page, release old lock and get new one
    if (pageno !== curpage) {
      let lock: LWLock = null;
      // Release previous page if any
      if (slotno >= 0) {
        if (page_dirty) {
          NotifySlruDesc.shared.page_dirty[slotno] = true;
          page_dirty = false;
        }
        LWLockRelease(SimpleLruGetBankLock(NotifySlruDesc, curpage));
      }
      lock = SimpleLruGetBankLock(NotifySlruDesc, pageno);
      LWLockAcquire(lock, LW_EXCLUSIVE);
      slotno = SimpleLruReadPage(NotifySlruDesc, pageno, true, pos);
      page_buffer = NotifySlruDesc.shared.page_buffer[slotno];
      curpage = pageno;
    }
    qe = AsyncQueueEntry.from(page_buffer, offset);
    xid = qe.xid;
    if (xid >= 3 && TransactionIdPrecedes(xid, newFrozenXid)) {
      if (TransactionIdDidCommit(xid)) {
        qe.xid = FrozenTransactionId;
        page_dirty = true;
      } else {
        qe.xid = InvalidTransactionId;
        page_dirty = true;
      }
    }
    // Advance to next entry
    asyncQueueAdvance(pos, qe.length);
  }
  // Release final page lock if we acquired one
  if (slotno >= 0) {
    if (page_dirty) {
      NotifySlruDesc.shared.page_dirty[slotno] = true;
    }
    LWLockRelease(SimpleLruGetBankLock(NotifySlruDesc, curpage));
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 47).lock);
}

/**
 * ProcessIncomingNotify
 *
 *   Scan the queue for arriving notifications and report them to the front
 *   end.  The notifications might be from other sessions, or our own;
 *   there's no need to distinguish here.
 *
 *   If "flush" is true, force any frontend messages out immediately.
 *
 *   NOTE: since we are outside any transaction, we must create our own.
 */
export function ProcessIncomingNotify(flush: boolean): void {
  // We *must* reset the flag
  notifyInterruptPending = 0;
  // Do nothing else if we aren't actively listening
  if (localChannelTable === null || hash_get_num_entries(localChannelTable) === 0n) {
    return;
  }
  if (Trace_notify) {
    elog(14, $c, 3065, 'ProcessIncomingNotify')?.("ProcessIncomingNotify");
  }
  set_ps_display($("notify interrupt"));
  // We must run asyncQueueReadAllNotifications inside a transaction, else
  // bad things happen if it gets an error.
  StartTransactionCommand();
  asyncQueueReadAllNotifications();
  CommitTransactionCommand();
  // If this isn't an end-of-command case, we must flush the notify messages
  // to ensure frontend gets them promptly.
  if (flush) {
    PqCommMethods.flush();
  }
  set_ps_display($("idle"));
  if (Trace_notify) {
    elog(14, $c, 3089, 'ProcessIncomingNotify')?.("ProcessIncomingNotify: done");
  }
}

/** Send NOTIFY message to my front end. */
export function NotifyMyFrontEnd(channel: Ptr, payload: Ptr, srcPid: number): void {
  if (whereToSendOutput === DestRemote) {
    const buf = new StringInfoData();
    pq_beginmessage(buf, PqMsg_NotificationResponse);
    pq_sendint32(buf, srcPid >>> 0);
    pq_sendstring(buf, channel);
    pq_sendstring(buf, payload);
    pq_endmessage(buf);
    // NOTE: we do not do pq_flush() here.  Some level of caller will
    // handle it later, allowing this message to be combined into a packet
    // with other ones.
  } else {
    elog(17, $c, 3115, 'NotifyMyFrontEnd')?.("NOTIFY for \"%s\" payload \"%s\"", channel, payload);
  }
}

/** Does pendingNotifies include a match for the given event? */
export function AsyncExistsPendingNotify(n_in: Notification): boolean {
  const n = [n_in];
  if (pendingNotifies === null) {
    return false;
  }
  if (pendingNotifies.hashtab !== null) {
    // Use the hash table to probe for a match
    if (hash_search(pendingNotifies.hashtab, n, HASH_FIND, null)) {
      return true;
    }
  } else {
    // Must scan the event list
    let l: ListCell = null;
    for (let l__state = { l: pendingNotifies.events, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const oldn: Notification = l.ptr_value;
      if (n[0].channel_len === oldn.channel_len && n[0].payload_len === oldn.payload_len && memcmp(n[0].data, oldn.data, n[0].channel_len + n[0].payload_len + 2) === 0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Add a notification event to a pre-existing pendingNotifies list.
 *
 * Because pendingNotifies->events is already nonempty, this works
 * correctly no matter what CurrentMemoryContext is.
 */
export function AddEventToPendingNotifies(n_in: Notification): void {
  const n = [n_in];
  // Create the hash tables if it's time to
  if (list_length(pendingNotifies.events) >= MIN_HASHABLE_NOTIFIES && pendingNotifies.hashtab === null) {
    let l: ListCell = null;
    const hash_ctl = new HASHCTL();
    // Create the hash table
    hash_ctl.keysize = 8;
    hash_ctl.entrysize = NotificationHash.$size, hash_ctl.$entry = NotificationHash;
    hash_ctl.hash = notification_hash;
    hash_ctl.match = notification_match;
    hash_ctl.hcxt = CurTransactionContext;
    pendingNotifies.hashtab = hash_create($("Pending Notifies"), 256n, hash_ctl, HASH_ELEM | HASH_FUNCTION | HASH_COMPARE | HASH_CONTEXT);
    // Create the unique channel name table
    hash_ctl.keysize = NAMEDATALEN;
    hash_ctl.entrysize = ChannelName.$size, hash_ctl.$entry = ChannelName;
    hash_ctl.hcxt = CurTransactionContext;
    pendingNotifies.uniqueChannelHash = hash_create($("Pending Notify Channel Names"), 64n, hash_ctl, HASH_ELEM | HASH_STRINGS | HASH_CONTEXT);
    // Insert all the already-existing events
    for (let l__state = { l: pendingNotifies.events, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const oldn = [l.ptr_value];
      const channel: Ptr = oldn[0].data;
      const found = [false];
      hash_search(pendingNotifies.hashtab, oldn, HASH_ENTER, found);
      // Add channel name to uniqueChannelHash; might be there already
      hash_search(pendingNotifies.uniqueChannelHash, channel, HASH_ENTER, null);
    }
  }
  // Add new event to the list, in order
  pendingNotifies.events = lappend(pendingNotifies.events, n[0]);
  // Add event to the hash tables if needed
  if (pendingNotifies.hashtab !== null) {
    const channel: Ptr = n[0].data;
    const found = [false];
    hash_search(pendingNotifies.hashtab, n, HASH_ENTER, found);
    // Add channel name to uniqueChannelHash; might be there already
    hash_search(pendingNotifies.uniqueChannelHash, channel, HASH_ENTER, null);
  }
}

/**
 * notification_hash: hash function for notification hash table
 *
 * The hash "keys" are pointers to Notification structs.
 */
export function notification_hash(key: any, keysize: number): number {
  const k: Notification = key[0];
  // We don't bother to include the payload's trailing null in the hash
  return DatumGetUInt32(hash_any(k.data, k.channel_len + k.payload_len + 1));
}

/** notification_match: match function to use with notification_hash */
export function notification_match(key1: any, key2: any, keysize: number): number {
  const k1: Notification = key1[0];
  const k2: Notification = key2[0];
  if (k1.channel_len === k2.channel_len && k1.payload_len === k2.payload_len && memcmp(k1.data, k2.data, k1.channel_len + k1.payload_len + 2) === 0) {
    return 0; // equal
  }
  return 1; // not equal
}

/** Clear the pendingActions and pendingNotifies lists. */
export function ClearPendingActionsAndNotifies(): void {
  // Everything's allocated in either TopTransactionContext or the context
  // for the subtransaction to which it corresponds.  So, there's nothing to
  // do here except reset the pointers; the space will be reclaimed when the
  // contexts are deleted.
  pendingActions = null;
  pendingNotifies = null;
  // Also clear pendingListenActions, which is derived from pendingActions
  pendingListenActions = null;
}

/** GUC check_hook for notify_buffers */
export function check_notify_buffers(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  return check_slru_buffers($("notify_buffers"), newval);
}
