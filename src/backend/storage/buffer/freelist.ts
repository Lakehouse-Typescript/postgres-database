// freelist.c
//   routines for managing the buffer pool's replacement strategy.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/buffer/freelist.c
import { GetPinLimit, TrackNewBufferPin, WaitBufHdrUnlocked, effective_io_concurrency, io_combine_limit } from './bufmgr.ts';
import { SetLatch } from '../ipc/latch.ts';
import { ShmemRequestStructWithOpts } from '../ipc/shmem.ts';
import { ProcGlobal } from '../lmgr/proc.ts';
import { NBuffers } from '../../utils/init/globals.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { IOCONTEXT_BULKREAD, IOCONTEXT_BULKWRITE, IOCONTEXT_NORMAL, IOCONTEXT_VACUUM } from '../../../include/pgstat.ts';
import { pg_atomic_uint32 } from '../../../include/port/atomics.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUF_REFCOUNT_ONE, BUF_USAGECOUNT_ONE } from '../../../include/storage/buf_internals.ts';
import { BufferDescriptorGetBuffer, GetBufferDescriptor } from '../../../include/storage/buf_internals.inline.ts';
import { BAS_BULKREAD, BAS_BULKWRITE, BAS_NORMAL, BAS_VACUUM } from '../../../include/storage/bufmgr.ts';
import { PGPROC } from '../../../include/storage/proc.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { pg_atomic_compare_exchange_u32, pg_atomic_compare_exchange_u64, pg_atomic_exchange_u32, pg_atomic_fetch_add_u32, pg_atomic_init_u32, pg_atomic_read_u32, pg_atomic_read_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocOf, allocator, asView, elemAt, globalRef, refAt, reserve, reserved, struct, viewRef } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { SpinLockInit, abort, spinOff, spinOn } from '../../../runtime/process.ts';
import type { IOContext } from '../../../include/pgstat.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { BufferDesc } from '../../../include/storage/buf_internals.ts';
import type { BufferAccessStrategyType } from '../../../include/storage/bufmgr.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';

/** The shared freelist control information. */
export class BufferStrategyControl extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get buffer_strategy_lock(): slock_t { return this.$m.getI32(this.$o); }
  set buffer_strategy_lock(v: slock_t) { this.$m.setI32(this.$o, v); }
  get nextVictimBuffer(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 4); }
  set nextVictimBuffer(v: pg_atomic_uint32) { this.nextVictimBuffer.$set(v); }
  /** Complete cycles of the clock-sweep */
  get completePasses(): number { return this.$m.getU32(this.$o + 8); }
  set completePasses(v: number) { this.$m.setU32(this.$o + 8, v); }
  /** Buffers allocated since last reset */
  get numBufferAllocs(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 12); }
  set numBufferAllocs(v: pg_atomic_uint32) { this.numBufferAllocs.$set(v); }
  get bgwprocno(): number { return this.$m.getI32(this.$o + 16); }
  set bgwprocno(v: number) { this.$m.setI32(this.$o + 16, v); }
  static of(p: any): BufferStrategyControl { return p === null || p.constructor === BufferStrategyControl ? p : p.$m !== undefined ? new BufferStrategyControl(p.$m, p.$o) : asView(BufferStrategyControl, p); }
  static at(p: Ptr, i: number): BufferStrategyControl { return new BufferStrategyControl(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): BufferStrategyControl { return new BufferStrategyControl(p.$m, p.$o + n); }
  static alloc(n: number = 20): BufferStrategyControl { const o = reserve(n); return new BufferStrategyControl(reserved, o); }
  static palloc(n: number = 20): BufferStrategyControl { const o = allocator.take(allocator.current(), n); return new BufferStrategyControl(reserved, o); }
  static $size = 20;
}

/**
 * Private (non-shared) state for managing a ring of shared buffers to re-use.
 * This is currently the only kind of BufferAccessStrategy object, but someday
 * we might have more kinds.
 */
export class BufferAccessStrategyData extends Struct {
  btype: BufferAccessStrategyType = 0;
  nbuffers: number = 0;
  current: number = 0;
  buffers: Arr<Buffer> = null;
  $copy(s: any): void { this.btype = s.btype; this.nbuffers = s.nbuffers; this.current = s.current; }
  $clear(): void { this.btype = 0; this.nbuffers = 0; this.current = 0; }
  static at(p: BufferAccessStrategyData, i: number): BufferAccessStrategyData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["btype", 0, "e32", 0], ["nbuffers", 4, "i32", 0], ["current", 8, "i32", 0], ["buffers", 12, "i32[]", -1]];
}

