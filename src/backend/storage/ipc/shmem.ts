// shmem.c
//   create shared memory and initialize shared memory data structures.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/ipc/shmem.c
import { shmem_slru_attach, shmem_slru_init } from '../../access/transam/slru.ts';
import { lappend, list_free_deep } from '../../nodes/list.ts';
import { shmem_hash_attach, shmem_hash_create, shmem_hash_init } from './shmem_hash.ts';
import { LWLockAcquire, LWLockInitialize, LWLockRelease } from '../lmgr/lwlock.ts';
import { cstring_to_text } from '../../utils/adt/varlena.ts';
import { errcode, errdetail, errmsg } from '../../utils/error/elog.ts';
import { InitMaterializedSRF } from '../../utils/fmgr/funcapi.ts';
import { IsUnderPostmaster } from '../../utils/init/globals.ts';
import { huge_pages_status } from '../../utils/misc/guc_tables.ts';
import { TopMemoryContext, add_size } from '../../utils/mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../../utils/sort/tuplestore.ts';
import { pg_add_size_overflow } from '../../../include/common/int.inline.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
import { PG_CACHE_LINE_SIZE } from '../../../include/pg_config_manual.ts';
import { pg_nextpower2_64 } from '../../../include/port/pg_bitutils.inline.ts';
import { LWLock, LWTRANCHE_SHMEM_INDEX, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { HUGE_PAGES_ON } from '../../../include/storage/pg_shmem.ts';
import { SHMEM_CALLBACKS_ALLOW_AFTER_STARTUP, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { SHMEM_KIND_HASH, SHMEM_KIND_SLRU, SHMEM_KIND_STRUCT } from '../../../include/storage/shmem_internal.ts';
import { _SC_PAGESIZE } from '../../../include/system.ts';
import { HASHCTL, HASH_ELEM, HASH_ENTER, HASH_ENTER_NULL, HASH_FIND, HASH_FIXED_SIZE, HASH_REMOVE, HASH_SEQ_STATUS, HASH_STRINGS } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, addrOf, alignDown, alignPtr, alignPtrDown, allocator, asView, elemAt, fillAs, getPtr, intPtr, newArray, numbers, ptrOrder, refAt, reserve, reserved, setArr, setPtr, signed64 } from '../../../runtime/c.ts';
import { BoolGetDatum, Int32GetDatum, Int64GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport, finallyError, tryStart } from '../../../runtime/error.ts';
import { HASHHDR, hash_estimate_size, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, spinOff, spinOn } from '../../../runtime/process.ts';
import { GetHugePageSize } from '../../../runtime/shmem.ts';
import { pg_numa_get_max_node, pg_numa_init, pg_numa_query_pages, sysconf } from '../../../runtime/sys.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { PGShmemHeader } from '../../../include/storage/pg_shmem.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';
import type { ShmemCallbacks } from '../../../include/storage/shmem.ts';
import type { ShmemRequestKind } from '../../../include/storage/shmem_internal.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const SHMEM_INDEX_ADDITIONAL_SIZE = 128;
export const SHMEM_INDEX_KEYSIZE = 48;

/**
 * Per-process state machine, for sanity checking that we do things in the
 * right order.
 *
 * Postmaster:
 *   INITIAL -> REQUESTING -> INITIALIZING -> DONE
 *
 * Backends in EXEC_BACKEND mode:
 *   INITIAL -> REQUESTING -> ATTACHING -> DONE
 *
 * Late request:
 *   DONE -> REQUESTING -> AFTER_STARTUP_ATTACH_OR_INIT -> DONE
 */

export type shmem_request_state = number;
export const SRS_INITIAL: number = 0;
export const SRS_REQUESTING: number = 1;
export const SRS_INITIALIZING: number = 2;
export const SRS_ATTACHING: number = 3;
export const SRS_AFTER_STARTUP_ATTACH_OR_INIT: number = 4;
export const SRS_DONE: number = 5;

/**
 * In the shmem request phase, all the shmem areas requested with the
 * ShmemRequest*() functions are accumulated in the 'pending_shmem_requests'
 * list.  The List, the ShmemRequest structs, and the 'options' are all
 * allocated in TopMemoryContext.
 */
export class ShmemRequest extends Struct {
  options: ShmemStructOpts = null;
  kind: ShmemRequestKind = 0;
  index_entry: ShmemIndexEnt = null;
  $copy(s: any): void { this.options = s.options; this.kind = s.kind; this.index_entry = s.index_entry; }
  $clear(): void { this.options = null; this.kind = 0; this.index_entry = null; }
  static at(p: ShmemRequest, i: number): ShmemRequest { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["options", 0, "ptr", 0], ["kind", 8, "e32", 0], ["index_entry", 16, "ptr", 0]];
}

/**
 * This is the first data structure stored in the shared memory segment, at
 * the offset that PGShmemHeader->content_offset points to.  Allocations by
 * ShmemAlloc() are carved out of the space after this.
 *
 * For the base pointer and the total size of the shmem segment, we rely on
 * the PGShmemHeader.
 */
export class ShmemAllocatorData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** offset to first free space from ShmemBase */
  get free_offset(): number { return this.$m.getUn64(this.$o); }
  set free_offset(v: number) { this.$m.setUn64(this.$o, v); }
  get shmem_lock(): slock_t { return this.$m.getI32(this.$o + 8); }
  set shmem_lock(v: slock_t) { this.$m.setI32(this.$o + 8, v); }
  /** location of ShmemIndex */
  get index(): HASHHDR { return getPtr(this.$m, this.$o + 16, HASHHDR) as any; }
  set index(v: HASHHDR) { setPtr(this.$m, this.$o + 16, v); }
  /** size of shmem region holding ShmemIndex */
  get index_size(): number { return this.$m.getUn64(this.$o + 24); }
  set index_size(v: number) { this.$m.setUn64(this.$o + 24, v); }
  /** protects ShmemIndex */
  get index_lock(): LWLock { return new LWLock(this.$m, this.$o + 32); }
  set index_lock(v: LWLock) { this.index_lock.$set(v); }
  static of(p: any): ShmemAllocatorData { return p === null || p.constructor === ShmemAllocatorData ? p : p.$m !== undefined ? new ShmemAllocatorData(p.$m, p.$o) : asView(ShmemAllocatorData, p); }
  static at(p: Ptr, i: number): ShmemAllocatorData { return new ShmemAllocatorData(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): ShmemAllocatorData { return new ShmemAllocatorData(p.$m, p.$o + n); }
  static alloc(n: number = 48): ShmemAllocatorData { const o = reserve(n); return new ShmemAllocatorData(reserved, o); }
  static palloc(n: number = 48): ShmemAllocatorData { const o = allocator.take(allocator.current(), n); return new ShmemAllocatorData(reserved, o); }
  static $size = 48;
}

/** this is a hash bucket in the shmem index table */
export class ShmemIndexEnt extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** string name */
  key$at(i: number): number { return this.$m.getI8(this.$o + i); }
  key$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get key(): Ptr { return new Ptr(this.$m, this.$o); }
  set key(v: Ptr) { setArr(this.key, v, 48); }
  /** location in shared mem */
  get location(): any { return getPtr(this.$m, this.$o + 48, null) as any; }
  set location(v: any) { setPtr(this.$m, this.$o + 48, v); }
  /** # bytes requested for the structure */
  get size(): number { return this.$m.getUn64(this.$o + 56); }
  set size(v: number) { this.$m.setUn64(this.$o + 56, v); }
  /** # bytes actually allocated */
  get allocated_size(): number { return this.$m.getUn64(this.$o + 64); }
  set allocated_size(v: number) { this.$m.setUn64(this.$o + 64, v); }
  /** has the init callback been run? */
  get initialized(): boolean { return this.$m.getBool(this.$o + 72); }
  set initialized(v: boolean) { this.$m.setBool(this.$o + 72, v); }
  static of(p: any): ShmemIndexEnt { return p === null || p.constructor === ShmemIndexEnt ? p : p.$m !== undefined ? new ShmemIndexEnt(p.$m, p.$o) : asView(ShmemIndexEnt, p); }
  static at(p: Ptr, i: number): ShmemIndexEnt { return new ShmemIndexEnt(p.$m, p.$o + i * 80); }
  static from(p: Ptr, n: number): ShmemIndexEnt { return new ShmemIndexEnt(p.$m, p.$o + n); }
  static alloc(n: number = 80): ShmemIndexEnt { const o = reserve(n); return new ShmemIndexEnt(reserved, o); }
  static palloc(n: number = 80): ShmemIndexEnt { const o = allocator.take(allocator.current(), n); return new ShmemIndexEnt(reserved, o); }
  static $size = 80;
}

