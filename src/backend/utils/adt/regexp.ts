// regexp.c
//   Postgres' interface to the regular expression package.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/regexp.c
//
//   Alistair Crooks added the code for the regex caching
//   agc - cached the regular expressions used - there's a good chance
//   that we'll get a hit, so this saves a compile step for every
//   attempted match. I haven't actually measured the speed improvement,
//   but it `looks' a lot quicker visually when watching regression
//   test output.
//
//   agc - incorporated Keith Bostic's Berkeley regex code into
//   the tree for all ports. To distinguish this regex code from any that
//   is existent on a platform, I've prepended the string "pg_" to
//   the functions regcomp, regerror, regexec and regfree.
//   Fixed a bug that was originally a typo by me, where `i' was used
//   instead of `oldest' when compiling regular expressions - benign
//   results mostly, although occasionally it bit you...
import { pg_regcomp } from '../../regex/regcomp.ts';
import { pg_regerror } from '../../regex/regerror.ts';
import { pg_regexec } from '../../regex/regexec.ts';
import { pg_regprefix } from '../../regex/regprefix.ts';
import { accumArrayResult, construct_md_array, makeArrayResult } from './arrayfuncs.ts';
import { cstring_to_text_with_len, replace_text_regexp, text_substr } from './varlena.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall3Coll, pg_detoast_datum_copy, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { pg_database_encoding_max_length, pg_mb2wchar_with_len, pg_mblen_range, pg_mbstrlen_with_len, pg_wchar2mb_with_len } from '../mb/mbutils.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextSetIdentifier, MemoryContextSetParent, TopMemoryContext } from '../mmgr/mcxt.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { TEXTOID, TYPALIGN_INT } from '../../../include/catalog/pg_type_d.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { REG_ADVANCED, REG_EXACT, REG_EXPANDED, REG_EXTENDED, REG_ICASE, REG_NEWLINE, REG_NLANCH, REG_NLSTOP, REG_NOMATCH, REG_NOSUB, REG_OKAY, REG_PREFIX, REG_QUOTE, pg_regex_t, pg_regmatch_t } from '../../../include/regex/regex.ts';
import { MaxAllocSize } from '../../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocArray, allocObjs, copyAs, elemAt, firstOf, memOf, memcmp, memcpy, newArray, newBytes, numbers, offOf, ptrTo, reallocArr, subArr, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetName, DatumGetPointer, Int32GetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../../runtime/memory.ts';
import type { NameData } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { pg_wchar } from '../../../include/mb/pg_wchar.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ArrayBuildState, ArrayType } from '../../../include/utils/array.ts';

export const MAX_CACHED_RES = 32;

/** all the options of interest for regex functions */
export class pg_re_flags extends Struct {
  /** compile flags for Spencer's regex code */
  cflags: number = 0;
  /** do it globally (for each occurrence) */
  glob: boolean = false;
  $copy(s: any): void { this.cflags = s.cflags; this.glob = s.glob; }
  $clear(): void { this.cflags = 0; this.glob = false; }
  static at(p: pg_re_flags, i: number): pg_re_flags { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["cflags", 0, "i32", 0], ["glob", 4, "bool", 0]];
}

/** cross-call state for regexp_match and regexp_split functions */
export class regexp_matches_ctx extends Struct {
  /** data string in original TEXT form */
  orig_str: Ptr = null;
  /** number of places where pattern matched */
  nmatches: number = 0;
  /** number of capturing subpatterns */
  npatterns: number = 0;
  /** 0-based character indexes */
  match_locs: Arr<number> = null;
  /** 0-based index of next match to process */
  next_match: number = 0;
  /** has npatterns elements */
  elems: Arr<Datum> = null;
  /** has npatterns elements */
  nulls: Arr<boolean> = null;
  /** wide-char version of original string */
  wide_str: Arr<pg_wchar> = null;
  /** conversion buffer, if needed */
  conv_buf: Ptr = null;
  /** size thereof */
  conv_bufsiz: number = 0;
  $copy(s: any): void { this.orig_str = s.orig_str; this.nmatches = s.nmatches; this.npatterns = s.npatterns; this.match_locs = s.match_locs; this.next_match = s.next_match; this.elems = s.elems; this.nulls = s.nulls; this.wide_str = s.wide_str; this.conv_buf = s.conv_buf; this.conv_bufsiz = s.conv_bufsiz; }
  $clear(): void { this.orig_str = null; this.nmatches = 0; this.npatterns = 0; this.match_locs = null; this.next_match = 0; this.elems = null; this.nulls = null; this.wide_str = null; this.conv_buf = null; this.conv_bufsiz = 0; }
  static at(p: regexp_matches_ctx, i: number): regexp_matches_ctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["orig_str", 0, "ptr", 0], ["nmatches", 8, "i32", 0], ["npatterns", 12, "i32", 0], ["match_locs", 16, "ptr", 0], ["next_match", 24, "i32", 0], ["elems", 32, "ptr", 0], ["nulls", 40, "ptr", 0], ["wide_str", 48, "ptr", 0], ["conv_buf", 56, "ptr", 0], ["conv_bufsiz", 64, "i32", 0]];
}

/** this structure describes one cached regular expression */
export class cached_re_str extends Struct {
  /** memory context for this regexp */
  cre_context: MemoryContextData = null;
  /** original RE (not null terminated!) */
  cre_pat: Ptr = null;
  /** length of original RE, in bytes */
  cre_pat_len: number = 0;
  /** compile flags: extended,icase etc */
  cre_flags: number = 0;
  /** collation to use */
  cre_collation: Oid = 0;
  /** the compiled regular expression */
  cre_re: pg_regex_t = new pg_regex_t();
  $copy(s: any): void { this.cre_context = s.cre_context; this.cre_pat = s.cre_pat; this.cre_pat_len = s.cre_pat_len; this.cre_flags = s.cre_flags; this.cre_collation = s.cre_collation; this.cre_re.$set(s.cre_re); }
  $clear(): void { this.cre_context = null; this.cre_pat = null; this.cre_pat_len = 0; this.cre_flags = 0; this.cre_collation = 0; this.cre_re.$zero(); }
  static at(p: cached_re_str, i: number): cached_re_str { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["cre_context", 0, "ptr", 0], ["cre_pat", 8, "ptr", 0], ["cre_pat_len", 16, "i32", 0], ["cre_flags", 20, "i32", 0], ["cre_collation", 24, "u32", 0], ["cre_re", 32, "obj", 0, () => pg_regex_t]];
}

/** For error reports. */
const $c = 'regexp.c';

// all the options of interest for regex functions
// compile flags for Spencer's regex code
// do it globally (for each occurrence)
// cross-call state for regexp_match and regexp_split functions
// data string in original TEXT form
// number of places where pattern matched
// number of capturing subpatterns
// We store start char index and end+1 char index for each match
// so the number of entries in match_locs is nmatches * npatterns * 2
// 0-based character indexes
// 0-based index of next match to process
// workspace for build_regexp_match_result()
// has npatterns elements
// has npatterns elements
// wide-char version of original string
// conversion buffer, if needed
// size thereof
// We cache precompiled regular expressions using a "self organizing list"
// structure, in which recently-used items tend to be near the front.
// Whenever we use an entry, it's moved up to the front of the list.
// Over time, an item's average position corresponds to its frequency of use.
//
// When we first create an entry, it's inserted at the front of
// the array, dropping the entry at the end of the array if necessary to
// make room.  (This might seem to be weighting the new entry too heavily,
// but if we insert new entries further back, we'll be unable to adjust to
// a sudden shift in the query mix where we are presented with MAX_CACHED_RES
// never-before-seen items used circularly.  We ought to be able to handle
// that case, so we have to insert at the front.)
//
// Knuth mentions a variant strategy in which a used item is moved up just
// one place in the list.  Although he says this uses fewer comparisons on
// average, it seems not to adapt very well to the situation where you have
// both some reusable patterns and a steady stream of non-reusable patterns.
// A reusable pattern that isn't used at least as often as non-reusable
// patterns are seen will "fail to keep up" and will drop off the end of the
// cache.  With move-to-front, a reusable pattern is guaranteed to stay in
// the cache as long as it's used at least once in every MAX_CACHED_RES uses.
// this is the maximum number of cached regular expressions
// A parent memory context for regular expressions.
export let RegexpCacheMemoryContext: MemoryContextData = null;
export function set_RegexpCacheMemoryContext(v: MemoryContextData): MemoryContextData { return (RegexpCacheMemoryContext = v); }

