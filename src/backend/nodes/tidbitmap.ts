// tidbitmap.c
//   PostgreSQL tuple-id (TID) bitmap package
//
// This module provides bitmap data structures that are spiritually
// similar to Bitmapsets, but are specially adapted to store sets of
// tuple identifiers (TIDs), or ItemPointers.  In particular, the division
// of an ItemPointer into BlockNumber and OffsetNumber is catered for.
// Also, since we wish to be able to store very large tuple sets in
// memory with this data structure, we support "lossy" storage, in which
// we no longer remember individual tuple offsets on a page but only the
// fact that a particular page needs to be visited.
//
// The "lossy" storage uses one bit per disk page, so at the standard 8K
// BLCKSZ, we can represent all pages in 64Gb of disk space in about 1Mb
// of memory.  People pushing around tables of that size should have a
// couple of Mb to spare, so we don't worry about providing a second level
// of lossiness.  In theory we could fall back to page ranges at some
// point, but for now that seems useless complexity.
//
// We also support the notion of candidate matches, or rechecking.  This
// means we know that a search need visit only some tuples on a page,
// but we are not certain that all of those tuples are real matches.
// So the eventual heap scan must recheck the quals for these tuples only,
// rather than rechecking the quals for all tuples on the page as in the
// lossy-bitmap case.  Rechecking can be specified when TIDs are inserted
// into a bitmap, and it can also happen internally when we AND a lossy
// and a non-lossy page.
//
//
// Copyright (c) 2003-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/nodes/tidbitmap.c
import { LWLockAcquire, LWLockInitialize, LWLockRelease } from '../storage/lmgr/lwlock.ts';
import { dsa_allocate_extended, dsa_free, dsa_get_address } from '../utils/mmgr/dsa.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { PG_UINT64_MAX } from '../../include/c.ts';
import { murmurhash32 } from '../../include/common/hashfn.inline.ts';
import { pg_cmp_u32 } from '../../include/common/int.inline.ts';
import { pagetable_hash, pagetable_iterator } from '../../include/lib/generated_types.ts';
import { BITS_PER_BITMAPWORD } from '../../include/nodes/bitmapset.ts';
import { T_TIDBitmap } from '../../include/nodes/nodes.ts';
import { TBMIterator, TBM_MAX_TUPLES_PER_PAGE } from '../../include/nodes/tidbitmap.ts';
import { pg_atomic_uint32 } from '../../include/port/atomics.ts';
import { pg_nextpower2_64 } from '../../include/port/pg_bitutils.inline.ts';
import { InvalidBlockNumber } from '../../include/storage/block.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../include/storage/itemptr.inline.ts';
import { LWLock, LWTRANCHE_SHARED_TIDBITMAP, LW_EXCLUSIVE } from '../../include/storage/lwlock.ts';
import { DSA_ALLOC_HUGE, DSA_ALLOC_ZERO, InvalidDsaPointer } from '../../include/utils/dsa.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../include/utils/palloc.ts';
import { pg_atomic_add_fetch_u32, pg_atomic_init_u32, pg_atomic_sub_fetch_u32 } from '../../runtime/atomics.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asArr, asView, bare, elemAt, makeNode, memcpy, memset, newArray, reserve, reserved, setArr, sizeof, struct, typed } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { MemoryContextAllocExtended, pfree } from '../../runtime/memory.ts';
import { pg_qsort, qsort_arg } from '../../runtime/sort.ts';
import type { dsa_area } from '../utils/mmgr/dsa.ts';
import type { bitmapword } from '../../include/nodes/bitmapset.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { NodeTag } from '../../include/nodes/nodes.ts';
import type { TBMIterateResult } from '../../include/nodes/tidbitmap.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { dsa_pointer } from '../../include/utils/dsa.ts';

export const WORDS_PER_CHUNK = 8;
export const WORDS_PER_PAGE = 10;
export const PAGES_PER_CHUNK = 256;
export const SH_STATUS_IN_USE = 1;
export const SH_STATUS_EMPTY = 0;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

/**
 * We want to avoid the overhead of creating the hashtable, which is
 * comparatively large, when not necessary. Particularly when we are using a
 * bitmap scan on the inside of a nestloop join: a bitmap may well live only
 * long enough to accumulate one entry in such cases.  We therefore avoid
 * creating an actual hashtable until we need two pagetable entries.  When
 * just one pagetable entry is needed, we store it in a fixed field of
 * TIDBitMap.  (NOTE: we don't get rid of the hashtable if the bitmap later
 * shrinks down to zero or one page again.  So, status can be TBM_HASH even
 * when nentries is zero or one.)
 */

export const TBM_EMPTY: number = 0;
export const TBM_ONE_PAGE: number = 1;
export const TBM_HASH: number = 2;

/** Current iterating state of the TBM. */

export const TBM_NOT_ITERATING: number = 0;
export const TBM_ITERATING_PRIVATE: number = 1;
export const TBM_ITERATING_SHARED: number = 2;

export type TBMStatus = number;

export type TBMIteratingState = number;

/**
 * The hashtable entries are represented by this data structure.  For
 * an exact page, blockno is the page number and bit k of the bitmap
 * represents tuple offset k+1.  For a lossy chunk, blockno is the first
 * page in the chunk (this must be a multiple of PAGES_PER_CHUNK) and
 * bit k represents page blockno+k.  Note that it is not possible to
 * have exact storage for the first page of a chunk if we are using
 * lossy storage for any page in the chunk's range, since the same
 * hashtable entry has to serve both purposes.
 *
 * recheck is used only on exact pages --- it indicates that although
 * only the stated tuples need be checked, the full index qual condition
 * must be checked for each (ie, these are candidate matches).
 */
export class PagetableEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** page number (hashtable key) */
  get blockno(): BlockNumber { return this.$m.getU32(this.$o); }
  set blockno(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  /** hash entry status */
  get status(): number { return this.$m.getI8(this.$o + 4); }
  set status(v: number) { this.$m.setI8(this.$o + 4, v); }
  /** T = lossy storage, F = exact */
  get ischunk(): boolean { return this.$m.getBool(this.$o + 5); }
  set ischunk(v: boolean) { this.$m.setBool(this.$o + 5, v); }
  /** should the tuples be rechecked? */
  get recheck(): boolean { return this.$m.getBool(this.$o + 6); }
  set recheck(v: boolean) { this.$m.setBool(this.$o + 6, v); }
  words$at(i: number): bitmapword { return this.$m.getU32(this.$o + 8 + i * 4); }
  words$put(i: number, v: bitmapword): bitmapword { this.$m.setU32(this.$o + 8 + i * 4, v); return v; }
  get words(): Arr<bitmapword> { return arrIn(this.$m, this.$o + 8, "u32", 10) as any; }
  set words(v: Arr<bitmapword>) { setArr(this.words, v, 10); }
  static of(p: any): PagetableEntry { return p === null || p.constructor === PagetableEntry ? p : p.$m !== undefined ? new PagetableEntry(p.$m, p.$o) : asView(PagetableEntry, p); }
  static at(p: Ptr, i: number): PagetableEntry { return new PagetableEntry(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): PagetableEntry { return new PagetableEntry(p.$m, p.$o + n); }
  static alloc(n: number = 48): PagetableEntry { const o = reserve(n); return new PagetableEntry(reserved, o); }
  static palloc(n: number = 48): PagetableEntry { const o = allocator.take(allocator.current(), n); return new PagetableEntry(reserved, o); }
  static $size = 48;
}

/** Holds array of pagetable entries. */
export class PTEntryArray extends bare(pg_atomic_uint32) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ptentry(): PagetableEntry { return new PagetableEntry(this.$m, this.$o + 4); }
  set ptentry(v: PagetableEntry) { setArr(this.ptentry, v, -1); }
  static of(p: any): PTEntryArray { return p === null || p.constructor === PTEntryArray ? p : p.$m !== undefined ? new PTEntryArray(p.$m, p.$o) : asView(PTEntryArray, p); }
  static at(p: Ptr, i: number): PTEntryArray { return new PTEntryArray(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): PTEntryArray { return new PTEntryArray(p.$m, p.$o + n); }
  static alloc(n: number = 4): PTEntryArray { const o = reserve(n); return new PTEntryArray(reserved, o); }
  static palloc(n: number = 4): PTEntryArray { const o = allocator.take(allocator.current(), n); return new PTEntryArray(reserved, o); }
  static $size = 4;
}

/** Here is the representation for a whole TIDBitMap: */
export class TIDBitmap extends Struct {
  /** to make it a valid Node */
  type: NodeTag = 0;
  /** memory context containing me */
  mcxt: MemoryContextData = null;
  /** see codes above */
  status: number = 0;
  /** hash table of PagetableEntry's */
  pagetable: pagetable_hash = null;
  /** number of entries in pagetable */
  nentries: number = 0;
  /** limit on same to meet maxbytes */
  maxentries: number = 0;
  /** number of exact entries in pagetable */
  npages: number = 0;
  /** number of lossy entries in pagetable */
  nchunks: number = 0;
  /** tbm_begin_iterate called? */
  iterating: number = 0;
  /** offset to start lossifying hashtable at */
  lossify_start: number = 0;
  /** used when status == TBM_ONE_PAGE */
  entry1: PagetableEntry = PagetableEntry.alloc();
  /** sorted exact-page list, or NULL */
  spages: Arr<PagetableEntry> = null;
  /** sorted lossy-chunk list, or NULL */
  schunks: Arr<PagetableEntry> = null;
  /** dsa_pointer to the element array */
  dsapagetable: dsa_pointer = 0;
  /** dsa_pointer to the old element array */
  dsapagetableold: dsa_pointer = 0;
  /** dsa_pointer to the page array */
  ptpages: dsa_pointer = 0;
  /** dsa_pointer to the chunk array */
  ptchunks: dsa_pointer = 0;
  /** reference to per-query dsa area */
  dsa: dsa_area = null;
  $copy(s: any): void { this.type = s.type; this.mcxt = s.mcxt; this.status = s.status; this.pagetable = s.pagetable; this.nentries = s.nentries; this.maxentries = s.maxentries; this.npages = s.npages; this.nchunks = s.nchunks; this.iterating = s.iterating; this.lossify_start = s.lossify_start; this.entry1.$set(s.entry1); this.spages = s.spages; this.schunks = s.schunks; this.dsapagetable = s.dsapagetable; this.dsapagetableold = s.dsapagetableold; this.ptpages = s.ptpages; this.ptchunks = s.ptchunks; this.dsa = s.dsa; }
  $clear(): void { this.type = 0; this.mcxt = null; this.status = 0; this.pagetable = null; this.nentries = 0; this.maxentries = 0; this.npages = 0; this.nchunks = 0; this.iterating = 0; this.lossify_start = 0; memset(this.entry1, 0, PagetableEntry.$size); this.spages = null; this.schunks = null; this.dsapagetable = 0; this.dsapagetableold = 0; this.ptpages = 0; this.ptchunks = 0; this.dsa = null; }
  static at(p: TIDBitmap, i: number): TIDBitmap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["type", 0, "e32", 0], ["mcxt", 8, "ptr", 0], ["status", 16, "e32", 0], ["pagetable", 24, "ptr", 0], ["nentries", 32, "i32", 0], ["maxentries", 36, "i32", 0], ["npages", 40, "i32", 0], ["nchunks", 44, "i32", 0], ["iterating", 48, "e32", 0], ["lossify_start", 52, "u32", 0], ["entry1", 56, "mem", 0, () => PagetableEntry], ["spages", 104, "ptr", 0], ["schunks", 112, "ptr", 0], ["dsapagetable", 120, "u32", 0], ["dsapagetableold", 124, "u32", 0], ["ptpages", 128, "u32", 0], ["ptchunks", 132, "u32", 0], ["dsa", 136, "ptr", 0]];
}

