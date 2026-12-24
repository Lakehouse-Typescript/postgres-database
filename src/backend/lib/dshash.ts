// dshash.c
//   Concurrent hash tables backed by dynamic shared memory areas.
//
// This is an open hashing hash table, with a linked list at each table
// entry.  It supports dynamic resizing, as required to prevent the linked
// lists from growing too long on average.  Currently, only growing is
// supported: the hash table never becomes smaller.
//
// To deal with concurrency, it has a fixed size set of partitions, each of
// which is independently locked.  Each bucket maps to a partition; so insert,
// find and iterate operations normally only acquire one lock.  Therefore,
// good concurrency is achieved whenever such operations don't collide at the
// lock partition level.  However, when a resize operation begins, all
// partition locks must be acquired simultaneously for a brief period.  This
// is only expected to happen a small number of times until a stable size is
// found, since growth is geometric.
//
// Future versions may support iterators and incremental resizing; for now
// the implementation is minimalist.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/lib/dshash.c
import { LWLockAcquire, LWLockInitialize, LWLockRelease } from '../storage/lmgr/lwlock.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { dsa_allocate_extended, dsa_free, dsa_get_address } from '../utils/mmgr/dsa.ts';
import { string_hash, tag_hash } from '../../common/hashfn.ts';
import { DSHASH_INSERT_NO_OOM, dshash_parameters } from '../../include/lib/dshash.ts';
import { LWLock, LW_EXCLUSIVE, LW_SHARED } from '../../include/storage/lwlock.ts';
import { DSA_ALLOC_HUGE, DSA_ALLOC_NO_OOM, DSA_ALLOC_ZERO, InvalidDsaPointer } from '../../include/utils/dsa.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, asArr, asView, bare, compareAs, copyAs, elemAt, refAt, reserve, reserved, samePtr, setArr, shl64, shr64, subArr, toBytes } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp, strcpy } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_fprintf, stderr } from '../../runtime/stdio.ts';
import type { dsa_area } from '../utils/mmgr/dsa.ts';
import type { dshash_hash, dshash_seq_status, dshash_table_handle } from '../../include/lib/dshash.ts';
import type { dsa_pointer } from '../../include/utils/dsa.ts';

export const DSHASH_MAGIC = 1979673120;
export const DSHASH_NUM_PARTITIONS = 128;
export const DSHASH_NUM_PARTITIONS_LOG2 = 7;

/**
 * An item in the hash table.  This wraps the user's entry object in an
 * envelop that holds a pointer back to the bucket and a pointer to the next
 * item in the bucket.
 */
export class dshash_table_item extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get next(): dsa_pointer { return this.$m.getU32(this.$o); }
  set next(v: dsa_pointer) { this.$m.setU32(this.$o, v); }
  get hash(): dshash_hash { return this.$m.getU32(this.$o + 4); }
  set hash(v: dshash_hash) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): dshash_table_item { return p === null || p.constructor === dshash_table_item ? p : p.$m !== undefined ? new dshash_table_item(p.$m, p.$o) : asView(dshash_table_item, p); }
  static at(p: Ptr, i: number): dshash_table_item { return new dshash_table_item(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): dshash_table_item { return new dshash_table_item(p.$m, p.$o + n); }
  static alloc(n: number = 8): dshash_table_item { const o = reserve(n); return new dshash_table_item(reserved, o); }
  static palloc(n: number = 8): dshash_table_item { const o = allocator.take(allocator.current(), n); return new dshash_table_item(reserved, o); }
  static $size = 8;
}

/**
 * Tracking information for each lock partition.  Initially, each partition
 * corresponds to one bucket, but each time the hash table grows, the buckets
 * covered by each partition split so the number of buckets covered doubles.
 *
 * We might want to add padding here so that each partition is on a different
 * cache line, but doing so would bloat this structure considerably.
 */
export class dshash_partition extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** # of items in this partition's buckets */
  get count(): number { return this.$m.getUn64(this.$o + 16); }
  set count(v: number) { this.$m.setUn64(this.$o + 16, v); }
  static of(p: any): dshash_partition { return p === null || p.constructor === dshash_partition ? p : p.$m !== undefined ? new dshash_partition(p.$m, p.$o) : asView(dshash_partition, p); }
  static at(p: Ptr, i: number): dshash_partition { return new dshash_partition(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): dshash_partition { return new dshash_partition(p.$m, p.$o + n); }
  static alloc(n: number = 24): dshash_partition { const o = reserve(n); return new dshash_partition(reserved, o); }
  static palloc(n: number = 24): dshash_partition { const o = allocator.take(allocator.current(), n); return new dshash_partition(reserved, o); }
  static $size = 24;
}

