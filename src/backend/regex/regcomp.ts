// re_*comp and friends - compile REs
// This file #includes several others (see the bottom).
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
// src/backend/regex/regcomp.c
import { cname } from './regc_locale.ts';
import { pg_ctype_cache } from './regc_pg_locale.ts';
import { pg_newlocale_from_collation } from '../utils/adt/pg_locale.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { GetDatabaseEncoding } from '../utils/mb/mbutils.ts';
import { pg_char_and_wchar_strncmp } from '../utils/mb/wstrncmp.ts';
import { PG_UTF8 } from '../../include/mb/pg_wchar.ts';
import { pg_ascii_tolower, pg_ascii_toupper } from '../../include/port.inline.ts';
import { CHR_MIN, MAX_SIMPLE_CHR } from '../../include/regex/regcustom.ts';
import { REG_ADVANCED, REG_ADVF, REG_BOSONLY, REG_ESPACE, REG_EXPANDED, REG_EXTENDED, REG_FAKE, REG_ICASE, REG_INVARG, REG_NEWLINE, REG_NLANCH, REG_NLSTOP, REG_NOSUB, REG_QUOTE, REG_UEMPTYMATCH, REG_UIMPOSSIBLE } from '../../include/regex/regex.ts';
import { BACKR, BRUSE, CAP, CC_ALNUM, CC_ALPHA, CC_ASCII, CC_BLANK, CC_CNTRL, CC_DIGIT, CC_GRAPH, CC_LOWER, CC_PRINT, CC_PUNCT, CC_SPACE, CC_UPPER, CC_WORD, CC_XDIGIT, CMMAGIC, CNFA_NOPROGRESS, COLMARK, COLORLESS, DUPINF, DUPMAX, FIRSTABSIZE, FIRSTSBSIZE, FREECOL, FREESTATE, GUTSMAGIC, HASCANTMATCH, HASLACONS, INUSE, LATYPE_AHEAD_NEG, LATYPE_AHEAD_POS, LATYPE_BEHIND_NEG, LATYPE_BEHIND_POS, LONGER, MATCHALL, MAXABSIZE, MAXSBSIZE, MAX_COLOR, MIXED, NINLINECDS, NOSUB, NUM_CCLASSES, PSEUDO, RAINBOW, REG_MAX_COMPILE_SPACE, REMAGIC, SHORTER, WHITE, arc, arcbatch, carc, colordesc, colormaprange, cvec, fns, guts, nfa, state, statebatch, subre_ } from '../../include/regex/regguts.ts';
import { INT_MAX, UCHAR_MAX } from '../../include/system.ts';
import { PG_ISALNUM, PG_ISALPHA, PG_ISDIGIT, PG_ISGRAPH, PG_ISLOWER, PG_ISPRINT, PG_ISPUNCT, PG_ISSPACE, PG_ISUPPER } from '../../include/utils/pg_locale_c.ts';
import { pg_char_properties } from '../../include/utils/pg_locale_c.inline.ts';
import { $, Arr, Layout, Ptr, Struct, allocArr, allocObjs, allocOf, allocSome, arrAt, arrDiff, asObj, compareAs, copyAs, copyNumbers, elemAt, fillAs, firstOf, indexOf, memcpy, memset, newArray, numbers, or64, ptrOrder, rawOf, reallocArr, reallocOf, samePtr, setArr, struct, structArray, subArr, toInt16, toInt8, typed, zeroArr } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { free, strlen } from '../../runtime/libc.ts';
import { palloc_extended, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { stack_is_too_deep } from '../../runtime/sys.ts';
import type { pg_wchar } from '../../include/mb/pg_wchar.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { chr, uchr } from '../../include/regex/regcustom.ts';
import type { pg_regex_t } from '../../include/regex/regex.ts';
import type { cnfa, color, colormap } from '../../include/regex/regguts.ts';
import type { pg_locale_struct } from '../../include/utils/pg_locale.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const EOS = 101;
export const PLAIN = 112;
export const SBEGIN = 65;
export const SEND = 90;
export const BEHIND = 114;
export const AHEAD = 97;
export const WBDRY = 119;
export const NWBDRY = 87;
export const LACON = 76;
export const CCLASSS = 115;
export const CCLASSC = 99;
export const BACKREF = 98;
export const RANGE = 82;
export const COLLEL = 73;
export const ECLASS = 69;
export const CCLASS = 67;
export const EMPTY = 110;
export const L_ERE = 1;
export const L_BRE = 2;
export const L_EBND = 4;
export const L_BBND = 5;
export const L_Q = 3;
export const L_BRACK = 6;
export const L_CEL = 7;
export const L_ECL = 8;
export const L_CCL = 9;
export const CANTMATCH = 120;
export const INCOMPATIBLE = 1;
export const SATISFIED = 2;
export const COMPATIBLE = 3;
export const REPLACEARC = 4;

/** internal variables, bundled for easy passing around */
export class vars extends Struct {
  re: pg_regex_t = null;
  /** scan pointer into string */
  now: Arr<chr> = null;
  /** end of string */
  stop: Arr<chr> = null;
  /** error code (0 if none) */
  err: number = 0;
  /** copy of compile flags */
  cflags: number = 0;
  /** type of previous token */
  lasttype: number = 0;
  /** type of next token */
  nexttype: number = 0;
  /** value (if any) of next token */
  nextvalue: chr = 0;
  /** lexical context type (see regc_lex.c) */
  lexcon: number = 0;
  /** subexpression count */
  nsubexp: number = 0;
  /** subRE pointer vector */
  subs: Arr<subre_> = null;
  /** length of vector */
  nsubs: number = 0;
  /** initial vector, enough for most */
  sub10: Arr<subre_> = newArray(10, null);
  /** the NFA */
  nfa: nfa = null;
  /** character color map */
  cm: colormap = null;
  /** color of newline */
  nlcolor: color = 0;
  /** state in nfa holding word-char outarcs */
  wordchrs: state = null;
  /** subexpression tree */
  tree: subre_ = null;
  /** all tree nodes allocated */
  treechain: subre_ = null;
  /** any free tree nodes */
  treefree: subre_ = null;
  /** number of tree nodes, plus one */
  ntree: number = 0;
  /** interface cvec */
  cv: cvec = null;
  /** utility cvec */
  cv2: cvec = null;
  /** lookaround-constraint vector */
  lacons: subre_ = null;
  nlacons: number = 0;
  /** approx. space used for compilation */
  spaceused: number = 0;
  $copy(s: any): void { this.re = s.re; this.now = s.now; this.stop = s.stop; this.err = s.err; this.cflags = s.cflags; this.lasttype = s.lasttype; this.nexttype = s.nexttype; this.nextvalue = s.nextvalue; this.lexcon = s.lexcon; this.nsubexp = s.nsubexp; this.subs = s.subs; this.nsubs = s.nsubs; setArr(this.sub10, s.sub10, 10); this.nfa = s.nfa; this.cm = s.cm; this.nlcolor = s.nlcolor; this.wordchrs = s.wordchrs; this.tree = s.tree; this.treechain = s.treechain; this.treefree = s.treefree; this.ntree = s.ntree; this.cv = s.cv; this.cv2 = s.cv2; this.lacons = s.lacons; this.nlacons = s.nlacons; this.spaceused = s.spaceused; }
  $clear(): void { this.re = null; this.now = null; this.stop = null; this.err = 0; this.cflags = 0; this.lasttype = 0; this.nexttype = 0; this.nextvalue = 0; this.lexcon = 0; this.nsubexp = 0; this.subs = null; this.nsubs = 0; zeroArr(this.sub10, "ptr", 10, null); this.nfa = null; this.cm = null; this.nlcolor = 0; this.wordchrs = null; this.tree = null; this.treechain = null; this.treefree = null; this.ntree = 0; this.cv = null; this.cv2 = null; this.lacons = null; this.nlacons = 0; this.spaceused = 0; }
  static at(p: vars, i: number): vars { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 256;
  static $layout: Layout = [["re", 0, "ptr", 0], ["now", 8, "ptr", 0], ["stop", 16, "ptr", 0], ["err", 24, "i32", 0], ["cflags", 28, "i32", 0], ["lasttype", 32, "i32", 0], ["nexttype", 36, "i32", 0], ["nextvalue", 40, "u32", 0], ["lexcon", 44, "i32", 0], ["nsubexp", 48, "i32", 0], ["subs", 56, "ptr", 0], ["nsubs", 64, "un64", 0], ["sub10", 72, "ptr[]", 10], ["nfa", 152, "ptr", 0], ["cm", 160, "ptr", 0], ["nlcolor", 168, "i16", 0], ["wordchrs", 176, "ptr", 0], ["tree", 184, "ptr", 0], ["treechain", 192, "ptr", 0], ["treefree", 200, "ptr", 0], ["ntree", 208, "i32", 0], ["cv", 216, "ptr", 0], ["cv2", 224, "ptr", 0], ["lacons", 232, "ptr", 0], ["nlacons", 240, "i32", 0], ["spaceused", 248, "un64", 0]];
}

export let pg_regex_locale: pg_locale_struct = null;
export function set_pg_regex_locale(v: pg_locale_struct): pg_locale_struct { return (pg_regex_locale = v); }

export function pg_set_regex_collation(collation: Oid): void {
  let locale: pg_locale_struct = null;
  if (collation === 0) {
    throw ereport(21, 'regc_pg_locale.c', 45, 'pg_set_regex_collation')(errcode(34209924), errmsg("could not determine which collation to use for regular expression"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  locale = pg_newlocale_from_collation(collation);
  if (!locale.deterministic) {
    throw ereport(21, 'regc_pg_locale.c', 54, 'pg_set_regex_collation')(errcode(1088), errmsg("nondeterministic collations are not supported for regular expressions"));
  }
  pg_regex_locale = locale;
}

export function newnfa(v: vars, cm: colormap, parent: nfa): nfa {
  let nfa_: nfa = null;
  nfa_ = new nfa();
  if (nfa_ === null) {
    v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 12;
    return null;
  }
  nfa_.states = null;
  nfa_.slast = null;
  nfa_.freestates = null;
  nfa_.freearcs = null;
  nfa_.lastsb = null;
  nfa_.lastab = null;
  nfa_.lastsbused = 0;
  nfa_.lastabused = 0;
  nfa_.nstates = 0;
  nfa_.cm = cm;
  nfa_.v = v;
  nfa_.bos[0] = nfa_.bos[1] = COLORLESS;
  nfa_.eos[0] = nfa_.eos[1] = COLORLESS;
  nfa_.flags = 0;
  nfa_.minmatchall = nfa_.maxmatchall = -1;
  nfa_.parent = parent;
  nfa_.post = newfstate(nfa_, 64 /* '@' */);
  nfa_.pre = newfstate(nfa_, 62 /* '>' */);
  nfa_.init = newstate(nfa_);
  nfa_.final = newstate(nfa_);
  if (v.err !== 0) {
    freenfa(nfa_);
    return null;
  }
  rainbow(nfa_, nfa_.cm, PLAIN, COLORLESS, nfa_.pre, nfa_.init);
  newarc(nfa_, 94 /* '^' */, 1, nfa_.pre, nfa_.init);
  newarc(nfa_, 94 /* '^' */, 0, nfa_.pre, nfa_.init);
  rainbow(nfa_, nfa_.cm, PLAIN, COLORLESS, nfa_.final, nfa_.post);
  newarc(nfa_, 36 /* '$' */, 1, nfa_.final, nfa_.post);
  newarc(nfa_, 36 /* '$' */, 0, nfa_.final, nfa_.post);
  if (v.err !== 0) {
    freenfa(nfa_);
    return null;
  }
  return nfa_;
}

export function newcvec(nchrs: number, nranges: number): cvec {
  const nc: number = nchrs + nranges * 2;
  const n: number = cvec.$size + nc * 4;
  const cv: cvec = allocSome(cvec, n);
  if (cv === null) {
    return null;
  }
  cv.chrspace = nchrs;
  cv.chrs = arrAt(rawOf(cv).$add(cvec.$size), "u32");
  cv.ranges = subArr(cv.chrs, nchrs);
  cv.rangespace = nranges;
  return clearcvec(cv);
}

export function initcm(v: vars, cm: colormap): void {
  let cd: colordesc = null;
  cm.magic = CMMAGIC;
  cm.v = v;
  cm.ncds = NINLINECDS;
  cm.cd = firstOf(cm.cdspace);
  cm.max = 0;
  cm.free = 0;
  cd = cm.cd;
  cd.nschrs = 2048;
  cd.nuchrs = 1;
  cd.sub = NOSUB;
  cd.arcs = null;
  cd.firstchr = CHR_MIN;
  cd.flags = 0;
  cm.locolormap = numbers(Int16Array, 2048);
  if (cm.locolormap === null) {
    cm.v.nexttype = 101 /* 'e' */, cm.v.err = cm.v.err ? cm.v.err : 12;
    cm.cmranges = null;
    cm.hicolormap = null;
    return;
  }
  fillAs(cm.locolormap, "i16", WHITE, 4096);
  fillAs(cm.classbits, "i32", 0, 56);
  cm.numcmranges = 0;
  cm.cmranges = null;
  cm.maxarrayrows = 4;
  cm.hiarrayrows = 1;
  cm.hiarraycols = 1;
  cm.hicolormap = numbers(Int16Array, cm.maxarrayrows);
  if (cm.hicolormap === null) {
    cm.v.nexttype = 101 /* 'e' */, cm.v.err = cm.v.err ? cm.v.err : 12;
    return;
  }
  cm.hicolormap[0] = WHITE;
}

export const cnames: cname[] = structArray(cname, 96, [{ name: $("NUL"), code: 0 /* \x0 */ }, { name: $("SOH"), code: 1 /* \x1 */ }, { name: $("STX"), code: 2 /* \x2 */ }, { name: $("ETX"), code: 3 /* \x3 */ }, { name: $("EOT"), code: 4 /* \x4 */ }, { name: $("ENQ"), code: 5 /* \x5 */ }, { name: $("ACK"), code: 6 /* \x6 */ }, { name: $("BEL"), code: 7 /* \x7 */ }, { name: $("alert"), code: 7 /* \x7 */ }, { name: $("BS"), code: 8 /* \x8 */ }, { name: $("backspace"), code: 8 /* \x8 */ }, { name: $("HT"), code: 9 /* \x9 */ }, { name: $("tab"), code: 9 /* \x9 */ }, { name: $("LF"), code: 10 /* \xa */ }, { name: $("newline"), code: 10 /* \xa */ }, { name: $("VT"), code: 11 /* \xb */ }, { name: $("vertical-tab"), code: 11 /* \xb */ }, { name: $("FF"), code: 12 /* \xc */ }, { name: $("form-feed"), code: 12 /* \xc */ }, { name: $("CR"), code: 13 /* \xd */ }, { name: $("carriage-return"), code: 13 /* \xd */ }, { name: $("SO"), code: 14 /* \xe */ }, { name: $("SI"), code: 15 /* \xf */ }, { name: $("DLE"), code: 16 /* \x10 */ }, { name: $("DC1"), code: 17 /* \x11 */ }, { name: $("DC2"), code: 18 /* \x12 */ }, { name: $("DC3"), code: 19 /* \x13 */ }, { name: $("DC4"), code: 20 /* \x14 */ }, { name: $("NAK"), code: 21 /* \x15 */ }, { name: $("SYN"), code: 22 /* \x16 */ }, { name: $("ETB"), code: 23 /* \x17 */ }, { name: $("CAN"), code: 24 /* \x18 */ }, { name: $("EM"), code: 25 /* \x19 */ }, { name: $("SUB"), code: 26 /* \x1a */ }, { name: $("ESC"), code: 27 /* \x1b */ }, { name: $("IS4"), code: 28 /* \x1c */ }, { name: $("FS"), code: 28 /* \x1c */ }, { name: $("IS3"), code: 29 /* \x1d */ }, { name: $("GS"), code: 29 /* \x1d */ }, { name: $("IS2"), code: 30 /* \x1e */ }, { name: $("RS"), code: 30 /* \x1e */ }, { name: $("IS1"), code: 31 /* \x1f */ }, { name: $("US"), code: 31 /* \x1f */ }, { name: $("space"), code: 32 /* ' ' */ }, { name: $("exclamation-mark"), code: 33 /* '!' */ }, { name: $("quotation-mark"), code: 34 /* '"' */ }, { name: $("number-sign"), code: 35 /* '#' */ }, { name: $("dollar-sign"), code: 36 /* '$' */ }, { name: $("percent-sign"), code: 37 /* '%' */ }, { name: $("ampersand"), code: 38 /* '&' */ }, { name: $("apostrophe"), code: 39 /* ''' */ }, { name: $("left-parenthesis"), code: 40 /* '(' */ }, { name: $("right-parenthesis"), code: 41 /* ')' */ }, { name: $("asterisk"), code: 42 /* \x2a */ }, { name: $("plus-sign"), code: 43 /* '+' */ }, { name: $("comma"), code: 44 /* ',' */ }, { name: $("hyphen"), code: 45 /* '-' */ }, { name: $("hyphen-minus"), code: 45 /* '-' */ }, { name: $("period"), code: 46 /* '.' */ }, { name: $("full-stop"), code: 46 /* '.' */ }, { name: $("slash"), code: 47 /* \x2f */ }, { name: $("solidus"), code: 47 /* \x2f */ }, { name: $("zero"), code: 48 /* '0' */ }, { name: $("one"), code: 49 /* '1' */ }, { name: $("two"), code: 50 /* '2' */ }, { name: $("three"), code: 51 /* '3' */ }, { name: $("four"), code: 52 /* '4' */ }, { name: $("five"), code: 53 /* '5' */ }, { name: $("six"), code: 54 /* '6' */ }, { name: $("seven"), code: 55 /* '7' */ }, { name: $("eight"), code: 56 /* '8' */ }, { name: $("nine"), code: 57 /* '9' */ }, { name: $("colon"), code: 58 /* ':' */ }, { name: $("semicolon"), code: 59 /* ';' */ }, { name: $("less-than-sign"), code: 60 /* '<' */ }, { name: $("equals-sign"), code: 61 /* '=' */ }, { name: $("greater-than-sign"), code: 62 /* '>' */ }, { name: $("question-mark"), code: 63 /* '?' */ }, { name: $("commercial-at"), code: 64 /* '@' */ }, { name: $("left-square-bracket"), code: 91 /* '[' */ }, { name: $("backslash"), code: 92 /* '\' */ }, { name: $("reverse-solidus"), code: 92 /* '\' */ }, { name: $("right-square-bracket"), code: 93 /* ']' */ }, { name: $("circumflex"), code: 94 /* '^' */ }, { name: $("circumflex-accent"), code: 94 /* '^' */ }, { name: $("underscore"), code: 95 /* '_' */ }, { name: $("low-line"), code: 95 /* '_' */ }, { name: $("grave-accent"), code: 96 /* '`' */ }, { name: $("left-brace"), code: 123 /* '{' */ }, { name: $("left-curly-bracket"), code: 123 /* '{' */ }, { name: $("vertical-line"), code: 124 /* '|' */ }, { name: $("right-brace"), code: 125 /* '}' */ }, { name: $("right-curly-bracket"), code: 125 /* '}' */ }, { name: $("tilde"), code: 126 /* '~' */ }, { name: $("DEL"), code: 127 /* \x7f */ }, { name: null, code: 0 }]);

export function regc_wc_isdigit(c: pg_wchar): number {
  if (pg_regex_locale.ctype_is_c) {
    return +(c <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + c] & PG_ISDIGIT) !== 0);
  } else {
    return +pg_regex_locale.ctype.wc_isdigit(c, pg_regex_locale);
  }
}

export function clearcvec(cv: cvec): cvec {
  cv.nchrs = 0;
  cv.nranges = 0;
  cv.cclasscode = -1;
  return cv;
}

export function lexstart(v: vars): void {
  prefixes(v);
  {
    if (v.err !== 0) {
      return;
    }
  }
  if (v.cflags & REG_QUOTE) {
    v.lexcon = 3;
  } else if (v.cflags & REG_EXTENDED) {
    v.lexcon = 1;
  } else {
    v.lexcon = 2;
  }
  v.nexttype = EMPTY;
  next(v);
}

export function regc_wc_isalpha(c: pg_wchar): number {
  if (pg_regex_locale.ctype_is_c) {
    return +(c <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + c] & PG_ISALPHA) !== 0);
  } else {
    return +pg_regex_locale.ctype.wc_isalpha(c, pg_regex_locale);
  }
}

export function addchr(cv: cvec, c: chr): void {
  cv.chrs[cv.nchrs++] = c;
}

export function regc_wc_isalnum(c: pg_wchar): number {
  if (pg_regex_locale.ctype_is_c) {
    return +(c <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + c] & PG_ISALNUM) !== 0);
  } else {
    return +pg_regex_locale.ctype.wc_isalnum(c, pg_regex_locale);
  }
}

export function addrange(cv: cvec, from: chr, to: chr): void {
  cv.ranges[cv.nranges * 2] = from;
  cv.ranges[cv.nranges * 2 + 1] = to;
  cv.nranges++;
}

export function regc_wc_isword(c: pg_wchar): number {
  if (c === 95 /* '_' */) {
    return 1;
  }
  return regc_wc_isalnum(c);
}

export function prefixes(v: vars): void {
  if (v.cflags & REG_QUOTE) {
    return;
  }
  if (arrDiff(v.stop, 0, v.now, 0) >= 4 && (arrDiff(v.stop, 0, v.now, 0) >= 3 && v.now[0] === 42 /* \x2a */ && subArr(v.now, 1)[0] === 42 /* \x2a */ && subArr(v.now, 2)[0] === 42 /* \x2a */)) {
    switch (subArr(v.now, 3)[0]) {
      case 63 /* '?' */:
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 2;
        return;
        break;
      case 61 /* '=' */:
        v.re.re_info = or64(v.re.re_info, 128);
        v.cflags |= REG_QUOTE;
        v.cflags &= -228;
        v.now = subArr(v.now, 4);
        return;
        break;
      case 58 /* ':' */:
        v.re.re_info = or64(v.re.re_info, 128);
        v.cflags |= REG_ADVANCED;
        v.now = subArr(v.now, 4);
        break;
      default:
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 13;
        return;
        break;
    }
  }
  if ((v.cflags & REG_ADVANCED) !== REG_ADVANCED) {
    return;
  }
  if (arrDiff(v.stop, 0, v.now, 0) >= 3 && (arrDiff(v.stop, 0, v.now, 0) >= 2 && v.now[0] === 40 /* '(' */ && subArr(v.now, 1)[0] === 63 /* '?' */) && regc_wc_isalpha(subArr(v.now, 2)[0]) !== 0) {
    v.re.re_info = or64(v.re.re_info, 128);
    v.now = subArr(v.now, 2);
    for (; !(arrDiff(v.now, 0, v.stop, 0) >= 0) && regc_wc_isalpha(v.now[0]) !== 0; v.now = subArr(v.now, 1)) {
      switch (v.now[0]) {
        case 98 /* 'b' */:
          v.cflags &= -8;
          break;
        case 99 /* 'c' */:
          v.cflags &= ~REG_ICASE;
          break;
        case 101 /* 'e' */:
          v.cflags |= REG_EXTENDED;
          v.cflags &= -7;
          break;
        case 105 /* 'i' */:
          v.cflags |= REG_ICASE;
          break;
        case 109 /* 'm' */:
        case 110 /* 'n' */:
          v.cflags |= REG_NEWLINE;
          break;
        case 112 /* 'p' */:
          v.cflags |= REG_NLSTOP;
          v.cflags &= ~REG_NLANCH;
          break;
        case 113 /* 'q' */:
          v.cflags |= REG_QUOTE;
          v.cflags &= ~REG_ADVANCED;
          break;
        case 115 /* 's' */:
          v.cflags &= ~REG_NEWLINE;
          break;
        case 116 /* 't' */:
          v.cflags &= ~REG_EXPANDED;
          break;
        case 119 /* 'w' */:
          v.cflags &= ~REG_NLSTOP;
          v.cflags |= REG_NLANCH;
          break;
        case 120 /* 'x' */:
          v.cflags |= REG_EXPANDED;
          break;
        default:
          v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 18;
          return;
      }
    }
    if (!(!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 41 /* ')' */)) {
      v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 18;
      return;
    }
    v.now = subArr(v.now, 1);
    if (v.cflags & REG_QUOTE) {
      v.cflags &= -225;
    }
  }
}

export function freecm(cm: colormap): void {
  cm.magic = 0;
  if (cm.cd !== firstOf(cm.cdspace)) {
    pfree(cm.cd);
  }
  if (cm.locolormap !== null) {
    pfree(typed(cm.locolormap, "i16"));
  }
  if (cm.cmranges !== null) {
    pfree(cm.cmranges);
  }
  if (cm.hicolormap !== null) {
    pfree(typed(cm.hicolormap, "i16"));
  }
}

export function regc_wc_isupper(c: pg_wchar): number {
  if (pg_regex_locale.ctype_is_c) {
    return +(c <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + c] & PG_ISUPPER) !== 0);
  } else {
    return +pg_regex_locale.ctype.wc_isupper(c, pg_regex_locale);
  }
}

export function freenfa(nfa_: nfa): void {
  let sb: statebatch = null;
  let sbnext: statebatch = null;
  let ab: arcbatch = null;
  let abnext: arcbatch = null;
  for (sb = nfa_.lastsb; sb !== null; sb = sbnext) {
    sbnext = sb.next;
    nfa_.v.spaceused -= sb.nstates * state.$size + 16 /* s */;
    pfree(sb);
  }
  nfa_.lastsb = null;
  for (ab = nfa_.lastab; ab !== null; ab = abnext) {
    abnext = ab.next;
    nfa_.v.spaceused -= ab.narcs * arc.$size + 16 /* a */;
    pfree(ab);
  }
  nfa_.lastab = null;
  nfa_.nstates = -1;
  pfree(nfa_);
}

