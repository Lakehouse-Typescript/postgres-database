// localbuf.c
//   local buffer manager. Fast buffer manager for temporary tables,
//   which never need to be WAL-logged or checkpointed, etc.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994-5, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/buffer/localbuf.c
import { ParallelWorkerNumber } from '../../access/transam/parallel.ts';
import { pgBufferUsage } from '../../executor/instrument.ts';
import { pgaio_wref_clear, pgaio_wref_valid, pgaio_wref_wait } from '../aio/aio.ts';
import { track_io_timing } from './bufmgr.ts';
import { PageSetChecksum } from '../page/bufpage.ts';
import { smgrnblocks, smgropen, smgrzeroextend } from '../smgr/smgr.ts';
import { pgstat_count_io_op, pgstat_count_io_op_time, pgstat_prepare_io_time } from '../../utils/activity/pgstat_io.ts';
import { errcode, errmsg, format_elog_string, pre_format_elog_string } from '../../utils/error/elog.ts';
import { MyProcNumber } from '../../utils/init/globals.ts';
import { set_GUC_check_errdetail_string } from '../../utils/misc/guc.ts';
import { num_temp_buffers } from '../../utils/misc/guc_tables.ts';
import { TopMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner, ResourceOwnerEnlarge } from '../../utils/resowner/resowner.ts';
import { GetRelationPath } from '../../../common/relpath.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { PG_IO_ALIGN_SIZE } from '../../../include/pg_config_manual.ts';
import { IOCONTEXT_NORMAL, IOOBJECT_TEMP_RELATION, IOOP_EVICT, IOOP_EXTEND, IOOP_WRITE } from '../../../include/pgstat.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { PgAioWaitRef } from '../../../include/storage/aio_types.ts';
import { InvalidBlockNumber, MaxBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BM_DIRTY, BM_IO_ERROR, BM_MAX_USAGE_COUNT, BM_TAG_VALID, BM_VALID, BUFFER_IO_ALREADY_DONE, BUFFER_IO_IN_PROGRESS, BUFFER_IO_READY_FOR_IO, BUF_FLAG_MASK, BUF_REFCOUNT_ONE, BUF_USAGECOUNT_MASK, BUF_USAGECOUNT_ONE, BufferDesc, BufferTag } from '../../../include/storage/buf_internals.ts';
import { BufTagGetForkNum, BufTagGetRelFileLocator, BufTagMatchesRelFileLocator, BufferDescriptorGetBuffer, ClearBufferTag, GetLocalBufferDescriptor, InitBufferTag, ResourceOwnerForgetBuffer, ResourceOwnerRememberBuffer } from '../../../include/storage/buf_internals.inline.ts';
import { PrefetchBufferResult } from '../../../include/storage/bufmgr.ts';
import { smgrwrite } from '../../../include/storage/smgr.inline.ts';
import { PGC_S_TEST } from '../../../include/utils/guc.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE } from '../../../include/utils/hsearch.ts';
import { RelationGetSmgr } from '../../../include/utils/rel.inline.ts';
import { pg_atomic_read_u64, pg_atomic_unlocked_write_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, fillAs, memset, newArray, numbers, or64, setPlain, sizeof } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { errno } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, MemoryContextAllocAligned } from '../../../runtime/memory.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { StartBufferIOResult } from '../../../include/storage/buf_internals.ts';
import type { BufferManagerRelation } from '../../../include/storage/bufmgr.ts';
import type { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import type { SMgrRelationData } from '../../../include/storage/smgr.ts';
import type { GucSource } from '../../../include/utils/guc.ts';
import type { HTAB } from '../../../runtime/hash.ts';

/** entry for buffer lookup hashtable */
export class LocalBufferLookupEnt extends Struct {
  /** Tag of a disk page */
  key: BufferTag = BufferTag.alloc();
  /** Associated local buffer's index */
  id: number = 0;
  $copy(s: any): void { this.key.$set(s.key); this.id = s.id; }
  $clear(): void { memset(this.key, 0, BufferTag.$size); this.id = 0; }
  static at(p: LocalBufferLookupEnt, i: number): LocalBufferLookupEnt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["key", 0, "mem", 0, () => BufferTag], ["id", 20, "i32", 0]];
}

/** For error reports. */
const $c = 'localbuf.c';

// #define LBDEBUG
// entry for buffer lookup hashtable
// Tag of a disk page
// Associated local buffer's index
// Note: this macro only works on local buffers, not shared ones!
export let NLocBuffer: number = 0; // until buffers are initialized
export function set_NLocBuffer(v: number): number { return (NLocBuffer = v); }

