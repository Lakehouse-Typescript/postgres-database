// oracle_compat.c
// Oracle compatible functions.
//
// Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// Author: Edmund Mergl <E.Mergl@bawue.de>
// Multibyte enhancement: Tatsuo Ishii <ishii@postgresql.org>
//
//
// IDENTIFICATION
// src/backend/utils/adt/oracle_compat.c
import { str_casefold, str_initcap, str_tolower, str_toupper } from './formatting.ts';
import { cstring_to_text, cstring_to_text_with_len } from './varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { GetDatabaseEncoding, GetDatabaseEncodingName, pg_database_encoding_max_length, pg_mblen_range, pg_mblen_unbounded, pg_mbstrlen_with_len } from '../mb/mbutils.ts';
import { pg_encoding_max_length, pg_utf8_islegal } from '../../../common/wchar.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { PG_UTF8 } from '../../../include/mb/pg_wchar.ts';
import { $, Arr, Datum, Mem, Ptr, memOf, memcmp, memcpy, newArray, numbers, offOf, ptrTo, samePtr, toInt8, typed } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Int32GetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

/** For error reports. */
const $c = 'oracle_compat.c';

/**
 * lower
 *
 * Syntax:
 *
 *  text lower(text string)
 *
 * Purpose:
 *
 *  Returns string, with all letters forced to lowercase.
 */
export function lower(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let out_string: Ptr = null;
  let result: Ptr = null;
  out_string = str_tolower(VARDATA_ANY(in_string), VARSIZE_ANY_EXHDR(in_string), fcinfo.fncollation);
  result = cstring_to_text(out_string);
  pfree(out_string);
  return result ?? 0;
}

/**
 * upper
 *
 * Syntax:
 *
 *  text upper(text string)
 *
 * Purpose:
 *
 *  Returns string, with all letters forced to uppercase.
 */
export function upper(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let out_string: Ptr = null;
  let result: Ptr = null;
  out_string = str_toupper(VARDATA_ANY(in_string), VARSIZE_ANY_EXHDR(in_string), fcinfo.fncollation);
  result = cstring_to_text(out_string);
  pfree(out_string);
  return result ?? 0;
}

/**
 * initcap
 *
 * Syntax:
 *
 *  text initcap(text string)
 *
 * Purpose:
 *
 *  Returns string, with first letter of each word in uppercase, all
 *  other letters in lowercase. A word is defined as a sequence of
 *  alphanumeric characters, delimited by non-alphanumeric
 *  characters.
 */
export function initcap(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let out_string: Ptr = null;
  let result: Ptr = null;
  out_string = str_initcap(VARDATA_ANY(in_string), VARSIZE_ANY_EXHDR(in_string), fcinfo.fncollation);
  result = cstring_to_text(out_string);
  pfree(out_string);
  return result ?? 0;
}

export function casefold(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let out_string: Ptr = null;
  let result: Ptr = null;
  out_string = str_casefold(VARDATA_ANY(in_string), VARSIZE_ANY_EXHDR(in_string), fcinfo.fncollation);
  result = cstring_to_text(out_string);
  pfree(out_string);
  return result ?? 0;
}

/**
 * lpad
 *
 * Syntax:
 *
 *  text lpad(text string1, int4 len, text string2)
 *
 * Purpose:
 *
 *  Returns string1, left-padded to length len with the sequence of
 *  characters in string2.  If len is less than the length of string1,
 *  instead truncate (on the right) to len.
 */
