// multixact.c
//   PostgreSQL multi-transaction-log manager
//
// The pg_multixact manager is a pg_xact-like manager that stores an array of
// MultiXactMember for each MultiXactId.  It is a fundamental part of the
// shared-row-lock implementation.  Each MultiXactMember is comprised of a
// TransactionId and a set of flag bits.  The name is a bit historical:
// originally, a MultiXactId consisted of more than one TransactionId (except
// in rare corner cases), hence "multi".  Nowadays, however, it's perfectly
// legitimate to have MultiXactIds that only include a single Xid.
//
// The meaning of the flag bits is opaque to this module, but they are mostly
// used in heapam.c to identify lock modes that each of the member transactions
// is holding on any given tuple.  This module just contains support to store
// and retrieve the arrays.
//
// We use two SLRU areas, one for storing the offsets at which the data
// starts for each MultiXactId in the other one.  This trick allows us to
// store variable length arrays of TransactionIds.  (We could alternatively
// use one area containing counts and TransactionIds, with valid MultiXactId
// values pointing at slots containing counts; but that way seems less robust
// since it would get completely confused if someone inquired about a bogus
// MultiXactId that pointed to an intermediate slot containing an XID.)
//
// XLOG interactions: this module generates a record whenever a new OFFSETs or
// MEMBERs page is initialized to zeroes, as well as an
// XLOG_MULTIXACT_CREATE_ID record whenever a new MultiXactId is defined.
// This module ignores the WAL rule "write xlog before data," because it
// suffices that actions recording a MultiXactId in a heap xmax do follow that
// rule.  The only way for the MXID to be referenced from any data page is for
// heap_lock_tuple() or heap_update() to have put it there, and each generates
// an XLOG record that must follow ours.  The normal LSN interlock between the
// data page and that XLOG record will ensure that our XLOG record reaches
// disk first.  If the SLRU members/offsets data reaches disk sooner than the
// XLOG records, we do not care; after recovery, no xmax will refer to it.  On
// the flip side, to ensure that all referenced entries _do_ reach disk, this
// module's XLOG records completely rebuild the data entered since the last
// checkpoint.  We flush and sync all dirty OFFSETs and MEMBERs pages to disk
// before each checkpoint is considered complete.
//
// Like clog.c, and unlike subtrans.c, we have to preserve state across
// crashes and ensure that MXID and offset numbering increases monotonically
// across a crash.  We do this in the same way as it's done for transaction
// IDs: the WAL record is guaranteed to contain evidence of every MXID we
// could need to worry about, and we just make sure that at the end of
// replay, the next-MXID and next-offset counters are at least as large as
// anything we saw during replay.
//
// We are able to remove segments no longer necessary by carefully tracking
// each table's used values: during vacuum, any multixact older than a certain
// value is removed; the cutoff value is stored in pg_class.  The minimum value
// across all tables in each database is stored in pg_database, and the global
// minimum across all databases is part of pg_control and is kept in shared
// memory.  Whenever that minimum is advanced, the SLRUs are truncated.
//
// When new multixactid values are to be created, care is taken that the
// counter does not fall within the wraparound horizon considering the global
// minimum value.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/multixact.c
import { SimpleLruDoesPhysicalPageExist, SimpleLruReadPage, SimpleLruReadPage_ReadOnly, SimpleLruRequestWithOpts, SimpleLruTruncate, SimpleLruWriteAll, SimpleLruZeroAndWritePage, SimpleLruZeroPage, SlruSyncFileTag, check_slru_buffers } from './slru.ts';
import { TransactionIdDidCommit } from './transam.ts';
import { RegisterTwoPhaseRecord, TwoPhaseGetDummyProcNumber, max_prepared_xacts } from './twophase.ts';
import { AdvanceNextFullTransactionIdPastXid } from './varsup.ts';
import { IsTransactionState, TransactionIdIsCurrentTransactionId } from './xact.ts';
import { RecoveryInProgress, XLogFlush } from './xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData, XLogSimpleInsertInt64 } from './xloginsert.ts';
import { autovacuum_multixact_freeze_max_age } from '../../postmaster/autovacuum.ts';
import { SendPostmasterSignal } from '../../storage/ipc/pmsignal.ts';
import { TransactionIdIsInProgress } from '../../storage/ipc/procarray.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { MyProc } from '../../storage/lmgr/proc.ts';
import { get_database_name } from '../../utils/cache/lsyscache.ts';
import { errcode, errdetail, errhint, errmsg, errmsg_internal, errmsg_plural } from '../../utils/error/elog.ts';
import { CritSectionCount, IsUnderPostmaster, MaxBackends, MyProcNumber, multixact_member_buffers, multixact_offset_buffers, set_CritSectionCount } from '../../utils/init/globals.ts';
import { InjectionPointCached, InjectionPointLoad } from '../../utils/misc/injection_point.ts';
import { MemoryContextStrdup, TopMemoryContext, TopTransactionContext, add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { appendStringInfo, appendStringInfoChar, initStringInfo } from '../../../common/stringinfo.ts';
import { FirstMultiXactId, InvalidMultiXactId, MaxMultiXactId, MultiXactMember, MultiXactStatusForKeyShare, MultiXactStatusForNoKeyUpdate, MultiXactStatusForShare, MultiXactStatusForUpdate, MultiXactStatusNoKeyUpdate, MultiXactStatusUpdate, SizeOfMultiXactCreate, SizeOfMultiXactTruncate, XLOG_MULTIXACT_CREATE_ID, XLOG_MULTIXACT_TRUNCATE_ID, XLOG_MULTIXACT_ZERO_MEM_PAGE, XLOG_MULTIXACT_ZERO_OFF_PAGE, xl_multixact_create, xl_multixact_truncate } from '../../../include/access/multixact.ts';
import { MultiXactIdPrecedes, MultiXactIdPrecedesOrEquals } from '../../../include/access/multixact.inline.ts';
import { MULTIXACT_MEMBERS_PER_PAGE, MULTIXACT_OFFSETS_PER_PAGE, MXACT_MEMBER_BITS_PER_XACT, MXACT_MEMBER_XACT_BITMASK } from '../../../include/access/multixact_internal.ts';
import { MXOffsetToFlagsBitShift, MXOffsetToFlagsOffset, MXOffsetToMemberOffset, MXOffsetToMemberPage, MXOffsetToMemberSegment, MultiXactIdToOffsetEntry, MultiXactIdToOffsetPage, MultiXactIdToOffsetSegment } from '../../../include/access/multixact_internal.inline.ts';
import { RM_MULTIXACT_ID } from '../../../include/access/rmgr.ts';
import { SlruDesc, SlruOpts } from '../../../include/access/slru.ts';
import { SimpleLruGetBankLock } from '../../../include/access/slru.inline.ts';
import { FullTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { TWOPHASE_RM_MULTIXACT_ID } from '../../../include/access/twophase_rmgr.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { dclist_head, dlist_iter, dlist_node } from '../../../include/lib/ilist.ts';
import { dclist_count, dclist_delete_from, dclist_init, dclist_move_head, dclist_push_head, dclist_tail_node } from '../../../include/lib/ilist.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { LWLockPadded, LWTRANCHE_MULTIXACTMEMBER_BUFFER, LWTRANCHE_MULTIXACTMEMBER_SLRU, LWTRANCHE_MULTIXACTOFFSET_BUFFER, LWTRANCHE_MULTIXACTOFFSET_SLRU, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { PMSIGNAL_START_AUTOVAC_LAUNCHER } from '../../../include/storage/pmsignal.ts';
import { DELAY_CHKPT_START } from '../../../include/storage/proc.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { SYNC_HANDLER_MULTIXACT_MEMBER, SYNC_HANDLER_MULTIXACT_OFFSET } from '../../../include/storage/sync.ts';
import { INT32_MAX } from '../../../include/system.ts';
import { pg_atomic_write_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocOf, allocator, arrAt, arrIn, asArr, asView, containerOf, elemAt, fill, fillAs, globalRef, memcmp, memcpy, owned, peek, reserve, reserved, samePtr, scalarBox, setArr, setPlain, signed64, struct, subArr, typed, viewRef } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { testing } from '../../../runtime/testing.ts';
import type { MultiXactStatus } from '../../../include/access/multixact.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { MultiXactId, MultiXactOffset, TransactionId } from '../../../include/c.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LWLock } from '../../../include/storage/lwlock.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { FileTag } from '../../../include/storage/sync.ts';
import type { GucSource } from '../../../include/utils/guc.ts';

export const MAX_CACHE_ENTRIES = 256;
export const MULTIXACT_MEMBER_LOW_THRESHOLD = 2000000000;
export const MULTIXACT_MEMBER_HIGH_THRESHOLD = 4000000000;

/**
 * MultiXact state shared across all backends.  All this state is protected
 * by MultiXactGenLock.  (We also use SLRU bank's lock of MultiXactOffset and
 * MultiXactMember to guard accesses to the two sets of SLRU buffers.  For
 * concurrency's sake, we avoid holding more than one of these locks at a
 * time.)
 */
export class MultiXactStateData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get nextMXact(): MultiXactId { return this.$m.getU32(this.$o); }
  set nextMXact(v: MultiXactId) { this.$m.setU32(this.$o, v); }
  get nextOffset(): MultiXactOffset { return this.$m.getUn64(this.$o + 8); }
  set nextOffset(v: MultiXactOffset) { this.$m.setUn64(this.$o + 8, v); }
  get finishedStartup(): boolean { return this.$m.getBool(this.$o + 16); }
  set finishedStartup(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  get oldestMultiXactId(): MultiXactId { return this.$m.getU32(this.$o + 20); }
  set oldestMultiXactId(v: MultiXactId) { this.$m.setU32(this.$o + 20, v); }
  get oldestMultiXactDB(): Oid { return this.$m.getU32(this.$o + 24); }
  set oldestMultiXactDB(v: Oid) { this.$m.setU32(this.$o + 24, v); }
  get oldestOffset(): MultiXactOffset { return this.$m.getUn64(this.$o + 32); }
  set oldestOffset(v: MultiXactOffset) { this.$m.setUn64(this.$o + 32, v); }
  get multiVacLimit(): MultiXactId { return this.$m.getU32(this.$o + 40); }
  set multiVacLimit(v: MultiXactId) { this.$m.setU32(this.$o + 40, v); }
  get multiWarnLimit(): MultiXactId { return this.$m.getU32(this.$o + 44); }
  set multiWarnLimit(v: MultiXactId) { this.$m.setU32(this.$o + 44, v); }
  get multiStopLimit(): MultiXactId { return this.$m.getU32(this.$o + 48); }
  set multiStopLimit(v: MultiXactId) { this.$m.setU32(this.$o + 48, v); }
  get multiWrapLimit(): MultiXactId { return this.$m.getU32(this.$o + 52); }
  set multiWrapLimit(v: MultiXactId) { this.$m.setU32(this.$o + 52, v); }
  perBackendXactIds$at(i: number): MultiXactId { return this.$m.getU32(this.$o + 56 + i * 4); }
  perBackendXactIds$put(i: number, v: MultiXactId): MultiXactId { this.$m.setU32(this.$o + 56 + i * 4, v); return v; }
  get perBackendXactIds(): Arr<MultiXactId> { return arrIn(this.$m, this.$o + 56, "u32", -1) as any; }
  set perBackendXactIds(v: Arr<MultiXactId>) { setArr(this.perBackendXactIds, v, -1); }
  static of(p: any): MultiXactStateData { return p === null || p.constructor === MultiXactStateData ? p : p.$m !== undefined ? new MultiXactStateData(p.$m, p.$o) : asView(MultiXactStateData, p); }
  static at(p: Ptr, i: number): MultiXactStateData { return new MultiXactStateData(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): MultiXactStateData { return new MultiXactStateData(p.$m, p.$o + n); }
  static alloc(n: number = 56): MultiXactStateData { const o = reserve(n); return new MultiXactStateData(reserved, o); }
  static palloc(n: number = 56): MultiXactStateData { const o = allocator.take(allocator.current(), n); return new MultiXactStateData(reserved, o); }
  static $size = 56;
}

/**
 * Definitions for the backend-local MultiXactId cache.
 *
 * We use this cache to store known MultiXacts, so we don't need to go to
 * SLRU areas every time.
 *
 * The cache lasts for the duration of a single transaction, the rationale
 * for this being that most entries will contain our own TransactionId and
 * so they will be uninteresting by the time our next transaction starts.
 * (XXX not clear that this is correct --- other members of the MultiXact
 * could hang around longer than we did.  However, it's not clear what a
 * better policy for flushing old cache entries would be.)  FIXME actually
 * this is plain wrong now that multixact's may contain update Xids.
 *
 * We allocate the cache entries in a memory context that is deleted at
 * transaction end, so we don't need to do retail freeing of entries.
 */
export class mXactCacheEnt extends Struct {
  multi: MultiXactId = 0;
  nmembers: number = 0;
  node: dlist_node = owned(new dlist_node(), this);
  members: MultiXactMember = null;
  $copy(s: any): void { this.multi = s.multi; this.nmembers = s.nmembers; this.node.$set(s.node); }
  $clear(): void { this.multi = 0; this.nmembers = 0; this.node.$zero(); }
  static at(p: mXactCacheEnt, i: number): mXactCacheEnt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["multi", 0, "u32", 0], ["nmembers", 4, "i32", 0], ["node", 8, "obj", 0, () => dlist_node], ["members", 24, "mem[]", -1, () => MultiXactMember]];
}

/** opaque_data type for MultiXactMemberIoErrorDetail */
export class MultiXactMemberSlruReadContext extends Struct {
  multi: MultiXactId = 0;
  offset: MultiXactOffset = 0;
  $copy(s: any): void { this.multi = s.multi; this.offset = s.offset; }
  $clear(): void { this.multi = 0; this.offset = 0; }
  static at(p: MultiXactMemberSlruReadContext, i: number): MultiXactMemberSlruReadContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["multi", 0, "u32", 0], ["offset", 8, "un64", 0]];
}

