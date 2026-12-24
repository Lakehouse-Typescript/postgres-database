// commit_ts.c
//   PostgreSQL commit timestamp manager
//
// This module is a pg_xact-like system that stores the commit timestamp
// for each transaction.
//
// XLOG interactions: this module generates an XLOG record whenever a new
// CommitTs page is initialized to zeroes.  Other writes of CommitTS come
// from recording of transaction commit in xact.c, which generates its own
// XLOG records for these events and will re-perform the status update on
// redo; so we need make no additional XLOG entry here.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/commit_ts.c
import { heap_form_tuple } from '../common/heaptuple.ts';
import { SimpleLruAutotuneBuffers, SimpleLruDoesPhysicalPageExist, SimpleLruReadPage, SimpleLruReadPage_ReadOnly, SimpleLruRequestWithOpts, SimpleLruTruncate, SimpleLruWriteAll, SimpleLruZeroAndWritePage, SimpleLruZeroPage, SlruScanDirCbDeleteAll, SlruScanDirCbReportPresence, SlruScanDirectory, SlruSyncFileTag, check_slru_buffers } from './slru.ts';
import { TransamVariables } from './varsup.ts';
import { RecoveryInProgress } from './xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData, XLogSimpleInsertInt64 } from './xloginsert.ts';
import { InRecovery } from './xlogutils.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { errcode, errdetail, errhint, errmsg } from '../../utils/error/elog.ts';
import { get_call_result_type } from '../../utils/fmgr/funcapi.ts';
import { commit_timestamp_buffers } from '../../utils/init/globals.ts';
import { Mode } from '../../utils/init/miscinit.ts';
import { SetConfigOption } from '../../utils/misc/guc.ts';
import { COMMIT_TS_TRUNCATE, COMMIT_TS_ZEROPAGE, SizeOfCommitTsTruncate, xl_commit_ts_truncate } from '../../../include/access/commit_ts.ts';
import { RM_COMMIT_TS_ID } from '../../../include/access/rmgr.ts';
import { SlruDesc, SlruOpts } from '../../../include/access/slru.ts';
import { SimpleLruGetBankLock } from '../../../include/access/slru.inline.ts';
import { FirstNormalTransactionId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { ReadNextTransactionId, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { TYPEFUNC_COMPOSITE } from '../../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { InvalidReplOriginId } from '../../../include/replication/origin.ts';
import { LWLockPadded, LWTRANCHE_COMMITTS_BUFFER, LWTRANCHE_COMMITTS_SLRU, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { SYNC_HANDLER_COMMIT_TS } from '../../../include/storage/sync.ts';
import { PGC_POSTMASTER, PGC_S_DYNAMIC_DEFAULT, PGC_S_OVERRIDE } from '../../../include/utils/guc.ts';
import { TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { pg_atomic_write_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Mem, Ptr, View, allocator, asArr, asView, fillAs, globalRef, memcpy, newArray, newBytes, peek, reserve, reserved, scalarBox, struct, subArr, typed, viewRef } from '../../../runtime/c.ts';
import { DatumGetTransactionId, ObjectIdGetDatum, TransactionIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { ReplOriginId } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { LWLock } from '../../../include/storage/lwlock.ts';
import type { FileTag } from '../../../include/storage/sync.ts';
import type { GucSource } from '../../../include/utils/guc.ts';

export const COMMIT_TS_XACTS_PER_PAGE = 819;
export const SizeOfCommitTimestampEntry = 10;

/**
 * We need 8+2 bytes per xact.  Note that enlarging this struct might mean
 * the largest possible file name is more than 5 chars long; see
 * SlruScanDirectory.
 */
export class CommitTimestampEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get time(): TimestampTz { return this.$m.getI64(this.$o); }
  set time(v: TimestampTz) { this.$m.setI64(this.$o, v); }
  get nodeid(): ReplOriginId { return this.$m.getU16(this.$o + 8); }
  set nodeid(v: ReplOriginId) { this.$m.setU16(this.$o + 8, v); }
  static of(p: any): CommitTimestampEntry { return p === null || p.constructor === CommitTimestampEntry ? p : p.$m !== undefined ? new CommitTimestampEntry(p.$m, p.$o) : asView(CommitTimestampEntry, p); }
  static at(p: Ptr, i: number): CommitTimestampEntry { return new CommitTimestampEntry(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): CommitTimestampEntry { return new CommitTimestampEntry(p.$m, p.$o + n); }
  static alloc(n: number = 16): CommitTimestampEntry { const o = reserve(n); return new CommitTimestampEntry(reserved, o); }
  static palloc(n: number = 16): CommitTimestampEntry { const o = allocator.take(allocator.current(), n); return new CommitTimestampEntry(reserved, o); }
  static $size = 16;
}

/**
 * We keep a cache of the last value set in shared memory.
 *
 * This is also good place to keep the activation status.  We keep this
 * separate from the GUC so that the standby can activate the module if the
 * primary has it active independently of the value of the GUC.
 *
 * This is protected by CommitTsLock.  In some places, we use commitTsActive
 * without acquiring the lock; where this happens, a comment explains the
 * rationale for it.
 */
export class CommitTimestampShared extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xidLastCommit(): TransactionId { return this.$m.getU32(this.$o); }
  set xidLastCommit(v: TransactionId) { this.$m.setU32(this.$o, v); }
  get dataLastCommit(): CommitTimestampEntry { return new CommitTimestampEntry(this.$m, this.$o + 8); }
  set dataLastCommit(v: CommitTimestampEntry) { this.dataLastCommit.$set(v); }
  get commitTsActive(): boolean { return this.$m.getBool(this.$o + 24); }
  set commitTsActive(v: boolean) { this.$m.setBool(this.$o + 24, v); }
  static of(p: any): CommitTimestampShared { return p === null || p.constructor === CommitTimestampShared ? p : p.$m !== undefined ? new CommitTimestampShared(p.$m, p.$o) : asView(CommitTimestampShared, p); }
  static at(p: Ptr, i: number): CommitTimestampShared { return new CommitTimestampShared(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): CommitTimestampShared { return new CommitTimestampShared(p.$m, p.$o + n); }
  static alloc(n: number = 32): CommitTimestampShared { const o = reserve(n); return new CommitTimestampShared(reserved, o); }
  static palloc(n: number = 32): CommitTimestampShared { const o = allocator.take(allocator.current(), n); return new CommitTimestampShared(reserved, o); }
  static $size = 32;
}

/** For error reports. */
const $c = 'commit_ts.c';

// Defines for CommitTs page sizes.  A page is the same BLCKSZ as is used
// everywhere else in Postgres.
//
// Note: because TransactionIds are 32 bits and wrap around at 0xFFFFFFFF,
// CommitTs page numbering also wraps around at
// 0xFFFFFFFF/COMMIT_TS_XACTS_PER_PAGE, and CommitTs segment numbering at
// 0xFFFFFFFF/COMMIT_TS_XACTS_PER_PAGE/SLRU_PAGES_PER_SEGMENT.  We need take no
// explicit notice of that fact in this module, except when comparing segment
// and page numbers in TruncateCommitTs (see CommitTsPagePrecedes).

// We need 8+2 bytes per xact.  Note that enlarging this struct might mean
// the largest possible file name is more than 5 chars long; see
// SlruScanDirectory.

/**
 * Although we return an int64 the actual value can't currently exceed
 * 0xFFFFFFFF/COMMIT_TS_XACTS_PER_PAGE.
 */
export function TransactionIdToCTsPage(xid: TransactionId): bigint {
  return BigInt(xid) / 819n;
}

// Link to shared-memory data structures for CommitTs control
export const CommitTsShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: CommitTsShmemRequest, init_fn: CommitTsShmemInit });
export const CommitTsSlruDesc: SlruDesc = new SlruDesc();

// We keep a cache of the last value set in shared memory.
//
// This is also good place to keep the activation status.  We keep this
// separate from the GUC so that the standby can activate the module if the
// primary has it active independently of the value of the GUC.
//
// This is protected by CommitTsLock.  In some places, we use commitTsActive
// without acquiring the lock; where this happens, a comment explains the
// rationale for it.
export let commitTsShared: CommitTimestampShared = null;
export function set_commitTsShared(v: CommitTimestampShared): CommitTimestampShared { return (commitTsShared = v); }

// GUC variable
export let track_commit_timestamp: boolean = false;
export function set_track_commit_timestamp(v: boolean): boolean { return (track_commit_timestamp = v); }

/**
 * TransactionTreeSetCommitTsData
 *
 * Record the final commit timestamp of transaction entries in the commit log
 * for a transaction and its subtransaction tree, as efficiently as possible.
 *
 * xid is the top level transaction id.
 *
 * subxids is an array of xids of length nsubxids, representing subtransactions
 * in the tree of xid. In various cases nsubxids may be zero.
 * The reason why tracking just the parent xid commit timestamp is not enough
 * is that the subtrans SLRU does not stay valid across crashes (it's not
 * permanent) so we need to keep the information about them here. If the
 * subtrans implementation changes in the future, we might want to revisit the
 * decision of storing timestamp info for each subxid.
 */
export function TransactionTreeSetCommitTsData(xid: TransactionId, nsubxids: number, subxids: Arr<TransactionId>, timestamp: TimestampTz, nodeid: ReplOriginId): void {
  let i: number = 0;
  let headxid: TransactionId = 0;
  let newestXact: TransactionId = 0;
  // No-op if the module is not active.
  //
  // An unlocked read here is fine, because in a standby (the only place
  // where the flag can change in flight) this routine is only called by the
  // recovery process, which is also the only process which can change the
  // flag.
  if (!commitTsShared.commitTsActive) {
    return;
  }
  // Figure out the latest Xid in this batch: either the last subxid if
  // there's any, otherwise the parent xid.
  if (nsubxids > 0) {
    newestXact = subxids[nsubxids - 1];
  } else {
    newestXact = xid;
  }
  // We split the xids to set the timestamp to in groups belonging to the
  // same SLRU page; the first element in each such set is its head.  The
  // first group has the main XID as the head; subsequent sets use the first
  // subxid not on the previous page as head.  This way, we only have to
  // lock/modify each SLRU page once.
  headxid = xid;
  i = 0;
  for (;;) {
    const pageno: bigint = TransactionIdToCTsPage(headxid);
    let j: number = 0;
    for (j = i; j < nsubxids; j++) {
      if (TransactionIdToCTsPage(subxids[j]) !== pageno) {
        break;
      }
    }
    // subxids[i..j] are on the same page as the head
    SetXidCommitTsInPage(headxid, j - i, subArr(subxids, i), timestamp, nodeid, pageno);
    // if we wrote out all subxids, we're done.
    if (j >= nsubxids) {
      break;
    }
    // Set the new head and skip over it, as well as over the subxids we
    // just wrote.
    headxid = subxids[j];
    i = j + 1;
  }
  // update the cached value in shared memory
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 39).lock, LW_EXCLUSIVE);
  commitTsShared.xidLastCommit = xid;
  commitTsShared.$m.setI64(commitTsShared.$o + 8 /* dataLastCommit.time */, timestamp);
  commitTsShared.$m.setU16(commitTsShared.$o + 16 /* dataLastCommit.nodeid */, nodeid);
  // and move forwards our endpoint, if needed
  if (TransactionIdPrecedes(TransamVariables.newestCommitTsXid, newestXact)) {
    TransamVariables.newestCommitTsXid = newestXact;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
}

/**
 * Record the commit timestamp of transaction entries in the commit log for all
 * entries on a single page.  Atomic only on this page.
 */
export function SetXidCommitTsInPage(xid_in: TransactionId, nsubxids: number, subxids: Arr<TransactionId>, ts: TimestampTz, nodeid: ReplOriginId, pageno: bigint): void {
  const xid = scalarBox("u32", xid_in);
  const lock: LWLock = SimpleLruGetBankLock(CommitTsSlruDesc, pageno);
  let slotno: number = 0;
  let i: number = 0;
  LWLockAcquire(lock, LW_EXCLUSIVE);
  slotno = SimpleLruReadPage(CommitTsSlruDesc, pageno, true, typed(xid, "u32"));
  TransactionIdSetCommitTs(xid[0], ts, nodeid, slotno);
  for (i = 0; i < nsubxids; i++) {
    TransactionIdSetCommitTs(subxids[i], ts, nodeid, slotno);
  }
  CommitTsSlruDesc.shared.page_dirty[slotno] = true;
  LWLockRelease(lock);
}

/**
 * Sets the commit timestamp of a single transaction.
 *
 * Caller must hold the correct SLRU bank lock, will be held at exit
 */
export function TransactionIdSetCommitTs(xid: TransactionId, ts: TimestampTz, nodeid: ReplOriginId, slotno: number): void {
  const entryno: number = xid % 819 | 0;
  const entry = CommitTimestampEntry.alloc();
  entry.time = ts;
  entry.nodeid = nodeid;
  memcpy(CommitTsSlruDesc.shared.page_buffer[slotno].$add(SizeOfCommitTimestampEntry * entryno), entry, SizeOfCommitTimestampEntry);
}

/**
 * Interrogate the commit timestamp of a transaction.
 *
 * The return value indicates whether a commit timestamp record was found for
 * the given xid.  The timestamp value is returned in *ts (which may not be
 * null), and the origin node for the Xid is returned in *nodeid, if it's not
 * null.
 */
export function TransactionIdGetCommitTsData(xid_in: TransactionId, ts: Arr<TimestampTz>, nodeid: Arr<ReplOriginId>): boolean {
  const xid = scalarBox("u32", xid_in);
  const pageno: bigint = TransactionIdToCTsPage(xid[0]);
  const entryno: number = xid[0] % 819 | 0;
  let slotno: number = 0;
  let oldestCommitTsXid: TransactionId = 0;
  let newestCommitTsXid: TransactionId = 0;
  if (xid[0] === 0) {
    throw ereport(21, $c, 294, 'TransactionIdGetCommitTsData')(errcode(50856066), errmsg("cannot retrieve commit timestamp for transaction %u", xid[0]));
  } else if (!(xid[0] >= 3)) {
    // frozen and bootstrap xids are always committed far in the past
    ts[0] = 0n;
    if (nodeid) {
      nodeid[0] = InvalidReplOriginId;
    }
    return false;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 39).lock, LW_SHARED);
  // Error if module not enabled
  if (!commitTsShared.commitTsActive) {
    error_commit_ts_disabled();
  }
  // If we're asked for the cached value, return that.  Otherwise, fall
  // through to read from SLRU.
  if (commitTsShared.xidLastCommit === xid[0]) {
    ts[0] = commitTsShared.$m.getI64(commitTsShared.$o + 8 /* dataLastCommit.time */);
    if (nodeid) {
      nodeid[0] = commitTsShared.$m.getU16(commitTsShared.$o + 16 /* dataLastCommit.nodeid */);
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
    return ts[0] !== 0n;
  }
  oldestCommitTsXid = TransamVariables.oldestCommitTsXid;
  newestCommitTsXid = TransamVariables.newestCommitTsXid;
  // neither is invalid, or both are
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
  // Return empty if the requested value is outside our valid range.
  if (oldestCommitTsXid === 0 || TransactionIdPrecedes(xid[0], oldestCommitTsXid) || TransactionIdPrecedes(newestCommitTsXid, xid[0])) {
    ts[0] = 0n;
    if (nodeid) {
      nodeid[0] = InvalidReplOriginId;
    }
    return false;
  }
  // lock is acquired by SimpleLruReadPage_ReadOnly
  slotno = SimpleLruReadPage_ReadOnly(CommitTsSlruDesc, pageno, typed(xid, "u32"));
  const entry = CommitTimestampEntry.alloc();
  memcpy(entry, CommitTsSlruDesc.shared.page_buffer[slotno].$add(SizeOfCommitTimestampEntry * entryno), SizeOfCommitTimestampEntry);
  ts[0] = entry.time;
  if (nodeid) {
    nodeid[0] = entry.nodeid;
  }
  LWLockRelease(SimpleLruGetBankLock(CommitTsSlruDesc, pageno));
  return ts[0] !== 0n;
}

/**
 * Return the Xid of the latest committed transaction.  (As far as this module
 * is concerned, anyway; it's up to the caller to ensure the value is useful
 * for its purposes.)
 *
 * ts and nodeid are filled with the corresponding data; they can be passed
 * as NULL if not wanted.
 */
export function GetLatestCommitTsData(ts: Arr<TimestampTz>, nodeid: Arr<ReplOriginId>): TransactionId {
  let xid: TransactionId = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 39).lock, LW_SHARED);
  // Error if module not enabled
  if (!commitTsShared.commitTsActive) {
    error_commit_ts_disabled();
  }
  xid = commitTsShared.xidLastCommit;
  if (ts) {
    ts[0] = commitTsShared.$m.getI64(commitTsShared.$o + 8 /* dataLastCommit.time */);
  }
  if (nodeid) {
    nodeid[0] = commitTsShared.$m.getU16(commitTsShared.$o + 16 /* dataLastCommit.nodeid */);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
  return xid;
}

export function error_commit_ts_disabled(): void {
  throw ereport(21, $c, 392, 'error_commit_ts_disabled')(errcode(325), errmsg("could not get commit timestamp data"), RecoveryInProgress() ? errhint("Make sure the configuration parameter \"%s\" is set on the primary server.", "track_commit_timestamp") : errhint("Make sure the configuration parameter \"%s\" is set.", "track_commit_timestamp"));
}

/** SQL-callable wrapper to obtain commit time of a transaction */
export function pg_xact_commit_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const xid: TransactionId = DatumGetTransactionId(fcinfo.args[0].value);
  const ts = [0n];
  let found: boolean = false;
  found = TransactionIdGetCommitTsData(xid, ts, null);
  if (!found) {
    fcinfo.isnull = true;
    return 0;
  }
  return TimestampTzGetDatum(ts[0]);
}