/**
 * When iterating over a backend-local bitmap in sorted order, a
 * TBMPrivateIterator is used to track our progress.  There can be several
 * iterators scanning the same bitmap concurrently.  Note that the bitmap
 * becomes read-only as soon as any iterator is created.
 */
export class TBMPrivateIterator extends Struct {
  /** TIDBitmap we're iterating over */
  tbm: TIDBitmap = null;
  /** next spages index */
  spageptr: number = 0;
  /** next schunks index */
  schunkptr: number = 0;
  /** next bit to check in current schunk */
  schunkbit: number = 0;
  $copy(s: any): void { this.tbm = s.tbm; this.spageptr = s.spageptr; this.schunkptr = s.schunkptr; this.schunkbit = s.schunkbit; }
  $clear(): void { this.tbm = null; this.spageptr = 0; this.schunkptr = 0; this.schunkbit = 0; }
  static at(p: TBMPrivateIterator, i: number): TBMPrivateIterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tbm", 0, "ptr", 0], ["spageptr", 8, "i32", 0], ["schunkptr", 12, "i32", 0], ["schunkbit", 16, "i32", 0]];
}

/**
 * Holds the shared members of the iterator so that multiple processes
 * can jointly iterate.
 */
export class TBMSharedIteratorState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of entries in pagetable */
  get nentries(): number { return this.$m.getI32(this.$o); }
  set nentries(v: number) { this.$m.setI32(this.$o, v); }
  /** limit on same to meet maxbytes */
  get maxentries(): number { return this.$m.getI32(this.$o + 4); }
  set maxentries(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** number of exact entries in pagetable */
  get npages(): number { return this.$m.getI32(this.$o + 8); }
  set npages(v: number) { this.$m.setI32(this.$o + 8, v); }
  /** number of lossy entries in pagetable */
  get nchunks(): number { return this.$m.getI32(this.$o + 12); }
  set nchunks(v: number) { this.$m.setI32(this.$o + 12, v); }
  /** dsa pointers to head of pagetable data */
  get pagetable(): dsa_pointer { return this.$m.getU32(this.$o + 16); }
  set pagetable(v: dsa_pointer) { this.$m.setU32(this.$o + 16, v); }
  /** dsa pointer to page array */
  get spages(): dsa_pointer { return this.$m.getU32(this.$o + 20); }
  set spages(v: dsa_pointer) { this.$m.setU32(this.$o + 20, v); }
  /** dsa pointer to chunk array */
  get schunks(): dsa_pointer { return this.$m.getU32(this.$o + 24); }
  set schunks(v: dsa_pointer) { this.$m.setU32(this.$o + 24, v); }
  /** lock to protect below members */
  get lock(): LWLock { return new LWLock(this.$m, this.$o + 28); }
  set lock(v: LWLock) { this.lock.$set(v); }
  /** next spages index */
  get spageptr(): number { return this.$m.getI32(this.$o + 44); }
  set spageptr(v: number) { this.$m.setI32(this.$o + 44, v); }
  /** next schunks index */
  get schunkptr(): number { return this.$m.getI32(this.$o + 48); }
  set schunkptr(v: number) { this.$m.setI32(this.$o + 48, v); }
  /** next bit to check in current schunk */
  get schunkbit(): number { return this.$m.getI32(this.$o + 52); }
  set schunkbit(v: number) { this.$m.setI32(this.$o + 52, v); }
  static of(p: any): TBMSharedIteratorState { return p === null || p.constructor === TBMSharedIteratorState ? p : p.$m !== undefined ? new TBMSharedIteratorState(p.$m, p.$o) : asView(TBMSharedIteratorState, p); }
  static at(p: Ptr, i: number): TBMSharedIteratorState { return new TBMSharedIteratorState(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): TBMSharedIteratorState { return new TBMSharedIteratorState(p.$m, p.$o + n); }
  static alloc(n: number = 56): TBMSharedIteratorState { const o = reserve(n); return new TBMSharedIteratorState(reserved, o); }
  static palloc(n: number = 56): TBMSharedIteratorState { const o = allocator.take(allocator.current(), n); return new TBMSharedIteratorState(reserved, o); }
  static $size = 56;
}

/** pagetable iteration array. */
export class PTIterationArray extends bare(pg_atomic_uint32) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** index array */
  index$at(i: number): number { return this.$m.getI32(this.$o + 4 + i * 4); }
  index$put(i: number, v: number): number { this.$m.setI32(this.$o + 4 + i * 4, v); return v; }
  get index(): Arr<number> { return arrIn(this.$m, this.$o + 4, "i32", -1) as any; }
  set index(v: Arr<number>) { setArr(this.index, v, -1); }
  static of(p: any): PTIterationArray { return p === null || p.constructor === PTIterationArray ? p : p.$m !== undefined ? new PTIterationArray(p.$m, p.$o) : asView(PTIterationArray, p); }
  static at(p: Ptr, i: number): PTIterationArray { return new PTIterationArray(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): PTIterationArray { return new PTIterationArray(p.$m, p.$o + n); }
  static alloc(n: number = 4): PTIterationArray { const o = reserve(n); return new PTIterationArray(reserved, o); }
  static palloc(n: number = 4): PTIterationArray { const o = allocator.take(allocator.current(), n); return new PTIterationArray(reserved, o); }
  static $size = 4;
}

/**
 * same as TBMPrivateIterator, but it is used for joint iteration, therefore
 * this also holds a reference to the shared state.
 */
export class TBMSharedIterator extends Struct {
  /** shared state */
  state: TBMSharedIteratorState = null;
  /** pagetable element array */
  ptbase: PTEntryArray = null;
  /** sorted exact page index list */
  ptpages: PTIterationArray = null;
  /** sorted lossy page index list */
  ptchunks: PTIterationArray = null;
  $copy(s: any): void { this.state = s.state; this.ptbase = s.ptbase; this.ptpages = s.ptpages; this.ptchunks = s.ptchunks; }
  $clear(): void { this.state = null; this.ptbase = null; this.ptpages = null; this.ptchunks = null; }
  static at(p: TBMSharedIterator, i: number): TBMSharedIterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["state", 0, "ptr", 0], ["ptbase", 8, "ptr", 0], ["ptpages", 16, "ptr", 0], ["ptchunks", 24, "ptr", 0]];
}