/** For error reports. */
const $c = 'multixact.c';

/**
 * Thresholds used to keep members disk usage in check when multixids have a
 * lot of members.  When MULTIXACT_MEMBER_LOW_THRESHOLD is reached, vacuum
 * starts freezing multixids more aggressively, even if the normal multixid
 * age limits haven't been reached yet.
 */
export function NextMultiXactId(multi: MultiXactId): MultiXactId {
  return multi === MaxMultiXactId ? FirstMultiXactId : (multi + 1) >>> 0;
}

export function PreviousMultiXactId(multi: MultiXactId): MultiXactId {
  return multi === FirstMultiXactId ? MaxMultiXactId : (multi - 1) >>> 0;
}

// Links to shared-memory data structures for MultiXact control
export const MultiXactOffsetSlruDesc: SlruDesc = new SlruDesc();
export const MultiXactMemberSlruDesc: SlruDesc = new SlruDesc();

// MultiXact state shared across all backends.  All this state is protected
// by MultiXactGenLock.  (We also use SLRU bank's lock of MultiXactOffset and
// MultiXactMember to guard accesses to the two sets of SLRU buffers.  For
// concurrency's sake, we avoid holding more than one of these locks at a
// time.)
// next-to-be-assigned MultiXactId
// next-to-be-assigned offset
// Have we completed multixact startup?
// Oldest multixact that is still potentially referenced by a relation.
// Anything older than this should not be consulted.  These values are
// updated by vacuum.
// Oldest multixact offset that is potentially referenced by a multixact
// referenced by a relation.
// support for anti-wraparound measures
// Per-backend data starts here.  We have two arrays stored in the area
// immediately following the MultiXactStateData struct:
//
// OldestMemberMXactId[k] is the oldest MultiXactId each backend's current
// transaction(s) could possibly be a member of, or InvalidMultiXactId
// when the backend has no live transaction that could possibly be a
// member of a MultiXact.  Each backend sets its entry to the current
// nextMXact counter just before first acquiring a shared lock in a given
// transaction, and clears it at transaction end. (This works because only
// during or after acquiring a shared lock could an XID possibly become a
// member of a MultiXact, and that MultiXact would have to be created
// during or after the lock acquisition.)
//
// In the OldestMemberMXactId array, there's a slot for all normal
// backends (0..MaxBackends-1) followed by a slot for max_prepared_xacts
// prepared transactions.
//
// OldestVisibleMXactId[k] is the oldest MultiXactId each backend's
// current transaction(s) think is potentially live, or InvalidMultiXactId
// when not in a transaction or not in a transaction that's paid any
// attention to MultiXacts yet.  This is computed when first needed in a
// given transaction, and cleared at transaction end.  We can compute it
// as the minimum of the valid OldestMemberMXactId[] entries at the time
// we compute it (using nextMXact if none are valid).  Each backend is
// required not to attempt to access any SLRU data for MultiXactIds older
// than its own OldestVisibleMXactId[] setting; this is necessary because
// the relevant SLRU data can be concurrently truncated away.
//
// In the OldestVisibleMXactId array, there's a slot for all normal
// backends (0..MaxBackends-1) only. No slots for prepared transactions.
//
// The oldest valid value among all of the OldestMemberMXactId[] and
// OldestVisibleMXactId[] entries is considered by vacuum as the earliest
// possible value still having any live member transaction -- OldestMxact.
// Any value older than that is typically removed from tuple headers, or
// "frozen" via being replaced with a new xmax.  VACUUM can sometimes even
// remove an individual MultiXact xmax whose value is >= its OldestMxact
// cutoff, though typically only when no individual member XID is still
// running.  See FreezeMultiXactId for full details.
//
// Whenever VACUUM advances relminmxid, then either its OldestMxact cutoff
// or the oldest extant Multi remaining in the table is used as the new
// pg_class.relminmxid value (whichever is earlier).  The minimum of all
// relminmxid values in each database is stored in pg_database.datminmxid.
// In turn, the minimum of all of those values is stored in pg_control.
// This is used as the truncation point for pg_multixact when unneeded
// segments get removed by vac_truncate_clog() during vacuuming.
// Sizes of OldestMemberMXactId and OldestVisibleMXactId arrays.
// Pointers to the state data in shared memory
export let MultiXactState: MultiXactStateData = null;
export function set_MultiXactState(v: MultiXactStateData): MultiXactStateData { return (MultiXactState = v); }

export let OldestMemberMXactId: Arr<MultiXactId> = null;
export function set_OldestMemberMXactId(v: Arr<MultiXactId>): Arr<MultiXactId> { return (OldestMemberMXactId = v); }

export let OldestVisibleMXactId: Arr<MultiXactId> = null;
export function set_OldestVisibleMXactId(v: Arr<MultiXactId>): Arr<MultiXactId> { return (OldestVisibleMXactId = v); }

export const MultiXactShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: MultiXactShmemRequest, init_fn: MultiXactShmemInit, attach_fn: MultiXactShmemAttach });

export function MyOldestMemberMXactIdSlot(): Arr<MultiXactId> {
  // The first MaxBackends entries in the OldestMemberMXactId array are
  // reserved for regular backends.  MyProcNumber should index into one of
  // them.
  return subArr(OldestMemberMXactId, MyProcNumber);
}

export function PreparedXactOldestMemberMXactIdSlot(procno: ProcNumber): Arr<MultiXactId> {
  let prepared_xact_idx: number = 0;
  prepared_xact_idx = procno - (MaxBackends + 38);
  // The first MaxBackends entries in the OldestMemberMXactId array are
  // reserved for regular backends.  Prepared xacts come after them.
  return subArr(OldestMemberMXactId, MaxBackends + prepared_xact_idx);
}

export function MyOldestVisibleMXactIdSlot(): Arr<MultiXactId> {
  return subArr(OldestVisibleMXactId, MyProcNumber);
}

// Definitions for the backend-local MultiXactId cache.
//
// We use this cache to store known MultiXacts, so we don't need to go to
// SLRU areas every time.
//
// The cache lasts for the duration of a single transaction, the rationale
// for this being that most entries will contain our own TransactionId and
// so they will be uninteresting by the time our next transaction starts.
// (XXX not clear that this is correct --- other members of the MultiXact
// could hang around longer than we did.  However, it's not clear what a
// better policy for flushing old cache entries would be.)  FIXME actually
// this is plain wrong now that multixact's may contain update Xids.
//
// We allocate the cache entries in a memory context that is deleted at
// transaction end, so we don't need to do retail freeing of entries.
export const MXactCache: dclist_head = new dclist_head();
fill(MXactCache, { prev: MXactCache, next: MXactCache, count: 0 });

export let MXactContext: MemoryContextData = null;
export function set_MXactContext(v: MemoryContextData): MemoryContextData { return (MXactContext = v); }

// internal MultiXactId management

// MultiXact cache management

// management of SLRU infrastructure

// opaque_data type for MultiXactMemberIoErrorDetail

/**
 * MultiXactIdCreate
 *   Construct a MultiXactId representing two TransactionIds.
 *
 * The two XIDs must be different, or be requesting different statuses.
 *
 * NB - we don't worry about our local MultiXactId cache here, because that
 * is handled by the lower-level routines.
 */
export function MultiXactIdCreate(xid1: TransactionId, status1: MultiXactStatus, xid2: TransactionId, status2: MultiXactStatus): MultiXactId {
  let newMulti: MultiXactId = 0;
  // MultiXactIdSetOldestMember() must have been called already.
  const members = MultiXactMember.array(2);
  // Note: unlike MultiXactIdExpand, we don't bother to check that both XIDs
  // are still running.  In typical usage, xid2 will be our own XID and the
  // caller just did a check on xid1, so it'd be wasted effort.
  members.xid = xid1;
  members.status = status1;
  MultiXactMember.at(members, 1).xid = xid2;
  MultiXactMember.at(members, 1).status = status2;
  newMulti = MultiXactIdCreateFromMembers(2, members);
  return newMulti;
}

/**
 * MultiXactIdExpand
 *   Add a TransactionId to a pre-existing MultiXactId.
 *
 * If the TransactionId is already a member of the passed MultiXactId with the
 * same status, just return it as-is.
 *
 * Note that we do NOT actually modify the membership of a pre-existing
 * MultiXactId; instead we create a new one.  This is necessary to avoid
 * a race condition against code trying to wait for one MultiXactId to finish;
 * see notes in heapam.c.
 *
 * NB - we don't worry about our local MultiXactId cache here, because that
 * is handled by the lower-level routines.
 *
 * Note: It is critical that MultiXactIds that come from an old cluster (i.e.
 * one upgraded by pg_upgrade from a cluster older than this feature) are not
 * passed in.
 */
export function MultiXactIdExpand(multi: MultiXactId, xid: TransactionId, status: MultiXactStatus): MultiXactId {
  let newMulti: MultiXactId = 0;
  const members = [null] as Arr<MultiXactMember>;
  let newMembers: MultiXactMember = null;
  let nmembers: number = 0;
  let i: number = 0;
  let j: number = 0;
  // MultiXactIdSetOldestMember() must have been called already.
  // Note: we don't allow for old multis here.  The reason is that the only
  // caller of this function does a check that the multixact is no longer
  // running.
  nmembers = GetMultiXactIdMembers(multi, members, false, false);
  if (nmembers < 0) {
    const member = MultiXactMember.alloc();
    // The MultiXactId is obsolete.  This can only happen if all the
    // MultiXactId members stop running between the caller checking and
    // passing it to us.  It would be better to return that fact to the
    // caller, but it would complicate the API and it's unlikely to happen
    // too often, so just deal with it by creating a singleton MultiXact.
    member.xid = xid;
    member.status = status;
    newMulti = MultiXactIdCreateFromMembers(1, member);
    return newMulti;
  }
  // If the TransactionId is already a member of the MultiXactId with the
  // same status, just return the existing MultiXactId.
  for (i = 0; i < nmembers; i++) {
    if (MultiXactMember.at(members[0], i).xid === xid && MultiXactMember.at(members[0], i).status === status) {
      pfree(members[0]);
      return multi;
    }
  }
  // Determine which of the members of the MultiXactId are still of
  // interest. This is any running transaction, and also any transaction
  // that grabbed something stronger than just a lock and was committed. (An
  // update that aborted is of no interest here; and having more than one
  // update Xid in a multixact would cause errors elsewhere.)
  //
  // Removing dead members is not just an optimization: freezing of tuples
  // whose Xmax are multis depends on this behavior.
  //
  // Note we have the same race condition here as above: j could be 0 at the
  // end of the loop.
  newMembers = MultiXactMember.palloc(MultiXactMember.$size * (nmembers + 1));
  for (i = 0, j = 0; i < nmembers; i++) {
    if (TransactionIdIsInProgress(MultiXactMember.at(members[0], i).xid) || MultiXactMember.at(members[0], i).status > MultiXactStatusForUpdate && TransactionIdDidCommit(MultiXactMember.at(members[0], i).xid)) {
      MultiXactMember.at(newMembers, j).xid = MultiXactMember.at(members[0], i).xid;
      MultiXactMember.at(newMembers, j++).status = MultiXactMember.at(members[0], i).status;
    }
  }
  MultiXactMember.at(newMembers, j).xid = xid;
  MultiXactMember.at(newMembers, j++).status = status;
  newMulti = MultiXactIdCreateFromMembers(j, newMembers);
  pfree(members[0]);
  pfree(newMembers);
  return newMulti;
}

/**
 * MultiXactIdIsRunning
 *   Returns whether a MultiXactId is "running".
 *
 * We return true if at least one member of the given MultiXactId is still
 * running.  Note that a "false" result is certain not to change,
 * because it is not legal to add members to an existing MultiXactId.
 *
 * Caller is expected to have verified that the multixact does not come from
 * a pg_upgraded share-locked tuple.
 */
export function MultiXactIdIsRunning(multi: MultiXactId, isLockOnly: boolean): boolean {
  const members = [null] as Arr<MultiXactMember>;
  let nmembers: number = 0;
  let i: number = 0;
  // "false" here means we assume our callers have checked that the given
  // multi cannot possibly come from a pg_upgraded database.
  nmembers = GetMultiXactIdMembers(multi, members, false, isLockOnly);
  if (nmembers <= 0) {
    return false;
  }
  // Checking for myself is cheap compared to looking in shared memory;
  // return true if any live subtransaction of the current top-level
  // transaction is a member.
  //
  // This is not needed for correctness, it's just a fast path.
  for (i = 0; i < nmembers; i++) {
    if (TransactionIdIsCurrentTransactionId(MultiXactMember.at(members[0], i).xid)) {
      pfree(members[0]);
      return true;
    }
  }
  // This could be made faster by having another entry point in procarray.c,
  // walking the PGPROC array only once for all the members.  But in most
  // cases nmembers should be small enough that it doesn't much matter.
  for (i = 0; i < nmembers; i++) {
    if (TransactionIdIsInProgress(MultiXactMember.at(members[0], i).xid)) {
      pfree(members[0]);
      return true;
    }
  }
  pfree(members[0]);
  return false;
}