/**
 * pg_last_committed_xact
 *
 * SQL-callable wrapper to obtain some information about the latest
 * committed transaction: transaction ID, timestamp and replication
 * origin.
 */
export function pg_last_committed_xact(fcinfo: FunctionCallInfoBaseData): Datum {
  let xid: TransactionId = 0;
  const nodeid = [0];
  const ts = [0n];
  const tupdesc = [null] as Arr<TupleDescData>;
  let htup: HeapTupleData = null;
  // and construct a tuple with our data
  xid = GetLatestCommitTsData(ts, nodeid);
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 443, 'pg_last_committed_xact')("return type must be a row type");
  }
  const nulls = newArray(3, false);
  const values = newArray<Datum>(3, 0);
  if (!(xid >= 3)) {
    fillAs(nulls, "bool", 1, 3);
  } else {
    values[0] = TransactionIdGetDatum(xid);
    nulls[0] = false;
    values[1] = TimestampTzGetDatum(ts[0]);
    nulls[1] = false;
    values[2] = ObjectIdGetDatum(nodeid[0]);
    nulls[2] = false;
  }
  htup = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(htup);
}

/**
 * pg_xact_commit_timestamp_origin
 *
 * SQL-callable wrapper to obtain commit timestamp and replication origin
 * of a given transaction.
 */
