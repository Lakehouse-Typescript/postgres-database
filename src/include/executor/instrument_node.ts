import { Mem, Ptr, View, allocator, asView, bare, reserve, reserved, setArr } from '../../runtime/c.ts';

export const NUM_TUPLESORTMETHODS = 4;
export const PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET = 14987979559889010688n;

/**
 * The parallel-sort infrastructure relies on having a zero TuplesortMethod
 * to indicate that a worker never did anything, so we assign zero to
 * SORT_TYPE_STILL_IN_PROGRESS.  The other values of this enum can be
 * OR'ed together to represent a situation where different workers used
 * different methods, so we need a separate bit for each one.  Keep the
 * NUM_TUPLESORTMETHODS constant in sync with the number of bits!
 */

export const SORT_TYPE_STILL_IN_PROGRESS: number = 0;
export const SORT_TYPE_TOP_N_HEAPSORT: number = 1;
export const SORT_TYPE_QUICKSORT: number = 2;
export const SORT_TYPE_EXTERNAL_SORT: number = 4;
export const SORT_TYPE_EXTERNAL_MERGE: number = 8;
export const SORT_SPACE_TYPE_DISK: number = 0;
export const SORT_SPACE_TYPE_MEMORY: number = 1;
export type TuplesortMethod = number;
export type TuplesortSpaceType = number;

/** Instrumentation information for aggregate function execution */
export class AggregateInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** peak hash table memory usage */
  get hash_mem_peak(): number { return this.$m.getUn64(this.$o); }
  set hash_mem_peak(v: number) { this.$m.setUn64(this.$o, v); }
  /** kB of disk space used */
  get hash_disk_used(): bigint { return this.$m.getU64(this.$o + 8); }
  set hash_disk_used(v: bigint) { this.$m.setU64(this.$o + 8, v); }
  /** batches used during entire execution */
  get hash_batches_used(): number { return this.$m.getI32(this.$o + 16); }
  set hash_batches_used(v: number) { this.$m.setI32(this.$o + 16, v); }
  static of(p: any): AggregateInstrumentation { return p === null || p.constructor === AggregateInstrumentation ? p : p.$m !== undefined ? new AggregateInstrumentation(p.$m, p.$o) : asView(AggregateInstrumentation, p); }
  static at(p: Ptr, i: number): AggregateInstrumentation { return new AggregateInstrumentation(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): AggregateInstrumentation { return new AggregateInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 24): AggregateInstrumentation { const o = reserve(n); return new AggregateInstrumentation(reserved, o); }
  static palloc(n: number = 24): AggregateInstrumentation { const o = allocator.take(allocator.current(), n); return new AggregateInstrumentation(reserved, o); }
  static $size = 24;
}

