// dict_synonym.c
//   Synonym dictionary: replace word by its synonym
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/dict_synonym.c
import { defGetBoolean, defGetString } from '../commands/define.ts';
import { tsearch_readline, tsearch_readline_begin, tsearch_readline_end } from './ts_locale.ts';
import { get_tsearch_config_filename } from './ts_utils.ts';
import { str_tolower } from '../utils/adt/formatting.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { pg_mblen_cstr } from '../utils/mb/mbutils.ts';
import { pnstrdup, pstrdup } from '../utils/mmgr/mcxt.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { _ISspace } from '../../include/system.ts';
import { tsearch_readline_state } from '../../include/tsearch/ts_locale.ts';
import { TSL_PREFIX, TSLexeme } from '../../include/tsearch/ts_public.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, elemAt, memOf, offOf, ptrTo, reallocOf } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { __ctype_b_loc, bsearch, strcmp, strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';

export class Syn extends Struct {
  in: Ptr = null;
  out: Ptr = null;
  flags: number = 0;
  $copy(s: any): void { this.in = s.in; this.out = s.out; this.flags = s.flags; }
  $clear(): void { this.in = null; this.out = null; this.flags = 0; }
  static at(p: Syn, i: number): Syn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["in", 0, "ptr", 0], ["out", 8, "ptr", 0], ["flags", 16, "u16", 0]];
}

export class DictSyn extends Struct {
  /** length of syn array */
  len: number = 0;
  syn: Syn = null;
  case_sensitive: boolean = false;
  $copy(s: any): void { this.len = s.len; this.syn = s.syn; this.case_sensitive = s.case_sensitive; }
  $clear(): void { this.len = 0; this.syn = null; this.case_sensitive = false; }
  static at(p: DictSyn, i: number): DictSyn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["len", 0, "i32", 0], ["syn", 8, "ptr", 0], ["case_sensitive", 16, "bool", 0]];
}

/** For error reports. */
const $c = 'dict_synonym.c';

// length of syn array

/**
 * Finds the next whitespace-delimited word within the 'in' string.
 * Returns a pointer to the first character of the word, and a pointer
 * to the next byte after the last character in the word (in *end).
 * Character '*' at the end of word will not be treated as word
 * character if flags is not null.
 */
export function findwrd(in__in: Ptr, end: Arr<Ptr>, flags: Arr<number>): Ptr {
  let in_$ = memOf(in__in), in_ = offOf(in__in);
  let start: Ptr = null;
  let lastchar: Ptr = null;
  // Skip leading spaces
  while (in_$.i8[in_] !== 0 && (__ctype_b_loc()[0][in_$.i8[in_] & 0xff] & _ISspace) !== 0) {
    in_ += pg_mblen_cstr(ptrTo(in_$, in_));
  }
  // Return NULL on empty lines
  if (in_$.i8[in_] === 0 /* \x0 */) {
    end[0] = null;
    return null;
  }
  lastchar = start = ptrTo(in_$, in_);
  // Find end of word
  while (in_$.i8[in_] !== 0 && (__ctype_b_loc()[0][in_$.i8[in_] & 0xff] & _ISspace) === 0) {
    lastchar = ptrTo(in_$, in_);
    in_ += pg_mblen_cstr(ptrTo(in_$, in_));
  }
  if (in_ - lastchar.$o === 1 && lastchar.$m.u8[lastchar.$o] === 42 /* \x2a */ && flags !== null) {
    flags[0] = TSL_PREFIX;
    end[0] = lastchar;
  } else {
    if (flags) {
      flags[0] = 0;
    }
    end[0] = ptrTo(in_$, in_);
  }
  return start;
}

export function compareSyn(a: any, b: any): number {
  return strcmp(a.in, b.in);
}