export function lpad(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let $n: number;
  const string1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let len: number = DatumGetInt32(fcinfo.args[1].value);
  const string2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let ret: Ptr = null;
  let ptr1$: Mem = null, ptr1 = 0;
  let ptr2$: Mem = null, ptr2 = 0;
  let ptr2start: Ptr = null;
  let ptr_ret$: Mem = null, ptr_ret = 0;
  let ptr2end: Ptr = null;
  let m: number = 0;
  let s1len: number = 0;
  let s2len: number = 0;
  let bytelen: number = 0;
  // Negative len is silently taken as zero
  if (len < 0) {
    len = 0;
  }
  s1len = VARSIZE_ANY_EXHDR(string1) | 0;
  if (s1len < 0) {
    s1len = 0; // shouldn't happen
  }
  s2len = VARSIZE_ANY_EXHDR(string2) | 0;
  if (s2len < 0) {
    s2len = 0; // shouldn't happen
  }
  s1len = pg_mbstrlen_with_len(VARDATA_ANY(string1), s1len);
  if (s1len > len) {
    s1len = len; // truncate string1 to len chars
  }
  if (s2len <= 0) {
    len = s1len; // nothing to pad with, so don't pad
  }
  // compute worst-case output length
  if (($n = pg_database_encoding_max_length() * len) !== (bytelen = $n | 0) || ($n = bytelen + 4) !== (bytelen = $n | 0) || !(bytelen <= 0x3fffffff)) {
    throw ereport(21, $c, 204, 'lpad')(errcode(261), errmsg("requested length too large"));
  }
  ret = palloc(bytelen);
  m = len - s1len;
  ptr2$ = memOf($tmp = ptr2start = VARDATA_ANY(string2)), ptr2 = offOf($tmp);
  ptr2end = ptrTo(ptr2$, ptr2 + s2len);
  ptr_ret$ = memOf($tmp = VARDATA(ret)), ptr_ret = offOf($tmp);
  while (m--) {
    const mlen: number = pg_mblen_range(ptrTo(ptr2$, ptr2), ptr2end);
    memcpy(ptrTo(ptr_ret$, ptr_ret), ptrTo(ptr2$, ptr2), mlen);
    ptr_ret += mlen;
    ptr2 += mlen;
    if (samePtr(ptrTo(ptr2$, ptr2), ptr2end)) {
      // wrap around at end of s2
      ptr2$ = memOf(ptr2start), ptr2 = offOf(ptr2start);
    }
  }
  ptr1$ = memOf($tmp = VARDATA_ANY(string1)), ptr1 = offOf($tmp);
  while (s1len--) {
    const mlen: number = pg_mblen_unbounded(ptrTo(ptr1$, ptr1));
    memcpy(ptrTo(ptr_ret$, ptr_ret), ptrTo(ptr1$, ptr1), mlen);
    ptr_ret += mlen;
    ptr1 += mlen;
  }
  SET_VARSIZE(ret, ptr_ret - ret.$o);
  return ret ?? 0;
}

/**
 * rpad
 *
 * Syntax:
 *
 *  text rpad(text string1, int4 len, text string2)
 *
 * Purpose:
 *
 *  Returns string1, right-padded to length len with the sequence of
 *  characters in string2.  If len is less than the length of string1,
 *  instead truncate (on the right) to len.
 */
