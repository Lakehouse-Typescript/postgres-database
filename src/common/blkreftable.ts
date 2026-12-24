// blkreftable.c
//   Block reference tables.
//
// A block reference table is used to keep track of which blocks have
// been modified by WAL records within a certain LSN range.
//
// For each relation fork, we keep track of all blocks that have appeared
// in block reference in the WAL. We also keep track of the "limit block",
// which is the smallest relation length in blocks known to have occurred
// during that range of WAL records.  This should be set to 0 if the relation
// fork is created or destroyed, and to the post-truncation length if
// truncated.
//
// Whenever we set the limit block, we also forget about any modified blocks
// beyond that point. Those blocks don't exist any more. Such blocks can
// later be marked as modified again; if that happens, it means the relation
// was re-extended.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// src/common/blkreftable.c
import { CurrentMemoryContext } from '../backend/utils/mmgr/mcxt.ts';
import { PG_UINT64_MAX } from '../include/c.ts';
import { BLOCKREFTABLE_MAGIC } from '../include/common/blkreftable.ts';
import { MAX_FORKNUM } from '../include/common/relpath.ts';
import { blockreftable_hash, blockreftable_iterator } from '../include/lib/generated_types.ts';
import { pg_nextpower2_64 } from '../include/port/pg_bitutils.inline.ts';
import { InvalidBlockNumber } from '../include/storage/block.ts';
import { RelFileLocator } from '../include/storage/relfilelocator.ts';
import { MaxAllocSize } from '../include/utils/memutils.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../include/utils/palloc.inline.ts';
import { Arr, Layout, Mem, Ptr, Struct, allocObjs, allocator, asView, assignAs, bare, cloneAs, compareAs, copyAs, elemAt, fillAs, memcmp, memcpy, memset, newArray, newBytes, numbers, objBytes, reallocArr, reserve, reserved, scalarBox, setArr, setPlain, sizeof, struct, subArr, typed, zeroArr } from '../runtime/c.ts';
import { elog } from '../runtime/error.ts';
import { MemoryContextAllocExtended, pfree } from '../runtime/memory.ts';
import { pg_qsort } from '../runtime/sort.ts';
import { hash_bytes, pg_comp_crc32c_sb8 } from '../runtime/sums.ts';
import type { io_callback_fn, report_error_fn } from '../include/common/blkreftable.ts';
import type { ForkNumber } from '../include/common/relpath.ts';
import type { MemoryContextData } from '../include/nodes/memnodes.ts';
import type { pg_crc32c } from '../include/port/pg_crc32c.ts';
import type { BlockNumber } from '../include/storage/block.ts';

export const BLOCKS_PER_CHUNK = 65536;
export const MAX_ENTRIES_PER_CHUNK = 4096;
export const BLOCKS_PER_ENTRY = 16;
export const INITIAL_ENTRIES_PER_CHUNK = 16;
export const BUFSIZE = 65536;
export const SH_STATUS_IN_USE = 1;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;
export const SH_STATUS_EMPTY = 0;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

/**
 * A block reference table keeps track of the status of each relation
 * fork individually.
 */
export class BlockRefTableKey extends Struct {
  rlocator: RelFileLocator = RelFileLocator.alloc();
  forknum: ForkNumber = 0;
  $copy(s: any): void { this.rlocator.$set(s.rlocator); this.forknum = s.forknum; }
  $clear(): void { memset(this.rlocator, 0, RelFileLocator.$size); this.forknum = 0; }
  static at(p: BlockRefTableKey, i: number): BlockRefTableKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["rlocator", 0, "mem", 0, () => RelFileLocator], ["forknum", 12, "e32", 0]];
}

/**
 * State for one relation fork.
 *
 * 'rlocator' and 'forknum' identify the relation fork to which this entry
 * pertains.
 *
 * 'limit_block' is the shortest known length of the relation in blocks
 * within the LSN range covered by a particular block reference table.
 * It should be set to 0 if the relation fork is created or dropped. If the
 * relation fork is truncated, it should be set to the number of blocks that
 * remain after truncation.
 *
 * 'nchunks' is the allocated length of each of the three arrays that follow.
 * We can only represent the status of block numbers less than nchunks *
 * BLOCKS_PER_CHUNK.
 *
 * 'chunk_size' is an array storing the allocated size of each chunk.
 *
 * 'chunk_usage' is an array storing the number of elements used in each
 * chunk. If that value is less than MAX_ENTRIES_PER_CHUNK, the corresponding
 * chunk is used as an array; else the corresponding chunk is used as a bitmap.
 * When used as a bitmap, the least significant bit of the first array element
 * is the status of the lowest-numbered block covered by this chunk.
 *
 * 'chunk_data' is the array of chunks.
 */
export class BlockRefTableEntry extends bare(BlockRefTableKey) {
  limit_block: BlockNumber = 0;
  status: number = 0;
  nchunks: number = 0;
  chunk_size: Arr<number> = null;
  chunk_usage: Arr<number> = null;
  chunk_data: Arr<Arr<number>> = null;
  constructor() { super(); this.rlocator = RelFileLocator.alloc(); this.forknum = 0; }
  $copy(s: any): void { super.$copy(s); this.limit_block = s.limit_block; this.status = s.status; this.nchunks = s.nchunks; this.chunk_size = s.chunk_size; this.chunk_usage = s.chunk_usage; this.chunk_data = s.chunk_data; }
  $clear(): void { super.$clear(); this.limit_block = 0; this.status = 0; this.nchunks = 0; this.chunk_size = null; this.chunk_usage = null; this.chunk_data = null; }
  static at(p: BlockRefTableEntry, i: number): BlockRefTableEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["limit_block", 16, "u32", 0], ["status", 20, "i8", 0], ["nchunks", 24, "u32", 0], ["chunk_size", 32, "ptr", 0], ["chunk_usage", 40, "ptr", 0], ["chunk_data", 48, "ptr", 0]];
}

/**
 * A block reference table is basically just the hash table, but we don't
 * want to expose that to outside callers.
 *
 * We keep track of the memory context in use explicitly too, so that it's
 * easy to place all of our allocations in the same context.
 */
export class BlockRefTable extends Struct {
  hash: blockreftable_hash = null;
  mcxt: MemoryContextData = null;
  $copy(s: any): void { this.hash = s.hash; this.mcxt = s.mcxt; }
  $clear(): void { this.hash = null; this.mcxt = null; }
  static at(p: BlockRefTable, i: number): BlockRefTable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["hash", 0, "ptr", 0], ["mcxt", 8, "ptr", 0]];
}

/** On-disk serialization format for block reference table entries. */
export class BlockRefTableSerializedEntry extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get forknum(): ForkNumber { return this.$m.getI32(this.$o + 12); }
  set forknum(v: ForkNumber) { this.$m.setI32(this.$o + 12, v); }
  get limit_block(): BlockNumber { return this.$m.getU32(this.$o + 16); }
  set limit_block(v: BlockNumber) { this.$m.setU32(this.$o + 16, v); }
  get nchunks(): number { return this.$m.getU32(this.$o + 20); }
  set nchunks(v: number) { this.$m.setU32(this.$o + 20, v); }
  static of(p: any): BlockRefTableSerializedEntry { return p === null || p.constructor === BlockRefTableSerializedEntry ? p : p.$m !== undefined ? new BlockRefTableSerializedEntry(p.$m, p.$o) : asView(BlockRefTableSerializedEntry, p); }
  static at(p: Ptr, i: number): BlockRefTableSerializedEntry { return new BlockRefTableSerializedEntry(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): BlockRefTableSerializedEntry { return new BlockRefTableSerializedEntry(p.$m, p.$o + n); }
  static alloc(n: number = 24): BlockRefTableSerializedEntry { const o = reserve(n); return new BlockRefTableSerializedEntry(reserved, o); }
  static palloc(n: number = 24): BlockRefTableSerializedEntry { const o = allocator.take(allocator.current(), n); return new BlockRefTableSerializedEntry(reserved, o); }
  static $size = 24;
}