export function dsynonym_init(fcinfo: FunctionCallInfoBaseData): Datum {
  const dictoptions: List = DatumGetPointer(fcinfo.args[0].value);
  let d: DictSyn = null;
  let l: ListCell = null;
  let filename: Ptr = null;
  let case_sensitive: boolean = false;
  let starti: Ptr = null;
  let starto: Ptr = null;
  const end = [null] as Arr<Ptr>;
  let cur: number = 0;
  let line: Ptr = null;
  const flags = [0];
  for (let l__state = { l: dictoptions, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const defel: DefElem = l.ptr_value;
    if (strcmp(defel.defname, $("synonyms")) === 0) {
      filename = defGetString(defel);
    } else if (strcmp(defel.defname, $("casesensitive")) === 0) {
      case_sensitive = defGetBoolean(defel);
    } else {
      throw ereport(21, $c, 117, 'dsynonym_init')(errcode(50856066), errmsg("unrecognized synonym parameter: \"%s\"", defel.defname));
    }
  }
  if (filename === null) {
    throw ereport(21, $c, 124, 'dsynonym_init')(errcode(50856066), errmsg("missing Synonyms parameter"));
  }
  filename = get_tsearch_config_filename(filename, $("syn"));
  const trst = new tsearch_readline_state();
  if (!tsearch_readline_begin(trst, filename)) {
    throw ereport(21, $c, 131, 'dsynonym_init')(errcode(22), errmsg("could not open synonym file \"%s\": %m", filename));
  }
  d = new DictSyn();
  while ((line = tsearch_readline(trst)) !== null) {
    skipline: {
      starti = findwrd(line, end, null);
      if (starti === null) {
        // Empty line
        break skipline;
      }
      if (end[0].$i8(0) === 0 /* \x0 */) {
        // A line with only one word. Ignore silently.
        break skipline;
      }
      end[0].$put(0, 0 /* \x0 */);
      starto = findwrd(end[0].$add(1), end, flags);
      if (starto === null) {
        // A line with only one word (+whitespace). Ignore silently.
        break skipline;
      }
      end[0].$put(0, 0 /* \x0 */);
      // starti now points to the first word, and starto to the second word
      // on the line, with a \0 terminator at the end of both words.
      if (cur >= d.len) {
        if (d.len === 0) {
          d.len = 64;
          d.syn = allocObjs(Syn, d.len);
        } else {
          d.len = d.len * 2;
          d.syn = reallocOf(d.syn, Syn, Syn.$size * d.len);
        }
      }
      if (case_sensitive) {
        Syn.at(d.syn, cur).in = pstrdup(starti);
        Syn.at(d.syn, cur).out = pstrdup(starto);
      } else {
        Syn.at(d.syn, cur).in = str_tolower(starti, strlen(starti), DEFAULT_COLLATION_OID);
        Syn.at(d.syn, cur).out = str_tolower(starto, strlen(starto), DEFAULT_COLLATION_OID);
      }
      Syn.at(d.syn, cur).flags = flags[0];
      cur++;
    }
    pfree(line);
  }
  tsearch_readline_end(trst);
  pfree(filename);
  d.len = cur;
  pg_qsort(d.syn, d.len, Syn.$size, compareSyn);
  d.case_sensitive = case_sensitive;
  return d ?? 0;
}

export function dsynonym_lexize(fcinfo: FunctionCallInfoBaseData): Datum {
  const d: DictSyn = DatumGetPointer(fcinfo.args[0].value);
  const in_: Ptr = DatumGetPointer(fcinfo.args[1].value);
  const len: number = DatumGetInt32(fcinfo.args[2].value);
  let found: Syn = null;
  let res: TSLexeme = null;
  // note: d->len test protects against Solaris bsearch-of-no-items bug
  if (len <= 0 || d.len <= 0) {
    return 0;
  }
  const key = new Syn();
  if (d.case_sensitive) {
    key.in = pnstrdup(in_, len);
  } else {
    key.in = str_tolower(in_, len, DEFAULT_COLLATION_OID);
  }
  key.out = null;
  found = bsearch(key, d.syn, d.len, Syn.$size, compareSyn);
  pfree(key.in);
  if (found === null) {
    return 0;
  }
  res = allocObjs(TSLexeme, 2);
  res.lexeme = pstrdup(found.out);
  res.flags = found.flags;
  return res ?? 0;
}