/** For error reports. */
const $c = 'shmem.c';

// POSTGRES processes share one or more regions of shared memory.
// The shared memory is created by a postmaster and is inherited
// by each backend via fork() (or, in some ports, via other OS-specific
// methods).  The routines in this file are used for allocating and
// binding to shared memory data structures.
//
// This module provides facilities to allocate fixed-size structures in shared
// memory, for things like variables shared between all backend processes.
// Each such structure has a string name to identify it, specified when it is
// requested.  shmem_hash.c provides a shared hash table implementation on top
// of that.
//
// Shared memory areas should usually not be allocated after postmaster
// startup, although we do allow small allocations later for the benefit of
// extension modules that are loaded after startup.  Despite that allowance,
// extensions that need shared memory should be added in
// shared_preload_libraries, because the allowance is quite small and there is
// no guarantee that any memory is available after startup.
//
// Nowadays, there is also another way to allocate shared memory called
// Dynamic Shared Memory.  See dsm.c for that facility.  One big difference
// between traditional shared memory handled by shmem.c and dynamic shared
// memory is that traditional shared memory areas are mapped to the same
// address in all processes, so you can use normal pointers in shared memory
// structs.  With Dynamic Shared Memory, you must use offsets or DSA pointers
// instead.
//
// Shared memory managed by shmem.c can never be freed, once allocated.  Each
// hash table has its own free list, so hash buckets can be reused when an
// item is deleted.
//
// Usage
//
// To allocate shared memory, you need to register a set of callback functions
// which handle the lifecycle of the allocation.  In the request_fn callback,
// call ShmemRequestStruct() with the desired name and size.  When the area is
// later allocated or attached to, the global variable pointed to by the .ptr
// option is set to the shared memory location of the allocation.  The init_fn
// callback can perform additional initialization.
//
// typedef struct MyShmemData {
//   ...
// } MyShmemData;
//
// static MyShmemData *MyShmem;
//
// static void my_shmem_request(void *arg);
// static void my_shmem_init(void *arg);
//
//  const ShmemCallbacks MyShmemCallbacks = {
//   .request_fn = my_shmem_request,
//   .init_fn = my_shmem_init,
// };
//
// static void
// my_shmem_request(void *arg)
// {
//   ShmemRequestStruct(.name = "My shmem area",
//              .size = sizeof(MyShmemData),
//              .ptr = (void **) &MyShmem,
//     );
// }
//
// In builtin PostgreSQL code, add the callbacks to the list in
// src/include/storage/subsystemlist.h.  In an add-in module, you can register
// the callbacks by calling RegisterShmemCallbacks(&MyShmemCallbacks) in the
// extension's _PG_init() function.
//
// Lifecycle
//
// Initializing shared memory happens in multiple phases.  In the first phase,
// during postmaster startup, all the request_fn callbacks are called.  Only
// after all the request_fn callbacks have been called and all the shmem areas
// have been requested by the ShmemRequestStruct() calls we know how much
// shared memory we need in total.  After that, postmaster allocates global
// shared memory segment, and calls all the init_fn callbacks to initialize
// all the requested shmem areas.
//
// In standard Unix-ish environments, individual backends do not need to
// re-establish their local pointers into shared memory, because they inherit
// correct values of those variables via fork() from the postmaster.  However,
// this does not work in the EXEC_BACKEND case.  In ports using EXEC_BACKEND,
// backend startup also calls the shmem_request callbacks to re-establish the
// knowledge about each shared memory area, sets the pointer variables
// (*options->ptr), and calls the attach_fn callback, if any, for additional
// per-backend setup.
//
// Legacy ShmemInitStruct()/ShmemInitHash() functions
//
// ShmemInitStruct()/ShmemInitHash() is another way of registering shmem
// areas.  It pre-dates the ShmemRequestStruct()/ShmemRequestHash() functions,
// and should not be used in new code, but as of this writing it is still
// widely used in extensions.
//
// To allocate a shmem area with ShmemInitStruct(), you need to separately
// register the size needed for the area by calling RequestAddinShmemSpace()
// from the extension's shmem_request_hook, and allocate the area by calling
// ShmemInitStruct() from the extension's shmem_startup_hook.  There are no
// init/attach callbacks.  Instead, the caller of ShmemInitStruct() must check
// the return status of ShmemInitStruct() and initialize the struct if it was
// not previously initialized.
//
// Calling ShmemAlloc() directly
//
// There's a more low-level way of allocating shared memory too: you can call
// ShmemAlloc() directly.  It's used to implement the higher level mechanisms,
// and should generally not be called directly.
// Registered callbacks.
//
// During postmaster startup, we accumulate the callbacks from all subsystems
// in this list.
//
// This is in process private memory, although on Unix-like systems, we expect
// all the registrations to happen at postmaster startup time and be inherited
// by all the child processes via fork().
export let registered_shmem_callbacks: List = null;
export function set_registered_shmem_callbacks(v: List): List { return (registered_shmem_callbacks = v); }

// In the shmem request phase, all the shmem areas requested with the
// ShmemRequest*() functions are accumulated in the 'pending_shmem_requests'
// list.  The List, the ShmemRequest structs, and the 'options' are all
// allocated in TopMemoryContext.
// InitShmemIndexEntry() sets this pointer when the area is allocated
export let pending_shmem_requests: List = null; // List of ShmemRequests
export function set_pending_shmem_requests(v: List): List { return (pending_shmem_requests = v); }

