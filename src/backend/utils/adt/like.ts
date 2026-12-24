// like.c
//   like expression handling code.
//
//  NOTES
//   A big hack of the regexp.c code!! Contributed by
//   Keith Parks <emkxp01@mtcc.demon.co.uk> (7/95).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
// src/backend/utils/adt/like.c
import { lower } from './oracle_compat.ts';
import { pg_newlocale_from_collation, pg_strncoll } from './pg_locale.ts';
import { name_text } from './varlena.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { GetDatabaseEncoding, pg_database_encoding_max_length, pg_mblen_with_len } from '../mb/mbutils.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { PG_UTF8 } from '../../../include/mb/pg_wchar.ts';
import { pg_ascii_tolower } from '../../../include/port.inline.ts';
import { Datum, Mem, Ptr, memOf, memcpy, offOf, ptrTo, toInt8 } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetName, DatumGetPointer, NameGetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { NameData } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { pg_locale_struct } from '../../../include/utils/pg_locale.ts';

export const LIKE_TRUE = 1;
export const LIKE_ABORT = -1;
export const LIKE_FALSE = 0;

/** For error reports. */
const $c = 'like.c';

export function MB_MatchText(t_in: Ptr, tlen: number, p_in: Ptr, plen: number, locale: pg_locale_struct): number {
  let $tmp: Ptr;
  let t$ = memOf(t_in), t = offOf(t_in);
  let p$ = memOf(p_in), p = offOf(p_in);
  const nondeterministic: boolean = locale !== null && !locale.deterministic;
  if (plen === 1 && p$.i8[p] === 37 /* '%' */) {
    return LIKE_TRUE;
  }
  check_stack_depth();
  while (tlen > 0 && plen > 0) {
    if (p$.i8[p] === 37 /* '%' */) {
      let firstpat: number = 0;
      p++, plen--;
      while (plen > 0) {
        if (p$.i8[p] === 37 /* '%' */) {
          p++, plen--;
        } else if (p$.i8[p] === 95 /* '_' */) {
          if (tlen <= 0) {
            return LIKE_ABORT;
          }
          {
            const __l: number = pg_mblen_with_len(ptrTo(t$, t), tlen);
            t += __l;
            tlen -= __l;
          }
          p++, plen--;
        } else {
          break;
        }
      }
      if (plen <= 0) {
        return LIKE_TRUE;
      }
      if (p$.i8[p] === 92 /* '\' */) {
        if (plen < 2) {
          throw ereport(21, 'like_match.c', 167, 'MB_MatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
        }
        firstpat = p$.i8[p + 1];
      } else {
        firstpat = p$.i8[p];
      }
      while (tlen > 0) {
        if (t$.i8[t] === firstpat || nondeterministic) {
          const matched: number = MB_MatchText(ptrTo(t$, t), tlen, ptrTo(p$, p), plen, locale);
          if (matched !== LIKE_FALSE) {
            return matched;
          }
        }
        {
          const __l: number = pg_mblen_with_len(ptrTo(t$, t), tlen);
          t += __l;
          tlen -= __l;
        }
      }
      return LIKE_ABORT;
    } else if (p$.i8[p] === 95 /* '_' */) {
      {
        const __l: number = pg_mblen_with_len(ptrTo(t$, t), tlen);
        t += __l;
        tlen -= __l;
      }
      p++, plen--;
      continue;
    } else if (nondeterministic) {
      let p1$: Mem = null, p1 = 0;
      let p1len: number = 0;
      let t1$: Mem = null, t1 = 0;
      let t1len: number = 0;
      let found_escape: boolean = false;
      let subpat: Ptr = null;
      let subpatlen: number = 0;
      let buf: Ptr = null;
      p1$ = p$, p1 = p;
      p1len = plen;
      found_escape = false;
      while (p1len > 0) {
        if (p1$.i8[p1] === 92 /* '\' */) {
          found_escape = true;
          p1++, p1len--;
          if (p1len === 0) {
            throw ereport(21, 'like_match.c', 235, 'MB_MatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
          }
        } else if (p1$.i8[p1] === 95 /* '_' */ || p1$.i8[p1] === 37 /* '%' */) {
          break;
        }
        p1++, p1len--;
      }
      if (found_escape) {
        let b$: Mem = null, b = 0;
        b$ = memOf($tmp = buf = palloc(p1 - p)), b = offOf($tmp);
        for (let c$: Mem = p$, c = p; c < p1; ptrTo(c$, c++)) {
          if (c$.i8[c] === 92 /* '\' */) {
            c++;
          }
          b$.i8[b++] = c$.i8[c];
        }
        subpat = buf;
        subpatlen = b - buf.$o;
      } else {
        subpat = ptrTo(p$, p);
        subpatlen = p1 - p;
      }
      if (p1len === 0) {
        let cmp: number = 0;
        cmp = pg_strncoll(subpat, subpatlen, ptrTo(t$, t), tlen, locale);
        if (buf) {
          pfree(buf);
        }
        if (cmp === 0) {
          return LIKE_TRUE;
        } else {
          return LIKE_FALSE;
        }
      }
      t1$ = t$, t1 = t;
      t1len = tlen;
      for (;;) {
        let cmp: number = 0;
        CHECK_FOR_INTERRUPTS();
        cmp = pg_strncoll(subpat, subpatlen, ptrTo(t$, t), t1 - t, locale);
        if (cmp === 0) {
          const matched: number = MB_MatchText(ptrTo(t1$, t1), t1len | 0, ptrTo(p1$, p1), p1len | 0, locale);
          if (matched === LIKE_TRUE) {
            if (buf) {
              pfree(buf);
            }
            return matched;
          }
        }
        if (t1len === 0) {
          if (buf) {
            pfree(buf);
          }
          return LIKE_FALSE;
        } else {
          {
            const __l: number = pg_mblen_with_len(ptrTo(t1$, t1), t1len | 0);
            t1 += __l;
            t1len -= __l;
          }
        }
      }
    } else if (p$.i8[p] === 92 /* '\' */) {
      p++, plen--;
      if (plen <= 0) {
        throw ereport(21, 'like_match.c', 355, 'MB_MatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
      }
      if (p$.i8[p] !== t$.i8[t]) {
        return LIKE_FALSE;
      }
    } else if (p$.i8[p] !== t$.i8[t]) {
      return LIKE_FALSE;
    }
    t++, tlen--;
    p++, plen--;
  }
  if (tlen > 0) {
    return LIKE_FALSE;
  }
  while (plen > 0 && p$.i8[p] === 37 /* '%' */) {
    p++, plen--;
  }
  if (plen <= 0) {
    return LIKE_TRUE;
  }
  return LIKE_ABORT;
}

export function SB_MatchText(t_in: Ptr, tlen: number, p_in: Ptr, plen: number, locale: pg_locale_struct): number {
  let $tmp: Ptr;
  let t$ = memOf(t_in), t = offOf(t_in);
  let p$ = memOf(p_in), p = offOf(p_in);
  const nondeterministic: boolean = locale !== null && !locale.deterministic;
  if (plen === 1 && p$.i8[p] === 37 /* '%' */) {
    return LIKE_TRUE;
  }
  check_stack_depth();
  while (tlen > 0 && plen > 0) {
    if (p$.i8[p] === 37 /* '%' */) {
      let firstpat: number = 0;
      p++, plen--;
      while (plen > 0) {
        if (p$.i8[p] === 37 /* '%' */) {
          p++, plen--;
        } else if (p$.i8[p] === 95 /* '_' */) {
          if (tlen <= 0) {
            return LIKE_ABORT;
          }
          t++, tlen--;
          p++, plen--;
        } else {
          break;
        }
      }
      if (plen <= 0) {
        return LIKE_TRUE;
      }
      if (p$.i8[p] === 92 /* '\' */) {
        if (plen < 2) {
          throw ereport(21, 'like_match.c', 167, 'SB_MatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
        }
        firstpat = p$.i8[p + 1];
      } else {
        firstpat = p$.i8[p];
      }
      while (tlen > 0) {
        if (t$.i8[t] === firstpat || nondeterministic) {
          const matched: number = SB_MatchText(ptrTo(t$, t), tlen, ptrTo(p$, p), plen, locale);
          if (matched !== LIKE_FALSE) {
            return matched;
          }
        }
        t++, tlen--;
      }
      return LIKE_ABORT;
    } else if (p$.i8[p] === 95 /* '_' */) {
      t++, tlen--;
      p++, plen--;
      continue;
    } else if (nondeterministic) {
      let p1$: Mem = null, p1 = 0;
      let p1len: number = 0;
      let t1$: Mem = null, t1 = 0;
      let t1len: number = 0;
      let found_escape: boolean = false;
      let subpat: Ptr = null;
      let subpatlen: number = 0;
      let buf: Ptr = null;
      p1$ = p$, p1 = p;
      p1len = plen;
      found_escape = false;
      while (p1len > 0) {
        if (p1$.i8[p1] === 92 /* '\' */) {
          found_escape = true;
          p1++, p1len--;
          if (p1len === 0) {
            throw ereport(21, 'like_match.c', 235, 'SB_MatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
          }
        } else if (p1$.i8[p1] === 95 /* '_' */ || p1$.i8[p1] === 37 /* '%' */) {
          break;
        }
        p1++, p1len--;
      }
      if (found_escape) {
        let b$: Mem = null, b = 0;
        b$ = memOf($tmp = buf = palloc(p1 - p)), b = offOf($tmp);
        for (let c$: Mem = p$, c = p; c < p1; ptrTo(c$, c++)) {
          if (c$.i8[c] === 92 /* '\' */) {
            c++;
          }
          b$.i8[b++] = c$.i8[c];
        }
        subpat = buf;
        subpatlen = b - buf.$o;
      } else {
        subpat = ptrTo(p$, p);
        subpatlen = p1 - p;
      }
      if (p1len === 0) {
        let cmp: number = 0;
        cmp = pg_strncoll(subpat, subpatlen, ptrTo(t$, t), tlen, locale);
        if (buf) {
          pfree(buf);
        }
        if (cmp === 0) {
          return LIKE_TRUE;
        } else {
          return LIKE_FALSE;
        }
      }
      t1$ = t$, t1 = t;
      t1len = tlen;
      for (;;) {
        let cmp: number = 0;
        CHECK_FOR_INTERRUPTS();
        cmp = pg_strncoll(subpat, subpatlen, ptrTo(t$, t), t1 - t, locale);
        if (cmp === 0) {
          const matched: number = SB_MatchText(ptrTo(t1$, t1), t1len | 0, ptrTo(p1$, p1), p1len | 0, locale);
          if (matched === LIKE_TRUE) {
            if (buf) {
              pfree(buf);
            }
            return matched;
          }
        }
        if (t1len === 0) {
          if (buf) {
            pfree(buf);
          }
          return LIKE_FALSE;
        } else {
          t1++, t1len--;
        }
      }
    } else if (p$.i8[p] === 92 /* '\' */) {
      p++, plen--;
      if (plen <= 0) {
        throw ereport(21, 'like_match.c', 355, 'SB_MatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
      }
      if (p$.i8[p] !== t$.i8[t]) {
        return LIKE_FALSE;
      }
    } else if (p$.i8[p] !== t$.i8[t]) {
      return LIKE_FALSE;
    }
    t++, tlen--;
    p++, plen--;
  }
  if (tlen > 0) {
    return LIKE_FALSE;
  }
  while (plen > 0 && p$.i8[p] === 37 /* '%' */) {
    p++, plen--;
  }
  if (plen <= 0) {
    return LIKE_TRUE;
  }
  return LIKE_ABORT;
}

export function C_IMatchText(t_in: Ptr, tlen: number, p_in: Ptr, plen: number, locale: pg_locale_struct): number {
  let $tmp: Ptr;
  let t$ = memOf(t_in), t = offOf(t_in);
  let p$ = memOf(p_in), p = offOf(p_in);
  const nondeterministic: boolean = locale !== null && !locale.deterministic;
  if (plen === 1 && p$.i8[p] === 37 /* '%' */) {
    return LIKE_TRUE;
  }
  check_stack_depth();
  while (tlen > 0 && plen > 0) {
    if (p$.i8[p] === 37 /* '%' */) {
      let firstpat: number = 0;
      p++, plen--;
      while (plen > 0) {
        if (p$.i8[p] === 37 /* '%' */) {
          p++, plen--;
        } else if (p$.i8[p] === 95 /* '_' */) {
          if (tlen <= 0) {
            return LIKE_ABORT;
          }
          t++, tlen--;
          p++, plen--;
        } else {
          break;
        }
      }
      if (plen <= 0) {
        return LIKE_TRUE;
      }
      if (p$.i8[p] === 92 /* '\' */) {
        if (plen < 2) {
          throw ereport(21, 'like_match.c', 167, 'C_IMatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
        }
        firstpat = toInt8(pg_ascii_tolower(p$.i8[p + 1] & 0xff));
      } else {
        firstpat = toInt8(pg_ascii_tolower(p$.i8[p] & 0xff));
      }
      while (tlen > 0) {
        if (toInt8(pg_ascii_tolower(t$.i8[t] & 0xff)) === firstpat || nondeterministic) {
          const matched: number = C_IMatchText(ptrTo(t$, t), tlen, ptrTo(p$, p), plen, locale);
          if (matched !== LIKE_FALSE) {
            return matched;
          }
        }
        t++, tlen--;
      }
      return LIKE_ABORT;
    } else if (p$.i8[p] === 95 /* '_' */) {
      t++, tlen--;
      p++, plen--;
      continue;
    } else if (nondeterministic) {
      let p1$: Mem = null, p1 = 0;
      let p1len: number = 0;
      let t1$: Mem = null, t1 = 0;
      let t1len: number = 0;
      let found_escape: boolean = false;
      let subpat: Ptr = null;
      let subpatlen: number = 0;
      let buf: Ptr = null;
      p1$ = p$, p1 = p;
      p1len = plen;
      found_escape = false;
      while (p1len > 0) {
        if (p1$.i8[p1] === 92 /* '\' */) {
          found_escape = true;
          p1++, p1len--;
          if (p1len === 0) {
            throw ereport(21, 'like_match.c', 235, 'C_IMatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
          }
        } else if (p1$.i8[p1] === 95 /* '_' */ || p1$.i8[p1] === 37 /* '%' */) {
          break;
        }
        p1++, p1len--;
      }
      if (found_escape) {
        let b$: Mem = null, b = 0;
        b$ = memOf($tmp = buf = palloc(p1 - p)), b = offOf($tmp);
        for (let c$: Mem = p$, c = p; c < p1; ptrTo(c$, c++)) {
          if (c$.i8[c] === 92 /* '\' */) {
            c++;
          }
          b$.i8[b++] = c$.i8[c];
        }
        subpat = buf;
        subpatlen = b - buf.$o;
      } else {
        subpat = ptrTo(p$, p);
        subpatlen = p1 - p;
      }
      if (p1len === 0) {
        let cmp: number = 0;
        cmp = pg_strncoll(subpat, subpatlen, ptrTo(t$, t), tlen, locale);
        if (buf) {
          pfree(buf);
        }
        if (cmp === 0) {
          return LIKE_TRUE;
        } else {
          return LIKE_FALSE;
        }
      }
      t1$ = t$, t1 = t;
      t1len = tlen;
      for (;;) {
        let cmp: number = 0;
        CHECK_FOR_INTERRUPTS();
        cmp = pg_strncoll(subpat, subpatlen, ptrTo(t$, t), t1 - t, locale);
        if (cmp === 0) {
          const matched: number = C_IMatchText(ptrTo(t1$, t1), t1len | 0, ptrTo(p1$, p1), p1len | 0, locale);
          if (matched === LIKE_TRUE) {
            if (buf) {
              pfree(buf);
            }
            return matched;
          }
        }
        if (t1len === 0) {
          if (buf) {
            pfree(buf);
          }
          return LIKE_FALSE;
        } else {
          t1++, t1len--;
        }
      }
    } else if (p$.i8[p] === 92 /* '\' */) {
      p++, plen--;
      if (plen <= 0) {
        throw ereport(21, 'like_match.c', 355, 'C_IMatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
      }
      if (toInt8(pg_ascii_tolower(p$.i8[p] & 0xff)) !== toInt8(pg_ascii_tolower(t$.i8[t] & 0xff))) {
        return LIKE_FALSE;
      }
    } else if (toInt8(pg_ascii_tolower(p$.i8[p] & 0xff)) !== toInt8(pg_ascii_tolower(t$.i8[t] & 0xff))) {
      return LIKE_FALSE;
    }
    t++, tlen--;
    p++, plen--;
  }
  if (tlen > 0) {
    return LIKE_FALSE;
  }
  while (plen > 0 && p$.i8[p] === 37 /* '%' */) {
    p++, plen--;
  }
  if (plen <= 0) {
    return LIKE_TRUE;
  }
  return LIKE_ABORT;
}

export function UTF8_MatchText(t_in: Ptr, tlen: number, p_in: Ptr, plen: number, locale: pg_locale_struct): number {
  let $tmp: Ptr;
  let t$ = memOf(t_in), t = offOf(t_in);
  let p$ = memOf(p_in), p = offOf(p_in);
  const nondeterministic: boolean = locale !== null && !locale.deterministic;
  if (plen === 1 && p$.i8[p] === 37 /* '%' */) {
    return LIKE_TRUE;
  }
  check_stack_depth();
  while (tlen > 0 && plen > 0) {
    if (p$.i8[p] === 37 /* '%' */) {
      let firstpat: number = 0;
      p++, plen--;
      while (plen > 0) {
        if (p$.i8[p] === 37 /* '%' */) {
          p++, plen--;
        } else if (p$.i8[p] === 95 /* '_' */) {
          if (tlen <= 0) {
            return LIKE_ABORT;
          }
          do {
            t++;
            tlen--;
          } while (tlen > 0 && (t$.i8[t] & 0xc0) === 0x80);
          p++, plen--;
        } else {
          break;
        }
      }
      if (plen <= 0) {
        return LIKE_TRUE;
      }
      if (p$.i8[p] === 92 /* '\' */) {
        if (plen < 2) {
          throw ereport(21, 'like_match.c', 167, 'UTF8_MatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
        }
        firstpat = p$.i8[p + 1];
      } else {
        firstpat = p$.i8[p];
      }
      while (tlen > 0) {
        if (t$.i8[t] === firstpat || nondeterministic) {
          const matched: number = UTF8_MatchText(ptrTo(t$, t), tlen, ptrTo(p$, p), plen, locale);
          if (matched !== LIKE_FALSE) {
            return matched;
          }
        }
        do {
          t++;
          tlen--;
        } while (tlen > 0 && (t$.i8[t] & 0xc0) === 0x80);
      }
      return LIKE_ABORT;
    } else if (p$.i8[p] === 95 /* '_' */) {
      do {
        t++;
        tlen--;
      } while (tlen > 0 && (t$.i8[t] & 0xc0) === 0x80);
      p++, plen--;
      continue;
    } else if (nondeterministic) {
      let p1$: Mem = null, p1 = 0;
      let p1len: number = 0;
      let t1$: Mem = null, t1 = 0;
      let t1len: number = 0;
      let found_escape: boolean = false;
      let subpat: Ptr = null;
      let subpatlen: number = 0;
      let buf: Ptr = null;
      p1$ = p$, p1 = p;
      p1len = plen;
      found_escape = false;
      while (p1len > 0) {
        if (p1$.i8[p1] === 92 /* '\' */) {
          found_escape = true;
          p1++, p1len--;
          if (p1len === 0) {
            throw ereport(21, 'like_match.c', 235, 'UTF8_MatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
          }
        } else if (p1$.i8[p1] === 95 /* '_' */ || p1$.i8[p1] === 37 /* '%' */) {
          break;
        }
        p1++, p1len--;
      }
      if (found_escape) {
        let b$: Mem = null, b = 0;
        b$ = memOf($tmp = buf = palloc(p1 - p)), b = offOf($tmp);
        for (let c$: Mem = p$, c = p; c < p1; ptrTo(c$, c++)) {
          if (c$.i8[c] === 92 /* '\' */) {
            c++;
          }
          b$.i8[b++] = c$.i8[c];
        }
        subpat = buf;
        subpatlen = b - buf.$o;
      } else {
        subpat = ptrTo(p$, p);
        subpatlen = p1 - p;
      }
      if (p1len === 0) {
        let cmp: number = 0;
        cmp = pg_strncoll(subpat, subpatlen, ptrTo(t$, t), tlen, locale);
        if (buf) {
          pfree(buf);
        }
        if (cmp === 0) {
          return LIKE_TRUE;
        } else {
          return LIKE_FALSE;
        }
      }
      t1$ = t$, t1 = t;
      t1len = tlen;
      for (;;) {
        let cmp: number = 0;
        CHECK_FOR_INTERRUPTS();
        cmp = pg_strncoll(subpat, subpatlen, ptrTo(t$, t), t1 - t, locale);
        if (cmp === 0) {
          const matched: number = UTF8_MatchText(ptrTo(t1$, t1), t1len | 0, ptrTo(p1$, p1), p1len | 0, locale);
          if (matched === LIKE_TRUE) {
            if (buf) {
              pfree(buf);
            }
            return matched;
          }
        }
        if (t1len === 0) {
          if (buf) {
            pfree(buf);
          }
          return LIKE_FALSE;
        } else {
          do {
            t1++;
            t1len--;
          } while (t1len > 0 && (t1$.i8[t1] & 0xc0) === 0x80);
        }
      }
    } else if (p$.i8[p] === 92 /* '\' */) {
      p++, plen--;
      if (plen <= 0) {
        throw ereport(21, 'like_match.c', 355, 'UTF8_MatchText')(errcode(84410498), errmsg("LIKE pattern must not end with escape character"));
      }
      if (p$.i8[p] !== t$.i8[t]) {
        return LIKE_FALSE;
      }
    } else if (p$.i8[p] !== t$.i8[t]) {
      return LIKE_FALSE;
    }
    t++, tlen--;
    p++, plen--;
  }
  if (tlen > 0) {
    return LIKE_FALSE;
  }
  while (plen > 0 && p$.i8[p] === 37 /* '%' */) {
    p++, plen--;
  }
  if (plen <= 0) {
    return LIKE_TRUE;
  }
  return LIKE_ABORT;
}

export function MB_do_like_escape(pat: Ptr, esc: Ptr): Ptr {
  let $tmp: Ptr;
  let result: Ptr = null;
  let p$: Mem = null, p = 0;
  let e$: Mem = null, e = 0;
  let r$: Mem = null, r = 0;
  let plen: number = 0;
  let elen: number = 0;
  let afterescape: boolean = false;
  p$ = memOf($tmp = VARDATA_ANY(pat)), p = offOf($tmp);
  plen = VARSIZE_ANY_EXHDR(pat) | 0;
  e$ = memOf($tmp = VARDATA_ANY(esc)), e = offOf($tmp);
  elen = VARSIZE_ANY_EXHDR(esc) | 0;
  result = palloc(plen * 2 + VARHDRSZ);
  r$ = memOf($tmp = VARDATA(result)), r = offOf($tmp);
  if (elen === 0) {
    while (plen > 0) {
      if (p$.i8[p] === 92 /* '\' */) {
        r$.i8[r++] = 92 /* '\' */;
      }
      {
        let __l: number = pg_mblen_with_len(ptrTo(p$, p), plen);
        plen -= __l;
        while (__l-- > 0) {
          r$.i8[r++] = p$.i8[p++];
        }
      }
    }
  } else {
    {
      const __l: number = pg_mblen_with_len(ptrTo(e$, e), elen);
      e += __l;
      elen -= __l;
    }
    if (elen !== 0) {
      throw ereport(21, 'like_match.c', 451, 'MB_do_like_escape')(errcode(84410498), errmsg("invalid escape string"), errhint("Escape string must be empty or one character."));
    }
    e$ = memOf($tmp = VARDATA_ANY(esc)), e = offOf($tmp);
    elen = VARSIZE_ANY_EXHDR(esc) | 0;
    if (e$.i8[e] === 92 /* '\' */) {
      memcpy(result, pat, VARSIZE_ANY(pat));
      return result;
    }
    afterescape = false;
    while (plen > 0) {
      if (wchareq(ptrTo(p$, p), plen, ptrTo(e$, e), elen) !== 0 && !afterescape) {
        r$.i8[r++] = 92 /* '\' */;
        {
          const __l: number = pg_mblen_with_len(ptrTo(p$, p), plen);
          p += __l;
          plen -= __l;
        }
        afterescape = true;
      } else if (p$.i8[p] === 92 /* '\' */) {
        r$.i8[r++] = 92 /* '\' */;
        if (!afterescape) {
          r$.i8[r++] = 92 /* '\' */;
        }
        {
          const __l: number = pg_mblen_with_len(ptrTo(p$, p), plen);
          p += __l;
          plen -= __l;
        }
        afterescape = false;
      } else {
        {
          let __l: number = pg_mblen_with_len(ptrTo(p$, p), plen);
          plen -= __l;
          while (__l-- > 0) {
            r$.i8[r++] = p$.i8[p++];
          }
        }
        afterescape = false;
      }
    }
  }
  SET_VARSIZE(result, r - result.$o);
  return result;
}

export function SB_do_like_escape(pat: Ptr, esc: Ptr): Ptr {
  let $tmp: Ptr;
  let result: Ptr = null;
  let p$: Mem = null, p = 0;
  let e$: Mem = null, e = 0;
  let r$: Mem = null, r = 0;
  let plen: number = 0;
  let elen: number = 0;
  let afterescape: boolean = false;
  p$ = memOf($tmp = VARDATA_ANY(pat)), p = offOf($tmp);
  plen = VARSIZE_ANY_EXHDR(pat) | 0;
  e$ = memOf($tmp = VARDATA_ANY(esc)), e = offOf($tmp);
  elen = VARSIZE_ANY_EXHDR(esc) | 0;
  result = palloc(plen * 2 + VARHDRSZ);
  r$ = memOf($tmp = VARDATA(result)), r = offOf($tmp);
  if (elen === 0) {
    while (plen > 0) {
      if (p$.i8[p] === 92 /* '\' */) {
        r$.i8[r++] = 92 /* '\' */;
      }
      r$.i8[r++] = p$.i8[p++], plen--;
    }
  } else {
    e++, elen--;
    if (elen !== 0) {
      throw ereport(21, 'like_match.c', 451, 'SB_do_like_escape')(errcode(84410498), errmsg("invalid escape string"), errhint("Escape string must be empty or one character."));
    }
    e$ = memOf($tmp = VARDATA_ANY(esc)), e = offOf($tmp);
    elen = VARSIZE_ANY_EXHDR(esc) | 0;
    if (e$.i8[e] === 92 /* '\' */) {
      memcpy(result, pat, VARSIZE_ANY(pat));
      return result;
    }
    afterescape = false;
    while (plen > 0) {
      if (p$.i8[p] === e$.i8[e] && !afterescape) {
        r$.i8[r++] = 92 /* '\' */;
        p++, plen--;
        afterescape = true;
      } else if (p$.i8[p] === 92 /* '\' */) {
        r$.i8[r++] = 92 /* '\' */;
        if (!afterescape) {
          r$.i8[r++] = 92 /* '\' */;
        }
        p++, plen--;
        afterescape = false;
      } else {
        r$.i8[r++] = p$.i8[p++], plen--;
        afterescape = false;
      }
    }
  }
  SET_VARSIZE(result, r - result.$o);
  return result;
}

/**
 * Support routine for MatchText. Compares given multibyte streams
 * as wide characters. If they match, returns 1 otherwise returns 0.
 */
export function wchareq(p1_in: Ptr, p1len: number, p2_in: Ptr, p2len: number): number {
  let p1$ = memOf(p1_in), p1 = offOf(p1_in);
  let p2$ = memOf(p2_in), p2 = offOf(p2_in);
  let p1clen: number = 0;
  // Optimization:  quickly compare the first byte.
  if (p1$.i8[p1] !== p2$.i8[p2]) {
    return 0;
  }
  p1clen = pg_mblen_with_len(ptrTo(p1$, p1), p1len);
  if (pg_mblen_with_len(ptrTo(p2$, p2), p2len) !== p1clen) {
    return 0;
  }
  // They are the same length
  while (p1clen--) {
    if (p1$.i8[p1++] !== p2$.i8[p2++]) {
      return 0;
    }
  }
  return 1;
}

// Formerly we had a routine iwchareq() here that tried to do case-insensitive
// comparison of multibyte characters.  It did not work at all, however,
// because it relied on tolower() which has a single-byte API ... and
// towlower() wouldn't be much better since we have no suitably cheap way
// of getting a single character transformed to the system's wchar_t format.
// So now, we just downcase the strings using lower() and apply regular LIKE
// comparison.  This should be revisited when we install better locale support.
//
// We do handle case-insensitive matching for the C locale using
// fold-on-the-fly processing, however.

// Set up to compile like_match.c for multibyte characters

// Set up to compile like_match.c for single-byte characters

// setup to compile like_match.c for case-insensitive matches in C locale

// setup to compile like_match.c for UTF8 encoding, using fast NextChar

/** Generic for all cases not requiring inline case-folding */
export function GenericMatchText(s: Ptr, slen: number, p: Ptr, plen: number, collation: Oid): number {
  let locale: pg_locale_struct = null;
  if (collation === 0) {
    // This typically means that the parser could not resolve a conflict
    // of implicit collations, so report it that way.
    throw ereport(21, $c, 148, 'GenericMatchText')(errcode(34209924), errmsg("could not determine which collation to use for LIKE"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  locale = pg_newlocale_from_collation(collation);
  if (pg_database_encoding_max_length() === 1) {
    return SB_MatchText(s, slen, p, plen, locale);
  } else if (GetDatabaseEncoding() === PG_UTF8) {
    return UTF8_MatchText(s, slen, p, plen, locale);
  } else {
    return MB_MatchText(s, slen, p, plen, locale);
  }
}

export function Generic_Text_IC_like(str: Ptr, pat: Ptr, collation: Oid): number {
  let s: Ptr = null;
  let p: Ptr = null;
  let slen: number = 0;
  let plen: number = 0;
  let locale: pg_locale_struct = null;
  if (collation === 0) {
    // This typically means that the parser could not resolve a conflict
    // of implicit collations, so report it that way.
    throw ereport(21, $c, 179, 'Generic_Text_IC_like')(errcode(34209924), errmsg("could not determine which collation to use for ILIKE"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  locale = pg_newlocale_from_collation(collation);
  if (!locale.deterministic) {
    throw ereport(21, $c, 188, 'Generic_Text_IC_like')(errcode(1088), errmsg("nondeterministic collations are not supported for ILIKE"));
  }
  // For efficiency reasons, in the C locale we don't call lower() on the
  // pattern and text, but instead lowercase each character lazily. This
  // only works for single-byte encodings, otherwise "_" may incorrectly
  // match an incomplete byte sequence.
  //
  // XXX: use casefolding instead?
  if (locale.ctype_is_c && pg_database_encoding_max_length() === 1) {
    p = VARDATA_ANY(pat);
    plen = VARSIZE_ANY_EXHDR(pat) | 0;
    s = VARDATA_ANY(str);
    slen = VARSIZE_ANY_EXHDR(str) | 0;
    return C_IMatchText(s, slen, p, plen, locale);
  } else {
    pat = pg_detoast_datum_packed(DatumGetPointer(DirectFunctionCall1Coll(lower, collation, pat ?? 0)));
    p = VARDATA_ANY(pat);
    plen = VARSIZE_ANY_EXHDR(pat) | 0;
    str = pg_detoast_datum_packed(DatumGetPointer(DirectFunctionCall1Coll(lower, collation, str ?? 0)));
    s = VARDATA_ANY(str);
    slen = VARSIZE_ANY_EXHDR(str) | 0;
    if (GetDatabaseEncoding() === PG_UTF8) {
      return UTF8_MatchText(s, slen, p, plen, null);
    } else if (pg_database_encoding_max_length() > 1) {
      return MB_MatchText(s, slen, p, plen, null);
    } else {
      return SB_MatchText(s, slen, p, plen, null);
    }
  }
}

/** interface routines called by the function manager */
export function namelike(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: NameData = DatumGetName(fcinfo.args[0].value);
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  let s: Ptr = null;
  let p: Ptr = null;
  let slen: number = 0;
  let plen: number = 0;
  s = str.data;
  slen = strlen(s) | 0;
  p = VARDATA_ANY(pat);
  plen = VARSIZE_ANY_EXHDR(pat) | 0;
  result = GenericMatchText(s, slen, p, plen, fcinfo.fncollation) === LIKE_TRUE;
  return BoolGetDatum(result);
}

export function namenlike(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: NameData = DatumGetName(fcinfo.args[0].value);
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  let s: Ptr = null;
  let p: Ptr = null;
  let slen: number = 0;
  let plen: number = 0;
  s = str.data;
  slen = strlen(s) | 0;
  p = VARDATA_ANY(pat);
  plen = VARSIZE_ANY_EXHDR(pat) | 0;
  result = GenericMatchText(s, slen, p, plen, fcinfo.fncollation) !== LIKE_TRUE;
  return BoolGetDatum(result);
}

export function textlike(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  let s: Ptr = null;
  let p: Ptr = null;
  let slen: number = 0;
  let plen: number = 0;
  s = VARDATA_ANY(str);
  slen = VARSIZE_ANY_EXHDR(str) | 0;
  p = VARDATA_ANY(pat);
  plen = VARSIZE_ANY_EXHDR(pat) | 0;
  result = GenericMatchText(s, slen, p, plen, fcinfo.fncollation) === LIKE_TRUE;
  return BoolGetDatum(result);
}

export function textnlike(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  let s: Ptr = null;
  let p: Ptr = null;
  let slen: number = 0;
  let plen: number = 0;
  s = VARDATA_ANY(str);
  slen = VARSIZE_ANY_EXHDR(str) | 0;
  p = VARDATA_ANY(pat);
  plen = VARSIZE_ANY_EXHDR(pat) | 0;
  result = GenericMatchText(s, slen, p, plen, fcinfo.fncollation) !== LIKE_TRUE;
  return BoolGetDatum(result);
}

export function bytealike(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  let s: Ptr = null;
  let p: Ptr = null;
  let slen: number = 0;
  let plen: number = 0;
  s = VARDATA_ANY(str);
  slen = VARSIZE_ANY_EXHDR(str) | 0;
  p = VARDATA_ANY(pat);
  plen = VARSIZE_ANY_EXHDR(pat) | 0;
  result = SB_MatchText(s, slen, p, plen, null) === LIKE_TRUE;
  return BoolGetDatum(result);
}

export function byteanlike(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  let s: Ptr = null;
  let p: Ptr = null;
  let slen: number = 0;
  let plen: number = 0;
  s = VARDATA_ANY(str);
  slen = VARSIZE_ANY_EXHDR(str) | 0;
  p = VARDATA_ANY(pat);
  plen = VARSIZE_ANY_EXHDR(pat) | 0;
  result = SB_MatchText(s, slen, p, plen, null) !== LIKE_TRUE;
  return BoolGetDatum(result);
}

/** Case-insensitive versions */
export function nameiclike(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: NameData = DatumGetName(fcinfo.args[0].value);
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  let strtext: Ptr = null;
  strtext = pg_detoast_datum_packed(DatumGetPointer(DirectFunctionCall1Coll(name_text, 0, NameGetDatum(str))));
  result = Generic_Text_IC_like(strtext, pat, fcinfo.fncollation) === LIKE_TRUE;
  return BoolGetDatum(result);
}

export function nameicnlike(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: NameData = DatumGetName(fcinfo.args[0].value);
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  let strtext: Ptr = null;
  strtext = pg_detoast_datum_packed(DatumGetPointer(DirectFunctionCall1Coll(name_text, 0, NameGetDatum(str))));
  result = Generic_Text_IC_like(strtext, pat, fcinfo.fncollation) !== LIKE_TRUE;
  return BoolGetDatum(result);
}

export function texticlike(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  result = Generic_Text_IC_like(str, pat, fcinfo.fncollation) === LIKE_TRUE;
  return BoolGetDatum(result);
}

export function texticnlike(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  result = Generic_Text_IC_like(str, pat, fcinfo.fncollation) !== LIKE_TRUE;
  return BoolGetDatum(result);
}

/**
 * like_escape() --- given a pattern and an ESCAPE string,
 * convert the pattern to use Postgres' standard backslash escape convention.
 */
export function like_escape(fcinfo: FunctionCallInfoBaseData): Datum {
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const esc: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: Ptr = null;
  if (pg_database_encoding_max_length() === 1) {
    result = SB_do_like_escape(pat, esc);
  } else {
    result = MB_do_like_escape(pat, esc);
  }
  return result ?? 0;
}

/**
 * like_escape_bytea() --- given a pattern and an ESCAPE string,
 * convert the pattern to use Postgres' standard backslash escape convention.
 */
export function like_escape_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  const pat: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const esc: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const result: Ptr = SB_do_like_escape(pat, esc);
  return result ?? 0;
}