export function rpad(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let $n: number;
  const string1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let len: number = DatumGetInt32(fcinfo.args[1].value);
  const string2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let ret: Ptr = null;
  let ptr1$: Mem = null, ptr1 = 0;
  let ptr2$: Mem = null, ptr2 = 0;
  let ptr2start: Ptr = null;
  let ptr_ret$: Mem = null, ptr_ret = 0;
  let ptr2end: Ptr = null;
  let m: number = 0;
  let s1len: number = 0;
  let s2len: number = 0;
  let bytelen: number = 0;
  // Negative len is silently taken as zero
  if (len < 0) {
    len = 0;
  }
  s1len = VARSIZE_ANY_EXHDR(string1) | 0;
  if (s1len < 0) {
    s1len = 0; // shouldn't happen
  }
  s2len = VARSIZE_ANY_EXHDR(string2) | 0;
  if (s2len < 0) {
    s2len = 0; // shouldn't happen
  }
  s1len = pg_mbstrlen_with_len(VARDATA_ANY(string1), s1len);
  if (s1len > len) {
    s1len = len; // truncate string1 to len chars
  }
  if (s2len <= 0) {
    len = s1len; // nothing to pad with, so don't pad
  }
  // compute worst-case output length
  if (($n = pg_database_encoding_max_length() * len) !== (bytelen = $n | 0) || ($n = bytelen + 4) !== (bytelen = $n | 0) || !(bytelen <= 0x3fffffff)) {
    throw ereport(21, $c, 302, 'rpad')(errcode(261), errmsg("requested length too large"));
  }
  ret = palloc(bytelen);
  m = len - s1len;
  ptr1$ = memOf($tmp = VARDATA_ANY(string1)), ptr1 = offOf($tmp);
  ptr_ret$ = memOf($tmp = VARDATA(ret)), ptr_ret = offOf($tmp);
  while (s1len--) {
    const mlen: number = pg_mblen_unbounded(ptrTo(ptr1$, ptr1));
    memcpy(ptrTo(ptr_ret$, ptr_ret), ptrTo(ptr1$, ptr1), mlen);
    ptr_ret += mlen;
    ptr1 += mlen;
  }
  ptr2$ = memOf($tmp = ptr2start = VARDATA_ANY(string2)), ptr2 = offOf($tmp);
  ptr2end = ptrTo(ptr2$, ptr2 + s2len);
  while (m--) {
    const mlen: number = pg_mblen_range(ptrTo(ptr2$, ptr2), ptr2end);
    memcpy(ptrTo(ptr_ret$, ptr_ret), ptrTo(ptr2$, ptr2), mlen);
    ptr_ret += mlen;
    ptr2 += mlen;
    if (samePtr(ptrTo(ptr2$, ptr2), ptr2end)) {
      // wrap around at end of s2
      ptr2$ = memOf(ptr2start), ptr2 = offOf(ptr2start);
    }
  }
  SET_VARSIZE(ret, ptr_ret - ret.$o);
  return ret ?? 0;
}

/**
 * btrim
 *
 * Syntax:
 *
 *  text btrim(text string, text set)
 *
 * Purpose:
 *
 *  Returns string with characters removed from the front and back
 *  up to the first character not in set.
 */
export function btrim(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const set: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let ret: Ptr = null;
  ret = dotrim(VARDATA_ANY(string), VARSIZE_ANY_EXHDR(string) | 0, VARDATA_ANY(set), VARSIZE_ANY_EXHDR(set) | 0, true, true);
  return ret ?? 0;
}

/** btrim1 --- btrim with set fixed as ' ' */
export function btrim1(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let ret: Ptr = null;
  ret = dotrim(VARDATA_ANY(string), VARSIZE_ANY_EXHDR(string) | 0, $(" "), 1, true, true);
  return ret ?? 0;
}

