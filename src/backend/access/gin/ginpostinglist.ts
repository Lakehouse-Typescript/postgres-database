// ginpostinglist.c
//   routines for dealing with posting lists.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/ginpostinglist.c
import { tbm_add_tuples } from '../../nodes/tidbitmap.ts';
import { ginCompareItemPointers } from '../../../include/access/gin_private.inline.ts';
import { GinPostingList } from '../../../include/access/ginblock.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumberNoCheck, ItemPointerSetBlockNumber, ItemPointerSetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { Arr, Mem, Ptr, alignDown, memOf, memcpy, newBytes, offOf, ptrTo, reallocOf, setPlain, sizeof } from '../../../runtime/c.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { TIDBitmap } from '../../nodes/tidbitmap.ts';

export const MaxHeapTuplesPerPageBits = 11;
export const MaxBytesPerInteger = 7;

// For encoding purposes, item pointers are represented as 64-bit unsigned
// integers. The lowest 11 bits represent the offset number, and the next
// lowest 32 bits are the block number. That leaves 21 bits unused, i.e.
// only 43 low bits are used.
//
// 11 bits is enough for the offset number, because MaxHeapTuplesPerPage <
// 2^11 on all supported block sizes. We are frugal with the bits, because
// smaller integers use fewer bytes in the varbyte encoding, saving disk
// space. (If we get a new table AM in the future that wants to use the full
// range of possible offset numbers, we'll need to change this.)
//
// These 43-bit integers are encoded using varbyte encoding. In each byte,
// the 7 low bits contain data, while the highest bit is a continuation bit.
// When the continuation bit is set, the next byte is part of the same
// integer, otherwise this is the last byte of this integer. 43 bits need
// at most 7 bytes in this encoding:
//
// 0XXXXXXX
// 1XXXXXXX 0XXXXYYY
// 1XXXXXXX 1XXXXYYY 0YYYYYYY
// 1XXXXXXX 1XXXXYYY 1YYYYYYY 0YYYYYYY
// 1XXXXXXX 1XXXXYYY 1YYYYYYY 1YYYYYYY 0YYYYYYY
// 1XXXXXXX 1XXXXYYY 1YYYYYYY 1YYYYYYY 1YYYYYYY 0YYYYYYY
// 1XXXXXXX 1XXXXYYY 1YYYYYYY 1YYYYYYY 1YYYYYYY 1YYYYYYY 0uuuuuuY
//
// X = bits used for offset number
// Y = bits used for block number
// u = unused bit
//
// The bytes are in stored in little-endian order.
//
// An important property of this encoding is that removing an item from list
// never increases the size of the resulting compressed posting list. Proof:
//
// Removing number is actually replacement of two numbers with their sum. We
// have to prove that varbyte encoding of a sum can't be longer than varbyte
// encoding of its summands. Sum of two numbers is at most one bit wider than
// the larger of the summands. Widening a number by one bit enlarges its length
// in varbyte encoding by at most one byte. Therefore, varbyte encoding of sum
// is at most one byte longer than varbyte encoding of larger summand. Lesser
// summand is at least one byte, so the sum cannot take more space than the
// summands, Q.E.D.
//
// This property greatly simplifies VACUUM, which can assume that posting
// lists always fit on the same page after vacuuming. Note that even though
// that holds for removing items from a posting list, you must also be
// careful to not cause expansion e.g. when merging uncompressed items on the
// page into the compressed lists, when vacuuming.

// How many bits do you need to encode offset number? OffsetNumber is a 16-bit
// integer, but you can't fit that many items on a page. 11 ought to be more
// than enough. It's tempting to derive this from MaxHeapTuplesPerPage, and
// use the minimum number of bits, but that would require changing the on-disk
// format if MaxHeapTuplesPerPage changes. Better to leave some slack.

/** Max. number of bytes needed to encode the largest supported integer. */
export function itemptr_to_uint64(iptr: ItemPointerData): bigint {
  let val: bigint = 0n;
  val = BigInt(ItemPointerGetBlockNumberNoCheck(iptr));
  val = BigInt.asUintN(64, val << 11n);
  val = val | BigInt(ItemPointerGetOffsetNumberNoCheck(iptr));
  return val;
}

export function uint64_to_itemptr(val: bigint, iptr: ItemPointerData): void {
  ItemPointerSetOffsetNumber(iptr, Number(BigInt.asUintN(16, val & 2047n)));
  val = val >> 11n;
  ItemPointerSetBlockNumber(iptr, Number(BigInt.asUintN(32, val)));
}

/** Varbyte-encode 'val' into *ptr. *ptr is incremented to next integer. */
export function encode_varbyte(val: bigint, ptr: Arr<Ptr>): void {
  let $tmp: Ptr;
  let p$: Mem = memOf($tmp = ptr[0]), p = offOf($tmp);
  while (val > 127n) {
    p$.u8[p++] = Number(BigInt.asUintN(8, 128n | val & 127n));
    val = val >> 7n;
  }
  p$.u8[p++] = Number(BigInt.asUintN(8, val));
  ptr[0] = ptrTo(p$, p);
}

