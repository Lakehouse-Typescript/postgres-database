// read.c
//   routines to convert a string (legal ascii representation of node) back
//   to nodes
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/nodes/read.c
//
// HISTORY
//   AUTHOR      DATE      MAJOR EVENT
//   Andrew Yu      Nov 2, 1994    file creation
import { bms_add_member } from './bitmapset.ts';
import { lappend, lappend_int, lappend_oid, lappend_xid } from './list.ts';
import { parseNodeString } from './readfuncs.ts';
import { makeBitString, makeBoolean, makeFloat, makeInteger, makeString } from './value.ts';
import { strtoint } from '../../common/string.ts';
import { T_BitString, T_Boolean, T_Float, T_Integer, T_String } from '../../include/nodes/nodes.ts';
import { ERANGE, _ISdigit } from '../../include/system.ts';
import { $, Arr, Mem, Ptr, memOf, memcpy, offOf, ptrTo, samePtr } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { __ctype_b_loc, atoi, errno, set_errno, strncmp, strtol, strtoul } from '../../runtime/libc.ts';
import { palloc } from '../../runtime/memory.ts';
import type { TransactionId } from '../../include/c.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { Node, NodeTag } from '../../include/nodes/nodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';

export const LEFT_PAREN = 1000002;
export const RIGHT_PAREN = 1000001;
export const LEFT_BRACE = 1000003;
export const OTHER_TOKEN = 1000004;

/** For error reports. */
const $c = 'read.c';

// Static state for pg_strtok
export let pg_strtok_ptr: Ptr = null;
export function set_pg_strtok_ptr(v: Ptr): Ptr { return (pg_strtok_ptr = v); }

// State flag that determines how readfuncs.c should treat location fields

/**
 * stringToNode -
 *   builds a Node tree from its string representation (assumed valid)
 *
 * restore_loc_fields instructs readfuncs.c whether to restore location
 * fields rather than set them to -1.  This is currently only supported
 * in builds with DEBUG_NODE_TESTS_ENABLED defined.
 */
export function stringToNodeInternal(str: Ptr, restore_loc_fields: boolean): any {
  let retval: any = null;
  let save_strtok: Ptr = null;
  // We save and restore the pre-existing state of pg_strtok. This makes the
  // world safe for re-entrant invocation of stringToNode, without incurring
  // a lot of notational overhead by having to pass the next-character
  // pointer around through all the readfuncs.c code.
  save_strtok = pg_strtok_ptr;
  pg_strtok_ptr = str; // point pg_strtok at the string to read
  // If enabled, likewise save/restore the location field handling flag.
  retval = nodeRead(null, 0); // do the reading
  pg_strtok_ptr = save_strtok;
  return retval;
}

/** Externally visible entry points */
export function stringToNode(str: Ptr): any {
  return stringToNodeInternal(str, false);
}

// the lisp token parser

/**
 * pg_strtok --- retrieve next "token" from a string.
 *
 * Works kinda like strtok, except it never modifies the source string.
 * (Instead of storing nulls into the string, the length of the token
 * is returned to the caller.)
 * Also, the rules about what is a token are hard-wired rather than being
 * configured by passing a set of terminating characters.
 *
 * The string is assumed to have been initialized already by stringToNode.
 *
 * The rules for tokens are:
 * * Whitespace (space, tab, newline) always separates tokens.
 * * The characters '(', ')', '{', '}' form individual tokens even
 *   without any whitespace around them.
 * * Otherwise, a token is all the characters up to the next whitespace
 *   or occurrence of one of the four special characters.
 * * A backslash '\' can be used to quote whitespace or one of the four
 *   special characters, so that it is treated as a plain token character.
 *   Backslashes themselves must also be backslashed for consistency.
 *   Any other character can be, but need not be, backslashed as well.
 * * If the resulting token is '<>' (with no backslash), it is returned
 *   as a non-NULL pointer to the token but with length == 0.  Note that
 *   there is no other way to get a zero-length token.
 *
 * Returns a pointer to the start of the next token, and the length of the
 * token (including any embedded backslashes!) in *length.  If there are
 * no more tokens, NULL and 0 are returned.
 *
 * NOTE: this routine doesn't remove backslashes; the caller must do so
 * if necessary (see "debackslash").
 *
 * NOTE: prior to release 7.0, this routine also had a special case to treat
 * a token starting with '"' as extending to the next '"'.  This code was
 * broken, however, since it would fail to cope with a string containing an
 * embedded '"'.  I have therefore removed this special case, and instead
 * introduced rules for using backslashes to quote characters.  Higher-level
 * code should add backslashes to a string constant to ensure it is treated
 * as a single token.
 */
