// xlogprefetcher.c
//   Prefetching support for recovery.
//
// Portions Copyright (c) 2022-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/transam/xlogprefetcher.c
//
// This module provides a drop-in replacement for an XLogReader that tries to
// minimize I/O stalls by looking ahead in the WAL.  If blocks that will be
// accessed in the near future are not already in the buffer pool, it initiates
// I/Os that might complete before the caller eventually needs the data.  When
// referenced blocks are found in the buffer pool already, the buffer is
// recorded in the decoded record so that XLogReadBufferForRedo() can try to
// avoid a second buffer mapping table lookup.
//
// Currently, only the main fork is considered for prefetching.  Currently,
// prefetching is only effective on systems where PrefetchBuffer() does
// something useful (mainly Linux).
import { XLogBeginRead, XLogNextRecord, XLogReadAhead, XLogReleasePreviousRecord } from './xlogreader.ts';
import { PrefetchSharedBuffer } from '../../storage/buffer/bufmgr.ts';
import { io_direct_flags } from '../../storage/file/fd.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { smgrexists, smgrnblocks, smgropen } from '../../storage/smgr/smgr.ts';
import { GetCurrentTimestamp } from '../../utils/adt/timestamp.ts';
import { format_elog_string, pre_format_elog_string } from '../../utils/error/elog.ts';
import { InitMaterializedSRF } from '../../utils/fmgr/funcapi.ts';
import { MyBackendType } from '../../utils/init/miscinit.ts';
import { set_GUC_check_errdetail_string } from '../../utils/misc/guc.ts';
import { tuplestore_putvalues } from '../../utils/sort/tuplestore.ts';
import { RM_DBASE_ID, RM_SMGR_ID, RM_XLOG_ID } from '../../../include/access/rmgr.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { RECOVERY_PREFETCH_ON, RECOVERY_PREFETCH_TRY } from '../../../include/access/xlogprefetcher.ts';
import { XLogReaderHasQueuedRecordOrError } from '../../../include/access/xlogreader.inline.ts';
import { BKPBLOCK_WILL_INIT, XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { XLOG_CHECKPOINT_SHUTDOWN, XLOG_END_OF_RECOVERY } from '../../../include/catalog/pg_control.ts';
import { XLOG_SMGR_CREATE, XLOG_SMGR_TRUNCATE, xl_smgr_create, xl_smgr_truncate } from '../../../include/catalog/storage_xlog.ts';
import { XLOG_DBASE_CREATE_FILE_COPY, xl_dbase_create_file_copy_rec } from '../../../include/commands/dbcommands_xlog.ts';
import { InvalidRelFileNumber, MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { dlist_head, dlist_node } from '../../../include/lib/ilist.ts';
import { dlist_delete, dlist_init, dlist_is_empty, dlist_push_head, dlist_tail_node } from '../../../include/lib/ilist.inline.ts';
import { B_STARTUP } from '../../../include/miscadmin.ts';
import { pg_atomic_uint64 } from '../../../include/port/atomics.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { PrefetchBufferResult } from '../../../include/storage/bufmgr.ts';
import { BufferIsValid } from '../../../include/storage/bufmgr.inline.ts';
import { IO_DIRECT_DATA } from '../../../include/storage/fd.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE } from '../../../include/utils/hsearch.ts';
import { TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { pg_atomic_init_u64, pg_atomic_read_u64, pg_atomic_write_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, addrOf, allocOf, allocator, asView, bare, containerOf, elemAt, fieldBox, globalRef, intPtr, memset, newArray, owned, reserve, reserved, setArr, setPlain, sizeof, struct, viewRef, zeroArr } from '../../../runtime/c.ts';
import { Int32GetDatum, Int64GetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_destroy, hash_search } from '../../../runtime/hash.ts';
import { errno } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { abort } from '../../../runtime/process.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { DecodedBkpBlock, DecodedXLogRecord, XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { XLogRecord } from '../../../include/access/xlogrecord.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { SMgrRelationData } from '../../../include/storage/smgr.ts';
import type { GucSource } from '../../../include/utils/guc.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const XLOGPREFETCHER_STATS_DISTANCE = 8192;
export const XLOGPREFETCHER_SEQ_WINDOW_SIZE = 4;
export const PG_STAT_GET_RECOVERY_PREFETCH_COLS = 10;
export const XLOGPREFETCHER_DISTANCE_MULTIPLIER = 4;

/** Enum used to report whether an IO should be started. */

export const LRQ_NEXT_NO_IO: number = 0;
export const LRQ_NEXT_IO: number = 1;
export const LRQ_NEXT_AGAIN: number = 2;

export type LsnReadQueueNextStatus = number;

export type LsnReadQueueNextFun = (a0: number, a1: Arr<XLogRecPtr>) => number;

/**
 * A simple circular queue of LSNs, using to control the number of
 * (potentially) inflight IOs.  This stands in for a later more general IO
 * control mechanism, which is why it has the apparently unnecessary
 * indirection through a function pointer.
 */
export class LsnReadQueue extends Struct {
  next: (a0: number, a1: Arr<XLogRecPtr>) => number = null;
  lrq_private: number = 0;
  max_inflight: number = 0;
  inflight: number = 0;
  completed: number = 0;
  head: number = 0;
  tail: number = 0;
  size: number = 0;
  queue: LsnReadQueue_queue[] = null;
  $copy(s: any): void { this.next = s.next; this.lrq_private = s.lrq_private; this.max_inflight = s.max_inflight; this.inflight = s.inflight; this.completed = s.completed; this.head = s.head; this.tail = s.tail; this.size = s.size; }
  $clear(): void { this.next = null; this.lrq_private = 0; this.max_inflight = 0; this.inflight = 0; this.completed = 0; this.head = 0; this.tail = 0; this.size = 0; }
  static at(p: LsnReadQueue, i: number): LsnReadQueue { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["next", 0, "ptr", 0], ["lrq_private", 8, "un64", 0], ["max_inflight", 16, "u32", 0], ["inflight", 20, "u32", 0], ["completed", 24, "u32", 0], ["head", 28, "u32", 0], ["tail", 32, "u32", 0], ["size", 36, "u32", 0], ["queue", 40, "obj[]", -1, () => LsnReadQueue_queue]];
}

export class LsnReadQueue_queue extends Struct {
  io: boolean = false;
  lsn$v: XLogRecPtr = 0;
  lsn$p: Arr<XLogRecPtr> = null;
  get lsn(): XLogRecPtr { const p = this.lsn$p; return p === null ? this.lsn$v : p[0]; }
  set lsn(v: XLogRecPtr) { const p = this.lsn$p; if (p === null) this.lsn$v = v; else p[0] = v; }
  get lsn$(): Arr<XLogRecPtr> { return (this.lsn$p ??= fieldBox(this.lsn$v, "un64")); }
  $copy(s: any): void { this.io = s.io; this.lsn = s.lsn; }
  $clear(): void { this.io = false; this.lsn = 0; }
  static at(p: LsnReadQueue_queue, i: number): LsnReadQueue_queue { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["io", 0, "bool", 0], ["lsn", 8, "un64", 0]];
}

/**
 * A prefetcher.  This is a mechanism that wraps an XLogReader, prefetching
 * blocks that will be soon be referenced, to try to avoid IO stalls.
 */
export class XLogPrefetcher extends Struct {
  reader: XLogReaderState = null;
  record: DecodedXLogRecord = null;
  next_block_id: number = 0;
  next_stats_shm_lsn: XLogRecPtr = 0;
  filter_table: HTAB = null;
  filter_queue: dlist_head = new dlist_head();
  recent_rlocator: RelFileLocator = RelFileLocator.array(4);
  recent_block: Arr<BlockNumber> = new Uint32Array(4);
  recent_idx: number = 0;
  no_readahead_until: XLogRecPtr = 0;
  streaming_read: LsnReadQueue = null;
  begin_ptr: XLogRecPtr = 0;
  reconfigure_count: number = 0;
  $copy(s: any): void { this.reader = s.reader; this.record = s.record; this.next_block_id = s.next_block_id; this.next_stats_shm_lsn = s.next_stats_shm_lsn; this.filter_table = s.filter_table; this.filter_queue.$set(s.filter_queue); setArr(this.recent_rlocator, s.recent_rlocator, 4); setArr(this.recent_block, s.recent_block, 4); this.recent_idx = s.recent_idx; this.no_readahead_until = s.no_readahead_until; this.streaming_read = s.streaming_read; this.begin_ptr = s.begin_ptr; this.reconfigure_count = s.reconfigure_count; }
  $clear(): void { this.reader = null; this.record = null; this.next_block_id = 0; this.next_stats_shm_lsn = 0; this.filter_table = null; this.filter_queue.$zero(); zeroArr(this.recent_rlocator, "mem", 4, null); zeroArr(this.recent_block, "u32", 4, null); this.recent_idx = 0; this.no_readahead_until = 0; this.streaming_read = null; this.begin_ptr = 0; this.reconfigure_count = 0; }
  static at(p: XLogPrefetcher, i: number): XLogPrefetcher { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 160;
  static $layout: Layout = [["reader", 0, "ptr", 0], ["record", 8, "ptr", 0], ["next_block_id", 16, "i32", 0], ["next_stats_shm_lsn", 24, "un64", 0], ["filter_table", 32, "ptr", 0], ["filter_queue", 40, "obj", 0, () => dlist_head], ["recent_rlocator", 56, "mem[]", 4, () => RelFileLocator], ["recent_block", 104, "u32[]", 4], ["recent_idx", 120, "i32", 0], ["no_readahead_until", 128, "un64", 0], ["streaming_read", 136, "ptr", 0], ["begin_ptr", 144, "un64", 0], ["reconfigure_count", 152, "i32", 0]];
}

/**
 * A temporary filter used to track block ranges that haven't been created
 * yet, whole relations that haven't been created yet, and whole relations
 * that (we assume) have already been dropped, or will be created by bulk WAL
 * operators.
 */
export class XLogPrefetcherFilter extends Struct {
  rlocator: RelFileLocator = RelFileLocator.alloc();
  filter_until_replayed: XLogRecPtr = 0;
  filter_from_block: BlockNumber = 0;
  link: dlist_node = owned(new dlist_node(), this);
  $copy(s: any): void { this.rlocator.$set(s.rlocator); this.filter_until_replayed = s.filter_until_replayed; this.filter_from_block = s.filter_from_block; this.link.$set(s.link); }
  $clear(): void { memset(this.rlocator, 0, RelFileLocator.$size); this.filter_until_replayed = 0; this.filter_from_block = 0; this.link.$zero(); }
  static at(p: XLogPrefetcherFilter, i: number): XLogPrefetcherFilter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["rlocator", 0, "mem", 0, () => RelFileLocator], ["filter_until_replayed", 16, "un64", 0], ["filter_from_block", 24, "u32", 0], ["link", 32, "obj", 0, () => dlist_node]];
}

/** Counters exposed in shared memory for pg_stat_recovery_prefetch. */
export class XLogPrefetchStats extends bare(pg_atomic_uint64) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Prefetches initiated. */
  get prefetch(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 8); }
  set prefetch(v: pg_atomic_uint64) { this.prefetch.$set(v); }
  /** Blocks already in cache. */
  get hit(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 16); }
  set hit(v: pg_atomic_uint64) { this.hit.$set(v); }
  /** Zero-inited blocks skipped. */
  get skip_init(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 24); }
  set skip_init(v: pg_atomic_uint64) { this.skip_init.$set(v); }
  /** New/missing blocks filtered. */
  get skip_new(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 32); }
  set skip_new(v: pg_atomic_uint64) { this.skip_new.$set(v); }
  /** FPWs skipped. */
  get skip_fpw(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 40); }
  set skip_fpw(v: pg_atomic_uint64) { this.skip_fpw.$set(v); }
  /** Repeat accesses skipped. */
  get skip_rep(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 48); }
  set skip_rep(v: pg_atomic_uint64) { this.skip_rep.$set(v); }
  /** Number of WAL bytes ahead. */
  get wal_distance(): number { return this.$m.getI32(this.$o + 56); }
  set wal_distance(v: number) { this.$m.setI32(this.$o + 56, v); }
  /** Number of block references ahead. */
  get block_distance(): number { return this.$m.getI32(this.$o + 60); }
  set block_distance(v: number) { this.$m.setI32(this.$o + 60, v); }
  /** Number of I/Os in progress. */
  get io_depth(): number { return this.$m.getI32(this.$o + 64); }
  set io_depth(v: number) { this.$m.setI32(this.$o + 64, v); }
  static of(p: any): XLogPrefetchStats { return p === null || p.constructor === XLogPrefetchStats ? p : p.$m !== undefined ? new XLogPrefetchStats(p.$m, p.$o) : asView(XLogPrefetchStats, p); }
  static at(p: Ptr, i: number): XLogPrefetchStats { return new XLogPrefetchStats(p.$m, p.$o + i * 72); }
  static from(p: Ptr, n: number): XLogPrefetchStats { return new XLogPrefetchStats(p.$m, p.$o + n); }
  static alloc(n: number = 72): XLogPrefetchStats { const o = reserve(n); return new XLogPrefetchStats(reserved, o); }
  static palloc(n: number = 72): XLogPrefetchStats { const o = allocator.take(allocator.current(), n); return new XLogPrefetchStats(reserved, o); }
  static $size = 72;
}

