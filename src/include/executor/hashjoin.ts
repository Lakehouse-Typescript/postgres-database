import { pg_atomic_uint32 } from '../port/atomics.ts';
import { Barrier } from '../storage/barrier.ts';
import { LWLock } from '../storage/lwlock.ts';
import { SharedFileSet } from '../storage/sharedfileset.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, getPtr, linkAt, reserve, reserved, setLink, setPtr } from '../../runtime/c.ts';
import { TupleChains } from '../../runtime/chains.ts';
import type { BufFile } from '../../backend/storage/file/buffile.ts';
import type { dsa_area } from '../../backend/utils/mmgr/dsa.ts';
import type { SharedTuplestoreAccessor } from '../../backend/utils/sort/sharedtuplestore.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { dsa_pointer } from '../utils/dsa.ts';

export const INVALID_SKEW_BUCKET_NO = -1;
export const PHJ_BUILD_ALLOCATE = 1;
export const PHJ_BUILD_HASH_INNER = 2;
export const PHJ_GROW_BATCHES_ELECT = 0;
export const PHJ_GROW_BUCKETS_ELECT = 0;
export const PHJ_BUILD_FREE = 5;
export const SKEW_HASH_MEM_PERCENT = 2;
export const PHJ_BUILD_ELECT = 0;
export const HJTUPLE_OVERHEAD = 16;
export const SKEW_BUCKET_OVERHEAD = 16;
export const PHJ_GROW_BATCHES_REALLOCATE = 1;
export const PHJ_GROW_BATCHES_REPARTITION = 2;
export const PHJ_GROW_BATCHES_DECIDE = 3;
export const PHJ_GROW_BATCHES_FINISH = 4;
export const PHJ_GROW_BUCKETS_REALLOCATE = 1;
export const PHJ_GROW_BUCKETS_REINSERT = 2;
export const HASH_CHUNK_HEADER_SIZE = 32;
export const SKEW_MIN_OUTER_FRACTION = 0.01;
export const HASH_CHUNK_THRESHOLD = 8192;
export const HASH_CHUNK_SIZE = 32768;
export const PHJ_BATCH_PROBE = 3;
export const PHJ_BUILD_RUN = 4;
export const PHJ_BUILD_HASH_OUTER = 3;
export const PHJ_BATCH_ELECT = 0;
export const PHJ_BATCH_ALLOCATE = 1;
export const PHJ_BATCH_LOAD = 2;
export const PHJ_BATCH_SCAN = 4;
export const PHJ_BATCH_FREE = 5;

/**
 * While hashing the inner relation, any participant might determine that it's
 * time to increase the number of buckets to reduce the load factor or batches
 * to reduce the memory size.  This is indicated by setting the growth flag to
 * these values.
 */

export const PHJ_GROWTH_OK: number = 0;
export const PHJ_GROWTH_NEED_MORE_BUCKETS: number = 1;
export const PHJ_GROWTH_NEED_MORE_BATCHES: number = 2;
export const PHJ_GROWTH_DISABLED: number = 3;
export type ParallelHashGrowth = number;

export class HashJoinTupleData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get next(): HashJoinTupleData_next { return new HashJoinTupleData_next(this.$m, this.$o); }
  set next(v: HashJoinTupleData_next) { this.next.$set(v); }
  /** tuple's hash code */
  get hashvalue(): number { return this.$m.getU32(this.$o + 8); }
  set hashvalue(v: number) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): HashJoinTupleData { return p === null || p.constructor === HashJoinTupleData ? p : p.$m !== undefined ? new HashJoinTupleData(p.$m, p.$o) : asView(HashJoinTupleData, p); }
  static at(p: Ptr, i: number): HashJoinTupleData { return new HashJoinTupleData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): HashJoinTupleData { return new HashJoinTupleData(p.$m, p.$o + n); }
  static alloc(n: number = 16): HashJoinTupleData { const o = reserve(n); return new HashJoinTupleData(reserved, o); }
  static palloc(n: number = 16): HashJoinTupleData { const o = allocator.take(allocator.current(), n); return new HashJoinTupleData(reserved, o); }
  static $size = 16;
}