/** For error reports. */
const $c = 'tidbitmap.c';

export function pagetable_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 48n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'pagetable_compute_size')("hash table too large");
  }
  return size;
}

export function pagetable_update_parameters(tb: pagetable_hash, newsize: bigint): void {
  const size: bigint = pagetable_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function pagetable_initial_bucket(tb: pagetable_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function pagetable_next(tb: pagetable_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function pagetable_prev(tb: pagetable_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function pagetable_distance(tb: pagetable_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function pagetable_entry_hash(tb: pagetable_hash, entry: PagetableEntry): number {
  return murmurhash32(entry.blockno);
}

export function pagetable_create(ctx: MemoryContextData, nelements: number, private_data: any): pagetable_hash {
  let tb: pagetable_hash = null;
  let size: bigint = 0n;
  tb = new pagetable_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = pagetable_compute_size(size);
  tb.data = PagetableEntry.of(pagetable_allocate(tb, Number(BigInt.asUintN(64, 48n * size))));
  pagetable_update_parameters(tb, size);
  return tb;
}

export function pagetable_destroy(tb: pagetable_hash): void {
  pagetable_free(tb, tb.data);
  pfree(tb);
}

export function pagetable_grow(tb: pagetable_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: PagetableEntry = tb.data;
  let newdata: PagetableEntry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = pagetable_compute_size(newsize);
  tb.data = PagetableEntry.of(pagetable_allocate(tb, Number(BigInt.asUintN(64, 48n * newsize))));
  pagetable_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: PagetableEntry = PagetableEntry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = pagetable_entry_hash(tb, oldentry);
    optimal = pagetable_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: PagetableEntry = PagetableEntry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: PagetableEntry = null;
      hash = pagetable_entry_hash(tb, oldentry);
      startelem2 = pagetable_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = PagetableEntry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = pagetable_next(tb, curelem, startelem2);
      }
      memcpy(newentry, oldentry, PagetableEntry.$size);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  pagetable_free(tb, olddata);
}

export function pagetable_insert_hash_internal(tb: pagetable_hash, key: BlockNumber, hash: number, found: Arr<boolean>): PagetableEntry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: PagetableEntry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'pagetable_insert_hash_internal')("hash table size exceeded");
      }
      pagetable_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = pagetable_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: PagetableEntry = PagetableEntry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        entry.blockno = key;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (entry.blockno === key) {
        found[0] = true;
        return entry;
      }
      curhash = pagetable_entry_hash(tb, entry);
      curoptimal = pagetable_initial_bucket(tb, curhash);
      curdist = pagetable_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: PagetableEntry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: PagetableEntry = null;
          emptyelem = pagetable_next(tb, emptyelem, startelem);
          emptyentry = PagetableEntry.at(data, emptyelem);
          if (emptyentry.status === SH_STATUS_EMPTY) {
            lastentry = emptyentry;
            break;
          }
          if (++emptydist > 150 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            continue restart$again;
          }
        }
        moveelem = emptyelem;
        while (moveelem !== curelem) {
          let moveentry: PagetableEntry = null;
          moveelem = pagetable_prev(tb, moveelem, startelem);
          moveentry = PagetableEntry.at(data, moveelem);
          memcpy(lastentry, moveentry, PagetableEntry.$size);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        entry.blockno = key;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = pagetable_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function pagetable_insert(tb: pagetable_hash, key: BlockNumber, found: Arr<boolean>): PagetableEntry {
  const hash: number = murmurhash32(key);
  return pagetable_insert_hash_internal(tb, key, hash, found);
}

export function pagetable_lookup_hash_internal(tb: pagetable_hash, key: BlockNumber, hash: number): PagetableEntry {
  const startelem: number = pagetable_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: PagetableEntry = PagetableEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return null;
    }
    if (entry.blockno === key) {
      return entry;
    }
    curelem = pagetable_next(tb, curelem, startelem);
  }
}

export function pagetable_lookup(tb: pagetable_hash, key: BlockNumber): PagetableEntry {
  const hash: number = murmurhash32(key);
  return pagetable_lookup_hash_internal(tb, key, hash);
}

export function pagetable_delete(tb: pagetable_hash, key: BlockNumber): boolean {
  const hash: number = murmurhash32(key);
  const startelem: number = pagetable_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: PagetableEntry = PagetableEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return false;
    }
    if (entry.status === SH_STATUS_IN_USE && entry.blockno === key) {
      let lastentry: PagetableEntry = entry;
      tb.members = (tb.members - 1) >>> 0;
      while (true) {
        let curentry: PagetableEntry = null;
        let curhash: number = 0;
        let curoptimal: number = 0;
        curelem = pagetable_next(tb, curelem, startelem);
        curentry = PagetableEntry.at(tb.data, curelem);
        if (curentry.status !== SH_STATUS_IN_USE) {
          lastentry.status = SH_STATUS_EMPTY;
          break;
        }
        curhash = pagetable_entry_hash(tb, curentry);
        curoptimal = pagetable_initial_bucket(tb, curhash);
        if (curoptimal === curelem) {
          lastentry.status = SH_STATUS_EMPTY;
          break;
        }
        memcpy(lastentry, curentry, PagetableEntry.$size);
        lastentry = curentry;
      }
      return true;
    }
    curelem = pagetable_next(tb, curelem, startelem);
  }
}

export function pagetable_start_iterate(tb: pagetable_hash, iter: pagetable_iterator): void {
  let startelem: bigint = 18446744073709551615n;
  for (let i: number = 0; BigInt(i) < tb.size; i++) {
    const entry: PagetableEntry = PagetableEntry.at(tb.data, i);
    if (entry.status !== SH_STATUS_IN_USE) {
      startelem = BigInt(i);
      break;
    }
  }
  iter.cur = Number(BigInt.asUintN(32, startelem));
  iter.end = iter.cur;
  iter.done = false;
}

export function pagetable_start_iterate_at(tb: pagetable_hash, iter: pagetable_iterator, at: number): void {
  iter.cur = (at & tb.sizemask) >>> 0;
  iter.end = iter.cur;
  iter.done = false;
}

export function pagetable_iterate(tb: pagetable_hash, iter: pagetable_iterator): PagetableEntry {
  while (!iter.done) {
    let elem: PagetableEntry = null;
    elem = PagetableEntry.at(tb.data, iter.cur);
    iter.cur = ((iter.cur - 1) >>> 0 & tb.sizemask) >>> 0;
    if ((iter.cur & tb.sizemask) >>> 0 === (iter.end & tb.sizemask) >>> 0) {
      iter.done = true;
    }
    if (elem.status === SH_STATUS_IN_USE) {
      return elem;
    }
  }
  return null;
}

// When we have to switch over to lossy storage, we use a data structure
// with one bit per page, where all pages having the same number DIV
// PAGES_PER_CHUNK are aggregated into one chunk.  When a chunk is present
// and has the bit set for a given page, there must not be a per-page entry
// for that page in the page table.
//
// We actually store both exact pages and lossy chunks in the same hash
// table, using identical data structures.  (This is because the memory
// management for hashtables doesn't easily/efficiently allow space to be
// transferred easily from one hashtable to another.)  Therefore it's best
// if PAGES_PER_CHUNK is the same as TBM_MAX_TUPLES_PER_PAGE, or at least not
// too different.  But we also want PAGES_PER_CHUNK to be a power of 2 to
// avoid expensive integer remainder operations.  So, define it like this:

// We use BITS_PER_BITMAPWORD and typedef bitmapword from nodes/bitmapset.h

// number of active words for an exact page:

// number of active words for a lossy chunk:

// The hashtable entries are represented by this data structure.  For
// an exact page, blockno is the page number and bit k of the bitmap
// represents tuple offset k+1.  For a lossy chunk, blockno is the first
// page in the chunk (this must be a multiple of PAGES_PER_CHUNK) and
// bit k represents page blockno+k.  Note that it is not possible to
// have exact storage for the first page of a chunk if we are using
// lossy storage for any page in the chunk's range, since the same
// hashtable entry has to serve both purposes.
//
// recheck is used only on exact pages --- it indicates that although
// only the stated tuples need be checked, the full index qual condition
// must be checked for each (ie, these are candidate matches).

// page number (hashtable key)

// hash entry status

// T = lossy storage, F = exact

// should the tuples be rechecked?

// Holds array of pagetable entries.

// no. of iterator attached

