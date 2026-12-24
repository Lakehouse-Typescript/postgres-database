// tuplesort.c
//   Generalized tuple sorting routines.
//
// This module provides a generalized facility for tuple sorting, which can be
// applied to different kinds of sortable objects.  Implementation of
// the particular sorting variants is given in tuplesortvariants.c.
// This module works efficiently for both small and large amounts
// of data.  Small amounts are sorted in-memory.  Large amounts are
// sorted using temporary files and a standard external sort
// algorithm.
//
// See Knuth, volume 3, for more than you want to know about external
// sorting algorithms.  The algorithm we use is a balanced k-way merge.
// Before PostgreSQL 15, we used the polyphase merge algorithm (Knuth's
// Algorithm 5.4.2D), but with modern hardware, a straightforward balanced
// merge is better.  Knuth is assuming that tape drives are expensive
// beasts, and in particular that there will always be many more runs than
// tape drives.  The polyphase merge algorithm was good at keeping all the
// tape drives busy, but in our implementation a "tape drive" doesn't cost
// much more than a few Kb of memory buffers, so we can afford to have
// lots of them.  In particular, if we can have as many tape drives as
// sorted runs, we can eliminate any repeated I/O at all.
//
// Historically, we divided the input into sorted runs using replacement
// selection, in the form of a priority tree implemented as a heap
// (essentially Knuth's Algorithm 5.2.3H), but now we always use quicksort
// or radix sort for run generation.
//
// The approximate amount of memory allowed for any one sort operation
// is specified in kilobytes by the caller (most pass work_mem).  Initially,
// we absorb tuples and simply store them in an unsorted array as long as
// we haven't exceeded workMem.  If we reach the end of the input without
// exceeding workMem, we sort the array in memory and subsequently return
// tuples just by scanning the tuple array sequentially.  If we do exceed
// workMem, we begin to emit tuples into sorted runs in temporary tapes.
// When tuples are dumped in batch after in-memory sorting, we begin a new run
// with a new output tape.  If we reach the max number of tapes, we write
// subsequent runs on the existing tapes in a round-robin fashion.  We will
// need multiple merge passes to finish the merge in that case.  After the
// end of the input is reached, we dump out remaining tuples in memory into
// a final run, then merge the runs.
//
// When merging runs, we use a heap containing just the frontmost tuple from
// each source run; we repeatedly output the smallest tuple and replace it
// with the next tuple from its source tape (if any).  When the heap empties,
// the merge is complete.  The basic merge algorithm thus needs very little
// memory --- only M tuples for an M-way merge, and M is constrained to a
// small number.  However, we can still make good use of our full workMem
// allocation by pre-reading additional blocks from each source tape.  Without
// prereading, our access pattern to the temporary file would be very erratic;
// on average we'd read one block from each of M source tapes during the same
// time that we're writing M blocks to the output tape, so there is no
// sequentiality of access at all, defeating the read-ahead methods used by
// most Unix kernels.  Worse, the output tape gets written into a very random
// sequence of blocks of the temp file, ensuring that things will be even
// worse when it comes time to read that tape.  A straightforward merge pass
// thus ends up doing a lot of waiting for disk seeks.  We can improve matters
// by prereading from each source tape sequentially, loading about workMem/M
// bytes from each tape in turn, and making the sequential blocks immediately
// available for reuse.  This approach helps to localize both read and write
// accesses.  The pre-reading is handled by logtape.c, we just tell it how
// much memory to use for the buffers.
//
// In the current code we determine the number of input tapes M on the basis
// of workMem: we want workMem/M to be large enough that we read a fair
// amount of data each time we read from a tape, so as to maintain the
// locality of access described above.  Nonetheless, with large workMem we
// can have many tapes.  The logical "tapes" are implemented by logtape.c,
// which avoids space wastage by recycling disk space as soon as each block
// is read from its "tape".
//
// When the caller requests random access to the sort result, we form
// the final sorted run on a logical tape which is then "frozen", so
// that we can access it randomly.  When the caller does not need random
// access, we return from tuplesort_performsort() as soon as we are down
// to one run per logical tape.  The final merge is then performed
// on-the-fly as the caller repeatedly calls tuplesort_getXXX; this
// saves one cycle of writing all the data out to disk and reading it in.
//
// This module supports parallel sorting.  Parallel sorts involve coordination
// among one or more worker processes, and a leader process, each with its own
// tuplesort state.  The leader process (or, more accurately, the
// Tuplesortstate associated with a leader process) creates a full tapeset
// consisting of worker tapes with one run to merge; a run for every
// worker process.  This is then merged.  Worker processes are guaranteed to
// produce exactly one output run from their partial input.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/sort/tuplesort.c
import { PrepareTempTablespaces } from '../../commands/tablespace.ts';
import { SharedFileSetAttach, SharedFileSetInit } from '../../storage/file/sharedfileset.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_rusage_init, pg_rusage_show } from '../misc/pg_rusage.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, MemoryContextResetOnly, add_size, mul_size } from '../mmgr/mcxt.ts';
import { LogicalTapeBackspace, LogicalTapeClose, LogicalTapeCreate, LogicalTapeFreeze, LogicalTapeImport, LogicalTapeRead, LogicalTapeRewindForRead, LogicalTapeSeek, LogicalTapeSetBlocks, LogicalTapeSetClose, LogicalTapeSetCreate, LogicalTapeSetForgetFreeSpace, LogicalTapeTell, LogicalTapeWrite } from './logtape.ts';
import { PG_INT32_MAX, PG_INT64_MAX } from '../../../include/c.ts';
import { SORT_SPACE_TYPE_DISK, SORT_SPACE_TYPE_MEMORY, SORT_TYPE_EXTERNAL_MERGE, SORT_TYPE_EXTERNAL_SORT, SORT_TYPE_QUICKSORT, SORT_TYPE_STILL_IN_PROGRESS, SORT_TYPE_TOP_N_HEAPSORT } from '../../../include/executor/instrument_node.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { BITS_PER_BYTE } from '../../../include/pg_config_manual.ts';
import { pg_leftmost_one_pos64 } from '../../../include/port/pg_bitutils.inline.ts';
import { SharedFileSet } from '../../../include/storage/sharedfileset.ts';
import { INT_MAX } from '../../../include/system.ts';
import { TapeShare } from '../../../include/utils/logtape.ts';
import { MaxAllocHugeSize } from '../../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { PGRUsage } from '../../../include/utils/pg_rusage.ts';
import { SortSupportData } from '../../../include/utils/sortsupport.ts';
import { ApplySortComparator } from '../../../include/utils/sortsupport.inline.ts';
import { SortTuple, TUPLESORT_RANDOMACCESS, TuplesortPublic } from '../../../include/utils/tuplesort.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, alignDown, allocObjs, allocator, asView, bare, elemAt, fieldBox, getPtr, indexOf, memOf, newArray, newBytes, offOf, ptrOrder, ptrTo, reallocOf, refAt, reserve, reserved, scalarBox, setArr, setPlain, setPtr, sizeof, structArray, typed, word } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetInt64, DatumGetUInt32, DatumGetUInt64, Int64GetDatum, UInt32GetDatum, datumOrder, liesWithin, sortBytes } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, BumpContextCreate, GetMemoryChunkSpace, MemoryContextAlloc, palloc, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, spinOff, spinOn } from '../../../runtime/process.ts';
import { compareOnly, keepFirst, sortTuples, swapTuples } from '../../../runtime/tuplesort.ts';
import type { dsm_segment } from '../../storage/ipc/dsm.ts';
import type { LogicalTape, LogicalTapeSet } from './logtape.ts';
import type { TuplesortInstrumentation, TuplesortMethod, TuplesortSpaceType } from '../../../include/executor/instrument_node.ts';
import type { qsort_tuple_compare_function } from '../../../include/lib/generated_types.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { PgStat_Counter } from '../../../include/pgstat.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';
import type { SortCoordinateData } from '../../../include/utils/tuplesort.ts';

export const INITIAL_MEMTUPSIZE = 1024;
export const TAPE_BUFFER_OVERHEAD = 8192;
export const MERGE_BUFFER_SIZE = 262144;
export const MINORDER = 6;
export const SLAB_SLOT_SIZE = 1024;
export const QSORT_THRESHOLD = 40;
export const ST_POINTER_STEP = 1;

/**
 * Possible states of a Tuplesort object.  These denote the states that
 * persist between calls of Tuplesort routines.
 */

export const TSS_INITIAL: number = 0;
export const TSS_BOUNDED: number = 1;
export const TSS_BUILDRUNS: number = 2;
export const TSS_SORTEDINMEM: number = 3;
export const TSS_SORTEDONTAPE: number = 4;
export const TSS_FINALMERGE: number = 5;

export type TupSortStatus = number;

export class SlabSlot extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get nextfree(): SlabSlot { return getPtr(this.$m, this.$o, SlabSlot) as any; }
  set nextfree(v: SlabSlot) { setPtr(this.$m, this.$o, v); }
  buffer$at(i: number): number { return this.$m.getI8(this.$o + i); }
  buffer$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get buffer(): Ptr { return new Ptr(this.$m, this.$o); }
  set buffer(v: Ptr) { setArr(this.buffer, v, 1024); }
  static of(p: any): SlabSlot { return p === null || p.constructor === SlabSlot ? p : p.$m !== undefined ? new SlabSlot(p.$m, p.$o) : asView(SlabSlot, p); }
  static at(p: Ptr, i: number): SlabSlot { return new SlabSlot(p.$m, p.$o + i * 1024); }
  static from(p: Ptr, n: number): SlabSlot { return new SlabSlot(p.$m, p.$o + n); }
  static alloc(n: number = 1024): SlabSlot { const o = reserve(n); return new SlabSlot(reserved, o); }
  static palloc(n: number = 1024): SlabSlot { const o = allocator.take(allocator.current(), n); return new SlabSlot(reserved, o); }
  static $size = 1024;
}

/** Private state of a Tuplesort operation. */
export class Tuplesortstate extends bare(TuplesortPublic) {
  /** enumerated value as shown above */
  status: number = 0;
  bounded: boolean = false;
  /** true if we made use of a bounded heap */
  boundUsed: boolean = false;
  /** if bounded, the maximum number of tuples */
  bound: number = 0;
  tupleMem: PgStat_Counter = 0;
  /** remaining memory available, in bytes */
  availMem: PgStat_Counter = 0;
  /** total memory allowed, in bytes */
  allowedMem: PgStat_Counter = 0;
  maxTapes: number = 0;
  maxSpace: PgStat_Counter = 0;
  isMaxSpaceDisk: boolean = false;
  /** sort status when maxSpace was reached */
  maxSpaceStatus: number = 0;
  /** logtape.c object for tapes in a temp file */
  tapeset: LogicalTapeSet = null;
  /** array of SortTuple structs */
  memtuples: SortTuple = null;
  /** number of tuples currently present */
  memtupcount: number = 0;
  /** allocated length of memtuples array */
  memtupsize: number = 0;
  /** memtuples' growth still underway? */
  growmemtuples: boolean = false;
  slabAllocatorUsed: boolean = false;
  /** beginning of slab memory arena */
  slabMemoryBegin: Ptr = null;
  /** end of slab memory arena */
  slabMemoryEnd: Ptr = null;
  /** head of free list */
  slabFreeHead: SlabSlot = null;
  tape_buffer_mem: number = 0;
  lastReturnedTuple: any = null;
  currentRun: number = 0;
  inputTapes: Arr<LogicalTape> = null;
  nInputTapes: number = 0;
  nInputRuns: number = 0;
  outputTapes: Arr<LogicalTape> = null;
  nOutputTapes: number = 0;
  nOutputRuns: number = 0;
  /** current output tape */
  destTape: LogicalTape = null;
  /** actual tape of finished output */
  result_tape: LogicalTape = null;
  /** array index (only used if SORTEDINMEM) */
  current: number = 0;
  /** reached EOF (needed for cursors) */
  eof_reached: boolean = false;
  /** tape block# (only used if SORTEDONTAPE) */
  markpos_block$v: bigint = 0n;
  markpos_block$p: Arr<bigint> = null;
  get markpos_block(): bigint { const p = this.markpos_block$p; return p === null ? this.markpos_block$v : p[0]; }
  set markpos_block(v: bigint) { const p = this.markpos_block$p; if (p === null) this.markpos_block$v = v; else p[0] = v; }
  get markpos_block$(): Arr<bigint> { return (this.markpos_block$p ??= fieldBox(this.markpos_block$v, "i64")); }
  /** saved "current", or offset in tape block */
  markpos_offset$v: number = 0;
  markpos_offset$p: Arr<number> = null;
  get markpos_offset(): number { const p = this.markpos_offset$p; return p === null ? this.markpos_offset$v : p[0]; }
  set markpos_offset(v: number) { const p = this.markpos_offset$p; if (p === null) this.markpos_offset$v = v; else p[0] = v; }
  get markpos_offset$(): Arr<number> { return (this.markpos_offset$p ??= fieldBox(this.markpos_offset$v, "i32")); }
  /** saved "eof_reached" */
  markpos_eof: boolean = false;
  worker: number = 0;
  shared: Sharedsort = null;
  nParticipants: number = 0;
  abbrevNext: PgStat_Counter = 0;
  ru_start: PGRUsage = new PGRUsage();
  constructor() { super(); this.comparetup = null; this.comparetup_tiebreak = null; this.removeabbrev = null; this.writetup = null; this.readtup = null; this.freestate = null; this.maincontext = null; this.sortcontext = null; this.tuplecontext = null; this.haveDatum1 = false; this.nKeys = 0; this.sortKeys = null; this.onlyKey = null; this.sortopt = 0; this.tuples = false; this.arg = null; }
  $copy(s: any): void { super.$copy(s); this.status = s.status; this.bounded = s.bounded; this.boundUsed = s.boundUsed; this.bound = s.bound; this.tupleMem = s.tupleMem; this.availMem = s.availMem; this.allowedMem = s.allowedMem; this.maxTapes = s.maxTapes; this.maxSpace = s.maxSpace; this.isMaxSpaceDisk = s.isMaxSpaceDisk; this.maxSpaceStatus = s.maxSpaceStatus; this.tapeset = s.tapeset; this.memtuples = s.memtuples; this.memtupcount = s.memtupcount; this.memtupsize = s.memtupsize; this.growmemtuples = s.growmemtuples; this.slabAllocatorUsed = s.slabAllocatorUsed; this.slabMemoryBegin = s.slabMemoryBegin; this.slabMemoryEnd = s.slabMemoryEnd; this.slabFreeHead = s.slabFreeHead; this.tape_buffer_mem = s.tape_buffer_mem; this.lastReturnedTuple = s.lastReturnedTuple; this.currentRun = s.currentRun; this.inputTapes = s.inputTapes; this.nInputTapes = s.nInputTapes; this.nInputRuns = s.nInputRuns; this.outputTapes = s.outputTapes; this.nOutputTapes = s.nOutputTapes; this.nOutputRuns = s.nOutputRuns; this.destTape = s.destTape; this.result_tape = s.result_tape; this.current = s.current; this.eof_reached = s.eof_reached; this.markpos_block = s.markpos_block; this.markpos_offset = s.markpos_offset; this.markpos_eof = s.markpos_eof; this.worker = s.worker; this.shared = s.shared; this.nParticipants = s.nParticipants; this.abbrevNext = s.abbrevNext; this.ru_start.$set(s.ru_start); }
  $clear(): void { super.$clear(); this.status = 0; this.bounded = false; this.boundUsed = false; this.bound = 0; this.tupleMem = 0; this.availMem = 0; this.allowedMem = 0; this.maxTapes = 0; this.maxSpace = 0; this.isMaxSpaceDisk = false; this.maxSpaceStatus = 0; this.tapeset = null; this.memtuples = null; this.memtupcount = 0; this.memtupsize = 0; this.growmemtuples = false; this.slabAllocatorUsed = false; this.slabMemoryBegin = null; this.slabMemoryEnd = null; this.slabFreeHead = null; this.tape_buffer_mem = 0; this.lastReturnedTuple = null; this.currentRun = 0; this.inputTapes = null; this.nInputTapes = 0; this.nInputRuns = 0; this.outputTapes = null; this.nOutputTapes = 0; this.nOutputRuns = 0; this.destTape = null; this.result_tape = null; this.current = 0; this.eof_reached = false; this.markpos_block = 0n; this.markpos_offset = 0; this.markpos_eof = false; this.worker = 0; this.shared = null; this.nParticipants = 0; this.abbrevNext = 0; this.ru_start.$zero(); }
  static at(p: Tuplesortstate, i: number): Tuplesortstate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 520;
  static $layout: Layout = [["status", 112, "e32", 0], ["bounded", 116, "bool", 0], ["boundUsed", 117, "bool", 0], ["bound", 120, "i32", 0], ["tupleMem", 128, "n64", 0], ["availMem", 136, "n64", 0], ["allowedMem", 144, "n64", 0], ["maxTapes", 152, "i32", 0], ["maxSpace", 160, "n64", 0], ["isMaxSpaceDisk", 168, "bool", 0], ["maxSpaceStatus", 172, "e32", 0], ["tapeset", 176, "ptr", 0], ["memtuples", 184, "ptr", 0], ["memtupcount", 192, "i32", 0], ["memtupsize", 196, "i32", 0], ["growmemtuples", 200, "bool", 0], ["slabAllocatorUsed", 201, "bool", 0], ["slabMemoryBegin", 208, "ptr", 0], ["slabMemoryEnd", 216, "ptr", 0], ["slabFreeHead", 224, "ptr", 0], ["tape_buffer_mem", 232, "un64", 0], ["lastReturnedTuple", 240, "ptr", 0], ["currentRun", 248, "i32", 0], ["inputTapes", 256, "ptr", 0], ["nInputTapes", 264, "i32", 0], ["nInputRuns", 268, "i32", 0], ["outputTapes", 272, "ptr", 0], ["nOutputTapes", 280, "i32", 0], ["nOutputRuns", 284, "i32", 0], ["destTape", 288, "ptr", 0], ["result_tape", 296, "ptr", 0], ["current", 304, "i32", 0], ["eof_reached", 308, "bool", 0], ["markpos_block", 312, "i64", 0], ["markpos_offset", 320, "i32", 0], ["markpos_eof", 324, "bool", 0], ["worker", 328, "i32", 0], ["shared", 336, "ptr", 0], ["nParticipants", 344, "i32", 0], ["abbrevNext", 352, "n64", 0], ["ru_start", 360, "obj", 0, () => PGRUsage]];
}