/** link to next tuple in same bucket */
export class HashJoinTupleData_next extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get unshared(): HashJoinTupleData { return linkAt(this.$m, this.$o); }
  set unshared(v: HashJoinTupleData) { setLink(this.$m, this.$o, v); }
  get shared(): dsa_pointer { return this.$m.getU32(this.$o); }
  set shared(v: dsa_pointer) { this.$m.setU32(this.$o, v); }
  static of(p: any): HashJoinTupleData_next { return p === null || p.constructor === HashJoinTupleData_next ? p : p.$m !== undefined ? new HashJoinTupleData_next(p.$m, p.$o) : asView(HashJoinTupleData_next, p); }
  static at(p: Ptr, i: number): HashJoinTupleData_next { return new HashJoinTupleData_next(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): HashJoinTupleData_next { return new HashJoinTupleData_next(p.$m, p.$o + n); }
  static alloc(n: number = 8): HashJoinTupleData_next { const o = reserve(n); return new HashJoinTupleData_next(reserved, o); }
  static palloc(n: number = 8): HashJoinTupleData_next { const o = allocator.take(allocator.current(), n); return new HashJoinTupleData_next(reserved, o); }
  static $size = 8;
}

/**
 * If the outer relation's distribution is sufficiently nonuniform, we attempt
 * to optimize the join by treating the hash values corresponding to the outer
 * relation's MCVs specially.  Inner relation tuples matching these hash
 * values go into the "skew" hashtable instead of the main hashtable, and
 * outer relation tuples with these hash values are matched against that
 * table instead of the main one.  Thus, tuples with these hash values are
 * effectively handled as part of the first batch and will never go to disk.
 * The skew hashtable is limited to SKEW_HASH_MEM_PERCENT of the total memory
 * allowed for the join; while building the hashtables, we decrease the number
 * of MCVs being specially treated if needed to stay under this limit.
 *
 * Note: you might wonder why we look at the outer relation stats for this,
 * rather than the inner.  One reason is that the outer relation is typically
 * bigger, so we get more I/O savings by optimizing for its most common values.
 * Also, for similarly-sized relations, the planner prefers to put the more
 * uniformly distributed relation on the inside, so we're more likely to find
 * interesting skew in the outer relation.
 */
export class HashSkewBucket extends Struct {
  /** common hash value */
  hashvalue: number = 0;
  /** linked list of inner-relation tuples */
  tuples: HashJoinTupleData = null;
  $copy(s: any): void { this.hashvalue = s.hashvalue; this.tuples = s.tuples; }
  $clear(): void { this.hashvalue = 0; this.tuples = null; }
  static at(p: HashSkewBucket, i: number): HashSkewBucket { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["hashvalue", 0, "u32", 0], ["tuples", 8, "ptr", 0]];
}

/**
 * To reduce palloc overhead, the HashJoinTuples for the current batch are
 * packed in 32kB buffers instead of pallocing each tuple individually.
 */
