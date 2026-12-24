// injection_point.c
//   Routines to control and run injection points in the code.
//
// Injection points can be used to run arbitrary code by attaching callbacks
// that would be executed in place of the named injection point.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/misc/injection_point.c
import { lappend } from '../../nodes/list.ts';
import { pg_file_exists } from '../../storage/file/fd.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { load_external_function } from '../fmgr/dfmgr.ts';
import { pkglib_path } from '../init/globals.ts';
import { TopMemoryContext, pstrdup } from '../mmgr/mcxt.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { pg_atomic_uint32, pg_atomic_uint64 } from '../../../include/port/atomics.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { HASHCTL, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_STRINGS } from '../../../include/utils/hsearch.ts';
import { InjectionPointData } from '../../../include/utils/injection_point.ts';
import { pg_atomic_init_u32, pg_atomic_init_u64, pg_atomic_read_u32, pg_atomic_read_u64, pg_atomic_write_u32, pg_atomic_write_u64 } from '../../../runtime/atomics.ts';
import { $, Layout, Mem, Ptr, Struct, allocator, asView, bare, copyAs, elemAt, globalRef, memcmp, memcpy, memset, newBytes, reserve, reserved, setArr, sizeof, struct, viewRef, zeroArr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_destroy, hash_search } from '../../../runtime/hash.ts';
import { strcmp, strlcpy, strlen } from '../../../runtime/libc.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { pg_read_barrier, pg_write_barrier } from '../../../runtime/process.ts';
import { testing } from '../../../runtime/testing.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { InjectionPointCallback } from '../../../include/utils/injection_point.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const MAX_INJECTION_POINTS = 128;
export const INJ_PRIVATE_MAXLEN = 1024;
export const INJ_NAME_MAXLEN = 64;
export const INJ_LIB_MAXLEN = 128;
export const INJ_FUNC_MAXLEN = 128;

/** Single injection point stored in shared memory */
export class InjectionPointEntry extends bare(pg_atomic_uint64) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** point name */
  name$at(i: number): number { return this.$m.getI8(this.$o + 8 + i); }
  name$put(i: number, v: number): number { this.$m.setI8(this.$o + 8 + i, v); return v; }
  get name(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set name(v: Ptr) { setArr(this.name, v, 64); }
  /** library */
  library$at(i: number): number { return this.$m.getI8(this.$o + 72 + i); }
  library$put(i: number, v: number): number { this.$m.setI8(this.$o + 72 + i, v); return v; }
  get library(): Ptr { return new Ptr(this.$m, this.$o + 72); }
  set library(v: Ptr) { setArr(this.library, v, 128); }
  /** function */
  function$at(i: number): number { return this.$m.getI8(this.$o + 200 + i); }
  function$put(i: number, v: number): number { this.$m.setI8(this.$o + 200 + i, v); return v; }
  get function(): Ptr { return new Ptr(this.$m, this.$o + 200); }
  set function(v: Ptr) { setArr(this.function, v, 128); }
  private_data$at(i: number): number { return this.$m.getI8(this.$o + 328 + i); }
  private_data$put(i: number, v: number): number { this.$m.setI8(this.$o + 328 + i, v); return v; }
  get private_data(): Ptr { return new Ptr(this.$m, this.$o + 328); }
  set private_data(v: Ptr) { setArr(this.private_data, v, 1024); }
  static of(p: any): InjectionPointEntry { return p === null || p.constructor === InjectionPointEntry ? p : p.$m !== undefined ? new InjectionPointEntry(p.$m, p.$o) : asView(InjectionPointEntry, p); }
  static at(p: Ptr, i: number): InjectionPointEntry { return new InjectionPointEntry(p.$m, p.$o + i * 1352); }
  static from(p: Ptr, n: number): InjectionPointEntry { return new InjectionPointEntry(p.$m, p.$o + n); }
  static alloc(n: number = 1352): InjectionPointEntry { const o = reserve(n); return new InjectionPointEntry(reserved, o); }
  static palloc(n: number = 1352): InjectionPointEntry { const o = allocator.take(allocator.current(), n); return new InjectionPointEntry(reserved, o); }
  static $size = 1352;
}

/**
 * Shared memory array of active injection points.
 *
 * 'max_inuse' is the highest index currently in use, plus one.  It's just an
 * optimization to avoid scanning through the whole entry, in the common case
 * that there are no injection points, or only a few.
 */