export function getcvec(v: vars, nchrs: number, nranges: number): cvec {
  if (v.cv !== null && nchrs <= v.cv.chrspace && nranges <= v.cv.rangespace) {
    return clearcvec(v.cv);
  }
  if (v.cv !== null) {
    freecvec(v.cv);
  }
  v.cv = newcvec(nchrs, nranges);
  if (v.cv === null) {
    v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 12;
  }
  return v.cv;
}

export function regc_wc_islower(c: pg_wchar): number {
  if (pg_regex_locale.ctype_is_c) {
    return +(c <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + c] & PG_ISLOWER) !== 0);
  } else {
    return +pg_regex_locale.ctype.wc_islower(c, pg_regex_locale);
  }
}

export function pg_reg_getcolor(cm: colormap, c: chr): color {
  let rownum: number = 0;
  let colnum: number = 0;
  let low: number = 0;
  let high: number = 0;
  rownum = 0;
  low = 0;
  high = cm.numcmranges;
  while (low < high) {
    const middle: number = low + Math.trunc((high - low) / 2);
    const cmr: colormaprange = colormaprange.at(cm.cmranges, middle);
    if (c < cmr.cmin) {
      high = middle;
    } else if (c > cmr.cmax) {
      low = middle + 1;
    } else {
      rownum = cmr.rownum;
      break;
    }
  }
  if (cm.hiarraycols > 1) {
    colnum = cclass_column_index(cm, c);
    return cm.hicolormap[rownum * cm.hiarraycols + colnum];
  } else {
    return cm.hicolormap[rownum];
  }
}

export function regc_wc_isgraph(c: pg_wchar): number {
  if (pg_regex_locale.ctype_is_c) {
    return +(c <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + c] & PG_ISGRAPH) !== 0);
  } else {
    return +pg_regex_locale.ctype.wc_isgraph(c, pg_regex_locale);
  }
}

export function regc_wc_isprint(c: pg_wchar): number {
  if (pg_regex_locale.ctype_is_c) {
    return +(c <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + c] & PG_ISPRINT) !== 0);
  } else {
    return +pg_regex_locale.ctype.wc_isprint(c, pg_regex_locale);
  }
}

export function newstate(nfa_: nfa): state {
  let s: state = null;
  CHECK_FOR_INTERRUPTS();
  if (nfa_.freestates !== null) {
    s = nfa_.freestates;
    nfa_.freestates = s.next;
  } else if (nfa_.lastsb !== null && nfa_.lastsbused < nfa_.lastsb.nstates) {
    s = nfa_.lastsb.s[nfa_.lastsbused++];
  } else {
    let newSb: statebatch = null;
    let nstates: number = 0;
    if (nfa_.v.spaceused >= REG_MAX_COMPILE_SPACE) {
      nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 19;
      return null;
    }
    nstates = nfa_.lastsb !== null ? nfa_.lastsb.nstates * 2 : FIRSTSBSIZE;
    if (nstates > MAXSBSIZE) {
      nstates = MAXSBSIZE;
    }
    newSb = allocOf(statebatch, nstates * state.$size + 16 /* s */);
    if (newSb === null) {
      nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 12;
      return null;
    }
    nfa_.v.spaceused += nstates * state.$size + 16 /* s */;
    newSb.nstates = nstates;
    newSb.next = nfa_.lastsb;
    nfa_.lastsb = newSb;
    nfa_.lastsbused = 1;
    s = newSb.s[0];
  }
  s.no = nfa_.nstates++;
  s.flag = 0;
  if (nfa_.states === null) {
    nfa_.states = s;
  }
  s.nins = 0;
  s.ins = null;
  s.nouts = 0;
  s.outs = null;
  s.tmp = null;
  s.next = null;
  if (nfa_.slast !== null) {
    nfa_.slast.next = s;
  }
  s.prev = nfa_.slast;
  nfa_.slast = s;
  return s;
}

export function freecvec(cv: cvec): void {
  pfree(cv);
}

export function regc_wc_ispunct(c: pg_wchar): number {
  if (pg_regex_locale.ctype_is_c) {
    return +(c <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + c] & PG_ISPUNCT) !== 0);
  } else {
    return +pg_regex_locale.ctype.wc_ispunct(c, pg_regex_locale);
  }
}

export function regc_wc_isspace(c: pg_wchar): number {
  if (pg_regex_locale.ctype_is_c) {
    return +(c <= 127 && (pg_char_properties.$m.u8[pg_char_properties.$o + c] & PG_ISSPACE) !== 0);
  } else {
    return +pg_regex_locale.ctype.wc_isspace(c, pg_regex_locale);
  }
}

export function regc_wc_toupper(c: pg_wchar): pg_wchar {
  if (pg_regex_locale.ctype_is_c) {
    if (c <= 127) {
      return pg_ascii_toupper(c & 0xff);
    }
    return c;
  } else {
    return pg_regex_locale.ctype.wc_toupper(c, pg_regex_locale);
  }
}

export function maxcolor(cm: colormap): color {
  if (cm.v.err !== 0) {
    return COLORLESS;
  }
  return toInt16(cm.max);
}

export function regc_wc_tolower(c: pg_wchar): pg_wchar {
  if (pg_regex_locale.ctype_is_c) {
    if (c <= 127) {
      return pg_ascii_tolower(c & 0xff);
    }
    return c;
  } else {
    return pg_regex_locale.ctype.wc_tolower(c, pg_regex_locale);
  }
}

export function newcolor(cm: colormap): color {
  let cd: colordesc = null;
  let n: number = 0;
  if (cm.v.err !== 0) {
    return COLORLESS;
  }
  if (cm.free !== 0) {
    cd = colordesc.at(cm.cd, cm.free);
    cm.free = cd.sub;
  } else if (cm.max < cm.ncds - 1) {
    cm.max++;
    cd = colordesc.at(cm.cd, cm.max);
  } else {
    let newCd: colordesc = null;
    if (cm.max === MAX_COLOR) {
      cm.v.nexttype = 101 /* 'e' */, cm.v.err = cm.v.err ? cm.v.err : 20;
      return COLORLESS;
    }
    n = cm.ncds * 2;
    if (n > MAX_COLOR + 1) {
      n = MAX_COLOR + 1;
    }
    if (cm.cd === firstOf(cm.cdspace)) {
      newCd = allocObjs(colordesc, n);
      if (newCd !== null) {
        copyAs(newCd, "obj", firstOf(cm.cdspace), "obj", cm.ncds * colordesc.$size);
      }
    } else {
      newCd = reallocOf(cm.cd, colordesc, n * colordesc.$size);
    }
    if (newCd === null) {
      cm.v.nexttype = 101 /* 'e' */, cm.v.err = cm.v.err ? cm.v.err : 12;
      return COLORLESS;
    }
    cm.cd = newCd;
    cm.ncds = n;
    cm.max++;
    cd = colordesc.at(cm.cd, cm.max);
  }
  cd.nschrs = 0;
  cd.nuchrs = 0;
  cd.sub = NOSUB;
  cd.arcs = null;
  cd.firstchr = CHR_MIN;
  cd.flags = 0;
  return toInt16(indexOf(cd) - indexOf(cm.cd));
}

export function next(v: vars): number {
  let c: chr = 0;
  next_restart$again: for (;;) {
    if (v.err !== 0) {
      return 0;
    }
    v.lasttype = v.nexttype;
    if (v.nexttype === EMPTY && (v.cflags & REG_BOSONLY) !== 0) {
      return (v.nexttype = 65 /* 'A' */, v.nextvalue = 0, 1);
    }
    if (v.cflags & REG_EXPANDED) {
      switch (v.lexcon) {
        case L_ERE:
        case L_BRE:
        case L_EBND:
        case L_BBND:
          skip(v);
          break;
      }
    }
    if (arrDiff(v.now, 0, v.stop, 0) >= 0) {
      switch (v.lexcon) {
        case L_ERE:
        case L_BRE:
        case L_Q:
          return (v.nexttype = 101 /* 'e' */, 1);
          break;
        case L_EBND:
        case L_BBND:
          return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 9, 0);
          break;
        case L_BRACK:
        case L_CEL:
        case L_ECL:
        case L_CCL:
          return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 7, 0);
          break;
      }
    }
    c = (v.now = subArr(v.now, 1), subArr(v.now, -1))[0];
    switch (v.lexcon) {
      case L_BRE:
        return brenext(v, c);
        break;
      case L_ERE:
        break;
      case L_Q:
        return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
        break;
      case L_BBND:
      case L_EBND:
        switch (c) {
          case 48 /* '0' */:
          case 49 /* '1' */:
          case 50 /* '2' */:
          case 51 /* '3' */:
          case 52 /* '4' */:
          case 53 /* '5' */:
          case 54 /* '6' */:
          case 55 /* '7' */:
          case 56 /* '8' */:
          case 57 /* '9' */:
            return (v.nexttype = 100 /* 'd' */, v.nextvalue = (c - 48 /* '0' */) >>> 0, 1);
            break;
          case 44 /* ',' */:
            return (v.nexttype = 44 /* ',' */, 1);
            break;
          case 125 /* '}' */:
            if (v.lexcon === 4) {
              v.lexcon = 1;
              if ((v.cflags & REG_ADVF) !== 0 && (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 63 /* '?' */)) {
                v.now = subArr(v.now, 1);
                v.re.re_info = or64(v.re.re_info, 128);
                return (v.nexttype = 125 /* '}' */, v.nextvalue = 0, 1);
              }
              return (v.nexttype = 125 /* '}' */, v.nextvalue = 1, 1);
            } else {
              return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 10, 0);
            }
            break;
          case 92 /* '\' */:
            if (v.lexcon === 5 && (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 125 /* '}' */)) {
              v.now = subArr(v.now, 1);
              v.lexcon = 2;
              return (v.nexttype = 125 /* '}' */, v.nextvalue = 1, 1);
            } else {
              return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 10, 0);
            }
            break;
          default:
            return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 10, 0);
            break;
        }
        break;
      case L_BRACK:
        switch (c) {
          case 93 /* ']' */:
            if (v.lasttype === 91 /* '[' */) {
              return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
            } else {
              v.lexcon = v.cflags & 1 ? 1 : 2;
              return (v.nexttype = 93 /* ']' */, 1);
            }
            break;
          case 92 /* '\' */:
            v.re.re_info = or64(v.re.re_info, 64);
            if ((v.cflags & REG_ADVF) === 0) {
              return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
            }
            v.re.re_info = or64(v.re.re_info, 128);
            if (arrDiff(v.now, 0, v.stop, 0) >= 0) {
              return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5, 0);
            }
            if (lexescape(v) === 0) {
              return 0;
            }
            switch (v.nexttype as number) {
              case PLAIN:
              case CCLASSS:
              case CCLASSC:
                return 1;
                break;
            }
            return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5, 0);
            break;
          case 45 /* '-' */:
            if (v.lasttype === 91 /* '[' */ || !(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 93 /* ']' */) {
              return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
            } else {
              return (v.nexttype = 82 /* 'R' */, v.nextvalue = c, 1);
            }
            break;
          case 91 /* '[' */:
            if (arrDiff(v.now, 0, v.stop, 0) >= 0) {
              return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 7, 0);
            }
            switch ((v.now = subArr(v.now, 1), subArr(v.now, -1))[0]) {
              case 46 /* '.' */:
                v.lexcon = 7;
                return (v.nexttype = 73 /* 'I' */, 1);
                break;
              case 61 /* '=' */:
                v.lexcon = 8;
                v.re.re_info = or64(v.re.re_info, 1024);
                return (v.nexttype = 69 /* 'E' */, 1);
                break;
              case 58 /* ':' */:
                v.lexcon = 9;
                v.re.re_info = or64(v.re.re_info, 1024);
                return (v.nexttype = 67 /* 'C' */, 1);
                break;
              default:
                v.now = subArr(v.now, -1);
                return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
                break;
            }
            break;
          default:
            return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
            break;
        }
        break;
      case L_CEL:
        if (c === 46 /* '.' */ && (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 93 /* ']' */)) {
          v.now = subArr(v.now, 1);
          v.lexcon = 6;
          return (v.nexttype = 88 /* 'X' */, v.nextvalue = 46 /* '.' */, 1);
        } else {
          return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
        }
        break;
      case L_ECL:
        if (c === 61 /* '=' */ && (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 93 /* ']' */)) {
          v.now = subArr(v.now, 1);
          v.lexcon = 6;
          return (v.nexttype = 88 /* 'X' */, v.nextvalue = 61 /* '=' */, 1);
        } else {
          return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
        }
        break;
      case L_CCL:
        if (c === 58 /* ':' */ && (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 93 /* ']' */)) {
          v.now = subArr(v.now, 1);
          v.lexcon = 6;
          return (v.nexttype = 88 /* 'X' */, v.nextvalue = 58 /* ':' */, 1);
        } else {
          return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
        }
        break;
      default:
        break;
    }
    switch (c) {
      case 124 /* '|' */:
        return (v.nexttype = 124 /* '|' */, 1);
        break;
      case 42 /* \x2a */:
        if ((v.cflags & REG_ADVF) !== 0 && (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 63 /* '?' */)) {
          v.now = subArr(v.now, 1);
          v.re.re_info = or64(v.re.re_info, 128);
          return (v.nexttype = 42 /* \x2a */, v.nextvalue = 0, 1);
        }
        return (v.nexttype = 42 /* \x2a */, v.nextvalue = 1, 1);
        break;
      case 43 /* '+' */:
        if ((v.cflags & REG_ADVF) !== 0 && (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 63 /* '?' */)) {
          v.now = subArr(v.now, 1);
          v.re.re_info = or64(v.re.re_info, 128);
          return (v.nexttype = 43 /* '+' */, v.nextvalue = 0, 1);
        }
        return (v.nexttype = 43 /* '+' */, v.nextvalue = 1, 1);
        break;
      case 63 /* '?' */:
        if ((v.cflags & REG_ADVF) !== 0 && (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 63 /* '?' */)) {
          v.now = subArr(v.now, 1);
          v.re.re_info = or64(v.re.re_info, 128);
          return (v.nexttype = 63 /* '?' */, v.nextvalue = 0, 1);
        }
        return (v.nexttype = 63 /* '?' */, v.nextvalue = 1, 1);
        break;
      case 123 /* '{' */:
        if (v.cflags & REG_EXPANDED) {
          skip(v);
        }
        if (arrDiff(v.now, 0, v.stop, 0) >= 0 || regc_wc_isdigit(v.now[0]) === 0) {
          v.re.re_info = or64(v.re.re_info, 8);
          v.re.re_info = or64(v.re.re_info, 256);
          return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
        } else {
          v.re.re_info = or64(v.re.re_info, 4);
          v.lexcon = 4;
          return (v.nexttype = 123 /* '{' */, 1);
        }
        break;
      case 40 /* '(' */:
        if ((v.cflags & REG_ADVF) !== 0 && (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 63 /* '?' */)) {
          v.re.re_info = or64(v.re.re_info, 128);
          v.now = subArr(v.now, 1);
          if (arrDiff(v.now, 0, v.stop, 0) >= 0) {
            return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 13, 0);
          }
          switch ((v.now = subArr(v.now, 1), subArr(v.now, -1))[0]) {
            case 58 /* ':' */:
              return (v.nexttype = 40 /* '(' */, v.nextvalue = 0, 1);
              break;
            case 35 /* '#' */:
              while (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] !== 41 /* ')' */) {
                v.now = subArr(v.now, 1);
              }
              if (!(arrDiff(v.now, 0, v.stop, 0) >= 0)) {
                v.now = subArr(v.now, 1);
              }
              continue next_restart$again;
            case 61 /* '=' */:
              v.re.re_info = or64(v.re.re_info, 2);
              return (v.nexttype = 76 /* 'L' */, v.nextvalue = 3, 1);
              break;
            case 33 /* '!' */:
              v.re.re_info = or64(v.re.re_info, 2);
              return (v.nexttype = 76 /* 'L' */, v.nextvalue = 2, 1);
              break;
            case 60 /* '<' */:
              if (arrDiff(v.now, 0, v.stop, 0) >= 0) {
                return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 13, 0);
              }
              switch ((v.now = subArr(v.now, 1), subArr(v.now, -1))[0]) {
                case 61 /* '=' */:
                  v.re.re_info = or64(v.re.re_info, 2);
                  return (v.nexttype = 76 /* 'L' */, v.nextvalue = 1, 1);
                  break;
                case 33 /* '!' */:
                  v.re.re_info = or64(v.re.re_info, 2);
                  return (v.nexttype = 76 /* 'L' */, v.nextvalue = 0, 1);
                  break;
                default:
                  return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 13, 0);
                  break;
              }
              break;
            default:
              return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 13, 0);
              break;
          }
        }
        return (v.nexttype = 40 /* '(' */, v.nextvalue = 1, 1);
        break;
      case 41 /* ')' */:
        if (v.lasttype === 40 /* '(' */) {
          v.re.re_info = or64(v.re.re_info, 256);
        }
        return (v.nexttype = 41 /* ')' */, v.nextvalue = c, 1);
        break;
      case 91 /* '[' */:
        if (arrDiff(v.stop, 0, v.now, 0) >= 6 && v.now[0] === 91 /* '[' */ && subArr(v.now, 1)[0] === 58 /* ':' */ && (subArr(v.now, 2)[0] === 60 /* '<' */ || subArr(v.now, 2)[0] === 62 /* '>' */) && subArr(v.now, 3)[0] === 58 /* ':' */ && subArr(v.now, 4)[0] === 93 /* ']' */ && subArr(v.now, 5)[0] === 93 /* ']' */) {
          c = subArr(v.now, 2)[0];
          v.now = subArr(v.now, 6);
          v.re.re_info = or64(v.re.re_info, 128);
          return (v.nexttype = c === 60 /* '<' */ ? 60 /* '<' */ : 62 /* '>' */, 1);
        }
        v.lexcon = 6;
        if (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 94 /* '^' */) {
          v.now = subArr(v.now, 1);
          return (v.nexttype = 91 /* '[' */, v.nextvalue = 0, 1);
        }
        return (v.nexttype = 91 /* '[' */, v.nextvalue = 1, 1);
        break;
      case 46 /* '.' */:
        return (v.nexttype = 46 /* '.' */, 1);
        break;
      case 94 /* '^' */:
        return (v.nexttype = 94 /* '^' */, 1);
        break;
      case 36 /* '$' */:
        return (v.nexttype = 36 /* '$' */, 1);
        break;
      case 92 /* '\' */:
        if (arrDiff(v.now, 0, v.stop, 0) >= 0) {
          return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5, 0);
        }
        break;
      default:
        return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
        break;
    }
    if ((v.cflags & REG_ADVF) === 0) {
      if (regc_wc_isalnum(v.now[0])) {
        v.re.re_info = or64(v.re.re_info, 16);
        v.re.re_info = or64(v.re.re_info, 256);
      }
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = (v.now = subArr(v.now, 1), subArr(v.now, -1))[0], 1);
    }
    return lexescape(v);
  }
}

export function newfstate(nfa_: nfa, flag: number): state {
  let s: state = null;
  s = newstate(nfa_);
  if (s !== null) {
    s.flag = toInt8(flag);
  }
  return s;
}

export let pg_ctype_cache_list: pg_ctype_cache = null;
export function set_pg_ctype_cache_list(v: pg_ctype_cache): pg_ctype_cache { return (pg_ctype_cache_list = v); }

export function store_match(pcc: pg_ctype_cache, chr1: pg_wchar, nchrs: number): boolean {
  let newchrs: Arr<chr> = null;
  if (nchrs > 1) {
    if (pcc.cv.nranges >= pcc.cv.rangespace) {
      pcc.cv.rangespace = pcc.cv.rangespace * 2;
      newchrs = reallocArr(pcc.cv.ranges, "u32", pcc.cv.rangespace * 4 * 2);
      if (newchrs === null) {
        return false;
      }
      pcc.cv.ranges = newchrs;
    }
    pcc.cv.ranges[pcc.cv.nranges * 2] = chr1;
    pcc.cv.ranges[pcc.cv.nranges * 2 + 1] = (((chr1 + (nchrs >>> 0)) >>> 0) - 1) >>> 0;
    pcc.cv.nranges++;
  } else {
    if (pcc.cv.nchrs >= pcc.cv.chrspace) {
      pcc.cv.chrspace = pcc.cv.chrspace * 2;
      newchrs = reallocArr(pcc.cv.chrs, "u32", pcc.cv.chrspace * 4);
      if (newchrs === null) {
        return false;
      }
      pcc.cv.chrs = newchrs;
    }
    pcc.cv.chrs[pcc.cv.nchrs++] = chr1;
  }
  return true;
}

export function dropstate(nfa_: nfa, s: state): void {
  let a: arc = null;
  while ((a = s.ins) !== null) {
    freearc(nfa_, a);
  }
  while ((a = s.outs) !== null) {
    freearc(nfa_, a);
  }
  freestate(nfa_, s);
}

export function freestate(nfa_: nfa, s: state): void {
  s.no = FREESTATE;
  s.flag = 0;
  if (s.next !== null) {
    s.next.prev = s.prev;
  } else {
    nfa_.slast = s.prev;
  }
  if (s.prev !== null) {
    s.prev.next = s.next;
  } else {
    nfa_.states = s.next;
  }
  s.prev = null;
  s.next = nfa_.freestates;
  nfa_.freestates = s;
}

export function freecolor(cm: colormap, co: color): void {
  const cd: colordesc = colordesc.at(cm.cd, co);
  let pco: color = 0;
  let nco: color = 0;
  if (co === WHITE) {
    return;
  }
  cd.flags = FREECOL;
  if (co === cm.max) {
    while (cm.max > WHITE && (colordesc.at(cm.cd, cm.max).flags & 1) !== 0) {
      cm.max--;
    }
    while (cm.free > cm.max) {
      cm.free = colordesc.at(cm.cd, cm.free).sub;
    }
    if (cm.free > 0) {
      pco = cm.free;
      nco = colordesc.at(cm.cd, pco).sub;
      while (nco > 0) {
        if (nco > cm.max) {
          nco = colordesc.at(cm.cd, nco).sub;
          colordesc.at(cm.cd, pco).sub = nco;
        } else {
          pco = nco;
          nco = colordesc.at(cm.cd, pco).sub;
        }
      }
    }
  } else {
    cd.sub = cm.free;
    cm.free = toInt16(indexOf(cd) - indexOf(cm.cd));
  }
}

export function regc_ctype_get_cache(probefunc: (a0: pg_wchar) => number, cclasscode: number): cvec {
  let pcc: pg_ctype_cache = null;
  let max_chr: pg_wchar = 0;
  let cur_chr: pg_wchar = 0;
  let nmatches: number = 0;
  let newchrs: Arr<chr> = null;
  out_of_memory: {
    for (pcc = pg_ctype_cache_list; pcc !== null; pcc = pcc.next) {
      if (pcc.probefunc === probefunc && pcc.locale === pg_regex_locale) {
        return pcc.cv;
      }
    }
    pcc = new pg_ctype_cache();
    if (pcc === null) {
      return null;
    }
    pcc.probefunc = probefunc;
    pcc.locale = pg_regex_locale;
    pcc.cv.nchrs = 0;
    pcc.cv.chrspace = 128;
    pcc.cv.chrs = numbers(Uint32Array, pcc.cv.chrspace);
    pcc.cv.nranges = 0;
    pcc.cv.rangespace = 64;
    pcc.cv.ranges = allocArr("u32", pcc.cv.rangespace * 4 * 2);
    if (pcc.cv.chrs === null || pcc.cv.ranges === null) {
      break out_of_memory;
    }
    pcc.cv.cclasscode = cclasscode;
    if (pg_regex_locale.ctype_is_c) {
      max_chr = 127;
      pcc.cv.cclasscode = -1;
    } else if (GetDatabaseEncoding() === PG_UTF8) {
      max_chr = MAX_SIMPLE_CHR;
    } else {
      max_chr = UCHAR_MAX;
      pcc.cv.cclasscode = -1;
    }
    nmatches = 0;
    for (cur_chr = 0; cur_chr <= max_chr; cur_chr++) {
      if (probefunc(cur_chr)) {
        nmatches++;
      } else if (nmatches > 0) {
        if (!store_match(pcc, (cur_chr - (nmatches >>> 0)) >>> 0, nmatches)) {
          break out_of_memory;
        }
        nmatches = 0;
      }
    }
    if (nmatches > 0) {
      if (!store_match(pcc, (cur_chr - (nmatches >>> 0)) >>> 0, nmatches)) {
        break out_of_memory;
      }
    }
    if (pcc.cv.nchrs === 0) {
      free(typed(pcc.cv.chrs, "u32"));
      pcc.cv.chrs = null;
      pcc.cv.chrspace = 0;
    } else if (pcc.cv.nchrs < pcc.cv.chrspace) {
      newchrs = reallocArr(pcc.cv.chrs, "u32", pcc.cv.nchrs * 4);
      if (newchrs === null) {
        break out_of_memory;
      }
      pcc.cv.chrs = newchrs;
      pcc.cv.chrspace = pcc.cv.nchrs;
    }
    if (pcc.cv.nranges === 0) {
      free(typed(pcc.cv.ranges, "u32"));
      pcc.cv.ranges = null;
      pcc.cv.rangespace = 0;
    } else if (pcc.cv.nranges < pcc.cv.rangespace) {
      newchrs = reallocArr(pcc.cv.ranges, "u32", pcc.cv.nranges * 4 * 2);
      if (newchrs === null) {
        break out_of_memory;
      }
      pcc.cv.ranges = newchrs;
      pcc.cv.rangespace = pcc.cv.nranges;
    }
    pcc.next = pg_ctype_cache_list;
    pg_ctype_cache_list = pcc;
    return pcc.cv;
  }
  free(typed(pcc.cv.chrs, "u32"));
  free(typed(pcc.cv.ranges, "u32"));
  free(pcc);
  return null;
}