export function pg_xact_commit_timestamp_origin(fcinfo: FunctionCallInfoBaseData): Datum {
  const xid: TransactionId = DatumGetTransactionId(fcinfo.args[0].value);
  const nodeid = [0];
  const ts = [0n];
  const tupdesc = [null] as Arr<TupleDescData>;
  let htup: HeapTupleData = null;
  let found: boolean = false;
  found = TransactionIdGetCommitTsData(xid, ts, nodeid);
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 487, 'pg_xact_commit_timestamp_origin')("return type must be a row type");
  }
  const nulls = newArray(2, false);
  const values = newArray<Datum>(2, 0);
  if (!found) {
    fillAs(nulls, "bool", 1, 2);
  } else {
    values[0] = TimestampTzGetDatum(ts[0]);
    nulls[0] = false;
    values[1] = ObjectIdGetDatum(nodeid[0]);
    nulls[1] = false;
  }
  htup = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(htup);
}

/**
 * Number of shared CommitTS buffers.
 *
 * If asked to autotune, use 2MB for every 1GB of shared buffers, up to 8MB.
 * Otherwise just cap the configured amount to be between 16 and the maximum
 * allowed.
 */
export function CommitTsShmemBuffers(): number {
  // auto-tune based on shared buffers
  if (commit_timestamp_buffers === 0) {
    return SimpleLruAutotuneBuffers(512, 1024);
  }
  return (16 > commit_timestamp_buffers ? 16 : commit_timestamp_buffers) < 131072 ? 16 > commit_timestamp_buffers ? 16 : commit_timestamp_buffers : 131072;
}