// We want to avoid the overhead of creating the hashtable, which is
// comparatively large, when not necessary. Particularly when we are using a
// bitmap scan on the inside of a nestloop join: a bitmap may well live only
// long enough to accumulate one entry in such cases.  We therefore avoid
// creating an actual hashtable until we need two pagetable entries.  When
// just one pagetable entry is needed, we store it in a fixed field of
// TIDBitMap.  (NOTE: we don't get rid of the hashtable if the bitmap later
// shrinks down to zero or one page again.  So, status can be TBM_HASH even
// when nentries is zero or one.)

// no hashtable, nentries == 0

// entry1 contains the single entry

// pagetable is valid, entry1 is not

// Current iterating state of the TBM.

// not yet converted to page and chunk array

// converted to local page and chunk array

// converted to shared page and chunk array

// Here is the representation for a whole TIDBitMap:

// to make it a valid Node

// memory context containing me

// see codes above

// hash table of PagetableEntry's

// number of entries in pagetable

// limit on same to meet maxbytes

// number of exact entries in pagetable

// number of lossy entries in pagetable

// tbm_begin_iterate called?

// offset to start lossifying hashtable at

// used when status == TBM_ONE_PAGE

// these are valid when iterating is true:

// sorted exact-page list, or NULL

// sorted lossy-chunk list, or NULL

// dsa_pointer to the element array

// dsa_pointer to the old element array

// dsa_pointer to the page array

// dsa_pointer to the chunk array

// reference to per-query dsa area

// When iterating over a backend-local bitmap in sorted order, a
// TBMPrivateIterator is used to track our progress.  There can be several
// iterators scanning the same bitmap concurrently.  Note that the bitmap
// becomes read-only as soon as any iterator is created.

// TIDBitmap we're iterating over

// next spages index

// next schunks index

// next bit to check in current schunk

// Holds the shared members of the iterator so that multiple processes
// can jointly iterate.

// number of entries in pagetable

// limit on same to meet maxbytes

// number of exact entries in pagetable

// number of lossy entries in pagetable

// dsa pointers to head of pagetable data

// dsa pointer to page array

// dsa pointer to chunk array

// lock to protect below members

// next spages index

// next schunks index

// next bit to check in current schunk

// pagetable iteration array.

// no. of iterator attached

// index array

// same as TBMPrivateIterator, but it is used for joint iteration, therefore
// this also holds a reference to the shared state.

// shared state

// pagetable element array

// sorted exact page index list

// sorted lossy page index list

// Local function prototypes

// define hashtable mapping block numbers to PagetableEntry's

/**
 * tbm_create - create an initially-empty bitmap
 *
 * The bitmap will live in the memory context that is CurrentMemoryContext
 * at the time of this call.  It will be limited to (approximately) maxbytes
 * total memory consumption.  If the DSA passed to this function is not NULL
 * then the memory for storing elements of the underlying page table will
 * be allocated from the DSA.
 */
export function tbm_create(maxbytes: number, dsa: dsa_area): TIDBitmap {
  let tbm: TIDBitmap = null;
  // Create the TIDBitmap struct and zero all its fields
  tbm = makeNode(TIDBitmap, T_TIDBitmap);
  tbm.mcxt = CurrentMemoryContext;
  tbm.status = TBM_EMPTY;
  tbm.maxentries = tbm_calculate_entries(maxbytes);
  tbm.lossify_start = 0;
  tbm.dsa = dsa;
  tbm.dsapagetable = InvalidDsaPointer;
  tbm.dsapagetableold = InvalidDsaPointer;
  tbm.ptpages = InvalidDsaPointer;
  tbm.ptchunks = InvalidDsaPointer;
  return tbm;
}

/**
 * Actually create the hashtable.  Since this is a moderately expensive
 * proposition, we don't do it until we have to.
 */
export function tbm_create_pagetable(tbm: TIDBitmap): void {
  tbm.pagetable = pagetable_create(tbm.mcxt, 128, tbm);
  // If entry1 is valid, push it into the hashtable
  if (tbm.status === TBM_ONE_PAGE) {
    let page: PagetableEntry = null;
    const found = [false];
    let oldstatus: number = 0;
    page = pagetable_insert(tbm.pagetable, tbm.entry1.blockno, found);
    oldstatus = page.status;
    memcpy(page, tbm.entry1, PagetableEntry.$size);
    page.status = oldstatus;
  }
  tbm.status = TBM_HASH;
}

/** tbm_free - free a TIDBitmap */
export function tbm_free(tbm: TIDBitmap): void {
  if (tbm.pagetable) {
    pagetable_destroy(tbm.pagetable);
  }
  if (tbm.spages) {
    pfree(tbm.spages);
  }
  if (tbm.schunks) {
    pfree(tbm.schunks);
  }
  pfree(tbm);
}

/**
 * tbm_free_shared_area - free shared state
 *
 * Free shared iterator state, Also free shared pagetable and iterator arrays
 * memory if they are not referred by any of the shared iterator i.e recount
 * is becomes 0.
 */
export function tbm_free_shared_area(dsa: dsa_area, dp: dsa_pointer): void {
  const istate: TBMSharedIteratorState = TBMSharedIteratorState.of(dsa_get_address(dsa, dp));
  let ptbase: PTEntryArray = null;
  let ptpages: PTIterationArray = null;
  let ptchunks: PTIterationArray = null;
  if (istate.pagetable !== 0) {
    ptbase = PTEntryArray.of(dsa_get_address(dsa, istate.pagetable));
    if (pg_atomic_sub_fetch_u32(ptbase, 1) === 0) {
      dsa_free(dsa, istate.pagetable);
    }
  }
  if (istate.spages !== 0) {
    ptpages = PTIterationArray.of(dsa_get_address(dsa, istate.spages));
    if (pg_atomic_sub_fetch_u32(ptpages, 1) === 0) {
      dsa_free(dsa, istate.spages);
    }
  }
  if (istate.schunks !== 0) {
    ptchunks = PTIterationArray.of(dsa_get_address(dsa, istate.schunks));
    if (pg_atomic_sub_fetch_u32(ptchunks, 1) === 0) {
      dsa_free(dsa, istate.schunks);
    }
  }
  dsa_free(dsa, dp);
}

/**
 * tbm_add_tuples - add some tuple IDs to a TIDBitmap
 *
 * If recheck is true, then the recheck flag will be set in the
 * TBMIterateResult when any of these tuples are reported out.
 */
export function tbm_add_tuples(tbm: TIDBitmap, tids: ItemPointerData, ntids: number, recheck: boolean): void {
  let currblk: BlockNumber = InvalidBlockNumber;
  let page: PagetableEntry = null; // only valid when currblk is valid
  for (let i: number = 0; i < ntids; i++) {
    const blk: BlockNumber = ItemPointerGetBlockNumber(ItemPointerData.at(tids, i));
    const off: OffsetNumber = ItemPointerGetOffsetNumber(ItemPointerData.at(tids, i));
    let wordnum: number = 0;
    let bitnum: number = 0;
    // safety check to ensure we don't overrun bit array bounds
    if (off < 1 || off > TBM_MAX_TUPLES_PER_PAGE) {
      throw elog(21, $c, 383, 'tbm_add_tuples')("tuple offset out of range: %u", off);
    }
    // Look up target page unless we already did.  This saves cycles when
    // the input includes consecutive tuples on the same page, which is
    // common enough to justify an extra test here.
    if (blk !== currblk) {
      if (tbm_page_is_lossy(tbm, blk)) {
        page = null; // remember page is lossy
      } else {
        page = tbm_get_pageentry(tbm, blk);
      }
      currblk = blk;
    }
    if (page === null) {
      continue;
    }
    // whole page is already marked
    if (page.ischunk) {
      // The page is a lossy chunk header, set bit for itself
      wordnum = bitnum = 0;
    } else {
      // Page is exact, so set bit for individual tuple
      wordnum = Math.trunc((off - 1) / 32);
      bitnum = (off - 1) % 32;
    }
    page.words$put(wordnum, (page.words$at(wordnum) | (1 << bitnum) >>> 0) >>> 0);
    page.recheck = (+page.recheck | +recheck) !== 0;
    if (tbm.nentries > tbm.maxentries) {
      tbm_lossify(tbm);
      // Page could have been converted to lossy, so force new lookup
      currblk = InvalidBlockNumber;
    }
  }
}

/**
 * tbm_add_page - add a whole page to a TIDBitmap
 *
 * This causes the whole page to be reported (with the recheck flag)
 * when the TIDBitmap is scanned.
 */
export function tbm_add_page(tbm: TIDBitmap, pageno: BlockNumber): void {
  // Enter the page in the bitmap, or mark it lossy if already present
  tbm_mark_page_lossy(tbm, pageno);
  // If we went over the memory limit, lossify some more pages
  if (tbm.nentries > tbm.maxentries) {
    tbm_lossify(tbm);
  }
}

/**
 * tbm_union - set union
 *
 * a is modified in-place, b is not changed
 */
