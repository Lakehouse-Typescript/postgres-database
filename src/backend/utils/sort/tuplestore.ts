// tuplestore.c
//   Generalized routines for temporary tuple storage.
//
// This module handles temporary storage of tuples for purposes such
// as Materialize nodes, hashjoin batch files, etc.  It is essentially
// a dumbed-down version of tuplesort.c; it does no sorting of tuples
// but can only store and regurgitate a sequence of tuples.  However,
// because no sort is required, it is allowed to start reading the sequence
// before it has all been written.  This is particularly useful for cursors,
// because it allows random access within the already-scanned portion of
// a query without having to process the underlying scan to completion.
// Also, it is possible to support multiple independent read pointers.
//
// A temporary file is used to handle the data if it exceeds the
// space limit specified by the caller.
//
// The (approximate) amount of memory allowed to the tuplestore is specified
// in kilobytes by the caller.  We absorb tuples and simply store them in an
// in-memory array as long as we haven't exceeded maxKBytes.  If we do exceed
// maxKBytes, we dump all the tuples into a temp file and then read from that
// when needed.
//
// Upon creation, a tuplestore supports a single read pointer, numbered 0.
// Additional read pointers can be created using tuplestore_alloc_read_pointer.
// Mark/restore behavior is supported by copying read pointers.
//
// When the caller requests backward-scan capability, we write the temp file
// in a format that allows either forward or backward scan.  Otherwise, only
// forward scan is allowed.  A request for backward scan must be made before
// putting any tuples into the tuplestore.  Rewind is normally allowed but
// can be turned off via tuplestore_set_eflags; turning off rewind for all
// read pointers enables truncation of the tuplestore at the oldest read point
// for minimal memory usage.  (The caller must explicitly call tuplestore_trim
// at appropriate times for truncation to actually happen.)
//
// Note: in TSS_WRITEFILE state, the temp file's seek position is the
// current write position, and the write-position variables in the tuplestore
// aren't kept up to date.  Similarly, in TSS_READFILE state the temp file's
// seek position is the active read pointer's position, and that read pointer
// isn't kept up to date.  We update the appropriate variables using ftell()
// before switching to the other state or activating a different read pointer.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/sort/tuplestore.c
import { heap_copy_minimal_tuple, heap_form_minimal_tuple, heap_free_minimal_tuple, minimal_tuple_from_heap_tuple } from '../../access/common/heaptuple.ts';
import { PrepareTempTablespaces } from '../../commands/tablespace.ts';
import { ExecForceStoreMinimalTuple, ExecStoreMinimalTuple } from '../../executor/execTuples.ts';
import { BufFileClose, BufFileCreateTemp, BufFileReadExact, BufFileReadMaybeEOF, BufFileSeek, BufFileSize, BufFileTell, BufFileWrite } from '../../storage/file/buffile.ts';
import { errcode_for_file_access, errmsg } from '../error/elog.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../mmgr/mcxt.ts';
import { CurrentResourceOwner, set_CurrentResourceOwner } from '../resowner/resowner.ts';
import { MINIMAL_TUPLE_DATA_OFFSET, MinimalTupleData } from '../../../include/access/htup_details.ts';
import { EXEC_FLAG_BACKWARD, EXEC_FLAG_REWIND } from '../../../include/executor/executor.ts';
import { ExecClearTuple, ExecCopySlotMinimalTuple } from '../../../include/executor/tuptable.inline.ts';
import { INT_MAX, SEEK_CUR, SEEK_SET } from '../../../include/system.ts';
import { MaxAllocHugeSize } from '../../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, copyAs, elemAt, fieldBox, newArray, reallocArr, reallocOf, scalarBox, subArr, typed, word } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { GenerationContextCreate, GetMemoryChunkSpace, pfree, spaceOf } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { BufFile } from '../../storage/file/buffile.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { PgStat_Counter } from '../../../include/pgstat.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

/**
 * Possible states of a Tuplestore object.  These denote the states that
 * persist between calls of Tuplestore routines.
 */

export const TSS_INMEM: number = 0;
export const TSS_WRITEFILE: number = 1;
export const TSS_READFILE: number = 2;

export type TupStoreStatus = number;

/**
 * State for a single read pointer.  If we are in state INMEM then all the
 * read pointers' "current" fields denote the read positions.  In state
 * WRITEFILE, the file/offset fields denote the read positions.  In state
 * READFILE, inactive read pointers have valid file/offset, but the active
 * read pointer implicitly has position equal to the temp file's seek position.
 *
 * Special case: if eof_reached is true, then the pointer's read position is
 * implicitly equal to the write position, and current/file/offset aren't
 * maintained.  This way we need not update all the read pointers each time
 * we write.
 */
export class TSReadPointer extends Struct {
  /** capability flags */
  eflags: number = 0;
  /** read has reached EOF */
  eof_reached: boolean = false;
  /** next array index to read */
  current: number = 0;
  /** temp file# */
  file$v: number = 0;
  file$p: Arr<number> = null;
  get file(): number { const p = this.file$p; return p === null ? this.file$v : p[0]; }
  set file(v: number) { const p = this.file$p; if (p === null) this.file$v = v; else p[0] = v; }
  get file$(): Arr<number> { return (this.file$p ??= fieldBox(this.file$v, "i32")); }
  /** byte offset in file */
  offset$v: number = 0;
  offset$p: Arr<number> = null;
  get offset(): number { const p = this.offset$p; return p === null ? this.offset$v : p[0]; }
  set offset(v: number) { const p = this.offset$p; if (p === null) this.offset$v = v; else p[0] = v; }
  get offset$(): Arr<number> { return (this.offset$p ??= fieldBox(this.offset$v, "n64")); }
  $copy(s: any): void { this.eflags = s.eflags; this.eof_reached = s.eof_reached; this.current = s.current; this.file = s.file; this.offset = s.offset; }
  $clear(): void { this.eflags = 0; this.eof_reached = false; this.current = 0; this.file = 0; this.offset = 0; }
  static at(p: TSReadPointer, i: number): TSReadPointer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["eflags", 0, "i32", 0], ["eof_reached", 4, "bool", 0], ["current", 8, "i32", 0], ["file", 12, "i32", 0], ["offset", 16, "n64", 0]];
}