export class HashMemoryChunkData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of tuples stored in this chunk */
  get ntuples(): number { return this.$m.getI32(this.$o); }
  set ntuples(v: number) { this.$m.setI32(this.$o, v); }
  /** size of the chunk's tuple buffer */
  get maxlen(): number { return this.$m.getUn64(this.$o + 8); }
  set maxlen(v: number) { this.$m.setUn64(this.$o + 8, v); }
  /** number of buffer bytes already used */
  get used(): number { return this.$m.getUn64(this.$o + 16); }
  set used(v: number) { this.$m.setUn64(this.$o + 16, v); }
  get next(): HashMemoryChunkData_next { return new HashMemoryChunkData_next(this.$m, this.$o + 24); }
  set next(v: HashMemoryChunkData_next) { this.next.$set(v); }
  static of(p: any): HashMemoryChunkData { return p === null || p.constructor === HashMemoryChunkData ? p : p.$m !== undefined ? new HashMemoryChunkData(p.$m, p.$o) : asView(HashMemoryChunkData, p); }
  static at(p: Ptr, i: number): HashMemoryChunkData { return new HashMemoryChunkData(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): HashMemoryChunkData { return new HashMemoryChunkData(p.$m, p.$o + n); }
  static alloc(n: number = 32): HashMemoryChunkData { const o = reserve(n); return new HashMemoryChunkData(reserved, o); }
  static palloc(n: number = 32): HashMemoryChunkData { const o = allocator.take(allocator.current(), n); return new HashMemoryChunkData(reserved, o); }
  static $size = 32;
}

/** pointer to the next chunk (linked list) */
export class HashMemoryChunkData_next extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get unshared(): HashMemoryChunkData { return getPtr(this.$m, this.$o, HashMemoryChunkData) as any; }
  set unshared(v: HashMemoryChunkData) { setPtr(this.$m, this.$o, v); }
  get shared(): dsa_pointer { return this.$m.getU32(this.$o); }
  set shared(v: dsa_pointer) { this.$m.setU32(this.$o, v); }
  static of(p: any): HashMemoryChunkData_next { return p === null || p.constructor === HashMemoryChunkData_next ? p : p.$m !== undefined ? new HashMemoryChunkData_next(p.$m, p.$o) : asView(HashMemoryChunkData_next, p); }
  static at(p: Ptr, i: number): HashMemoryChunkData_next { return new HashMemoryChunkData_next(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): HashMemoryChunkData_next { return new HashMemoryChunkData_next(p.$m, p.$o + n); }
  static alloc(n: number = 8): HashMemoryChunkData_next { const o = reserve(n); return new HashMemoryChunkData_next(reserved, o); }
  static palloc(n: number = 8): HashMemoryChunkData_next { const o = allocator.take(allocator.current(), n); return new HashMemoryChunkData_next(reserved, o); }
  static $size = 8;
}

/**
 * For each batch of a Parallel Hash Join, we have a ParallelHashJoinBatch
 * object in shared memory to coordinate access to it.  Since they are
 * followed by variable-sized objects, they are arranged in contiguous memory
 * but not accessed directly as an array.
 */
export class ParallelHashJoinBatch extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** array of hash table buckets */
  get buckets(): dsa_pointer { return this.$m.getU32(this.$o); }
  set buckets(v: dsa_pointer) { this.$m.setU32(this.$o, v); }
  /** synchronization for joining this batch */
  get batch_barrier(): Barrier { return new Barrier(this.$m, this.$o + 4); }
  set batch_barrier(v: Barrier) { this.batch_barrier.$set(v); }
  /** chunks of tuples loaded */
  get chunks(): dsa_pointer { return this.$m.getU32(this.$o + 40); }
  set chunks(v: dsa_pointer) { this.$m.setU32(this.$o + 40, v); }
  /** size of buckets + chunks in memory */
  get size(): number { return this.$m.getUn64(this.$o + 48); }
  set size(v: number) { this.$m.setUn64(this.$o + 48, v); }
  /** size of buckets + chunks while writing */
  get estimated_size(): number { return this.$m.getUn64(this.$o + 56); }
  set estimated_size(v: number) { this.$m.setUn64(this.$o + 56, v); }
  /** number of tuples loaded */
  get ntuples(): number { return this.$m.getUn64(this.$o + 64); }
  set ntuples(v: number) { this.$m.setUn64(this.$o + 64, v); }
  /** number of tuples before repartitioning */
  get old_ntuples(): number { return this.$m.getUn64(this.$o + 72); }
  set old_ntuples(v: number) { this.$m.setUn64(this.$o + 72, v); }
  get space_exhausted(): boolean { return this.$m.getBool(this.$o + 80); }
  set space_exhausted(v: boolean) { this.$m.setBool(this.$o + 80, v); }
  /** whether to abandon unmatched scan */
  get skip_unmatched(): boolean { return this.$m.getBool(this.$o + 81); }
  set skip_unmatched(v: boolean) { this.$m.setBool(this.$o + 81, v); }
  static of(p: any): ParallelHashJoinBatch { return p === null || p.constructor === ParallelHashJoinBatch ? p : p.$m !== undefined ? new ParallelHashJoinBatch(p.$m, p.$o) : asView(ParallelHashJoinBatch, p); }
  static at(p: Ptr, i: number): ParallelHashJoinBatch { return new ParallelHashJoinBatch(p.$m, p.$o + i * 88); }
  static from(p: Ptr, n: number): ParallelHashJoinBatch { return new ParallelHashJoinBatch(p.$m, p.$o + n); }
  static alloc(n: number = 88): ParallelHashJoinBatch { const o = reserve(n); return new ParallelHashJoinBatch(reserved, o); }
  static palloc(n: number = 88): ParallelHashJoinBatch { const o = allocator.take(allocator.current(), n); return new ParallelHashJoinBatch(reserved, o); }
  static $size = 88;
}

