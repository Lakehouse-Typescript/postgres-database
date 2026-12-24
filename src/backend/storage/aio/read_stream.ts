// read_stream.c
//   Mechanism for accessing buffered relation data with look-ahead
//
// Code that needs to access relation data typically pins blocks one at a
// time, often in a predictable order that might be sequential or data-driven.
// Calling the simple ReadBuffer() function for each block is inefficient,
// because blocks that are not yet in the buffer pool require I/O operations
// that are small and might stall waiting for storage.  This mechanism looks
// into the future and calls StartReadBuffers() and WaitReadBuffers() to read
// neighboring blocks together and ahead of time, with an adaptive look-ahead
// distance.
//
// A user-provided callback generates a stream of block numbers that is used
// to form reads of up to io_combine_limit, by attempting to merge them with a
// pending read.  When that isn't possible, the existing pending read is sent
// to StartReadBuffers() so that a new one can begin to form.
//
// The algorithm for controlling the look-ahead distance is based on recent
// cache / miss history, as well as whether we need to wait for I/O completion
// after a miss.  When no I/O is necessary, there is no benefit in looking
// ahead more than one block.  This is the default initial assumption.  When
// blocks needing I/O are streamed, the combine distance is increased to
// benefit from I/O combining and the read-ahead distance is increased
// whenever we need to wait for I/O to try to benefit from increased I/O
// concurrency. Both are reduced gradually when cached blocks are streamed.
//
// The main data structure is a circular queue of buffers of size
// max_pinned_buffers plus some extra space for technical reasons, ready to be
// returned by read_stream_next_buffer().  Each buffer also has an optional
// variable sized object that is passed from the callback to the consumer of
// buffers.
//
// Parallel to the queue of buffers, there is a circular queue of in-progress
// I/Os that have been started with StartReadBuffers(), and for which
// WaitReadBuffers() must be called before returning the buffer.
//
// For example, if the callback returns block numbers 10, 42, 43, 44, 60 in
// successive calls, then these data structures might appear as follows:
//
//                          buffers buf/data       ios
//
//                          +----+  +-----+       +--------+
//                          |    |  |     |  +----+ 42..44 | <- oldest_io_index
//                          +----+  +-----+  |    +--------+
//   oldest_buffer_index -> | 10 |  |  ?  |  | +--+ 60..60 |
//                          +----+  +-----+  | |  +--------+
//                          | 42 |  |  ?  |<-+ |  |        | <- next_io_index
//                          +----+  +-----+    |  +--------+
//                          | 43 |  |  ?  |    |  |        |
//                          +----+  +-----+    |  +--------+
//                          | 44 |  |  ?  |    |  |        |
//                          +----+  +-----+    |  +--------+
//                          | 60 |  |  ?  |<---+
//                          +----+  +-----+
//     next_buffer_index -> |    |  |     |
//                          +----+  +-----+
//
// In the example, 5 buffers are pinned, and the next buffer to be streamed to
// the client is block 10.  Block 10 was a hit and has no associated I/O, but
// the range 42..44 requires an I/O wait before its buffers are returned, as
// does block 60.
//
//
// Portions Copyright (c) 2024-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/aio/read_stream.c
import { IsCatalogRelation, IsCatalogRelationOid } from '../../catalog/catalog.ts';
import { io_method, pgaio_enter_batchmode, pgaio_exit_batchmode } from './aio.ts';
import { GetAdditionalPinLimit, GetPinLimit, ReleaseBuffer, StartReadBuffer, StartReadBuffers, WaitReadBuffers, effective_io_concurrency, io_combine_limit } from '../buffer/bufmgr.ts';
import { GetAccessStrategyPinLimit } from '../buffer/freelist.ts';
import { GetAdditionalLocalPinLimit, GetLocalPinLimit } from '../buffer/localbuf.ts';
import { get_tablespace_io_concurrency, get_tablespace_maintenance_io_concurrency } from '../../utils/cache/spccache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { MyDatabaseId } from '../../utils/init/globals.ts';
import { MAXIMUM_ALIGNOF } from '../../../include/pg_config.ts';
import { IOMETHOD_SYNC } from '../../../include/storage/aio.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { READ_BUFFERS_ISSUE_ADVICE, READ_BUFFERS_SYNCHRONOUSLY, ReadBuffersOperation } from '../../../include/storage/bufmgr.ts';
import { READ_STREAM_FULL, READ_STREAM_MAINTENANCE, READ_STREAM_USE_BATCHING } from '../../../include/storage/read_stream.ts';
import { RelationGetSmgr } from '../../../include/utils/rel.inline.ts';
import { Arr, Layout, Struct, addrOf, alignDown, alignPtr, allocObjs, allocSome, asObj, copyNumbers, elemAt, fillAs, subArr, toInt16 } from '../../../runtime/c.ts';
import { ereport } from '../../../runtime/error.ts';
import { palloc0, pfree } from '../../../runtime/memory.ts';
import type { BufferAccessStrategyData } from '../buffer/freelist.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { IOStats } from '../../../include/executor/instrument_node.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { BlockRangeReadStreamPrivate, ReadStreamBlockNumberCB } from '../../../include/storage/read_stream.ts';
import type { SMgrRelationData } from '../../../include/storage/smgr.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export class InProgressIO extends Struct {
  buffer_index: number = 0;
  op: ReadBuffersOperation = new ReadBuffersOperation();
  $copy(s: any): void { this.buffer_index = s.buffer_index; this.op.$set(s.op); }
  $clear(): void { this.buffer_index = 0; this.op.$zero(); }
  static at(p: InProgressIO, i: number): InProgressIO { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["buffer_index", 0, "i16", 0], ["op", 8, "obj", 0, () => ReadBuffersOperation]];
}