/** Decode varbyte-encoded integer at *ptr. *ptr is incremented to next integer. */
export function decode_varbyte(ptr: Arr<Ptr>): bigint {
  let $tmp: Ptr;
  let val: bigint = 0n;
  let p$: Mem = memOf($tmp = ptr[0]), p = offOf($tmp);
  let c: bigint = 0n;
  // 1st byte
  c = BigInt(p$.u8[p++]);
  val = c & 127n;
  if (c & 128n) {
    // 2nd byte
    c = BigInt(p$.u8[p++]);
    val = val | BigInt.asUintN(64, (c & 127n) << 7n);
    if (c & 128n) {
      // 3rd byte
      c = BigInt(p$.u8[p++]);
      val = val | BigInt.asUintN(64, (c & 127n) << 14n);
      if (c & 128n) {
        // 4th byte
        c = BigInt(p$.u8[p++]);
        val = val | BigInt.asUintN(64, (c & 127n) << 21n);
        if (c & 128n) {
          // 5th byte
          c = BigInt(p$.u8[p++]);
          val = val | BigInt.asUintN(64, (c & 127n) << 28n);
          if (c & 128n) {
            // 6th byte
            c = BigInt(p$.u8[p++]);
            val = val | BigInt.asUintN(64, (c & 127n) << 35n);
            if (c & 128n) {
              // 7th byte, should not have continuation bit
              c = BigInt(p$.u8[p++]);
              val = val | BigInt.asUintN(64, c << 42n);
            }
          }
        }
      }
    }
  }
  ptr[0] = ptrTo(p$, p);
  return val;
}

/**
 * Encode a posting list.
 *
 * The encoded list is returned in a palloc'd struct, which will be at most
 * 'maxsize' bytes in size.  The number items in the returned segment is
 * returned in *nwritten. If it's not equal to nipd, not all the items fit
 * in 'maxsize', and only the first *nwritten were encoded.
 *
 * The allocated size of the returned struct is short-aligned, and the padding
 * byte at the end, if any, is zero.
 */
export function ginCompressPostingList(ipd: ItemPointerData, nipd: number, maxsize: number, nwritten: Arr<number>): GinPostingList {
  let prev: bigint = 0n;
  let totalpacked: number = 0;
  let maxbytes: number = 0;
  let result: GinPostingList = null;
  const ptr = [null] as Arr<Ptr>;
  let endptr: Ptr = null;
  maxsize = alignDown(maxsize, 2) | 0;
  result = GinPostingList.palloc(maxsize);
  maxbytes = maxsize - 8 /* bytes */ | 0;
  // Store the first special item
  setPlain(result, ipd, 6);
  prev = itemptr_to_uint64(result);
  ptr[0] = result.bytes;
  endptr = result.bytes.$add(maxbytes);
  for (totalpacked = 1; totalpacked < nipd; totalpacked++) {
    const val: bigint = itemptr_to_uint64(ItemPointerData.at(ipd, totalpacked));
    const delta: bigint = BigInt.asUintN(64, val - prev);
    if (endptr.$o - ptr[0].$o >= MaxBytesPerInteger) {
      encode_varbyte(delta, ptr);
    } else {
      // There are less than 7 bytes left. Have to check if the next
      // item fits in that space before writing it out.
      const buf = newBytes(7);
      const p = [buf];
      encode_varbyte(delta, p);
      if (p[0].$o - buf.$o > endptr.$o - ptr[0].$o) {
        break;
      }
      // output is full
      memcpy(ptr[0], buf, p[0].$o - buf.$o);
      ptr[0] = ptr[0].$add(p[0].$o - buf.$o);
    }
    prev = val;
  }
  result.nbytes = ptr[0].$o - result.bytes.$o & 0xffff;
  // If we wrote an odd number of bytes, zero out the padding byte at the
  // end.
  if (result.nbytes !== alignDown(result.nbytes + 1, 2)) {
    result.bytes$put(result.nbytes, 0);
  }
  if (nwritten) {
    nwritten[0] = totalpacked;
  }
  // Check that the encoded segment decodes back to the original items.
  return result;
}

/**
 * Decode a compressed posting list into an array of item pointers.
 * The number of items is returned in *ndecoded.
 */
export function ginPostingListDecode(plist: GinPostingList, ndecoded_out: Arr<number>): ItemPointerData {
  return ginPostingListDecodeAllSegments(plist, 8 /* bytes */ + alignDown(plist.nbytes + 1, 2) | 0, ndecoded_out);
}

/**
 * Decode multiple posting list segments into an array of item pointers.
 * The number of items is returned in *ndecoded_out. The segments are stored
 * one after each other, with total size 'len' bytes.
 */