export class InjectionPointsCtl extends bare(pg_atomic_uint32) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get entries(): InjectionPointEntry { return new InjectionPointEntry(this.$m, this.$o + 8); }
  set entries(v: InjectionPointEntry) { setArr(this.entries, v, 128); }
  static of(p: any): InjectionPointsCtl { return p === null || p.constructor === InjectionPointsCtl ? p : p.$m !== undefined ? new InjectionPointsCtl(p.$m, p.$o) : asView(InjectionPointsCtl, p); }
  static at(p: Ptr, i: number): InjectionPointsCtl { return new InjectionPointsCtl(p.$m, p.$o + i * 173064); }
  static from(p: Ptr, n: number): InjectionPointsCtl { return new InjectionPointsCtl(p.$m, p.$o + n); }
  static alloc(n: number = 173064): InjectionPointsCtl { const o = reserve(n); return new InjectionPointsCtl(reserved, o); }
  static palloc(n: number = 173064): InjectionPointsCtl { const o = allocator.take(allocator.current(), n); return new InjectionPointsCtl(reserved, o); }
  static $size = 173064;
}

/**
 * Backend local cache of injection callbacks already loaded, stored in
 * TopMemoryContext.
 */
export class InjectionPointCacheEntry extends Struct {
  name: Ptr = newBytes(64);
  private_data: Ptr = newBytes(1024);
  callback: InjectionPointCallback = null;
  slot_idx: number = 0;
  generation: bigint = 0n;
  $copy(s: any): void { setArr(this.name, s.name, 64); setArr(this.private_data, s.private_data, 1024); this.callback = s.callback; this.slot_idx = s.slot_idx; this.generation = s.generation; }
  $clear(): void { zeroArr(this.name, "mem", 64, null); zeroArr(this.private_data, "mem", 1024, null); this.callback = null; this.slot_idx = 0; this.generation = 0n; }
  static at(p: InjectionPointCacheEntry, i: number): InjectionPointCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1112;
  static $layout: Layout = [["name", 0, "mem[]", 64], ["private_data", 64, "mem[]", 1024], ["callback", 1088, "ptr", 0], ["slot_idx", 1096, "i32", 0], ["generation", 1104, "u64", 0]];
}

/** For error reports. */
const $c = 'injection_point.c';

// Field sizes
// Single injection point stored in shared memory
// Because injection points need to be usable without LWLocks, we use a
// generation counter on each entry to allow safe, lock-free reading.
//
// To read an entry, first read the current 'generation' value.  If it's
// even, then the slot is currently unused, and odd means it's in use.
// When reading the other fields, beware that they may change while
// reading them, if the entry is released and reused!  After reading the
// other fields, read 'generation' again: if its value hasn't changed, you
// can be certain that the other fields you read are valid.  Otherwise,
// the slot was concurrently recycled, and you should ignore it.
//
// When adding an entry, you must store all the other fields first, and
// then update the generation number, with an appropriate memory barrier
// in between. In addition to that protocol, you must also hold
// InjectionPointLock, to prevent two backends from modifying the array at
// the same time.
// point name
// library
// function
// Opaque data area that modules can use to pass some custom data to
// callbacks, registered when attached.
// Shared memory array of active injection points.
//
// 'max_inuse' is the highest index currently in use, plus one.  It's just an
// optimization to avoid scanning through the whole entry, in the common case
// that there are no injection points, or only a few.
export let ActiveInjectionPoints: InjectionPointsCtl = null;
export function set_ActiveInjectionPoints(v: InjectionPointsCtl): InjectionPointsCtl { return (ActiveInjectionPoints = v); }

// Backend local cache of injection callbacks already loaded, stored in
// TopMemoryContext.
// Shmem slot and copy of its generation number when this cache entry was
// created.  They can be used to validate if the cached entry is still
// valid.
export let InjectionPointCache: HTAB = null;
export function set_InjectionPointCache(v: HTAB): HTAB { return (InjectionPointCache = v); }

/**
 * injection_point_cache_add
 *
 * Add an injection point to the local cache.
 */