/** State for managing a stream of reads. */
export class ReadStream extends Struct {
  max_ios: number = 0;
  io_combine_limit: number = 0;
  ios_in_progress: number = 0;
  queue_size: number = 0;
  max_pinned_buffers: number = 0;
  forwarded_buffers: number = 0;
  pinned_buffers: number = 0;
  combine_distance: number = 0;
  readahead_distance: number = 0;
  distance_decay_holdoff: number = 0;
  initialized_buffers: number = 0;
  resume_readahead_distance: number = 0;
  resume_combine_distance: number = 0;
  read_buffers_flags: number = 0;
  /** using io_method=sync */
  sync_mode: boolean = false;
  /** READ_STREAM_USE_BATCHING */
  batch_mode: boolean = false;
  advice_enabled: boolean = false;
  temporary: boolean = false;
  stats: IOStats = null;
  buffered_blocknum: BlockNumber = 0;
  callback: ReadStreamBlockNumberCB = null;
  callback_private_data: any = null;
  seq_blocknum: BlockNumber = 0;
  seq_until_processed: BlockNumber = 0;
  pending_read_blocknum: BlockNumber = 0;
  pending_read_nblocks: number = 0;
  per_buffer_data_size: number = 0;
  per_buffer_data: any = null;
  ios: InProgressIO = null;
  oldest_io_index: number = 0;
  next_io_index: number = 0;
  fast_path: boolean = false;
  /** Next pinned buffer to return */
  oldest_buffer_index: number = 0;
  /** Index of next buffer to pin */
  next_buffer_index: number = 0;
  buffers: Arr<Buffer> = null;
  $copy(s: any): void { this.max_ios = s.max_ios; this.io_combine_limit = s.io_combine_limit; this.ios_in_progress = s.ios_in_progress; this.queue_size = s.queue_size; this.max_pinned_buffers = s.max_pinned_buffers; this.forwarded_buffers = s.forwarded_buffers; this.pinned_buffers = s.pinned_buffers; this.combine_distance = s.combine_distance; this.readahead_distance = s.readahead_distance; this.distance_decay_holdoff = s.distance_decay_holdoff; this.initialized_buffers = s.initialized_buffers; this.resume_readahead_distance = s.resume_readahead_distance; this.resume_combine_distance = s.resume_combine_distance; this.read_buffers_flags = s.read_buffers_flags; this.sync_mode = s.sync_mode; this.batch_mode = s.batch_mode; this.advice_enabled = s.advice_enabled; this.temporary = s.temporary; this.stats = s.stats; this.buffered_blocknum = s.buffered_blocknum; this.callback = s.callback; this.callback_private_data = s.callback_private_data; this.seq_blocknum = s.seq_blocknum; this.seq_until_processed = s.seq_until_processed; this.pending_read_blocknum = s.pending_read_blocknum; this.pending_read_nblocks = s.pending_read_nblocks; this.per_buffer_data_size = s.per_buffer_data_size; this.per_buffer_data = s.per_buffer_data; this.ios = s.ios; this.oldest_io_index = s.oldest_io_index; this.next_io_index = s.next_io_index; this.fast_path = s.fast_path; this.oldest_buffer_index = s.oldest_buffer_index; this.next_buffer_index = s.next_buffer_index; }
  $clear(): void { this.max_ios = 0; this.io_combine_limit = 0; this.ios_in_progress = 0; this.queue_size = 0; this.max_pinned_buffers = 0; this.forwarded_buffers = 0; this.pinned_buffers = 0; this.combine_distance = 0; this.readahead_distance = 0; this.distance_decay_holdoff = 0; this.initialized_buffers = 0; this.resume_readahead_distance = 0; this.resume_combine_distance = 0; this.read_buffers_flags = 0; this.sync_mode = false; this.batch_mode = false; this.advice_enabled = false; this.temporary = false; this.stats = null; this.buffered_blocknum = 0; this.callback = null; this.callback_private_data = null; this.seq_blocknum = 0; this.seq_until_processed = 0; this.pending_read_blocknum = 0; this.pending_read_nblocks = 0; this.per_buffer_data_size = 0; this.per_buffer_data = null; this.ios = null; this.oldest_io_index = 0; this.next_io_index = 0; this.fast_path = false; this.oldest_buffer_index = 0; this.next_buffer_index = 0; }
  static at(p: ReadStream, i: number): ReadStream { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["max_ios", 0, "i16", 0], ["io_combine_limit", 2, "i16", 0], ["ios_in_progress", 4, "i16", 0], ["queue_size", 6, "i16", 0], ["max_pinned_buffers", 8, "i16", 0], ["forwarded_buffers", 10, "i16", 0], ["pinned_buffers", 12, "i16", 0], ["combine_distance", 14, "i16", 0], ["readahead_distance", 16, "i16", 0], ["distance_decay_holdoff", 18, "u16", 0], ["initialized_buffers", 20, "i16", 0], ["resume_readahead_distance", 22, "i16", 0], ["resume_combine_distance", 24, "i16", 0], ["read_buffers_flags", 28, "i32", 0], ["sync_mode", 32, "bool", 0], ["batch_mode", 33, "bool", 0], ["advice_enabled", 34, "bool", 0], ["temporary", 35, "bool", 0], ["stats", 40, "ptr", 0], ["buffered_blocknum", 48, "u32", 0], ["callback", 56, "ptr", 0], ["callback_private_data", 64, "ptr", 0], ["seq_blocknum", 72, "u32", 0], ["seq_until_processed", 76, "u32", 0], ["pending_read_blocknum", 80, "u32", 0], ["pending_read_nblocks", 84, "i16", 0], ["per_buffer_data_size", 88, "un64", 0], ["per_buffer_data", 96, "ptr", 0], ["ios", 104, "ptr", 0], ["oldest_io_index", 112, "i16", 0], ["next_io_index", 114, "i16", 0], ["fast_path", 116, "bool", 0], ["oldest_buffer_index", 118, "i16", 0], ["next_buffer_index", 120, "i16", 0], ["buffers", 124, "i32[]", -1]];
}

/** For error reports. */
const $c = 'read_stream.c';

// State for managing a stream of reads.

// Limit of how far, in blocks, to look-ahead for IO combining and for
// read-ahead.
//
// The limits for read-ahead and combining are handled separately to allow
// for IO combining even in cases where the I/O subsystem can keep up at a
// low read-ahead distance, as doing larger IOs is more efficient.
//
// Set to 0 when the end of the stream is reached.

// using io_method=sync

// READ_STREAM_USE_BATCHING

// scan stats counters

// One-block buffer to support 'ungetting' a block number, to resolve flow
// control problems when I/Os are split.

// The callback that will tell us which block numbers to read, and an
// opaque pointer that will be pass to it for its own purposes.

// Next expected block, for detecting sequential access.

// The read operation we are currently preparing.

// Space for buffers and optional per-buffer private data.

// Read operations that have been started but not waited for yet.

// Circular queue of buffers.

// Next pinned buffer to return

// Index of next buffer to pin

/** Return a pointer to the per-buffer data by index. */
export function get_per_buffer_data(stream: ReadStream, buffer_index: number): any {
  return stream.per_buffer_data === null ? null : stream.per_buffer_data.$add(stream.per_buffer_data_size * buffer_index);
}

/**
 * General-use ReadStreamBlockNumberCB for block range scans.  Loops over the
 * blocks [current_blocknum, last_exclusive).
 */
export function block_range_read_stream_cb(stream: ReadStream, callback_private_data: any, per_buffer_data: any): BlockNumber {
  const p: BlockRangeReadStreamPrivate = callback_private_data;
  if (p.current_blocknum < p.last_exclusive) {
    return p.current_blocknum++;
  }
  return InvalidBlockNumber;
}

/**
 * Update stream stats with current pinned buffer depth.
 *
 * Called once per buffer returned to the consumer in read_stream_next_buffer().
 * Records the number of pinned buffers at that moment, so we can compute the
 * average look-ahead depth.
 */
