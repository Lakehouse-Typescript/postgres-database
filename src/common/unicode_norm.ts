// unicode_norm.c
//   Normalize a Unicode string
//
// This implements Unicode normalization, per the documentation at
// https://www.unicode.org/reports/tr15/.
//
// Portions Copyright (c) 2017-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/common/unicode_norm.c
import { UNICODE_NFC, UNICODE_NFD, UNICODE_NFKC, UNICODE_NFKD, UNICODE_NORM_QC_MAYBE, UNICODE_NORM_QC_NO, UNICODE_NORM_QC_YES } from '../include/common/unicode_norm.ts';
import { UnicodeDecompInfo, UnicodeRecompInfo } from '../include/common/unicode_norm_hashfunc.inline.ts';
import { pg_unicode_decomposition } from '../include/common/unicode_norm_table.ts';
import { UnicodeDecompMain, UnicodeDecomp_codepoints } from '../include/common/unicode_norm_table.inline.ts';
import { pg_unicode_normprops } from '../include/common/unicode_normprops_table.ts';
import { UnicodeNormInfo_NFC_QC, UnicodeNormInfo_NFKC_QC } from '../include/common/unicode_normprops_table.inline.ts';
import { pg_bswap32, pg_bswap64 } from '../include/port/pg_bswap.inline.ts';
import { Arr, globalRef, numbers, scalarBox, subArr, typed } from '../runtime/c.ts';
import { pfree } from '../runtime/memory.ts';
import type { UnicodeNormalizationForm, UnicodeNormalizationQC } from '../include/common/unicode_norm.ts';
import type { pg_unicode_decompinfo, pg_unicode_recompinfo } from '../include/common/unicode_norm_hashfunc.ts';
import type { pg_unicode_norminfo } from '../include/common/unicode_normprops_table.ts';

export const SBASE = 44032;
export const SCOUNT = 11172;
export const TCOUNT = 28;
export const LBASE = 4352;
export const LCOUNT = 19;
export const VBASE = 4449;
export const VCOUNT = 21;
export const TBASE = 4519;

// Constants for calculations with Hangul characters

// U+AC00

// U+1100

// U+1161

// U+11A7

/**
 * get_code_entry
 *
 * Get the entry corresponding to code in the decomposition lookup table.
 * The backend version of this code uses a perfect hash function for the
 * lookup, while the frontend version uses a binary search.
 */
export function get_code_entry(code: number): pg_unicode_decomposition {
  let h: number = 0;
  const hashkey = scalarBox("u32", 0);
  const decompinfo = UnicodeDecompInfo.$clone();
  // Compute the hash function. The hash key is the codepoint with the bytes
  // in network order.
  hashkey[0] = pg_bswap32(code);
  h = decompinfo.hash(typed(hashkey, "u32"));
  // An out-of-range result implies no match
  if (h < 0 || h >= decompinfo.num_decomps) {
    return null;
  }
  // Since it's a perfect hash, we need only match to the specific codepoint
  // it identifies.
  if (code !== pg_unicode_decomposition.at(decompinfo.decomps, h).codepoint) {
    return null;
  }
  // Success!
  return pg_unicode_decomposition.at(decompinfo.decomps, h);
}

/** Get the combining class of the given codepoint. */
export function get_canonical_class(code: number): number {
  const entry: pg_unicode_decomposition = get_code_entry(code);
  // If no entries are found, the character used is either a Hangul
  // character or a character with a class of 0 and no decompositions.
  if (entry === null) {
    return 0;
  } else {
    return entry.comb_class;
  }
}

/**
 * Given a decomposition entry looked up earlier, get the decomposed
 * characters.
 *
 * Note: the returned pointer can point to statically allocated buffer, and
 * is only valid until next call to this function!
 */
let get_code_decomposition$x: number = 0;

export function get_code_decomposition(entry: pg_unicode_decomposition, dec_size: Arr<number>): Arr<number> {
  if ((entry.dec_size_flags & 0x40) !== 0) {
    get_code_decomposition$x = entry.dec_index;
    dec_size[0] = 1;
    return globalRef(() => get_code_decomposition$x, (v) => { get_code_decomposition$x = v; }, "u32");
  } else {
    dec_size[0] = entry.dec_size_flags & 0x1f;
    return subArr(UnicodeDecomp_codepoints, entry.dec_index);
  }
}

/**
 * Calculate how many characters a given character will decompose to.
 *
 * This needs to recurse, if the character decomposes into characters that
 * are, in turn, decomposable.
 */