export function tbm_union(a: TIDBitmap, b: TIDBitmap): void {
  // Nothing to do if b is empty
  if (b.nentries === 0) {
    return;
  }
  // Scan through chunks and pages in b, merge into a
  if (b.status === TBM_ONE_PAGE) {
    tbm_union_page(a, b.entry1);
  } else {
    let bpage: PagetableEntry = null;
    const i = new pagetable_iterator();
    pagetable_start_iterate(b.pagetable, i);
    while ((bpage = pagetable_iterate(b.pagetable, i)) !== null) {
      tbm_union_page(a, bpage);
    }
  }
}

/** Process one page of b during a union op */
export function tbm_union_page(a: TIDBitmap, bpage: PagetableEntry): void {
  let apage: PagetableEntry = null;
  if (bpage.ischunk) {
    // Scan b's chunk, mark each indicated page lossy in a
    for (let wordnum: number = 0; wordnum < WORDS_PER_CHUNK; wordnum++) {
      let w: bitmapword = bpage.words$at(wordnum);
      if (w !== 0) {
        let pg: BlockNumber = 0;
        pg = (bpage.blockno + (wordnum * BITS_PER_BITMAPWORD >>> 0)) >>> 0;
        while (w !== 0) {
          if (w & 1) {
            tbm_mark_page_lossy(a, pg);
          }
          pg = (pg + 1) >>> 0;
          w = w >>> 1;
        }
      }
    }
  } else if (tbm_page_is_lossy(a, bpage.blockno)) {
    // page is already lossy in a, nothing to do
    return;
  } else {
    apage = tbm_get_pageentry(a, bpage.blockno);
    if (apage.ischunk) {
      // The page is a lossy chunk header, set bit for itself
      apage.words$put(0, (apage.words$at(0) | 1) >>> 0);
    } else {
      // Both pages are exact, merge at the bit level
      for (let wordnum: number = 0; wordnum < WORDS_PER_PAGE; wordnum++) {
        apage.words$put(wordnum, (apage.words$at(wordnum) | bpage.words$at(wordnum)) >>> 0);
      }
      apage.recheck = (+apage.recheck | +bpage.recheck) !== 0;
    }
  }
  if (a.nentries > a.maxentries) {
    tbm_lossify(a);
  }
}

/**
 * tbm_intersect - set intersection
 *
 * a is modified in-place, b is not changed
 */
export function tbm_intersect(a: TIDBitmap, b: TIDBitmap): void {
  // Nothing to do if a is empty
  if (a.nentries === 0) {
    return;
  }
  // Scan through chunks and pages in a, try to match to b
  if (a.status === TBM_ONE_PAGE) {
    if (tbm_intersect_page(a, a.entry1, b)) {
      // Page is now empty, remove it from a
      a.npages--;
      a.nentries--;
      a.status = TBM_EMPTY;
    }
  } else {
    let apage: PagetableEntry = null;
    const i = new pagetable_iterator();
    pagetable_start_iterate(a.pagetable, i);
    while ((apage = pagetable_iterate(a.pagetable, i)) !== null) {
      if (tbm_intersect_page(a, apage, b)) {
        // Page or chunk is now empty, remove it from a
        if (apage.ischunk) {
          a.nchunks--;
        } else {
          a.npages--;
        }
        a.nentries--;
        if (!pagetable_delete(a.pagetable, apage.blockno)) {
          throw elog(21, $c, 565, 'tbm_intersect')("hash table corrupted");
        }
      }
    }
  }
}

/**
 * Process one page of a during an intersection op
 *
 * Returns true if apage is now empty and should be deleted from a
 */
export function tbm_intersect_page(a: TIDBitmap, apage: PagetableEntry, b: TIDBitmap): boolean {
  let bpage: PagetableEntry = null;
  if (apage.ischunk) {
    // Scan each bit in chunk, try to clear
    let candelete: boolean = true;
    for (let wordnum: number = 0; wordnum < WORDS_PER_CHUNK; wordnum++) {
      let w: bitmapword = apage.words$at(wordnum);
      if (w !== 0) {
        let neww: bitmapword = w;
        let pg: BlockNumber = 0;
        let bitnum: number = 0;
        pg = (apage.blockno + (wordnum * BITS_PER_BITMAPWORD >>> 0)) >>> 0;
        bitnum = 0;
        while (w !== 0) {
          if (w & 1) {
            if (!tbm_page_is_lossy(b, pg) && tbm_find_pageentry(b, pg) === null) {
              // Page is not in b at all, lose lossy bit
              neww = (neww & ~((1 << bitnum) >>> 0) >>> 0) >>> 0;
            }
          }
          pg = (pg + 1) >>> 0;
          bitnum++;
          w = w >>> 1;
        }
        apage.words$put(wordnum, neww);
        if (neww !== 0) {
          candelete = false;
        }
      }
    }
    return candelete;
  } else if (tbm_page_is_lossy(b, apage.blockno)) {
    // Some of the tuples in 'a' might not satisfy the quals for 'b', but
    // because the page 'b' is lossy, we don't know which ones. Therefore
    // we mark 'a' as requiring rechecks, to indicate that at most those
    // tuples set in 'a' are matches.
    apage.recheck = true;
    return false;
  } else {
    let candelete: boolean = true;
    bpage = tbm_find_pageentry(b, apage.blockno);
    if (bpage !== null) {
      // Both pages are exact, merge at the bit level
      for (let wordnum: number = 0; wordnum < WORDS_PER_PAGE; wordnum++) {
        apage.words$put(wordnum, (apage.words$at(wordnum) & bpage.words$at(wordnum)) >>> 0);
        if (apage.words$at(wordnum) !== 0) {
          candelete = false;
        }
      }
      apage.recheck = (+apage.recheck | +bpage.recheck) !== 0;
    }
    // If there is no matching b page, we can just delete the a page
    return candelete;
  }
}

/** tbm_is_empty - is a TIDBitmap completely empty? */
export function tbm_is_empty(tbm: TIDBitmap): boolean {
  return tbm.nentries === 0;
}

/**
 * tbm_begin_private_iterate - prepare to iterate through a TIDBitmap
 *
 * The TBMPrivateIterator struct is created in the caller's memory context.
 * For a clean shutdown of the iteration, call tbm_end_private_iterate; but
 * it's okay to just allow the memory context to be released, too.  It is
 * caller's responsibility not to touch the TBMPrivateIterator anymore once
 * the TIDBitmap is freed.
 *
 * NB: after this is called, it is no longer allowed to modify the contents
 * of the bitmap.  However, you can call this multiple times to scan the
 * contents repeatedly, including parallel scans.
 */
export function tbm_begin_private_iterate(tbm: TIDBitmap): TBMPrivateIterator {
  let iterator: TBMPrivateIterator = null;
  // Create the TBMPrivateIterator struct, with enough trailing space to
  // serve the needs of the TBMIterateResult sub-struct.
  iterator = new TBMPrivateIterator();
  iterator.tbm = tbm;
  // Initialize iteration pointers.
  iterator.spageptr = 0;
  iterator.schunkptr = 0;
  iterator.schunkbit = 0;
  // If we have a hashtable, create and fill the sorted page lists, unless
  // we already did that for a previous iterator.  Note that the lists are
  // attached to the bitmap not the iterator, so they can be used by more
  // than one iterator.
  if (tbm.status === TBM_HASH && tbm.iterating === TBM_NOT_ITERATING) {
    let page: PagetableEntry = null;
    let npages: number = 0;
    let nchunks: number = 0;
    if (tbm.spages === null && tbm.npages > 0) {
      tbm.spages = newArray(tbm.npages, null);
    }
    if (tbm.schunks === null && tbm.nchunks > 0) {
      tbm.schunks = newArray(tbm.nchunks, null);
    }
    npages = nchunks = 0;
    const i = new pagetable_iterator();
    pagetable_start_iterate(tbm.pagetable, i);
    while ((page = pagetable_iterate(tbm.pagetable, i)) !== null) {
      if (page.ischunk) {
        tbm.schunks[nchunks++] = page;
      } else {
        tbm.spages[npages++] = page;
      }
    }
    if (npages > 1) {
      pg_qsort(tbm.spages, npages, 8, tbm_comparator);
    }
    if (nchunks > 1) {
      pg_qsort(tbm.schunks, nchunks, 8, tbm_comparator);
    }
  }
  tbm.iterating = TBM_ITERATING_PRIVATE;
  return iterator;
}

/**
 * tbm_prepare_shared_iterate - prepare shared iteration state for a TIDBitmap.
 *
 * The necessary shared state will be allocated from the DSA passed to
 * tbm_create, so that multiple processes can attach to it and iterate jointly.
 *
 * This will convert the pagetable hash into page and chunk array of the index
 * into pagetable array.
 */