/** Common implementation for btrim, ltrim, rtrim */
export function dotrim(string_in: Ptr, stringlen: number, set: Ptr, setlen: number, doltrim: boolean, dortrim: boolean): Ptr {
  let string$ = memOf(string_in), string = offOf(string_in);
  let i: number = 0;
  // Nothing to do if either string or set is empty
  if (stringlen > 0 && setlen > 0) {
    if (pg_database_encoding_max_length() > 1) {
      // In the multibyte-encoding case, build arrays of pointers to
      // character starts, so that we can avoid inefficient checks in
      // the inner loops.
      let stringchars: Arr<Ptr> = null;
      let setchars: Arr<Ptr> = null;
      let setend: Ptr = null;
      let stringmblen: Arr<number> = null;
      let setmblen: Arr<number> = null;
      let stringnchars: number = 0;
      let setnchars: number = 0;
      let resultndx: number = 0;
      let resultnchars: number = 0;
      let p$: Mem = null, p = 0;
      let pend: Ptr = null;
      let len: number = 0;
      let mblen: number = 0;
      let str_pos: Ptr = null;
      let str_len: number = 0;
      stringchars = newArray(stringlen, null);
      stringmblen = numbers(Int32Array, stringlen);
      stringnchars = 0;
      p$ = string$, p = string;
      len = stringlen;
      pend = ptrTo(p$, p + len);
      while (len > 0) {
        stringchars[stringnchars] = ptrTo(p$, p);
        stringmblen[stringnchars] = mblen = pg_mblen_range(ptrTo(p$, p), pend);
        stringnchars++;
        p += mblen;
        len -= mblen;
      }
      setchars = newArray(setlen, null);
      setmblen = numbers(Int32Array, setlen);
      setnchars = 0;
      p$ = memOf(set), p = offOf(set);
      len = setlen;
      setend = set.$add(setlen);
      while (len > 0) {
        setchars[setnchars] = ptrTo(p$, p);
        setmblen[setnchars] = mblen = pg_mblen_range(ptrTo(p$, p), setend);
        setnchars++;
        p += mblen;
        len -= mblen;
      }
      resultndx = 0; // index in stringchars[]
      resultnchars = stringnchars;
      if (doltrim) {
        while (resultnchars > 0) {
          str_pos = stringchars[resultndx];
          str_len = stringmblen[resultndx];
          for (i = 0; i < setnchars; i++) {
            if (str_len === setmblen[i] && memcmp(str_pos, setchars[i], str_len) === 0) {
              break;
            }
          }
          if (i >= setnchars) {
            break;
          }
          // no match here
          string += str_len;
          stringlen -= str_len;
          resultndx++;
          resultnchars--;
        }
      }
      if (dortrim) {
        while (resultnchars > 0) {
          str_pos = stringchars[resultndx + resultnchars - 1];
          str_len = stringmblen[resultndx + resultnchars - 1];
          for (i = 0; i < setnchars; i++) {
            if (str_len === setmblen[i] && memcmp(str_pos, setchars[i], str_len) === 0) {
              break;
            }
          }
          if (i >= setnchars) {
            break;
          }
          // no match here
          stringlen -= str_len;
          resultnchars--;
        }
      }
      pfree(stringchars);
      pfree(typed(stringmblen, "i32"));
      pfree(setchars);
      pfree(typed(setmblen, "i32"));
    } else {
      // In the single-byte-encoding case, we don't need such overhead.
      if (doltrim) {
        while (stringlen > 0) {
          const str_ch: number = string$.i8[string];
          for (i = 0; i < setlen; i++) {
            if (str_ch === set.$m.i8[set.$o + i]) {
              break;
            }
          }
          if (i >= setlen) {
            break;
          }
          // no match here
          string++;
          stringlen--;
        }
      }
      if (dortrim) {
        while (stringlen > 0) {
          const str_ch: number = string$.i8[string + (stringlen - 1)];
          for (i = 0; i < setlen; i++) {
            if (str_ch === set.$m.i8[set.$o + i]) {
              break;
            }
          }
          if (i >= setlen) {
            break;
          }
          // no match here
          stringlen--;
        }
      }
    }
  }
  // Return selected portion of string
  return cstring_to_text_with_len(ptrTo(string$, string), stringlen);
}

