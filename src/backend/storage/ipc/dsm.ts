// dsm.c
//   manage dynamic shared memory segments
//
// This file provides a set of services to make programming with dynamic
// shared memory segments more convenient.  Unlike the low-level
// facilities provided by dsm_impl.h and dsm_impl.c, mappings and segments
// created using this module will be cleaned up automatically.  Mappings
// will be removed when the resource owner under which they were created
// is cleaned up, unless dsm_pin_mapping() is used, in which case they
// have session lifespan.  Segments will be removed when there are no
// remaining mappings, or at postmaster shutdown in any case.  After a
// hard postmaster crash, remaining segments will be removed, if they
// still exist, at the next postmaster startup.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/ipc/dsm.c
import { AllocateDir, FreeDir, ReadDir } from '../file/fd.ts';
import { dynamic_shared_memory_type, min_dynamic_shared_memory } from './dsm_impl.ts';
import { on_shmem_exit } from './ipc.ts';
import { ShmemRequestStructWithOpts } from './shmem.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../lmgr/lwlock.ts';
import { errcode, errcode_for_file_access, errmsg } from '../../utils/error/elog.ts';
import { InterruptHoldoffCount, IsUnderPostmaster, MaxBackends, set_InterruptHoldoffCount } from '../../utils/init/globals.ts';
import { FreePageManagerGet, FreePageManagerInitialize, FreePageManagerPut } from '../../utils/mmgr/freepage.ts';
import { TopMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner, ResourceOwnerEnlarge, ResourceOwnerForget, ResourceOwnerRemember } from '../../utils/resowner/resowner.ts';
import { pg_global_prng_state, pg_prng_uint32 } from '../../../common/pg_prng.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { dlist_head, dlist_iter, dlist_node, slist_head, slist_mutable_iter, slist_node } from '../../../include/lib/ilist.ts';
import { dlist_delete, dlist_head_node, dlist_is_empty, dlist_push_head, slist_delete_current, slist_init, slist_is_empty, slist_pop_head_node, slist_push_head } from '../../../include/lib/ilist.inline.ts';
import { pg_leftmost_one_pos32 } from '../../../include/port/pg_bitutils.inline.ts';
import { DSM_CREATE_NULL_IF_MAXSEGMENTS } from '../../../include/storage/dsm.ts';
import { DSM_HANDLE_INVALID, DSM_IMPL_MMAP, DSM_OP_ATTACH, DSM_OP_CREATE, DSM_OP_DESTROY, DSM_OP_DETACH } from '../../../include/storage/dsm_impl.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../../include/storage/lwlock.ts';
import { PGShmemHeader } from '../../../include/storage/pg_shmem.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { DEBUG1, ERROR, LOG, WARNING } from '../../../include/utils/elog.ts';
import { FPM_PAGE_SIZE, FreePageManager } from '../../../include/utils/freepage.ts';
import { RELEASE_PRIO_DSMS, RESOURCE_RELEASE_BEFORE_LOCKS, ResourceOwnerDesc } from '../../../include/utils/resowner.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocator, asView, containerOf, elemAt, fieldBox, fill, getPtr, globalRef, newBytes, owned, refAt, reserve, reserved, samePtr, setArr, setPtr, signed64, struct } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { unlink } from '../../../runtime/io.ts';
import { strlen, strncmp } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { dsm_impl_op, dsm_impl_pin_segment, dsm_impl_unpin_segment } from '../../../runtime/shmem.ts';
import type { on_dsm_detach_callback } from '../../../include/storage/dsm.ts';
import type { dsm_handle } from '../../../include/storage/dsm_impl.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

export const PG_DYNSHMEM_FIXED_SLOTS = 64;
export const PG_DYNSHMEM_SLOTS_PER_BACKEND = 5;
export const PG_DYNSHMEM_CONTROL_MAGIC = 2588949810;
export const INVALID_CONTROL_SLOT = 4294967295;

/** Backend-local tracking for on-detach callbacks. */
export class dsm_segment_detach_callback extends Struct {
  function: on_dsm_detach_callback = null;
  arg: Datum = 0;
  node: slist_node = owned(new slist_node(), this);
  $copy(s: any): void { this.function = s.function; this.arg = s.arg; this.node.$set(s.node); }
  $clear(): void { this.function = null; this.arg = 0; this.node.$zero(); }
  static at(p: dsm_segment_detach_callback, i: number): dsm_segment_detach_callback { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["function", 0, "ptr", 0], ["arg", 8, "datum", 0], ["node", 16, "obj", 0, () => slist_node]];
}

/** Backend-local state for a dynamic shared memory segment. */
export class dsm_segment extends Struct {
  /** List link in dsm_segment_list. */
  node: dlist_node = owned(new dlist_node(), this);
  /** Resource owner. */
  resowner: ResourceOwnerData = null;
  /** Segment name. */
  handle: dsm_handle = 0;
  /** Slot in control segment. */
  control_slot: number = 0;
  /** Implementation-specific private data. */
  impl_private$v: any = null;
  impl_private$p: Arr<any> = null;
  get impl_private(): any { const p = this.impl_private$p; return p === null ? this.impl_private$v : p[0]; }
  set impl_private(v: any) { const p = this.impl_private$p; if (p === null) this.impl_private$v = v; else p[0] = v; }
  get impl_private$(): Arr<any> { return (this.impl_private$p ??= fieldBox(this.impl_private$v, "ptr")); }
  /** Mapping address, or NULL if unmapped. */
  mapped_address$v: any = null;
  mapped_address$p: Arr<any> = null;
  get mapped_address(): any { const p = this.mapped_address$p; return p === null ? this.mapped_address$v : p[0]; }
  set mapped_address(v: any) { const p = this.mapped_address$p; if (p === null) this.mapped_address$v = v; else p[0] = v; }
  get mapped_address$(): Arr<any> { return (this.mapped_address$p ??= fieldBox(this.mapped_address$v, "ptr")); }
  /** Size of our mapping. */
  mapped_size$v: number = 0;
  mapped_size$p: Arr<number> = null;
  get mapped_size(): number { const p = this.mapped_size$p; return p === null ? this.mapped_size$v : p[0]; }
  set mapped_size(v: number) { const p = this.mapped_size$p; if (p === null) this.mapped_size$v = v; else p[0] = v; }
  get mapped_size$(): Arr<number> { return (this.mapped_size$p ??= fieldBox(this.mapped_size$v, "un64")); }
  /** On-detach callbacks. */
  on_detach: slist_head = new slist_head();
  $copy(s: any): void { this.node.$set(s.node); this.resowner = s.resowner; this.handle = s.handle; this.control_slot = s.control_slot; this.impl_private = s.impl_private; this.mapped_address = s.mapped_address; this.mapped_size = s.mapped_size; this.on_detach.$set(s.on_detach); }
  $clear(): void { this.node.$zero(); this.resowner = null; this.handle = 0; this.control_slot = 0; this.impl_private = null; this.mapped_address = null; this.mapped_size = 0; this.on_detach.$zero(); }
  static at(p: dsm_segment, i: number): dsm_segment { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["node", 0, "obj", 0, () => dlist_node], ["resowner", 16, "ptr", 0], ["handle", 24, "u32", 0], ["control_slot", 28, "u32", 0], ["impl_private", 32, "ptr", 0], ["mapped_address", 40, "ptr", 0], ["mapped_size", 48, "un64", 0], ["on_detach", 56, "obj", 0, () => slist_head]];
}