/**
 * The head object for a hash table.  This will be stored in dynamic shared
 * memory.
 */
export class dshash_table_control extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get handle(): dshash_table_handle { return this.$m.getU32(this.$o); }
  set handle(v: dshash_table_handle) { this.$m.setU32(this.$o, v); }
  get magic(): number { return this.$m.getU32(this.$o + 4); }
  set magic(v: number) { this.$m.setU32(this.$o + 4, v); }
  get partitions(): dshash_partition { return new dshash_partition(this.$m, this.$o + 8); }
  set partitions(v: dshash_partition) { setArr(this.partitions, v, 128); }
  get lwlock_tranche_id(): number { return this.$m.getI32(this.$o + 3080); }
  set lwlock_tranche_id(v: number) { this.$m.setI32(this.$o + 3080, v); }
  /** log2(number of buckets) */
  get size_log2(): number { return this.$m.getUn64(this.$o + 3088); }
  set size_log2(v: number) { this.$m.setUn64(this.$o + 3088, v); }
  /** current bucket array */
  get buckets(): dsa_pointer { return this.$m.getU32(this.$o + 3096); }
  set buckets(v: dsa_pointer) { this.$m.setU32(this.$o + 3096, v); }
  static of(p: any): dshash_table_control { return p === null || p.constructor === dshash_table_control ? p : p.$m !== undefined ? new dshash_table_control(p.$m, p.$o) : asView(dshash_table_control, p); }
  static at(p: Ptr, i: number): dshash_table_control { return new dshash_table_control(p.$m, p.$o + i * 3104); }
  static from(p: Ptr, n: number): dshash_table_control { return new dshash_table_control(p.$m, p.$o + n); }
  static alloc(n: number = 3104): dshash_table_control { const o = reserve(n); return new dshash_table_control(reserved, o); }
  static palloc(n: number = 3104): dshash_table_control { const o = allocator.take(allocator.current(), n); return new dshash_table_control(reserved, o); }
  static $size = 3104;
}

/** Per-backend state for a dynamic hash table. */
export class dshash_table extends Struct {
  /** Backing dynamic shared memory area. */
  area: dsa_area = null;
  /** Parameters. */
  params: dshash_parameters = new dshash_parameters();
  /** User-supplied data pointer. */
  arg: any = null;
  /** Control object in DSM. */
  control: dshash_table_control = null;
  /** Current bucket pointers in DSM. */
  buckets: Arr<dsa_pointer> = null;
  /** log2(number of buckets) */
  size_log2: number = 0;
  $copy(s: any): void { this.area = s.area; this.params.$set(s.params); this.arg = s.arg; this.control = s.control; this.buckets = s.buckets; this.size_log2 = s.size_log2; }
  $clear(): void { this.area = null; this.params.$zero(); this.arg = null; this.control = null; this.buckets = null; this.size_log2 = 0; }
  static at(p: dshash_table, i: number): dshash_table { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["area", 0, "ptr", 0], ["params", 8, "obj", 0, () => dshash_parameters], ["arg", 56, "ptr", 0], ["control", 64, "ptr", 0], ["buckets", 72, "ptr", 0], ["size_log2", 80, "un64", 0]];
}

/** For error reports. */
const $c = 'dshash.c';

// An item in the hash table.  This wraps the user's entry object in an
// envelop that holds a pointer back to the bucket and a pointer to the next
// item in the bucket.

// The next item in the same bucket.

// The hashed key, to avoid having to recompute it.

// The user's entry object follows here.  See ENTRY_FROM_ITEM(item).

// The number of partitions for locking purposes.  This is set to match
// NUM_BUFFER_PARTITIONS for now, on the basis that whatever's good enough for
// the buffer pool must be good enough for any other purpose.  This could
// become a runtime parameter in future.

// A magic value used to identify our hash tables.

// Tracking information for each lock partition.  Initially, each partition
// corresponds to one bucket, but each time the hash table grows, the buckets
// covered by each partition split so the number of buckets covered doubles.
//
// We might want to add padding here so that each partition is on a different
// cache line, but doing so would bloat this structure considerably.

// Protects all buckets in this partition.

// # of items in this partition's buckets

// The head object for a hash table.  This will be stored in dynamic shared
// memory.

// The following members are written to only when ALL partitions locks are
// held.  They can be read when any one partition lock is held.

// Number of buckets expressed as power of 2 (8 = 256 buckets).