/** Common implementation for bytea versions of btrim, ltrim, rtrim */
export function dobyteatrim(string: Ptr, set: Ptr, doltrim: boolean, dortrim: boolean): Ptr {
  let $tmp: Ptr;
  let ret: Ptr = null;
  let ptr$: Mem = null, ptr = 0;
  let end$: Mem = null, end = 0;
  let ptr2$: Mem = null, ptr2 = 0;
  let ptr2start: Ptr = null;
  let end2: Ptr = null;
  let m: number = 0;
  let stringlen: number = 0;
  let setlen: number = 0;
  stringlen = VARSIZE_ANY_EXHDR(string) | 0;
  setlen = VARSIZE_ANY_EXHDR(set) | 0;
  if (stringlen <= 0 || setlen <= 0) {
    return string;
  }
  m = stringlen;
  ptr$ = memOf($tmp = VARDATA_ANY(string)), ptr = offOf($tmp);
  end$ = ptr$, end = ptr + stringlen - 1;
  ptr2start = VARDATA_ANY(set);
  end2 = ptr2start.$add(setlen + -1);
  if (doltrim) {
    while (m > 0) {
      ptr2$ = memOf(ptr2start), ptr2 = offOf(ptr2start);
      while (ptr2 <= end2.$o) {
        if (ptr$.i8[ptr] === ptr2$.i8[ptr2]) {
          break;
        }
        ++ptr2;
      }
      if (ptr2 > end2.$o) {
        break;
      }
      ptr++;
      m--;
    }
  }
  if (dortrim) {
    while (m > 0) {
      ptr2$ = memOf(ptr2start), ptr2 = offOf(ptr2start);
      while (ptr2 <= end2.$o) {
        if (end$.i8[end] === ptr2$.i8[ptr2]) {
          break;
        }
        ++ptr2;
      }
      if (ptr2 > end2.$o) {
        break;
      }
      end--;
      m--;
    }
  }
  ret = palloc(VARHDRSZ + m);
  SET_VARSIZE(ret, VARHDRSZ + m);
  memcpy(VARDATA(ret), ptrTo(ptr$, ptr), m);
  return ret;
}

/**
 * byteatrim
 *
 * Syntax:
 *
 *  bytea byteatrim(bytea string, bytea set)
 *
 * Purpose:
 *
 *  Returns string with characters removed from the front and back
 *  up to the first character not in set.
 *
 * Cloned from btrim and modified as required.
 */
export function byteatrim(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const set: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let ret: Ptr = null;
  ret = dobyteatrim(string, set, true, true);
  return ret ?? 0;
}

/**
 * bytealtrim
 *
 * Syntax:
 *
 *  bytea bytealtrim(bytea string, bytea set)
 *
 * Purpose:
 *
 *  Returns string with initial characters removed up to the first
 *  character not in set.
 */
export function bytealtrim(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const set: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let ret: Ptr = null;
  ret = dobyteatrim(string, set, true, false);
  return ret ?? 0;
}

/**
 * byteartrim
 *
 * Syntax:
 *
 *  bytea byteartrim(bytea string, bytea set)
 *
 * Purpose:
 *
 *  Returns string with final characters removed after the last
 *  character not in set.
 */
export function byteartrim(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const set: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let ret: Ptr = null;
  ret = dobyteatrim(string, set, false, true);
  return ret ?? 0;
}

/**
 * ltrim
 *
 * Syntax:
 *
 *  text ltrim(text string, text set)
 *
 * Purpose:
 *
 *  Returns string with initial characters removed up to the first
 *  character not in set.
 */
export function ltrim(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const set: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let ret: Ptr = null;
  ret = dotrim(VARDATA_ANY(string), VARSIZE_ANY_EXHDR(string) | 0, VARDATA_ANY(set), VARSIZE_ANY_EXHDR(set) | 0, true, false);
  return ret ?? 0;
}

/** ltrim1 --- ltrim with set fixed as ' ' */
export function ltrim1(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let ret: Ptr = null;
  ret = dotrim(VARDATA_ANY(string), VARSIZE_ANY_EXHDR(string) | 0, $(" "), 1, true, false);
  return ret ?? 0;
}

/**
 * rtrim
 *
 * Syntax:
 *
 *  text rtrim(text string, text set)
 *
 * Purpose:
 *
 *  Returns string with final characters removed after the last
 *  character not in set.
 */
export function rtrim(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const set: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let ret: Ptr = null;
  ret = dotrim(VARDATA_ANY(string), VARSIZE_ANY_EXHDR(string) | 0, VARDATA_ANY(set), VARSIZE_ANY_EXHDR(set) | 0, false, true);
  return ret ?? 0;
}

/** rtrim1 --- rtrim with set fixed as ' ' */
export function rtrim1(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let ret: Ptr = null;
  ret = dotrim(VARDATA_ANY(string), VARSIZE_ANY_EXHDR(string) | 0, $(" "), 1, false, true);
  return ret ?? 0;
}