/** Shared-memory state for a dynamic shared memory segment. */
export class dsm_control_item extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get handle(): dsm_handle { return this.$m.getU32(this.$o); }
  set handle(v: dsm_handle) { this.$m.setU32(this.$o, v); }
  /** 2+ = active, 1 = moribund, 0 = gone */
  get refcnt(): number { return this.$m.getU32(this.$o + 4); }
  set refcnt(v: number) { this.$m.setU32(this.$o + 4, v); }
  get first_page(): number { return this.$m.getUn64(this.$o + 8); }
  set first_page(v: number) { this.$m.setUn64(this.$o + 8, v); }
  get npages(): number { return this.$m.getUn64(this.$o + 16); }
  set npages(v: number) { this.$m.setUn64(this.$o + 16, v); }
  /** only needed on Windows */
  get impl_private_pm_handle(): any { return getPtr(this.$m, this.$o + 24, null) as any; }
  set impl_private_pm_handle(v: any) { setPtr(this.$m, this.$o + 24, v); }
  get pinned(): boolean { return this.$m.getBool(this.$o + 32); }
  set pinned(v: boolean) { this.$m.setBool(this.$o + 32, v); }
  static of(p: any): dsm_control_item { return p === null || p.constructor === dsm_control_item ? p : p.$m !== undefined ? new dsm_control_item(p.$m, p.$o) : asView(dsm_control_item, p); }
  static at(p: Ptr, i: number): dsm_control_item { return new dsm_control_item(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): dsm_control_item { return new dsm_control_item(p.$m, p.$o + n); }
  static alloc(n: number = 40): dsm_control_item { const o = reserve(n); return new dsm_control_item(reserved, o); }
  static palloc(n: number = 40): dsm_control_item { const o = allocator.take(allocator.current(), n); return new dsm_control_item(reserved, o); }
  static $size = 40;
}

/** Layout of the dynamic shared memory control segment. */
export class dsm_control_header extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get magic(): number { return this.$m.getU32(this.$o); }
  set magic(v: number) { this.$m.setU32(this.$o, v); }
  get nitems(): number { return this.$m.getU32(this.$o + 4); }
  set nitems(v: number) { this.$m.setU32(this.$o + 4, v); }
  get maxitems(): number { return this.$m.getU32(this.$o + 8); }
  set maxitems(v: number) { this.$m.setU32(this.$o + 8, v); }
  get item(): dsm_control_item { return new dsm_control_item(this.$m, this.$o + 16); }
  set item(v: dsm_control_item) { setArr(this.item, v, -1); }
  static of(p: any): dsm_control_header { return p === null || p.constructor === dsm_control_header ? p : p.$m !== undefined ? new dsm_control_header(p.$m, p.$o) : asView(dsm_control_header, p); }
  static at(p: Ptr, i: number): dsm_control_header { return new dsm_control_header(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): dsm_control_header { return new dsm_control_header(p.$m, p.$o + n); }
  static alloc(n: number = 16): dsm_control_header { const o = reserve(n); return new dsm_control_header(reserved, o); }
  static palloc(n: number = 16): dsm_control_header { const o = allocator.take(allocator.current(), n); return new dsm_control_header(reserved, o); }
  static $size = 16;
}

/** For error reports. */
const $c = 'dsm.c';

// Backend-local tracking for on-detach callbacks.
// Backend-local state for a dynamic shared memory segment.
// List link in dsm_segment_list.
// Resource owner.
// Segment name.
// Slot in control segment.
// Implementation-specific private data.
// Mapping address, or NULL if unmapped.
// Size of our mapping.
// On-detach callbacks.
// Shared-memory state for a dynamic shared memory segment.
// 2+ = active, 1 = moribund, 0 = gone
// only needed on Windows
// Layout of the dynamic shared memory control segment.
// Has this backend initialized the dynamic shared memory system yet?
export let dsm_init_done: boolean = false;
export function set_dsm_init_done(v: boolean): boolean { return (dsm_init_done = v); }

// Preallocated DSM space in the main shared memory region.
export let dsm_main_space_begin: any = null;
export function set_dsm_main_space_begin(v: any): any { return (dsm_main_space_begin = v); }

export let dsm_main_space_size: number = 0;
export function set_dsm_main_space_size(v: number): number { return (dsm_main_space_size = v); }

export const dsm_shmem_callbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: dsm_main_space_request, init_fn: dsm_main_space_init });

// List of dynamic shared memory segments used by this backend.
//
// At process exit time, we must decrement the reference count of each
// segment we have attached; this list makes it possible to find all such
// segments.
//
// This list should always be empty in the postmaster.  We could probably
// allow the postmaster to map dynamic shared memory segments before it
// begins to start child processes, provided that each process adjusted
// the reference counts for those segments in the control segment at
// startup time, but there's no obvious need for such a facility, which
// would also be complex to handle in the EXEC_BACKEND case.  Once the
// postmaster has begun spawning children, there's an additional problem:
// each new mapping would require an update to the control segment,
// which requires locking, in which the postmaster must not be involved.
export const dsm_segment_list: dlist_head = new dlist_head();
fill(dsm_segment_list, { prev: dsm_segment_list, next: dsm_segment_list });

// Control segment information.
//
// Unlike ordinary shared memory segments, the control segment is not
// reference counted; instead, it lasts for the postmaster's entire
// life cycle.  For simplicity, it doesn't have a dsm_segment object either.
export let dsm_control_handle: dsm_handle = 0;
export function set_dsm_control_handle(v: dsm_handle): dsm_handle { return (dsm_control_handle = v); }

export let dsm_control: dsm_control_header = null;
export function set_dsm_control(v: dsm_control_header): dsm_control_header { return (dsm_control = v); }

export let dsm_control_mapped_size: number = 0;
export function set_dsm_control_mapped_size(v: number): number { return (dsm_control_mapped_size = v); }

