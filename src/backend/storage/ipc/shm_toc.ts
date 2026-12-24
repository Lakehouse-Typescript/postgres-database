// shm_toc.c
//   shared memory segment table of contents
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/storage/ipc/shm_toc.c
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { PG_UINT32_MAX } from '../../../include/c.ts';
import { Mem, Ptr, View, alignDown, allocator, asView, refAt, reserve, reserved, setArr, toBytes } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { SpinLockInit, pg_read_barrier, pg_write_barrier, spinOff, spinOn } from '../../../runtime/process.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';
import type { shm_toc_estimator } from '../../../include/storage/shm_toc.ts';

export class shm_toc_entry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Arbitrary identifier */
  get key(): bigint { return this.$m.getU64(this.$o); }
  set key(v: bigint) { this.$m.setU64(this.$o, v); }
  /** Offset, in bytes, from TOC start */
  get offset(): number { return this.$m.getUn64(this.$o + 8); }
  set offset(v: number) { this.$m.setUn64(this.$o + 8, v); }
  static of(p: any): shm_toc_entry { return p === null || p.constructor === shm_toc_entry ? p : p.$m !== undefined ? new shm_toc_entry(p.$m, p.$o) : asView(shm_toc_entry, p); }
  static at(p: Ptr, i: number): shm_toc_entry { return new shm_toc_entry(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): shm_toc_entry { return new shm_toc_entry(p.$m, p.$o + n); }
  static alloc(n: number = 16): shm_toc_entry { const o = reserve(n); return new shm_toc_entry(reserved, o); }
  static palloc(n: number = 16): shm_toc_entry { const o = allocator.take(allocator.current(), n); return new shm_toc_entry(reserved, o); }
  static $size = 16;
}

export class shm_toc extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Magic number identifying this TOC */
  get toc_magic(): bigint { return this.$m.getU64(this.$o); }
  set toc_magic(v: bigint) { this.$m.setU64(this.$o, v); }
  /** Spinlock for mutual exclusion */
  get toc_mutex(): slock_t { return this.$m.getI32(this.$o + 8); }
  set toc_mutex(v: slock_t) { this.$m.setI32(this.$o + 8, v); }
  /** Bytes managed by this TOC */
  get toc_total_bytes(): number { return this.$m.getUn64(this.$o + 16); }
  set toc_total_bytes(v: number) { this.$m.setUn64(this.$o + 16, v); }
  /** Bytes allocated of those managed */
  get toc_allocated_bytes(): number { return this.$m.getUn64(this.$o + 24); }
  set toc_allocated_bytes(v: number) { this.$m.setUn64(this.$o + 24, v); }
  /** Number of entries in TOC */
  get toc_nentry(): number { return this.$m.getU32(this.$o + 32); }
  set toc_nentry(v: number) { this.$m.setU32(this.$o + 32, v); }
  get toc_entry(): shm_toc_entry { return new shm_toc_entry(this.$m, this.$o + 40); }
  set toc_entry(v: shm_toc_entry) { setArr(this.toc_entry, v, -1); }
  static of(p: any): shm_toc { return p === null || p.constructor === shm_toc ? p : p.$m !== undefined ? new shm_toc(p.$m, p.$o) : asView(shm_toc, p); }
  static at(p: Ptr, i: number): shm_toc { return new shm_toc(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): shm_toc { return new shm_toc(p.$m, p.$o + n); }
  static alloc(n: number = 40): shm_toc { const o = reserve(n); return new shm_toc(reserved, o); }
  static palloc(n: number = 40): shm_toc { const o = allocator.take(allocator.current(), n); return new shm_toc(reserved, o); }
  static $size = 40;
}

/** For error reports. */
const $c = 'shm_toc.c';

// Arbitrary identifier

// Offset, in bytes, from TOC start

// Magic number identifying this TOC

// Spinlock for mutual exclusion