// log2(number of buckets)

// current bucket array

// Per-backend state for a dynamic hash table.

// Backing dynamic shared memory area.

// Parameters.

// User-supplied data pointer.

// Control object in DSM.

// Current bucket pointers in DSM.

// log2(number of buckets)

// Given a pointer to an item, find the entry (user data) it holds.

// Given a pointer to an entry, find the item that holds it.

// How many resize operations (bucket splits) have there been?

// How many buckets are there in a given size?

// How many buckets are there in each partition at a given size?

// Max entries before we need to grow.  Half + quarter = 75% load factor.

// Choose partition based on the highest order bits of the hash.

// Find the bucket index for a given hash and table size.  Each time the table
// doubles in size, the appropriate bucket for a given hash value doubles and
// possibly adds one, depending on the newly revealed bit, so that all buckets
// are split.

// The index of the first bucket in a given partition.

// Choose partition based on bucket index.

// The head of the active bucket for a given hash value (lvalue).

/**
 * Create a new hash table backed by the given dynamic shared area, with the
 * given parameters.  The returned object is allocated in backend-local memory
 * using the current MemoryContext.  'arg' will be passed through to the
 * compare, hash, and copy functions.
 */
export function dshash_create(area: dsa_area, params: dshash_parameters, arg: any): dshash_table {
  let hash_table: dshash_table = null;
  let control: dsa_pointer = 0;
  // Allocate the backend-local object representing the hash table.
  hash_table = new dshash_table();
  // Allocate the control object in shared memory.
  control = dsa_allocate_extended(area, dshash_table_control.$size, 0);
  // Set up the local and shared hash table structs.
  hash_table.area = area;
  hash_table.params.$set(params);
  hash_table.arg = arg;
  hash_table.control = dshash_table_control.of(dsa_get_address(area, control));
  hash_table.control.handle = control;
  hash_table.control.magic = DSHASH_MAGIC;
  hash_table.control.lwlock_tranche_id = params.tranche_id;
  {
    // Set up the array of lock partitions.
    const partitions: dshash_partition = hash_table.control.partitions;
    const tranche_id: number = hash_table.control.lwlock_tranche_id;
    let i: number = 0;
    for (i = 0; i < DSHASH_NUM_PARTITIONS; ++i) {
      LWLockInitialize(dshash_partition.at(partitions, i), tranche_id);
      dshash_partition.at(partitions, i).count = 0;
    }
  }
  // Set up the initial array of buckets.  Our initial size is the same as
  // the number of partitions.
  hash_table.control.size_log2 = DSHASH_NUM_PARTITIONS_LOG2;
  hash_table.control.buckets = dsa_allocate_extended(area, 4 * DSHASH_NUM_PARTITIONS, DSA_ALLOC_NO_OOM | DSA_ALLOC_ZERO);
  if (hash_table.control.buckets === 0) {
    dsa_free(area, control);
    throw ereport(21, $c, 255, 'dshash_create')(errcode(8389), errmsg("out of memory"), errdetail("Failed on DSA request of size %zu.", 512));
  }
  hash_table.buckets = asArr(dsa_get_address(area, hash_table.control.buckets), "u32");
  hash_table.size_log2 = hash_table.control.size_log2;
  return hash_table;
}

/**
 * Attach to an existing hash table using a handle.  The returned object is
 * allocated in backend-local memory using the current MemoryContext.  'arg'
 * will be passed through to the compare and hash functions.
 */
export function dshash_attach(area: dsa_area, params: dshash_parameters, handle: dshash_table_handle, arg: any): dshash_table {
  let hash_table: dshash_table = null;
  let control: dsa_pointer = 0;
  // Allocate the backend-local object representing the hash table.
  hash_table = new dshash_table();
  // Find the control object in shared memory.
  control = handle;
  // Set up the local hash table struct.
  hash_table.area = area;
  hash_table.params.$set(params);
  hash_table.arg = arg;
  hash_table.control = dshash_table_control.of(dsa_get_address(area, control));
  // These will later be set to the correct values by
  // ensure_valid_bucket_pointers(), at which time we'll be holding a
  // partition lock for interlocking against concurrent resizing.
  hash_table.buckets = null;
  hash_table.size_log2 = 0;
  return hash_table;
}

/**
 * Detach from a hash table.  This frees backend-local resources associated
 * with the hash table, but the hash table will continue to exist until it is
 * either explicitly destroyed (by a backend that is still attached to it), or
 * the area that backs it is returned to the operating system.
 */