export function read_stream_count_prefetch(stream: ReadStream): void {
  const stats: IOStats = stream.stats;
  if (stats === null) {
    return;
  }
  stats.prefetch_count++;
  stats.distance_sum = BigInt.asUintN(64, stats.distance_sum + BigInt.asUintN(64, BigInt(stream.pinned_buffers)));
  if (stream.pinned_buffers > stats.distance_max) {
    stats.distance_max = stream.pinned_buffers;
  }
}

/**
 * Update stream stats about size of I/O requests.
 *
 * We count the number of I/O requests, size of requests (counted in blocks)
 * and number of in-progress I/Os.
 */
export function read_stream_count_io(stream: ReadStream, nblocks: number, in_progress: number): void {
  const stats: IOStats = stream.stats;
  if (stats === null) {
    return;
  }
  stats.io_count++;
  stats.io_nblocks = BigInt.asUintN(64, stats.io_nblocks + BigInt.asUintN(64, BigInt(nblocks)));
  stats.io_in_progress = BigInt.asUintN(64, stats.io_in_progress + BigInt.asUintN(64, BigInt(in_progress)));
}

/**
 * Update stream stats about waits for I/O when consuming buffers.
 *
 * We count the number of I/O waits while pulling buffers out of a stream.
 */
export function read_stream_count_wait(stream: ReadStream): void {
  const stats: IOStats = stream.stats;
  if (stats === null) {
    return;
  }
  stats.wait_count++;
}

/** Enable collection of stats into the provided IOStats. */
export function read_stream_enable_stats(stream: ReadStream, stats: IOStats): void {
  stream.stats = stats;
  if (stream.stats) {
    stream.stats.distance_capacity = stream.max_pinned_buffers;
  }
}

/**
 * Ask the callback which block it would like us to read next, with a one block
 * buffer in front to allow read_stream_unget_block() to work.
 */
export function read_stream_get_block(stream: ReadStream, per_buffer_data: any): BlockNumber {
  let blocknum: BlockNumber = 0;
  blocknum = stream.buffered_blocknum;
  if (blocknum !== InvalidBlockNumber) {
    stream.buffered_blocknum = InvalidBlockNumber;
  } else {
    // Tell Valgrind that the per-buffer data is undefined.  That replaces
    // the "noaccess" state that was set when the consumer moved past this
    // entry last time around the queue, and should also catch callbacks
    // that fail to initialize data that the buffer consumer later
    // accesses.  On the first go around, it is undefined already.
    blocknum = stream.callback(stream, stream.callback_private_data, per_buffer_data);
  }
  return blocknum;
}

/**
 * In order to deal with buffer shortages and I/O limits after short reads, we
 * sometimes need to defer handling of a block we've already consumed from the
 * registered callback until later.
 */
export function read_stream_unget_block(stream: ReadStream, blocknum: BlockNumber): void {
  // We shouldn't ever unget more than one block.
  stream.buffered_blocknum = blocknum;
}

/**
 * Start as much of the current pending read as we can.  If we have to split it
 * because of the per-backend buffer limit, or the buffer manager decides to
 * split it, then the pending read is adjusted to hold the remaining portion.
 *
 * We can always start a read of at least size one if we have no progress yet.
 * Otherwise it's possible that we can't start a read at all because of a lack
 * of buffers, and then false is returned.  Buffer shortages also reduce the
 * distance to a level that prevents look-ahead until buffers are released.
 */