/** For error reports. */
const $c = 'xlogprefetcher.c';

// Every time we process this much WAL, we'll update the values in
// pg_stat_recovery_prefetch.
// To detect repeated access to the same block and skip useless extra system
// calls, we remember a small window of recently prefetched blocks.
// When maintenance_io_concurrency is not saturated, we're prepared to look
// ahead up to N times that number of block references.
// Define to log internal debugging messages.
// #define XLOGPREFETCHER_DEBUG_LEVEL LOG
// GUCs
export let recovery_prefetch: number = RECOVERY_PREFETCH_TRY;
export function set_recovery_prefetch(v: number): number { return (recovery_prefetch = v); }

export let XLogPrefetchReconfigureCount: number = 0;
export function set_XLogPrefetchReconfigureCount(v: number): number { return (XLogPrefetchReconfigureCount = v); }

// Enum used to report whether an IO should be started.
// Type of callback that can decide which block to prefetch next.  For now
// there is only one.
// A simple circular queue of LSNs, using to control the number of
// (potentially) inflight IOs.  This stands in for a later more general IO
// control mechanism, which is why it has the apparently unnecessary
// indirection through a function pointer.
// A prefetcher.  This is a mechanism that wraps an XLogReader, prefetching
// blocks that will be soon be referenced, to try to avoid IO stalls.
// WAL reader and current reading state.
// When to publish stats.
// Book-keeping to avoid accessing blocks that don't exist yet.
// Book-keeping to avoid repeat prefetches.
// Book-keeping to disable prefetching temporarily.
// IO depth manager.
// A temporary filter used to track block ranges that haven't been created
// yet, whole relations that haven't been created yet, and whole relations
// that (we assume) have already been dropped, or will be created by bulk WAL
// operators.
// Counters exposed in shared memory for pg_stat_recovery_prefetch.
// Time of last reset.
// Prefetches initiated.
// Blocks already in cache.
// Zero-inited blocks skipped.
// New/missing blocks filtered.
// FPWs skipped.
// Repeat accesses skipped.
// Dynamic values
// Number of WAL bytes ahead.
// Number of block references ahead.
// Number of I/Os in progress.
export let SharedStats: XLogPrefetchStats = null;
export function set_SharedStats(v: XLogPrefetchStats): XLogPrefetchStats { return (SharedStats = v); }