/**
 * Register CommitTs shared memory needs at system startup (postmaster start
 * or standalone backend)
 */
export function CommitTsShmemRequest(arg: any): void {
  // If auto-tuning is requested, now is the time to do it
  if (commit_timestamp_buffers === 0) {
    const buf = newBytes(32);
    pg_snprintf(buf, 32, "%d", CommitTsShmemBuffers());
    SetConfigOption($("commit_timestamp_buffers"), buf, PGC_POSTMASTER, PGC_S_DYNAMIC_DEFAULT);
    // We prefer to report this value's source as PGC_S_DYNAMIC_DEFAULT.
    // However, if the DBA explicitly set commit_timestamp_buffers = 0 in
    // the config file, then PGC_S_DYNAMIC_DEFAULT will fail to override
    // that and we must force the matter with PGC_S_OVERRIDE.
    if (commit_timestamp_buffers === 0) {
      // failed to apply it?
      SetConfigOption($("commit_timestamp_buffers"), buf, PGC_POSTMASTER, PGC_S_OVERRIDE);
    }
  }
  SimpleLruRequestWithOpts(struct(SlruOpts, { name_: $("commit_timestamp"), desc: CommitTsSlruDesc, nslots: CommitTsShmemBuffers(), sync_handler: SYNC_HANDLER_COMMIT_TS, Dir: $("pg_commit_ts"), long_segment_names: false, PagePrecedes: CommitTsPagePrecedes, errdetail_for_io_error: commit_ts_errdetail_for_io_error, buffer_tranche_id: LWTRANCHE_COMMITTS_BUFFER, bank_tranche_id: LWTRANCHE_COMMITTS_SLRU }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("CommitTs shared"), size: CommitTimestampShared.$size, ptr: viewRef(globalRef(() => commitTsShared, (v) => { commitTsShared = v; }, "ptr"), CommitTimestampShared) }));
}