export function dshash_detach(hash_table: dshash_table): void {
  // The hash table may have been destroyed.  Just free local memory.
  pfree(hash_table);
}

/**
 * Destroy a hash table, returning all memory to the area.  The caller must be
 * certain that no other backend will attempt to access the hash table before
 * calling this function.  Other backend must explicitly call dshash_detach to
 * free up backend-local memory associated with the hash table.  The backend
 * that calls dshash_destroy must not call dshash_detach.
 */
export function dshash_destroy(hash_table: dshash_table): void {
  let size: number = 0;
  let i: number = 0;
  ensure_valid_bucket_pointers(hash_table);
  // Free all the entries.
  size = shl64(1, hash_table.size_log2);
  for (i = 0; i < size; ++i) {
    let item_pointer: dsa_pointer = hash_table.buckets[i];
    while (item_pointer !== 0) {
      let item: dshash_table_item = null;
      let next_item_pointer: dsa_pointer = 0;
      item = dshash_table_item.of(dsa_get_address(hash_table.area, item_pointer));
      next_item_pointer = item.next;
      dsa_free(hash_table.area, item_pointer);
      item_pointer = next_item_pointer;
    }
  }
  // Vandalize the control block to help catch programming errors where
  // other backends access the memory formerly occupied by this hash table.
  hash_table.control.magic = 0;
  // Free the active table and control object.
  dsa_free(hash_table.area, hash_table.control.buckets);
  dsa_free(hash_table.area, hash_table.control.handle);
  pfree(hash_table);
}

/**
 * Get a handle that can be used by other processes to attach to this hash
 * table.
 */
export function dshash_get_hash_table_handle(hash_table: dshash_table): dshash_table_handle {
  return hash_table.control.handle;
}

/**
 * Look up an entry, given a key.  Returns a pointer to an entry if one can be
 * found with the given key.  Returns NULL if the key is not found.  If a
 * non-NULL value is returned, the entry is locked and must be released by
 * calling dshash_release_lock.  If an error is raised before
 * dshash_release_lock is called, the lock will be released automatically, but
 * the caller must take care to ensure that the entry is not left corrupted.
 * The lock mode is either shared or exclusive depending on 'exclusive'.
 *
 * The caller must not hold a lock already.
 *
 * Note that the lock held is in fact an LWLock, so interrupts will be held on
 * return from this function, and not resumed until dshash_release_lock is
 * called.  It is a very good idea for the caller to release the lock quickly.
 */
export function dshash_find(hash_table: dshash_table, key: any, exclusive: boolean): any {
  let hash: dshash_hash = 0;
  let partition: number = 0;
  let item: dshash_table_item = null;
  hash = hash_key(hash_table, key);
  partition = hash >>> 25;
  LWLockAcquire(dshash_partition.at(hash_table.control.partitions, partition), (exclusive ? LW_EXCLUSIVE : LW_SHARED) >>> 0);
  ensure_valid_bucket_pointers(hash_table);
  // Search the active bucket.
  item = find_in_bucket(hash_table, key, hash_table.buckets[hash >>> 32 - hash_table.size_log2]);
  if (item === null) {
    // Not found.
    LWLockRelease(dshash_partition.at(hash_table.control.partitions, partition));
    return null;
  } else {
    // The caller will free the lock by calling dshash_release_lock.
    return item.$add(8);
  }
}

/**
 * Find an existing entry in a dshash_table, or insert a new one.
 *
 * DSHASH_INSERT_NO_OOM causes this function to return NULL when no memory is
 * available for the new entry. Otherwise, such allocations will result in
 * an ERROR.
 *
 * Any entry returned by this function is exclusively locked, and the caller
 * must release that lock using dshash_release_lock. Notes above dshash_find()
 * regarding locking and error handling equally apply here.
 *
 * On return, *found is set to true if an existing entry was found in the
 * hash table, and otherwise false.
 */