export function get_decomposed_size(code: number, compat: boolean): number {
  let entry: pg_unicode_decomposition = null;
  let size: number = 0;
  let i: number = 0;
  let decomp: Arr<number> = null;
  const dec_size = [0];
  // Fast path for Hangul characters not stored in tables to save memory as
  // decomposition is algorithmic. See
  // https://www.unicode.org/reports/tr15/tr15-18.html, annex 10 for details
  // on the matter.
  if (code >= SBASE && code < SBASE + SCOUNT) {
    let tindex: number = 0;
    let sindex: number = 0;
    sindex = (code - SBASE) >>> 0;
    tindex = sindex % TCOUNT;
    if (tindex !== 0) {
      return 3;
    }
    return 2;
  }
  entry = get_code_entry(code);
  // Just count current code if no other decompositions.  A NULL entry is
  // equivalent to a character with class 0 and no decompositions.
  if (entry === null || (entry.dec_size_flags & 0x1f) === 0 || !compat && (entry.dec_size_flags & 0x20) !== 0) {
    return 1;
  }
  // If this entry has other decomposition codes look at them as well. First
  // get its decomposition in the list of tables available.
  decomp = get_code_decomposition(entry, dec_size);
  for (i = 0; i < dec_size[0]; i++) {
    const lcode: number = decomp[i];
    size += get_decomposed_size(lcode, compat);
  }
  return size;
}

/**
 * Recompose a set of characters. For hangul characters, the calculation
 * is algorithmic. For others, an inverse lookup at the decomposition
 * table is necessary. Returns true if a recomposition can be done, and
 * false otherwise.
 */
export function recompose_code(start: number, code: number, result: Arr<number>): boolean {
  // Handle Hangul characters algorithmically, per the Unicode spec.
  //
  // Check if two current characters are L and V.
  if (start >= LBASE && start < LBASE + LCOUNT && code >= VBASE && code < VBASE + VCOUNT) {
    // make syllable of form LV
    const lindex: number = (start - LBASE) >>> 0;
    const vindex: number = (code - VBASE) >>> 0;
    result[0] = (SBASE + (Math.imul(((Math.imul(lindex, VCOUNT) >>> 0) + vindex) >>> 0, TCOUNT) >>> 0)) >>> 0;
    return true;
  // Check if two current characters are LV and T
  } else if (start >= SBASE && start < SBASE + SCOUNT && ((start - SBASE) >>> 0) % TCOUNT === 0 && code > TBASE && code < TBASE + TCOUNT) {
    // make syllable of form LVT
    const tindex: number = (code - TBASE) >>> 0;
    result[0] = (start + tindex) >>> 0;
    return true;
  } else {
    let entry: pg_unicode_decomposition = null;
    // Do an inverse lookup of the decomposition tables to see if anything
    // matches. The comparison just needs to be a perfect match on the
    // sub-table of size two, because the start character has already been
    // recomposed partially.  This lookup uses a perfect hash function for
    // the backend code.
    let h: number = 0;
    let inv_lookup_index: number = 0;
    const hashkey = scalarBox("u64", 0n);
    const recompinfo = UnicodeRecompInfo.$clone();
    // Compute the hash function. The hash key is formed by concatenating
    // bytes of the two codepoints in network order. See also
    // src/common/unicode/generate-unicode_norm_table.pl.
    hashkey[0] = pg_bswap64(BigInt.asUintN(64, BigInt(start) << 32n) | BigInt(code));
    h = recompinfo.hash(typed(hashkey, "u64"));
    // An out-of-range result implies no match
    if (h < 0 || h >= recompinfo.num_recomps) {
      return false;
    }
    inv_lookup_index = recompinfo.inverse_lookup[h];
    entry = pg_unicode_decomposition.at(UnicodeDecompMain, inv_lookup_index);
    if (start === UnicodeDecomp_codepoints[entry.dec_index] && code === UnicodeDecomp_codepoints[entry.dec_index + 1]) {
      result[0] = entry.codepoint;
      return true;
    }
    // !FRONTEND
  }
  return false;
}

/**
 * Decompose the given code into the array given by caller. The
 * decomposition begins at the position given by caller, saving one
 * lookup on the decomposition table. The current position needs to be
 * updated here to let the caller know from where to continue filling
 * in the array result.
 */