export function injection_point_cache_add(name: Ptr, slot_idx: number, generation: bigint, callback: InjectionPointCallback, private_data: any): InjectionPointCacheEntry {
  let entry: InjectionPointCacheEntry = null;
  const found = [false];
  // If first time, initialize
  if (InjectionPointCache === null) {
    const hash_ctl = new HASHCTL();
    hash_ctl.keysize = 64;
    hash_ctl.entrysize = InjectionPointCacheEntry.$size, hash_ctl.$entry = InjectionPointCacheEntry;
    hash_ctl.hcxt = TopMemoryContext;
    InjectionPointCache = hash_create($("InjectionPoint cache hash"), 128n, hash_ctl, HASH_ELEM | HASH_STRINGS | HASH_CONTEXT);
  }
  entry = hash_search(InjectionPointCache, name, HASH_ENTER, found);
  strlcpy(entry.name, name, 64);
  entry.slot_idx = slot_idx;
  entry.generation = generation;
  entry.callback = callback;
  copyAs(entry.private_data, "mem", private_data, "any", INJ_PRIVATE_MAXLEN);
  return entry;
}

/**
 * injection_point_cache_remove
 *
 * Remove entry from the local cache.  Note that this leaks a callback
 * loaded but removed later on, which should have no consequence from
 * a testing perspective.
 */
export function injection_point_cache_remove(name: Ptr): void {
  const found = [false];
  hash_search(InjectionPointCache, name, HASH_REMOVE, found);
}

/**
 * injection_point_cache_load
 *
 * Load an injection point into the local cache.
 */
export function injection_point_cache_load(entry: InjectionPointEntry, slot_idx: number, generation: bigint): InjectionPointCacheEntry {
  let injection_callback_local: any = null;
  const path = newBytes(1024);
  pg_snprintf(path, MAXPGPATH, "%s/%s%s", pkglib_path, entry.library, ".so");
  if (!pg_file_exists(path)) {
    throw elog(21, $c, 190, 'injection_point_cache_load')("could not find library \"%s\" for injection point \"%s\"", path, entry.name);
  }
  injection_callback_local = load_external_function(path, entry.function, false, null);
  if (injection_callback_local === null) {
    throw elog(21, $c, 197, 'injection_point_cache_load')("could not find function \"%s\" in library \"%s\" for injection point \"%s\"", entry.function, path, entry.name);
  }
  // add it to the local cache
  return injection_point_cache_add(entry.name, slot_idx, generation, injection_callback_local, entry.private_data);
}

/**
 * injection_point_cache_get
 *
 * Retrieve an injection point from the local cache, if any.
 */
export function injection_point_cache_get(name: Ptr): InjectionPointCacheEntry {
  const found = [false];
  let entry: InjectionPointCacheEntry = null;
  // no callback if no cache yet
  if (InjectionPointCache === null) {
    return null;
  }
  entry = hash_search(InjectionPointCache, name, HASH_FIND, found);
  if (found[0]) {
    return entry;
  }
  return null;
}

export const InjectionPointShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: InjectionPointShmemRequest, init_fn: InjectionPointShmemInit });

/** Reserve space for the dynamic shared hash table */
export function InjectionPointShmemRequest(arg: any): void {
  if (!testing) {
    return;
  }
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("InjectionPoint hash"), size: sizeof(InjectionPointsCtl), ptr: viewRef(globalRef(() => ActiveInjectionPoints, (v) => { ActiveInjectionPoints = v; }, "ptr"), InjectionPointsCtl) }));
}

export function InjectionPointShmemInit(arg: any): void {
  if (!testing) {
    return;
  }
  pg_atomic_init_u32(ActiveInjectionPoints, 0);
  for (let i: number = 0; i < MAX_INJECTION_POINTS; i++) {
    pg_atomic_init_u64(InjectionPointEntry.at(ActiveInjectionPoints.entries, i), 0n);
  }
}

// USE_INJECTION_POINTS