/**
 * MultiXactIdSetOldestMember
 *   Save the oldest MultiXactId this transaction could be a member of.
 *
 * We set the OldestMemberMXactId for a given transaction the first time it's
 * going to do some operation that might require a MultiXactId (tuple lock,
 * update or delete).  We need to do this even if we end up using a
 * TransactionId instead of a MultiXactId, because there is a chance that
 * another transaction would add our XID to a MultiXactId.
 *
 * The value to set is the next-to-be-assigned MultiXactId, so this is meant to
 * be called just before doing any such possibly-MultiXactId-able operation.
 */
export function MultiXactIdSetOldestMember(): void {
  if (MyOldestMemberMXactIdSlot()[0] === 0) {
    let nextMXact: MultiXactId = 0;
    // You might think we don't need to acquire a lock here, since
    // fetching and storing of TransactionIds is probably atomic, but in
    // fact we do: suppose we pick up nextMXact and then lose the CPU for
    // a long time.  Someone else could advance nextMXact, and then
    // another someone else could compute an OldestVisibleMXactId that
    // would be after the value we are going to store when we get control
    // back.  Which would be wrong.
    //
    // Note that a shared lock is sufficient, because it's enough to stop
    // someone from advancing nextMXact; and nobody else could be trying
    // to write to our OldestMember entry, only reading (and we assume
    // storing it is atomic.)
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_SHARED);
    nextMXact = MultiXactState.nextMXact;
    MyOldestMemberMXactIdSlot()[0] = nextMXact;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  }
}

/**
 * MultiXactIdSetOldestVisible
 *   Save the oldest MultiXactId this transaction considers possibly live.
 *
 * We set the OldestVisibleMXactId for a given transaction the first time
 * it's going to inspect any MultiXactId.  Once we have set this, we are
 * guaranteed that SLRU data for MultiXactIds >= our own OldestVisibleMXactId
 * won't be truncated away.
 *
 * The value to set is the oldest of nextMXact and all the valid per-backend
 * OldestMemberMXactId[] entries.  Because of the locking we do, we can be
 * certain that no subsequent call to MultiXactIdSetOldestMember can set
 * an OldestMemberMXactId[] entry older than what we compute here.  Therefore
 * there is no live transaction, now or later, that can be a member of any
 * MultiXactId older than the OldestVisibleMXactId we compute here.
 */
export function MultiXactIdSetOldestVisible(): void {
  if (MyOldestVisibleMXactIdSlot()[0] === 0) {
    let oldestMXact: MultiXactId = 0;
    let i: number = 0;
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_EXCLUSIVE);
    oldestMXact = MultiXactState.nextMXact;
    for (i = 0; i < MaxBackends + max_prepared_xacts; i++) {
      const thisoldest: MultiXactId = OldestMemberMXactId[i];
      if (thisoldest !== 0 && MultiXactIdPrecedes(thisoldest, oldestMXact)) {
        oldestMXact = thisoldest;
      }
    }
    MyOldestVisibleMXactIdSlot()[0] = oldestMXact;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  }
}

/**
 * ReadNextMultiXactId
 *   Return the next MultiXactId to be assigned, but don't allocate it
 */
export function ReadNextMultiXactId(): MultiXactId {
  let mxid: MultiXactId = 0;
  // XXX we could presumably do this without a lock.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_SHARED);
  mxid = MultiXactState.nextMXact;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  return mxid;
}

/**
 * ReadMultiXactIdRange
 *   Get the range of IDs that may still be referenced by a relation.
 */
export function ReadMultiXactIdRange(oldest: Arr<MultiXactId>, next: Arr<MultiXactId>): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_SHARED);
  oldest[0] = MultiXactState.oldestMultiXactId;
  next[0] = MultiXactState.nextMXact;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
}

/**
 * MultiXactIdCreateFromMembers
 *   Make a new MultiXactId from the specified set of members
 *
 * Make XLOG, SLRU and cache entries for a new MultiXactId, recording the
 * given TransactionIds as members.  Returns the newly created MultiXactId.
 *
 * NB: the passed members[] array will be sorted in-place.
 */
export function MultiXactIdCreateFromMembers(nmembers: number, members: MultiXactMember): MultiXactId {
  let multi: MultiXactId = 0;
  const offset = [0];
  // See if the same set of members already exists in our cache; if so, just
  // re-use that MultiXactId.  (Note: it might seem that looking in our
  // cache is insufficient, and we ought to search disk to see if a
  // duplicate definition already exists.  But since we only ever create
  // MultiXacts containing our own XID, in most cases any such MultiXacts
  // were in fact created by us, and so will be in our cache.  There are
  // corner cases where someone else added us to a MultiXact without our
  // knowledge, but it's not worth checking for.)
  multi = mXactCacheGetBySet(nmembers, members);
  if (multi !== 0) {
    return multi;
  }
  {
    // Verify that there is a single update Xid among the given members.
    let i: number = 0;
    let has_update: boolean = false;
    for (i = 0; i < nmembers; i++) {
      if (MultiXactMember.at(members, i).status > MultiXactStatusForUpdate) {
        if (has_update) {
          throw elog(21, $c, 751, 'MultiXactIdCreateFromMembers')("new multixact has more than one updating member: %s", mxid_to_string(0, nmembers, members));
        }
        has_update = true;
      }
    }
  }
  // Load the injection point before entering the critical section
  if (testing) {
    InjectionPointLoad($("multixact-create-from-members"));
  }
  // Assign the MXID and offsets range to use, and make sure there is space
  // in the OFFSETs and MEMBERs files.  NB: this routine does
  // START_CRIT_SECTION().
  //
  // Note: unlike MultiXactIdCreate and MultiXactIdExpand, we do not check
  // that we've called MultiXactIdSetOldestMember here.  This is because
  // this routine is used in some places to create new MultiXactIds of which
  // the current backend is not a member, notably during freezing of multis
  // in vacuum.  During vacuum, in particular, it would be unacceptable to
  // keep OldestMulti set, in case it runs for long.
  multi = GetNewMultiXactId(nmembers, offset);
  if (testing) {
    InjectionPointCached($("multixact-create-from-members"), null);
  }
  // Prevent checkpoints from starting between the WAL record and the update
  // of the OFFSETs and MEMBERs pages.  Otherwise the checkpoint could flush
  // the pages before they hold the new multixact, while recovery after a
  // crash would begin after the WAL record, and the multixact would be lost
  // even though data pages might already refer to it.
  MyProc.delayChkptFlags |= DELAY_CHKPT_START;
  const xlrec = xl_multixact_create.alloc();
  // Make an XLOG entry describing the new MXID.
  xlrec.mid = multi;
  xlrec.moff = offset[0];
  xlrec.nmembers = nmembers;
  // XXX Note: there's a lot of padding space in MultiXactMember.  We could
  // find a more compact representation of this Xlog record -- perhaps all
  // the status flags in one XLogRecData, then all the xids in another one?
  // Not clear that it's worth the trouble though.
  XLogBeginInsert();
  XLogRegisterData(xlrec, SizeOfMultiXactCreate);
  XLogRegisterData(members, nmembers * MultiXactMember.$size >>> 0);
  XLogInsert(RM_MULTIXACT_ID, XLOG_MULTIXACT_CREATE_ID);
  // Now enter the information into the OFFSETs and MEMBERs logs
  RecordNewMultiXact(multi, offset[0], nmembers, members);
  MyProc.delayChkptFlags &= ~DELAY_CHKPT_START;
  // Done with critical section
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Store the new MultiXactId in the local cache, too
  mXactCachePut(multi, nmembers, members);
  return multi;
}

/**
 * RecordNewMultiXact
 *   Write info about a new multixact into the offsets and members files
 *
 * This is broken out of MultiXactIdCreateFromMembers so that xlog replay can
 * use it.
 */
export function RecordNewMultiXact(multi_in: MultiXactId, offset: MultiXactOffset, nmembers: number, members: MultiXactMember): void {
  const multi = scalarBox("u32", multi_in);
  let pageno: bigint = 0n;
  let prev_pageno: bigint = 0n;
  let entryno: number = 0;
  let slotno: number = 0;
  let offptr$: Arr<MultiXactOffset> = null, offptr = 0;
  const next = scalarBox("u32", 0);
  let next_pageno: bigint = 0n;
  let next_entryno: number = 0;
  let next_offptr$: Arr<MultiXactOffset> = null, next_offptr = 0;
  let next_offset: MultiXactOffset = 0;
  let lock: LWLock = null;
  let prevlock: LWLock = null;
  // position of this multixid in the offsets SLRU area
  pageno = MultiXactIdToOffsetPage(multi[0]);
  entryno = MultiXactIdToOffsetEntry(multi[0]);
  // position of the next multixid
  next[0] = NextMultiXactId(multi[0]);
  next_pageno = MultiXactIdToOffsetPage(next[0]);
  next_entryno = MultiXactIdToOffsetEntry(next[0]);
  // Set the starting offset of this multixid's members.
  //
  // In the common case, it was already set by the previous
  // RecordNewMultiXact call, as this was the next multixid of the previous
  // multixid.  But if multiple backends are generating multixids
  // concurrently, we might race ahead and get called before the previous
  // multixid.
  lock = SimpleLruGetBankLock(MultiXactOffsetSlruDesc, pageno);
  LWLockAcquire(lock, LW_EXCLUSIVE);
  slotno = SimpleLruReadPage(MultiXactOffsetSlruDesc, pageno, true, typed(multi, "u32"));
  offptr$ = arrAt(MultiXactOffsetSlruDesc.shared.page_buffer[slotno], "un64"), offptr = 0;
  offptr += entryno;
  if (offptr$[offptr] !== offset) {
    // should already be set to the correct value, or not at all
    offptr$[offptr] = offset;
    MultiXactOffsetSlruDesc.shared.page_dirty[slotno] = true;
  }
  // Set the next multixid's offset to the end of this multixid's members.
  if (next_pageno === pageno) {
    next_offptr$ = offptr$, next_offptr = offptr + 1;
  } else {
    // must be the first entry on the page
    // Swap the lock for a lock on the next page
    LWLockRelease(lock);
    lock = SimpleLruGetBankLock(MultiXactOffsetSlruDesc, next_pageno);
    LWLockAcquire(lock, LW_EXCLUSIVE);
    slotno = SimpleLruReadPage(MultiXactOffsetSlruDesc, next_pageno, true, typed(next, "u32"));
    next_offptr$ = arrAt(MultiXactOffsetSlruDesc.shared.page_buffer[slotno], "un64"), next_offptr = 0;
    next_offptr += next_entryno;
  }
  // Like in GetNewMultiXactId(), skip over offset 0
  next_offset = offset + nmembers;
  if (next_offset === 0) {
    next_offset = 1;
  }
  if (next_offptr$[next_offptr] !== next_offset) {
    // should already be set to the correct value, or not at all
    next_offptr$[next_offptr] = next_offset;
    MultiXactOffsetSlruDesc.shared.page_dirty[slotno] = true;
  }
  // Release MultiXactOffset SLRU lock.
  LWLockRelease(lock);
  prev_pageno = -1n;
  for (let i: number = 0; i < nmembers; i++, offset++) {
    let memberptr: Arr<TransactionId> = null;
    let flagsptr: Arr<number> = null;
    let flagsval: number = 0;
    let bshift: number = 0;
    let flagsoff: number = 0;
    let memberoff: number = 0;
    pageno = MXOffsetToMemberPage(offset);
    memberoff = MXOffsetToMemberOffset(offset);
    flagsoff = MXOffsetToFlagsOffset(offset);
    bshift = MXOffsetToFlagsBitShift(offset);
    if (pageno !== prev_pageno) {
      const slru_read_context = new MultiXactMemberSlruReadContext();
      slru_read_context.multi = multi[0];
      slru_read_context.offset = offset;
      // MultiXactMember SLRU page is changed so check if this new page
      // fall into the different SLRU bank then release the old bank's
      // lock and acquire lock on the new bank.
      lock = SimpleLruGetBankLock(MultiXactMemberSlruDesc, pageno);
      if (!samePtr(lock, prevlock)) {
        if (prevlock !== null) {
          LWLockRelease(prevlock);
        }
        LWLockAcquire(lock, LW_EXCLUSIVE);
        prevlock = lock;
      }
      slotno = SimpleLruReadPage(MultiXactMemberSlruDesc, pageno, true, slru_read_context);
      prev_pageno = pageno;
    }
    memberptr = arrAt(MultiXactMemberSlruDesc.shared.page_buffer[slotno].$add(memberoff), "u32");
    memberptr[0] = MultiXactMember.at(members, i).xid;
    flagsptr = arrAt(MultiXactMemberSlruDesc.shared.page_buffer[slotno].$add(flagsoff), "u32");
    flagsval = flagsptr[0];
    flagsval = (flagsval & ~(255 << bshift) >>> 0) >>> 0;
    flagsval = (flagsval | (MultiXactMember.at(members, i).status << bshift) >>> 0) >>> 0;
    flagsptr[0] = flagsval;
    MultiXactMemberSlruDesc.shared.page_dirty[slotno] = true;
  }
  if (prevlock !== null) {
    LWLockRelease(prevlock);
  }
}

/**
 * GetNewMultiXactId
 *   Get the next MultiXactId.
 *
 * Also, reserve the needed amount of space in the "members" area.  The
 * starting offset of the reserved space is returned in *offset.
 *
 * This may generate XLOG records for expansion of the offsets and/or members
 * files.  Unfortunately, we have to do that while holding MultiXactGenLock
 * to avoid race conditions --- the XLOG record for zeroing a page must appear
 * before any backend can possibly try to store data in that page!
 *
 * We start a critical section before advancing the shared counters.  The
 * caller must end the critical section after writing SLRU data.
 */