export function decompose_code(code: number, compat: boolean, result: Arr<Arr<number>>, current: Arr<number>): void {
  let entry: pg_unicode_decomposition = null;
  let i: number = 0;
  let decomp: Arr<number> = null;
  const dec_size = [0];
  // Fast path for Hangul characters not stored in tables to save memory as
  // decomposition is algorithmic. See
  // https://www.unicode.org/reports/tr15/tr15-18.html, annex 10 for details
  // on the matter.
  if (code >= SBASE && code < SBASE + SCOUNT) {
    let l: number = 0;
    let v: number = 0;
    let tindex: number = 0;
    let sindex: number = 0;
    const res: Arr<number> = result[0];
    sindex = (code - SBASE) >>> 0;
    l = (LBASE + ((sindex / (VCOUNT * TCOUNT)) >>> 0)) >>> 0;
    v = (VBASE + ((sindex % (VCOUNT * TCOUNT) / TCOUNT) >>> 0)) >>> 0;
    tindex = sindex % TCOUNT;
    res[current[0]] = l;
    current[0]++;
    res[current[0]] = v;
    current[0]++;
    if (tindex !== 0) {
      res[current[0]] = (TBASE + tindex) >>> 0;
      current[0]++;
    }
    return;
  }
  entry = get_code_entry(code);
  // Just fill in with the current decomposition if there are no
  // decomposition codes to recurse to.  A NULL entry is equivalent to a
  // character with class 0 and no decompositions, so just leave also in
  // this case.
  if (entry === null || (entry.dec_size_flags & 0x1f) === 0 || !compat && (entry.dec_size_flags & 0x20) !== 0) {
    const res: Arr<number> = result[0];
    res[current[0]] = code;
    current[0]++;
    return;
  }
  // If this entry has other decomposition codes look at them as well.
  decomp = get_code_decomposition(entry, dec_size);
  for (i = 0; i < dec_size[0]; i++) {
    const lcode: number = decomp[i];
    // Leave if no more decompositions
    decompose_code(lcode, compat, result, current);
  }
}

/**
 * unicode_normalize - Normalize a Unicode string to the specified form.
 *
 * The input is a 0-terminated array of codepoints.
 *
 * In frontend, returns a 0-terminated array of codepoints, allocated with
 * malloc. Or NULL if we run out of memory. In backend, the returned
 * string is palloc'd instead, and OOM is reported with ereport().
 */
export function unicode_normalize(form: UnicodeNormalizationForm, input: Arr<number>): Arr<number> {
  const compat: boolean = form === UNICODE_NFKC || form === UNICODE_NFKD;
  const recompose: boolean = form === UNICODE_NFC || form === UNICODE_NFKC;
  const decomp_chars = [null] as Arr<Arr<number>>;
  let recomp_chars: Arr<number> = null;
  let decomp_size: number = 0;
  const current_size = [0];
  let count: number = 0;
  let p$: Arr<number> = null, p = 0;
  // variables for recomposition
  let last_class: number = 0;
  let starter_pos: number = 0;
  let target_pos: number = 0;
  let starter_ch: number = 0;
  // First, do character decomposition
  // Calculate how many characters long the decomposed version will be.
  //
  // Some characters decompose to quite a few code points, so that the
  // decomposed version's size could overrun MaxAllocSize, and even 32-bit
  // size_t, even though the input string presumably fits in that.  In
  // frontend we want to just return NULL in that case, so monitor the sum
  // and exit early once we'd need more than MaxAllocSize bytes.
  decomp_size = 0;
  for (p$ = input, p = 0; p$[p]; subArr(p$, p++)) {
    decomp_size += get_decomposed_size(p$[p], compat);
    if (decomp_size > 268435455) {
      // Exit loop and let palloc() throw error below
      break;
    }
  }
  decomp_chars[0] = numbers(Uint32Array, decomp_size + 1);
  if (decomp_chars[0] === null) {
    return null;
  }
  // Now fill in each entry recursively. This needs a second pass on the
  // decomposition table.
  current_size[0] = 0;
  for (p$ = input, p = 0; p$[p]; subArr(p$, p++)) {
    decompose_code(p$[p], compat, decomp_chars, current_size);
  }
  decomp_chars[0][decomp_size] = 0 /* \x0 */;
  // Leave if there is nothing to decompose
  if (decomp_size === 0) {
    return decomp_chars[0];
  }
  // Now apply canonical ordering.
  for (count = 1; count < decomp_size; count++) {
    const prev: number = decomp_chars[0][count - 1];
    const next: number = decomp_chars[0][count];
    let tmp: number = 0;
    const prevClass: number = get_canonical_class(prev);
    const nextClass: number = get_canonical_class(next);
    // Per Unicode (https://www.unicode.org/reports/tr15/tr15-18.html)
    // annex 4, a sequence of two adjacent characters in a string is an
    // exchangeable pair if the combining class (from the Unicode
    // Character Database) for the first character is greater than the
    // combining class for the second, and the second is not a starter.  A
    // character is a starter if its combining class is 0.
    if (prevClass === 0 || nextClass === 0) {
      continue;
    }
    if (prevClass <= nextClass) {
      continue;
    }
    // exchange can happen
    tmp = decomp_chars[0][count - 1];
    decomp_chars[0][count - 1] = decomp_chars[0][count];
    decomp_chars[0][count] = tmp;
    // backtrack to check again
    if (count > 1) {
      count -= 2;
    }
  }
  if (!recompose) {
    return decomp_chars[0];
  }
  // The last phase of NFC and NFKC is the recomposition of the reordered
  // Unicode string using combining classes. The recomposed string cannot be
  // longer than the decomposed one, so make the allocation of the output
  // string based on that assumption.
  recomp_chars = numbers(Uint32Array, decomp_size + 1);
  if (recomp_chars === null) {
    pfree(decomp_chars[0]);
    return null;
  }
  last_class = -1; // this eliminates a special check
  starter_pos = 0;
  target_pos = 1;
  starter_ch = recomp_chars[0] = decomp_chars[0][0];
  for (count = 1; count < decomp_size; count++) {
    const ch: number = decomp_chars[0][count];
    const ch_class: number = get_canonical_class(ch);
    const composite = [0];
    if (last_class < ch_class && recompose_code(starter_ch, ch, composite)) {
      recomp_chars[starter_pos] = composite[0];
      starter_ch = composite[0];
    } else if (ch_class === 0) {
      starter_pos = target_pos;
      starter_ch = ch;
      last_class = -1;
      recomp_chars[target_pos++] = ch;
    } else {
      last_class = ch_class;
      recomp_chars[target_pos++] = ch;
    }
  }
  recomp_chars[target_pos] = 0 /* \x0 */;
  pfree(decomp_chars[0]);
  return recomp_chars;
}