/**
 * Private mutable state of tuplesort-parallel-operation.  This is allocated
 * in shared memory.
 */
export class Sharedsort extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get mutex(): slock_t { return this.$m.getI32(this.$o); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o, v); }
  get currentWorker(): number { return this.$m.getI32(this.$o + 4); }
  set currentWorker(v: number) { this.$m.setI32(this.$o + 4, v); }
  get workersFinished(): number { return this.$m.getI32(this.$o + 8); }
  set workersFinished(v: number) { this.$m.setI32(this.$o + 8, v); }
  get fileset(): SharedFileSet { return new SharedFileSet(this.$m, this.$o + 12); }
  set fileset(v: SharedFileSet) { this.fileset.$set(v); }
  get nTapes(): number { return this.$m.getI32(this.$o + 64); }
  set nTapes(v: number) { this.$m.setI32(this.$o + 64, v); }
  get tapes(): TapeShare { return new TapeShare(this.$m, this.$o + 72); }
  set tapes(v: TapeShare) { setArr(this.tapes, v, -1); }
  static of(p: any): Sharedsort { return p === null || p.constructor === Sharedsort ? p : p.$m !== undefined ? new Sharedsort(p.$m, p.$o) : asView(Sharedsort, p); }
  static at(p: Ptr, i: number): Sharedsort { return new Sharedsort(p.$m, p.$o + i * 72); }
  static from(p: Ptr, n: number): Sharedsort { return new Sharedsort(p.$m, p.$o + n); }
  static alloc(n: number = 72): Sharedsort { const o = reserve(n); return new Sharedsort(reserved, o); }
  static palloc(n: number = 72): Sharedsort { const o = allocator.take(allocator.current(), n); return new Sharedsort(reserved, o); }
  static $size = 72;
}

/** state for radix sort */
export class RadixSortInfo extends Struct {
  count: number = 0;
  get offset(): number { return this.count; }
  set offset(v: number) { this.count = v; }
  next_offset: number = 0;
  $copy(s: any): void { this.count = s.count; this.next_offset = s.next_offset; }
  $clear(): void { this.count = 0; this.next_offset = 0; }
  static at(p: RadixSortInfo, i: number): RadixSortInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["count", 0, "un64", 0], ["next_offset", 8, "un64", 0]];
}

/** state for radix sort */
export class RadixSortInfo_u0 extends Struct {
  count: number = 0;
  get offset(): number { return this.count; }
  set offset(v: number) { this.count = v; }
  $copy(s: any): void { this.count = s.count; }
  $clear(): void { this.count = 0; }
  static at(p: RadixSortInfo_u0, i: number): RadixSortInfo_u0 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["count", 0, "un64", 0]];
}

/** For error reports. */
const $c = 'tuplesort.c';

export function qsort_tuple_med3(a: SortTuple, b: SortTuple, c: SortTuple, compare: qsort_tuple_compare_function, arg: Tuplesortstate): SortTuple {
  return compare(a, b, arg) < 0 ? compare(b, c, arg) < 0 ? b : compare(a, c, arg) < 0 ? c : a : compare(b, c, arg) > 0 ? b : compare(a, c, arg) < 0 ? a : c;
}

export function qsort_ssup_med3(a: SortTuple, b: SortTuple, c: SortTuple, arg: SortSupportData): SortTuple {
  return ApplySortComparator(a.datum1, a.isnull1, b.datum1, b.isnull1, arg) < 0 ? ApplySortComparator(b.datum1, b.isnull1, c.datum1, c.isnull1, arg) < 0 ? b : ApplySortComparator(a.datum1, a.isnull1, c.datum1, c.isnull1, arg) < 0 ? c : a : ApplySortComparator(b.datum1, b.isnull1, c.datum1, c.isnull1, arg) > 0 ? b : ApplySortComparator(a.datum1, a.isnull1, c.datum1, c.isnull1, arg) < 0 ? a : c;
}

export function qsort_tuple_swap(a: SortTuple, b: SortTuple): void {
  const tmp = a.$clone();
  a.$set(b);
  b.$set(tmp);
}

export function qsort_ssup_swap(a: SortTuple, b: SortTuple): void {
  const tmp = a.$clone();
  a.$set(b);
  b.$set(tmp);
}

export function qsort_tuple_swapn(a: SortTuple, b: SortTuple, n: number): void {
  for (let i: number = 0; i < n; ++i) {
    qsort_tuple_swap(SortTuple.at(a, i), SortTuple.at(b, i));
  }
}

export function qsort_ssup_swapn(a: SortTuple, b: SortTuple, n: number): void {
  for (let i: number = 0; i < n; ++i) {
    qsort_ssup_swap(SortTuple.at(a, i), SortTuple.at(b, i));
  }
}

export function qsort_tuple(data: SortTuple, n: number, compare: qsort_tuple_compare_function, arg: Tuplesortstate): void {
  sortTuples(data, n, compare, arg);
}

export function qsort_ssup(data: SortTuple, n: number, arg: SortSupportData): void {
  sortTuples(data, n, compareOnly, arg);
}

// Initial size of memtuples array.  This must be more than
// ALLOCSET_SEPARATE_THRESHOLD; see comments in grow_memtuples().  Clamp at
// 1024 elements to avoid excessive reallocs.
// GUC variables
export let trace_sort: boolean = false;
export function set_trace_sort(v: boolean): boolean { return (trace_sort = v); }

// During merge, we use a pre-allocated set of fixed-size slots to hold
// tuples.  To avoid palloc/pfree overhead.
//
// Merge doesn't require a lot of memory, so we can afford to waste some,
// by using gratuitously-sized slots.  If a tuple is larger than 1 kB, the
// palloc() overhead is not significant anymore.
//
// 'nextfree' is valid when this chunk is in the free list.  When in use, the
// slot holds a tuple.

// Possible states of a Tuplesort object.  These denote the states that
// persist between calls of Tuplesort routines.

// Loading tuples; still within memory limit

// Loading tuples into bounded-size heap

// Loading tuples; writing to tape

// Sort completed entirely in memory

// Sort completed, final run is on tape

// Performing final merge on-the-fly

// Parameters for calculation of number of tapes to use --- see inittapes()
// and tuplesort_merge_order().
//
// In this calculation we assume that each tape will cost us about 1 blocks
// worth of buffer space.  This ignores the overhead of all the other data
// structures needed for each tape, but it's probably close enough.
//
// MERGE_BUFFER_SIZE is how much buffer space we'd like to allocate for each
// input tape, for pre-reading (see discussion at top of file).  This is *in
// addition to* the 1 block already included in TAPE_BUFFER_OVERHEAD.

// minimum merge order

// maximum merge order

// Private state of a Tuplesort operation.

// enumerated value as shown above

// did caller specify a maximum number of
// tuples to return?

// true if we made use of a bounded heap

// if bounded, the maximum number of tuples

// memory consumed by individual tuples.
// storing this separately from what we track
// in availMem allows us to subtract the
// memory consumed by all tuples when dumping
// tuples to tape

// remaining memory available, in bytes

// total memory allowed, in bytes

// max number of input tapes to merge in each
// pass

// maximum amount of space occupied among sort
// of groups, either in-memory or on-disk

// true when maxSpace tracks on-disk space,
// false means in-memory

// sort status when maxSpace was reached

// logtape.c object for tapes in a temp file

// This array holds the tuples now in sort memory.  If we are in state
// INITIAL, the tuples are in no particular order; if we are in state
// SORTEDINMEM, the tuples are in final sorted order; in states BUILDRUNS
// and FINALMERGE, the tuples are organized in "heap" order per Algorithm
// H.  In state SORTEDONTAPE, the array is not used.

// array of SortTuple structs

// number of tuples currently present

// allocated length of memtuples array

// memtuples' growth still underway?

// Memory for tuples is sometimes allocated using a simple slab allocator,
// rather than with palloc().  Currently, we switch to slab allocation
// when we start merging.  Merging only needs to keep a small, fixed
// number of tuples in memory at any time, so we can avoid the
// palloc/pfree overhead by recycling a fixed number of fixed-size slots
// to hold the tuples.
//
// For the slab, we use one large allocation, divided into SLAB_SLOT_SIZE
// slots.  The allocation is sized to have one slot per tape, plus one
// additional slot.  We need that many slots to hold all the tuples kept
// in the heap during merge, plus the one we have last returned from the
// sort, with tuplesort_gettuple.
//
// Initially, all the slots are kept in a linked list of free slots.  When
// a tuple is read from a tape, it is put to the next available slot, if
// it fits.  If the tuple is larger than SLAB_SLOT_SIZE, it is palloc'd
// instead.
//
// When we're done processing a tuple, we return the slot back to the free
// list, or pfree() if it was palloc'd.  We know that a tuple was
// allocated from the slab, if its pointer value is between
// slabMemoryBegin and -End.
//
// When the slab allocator is used, the USEMEM/LACKMEM mechanism of
// tracking memory usage is not used.

// beginning of slab memory arena

// end of slab memory arena

// head of free list

// Memory used for input and output tape buffers.

// When we return a tuple to the caller in tuplesort_gettuple_XXX, that
// came from a tape (that is, in TSS_SORTEDONTAPE or TSS_FINALMERGE
// modes), we remember the tuple in 'lastReturnedTuple', so that we can
// recycle the memory on next gettuple call.

// While building initial runs, this is the current output run number.
// Afterwards, it is the number of initial runs we made.

// Logical tapes, for merging.
//
// The initial runs are written in the output tapes.  In each merge pass,
// the output tapes of the previous pass become the input tapes, and new
// output tapes are created as needed.  When nInputTapes equals
// nInputRuns, there is only one merge pass left.

// current output tape

// These variables are used after completion of sorting to keep track of
// the next tuple to return.  (In the tape case, the tape's current read
// position is also critical state.)

// actual tape of finished output

// array index (only used if SORTEDINMEM)

// reached EOF (needed for cursors)

// markpos_xxx holds marked position for mark and restore

// tape block# (only used if SORTEDONTAPE)

// saved "current", or offset in tape block

// saved "eof_reached"

// These variables are used during parallel sorting.
//
// worker is our worker identifier.  Follows the general convention that
// -1 value relates to a leader tuplesort, and values >= 0 worker
// tuplesorts. (-1 can also be a serial tuplesort.)
//
// shared is mutable shared memory state, which is used to coordinate
// parallel sorts.
//
// nParticipants is the number of worker Tuplesortstates known by the
// leader to have actually been launched, which implies that they must
// finish a run that the leader needs to merge.  Typically includes a
// worker state held by the leader process itself.  Set in the leader
// Tuplesortstate only.

// Additional state for managing "abbreviated key" sortsupport routines
// (which currently may be used by all cases except the hash index case).
// Tracks the intervals at which the optimization's effectiveness is
// tested.

// Tuple # at which to next check
// applicability

// Resource snapshot for time of sort start.