/** Private state of a Tuplestore operation. */
export class Tuplestorestate extends Struct {
  /** enumerated value as shown above */
  status: number = 0;
  /** capability flags (OR of pointers' flags) */
  eflags: number = 0;
  /** store extra length words in file? */
  backward: boolean = false;
  /** keep open through transactions? */
  interXact: boolean = false;
  /** tuplestore_trim has removed tuples? */
  truncated: boolean = false;
  /** used by tuplestore_get_stats() */
  usedDisk: boolean = false;
  /** used by tuplestore_get_stats() */
  maxSpace: PgStat_Counter = 0;
  /** remaining memory available, in bytes */
  availMem: PgStat_Counter = 0;
  /** total memory allowed, in bytes */
  allowedMem: PgStat_Counter = 0;
  /** number of tuples added */
  tuples: PgStat_Counter = 0;
  /** underlying file, or NULL if none */
  myfile: BufFile = null;
  /** memory context for holding tuples */
  context: MemoryContextData = null;
  /** resowner for holding temp files */
  resowner: ResourceOwnerData = null;
  copytup: (a0: Tuplestorestate, a1: any) => any = null;
  writetup: (a0: Tuplestorestate, a1: any) => void = null;
  readtup: (a0: Tuplestorestate, a1: number) => any = null;
  /** array of pointers to palloc'd tuples */
  memtuples: Arr<any> = null;
  /** the first N slots are currently unused */
  memtupdeleted: number = 0;
  /** number of tuples currently present */
  memtupcount: number = 0;
  /** allocated length of memtuples array */
  memtupsize: number = 0;
  /** memtuples' growth still underway? */
  growmemtuples: boolean = false;
  /** array of read pointers */
  readptrs: TSReadPointer = null;
  /** index of the active read pointer */
  activeptr: number = 0;
  /** number of pointers currently valid */
  readptrcount: number = 0;
  /** allocated length of readptrs array */
  readptrsize: number = 0;
  /** file# (valid if READFILE state) */
  writepos_file$v: number = 0;
  writepos_file$p: Arr<number> = null;
  get writepos_file(): number { const p = this.writepos_file$p; return p === null ? this.writepos_file$v : p[0]; }
  set writepos_file(v: number) { const p = this.writepos_file$p; if (p === null) this.writepos_file$v = v; else p[0] = v; }
  get writepos_file$(): Arr<number> { return (this.writepos_file$p ??= fieldBox(this.writepos_file$v, "i32")); }
  /** offset (valid if READFILE state) */
  writepos_offset$v: number = 0;
  writepos_offset$p: Arr<number> = null;
  get writepos_offset(): number { const p = this.writepos_offset$p; return p === null ? this.writepos_offset$v : p[0]; }
  set writepos_offset(v: number) { const p = this.writepos_offset$p; if (p === null) this.writepos_offset$v = v; else p[0] = v; }
  get writepos_offset$(): Arr<number> { return (this.writepos_offset$p ??= fieldBox(this.writepos_offset$v, "n64")); }
  $copy(s: any): void { this.status = s.status; this.eflags = s.eflags; this.backward = s.backward; this.interXact = s.interXact; this.truncated = s.truncated; this.usedDisk = s.usedDisk; this.maxSpace = s.maxSpace; this.availMem = s.availMem; this.allowedMem = s.allowedMem; this.tuples = s.tuples; this.myfile = s.myfile; this.context = s.context; this.resowner = s.resowner; this.copytup = s.copytup; this.writetup = s.writetup; this.readtup = s.readtup; this.memtuples = s.memtuples; this.memtupdeleted = s.memtupdeleted; this.memtupcount = s.memtupcount; this.memtupsize = s.memtupsize; this.growmemtuples = s.growmemtuples; this.readptrs = s.readptrs; this.activeptr = s.activeptr; this.readptrcount = s.readptrcount; this.readptrsize = s.readptrsize; this.writepos_file = s.writepos_file; this.writepos_offset = s.writepos_offset; }
  $clear(): void { this.status = 0; this.eflags = 0; this.backward = false; this.interXact = false; this.truncated = false; this.usedDisk = false; this.maxSpace = 0; this.availMem = 0; this.allowedMem = 0; this.tuples = 0; this.myfile = null; this.context = null; this.resowner = null; this.copytup = null; this.writetup = null; this.readtup = null; this.memtuples = null; this.memtupdeleted = 0; this.memtupcount = 0; this.memtupsize = 0; this.growmemtuples = false; this.readptrs = null; this.activeptr = 0; this.readptrcount = 0; this.readptrsize = 0; this.writepos_file = 0; this.writepos_offset = 0; }
  static at(p: Tuplestorestate, i: number): Tuplestorestate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["status", 0, "e32", 0], ["eflags", 4, "i32", 0], ["backward", 8, "bool", 0], ["interXact", 9, "bool", 0], ["truncated", 10, "bool", 0], ["usedDisk", 11, "bool", 0], ["maxSpace", 16, "n64", 0], ["availMem", 24, "n64", 0], ["allowedMem", 32, "n64", 0], ["tuples", 40, "n64", 0], ["myfile", 48, "ptr", 0], ["context", 56, "ptr", 0], ["resowner", 64, "ptr", 0], ["copytup", 72, "ptr", 0], ["writetup", 80, "ptr", 0], ["readtup", 88, "ptr", 0], ["memtuples", 96, "ptr", 0], ["memtupdeleted", 104, "i32", 0], ["memtupcount", 108, "i32", 0], ["memtupsize", 112, "i32", 0], ["growmemtuples", 116, "bool", 0], ["readptrs", 120, "ptr", 0], ["activeptr", 128, "i32", 0], ["readptrcount", 132, "i32", 0], ["readptrsize", 136, "i32", 0], ["writepos_file", 140, "i32", 0], ["writepos_offset", 144, "n64", 0]];
}

/** For error reports. */
const $c = 'tuplestore.c';

// Possible states of a Tuplestore object.  These denote the states that
// persist between calls of Tuplestore routines.

// Tuples still fit in memory

// Writing to temp file

// Reading from temp file

// State for a single read pointer.  If we are in state INMEM then all the
// read pointers' "current" fields denote the read positions.  In state
// WRITEFILE, the file/offset fields denote the read positions.  In state
// READFILE, inactive read pointers have valid file/offset, but the active
// read pointer implicitly has position equal to the temp file's seek position.
//
// Special case: if eof_reached is true, then the pointer's read position is
// implicitly equal to the write position, and current/file/offset aren't
// maintained.  This way we need not update all the read pointers each time
// we write.

// capability flags

// read has reached EOF

// next array index to read

// temp file#

// byte offset in file

// Private state of a Tuplestore operation.

// enumerated value as shown above

// capability flags (OR of pointers' flags)

// store extra length words in file?

// keep open through transactions?

// tuplestore_trim has removed tuples?

// used by tuplestore_get_stats()

// used by tuplestore_get_stats()

// remaining memory available, in bytes

// total memory allowed, in bytes

// number of tuples added

// underlying file, or NULL if none

// memory context for holding tuples

// resowner for holding temp files

// These function pointers decouple the routines that must know what kind
// of tuple we are handling from the routines that don't need to know it.
// They are set up by the tuplestore_begin_xxx routines.
//
// (Although tuplestore.c currently only supports heap tuples, I've copied
// this part of tuplesort.c so that extension to other kinds of objects
// will be easy if it's ever needed.)
//
// Function to copy a supplied input tuple into palloc'd space. (NB: we
// assume that a single pfree() is enough to release the tuple later, so
// the representation must be "flat" in one palloc chunk.) state->availMem
// must be decreased by the amount of space used.