export function GetNewMultiXactId(nmembers: number, offset: Arr<MultiXactOffset>): MultiXactId {
  let result: MultiXactId = 0;
  let nextOffset: MultiXactOffset = 0;
  // safety check, we should never get this far in a HS standby
  if (RecoveryInProgress()) {
    throw elog(21, $c, 1000, 'GetNewMultiXactId')("cannot assign MultiXactIds during recovery");
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_EXCLUSIVE);
  // Assign the MXID
  result = MultiXactState.nextMXact;
  // Check to see if it's safe to assign another MultiXactId.  This protects
  // against catastrophic data loss due to multixact wraparound.  The basic
  // rules are:
  //
  // If we're past multiVacLimit, start trying to force autovacuum cycles.
  // If we're past multiWarnLimit, start issuing warnings.
  // If we're past multiStopLimit, refuse to create new MultiXactIds.
  //
  // Note these are pretty much the same protections in GetNewTransactionId.
  if (!MultiXactIdPrecedes(result, MultiXactState.multiVacLimit)) {
    // For safety's sake, we release MultiXactGenLock while sending
    // signals, warnings, etc.  This is not so much because we care about
    // preserving concurrency in this situation, as to avoid any
    // possibility of deadlock while doing get_database_name(). First,
    // copy all the shared values we'll need in this path.
    const multiWarnLimit: MultiXactId = MultiXactState.multiWarnLimit;
    const multiStopLimit: MultiXactId = MultiXactState.multiStopLimit;
    const multiWrapLimit: MultiXactId = MultiXactState.multiWrapLimit;
    const oldest_datoid: Oid = MultiXactState.oldestMultiXactDB;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
    if (IsUnderPostmaster && !MultiXactIdPrecedes(result, multiStopLimit)) {
      const oldest_datname: Ptr = get_database_name(oldest_datoid);
      // Immediately kick autovacuum into action as we're already in
      // ERROR territory.
      SendPostmasterSignal(PMSIGNAL_START_AUTOVAC_LAUNCHER);
      // complain even if that DB has disappeared
      if (oldest_datname) {
        throw ereport(21, $c, 1048, 'GetNewMultiXactId')(errcode(261), errmsg("database is not accepting commands that assign new MultiXactIds to avoid wraparound data loss in database \"%s\"", oldest_datname), errhint("Execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions."));
      } else {
        throw ereport(21, $c, 1055, 'GetNewMultiXactId')(errcode(261), errmsg("database is not accepting commands that assign new MultiXactIds to avoid wraparound data loss in database with OID %u", oldest_datoid), errhint("Execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions."));
      }
    }
    // To avoid swamping the postmaster with signals, we issue the autovac
    // request only once per 64K multis generated.  This still gives
    // plenty of chances before we get into real trouble.
    if (IsUnderPostmaster && (result % 65536 === 0 || result === FirstMultiXactId)) {
      SendPostmasterSignal(PMSIGNAL_START_AUTOVAC_LAUNCHER);
    }
    if (!MultiXactIdPrecedes(result, multiWarnLimit)) {
      const oldest_datname: Ptr = get_database_name(oldest_datoid);
      // complain even if that DB has disappeared
      if (oldest_datname) {
        ereport(19, $c, 1077, 'GetNewMultiXactId')?.(errmsg_plural($("database \"%s\" must be vacuumed before %u more MultiXactId is used"), $("database \"%s\" must be vacuumed before %u more MultiXactIds are used"), (multiWrapLimit - result) >>> 0, oldest_datname, (multiWrapLimit - result) >>> 0), errdetail("Approximately %.2f%% of MultiXactId space remains before wraparound.", ((multiWrapLimit - result) >>> 0) / 2147483647 * 100), errhint("Execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions."));
      } else {
        ereport(19, $c, 1088, 'GetNewMultiXactId')?.(errmsg_plural($("database with OID %u must be vacuumed before %u more MultiXactId is used"), $("database with OID %u must be vacuumed before %u more MultiXactIds are used"), (multiWrapLimit - result) >>> 0, oldest_datoid, (multiWrapLimit - result) >>> 0), errdetail("Approximately %.2f%% of MultiXactId space remains before wraparound.", ((multiWrapLimit - result) >>> 0) / 2147483647 * 100), errhint("Execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions."));
      }
    }
    // Re-acquire lock and start over
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_EXCLUSIVE);
    result = MultiXactState.nextMXact;
  }
  // Make sure there is room for the next MXID in the file.  Assigning this
  // MXID sets the next MXID's offset already.
  ExtendMultiXactOffset(NextMultiXactId(result));
  // Reserve the members space, similarly to above.
  nextOffset = MultiXactState.nextOffset;
  // Offsets are 64-bit integers and will never wrap around.  Firstly, it
  // would take an unrealistic amount of time and resources to consume 2^64
  // offsets.  Secondly, multixid creation is WAL-logged, so you would run
  // out of LSNs before reaching offset wraparound.  Nevertheless, check for
  // wraparound as a sanity check.
  if (nextOffset + nmembers < nextOffset) {
    throw ereport(21, $c, 1124, 'GetNewMultiXactId')(errcode(261), errmsg("MultiXact members would wrap around"));
  }
  offset[0] = nextOffset;
  ExtendMultiXactMember(nextOffset, nmembers);
  // Critical section from here until caller has written the data into the
  // just-reserved SLRU space; we don't want to error out with a partly
  // written MultiXact structure.  (In particular, failing to write our
  // start offset after advancing nextMXact would effectively corrupt the
  // previous MultiXact.)
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // Advance counters.  As in GetNewTransactionId(), this must not happen
  // until after file extension has succeeded!
  MultiXactState.nextMXact = NextMultiXactId(result);
  MultiXactState.nextOffset += nmembers;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  return result;
}

/**
 * GetMultiXactIdMembers
 *   Return the set of MultiXactMembers that make up a MultiXactId
 *
 * Return value is the number of members found, or -1 if there are none,
 * and *members is set to a newly palloc'ed array of members.  It's the
 * caller's responsibility to free it when done with it.
 *
 * from_pgupgrade must be passed as true if and only if only the multixact
 * corresponds to a value from a tuple that was locked in a 9.2-or-older
 * installation and later pg_upgrade'd (that is, the infomask is
 * HEAP_LOCKED_UPGRADED).  In this case, we know for certain that no members
 * can still be running, so we return -1 just like for an empty multixact
 * without any further checking.  It would be wrong to try to resolve such a
 * multixact: either the multixact is within the current valid multixact
 * range, in which case the returned result would be bogus, or outside that
 * range, in which case an error would be raised.
 *
 * In all other cases, the passed multixact must be within the known valid
 * range, that is, greater than or equal to oldestMultiXactId, and less than
 * nextMXact.  Otherwise, an error is raised.
 *
 * isLockOnly must be set to true if caller is certain that the given multi
 * is used only to lock tuples; can be false without loss of correctness,
 * but passing a true means we can return quickly without checking for
 * old updates.
 */
export function GetMultiXactIdMembers(multi_in: MultiXactId, members: Arr<MultiXactMember>, from_pgupgrade: boolean, isLockOnly: boolean): number {
  const multi = scalarBox("u32", multi_in);
  let pageno: bigint = 0n;
  let prev_pageno: bigint = 0n;
  let entryno: number = 0;
  let slotno: number = 0;
  let offptr$: Arr<MultiXactOffset> = null, offptr = 0;
  let offset: MultiXactOffset = 0;
  let nextMXOffset: MultiXactOffset = 0;
  let length: number = 0;
  let oldestMXact: MultiXactId = 0;
  let nextMXact: MultiXactId = 0;
  let ptr: MultiXactMember = null;
  let lock: LWLock = null;
  if (multi[0] === 0 || from_pgupgrade) {
    members[0] = null;
    return -1;
  }
  // See if the MultiXactId is in the local cache
  length = mXactCacheGetById(multi[0], members);
  if (length >= 0) {
    return length;
  }
  // Set our OldestVisibleMXactId[] entry if we didn't already
  MultiXactIdSetOldestVisible();
  // If we know the multi is used only for locking and not for updates, then
  // we can skip checking if the value is older than our oldest visible
  // multi.  It cannot possibly still be running.
  if (isLockOnly && MultiXactIdPrecedes(multi[0], MyOldestVisibleMXactIdSlot()[0])) {
    members[0] = null;
    return -1;
  }
  // We check known limits on MultiXact before resorting to the SLRU area.
  //
  // An ID older than MultiXactState->oldestMultiXactId cannot possibly be
  // useful; it has already been removed, or will be removed shortly, by
  // truncation.  If one is passed, an error is raised.
  //
  // Also, an ID >= nextMXact shouldn't ever be seen here; if it is seen, it
  // implies undetected ID wraparound has occurred.  This raises a hard
  // error.
  //
  // Shared lock is enough here since we aren't modifying any global state.
  // Acquire it just long enough to grab the current counter values.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_SHARED);
  oldestMXact = MultiXactState.oldestMultiXactId;
  nextMXact = MultiXactState.nextMXact;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  if (MultiXactIdPrecedes(multi[0], oldestMXact)) {
    throw ereport(21, $c, 1253, 'GetMultiXactIdMembers')(errcode(2600), errmsg("MultiXactId %u does no longer exist -- apparent wraparound", multi[0]));
  }
  if (!MultiXactIdPrecedes(multi[0], nextMXact)) {
    throw ereport(21, $c, 1259, 'GetMultiXactIdMembers')(errcode(2600), errmsg("MultiXactId %u has not been created yet -- apparent wraparound", multi[0]));
  }
  // Find out the offset at which we need to start reading MultiXactMembers
  // and the number of members in the multixact.  We determine the latter as
  // the difference between this multixact's starting offset and the next
  // one's.
  pageno = MultiXactIdToOffsetPage(multi[0]);
  entryno = MultiXactIdToOffsetEntry(multi[0]);
  // Acquire the bank lock for the page we need.
  lock = SimpleLruGetBankLock(MultiXactOffsetSlruDesc, pageno);
  LWLockAcquire(lock, LW_EXCLUSIVE);
  // read this multi's offset
  slotno = SimpleLruReadPage(MultiXactOffsetSlruDesc, pageno, true, typed(multi, "u32"));
  offptr$ = arrAt(MultiXactOffsetSlruDesc.shared.page_buffer[slotno], "un64"), offptr = 0;
  offptr += entryno;
  offset = offptr$[offptr];
  if (offset === 0) {
    throw ereport(21, $c, 1284, 'GetMultiXactIdMembers')(errcode(16779816), errmsg("MultiXact %u has invalid offset", multi[0]));
  }
  {
    // read next multi's offset
    const tmpMXact = scalarBox("u32", 0);
    // handle wraparound if needed
    tmpMXact[0] = NextMultiXactId(multi[0]);
    prev_pageno = pageno;
    pageno = MultiXactIdToOffsetPage(tmpMXact[0]);
    entryno = MultiXactIdToOffsetEntry(tmpMXact[0]);
    if (pageno !== prev_pageno) {
      let newlock: LWLock = null;
      // Since we're going to access a different SLRU page, if this page
      // falls under a different bank, release the old bank's lock and
      // acquire the lock of the new bank.
      newlock = SimpleLruGetBankLock(MultiXactOffsetSlruDesc, pageno);
      if (!samePtr(newlock, lock)) {
        LWLockRelease(lock);
        LWLockAcquire(newlock, LW_EXCLUSIVE);
        lock = newlock;
      }
      slotno = SimpleLruReadPage(MultiXactOffsetSlruDesc, pageno, true, typed(tmpMXact, "u32"));
    }
    offptr$ = arrAt(MultiXactOffsetSlruDesc.shared.page_buffer[slotno], "un64"), offptr = 0;
    offptr += entryno;
    nextMXOffset = offptr$[offptr];
  }
  LWLockRelease(lock);
  lock = null;
  // Sanity check the next offset
  if (nextMXOffset === 0) {
    throw ereport(21, $c, 1329, 'GetMultiXactIdMembers')(errcode(16779816), errmsg("MultiXact %u has invalid next offset", multi[0]));
  }
  if (nextMXOffset === offset) {
    throw ereport(21, $c, 1333, 'GetMultiXactIdMembers')(errcode(16779816), errmsg("MultiXact %u with offset (%lu) has zero members", multi[0], offset));
  }
  if (nextMXOffset < offset) {
    throw ereport(21, $c, 1338, 'GetMultiXactIdMembers')(errcode(16779816), errmsg("MultiXact %u has offset (%lu) greater than its next offset (%lu)", multi[0], offset, nextMXOffset));
  }
  if (nextMXOffset - offset > INT32_MAX) {
    throw ereport(21, $c, 1343, 'GetMultiXactIdMembers')(errcode(16779816), errmsg("MultiXact %u has too many members (%lu)", multi[0], nextMXOffset - offset));
  }
  length = nextMXOffset - offset | 0;
  // read the members
  ptr = MultiXactMember.palloc(length * MultiXactMember.$size);
  prev_pageno = -1n;
  for (let i: number = 0; i < length; i++, offset++) {
    let xactptr: Arr<TransactionId> = null;
    let flagsptr: Arr<number> = null;
    let flagsoff: number = 0;
    let bshift: number = 0;
    let memberoff: number = 0;
    pageno = MXOffsetToMemberPage(offset);
    memberoff = MXOffsetToMemberOffset(offset);
    if (pageno !== prev_pageno) {
      const slru_read_context = new MultiXactMemberSlruReadContext();
      slru_read_context.multi = multi[0];
      slru_read_context.offset = offset;
      let newlock: LWLock = null;
      // Since we're going to access a different SLRU page, if this page
      // falls under a different bank, release the old bank's lock and
      // acquire the lock of the new bank.
      newlock = SimpleLruGetBankLock(MultiXactMemberSlruDesc, pageno);
      if (!samePtr(newlock, lock)) {
        if (lock) {
          LWLockRelease(lock);
        }
        LWLockAcquire(newlock, LW_EXCLUSIVE);
        lock = newlock;
      }
      slotno = SimpleLruReadPage(MultiXactMemberSlruDesc, pageno, true, slru_read_context);
      prev_pageno = pageno;
    }
    xactptr = arrAt(MultiXactMemberSlruDesc.shared.page_buffer[slotno].$add(memberoff), "u32");
    flagsoff = MXOffsetToFlagsOffset(offset);
    bshift = MXOffsetToFlagsBitShift(offset);
    flagsptr = arrAt(MultiXactMemberSlruDesc.shared.page_buffer[slotno].$add(flagsoff), "u32");
    MultiXactMember.at(ptr, i).xid = xactptr[0];
    MultiXactMember.at(ptr, i).status = flagsptr[0] >>> bshift & MXACT_MEMBER_XACT_BITMASK;
  }
  LWLockRelease(lock);
  // Copy the result into the local cache.
  mXactCachePut(multi[0], length, ptr);
  members[0] = ptr;
  return length;
}

