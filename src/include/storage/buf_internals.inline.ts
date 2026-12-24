import { BufferDescriptors, BufferIOCVArray } from '../../backend/storage/buffer/buf_init.ts';
import { buffer_io_resowner_desc, buffer_resowner_desc } from '../../backend/storage/buffer/bufmgr.ts';
import { LocalBufferDescriptors } from '../../backend/storage/buffer/localbuf.ts';
import { MainLWLockArray } from '../../backend/storage/lmgr/lwlock.ts';
import { ResourceOwnerForget, ResourceOwnerRemember } from '../../backend/utils/resowner/resowner.ts';
import { InvalidForkNumber, InvalidRelFileNumber } from '../common/relpath.ts';
import { InvalidOid } from '../postgres_ext.ts';
import { InvalidBlockNumber } from './block.ts';
import { BM_LOCKED, BUF_REFCOUNT_ONE, BufferDesc, BufferDescPadded } from './buf_internals.ts';
import { ConditionVariableMinimallyPadded } from './condition_variable.ts';
import { BUFFER_MAPPING_LWLOCK_OFFSET, LWLockPadded, NUM_BUFFER_PARTITIONS } from './lwlock.ts';
import { RelFileLocator } from './relfilelocator.ts';
import { pg_atomic_compare_exchange_u64, pg_atomic_fetch_sub_u64 } from '../../runtime/atomics.ts';
import { Int32GetDatum } from '../../runtime/datum.ts';
import type { ForkNumber, RelFileNumber } from '../common/relpath.ts';
import type { BlockNumber } from './block.ts';
import type { Buffer } from './buf.ts';
import type { BufferTag } from './buf_internals.ts';
import type { ConditionVariable } from './condition_variable.ts';
import type { LWLock } from './lwlock.ts';
import type { ResourceOwnerData } from '../utils/resowner.ts';

export function BufTagGetRelNumber(tag: BufferTag): RelFileNumber {
  return tag.relNumber;
}

export function BufTagGetForkNum(tag: BufferTag): ForkNumber {
  return tag.forkNum;
}

export function BufTagSetRelForkDetails(tag: BufferTag, relnumber: RelFileNumber, forknum: ForkNumber): void {
  tag.relNumber = relnumber;
  tag.forkNum = forknum;
}

export function BufTagGetRelFileLocator(tag: BufferTag): RelFileLocator {
  const rlocator = RelFileLocator.alloc();
  rlocator.spcOid = tag.spcOid;
  rlocator.dbOid = tag.dbOid;
  rlocator.relNumber = BufTagGetRelNumber(tag);
  return rlocator;
}

export function ClearBufferTag(tag: BufferTag): void {
  tag.spcOid = InvalidOid;
  tag.dbOid = InvalidOid;
  BufTagSetRelForkDetails(tag, InvalidRelFileNumber, 4294967295);
  tag.blockNum = InvalidBlockNumber;
}

export function InitBufferTag(tag: BufferTag, rlocator: RelFileLocator, forkNum: ForkNumber, blockNum: BlockNumber): void {
  tag.spcOid = rlocator.spcOid;
  tag.dbOid = rlocator.dbOid;
  BufTagSetRelForkDetails(tag, rlocator.relNumber, forkNum);
  tag.blockNum = blockNum;
}

export function BufferTagsEqual(tag1: BufferTag, tag2: BufferTag): boolean {
  return tag1.spcOid === tag2.spcOid && tag1.dbOid === tag2.dbOid && tag1.relNumber === tag2.relNumber && tag1.blockNum === tag2.blockNum && (tag1.forkNum | 0) === (tag2.forkNum | 0);
}

export function BufTagMatchesRelFileLocator(tag: BufferTag, rlocator: RelFileLocator): boolean {
  return tag.spcOid === rlocator.spcOid && tag.dbOid === rlocator.dbOid && BufTagGetRelNumber(tag) === rlocator.relNumber;
}

