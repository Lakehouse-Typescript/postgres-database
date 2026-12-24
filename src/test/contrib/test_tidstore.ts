// test_tidstore.c
//   Test TidStore data structure.
//
// Note: all locking in this test module is useless since there is only
// a single process to use the TidStore. It is meant to be an example of
// usage.
//
// Copyright (c) 2024-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_tidstore/test_tidstore.c
import { TidStoreBeginIterate, TidStoreCreateLocal, TidStoreCreateShared, TidStoreDestroy, TidStoreEndIterate, TidStoreGetBlockOffsets, TidStoreGetDSA, TidStoreIsMember, TidStoreIterateNext, TidStoreLockExclusive, TidStoreLockShare, TidStoreMemoryUsage, TidStoreSetBlockOffsets, TidStoreUnlock } from '../../backend/access/common/tidstore.ts';
import { LWLockNewTrancheId } from '../../backend/storage/lmgr/lwlock.ts';
import { array_contains_nulls } from '../../backend/utils/adt/arrayfuncs.ts';
import { ArrayGetNItems } from '../../backend/utils/adt/arrayutils.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum_copy } from '../../backend/utils/fmgr/fmgr.ts';
import { dsa_pin_mapping } from '../../backend/utils/mmgr/dsa.ts';
import { TopMemoryContext } from '../../backend/utils/mmgr/mcxt.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerSet } from '../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, MaxOffsetNumber } from '../../include/storage/off.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Struct, alignDown, arrAt, asArr, charArray, elemAt, numbers, reallocOf, setPlain, sizeof, struct, typed } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt64, DatumGetPointer, Int64GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import type { TidStore, TidStoreIter } from '../../backend/access/common/tidstore.ts';
import type { TidStoreIterResult } from '../../include/access/tidstore.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';

/** array for verification of some tests */
export class ItemArray extends Struct {
  insert_tids: ItemPointerData = null;
  lookup_tids: ItemPointerData = null;
  iter_tids: ItemPointerData = null;
  max_tids: number = 0;
  num_tids: number = 0;
  $copy(s: any): void { this.insert_tids = s.insert_tids; this.lookup_tids = s.lookup_tids; this.iter_tids = s.iter_tids; this.max_tids = s.max_tids; this.num_tids = s.num_tids; }
  $clear(): void { this.insert_tids = null; this.lookup_tids = null; this.iter_tids = null; this.max_tids = 0; this.num_tids = 0; }
  static at(p: ItemArray, i: number): ItemArray { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["insert_tids", 0, "ptr", 0], ["lookup_tids", 8, "ptr", 0], ["iter_tids", 16, "ptr", 0], ["max_tids", 24, "i32", 0], ["num_tids", 28, "i32", 0]];
}

/** For error reports. */
const $c = 'test_tidstore.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_test_create$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_create(): Pg_finfo_record {
  return pg_finfo_test_create$my_finfo;
}

let pg_finfo_do_set_block_offsets$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_do_set_block_offsets(): Pg_finfo_record {
  return pg_finfo_do_set_block_offsets$my_finfo;
}

let pg_finfo_check_set_block_offsets$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_check_set_block_offsets(): Pg_finfo_record {
  return pg_finfo_check_set_block_offsets$my_finfo;
}

let pg_finfo_test_is_full$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_is_full(): Pg_finfo_record {
  return pg_finfo_test_is_full$my_finfo;
}

let pg_finfo_test_destroy$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_destroy(): Pg_finfo_record {
  return pg_finfo_test_destroy$my_finfo;
}

export let tidstore: TidStore = null;
export function set_tidstore(v: TidStore): TidStore { return (tidstore = v); }

export let tidstore_empty_size: number = 0;
export function set_tidstore_empty_size(v: number): number { return (tidstore_empty_size = v); }

// array for verification of some tests
export const items: ItemArray = new ItemArray();