export function read_stream_start_pending_read(stream: ReadStream): boolean {
  let need_wait: boolean = false;
  let requested_nblocks: number = 0;
  const nblocks = [0];
  let flags: number = 0;
  let forwarded: number = 0;
  let io_index: number = 0;
  let overflow: number = 0;
  let buffer_index: number = 0;
  let buffer_limit: number = 0;
  // This should only be called with a pending read.
  // We had better not exceed the per-stream buffer limit with this read.
  // Do we need to issue read-ahead advice?
  flags = stream.read_buffers_flags;
  if (stream.advice_enabled) {
    if (stream.pending_read_blocknum === stream.seq_blocknum) {
      // Sequential:  Issue advice until the preadv() calls have caught
      // up with the first advice issued for this sequential region, and
      // then stay out of the way of the kernel's own read-ahead.
      if (stream.seq_until_processed !== InvalidBlockNumber) {
        flags |= READ_BUFFERS_ISSUE_ADVICE;
      }
    } else {
      // Random jump:  Note the starting location of a new potential
      // sequential region and start issuing advice.  Skip it this time
      // if the preadv() follows immediately, eg first block in stream.
      stream.seq_until_processed = stream.pending_read_blocknum;
      if (stream.pinned_buffers > 0) {
        flags |= READ_BUFFERS_ISSUE_ADVICE;
      }
    }
  }
  // How many more buffers is this backend allowed?
  //
  // Forwarded buffers are already pinned and map to the leading blocks of
  // the pending read (the remaining portion of an earlier short read that
  // we're about to continue).  They are not counted in pinned_buffers, but
  // they are counted as pins already held by this backend according to the
  // buffer manager, so they must be added to the limit it grants us.
  if (stream.temporary) {
    buffer_limit = (GetAdditionalLocalPinLimit() < 32767 ? GetAdditionalLocalPinLimit() : 32767) | 0;
  } else {
    buffer_limit = (GetAdditionalPinLimit() < 32767 ? GetAdditionalPinLimit() : 32767) | 0;
  }
  buffer_limit += stream.forwarded_buffers;
  buffer_limit = buffer_limit < 32767 ? buffer_limit : 32767;
  if (buffer_limit === 0 && stream.pinned_buffers === 0) {
    buffer_limit = 1; // guarantee progress
  }
  // Does the per-backend limit affect this read?
  nblocks[0] = stream.pending_read_nblocks;
  if (buffer_limit < nblocks[0]) {
    let new_distance: number = 0;
    // Shrink distance: no more look-ahead until buffers are released.
    new_distance = toInt16(stream.pinned_buffers + buffer_limit);
    if (stream.readahead_distance > new_distance) {
      stream.readahead_distance = new_distance;
    }
    // Unless we have nothing to give the consumer, stop here.
    if (stream.pinned_buffers > 0) {
      return false;
    }
    // A short read is required to make progress.
    nblocks[0] = buffer_limit;
  }
  // We say how many blocks we want to read, but it may be smaller on return
  // if the buffer manager decides to shorten the read.  Initialize buffers
  // to InvalidBuffer (= not a forwarded buffer) as input on first use only,
  // and keep the original nblocks number so we can check for forwarded
  // buffers as output, below.
  buffer_index = stream.next_buffer_index;
  io_index = stream.next_io_index;
  while (stream.initialized_buffers < buffer_index + nblocks[0]) {
    stream.buffers[stream.initialized_buffers++] = InvalidBuffer;
  }
  requested_nblocks = nblocks[0];
  need_wait = StartReadBuffers(InProgressIO.at(stream.ios, io_index).op, subArr(stream.buffers, buffer_index), stream.pending_read_blocknum, nblocks, flags);
  stream.pinned_buffers = toInt16(stream.pinned_buffers + nblocks[0]);
  // Remember whether we need to wait before returning this buffer.
  if (!need_wait) {
    // If there currently is no IO in progress, and we have not needed to
    // issue IO recently, decay the look-ahead distance.  We detect if we
    // had to issue IO recently by having a decay holdoff that's set to
    // the max look-ahead distance whenever we need to do IO.  This is
    // important to ensure we eventually reach a high enough distance to
    // perform IO asynchronously when starting out with a small look-ahead
    // distance.
    if (stream.ios_in_progress === 0) {
      if (stream.distance_decay_holdoff > 0) {
        stream.distance_decay_holdoff = stream.distance_decay_holdoff - 1;
      } else {
        if (stream.readahead_distance > 1) {
          stream.readahead_distance--;
        }
        // For now we reduce the IO combine distance after
        // sufficiently many buffer hits. There is no clear
        // performance argument for doing so, but at the moment we
        // need to do so to make the entrance into fast_path work
        // correctly: We require combine_distance == 1 to enter
        // fast-path, as without that condition we would wrongly
        // re-enter fast-path when readahead_distance == 1 and
        // pinned_buffers == 1, as we would not yet have prepared
        // another IO in that situation.
        if (stream.combine_distance > 1) {
          stream.combine_distance--;
        }
      }
    }
  } else {
    // Remember to call WaitReadBuffers() before returning head buffer.
    // Look-ahead distance will be adjusted after waiting.
    InProgressIO.at(stream.ios, io_index).buffer_index = buffer_index;
    if (++stream.next_io_index === stream.max_ios) {
      stream.next_io_index = 0;
    }
    stream.ios_in_progress++;
    stream.seq_blocknum = (stream.pending_read_blocknum + (nblocks[0] >>> 0)) >>> 0;
    // update I/O stats
    read_stream_count_io(stream, nblocks[0], stream.ios_in_progress);
  }
  // How many pins were acquired but forwarded to the next call?  These need
  // to be passed to the next StartReadBuffers() call by leaving them
  // exactly where they are in the queue, or released if the stream ends
  // early.  We need the number for accounting purposes, since they are not
  // counted in stream->pinned_buffers but we already hold them.
  forwarded = 0;
  while (nblocks[0] + forwarded < requested_nblocks && stream.buffers[buffer_index + nblocks[0] + forwarded] !== InvalidBuffer) {
    forwarded++;
  }
  stream.forwarded_buffers = toInt16(forwarded);
  // We gave a contiguous range of buffer space to StartReadBuffers(), but
  // we want it to wrap around at queue_size.  Copy overflowing buffers to
  // the front of the array where they'll be consumed, but also leave a copy
  // in the overflow zone which the I/O operation has a pointer to (it needs
  // a contiguous array).  Both copies will be cleared when the buffers are
  // handed to the consumer.
  overflow = toInt16(buffer_index + nblocks[0] + forwarded - stream.queue_size);
  if (overflow > 0) { // can't overlap
    copyNumbers(stream.buffers, 0, stream.buffers, stream.queue_size, "i32", 4 * overflow);
  }
  // Compute location of start of next read, without using % operator.
  buffer_index = toInt16(buffer_index + nblocks[0]);
  if (buffer_index >= stream.queue_size) {
    buffer_index = toInt16(buffer_index - stream.queue_size);
  }
  stream.next_buffer_index = buffer_index;
  // Adjust the pending read to cover the remaining portion, if any.
  stream.pending_read_blocknum = (stream.pending_read_blocknum + (nblocks[0] >>> 0)) >>> 0;
  stream.pending_read_nblocks = toInt16(stream.pending_read_nblocks - nblocks[0]);
  return true;
}

/**
 * Should we continue to perform look ahead?  Looking ahead may allow us to
 * make the pending IO larger via IO combining or to issue more read-ahead.
 */
export function read_stream_should_look_ahead(stream: ReadStream): boolean {
  // If the callback has signaled end-of-stream, we're done
  if (stream.readahead_distance === 0) {
    return false;
  }
  // never start more IOs than our cap
  if (stream.ios_in_progress >= stream.max_ios) {
    return false;
  }
  // Allow looking further ahead if we are in the process of building a
  // larger IO, the IO is not yet big enough, and we don't yet have IO in
  // flight.
  //
  // We do so to allow building larger reads when readahead_distance is
  // small (e.g. because the I/O subsystem is keeping up or
  // effective_io_concurrency is small). That's a useful goal because larger
  // reads are more CPU efficient than smaller reads, even if the system is
  // not IO bound.
  //
  // The reason we do *not* do so when we already have a read prepared (i.e.
  // why we check for pinned_buffers == 0) is once we are actually reading
  // ahead, we don't need it:
  //
  // - We won't issue unnecessarily small reads as
  // read_stream_should_issue_now() will return false until the IO is
  // suitably sized. The issuance of the pending read will be delayed until
  // enough buffers have been consumed.
  //
  // - If we are not reading ahead aggressively enough, future
  // WaitReadBuffers() calls will return true, leading to readahead_distance
  // being increased. After that more full-sized IOs can be issued.
  //
  // Furthermore, if we did not have the pinned_buffers == 0 condition, we
  // might end up issuing I/O more aggressively than we need.
  //
  // Note that a return of true here can lead to exceeding the read-ahead
  // limit, but we won't exceed the buffer pin limit (because pinned_buffers
  // == 0 and combine_distance is capped by max_pinned_buffers).
  if (stream.pending_read_nblocks > 0 && stream.pinned_buffers === 0 && stream.pending_read_nblocks < stream.combine_distance) {
    return true;
  }
  // Don't start more read-ahead if that'd put us over the distance limit
  // for doing read-ahead. As stream->readahead_distance is capped by
  // max_pinned_buffers, this prevents us from looking ahead so far that it
  // would put us over the pin limit.
  if (stream.pinned_buffers + stream.pending_read_nblocks >= stream.readahead_distance) {
    return false;
  }
  return true;
}

/**
 * We don't start the pending read just because we've hit the distance limit,
 * preferring to give it another chance to grow to full io_combine_limit size
 * once more buffers have been consumed.  But this is not desirable in all
 * situations - see below.
 */
