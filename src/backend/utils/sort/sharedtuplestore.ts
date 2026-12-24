// sharedtuplestore.c
//   Simple mechanism for sharing tuples between backends.
//
// This module contains a shared temporary tuple storage mechanism providing
// a parallel-aware subset of the features of tuplestore.c.  Multiple backends
// can write to a SharedTuplestore, and then multiple backends can later scan
// the stored tuples.  Currently, the only scan type supported is a parallel
// scan where each backend reads an arbitrary subset of the tuples that were
// written.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/sort/sharedtuplestore.c
import { BufFileClose, BufFileCreateFileSet, BufFileOpenFileSet, BufFileReadExact, BufFileSeekBlock, BufFileWrite } from '../../storage/file/buffile.ts';
import { LWLockAcquire, LWLockInitialize, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { errcode_for_file_access, errdetail_internal, errmsg } from '../error/elog.ts';
import { CurrentMemoryContext } from '../mmgr/mcxt.ts';
import { MinimalTupleData } from '../../../include/access/htup_details.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { LWLock, LWTRANCHE_SHARED_TUPLESTORE, LW_EXCLUSIVE } from '../../../include/storage/lwlock.ts';
import { O_RDONLY } from '../../../include/system.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, bare, copyAs, elemAt, memOf, memcpy, memset, newBytes, offOf, ptrTo, reserve, reserved, scalarBox, setArr, sizeof, typed } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strcpy, strlen } from '../../../runtime/libc.ts';
import { MemoryContextAlloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { BufFile } from '../../storage/file/buffile.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { SharedFileSet } from '../../../include/storage/sharedfileset.ts';

export const STS_CHUNK_DATA_SIZE = 32760;
export const STS_CHUNK_PAGES = 4;
export const STS_CHUNK_HEADER_SIZE = 8;

/** Chunk written to disk. */
export class SharedTuplestoreChunk extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Number of tuples in this chunk. */
  get ntuples(): number { return this.$m.getI32(this.$o); }
  set ntuples(v: number) { this.$m.setI32(this.$o, v); }
  /** If overflow, how many including this one? */
  get overflow(): number { return this.$m.getI32(this.$o + 4); }
  set overflow(v: number) { this.$m.setI32(this.$o + 4, v); }
  data$at(i: number): number { return this.$m.getI8(this.$o + 8 + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + 8 + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set data(v: Ptr) { setArr(this.data, v, -1); }
  static of(p: any): SharedTuplestoreChunk { return p === null || p.constructor === SharedTuplestoreChunk ? p : p.$m !== undefined ? new SharedTuplestoreChunk(p.$m, p.$o) : asView(SharedTuplestoreChunk, p); }
  static at(p: Ptr, i: number): SharedTuplestoreChunk { return new SharedTuplestoreChunk(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedTuplestoreChunk { return new SharedTuplestoreChunk(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedTuplestoreChunk { const o = reserve(n); return new SharedTuplestoreChunk(reserved, o); }
  static palloc(n: number = 8): SharedTuplestoreChunk { const o = allocator.take(allocator.current(), n); return new SharedTuplestoreChunk(reserved, o); }
  static $size = 8;
}

/** Per-participant shared state. */
export class SharedTuplestoreParticipant extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Page number for next read. */
  get read_page(): BlockNumber { return this.$m.getU32(this.$o + 16); }
  set read_page(v: BlockNumber) { this.$m.setU32(this.$o + 16, v); }
  /** Number of pages written. */
  get npages(): BlockNumber { return this.$m.getU32(this.$o + 20); }
  set npages(v: BlockNumber) { this.$m.setU32(this.$o + 20, v); }
  /** Used only for assertions. */
  get writing(): boolean { return this.$m.getBool(this.$o + 24); }
  set writing(v: boolean) { this.$m.setBool(this.$o + 24, v); }
  static of(p: any): SharedTuplestoreParticipant { return p === null || p.constructor === SharedTuplestoreParticipant ? p : p.$m !== undefined ? new SharedTuplestoreParticipant(p.$m, p.$o) : asView(SharedTuplestoreParticipant, p); }
  static at(p: Ptr, i: number): SharedTuplestoreParticipant { return new SharedTuplestoreParticipant(p.$m, p.$o + i * 28); }
  static from(p: Ptr, n: number): SharedTuplestoreParticipant { return new SharedTuplestoreParticipant(p.$m, p.$o + n); }
  static alloc(n: number = 28): SharedTuplestoreParticipant { const o = reserve(n); return new SharedTuplestoreParticipant(reserved, o); }
  static palloc(n: number = 28): SharedTuplestoreParticipant { const o = allocator.take(allocator.current(), n); return new SharedTuplestoreParticipant(reserved, o); }
  static $size = 28;
}

/** The control object that lives in shared memory. */
export class SharedTuplestore extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Number of participants that can write. */
  get nparticipants(): number { return this.$m.getI32(this.$o); }
  set nparticipants(v: number) { this.$m.setI32(this.$o, v); }
  /** Flag bits from SHARED_TUPLESTORE_XXX */
  get flags(): number { return this.$m.getI32(this.$o + 4); }
  set flags(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** Size of per-tuple header. */
  get meta_data_size(): number { return this.$m.getUn64(this.$o + 8); }
  set meta_data_size(v: number) { this.$m.setUn64(this.$o + 8, v); }
  /** A name for this tuplestore. */
  name$at(i: number): number { return this.$m.getI8(this.$o + 16 + i); }
  name$put(i: number, v: number): number { this.$m.setI8(this.$o + 16 + i, v); return v; }
  get name(): Ptr { return new Ptr(this.$m, this.$o + 16); }
  set name(v: Ptr) { setArr(this.name, v, 64); }
  get participants(): SharedTuplestoreParticipant { return new SharedTuplestoreParticipant(this.$m, this.$o + 80); }
  set participants(v: SharedTuplestoreParticipant) { setArr(this.participants, v, -1); }
  static of(p: any): SharedTuplestore { return p === null || p.constructor === SharedTuplestore ? p : p.$m !== undefined ? new SharedTuplestore(p.$m, p.$o) : asView(SharedTuplestore, p); }
  static at(p: Ptr, i: number): SharedTuplestore { return new SharedTuplestore(p.$m, p.$o + i * 80); }
  static from(p: Ptr, n: number): SharedTuplestore { return new SharedTuplestore(p.$m, p.$o + n); }
  static alloc(n: number = 80): SharedTuplestore { const o = reserve(n); return new SharedTuplestore(reserved, o); }
  static palloc(n: number = 80): SharedTuplestore { const o = allocator.take(allocator.current(), n); return new SharedTuplestore(reserved, o); }
  static $size = 80;
}

/** Per-participant state that lives in backend-local memory. */
export class SharedTuplestoreAccessor extends Struct {
  /** My participant number. */
  participant: number = 0;
  /** The shared state. */
  sts: SharedTuplestore = null;
  /** The SharedFileSet holding files. */
  fileset: SharedFileSet = null;
  /** Memory context for buffers. */
  context: MemoryContextData = null;
  /** The current participant to read from. */
  read_participant: number = 0;
  /** The current file to read from. */
  read_file: BufFile = null;
  /** The number of tuples in chunk. */
  read_ntuples_available: number = 0;
  /** How many tuples have we read from chunk? */
  read_ntuples: number = 0;
  /** How many bytes have we read from chunk? */
  read_bytes: number = 0;
  /** A buffer for loading tuples. */
  read_buffer: Ptr = null;
  read_buffer_size: number = 0;
  /** Lowest block we'll consider reading. */
  read_next_page: BlockNumber = 0;
  /** Buffer for writing. */
  write_chunk: SharedTuplestoreChunk = null;
  /** The current file to write to. */
  write_file: BufFile = null;
  /** Current write pointer within chunk. */
  write_pointer: Ptr = null;
  /** One past the end of the current chunk. */
  write_end: Ptr = null;
  $copy(s: any): void { this.participant = s.participant; this.sts = s.sts; this.fileset = s.fileset; this.context = s.context; this.read_participant = s.read_participant; this.read_file = s.read_file; this.read_ntuples_available = s.read_ntuples_available; this.read_ntuples = s.read_ntuples; this.read_bytes = s.read_bytes; this.read_buffer = s.read_buffer; this.read_buffer_size = s.read_buffer_size; this.read_next_page = s.read_next_page; this.write_chunk = s.write_chunk; this.write_file = s.write_file; this.write_pointer = s.write_pointer; this.write_end = s.write_end; }
  $clear(): void { this.participant = 0; this.sts = null; this.fileset = null; this.context = null; this.read_participant = 0; this.read_file = null; this.read_ntuples_available = 0; this.read_ntuples = 0; this.read_bytes = 0; this.read_buffer = null; this.read_buffer_size = 0; this.read_next_page = 0; this.write_chunk = null; this.write_file = null; this.write_pointer = null; this.write_end = null; }
  static at(p: SharedTuplestoreAccessor, i: number): SharedTuplestoreAccessor { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["participant", 0, "i32", 0], ["sts", 8, "ptr", 0], ["fileset", 16, "ptr", 0], ["context", 24, "ptr", 0], ["read_participant", 32, "i32", 0], ["read_file", 40, "ptr", 0], ["read_ntuples_available", 48, "i32", 0], ["read_ntuples", 52, "i32", 0], ["read_bytes", 56, "un64", 0], ["read_buffer", 64, "ptr", 0], ["read_buffer_size", 72, "un64", 0], ["read_next_page", 80, "u32", 0], ["write_chunk", 88, "ptr", 0], ["write_file", 96, "ptr", 0], ["write_pointer", 104, "ptr", 0], ["write_end", 112, "ptr", 0]];
}

/** For error reports. */
const $c = 'sharedtuplestore.c';

// The size of chunks, in pages.  This is somewhat arbitrarily set to match
// the size of HASH_CHUNK, so that Parallel Hash obtains new chunks of tuples
// at approximately the same rate as it allocates new chunks of memory to
// insert them into.

// Chunk written to disk.

// Number of tuples in this chunk.

// If overflow, how many including this one?

// Per-participant shared state.

// Page number for next read.

// Number of pages written.

// Used only for assertions.

// The control object that lives in shared memory.

// Number of participants that can write.

// Flag bits from SHARED_TUPLESTORE_XXX

// Size of per-tuple header.

// A name for this tuplestore.

// Followed by per-participant shared state.

// Per-participant state that lives in backend-local memory.

// My participant number.

// The shared state.

// The SharedFileSet holding files.

// Memory context for buffers.

// State for reading.

// The current participant to read from.

// The current file to read from.

// The number of tuples in chunk.

// How many tuples have we read from chunk?

// How many bytes have we read from chunk?

// A buffer for loading tuples.

// Lowest block we'll consider reading.

// State for writing.

// Buffer for writing.

// The current file to write to.

// Current write pointer within chunk.

// One past the end of the current chunk.

/**
 * Return the amount of shared memory required to hold SharedTuplestore for a
 * given number of participants.
 */
export function sts_estimate(participants: number): number {
  return 80 /* participants */ + sizeof(SharedTuplestoreParticipant) * participants;
}

/**
 * Initialize a SharedTuplestore in existing shared memory.  There must be
 * space for sts_estimate(participants) bytes.  If flags includes the value
 * SHARED_TUPLESTORE_SINGLE_PASS, the files may in future be removed more
 * eagerly (but this isn't yet implemented).
 *
 * Tuples that are stored may optionally carry a piece of fixed sized
 * meta-data which will be retrieved along with the tuple.  This is useful for
 * the hash values used in multi-batch hash joins, but could have other
 * applications.
 *
 * The caller must supply a SharedFileSet, which is essentially a directory
 * that will be cleaned up automatically, and a name which must be unique
 * across all SharedTuplestores created in the same SharedFileSet.
 */
export function sts_initialize(sts: SharedTuplestore, participants: number, my_participant_number: number, meta_data_size: number, flags: number, fileset: SharedFileSet, name: Ptr): SharedTuplestoreAccessor {
  let accessor: SharedTuplestoreAccessor = null;
  let i: number = 0;
  sts.nparticipants = participants;
  sts.meta_data_size = meta_data_size;
  sts.flags = flags;
  if (strlen(name) > 63) {
    throw elog(21, $c, 142, 'sts_initialize')("SharedTuplestore name too long");
  }
  strcpy(sts.name, name);
  // Limit meta-data so it + tuple size always fits into a single chunk.
  // sts_puttuple() and sts_read_tuple() could be made to support scenarios
  // where that's not the case, but it's not currently required. If so,
  // meta-data size probably should be made variable, too.
  if (meta_data_size + 4 >= STS_CHUNK_DATA_SIZE) {
    throw elog(21, $c, 152, 'sts_initialize')("meta-data too long");
  }
  for (i = 0; i < participants; ++i) {
    LWLockInitialize(SharedTuplestoreParticipant.at(sts.participants, i), LWTRANCHE_SHARED_TUPLESTORE);
    SharedTuplestoreParticipant.at(sts.participants, i).read_page = 0;
    SharedTuplestoreParticipant.at(sts.participants, i).npages = 0;
    SharedTuplestoreParticipant.at(sts.participants, i).writing = false;
  }
  accessor = new SharedTuplestoreAccessor();
  accessor.participant = my_participant_number;
  accessor.sts = sts;
  accessor.fileset = fileset;
  accessor.context = CurrentMemoryContext;
  return accessor;
}

/**
 * Attach to a SharedTuplestore that has been initialized by another backend,
 * so that this backend can read and write tuples.
 */
export function sts_attach(sts: SharedTuplestore, my_participant_number: number, fileset: SharedFileSet): SharedTuplestoreAccessor {
  let accessor: SharedTuplestoreAccessor = null;
  accessor = new SharedTuplestoreAccessor();
  accessor.participant = my_participant_number;
  accessor.sts = sts;
  accessor.fileset = fileset;
  accessor.context = CurrentMemoryContext;
  return accessor;
}

export function sts_flush_chunk(accessor: SharedTuplestoreAccessor): void {
  let size: number = 0;
  size = STS_CHUNK_PAGES * BLCKSZ;
  BufFileWrite(accessor.write_file, accessor.write_chunk, size);
  memset(accessor.write_chunk, 0, size);
  accessor.write_pointer = accessor.write_chunk.data;
  SharedTuplestoreParticipant.at(accessor.sts.participants, accessor.participant).npages = (SharedTuplestoreParticipant.at(accessor.sts.participants, accessor.participant).npages + STS_CHUNK_PAGES) >>> 0;
}

/**
 * Finish writing tuples.  This must be called by all backends that have
 * written data before any backend begins reading it.
 */
export function sts_end_write(accessor: SharedTuplestoreAccessor): void {
  if (accessor.write_file !== null) {
    sts_flush_chunk(accessor);
    BufFileClose(accessor.write_file);
    pfree(accessor.write_chunk);
    accessor.write_chunk = null;
    accessor.write_file = null;
    SharedTuplestoreParticipant.at(accessor.sts.participants, accessor.participant).writing = false;
  }
}

/**
 * Prepare to rescan.  Only one participant must call this.  After it returns,
 * all participants may call sts_begin_parallel_scan() and then loop over
 * sts_parallel_scan_next().  This function must not be called concurrently
 * with a scan, and synchronization to avoid that is the caller's
 * responsibility.
 */
export function sts_reinitialize(accessor: SharedTuplestoreAccessor): void {
  let i: number = 0;
  // Reset the shared read head for all participants' files.  Also set the
  // initial chunk size to the minimum (any increases from that size will be
  // recorded in chunk_expansion_log).
  for (i = 0; i < accessor.sts.nparticipants; ++i) {
    SharedTuplestoreParticipant.at(accessor.sts.participants, i).read_page = 0;
  }
}

/** Begin scanning the contents in parallel. */
export function sts_begin_parallel_scan(accessor: SharedTuplestoreAccessor): void {
  let i: number = 0;
  // End any existing scan that was in progress.
  sts_end_parallel_scan(accessor);
  // Any backend that might have written into this shared tuplestore must
  // have called sts_end_write(), so that all buffers are flushed and the
  // files have stopped growing.
  for (i = 0; i < accessor.sts.nparticipants; ++i) {
  }
  // We will start out reading the file that THIS backend wrote.  There may
  // be some caching locality advantage to that.
  accessor.read_participant = accessor.participant;
  accessor.read_file = null;
  accessor.read_next_page = 0;
}

/** Finish a parallel scan, freeing associated backend-local resources. */
export function sts_end_parallel_scan(accessor: SharedTuplestoreAccessor): void {
  // Here we could delete all files if SHARED_TUPLESTORE_SINGLE_PASS, but
  // we'd probably need a reference count of current parallel scanners so we
  // could safely do it only when the reference count reaches zero.
  if (accessor.read_file !== null) {
    BufFileClose(accessor.read_file);
    accessor.read_file = null;
  }
}

/**
 * Write a tuple.  If a meta-data size was provided to sts_initialize, then a
 * pointer to meta data of that size must be provided.
 */
export function sts_puttuple(accessor: SharedTuplestoreAccessor, meta_data: any, tuple: MinimalTupleData): void {
  let size: number = 0;
  // Do we have our own file yet?
  if (accessor.write_file === null) {
    let participant: SharedTuplestoreParticipant = null;
    let oldcxt: MemoryContextData = null;
    const name = newBytes(1024);
    // Create one.  Only this backend will write into it.
    sts_filename(name, accessor, accessor.participant);
    oldcxt = MemoryContextSwitchTo(accessor.context);
    accessor.write_file = BufFileCreateFileSet(accessor.fileset, name);
    MemoryContextSwitchTo(oldcxt);
    // Set up the shared state for this backend's file.
    participant = SharedTuplestoreParticipant.at(accessor.sts.participants, accessor.participant);
    participant.writing = true; // for assertions only
  }
  // Do we have space?
  size = accessor.sts.meta_data_size + tuple.t_len;
  if (accessor.write_pointer === null || accessor.write_pointer.$add(size).$o > accessor.write_end.$o) {
    if (accessor.write_chunk === null) {
      // First time through.  Allocate chunk.
      accessor.write_chunk = SharedTuplestoreChunk.allocIn(accessor.context, STS_CHUNK_PAGES * BLCKSZ);
      accessor.write_chunk.ntuples = 0;
      accessor.write_pointer = accessor.write_chunk.data;
      accessor.write_end = accessor.write_chunk.$add(STS_CHUNK_PAGES * BLCKSZ);
    } else {
      // See if flushing helps.
      sts_flush_chunk(accessor);
    }
    // It may still not be enough in the case of a gigantic tuple.
    if (accessor.write_pointer.$add(size).$o > accessor.write_end.$o) {
      let written: number = 0;
      // We'll write the beginning of the oversized tuple, and then
      // write the rest in some number of 'overflow' chunks.
      //
      // sts_initialize() verifies that the size of the tuple +
      // meta-data always fits into a chunk. Because the chunk has been
      // flushed above, we can be sure to have all of a chunk's usable
      // space available.
      // Write the meta-data as one chunk.
      if (accessor.sts.meta_data_size > 0) {
        copyAs(accessor.write_pointer, "mem", meta_data, "any", accessor.sts.meta_data_size);
      }
      // Write as much of the tuple as we can fit. This includes the
      // tuple's size at the start.
      written = accessor.write_end.$o - accessor.write_pointer.$o - accessor.sts.meta_data_size;
      memcpy(accessor.write_pointer.$add(accessor.sts.meta_data_size), tuple, written);
      ++accessor.write_chunk.ntuples;
      size -= accessor.sts.meta_data_size;
      size -= written;
      // Now write as many overflow chunks as we need for the rest.
      while (size > 0) {
        let written_this_chunk: number = 0;
        sts_flush_chunk(accessor);
        // How many overflow chunks to go?  This will allow readers to
        // skip all of them at once instead of reading each one.
        accessor.write_chunk.overflow = Math.trunc((size + STS_CHUNK_DATA_SIZE - 1) / STS_CHUNK_DATA_SIZE) | 0;
        written_this_chunk = accessor.write_end.$o - accessor.write_pointer.$o < size ? accessor.write_end.$o - accessor.write_pointer.$o : size;
        memcpy(accessor.write_pointer, tuple.$add(written), written_this_chunk);
        accessor.write_pointer = accessor.write_pointer.$add(written_this_chunk);
        size -= written_this_chunk;
        written += written_this_chunk;
      }
      return;
    }
  }
  // Copy meta-data and tuple into buffer.
  if (accessor.sts.meta_data_size > 0) {
    copyAs(accessor.write_pointer, "mem", meta_data, "any", accessor.sts.meta_data_size);
  }
  memcpy(accessor.write_pointer.$add(accessor.sts.meta_data_size), tuple, tuple.t_len);
  accessor.write_pointer = accessor.write_pointer.$add(size);
  ++accessor.write_chunk.ntuples;
}

export function sts_read_tuple(accessor: SharedTuplestoreAccessor, meta_data: any): MinimalTupleData {
  let $tmp: Ptr;
  let tuple: MinimalTupleData = null;
  const size = scalarBox("u32", 0);
  let remaining_size: number = 0;
  let this_chunk_size: number = 0;
  let destination$: Mem = null, destination = 0;
  // We'll keep track of bytes read from this chunk so that we can detect an
  // overflowing tuple and switch to reading overflow pages.
  if (accessor.sts.meta_data_size > 0) {
    BufFileReadExact(accessor.read_file, meta_data, accessor.sts.meta_data_size);
    accessor.read_bytes += accessor.sts.meta_data_size;
  }
  BufFileReadExact(accessor.read_file, typed(size, "u32"), 4);
  accessor.read_bytes += 4;
  if (size[0] > accessor.read_buffer_size) {
    let new_read_buffer_size: number = 0;
    if (accessor.read_buffer !== null) {
      pfree(accessor.read_buffer);
    }
    new_read_buffer_size = size[0] > accessor.read_buffer_size * 2 ? size[0] : accessor.read_buffer_size * 2;
    accessor.read_buffer = MemoryContextAlloc(accessor.context, new_read_buffer_size);
    accessor.read_buffer_size = new_read_buffer_size;
  }
  remaining_size = size[0] - 4;
  this_chunk_size = remaining_size < 32768 - accessor.read_bytes ? remaining_size : 32768 - accessor.read_bytes;
  destination$ = memOf($tmp = accessor.read_buffer.$add(4)), destination = offOf($tmp);
  BufFileReadExact(accessor.read_file, ptrTo(destination$, destination), this_chunk_size);
  accessor.read_bytes += this_chunk_size;
  remaining_size -= this_chunk_size;
  destination += this_chunk_size;
  ++accessor.read_ntuples;
  // Check if we need to read any overflow chunks.
  while (remaining_size > 0) {
    // We are now positioned at the start of an overflow chunk.
    const chunk_header = SharedTuplestoreChunk.alloc();
    BufFileReadExact(accessor.read_file, chunk_header, STS_CHUNK_HEADER_SIZE);
    accessor.read_bytes = STS_CHUNK_HEADER_SIZE;
    if (chunk_header.overflow === 0) {
      throw ereport(21, $c, 464, 'sts_read_tuple')(errcode_for_file_access(), errmsg("unexpected chunk in shared tuplestore temporary file"), errdetail_internal("Expected overflow chunk."));
    }
    accessor.read_next_page = (accessor.read_next_page + STS_CHUNK_PAGES) >>> 0;
    this_chunk_size = remaining_size < 32760 ? remaining_size : 32760;
    BufFileReadExact(accessor.read_file, ptrTo(destination$, destination), this_chunk_size);
    accessor.read_bytes += this_chunk_size;
    remaining_size -= this_chunk_size;
    destination += this_chunk_size;
    // These will be used to count regular tuples following the oversized
    // tuple that spilled into this overflow chunk.
    accessor.read_ntuples = 0;
    accessor.read_ntuples_available = chunk_header.ntuples;
  }
  tuple = MinimalTupleData.of(accessor.read_buffer);
  tuple.t_len = size[0];
  return tuple;
}

/** Get the next tuple in the current parallel scan. */
export function sts_parallel_scan_next(accessor: SharedTuplestoreAccessor, meta_data: any): MinimalTupleData {
  let p: SharedTuplestoreParticipant = null;
  let read_page: BlockNumber = 0;
  let eof: boolean = false;
  for (;;) {
    // Can we read more tuples from the current chunk?
    if (accessor.read_ntuples < accessor.read_ntuples_available) {
      return sts_read_tuple(accessor, meta_data);
    }
    // Find the location of a new chunk to read.
    p = SharedTuplestoreParticipant.at(accessor.sts.participants, accessor.read_participant);
    LWLockAcquire(p, LW_EXCLUSIVE);
    // We can skip directly past overflow pages we know about.
    if (p.read_page < accessor.read_next_page) {
      p.read_page = accessor.read_next_page;
    }
    eof = p.read_page >= p.npages;
    if (!eof) {
      // Claim the next chunk.
      read_page = p.read_page;
      // Advance the read head for the next reader.
      p.read_page = (p.read_page + STS_CHUNK_PAGES) >>> 0;
      accessor.read_next_page = p.read_page;
    }
    LWLockRelease(p);
    if (!eof) {
      // Make sure we have the file open.
      if (accessor.read_file === null) {
        let oldcxt: MemoryContextData = null;
        const name = newBytes(1024);
        sts_filename(name, accessor, accessor.read_participant);
        oldcxt = MemoryContextSwitchTo(accessor.context);
        accessor.read_file = BufFileOpenFileSet(accessor.fileset, name, O_RDONLY, false);
        MemoryContextSwitchTo(oldcxt);
      }
      // Seek and load the chunk header.
      if (BufFileSeekBlock(accessor.read_file, BigInt(read_page)) !== 0) {
        throw ereport(21, $c, 546, 'sts_parallel_scan_next')(errcode_for_file_access(), errmsg("could not seek to block %u in shared tuplestore temporary file", read_page));
      }
      const chunk_header = SharedTuplestoreChunk.alloc();
      BufFileReadExact(accessor.read_file, chunk_header, STS_CHUNK_HEADER_SIZE);
      // If this is an overflow chunk, we skip it and any following
      // overflow chunks all at once.
      if (chunk_header.overflow > 0) {
        accessor.read_next_page = (read_page + (chunk_header.overflow * STS_CHUNK_PAGES >>> 0)) >>> 0;
        continue;
      }
      accessor.read_ntuples = 0;
      accessor.read_ntuples_available = chunk_header.ntuples;
      accessor.read_bytes = STS_CHUNK_HEADER_SIZE;
      // Go around again, so we can get a tuple from this chunk.
    } else {
      if (accessor.read_file !== null) {
        BufFileClose(accessor.read_file);
        accessor.read_file = null;
      }
      // Try the next participant's file.  If we've gone full circle,
      // we're done.
      accessor.read_participant = (accessor.read_participant + 1) % accessor.sts.nparticipants;
      if (accessor.read_participant === accessor.participant) {
        break;
      }
      accessor.read_next_page = 0;
      // Go around again, so we can get a chunk from this file.
    }
  }
  return null;
}

/** Create the name used for the BufFile that a given participant will write. */
export function sts_filename(name: Ptr, accessor: SharedTuplestoreAccessor, participant: number): void {
  pg_snprintf(name, MAXPGPATH, "%s.p%d", accessor.sts.name, participant);
}
