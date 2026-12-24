// bitmapset.c
//   PostgreSQL generic bitmap set package
//
// A bitmap set can represent any set of nonnegative integers, although
// it is mainly intended for sets where the maximum value is not large,
// say at most a few hundred.  By convention, we always represent a set with
// the minimum possible number of words, i.e, there are never any trailing
// zero words.  Enforcing this requires that an empty set is represented as
// NULL.  Because an empty Bitmapset is represented as NULL, a non-NULL
// Bitmapset always has at least 1 Bitmapword.  We can exploit this fact to
// speed up various loops over the Bitmapset's words array by using "do while"
// loops instead of "for" loops.  This means the code does not waste time
// checking the loop condition before the first iteration.  For Bitmapsets
// containing only a single word (likely the majority of them) this halves the
// number of loop condition checks.
//
// Callers must ensure that the set returned by functions in this file which
// adjust the members of an existing set is assigned to all pointers pointing
// to that existing set.  No guarantees are made that we'll ever modify the
// existing set in-place and return it.
//
// To help find bugs caused by callers failing to record the return value of
// the function which manipulates an existing set, we support building with
// REALLOCATE_BITMAPSETS.  This results in the set being reallocated each time
// the set is altered and the existing being pfreed.  This is useful as if any
// references still exist to the old set, we're more likely to notice as
// any users of the old set will be accessing pfree'd memory.  This option is
// only intended to be used for debugging.
//
// Copyright (c) 2003-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/nodes/bitmapset.c
import { hash_any } from '../../include/common/hashfn.inline.ts';
import { BITS_PER_BITMAPWORD, BMS_DIFFERENT, BMS_EMPTY_SET, BMS_EQUAL, BMS_MULTIPLE, BMS_SINGLETON, BMS_SUBSET1, BMS_SUBSET2, Bitmapset } from '../../include/nodes/bitmapset.ts';
import { T_Bitmapset } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { pg_leftmost_one_pos32, pg_popcount, pg_popcount32, pg_rightmost_one_pos32 } from '../../include/port/pg_bitutils.inline.ts';
import { Arr, allocOf, allocSome, bytesOf, copyAs, numbers, reallocOf } from '../../runtime/c.ts';
import { DatumGetUInt32 } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { BMS_Comparison, BMS_Membership, bitmapword } from '../../include/nodes/bitmapset.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';

/** For error reports. */
const $c = 'bitmapset.c';

// This is a well-known cute trick for isolating the rightmost one-bit
// in a word.  It assumes two's complement arithmetic.  Consider any
// nonzero value, and focus attention on the rightmost one.  The value is
// then something like
//       xxxxxx10000
// where x's are unspecified bits.  The two's complement negative is formed
// by inverting all the bits and adding one.  Inversion gives
//       yyyyyy01111
// where each y is the inverse of the corresponding x.  Incrementing gives
//       yyyyyy10000
// and then ANDing with the original value gives
//       00000010000
// This works for all cases except original value = zero, where of course
// we get zero.

/** bms_copy - make a palloc'd copy of a bitmapset */
export function bms_copy(a: Bitmapset): Bitmapset {
  if (a === null) {
    return null;
  }
  const n = a.nwords, words = a.words, result = new Bitmapset(), copy = numbers(Uint32Array, n);
  for (let i = 0; i < n; i++) {
    copy[i] = words[i];
  }
  result.type = a.type;
  result.nwords = n;
  result.words = copy;
  return result;
}

/** bms_equal - are two bitmapsets equal? or both NULL? */
export function bms_equal(a: Bitmapset, b: Bitmapset): boolean {
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null) {
    if (b === null) {
      return true;
    }
    return false;
  } else if (b === null) {
    return false;
  }
  // can't be equal if the word counts don't match
  if (a.nwords !== b.nwords) {
    return false;
  }
  // check each word matches
  i = 0;
  do {
    if (a.words[i] !== b.words[i]) {
      return false;
    }
  } while (++i < a.nwords);
  return true;
}