/** Ad-hoc buffer for file I/O. */
export class BlockRefTableBuffer extends Struct {
  io_callback: io_callback_fn = null;
  io_callback_arg: any = null;
  data: Ptr = newBytes(65536);
  used: number = 0;
  cursor: number = 0;
  crc: pg_crc32c = 0;
  $copy(s: any): void { this.io_callback = s.io_callback; this.io_callback_arg = s.io_callback_arg; setArr(this.data, s.data, 65536); this.used = s.used; this.cursor = s.cursor; this.crc = s.crc; }
  $clear(): void { this.io_callback = null; this.io_callback_arg = null; zeroArr(this.data, "mem", 65536, null); this.used = 0; this.cursor = 0; this.crc = 0; }
  static at(p: BlockRefTableBuffer, i: number): BlockRefTableBuffer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 65568;
  static $layout: Layout = [["io_callback", 0, "ptr", 0], ["io_callback_arg", 8, "ptr", 0], ["data", 16, "mem[]", 65536], ["used", 65552, "i32", 0], ["cursor", 65556, "i32", 0], ["crc", 65560, "u32", 0]];
}

/**
 * State for keeping track of progress while incrementally reading a block
 * table reference file from disk.
 *
 * total_chunks means the number of chunks for the RelFileLocator/ForkNumber
 * combination that is currently being read, and consumed_chunks is the number
 * of those that have been read. (We always read all the information for
 * a single chunk at one time, so we don't need to be able to represent the
 * state where a chunk has been partially read.)
 *
 * chunk_size is the array of chunk sizes. The length is given by total_chunks.
 *
 * chunk_data holds the current chunk.
 *
 * chunk_position helps us figure out how much progress we've made in returning
 * the block numbers for the current chunk to the caller. If the chunk is a
 * bitmap, it's the number of bits we've scanned; otherwise, it's the number
 * of chunk entries we've scanned.
 */
export class BlockRefTableReader extends bare(BlockRefTableBuffer) {
  error_filename: Ptr = null;
  error_callback: report_error_fn = null;
  error_callback_arg: any = null;
  total_chunks: number = 0;
  consumed_chunks: number = 0;
  chunk_size: Arr<number> = null;
  chunk_data: Arr<number> = numbers(Uint16Array, 4096);
  chunk_position: number = 0;
  constructor() { super(); this.io_callback = null; this.io_callback_arg = null; this.data = newBytes(65536); this.used = 0; this.cursor = 0; this.crc = 0; }
  $copy(s: any): void { super.$copy(s); this.error_filename = s.error_filename; this.error_callback = s.error_callback; this.error_callback_arg = s.error_callback_arg; this.total_chunks = s.total_chunks; this.consumed_chunks = s.consumed_chunks; this.chunk_size = s.chunk_size; setArr(this.chunk_data, s.chunk_data, 4096); this.chunk_position = s.chunk_position; }
  $clear(): void { super.$clear(); this.error_filename = null; this.error_callback = null; this.error_callback_arg = null; this.total_chunks = 0; this.consumed_chunks = 0; this.chunk_size = null; zeroArr(this.chunk_data, "u16", 4096, null); this.chunk_position = 0; }
  static at(p: BlockRefTableReader, i: number): BlockRefTableReader { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 73808;
  static $layout: Layout = [["error_filename", 65568, "ptr", 0], ["error_callback", 65576, "ptr", 0], ["error_callback_arg", 65584, "ptr", 0], ["total_chunks", 65592, "u32", 0], ["consumed_chunks", 65596, "u32", 0], ["chunk_size", 65600, "ptr", 0], ["chunk_data", 65608, "u16[]", 4096], ["chunk_position", 73800, "u32", 0]];
}

/**
 * State for keeping track of progress while incrementally writing a block
 * reference table file to disk.
 */
export class BlockRefTableWriter extends bare(BlockRefTableBuffer) {
  constructor() { super(); this.io_callback = null; this.io_callback_arg = null; this.data = newBytes(65536); this.used = 0; this.cursor = 0; this.crc = 0; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: BlockRefTableWriter, i: number): BlockRefTableWriter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 65568;
  static $layout: Layout = [];
}

export function blockreftable_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 56n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'blockreftable_compute_size')("hash table too large");
  }
  return size;
}