/**
 * Each backend requires a small amount of per-batch state to interact with
 * each ParallelHashJoinBatch.
 */
export class ParallelHashJoinBatchAccessor extends Struct {
  /** pointer to shared state */
  shared: ParallelHashJoinBatch = null;
  /** pre-allocated space for this backend */
  preallocated: number = 0;
  /** number of tuples */
  ntuples: number = 0;
  /** size of partition in memory */
  size: number = 0;
  /** size of partition on disk */
  estimated_size: number = 0;
  /** how many tuples before repartitioning? */
  old_ntuples: number = 0;
  /** has this backend allocated a chunk? */
  at_least_one_chunk: boolean = false;
  /** has this process hit end of batch? */
  outer_eof: boolean = false;
  /** flag to remember that a batch is done */
  done: boolean = false;
  inner_tuples: SharedTuplestoreAccessor = null;
  outer_tuples: SharedTuplestoreAccessor = null;
  $copy(s: any): void { this.shared = s.shared; this.preallocated = s.preallocated; this.ntuples = s.ntuples; this.size = s.size; this.estimated_size = s.estimated_size; this.old_ntuples = s.old_ntuples; this.at_least_one_chunk = s.at_least_one_chunk; this.outer_eof = s.outer_eof; this.done = s.done; this.inner_tuples = s.inner_tuples; this.outer_tuples = s.outer_tuples; }
  $clear(): void { this.shared = null; this.preallocated = 0; this.ntuples = 0; this.size = 0; this.estimated_size = 0; this.old_ntuples = 0; this.at_least_one_chunk = false; this.outer_eof = false; this.done = false; this.inner_tuples = null; this.outer_tuples = null; }
  static at(p: ParallelHashJoinBatchAccessor, i: number): ParallelHashJoinBatchAccessor { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["shared", 0, "ptr", 0], ["preallocated", 8, "un64", 0], ["ntuples", 16, "un64", 0], ["size", 24, "un64", 0], ["estimated_size", 32, "un64", 0], ["old_ntuples", 40, "un64", 0], ["at_least_one_chunk", 48, "bool", 0], ["outer_eof", 49, "bool", 0], ["done", 50, "bool", 0], ["inner_tuples", 56, "ptr", 0], ["outer_tuples", 64, "ptr", 0]];
}

/**
 * The shared state used to coordinate a Parallel Hash Join.  This is stored
 * in the DSM segment.
 */