// Per-process state machine, for sanity checking that we do things in the
// right order.
//
// Postmaster:
//   INITIAL -> REQUESTING -> INITIALIZING -> DONE
//
// Backends in EXEC_BACKEND mode:
//   INITIAL -> REQUESTING -> ATTACHING -> DONE
//
// Late request:
//   DONE -> REQUESTING -> AFTER_STARTUP_ATTACH_OR_INIT -> DONE
// Initial state
// When we start calling the shmem_request callbacks, we enter the
// SRS_REQUESTING phase.  All ShmemRequestStruct calls happen in this
// state.
// Postmaster has finished all shmem requests, and is now initializing the
// shared memory segment.  init_fn callbacks are called in this state.
// A postmaster child process is starting up.  attach_fn callbacks are
// called in this state.
// An after-startup allocation or attachment is in progress
// Normal state after shmem initialization / attachment
export let shmem_request_state: number = SRS_INITIAL;
export function set_shmem_request_state(v: number): number { return (shmem_request_state = v); }

// This is the first data structure stored in the shared memory segment, at
// the offset that PGShmemHeader->content_offset points to.  Allocations by
// ShmemAlloc() are carved out of the space after this.
//
// For the base pointer and the total size of the shmem segment, we rely on
// the PGShmemHeader.
// offset to first free space from ShmemBase
// protects 'free_offset'
// location of ShmemIndex
// size of shmem region holding ShmemIndex
// protects ShmemIndex
// shared memory global variables
export let ShmemSegHdr: PGShmemHeader = null; // shared mem segment header
export function set_ShmemSegHdr(v: PGShmemHeader): PGShmemHeader { return (ShmemSegHdr = v); }

export let ShmemBase: any = null; // start address of shared memory
export function set_ShmemBase(v: any): any { return (ShmemBase = v); }

export let ShmemEnd: any = null; // end+1 address of shared memory
export function set_ShmemEnd(v: any): any { return (ShmemEnd = v); }

export let ShmemAllocator: ShmemAllocatorData = null;
export function set_ShmemAllocator(v: ShmemAllocatorData): ShmemAllocatorData { return (ShmemAllocator = v); }

// ShmemIndex is a global directory of shmem areas, itself also stored in the
// shared memory.
export let ShmemIndex: HTAB = null;
export function set_ShmemIndex(v: HTAB): HTAB { return (ShmemIndex = v); }

// max size of data structure string name
// # of additional entries to reserve in the shmem index table, for
// allocations after postmaster startup.  (This is not a hard limit, the hash
// table can grow larger than that if there is shared memory available)
// this is a hash bucket in the shmem index table
// string name
// location in shared mem
// # bytes requested for the structure
// # bytes actually allocated
// has the init callback been run?
// To get reliable results for NUMA inquiry we need to "touch pages" once
export let firstNumaTouch: boolean = true;
export function set_firstNumaTouch(v: boolean): boolean { return (firstNumaTouch = v); }

/**
 * ShmemRequestStruct() --- request a named shared memory area
 *
 * Subsystems call this to register their shared memory needs.  This is
 * usually done early in postmaster startup, before the shared memory segment
 * has been created, so that the size can be included in the estimate for
 * total amount of shared memory needed.  We set aside a small amount of
 * memory for allocations that happen later, for the benefit of non-preloaded
 * extensions, but that should not be relied upon.
 *
 * This does not yet allocate the memory, but merely registers the need for
 * it.  The actual allocation happens later in the postmaster startup
 * sequence.
 *
 * This must be called from a shmem_request callback function, registered with
 * RegisterShmemCallbacks().  This enforces a coding pattern that works the
 * same in normal Unix systems and with EXEC_BACKEND.  On Unix systems, the
 * shmem_request callbacks are called once, early in postmaster startup, and
 * the child processes inherit the struct descriptors and any other
 * per-process state from the postmaster.  In EXEC_BACKEND mode, shmem_request
 * callbacks are *also* called in each backend, at backend startup, to
 * re-establish the struct descriptors.  By calling the same function in both
 * cases, we ensure that all the shmem areas are registered the same way in
 * all processes.
 *
 * 'options' defines the name and size of the area, and any other optional
 * features.  Leave unused options as zeros.  The options are copied to
 * longer-lived memory, so it doesn't need to live after the
 * ShmemRequestStruct() call and can point to a local variable in the calling
 * function.  The 'name' must point to a long-lived string though, only the
 * pointer to it is copied.
 */
export function ShmemRequestStructWithOpts(options: ShmemStructOpts): void {
  let options_copy: ShmemStructOpts = null;
  options_copy = new ShmemStructOpts();
  options_copy.$set(options);
  ShmemRequestInternal(options_copy, SHMEM_KIND_STRUCT);
}

/**
 * Internal workhorse of ShmemRequestStruct() and ShmemRequestHash().
 *
 * Note: Unlike in the public ShmemRequestStruct() and ShmemRequestHash()
 * functions, 'options' is *not* copied.  It must be allocated in
 * TopMemoryContext by the caller, and will be freed after the init/attach
 * callbacks have been called.  This allows ShmemRequestHash() to pass a
 * pointer to the extended ShmemHashOpts struct instead.
 */