// Private mutable state of tuplesort-parallel-operation.  This is allocated
// in shared memory.

// mutex protects all fields prior to tapes

// currentWorker generates ordinal identifier numbers for parallel sort
// workers.  These start from 0, and are always gapless.
//
// Workers increment workersFinished to indicate having finished.  If this
// is equal to state.nParticipants within the leader, leader is ready to
// merge worker runs.

// Temporary file space

// Size of tapes flexible array

// Tapes array used by workers to report back information needed by the
// leader to concatenate all worker tapes into one for merging

// Is the given tuple allocated from the slab memory arena?

// Return the given tuple to the slab memory free list, or free it
// if it was palloc'd.

// NOTES about on-tape representation of tuples:
//
// We require the first "unsigned int" of a stored tuple to be the total size
// on-tape of the tuple, including itself (so it is never zero; an all-zero
// unsigned int is used to delimit runs).  The remainder of the stored tuple
// may or may not match the in-memory representation of the tuple ---
// any conversion needed is the job of the writetup and readtup routines.
//
// If state->sortopt contains TUPLESORT_RANDOMACCESS, then the stored
// representation of the tuple must be followed by another "unsigned int" that
// is a copy of the length --- so the total tape space used is actually
// sizeof(unsigned int) more than the stored length value.  This allows
// read-backwards.  When the random access flag was not specified, the
// write/read routines may omit the extra length word.
//
// writetup is expected to write both length words as well as the tuple
// data.  When readtup is called, the tape is positioned just after the
// front length word; readtup must read the tuple data and advance past
// the back length word (if present).
//
// The write/read routines can make use of the tuple description data
// stored in the Tuplesortstate record, if needed.  They are also expected
// to adjust state->availMem by the amount of memory space (not tape space!)
// released or consumed.  There is no error return from either writetup
// or readtup; they should ereport() on failure.
//
//
// NOTES about memory consumption calculations:
//
// We count space allocated for tuples against the workMem limit, plus
// the space used by the variable-size memtuples array.  Fixed-size space
// is not counted; it's small enough to not be interesting.
//
// Note that we count actual space used (as shown by GetMemoryChunkSpace)
// rather than the originally-requested size.  This is important since
// palloc can add substantial overhead.  It's not a complete answer since
// we won't count any wasted space in palloc allocation blocks, but it's
// a lot better than what we were doing before 7.3.  As of 9.6, a
// separate memory context is used for caller passed tuples.  Resetting
// it at certain key increments significantly ameliorates fragmentation.
// readtup routines use the slab allocator (they cannot use
// the reset context because it gets deleted at the point that merging
// begins).

// Special versions of qsort just for SortTuple objects.  qsort_tuple() sorts
// any variant of SortTuples, using the appropriate comparetup function.
// qsort_ssup() is specialized for the case where the comparetup function
// reduces to ApplySortComparator(), that is single-key MinimalTuple sorts
// and Datum sorts.

// state for radix sort

// Threshold below which qsort_tuple() is generally faster than a radix sort.

/**
 *   tuplesort_begin_xxx
 *
 * Initialize for a tuple sort operation.
 *
 * After calling tuplesort_begin, the caller should call tuplesort_putXXX
 * zero or more times, then call tuplesort_performsort when all the tuples
 * have been supplied.  After performsort, retrieve the tuples in sorted
 * order by calling tuplesort_getXXX until it returns false/NULL.  (If random
 * access was requested, rescan, markpos, and restorepos can also be called.)
 * Call tuplesort_end to terminate the operation and release memory/disk space.
 *
 * Each variant of tuplesort_begin has a workMem parameter specifying the
 * maximum number of kilobytes of RAM to use before spilling data to disk.
 * (The normal value of this parameter is work_mem, but some callers use
 * other values.)  Each variant also has a sortopt which is a bitmask of
 * sort options.  See TUPLESORT_* definitions in tuplesort.h
 */
export function tuplesort_begin_common(workMem: number, coordinate: SortCoordinateData, sortopt: number): Tuplesortstate {
  let state_: Tuplesortstate = null;
  let maincontext: MemoryContextData = null;
  let sortcontext: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  // See leader_takeover_tapes() remarks on random access support
  if (coordinate !== null && (sortopt & TUPLESORT_RANDOMACCESS) !== 0) {
    throw elog(21, $c, 556, 'tuplesort_begin_common')("random access disallowed under parallel sort");
  }
  // Memory context surviving tuplesort_reset.  This memory context holds
  // data which is useful to keep while sorting multiple similar batches.
  maincontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("TupleSort main"), 0, 8192, 8388608);
  // Create a working memory context for one sort operation.  The content of
  // this context is deleted by tuplesort_reset.
  sortcontext = AllocSetContextCreateInternal(maincontext, $("TupleSort sort"), 0, 8192, 8388608);
  // Additionally a working memory context for tuples is setup in
  // tuplesort_begin_batch.
  // Make the Tuplesortstate within the per-sortstate context.  This way, we
  // don't need a separate pfree() operation for it at shutdown.
  oldcontext = MemoryContextSwitchTo(maincontext);
  state_ = new Tuplesortstate();
  if (trace_sort) {
    pg_rusage_init(state_.ru_start);
  }
  state_.sortopt = sortopt;
  state_.tuples = true;
  state_.abbrevNext = 10;
  // workMem is forced to be at least 64KB, the current minimum valid value
  // for the work_mem GUC.  This is a defense against parallel sort callers
  // that divide out memory among many workers in a way that leaves each
  // with very little memory.
  state_.allowedMem = Number(BigInt.asIntN(64, BigInt(workMem > 64 ? workMem : 64) * 1024n));
  state_.sortcontext = sortcontext;
  state_.maincontext = maincontext;
  state_.memtupsize = INITIAL_MEMTUPSIZE;
  state_.memtuples = null;
  // After all of the other non-parallel-related state, we setup all of the
  // state needed for each batch.
  tuplesort_begin_batch(state_);
  // Initialize parallel-related state based on coordination information
  // from caller
  if (coordinate === null) {
    // Serial sort
    state_.shared = null;
    state_.worker = -1;
    state_.nParticipants = -1;
  } else if (coordinate.isWorker) {
    // Parallel worker produces exactly one final run from all input
    state_.shared = coordinate.sharedsort;
    state_.worker = worker_get_identifier(state_);
    state_.nParticipants = -1;
  } else {
    // Parallel leader state only used for final merge
    state_.shared = coordinate.sharedsort;
    state_.worker = -1;
    state_.nParticipants = coordinate.nParticipants;
  }
  MemoryContextSwitchTo(oldcontext);
  return state_;
}

/**
 *   tuplesort_begin_batch
 *
 * Setup, or reset, all state need for processing a new set of tuples with this
 * sort state. Called both from tuplesort_begin_common (the first time sorting
 * with this sort state) and tuplesort_reset (for subsequent usages).
 */
export function tuplesort_begin_batch(state_: Tuplesortstate): void {
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(state_.maincontext);
  // Caller tuple (e.g. IndexTuple) memory context.
  //
  // A dedicated child context used exclusively for caller passed tuples
  // eases memory management.  Resetting at key points reduces
  // fragmentation. Note that the memtuples array of SortTuples is allocated
  // in the parent context, not this context, because there is no need to
  // free memtuples early.  For bounded sorts, tuples may be pfreed in any
  // order, so we use a regular aset.c context so that it can make use of
  // free'd memory.  When the sort is not bounded, we make use of a bump.c
  // context as this keeps allocations more compact with less wastage.
  // Allocations are also slightly more CPU efficient.
  if ((state_.sortopt & 2) === 0) {
    state_.tuplecontext = BumpContextCreate(state_.sortcontext, $("Caller tuples"), 0, 8192, 8388608);
  } else {
    state_.tuplecontext = AllocSetContextCreateInternal(state_.sortcontext, $("Caller tuples"), 0, 8192, 8388608);
  }
  state_.status = TSS_INITIAL;
  state_.bounded = false;
  state_.boundUsed = false;
  state_.availMem = state_.allowedMem;
  state_.tapeset = null;
  state_.memtupcount = 0;
  state_.growmemtuples = true;
  state_.slabAllocatorUsed = false;
  if (state_.memtuples !== null && state_.memtupsize !== INITIAL_MEMTUPSIZE) {
    pfree(state_.memtuples);
    state_.memtuples = null;
    state_.memtupsize = INITIAL_MEMTUPSIZE;
  }
  if (state_.memtuples === null) {
    state_.memtuples = allocObjs(SortTuple, state_.memtupsize);
    state_.availMem -= GetMemoryChunkSpace(state_.memtuples);
  }
  // workMem must be large enough for the minimal memtuples array
  if (state_.availMem < 0 && !state_.slabAllocatorUsed) {
    throw elog(21, $c, 708, 'tuplesort_begin_batch')("insufficient memory allowed for sort");
  }
  state_.currentRun = 0;
  // Tape variables (inputTapes, outputTapes, etc.) will be initialized by
  // inittapes(), if needed.
  state_.result_tape = null; // flag that result tape has not been formed
  MemoryContextSwitchTo(oldcontext);
}

/**
 * tuplesort_set_bound
 *
 * Advise tuplesort that at most the first N result tuples are required.
 *
 * Must be called before inserting any tuples.  (Actually, we could allow it
 * as long as the sort hasn't spilled to disk, but there seems no need for
 * delayed calls at the moment.)
 *
 * This is a hint only. The tuplesort may still return more tuples than
 * requested.  Parallel leader tuplesorts will always ignore the hint.
 */
export function tuplesort_set_bound(state_: Tuplesortstate, bound: bigint): void {
  // Assert we're called before loading any tuples
  // Assert we allow bounded sorts
  // Can't set the bound twice, either
  // Also, this shouldn't be called in a parallel worker
  // Parallel leader allows but ignores hint
  if (state_.shared !== null && state_.worker === -1) {
    return;
  }
  // We want to be able to compute bound * 2, so limit the setting
  if (bound > 1073741823n) {
    return;
  }
  state_.bounded = true;
  state_.bound = Number(BigInt.asIntN(32, bound));
  // Bounded sorts are not an effective target for abbreviated key
  // optimization.  Disable by setting state to be consistent with no
  // abbreviation support.
  state_.sortKeys.abbrev_converter = null;
  if (state_.sortKeys.abbrev_full_comparator) {
    state_.sortKeys.comparator = state_.sortKeys.abbrev_full_comparator;
  }
  // Not strictly necessary, but be tidy
  state_.sortKeys.abbrev_abort = null;
  state_.sortKeys.abbrev_full_comparator = null;
}

/**
 * tuplesort_used_bound
 *
 * Allow callers to find out if the sort state was able to use a bound.
 */
export function tuplesort_used_bound(state_: Tuplesortstate): boolean {
  return state_.boundUsed;
}

/**
 * tuplesort_free
 *
 * Internal routine for freeing resources of tuplesort.
 */
export function tuplesort_free(state_: Tuplesortstate): void {
  // context swap probably not needed, but let's be safe
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(state_.sortcontext);
  let spaceUsed: bigint = 0n;
  if (state_.tapeset) {
    spaceUsed = LogicalTapeSetBlocks(state_.tapeset);
  } else {
    spaceUsed = BigInt.asIntN(64, BigInt.asIntN(64, BigInt(state_.allowedMem) - BigInt(state_.availMem)) + 1023n) / 1024n;
  }
  // Delete temporary "tape" files, if any.
  //
  // We don't bother to destroy the individual tapes here. They will go away
  // with the sortcontext.  (In TSS_FINALMERGE state, we have closed
  // finished tapes already.)
  if (state_.tapeset) {
    LogicalTapeSetClose(state_.tapeset);
  }
  if (trace_sort) {
    if (state_.tapeset) {
      elog(15, $c, 818, 'tuplesort_free')?.("%s of worker %d ended, %ld disk blocks used: %s", state_.shared === null ? $("external sort") : $("parallel external sort"), state_.worker, spaceUsed, pg_rusage_show(state_.ru_start));
    } else {
      elog(15, $c, 822, 'tuplesort_free')?.("%s of worker %d ended, %ld KB used: %s", state_.shared === null ? $("internal sort") : $("unperformed parallel sort"), state_.worker, spaceUsed, pg_rusage_show(state_.ru_start));
    }
  }
  state_.freestate ? state_.freestate(state_) : 0;
  MemoryContextSwitchTo(oldcontext);
  // Free the per-sort memory context, thereby releasing all working memory.
  MemoryContextReset(state_.sortcontext);
}

/**
 * tuplesort_end
 *
 * Release resources and clean up.
 *
 * NOTE: after calling this, any pointers returned by tuplesort_getXXX are
 * pointing to garbage.  Be careful not to attempt to use or free such
 * pointers afterwards!
 */
export function tuplesort_end(state_: Tuplesortstate): void {
  tuplesort_free(state_);
  // Free the main memory context, including the Tuplesortstate struct
  // itself.
  MemoryContextDelete(state_.maincontext);
}

/**
 * tuplesort_updatemax
 *
 * Update maximum resource usage statistics.
 */
export function tuplesort_updatemax(state_: Tuplesortstate): void {
  let spaceUsed: bigint = 0n;
  let isSpaceDisk: boolean = false;
  // Note: it might seem we should provide both memory and disk usage for a
  // disk-based sort.  However, the current code doesn't track memory space
  // accurately once we have begun to return tuples to the caller (since we
  // don't account for pfree's the caller is expected to do), so we cannot
  // rely on availMem in a disk sort.  This does not seem worth the overhead
  // to fix.  Is it worth creating an API for the memory context code to
  // tell us how much is actually used in sortcontext?
  if (state_.tapeset) {
    isSpaceDisk = true;
    spaceUsed = BigInt.asIntN(64, LogicalTapeSetBlocks(state_.tapeset) * 8192n);
  } else {
    isSpaceDisk = false;
    spaceUsed = BigInt.asIntN(64, BigInt(state_.allowedMem) - BigInt(state_.availMem));
  }
  // Sort evicts data to the disk when it wasn't able to fit that data into
  // main memory.  This is why we assume space used on the disk to be more
  // important for tracking resource usage than space used in memory. Note
  // that the amount of space occupied by some tupleset on the disk might be
  // less than amount of space occupied by the same tupleset in memory due
  // to more compact representation.
  if (isSpaceDisk && !state_.isMaxSpaceDisk || isSpaceDisk === state_.isMaxSpaceDisk && spaceUsed > BigInt(state_.maxSpace)) {
    state_.maxSpace = Number(spaceUsed);
    state_.isMaxSpaceDisk = isSpaceDisk;
    state_.maxSpaceStatus = state_.status;
  }
}