// Function to write a stored tuple onto tape.  The representation of the
// tuple on tape need not be the same as it is in memory; requirements on
// the tape representation are given below.  After writing the tuple,
// pfree() it, and increase state->availMem by the amount of memory space
// thereby released.

// Function to read a stored tuple from tape back into memory. 'len' is
// the already-read length of the stored tuple.  Create and return a
// palloc'd copy, and decrease state->availMem by the amount of memory
// space consumed.

// This array holds pointers to tuples in memory if we are in state INMEM.
// In states WRITEFILE and READFILE it's not used.
//
// When memtupdeleted > 0, the first memtupdeleted pointers are already
// released due to a tuplestore_trim() operation, but we haven't expended
// the effort to slide the remaining pointers down.  These unused pointers
// are set to NULL to catch any invalid accesses.  Note that memtupcount
// includes the deleted pointers.

// array of pointers to palloc'd tuples

// the first N slots are currently unused

// number of tuples currently present

// allocated length of memtuples array

// memtuples' growth still underway?

// These variables are used to keep track of the current positions.
//
// In state WRITEFILE, the current file seek position is the write point;
// in state READFILE, the write position is remembered in writepos_xxx.
// (The write position is the same as EOF, but since BufFileSeek doesn't
// currently implement SEEK_END, we have to remember it explicitly.)

// array of read pointers

// index of the active read pointer

// number of pointers currently valid

// allocated length of readptrs array

// file# (valid if READFILE state)

// offset (valid if READFILE state)

// NOTES about on-tape representation of tuples:
//
// We require the first "unsigned int" of a stored tuple to be the total size
// on-tape of the tuple, including itself (so it is never zero).
// The remainder of the stored tuple
// may or may not match the in-memory representation of the tuple ---
// any conversion needed is the job of the writetup and readtup routines.
//
// If state->backward is true, then the stored representation of
// the tuple must be followed by another "unsigned int" that is a copy of the
// length --- so the total tape space used is actually sizeof(unsigned int)
// more than the stored length value.  This allows read-backwards.  When
// state->backward is not set, the write/read routines may omit the extra
// length word.
//
// writetup is expected to write both length words as well as the tuple
// data.  When readtup is called, the tape is positioned just after the
// front length word; readtup must read the tuple data and advance past
// the back length word (if present).
//
// The write/read routines can make use of the tuple description data
// stored in the Tuplestorestate record, if needed. They are also expected
// to adjust state->availMem by the amount of memory space (not tape space!)
// released or consumed.  There is no error return from either writetup
// or readtup; they should ereport() on failure.
//
//
// NOTES about memory consumption calculations:
//
// We count space allocated for tuples against the maxKBytes limit,
// plus the space used by the variable-size array memtuples.
// Fixed-size space (primarily the BufFile I/O buffer) is not counted.
// We don't worry about the size of the read pointer array, either.
//
// Note that we count actual space used (as shown by GetMemoryChunkSpace)
// rather than the originally-requested size.  This is important since
// palloc can add substantial overhead.  It's not a complete answer since
// we won't count any wasted space in palloc allocation blocks, but it's
// a lot better than what we were doing before 7.3.

/**
 *   tuplestore_begin_xxx
 *
 * Initialize for a tuple store operation.
 */
export function tuplestore_begin_common(eflags: number, interXact: boolean, maxKBytes: number): Tuplestorestate {
  let state_: Tuplestorestate = null;
  state_ = new Tuplestorestate();
  state_.status = TSS_INMEM;
  state_.eflags = eflags;
  state_.interXact = interXact;
  state_.truncated = false;
  state_.usedDisk = false;
  state_.maxSpace = 0;
  state_.allowedMem = Number(BigInt.asIntN(64, BigInt(maxKBytes) * 1024n));
  state_.availMem = state_.allowedMem;
  state_.myfile = null;
  // The palloc/pfree pattern for tuple memory is in a FIFO pattern.  A
  // generation context is perfectly suited for this.
  state_.context = GenerationContextCreate(CurrentMemoryContext, $("tuplestore tuples"), 0, 8192, 8388608);
  state_.resowner = CurrentResourceOwner;
  state_.memtupdeleted = 0;
  state_.memtupcount = 0;
  state_.tuples = 0;
  // Initial size of array must be more than ALLOCSET_SEPARATE_THRESHOLD;
  // see comments in grow_memtuples().
  state_.memtupsize = 2048;
  state_.growmemtuples = true;
  state_.memtuples = [];
  state_.availMem -= spaceOf(state_.memtupsize);
  state_.activeptr = 0;
  state_.readptrcount = 1;
  state_.readptrsize = 8; // arbitrary
  state_.readptrs = allocObjs(TSReadPointer, state_.readptrsize);
  state_.readptrs.eflags = eflags;
  state_.readptrs.eof_reached = false;
  state_.readptrs.current = 0;
  return state_;
}

/**
 * tuplestore_begin_heap
 *
 * Create a new tuplestore; other types of tuple stores (other than
 * "heap" tuple stores, for heap tuples) are possible, but not presently
 * implemented.
 *
 * randomAccess: if true, both forward and backward accesses to the
 * tuple store are allowed.
 *
 * interXact: if true, the files used for on-disk storage persist beyond the
 * end of the current transaction.  NOTE: It's the caller's responsibility to
 * create such a tuplestore in a memory context and resource owner that will
 * also survive transaction boundaries, and to ensure the tuplestore is closed
 * when it's no longer wanted.
 *
 * maxKBytes: how much data to store in memory (any data beyond this
 * amount is paged to disk).  When in doubt, use work_mem.
 */
export function tuplestore_begin_heap(randomAccess: boolean, interXact: boolean, maxKBytes: number): Tuplestorestate {
  let state_: Tuplestorestate = null;
  let eflags: number = 0;
  // This interpretation of the meaning of randomAccess is compatible with
  // the pre-8.3 behavior of tuplestores.
  eflags = randomAccess ? EXEC_FLAG_BACKWARD | EXEC_FLAG_REWIND : EXEC_FLAG_REWIND;
  state_ = tuplestore_begin_common(eflags, interXact, maxKBytes);
  state_.copytup = copytup_heap;
  state_.writetup = writetup_heap;
  state_.readtup = readtup_heap;
  return state_;
}

/**
 * tuplestore_set_eflags
 *
 * Set the capability flags for read pointer 0 at a finer grain than is
 * allowed by tuplestore_begin_xxx.  This must be called before inserting
 * any data into the tuplestore.
 *
 * eflags is a bitmask following the meanings used for executor node
 * startup flags (see executor.h).  tuplestore pays attention to these bits:
 *   EXEC_FLAG_REWIND    need rewind to start
 *   EXEC_FLAG_BACKWARD    need backward fetch
 * If tuplestore_set_eflags is not called, REWIND is allowed, and BACKWARD
 * is set per "randomAccess" in the tuplestore_begin_xxx call.
 *
 * NOTE: setting BACKWARD without REWIND means the pointer can read backwards,
 * but not further than the truncation point (the furthest-back read pointer
 * position at the time of the last tuplestore_trim call).
 */