export class ParallelHashJoinState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** array of ParallelHashJoinBatch */
  get batches(): dsa_pointer { return this.$m.getU32(this.$o); }
  set batches(v: dsa_pointer) { this.$m.setU32(this.$o, v); }
  /** previous generation during repartition */
  get old_batches(): dsa_pointer { return this.$m.getU32(this.$o + 4); }
  set old_batches(v: dsa_pointer) { this.$m.setU32(this.$o + 4, v); }
  /** number of batches now */
  get nbatch(): number { return this.$m.getI32(this.$o + 8); }
  set nbatch(v: number) { this.$m.setI32(this.$o + 8, v); }
  /** previous number of batches */
  get old_nbatch(): number { return this.$m.getI32(this.$o + 12); }
  set old_nbatch(v: number) { this.$m.setI32(this.$o + 12, v); }
  /** number of buckets */
  get nbuckets(): number { return this.$m.getI32(this.$o + 16); }
  set nbuckets(v: number) { this.$m.setI32(this.$o + 16, v); }
  /** control batch/bucket growth */
  get growth(): ParallelHashGrowth { return this.$m.getI32(this.$o + 20); }
  set growth(v: ParallelHashGrowth) { this.$m.setI32(this.$o + 20, v); }
  /** chunk work queue */
  get chunk_work_queue(): dsa_pointer { return this.$m.getU32(this.$o + 24); }
  set chunk_work_queue(v: dsa_pointer) { this.$m.setU32(this.$o + 24, v); }
  get nparticipants(): number { return this.$m.getI32(this.$o + 28); }
  set nparticipants(v: number) { this.$m.setI32(this.$o + 28, v); }
  get space_allowed(): number { return this.$m.getUn64(this.$o + 32); }
  set space_allowed(v: number) { this.$m.setUn64(this.$o + 32, v); }
  /** total number of inner tuples */
  get total_tuples(): number { return this.$m.getUn64(this.$o + 40); }
  set total_tuples(v: number) { this.$m.setUn64(this.$o + 40, v); }
  /** lock protecting the above */
  get lock(): LWLock { return new LWLock(this.$m, this.$o + 48); }
  set lock(v: LWLock) { this.lock.$set(v); }
  /** synchronization for the build phases */
  get build_barrier(): Barrier { return new Barrier(this.$m, this.$o + 64); }
  set build_barrier(v: Barrier) { this.build_barrier.$set(v); }
  get grow_batches_barrier(): Barrier { return new Barrier(this.$m, this.$o + 100); }
  set grow_batches_barrier(v: Barrier) { this.grow_batches_barrier.$set(v); }
  get grow_buckets_barrier(): Barrier { return new Barrier(this.$m, this.$o + 136); }
  set grow_buckets_barrier(v: Barrier) { this.grow_buckets_barrier.$set(v); }
  /** counter for load balancing */
  get distributor(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 172); }
  set distributor(v: pg_atomic_uint32) { this.distributor.$set(v); }
  /** space for shared temporary files */
  get fileset(): SharedFileSet { return new SharedFileSet(this.$m, this.$o + 176); }
  set fileset(v: SharedFileSet) { this.fileset.$set(v); }
  static of(p: any): ParallelHashJoinState { return p === null || p.constructor === ParallelHashJoinState ? p : p.$m !== undefined ? new ParallelHashJoinState(p.$m, p.$o) : asView(ParallelHashJoinState, p); }
  static at(p: Ptr, i: number): ParallelHashJoinState { return new ParallelHashJoinState(p.$m, p.$o + i * 232); }
  static from(p: Ptr, n: number): ParallelHashJoinState { return new ParallelHashJoinState(p.$m, p.$o + n); }
  static alloc(n: number = 232): ParallelHashJoinState { const o = reserve(n); return new ParallelHashJoinState(reserved, o); }
  static palloc(n: number = 232): ParallelHashJoinState { const o = allocator.take(allocator.current(), n); return new ParallelHashJoinState(reserved, o); }
  static $size = 232;
}