/** For error reports. */
const $c = 'freelist.c';

// The shared freelist control information.
// Spinlock: protects the values below
// clock-sweep hand: index of next buffer to consider grabbing. Note that
// this isn't a concrete buffer - we only ever increase the value. So, to
// get an actual buffer, it needs to be used modulo NBuffers.
// Statistics.  These counters should be wide enough that they can't
// overflow during a single bgwriter cycle.
// Complete cycles of the clock-sweep
// Buffers allocated since last reset
// Bgworker process to be notified upon activity or -1 if none. See
// StrategyNotifyBgWriter.
// Pointers to shared state
export let StrategyControl: BufferStrategyControl = null;
export function set_StrategyControl(v: BufferStrategyControl): BufferStrategyControl { return (StrategyControl = v); }

export const StrategyCtlShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: StrategyCtlShmemRequest, init_fn: StrategyCtlShmemInit });

// Private (non-shared) state for managing a ring of shared buffers to re-use.
// This is currently the only kind of BufferAccessStrategy object, but someday
// we might have more kinds.

// Overall strategy type

// Number of elements in buffers[] array

// Index of the "current" slot in the ring, ie, the one most recently
// returned by GetBufferFromRing.

// Array of buffer numbers.  InvalidBuffer (that is, zero) indicates we
// have not yet selected a buffer for this ring slot.  For allocation
// simplicity this is palloc'd together with the fixed fields of the
// struct.

// Prototypes for internal functions

/**
 * ClockSweepTick - Helper routine for StrategyGetBuffer()
 *
 * Move the clock hand one buffer ahead of its current position and return the
 * id of the buffer now under the hand.
 */
export function ClockSweepTick(): number {
  let victim: number = 0;
  // Atomically move hand ahead one buffer - if there's several processes
  // doing this, this can lead to buffers being returned slightly out of
  // apparent order.
  victim = pg_atomic_fetch_add_u32(StrategyControl.nextVictimBuffer, 1);
  if (victim >= NBuffers >>> 0) {
    const originalVictim: number = victim;
    // always wrap what we look up in BufferDescriptors
    victim = victim % (NBuffers >>> 0);
    // If we're the one that just caused a wraparound, force
    // completePasses to be incremented while holding the spinlock. We
    // need the spinlock so StrategySyncStart() can return a consistent
    // value consisting of nextVictimBuffer and completePasses.
    if (victim === 0) {
      const expected = [0];
      let wrapped: number = 0;
      let success: boolean = false;
      expected[0] = (originalVictim + 1) >>> 0;
      while (!success) {
        // Acquire the spinlock while increasing completePasses. That
        // allows other readers to read nextVictimBuffer and
        // completePasses in a consistent manner which is required for
        // StrategySyncStart().  In theory delaying the increment
        // could lead to an overflow of nextVictimBuffers, but that's
        // highly unlikely and wouldn't be particularly harmful.
        spinOn(StrategyControl.$m, StrategyControl.$o);
        wrapped = expected[0] % (NBuffers >>> 0);
        success = pg_atomic_compare_exchange_u32(StrategyControl.nextVictimBuffer, expected, wrapped);
        if (success) {
          StrategyControl.completePasses = (StrategyControl.completePasses + 1) >>> 0;
        }
        spinOff(StrategyControl.$m, StrategyControl.$o);
      }
    }
  }
  return victim;
}

/**
 * StrategyGetBuffer
 *
 * Called by the bufmgr to get the next candidate buffer to use in
 * GetVictimBuffer(). The only hard requirement GetVictimBuffer() has is that
 * the selected buffer must not currently be pinned by anyone.
 *
 * strategy is a BufferAccessStrategy object, or NULL for default strategy.
 *
 * It is the callers responsibility to ensure the buffer ownership can be
 * tracked via TrackNewBufferPin().
 *
 * The buffer is pinned and marked as owned, using TrackNewBufferPin(),
 * before returning.
 */
