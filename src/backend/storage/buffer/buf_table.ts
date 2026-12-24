// buf_table.c
//   routines for mapping BufferTags to buffer indexes.
//
// Note: the routines in this file do no locking of their own.  The caller
// must hold a suitable lock on the appropriate BufMappingLock, as specified
// in the comments.  We can't do the locking inside these functions because
// in most cases the caller needs to adjust the buffer header contents
// before the lock is released (see notes in README).
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/buffer/buf_table.c
import { ShmemRequestHashWithOpts } from '../ipc/shmem_hash.ts';
import { NBuffers } from '../../utils/init/globals.ts';
import { BufferTag } from '../../../include/storage/buf_internals.ts';
import { NUM_BUFFER_PARTITIONS } from '../../../include/storage/lwlock.ts';
import { ShmemCallbacks, ShmemHashOpts } from '../../../include/storage/shmem.ts';
import { HASH_ENTER, HASH_FIND, HASH_REMOVE } from '../../../include/utils/hsearch.ts';
import { $, Mem, Ptr, allocator, asView, bare, globalRef, reserve, reserved, sizeof, struct } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { get_hash_value, hash_search_with_hash_value } from '../../../runtime/hash.ts';
import type { HTAB } from '../../../runtime/hash.ts';

/** entry for buffer lookup hashtable */
export class BufferLookupEnt extends bare(BufferTag) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Associated buffer ID */
  get id(): number { return this.$m.getI32(this.$o + 20); }
  set id(v: number) { this.$m.setI32(this.$o + 20, v); }
  static of(p: any): BufferLookupEnt { return p === null || p.constructor === BufferLookupEnt ? p : p.$m !== undefined ? new BufferLookupEnt(p.$m, p.$o) : asView(BufferLookupEnt, p); }
  static at(p: Ptr, i: number): BufferLookupEnt { return new BufferLookupEnt(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): BufferLookupEnt { return new BufferLookupEnt(p.$m, p.$o + n); }
  static alloc(n: number = 24): BufferLookupEnt { const o = reserve(n); return new BufferLookupEnt(reserved, o); }
  static palloc(n: number = 24): BufferLookupEnt { const o = allocator.take(allocator.current(), n); return new BufferLookupEnt(reserved, o); }
  static $size = 24;
}

/** For error reports. */
const $c = 'buf_table.c';

// entry for buffer lookup hashtable
// Tag of a disk page
// Associated buffer ID
export let SharedBufHash: HTAB = null;
export function set_SharedBufHash(v: HTAB): HTAB { return (SharedBufHash = v); }

export const BufTableShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: BufTableShmemRequest });

// no special initialization needed, the hash table will start empty

/**
 * Register shmem hash table for mapping buffers.
 *   size is the desired hash table size (possibly more than NBuffers)
 */
export function BufTableShmemRequest(arg: any): void {
  let size: number = 0;
  // Request the shared buffer lookup hashtable.
  //
  // Since we can't tolerate running out of lookup table entries, we must be
  // sure to specify an adequate table size here.  The maximum steady-state
  // usage is of course NBuffers entries, but BufferAlloc() tries to insert
  // a new entry before deleting the old.  In principle this could be
  // happening in each partition concurrently, so we could need as many as
  // NBuffers + NUM_BUFFER_PARTITIONS entries.
  size = NBuffers + NUM_BUFFER_PARTITIONS;
  ShmemRequestHashWithOpts(struct(ShmemHashOpts, { name_: $("Shared Buffer Lookup Table"), nelems: BigInt(size), hash_info: { num_partitions: 128n, keysize: BufferTag.$size, entrysize: sizeof(BufferLookupEnt) }, hash_flags: 8233, ptr_: globalRef(() => SharedBufHash, (v) => { SharedBufHash = v; }, "ptr") }));
}

/**
 * BufTableHashCode
 *   Compute the hash code associated with a BufferTag
 *
 * This must be passed to the lookup/insert/delete routines along with the
 * tag.  We do it like this because the callers need to know the hash code
 * in order to determine which buffer partition to lock, and we don't want
 * to do the hash computation twice (hash_any is a bit slow).
 */
export function BufTableHashCode(tagPtr: BufferTag): number {
  return get_hash_value(SharedBufHash, tagPtr);
}

/**
 * BufTableLookup
 *   Lookup the given BufferTag; return buffer ID, or -1 if not found
 *
 * Caller must hold at least share lock on BufMappingLock for tag's partition
 */
export function BufTableLookup(tagPtr: BufferTag, hashcode: number): number {
  let result: BufferLookupEnt = null;
  result = BufferLookupEnt.of(hash_search_with_hash_value(SharedBufHash, tagPtr, hashcode, HASH_FIND, null));
  if (result === null) {
    return -1;
  }
  return result.id;
}

/**
 * BufTableInsert
 *   Insert a hashtable entry for given tag and buffer ID,
 *   unless an entry already exists for that tag
 *
 * Returns -1 on successful insertion.  If a conflicting entry exists
 * already, returns the buffer ID in that entry.
 *
 * Caller must hold exclusive lock on BufMappingLock for tag's partition
 */
export function BufTableInsert(tagPtr: BufferTag, hashcode: number, buf_id: number): number {
  let result: BufferLookupEnt = null;
  const found = [false]; // -1 is reserved for not-in-table // invalid tag
  result = BufferLookupEnt.of(hash_search_with_hash_value(SharedBufHash, tagPtr, hashcode, HASH_ENTER, found));
  if (found[0]) { // found something already in the table
    return result.id;
  }
  result.id = buf_id;
  return -1;
}

/**
 * BufTableDelete
 *   Delete the hashtable entry for given tag (which must exist)
 *
 * Caller must hold exclusive lock on BufMappingLock for tag's partition
 */
export function BufTableDelete(tagPtr: BufferTag, hashcode: number): void {
  let result: BufferLookupEnt = null;
  result = BufferLookupEnt.of(hash_search_with_hash_value(SharedBufHash, tagPtr, hashcode, HASH_REMOVE, null));
  if (result === null) { // shouldn't happen
    throw elog(21, $c, 166, 'BufTableDelete')("shared buffer hash table corrupted");
  }
}
