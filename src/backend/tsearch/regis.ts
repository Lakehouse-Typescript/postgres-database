// regis.c
//   Fast regex subset
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/regis.c
import { t_isalpha_cstr } from './ts_locale.ts';
import { pg_mblen_cstr } from '../utils/mb/mbutils.ts';
import { RNHDRSZ, RSF_NONEOF, RSF_ONEOF, Regis, RegisNode } from '../../include/tsearch/dicts/regis.ts';
import { ts_copychar_cstr } from '../../include/tsearch/ts_locale.inline.ts';
import { Mem, Ptr, allocOf, memOf, offOf, ptrTo } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';

export const RS_IN_WAIT = 4;
export const RS_IN_ONEOF = 1;
export const RS_IN_NONEOF = 3;
export const RS_IN_ONEOF_IN = 2;

/** For error reports. */
const $c = 'regis.c';

/**
 * Test whether a regex is of the subset supported here.
 * Keep this in sync with RS_compile!
 */
export function RS_isRegis(str: Ptr): boolean {
  let state_: number = RS_IN_WAIT;
  let c$: Mem = memOf(str), c = offOf(str);
  while (c$.i8[c]) {
    if (state_ === RS_IN_WAIT) {
      if (t_isalpha_cstr(ptrTo(c$, c))) {
      // okay
      } else if (c$.u8[c] === 91 /* '[' */) {
        state_ = RS_IN_ONEOF;
      } else {
        return false;
      }
    } else if (state_ === RS_IN_ONEOF) {
      if (c$.u8[c] === 94 /* '^' */) {
        state_ = RS_IN_NONEOF;
      } else if (t_isalpha_cstr(ptrTo(c$, c))) {
        state_ = RS_IN_ONEOF_IN;
      } else {
        return false;
      }
    } else if (state_ === RS_IN_ONEOF_IN || state_ === RS_IN_NONEOF) {
      if (t_isalpha_cstr(ptrTo(c$, c))) {
      // okay
      } else if (c$.u8[c] === 93 /* ']' */) {
        state_ = RS_IN_WAIT;
      } else {
        return false;
      }
    } else {
      throw elog(21, $c, 66, 'RS_isRegis')("internal error in RS_isRegis: state %d", state_);
    }
    c += pg_mblen_cstr(ptrTo(c$, c));
  }
  return state_ === RS_IN_WAIT;
}

export function newRegisNode(prev: RegisNode, len: number): RegisNode {
  let ptr: RegisNode = null;
  ptr = allocOf(RegisNode, RNHDRSZ + len + 1);
  if (prev) {
    prev.next = ptr;
  }
  return ptr;
}

