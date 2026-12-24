// ginbulk.c
//   routines for fast build of inverted index
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/ginbulk.c
import { rbt_begin_iterate, rbt_create, rbt_insert, rbt_iterate } from '../../lib/rbtree.ts';
import { datumCopy } from '../../utils/adt/datum.ts';
import { errcode, errhint, errmsg } from '../../utils/error/elog.ts';
import { GinEntryAccumulator } from '../../../include/access/gin_private.ts';
import { ginCompareAttEntries, ginCompareItemPointers } from '../../../include/access/gin_private.inline.ts';
import { GIN_CAT_NORM_KEY } from '../../../include/access/ginblock.ts';
import { TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { LeftRightWalk } from '../../../include/lib/rbtree.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { INT_MAX } from '../../../include/system.ts';
import { Arr, Datum, Ptr, allocObjs, reallocOf, setPlain, sizeof } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { GetMemoryChunkSpace } from '../../../runtime/memory.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { BuildAccumulator } from '../../../include/access/gin_private.ts';
import type { GinNullCategory } from '../../../include/access/ginblock.ts';
import type { CompactAttribute } from '../../../include/access/tupdesc.ts';
import type { RBTNode } from '../../../include/lib/rbtree.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

export const DEF_NENTRY = 2048;
export const DEF_NPTR = 5;

/** For error reports. */
const $c = 'ginbulk.c';

// GinEntryAccumulator allocation quantum

// ItemPointer initial allocation quantum

/** Combiner function for rbtree.c */
export function ginCombineData(existing: RBTNode, newdata: RBTNode, arg: any): void {
  const eo: GinEntryAccumulator = existing as any as GinEntryAccumulator;
  const en: GinEntryAccumulator = newdata as any as GinEntryAccumulator;
  const accum: BuildAccumulator = arg;
  // Note this code assumes that newdata contains only one itempointer.
  if (eo.count >= eo.maxcount) {
    if (eo.maxcount > INT_MAX) {
      throw ereport(21, $c, 42, 'ginCombineData')(errcode(261), errmsg("posting list is too long"), errhint("Reduce \"maintenance_work_mem\"."));
    }
    accum.allocatedMemory -= GetMemoryChunkSpace(eo.list);
    eo.maxcount = Math.imul(eo.maxcount, 2) >>> 0;
    eo.list = reallocOf(eo.list, ItemPointerData, sizeof(ItemPointerData) * eo.maxcount);
    accum.allocatedMemory += GetMemoryChunkSpace(eo.list);
  }
  // If item pointers are not ordered, they will need to be sorted later
  if (eo.shouldSort === false) {
    let res: number = 0;
    res = ginCompareItemPointers(ItemPointerData.at(ItemPointerData.at(eo.list, eo.count), -1), en.list);
    if (res > 0) {
      eo.shouldSort = true;
    }
  }
  setPlain(ItemPointerData.at(eo.list, eo.count), en.list, 6);
  eo.count = (eo.count + 1) >>> 0;
}

/** Comparator function for rbtree.c */
export function cmpEntryAccumulator(a: RBTNode, b: RBTNode, arg: any): number {
  const ea: GinEntryAccumulator = a as any as GinEntryAccumulator;
  const eb: GinEntryAccumulator = b as any as GinEntryAccumulator;
  const accum: BuildAccumulator = arg;
  return ginCompareAttEntries(accum.ginstate, ea.attnum, ea.key, ea.category, eb.attnum, eb.key, eb.category);
}

/** Allocator function for rbtree.c */
export function ginAllocEntryAccumulator(arg: any): RBTNode {
  const accum: BuildAccumulator = arg;
  let ea: GinEntryAccumulator = null;
  // Allocate memory by rather big chunks to decrease overhead.  We have no
  // need to reclaim RBTNodes individually, so this costs nothing.
  if (accum.entryallocator === null || accum.eas_used >= DEF_NENTRY) {
    accum.entryallocator = allocObjs(GinEntryAccumulator, 2048);
    accum.allocatedMemory += GetMemoryChunkSpace(accum.entryallocator);
    accum.eas_used = 0;
  }
  // Allocate new RBTNode from current chunk
  ea = GinEntryAccumulator.at(accum.entryallocator, accum.eas_used);
  accum.eas_used = (accum.eas_used + 1) >>> 0;
  return ea;
}

export function ginInitBA(accum: BuildAccumulator): void {
  // accum->ginstate is intentionally not set here
  accum.allocatedMemory = 0;
  accum.entryallocator = null;
  accum.eas_used = 0;
  accum.tree = rbt_create(sizeof(GinEntryAccumulator), cmpEntryAccumulator, ginCombineData, ginAllocEntryAccumulator, null, accum);
  // no freefunc needed
}

/**
 * This is basically the same as datumCopy(), but extended to count
 * palloc'd space in accum->allocatedMemory.
 */
export function getDatumCopy(accum: BuildAccumulator, attnum: OffsetNumber, value: Datum): Datum {
  let att: CompactAttribute = null;
  let res: Datum = 0;
  att = TupleDescCompactAttr(accum.ginstate.origTupdesc, attnum - 1);
  if (att.attbyval) {
    res = value;
  } else {
    res = datumCopy(value, false, att.attlen);
    accum.allocatedMemory += GetMemoryChunkSpace(DatumGetPointer(res));
  }
  return res;
}

/** Find/store one entry from indexed value. */
export function ginInsertBAEntry(accum: BuildAccumulator, heapptr: ItemPointerData, attnum: OffsetNumber, key: Datum, category: GinNullCategory): void {
  let ea: GinEntryAccumulator = null;
  const isNew = [false];
  const eatmp = new GinEntryAccumulator();
  // For the moment, fill only the fields of eatmp that will be looked at by
  // cmpEntryAccumulator or ginCombineData.
  eatmp.attnum = attnum;
  eatmp.key = key;
  eatmp.category = category;
  // temporarily set up single-entry itempointer list
  eatmp.list = heapptr;
  ea = rbt_insert(accum.tree, eatmp, isNew) as any as GinEntryAccumulator;
  if (isNew[0]) {
    // Finish initializing new tree entry, including making permanent
    // copies of the datum (if it's not null) and itempointer.
    if (category === GIN_CAT_NORM_KEY) {
      ea.key = getDatumCopy(accum, attnum, key);
    }
    ea.maxcount = DEF_NPTR;
    ea.count = 1;
    ea.shouldSort = false;
    ea.list = ItemPointerData.palloc(30);
    setPlain(ea.list, heapptr, 6);
    accum.allocatedMemory += GetMemoryChunkSpace(ea.list);
  }
  // ginCombineData did everything needed.
}

/**
 * Insert the entries for one heap pointer.
 *
 * Since the entries are being inserted into a balanced binary tree, you
 * might think that the order of insertion wouldn't be critical, but it turns
 * out that inserting the entries in sorted order results in a lot of
 * rebalancing operations and is slow.  To prevent this, we attempt to insert
 * the nodes in an order that will produce a nearly-balanced tree if the input
 * is in fact sorted.
 *
 * We do this as follows.  First, we imagine that we have an array whose size
 * is the smallest power of two greater than or equal to the actual array
 * size.  Second, we insert the middle entry of our virtual array into the
 * tree; then, we insert the middles of each half of our virtual array, then
 * middles of quarters, etc.
 */
export function ginInsertBAEntries(accum: BuildAccumulator, heapptr: ItemPointerData, attnum: OffsetNumber, entries: Arr<Datum>, categories: Ptr, nentries: number): void {
  let step: number = nentries >>> 0;
  if (nentries <= 0) {
    return;
  }
  // step will contain largest power of 2 and <= nentries
  step = (step | step >>> 1) >>> 0;
  step = (step | step >>> 2) >>> 0;
  step = (step | step >>> 4) >>> 0;
  step = (step | step >>> 8) >>> 0;
  step = (step | step >>> 16) >>> 0;
  step = step >>> 1;
  step = (step + 1) >>> 0;
  while (step > 0) {
    let i: number = 0;
    for (i = (step - 1) >>> 0 | 0; i < nentries && i >= 0; i = ((i >>> 0) + ((step << 1) >>> 0)) >>> 0 | 0) {
      // 2
      ginInsertBAEntry(accum, heapptr, attnum, entries[i], categories.$m.i8[categories.$o + i]);
    }
    step = step >>> 1; // /2
  }
}

export function qsortCompareItemPointers(a: any, b: any): number {
  const res: number = ginCompareItemPointers(ItemPointerData.of(a), ItemPointerData.of(b));
  // Assert that there are no equal item pointers being sorted
  return res;
}

/** Prepare to read out the rbtree contents using ginGetBAEntry */
export function ginBeginBAScan(accum: BuildAccumulator): void {
  rbt_begin_iterate(accum.tree, LeftRightWalk, accum.tree_walk);
}

/**
 * Get the next entry in sequence from the BuildAccumulator's rbtree.
 * This consists of a single key datum and a list (array) of one or more
 * heap TIDs in which that key is found.  The list is guaranteed sorted.
 */
export function ginGetBAEntry(accum: BuildAccumulator, attnum: Arr<OffsetNumber>, key: Arr<Datum>, category: Ptr, n: Arr<number>): ItemPointerData {
  let entry: GinEntryAccumulator = null;
  let list: ItemPointerData = null;
  entry = rbt_iterate(accum.tree_walk) as any as GinEntryAccumulator;
  if (entry === null) {
    return null; // no more entries
  }
  attnum[0] = entry.attnum;
  key[0] = entry.key;
  category.$m.i8[category.$o] = entry.category;
  list = entry.list;
  n[0] = entry.count;
  if (entry.shouldSort && entry.count > 1) {
    pg_qsort(list, entry.count, sizeof(ItemPointerData), qsortCompareItemPointers);
  }
  return list;
}