export let LocalBufferDescriptors: BufferDesc = null;
export function set_LocalBufferDescriptors(v: BufferDesc): BufferDesc { return (LocalBufferDescriptors = v); }

export let LocalBufferBlockPointers: Arr<any> = null;
export function set_LocalBufferBlockPointers(v: Arr<any>): Arr<any> { return (LocalBufferBlockPointers = v); }

export let LocalRefCount: Arr<number> = null;
export function set_LocalRefCount(v: Arr<number>): Arr<number> { return (LocalRefCount = v); }

export let nextFreeLocalBufId: number = 0;
export function set_nextFreeLocalBufId(v: number): number { return (nextFreeLocalBufId = v); }

export let LocalBufHash: HTAB = null;
export function set_LocalBufHash(v: HTAB): HTAB { return (LocalBufHash = v); }

// number of local buffers pinned at least once
export let NLocalPinnedBuffers: number = 0;
export function set_NLocalPinnedBuffers(v: number): number { return (NLocalPinnedBuffers = v); }

/**
 * PrefetchLocalBuffer -
 *   initiate asynchronous read of a block of a relation
 *
 * Do PrefetchBuffer's work for temporary relations.
 * No-op if prefetching isn't compiled in.
 */
export function PrefetchLocalBuffer(smgr: SMgrRelationData, forkNum: ForkNumber, blockNum: BlockNumber): PrefetchBufferResult {
  // identity of requested block
  let hresult: LocalBufferLookupEnt = null;
  const newTag = BufferTag.alloc();
  InitBufferTag(newTag, smgr.smgr_rlocator, forkNum, blockNum);
  // Initialize local buffers if first request in this session
  if (LocalBufHash === null) {
    InitLocalBuffers();
  }
  // See if the desired buffer already exists
  hresult = hash_search(LocalBufHash, newTag, HASH_FIND, null);
  const result = new PrefetchBufferResult();
  result.recent_buffer = InvalidBuffer;
  if (hresult) {
    // Yes, so nothing to do
    result.recent_buffer = -hresult.id - 1;
  }
  // USE_PREFETCH
  return result;
}

/**
 * LocalBufferAlloc -
 *   Find or create a local buffer for the given page of the given relation.
 *
 * API is similar to bufmgr.c's BufferAlloc, except that we do not need to do
 * any locking since this is all local.  We support only default access
 * strategy (hence, usage_count is always advanced).
 */
export function LocalBufferAlloc(smgr: SMgrRelationData, forkNum: ForkNumber, blockNum: BlockNumber, foundPtr: Arr<boolean>): BufferDesc {
  // identity of requested block
  let hresult: LocalBufferLookupEnt = null;
  let bufHdr: BufferDesc = null;
  let victim_buffer: Buffer = 0;
  let bufid: number = 0;
  const found = [false];
  const newTag = BufferTag.alloc();
  InitBufferTag(newTag, smgr.smgr_rlocator, forkNum, blockNum);
  // Initialize local buffers if first request in this session
  if (LocalBufHash === null) {
    InitLocalBuffers();
  }
  ResourceOwnerEnlarge(CurrentResourceOwner);
  // See if the desired buffer already exists
  hresult = hash_search(LocalBufHash, newTag, HASH_FIND, null);
  if (hresult) {
    bufid = hresult.id;
    bufHdr = GetLocalBufferDescriptor(bufid >>> 0);
    foundPtr[0] = PinLocalBuffer(bufHdr, true);
  } else {
    let buf_state: bigint = 0n;
    victim_buffer = GetLocalVictimBuffer();
    bufid = -victim_buffer - 1;
    bufHdr = GetLocalBufferDescriptor(bufid >>> 0);
    hresult = hash_search(LocalBufHash, newTag, HASH_ENTER, found);
    if (found[0]) { // shouldn't happen
      throw elog(21, $c, 160, 'LocalBufferAlloc')("local buffer hash table corrupted");
    }
    hresult.id = bufid;
    // it's all ours now.
    setPlain(bufHdr, newTag, 20);
    buf_state = pg_atomic_read_u64(bufHdr.state);
    buf_state = buf_state & 18446744056529944575n;
    buf_state = buf_state | 33816576n;
    pg_atomic_unlocked_write_u64(bufHdr.state, buf_state);
    foundPtr[0] = false;
  }
  return bufHdr;
}