export function newarc(nfa_: nfa, t: number, co: color, from: state, to: state): void {
  let a: arc = null;
  CHECK_FOR_INTERRUPTS();
  if (from.nouts <= to.nins) {
    for (a = from.outs; a !== null; a = a.outchain) {
      if (a.to === to && a.co === co && a.type === t) {
        return;
      }
    }
  } else {
    for (a = to.ins; a !== null; a = a.inchain) {
      if (a.from === from && a.co === co && a.type === t) {
        return;
      }
    }
  }
  createarc(nfa_, t, co, from, to);
}

export function pseudocolor(cm: colormap): color {
  let co: color = 0;
  let cd: colordesc = null;
  co = newcolor(cm);
  if (cm.v.err !== 0) {
    return COLORLESS;
  }
  cd = colordesc.at(cm.cd, co);
  cd.nschrs = 0;
  cd.nuchrs = 1;
  cd.sub = NOSUB;
  cd.arcs = null;
  cd.firstchr = CHR_MIN;
  cd.flags = PSEUDO;
  return co;
}

export function createarc(nfa_: nfa, t: number, co: color, from: state, to: state): void {
  let a: arc = null;
  a = allocarc(nfa_);
  if (nfa_.v.err !== 0) {
    return;
  }
  a.type = t;
  a.co = co;
  a.to = to;
  a.from = from;
  a.inchain = to.ins;
  a.inchainRev = null;
  if (to.ins) {
    to.ins.inchainRev = a;
  }
  to.ins = a;
  a.outchain = from.outs;
  a.outchainRev = null;
  if (from.outs) {
    from.outs.outchainRev = a;
  }
  from.outs = a;
  from.nouts++;
  to.nins++;
  if (a.co >= 0 && (a.type === 112 /* 'p' */ || a.type === 97 /* 'a' */ || a.type === 114 /* 'r' */) && nfa_.parent === null) {
    colorchain(nfa_.cm, a);
  }
}

export function subcolor(cm: colormap, c: chr): color {
  let co: color = 0;
  let sco: color = 0;
  co = cm.locolormap[(c - CHR_MIN) >>> 0];
  sco = newsub(cm, co);
  if (cm.v.err !== 0) {
    return COLORLESS;
  }
  if (co === sco) {
    return co;
  }
  colordesc.at(cm.cd, co).nschrs--;
  if (colordesc.at(cm.cd, sco).nschrs === 0) {
    colordesc.at(cm.cd, sco).firstchr = c;
  }
  colordesc.at(cm.cd, sco).nschrs++;
  cm.locolormap[(c - CHR_MIN) >>> 0] = sco;
  return sco;
}

export const classNames: Arr<Ptr> = [$("alnum"), $("alpha"), $("ascii"), $("blank"), $("cntrl"), $("digit"), $("graph"), $("lower"), $("print"), $("punct"), $("space"), $("upper"), $("xdigit"), $("word"), null];

export function subcolorhi(cm: colormap, pco: Arr<color>): color {
  let co: color = 0;
  let sco: color = 0;
  co = pco[0];
  sco = newsub(cm, co);
  if (cm.v.err !== 0) {
    return COLORLESS;
  }
  if (co === sco) {
    return co;
  }
  colordesc.at(cm.cd, co).nuchrs--;
  colordesc.at(cm.cd, sco).nuchrs++;
  pco[0] = sco;
  return sco;
}

export function allocarc(nfa_: nfa): arc {
  let a: arc = null;
  if (nfa_.freearcs !== null) {
    a = nfa_.freearcs;
    nfa_.freearcs = a.outchain;
  } else if (nfa_.lastab !== null && nfa_.lastabused < nfa_.lastab.narcs) {
    a = nfa_.lastab.a[nfa_.lastabused++];
  } else {
    let newAb: arcbatch = null;
    let narcs: number = 0;
    if (nfa_.v.spaceused >= REG_MAX_COMPILE_SPACE) {
      nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 19;
      return null;
    }
    narcs = nfa_.lastab !== null ? nfa_.lastab.narcs * 2 : FIRSTABSIZE;
    if (narcs > MAXABSIZE) {
      narcs = MAXABSIZE;
    }
    newAb = allocOf(arcbatch, narcs * arc.$size + 16 /* a */);
    if (newAb === null) {
      nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 12;
      return null;
    }
    nfa_.v.spaceused += narcs * arc.$size + 16 /* a */;
    newAb.narcs = narcs;
    newAb.next = nfa_.lastab;
    nfa_.lastab = newAb;
    nfa_.lastabused = 1;
    a = newAb.a[0];
  }
  return a;
}

export function element(v: vars, startp: Arr<chr>, endp: Arr<chr>): chr {
  let cn: cname = null;
  let len: number = 0;
  len = arrDiff(endp, 0, startp, 0);
  if (len === 1) {
    return startp[0];
  }
  v.re.re_info = or64(v.re.re_info, 1024);
  for (cn = firstOf(cnames); cn.name !== null; cn = cname.at(cn, 1)) {
    if (strlen(cn.name) === len && pg_char_and_wchar_strncmp(cn.name, startp, len) === 0) {
      break;
    }
  }
  if (cn.name !== null) {
    return cn.code & 0xff;
  }
  v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 3;
  return 0;
}

export function newsub(cm: colormap, co: color): color {
  let sco: color = 0;
  sco = colordesc.at(cm.cd, co).sub;
  if (sco === NOSUB) {
    if (colordesc.at(cm.cd, co).nschrs + colordesc.at(cm.cd, co).nuchrs === 1) {
      return co;
    }
    sco = newcolor(cm);
    if (sco === COLORLESS) {
      return COLORLESS;
    }
    colordesc.at(cm.cd, co).sub = sco;
    colordesc.at(cm.cd, sco).sub = sco;
  }
  return sco;
}

export function range(v: vars, a: chr, b: chr, cases: number): cvec {
  let nchrs: number = 0;
  let cv: cvec = null;
  let c: chr = 0;
  let cc: chr = 0;
  if (a !== b && before(a, b) === 0) {
    v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 11;
    return null;
  }
  if (cases === 0) {
    cv = getcvec(v, 0, 1);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    addrange(cv, a, b);
    return cv;
  }
  nchrs = (((b - a) >>> 0) + 1) >>> 0 | 0;
  if (nchrs <= 0 || nchrs > 100000) {
    nchrs = 100000;
  }
  cv = getcvec(v, nchrs, 1);
  {
    if (v.err !== 0) {
      return null;
    }
  }
  addrange(cv, a, b);
  for (c = a; c <= b; c++) {
    cc = regc_wc_tolower(c);
    if (cc !== c && (before(cc, a) !== 0 || before(b, cc) !== 0)) {
      if (cv.nchrs >= cv.chrspace) {
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 19;
        return null;
      }
      addchr(cv, cc);
    }
    cc = regc_wc_toupper(c);
    if (cc !== c && (before(cc, a) !== 0 || before(b, cc) !== 0)) {
      if (cv.nchrs >= cv.chrspace) {
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 19;
        return null;
      }
      addchr(cv, cc);
    }
    CHECK_FOR_INTERRUPTS();
  }
  return cv;
}

export function freearc(nfa_: nfa, victim: arc): void {
  const from: state = victim.from;
  const to: state = victim.to;
  let predecessor: arc = null;
  if (victim.co >= 0 && (victim.type === 112 /* 'p' */ || victim.type === 97 /* 'a' */ || victim.type === 114 /* 'r' */) && nfa_.parent === null) {
    uncolorchain(nfa_.cm, victim);
  }
  predecessor = victim.outchainRev;
  if (predecessor === null) {
    from.outs = victim.outchain;
  } else {
    predecessor.outchain = victim.outchain;
  }
  if (victim.outchain !== null) {
    victim.outchain.outchainRev = predecessor;
  }
  from.nouts--;
  predecessor = victim.inchainRev;
  if (predecessor === null) {
    to.ins = victim.inchain;
  } else {
    predecessor.inchain = victim.inchain;
  }
  if (victim.inchain !== null) {
    victim.inchain.inchainRev = predecessor;
  }
  to.nins--;
  victim.type = 0;
  victim.from = null;
  victim.to = null;
  victim.inchain = null;
  victim.inchainRev = null;
  victim.outchain = null;
  victim.outchainRev = null;
  victim.outchain = nfa_.freearcs;
  nfa_.freearcs = victim;
}

export function newhicolorrow(cm: colormap, oldrow: number): number {
  const newrow: number = cm.hiarrayrows;
  let newrowptr: Arr<color> = null;
  let i: number = 0;
  if (newrow >= cm.maxarrayrows) {
    let newarray: Arr<color> = null;
    if (cm.maxarrayrows >= Math.trunc(INT_MAX / (cm.hiarraycols * 2))) {
      cm.v.nexttype = 101 /* 'e' */, cm.v.err = cm.v.err ? cm.v.err : 12;
      return 0;
    }
    newarray = reallocArr(cm.hicolormap, "i16", 2 * cm.maxarrayrows * 2 * cm.hiarraycols);
    if (newarray === null) {
      cm.v.nexttype = 101 /* 'e' */, cm.v.err = cm.v.err ? cm.v.err : 12;
      return 0;
    }
    cm.hicolormap = newarray;
    cm.maxarrayrows = cm.maxarrayrows * 2;
  }
  cm.hiarrayrows++;
  newrowptr = subArr(cm.hicolormap, newrow * cm.hiarraycols);
  copyNumbers(newrowptr, 0, cm.hicolormap, oldrow * cm.hiarraycols, "i16", cm.hiarraycols * 2);
  for (i = 0; i < cm.hiarraycols; i++) {
    colordesc.at(cm.cd, newrowptr[i]).nuchrs++;
  }
  return newrow;
}

export function newhicolorcols(cm: colormap): void {
  let newarray: Arr<color> = null;
  let r: number = 0;
  let c: number = 0;
  if (cm.hiarraycols >= Math.trunc(INT_MAX / (cm.maxarrayrows * 2))) {
    cm.v.nexttype = 101 /* 'e' */, cm.v.err = cm.v.err ? cm.v.err : 12;
    return;
  }
  newarray = reallocArr(cm.hicolormap, "i16", 2 * cm.maxarrayrows * cm.hiarraycols * 2);
  if (newarray === null) {
    cm.v.nexttype = 101 /* 'e' */, cm.v.err = cm.v.err ? cm.v.err : 12;
    return;
  }
  cm.hicolormap = newarray;
  for (r = cm.hiarrayrows - 1; r >= 0; r--) {
    const oldrowptr: Arr<color> = subArr(newarray, r * cm.hiarraycols);
    const newrowptr: Arr<color> = subArr(newarray, r * cm.hiarraycols * 2);
    let newrowptr2$: Arr<color> = newrowptr, newrowptr2 = cm.hiarraycols;
    for (c = 0; c < cm.hiarraycols; c++) {
      const co: color = oldrowptr[c];
      newrowptr[c] = newrowptr2$[newrowptr2 + c] = co;
      colordesc.at(cm.cd, co).nuchrs++;
    }
  }
  cm.hiarraycols = cm.hiarraycols * 2;
}

export function before(x: chr, y: chr): number {
  if (x < y) {
    return 1;
  }
  return 0;
}

export function changearcsource(a: arc, newfrom: state): void {
  const oldfrom: state = a.from;
  let predecessor: arc = null;
  predecessor = a.outchainRev;
  if (predecessor === null) {
    oldfrom.outs = a.outchain;
  } else {
    predecessor.outchain = a.outchain;
  }
  if (a.outchain !== null) {
    a.outchain.outchainRev = predecessor;
  }
  oldfrom.nouts--;
  a.from = newfrom;
  a.outchain = newfrom.outs;
  a.outchainRev = null;
  if (newfrom.outs) {
    newfrom.outs.outchainRev = a;
  }
  newfrom.outs = a;
  newfrom.nouts++;
}

export function eclass(v: vars, c: chr, cases: number): cvec {
  let cv: cvec = null;
  if ((v.cflags & REG_FAKE) !== 0 && c === 120 /* 'x' */) {
    cv = getcvec(v, 4, 0);
    addchr(cv, 120 /* 'x' */);
    addchr(cv, 121 /* 'y' */);
    if (cases) {
      addchr(cv, 88 /* 'X' */);
      addchr(cv, 89 /* 'Y' */);
    }
    return cv;
  }
  if (cases) {
    return allcases(v, c);
  }
  cv = getcvec(v, 1, 0);
  addchr(cv, c);
  return cv;
}

export function subcolorcvec(v: vars, cv: cvec, lp: state, rp: state): void {
  const cm: colormap = v.cm;
  const lastsubcolor = [COLORLESS];
  let ch: chr = 0;
  let from: chr = 0;
  let to: chr = 0;
  let p$: Arr<chr> = null, p = 0;
  let i: number = 0;
  for (p$ = cv.chrs, p = 0, i = cv.nchrs; i > 0; p++, i--) {
    ch = p$[p];
    subcoloronechr(v, ch, lp, rp, lastsubcolor);
    {
      if (v.err !== 0) {
        return;
      }
    }
  }
  for (p$ = cv.ranges, p = 0, i = cv.nranges; i > 0; p += 2, i--) {
    from = p$[p];
    to = p$[p + 1];
    if (from <= MAX_SIMPLE_CHR) {
      const lim: chr = to <= MAX_SIMPLE_CHR ? to : MAX_SIMPLE_CHR;
      while (from <= lim) {
        const sco: color = subcolor(cm, from);
        {
          if (v.err !== 0) {
            return;
          }
        }
        if (sco !== lastsubcolor[0]) {
          newarc(v.nfa, PLAIN, sco, lp, rp);
          {
            if (v.err !== 0) {
              return;
            }
          }
          lastsubcolor[0] = sco;
        }
        from = (from + 1) >>> 0;
      }
    }
    if (from < to) {
      subcoloronerange(v, from, to, lp, rp, lastsubcolor);
    } else if (from === to) {
      subcoloronechr(v, from, lp, rp, lastsubcolor);
    }
    {
      if (v.err !== 0) {
        return;
      }
    }
  }
  if (cv.cclasscode >= 0) {
    let classbit: number = 0;
    let pco$: Arr<color> = null, pco = 0;
    let r: number = 0;
    let c: number = 0;
    if (cm.classbits[cv.cclasscode] === 0) {
      cm.classbits[cv.cclasscode] = cm.hiarraycols;
      newhicolorcols(cm);
      {
        if (v.err !== 0) {
          return;
        }
      }
    }
    classbit = cm.classbits[cv.cclasscode];
    pco$ = cm.hicolormap, pco = 0;
    for (r = 0; r < cm.hiarrayrows; r++) {
      for (c = 0; c < cm.hiarraycols; c++) {
        if (c & classbit) {
          const sco: color = subcolorhi(cm, subArr(pco$, pco));
          {
            if (v.err !== 0) {
              return;
            }
          }
          if (sco !== lastsubcolor[0]) {
            newarc(v.nfa, PLAIN, sco, lp, rp);
            {
              if (v.err !== 0) {
                return;
              }
            }
            lastsubcolor[0] = sco;
          }
        }
        pco++;
      }
    }
  }
}

export function changearctarget(a: arc, newto: state): void {
  const oldto: state = a.to;
  let predecessor: arc = null;
  predecessor = a.inchainRev;
  if (predecessor === null) {
    oldto.ins = a.inchain;
  } else {
    predecessor.inchain = a.inchain;
  }
  if (a.inchain !== null) {
    a.inchain.inchainRev = predecessor;
  }
  oldto.nins--;
  a.to = newto;
  a.inchain = newto.ins;
  a.inchainRev = null;
  if (newto.ins) {
    newto.ins.inchainRev = a;
  }
  newto.ins = a;
  newto.nins++;
}

export function lookupcclass(v: vars, startp: Arr<chr>, endp: Arr<chr>): number {
  let len: number = 0;
  let namePtr$: Arr<Ptr> = null, namePtr = 0;
  let i: number = 0;
  len = arrDiff(endp, 0, startp, 0);
  for (namePtr$ = classNames, namePtr = 0, i = 0; namePtr$[namePtr] !== null; namePtr++, i++) {
    if (strlen(namePtr$[namePtr]) === len && pg_char_and_wchar_strncmp(namePtr$[namePtr], startp, len) === 0) {
      return i >>> 0;
    }
  }
  v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 4;
  return 0;
}

export function cclasscvec(v: vars, cclasscode: number, cases: number): cvec {
  let cv: cvec = null;
  if (cases !== 0 && (cclasscode === CC_LOWER || cclasscode === CC_UPPER)) {
    cclasscode = CC_ALPHA;
  }
  switch (cclasscode) {
    case CC_PRINT:
      cv = regc_ctype_get_cache(regc_wc_isprint, cclasscode | 0);
      break;
    case CC_ALNUM:
      cv = regc_ctype_get_cache(regc_wc_isalnum, cclasscode | 0);
      break;
    case CC_ALPHA:
      cv = regc_ctype_get_cache(regc_wc_isalpha, cclasscode | 0);
      break;
    case CC_WORD:
      cv = regc_ctype_get_cache(regc_wc_isword, cclasscode | 0);
      break;
    case CC_ASCII:
      cv = getcvec(v, 0, 1);
      if (cv) {
        addrange(cv, 0, 0x7f);
      }
      break;
    case CC_BLANK:
      cv = getcvec(v, 2, 0);
      addchr(cv, 9 /* \x9 */);
      addchr(cv, 32 /* ' ' */);
      break;
    case CC_CNTRL:
      cv = getcvec(v, 0, 2);
      addrange(cv, 0x0, 0x1f);
      addrange(cv, 0x7f, 0x9f);
      break;
    case CC_DIGIT:
      cv = regc_ctype_get_cache(regc_wc_isdigit, cclasscode | 0);
      break;
    case CC_PUNCT:
      cv = regc_ctype_get_cache(regc_wc_ispunct, cclasscode | 0);
      break;
    case CC_XDIGIT:
      cv = getcvec(v, 0, 3);
      if (cv) {
        addrange(cv, 48 /* '0' */, 57 /* '9' */);
        addrange(cv, 97 /* 'a' */, 102 /* 'f' */);
        addrange(cv, 65 /* 'A' */, 70 /* 'F' */);
      }
      break;
    case CC_SPACE:
      cv = regc_ctype_get_cache(regc_wc_isspace, cclasscode | 0);
      break;
    case CC_LOWER:
      cv = regc_ctype_get_cache(regc_wc_islower, cclasscode | 0);
      break;
    case CC_UPPER:
      cv = regc_ctype_get_cache(regc_wc_isupper, cclasscode | 0);
      break;
    case CC_GRAPH:
      cv = regc_ctype_get_cache(regc_wc_isgraph, cclasscode | 0);
      break;
  }
  if (cv === null) {
    v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 12;
  }
  return cv;
}

export function hasnonemptyout(s: state): number {
  let a: arc = null;
  for (a = s.outs; a !== null; a = a.outchain) {
    if (a.type !== EMPTY) {
      return 1;
    }
  }
  return 0;
}

export function findarc(s: state, type: number, co: color): arc {
  let a: arc = null;
  for (a = s.outs; a !== null; a = a.outchain) {
    if (a.type === type && a.co === co) {
      return a;
    }
  }
  return null;
}

let lexescape$alert: Arr<chr> = new Uint32Array([97 /* 'a' */, 108 /* 'l' */, 101 /* 'e' */, 114 /* 'r' */, 116 /* 't' */]);
let lexescape$esc: Arr<chr> = new Uint32Array([69 /* 'E' */, 83 /* 'S' */, 67 /* 'C' */]);

export function lexescape(v: vars): number {
  let c: chr = 0;
  let save: Arr<chr> = null;
  c = (v.now = subArr(v.now, 1), subArr(v.now, -1))[0];
  if (!(97 /* 'a' */ <= c && c <= 122 /* 'z' */) && !(65 /* 'A' */ <= c && c <= 90 /* 'Z' */) && !(48 /* '0' */ <= c && c <= 57 /* '9' */)) {
    return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
  }
  v.re.re_info = or64(v.re.re_info, 128);
  switch (c) {
    case 97 /* 'a' */:
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = chrnamed(v, lexescape$alert, subArr(lexescape$alert, 5), 7 /* \x7 */), 1);
      break;
    case 65 /* 'A' */:
      return (v.nexttype = 65 /* 'A' */, v.nextvalue = 0, 1);
      break;
    case 98 /* 'b' */:
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = 8 /* \x8 */, 1);
      break;
    case 66 /* 'B' */:
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = 92 /* '\' */, 1);
      break;
    case 99 /* 'c' */:
      v.re.re_info = or64(v.re.re_info, 512);
      if (arrDiff(v.now, 0, v.stop, 0) >= 0) {
        return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5, 0);
      }
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = (v.now = subArr(v.now, 1), subArr(v.now, -1))[0] & 31, 1);
      break;
    case 100 /* 'd' */:
      v.re.re_info = or64(v.re.re_info, 1024);
      return (v.nexttype = 115 /* 's' */, v.nextvalue = CC_DIGIT, 1);
      break;
    case 68 /* 'D' */:
      v.re.re_info = or64(v.re.re_info, 1024);
      return (v.nexttype = 99 /* 'c' */, v.nextvalue = CC_DIGIT, 1);
      break;
    case 101 /* 'e' */:
      v.re.re_info = or64(v.re.re_info, 512);
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = chrnamed(v, lexescape$esc, subArr(lexescape$esc, 3), 27 /* \x1b */), 1);
      break;
    case 102 /* 'f' */:
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = 12 /* \xc */, 1);
      break;
    case 109 /* 'm' */:
      return (v.nexttype = 60 /* '<' */, 1);
      break;
    case 77 /* 'M' */:
      return (v.nexttype = 62 /* '>' */, 1);
      break;
    case 110 /* 'n' */:
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = 10 /* \xa */, 1);
      break;
    case 114 /* 'r' */:
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = 13 /* \xd */, 1);
      break;
    case 115 /* 's' */:
      v.re.re_info = or64(v.re.re_info, 1024);
      return (v.nexttype = 115 /* 's' */, v.nextvalue = CC_SPACE, 1);
      break;
    case 83 /* 'S' */:
      v.re.re_info = or64(v.re.re_info, 1024);
      return (v.nexttype = 99 /* 'c' */, v.nextvalue = CC_SPACE, 1);
      break;
    case 116 /* 't' */:
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = 9 /* \x9 */, 1);
      break;
    case 117 /* 'u' */:
      c = lexdigits(v, 16, 4, 4);
      if (v.err !== 0 || !(c <= 0x7ffffffe)) {
        return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5, 0);
      }
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
      break;
    case 85 /* 'U' */:
      c = lexdigits(v, 16, 8, 8);
      if (v.err !== 0 || !(c <= 0x7ffffffe)) {
        return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5, 0);
      }
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
      break;
    case 118 /* 'v' */:
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = 11 /* \xb */, 1);
      break;
    case 119 /* 'w' */:
      v.re.re_info = or64(v.re.re_info, 1024);
      return (v.nexttype = 115 /* 's' */, v.nextvalue = CC_WORD, 1);
      break;
    case 87 /* 'W' */:
      v.re.re_info = or64(v.re.re_info, 1024);
      return (v.nexttype = 99 /* 'c' */, v.nextvalue = CC_WORD, 1);
      break;
    case 120 /* 'x' */:
      v.re.re_info = or64(v.re.re_info, 512);
      c = lexdigits(v, 16, 1, 255);
      if (v.err !== 0 || !(c <= 0x7ffffffe)) {
        return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5, 0);
      }
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
      break;
    case 121 /* 'y' */:
      v.re.re_info = or64(v.re.re_info, 1024);
      return (v.nexttype = 119 /* 'w' */, v.nextvalue = 0, 1);
      break;
    case 89 /* 'Y' */:
      v.re.re_info = or64(v.re.re_info, 1024);
      return (v.nexttype = 87 /* 'W' */, v.nextvalue = 0, 1);
      break;
    case 90 /* 'Z' */:
      return (v.nexttype = 90 /* 'Z' */, v.nextvalue = 0, 1);
      break;
    case 49 /* '1' */:
    case 50 /* '2' */:
    case 51 /* '3' */:
    case 52 /* '4' */:
    case 53 /* '5' */:
    case 54 /* '6' */:
    case 55 /* '7' */:
    case 56 /* '8' */:
    case 57 /* '9' */:
      save = v.now;
      v.now = subArr(v.now, -1);
      c = lexdigits(v, 10, 1, 255);
      if (v.err !== 0) {
        return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5, 0);
      }
      if (samePtr(v.now, save) || (c | 0) > 0 && (c | 0) <= v.nsubexp) {
        v.re.re_info = or64(v.re.re_info, 1);
        return (v.nexttype = 98 /* 'b' */, v.nextvalue = c, 1);
      }
      v.now = save;
    case 48 /* '0' */:
      v.re.re_info = or64(v.re.re_info, 512);
      v.now = subArr(v.now, -1);
      c = lexdigits(v, 8, 1, 3);
      if (v.err !== 0) {
        return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5, 0);
      }
      if (c > 0xff) {
        v.now = subArr(v.now, -1);
        c = c >>> 3;
      }
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
      break;
    default:
      return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5, 0);
      break;
  }
}

export function cparc(nfa_: nfa, oa: arc, from: state, to: state): void {
  newarc(nfa_, oa.type, oa.co, from, to);
}