export function dshash_find_or_insert_extended(hash_table: dshash_table, key: any, found: Arr<boolean>, flags: number): any {
  let hash: dshash_hash = 0;
  let partition_index: number = 0;
  let partition: dshash_partition = null;
  let item: dshash_table_item = null;
  hash = hash_key(hash_table, key);
  partition_index = hash >>> 25;
  partition = dshash_partition.at(hash_table.control.partitions, partition_index);
  restart$again: for (;;) {
    LWLockAcquire(dshash_partition.at(hash_table.control.partitions, partition_index), LW_EXCLUSIVE);
    ensure_valid_bucket_pointers(hash_table);
    // Search the active bucket.
    item = find_in_bucket(hash_table, key, hash_table.buckets[hash >>> 32 - hash_table.size_log2]);
    if (item) {
      found[0] = true;
    } else {
      found[0] = false;
      // Check if we are getting too full.
      if (partition.count > Math.trunc(shl64(1, hash_table.size_log2 - 7) / 2) + Math.trunc(shl64(1, hash_table.size_log2 - 7) / 4)) {
        // The load factor (= keys / buckets) for all buckets protected by
        // this partition is > 0.75.  Presumably the same applies
        // generally across the whole hash table (though we don't attempt
        // to track that directly to avoid contention on some kind of
        // central counter; we just assume that this partition is
        // representative).  This is a good time to resize.
        //
        // Give up our existing lock first, because resizing needs to
        // reacquire all the locks in the right order to avoid deadlocks.
        LWLockRelease(dshash_partition.at(hash_table.control.partitions, partition_index));
        if (!resize(hash_table, hash_table.size_log2 + 1, flags)) {
          return null;
        }
        continue restart$again;
      }
      // Finally we can try to insert the new item.
      item = insert_into_bucket(hash_table, key, subArr(hash_table.buckets, hash >>> 32 - hash_table.size_log2), flags);
      if (item === null) {
        LWLockRelease(dshash_partition.at(hash_table.control.partitions, partition_index));
        return null;
      }
      item.hash = hash;
      // Adjust per-lock-partition counter for load factor knowledge.
      ++partition.count;
    }
    // The caller must release the lock with dshash_release_lock.
    return item.$add(8);
  }
}

/**
 * Remove an entry by key.  Returns true if the key was found and the
 * corresponding entry was removed.
 *
 * To delete an entry that you already have a pointer to, see
 * dshash_delete_entry.
 */
export function dshash_delete_key(hash_table: dshash_table, key: any): boolean {
  let hash: dshash_hash = 0;
  let partition: number = 0;
  let found: boolean = false;
  hash = hash_key(hash_table, key);
  partition = hash >>> 25;
  LWLockAcquire(dshash_partition.at(hash_table.control.partitions, partition), LW_EXCLUSIVE);
  ensure_valid_bucket_pointers(hash_table);
  if (delete_key_from_bucket(hash_table, key, subArr(hash_table.buckets, hash >>> 32 - hash_table.size_log2))) {
    found = true;
    --dshash_partition.at(hash_table.control.partitions, partition).count;
  } else {
    found = false;
  }
  LWLockRelease(dshash_partition.at(hash_table.control.partitions, partition));
  return found;
}

/**
 * Remove an entry.  The entry must already be exclusively locked, and must
 * have been obtained by dshash_find or dshash_find_or_insert.  Note that this
 * function releases the lock just like dshash_release_lock.
 *
 * To delete an entry by key, see dshash_delete_key.
 */
export function dshash_delete_entry(hash_table: dshash_table, entry: any): void {
  const item: dshash_table_item = dshash_table_item.from(toBytes(entry), -8);
  const partition: number = item.hash >>> 25;
  delete_item(hash_table, item);
  LWLockRelease(dshash_partition.at(hash_table.control.partitions, partition));
}

/** Unlock an entry which was locked by dshash_find or dshash_find_or_insert. */
export function dshash_release_lock(hash_table: dshash_table, entry: any): void {
  const item: dshash_table_item = dshash_table_item.from(toBytes(entry), -8);
  const partition_index: number = item.hash >>> 25;
  LWLockRelease(dshash_partition.at(hash_table.control.partitions, partition_index));
}

/** A compare function that forwards to memcmp. */
export function dshash_memcmp(a: any, b: any, size: number, arg: any): number {
  return compareAs(a, "any", b, "any", size);
}

/** A hash function that forwards to tag_hash. */
export function dshash_memhash(v: any, size: number, arg: any): dshash_hash {
  return tag_hash(v, size);
}

/** A copy function that forwards to memcpy. */
export function dshash_memcpy(dest: any, src: any, size: number, arg: any): void {
  copyAs(dest, "any", src, "any", size);
}

/** A compare function that forwards to strcmp. */
export function dshash_strcmp(a: any, b: any, size: number, arg: any): number {
  return strcmp(toBytes(a), toBytes(b));
}

/** A hash function that forwards to string_hash. */
export function dshash_strhash(v: any, size: number, arg: any): dshash_hash {
  return string_hash(toBytes(v), size);
}

/** A copy function that forwards to strcpy. */
export function dshash_strcpy(dest: any, src: any, size: number, arg: any): void {
  strcpy(toBytes(dest), toBytes(src));
}