export function pg_strtok(length: Arr<number>): Ptr {
  let local_str$: Mem = null, local_str = 0; // working pointer to string
  let ret_str: Ptr = null; // start of token to return
  local_str$ = memOf(pg_strtok_ptr), local_str = offOf(pg_strtok_ptr);
  while (local_str$.i8[local_str] === 32 /* ' ' */ || local_str$.i8[local_str] === 10 /* \xa */ || local_str$.i8[local_str] === 9 /* \x9 */) {
    local_str++;
  }
  if (local_str$.i8[local_str] === 0 /* \x0 */) {
    length[0] = 0;
    pg_strtok_ptr = ptrTo(local_str$, local_str);
    return null; // no more tokens
  }
  // Now pointing at start of next token.
  ret_str = ptrTo(local_str$, local_str);
  if (local_str$.i8[local_str] === 40 /* '(' */ || local_str$.i8[local_str] === 41 /* ')' */ || local_str$.i8[local_str] === 123 /* '{' */ || local_str$.i8[local_str] === 125 /* '}' */) {
    // special 1-character token
    local_str++;
  } else {
    // Normal token, possibly containing backslashes
    while (local_str$.i8[local_str] !== 0 /* \x0 */ && local_str$.i8[local_str] !== 32 /* ' ' */ && local_str$.i8[local_str] !== 10 /* \xa */ && local_str$.i8[local_str] !== 9 /* \x9 */ && local_str$.i8[local_str] !== 40 /* '(' */ && local_str$.i8[local_str] !== 41 /* ')' */ && local_str$.i8[local_str] !== 123 /* '{' */ && local_str$.i8[local_str] !== 125 /* '}' */) {
      if (local_str$.i8[local_str] === 92 /* '\' */ && local_str$.i8[local_str + 1] !== 0 /* \x0 */) {
        local_str += 2;
      } else {
        local_str++;
      }
    }
  }
  length[0] = local_str - ret_str.$o | 0;
  // Recognize special case for "empty" token
  if (length[0] === 2 && ret_str.$m.i8[ret_str.$o] === 60 /* '<' */ && ret_str.$m.i8[ret_str.$o + 1] === 62 /* '>' */) {
    length[0] = 0;
  }
  pg_strtok_ptr = ptrTo(local_str$, local_str);
  return ret_str;
}

/**
 * debackslash -
 *   create a palloc'd string holding the given token.
 *   any protective backslashes in the token are removed.
 */
export function debackslash(token_in: Ptr, length: number): Ptr {
  let token$ = memOf(token_in), token = offOf(token_in);
  const result: Ptr = palloc(length + 1);
  let ptr$: Mem = memOf(result), ptr = offOf(result);
  while (length > 0) {
    if (token$.i8[token] === 92 /* '\' */ && length > 1) {
      token++, length--;
    }
    ptr$.i8[ptr++] = token$.i8[token++];
    length--;
  }
  ptr$.i8[ptr] = 0 /* \x0 */;
  return result;
}

/**
 * nodeTokenType -
 *   returns the type of the node token contained in token.
 *   It returns one of the following valid NodeTags:
 *   T_Integer, T_Float, T_Boolean, T_String, T_BitString
 *   and some of its own:
 *   RIGHT_PAREN, LEFT_PAREN, LEFT_BRACE, OTHER_TOKEN
 *
 *   Assumption: the ascii representation is legal
 */
