// test_regex.c
//   Test harness for the regular expression package.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/test/modules/test_regex/test_regex.c
import { pg_regcomp } from '../../backend/regex/regcomp.ts';
import { pg_regerror } from '../../backend/regex/regerror.ts';
import { pg_regexec } from '../../backend/regex/regexec.ts';
import { pg_regfree } from '../../backend/regex/regfree.ts';
import { construct_md_array } from '../../backend/utils/adt/arrayfuncs.ts';
import { cstring_to_text, cstring_to_text_with_len, text_substr } from '../../backend/utils/adt/varlena.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { DirectFunctionCall3Coll, pg_detoast_datum_copy, pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../../backend/utils/fmgr/funcapi.ts';
import { pg_database_encoding_max_length, pg_mb2wchar_with_len, pg_mblen_range, pg_wchar2mb_with_len } from '../../backend/utils/mb/mbutils.ts';
import { TEXTOID, TYPALIGN_INT } from '../../include/catalog/pg_type_d.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { REG_ADVANCED, REG_ADVF, REG_BOSONLY, REG_DUMP, REG_EXPANDED, REG_EXPECT, REG_EXTENDED, REG_FAKE, REG_FTRACE, REG_ICASE, REG_MTRACE, REG_NEWLINE, REG_NLANCH, REG_NLSTOP, REG_NOMATCH, REG_NOSUB, REG_NOTBOL, REG_NOTEOL, REG_OKAY, REG_PROGRESS, REG_QUOTE, REG_SMALL, REG_UBACKREF, REG_UBBS, REG_UBOUNDS, REG_UBRACES, REG_UBSALNUM, REG_UEMPTYMATCH, REG_UIMPOSSIBLE, REG_ULOCALE, REG_ULOOKAROUND, REG_UNONPOSIX, REG_UPBOTCH, REG_USHORTEST, REG_UUNPORT, REG_UUNSPEC, pg_regex_t, pg_regmatch_t, rm_detail_t } from '../../include/regex/regex.ts';
import { MaxAllocSize } from '../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, and64, assignAs, bare, charArray, elemAt, firstOf, newArray, newBytes, numbers, or64, reallocArr, sizeof, struct, structArray, subArr, typed } from '../../runtime/c.ts';
import { DatumGetPointer, Int32GetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { pg_wchar } from '../../include/mb/pg_wchar.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ArrayType } from '../../include/utils/array.ts';

/** all the options of interest for regex functions */
export class test_re_flags extends Struct {
  /** compile flags for Spencer's regex code */
  cflags: number = 0;
  /** execute flags for Spencer's regex code */
  eflags: number = 0;
  /** expected re_info bits */
  info: number = 0;
  /** do it globally (for each occurrence) */
  glob: boolean = false;
  /** report indices not actual strings */
  indices: boolean = false;
  /** expect partial match */
  partial: boolean = false;
  $copy(s: any): void { this.cflags = s.cflags; this.eflags = s.eflags; this.info = s.info; this.glob = s.glob; this.indices = s.indices; this.partial = s.partial; }
  $clear(): void { this.cflags = 0; this.eflags = 0; this.info = 0; this.glob = false; this.indices = false; this.partial = false; }
  static at(p: test_re_flags, i: number): test_re_flags { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["cflags", 0, "i32", 0], ["eflags", 4, "i32", 0], ["info", 8, "n64", 0], ["glob", 16, "bool", 0], ["indices", 17, "bool", 0], ["partial", 18, "bool", 0]];
}

/** cross-call state for test_regex() */
export class test_regex_ctx extends bare(test_re_flags) {
  /** "details" from execution */
  details: rm_detail_t = new rm_detail_t();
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
  /** has npatterns+1 elements */
  elems: Arr<Datum> = null;
  /** has npatterns+1 elements */
  nulls: Arr<boolean> = null;
  /** wide-char version of original string */
  wide_str: Arr<pg_wchar> = null;
  /** conversion buffer, if needed */
  conv_buf: Ptr = null;
  /** size thereof */
  conv_bufsiz: number = 0;
  constructor() { super(); this.cflags = 0; this.eflags = 0; this.info = 0; this.glob = false; this.indices = false; this.partial = false; }
  $copy(s: any): void { super.$copy(s); this.details.$set(s.details); this.orig_str = s.orig_str; this.nmatches = s.nmatches; this.npatterns = s.npatterns; this.match_locs = s.match_locs; this.next_match = s.next_match; this.elems = s.elems; this.nulls = s.nulls; this.wide_str = s.wide_str; this.conv_buf = s.conv_buf; this.conv_bufsiz = s.conv_bufsiz; }
  $clear(): void { super.$clear(); this.details.$zero(); this.orig_str = null; this.nmatches = 0; this.npatterns = 0; this.match_locs = null; this.next_match = 0; this.elems = null; this.nulls = null; this.wide_str = null; this.conv_buf = null; this.conv_bufsiz = 0; }
  static at(p: test_regex_ctx, i: number): test_regex_ctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["details", 24, "obj", 0, () => rm_detail_t], ["orig_str", 40, "ptr", 0], ["nmatches", 48, "i32", 0], ["npatterns", 52, "i32", 0], ["match_locs", 56, "ptr", 0], ["next_match", 64, "i32", 0], ["elems", 72, "ptr", 0], ["nulls", 80, "ptr", 0], ["wide_str", 88, "ptr", 0], ["conv_buf", 96, "ptr", 0], ["conv_bufsiz", 104, "i32", 0]];
}