export function tuplestore_set_eflags(state_: Tuplestorestate, eflags: number): void {
  let i: number = 0;
  if (state_.status !== TSS_INMEM || state_.memtupcount !== 0) {
    throw elog(21, $c, 377, 'tuplestore_set_eflags')("too late to call tuplestore_set_eflags");
  }
  state_.readptrs.eflags = eflags;
  for (i = 1; i < state_.readptrcount; i++) {
    eflags |= TSReadPointer.at(state_.readptrs, i).eflags;
  }
  state_.eflags = eflags;
}

/**
 * tuplestore_alloc_read_pointer - allocate another read pointer.
 *
 * Returns the pointer's index.
 *
 * The new pointer initially copies the position of read pointer 0.
 * It can have its own eflags, but if any data has been inserted into
 * the tuplestore, these eflags must not represent an increase in
 * requirements.
 */
export function tuplestore_alloc_read_pointer(state_: Tuplestorestate, eflags: number): number {
  // Check for possible increase of requirements
  if (state_.status !== TSS_INMEM || state_.memtupcount !== 0) {
    if ((state_.eflags | eflags) !== state_.eflags) {
      throw elog(21, $c, 402, 'tuplestore_alloc_read_pointer')("too late to require new tuplestore eflags");
    }
  }
  // Make room for another read pointer if needed
  if (state_.readptrcount >= state_.readptrsize) {
    const newcnt: number = state_.readptrsize * 2;
    state_.readptrs = reallocOf(state_.readptrs, TSReadPointer, newcnt * TSReadPointer.$size);
    state_.readptrsize = newcnt;
  }
  // And set it up
  TSReadPointer.at(state_.readptrs, state_.readptrcount).$set(state_.readptrs);
  TSReadPointer.at(state_.readptrs, state_.readptrcount).eflags = eflags;
  state_.eflags |= eflags;
  return state_.readptrcount++;
}

/**
 * tuplestore_clear
 *
 * Delete all the contents of a tuplestore, and reset its read pointers
 * to the start.
 */
export function tuplestore_clear(state_: Tuplestorestate): void {
  let i: number = 0;
  let readptr: TSReadPointer = null;
  // update the maxSpace before doing any USEMEM/FREEMEM adjustments
  tuplestore_updatemax(state_);
  if (state_.myfile) {
    BufFileClose(state_.myfile);
  }
  state_.myfile = null;
  // clear the memory consumed by the memory tuples
  MemoryContextReset(state_.context);
  // Zero the used memory and re-consume the space for the memtuples array.
  // This saves having to FREEMEM for each stored tuple.
  state_.availMem = state_.allowedMem;
  state_.availMem -= spaceOf(state_.memtupsize);
  state_.status = TSS_INMEM;
  state_.truncated = false;
  state_.memtupdeleted = 0;
  state_.memtupcount = 0;
  state_.tuples = 0;
  readptr = state_.readptrs;
  for (i = 0; i < state_.readptrcount; readptr = TSReadPointer.at(readptr, 1), i++) {
    readptr.eof_reached = false;
    readptr.current = 0;
  }
}

/**
 * tuplestore_end
 *
 * Release resources and clean up.
 */
export function tuplestore_end(state_: Tuplestorestate): void {
  if (state_.myfile) {
    BufFileClose(state_.myfile);
  }
  MemoryContextDelete(state_.context);
  pfree(state_.memtuples);
  pfree(state_.readptrs);
  pfree(state_);
}

/** tuplestore_select_read_pointer - make the specified read pointer active */
export function tuplestore_select_read_pointer(state_: Tuplestorestate, ptr: number): void {
  let readptr: TSReadPointer = null;
  let oldptr: TSReadPointer = null;
  // No work if already active
  if (ptr === state_.activeptr) {
    return;
  }
  readptr = TSReadPointer.at(state_.readptrs, ptr);
  oldptr = TSReadPointer.at(state_.readptrs, state_.activeptr);
  switch (state_.status) {
    case TSS_INMEM:
    case TSS_WRITEFILE:
      // no work
      break;
    case TSS_READFILE:
      // First, save the current read position in the pointer about to
      // become inactive.
      if (!oldptr.eof_reached) {
        BufFileTell(state_.myfile, oldptr.file$, oldptr.offset$);
      }
      // We have to make the temp file's seek position equal to the
      // logical position of the new read pointer.  In eof_reached
      // state, that's the EOF, which we have available from the saved
      // write position.
      if (readptr.eof_reached) {
        if (BufFileSeek(state_.myfile, state_.writepos_file, state_.writepos_offset, SEEK_SET) !== 0) {
          throw ereport(21, $c, 551, 'tuplestore_select_read_pointer')(errcode_for_file_access(), errmsg("could not seek in tuplestore temporary file"));
        }
      } else {
        if (BufFileSeek(state_.myfile, readptr.file, readptr.offset, SEEK_SET) !== 0) {
          throw ereport(21, $c, 561, 'tuplestore_select_read_pointer')(errcode_for_file_access(), errmsg("could not seek in tuplestore temporary file"));
        }
      }
      break;
    default:
      throw elog(21, $c, 567, 'tuplestore_select_read_pointer')("invalid tuplestore state");
      break;
  }
  state_.activeptr = ptr;
}

/**
 * tuplestore_tuple_count
 *
 * Returns the number of tuples added since creation or the last
 * tuplestore_clear().
 */
export function tuplestore_tuple_count(state_: Tuplestorestate): bigint {
  return BigInt(state_.tuples);
}

/**
 * tuplestore_ateof
 *
 * Returns the active read pointer's eof_reached state.
 */
