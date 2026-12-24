// stringinfo_mb.c
//   Multibyte encoding-aware additional StringInfo facilities
//
// This is separate from common/stringinfo.c so that frontend users
// of that file need not pull in unnecessary multibyte-encoding support
// code.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/mb/stringinfo_mb.c
import { pg_mbcliplen } from './mbutils.ts';
import { pnstrdup } from '../mmgr/mcxt.ts';
import { appendBinaryStringInfoNT, appendStringInfo, appendStringInfoChar } from '../../../common/stringinfo.ts';
import { Ptr } from '../../../runtime/c.ts';
import { strchr, strlen } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

/**
 * appendStringInfoStringQuoted
 *
 * Append up to maxlen bytes from s to str, or the whole input string if
 * maxlen < 0, adding single quotes around it and doubling all single quotes.
 * Add an ellipsis if the copy is incomplete.
 */
export function appendStringInfoStringQuoted(str: StringInfoData, s: Ptr, maxlen: number): void {
  let copy: Ptr = null;
  let chunk_search_start: Ptr = null;
  let chunk_copy_start: Ptr = null;
  let chunk_end: Ptr = null;
  let slen: number = 0;
  let ellipsis: boolean = false;
  slen = strlen(s) | 0;
  if (maxlen >= 0 && maxlen < slen) {
    const finallen: number = pg_mbcliplen(s, slen, maxlen);
    copy = pnstrdup(s, finallen);
    chunk_search_start = copy;
    chunk_copy_start = copy;
    ellipsis = true;
  } else {
    chunk_search_start = s;
    chunk_copy_start = s;
    ellipsis = false;
  }
  str.len + 1 >= str.maxlen ? appendStringInfoChar(str, 39 /* ''' */) : (str.data.$put(str.len, 39 /* ''' */), str.data.$put(++str.len, 0 /* \x0 */));
  while ((chunk_end = strchr(chunk_search_start, 39 /* ''' */)) !== null) {
    // copy including the found delimiting '
    appendBinaryStringInfoNT(str, chunk_copy_start, chunk_end.$o - chunk_copy_start.$o + 1 | 0);
    // in order to double it, include this ' into the next chunk as well
    chunk_copy_start = chunk_end;
    chunk_search_start = chunk_end.$add(1);
  }
  // copy the last chunk and terminate
  if (ellipsis) {
    appendStringInfo(str, "%s...'", chunk_copy_start);
  } else {
    appendStringInfo(str, "%s'", chunk_copy_start);
  }
  if (copy) {
    pfree(copy);
  }
}