// this structure describes one cached regular expression
// memory context for this regexp
// original RE (not null terminated!)
// length of original RE, in bytes
// compile flags: extended,icase etc
// collation to use
// the compiled regular expression
export let num_res: number = 0; // # of cached re's
export function set_num_res(v: number): number { return (num_res = v); }

export const re_array: cached_re_str[] = allocArray(cached_re_str, 32); // cached re's

// Local functions

/**
 * RE_compile_and_cache - compile a RE, caching if possible
 *
 * Returns regex_t *
 *
 * text_re --- the pattern, expressed as a TEXT object
 * cflags --- compile options for the pattern
 * collation --- collation to use for LC_CTYPE-dependent behavior
 *
 * Pattern is given in the database encoding.  We internally convert to
 * an array of pg_wchar, which is what Spencer's regex package wants.
 */
export function RE_compile_and_cache(text_re: Ptr, cflags: number, collation: Oid): pg_regex_t {
  const text_re_len: number = VARSIZE_ANY_EXHDR(text_re) | 0;
  const text_re_val: Ptr = VARDATA_ANY(text_re);
  let pattern: Arr<pg_wchar> = null;
  let pattern_len: number = 0;
  let i: number = 0;
  let regcomp_result: number = 0;
  let oldcontext: MemoryContextData = null;
  let re_temp = new cached_re_str();
  // Look for a match among previously compiled REs.  Since the data
  // structure is self-organizing with most-used entries at the front, our
  // search strategy can just be to scan from the front.
  for (i = 0; i < num_res; i++) {
    if (re_array[i].cre_pat_len === text_re_len && re_array[i].cre_flags === cflags && re_array[i].cre_collation === collation && memcmp(re_array[i].cre_pat, text_re_val, text_re_len) === 0) {
      // Found a match; move it to front if not there already.
      if (i > 0) {
        re_temp.$set(re_array[i]);
        copyAs(re_array[1], "obj", re_array[0], "obj", i * cached_re_str.$size);
        re_array[0].$set(re_temp);
      }
      return re_array[0].cre_re;
    }
  }
  // Set up the cache memory on first go through.
  if (RegexpCacheMemoryContext === null) {
    RegexpCacheMemoryContext = AllocSetContextCreateInternal(TopMemoryContext, $("RegexpCacheMemoryContext"), 0, 1024, 8192);
  }
  // Couldn't find it, so try to compile the new RE.  To avoid leaking
  // resources on failure, we build into the re_temp local.
  // Convert pattern string to wide characters
  pattern = numbers(Uint32Array, text_re_len + 1);
  pattern_len = pg_mb2wchar_with_len(text_re_val, pattern, text_re_len);
  // Make a memory context for this compiled regexp.  This is initially a
  // child of the current memory context, so it will be cleaned up
  // automatically if compilation is interrupted and throws an ERROR. We'll
  // re-parent it under the longer lived cache context if we make it to the
  // bottom of this function.
  re_temp.cre_context = AllocSetContextCreateInternal(CurrentMemoryContext, $("RegexpMemoryContext"), 0, 1024, 8192);
  oldcontext = MemoryContextSwitchTo(re_temp.cre_context);
  regcomp_result = pg_regcomp(re_temp.cre_re, pattern, pattern_len, cflags, collation);
  pfree(typed(pattern, "u32"));
  if (regcomp_result !== REG_OKAY) {
    const errMsg = newBytes(100);
    // re didn't compile (no need for pg_regfree, if so)
    pg_regerror(regcomp_result, re_temp.cre_re, errMsg, 100);
    throw ereport(21, $c, 221, 'RE_compile_and_cache')(errcode(302252162), errmsg("invalid regular expression: %s", errMsg));
  }
  // Copy the pattern into the per-regexp memory context.
  re_temp.cre_pat = palloc(text_re_len + 1);
  memcpy(re_temp.cre_pat, text_re_val, text_re_len);
  // NUL-terminate it only for the benefit of the identifier used for the
  // memory context, visible in the pg_backend_memory_contexts view.
  re_temp.cre_pat.$put(text_re_len, 0);
  MemoryContextSetIdentifier(re_temp.cre_context, re_temp.cre_pat);
  re_temp.cre_pat_len = text_re_len;
  re_temp.cre_flags = cflags;
  re_temp.cre_collation = collation;
  // Okay, we have a valid new item in re_temp; insert it into the storage
  // array.  Discard last entry if needed.
  if (num_res >= MAX_CACHED_RES) {
    --num_res;
    // Delete the memory context holding the regexp and pattern.
    MemoryContextDelete(re_array[num_res].cre_context);
  }
  // Re-parent the memory context to our long-lived cache context.
  MemoryContextSetParent(re_temp.cre_context, RegexpCacheMemoryContext);
  if (num_res > 0) {
    copyAs(re_array[1], "obj", re_array[0], "obj", num_res * cached_re_str.$size);
  }
  re_array[0].$set(re_temp);
  num_res++;
  MemoryContextSwitchTo(oldcontext);
  return re_array[0].cre_re;
}

/**
 * RE_wchar_execute - execute a RE on pg_wchar data
 *
 * Returns true on match, false on no match
 *
 * re --- the compiled pattern as returned by RE_compile_and_cache
 * data --- the data to match against (need not be null-terminated)
 * data_len --- the length of the data string
 * start_search -- the offset in the data to start searching
 * nmatch, pmatch  --- optional return area for match details
 *
 * Data is given as array of pg_wchar which is what Spencer's regex package
 * wants.
 */
export function RE_wchar_execute(re: pg_regex_t, data: Arr<pg_wchar>, data_len: number, start_search: number, nmatch: number, pmatch: pg_regmatch_t): boolean {
  let regexec_result: number = 0;
  // Perform RE match and return result
  regexec_result = pg_regexec(re, data, data_len, start_search, null, nmatch, pmatch, 0);
  // no details
  if (regexec_result !== REG_OKAY && regexec_result !== REG_NOMATCH) {
    const errMsg = newBytes(100);
    // re failed???
    pg_regerror(regexec_result, re, errMsg, 100);
    throw ereport(21, $c, 302, 'RE_wchar_execute')(errcode(302252162), errmsg("regular expression failed: %s", errMsg));
  }
  return regexec_result === REG_OKAY;
}

/**
 * RE_execute - execute a RE
 *
 * Returns true on match, false on no match
 *
 * re --- the compiled pattern as returned by RE_compile_and_cache
 * dat --- the data to match against (need not be null-terminated)
 * dat_len --- the length of the data string
 * nmatch, pmatch  --- optional return area for match details
 *
 * Data is given in the database encoding.  We internally
 * convert to array of pg_wchar which is what Spencer's regex package wants.
 */
export function RE_execute(re: pg_regex_t, dat: Ptr, dat_len: number, nmatch: number, pmatch: pg_regmatch_t): boolean {
  let data: Arr<pg_wchar> = null;
  let data_len: number = 0;
  let match: boolean = false;
  // Convert data string to wide characters
  data = numbers(Uint32Array, dat_len + 1);
  data_len = pg_mb2wchar_with_len(dat, data, dat_len);
  // Perform RE match and return result
  match = RE_wchar_execute(re, data, data_len, 0, nmatch, pmatch);
  pfree(typed(data, "u32"));
  return match;
}

/**
 * RE_compile_and_execute - compile and execute a RE
 *
 * Returns true on match, false on no match
 *
 * text_re --- the pattern, expressed as a TEXT object
 * dat --- the data to match against (need not be null-terminated)
 * dat_len --- the length of the data string
 * cflags --- compile options for the pattern
 * collation --- collation to use for LC_CTYPE-dependent behavior
 * nmatch, pmatch  --- optional return area for match details
 *
 * Both pattern and data are given in the database encoding.  We internally
 * convert to array of pg_wchar which is what Spencer's regex package wants.
 */