/** Translation data for flag bits in regex_t.re_info */
export class infoname extends Struct {
  bit: number = 0;
  text: Ptr = null;
  $copy(s: any): void { this.bit = s.bit; this.text = s.text; }
  $clear(): void { this.bit = 0; this.text = null; }
  static at(p: infoname, i: number): infoname { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["bit", 0, "i32", 0], ["text", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'test_regex.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// all the options of interest for regex functions

// compile flags for Spencer's regex code

// execute flags for Spencer's regex code

// expected re_info bits

// do it globally (for each occurrence)

// report indices not actual strings

// expect partial match

// cross-call state for test_regex()

// flags

// "details" from execution

// data string in original TEXT form

// number of places where pattern matched

// number of capturing subpatterns

// We store start char index and end+1 char index for each match

// so the number of entries in match_locs is nmatches * npatterns * 2

// 0-based character indexes

// 0-based index of next match to process

// workspace for build_test_match_result()

// has npatterns+1 elements

// has npatterns+1 elements

// wide-char version of original string

// conversion buffer, if needed

// size thereof

// Local functions

/**
 * test_regex(pattern text, string text, flags text) returns setof text[]
 *
 * This is largely based on regexp.c's regexp_matches, with additions
 * for debugging purposes.
 */
let pg_finfo_test_regex$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_regex(): Pg_finfo_record {
  return pg_finfo_test_regex$my_finfo;
}

export function test_regex(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let matchctx: test_regex_ctx = null;
  let result_ary: ArrayType = null;
  if (fcinfo.flinfo.fn_extra === null) {
    const pattern: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    const flags: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
    const collation: Oid = fcinfo.fncollation;
    let oldcontext: MemoryContextData = null;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    const re_flags = new test_re_flags();
    // Determine options
    parse_test_flags(re_flags, flags);
    const cpattern = new pg_regex_t();
    // set up the compiled pattern
    test_re_compile(pattern, re_flags.cflags, collation, cpattern);
    // be sure to copy the input string into the multi-call ctx
    matchctx = setup_test_matches(pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[1].value)), cpattern, re_flags, collation, true);
    // Pre-create workspace that build_test_match_result needs
    matchctx.elems = newArray<Datum>(matchctx.npatterns + 1, 0);
    matchctx.nulls = newArray(matchctx.npatterns + 1, false);
    MemoryContextSwitchTo(oldcontext);
    funcctx.user_fctx = matchctx;
    // Return the first result row, which is info equivalent to Tcl's
    // "regexp -about" output
    result_ary = build_test_info_result(cpattern, re_flags);
    pg_regfree(cpattern);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result_ary ?? 0;
    }
  } else {
    // Each subsequent row describes one match
    funcctx = per_MultiFuncCall(fcinfo);
    matchctx = funcctx.user_fctx;
    if (matchctx.next_match < matchctx.nmatches) {
      result_ary = build_test_match_result(matchctx);
      matchctx.next_match++;
      {
        let rsi: ReturnSetInfo = null;
        funcctx.call_cntr++;
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprMultipleResult;
        return result_ary ?? 0;
      }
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

/**
 * test_re_compile - compile a RE
 *
 * text_re --- the pattern, expressed as a TEXT object
 * cflags --- compile options for the pattern
 * collation --- collation to use for LC_CTYPE-dependent behavior
 *  result_re --- output, compiled RE is stored here
 *
 * Pattern is given in the database encoding.  We internally convert to
 * an array of pg_wchar, which is what Spencer's regex package wants.
 *
 * Caller must eventually pg_regfree the resulting RE to avoid memory leaks.
 */
export function test_re_compile(text_re: Ptr, cflags: number, collation: Oid, result_re: pg_regex_t): void {
  const text_re_len: number = VARSIZE_ANY_EXHDR(text_re) | 0;
  const text_re_val: Ptr = VARDATA_ANY(text_re);
  let pattern: Arr<pg_wchar> = null;
  let pattern_len: number = 0;
  let regcomp_result: number = 0;
  // Convert pattern string to wide characters
  pattern = numbers(Uint32Array, text_re_len + 1);
  pattern_len = pg_mb2wchar_with_len(text_re_val, pattern, text_re_len);
  regcomp_result = pg_regcomp(result_re, pattern, pattern_len, cflags, collation);
  pfree(typed(pattern, "u32"));
  if (regcomp_result !== REG_OKAY) {
    const errMsg = newBytes(100);
    // re didn't compile (no need for pg_regfree, if so)
    pg_regerror(regcomp_result, result_re, errMsg, 100);
    throw ereport(21, $c, 187, 'test_re_compile')(errcode(302252162), errmsg("invalid regular expression: %s", errMsg));
  }
}

/**
 * test_re_execute - execute a RE on pg_wchar data
 *
 * Returns true on match, false on no match
 * Arguments are as for pg_regexec
 */
export function test_re_execute(re: pg_regex_t, data: Arr<pg_wchar>, data_len: number, start_search: number, details: rm_detail_t, nmatch: number, pmatch: pg_regmatch_t, eflags: number): boolean {
  let regexec_result: number = 0;
  // Initialize match locations in case engine doesn't
  details.rm_so = -1;
  details.rm_eo = -1;
  for (let i: number = 0; i < nmatch; i++) {
    pg_regmatch_t.at(pmatch, i).rm_so = -1;
    pg_regmatch_t.at(pmatch, i).rm_eo = -1;
  }
  // Perform RE match and return result
  regexec_result = pg_regexec(re, data, data_len, start_search, details, nmatch, pmatch, eflags);
  if (regexec_result !== REG_OKAY && regexec_result !== REG_NOMATCH) {
    const errMsg = newBytes(100);
    // re failed???
    pg_regerror(regexec_result, re, errMsg, 100);
    throw ereport(21, $c, 232, 'test_re_execute')(errcode(302252162), errmsg("regular expression failed: %s", errMsg));
  }
  return regexec_result === REG_OKAY;
}

/**
 * parse_test_flags - parse the flags argument
 *
 * flags --- output argument, filled with desired options
 * opts --- TEXT object, or NULL for defaults
 */
export function parse_test_flags(flags: test_re_flags, opts: Ptr): void {
  // these defaults must match Tcl's
  let cflags: number = REG_ADVANCED;
  let eflags: number = 0;
  let info: number = 0;
  flags.glob = false;
  flags.indices = false;
  flags.partial = false;
  if (opts) {
    const opt_p: Ptr = VARDATA_ANY(opts);
    const opt_len: number = VARSIZE_ANY_EXHDR(opts) | 0;
    let i: number = 0;
    for (i = 0; i < opt_len; i++) {
      switch (opt_p.$m.i8[opt_p.$o + i]) {
        case 45 /* '-' */:
          // allowed, no-op
          break;
        case 33 /* '!' */:
          flags.partial = true;
          break;
        case 42 /* \x2a */:
          // test requires Unicode --- ignored here
          break;
        case 48 /* '0' */:
          flags.indices = true;
          break;
        // These flags correspond to user-exposed RE options:
        case 103 /* 'g' */: // global match
          flags.glob = true;
          break;
        case 105 /* 'i' */: // case insensitive
          cflags |= REG_ICASE;
          break;
        case 110 /* 'n' */: // \n affects ^ $ . [^
          cflags |= REG_NEWLINE;
          break;
        case 112 /* 'p' */: // ~Perl, \n affects . [^
          cflags |= REG_NLSTOP;
          cflags &= ~REG_NLANCH;
          break;
        case 119 /* 'w' */: // weird, \n affects ^ $ only
          cflags &= ~REG_NLSTOP;
          cflags |= REG_NLANCH;
          break;
        case 120 /* 'x' */: // expanded syntax
          cflags |= REG_EXPANDED;
          break;
        // These flags correspond to Tcl's -xflags options:
        case 97 /* 'a' */:
          cflags |= REG_ADVF;
          break;
        case 98 /* 'b' */:
          cflags &= ~REG_ADVANCED;
          break;
        case 99 /* 'c' */:
          // Tcl calls this TCL_REG_CANMATCH, but it's really
          // REG_EXPECT.  In this implementation we must also set
          // the partial and indices flags, so that
          // setup_test_matches and build_test_match_result will
          // emit the desired data.  (They'll emit more fields than
          // Tcl would, but that's fine.)
          cflags |= REG_EXPECT;
          flags.partial = true;
          flags.indices = true;
          break;
        case 101 /* 'e' */:
          cflags &= ~REG_ADVANCED;
          cflags |= REG_EXTENDED;
          break;
        case 113 /* 'q' */:
          cflags &= ~REG_ADVANCED;
          cflags |= REG_QUOTE;
          break;
        case 111 /* 'o' */: // o for opaque
          cflags |= REG_NOSUB;
          break;
        case 115 /* 's' */: // s for start
          cflags |= REG_BOSONLY;
          break;
        case 43 /* '+' */:
          cflags |= REG_FAKE;
          break;
        case 44 /* ',' */:
          cflags |= REG_PROGRESS;
          break;
        case 46 /* '.' */:
          cflags |= REG_DUMP;
          break;
        case 58 /* ':' */:
          eflags |= REG_MTRACE;
          break;
        case 59 /* ';' */:
          eflags |= REG_FTRACE;
          break;
        case 94 /* '^' */:
          eflags |= REG_NOTBOL;
          break;
        case 36 /* '$' */:
          eflags |= REG_NOTEOL;
          break;
        case 116 /* 't' */:
          cflags |= REG_EXPECT;
          break;
        case 37 /* '%' */:
          eflags |= REG_SMALL;
          break;
        // These flags define expected info bits:
        case 65 /* 'A' */:
          info = or64(info, REG_UBSALNUM);
          break;
        case 66 /* 'B' */:
          info = or64(info, REG_UBRACES);
          break;
        case 69 /* 'E' */:
          info = or64(info, REG_UBBS);
          break;
        case 72 /* 'H' */:
          info = or64(info, REG_ULOOKAROUND);
          break;
        case 73 /* 'I' */:
          info = or64(info, REG_UIMPOSSIBLE);
          break;
        case 76 /* 'L' */:
          info = or64(info, REG_ULOCALE);
          break;
        case 77 /* 'M' */:
          info = or64(info, REG_UUNPORT);
          break;
        case 78 /* 'N' */:
          info = or64(info, REG_UEMPTYMATCH);
          break;
        case 80 /* 'P' */:
          info = or64(info, REG_UNONPOSIX);
          break;
        case 81 /* 'Q' */:
          info = or64(info, REG_UBOUNDS);
          break;
        case 82 /* 'R' */:
          info = or64(info, REG_UBACKREF);
          break;
        case 83 /* 'S' */:
          info = or64(info, REG_UUNSPEC);
          break;
        case 84 /* 'T' */:
          info = or64(info, REG_USHORTEST);
          break;
        case 85 /* 'U' */:
          info = or64(info, REG_UPBOTCH);
          break;
        default:
          throw ereport(21, $c, 412, 'parse_test_flags')(errcode(50856066), errmsg("invalid regular expression test option: \"%.*s\"", pg_mblen_range(opt_p.$add(i), opt_p.$add(opt_len)), opt_p.$add(i)));
          break;
      }
    }
  }
  flags.cflags = cflags;
  flags.eflags = eflags;
  flags.info = info;
}

/**
 * setup_test_matches --- do the initial matching
 *
 * To simplify memory management, we do all the matching in one swoop.
 * The returned test_regex_ctx contains the locations of all the substrings
 * matching the pattern.
 */
export function setup_test_matches(orig_str: Ptr, cpattern: pg_regex_t, re_flags: test_re_flags, collation: Oid, use_subpatterns: boolean): test_regex_ctx {
  const matchctx: test_regex_ctx = new test_regex_ctx();
  const eml: number = pg_database_encoding_max_length();
  let orig_len: number = 0;
  let wide_str: Arr<pg_wchar> = null;
  let wide_len: number = 0;
  let pmatch: pg_regmatch_t = null;
  let pmatch_len: number = 0;
  let array_len: number = 0;
  let array_idx: number = 0;
  let prev_match_end: number = 0;
  let start_search: number = 0;
  let maxlen: number = 0; // largest fetch length in characters
  // save flags
  assignAs(test_re_flags, matchctx, re_flags);
  // save original string --- we'll extract result substrings from it
  matchctx.orig_str = orig_str;
  // convert string to pg_wchar form for matching
  orig_len = VARSIZE_ANY_EXHDR(orig_str) | 0;
  wide_str = numbers(Uint32Array, orig_len + 1);
  wide_len = pg_mb2wchar_with_len(VARDATA_ANY(orig_str), wide_str, orig_len);
  // do we want to remember subpatterns?
  if (use_subpatterns && cpattern.re_nsub > 0) {
    matchctx.npatterns = cpattern.re_nsub + 1 | 0;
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
  start_search = 0;
  while (test_re_execute(cpattern, wide_str, wide_len, start_search, matchctx.details, pmatch_len, pmatch, re_flags.eflags)) {
    // enlarge output space if needed
    while (array_idx + matchctx.npatterns * 2 + 1 > array_len) {
      array_len += array_len + 1; // 2^n-1 => 2^(n+1)-1
      if (array_len > Math.trunc(MaxAllocSize / 4)) {
        throw ereport(21, $c, 503, 'setup_test_matches')(errcode(261), errmsg("too many regular expression matches"));
      }
      matchctx.match_locs = reallocArr(matchctx.match_locs, "i32", 4 * array_len);
    }
    // save this match's locations
    for (let i: number = 0; i < matchctx.npatterns; i++) {
      const so: number = pg_regmatch_t.at(pmatch, i).rm_so | 0;
      const eo: number = pg_regmatch_t.at(pmatch, i).rm_eo | 0;
      matchctx.match_locs[array_idx++] = so;
      matchctx.match_locs[array_idx++] = eo;
      if (so >= 0 && eo >= 0 && eo - so > maxlen) {
        maxlen = eo - so;
      }
    }
    matchctx.nmatches++;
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
  // If we had no match, but "partial" and "indices" are set, emit the
  // details.
  if (matchctx.nmatches === 0 && re_flags.partial && re_flags.indices) {
    // enlarge output space if needed
    while (array_idx + matchctx.npatterns * 2 + 1 > array_len) {
      array_len += array_len + 1; // 2^n-1 => 2^(n+1)-1
      if (array_len > Math.trunc(MaxAllocSize / 4)) {
        throw ereport(21, $c, 552, 'setup_test_matches')(errcode(261), errmsg("too many regular expression matches"));
      }
      matchctx.match_locs = reallocArr(matchctx.match_locs, "i32", 4 * array_len);
    }
    matchctx.match_locs[array_idx++] = matchctx.details.rm_so | 0;
    matchctx.match_locs[array_idx++] = matchctx.details.rm_eo | 0;
    // we don't have pmatch data, so emit -1
    for (let i: number = 1; i < matchctx.npatterns; i++) {
      matchctx.match_locs[array_idx++] = -1;
      matchctx.match_locs[array_idx++] = -1;
    }
    matchctx.nmatches++;
  }
  if (eml > 1) {
    const maxsiz: bigint = BigInt.asIntN(64, BigInt(eml) * BigInt(maxlen));
    let conv_bufsiz: number = 0;
    // Make the conversion buffer large enough for any substring of
    // interest.
    //
    // Worst case: assume we need the maximum size (maxlen*eml), but take
    // advantage of the fact that the original string length in bytes is
    // an upper bound on the byte length of any fetched substring (and we
    // know that len+1 is safe to allocate because the varlena header is
    // longer than 1 byte).
    if (maxsiz > BigInt(orig_len)) {
      conv_bufsiz = orig_len + 1;
    } else {
      conv_bufsiz = Number(BigInt.asIntN(32, BigInt.asIntN(64, maxsiz + 1n))); // safe since maxsiz < 2^30
    }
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

/**
 * build_test_info_result - build output array describing compiled regexp
 *
 * This borrows some code from Tcl's TclRegAbout().
 */
let build_test_info_result$infonames: infoname[] = structArray(infoname, 15, [{ bit: REG_UBACKREF, text: $("REG_UBACKREF") }, { bit: REG_ULOOKAROUND, text: $("REG_ULOOKAROUND") }, { bit: REG_UBOUNDS, text: $("REG_UBOUNDS") }, { bit: REG_UBRACES, text: $("REG_UBRACES") }, { bit: REG_UBSALNUM, text: $("REG_UBSALNUM") }, { bit: REG_UPBOTCH, text: $("REG_UPBOTCH") }, { bit: REG_UBBS, text: $("REG_UBBS") }, { bit: REG_UNONPOSIX, text: $("REG_UNONPOSIX") }, { bit: REG_UUNSPEC, text: $("REG_UUNSPEC") }, { bit: REG_UUNPORT, text: $("REG_UUNPORT") }, { bit: REG_ULOCALE, text: $("REG_ULOCALE") }, { bit: REG_UEMPTYMATCH, text: $("REG_UEMPTYMATCH") }, { bit: REG_UIMPOSSIBLE, text: $("REG_UIMPOSSIBLE") }, { bit: REG_USHORTEST, text: $("REG_USHORTEST") }, { bit: 0, text: null }]);

export function build_test_info_result(cpattern: pg_regex_t, flags: test_re_flags): ArrayType {
  // Translation data for flag bits in regex_t.re_info
  let inf: infoname = null;
  let nresults: number = 0;
  const buf = newBytes(80);
  // Set up results: first, the number of subexpressions
  pg_snprintf(buf, 80, "%d", cpattern.re_nsub | 0);
  const elems = newArray<Datum>(16, 0);
  elems[nresults++] = cstring_to_text(buf) ?? 0;
  // Report individual info bit states
  for (inf = firstOf(build_test_info_result$infonames); inf.bit !== 0; inf = infoname.at(inf, 1)) {
    if (and64(cpattern.re_info, inf.bit)) {
      if (and64(flags.info, inf.bit)) {
        elems[nresults++] = cstring_to_text(inf.text) ?? 0;
      } else {
        pg_snprintf(buf, 80, "unexpected %s!", inf.text);
        elems[nresults++] = cstring_to_text(buf) ?? 0;
      }
    } else {
      if (and64(flags.info, inf.bit)) {
        pg_snprintf(buf, 80, "missing %s!", inf.text);
        elems[nresults++] = cstring_to_text(buf) ?? 0;
      }
    }
  }
  const dims = new Int32Array(1);
  // And form an array
  dims[0] = nresults;
  const lbs = new Int32Array(1);
  lbs[0] = 1;
  // XXX: this hardcodes assumptions about the text type
  return construct_md_array(elems, null, 1, dims, lbs, TEXTOID, -1, false, TYPALIGN_INT);
}

/**
 * build_test_match_result - build output array for current match
 *
 * Note that if the indices flag is set, we don't need any strings,
 * just the location data.
 */
export function build_test_match_result(matchctx: test_regex_ctx): ArrayType {
  const buf: Ptr = matchctx.conv_buf;
  const elems: Arr<Datum> = matchctx.elems;
  const nulls: Arr<boolean> = matchctx.nulls;
  const indices: boolean = matchctx.indices;
  let loc: number = 0;
  let i: number = 0;
  // Extract matching substrings from the original string
  loc = matchctx.next_match * matchctx.npatterns * 2;
  const bufstr = newBytes(80);
  for (i = 0; i < matchctx.npatterns; i++) {
    const so: number = matchctx.match_locs[loc++];
    const eo: number = matchctx.match_locs[loc++];
    if (indices) {
      // Report eo this way for consistency with Tcl
      pg_snprintf(bufstr, 80, "%d %d", so, so < 0 ? eo : eo - 1);
      elems[i] = cstring_to_text(bufstr) ?? 0;
      nulls[i] = false;
    } else if (so < 0 || eo < 0) {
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
  // In EXPECT indices mode, also report the "details"
  if (indices && (matchctx.cflags & REG_EXPECT) !== 0) {
    const so: number = matchctx.details.rm_so | 0;
    const eo: number = matchctx.details.rm_eo | 0;
    pg_snprintf(bufstr, 80, "%d %d", so, so < 0 ? eo : eo - 1);
    elems[i] = cstring_to_text(bufstr) ?? 0;
    nulls[i] = false;
    i++;
  }
  const dims = new Int32Array(1);
  // And form an array
  dims[0] = i;
  const lbs = new Int32Array(1);
  lbs[0] = 1;
  // XXX: this hardcodes assumptions about the text type
  return construct_md_array(elems, nulls, 1, dims, lbs, TEXTOID, -1, false, TYPALIGN_INT);
}