export let dsm_control_impl_private: any = null;
export function set_dsm_control_impl_private(v: any): any { return (dsm_control_impl_private = v); }

// ResourceOwner callbacks to hold DSM segments
export const dsm_resowner_desc: ResourceOwnerDesc = struct(ResourceOwnerDesc, { name: $("dynamic shared memory segment"), release_phase: RESOURCE_RELEASE_BEFORE_LOCKS, release_priority: RELEASE_PRIO_DSMS, ReleaseResource: ResOwnerReleaseDSM, DebugPrint: ResOwnerPrintDSM });

/** Convenience wrappers over ResourceOwnerRemember/Forget */
export function ResourceOwnerRememberDSM(owner: ResourceOwnerData, seg: dsm_segment): void {
  ResourceOwnerRemember(owner, seg ?? 0, dsm_resowner_desc);
}

export function ResourceOwnerForgetDSM(owner: ResourceOwnerData, seg: dsm_segment): void {
  ResourceOwnerForget(owner, seg ?? 0, dsm_resowner_desc);
}

/**
 * Start up the dynamic shared memory system.
 *
 * This is called just once during each cluster lifetime, at postmaster
 * startup time.
 */
export function dsm_postmaster_startup(shim: PGShmemHeader): void {
  const dsm_control_address = [null] as Arr<any>;
  let maxitems: number = 0;
  let segsize: number = 0;
  // If we're using the mmap implementations, clean up any leftovers.
  // Cleanup isn't needed on Windows, and happens earlier in startup for
  // POSIX and System V shared memory, via a direct call to
  // dsm_cleanup_using_control_segment.
  if (dynamic_shared_memory_type === DSM_IMPL_MMAP) {
    dsm_cleanup_for_mmap();
  }
  // Determine size for new control segment.
  maxitems = PG_DYNSHMEM_FIXED_SLOTS + PG_DYNSHMEM_SLOTS_PER_BACKEND * MaxBackends >>> 0;
  elog(13, $c, 207, 'dsm_postmaster_startup')?.("dynamic shared memory system will support %u segments", maxitems);
  segsize = Number(dsm_control_bytes_needed(maxitems));
  // Loop until we find an unused identifier for the new control segment. We
  // sometimes use DSM_HANDLE_INVALID as a sentinel value indicating "no
  // control segment", so avoid generating that value for a real handle.
  for (;;) {
    // Use even numbers only
    dsm_control_handle = (pg_prng_uint32(pg_global_prng_state) << 1) >>> 0;
    if (dsm_control_handle === DSM_HANDLE_INVALID) {
      continue;
    }
    if (dsm_impl_op(DSM_OP_CREATE, dsm_control_handle, segsize, globalRef(() => dsm_control_impl_private, (v) => { dsm_control_impl_private = v; }, "ptr"), dsm_control_address, globalRef(() => dsm_control_mapped_size, (v) => { dsm_control_mapped_size = v; }, "un64"), ERROR)) {
      break;
    }
  }
  dsm_control = dsm_control_header.of(dsm_control_address[0]);
  on_shmem_exit(dsm_postmaster_shutdown, shim ?? 0);
  elog(13, $c, 231, 'dsm_postmaster_startup')?.("created dynamic shared memory control segment %u (%zu bytes)", dsm_control_handle, segsize);
  shim.dsm_control = dsm_control_handle;
  // Initialize control segment.
  dsm_control.magic = PG_DYNSHMEM_CONTROL_MAGIC;
  dsm_control.nitems = 0;
  dsm_control.maxitems = maxitems;
}

/**
 * Determine whether the control segment from the previous postmaster
 * invocation still exists.  If so, remove the dynamic shared memory
 * segments to which it refers, and then the control segment itself.
 */
export function dsm_cleanup_using_control_segment(old_control_handle: dsm_handle): void {
  const mapped_address = [null] as Arr<any>;
  const junk_mapped_address = [null] as Arr<any>;
  const impl_private = [null] as Arr<any>;
  const junk_impl_private = [null] as Arr<any>;
  const mapped_size = [0];
  const junk_mapped_size = [0];
  let nitems: number = 0;
  let i: number = 0;
  let old_control: dsm_control_header = null;
  // Try to attach the segment.  If this fails, it probably just means that
  // the operating system has been rebooted and the segment no longer
  // exists, or an unrelated process has used the same shm ID.  So just fall
  // out quietly.
  if (!dsm_impl_op(DSM_OP_ATTACH, old_control_handle, 0, impl_private, mapped_address, mapped_size, DEBUG1)) {
    return;
  }
  // We've managed to reattach it, but the contents might not be sane. If
  // they aren't, we disregard the segment after all.
  old_control = dsm_control_header.of(mapped_address[0]);
  if (!dsm_control_segment_sane(old_control, mapped_size[0])) {
    dsm_impl_op(DSM_OP_DETACH, old_control_handle, 0, impl_private, mapped_address, mapped_size, LOG);
    return;
  }
  // OK, the control segment looks basically valid, so we can use it to get
  // a list of segments that need to be removed.
  nitems = old_control.nitems;
  for (i = 0; i < nitems; ++i) {
    let handle: dsm_handle = 0;
    let refcnt: number = 0;
    // If the reference count is 0, the slot is actually unused.
    refcnt = dsm_control_item.at(old_control.item, i).refcnt;
    if (refcnt === 0) {
      continue;
    }
    // If it was using the main shmem area, there is nothing to do.
    handle = dsm_control_item.at(old_control.item, i).handle;
    if (is_main_region_dsm_handle(handle)) {
      continue;
    }
    // Log debugging information.
    elog(13, $c, 303, 'dsm_cleanup_using_control_segment')?.("cleaning up orphaned dynamic shared memory with ID %u (reference count %u)", handle, refcnt);
    // Destroy the referenced segment.
    dsm_impl_op(DSM_OP_DESTROY, handle, 0, junk_impl_private, junk_mapped_address, junk_mapped_size, LOG);
  }
  // Destroy the old control segment, too.
  elog(13, $c, 312, 'dsm_cleanup_using_control_segment')?.("cleaning up dynamic shared memory control segment with ID %u", old_control_handle);
  dsm_impl_op(DSM_OP_DESTROY, old_control_handle, 0, impl_private, mapped_address, mapped_size, LOG);
}

/**
 * When we're using the mmap shared memory implementation, "shared memory"
 * segments might even manage to survive an operating system reboot.
 * But there's no guarantee as to exactly what will survive: some segments
 * may survive, and others may not, and the contents of some may be out
 * of date.  In particular, the control segment may be out of date, so we
 * can't rely on it to figure out what to remove.  However, since we know
 * what directory contains the files we used as shared memory, we can simply
 * scan the directory and blow everything away that shouldn't be there.
 */