/**
 * bms_compare - qsort-style comparator for bitmapsets
 *
 * This guarantees to report values as equal iff bms_equal would say they are
 * equal.  Otherwise, the highest-numbered bit that is set in one value but
 * not the other determines the result.  (This rule means that, for example,
 * {6} is greater than {5}, which seems plausible.)
 */
export function bms_compare(a: Bitmapset, b: Bitmapset): number {
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null) {
    return b === null ? 0 : -1;
  } else if (b === null) {
    return 1;
  }
  // the set with the most words must be greater
  if (a.nwords !== b.nwords) {
    return a.nwords > b.nwords ? 1 : -1;
  }
  i = a.nwords - 1;
  do {
    const aw: bitmapword = a.words[i];
    const bw: bitmapword = b.words[i];
    if (aw !== bw) {
      return aw > bw ? 1 : -1;
    }
  } while (--i >= 0);
  return 0;
}

/** bms_make_singleton - build a bitmapset containing a single member */
export function bms_make_singleton(x: number): Bitmapset {
  if (x < 0) {
    throw elog(21, $c, 223, 'bms_make_singleton')("negative bitmapset member not allowed");
  }
  const result = new Bitmapset();
  result.type = T_Bitmapset;
  result.nwords = (x >> 5) + 1;
  result.words = numbers(Uint32Array, (x >> 5) + 1);
  result.words[x >> 5] = (1 << (x & 31)) >>> 0;
  return result;
}

/**
 * bms_free - free a bitmapset
 *
 * Same as pfree except for allowing NULL input
 */
export function bms_free(a: Bitmapset): void {
  if (a) {
    pfree(a);
  }
}

/**
 * bms_union - create and return a new set containing all members from both
 * input sets.  Both inputs are left unmodified.
 */
export function bms_union(a: Bitmapset, b: Bitmapset): Bitmapset {
  let result: Bitmapset = null;
  let other: Bitmapset = null;
  let otherlen: number = 0;
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null) {
    return bms_copy(b);
  }
  if (b === null) {
    return bms_copy(a);
  }
  // Identify shorter and longer input; copy the longer one
  if (a.nwords <= b.nwords) {
    result = bms_copy(b);
    other = a;
  } else {
    result = bms_copy(a);
    other = b;
  }
  // And union the shorter input into the result
  otherlen = other.nwords;
  i = 0;
  do {
    result.words[i] = (result.words[i] | other.words[i]) >>> 0;
  } while (++i < otherlen);
  return result;
}

/**
 * bms_intersect - create and return a new set containing members which both
 * input sets have in common.  Both inputs are left unmodified.
 */
export function bms_intersect(a: Bitmapset, b: Bitmapset): Bitmapset {
  let result: Bitmapset = null;
  let other: Bitmapset = null;
  let lastnonzero: number = 0;
  let resultlen: number = 0;
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null || b === null) {
    return null;
  }
  // Identify shorter and longer input; copy the shorter one
  if (a.nwords <= b.nwords) {
    result = bms_copy(a);
    other = b;
  } else {
    result = bms_copy(b);
    other = a;
  }
  // And intersect the longer input with the result
  resultlen = result.nwords;
  lastnonzero = -1;
  i = 0;
  do {
    result.words[i] = (result.words[i] & other.words[i]) >>> 0;
    if (result.words[i] !== 0) {
      lastnonzero = i;
    }
  } while (++i < resultlen);
  // If we computed an empty result, we must return NULL
  if (lastnonzero === -1) {
    pfree(result);
    return null;
  }
  // get rid of trailing zero words
  result.nwords = lastnonzero + 1;
  return result;
}

/**
 * bms_difference - create and return a new set containing all the members of
 * 'a' without the members of 'b'.
 */