/**
 * Sequentially scan through dshash table and return all the elements one by
 * one, return NULL when all elements have been returned.
 *
 * dshash_seq_term needs to be called when a scan finished.  The caller may
 * delete returned elements midst of a scan by using dshash_delete_current()
 * if exclusive = true.
 */
export function dshash_seq_init(status: dshash_seq_status, hash_table: dshash_table, exclusive: boolean): void {
  status.hash_table = hash_table;
  status.curbucket = 0;
  status.nbuckets = 0;
  status.curitem = null;
  status.pnextitem = InvalidDsaPointer;
  status.curpartition = -1;
  status.exclusive = exclusive;
}

/**
 * Returns the next element.
 *
 * Returned elements are locked and the caller may not release the lock. It is
 * released by future calls to dshash_seq_next() or dshash_seq_term().
 */
export function dshash_seq_next(status: dshash_seq_status): any {
  let next_item_pointer: dsa_pointer = 0;
  // Not yet holding any partition locks. Need to determine the size of the
  // hash table, it could have been resized since we were looking last.
  // Since we iterate in partition order, we can start by unconditionally
  // lock partition 0.
  //
  // Once we hold the lock, no resizing can happen until the scan ends. So
  // we don't need to repeatedly call ensure_valid_bucket_pointers().
  if (status.curpartition === -1) {
    status.curpartition = 0;
    LWLockAcquire(dshash_partition.at(status.hash_table.control.partitions, status.curpartition), (status.exclusive ? LW_EXCLUSIVE : LW_SHARED) >>> 0);
    ensure_valid_bucket_pointers(status.hash_table);
    status.nbuckets = shl64(1, status.hash_table.control.size_log2) | 0;
    next_item_pointer = status.hash_table.buckets[status.curbucket];
  } else {
    next_item_pointer = status.pnextitem;
  }
  // Move to the next bucket if we finished the current bucket
  while (next_item_pointer === 0) {
    let next_partition: number = 0;
    if (++status.curbucket >= status.nbuckets) {
      // all buckets have been scanned. finish.
      return null;
    }
    // Check if move to the next partition
    next_partition = status.curbucket >> status.hash_table.size_log2 - 7;
    if (status.curpartition !== next_partition) {
      // Move to the next partition. Lock the next partition then
      // release the current, not in the reverse order to avoid
      // concurrent resizing.  Avoid dead lock by taking lock in the
      // same order with resize().
      LWLockAcquire(dshash_partition.at(status.hash_table.control.partitions, next_partition), (status.exclusive ? LW_EXCLUSIVE : LW_SHARED) >>> 0);
      LWLockRelease(dshash_partition.at(status.hash_table.control.partitions, status.curpartition));
      status.curpartition = next_partition;
    }
    next_item_pointer = status.hash_table.buckets[status.curbucket];
  }
  status.curitem = dshash_table_item.of(dsa_get_address(status.hash_table.area, next_item_pointer));
  // The caller may delete the item. Store the next item in case of
  // deletion.
  status.pnextitem = status.curitem.next;
  return status.curitem.$add(8);
}

/**
 * Terminates the seqscan and release all locks.
 *
 * Needs to be called after finishing or when exiting a seqscan.
 */
export function dshash_seq_term(status: dshash_seq_status): void {
  if (status.curpartition >= 0) {
    LWLockRelease(dshash_partition.at(status.hash_table.control.partitions, status.curpartition));
  }
}

/** Remove the current entry of the seq scan. */
export function dshash_delete_current(status: dshash_seq_status): void {
  const hash_table: dshash_table = status.hash_table;
  const item: dshash_table_item = status.curitem;
  let partition: number = 0;
  partition = item.hash >>> 25;
  delete_item(hash_table, item);
}

/**
 * Print debugging information about the internal state of the hash table to
 * stderr.  The caller must hold no partition locks.
 */