export function dsm_cleanup_for_mmap(): void {
  let dir: DIR = null;
  let dent: dirent = null;
  // Scan the directory for something with a name of the correct format.
  dir = AllocateDir($("pg_dynshmem"));
  while ((dent = ReadDir(dir, $("pg_dynshmem"))) !== null) {
    if (strncmp(dent.d_name, $("mmap."), strlen($("mmap."))) === 0) {
      const buf = newBytes(1036);
      pg_snprintf(buf, 1036, "pg_dynshmem/%s", dent.d_name);
      elog(13, $c, 347, 'dsm_cleanup_for_mmap')?.("removing file \"%s\"", buf);
      // We found a matching file; so remove it.
      if (unlink(buf) !== 0) {
        throw ereport(21, $c, 351, 'dsm_cleanup_for_mmap')(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", buf));
      }
    }
  }
  // Cleanup complete.
  FreeDir(dir);
}

/**
 * At shutdown time, we iterate over the control segment and remove all
 * remaining dynamic shared memory segments.  We avoid throwing errors here;
 * the postmaster is shutting down either way, and this is just non-critical
 * resource cleanup.
 */
export function dsm_postmaster_shutdown(code: number, arg: Datum): void {
  let nitems: number = 0;
  let i: number = 0;
  const dsm_control_address = [null] as Arr<any>;
  const junk_mapped_address = [null] as Arr<any>;
  const junk_impl_private = [null] as Arr<any>;
  const junk_mapped_size = [0];
  const shim: PGShmemHeader = PGShmemHeader.of(DatumGetPointer(arg));
  // If some other backend exited uncleanly, it might have corrupted the
  // control segment while it was dying.  In that case, we warn and ignore
  // the contents of the control segment.  This may end up leaving behind
  // stray shared memory segments, but there's not much we can do about that
  // if the metadata is gone.
  nitems = dsm_control.nitems;
  if (!dsm_control_segment_sane(dsm_control, dsm_control_mapped_size)) {
    ereport(15, $c, 388, 'dsm_postmaster_shutdown')?.(errmsg("dynamic shared memory control segment is corrupt"));
    return;
  }
  // Remove any remaining segments.
  for (i = 0; i < nitems; ++i) {
    let handle: dsm_handle = 0;
    // If the reference count is 0, the slot is actually unused.
    if (dsm_control_item.at(dsm_control.item, i).refcnt === 0) {
      continue;
    }
    handle = dsm_control_item.at(dsm_control.item, i).handle;
    if (is_main_region_dsm_handle(handle)) {
      continue;
    }
    // Log debugging information.
    elog(13, $c, 407, 'dsm_postmaster_shutdown')?.("cleaning up orphaned dynamic shared memory with ID %u", handle);
    // Destroy the segment.
    dsm_impl_op(DSM_OP_DESTROY, handle, 0, junk_impl_private, junk_mapped_address, junk_mapped_size, LOG);
  }
  // Remove the control segment itself.
  elog(13, $c, 416, 'dsm_postmaster_shutdown')?.("cleaning up dynamic shared memory control segment with ID %u", dsm_control_handle);
  dsm_control_address[0] = dsm_control;
  dsm_impl_op(DSM_OP_DESTROY, dsm_control_handle, 0, globalRef(() => dsm_control_impl_private, (v) => { dsm_control_impl_private = v; }, "ptr"), dsm_control_address, globalRef(() => dsm_control_mapped_size, (v) => { dsm_control_mapped_size = v; }, "un64"), LOG);
  dsm_control = dsm_control_header.of(dsm_control_address[0]);
  shim.dsm_control = 0;
}

/**
 * Prepare this backend for dynamic shared memory usage.  Under EXEC_BACKEND,
 * we must reread the state file and map the control segment; in other cases,
 * we'll have inherited the postmaster's mapping and global variables.
 */
export function dsm_backend_startup(): void {
  if (IsUnderPostmaster) {
    const control_address = [null] as Arr<any>;
    // Attach control segment.
    dsm_impl_op(DSM_OP_ATTACH, dsm_control_handle, 0, globalRef(() => dsm_control_impl_private, (v) => { dsm_control_impl_private = v; }, "ptr"), control_address, globalRef(() => dsm_control_mapped_size, (v) => { dsm_control_mapped_size = v; }, "un64"), ERROR);
    dsm_control = dsm_control_header.of(control_address[0]);
    // If control segment doesn't look sane, something is badly wrong.
    if (!dsm_control_segment_sane(dsm_control, dsm_control_mapped_size)) {
      dsm_impl_op(DSM_OP_DETACH, dsm_control_handle, 0, globalRef(() => dsm_control_impl_private, (v) => { dsm_control_impl_private = v; }, "ptr"), control_address, globalRef(() => dsm_control_mapped_size, (v) => { dsm_control_mapped_size = v; }, "un64"), WARNING);
      throw ereport(22, $c, 452, 'dsm_backend_startup')(errcode(2600), errmsg("dynamic shared memory control segment is not valid"));
    }
  }
  dsm_init_done = true;
}

/**
 * When running under EXEC_BACKEND, we get a callback here when the main
 * shared memory segment is re-attached, so that we can record the control
 * handle retrieved from it.
 */
export function dsm_set_control_handle(h: dsm_handle): void {
  dsm_control_handle = h;
}

/** Reserve space in the main shared memory segment for DSM segments. */
export function dsm_main_space_request(arg: any): void {
  dsm_main_space_size = 1048576 * min_dynamic_shared_memory;
  if (dsm_main_space_size === 0) {
    return;
  }
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Preallocated DSM"), size: signed64(dsm_main_space_size), ptr: globalRef(() => dsm_main_space_begin, (v) => { dsm_main_space_begin = v; }, "ptr") }));
}

export function dsm_main_space_init(arg: any): void {
  const fpm: FreePageManager = FreePageManager.of(dsm_main_space_begin);
  let first_page: number = 0;
  let pages: number = 0;
  if (dsm_main_space_size === 0) {
    return;
  }
  // Reserve space for the FreePageManager.
  while (first_page * FPM_PAGE_SIZE < FreePageManager.$size) {
    ++first_page;
  }
  // Initialize it and give it all the rest of the space.
  FreePageManagerInitialize(fpm, dsm_main_space_begin);
  pages = Math.trunc(dsm_main_space_size / FPM_PAGE_SIZE) - first_page;
  FreePageManagerPut(fpm, first_page, pages);
}

/**
 * Create a new dynamic shared memory segment.
 *
 * If there is a non-NULL CurrentResourceOwner, the new segment is associated
 * with it and must be detached before the resource owner releases, or a
 * warning will be logged.  If CurrentResourceOwner is NULL, the segment
 * remains attached until explicitly detached or the session ends.
 * Creating with a NULL CurrentResourceOwner is equivalent to creating
 * with a non-NULL CurrentResourceOwner and then calling dsm_pin_mapping.
 */
export function dsm_create(size: number, flags: number): dsm_segment {
  let seg: dsm_segment = null;
  let i: number = 0;
  let nitems: number = 0;
  let npages: number = 0;
  const first_page = [0];
  const dsm_main_space_fpm: FreePageManager = FreePageManager.of(dsm_main_space_begin);
  let using_main_dsm_region: boolean = false;
  // Unsafe in postmaster. It might seem pointless to allow use of dsm in
  // single user mode, but otherwise some subsystems will need dedicated
  // single user mode code paths.
  if (!dsm_init_done) {
    dsm_backend_startup();
  }
  // Create a new segment descriptor.
  seg = dsm_create_descriptor();
  // Lock the control segment while we try to allocate from the main shared
  // memory area, if configured.
  if (dsm_main_space_fpm) {
    npages = Math.trunc(size / FPM_PAGE_SIZE);
    if (size % FPM_PAGE_SIZE > 0) {
      ++npages;
    }
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 34).lock, LW_EXCLUSIVE);
    if (FreePageManagerGet(dsm_main_space_fpm, npages, first_page)) {
      // We can carve out a piece of the main shared memory segment.
      seg.mapped_address = dsm_main_space_begin.$add(first_page[0] * FPM_PAGE_SIZE);
      seg.mapped_size = npages * FPM_PAGE_SIZE;
      using_main_dsm_region = true;
      // We'll choose a handle below.
    }
  }
  if (!using_main_dsm_region) {
    // We need to create a new memory segment.  Loop until we find an
    // unused segment identifier.
    if (dsm_main_space_fpm) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 34).lock);
    }
    for (;;) {
      // Use even numbers only
      seg.handle = (pg_prng_uint32(pg_global_prng_state) << 1) >>> 0;
      if (seg.handle === DSM_HANDLE_INVALID) {
        // Reserve sentinel
        continue;
      }
      if (dsm_impl_op(DSM_OP_CREATE, seg.handle, size, seg.impl_private$, seg.mapped_address$, seg.mapped_size$, ERROR)) {
        break;
      }
    }
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 34).lock, LW_EXCLUSIVE);
  }
  // Search the control segment for an unused slot.
  nitems = dsm_control.nitems;
  for (i = 0; i < nitems; ++i) {
    if (dsm_control_item.at(dsm_control.item, i).refcnt === 0) {
      if (using_main_dsm_region) {
        seg.handle = make_main_region_dsm_handle(i | 0);
        dsm_control_item.at(dsm_control.item, i).first_page = first_page[0];
        dsm_control_item.at(dsm_control.item, i).npages = npages;
      } else {
      }
      dsm_control_item.at(dsm_control.item, i).handle = seg.handle;
      // refcnt of 1 triggers destruction, so start at 2
      dsm_control_item.at(dsm_control.item, i).refcnt = 2;
      dsm_control_item.at(dsm_control.item, i).impl_private_pm_handle = null;
      dsm_control_item.at(dsm_control.item, i).pinned = false;
      seg.control_slot = i;
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 34).lock);
      return seg;
    }
  }
  // Verify that we can support an additional mapping.
  if (nitems >= dsm_control.maxitems) {
    if (using_main_dsm_region) {
      FreePageManagerPut(dsm_main_space_fpm, first_page[0], npages);
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 34).lock);
    if (!using_main_dsm_region) {
      dsm_impl_op(DSM_OP_DESTROY, seg.handle, 0, seg.impl_private$, seg.mapped_address$, seg.mapped_size$, WARNING);
    }
    if (seg.resowner !== null) {
      ResourceOwnerForgetDSM(seg.resowner, seg);
    }
    dlist_delete(seg.node);
    pfree(seg);
    if ((flags & DSM_CREATE_NULL_IF_MAXSEGMENTS) !== 0) {
      return null;
    }
    throw ereport(21, $c, 632, 'dsm_create')(errcode(197), errmsg("too many dynamic shared memory segments"));
  }
  // Enter the handle into a new array slot.
  if (using_main_dsm_region) {
    seg.handle = make_main_region_dsm_handle(nitems | 0);
    dsm_control_item.at(dsm_control.item, i).first_page = first_page[0];
    dsm_control_item.at(dsm_control.item, i).npages = npages;
  }
  dsm_control_item.at(dsm_control.item, nitems).handle = seg.handle;
  // refcnt of 1 triggers destruction, so start at 2
  dsm_control_item.at(dsm_control.item, nitems).refcnt = 2;
  dsm_control_item.at(dsm_control.item, nitems).impl_private_pm_handle = null;
  dsm_control_item.at(dsm_control.item, nitems).pinned = false;
  seg.control_slot = nitems;
  dsm_control.nitems = (dsm_control.nitems + 1) >>> 0;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 34).lock);
  return seg;
}