export function bms_difference(a: Bitmapset, b: Bitmapset): Bitmapset {
  let result: Bitmapset = null;
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null) {
    return null;
  }
  if (b === null) {
    return bms_copy(a);
  }
  // In Postgres' usage, an empty result is a very common case, so it's
  // worth optimizing for that by testing bms_nonempty_difference().  This
  // saves us a palloc/pfree cycle compared to checking after-the-fact.
  if (!bms_nonempty_difference(a, b)) {
    return null;
  }
  // Copy the left input
  result = bms_copy(a);
  // And remove b's bits from result
  if (result.nwords > b.nwords) {
    // We'll never need to remove trailing zero words when 'a' has more
    // words than 'b' as the additional words must be non-zero.
    i = 0;
    do {
      result.words[i] = (result.words[i] & ~b.words[i] >>> 0) >>> 0;
    } while (++i < b.nwords);
  } else {
    let lastnonzero: number = -1;
    // we may need to remove trailing zero words from the result.
    i = 0;
    do {
      result.words[i] = (result.words[i] & ~b.words[i] >>> 0) >>> 0;
      // remember the last non-zero word
      if (result.words[i] !== 0) {
        lastnonzero = i;
      }
    } while (++i < result.nwords);
    // trim off trailing zero words
    result.nwords = lastnonzero + 1;
  }
  // Need not check for empty result, since we handled that case above
  return result;
}

/** bms_is_subset - is A a subset of B? */
export function bms_is_subset(a: Bitmapset, b: Bitmapset): boolean {
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null) {
    return true; // empty set is a subset of anything
  }
  if (b === null) {
    return false;
  }
  // 'a' can't be a subset of 'b' if it contains more words
  if (a.nwords > b.nwords) {
    return false;
  }
  // Check all 'a' members are set in 'b'
  i = 0;
  do {
    if ((a.words[i] & ~b.words[i] >>> 0) >>> 0 !== 0) {
      return false;
    }
  } while (++i < a.nwords);
  return true;
}

/**
 * bms_subset_compare - compare A and B for equality/subset relationships
 *
 * This is more efficient than testing bms_is_subset in both directions.
 */
export function bms_subset_compare(a: Bitmapset, b: Bitmapset): BMS_Comparison {
  let result: BMS_Comparison = 0;
  let shortlen: number = 0;
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null) {
    if (b === null) {
      return BMS_EQUAL;
    }
    return BMS_SUBSET1;
  }
  if (b === null) {
    return BMS_SUBSET2;
  }
  // Check common words
  result = BMS_EQUAL; // status so far
  shortlen = a.nwords < b.nwords ? a.nwords : b.nwords;
  i = 0;
  do {
    const aword: bitmapword = a.words[i];
    const bword: bitmapword = b.words[i];
    if ((aword & ~bword >>> 0) >>> 0 !== 0) {
      // a is not a subset of b
      if (result === BMS_SUBSET1) {
        return BMS_DIFFERENT;
      }
      result = BMS_SUBSET2;
    }
    if ((bword & ~aword >>> 0) >>> 0 !== 0) {
      // b is not a subset of a
      if (result === BMS_SUBSET2) {
        return BMS_DIFFERENT;
      }
      result = BMS_SUBSET1;
    }
  } while (++i < shortlen);
  // Check extra words
  if (a.nwords > b.nwords) {
    // if a has more words then a is not a subset of b
    if (result === BMS_SUBSET1) {
      return BMS_DIFFERENT;
    }
    return BMS_SUBSET2;
  } else if (a.nwords < b.nwords) {
    // if b has more words then b is not a subset of a
    if (result === BMS_SUBSET2) {
      return BMS_DIFFERENT;
    }
    return BMS_SUBSET1;
  }
  return result;
}

/** bms_is_member - is X a member of A? */
export function bms_is_member(x: number, a: Bitmapset): boolean {
  let wordnum: number = 0;
  let bitnum: number = 0;
  // XXX better to just return false for x<0 ?
  if (x < 0) {
    throw elog(21, $c, 519, 'bms_is_member')("negative bitmapset member not allowed");
  }
  if (a === null) {
    return false;
  }
  wordnum = Math.trunc(x / 32);
  bitnum = x % 32;
  if (wordnum >= a.nwords) {
    return false;
  }
  if ((a.words[wordnum] & (1 << bitnum) >>> 0) >>> 0 !== 0) {
    return true;
  }
  return false;
}

/**
 * bms_member_index
 *   determine 0-based index of member x in the bitmap
 *
 * Returns (-1) when x is not a member.
 */