export function sortins(nfa_: nfa, s: state): void {
  let sortarray: Arr<arc> = null;
  let a: arc = null;
  const n: number = s.nins;
  let i: number = 0;
  if (n <= 1) {
    return;
  }
  sortarray = newArray(n, null);
  if (sortarray === null) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 12;
    return;
  }
  i = 0;
  for (a = s.ins; a !== null; a = a.inchain) {
    sortarray[i++] = a;
  }
  pg_qsort(sortarray, n, 8, sortins_cmp);
  a = sortarray[0];
  s.ins = a;
  a.inchain = sortarray[1];
  a.inchainRev = null;
  for (i = 1; i < n - 1; i++) {
    a = sortarray[i];
    a.inchain = sortarray[i + 1];
    a.inchainRev = sortarray[i - 1];
  }
  a = sortarray[i];
  a.inchain = null;
  a.inchainRev = sortarray[i - 1];
  pfree(sortarray);
}

export function subcoloronechr(v: vars, ch: chr, lp: state, rp: state, lastsubcolor: Arr<color>): void {
  const cm: colormap = v.cm;
  let newranges: colormaprange = null;
  let numnewranges: number = 0;
  let oldrange: colormaprange = null;
  let oldrangen: number = 0;
  let newrow: number = 0;
  if (ch <= MAX_SIMPLE_CHR) {
    const sco: color = subcolor(cm, ch);
    {
      if (v.err !== 0) {
        return;
      }
    }
    if (sco !== lastsubcolor[0]) {
      newarc(v.nfa, PLAIN, sco, lp, rp);
      lastsubcolor[0] = sco;
    }
    return;
  }
  newranges = allocObjs(colormaprange, cm.numcmranges + 2);
  if (newranges === null) {
    cm.v.nexttype = 101 /* 'e' */, cm.v.err = cm.v.err ? cm.v.err : 12;
    return;
  }
  numnewranges = 0;
  for (oldrange = cm.cmranges, oldrangen = 0; oldrangen < cm.numcmranges; oldrange = colormaprange.at(oldrange, 1), oldrangen++) {
    if (oldrange.cmax >= ch) {
      break;
    }
    colormaprange.at(newranges, numnewranges++).$set(oldrange);
  }
  if (oldrangen >= cm.numcmranges || oldrange.cmin > ch) {
    colormaprange.at(newranges, numnewranges).cmin = ch;
    colormaprange.at(newranges, numnewranges).cmax = ch;
    colormaprange.at(newranges, numnewranges).rownum = newrow = newhicolorrow(cm, 0);
    numnewranges++;
  } else if (oldrange.cmin === oldrange.cmax) {
    colormaprange.at(newranges, numnewranges++).$set(oldrange);
    newrow = oldrange.rownum;
    oldrange = colormaprange.at(oldrange, 1), oldrangen++;
  } else {
    if (ch > oldrange.cmin) {
      colormaprange.at(newranges, numnewranges).cmin = oldrange.cmin;
      colormaprange.at(newranges, numnewranges).cmax = (ch - 1) >>> 0;
      colormaprange.at(newranges, numnewranges).rownum = oldrange.rownum;
      numnewranges++;
    }
    colormaprange.at(newranges, numnewranges).cmin = ch;
    colormaprange.at(newranges, numnewranges).cmax = ch;
    colormaprange.at(newranges, numnewranges).rownum = newrow = newhicolorrow(cm, oldrange.rownum);
    numnewranges++;
    if (ch < oldrange.cmax) {
      colormaprange.at(newranges, numnewranges).cmin = (ch + 1) >>> 0;
      colormaprange.at(newranges, numnewranges).cmax = oldrange.cmax;
      colormaprange.at(newranges, numnewranges).rownum = ch > oldrange.cmin ? newhicolorrow(cm, oldrange.rownum) : oldrange.rownum;
      numnewranges++;
    }
    oldrange = colormaprange.at(oldrange, 1), oldrangen++;
  }
  subcoloronerow(v, newrow, lp, rp, lastsubcolor);
  for (; oldrangen < cm.numcmranges; oldrange = colormaprange.at(oldrange, 1), oldrangen++) {
    colormaprange.at(newranges, numnewranges++).$set(oldrange);
  }
  if (cm.cmranges !== null) {
    pfree(cm.cmranges);
  }
  cm.cmranges = newranges;
  cm.numcmranges = numnewranges;
}

export function sortins_cmp(a: any, b: any): number {
  const aa: arc = a[0];
  const bb: arc = b[0];
  if (aa.from.no < bb.from.no) {
    return -1;
  }
  if (aa.from.no > bb.from.no) {
    return 1;
  }
  if (aa.co < bb.co) {
    return -1;
  }
  if (aa.co > bb.co) {
    return 1;
  }
  if (aa.type < bb.type) {
    return -1;
  }
  if (aa.type > bb.type) {
    return 1;
  }
  return 0;
}

export function cclass_column_index(cm: colormap, c: chr): number {
  let colnum: number = 0;
  if (cm.classbits[CC_PRINT] !== 0 && regc_wc_isprint(c) !== 0) {
    colnum |= cm.classbits[CC_PRINT];
  }
  if (cm.classbits[CC_ALNUM] !== 0 && regc_wc_isalnum(c) !== 0) {
    colnum |= cm.classbits[CC_ALNUM];
  }
  if (cm.classbits[CC_ALPHA] !== 0 && regc_wc_isalpha(c) !== 0) {
    colnum |= cm.classbits[CC_ALPHA];
  }
  if (cm.classbits[CC_WORD] !== 0 && regc_wc_isword(c) !== 0) {
    colnum |= cm.classbits[CC_WORD];
  }
  if (cm.classbits[CC_DIGIT] !== 0 && regc_wc_isdigit(c) !== 0) {
    colnum |= cm.classbits[CC_DIGIT];
  }
  if (cm.classbits[CC_PUNCT] !== 0 && regc_wc_ispunct(c) !== 0) {
    colnum |= cm.classbits[CC_PUNCT];
  }
  if (cm.classbits[CC_SPACE] !== 0 && regc_wc_isspace(c) !== 0) {
    colnum |= cm.classbits[CC_SPACE];
  }
  if (cm.classbits[CC_LOWER] !== 0 && regc_wc_islower(c) !== 0) {
    colnum |= cm.classbits[CC_LOWER];
  }
  if (cm.classbits[CC_UPPER] !== 0 && regc_wc_isupper(c) !== 0) {
    colnum |= cm.classbits[CC_UPPER];
  }
  if (cm.classbits[CC_GRAPH] !== 0 && regc_wc_isgraph(c) !== 0) {
    colnum |= cm.classbits[CC_GRAPH];
  }
  return colnum;
}

export function sortouts(nfa_: nfa, s: state): void {
  let sortarray: Arr<arc> = null;
  let a: arc = null;
  const n: number = s.nouts;
  let i: number = 0;
  if (n <= 1) {
    return;
  }
  sortarray = newArray(n, null);
  if (sortarray === null) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 12;
    return;
  }
  i = 0;
  for (a = s.outs; a !== null; a = a.outchain) {
    sortarray[i++] = a;
  }
  pg_qsort(sortarray, n, 8, sortouts_cmp);
  a = sortarray[0];
  s.outs = a;
  a.outchain = sortarray[1];
  a.outchainRev = null;
  for (i = 1; i < n - 1; i++) {
    a = sortarray[i];
    a.outchain = sortarray[i + 1];
    a.outchainRev = sortarray[i - 1];
  }
  a = sortarray[i];
  a.outchain = null;
  a.outchainRev = sortarray[i - 1];
  pfree(sortarray);
}

export function allcases(v: vars, c: chr): cvec {
  let cv: cvec = null;
  let lc: chr = 0;
  let uc: chr = 0;
  lc = regc_wc_tolower(c);
  uc = regc_wc_toupper(c);
  cv = getcvec(v, 2, 0);
  addchr(cv, lc);
  if (lc !== uc) {
    addchr(cv, uc);
  }
  return cv;
}

export function sortouts_cmp(a: any, b: any): number {
  const aa: arc = a[0];
  const bb: arc = b[0];
  if (aa.to.no < bb.to.no) {
    return -1;
  }
  if (aa.to.no > bb.to.no) {
    return 1;
  }
  if (aa.co < bb.co) {
    return -1;
  }
  if (aa.co > bb.co) {
    return 1;
  }
  if (aa.type < bb.type) {
    return -1;
  }
  if (aa.type > bb.type) {
    return 1;
  }
  return 0;
}

export function cmp(x: Arr<chr>, y: Arr<chr>, len: number): number {
  return compareAs(x, "u32", y, "u32", len * 4);
}

export function subcoloronerange(v: vars, from: chr, to: chr, lp: state, rp: state, lastsubcolor: Arr<color>): void {
  const cm: colormap = v.cm;
  let newranges: colormaprange = null;
  let numnewranges: number = 0;
  let oldrange: colormaprange = null;
  let oldrangen: number = 0;
  let newrow: number = 0;
  newranges = allocObjs(colormaprange, cm.numcmranges * 2 + 1);
  if (newranges === null) {
    cm.v.nexttype = 101 /* 'e' */, cm.v.err = cm.v.err ? cm.v.err : 12;
    return;
  }
  numnewranges = 0;
  for (oldrange = cm.cmranges, oldrangen = 0; oldrangen < cm.numcmranges; oldrange = colormaprange.at(oldrange, 1), oldrangen++) {
    if (oldrange.cmax >= from) {
      break;
    }
    colormaprange.at(newranges, numnewranges++).$set(oldrange);
  }
  while (oldrangen < cm.numcmranges && oldrange.cmin <= to) {
    if (from < oldrange.cmin) {
      colormaprange.at(newranges, numnewranges).cmin = from;
      colormaprange.at(newranges, numnewranges).cmax = (oldrange.cmin - 1) >>> 0;
      colormaprange.at(newranges, numnewranges).rownum = newrow = newhicolorrow(cm, 0);
      numnewranges++;
      subcoloronerow(v, newrow, lp, rp, lastsubcolor);
      from = oldrange.cmin;
    }
    if (from <= oldrange.cmin && to >= oldrange.cmax) {
      colormaprange.at(newranges, numnewranges++).$set(oldrange);
      newrow = oldrange.rownum;
      from = (oldrange.cmax + 1) >>> 0;
    } else {
      if (from > oldrange.cmin) {
        colormaprange.at(newranges, numnewranges).cmin = oldrange.cmin;
        colormaprange.at(newranges, numnewranges).cmax = (from - 1) >>> 0;
        colormaprange.at(newranges, numnewranges).rownum = oldrange.rownum;
        numnewranges++;
      }
      colormaprange.at(newranges, numnewranges).cmin = from;
      colormaprange.at(newranges, numnewranges).cmax = to < oldrange.cmax ? to : oldrange.cmax;
      colormaprange.at(newranges, numnewranges).rownum = newrow = newhicolorrow(cm, oldrange.rownum);
      numnewranges++;
      if (to < oldrange.cmax) {
        colormaprange.at(newranges, numnewranges).cmin = (to + 1) >>> 0;
        colormaprange.at(newranges, numnewranges).cmax = oldrange.cmax;
        colormaprange.at(newranges, numnewranges).rownum = from > oldrange.cmin ? newhicolorrow(cm, oldrange.rownum) : oldrange.rownum;
        numnewranges++;
      }
      from = (oldrange.cmax + 1) >>> 0;
    }
    subcoloronerow(v, newrow, lp, rp, lastsubcolor);
    oldrange = colormaprange.at(oldrange, 1), oldrangen++;
  }
  if (from <= to) {
    colormaprange.at(newranges, numnewranges).cmin = from;
    colormaprange.at(newranges, numnewranges).cmax = to;
    colormaprange.at(newranges, numnewranges).rownum = newrow = newhicolorrow(cm, 0);
    numnewranges++;
    subcoloronerow(v, newrow, lp, rp, lastsubcolor);
  }
  for (; oldrangen < cm.numcmranges; oldrange = colormaprange.at(oldrange, 1), oldrangen++) {
    colormaprange.at(newranges, numnewranges++).$set(oldrange);
  }
  if (cm.cmranges !== null) {
    pfree(cm.cmranges);
  }
  cm.cmranges = newranges;
  cm.numcmranges = numnewranges;
}

export function casecmp(x_in: Arr<chr>, y_in: Arr<chr>, len: number): number {
  let x$ = x_in, x = 0;
  let y$ = y_in, y = 0;
  for (; len > 0; len--, x++, y++) {
    if (x$[x] !== y$[y] && regc_wc_tolower(x$[x]) !== regc_wc_tolower(y$[y])) {
      return 1;
    }
  }
  return 0;
}

export function moveins(nfa_: nfa, oldState: state, newState: state): void {
  if (newState.nins === 0) {
    let a: arc = null;
    while ((a = oldState.ins) !== null) {
      createarc(nfa_, a.type, a.co, a.from, newState);
      freearc(nfa_, a);
    }
  } else if ((oldState.nins < 4 ? 0 : +(oldState.nins > 32 || newState.nins > 32)) === 0) {
    let a: arc = null;
    while ((a = oldState.ins) !== null) {
      cparc(nfa_, a, a.from, newState);
      freearc(nfa_, a);
    }
  } else {
    const oa = [null] as Arr<arc>;
    const na = [null] as Arr<arc>;
    CHECK_FOR_INTERRUPTS();
    sortins(nfa_, oldState);
    sortins(nfa_, newState);
    if (nfa_.v.err !== 0) {
      return;
    }
    oa[0] = oldState.ins;
    na[0] = newState.ins;
    while (oa[0] !== null && na[0] !== null) {
      const a: arc = oa[0];
      switch (sortins_cmp(oa, na)) {
        case -1:
          oa[0] = oa[0].inchain;
          changearctarget(a, newState);
          break;
        case 0:
          oa[0] = oa[0].inchain;
          na[0] = na[0].inchain;
          freearc(nfa_, a);
          break;
        case 1:
          na[0] = na[0].inchain;
          break;
        default:
      }
    }
    while (oa[0] !== null) {
      const a: arc = oa[0];
      oa[0] = oa[0].inchain;
      changearctarget(a, newState);
    }
  }
}

export function lexdigits(v: vars, base: number, minlen: number, maxlen: number): chr {
  let n: uchr = 0;
  let len: number = 0;
  let c: chr = 0;
  let d: number = 0;
  const ub: uchr = base >>> 0;
  n = 0;
  for (len = 0; len < maxlen && !(arrDiff(v.now, 0, v.stop, 0) >= 0); len++) {
    c = (v.now = subArr(v.now, 1), subArr(v.now, -1))[0];
    switch (c) {
      case 48 /* '0' */:
      case 49 /* '1' */:
      case 50 /* '2' */:
      case 51 /* '3' */:
      case 52 /* '4' */:
      case 53 /* '5' */:
      case 54 /* '6' */:
      case 55 /* '7' */:
      case 56 /* '8' */:
      case 57 /* '9' */:
        d = (c - 48 /* '0' */) >>> 0 | 0;
        break;
      case 97 /* 'a' */:
      case 65 /* 'A' */:
        d = 10;
        break;
      case 98 /* 'b' */:
      case 66 /* 'B' */:
        d = 11;
        break;
      case 99 /* 'c' */:
      case 67 /* 'C' */:
        d = 12;
        break;
      case 100 /* 'd' */:
      case 68 /* 'D' */:
        d = 13;
        break;
      case 101 /* 'e' */:
      case 69 /* 'E' */:
        d = 14;
        break;
      case 102 /* 'f' */:
      case 70 /* 'F' */:
        d = 15;
        break;
      default:
        v.now = subArr(v.now, -1);
        d = -1;
        break;
    }
    if (d >= base) {
      v.now = subArr(v.now, -1);
      d = -1;
    }
    if (d < 0) {
      break;
    }
    n = ((Math.imul(n, ub) >>> 0) + (d >>> 0)) >>> 0;
  }
  if (len < minlen) {
    v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5;
  }
  return n;
}

export function brenext(v: vars, c: chr): number {
  switch (c) {
    case 42 /* \x2a */:
      if (v.lasttype === 110 /* 'n' */ || v.lasttype === 40 /* '(' */ || v.lasttype === 94 /* '^' */) {
        return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
      }
      return (v.nexttype = 42 /* \x2a */, v.nextvalue = 1, 1);
      break;
    case 91 /* '[' */:
      if (arrDiff(v.stop, 0, v.now, 0) >= 6 && v.now[0] === 91 /* '[' */ && subArr(v.now, 1)[0] === 58 /* ':' */ && (subArr(v.now, 2)[0] === 60 /* '<' */ || subArr(v.now, 2)[0] === 62 /* '>' */) && subArr(v.now, 3)[0] === 58 /* ':' */ && subArr(v.now, 4)[0] === 93 /* ']' */ && subArr(v.now, 5)[0] === 93 /* ']' */) {
        c = subArr(v.now, 2)[0];
        v.now = subArr(v.now, 6);
        v.re.re_info = or64(v.re.re_info, 128);
        return (v.nexttype = c === 60 /* '<' */ ? 60 /* '<' */ : 62 /* '>' */, 1);
      }
      v.lexcon = 6;
      if (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] === 94 /* '^' */) {
        v.now = subArr(v.now, 1);
        return (v.nexttype = 91 /* '[' */, v.nextvalue = 0, 1);
      }
      return (v.nexttype = 91 /* '[' */, v.nextvalue = 1, 1);
      break;
    case 46 /* '.' */:
      return (v.nexttype = 46 /* '.' */, 1);
      break;
    case 94 /* '^' */:
      if (v.lasttype === 110 /* 'n' */) {
        return (v.nexttype = 94 /* '^' */, 1);
      }
      if (v.lasttype === 40 /* '(' */) {
        v.re.re_info = or64(v.re.re_info, 256);
        return (v.nexttype = 94 /* '^' */, 1);
      }
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
      break;
    case 36 /* '$' */:
      if (v.cflags & REG_EXPANDED) {
        skip(v);
      }
      if (arrDiff(v.now, 0, v.stop, 0) >= 0) {
        return (v.nexttype = 36 /* '$' */, 1);
      }
      if (arrDiff(v.stop, 0, v.now, 0) >= 2 && v.now[0] === 92 /* '\' */ && subArr(v.now, 1)[0] === 41 /* ')' */) {
        v.re.re_info = or64(v.re.re_info, 256);
        return (v.nexttype = 36 /* '$' */, 1);
      }
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
      break;
    case 92 /* '\' */:
      break;
    default:
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
      break;
  }
  if (arrDiff(v.now, 0, v.stop, 0) >= 0) {
    return (v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 5, 0);
  }
  c = (v.now = subArr(v.now, 1), subArr(v.now, -1))[0];
  switch (c) {
    case 123 /* '{' */:
      v.lexcon = 5;
      v.re.re_info = or64(v.re.re_info, 4);
      return (v.nexttype = 123 /* '{' */, 1);
      break;
    case 40 /* '(' */:
      return (v.nexttype = 40 /* '(' */, v.nextvalue = 1, 1);
      break;
    case 41 /* ')' */:
      return (v.nexttype = 41 /* ')' */, v.nextvalue = c, 1);
      break;
    case 60 /* '<' */:
      v.re.re_info = or64(v.re.re_info, 128);
      return (v.nexttype = 60 /* '<' */, 1);
      break;
    case 62 /* '>' */:
      v.re.re_info = or64(v.re.re_info, 128);
      return (v.nexttype = 62 /* '>' */, 1);
      break;
    case 49 /* '1' */:
    case 50 /* '2' */:
    case 51 /* '3' */:
    case 52 /* '4' */:
    case 53 /* '5' */:
    case 54 /* '6' */:
    case 55 /* '7' */:
    case 56 /* '8' */:
    case 57 /* '9' */:
      v.re.re_info = or64(v.re.re_info, 1);
      return (v.nexttype = 98 /* 'b' */, v.nextvalue = (c - 48 /* '0' */) >>> 0, 1);
      break;
    default:
      if (regc_wc_isalnum(c)) {
        v.re.re_info = or64(v.re.re_info, 16);
        v.re.re_info = or64(v.re.re_info, 256);
      }
      return (v.nexttype = 112 /* 'p' */, v.nextvalue = c, 1);
      break;
  }
  return 0;
}

export function subcoloronerow(v: vars, rownum: number, lp: state, rp: state, lastsubcolor: Arr<color>): void {
  const cm: colormap = v.cm;
  let pco$: Arr<color> = null, pco = 0;
  let i: number = 0;
  pco$ = cm.hicolormap, pco = rownum * cm.hiarraycols;
  for (i = 0; i < cm.hiarraycols; pco++, i++) {
    const sco: color = subcolorhi(cm, subArr(pco$, pco));
    {
      if (v.err !== 0) {
        return;
      }
    }
    if (sco !== lastsubcolor[0]) {
      newarc(v.nfa, PLAIN, sco, lp, rp);
      {
        if (v.err !== 0) {
          return;
        }
      }
      lastsubcolor[0] = sco;
    }
  }
}

export function copyins(nfa_: nfa, oldState: state, newState: state): void {
  if (newState.nins === 0) {
    let a: arc = null;
    for (a = oldState.ins; a !== null; a = a.inchain) {
      createarc(nfa_, a.type, a.co, a.from, newState);
    }
  }
}

export function okcolors(nfa_: nfa, cm: colormap): void {
  let cd: colordesc = null;
  const end: colordesc = colordesc.at(cm.cd, cm.max + 1);
  let scd: colordesc = null;
  let a: arc = null;
  let co: color = 0;
  let sco: color = 0;
  for (cd = cm.cd, co = 0; ptrOrder(cd, end) < 0; cd = colordesc.at(cd, 1), co++) {
    sco = cd.sub;
    if ((cd.flags & 1) !== 0 || sco === NOSUB) {
    } else if (sco === co) {
    } else if (cd.nschrs === 0 && cd.nuchrs === 0) {
      cd.sub = NOSUB;
      scd = colordesc.at(cm.cd, sco);
      scd.sub = NOSUB;
      while ((a = cd.arcs) !== null) {
        uncolorchain(cm, a);
        a.co = sco;
        colorchain(cm, a);
      }
      freecolor(cm, co);
    } else {
      cd.sub = NOSUB;
      scd = colordesc.at(cm.cd, sco);
      scd.sub = NOSUB;
      for (a = cd.arcs; a !== null; a = a.colorchain) {
        newarc(nfa_, a.type, sco, a.from, a.to);
      }
    }
  }
}

export function mergeins(nfa_: nfa, s: state, arcarray: Arr<arc>, arccount: number): void {
  const na = [null] as Arr<arc>;
  let i: number = 0;
  let j: number = 0;
  if (arccount <= 0) {
    return;
  }
  CHECK_FOR_INTERRUPTS();
  sortins(nfa_, s);
  if (nfa_.v.err !== 0) {
    return;
  }
  pg_qsort(arcarray, arccount, 8, sortins_cmp);
  j = 0;
  for (i = 1; i < arccount; i++) {
    switch (sortins_cmp(subArr(arcarray, j), subArr(arcarray, i))) {
      case -1:
        arcarray[++j] = arcarray[i];
        break;
      case 0:
        break;
      default:
    }
  }
  arccount = j + 1;
  i = 0;
  na[0] = s.ins;
  while (i < arccount && na[0] !== null) {
    const a = [arcarray[i]];
    switch (sortins_cmp(a, na)) {
      case -1:
        createarc(nfa_, a[0].type, a[0].co, a[0].from, s);
        i++;
        break;
      case 0:
        i++;
        na[0] = na[0].inchain;
        break;
      case 1:
        na[0] = na[0].inchain;
        break;
      default:
    }
  }
  while (i < arccount) {
    const a: arc = arcarray[i];
    createarc(nfa_, a.type, a.co, a.from, s);
    i++;
  }
}

export function colorchain(cm: colormap, a: arc): void {
  const cd: colordesc = colordesc.at(cm.cd, a.co);
  if (cd.arcs !== null) {
    cd.arcs.colorchainRev = a;
  }
  a.colorchain = cd.arcs;
  a.colorchainRev = null;
  cd.arcs = a;
}

export function skip(v: vars): void {
  const start: Arr<chr> = v.now;
  for (;;) {
    while (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && regc_wc_isspace(v.now[0]) !== 0) {
      v.now = subArr(v.now, 1);
    }
    if (arrDiff(v.now, 0, v.stop, 0) >= 0 || v.now[0] !== 35 /* '#' */) {
      break;
    }
    while (!(arrDiff(v.now, 0, v.stop, 0) >= 0) && v.now[0] !== 10 /* \xa */) {
      v.now = subArr(v.now, 1);
    }
  }
  if (!samePtr(v.now, start)) {
    v.re.re_info = or64(v.re.re_info, 128);
  }
}

export function uncolorchain(cm: colormap, a: arc): void {
  const cd: colordesc = colordesc.at(cm.cd, a.co);
  const aa: arc = a.colorchainRev;
  if (aa === null) {
    cd.arcs = a.colorchain;
  } else {
    aa.colorchain = a.colorchain;
  }
  if (a.colorchain !== null) {
    a.colorchain.colorchainRev = aa;
  }
  a.colorchain = null;
  a.colorchainRev = null;
}

export function newline(): chr {
  return 10 /* \xa */;
}

export function chrnamed(v: vars, startp: Arr<chr>, endp: Arr<chr>, lastresort: chr): chr {
  let c: chr = 0;
  let errsave_: number = 0;
  let e: number = 0;
  let cv: cvec = null;
  errsave_ = v.err;
  v.err = 0;
  c = element(v, startp, endp);
  e = v.err;
  v.err = errsave_;
  if (e !== 0) {
    return lastresort;
  }
  cv = range(v, c, c, 0);
  if (cv.nchrs === 0) {
    return lastresort;
  }
  return cv.chrs[0];
}

export function rainbow(nfa_: nfa, cm: colormap, type: number, but: color, from: state, to: state): void {
  let cd: colordesc = null;
  const end: colordesc = colordesc.at(cm.cd, cm.max + 1);
  let co: color = 0;
  if (but === COLORLESS) {
    newarc(nfa_, type, RAINBOW, from, to);
    return;
  }
  for (cd = cm.cd, co = 0; ptrOrder(cd, end) < 0 && cm.v.err === 0; cd = colordesc.at(cd, 1), co++) {
    if ((cd.flags & 1) === 0 && cd.sub !== co && co !== but && (cd.flags & PSEUDO) === 0) {
      newarc(nfa_, type, co, from, to);
    }
  }
}