/** Attach a new injection point. */
export function InjectionPointAttach(name: Ptr, library: Ptr, function_: Ptr, private_data: any, private_data_size: number): void {
  let entry: InjectionPointEntry = null;
  let generation: bigint = 0n;
  let max_inuse: number = 0;
  let free_idx: number = 0;
  if (strlen(name) >= INJ_NAME_MAXLEN) {
    throw elog(21, $c, 275, 'InjectionPointAttach')("injection point name %s too long (maximum of %u characters)", name, 63);
  }
  if (strlen(library) >= INJ_LIB_MAXLEN) {
    throw elog(21, $c, 278, 'InjectionPointAttach')("injection point library %s too long (maximum of %u characters)", library, 127);
  }
  if (strlen(function_) >= INJ_FUNC_MAXLEN) {
    throw elog(21, $c, 281, 'InjectionPointAttach')("injection point function %s too long (maximum of %u characters)", function_, 127);
  }
  if (private_data_size > INJ_PRIVATE_MAXLEN) {
    throw elog(21, $c, 284, 'InjectionPointAttach')("injection point data too long (maximum of %u bytes)", 1024);
  }
  // Allocate and register a new injection point.  A new point should not
  // exist.  For testing purposes this should be fine.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 51).lock, LW_EXCLUSIVE);
  max_inuse = pg_atomic_read_u32(ActiveInjectionPoints);
  free_idx = -1;
  for (let idx: number = 0; idx >>> 0 < max_inuse; idx++) {
    entry = InjectionPointEntry.at(ActiveInjectionPoints.entries, idx);
    generation = pg_atomic_read_u64(entry);
    if (generation % 2n === 0n) {
      // Found a free slot where we can add the new entry, but keep
      // going so that we will find out if the entry already exists.
      if (free_idx === -1) {
        free_idx = idx;
      }
    } else if (strcmp(entry.name, name) === 0) {
      throw elog(21, $c, 309, 'InjectionPointAttach')("injection point \"%s\" already defined", name);
    }
  }
  if (free_idx === -1) {
    if (max_inuse === MAX_INJECTION_POINTS) {
      throw elog(21, $c, 314, 'InjectionPointAttach')("too many injection points");
    }
    free_idx = max_inuse | 0;
  }
  entry = InjectionPointEntry.at(ActiveInjectionPoints.entries, free_idx);
  generation = pg_atomic_read_u64(entry);
  // Save the entry
  strlcpy(entry.name, name, 64);
  strlcpy(entry.library, library, 128);
  strlcpy(entry.function, function_, 128);
  memset(entry.private_data, 0, INJ_PRIVATE_MAXLEN);
  if (private_data !== null) {
    copyAs(entry.private_data, "mem", private_data, "any", private_data_size);
  }
  pg_write_barrier();
  pg_atomic_write_u64(entry, BigInt.asUintN(64, generation + 1n));
  if (free_idx + 1 >>> 0 > max_inuse) {
    pg_atomic_write_u32(ActiveInjectionPoints, free_idx + 1 >>> 0);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 51).lock);
}

/**
 * Detach an existing injection point.
 *
 * Returns true if the injection point was detached, false otherwise.
 */
export function InjectionPointDetach(name: Ptr): boolean {
  let found: boolean = false;
  let idx: number = 0;
  let max_inuse: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 51).lock, LW_EXCLUSIVE);
  // Find it in the shmem array, and mark the slot as unused
  max_inuse = pg_atomic_read_u32(ActiveInjectionPoints) | 0;
  for (idx = max_inuse - 1; idx >= 0; --idx) {
    const entry: InjectionPointEntry = InjectionPointEntry.at(ActiveInjectionPoints.entries, idx);
    let generation: bigint = 0n;
    generation = pg_atomic_read_u64(entry);
    if (generation % 2n === 0n) {
      continue;
    }
    // empty slot
    if (strcmp(entry.name, name) === 0) {
      found = true;
      pg_atomic_write_u64(entry, BigInt.asUintN(64, generation + 1n));
      break;
    }
  }
  // If we just removed the highest-numbered entry, update 'max_inuse'
  if (found && idx === max_inuse - 1) {
    for (; idx >= 0; --idx) {
      const entry: InjectionPointEntry = InjectionPointEntry.at(ActiveInjectionPoints.entries, idx);
      let generation: bigint = 0n;
      generation = pg_atomic_read_u64(entry);
      if (generation % 2n !== 0n) {
        break;
      }
    }
    pg_atomic_write_u32(ActiveInjectionPoints, idx + 1 >>> 0);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 51).lock);
  return found;
}

/**
 * Common workhorse of InjectionPointRun() and InjectionPointLoad()
 *
 * Checks if an injection point exists in shared memory, and update
 * the local cache entry accordingly.
 */