/** Like FlushBuffer(), just for local buffers. */
export function FlushLocalBuffer(bufHdr: BufferDesc, reln: SMgrRelationData): void {
  const localpage: Ptr = LocalBufferBlockPointers[-(bufHdr.buf_id + 2)];
  // Try to start an I/O operation.  There currently are no reasons for
  // StartLocalBufferIO to return anything other than
  // BUFFER_IO_READY_FOR_IO, so we raise an error in that case.
  if (StartLocalBufferIO(bufHdr, false, true, null) !== BUFFER_IO_READY_FOR_IO) {
    throw elog(21, $c, 196, 'FlushLocalBuffer')("failed to start write IO on local buffer");
  }
  // Find smgr relation for buffer
  if (reln === null) {
    reln = smgropen(BufTagGetRelFileLocator(bufHdr), MyProcNumber);
  }
  PageSetChecksum(localpage, bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */));
  let io_start = new instr_time();
  io_start.$set(pgstat_prepare_io_time(track_io_timing));
  // And write...
  smgrwrite(reln, BufTagGetForkNum(bufHdr), bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */), localpage, false);
  // Temporary table I/O does not use Buffer Access Strategies
  pgstat_count_io_op_time(IOOBJECT_TEMP_RELATION, IOCONTEXT_NORMAL, IOOP_WRITE, io_start.$clone(), 1, BLCKSZ);
  // Mark not-dirty
  TerminateLocalBufferIO(bufHdr, true, 0n, false);
  pgBufferUsage.local_blks_written++;
}

export function GetLocalVictimBuffer(): Buffer {
  let victim_bufid: number = 0;
  let trycounter: number = 0;
  let bufHdr: BufferDesc = null;
  ResourceOwnerEnlarge(CurrentResourceOwner);
  // Need to get a new buffer.  We use a clock-sweep algorithm (essentially
  // the same as what freelist.c does now...)
  trycounter = NLocBuffer;
  for (;;) {
    victim_bufid = nextFreeLocalBufId;
    if (++nextFreeLocalBufId >= NLocBuffer) {
      nextFreeLocalBufId = 0;
    }
    bufHdr = GetLocalBufferDescriptor(victim_bufid >>> 0);
    if (LocalRefCount[victim_bufid] === 0) {
      let buf_state: bigint = pg_atomic_read_u64(bufHdr.state);
      if (Number(BigInt.asUintN(32, (buf_state & 3932160n) >> 18n)) > 0) {
        buf_state = BigInt.asUintN(64, buf_state - 262144n);
        pg_atomic_unlocked_write_u64(bufHdr.state, buf_state);
        trycounter = NLocBuffer;
      } else if (Number(BigInt.asUintN(32, buf_state & 262143n)) > 0) {
        // This can be reached if the backend initiated AIO for this
        // buffer and then errored out.
      } else {
        // Found a usable buffer
        PinLocalBuffer(bufHdr, false);
        break;
      }
    } else if (--trycounter === 0) {
      throw ereport(21, $c, 272, 'GetLocalVictimBuffer')(errcode(197), errmsg("no empty local buffer available"));
    }
  }
  // lazy memory allocation: allocate space on first use of a buffer.
  if (LocalBufferBlockPointers[-(bufHdr.buf_id + 2)] === null) {
    // Set pointer for use by BufferGetBlock() macro
    LocalBufferBlockPointers[-(bufHdr.buf_id + 2)] = GetLocalBufferStorage();
  }
  // this buffer is not referenced but it might still be dirty. if that's
  // the case, write it out before reusing it!
  if (pg_atomic_read_u64(bufHdr.state) & 8388608n) {
    FlushLocalBuffer(bufHdr, null);
  }
  // Remove the victim buffer from the hashtable and mark as invalid.
  if (pg_atomic_read_u64(bufHdr.state) & 33554432n) {
    InvalidateLocalBuffer(bufHdr, false);
    pgstat_count_io_op(IOOBJECT_TEMP_RELATION, IOCONTEXT_NORMAL, IOOP_EVICT, 1, 0);
  }
  return BufferDescriptorGetBuffer(bufHdr);
}

/** see GetPinLimit() */
export function GetLocalPinLimit(): number {
  // Every backend has its own temporary buffers, but we leave headroom for
  // concurrent pin-holders -- like multiple scans in the same query.
  return Math.trunc(num_temp_buffers / 4) >>> 0;
}

/** see GetAdditionalPinLimit() */
export function GetAdditionalLocalPinLimit(): number {
  const total: number = GetLocalPinLimit();
  if (NLocalPinnedBuffers >>> 0 >= total) {
    return 0;
  }
  return (total - (NLocalPinnedBuffers >>> 0)) >>> 0;
}

/** see LimitAdditionalPins() */
export function LimitAdditionalLocalPins(additional_pins: Arr<number>): void {
  let max_pins: number = 0;
  if (additional_pins[0] <= 1) {
    return;
  }
  // In contrast to LimitAdditionalPins() other backends don't play a role
  // here. We can allow up to NLocBuffer pins in total, but it might not be
  // initialized yet so read num_temp_buffers.
  max_pins = num_temp_buffers - NLocalPinnedBuffers >>> 0;
  if (additional_pins[0] >= max_pins) {
    additional_pins[0] = max_pins;
  }
}

