// regerror - error-code expansion
//
// Copyright (c) 1998, 1999 Henry Spencer.  All rights reserved.
//
// Development of this software was funded, in part, by Cray Research Inc.,
// UUNET Communications Services Inc., Sun Microsystems Inc., and Scriptics
// Corporation, none of whom are responsible for the results.  The author
// thanks all of them.
//
// Redistribution and use in source and binary forms -- with or without
// modification -- are permitted for any purpose, provided that
// redistributions in source form retain this entire copyright notice and
// indicate the origin and nature of any modifications.
//
// I'd appreciate being given credit for this package in the documentation
// of software which uses it, but that is not a requirement.
//
// THIS SOFTWARE IS PROVIDED ``AS IS'' AND ANY EXPRESS OR IMPLIED WARRANTIES,
// INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY
// AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL
// HENRY SPENCER BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
// EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
// PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS;
// OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
// WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR
// OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF
// ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
//
// src/backend/regex/regerror.c
import { REG_ASSERT, REG_ATOI, REG_BADBR, REG_BADOPT, REG_BADPAT, REG_BADRPT, REG_EBRACE, REG_EBRACK, REG_ECOLLATE, REG_ECOLORS, REG_ECTYPE, REG_EESCAPE, REG_EPAREN, REG_ERANGE, REG_ESPACE, REG_ESUBREG, REG_ETOOBIG, REG_INVARG, REG_ITOA, REG_MIXED, REG_NOMATCH, REG_OKAY } from '../../include/regex/regex.ts';
import { $, Layout, Ptr, Struct, charArray, elemAt, firstOf, memcpy, newBytes, structArray } from '../../runtime/c.ts';
import { atoi, strcmp, strcpy, strlen } from '../../runtime/libc.ts';
import { pg_sprintf } from '../../runtime/printf.ts';
import type { pg_regex_t } from '../../include/regex/regex.ts';

/** struct to map among codes, code names, and explanations */
export class rerr extends Struct {
  code: number = 0;
  name: Ptr = null;
  explain: Ptr = null;
  $copy(s: any): void { this.code = s.code; this.name = s.name; this.explain = s.explain; }
  $clear(): void { this.code = 0; this.name = null; this.explain = null; }
  static at(p: rerr, i: number): rerr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["code", 0, "i32", 0], ["name", 8, "ptr", 0], ["explain", 16, "ptr", 0]];
}

// unknown-error explanation
export const unk: Ptr = charArray("*** unknown regex error code 0x%x ***", 38);

// struct to map among codes, code names, and explanations
export const rerrs: rerr[] = structArray(rerr, 21, [{ code: REG_OKAY, name: $("REG_OKAY"), explain: $("no errors detected") }, { code: REG_NOMATCH, name: $("REG_NOMATCH"), explain: $("failed to match") }, { code: REG_BADPAT, name: $("REG_BADPAT"), explain: $("invalid regexp (reg version 0.8)") }, { code: REG_ECOLLATE, name: $("REG_ECOLLATE"), explain: $("invalid collating element") }, { code: REG_ECTYPE, name: $("REG_ECTYPE"), explain: $("invalid character class") }, { code: REG_EESCAPE, name: $("REG_EESCAPE"), explain: $("invalid escape \\ sequence") }, { code: REG_ESUBREG, name: $("REG_ESUBREG"), explain: $("invalid backreference number") }, { code: REG_EBRACK, name: $("REG_EBRACK"), explain: $("brackets [] not balanced") }, { code: REG_EPAREN, name: $("REG_EPAREN"), explain: $("parentheses () not balanced") }, { code: REG_EBRACE, name: $("REG_EBRACE"), explain: $("braces {} not balanced") }, { code: REG_BADBR, name: $("REG_BADBR"), explain: $("invalid repetition count(s)") }, { code: REG_ERANGE, name: $("REG_ERANGE"), explain: $("invalid character range") }, { code: REG_ESPACE, name: $("REG_ESPACE"), explain: $("out of memory") }, { code: REG_BADRPT, name: $("REG_BADRPT"), explain: $("quantifier operand invalid") }, { code: REG_ASSERT, name: $("REG_ASSERT"), explain: $("\"cannot happen\" -- you found a bug") }, { code: REG_INVARG, name: $("REG_INVARG"), explain: $("invalid argument to regex function") }, { code: REG_MIXED, name: $("REG_MIXED"), explain: $("character widths of regex and string differ") }, { code: REG_BADOPT, name: $("REG_BADOPT"), explain: $("invalid embedded option") }, { code: REG_ETOOBIG, name: $("REG_ETOOBIG"), explain: $("regular expression is too complex") }, { code: REG_ECOLORS, name: $("REG_ECOLORS"), explain: $("too many colors") }, { code: -1, name: $(""), explain: $("oops") }]);

// the actual table is built from regex.h

// explanation special-cased in code

// pg_regerror - the interface to error numbers

/** ARGSUSED */
export function pg_regerror(errcode: number, preg: pg_regex_t, errbuf: Ptr, errbuf_size: number): number {
  let r: rerr = null;
  let msg: Ptr = null;
  // 50 = plenty for int
  let len: number = 0;
  let icode: number = 0;
  const convbuf = newBytes(88);
  switch (errcode) {
    case REG_ATOI: // convert name to number
      for (r = firstOf(rerrs); r.code >= 0; r = rerr.at(r, 1)) {
        if (strcmp(r.name, errbuf) === 0) {
          break;
        }
      }
      pg_sprintf(convbuf, "%d", r.code); // -1 for unknown
      msg = convbuf;
      break;
    case REG_ITOA: // convert number to name
      icode = atoi(errbuf); // not our problem if this fails
      for (r = firstOf(rerrs); r.code >= 0; r = rerr.at(r, 1)) {
        if (r.code === icode) {
          break;
        }
      }
      if (r.code >= 0) {
        msg = r.name;
      } else {
        // unknown; tell him the number
        pg_sprintf(convbuf, "REG_%u", icode >>> 0);
        msg = convbuf;
      }
      break;
    default: // a real, normal error code
      for (r = firstOf(rerrs); r.code >= 0; r = rerr.at(r, 1)) {
        if (r.code === errcode) {
          break;
        }
      }
      if (r.code >= 0) {
        msg = r.explain;
      } else {
        // unknown; say so
        pg_sprintf(convbuf, unk, errcode);
        msg = convbuf;
      }
      break;
  }
  len = strlen(msg) + 1; // space needed, including NUL
  if (errbuf_size > 0) {
    if (errbuf_size > len) {
      strcpy(errbuf, msg);
    } else {
      // truncate to fit
      memcpy(errbuf, msg, errbuf_size - 1);
      errbuf.$m.i8[errbuf.$o + (errbuf_size - 1)] = 0 /* \x0 */;
    }
  }
  return len;
}