export function bms_member_index(a: Bitmapset, x: number): number {
  let bitnum: number = 0;
  let wordnum: number = 0;
  let result: number = 0;
  let mask: bitmapword = 0;
  // return -1 if not a member of the bitmap
  if (!bms_is_member(x, a)) {
    return -1;
  }
  wordnum = Math.trunc(x / 32);
  bitnum = x % 32;
  // count bits in preceding words
  result = Number(BigInt.asIntN(32, BigInt.asUintN(64, BigInt.asUintN(64, BigInt(result)) + pg_popcount(bytesOf(a.words, "u32"), wordnum * 4 | 0))));
  // Now add bits of the last word, but only those before the item. We can
  // do that by applying a mask and then using popcount again. To get
  // 0-based index, we want to count only preceding bits, not the item
  // itself, so we subtract 1.
  mask = (((1 << bitnum) >>> 0) - 1) >>> 0;
  result += pg_popcount32((a.words[wordnum] & mask) >>> 0);
  return result;
}

/** bms_overlap - do sets overlap (ie, have a nonempty intersection)? */
export function bms_overlap(a: Bitmapset, b: Bitmapset): boolean {
  let shortlen: number = 0;
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null || b === null) {
    return false;
  }
  // Check words in common
  shortlen = a.nwords < b.nwords ? a.nwords : b.nwords;
  i = 0;
  do {
    if ((a.words[i] & b.words[i]) >>> 0 !== 0) {
      return true;
    }
  } while (++i < shortlen);
  return false;
}