// Bytes managed by this TOC

// Bytes allocated of those managed

// Number of entries in TOC

/** Initialize a region of shared memory with a table of contents. */
export function shm_toc_create(magic: bigint, address: any, nbytes: number): shm_toc {
  const toc: shm_toc = shm_toc.of(address);
  toc.toc_magic = magic;
  SpinLockInit(refAt(toc, 8, "i32"));
  // The alignment code in shm_toc_allocate() assumes that the starting
  // value is buffer-aligned.
  toc.toc_total_bytes = alignDown(nbytes, 32);
  toc.toc_allocated_bytes = 0;
  toc.toc_nentry = 0;
  return toc;
}

/**
 * Attach to an existing table of contents.  If the magic number found at
 * the target address doesn't match our expectations, return NULL.
 */
export function shm_toc_attach(magic: bigint, address: any): shm_toc {
  const toc: shm_toc = shm_toc.of(address);
  if (toc.toc_magic !== magic) {
    return null;
  }
  return toc;
}

/**
 * Allocate shared memory from a segment managed by a table of contents.
 *
 * This is not a full-blown allocator; there's no way to free memory.  It's
 * just a way of dividing a single physical shared memory segment into logical
 * chunks that may be used for different purposes.
 *
 * We allocate backwards from the end of the segment, so that the TOC entries
 * can grow forward from the start of the segment.
 */
export function shm_toc_allocate(toc: shm_toc, nbytes: number): any {
  const vtoc: shm_toc = toc;
  let total_bytes: number = 0;
  let allocated_bytes: number = 0;
  let nentry: number = 0;
  let toc_bytes: number = 0;
  // Make sure request is well-aligned.  XXX: MAXALIGN is not enough,
  // because atomic ops might need a wider alignment.  We don't have a
  // proper definition for the minimum to make atomic ops safe, but
  // BUFFERALIGN ought to be enough.
  nbytes = alignDown(nbytes + 31, 32);
  spinOn(toc.$m, toc.$o + 8);
  total_bytes = vtoc.toc_total_bytes;
  allocated_bytes = vtoc.toc_allocated_bytes;
  nentry = vtoc.toc_nentry;
  toc_bytes = 40 /* toc_entry */ + nentry * shm_toc_entry.$size + allocated_bytes;
  // Check for memory exhaustion and overflow.
  if (toc_bytes + nbytes > total_bytes || toc_bytes + nbytes < toc_bytes) {
    spinOff(toc.$m, toc.$o + 8);
    throw ereport(21, $c, 116, 'shm_toc_allocate')(errcode(8389), errmsg("out of shared memory"));
  }
  vtoc.toc_allocated_bytes += nbytes;
  spinOff(toc.$m, toc.$o + 8);
  return toc.$add(total_bytes - allocated_bytes - nbytes);
}

/** Return the number of bytes that can still be allocated. */
export function shm_toc_freespace(toc: shm_toc): number {
  const vtoc: shm_toc = toc;
  let total_bytes: number = 0;
  let allocated_bytes: number = 0;
  let nentry: number = 0;
  let toc_bytes: number = 0;
  spinOn(toc.$m, toc.$o + 8);
  total_bytes = vtoc.toc_total_bytes;
  allocated_bytes = vtoc.toc_allocated_bytes;
  nentry = vtoc.toc_nentry;
  spinOff(toc.$m, toc.$o + 8);
  toc_bytes = 40 /* toc_entry */ + nentry * shm_toc_entry.$size;
  return total_bytes - (allocated_bytes + alignDown(toc_bytes + 31, 32));
}