/** comparator routine for ItemPointer */
export function itemptr_cmp(left: any, right: any): number {
  let lblk: BlockNumber = 0;
  let rblk: BlockNumber = 0;
  let loff: OffsetNumber = 0;
  let roff: OffsetNumber = 0;
  lblk = ItemPointerGetBlockNumber(ItemPointerData.of(left));
  rblk = ItemPointerGetBlockNumber(ItemPointerData.of(right));
  if (lblk < rblk) {
    return -1;
  }
  if (lblk > rblk) {
    return 1;
  }
  loff = ItemPointerGetOffsetNumber(ItemPointerData.of(left));
  roff = ItemPointerGetOffsetNumber(ItemPointerData.of(right));
  if (loff < roff) {
    return -1;
  }
  if (loff > roff) {
    return 1;
  }
  return 0;
}

export function offsetnumber_cmp(a: any, b: any): number {
  const l: OffsetNumber = asArr(a, "u16")[0];
  const r: OffsetNumber = asArr(b, "u16")[0];
  if (l < r) {
    return -1;
  } else if (l > r) {
    return 1;
  }
  return 0;
}

/**
 * Create a TidStore. If shared is false, the tidstore is created
 * on TopMemoryContext, otherwise on DSA. Although the tidstore
 * is created on DSA, only the same process can subsequently use
 * the tidstore. The tidstore handle is not shared anywhere.
 */
export function test_create(fcinfo: FunctionCallInfoBaseData): Datum {
  const shared: boolean = DatumGetBool(fcinfo.args[0].value);
  let old_ctx: MemoryContextData = null;
  // doesn't really matter, since it's just a hint
  const tidstore_max_size: number = 2097152;
  const array_init_size: number = 1024;
  // Create the TidStore on TopMemoryContext so that the same process use it
  // for subsequent tests.
  old_ctx = MemoryContextSwitchTo(TopMemoryContext);
  if (shared) {
    let tranche_id: number = 0;
    tranche_id = LWLockNewTrancheId($("test_tidstore"));
    tidstore = TidStoreCreateShared(tidstore_max_size, tranche_id);
    // Remain attached until end of backend or explicitly detached so that
    // the same process use the tidstore for subsequent tests.
    dsa_pin_mapping(TidStoreGetDSA(tidstore));
  } else {
    // VACUUM uses insert only, so we test the other option.
    tidstore = TidStoreCreateLocal(tidstore_max_size, false);
  }
  tidstore_empty_size = TidStoreMemoryUsage(tidstore);
  items.num_tids = 0;
  items.max_tids = Math.trunc(array_init_size / sizeof(ItemPointerData)) | 0;
  items.insert_tids = ItemPointerData.palloc(array_init_size);
  items.lookup_tids = ItemPointerData.palloc(array_init_size);
  items.iter_tids = ItemPointerData.palloc(array_init_size);
  MemoryContextSwitchTo(old_ctx);
  return 0;
}

export function sanity_check_array(ta: ArrayType): void {
  if (ta.dataoffset !== 0 && array_contains_nulls(ta)) {
    throw ereport(21, $c, 150, 'sanity_check_array')(errcode(67108994), errmsg("array must not contain nulls"));
  }
  if (ta.ndim > 1) {
    throw ereport(21, $c, 155, 'sanity_check_array')(errcode(130), errmsg("argument must be empty or one-dimensional array"));
  }
}

export function check_tidstore_available(): void {
  if (tidstore === null) {
    throw elog(21, $c, 164, 'check_tidstore_available')("tidstore is not created");
  }
}

export function purge_from_verification_array(blkno: BlockNumber): void {
  let dst: number = 0;
  for (let src: number = 0; src < items.num_tids; src++) {
    if (ItemPointerGetBlockNumber(ItemPointerData.at(items.insert_tids, src)) !== blkno) {
      setPlain(ItemPointerData.at(items.insert_tids, dst++), ItemPointerData.at(items.insert_tids, src), 6);
    }
  }
  items.num_tids = dst;
}