export function RE_compile_and_execute(text_re: Ptr, dat: Ptr, dat_len: number, cflags: number, collation: Oid, nmatch: number, pmatch: pg_regmatch_t): boolean {
  let re: pg_regex_t = null;
  // Use REG_NOSUB if caller does not want sub-match details
  if (nmatch < 2) {
    cflags |= REG_NOSUB;
  }
  // Compile RE
  re = RE_compile_and_cache(text_re, cflags, collation);
  return RE_execute(re, dat, dat_len, nmatch, pmatch);
}

/**
 * parse_re_flags - parse the options argument of regexp_match and friends
 *
 * flags --- output argument, filled with desired options
 * opts --- TEXT object, or NULL for defaults
 *
 * This accepts all the options allowed by any of the callers; callers that
 * don't want some have to reject them after the fact.
 */
export function parse_re_flags(flags: pg_re_flags, opts: Ptr): void {
  // regex flavor is always folded into the compile flags
  flags.cflags = REG_ADVANCED;
  flags.glob = false;
  if (opts) {
    const opt_p: Ptr = VARDATA_ANY(opts);
    const opt_len: number = VARSIZE_ANY_EXHDR(opts) | 0;
    let i: number = 0;
    for (i = 0; i < opt_len; i++) {
      switch (opt_p.$m.i8[opt_p.$o + i]) {
        case 103 /* 'g' */:
          flags.glob = true;
          break;
        case 98 /* 'b' */: // BREs (but why???)
          flags.cflags &= -8;
          break;
        case 99 /* 'c' */: // case sensitive
          flags.cflags &= ~REG_ICASE;
          break;
        case 101 /* 'e' */: // plain EREs
          flags.cflags |= REG_EXTENDED;
          flags.cflags &= -8;
          break;
        case 105 /* 'i' */: // case insensitive
          flags.cflags |= REG_ICASE;
          break;
        case 109 /* 'm' */: // Perloid synonym for n
        case 110 /* 'n' */: // \n affects ^ $ . [^
          flags.cflags |= REG_NEWLINE;
          break;
        case 112 /* 'p' */: // ~Perl, \n affects . [^
          flags.cflags |= REG_NLSTOP;
          flags.cflags &= ~REG_NLANCH;
          break;
        case 113 /* 'q' */: // literal string
          flags.cflags |= REG_QUOTE;
          flags.cflags &= -4;
          break;
        case 115 /* 's' */: // single line, \n ordinary
          flags.cflags &= ~REG_NEWLINE;
          break;
        case 116 /* 't' */: // tight syntax
          flags.cflags &= ~REG_EXPANDED;
          break;
        case 119 /* 'w' */: // weird, \n affects ^ $ only
          flags.cflags &= ~REG_NLSTOP;
          flags.cflags |= REG_NLANCH;
          break;
        case 120 /* 'x' */: // expanded syntax
          flags.cflags |= REG_EXPANDED;
          break;
        default:
          throw ereport(21, $c, 443, 'parse_re_flags')(errcode(50856066), errmsg("invalid regular expression option: \"%.*s\"", pg_mblen_range(opt_p.$add(i), opt_p.$add(opt_len)), opt_p.$add(i)));
          break;
      }
    }
  }
}

/** interface routines called by the function manager */
export function nameregexeq(fcinfo: FunctionCallInfoBaseData): Datum {
  const n: NameData = DatumGetName(fcinfo.args[0].value);
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  return BoolGetDatum(RE_compile_and_execute(p, n.data, strlen(n.data) | 0, 3, fcinfo.fncollation, 0, null));
}

export function nameregexne(fcinfo: FunctionCallInfoBaseData): Datum {
  const n: NameData = DatumGetName(fcinfo.args[0].value);
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  return BoolGetDatum(!RE_compile_and_execute(p, n.data, strlen(n.data) | 0, 3, fcinfo.fncollation, 0, null));
}

export function textregexeq(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  return BoolGetDatum(RE_compile_and_execute(p, VARDATA_ANY(s), VARSIZE_ANY_EXHDR(s) | 0, 3, fcinfo.fncollation, 0, null));
}

export function textregexne(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  return BoolGetDatum(!RE_compile_and_execute(p, VARDATA_ANY(s), VARSIZE_ANY_EXHDR(s) | 0, 3, fcinfo.fncollation, 0, null));
}

/**
 * routines that use the regexp stuff, but ignore the case.
 * for this, we use the REG_ICASE flag to pg_regcomp
 */
export function nameicregexeq(fcinfo: FunctionCallInfoBaseData): Datum {
  const n: NameData = DatumGetName(fcinfo.args[0].value);
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  return BoolGetDatum(RE_compile_and_execute(p, n.data, strlen(n.data) | 0, 11, fcinfo.fncollation, 0, null));
}

export function nameicregexne(fcinfo: FunctionCallInfoBaseData): Datum {
  const n: NameData = DatumGetName(fcinfo.args[0].value);
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  return BoolGetDatum(!RE_compile_and_execute(p, n.data, strlen(n.data) | 0, 11, fcinfo.fncollation, 0, null));
}

export function texticregexeq(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  return BoolGetDatum(RE_compile_and_execute(p, VARDATA_ANY(s), VARSIZE_ANY_EXHDR(s) | 0, 11, fcinfo.fncollation, 0, null));
}

export function texticregexne(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  return BoolGetDatum(!RE_compile_and_execute(p, VARDATA_ANY(s), VARSIZE_ANY_EXHDR(s) | 0, 11, fcinfo.fncollation, 0, null));
}

/**
 * textregexsubstr()
 *   Return a substring matched by a regular expression.
 */
export function textregexsubstr(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let re: pg_regex_t = null;
  let so: number = 0;
  let eo: number = 0;
  // Compile RE
  re = RE_compile_and_cache(p, REG_ADVANCED, fcinfo.fncollation);
  const pmatch = allocArray(pg_regmatch_t, 2);
  // We pass two regmatch_t structs to get info about the overall match and
  // the match for the first parenthesized subexpression (if any). If there
  // is a parenthesized subexpression, we return what it matched; else
  // return what the whole regexp matched.
  if (!RE_execute(re, VARDATA_ANY(s), VARSIZE_ANY_EXHDR(s) | 0, 2, firstOf(pmatch))) {
    fcinfo.isnull = true; // definitely no match
    return 0;
  }
  if (re.re_nsub > 0) {
    // has parenthesized subexpressions, use the first one
    so = pmatch[1].rm_so | 0;
    eo = pmatch[1].rm_eo | 0;
  } else {
    // no parenthesized subexpression, use whole match
    so = pmatch[0].rm_so | 0;
    eo = pmatch[0].rm_eo | 0;
  }
  // It is possible to have a match to the whole pattern but no match for a
  // subexpression; for example 'foo(bar)?' is considered to match 'foo' but
  // there is no subexpression match.  So this extra test for match failure
  // is not redundant.
  if (so < 0 || eo < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return DirectFunctionCall3Coll(text_substr, 0, s ?? 0, Int32GetDatum(so + 1), Int32GetDatum(eo - so));
}

/**
 * textregexreplace_noopt()
 *   Return a string matched by a regular expression, with replacement.
 *
 * This version doesn't have an option argument: we default to case
 * sensitive match, replace the first instance only.
 */
export function textregexreplace_noopt(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const r: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  return replace_text_regexp(s, p, r, 3, fcinfo.fncollation, 0, 1) ?? 0;
}

/**
 * textregexreplace()
 *   Return a string matched by a regular expression, with replacement.
 */
export function textregexreplace(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const r: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  const opt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value));
  // regexp_replace() with four arguments will be preferentially resolved as
  // this form when the fourth argument is of type UNKNOWN.  However, the
  // user might have intended to call textregexreplace_extended_no_n.  If we
  // see flags that look like an integer, emit the same error that
  // parse_re_flags would, but add a HINT about how to fix it.
  if (VARSIZE_ANY_EXHDR(opt) > 0) {
    const opt_p: Ptr = VARDATA_ANY(opt);
    const end_p: Ptr = opt_p.$add(VARSIZE_ANY_EXHDR(opt));
    if (opt_p.$m.i8[opt_p.$o] >= 48 /* '0' */ && opt_p.$m.i8[opt_p.$o] <= 57 /* '9' */) {
      throw ereport(21, $c, 679, 'textregexreplace')(errcode(50856066), errmsg("invalid regular expression option: \"%.*s\"", pg_mblen_range(opt_p, end_p), opt_p), errhint("If you meant to use regexp_replace() with a start parameter, cast the fourth argument to integer explicitly."));
    }
  }
  const flags = new pg_re_flags();
  parse_re_flags(flags, opt);
  return replace_text_regexp(s, p, r, flags.cflags, fcinfo.fncollation, 0, flags.glob ? 0 : 1) ?? 0;
}