/**
 * Implementation of ExtendBufferedRelBy() and ExtendBufferedRelTo() for
 * temporary buffers.
 */
export function ExtendBufferedRelLocal(bmr: BufferManagerRelation, fork: ForkNumber, flags: number, extend_by_in: number, extend_upto: BlockNumber, buffers: Arr<Buffer>, extended_by: Arr<number>): BlockNumber {
  const extend_by = [extend_by_in];
  let first_block: BlockNumber = 0;
  // Initialize local buffers if first request in this session
  if (LocalBufHash === null) {
    InitLocalBuffers();
  }
  LimitAdditionalLocalPins(extend_by);
  for (let i: number = 0; i < extend_by[0]; i++) {
    let buf_hdr: BufferDesc = null;
    let buf_block: any = null;
    buffers[i] = GetLocalVictimBuffer();
    buf_hdr = GetLocalBufferDescriptor(-buffers[i] - 1 >>> 0);
    buf_block = LocalBufferBlockPointers[-(buf_hdr.buf_id + 2)];
    // new buffers are zero-filled
    fillAs(buf_block, "any", 0, 8192);
  }
  first_block = smgrnblocks(bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr, fork);
  if (extend_upto !== InvalidBlockNumber) {
    // In contrast to shared relations, nothing could change the relation
    // size concurrently. Thus we shouldn't end up finding that we don't
    // need to do anything.
  }
  // Fail if relation is already at maximum possible length
  if (BigInt.asUintN(64, BigInt(first_block) + BigInt(extend_by[0])) >= 4294967294n) {
    throw ereport(21, $c, 401, 'ExtendBufferedRelLocal')(errcode(261), errmsg("cannot extend relation %s beyond %u blocks", GetRelationPath((bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.dbOid, (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.spcOid, (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.relNumber, (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator.backend, fork).str, 0xfffffffe));
  }
  for (let i: number = 0; i < extend_by[0]; i++) {
    let victim_buf_id: number = 0;
    let victim_buf_hdr: BufferDesc = null;
    let hresult: LocalBufferLookupEnt = null;
    const found = [false];
    victim_buf_id = -buffers[i] - 1;
    victim_buf_hdr = GetLocalBufferDescriptor(victim_buf_id >>> 0);
    // in case we need to pin an existing buffer below
    ResourceOwnerEnlarge(CurrentResourceOwner);
    const tag = BufferTag.alloc();
    InitBufferTag(tag, (bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr).smgr_rlocator, fork, (first_block + i) >>> 0);
    hresult = hash_search(LocalBufHash, tag, HASH_ENTER, found);
    if (found[0]) {
      let existing_hdr: BufferDesc = null;
      let buf_state: bigint = 0n;
      UnpinLocalBuffer(BufferDescriptorGetBuffer(victim_buf_hdr));
      existing_hdr = GetLocalBufferDescriptor(hresult.id >>> 0);
      PinLocalBuffer(existing_hdr, false);
      buffers[i] = BufferDescriptorGetBuffer(existing_hdr);
      // Clear the BM_VALID bit, do StartLocalBufferIO() and proceed.
      buf_state = pg_atomic_read_u64(existing_hdr.state);
      buf_state = buf_state & 18446744073692774399n;
      pg_atomic_unlocked_write_u64(existing_hdr.state, buf_state);
      // no need to loop for local buffers
      StartLocalBufferIO(existing_hdr, true, true, null);
    } else {
      let buf_state: bigint = pg_atomic_read_u64(victim_buf_hdr.state);
      setPlain(victim_buf_hdr, tag, 20);
      buf_state = buf_state | 33816576n;
      pg_atomic_unlocked_write_u64(victim_buf_hdr.state, buf_state);
      hresult.id = victim_buf_id;
      StartLocalBufferIO(victim_buf_hdr, true, true, null);
    }
  }
  let io_start = new instr_time();
  io_start.$set(pgstat_prepare_io_time(track_io_timing));
  // actually extend relation
  smgrzeroextend(bmr.rel !== null ? RelationGetSmgr(bmr.rel) : bmr.smgr, fork, first_block, extend_by[0] | 0, false);
  pgstat_count_io_op_time(IOOBJECT_TEMP_RELATION, IOCONTEXT_NORMAL, IOOP_EXTEND, io_start.$clone(), 1, Math.imul(extend_by[0], BLCKSZ) >>> 0);
  for (let i: number = 0; i < extend_by[0]; i++) {
    const buf: Buffer = buffers[i];
    let buf_hdr: BufferDesc = null;
    let buf_state: bigint = 0n;
    buf_hdr = GetLocalBufferDescriptor(-buf - 1 >>> 0);
    buf_state = pg_atomic_read_u64(buf_hdr.state);
    buf_state = buf_state | 16777216n;
    pg_atomic_unlocked_write_u64(buf_hdr.state, buf_state);
  }
  extended_by[0] = extend_by[0];
  pgBufferUsage.local_blks_written += extend_by[0];
  return first_block;
}

/**
 * MarkLocalBufferDirty -
 *   mark a local buffer dirty
 */
export function MarkLocalBufferDirty(buffer: Buffer): void {
  let bufid: number = 0;
  let bufHdr: BufferDesc = null;
  let buf_state: bigint = 0n;
  bufid = -buffer - 1;
  bufHdr = GetLocalBufferDescriptor(bufid >>> 0);
  buf_state = pg_atomic_read_u64(bufHdr.state);
  if (!(buf_state & 8388608n)) {
    pgBufferUsage.local_blks_dirtied++;
  }
  buf_state = buf_state | 8388608n;
  pg_atomic_unlocked_write_u64(bufHdr.state, buf_state);
}

/** Like StartSharedBufferIO, but for local buffers */
export function StartLocalBufferIO(bufHdr: BufferDesc, forInput: boolean, wait: boolean, io_wref: PgAioWaitRef): StartBufferIOResult {
  let buf_state: bigint = 0n;
  // With AIO the buffer could have IO in progress, e.g. when there are two
  // scans of the same relation.  Either wait for the other IO (if wait =
  // true and io_wref == NULL) or return BUFFER_IO_IN_PROGRESS;
  if (pgaio_wref_valid(bufHdr.io_wref)) {
    const buf_wref = setPlain(PgAioWaitRef.alloc(), bufHdr.io_wref, 12);
    if (io_wref !== null) {
      // We've already asynchronously started this IO, so join it
      setPlain(io_wref, buf_wref, 12);
      return BUFFER_IO_IN_PROGRESS;
    }
    // For temp buffers we should never need to wait in
    // StartLocalBufferIO() when called with io_wref == NULL while there
    // are staged IOs, as it's not allowed to call code that is not aware
    // of AIO while in batch mode.
    if (!wait) {
      return BUFFER_IO_IN_PROGRESS;
    }
    pgaio_wref_wait(buf_wref);
  }
  // Once we get here, there is definitely no I/O active on this buffer
  // Check if someone else already did the I/O
  buf_state = pg_atomic_read_u64(bufHdr.state);
  if (forInput ? buf_state & 16777216n : BigInt(!(buf_state & 8388608n))) {
    return BUFFER_IO_ALREADY_DONE;
  }
  // BM_IO_IN_PROGRESS isn't currently used for local buffers
  // local buffers don't track IO using resowners
  return BUFFER_IO_READY_FOR_IO;
}

/** Like TerminateBufferIO, but for local buffers */
export function TerminateLocalBufferIO(bufHdr: BufferDesc, clear_dirty: boolean, set_flag_bits: bigint, release_aio: boolean): void {
  // Only need to adjust flags
  let buf_state: bigint = pg_atomic_read_u64(bufHdr.state);
  // BM_IO_IN_PROGRESS isn't currently used for local buffers
  // Clear earlier errors, if this IO failed, it'll be marked again
  buf_state = buf_state & 18446744073575333887n;
  if (clear_dirty) {
    buf_state = buf_state & 18446744073701163007n;
  }
  if (release_aio) {
    // release pin held by IO subsystem, see also buffer_stage_common()
    buf_state = BigInt.asUintN(64, buf_state - 1n);
    pgaio_wref_clear(bufHdr.io_wref);
  }
  buf_state = buf_state | set_flag_bits;
  pg_atomic_unlocked_write_u64(bufHdr.state, buf_state);
  // local buffers don't track IO using resowners
  // local buffers don't use the IO CV, as no other process can see buffer
  // local buffers don't use BM_PIN_COUNT_WAITER, so no need to wake
}

/**
 * InvalidateLocalBuffer -- mark a local buffer invalid.
 *
 * If check_unreferenced is true, error out if the buffer is still
 * pinned. Passing false is appropriate when calling InvalidateLocalBuffer()
 * as part of changing the identity of a buffer, instead of just dropping the
 * buffer.
 *
 * See also InvalidateBuffer().
 */
export function InvalidateLocalBuffer(bufHdr: BufferDesc, check_unreferenced: boolean): void {
  const buffer: Buffer = BufferDescriptorGetBuffer(bufHdr);
  const bufid: number = -buffer - 1;
  let buf_state: bigint = 0n;
  let hresult: LocalBufferLookupEnt = null;
  // It's possible that we started IO on this buffer before e.g. aborting
  // the transaction that created a table. We need to wait for that IO to
  // complete before removing / reusing the buffer.
  if (pgaio_wref_valid(bufHdr.io_wref)) {
    const iow = setPlain(PgAioWaitRef.alloc(), bufHdr.io_wref, 12);
    pgaio_wref_wait(iow);
  }
  buf_state = pg_atomic_read_u64(bufHdr.state);
  // We need to test not just LocalRefCount[bufid] but also the BufferDesc
  // itself, as the latter is used to represent a pin by the AIO subsystem.
  // This can happen if AIO is initiated and then the query errors out.
  if (check_unreferenced && (LocalRefCount[bufid] !== 0 || Number(BigInt.asUintN(32, buf_state & 262143n)) !== 0)) {
    throw elog(21, $c, 658, 'InvalidateLocalBuffer')("block %u of %s is still referenced (local %d)", bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */), GetRelationPath(BufTagGetRelFileLocator(bufHdr).dbOid, BufTagGetRelFileLocator(bufHdr).spcOid, BufTagGetRelFileLocator(bufHdr).relNumber, MyProcNumber, BufTagGetForkNum(bufHdr)).str, LocalRefCount[bufid]);
  }
  // Remove entry from hashtable
  hresult = hash_search(LocalBufHash, bufHdr, HASH_REMOVE, null);
  if (hresult === null) { // shouldn't happen
    throw elog(21, $c, 669, 'InvalidateLocalBuffer')("local buffer hash table corrupted");
  }
  // Mark buffer invalid
  ClearBufferTag(bufHdr);
  buf_state = buf_state & 18446744056533876735n;
  buf_state = buf_state & 18446744073705619455n;
  pg_atomic_unlocked_write_u64(bufHdr.state, buf_state);
}

/**
 * DropRelationLocalBuffers
 *   This function removes from the buffer pool all the pages of the
 *   specified relation that have block numbers >= firstDelBlock.
 *   (In particular, with firstDelBlock = 0, all pages are removed.)
 *   Dirty pages are simply dropped, without bothering to write them
 *   out first.  Therefore, this is NOT rollback-able, and so should be
 *   used only with extreme caution!
 *
 *   See DropRelationBuffers in bufmgr.c for more notes.
 */
export function DropRelationLocalBuffers(rlocator: RelFileLocator, forkNum: Arr<ForkNumber>, nforks: number, firstDelBlock: Arr<BlockNumber>): void {
  let i: number = 0;
  let j: number = 0;
  for (i = 0; i < NLocBuffer; i++) {
    const bufHdr: BufferDesc = GetLocalBufferDescriptor(i >>> 0);
    let buf_state: bigint = 0n;
    buf_state = pg_atomic_read_u64(bufHdr.state);
    if (!(buf_state & 33554432n) || !BufTagMatchesRelFileLocator(bufHdr, rlocator)) {
      continue;
    }
    for (j = 0; j < nforks; j++) {
      if ((BufTagGetForkNum(bufHdr) | 0) === (forkNum[j] | 0) && bufHdr.$m.getU32(bufHdr.$o + 16 /* tag.blockNum */) >= firstDelBlock[j]) {
        InvalidateLocalBuffer(bufHdr, true);
        break;
      }
    }
  }
}

/**
 * DropRelationAllLocalBuffers
 *   This function removes from the buffer pool all pages of all forks
 *   of the specified relation.
 *
 *   See DropRelationsAllBuffers in bufmgr.c for more notes.
 */
export function DropRelationAllLocalBuffers(rlocator: RelFileLocator): void {
  let i: number = 0;
  for (i = 0; i < NLocBuffer; i++) {
    const bufHdr: BufferDesc = GetLocalBufferDescriptor(i >>> 0);
    let buf_state: bigint = 0n;
    buf_state = pg_atomic_read_u64(bufHdr.state);
    if ((buf_state & 33554432n) !== 0n && BufTagMatchesRelFileLocator(bufHdr, rlocator)) {
      InvalidateLocalBuffer(bufHdr, true);
    }
  }
}

/**
 * InitLocalBuffers -
 *   init the local buffer cache. Since most queries (esp. multi-user ones)
 *   don't involve local buffers, we delay allocating actual memory for the
 *   buffers until we need them; just make the buffer headers here.
 */
export function InitLocalBuffers(): void {
  const nbufs: number = num_temp_buffers;
  let i: number = 0;
  // Parallel workers can't access data in temporary tables, because they
  // have no visibility into the local buffers of their leader.  This is a
  // convenient, low-cost place to provide a backstop check for that.  Note
  // that we don't wish to prevent a parallel worker from accessing catalog
  // metadata about a temp table, so checks at higher levels would be
  // inappropriate.
  if (ParallelWorkerNumber >= 0) {
    throw ereport(21, $c, 767, 'InitLocalBuffers')(errcode(322), errmsg("cannot access temporary tables during a parallel operation"));
  }
  // Allocate and zero buffer headers and auxiliary arrays
  LocalBufferDescriptors = BufferDesc.alloc(nbufs * sizeof(BufferDesc));
  LocalBufferBlockPointers = newArray(nbufs, null);
  LocalRefCount = numbers(Int32Array, nbufs);
  if (LocalBufferDescriptors === null || LocalBufferBlockPointers === null || LocalRefCount === null) {
    throw ereport(22, $c, 776, 'InitLocalBuffers')(errcode(8389), errmsg("out of memory"));
  }
  nextFreeLocalBufId = 0;
  // initialize fields that need to start off nonzero
  for (i = 0; i < nbufs; i++) {
    const buf: BufferDesc = GetLocalBufferDescriptor(i >>> 0);
    // negative to indicate local buffer. This is tricky: shared buffers
    // start with 0. We have to start with -2. (Note that the routine
    // BufferDescriptorGetBuffer adds 1 to buf_id so our first buffer id
    // is -1.)
    buf.buf_id = -i - 2;
    pgaio_wref_clear(buf.io_wref);
    // Intentionally do not initialize the buffer's atomic variable
    // (besides zeroing the underlying memory above). That way we get
    // errors on platforms without atomics, if somebody (re-)introduces
    // atomic operations for local buffers.
  }
  const info = new HASHCTL();
  // Create the lookup hash table
  info.keysize = BufferTag.$size;
  info.entrysize = LocalBufferLookupEnt.$size, info.$entry = LocalBufferLookupEnt;
  LocalBufHash = hash_create($("Local Buffer Lookup Table"), BigInt(nbufs), info, HASH_ELEM | HASH_BLOBS);
  if (LocalBufHash === null) {
    throw elog(21, $c, 815, 'InitLocalBuffers')("could not initialize local buffer hash table");
  }
  // Initialization done, mark buffers allocated
  NLocBuffer = nbufs;
}

/**
 * XXX: We could have a slightly more efficient version of PinLocalBuffer()
 * that does not support adjusting the usagecount - but so far it does not
 * seem worth the trouble.
 *
 * Note that ResourceOwnerEnlarge() must have been done already.
 */
export function PinLocalBuffer(buf_hdr: BufferDesc, adjust_usagecount: boolean): boolean {
  let buf_state: bigint = 0n;
  const buffer: Buffer = BufferDescriptorGetBuffer(buf_hdr);
  const bufid: number = -buffer - 1;
  buf_state = pg_atomic_read_u64(buf_hdr.state);
  if (LocalRefCount[bufid] === 0) {
    NLocalPinnedBuffers++;
    buf_state = BigInt.asUintN(64, buf_state + 1n);
    if (adjust_usagecount && Number(BigInt.asUintN(32, (buf_state & 3932160n) >> 18n)) < BM_MAX_USAGE_COUNT) {
      buf_state = BigInt.asUintN(64, buf_state + 262144n);
    }
    pg_atomic_unlocked_write_u64(buf_hdr.state, buf_state);
    // See comment in PinBuffer().
    //
    // If the buffer isn't allocated yet, it'll be marked as defined in
    // GetLocalBufferStorage().
    if (LocalBufferBlockPointers[-(buf_hdr.buf_id + 2)] !== null) {
    }
  }
  LocalRefCount[bufid]++;
  ResourceOwnerRememberBuffer(CurrentResourceOwner, BufferDescriptorGetBuffer(buf_hdr));
  return (buf_state & 16777216n) !== 0n;
}

export function UnpinLocalBuffer(buffer: Buffer): void {
  UnpinLocalBufferNoOwner(buffer);
  ResourceOwnerForgetBuffer(CurrentResourceOwner, buffer);
}

export function UnpinLocalBufferNoOwner(buffer: Buffer): void {
  const buffid: number = -buffer - 1;
  if (--LocalRefCount[buffid] === 0) {
    const buf_hdr: BufferDesc = GetLocalBufferDescriptor(buffid >>> 0);
    let buf_state: bigint = 0n;
    NLocalPinnedBuffers--;
    buf_state = pg_atomic_read_u64(buf_hdr.state);
    buf_state = BigInt.asUintN(64, buf_state - 1n);
    pg_atomic_unlocked_write_u64(buf_hdr.state, buf_state);
    // see comment in UnpinBufferNoOwner
  }
}

/** GUC check_hook for temp_buffers */
export function check_temp_buffers(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  // Once local buffers have been initialized, it's too late to change this.
  // However, if this is only a test call, allow it.
  if (source !== PGC_S_TEST && NLocBuffer !== 0 && NLocBuffer !== newval[0]) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"temp_buffers\" cannot be changed after any temporary tables have been accessed in the session."));
    return false;
  }
  return true;
}