export const XLogPrefetchShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: XLogPrefetchShmemRequest, init_fn: XLogPrefetchShmemInit });

export function lrq_alloc(max_distance: number, max_inflight: number, lrq_private: number, next: (a0: number, a1: Arr<XLogRecPtr>) => number): LsnReadQueue {
  let lrq: LsnReadQueue = null;
  let size: number = 0;
  size = (max_distance + 1) >>> 0; // full ring buffer has a gap
  lrq = allocOf(LsnReadQueue, 40 /* queue */ + LsnReadQueue_queue.$size * size);
  lrq.lrq_private = lrq_private;
  lrq.max_inflight = max_inflight;
  lrq.size = size;
  lrq.next = next;
  lrq.head = 0;
  lrq.tail = 0;
  lrq.inflight = 0;
  lrq.completed = 0;
  return lrq;
}

export function lrq_free(lrq: LsnReadQueue): void {
  pfree(lrq);
}

export function lrq_inflight(lrq: LsnReadQueue): number {
  return lrq.inflight;
}

export function lrq_completed(lrq: LsnReadQueue): number {
  return lrq.completed;
}

export function lrq_prefetch(lrq: LsnReadQueue): void {
  // Try to start as many IOs as we can within our limits.
  while (lrq.inflight < lrq.max_inflight && (lrq.inflight + lrq.completed) >>> 0 < (lrq.size - 1) >>> 0) {
    switch (lrq.next(lrq.lrq_private, lrq.queue[lrq.head].lsn$)) {
      case LRQ_NEXT_AGAIN:
        return;
      case LRQ_NEXT_IO:
        lrq.queue[lrq.head].io = true;
        lrq.inflight = (lrq.inflight + 1) >>> 0;
        break;
      case LRQ_NEXT_NO_IO:
        lrq.queue[lrq.head].io = false;
        lrq.completed = (lrq.completed + 1) >>> 0;
        break;
    }
    lrq.head = (lrq.head + 1) >>> 0;
    if (lrq.head === lrq.size) {
      lrq.head = 0;
    }
  }
}