/** Shared memory container for per-worker aggregate information */
export class SharedAggInfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_workers(): number { return this.$m.getI32(this.$o); }
  set num_workers(v: number) { this.$m.setI32(this.$o, v); }
  get sinstrument(): AggregateInstrumentation { return new AggregateInstrumentation(this.$m, this.$o + 8); }
  set sinstrument(v: AggregateInstrumentation) { setArr(this.sinstrument, v, -1); }
  static of(p: any): SharedAggInfo { return p === null || p.constructor === SharedAggInfo ? p : p.$m !== undefined ? new SharedAggInfo(p.$m, p.$o) : asView(SharedAggInfo, p); }
  static at(p: Ptr, i: number): SharedAggInfo { return new SharedAggInfo(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedAggInfo { return new SharedAggInfo(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedAggInfo { const o = reserve(n); return new SharedAggInfo(reserved, o); }
  static palloc(n: number = 8): SharedAggInfo { const o = allocator.take(allocator.current(), n); return new SharedAggInfo(reserved, o); }
  static $size = 8;
}

/** Instrumentation information about read streams and I/O */
export class IOStats extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get prefetch_count(): bigint { return this.$m.getU64(this.$o); }
  set prefetch_count(v: bigint) { this.$m.setU64(this.$o, v); }
  get distance_sum(): bigint { return this.$m.getU64(this.$o + 8); }
  set distance_sum(v: bigint) { this.$m.setU64(this.$o + 8, v); }
  get distance_max(): number { return this.$m.getI16(this.$o + 16); }
  set distance_max(v: number) { this.$m.setI16(this.$o + 16, v); }
  get distance_capacity(): number { return this.$m.getI16(this.$o + 18); }
  set distance_capacity(v: number) { this.$m.setI16(this.$o + 18, v); }
  get wait_count(): bigint { return this.$m.getU64(this.$o + 24); }
  set wait_count(v: bigint) { this.$m.setU64(this.$o + 24, v); }
  /** number of I/Os */
  get io_count(): bigint { return this.$m.getU64(this.$o + 32); }
  set io_count(v: bigint) { this.$m.setU64(this.$o + 32, v); }
  /** sum of blocks for all I/Os */
  get io_nblocks(): bigint { return this.$m.getU64(this.$o + 40); }
  set io_nblocks(v: bigint) { this.$m.setU64(this.$o + 40, v); }
  /** sum of in-progress I/Os */
  get io_in_progress(): bigint { return this.$m.getU64(this.$o + 48); }
  set io_in_progress(v: bigint) { this.$m.setU64(this.$o + 48, v); }
  static of(p: any): IOStats { return p === null || p.constructor === IOStats ? p : p.$m !== undefined ? new IOStats(p.$m, p.$o) : asView(IOStats, p); }
  static at(p: Ptr, i: number): IOStats { return new IOStats(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): IOStats { return new IOStats(p.$m, p.$o + n); }
  static alloc(n: number = 56): IOStats { const o = reserve(n); return new IOStats(reserved, o); }
  static palloc(n: number = 56): IOStats { const o = allocator.take(allocator.current(), n); return new IOStats(reserved, o); }
  static $size = 56;
}

export class TableScanInstrumentation extends bare(IOStats) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }

  static of(p: any): TableScanInstrumentation { return p === null || p.constructor === TableScanInstrumentation ? p : p.$m !== undefined ? new TableScanInstrumentation(p.$m, p.$o) : asView(TableScanInstrumentation, p); }
  static at(p: Ptr, i: number): TableScanInstrumentation { return new TableScanInstrumentation(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): TableScanInstrumentation { return new TableScanInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 56): TableScanInstrumentation { const o = reserve(n); return new TableScanInstrumentation(reserved, o); }
  static palloc(n: number = 56): TableScanInstrumentation { const o = allocator.take(allocator.current(), n); return new TableScanInstrumentation(reserved, o); }
  static $size = 56;
}

/** Instrumentation information for indexscans (amgettuple and amgetbitmap) */
export class IndexScanInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get nsearches(): bigint { return this.$m.getU64(this.$o); }
  set nsearches(v: bigint) { this.$m.setU64(this.$o, v); }
  static of(p: any): IndexScanInstrumentation { return p === null || p.constructor === IndexScanInstrumentation ? p : p.$m !== undefined ? new IndexScanInstrumentation(p.$m, p.$o) : asView(IndexScanInstrumentation, p); }
  static at(p: Ptr, i: number): IndexScanInstrumentation { return new IndexScanInstrumentation(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): IndexScanInstrumentation { return new IndexScanInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 8): IndexScanInstrumentation { const o = reserve(n); return new IndexScanInstrumentation(reserved, o); }
  static palloc(n: number = 8): IndexScanInstrumentation { const o = allocator.take(allocator.current(), n); return new IndexScanInstrumentation(reserved, o); }
  static $size = 8;
}

/** Shared memory container for per-worker information */
export class SharedIndexScanInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_workers(): number { return this.$m.getI32(this.$o); }
  set num_workers(v: number) { this.$m.setI32(this.$o, v); }
  get winstrument(): IndexScanInstrumentation { return new IndexScanInstrumentation(this.$m, this.$o + 8); }
  set winstrument(v: IndexScanInstrumentation) { setArr(this.winstrument, v, -1); }
  static of(p: any): SharedIndexScanInstrumentation { return p === null || p.constructor === SharedIndexScanInstrumentation ? p : p.$m !== undefined ? new SharedIndexScanInstrumentation(p.$m, p.$o) : asView(SharedIndexScanInstrumentation, p); }
  static at(p: Ptr, i: number): SharedIndexScanInstrumentation { return new SharedIndexScanInstrumentation(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedIndexScanInstrumentation { return new SharedIndexScanInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedIndexScanInstrumentation { const o = reserve(n); return new SharedIndexScanInstrumentation(reserved, o); }
  static palloc(n: number = 8): SharedIndexScanInstrumentation { const o = allocator.take(allocator.current(), n); return new SharedIndexScanInstrumentation(reserved, o); }
  static $size = 8;
}

/**
 * Instrumentation information for bitmap heap scans
 *
 *   exact_pages       total number of exact pages retrieved
 *   lossy_pages       total number of lossy pages retrieved
 */
export class BitmapHeapScanInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get exact_pages(): bigint { return this.$m.getU64(this.$o); }
  set exact_pages(v: bigint) { this.$m.setU64(this.$o, v); }
  get lossy_pages(): bigint { return this.$m.getU64(this.$o + 8); }
  set lossy_pages(v: bigint) { this.$m.setU64(this.$o + 8, v); }
  get stats(): TableScanInstrumentation { return new TableScanInstrumentation(this.$m, this.$o + 16); }
  set stats(v: TableScanInstrumentation) { this.stats.$set(v); }
  static of(p: any): BitmapHeapScanInstrumentation { return p === null || p.constructor === BitmapHeapScanInstrumentation ? p : p.$m !== undefined ? new BitmapHeapScanInstrumentation(p.$m, p.$o) : asView(BitmapHeapScanInstrumentation, p); }
  static at(p: Ptr, i: number): BitmapHeapScanInstrumentation { return new BitmapHeapScanInstrumentation(p.$m, p.$o + i * 72); }
  static from(p: Ptr, n: number): BitmapHeapScanInstrumentation { return new BitmapHeapScanInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 72): BitmapHeapScanInstrumentation { const o = reserve(n); return new BitmapHeapScanInstrumentation(reserved, o); }
  static palloc(n: number = 72): BitmapHeapScanInstrumentation { const o = allocator.take(allocator.current(), n); return new BitmapHeapScanInstrumentation(reserved, o); }
  static $size = 72;
}

/** Shared memory container for per-worker information */
export class SharedBitmapHeapInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_workers(): number { return this.$m.getI32(this.$o); }
  set num_workers(v: number) { this.$m.setI32(this.$o, v); }
  get sinstrument(): BitmapHeapScanInstrumentation { return new BitmapHeapScanInstrumentation(this.$m, this.$o + 8); }
  set sinstrument(v: BitmapHeapScanInstrumentation) { setArr(this.sinstrument, v, -1); }
  static of(p: any): SharedBitmapHeapInstrumentation { return p === null || p.constructor === SharedBitmapHeapInstrumentation ? p : p.$m !== undefined ? new SharedBitmapHeapInstrumentation(p.$m, p.$o) : asView(SharedBitmapHeapInstrumentation, p); }
  static at(p: Ptr, i: number): SharedBitmapHeapInstrumentation { return new SharedBitmapHeapInstrumentation(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedBitmapHeapInstrumentation { return new SharedBitmapHeapInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedBitmapHeapInstrumentation { const o = reserve(n); return new SharedBitmapHeapInstrumentation(reserved, o); }
  static palloc(n: number = 8): SharedBitmapHeapInstrumentation { const o = allocator.take(allocator.current(), n); return new SharedBitmapHeapInstrumentation(reserved, o); }
  static $size = 8;
}

/** Instrumentation information for Memoize */
export class MemoizeInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get cache_hits(): bigint { return this.$m.getU64(this.$o); }
  set cache_hits(v: bigint) { this.$m.setU64(this.$o, v); }
  get cache_misses(): bigint { return this.$m.getU64(this.$o + 8); }
  set cache_misses(v: bigint) { this.$m.setU64(this.$o + 8, v); }
  get cache_evictions(): bigint { return this.$m.getU64(this.$o + 16); }
  set cache_evictions(v: bigint) { this.$m.setU64(this.$o + 16, v); }
  get cache_overflows(): bigint { return this.$m.getU64(this.$o + 24); }
  set cache_overflows(v: bigint) { this.$m.setU64(this.$o + 24, v); }
  /** peak memory usage in bytes */
  get mem_peak(): bigint { return this.$m.getU64(this.$o + 32); }
  set mem_peak(v: bigint) { this.$m.setU64(this.$o + 32, v); }
  static of(p: any): MemoizeInstrumentation { return p === null || p.constructor === MemoizeInstrumentation ? p : p.$m !== undefined ? new MemoizeInstrumentation(p.$m, p.$o) : asView(MemoizeInstrumentation, p); }
  static at(p: Ptr, i: number): MemoizeInstrumentation { return new MemoizeInstrumentation(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): MemoizeInstrumentation { return new MemoizeInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 40): MemoizeInstrumentation { const o = reserve(n); return new MemoizeInstrumentation(reserved, o); }
  static palloc(n: number = 40): MemoizeInstrumentation { const o = allocator.take(allocator.current(), n); return new MemoizeInstrumentation(reserved, o); }
  static $size = 40;
}

/** Shared memory container for per-worker memoize information */
export class SharedMemoizeInfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_workers(): number { return this.$m.getI32(this.$o); }
  set num_workers(v: number) { this.$m.setI32(this.$o, v); }
  get sinstrument(): MemoizeInstrumentation { return new MemoizeInstrumentation(this.$m, this.$o + 8); }
  set sinstrument(v: MemoizeInstrumentation) { setArr(this.sinstrument, v, -1); }
  static of(p: any): SharedMemoizeInfo { return p === null || p.constructor === SharedMemoizeInfo ? p : p.$m !== undefined ? new SharedMemoizeInfo(p.$m, p.$o) : asView(SharedMemoizeInfo, p); }
  static at(p: Ptr, i: number): SharedMemoizeInfo { return new SharedMemoizeInfo(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedMemoizeInfo { return new SharedMemoizeInfo(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedMemoizeInfo { const o = reserve(n); return new SharedMemoizeInfo(reserved, o); }
  static palloc(n: number = 8): SharedMemoizeInfo { const o = allocator.take(allocator.current(), n); return new SharedMemoizeInfo(reserved, o); }
  static $size = 8;
}

export class TuplesortInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** sort algorithm used */
  get sortMethod(): TuplesortMethod { return this.$m.getI32(this.$o); }
  set sortMethod(v: TuplesortMethod) { this.$m.setI32(this.$o, v); }
  /** type of space spaceUsed represents */
  get spaceType(): TuplesortSpaceType { return this.$m.getI32(this.$o + 4); }
  set spaceType(v: TuplesortSpaceType) { this.$m.setI32(this.$o + 4, v); }
  /** space consumption, in kB */
  get spaceUsed(): bigint { return this.$m.getI64(this.$o + 8); }
  set spaceUsed(v: bigint) { this.$m.setI64(this.$o + 8, v); }
  static of(p: any): TuplesortInstrumentation { return p === null || p.constructor === TuplesortInstrumentation ? p : p.$m !== undefined ? new TuplesortInstrumentation(p.$m, p.$o) : asView(TuplesortInstrumentation, p); }
  static at(p: Ptr, i: number): TuplesortInstrumentation { return new TuplesortInstrumentation(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): TuplesortInstrumentation { return new TuplesortInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 16): TuplesortInstrumentation { const o = reserve(n); return new TuplesortInstrumentation(reserved, o); }
  static palloc(n: number = 16): TuplesortInstrumentation { const o = allocator.take(allocator.current(), n); return new TuplesortInstrumentation(reserved, o); }
  static $size = 16;
}

/** Shared memory container for per-worker sort information */
export class SharedSortInfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_workers(): number { return this.$m.getI32(this.$o); }
  set num_workers(v: number) { this.$m.setI32(this.$o, v); }
  get sinstrument(): TuplesortInstrumentation { return new TuplesortInstrumentation(this.$m, this.$o + 8); }
  set sinstrument(v: TuplesortInstrumentation) { setArr(this.sinstrument, v, -1); }
  static of(p: any): SharedSortInfo { return p === null || p.constructor === SharedSortInfo ? p : p.$m !== undefined ? new SharedSortInfo(p.$m, p.$o) : asView(SharedSortInfo, p); }
  static at(p: Ptr, i: number): SharedSortInfo { return new SharedSortInfo(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedSortInfo { return new SharedSortInfo(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedSortInfo { const o = reserve(n); return new SharedSortInfo(reserved, o); }
  static palloc(n: number = 8): SharedSortInfo { const o = allocator.take(allocator.current(), n); return new SharedSortInfo(reserved, o); }
  static $size = 8;
}

/** Instrumentation information for nodeHash.c */
export class HashInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of buckets at end of execution */
  get nbuckets(): number { return this.$m.getI32(this.$o); }
  set nbuckets(v: number) { this.$m.setI32(this.$o, v); }
  /** planned number of buckets */
  get nbuckets_original(): number { return this.$m.getI32(this.$o + 4); }
  set nbuckets_original(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** number of batches at end of execution */
  get nbatch(): number { return this.$m.getI32(this.$o + 8); }
  set nbatch(v: number) { this.$m.setI32(this.$o + 8, v); }
  /** planned number of batches */
  get nbatch_original(): number { return this.$m.getI32(this.$o + 12); }
  set nbatch_original(v: number) { this.$m.setI32(this.$o + 12, v); }
  /** peak memory usage in bytes */
  get space_peak(): number { return this.$m.getUn64(this.$o + 16); }
  set space_peak(v: number) { this.$m.setUn64(this.$o + 16, v); }
  static of(p: any): HashInstrumentation { return p === null || p.constructor === HashInstrumentation ? p : p.$m !== undefined ? new HashInstrumentation(p.$m, p.$o) : asView(HashInstrumentation, p); }
  static at(p: Ptr, i: number): HashInstrumentation { return new HashInstrumentation(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): HashInstrumentation { return new HashInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 24): HashInstrumentation { const o = reserve(n); return new HashInstrumentation(reserved, o); }
  static palloc(n: number = 24): HashInstrumentation { const o = allocator.take(allocator.current(), n); return new HashInstrumentation(reserved, o); }
  static $size = 24;
}

/** Shared memory container for per-worker information */
export class SharedHashInfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_workers(): number { return this.$m.getI32(this.$o); }
  set num_workers(v: number) { this.$m.setI32(this.$o, v); }
  get hinstrument(): HashInstrumentation { return new HashInstrumentation(this.$m, this.$o + 8); }
  set hinstrument(v: HashInstrumentation) { setArr(this.hinstrument, v, -1); }
  static of(p: any): SharedHashInfo { return p === null || p.constructor === SharedHashInfo ? p : p.$m !== undefined ? new SharedHashInfo(p.$m, p.$o) : asView(SharedHashInfo, p); }
  static at(p: Ptr, i: number): SharedHashInfo { return new SharedHashInfo(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedHashInfo { return new SharedHashInfo(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedHashInfo { const o = reserve(n); return new SharedHashInfo(reserved, o); }
  static palloc(n: number = 8): SharedHashInfo { const o = allocator.take(allocator.current(), n); return new SharedHashInfo(reserved, o); }
  static $size = 8;
}

/** Instrumentation information for IncrementalSort */
export class IncrementalSortGroupInfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get groupCount(): bigint { return this.$m.getI64(this.$o); }
  set groupCount(v: bigint) { this.$m.setI64(this.$o, v); }
  get maxDiskSpaceUsed(): bigint { return this.$m.getI64(this.$o + 8); }
  set maxDiskSpaceUsed(v: bigint) { this.$m.setI64(this.$o + 8, v); }
  get totalDiskSpaceUsed(): bigint { return this.$m.getI64(this.$o + 16); }
  set totalDiskSpaceUsed(v: bigint) { this.$m.setI64(this.$o + 16, v); }
  get maxMemorySpaceUsed(): bigint { return this.$m.getI64(this.$o + 24); }
  set maxMemorySpaceUsed(v: bigint) { this.$m.setI64(this.$o + 24, v); }
  get totalMemorySpaceUsed(): bigint { return this.$m.getI64(this.$o + 32); }
  set totalMemorySpaceUsed(v: bigint) { this.$m.setI64(this.$o + 32, v); }
  /** bitmask of TuplesortMethod */
  get sortMethods(): number { return this.$m.getU32(this.$o + 40); }
  set sortMethods(v: number) { this.$m.setU32(this.$o + 40, v); }
  static of(p: any): IncrementalSortGroupInfo { return p === null || p.constructor === IncrementalSortGroupInfo ? p : p.$m !== undefined ? new IncrementalSortGroupInfo(p.$m, p.$o) : asView(IncrementalSortGroupInfo, p); }
  static at(p: Ptr, i: number): IncrementalSortGroupInfo { return new IncrementalSortGroupInfo(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): IncrementalSortGroupInfo { return new IncrementalSortGroupInfo(p.$m, p.$o + n); }
  static alloc(n: number = 48): IncrementalSortGroupInfo { const o = reserve(n); return new IncrementalSortGroupInfo(reserved, o); }
  static palloc(n: number = 48): IncrementalSortGroupInfo { const o = allocator.take(allocator.current(), n); return new IncrementalSortGroupInfo(reserved, o); }
  static $size = 48;
}

export class IncrementalSortInfo extends bare(IncrementalSortGroupInfo) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get prefixsortGroupInfo(): IncrementalSortGroupInfo { return new IncrementalSortGroupInfo(this.$m, this.$o + 48); }
  set prefixsortGroupInfo(v: IncrementalSortGroupInfo) { this.prefixsortGroupInfo.$set(v); }
  static of(p: any): IncrementalSortInfo { return p === null || p.constructor === IncrementalSortInfo ? p : p.$m !== undefined ? new IncrementalSortInfo(p.$m, p.$o) : asView(IncrementalSortInfo, p); }
  static at(p: Ptr, i: number): IncrementalSortInfo { return new IncrementalSortInfo(p.$m, p.$o + i * 96); }
  static from(p: Ptr, n: number): IncrementalSortInfo { return new IncrementalSortInfo(p.$m, p.$o + n); }
  static alloc(n: number = 96): IncrementalSortInfo { const o = reserve(n); return new IncrementalSortInfo(reserved, o); }
  static palloc(n: number = 96): IncrementalSortInfo { const o = allocator.take(allocator.current(), n); return new IncrementalSortInfo(reserved, o); }
  static $size = 96;
}

/** Shared memory container for per-worker incremental sort information */
export class SharedIncrementalSortInfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_workers(): number { return this.$m.getI32(this.$o); }
  set num_workers(v: number) { this.$m.setI32(this.$o, v); }
  get sinfo(): IncrementalSortInfo { return new IncrementalSortInfo(this.$m, this.$o + 8); }
  set sinfo(v: IncrementalSortInfo) { setArr(this.sinfo, v, -1); }
  static of(p: any): SharedIncrementalSortInfo { return p === null || p.constructor === SharedIncrementalSortInfo ? p : p.$m !== undefined ? new SharedIncrementalSortInfo(p.$m, p.$o) : asView(SharedIncrementalSortInfo, p); }
  static at(p: Ptr, i: number): SharedIncrementalSortInfo { return new SharedIncrementalSortInfo(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedIncrementalSortInfo { return new SharedIncrementalSortInfo(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedIncrementalSortInfo { const o = reserve(n); return new SharedIncrementalSortInfo(reserved, o); }
  static palloc(n: number = 8): SharedIncrementalSortInfo { const o = allocator.take(allocator.current(), n); return new SharedIncrementalSortInfo(reserved, o); }
  static $size = 8;
}

/** Instrumentation information for sequential scans */
export class SeqScanInstrumentation extends bare(TableScanInstrumentation) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }

  static of(p: any): SeqScanInstrumentation { return p === null || p.constructor === SeqScanInstrumentation ? p : p.$m !== undefined ? new SeqScanInstrumentation(p.$m, p.$o) : asView(SeqScanInstrumentation, p); }
  static at(p: Ptr, i: number): SeqScanInstrumentation { return new SeqScanInstrumentation(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): SeqScanInstrumentation { return new SeqScanInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 56): SeqScanInstrumentation { const o = reserve(n); return new SeqScanInstrumentation(reserved, o); }
  static palloc(n: number = 56): SeqScanInstrumentation { const o = allocator.take(allocator.current(), n); return new SeqScanInstrumentation(reserved, o); }
  static $size = 56;
}

/** Shared memory container for per-worker information */
export class SharedSeqScanInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_workers(): number { return this.$m.getI32(this.$o); }
  set num_workers(v: number) { this.$m.setI32(this.$o, v); }
  get sinstrument(): SeqScanInstrumentation { return new SeqScanInstrumentation(this.$m, this.$o + 8); }
  set sinstrument(v: SeqScanInstrumentation) { setArr(this.sinstrument, v, -1); }
  static of(p: any): SharedSeqScanInstrumentation { return p === null || p.constructor === SharedSeqScanInstrumentation ? p : p.$m !== undefined ? new SharedSeqScanInstrumentation(p.$m, p.$o) : asView(SharedSeqScanInstrumentation, p); }
  static at(p: Ptr, i: number): SharedSeqScanInstrumentation { return new SharedSeqScanInstrumentation(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedSeqScanInstrumentation { return new SharedSeqScanInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedSeqScanInstrumentation { const o = reserve(n); return new SharedSeqScanInstrumentation(reserved, o); }
  static palloc(n: number = 8): SharedSeqScanInstrumentation { const o = allocator.take(allocator.current(), n); return new SharedSeqScanInstrumentation(reserved, o); }
  static $size = 8;
}

/** Instrumentation information for TID range scans */
export class TidRangeScanInstrumentation extends bare(TableScanInstrumentation) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }

  static of(p: any): TidRangeScanInstrumentation { return p === null || p.constructor === TidRangeScanInstrumentation ? p : p.$m !== undefined ? new TidRangeScanInstrumentation(p.$m, p.$o) : asView(TidRangeScanInstrumentation, p); }
  static at(p: Ptr, i: number): TidRangeScanInstrumentation { return new TidRangeScanInstrumentation(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): TidRangeScanInstrumentation { return new TidRangeScanInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 56): TidRangeScanInstrumentation { const o = reserve(n); return new TidRangeScanInstrumentation(reserved, o); }
  static palloc(n: number = 56): TidRangeScanInstrumentation { const o = allocator.take(allocator.current(), n); return new TidRangeScanInstrumentation(reserved, o); }
  static $size = 56;
}

/** Shared memory container for per-worker information */
export class SharedTidRangeScanInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_workers(): number { return this.$m.getI32(this.$o); }
  set num_workers(v: number) { this.$m.setI32(this.$o, v); }
  get sinstrument(): TidRangeScanInstrumentation { return new TidRangeScanInstrumentation(this.$m, this.$o + 8); }
  set sinstrument(v: TidRangeScanInstrumentation) { setArr(this.sinstrument, v, -1); }
  static of(p: any): SharedTidRangeScanInstrumentation { return p === null || p.constructor === SharedTidRangeScanInstrumentation ? p : p.$m !== undefined ? new SharedTidRangeScanInstrumentation(p.$m, p.$o) : asView(SharedTidRangeScanInstrumentation, p); }
  static at(p: Ptr, i: number): SharedTidRangeScanInstrumentation { return new SharedTidRangeScanInstrumentation(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedTidRangeScanInstrumentation { return new SharedTidRangeScanInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedTidRangeScanInstrumentation { const o = reserve(n); return new SharedTidRangeScanInstrumentation(reserved, o); }
  static palloc(n: number = 8): SharedTidRangeScanInstrumentation { const o = allocator.take(allocator.current(), n); return new SharedTidRangeScanInstrumentation(reserved, o); }
  static $size = 8;
}