/**
 * textregexreplace_extended()
 *   Return a string matched by a regular expression, with replacement.
 *   Extends textregexreplace by allowing a start position and the
 *   choice of the occurrence to replace (0 means all occurrences).
 */
export function textregexreplace_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const p: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const r: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let start: number = 1;
  let n: number = 1;
  const flags: Ptr = fcinfo.nargs > 5 ? pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[5].value)) : null;
  // Collect optional parameters
  if (fcinfo.nargs > 3) {
    start = DatumGetInt32(fcinfo.args[3].value);
    if (start <= 0) {
      throw ereport(21, $c, 715, 'textregexreplace_extended')(errcode(50856066), errmsg("invalid value for parameter \"%s\": %d", "start", start));
    }
  }
  if (fcinfo.nargs > 4) {
    n = DatumGetInt32(fcinfo.args[4].value);
    if (n < 0) {
      throw ereport(21, $c, 724, 'textregexreplace_extended')(errcode(50856066), errmsg("invalid value for parameter \"%s\": %d", "n", n));
    }
  }
  const re_flags = new pg_re_flags();
  // Determine options
  parse_re_flags(re_flags, flags);
  // If N was not specified, deduce it from the 'g' flag
  if (fcinfo.nargs <= 4) {
    n = re_flags.glob ? 0 : 1;
  }
  // Do the replacement(s)
  return replace_text_regexp(s, p, r, re_flags.cflags, fcinfo.fncollation, start - 1, n) ?? 0;
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function textregexreplace_extended_no_n(fcinfo: FunctionCallInfoBaseData): Datum {
  return textregexreplace_extended(fcinfo);
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function textregexreplace_extended_no_flags(fcinfo: FunctionCallInfoBaseData): Datum {
  return textregexreplace_extended(fcinfo);
}

/**
 * similar_to_escape(), similar_escape()
 *
 * Convert a SQL "SIMILAR TO" regexp pattern to POSIX style, so it can be
 * used by our regexp engine.
 *
 * similar_escape_internal() is the common workhorse for three SQL-exposed
 * functions.  esc_text can be passed as NULL to select the default escape
 * (which is '\'), or as an empty string to select no escape character.
 */
export function similar_escape_internal(pat_text: Ptr, esc_text: Ptr): Ptr {
  let $tmp: Ptr;
  let result: Ptr = null;
  let p$: Mem = null, p = 0;
  let e: Ptr = null;
  let r$: Mem = null, r = 0;
  let plen: number = 0;
  let elen: number = 0;
  let pend: Ptr = null;
  let afterescape: boolean = false;
  let nquotes: number = 0;
  let bracket_depth: number = 0; // square bracket nesting level
  let charclass_pos: number = 0; // position inside a character class
  p$ = memOf($tmp = VARDATA_ANY(pat_text)), p = offOf($tmp);
  plen = VARSIZE_ANY_EXHDR(pat_text) | 0;
  pend = ptrTo(p$, p + plen);
  if (esc_text === null) {
    // No ESCAPE clause provided; default to backslash as escape
    e = $("\\");
    elen = 1;
  } else {
    e = VARDATA_ANY(esc_text);
    elen = VARSIZE_ANY_EXHDR(esc_text) | 0;
    if (elen === 0) {
      e = null; // no escape character
    } else if (elen > 1) {
      const escape_mblen: number = pg_mbstrlen_with_len(e, elen);
      if (escape_mblen > 1) {
        throw ereport(21, $c, 802, 'similar_escape_internal')(errcode(84410498), errmsg("invalid escape string"), errhint("Escape string must be empty or one character."));
      }
    }
  }
  // We surround the transformed input string with
  //     ^(?: ... )$
  // which requires some explanation.  We need "^" and "$" to force
  // the pattern to match the entire input string as per the SQL spec.
  // The "(?:" and ")" are a non-capturing set of parens; we have to have
  // parens in case the string contains "|", else the "^" and "$" will
  // be bound into the first and last alternatives which is not what we
  // want, and the parens must be non capturing because we don't want them
  // to count when selecting output for SUBSTRING.
  //
  // When the pattern is divided into three parts by escape-double-quotes,
  // what we emit is
  //     ^(?:part1){1,1}?(part2){1,1}(?:part3)$
  // which requires even more explanation.  The "{1,1}?" on part1 makes it
  // non-greedy so that it will match the smallest possible amount of text
  // not the largest, as required by SQL.  The plain parens around part2
  // are capturing parens so that that part is what controls the result of
  // SUBSTRING.  The "{1,1}" forces part2 to be greedy, so that it matches
  // the largest possible amount of text; hence part3 must match the
  // smallest amount of text, as required by SQL.  We don't need an explicit
  // greediness marker on part3.  Note that this also confines the effects
  // of any "|" characters to the respective part, which is what we want.
  //
  // The SQL spec says that SUBSTRING's pattern must contain exactly two
  // escape-double-quotes, but we only complain if there's more than two.
  // With none, we act as though part1 and part3 are empty; with one, we
  // act as though part3 is empty.  Both behaviors fall out of omitting
  // the relevant part separators in the above expansion.  If the result
  // of this function is used in a plain regexp match (SIMILAR TO), the
  // escape-double-quotes have no effect on the match behavior.
  //
  // While we don't fully validate character classes (bracket expressions),
  // we do need to parse them well enough to know where they end.
  // "charclass_pos" tracks where we are in a character class.
  // Its value is uninteresting when bracket_depth is 0.
  // But when bracket_depth > 0, it will be
  //   1: right after the opening '[' (a following '^' will negate
  //      the class, while ']' is a literal character)
  //   2: right after a '^' after the opening '[' (']' is still a literal
  //      character)
  //   3 or more: further inside the character class (']' ends the class)
  // We need room for the prefix/postfix and part separators, plus as many
  // as 3 output bytes per input byte; since the input is at most 1GB this
  // can't overflow size_t.
  result = palloc(VARHDRSZ + 23 + 3 * plen);
  r$ = memOf($tmp = VARDATA(result)), r = offOf($tmp);
  r$.i8[r++] = 94 /* '^' */;
  r$.i8[r++] = 40 /* '(' */;
  r$.i8[r++] = 63 /* '?' */;
  r$.i8[r++] = 58 /* ':' */;
  while (plen > 0) {
    const pchar: number = p$.i8[p];
    // If both the escape character and the current character from the
    // pattern are multi-byte, we need to take the slow path.
    //
    // But if one of them is single-byte, we can process the pattern one
    // byte at a time, ignoring multi-byte characters.  (This works
    // because all server-encodings have the property that a valid
    // multi-byte character representation cannot contain the
    // representation of a valid single-byte character.)
    if (elen > 1) {
      const mblen: number = pg_mblen_range(ptrTo(p$, p), pend);
      if (mblen > 1) {
        // slow, multi-byte path
        if (afterescape) {
          r$.i8[r++] = 92 /* '\' */;
          memcpy(ptrTo(r$, r), ptrTo(p$, p), mblen);
          r += mblen;
          afterescape = false;
        } else if (e !== null && elen === mblen && memcmp(e, ptrTo(p$, p), mblen) === 0) {
          // SQL escape character; do not send to output
          afterescape = true;
        } else {
          // We know it's a multi-byte character, so we don't need
          // to do all the comparisons to single-byte characters
          // that we do below.
          memcpy(ptrTo(r$, r), ptrTo(p$, p), mblen);
          r += mblen;
        }
        p += mblen;
        plen -= mblen;
        continue;
      }
    }
    // fast path
    if (afterescape) {
      if (pchar === 34 /* '"' */ && bracket_depth < 1) {
        // escape-double-quote?
        // emit appropriate part separator, per notes above
        if (nquotes === 0) {
          r$.i8[r++] = 41 /* ')' */;
          r$.i8[r++] = 123 /* '{' */;
          r$.i8[r++] = 49 /* '1' */;
          r$.i8[r++] = 44 /* ',' */;
          r$.i8[r++] = 49 /* '1' */;
          r$.i8[r++] = 125 /* '}' */;
          r$.i8[r++] = 63 /* '?' */;
          r$.i8[r++] = 40 /* '(' */;
        } else if (nquotes === 1) {
          r$.i8[r++] = 41 /* ')' */;
          r$.i8[r++] = 123 /* '{' */;
          r$.i8[r++] = 49 /* '1' */;
          r$.i8[r++] = 44 /* ',' */;
          r$.i8[r++] = 49 /* '1' */;
          r$.i8[r++] = 125 /* '}' */;
          r$.i8[r++] = 40 /* '(' */;
          r$.i8[r++] = 63 /* '?' */;
          r$.i8[r++] = 58 /* ':' */;
        } else {
          throw ereport(21, $c, 949, 'similar_escape_internal')(errcode(318767234), errmsg("SQL regular expression may not contain more than two escape-double-quote separators"));
        }
        nquotes++;
      } else {
        // We allow any character at all to be escaped; notably, this
        // allows access to POSIX character-class escapes such as
        // "\d".  The SQL spec is considerably more restrictive.
        r$.i8[r++] = 92 /* '\' */;
        r$.i8[r++] = pchar;
        // If we encounter an escaped character in a character class,
        // we are no longer at the beginning.
        charclass_pos = 3;
      }
      afterescape = false;
    } else if (e !== null && pchar === e.$m.i8[e.$o]) {
      // SQL escape character; do not send to output
      afterescape = true;
    } else if (bracket_depth > 0) {
      // inside a character class
      if (pchar === 92 /* '\' */) {
        // If we're here, backslash is not the SQL escape character,
        // so treat it as a literal class element, which requires
        // doubling it.  (This matches our behavior for backslashes
        // outside character classes.)
        r$.i8[r++] = 92 /* '\' */;
      }
      r$.i8[r++] = pchar;
      // parse the character class well enough to identify ending ']'
      if (pchar === 93 /* ']' */ && charclass_pos > 2) {
        // found the real end of a bracket pair
        bracket_depth--;
        // don't reset charclass_pos, this may be an inner bracket
      } else if (pchar === 91 /* '[' */) {
        // start of a nested bracket pair
        bracket_depth++;
        // We are no longer at the beginning of a character class.
        // (The nested bracket pair is a collating element, not a
        // character class in its own right.)
        charclass_pos = 3;
      } else if (pchar === 94 /* '^' */) {
        // A caret right after the opening bracket negates the
        // character class.  In that case, the following will
        // increment charclass_pos from 1 to 2, so that a following
        // ']' is still a literal character and does not end the
        // character class.  If we are further inside a character
        // class, charclass_pos might get incremented past 3, which is
        // fine.
        charclass_pos++;
      } else {
        // Anything else (including a backslash or leading ']') is an
        // element of the character class, so we are no longer at the
        // beginning of the class.
        charclass_pos = 3;
      }
    } else if (pchar === 91 /* '[' */) {
      // start of a character class
      r$.i8[r++] = pchar;
      bracket_depth = 1;
      charclass_pos = 1;
    } else if (pchar === 37 /* '%' */) {
      r$.i8[r++] = 46 /* '.' */;
      r$.i8[r++] = 42 /* \x2a */;
    } else if (pchar === 95 /* '_' */) {
      r$.i8[r++] = 46 /* '.' */;
    } else if (pchar === 40 /* '(' */) {
      // convert to non-capturing parenthesis
      r$.i8[r++] = 40 /* '(' */;
      r$.i8[r++] = 63 /* '?' */;
      r$.i8[r++] = 58 /* ':' */;
    } else if (pchar === 92 /* '\' */ || pchar === 46 /* '.' */ || pchar === 94 /* '^' */ || pchar === 36 /* '$' */) {
      r$.i8[r++] = 92 /* '\' */;
      r$.i8[r++] = pchar;
    } else {
      r$.i8[r++] = pchar;
    }
    p++, plen--;
  }
  r$.i8[r++] = 41 /* ')' */;
  r$.i8[r++] = 36 /* '$' */;
  SET_VARSIZE(result, r - result.$o);
  return result;
}

/** similar_to_escape(pattern, escape) */
export function similar_to_escape_2(fcinfo: FunctionCallInfoBaseData): Datum {
  const pat_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const esc_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: Ptr = null;
  result = similar_escape_internal(pat_text, esc_text);
  return result ?? 0;
}

/**
 * similar_to_escape(pattern)
 * Inserts a default escape character.
 */
export function similar_to_escape_1(fcinfo: FunctionCallInfoBaseData): Datum {
  const pat_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let result: Ptr = null;
  result = similar_escape_internal(pat_text, null);
  return result ?? 0;
}

/**
 * similar_escape(pattern, escape)
 *
 * Legacy function for compatibility with views stored using the
 * pre-v13 expansion of SIMILAR TO.  Unlike the above functions, this
 * is non-strict, which leads to not-per-spec handling of "ESCAPE NULL".
 */
export function similar_escape(fcinfo: FunctionCallInfoBaseData): Datum {
  let pat_text: Ptr = null;
  let esc_text: Ptr = null;
  let result: Ptr = null;
  // This function is not strict, so must test explicitly
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  pat_text = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  if (fcinfo.args[1].isnull) {
    esc_text = null; // use default escape character
  } else {
    esc_text = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  }
  result = similar_escape_internal(pat_text, esc_text);
  return result ?? 0;
}

/**
 * regexp_count()
 *   Return the number of matches of a pattern within a string.
 */
export function regexp_count(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pattern: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let start: number = 1;
  const flags: Ptr = fcinfo.nargs > 3 ? pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value)) : null;
  let matchctx: regexp_matches_ctx = null;
  // Collect optional parameters
  if (fcinfo.nargs > 2) {
    start = DatumGetInt32(fcinfo.args[2].value);
    if (start <= 0) {
      throw ereport(21, $c, 1152, 'regexp_count')(errcode(50856066), errmsg("invalid value for parameter \"%s\": %d", "start", start));
    }
  }
  const re_flags = new pg_re_flags();
  // Determine options
  parse_re_flags(re_flags, flags);
  // User mustn't specify 'g'
  if (re_flags.glob) {
    throw ereport(21, $c, 1162, 'regexp_count')(errcode(50856066), errmsg("%s does not support the \"global\" option", "regexp_count()"));
  }
  // translator: %s is a SQL function name
  // But we find all the matches anyway
  re_flags.glob = true;
  // Do the matching
  matchctx = setup_regexp_matches(str, pattern, re_flags, start - 1, fcinfo.fncollation, false, false, false);
  // can ignore subexprs
  return Int32GetDatum(matchctx.nmatches);
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_count_no_start(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_count(fcinfo);
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_count_no_flags(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_count(fcinfo);
}

/**
 * regexp_instr()
 *   Return the match's position within the string
 */
export function regexp_instr(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pattern: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let start: number = 1;
  let n: number = 1;
  let endoption: number = 0;
  const flags: Ptr = fcinfo.nargs > 5 ? pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[5].value)) : null;
  let subexpr: number = 0;
  let pos: number = 0;
  let matchctx: regexp_matches_ctx = null;
  // Collect optional parameters
  if (fcinfo.nargs > 2) {
    start = DatumGetInt32(fcinfo.args[2].value);
    if (start <= 0) {
      throw ereport(21, $c, 1216, 'regexp_instr')(errcode(50856066), errmsg("invalid value for parameter \"%s\": %d", "start", start));
    }
  }
  if (fcinfo.nargs > 3) {
    n = DatumGetInt32(fcinfo.args[3].value);
    if (n <= 0) {
      throw ereport(21, $c, 1225, 'regexp_instr')(errcode(50856066), errmsg("invalid value for parameter \"%s\": %d", "n", n));
    }
  }
  if (fcinfo.nargs > 4) {
    endoption = DatumGetInt32(fcinfo.args[4].value);
    if (endoption !== 0 && endoption !== 1) {
      throw ereport(21, $c, 1234, 'regexp_instr')(errcode(50856066), errmsg("invalid value for parameter \"%s\": %d", "endoption", endoption));
    }
  }
  if (fcinfo.nargs > 6) {
    subexpr = DatumGetInt32(fcinfo.args[6].value);
    if (subexpr < 0) {
      throw ereport(21, $c, 1243, 'regexp_instr')(errcode(50856066), errmsg("invalid value for parameter \"%s\": %d", "subexpr", subexpr));
    }
  }
  const re_flags = new pg_re_flags();
  // Determine options
  parse_re_flags(re_flags, flags);
  // User mustn't specify 'g'
  if (re_flags.glob) {
    throw ereport(21, $c, 1253, 'regexp_instr')(errcode(50856066), errmsg("%s does not support the \"global\" option", "regexp_instr()"));
  }
  // translator: %s is a SQL function name
  // But we find all the matches anyway
  re_flags.glob = true;
  // Do the matching
  matchctx = setup_regexp_matches(str, pattern, re_flags, start - 1, fcinfo.fncollation, subexpr > 0, false, false);
  // need submatches?
  // When n exceeds matches return 0 (includes case of no matches)
  if (n > matchctx.nmatches) {
    return Int32GetDatum(0);
  }
  // When subexpr exceeds number of subexpressions return 0
  if (subexpr > matchctx.npatterns) {
    return Int32GetDatum(0);
  }
  // Select the appropriate match position to return
  pos = (n - 1) * matchctx.npatterns;
  if (subexpr > 0) {
    pos += subexpr - 1;
  }
  pos = pos * 2;
  if (endoption === 1) {
    pos += 1;
  }
  if (matchctx.match_locs[pos] >= 0) {
    return Int32GetDatum(matchctx.match_locs[pos] + 1);
  } else {
    return Int32GetDatum(0); // position not identifiable
  }
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_instr_no_start(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_instr(fcinfo);
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_instr_no_n(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_instr(fcinfo);
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_instr_no_endoption(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_instr(fcinfo);
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_instr_no_flags(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_instr(fcinfo);
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_instr_no_subexpr(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_instr(fcinfo);
}

/**
 * regexp_like()
 *   Test for a pattern match within a string.
 */
export function regexp_like(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pattern: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const flags: Ptr = fcinfo.nargs > 2 ? pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)) : null;
  const re_flags = new pg_re_flags();
  // Determine options
  parse_re_flags(re_flags, flags);
  // User mustn't specify 'g'
  if (re_flags.glob) {
    throw ereport(21, $c, 1340, 'regexp_like')(errcode(50856066), errmsg("%s does not support the \"global\" option", "regexp_like()"));
  }
  // translator: %s is a SQL function name
  // Otherwise it's like textregexeq/texticregexeq
  return BoolGetDatum(RE_compile_and_execute(pattern, VARDATA_ANY(str), VARSIZE_ANY_EXHDR(str) | 0, re_flags.cflags, fcinfo.fncollation, 0, null));
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_like_no_flags(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_like(fcinfo);
}

/**
 * regexp_match()
 *   Return the first substring(s) matching a pattern within a string.
 */
export function regexp_match(fcinfo: FunctionCallInfoBaseData): Datum {
  const orig_str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pattern: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const flags: Ptr = fcinfo.nargs > 2 ? pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)) : null;
  let matchctx: regexp_matches_ctx = null;
  const re_flags = new pg_re_flags();
  // Determine options
  parse_re_flags(re_flags, flags);
  // User mustn't specify 'g'
  if (re_flags.glob) {
    throw ereport(21, $c, 1379, 'regexp_match')(errcode(50856066), errmsg("%s does not support the \"global\" option", "regexp_match()"), errhint("Use the regexp_matches function instead."));
  }
  // translator: %s is a SQL function name
  matchctx = setup_regexp_matches(orig_str, pattern, re_flags, 0, fcinfo.fncollation, true, false, false);
  if (matchctx.nmatches === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  // Create workspace that build_regexp_match_result needs
  matchctx.elems = newArray<Datum>(matchctx.npatterns, 0);
  matchctx.nulls = newArray(matchctx.npatterns, false);
  return build_regexp_match_result(matchctx) ?? 0;
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_match_no_flags(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_match(fcinfo);
}

/**
 * regexp_matches()
 *   Return a table of all matches of a pattern within a string.
 */
export function regexp_matches(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let matchctx: regexp_matches_ctx = null;
  if (fcinfo.flinfo.fn_extra === null) {
    const pattern: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
    const flags: Ptr = fcinfo.nargs > 2 ? pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)) : null;
    let oldcontext: MemoryContextData = null;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    const re_flags = new pg_re_flags();
    // Determine options
    parse_re_flags(re_flags, flags);
    // be sure to copy the input string into the multi-call ctx
    matchctx = setup_regexp_matches(pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value)), pattern, re_flags, 0, fcinfo.fncollation, true, false, false);
    // Pre-create workspace that build_regexp_match_result needs
    matchctx.elems = newArray<Datum>(matchctx.npatterns, 0);
    matchctx.nulls = newArray(matchctx.npatterns, false);
    MemoryContextSwitchTo(oldcontext);
    funcctx.user_fctx = matchctx;
  }
  funcctx = per_MultiFuncCall(fcinfo);
  matchctx = funcctx.user_fctx;
  if (matchctx.next_match < matchctx.nmatches) {
    let result_ary: ArrayType = null;
    result_ary = build_regexp_match_result(matchctx);
    matchctx.next_match++;
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result_ary ?? 0;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_matches_no_flags(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_matches(fcinfo);
}

/**
 * setup_regexp_matches --- do the initial matching for regexp_match,
 *   regexp_split, and related functions
 *
 * To avoid having to re-find the compiled pattern on each call, we do
 * all the matching in one swoop.  The returned regexp_matches_ctx contains
 * the locations of all the substrings matching the pattern.
 *
 * start_search: the character (not byte) offset in orig_str at which to
 * begin the search.  Returned positions are relative to orig_str anyway.
 * use_subpatterns: collect data about matches to parenthesized subexpressions.
 * ignore_degenerate: ignore zero-length matches.
 * fetching_unmatched: caller wants to fetch unmatched substrings.
 *
 * We don't currently assume that fetching_unmatched is exclusive of fetching
 * the matched text too; if it's set, the conversion buffer is large enough to
 * fetch any single matched or unmatched string, but not any larger
 * substring.  (In practice, when splitting the matches are usually small
 * anyway, and it didn't seem worth complicating the code further.)
 */
export function setup_regexp_matches(orig_str: Ptr, pattern: Ptr, re_flags: pg_re_flags, start_search: number, collation: Oid, use_subpatterns: boolean, ignore_degenerate: boolean, fetching_unmatched: boolean): regexp_matches_ctx {
  const matchctx: regexp_matches_ctx = new regexp_matches_ctx();
  const eml: number = pg_database_encoding_max_length();
  let orig_len: number = 0;
  let wide_str: Arr<pg_wchar> = null;
  let wide_len: number = 0;
  let cflags: number = 0;
  let cpattern: pg_regex_t = null;
  let pmatch: pg_regmatch_t = null;
  let pmatch_len: number = 0;
  let array_len: number = 0;
  let array_idx: number = 0;
  let prev_match_end: number = 0;
  let prev_valid_match_end: number = 0;
  let maxlen: number = 0; // largest fetch length in characters
  // save original string --- we'll extract result substrings from it
  matchctx.orig_str = orig_str;
  // convert string to pg_wchar form for matching
  orig_len = VARSIZE_ANY_EXHDR(orig_str) | 0;
  wide_str = numbers(Uint32Array, orig_len + 1);
  wide_len = pg_mb2wchar_with_len(VARDATA_ANY(orig_str), wide_str, orig_len);
  // set up the compiled pattern
  cflags = re_flags.cflags;
  if (!use_subpatterns) {
    cflags |= REG_NOSUB;
  }
  cpattern = RE_compile_and_cache(pattern, cflags, collation);
  // do we want to remember subpatterns?
  if (use_subpatterns && cpattern.re_nsub > 0) {
    matchctx.npatterns = cpattern.re_nsub | 0;
    pmatch_len = cpattern.re_nsub + 1 | 0;
  } else {
    use_subpatterns = false;
    matchctx.npatterns = 1;
    pmatch_len = 1;
  }
  // temporary output space for RE package
  pmatch = allocObjs(pg_regmatch_t, pmatch_len);
  // the real output space (grown dynamically if needed)
  //
  // use values 2^n-1, not 2^n, so that we hit the limit at 2^28-1 rather
  // than at 2^27
  array_len = re_flags.glob ? 255 : 31;
  matchctx.match_locs = numbers(Int32Array, array_len);
  array_idx = 0;
  // search for the pattern, perhaps repeatedly
  prev_match_end = 0;
  prev_valid_match_end = 0;
  while (RE_wchar_execute(cpattern, wide_str, wide_len, start_search, pmatch_len, pmatch)) {
    // If requested, ignore degenerate matches, which are zero-length
    // matches occurring at the start or end of a string or just after a
    // previous match.
    if (!ignore_degenerate || pmatch.rm_so < wide_len && pmatch.rm_eo > prev_match_end) {
      // enlarge output space if needed
      while (array_idx + matchctx.npatterns * 2 + 1 > array_len) {
        array_len += array_len + 1; // 2^n-1 => 2^(n+1)-1
        if (array_len > Math.trunc(MaxAllocSize / 4)) {
          throw ereport(21, $c, 1570, 'setup_regexp_matches')(errcode(261), errmsg("too many regular expression matches"));
        }
        matchctx.match_locs = reallocArr(matchctx.match_locs, "i32", 4 * array_len);
      }
      // save this match's locations
      if (use_subpatterns) {
        let i: number = 0;
        for (i = 1; i <= matchctx.npatterns; i++) {
          const so: number = pg_regmatch_t.at(pmatch, i).rm_so | 0;
          const eo: number = pg_regmatch_t.at(pmatch, i).rm_eo | 0;
          matchctx.match_locs[array_idx++] = so;
          matchctx.match_locs[array_idx++] = eo;
          if (so >= 0 && eo >= 0 && eo - so > maxlen) {
            maxlen = eo - so;
          }
        }
      } else {
        const so: number = pmatch.rm_so | 0;
        const eo: number = pmatch.rm_eo | 0;
        matchctx.match_locs[array_idx++] = so;
        matchctx.match_locs[array_idx++] = eo;
        if (so >= 0 && eo >= 0 && eo - so > maxlen) {
          maxlen = eo - so;
        }
      }
      matchctx.nmatches++;
      // check length of unmatched portion between end of previous valid
      // (nondegenerate, or degenerate but not ignored) match and start
      // of current one
      if (fetching_unmatched && pmatch.rm_so >= 0 && pmatch.rm_so - prev_valid_match_end > maxlen) {
        maxlen = pmatch.rm_so - prev_valid_match_end | 0;
      }
      prev_valid_match_end = pmatch.rm_eo | 0;
    }
    prev_match_end = pmatch.rm_eo | 0;
    // if not glob, stop after one match
    if (!re_flags.glob) {
      break;
    }
    // Advance search position.  Normally we start the next search at the
    // end of the previous match; but if the match was of zero length, we
    // have to advance by one character, or we'd just find the same match
    // again.
    start_search = prev_match_end;
    if (pmatch.rm_so === pmatch.rm_eo) {
      start_search++;
    }
    if (start_search > wide_len) {
      break;
    }
  }
  // check length of unmatched portion between end of last match and end of
  // input string
  if (fetching_unmatched && wide_len - prev_valid_match_end > maxlen) {
    maxlen = wide_len - prev_valid_match_end;
  }
  // Keep a note of the end position of the string for the benefit of
  // splitting code.
  matchctx.match_locs[array_idx] = wide_len;
  if (eml > 1) {
    let conv_bufsiz: number = 0;
    // Make the conversion buffer large enough for any substring of
    // interest. We can't use the original string's byte length as a
    // tighter bound, because that assumes the input is validly encoded;
    // but pg_mb2wchar_with_len() can accept strings that are invalid in
    // the database encoding, and converting such a character back to
    // multibyte form can take more bytes than it did in the input.
    //
    // This can't overflow, nor exceed what palloc will accept: maxlen is
    // at most wide_len, which is at most orig_len, and we have already
    // successfully allocated (orig_len + 1) * sizeof(pg_wchar) bytes for
    // wide_str. That relies on eml being no more than sizeof(pg_wchar),
    // which is true of all supported encodings.
    conv_bufsiz = maxlen * eml + 1;
    matchctx.conv_buf = palloc(conv_bufsiz);
    matchctx.conv_bufsiz = conv_bufsiz;
    matchctx.wide_str = wide_str;
  } else {
    // No need to keep the wide string if we're in a single-byte charset.
    pfree(typed(wide_str, "u32"));
    matchctx.wide_str = null;
    matchctx.conv_buf = null;
    matchctx.conv_bufsiz = 0;
  }
  // Clean up temp storage
  pfree(pmatch);
  return matchctx;
}

/** build_regexp_match_result - build output array for current match */
export function build_regexp_match_result(matchctx: regexp_matches_ctx): ArrayType {
  const buf: Ptr = matchctx.conv_buf;
  const elems: Arr<Datum> = matchctx.elems;
  const nulls: Arr<boolean> = matchctx.nulls;
  let loc: number = 0;
  let i: number = 0;
  // Extract matching substrings from the original string
  loc = matchctx.next_match * matchctx.npatterns * 2;
  for (i = 0; i < matchctx.npatterns; i++) {
    const so: number = matchctx.match_locs[loc++];
    const eo: number = matchctx.match_locs[loc++];
    if (so < 0 || eo < 0) {
      elems[i] = 0;
      nulls[i] = true;
    } else if (buf) {
      const len: number = pg_wchar2mb_with_len(subArr(matchctx.wide_str, so), buf, eo - so);
      elems[i] = cstring_to_text_with_len(buf, len) ?? 0;
      nulls[i] = false;
    } else {
      elems[i] = DirectFunctionCall3Coll(text_substr, 0, matchctx.orig_str ?? 0, Int32GetDatum(so + 1), Int32GetDatum(eo - so));
      nulls[i] = false;
    }
  }
  const dims = new Int32Array(1);
  // And form an array
  dims[0] = matchctx.npatterns;
  const lbs = new Int32Array(1);
  lbs[0] = 1;
  // XXX: this hardcodes assumptions about the text type
  return construct_md_array(elems, nulls, 1, dims, lbs, TEXTOID, -1, false, TYPALIGN_INT);
}

/**
 * regexp_split_to_table()
 *   Split the string at matches of the pattern, returning the
 *   split-out substrings as a table.
 */
export function regexp_split_to_table(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let splitctx: regexp_matches_ctx = null;
  if (fcinfo.flinfo.fn_extra === null) {
    const pattern: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
    const flags: Ptr = fcinfo.nargs > 2 ? pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)) : null;
    let oldcontext: MemoryContextData = null;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    const re_flags = new pg_re_flags();
    // Determine options
    parse_re_flags(re_flags, flags);
    // User mustn't specify 'g'
    if (re_flags.glob) {
      throw ereport(21, $c, 1768, 'regexp_split_to_table')(errcode(50856066), errmsg("%s does not support the \"global\" option", "regexp_split_to_table()"));
    }
    // translator: %s is a SQL function name
    // But we find all the matches anyway
    re_flags.glob = true;
    // be sure to copy the input string into the multi-call ctx
    splitctx = setup_regexp_matches(pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value)), pattern, re_flags, 0, fcinfo.fncollation, false, true, true);
    MemoryContextSwitchTo(oldcontext);
    funcctx.user_fctx = splitctx;
  }
  funcctx = per_MultiFuncCall(fcinfo);
  splitctx = funcctx.user_fctx;
  if (splitctx.next_match <= splitctx.nmatches) {
    const result: Datum = build_regexp_split_result(splitctx);
    splitctx.next_match++;
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_split_to_table_no_flags(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_split_to_table(fcinfo);
}

/**
 * regexp_split_to_array()
 *   Split the string at matches of the pattern, returning the
 *   split-out substrings as an array.
 */
export function regexp_split_to_array(fcinfo: FunctionCallInfoBaseData): Datum {
  let astate: ArrayBuildState = null;
  let splitctx: regexp_matches_ctx = null;
  const re_flags = new pg_re_flags();
  // Determine options
  parse_re_flags(re_flags, fcinfo.nargs > 2 ? pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)) : null);
  // User mustn't specify 'g'
  if (re_flags.glob) {
    throw ereport(21, $c, 1823, 'regexp_split_to_array')(errcode(50856066), errmsg("%s does not support the \"global\" option", "regexp_split_to_array()"));
  }
  // translator: %s is a SQL function name
  // But we find all the matches anyway
  re_flags.glob = true;
  splitctx = setup_regexp_matches(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)), pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)), re_flags, 0, fcinfo.fncollation, false, true, true);
  while (splitctx.next_match <= splitctx.nmatches) {
    astate = accumArrayResult(astate, build_regexp_split_result(splitctx), false, TEXTOID, CurrentMemoryContext);
    splitctx.next_match++;
  }
  return makeArrayResult(astate, CurrentMemoryContext);
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_split_to_array_no_flags(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_split_to_array(fcinfo);
}