export function ShmemRequestInternal(options: ShmemStructOpts, kind: ShmemRequestKind): void {
  let oldcontext: MemoryContextData = null;
  let request: ShmemRequest = null;
  // Check that we're in the right state
  if (shmem_request_state !== SRS_REQUESTING) {
    throw elog(21, $c, 353, 'ShmemRequestInternal')("ShmemRequestStruct can only be called from a shmem_request callback");
  }
  // Check the options
  if (options.name === null) {
    throw elog(21, $c, 357, 'ShmemRequestInternal')("shared memory request is missing 'name' option");
  }
  if (options.size === -1) {
    if (ShmemIndex === null) {
      throw elog(21, $c, 362, 'ShmemRequestInternal')("SHMEM_ATTACH_UNKNOWN_SIZE cannot be used during startup");
    }
  } else if (options.size <= 0) {
    throw elog(21, $c, 365, 'ShmemRequestInternal')("invalid size %zd for shared memory request for \"%s\"", options.size, options.name);
  }
  if (options.alignment !== 0 && pg_nextpower2_64(BigInt(options.alignment)) !== BigInt(options.alignment)) {
    throw elog(21, $c, 369, 'ShmemRequestInternal')("invalid alignment %zu for shared memory request for \"%s\"", options.alignment, options.name);
  }
  // Check that it's not already registered in this process
  {
    let existing: ShmemRequest = null;
    let existing__outerloop: ShmemRequest = intPtr(1);
    for (; existing__outerloop; existing__outerloop = null) {
      for (let existing__state = { l: pending_shmem_requests, i: 0 } as ForEachState; existing__state.l !== null && existing__state.i < existing__state.l.length && (existing = ListCell.at(existing__state.l.elements, existing__state.i).ptr_value, true); existing__state.i++) {
        if (strcmp(existing.options.name, options.name) === 0) {
          throw ereport(21, $c, 376, 'ShmemRequestInternal')(errmsg("shared memory struct \"%s\" is already registered", options.name));
        }
      }
    }
  }
  // Request looks valid, remember it
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  request = new ShmemRequest();
  request.options = options;
  request.kind = kind;
  request.index_entry = null;
  pending_shmem_requests = lappend(pending_shmem_requests, request);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * ShmemGetRequestedSize() --- estimate the total size of all registered shared
 *                              memory structures.
 *
 * This is called at postmaster startup, before the shared memory segment has
 * been created.
 */
export function ShmemGetRequestedSize(): number {
  let size: number = 0;
  // memory needed for the ShmemIndex
  size = hash_estimate_size(BigInt(list_length(pending_shmem_requests) + SHMEM_INDEX_ADDITIONAL_SIZE), ShmemIndexEnt.$size);
  size = alignDown(size + 127, 128);
  // memory needed for all the requested areas
  {
    let request: ShmemRequest = null;
    let request__outerloop: ShmemRequest = intPtr(1);
    for (; request__outerloop; request__outerloop = null) {
      for (let request__state = { l: pending_shmem_requests, i: 0 } as ForEachState; request__state.l !== null && request__state.i < request__state.l.length && (request = ListCell.at(request__state.l.elements, request__state.i).ptr_value, true); request__state.i++) {
        let alignment: number = request.options.alignment;
        // pad the start address for alignment like ShmemAllocRaw() does
        if (alignment < PG_CACHE_LINE_SIZE) {
          alignment = PG_CACHE_LINE_SIZE;
        }
        size = alignDown(size + (alignment - 1), alignment);
        size = add_size(size, request.options.size);
      }
    }
  }
  return size;
}

/**
 * ShmemInitRequested() --- allocate and initialize requested shared memory
 *                            structures.
 *
 * This is called once at postmaster startup, after the shared memory segment
 * has been created.
 */
export function ShmemInitRequested(): void {
  // should be called only by the postmaster or a standalone backend
  // Initialize the ShmemIndex entries and perform basic initialization of
  // all the requested memory areas.  There are no concurrent processes yet,
  // so no need for locking.
  {
    let request: ShmemRequest = null;
    let request__outerloop: ShmemRequest = intPtr(1);
    for (; request__outerloop; request__outerloop = null) {
      for (let request__state = { l: pending_shmem_requests, i: 0 } as ForEachState; request__state.l !== null && request__state.i < request__state.l.length && (request = ListCell.at(request__state.l.elements, request__state.i).ptr_value, true); request__state.i++) {
        InitShmemIndexEntry(request);
      }
    }
  }
  // Call the subsystem-specific init callbacks to finish initialization of
  // all the areas.
  {
    let callbacks: ShmemCallbacks = null;
    let callbacks__outerloop: ShmemCallbacks = intPtr(1);
    for (; callbacks__outerloop; callbacks__outerloop = null) {
      for (let callbacks__state = { l: registered_shmem_callbacks, i: 0 } as ForEachState; callbacks__state.l !== null && callbacks__state.i < callbacks__state.l.length && (callbacks = ListCell.at(callbacks__state.l.elements, callbacks__state.i).ptr_value, true); callbacks__state.i++) {
        if (callbacks.init_fn) {
          callbacks.init_fn(callbacks.opaque_arg);
        }
      }
    }
  }
  // Now we can mark all the areas as initialized and free the requests
  {
    let request: ShmemRequest = null;
    let request__outerloop: ShmemRequest = intPtr(1);
    for (; request__outerloop; request__outerloop = null) {
      for (let request__state = { l: pending_shmem_requests, i: 0 } as ForEachState; request__state.l !== null && request__state.i < request__state.l.length && (request = ListCell.at(request__state.l.elements, request__state.i).ptr_value, true); request__state.i++) {
        request.index_entry.initialized = true;
        pfree(request.options);
      }
    }
  }
  list_free_deep(pending_shmem_requests);
  pending_shmem_requests = null;
  shmem_request_state = SRS_DONE;
}

/**
 * Re-establish process private state related to shmem areas.
 *
 * This is called at backend startup in EXEC_BACKEND mode, in every backend.
 */
export function ShmemAttachRequested(): void {
  let lc: ListCell = null;
  // Must be initializing a (non-standalone) backend
  shmem_request_state = SRS_ATTACHING;
  LWLockAcquire(ShmemAllocator.index_lock, LW_SHARED);
  // Attach to all the requested memory areas.
  {
    let request: ShmemRequest = null;
    let request__outerloop: ShmemRequest = intPtr(1);
    for (; request__outerloop; request__outerloop = null) {
      for (let request__state = { l: pending_shmem_requests, i: 0 } as ForEachState; request__state.l !== null && request__state.i < request__state.l.length && (request = ListCell.at(request__state.l.elements, request__state.i).ptr_value, true); request__state.i++) {
        AttachShmemIndexEntry(request, false);
        pfree(request.options);
      }
    }
  }
  list_free_deep(pending_shmem_requests);
  pending_shmem_requests = null;
  // Call attach callbacks
  for (let lc__state = { l: registered_shmem_callbacks, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const callbacks: ShmemCallbacks = lc.ptr_value;
    if (callbacks.attach_fn) {
      callbacks.attach_fn(callbacks.opaque_arg);
    }
  }
  LWLockRelease(ShmemAllocator.index_lock);
  shmem_request_state = SRS_DONE;
}

/**
 * Insert requested shmem area into the shared memory index and initialize it.
 *
 * Note that this only does performs basic initialization depending on
 * ShmemRequestKind, like setting the global pointer variable to the area for
 * SHMEM_KIND_STRUCT or setting up the backend-private HTAB control struct.
 * This does *not* call the subsystem-specific init callbacks.  That's done
 * later after all the shmem areas have been initialized or attached to.
 */
export function InitShmemIndexEntry(request: ShmemRequest): void {
  const name: Ptr = request.options.name;
  let index_entry: ShmemIndexEnt = null;
  const found = [false];
  const allocated_size = [0];
  let structPtr: any = null;
  // Size must be known at this point.
  // look it up in the shmem index
  index_entry = ShmemIndexEnt.of(hash_search(ShmemIndex, name, HASH_ENTER_NULL, found));
  if (found[0]) {
    throw elog(21, $c, 540, 'InitShmemIndexEntry')("shared memory struct \"%s\" is already initialized", name);
  }
  if (index_entry === null) {
    // tried to add it to the hash table, but there was no space
    throw ereport(21, $c, 544, 'InitShmemIndexEntry')(errcode(8389), errmsg("could not create ShmemIndex entry for data structure \"%s\"", name));
  }
  // We inserted the entry to the shared memory index.  Allocate requested
  // amount of shared memory for it, and initialize the index entry.
  structPtr = ShmemAllocRaw(request.options.size, request.options.alignment, allocated_size);
  if (structPtr === null) {
    // out of memory; remove the failed ShmemIndex entry
    hash_search(ShmemIndex, name, HASH_REMOVE, null);
    throw ereport(21, $c, 561, 'InitShmemIndexEntry')(errcode(8389), errmsg("not enough shared memory for data structure \"%s\" (%zd bytes requested)", name, request.options.size));
  }
  index_entry.size = request.options.size;
  index_entry.allocated_size = allocated_size[0];
  index_entry.location = structPtr;
  // The area is considered fully initialized only after the subsystem's
  // init callback has been called.  For now, perform only basic
  // initialization based on the kind of shmem area it is.
  index_entry.initialized = false;
  switch (request.kind) {
    case SHMEM_KIND_STRUCT:
      if (request.options.ptr) {
        request.options.ptr[0] = index_entry.location;
      }
      break;
    case SHMEM_KIND_HASH:
      shmem_hash_init(structPtr, request.options);
      break;
    case SHMEM_KIND_SLRU:
      shmem_slru_init(structPtr, request.options);
      break;
  }
  // return the pointer to the entry to the caller
  request.index_entry = index_entry;
}

/**
 * Look up a named shmem area in the shared memory index and attach to it.
 *
 * Note that this only performs the basic attachment actions depending on
 * ShmemRequestKind, like setting the global pointer variable to the area for
 * SHMEM_KIND_STRUCT or setting up the backend-private HTAB control struct.
 * This does *not* call the subsystem-specific attach callbacks.  That's done
 * later after all the shmem areas have been initialized or attached to.
 */
export function AttachShmemIndexEntry(request: ShmemRequest, missing_ok: boolean): boolean {
  const name: Ptr = request.options.name;
  let index_entry: ShmemIndexEnt = null;
  // Look it up in the shmem index
  index_entry = ShmemIndexEnt.of(hash_search(ShmemIndex, name, HASH_FIND, null));
  if (index_entry === null) {
    if (!missing_ok) {
      throw ereport(21, $c, 616, 'AttachShmemIndexEntry')(errmsg("could not find ShmemIndex entry for data structure \"%s\"", request.options.name));
    }
    return false;
  }
  // If it was previously allocated but not fully initialized, error out.
  // There is currently no way of retrying or cleaning up an uninitialized
  // entry, it just lingers until the server is shut down.  But this can
  // only happen when allocating areas after postmaster startup, and it's
  // unlikely that you could successfully retry anyway.  The most likely
  // reason for failed initialization is that you are out of shared memory
  // and retrying won't help with that.
  if (!index_entry.initialized) {
    throw ereport(21, $c, 632, 'AttachShmemIndexEntry')(errmsg("cannot attach to shared memory struct \"%s\" because it was not fully initialized", request.options.name));
  }
  // Check that the size in the index matches the request
  if (index_entry.size !== request.options.size && request.options.size !== -1) {
    throw ereport(21, $c, 640, 'AttachShmemIndexEntry')(errmsg("shared memory struct \"%s\" was created with different size: existing %zu, requested %zd", name, index_entry.size, request.options.size));
  }
  // Re-establish the caller's pointer variable, or do other actions to
  // attach depending on the kind of shmem area it is.
  switch (request.kind) {
    case SHMEM_KIND_STRUCT:
      if (request.options.ptr) {
        request.options.ptr[0] = index_entry.location;
      }
      break;
    case SHMEM_KIND_HASH:
      shmem_hash_attach(index_entry.location, request.options);
      break;
    case SHMEM_KIND_SLRU:
      shmem_slru_attach(index_entry.location, request.options);
      break;
  }
  request.index_entry = index_entry;
  return true;
}

/**
 * InitShmemAllocator() --- set up basic pointers to shared memory.
 *
 * Called at postmaster or stand-alone backend startup, to initialize the
 * allocator's data structure in the shared memory segment.  In EXEC_BACKEND,
 * this is also called at backend startup, to set up pointers to the
 * already-initialized data structure.
 */
export function InitShmemAllocator(seghdr: PGShmemHeader): void {
  let offset: number = 0;
  let hash_nelems: bigint = 0n;
  let hash_flags: number = 0;
  if (IsUnderPostmaster) {
  } else {
    shmem_request_state = SRS_INITIALIZING;
  }
  // We assume the pointer and offset are MAXALIGN.  Not a hard requirement,
  // but it's true today and keeps the math below simpler.
  // Allocations after this point should go through ShmemAlloc, which
  // expects to allocate everything on cache line boundaries.  Make sure the
  // first allocation begins on a cache line boundary.
  offset = alignDown(seghdr.content_offset + ShmemAllocatorData.$size + 127, 128);
  if (offset > seghdr.totalsize) {
    throw ereport(21, $c, 714, 'InitShmemAllocator')(errcode(8389), errmsg("out of shared memory (%zu bytes requested)", offset));
  }
  // In postmaster or stand-alone backend, initialize the shared memory
  // allocator so that we can allocate shared memory for ShmemIndex using
  // ShmemAlloc().  In a regular backend just set up the pointers required
  // by ShmemAlloc().
  ShmemAllocator = ShmemAllocatorData.from(seghdr, seghdr.content_offset);
  if (!IsUnderPostmaster) {
    SpinLockInit(refAt(ShmemAllocator, 8, "i32"));
    ShmemAllocator.free_offset = offset;
    LWLockInitialize(ShmemAllocator.index_lock, LWTRANCHE_SHMEM_INDEX);
  }
  ShmemSegHdr = seghdr;
  ShmemBase = seghdr;
  ShmemEnd = ShmemBase.$add(seghdr.totalsize);
  // Create (or attach to) the shared memory index of shmem areas.
  //
  // This is the same initialization as ShmemInitHash() does, but we cannot
  // use ShmemInitHash() here because it relies on ShmemIndex being already
  // initialized.
  hash_nelems = BigInt(list_length(pending_shmem_requests) + SHMEM_INDEX_ADDITIONAL_SIZE);
  const info = new HASHCTL();
  info.keysize = SHMEM_INDEX_KEYSIZE;
  info.entrysize = ShmemIndexEnt.$size, info.$entry = ShmemIndexEnt;
  hash_flags = HASH_ELEM | HASH_STRINGS | HASH_FIXED_SIZE;
  if (!IsUnderPostmaster) {
    ShmemAllocator.index_size = hash_estimate_size(hash_nelems, info.entrysize);
    ShmemAllocator.index = ShmemAlloc(ShmemAllocator.index_size);
  }
  ShmemIndex = shmem_hash_create(ShmemAllocator.index, ShmemAllocator.index_size, IsUnderPostmaster, $("ShmemIndex"), hash_nelems, info, hash_flags);
  // Add an entry for ShmemIndex itself into ShmemIndex, so that it's
  // visible in the pg_shmem_allocations view
  if (!IsUnderPostmaster) {
    const found = [false];
    const result: ShmemIndexEnt = ShmemIndexEnt.of(hash_search(ShmemIndex, $("ShmemIndex"), HASH_ENTER, found));
    result.size = ShmemAllocator.index_size;
    result.allocated_size = ShmemAllocator.index_size;
    result.location = ShmemAllocator.index;
    result.initialized = true;
  }
}

/** Reset state on postmaster crash restart. */
export function ResetShmemAllocator(): void {
  ShmemAllocator = null;
  ShmemIndex = null;
  shmem_request_state = SRS_INITIAL;
  pending_shmem_requests = null;
  // Note that we don't clear the registered callbacks.  We will need to
  // call them again as we restart
}

/**
 * ShmemAlloc -- allocate max-aligned chunk from shared memory
 *
 * Throws error if request cannot be satisfied.
 *
 * Assumes ShmemSegHdr is initialized.
 */
export function ShmemAlloc(size: number): any {
  let newSpace: any = null;
  const allocated_size = [0];
  newSpace = ShmemAllocRaw(size, 0, allocated_size);
  if (newSpace === null) {
    throw ereport(21, $c, 814, 'ShmemAlloc')(errcode(8389), errmsg("out of shared memory (%zu bytes requested)", size));
  }
  return newSpace;
}

/**
 * ShmemAllocNoError -- allocate max-aligned chunk from shared memory
 *
 * As ShmemAlloc, but returns NULL if out of space, rather than erroring.
 */
export function ShmemAllocNoError(size: number): any {
  const allocated_size = [0];
  return ShmemAllocRaw(size, 0, allocated_size);
}

/**
 * ShmemAllocRaw -- allocate align chunk and return allocated size
 *
 * Also sets *allocated_size to the number of bytes allocated, which will
 * be equal to the number requested plus any padding we choose to add.
 *
 * Returns NULL in case space can not be allocated.
 */
export function ShmemAllocRaw(size: number, alignment: number, allocated_size: Arr<number>): any {
  let rawStart: number = 0;
  let newStart: number = 0;
  const newFree = [0];
  let newSpace: any = null;
  // Ensure all space is adequately aligned.  We used to only MAXALIGN this
  // space but experience has proved that on modern systems that is not good
  // enough.  Many parts of the system are very sensitive to critical data
  // structures getting split across cache line boundaries.  To avoid that,
  // attempt to align the beginning of the allocation to a cache line
  // boundary.  The calling code will still need to be careful about how it
  // uses the allocated space - e.g. by padding each element in an array of
  // structures out to a power-of-two size - but without this, even that
  // won't be sufficient.
  if (alignment < PG_CACHE_LINE_SIZE) {
    alignment = PG_CACHE_LINE_SIZE;
  }
  spinOn(ShmemAllocator.$m, ShmemAllocator.$o + 8);
  rawStart = ShmemAllocator.free_offset;
  newStart = alignDown(rawStart + (alignment - 1), alignment);
  // newFree = newStart + size, which is the start of the remaining space
  // after the allocation.  If it exceeds the shmem segment size, we don't
  // have enough space available.
  if (!pg_add_size_overflow(newStart, size, newFree) && newFree[0] <= ShmemSegHdr.totalsize) {
    newSpace = ShmemBase.$add(newStart);
    ShmemAllocator.free_offset = newFree[0];
  } else {
    newSpace = null;
  }
  spinOff(ShmemAllocator.$m, ShmemAllocator.$o + 8);
  // note this assert is okay with newSpace == NULL
  allocated_size[0] = newFree[0] - rawStart;
  return newSpace;
}

/**
 * ShmemAddrIsValid -- test if an address refers to shared memory
 *
 * Returns true if the pointer points within the shared memory segment.
 */
export function ShmemAddrIsValid(addr: any): boolean {
  return ptrOrder(addr, ShmemBase) >= 0 && ptrOrder(addr, ShmemEnd) < 0;
}

/**
 * Register callbacks that define a shared memory area (or multiple areas).
 *
 * The system will call the callbacks at different stages of postmaster or
 * backend startup, to allocate and initialize the area.
 *
 * This is normally called early during postmaster startup, but if the
 * SHMEM_CALLBACKS_ALLOW_AFTER_STARTUP is set, this can also be used after
 * startup, although after startup there's no guarantee that there's enough
 * shared memory available.  When called after startup, this immediately calls
 * the right callbacks depending on whether another backend had already
 * initialized the area.
 *
 * Note: In EXEC_BACKEND mode, this needs to be called in every backend
 * process.  That's needed because we cannot pass down the callback function
 * pointers from the postmaster process, because different processes may have
 * loaded libraries to different addresses.
 */
export function RegisterShmemCallbacks(callbacks: ShmemCallbacks): void {
  if (shmem_request_state === SRS_DONE) {
    // After-startup initialization or attachment.  Call the appropriate
    // callbacks immediately.
    //
    // This is not allowed from the postmaster, because the postmaster
    // cannot acquire locks.
    if ((callbacks.flags & SHMEM_CALLBACKS_ALLOW_AFTER_STARTUP) === 0) {
      throw elog(21, $c, 936, 'RegisterShmemCallbacks')("cannot request shared memory at this time");
    }
    CallShmemCallbacksAfterStartup(callbacks);
  } else if (shmem_request_state === SRS_INITIAL) {
    // Remember the callbacks for later
    registered_shmem_callbacks = lappend(registered_shmem_callbacks, callbacks);
  } else {
    throw elog(21, $c, 948, 'RegisterShmemCallbacks')("cannot request shared memory at this time");
  }
}

/** Register a shmem area (or multiple areas) after startup. */
export function CallShmemCallbacksAfterStartup(callbacks: ShmemCallbacks): void {
  const $ctx1 = tryStart();
  try {
    {
      shmem_request_state = SRS_REQUESTING;
      // Call the request callback first.  The callback makes
      // ShmemRequest*() calls for each shmem area, adding them to
      // pending_shmem_requests.
      if (callbacks.request_fn) {
        callbacks.request_fn(callbacks.opaque_arg);
      }
      // Process all the requests
      shmem_request_state = SRS_AFTER_STARTUP_ATTACH_OR_INIT;
      if (pending_shmem_requests !== null) {
        ProcessShmemRequestsAfterStartup(callbacks);
      }
    }
  } finally {
    finallyError($ctx1);
    {
      {
        let request: ShmemRequest = null;
        let request__outerloop: ShmemRequest = intPtr(1);
        for (; request__outerloop; request__outerloop = null) {
          for (let request__state = { l: pending_shmem_requests, i: 0 } as ForEachState; request__state.l !== null && request__state.i < request__state.l.length && (request = ListCell.at(request__state.l.elements, request__state.i).ptr_value, true); request__state.i++) {
            pfree(request.options);
          }
        }
      }
      list_free_deep(pending_shmem_requests);
      pending_shmem_requests = null;
      shmem_request_state = SRS_DONE;
    }
  }
}

export function ProcessShmemRequestsAfterStartup(callbacks: ShmemCallbacks): void {
  let found_any: boolean = false;
  let notfound_any: boolean = false;
  // There should be some requests to process
  // Caller manages the global state variable
  // Hold ShmemIndexLock while we allocate all the shmem entries and run all
  // the initializers.
  LWLockAcquire(ShmemAllocator.index_lock, LW_EXCLUSIVE);
  // Check if the requested shared memory areas have already been
  // initialized.  We assume all the areas requested by the request callback
  // to form a coherent unit such that they're all already initialized or
  // none.  Otherwise it would be ambiguous which callback, init or attach,
  // to callback afterwards.
  found_any = notfound_any = false;
  {
    let request: ShmemRequest = null;
    let request__outerloop: ShmemRequest = intPtr(1);
    for (; request__outerloop; request__outerloop = null) {
      for (let request__state = { l: pending_shmem_requests, i: 0 } as ForEachState; request__state.l !== null && request__state.i < request__state.l.length && (request = ListCell.at(request__state.l.elements, request__state.i).ptr_value, true); request__state.i++) {
        let index_entry: ShmemIndexEnt = null;
        index_entry = ShmemIndexEnt.of(hash_search(ShmemIndex, request.options.name, HASH_FIND, null));
        if (index_entry) {
          // Check for a half-initialized area.  (See also similar check in
          // AttachShmemIndexEntry())
          if (!index_entry.initialized) {
            throw ereport(21, $c, 1028, 'ProcessShmemRequestsAfterStartup')(errmsg("cannot attach to shared memory struct \"%s\" because it was not fully initialized", request.options.name));
          }
          found_any = true;
        } else {
          if (request.options.size === -1) {
            throw ereport(21, $c, 1036, 'ProcessShmemRequestsAfterStartup')(errmsg("cannot attach to shared memory struct \"%s\" because it does not exist", request.options.name), errdetail("SHMEM_ATTACH_UNKNOWN_SIZE can only be used to attach to an existing shared memory structure."));
          }
          notfound_any = true;
        }
      }
    }
  }
  if (found_any && notfound_any) {
    throw elog(21, $c, 1044, 'ProcessShmemRequestsAfterStartup')("some of the requested shmem areas have already been initialized");
  }
  // Allocate or attach all the shmem areas requested by the request_fn
  // callback.
  {
    let request: ShmemRequest = null;
    let request__outerloop: ShmemRequest = intPtr(1);
    for (; request__outerloop; request__outerloop = null) {
      for (let request__state = { l: pending_shmem_requests, i: 0 } as ForEachState; request__state.l !== null && request__state.i < request__state.l.length && (request = ListCell.at(request__state.l.elements, request__state.i).ptr_value, true); request__state.i++) {
        if (found_any) {
          AttachShmemIndexEntry(request, false);
        } else {
          InitShmemIndexEntry(request);
        }
      }
    }
  }
  // Finish by calling the appropriate subsystem-specific callback
  if (found_any) {
    if (callbacks.attach_fn) {
      callbacks.attach_fn(callbacks.opaque_arg);
    }
  } else {
    if (callbacks.init_fn) {
      callbacks.init_fn(callbacks.opaque_arg);
    }
  }
  {
    let request: ShmemRequest = null;
    let request__outerloop: ShmemRequest = intPtr(1);
    for (; request__outerloop; request__outerloop = null) {
      for (let request__state = { l: pending_shmem_requests, i: 0 } as ForEachState; request__state.l !== null && request__state.i < request__state.l.length && (request = ListCell.at(request__state.l.elements, request__state.i).ptr_value, true); request__state.i++) {
        request.index_entry.initialized = true;
      }
    }
  }
  LWLockRelease(ShmemAllocator.index_lock);
}

/** Call all shmem request callbacks. */
export function ShmemCallRequestCallbacks(): void {
  let lc: ListCell = null;
  shmem_request_state = SRS_REQUESTING;
  for (let lc__state = { l: registered_shmem_callbacks, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const callbacks: ShmemCallbacks = lc.ptr_value;
    if (callbacks.request_fn) {
      callbacks.request_fn(callbacks.opaque_arg);
    }
  }
}

/**
 * ShmemInitStruct -- Create/attach to a structure in shared memory.
 *
 *   This is called during initialization to find or allocate
 *   a data structure in shared memory.  If no other process
 *   has created the structure, this routine allocates space
 *   for it.  If it exists already, a pointer to the existing
 *   structure is returned.
 *
 * Returns: pointer to the object.  *foundPtr is set true if the object was
 *   already in the shmem index (hence, already initialized).
 *
 * Note: This is a legacy interface, kept for backwards compatibility with
 * extensions.  Use ShmemRequestStruct() in new code!
 */
export function ShmemInitStruct(name: Ptr, size: number, foundPtr: Arr<boolean>): any {
  const ptr = [null] as Arr<any>;
  const options = new ShmemStructOpts();
  options.name = name;
  options.size = signed64(size);
  options.ptr = ptr;
  const request = new ShmemRequest();
  request.options = options;
  request.kind = SHMEM_KIND_STRUCT;
  LWLockAcquire(ShmemAllocator.index_lock, LW_EXCLUSIVE);
  // Look up the existing entry if any
  foundPtr[0] = AttachShmemIndexEntry(request, true);
  // Initialize it if not found
  if (!foundPtr[0]) {
    InitShmemIndexEntry(request);
    // no additional initialization needed
    request.index_entry.initialized = true;
  }
  LWLockRelease(ShmemAllocator.index_lock);
  return ptr[0];
}

/** SQL SRF showing allocated shared memory */
export function pg_get_shmem_allocations(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let ent: ShmemIndexEnt = null;
  let named_allocated: number = 0;
  InitMaterializedSRF(fcinfo, 0);
  LWLockAcquire(ShmemAllocator.index_lock, LW_SHARED);
  const hstat = new HASH_SEQ_STATUS();
  hash_seq_init(hstat, ShmemIndex);
  const nulls = newArray(4, false);
  // output all allocated entries
  fillAs(nulls, "bool", 0, 4);
  const values = newArray<Datum>(4, 0);
  while ((ent = ShmemIndexEnt.of(hash_seq_search(hstat))) !== null) {
    values[0] = cstring_to_text(ent.key) ?? 0;
    values[1] = Int64GetDatum(BigInt(ent.location.$o - ShmemSegHdr.$o));
    values[2] = Int64GetDatum(BigInt(ent.size));
    values[3] = Int64GetDatum(BigInt(ent.allocated_size));
    named_allocated += ent.allocated_size;
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  // output shared memory allocated but not counted via the shmem index
  values[0] = cstring_to_text($("<anonymous>")) ?? 0;
  nulls[1] = true;
  values[2] = Int64GetDatum(BigInt(ShmemAllocator.free_offset - named_allocated));
  values[3] = values[2];
  tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  // output as-of-yet unused shared memory
  nulls[0] = true;
  values[1] = Int64GetDatum(BigInt(ShmemAllocator.free_offset));
  nulls[1] = false;
  values[2] = Int64GetDatum(BigInt(ShmemSegHdr.totalsize - ShmemAllocator.free_offset));
  values[3] = values[2];
  tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  LWLockRelease(ShmemAllocator.index_lock);
  return 0;
}

/**
 * SQL SRF showing NUMA memory nodes for allocated shared memory
 *
 * Compared to pg_get_shmem_allocations(), this function does not return
 * information about shared anonymous allocations and unused shared memory.
 */
export function pg_get_shmem_allocations_numa(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let ent: ShmemIndexEnt = null;
  let os_page_size: number = 0;
  let page_ptrs: Arr<any> = null;
  let pages_status: Arr<number> = null;
  let shm_total_page_count: bigint = 0n;
  let shm_ent_page_count: bigint = 0n;
  let max_nodes: bigint = 0n;
  let nodes: Arr<number> = null;
  if (pg_numa_init() === -1) {
    throw elog(21, $c, 1223, 'pg_get_shmem_allocations_numa')("libnuma initialization failed or NUMA is not supported on this platform");
  }
  InitMaterializedSRF(fcinfo, 0);
  max_nodes = BigInt.asUintN(64, BigInt(pg_numa_get_max_node()));
  nodes = newArray(Number(BigInt.asUintN(64, max_nodes + 2n)), 0);
  // Shared memory allocations can vary in size and may not align with OS
  // memory page boundaries, while NUMA queries work on pages.
  //
  // To correctly map each allocation to NUMA nodes, we need to: 1.
  // Determine the OS memory page size. 2. Align each allocation's start/end
  // addresses to page boundaries. 3. Query NUMA node information for all
  // pages spanning the allocation.
  os_page_size = pg_get_shmem_pagesize();
  // Allocate memory for page pointers and status based on total shared
  // memory size. This simplified approach allocates enough space for all
  // pages in shared memory rather than calculating the exact requirements
  // for each segment.
  //
  // Add 1, because we don't know how exactly the segments align to OS
  // pages, so the allocation might use one more memory page. In practice
  // this is not very likely, and moreover we have more entries, each of
  // them using only fraction of the total pages.
  shm_total_page_count = BigInt(Math.trunc(ShmemSegHdr.totalsize / os_page_size) + 1);
  page_ptrs = newArray(Number(shm_total_page_count), null);
  pages_status = numbers(Int32Array, Number(shm_total_page_count));
  if (firstNumaTouch) {
    elog(14, $c, 1257, 'pg_get_shmem_allocations_numa')?.("NUMA: page-faulting shared memory segments for proper NUMA readouts");
  }
  LWLockAcquire(ShmemAllocator.index_lock, LW_SHARED);
  const hstat = new HASH_SEQ_STATUS();
  hash_seq_init(hstat, ShmemIndex);
  const nulls = newArray(3, false);
  const values = newArray<Datum>(3, 0);
  // output all allocated entries
  while ((ent = ShmemIndexEnt.of(hash_seq_search(hstat))) !== null) {
    let i: number = 0;
    let startptr: Ptr = null;
    let endptr: Ptr = null;
    let total_len: number = 0;
    // Calculate the range of OS pages used by this segment. The segment
    // may start / end half-way through a page, we want to count these
    // pages too. So we align the start/end pointers down/up, and then
    // calculate the number of pages from that.
    startptr = alignPtrDown(ent.location, os_page_size);
    endptr = alignPtr(ent.location.$add(ent.allocated_size), os_page_size);
    total_len = endptr.$o - startptr.$o;
    shm_ent_page_count = BigInt(Math.trunc(total_len / os_page_size));
    // If we ever get 0xff (-1) back from kernel inquiry, then we probably
    // have a bug in mapping buffers to OS pages.
    fillAs(pages_status, "i32", 0xff, Number(BigInt.asUintN(64, 4n * shm_ent_page_count)));
    // Setup page_ptrs[] with pointers to all OS pages for this segment,
    // and get the NUMA status using pg_numa_query_pages.
    //
    // In order to get reliable results we also need to touch memory
    // pages, so that inquiry about NUMA memory node doesn't return -2
    // (ENOENT, which indicates unmapped/unallocated pages).
    for (i = 0; BigInt.asUintN(64, BigInt(i)) < shm_ent_page_count; i++) {
      page_ptrs[i] = startptr.$add(i * os_page_size);
      if (firstNumaTouch) {
      }
      CHECK_FOR_INTERRUPTS();
    }
    if (pg_numa_query_pages(0, Number(shm_ent_page_count), page_ptrs, pages_status) === -1) {
      throw elog(21, $c, 1309, 'pg_get_shmem_allocations_numa')("failed NUMA pages inquiry status: %m");
    }
    // Count number of NUMA nodes used for this shared memory entry
    fillAs(nodes, "un64", 0, Number(BigInt.asUintN(64, 8n * BigInt.asUintN(64, max_nodes + 2n))));
    for (i = 0; BigInt.asUintN(64, BigInt(i)) < shm_ent_page_count; i++) {
      const s: number = pages_status[i];
      // Ensure we are adding only valid index to the array
      if (s >= 0 && BigInt.asUintN(64, BigInt(s)) <= max_nodes) {
        // valid NUMA node
        nodes[s]++;
        continue;
      } else if (s === -2) {
        // -2 means ENOENT (e.g. page was moved to swap)
        nodes[Number(BigInt.asUintN(64, max_nodes + 1n))]++;
        continue;
      }
      throw elog(21, $c, 1332, 'pg_get_shmem_allocations_numa')("invalid NUMA node id outside of allowed range [0, %lu]: %d", max_nodes, s);
    }
    // no NULLs for regular nodes
    fillAs(nulls, "bool", 0, 3);
    // Add one entry for each NUMA node, including those without allocated
    // memory for this segment.
    for (i = 0; BigInt.asUintN(64, BigInt(i)) <= max_nodes; i++) {
      values[0] = cstring_to_text(ent.key) ?? 0;
      values[1] = Int32GetDatum(i);
      values[2] = Int64GetDatum(BigInt(nodes[i] * os_page_size));
      tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
    }
    // The last entry is used for pages without a NUMA node.
    nulls[1] = true;
    values[0] = cstring_to_text(ent.key) ?? 0;
    values[2] = Int64GetDatum(BigInt(nodes[Number(BigInt.asUintN(64, max_nodes + 1n))] * os_page_size));
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  LWLockRelease(ShmemAllocator.index_lock);
  firstNumaTouch = false;
  return 0;
}

/**
 * Determine the memory page size used for the shared memory segment.
 *
 * If the shared segment was allocated using huge pages, returns the size of
 * a huge page. Otherwise returns the size of regular memory page.
 *
 * This should be used only after shared memory has been initialized.
 */
export function pg_get_shmem_pagesize(): number {
  const os_page_size = [0];
  os_page_size[0] = sysconf(_SC_PAGESIZE);
  if (huge_pages_status === HUGE_PAGES_ON) {
    GetHugePageSize(os_page_size, null);
  }
  return os_page_size[0];
}

export function pg_numa_available(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(pg_numa_init() !== -1);
}