/**
 * mxactMemberComparator
 *   qsort comparison function for MultiXactMember
 *
 * We can't use wraparound comparison for XIDs because that does not respect
 * the triangle inequality!  Any old sort order will do.
 */
export function mxactMemberComparator(arg1: any, arg2: any): number {
  const member1 = setPlain(MultiXactMember.alloc(), MultiXactMember.of(arg1), 8);
  const member2 = setPlain(MultiXactMember.alloc(), MultiXactMember.of(arg2), 8);
  if (member1.xid > member2.xid) {
    return 1;
  }
  if (member1.xid < member2.xid) {
    return -1;
  }
  if (member1.status > member2.status) {
    return 1;
  }
  if (member1.status < member2.status) {
    return -1;
  }
  return 0;
}

/**
 * mXactCacheGetBySet
 *   returns a MultiXactId from the cache based on the set of
 *   TransactionIds that compose it, or InvalidMultiXactId if
 *   none matches.
 *
 * This is helpful, for example, if two transactions want to lock a huge
 * table.  By using the cache, the second will use the same MultiXactId
 * for the majority of tuples, thus keeping MultiXactId usage low (saving
 * both I/O and wraparound issues).
 *
 * NB: the passed members array will be sorted in-place.
 */
export function mXactCacheGetBySet(nmembers: number, members: MultiXactMember): MultiXactId {
  // sort the array so comparison is easy
  pg_qsort(members, nmembers, MultiXactMember.$size, mxactMemberComparator);
  const iter = new dlist_iter();
  for (iter.end = MXactCache, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const entry: mXactCacheEnt = containerOf(iter.cur, mXactCacheEnt, 8);
    if (entry.nmembers !== nmembers) {
      continue;
    }
    // We assume the cache entries are sorted, and that the unused bits in
    // "status" are zeroed.
    if (memcmp(members, entry.members, nmembers * MultiXactMember.$size) === 0) {
      dclist_move_head(MXactCache, iter.cur);
      return entry.multi;
    }
  }
  return InvalidMultiXactId;
}

/**
 * mXactCacheGetById
 *   returns the composing MultiXactMember set from the cache for a
 *   given MultiXactId, if present.
 *
 * If successful, *xids is set to the address of a palloc'd copy of the
 * MultiXactMember set.  Return value is number of members, or -1 on failure.
 */
export function mXactCacheGetById(multi: MultiXactId, members: Arr<MultiXactMember>): number {
  const iter = new dlist_iter();
  for (iter.end = MXactCache, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const entry: mXactCacheEnt = containerOf(iter.cur, mXactCacheEnt, 8);
    if (entry.multi === multi) {
      let ptr: MultiXactMember = null;
      let size: number = 0;
      size = MultiXactMember.$size * entry.nmembers;
      ptr = MultiXactMember.palloc(size);
      memcpy(ptr, entry.members, size);
      // Note we modify the list while not using a modifiable iterator.
      // This is acceptable only because we exit the iteration
      // immediately afterwards.
      dclist_move_head(MXactCache, iter.cur);
      members[0] = ptr;
      return entry.nmembers;
    }
  }
  return -1;
}

/**
 * mXactCachePut
 *   Add a new MultiXactId and its composing set into the local cache.
 */
export function mXactCachePut(multi: MultiXactId, nmembers: number, members: MultiXactMember): void {
  let entry: mXactCacheEnt = null;
  if (MXactContext === null) {
    // The cache only lives as long as the current transaction
    MXactContext = AllocSetContextCreateInternal(TopTransactionContext, $("MultiXact cache context"), 0, 1024, 8192);
  }
  entry = allocOf(mXactCacheEnt, 24 /* members */ + nmembers * MultiXactMember.$size);
  entry.multi = multi;
  entry.nmembers = nmembers;
  memcpy(entry.members, members, nmembers * MultiXactMember.$size);
  // mXactCacheGetBySet assumes the entries are sorted, so sort them
  pg_qsort(entry.members, nmembers, MultiXactMember.$size, mxactMemberComparator);
  dclist_push_head(MXactCache, entry.node);
  if (dclist_count(MXactCache) > MAX_CACHE_ENTRIES) {
    let node: dlist_node = null;
    node = dclist_tail_node(MXactCache);
    dclist_delete_from(MXactCache, node);
    entry = containerOf(node, mXactCacheEnt, 8);
    pfree(entry);
  }
}

export function mxstatus_to_string(status: MultiXactStatus): Ptr {
  switch (status) {
    case MultiXactStatusForKeyShare:
      return $("keysh");
    case MultiXactStatusForShare:
      return $("sh");
    case MultiXactStatusForNoKeyUpdate:
      return $("fornokeyupd");
    case MultiXactStatusForUpdate:
      return $("forupd");
    case MultiXactStatusNoKeyUpdate:
      return $("nokeyupd");
    case MultiXactStatusUpdate:
      return $("upd");
    default:
      throw elog(21, $c, 1601, 'mxstatus_to_string')("unrecognized multixact status %d", status);
      return $("");
  }
}

let mxid_to_string$str: Ptr = null;

export function mxid_to_string(multi: MultiXactId, nmembers: number, members: MultiXactMember): Ptr {
  let i: number = 0;
  if (mxid_to_string$str !== null) {
    pfree(mxid_to_string$str);
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  appendStringInfo(buf, "%u %d[%u (%s)", multi, nmembers, members.xid, mxstatus_to_string(members.status));
  for (i = 1; i < nmembers; i++) {
    appendStringInfo(buf, ", %u (%s)", MultiXactMember.at(members, i).xid, mxstatus_to_string(MultiXactMember.at(members, i).status));
  }
  appendStringInfoChar(buf, 93 /* ']' */);
  mxid_to_string$str = MemoryContextStrdup(TopMemoryContext, buf.data);
  pfree(buf.data);
  return mxid_to_string$str;
}

/**
 * AtEOXact_MultiXact
 *   Handle transaction end for MultiXact
 *
 * This is called at top transaction commit or abort (we don't care which).
 */
export function AtEOXact_MultiXact(): void {
  // Reset our OldestMemberMXactId and OldestVisibleMXactId values, both of
  // which should only be valid while within a transaction.
  //
  // We assume that storing a MultiXactId is atomic and so we need not take
  // MultiXactGenLock to do this.
  MyOldestMemberMXactIdSlot()[0] = InvalidMultiXactId;
  MyOldestVisibleMXactIdSlot()[0] = InvalidMultiXactId;
  // Discard the local MultiXactId cache.  Since MXactContext was created as
  // a child of TopTransactionContext, we needn't delete it explicitly.
  MXactContext = null;
  dclist_init(MXactCache);
}

/**
 * AtPrepare_MultiXact
 *   Save multixact state at 2PC transaction prepare
 *
 * In this phase, we only store our OldestMemberMXactId value in the two-phase
 * state file.
 */
export function AtPrepare_MultiXact(): void {
  const myOldestMember = scalarBox("u32", MyOldestMemberMXactIdSlot()[0]);
  if (myOldestMember[0] !== 0) {
    RegisterTwoPhaseRecord(TWOPHASE_RM_MULTIXACT_ID, 0, typed(myOldestMember, "u32"), 4);
  }
}

/**
 * PostPrepare_MultiXact
 *   Clean up after successful PREPARE TRANSACTION
 */
export function PostPrepare_MultiXact(fxid: FullTransactionId): void {
  let myOldestMember: MultiXactId = 0;
  // Transfer our OldestMemberMXactId value to the slot reserved for the
  // prepared transaction.
  myOldestMember = MyOldestMemberMXactIdSlot()[0];
  if (myOldestMember !== 0) {
    const dummyProcNumber: ProcNumber = TwoPhaseGetDummyProcNumber(setPlain(FullTransactionId.alloc(), fxid, 8), false);
    // Even though storing MultiXactId is atomic, acquire lock to make
    // sure others see both changes, not just the reset of the slot of the
    // current backend. Using a volatile pointer might suffice, but this
    // isn't a hot spot.
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_EXCLUSIVE);
    PreparedXactOldestMemberMXactIdSlot(dummyProcNumber)[0] = myOldestMember;
    MyOldestMemberMXactIdSlot()[0] = InvalidMultiXactId;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  }
  // We don't need to transfer OldestVisibleMXactId value, because the
  // transaction is not going to be looking at any more multixacts once it's
  // prepared.
  //
  // We assume that storing a MultiXactId is atomic and so we need not take
  // MultiXactGenLock to do this.
  MyOldestVisibleMXactIdSlot()[0] = InvalidMultiXactId;
  // Discard the local MultiXactId cache like in AtEOXact_MultiXact.
  MXactContext = null;
  dclist_init(MXactCache);
}

/**
 * multixact_twophase_recover
 *   Recover the state of a prepared transaction at startup
 */
export function multixact_twophase_recover(fxid: FullTransactionId, info: number, recdata: any, len: number): void {
  const dummyProcNumber: ProcNumber = TwoPhaseGetDummyProcNumber(setPlain(FullTransactionId.alloc(), fxid, 8), false);
  let oldestMember: MultiXactId = 0;
  // Get the oldest member XID from the state file record, and set it in the
  // OldestMemberMXactId slot reserved for this prepared transaction.
  oldestMember = asArr(recdata, "u32")[0];
  PreparedXactOldestMemberMXactIdSlot(dummyProcNumber)[0] = oldestMember;
}

/**
 * multixact_twophase_postcommit
 *   Similar to AtEOXact_MultiXact but for COMMIT PREPARED
 */
export function multixact_twophase_postcommit(fxid: FullTransactionId, info: number, recdata: any, len: number): void {
  const dummyProcNumber: ProcNumber = TwoPhaseGetDummyProcNumber(setPlain(FullTransactionId.alloc(), fxid, 8), true);
  PreparedXactOldestMemberMXactIdSlot(dummyProcNumber)[0] = InvalidMultiXactId;
}

/**
 * multixact_twophase_postabort
 *   This is actually just the same as the COMMIT case.
 */
export function multixact_twophase_postabort(fxid: FullTransactionId, info: number, recdata: any, len: number): void {
  multixact_twophase_postcommit(setPlain(FullTransactionId.alloc(), fxid, 8), info, recdata, len);
}

/** Register shared memory needs for MultiXact. */
export function MultiXactShmemRequest(arg: any): void {
  let size: number = 0;
  // Calculate the size of the MultiXactState struct, and the two
  // per-backend MultiXactId arrays.  They are carved out of the same
  // allocation.
  size = 56 /* perBackendXactIds */;
  size = add_size(size, mul_size(4, MaxBackends + max_prepared_xacts));
  size = add_size(size, mul_size(4, MaxBackends));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Shared MultiXact State"), size: signed64(size), ptr: viewRef(globalRef(() => MultiXactState, (v) => { MultiXactState = v; }, "ptr"), MultiXactStateData) }));
  SimpleLruRequestWithOpts(struct(SlruOpts, { name_: $("multixact_offset"), desc: MultiXactOffsetSlruDesc, nslots: multixact_offset_buffers, sync_handler: SYNC_HANDLER_MULTIXACT_OFFSET, Dir: $("pg_multixact/offsets"), long_segment_names: false, PagePrecedes: MultiXactOffsetPagePrecedes, errdetail_for_io_error: MultiXactOffsetIoErrorDetail, buffer_tranche_id: LWTRANCHE_MULTIXACTOFFSET_BUFFER, bank_tranche_id: LWTRANCHE_MULTIXACTOFFSET_SLRU }));
  SimpleLruRequestWithOpts(struct(SlruOpts, { name_: $("multixact_member"), desc: MultiXactMemberSlruDesc, nslots: multixact_member_buffers, sync_handler: SYNC_HANDLER_MULTIXACT_MEMBER, Dir: $("pg_multixact/members"), long_segment_names: true, PagePrecedes: MultiXactMemberPagePrecedes, errdetail_for_io_error: MultiXactMemberIoErrorDetail, buffer_tranche_id: LWTRANCHE_MULTIXACTMEMBER_BUFFER, bank_tranche_id: LWTRANCHE_MULTIXACTMEMBER_SLRU }));
}

export function MultiXactShmemInit(arg: any): void {
  // members SLRU doesn't call SimpleLruTruncate() or meet criteria for unit
  // tests
  // Set up array pointers
  OldestMemberMXactId = MultiXactState.perBackendXactIds;
  OldestVisibleMXactId = subArr(OldestMemberMXactId, MaxBackends + max_prepared_xacts);
}