/**
 * Insert a TOC entry.
 *
 * The idea here is that the process setting up the shared memory segment will
 * register the addresses of data structures within the segment using this
 * function.  Each data structure will be identified using a 64-bit key, which
 * is assumed to be a well-known or discoverable integer.  Other processes
 * accessing the shared memory segment can pass the same key to
 * shm_toc_lookup() to discover the addresses of those data structures.
 *
 * Since the shared memory segment may be mapped at different addresses within
 * different backends, we store relative rather than absolute pointers.
 *
 * This won't scale well to a large number of keys.  Hopefully, that isn't
 * necessary; if it proves to be, we might need to provide a more sophisticated
 * data structure here.  But the real idea here is just to give someone mapping
 * a dynamic shared memory the ability to find the bare minimum number of
 * pointers that they need to bootstrap.  If you're storing a lot of stuff in
 * the TOC, you're doing it wrong.
 */
export function shm_toc_insert(toc: shm_toc, key: bigint, address: any): void {
  const vtoc: shm_toc = toc;
  let total_bytes: number = 0;
  let allocated_bytes: number = 0;
  let nentry: number = 0;
  let toc_bytes: number = 0;
  let offset: number = 0;
  // Relativize pointer.
  offset = toBytes(address).$o - toc.$o;
  spinOn(toc.$m, toc.$o + 8);
  total_bytes = vtoc.toc_total_bytes;
  allocated_bytes = vtoc.toc_allocated_bytes;
  nentry = vtoc.toc_nentry;
  toc_bytes = 40 /* toc_entry */ + nentry * shm_toc_entry.$size + allocated_bytes;
  // Check for memory exhaustion and overflow.
  if (toc_bytes + shm_toc_entry.$size > total_bytes || toc_bytes + shm_toc_entry.$size < toc_bytes || nentry >= PG_UINT32_MAX) {
    spinOff(toc.$m, toc.$o + 8);
    throw ereport(21, $c, 205, 'shm_toc_insert')(errcode(8389), errmsg("out of shared memory"));
  }
  shm_toc_entry.at(vtoc.toc_entry, nentry).key = key;
  shm_toc_entry.at(vtoc.toc_entry, nentry).offset = offset;
  // By placing a write barrier after filling in the entry and before
  // updating the number of entries, we make it safe to read the TOC
  // unlocked.
  pg_write_barrier();
  vtoc.toc_nentry = (vtoc.toc_nentry + 1) >>> 0;
  spinOff(toc.$m, toc.$o + 8);
}

/**
 * Look up a TOC entry.
 *
 * If the key is not found, returns NULL if noError is true, otherwise
 * throws elog(ERROR).
 *
 * Unlike the other functions in this file, this operation acquires no lock;
 * it uses only barriers.  It probably wouldn't hurt concurrency very much even
 * if it did get a lock, but since it's reasonably likely that a group of
 * worker processes could each read a series of entries from the same TOC
 * right around the same time, there seems to be some value in avoiding it.
 */
export function shm_toc_lookup(toc: shm_toc, key: bigint, noError: boolean): any {
  let nentry: number = 0;
  let i: number = 0;
  // Read the number of entries before we examine any entry.  We assume that
  // reading a uint32 is atomic.
  nentry = toc.toc_nentry;
  pg_read_barrier();
  // Now search for a matching entry.
  for (i = 0; i < nentry; ++i) {
    if (shm_toc_entry.at(toc.toc_entry, i).key === key) {
      return toc.$add(shm_toc_entry.at(toc.toc_entry, i).offset);
    }
  }
  // No matching entry was found.
  if (!noError) {
    throw elog(21, $c, 260, 'shm_toc_lookup')("could not find key %lu in shm TOC at %p", key, toc);
  }
  return null;
}

/**
 * Estimate how much shared memory will be required to store a TOC and its
 * dependent data structures.
 */
export function shm_toc_estimate(e: shm_toc_estimator): number {
  let sz: number = 0;
  sz = 40 /* toc_entry */;
  sz = add_size(sz, mul_size(e.number_of_keys, shm_toc_entry.$size));
  sz = add_size(sz, e.space_for_chunks);
  return alignDown(sz + 31, 32);
}