export function StrategyGetBuffer(strategy: BufferAccessStrategyData, buf_state: Arr<bigint>, from_ring: Arr<boolean>): BufferDesc {
  let buf: BufferDesc = null;
  let bgwprocno: number = 0;
  let trycounter: number = 0;
  from_ring[0] = false;
  // If given a strategy object, see whether it can select a buffer. We
  // assume strategy objects don't need buffer_strategy_lock.
  if (strategy !== null) {
    buf = GetBufferFromRing(strategy, buf_state);
    if (buf !== null) {
      from_ring[0] = true;
      return buf;
    }
  }
  // If asked, we need to waken the bgwriter. Since we don't want to rely on
  // a spinlock for this we force a read from shared memory once, and then
  // set the latch based on that value. We need to go through that length
  // because otherwise bgwprocno might be reset while/after we check because
  // the compiler might just reread from memory.
  //
  // This can possibly set the latch of the wrong process if the bgwriter
  // dies in the wrong moment. But since PGPROC->procLatch is never
  // deallocated the worst consequence of that is that we set the latch of
  // some arbitrary process.
  bgwprocno = refAt(StrategyControl, 16, "i32")[0];
  if (bgwprocno !== -1) {
    // reset bgwprocno first, before setting the latch
    StrategyControl.bgwprocno = -1;
    // Not acquiring ProcArrayLock here which is slightly icky. It's
    // actually fine because procLatch isn't ever freed, so we just can
    // potentially set the wrong process' (or no process') latch.
    SetLatch(PGPROC.at(ProcGlobal.allProcs, bgwprocno).procLatch);
  }
  // We count buffer allocation requests so that the bgwriter can estimate
  // the rate of buffer consumption.  Note that buffers recycled by a
  // strategy object are intentionally not counted here.
  pg_atomic_fetch_add_u32(StrategyControl.numBufferAllocs, 1);
  // Use the "clock sweep" algorithm to find a free buffer
  trycounter = NBuffers;
  for (;;) {
    const old_buf_state = [0n];
    let local_buf_state: bigint = 0n;
    buf = GetBufferDescriptor(ClockSweepTick());
    // Check whether the buffer can be used and pin it if so. Do this
    // using a CAS loop, to avoid having to lock the buffer header.
    old_buf_state[0] = pg_atomic_read_u64(buf.state);
    for (;;) {
      local_buf_state = old_buf_state[0];
      // If the buffer is pinned or has a nonzero usage_count, we cannot
      // use it; decrement the usage_count (unless pinned) and keep
      // scanning.
      if (Number(BigInt.asUintN(32, local_buf_state & 262143n)) !== 0) {
        if (--trycounter === 0) {
          // We've scanned all the buffers without making any state
          // changes, so all the buffers are pinned (or were when we
          // looked at them). We could hope that someone will free
          // one eventually, but it's probably better to fail than
          // to risk getting stuck in an infinite loop.
          throw elog(21, $c, 274, 'StrategyGetBuffer')("no unpinned buffers available");
        }
        break;
      }
      // See equivalent code in PinBuffer()
      if ((local_buf_state & 4194304n) !== 0n) {
        old_buf_state[0] = WaitBufHdrUnlocked(buf);
        continue;
      }
      if (Number(BigInt.asUintN(32, (local_buf_state & 3932160n) >> 18n)) !== 0) {
        local_buf_state = BigInt.asUintN(64, local_buf_state - 262144n);
        if (pg_atomic_compare_exchange_u64(buf.state, old_buf_state, local_buf_state)) {
          trycounter = NBuffers;
          break;
        }
      } else {
        // pin the buffer if the CAS succeeds
        local_buf_state = BigInt.asUintN(64, local_buf_state + 1n);
        if (pg_atomic_compare_exchange_u64(buf.state, old_buf_state, local_buf_state)) {
          // Found a usable buffer
          if (strategy !== null) {
            AddBufferToRing(strategy, buf);
          }
          buf_state[0] = local_buf_state;
          TrackNewBufferPin(BufferDescriptorGetBuffer(buf));
          return buf;
        }
      }
    }
  }
}

/**
 * StrategySyncStart -- tell BgBufferSync where to start syncing
 *
 * The result is the buffer index of the best buffer to sync first.
 * BgBufferSync() will proceed circularly around the buffer array from there.
 *
 * In addition, we return the completed-pass count (which is effectively
 * the higher-order bits of nextVictimBuffer) and the count of recent buffer
 * allocs if non-NULL pointers are passed.  The alloc count is reset after
 * being read.
 */