export function lrq_complete_lsn(lrq: LsnReadQueue, lsn: XLogRecPtr): void {
  // We know that LSNs before 'lsn' have been replayed, so we can now assume
  // that any IOs that were started before then have finished.
  while (lrq.tail !== lrq.head && lrq.queue[lrq.tail].lsn < lsn) {
    if (lrq.queue[lrq.tail].io) {
      lrq.inflight = (lrq.inflight - 1) >>> 0;
    } else {
      lrq.completed = (lrq.completed - 1) >>> 0;
    }
    lrq.tail = (lrq.tail + 1) >>> 0;
    if (lrq.tail === lrq.size) {
      lrq.tail = 0;
    }
  }
}

export function XLogPrefetchShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("XLogPrefetchStats"), size: sizeof(XLogPrefetchStats), ptr: viewRef(globalRef(() => SharedStats, (v) => { SharedStats = v; }, "ptr"), XLogPrefetchStats) }));
}

export function XLogPrefetchShmemInit(arg: any): void {
  pg_atomic_init_u64(SharedStats, BigInt.asUintN(64, GetCurrentTimestamp()));
  pg_atomic_init_u64(SharedStats.prefetch, 0n);
  pg_atomic_init_u64(SharedStats.hit, 0n);
  pg_atomic_init_u64(SharedStats.skip_init, 0n);
  pg_atomic_init_u64(SharedStats.skip_new, 0n);
  pg_atomic_init_u64(SharedStats.skip_fpw, 0n);
  pg_atomic_init_u64(SharedStats.skip_rep, 0n);
}

/** Reset all counters to zero. */
export function XLogPrefetchResetStats(): void {
  pg_atomic_write_u64(SharedStats, BigInt.asUintN(64, GetCurrentTimestamp()));
  pg_atomic_write_u64(SharedStats.prefetch, 0n);
  pg_atomic_write_u64(SharedStats.hit, 0n);
  pg_atomic_write_u64(SharedStats.skip_init, 0n);
  pg_atomic_write_u64(SharedStats.skip_new, 0n);
  pg_atomic_write_u64(SharedStats.skip_fpw, 0n);
  pg_atomic_write_u64(SharedStats.skip_rep, 0n);
}

/** Called when any GUC is changed that affects prefetching. */
export function XLogPrefetchReconfigure(): void {
  XLogPrefetchReconfigureCount++;
}

/**
 * Increment a counter in shared memory.  This is equivalent to *counter++ on a
 * plain uint64 without any memory barrier or locking, except on platforms
 * where readers can't read uint64 without possibly observing a torn value.
 */
export function XLogPrefetchIncrement(counter: pg_atomic_uint64): void {
  pg_atomic_write_u64(counter, BigInt.asUintN(64, pg_atomic_read_u64(counter) + 1n));
}

/**
 * Create a prefetcher that is ready to begin prefetching blocks referenced by
 * WAL records.
 */
export function XLogPrefetcherAllocate(reader: XLogReaderState): XLogPrefetcher {
  let prefetcher: XLogPrefetcher = null;
  prefetcher = new XLogPrefetcher();
  prefetcher.reader = reader;
  const ctl = new HASHCTL();
  ctl.keysize = RelFileLocator.$size;
  ctl.entrysize = XLogPrefetcherFilter.$size, ctl.$entry = XLogPrefetcherFilter;
  prefetcher.filter_table = hash_create($("XLogPrefetcherFilterTable"), 1024n, ctl, HASH_ELEM | HASH_BLOBS);
  dlist_init(prefetcher.filter_queue);
  SharedStats.wal_distance = 0;
  SharedStats.block_distance = 0;
  SharedStats.io_depth = 0;
  // First usage will cause streaming_read to be allocated.
  prefetcher.reconfigure_count = XLogPrefetchReconfigureCount - 1;
  return prefetcher;
}