export function colorcomplement(nfa_: nfa, cm: colormap, type: number, of: state, from: state, to: state): void {
  let cd: colordesc = null;
  const end: colordesc = colordesc.at(cm.cd, cm.max + 1);
  let co: color = 0;
  let a: arc = null;
  if (findarc(of, PLAIN, RAINBOW) !== null) {
    newarc(nfa_, CANTMATCH, 0, from, to);
    nfa_.flags |= HASCANTMATCH;
    return;
  }
  for (a = of.outs; a !== null; a = a.outchain) {
    if (a.type === PLAIN) {
      cd = colordesc.at(cm.cd, a.co);
      cd.flags |= COLMARK;
    }
  }
  for (cd = cm.cd, co = 0; ptrOrder(cd, end) < 0 && cm.v.err === 0; cd = colordesc.at(cd, 1), co++) {
    if (cd.flags & COLMARK) {
      cd.flags &= ~COLMARK;
    } else if ((cd.flags & 1) === 0 && (cd.flags & PSEUDO) === 0) {
      newarc(nfa_, type, co, from, to);
    }
  }
}

export function moveouts(nfa_: nfa, oldState: state, newState: state): void {
  if (newState.nouts === 0) {
    let a: arc = null;
    while ((a = oldState.outs) !== null) {
      createarc(nfa_, a.type, a.co, newState, a.to);
      freearc(nfa_, a);
    }
  } else if ((oldState.nouts < 4 ? 0 : +(oldState.nouts > 32 || newState.nouts > 32)) === 0) {
    let a: arc = null;
    while ((a = oldState.outs) !== null) {
      cparc(nfa_, a, newState, a.to);
      freearc(nfa_, a);
    }
  } else {
    const oa = [null] as Arr<arc>;
    const na = [null] as Arr<arc>;
    CHECK_FOR_INTERRUPTS();
    sortouts(nfa_, oldState);
    sortouts(nfa_, newState);
    if (nfa_.v.err !== 0) {
      return;
    }
    oa[0] = oldState.outs;
    na[0] = newState.outs;
    while (oa[0] !== null && na[0] !== null) {
      const a: arc = oa[0];
      switch (sortouts_cmp(oa, na)) {
        case -1:
          oa[0] = oa[0].outchain;
          changearcsource(a, newState);
          break;
        case 0:
          oa[0] = oa[0].outchain;
          na[0] = na[0].outchain;
          freearc(nfa_, a);
          break;
        case 1:
          na[0] = na[0].outchain;
          break;
        default:
      }
    }
    while (oa[0] !== null) {
      const a: arc = oa[0];
      oa[0] = oa[0].outchain;
      changearcsource(a, newState);
    }
  }
}

export function copyouts(nfa_: nfa, oldState: state, newState: state): void {
  if (newState.nouts === 0) {
    let a: arc = null;
    for (a = oldState.outs; a !== null; a = a.outchain) {
      createarc(nfa_, a.type, a.co, newState, a.to);
    }
  }
}

export function cloneouts(nfa_: nfa, old: state, from: state, to: state, type: number): void {
  let a: arc = null;
  for (a = old.outs; a !== null; a = a.outchain) {
    newarc(nfa_, type, a.co, from, to);
  }
}

export function delsub(nfa_: nfa, lp: state, rp: state): void {
  rp.tmp = rp;
  deltraverse(nfa_, lp, lp);
  if (nfa_.v.err !== 0) {
    return;
  }
  rp.tmp = null;
  lp.tmp = null;
}

export function deltraverse(nfa_: nfa, leftend: state, s: state): void {
  let a: arc = null;
  let to: state = null;
  if (asObj(fns, nfa_.v.re.re_fns).stack_too_deep()) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 19;
    return;
  }
  if (s.nouts === 0) {
    return;
  }
  if (s.tmp !== null) {
    return;
  }
  s.tmp = s;
  while ((a = s.outs) !== null) {
    to = a.to;
    deltraverse(nfa_, leftend, to);
    if (nfa_.v.err !== 0) {
      return;
    }
    freearc(nfa_, a);
    if (to.nins === 0 && to.tmp === null) {
      freestate(nfa_, to);
    }
  }
  s.tmp = null;
}

export function dupnfa(nfa_: nfa, start: state, stop: state, from: state, to: state): void {
  if (start === stop) {
    newarc(nfa_, EMPTY, 0, from, to);
    return;
  }
  stop.tmp = to;
  duptraverse(nfa_, start, from);
  stop.tmp = null;
  cleartraverse(nfa_, start);
}

export function duptraverse(nfa_: nfa, s: state, stmp: state): void {
  let a: arc = null;
  if (asObj(fns, nfa_.v.re.re_fns).stack_too_deep()) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 19;
    return;
  }
  if (s.tmp !== null) {
    return;
  }
  s.tmp = stmp === null ? newstate(nfa_) : stmp;
  if (s.tmp === null) {
    return;
  }
  for (a = s.outs; a !== null && nfa_.v.err === 0; a = a.outchain) {
    duptraverse(nfa_, a.to, null);
    if (nfa_.v.err !== 0) {
      break;
    }
    cparc(nfa_, a, s.tmp, a.to.tmp);
  }
}

export function removeconstraints(nfa_: nfa, start: state, stop: state): void {
  if (start === stop) {
    return;
  }
  stop.tmp = stop;
  removetraverse(nfa_, start);
  stop.tmp = null;
  cleartraverse(nfa_, start);
}

export function removetraverse(nfa_: nfa, s: state): void {
  let a: arc = null;
  let oa: arc = null;
  if (asObj(fns, nfa_.v.re.re_fns).stack_too_deep()) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 19;
    return;
  }
  if (s.tmp !== null) {
    return;
  }
  s.tmp = s;
  for (a = s.outs; a !== null && nfa_.v.err === 0; a = oa) {
    removetraverse(nfa_, a.to);
    if (nfa_.v.err !== 0) {
      break;
    }
    oa = a.outchain;
    switch (a.type) {
      case PLAIN:
      case EMPTY:
      case CANTMATCH:
        break;
      case AHEAD:
      case BEHIND:
      case 94 /* '^' */:
      case 36 /* '$' */:
      case LACON:
        newarc(nfa_, EMPTY, 0, s, a.to);
        freearc(nfa_, a);
        break;
      default:
        nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 15;
        break;
    }
  }
}

export function cleartraverse(nfa_: nfa, s: state): void {
  let a: arc = null;
  if (asObj(fns, nfa_.v.re.re_fns).stack_too_deep()) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 19;
    return;
  }
  if (s.tmp === null) {
    return;
  }
  s.tmp = null;
  for (a = s.outs; a !== null; a = a.outchain) {
    cleartraverse(nfa_, a.to);
  }
}

export function single_color_transition(s1: state, s2: state): state {
  let a: arc = null;
  if (s1.nouts === 1 && s1.outs.type === EMPTY) {
    s1 = s1.outs.to;
  }
  if (s2.nins === 1 && s2.ins.type === EMPTY) {
    s2 = s2.ins.from;
  }
  if (s1 === s2) {
    return null;
  }
  if (s1.outs === null) {
    return null;
  }
  for (a = s1.outs; a !== null; a = a.outchain) {
    if (a.type !== PLAIN || a.to !== s2) {
      return null;
    }
  }
  return s1;
}

export function specialcolors(nfa_: nfa): void {
  if (nfa_.parent === null) {
    nfa_.bos[0] = pseudocolor(nfa_.cm);
    nfa_.bos[1] = pseudocolor(nfa_.cm);
    nfa_.eos[0] = pseudocolor(nfa_.cm);
    nfa_.eos[1] = pseudocolor(nfa_.cm);
  } else {
    nfa_.bos[0] = nfa_.parent.bos[0];
    nfa_.bos[1] = nfa_.parent.bos[1];
    nfa_.eos[0] = nfa_.parent.eos[0];
    nfa_.eos[1] = nfa_.parent.eos[1];
  }
}

export function optimize(nfa_: nfa, f: FILE): number {
  if (nfa_.flags & HASCANTMATCH) {
    removecantmatch(nfa_);
    nfa_.flags &= ~HASCANTMATCH;
  }
  cleanup(nfa_);
  fixempties(nfa_, f);
  fixconstraintloops(nfa_, f);
  pullback(nfa_, f);
  pushfwd(nfa_, f);
  cleanup(nfa_);
  return analyze(nfa_);
}

export function pullback(nfa_: nfa, f: FILE): void {
  let s: state = null;
  let nexts: state = null;
  let a: arc = null;
  let nexta: arc = null;
  const intermediates = [null] as Arr<state>;
  let progress: number = 0;
  do {
    progress = 0;
    for (s = nfa_.states; s !== null && nfa_.v.err === 0; s = nexts) {
      nexts = s.next;
      intermediates[0] = null;
      for (a = s.outs; a !== null && nfa_.v.err === 0; a = nexta) {
        nexta = a.outchain;
        if (a.type === 94 /* '^' */ || a.type === BEHIND) {
          if (pull(nfa_, a, intermediates)) {
            progress = 1;
          }
        }
      }
      while (intermediates[0] !== null) {
        const ns: state = intermediates[0].tmp;
        intermediates[0].tmp = null;
        intermediates[0] = ns;
      }
      if ((s.nins === 0 || s.nouts === 0) && s.flag === 0) {
        dropstate(nfa_, s);
      }
    }
    if (progress !== 0 && f !== null) {
      dumpnfa(nfa_, f);
    }
  } while (progress !== 0 && nfa_.v.err === 0);
  if (nfa_.v.err !== 0) {
    return;
  }
  for (a = nfa_.pre.outs; a !== null; a = nexta) {
    nexta = a.outchain;
    if (a.type === 94 /* '^' */) {
      newarc(nfa_, PLAIN, nfa_.bos[a.co], a.from, a.to);
      freearc(nfa_, a);
    }
  }
}

export function pull(nfa_: nfa, con: arc, intermediates: Arr<state>): number {
  let from: state = con.from;
  const to: state = con.to;
  let a: arc = null;
  let nexta: arc = null;
  let s: state = null;
  if (from.flag) {
    return 0;
  }
  if (from.nins === 0) {
    freearc(nfa_, con);
    return 1;
  }
  if (from.nouts > 1) {
    s = newstate(nfa_);
    if (nfa_.v.err !== 0) {
      return 0;
    }
    copyins(nfa_, from, s);
    cparc(nfa_, con, s, to);
    freearc(nfa_, con);
    if (nfa_.v.err !== 0) {
      return 0;
    }
    from = s;
    con = from.outs;
  }
  for (a = from.ins; a !== null && nfa_.v.err === 0; a = nexta) {
    nexta = a.inchain;
    switch (combine(nfa_, con, a)) {
      case INCOMPATIBLE:
        freearc(nfa_, a);
        break;
      case SATISFIED:
        break;
      case COMPATIBLE:
        for (s = intermediates[0]; s !== null; s = s.tmp) {
          if (s.ins.from === a.from && s.outs.to === to) {
            break;
          }
        }
        if (s === null) {
          s = newstate(nfa_);
          if (nfa_.v.err !== 0) {
            return 0;
          }
          s.tmp = intermediates[0];
          intermediates[0] = s;
        }
        cparc(nfa_, con, a.from, s);
        cparc(nfa_, a, s, to);
        freearc(nfa_, a);
        break;
      case REPLACEARC:
        newarc(nfa_, a.type, con.co, a.from, to);
        freearc(nfa_, a);
        break;
      default:
        break;
    }
  }
  moveins(nfa_, from, to);
  freearc(nfa_, con);
  return 1;
}

export function pushfwd(nfa_: nfa, f: FILE): void {
  let s: state = null;
  let nexts: state = null;
  let a: arc = null;
  let nexta: arc = null;
  const intermediates = [null] as Arr<state>;
  let progress: number = 0;
  do {
    progress = 0;
    for (s = nfa_.states; s !== null && nfa_.v.err === 0; s = nexts) {
      nexts = s.next;
      intermediates[0] = null;
      for (a = s.ins; a !== null && nfa_.v.err === 0; a = nexta) {
        nexta = a.inchain;
        if (a.type === 36 /* '$' */ || a.type === AHEAD) {
          if (push(nfa_, a, intermediates)) {
            progress = 1;
          }
        }
      }
      while (intermediates[0] !== null) {
        const ns: state = intermediates[0].tmp;
        intermediates[0].tmp = null;
        intermediates[0] = ns;
      }
      if ((s.nins === 0 || s.nouts === 0) && s.flag === 0) {
        dropstate(nfa_, s);
      }
    }
    if (progress !== 0 && f !== null) {
      dumpnfa(nfa_, f);
    }
  } while (progress !== 0 && nfa_.v.err === 0);
  if (nfa_.v.err !== 0) {
    return;
  }
  for (a = nfa_.post.ins; a !== null; a = nexta) {
    nexta = a.inchain;
    if (a.type === 36 /* '$' */) {
      newarc(nfa_, PLAIN, nfa_.eos[a.co], a.from, a.to);
      freearc(nfa_, a);
    }
  }
}

export function push(nfa_: nfa, con: arc, intermediates: Arr<state>): number {
  const from: state = con.from;
  let to: state = con.to;
  let a: arc = null;
  let nexta: arc = null;
  let s: state = null;
  if (to.flag) {
    return 0;
  }
  if (to.nouts === 0) {
    freearc(nfa_, con);
    return 1;
  }
  if (to.nins > 1) {
    s = newstate(nfa_);
    if (nfa_.v.err !== 0) {
      return 0;
    }
    copyouts(nfa_, to, s);
    cparc(nfa_, con, from, s);
    freearc(nfa_, con);
    if (nfa_.v.err !== 0) {
      return 0;
    }
    to = s;
    con = to.ins;
  }
  for (a = to.outs; a !== null && nfa_.v.err === 0; a = nexta) {
    nexta = a.outchain;
    switch (combine(nfa_, con, a)) {
      case INCOMPATIBLE:
        freearc(nfa_, a);
        break;
      case SATISFIED:
        break;
      case COMPATIBLE:
        for (s = intermediates[0]; s !== null; s = s.tmp) {
          if (s.ins.from === from && s.outs.to === a.to) {
            break;
          }
        }
        if (s === null) {
          s = newstate(nfa_);
          if (nfa_.v.err !== 0) {
            return 0;
          }
          s.tmp = intermediates[0];
          intermediates[0] = s;
        }
        cparc(nfa_, con, s, a.to);
        cparc(nfa_, a, from, s);
        freearc(nfa_, a);
        break;
      case REPLACEARC:
        newarc(nfa_, a.type, con.co, from, a.to);
        freearc(nfa_, a);
        break;
      default:
        break;
    }
  }
  moveouts(nfa_, to, from);
  freearc(nfa_, con);
  return 1;
}

export function combine(nfa_: nfa, con: arc, a: arc): number {
  switch (con.type << 8 | a.type) {
    case 24176:
    case 9328:
      return INCOMPATIBLE;
      break;
    case 24944:
    case 29296:
      if (con.co === a.co) {
        return SATISFIED;
      }
      if (con.co === RAINBOW) {
        if ((colordesc.at(nfa_.cm.cd, a.co).flags & PSEUDO) === 0) {
          return SATISFIED;
        }
      } else if (a.co === RAINBOW) {
        if (colordesc.at(nfa_.cm.cd, con.co).flags & PSEUDO) {
          return INCOMPATIBLE;
        }
        return REPLACEARC;
      }
      return INCOMPATIBLE;
      break;
    case 24158:
    case 9252:
      if (con.co === a.co) {
        return SATISFIED;
      }
      return INCOMPATIBLE;
      break;
    case 24929:
    case 29298:
      if (con.co === a.co) {
        return SATISFIED;
      }
      if (con.co === RAINBOW) {
        if ((colordesc.at(nfa_.cm.cd, a.co).flags & PSEUDO) === 0) {
          return SATISFIED;
        }
      } else if (a.co === RAINBOW) {
        if (colordesc.at(nfa_.cm.cd, con.co).flags & PSEUDO) {
          return INCOMPATIBLE;
        }
        return REPLACEARC;
      }
      return INCOMPATIBLE;
      break;
    case 24178:
    case 29278:
    case 9313:
    case 24868:
      return INCOMPATIBLE;
      break;
    case 24100:
    case 24161:
    case 29220:
    case 29281:
    case 9310:
    case 9330:
    case 24926:
    case 24946:
    case 24140:
    case 29260:
    case 9292:
    case 24908:
      return COMPATIBLE;
      break;
  }
  return INCOMPATIBLE;
}

export function fixempties(nfa_: nfa, f: FILE): void {
  let s: state = null;
  let s2: state = null;
  let nexts: state = null;
  let a: arc = null;
  let nexta: arc = null;
  let totalinarcs: number = 0;
  let inarcsorig: Arr<arc> = null;
  let arcarray: Arr<arc> = null;
  let arccount: number = 0;
  let prevnins: number = 0;
  let nskip: number = 0;
  for (s = nfa_.states; s !== null && nfa_.v.err === 0; s = nexts) {
    nexts = s.next;
    if (s.flag !== 0 || s.nouts !== 1) {
      continue;
    }
    a = s.outs;
    if (a.type !== EMPTY) {
      continue;
    }
    if (s !== a.to) {
      moveins(nfa_, s, a.to);
    }
    dropstate(nfa_, s);
  }
  for (s = nfa_.states; s !== null && nfa_.v.err === 0; s = nexts) {
    nexts = s.next;
    if (s.flag !== 0 || s.nins !== 1) {
      continue;
    }
    a = s.ins;
    if (a.type !== EMPTY) {
      continue;
    }
    if (s !== a.from) {
      moveouts(nfa_, s, a.from);
    }
    dropstate(nfa_, s);
  }
  if (nfa_.v.err !== 0) {
    return;
  }
  inarcsorig = newArray(nfa_.nstates, null);
  if (inarcsorig === null) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 12;
    return;
  }
  totalinarcs = 0;
  for (s = nfa_.states; s !== null; s = s.next) {
    inarcsorig[s.no] = s.ins;
    totalinarcs += s.nins;
  }
  arcarray = newArray(totalinarcs, null);
  if (arcarray === null) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 12;
    pfree(inarcsorig);
    return;
  }
  for (s = nfa_.states; s !== null && nfa_.v.err === 0; s = s.next) {
    if (s.flag === 0 && hasnonemptyout(s) === 0) {
      continue;
    }
    arccount = 0;
    for (s2 = emptyreachable(nfa_, s, s, inarcsorig); s2 !== s; s2 = nexts) {
      for (a = inarcsorig[s2.no]; a !== null; a = a.inchain) {
        if (a.type !== EMPTY) {
          arcarray[arccount++] = a;
        }
      }
      nexts = s2.tmp;
      s2.tmp = null;
    }
    s.tmp = null;
    prevnins = s.nins;
    mergeins(nfa_, s, arcarray, arccount);
    nskip = s.nins - prevnins;
    a = s.ins;
    while (nskip-- > 0) {
      a = a.inchain;
    }
    inarcsorig[s.no] = a;
  }
  pfree(arcarray);
  pfree(inarcsorig);
  if (nfa_.v.err !== 0) {
    return;
  }
  for (s = nfa_.states; s !== null; s = s.next) {
    for (a = s.outs; a !== null; a = nexta) {
      nexta = a.outchain;
      if (a.type === EMPTY) {
        freearc(nfa_, a);
      }
    }
  }
  for (s = nfa_.states; s !== null; s = nexts) {
    nexts = s.next;
    if ((s.nins === 0 || s.nouts === 0) && s.flag === 0) {
      dropstate(nfa_, s);
    }
  }
  if (f !== null) {
    dumpnfa(nfa_, f);
  }
}

export function emptyreachable(nfa_: nfa, s: state, lastfound: state, inarcsorig: Arr<arc>): state {
  let a: arc = null;
  if (asObj(fns, nfa_.v.re.re_fns).stack_too_deep()) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 19;
    return lastfound;
  }
  s.tmp = lastfound;
  lastfound = s;
  for (a = inarcsorig[s.no]; a !== null; a = a.inchain) {
    if (a.type === EMPTY && a.from.tmp === null) {
      lastfound = emptyreachable(nfa_, a.from, lastfound, inarcsorig);
    }
  }
  return lastfound;
}

export function isconstraintarc(a: arc): number {
  switch (a.type) {
    case 94 /* '^' */:
    case 36 /* '$' */:
    case BEHIND:
    case AHEAD:
    case LACON:
      return 1;
  }
  return 0;
}

export function hasconstraintout(s: state): number {
  let a: arc = null;
  for (a = s.outs; a !== null; a = a.outchain) {
    if (isconstraintarc(a)) {
      return 1;
    }
  }
  return 0;
}

export function fixconstraintloops(nfa_: nfa, f: FILE): void {
  let s: state = null;
  let nexts: state = null;
  let a: arc = null;
  let nexta: arc = null;
  let hasconstraints: number = 0;
  hasconstraints = 0;
  for (s = nfa_.states; s !== null && nfa_.v.err === 0; s = nexts) {
    nexts = s.next;
    for (a = s.outs; a !== null && nfa_.v.err === 0; a = nexta) {
      nexta = a.outchain;
      if (isconstraintarc(a)) {
        if (a.to === s) {
          freearc(nfa_, a);
        } else {
          hasconstraints = 1;
        }
      }
    }
    if (s.nouts === 0 && s.flag === 0) {
      dropstate(nfa_, s);
    }
  }
  if (nfa_.v.err !== 0 || hasconstraints === 0) {
    return;
  }
  restart$again: for (;;) {
    for (s = nfa_.states; s !== null && nfa_.v.err === 0; s = s.next) {
      if (findconstraintloop(nfa_, s)) {
        continue restart$again;
      }
    }
    if (nfa_.v.err !== 0) {
      return;
    }
    for (s = nfa_.states; s !== null; s = nexts) {
      nexts = s.next;
      s.tmp = null;
      if ((s.nins === 0 || s.nouts === 0) && s.flag === 0) {
        dropstate(nfa_, s);
      }
    }
    if (f !== null) {
      dumpnfa(nfa_, f);
    }
    break;
  }
}

export function findconstraintloop(nfa_: nfa, s: state): number {
  let a: arc = null;
  if (asObj(fns, nfa_.v.re.re_fns).stack_too_deep()) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 19;
    return 1;
  }
  if (s.tmp !== null) {
    if (s.tmp === s) {
      return 0;
    }
    breakconstraintloop(nfa_, s);
    return 1;
  }
  for (a = s.outs; a !== null; a = a.outchain) {
    if (isconstraintarc(a)) {
      const sto: state = a.to;
      s.tmp = sto;
      if (findconstraintloop(nfa_, sto)) {
        return 1;
      }
    }
  }
  s.tmp = s;
  return 0;
}

export function breakconstraintloop(nfa_: nfa, sinitial: state): void {
  let s: state = null;
  let shead: state = null;
  let stail: state = null;
  let sclone: state = null;
  let nexts: state = null;
  let refarc: arc = null;
  let a: arc = null;
  let nexta: arc = null;
  refarc = null;
  s = sinitial;
  do {
    nexts = s.tmp;
    if (refarc === null) {
      let narcs: number = 0;
      for (a = s.outs; a !== null; a = a.outchain) {
        if (a.to === nexts && isconstraintarc(a) !== 0) {
          refarc = a;
          narcs++;
        }
      }
      if (narcs > 1) {
        refarc = null;
      }
    }
    s = nexts;
  } while (s !== sinitial);
  if (refarc) {
    shead = refarc.from;
    stail = refarc.to;
  } else {
    shead = sinitial;
    stail = sinitial.tmp;
  }
  for (s = nfa_.states; s !== null; s = s.next) {
    s.tmp = null;
  }
  sclone = newstate(nfa_);
  if (sclone === null) {
    return;
  }
  clonesuccessorstates(nfa_, stail, sclone, shead, refarc, null, null, nfa_.nstates);
  if (nfa_.v.err !== 0) {
    return;
  }
  if (sclone.nouts === 0) {
    freestate(nfa_, sclone);
    sclone = null;
  }
  for (a = shead.outs; a !== null; a = nexta) {
    nexta = a.outchain;
    if (a.to === stail && isconstraintarc(a) !== 0) {
      if (sclone) {
        cparc(nfa_, a, shead, sclone);
      }
      freearc(nfa_, a);
      if (nfa_.v.err !== 0) {
        break;
      }
    }
  }
}