export function MultiXactShmemAttach(arg: any): void {
  // Set up array pointers
  OldestMemberMXactId = MultiXactState.perBackendXactIds;
  OldestVisibleMXactId = subArr(OldestMemberMXactId, MaxBackends + max_prepared_xacts);
}

/** GUC check_hook for multixact_offset_buffers */
export function check_multixact_offset_buffers(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  return check_slru_buffers($("multixact_offset_buffers"), newval);
}

/** GUC check_hook for multixact_member_buffers */
export function check_multixact_member_buffers(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  return check_slru_buffers($("multixact_member_buffers"), newval);
}

/**
 * This func must be called ONCE on system install.  It creates the initial
 * MultiXact segments.  (The MultiXacts directories are assumed to have been
 * created by initdb, and MultiXactShmemInit must have been called already.)
 */
export function BootStrapMultiXact(): void {
  // Zero the initial pages and flush them to disk
  SimpleLruZeroAndWritePage(MultiXactOffsetSlruDesc, 0n);
  SimpleLruZeroAndWritePage(MultiXactMemberSlruDesc, 0n);
}

/**
 * This must be called ONCE during postmaster or standalone-backend startup.
 *
 * StartupXLOG has already established nextMXact/nextOffset by calling
 * MultiXactSetNextMXact and/or MultiXactAdvanceNextMXact, and the oldestMulti
 * info from pg_control and/or MultiXactAdvanceOldest, but we haven't yet
 * replayed WAL.
 */
export function StartupMultiXact(): void {
  const multi: MultiXactId = MultiXactState.nextMXact;
  const offset: MultiXactOffset = MultiXactState.nextOffset;
  let pageno: bigint = 0n;
  // Initialize offset's idea of the latest page number.
  pageno = MultiXactIdToOffsetPage(multi);
  pg_atomic_write_u64(MultiXactOffsetSlruDesc.shared.latest_page_number, BigInt.asUintN(64, pageno));
  // Initialize member's idea of the latest page number.
  pageno = MXOffsetToMemberPage(offset);
  pg_atomic_write_u64(MultiXactMemberSlruDesc.shared.latest_page_number, BigInt.asUintN(64, pageno));
}

/** This must be called ONCE at the end of startup/recovery. */
export function TrimMultiXact(): void {
  const nextMXact = scalarBox("u32", 0);
  let offset: MultiXactOffset = 0;
  let oldestMXact: MultiXactId = 0;
  let oldestMXactDB: Oid = 0;
  let pageno: bigint = 0n;
  let entryno: number = 0;
  let flagsoff: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_SHARED);
  nextMXact[0] = MultiXactState.nextMXact;
  offset = MultiXactState.nextOffset;
  oldestMXact = MultiXactState.oldestMultiXactId;
  oldestMXactDB = MultiXactState.oldestMultiXactDB;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  // Clean up offsets state
  // (Re-)Initialize our idea of the latest page number for offsets.
  pageno = MultiXactIdToOffsetPage(nextMXact[0]);
  pg_atomic_write_u64(MultiXactOffsetSlruDesc.shared.latest_page_number, BigInt.asUintN(64, pageno));
  // Set the offset of nextMXact on the offsets page.  This is normally done
  // in RecordNewMultiXact() of the previous multixact, but let's be sure
  // the next page exists, if the nextMXact was reset with pg_resetwal for
  // example.
  //
  // Zero out the remainder of the page.  See notes in TrimCLOG() for
  // background.  Unlike CLOG, some WAL record covers every pg_multixact
  // SLRU mutation.  Since, also unlike CLOG, we ignore the WAL rule "write
  // xlog before data," nextMXact successors may carry obsolete, nonzero
  // offset values.
  entryno = MultiXactIdToOffsetEntry(nextMXact[0]);
  {
    let slotno: number = 0;
    let offptr$: Arr<MultiXactOffset> = null, offptr = 0;
    const lock: LWLock = SimpleLruGetBankLock(MultiXactOffsetSlruDesc, pageno);
    LWLockAcquire(lock, LW_EXCLUSIVE);
    if (entryno === 0 || nextMXact[0] === FirstMultiXactId) {
      slotno = SimpleLruZeroPage(MultiXactOffsetSlruDesc, pageno);
    } else {
      slotno = SimpleLruReadPage(MultiXactOffsetSlruDesc, pageno, true, typed(nextMXact, "u32"));
    }
    offptr$ = arrAt(MultiXactOffsetSlruDesc.shared.page_buffer[slotno], "un64"), offptr = 0;
    offptr += entryno;
    offptr$[offptr] = offset;
    if (entryno !== 0 && (entryno + 1) * 8 !== BLCKSZ) {
      fillAs(subArr(offptr$, offptr + 1), "un64", 0, 8192 - (entryno + 1) * 8);
    }
    MultiXactOffsetSlruDesc.shared.page_dirty[slotno] = true;
    LWLockRelease(lock);
  }
  // And the same for members.
  //
  // (Re-)Initialize our idea of the latest page number for members.
  pageno = MXOffsetToMemberPage(offset);
  pg_atomic_write_u64(MultiXactMemberSlruDesc.shared.latest_page_number, BigInt.asUintN(64, pageno));
  // Zero out the remainder of the current members page.  See notes in
  // TrimCLOG() for motivation.
  flagsoff = MXOffsetToFlagsOffset(offset);
  if (flagsoff !== 0) {
    const slru_read_context = new MultiXactMemberSlruReadContext();
    slru_read_context.multi = InvalidMultiXactId;
    slru_read_context.offset = offset;
    let slotno: number = 0;
    let xidptr: Arr<TransactionId> = null;
    let memberoff: number = 0;
    const lock: LWLock = SimpleLruGetBankLock(MultiXactMemberSlruDesc, pageno);
    LWLockAcquire(lock, LW_EXCLUSIVE);
    memberoff = MXOffsetToMemberOffset(offset);
    slotno = SimpleLruReadPage(MultiXactMemberSlruDesc, pageno, true, slru_read_context);
    xidptr = arrAt(MultiXactMemberSlruDesc.shared.page_buffer[slotno].$add(memberoff), "u32");
    fillAs(xidptr, "u32", 0, 8192 - memberoff);
    // Note: we don't need to zero out the flag bits in the remaining
    // members of the current group, because they are always reset before
    // writing.
    MultiXactMemberSlruDesc.shared.page_dirty[slotno] = true;
    LWLockRelease(lock);
  }
  // signal that we're officially up
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_EXCLUSIVE);
  MultiXactState.finishedStartup = true;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  // Now compute how far away the next multixid wraparound is.
  SetMultiXactIdLimit(oldestMXact, oldestMXactDB);
}

/** Get the MultiXact data to save in a checkpoint record */
export function MultiXactGetCheckptMulti(is_shutdown: boolean, nextMulti: Arr<MultiXactId>, nextMultiOffset: Arr<MultiXactOffset>, oldestMulti: Arr<MultiXactId>, oldestMultiDB: Arr<Oid>): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_SHARED);
  nextMulti[0] = MultiXactState.nextMXact;
  nextMultiOffset[0] = MultiXactState.nextOffset;
  oldestMulti[0] = MultiXactState.oldestMultiXactId;
  oldestMultiDB[0] = MultiXactState.oldestMultiXactDB;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
}

/** Perform a checkpoint --- either during shutdown, or on-the-fly */
export function CheckPointMultiXact(): void {
  // Write dirty MultiXact pages to disk.  This may result in sync requests
  // queued for later handling by ProcessSyncRequests(), as part of the
  // checkpoint.
  SimpleLruWriteAll(MultiXactOffsetSlruDesc, true);
  SimpleLruWriteAll(MultiXactMemberSlruDesc, true);
}

/**
 * Set the next-to-be-assigned MultiXactId and offset
 *
 * This is used when we can determine the correct next ID/offset exactly
 * from a checkpoint record.  Although this is only called during bootstrap
 * and XLog replay, we take the lock in case any hot-standby backends are
 * examining the values.
 */
export function MultiXactSetNextMXact(nextMulti: MultiXactId, nextMultiOffset: MultiXactOffset): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_EXCLUSIVE);
  MultiXactState.nextMXact = nextMulti;
  MultiXactState.nextOffset = nextMultiOffset;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
}

/**
 * Determine the last safe MultiXactId to allocate given the currently oldest
 * datminmxid (ie, the oldest MultiXactId that might exist in any database
 * of our cluster), and the OID of the (or a) database with that value.
 *
 * This also updates MultiXactState->oldestOffset, by looking up the offset of
 * MultiXactState->oldestMultiXactId.
 */
export function SetMultiXactIdLimit(oldest_datminmxid: MultiXactId, oldest_datoid: Oid): void {
  let multiVacLimit: MultiXactId = 0;
  let multiWarnLimit: MultiXactId = 0;
  let multiStopLimit: MultiXactId = 0;
  let multiWrapLimit: MultiXactId = 0;
  let curMulti: MultiXactId = 0;
  // We pretend that a wrap will happen halfway through the multixact ID
  // space, but that's not really true, because multixacts wrap differently
  // from transaction IDs.
  multiWrapLimit = (oldest_datminmxid + (MaxMultiXactId >>> 1)) >>> 0;
  if (multiWrapLimit < FirstMultiXactId) {
    multiWrapLimit = (multiWrapLimit + FirstMultiXactId) >>> 0;
  }
  // We'll refuse to continue assigning MultiXactIds once we get within 3M
  // multi of data loss.  See SetTransactionIdLimit.
  multiStopLimit = (multiWrapLimit - 3000000) >>> 0;
  if (multiStopLimit < FirstMultiXactId) {
    multiStopLimit = (multiStopLimit - FirstMultiXactId) >>> 0;
  }
  // We'll start complaining loudly when we get within 100M multis of data
  // loss.  This is kind of arbitrary, but if you let your gas gauge get
  // down to 5% of full, would you be looking for the next gas station?  We
  // need to be fairly liberal about this number because there are lots of
  // scenarios where most transactions are done by automatic clients that
  // won't pay attention to warnings.  (No, we're not gonna make this
  // configurable.  If you know enough to configure it, you know enough to
  // not get in this kind of trouble in the first place.)
  multiWarnLimit = (multiWrapLimit - 100000000) >>> 0;
  if (multiWarnLimit < FirstMultiXactId) {
    multiWarnLimit = (multiWarnLimit - FirstMultiXactId) >>> 0;
  }
  // We'll start trying to force autovacuums when oldest_datminmxid gets to
  // be more than autovacuum_multixact_freeze_max_age mxids old.
  //
  // Note: autovacuum_multixact_freeze_max_age is a PGC_POSTMASTER parameter
  // so that we don't have to worry about dealing with on-the-fly changes in
  // its value.  See SetTransactionIdLimit.
  multiVacLimit = (oldest_datminmxid + (autovacuum_multixact_freeze_max_age >>> 0)) >>> 0;
  if (multiVacLimit < FirstMultiXactId) {
    multiVacLimit = (multiVacLimit + FirstMultiXactId) >>> 0;
  }
  // Grab lock for just long enough to set the new limit values
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_EXCLUSIVE);
  MultiXactState.oldestMultiXactId = oldest_datminmxid;
  MultiXactState.oldestMultiXactDB = oldest_datoid;
  MultiXactState.multiVacLimit = multiVacLimit;
  MultiXactState.multiWarnLimit = multiWarnLimit;
  MultiXactState.multiStopLimit = multiStopLimit;
  MultiXactState.multiWrapLimit = multiWrapLimit;
  curMulti = MultiXactState.nextMXact;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  // Log the info
  ereport(14, $c, 2160, 'SetMultiXactIdLimit')?.(errmsg_internal("MultiXactId wrap limit is %u, limited by database with OID %u", multiWrapLimit, oldest_datoid));
  // Computing the actual limits is only possible once the data directory is
  // in a consistent state. There's no need to compute the limits while
  // still replaying WAL - no decisions about new multis are made even
  // though multixact creations might be replayed. So we'll only do further
  // checks after TrimMultiXact() has been called.
  if (!MultiXactState.finishedStartup) {
    return;
  }
  // Offsets are 64-bits wide and never wrap around, so we don't need to
  // consider them for emergency autovacuum purposes.  But now that we're in
  // a consistent state, determine MultiXactState->oldestOffset.  It will be
  // used to adjust the freezing cutoff, to keep the members disk usage in
  // check.
  SetOldestOffset();
  // If past the autovacuum force point, immediately signal an autovac
  // request.  The reason for this is that autovac only processes one
  // database per invocation.  Once it's finished cleaning up the oldest
  // database, it'll call here, and we'll signal the postmaster to start
  // another iteration immediately if there are still any old databases.
  if (MultiXactIdPrecedes(multiVacLimit, curMulti) && IsUnderPostmaster) {
    SendPostmasterSignal(PMSIGNAL_START_AUTOVAC_LAUNCHER);
  }
  // Give an immediate warning if past the wrap warn point
  if (MultiXactIdPrecedes(multiWarnLimit, curMulti)) {
    let oldest_datname: Ptr = null;
    // We can be called when not inside a transaction, for example during
    // StartupXLOG().  In such a case we cannot do database access, so we
    // must just report the oldest DB's OID.
    //
    // Note: it's also possible that get_database_name fails and returns
    // NULL, for example because the database just got dropped.  We'll
    // still warn, even though the warning might now be unnecessary.
    if (IsTransactionState()) {
      oldest_datname = get_database_name(oldest_datoid);
    } else {
      oldest_datname = null;
    }
    if (oldest_datname) {
      ereport(19, $c, 2215, 'SetMultiXactIdLimit')?.(errmsg_plural($("database \"%s\" must be vacuumed before %u more MultiXactId is used"), $("database \"%s\" must be vacuumed before %u more MultiXactIds are used"), (multiWrapLimit - curMulti) >>> 0, oldest_datname, (multiWrapLimit - curMulti) >>> 0), errdetail("Approximately %.2f%% of MultiXactId space remains before wraparound.", ((multiWrapLimit - curMulti) >>> 0) / 2147483647 * 100), errhint("To avoid MultiXactId assignment failures, execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions."));
    } else {
      ereport(19, $c, 2226, 'SetMultiXactIdLimit')?.(errmsg_plural($("database with OID %u must be vacuumed before %u more MultiXactId is used"), $("database with OID %u must be vacuumed before %u more MultiXactIds are used"), (multiWrapLimit - curMulti) >>> 0, oldest_datoid, (multiWrapLimit - curMulti) >>> 0), errdetail("Approximately %.2f%% of MultiXactId space remains before wraparound.", ((multiWrapLimit - curMulti) >>> 0) / 2147483647 * 100), errhint("To avoid MultiXactId assignment failures, execute a database-wide VACUUM in that database.\nYou might also need to commit or roll back old prepared transactions."));
    }
  }
}

