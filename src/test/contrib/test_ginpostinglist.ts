// test_ginpostinglist.c
//   Test varbyte-encoding in ginpostinglist.c
//
// Copyright (c) 2019-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_ginpostinglist/test_ginpostinglist.c
import { ginCompressPostingList, ginPostingListDecode } from '../../backend/access/gin/ginpostinglist.ts';
import { ItemPointerEquals } from '../../backend/storage/page/itemptr.ts';
import { MaxHeapTuplesPerPage } from '../../include/access/htup_details.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { MaxBlockNumber } from '../../include/storage/block.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerSet } from '../../include/storage/itemptr.inline.ts';
import { Datum, alignDown, charArray, struct } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import type { GinPostingList } from '../../include/access/ginblock.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';

/** For error reports. */
const $c = 'test_ginpostinglist.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_test_ginpostinglist$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_ginpostinglist(): Pg_finfo_record {
  return pg_finfo_test_ginpostinglist$my_finfo;
}

/**
 * Encodes a pair of TIDs, and decodes it back. The first TID is always
 * (0, 1), the second one is formed from the blk/off arguments. The 'maxsize'
 * argument is passed to ginCompressPostingList(); it can be used to test the
 * overflow checks.
 *
 * The reason that we test a pair, instead of just a single TID, is that
 * the GinPostingList stores the first TID as is, and the varbyte-encoding
 * is only used for the deltas between TIDs. So testing a single TID would
 * not exercise the varbyte encoding at all.
 *
 * This function prints NOTICEs to describe what is tested, and how large the
 * resulting GinPostingList is. Any incorrect results, e.g. if the encode +
 * decode round trip doesn't return the original input, are reported as
 * ERRORs.
 */
export function test_itemptr_pair(blk: BlockNumber, off: OffsetNumber, maxsize: number): void {
  let decoded_itemptrs: ItemPointerData = null;
  let pl: GinPostingList = null;
  const nwritten = [0];
  const ndecoded = [0];
  elog(18, $c, 49, 'test_itemptr_pair')?.("testing with (%u, %d), (%u, %d), max %d bytes", 0, 1, blk, off, maxsize);
  const orig_itemptrs = ItemPointerData.array(2);
  ItemPointerSet(orig_itemptrs, 0, 1);
  ItemPointerSet(ItemPointerData.at(orig_itemptrs, 1), blk, off);
  // Encode, and decode it back
  pl = ginCompressPostingList(orig_itemptrs, 2, maxsize, nwritten);
  elog(18, $c, 56, 'test_itemptr_pair')?.("encoded %d item pointers to %zu bytes", nwritten[0], 8 /* bytes */ + alignDown(pl.nbytes + 1, 2));
  if (8 /* bytes */ + alignDown(pl.nbytes + 1, 2) > maxsize) {
    throw elog(21, $c, 60, 'test_itemptr_pair')("overflow: result was %zu bytes, max %d", 8 /* bytes */ + alignDown(pl.nbytes + 1, 2), maxsize);
  }
  decoded_itemptrs = ginPostingListDecode(pl, ndecoded);
  if (nwritten[0] !== ndecoded[0]) {
    elog(18, $c, 65, 'test_itemptr_pair')?.("encoded %d itemptrs, %d came back", nwritten[0], ndecoded[0]);
  }
  // Check the result
  if (!ItemPointerEquals(orig_itemptrs, decoded_itemptrs)) {
    throw elog(21, $c, 69, 'test_itemptr_pair')("mismatch on first itemptr: (%u, %d) vs (%u, %d)", 0, 1, ItemPointerGetBlockNumber(decoded_itemptrs), ItemPointerGetOffsetNumber(decoded_itemptrs));
  }
  if (ndecoded[0] === 2 && !ItemPointerEquals(ItemPointerData.at(orig_itemptrs, 1), ItemPointerData.at(decoded_itemptrs, 1))) {
    throw elog(21, $c, 77, 'test_itemptr_pair')("mismatch on second itemptr: (%u, %d) vs (%u, %d)", blk, off, ItemPointerGetBlockNumber(ItemPointerData.at(decoded_itemptrs, 1)), ItemPointerGetOffsetNumber(ItemPointerData.at(decoded_itemptrs, 1)));
  }
}

/** SQL-callable entry point to perform all tests. */
export function test_ginpostinglist(fcinfo: FunctionCallInfoBaseData): Datum {
  test_itemptr_pair(0, 2, 14);
  test_itemptr_pair(0, MaxHeapTuplesPerPage, 14);
  test_itemptr_pair(MaxBlockNumber, MaxHeapTuplesPerPage, 14);
  test_itemptr_pair(MaxBlockNumber, MaxHeapTuplesPerPage, 16);
  return 0;
}