/**
 * translate
 *
 * Syntax:
 *
 *  text translate(text string, text from, text to)
 *
 * Purpose:
 *
 *  Returns string after replacing all occurrences of characters in from
 *  with the corresponding character in to.  If from is longer than to,
 *  occurrences of the extra characters in from are deleted.
 *  Improved by Edwin Ramirez <ramirez@doc.mssm.edu>.
 */
export function translate(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let $n: number;
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const from: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const to: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let result: Ptr = null;
  let from_ptr: Ptr = null;
  let to_ptr: Ptr = null;
  let to_end: Ptr = null;
  let source$: Mem = null, source = 0;
  let target$: Mem = null, target = 0;
  let source_end: Ptr = null;
  let from_end: Ptr = null;
  let m: number = 0;
  let fromlen: number = 0;
  let tolen: number = 0;
  let retlen: number = 0;
  let i: number = 0;
  let bytelen: number = 0;
  let len: number = 0;
  let source_len: number = 0;
  let from_index: number = 0;
  m = VARSIZE_ANY_EXHDR(string) | 0;
  if (m <= 0) {
    return string ?? 0;
  }
  source$ = memOf($tmp = VARDATA_ANY(string)), source = offOf($tmp);
  source_end = ptrTo(source$, source + m);
  fromlen = VARSIZE_ANY_EXHDR(from) | 0;
  from_ptr = VARDATA_ANY(from);
  from_end = from_ptr.$add(fromlen);
  tolen = VARSIZE_ANY_EXHDR(to) | 0;
  to_ptr = VARDATA_ANY(to);
  to_end = to_ptr.$add(tolen);
  // The worst-case expansion is to substitute a max-length character for a
  // single-byte character at each position of the string.
  if (($n = pg_database_encoding_max_length() * m) !== (bytelen = $n | 0) || ($n = bytelen + 4) !== (bytelen = $n | 0) || !(bytelen <= 0x3fffffff)) {
    throw ereport(21, $c, 862, 'translate')(errcode(261), errmsg("requested length too large"));
  }
  result = palloc(bytelen);
  target$ = memOf($tmp = VARDATA(result)), target = offOf($tmp);
  retlen = 0;
  while (m > 0) {
    source_len = pg_mblen_range(ptrTo(source$, source), source_end);
    from_index = 0;
    for (i = 0; i < fromlen; i += len) {
      len = pg_mblen_range(from_ptr.$add(i), from_end);
      if (len === source_len && memcmp(ptrTo(source$, source), from_ptr.$add(i), len) === 0) {
        break;
      }
      from_index++;
    }
    if (i < fromlen) {
      // substitute, or delete if no corresponding "to" character
      let p$: Mem = memOf(to_ptr), p = offOf(to_ptr);
      for (i = 0; i < from_index; i++) {
        if (p >= to_end.$o) {
          break;
        }
        p += pg_mblen_range(ptrTo(p$, p), to_end);
      }
      if (p < to_end.$o) {
        len = pg_mblen_range(ptrTo(p$, p), to_end);
        memcpy(ptrTo(target$, target), ptrTo(p$, p), len);
        target += len;
        retlen += len;
      }
    } else {
      // no match, so copy
      memcpy(ptrTo(target$, target), ptrTo(source$, source), source_len);
      target += source_len;
      retlen += source_len;
    }
    source += source_len;
    m -= source_len;
  }
  SET_VARSIZE(result, retlen + VARHDRSZ);
  // The function result is probably much bigger than needed, if we're using
  // a multibyte encoding, but it's not worth reallocating it; the result
  // probably won't live long anyway.
  return result ?? 0;
}