/**
 * tuplesort_reset
 *
 * Reset the tuplesort.  Reset all the data in the tuplesort, but leave the
 * meta-information in.  After tuplesort_reset, tuplesort is ready to start
 * a new sort.  This allows avoiding recreation of tuple sort states (and
 * save resources) when sorting multiple small batches.
 */
export function tuplesort_reset(state_: Tuplesortstate): void {
  tuplesort_updatemax(state_);
  tuplesort_free(state_);
  // After we've freed up per-batch memory, re-setup all of the state common
  // to both the first batch and any subsequent batch.
  tuplesort_begin_batch(state_);
  state_.lastReturnedTuple = null;
  state_.slabMemoryBegin = null;
  state_.slabMemoryEnd = null;
  state_.slabFreeHead = null;
}

/**
 * Grow the memtuples[] array, if possible within our memory constraint.  We
 * must not exceed INT_MAX tuples in memory or the caller-provided memory
 * limit.  Return true if we were able to enlarge the array, false if not.
 *
 * Normally, at each increment we double the size of the array.  When doing
 * that would exceed a limit, we attempt one last, smaller increase (and then
 * clear the growmemtuples flag so we don't try any more).  That allows us to
 * use memory as fully as permitted; sticking to the pure doubling rule could
 * result in almost half going unused.  Because availMem moves around with
 * tuple addition/removal, we need some rule to prevent making repeated small
 * increases in memtupsize, which would just be useless thrashing.  The
 * growmemtuples flag accomplishes that and also prevents useless
 * recalculations in this function.
 */
export function grow_memtuples(state_: Tuplesortstate): boolean {
  let newmemtupsize: number = 0;
  let memtupsize: number = 0;
  let memNowUsed: bigint = 0n;
  noalloc: {
    memtupsize = state_.memtupsize;
    memNowUsed = BigInt.asIntN(64, BigInt(state_.allowedMem) - BigInt(state_.availMem));
    // Forget it if we've already maxed out memtuples, per comment above
    if (!state_.growmemtuples) {
      return false;
    }
    // Select new value of memtupsize
    if (memNowUsed <= BigInt(state_.availMem)) {
      // We've used no more than half of allowedMem; double our usage,
      // clamping at INT_MAX tuples.
      if (memtupsize < Math.trunc(INT_MAX / 2)) {
        newmemtupsize = memtupsize * 2;
      } else {
        newmemtupsize = INT_MAX;
        state_.growmemtuples = false;
      }
    } else {
      // This will be the last increment of memtupsize.  Abandon doubling
      // strategy and instead increase as much as we safely can.
      //
      // To stay within allowedMem, we can't increase memtupsize by more
      // than availMem / sizeof(SortTuple) elements.  In practice, we want
      // to increase it by considerably less, because we need to leave some
      // space for the tuples to which the new array slots will refer.  We
      // assume the new tuples will be about the same size as the tuples
      // we've already seen, and thus we can extrapolate from the space
      // consumption so far to estimate an appropriate new size for the
      // memtuples array.  The optimal value might be higher or lower than
      // this estimate, but it's hard to know that in advance.  We again
      // clamp at INT_MAX tuples.
      //
      // This calculation is safe against enlarging the array so much that
      // LACKMEM becomes true, because the memory currently used includes
      // the present array; thus, there would be enough allowedMem for the
      // new array elements even if no other memory were currently used.
      //
      // We do the arithmetic in float8, because otherwise the product of
      // memtupsize and allowedMem could overflow.  Any inaccuracy in the
      // result should be insignificant; but even if we computed a
      // completely insane result, the checks below will prevent anything
      // really bad from happening.
      let grow_ratio: number = 0;
      grow_ratio = state_.allowedMem / Number(memNowUsed);
      if (memtupsize * grow_ratio < INT_MAX) {
        newmemtupsize = Math.trunc(memtupsize * grow_ratio);
      } else {
        newmemtupsize = INT_MAX;
      }
      // We won't make any further enlargement attempts
      state_.growmemtuples = false;
    }
    // Must enlarge array by at least one element, else report failure
    if (newmemtupsize <= memtupsize) {
      break noalloc;
    }
    // On a 32-bit machine, allowedMem could exceed MaxAllocHugeSize.  Clamp
    // to ensure our request won't be rejected.  Note that we can easily
    // exhaust address space before facing this outcome.  (This is presently
    // impossible due to guc.c's MAX_KILOBYTES limitation on work_mem, but
    // don't rely on that at this distance.)
    if (newmemtupsize >= 384307168202282325) {
      newmemtupsize = 1431655765;
      state_.growmemtuples = false; // can't grow any more
    }
    // We need to be sure that we do not cause LACKMEM to become true, else
    // the space management algorithm will go nuts.  The code above should
    // never generate a dangerous request, but to be safe, check explicitly
    // that the array growth fits within availMem.  (We could still cause
    // LACKMEM if the memory chunk overhead associated with the memtuples
    // array were to increase.  That shouldn't happen because we chose the
    // initial array size large enough to ensure that palloc will be treating
    // both old and new arrays as separate chunks.  But we'll check LACKMEM
    // explicitly below just in case.)
    if (state_.availMem < ((newmemtupsize - memtupsize) * SortTuple.$size)) {
      break noalloc;
    }
    // OK, do it
    state_.availMem += GetMemoryChunkSpace(state_.memtuples);
    state_.memtupsize = newmemtupsize;
    state_.memtuples = reallocOf(state_.memtuples, SortTuple, state_.memtupsize * SortTuple.$size);
    state_.availMem -= GetMemoryChunkSpace(state_.memtuples);
    if (state_.availMem < 0 && !state_.slabAllocatorUsed) {
      throw elog(21, $c, 1053, 'grow_memtuples')("unexpected out-of-memory situation in tuplesort");
    }
    return true;
  }
  // If for any reason we didn't realloc, shut off future attempts
  state_.growmemtuples = false;
  return false;
}

/** Shared code for tuple and datum cases. */
export function tuplesort_puttuple_common(state_: Tuplesortstate, tuple: SortTuple, useAbbrev: boolean, tuplen: number): void {
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(state_.sortcontext);
  // account for the memory used for this tuple
  state_.availMem -= tuplen;
  state_.tupleMem += tuplen;
  if (!useAbbrev) {
    // Leave ordinary Datum representation, or NULL value.  If there is a
    // converter it won't expect NULL values, and cost model is not
    // required to account for NULL, so in that case we avoid calling
    // converter and just set datum1 to zeroed representation (to be
    // consistent, and to support cheap inequality tests for NULL
    // abbreviated keys).
  } else if (!consider_abort_common(state_)) {
    // Store abbreviated key representation
    tuple.datum1 = state_.sortKeys.abbrev_converter(tuple.datum1, state_.sortKeys);
  } else {
    // Set state to be consistent with never trying abbreviation.
    //
    // Alter datum1 representation in already-copied tuples, so as to
    // ensure a consistent representation (current tuple was just
    // handled).  It does not matter if some dumped tuples are already
    // sorted on tape, since serialized tuples lack abbreviated keys
    // (TSS_BUILDRUNS state prevents control reaching here in any case).
    state_.removeabbrev(state_, state_.memtuples, state_.memtupcount);
  }
  switch (state_.status) {
    case TSS_INITIAL:
      // Save the tuple into the unsorted array.  First, grow the array
      // as needed.  Note that we try to grow the array when there is
      // still one free slot remaining --- if we fail, there'll still be
      // room to store the incoming tuple, and then we'll switch to
      // tape-based operation.
      if (state_.memtupcount >= state_.memtupsize - 1) {
        grow_memtuples(state_);
      }
      SortTuple.at(state_.memtuples, state_.memtupcount++).$set(tuple);
      // Check if it's time to switch over to a bounded heapsort. We do
      // so if the input tuple count exceeds twice the desired tuple
      // count (this is a heuristic for where heapsort becomes cheaper
      // than a quicksort), or if we've just filled workMem and have
      // enough tuples to meet the bound.
      //
      // Note that once we enter TSS_BOUNDED state we will always try to
      // complete the sort that way.  In the worst case, if later input
      // tuples are larger than earlier ones, this might cause us to
      // exceed workMem significantly.
      if (state_.bounded && (state_.memtupcount > state_.bound * 2 || state_.memtupcount > state_.bound && (state_.availMem < 0 && !state_.slabAllocatorUsed))) {
        if (trace_sort) {
          elog(15, $c, 1143, 'tuplesort_puttuple_common')?.("switching to bounded heapsort at %d tuples: %s", state_.memtupcount, pg_rusage_show(state_.ru_start));
        }
        make_bounded_heap(state_);
        MemoryContextSwitchTo(oldcontext);
        return;
      }
      // Done if we still fit in available memory and have array slots.
      if (state_.memtupcount < state_.memtupsize && !(state_.availMem < 0 && !state_.slabAllocatorUsed)) {
        MemoryContextSwitchTo(oldcontext);
        return;
      }
      // Nope; time to switch to tape-based operation.
      inittapes(state_, true);
      // Dump all tuples.
      dumptuples(state_, false);
      break;
    case TSS_BOUNDED:
      // We don't want to grow the array here, so check whether the new
      // tuple can be discarded before putting it in.  This should be a
      // good speed optimization, too, since when there are many more
      // input tuples than the bound, most input tuples can be discarded
      // with just this one comparison.  Note that because we currently
      // have the sort direction reversed, we must check for <= not >=.
      if (state_.comparetup(tuple, state_.memtuples, state_) <= 0) {
        // new tuple <= top of the heap, so we can discard it
        free_sort_tuple(state_, tuple);
        CHECK_FOR_INTERRUPTS();
      } else {
        // discard top of heap, replacing it with the new tuple
        free_sort_tuple(state_, state_.memtuples);
        tuplesort_heap_replace_top(state_, tuple);
      }
      break;
    case TSS_BUILDRUNS:
      // Save the tuple into the unsorted array (there must be space)
      SortTuple.at(state_.memtuples, state_.memtupcount++).$set(tuple);
      // If we are over the memory limit, dump all tuples.
      dumptuples(state_, false);
      break;
    default:
      throw elog(21, $c, 1209, 'tuplesort_puttuple_common')("invalid tuplesort state");
      break;
  }
  MemoryContextSwitchTo(oldcontext);
}

export function consider_abort_common(state_: Tuplesortstate): boolean {
  // Check effectiveness of abbreviation optimization.  Consider aborting
  // when still within memory limit.
  if (state_.status === TSS_INITIAL && state_.memtupcount >= state_.abbrevNext) {
    state_.abbrevNext = Number(BigInt.asIntN(64, BigInt(state_.abbrevNext) * 2n));
    // Check opclass-supplied abbreviation abort routine.  It may indicate
    // that abbreviation should not proceed.
    if (!state_.sortKeys.abbrev_abort(state_.memtupcount, state_.sortKeys)) {
      return false;
    }
    // Finally, restore authoritative comparator, and indicate that
    // abbreviation is not in play by setting abbrev_converter to NULL
    state_.sortKeys.comparator = state_.sortKeys.abbrev_full_comparator;
    state_.sortKeys.abbrev_converter = null;
    // Not strictly necessary, but be tidy
    state_.sortKeys.abbrev_abort = null;
    state_.sortKeys.abbrev_full_comparator = null;
    // Give up - expect original pass-by-value representation
    return true;
  }
  return false;
}