// Normalization "quick check" algorithm; see
// <http://www.unicode.org/reports/tr15/#Detecting_Normalization_Forms>

/** We only need this in the backend. */
export function qc_hash_lookup(ch: number, norminfo: pg_unicode_norminfo): pg_unicode_normprops {
  let h: number = 0;
  const hashkey = scalarBox("u32", 0);
  // Compute the hash function. The hash key is the codepoint with the bytes
  // in network order.
  hashkey[0] = pg_bswap32(ch);
  h = norminfo.hash(typed(hashkey, "u32"));
  // An out-of-range result implies no match
  if (h < 0 || h >= norminfo.num_normprops) {
    return null;
  }
  // Since it's a perfect hash, we need only match to the specific codepoint
  // it identifies.
  if (ch !== pg_unicode_normprops.at(norminfo.normprops, h).codepoint) {
    return null;
  }
  // Success!
  return pg_unicode_normprops.at(norminfo.normprops, h);
}

/** Look up the normalization quick check character property */
export function qc_is_allowed(form: UnicodeNormalizationForm, ch: number): UnicodeNormalizationQC {
  let found: pg_unicode_normprops = null;
  switch (form) {
    case UNICODE_NFC:
      found = qc_hash_lookup(ch, UnicodeNormInfo_NFC_QC);
      break;
    case UNICODE_NFKC:
      found = qc_hash_lookup(ch, UnicodeNormInfo_NFKC_QC);
      break;
    default:
      break;
  }
  if (found) {
    return found.quickcheck >>> 0;
  } else {
    return UNICODE_NORM_QC_YES;
  }
}

export function unicode_is_normalized_quickcheck(form: UnicodeNormalizationForm, input: Arr<number>): UnicodeNormalizationQC {
  let lastCanonicalClass: number = 0;
  let result: UnicodeNormalizationQC = UNICODE_NORM_QC_YES;
  // For the "D" forms, we don't run the quickcheck.  We don't include the
  // lookup tables for those because they are huge, checking for these
  // particular forms is less common, and running the slow path is faster
  // for the "D" forms than the "C" forms because you don't need to
  // recompose, which is slow.
  if (form === UNICODE_NFD || form === UNICODE_NFKD) {
    return 4294967295;
  }
  for (let p$: Arr<number> = input, p = 0; p$[p]; subArr(p$, p++)) {
    const ch: number = p$[p];
    let canonicalClass: number = 0;
    let check: UnicodeNormalizationQC = 0;
    canonicalClass = get_canonical_class(ch);
    if (lastCanonicalClass > canonicalClass && canonicalClass !== 0) {
      return UNICODE_NORM_QC_NO;
    }
    check = qc_is_allowed(form, ch);
    if ((check | 0) === UNICODE_NORM_QC_NO) {
      return UNICODE_NORM_QC_NO;
    } else if ((check | 0) === UNICODE_NORM_QC_MAYBE) {
      result = 4294967295;
    }
    lastCanonicalClass = canonicalClass;
  }
  return result;
}