/** Set the given block and offsets pairs */
export function do_set_block_offsets(fcinfo: FunctionCallInfoBaseData): Datum {
  const blkno: BlockNumber = Number(BigInt.asUintN(32, DatumGetInt64(fcinfo.args[0].value)));
  const ta: ArrayType = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[1].value)));
  let offs: Arr<OffsetNumber> = null;
  let noffs: number = 0;
  check_tidstore_available();
  sanity_check_array(ta);
  noffs = ArrayGetNItems(ta.ndim, arrAt(ta.$add(ArrayType.$size), "i32"));
  offs = arrAt(ta.$add(ta.dataoffset !== 0 ? ta.dataoffset : alignDown(ArrayType.$size + 8 * ta.ndim + 7, 8)), "u16");
  // TidStoreSetBlockOffsets() requires offsets to be strictly ascending.
  pg_qsort(typed(offs, "u16"), noffs, 2, offsetnumber_cmp);
  // Set TIDs in the store
  TidStoreLockExclusive(tidstore);
  TidStoreSetBlockOffsets(tidstore, blkno, offs, noffs);
  TidStoreUnlock(tidstore);
  // Remove the existing items of blkno from the verification array
  purge_from_verification_array(blkno);
  // Set TIDs in verification array
  for (let i: number = 0; i < noffs; i++) {
    let tid: ItemPointerData = null;
    const idx: number = items.num_tids + i;
    // Enlarge the TID arrays if necessary
    if (idx >= items.max_tids) {
      items.max_tids = items.max_tids * 2;
      items.insert_tids = reallocOf(items.insert_tids, ItemPointerData, sizeof(ItemPointerData) * items.max_tids);
      items.lookup_tids = reallocOf(items.lookup_tids, ItemPointerData, sizeof(ItemPointerData) * items.max_tids);
      items.iter_tids = reallocOf(items.iter_tids, ItemPointerData, sizeof(ItemPointerData) * items.max_tids);
    }
    tid = ItemPointerData.at(items.insert_tids, idx);
    ItemPointerSet(tid, blkno, offs[i]);
  }
  // Update statistics
  items.num_tids += noffs;
  return Int64GetDatum(BigInt(blkno));
}