export function CommitTsShmemInit(arg: any): void {
  commitTsShared.xidLastCommit = InvalidTransactionId;
  commitTsShared.$m.setI64(commitTsShared.$o + 8 /* dataLastCommit.time */, -9223372036854775808n);
  commitTsShared.$m.setU16(commitTsShared.$o + 16 /* dataLastCommit.nodeid */, InvalidReplOriginId);
  commitTsShared.commitTsActive = false;
}

/** GUC check_hook for commit_timestamp_buffers */
export function check_commit_ts_buffers(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  return check_slru_buffers($("commit_timestamp_buffers"), newval);
}

/**
 * This function must be called ONCE on system install.
 *
 * (The CommitTs directory is assumed to have been created by initdb, and
 * CommitTsShmemInit must have been called already.)
 */
export function BootStrapCommitTs(): void {
  // Nothing to do here at present, unlike most other SLRU modules; segments
  // are created when the server is started with this module enabled. See
  // ActivateCommitTs.
}

/**
 * This must be called ONCE during postmaster or standalone-backend startup,
 * after StartupXLOG has initialized TransamVariables->nextXid.
 */
export function StartupCommitTs(): void {
  ActivateCommitTs();
}

/**
 * This must be called ONCE during postmaster or standalone-backend startup,
 * after recovery has finished.
 */