/**
 * Ensure the next-to-be-assigned MultiXactId is at least minMulti,
 * and similarly nextOffset is at least minMultiOffset.
 *
 * This is used when we can determine minimum safe values from an XLog
 * record (either an on-line checkpoint or an mxact creation log entry).
 * Although this is only called during XLog replay, we take the lock in case
 * any hot-standby backends are examining the values.
 */
export function MultiXactAdvanceNextMXact(minMulti: MultiXactId, minMultiOffset: MultiXactOffset): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_EXCLUSIVE);
  if (MultiXactIdPrecedes(MultiXactState.nextMXact, minMulti)) {
    MultiXactState.nextMXact = minMulti;
  }
  if (MultiXactState.nextOffset < minMultiOffset) {
    MultiXactState.nextOffset = minMultiOffset;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
}

/**
 * Update our oldestMultiXactId value, but only if it's more recent than what
 * we had.
 *
 * This may only be called during WAL replay.
 */
export function MultiXactAdvanceOldest(oldestMulti: MultiXactId, oldestMultiDB: Oid): void {
  if (MultiXactIdPrecedes(MultiXactState.oldestMultiXactId, oldestMulti)) {
    SetMultiXactIdLimit(oldestMulti, oldestMultiDB);
  }
}

/**
 * Make sure that MultiXactOffset has room for a newly-allocated MultiXactId.
 *
 * NB: this is called while holding MultiXactGenLock.  We want it to be very
 * fast most of the time; even when it's not so fast, no actual I/O need
 * happen unless we're forced to write out a dirty log or xlog page to make
 * room in shared memory.
 */
export function ExtendMultiXactOffset(multi: MultiXactId): void {
  let pageno: bigint = 0n;
  let lock: LWLock = null;
  // No work except at first MultiXactId of a page.  But beware: just after
  // wraparound, the first MultiXactId of page zero is FirstMultiXactId.
  if (MultiXactIdToOffsetEntry(multi) !== 0 && multi !== FirstMultiXactId) {
    return;
  }
  pageno = MultiXactIdToOffsetPage(multi);
  lock = SimpleLruGetBankLock(MultiXactOffsetSlruDesc, pageno);
  LWLockAcquire(lock, LW_EXCLUSIVE);
  // Zero the page and make a WAL entry about it
  SimpleLruZeroPage(MultiXactOffsetSlruDesc, pageno);
  XLogSimpleInsertInt64(RM_MULTIXACT_ID, XLOG_MULTIXACT_ZERO_OFF_PAGE, pageno);
  LWLockRelease(lock);
}

/**
 * Make sure that MultiXactMember has room for the members of a newly-
 * allocated MultiXactId.
 *
 * Like the above routine, this is called while holding MultiXactGenLock;
 * same comments apply.
 */
export function ExtendMultiXactMember(offset: MultiXactOffset, nmembers: number): void {
  // It's possible that the members span more than one page of the members
  // file, so we loop to ensure we consider each page.  The coding is not
  // optimal if the members span several pages, but that seems unusual
  // enough to not worry much about.
  while (nmembers > 0) {
    let flagsoff: number = 0;
    let flagsbit: number = 0;
    let difference: number = 0;
    // Only zero when at first entry of a page.
    flagsoff = MXOffsetToFlagsOffset(offset);
    flagsbit = MXOffsetToFlagsBitShift(offset);
    if (flagsoff === 0 && flagsbit === 0) {
      let pageno: bigint = 0n;
      let lock: LWLock = null;
      pageno = MXOffsetToMemberPage(offset);
      lock = SimpleLruGetBankLock(MultiXactMemberSlruDesc, pageno);
      LWLockAcquire(lock, LW_EXCLUSIVE);
      // Zero the page and make a WAL entry about it
      SimpleLruZeroPage(MultiXactMemberSlruDesc, pageno);
      XLogSimpleInsertInt64(RM_MULTIXACT_ID, XLOG_MULTIXACT_ZERO_MEM_PAGE, pageno);
      LWLockRelease(lock);
    }
    // Compute the number of items till end of current page.
    difference = MULTIXACT_MEMBERS_PER_PAGE - offset % MULTIXACT_MEMBERS_PER_PAGE >>> 0;
    // Advance to next page.  OK if nmembers goes negative.
    nmembers = ((nmembers >>> 0) - difference) >>> 0 | 0;
    offset += difference;
  }
}

/**
 * GetOldestMultiXactId
 *
 * Return the oldest MultiXactId that's still possibly still seen as live by
 * any running transaction.  Older ones might still exist on disk, but they no
 * longer have any running member transaction.
 *
 * It's not safe to truncate MultiXact SLRU segments on the value returned by
 * this function; however, it can be set as the new relminmxid for any table
 * that VACUUM knows has no remaining MXIDs < the same value.  It is only safe
 * to truncate SLRUs when no table can possibly still have a referencing MXID.
 */
export function GetOldestMultiXactId(): MultiXactId {
  let oldestMXact: MultiXactId = 0;
  // This is the oldest valid value among all the OldestMemberMXactId[] and
  // OldestVisibleMXactId[] entries, or nextMXact if none are valid.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_SHARED);
  oldestMXact = MultiXactState.nextMXact;
  for (let i: number = 0; i < MaxBackends + max_prepared_xacts; i++) {
    let thisoldest: MultiXactId = 0;
    thisoldest = OldestMemberMXactId[i];
    if (thisoldest !== 0 && MultiXactIdPrecedes(thisoldest, oldestMXact)) {
      oldestMXact = thisoldest;
    }
  }
  for (let i: number = 0; i < MaxBackends; i++) {
    let thisoldest: MultiXactId = 0;
    thisoldest = OldestVisibleMXactId[i];
    if (thisoldest !== 0 && MultiXactIdPrecedes(thisoldest, oldestMXact)) {
      oldestMXact = thisoldest;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  return oldestMXact;
}

/**
 * Calculate the oldest member offset and install it in MultiXactState, where
 * it can be used to adjust multixid freezing cutoffs.
 */
export function SetOldestOffset(): void {
  let oldestMultiXactId: MultiXactId = 0;
  let nextMXact: MultiXactId = 0;
  const oldestOffset = [0]; // placate compiler
  let nextOffset: MultiXactOffset = 0;
  let oldestOffsetKnown: boolean = false;
  // NB: Have to prevent concurrent truncation, we might otherwise try to
  // lookup an oldestMulti that's concurrently getting truncated away.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 41).lock, LW_SHARED);
  // Read relevant fields from shared memory.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_SHARED);
  oldestMultiXactId = MultiXactState.oldestMultiXactId;
  nextMXact = MultiXactState.nextMXact;
  nextOffset = MultiXactState.nextOffset;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  // Determine the offset of the oldest multixact.  Normally, we can read
  // the offset from the multixact itself, but there's an important special
  // case: if there are no multixacts in existence at all, oldestMXact
  // obviously can't point to one.  It will instead point to the multixact
  // ID that will be assigned the next time one is needed.
  if (oldestMultiXactId === nextMXact) {
    // When the next multixact gets created, it will be stored at the next
    // offset.
    oldestOffset[0] = nextOffset;
    oldestOffsetKnown = true;
  } else {
    // Look up the offset at which the oldest existing multixact's members
    // are stored.  If we cannot find it, be careful not to fail, and
    // leave oldestOffset unchanged.  oldestOffset is initialized to zero
    // at system startup, which prevents truncating members until a proper
    // value is calculated.
    //
    // (We had bugs in early releases of PostgreSQL 9.3.X and 9.4.X where
    // the supposedly-earliest multixact might not really exist.  Those
    // should be long gone by now, so this should not fail, but let's
    // still be defensive.)
    oldestOffsetKnown = find_multixact_start(oldestMultiXactId, oldestOffset);
    if (oldestOffsetKnown) {
      ereport(14, $c, 2483, 'SetOldestOffset')?.(errmsg_internal("oldest MultiXactId member is at offset %lu", oldestOffset[0]));
    } else {
      ereport(15, $c, 2487, 'SetOldestOffset')?.(errmsg("MultiXact member truncation is disabled because oldest checkpointed MultiXact %u does not exist on disk", oldestMultiXactId));
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 41).lock);
  // Install the computed value
  if (oldestOffsetKnown) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_EXCLUSIVE);
    MultiXactState.oldestOffset = oldestOffset[0];
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  }
}

/**
 * Find the starting offset of the given MultiXactId.
 *
 * Returns false if the file containing the multi does not exist on disk.
 * Otherwise, returns true and sets *result to the starting member offset.
 *
 * This function does not prevent concurrent truncation, so if that's
 * required, the caller has to protect against that.
 */
export function find_multixact_start(multi_in: MultiXactId, result: Arr<MultiXactOffset>): boolean {
  const multi = scalarBox("u32", multi_in);
  let offset: MultiXactOffset = 0;
  let pageno: bigint = 0n;
  let entryno: number = 0;
  let slotno: number = 0;
  let offptr$: Arr<MultiXactOffset> = null, offptr = 0;
  pageno = MultiXactIdToOffsetPage(multi[0]);
  entryno = MultiXactIdToOffsetEntry(multi[0]);
  // Write out dirty data, so PhysicalPageExists can work correctly.
  SimpleLruWriteAll(MultiXactOffsetSlruDesc, true);
  SimpleLruWriteAll(MultiXactMemberSlruDesc, true);
  if (!SimpleLruDoesPhysicalPageExist(MultiXactOffsetSlruDesc, pageno)) {
    return false;
  }
  // lock is acquired by SimpleLruReadPage_ReadOnly
  slotno = SimpleLruReadPage_ReadOnly(MultiXactOffsetSlruDesc, pageno, typed(multi, "u32"));
  offptr$ = arrAt(MultiXactOffsetSlruDesc.shared.page_buffer[slotno], "un64"), offptr = 0;
  offptr += entryno;
  offset = offptr$[offptr];
  LWLockRelease(SimpleLruGetBankLock(MultiXactOffsetSlruDesc, pageno));
  result[0] = offset;
  return true;
}

/**
 * GetMultiXactInfo
 *
 * Returns information about the current MultiXact state, as of:
 * multixacts: Number of MultiXacts (nextMultiXactId - oldestMultiXactId)
 * nextOffset: Next-to-be-assigned offset
 * oldestMultiXactId: Oldest MultiXact ID still in use
 * oldestOffset: Oldest offset still in use
 */
export function GetMultiXactInfo(multixacts: Arr<number>, nextOffset: Arr<MultiXactOffset>, oldestMultiXactId: Arr<MultiXactId>, oldestOffset: Arr<MultiXactOffset>): void {
  let nextMultiXactId: MultiXactId = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_SHARED);
  nextOffset[0] = MultiXactState.nextOffset;
  oldestMultiXactId[0] = MultiXactState.oldestMultiXactId;
  nextMultiXactId = MultiXactState.nextMXact;
  oldestOffset[0] = MultiXactState.oldestOffset;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  multixacts[0] = (nextMultiXactId - oldestMultiXactId[0]) >>> 0;
}

/**
 * Multixact members can be removed once the multixacts that refer to them
 * are older than every datminmxid.  autovacuum_multixact_freeze_max_age and
 * vacuum_multixact_freeze_table_age work together to make sure we never have
 * too many multixacts; we hope that, at least under normal circumstances,
 * this will also be sufficient to keep us from using too many offsets.
 * However, if the average multixact has many members, we might accumulate a
 * large amount of members, consuming disk space, while still using few enough
 * multixids that the multixid limits fail to trigger relminmxid advancement
 * by VACUUM.
 *
 * To prevent that, if the members space usage exceeds a threshold
 * (MULTIXACT_MEMBER_LOW_THRESHOLD), we effectively reduce
 * autovacuum_multixact_freeze_max_age to a value just less than the number of
 * multixacts in use.  We hope that this will quickly trigger autovacuuming on
 * the table or tables with the oldest relminmxid, thus allowing datminmxid
 * values to advance and removing some members.
 *
 * As the amount of the member space in use grows, we become more aggressive
 * in clamping this value.  That not only causes autovacuum to ramp up, but
 * also makes any manual vacuums the user issues more aggressive.  This
 * happens because vacuum_get_cutoffs() will clamp the freeze table and the
 * minimum freeze age cutoffs based on the effective
 * autovacuum_multixact_freeze_max_age this function returns.  At the extreme,
 * when the members usage reaches MULTIXACT_MEMBER_HIGH_THRESHOLD, we clamp
 * freeze_max_age to zero, and every vacuum of any table will freeze every
 * multixact.
 */