export function clonesuccessorstates(nfa_: nfa, ssource: state, sclone: state, spredecessor: state, refarc: arc, curdonemap: Ptr, outerdonemap: Ptr, nstates: number): void {
  let donemap: Ptr = null;
  let a: arc = null;
  if (asObj(fns, nfa_.v.re.re_fns).stack_too_deep()) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 19;
    return;
  }
  donemap = curdonemap;
  if (donemap === null) {
    donemap = palloc_extended(nstates * 1, 0x2);
    if (donemap === null) {
      nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 12;
      return;
    }
    if (outerdonemap !== null) {
      memcpy(donemap, outerdonemap, nstates * 1);
    } else {
      memset(donemap, 0, nstates * 1);
      donemap.$m.i8[donemap.$o + spredecessor.no] = 1;
    }
  }
  donemap.$m.i8[donemap.$o + ssource.no] = 1;
  for (a = ssource.outs; a !== null && nfa_.v.err === 0; a = a.outchain) {
    const sto: state = a.to;
    if (isconstraintarc(a) !== 0 && hasconstraintout(sto) !== 0) {
      let prevclone: state = null;
      let canmerge: number = 0;
      let a2: arc = null;
      if (donemap.$m.i8[donemap.$o + sto.no] !== 0) {
        continue;
      }
      prevclone = null;
      for (a2 = sclone.outs; a2 !== null; a2 = a2.outchain) {
        if (a2.to.tmp === sto) {
          prevclone = a2.to;
          break;
        }
      }
      if (refarc !== null && a.type === refarc.type && a.co === refarc.co) {
        canmerge = 1;
      } else {
        let s: state = null;
        canmerge = 0;
        for (s = sclone; s.ins; s = s.ins.from) {
          if (s.nins === 1 && a.type === s.ins.type && a.co === s.ins.co) {
            canmerge = 1;
            break;
          }
        }
      }
      if (canmerge) {
        if (prevclone) {
          dropstate(nfa_, prevclone);
        }
        clonesuccessorstates(nfa_, sto, sclone, spredecessor, refarc, donemap, outerdonemap, nstates);
      } else if (prevclone) {
        cparc(nfa_, a, sclone, prevclone);
      } else {
        let stoclone: state = null;
        stoclone = newstate(nfa_);
        if (stoclone === null) {
          break;
        }
        stoclone.tmp = sto;
        cparc(nfa_, a, sclone, stoclone);
      }
    } else {
      cparc(nfa_, a, sclone, sto);
    }
  }
  if (curdonemap === null) {
    for (a = sclone.outs; a !== null && nfa_.v.err === 0; a = a.outchain) {
      const stoclone: state = a.to;
      const sto: state = stoclone.tmp;
      if (sto !== null) {
        stoclone.tmp = null;
        clonesuccessorstates(nfa_, sto, stoclone, spredecessor, refarc, null, donemap, nstates);
      }
    }
    pfree(donemap);
  }
}

export function removecantmatch(nfa_: nfa): void {
  let s: state = null;
  for (s = nfa_.states; s !== null; s = s.next) {
    let a: arc = null;
    let nexta: arc = null;
    for (a = s.outs; a !== null; a = nexta) {
      nexta = a.outchain;
      if (a.type === CANTMATCH) {
        freearc(nfa_, a);
        if (nfa_.v.err !== 0) {
          return;
        }
      }
    }
  }
}

export function cleanup(nfa_: nfa): void {
  let s: state = null;
  let nexts: state = null;
  let n: number = 0;
  if (nfa_.v.err !== 0) {
    return;
  }
  markreachable(nfa_, nfa_.pre, null, nfa_.pre);
  markcanreach(nfa_, nfa_.post, nfa_.pre, nfa_.post);
  for (s = nfa_.states; s !== null && nfa_.v.err === 0; s = nexts) {
    nexts = s.next;
    if (s.tmp !== nfa_.post && s.flag === 0) {
      dropstate(nfa_, s);
    }
  }
  cleartraverse(nfa_, nfa_.pre);
  n = 0;
  for (s = nfa_.states; s !== null; s = s.next) {
    s.no = n++;
  }
  nfa_.nstates = n;
}

export function markreachable(nfa_: nfa, s: state, okay: state, mark: state): void {
  let a: arc = null;
  if (asObj(fns, nfa_.v.re.re_fns).stack_too_deep()) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 19;
    return;
  }
  if (s.tmp !== okay) {
    return;
  }
  s.tmp = mark;
  for (a = s.outs; a !== null; a = a.outchain) {
    markreachable(nfa_, a.to, okay, mark);
  }
}

export function markcanreach(nfa_: nfa, s: state, okay: state, mark: state): void {
  let a: arc = null;
  if (asObj(fns, nfa_.v.re.re_fns).stack_too_deep()) {
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 19;
    return;
  }
  if (s.tmp !== okay) {
    return;
  }
  s.tmp = mark;
  for (a = s.ins; a !== null; a = a.inchain) {
    markcanreach(nfa_, a.from, okay, mark);
  }
}

export function analyze(nfa_: nfa): number {
  let a: arc = null;
  let aa: arc = null;
  if (nfa_.v.err !== 0) {
    return 0;
  }
  if (nfa_.pre.outs === null) {
    return REG_UIMPOSSIBLE;
  }
  checkmatchall(nfa_);
  for (a = nfa_.pre.outs; a !== null; a = a.outchain) {
    for (aa = a.to.outs; aa !== null; aa = aa.outchain) {
      if (aa.to === nfa_.post) {
        return REG_UEMPTYMATCH;
      }
    }
  }
  return 0;
}

export function checkmatchall(nfa_: nfa): void {
  let haspaths: Arr<Arr<boolean>> = null;
  let s: state = null;
  let i: number = 0;
  if (nfa_.nstates > DUPINF * 2) {
    return;
  }
  for (s = nfa_.states; s !== null; s = s.next) {
    let a: arc = null;
    for (a = s.outs; a !== null; a = a.outchain) {
      if (a.type !== PLAIN) {
        return;
      }
      if (a.co !== RAINBOW) {
        if (colordesc.at(nfa_.cm.cd, a.co).flags & PSEUDO) {
          if (s === nfa_.pre && (a.co === nfa_.bos[0] || a.co === nfa_.bos[1])) {
          } else if (a.to === nfa_.post && (a.co === nfa_.eos[0] || a.co === nfa_.eos[1])) {
          } else {
            return;
          }
        } else {
          return;
        }
      }
    }
  }
  if (!check_out_colors_match(nfa_.pre, RAINBOW, nfa_.bos[0]) || !check_out_colors_match(nfa_.pre, RAINBOW, nfa_.bos[1]) || !check_in_colors_match(nfa_.post, RAINBOW, nfa_.eos[0]) || !check_in_colors_match(nfa_.post, RAINBOW, nfa_.eos[1])) {
    return;
  }
  haspaths = newArray(nfa_.nstates, null);
  if (haspaths === null) {
    return;
  }
  fillAs(haspaths, "ptr", 0, nfa_.nstates * 8);
  if (checkmatchall_recurse(nfa_, nfa_.pre, haspaths)) {
    let haspath: Arr<boolean> = haspaths[nfa_.pre.no];
    let minmatch: number = 0;
    let maxmatch: number = 0;
    let morematch: number = 0;
    for (minmatch = 0; minmatch <= DUPINF + 1; minmatch++) {
      if (haspath[minmatch]) {
        break;
      }
    }
    for (maxmatch = minmatch; maxmatch < DUPINF + 1; maxmatch++) {
      if (!haspath[maxmatch + 1]) {
        break;
      }
    }
    for (morematch = maxmatch + 1; morematch <= DUPINF + 1; morematch++) {
      if (haspath[morematch]) {
        haspath = null;
        break;
      }
    }
    if (haspath !== null) {
      nfa_.minmatchall = minmatch - 1;
      nfa_.maxmatchall = maxmatch - 1;
      nfa_.flags |= MATCHALL;
    }
  }
  for (i = 0; i < nfa_.nstates; i++) {
    if (haspaths[i] !== null) {
      pfree(haspaths[i]);
    }
  }
  pfree(haspaths);
}

export function checkmatchall_recurse(nfa_: nfa, s: state, haspaths: Arr<Arr<boolean>>): boolean {
  let result: boolean = false;
  let foundloop: boolean = false;
  let haspath: Arr<boolean> = null;
  let a: arc = null;
  if (asObj(fns, nfa_.v.re.re_fns).stack_too_deep()) {
    return false;
  }
  CHECK_FOR_INTERRUPTS();
  haspath = newArray(258, false);
  if (haspath === null) {
    return false;
  }
  fillAs(haspath, "bool", 0, 258);
  s.tmp = s;
  for (a = s.outs; a !== null; a = a.outchain) {
    if (a.co !== RAINBOW) {
      continue;
    }
    if (a.to === nfa_.post) {
      result = true;
      haspath[0] = true;
    } else if (a.to === s) {
      foundloop = true;
    } else if (a.to.tmp !== null) {
      result = false;
      break;
    } else {
      let nexthaspath: Arr<boolean> = null;
      let i: number = 0;
      if (haspaths[a.to.no] === null) {
        result = checkmatchall_recurse(nfa_, a.to, haspaths);
        if (!result) {
          break;
        }
      } else {
        result = true;
      }
      nexthaspath = haspaths[a.to.no];
      if (nexthaspath[DUPINF] !== nexthaspath[DUPINF + 1]) {
        result = false;
        break;
      }
      for (i = 0; i < DUPINF; i++) {
        haspath[i + 1] = (+haspath[i + 1] | +nexthaspath[i]) !== 0;
      }
      haspath[DUPINF + 1] = (+haspath[DUPINF + 1] | +nexthaspath[DUPINF + 1]) !== 0;
    }
  }
  if (result && foundloop) {
    let i: number = 0;
    for (i = 0; i <= DUPINF; i++) {
      if (haspath[i]) {
        break;
      }
    }
    for (i++; i <= DUPINF + 1; i++) {
      haspath[i] = true;
    }
  }
  haspaths[s.no] = haspath;
  s.tmp = null;
  return result;
}

export function check_out_colors_match(s: state, co1: color, co2: color): boolean {
  let result: boolean = true;
  let a: arc = null;
  for (a = s.outs; a !== null; a = a.outchain) {
    if (a.co === co1) {
      a.to.tmp = a.to;
    }
  }
  for (a = s.outs; a !== null; a = a.outchain) {
    if (a.co === co2) {
      if (a.to.tmp !== null) {
        a.to.tmp = null;
      } else {
        result = false;
      }
    }
  }
  for (a = s.outs; a !== null; a = a.outchain) {
    if (a.co === co1) {
      if (a.to.tmp !== null) {
        result = false;
        a.to.tmp = null;
      }
    }
  }
  return result;
}

export function check_in_colors_match(s: state, co1: color, co2: color): boolean {
  let result: boolean = true;
  let a: arc = null;
  for (a = s.ins; a !== null; a = a.inchain) {
    if (a.co === co1) {
      a.from.tmp = a.from;
    }
  }
  for (a = s.ins; a !== null; a = a.inchain) {
    if (a.co === co2) {
      if (a.from.tmp !== null) {
        a.from.tmp = null;
      } else {
        result = false;
      }
    }
  }
  for (a = s.ins; a !== null; a = a.inchain) {
    if (a.co === co1) {
      if (a.from.tmp !== null) {
        result = false;
        a.from.tmp = null;
      }
    }
  }
  return result;
}

export function compact(nfa_: nfa, cnfa_: cnfa): void {
  let s: state = null;
  let a: arc = null;
  let nstates: number = 0;
  let narcs: number = 0;
  let ca: carc = null;
  let first: carc = null;
  nstates = 0;
  narcs = 0;
  for (s = nfa_.states; s !== null; s = s.next) {
    nstates++;
    narcs += s.nouts + 1;
  }
  cnfa_.stflags = palloc_extended(nstates * 1, 0x2);
  cnfa_.states = newArray(nstates, null);
  cnfa_.arcs = allocObjs(carc, narcs);
  if (cnfa_.stflags === null || cnfa_.states === null || cnfa_.arcs === null) {
    if (cnfa_.stflags !== null) {
      pfree(cnfa_.stflags);
    }
    if (cnfa_.states !== null) {
      pfree(cnfa_.states);
    }
    if (cnfa_.arcs !== null) {
      pfree(cnfa_.arcs);
    }
    nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 12;
    return;
  }
  cnfa_.nstates = nstates | 0;
  cnfa_.pre = nfa_.pre.no;
  cnfa_.post = nfa_.post.no;
  cnfa_.bos[0] = nfa_.bos[0];
  cnfa_.bos[1] = nfa_.bos[1];
  cnfa_.eos[0] = nfa_.eos[0];
  cnfa_.eos[1] = nfa_.eos[1];
  cnfa_.ncolors = maxcolor(nfa_.cm) + 1;
  cnfa_.flags = nfa_.flags;
  cnfa_.minmatchall = nfa_.minmatchall;
  cnfa_.maxmatchall = nfa_.maxmatchall;
  ca = cnfa_.arcs;
  for (s = nfa_.states; s !== null; s = s.next) {
    cnfa_.stflags.$put(s.no, 0);
    cnfa_.states[s.no] = ca;
    first = ca;
    for (a = s.outs; a !== null; a = a.outchain) {
      switch (a.type) {
        case PLAIN:
          ca.co = a.co;
          ca.to = a.to.no;
          ca = carc.at(ca, 1);
          break;
        case LACON:
          if (a.co > MAX_COLOR - cnfa_.ncolors) {
            nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 20;
            return;
          }
          ca.co = toInt16(cnfa_.ncolors + a.co);
          ca.to = a.to.no;
          ca = carc.at(ca, 1);
          cnfa_.flags |= HASLACONS;
          break;
        default:
          nfa_.v.nexttype = 101 /* 'e' */, nfa_.v.err = nfa_.v.err ? nfa_.v.err : 15;
          return;
      }
    }
    carcsort(first, indexOf(ca) - indexOf(first));
    ca.co = COLORLESS;
    ca.to = 0;
    ca = carc.at(ca, 1);
  }
  for (a = nfa_.pre.outs; a !== null; a = a.outchain) {
    cnfa_.stflags.$put(a.to.no, CNFA_NOPROGRESS);
  }
  cnfa_.stflags.$put(nfa_.pre.no, CNFA_NOPROGRESS);
}

export function carcsort(first: carc, n: number): void {
  if (n > 1) {
    pg_qsort(first, n, carc.$size, carc_cmp);
  }
}

export function carc_cmp(a: any, b: any): number {
  const aa: carc = a;
  const bb: carc = b;
  if (aa.co < bb.co) {
    return -1;
  }
  if (aa.co > bb.co) {
    return 1;
  }
  if (aa.to < bb.to) {
    return -1;
  }
  if (aa.to > bb.to) {
    return 1;
  }
  return 0;
}

export function freecnfa(cnfa_: cnfa): void {
  pfree(cnfa_.stflags);
  pfree(cnfa_.states);
  pfree(cnfa_.arcs);
  cnfa_.nstates = 0;
}

export function dumpnfa(nfa_: nfa, f: FILE): void {

}

// forward declarations, up here so forward datatypes etc. are defined early
// === regcomp.c ===
// === regc_lex.c ===
// === regc_color.c ===
// === regc_nfa.c ===
// destroys arc
// constraint satisfied
// compatible but not satisfied yet
// replace arc's color with constraint color
// === regc_cvec.c ===
// === regc_pg_locale.c ===
// === regc_locale.c ===
// internal variables, bundled for easy passing around
// scan pointer into string
// end of string
// error code (0 if none)
// copy of compile flags
// type of previous token
// type of next token
// value (if any) of next token
// lexical context type (see regc_lex.c)
// subexpression count
// subRE pointer vector
// length of vector
// initial vector, enough for most
// the NFA
// character color map
// color of newline
// state in nfa holding word-char outarcs
// subexpression tree
// all tree nodes allocated
// any free tree nodes
// number of tree nodes, plus one
// interface cvec
// utility cvec
// lookaround-constraint vector
// size of lacons[]; note that only slots
// numbered 1 .. nlacons-1 are used
// approx. space used for compilation
// parsing macros; most know that `v' is the struct vars pointer
// advance by one token
// is next token this?
// if next is this, swallow it
// have we seen an error yet?
// record an error
// if error seen, return
// NOERR with retval
// NOERR with retval
// error if c false
// note visible condition
// token type codes, some also used as NFA arc types
// no token present
// end of string
// ordinary character
// digit (in bound)
// back reference
// start of [.
// start of [=
// start of [:
// end of [. [= [:
// char class shorthand escape
// complement char class shorthand escape
// - within [] which might be range delim.
// lookaround constraint subRE
// color-lookahead arc
// color-lookbehind arc
// word boundary constraint
// non-word-boundary constraint
// arc that cannot match anything
// beginning of string (even if not BOL)
// end of string (even if not EOL)
// is an arc colored, and hence should belong to a color chain?
// the test on "co" eliminates RAINBOW arcs, which we don't bother to chain
// static function list
export const functions: fns = struct(fns, { free: rfree, stack_too_deep: rstacktoodeep });

// regfree insides

// check for stack getting dangerously deep

/**
 * pg_regcomp - compile regular expression
 *
 * Note: on failure, no resources remain allocated, so pg_regfree()
 * need not be applied to re.
 */
export function pg_regcomp(re: pg_regex_t, string: Arr<chr>, len: number, flags: number, collation: Oid): number {
  const var_ = new vars();
  const v: vars = var_;
  let g: guts = null;
  let i: number = 0;
  let j: number = 0;
  const debug: FILE = null;
  // sanity checks
  if (re === null || string === null) {
    return REG_INVARG;
  }
  if ((flags & REG_QUOTE) !== 0 && (flags & (REG_ADVANCED | REG_EXPANDED | REG_NEWLINE)) !== 0) {
    return REG_INVARG;
  }
  if ((flags & REG_EXTENDED) === 0 && (flags & REG_ADVF) !== 0) {
    return REG_INVARG;
  }
  // Initialize locale-dependent support
  pg_set_regex_collation(collation);
  // initial setup (after which freev() is callable)
  v.re = re;
  v.now = string;
  v.stop = subArr(v.now, len);
  v.err = 0;
  v.cflags = flags;
  v.nsubexp = 0;
  v.subs = v.sub10;
  v.nsubs = 10;
  for (j = 0; j < v.nsubs; j++) {
    v.subs[j] = null;
  }
  v.nfa = null;
  v.cm = null;
  v.nlcolor = COLORLESS;
  v.wordchrs = null;
  v.tree = null;
  v.treechain = null;
  v.treefree = null;
  v.cv = null;
  v.cv2 = null;
  v.lacons = null;
  v.nlacons = 0;
  v.spaceused = 0;
  re.re_magic = REMAGIC;
  re.re_info = 0; // bits get set during parse
  re.re_csize = 4;
  re.re_collation = collation;
  re.re_guts = null;
  re.re_fns = rawOf(functions);
  // more complex setup, malloced things
  re.re_guts = new guts();
  if (re.re_guts === null) {
    return freev(v, REG_ESPACE);
  }
  g = asObj(guts, re.re_guts);
  g.tree = null;
  initcm(v, g.cmap);
  v.cm = g.cmap;
  g.lacons = null;
  g.nlacons = 0;
  g.search.nstates = 0;
  v.nfa = newnfa(v, v.cm, null);
  {
    if (v.err !== 0) {
      return freev(v, v.err);
    }
  }
  // set up a reasonably-sized transient cvec for getcvec usage
  v.cv = newcvec(100, 20);
  if (v.cv === null) {
    return freev(v, REG_ESPACE);
  }
  // parsing
  lexstart(v); // also handles prefixes
  if ((v.cflags & REG_NLSTOP) !== 0 || (v.cflags & REG_NLANCH) !== 0) {
    // assign newline a unique color
    v.nlcolor = subcolor(v.cm, newline());
    okcolors(v.nfa, v.cm);
  }
  {
    if (v.err !== 0) {
      return freev(v, v.err);
    }
  }
  v.tree = parse(v, EOS, PLAIN, v.nfa.init, v.nfa.final); // even if error; ISERR() => SEE(EOS)
  {
    if (v.err !== 0) {
      return freev(v, v.err);
    }
  }
  // finish setup of nfa and its subre tree
  specialcolors(v.nfa);
  {
    if (v.err !== 0) {
      return freev(v, v.err);
    }
  }
  if (v.cflags & REG_NOSUB) {
    removecaptures(v, v.tree);
  }
  v.ntree = numst(v.tree, 1);
  markst(v.tree);
  cleanst(v);
  // build compacted NFAs for tree and lacons
  re.re_info = or64(re.re_info, nfatree(v, v.tree, debug));
  {
    if (v.err !== 0) {
      return freev(v, v.err);
    }
  }
  for (i = 1; i < v.nlacons; i++) {
    const lasub: subre_ = subre_.at(v.lacons, i);
    // Prepend .* to pattern if it's a lookbehind LACON
    nfanode(v, lasub, +((lasub.latype & 2) === 0), debug);
  }
  {
    if (v.err !== 0) {
      return freev(v, v.err);
    }
  }
  if (v.tree.flags & SHORTER) {
    v.re.re_info = or64(v.re.re_info, 8192);
  }
  // build compacted NFAs for tree, lacons, fast search
  // can sacrifice main NFA now, so use it as work area
  optimize(v.nfa, debug);
  {
    if (v.err !== 0) {
      return freev(v, v.err);
    }
  }
  makesearch(v, v.nfa);
  {
    if (v.err !== 0) {
      return freev(v, v.err);
    }
  }
  compact(v.nfa, g.search);
  {
    if (v.err !== 0) {
      return freev(v, v.err);
    }
  }
  // looks okay, package it up
  re.re_nsub = v.nsubexp;
  v.re = null; // freev no longer frees re
  g.magic = GUTSMAGIC;
  g.cflags = v.cflags;
  g.info = re.re_info;
  g.nsub = re.re_nsub;
  g.tree = v.tree;
  v.tree = null;
  g.ntree = v.ntree;
  g.compare = v.cflags & REG_ICASE ? casecmp : cmp;
  g.lacons = v.lacons;
  v.lacons = null;
  g.nlacons = v.nlacons;
  return freev(v, 0);
}

/** moresubs - enlarge subRE vector */
export function moresubs(v: vars, wanted: number): void {
  let p$: Arr<subre_> = null, p = 0;
  let n: number = 0;
  n = Math.trunc(wanted * 3 / 2) + 1;
  // n is bounded by the number of states, so no chance of overflow here
  if (samePtr(v.subs, v.sub10)) {
    p$ = newArray(n, null), p = 0;
    if (p$ !== null) {
      copyAs(subArr(p$, p), "ptr", v.subs, "ptr", v.nsubs * 8);
    }
  } else {
    p$ = reallocArr(v.subs, "ptr", n * 8), p = 0;
  }
  if (p$ === null) {
    v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 12;
    return;
  }
  v.subs = subArr(p$, p);
  for (p$ = v.subs, p = v.nsubs; v.nsubs < n; p++, v.nsubs++) {
    p$[p] = null;
  }
}

/**
 * freev - free vars struct's substructures where necessary
 *
 * Optionally does error-number setting, and always returns error code
 * (if any), to make error-handling code terser.
 */
export function freev(v: vars, err: number): number {
  if (v.re !== null) {
    rfree(v.re);
  }
  if (!samePtr(v.subs, v.sub10)) {
    pfree(v.subs);
  }
  if (v.nfa !== null) {
    freenfa(v.nfa);
  }
  if (v.tree !== null) {
    freesubre(v, v.tree);
  }
  if (v.treechain !== null) {
    cleanst(v);
  }
  if (v.cv !== null) {
    freecvec(v.cv);
  }
  if (v.cv2 !== null) {
    freecvec(v.cv2);
  }
  if (v.lacons !== null) {
    freelacons(v.lacons, v.nlacons);
  }
  v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : err; // nop if err==0
  return v.err;
}

/**
 * makesearch - turn an NFA into a search NFA (implicit prepend of .*?)
 * NFA must have been optimize()d already.
 */
export function makesearch(v: vars, nfa_: nfa): void {
  let a: arc = null;
  let b: arc = null;
  const pre: state = nfa_.pre;
  let s: state = null;
  let s2: state = null;
  let slist: state = null;
  // no loops are needed if it's anchored
  for (a = pre.outs; a !== null; a = a.outchain) {
    if (a.co !== nfa_.bos[0] && a.co !== nfa_.bos[1]) {
      break;
    }
  }
  if (a !== null) {
    // add implicit .* in front
    rainbow(nfa_, v.cm, PLAIN, COLORLESS, pre, pre);
    // and ^* and \A* too -- not always necessary, but harmless
    newarc(nfa_, PLAIN, nfa_.bos[0], pre, pre);
    newarc(nfa_, PLAIN, nfa_.bos[1], pre, pre);
    // The pattern is still MATCHALL if it was before, but the max match
    // length is now infinity.
    if (nfa_.flags & MATCHALL) {
      nfa_.maxmatchall = DUPINF;
    }
  }
  // Now here's the subtle part.  Because many REs have no lookback
  // constraints, often knowing when you were in the pre state tells you
  // little; it's the next state(s) that are informative.  But some of them
  // may have other inarcs, i.e. it may be possible to make actual progress
  // and then return to one of them.  We must de-optimize such cases,
  // splitting each such state into progress and no-progress states.
  // first, make a list of the states reachable from pre and elsewhere
  slist = null;
  for (a = pre.outs; a !== null; a = a.outchain) {
    s = a.to;
    for (b = s.ins; b !== null; b = b.inchain) {
      if (b.from !== pre) {
        break;
      }
    }
    // We want to mark states as being in the list already by having non
    // NULL tmp fields, but we can't just store the old slist value in tmp
    // because that doesn't work for the first such state.  Instead, the
    // first list entry gets its own address in tmp.
    if (b !== null && s.tmp === null) {
      s.tmp = slist !== null ? slist : s;
      slist = s;
    }
  }
  // do the splits
  for (s = slist; s !== null; s = s2) {
    s2 = newstate(nfa_);
    {
      if (v.err !== 0) {
        return;
      }
    }
    copyouts(nfa_, s, s2);
    {
      if (v.err !== 0) {
        return;
      }
    }
    for (a = s.ins; a !== null; a = b) {
      b = a.inchain;
      if (a.from !== pre) {
        cparc(nfa_, a, a.from, s2);
        freearc(nfa_, a);
      }
    }
    s2 = s.tmp !== s ? s.tmp : null;
    s.tmp = null; // clean up while we're at it
  }
}

/**
 * parse - parse an RE
 *
 * This is actually just the top level, which parses a bunch of branches
 * tied together with '|'.  If there's more than one, they appear in the
 * tree as the children of a '|' subre.
 */