/** Verify TIDs in store against the array. */
export function check_set_block_offsets(fcinfo: FunctionCallInfoBaseData): Datum {
  let iter: TidStoreIter = null;
  let iter_result: TidStoreIterResult = null;
  let num_iter_tids: number = 0;
  let num_lookup_tids: number = 0;
  let prevblkno: BlockNumber = 0;
  check_tidstore_available();
  // lookup each member in the verification array
  for (let i: number = 0; i < items.num_tids; i++) {
    if (!TidStoreIsMember(tidstore, ItemPointerData.at(items.insert_tids, i))) {
      throw elog(21, $c, 247, 'check_set_block_offsets')("missing TID with block %u, offset %u", ItemPointerGetBlockNumber(ItemPointerData.at(items.insert_tids, i)), ItemPointerGetOffsetNumber(ItemPointerData.at(items.insert_tids, i)));
    }
  }
  // Lookup all possible TIDs for each distinct block in the verification
  // array and save successful lookups in the lookup array.
  for (let i: number = 0; i < items.num_tids; i++) {
    const blkno: BlockNumber = ItemPointerGetBlockNumber(ItemPointerData.at(items.insert_tids, i));
    if (i > 0 && blkno === prevblkno) {
      continue;
    }
    for (let offset: OffsetNumber = FirstOffsetNumber; offset < MaxOffsetNumber; offset++) {
      const tid = ItemPointerData.alloc();
      ItemPointerSet(tid, blkno, offset);
      TidStoreLockShare(tidstore);
      if (TidStoreIsMember(tidstore, tid)) {
        ItemPointerSet(ItemPointerData.at(items.lookup_tids, num_lookup_tids++), blkno, offset);
      }
      TidStoreUnlock(tidstore);
    }
    prevblkno = blkno;
  }
  // Collect TIDs stored in the tidstore, in order
  TidStoreLockShare(tidstore);
  iter = TidStoreBeginIterate(tidstore);
  while ((iter_result = TidStoreIterateNext(iter)) !== null) {
    let num_offsets: number = 0;
    const offsets = numbers(Uint16Array, 2048);
    num_offsets = TidStoreGetBlockOffsets(iter_result, offsets, 2048);
    for (let i: number = 0; i < num_offsets; i++) {
      ItemPointerSet(ItemPointerData.at(items.iter_tids, num_iter_tids++), iter_result.blkno, offsets[i]);
    }
  }
  TidStoreEndIterate(iter);
  TidStoreUnlock(tidstore);
  // Sort verification and lookup arrays and test that all arrays are the
  // same.
  if (num_lookup_tids !== items.num_tids) {
    throw elog(21, $c, 302, 'check_set_block_offsets')("should have %d TIDs, have %d", items.num_tids, num_lookup_tids);
  }
  if (num_iter_tids !== items.num_tids) {
    throw elog(21, $c, 304, 'check_set_block_offsets')("should have %d TIDs, have %d", items.num_tids, num_iter_tids);
  }
  pg_qsort(items.insert_tids, items.num_tids, sizeof(ItemPointerData), itemptr_cmp);
  pg_qsort(items.lookup_tids, items.num_tids, sizeof(ItemPointerData), itemptr_cmp);
  for (let i: number = 0; i < items.num_tids; i++) {
    if (itemptr_cmp(ItemPointerData.at(items.insert_tids, i), ItemPointerData.at(items.iter_tids, i)) !== 0) {
      throw elog(21, $c, 311, 'check_set_block_offsets')("TID iter array doesn't match verification array, got (%u,%u) expected (%u,%u)", ItemPointerGetBlockNumber(ItemPointerData.at(items.iter_tids, i)), ItemPointerGetOffsetNumber(ItemPointerData.at(items.iter_tids, i)), ItemPointerGetBlockNumber(ItemPointerData.at(items.insert_tids, i)), ItemPointerGetOffsetNumber(ItemPointerData.at(items.insert_tids, i)));
    }
    if (itemptr_cmp(ItemPointerData.at(items.insert_tids, i), ItemPointerData.at(items.lookup_tids, i)) !== 0) {
      throw elog(21, $c, 317, 'check_set_block_offsets')("TID lookup array doesn't match verification array, got (%u,%u) expected (%u,%u)", ItemPointerGetBlockNumber(ItemPointerData.at(items.lookup_tids, i)), ItemPointerGetOffsetNumber(ItemPointerData.at(items.lookup_tids, i)), ItemPointerGetBlockNumber(ItemPointerData.at(items.insert_tids, i)), ItemPointerGetOffsetNumber(ItemPointerData.at(items.insert_tids, i)));
    }
  }
  return 0;
}

/**
 * In real world use, we care if the memory usage is greater than
 * some configured limit. Here we just want to verify that
 * TidStoreMemoryUsage is not broken.
 */
export function test_is_full(fcinfo: FunctionCallInfoBaseData): Datum {
  let is_full: boolean = false;
  check_tidstore_available();
  is_full = TidStoreMemoryUsage(tidstore) > tidstore_empty_size;
  return BoolGetDatum(is_full);
}

/** Free the tidstore */
export function test_destroy(fcinfo: FunctionCallInfoBaseData): Datum {
  check_tidstore_available();
  TidStoreDestroy(tidstore);
  tidstore = null;
  items.num_tids = 0;
  pfree(items.insert_tids);
  pfree(items.lookup_tids);
  pfree(items.iter_tids);
  return 0;
}