/**
 * Attach a dynamic shared memory segment.
 *
 * See comments for dsm_segment_handle() for an explanation of how this
 * is intended to be used.
 *
 * This function will return NULL if the segment isn't known to the system.
 * This can happen if we're asked to attach the segment, but then everyone
 * else detaches it (causing it to be destroyed) before we get around to
 * attaching it.
 *
 * If there is a non-NULL CurrentResourceOwner, the attached segment is
 * associated with it and must be detached before the resource owner releases,
 * or a warning will be logged.  Otherwise the segment remains attached until
 * explicitly detached or the session ends.  See the note atop dsm_create().
 */
export function dsm_attach(h: dsm_handle): dsm_segment {
  let seg: dsm_segment = null;
  let i: number = 0;
  let nitems: number = 0;
  // Unsafe in postmaster (and pointless in a stand-alone backend).
  if (!dsm_init_done) {
    dsm_backend_startup();
  }
  const iter = new dlist_iter();
  // Since this is just a debugging cross-check, we could leave it out
  // altogether, or include it only in assert-enabled builds.  But since the
  // list of attached segments should normally be very short, let's include
  // it always for right now.
  //
  // If you're hitting this error, you probably want to attempt to find an
  // existing mapping via dsm_find_mapping() before calling dsm_attach() to
  // create a new one.
  for (iter.end = dsm_segment_list, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    seg = containerOf(iter.cur, dsm_segment, 0);
    if (seg.handle === h) {
      throw elog(21, $c, 700, 'dsm_attach')("can't attach the same segment more than once");
    }
  }
  // Create a new segment descriptor.
  seg = dsm_create_descriptor();
  seg.handle = h;
  // Bump reference count for this segment in shared memory.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 34).lock, LW_EXCLUSIVE);
  nitems = dsm_control.nitems;
  for (i = 0; i < nitems; ++i) {
    // If the reference count is 0, the slot is actually unused.  If the
    // reference count is 1, the slot is still in use, but the segment is
    // in the process of going away; even if the handle matches, another
    // slot may already have started using the same handle value by
    // coincidence so we have to keep searching.
    if (dsm_control_item.at(dsm_control.item, i).refcnt <= 1) {
      continue;
    }
    // If the handle doesn't match, it's not the slot we want.
    if (dsm_control_item.at(dsm_control.item, i).handle !== seg.handle) {
      continue;
    }
    // Otherwise we've found a match.
    dsm_control_item.at(dsm_control.item, i).refcnt = (dsm_control_item.at(dsm_control.item, i).refcnt + 1) >>> 0;
    seg.control_slot = i;
    if (is_main_region_dsm_handle(seg.handle)) {
      seg.mapped_address = dsm_main_space_begin.$add(dsm_control_item.at(dsm_control.item, i).first_page * FPM_PAGE_SIZE);
      seg.mapped_size = dsm_control_item.at(dsm_control.item, i).npages * FPM_PAGE_SIZE;
    }
    break;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 34).lock);
  // If we didn't find the handle we're looking for in the control segment,
  // it probably means that everyone else who had it mapped, including the
  // original creator, died before we got to this point. It's up to the
  // caller to decide what to do about that.
  if (seg.control_slot === INVALID_CONTROL_SLOT) {
    dsm_detach(seg);
    return null;
  }
  // Here's where we actually try to map the segment.
  if (!is_main_region_dsm_handle(seg.handle)) {
    dsm_impl_op(DSM_OP_ATTACH, seg.handle, 0, seg.impl_private$, seg.mapped_address$, seg.mapped_size$, ERROR);
  }
  return seg;
}