export function MultiXactMemberFreezeThreshold(): number {
  const multixacts = [0];
  let victim_multixacts: number = 0;
  let fraction: number = 0;
  let result: number = 0;
  const oldestMultiXactId = [0];
  const oldestOffset = [0];
  const nextOffset = [0];
  let members: bigint = 0n;
  // Read the current offsets and multixact usage.
  GetMultiXactInfo(multixacts, nextOffset, oldestMultiXactId, oldestOffset);
  members = BigInt(nextOffset[0] - oldestOffset[0]);
  // If member space utilization is low, no special action is required.
  if (members <= 2000000000n) {
    return autovacuum_multixact_freeze_max_age;
  }
  // Compute a target for relminmxid advancement.  The number of multixacts
  // we try to eliminate from the system is based on how far we are past
  // MULTIXACT_MEMBER_LOW_THRESHOLD.
  //
  // The way this formula works is that when members is exactly at the low
  // threshold, fraction = 0.0, and we set freeze_max_age equal to
  // mxid_age(oldestMultiXactId).  As members grows further, towards the
  // high threshold, fraction grows linearly from 0.0 to 1.0, and the result
  // shrinks from mxid_age(oldestMultiXactId) to 0.  Beyond the high
  // threshold, fraction > 1.0 and the result is clamped to 0.
  fraction = Number(BigInt.asUintN(64, members - 2000000000n)) / (MULTIXACT_MEMBER_HIGH_THRESHOLD - MULTIXACT_MEMBER_LOW_THRESHOLD);
  // fraction could be > 1.0, but lowest possible freeze age is zero
  if (fraction >= 1) {
    return 0;
  }
  victim_multixacts = Math.trunc(multixacts[0] * fraction) >>> 0;
  result = (multixacts[0] - victim_multixacts) >>> 0 | 0;
  // Clamp to autovacuum_multixact_freeze_max_age, so that we never make
  // autovacuum less aggressive than it would otherwise be.
  return result < autovacuum_multixact_freeze_max_age ? result : autovacuum_multixact_freeze_max_age;
}

/** Delete members segments older than newOldestOffset */
export function PerformMembersTruncation(newOldestOffset: MultiXactOffset): void {
  // We step back one entry to avoid passing a cutoff page that hasn't been
  // created yet in the rare case that oldestOffset would be the first item
  // on a page and oldestOffset == nextOffset.  In that case, if we didn't
  // subtract one, we'd trigger SimpleLruTruncate's wraparound detection.
  if (newOldestOffset <= 1) {
    return;
  }
  SimpleLruTruncate(MultiXactMemberSlruDesc, MXOffsetToMemberPage(newOldestOffset - 1));
}

/** Delete offsets segments older than newOldestMulti */
export function PerformOffsetsTruncation(newOldestMulti: MultiXactId): void {
  // Like in PerformMembersTruncation(), step back one entry to avoid
  // passing a cutoff page that hasn't been created yet.
  SimpleLruTruncate(MultiXactOffsetSlruDesc, MultiXactIdToOffsetPage(PreviousMultiXactId(newOldestMulti)));
}

/**
 * Remove all MultiXactOffset and MultiXactMember segments before the oldest
 * ones still of interest.
 *
 * This is only called on a primary as part of vacuum (via
 * vac_truncate_clog()). During recovery truncation is done by replaying
 * truncation WAL records logged here.
 *
 * newOldestMulti is the oldest currently required multixact, newOldestMultiDB
 * is one of the databases preventing newOldestMulti from increasing.
 */
export function TruncateMultiXact(newOldestMulti: MultiXactId, newOldestMultiDB: Oid): void {
  let oldestMulti: MultiXactId = 0;
  let nextMulti: MultiXactId = 0;
  const newOldestOffset = [0];
  let nextOffset: MultiXactOffset = 0;
  // We can only allow one truncation to happen at once. Otherwise parts of
  // members might vanish while we're doing lookups or similar. There's no
  // need to have an interlock with creating new multis or such, since those
  // are constrained by the limits (which only grow, never shrink).
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 41).lock, LW_EXCLUSIVE);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_SHARED);
  nextMulti = MultiXactState.nextMXact;
  nextOffset = MultiXactState.nextOffset;
  oldestMulti = MultiXactState.oldestMultiXactId;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  // Make sure to only attempt truncation if there's values to truncate
  // away. In normal processing values shouldn't go backwards, but there's
  // some corner cases (due to bugs) where that's possible.
  if (MultiXactIdPrecedesOrEquals(newOldestMulti, oldestMulti)) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 41).lock);
    return;
  }
  // Compute up to where to truncate MultiXactMember. Lookup the
  // corresponding member offset for newOldestMulti for that.
  if (newOldestMulti === nextMulti) {
    // there are NO MultiXacts
    newOldestOffset[0] = nextOffset;
  } else if (!find_multixact_start(newOldestMulti, newOldestOffset)) {
    ereport(15, $c, 2740, 'TruncateMultiXact')?.(errmsg("cannot truncate up to MultiXact %u because it does not exist on disk, skipping truncation", newOldestMulti));
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 41).lock);
    return;
  }
  // On crash, MultiXactIdCreateFromMembers() can leave behind multixids
  // that were not yet written out and hence have zero offset on disk. If
  // such a multixid becomes oldestMulti, we won't be able to look up its
  // offset. That should be rare, so we don't try to do anything smart about
  // it. Just skip the truncation, and hope that by the next truncation
  // attempt, oldestMulti has advanced to a valid multixid.
  if (newOldestOffset[0] === 0) {
    ereport(15, $c, 2757, 'TruncateMultiXact')?.(errmsg("cannot truncate up to MultiXact %u because it has invalid offset, skipping truncation", newOldestMulti));
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 41).lock);
    return;
  }
  elog(14, $c, 2764, 'TruncateMultiXact')?.("performing multixact truncation: oldestMulti %u (offsets segment %lx), oldestOffset %lu (members segment %lx)", newOldestMulti, MultiXactIdToOffsetSegment(newOldestMulti), newOldestOffset[0], MXOffsetToMemberSegment(newOldestOffset[0]));
  // Do truncation, and the WAL logging of the truncation, in a critical
  // section. That way offsets/members cannot get out of sync anymore, i.e.
  // once consistent the newOldestMulti will always exist in members, even
  // if we crashed in the wrong moment.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // Prevent checkpoints from being scheduled concurrently. This is critical
  // because otherwise a truncation record might not be replayed after a
  // crash/basebackup, even though the state of the data directory would
  // require it.
  MyProc.delayChkptFlags |= DELAY_CHKPT_START;
  // WAL log truncation
  WriteMTruncateXlogRec(newOldestMultiDB, newOldestMulti, newOldestOffset[0]);
  // Update in-memory limits before performing the truncation, while inside
  // the critical section: Have to do it before truncation, to prevent
  // concurrent lookups of those values. Has to be inside the critical
  // section as otherwise a future call to this function would error out,
  // while looking up the oldest member in offsets, if our caller crashes
  // before updating the limits.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 13).lock, LW_EXCLUSIVE);
  MultiXactState.oldestMultiXactId = newOldestMulti;
  MultiXactState.oldestMultiXactDB = newOldestMultiDB;
  MultiXactState.oldestOffset = newOldestOffset[0];
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 13).lock);
  // First truncate members
  PerformMembersTruncation(newOldestOffset[0]);
  // Then offsets
  PerformOffsetsTruncation(newOldestMulti);
  MyProc.delayChkptFlags &= ~DELAY_CHKPT_START;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 41).lock);
}

/**
 * Decide whether a MultiXactOffset page number is "older" for truncation
 * purposes.  Analogous to CLOGPagePrecedes().
 *
 * Offsetting the values is optional, because MultiXactIdPrecedes() has
 * translational symmetry.
 */
export function MultiXactOffsetPagePrecedes(page1: bigint, page2: bigint): boolean {
  let multi1: MultiXactId = 0;
  let multi2: MultiXactId = 0;
  multi1 = Number(BigInt.asUintN(32, page1)) * MULTIXACT_OFFSETS_PER_PAGE >>> 0;
  multi1 = (multi1 + ((FirstMultiXactId + 1) >>> 0)) >>> 0;
  multi2 = Number(BigInt.asUintN(32, page2)) * MULTIXACT_OFFSETS_PER_PAGE >>> 0;
  multi2 = (multi2 + ((FirstMultiXactId + 1) >>> 0)) >>> 0;
  return MultiXactIdPrecedes(multi1, multi2) && MultiXactIdPrecedes(multi1, multi2 + MULTIXACT_OFFSETS_PER_PAGE - 1 >>> 0);
}

/**
 * Decide whether a MultiXactMember page number is "older" for truncation
 * purposes.  There is no "invalid offset number" and members never wrap
 * around, so use the numbers verbatim.
 */
export function MultiXactMemberPagePrecedes(page1: bigint, page2: bigint): boolean {
  return page1 < page2;
}

export function MultiXactOffsetIoErrorDetail(opaque_data: any): number {
  const multixid: MultiXactId = asArr(opaque_data, "u32")[0];
  return errdetail("Could not access offset of multixact %u.", multixid);
}

export function MultiXactMemberIoErrorDetail(opaque_data: any): number {
  const context: MultiXactMemberSlruReadContext = opaque_data;
  if (context.multi !== 0) {
    return errdetail("Could not access member of multixact %u at offset %lu.", context.multi, context.offset);
  } else {
    return errdetail("Could not access multixact member at offset %lu.", context.offset);
  }
}

/**
 * Write a TRUNCATE xlog record
 *
 * We must flush the xlog record to disk before returning --- see notes in
 * TruncateCLOG().
 */
export function WriteMTruncateXlogRec(oldestMultiDB: Oid, oldestMulti: MultiXactId, oldestOffset: MultiXactOffset): void {
  let recptr: XLogRecPtr = 0;
  const xlrec = xl_multixact_truncate.alloc();
  xlrec.oldestMultiDB = oldestMultiDB;
  xlrec.oldestMulti = oldestMulti;
  xlrec.oldestOffset = oldestOffset;
  XLogBeginInsert();
  XLogRegisterData(xlrec, SizeOfMultiXactTruncate);
  recptr = XLogInsert(RM_MULTIXACT_ID, XLOG_MULTIXACT_TRUNCATE_ID);
  XLogFlush(recptr);
}

/** MULTIXACT resource manager's routines */
export function multixact_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  // Backup blocks are not used in multixact records
  if (info === XLOG_MULTIXACT_ZERO_OFF_PAGE) {
    const pageno = scalarBox("i64", 0n);
    pageno[0] = peek(record.record.main_data, "i64");
    SimpleLruZeroAndWritePage(MultiXactOffsetSlruDesc, pageno[0]);
  } else if (info === XLOG_MULTIXACT_ZERO_MEM_PAGE) {
    const pageno = scalarBox("i64", 0n);
    pageno[0] = peek(record.record.main_data, "i64");
    SimpleLruZeroAndWritePage(MultiXactMemberSlruDesc, pageno[0]);
  } else if (info === XLOG_MULTIXACT_CREATE_ID) {
    const xlrec: xl_multixact_create = xl_multixact_create.of(record.record.main_data);
    let max_xid: TransactionId = 0;
    let i: number = 0;
    // Store the data back into the SLRU files
    RecordNewMultiXact(xlrec.mid, xlrec.moff, xlrec.nmembers, xlrec.members);
    // Make sure nextMXact/nextOffset are beyond what this record has
    MultiXactAdvanceNextMXact(NextMultiXactId(xlrec.mid), xlrec.moff + xlrec.nmembers);
    // Make sure nextXid is beyond any XID mentioned in the record. This
    // should be unnecessary, since any XID found here ought to have other
    // evidence in the XLOG, but let's be safe.
    max_xid = record.record.header.xl_xid;
    for (i = 0; i < xlrec.nmembers; i++) {
      if (TransactionIdPrecedes(max_xid, MultiXactMember.at(xlrec.members, i).xid)) {
        max_xid = MultiXactMember.at(xlrec.members, i).xid;
      }
    }
    AdvanceNextFullTransactionIdPastXid(max_xid);
  } else if (info === XLOG_MULTIXACT_TRUNCATE_ID) {
    const xlrec = xl_multixact_truncate.alloc();
    memcpy(xlrec, record.record.main_data, SizeOfMultiXactTruncate);
    elog(14, $c, 2959, 'multixact_redo')?.("replaying multixact truncation: oldestMulti %u (offsets segment %lx), oldestOffset %lu (members segment %lx)", xlrec.oldestMulti, MultiXactIdToOffsetSegment(xlrec.oldestMulti), xlrec.oldestOffset, MXOffsetToMemberSegment(xlrec.oldestOffset));
    // should not be required, but more than cheap enough
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 41).lock, LW_EXCLUSIVE);
    // Advance the horizon values, so they're current at the end of
    // recovery.
    SetMultiXactIdLimit(xlrec.oldestMulti, xlrec.oldestMultiDB);
    PerformMembersTruncation(xlrec.oldestOffset);
    PerformOffsetsTruncation(xlrec.oldestMulti);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 41).lock);
  } else {
    throw elog(24, $c, 2982, 'multixact_redo')("multixact_redo: unknown op code %u", info);
  }
}

/** Entrypoint for sync.c to sync offsets files. */
export function multixactoffsetssyncfiletag(ftag: FileTag, path: Ptr): number {
  return SlruSyncFileTag(MultiXactOffsetSlruDesc, ftag, path);
}

/** Entrypoint for sync.c to sync members files. */
export function multixactmemberssyncfiletag(ftag: FileTag, path: Ptr): number {
  return SlruSyncFileTag(MultiXactMemberSlruDesc, ftag, path);
}