/**
 * ascii
 *
 * Syntax:
 *
 *  int ascii(text string)
 *
 * Purpose:
 *
 *  Returns the decimal representation of the first character from
 *  string.
 *  If the string is empty we return 0.
 *  If the database encoding is UTF8, we return the Unicode codepoint.
 *  If the database encoding is any other multi-byte encoding, we
 *  return the value of the first byte if it is an ASCII character
 *  (range 1 .. 127), or raise an error.
 *  For all other encodings we return the value of the first byte,
 *  (range 1..255).
 */
export function ascii(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const encoding: number = GetDatabaseEncoding();
  let data: Ptr = null;
  let len: number = 0;
  len = VARSIZE_ANY_EXHDR(string) | 0;
  if (len <= 0) {
    return Int32GetDatum(0);
  }
  data = VARDATA_ANY(string);
  if (encoding === PG_UTF8 && data.$m.u8[data.$o] > 127) {
    // return the code point for Unicode
    let result: number = 0;
    let tbytes: number = 0;
    let i: number = 0;
    if (data.$m.u8[data.$o] >= 0xf0) {
      result = data.$m.u8[data.$o] & 0x7;
      tbytes = 3;
    } else if (data.$m.u8[data.$o] >= 0xe0) {
      result = data.$m.u8[data.$o] & 0xf;
      tbytes = 2;
    } else if (data.$m.u8[data.$o] > 0xc0) {
      result = data.$m.u8[data.$o] & 0x1f;
      tbytes = 1;
    } else {
      throw ereport(21, $c, 987, 'ascii')(errcode(17301634), errmsg("invalid byte sequence for encoding \"%s\"", GetDatabaseEncodingName()));
    }
    // All continuation bytes are present in the input
    if (tbytes >= len) {
      throw ereport(21, $c, 994, 'ascii')(errcode(17301634), errmsg("invalid byte sequence for encoding \"%s\"", GetDatabaseEncodingName()));
    }
    for (i = 1; i <= tbytes; i++) {
      if ((data.$m.u8[data.$o + i] & 0xc0) !== 0x80) {
        throw ereport(21, $c, 1002, 'ascii')(errcode(17301634), errmsg("invalid byte sequence for encoding \"%s\"", GetDatabaseEncodingName()));
      }
      result = (result << 6) + (data.$m.u8[data.$o + i] & 0x3f);
    }
    return Int32GetDatum(result);
  } else {
    if (pg_encoding_max_length(encoding) > 1 && data.$m.u8[data.$o] > 127) {
      throw ereport(21, $c, 1014, 'ascii')(errcode(261), errmsg("requested character too large"));
    }
    return Int32GetDatum(data.$m.u8[data.$o]);
  }
}

/**
 * chr
 *
 * Syntax:
 *
 *  text chr(int val)
 *
 * Purpose:
 *
 * Returns the character having the binary equivalent to val.
 *
 * For UTF8 we treat the argument as a Unicode code point.
 * For other multi-byte encodings we raise an error for arguments
 * outside the strict ASCII range (1..127).
 *
 * It's important that we don't ever return a value that is not valid
 * in the database encoding, so that this doesn't become a way for
 * invalid data to enter the database.
 */
