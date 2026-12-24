// dsa.c
//   Dynamic shared memory areas.
//
// This module provides dynamic shared memory areas which are built on top of
// DSM segments.  While dsm.c allows segments of memory of shared memory to be
// created and shared between backends, it isn't designed to deal with small
// objects.  A DSA area is a shared memory heap usually backed by one or more
// DSM segments which can allocate memory using dsa_allocate() and dsa_free().
// Alternatively, it can be created in pre-existing shared memory, including a
// DSM segment, and then create extra DSM segments as required.  Unlike the
// regular system heap, it deals in pseudo-pointers which must be converted to
// backend-local pointers before they are dereferenced.  These pseudo-pointers
// can however be shared with other backends, and can be used to construct
// shared data structures.
//
// Each DSA area manages a set of DSM segments, adding new segments as
// required and detaching them when they are no longer needed.  Each segment
// contains a number of 4KB pages, a free page manager for tracking
// consecutive runs of free pages, and a page map for tracking the source of
// objects allocated on each page.  Allocation requests above 8KB are handled
// by choosing a segment and finding consecutive free pages in its free page
// manager.  Allocation requests for smaller sizes are handled using pools of
// objects of a selection of sizes.  Each pool consists of a number of 16 page
// (64KB) superblocks allocated in the same way as large objects.  Allocation
// of large objects and new superblocks is serialized by a single LWLock, but
// allocation of small objects from pre-existing superblocks uses one LWLock
// per pool.  Currently there is one pool, and therefore one lock, per size
// class.  Per-core pools to increase concurrency and strategies for reducing
// the resulting fragmentation are areas for future research.  Each superblock
// is managed with a 'span', which tracks the superblock's freelist.  Free
// requests are handled by looking in the page map to find which span an
// address was allocated from, so that small objects can be returned to the
// appropriate free list, and large object pages can be returned directly to
// the free page map.  When allocating, simple heuristics for selecting
// segments and superblocks try to encourage occupied memory to be
// concentrated, increasing the likelihood that whole superblocks can become
// empty and be returned to the free page manager, and whole segments can
// become empty and be returned to the operating system.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/mmgr/dsa.c
import { dsm_attach, dsm_create, dsm_detach, dsm_find_mapping, dsm_pin_mapping, dsm_pin_segment, dsm_segment_address, dsm_segment_handle, dsm_unpin_segment, on_dsm_detach } from '../../storage/ipc/dsm.ts';
import { LWLockAcquire, LWLockInitialize, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { FreePageManagerGet, FreePageManagerInitialize, FreePageManagerPut } from './freepage.ts';
import { CurrentResourceOwner, set_CurrentResourceOwner } from '../resowner/resowner.ts';
import { pg_leftmost_one_pos64 } from '../../../include/port/pg_bitutils.inline.ts';
import { DSM_HANDLE_INVALID } from '../../../include/storage/dsm_impl.ts';
import { LWLock, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { DSA_ALLOC_HUGE, DSA_ALLOC_NO_OOM, DSA_ALLOC_ZERO, DSA_HANDLE_INVALID, DSA_MAX_SEGMENT_SIZE, InvalidDsaPointer } from '../../../include/utils/dsa.ts';
import { FPM_PAGE_SIZE, FreePageManager } from '../../../include/utils/freepage.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, View, allocArray, allocator, arrAt, arrIn, asView, bare, byteArray, elemAt, fillAs, firstOf, indexOf, or64, readU16, reserve, reserved, setArr, shl64, sizeof, toBytes, xor64, zeroArr } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_read_barrier } from '../../../runtime/process.ts';
import { pg_fprintf, stderr } from '../../../runtime/stdio.ts';
import type { dsm_segment } from '../../storage/ipc/dsm.ts';
import type { dsm_handle } from '../../../include/storage/dsm_impl.ts';
import type { dsa_handle, dsa_pointer } from '../../../include/utils/dsa.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

export const DSA_SCLASS_SPAN_LARGE = 1;
export const DSA_SCLASS_BLOCK_OF_SPANS = 0;
export const DSA_SIZE_CLASS_MAP_QUANTUM = 8;
export const DSA_FULLNESS_CLASSES = 4;
export const DSA_NUM_SIZE_CLASSES = 38;
export const DSA_NUM_SEGMENT_BINS = 16;
export const DSA_SEGMENT_INDEX_NONE = 18446744073709551615;
export const DSA_SEGMENT_HEADER_MAGIC = 216163848;
export const DSA_MAX_SEGMENTS = 32;
export const DSA_SUPERBLOCK_SIZE = 65536;
export const DSA_SPAN_NOTHING_FREE = 65535;
export const DSA_PAGES_PER_SUPERBLOCK = 16;
export const DSA_NUM_SEGMENTS_AT_EACH_SIZE = 2;

export type dsa_segment_index = number;

/**
 * The header for an individual segment.  This lives at the start of each DSM
 * segment owned by a DSA area including the first segment (where it appears
 * as part of the dsa_area_control struct).
 */
export class dsa_segment_header extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get magic(): number { return this.$m.getU32(this.$o); }
  set magic(v: number) { this.$m.setU32(this.$o, v); }
  get usable_pages(): number { return this.$m.getUn64(this.$o + 8); }
  set usable_pages(v: number) { this.$m.setUn64(this.$o + 8, v); }
  get size(): number { return this.$m.getUn64(this.$o + 16); }
  set size(v: number) { this.$m.setUn64(this.$o + 16, v); }
  get prev(): number { return this.$m.getUn64(this.$o + 24); }
  set prev(v: number) { this.$m.setUn64(this.$o + 24, v); }
  get next(): number { return this.$m.getUn64(this.$o + 32); }
  set next(v: number) { this.$m.setUn64(this.$o + 32, v); }
  get bin(): number { return this.$m.getUn64(this.$o + 40); }
  set bin(v: number) { this.$m.setUn64(this.$o + 40, v); }
  get freed(): boolean { return this.$m.getBool(this.$o + 48); }
  set freed(v: boolean) { this.$m.setBool(this.$o + 48, v); }
  static of(p: any): dsa_segment_header { return p === null || p.constructor === dsa_segment_header ? p : p.$m !== undefined ? new dsa_segment_header(p.$m, p.$o) : asView(dsa_segment_header, p); }
  static at(p: Ptr, i: number): dsa_segment_header { return new dsa_segment_header(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): dsa_segment_header { return new dsa_segment_header(p.$m, p.$o + n); }
  static alloc(n: number = 56): dsa_segment_header { const o = reserve(n); return new dsa_segment_header(reserved, o); }
  static palloc(n: number = 56): dsa_segment_header { const o = allocator.take(allocator.current(), n); return new dsa_segment_header(reserved, o); }
  static $size = 56;
}

/**
 * Metadata for one superblock.
 *
 * For most blocks, span objects are stored out-of-line; that is, the span
 * object is not stored within the block itself.  But, as an exception, for a
 * "span of spans", the span object is stored "inline".  The allocation is
 * always exactly one page, and the dsa_area_span object is located at
 * the beginning of that page.  The size class is DSA_SCLASS_BLOCK_OF_SPANS,
 * and the remaining fields are used just as they would be in an ordinary
 * block.  We can't allocate spans out of ordinary superblocks because
 * creating an ordinary superblock requires us to be able to allocate a span
 * *first*.  Doing it this way avoids that circularity.
 */
export class dsa_area_span extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Containing pool. */
  get pool(): dsa_pointer { return this.$m.getU32(this.$o); }
  set pool(v: dsa_pointer) { this.$m.setU32(this.$o, v); }
  /** Previous span. */
  get prevspan(): dsa_pointer { return this.$m.getU32(this.$o + 4); }
  set prevspan(v: dsa_pointer) { this.$m.setU32(this.$o + 4, v); }
  /** Next span. */
  get nextspan(): dsa_pointer { return this.$m.getU32(this.$o + 8); }
  set nextspan(v: dsa_pointer) { this.$m.setU32(this.$o + 8, v); }
  /** Starting address. */
  get start(): dsa_pointer { return this.$m.getU32(this.$o + 12); }
  set start(v: dsa_pointer) { this.$m.setU32(this.$o + 12, v); }
  /** Length of span in pages. */
  get npages(): number { return this.$m.getUn64(this.$o + 16); }
  set npages(v: number) { this.$m.setUn64(this.$o + 16, v); }
  /** Size class. */
  get size_class(): number { return this.$m.getU16(this.$o + 24); }
  set size_class(v: number) { this.$m.setU16(this.$o + 24, v); }
  /** Maximum number of objects ever allocated. */
  get ninitialized(): number { return this.$m.getU16(this.$o + 26); }
  set ninitialized(v: number) { this.$m.setU16(this.$o + 26, v); }
  /** Number of objects currently allocatable. */
  get nallocatable(): number { return this.$m.getU16(this.$o + 28); }
  set nallocatable(v: number) { this.$m.setU16(this.$o + 28, v); }
  /** First object on free list. */
  get firstfree(): number { return this.$m.getU16(this.$o + 30); }
  set firstfree(v: number) { this.$m.setU16(this.$o + 30, v); }
  /** Maximum number of objects ever possible. */
  get nmax(): number { return this.$m.getU16(this.$o + 32); }
  set nmax(v: number) { this.$m.setU16(this.$o + 32, v); }
  /** Current fullness class. */
  get fclass(): number { return this.$m.getU16(this.$o + 34); }
  set fclass(v: number) { this.$m.setU16(this.$o + 34, v); }
  static of(p: any): dsa_area_span { return p === null || p.constructor === dsa_area_span ? p : p.$m !== undefined ? new dsa_area_span(p.$m, p.$o) : asView(dsa_area_span, p); }
  static at(p: Ptr, i: number): dsa_area_span { return new dsa_area_span(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): dsa_area_span { return new dsa_area_span(p.$m, p.$o + n); }
  static alloc(n: number = 40): dsa_area_span { const o = reserve(n); return new dsa_area_span(reserved, o); }
  static palloc(n: number = 40): dsa_area_span { const o = allocator.take(allocator.current(), n); return new dsa_area_span(reserved, o); }
  static $size = 40;
}

/**
 * A dsa_area_pool represents a set of objects of a given size class.
 *
 * Perhaps there should be multiple pools for the same size class for
 * contention avoidance, but for now there is just one!
 */
export class dsa_area_pool extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  spans$at(i: number): dsa_pointer { return this.$m.getU32(this.$o + 16 + i * 4); }
  spans$put(i: number, v: dsa_pointer): dsa_pointer { this.$m.setU32(this.$o + 16 + i * 4, v); return v; }
  get spans(): Arr<dsa_pointer> { return arrIn(this.$m, this.$o + 16, "u32", 4) as any; }
  set spans(v: Arr<dsa_pointer>) { setArr(this.spans, v, 4); }
  static of(p: any): dsa_area_pool { return p === null || p.constructor === dsa_area_pool ? p : p.$m !== undefined ? new dsa_area_pool(p.$m, p.$o) : asView(dsa_area_pool, p); }
  static at(p: Ptr, i: number): dsa_area_pool { return new dsa_area_pool(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): dsa_area_pool { return new dsa_area_pool(p.$m, p.$o + n); }
  static alloc(n: number = 32): dsa_area_pool { const o = reserve(n); return new dsa_area_pool(reserved, o); }
  static palloc(n: number = 32): dsa_area_pool { const o = allocator.take(allocator.current(), n); return new dsa_area_pool(reserved, o); }
  static $size = 32;
}

/**
 * The control block for an area.  This lives in shared memory, at the start of
 * the first DSM segment controlled by this area.
 */
export class dsa_area_control extends bare(dsa_segment_header) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get handle(): dsa_handle { return this.$m.getU32(this.$o + 56); }
  set handle(v: dsa_handle) { this.$m.setU32(this.$o + 56, v); }
  segment_handles$at(i: number): dsm_handle { return this.$m.getU32(this.$o + 60 + i * 4); }
  segment_handles$put(i: number, v: dsm_handle): dsm_handle { this.$m.setU32(this.$o + 60 + i * 4, v); return v; }
  get segment_handles(): Arr<dsm_handle> { return arrIn(this.$m, this.$o + 60, "u32", 32) as any; }
  set segment_handles(v: Arr<dsm_handle>) { setArr(this.segment_handles, v, 32); }
  segment_bins$at(i: number): number { return this.$m.getUn64(this.$o + 192 + i * 8); }
  segment_bins$put(i: number, v: number): number { this.$m.setUn64(this.$o + 192 + i * 8, v); return v; }
  get segment_bins(): Arr<number> { return arrIn(this.$m, this.$o + 192, "un64", 16) as any; }
  set segment_bins(v: Arr<number>) { setArr(this.segment_bins, v, 16); }
  get pools(): dsa_area_pool { return new dsa_area_pool(this.$m, this.$o + 320); }
  set pools(v: dsa_area_pool) { setArr(this.pools, v, 38); }
  get init_segment_size(): number { return this.$m.getUn64(this.$o + 1536); }
  set init_segment_size(v: number) { this.$m.setUn64(this.$o + 1536, v); }
  get max_segment_size(): number { return this.$m.getUn64(this.$o + 1544); }
  set max_segment_size(v: number) { this.$m.setUn64(this.$o + 1544, v); }
  get total_segment_size(): number { return this.$m.getUn64(this.$o + 1552); }
  set total_segment_size(v: number) { this.$m.setUn64(this.$o + 1552, v); }
  get max_total_segment_size(): number { return this.$m.getUn64(this.$o + 1560); }
  set max_total_segment_size(v: number) { this.$m.setUn64(this.$o + 1560, v); }
  get high_segment_index(): number { return this.$m.getUn64(this.$o + 1568); }
  set high_segment_index(v: number) { this.$m.setUn64(this.$o + 1568, v); }
  get refcnt(): number { return this.$m.getI32(this.$o + 1576); }
  set refcnt(v: number) { this.$m.setI32(this.$o + 1576, v); }
  get pinned(): boolean { return this.$m.getBool(this.$o + 1580); }
  set pinned(v: boolean) { this.$m.setBool(this.$o + 1580, v); }
  get freed_segment_counter(): number { return this.$m.getUn64(this.$o + 1584); }
  set freed_segment_counter(v: number) { this.$m.setUn64(this.$o + 1584, v); }
  get lwlock_tranche_id(): number { return this.$m.getI32(this.$o + 1592); }
  set lwlock_tranche_id(v: number) { this.$m.setI32(this.$o + 1592, v); }
  get lock(): LWLock { return new LWLock(this.$m, this.$o + 1596); }
  set lock(v: LWLock) { this.lock.$set(v); }
  static of(p: any): dsa_area_control { return p === null || p.constructor === dsa_area_control ? p : p.$m !== undefined ? new dsa_area_control(p.$m, p.$o) : asView(dsa_area_control, p); }
  static at(p: Ptr, i: number): dsa_area_control { return new dsa_area_control(p.$m, p.$o + i * 1616); }
  static from(p: Ptr, n: number): dsa_area_control { return new dsa_area_control(p.$m, p.$o + n); }
  static alloc(n: number = 1616): dsa_area_control { const o = reserve(n); return new dsa_area_control(reserved, o); }
  static palloc(n: number = 1616): dsa_area_control { const o = allocator.take(allocator.current(), n); return new dsa_area_control(reserved, o); }
  static $size = 1616;
}

/**
 * A dsa_segment_map is stored within the backend-private memory of each
 * individual backend.  It holds the base address of the segment within that
 * backend, plus the addresses of key objects within the segment.  Those
 * could instead be derived from the base address but it's handy to have them
 * around.
 */
export class dsa_segment_map extends Struct {
  /** DSM segment */
  segment: dsm_segment = null;
  /** Address at which segment is mapped */
  mapped_address: Ptr = null;
  /** Header (same as mapped_address) */
  header: dsa_segment_header = null;
  /** Free page manager within segment. */
  fpm: FreePageManager = null;
  /** Page map within segment. */
  pagemap: Arr<dsa_pointer> = null;
  $copy(s: any): void { this.segment = s.segment; this.mapped_address = s.mapped_address; this.header = s.header; this.fpm = s.fpm; this.pagemap = s.pagemap; }
  $clear(): void { this.segment = null; this.mapped_address = null; this.header = null; this.fpm = null; this.pagemap = null; }
  static at(p: dsa_segment_map, i: number): dsa_segment_map { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["segment", 0, "ptr", 0], ["mapped_address", 8, "ptr", 0], ["header", 16, "ptr", 0], ["fpm", 24, "ptr", 0], ["pagemap", 32, "ptr", 0]];
}

/**
 * Per-backend state for a storage area.  Backends obtain one of these by
 * creating an area or attaching to an existing one using a handle.  Each
 * process that needs to use an area uses its own object to track where the
 * segments are mapped.
 */
export class dsa_area extends Struct {
  control: dsa_area_control = null;
  resowner: ResourceOwnerData = null;
  segment_maps: dsa_segment_map[] = allocArray(dsa_segment_map, 32);
  high_segment_index: number = 0;
  freed_segment_counter: number = 0;
  $copy(s: any): void { this.control = s.control; this.resowner = s.resowner; setArr(this.segment_maps, s.segment_maps, 32); this.high_segment_index = s.high_segment_index; this.freed_segment_counter = s.freed_segment_counter; }
  $clear(): void { this.control = null; this.resowner = null; zeroArr(this.segment_maps, "obj", 32, null); this.high_segment_index = 0; this.freed_segment_counter = 0; }
  static at(p: dsa_area, i: number): dsa_area { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1312;
  static $layout: Layout = [["control", 0, "ptr", 0], ["resowner", 8, "ptr", 0], ["segment_maps", 16, "obj[]", 32, () => dsa_segment_map], ["high_segment_index", 1296, "un64", 0], ["freed_segment_counter", 1304, "un64", 0]];
}

/** For error reports. */
const $c = 'dsa.c';

// How many segments to create before we double the segment size.  If this is
// low, then there is likely to be a lot of wasted space in the largest
// segment.  If it is high, then we risk running out of segment slots (see
// dsm.c's limits on total number of segments), or limiting the total size
// an area can manage when using small pointers.

// The maximum number of DSM segments that an area can own, determined by
// the number of bits remaining (but capped at 1024).

// The bitmask for extracting the offset from a dsa_pointer.

// Number of pages (see FPM_PAGE_SIZE) per regular superblock.

// A magic number used as a sanity check for following DSM segments belonging
// to a DSA area (this number will be XORed with the area handle and
// the segment index).

// Build a dsa_pointer given a segment number and offset.

// Extract the segment number from a dsa_pointer.

// Extract the offset from a dsa_pointer.

// The type used for index segment indexes (zero based).

// Sentinel value for dsa_segment_index indicating 'none' or 'end'.

// How many bins of segments do we have?  The bins are used to categorize
// segments by their largest contiguous run of free pages.

/**
 * What is the lowest bin that holds segments that *might* have n contiguous
 * free pages?  There is no point in looking in segments in lower bins; they
 * definitely can't service a request for n free pages.
 */
export function contiguous_pages_to_segment_bin(n: number): number {
  let bin: number = 0;
  if (n === 0) {
    bin = 0;
  } else {
    bin = pg_leftmost_one_pos64(BigInt(n)) + 1;
  }
  return bin < 15 ? bin : 15;
}

// Macros for access to locks.
// The header for an individual segment.  This lives at the start of each DSM
// segment owned by a DSA area including the first segment (where it appears
// as part of the dsa_area_control struct).
// Sanity check magic value.
// Total number of pages in this segment (excluding metadata area).
// Total size of this segment in bytes.
// Index of the segment that precedes this one in the same segment bin, or
// DSA_SEGMENT_INDEX_NONE if this is the first one.
// Index of the segment that follows this one in the same segment bin, or
// DSA_SEGMENT_INDEX_NONE if this is the last one.
// The index of the bin that contains this segment.
// A flag raised to indicate that this segment is being returned to the
// operating system and has been unpinned.
// Metadata for one superblock.
//
// For most blocks, span objects are stored out-of-line; that is, the span
// object is not stored within the block itself.  But, as an exception, for a
// "span of spans", the span object is stored "inline".  The allocation is
// always exactly one page, and the dsa_area_span object is located at
// the beginning of that page.  The size class is DSA_SCLASS_BLOCK_OF_SPANS,
// and the remaining fields are used just as they would be in an ordinary
// block.  We can't allocate spans out of ordinary superblocks because
// creating an ordinary superblock requires us to be able to allocate a span
// *first*.  Doing it this way avoids that circularity.
// Containing pool.
// Previous span.
// Next span.
// Starting address.
// Length of span in pages.
// Size class.
// Maximum number of objects ever allocated.
// Number of objects currently allocatable.
// First object on free list.
// Maximum number of objects ever possible.
// Current fullness class.
// Given a pointer to an object in a span, access the index of the next free
// object in the same span (ie in the span's freelist) as an L-value.
// Small allocations are handled by dividing a single block of memory into
// many small objects of equal size.  The possible allocation sizes are
// defined by the following array.  Larger size classes are spaced more widely
// than smaller size classes.  We fudge the spacing for size classes >1kB to
// avoid space wastage: based on the knowledge that we plan to allocate 64kB
// blocks, we bump the maximum object size up to the largest multiple of
// 8 bytes that still lets us fit the same number of objects into one block.
//
// NB: Because of this fudging, if we were ever to use differently-sized blocks
// for small allocations, these size classes would need to be reworked to be
// optimal for the new size.
//
// NB: The optimal spacing for size classes, as well as the size of the blocks
// out of which small objects are allocated, is not a question that has one
// right answer.  Some allocators (such as tcmalloc) use more closely-spaced
// size classes than we do here, while others (like aset.c) use more
// widely-spaced classes.  Spacing the classes more closely avoids wasting
// memory within individual chunks, but also means a larger number of
// potentially-unfilled blocks.
export const dsa_size_classes: Arr<number> = new Uint16Array([dsa_area_span.$size, 0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 640, 768, 896, 1024, 1280, 1560, 1816, 2048, 2616, 3120, 3640, 4096, 5456, 6552, 7280, 8192]);

// special size classes
// 8 classes separated by 8 bytes
// 4 classes separated by 16 bytes
// 4 classes separated by 32 bytes
// 4 classes separated by 64 bytes
// 4 classes separated by 128 bytes
// 4 classes separated by ~256 bytes
// 4 classes separated by ~512 bytes
// 4 classes separated by ~1024 bytes
// Special size classes.
// The following lookup table is used to map the size of small objects
// (less than 1kB) onto the corresponding size class.  To use this table,
// round the size of the object up to the next multiple of 8 bytes, and then
// index into this array.
export const dsa_size_class_map: Ptr = byteArray([2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 14, 14, 15, 15, 15, 15, 16, 16, 16, 16, 17, 17, 17, 17, 18, 18, 18, 18, 18, 18, 18, 18, 19, 19, 19, 19, 19, 19, 19, 19, 20, 20, 20, 20, 20, 20, 20, 20, 21, 21, 21, 21, 21, 21, 21, 21, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 23, 23, 23, 23, 23, 23, 23, 23, 23, 23, 23, 23, 23, 23, 23, 23, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25], 128);

// Superblocks are binned by how full they are.  Generally, each fullness
// class corresponds to one quartile, but the block being used for
// allocations is always at the head of the list for fullness class 1,
// regardless of how full it really is.

// A dsa_area_pool represents a set of objects of a given size class.
//
// Perhaps there should be multiple pools for the same size class for
// contention avoidance, but for now there is just one!

// A lock protecting access to this pool.

// A set of linked lists of spans, arranged by fullness.

// Should we pad this out to a cacheline boundary?

// The control block for an area.  This lives in shared memory, at the start of
// the first DSM segment controlled by this area.

// The segment header for the first segment.

// The handle for this area.

// The handles of the segments owned by this area.

// Lists of segments, binned by maximum contiguous run of free pages.

// The object pools for each size class.

// initial allocation segment size

// maximum allocation segment size

// The total size of all active segments.

// The maximum total size of backing storage we are allowed.

// Highest used segment index in the history of this area.

// The reference count for this area.

// A flag indicating that this area has been pinned.

// The number of times that segments have been freed.

// The LWLock tranche ID.

// The general lock (protects everything except object pools).

// Given a pointer to a pool, find a dsa_pointer.

// A dsa_segment_map is stored within the backend-private memory of each
// individual backend.  It holds the base address of the segment within that
// backend, plus the addresses of key objects within the segment.  Those
// could instead be derived from the base address but it's handy to have them
// around.

// DSM segment

// Address at which segment is mapped

// Header (same as mapped_address)

// Free page manager within segment.

// Page map within segment.

// Per-backend state for a storage area.  Backends obtain one of these by
// creating an area or attaching to an existing one using a handle.  Each
// process that needs to use an area uses its own object to track where the
// segments are mapped.

// Pointer to the control object in shared memory.

// All the mappings are owned by this.  The dsa_area itself is not
// directly tracked by the ResourceOwner, but the effect is the same. NULL
// if the attachment has session lifespan, i.e if dsa_pin_mapping() has
// been called.

// This backend's array of segment maps, ordered by segment index
// corresponding to control->segment_handles.  Some of the area's segments
// may not be mapped in this backend yet, and some slots may have been
// freed and need to be detached; these operations happen on demand.

// The highest segment index this backend has ever mapped.

// The last observed freed_segment_counter.

// Given a pointer to a segment_map, obtain a segment index number.

/**
 * Create a new shared area in a new DSM segment.  Further DSM segments will
 * be allocated as required to extend the available space.
 *
 * We can't allocate a LWLock tranche_id within this function, because tranche
 * IDs are a scarce resource; there are only 64k available, using low numbers
 * when possible matters, and we have no provision for recycling them.  So,
 * we require the caller to provide one.
 */
export function dsa_create_ext(tranche_id: number, init_segment_size: number, max_segment_size: number): dsa_area {
  let segment: dsm_segment = null;
  let area: dsa_area = null;
  // Create the DSM segment that will hold the shared control object and the
  // first segment of usable space.
  segment = dsm_create(init_segment_size, 0);
  // All segments backing this area are pinned, so that DSA can explicitly
  // control their lifetime (otherwise a newly created segment belonging to
  // this area might be freed when the only backend that happens to have it
  // mapped in ends, corrupting the area).
  dsm_pin_segment(segment);
  // Create a new DSA area with the control object in this segment.
  area = create_internal(dsm_segment_address(segment), init_segment_size, tranche_id, dsm_segment_handle(segment), segment, init_segment_size, max_segment_size);
  // Clean up when the control segment detaches.
  on_dsm_detach(segment, dsa_on_dsm_detach_release_in_place, dsm_segment_address(segment) ?? 0);
  return area;
}

/**
 * Create a new shared area in an existing shared memory space, which may be
 * either DSM or Postmaster-initialized memory.  DSM segments will be
 * allocated as required to extend the available space, though that can be
 * prevented with dsa_set_size_limit(area, size) using the same size provided
 * to dsa_create_in_place.
 *
 * Areas created in-place must eventually be released by the backend that
 * created them and all backends that attach to them.  This can be done
 * explicitly with dsa_release_in_place, or, in the special case that 'place'
 * happens to be in a pre-existing DSM segment, by passing in a pointer to the
 * segment so that a detach hook can be registered with the containing DSM
 * segment.
 *
 * See dsa_create() for a note about the tranche arguments.
 */
export function dsa_create_in_place_ext(place: any, size: number, tranche_id: number, segment: dsm_segment, init_segment_size: number, max_segment_size: number): dsa_area {
  let area: dsa_area = null;
  area = create_internal(place, size, tranche_id, DSM_HANDLE_INVALID, null, init_segment_size, max_segment_size);
  // Clean up when the control segment detaches, if a containing DSM segment
  // was provided.
  if (segment !== null) {
    on_dsm_detach(segment, dsa_on_dsm_detach_release_in_place, place ?? 0);
  }
  return area;
}

/**
 * Obtain a handle that can be passed to other processes so that they can
 * attach to the given area.  Cannot be called for areas created with
 * dsa_create_in_place.
 */
export function dsa_get_handle(area: dsa_area): dsa_handle {
  return area.control.handle;
}

/**
 * Attach to an area given a handle generated (possibly in another process) by
 * dsa_get_handle.  The area must have been created with dsa_create (not
 * dsa_create_in_place).
 */
export function dsa_attach(handle: dsa_handle): dsa_area {
  let segment: dsm_segment = null;
  let area: dsa_area = null;
  // An area handle is really a DSM segment handle for the first segment, so
  // we go ahead and attach to that.
  segment = dsm_attach(handle);
  if (segment === null) {
    throw ereport(21, $c, 521, 'dsa_attach')(errcode(325), errmsg("could not attach to dynamic shared area"));
  }
  area = attach_internal(dsm_segment_address(segment), segment, handle);
  // Clean up when the control segment detaches.
  on_dsm_detach(segment, dsa_on_dsm_detach_release_in_place, dsm_segment_address(segment) ?? 0);
  return area;
}

/**
 * Returns whether the area with the given handle was already attached by the
 * current process.  The area must have been created with dsa_create (not
 * dsa_create_in_place).
 */
export function dsa_is_attached(handle: dsa_handle): boolean {
  // An area handle is really a DSM segment handle for the first segment, so
  // we can just search for that.
  return dsm_find_mapping(handle) !== null;
}

/**
 * Attach to an area that was created with dsa_create_in_place.  The caller
 * must somehow know the location in memory that was used when the area was
 * created, though it may be mapped at a different virtual address in this
 * process.
 *
 * See dsa_create_in_place for note about releasing in-place areas, and the
 * optional 'segment' argument which can be provided to allow automatic
 * release if the containing memory happens to be a DSM segment.
 */
export function dsa_attach_in_place(place: any, segment: dsm_segment): dsa_area {
  let area: dsa_area = null;
  area = attach_internal(place, null, DSA_HANDLE_INVALID);
  // Clean up when the control segment detaches, if a containing DSM segment
  // was provided.
  if (segment !== null) {
    on_dsm_detach(segment, dsa_on_dsm_detach_release_in_place, place ?? 0);
  }
  return area;
}

/**
 * Release a DSA area that was produced by dsa_create_in_place or
 * dsa_attach_in_place.  The 'segment' argument is ignored but provides an
 * interface suitable for on_dsm_detach, for the convenience of users who want
 * to create a DSA segment inside an existing DSM segment and have it
 * automatically released when the containing DSM segment is detached.
 * 'place' should be the address of the place where the area was created.
 *
 * This callback is automatically registered for the DSM segment containing
 * the control object of in-place areas when a segment is provided to
 * dsa_create_in_place or dsa_attach_in_place, and also for all areas created
 * with dsa_create.
 */
export function dsa_on_dsm_detach_release_in_place(segment: dsm_segment, place: Datum): void {
  dsa_release_in_place(DatumGetPointer(place));
}

/**
 * Release a DSA area that was produced by dsa_create_in_place or
 * dsa_attach_in_place.  The 'code' argument is ignored but provides an
 * interface suitable for on_shmem_exit or before_shmem_exit, for the
 * convenience of users who want to create a DSA segment inside shared memory
 * other than a DSM segment and have it automatically release at backend exit.
 * 'place' should be the address of the place where the area was created.
 */
export function dsa_on_shmem_exit_release_in_place(code: number, place: Datum): void {
  dsa_release_in_place(DatumGetPointer(place));
}

/**
 * Release a DSA area that was produced by dsa_create_in_place or
 * dsa_attach_in_place.  It is preferable to use one of the 'dsa_on_XXX'
 * callbacks so that this is managed automatically, because failure to release
 * an area created in-place leaks its segments permanently.
 *
 * This is also called automatically for areas produced by dsa_create or
 * dsa_attach as an implementation detail.
 */
export function dsa_release_in_place(place: any): void {
  const control: dsa_area_control = dsa_area_control.of(place);
  let i: number = 0;
  LWLockAcquire(control.lock, LW_EXCLUSIVE);
  if (--control.refcnt === 0) {
    for (i = 0; i <= control.high_segment_index; ++i) {
      let handle: dsm_handle = 0;
      handle = control.segment_handles$at(i);
      if (handle !== DSM_HANDLE_INVALID) {
        dsm_unpin_segment(handle);
      }
    }
  }
  LWLockRelease(control.lock);
}

/**
 * Keep a DSA area attached until end of session or explicit detach.
 *
 * By default, areas are owned by the current resource owner, which means they
 * are detached automatically when that scope ends.
 */
export function dsa_pin_mapping(area: dsa_area): void {
  let i: number = 0;
  if (area.resowner !== null) {
    area.resowner = null;
    for (i = 0; i <= area.high_segment_index; ++i) {
      if (area.segment_maps[i].segment !== null) {
        dsm_pin_mapping(area.segment_maps[i].segment);
      }
    }
  }
}

/**
 * Allocate memory in this storage area.  The return value is a dsa_pointer
 * that can be passed to other processes, and converted to a local pointer
 * with dsa_get_address.  'flags' is a bitmap which should be constructed
 * from the following values:
 *
 * DSA_ALLOC_HUGE allows allocations >= 1GB.  Otherwise, such allocations
 * will result in an ERROR.
 *
 * DSA_ALLOC_NO_OOM causes this function to return InvalidDsaPointer when
 * no memory is available or a size limit established by dsa_set_size_limit
 * would be exceeded.  Otherwise, such allocations will result in an ERROR.
 *
 * DSA_ALLOC_ZERO causes the allocated memory to be zeroed.  Otherwise, the
 * contents of newly-allocated memory are indeterminate.
 *
 * These flags correspond to similarly named flags used by
 * MemoryContextAllocExtended().  See also the macros dsa_allocate and
 * dsa_allocate0 which expand to a call to this function with commonly used
 * flags.
 */
export function dsa_allocate_extended(area: dsa_area, size: number, flags: number): dsa_pointer {
  let size_class: number = 0;
  let start_pointer: dsa_pointer = 0;
  let segment_map: dsa_segment_map = null;
  let result: dsa_pointer = 0;
  // Sanity check on huge individual allocation size.
  if ((flags & DSA_ALLOC_HUGE) !== 0 && !(size <= 9223372036854775807) || (flags & DSA_ALLOC_HUGE) === 0 && !(size <= 0x3fffffff)) {
    throw elog(21, $c, 698, 'dsa_allocate_extended')("invalid DSA memory alloc request size %zu", size);
  }
  // If bigger than the largest size class, just grab a run of pages from
  // the free page manager, instead of allocating an object from a pool.
  // There will still be a span, but it's a special class of span that
  // manages this whole allocation and simply gives all pages back to the
  // free page manager when dsa_free is called.
  if (size > dsa_size_classes[37]) {
    const npages: number = Math.trunc((size + 4096 - 1) / 4096);
    const first_page = [0];
    let span_pointer: dsa_pointer = 0;
    const pool: dsa_area_pool = dsa_area_pool.at(area.control.pools, DSA_SCLASS_SPAN_LARGE);
    // Obtain a span object.
    span_pointer = alloc_object(area, DSA_SCLASS_BLOCK_OF_SPANS);
    if (span_pointer === 0) {
      // Raise error unless asked not to.
      if ((flags & DSA_ALLOC_NO_OOM) === 0) {
        throw ereport(21, $c, 720, 'dsa_allocate_extended')(errcode(8389), errmsg("out of memory"), errdetail("Failed on DSA request of size %zu.", size));
      }
      return InvalidDsaPointer;
    }
    LWLockAcquire(area.control.lock, LW_EXCLUSIVE);
    // Find a segment from which to allocate.
    segment_map = get_best_segment(area, npages);
    if (segment_map === null) {
      segment_map = make_new_segment(area, npages);
    }
    if (segment_map === null) {
      // Can't make any more segments: game over.
      LWLockRelease(area.control.lock);
      dsa_free(area, span_pointer);
      // Raise error unless asked not to.
      if ((flags & DSA_ALLOC_NO_OOM) === 0) {
        throw ereport(21, $c, 742, 'dsa_allocate_extended')(errcode(8389), errmsg("out of memory"), errdetail("Failed on DSA request of size %zu.", size));
      }
      return InvalidDsaPointer;
    }
    // Ask the free page manager for a run of pages.  This should always
    // succeed, since both get_best_segment and make_new_segment should
    // only return a non-NULL pointer if it actually contains enough
    // contiguous freespace.  If it does fail, something in our backend
    // private state is out of whack, so use FATAL to kill the process.
    if (!FreePageManagerGet(segment_map.fpm, npages, first_page)) {
      throw elog(22, $c, 758, 'dsa_allocate_extended')("dsa_allocate could not find %zu free pages", npages);
    }
    LWLockRelease(area.control.lock);
    start_pointer = or64((indexOf(segment_map) - indexOf(area.segment_maps[0]) >>> 0 << 27) >>> 0, first_page[0] * 4096) >>> 0;
    // Initialize span and pagemap.
    LWLockAcquire(dsa_area_pool.at(area.control.pools, 1), LW_EXCLUSIVE);
    init_span(area, span_pointer, pool, start_pointer, npages, DSA_SCLASS_SPAN_LARGE);
    segment_map.pagemap[first_page[0]] = span_pointer;
    LWLockRelease(dsa_area_pool.at(area.control.pools, 1));
    // Zero-initialize the memory if requested.
    if ((flags & DSA_ALLOC_ZERO) !== 0) {
      fillAs(dsa_get_address(area, start_pointer), "any", 0, size);
    }
    return start_pointer;
  }
  // Map allocation to a size class.
  if (size < 128 * DSA_SIZE_CLASS_MAP_QUANTUM) {
    let mapidx: number = 0;
    // For smaller sizes we have a lookup table...
    mapidx = Math.trunc((size + DSA_SIZE_CLASS_MAP_QUANTUM - 1) / DSA_SIZE_CLASS_MAP_QUANTUM) - 1 | 0;
    size_class = dsa_size_class_map.$m.u8[dsa_size_class_map.$o + mapidx];
  } else {
    let min: number = 0;
    let max: number = 0;
    // ... and for the rest we search by binary chop.
    min = dsa_size_class_map.$m.u8[dsa_size_class_map.$o + 127];
    max = 37;
    while (min < max) {
      const mid: number = Math.trunc((min + max) / 2) & 0xffff;
      const class_size: number = dsa_size_classes[mid];
      if (class_size < size) {
        min = mid + 1 & 0xffff;
      } else {
        max = mid;
      }
    }
    size_class = min;
  }
  // Attempt to allocate an object from the appropriate pool.
  result = alloc_object(area, size_class);
  // Check for failure to allocate.
  if (result === 0) {
    // Raise error unless asked not to.
    if ((flags & DSA_ALLOC_NO_OOM) === 0) {
      throw ereport(21, $c, 823, 'dsa_allocate_extended')(errcode(8389), errmsg("out of memory"), errdetail("Failed on DSA request of size %zu.", size));
    }
    return InvalidDsaPointer;
  }
  // Zero-initialize the memory if requested.
  if ((flags & DSA_ALLOC_ZERO) !== 0) {
    fillAs(dsa_get_address(area, result), "any", 0, size);
  }
  return result;
}

/** Free memory obtained with dsa_allocate. */
export function dsa_free(area: dsa_area, dp: dsa_pointer): void {
  let segment_map: dsa_segment_map = null;
  let pageno: number = 0;
  let span_pointer: dsa_pointer = 0;
  let span: dsa_area_span = null;
  let superblock: Ptr = null;
  let object: Ptr = null;
  let size: number = 0;
  let size_class: number = 0;
  // Make sure we don't have a stale segment in the slot 'dp' refers to.
  check_for_freed_segments(area);
  // Locate the object, span and pool.
  segment_map = get_segment_by_index(area, dp >>> 27);
  pageno = ((dp & 134217727) / FPM_PAGE_SIZE) >>> 0 | 0;
  span_pointer = segment_map.pagemap[pageno];
  span = dsa_area_span.of(dsa_get_address(area, span_pointer));
  superblock = dsa_get_address(area, span.start);
  object = dsa_get_address(area, dp);
  size_class = span.size_class;
  size = dsa_size_classes[size_class];
  // Special case for large objects that live in a special span: we return
  // those pages directly to the free page manager and free the span.
  if (span.size_class === DSA_SCLASS_SPAN_LARGE) {
    // Give pages back to free page manager.
    LWLockAcquire(area.control.lock, LW_EXCLUSIVE);
    FreePageManagerPut(segment_map.fpm, ((span.start & 134217727) / FPM_PAGE_SIZE) >>> 0, span.npages);
    // Move segment to appropriate bin if necessary.
    rebin_segment(area, segment_map);
    LWLockRelease(area.control.lock);
    // Unlink span.
    LWLockAcquire(dsa_area_pool.at(area.control.pools, 1), LW_EXCLUSIVE);
    unlink_span(area, span);
    LWLockRelease(dsa_area_pool.at(area.control.pools, 1));
    // Free the span object so it can be reused.
    dsa_free(area, span_pointer);
    return;
  }
  LWLockAcquire(dsa_area_pool.at(area.control.pools, size_class), LW_EXCLUSIVE);
  // Put the object on the span's freelist.
  arrAt(object, "u16")[0] = span.firstfree;
  span.firstfree = Math.trunc((object.$o - superblock.$o) / size) & 0xffff;
  span.nallocatable = span.nallocatable + 1;
  // See if the span needs to moved to a different fullness class, or be
  // freed so its pages can be given back to the segment.
  if (span.nallocatable === 1 && span.fclass === DSA_FULLNESS_CLASSES - 1) {
    // The block was completely full and is located in the
    // highest-numbered fullness class, which is never scanned for free
    // chunks.  We must move it to the next-lower fullness class.
    unlink_span(area, span);
    add_span_to_fullness_class(area, span, span_pointer, DSA_FULLNESS_CLASSES - 2);
    // If this is the only span, and there is no active span, then we
    // should probably move this span to fullness class 1.  (Otherwise if
    // you allocate exactly all the objects in the only span, it moves to
    // class 3, then you free them all, it moves to 2, and then is given
    // back, leaving no active span).
  } else if (span.nallocatable === span.nmax && (span.fclass !== 1 || span.prevspan !== InvalidDsaPointer)) {
    // This entire block is free, and it's not the active block for this
    // size class.  Return the memory to the free page manager. We don't
    // do this for the active block to prevent hysteresis: if we
    // repeatedly allocate and free the only chunk in the active block, it
    // will be very inefficient if we deallocate and reallocate the block
    // every time.
    destroy_superblock(area, span_pointer);
  }
  LWLockRelease(dsa_area_pool.at(area.control.pools, size_class));
}

/**
 * Obtain a backend-local address for a dsa_pointer.  'dp' must point to
 * memory allocated by the given area (possibly in another process) that
 * hasn't yet been freed.  This may cause a segment to be mapped into the
 * current process if required, and may cause freed segments to be unmapped.
 */
export function dsa_get_address(area: dsa_area, dp: dsa_pointer): any {
  let index: number = 0;
  let offset: number = 0;
  // Convert InvalidDsaPointer to NULL.
  if (dp === 0) {
    return null;
  }
  // Process any requests to detach from freed segments.
  check_for_freed_segments(area);
  // Break the dsa_pointer into its components.
  index = dp >>> 27;
  offset = dp & 134217727;
  // Check if we need to cause this segment to be mapped in.
  if (area.segment_maps[index].mapped_address === null) {
    // Call for effect (we don't need the result).
    get_segment_by_index(area, index);
  }
  return area.segment_maps[index].mapped_address.$add(offset);
}

/**
 * Pin this area, so that it will continue to exist even if all backends
 * detach from it.  In that case, the area can still be reattached to if a
 * handle has been recorded somewhere.
 */
export function dsa_pin(area: dsa_area): void {
  LWLockAcquire(area.control.lock, LW_EXCLUSIVE);
  if (area.control.pinned) {
    LWLockRelease(area.control.lock);
    throw elog(21, $c, 996, 'dsa_pin')("dsa_area already pinned");
  }
  area.control.pinned = true;
  ++area.control.refcnt;
  LWLockRelease(area.control.lock);
}

/**
 * Undo the effects of dsa_pin, so that the given area can be freed when no
 * backends are attached to it.  May be called only if dsa_pin has been
 * called.
 */
export function dsa_unpin(area: dsa_area): void {
  LWLockAcquire(area.control.lock, LW_EXCLUSIVE);
  if (!area.control.pinned) {
    LWLockRelease(area.control.lock);
    throw elog(21, $c, 1016, 'dsa_unpin')("dsa_area not pinned");
  }
  area.control.pinned = false;
  --area.control.refcnt;
  LWLockRelease(area.control.lock);
}

/**
 * Set the total size limit for this area.  This limit is checked whenever new
 * segments need to be allocated from the operating system.  If the new size
 * limit is already exceeded, this has no immediate effect.
 *
 * Note that the total virtual memory usage may be temporarily larger than
 * this limit when segments have been freed, but not yet detached by all
 * backends that have attached to them.
 */
export function dsa_set_size_limit(area: dsa_area, limit: number): void {
  LWLockAcquire(area.control.lock, LW_EXCLUSIVE);
  area.control.max_total_segment_size = limit;
  LWLockRelease(area.control.lock);
}

/** Return the total size of all active segments */
export function dsa_get_total_size(area: dsa_area): number {
  let size: number = 0;
  LWLockAcquire(area.control.lock, LW_SHARED);
  size = area.control.total_segment_size;
  LWLockRelease(area.control.lock);
  return size;
}

/**
 * Same as dsa_get_total_size(), but accepts a DSA handle.  The area must have
 * been created with dsa_create (not dsa_create_in_place).
 */
export function dsa_get_total_size_from_handle(handle: dsa_handle): number {
  let size: number = 0;
  let already_attached: boolean = false;
  let segment: dsm_segment = null;
  let control: dsa_area_control = null;
  already_attached = dsa_is_attached(handle);
  if (already_attached) {
    segment = dsm_find_mapping(handle);
  } else {
    segment = dsm_attach(handle);
  }
  if (segment === null) {
    throw ereport(21, $c, 1072, 'dsa_get_total_size_from_handle')(errcode(325), errmsg("could not attach to dynamic shared area"));
  }
  control = dsa_area_control.of(dsm_segment_address(segment));
  LWLockAcquire(control.lock, LW_SHARED);
  size = control.total_segment_size;
  LWLockRelease(control.lock);
  if (!already_attached) {
    dsm_detach(segment);
  }
  return size;
}

/**
 * Aggressively free all spare memory in the hope of returning DSM segments to
 * the operating system.
 */
export function dsa_trim(area: dsa_area): void {
  let size_class: number = 0;
  // Trim in reverse pool order so we get to the spans-of-spans last, just
  // in case any become entirely free while processing all the other pools.
  for (size_class = DSA_NUM_SIZE_CLASSES - 1; size_class >= 0; --size_class) {
    const pool: dsa_area_pool = dsa_area_pool.at(area.control.pools, size_class);
    let span_pointer: dsa_pointer = 0;
    if (size_class === DSA_SCLASS_SPAN_LARGE) {
      // Large object frees give back segments aggressively already.
      continue;
    }
    // Search fullness class 1 only.  That is where we expect to find an
    // entirely empty superblock (entirely empty superblocks in other
    // fullness classes are returned to the free page map by dsa_free).
    LWLockAcquire(dsa_area_pool.at(area.control.pools, size_class), LW_EXCLUSIVE);
    span_pointer = pool.spans$at(1);
    while (span_pointer !== 0) {
      const span: dsa_area_span = dsa_area_span.of(dsa_get_address(area, span_pointer));
      const next: dsa_pointer = span.nextspan;
      if (span.nallocatable === span.nmax) {
        destroy_superblock(area, span_pointer);
      }
      span_pointer = next;
    }
    LWLockRelease(dsa_area_pool.at(area.control.pools, size_class));
  }
}

/**
 * Print out debugging information about the internal state of the shared
 * memory area.
 */
export function dsa_dump(area: dsa_area): void {
  let i: number = 0;
  let j: number = 0;
  // Note: This gives an inconsistent snapshot as it acquires and releases
  // individual locks as it goes...
  LWLockAcquire(area.control.lock, LW_EXCLUSIVE);
  check_for_freed_segments_locked(area);
  pg_fprintf(stderr, "dsa_area handle %x:\n", area.control.handle);
  pg_fprintf(stderr, "  max_total_segment_size: %zu\n", area.control.max_total_segment_size);
  pg_fprintf(stderr, "  total_segment_size: %zu\n", area.control.total_segment_size);
  pg_fprintf(stderr, "  refcnt: %d\n", area.control.refcnt);
  pg_fprintf(stderr, "  pinned: %c\n", area.control.pinned ? 116 /* 't' */ : 102 /* 'f' */);
  pg_fprintf(stderr, "  segment bins:\n");
  for (i = 0; i < DSA_NUM_SEGMENT_BINS; ++i) {
    if (area.control.segment_bins$at(i) !== DSA_SEGMENT_INDEX_NONE) {
      let segment_index: number = 0;
      if (i === 0) {
        pg_fprintf(stderr, "    segment bin %zu (no contiguous free pages):\n", i);
      } else {
        pg_fprintf(stderr, "    segment bin %zu (at least %d contiguous pages free):\n", i, 1 << i - 1);
      }
      segment_index = area.control.segment_bins$at(i);
      while (segment_index !== DSA_SEGMENT_INDEX_NONE) {
        let segment_map: dsa_segment_map = null;
        segment_map = get_segment_by_index(area, segment_index);
        pg_fprintf(stderr, "      segment index %zu, usable_pages = %zu, contiguous_pages = %zu, mapped at %p\n", segment_index, segment_map.header.usable_pages, segment_map.fpm.contiguous_pages, segment_map.mapped_address);
        segment_index = segment_map.header.next;
      }
    }
  }
  LWLockRelease(area.control.lock);
  pg_fprintf(stderr, "  pools:\n");
  for (i = 0; i < DSA_NUM_SIZE_CLASSES; ++i) {
    let found: boolean = false;
    LWLockAcquire(dsa_area_pool.at(area.control.pools, i), LW_EXCLUSIVE);
    for (j = 0; j < DSA_FULLNESS_CLASSES; ++j) {
      if (dsa_area_pool.at(area.control.pools, i).spans$at(j) !== 0) {
        found = true;
      }
    }
    if (found) {
      if (i === DSA_SCLASS_BLOCK_OF_SPANS) {
        pg_fprintf(stderr, "    pool for blocks of span objects:\n");
      } else if (i === DSA_SCLASS_SPAN_LARGE) {
        pg_fprintf(stderr, "    pool for large object spans:\n");
      } else {
        pg_fprintf(stderr, "    pool for size class %zu (object size %hu bytes):\n", i, dsa_size_classes[i]);
      }
      for (j = 0; j < DSA_FULLNESS_CLASSES; ++j) {
        if (!(dsa_area_pool.at(area.control.pools, i).spans$at(j) !== 0)) {
          pg_fprintf(stderr, "      fullness class %zu is empty\n", j);
        } else {
          let span_pointer: dsa_pointer = dsa_area_pool.at(area.control.pools, i).spans$at(j);
          pg_fprintf(stderr, "      fullness class %zu:\n", j);
          while (span_pointer !== 0) {
            let span: dsa_area_span = null;
            span = dsa_area_span.of(dsa_get_address(area, span_pointer));
            pg_fprintf(stderr, "        span descriptor at %08x, superblock at %08x, pages = %zu, objects free = %hu/%hu\n", span_pointer, span.start, span.npages, span.nallocatable, span.nmax);
            span_pointer = span.nextspan;
          }
        }
      }
    }
    LWLockRelease(dsa_area_pool.at(area.control.pools, i));
  }
}

/**
 * Return the smallest size that you can successfully provide to
 * dsa_create_in_place.
 */
export function dsa_minimum_size(): number {
  let size: number = 0;
  let pages: number = 0;
  size = 2712;
  // Figure out how many pages we need, including the page map...
  while (Math.trunc((size + FPM_PAGE_SIZE - 1) / FPM_PAGE_SIZE) > pages) {
    ++pages;
    size += 4;
  }
  return pages * FPM_PAGE_SIZE;
}

/** Workhorse function for dsa_create and dsa_create_in_place. */
export function create_internal(place: any, size: number, tranche_id: number, control_handle: dsm_handle, control_segment: dsm_segment, init_segment_size: number, max_segment_size: number): dsa_area {
  let control: dsa_area_control = null;
  let area: dsa_area = null;
  let segment_map: dsa_segment_map = null;
  let usable_pages: number = 0;
  let total_pages: number = 0;
  let metadata_bytes: number = 0;
  let i: number = 0;
  // Check the initial and maximum block sizes
  // Sanity check on the space we have to work in.
  if (size < dsa_minimum_size()) {
    throw elog(21, $c, 1289, 'create_internal')("dsa_area space must be at least %zu, but %zu provided", dsa_minimum_size(), size);
  }
  // Now figure out how much space is usable
  total_pages = Math.trunc(size / FPM_PAGE_SIZE);
  metadata_bytes = 2712 + total_pages * 4;
  // Add padding up to next page boundary.
  if (metadata_bytes % FPM_PAGE_SIZE !== 0) {
    metadata_bytes += FPM_PAGE_SIZE - metadata_bytes % FPM_PAGE_SIZE;
  }
  usable_pages = Math.trunc((size - metadata_bytes) / FPM_PAGE_SIZE);
  // Initialize the dsa_area_control object located at the start of the
  // space.
  control = dsa_area_control.of(place);
  fillAs(place, "any", 0, sizeof(dsa_area_control));
  control.$m.setU32(control.$o /* segment_header.magic */, ((DSA_SEGMENT_HEADER_MAGIC ^ control_handle) >>> 0 ^ 0) >>> 0);
  control.$m.setUn64(control.$o + 32 /* segment_header.next */, DSA_SEGMENT_INDEX_NONE);
  control.$m.setUn64(control.$o + 24 /* segment_header.prev */, DSA_SEGMENT_INDEX_NONE);
  control.$m.setUn64(control.$o + 8 /* segment_header.usable_pages */, usable_pages);
  control.$m.setBool(control.$o + 48 /* segment_header.freed */, false);
  control.$m.setUn64(control.$o + 16 /* segment_header.size */, size);
  control.handle = control_handle;
  control.init_segment_size = init_segment_size;
  control.max_segment_size = max_segment_size;
  control.max_total_segment_size = -1;
  control.total_segment_size = size;
  control.segment_handles$put(0, control_handle);
  for (i = 0; i < DSA_NUM_SEGMENT_BINS; ++i) {
    control.segment_bins$put(i, DSA_SEGMENT_INDEX_NONE);
  }
  control.refcnt = 1;
  control.lwlock_tranche_id = tranche_id;
  // Create the dsa_area object that this backend will use to access the
  // area.  Other backends will need to obtain their own dsa_area object by
  // attaching.
  area = new dsa_area();
  area.control = control;
  area.resowner = CurrentResourceOwner;
  fillAs(firstOf(area.segment_maps), "obj", 0, dsa_segment_map.$size * DSA_MAX_SEGMENTS);
  area.high_segment_index = 0;
  area.freed_segment_counter = 0;
  LWLockInitialize(control.lock, control.lwlock_tranche_id);
  for (i = 0; i < DSA_NUM_SIZE_CLASSES; ++i) {
    LWLockInitialize(dsa_area_pool.at(area.control.pools, i), control.lwlock_tranche_id);
  }
  // Set up the segment map for this process's mapping.
  segment_map = area.segment_maps[0];
  segment_map.segment = control_segment;
  segment_map.mapped_address = toBytes(place);
  segment_map.header = dsa_segment_header.of(place);
  segment_map.fpm = FreePageManager.from(segment_map.mapped_address, 1616);
  segment_map.pagemap = arrAt(segment_map.mapped_address.$add(1616 + 1096), "u32");
  // Set up the free page map.
  FreePageManagerInitialize(segment_map.fpm, segment_map.mapped_address);
  // There can be 0 usable pages if size is dsa_minimum_size().
  if (usable_pages > 0) {
    FreePageManagerPut(segment_map.fpm, Math.trunc(metadata_bytes / FPM_PAGE_SIZE), usable_pages);
  }
  // Put this segment into the appropriate bin.
  control.segment_bins$put(contiguous_pages_to_segment_bin(usable_pages), 0);
  segment_map.header.bin = contiguous_pages_to_segment_bin(usable_pages);
  return area;
}

/** Workhorse function for dsa_attach and dsa_attach_in_place. */
export function attach_internal(place: any, segment: dsm_segment, handle: dsa_handle): dsa_area {
  let control: dsa_area_control = null;
  let area: dsa_area = null;
  let segment_map: dsa_segment_map = null;
  control = dsa_area_control.of(place);
  // Build the backend-local area object.
  area = new dsa_area();
  area.control = control;
  area.resowner = CurrentResourceOwner;
  fillAs(area.segment_maps[0], "obj", 0, dsa_segment_map.$size * DSA_MAX_SEGMENTS);
  area.high_segment_index = 0;
  // Set up the segment map for this process's mapping.
  segment_map = area.segment_maps[0];
  segment_map.segment = segment; // NULL for in-place
  segment_map.mapped_address = toBytes(place);
  segment_map.header = dsa_segment_header.of(segment_map.mapped_address);
  segment_map.fpm = FreePageManager.from(segment_map.mapped_address, 1616);
  segment_map.pagemap = arrAt(segment_map.mapped_address.$add(1616 + 1096), "u32");
  // Bump the reference count.
  LWLockAcquire(area.control.lock, LW_EXCLUSIVE);
  if (control.refcnt === 0) {
    // We can't attach to a DSA area that has already been destroyed.
    throw ereport(21, $c, 1412, 'attach_internal')(errcode(325), errmsg("could not attach to dynamic shared area"));
  }
  ++control.refcnt;
  area.freed_segment_counter = area.control.freed_segment_counter;
  LWLockRelease(area.control.lock);
  return area;
}

/** Add a new span to fullness class 1 of the indicated pool. */
export function init_span(area: dsa_area, span_pointer: dsa_pointer, pool: dsa_area_pool, start: dsa_pointer, npages: number, size_class: number): void {
  const span: dsa_area_span = dsa_area_span.of(dsa_get_address(area, span_pointer));
  const obsize: number = dsa_size_classes[size_class];
  // The per-pool lock must be held because we manipulate the span list for
  // this pool.
  // Push this span onto the front of the span list for fullness class 1.
  if (pool.spans$at(1) !== 0) {
    const head: dsa_area_span = dsa_area_span.of(dsa_get_address(area, pool.spans$at(1)));
    head.prevspan = span_pointer;
  }
  span.pool = or64(0, pool.$o - area.control.$o) >>> 0;
  span.nextspan = pool.spans$at(1);
  span.prevspan = InvalidDsaPointer;
  pool.spans$put(1, span_pointer);
  span.start = start;
  span.npages = npages;
  span.size_class = size_class;
  span.ninitialized = 0;
  if (size_class === DSA_SCLASS_BLOCK_OF_SPANS) {
    // A block-of-spans contains its own descriptor, so mark one object as
    // initialized and reduce the count of allocatable objects by one.
    // Doing this here has the side effect of also reducing nmax by one,
    // which is important to make sure we free this object at the correct
    // time.
    span.ninitialized = 1;
    span.nallocatable = Math.trunc(FPM_PAGE_SIZE / obsize) - 1 & 0xffff;
  } else if (size_class !== DSA_SCLASS_SPAN_LARGE) {
    span.nallocatable = Math.trunc(DSA_SUPERBLOCK_SIZE / obsize) & 0xffff;
  }
  span.firstfree = DSA_SPAN_NOTHING_FREE;
  span.nmax = span.nallocatable;
  span.fclass = 1;
}

/**
 * Transfer the first span in one fullness class to the head of another
 * fullness class.
 */
export function transfer_first_span(area: dsa_area, pool: dsa_area_pool, fromclass: number, toclass: number): boolean {
  let span_pointer: dsa_pointer = 0;
  let span: dsa_area_span = null;
  let nextspan: dsa_area_span = null;
  // Can't do it if source list is empty.
  span_pointer = pool.spans$at(fromclass);
  if (span_pointer === 0) {
    return false;
  }
  // Remove span from head of source list.
  span = dsa_area_span.of(dsa_get_address(area, span_pointer));
  pool.spans$put(fromclass, span.nextspan);
  if (span.nextspan !== 0) {
    nextspan = dsa_area_span.of(dsa_get_address(area, span.nextspan));
    nextspan.prevspan = InvalidDsaPointer;
  }
  // Add span to head of target list.
  span.nextspan = pool.spans$at(toclass);
  pool.spans$put(toclass, span_pointer);
  if (span.nextspan !== 0) {
    nextspan = dsa_area_span.of(dsa_get_address(area, span.nextspan));
    nextspan.prevspan = span_pointer;
  }
  span.fclass = toclass & 0xffff;
  return true;
}

/** Allocate one object of the requested size class from the given area. */
export function alloc_object(area: dsa_area, size_class: number): dsa_pointer {
  const pool: dsa_area_pool = dsa_area_pool.at(area.control.pools, size_class);
  let span: dsa_area_span = null;
  let block: dsa_pointer = 0;
  let result: dsa_pointer = 0;
  let object: Ptr = null;
  let size: number = 0;
  // Even though ensure_active_superblock can in turn call alloc_object if
  // it needs to allocate a new span, that's always from a different pool,
  // and the order of lock acquisition is always the same, so it's OK that
  // we hold this lock for the duration of this function.
  LWLockAcquire(dsa_area_pool.at(area.control.pools, size_class), LW_EXCLUSIVE);
  // If there's no active superblock, we must successfully obtain one or
  // fail the request.
  if (pool.spans$at(1) === 0 && !ensure_active_superblock(area, pool, size_class)) {
    result = InvalidDsaPointer;
  } else {
    // There should be a block in fullness class 1 at this point, and it
    // should never be completely full.  Thus we can either pop an object
    // from the free list or, failing that, initialize a new object.
    span = dsa_area_span.of(dsa_get_address(area, pool.spans$at(1)));
    block = span.start;
    size = dsa_size_classes[size_class];
    if (span.firstfree !== DSA_SPAN_NOTHING_FREE) {
      result = block + span.firstfree * size >>> 0;
      object = dsa_get_address(area, result);
      span.firstfree = readU16(object);
    } else {
      result = block + span.ninitialized * size >>> 0;
      span.ninitialized = span.ninitialized + 1;
    }
    span.nallocatable = span.nallocatable - 1;
    // If it's now full, move it to the highest-numbered fullness class.
    if (span.nallocatable === 0) {
      transfer_first_span(area, pool, 1, DSA_FULLNESS_CLASSES - 1);
    }
  }
  LWLockRelease(dsa_area_pool.at(area.control.pools, size_class));
  return result;
}

/**
 * Ensure an active (i.e. fullness class 1) superblock, unless all existing
 * superblocks are completely full and no more can be allocated.
 *
 * Fullness classes K of 0..N are loosely intended to represent blocks whose
 * utilization percentage is at least K/N, but we only enforce this rigorously
 * for the highest-numbered fullness class, which always contains exactly
 * those blocks that are completely full.  It's otherwise acceptable for a
 * block to be in a higher-numbered fullness class than the one to which it
 * logically belongs.  In addition, the active block, which is always the
 * first block in fullness class 1, is permitted to have a higher allocation
 * percentage than would normally be allowable for that fullness class; we
 * don't move it until it's completely full, and then it goes to the
 * highest-numbered fullness class.
 *
 * It might seem odd that the active block is the head of fullness class 1
 * rather than fullness class 0, but experience with other allocators has
 * shown that it's usually better to allocate from a block that's moderately
 * full rather than one that's nearly empty.  Insofar as is reasonably
 * possible, we want to avoid performing new allocations in a block that would
 * otherwise become empty soon.
 */
export function ensure_active_superblock(area: dsa_area, pool: dsa_area_pool, size_class: number): boolean {
  let span_pointer: dsa_pointer = 0;
  let start_pointer: dsa_pointer = 0;
  const obsize: number = dsa_size_classes[size_class];
  let nmax: number = 0;
  let fclass: number = 0;
  let npages: number = 1;
  const first_page = [0];
  let i: number = 0;
  let segment_map: dsa_segment_map = null;
  // Compute the number of objects that will fit in a block of this size
  // class.  Span-of-spans blocks are just a single page, and the first
  // object isn't available for use because it describes the block-of-spans
  // itself.
  if (size_class === DSA_SCLASS_BLOCK_OF_SPANS) {
    nmax = Math.trunc(FPM_PAGE_SIZE / obsize) - 1;
  } else {
    nmax = Math.trunc(DSA_SUPERBLOCK_SIZE / obsize);
  }
  // If fullness class 1 is empty, try to find a span to put in it by
  // scanning higher-numbered fullness classes (excluding the last one,
  // whose blocks are certain to all be completely full).
  for (fclass = 2; fclass < DSA_FULLNESS_CLASSES - 1; ++fclass) {
    span_pointer = pool.spans$at(fclass);
    while (span_pointer !== 0) {
      let tfclass: number = 0;
      let span: dsa_area_span = null;
      let nextspan: dsa_area_span = null;
      let prevspan: dsa_area_span = null;
      let next_span_pointer: dsa_pointer = 0;
      span = dsa_area_span.of(dsa_get_address(area, span_pointer));
      next_span_pointer = span.nextspan;
      // Figure out what fullness class should contain this span.
      tfclass = Math.trunc((nmax - span.nallocatable) * (DSA_FULLNESS_CLASSES - 1) / nmax) | 0;
      // Look up next span.
      if (span.nextspan !== 0) {
        nextspan = dsa_area_span.of(dsa_get_address(area, span.nextspan));
      } else {
        nextspan = null;
      }
      // If utilization has dropped enough that this now belongs in some
      // other fullness class, move it there.
      if (tfclass < fclass) {
        // Remove from the current fullness class list.
        if (pool.spans$at(fclass) === span_pointer) {
          // It was the head; remove it.
          pool.spans$put(fclass, span.nextspan);
          if (nextspan !== null) {
            nextspan.prevspan = InvalidDsaPointer;
          }
        } else {
          // It was not the head.
          prevspan = dsa_area_span.of(dsa_get_address(area, span.prevspan));
          prevspan.nextspan = span.nextspan;
        }
        if (nextspan !== null) {
          nextspan.prevspan = span.prevspan;
        }
        // Push onto the head of the new fullness class list.
        span.nextspan = pool.spans$at(tfclass);
        pool.spans$put(tfclass, span_pointer);
        span.prevspan = InvalidDsaPointer;
        if (span.nextspan !== 0) {
          nextspan = dsa_area_span.of(dsa_get_address(area, span.nextspan));
          nextspan.prevspan = span_pointer;
        }
        span.fclass = tfclass & 0xffff;
      }
      // Advance to next span on list.
      span_pointer = next_span_pointer;
    }
    // Stop now if we found a suitable block.
    if (pool.spans$at(1) !== 0) {
      return true;
    }
  }
  // If there are no blocks that properly belong in fullness class 1, pick
  // one from some other fullness class and move it there anyway, so that we
  // have an allocation target.  Our last choice is to transfer a block
  // that's almost empty (and might become completely empty soon if left
  // alone), but even that is better than failing, which is what we must do
  // if there are no blocks at all with freespace.
  for (fclass = 2; fclass < DSA_FULLNESS_CLASSES - 1; ++fclass) {
    if (transfer_first_span(area, pool, fclass, 1)) {
      return true;
    }
  }
  if (pool.spans$at(1) === 0 && transfer_first_span(area, pool, 0, 1)) {
    return true;
  }
  // We failed to find an existing span with free objects, so we need to
  // allocate a new superblock and construct a new span to manage it.
  //
  // First, get a dsa_area_span object to describe the new superblock block
  // ... unless this allocation is for a dsa_area_span object, in which case
  // that's surely not going to work.  We handle that case by storing the
  // span describing a block-of-spans inline.
  if (size_class !== DSA_SCLASS_BLOCK_OF_SPANS) {
    span_pointer = alloc_object(area, DSA_SCLASS_BLOCK_OF_SPANS);
    if (span_pointer === 0) {
      return false;
    }
    npages = DSA_PAGES_PER_SUPERBLOCK;
  }
  // Find or create a segment and allocate the superblock.
  LWLockAcquire(area.control.lock, LW_EXCLUSIVE);
  segment_map = get_best_segment(area, npages);
  if (segment_map === null) {
    segment_map = make_new_segment(area, npages);
    if (segment_map === null) {
      LWLockRelease(area.control.lock);
      return false;
    }
  }
  // This shouldn't happen: get_best_segment() or make_new_segment()
  // promised that we can successfully allocate npages.
  if (!FreePageManagerGet(segment_map.fpm, npages, first_page)) {
    throw elog(22, $c, 1767, 'ensure_active_superblock')("dsa_allocate could not find %zu free pages for superblock", npages);
  }
  LWLockRelease(area.control.lock);
  // Compute the start of the superblock.
  start_pointer = or64((indexOf(segment_map) - indexOf(area.segment_maps[0]) >>> 0 << 27) >>> 0, first_page[0] * 4096) >>> 0;
  // If this is a block-of-spans, carve the descriptor right out of the
  // allocated space.
  if (size_class === DSA_SCLASS_BLOCK_OF_SPANS) {
    // We have a pointer into the segment.  We need to build a dsa_pointer
    // from the segment index and offset into the segment.
    span_pointer = start_pointer;
  }
  // Initialize span and pagemap.
  init_span(area, span_pointer, pool, start_pointer, npages, size_class & 0xffff);
  for (i = 0; i < npages; ++i) {
    segment_map.pagemap[first_page[0] + i] = span_pointer;
  }
  return true;
}

/**
 * Return the segment map corresponding to a given segment index, mapping the
 * segment in if necessary.  For internal segment book-keeping, this is called
 * with the area lock held.  It is also called by dsa_free and dsa_get_address
 * without any locking, relying on the fact they have a known live segment
 * index and they always call check_for_freed_segments to ensures that any
 * freed segment occupying the same slot is detached first.
 */
export function get_segment_by_index(area: dsa_area, index: number): dsa_segment_map {
  if (area.segment_maps[index].mapped_address === null) {
    let handle: dsm_handle = 0;
    let segment: dsm_segment = null;
    let segment_map: dsa_segment_map = null;
    let oldowner: ResourceOwnerData = null;
    // If we are reached by dsa_free or dsa_get_address, there must be at
    // least one object allocated in the referenced segment.  Otherwise,
    // their caller has a double-free or access-after-free bug, which we
    // have no hope of detecting.  So we know it's safe to access this
    // array slot without holding a lock; it won't change underneath us.
    // Furthermore, we know that we can see the latest contents of the
    // slot, as explained in check_for_freed_segments, which those
    // functions call before arriving here.
    handle = area.control.segment_handles$at(index);
    // It's an error to try to access an unused slot.
    if (handle === DSM_HANDLE_INVALID) {
      throw elog(21, $c, 1830, 'get_segment_by_index')("dsa_area could not attach to a segment that has been freed");
    }
    oldowner = CurrentResourceOwner;
    set_CurrentResourceOwner(area.resowner);
    segment = dsm_attach(handle);
    set_CurrentResourceOwner(oldowner);
    if (segment === null) {
      throw elog(21, $c, 1838, 'get_segment_by_index')("dsa_area could not attach to segment");
    }
    segment_map = area.segment_maps[index];
    segment_map.segment = segment;
    segment_map.mapped_address = dsm_segment_address(segment);
    segment_map.header = dsa_segment_header.of(segment_map.mapped_address);
    segment_map.fpm = FreePageManager.from(segment_map.mapped_address, 56);
    segment_map.pagemap = arrAt(segment_map.mapped_address.$add(56 + 1096), "u32");
    // Remember the highest index this backend has ever mapped.
    if (area.high_segment_index < index) {
      area.high_segment_index = index;
    }
  }
  // Callers of dsa_get_address() and dsa_free() don't hold the area lock,
  // but it's a bug in the calling code and undefined behavior if the
  // address is not live (ie if the segment might possibly have been freed,
  // they're trying to use a dangling pointer).
  //
  // For dsa.c code that holds the area lock to manipulate segment_bins
  // lists, it would be a bug if we ever reach a freed segment here.  After
  // it's marked as freed, the only thing any backend should do with it is
  // unmap it, and it should always have done that in
  // check_for_freed_segments_locked() before arriving here to resolve an
  // index to a segment_map.
  //
  // Either way we can assert that we aren't returning a freed segment.
  return area.segment_maps[index];
}

/**
 * Return a superblock to the free page manager.  If the underlying segment
 * has become entirely free, then return it to the operating system.
 *
 * The appropriate pool lock must be held.
 */
export function destroy_superblock(area: dsa_area, span_pointer: dsa_pointer): void {
  const span: dsa_area_span = dsa_area_span.of(dsa_get_address(area, span_pointer));
  const size_class: number = span.size_class;
  let segment_map: dsa_segment_map = null;
  // Remove it from its fullness class list.
  unlink_span(area, span);
  // Note: Here we acquire the area lock while we already hold a per-pool
  // lock.  We never hold the area lock and then take a pool lock, or we
  // could deadlock.
  LWLockAcquire(area.control.lock, LW_EXCLUSIVE);
  check_for_freed_segments_locked(area);
  segment_map = get_segment_by_index(area, span.start >>> 27);
  FreePageManagerPut(segment_map.fpm, ((span.start & 134217727) / FPM_PAGE_SIZE) >>> 0, span.npages);
  // Check if the segment is now entirely free.
  if (segment_map.fpm.contiguous_pages === segment_map.header.usable_pages) {
    const index: number = indexOf(segment_map) - indexOf(area.segment_maps[0]);
    // If it's not the segment with extra control data, free it.
    if (index !== 0) {
      // Give it back to the OS, and allow other backends to detect that
      // they need to detach.
      unlink_segment(area, segment_map);
      segment_map.header.freed = true;
      area.control.total_segment_size -= segment_map.header.size;
      dsm_unpin_segment(dsm_segment_handle(segment_map.segment));
      dsm_detach(segment_map.segment);
      area.control.segment_handles$put(index, DSM_HANDLE_INVALID);
      ++area.control.freed_segment_counter;
      segment_map.segment = null;
      segment_map.header = null;
      segment_map.mapped_address = null;
    }
  }
  // Move segment to appropriate bin if necessary.
  if (segment_map.header !== null) {
    rebin_segment(area, segment_map);
  }
  LWLockRelease(area.control.lock);
  // Span-of-spans blocks store the span which describes them within the
  // block itself, so freeing the storage implicitly frees the descriptor
  // also.  If this is a block of any other type, we need to separately free
  // the span object also.  This recursive call to dsa_free will acquire the
  // span pool's lock.  We can't deadlock because the acquisition order is
  // always some other pool and then the span pool.
  if (size_class !== DSA_SCLASS_BLOCK_OF_SPANS) {
    dsa_free(area, span_pointer);
  }
}

export function unlink_span(area: dsa_area, span: dsa_area_span): void {
  if (span.nextspan !== 0) {
    const next: dsa_area_span = dsa_area_span.of(dsa_get_address(area, span.nextspan));
    next.prevspan = span.prevspan;
  }
  if (span.prevspan !== 0) {
    const prev: dsa_area_span = dsa_area_span.of(dsa_get_address(area, span.prevspan));
    prev.nextspan = span.nextspan;
  } else {
    const pool: dsa_area_pool = dsa_area_pool.of(dsa_get_address(area, span.pool));
    pool.spans$put(span.fclass, span.nextspan);
  }
}

export function add_span_to_fullness_class(area: dsa_area, span: dsa_area_span, span_pointer: dsa_pointer, fclass: number): void {
  const pool: dsa_area_pool = dsa_area_pool.of(dsa_get_address(area, span.pool));
  if (pool.spans$at(fclass) !== 0) {
    const head: dsa_area_span = dsa_area_span.of(dsa_get_address(area, pool.spans$at(fclass)));
    head.prevspan = span_pointer;
  }
  span.prevspan = InvalidDsaPointer;
  span.nextspan = pool.spans$at(fclass);
  pool.spans$put(fclass, span_pointer);
  span.fclass = fclass & 0xffff;
}

/** Detach from an area that was either created or attached to by this process. */
export function dsa_detach(area: dsa_area): void {
  let i: number = 0;
  // Detach from all segments.
  for (i = 0; i <= area.high_segment_index; ++i) {
    if (area.segment_maps[i].segment !== null) {
      dsm_detach(area.segment_maps[i].segment);
    }
  }
  // Note that 'detaching' (= detaching from DSM segments) doesn't include
  // 'releasing' (= adjusting the reference count).  It would be nice to
  // combine these operations, but client code might never get around to
  // calling dsa_detach because of an error path, and a detach hook on any
  // particular segment is too late to detach other segments in the area
  // without risking a 'leak' warning in the non-error path.
  // Free the backend-local area object.
  pfree(area);
}

/** Unlink a segment from the bin that contains it. */
export function unlink_segment(area: dsa_area, segment_map: dsa_segment_map): void {
  if (segment_map.header.prev !== DSA_SEGMENT_INDEX_NONE) {
    let prev: dsa_segment_map = null;
    prev = get_segment_by_index(area, segment_map.header.prev);
    prev.header.next = segment_map.header.next;
  } else {
    area.control.segment_bins$put(segment_map.header.bin, segment_map.header.next);
  }
  if (segment_map.header.next !== DSA_SEGMENT_INDEX_NONE) {
    let next: dsa_segment_map = null;
    next = get_segment_by_index(area, segment_map.header.next);
    next.header.prev = segment_map.header.prev;
  }
}

/**
 * Find a segment that could satisfy a request for 'npages' of contiguous
 * memory, or return NULL if none can be found.  This may involve attaching to
 * segments that weren't previously attached so that we can query their free
 * pages map.
 */
export function get_best_segment(area: dsa_area, npages: number): dsa_segment_map {
  let bin: number = 0;
  check_for_freed_segments_locked(area);
  // Start searching from the first bin that *might* have enough contiguous
  // pages.
  for (bin = contiguous_pages_to_segment_bin(npages); bin < DSA_NUM_SEGMENT_BINS; ++bin) {
    // The minimum contiguous size that any segment in this bin should
    // have.  We'll re-bin if we see segments with fewer.
    const threshold: number = shl64(1, bin - 1);
    let segment_index: number = 0;
    // Search this bin for a segment with enough contiguous space.
    segment_index = area.control.segment_bins$at(bin);
    while (segment_index !== DSA_SEGMENT_INDEX_NONE) {
      let segment_map: dsa_segment_map = null;
      let next_segment_index: number = 0;
      let contiguous_pages: number = 0;
      segment_map = get_segment_by_index(area, segment_index);
      next_segment_index = segment_map.header.next;
      contiguous_pages = segment_map.fpm.contiguous_pages;
      // Not enough for the request, still enough for this bin.
      if (contiguous_pages >= threshold && contiguous_pages < npages) {
        segment_index = next_segment_index;
        continue;
      }
      // Re-bin it if it's no longer in the appropriate bin.
      if (contiguous_pages < threshold) {
        rebin_segment(area, segment_map);
        // But fall through to see if it's enough to satisfy this
        // request anyway....
      }
      // Check if we are done.
      if (contiguous_pages >= npages) {
        return segment_map;
      }
      // Continue searching the same bin.
      segment_index = next_segment_index;
    }
  }
  // Not found.
  return null;
}

/**
 * Create a new segment that can handle at least requested_pages.  Returns
 * NULL if the requested total size limit or maximum allowed number of
 * segments would be exceeded.
 */
export function make_new_segment(area: dsa_area, requested_pages: number): dsa_segment_map {
  let new_index: number = 0;
  let metadata_bytes: number = 0;
  let total_size: number = 0;
  let total_pages: number = 0;
  let usable_pages: number = 0;
  let segment_map: dsa_segment_map = null;
  let segment: dsm_segment = null;
  let oldowner: ResourceOwnerData = null;
  // Find a segment slot that is not in use (linearly for now).
  for (new_index = 1; new_index < DSA_MAX_SEGMENTS; ++new_index) {
    if (area.control.segment_handles$at(new_index) === DSM_HANDLE_INVALID) {
      break;
    }
  }
  if (new_index === DSA_MAX_SEGMENTS) {
    return null;
  }
  // If the total size limit is already exceeded, then we exit early and
  // avoid arithmetic wraparound in the unsigned expressions below.
  if (area.control.total_segment_size >= area.control.max_total_segment_size) {
    return null;
  }
  // The size should be at least as big as requested, and at least big
  // enough to follow a geometric series that approximately doubles the
  // total storage each time we create a new segment.  We use geometric
  // growth because the underlying DSM system isn't designed for large
  // numbers of segments (otherwise we might even consider just using one
  // DSM segment for each large allocation and for each superblock, and then
  // we wouldn't need to use FreePageManager).
  //
  // We decide on a total segment size first, so that we produce tidy
  // power-of-two sized segments.  This is a good property to have if we
  // move to huge pages in the future.  Then we work back to the number of
  // pages we can fit.
  total_size = area.control.init_segment_size * shl64(1, Math.trunc(new_index / DSA_NUM_SEGMENTS_AT_EACH_SIZE));
  total_size = total_size < area.control.max_segment_size ? total_size : area.control.max_segment_size;
  total_size = total_size < area.control.max_total_segment_size - area.control.total_segment_size ? total_size : area.control.max_total_segment_size - area.control.total_segment_size;
  total_pages = Math.trunc(total_size / FPM_PAGE_SIZE);
  metadata_bytes = 1152 + 4 * total_pages;
  // Add padding up to next page boundary.
  if (metadata_bytes % FPM_PAGE_SIZE !== 0) {
    metadata_bytes += FPM_PAGE_SIZE - metadata_bytes % FPM_PAGE_SIZE;
  }
  if (total_size <= metadata_bytes) {
    return null;
  }
  usable_pages = Math.trunc((total_size - metadata_bytes) / FPM_PAGE_SIZE);
  // See if that is enough...
  if (requested_pages > usable_pages) {
    let total_requested_pages: number = 0;
    // We'll make an odd-sized segment, working forward from the requested
    // number of pages.
    usable_pages = requested_pages;
    metadata_bytes = 1152 + usable_pages * 4;
    // We must also account for pagemap entries needed to cover the
    // metadata pages themselves.  The pagemap must track all pages in the
    // segment, including the pages occupied by metadata.
    //
    // This formula uses integer ceiling division to compute the exact
    // number of additional entries needed.  The divisor (FPM_PAGE_SIZE -
    // sizeof(dsa_pointer)) accounts for the fact that each metadata page
    // consumes one pagemap entry of sizeof(dsa_pointer) bytes, leaving
    // only (FPM_PAGE_SIZE - sizeof(dsa_pointer)) net bytes per metadata
    // page.
    metadata_bytes += Math.trunc((metadata_bytes + (FPM_PAGE_SIZE - 4) - 1) / (FPM_PAGE_SIZE - 4)) * 4;
    // Add padding up to next page boundary.
    if (metadata_bytes % FPM_PAGE_SIZE !== 0) {
      metadata_bytes += FPM_PAGE_SIZE - metadata_bytes % FPM_PAGE_SIZE;
    }
    total_size = metadata_bytes + usable_pages * FPM_PAGE_SIZE;
    total_requested_pages = Math.trunc(total_size / FPM_PAGE_SIZE);
    // Verify that we allocated enough pagemap entries for metadata and
    // usable pages.  This reverse-engineers the new calculation of
    // "metadata_bytes" done based on the new "requested_pages" for an
    // odd-sized segment.
    // Is that too large for dsa_pointer's addressing scheme?
    if (total_size > DSA_MAX_SEGMENT_SIZE) {
      return null;
    }
    // Would that exceed the limit?
    if (total_size > area.control.max_total_segment_size - area.control.total_segment_size) {
      return null;
    }
  }
  // Create the segment.
  oldowner = CurrentResourceOwner;
  set_CurrentResourceOwner(area.resowner);
  segment = dsm_create(total_size, 0);
  set_CurrentResourceOwner(oldowner);
  if (segment === null) {
    return null;
  }
  dsm_pin_segment(segment);
  // Store the handle in shared memory to be found by index.
  area.control.segment_handles$put(new_index, dsm_segment_handle(segment));
  // Track the highest segment index in the history of the area.
  if (area.control.high_segment_index < new_index) {
    area.control.high_segment_index = new_index;
  }
  // Track the highest segment index this backend has ever mapped.
  if (area.high_segment_index < new_index) {
    area.high_segment_index = new_index;
  }
  // Track total size of all segments.
  area.control.total_segment_size += total_size;
  // Build a segment map for this segment in this backend.
  segment_map = area.segment_maps[new_index];
  segment_map.segment = segment;
  segment_map.mapped_address = dsm_segment_address(segment);
  segment_map.header = dsa_segment_header.of(segment_map.mapped_address);
  segment_map.fpm = FreePageManager.from(segment_map.mapped_address, 56);
  segment_map.pagemap = arrAt(segment_map.mapped_address.$add(56 + 1096), "u32");
  // Set up the free page map.
  FreePageManagerInitialize(segment_map.fpm, segment_map.mapped_address);
  FreePageManagerPut(segment_map.fpm, Math.trunc(metadata_bytes / FPM_PAGE_SIZE), usable_pages);
  // Set up the segment header and put it in the appropriate bin.
  segment_map.header.magic = xor64((DSA_SEGMENT_HEADER_MAGIC ^ area.control.handle) >>> 0, new_index) >>> 0;
  segment_map.header.usable_pages = usable_pages;
  segment_map.header.size = total_size;
  segment_map.header.bin = contiguous_pages_to_segment_bin(usable_pages);
  segment_map.header.prev = DSA_SEGMENT_INDEX_NONE;
  segment_map.header.next = area.control.segment_bins$at(segment_map.header.bin);
  segment_map.header.freed = false;
  area.control.segment_bins$put(segment_map.header.bin, new_index);
  if (segment_map.header.next !== DSA_SEGMENT_INDEX_NONE) {
    const next: dsa_segment_map = get_segment_by_index(area, segment_map.header.next);
    next.header.prev = new_index;
  }
  return segment_map;
}

/**
 * Check if any segments have been freed by destroy_superblock, so we can
 * detach from them in this backend.  This function is called by
 * dsa_get_address and dsa_free to make sure that a dsa_pointer they have
 * received can be resolved to the correct segment.
 *
 * The danger we want to defend against is that there could be an old segment
 * mapped into a given slot in this backend, and the dsa_pointer they have
 * might refer to some new segment in the same slot.  So those functions must
 * be sure to process all instructions to detach from a freed segment that had
 * been generated by the time this process received the dsa_pointer, before
 * they call get_segment_by_index.
 */
export function check_for_freed_segments(area: dsa_area): void {
  let freed_segment_counter: number = 0;
  // Any other process that has freed a segment has incremented
  // freed_segment_counter while holding an LWLock, and that must precede
  // any backend creating a new segment in the same slot while holding an
  // LWLock, and that must precede the creation of any dsa_pointer pointing
  // into the new segment which might reach us here, and the caller must
  // have sent the dsa_pointer to this process using appropriate memory
  // synchronization (some kind of locking or atomic primitive or system
  // call).  So all we need to do on the reading side is ask for the load of
  // freed_segment_counter to follow the caller's load of the dsa_pointer it
  // has, and we can be sure to detect any segments that had been freed as
  // of the time that the dsa_pointer reached this process.
  pg_read_barrier();
  freed_segment_counter = area.control.freed_segment_counter;
  if (area.freed_segment_counter !== freed_segment_counter) {
    // Check all currently mapped segments to find what's been freed.
    LWLockAcquire(area.control.lock, LW_EXCLUSIVE);
    check_for_freed_segments_locked(area);
    LWLockRelease(area.control.lock);
  }
}

/**
 * Workhorse for check_for_freed_segments(), and also used directly in path
 * where the area lock is already held.  This should be called after acquiring
 * the lock but before looking up any segment by index number, to make sure we
 * unmap any stale segments that might have previously had the same index as a
 * current segment.
 */
export function check_for_freed_segments_locked(area: dsa_area): void {
  let freed_segment_counter: number = 0;
  let i: number = 0;
  freed_segment_counter = area.control.freed_segment_counter;
  if (area.freed_segment_counter !== freed_segment_counter) {
    for (i = 0; i <= area.high_segment_index; ++i) {
      if (area.segment_maps[i].header !== null && area.segment_maps[i].header.freed) {
        dsm_detach(area.segment_maps[i].segment);
        area.segment_maps[i].segment = null;
        area.segment_maps[i].header = null;
        area.segment_maps[i].mapped_address = null;
      }
    }
    area.freed_segment_counter = freed_segment_counter;
  }
}

/** Re-bin segment if it's no longer in the appropriate bin. */
export function rebin_segment(area: dsa_area, segment_map: dsa_segment_map): void {
  let new_bin: number = 0;
  let segment_index: number = 0;
  new_bin = contiguous_pages_to_segment_bin(segment_map.fpm.contiguous_pages);
  if (segment_map.header.bin === new_bin) {
    return;
  }
  // Remove it from its current bin.
  unlink_segment(area, segment_map);
  // Push it onto the front of its new bin.
  segment_index = indexOf(segment_map) - indexOf(area.segment_maps[0]);
  segment_map.header.prev = DSA_SEGMENT_INDEX_NONE;
  segment_map.header.next = area.control.segment_bins$at(new_bin);
  segment_map.header.bin = new_bin;
  area.control.segment_bins$put(new_bin, segment_index);
  if (segment_map.header.next !== DSA_SEGMENT_INDEX_NONE) {
    let next: dsa_segment_map = null;
    next = get_segment_by_index(area, segment_map.header.next);
    next.header.prev = segment_index;
  }
}