export function tbm_prepare_shared_iterate(tbm: TIDBitmap): dsa_pointer {
  let dp: dsa_pointer = 0;
  let istate: TBMSharedIteratorState = null;
  let ptbase: PTEntryArray = null;
  let ptpages: PTIterationArray = null;
  let ptchunks: PTIterationArray = null;
  // Allocate TBMSharedIteratorState from DSA to hold the shared members and
  // lock, this will also be used by multiple worker for shared iterate.
  dp = dsa_allocate_extended(tbm.dsa, TBMSharedIteratorState.$size, 0x4);
  istate = TBMSharedIteratorState.of(dsa_get_address(tbm.dsa, dp));
  // If we're not already iterating, create and fill the sorted page lists.
  // (If we are, the sorted page lists are already stored in the TIDBitmap,
  // and we can just reuse them.)
  if (tbm.iterating === TBM_NOT_ITERATING) {
    let page: PagetableEntry = null;
    let idx: number = 0;
    let npages: number = 0;
    let nchunks: number = 0;
    // Allocate the page and chunk array memory from the DSA to share
    // across multiple processes.
    if (tbm.npages) {
      tbm.ptpages = dsa_allocate_extended(tbm.dsa, sizeof(PTIterationArray) + tbm.npages * 4, 0);
      ptpages = PTIterationArray.of(dsa_get_address(tbm.dsa, tbm.ptpages));
      pg_atomic_init_u32(ptpages, 0);
    }
    if (tbm.nchunks) {
      tbm.ptchunks = dsa_allocate_extended(tbm.dsa, sizeof(PTIterationArray) + tbm.nchunks * 4, 0);
      ptchunks = PTIterationArray.of(dsa_get_address(tbm.dsa, tbm.ptchunks));
      pg_atomic_init_u32(ptchunks, 0);
    }
    // If TBM status is TBM_HASH then iterate over the pagetable and
    // convert it to page and chunk arrays.  But if it's in the
    // TBM_ONE_PAGE mode then directly allocate the space for one entry
    // from the DSA.
    npages = nchunks = 0;
    if (tbm.status === TBM_HASH) {
      ptbase = PTEntryArray.of(dsa_get_address(tbm.dsa, tbm.dsapagetable));
      const i = new pagetable_iterator();
      pagetable_start_iterate(tbm.pagetable, i);
      while ((page = pagetable_iterate(tbm.pagetable, i)) !== null) {
        idx = (page.$o - ptbase.ptentry.$o) / 48 | 0;
        if (page.ischunk) {
          ptchunks.index$put(nchunks++, idx);
        } else {
          ptpages.index$put(npages++, idx);
        }
      }
    } else if (tbm.status === TBM_ONE_PAGE) {
      // In one page mode allocate the space for one pagetable entry,
      // initialize it, and directly store its index (i.e. 0) in the
      // page array.
      tbm.dsapagetable = dsa_allocate_extended(tbm.dsa, 52, 0);
      ptbase = PTEntryArray.of(dsa_get_address(tbm.dsa, tbm.dsapagetable));
      memcpy(ptbase.ptentry, tbm.entry1, PagetableEntry.$size);
      ptpages.index$put(0, 0);
    }
    if (ptbase !== null) {
      pg_atomic_init_u32(ptbase, 0);
    }
    if (npages > 1) {
      qsort_arg(typed(ptpages.index, "i32"), npages, 4, tbm_shared_comparator, ptbase.ptentry);
    }
    if (nchunks > 1) {
      qsort_arg(typed(ptchunks.index, "i32"), nchunks, 4, tbm_shared_comparator, ptbase.ptentry);
    }
  }
  // Store the TBM members in the shared state so that we can share them
  // across multiple processes.
  istate.nentries = tbm.nentries;
  istate.maxentries = tbm.maxentries;
  istate.npages = tbm.npages;
  istate.nchunks = tbm.nchunks;
  istate.pagetable = tbm.dsapagetable;
  istate.spages = tbm.ptpages;
  istate.schunks = tbm.ptchunks;
  ptbase = PTEntryArray.of(dsa_get_address(tbm.dsa, tbm.dsapagetable));
  ptpages = PTIterationArray.of(dsa_get_address(tbm.dsa, tbm.ptpages));
  ptchunks = PTIterationArray.of(dsa_get_address(tbm.dsa, tbm.ptchunks));
  // For every shared iterator referring to pagetable and iterator array,
  // increase the refcount by 1 so that while freeing the shared iterator we
  // don't free pagetable and iterator array until its refcount becomes 0.
  if (ptbase !== null) {
    pg_atomic_add_fetch_u32(ptbase, 1);
  }
  if (ptpages !== null) {
    pg_atomic_add_fetch_u32(ptpages, 1);
  }
  if (ptchunks !== null) {
    pg_atomic_add_fetch_u32(ptchunks, 1);
  }
  // Initialize the iterator lock
  LWLockInitialize(istate.lock, LWTRANCHE_SHARED_TIDBITMAP);
  // Initialize the shared iterator state
  istate.schunkbit = 0;
  istate.schunkptr = 0;
  istate.spageptr = 0;
  tbm.iterating = TBM_ITERATING_SHARED;
  return dp;
}

/**
 * tbm_extract_page_tuple - extract the tuple offsets from a page
 *
 * Returns the number of offsets it filled in if <= max_offsets. Otherwise,
 * fills in as many offsets as fit and returns the total number of offsets in
 * the page.
 */
export function tbm_extract_page_tuple(iteritem: TBMIterateResult, offsets: Arr<OffsetNumber>, max_offsets: number): number {
  const page: PagetableEntry = PagetableEntry.of(iteritem.internal_page);
  let ntuples: number = 0;
  for (let wordnum: number = 0; wordnum < WORDS_PER_PAGE; wordnum++) {
    let w: bitmapword = page.words$at(wordnum);
    if (w !== 0) {
      let off: number = wordnum * BITS_PER_BITMAPWORD + 1;
      while (w !== 0) {
        if (w & 1) {
          if (ntuples >>> 0 < max_offsets) {
            offsets[ntuples] = off & 0xffff;
          }
          ntuples++;
        }
        off++;
        w = w >>> 1;
      }
    }
  }
  return ntuples;
}

/** tbm_advance_schunkbit - Advance the schunkbit */
export function tbm_advance_schunkbit(chunk: PagetableEntry, schunkbitp: Arr<number>): void {
  let schunkbit: number = schunkbitp[0];
  while (schunkbit < PAGES_PER_CHUNK) {
    const wordnum: number = Math.trunc(schunkbit / 32);
    const bitnum: number = schunkbit % 32;
    if ((chunk.words$at(wordnum) & (1 << bitnum) >>> 0) >>> 0 !== 0) {
      break;
    }
    schunkbit++;
  }
  schunkbitp[0] = schunkbit;
}

/**
 * tbm_private_iterate - scan through next page of a TIDBitmap
 *
 * Caller must pass in a TBMIterateResult to be filled.
 *
 * Pages are guaranteed to be delivered in numerical order.
 *
 * Returns false when there are no more pages to scan and true otherwise. When
 * there are no more pages to scan, tbmres->blockno is set to
 * InvalidBlockNumber.
 *
 * If lossy is true, then the bitmap is "lossy" and failed to remember
 * the exact tuples to look at on this page --- the caller must examine all
 * tuples on the page and check if they meet the intended condition. If lossy
 * is false, the caller must later extract the tuple offsets from the page
 * pointed to by internal_page with tbm_extract_page_tuple.
 *
 * If tbmres->recheck is true, only the indicated tuples need be examined, but
 * the condition must be rechecked anyway.  (For ease of testing, recheck is
 * always set true when lossy is true.)
 */
export function tbm_private_iterate(iterator: TBMPrivateIterator, tbmres: TBMIterateResult): boolean {
  const tbm: TIDBitmap = iterator.tbm;
  // If lossy chunk pages remain, make sure we've advanced schunkptr/
  // schunkbit to the next set bit.
  while (iterator.schunkptr < tbm.nchunks) {
    const chunk: PagetableEntry = tbm.schunks[iterator.schunkptr];
    const schunkbit = [iterator.schunkbit];
    tbm_advance_schunkbit(chunk, schunkbit);
    if (schunkbit[0] < PAGES_PER_CHUNK) {
      iterator.schunkbit = schunkbit[0];
      break;
    }
    // advance to next chunk
    iterator.schunkptr++;
    iterator.schunkbit = 0;
  }
  // If both chunk and per-page data remain, must output the numerically
  // earlier page.
  if (iterator.schunkptr < tbm.nchunks) {
    const chunk: PagetableEntry = tbm.schunks[iterator.schunkptr];
    let chunk_blockno: BlockNumber = 0;
    chunk_blockno = (chunk.blockno + (iterator.schunkbit >>> 0)) >>> 0;
    if (iterator.spageptr >= tbm.npages || chunk_blockno < tbm.spages[iterator.spageptr].blockno) {
      // Return a lossy page indicator from the chunk
      tbmres.blockno = chunk_blockno;
      tbmres.lossy = true;
      tbmres.recheck = true;
      tbmres.internal_page = null;
      iterator.schunkbit++;
      return true;
    }
  }
  if (iterator.spageptr < tbm.npages) {
    let page: PagetableEntry = null;
    // In TBM_ONE_PAGE state, we don't allocate an spages[] array
    if (tbm.status === TBM_ONE_PAGE) {
      page = tbm.entry1;
    } else {
      page = tbm.spages[iterator.spageptr];
    }
    tbmres.internal_page = page;
    tbmres.blockno = page.blockno;
    tbmres.lossy = false;
    tbmres.recheck = page.recheck;
    iterator.spageptr++;
    return true;
  }
  // Nothing more in the bitmap
  tbmres.blockno = InvalidBlockNumber;
  return false;
}