/** All tuples have been provided; finish the sort. */
export function tuplesort_performsort(state_: Tuplesortstate): void {
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(state_.sortcontext);
  if (trace_sort) {
    elog(15, $c, 1265, 'tuplesort_performsort')?.("performsort of worker %d starting: %s", state_.worker, pg_rusage_show(state_.ru_start));
  }
  switch (state_.status) {
    case TSS_INITIAL:
      // We were able to accumulate all the tuples within the allowed
      // amount of memory, or leader to take over worker tapes
      if (state_.shared === null) {
        // Sort in memory and we're done
        tuplesort_sort_memtuples(state_);
        state_.status = TSS_SORTEDINMEM;
      } else if (state_.shared !== null && state_.worker !== -1) {
        // Parallel workers must still dump out tuples to tape.  No
        // merge is required to produce single output run, though.
        inittapes(state_, false);
        dumptuples(state_, true);
        worker_nomergeruns(state_);
        state_.status = TSS_SORTEDONTAPE;
      } else {
        // Leader will take over worker tapes and merge worker runs.
        // Note that mergeruns sets the correct state->status.
        leader_takeover_tapes(state_);
        mergeruns(state_);
      }
      state_.current = 0;
      state_.eof_reached = false;
      state_.markpos_block = 0n;
      state_.markpos_offset = 0;
      state_.markpos_eof = false;
      break;
    case TSS_BOUNDED:
      // We were able to accumulate all the tuples required for output
      // in memory, using a heap to eliminate excess tuples.  Now we
      // have to transform the heap to a properly-sorted array. Note
      // that sort_bounded_heap sets the correct state->status.
      sort_bounded_heap(state_);
      state_.current = 0;
      state_.eof_reached = false;
      state_.markpos_offset = 0;
      state_.markpos_eof = false;
      break;
    case TSS_BUILDRUNS:
      // Finish tape-based sort.  First, flush all tuples remaining in
      // memory out to tape; then merge until we have a single remaining
      // run (or, if !randomAccess and !WORKER(), one run per tape).
      // Note that mergeruns sets the correct state->status.
      dumptuples(state_, true);
      mergeruns(state_);
      state_.eof_reached = false;
      state_.markpos_block = 0n;
      state_.markpos_offset = 0;
      state_.markpos_eof = false;
      break;
    default:
      throw elog(21, $c, 1341, 'tuplesort_performsort')("invalid tuplesort state");
      break;
  }
  if (trace_sort) {
    if (state_.status === TSS_FINALMERGE) {
      elog(15, $c, 1348, 'tuplesort_performsort')?.("performsort of worker %d done (except %d-way final merge): %s", state_.worker, state_.nInputTapes, pg_rusage_show(state_.ru_start));
    } else {
      elog(15, $c, 1352, 'tuplesort_performsort')?.("performsort of worker %d done: %s", state_.worker, pg_rusage_show(state_.ru_start));
    }
  }
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Internal routine to fetch the next tuple in either forward or back
 * direction into *stup.  Returns false if no more tuples.
 * Returned tuple belongs to tuplesort memory context, and must not be freed
 * by caller.  Note that fetched tuple is stored in memory that may be
 * recycled by any future fetch.
 */
export function tuplesort_gettuple_common(state_: Tuplesortstate, forward: boolean, stup: SortTuple): boolean {
  let tuplen: number = 0;
  let nmoved: number = 0;
  switch (state_.status) {
    case TSS_SORTEDINMEM:
      if (forward) {
        if (state_.current < state_.memtupcount) {
          stup.$set(SortTuple.at(state_.memtuples, state_.current++));
          return true;
        }
        state_.eof_reached = true;
        // Complain if caller tries to retrieve more tuples than
        // originally asked for in a bounded sort.  This is because
        // returning EOF here might be the wrong thing.
        if (state_.bounded && state_.current >= state_.bound) {
          throw elog(21, $c, 1395, 'tuplesort_gettuple_common')("retrieved too many tuples in a bounded sort");
        }
        return false;
      } else {
        if (state_.current <= 0) {
          return false;
        }
        // if all tuples are fetched already then we return last
        // tuple, else - tuple before last returned.
        if (state_.eof_reached) {
          state_.eof_reached = false;
        } else {
          state_.current--; // last returned tuple
          if (state_.current <= 0) {
            return false;
          }
        }
        stup.$set(SortTuple.at(state_.memtuples, state_.current - 1));
        return true;
      }
      break;
    case TSS_SORTEDONTAPE:
      // The slot that held the tuple that we returned in previous
      // gettuple call can now be reused.
      if (state_.lastReturnedTuple) {
        {
          const buf: SlabSlot = SlabSlot.of(state_.lastReturnedTuple);
          if (liesWithin(buf, state_.slabMemoryBegin, state_.slabMemoryEnd)) {
            buf.nextfree = state_.slabFreeHead;
            state_.slabFreeHead = buf;
          } else {
            pfree(buf);
          }
        }
        state_.lastReturnedTuple = null;
      }
      if (forward) {
        if (state_.eof_reached) {
          return false;
        }
        if ((tuplen = getlen(state_.result_tape, true)) !== 0) {
          state_.readtup(state_, stup, state_.result_tape, tuplen);
          // Remember the tuple we return, so that we can recycle
          // its memory on next call.  (This can be NULL, in the
          // !state->tuples case).
          state_.lastReturnedTuple = stup.tuple;
          return true;
        } else {
          state_.eof_reached = true;
          return false;
        }
      }
      // Backward.
      //
      // if all tuples are fetched already then we return last tuple,
      // else - tuple before last returned.
      if (state_.eof_reached) {
        // Seek position is pointing just past the zero tuplen at the
        // end of file; back up to fetch last tuple's ending length
        // word.  If seek fails we must have a completely empty file.
        nmoved = LogicalTapeBackspace(state_.result_tape, 8);
        if (nmoved === 0) {
          return false;
        } else if (nmoved !== 8) {
          throw elog(21, $c, 1478, 'tuplesort_gettuple_common')("unexpected tape position");
        }
        state_.eof_reached = false;
      } else {
        // Back up and fetch previously-returned tuple's ending length
        // word.  If seek fails, assume we are at start of file.
        nmoved = LogicalTapeBackspace(state_.result_tape, 4);
        if (nmoved === 0) {
          return false;
        } else if (nmoved !== 4) {
          throw elog(21, $c, 1492, 'tuplesort_gettuple_common')("unexpected tape position");
        }
        tuplen = getlen(state_.result_tape, false);
        // Back up to get ending length word of tuple before it.
        nmoved = LogicalTapeBackspace(state_.result_tape, tuplen + 8);
        if (nmoved === tuplen + 4) {
          // We backed up over the previous tuple, but there was no
          // ending length word before it.  That means that the prev
          // tuple is the first tuple in the file.  It is now the
          // next to read in forward direction (not obviously right,
          // but that is what in-memory case does).
          return false;
        } else if (nmoved !== tuplen + 8) {
          throw elog(21, $c, 1512, 'tuplesort_gettuple_common')("bogus tuple length in backward scan");
        }
      }
      tuplen = getlen(state_.result_tape, false);
      // Now we have the length of the prior tuple, back up and read it.
      // Note: READTUP expects we are positioned after the initial
      // length word of the tuple, so back up to that point.
      nmoved = LogicalTapeBackspace(state_.result_tape, tuplen);
      if (nmoved !== tuplen) {
        throw elog(21, $c, 1525, 'tuplesort_gettuple_common')("bogus tuple length in backward scan");
      }
      state_.readtup(state_, stup, state_.result_tape, tuplen);
      // Remember the tuple we return, so that we can recycle its memory
      // on next call. (This can be NULL, in the Datum case).
      state_.lastReturnedTuple = stup.tuple;
      return true;
    case TSS_FINALMERGE:
      // We are managing memory ourselves, with the slab allocator.
      // The slab slot holding the tuple that we returned in previous
      // gettuple call can now be reused.
      if (state_.lastReturnedTuple) {
        {
          const buf: SlabSlot = SlabSlot.of(state_.lastReturnedTuple);
          if (liesWithin(buf, state_.slabMemoryBegin, state_.slabMemoryEnd)) {
            buf.nextfree = state_.slabFreeHead;
            state_.slabFreeHead = buf;
          } else {
            pfree(buf);
          }
        }
        state_.lastReturnedTuple = null;
      }
      // This code should match the inner loop of mergeonerun().
      if (state_.memtupcount > 0) {
        const srcTapeIndex: number = state_.memtuples.srctape;
        const srcTape: LogicalTape = state_.inputTapes[srcTapeIndex];
        stup.$set(state_.memtuples);
        // Remember the tuple we return, so that we can recycle its
        // memory on next call. (This can be NULL, in the Datum case).
        state_.lastReturnedTuple = stup.tuple;
        const newtup = new SortTuple();
        // Pull next tuple from tape, and replace the returned tuple
        // at top of the heap with it.
        if (!mergereadnext(state_, srcTape, newtup)) {
          // If no more data, we've reached end of run on this tape.
          // Remove the top node from the heap.
          tuplesort_heap_delete_top(state_);
          state_.nInputRuns--;
          // Close the tape.  It'd go away at the end of the sort
          // anyway, but better to release the memory early.
          LogicalTapeClose(srcTape);
          return true;
        }
        newtup.srctape = srcTapeIndex;
        tuplesort_heap_replace_top(state_, newtup);
        return true;
      }
      return false;
    default:
      throw elog(21, $c, 1595, 'tuplesort_gettuple_common')("invalid tuplesort state");
      return false; // keep compiler quiet
  }
}

/**
 * Advance over N tuples in either forward or back direction,
 * without returning any data.  N==0 is a no-op.
 * Returns true if successful, false if ran out of tuples.
 */
export function tuplesort_skiptuples(state_: Tuplesortstate, ntuples: bigint, forward: boolean): boolean {
  let oldcontext: MemoryContextData = null;
  // We don't actually support backwards skip yet, because no callers need
  // it.  The API is designed to allow for that later, though.
  switch (state_.status) {
    case TSS_SORTEDINMEM:
      if (BigInt(state_.memtupcount - state_.current) >= ntuples) {
        state_.current = Number(BigInt.asIntN(32, BigInt.asIntN(64, BigInt(state_.current) + ntuples)));
        return true;
      }
      state_.current = state_.memtupcount;
      state_.eof_reached = true;
      // Complain if caller tries to retrieve more tuples than
      // originally asked for in a bounded sort.  This is because
      // returning EOF here might be the wrong thing.
      if (state_.bounded && state_.current >= state_.bound) {
        throw elog(21, $c, 1636, 'tuplesort_skiptuples')("retrieved too many tuples in a bounded sort");
      }
      return false;
    case TSS_SORTEDONTAPE:
    case TSS_FINALMERGE:
      // We could probably optimize these cases better, but for now it's
      // not worth the trouble.
      oldcontext = MemoryContextSwitchTo(state_.sortcontext);
      while (ntuples-- > 0n) {
        const stup = new SortTuple();
        if (!tuplesort_gettuple_common(state_, forward, stup)) {
          MemoryContextSwitchTo(oldcontext);
          return false;
        }
        CHECK_FOR_INTERRUPTS();
      }
      MemoryContextSwitchTo(oldcontext);
      return true;
    default:
      throw elog(21, $c, 1663, 'tuplesort_skiptuples')("invalid tuplesort state");
      return false; // keep compiler quiet
  }
}

/**
 * tuplesort_merge_order - report merge order we'll use for given memory
 * (note: "merge order" just means the number of input tapes in the merge).
 *
 * This is exported for use by the planner.  allowedMem is in bytes.
 */
export function tuplesort_merge_order(allowedMem: bigint): number {
  let mOrder: number = 0;
  // In the merge phase, we need buffer space for each input and output tape.
  // Each pass in the balanced merge algorithm reads from M input tapes, and
  // writes to N output tapes.  Each tape consumes TAPE_BUFFER_OVERHEAD bytes
  // of memory.  In addition to that, we want MERGE_BUFFER_SIZE workspace per
  // input tape.
  //
  // totalMem = M * (TAPE_BUFFER_OVERHEAD + MERGE_BUFFER_SIZE) +
  //            N * TAPE_BUFFER_OVERHEAD
  //
  // Except for the last and next-to-last merge passes, where there can be
  // fewer tapes left to process, M = N.  We choose M so that we have the
  // desired amount of memory available for the input buffers
  // (TAPE_BUFFER_OVERHEAD + MERGE_BUFFER_SIZE), given the total memory
  // available for the tape buffers (allowedMem).
  //
  // Note: you might be thinking we need to account for the memtuples[]
  // array in this calculation, but we effectively treat that as part of the
  // MERGE_BUFFER_SIZE workspace.
  mOrder = Number(BigInt.asIntN(32, allowedMem / 278528n));
  // Even in minimum memory, use at least a MINORDER merge.  On the other
  // hand, even when we have lots of memory, do not use more than a MAXORDER
  // merge.  Tapes are pretty cheap, but they're not entirely free.  Each
  // additional tape reduces the amount of memory available to build runs,
  // which in turn can cause the same sort to need more runs, which makes
  // merging slower even if it can still be done in a single pass.  Also,
  // high order merges are quite slow due to CPU cache effects; it can be
  // faster to pay the I/O cost of a multi-pass merge than to perform a
  // single merge pass across many hundreds of tapes.
  mOrder = mOrder > 6 ? mOrder : 6;
  mOrder = mOrder < 500 ? mOrder : 500;
  return mOrder;
}

/**
 * Helper function to calculate how much memory to allocate for the read buffer
 * of each input tape in a merge pass.
 *
 * 'avail_mem' is the amount of memory available for the buffers of all the
 *   tapes, both input and output.
 * 'nInputTapes' and 'nInputRuns' are the number of input tapes and runs.
 * 'maxOutputTapes' is the max. number of output tapes we should produce.
 */
export function merge_read_buffer_size(avail_mem: bigint, nInputTapes: number, nInputRuns: number, maxOutputTapes: number): bigint {
  let nOutputRuns: number = 0;
  let nOutputTapes: number = 0;
  // How many output tapes will we produce in this pass?
  //
  // This is nInputRuns / nInputTapes, rounded up.
  nOutputRuns = Math.trunc((nInputRuns + nInputTapes - 1) / nInputTapes);
  nOutputTapes = nOutputRuns < maxOutputTapes ? nOutputRuns : maxOutputTapes;
  // Each output tape consumes TAPE_BUFFER_OVERHEAD bytes of memory.  All
  // remaining memory is divided evenly between the input tapes.
  //
  // This also follows from the formula in tuplesort_merge_order, but here
  // we derive the input buffer size from the amount of memory available,
  // and M and N.
  return BigInt.asIntN(64, avail_mem - BigInt(8192 * nOutputTapes)) / BigInt(nInputTapes) > 0n ? BigInt.asIntN(64, avail_mem - BigInt(8192 * nOutputTapes)) / BigInt(nInputTapes) : 0n;
}

/**
 * inittapes - initialize for tape sorting.
 *
 * This is called only if we have found we won't sort in memory.
 */
export function inittapes(state_: Tuplesortstate, mergeruns: boolean): void {
  if (mergeruns) {
    // Compute number of input tapes to use when merging
    state_.maxTapes = tuplesort_merge_order(BigInt(state_.allowedMem));
  } else {
    // Workers can sometimes produce single run, output without merge
    state_.maxTapes = MINORDER;
  }
  if (trace_sort) {
    elog(15, $c, 1779, 'inittapes')?.("worker %d switching to external sort with %d tapes: %s", state_.worker, state_.maxTapes, pg_rusage_show(state_.ru_start));
  }
  // Create the tape set
  inittapestate(state_, state_.maxTapes);
  state_.tapeset = LogicalTapeSetCreate(false, state_.shared ? state_.shared.fileset : null, state_.worker);
  state_.currentRun = 0;
  // Initialize logical tape arrays.
  state_.inputTapes = null;
  state_.nInputTapes = 0;
  state_.nInputRuns = 0;
  state_.outputTapes = newArray(state_.maxTapes, null);
  state_.nOutputTapes = 0;
  state_.nOutputRuns = 0;
  state_.status = TSS_BUILDRUNS;
  selectnewtape(state_);
}

/** inittapestate - initialize generic tape management state */
export function inittapestate(state_: Tuplesortstate, maxTapes: number): void {
  let tapeSpace: bigint = 0n;
  // Decrease availMem to reflect the space needed for tape buffers; but
  // don't decrease it to the point that we have no room for tuples. (That
  // case is only likely to occur if sorting pass-by-value Datums; in all
  // other scenarios the memtuples[] array is unlikely to occupy more than
  // half of allowedMem.  In the pass-by-value case it's not important to
  // account for tuple space, so we don't care if LACKMEM becomes
  // inaccurate.)
  tapeSpace = BigInt.asIntN(64, BigInt(maxTapes) * 8192n);
  if (Number(tapeSpace) + GetMemoryChunkSpace(state_.memtuples) < state_.allowedMem) {
    state_.availMem -= Number(tapeSpace);
  }
  // Make sure that the temp file(s) underlying the tape set are created in
  // suitable temp tablespaces.  For parallel sorts, this should have been
  // called already, but it doesn't matter if it is called a second time.
  PrepareTempTablespaces();
}

/**
 * selectnewtape -- select next tape to output to.
 *
 * This is called after finishing a run when we know another run
 * must be started.  This is used both when building the initial
 * runs, and during merge passes.
 */
export function selectnewtape(state_: Tuplesortstate): void {
  // At the beginning of each merge pass, nOutputTapes and nOutputRuns are
  // both zero.  On each call, we create a new output tape to hold the next
  // run, until maxTapes is reached.  After that, we assign new runs to the
  // existing tapes in a round robin fashion.
  if (state_.nOutputTapes < state_.maxTapes) {
    // Create a new tape to hold the next run
    state_.destTape = LogicalTapeCreate(state_.tapeset);
    state_.outputTapes[state_.nOutputTapes] = state_.destTape;
    state_.nOutputTapes++;
    state_.nOutputRuns++;
  } else {
    // We have reached the max number of tapes.  Append to an existing
    // tape.
    state_.destTape = state_.outputTapes[state_.nOutputRuns % state_.nOutputTapes];
    state_.nOutputRuns++;
  }
}

/** Initialize the slab allocation arena, for the given number of slots. */
export function init_slab_allocator(state_: Tuplesortstate, numSlots: number): void {
  let $tmp: Ptr;
  if (numSlots > 0) {
    let p$: Mem = null, p = 0;
    let i: number = 0;
    state_.slabMemoryBegin = palloc(numSlots * SLAB_SLOT_SIZE);
    state_.slabMemoryEnd = state_.slabMemoryBegin.$add(numSlots * SLAB_SLOT_SIZE);
    state_.slabFreeHead = SlabSlot.of(state_.slabMemoryBegin);
    state_.availMem -= numSlots * 1024;
    p$ = memOf($tmp = state_.slabMemoryBegin), p = offOf($tmp);
    for (i = 0; i < numSlots - 1; i++) {
      SlabSlot.of(ptrTo(p$, p)).nextfree = SlabSlot.of(ptrTo(p$, p + SLAB_SLOT_SIZE));
      p += SLAB_SLOT_SIZE;
    }
    SlabSlot.of(ptrTo(p$, p)).nextfree = null;
  } else {
    state_.slabMemoryBegin = state_.slabMemoryEnd = null;
    state_.slabFreeHead = null;
  }
  state_.slabAllocatorUsed = true;
}

/**
 * mergeruns -- merge all the completed initial runs.
 *
 * This implements the Balanced k-Way Merge Algorithm.  All input data has
 * already been written to initial runs on tape (see dumptuples).
 */
export function mergeruns(state_: Tuplesortstate): void {
  let tapenum: number = 0;
  if (state_.sortKeys !== null && state_.sortKeys.abbrev_converter !== null) {
    // If there are multiple runs to be merged, when we go to read back
    // tuples from disk, abbreviated keys will not have been stored, and
    // we don't care to regenerate them.  Disable abbreviation from this
    // point on.
    state_.sortKeys.abbrev_converter = null;
    state_.sortKeys.comparator = state_.sortKeys.abbrev_full_comparator;
    // Not strictly necessary, but be tidy
    state_.sortKeys.abbrev_abort = null;
    state_.sortKeys.abbrev_full_comparator = null;
  }
  // Reset tuple memory.  We've freed all the tuples that we previously
  // allocated.  We will use the slab allocator from now on.
  MemoryContextResetOnly(state_.tuplecontext);
  // We no longer need a large memtuples array.  (We will allocate a smaller
  // one for the heap later.)
  state_.availMem += GetMemoryChunkSpace(state_.memtuples);
  pfree(state_.memtuples);
  state_.memtuples = null;
  // Initialize the slab allocator.  We need one slab slot per input tape,
  // for the tuples in the heap, plus one to hold the tuple last returned
  // from tuplesort_gettuple.  (If we're sorting pass-by-val Datums,
  // however, we don't need to do allocate anything.)
  //
  // In a multi-pass merge, we could shrink this allocation for the last
  // merge pass, if it has fewer tapes than previous passes, but we don't
  // bother.
  //
  // From this point on, we no longer use the USEMEM()/LACKMEM() mechanism
  // to track memory usage of individual tuples.
  if (state_.tuples) {
    init_slab_allocator(state_, state_.nOutputTapes + 1);
  } else {
    init_slab_allocator(state_, 0);
  }
  // Allocate a new 'memtuples' array, for the heap.  It will hold one tuple
  // from each input tape.
  //
  // We could shrink this, too, between passes in a multi-pass merge, but we
  // don't bother.  (The initial input tapes are still in outputTapes.  The
  // number of input tapes will not increase between passes.)
  state_.memtupsize = state_.nOutputTapes;
  state_.memtuples = allocObjs(SortTuple, state_.nOutputTapes);
  state_.availMem -= GetMemoryChunkSpace(state_.memtuples);
  // Use all the remaining memory we have available for tape buffers among
  // all the input tapes.  At the beginning of each merge pass, we will
  // divide this memory between the input and output tapes in the pass.
  state_.tape_buffer_mem = state_.availMem;
  state_.availMem -= state_.tape_buffer_mem;
  if (trace_sort) {
    elog(15, $c, 1990, 'mergeruns')?.("worker %d using %zu KB of memory for tape buffers", state_.worker, Math.trunc(state_.tape_buffer_mem / 1024));
  }
  for (;;) {
    // On the first iteration, or if we have read all the runs from the
    // input tapes in a multi-pass merge, it's time to start a new pass.
    // Rewind all the output tapes, and make them inputs for the next
    // pass.
    if (state_.nInputRuns === 0) {
      let input_buffer_size: bigint = 0n;
      // Close the old, emptied, input tapes
      if (state_.nInputTapes > 0) {
        for (tapenum = 0; tapenum < state_.nInputTapes; tapenum++) {
          LogicalTapeClose(state_.inputTapes[tapenum]);
        }
        pfree(state_.inputTapes);
      }
      // Previous pass's outputs become next pass's inputs.
      state_.inputTapes = state_.outputTapes;
      state_.nInputTapes = state_.nOutputTapes;
      state_.nInputRuns = state_.nOutputRuns;
      // Reset output tape variables.  The actual LogicalTapes will be
      // created as needed, here we only allocate the array to hold
      // them.
      state_.outputTapes = newArray(state_.nInputTapes, null);
      state_.nOutputTapes = 0;
      state_.nOutputRuns = 0;
      // Redistribute the memory allocated for tape buffers, among the
      // new input and output tapes.
      input_buffer_size = merge_read_buffer_size(BigInt(state_.tape_buffer_mem), state_.nInputTapes, state_.nInputRuns, state_.maxTapes);
      if (trace_sort) {
        elog(15, $c, 2037, 'mergeruns')?.("starting merge pass of %d input runs on %d tapes, %ld KB of memory for each input tape: %s", state_.nInputRuns, state_.nInputTapes, input_buffer_size / 1024n, pg_rusage_show(state_.ru_start));
      }
      // Prepare the new input tapes for merge pass.
      for (tapenum = 0; tapenum < state_.nInputTapes; tapenum++) {
        LogicalTapeRewindForRead(state_.inputTapes[tapenum], Number(input_buffer_size));
      }
      // If there's just one run left on each input tape, then only one
      // merge pass remains.  If we don't have to produce a materialized
      // sorted tape, we can stop at this point and do the final merge
      // on-the-fly.
      if ((state_.sortopt & TUPLESORT_RANDOMACCESS) === 0 && state_.nInputRuns <= state_.nInputTapes && !(state_.shared !== null && state_.worker !== -1)) {
        // Tell logtape.c we won't be writing anymore
        LogicalTapeSetForgetFreeSpace(state_.tapeset);
        // Initialize for the final merge pass
        beginmerge(state_);
        state_.status = TSS_FINALMERGE;
        return;
      }
    }
    // Select an output tape
    selectnewtape(state_);
    // Merge one run from each input tape.
    mergeonerun(state_);
    // If the input tapes are empty, and we output only one output run,
    // we're done.  The current output tape contains the final result.
    if (state_.nInputRuns === 0 && state_.nOutputRuns <= 1) {
      break;
    }
  }
  // Done.  The result is on a single run on a single tape.
  state_.result_tape = state_.outputTapes[0];
  if (!(state_.shared !== null && state_.worker !== -1)) {
    LogicalTapeFreeze(state_.result_tape, null);
  } else {
    worker_freeze_result_tape(state_);
  }
  state_.status = TSS_SORTEDONTAPE;
  // Close all the now-empty input tapes, to release their read buffers.
  for (tapenum = 0; tapenum < state_.nInputTapes; tapenum++) {
    LogicalTapeClose(state_.inputTapes[tapenum]);
  }
}

/** Merge one run from each input tape. */
export function mergeonerun(state_: Tuplesortstate): void {
  let srcTapeIndex: number = 0;
  let srcTape: LogicalTape = null;
  // Start the merge by loading one tuple from each active source tape into
  // the heap.
  beginmerge(state_);
  // Execute merge by repeatedly extracting lowest tuple in heap, writing it
  // out, and replacing it with next tuple from same tape (if there is
  // another one).
  while (state_.memtupcount > 0) {
    // write the tuple to destTape
    srcTapeIndex = state_.memtuples.srctape;
    srcTape = state_.inputTapes[srcTapeIndex];
    state_.writetup(state_, state_.destTape, state_.memtuples);
    // recycle the slot of the tuple we just wrote out, for the next read
    if (state_.memtuples.tuple) {
      {
        const buf: SlabSlot = SlabSlot.of(state_.memtuples.tuple);
        if (liesWithin(buf, state_.slabMemoryBegin, state_.slabMemoryEnd)) {
          buf.nextfree = state_.slabFreeHead;
          state_.slabFreeHead = buf;
        } else {
          pfree(buf);
        }
      }
    }
    const stup = new SortTuple();
    // pull next tuple from the tape, and replace the written-out tuple in
    // the heap with it.
    if (mergereadnext(state_, srcTape, stup)) {
      stup.srctape = srcTapeIndex;
      tuplesort_heap_replace_top(state_, stup);
    } else {
      tuplesort_heap_delete_top(state_);
      state_.nInputRuns--;
    }
  }
  // When the heap empties, we're done.  Write an end-of-run marker on the
  // output tape.
  markrunend(state_.destTape);
}

/**
 * beginmerge - initialize for a merge pass
 *
 * Fill the merge heap with the first tuple from each input tape.
 */
export function beginmerge(state_: Tuplesortstate): void {
  let activeTapes: number = 0;
  let srcTapeIndex: number = 0;
  // Heap should be empty here
  activeTapes = state_.nInputTapes < state_.nInputRuns ? state_.nInputTapes : state_.nInputRuns;
  for (srcTapeIndex = 0; srcTapeIndex < activeTapes; srcTapeIndex++) {
    const tup = new SortTuple();
    if (mergereadnext(state_, state_.inputTapes[srcTapeIndex], tup)) {
      tup.srctape = srcTapeIndex;
      tuplesort_heap_insert(state_, tup);
    }
  }
}

/**
 * mergereadnext - read next tuple from one merge input tape
 *
 * Returns false on EOF.
 */
export function mergereadnext(state_: Tuplesortstate, srcTape: LogicalTape, stup: SortTuple): boolean {
  let tuplen: number = 0;
  // read next tuple, if any
  if ((tuplen = getlen(srcTape, true)) === 0) {
    return false;
  }
  state_.readtup(state_, stup, srcTape, tuplen);
  return true;
}

/**
 * dumptuples - remove tuples from memtuples and write initial run to tape
 *
 * When alltuples = true, dump everything currently in memory.  (This case is
 * only used at end of input data.)
 */
export function dumptuples(state_: Tuplesortstate, alltuples: boolean): void {
  let memtupwrite: number = 0;
  let i: number = 0;
  // Nothing to do if we still fit in available memory and have array slots,
  // unless this is the final call during initial run generation.
  if (state_.memtupcount < state_.memtupsize && !(state_.availMem < 0 && !state_.slabAllocatorUsed) && !alltuples) {
    return;
  }
  // Final call might require no sorting, in rare cases where we just so
  // happen to have previously LACKMEM()'d at the point where exactly all
  // remaining tuples are loaded into memory, just before input was
  // exhausted.  In general, short final runs are quite possible, but avoid
  // creating a completely empty run.  In a worker, though, we must produce
  // at least one tape, even if it's empty.
  if (state_.memtupcount === 0 && state_.currentRun > 0) {
    return;
  }
  // It seems unlikely that this limit will ever be exceeded, but take no
  // chances
  if (state_.currentRun === INT_MAX) {
    throw ereport(21, $c, 2235, 'dumptuples')(errcode(261), errmsg("cannot have more than %d runs for an external sort", 2147483647));
  }
  if (state_.currentRun > 0) {
    selectnewtape(state_);
  }
  state_.currentRun++;
  if (trace_sort) {
    elog(15, $c, 2246, 'dumptuples')?.("worker %d starting quicksort of run %d: %s", state_.worker, state_.currentRun, pg_rusage_show(state_.ru_start));
  }
  // Sort all tuples accumulated within the allowed amount of memory for
  // this run.
  tuplesort_sort_memtuples(state_);
  if (trace_sort) {
    elog(15, $c, 2257, 'dumptuples')?.("worker %d finished quicksort of run %d: %s", state_.worker, state_.currentRun, pg_rusage_show(state_.ru_start));
  }
  memtupwrite = state_.memtupcount;
  for (i = 0; i < memtupwrite; i++) {
    const stup: SortTuple = SortTuple.at(state_.memtuples, i);
    state_.writetup(state_, state_.destTape, stup);
  }
  state_.memtupcount = 0;
  // Reset tuple memory.  We've freed all of the tuples that we previously
  // allocated.  It's important to avoid fragmentation when there is a stark
  // change in the sizes of incoming tuples.  In bounded sorts,
  // fragmentation due to AllocSetFree's bucketing by size class might be
  // particularly bad if this step wasn't taken.
  MemoryContextReset(state_.tuplecontext);
  // Now update the memory accounting to subtract the memory used by the
  // tuple.
  state_.availMem += state_.tupleMem;
  state_.tupleMem = 0;
  markrunend(state_.destTape);
  if (trace_sort) {
    elog(15, $c, 2290, 'dumptuples')?.("worker %d finished writing run %d to tape %d: %s", state_.worker, state_.currentRun, (state_.currentRun - 1) % state_.nOutputTapes + 1, pg_rusage_show(state_.ru_start));
  }
}

/** tuplesort_rescan    - rewind and replay the scan */
export function tuplesort_rescan(state_: Tuplesortstate): void {
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(state_.sortcontext);
  switch (state_.status) {
    case TSS_SORTEDINMEM:
      state_.current = 0;
      state_.eof_reached = false;
      state_.markpos_offset = 0;
      state_.markpos_eof = false;
      break;
    case TSS_SORTEDONTAPE:
      LogicalTapeRewindForRead(state_.result_tape, 0);
      state_.eof_reached = false;
      state_.markpos_block = 0n;
      state_.markpos_offset = 0;
      state_.markpos_eof = false;
      break;
    default:
      throw elog(21, $c, 2321, 'tuplesort_rescan')("invalid tuplesort state");
      break;
  }
  MemoryContextSwitchTo(oldcontext);
}

/** tuplesort_markpos  - saves current position in the merged sort file */
export function tuplesort_markpos(state_: Tuplesortstate): void {
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(state_.sortcontext);
  switch (state_.status) {
    case TSS_SORTEDINMEM:
      state_.markpos_offset = state_.current;
      state_.markpos_eof = state_.eof_reached;
      break;
    case TSS_SORTEDONTAPE:
      LogicalTapeTell(state_.result_tape, state_.markpos_block$, state_.markpos_offset$);
      state_.markpos_eof = state_.eof_reached;
      break;
    default:
      throw elog(21, $c, 2351, 'tuplesort_markpos')("invalid tuplesort state");
      break;
  }
  MemoryContextSwitchTo(oldcontext);
}

/**
 * tuplesort_restorepos - restores current position in merged sort file to
 *             last saved position
 */
export function tuplesort_restorepos(state_: Tuplesortstate): void {
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(state_.sortcontext);
  switch (state_.status) {
    case TSS_SORTEDINMEM:
      state_.current = state_.markpos_offset;
      state_.eof_reached = state_.markpos_eof;
      break;
    case TSS_SORTEDONTAPE:
      LogicalTapeSeek(state_.result_tape, state_.markpos_block, state_.markpos_offset);
      state_.eof_reached = state_.markpos_eof;
      break;
    default:
      throw elog(21, $c, 2382, 'tuplesort_restorepos')("invalid tuplesort state");
      break;
  }
  MemoryContextSwitchTo(oldcontext);
}

/**
 * tuplesort_get_stats - extract summary statistics
 *
 * This can be called after tuplesort_performsort() finishes to obtain
 * printable summary information about how the sort was performed.
 */
export function tuplesort_get_stats(state_: Tuplesortstate, stats: TuplesortInstrumentation): void {
  // Note: it might seem we should provide both memory and disk usage for a
  // disk-based sort.  However, the current code doesn't track memory space
  // accurately once we have begun to return tuples to the caller (since we
  // don't account for pfree's the caller is expected to do), so we cannot
  // rely on availMem in a disk sort.  This does not seem worth the overhead
  // to fix.  Is it worth creating an API for the memory context code to
  // tell us how much is actually used in sortcontext?
  tuplesort_updatemax(state_);
  if (state_.isMaxSpaceDisk) {
    stats.spaceType = SORT_SPACE_TYPE_DISK;
  } else {
    stats.spaceType = SORT_SPACE_TYPE_MEMORY;
  }
  stats.spaceUsed = BigInt.asIntN(64, BigInt(state_.maxSpace) + 1023n) / 1024n;
  switch (state_.maxSpaceStatus) {
    case TSS_SORTEDINMEM:
      if (state_.boundUsed) {
        stats.sortMethod = SORT_TYPE_TOP_N_HEAPSORT;
      } else {
        stats.sortMethod = SORT_TYPE_QUICKSORT;
      }
      break;
    case TSS_SORTEDONTAPE:
      stats.sortMethod = SORT_TYPE_EXTERNAL_SORT;
      break;
    case TSS_FINALMERGE:
      stats.sortMethod = SORT_TYPE_EXTERNAL_MERGE;
      break;
    default:
      stats.sortMethod = SORT_TYPE_STILL_IN_PROGRESS;
      break;
  }
}

/** Convert TuplesortMethod to a string. */
export function tuplesort_method_name(m: TuplesortMethod): Ptr {
  switch (m) {
    case SORT_TYPE_STILL_IN_PROGRESS:
      return $("still in progress");
    case SORT_TYPE_TOP_N_HEAPSORT:
      return $("top-N heapsort");
    case SORT_TYPE_QUICKSORT:
      return $("quicksort");
    case SORT_TYPE_EXTERNAL_SORT:
      return $("external sort");
    case SORT_TYPE_EXTERNAL_MERGE:
      return $("external merge");
  }
  return $("unknown");
}

/** Convert TuplesortSpaceType to a string. */
export function tuplesort_space_type_name(t: TuplesortSpaceType): Ptr {
  return t === SORT_SPACE_TYPE_DISK ? $("Disk") : $("Memory");
}

// Heap manipulation routines, per Knuth's Algorithm 5.2.3H.

/**
 * Convert the existing unordered array of SortTuples to a bounded heap,
 * discarding all but the smallest "state->bound" tuples.
 *
 * When working with a bounded heap, we want to keep the largest entry
 * at the root (array entry zero), instead of the smallest as in the normal
 * sort case.  This allows us to discard the largest entry cheaply.
 * Therefore, we temporarily reverse the sort direction.
 */
export function make_bounded_heap(state_: Tuplesortstate): void {
  const tupcount: number = state_.memtupcount;
  let i: number = 0;
  // Reverse sort direction so largest entry will be at root
  reversedirection(state_);
  state_.memtupcount = 0; // make the heap empty
  for (i = 0; i < tupcount; i++) {
    if (state_.memtupcount < state_.bound) {
      // Insert next tuple into heap
      // Must copy source tuple to avoid possible overwrite
      const stup = SortTuple.at(state_.memtuples, i).$clone();
      tuplesort_heap_insert(state_, stup);
    } else {
      // The heap is full.  Replace the largest entry with the new
      // tuple, or just discard it, if it's larger than anything already
      // in the heap.
      if (state_.comparetup(SortTuple.at(state_.memtuples, i), state_.memtuples, state_) <= 0) {
        free_sort_tuple(state_, SortTuple.at(state_.memtuples, i));
        CHECK_FOR_INTERRUPTS();
      } else {
        tuplesort_heap_replace_top(state_, SortTuple.at(state_.memtuples, i));
      }
    }
  }
  state_.status = TSS_BOUNDED;
}

/** Convert the bounded heap to a properly-sorted array */
export function sort_bounded_heap(state_: Tuplesortstate): void {
  const tupcount: number = state_.memtupcount;
  // We can unheapify in place because each delete-top call will remove the
  // largest entry, which we can promptly store in the newly freed slot at
  // the end.  Once we're down to a single-entry heap, we're done.
  while (state_.memtupcount > 1) {
    const stup = state_.memtuples.$clone();
    // this sifts-up the next-largest entry and decreases memtupcount
    tuplesort_heap_delete_top(state_);
    SortTuple.at(state_.memtuples, state_.memtupcount).$set(stup);
  }
  state_.memtupcount = tupcount;
  // Reverse sort direction back to the original state.  This is not
  // actually necessary but seems like a good idea for tidiness.
  reversedirection(state_);
  state_.status = TSS_SORTEDINMEM;
  state_.boundUsed = true;
}

// radix sort routines

/** Retrieve byte from datum, indexed by 'level': 0 for MSB, 7 for LSB */
export function current_byte(key: Datum, level: number): number {
  const shift: number = (7 - level) * BITS_PER_BYTE | 0;
  return (key >> shift & 0xff) & 0xff;
}

/**
 * Normalize datum such that unsigned comparison is order-preserving,
 * taking ASC/DESC into account as well.
 */
export function normalize_datum(orig: Datum, ssup: SortSupportData): Datum {
  let norm_datum1: Datum = 0;
  if (ssup.comparator === ssup_datum_signed_cmp) {
    norm_datum1 = orig + Int64GetDatum(PG_INT64_MAX) + 1;
  } else if (ssup.comparator === ssup_datum_int32_cmp) {
    // First truncate to uint32. Technically, we don't need to do this,
    // but it forces the upper half of the datum to be zero regardless of
    // sign.
    const u32: number = (((DatumGetUInt32(orig) + PG_INT32_MAX) >>> 0) + 1) >>> 0;
    norm_datum1 = UInt32GetDatum(u32);
  } else {
    norm_datum1 = orig;
  }
  if (ssup.ssup_reverse) {
    norm_datum1 = ~norm_datum1;
  }
  return norm_datum1;
}

/**
 * radix_sort_recursive
 *
 * Radix sort by (pass-by-value) datum1, diverting to qsort_tuple()
 * for tiebreaks.
 *
 * This is a modification of ska_byte_sort() from
 * https://github.com/skarupke/ska_sort
 * The original copyright notice follows:
 *
 * Copyright Malte Skarupke 2016.
 * Distributed under the Boost Software License, Version 1.0.
 *
 * Boost Software License - Version 1.0 - August 17th, 2003
 *
 * Permission is hereby granted, free of charge, to any person or organization
 * obtaining a copy of the software and accompanying documentation covered by
 * this license (the "Software") to use, reproduce, display, distribute,
 * execute, and transmit the Software, and to prepare derivative works of the
 * Software, and to permit third-parties to whom the Software is furnished to
 * do so, all subject to the following:
 *
 * The copyright notices in the Software and this entire statement, including
 * the above license grant, this restriction and the following disclaimer,
 * must be included in all copies of the Software, in whole or in part, and
 * all derivative works of the Software, unless such copies or derivative
 * works are solely in the form of machine-executable object code generated by
 * a source language processor.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. IN NO EVENT
 * SHALL THE COPYRIGHT HOLDERS OR ANYONE DISTRIBUTING THE SOFTWARE BE LIABLE
 * FOR ANY DAMAGES OR OTHER LIABILITY, WHETHER IN CONTRACT, TORT OR OTHERWISE,
 * ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
 * DEALINGS IN THE SOFTWARE.
 */
export function radix_sort_recursive(begin: SortTuple, n_elems: number, level: number, state_: Tuplesortstate): void {
  const ssup: SortSupportData = state_.sortKeys;
  const kind = ssup.comparator === ssup_datum_signed_cmp ? 0 : ssup.comparator === ssup_datum_int32_cmp ? 1 : 2;
  const flip = ssup.ssup_reverse ? 0xff : 0;
  const shift = (3 - (level & 3)) * 8, half = level < 4 ? 1 : 0;
  const all: SortTuple[] = (begin as any).$arr ?? [begin], from: number = (begin as any).$idx ?? 0;
  const counts = new Int32Array(256), offsets = new Int32Array(256), ends = new Int32Array(256), remaining: number[] = [];
  const key = sortBytes(kind, begin.datum1), ref0 = key[0], ref1 = key[1];
  let diff0 = 0, diff1 = 0;
  // count number of occurrences of each byte
  for (let i = 0; i < n_elems; i++) {
    const st = all[from + i];
    sortBytes(kind, st.datum1);
    // accumulate bits different from the reference datum
    diff0 |= key[0] ^ ref0;
    diff1 |= key[1] ^ ref1;
    // extract the byte for this level and save it for the permutation step
    counts[(st.curbyte = ((key[half] >>> shift) & 0xff) ^ flip)]++;
    CHECK_FOR_INTERRUPTS();
  }
  // compute partition offsets
  for (let i = 0, total = 0; i < 256; i++) {
    if (counts[i] !== 0) {
      offsets[i] = total;
      total += counts[i];
      remaining.push(i);
    }
    ends[i] = total;
  }
  // Swap tuples to correct partition: go on to the next element right after
  // each swap, and go over the partitions until all but one are done.
  for (let left = remaining.length; left > 1; ) {
    left = remaining.length;
    for (const idx of remaining) {
      for (let i = offsets[idx]; i < ends[idx]; i++) {
        swapTuples(all, from + i, from + offsets[all[from + i].curbyte]++);
        CHECK_FOR_INTERRUPTS();
      }
      // Is this partition sorted?
      if (offsets[idx] === ends[idx]) left--;
    }
  }
  // recurse, past the bytes that are the same in all keys
  let next = level + 1;
  if (remaining.length === 1) next = diff1 !== 0 ? Math.clz32(diff1) >> 3 : diff0 !== 0 ? 4 + (Math.clz32(diff0) >> 3) : 8;
  let start = 0;
  for (const idx of remaining) {
    const num = ends[idx] - start;
    if (num > 1) {
      const first = all[from + start];
      if (next < 8) {
        if (num < QSORT_THRESHOLD) qsort_tuple(first, num, state_.comparetup, state_);
        else radix_sort_recursive(first, num, next, state_);
      } else if (state_.onlyKey === null) {
        // All bytes of the key are done, now the tiebreak comparator.
        qsort_tuple(first, num, state_.comparetup_tiebreak, state_);
      }
    }
    start = ends[idx];
  }
  keepFirst(all, from, begin);
}

/**
 * Entry point for radix_sort_recursive
 *
 * Partition tuples by isnull1, then sort both partitions, using
 * radix sort on the NOT NULL partition if it's large enough.
 */
export function radix_sort_tuple(data: SortTuple, n: number, state_: Tuplesortstate): void {
  const nulls_first: boolean = state_.sortKeys.ssup_nulls_first;
  let null_start: SortTuple = null;
  let not_null_start: SortTuple = null;
  let d1: number = 0;
  let d2: number = 0;
  let null_count: number = 0;
  let not_null_count: number = 0;
  // Find the first NOT NULL if NULLS FIRST, or first NULL if NULLS LAST.
  // This also serves as a quick check for the common case where all tuples
  // are NOT NULL in the first sort key with the default order ASC NULLS
  // LAST.
  while (d1 < n && SortTuple.at(data, d1).isnull1 === nulls_first) {
    d1++;
    CHECK_FOR_INTERRUPTS();
  }
  // If we have more than one tuple left after the quick check, partition
  // the remainder using branchless cyclic permutation, based on
  // https://orlp.net/blog/branchless-lomuto-partitioning/
  if (d1 < n - 1) {
    let i: number = d1;
    let j: number = d1;
    const tmp = SortTuple.at(data, d1).$clone(); // create gap at front
    while (j < n - 1) {
      // gap is at j, move i's element to gap
      SortTuple.at(data, j).$set(SortTuple.at(data, i));
      // advance j to the first unknown element
      j += 1;
      // move the first unknown element back to i
      SortTuple.at(data, i).$set(SortTuple.at(data, j));
      // advance i if this element belongs in the left partition
      i = i + +(SortTuple.at(data, i).isnull1 === nulls_first);
      CHECK_FOR_INTERRUPTS();
    }
    // place gap between left and right partitions
    SortTuple.at(data, j).$set(SortTuple.at(data, i));
    // restore the saved element
    SortTuple.at(data, i).$set(tmp);
    // assign it to the correct partition
    i = i + +(SortTuple.at(data, i).isnull1 === nulls_first);
    // d1 is now the number of elements in the left partition
    d1 = i;
  }
  d2 = n - d1;
  // set pointers and counts for each partition
  if (nulls_first) {
    null_start = data;
    null_count = d1;
    not_null_start = SortTuple.at(data, d1);
    not_null_count = d2;
  } else {
    not_null_start = data;
    not_null_count = d1;
    null_start = SortTuple.at(data, d1);
    null_count = d2;
  }
  for (let st: SortTuple = null_start; ptrOrder(st, SortTuple.at(null_start, null_count)) < 0; st = SortTuple.at(st, 1)) {
  }
  for (let st: SortTuple = not_null_start; ptrOrder(st, SortTuple.at(not_null_start, not_null_count)) < 0; st = SortTuple.at(st, 1)) {
  }
  // Sort the NULL partition using tiebreak comparator, if necessary.
  if (state_.onlyKey === null && null_count > 1) {
    qsort_tuple(null_start, null_count, state_.comparetup_tiebreak, state_);
  }
  // Sort the NOT NULL partition, using radix sort if large enough,
  // otherwise fall back to quicksort.
  if (not_null_count < QSORT_THRESHOLD) {
    qsort_tuple(not_null_start, not_null_count, state_.comparetup, state_);
  } else {
    let presorted: boolean = true;
    for (let st: SortTuple = SortTuple.at(not_null_start, 1); ptrOrder(st, SortTuple.at(not_null_start, not_null_count)) < 0; st = SortTuple.at(st, 1)) {
      if (state_.comparetup(SortTuple.at(st, -1), st, state_) > 0) {
        presorted = false;
        break;
      }
      CHECK_FOR_INTERRUPTS();
    }
    if (presorted) {
      return;
    } else {
      radix_sort_recursive(not_null_start, not_null_count, 0, state_);
    }
  }
}

/** Verify in-memory sort using standard comparator. */
export function verify_memtuples_sorted(state_: Tuplesortstate): void {

}

/**
 * Sort all memtuples using specialized routines.
 *
 * Quicksort or radix sort is used for small in-memory sorts,
 * and external sort runs.
 */
export function tuplesort_sort_memtuples(state_: Tuplesortstate): void {
  if (state_.memtupcount > 1) {
    // Do we have the leading column's value or abbreviation in datum1?
    if (state_.haveDatum1 && state_.sortKeys !== null) {
      const ssup: SortSupportData = state_.sortKeys;
      // Does it compare as an integer?
      if (state_.memtupcount >= QSORT_THRESHOLD && (ssup.comparator === ssup_datum_unsigned_cmp || ssup.comparator === ssup_datum_signed_cmp || ssup.comparator === ssup_datum_int32_cmp)) {
        radix_sort_tuple(state_.memtuples, state_.memtupcount, state_);
        verify_memtuples_sorted(state_);
        return;
      }
    }
    // Can we use the single-key sort function?
    if (state_.onlyKey !== null) {
      qsort_ssup(state_.memtuples, state_.memtupcount, state_.onlyKey);
    } else {
      qsort_tuple(state_.memtuples, state_.memtupcount, state_.comparetup, state_);
    }
  }
}

/**
 * Insert a new tuple into an empty or existing heap, maintaining the
 * heap invariant.  Caller is responsible for ensuring there's room.
 *
 * Note: For some callers, tuple points to a memtuples[] entry above the
 * end of the heap.  This is safe as long as it's not immediately adjacent
 * to the end of the heap (ie, in the [memtupcount] array entry) --- if it
 * is, it might get overwritten before being moved into the heap!
 */
export function tuplesort_heap_insert(state_: Tuplesortstate, tuple: SortTuple): void {
  let memtuples: SortTuple = null;
  let j: number = 0;
  memtuples = state_.memtuples;
  CHECK_FOR_INTERRUPTS();
  // Sift-up the new entry, per Knuth 5.2.3 exercise 16. Note that Knuth is
  // using 1-based array indexes, not 0-based.
  j = state_.memtupcount++;
  while (j > 0) {
    const i: number = j - 1 >> 1;
    if (state_.comparetup(tuple, SortTuple.at(memtuples, i), state_) >= 0) {
      break;
    }
    SortTuple.at(memtuples, j).$set(SortTuple.at(memtuples, i));
    j = i;
  }
  SortTuple.at(memtuples, j).$set(tuple);
}

/**
 * Remove the tuple at state->memtuples[0] from the heap.  Decrement
 * memtupcount, and sift up to maintain the heap invariant.
 *
 * The caller has already free'd the tuple the top node points to,
 * if necessary.
 */
export function tuplesort_heap_delete_top(state_: Tuplesortstate): void {
  const memtuples: SortTuple = state_.memtuples;
  let tuple: SortTuple = null;
  if (--state_.memtupcount <= 0) {
    return;
  }
  // Remove the last tuple in the heap, and re-insert it, by replacing the
  // current top node with it.
  tuple = SortTuple.at(memtuples, state_.memtupcount);
  tuplesort_heap_replace_top(state_, tuple);
}

/**
 * Replace the tuple at state->memtuples[0] with a new tuple.  Sift up to
 * maintain the heap invariant.
 *
 * This corresponds to Knuth's "sift-up" algorithm (Algorithm 5.2.3H,
 * Heapsort, steps H3-H8).
 */
export function tuplesort_heap_replace_top(state_: Tuplesortstate, tuple: SortTuple): void {
  const memtuples: SortTuple = state_.memtuples;
  let i: number = 0;
  let n: number = 0;
  CHECK_FOR_INTERRUPTS();
  // state->memtupcount is "int", but we use "unsigned int" for i, j, n.
  // This prevents overflow in the "2 * i + 1" calculation, since at the top
  // of the loop we must have i < n <= INT_MAX <= UINT_MAX/2.
  n = state_.memtupcount >>> 0;
  i = 0; // i is where the "hole" is
  for (;;) {
    let j: number = ((Math.imul(2, i) >>> 0) + 1) >>> 0;
    if (j >= n) {
      break;
    }
    if ((j + 1) >>> 0 < n && state_.comparetup(SortTuple.at(memtuples, j), SortTuple.at(memtuples, (j + 1) >>> 0), state_) > 0) {
      j = (j + 1) >>> 0;
    }
    if (state_.comparetup(tuple, SortTuple.at(memtuples, j), state_) <= 0) {
      break;
    }
    SortTuple.at(memtuples, i).$set(SortTuple.at(memtuples, j));
    i = j;
  }
  SortTuple.at(memtuples, i).$set(tuple);
}

/**
 * Function to reverse the sort direction from its current state
 *
 * It is not safe to call this when performing hash tuplesorts
 */
export function reversedirection(state_: Tuplesortstate): void {
  let sortKey: SortSupportData = state_.sortKeys;
  let nkey: number = 0;
  for (nkey = 0; nkey < state_.nKeys; nkey++, sortKey = SortSupportData.at(sortKey, 1)) {
    sortKey.ssup_reverse = !sortKey.ssup_reverse;
    sortKey.ssup_nulls_first = !sortKey.ssup_nulls_first;
  }
}

/** Tape interface routines */
export function getlen(tape: LogicalTape, eofOK: boolean): number {
  const len = word(0);
  if (LogicalTapeRead(tape, len, 4) !== 4) {
    throw elog(21, $c, 3173, 'getlen')("unexpected end of tape");
  }
  if (len[0] === 0 && !eofOK) {
    throw elog(21, $c, 3175, 'getlen')("unexpected end of data");
  }
  return len[0];
}

export function markrunend(tape: LogicalTape): void {
  const len = word(0);
  LogicalTapeWrite(tape, len, 4);
}

/**
 * Get memory for tuple from within READTUP() routine.
 *
 * We use next free slot from the slab allocator, or palloc() if the tuple
 * is too large for that.
 */
export function tuplesort_readtup_alloc(state_: Tuplesortstate, tuplen: number): any {
  let buf: SlabSlot = null;
  // We pre-allocate enough slots in the slab arena that we should never run
  // out.
  if (tuplen > SLAB_SLOT_SIZE || state_.slabFreeHead === null) {
    return MemoryContextAlloc(state_.sortcontext, tuplen);
  } else {
    buf = state_.slabFreeHead;
    // Reuse this slot
    state_.slabFreeHead = buf.nextfree;
    return buf;
  }
}

// Parallel sort routines

/**
 * tuplesort_estimate_shared - estimate required shared memory allocation
 *
 * nWorkers is an estimate of the number of workers (it's the number that
 * will be requested).
 */
export function tuplesort_estimate_shared(nWorkers: number): number {
  let tapesSize: number = 0;
  // Make sure that BufFile shared state is MAXALIGN'd
  tapesSize = mul_size(TapeShare.$size, nWorkers);
  tapesSize = alignDown(add_size(tapesSize, 72 /* tapes */) + 7, 8);
  return tapesSize;
}

/**
 * tuplesort_initialize_shared - initialize shared tuplesort state
 *
 * Must be called from leader process before workers are launched, to
 * establish state needed up-front for worker tuplesortstates.  nWorkers
 * should match the argument passed to tuplesort_estimate_shared().
 */
export function tuplesort_initialize_shared(shared: Sharedsort, nWorkers: number, seg: dsm_segment): void {
  let i: number = 0;
  SpinLockInit(refAt(shared, 0, "i32"));
  shared.currentWorker = 0;
  shared.workersFinished = 0;
  SharedFileSetInit(shared.fileset, seg);
  shared.nTapes = nWorkers;
  for (i = 0; i < nWorkers; i++) {
    TapeShare.at(shared.tapes, i).firstblocknumber = 0n;
  }
}

/**
 * tuplesort_attach_shared - attach to shared tuplesort state
 *
 * Must be called by all worker processes.
 */
export function tuplesort_attach_shared(shared: Sharedsort, seg: dsm_segment): void {
  // Attach to SharedFileSet
  SharedFileSetAttach(shared.fileset, seg);
}

/**
 * worker_get_identifier - Assign and return ordinal identifier for worker
 *
 * The order in which these are assigned is not well defined, and should not
 * matter; worker numbers across parallel sort participants need only be
 * distinct and gapless.  logtape.c requires this.
 *
 * Note that the identifiers assigned from here have no relation to
 * ParallelWorkerNumber number, to avoid making any assumption about
 * caller's requirements.  However, we do follow the ParallelWorkerNumber
 * convention of representing a non-worker with worker number -1.  This
 * includes the leader, as well as serial Tuplesort processes.
 */
export function worker_get_identifier(state_: Tuplesortstate): number {
  const shared: Sharedsort = state_.shared;
  let worker: number = 0;
  spinOn(shared.$m, shared.$o);
  worker = shared.currentWorker++;
  spinOff(shared.$m, shared.$o);
  return worker;
}

/**
 * worker_freeze_result_tape - freeze worker's result tape for leader
 *
 * This is called by workers just after the result tape has been determined,
 * instead of calling LogicalTapeFreeze() directly.  They do so because
 * workers require a few additional steps over similar serial
 * TSS_SORTEDONTAPE external sort cases, which also happen here.  The extra
 * steps are around freeing now unneeded resources, and representing to
 * leader that worker's input run is available for its merge.
 *
 * There should only be one final output run for each worker, which consists
 * of all tuples that were originally input into worker.
 */
export function worker_freeze_result_tape(state_: Tuplesortstate): void {
  const shared: Sharedsort = state_.shared;
  // Free most remaining memory, in case caller is sensitive to our holding
  // on to it.  memtuples may not be a tiny merge heap at this point.
  pfree(state_.memtuples);
  // Be tidy
  state_.memtuples = null;
  state_.memtupsize = 0;
  const output = TapeShare.alloc();
  // Parallel worker requires result tape metadata, which is to be stored in
  // shared memory for leader
  LogicalTapeFreeze(state_.result_tape, output);
  // Store properties of output tape, and update finished worker count
  spinOn(shared.$m, shared.$o);
  setPlain(TapeShare.at(shared.tapes, state_.worker), output, 8);
  shared.workersFinished++;
  spinOff(shared.$m, shared.$o);
}

/**
 * worker_nomergeruns - dump memtuples in worker, without merging
 *
 * This called as an alternative to mergeruns() with a worker when no
 * merging is required.
 */
export function worker_nomergeruns(state_: Tuplesortstate): void {
  state_.result_tape = state_.destTape;
  worker_freeze_result_tape(state_);
}

/**
 * leader_takeover_tapes - create tapeset for leader from worker tapes
 *
 * So far, leader Tuplesortstate has performed no actual sorting.  By now, all
 * sorting has occurred in workers, all of which must have already returned
 * from tuplesort_performsort().
 *
 * When this returns, leader process is left in a state that is virtually
 * indistinguishable from it having generated runs as a serial external sort
 * might have.
 */
export function leader_takeover_tapes(state_: Tuplesortstate): void {
  const shared: Sharedsort = state_.shared;
  const nParticipants: number = state_.nParticipants;
  let workersFinished: number = 0;
  let j: number = 0;
  spinOn(shared.$m, shared.$o);
  workersFinished = shared.workersFinished;
  spinOff(shared.$m, shared.$o);
  if (nParticipants !== workersFinished) {
    throw elog(21, $c, 3395, 'leader_takeover_tapes')("cannot take over tapes before all workers finish");
  }
  // Create the tapeset from worker tapes, including a leader-owned tape at
  // the end.  Parallel workers are far more expensive than logical tapes,
  // so the number of tapes allocated here should never be excessive.
  inittapestate(state_, nParticipants);
  state_.tapeset = LogicalTapeSetCreate(false, shared.fileset, -1);
  // Set currentRun to reflect the number of runs we will merge (it's not
  // used for anything, this is just pro forma)
  state_.currentRun = nParticipants;
  // Initialize the state to look the same as after building the initial
  // runs.
  //
  // There will always be exactly 1 run per worker, and exactly one input
  // tape per run, because workers always output exactly 1 run, even when
  // there were no input tuples for workers to sort.
  state_.inputTapes = null;
  state_.nInputTapes = 0;
  state_.nInputRuns = 0;
  state_.outputTapes = newArray(nParticipants, null);
  state_.nOutputTapes = nParticipants;
  state_.nOutputRuns = nParticipants;
  for (j = 0; j < nParticipants; j++) {
    state_.outputTapes[j] = LogicalTapeImport(state_.tapeset, j, TapeShare.at(shared.tapes, j));
  }
  state_.status = TSS_BUILDRUNS;
}

/** Convenience routine to free a tuple previously loaded into sort memory */
export function free_sort_tuple(state_: Tuplesortstate, stup: SortTuple): void {
  if (stup.tuple) {
    state_.availMem += GetMemoryChunkSpace(stup.tuple);
    pfree(stup.tuple);
    stup.tuple = null;
  }
}

export function ssup_datum_unsigned_cmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  if (typeof x === 'bigint' && x < 0n !== y < 0n) return x < 0n ? 1 : -1;
  return x < y ? -1 : x > y ? 1 : 0;
}

export function ssup_datum_signed_cmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const xx: bigint = DatumGetInt64(x);
  const yy: bigint = DatumGetInt64(y);
  if (xx < yy) {
    return -1;
  } else if (xx > yy) {
    return 1;
  } else {
    return 0;
  }
}

export function ssup_datum_int32_cmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const xx: number = DatumGetInt32(x);
  const yy: number = DatumGetInt32(y);
  if (xx < yy) {
    return -1;
  } else if (xx > yy) {
    return 1;
  } else {
    return 0;
  }
}