/**
 * At backend shutdown time, detach any segments that are still attached.
 * (This is similar to dsm_detach_all, except that there's no reason to
 * unmap the control segment before exiting, so we don't bother.)
 */
export function dsm_backend_shutdown(): void {
  while (!dlist_is_empty(dsm_segment_list)) {
    let seg: dsm_segment = null;
    seg = containerOf(dlist_head_node(dsm_segment_list), dsm_segment, 0);
    dsm_detach(seg);
  }
}

/**
 * Detach all shared memory segments, including the control segments.  This
 * should be called, along with PGSharedMemoryDetach, in processes that
 * might inherit mappings but are not intended to be connected to dynamic
 * shared memory.
 */
export function dsm_detach_all(): void {
  const control_address = [dsm_control];
  while (!dlist_is_empty(dsm_segment_list)) {
    let seg: dsm_segment = null;
    seg = containerOf(dlist_head_node(dsm_segment_list), dsm_segment, 0);
    dsm_detach(seg);
  }
  if (control_address[0] !== null) {
    dsm_impl_op(DSM_OP_DETACH, dsm_control_handle, 0, globalRef(() => dsm_control_impl_private, (v) => { dsm_control_impl_private = v; }, "ptr"), control_address, globalRef(() => dsm_control_mapped_size, (v) => { dsm_control_mapped_size = v; }, "un64"), ERROR);
  }
}

/**
 * Detach from a shared memory segment, destroying the segment if we
 * remove the last reference.
 *
 * This function should never fail.  It will often be invoked when aborting
 * a transaction, and a further error won't serve any purpose.  It's not a
 * complete disaster if we fail to unmap or destroy the segment; it means a
 * resource leak, but that doesn't necessarily preclude further operations.
 */
export function dsm_detach(seg: dsm_segment): void {
  // Invoke registered callbacks.  Just in case one of those callbacks
  // throws a further error that brings us back here, pop the callback
  // before invoking it, to avoid infinite error recursion.  Don't allow
  // interrupts while running the individual callbacks in non-error code
  // paths, to avoid leaving cleanup work unfinished if we're interrupted by
  // a statement timeout or similar.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  while (!slist_is_empty(seg.on_detach)) {
    let node: slist_node = null;
    let cb: dsm_segment_detach_callback = null;
    let function_: on_dsm_detach_callback = null;
    let arg: Datum = 0;
    node = slist_pop_head_node(seg.on_detach);
    cb = containerOf(node, dsm_segment_detach_callback, 16);
    function_ = cb.function;
    arg = cb.arg;
    pfree(cb);
    function_(seg, arg);
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  // Try to remove the mapping, if one exists.  Normally, there will be, but
  // maybe not, if we failed partway through a create or attach operation.
  // We remove the mapping before decrementing the reference count so that
  // the process that sees a zero reference count can be certain that no
  // remaining mappings exist.  Even if this fails, we pretend that it
  // works, because retrying is likely to fail in the same way.
  if (seg.mapped_address !== null) {
    if (!is_main_region_dsm_handle(seg.handle)) {
      dsm_impl_op(DSM_OP_DETACH, seg.handle, 0, seg.impl_private$, seg.mapped_address$, seg.mapped_size$, WARNING);
    }
    seg.impl_private = null;
    seg.mapped_address = null;
    seg.mapped_size = 0;
  }
  // Reduce reference count, if we previously increased it.
  if (seg.control_slot !== INVALID_CONTROL_SLOT) {
    let refcnt: number = 0;
    const control_slot: number = seg.control_slot;
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 34).lock, LW_EXCLUSIVE);
    refcnt = --dsm_control_item.at(dsm_control.item, control_slot).refcnt;
    seg.control_slot = INVALID_CONTROL_SLOT;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 34).lock);
    // If new reference count is 1, try to destroy the segment.
    if (refcnt === 1) {
      // A pinned segment should never reach 1.
      // If we fail to destroy the segment here, or are killed before we
      // finish doing so, the reference count will remain at 1, which
      // will mean that nobody else can attach to the segment.  At
      // postmaster shutdown time, or when a new postmaster is started
      // after a hard kill, another attempt will be made to remove the
      // segment.
      //
      // The main case we're worried about here is being killed by a
      // signal before we can finish removing the segment.  In that
      // case, it's important to be sure that the segment still gets
      // removed. If we actually fail to remove the segment for some
      // other reason, the postmaster may not have any better luck than
      // we did.  There's not much we can do about that, though.
      if (is_main_region_dsm_handle(seg.handle) || dsm_impl_op(DSM_OP_DESTROY, seg.handle, 0, seg.impl_private$, seg.mapped_address$, seg.mapped_size$, WARNING)) {
        LWLockAcquire(LWLockPadded.at(MainLWLockArray, 34).lock, LW_EXCLUSIVE);
        if (is_main_region_dsm_handle(seg.handle)) {
          FreePageManagerPut(FreePageManager.of(dsm_main_space_begin), dsm_control_item.at(dsm_control.item, control_slot).first_page, dsm_control_item.at(dsm_control.item, control_slot).npages);
        }
        dsm_control_item.at(dsm_control.item, control_slot).refcnt = 0;
        LWLockRelease(LWLockPadded.at(MainLWLockArray, 34).lock);
      }
    }
  }
  // Clean up our remaining backend-private data structures.
  if (seg.resowner !== null) {
    ResourceOwnerForgetDSM(seg.resowner, seg);
  }
  dlist_delete(seg.node);
  pfree(seg);
}