export function InjectionPointCacheRefresh(name: Ptr): InjectionPointCacheEntry {
  let max_inuse: number = 0;
  let namelen: number = 0;
  let cached: InjectionPointCacheEntry = null;
  // First read the number of in-use slots.  More entries can be added or
  // existing ones can be removed while we're reading them.  If the entry
  // we're looking for is concurrently added or removed, we might or might
  // not see it.  That's OK.
  max_inuse = pg_atomic_read_u32(ActiveInjectionPoints);
  if (max_inuse === 0) {
    if (InjectionPointCache) {
      hash_destroy(InjectionPointCache);
      InjectionPointCache = null;
    }
    return null;
  }
  // If we have this entry in the local cache already, check if the cached
  // entry is still valid.
  cached = injection_point_cache_get(name);
  if (cached) {
    const idx: number = cached.slot_idx;
    const entry: InjectionPointEntry = InjectionPointEntry.at(ActiveInjectionPoints.entries, idx);
    if (pg_atomic_read_u64(entry) === cached.generation) {
      // still good
      return cached;
    }
    injection_point_cache_remove(name);
    cached = null;
  }
  // Search the shared memory array.
  //
  // It's possible that the entry we're looking for is concurrently detached
  // or attached.  Or detached *and* re-attached, to the same slot or a
  // different slot.  Detach and re-attach is not an atomic operation, so
  // it's OK for us to return the old value, NULL, or the new value in such
  // cases.
  namelen = strlen(name) | 0;
  const local_copy = InjectionPointEntry.alloc();
  for (let idx: number = 0; idx >>> 0 < max_inuse; idx++) {
    const entry: InjectionPointEntry = InjectionPointEntry.at(ActiveInjectionPoints.entries, idx);
    let generation: bigint = 0n;
    // Read the generation number so that we can detect concurrent
    // modifications.  The read barrier ensures that the generation number
    // is loaded before any of the other fields.
    generation = pg_atomic_read_u64(entry);
    if (generation % 2n === 0n) {
      continue;
    }
    // empty slot
    pg_read_barrier();
    // Is this the injection point we're looking for?
    if (memcmp(entry.name, name, namelen + 1) !== 0) {
      continue;
    }
    // The entry can change at any time, if the injection point is
    // concurrently detached.  Copy it to local memory, and re-check the
    // generation.  If the generation hasn't changed, we know our local
    // copy is coherent.
    memcpy(local_copy, entry, sizeof(InjectionPointEntry));
    pg_read_barrier();
    if (pg_atomic_read_u64(entry) !== generation) {
      // The entry was concurrently detached.
      //
      // Continue the search, because if the generation number changed,
      // we cannot trust the result of the name comparison we did above.
      // It's theoretically possible that it falsely matched a mixed-up
      // state of the old and new name, if the slot was recycled with a
      // different name.
      continue;
    }
    // Success! Load it into the cache and return it
    return injection_point_cache_load(local_copy, idx, generation);
  }
  return null;
}

/**
 * Load an injection point into the local cache.
 *
 * This is useful to be able to load an injection point before running it,
 * especially if the injection point is called in a code path where memory
 * allocations cannot happen, like critical sections.
 */
export function InjectionPointLoad(name: Ptr): void {
  InjectionPointCacheRefresh(name);
}

/** Execute an injection point, if defined. */
export function InjectionPointRun(name: Ptr, arg: any): void {
  let cache_entry: InjectionPointCacheEntry = null;
  cache_entry = InjectionPointCacheRefresh(name);
  if (cache_entry) {
    cache_entry.callback(name, cache_entry.private_data, arg);
  }
}

/** Execute an injection point directly from the cache, if defined. */
export function InjectionPointCached(name: Ptr, arg: any): void {
  let cache_entry: InjectionPointCacheEntry = null;
  cache_entry = injection_point_cache_get(name);
  if (cache_entry) {
    cache_entry.callback(name, cache_entry.private_data, arg);
  }
}

/** Test if an injection point is defined. */
export function IsInjectionPointAttached(name: Ptr): boolean {
  return InjectionPointCacheRefresh(name) !== null;
}

/**
 * Retrieve a list of all the injection points currently attached.
 *
 * This list is palloc'd in the current memory context.
 */
export function InjectionPointList(): List {
  let inj_points: List = null;
  let max_inuse: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 51).lock, LW_SHARED);
  max_inuse = pg_atomic_read_u32(ActiveInjectionPoints);
  for (let idx: number = 0; idx < max_inuse; idx++) {
    let entry: InjectionPointEntry = null;
    let inj_point: InjectionPointData = null;
    let generation: bigint = 0n;
    entry = InjectionPointEntry.at(ActiveInjectionPoints.entries, idx);
    generation = pg_atomic_read_u64(entry);
    // skip free slots
    if (generation % 2n === 0n) {
      continue;
    }
    inj_point = InjectionPointData.palloc();
    inj_point.name = pstrdup(entry.name);
    inj_point.library = pstrdup(entry.library);
    inj_point.function = pstrdup(entry.function);
    inj_points = lappend(inj_points, inj_point);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 51).lock);
  return inj_points;
}