export function nodeTokenType(token: Ptr, length: number): NodeTag {
  let retval: NodeTag = 0;
  let numptr$: Mem = null, numptr = 0;
  let numlen: number = 0;
  // Check if the token is a number
  numptr$ = memOf(token), numptr = offOf(token);
  numlen = length;
  if (numptr$.i8[numptr] === 43 /* '+' */ || numptr$.i8[numptr] === 45 /* '-' */) {
    numptr++, numlen--;
  }
  if (numlen > 0 && (__ctype_b_loc()[0][numptr$.i8[numptr] & 0xff] & _ISdigit) !== 0 || numlen > 1 && numptr$.i8[numptr] === 46 /* '.' */ && (__ctype_b_loc()[0][numptr$.i8[numptr + 1] & 0xff] & _ISdigit) !== 0) {
    // Yes.  Figure out whether it is integral or float; this requires
    // both a syntax check and a range check. strtoint() can do both for
    // us. We know the token will end at a character that strtoint will
    // stop at, so we do not need to modify the string.
    const endptr = [null] as Arr<Ptr>;
    set_errno(0);
    strtoint(ptrTo(numptr$, numptr), endptr, 10);
    if (!samePtr(endptr[0], token.$add(length)) || errno === ERANGE) {
      return T_Float;
    }
    return T_Integer;
  // these three cases do not need length checks, since pg_strtok() will
  // always treat them as single-byte tokens
  } else if (token.$m.i8[token.$o] === 40 /* '(' */) {
    retval = LEFT_PAREN;
  } else if (token.$m.i8[token.$o] === 41 /* ')' */) {
    retval = RIGHT_PAREN;
  } else if (token.$m.i8[token.$o] === 123 /* '{' */) {
    retval = LEFT_BRACE;
  } else if (length === 4 && strncmp(token, $("true"), 4) === 0 || length === 5 && strncmp(token, $("false"), 5) === 0) {
    retval = T_Boolean;
  } else if (token.$m.i8[token.$o] === 34 /* '"' */ && length > 1 && token.$m.i8[token.$o + (length - 1)] === 34 /* '"' */) {
    retval = T_String;
  } else if (token.$m.i8[token.$o] === 98 /* 'b' */ || token.$m.i8[token.$o] === 120 /* 'x' */) {
    retval = T_BitString;
  } else {
    retval = OTHER_TOKEN;
  }
  return retval;
}

/**
 * nodeRead -
 *   Slightly higher-level reader.
 *
 * This routine applies some semantic knowledge on top of the purely
 * lexical tokenizer pg_strtok().   It can read
 * * Value token nodes (integers, floats, booleans, or strings);
 * * General nodes (via parseNodeString() from readfuncs.c);
 * * Lists of the above;
 * * Lists of integers, OIDs, or TransactionIds.
 * The return value is declared void *, not Node *, to avoid having to
 * cast it explicitly in callers that assign to fields of different types.
 *
 * External callers should always pass NULL/0 for the arguments.  Internally
 * a non-NULL token may be passed when the upper recursion level has already
 * scanned the first token of a node's representation.
 *
 * We assume pg_strtok is already initialized with a string to read (hence
 * this should only be invoked from within a stringToNode operation).
 */