/**
 * Keep a dynamic shared memory mapping until end of session.
 *
 * By default, mappings are owned by the current resource owner, which
 * typically means they stick around for the duration of the current query
 * only.
 */
export function dsm_pin_mapping(seg: dsm_segment): void {
  if (seg.resowner !== null) {
    ResourceOwnerForgetDSM(seg.resowner, seg);
    seg.resowner = null;
  }
}

/**
 * Arrange to remove a dynamic shared memory mapping at cleanup time.
 *
 * dsm_pin_mapping() can be used to preserve a mapping for the entire
 * lifetime of a process; this function reverses that decision, making
 * the segment owned by the current resource owner.  This may be useful
 * just before performing some operation that will invalidate the segment
 * for future use by this backend.
 */
export function dsm_unpin_mapping(seg: dsm_segment): void {
  ResourceOwnerEnlarge(CurrentResourceOwner);
  seg.resowner = CurrentResourceOwner;
  ResourceOwnerRememberDSM(seg.resowner, seg);
}

/**
 * Keep a dynamic shared memory segment until postmaster shutdown, or until
 * dsm_unpin_segment is called.
 *
 * This function should not be called more than once per segment, unless the
 * segment is explicitly unpinned with dsm_unpin_segment in between calls.
 *
 * Note that this function does not arrange for the current process to
 * keep the segment mapped indefinitely; if that behavior is desired,
 * dsm_pin_mapping() should be used from each process that needs to
 * retain the mapping.
 */
export function dsm_pin_segment(seg: dsm_segment): void {
  const handle = [null] as Arr<any>;
  // Bump reference count for this segment in shared memory. This will
  // ensure that even if there is no session which is attached to this
  // segment, it will remain until postmaster shutdown or an explicit call
  // to unpin.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 34).lock, LW_EXCLUSIVE);
  if (dsm_control_item.at(dsm_control.item, seg.control_slot).pinned) {
    throw elog(21, $c, 975, 'dsm_pin_segment')("cannot pin a segment that is already pinned");
  }
  if (!is_main_region_dsm_handle(seg.handle)) {
    dsm_impl_pin_segment(seg.handle, seg.impl_private, handle);
  }
  dsm_control_item.at(dsm_control.item, seg.control_slot).pinned = true;
  dsm_control_item.at(dsm_control.item, seg.control_slot).refcnt = (dsm_control_item.at(dsm_control.item, seg.control_slot).refcnt + 1) >>> 0;
  dsm_control_item.at(dsm_control.item, seg.control_slot).impl_private_pm_handle = handle[0];
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 34).lock);
}

/**
 * Unpin a dynamic shared memory segment that was previously pinned with
 * dsm_pin_segment.  This function should not be called unless dsm_pin_segment
 * was previously called for this segment.
 *
 * The argument is a dsm_handle rather than a dsm_segment in case you want
 * to unpin a segment to which you haven't attached.  This turns out to be
 * useful if, for example, a reference to one shared memory segment is stored
 * within another shared memory segment.  You might want to unpin the
 * referenced segment before destroying the referencing segment.
 */
export function dsm_unpin_segment(handle: dsm_handle): void {
  let control_slot: number = INVALID_CONTROL_SLOT;
  let destroy: boolean = false;
  let i: number = 0;
  // Find the control slot for the given handle.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 34).lock, LW_EXCLUSIVE);
  for (i = 0; i < dsm_control.nitems; ++i) {
    // Skip unused slots and segments that are concurrently going away.
    if (dsm_control_item.at(dsm_control.item, i).refcnt <= 1) {
      continue;
    }
    // If we've found our handle, we can stop searching.
    if (dsm_control_item.at(dsm_control.item, i).handle === handle) {
      control_slot = i;
      break;
    }
  }
  // We should definitely have found the slot, and it should not already be
  // in the process of going away, because this function should only be
  // called on a segment which is pinned.
  if (control_slot === INVALID_CONTROL_SLOT) {
    throw elog(21, $c, 1024, 'dsm_unpin_segment')("cannot unpin unknown segment handle");
  }
  if (!dsm_control_item.at(dsm_control.item, control_slot).pinned) {
    throw elog(21, $c, 1026, 'dsm_unpin_segment')("cannot unpin a segment that is not pinned");
  }
  // Allow implementation-specific code to run.  We have to do this before
  // releasing the lock, because impl_private_pm_handle may get modified by
  // dsm_impl_unpin_segment.
  if (!is_main_region_dsm_handle(handle)) {
    dsm_impl_unpin_segment(handle, refAt(dsm_control_item.at(dsm_control.item, control_slot), 24, "ptr"));
  }
  // Note that 1 means no references (0 means unused slot).
  if (--dsm_control_item.at(dsm_control.item, control_slot).refcnt === 1) {
    destroy = true;
  }
  dsm_control_item.at(dsm_control.item, control_slot).pinned = false;
  // Now we can release the lock.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 34).lock);
  // Clean up resources if that was the last reference.
  if (destroy) {
    const junk_impl_private = [null] as Arr<any>;
    const junk_mapped_address = [null] as Arr<any>;
    const junk_mapped_size = [0];
    // For an explanation of how error handling works in this case, see
    // comments in dsm_detach.  Note that if we reach this point, the
    // current process certainly does not have the segment mapped, because
    // if it did, the reference count would have still been greater than 1
    // even after releasing the reference count held by the pin.  The fact
    // that there can't be a dsm_segment for this handle makes it OK to
    // pass the mapped size, mapped address, and private data as NULL
    // here.
    if (is_main_region_dsm_handle(handle) || dsm_impl_op(DSM_OP_DESTROY, handle, 0, junk_impl_private, junk_mapped_address, junk_mapped_size, WARNING)) {
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 34).lock, LW_EXCLUSIVE);
      if (is_main_region_dsm_handle(handle)) {
        FreePageManagerPut(FreePageManager.of(dsm_main_space_begin), dsm_control_item.at(dsm_control.item, control_slot).first_page, dsm_control_item.at(dsm_control.item, control_slot).npages);
      }
      dsm_control_item.at(dsm_control.item, control_slot).refcnt = 0;
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 34).lock);
    }
  }
}