/** Destroy a prefetcher and release all resources. */
export function XLogPrefetcherFree(prefetcher: XLogPrefetcher): void {
  lrq_free(prefetcher.streaming_read);
  hash_destroy(prefetcher.filter_table);
  pfree(prefetcher);
}

/** Provide access to the reader. */
export function XLogPrefetcherGetReader(prefetcher: XLogPrefetcher): XLogReaderState {
  return prefetcher.reader;
}

/** Update the statistics visible in the pg_stat_recovery_prefetch view. */
export function XLogPrefetcherComputeStats(prefetcher: XLogPrefetcher): void {
  let io_depth: number = 0;
  let completed: number = 0;
  let wal_distance: bigint = 0n;
  // How far ahead of replay are we now?
  if (prefetcher.reader.decode_queue_tail) {
    wal_distance = BigInt(prefetcher.reader.decode_queue_tail.lsn - prefetcher.reader.decode_queue_head.lsn);
  } else {
    wal_distance = 0n;
  }
  // How many IOs are currently in flight and completed?
  io_depth = lrq_inflight(prefetcher.streaming_read);
  completed = lrq_completed(prefetcher.streaming_read);
  // Update the instantaneous stats visible in pg_stat_recovery_prefetch.
  SharedStats.io_depth = io_depth | 0;
  SharedStats.block_distance = (io_depth + completed) >>> 0 | 0;
  SharedStats.wal_distance = Number(BigInt.asIntN(32, wal_distance));
  prefetcher.next_stats_shm_lsn = prefetcher.reader.ReadRecPtr + XLOGPREFETCHER_STATS_DISTANCE;
}

/**
 * A callback that examines the next block reference in the WAL, and possibly
 * starts an IO so that a later read will be fast.
 *
 * Returns LRQ_NEXT_AGAIN if no more WAL data is available yet.
 *
 * Returns LRQ_NEXT_IO if the next block reference is for a main fork block
 * that isn't in the buffer pool, and the kernel has been asked to start
 * reading it to make a future read system call faster. An LSN is written to
 * *lsn, and the I/O will be considered to have completed once that LSN is
 * replayed.
 *
 * Returns LRQ_NEXT_NO_IO if we examined the next block reference and found
 * that it was already in the buffer pool, or we decided for various reasons
 * not to prefetch.
 */