export function dshash_dump(hash_table: dshash_table): void {
  let i: number = 0;
  let j: number = 0;
  for (i = 0; i < DSHASH_NUM_PARTITIONS; ++i) {
    LWLockAcquire(dshash_partition.at(hash_table.control.partitions, i), LW_SHARED);
  }
  ensure_valid_bucket_pointers(hash_table);
  pg_fprintf(stderr, "hash table size = %zu\n", shl64(1, hash_table.size_log2));
  for (i = 0; i < DSHASH_NUM_PARTITIONS; ++i) {
    const partition: dshash_partition = dshash_partition.at(hash_table.control.partitions, i);
    const begin: number = shl64(i, hash_table.size_log2 - 7);
    const end: number = shl64(i + 1, hash_table.size_log2 - 7);
    pg_fprintf(stderr, "  partition %zu\n", i);
    pg_fprintf(stderr, "    active buckets (key count = %zu)\n", partition.count);
    for (j = begin; j < end; ++j) {
      let count: number = 0;
      let bucket: dsa_pointer = hash_table.buckets[j];
      while (bucket !== 0) {
        let item: dshash_table_item = null;
        item = dshash_table_item.of(dsa_get_address(hash_table.area, bucket));
        bucket = item.next;
        ++count;
      }
      pg_fprintf(stderr, "      bucket %zu (key count = %zu)\n", j, count);
    }
  }
  for (i = 0; i < DSHASH_NUM_PARTITIONS; ++i) {
    LWLockRelease(dshash_partition.at(hash_table.control.partitions, i));
  }
}

/** Delete a locked item to which we have a pointer. */
export function delete_item(hash_table: dshash_table, item: dshash_table_item): void {
  const hash: number = item.hash;
  const partition: number = shr64(hash, 25);
  if (delete_item_from_bucket(hash_table, item, subArr(hash_table.buckets, shr64(hash, 32 - hash_table.size_log2)))) {
    --dshash_partition.at(hash_table.control.partitions, partition).count;
  } else {
  }
}

/**
 * Grow the hash table if necessary to the requested number of buckets.  The
 * requested size must be double some previously observed size.
 *
 * If an out-of-memory condition is observed, this function returns false if
 * flags includes DSHASH_INSERT_NO_OOM, and otherwise throws an ERROR. In all
 * other cases, it returns true.
 *
 * Must be called without any partition lock held.
 */
export function resize(hash_table: dshash_table, new_size_log2: number, flags: number): boolean {
  let old_buckets: dsa_pointer = 0;
  let new_buckets_shared: dsa_pointer = 0;
  let new_buckets: Arr<dsa_pointer> = null;
  let size: number = 0;
  const new_size: number = shl64(1, new_size_log2);
  let i: number = 0;
  let dsa_flags: number = DSA_ALLOC_HUGE | DSA_ALLOC_ZERO;
  // Acquire the locks for all lock partitions.  This is expensive, but we
  // shouldn't have to do it many times.
  for (i = 0; i < DSHASH_NUM_PARTITIONS; ++i) {
    LWLockAcquire(dshash_partition.at(hash_table.control.partitions, i), LW_EXCLUSIVE);
    if (i === 0 && hash_table.control.size_log2 >= new_size_log2) {
      // Another backend has already increased the size; we can avoid
      // obtaining all the locks and return early.
      LWLockRelease(hash_table.control.partitions);
      return true;
    }
  }
  // Allocate the space for the new table.
  if (flags & DSHASH_INSERT_NO_OOM) {
    dsa_flags |= DSA_ALLOC_NO_OOM;
  }
  new_buckets_shared = dsa_allocate_extended(hash_table.area, 4 * new_size, dsa_flags);
  // If DSHASH_INSERT_NO_OOM was specified, allocation may have failed.
  if (new_buckets_shared === 0) {
    // Release all the locks and return without resizing.
    for (i = 0; i < DSHASH_NUM_PARTITIONS; ++i) {
      LWLockRelease(dshash_partition.at(hash_table.control.partitions, i));
    }
    return false;
  }
  // We've allocated the new bucket array; all that remains to do now is to
  // reinsert all items, which amounts to adjusting all the pointers.
  new_buckets = asArr(dsa_get_address(hash_table.area, new_buckets_shared), "u32");
  size = shl64(1, hash_table.control.size_log2);
  for (i = 0; i < size; ++i) {
    let item_pointer: dsa_pointer = hash_table.buckets[i];
    while (item_pointer !== 0) {
      let item: dshash_table_item = null;
      let next_item_pointer: dsa_pointer = 0;
      item = dshash_table_item.of(dsa_get_address(hash_table.area, item_pointer));
      next_item_pointer = item.next;
      insert_item_into_bucket(hash_table, item_pointer, item, subArr(new_buckets, item.hash >>> 32 - new_size_log2));
      item_pointer = next_item_pointer;
    }
  }
  // Swap the hash table into place and free the old one.
  old_buckets = hash_table.control.buckets;
  hash_table.control.buckets = new_buckets_shared;
  hash_table.control.size_log2 = new_size_log2;
  hash_table.buckets = new_buckets;
  dsa_free(hash_table.area, old_buckets);
  // Release all the locks.
  for (i = 0; i < DSHASH_NUM_PARTITIONS; ++i) {
    LWLockRelease(dshash_partition.at(hash_table.control.partitions, i));
  }
  return true;
}