/**
 * build_regexp_split_result - build output string for current match
 *
 * We return the string between the current match and the previous one,
 * or the string after the last match when next_match == nmatches.
 */
export function build_regexp_split_result(splitctx: regexp_matches_ctx): Datum {
  const buf: Ptr = splitctx.conv_buf;
  let startpos: number = 0;
  let endpos: number = 0;
  if (splitctx.next_match > 0) {
    startpos = splitctx.match_locs[splitctx.next_match * 2 - 1];
  } else {
    startpos = 0;
  }
  if (startpos < 0) {
    throw elog(21, $c, 1875, 'build_regexp_split_result')("invalid match ending position");
  }
  endpos = splitctx.match_locs[splitctx.next_match * 2];
  if (endpos < startpos) {
    throw elog(21, $c, 1879, 'build_regexp_split_result')("invalid match starting position");
  }
  if (buf) {
    let len: number = 0;
    len = pg_wchar2mb_with_len(subArr(splitctx.wide_str, startpos), buf, endpos - startpos);
    return cstring_to_text_with_len(buf, len) ?? 0;
  } else {
    return DirectFunctionCall3Coll(text_substr, 0, splitctx.orig_str ?? 0, Int32GetDatum(startpos + 1), Int32GetDatum(endpos - startpos));
  }
}