export class HashJoinTableData extends Struct {
  /** # buckets in the in-memory hash table */
  nbuckets: number = 0;
  /** its log2 (nbuckets must be a power of 2) */
  log2_nbuckets: number = 0;
  /** # buckets when starting the first hash */
  nbuckets_original: number = 0;
  /** optimal # buckets (per batch) */
  nbuckets_optimal: number = 0;
  /** log2(nbuckets_optimal) */
  log2_nbuckets_optimal: number = 0;
  buckets: HashJoinTableData_buckets = new HashJoinTableData_buckets();
  /** are we using skew optimization? */
  skewEnabled: boolean = false;
  /** hashtable of skew buckets */
  skewBucket: Arr<HashSkewBucket> = null;
  /** size of skewBucket array (a power of 2!) */
  skewBucketLen: number = 0;
  /** number of active skew buckets */
  nSkewBuckets: number = 0;
  /** array indexes of active skew buckets */
  skewBucketNums: Arr<number> = null;
  /** number of batches */
  nbatch: number = 0;
  /** current batch #; 0 during 1st pass */
  curbatch: number = 0;
  /** nbatch when we started inner scan */
  nbatch_original: number = 0;
  /** nbatch when we started outer scan */
  nbatch_outstart: number = 0;
  /** flag to shut off nbatch increases */
  growEnabled: boolean = false;
  totalTuples: number = 0;
  reportTuples: number = 0;
  skewTuples: number = 0;
  /** buffered virtual temp file per batch */
  innerBatchFile: Arr<BufFile> = null;
  /** buffered virtual temp file per batch */
  outerBatchFile: Arr<BufFile> = null;
  /** memory space currently used by tuples */
  spaceUsed: number = 0;
  /** upper limit for space used */
  spaceAllowed: number = 0;
  /** peak space used */
  spacePeak: number = 0;
  /** skew hash table's current space usage */
  spaceUsedSkew: number = 0;
  /** upper limit for skew hashtable */
  spaceAllowedSkew: number = 0;
  /** context for whole-hash-join storage */
  hashCxt: MemoryContextData = null;
  /** context for this-batch-only storage */
  batchCxt: MemoryContextData = null;
  /** context for spilling to temp files */
  spillCxt: MemoryContextData = null;
  /** one list for the whole batch */
  chunks: HashMemoryChunkData = null;
  /** this backend's current chunk */
  current_chunk: HashMemoryChunkData = null;
  /** DSA area to allocate memory from */
  area: dsa_area = null;
  parallel_state: ParallelHashJoinState = null;
  batches: ParallelHashJoinBatchAccessor = null;
  current_chunk_shared: dsa_pointer = 0;
  $copy(s: any): void { this.nbuckets = s.nbuckets; this.log2_nbuckets = s.log2_nbuckets; this.nbuckets_original = s.nbuckets_original; this.nbuckets_optimal = s.nbuckets_optimal; this.log2_nbuckets_optimal = s.log2_nbuckets_optimal; this.buckets.$set(s.buckets); this.skewEnabled = s.skewEnabled; this.skewBucket = s.skewBucket; this.skewBucketLen = s.skewBucketLen; this.nSkewBuckets = s.nSkewBuckets; this.skewBucketNums = s.skewBucketNums; this.nbatch = s.nbatch; this.curbatch = s.curbatch; this.nbatch_original = s.nbatch_original; this.nbatch_outstart = s.nbatch_outstart; this.growEnabled = s.growEnabled; this.totalTuples = s.totalTuples; this.reportTuples = s.reportTuples; this.skewTuples = s.skewTuples; this.innerBatchFile = s.innerBatchFile; this.outerBatchFile = s.outerBatchFile; this.spaceUsed = s.spaceUsed; this.spaceAllowed = s.spaceAllowed; this.spacePeak = s.spacePeak; this.spaceUsedSkew = s.spaceUsedSkew; this.spaceAllowedSkew = s.spaceAllowedSkew; this.hashCxt = s.hashCxt; this.batchCxt = s.batchCxt; this.spillCxt = s.spillCxt; this.chunks = s.chunks; this.current_chunk = s.current_chunk; this.area = s.area; this.parallel_state = s.parallel_state; this.batches = s.batches; this.current_chunk_shared = s.current_chunk_shared; }
  $clear(): void { this.nbuckets = 0; this.log2_nbuckets = 0; this.nbuckets_original = 0; this.nbuckets_optimal = 0; this.log2_nbuckets_optimal = 0; this.buckets.$zero(); this.skewEnabled = false; this.skewBucket = null; this.skewBucketLen = 0; this.nSkewBuckets = 0; this.skewBucketNums = null; this.nbatch = 0; this.curbatch = 0; this.nbatch_original = 0; this.nbatch_outstart = 0; this.growEnabled = false; this.totalTuples = 0; this.reportTuples = 0; this.skewTuples = 0; this.innerBatchFile = null; this.outerBatchFile = null; this.spaceUsed = 0; this.spaceAllowed = 0; this.spacePeak = 0; this.spaceUsedSkew = 0; this.spaceAllowedSkew = 0; this.hashCxt = null; this.batchCxt = null; this.spillCxt = null; this.chunks = null; this.current_chunk = null; this.area = null; this.parallel_state = null; this.batches = null; this.current_chunk_shared = 0; }
  static at(p: HashJoinTableData, i: number): HashJoinTableData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 240;
  static $layout: Layout = [["nbuckets", 0, "i32", 0], ["log2_nbuckets", 4, "i32", 0], ["nbuckets_original", 8, "i32", 0], ["nbuckets_optimal", 12, "i32", 0], ["log2_nbuckets_optimal", 16, "i32", 0], ["buckets", 24, "obj", 0, () => HashJoinTableData_buckets], ["skewEnabled", 32, "bool", 0], ["skewBucket", 40, "ptr", 0], ["skewBucketLen", 48, "i32", 0], ["nSkewBuckets", 52, "i32", 0], ["skewBucketNums", 56, "ptr", 0], ["nbatch", 64, "i32", 0], ["curbatch", 68, "i32", 0], ["nbatch_original", 72, "i32", 0], ["nbatch_outstart", 76, "i32", 0], ["growEnabled", 80, "bool", 0], ["totalTuples", 88, "f64", 0], ["reportTuples", 96, "f64", 0], ["skewTuples", 104, "f64", 0], ["innerBatchFile", 112, "ptr", 0], ["outerBatchFile", 120, "ptr", 0], ["spaceUsed", 128, "un64", 0], ["spaceAllowed", 136, "un64", 0], ["spacePeak", 144, "un64", 0], ["spaceUsedSkew", 152, "un64", 0], ["spaceAllowedSkew", 160, "un64", 0], ["hashCxt", 168, "ptr", 0], ["batchCxt", 176, "ptr", 0], ["spillCxt", 184, "ptr", 0], ["chunks", 192, "ptr", 0], ["current_chunk", 200, "ptr", 0], ["area", 208, "ptr", 0], ["parallel_state", 216, "ptr", 0], ["batches", 224, "ptr", 0], ["current_chunk_shared", 232, "u32", 0]];
}

/** buckets[i] is head of list of tuples in i'th in-memory bucket */
export class HashJoinTableData_buckets extends Struct {
  unshared: TupleChains = null;
  shared: pg_atomic_uint32 = null;
  $copy(s: any): void { this.unshared = s.unshared; this.shared = s.shared; }
  $clear(): void { this.unshared = null; this.shared = null; }
  static at(p: HashJoinTableData_buckets, i: number): HashJoinTableData_buckets { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["unshared", 0, "ptr", 0], ["shared", 0, "ptr", 0]];
}