export function parse(v: vars, stopper: number, type: number, init: state, final: state): subre_ {
  let branches: subre_ = null; // top level
  let lastbranch: subre_ = null; // latest branch
  branches = subre(v, 124 /* '|' */, LONGER, init, final);
  {
    if (v.err !== 0) {
      return null;
    }
  }
  lastbranch = null;
  do {
    // a branch
    let branch: subre_ = null;
    let left: state = null; // scaffolding for branch
    let right: state = null;
    left = newstate(v.nfa);
    right = newstate(v.nfa);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    newarc(v.nfa, 110 /* 'n' */, 0, init, left);
    newarc(v.nfa, 110 /* 'n' */, 0, right, final);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    branch = parsebranch(v, stopper, type, left, right, 0);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    if (lastbranch) {
      lastbranch.sibling = branch;
    } else {
      branches.child = branch;
    }
    branches.flags |= (branches.flags | branch.flags) & 28 | (branches.flags | branch.flags) << 2 & (branches.flags | branch.flags) << 1 & 4;
    lastbranch = branch;
  } while (v.nexttype === 124 /* '|' */ && next(v) !== 0);
  if (v.nexttype !== stopper) {
    v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 8;
  }
  // optimize out simple cases
  if (lastbranch === branches.child) {
    // only one branch
    freesrnode(v, branches);
    branches = lastbranch;
  } else if ((branches.flags & 28) === 0) {
    // no interesting innards
    freesubreandsiblings(v, branches.child);
    branches.child = null;
    branches.op = 61 /* '=' */;
  }
  return branches;
}

/**
 * parsebranch - parse one branch of an RE
 *
 * This mostly manages concatenation, working closely with parseqatom().
 * Concatenated things are bundled up as much as possible, with separate
 * '.' nodes introduced only when necessary due to substructure.
 */
export function parsebranch(v: vars, stopper: number, type: number, left: state, right: state, partial: number): subre_ {
  let lp: state = null; // left end of current construct
  let seencontent: number = 0; // is there anything in this branch yet?
  let t: subre_ = null;
  lp = left;
  seencontent = 0;
  t = subre(v, 61 /* '=' */, 0, left, right); // op '=' is tentative
  {
    if (v.err !== 0) {
      return null;
    }
  }
  while (!(v.nexttype === 124 /* '|' */) && v.nexttype !== stopper && v.nexttype !== 101 /* 'e' */) {
    if (seencontent) {
      // implicit concat operator
      lp = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      moveins(v.nfa, right, lp);
    }
    seencontent = 1;
    // NB, recursion in parseqatom() may swallow rest of branch
    t = parseqatom(v, stopper, type, lp, right, t);
    {
      if (v.err !== 0) {
        return null;
      }
    }
  }
  if (seencontent === 0) {
    // empty branch
    if (partial === 0) {
      v.re.re_info = or64(v.re.re_info, 256);
    }
    newarc(v.nfa, 110 /* 'n' */, 0, left, right);
  }
  return t;
}

/**
 * parseqatom - parse one quantified atom or constraint of an RE
 *
 * The bookkeeping near the end cooperates very closely with parsebranch();
 * in particular, it contains a recursion that can involve parsing the rest
 * of the branch, making this function's name somewhat inaccurate.
 *
 * Usually, the return value is just "top", but in some cases where we
 * have parsed the rest of the branch, we may deem "top" redundant and
 * free it, returning some child subre instead.
 */
export function parseqatom(v: vars, stopper: number, type: number, lp: state, rp: state, top: subre_): subre_ {
  let s: state = null; // temporaries for new states
  let s2: state = null;
  let m: number = 0;
  let n: number = 0;
  let atom: subre_ = null; // atom's subtree
  let t: subre_ = null;
  let cap: number = 0; // capturing parens?
  let latype: number = 0; // lookaround constraint type
  let subno: number = 0; // capturing-parens or backref number
  let atomtype: number = 0;
  let qprefer: number = 0; // quantifier short/long preference
  let f: number = 0;
  let atomp: Arr<subre_> = null; // where the pointer to atom is
  // initial bookkeeping
  atom = null; // must string new code // between lp and rp
  subno = 0; // just to shut lint up
  // an atom or constraint...
  atomtype = v.nexttype;
  switch (atomtype) {
    // first, constraints, which end by returning
    case 94 /* '^' */:
      newarc(v.nfa, 94 /* '^' */, 1, lp, rp);
      if (v.cflags & REG_NLANCH) {
        newarc(v.nfa, 114 /* 'r' */, v.nlcolor, lp, rp);
      }
      next(v);
      return top;
      break;
    case 36 /* '$' */:
      newarc(v.nfa, 36 /* '$' */, 1, lp, rp);
      if (v.cflags & REG_NLANCH) {
        newarc(v.nfa, 97 /* 'a' */, v.nlcolor, lp, rp);
      }
      next(v);
      return top;
      break;
    case SBEGIN:
      newarc(v.nfa, 94 /* '^' */, 1, lp, rp); // BOL
      newarc(v.nfa, 94 /* '^' */, 0, lp, rp); // or BOS
      next(v);
      return top;
      break;
    case SEND:
      newarc(v.nfa, 36 /* '$' */, 1, lp, rp); // EOL
      newarc(v.nfa, 36 /* '$' */, 0, lp, rp); // or EOS
      next(v);
      return top;
      break;
    case 60 /* '<' */:
      wordchrs(v);
      s = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      nonword(v, BEHIND, lp, s);
      word(v, AHEAD, s, rp);
      next(v);
      return top;
      break;
    case 62 /* '>' */:
      wordchrs(v);
      s = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      word(v, BEHIND, lp, s);
      nonword(v, AHEAD, s, rp);
      next(v);
      return top;
      break;
    case WBDRY:
      wordchrs(v);
      s = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      nonword(v, BEHIND, lp, s);
      word(v, AHEAD, s, rp);
      s = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      word(v, BEHIND, lp, s);
      nonword(v, AHEAD, s, rp);
      next(v);
      return top;
      break;
    case NWBDRY:
      wordchrs(v);
      s = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      word(v, BEHIND, lp, s);
      word(v, AHEAD, s, rp);
      s = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      nonword(v, BEHIND, lp, s);
      nonword(v, AHEAD, s, rp);
      next(v);
      return top;
      break;
    case LACON: // lookaround constraint
      latype = v.nextvalue | 0;
      next(v);
      s = newstate(v.nfa);
      s2 = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      t = parse(v, 41 /* ')' */, LACON, s, s2);
      freesubre(v, t); // internal structure irrelevant
      {
        if (v.err !== 0) {
          return null;
        }
      }
      next(v);
      processlacon(v, s, s2, latype, lp, rp);
      return top;
      break;
    // then errors, to get them out of the way
    case 42 /* \x2a */:
    case 43 /* '+' */:
    case 63 /* '?' */:
    case 123 /* '{' */:
      v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 13;
      return top;
      break;
    default:
      v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 15;
      return top;
      break;
    // then plain characters, and minor variants on that theme
    case 41 /* ')' */: // unbalanced paren
      if ((v.cflags & REG_ADVANCED) !== REG_EXTENDED) {
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 8;
        return top;
      }
      // legal in EREs due to specification botch
      v.re.re_info = or64(v.re.re_info, 32);
      // fall through into case PLAIN
    case PLAIN:
      onechr(v, v.nextvalue, lp, rp);
      okcolors(v.nfa, v.cm);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      next(v);
      break;
    case 91 /* '[' */:
      if (v.nextvalue === 1) {
        bracket(v, lp, rp);
      } else {
        cbracket(v, lp, rp);
      }
      next(v);
      break;
    case CCLASSS:
      charclass(v, v.nextvalue, lp, rp);
      okcolors(v.nfa, v.cm);
      next(v);
      break;
    case CCLASSC:
      charclasscomplement(v, v.nextvalue, lp, rp);
      // charclasscomplement() did okcolors() internally
      next(v);
      break;
    case 46 /* '.' */:
      rainbow(v.nfa, v.cm, PLAIN, toInt16(v.cflags & REG_NLSTOP ? v.nlcolor : COLORLESS), lp, rp);
      next(v);
      break;
    // and finally the ugly stuff
    case 40 /* '(' */: // value flags as capturing or non
      cap = (type === LACON ? 0 : v.nextvalue) | 0;
      if (cap) {
        v.nsubexp++;
        subno = v.nsubexp;
        if (subno >= v.nsubs) {
          moresubs(v, subno);
        }
      } else {
        atomtype = PLAIN; // something that's not '('
      }
      next(v);
      // Make separate endpoint states to keep this sub-NFA distinct
      // from what surrounds it.  We need to be sure that when we
      // duplicate the sub-NFA for a backref, we get the right
      // states/arcs and no others.  In particular, letting a backref
      // duplicate the sub-NFA from lp to rp would be quite wrong,
      // because we may add quantification superstructure around this
      // atom below.  (Perhaps we could skip the extra states for
      // non-capturing parens, but it seems not worth the trouble.)
      s = newstate(v.nfa);
      s2 = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      // We may not need these arcs, but keep things connected for now
      newarc(v.nfa, 110 /* 'n' */, 0, lp, s);
      newarc(v.nfa, 110 /* 'n' */, 0, s2, rp);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      atom = parse(v, 41 /* ')' */, type, s, s2);
      next(v);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      if (cap) {
        if (atom.capno === 0) {
          // normal case: just mark the atom as capturing
          atom.flags |= CAP;
          atom.capno = subno;
        } else {
          // generate no-op wrapper node to handle "((x))"
          t = subre(v, 40 /* '(' */, atom.flags | CAP, s, s2);
          {
            if (v.err !== 0) {
              return null;
            }
          }
          t.capno = subno;
          t.child = atom;
          atom = t;
        }
        v.subs[subno] = atom;
      }
      // postpone everything else pending possible {0}
      break;
    case BACKREF: // the Feature From The Black Lagoon
      if (type === 76 /* 'L' */) {
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 6;
      }
      subno = v.nextvalue | 0;
      if (!(subno < v.nsubs)) {
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 6;
      }
      {
        if (v.err !== 0) {
          return null;
        }
      }
      if (v.subs[subno] === null) {
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 6;
      }
      {
        if (v.err !== 0) {
          return null;
        }
      }
      atom = subre(v, 98 /* 'b' */, BACKR, lp, rp);
      {
        if (v.err !== 0) {
          return null;
        }
      }
      atom.backno = subno;
      v.subs[subno].flags |= BRUSE;
      newarc(v.nfa, 110 /* 'n' */, 0, lp, rp); // temporarily, so there's something
      next(v);
      break;
  }
  // ...and an atom may be followed by a quantifier
  switch (v.nexttype as number) {
    case 42 /* \x2a */:
      m = 0;
      n = DUPINF;
      qprefer = v.nextvalue ? LONGER : SHORTER;
      next(v);
      break;
    case 43 /* '+' */:
      m = 1;
      n = DUPINF;
      qprefer = v.nextvalue ? LONGER : SHORTER;
      next(v);
      break;
    case 63 /* '?' */:
      m = 0;
      n = 1;
      qprefer = v.nextvalue ? LONGER : SHORTER;
      next(v);
      break;
    case 123 /* '{' */:
      next(v);
      m = scannum(v);
      if ((v.nexttype as number) === 44 /* ',' */ && next(v) !== 0) {
        if (v.nexttype === 100 /* 'd' */) {
          n = scannum(v);
        } else {
          n = DUPINF;
        }
        if (m > n) {
          v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 10;
          return top;
        }
        // {m,n} exercises preference, even if it's {m,m}
        qprefer = v.nextvalue ? LONGER : SHORTER;
      } else {
        n = m;
        // {m} passes operand's preference through
        qprefer = 0;
      }
      if (v.nexttype !== 125 /* '}' */) {
        // catches errors too
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 10;
        return top;
      }
      next(v);
      break;
    default: // no quantifier
      m = n = 1;
      qprefer = 0;
      break;
  }
  // annoying special case:  {0} or {0,0} cancels everything
  if (m === 0 && n === 0) {
    // If we had capturing subexpression(s) within the atom, we don't want
    // to destroy them, because it's legal (if useless) to back-ref them
    // later.  Hence, just unlink the atom from lp/rp and then ignore it.
    if (atom !== null && (atom.flags & CAP) !== 0) {
      delsub(v.nfa, lp, atom.begin);
      delsub(v.nfa, atom.end, rp);
    } else {
      // Otherwise, we can clean up any subre infrastructure we made
      if (atom !== null) {
        freesubre(v, atom);
      }
      delsub(v.nfa, lp, rp);
    }
    newarc(v.nfa, 110 /* 'n' */, 0, lp, rp);
    return top;
  }
  // if not a messy case, avoid hard part
  f = top.flags | qprefer | (atom !== null ? atom.flags : 0);
  if (atomtype !== 40 /* '(' */ && atomtype !== BACKREF && ((f & 28 | f << 2 & f << 1 & 4) & 28) === 0) {
    if (!(m === 1 && n === 1)) {
      repeat(v, lp, rp, m, n);
    }
    if (atom !== null) {
      freesubre(v, atom);
    }
    top.flags = toInt8(f);
    return top;
  }
  // hard part:  something messy
  //
  // That is, capturing parens, back reference, short/long clash, or an atom
  // with substructure containing one of those.
  // now we'll need a subre for the contents even if they're boring
  if (atom === null) {
    atom = subre(v, 61 /* '=' */, 0, lp, rp);
    {
      if (v.err !== 0) {
        return null;
      }
    }
  }
  // For what follows, we need the atom to have its own begin/end states
  // that are distinct from lp/rp, so that we can wrap iteration structure
  // around it.  The parenthesized-atom case above already made suitable
  // states (and we don't want to modify a capturing subre, since it's
  // already recorded in v->subs[]).  Otherwise, we need more states.
  if (atom.begin === lp || atom.end === rp) {
    s = newstate(v.nfa);
    s2 = newstate(v.nfa);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    moveouts(v.nfa, lp, s);
    moveins(v.nfa, rp, s2);
    atom.begin = s;
    atom.end = s2;
  } else {
    // The atom's OK, but we must temporarily disconnect it from lp/rp
    // (this removes the EMPTY arcs we made above)
    delsub(v.nfa, lp, atom.begin);
    delsub(v.nfa, atom.end, rp);
  }
  // Prepare a general-purpose state skeleton.
  //
  // In the no-backrefs case, we want this:
  //
  // [lp] ---> [s] ---prefix---> ---atom---> ---rest---> [rp]
  //
  // where prefix is some repetitions of atom, and "rest" is the remainder
  // of the branch.  In the general case we need:
  //
  // [lp] ---> [s] ---iterator---> [s2] ---rest---> [rp]
  //
  // where the iterator wraps around the atom.
  //
  // We make the s state here for both cases; s2 is made below if needed
  s = newstate(v.nfa); // set up starting state
  {
    if (v.err !== 0) {
      return null;
    }
  }
  newarc(v.nfa, 110 /* 'n' */, 0, lp, s);
  {
    if (v.err !== 0) {
      return null;
    }
  }
  // break remaining subRE into x{...} and what follows
  t = subre(v, 46 /* '.' */, (qprefer | atom.flags) & 28 | (qprefer | atom.flags) << 2 & (qprefer | atom.flags) << 1 & 4 | ((qprefer & 3) !== 0 ? qprefer & 3 : atom.flags & 3), lp, rp);
  {
    if (v.err !== 0) {
      return null;
    }
  }
  t.child = atom;
  atomp = t.child$;
  // Here we should recurse to fill t->child->sibling ... but we must
  // postpone that to the end.  One reason is that t->child may be replaced
  // below, and we don't want to worry about its sibling link.
  // Convert top node to a concatenation of the prefix (top->child, covering
  // whatever we parsed previously) and remaining (t).  Note that the prefix
  // could be empty, in which case this concatenation node is unnecessary.
  // To keep things simple, we operate in a general way for now, and get rid
  // of unnecessary subres below.
  top.child = subre(v, 61 /* '=' */, top.flags, top.begin, lp);
  {
    if (v.err !== 0) {
      return null;
    }
  }
  top.op = 46 /* '.' */;
  top.child.sibling = t;
  // top->flags will get updated later
  // if it's a backref, now is the time to replicate the subNFA
  if (atomtype === BACKREF) { // just the EMPTY
    delsub(v.nfa, atom.begin, atom.end);
    // And here's why the recursion got postponed: it must wait until the
    // skeleton is filled in, because it may hit a backref that wants to
    // copy the filled-in skeleton.
    dupnfa(v.nfa, v.subs[subno].begin, v.subs[subno].end, atom.begin, atom.end);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    // The backref node's NFA should not enforce any constraints
    removeconstraints(v.nfa, atom.begin, atom.end);
    {
      if (v.err !== 0) {
        return null;
      }
    }
  }
  // It's quantifier time.  If the atom is just a backref, we'll let it deal
  // with quantifiers internally.
  if (atomtype === BACKREF) {
    // special case:  backrefs have internal quantifiers
    newarc(v.nfa, 110 /* 'n' */, 0, s, atom.begin); // empty prefix
    // just stuff everything into atom
    repeat(v, atom.begin, atom.end, m, n);
    atom.min = toInt16(m);
    atom.max = toInt16(n);
    atom.flags |= (qprefer | atom.flags) & 28 | (qprefer | atom.flags) << 2 & (qprefer | atom.flags) << 1 & 4 | ((qprefer & 3) !== 0 ? qprefer & 3 : atom.flags & 3);
    // rest of branch can be strung starting from atom->end
    s2 = atom.end;
  } else if (m === 1 && n === 1 && (qprefer === 0 || (atom.flags & (LONGER | SHORTER | MIXED)) === 0 || qprefer === (atom.flags & (LONGER | SHORTER | MIXED)))) {
    // no/vacuous quantifier:  done
    newarc(v.nfa, 110 /* 'n' */, 0, s, atom.begin); // empty prefix
    // rest of branch can be strung starting from atom->end
    s2 = atom.end;
  } else if ((atom.flags & (CAP | BACKR)) === 0) {
    // If there's no captures nor backrefs in the atom being repeated, we
    // don't really care where the submatches of the iteration are, so we
    // don't need an iteration node.  Make a plain DFA node instead.
    newarc(v.nfa, 110 /* 'n' */, 0, s, atom.begin); // empty prefix
    repeat(v, atom.begin, atom.end, m, n);
    f = (qprefer | atom.flags) & 28 | (qprefer | atom.flags) << 2 & (qprefer | atom.flags) << 1 & 4 | ((qprefer & 3) !== 0 ? qprefer & 3 : atom.flags & 3);
    t = subre(v, 61 /* '=' */, f, atom.begin, atom.end);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    freesubre(v, atom);
    atomp[0] = t;
    // rest of branch can be strung starting from t->end
    s2 = t.end;
  } else if (m > 0 && (atom.flags & BACKR) === 0) {
    // If there's no backrefs involved, we can turn x{m,n} into
    // x{m-1,n-1}x, with capturing parens in only the second x.  This is
    // valid because we only care about capturing matches from the final
    // iteration of the quantifier.  It's a win because we can implement
    // the backref-free left side as a plain DFA node, since we don't
    // really care where its submatches are.
    dupnfa(v.nfa, atom.begin, atom.end, s, atom.begin);
    repeat(v, s, atom.begin, m - 1, n === DUPINF ? n : n - 1);
    f = (qprefer | atom.flags) & 28 | (qprefer | atom.flags) << 2 & (qprefer | atom.flags) << 1 & 4 | ((qprefer & 3) !== 0 ? qprefer & 3 : atom.flags & 3);
    t = subre(v, 46 /* '.' */, f, s, atom.end); // prefix and atom
    {
      if (v.err !== 0) {
        return null;
      }
    }
    t.child = subre(v, 61 /* '=' */, f & 3, s, atom.begin);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    t.child.sibling = atom;
    atomp[0] = t;
    // rest of branch can be strung starting from atom->end
    s2 = atom.end;
  } else {
    // general case: need an iteration node
    s2 = newstate(v.nfa);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    moveouts(v.nfa, atom.end, s2);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    dupnfa(v.nfa, atom.begin, atom.end, s, s2);
    repeat(v, s, s2, m, n);
    f = (qprefer | atom.flags) & 28 | (qprefer | atom.flags) << 2 & (qprefer | atom.flags) << 1 & 4 | ((qprefer & 3) !== 0 ? qprefer & 3 : atom.flags & 3);
    t = subre(v, 42 /* \x2a */, f, s, s2);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    t.min = toInt16(m);
    t.max = toInt16(n);
    t.child = atom;
    atomp[0] = t;
    // rest of branch is to be strung from iteration's end state
  }
  // and finally, look after that postponed recursion
  t = top.child.sibling;
  if (!(v.nexttype === 124 /* '|' */ || v.nexttype === stopper || v.nexttype === 101 /* 'e' */)) {
    // parse all the rest of the branch, and insert in t->child->sibling
    t.child.sibling = parsebranch(v, stopper, type, s2, rp, 1);
    {
      if (v.err !== 0) {
        return null;
      }
    }
    // here's the promised update of the flags
    t.flags |= (t.flags | t.child.sibling.flags) & 28 | (t.flags | t.child.sibling.flags) << 2 & (t.flags | t.child.sibling.flags) << 1 & 4 | ((t.flags & 3) !== 0 ? t.flags & 3 : t.child.sibling.flags & 3);
    top.flags |= (top.flags | t.flags) & 28 | (top.flags | t.flags) << 2 & (top.flags | t.flags) << 1 & 4 | ((top.flags & 3) !== 0 ? top.flags & 3 : t.flags & 3);
    // neither t nor top could be directly marked for capture as yet
    // At this point both top and t are concatenation (op == '.') subres,
    // and we have top->child = prefix of branch, top->child->sibling = t,
    // t->child = messy atom (with quantification superstructure if
    // needed), t->child->sibling = rest of branch.
    //
    // If the messy atom was the first thing in the branch, then
    // top->child is vacuous and we can get rid of one level of
    // concatenation.
    if (top.child.begin === top.child.end) {
      freesubre(v, top.child);
      top.child = t.child;
      freesrnode(v, t);
    // Otherwise, it's possible that t->child is not messy in itself, but
    // we considered it messy because its greediness conflicts with what
    // preceded it.  Then it could be that the combination of t->child and
    // the rest of the branch is also not messy, in which case we can get
    // rid of the child concatenation by merging t->child and the rest of
    // the branch into one plain DFA node.
    } else if (t.child.op === 61 /* '=' */ && t.child.sibling.op === 61 /* '=' */ && (((t.child.flags | t.child.sibling.flags) & 28 | (t.child.flags | t.child.sibling.flags) << 2 & (t.child.flags | t.child.sibling.flags) << 1 & 4) & 28) === 0) {
      t.op = 61 /* '=' */;
      t.flags = toInt8((t.child.flags | t.child.sibling.flags) & 28 | (t.child.flags | t.child.sibling.flags) << 2 & (t.child.flags | t.child.sibling.flags) << 1 & 4 | ((t.child.flags & 3) !== 0 ? t.child.flags & 3 : t.child.sibling.flags & 3));
      freesubreandsiblings(v, t.child);
      t.child = null;
    }
  } else {
    // There's nothing left in the branch, so we don't need the second
    // concatenation node 't'.  Just link s2 straight to rp.
    newarc(v.nfa, 110 /* 'n' */, 0, s2, rp);
    top.child.sibling = t.child;
    top.flags |= (top.flags | top.child.sibling.flags) & 28 | (top.flags | top.child.sibling.flags) << 2 & (top.flags | top.child.sibling.flags) << 1 & 4 | ((top.flags & 3) !== 0 ? top.flags & 3 : top.child.sibling.flags & 3);
    freesrnode(v, t);
    // Again, it could be that top->child is vacuous (if the messy atom
    // was in fact the only thing in the branch).  In that case we need no
    // concatenation at all; just replace top with top->child->sibling.
    if (top.child.begin === top.child.end) {
      t = top.child.sibling;
      top.child.sibling = null;
      freesubre(v, top);
      top = t;
    }
  }
  return top;
}

/** nonword - generate arcs for non-word-character ahead or behind */
export function nonword(v: vars, dir: number, lp: state, rp: state): void {
  const anchor: number = dir === AHEAD ? 36 /* '$' */ : 94 /* '^' */;
  newarc(v.nfa, anchor, 1, lp, rp);
  newarc(v.nfa, anchor, 0, lp, rp);
  colorcomplement(v.nfa, v.cm, dir, v.wordchrs, lp, rp);
  // (no need for special attention to \n)
}

/** word - generate arcs for word character ahead or behind */
export function word(v: vars, dir: number, lp: state, rp: state): void {
  cloneouts(v.nfa, v.wordchrs, lp, rp, dir);
  // (no need for special attention to \n)
}

/**
 * charclass - generate arcs for a character class
 *
 * This is used for both atoms (\w and sibling escapes) and for elements
 * of bracket expressions.  The caller is responsible for calling okcolors()
 * at the end of processing the atom or bracket.
 */
export function charclass(v: vars, cls: number, lp: state, rp: state): void {
  let cv: cvec = null;
  // obtain possibly-cached cvec for char class
  v.re.re_info = or64(v.re.re_info, 1024);
  cv = cclasscvec(v, cls, v.cflags & REG_ICASE);
  {
    if (v.err !== 0) {
      return;
    }
  }
  // build the arcs; this may cause color splitting
  subcolorcvec(v, cv, lp, rp);
}

/**
 * charclasscomplement - generate arcs for a complemented character class
 *
 * This is used for both atoms (\W and sibling escapes) and for elements
 * of bracket expressions.  In bracket expressions, it is the caller's
 * responsibility that there not be any open subcolors when this is called.
 */