/**
 * tbm_shared_iterate - scan through next page of a TIDBitmap
 *
 * As above, but this will iterate using an iterator which is shared
 * across multiple processes.  We need to acquire the iterator LWLock,
 * before accessing the shared members.
 */
export function tbm_shared_iterate(iterator: TBMSharedIterator, tbmres: TBMIterateResult): boolean {
  const istate: TBMSharedIteratorState = iterator.state;
  let ptbase: PagetableEntry = null;
  let idxpages: Arr<number> = null;
  let idxchunks: Arr<number> = null;
  if (iterator.ptbase !== null) {
    ptbase = iterator.ptbase.ptentry;
  }
  if (iterator.ptpages !== null) {
    idxpages = iterator.ptpages.index;
  }
  if (iterator.ptchunks !== null) {
    idxchunks = iterator.ptchunks.index;
  }
  // Acquire the LWLock before accessing the shared members
  LWLockAcquire(istate.lock, LW_EXCLUSIVE);
  // If lossy chunk pages remain, make sure we've advanced schunkptr/
  // schunkbit to the next set bit.
  while (istate.schunkptr < istate.nchunks) {
    const chunk: PagetableEntry = PagetableEntry.at(ptbase, idxchunks[istate.schunkptr]);
    const schunkbit = [istate.schunkbit];
    tbm_advance_schunkbit(chunk, schunkbit);
    if (schunkbit[0] < PAGES_PER_CHUNK) {
      istate.schunkbit = schunkbit[0];
      break;
    }
    // advance to next chunk
    istate.schunkptr++;
    istate.schunkbit = 0;
  }
  // If both chunk and per-page data remain, must output the numerically
  // earlier page.
  if (istate.schunkptr < istate.nchunks) {
    const chunk: PagetableEntry = PagetableEntry.at(ptbase, idxchunks[istate.schunkptr]);
    let chunk_blockno: BlockNumber = 0;
    chunk_blockno = (chunk.blockno + (istate.schunkbit >>> 0)) >>> 0;
    if (istate.spageptr >= istate.npages || chunk_blockno < PagetableEntry.at(ptbase, idxpages[istate.spageptr]).blockno) {
      // Return a lossy page indicator from the chunk
      tbmres.blockno = chunk_blockno;
      tbmres.lossy = true;
      tbmres.recheck = true;
      tbmres.internal_page = null;
      istate.schunkbit++;
      LWLockRelease(istate.lock);
      return true;
    }
  }
  if (istate.spageptr < istate.npages) {
    const page: PagetableEntry = PagetableEntry.at(ptbase, idxpages[istate.spageptr]);
    tbmres.internal_page = page;
    tbmres.blockno = page.blockno;
    tbmres.lossy = false;
    tbmres.recheck = page.recheck;
    istate.spageptr++;
    LWLockRelease(istate.lock);
    return true;
  }
  LWLockRelease(istate.lock);
  // Nothing more in the bitmap
  tbmres.blockno = InvalidBlockNumber;
  return false;
}

/**
 * tbm_end_private_iterate - finish an iteration over a TIDBitmap
 *
 * Currently this is just a pfree, but it might do more someday.  (For
 * instance, it could be useful to count open iterators and allow the
 * bitmap to return to read/write status when there are no more iterators.)
 */
export function tbm_end_private_iterate(iterator: TBMPrivateIterator): void {
  pfree(iterator);
}

/**
 * tbm_end_shared_iterate - finish a shared iteration over a TIDBitmap
 *
 * This doesn't free any of the shared state associated with the iterator,
 * just our backend-private state.
 */
export function tbm_end_shared_iterate(iterator: TBMSharedIterator): void {
  pfree(iterator);
}

/**
 * tbm_find_pageentry - find a PagetableEntry for the pageno
 *
 * Returns NULL if there is no non-lossy entry for the pageno.
 */
export function tbm_find_pageentry(tbm: TIDBitmap, pageno: BlockNumber): PagetableEntry {
  let page: PagetableEntry = null;
  if (tbm.nentries === 0) {
    // in case pagetable doesn't exist
    return null;
  }
  if (tbm.status === TBM_ONE_PAGE) {
    page = tbm.entry1;
    if (page.blockno !== pageno) {
      return null;
    }
    return page;
  }
  page = pagetable_lookup(tbm.pagetable, pageno);
  if (page === null) {
    return null;
  }
  if (page.ischunk) {
    return null; // don't want a lossy chunk header
  }
  return page;
}

/**
 * tbm_get_pageentry - find or create a PagetableEntry for the pageno
 *
 * If new, the entry is marked as an exact (non-chunk) entry.
 *
 * This may cause the table to exceed the desired memory size.  It is
 * up to the caller to call tbm_lossify() at the next safe point if so.
 */
export function tbm_get_pageentry(tbm: TIDBitmap, pageno: BlockNumber): PagetableEntry {
  let page: PagetableEntry = null;
  const found = [false];
  if (tbm.status === TBM_EMPTY) {
    // Use the fixed slot
    page = tbm.entry1;
    found[0] = false;
    tbm.status = TBM_ONE_PAGE;
  } else {
    if (tbm.status === TBM_ONE_PAGE) {
      page = tbm.entry1;
      if (page.blockno === pageno) {
        return page;
      }
      // Time to switch from one page to a hashtable
      tbm_create_pagetable(tbm);
    }
    // Look up or create an entry
    page = pagetable_insert(tbm.pagetable, pageno, found);
  }
  // Initialize it if not present before
  if (!found[0]) {
    const oldstatus: number = page.status;
    memset(page, 0, PagetableEntry.$size);
    page.status = oldstatus;
    page.blockno = pageno;
    // must count it too
    tbm.nentries++;
    tbm.npages++;
  }
  return page;
}

/** tbm_page_is_lossy - is the page marked as lossily stored? */
export function tbm_page_is_lossy(tbm: TIDBitmap, pageno: BlockNumber): boolean {
  let page: PagetableEntry = null;
  let chunk_pageno: BlockNumber = 0;
  let bitno: number = 0;
  // we can skip the lookup if there are no lossy chunks
  if (tbm.nchunks === 0) {
    return false;
  }
  bitno = pageno % PAGES_PER_CHUNK | 0;
  chunk_pageno = (pageno - (bitno >>> 0)) >>> 0;
  page = pagetable_lookup(tbm.pagetable, chunk_pageno);
  if (page !== null && page.ischunk) {
    const wordnum: number = Math.trunc(bitno / 32);
    const bitnum: number = bitno % 32;
    if ((page.words$at(wordnum) & (1 << bitnum) >>> 0) >>> 0 !== 0) {
      return true;
    }
  }
  return false;
}

/**
 * tbm_mark_page_lossy - mark the page number as lossily stored
 *
 * This may cause the table to exceed the desired memory size.  It is
 * up to the caller to call tbm_lossify() at the next safe point if so.
 */
export function tbm_mark_page_lossy(tbm: TIDBitmap, pageno: BlockNumber): void {
  let page: PagetableEntry = null;
  const found = [false];
  let chunk_pageno: BlockNumber = 0;
  let bitno: number = 0;
  let wordnum: number = 0;
  let bitnum: number = 0;
  // We force the bitmap into hashtable mode whenever it's lossy
  if (tbm.status !== TBM_HASH) {
    tbm_create_pagetable(tbm);
  }
  bitno = pageno % PAGES_PER_CHUNK | 0;
  chunk_pageno = (pageno - (bitno >>> 0)) >>> 0;
  // Remove any extant non-lossy entry for the page.  If the page is its own
  // chunk header, however, we skip this and handle the case below.
  if (bitno !== 0) {
    if (pagetable_delete(tbm.pagetable, pageno)) {
      // It was present, so adjust counts
      tbm.nentries--;
      tbm.npages--; // assume it must have been non-lossy
    }
  }
  // Look up or create entry for chunk-header page
  page = pagetable_insert(tbm.pagetable, chunk_pageno, found);
  // Initialize it if not present before
  if (!found[0]) {
    const oldstatus: number = page.status;
    memset(page, 0, PagetableEntry.$size);
    page.status = oldstatus;
    page.blockno = chunk_pageno;
    page.ischunk = true;
    // must count it too
    tbm.nentries++;
    tbm.nchunks++;
  } else if (!page.ischunk) {
    const oldstatus: number = page.status;
    // chunk header page was formerly non-lossy, make it lossy
    memset(page, 0, PagetableEntry.$size);
    page.status = oldstatus;
    page.blockno = chunk_pageno;
    page.ischunk = true;
    // we assume it had some tuple bit(s) set, so mark it lossy
    page.words$put(0, 1);
    // adjust counts
    tbm.nchunks++;
    tbm.npages--;
  }
  // Now set the original target page's bit
  wordnum = Math.trunc(bitno / 32);
  bitnum = bitno % 32;
  page.words$put(wordnum, (page.words$at(wordnum) | (1 << bitnum) >>> 0) >>> 0);
}