/** bms_overlap_list - does a set overlap an integer list? */
export function bms_overlap_list(a: Bitmapset, b: List): boolean {
  let lc: ListCell = null;
  let wordnum: number = 0;
  let bitnum: number = 0;
  if (a === null || b === null) {
    return false;
  }
  for (let lc__state = { l: b, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const x: number = lc.int_value;
    if (x < 0) {
      throw elog(21, $c, 617, 'bms_overlap_list')("negative bitmapset member not allowed");
    }
    wordnum = Math.trunc(x / 32);
    bitnum = x % 32;
    if (wordnum < a.nwords) {
      if ((a.words[wordnum] & (1 << bitnum) >>> 0) >>> 0 !== 0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * bms_nonempty_difference - do sets have a nonempty difference?
 *
 * i.e., are any members set in 'a' that are not also set in 'b'.
 */
export function bms_nonempty_difference(a: Bitmapset, b: Bitmapset): boolean {
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null) {
    return false;
  }
  if (b === null) {
    return true;
  }
  // if 'a' has more words then it must contain additional members
  if (a.nwords > b.nwords) {
    return true;
  }
  // Check all 'a' members are set in 'b'
  i = 0;
  do {
    if ((a.words[i] & ~b.words[i] >>> 0) >>> 0 !== 0) {
      return true;
    }
  } while (++i < a.nwords);
  return false;
}

/**
 * bms_singleton_member - return the sole integer member of set
 *
 * Raises error if |a| is not 1.
 */
export function bms_singleton_member(a: Bitmapset): number {
  let result: number = -1;
  let nwords: number = 0;
  let wordnum: number = 0;
  if (a === null) {
    throw elog(21, $c, 674, 'bms_singleton_member')("bitmapset is empty");
  }
  nwords = a.nwords;
  wordnum = 0;
  do {
    const w: bitmapword = a.words[wordnum];
    if (w !== 0) {
      if (result >= 0 || ((w | 0) & -(w | 0)) >>> 0 !== w) {
        throw elog(21, $c, 685, 'bms_singleton_member')("bitmapset has multiple members");
      }
      result = wordnum * BITS_PER_BITMAPWORD;
      result += pg_rightmost_one_pos32(w);
    }
  } while (++wordnum < nwords);
  // we don't expect non-NULL sets to be empty
  return result;
}

/**
 * bms_get_singleton_member
 *
 * Test whether the given set is a singleton.
 * If so, set *member to the value of its sole member, and return true.
 * If not, return false, without changing *member.
 *
 * This is more convenient and faster than calling bms_membership() and then
 * bms_singleton_member(), if we don't care about distinguishing empty sets
 * from multiple-member sets.
 */
export function bms_get_singleton_member(a: Bitmapset, member: Arr<number>): boolean {
  let result: number = -1;
  let nwords: number = 0;
  let wordnum: number = 0;
  if (a === null) {
    return false;
  }
  nwords = a.nwords;
  wordnum = 0;
  do {
    const w: bitmapword = a.words[wordnum];
    if (w !== 0) {
      if (result >= 0 || ((w | 0) & -(w | 0)) >>> 0 !== w) {
        return false;
      }
      result = wordnum * BITS_PER_BITMAPWORD;
      result += pg_rightmost_one_pos32(w);
    }
  } while (++wordnum < nwords);
  // we don't expect non-NULL sets to be empty
  member[0] = result;
  return true;
}

/** bms_num_members - count members of set */
export function bms_num_members(a: Bitmapset): number {
  if (a === null) {
    return 0;
  }
  // fast-path for common case
  if (a.nwords === 1) {
    return pg_popcount32(a.words[0]);
  }
  return Number(BigInt.asIntN(32, pg_popcount(bytesOf(a.words, "u32"), a.nwords * 4 | 0)));
}

/**
 * bms_membership - does a set have zero, one, or multiple members?
 *
 * This is faster than making an exact count with bms_num_members().
 */
export function bms_membership(a: Bitmapset): BMS_Membership {
  let result: BMS_Membership = BMS_EMPTY_SET;
  let nwords: number = 0;
  let wordnum: number = 0;
  if (a === null) {
    return BMS_EMPTY_SET;
  }
  nwords = a.nwords;
  wordnum = 0;
  do {
    const w: bitmapword = a.words[wordnum];
    if (w !== 0) {
      if (result !== BMS_EMPTY_SET || ((w | 0) & -(w | 0)) >>> 0 !== w) {
        return BMS_MULTIPLE;
      }
      result = BMS_SINGLETON;
    }
  } while (++wordnum < nwords);
  return result;
}

/**
 * bms_add_member - add a specified member to set
 *
 * 'a' is recycled when possible.
 */
export function bms_add_member(a: Bitmapset, x: number): Bitmapset {
  let wordnum: number = 0;
  let bitnum: number = 0;
  if (x < 0) {
    throw elog(21, $c, 807, 'bms_add_member')("negative bitmapset member not allowed");
  }
  if (a === null) {
    return bms_make_singleton(x);
  }
  wordnum = Math.trunc(x / 32);
  bitnum = x % 32;
  // enlarge the set if necessary
  if (wordnum >= a.nwords) {
    const oldnwords: number = a.nwords;
    let i: number = 0;
    a = reallocOf(a, Bitmapset, 8 /* words */ + (wordnum + 1) * 4);
    a.nwords = wordnum + 1;
    // zero out the enlarged portion
    i = oldnwords;
    do {
      a.words[i] = 0;
    } while (++i < a.nwords);
  }
  a.words[wordnum] = (a.words[wordnum] | (1 << bitnum) >>> 0) >>> 0;
  return a;
}

/**
 * bms_del_member - remove a specified member from set
 *
 * No error if x is not currently a member of set
 *
 * 'a' is recycled when possible.
 */
export function bms_del_member(a: Bitmapset, x: number): Bitmapset {
  let wordnum: number = 0;
  let bitnum: number = 0;
  if (x < 0) {
    throw elog(21, $c, 860, 'bms_del_member')("negative bitmapset member not allowed");
  }
  if (a === null) {
    return null;
  }
  wordnum = Math.trunc(x / 32);
  bitnum = x % 32;
  // member can't exist.  Return 'a' unmodified
  if (wordnum >= a.nwords) {
    return a;
  }
  a.words[wordnum] = (a.words[wordnum] & ~((1 << bitnum) >>> 0) >>> 0) >>> 0;
  // when last word becomes empty, trim off all trailing empty words
  if (a.words[wordnum] === 0 && wordnum === a.nwords - 1) {
    // find the last non-empty word and make that the new final word
    for (let i: number = wordnum - 1; i >= 0; i--) {
      if (a.words[i] !== 0) {
        a.nwords = i + 1;
        return a;
      }
    }
    // the set is now empty
    pfree(a);
    return null;
  }
  return a;
}

/** bms_add_members - like bms_union, but left input is recycled when possible */
export function bms_add_members(a: Bitmapset, b: Bitmapset): Bitmapset {
  let result: Bitmapset = null;
  let other: Bitmapset = null;
  let otherlen: number = 0;
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null) {
    return bms_copy(b);
  }
  if (b === null) {
    return a;
  }
  // Identify shorter and longer input; copy the longer one if needed
  if (a.nwords < b.nwords) {
    result = bms_copy(b);
    other = a;
  } else {
    result = a;
    other = b;
  }
  // And union the shorter input into the result
  otherlen = other.nwords;
  i = 0;
  do {
    result.words[i] = (result.words[i] | other.words[i]) >>> 0;
  } while (++i < otherlen);
  if (result !== a) {
    pfree(a);
  }
  return result;
}

/**
 * bms_replace_members
 *   Remove all existing members from 'a' and repopulate the set with members
 *   from 'b', recycling 'a', when possible.
 */
export function bms_replace_members(a: Bitmapset, b: Bitmapset): Bitmapset {
  let i: number = 0;
  if (a === null) {
    return bms_copy(b);
  }
  if (b === null) {
    pfree(a);
    return null;
  }
  if (a.nwords < b.nwords) {
    a = reallocOf(a, Bitmapset, 8 /* words */ + b.nwords * 4);
  }
  i = 0;
  do {
    a.words[i] = b.words[i];
  } while (++i < b.nwords);
  a.nwords = b.nwords;
  return a;
}

/**
 * bms_add_range
 *   Add members in the range of 'lower' to 'upper' to the set.
 *
 * Note this could also be done by calling bms_add_member in a loop, however,
 * using this function will be faster when the range is large as we work at
 * the bitmapword level rather than at bit level.
 */
export function bms_add_range(a: Bitmapset, lower: number, upper: number): Bitmapset {
  let lwordnum: number = 0;
  let lbitnum: number = 0;
  let uwordnum: number = 0;
  let ushiftbits: number = 0;
  let wordnum: number = 0;
  // do nothing if nothing is called for, without further checking
  if (upper < lower) {
    return a;
  }
  if (lower < 0) {
    throw elog(21, $c, 1024, 'bms_add_range')("negative bitmapset member not allowed");
  }
  uwordnum = Math.trunc(upper / 32);
  if (a === null) {
    a = allocOf(Bitmapset, 8 /* words */ + (uwordnum + 1) * 4);
    a.type = T_Bitmapset;
    a.nwords = uwordnum + 1;
  } else if (uwordnum >= a.nwords) {
    const oldnwords: number = a.nwords;
    let i: number = 0;
    // ensure we have enough words to store the upper bit
    a = reallocOf(a, Bitmapset, 8 /* words */ + (uwordnum + 1) * 4);
    a.nwords = uwordnum + 1;
    // zero out the enlarged portion
    i = oldnwords;
    do {
      a.words[i] = 0;
    } while (++i < a.nwords);
  }
  wordnum = lwordnum = Math.trunc(lower / 32);
  lbitnum = lower % 32;
  ushiftbits = BITS_PER_BITMAPWORD - (upper % 32 + 1);
  // Special case when lwordnum is the same as uwordnum we must perform the
  // upper and lower masking on the word.
  if (lwordnum === uwordnum) {
    a.words[lwordnum] = (a.words[lwordnum] | (~((((1 << lbitnum) >>> 0) - 1) >>> 0) >>> 0 & 4294967295 >>> ushiftbits) >>> 0) >>> 0;
  } else {
    // turn on lbitnum and all bits left of it
    a.words[wordnum] = (a.words[wordnum] | ~((((1 << lbitnum) >>> 0) - 1) >>> 0) >>> 0) >>> 0;
    wordnum++;
    // turn on all bits for any intermediate words
    while (wordnum < uwordnum) {
      a.words[wordnum++] = 4294967295;
    }
    // turn on upper's bit and all bits right of it.
    a.words[uwordnum] = (a.words[uwordnum] | 4294967295 >>> ushiftbits) >>> 0;
  }
  return a;
}

/**
 * bms_int_members - like bms_intersect, but left input is recycled when
 * possible
 */
export function bms_int_members(a: Bitmapset, b: Bitmapset): Bitmapset {
  let lastnonzero: number = 0;
  let shortlen: number = 0;
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null) {
    return null;
  }
  if (b === null) {
    pfree(a);
    return null;
  }
  // Intersect b into a; we need never copy
  shortlen = a.nwords < b.nwords ? a.nwords : b.nwords;
  lastnonzero = -1;
  i = 0;
  do {
    a.words[i] = (a.words[i] & b.words[i]) >>> 0;
    if (a.words[i] !== 0) {
      lastnonzero = i;
    }
  } while (++i < shortlen);
  // If we computed an empty result, we must return NULL
  if (lastnonzero === -1) {
    pfree(a);
    return null;
  }
  // get rid of trailing zero words
  a.nwords = lastnonzero + 1;
  return a;
}

/**
 * bms_del_members - delete members in 'a' that are set in 'b'.  'a' is
 * recycled when possible.
 */
export function bms_del_members(a: Bitmapset, b: Bitmapset): Bitmapset {
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null) {
    return null;
  }
  if (b === null) {
    return a;
  }
  // Remove b's bits from a; we need never copy
  if (a.nwords > b.nwords) {
    // We'll never need to remove trailing zero words when 'a' has more
    // words than 'b'.
    i = 0;
    do {
      a.words[i] = (a.words[i] & ~b.words[i] >>> 0) >>> 0;
    } while (++i < b.nwords);
  } else {
    let lastnonzero: number = -1;
    // we may need to remove trailing zero words from the result.
    i = 0;
    do {
      a.words[i] = (a.words[i] & ~b.words[i] >>> 0) >>> 0;
      // remember the last non-zero word
      if (a.words[i] !== 0) {
        lastnonzero = i;
      }
    } while (++i < a.nwords);
    // check if 'a' has become empty
    if (lastnonzero === -1) {
      pfree(a);
      return null;
    }
    // trim off any trailing zero words
    a.nwords = lastnonzero + 1;
  }
  return a;
}

/** bms_join - like bms_union, but *either* input *may* be recycled */
export function bms_join(a: Bitmapset, b: Bitmapset): Bitmapset {
  let result: Bitmapset = null;
  let other: Bitmapset = null;
  let otherlen: number = 0;
  let i: number = 0;
  // Handle cases where either input is NULL
  if (a === null) {
    return b;
  }
  if (b === null) {
    return a;
  }
  // Identify shorter and longer input; use longer one as result
  if (a.nwords < b.nwords) {
    result = b;
    other = a;
  } else {
    result = a;
    other = b;
  }
  // And union the shorter input into the result
  otherlen = other.nwords;
  i = 0;
  do {
    result.words[i] = (result.words[i] | other.words[i]) >>> 0;
  } while (++i < otherlen);
  if (other !== result) {
    // pure paranoia
    pfree(other);
  }
  return result;
}

/**
 * bms_next_member - find next member of a set
 *
 * Returns smallest member greater than "prevbit", or -2 if there is none.
 * "prevbit" must NOT be less than -1, or the behavior is unpredictable.
 *
 * This is intended as support for iterating through the members of a set.
 * The typical pattern is
 *
 *     x = -1;
 *     while ((x = bms_next_member(inputset, x)) >= 0)
 *       process member x;
 *
 * Notice that when there are no more members, we return -2, not -1 as you
 * might expect.  The rationale for that is to allow distinguishing the
 * loop-not-started state (x == -1) from the loop-completed state (x == -2).
 * It makes no difference in simple loop usage, but complex iteration logic
 * might need such an ability.
 */
export function bms_next_member(a: Bitmapset, prevbit: number): number {
  let currbit: number = prevbit >>> 0;
  let nwords: number = 0;
  let mask: bitmapword = 0;
  if (a === null) {
    return -2;
  }
  nwords = a.nwords;
  // use an unsigned int to avoid the risk that int overflows
  currbit = (currbit + 1) >>> 0;
  mask = (4294967295 << currbit % 32) >>> 0;
  for (let wordnum: number = (currbit / 32) >>> 0 | 0; wordnum < nwords; wordnum++) {
    let w: bitmapword = a.words[wordnum];
    // ignore bits before currbit
    w = (w & mask) >>> 0;
    if (w !== 0) {
      let result: number = 0;
      result = wordnum * BITS_PER_BITMAPWORD;
      result += pg_rightmost_one_pos32(w);
      return result;
    }
    // in subsequent words, consider all bits
    mask = 4294967295;
  }
  return -2;
}

/**
 * bms_prev_member - find prev member of a set
 *
 * Returns largest member less than "prevbit", or -2 if there is none.
 * "prevbit" must NOT be more than one above the highest possible bit that can
 * be set in the Bitmapset at its current size.
 *
 * To ease finding the highest set bit for the initial loop, the special
 * prevbit value of -1 can be passed to have the function find the highest
 * valued member in the set.
 *
 * This is intended as support for iterating through the members of a set in
 * reverse.  The typical pattern is
 *
 *     x = -1;
 *     while ((x = bms_prev_member(inputset, x)) >= 0)
 *       process member x;
 *
 * Notice that when there are no more members, we return -2, not -1 as you
 * might expect.  The rationale for that is to allow distinguishing the
 * loop-not-started state (x == -1) from the loop-completed state (x == -2).
 * It makes no difference in simple loop usage, but complex iteration logic
 * might need such an ability.
 */
export function bms_prev_member(a: Bitmapset, prevbit: number): number {
  let currbit: number = 0;
  let ushiftbits: number = 0;
  let mask: bitmapword = 0;
  // If set is NULL or if there are no more bits to the right then we've
  // nothing to do.
  if (a === null || prevbit === 0) {
    return -2;
  }
  // Validate callers didn't give us something out of range
  // Transform -1 (or any negative number) to the highest possible bit we
  // could have set.  We do this in unsigned math to avoid the risk of
  // overflowing a signed int.
  if (prevbit < 0) {
    currbit = ((Math.imul(a.nwords >>> 0, BITS_PER_BITMAPWORD) >>> 0) - 1) >>> 0;
  } else {
    currbit = prevbit - 1 >>> 0;
  }
  ushiftbits = (BITS_PER_BITMAPWORD - ((currbit % 32 + 1) >>> 0)) >>> 0 | 0;
  mask = 4294967295 >>> ushiftbits;
  for (let wordnum: number = (currbit / 32) >>> 0 | 0; wordnum >= 0; wordnum--) {
    let w: bitmapword = a.words[wordnum];
    // mask out bits left of currbit
    w = (w & mask) >>> 0;
    if (w !== 0) {
      let result: number = 0;
      result = wordnum * BITS_PER_BITMAPWORD;
      result += pg_leftmost_one_pos32(w);
      return result;
    }
    // in subsequent words, consider all bits
    mask = 4294967295;
  }
  return -2;
}

/** bms_hash_value - compute a hash key for a Bitmapset */
export function bms_hash_value(a: Bitmapset): number {
  if (a === null) {
    return 0; // All empty sets hash to 0
  }
  return DatumGetUInt32(hash_any(bytesOf(a.words, "u32"), a.nwords * 4 | 0));
}

/**
 * bitmap_hash - hash function for keys that are (pointers to) Bitmapsets
 *
 * Note: don't forget to specify bitmap_match as the match function!
 */
export function bitmap_hash(key: any, keysize: number): number {
  return bms_hash_value(key[0]);
}

/** bitmap_match - match function to use with bitmap_hash */
export function bitmap_match(key1: any, key2: any, keysize: number): number {
  return +!bms_equal(key1[0], key2[0]);
}