/**
 * regexp_substr()
 *   Return the substring that matches a regular expression pattern
 */
export function regexp_substr(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pattern: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let start: number = 1;
  let n: number = 1;
  const flags: Ptr = fcinfo.nargs > 4 ? pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[4].value)) : null;
  let subexpr: number = 0;
  let so: number = 0;
  let eo: number = 0;
  let pos: number = 0;
  let matchctx: regexp_matches_ctx = null;
  // Collect optional parameters
  if (fcinfo.nargs > 2) {
    start = DatumGetInt32(fcinfo.args[2].value);
    if (start <= 0) {
      throw ereport(21, $c, 1924, 'regexp_substr')(errcode(50856066), errmsg("invalid value for parameter \"%s\": %d", "start", start));
    }
  }
  if (fcinfo.nargs > 3) {
    n = DatumGetInt32(fcinfo.args[3].value);
    if (n <= 0) {
      throw ereport(21, $c, 1933, 'regexp_substr')(errcode(50856066), errmsg("invalid value for parameter \"%s\": %d", "n", n));
    }
  }
  if (fcinfo.nargs > 5) {
    subexpr = DatumGetInt32(fcinfo.args[5].value);
    if (subexpr < 0) {
      throw ereport(21, $c, 1942, 'regexp_substr')(errcode(50856066), errmsg("invalid value for parameter \"%s\": %d", "subexpr", subexpr));
    }
  }
  const re_flags = new pg_re_flags();
  // Determine options
  parse_re_flags(re_flags, flags);
  // User mustn't specify 'g'
  if (re_flags.glob) {
    throw ereport(21, $c, 1952, 'regexp_substr')(errcode(50856066), errmsg("%s does not support the \"global\" option", "regexp_substr()"));
  }
  // translator: %s is a SQL function name
  // But we find all the matches anyway
  re_flags.glob = true;
  // Do the matching
  matchctx = setup_regexp_matches(str, pattern, re_flags, start - 1, fcinfo.fncollation, subexpr > 0, false, false);
  // need submatches?
  // When n exceeds matches return NULL (includes case of no matches)
  if (n > matchctx.nmatches) {
    fcinfo.isnull = true;
    return 0;
  }
  // When subexpr exceeds number of subexpressions return NULL
  if (subexpr > matchctx.npatterns) {
    fcinfo.isnull = true;
    return 0;
  }
  // Select the appropriate match position to return
  pos = (n - 1) * matchctx.npatterns;
  if (subexpr > 0) {
    pos += subexpr - 1;
  }
  pos = pos * 2;
  so = matchctx.match_locs[pos];
  eo = matchctx.match_locs[pos + 1];
  if (so < 0 || eo < 0) {
    fcinfo.isnull = true; // unidentifiable location
    return 0;
  }
  return DirectFunctionCall3Coll(text_substr, 0, matchctx.orig_str ?? 0, Int32GetDatum(so + 1), Int32GetDatum(eo - so));
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_substr_no_start(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_substr(fcinfo);
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_substr_no_n(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_substr(fcinfo);
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_substr_no_flags(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_substr(fcinfo);
}

/** This is separate to keep the opr_sanity regression test from complaining */
export function regexp_substr_no_subexpr(fcinfo: FunctionCallInfoBaseData): Datum {
  return regexp_substr(fcinfo);
}

/**
 * regexp_fixed_prefix - extract fixed prefix, if any, for a regexp
 *
 * The result is NULL if there is no fixed prefix, else a palloc'd string.
 * If it is an exact match, not just a prefix, *exact is returned as true.
 */
export function regexp_fixed_prefix(text_re: Ptr, case_insensitive: boolean, collation: Oid, exact: Arr<boolean>): Ptr {
  let result: Ptr = null;
  let re: pg_regex_t = null;
  let cflags: number = 0;
  let re_result: number = 0;
  const str = [null] as Arr<Arr<pg_wchar>>;
  const slen = [0];
  let maxlen: number = 0;
  exact[0] = false; // default result
  // Compile RE
  cflags = REG_ADVANCED;
  if (case_insensitive) {
    cflags |= REG_ICASE;
  }
  re = RE_compile_and_cache(text_re, cflags | REG_NOSUB, collation);
  // Examine it to see if there's a fixed prefix
  re_result = pg_regprefix(re, str, slen);
  const errMsg = newBytes(100);
  switch (re_result) {
    case REG_NOMATCH:
      return null;
    case REG_PREFIX:
      // continue with wchar conversion
      break;
    case REG_EXACT:
      exact[0] = true;
      // continue with wchar conversion
      break;
    default:
      // re failed???
      pg_regerror(re_result, re, errMsg, 100);
      throw ereport(21, $c, 2067, 'regexp_fixed_prefix')(errcode(302252162), errmsg("regular expression failed: %s", errMsg));
      break;
  }
  // Convert pg_wchar result back to database encoding
  maxlen = pg_database_encoding_max_length() * slen[0] + 1;
  result = palloc(maxlen);
  slen[0] = pg_wchar2mb_with_len(str[0], result, slen[0] | 0);
  pfree(str[0]);
  return result;
}