export function CompleteCommitTsInitialization(): void {
  // If the feature is not enabled, turn it off for good.  This also removes
  // any leftover data.
  //
  // Conversely, we activate the module if the feature is enabled.  This is
  // necessary for primary and standby as the activation depends on the
  // control file contents at the beginning of recovery or when a
  // XLOG_PARAMETER_CHANGE is replayed.
  if (!track_commit_timestamp) {
    DeactivateCommitTs();
  } else {
    ActivateCommitTs();
  }
}

/**
 * Activate or deactivate CommitTs' upon reception of a XLOG_PARAMETER_CHANGE
 * XLog record during recovery.
 */
export function CommitTsParameterChange(newvalue: boolean, oldvalue: boolean): void {
  // If the commit_ts module is disabled in this server and we get word from
  // the primary server that it is enabled there, activate it so that we can
  // replay future WAL records involving it; also mark it as active on
  // pg_control.  If the old value was already set, we already did this, so
  // don't do anything.
  //
  // If the module is disabled in the primary, disable it here too, unless
  // the module is enabled locally.
  //
  // Note this only runs in the recovery process, so an unlocked read is
  // fine.
  if (newvalue) {
    if (!commitTsShared.commitTsActive) {
      ActivateCommitTs();
    }
  } else if (commitTsShared.commitTsActive) {
    DeactivateCommitTs();
  }
}

/**
 * Activate this module whenever necessary.
 *   This must happen during postmaster or standalone-backend startup,
 *   or during WAL replay anytime the track_commit_timestamp setting is
 *   changed in the primary.
 *
 * The reason why this SLRU needs separate activation/deactivation functions is
 * that it can be enabled/disabled during start and the activation/deactivation
 * on the primary is propagated to the standby via replay. Other SLRUs don't
 * have this property and they can be just initialized during normal startup.
 *
 * This is in charge of creating the currently active segment, if it's not
 * already there.  The reason for this is that the server might have been
 * running with this module disabled for a while and thus might have skipped
 * the normal creation point.
 */
export function ActivateCommitTs(): void {
  let xid: TransactionId = 0;
  let pageno: bigint = 0n;
  // During bootstrap, we should not register commit timestamps so skip the
  // activation in this case.
  if (Mode === BootstrapProcessing) {
    return;
  }
  // If we've done this already, there's nothing to do
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 39).lock, LW_EXCLUSIVE);
  if (commitTsShared.commitTsActive) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
    return;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
  xid = Number(BigInt.asUintN(32, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */)));
  pageno = TransactionIdToCTsPage(xid);
  // Re-Initialize our idea of the latest page number.
  pg_atomic_write_u64(CommitTsSlruDesc.shared.latest_page_number, BigInt.asUintN(64, pageno));
  // If CommitTs is enabled, but it wasn't in the previous server run, we
  // need to set the oldest and newest values to the next Xid; that way, we
  // will not try to read data that might not have been set.
  //
  // XXX does this have a problem if a server is started with commitTs
  // enabled, then started with commitTs disabled, then restarted with it
  // enabled again?  It doesn't look like it does, because there should be a
  // checkpoint that sets the value to InvalidTransactionId at end of
  // recovery; and so any chance of injecting new transactions without
  // CommitTs values would occur after the oldestCommitTsXid has been set to
  // Invalid temporarily.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 39).lock, LW_EXCLUSIVE);
  if (TransamVariables.oldestCommitTsXid === InvalidTransactionId) {
    TransamVariables.oldestCommitTsXid = TransamVariables.newestCommitTsXid = ReadNextTransactionId();
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
  // Create the current segment file, if necessary
  if (!SimpleLruDoesPhysicalPageExist(CommitTsSlruDesc, pageno)) {
    SimpleLruZeroAndWritePage(CommitTsSlruDesc, pageno);
  }
  // Change the activation status in shared memory.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 39).lock, LW_EXCLUSIVE);
  commitTsShared.commitTsActive = true;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
}

/**
 * Deactivate this module.
 *
 * This must be called when the track_commit_timestamp parameter is turned off.
 * This happens during postmaster or standalone-backend startup, or during WAL
 * replay.
 *
 * Resets CommitTs into invalid state to make sure we don't hand back
 * possibly-invalid data; also removes segments of old data.
 */