export function read_stream_should_issue_now(stream: ReadStream): boolean {
  const pending_read_nblocks: number = stream.pending_read_nblocks;
  // there is no pending IO that could be issued
  if (pending_read_nblocks === 0) {
    return false;
  }
  // never start more IOs than our cap
  if (stream.ios_in_progress >= stream.max_ios) {
    return false;
  }
  // If the callback has signaled end-of-stream, start the pending read
  // immediately. There is no further potential for IO combining.
  if (stream.readahead_distance === 0) {
    return true;
  }
  // If we've already reached combine_distance, there's no chance of growing
  // the read further.
  if (pending_read_nblocks >= stream.combine_distance) {
    return true;
  }
  // If we currently have no reads in flight or prepared, issue the IO once
  // we are not looking ahead further. This ensures there's always at least
  // one IO prepared.
  if (stream.pinned_buffers === 0 && !read_stream_should_look_ahead(stream)) {
    return true;
  }
  return false;
}

export function read_stream_look_ahead(stream: ReadStream): void {
  // Allow amortizing the cost of submitting IO over multiple IOs. This
  // requires that we don't do any operations that could lead to a deadlock
  // with staged-but-unsubmitted IO. The callback needs to opt-in to being
  // careful.
  if (stream.batch_mode) {
    pgaio_enter_batchmode();
  }
  while (read_stream_should_look_ahead(stream)) {
    let blocknum: BlockNumber = 0;
    let buffer_index: number = 0;
    let per_buffer_data: any = null;
    if (read_stream_should_issue_now(stream)) {
      read_stream_start_pending_read(stream);
      continue;
    }
    // See which block the callback wants next in the stream.  We need to
    // compute the index of the Nth block of the pending read including
    // wrap-around, but we don't want to use the expensive % operator.
    buffer_index = toInt16(stream.next_buffer_index + stream.pending_read_nblocks);
    if (buffer_index >= stream.queue_size) {
      buffer_index = toInt16(buffer_index - stream.queue_size);
    }
    per_buffer_data = get_per_buffer_data(stream, buffer_index);
    blocknum = read_stream_get_block(stream, per_buffer_data);
    if (blocknum === InvalidBlockNumber) {
      // End of stream.
      stream.readahead_distance = 0;
      stream.combine_distance = 0;
      break;
    }
    // Can we merge it with the pending read?
    if (stream.pending_read_nblocks > 0 && (stream.pending_read_blocknum + (stream.pending_read_nblocks >>> 0)) >>> 0 === blocknum) {
      stream.pending_read_nblocks++;
      continue;
    }
    // We have to start the pending read before we can build another.
    while (stream.pending_read_nblocks > 0) {
      if (!read_stream_start_pending_read(stream) || stream.ios_in_progress === stream.max_ios) {
        // We've hit the buffer or I/O limit.  Rewind and stop here.
        read_stream_unget_block(stream, blocknum);
        if (stream.batch_mode) {
          pgaio_exit_batchmode();
        }
        return;
      }
    }
    // This is the start of a new pending read.
    stream.pending_read_blocknum = blocknum;
    stream.pending_read_nblocks = 1;
  }
  // Check if the pending read should be issued now, or if we should give it
  // another chance to grow to the full size.
  //
  // Note that the pending read can exceed the distance goal, if the latter
  // was reduced after hitting the per-backend buffer limit.
  if (read_stream_should_issue_now(stream)) {
    read_stream_start_pending_read(stream);
  }
  // There should always be something pinned when we leave this function,
  // whether started by this call or not, unless we've hit the end of the
  // stream.  In the worst case we can always make progress one buffer at a
  // time.
  if (stream.batch_mode) {
    pgaio_exit_batchmode();
  }
}

/**
 * Create a new read stream object that can be used to perform the equivalent
 * of a series of ReadBuffer() calls for one fork of one relation.
 * Internally, it generates larger vectored reads where possible by looking
 * ahead.  The callback should return block numbers or InvalidBlockNumber to
 * signal end-of-stream, and if per_buffer_data_size is non-zero, it may also
 * write extra data for each block into the space provided to it.  It will
 * also receive callback_private_data for its own purposes.
 */