/** Find an existing mapping for a shared memory segment, if there is one. */
export function dsm_find_mapping(handle: dsm_handle): dsm_segment {
  let seg: dsm_segment = null;
  const iter = new dlist_iter();
  for (iter.end = dsm_segment_list, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    seg = containerOf(iter.cur, dsm_segment, 0);
    if (seg.handle === handle) {
      return seg;
    }
  }
  return null;
}

/** Get the address at which a dynamic shared memory segment is mapped. */
export function dsm_segment_address(seg: dsm_segment): any {
  return seg.mapped_address;
}

/** Get the size of a mapping. */
export function dsm_segment_map_length(seg: dsm_segment): number {
  return seg.mapped_size;
}

/**
 * Get a handle for a mapping.
 *
 * To establish communication via dynamic shared memory between two backends,
 * one of them should first call dsm_create() to establish a new shared
 * memory mapping.  That process should then call dsm_segment_handle() to
 * obtain a handle for the mapping, and pass that handle to the
 * coordinating backend via some means (e.g. bgw_main_arg, or via the
 * main shared memory segment).  The recipient, once in possession of the
 * handle, should call dsm_attach().
 */
export function dsm_segment_handle(seg: dsm_segment): dsm_handle {
  return seg.handle;
}

/** Register an on-detach callback for a dynamic shared memory segment. */
export function on_dsm_detach(seg: dsm_segment, function_: on_dsm_detach_callback, arg: Datum): void {
  let cb: dsm_segment_detach_callback = null;
  cb = new dsm_segment_detach_callback();
  cb.function = function_;
  cb.arg = arg;
  slist_push_head(seg.on_detach, cb.node);
}

/** Unregister an on-detach callback for a dynamic shared memory segment. */
export function cancel_on_dsm_detach(seg: dsm_segment, function_: on_dsm_detach_callback, arg: Datum): void {
  const iter = new slist_mutable_iter();
  for (iter.prev = seg.on_detach, iter.cur = iter.prev.next, iter.next = iter.cur ? iter.cur.next : null; iter.cur !== null; iter.prev = iter.cur, iter.cur = iter.next, iter.next = iter.next ? iter.next.next : null) {
    let cb: dsm_segment_detach_callback = null;
    cb = containerOf(iter.cur, dsm_segment_detach_callback, 16);
    if (cb.function === function_ && cb.arg === arg) {
      slist_delete_current(iter);
      pfree(cb);
      break;
    }
  }
}

/** Discard all registered on-detach callbacks without executing them. */
export function reset_on_dsm_detach(): void {
  const iter = new dlist_iter();
  for (iter.end = dsm_segment_list, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const seg: dsm_segment = containerOf(iter.cur, dsm_segment, 0);
    // Throw away explicit on-detach actions one by one.
    while (!slist_is_empty(seg.on_detach)) {
      let node: slist_node = null;
      let cb: dsm_segment_detach_callback = null;
      node = slist_pop_head_node(seg.on_detach);
      cb = containerOf(node, dsm_segment_detach_callback, 16);
      pfree(cb);
    }
    // Decrementing the reference count is a sort of implicit on-detach
    // action; make sure we don't do that, either.
    seg.control_slot = INVALID_CONTROL_SLOT;
  }
}

/** Create a segment descriptor. */
export function dsm_create_descriptor(): dsm_segment {
  let seg: dsm_segment = null;
  if (CurrentResourceOwner) {
    ResourceOwnerEnlarge(CurrentResourceOwner);
  }
  seg = new dsm_segment();
  dlist_push_head(dsm_segment_list, seg.node);
  // seg->handle must be initialized by the caller
  seg.control_slot = INVALID_CONTROL_SLOT;
  seg.impl_private = null;
  seg.mapped_address = null;
  seg.mapped_size = 0;
  seg.resowner = CurrentResourceOwner;
  if (CurrentResourceOwner) {
    ResourceOwnerRememberDSM(CurrentResourceOwner, seg);
  }
  slist_init(seg.on_detach);
  return seg;
}

/**
 * Sanity check a control segment.
 *
 * The goal here isn't to detect everything that could possibly be wrong with
 * the control segment; there's not enough information for that.  Rather, the
 * goal is to make sure that someone can iterate over the items in the segment
 * without overrunning the end of the mapping and crashing.  We also check
 * the magic number since, if that's messed up, this may not even be one of
 * our segments at all.
 */
export function dsm_control_segment_sane(control: dsm_control_header, mapped_size: number): boolean {
  if (mapped_size < 16 /* item */) {
    return false; // Mapped size too short to read header.
  }
  if (control.magic !== PG_DYNSHMEM_CONTROL_MAGIC) {
    return false; // Magic number doesn't match.
  }
  if (dsm_control_bytes_needed(control.maxitems) > BigInt(mapped_size)) {
    return false; // Max item count won't fit in map.
  }
  if (control.nitems > control.maxitems) {
    return false; // Overfull.
  }
  return true;
}

/**
 * Compute the number of control-segment bytes needed to store a given
 * number of items.
 */
export function dsm_control_bytes_needed(nitems: number): bigint {
  return BigInt.asUintN(64, 16n + BigInt.asUintN(64, 40n * BigInt(nitems)));
}

export function make_main_region_dsm_handle(slot: number): dsm_handle {
  let handle: dsm_handle = 0;
  // We need to create a handle that doesn't collide with any existing extra
  // segment created by dsm_impl_op(), so we'll make it odd.  It also
  // mustn't collide with any other main area pseudo-segment, so we'll
  // include the slot number in some of the bits.  We also want to make an
  // effort to avoid newly created and recently destroyed handles from being
  // confused, so we'll make the rest of the bits random.
  handle = 1;
  handle = (handle | slot << 1 >>> 0) >>> 0;
  handle = (handle | (pg_prng_uint32(pg_global_prng_state) << pg_leftmost_one_pos32(dsm_control.maxitems) + 1) >>> 0) >>> 0;
  return handle;
}

export function is_main_region_dsm_handle(handle: dsm_handle): boolean {
  return (handle & 1) !== 0;
}

/** ResourceOwner callbacks */
export function ResOwnerReleaseDSM(res: Datum): void {
  const seg: dsm_segment = DatumGetPointer(res);
  seg.resowner = null;
  dsm_detach(seg);
}

export function ResOwnerPrintDSM(res: Datum): Ptr {
  const seg: dsm_segment = DatumGetPointer(res);
  return psprintf("dynamic shared memory segment %u", dsm_segment_handle(seg));
}