export function StrategySyncStart(complete_passes: Arr<number>, num_buf_alloc: Arr<number>): number {
  let nextVictimBuffer: number = 0;
  let result: number = 0;
  spinOn(StrategyControl.$m, StrategyControl.$o);
  nextVictimBuffer = pg_atomic_read_u32(StrategyControl.nextVictimBuffer);
  result = nextVictimBuffer % (NBuffers >>> 0) | 0;
  if (complete_passes) {
    complete_passes[0] = StrategyControl.completePasses;
    // Additionally add the number of wraparounds that happened before
    // completePasses could be incremented. C.f. ClockSweepTick().
    complete_passes[0] = (complete_passes[0] + ((nextVictimBuffer / (NBuffers >>> 0)) >>> 0)) >>> 0;
  }
  if (num_buf_alloc) {
    num_buf_alloc[0] = pg_atomic_exchange_u32(StrategyControl.numBufferAllocs, 0);
  }
  spinOff(StrategyControl.$m, StrategyControl.$o);
  return result;
}

/**
 * StrategyNotifyBgWriter -- set or clear allocation notification latch
 *
 * If bgwprocno isn't -1, the next invocation of StrategyGetBuffer will
 * set that latch.  Pass -1 to clear the pending notification before it
 * happens.  This feature is used by the bgwriter process to wake itself up
 * from hibernation, and is not meant for anybody else to use.
 */
export function StrategyNotifyBgWriter(bgwprocno: number): void {
  // We acquire buffer_strategy_lock just to ensure that the store appears
  // atomic to StrategyGetBuffer.  The bgwriter should call this rather
  // infrequently, so there's no performance penalty from being safe.
  spinOn(StrategyControl.$m, StrategyControl.$o);
  StrategyControl.bgwprocno = bgwprocno;
  spinOff(StrategyControl.$m, StrategyControl.$o);
}

/**
 * StrategyCtlShmemRequest -- request shared memory for the buffer
 *   cache replacement strategy.
 */
export function StrategyCtlShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Buffer Strategy Status"), size: BufferStrategyControl.$size, ptr: viewRef(globalRef(() => StrategyControl, (v) => { StrategyControl = v; }, "ptr"), BufferStrategyControl) }));
}

/** StrategyCtlShmemInit -- initialize the buffer cache replacement strategy. */
export function StrategyCtlShmemInit(arg: any): void {
  SpinLockInit(refAt(StrategyControl, 0, "i32"));
  // Initialize the clock-sweep pointer
  pg_atomic_init_u32(StrategyControl.nextVictimBuffer, 0);
  // Clear statistics
  StrategyControl.completePasses = 0;
  pg_atomic_init_u32(StrategyControl.numBufferAllocs, 0);
  // No pending notification
  StrategyControl.bgwprocno = -1;
}

// Backend-private buffer ring management

/**
 * GetAccessStrategy -- create a BufferAccessStrategy object
 *
 * The object is allocated in the current memory context.
 */
export function GetAccessStrategy(btype: BufferAccessStrategyType): BufferAccessStrategyData {
  let ring_size_kb: number = 0;
  // Select ring size to use.  See buffer/README for rationales.
  //
  // Note: if you change the ring size for BAS_BULKREAD, see also
  // SYNC_SCAN_REPORT_INTERVAL in access/heap/syncscan.c.
  switch (btype) {
    case BAS_NORMAL:
      // if someone asks for NORMAL, just give 'em a "default" object
      return null;
    case BAS_BULKREAD:
      {
        let ring_max_kb: number = 0;
        // The ring always needs to be large enough to allow some
        // separation in time between providing a buffer to the user
        // of the strategy and that buffer being reused. Otherwise the
        // user's pin will prevent reuse of the buffer, even without
        // concurrent activity.
        //
        // We also need to ensure the ring always is large enough for
        // SYNC_SCAN_REPORT_INTERVAL, as noted above.
        //
        // Thus we start out a minimal size and increase the size
        // further if appropriate.
        ring_size_kb = 256;
        // There's no point in a larger ring if we won't be allowed to
        // pin sufficiently many buffers.  But we never limit to less
        // than the minimal size above.
        ring_max_kb = Math.imul(GetPinLimit(), Math.trunc(BLCKSZ / 1024)) >>> 0 | 0;
        ring_max_kb = ring_size_kb > ring_max_kb ? ring_size_kb : ring_max_kb;
        // We would like the ring to additionally have space for the
        // configured degree of IO concurrency. While being read in,
        // buffers can obviously not yet be reused.
        //
        // Each IO can be up to io_combine_limit blocks large, and we
        // want to start up to effective_io_concurrency IOs.
        //
        // Note that effective_io_concurrency may be 0, which disables
        // AIO.
        ring_size_kb += Math.trunc(BLCKSZ / 1024) * io_combine_limit * effective_io_concurrency;
        if (ring_size_kb > ring_max_kb) {
          ring_size_kb = ring_max_kb;
        }
        break;
      }
    case BAS_BULKWRITE:
      ring_size_kb = 16384;
      break;
    case BAS_VACUUM:
      ring_size_kb = 2048;
      break;
    default:
      throw elog(21, $c, 495, 'GetAccessStrategy')("unrecognized buffer access strategy: %d", btype | 0);
      return null; // keep compiler quiet
  }
  return GetAccessStrategyWithSize(btype, ring_size_kb);
}