export function DeactivateCommitTs(): void {
  // Cleanup the status in the shared memory.
  //
  // We reset everything in the commitTsShared record to prevent user from
  // getting confusing data about last committed transaction on the standby
  // when the module was activated repeatedly on the primary.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 39).lock, LW_EXCLUSIVE);
  commitTsShared.commitTsActive = false;
  commitTsShared.xidLastCommit = InvalidTransactionId;
  commitTsShared.$m.setI64(commitTsShared.$o + 8 /* dataLastCommit.time */, -9223372036854775808n);
  commitTsShared.$m.setU16(commitTsShared.$o + 16 /* dataLastCommit.nodeid */, InvalidReplOriginId);
  TransamVariables.oldestCommitTsXid = InvalidTransactionId;
  TransamVariables.newestCommitTsXid = InvalidTransactionId;
  // Remove *all* files.  This is necessary so that there are no leftover
  // files; in the case where this feature is later enabled after running
  // with it disabled for some time there may be a gap in the file sequence.
  // (We can probably tolerate out-of-sequence files, as they are going to
  // be overwritten anyway when we wrap around, but it seems better to be
  // tidy.)
  //
  // Note that we do this with CommitTsLock acquired in exclusive mode. This
  // is very heavy-handed, but since this routine can only be called in the
  // replica and should happen very rarely, we don't worry too much about
  // it.  Note also that no process should be consulting this SLRU if we
  // have just deactivated it.
  SlruScanDirectory(CommitTsSlruDesc, SlruScanDirCbDeleteAll, null);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
}

/** Perform a checkpoint --- either during shutdown, or on-the-fly */
export function CheckPointCommitTs(): void {
  // Write dirty CommitTs pages to disk.  This may result in sync requests
  // queued for later handling by ProcessSyncRequests(), as part of the
  // checkpoint.
  SimpleLruWriteAll(CommitTsSlruDesc, true);
}

/**
 * Make sure that CommitTs has room for a newly-allocated XID.
 *
 * NB: this is called while holding XidGenLock.  We want it to be very fast
 * most of the time; even when it's not so fast, no actual I/O need happen
 * unless we're forced to write out a dirty CommitTs or xlog page to make room
 * in shared memory.
 *
 * NB: the current implementation relies on track_commit_timestamp being
 * PGC_POSTMASTER.
 */
export function ExtendCommitTs(newestXact: TransactionId): void {
  let pageno: bigint = 0n;
  let lock: LWLock = null;
  // Nothing to do if module not enabled.  Note we do an unlocked read of
  // the flag here, which is okay because this routine is only called from
  // GetNewTransactionId, which is never called in a standby.
  if (!commitTsShared.commitTsActive) {
    return;
  }
  // No work except at first XID of a page.  But beware: just after
  // wraparound, the first XID of page zero is FirstNormalTransactionId.
  if (newestXact % 819 !== 0 && newestXact !== 3) {
    return;
  }
  pageno = TransactionIdToCTsPage(newestXact);
  lock = SimpleLruGetBankLock(CommitTsSlruDesc, pageno);
  LWLockAcquire(lock, LW_EXCLUSIVE);
  // Zero the page ...
  SimpleLruZeroPage(CommitTsSlruDesc, pageno);
  // and make a WAL entry about that, unless we're in REDO
  if (!InRecovery) {
    XLogSimpleInsertInt64(RM_COMMIT_TS_ID, COMMIT_TS_ZEROPAGE, pageno);
  }
  LWLockRelease(lock);
}

/**
 * Remove all CommitTs segments before the one holding the passed
 * transaction ID.
 *
 * Note that we don't need to flush XLOG here.
 */
export function TruncateCommitTs(oldestXact: TransactionId): void {
  const cutoffPage = scalarBox("i64", 0n);
  // The cutoff point is the start of the segment containing oldestXact. We
  // pass the *page* containing oldestXact to SimpleLruTruncate.
  cutoffPage[0] = TransactionIdToCTsPage(oldestXact);
  // Check to see if there's any files that could be removed
  if (!SlruScanDirectory(CommitTsSlruDesc, SlruScanDirCbReportPresence, typed(cutoffPage, "i64"))) {
    return; // nothing to remove
  }
  // Write XLOG record
  WriteTruncateXlogRec(cutoffPage[0], oldestXact);
  // Now we can remove the old CommitTs segment(s)
  SimpleLruTruncate(CommitTsSlruDesc, cutoffPage[0]);
}

/** Set the limit values between which commit TS can be consulted. */
export function SetCommitTsLimit(oldestXact: TransactionId, newestXact: TransactionId): void {
  // Be careful not to overwrite values that are either further into the
  // "future" or signal a disabled committs.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 39).lock, LW_EXCLUSIVE);
  if (TransamVariables.oldestCommitTsXid !== InvalidTransactionId) {
    if (TransactionIdPrecedes(TransamVariables.oldestCommitTsXid, oldestXact)) {
      TransamVariables.oldestCommitTsXid = oldestXact;
    }
    if (TransactionIdPrecedes(newestXact, TransamVariables.newestCommitTsXid)) {
      TransamVariables.newestCommitTsXid = newestXact;
    }
  } else {
    TransamVariables.oldestCommitTsXid = oldestXact;
    TransamVariables.newestCommitTsXid = newestXact;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
}

/** Move forwards the oldest commitTS value that can be consulted */
export function AdvanceOldestCommitTsXid(oldestXact: TransactionId): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 39).lock, LW_EXCLUSIVE);
  if (TransamVariables.oldestCommitTsXid !== InvalidTransactionId && TransactionIdPrecedes(TransamVariables.oldestCommitTsXid, oldestXact)) {
    TransamVariables.oldestCommitTsXid = oldestXact;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 39).lock);
}

