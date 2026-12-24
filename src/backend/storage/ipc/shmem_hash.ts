// shmem_hash.c
//   hash table implementation in shared memory
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// A shared memory hash table implementation on top of the named, fixed-size
// shared memory areas managed by shmem.c.  Each hash table has its own free
// list, so hash buckets can be reused when an item is deleted.
//
// IDENTIFICATION
//   src/backend/storage/ipc/shmem_hash.c
import { ShmemInitStruct, ShmemRequestInternal } from './shmem.ts';
import { TopMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { ShmemHashOpts } from '../../../include/storage/shmem.ts';
import { SHMEM_KIND_HASH } from '../../../include/storage/shmem_internal.ts';
import { HASH_ALLOC, HASH_ATTACH, HASH_FIXED_SIZE, HASH_SHARED_MEM } from '../../../include/utils/hsearch.ts';
import { Layout, Ptr, Struct, alignDown, elemAt, sizeof, toBytes } from '../../../runtime/c.ts';
import { hash_create, hash_estimate_size } from '../../../runtime/hash.ts';
import type { ShmemStructOpts } from '../../../include/storage/shmem.ts';
import type { HASHCTL } from '../../../include/utils/hsearch.ts';
import type { HTAB } from '../../../runtime/hash.ts';

/**
 * A very simple allocator used to carve out different parts of a hash table
 * from a previously allocated contiguous shared memory area.
 */
export class shmem_hash_allocator extends Struct {
  /** start of free space in the area */
  next: Ptr = null;
  /** end of the shmem area */
  end: Ptr = null;
  $copy(s: any): void { this.next = s.next; this.end = s.end; }
  $clear(): void { this.next = null; this.end = null; }
  static at(p: shmem_hash_allocator, i: number): shmem_hash_allocator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["next", 0, "ptr", 0], ["end", 8, "ptr", 0]];
}

// A very simple allocator used to carve out different parts of a hash table
// from a previously allocated contiguous shared memory area.

// start of free space in the area

// end of the shmem area

/**
 * ShmemRequestHash -- Request a shared memory hash table.
 *
 * Similar to ShmemRequestStruct(), but requests a hash table instead of an
 * opaque area.
 */
export function ShmemRequestHashWithOpts(options: ShmemHashOpts): void {
  let options_copy: ShmemHashOpts = null;
  options_copy = new ShmemHashOpts();
  options_copy.$set(options);
  // Set options for the fixed-size area holding the hash table
  options_copy.name = options.name_;
  options_copy.size = hash_estimate_size(options_copy.nelems, options_copy.hash_info.entrysize);
  ShmemRequestInternal(options_copy, SHMEM_KIND_HASH);
}

export function shmem_hash_init(location: any, base_options: ShmemStructOpts): void {
  const options: ShmemHashOpts = base_options as any as ShmemHashOpts;
  const hash_flags: number = options.hash_flags;
  let htab: HTAB = null;
  options.hash_info.hctl = location;
  htab = shmem_hash_create(location, options.size, false, options.name_, options.nelems, options.hash_info, hash_flags);
  if (options.ptr_) {
    options.ptr_[0] = htab;
  }
}

export function shmem_hash_attach(location: any, base_options: ShmemStructOpts): void {
  const options: ShmemHashOpts = base_options as any as ShmemHashOpts;
  let hash_flags: number = options.hash_flags;
  let htab: HTAB = null;
  // attach to it rather than allocate and initialize new space
  hash_flags |= HASH_ATTACH;
  options.hash_info.hctl = location;
  htab = shmem_hash_create(location, options.size, true, options.name_, options.nelems, options.hash_info, hash_flags);
  if (options.ptr_) {
    options.ptr_[0] = htab;
  }
}

/**
 * ShmemInitHash -- Create and initialize, or attach to, a
 *   shared memory hash table.
 *
 * We assume caller is doing some kind of synchronization
 * so that two processes don't try to create/initialize the same
 * table at once.  (In practice, all creations are done in the postmaster
 * process; child processes should always be attaching to existing tables.)
 *
 * nelems is the maximum number of hashtable entries.
 *
 * *infoP and hash_flags must specify at least the entry sizes and key
 * comparison semantics (see hash_create()).  Flag bits and values specific
 * to shared-memory hash tables are added here, except that callers may
 * choose to specify HASH_PARTITION.
 *
 * Note: This is a legacy interface, kept for backwards compatibility with
 * extensions.  Use ShmemRequestHash() in new code!
 */
export function ShmemInitHash(name: Ptr, nelems: bigint, infoP: HASHCTL, hash_flags: number): HTAB {
  const found = [false];
  let size: number = 0;
  let location: any = null;
  size = hash_estimate_size(nelems, infoP.entrysize);
  // Look it up in the shmem index or allocate.
  //
  // NOTE: The area is requested internally as SHMEM_KIND_STRUCT instead of
  // SHMEM_KIND_HASH.  That's correct because we do the hash table
  // initialization by calling shmem_hash_create() ourselves.  (We don't
  // expose the request kind to users; if we did, that would be confusing.)
  location = ShmemInitStruct(name, size, found);
  return shmem_hash_create(location, size, found[0], name, nelems, infoP, hash_flags);
}

/**
 * Initialize or attach to a shared hash table in the given shmem region.
 *
 * This is exposed to allow InitShmemAllocator() to share the logic for
 * bootstrapping the ShmemIndex hash table.
 */
export function shmem_hash_create(location: any, size: number, found: boolean, name: Ptr, nelems: bigint, infoP: HASHCTL, hash_flags: number): HTAB {
  // Hash tables allocated in shared memory have a fixed directory and have
  // all elements allocated upfront.  We don't support growing because we'd
  // need to grow the underlying shmem region with it.
  //
  // The shared memory allocator must be specified too.
  infoP.alloc = ShmemHashAlloc;
  infoP.alloc_arg = null;
  hash_flags |= HASH_SHARED_MEM | HASH_ALLOC | HASH_FIXED_SIZE;
  // if it already exists, attach to it rather than allocate and initialize
  // new space
  if (!found) {
    const allocator_ = new shmem_hash_allocator();
    allocator_.next = toBytes(location);
    allocator_.end = toBytes(location).$add(size);
    infoP.alloc_arg = allocator_;
  } else {
    // Pass location of hashtable header to hash_create
    infoP.hctl = location;
    hash_flags |= HASH_ATTACH;
  }
  return hash_create(name, nelems, infoP, hash_flags);
}

/**
 * ShmemHashAlloc -- alloc callback for shared memory hash tables
 *
 * Carve out the allocation from a pre-allocated region.  All shared memory
 * hash tables are initialized with HASH_FIXED_SIZE, so all the allocations
 * happen upfront during initialization and no locking is required.
 */
export function ShmemHashAlloc(size: number, alloc_arg: any): any {
  const allocator_: shmem_hash_allocator = alloc_arg;
  let result: any = null;
  size = alignDown(size + 7, 8);
  if (allocator_.end.$o - allocator_.next.$o < size) {
    return null;
  }
  result = allocator_.next;
  allocator_.next = allocator_.next.$add(size);
  return result;
}