/** tbm_lossify - lose some information to get back under the memory limit */
export function tbm_lossify(tbm: TIDBitmap): void {
  let page: PagetableEntry = null;
  // XXX Really stupid implementation: this just lossifies pages in
  // essentially random order.  We should be paying some attention to the
  // number of bits set in each page, instead.
  //
  // Since we are called as soon as nentries exceeds maxentries, we should
  // push nentries down to significantly less than maxentries, or else we'll
  // just end up doing this again very soon.  We shoot for maxentries/2.
  const i = new pagetable_iterator();
  pagetable_start_iterate_at(tbm.pagetable, i, tbm.lossify_start);
  while ((page = pagetable_iterate(tbm.pagetable, i)) !== null) {
    if (page.ischunk) {
      continue;
    }
    // already a chunk header
    // If the page would become a chunk header, we won't save anything by
    // converting it to lossy, so skip it.
    if (page.blockno % PAGES_PER_CHUNK === 0) {
      continue;
    }
    // This does the dirty work ...
    tbm_mark_page_lossy(tbm, page.blockno);
    if (tbm.nentries <= Math.trunc(tbm.maxentries / 2)) {
      // We have made enough room. Remember where to start lossifying
      // next round, so we evenly iterate over the hashtable.
      tbm.lossify_start = i.cur;
      break;
    }
    // Note: tbm_mark_page_lossy may have inserted a lossy chunk into the
    // hashtable and may have deleted the non-lossy chunk.  We can
    // continue the same hash table scan, since failure to visit one
    // element or visiting the newly inserted element, isn't fatal.
  }
  // With a big bitmap and small work_mem, it's possible that we cannot get
  // under maxentries.  Again, if that happens, we'd end up uselessly
  // calling tbm_lossify over and over.  To prevent this from becoming a
  // performance sink, force maxentries up to at least double the current
  // number of entries.  (In essence, we're admitting inability to fit
  // within work_mem when we do this.)  Note that this test will not fire if
  // we broke out of the loop early; and if we didn't, the current number of
  // entries is simply not reducible any further.
  if (tbm.nentries > Math.trunc(tbm.maxentries / 2)) {
    tbm.maxentries = (tbm.nentries < 1073741823 ? tbm.nentries : 1073741823) * 2;
  }
}

/** qsort comparator to handle PagetableEntry pointers. */
export function tbm_comparator(left: any, right: any): number {
  const l: BlockNumber = left[0].blockno;
  const r: BlockNumber = right[0].blockno;
  return pg_cmp_u32(l, r);
}

/**
 * As above, but this will get index into PagetableEntry array.  Therefore,
 * it needs to get actual PagetableEntry using the index before comparing the
 * blockno.
 */
export function tbm_shared_comparator(left: any, right: any, arg: any): number {
  const base: PagetableEntry = PagetableEntry.of(arg);
  const lpage: PagetableEntry = PagetableEntry.at(base, asArr(left, "i32")[0]);
  const rpage: PagetableEntry = PagetableEntry.at(base, asArr(right, "i32")[0]);
  if (lpage.blockno < rpage.blockno) {
    return -1;
  } else if (lpage.blockno > rpage.blockno) {
    return 1;
  }
  return 0;
}

/**
 * tbm_attach_shared_iterate
 *
 * Allocate a backend-private iterator and attach the shared iterator state
 * to it so that multiple processed can iterate jointly.
 *
 * We also converts the DSA pointers to local pointers and store them into
 * our private iterator.
 */
export function tbm_attach_shared_iterate(dsa: dsa_area, dp: dsa_pointer): TBMSharedIterator {
  let iterator: TBMSharedIterator = null;
  let istate: TBMSharedIteratorState = null;
  // Create the TBMSharedIterator struct, with enough trailing space to
  // serve the needs of the TBMIterateResult sub-struct.
  iterator = new TBMSharedIterator();
  istate = TBMSharedIteratorState.of(dsa_get_address(dsa, dp));
  iterator.state = istate;
  iterator.ptbase = PTEntryArray.of(dsa_get_address(dsa, istate.pagetable));
  if (istate.npages) {
    iterator.ptpages = PTIterationArray.of(dsa_get_address(dsa, istate.spages));
  }
  if (istate.nchunks) {
    iterator.ptchunks = PTIterationArray.of(dsa_get_address(dsa, istate.schunks));
  }
  return iterator;
}

/**
 * pagetable_allocate
 *
 * Callback function for allocating the memory for hashtable elements.
 * Allocate memory for hashtable elements, using DSA if available.
 */
export function pagetable_allocate(pagetable: pagetable_hash, size: number): any {
  const tbm: TIDBitmap = pagetable.private_data;
  let ptbase: PTEntryArray = null;
  if (tbm.dsa === null) {
    return MemoryContextAllocExtended(pagetable.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
  }
  // Save the dsapagetable reference in dsapagetableold before allocating
  // new memory so that pagetable_free can free the old entry.
  tbm.dsapagetableold = tbm.dsapagetable;
  tbm.dsapagetable = dsa_allocate_extended(tbm.dsa, sizeof(PTEntryArray) + size, DSA_ALLOC_HUGE | DSA_ALLOC_ZERO);
  ptbase = PTEntryArray.of(dsa_get_address(tbm.dsa, tbm.dsapagetable));
  return ptbase.ptentry;
}

/**
 * pagetable_free
 *
 * Callback function for freeing hash table elements.
 */
export function pagetable_free(pagetable: pagetable_hash, pointer: any): void {
  const tbm: TIDBitmap = pagetable.private_data;
  // pfree the input pointer if DSA is not available
  if (tbm.dsa === null) {
    pfree(pointer);
  } else if (tbm.dsapagetableold !== 0) {
    dsa_free(tbm.dsa, tbm.dsapagetableold);
    tbm.dsapagetableold = InvalidDsaPointer;
  }
}

/**
 * tbm_calculate_entries
 *
 * Estimate number of hashtable entries we can have within maxbytes.
 */
export function tbm_calculate_entries(maxbytes: number): number {
  let nbuckets: number = 0;
  // Estimate number of hashtable entries we can have within maxbytes. This
  // estimates the hash cost as sizeof(PagetableEntry), which is good enough
  // for our purpose.  Also count an extra Pointer per entry for the arrays
  // created during iteration readout.
  nbuckets = Math.trunc(maxbytes / 64);
  nbuckets = nbuckets < 2147483646 ? nbuckets : 2147483646; // safety limit
  nbuckets = nbuckets > 16 ? nbuckets : 16; // sanity limit
  return nbuckets | 0;
}

/**
 * Create a shared or private bitmap iterator and start iteration.
 *
 * `tbm` is only used to create the private iterator and dsa and dsp are only
 * used to create the shared iterator.
 *
 * Before invoking tbm_begin_iterate() to create a shared iterator, one
 * process must already have invoked tbm_prepare_shared_iterate() to create
 * and set up the TBMSharedIteratorState.
 */
export function tbm_begin_iterate(tbm: TIDBitmap, dsa: dsa_area, dsp: dsa_pointer): TBMIterator {
  const iterator = new TBMIterator();
  // Allocate a private iterator and attach the shared state to it
  if (dsp !== 0) {
    iterator.shared = true;
    iterator.i.shared_iterator = tbm_attach_shared_iterate(dsa, dsp);
  } else {
    iterator.shared = false;
    iterator.i.private_iterator = tbm_begin_private_iterate(tbm);
  }
  return iterator;
}

/** Clean up shared or private bitmap iterator. */
export function tbm_end_iterate(iterator: TBMIterator): void {
  if (iterator.shared) {
    tbm_end_shared_iterate(iterator.i.shared_iterator);
  } else {
    tbm_end_private_iterate(iterator.i.private_iterator);
  }
  iterator.$set(struct(TBMIterator, { shared: false }));
}

/**
 * Populate the next TBMIterateResult using the shared or private bitmap
 * iterator. Returns false when there is nothing more to scan.
 */
export function tbm_iterate(iterator: TBMIterator, tbmres: TBMIterateResult): boolean {
  if (iterator.shared) {
    return tbm_shared_iterate(iterator.i.shared_iterator, tbmres);
  } else {
    return tbm_private_iterate(iterator.i.private_iterator, tbmres);
  }
}