/**
 * GetLocalBufferStorage - allocate memory for a local buffer
 *
 * The idea of this function is to aggregate our requests for storage
 * so that the memory manager doesn't see a whole lot of relatively small
 * requests.  Since we'll never give back a local buffer once it's created
 * within a particular process, no point in burdening memmgr with separately
 * managed chunks.
 */
let GetLocalBufferStorage$cur_block: Ptr = null;
let GetLocalBufferStorage$next_buf_in_block: number = 0;
let GetLocalBufferStorage$num_bufs_in_block: number = 0;
let GetLocalBufferStorage$total_bufs_allocated: number = 0;
let GetLocalBufferStorage$LocalBufferContext: MemoryContextData = null;

export function GetLocalBufferStorage(): any {
  let this_buf: Ptr = null;
  if (GetLocalBufferStorage$next_buf_in_block >= GetLocalBufferStorage$num_bufs_in_block) {
    // Need to make a new request to memmgr
    let num_bufs: number = 0;
    // We allocate local buffers in a context of their own, so that the
    // space eaten for them is easily recognizable in MemoryContextStats
    // output.  Create the context on first use.
    if (GetLocalBufferStorage$LocalBufferContext === null) {
      GetLocalBufferStorage$LocalBufferContext = AllocSetContextCreateInternal(TopMemoryContext, $("LocalBufferContext"), 0, 8192, 8388608);
    }
    // Start with a 16-buffer request; subsequent ones double each time
    num_bufs = GetLocalBufferStorage$num_bufs_in_block * 2 > 16 ? GetLocalBufferStorage$num_bufs_in_block * 2 : 16;
    // But not more than what we need for all remaining local bufs
    num_bufs = num_bufs < NLocBuffer - GetLocalBufferStorage$total_bufs_allocated ? num_bufs : NLocBuffer - GetLocalBufferStorage$total_bufs_allocated;
    // And don't overflow MaxAllocSize, either
    num_bufs = (num_bufs < 131071 ? num_bufs : 131071) | 0;
    // Buffers should be I/O aligned.
    GetLocalBufferStorage$cur_block = MemoryContextAllocAligned(GetLocalBufferStorage$LocalBufferContext, num_bufs * BLCKSZ, PG_IO_ALIGN_SIZE, 0);
    GetLocalBufferStorage$next_buf_in_block = 0;
    GetLocalBufferStorage$num_bufs_in_block = num_bufs;
  }
  // Allocate next buffer in current memory block
  this_buf = GetLocalBufferStorage$cur_block.$add(GetLocalBufferStorage$next_buf_in_block * BLCKSZ);
  GetLocalBufferStorage$next_buf_in_block++;
  GetLocalBufferStorage$total_bufs_allocated++;
  // Caller's PinLocalBuffer() was too early for Valgrind updates, so do it
  // here.  The block is actually undefined, but we want consistency with
  // the regular case of not needing to allocate memory.  This is
  // specifically needed when method_io_uring.c fills the block, because
  // Valgrind doesn't recognize io_uring reads causing undefined memory to
  // become defined.
  return this_buf;
}

/**
 * CheckForLocalBufferLeaks - ensure this backend holds no local buffer pins
 *
 * This is just like CheckForBufferLeaks(), but for local buffers.
 */
export function CheckForLocalBufferLeaks(): void {

}

/**
 * AtEOXact_LocalBuffers - clean up at end of transaction.
 *
 * This is just like AtEOXact_Buffers, but for local buffers.
 */
export function AtEOXact_LocalBuffers(isCommit: boolean): void {
  CheckForLocalBufferLeaks();
}

/**
 * AtProcExit_LocalBuffers - ensure we have dropped pins during backend exit.
 *
 * This is just like AtProcExit_Buffers, but for local buffers.
 */
export function AtProcExit_LocalBuffers(): void {
  // We shouldn't be holding any remaining pins; if we are, and assertions
  // aren't enabled, we'll fail later in DropRelationBuffers while trying to
  // drop the temp rels.
  CheckForLocalBufferLeaks();
}