/**
 * GetAccessStrategyWithSize -- create a BufferAccessStrategy object with a
 *   number of buffers equivalent to the passed in size.
 *
 * If the given ring size is 0, no BufferAccessStrategy will be created and
 * the function will return NULL.  ring_size_kb must not be negative.
 */
export function GetAccessStrategyWithSize(btype: BufferAccessStrategyType, ring_size_kb: number): BufferAccessStrategyData {
  let ring_buffers: number = 0;
  let strategy: BufferAccessStrategyData = null;
  // Figure out how many buffers ring_size_kb is
  ring_buffers = Math.trunc(ring_size_kb / Math.trunc(BLCKSZ / 1024));
  // 0 means unlimited, so no BufferAccessStrategy required
  if (ring_buffers === 0) {
    return null;
  }
  // Cap to 1/8th of shared_buffers
  ring_buffers = Math.trunc(NBuffers / 8) < ring_buffers ? Math.trunc(NBuffers / 8) : ring_buffers;
  // NBuffers should never be less than 16, so this shouldn't happen
  // Allocate the object and initialize all elements to zeroes
  strategy = allocOf(BufferAccessStrategyData, 12 /* buffers */ + ring_buffers * 4);
  // Set fields that don't start out zero
  strategy.btype = btype;
  strategy.nbuffers = ring_buffers;
  return strategy;
}

/**
 * GetAccessStrategyBufferCount -- an accessor for the number of buffers in
 *   the ring
 *
 * Returns 0 on NULL input to match behavior of GetAccessStrategyWithSize()
 * returning NULL with 0 size.
 */
export function GetAccessStrategyBufferCount(strategy: BufferAccessStrategyData): number {
  if (strategy === null) {
    return 0;
  }
  return strategy.nbuffers;
}

/**
 * GetAccessStrategyPinLimit -- get cap of number of buffers that should be pinned
 *
 * When pinning extra buffers to look ahead, users of a ring-based strategy are
 * in danger of pinning too much of the ring at once while performing look-ahead.
 * For some strategies, that means "escaping" from the ring, and in others it
 * means forcing dirty data to disk very frequently with associated WAL
 * flushing.  Since external code has no insight into any of that, allow
 * individual strategy types to expose a clamp that should be applied when
 * deciding on a maximum number of buffers to pin at once.
 *
 * Callers should combine this number with other relevant limits and take the
 * minimum.
 */
export function GetAccessStrategyPinLimit(strategy: BufferAccessStrategyData): number {
  if (strategy === null) {
    return NBuffers;
  }
  switch (strategy.btype) {
    case BAS_BULKREAD:
      // Since BAS_BULKREAD uses StrategyRejectBuffer(), dirty buffers
      // shouldn't be a problem and the caller is free to pin up to the
      // entire ring at once.
      return strategy.nbuffers;
    default:
      // Tell caller not to pin more than half the buffers in the ring.
      // This is a trade-off between look ahead distance and deferring
      // writeback and associated WAL traffic.
      return Math.trunc(strategy.nbuffers / 2);
  }
}

/**
 * FreeAccessStrategy -- release a BufferAccessStrategy object
 *
 * A simple pfree would do at the moment, but we would prefer that callers
 * don't assume that much about the representation of BufferAccessStrategy.
 */
export function FreeAccessStrategy(strategy: BufferAccessStrategyData): void {
  // don't crash if called on a "default" strategy
  if (strategy !== null) {
    pfree(strategy);
  }
}

/**
 * GetBufferFromRing -- returns a buffer from the ring, or NULL if the
 *   ring is empty / not usable.
 *
 * The buffer is pinned and marked as owned, using TrackNewBufferPin(), before
 * returning.
 */