export function XLogPrefetcherNextBlock(pgsr_private: number, lsn: Arr<XLogRecPtr>): number {
  const prefetcher: XLogPrefetcher = intPtr(pgsr_private);
  const reader: XLogReaderState = prefetcher.reader;
  const replaying_lsn: XLogRecPtr = reader.ReadRecPtr;
  // We keep track of the record and block we're up to between calls with
  // prefetcher->record and prefetcher->next_block_id.
  for (;;) {
    let record: DecodedXLogRecord = null;
    // Try to read a new future record, if we don't already have one.
    if (prefetcher.record === null) {
      let nonblocking: boolean = false;
      // If there are already records or an error queued up that could
      // be replayed, we don't want to block here.  Otherwise, it's OK
      // to block waiting for more data: presumably the caller has
      // nothing else to do.
      nonblocking = XLogReaderHasQueuedRecordOrError(reader);
      // Readahead is disabled until we replay past a certain point.
      if (nonblocking && replaying_lsn <= prefetcher.no_readahead_until) {
        return LRQ_NEXT_AGAIN;
      }
      record = XLogReadAhead(prefetcher.reader, nonblocking);
      if (record === null) {
        // We can't read any more, due to an error or lack of data in
        // nonblocking mode.  Don't try to read ahead again until
        // we've replayed everything already decoded.
        if (nonblocking && prefetcher.reader.decode_queue_tail !== null) {
          prefetcher.no_readahead_until = prefetcher.reader.decode_queue_tail.lsn;
        }
        return LRQ_NEXT_AGAIN;
      }
      // If prefetching is disabled, we don't need to analyze the record
      // or issue any prefetches.  We just need to cause one record to
      // be decoded.
      if (0 === 0) {
        lsn[0] = InvalidXLogRecPtr;
        return LRQ_NEXT_NO_IO;
      }
      // We have a new record to process.
      prefetcher.record = record;
      prefetcher.next_block_id = 0;
    } else {
      // Continue to process from last call, or last loop.
      record = prefetcher.record;
    }
    // Check for operations that require us to filter out block ranges, or
    // pause readahead completely.
    if (replaying_lsn < record.lsn) {
      const rmid: number = record.header.xl_rmid;
      const record_type: number = (record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
      if (rmid === RM_XLOG_ID) {
        if (record_type === XLOG_CHECKPOINT_SHUTDOWN || record_type === XLOG_END_OF_RECOVERY) {
          // These records might change the TLI.  Avoid potential
          // bugs if we were to allow "read TLI" and "replay TLI" to
          // differ without more analysis.
          prefetcher.no_readahead_until = record.lsn;
          // Fall through so we move past this record.
        }
      } else if (rmid === RM_DBASE_ID) {
        // When databases are created with the file-copy strategy,
        // there are no WAL records to tell us about the creation of
        // individual relations.
        if (record_type === XLOG_DBASE_CREATE_FILE_COPY) {
          const xlrec: xl_dbase_create_file_copy_rec = xl_dbase_create_file_copy_rec.of(record.main_data);
          const rlocator = RelFileLocator.alloc();
          rlocator.spcOid = InvalidOid;
          rlocator.dbOid = xlrec.db_id;
          rlocator.relNumber = InvalidRelFileNumber;
          // Don't try to prefetch anything in this database until
          // it has been created, or we might confuse the blocks of
          // different generations, if a database OID or
          // relfilenumber is reused.  It's also more efficient than
          // discovering that relations don't exist on disk yet with
          // ENOENT errors.
          XLogPrefetcherAddFilter(prefetcher, setPlain(RelFileLocator.alloc(), rlocator, 12), 0, record.lsn);
        }
      } else if (rmid === RM_SMGR_ID) {
        if (record_type === XLOG_SMGR_CREATE) {
          const xlrec: xl_smgr_create = xl_smgr_create.of(record.main_data);
          if ((xlrec.forkNum | 0) === MAIN_FORKNUM) {
            // Don't prefetch anything for this whole relation
            // until it has been created.  Otherwise we might
            // confuse the blocks of different generations, if a
            // relfilenumber is reused.  This also avoids the need
            // to discover the problem via extra syscalls that
            // report ENOENT.
            XLogPrefetcherAddFilter(prefetcher, setPlain(RelFileLocator.alloc(), xlrec, 12), 0, record.lsn);
          }
        } else if (record_type === XLOG_SMGR_TRUNCATE) {
          const xlrec: xl_smgr_truncate = xl_smgr_truncate.of(record.main_data);
          // Don't consider prefetching anything in the truncated
          // range until the truncation has been performed.
          XLogPrefetcherAddFilter(prefetcher, setPlain(RelFileLocator.alloc(), xlrec.rlocator, 12), xlrec.blkno, record.lsn);
        }
      }
    }
    // Scan the block references, starting where we left off last time.
    while (prefetcher.next_block_id <= record.max_block_id) {
      const block_id: number = prefetcher.next_block_id++;
      const block: DecodedBkpBlock = record.blocks[block_id];
      let reln: SMgrRelationData = null;
      if (!block.in_use) {
        continue;
      }
      // Record the LSN of this record.  When it's replayed,
      // LsnReadQueue will consider any IOs submitted for earlier LSNs
      // to be finished.
      lsn[0] = record.lsn;
      // We don't try to prefetch anything but the main fork for now.
      if ((block.forknum | 0) !== MAIN_FORKNUM) {
        return LRQ_NEXT_NO_IO;
      }
      // If there is a full page image attached, we won't be reading the
      // page, so don't bother trying to prefetch.
      if (block.has_image) {
        XLogPrefetchIncrement(SharedStats.skip_fpw);
        return LRQ_NEXT_NO_IO;
      }
      // There is no point in reading a page that will be zeroed.
      if (block.flags & BKPBLOCK_WILL_INIT) {
        XLogPrefetchIncrement(SharedStats.skip_init);
        return LRQ_NEXT_NO_IO;
      }
      // Should we skip prefetching this block due to a filter?
      if (XLogPrefetcherIsFiltered(prefetcher, setPlain(RelFileLocator.alloc(), block.rlocator, 12), block.blkno)) {
        XLogPrefetchIncrement(SharedStats.skip_new);
        return LRQ_NEXT_NO_IO;
      }
      // There is no point in repeatedly prefetching the same block.
      for (let i: number = 0; i < XLOGPREFETCHER_SEQ_WINDOW_SIZE; ++i) {
        if (block.blkno === prefetcher.recent_block[i] && (block.rlocator.relNumber === RelFileLocator.at(prefetcher.recent_rlocator, i).relNumber && block.rlocator.dbOid === RelFileLocator.at(prefetcher.recent_rlocator, i).dbOid && block.rlocator.spcOid === RelFileLocator.at(prefetcher.recent_rlocator, i).spcOid)) {
          // XXX If we also remembered where it was, we could set
          // recent_buffer so that recovery could skip smgropen()
          // and a buffer table lookup.
          XLogPrefetchIncrement(SharedStats.skip_rep);
          return LRQ_NEXT_NO_IO;
        }
      }
      setPlain(RelFileLocator.at(prefetcher.recent_rlocator, prefetcher.recent_idx), block.rlocator, 12);
      prefetcher.recent_block[prefetcher.recent_idx] = block.blkno;
      prefetcher.recent_idx = (prefetcher.recent_idx + 1) % XLOGPREFETCHER_SEQ_WINDOW_SIZE;
      // We could try to have a fast path for repeated references to the
      // same relation (with some scheme to handle invalidations
      // safely), but for now we'll call smgropen() every time.
      reln = smgropen(setPlain(RelFileLocator.alloc(), block.rlocator, 12), -1);
      // If the relation file doesn't exist on disk, for example because
      // we're replaying after a crash and the file will be created and
      // then unlinked by WAL that hasn't been replayed yet, suppress
      // further prefetching in the relation until this record is
      // replayed.
      if (!smgrexists(reln, MAIN_FORKNUM)) {
        XLogPrefetcherAddFilter(prefetcher, setPlain(RelFileLocator.alloc(), block.rlocator, 12), 0, record.lsn);
        XLogPrefetchIncrement(SharedStats.skip_new);
        return LRQ_NEXT_NO_IO;
      }
      // If the relation isn't big enough to contain the referenced
      // block yet, suppress prefetching of this block and higher until
      // this record is replayed.
      if (block.blkno >= smgrnblocks(reln, block.forknum)) {
        XLogPrefetcherAddFilter(prefetcher, setPlain(RelFileLocator.alloc(), block.rlocator, 12), block.blkno, record.lsn);
        XLogPrefetchIncrement(SharedStats.skip_new);
        return LRQ_NEXT_NO_IO;
      }
      let result = new PrefetchBufferResult();
      // Try to initiate prefetching.
      result.$set(PrefetchSharedBuffer(reln, block.forknum, block.blkno));
      if (BufferIsValid(result.recent_buffer)) {
        // Cache hit, nothing to do.
        XLogPrefetchIncrement(SharedStats.hit);
        block.prefetch_buffer = result.recent_buffer;
        return LRQ_NEXT_NO_IO;
      } else if (result.initiated_io) {
        // Cache miss, I/O (presumably) started.
        XLogPrefetchIncrement(SharedStats.prefetch);
        block.prefetch_buffer = InvalidBuffer;
        return LRQ_NEXT_IO;
      } else if ((io_direct_flags & IO_DIRECT_DATA) === 0) {
        // This shouldn't be possible, because we already determined
        // that the relation exists on disk and is big enough.
        // Something is wrong with the cache invalidation for
        // smgrexists(), smgrnblocks(), or the file was unlinked or
        // truncated beneath our feet?
        throw elog(21, $c, 796, 'XLogPrefetcherNextBlock')("could not prefetch relation %u/%u/%u block %u", reln.smgr_rlocator.spcOid, reln.smgr_rlocator.dbOid, reln.smgr_rlocator.relNumber, block.blkno);
      }
    }
    // Several callsites need to be able to read exactly one record
    // without any internal readahead.  Examples: PerformWalRecovery()
    // trying to read the first record that follows a checkpoint has emode
    // set to PANIC, which might otherwise cause XLogPageRead() to panic
    // on some future page, and FinishWalRecovery() determining where to
    // start writing WAL next, which depends on the contents of the
    // reader's internal buffer after reading one record. Therefore, don't
    // even think about prefetching until the first record after
    // XLogPrefetcherBeginRead() has been consumed.
    if (prefetcher.reader.decode_queue_tail !== null && prefetcher.reader.decode_queue_tail.lsn === prefetcher.begin_ptr) {
      return LRQ_NEXT_AGAIN;
    }
    // Advance to the next record.
    prefetcher.record = null;
  }
  abort();
}

/** Expose statistics about recovery prefetching. */
export function pg_stat_get_recovery_prefetch(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  InitMaterializedSRF(fcinfo, 0);
  const nulls = newArray(10, false);
  for (let i: number = 0; i < PG_STAT_GET_RECOVERY_PREFETCH_COLS; ++i) {
    nulls[i] = false;
  }
  const values = newArray<Datum>(10, 0);
  values[0] = TimestampTzGetDatum(BigInt.asIntN(64, pg_atomic_read_u64(SharedStats)));
  values[1] = Int64GetDatum(BigInt.asIntN(64, pg_atomic_read_u64(SharedStats.prefetch)));
  values[2] = Int64GetDatum(BigInt.asIntN(64, pg_atomic_read_u64(SharedStats.hit)));
  values[3] = Int64GetDatum(BigInt.asIntN(64, pg_atomic_read_u64(SharedStats.skip_init)));
  values[4] = Int64GetDatum(BigInt.asIntN(64, pg_atomic_read_u64(SharedStats.skip_new)));
  values[5] = Int64GetDatum(BigInt.asIntN(64, pg_atomic_read_u64(SharedStats.skip_fpw)));
  values[6] = Int64GetDatum(BigInt.asIntN(64, pg_atomic_read_u64(SharedStats.skip_rep)));
  values[7] = Int32GetDatum(SharedStats.wal_distance);
  values[8] = Int32GetDatum(SharedStats.block_distance);
  values[9] = Int32GetDatum(SharedStats.io_depth);
  tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  return 0;
}

/**
 * Don't prefetch any blocks >= 'blockno' from a given 'rlocator', until 'lsn'
 * has been replayed.
 */
export function XLogPrefetcherAddFilter(prefetcher: XLogPrefetcher, rlocator: RelFileLocator, blockno: BlockNumber, lsn: XLogRecPtr): void {
  let filter: XLogPrefetcherFilter = null;
  const found = [false];
  filter = hash_search(prefetcher.filter_table, rlocator, HASH_ENTER, found);
  if (!found[0]) {
    // Don't allow any prefetching of this block or higher until replayed.
    filter.filter_until_replayed = lsn;
    filter.filter_from_block = blockno;
    dlist_push_head(prefetcher.filter_queue, filter.link);
  } else {
    // We were already filtering this rlocator.  Extend the filter's
    // lifetime to cover this WAL record, but leave the lower of the block
    // numbers there because we don't want to have to track individual
    // blocks.
    filter.filter_until_replayed = lsn;
    dlist_delete(filter.link);
    dlist_push_head(prefetcher.filter_queue, filter.link);
    filter.filter_from_block = filter.filter_from_block < blockno ? filter.filter_from_block : blockno;
  }
}

/**
 * Have we replayed any records that caused us to begin filtering a block
 * range?  That means that relations should have been created, extended or
 * dropped as required, so we can stop filtering out accesses to a given
 * relfilenumber.
 */
export function XLogPrefetcherCompleteFilters(prefetcher: XLogPrefetcher, replaying_lsn: XLogRecPtr): void {
  while (!dlist_is_empty(prefetcher.filter_queue)) {
    const filter: XLogPrefetcherFilter = containerOf(dlist_tail_node(prefetcher.filter_queue), XLogPrefetcherFilter, 32);
    if (filter.filter_until_replayed >= replaying_lsn) {
      break;
    }
    dlist_delete(filter.link);
    hash_search(prefetcher.filter_table, filter, HASH_REMOVE, null);
  }
}

/** Check if a given block should be skipped due to a filter. */
export function XLogPrefetcherIsFiltered(prefetcher: XLogPrefetcher, rlocator: RelFileLocator, blockno: BlockNumber): boolean {
  // Test for empty queue first, because we expect it to be empty most of
  // the time and we can avoid the hash table lookup in that case.
  if (!dlist_is_empty(prefetcher.filter_queue)) {
    let filter: XLogPrefetcherFilter = null;
    // See if the block range is filtered.
    filter = hash_search(prefetcher.filter_table, rlocator, HASH_FIND, null);
    if (filter !== null && filter.filter_from_block <= blockno) {
      return true;
    }
    // See if the whole database is filtered.
    rlocator.relNumber = InvalidRelFileNumber;
    rlocator.spcOid = InvalidOid;
    filter = hash_search(prefetcher.filter_table, rlocator, HASH_FIND, null);
    if (filter) {
      return true;
    }
  }
  return false;
}

/** A wrapper for XLogBeginRead() that also resets the prefetcher. */
export function XLogPrefetcherBeginRead(prefetcher: XLogPrefetcher, recPtr: XLogRecPtr): void {
  // This will forget about any in-flight IO.
  prefetcher.reconfigure_count--;
  // Book-keeping to avoid readahead on first read.
  prefetcher.begin_ptr = recPtr;
  prefetcher.no_readahead_until = InvalidXLogRecPtr;
  // This will forget about any queued up records in the decoder.
  XLogBeginRead(prefetcher.reader, recPtr);
}

/**
 * A wrapper for XLogReadRecord() that provides the same interface, but also
 * tries to initiate I/O for blocks referenced in future WAL records.
 */
export function XLogPrefetcherReadRecord(prefetcher: XLogPrefetcher, errmsg: Arr<Ptr>): XLogRecord {
  let record: DecodedXLogRecord = null;
  let replayed_up_to: XLogRecPtr = 0;
  // See if it's time to reset the prefetching machinery, because a relevant
  // GUC was changed.
  if (XLogPrefetchReconfigureCount !== prefetcher.reconfigure_count) {
    let max_distance: number = 0;
    let max_inflight: number = 0;
    if (prefetcher.streaming_read) {
      lrq_free(prefetcher.streaming_read);
    }
    {
      max_inflight = 1;
      max_distance = 1;
    }
    prefetcher.streaming_read = lrq_alloc(max_distance, max_inflight, prefetcher as any, XLogPrefetcherNextBlock);
    prefetcher.reconfigure_count = XLogPrefetchReconfigureCount;
  }
  // Release last returned record, if there is one, as it's now been
  // replayed.
  replayed_up_to = XLogReleasePreviousRecord(prefetcher.reader);
  // Can we drop any filters yet?  If we were waiting for a relation to be
  // created or extended, it is now OK to access blocks in the covered
  // range.
  XLogPrefetcherCompleteFilters(prefetcher, replayed_up_to);
  // All IO initiated by earlier WAL is now completed.  This might trigger
  // further prefetching.
  lrq_complete_lsn(prefetcher.streaming_read, replayed_up_to);
  // If there's nothing queued yet, then start prefetching to cause at least
  // one record to be queued.
  if (!XLogReaderHasQueuedRecordOrError(prefetcher.reader)) {
    lrq_prefetch(prefetcher.streaming_read);
  }
  // Read the next record.
  record = XLogNextRecord(prefetcher.reader, errmsg);
  if (record === null) {
    return null;
  }
  // The record we just got is the "current" one, for the benefit of the
  // XLogRecXXX() macros.
  // If maintenance_io_concurrency is set very low, we might have started
  // prefetching some but not all of the blocks referenced in the record
  // we're about to return.  Forget about the rest of the blocks in this
  // record by dropping the prefetcher's reference to it.
  if (record === prefetcher.record) {
    prefetcher.record = null;
  }
  // See if it's time to compute some statistics, because enough WAL has
  // been processed.
  if (record.lsn >= prefetcher.next_stats_shm_lsn) {
    XLogPrefetcherComputeStats(prefetcher);
  }
  return record.header;
}

export function check_recovery_prefetch(new_value: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  if (new_value[0] === RECOVERY_PREFETCH_ON) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"recovery_prefetch\" is not supported on platforms that lack support for issuing read-ahead advice."));
    return false;
  }
  return true;
}

export function assign_recovery_prefetch(new_value: number, extra: any): void {
  // Reconfigure prefetching, because a setting it depends on changed.
  recovery_prefetch = new_value;
  if (MyBackendType === B_STARTUP) {
    XLogPrefetchReconfigure();
  }
}