/**
 * Make sure that our backend-local bucket pointers are up to date.  The
 * caller must have locked one lock partition, which prevents resize() from
 * running concurrently.
 */
export function ensure_valid_bucket_pointers(hash_table: dshash_table): void {
  if (hash_table.size_log2 !== hash_table.control.size_log2) {
    hash_table.buckets = asArr(dsa_get_address(hash_table.area, hash_table.control.buckets), "u32");
    hash_table.size_log2 = hash_table.control.size_log2;
  }
}

/** Scan a locked bucket for a match, using the provided compare function. */
export function find_in_bucket(hash_table: dshash_table, key: any, item_pointer: dsa_pointer): dshash_table_item {
  while (item_pointer !== 0) {
    let item: dshash_table_item = null;
    item = dshash_table_item.of(dsa_get_address(hash_table.area, item_pointer));
    if (equal_keys(hash_table, key, item.$add(8))) {
      return item;
    }
    item_pointer = item.next;
  }
  return null;
}

/** Insert an already-allocated item into a bucket. */
export function insert_item_into_bucket(hash_table: dshash_table, item_pointer: dsa_pointer, item: dshash_table_item, bucket: Arr<dsa_pointer>): void {
  item.next = bucket[0];
  bucket[0] = item_pointer;
}

/**
 * Allocate space for an entry with the given key and insert it into the
 * provided bucket.  Returns NULL if out of memory and DSHASH_INSERT_NO_OOM
 * was specified in flags.
 */
export function insert_into_bucket(hash_table: dshash_table, key: any, bucket: Arr<dsa_pointer>, flags: number): dshash_table_item {
  let item_pointer: dsa_pointer = 0;
  let item: dshash_table_item = null;
  let dsa_flags: number = 0;
  dsa_flags = flags & DSHASH_INSERT_NO_OOM ? DSA_ALLOC_NO_OOM : 0;
  item_pointer = dsa_allocate_extended(hash_table.area, hash_table.params.entry_size + 8, dsa_flags);
  if (item_pointer === 0) {
    return null;
  }
  item = dshash_table_item.of(dsa_get_address(hash_table.area, item_pointer));
  copy_key(hash_table, item.$add(8), key);
  insert_item_into_bucket(hash_table, item_pointer, item, bucket);
  return item;
}

/** Search a bucket for a matching key and delete it. */
export function delete_key_from_bucket(hash_table: dshash_table, key: any, bucket_head: Arr<dsa_pointer>): boolean {
  while (bucket_head[0] !== 0) {
    let item: dshash_table_item = null;
    item = dshash_table_item.of(dsa_get_address(hash_table.area, bucket_head[0]));
    if (equal_keys(hash_table, key, item.$add(8))) {
      let next: dsa_pointer = 0;
      next = item.next;
      dsa_free(hash_table.area, bucket_head[0]);
      bucket_head[0] = next;
      return true;
    }
    bucket_head = refAt(item, 0, "u32");
  }
  return false;
}

/** Delete the specified item from the bucket. */
export function delete_item_from_bucket(hash_table: dshash_table, item: dshash_table_item, bucket_head: Arr<dsa_pointer>): boolean {
  while (bucket_head[0] !== 0) {
    let bucket_item: dshash_table_item = null;
    bucket_item = dshash_table_item.of(dsa_get_address(hash_table.area, bucket_head[0]));
    if (samePtr(bucket_item, item)) {
      let next: dsa_pointer = 0;
      next = item.next;
      dsa_free(hash_table.area, bucket_head[0]);
      bucket_head[0] = next;
      return true;
    }
    bucket_head = refAt(bucket_item, 0, "u32");
  }
  return false;
}

/** Compute the hash value for a key. */
export function hash_key(hash_table: dshash_table, key: any): dshash_hash {
  return hash_table.params.hash_function(key, hash_table.params.key_size, hash_table.arg);
}

/** Check whether two keys compare equal. */
export function equal_keys(hash_table: dshash_table, a: any, b: any): boolean {
  return hash_table.params.compare_function(a, b, hash_table.params.key_size, hash_table.arg) === 0;
}

/** Copy a key. */
export function copy_key(hash_table: dshash_table, dest: any, src: any): void {
  hash_table.params.copy_function(dest, src, hash_table.params.key_size, hash_table.arg);
}