export function read_stream_begin_impl(flags: number, strategy: BufferAccessStrategyData, rel: RelationData, smgr: SMgrRelationData, persistence: number, forknum: ForkNumber, callback: ReadStreamBlockNumberCB, callback_private_data: any, per_buffer_data_size: number): ReadStream {
  let stream: ReadStream = null;
  let size: number = 0;
  let queue_size: number = 0;
  let queue_overflow: number = 0;
  let max_ios: number = 0;
  let strategy_pin_limit: number = 0;
  let max_pinned_buffers: number = 0;
  let max_possible_buffer_limit: number = 0;
  let tablespace_id: Oid = 0;
  // Reject attempts to read non-local temporary relations; we would be
  // likely to get wrong data since we have no visibility into the owning
  // session's local buffers.
  if (rel !== null && (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp)) {
    throw ereport(21, $c, 785, 'read_stream_begin_impl')(errcode(1088), errmsg("cannot access temporary tables of other sessions"));
  }
  // Decide how many I/Os we will allow to run at the same time.  This
  // number also affects how far we look ahead for opportunities to start
  // more I/Os.
  tablespace_id = smgr.smgr_rlocator.spcOid;
  if (MyDatabaseId === 0 || rel !== null && IsCatalogRelation(rel) || IsCatalogRelationOid(smgr.smgr_rlocator.relNumber)) {
    // Avoid circularity while trying to look up tablespace settings or
    // before spccache.c is ready.
    max_ios = effective_io_concurrency;
  } else if (flags & READ_STREAM_MAINTENANCE) {
    max_ios = get_tablespace_maintenance_io_concurrency(tablespace_id);
  } else {
    max_ios = get_tablespace_io_concurrency(tablespace_id);
  }
  // Cap to INT16_MAX to avoid overflowing below
  max_ios = max_ios < 32767 ? max_ios : 32767;
  // If starting a multi-block I/O near the end of the queue, we might
  // temporarily need extra space for overflowing buffers before they are
  // moved to regular circular position.  This is the maximum extra space we
  // could need.
  queue_overflow = toInt16(io_combine_limit - 1);
  // Choose the maximum number of buffers we're prepared to pin.  We try to
  // pin fewer if we can, though.  We add one so that we can make progress
  // even if max_ios is set to 0 (see also further down).  For max_ios > 0,
  // this also allows an extra full I/O's worth of buffers: after an I/O
  // finishes we don't want to have to wait for its buffers to be consumed
  // before starting a new one.
  //
  // Be careful not to allow int16 to overflow.  That is possible with the
  // current GUC range limits, so this is an artificial limit of ~32k
  // buffers and we'd need to adjust the types to exceed that.  We also have
  // to allow for the spare entry and the overflow space.
  max_pinned_buffers = (max_ios + 1) * io_combine_limit >>> 0;
  max_pinned_buffers = max_pinned_buffers < 32767 - queue_overflow - 1 >>> 0 ? max_pinned_buffers : 32767 - queue_overflow - 1 >>> 0;
  // Give the strategy a chance to limit the number of buffers we pin.
  strategy_pin_limit = GetAccessStrategyPinLimit(strategy);
  max_pinned_buffers = strategy_pin_limit >>> 0 < max_pinned_buffers ? strategy_pin_limit >>> 0 : max_pinned_buffers;
  // Also limit our queue to the maximum number of pins we could ever be
  // allowed to acquire according to the buffer manager.  We may not really
  // be able to use them all due to other pins held by this backend, but
  // we'll check that later in read_stream_start_pending_read().
  if (smgr.smgr_rlocator.backend !== -1) {
    max_possible_buffer_limit = GetLocalPinLimit();
  } else {
    max_possible_buffer_limit = GetPinLimit();
  }
  max_pinned_buffers = max_pinned_buffers < max_possible_buffer_limit ? max_pinned_buffers : max_possible_buffer_limit;
  // The limit might be zero on a system configured with too few buffers for
  // the number of connections.  We need at least one to make progress.
  max_pinned_buffers = 1 > max_pinned_buffers ? 1 : max_pinned_buffers;
  // We need one extra entry for buffers and per-buffer data, because users
  // of per-buffer data have access to the object until the next call to
  // read_stream_next_buffer(), so we need a gap between the head and tail
  // of the queue so that we don't clobber it.
  queue_size = toInt16((max_pinned_buffers + 1) >>> 0);
  // Allocate the object, the buffers, the ios and per_buffer_data space in
  // one big chunk.  Though we have queue_size buffers, we want to be able
  // to assume that all the buffers for a single read are contiguous (i.e.
  // don't wrap around halfway through), so we allow temporary overflows of
  // up to the maximum possible overflow size.
  size = 124 /* buffers */;
  size += 4 * (queue_size + queue_overflow);
  size += InProgressIO.$size * (1 > max_ios ? 1 : max_ios);
  size += per_buffer_data_size * queue_size;
  size += 16;
  stream = allocSome(ReadStream, size);
  fillAs(stream, "obj", 0, 124 /* buffers */);
  stream.ios = allocObjs(InProgressIO, 1 > max_ios ? 1 : max_ios);
  if (per_buffer_data_size > 0) {
    stream.per_buffer_data = palloc0(per_buffer_data_size * queue_size);
  }
  stream.sync_mode = io_method === IOMETHOD_SYNC;
  stream.batch_mode = (flags & READ_STREAM_USE_BATCHING) !== 0;
  // Setting max_ios to zero disables AIO and advice-based pseudo AIO, but
  // we still need to allocate space to combine and run one I/O.  Bump it up
  // to one, and remember to ask for synchronous I/O only.
  if (max_ios === 0) {
    max_ios = 1;
    stream.read_buffers_flags = READ_BUFFERS_SYNCHRONOUSLY;
  }
  // Capture stable values for these two GUC-derived numbers for the
  // lifetime of this stream, so we don't have to worry about the GUCs
  // changing underneath us beyond this point.
  stream.max_ios = toInt16(max_ios);
  stream.io_combine_limit = toInt16(io_combine_limit);
  stream.per_buffer_data_size = per_buffer_data_size;
  stream.max_pinned_buffers = toInt16(max_pinned_buffers);
  stream.queue_size = queue_size;
  stream.callback = callback;
  stream.callback_private_data = callback_private_data;
  stream.buffered_blocknum = InvalidBlockNumber;
  stream.seq_blocknum = InvalidBlockNumber;
  stream.seq_until_processed = InvalidBlockNumber;
  stream.temporary = smgr.smgr_rlocator.backend !== -1;
  stream.distance_decay_holdoff = 0;
  // Skip the initial ramp-up phase if the caller says we're going to be
  // reading the whole relation.  This way we start out assuming we'll be
  // doing full io_combine_limit sized reads.
  if (flags & READ_STREAM_FULL) {
    stream.readahead_distance = toInt16(max_pinned_buffers < stream.io_combine_limit >>> 0 ? max_pinned_buffers : stream.io_combine_limit >>> 0);
    stream.combine_distance = toInt16(max_pinned_buffers < stream.io_combine_limit >>> 0 ? max_pinned_buffers : stream.io_combine_limit >>> 0);
  } else {
    stream.readahead_distance = 1;
    stream.combine_distance = 1;
  }
  stream.resume_readahead_distance = stream.readahead_distance;
  stream.resume_combine_distance = stream.combine_distance;
  // Since we always access the same relation, we can initialize parts of
  // the ReadBuffersOperation objects and leave them that way, to avoid
  // wasting CPU cycles writing to them for each read.
  for (let i: number = 0; i < max_ios; ++i) {
    InProgressIO.at(stream.ios, i).op.rel = rel;
    InProgressIO.at(stream.ios, i).op.smgr = smgr;
    InProgressIO.at(stream.ios, i).op.persistence = persistence;
    InProgressIO.at(stream.ios, i).op.forknum = forknum;
    InProgressIO.at(stream.ios, i).op.strategy = strategy;
  }
  return stream;
}

/**
 * Create a new read stream for reading a relation.
 * See read_stream_begin_impl() for the detailed explanation.
 */
export function read_stream_begin_relation(flags: number, strategy: BufferAccessStrategyData, rel: RelationData, forknum: ForkNumber, callback: ReadStreamBlockNumberCB, callback_private_data: any, per_buffer_data_size: number): ReadStream {
  return read_stream_begin_impl(flags, strategy, rel, RelationGetSmgr(rel), rel.rd_rel.relpersistence, forknum, callback, callback_private_data, per_buffer_data_size);
}

/**
 * Create a new read stream for reading a SMgr relation.
 * See read_stream_begin_impl() for the detailed explanation.
 */
export function read_stream_begin_smgr_relation(flags: number, strategy: BufferAccessStrategyData, smgr: SMgrRelationData, smgr_persistence: number, forknum: ForkNumber, callback: ReadStreamBlockNumberCB, callback_private_data: any, per_buffer_data_size: number): ReadStream {
  return read_stream_begin_impl(flags, strategy, null, smgr, smgr_persistence, forknum, callback, callback_private_data, per_buffer_data_size);
}

/**
 * Pull one pinned buffer out of a stream.  Each call returns successive
 * blocks in the order specified by the callback.  If per_buffer_data_size was
 * set to a non-zero size, *per_buffer_data receives a pointer to the extra
 * per-buffer data that the callback had a chance to populate, which remains
 * valid until the next call to read_stream_next_buffer().  When the stream
 * runs out of data, InvalidBuffer is returned.  The caller may decide to end
 * the stream early at any time by calling read_stream_end().
 */