/**
 * Decide whether a commitTS page number is "older" for truncation purposes.
 * Analogous to CLOGPagePrecedes().
 *
 * At default BLCKSZ, (1 << 31) % COMMIT_TS_XACTS_PER_PAGE == 128.  This
 * introduces differences compared to CLOG and the other SLRUs having (1 <<
 * 31) % per_page == 0.  This function never tests exactly
 * TransactionIdPrecedes(x-2^31, x).  When the system reaches xidStopLimit,
 * there are two possible counts of page boundaries between oldestXact and the
 * latest XID assigned, depending on whether oldestXact is within the first
 * 128 entries of its page.  Since this function doesn't know the location of
 * oldestXact within page2, it returns false for one page that actually is
 * expendable.  This is a wider (yet still negligible) version of the
 * truncation opportunity that CLOGPagePrecedes() cannot recognize.
 *
 * For the sake of a worked example, number entries with decimal values such
 * that page1==1 entries range from 1.0 to 1.999.  Let N+0.15 be the number of
 * pages that 2^31 entries will span (N is an integer).  If oldestXact=N+2.1,
 * then the final safe XID assignment leaves newestXact=1.95.  We keep page 2,
 * because entry=2.85 is the border that toggles whether entries precede the
 * last entry of the oldestXact page.  While page 2 is expendable at
 * oldestXact=N+2.1, it would be precious at oldestXact=N+2.9.
 */
export function CommitTsPagePrecedes(page1: bigint, page2: bigint): boolean {
  let xid1: TransactionId = 0;
  let xid2: TransactionId = 0;
  xid1 = Number(BigInt.asUintN(32, page1)) * COMMIT_TS_XACTS_PER_PAGE >>> 0;
  xid1 = (xid1 + ((FirstNormalTransactionId + 1) >>> 0)) >>> 0;
  xid2 = Number(BigInt.asUintN(32, page2)) * COMMIT_TS_XACTS_PER_PAGE >>> 0;
  xid2 = (xid2 + ((FirstNormalTransactionId + 1) >>> 0)) >>> 0;
  return TransactionIdPrecedes(xid1, xid2) && TransactionIdPrecedes(xid1, xid2 + COMMIT_TS_XACTS_PER_PAGE - 1 >>> 0);
}

export function commit_ts_errdetail_for_io_error(opaque_data: any): number {
  const xid: TransactionId = asArr(opaque_data, "u32")[0];
  return errdetail("Could not access commit timestamp of transaction %u.", xid);
}

/** Write a TRUNCATE xlog record */
export function WriteTruncateXlogRec(pageno: bigint, oldestXid: TransactionId): void {
  const xlrec = xl_commit_ts_truncate.alloc();
  xlrec.pageno = pageno;
  xlrec.oldestXid = oldestXid;
  XLogBeginInsert();
  XLogRegisterData(xlrec, SizeOfCommitTsTruncate);
  XLogInsert(RM_COMMIT_TS_ID, COMMIT_TS_TRUNCATE);
}

/** CommitTS resource manager's routines */
export function commit_ts_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  // Backup blocks are not used in commit_ts records
  if (info === COMMIT_TS_ZEROPAGE) {
    const pageno = scalarBox("i64", 0n);
    pageno[0] = peek(record.record.main_data, "i64");
    SimpleLruZeroAndWritePage(CommitTsSlruDesc, pageno[0]);
  } else if (info === COMMIT_TS_TRUNCATE) {
    const trunc: xl_commit_ts_truncate = xl_commit_ts_truncate.of(record.record.main_data);
    AdvanceOldestCommitTsXid(trunc.oldestXid);
    // During XLOG replay, latest_page_number isn't set up yet; insert a
    // suitable value to bypass the sanity test in SimpleLruTruncate.
    pg_atomic_write_u64(CommitTsSlruDesc.shared.latest_page_number, BigInt.asUintN(64, trunc.pageno));
    SimpleLruTruncate(CommitTsSlruDesc, trunc.pageno);
  } else {
    throw elog(24, $c, 1025, 'commit_ts_redo')("commit_ts_redo: unknown op code %u", info);
  }
}

/** Entrypoint for sync.c to sync commit_ts files. */
export function committssyncfiletag(ftag: FileTag, path: Ptr): number {
  return SlruSyncFileTag(CommitTsSlruDesc, ftag, path);
}