export function blockreftable_update_parameters(tb: blockreftable_hash, newsize: bigint): void {
  const size: bigint = blockreftable_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function blockreftable_initial_bucket(tb: blockreftable_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function blockreftable_next(tb: blockreftable_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function blockreftable_prev(tb: blockreftable_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function blockreftable_distance(tb: blockreftable_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function blockreftable_entry_hash(tb: blockreftable_hash, entry: BlockRefTableEntry): number {
  return hash_bytes(objBytes(entry, BlockRefTableKey.$size), BlockRefTableKey.$size);
}

export function blockreftable_allocate(type: blockreftable_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function blockreftable_free(type: blockreftable_hash, pointer: any): void {
  pfree(pointer);
}

export function blockreftable_create(ctx: MemoryContextData, nelements: number, private_data: any): blockreftable_hash {
  let tb: blockreftable_hash = null;
  let size: bigint = 0n;
  tb = new blockreftable_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = blockreftable_compute_size(size);
  tb.data = allocObjs(BlockRefTableEntry, Number(size));
  blockreftable_update_parameters(tb, size);
  return tb;
}

export function blockreftable_grow(tb: blockreftable_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: BlockRefTableEntry = tb.data;
  let newdata: BlockRefTableEntry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = blockreftable_compute_size(newsize);
  tb.data = allocObjs(BlockRefTableEntry, Number(newsize));
  blockreftable_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: BlockRefTableEntry = BlockRefTableEntry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = blockreftable_entry_hash(tb, oldentry);
    optimal = blockreftable_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: BlockRefTableEntry = BlockRefTableEntry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: BlockRefTableEntry = null;
      hash = blockreftable_entry_hash(tb, oldentry);
      startelem2 = blockreftable_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = BlockRefTableEntry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = blockreftable_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  blockreftable_free(tb, olddata);
}

export function blockreftable_insert_hash_internal(tb: blockreftable_hash, key: BlockRefTableKey, hash: number, found: Arr<boolean>): BlockRefTableEntry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: BlockRefTableEntry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'blockreftable_insert_hash_internal')("hash table size exceeded");
      }
      blockreftable_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = blockreftable_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: BlockRefTableEntry = BlockRefTableEntry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        assignAs(BlockRefTableKey, entry, key);
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (compareAs(entry, "obj", key, "obj", BlockRefTableKey.$size) === 0) {
        found[0] = true;
        return entry;
      }
      curhash = blockreftable_entry_hash(tb, entry);
      curoptimal = blockreftable_initial_bucket(tb, curhash);
      curdist = blockreftable_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: BlockRefTableEntry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: BlockRefTableEntry = null;
          emptyelem = blockreftable_next(tb, emptyelem, startelem);
          emptyentry = BlockRefTableEntry.at(data, emptyelem);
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
          let moveentry: BlockRefTableEntry = null;
          moveelem = blockreftable_prev(tb, moveelem, startelem);
          moveentry = BlockRefTableEntry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        assignAs(BlockRefTableKey, entry, key);
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = blockreftable_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function blockreftable_insert(tb: blockreftable_hash, key: BlockRefTableKey, found: Arr<boolean>): BlockRefTableEntry {
  const hash: number = hash_bytes(objBytes(key, BlockRefTableKey.$size), BlockRefTableKey.$size);
  return blockreftable_insert_hash_internal(tb, cloneAs(BlockRefTableKey, key), hash, found);
}

export function blockreftable_lookup_hash_internal(tb: blockreftable_hash, key: BlockRefTableKey, hash: number): BlockRefTableEntry {
  const startelem: number = blockreftable_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: BlockRefTableEntry = BlockRefTableEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return null;
    }
    if (compareAs(entry, "obj", key, "obj", BlockRefTableKey.$size) === 0) {
      return entry;
    }
    curelem = blockreftable_next(tb, curelem, startelem);
  }
}

export function blockreftable_lookup(tb: blockreftable_hash, key: BlockRefTableKey): BlockRefTableEntry {
  const hash: number = hash_bytes(objBytes(key, BlockRefTableKey.$size), BlockRefTableKey.$size);
  return blockreftable_lookup_hash_internal(tb, cloneAs(BlockRefTableKey, key), hash);
}

export function blockreftable_start_iterate(tb: blockreftable_hash, iter: blockreftable_iterator): void {
  let startelem: bigint = 18446744073709551615n;
  for (let i: number = 0; BigInt(i) < tb.size; i++) {
    const entry: BlockRefTableEntry = BlockRefTableEntry.at(tb.data, i);
    if (entry.status !== SH_STATUS_IN_USE) {
      startelem = BigInt(i);
      break;
    }
  }
  iter.cur = Number(BigInt.asUintN(32, startelem));
  iter.end = iter.cur;
  iter.done = false;
}

export function blockreftable_iterate(tb: blockreftable_hash, iter: blockreftable_iterator): BlockRefTableEntry {
  while (!iter.done) {
    let elem: BlockRefTableEntry = null;
    elem = BlockRefTableEntry.at(tb.data, iter.cur);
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

// A block reference table keeps track of the status of each relation
// fork individually.

// We could need to store data either for a relation in which only a
// tiny fraction of the blocks have been modified or for a relation in
// which nearly every block has been modified, and we want a
// space-efficient representation in both cases. To accomplish this,
// we divide the relation into chunks of 2^16 blocks and choose between
// an array representation and a bitmap representation for each chunk.
//
// When the number of modified blocks in a given chunk is small, we
// essentially store an array of block numbers, but we need not store the
// entire block number: instead, we store each block number as a 2-byte
// offset from the start of the chunk.
//
// When the number of modified blocks in a given chunk is large, we switch
// to a bitmap representation.
//
// These same basic representational choices are used both when a block
// reference table is stored in memory and when it is serialized to disk.
//
// In the in-memory representation, we initially allocate each chunk with
// space for a number of entries given by INITIAL_ENTRIES_PER_CHUNK and
// increase that as necessary until we reach MAX_ENTRIES_PER_CHUNK.
// Any chunk whose allocated size reaches MAX_ENTRIES_PER_CHUNK is converted
// to a bitmap, and thus never needs to grow further.

// State for one relation fork.
//
// 'rlocator' and 'forknum' identify the relation fork to which this entry
// pertains.
//
// 'limit_block' is the shortest known length of the relation in blocks
// within the LSN range covered by a particular block reference table.
// It should be set to 0 if the relation fork is created or dropped. If the
// relation fork is truncated, it should be set to the number of blocks that
// remain after truncation.
//
// 'nchunks' is the allocated length of each of the three arrays that follow.
// We can only represent the status of block numbers less than nchunks *
// BLOCKS_PER_CHUNK.
//
// 'chunk_size' is an array storing the allocated size of each chunk.
//
// 'chunk_usage' is an array storing the number of elements used in each
// chunk. If that value is less than MAX_ENTRIES_PER_CHUNK, the corresponding
// chunk is used as an array; else the corresponding chunk is used as a bitmap.
// When used as a bitmap, the least significant bit of the first array element
// is the status of the lowest-numbered block covered by this chunk.
//
// 'chunk_data' is the array of chunks.

// Declare and define a hash table over type BlockRefTableEntry.

// A block reference table is basically just the hash table, but we don't
// want to expose that to outside callers.
//
// We keep track of the memory context in use explicitly too, so that it's
// easy to place all of our allocations in the same context.

// On-disk serialization format for block reference table entries.

// Buffer size, so that we avoid doing many small I/Os.

// Ad-hoc buffer for file I/O.

// State for keeping track of progress while incrementally reading a block
// table reference file from disk.
//
// total_chunks means the number of chunks for the RelFileLocator/ForkNumber
// combination that is currently being read, and consumed_chunks is the number
// of those that have been read. (We always read all the information for
// a single chunk at one time, so we don't need to be able to represent the
// state where a chunk has been partially read.)
//
// chunk_size is the array of chunk sizes. The length is given by total_chunks.
//
// chunk_data holds the current chunk.
//
// chunk_position helps us figure out how much progress we've made in returning
// the block numbers for the current chunk to the caller. If the chunk is a
// bitmap, it's the number of bits we've scanned; otherwise, it's the number
// of chunk entries we've scanned.

// State for keeping track of progress while incrementally writing a block
// reference table file to disk.

// Function prototypes.

/** Create an empty block reference table. */
export function CreateEmptyBlockRefTable(): BlockRefTable {
  const brtab: BlockRefTable = new BlockRefTable();
  // Even completely empty database has a few hundred relation forks, so it
  // seems best to size the hash on the assumption that we're going to have
  // at least a few thousand entries.
  brtab.mcxt = CurrentMemoryContext;
  brtab.hash = blockreftable_create(brtab.mcxt, 4096, null);
  return brtab;
}

/**
 * Set the "limit block" for a relation fork and forget any modified blocks
 * with equal or higher block numbers.
 *
 * The "limit block" is the shortest known length of the relation within the
 * range of WAL records covered by this block reference table.
 */
export function BlockRefTableSetLimitBlock(brtab: BlockRefTable, rlocator: RelFileLocator, forknum: ForkNumber, limit_block: BlockNumber): void {
  let brtentry: BlockRefTableEntry = null;
  // make sure any padding is zero
  const found = [false];
  const key = struct(BlockRefTableKey, { rlocator: { spcOid: 0 } });
  memcpy(key.rlocator, rlocator, RelFileLocator.$size);
  key.forknum = forknum;
  brtentry = blockreftable_insert(brtab.hash, cloneAs(BlockRefTableKey, key), found);
  if (!found[0]) {
    // We have no existing data about this relation fork, so just record
    // the limit_block value supplied by the caller, and make sure other
    // parts of the entry are properly initialized.
    brtentry.limit_block = limit_block;
    brtentry.nchunks = 0;
    brtentry.chunk_size = null;
    brtentry.chunk_usage = null;
    brtentry.chunk_data = null;
    return;
  }
  BlockRefTableEntrySetLimitBlock(brtentry, limit_block);
}

/** Mark a block in a given relation fork as known to have been modified. */
export function BlockRefTableMarkBlockModified(brtab: BlockRefTable, rlocator: RelFileLocator, forknum: ForkNumber, blknum: BlockNumber): void {
  let brtentry: BlockRefTableEntry = null;
  // make sure any padding is zero
  const found = [false];
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(brtab.mcxt);
  const key = struct(BlockRefTableKey, { rlocator: { spcOid: 0 } });
  memcpy(key.rlocator, rlocator, RelFileLocator.$size);
  key.forknum = forknum;
  brtentry = blockreftable_insert(brtab.hash, cloneAs(BlockRefTableKey, key), found);
  if (!found[0]) {
    // We want to set the initial limit block value to something higher
    // than any legal block number. InvalidBlockNumber fits the bill.
    brtentry.limit_block = InvalidBlockNumber;
    brtentry.nchunks = 0;
    brtentry.chunk_size = null;
    brtentry.chunk_usage = null;
    brtentry.chunk_data = null;
  }
  BlockRefTableEntryMarkBlockModified(brtentry, forknum, blknum);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Get an entry from a block reference table.
 *
 * If the entry does not exist, this function returns NULL. Otherwise, it
 * returns the entry and sets *limit_block to the value from the entry.
 */
export function BlockRefTableGetEntry(brtab: BlockRefTable, rlocator: RelFileLocator, forknum: ForkNumber, limit_block: Arr<BlockNumber>): BlockRefTableEntry {
  // make sure any padding is zero
  let entry: BlockRefTableEntry = null;
  const key = struct(BlockRefTableKey, { rlocator: { spcOid: 0 } });
  memcpy(key.rlocator, rlocator, RelFileLocator.$size);
  key.forknum = forknum;
  entry = blockreftable_lookup(brtab.hash, cloneAs(BlockRefTableKey, key));
  if (entry !== null) {
    limit_block[0] = entry.limit_block;
  }
  return entry;
}

/**
 * Get block numbers from a table entry.
 *
 * 'blocks' must point to enough space to hold at least 'nblocks' block
 * numbers, and any block numbers we manage to get will be written there.
 * The return value is the number of block numbers actually written.
 *
 * We do not return block numbers unless they are greater than or equal to
 * start_blkno and strictly less than stop_blkno.
 */
export function BlockRefTableEntryGetBlocks(entry: BlockRefTableEntry, start_blkno: BlockNumber, stop_blkno: BlockNumber, blocks: Arr<BlockNumber>, nblocks: number): number {
  let start_chunkno: number = 0;
  let stop_chunkno: number = 0;
  let chunkno: number = 0;
  let nresults: number = 0;
  // Figure out which chunks could potentially contain blocks of interest.
  //
  // We need to be careful about overflow here, because stop_blkno could be
  // InvalidBlockNumber or something very close to it.
  start_chunkno = (start_blkno / BLOCKS_PER_CHUNK) >>> 0;
  stop_chunkno = (stop_blkno / BLOCKS_PER_CHUNK) >>> 0;
  if (stop_blkno % BLOCKS_PER_CHUNK !== 0) {
    stop_chunkno = (stop_chunkno + 1) >>> 0;
  }
  if (stop_chunkno > entry.nchunks) {
    stop_chunkno = entry.nchunks;
  }
  // Loop over chunks.
  for (chunkno = start_chunkno; chunkno < stop_chunkno; ++chunkno) {
    const chunk_usage: number = entry.chunk_usage[chunkno];
    const chunk_data: Arr<number> = entry.chunk_data[chunkno];
    let start_offset: number = 0;
    let stop_offset: number = BLOCKS_PER_CHUNK;
    // If the start and/or stop block number falls within this chunk, the
    // whole chunk may not be of interest. Figure out which portion we
    // care about, if it's not the whole thing.
    if (chunkno === start_chunkno) {
      start_offset = start_blkno % BLOCKS_PER_CHUNK;
    }
    if (chunkno === (stop_chunkno - 1) >>> 0) {
      stop_offset = (stop_blkno - (Math.imul(chunkno, BLOCKS_PER_CHUNK) >>> 0)) >>> 0;
    }
    // Handling differs depending on whether this is an array of offsets
    // or a bitmap.
    if (chunk_usage === MAX_ENTRIES_PER_CHUNK) {
      let i: number = 0;
      // It's a bitmap, so test every relevant bit.
      for (i = start_offset; i < stop_offset; ++i) {
        const w: number = chunk_data[Math.trunc(i / BLOCKS_PER_ENTRY)];
        if ((w & 1 << i % BLOCKS_PER_ENTRY) !== 0) {
          const blkno: BlockNumber = ((Math.imul(chunkno, BLOCKS_PER_CHUNK) >>> 0) + i) >>> 0;
          blocks[nresults++] = blkno;
          // Early exit if we run out of output space.
          if (nresults === nblocks) {
            return nresults;
          }
        }
      }
    } else {
      let i: number = 0;
      // It's an array of offsets, so check each one.
      for (i = 0; i < chunk_usage; ++i) {
        const offset: number = chunk_data[i];
        if (offset >= start_offset && offset < stop_offset) {
          const blkno: BlockNumber = ((Math.imul(chunkno, BLOCKS_PER_CHUNK) >>> 0) + offset) >>> 0;
          blocks[nresults++] = blkno;
          // Early exit if we run out of output space.
          if (nresults === nblocks) {
            return nresults;
          }
        }
      }
    }
  }
  return nresults;
}

/** Serialize a block reference table to a file. */
export function WriteBlockRefTable(brtab: BlockRefTable, write_callback: io_callback_fn, write_callback_arg: any): void {
  let sdata: BlockRefTableSerializedEntry = null;
  const magic = scalarBox("u32", BLOCKREFTABLE_MAGIC);
  const buffer = new BlockRefTableBuffer();
  // Prepare buffer.
  buffer.io_callback = write_callback;
  buffer.io_callback_arg = write_callback_arg;
  buffer.crc = 0xffffffff;
  // Write magic number.
  BlockRefTableWrite(buffer, typed(magic, "u32"), 4);
  // Write the entries, assuming there are some.
  if (brtab.hash.members > 0) {
    let i: number = 0;
    let brtentry: BlockRefTableEntry = null;
    // Extract entries into serializable format and sort them.
    sdata = BlockRefTableSerializedEntry.palloc(sizeof(BlockRefTableSerializedEntry) * brtab.hash.members);
    const it = new blockreftable_iterator();
    blockreftable_start_iterate(brtab.hash, it);
    while ((brtentry = blockreftable_iterate(brtab.hash, it)) !== null) {
      const sentry: BlockRefTableSerializedEntry = BlockRefTableSerializedEntry.at(sdata, i++);
      setPlain(sentry, brtentry.rlocator, 12);
      sentry.forknum = brtentry.forknum;
      sentry.limit_block = brtentry.limit_block;
      sentry.nchunks = brtentry.nchunks;
      // trim trailing zero entries
      while (sentry.nchunks > 0 && brtentry.chunk_usage[(sentry.nchunks - 1) >>> 0] === 0) {
        sentry.nchunks = (sentry.nchunks - 1) >>> 0;
      }
    }
    pg_qsort(sdata, i, sizeof(BlockRefTableSerializedEntry), BlockRefTableComparator);
    // Loop over entries in sorted order and serialize each one.
    for (i = 0; i < brtab.hash.members; ++i) {
      const sentry: BlockRefTableSerializedEntry = BlockRefTableSerializedEntry.at(sdata, i);
      // make sure any padding is zero
      let j: number = 0;
      // Write the serialized entry itself.
      BlockRefTableWrite(buffer, sentry, sizeof(BlockRefTableSerializedEntry));
      const key = struct(BlockRefTableKey, { rlocator: { spcOid: 0 } });
      // Look up the original entry so we can access the chunks.
      memcpy(key.rlocator, sentry, RelFileLocator.$size);
      key.forknum = sentry.forknum;
      brtentry = blockreftable_lookup(brtab.hash, cloneAs(BlockRefTableKey, key));
      // Write the untruncated portion of the chunk length array.
      if (sentry.nchunks !== 0) {
        BlockRefTableWrite(buffer, typed(brtentry.chunk_usage, "u16"), sentry.nchunks * 2 | 0);
      }
      // Write the contents of each chunk.
      for (j = 0; j < brtentry.nchunks; ++j) {
        if (brtentry.chunk_usage[j] === 0) {
          continue;
        }
        BlockRefTableWrite(buffer, brtentry.chunk_data[j], brtentry.chunk_usage[j] * 2 | 0);
      }
    }
  }
  // Write out appropriate terminator and CRC and flush buffer.
  BlockRefTableFileTerminate(buffer);
}

/**
 * Prepare to incrementally read a block reference table file.
 *
 * 'read_callback' is a function that can be called to read data from the
 * underlying file (or other data source) into our internal buffer.
 *
 * 'read_callback_arg' is an opaque argument to be passed to read_callback.
 *
 * 'error_filename' is the filename that should be included in error messages
 * if the file is found to be malformed. The value is not copied, so the
 * caller should ensure that it remains valid until done with this
 * BlockRefTableReader.
 *
 * 'error_callback' is a function to be called if the file is found to be
 * malformed. This is not used for I/O errors, which must be handled internally
 * by read_callback.
 *
 * 'error_callback_arg' is an opaque argument to be passed to error_callback.
 */
export function CreateBlockRefTableReader(read_callback: io_callback_fn, read_callback_arg: any, error_filename: Ptr, error_callback: report_error_fn, error_callback_arg: any): BlockRefTableReader {
  let reader: BlockRefTableReader = null;
  const magic = scalarBox("u32", 0);
  // Initialize data structure.
  reader = new BlockRefTableReader();
  reader.io_callback = read_callback;
  reader.io_callback_arg = read_callback_arg;
  reader.error_filename = error_filename;
  reader.error_callback = error_callback;
  reader.error_callback_arg = error_callback_arg;
  reader.crc = 0xffffffff;
  // Verify magic number.
  BlockRefTableRead(reader, typed(magic, "u32"), 4);
  if (magic[0] !== BLOCKREFTABLE_MAGIC) {
    error_callback(error_callback_arg, "file \"%s\" has wrong magic number: expected %u, found %u", error_filename, BLOCKREFTABLE_MAGIC, magic[0]);
  }
  return reader;
}

/**
 * Read next relation fork covered by this block reference table file.
 *
 * After calling this function, you must call BlockRefTableReaderGetBlocks
 * until it returns 0 before calling it again.
 */
export function BlockRefTableReaderNextRelation(reader: BlockRefTableReader, rlocator: RelFileLocator, forknum: Arr<ForkNumber>, limit_block: Arr<BlockNumber>): boolean {
  // Sanity check: caller must read all blocks from all chunks before moving
  // on to the next relation.
  const sentry = BlockRefTableSerializedEntry.alloc();
  // Read serialized entry.
  BlockRefTableRead(reader, sentry, sizeof(BlockRefTableSerializedEntry));
  const zentry = struct(BlockRefTableSerializedEntry, { spcOid: 0 });
  // If we just read the sentinel entry indicating that we've reached the
  // end, read and check the CRC.
  if (memcmp(sentry, zentry, sizeof(BlockRefTableSerializedEntry)) === 0) {
    let expected_crc: pg_crc32c = 0;
    const actual_crc = scalarBox("u32", 0);
    // We want to know the CRC of the file excluding the 4-byte CRC
    // itself, so copy the current value of the CRC accumulator before
    // reading those bytes, and use the copy to finalize the calculation.
    expected_crc = reader.crc;
    expected_crc = (expected_crc ^ 0xffffffff) >>> 0;
    // Now we can read the actual value.
    BlockRefTableRead(reader, typed(actual_crc, "u32"), 4);
    // Throw an error if there is a mismatch.
    if (expected_crc !== actual_crc[0]) {
      reader.error_callback(reader.error_callback_arg, "file \"%s\" has wrong checksum: expected %08X, found %08X", reader.error_filename, expected_crc, actual_crc[0]);
    }
    return false;
  }
  // Sanity-check the fork number.
  if ((sentry.forknum | 0) < 0 || (sentry.forknum | 0) > MAX_FORKNUM) {
    reader.error_callback(reader.error_callback_arg, "file \"%s\" has invalid fork number %d", reader.error_filename, sentry.forknum | 0);
    return false;
  }
  // Sanity-check the nchunks value.  In the backend, palloc_array would
  // enforce this anyway (with a more generic error message); but in
  // frontend it would not, potentially allowing BlockRefTableRead's length
  // parameter to overflow.
  if (sentry.nchunks > Math.trunc(MaxAllocSize / 2)) {
    reader.error_callback(reader.error_callback_arg, "file \"%s\" has oversized chunk size array", reader.error_filename);
    return false;
  }
  // Read chunk size array.
  if (reader.chunk_size !== null) {
    pfree(typed(reader.chunk_size, "u16"));
  }
  reader.chunk_size = numbers(Uint16Array, sentry.nchunks);
  BlockRefTableRead(reader, typed(reader.chunk_size, "u16"), sentry.nchunks * 2 | 0);
  // Sanity-check the chunk sizes.
  for (let i: number = 0; i < sentry.nchunks; ++i) {
    if (reader.chunk_size[i] > MAX_ENTRIES_PER_CHUNK) {
      reader.error_callback(reader.error_callback_arg, "file \"%s\" chunk %u has invalid size %u", reader.error_filename, i, reader.chunk_size[i]);
      return false;
    }
  }
  // Set up for chunk scan.
  reader.total_chunks = sentry.nchunks;
  reader.consumed_chunks = 0;
  // Return data to caller.
  memcpy(rlocator, sentry, RelFileLocator.$size);
  forknum[0] = sentry.forknum;
  limit_block[0] = sentry.limit_block;
  return true;
}

/**
 * Get modified blocks associated with the relation fork returned by
 * the most recent call to BlockRefTableReaderNextRelation.
 *
 * On return, block numbers will be written into the 'blocks' array, whose
 * length should be passed via 'nblocks'. The return value is the number of
 * entries actually written into the 'blocks' array, which may be less than
 * 'nblocks' if we run out of modified blocks in the relation fork before
 * we run out of room in the array.
 */
export function BlockRefTableReaderGetBlocks(reader: BlockRefTableReader, blocks: Arr<BlockNumber>, nblocks: number): number {
  let blocks_found: number = 0;
  // Must provide space for at least one block number to be returned.
  // Loop collecting blocks to return to caller.
  for (;;) {
    let next_chunk_size: number = 0;
    // If we've read at least one chunk, maybe it contains some block
    // numbers that could satisfy caller's request.
    if (reader.consumed_chunks > 0) {
      const chunkno: number = (reader.consumed_chunks - 1) >>> 0;
      const chunk_size: number = reader.chunk_size[chunkno];
      if (chunk_size === MAX_ENTRIES_PER_CHUNK) {
        // Bitmap format, so search for bits that are set.
        while (reader.chunk_position < BLOCKS_PER_CHUNK && blocks_found < nblocks >>> 0) {
          const chunkoffset: number = reader.chunk_position & 0xffff;
          let w: number = 0;
          w = reader.chunk_data[Math.trunc(chunkoffset / BLOCKS_PER_ENTRY)];
          if ((w & (1 << chunkoffset % BLOCKS_PER_ENTRY) >>> 0) >>> 0 !== 0) {
            blocks[blocks_found++] = ((Math.imul(chunkno, BLOCKS_PER_CHUNK) >>> 0) + chunkoffset) >>> 0;
          }
          reader.chunk_position = (reader.chunk_position + 1) >>> 0;
        }
      } else {
        // Not in bitmap format, so each entry is a 2-byte offset.
        while (reader.chunk_position < chunk_size && blocks_found < nblocks >>> 0) {
          blocks[blocks_found++] = ((Math.imul(chunkno, BLOCKS_PER_CHUNK) >>> 0) + reader.chunk_data[reader.chunk_position]) >>> 0;
          reader.chunk_position = (reader.chunk_position + 1) >>> 0;
        }
      }
    }
    // We found enough blocks, so we're done.
    if (blocks_found >= nblocks >>> 0) {
      break;
    }
    // We didn't find enough blocks, so we must need the next chunk. If
    // there are none left, though, then we're done anyway.
    if (reader.consumed_chunks === reader.total_chunks) {
      break;
    }
    // Read data for next chunk and reset scan position to beginning of
    // chunk. Note that the next chunk might be empty, in which case we
    // consume the chunk without actually consuming any bytes from the
    // underlying file.
    next_chunk_size = reader.chunk_size[reader.consumed_chunks];
    if (next_chunk_size > 0) {
      BlockRefTableRead(reader, typed(reader.chunk_data, "u16"), next_chunk_size * 2 | 0);
    }
    reader.consumed_chunks = (reader.consumed_chunks + 1) >>> 0;
    reader.chunk_position = 0;
  }
  return blocks_found;
}

/** Release memory used while reading a block reference table from a file. */
export function DestroyBlockRefTableReader(reader: BlockRefTableReader): void {
  if (reader.chunk_size !== null) {
    pfree(typed(reader.chunk_size, "u16"));
    reader.chunk_size = null;
  }
  pfree(reader);
}

/**
 * Prepare to write a block reference table file incrementally.
 *
 * Caller must be able to supply BlockRefTableEntry objects sorted in the
 * appropriate order.
 */
export function CreateBlockRefTableWriter(write_callback: io_callback_fn, write_callback_arg: any): BlockRefTableWriter {
  let writer: BlockRefTableWriter = null;
  const magic = scalarBox("u32", BLOCKREFTABLE_MAGIC);
  // Prepare buffer and CRC check and save callbacks.
  writer = new BlockRefTableWriter();
  writer.io_callback = write_callback;
  writer.io_callback_arg = write_callback_arg;
  writer.crc = 0xffffffff;
  // Write magic number.
  BlockRefTableWrite(writer, typed(magic, "u32"), 4);
  return writer;
}

/**
 * Append one entry to a block reference table file.
 *
 * Note that entries must be written in the proper order, that is, sorted by
 * tablespace, then database, then relfilenumber, then fork number. Caller
 * is responsible for supplying data in the correct order. If that seems hard,
 * use an in-memory BlockRefTable instead.
 */
export function BlockRefTableWriteEntry(writer: BlockRefTableWriter, entry: BlockRefTableEntry): void {
  let j: number = 0;
  const sentry = BlockRefTableSerializedEntry.alloc();
  // Convert to serialized entry format.
  setPlain(sentry, entry.rlocator, 12);
  sentry.forknum = entry.forknum;
  sentry.limit_block = entry.limit_block;
  sentry.nchunks = entry.nchunks;
  // Trim trailing zero entries.
  while (sentry.nchunks > 0 && entry.chunk_usage[(sentry.nchunks - 1) >>> 0] === 0) {
    sentry.nchunks = (sentry.nchunks - 1) >>> 0;
  }
  // Write the serialized entry itself.
  BlockRefTableWrite(writer, sentry, sizeof(BlockRefTableSerializedEntry));
  // Write the untruncated portion of the chunk length array.
  if (sentry.nchunks !== 0) {
    BlockRefTableWrite(writer, typed(entry.chunk_usage, "u16"), sentry.nchunks * 2 | 0);
  }
  // Write the contents of each chunk.
  for (j = 0; j < entry.nchunks; ++j) {
    if (entry.chunk_usage[j] === 0) {
      continue;
    }
    BlockRefTableWrite(writer, entry.chunk_data[j], entry.chunk_usage[j] * 2 | 0);
  }
}

/** Finalize an incremental write of a block reference table file. */
export function DestroyBlockRefTableWriter(writer: BlockRefTableWriter): void {
  BlockRefTableFileTerminate(writer);
  pfree(writer);
}

/**
 * Allocate a standalone BlockRefTableEntry.
 *
 * When we're manipulating a full in-memory BlockRefTable, the entries are
 * part of the hash table and are allocated by simplehash. This routine is
 * used by callers that want to write out a BlockRefTable to a file without
 * needing to store the whole thing in memory at once.
 *
 * Entries allocated by this function can be manipulated using the functions
 * BlockRefTableEntrySetLimitBlock and BlockRefTableEntryMarkBlockModified
 * and then written using BlockRefTableWriteEntry and freed using
 * BlockRefTableFreeEntry.
 */
export function CreateBlockRefTableEntry(rlocator: RelFileLocator, forknum: ForkNumber): BlockRefTableEntry {
  const entry: BlockRefTableEntry = new BlockRefTableEntry();
  memcpy(entry.rlocator, rlocator, RelFileLocator.$size);
  entry.forknum = forknum;
  entry.limit_block = InvalidBlockNumber;
  return entry;
}

/**
 * Update a BlockRefTableEntry with a new value for the "limit block" and
 * forget any equal-or-higher-numbered modified blocks.
 *
 * The "limit block" is the shortest known length of the relation within the
 * range of WAL records covered by this block reference table.
 */
export function BlockRefTableEntrySetLimitBlock(entry: BlockRefTableEntry, limit_block: BlockNumber): void {
  let chunkno: number = 0;
  let limit_chunkno: number = 0;
  let limit_chunkoffset: number = 0;
  let limit_chunk: Arr<number> = null;
  // If we already have an equal or lower limit block, do nothing.
  if (limit_block >= entry.limit_block) {
    return;
  }
  // Record the new limit block value.
  entry.limit_block = limit_block;
  // Figure out which chunk would store the state of the new limit block,
  // and which offset within that chunk.
  limit_chunkno = (limit_block / BLOCKS_PER_CHUNK) >>> 0;
  limit_chunkoffset = limit_block % BLOCKS_PER_CHUNK;
  // If the number of chunks is not large enough for any blocks with equal
  // or higher block numbers to exist, then there is nothing further to do.
  if (limit_chunkno >= entry.nchunks) {
    return;
  }
  // Discard entire contents of any higher-numbered chunks.
  for (chunkno = (limit_chunkno + 1) >>> 0; chunkno < entry.nchunks; ++chunkno) {
    entry.chunk_usage[chunkno] = 0;
  }
  // Next, we need to discard any offsets within the chunk that would
  // contain the limit_block. We must handle this differently depending on
  // whether the chunk that would contain limit_block is a bitmap or an
  // array of offsets.
  limit_chunk = entry.chunk_data[limit_chunkno];
  if (entry.chunk_usage[limit_chunkno] === MAX_ENTRIES_PER_CHUNK) {
    let chunkoffset: number = 0;
    // It's a bitmap. Unset bits.
    for (chunkoffset = limit_chunkoffset; chunkoffset < BLOCKS_PER_CHUNK; ++chunkoffset) {
      limit_chunk[Math.trunc(chunkoffset / BLOCKS_PER_ENTRY)] &= ~(1 << chunkoffset % BLOCKS_PER_ENTRY);
    }
  } else {
    let i: number = 0;
    let j: number = 0;
    // It's an offset array. Filter out large offsets.
    for (i = 0; i < entry.chunk_usage[limit_chunkno]; ++i) {
      if (limit_chunk[i] < limit_chunkoffset) {
        limit_chunk[j++] = limit_chunk[i];
      }
    }
    entry.chunk_usage[limit_chunkno] = j & 0xffff;
  }
}

/** Mark a block in a given BlockRefTableEntry as known to have been modified. */
export function BlockRefTableEntryMarkBlockModified(entry: BlockRefTableEntry, forknum: ForkNumber, blknum: BlockNumber): void {
  let chunkno: number = 0;
  let chunkoffset: number = 0;
  let i: number = 0;
  // Which chunk should store the state of this block? And what is the
  // offset of this block relative to the start of that chunk?
  chunkno = (blknum / BLOCKS_PER_CHUNK) >>> 0;
  chunkoffset = blknum % BLOCKS_PER_CHUNK;
  // If 'nchunks' isn't big enough for us to be able to represent the state
  // of this block, we need to enlarge our arrays.
  if (chunkno >= entry.nchunks) {
    let max_chunks: number = 0;
    let extra_chunks: number = 0;
    // New array size is a power of 2, at least 16, big enough so that
    // chunkno will be a valid array index.
    max_chunks = 16 > entry.nchunks ? 16 : entry.nchunks;
    while (max_chunks < (chunkno + 1) >>> 0) {
      max_chunks = Math.imul(max_chunks, 2) >>> 0;
    }
    extra_chunks = (max_chunks - entry.nchunks) >>> 0;
    if (entry.nchunks === 0) {
      entry.chunk_size = numbers(Uint16Array, max_chunks);
      entry.chunk_usage = numbers(Uint16Array, max_chunks);
      entry.chunk_data = newArray(max_chunks, null);
    } else {
      entry.chunk_size = reallocArr(entry.chunk_size, "u16", 2 * max_chunks);
      fillAs(subArr(entry.chunk_size, entry.nchunks), "u16", 0, extra_chunks * 2);
      entry.chunk_usage = reallocArr(entry.chunk_usage, "u16", 2 * max_chunks);
      fillAs(subArr(entry.chunk_usage, entry.nchunks), "u16", 0, extra_chunks * 2);
      entry.chunk_data = reallocArr(entry.chunk_data, "ptr", 8 * max_chunks);
      fillAs(subArr(entry.chunk_data, entry.nchunks), "ptr", 0, extra_chunks * 8);
    }
    entry.nchunks = max_chunks;
  }
  // If the chunk that covers this block number doesn't exist yet, create it
  // as an array and add the appropriate offset to it. We make it pretty
  // small initially, because there might only be 1 or a few block
  // references in this chunk and we don't want to use up too much memory.
  if (entry.chunk_size[chunkno] === 0) {
    entry.chunk_data[chunkno] = numbers(Uint16Array, 16);
    entry.chunk_size[chunkno] = INITIAL_ENTRIES_PER_CHUNK;
    entry.chunk_data[chunkno][0] = chunkoffset & 0xffff;
    entry.chunk_usage[chunkno] = 1;
    return;
  }
  // If the number of entries in this chunk is already maximum, it must be a
  // bitmap. Just set the appropriate bit.
  if (entry.chunk_usage[chunkno] === MAX_ENTRIES_PER_CHUNK) {
    const chunk: Arr<number> = entry.chunk_data[chunkno];
    chunk[Math.trunc(chunkoffset / BLOCKS_PER_ENTRY)] |= 1 << chunkoffset % BLOCKS_PER_ENTRY;
    return;
  }
  // There is an existing chunk and it's in array format. Let's find out
  // whether it already has an entry for this block. If so, we do not need
  // to do anything.
  for (i = 0; i < entry.chunk_usage[chunkno]; ++i) {
    if (entry.chunk_data[chunkno][i] === chunkoffset) {
      return;
    }
  }
  // If the number of entries currently used is one less than the maximum,
  // it's time to convert to bitmap format.
  if (entry.chunk_usage[chunkno] === MAX_ENTRIES_PER_CHUNK - 1) {
    let newchunk: Arr<number> = null;
    let j: number = 0;
    // Allocate a new chunk.
    newchunk = numbers(Uint16Array, MAX_ENTRIES_PER_CHUNK);
    // Set the bit for each existing entry.
    for (j = 0; j < entry.chunk_usage[chunkno]; ++j) {
      const coff: number = entry.chunk_data[chunkno][j];
      newchunk[Math.trunc(coff / BLOCKS_PER_ENTRY)] |= 1 << coff % BLOCKS_PER_ENTRY;
    }
    // Set the bit for the new entry.
    newchunk[Math.trunc(chunkoffset / BLOCKS_PER_ENTRY)] |= 1 << chunkoffset % BLOCKS_PER_ENTRY;
    // Swap the new chunk into place and update metadata.
    pfree(entry.chunk_data[chunkno]);
    entry.chunk_data[chunkno] = newchunk;
    entry.chunk_size[chunkno] = MAX_ENTRIES_PER_CHUNK;
    entry.chunk_usage[chunkno] = MAX_ENTRIES_PER_CHUNK;
    return;
  }
  // OK, we currently have an array, and we don't need to convert to a
  // bitmap, but we do need to add a new element. If there's not enough
  // room, we'll have to expand the array.
  if (entry.chunk_usage[chunkno] === entry.chunk_size[chunkno]) {
    const newsize: number = entry.chunk_size[chunkno] * 2 >>> 0;
    entry.chunk_data[chunkno] = reallocArr(entry.chunk_data[chunkno], "u16", newsize * 2);
    entry.chunk_size[chunkno] = newsize & 0xffff;
  }
  // Now we can add the new entry.
  entry.chunk_data[chunkno][entry.chunk_usage[chunkno]] = chunkoffset & 0xffff;
  entry.chunk_usage[chunkno] = entry.chunk_usage[chunkno] + 1;
}

/**
 * Release memory for a BlockRefTableEntry that was created by
 * CreateBlockRefTableEntry.
 */
export function BlockRefTableFreeEntry(entry: BlockRefTableEntry): void {
  if (entry.chunk_size !== null) {
    pfree(typed(entry.chunk_size, "u16"));
    entry.chunk_size = null;
  }
  if (entry.chunk_usage !== null) {
    pfree(typed(entry.chunk_usage, "u16"));
    entry.chunk_usage = null;
  }
  if (entry.chunk_data !== null) {
    pfree(entry.chunk_data);
    entry.chunk_data = null;
  }
  pfree(entry);
}

/**
 * Comparator for BlockRefTableSerializedEntry objects.
 *
 * We make the tablespace OID the first column of the sort key to match
 * the on-disk tree structure.
 */
export function BlockRefTableComparator(a: any, b: any): number {
  const sa: BlockRefTableSerializedEntry = BlockRefTableSerializedEntry.of(a);
  const sb: BlockRefTableSerializedEntry = BlockRefTableSerializedEntry.of(b);
  if (sa.$m.getU32(sa.$o /* rlocator.spcOid */) > sb.$m.getU32(sb.$o /* rlocator.spcOid */)) {
    return 1;
  }
  if (sa.$m.getU32(sa.$o /* rlocator.spcOid */) < sb.$m.getU32(sb.$o /* rlocator.spcOid */)) {
    return -1;
  }
  if (sa.$m.getU32(sa.$o + 4 /* rlocator.dbOid */) > sb.$m.getU32(sb.$o + 4 /* rlocator.dbOid */)) {
    return 1;
  }
  if (sa.$m.getU32(sa.$o + 4 /* rlocator.dbOid */) < sb.$m.getU32(sb.$o + 4 /* rlocator.dbOid */)) {
    return -1;
  }
  if (sa.$m.getU32(sa.$o + 8 /* rlocator.relNumber */) > sb.$m.getU32(sb.$o + 8 /* rlocator.relNumber */)) {
    return 1;
  }
  if (sa.$m.getU32(sa.$o + 8 /* rlocator.relNumber */) < sb.$m.getU32(sb.$o + 8 /* rlocator.relNumber */)) {
    return -1;
  }
  if ((sa.forknum | 0) > (sb.forknum | 0)) {
    return 1;
  }
  if ((sa.forknum | 0) < (sb.forknum | 0)) {
    return -1;
  }
  return 0;
}

/** Flush any buffered data out of a BlockRefTableBuffer. */
export function BlockRefTableFlush(buffer: BlockRefTableBuffer): void {
  buffer.io_callback(buffer.io_callback_arg, buffer.data, buffer.used);
  buffer.used = 0;
}

/**
 * Read data from a BlockRefTableBuffer, and update the running CRC
 * calculation for the returned data (but not any data that we may have
 * buffered but not yet actually returned).
 */
export function BlockRefTableRead(reader: BlockRefTableReader, data: any, length: number): void {
  if (!(data instanceof Ptr)) {
    const bytes = newBytes(length);
    BlockRefTableRead(reader, bytes, length);
    copyAs(data, 'any', bytes, 'mem', length);
    return;
  }
  const buffer: BlockRefTableBuffer = reader;
  // Loop until read is fully satisfied.
  while (length > 0) {
    if (buffer.cursor < buffer.used) {
      // If any buffered data is available, use that to satisfy as much
      // of the request as possible.
      const bytes_to_copy: number = length < buffer.used - buffer.cursor ? length : buffer.used - buffer.cursor;
      copyAs(data, "any", buffer.data.$add(buffer.cursor), "mem", bytes_to_copy);
      buffer.crc = pg_comp_crc32c_sb8(buffer.crc, buffer.data.$add(buffer.cursor), bytes_to_copy);
      buffer.cursor += bytes_to_copy;
      data = data.$add(bytes_to_copy);
      length -= bytes_to_copy;
    } else if (length >= BUFSIZE) {
      // If the request length is long, read directly into caller's
      // buffer.
      let bytes_read: number = 0;
      bytes_read = buffer.io_callback(buffer.io_callback_arg, data, length);
      buffer.crc = pg_comp_crc32c_sb8(buffer.crc, data, bytes_read);
      data = data.$add(bytes_read);
      length -= bytes_read;
      // If we didn't get anything, that's bad.
      if (bytes_read === 0) {
        reader.error_callback(reader.error_callback_arg, "file \"%s\" ends unexpectedly", reader.error_filename);
      }
    } else {
      // Refill our buffer.
      buffer.used = buffer.io_callback(buffer.io_callback_arg, buffer.data, BUFSIZE);
      buffer.cursor = 0;
      // If we didn't get anything, that's bad.
      if (buffer.used === 0) {
        reader.error_callback(reader.error_callback_arg, "file \"%s\" ends unexpectedly", reader.error_filename);
      }
    }
  }
}

/**
 * Supply data to a BlockRefTableBuffer for write to the underlying File,
 * and update the running CRC calculation for that data.
 */
export function BlockRefTableWrite(buffer: BlockRefTableBuffer, data: any, length: number): void {
  if (!(data instanceof Ptr)) {
    const bytes = newBytes(length);
    copyAs(bytes, 'mem', data, 'any', length);
    data = bytes;
  }
  // Update running CRC calculation.
  buffer.crc = pg_comp_crc32c_sb8(buffer.crc, data, length);
  // If the new data can't fit into the buffer, flush the buffer.
  if (buffer.used + length > BUFSIZE) {
    buffer.io_callback(buffer.io_callback_arg, buffer.data, buffer.used);
    buffer.used = 0;
  }
  // If the new data would fill the buffer, or more, write it directly.
  if (length >= BUFSIZE) {
    buffer.io_callback(buffer.io_callback_arg, data, length);
    return;
  }
  // Otherwise, copy the new data into the buffer.
  copyAs(buffer.data.$add(buffer.used), "mem", data, "any", length);
  buffer.used += length;
}

/**
 * Generate the sentinel and CRC required at the end of a block reference
 * table file and flush them out of our internal buffer.
 */
export function BlockRefTableFileTerminate(buffer: BlockRefTableBuffer): void {
  const crc = scalarBox("u32", 0);
  const zentry = struct(BlockRefTableSerializedEntry, { spcOid: 0 });
  // Write a sentinel indicating that there are no more entries.
  BlockRefTableWrite(buffer, zentry, sizeof(BlockRefTableSerializedEntry));
  // Writing the checksum will perturb the ongoing checksum calculation, so
  // copy the state first and finalize the computation using the copy.
  crc[0] = buffer.crc;
  crc[0] = (crc[0] ^ 0xffffffff) >>> 0;
  BlockRefTableWrite(buffer, typed(crc, "u32"), 4);
  // Flush any leftover data out of our buffer.
  BlockRefTableFlush(buffer);
}