export function chr(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: number = DatumGetInt32(fcinfo.args[0].value);
  let cvalue: number = 0;
  let result: Ptr = null;
  const encoding: number = GetDatabaseEncoding();
  // Error out on arguments that make no sense or that we can't validly
  // represent in the encoding.
  if (arg < 0) {
    throw ereport(21, $c, 1058, 'chr')(errcode(50856066), errmsg("character number must be positive"));
  } else if (arg === 0) {
    throw ereport(21, $c, 1062, 'chr')(errcode(261), errmsg("null character not permitted"));
  }
  cvalue = arg >>> 0;
  if (encoding === PG_UTF8 && cvalue > 127) {
    // for Unicode we treat the argument as a code point
    let bytes: number = 0;
    let wch: Ptr = null;
    // We only allow valid Unicode code points; per RFC3629 that stops at
    // U+10FFFF, even though 4-byte UTF8 sequences can hold values up to
    // U+1FFFFF.
    if (cvalue > 0x10ffff) {
      throw ereport(21, $c, 1080, 'chr')(errcode(261), errmsg("requested character too large for encoding: %u", cvalue));
    }
    if (cvalue > 0xffff) {
      bytes = 4;
    } else if (cvalue > 0x7ff) {
      bytes = 3;
    } else {
      bytes = 2;
    }
    result = palloc(VARHDRSZ + bytes);
    SET_VARSIZE(result, VARHDRSZ + bytes);
    wch = VARDATA(result);
    if (bytes === 2) {
      wch.$m.u8[wch.$o] = (0xc0 | cvalue >>> 6 & 0x1f) >>> 0 & 0xff;
      wch.$m.u8[wch.$o + 1] = (0x80 | cvalue & 0x3f) >>> 0 & 0xff;
    } else if (bytes === 3) {
      wch.$m.u8[wch.$o] = (0xe0 | cvalue >>> 12 & 0xf) >>> 0 & 0xff;
      wch.$m.u8[wch.$o + 1] = (0x80 | cvalue >>> 6 & 0x3f) >>> 0 & 0xff;
      wch.$m.u8[wch.$o + 2] = (0x80 | cvalue & 0x3f) >>> 0 & 0xff;
    } else {
      wch.$m.u8[wch.$o] = (0xf0 | cvalue >>> 18 & 0x7) >>> 0 & 0xff;
      wch.$m.u8[wch.$o + 1] = (0x80 | cvalue >>> 12 & 0x3f) >>> 0 & 0xff;
      wch.$m.u8[wch.$o + 2] = (0x80 | cvalue >>> 6 & 0x3f) >>> 0 & 0xff;
      wch.$m.u8[wch.$o + 3] = (0x80 | cvalue & 0x3f) >>> 0 & 0xff;
    }
    // The preceding range check isn't sufficient, because UTF8 excludes
    // Unicode "surrogate pair" codes.  Make sure what we created is valid
    // UTF8.
    if (!pg_utf8_islegal(wch, bytes)) {
      throw ereport(21, $c, 1121, 'chr')(errcode(261), errmsg("requested character not valid for encoding: %u", cvalue));
    }
  } else {
    let is_mb: boolean = false;
    is_mb = pg_encoding_max_length(encoding) > 1;
    if (is_mb && cvalue > 127 || !is_mb && cvalue > 255) {
      throw ereport(21, $c, 1133, 'chr')(errcode(261), errmsg("requested character too large for encoding: %u", cvalue));
    }
    result = palloc(VARHDRSZ + 1);
    SET_VARSIZE(result, VARHDRSZ + 1);
    VARDATA(result).$put(0, toInt8(cvalue));
  }
  return result ?? 0;
}

/**
 * repeat
 *
 * Syntax:
 *
 *  text repeat(text string, int val)
 *
 * Purpose:
 *
 * Repeat string by val.
 */
export function repeat(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let $n: number;
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let count: number = DatumGetInt32(fcinfo.args[1].value);
  let result: Ptr = null;
  let slen: number = 0;
  let tlen: number = 0;
  let i: number = 0;
  let cp$: Mem = null, cp = 0;
  let sp: Ptr = null;
  if (count < 0) {
    count = 0;
  }
  slen = VARSIZE_ANY_EXHDR(string) | 0;
  if (($n = count * slen) !== (tlen = $n | 0) || ($n = tlen + 4) !== (tlen = $n | 0) || !(tlen <= 0x3fffffff)) {
    throw ereport(21, $c, 1180, 'repeat')(errcode(261), errmsg("requested length too large"));
  }
  result = palloc(tlen);
  SET_VARSIZE(result, tlen);
  cp$ = memOf($tmp = VARDATA(result)), cp = offOf($tmp);
  sp = VARDATA_ANY(string);
  for (i = 0; i < count; i++) {
    memcpy(ptrTo(cp$, cp), sp, slen);
    cp += slen;
    CHECK_FOR_INTERRUPTS();
  }
  return result ?? 0;
}