export function GetBufferFromRing(strategy: BufferAccessStrategyData, buf_state: Arr<bigint>): BufferDesc {
  let buf: BufferDesc = null;
  let bufnum: Buffer = 0;
  const old_buf_state = [0n];
  let local_buf_state: bigint = 0n; // to avoid repeated (de-)referencing
  // Advance to next ring slot
  if (++strategy.current >= strategy.nbuffers) {
    strategy.current = 0;
  }
  // If the slot hasn't been filled yet, tell the caller to allocate a new
  // buffer with the normal allocation strategy.  He will then fill this
  // slot by calling AddBufferToRing with the new buffer.
  bufnum = strategy.buffers[strategy.current];
  if (bufnum === InvalidBuffer) {
    return null;
  }
  buf = GetBufferDescriptor(bufnum - 1 >>> 0);
  // Check whether the buffer can be used and pin it if so. Do this using a
  // CAS loop, to avoid having to lock the buffer header.
  old_buf_state[0] = pg_atomic_read_u64(buf.state);
  for (;;) {
    local_buf_state = old_buf_state[0];
    // If the buffer is pinned we cannot use it under any circumstances.
    //
    // If usage_count is 0 or 1 then the buffer is fair game (we expect 1,
    // since our own previous usage of the ring element would have left it
    // there, but it might've been decremented by clock-sweep since then).
    // A higher usage_count indicates someone else has touched the buffer,
    // so we shouldn't re-use it.
    if (Number(BigInt.asUintN(32, local_buf_state & 262143n)) !== 0 || Number(BigInt.asUintN(32, (local_buf_state & 3932160n) >> 18n)) > 1) {
      break;
    }
    // See equivalent code in PinBuffer()
    if ((local_buf_state & 4194304n) !== 0n) {
      old_buf_state[0] = WaitBufHdrUnlocked(buf);
      continue;
    }
    // pin the buffer if the CAS succeeds
    local_buf_state = BigInt.asUintN(64, local_buf_state + 1n);
    if (pg_atomic_compare_exchange_u64(buf.state, old_buf_state, local_buf_state)) {
      buf_state[0] = local_buf_state;
      TrackNewBufferPin(BufferDescriptorGetBuffer(buf));
      return buf;
    }
  }
  // Tell caller to allocate a new buffer with the normal allocation
  // strategy.  He'll then replace this ring element via AddBufferToRing.
  return null;
}

/** AddBufferToRing -- add a buffer to the buffer ring */
export function AddBufferToRing(strategy: BufferAccessStrategyData, buf: BufferDesc): void {
  strategy.buffers[strategy.current] = BufferDescriptorGetBuffer(buf);
}

/**
 * Utility function returning the IOContext of a given BufferAccessStrategy's
 * strategy ring.
 */
export function IOContextForStrategy(strategy: BufferAccessStrategyData): IOContext {
  if (strategy === null) {
    return IOCONTEXT_NORMAL;
  }
  switch (strategy.btype) {
    case BAS_NORMAL:
      // Currently, GetAccessStrategy() returns NULL for
      // BufferAccessStrategyType BAS_NORMAL, so this case is
      // unreachable.
      abort();
      return IOCONTEXT_NORMAL;
    case BAS_BULKREAD:
      return IOCONTEXT_BULKREAD;
    case BAS_BULKWRITE:
      return IOCONTEXT_BULKWRITE;
    case BAS_VACUUM:
      return IOCONTEXT_VACUUM;
  }
  throw elog(21, $c, 733, 'IOContextForStrategy')("unrecognized BufferAccessStrategyType: %d", strategy.btype);
  abort();
}

/**
 * StrategyRejectBuffer -- consider rejecting a dirty buffer
 *
 * When a nondefault strategy is used, the buffer manager calls this function
 * when it turns out that the buffer selected by StrategyGetBuffer needs to
 * be written out and doing so would require flushing WAL too.  This gives us
 * a chance to choose a different victim.
 *
 * Returns true if buffer manager should ask for a new victim, and false
 * if this buffer should be written and re-used.
 */
export function StrategyRejectBuffer(strategy: BufferAccessStrategyData, buf: BufferDesc, from_ring: boolean): boolean {
  // We only do this in bulkread mode
  if (strategy.btype !== BAS_BULKREAD) {
    return false;
  }
  // Don't muck with behavior of normal buffer-replacement strategy
  if (!from_ring || strategy.buffers[strategy.current] !== BufferDescriptorGetBuffer(buf)) {
    return false;
  }
  // Remove the dirty buffer from the ring; necessary to prevent infinite
  // loop if all ring members are dirty.
  strategy.buffers[strategy.current] = InvalidBuffer;
  return true;
}