export function charclasscomplement(v: vars, cls: number, lp: state, rp: state): void {
  let cstate: state = null;
  let cv: cvec = null;
  // make dummy state to hang temporary arcs on
  cstate = newstate(v.nfa);
  {
    if (v.err !== 0) {
      return;
    }
  }
  // obtain possibly-cached cvec for char class
  v.re.re_info = or64(v.re.re_info, 1024);
  cv = cclasscvec(v, cls, v.cflags & REG_ICASE);
  {
    if (v.err !== 0) {
      return;
    }
  }
  // build arcs for char class; this may cause color splitting
  subcolorcvec(v, cv, cstate, cstate);
  {
    if (v.err !== 0) {
      return;
    }
  }
  // clean up any subcolors in the arc set
  okcolors(v.nfa, v.cm);
  {
    if (v.err !== 0) {
      return;
    }
  }
  // now build output arcs for the complement of the char class
  colorcomplement(v.nfa, v.cm, PLAIN, cstate, lp, rp);
  {
    if (v.err !== 0) {
      return;
    }
  }
  // clean up dummy state
  dropstate(v.nfa, cstate);
}

/** scannum - scan a number */
export function scannum(v: vars): number {
  let n: number = 0;
  while (v.nexttype === 100 /* 'd' */ && n < DUPMAX) {
    n = ((n * 10 >>> 0) + v.nextvalue) >>> 0 | 0;
    next(v);
  }
  if (v.nexttype === 100 /* 'd' */ || n > DUPMAX) {
    v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 10;
    return 0;
  }
  return n;
}

/**
 * repeat - replicate subNFA for quantifiers
 *
 * The sub-NFA strung from lp to rp is modified to represent m to n
 * repetitions of its initial contents.
 *
 * The duplication sequences used here are chosen carefully so that any
 * pointers starting out pointing into the subexpression end up pointing into
 * the last occurrence.  (Note that it may not be strung between the same
 * left and right end states, however!)  This used to be important for the
 * subRE tree, although the important bits are now handled by the in-line
 * code in parse(), and when this is called, it doesn't matter any more.
 */
export function repeat(v: vars, lp: state, rp: state, m: number, n: number): void {
  const rm: number = m === 256 ? 3 : m > 1 ? 2 : m;
  const rn: number = n === 256 ? 3 : n > 1 ? 2 : n;
  let s: state = null;
  let s2: state = null;
  switch (rm * 4 + rn) {
    case 0: // empty string
      delsub(v.nfa, lp, rp);
      newarc(v.nfa, 110 /* 'n' */, 0, lp, rp);
      break;
    case 1: // do as x|
      newarc(v.nfa, 110 /* 'n' */, 0, lp, rp);
      break;
    case 2: // do as x{1,n}|
      repeat(v, lp, rp, 1, n);
      {
        if (v.err !== 0) {
          return;
        }
      }
      newarc(v.nfa, 110 /* 'n' */, 0, lp, rp);
      break;
    case 3: // loop x around
      s = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return;
        }
      }
      moveouts(v.nfa, lp, s);
      moveins(v.nfa, rp, s);
      newarc(v.nfa, 110 /* 'n' */, 0, lp, s);
      newarc(v.nfa, 110 /* 'n' */, 0, s, rp);
      break;
    case 5: // no action required
      break;
    case 6: // do as x{0,n-1}x = (x{1,n-1}|)x
      s = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return;
        }
      }
      moveouts(v.nfa, lp, s);
      dupnfa(v.nfa, s, rp, lp, s);
      {
        if (v.err !== 0) {
          return;
        }
      }
      repeat(v, lp, s, 1, n - 1);
      {
        if (v.err !== 0) {
          return;
        }
      }
      newarc(v.nfa, 110 /* 'n' */, 0, lp, s);
      break;
    case 7: // add loopback arc
      s = newstate(v.nfa);
      s2 = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return;
        }
      }
      moveouts(v.nfa, lp, s);
      moveins(v.nfa, rp, s2);
      newarc(v.nfa, 110 /* 'n' */, 0, lp, s);
      newarc(v.nfa, 110 /* 'n' */, 0, s2, rp);
      newarc(v.nfa, 110 /* 'n' */, 0, s2, s);
      break;
    case 10: // do as x{m-1,n-1}x
      s = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return;
        }
      }
      moveouts(v.nfa, lp, s);
      dupnfa(v.nfa, s, rp, lp, s);
      {
        if (v.err !== 0) {
          return;
        }
      }
      repeat(v, lp, s, m - 1, n - 1);
      break;
    case 11: // do as x{m-1,}x
      s = newstate(v.nfa);
      {
        if (v.err !== 0) {
          return;
        }
      }
      moveouts(v.nfa, lp, s);
      dupnfa(v.nfa, s, rp, lp, s);
      {
        if (v.err !== 0) {
          return;
        }
      }
      repeat(v, lp, s, m - 1, n);
      break;
    default:
      v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 15;
      break;
  }
}

/**
 * bracket - handle non-complemented bracket expression
 *
 * Also called from cbracket for complemented bracket expressions.
 */
export function bracket(v: vars, lp: state, rp: state): void {
  // We can't process complemented char classes (e.g. \W) immediately while
  // scanning the bracket expression, else color bookkeeping gets confused.
  // Instead, remember whether we saw any in have_cclassc[], and process
  // them at the end.
  let any_cclassc: boolean = false;
  let i: number = 0;
  const have_cclassc = newArray(14, false);
  fillAs(have_cclassc, "bool", 0, 14);
  next(v);
  while (v.nexttype !== 93 /* ']' */ && v.nexttype !== 101 /* 'e' */) {
    brackpart(v, lp, rp, have_cclassc);
  }
  // close up open subcolors from the positive bracket elements
  okcolors(v.nfa, v.cm);
  {
    if (v.err !== 0) {
      return;
    }
  }
  // now handle any complemented elements
  any_cclassc = false;
  for (i = 0; i < NUM_CCLASSES; i++) {
    if (have_cclassc[i]) {
      charclasscomplement(v, i >>> 0, lp, rp);
      {
        if (v.err !== 0) {
          return;
        }
      }
      any_cclassc = true;
    }
  }
  // If we had any complemented elements, see if we can optimize the bracket
  // into a rainbow.  Since a complemented element is the only way a WHITE
  // arc could get into the result, there's no point in checking otherwise.
  if (any_cclassc) {
    optimizebracket(v, lp, rp);
  }
}

/**
 * cbracket - handle complemented bracket expression
 *
 * We do it by calling bracket() with dummy endpoints, and then complementing
 * the result.  The alternative would be to invoke rainbow(), and then delete
 * arcs as the b.e. is seen... but that gets messy, and is really quite
 * infeasible now that rainbow() just puts out one RAINBOW arc.
 */
export function cbracket(v: vars, lp: state, rp: state): void {
  const left: state = newstate(v.nfa);
  const right: state = newstate(v.nfa);
  {
    if (v.err !== 0) {
      return;
    }
  }
  bracket(v, left, right);
  // in NLSTOP mode, ensure newline is not part of the result set
  if (v.cflags & REG_NLSTOP) {
    newarc(v.nfa, PLAIN, v.nlcolor, left, right);
  }
  {
    if (v.err !== 0) {
      return;
    }
  } // all outarcs will be ours
  // Easy part of complementing, and all there is to do since the MCCE code
  // was removed.  Note that the result of colorcomplement() cannot be a
  // rainbow, since we don't allow empty brackets; so there's no point in
  // calling optimizebracket() again.
  colorcomplement(v.nfa, v.cm, PLAIN, left, lp, rp);
  {
    if (v.err !== 0) {
      return;
    }
  }
  dropstate(v.nfa, left);
  freestate(v.nfa, right);
}

/** brackpart - handle one item (or range) within a bracket expression */
export function brackpart(v: vars, lp: state, rp: state, have_cclassc: Arr<boolean>): void {
  let startc: chr = 0;
  let endc: chr = 0;
  let cv: cvec = null;
  let cls: number = 0;
  let startp: Arr<chr> = null;
  let endp: Arr<chr> = null;
  // parse something, get rid of special cases, take shortcuts
  switch (v.nexttype as number) {
    case RANGE: // a-b-c or other botch
      v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 11;
      return;
      break;
    case PLAIN:
      startc = v.nextvalue;
      next(v);
      // shortcut for ordinary chr (not range)
      if (v.nexttype !== 82 /* 'R' */) {
        onechr(v, startc, lp, rp);
        return;
      }
      {
        if (v.err !== 0) {
          return;
        }
      }
      break;
    case COLLEL:
      startp = v.now;
      endp = scanplain(v);
      if (!(arrDiff(startp, 0, endp, 0) < 0)) {
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 3;
      }
      {
        if (v.err !== 0) {
          return;
        }
      }
      startc = element(v, startp, endp);
      {
        if (v.err !== 0) {
          return;
        }
      }
      break;
    case ECLASS:
      startp = v.now;
      endp = scanplain(v);
      if (!(arrDiff(startp, 0, endp, 0) < 0)) {
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 3;
      }
      {
        if (v.err !== 0) {
          return;
        }
      }
      startc = element(v, startp, endp);
      {
        if (v.err !== 0) {
          return;
        }
      }
      cv = eclass(v, startc, v.cflags & REG_ICASE);
      {
        if (v.err !== 0) {
          return;
        }
      }
      subcolorcvec(v, cv, lp, rp);
      return;
      break;
    case CCLASS:
      startp = v.now;
      endp = scanplain(v);
      if (!(arrDiff(startp, 0, endp, 0) < 0)) {
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 4;
      }
      {
        if (v.err !== 0) {
          return;
        }
      }
      cls = lookupcclass(v, startp, endp);
      {
        if (v.err !== 0) {
          return;
        }
      }
      charclass(v, cls, lp, rp);
      return;
      break;
    case CCLASSS:
      charclass(v, v.nextvalue, lp, rp);
      next(v);
      return;
      break;
    case CCLASSC:
      // we cannot call charclasscomplement() immediately
      have_cclassc[v.nextvalue] = true;
      next(v);
      return;
      break;
    default:
      v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 15;
      return;
      break;
  }
  if (v.nexttype === 82 /* 'R' */) {
    next(v);
    switch (v.nexttype as number) {
      case PLAIN:
      case RANGE:
        endc = v.nextvalue;
        next(v);
        {
          if (v.err !== 0) {
            return;
          }
        }
        break;
      case COLLEL:
        startp = v.now;
        endp = scanplain(v);
        if (!(arrDiff(startp, 0, endp, 0) < 0)) {
          v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 3;
        }
        {
          if (v.err !== 0) {
            return;
          }
        }
        endc = element(v, startp, endp);
        {
          if (v.err !== 0) {
            return;
          }
        }
        break;
      default:
        v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 11;
        return;
        break;
    }
  } else {
    endc = startc;
  }
  // Ranges are unportable.  Actually, standard C does guarantee that digits
  // are contiguous, but making that an exception is just too complicated.
  if (startc !== endc) {
    v.re.re_info = or64(v.re.re_info, 512);
  }
  cv = range(v, startc, endc, v.cflags & REG_ICASE);
  {
    if (v.err !== 0) {
      return;
    }
  }
  subcolorcvec(v, cv, lp, rp);
}

/**
 * scanplain - scan PLAIN contents of [. etc.
 *
 * Certain bits of trickery in regc_lex.c know that this code does not try
 * to look past the final bracket of the [. etc.
 */
export function scanplain(v: vars): Arr<chr> {
  let endp: Arr<chr> = null;
  next(v);
  endp = v.now;
  while (v.nexttype === 112 /* 'p' */) {
    endp = v.now;
    next(v);
  }
  next(v);
  return endp;
}

/**
 * onechr - fill in arcs for a plain character, and possible case complements
 * This is mostly a shortcut for efficient handling of the common case.
 */
export function onechr(v: vars, c: chr, lp: state, rp: state): void {
  if ((v.cflags & REG_ICASE) === 0) {
    const lastsubcolor = [COLORLESS];
    subcoloronechr(v, c, lp, rp, lastsubcolor);
    return;
  }
  // rats, need general case anyway...
  subcolorcvec(v, allcases(v, c), lp, rp);
}

/**
 * optimizebracket - see if bracket expression can be converted to RAINBOW
 *
 * Cases such as "[\s\S]" can produce a set of arcs of all colors, which we
 * can replace by a single RAINBOW arc for efficiency.  (This might seem
 * like a silly way to write ".", but it's seemingly a common locution in
 * some other flavors of regex, so take the trouble to support it well.)
 */
export function optimizebracket(v: vars, lp: state, rp: state): void {
  let cd: colordesc = null;
  const end: colordesc = colordesc.at(v.cm.cd, v.cm.max + 1);
  let a: arc = null;
  let israinbow: boolean = false;
  // Scan lp's out-arcs and transiently mark the mentioned colors.  We
  // expect that all of lp's out-arcs are plain, non-RAINBOW arcs to rp.
  // (Note: there shouldn't be any pseudocolors yet, but check anyway.)
  for (a = lp.outs; a !== null; a = a.outchain) { // i.e. not RAINBOW
    cd = colordesc.at(v.cm.cd, a.co);
    cd.flags |= COLMARK;
  }
  // Scan colors, clear transient marks, check for unmarked live colors
  israinbow = true;
  for (cd = v.cm.cd; ptrOrder(cd, end) < 0; cd = colordesc.at(cd, 1)) {
    if (cd.flags & COLMARK) {
      cd.flags &= ~COLMARK;
    } else if ((cd.flags & 1) === 0 && (cd.flags & PSEUDO) === 0) {
      israinbow = false;
    }
  }
  // Can't do anything if not all colors have arcs
  if (!israinbow) {
    return;
  }
  // OK, drop existing arcs and replace with a rainbow
  while ((a = lp.outs) !== null) {
    freearc(v.nfa, a);
  }
  newarc(v.nfa, PLAIN, RAINBOW, lp, rp);
}

/**
 * wordchrs - set up word-chr list for word-boundary stuff, if needed
 *
 * The list is kept as a bunch of circular arcs on an otherwise-unused state.
 *
 * Note that this must not be called while we have any open subcolors,
 * else construction of the list would confuse color bookkeeping.
 * Hence, we can't currently apply a similar optimization in
 * charclass[complement](), as those need to be usable within bracket
 * expressions.
 */
export function wordchrs(v: vars): void {
  let cstate: state = null;
  let cv: cvec = null;
  if (v.wordchrs !== null) {
    return; // done already
  }
  // make dummy state to hang the cache arcs on
  cstate = newstate(v.nfa);
  {
    if (v.err !== 0) {
      return;
    }
  }
  // obtain possibly-cached cvec for \w characters
  v.re.re_info = or64(v.re.re_info, 1024);
  cv = cclasscvec(v, CC_WORD, v.cflags & REG_ICASE);
  {
    if (v.err !== 0) {
      return;
    }
  }
  // build the arcs; this may cause color splitting
  subcolorcvec(v, cv, cstate, cstate);
  {
    if (v.err !== 0) {
      return;
    }
  }
  // close new open subcolors to ensure the cache entry is self-contained
  okcolors(v.nfa, v.cm);
  {
    if (v.err !== 0) {
      return;
    }
  }
  // success! save the cache pointer
  v.wordchrs = cstate;
}

/**
 * processlacon - generate the NFA representation of a LACON
 *
 * In the general case this is just newlacon() + newarc(), but some cases
 * can be optimized.
 */
export function processlacon(v: vars, begin: state, end: state, latype: number, lp: state, rp: state): void {
  let s1: state = null;
  let n: number = 0;
  // Check for lookaround RE consisting of a single plain color arc (or set
  // of arcs); this would typically be a simple chr or a bracket expression.
  s1 = single_color_transition(begin, end);
  switch (latype) {
    case LATYPE_AHEAD_POS:
      // If lookahead RE is just colorset C, convert to AHEAD(C)
      if (s1 !== null) {
        cloneouts(v.nfa, s1, lp, rp, AHEAD);
        return;
      }
      break;
    case LATYPE_AHEAD_NEG:
      // If lookahead RE is just colorset C, convert to AHEAD(^C)|$
      if (s1 !== null) {
        colorcomplement(v.nfa, v.cm, AHEAD, s1, lp, rp);
        newarc(v.nfa, 36 /* '$' */, 1, lp, rp);
        newarc(v.nfa, 36 /* '$' */, 0, lp, rp);
        return;
      }
      break;
    case LATYPE_BEHIND_POS:
      // If lookbehind RE is just colorset C, convert to BEHIND(C)
      if (s1 !== null) {
        cloneouts(v.nfa, s1, lp, rp, BEHIND);
        return;
      }
      break;
    case LATYPE_BEHIND_NEG:
      // If lookbehind RE is just colorset C, convert to BEHIND(^C)|^
      if (s1 !== null) {
        colorcomplement(v.nfa, v.cm, BEHIND, s1, lp, rp);
        newarc(v.nfa, 94 /* '^' */, 1, lp, rp);
        newarc(v.nfa, 94 /* '^' */, 0, lp, rp);
        return;
      }
      break;
    default:
  }
  // General case: we need a LACON subre and arc
  n = newlacon(v, begin, end, latype);
  newarc(v.nfa, LACON, toInt16(n), lp, rp);
}

/** subre - allocate a subre */
export function subre(v: vars, op: number, flags: number, begin: state, end: state): subre_ {
  let ret: subre_ = v.treefree;
  // Checking for stack overflow here is sufficient to protect parse() and
  // its recursive subroutines.
  if (asObj(fns, v.re.re_fns).stack_too_deep()) {
    v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 19;
    return null;
  }
  if (ret !== null) {
    v.treefree = ret.child;
  } else {
    ret = new subre_();
    if (ret === null) {
      v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 12;
      return null;
    }
    ret.chain = v.treechain;
    v.treechain = ret;
  }
  ret.op = toInt8(op);
  ret.flags = toInt8(flags);
  ret.latype = -1;
  ret.id = 0; // will be assigned later
  ret.capno = 0;
  ret.backno = 0;
  ret.min = ret.max = 1;
  ret.child = null;
  ret.sibling = null;
  ret.begin = begin;
  ret.end = end;
  ret.cnfa.nstates = 0;
  return ret;
}

/**
 * freesubre - free a subRE subtree
 *
 * This frees child node(s) of the given subRE too,
 * but not its siblings.
 */
export function freesubre(v: vars, sr: subre_): void {
  if (sr === null) {
    return;
  }
  if (sr.child !== null) {
    freesubreandsiblings(v, sr.child);
  }
  freesrnode(v, sr);
}

/**
 * freesubreandsiblings - free a subRE subtree
 *
 * This frees child node(s) of the given subRE too,
 * as well as any following siblings.
 */
export function freesubreandsiblings(v: vars, sr: subre_): void {
  while (sr !== null) {
    const next: subre_ = sr.sibling;
    freesubre(v, sr);
    sr = next;
  }
}

/** freesrnode - free one node in a subRE subtree */
export function freesrnode(v: vars, sr: subre_): void {
  if (sr === null) {
    return;
  }
  if (sr.cnfa.nstates !== 0) {
    freecnfa(sr.cnfa);
  }
  sr.flags = 0; // in particular, not INUSE
  sr.child = sr.sibling = null;
  sr.begin = sr.end = null;
  if (v !== null && v.treechain !== null) {
    // we're still parsing, maybe we can reuse the subre
    sr.child = v.treefree;
    v.treefree = sr;
  } else {
    pfree(sr);
  }
}

/**
 * removecaptures - remove unnecessary capture subREs
 *
 * If the caller said that it doesn't care about subexpression match data,
 * we may delete the "capture" markers on subREs that are not referenced
 * by any backrefs, and then simplify anything that's become non-messy.
 * Call this only if REG_NOSUB flag is set.
 */
export function removecaptures(v: vars, t: subre_): void {
  let t2: subre_ = null;
  // If this isn't itself a backref target, clear capno and tentatively
  // clear CAP flag.
  if ((t.flags & BRUSE) === 0) {
    t.capno = 0;
    t.flags &= ~CAP;
  }
  // Now recurse to children
  for (t2 = t.child; t2 !== null; t2 = t2.sibling) {
    removecaptures(v, t2);
    // Propagate child CAP flag back up, if it's still set
    if (t2.flags & CAP) {
      t.flags |= CAP;
    }
  }
  // If t now contains neither captures nor backrefs, there's no longer any
  // need to care where its sub-match boundaries are, so we can reduce it to
  // a simple DFA node.  (Note in particular that MIXED child greediness is
  // not a hindrance here, so we don't use the MESSY() macro.)
  if ((t.flags & (CAP | BACKR)) === 0) {
    if (t.child) {
      freesubreandsiblings(v, t.child);
    }
    t.child = null;
    t.op = 61 /* '=' */;
    t.flags &= ~MIXED;
  }
}

/** numst - number tree nodes (assigning "id" indexes) */
export function numst(t: subre_, start: number): number {
  let i: number = 0;
  let t2: subre_ = null;
  i = start;
  t.id = i++;
  for (t2 = t.child; t2 !== null; t2 = t2.sibling) {
    i = numst(t2, i);
  }
  return i;
}

/**
 * markst - mark tree nodes as INUSE
 *
 * Note: this is a great deal more subtle than it looks.  During initial
 * parsing of a regex, all subres are linked into the treechain list;
 * discarded ones are also linked into the treefree list for possible reuse.
 * After we are done creating all subres required for a regex, we run markst()
 * then cleanst(), which results in discarding all subres not reachable from
 * v->tree.  We then clear v->treechain, indicating that subres must be found
 * by descending from v->tree.  This changes the behavior of freesubre(): it
 * will henceforth FREE() unwanted subres rather than sticking them into the
 * treefree list.  (Doing that any earlier would result in dangling links in
 * the treechain list.)  This all means that freev() will clean up correctly
 * if invoked before or after markst()+cleanst(); but it would not work if
 * called partway through this state conversion, so we mustn't error out
 * in or between these two functions.
 */
export function markst(t: subre_): void {
  let t2: subre_ = null;
  t.flags |= INUSE;
  for (t2 = t.child; t2 !== null; t2 = t2.sibling) {
    markst(t2);
  }
}

/** cleanst - free any tree nodes not marked INUSE */
export function cleanst(v: vars): void {
  let t: subre_ = null;
  let next: subre_ = null;
  for (t = v.treechain; t !== null; t = next) {
    next = t.chain;
    if ((t.flags & INUSE) === 0) {
      pfree(t);
    }
  }
  v.treechain = null;
  v.treefree = null; // just on general principles
}

/** nfatree - turn a subRE subtree into a tree of compacted NFAs */
export function nfatree(v: vars, t: subre_, f: FILE): number {
  let t2: subre_ = null;
  for (t2 = t.child; t2 !== null; t2 = t2.sibling) {
    nfatree(v, t2, f);
  }
  return nfanode(v, t, 0, f);
}

/**
 * nfanode - do one NFA for nfatree or lacons
 *
 * If converttosearch is true, apply makesearch() to the NFA.
 */
export function nfanode(v: vars, t: subre_, converttosearch: number, f: FILE): number {
  let nfa_: nfa = null;
  let ret: number = 0;
  nfa_ = newnfa(v, v.cm, v.nfa);
  {
    if (v.err !== 0) {
      return 0;
    }
  }
  dupnfa(nfa_, t.begin, t.end, nfa_.init, nfa_.final);
  nfa_.flags = v.nfa.flags;
  if (v.err === 0) {
    specialcolors(nfa_);
  }
  if (v.err === 0) {
    ret = optimize(nfa_, f);
  }
  if (converttosearch !== 0 && v.err === 0) {
    makesearch(v, nfa_);
  }
  if (v.err === 0) {
    compact(nfa_, t.cnfa);
  }
  freenfa(nfa_);
  return ret;
}

/** newlacon - allocate a lookaround-constraint subRE */
export function newlacon(v: vars, begin: state, end: state, latype: number): number {
  let n: number = 0;
  let newlacons: subre_ = null;
  let sub: subre_ = null;
  if (v.nlacons === 0) {
    n = 1; // skip 0th
    newlacons = allocObjs(subre_, 2);
  } else {
    n = v.nlacons;
    // better use REALLOC_ARRAY here, as struct subre is big
    newlacons = reallocOf(v.lacons, subre_, subre_.$size * (n + 1));
  }
  if (newlacons === null) {
    v.nexttype = 101 /* 'e' */, v.err = v.err ? v.err : 12;
    return 0;
  }
  v.lacons = newlacons;
  v.nlacons = n + 1;
  sub = subre_.at(v.lacons, n);
  sub.begin = begin;
  sub.end = end;
  sub.latype = toInt8(latype);
  sub.cnfa.nstates = 0;
  return n;
}

/** freelacons - free lookaround-constraint subRE vector */
export function freelacons(subs: subre_, n: number): void {
  let sub: subre_ = null;
  let i: number = 0;
  for (sub = subre_.at(subs, 1), i = n - 1; i > 0; sub = subre_.at(sub, 1), i--) {
    // no 0th
    if (sub.cnfa.nstates !== 0) {
      freecnfa(sub.cnfa);
    }
  }
  pfree(subs);
}

/** rfree - free a whole RE (insides of regfree) */
export function rfree(re: pg_regex_t): void {
  let g: guts = null;
  if (re === null || re.re_magic !== REMAGIC) {
    return;
  }
  re.re_magic = 0; // invalidate RE
  g = asObj(guts, re.re_guts);
  re.re_guts = null;
  re.re_fns = null;
  if (g !== null) {
    g.magic = 0;
    freecm(g.cmap);
    if (g.tree !== null) {
      freesubre(null, g.tree);
    }
    if (g.lacons !== null) {
      freelacons(g.lacons, g.nlacons);
    }
    if (g.search.nstates !== 0) {
      freecnfa(g.search);
    }
    pfree(g);
  }
}

/**
 * rstacktoodeep - check for stack getting dangerously deep
 *
 * Return nonzero to fail the operation with error code REG_ETOOBIG,
 * zero to keep going
 *
 * The current implementation is Postgres-specific.  If we ever get around
 * to splitting the regex code out as a standalone library, there will need
 * to be some API to let applications define a callback function for this.
 */
export function rstacktoodeep(): number {
  return +stack_is_too_deep();
}