export function nodeRead(token: Ptr, tok_len_in: number): any {
  const tok_len = [tok_len_in];
  let result: Node = null;
  let type: NodeTag = 0;
  if (token === null) {
    // need to read a token?
    token = pg_strtok(tok_len);
    if (token === null) {
      // end of input
      return null;
    }
  }
  type = nodeTokenType(token, tok_len[0]);
  switch (type | 0) {
    case LEFT_BRACE:
      result = parseNodeString();
      token = pg_strtok(tok_len);
      if (token === null || token.$m.i8[token.$o] !== 125 /* '}' */) {
        throw elog(21, $c, 341, 'nodeRead')("did not find '}' at end of input node");
      }
      break;
    case LEFT_PAREN:
      {
        let l: List = null;
        // Could be an integer list:  (i int int ...)
        // or an OID list:        (o int int ...)
        // or an XID list:        (x int int ...)
        // or a bitmapset:        (b int int ...)
        // or a list of nodes/values:  (node node ...)
        token = pg_strtok(tok_len);
        if (token === null) {
          throw elog(21, $c, 357, 'nodeRead')("unterminated List structure");
        }
        if (tok_len[0] === 1 && token.$m.i8[token.$o] === 105 /* 'i' */) {
          // List of integers
          for (;;) {
            let val: number = 0;
            const endptr = [null] as Arr<Ptr>;
            token = pg_strtok(tok_len);
            if (token === null) {
              throw elog(21, $c, 368, 'nodeRead')("unterminated List structure");
            }
            if (token.$m.i8[token.$o] === 41 /* ')' */) {
              break;
            }
            val = strtol(token, endptr, 10) | 0;
            if (!samePtr(endptr[0], token.$add(tok_len[0]))) {
              throw elog(21, $c, 373, 'nodeRead')("unrecognized integer: \"%.*s\"", tok_len[0], token);
            }
            l = lappend_int(l, val);
          }
          result = l as any as Node;
        } else if (tok_len[0] === 1 && token.$m.i8[token.$o] === 111 /* 'o' */) {
          // List of OIDs
          for (;;) {
            let val: Oid = 0;
            const endptr = [null] as Arr<Ptr>;
            token = pg_strtok(tok_len);
            if (token === null) {
              throw elog(21, $c, 389, 'nodeRead')("unterminated List structure");
            }
            if (token.$m.i8[token.$o] === 41 /* ')' */) {
              break;
            }
            val = strtoul(token, endptr, 10) >>> 0;
            if (!samePtr(endptr[0], token.$add(tok_len[0]))) {
              throw elog(21, $c, 394, 'nodeRead')("unrecognized OID: \"%.*s\"", tok_len[0], token);
            }
            l = lappend_oid(l, val);
          }
          result = l as any as Node;
        } else if (tok_len[0] === 1 && token.$m.i8[token.$o] === 120 /* 'x' */) {
          // List of TransactionIds
          for (;;) {
            let val: TransactionId = 0;
            const endptr = [null] as Arr<Ptr>;
            token = pg_strtok(tok_len);
            if (token === null) {
              throw elog(21, $c, 410, 'nodeRead')("unterminated List structure");
            }
            if (token.$m.i8[token.$o] === 41 /* ')' */) {
              break;
            }
            val = strtoul(token, endptr, 10) >>> 0;
            if (!samePtr(endptr[0], token.$add(tok_len[0]))) {
              throw elog(21, $c, 415, 'nodeRead')("unrecognized Xid: \"%.*s\"", tok_len[0], token);
            }
            l = lappend_xid(l, val);
          }
          result = l as any as Node;
        } else if (tok_len[0] === 1 && token.$m.i8[token.$o] === 98 /* 'b' */) {
          // Bitmapset -- see also _readBitmapset()
          let bms: Bitmapset = null;
          for (;;) {
            let val: number = 0;
            const endptr = [null] as Arr<Ptr>;
            token = pg_strtok(tok_len);
            if (token === null) {
              throw elog(21, $c, 433, 'nodeRead')("unterminated Bitmapset structure");
            }
            if (tok_len[0] === 1 && token.$m.i8[token.$o] === 41 /* ')' */) {
              break;
            }
            val = strtol(token, endptr, 10) | 0;
            if (!samePtr(endptr[0], token.$add(tok_len[0]))) {
              throw elog(21, $c, 438, 'nodeRead')("unrecognized integer: \"%.*s\"", tok_len[0], token);
            }
            bms = bms_add_member(bms, val);
          }
          result = bms as any as Node;
        } else {
          // List of other node types
          for (;;) {
            // We have already scanned next token...
            if (token.$m.i8[token.$o] === 41 /* ')' */) {
              break;
            }
            l = lappend(l, nodeRead(token, tok_len[0]));
            token = pg_strtok(tok_len);
            if (token === null) {
              throw elog(21, $c, 455, 'nodeRead')("unterminated List structure");
            }
          }
          result = l as any as Node;
        }
        break;
      }
    case RIGHT_PAREN:
      throw elog(21, $c, 462, 'nodeRead')("unexpected right parenthesis");
      result = null; // keep compiler happy
      break;
    case OTHER_TOKEN:
      if (tok_len[0] === 0) {
        // must be "<>" --- represents a null pointer
        result = null;
      } else {
        throw elog(21, $c, 473, 'nodeRead')("unrecognized token: \"%.*s\"", tok_len[0], token);
        result = null; // keep compiler happy
      }
      break;
    case T_Integer:
      // we know that the token terminates on a char atoi will stop at
      result = makeInteger(atoi(token)) as any as Node;
      break;
    case T_Float:
      {
        const fval: Ptr = palloc(tok_len[0] + 1);
        memcpy(fval, token, tok_len[0]);
        fval.$m.i8[fval.$o + tok_len[0]] = 0 /* \x0 */;
        result = makeFloat(fval) as any as Node;
      }
      break;
    case T_Boolean:
      result = makeBoolean(token.$m.i8[token.$o] === 116 /* 't' */) as any as Node;
      break;
    case T_String:
      // need to remove leading and trailing quotes, and backslashes
      result = makeString(debackslash(token.$add(1), tok_len[0] - 2)) as any as Node;
      break;
    case T_BitString:
      // need to remove backslashes, but there are no quotes
      result = makeBitString(debackslash(token, tok_len[0])) as any as Node;
      break;
    default:
      throw elog(21, $c, 505, 'nodeRead')("unrecognized node type: %d", type | 0);
      result = null; // keep compiler happy
      break;
  }
  return result;
}