export function RS_compile(r: Regis, issuffix: boolean, str: Ptr): void {
  const len: number = strlen(str) | 0;
  let state_: number = RS_IN_WAIT;
  let c$: Mem = memOf(str), c = offOf(str);
  let ptr: RegisNode = null;
  r.$zero();
  r.issuffix = (issuffix ? 1 : 0) >>> 0;
  while (c$.i8[c]) {
    if (state_ === RS_IN_WAIT) {
      if (t_isalpha_cstr(ptrTo(c$, c))) {
        if (ptr) {
          ptr = newRegisNode(ptr, len);
        } else {
          ptr = r.node = newRegisNode(null, len);
        }
        ptr.type = RSF_ONEOF;
        ptr.len = ts_copychar_cstr(ptr.data, ptrTo(c$, c)) >>> 0;
      } else if (c$.u8[c] === 91 /* '[' */) {
        if (ptr) {
          ptr = newRegisNode(ptr, len);
        } else {
          ptr = r.node = newRegisNode(null, len);
        }
        ptr.type = RSF_ONEOF;
        state_ = RS_IN_ONEOF;
      } else {
        // shouldn't get here
        throw elog(21, $c, 118, 'RS_compile')("invalid regis pattern: \"%s\"", str);
      }
    } else if (state_ === RS_IN_ONEOF) {
      if (c$.u8[c] === 94 /* '^' */) {
        ptr.type = RSF_NONEOF;
        state_ = RS_IN_NONEOF;
      } else if (t_isalpha_cstr(ptrTo(c$, c))) {
        ptr.len = ts_copychar_cstr(ptr.data, ptrTo(c$, c)) >>> 0;
        state_ = RS_IN_ONEOF_IN;
      } else {
        // shouldn't get here
        throw elog(21, $c, 133, 'RS_compile')("invalid regis pattern: \"%s\"", str);
      }
    } else if (state_ === RS_IN_ONEOF_IN || state_ === RS_IN_NONEOF) {
      if (t_isalpha_cstr(ptrTo(c$, c))) {
        ptr.len = (ptr.len | 0) + ts_copychar_cstr(ptr.data.$add(ptr.len | 0), ptrTo(c$, c)) >>> 0;
      } else if (c$.u8[c] === 93 /* ']' */) {
        state_ = RS_IN_WAIT;
      } else {
        // shouldn't get here
        throw elog(21, $c, 142, 'RS_compile')("invalid regis pattern: \"%s\"", str);
      }
    } else {
      throw elog(21, $c, 145, 'RS_compile')("internal error in RS_compile: state %d", state_);
    }
    c += pg_mblen_cstr(ptrTo(c$, c));
  }
  if (state_ !== RS_IN_WAIT) {
    // shouldn't get here
    throw elog(21, $c, 150, 'RS_compile')("invalid regis pattern: \"%s\"", str);
  }
  ptr = r.node;
  while (ptr) {
    r.nchar = (r.nchar + 1) >>> 0;
    ptr = ptr.next;
  }
}

export function RS_free(r: Regis): void {
  let ptr: RegisNode = r.node;
  let tmp: RegisNode = null;
  while (ptr) {
    tmp = ptr.next;
    pfree(ptr);
    ptr = tmp;
  }
  r.node = null;
}

export function mb_strchr(str: Ptr, c: Ptr): boolean {
  let clen: number = 0;
  let plen: number = 0;
  let i: number = 0;
  let ptr$: Mem = memOf(str), ptr = offOf(str);
  let res: boolean = false;
  clen = pg_mblen_cstr(c);
  while (ptr$.i8[ptr] !== 0 && !res) {
    plen = pg_mblen_cstr(ptrTo(ptr$, ptr));
    if (plen === clen) {
      i = plen;
      res = true;
      while (i--) {
        if (ptr$.i8[ptr + i] !== c.$add(i).$i8(0)) {
          res = false;
          break;
        }
      }
    }
    ptr += plen;
  }
  return res;
}

export function RS_execute(r: Regis, str: Ptr): boolean {
  let ptr: RegisNode = r.node;
  let c$: Mem = memOf(str), c = offOf(str);
  let len: number = 0;
  while (c$.i8[c]) {
    len++;
    c += pg_mblen_cstr(ptrTo(c$, c));
  }
  if (len < (r.nchar | 0)) {
    return false;
  }
  c$ = memOf(str), c = offOf(str);
  if (r.issuffix) {
    len -= r.nchar | 0;
    while (len-- > 0) {
      c += pg_mblen_cstr(ptrTo(c$, c));
    }
  }
  while (ptr) {
    switch (ptr.type | 0) {
      case RSF_ONEOF:
        if (!mb_strchr(ptr.data, ptrTo(c$, c))) {
          return false;
        }
        break;
      case RSF_NONEOF:
        if (mb_strchr(ptr.data, ptrTo(c$, c))) {
          return false;
        }
        break;
      default:
        throw elog(21, $c, 245, 'RS_execute')("unrecognized regis node type: %d", ptr.type | 0);
    }
    ptr = ptr.next;
    c += pg_mblen_cstr(ptrTo(c$, c));
  }
  return true;
}