export function read_stream_next_buffer(stream: ReadStream, per_buffer_data: Arr<any>): Buffer {
  let buffer: Buffer = 0;
  let oldest_buffer_index: number = 0;
  // A fast path for all-cached scans.  This is the same as the usual
  // algorithm, but it is specialized for no I/O and no per-buffer data, so
  // we can skip the queue management code, stay in the same buffer slot and
  // use singular StartReadBuffer().
  if (stream.fast_path) {
    let next_blocknum: BlockNumber = 0;
    // Fast path assumptions.
    // We're going to return the buffer we pinned last time.
    oldest_buffer_index = stream.oldest_buffer_index;
    buffer = stream.buffers[oldest_buffer_index];
    // Choose the next block to pin.
    next_blocknum = read_stream_get_block(stream, null);
    if (next_blocknum !== 0xffffffff) {
      let flags: number = stream.read_buffers_flags;
      if (stream.advice_enabled) {
        flags |= READ_BUFFERS_ISSUE_ADVICE;
      }
      // While in fast-path, execute any IO that we might encounter
      // synchronously. Because we are, right now, only looking one
      // block ahead, dispatching any occasional IO to workers would
      // have the overhead of dispatching to workers, without any
      // realistic chance of the IO completing before we need it. We
      // will switch to non-synchronous IO after this.
      //
      // Arguably we should do so only for worker, as there's far less
      // dispatch overhead with io_uring. However, tests so far have not
      // shown a clear downside and additional io_method awareness here
      // seems not great from an abstraction POV.
      flags |= READ_BUFFERS_SYNCHRONOUSLY;
      // Pin a buffer for the next call.  Same buffer entry, and
      // arbitrary I/O entry (they're all free).  We don't have to
      // adjust pinned_buffers because we're transferring one to caller
      // but pinning one more.
      //
      // In the fast path we don't need to check the pin limit.  We're
      // always allowed at least one pin so that progress can be made,
      // and that's all we need here.  Although two pins are momentarily
      // held at the same time, the model used here is that the stream
      // holds only one, and the other now belongs to the caller.
      if (!StartReadBuffer(stream.ios.op, subArr(stream.buffers, oldest_buffer_index), next_blocknum, flags)) {
        // Fast return.
        read_stream_count_prefetch(stream);
        return buffer;
      }
      // Next call must wait for I/O for the newly pinned buffer.
      stream.oldest_io_index = 0;
      stream.next_io_index = toInt16(stream.max_ios > 1 ? 1 : 0);
      stream.ios_in_progress = 1;
      stream.ios.buffer_index = oldest_buffer_index;
      stream.seq_blocknum = (next_blocknum + 1) >>> 0;
      // XXX: It might be worth triggering additional read-ahead here,
      // to avoid having to effectively do another synchronous IO for
      // the next block (if it were also a miss).
      // update I/O stats
      read_stream_count_io(stream, 1, stream.ios_in_progress);
      // update prefetch distance
      read_stream_count_prefetch(stream);
    } else {
      // No more blocks, end of stream.
      stream.readahead_distance = 0;
      stream.combine_distance = 0;
      stream.oldest_buffer_index = stream.next_buffer_index;
      stream.pinned_buffers = 0;
      stream.buffers[oldest_buffer_index] = InvalidBuffer;
    }
    stream.fast_path = false;
    return buffer;
  }
  if (stream.pinned_buffers === 0) {
    // End of stream reached?
    if (stream.readahead_distance === 0) {
      return InvalidBuffer;
    }
    // The usual order of operations is that we look ahead at the bottom
    // of this function after potentially finishing an I/O and making
    // space for more, but if we're just starting up we'll need to crank
    // the handle to get started.
    read_stream_look_ahead(stream);
    // End of stream reached?
    if (stream.pinned_buffers === 0) {
      return InvalidBuffer;
    }
  }
  // Grab the oldest pinned buffer and associated per-buffer data.
  oldest_buffer_index = stream.oldest_buffer_index;
  buffer = stream.buffers[oldest_buffer_index];
  if (per_buffer_data) {
    per_buffer_data[0] = get_per_buffer_data(stream, oldest_buffer_index);
  }
  // Do we have to wait for an associated I/O first?
  if (stream.ios_in_progress > 0 && InProgressIO.at(stream.ios, stream.oldest_io_index).buffer_index === oldest_buffer_index) {
    const io_index: number = stream.oldest_io_index;
    let needed_wait: boolean = false;
    // Sanity check that we still agree on the buffers.
    needed_wait = WaitReadBuffers(InProgressIO.at(stream.ios, io_index).op);
    stream.ios_in_progress--;
    if (++stream.oldest_io_index === stream.max_ios) {
      stream.oldest_io_index = 0;
    }
    // If the IO was executed synchronously, we will never see
    // WaitReadBuffers() block. Treat it as if it did block. This is
    // particularly crucial when effective_io_concurrency=0 is used, as
    // all IO will be synchronous.  Without treating synchronous IO as
    // having waited, we'd never allow the distance to get large enough to
    // allow for IO combining, resulting in bad performance.
    if (InProgressIO.at(stream.ios, io_index).op.flags & READ_BUFFERS_SYNCHRONOUSLY) {
      needed_wait = true;
    }
    // Count it as a wait if we need to wait for IO
    if (needed_wait) {
      read_stream_count_wait(stream);
    }
    // Have the read-ahead distance ramp up rapidly after we needed to
    // wait for IO. We only increase the read-ahead-distance when we
    // needed to wait, to avoid increasing the distance further than
    // necessary, as looking ahead too far can be costly, both due to the
    // cost of unnecessarily pinning many buffers and due to doing IOs
    // that may never be consumed if the stream is ended/reset before
    // completion.
    //
    // If we did not need to wait, the current distance was evidently
    // sufficient.
    //
    // NB: Must not increase the distance if we already reached the end of
    // the stream, as stream->readahead_distance == 0 is used to keep
    // track of having reached the end.
    if (stream.readahead_distance > 0 && needed_wait) {
      // wider temporary value, due to overflow risk
      let readahead_distance: number = 0;
      readahead_distance = stream.readahead_distance * 2;
      readahead_distance = readahead_distance < stream.max_pinned_buffers ? readahead_distance : stream.max_pinned_buffers;
      stream.readahead_distance = toInt16(readahead_distance);
    }
    // As we needed IO, prevent distances from being reduced within our
    // maximum look-ahead window. This avoids collapsing distances too
    // quickly in workloads where most of the required blocks are cached,
    // but where the remaining IOs are a sufficient enough factor to cause
    // a substantial slowdown if executed synchronously.
    //
    // There are valid arguments for preventing decay for max_ios or for
    // max_pinned_buffers.  But the argument for max_pinned_buffers seems
    // clearer - if we can't see any misses within the maximum look-ahead
    // distance, we can't do any useful read-ahead.
    stream.distance_decay_holdoff = stream.max_pinned_buffers & 0xffff;
    // Whether we needed to wait or not, allow for more IO combining if we
    // needed to do IO. The reason to do so independent of needing to wait
    // is that when the data is resident in the kernel page cache, IO
    // combining reduces the syscall / dispatch overhead, making it
    // worthwhile regardless of needing to wait.
    //
    // It is also important with io_uring as it will never signal the need
    // to wait for reads if all the data is in the page cache. There are
    // heuristics to deal with that in method_io_uring.c, but they only
    // work when the IO gets large enough.
    if (stream.combine_distance > 0 && stream.combine_distance < stream.io_combine_limit) {
      // wider temporary value, due to overflow risk
      let combine_distance: number = 0;
      combine_distance = stream.combine_distance * 2;
      combine_distance = combine_distance < stream.io_combine_limit ? combine_distance : stream.io_combine_limit;
      combine_distance = combine_distance < stream.max_pinned_buffers ? combine_distance : stream.max_pinned_buffers;
      stream.combine_distance = toInt16(combine_distance);
    }
    // If we've reached the first block of a sequential region we're
    // issuing advice for, cancel that until the next jump.  The kernel
    // will see the sequential preadv() pattern starting here.
    if (stream.advice_enabled && InProgressIO.at(stream.ios, io_index).op.blocknum === stream.seq_until_processed) {
      stream.seq_until_processed = InvalidBlockNumber;
    }
  }
  // We must zap this queue entry, or else it would appear as a forwarded
  // buffer.  If it's potentially in the overflow zone (ie from a
  // multi-block I/O that wrapped around the queue), also zap the copy.
  stream.buffers[oldest_buffer_index] = InvalidBuffer;
  if (oldest_buffer_index < stream.io_combine_limit - 1) {
    stream.buffers[stream.queue_size + oldest_buffer_index] = InvalidBuffer;
  }
  read_stream_count_prefetch(stream);
  // Pin transferred to caller.
  stream.pinned_buffers--;
  // Advance oldest buffer, with wrap-around.
  stream.oldest_buffer_index++;
  if (stream.oldest_buffer_index === stream.queue_size) {
    stream.oldest_buffer_index = 0;
  }
  // Prepare for the next call.
  read_stream_look_ahead(stream);
  // See if we can take the fast path for all-cached scans next time.
  if (stream.ios_in_progress === 0 && stream.forwarded_buffers === 0 && stream.pinned_buffers === 1 && stream.readahead_distance === 1 && stream.combine_distance === 1 && stream.pending_read_nblocks === 0 && stream.per_buffer_data_size === 0) {
    // The fast path spins on one buffer entry repeatedly instead of
    // rotating through the whole queue and clearing the entries behind
    // it.  If the buffer it starts with happened to be forwarded between
    // StartReadBuffers() calls and also wrapped around the circular queue
    // partway through, then a copy also exists in the overflow zone, and
    // it won't clear it out as the regular path would.  Do that now, so
    // it doesn't need code for that.
    if (stream.oldest_buffer_index < stream.io_combine_limit - 1) {
      stream.buffers[stream.queue_size + stream.oldest_buffer_index] = InvalidBuffer;
    }
    stream.fast_path = true;
  }
  return buffer;
}