export function ginPostingListDecodeAllSegments(segment: GinPostingList, len: number, ndecoded_out: Arr<number>): ItemPointerData {
  let result: ItemPointerData = null;
  let nallocated: number = 0;
  let val: bigint = 0n;
  const endseg: Ptr = segment.$add(len);
  let ndecoded: number = 0;
  const ptr = [null] as Arr<Ptr>;
  let endptr: Ptr = null;
  // Guess an initial size of the array.
  nallocated = segment.nbytes * 2 + 1;
  result = ItemPointerData.palloc(nallocated * sizeof(ItemPointerData));
  ndecoded = 0;
  while (segment.$o < endseg.$o) {
    // enlarge output array if needed
    if (ndecoded >= nallocated) {
      nallocated = nallocated * 2;
      result = reallocOf(result, ItemPointerData, nallocated * sizeof(ItemPointerData));
    }
    // copy the first item
    setPlain(ItemPointerData.at(result, ndecoded), segment, 6);
    ndecoded++;
    val = itemptr_to_uint64(segment);
    ptr[0] = segment.bytes;
    endptr = segment.bytes.$add(segment.nbytes);
    while (ptr[0].$o < endptr.$o) {
      // enlarge output array if needed
      if (ndecoded >= nallocated) {
        nallocated = nallocated * 2;
        result = reallocOf(result, ItemPointerData, nallocated * sizeof(ItemPointerData));
      }
      val = BigInt.asUintN(64, val + decode_varbyte(ptr));
      uint64_to_itemptr(val, ItemPointerData.at(result, ndecoded));
      ndecoded++;
    }
    segment = GinPostingList.from(segment, 8 /* bytes */ + alignDown(segment.nbytes + 1, 2));
  }
  if (ndecoded_out) {
    ndecoded_out[0] = ndecoded;
  }
  return result;
}

/** Add all item pointers from a bunch of posting lists to a TIDBitmap. */
export function ginPostingListDecodeAllSegmentsToTbm(ptr: GinPostingList, len: number, tbm: TIDBitmap): number {
  const ndecoded = [0];
  let items: ItemPointerData = null;
  items = ginPostingListDecodeAllSegments(ptr, len, ndecoded);
  tbm_add_tuples(tbm, items, ndecoded[0], false);
  pfree(items);
  return ndecoded[0];
}

/**
 * Merge two ordered arrays of itempointers, eliminating any duplicates.
 *
 * Returns a palloc'd array, and *nmerged is set to the number of items in
 * the result, after eliminating duplicates.
 */
export function ginMergeItemPointers(a: ItemPointerData, na: number, b: ItemPointerData, nb: number, nmerged: Arr<number>): ItemPointerData {
  let dst: ItemPointerData = null;
  dst = ItemPointerData.palloc(((na + nb) >>> 0) * sizeof(ItemPointerData));
  // If the argument arrays don't overlap, we can just append them to each
  // other.
  if (na === 0 || nb === 0 || ginCompareItemPointers(ItemPointerData.at(a, (na - 1) >>> 0), b) < 0) {
    memcpy(dst, a, na * sizeof(ItemPointerData));
    memcpy(ItemPointerData.at(dst, na), b, nb * sizeof(ItemPointerData));
    nmerged[0] = (na + nb) >>> 0 | 0;
  } else if (ginCompareItemPointers(ItemPointerData.at(b, (nb - 1) >>> 0), a) < 0) {
    memcpy(dst, b, nb * sizeof(ItemPointerData));
    memcpy(ItemPointerData.at(dst, nb), a, na * sizeof(ItemPointerData));
    nmerged[0] = (na + nb) >>> 0 | 0;
  } else {
    let dptr: ItemPointerData = dst;
    let aptr: ItemPointerData = a;
    let bptr: ItemPointerData = b;
    while ((aptr.$o - a.$o) / 6 < na && (bptr.$o - b.$o) / 6 < nb) {
      const cmp: number = ginCompareItemPointers(aptr, bptr);
      if (cmp > 0) {
        setPlain((dptr = ItemPointerData.at(dptr, 1), ItemPointerData.at(dptr, -1)), (bptr = ItemPointerData.at(bptr, 1), ItemPointerData.at(bptr, -1)), 6);
      } else if (cmp === 0) {
        // only keep one copy of the identical items
        setPlain((dptr = ItemPointerData.at(dptr, 1), ItemPointerData.at(dptr, -1)), (bptr = ItemPointerData.at(bptr, 1), ItemPointerData.at(bptr, -1)), 6);
        aptr = ItemPointerData.at(aptr, 1);
      } else {
        setPlain((dptr = ItemPointerData.at(dptr, 1), ItemPointerData.at(dptr, -1)), (aptr = ItemPointerData.at(aptr, 1), ItemPointerData.at(aptr, -1)), 6);
      }
    }
    while ((aptr.$o - a.$o) / 6 < na) {
      setPlain((dptr = ItemPointerData.at(dptr, 1), ItemPointerData.at(dptr, -1)), (aptr = ItemPointerData.at(aptr, 1), ItemPointerData.at(aptr, -1)), 6);
    }
    while ((bptr.$o - b.$o) / 6 < nb) {
      setPlain((dptr = ItemPointerData.at(dptr, 1), ItemPointerData.at(dptr, -1)), (bptr = ItemPointerData.at(bptr, 1), ItemPointerData.at(bptr, -1)), 6);
    }
    nmerged[0] = (dptr.$o - dst.$o) / 6 | 0;
  }
  return dst;
}
