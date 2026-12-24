// kwlookup.c
//   Key word lookup for PostgreSQL
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/common/kwlookup.c
import { GetScanKeyword } from '../include/common/kwlookup.inline.ts';
import { Mem, Ptr, memOf, offOf, ptrTo, toInt8 } from '../runtime/c.ts';
import { strlen } from '../runtime/libc.ts';
import type { ScanKeywordList } from '../include/common/kwlookup.ts';

/**
 * ScanKeywordLookup - see if a given word is a keyword
 *
 * The list of keywords to be matched against is passed as a ScanKeywordList.
 *
 * Returns the keyword number (0..N-1) of the keyword, or -1 if no match.
 * Callers typically use the keyword number to index into information
 * arrays, but that is no concern of this code.
 *
 * The match is done case-insensitively.  Note that we deliberately use a
 * dumbed-down case conversion that will only translate 'A'-'Z' into 'a'-'z',
 * even if we are in a locale where tolower() would produce more or different
 * translations.  This is to conform to the SQL99 spec, which says that
 * keywords are to be matched in this way even though non-keyword identifiers
 * receive a different case-normalization mapping.
 */
export function ScanKeywordLookup(str_in: Ptr, keywords: ScanKeywordList): number {
  let $tmp: Ptr;
  let str$ = memOf(str_in), str = offOf(str_in);
  let len: number = 0;
  let h: number = 0;
  let kw$: Mem = null, kw = 0;
  // Reject immediately if too long to be any keyword.  This saves useless
  // hashing and downcasing work on long strings.
  len = strlen(ptrTo(str$, str));
  if (len > keywords.max_kw_len) {
    return -1;
  }
  // Compute the hash function.  We assume it was generated to produce
  // case-insensitive results.  Since it's a perfect hash, we need only
  // match to the specific keyword it identifies.
  h = keywords.hash(ptrTo(str$, str), len);
  // An out-of-range result implies no match
  if (h < 0 || h >= keywords.num_keywords) {
    return -1;
  }
  // Compare character-by-character to see if we have a match, applying an
  // ASCII-only downcasing to the input characters.  We must not use
  // tolower() since it may produce the wrong translation in some locales
  // (eg, Turkish).
  kw$ = memOf($tmp = GetScanKeyword(h, keywords)), kw = offOf($tmp);
  while (str$.i8[str] !== 0 /* \x0 */) {
    let ch: number = str$.i8[str++];
    if (ch >= 65 /* 'A' */ && ch <= 90 /* 'Z' */) {
      ch = toInt8(ch + 32);
    }
    if (ch !== kw$.i8[kw++]) {
      return -1;
    }
  }
  if (kw$.i8[kw] !== 0 /* \x0 */) {
    return -1;
  }
  // Success!
  return h;
}