export function tuplestore_ateof(state_: Tuplestorestate): boolean {
  return TSReadPointer.at(state_.readptrs, state_.activeptr).eof_reached;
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
export function grow_memtuples(state_: Tuplestorestate): boolean {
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
      // than availMem / sizeof(void *) elements. In practice, we want to
      // increase it by considerably less, because we need to leave some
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
    if (newmemtupsize >= 1152921504606846975) {
      newmemtupsize = -1;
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
    if (state_.availMem < ((newmemtupsize - memtupsize) * 8)) {
      break noalloc;
    }
    // OK, do it
    state_.availMem += spaceOf(state_.memtupsize);
    state_.memtupsize = newmemtupsize;
    state_.availMem -= spaceOf(state_.memtupsize);
    if (state_.availMem < 0) {
      throw elog(21, $c, 717, 'grow_memtuples')("unexpected out-of-memory situation in tuplestore");
    }
    return true;
  }
  // If for any reason we didn't realloc, shut off future attempts
  state_.growmemtuples = false;
  return false;
}

/**
 * Accept one tuple and append it to the tuplestore.
 *
 * Note that the input tuple is always copied; the caller need not save it.
 *
 * If the active read pointer is currently "at EOF", it remains so (the read
 * pointer implicitly advances along with the write pointer); otherwise the
 * read pointer is unchanged.  Non-active read pointers do not move, which
 * means they are certain to not be "at EOF" immediately after puttuple.
 * This curious-seeming behavior is for the convenience of nodeMaterial.c and
 * nodeCtescan.c, which would otherwise need to do extra pointer repositioning
 * steps.
 *
 * tuplestore_puttupleslot() is a convenience routine to collect data from
 * a TupleTableSlot without an extra copy operation.
 */
export function tuplestore_puttupleslot(state_: Tuplestorestate, slot: TupleTableSlot): void {
  let tuple: MinimalTupleData = null;
  const oldcxt: MemoryContextData = MemoryContextSwitchTo(state_.context);
  // Form a MinimalTuple in working memory
  tuple = ExecCopySlotMinimalTuple(slot);
  state_.availMem -= GetMemoryChunkSpace(tuple);
  tuplestore_puttuple_common(state_, tuple);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * "Standard" case to copy from a HeapTuple.  This is actually now somewhat
 * deprecated, but not worth getting rid of in view of the number of callers.
 */
export function tuplestore_puttuple(state_: Tuplestorestate, tuple: HeapTupleData): void {
  const oldcxt: MemoryContextData = MemoryContextSwitchTo(state_.context);
  // Copy the tuple.  (Must do this even in WRITEFILE case.  Note that
  // COPYTUP includes USEMEM, so we needn't do that here.)
  tuple = state_.copytup(state_, tuple);
  tuplestore_puttuple_common(state_, tuple);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * Similar to tuplestore_puttuple(), but work from values + nulls arrays.
 * This avoids an extra tuple-construction operation.
 */
export function tuplestore_putvalues(state_: Tuplestorestate, tdesc: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>): void {
  let tuple: MinimalTupleData = null;
  const oldcxt: MemoryContextData = MemoryContextSwitchTo(state_.context);
  tuple = heap_form_minimal_tuple(tdesc, values, isnull, 0);
  state_.availMem -= GetMemoryChunkSpace(tuple);
  tuplestore_puttuple_common(state_, tuple);
  MemoryContextSwitchTo(oldcxt);
}

export function tuplestore_puttuple_common(state_: Tuplestorestate, tuple: any): void {
  let readptr: TSReadPointer = null;
  let i: number = 0;
  let oldowner: ResourceOwnerData = null;
  let oldcxt: MemoryContextData = null;
  state_.tuples++;
  switch (state_.status) {
    case TSS_INMEM:
      // Update read pointers as needed; see API spec above.
      readptr = state_.readptrs;
      for (i = 0; i < state_.readptrcount; readptr = TSReadPointer.at(readptr, 1), i++) {
        if (readptr.eof_reached && i !== state_.activeptr) {
          readptr.eof_reached = false;
          readptr.current = state_.memtupcount;
        }
      }
      // Grow the array as needed.  Note that we try to grow the array
      // when there is still one free slot remaining --- if we fail,
      // there'll still be room to store the incoming tuple, and then
      // we'll switch to tape-based operation.
      if (state_.memtupcount >= state_.memtupsize - 1) {
        grow_memtuples(state_);
      }
      // Stash the tuple in the in-memory array
      state_.memtuples[state_.memtupcount++] = tuple;
      // Done if we still fit in available memory and have array slots.
      if (state_.memtupcount < state_.memtupsize && !(state_.availMem < 0)) {
        return;
      }
      // Nope; time to switch to tape-based operation.  Make sure that
      // the temp file(s) are created in suitable temp tablespaces.
      PrepareTempTablespaces();
      // associate the file with the store's resource owner
      oldowner = CurrentResourceOwner;
      set_CurrentResourceOwner(state_.resowner);
      // We switch out of the state->context as this is a generation
      // context, which isn't ideal for allocations relating to the
      // BufFile.
      oldcxt = MemoryContextSwitchTo(state_.context.parent);
      state_.myfile = BufFileCreateTemp(state_.interXact);
      MemoryContextSwitchTo(oldcxt);
      set_CurrentResourceOwner(oldowner);
      // Freeze the decision about whether trailing length words will be
      // used.  We can't change this choice once data is on tape, even
      // though callers might drop the requirement.
      state_.backward = (state_.eflags & EXEC_FLAG_BACKWARD) !== 0;
      // Update the maximum space used before dumping the tuples.  It's
      // possible that more space will be used by the tuples in memory
      // than the space that will be used on disk.
      tuplestore_updatemax(state_);
      state_.status = TSS_WRITEFILE;
      dumptuples(state_);
      break;
    case TSS_WRITEFILE:
      // Update read pointers as needed; see API spec above. Note:
      // BufFileTell is quite cheap, so not worth trying to avoid
      // multiple calls.
      readptr = state_.readptrs;
      for (i = 0; i < state_.readptrcount; readptr = TSReadPointer.at(readptr, 1), i++) {
        if (readptr.eof_reached && i !== state_.activeptr) {
          readptr.eof_reached = false;
          BufFileTell(state_.myfile, readptr.file$, readptr.offset$);
        }
      }
      state_.writetup(state_, tuple);
      break;
    case TSS_READFILE:
      // Switch from reading to writing.
      if (!TSReadPointer.at(state_.readptrs, state_.activeptr).eof_reached) {
        BufFileTell(state_.myfile, TSReadPointer.at(state_.readptrs, state_.activeptr).file$, TSReadPointer.at(state_.readptrs, state_.activeptr).offset$);
      }
      if (BufFileSeek(state_.myfile, state_.writepos_file, state_.writepos_offset, SEEK_SET) !== 0) {
        throw ereport(21, $c, 920, 'tuplestore_puttuple_common')(errcode_for_file_access(), errmsg("could not seek in tuplestore temporary file"));
      }
      state_.status = TSS_WRITEFILE;
      // Update read pointers as needed; see API spec above.
      readptr = state_.readptrs;
      for (i = 0; i < state_.readptrcount; readptr = TSReadPointer.at(readptr, 1), i++) {
        if (readptr.eof_reached && i !== state_.activeptr) {
          readptr.eof_reached = false;
          readptr.file = state_.writepos_file;
          readptr.offset = state_.writepos_offset;
        }
      }
      state_.writetup(state_, tuple);
      break;
    default:
      throw elog(21, $c, 942, 'tuplestore_puttuple_common')("invalid tuplestore state");
      break;
  }
}

/**
 * Fetch the next tuple in either forward or back direction.
 * Returns NULL if no more tuples.  If should_free is set, the
 * caller must pfree the returned tuple when done with it.
 *
 * Backward scan is only allowed if randomAccess was set true or
 * EXEC_FLAG_BACKWARD was specified to tuplestore_set_eflags().
 */
export function tuplestore_gettuple(state_: Tuplestorestate, forward: boolean, should_free: Arr<boolean>): any {
  const readptr: TSReadPointer = TSReadPointer.at(state_.readptrs, state_.activeptr);
  let tuplen: number = 0;
  let tup: any = null;
  switch (state_.status) {
    case TSS_INMEM:
      should_free[0] = false;
      if (forward) {
        if (readptr.eof_reached) {
          return null;
        }
        if (readptr.current < state_.memtupcount) {
          // We have another tuple, so return it
          return state_.memtuples[readptr.current++];
        }
        readptr.eof_reached = true;
        return null;
      } else {
        // if all tuples are fetched already then we return last
        // tuple, else tuple before last returned.
        if (readptr.eof_reached) {
          readptr.current = state_.memtupcount;
          readptr.eof_reached = false;
        } else {
          if (readptr.current <= state_.memtupdeleted) {
            return null;
          }
          readptr.current--; // last returned tuple
        }
        if (readptr.current <= state_.memtupdeleted) {
          return null;
        }
        return state_.memtuples[readptr.current - 1];
      }
      break;
    case TSS_WRITEFILE:
      // Skip state change if we'll just return NULL
      if (readptr.eof_reached && forward) {
        return null;
      }
      // Switch from writing to reading.
      BufFileTell(state_.myfile, state_.writepos_file$, state_.writepos_offset$);
      if (!readptr.eof_reached) {
        if (BufFileSeek(state_.myfile, readptr.file, readptr.offset, SEEK_SET) !== 0) {
          throw ereport(21, $c, 1024, 'tuplestore_gettuple')(errcode_for_file_access(), errmsg("could not seek in tuplestore temporary file"));
        }
      }
      state_.status = TSS_READFILE;
    case TSS_READFILE:
      should_free[0] = true;
      if (forward) {
        if ((tuplen = getlen(state_, true)) !== 0) {
          tup = state_.readtup(state_, tuplen);
          return tup;
        } else {
          readptr.eof_reached = true;
          return null;
        }
      }
      // Backward.
      //
      // if all tuples are fetched already then we return last tuple,
      // else tuple before last returned.
      //
      // Back up to fetch previously-returned tuple's ending length
      // word. If seek fails, assume we are at start of file.
      if (BufFileSeek(state_.myfile, 0, -4, SEEK_CUR) !== 0) {
        // even a failed backwards fetch gets you out of eof state
        readptr.eof_reached = false;
        return null;
      }
      tuplen = getlen(state_, false);
      if (readptr.eof_reached) {
        readptr.eof_reached = false;
        // We will return the tuple returned before returning NULL
      } else {
        // Back up to get ending length word of tuple before it.
        if (BufFileSeek(state_.myfile, 0, -(tuplen + 8), SEEK_CUR) !== 0) {
          // If that fails, presumably the prev tuple is the first
          // in the file.  Back up so that it becomes next to read
          // in forward direction (not obviously right, but that is
          // what in-memory case does).
          if (BufFileSeek(state_.myfile, 0, -(tuplen + 4), SEEK_CUR) !== 0) {
            throw ereport(21, $c, 1088, 'tuplestore_gettuple')(errcode_for_file_access(), errmsg("could not seek in tuplestore temporary file"));
          }
          return null;
        }
        tuplen = getlen(state_, false);
      }
      // Now we have the length of the prior tuple, back up and read it.
      // Note: READTUP expects we are positioned after the initial
      // length word of the tuple, so back up to that point.
      if (BufFileSeek(state_.myfile, 0, -tuplen, SEEK_CUR) !== 0) {
        throw ereport(21, $c, 1105, 'tuplestore_gettuple')(errcode_for_file_access(), errmsg("could not seek in tuplestore temporary file"));
      }
      tup = state_.readtup(state_, tuplen);
      return tup;
    default:
      throw elog(21, $c, 1112, 'tuplestore_gettuple')("invalid tuplestore state");
      return null; // keep compiler quiet
  }
}

/**
 * tuplestore_gettupleslot - exported function to fetch a MinimalTuple
 *
 * If successful, put tuple in slot and return true; else, clear the slot
 * and return false.
 *
 * If copy is true, the slot receives a copied tuple (allocated in current
 * memory context) that will stay valid regardless of future manipulations of
 * the tuplestore's state.  If copy is false, the slot may just receive a
 * pointer to a tuple held within the tuplestore.  The latter is more
 * efficient but the slot contents may be corrupted if additional writes to
 * the tuplestore occur.  (If using tuplestore_trim, see comments therein.)
 */
export function tuplestore_gettupleslot(state_: Tuplestorestate, forward: boolean, copy: boolean, slot: TupleTableSlot): boolean {
  let tuple: MinimalTupleData = null;
  const should_free = [false];
  tuple = MinimalTupleData.of(tuplestore_gettuple(state_, forward, should_free));
  if (tuple) {
    if (copy && !should_free[0]) {
      tuple = heap_copy_minimal_tuple(tuple, 0);
      should_free[0] = true;
    }
    ExecStoreMinimalTuple(tuple, slot, should_free[0]);
    return true;
  } else {
    ExecClearTuple(slot);
    return false;
  }
}

/**
 * tuplestore_gettupleslot_force - exported function to fetch a tuple
 *
 * This is identical to tuplestore_gettupleslot except the given slot can be
 * any kind of slot; it need not be one that will accept a MinimalTuple.
 */
export function tuplestore_gettupleslot_force(state_: Tuplestorestate, forward: boolean, copy: boolean, slot: TupleTableSlot): boolean {
  let tuple: MinimalTupleData = null;
  const should_free = [false];
  tuple = MinimalTupleData.of(tuplestore_gettuple(state_, forward, should_free));
  if (tuple) {
    if (copy && !should_free[0]) {
      tuple = heap_copy_minimal_tuple(tuple, 0);
      should_free[0] = true;
    }
    ExecForceStoreMinimalTuple(tuple, slot, should_free[0]);
    return true;
  } else {
    ExecClearTuple(slot);
    return false;
  }
}

/**
 * tuplestore_advance - exported function to adjust position without fetching
 *
 * We could optimize this case to avoid palloc/pfree overhead, but for the
 * moment it doesn't seem worthwhile.
 */
export function tuplestore_advance(state_: Tuplestorestate, forward: boolean): boolean {
  let tuple: any = null;
  const should_free = [false];
  tuple = tuplestore_gettuple(state_, forward, should_free);
  if (tuple) {
    if (should_free[0]) {
      pfree(tuple);
    }
    return true;
  } else {
    return false;
  }
}

/**
 * Advance over N tuples in either forward or back direction,
 * without returning any data.  N<=0 is a no-op.
 * Returns true if successful, false if ran out of tuples.
 */
export function tuplestore_skiptuples(state_: Tuplestorestate, ntuples: bigint, forward: boolean): boolean {
  const readptr: TSReadPointer = TSReadPointer.at(state_.readptrs, state_.activeptr);
  if (ntuples <= 0n) {
    return true;
  }
  switch (state_.status) {
    case TSS_INMEM:
      if (forward) {
        if (readptr.eof_reached) {
          return false;
        }
        if (BigInt(state_.memtupcount - readptr.current) >= ntuples) {
          readptr.current = Number(BigInt.asIntN(32, BigInt.asIntN(64, BigInt(readptr.current) + ntuples)));
          return true;
        }
        readptr.current = state_.memtupcount;
        readptr.eof_reached = true;
        return false;
      } else {
        if (readptr.eof_reached) {
          readptr.current = state_.memtupcount;
          readptr.eof_reached = false;
          ntuples--;
        }
        if (BigInt(readptr.current - state_.memtupdeleted) > ntuples) {
          readptr.current = Number(BigInt.asIntN(32, BigInt.asIntN(64, BigInt(readptr.current) - ntuples)));
          return true;
        }
        readptr.current = state_.memtupdeleted;
        return false;
      }
      break;
    default:
      // We don't currently try hard to optimize other cases
      while (ntuples-- > 0n) {
        let tuple: any = null;
        const should_free = [false];
        tuple = tuplestore_gettuple(state_, forward, should_free);
        if (tuple === null) {
          return false;
        }
        if (should_free[0]) {
          pfree(tuple);
        }
        CHECK_FOR_INTERRUPTS();
      }
      return true;
  }
}

/**
 * dumptuples - remove tuples from memory and write to tape
 *
 * As a side effect, we must convert each read pointer's position from
 * "current" to file/offset format.  But eof_reached pointers don't
 * need to change state.
 */
export function dumptuples(state_: Tuplestorestate): void {
  let i: number = 0;
  for (i = state_.memtupdeleted; ; i++) {
    let readptr: TSReadPointer = state_.readptrs;
    let j: number = 0;
    for (j = 0; j < state_.readptrcount; readptr = TSReadPointer.at(readptr, 1), j++) {
      if (i === readptr.current && !readptr.eof_reached) {
        BufFileTell(state_.myfile, readptr.file$, readptr.offset$);
      }
    }
    if (i >= state_.memtupcount) {
      break;
    }
    state_.writetup(state_, state_.memtuples[i]);
    // Increase memtupdeleted to track the fact that we just deleted that
    // tuple.  Think not to remove this on the grounds that we'll reset
    // memtupdeleted to zero below.  We might not reach that if some later
    // WRITETUP fails (e.g. due to overrunning temp_file_limit).  If so,
    // we'd error out leaving an effectively-corrupt tuplestore, which
    // would be quite bad if it's a persistent data structure such as a
    // Portal's holdStore.
    state_.memtupdeleted++;
  }
  // Now we can reset memtupdeleted along with memtupcount
  state_.memtupdeleted = 0;
  state_.memtupcount = 0;
}

/** tuplestore_rescan    - rewind the active read pointer to start */
export function tuplestore_rescan(state_: Tuplestorestate): void {
  const readptr: TSReadPointer = TSReadPointer.at(state_.readptrs, state_.activeptr);
  switch (state_.status) {
    case TSS_INMEM:
      readptr.eof_reached = false;
      readptr.current = 0;
      break;
    case TSS_WRITEFILE:
      readptr.eof_reached = false;
      readptr.file = 0;
      readptr.offset = 0;
      break;
    case TSS_READFILE:
      readptr.eof_reached = false;
      if (BufFileSeek(state_.myfile, 0, 0, SEEK_SET) !== 0) {
        throw ereport(21, $c, 1351, 'tuplestore_rescan')(errcode_for_file_access(), errmsg("could not seek in tuplestore temporary file"));
      }
      break;
    default:
      throw elog(21, $c, 1356, 'tuplestore_rescan')("invalid tuplestore state");
      break;
  }
}

/** tuplestore_copy_read_pointer - copy a read pointer's state to another */
export function tuplestore_copy_read_pointer(state_: Tuplestorestate, srcptr: number, destptr: number): void {
  const sptr: TSReadPointer = TSReadPointer.at(state_.readptrs, srcptr);
  const dptr: TSReadPointer = TSReadPointer.at(state_.readptrs, destptr);
  // Assigning to self is a no-op
  if (srcptr === destptr) {
    return;
  }
  if (dptr.eflags !== sptr.eflags) {
    // Possible change of overall eflags, so copy and then recompute
    let eflags: number = 0;
    let i: number = 0;
    dptr.$set(sptr);
    eflags = state_.readptrs.eflags;
    for (i = 1; i < state_.readptrcount; i++) {
      eflags |= TSReadPointer.at(state_.readptrs, i).eflags;
    }
    state_.eflags = eflags;
  } else {
    dptr.$set(sptr);
  }
  switch (state_.status) {
    case TSS_INMEM:
    case TSS_WRITEFILE:
      // no work
      break;
    case TSS_READFILE:
      // This case is a bit tricky since the active read pointer's
      // position corresponds to the seek point, not what is in its
      // variables.  Assigning to the active requires a seek, and
      // assigning from the active requires a tell, except when
      // eof_reached.
      if (destptr === state_.activeptr) {
        if (dptr.eof_reached) {
          if (BufFileSeek(state_.myfile, state_.writepos_file, state_.writepos_offset, SEEK_SET) !== 0) {
            throw ereport(21, $c, 1416, 'tuplestore_copy_read_pointer')(errcode_for_file_access(), errmsg("could not seek in tuplestore temporary file"));
          }
        } else {
          if (BufFileSeek(state_.myfile, dptr.file, dptr.offset, SEEK_SET) !== 0) {
            throw ereport(21, $c, 1425, 'tuplestore_copy_read_pointer')(errcode_for_file_access(), errmsg("could not seek in tuplestore temporary file"));
          }
        }
      } else if (srcptr === state_.activeptr) {
        if (!dptr.eof_reached) {
          BufFileTell(state_.myfile, dptr.file$, dptr.offset$);
        }
      }
      break;
    default:
      throw elog(21, $c, 1439, 'tuplestore_copy_read_pointer')("invalid tuplestore state");
      break;
  }
}

/**
 * tuplestore_trim  - remove all no-longer-needed tuples
 *
 * Calling this function authorizes the tuplestore to delete all tuples
 * before the oldest read pointer, if no read pointer is marked as requiring
 * REWIND capability.
 *
 * Note: this is obviously safe if no pointer has BACKWARD capability either.
 * If a pointer is marked as BACKWARD but not REWIND capable, it means that
 * the pointer can be moved backward but not before the oldest other read
 * pointer.
 */
export function tuplestore_trim(state_: Tuplestorestate): void {
  let oldest: number = 0;
  let nremove: number = 0;
  let i: number = 0;
  // Truncation is disallowed if any read pointer requires rewind
  // capability.
  if (state_.eflags & EXEC_FLAG_REWIND) {
    return;
  }
  // We don't bother trimming temp files since it usually would mean more
  // work than just letting them sit in kernel buffers until they age out.
  if (state_.status !== TSS_INMEM) {
    return;
  }
  // Find the oldest read pointer
  oldest = state_.memtupcount;
  for (i = 0; i < state_.readptrcount; i++) {
    if (!TSReadPointer.at(state_.readptrs, i).eof_reached) {
      oldest = oldest < TSReadPointer.at(state_.readptrs, i).current ? oldest : TSReadPointer.at(state_.readptrs, i).current;
    }
  }
  // Note: you might think we could remove all the tuples before the oldest
  // "current", since that one is the next to be returned.  However, since
  // tuplestore_gettuple returns a direct pointer to our internal copy of
  // the tuple, it's likely that the caller has still got the tuple just
  // before "current" referenced in a slot. So we keep one extra tuple
  // before the oldest "current".  (Strictly speaking, we could require such
  // callers to use the "copy" flag to tuplestore_gettupleslot, but for
  // efficiency we allow this one case to not use "copy".)
  nremove = oldest - 1;
  if (nremove <= 0) {
    return; // nothing to do
  }
  // before freeing any memory, update the statistics
  tuplestore_updatemax(state_);
  // Release no-longer-needed tuples
  for (i = state_.memtupdeleted; i < nremove; i++) {
    state_.availMem += GetMemoryChunkSpace(state_.memtuples[i]);
    pfree(state_.memtuples[i]);
    state_.memtuples[i] = null;
    // As in dumptuples(), increment memtupdeleted synchronously
    state_.memtupdeleted++;
  }
  // mark tuplestore as truncated (used for Assert crosschecks only)
  state_.truncated = true;
  // If nremove is less than 1/8th memtupcount, just stop here, leaving the
  // "deleted" slots as NULL.  This prevents us from expending O(N^2) time
  // repeatedly memmove-ing a large pointer array.  The worst case space
  // wastage is pretty small, since it's just pointers and not whole tuples.
  if (nremove < Math.trunc(state_.memtupcount / 8)) {
    return;
  }
  // Slide the array down and readjust pointers.
  //
  // In mergejoin's current usage, it's demonstrable that there will always
  // be exactly one non-removed tuple; so optimize that case.
  if (nremove + 1 === state_.memtupcount) {
    state_.memtuples[0] = state_.memtuples[nremove];
  } else {
    copyAs(state_.memtuples, "ptr", subArr(state_.memtuples, nremove), "ptr", (state_.memtupcount - nremove) * 8);
  }
  state_.memtupdeleted = 0;
  state_.memtupcount -= nremove;
  for (i = 0; i < state_.readptrcount; i++) {
    if (!TSReadPointer.at(state_.readptrs, i).eof_reached) {
      TSReadPointer.at(state_.readptrs, i).current -= nremove;
    }
  }
}

/**
 * tuplestore_updatemax
 *   Update the maximum space used by this tuplestore and the method used
 *   for storage.
 */
export function tuplestore_updatemax(state_: Tuplestorestate): void {
  if (state_.status === TSS_INMEM) {
    state_.maxSpace = Number(BigInt(state_.maxSpace) > BigInt.asIntN(64, BigInt(state_.allowedMem) - BigInt(state_.availMem)) ? BigInt(state_.maxSpace) : BigInt.asIntN(64, BigInt(state_.allowedMem) - BigInt(state_.availMem)));
  } else {
    state_.maxSpace = Number(BigInt(state_.maxSpace) > BufFileSize(state_.myfile) ? BigInt(state_.maxSpace) : BufFileSize(state_.myfile));
    // usedDisk never gets set to false again after spilling to disk, even
    // if tuplestore_clear() is called and new tuples go to memory again.
    state_.usedDisk = true;
  }
}

/**
 * tuplestore_get_stats
 *   Obtain statistics about the maximum space used by the tuplestore.
 *   These statistics are the maximums and are not reset by calls to
 *   tuplestore_trim() or tuplestore_clear().
 */
export function tuplestore_get_stats(state_: Tuplestorestate, max_storage_type: Arr<Ptr>, max_space: Arr<bigint>): void {
  tuplestore_updatemax(state_);
  if (state_.usedDisk) {
    max_storage_type[0] = $("Disk");
  } else {
    max_storage_type[0] = $("Memory");
  }
  max_space[0] = BigInt(state_.maxSpace);
}

/**
 * tuplestore_in_memory
 *
 * Returns true if the tuplestore has not spilled to disk.
 *
 * XXX exposing this is a violation of modularity ... should get rid of it.
 */
export function tuplestore_in_memory(state_: Tuplestorestate): boolean {
  return state_.status === TSS_INMEM;
}

/** Tape interface routines */
export function getlen(state_: Tuplestorestate, eofOK: boolean): number {
  const len = word(0);
  let nbytes: number = 0;
  nbytes = BufFileReadMaybeEOF(state_.myfile, len, 4, eofOK);
  if (nbytes === 0) {
    return 0;
  } else {
    return len[0];
  }
}

/**
 * Routines specialized for HeapTuple case
 *
 * The stored form is actually a MinimalTuple, but for largely historical
 * reasons we allow COPYTUP to work from a HeapTuple.
 *
 * Since MinimalTuple already has length in its first word, we don't need
 * to write that separately.
 */
export function copytup_heap(state_: Tuplestorestate, tup: any): any {
  let tuple: MinimalTupleData = null;
  tuple = minimal_tuple_from_heap_tuple(tup, 0);
  state_.availMem -= GetMemoryChunkSpace(tuple);
  return tuple;
}

export function writetup_heap(state_: Tuplestorestate, tup: any): void {
  const tuple: MinimalTupleData = MinimalTupleData.of(tup);
  // the part of the MinimalTuple we'll write:
  const tupbody: Ptr = tuple.$add(MINIMAL_TUPLE_DATA_OFFSET);
  const tupbodylen: number = tuple.t_len - MINIMAL_TUPLE_DATA_OFFSET >>> 0;
  // total on-disk footprint:
  const tuplen = word(tupbodylen + 4 >>> 0);
  BufFileWrite(state_.myfile, tuplen, 4);
  BufFileWrite(state_.myfile, tupbody, tupbodylen);
  if (state_.backward) { // need trailing length word?
    BufFileWrite(state_.myfile, tuplen, 4);
  }
  state_.availMem += GetMemoryChunkSpace(tuple);
  heap_free_minimal_tuple(tuple);
}

export function readtup_heap(state_: Tuplestorestate, len: number): any {
  const tupbodylen: number = len - 4 >>> 0;
  const tuplen = word(tupbodylen + MINIMAL_TUPLE_DATA_OFFSET >>> 0);
  const tuple: MinimalTupleData = MinimalTupleData.palloc(tuplen[0]);
  const tupbody: Ptr = tuple.$add(MINIMAL_TUPLE_DATA_OFFSET);
  // read in the tuple proper
  tuple.t_len = tuplen[0];
  BufFileReadExact(state_.myfile, tupbody, tupbodylen);
  if (state_.backward) { // need trailing length word?
    BufFileReadExact(state_.myfile, tuplen, 4);
  }
  return tuple;
}