/**
 * The shared buffer mapping table is partitioned to reduce contention.
 * To determine which partition lock a given tag requires, compute the tag's
 * hash code with BufTableHashCode(), then apply BufMappingPartitionLock().
 * NB: NUM_BUFFER_PARTITIONS must be a power of 2!
 */
export function BufTableHashPartition(hashcode: number): number {
  return hashcode % NUM_BUFFER_PARTITIONS;
}

export function BufMappingPartitionLock(hashcode: number): LWLock {
  return LWLockPadded.at(MainLWLockArray, (BUFFER_MAPPING_LWLOCK_OFFSET + BufTableHashPartition(hashcode)) >>> 0).lock;
}

export function GetBufferDescriptor(id: number): BufferDesc {
  return new BufferDesc(BufferDescriptors.$m, BufferDescriptors.$o + id * 64);
}

export function GetLocalBufferDescriptor(id: number): BufferDesc {
  return BufferDesc.at(LocalBufferDescriptors, id);
}

export function BufferDescriptorGetBuffer(bdesc: BufferDesc): Buffer {
  return bdesc.buf_id + 1;
}

export function BufferDescriptorGetIOCV(bdesc: BufferDesc): ConditionVariable {
  return ConditionVariableMinimallyPadded.at(BufferIOCVArray, bdesc.buf_id).cv;
}

/**
 * Unlock the buffer header.
 *
 * This can only be used if the caller did not modify BufferDesc.state. To
 * set/unset flag bits or change the refcount use UnlockBufHdrExt().
 */
export function UnlockBufHdr(desc: BufferDesc): void {
  pg_atomic_fetch_sub_u64(desc.state, 4194304n);
}

/**
 * Unlock the buffer header, while atomically unsetting the ones in
 * unset_bits, adding the flags in set_bits, and changing the refcount by
 * refcount_change. If a flag is both cleared and added, it will end up being
 * set.
 *
 * Note that this approach would not trivially work for usagecount, since we
 * need to cap the usagecount at BM_MAX_USAGE_COUNT.
 */
export function UnlockBufHdrExt(desc: BufferDesc, old_buf_state_in: bigint, set_bits: bigint, unset_bits: bigint, refcount_change: number): bigint {
  const old_buf_state = [old_buf_state_in];
  for (;;) {
    let buf_state: bigint = old_buf_state[0];
    buf_state = buf_state & BigInt.asUintN(64, ~unset_bits);
    buf_state = buf_state | set_bits;
    buf_state = buf_state & 18446744073705357311n;
    if (refcount_change !== 0) {
      buf_state = BigInt.asUintN(64, buf_state + BigInt.asUintN(64, BigInt(BUF_REFCOUNT_ONE * refcount_change)));
    }
    if (pg_atomic_compare_exchange_u64(desc.state, old_buf_state, buf_state)) {
      return old_buf_state[0];
    }
  }
}

/** Convenience wrappers over ResourceOwnerRemember/Forget */
export function ResourceOwnerRememberBuffer(owner: ResourceOwnerData, buffer: Buffer): void {
  ResourceOwnerRemember(owner, Int32GetDatum(buffer), buffer_resowner_desc);
}

export function ResourceOwnerForgetBuffer(owner: ResourceOwnerData, buffer: Buffer): void {
  ResourceOwnerForget(owner, Int32GetDatum(buffer), buffer_resowner_desc);
}

export function ResourceOwnerRememberBufferIO(owner: ResourceOwnerData, buffer: Buffer): void {
  ResourceOwnerRemember(owner, Int32GetDatum(buffer), buffer_io_resowner_desc);
}

export function ResourceOwnerForgetBufferIO(owner: ResourceOwnerData, buffer: Buffer): void {
  ResourceOwnerForget(owner, Int32GetDatum(buffer), buffer_io_resowner_desc);
}