/**
 * Transitional support for code that would like to perform or skip reads
 * itself, without using the stream.  Returns, and consumes, the next block
 * number that would be read by the stream's look-ahead algorithm, or
 * InvalidBlockNumber if the end of the stream is reached.  Also reports the
 * strategy that would be used to read it.
 */
export function read_stream_next_block(stream: ReadStream, strategy: Arr<BufferAccessStrategyData>): BlockNumber {
  strategy[0] = stream.ios.op.strategy;
  return read_stream_get_block(stream, null);
}

/**
 * Temporarily stop consuming block numbers from the block number callback.
 * If called inside the block number callback, its return value should be
 * returned by the callback.
 */
export function read_stream_pause(stream: ReadStream): BlockNumber {
  stream.resume_readahead_distance = stream.readahead_distance;
  stream.resume_combine_distance = stream.combine_distance;
  stream.readahead_distance = 0;
  stream.combine_distance = 0;
  return InvalidBlockNumber;
}

/**
 * Resume looking ahead after the block number callback reported
 * end-of-stream. This is useful for streams of self-referential blocks, after
 * a buffer needed to be consumed and examined to find more block numbers.
 */
export function read_stream_resume(stream: ReadStream): void {
  stream.readahead_distance = stream.resume_readahead_distance;
  stream.combine_distance = stream.resume_combine_distance;
}

/**
 * Stop using a buffer access strategy for reads from this stream.
 *
 * This clears the strategy for all of the stream's ReadBuffersOperations,
 * including those with in-progress IOs. The completion of an IO whose
 * strategy was cleared while it was in flight may have a small amount of its
 * read time attributed to IOCONTEXT_NORMAL instead of the strategy's
 * IOContext, because WaitReadBuffers() derives the IOContext from the (now
 * cleared) strategy. This is bounded by the stream's look-ahead window and
 * happens at most once, when the strategy is first cleared, so it is not worth
 * the complexity of preserving the original IOContext for those IOs.
 *
 * Note that the caller is responsible for freeing the strategy's memory.
 */
export function read_stream_clear_strategy(stream: ReadStream): void {
  for (let i: number = 0; i < stream.max_ios; ++i) {
    InProgressIO.at(stream.ios, i).op.strategy = null;
  }
}

/**
 * Reset a read stream by releasing any queued up buffers, allowing the stream
 * to be used again for different blocks.  This can be used to clear an
 * end-of-stream condition and start again, or to throw away blocks that were
 * speculatively read and read some different blocks instead.
 */
export function read_stream_reset(stream: ReadStream): void {
  let index: number = 0;
  let buffer: Buffer = 0;
  // Stop looking ahead.
  stream.readahead_distance = 0;
  stream.combine_distance = 0;
  // Forget buffered block number and fast path state.
  stream.buffered_blocknum = InvalidBlockNumber;
  stream.fast_path = false;
  // Unpin anything that wasn't consumed.
  while ((buffer = read_stream_next_buffer(stream, null)) !== InvalidBuffer) {
    ReleaseBuffer(buffer);
  }
  // Unpin any unused forwarded buffers.
  index = stream.next_buffer_index;
  while (index < stream.initialized_buffers && (buffer = stream.buffers[index]) !== InvalidBuffer) {
    stream.forwarded_buffers--;
    ReleaseBuffer(buffer);
    stream.buffers[index] = InvalidBuffer;
    if (index < stream.io_combine_limit - 1) {
      stream.buffers[stream.queue_size + index] = InvalidBuffer;
    }
    if (++index === stream.queue_size) {
      index = 0;
    }
  }
  // Start off assuming data is cached.
  stream.readahead_distance = 1;
  stream.combine_distance = 1;
  stream.resume_readahead_distance = stream.readahead_distance;
  stream.resume_combine_distance = stream.combine_distance;
  stream.distance_decay_holdoff = 0;
}

/** Release and free a read stream. */
export function read_stream_end(stream: ReadStream): void {
  read_stream_reset(stream);
  pfree(stream);
}
