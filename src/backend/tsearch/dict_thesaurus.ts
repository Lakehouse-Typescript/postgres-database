// dict_thesaurus.c
//   Thesaurus dictionary: phrase to phrase substitution
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/dict_thesaurus.c
import { get_ts_dict_oid } from '../catalog/namespace.ts';
import { defGetString } from '../commands/define.ts';
import { tsearch_readline, tsearch_readline_begin, tsearch_readline_end } from './ts_locale.ts';
import { get_tsearch_config_filename } from './ts_utils.ts';
import { stringToQualifiedNameList } from '../utils/adt/regproc.ts';
import { lookup_ts_dictionary_cache } from '../utils/cache/ts_cache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { FunctionCall4Coll } from '../utils/fmgr/fmgr.ts';
import { pg_mblen_cstr } from '../utils/mb/mbutils.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { _ISspace } from '../../include/system.ts';
import { tsearch_readline_state } from '../../include/tsearch/ts_locale.ts';
import { TSL_ADDPOS, TSLexeme } from '../../include/tsearch/ts_public.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocArray, allocObjs, elemAt, firstOf, indexOf, memOf, memcpy, newArray, offOf, ptrTo, reallocOf, samePtr } from '../../runtime/c.ts';
import { DatumGetPointer, Int32GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { __ctype_b_loc, bsearch, strcmp, strlen } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { TSDictionaryCacheEntry } from '../../include/tsearch/ts_cache.ts';
import type { DictSubState } from '../../include/tsearch/ts_public.ts';

export const DT_USEASIS = 4096;
export const TR_WAITLEX = 1;
export const TR_WAITSUBS = 3;
export const TR_INLEX = 2;
export const TR_INSUBS = 4;

export class LexemeInfo extends Struct {
  /** entry's number in DictThesaurus->subst */
  idsubst: number = 0;
  /** pos info in entry */
  posinsubst: number = 0;
  /** total num lexemes in one variant */
  tnvariant: number = 0;
  nextentry: LexemeInfo = null;
  nextvariant: LexemeInfo = null;
  $copy(s: any): void { this.idsubst = s.idsubst; this.posinsubst = s.posinsubst; this.tnvariant = s.tnvariant; this.nextentry = s.nextentry; this.nextvariant = s.nextvariant; }
  $clear(): void { this.idsubst = 0; this.posinsubst = 0; this.tnvariant = 0; this.nextentry = null; this.nextvariant = null; }
  static at(p: LexemeInfo, i: number): LexemeInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["idsubst", 0, "u32", 0], ["posinsubst", 4, "u16", 0], ["tnvariant", 6, "u16", 0], ["nextentry", 8, "ptr", 0], ["nextvariant", 16, "ptr", 0]];
}

export class TheLexeme extends Struct {
  lexeme: Ptr = null;
  entries: LexemeInfo = null;
  $copy(s: any): void { this.lexeme = s.lexeme; this.entries = s.entries; }
  $clear(): void { this.lexeme = null; this.entries = null; }
  static at(p: TheLexeme, i: number): TheLexeme { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["lexeme", 0, "ptr", 0], ["entries", 8, "ptr", 0]];
}

export class TheSubstitute extends Struct {
  /** number lexemes to substitute */
  lastlexeme: number = 0;
  reslen: number = 0;
  /** prepared substituted result */
  res: TSLexeme = null;
  $copy(s: any): void { this.lastlexeme = s.lastlexeme; this.reslen = s.reslen; this.res = s.res; }
  $clear(): void { this.lastlexeme = 0; this.reslen = 0; this.res = null; }
  static at(p: TheSubstitute, i: number): TheSubstitute { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["lastlexeme", 0, "u16", 0], ["reslen", 2, "u16", 0], ["res", 8, "ptr", 0]];
}

export class DictThesaurus extends Struct {
  subdictOid: Oid = 0;
  subdict: TSDictionaryCacheEntry = null;
  wrds: TheLexeme = null;
  /** current number of words */
  nwrds: number = 0;
  /** allocated array length */
  ntwrds: number = 0;
  subst: TheSubstitute = null;
  nsubst: number = 0;
  $copy(s: any): void { this.subdictOid = s.subdictOid; this.subdict = s.subdict; this.wrds = s.wrds; this.nwrds = s.nwrds; this.ntwrds = s.ntwrds; this.subst = s.subst; this.nsubst = s.nsubst; }
  $clear(): void { this.subdictOid = 0; this.subdict = null; this.wrds = null; this.nwrds = 0; this.ntwrds = 0; this.subst = null; this.nsubst = 0; }
  static at(p: DictThesaurus, i: number): DictThesaurus { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["subdictOid", 0, "u32", 0], ["subdict", 8, "ptr", 0], ["wrds", 16, "ptr", 0], ["nwrds", 24, "i32", 0], ["ntwrds", 28, "i32", 0], ["subst", 32, "ptr", 0], ["nsubst", 40, "i32", 0]];
}

/** For error reports. */
const $c = 'dict_thesaurus.c';

// Temporary we use TSLexeme.flags for inner use...

// entry's number in DictThesaurus->subst

// pos info in entry

// total num lexemes in one variant

// number lexemes to substitute

// prepared substituted result

// subdictionary to normalize lexemes

// Array to search lexeme by exact match

// current number of words

// allocated array length

/** Storage of substituted result, n-th element is for n-th expression */
export function newLexeme(d: DictThesaurus, b: Ptr, e: Ptr, idsubst: number, posinsubst: number): void {
  let ptr: TheLexeme = null;
  if (d.nwrds >= d.ntwrds) {
    if (d.ntwrds === 0) {
      d.ntwrds = 16;
      d.wrds = allocObjs(TheLexeme, d.ntwrds);
    } else {
      d.ntwrds = d.ntwrds * 2;
      d.wrds = reallocOf(d.wrds, TheLexeme, TheLexeme.$size * d.ntwrds);
    }
  }
  ptr = TheLexeme.at(d.wrds, d.nwrds);
  d.nwrds++;
  ptr.lexeme = palloc(e.$o - b.$o + 1);
  memcpy(ptr.lexeme, b, e.$o - b.$o);
  ptr.lexeme.$put(e.$o - b.$o, 0 /* \x0 */);
  ptr.entries = new LexemeInfo();
  ptr.entries.nextentry = null;
  ptr.entries.idsubst = idsubst;
  ptr.entries.posinsubst = posinsubst;
}

let addWrd$nres: number = 0;
let addWrd$ntres: number = 0;

export function addWrd(d: DictThesaurus, b: Ptr, e: Ptr, idsubst: number, nwrd: number, posinsubst: number, useasis: boolean): void {
  let ptr: TheSubstitute = null;
  if (nwrd === 0) {
    addWrd$nres = addWrd$ntres = 0;
    if (idsubst >= d.nsubst >>> 0) {
      if (d.nsubst === 0) {
        d.nsubst = 16;
        d.subst = allocObjs(TheSubstitute, d.nsubst);
      } else {
        d.nsubst = d.nsubst * 2;
        d.subst = reallocOf(d.subst, TheSubstitute, TheSubstitute.$size * d.nsubst);
      }
    }
  }
  ptr = TheSubstitute.at(d.subst, idsubst);
  ptr.lastlexeme = posinsubst - 1 & 0xffff;
  if (addWrd$nres + 1 >= addWrd$ntres) {
    if (addWrd$ntres === 0) {
      addWrd$ntres = 2;
      ptr.res = allocObjs(TSLexeme, addWrd$ntres);
    } else {
      addWrd$ntres = addWrd$ntres * 2;
      ptr.res = reallocOf(ptr.res, TSLexeme, TSLexeme.$size * addWrd$ntres);
    }
  }
  TSLexeme.at(ptr.res, addWrd$nres).lexeme = palloc(e.$o - b.$o + 1);
  memcpy(TSLexeme.at(ptr.res, addWrd$nres).lexeme, b, e.$o - b.$o);
  TSLexeme.at(ptr.res, addWrd$nres).lexeme.$put(e.$o - b.$o, 0 /* \x0 */);
  TSLexeme.at(ptr.res, addWrd$nres).nvariant = nwrd;
  if (useasis) {
    TSLexeme.at(ptr.res, addWrd$nres).flags = DT_USEASIS;
  } else {
    TSLexeme.at(ptr.res, addWrd$nres).flags = 0;
  }
  TSLexeme.at(ptr.res, ++addWrd$nres).lexeme = null;
}

export function thesaurusRead(filename: Ptr, d: DictThesaurus): void {
  const real_filename: Ptr = get_tsearch_config_filename(filename, $("ths"));
  let idsubst: number = 0;
  let useasis: boolean = false;
  let line: Ptr = null;
  const trst = new tsearch_readline_state();
  if (!tsearch_readline_begin(trst, real_filename)) {
    throw ereport(21, $c, 177, 'thesaurusRead')(errcode(22), errmsg("could not open thesaurus file \"%s\": %m", real_filename));
  }
  while ((line = tsearch_readline(trst)) !== null) {
    let ptr$: Mem = null, ptr = 0;
    let state_: number = TR_WAITLEX;
    let beginwrd: Ptr = null;
    let posinsubst: number = 0;
    let nwrd: number = 0;
    ptr$ = memOf(line), ptr = offOf(line);
    // is it a comment?
    while (ptr$.i8[ptr] !== 0 && (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) !== 0) {
      ptr += pg_mblen_cstr(ptrTo(ptr$, ptr));
    }
    if (ptr$.u8[ptr] === 35 /* '#' */ || ptr$.i8[ptr] === 0 /* \x0 */ || ptr$.u8[ptr] === 10 /* \xa */ || ptr$.u8[ptr] === 13 /* \xd */) {
      pfree(line);
      continue;
    }
    while (ptr$.i8[ptr]) {
      if (state_ === TR_WAITLEX) {
        if (ptr$.u8[ptr] === 58 /* ':' */) {
          if (posinsubst === 0) {
            throw ereport(21, $c, 210, 'thesaurusRead')(errcode(22), errmsg("unexpected delimiter"));
          }
          state_ = TR_WAITSUBS;
        } else if ((__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) === 0) {
          beginwrd = ptrTo(ptr$, ptr);
          state_ = TR_INLEX;
        }
      } else if (state_ === TR_INLEX) {
        if (ptr$.u8[ptr] === 58 /* ':' */) {
          newLexeme(d, beginwrd, ptrTo(ptr$, ptr), idsubst, posinsubst++ & 0xffff);
          state_ = TR_WAITSUBS;
        } else if (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) {
          newLexeme(d, beginwrd, ptrTo(ptr$, ptr), idsubst, posinsubst++ & 0xffff);
          state_ = TR_WAITLEX;
        }
      } else if (state_ === TR_WAITSUBS) {
        if (ptr$.u8[ptr] === 42 /* \x2a */) {
          useasis = true;
          state_ = TR_INSUBS;
          beginwrd = ptrTo(ptr$, ptr + pg_mblen_cstr(ptrTo(ptr$, ptr)));
        } else if (ptr$.u8[ptr] === 92 /* '\' */) {
          useasis = false;
          state_ = TR_INSUBS;
          beginwrd = ptrTo(ptr$, ptr + pg_mblen_cstr(ptrTo(ptr$, ptr)));
        } else if ((__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) === 0) {
          useasis = false;
          beginwrd = ptrTo(ptr$, ptr);
          state_ = TR_INSUBS;
        }
      } else if (state_ === TR_INSUBS) {
        if (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) {
          if (samePtr(ptrTo(ptr$, ptr), beginwrd)) {
            throw ereport(21, $c, 260, 'thesaurusRead')(errcode(22), errmsg("unexpected end of line or lexeme"));
          }
          addWrd(d, beginwrd, ptrTo(ptr$, ptr), idsubst, nwrd++ & 0xffff, posinsubst & 0xffff, useasis);
          state_ = TR_WAITSUBS;
        }
      } else {
        throw elog(21, $c, 268, 'thesaurusRead')("unrecognized thesaurus state: %d", state_);
      }
      ptr += pg_mblen_cstr(ptrTo(ptr$, ptr));
    }
    if (state_ === TR_INSUBS) {
      if (samePtr(ptrTo(ptr$, ptr), beginwrd)) {
        throw ereport(21, $c, 276, 'thesaurusRead')(errcode(22), errmsg("unexpected end of line or lexeme"));
      }
      addWrd(d, beginwrd, ptrTo(ptr$, ptr), idsubst, nwrd++ & 0xffff, posinsubst & 0xffff, useasis);
    }
    idsubst = (idsubst + 1) >>> 0;
    if (!(nwrd !== 0 && posinsubst !== 0)) {
      throw ereport(21, $c, 285, 'thesaurusRead')(errcode(22), errmsg("unexpected end of line"));
    }
    if (nwrd !== (nwrd & 0xffff) || posinsubst !== (posinsubst & 0xffff)) {
      throw ereport(21, $c, 290, 'thesaurusRead')(errcode(22), errmsg("too many lexemes in thesaurus entry"));
    }
    pfree(line);
  }
  d.nsubst = idsubst | 0;
  tsearch_readline_end(trst);
  pfree(real_filename);
}

export function addCompiledLexeme(newwrds: TheLexeme, nnw: Arr<number>, tnm: Arr<number>, lexeme: TSLexeme, src: LexemeInfo, tnvariant: number): TheLexeme {
  if (nnw[0] >= tnm[0]) {
    tnm[0] = tnm[0] * 2;
    newwrds = reallocOf(newwrds, TheLexeme, TheLexeme.$size * tnm[0]);
  }
  TheLexeme.at(newwrds, nnw[0]).entries = new LexemeInfo();
  if (lexeme !== null && lexeme.lexeme !== null) {
    TheLexeme.at(newwrds, nnw[0]).lexeme = pstrdup(lexeme.lexeme);
    TheLexeme.at(newwrds, nnw[0]).entries.tnvariant = tnvariant;
  } else {
    TheLexeme.at(newwrds, nnw[0]).lexeme = null;
    TheLexeme.at(newwrds, nnw[0]).entries.tnvariant = 1;
  }
  TheLexeme.at(newwrds, nnw[0]).entries.idsubst = src.idsubst;
  TheLexeme.at(newwrds, nnw[0]).entries.posinsubst = src.posinsubst;
  TheLexeme.at(newwrds, nnw[0]).entries.nextentry = null;
  nnw[0]++;
  return newwrds;
}

export function cmpLexemeInfo(a: LexemeInfo, b: LexemeInfo): number {
  if (a === null || b === null) {
    return 0;
  }
  if (a.idsubst === b.idsubst) {
    if (a.posinsubst === b.posinsubst) {
      if (a.tnvariant === b.tnvariant) {
        return 0;
      }
      return a.tnvariant > b.tnvariant ? 1 : -1;
    }
    return a.posinsubst > b.posinsubst ? 1 : -1;
  }
  return a.idsubst > b.idsubst ? 1 : -1;
}

export function cmpLexeme(a: TheLexeme, b: TheLexeme): number {
  if (a.lexeme === null) {
    if (b.lexeme === null) {
      return 0;
    } else {
      return 1;
    }
  } else if (b.lexeme === null) {
    return -1;
  }
  return strcmp(a.lexeme, b.lexeme);
}

export function cmpLexemeQ(a: any, b: any): number {
  return cmpLexeme(a, b);
}

export function cmpTheLexeme(a: any, b: any): number {
  const la: TheLexeme = a;
  const lb: TheLexeme = b;
  let res: number = 0;
  if ((res = cmpLexeme(la, lb)) !== 0) {
    return res;
  }
  return -cmpLexemeInfo(la.entries, lb.entries);
}

export function compileTheLexeme(d: DictThesaurus): void {
  let i: number = 0;
  const nnw = [0];
  const tnm = [16];
  let newwrds: TheLexeme = allocObjs(TheLexeme, tnm[0]);
  let ptrwrds: TheLexeme = null;
  for (i = 0; i < d.nwrds; i++) {
    let ptr: TSLexeme = null;
    if (strcmp(TheLexeme.at(d.wrds, i).lexeme, $("?")) === 0) {
      // Is stop word marker?
      newwrds = addCompiledLexeme(newwrds, nnw, tnm, null, TheLexeme.at(d.wrds, i).entries, 0);
    } else {
      ptr = DatumGetPointer(FunctionCall4Coll(d.subdict.lexize, 0, d.subdict.dictData ?? 0, TheLexeme.at(d.wrds, i).lexeme ?? 0, Int32GetDatum(strlen(TheLexeme.at(d.wrds, i).lexeme) | 0), 0));
      if (ptr === null) {
        throw ereport(21, $c, 415, 'compileTheLexeme')(errcode(22), errmsg("thesaurus sample word \"%s\" isn't recognized by subdictionary (rule %d)", TheLexeme.at(d.wrds, i).lexeme, (TheLexeme.at(d.wrds, i).entries.idsubst + 1) >>> 0));
      } else if (ptr.lexeme === null) {
        throw ereport(21, $c, 421, 'compileTheLexeme')(errcode(22), errmsg("thesaurus sample word \"%s\" is a stop word (rule %d)", TheLexeme.at(d.wrds, i).lexeme, (TheLexeme.at(d.wrds, i).entries.idsubst + 1) >>> 0), errhint("Use \"?\" to represent a stop word within a sample phrase."));
      } else {
        while (ptr.lexeme) {
          let remptr: TSLexeme = TSLexeme.at(ptr, 1);
          let tnvar: number = 1;
          const curvar: number = ptr.nvariant;
          // compute n words in one variant
          while (remptr.lexeme) {
            if (remptr.nvariant !== TSLexeme.at(remptr, -1).nvariant) {
              break;
            }
            tnvar++;
            remptr = TSLexeme.at(remptr, 1);
          }
          remptr = ptr;
          while (remptr.lexeme !== null && remptr.nvariant === curvar) {
            newwrds = addCompiledLexeme(newwrds, nnw, tnm, remptr, TheLexeme.at(d.wrds, i).entries, tnvar & 0xffff);
            remptr = TSLexeme.at(remptr, 1);
          }
          ptr = remptr;
        }
      }
    }
    pfree(TheLexeme.at(d.wrds, i).lexeme);
    pfree(TheLexeme.at(d.wrds, i).entries);
  }
  if (d.wrds) {
    pfree(d.wrds);
  }
  d.wrds = newwrds;
  d.nwrds = nnw[0];
  d.ntwrds = tnm[0];
  if (d.nwrds > 1) {
    pg_qsort(d.wrds, d.nwrds, TheLexeme.$size, cmpTheLexeme);
    // uniq
    newwrds = d.wrds;
    ptrwrds = TheLexeme.at(d.wrds, 1);
    while (indexOf(ptrwrds) - indexOf(d.wrds) < d.nwrds) {
      if (cmpLexeme(ptrwrds, newwrds) === 0) {
        if (cmpLexemeInfo(ptrwrds.entries, newwrds.entries)) {
          ptrwrds.entries.nextentry = newwrds.entries;
          newwrds.entries = ptrwrds.entries;
        } else {
          pfree(ptrwrds.entries);
        }
        if (ptrwrds.lexeme) {
          pfree(ptrwrds.lexeme);
        }
      } else {
        newwrds = TheLexeme.at(newwrds, 1);
        newwrds.$set(ptrwrds);
      }
      ptrwrds = TheLexeme.at(ptrwrds, 1);
    }
    d.nwrds = indexOf(newwrds) - indexOf(d.wrds) + 1 | 0;
    d.wrds = reallocOf(d.wrds, TheLexeme, TheLexeme.$size * d.nwrds);
  }
}

export function compileTheSubstitute(d: DictThesaurus): void {
  let i: number = 0;
  for (i = 0; i < d.nsubst; i++) {
    const rem: TSLexeme = TheSubstitute.at(d.subst, i).res;
    let outptr: TSLexeme = null;
    let inptr: TSLexeme = null;
    let n: number = 2;
    outptr = TheSubstitute.at(d.subst, i).res = allocObjs(TSLexeme, n);
    outptr.lexeme = null;
    inptr = rem;
    while (inptr !== null && inptr.lexeme !== null) {
      let lexized: TSLexeme = null;
      if (inptr.flags & DT_USEASIS) {
        const tmplex = allocArray(TSLexeme, 2);
        // do not lexize
        tmplex[0].$set(inptr);
        tmplex[0].flags = 0;
        tmplex[1].lexeme = null;
        lexized = firstOf(tmplex);
      } else {
        lexized = DatumGetPointer(FunctionCall4Coll(d.subdict.lexize, 0, d.subdict.dictData ?? 0, inptr.lexeme ?? 0, Int32GetDatum(strlen(inptr.lexeme) | 0), 0));
      }
      if (lexized !== null && lexized.lexeme !== null) {
        const toset: number = (lexized.lexeme !== null && outptr !== TheSubstitute.at(d.subst, i).res ? indexOf(outptr) - indexOf(TheSubstitute.at(d.subst, i).res) : -1) | 0;
        while (lexized.lexeme) {
          if (indexOf(outptr) - indexOf(TheSubstitute.at(d.subst, i).res) + 1 >= n) {
            const diff: number = indexOf(outptr) - indexOf(TheSubstitute.at(d.subst, i).res) | 0;
            n = n * 2;
            TheSubstitute.at(d.subst, i).res = reallocOf(TheSubstitute.at(d.subst, i).res, TSLexeme, TSLexeme.$size * n);
            outptr = TSLexeme.at(TheSubstitute.at(d.subst, i).res, diff);
          }
          outptr.$set(lexized);
          outptr.lexeme = pstrdup(lexized.lexeme);
          outptr = TSLexeme.at(outptr, 1);
          lexized = TSLexeme.at(lexized, 1);
        }
        if (toset > 0) {
          TSLexeme.at(TheSubstitute.at(d.subst, i).res, toset).flags |= TSL_ADDPOS;
        }
      } else if (lexized) {
        throw ereport(21, $c, 566, 'compileTheSubstitute')(errcode(22), errmsg("thesaurus substitute word \"%s\" is a stop word (rule %d)", inptr.lexeme, i + 1));
      } else {
        throw ereport(21, $c, 573, 'compileTheSubstitute')(errcode(22), errmsg("thesaurus substitute word \"%s\" isn't recognized by subdictionary (rule %d)", inptr.lexeme, i + 1));
      }
      if (inptr.lexeme) {
        pfree(inptr.lexeme);
      }
      inptr = TSLexeme.at(inptr, 1);
    }
    if (outptr === TheSubstitute.at(d.subst, i).res) {
      throw ereport(21, $c, 585, 'compileTheSubstitute')(errcode(22), errmsg("thesaurus substitute phrase is empty (rule %d)", i + 1));
    }
    TheSubstitute.at(d.subst, i).reslen = indexOf(outptr) - indexOf(TheSubstitute.at(d.subst, i).res) & 0xffff;
    pfree(rem);
  }
}

export function thesaurus_init(fcinfo: FunctionCallInfoBaseData): Datum {
  const dictoptions: List = DatumGetPointer(fcinfo.args[0].value);
  let d: DictThesaurus = null;
  let subdictname: Ptr = null;
  let fileloaded: boolean = false;
  let namelist: List = null;
  let l: ListCell = null;
  d = new DictThesaurus();
  for (let l__state = { l: dictoptions, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const defel: DefElem = l.ptr_value;
    if (strcmp(defel.defname, $("dictfile")) === 0) {
      if (fileloaded) {
        throw ereport(21, $c, 615, 'thesaurus_init')(errcode(50856066), errmsg("multiple DictFile parameters"));
      }
      thesaurusRead(defGetString(defel), d);
      fileloaded = true;
    } else if (strcmp(defel.defname, $("dictionary")) === 0) {
      if (subdictname) {
        throw ereport(21, $c, 624, 'thesaurus_init')(errcode(50856066), errmsg("multiple Dictionary parameters"));
      }
      subdictname = pstrdup(defGetString(defel));
    } else {
      throw ereport(21, $c, 631, 'thesaurus_init')(errcode(50856066), errmsg("unrecognized Thesaurus parameter: \"%s\"", defel.defname));
    }
  }
  if (!fileloaded) {
    throw ereport(21, $c, 639, 'thesaurus_init')(errcode(50856066), errmsg("missing DictFile parameter"));
  }
  if (subdictname === null) {
    throw ereport(21, $c, 643, 'thesaurus_init')(errcode(50856066), errmsg("missing Dictionary parameter"));
  }
  namelist = stringToQualifiedNameList(subdictname, null);
  d.subdictOid = get_ts_dict_oid(namelist, false);
  d.subdict = lookup_ts_dictionary_cache(d.subdictOid);
  compileTheLexeme(d);
  compileTheSubstitute(d);
  return d ?? 0;
}

export function findTheLexeme(d: DictThesaurus, lexeme: Ptr): LexemeInfo {
  let res: TheLexeme = null;
  if (d.nwrds === 0) {
    return null;
  }
  const key = new TheLexeme();
  key.lexeme = lexeme;
  key.entries = null;
  res = bsearch(key, d.wrds, d.nwrds, TheLexeme.$size, cmpLexemeQ);
  if (res === null) {
    return null;
  }
  return res.entries;
}

export function matchIdSubst(stored: LexemeInfo, idsubst: number): boolean {
  let res: boolean = true;
  if (stored) {
    res = false;
    for (; stored; stored = stored.nextvariant) {
      if (stored.idsubst === idsubst) {
        res = true;
        break;
      }
    }
  }
  return res;
}

export function findVariant(in_: LexemeInfo, stored: LexemeInfo, curpos: number, newin: Arr<LexemeInfo>, newn: number): LexemeInfo {
  for (;;) {
    let i: number = 0;
    let ptr: LexemeInfo = newin[0];
    for (i = 0; i < newn; i++) {
      while (newin[i] !== null && newin[i].idsubst < ptr.idsubst) {
        newin[i] = newin[i].nextentry;
      }
      if (newin[i] === null) {
        return in_;
      }
      if (newin[i].idsubst > ptr.idsubst) {
        ptr = newin[i];
        i = -1;
        continue;
      }
      while (newin[i].idsubst === ptr.idsubst) {
        if (newin[i].posinsubst === curpos && newin[i].tnvariant === newn) {
          ptr = newin[i];
          break;
        }
        newin[i] = newin[i].nextentry;
        if (newin[i] === null) {
          return in_;
        }
      }
      if (newin[i].idsubst !== ptr.idsubst) {
        ptr = newin[i];
        i = -1;
        continue;
      }
    }
    if (i === newn && matchIdSubst(stored, ptr.idsubst) && (in_ === null || !matchIdSubst(in_, ptr.idsubst))) {
      // found
      ptr.nextvariant = in_;
      in_ = ptr;
    }
    // step forward
    for (i = 0; i < newn; i++) {
      newin[i] = newin[i].nextentry;
    }
  }
}

export function copyTSLexeme(ts: TheSubstitute): TSLexeme {
  let res: TSLexeme = null;
  let i: number = 0;
  res = allocObjs(TSLexeme, ts.reslen + 1);
  for (i = 0; i < ts.reslen; i++) {
    TSLexeme.at(res, i).$set(TSLexeme.at(ts.res, i));
    TSLexeme.at(res, i).lexeme = pstrdup(TSLexeme.at(ts.res, i).lexeme);
  }
  TSLexeme.at(res, ts.reslen).lexeme = null;
  return res;
}

export function checkMatch(d: DictThesaurus, info: LexemeInfo, curpos: number, moreres: Arr<boolean>): TSLexeme {
  moreres[0] = false;
  while (info) {
    if (info.nextvariant) {
      moreres[0] = true;
    }
    if (TheSubstitute.at(d.subst, info.idsubst).lastlexeme === curpos) {
      return copyTSLexeme(TheSubstitute.at(d.subst, info.idsubst));
    }
    info = info.nextvariant;
  }
  return null;
}

export function thesaurus_lexize(fcinfo: FunctionCallInfoBaseData): Datum {
  const d: DictThesaurus = DatumGetPointer(fcinfo.args[0].value);
  const dstate: DictSubState = DatumGetPointer(fcinfo.args[3].value);
  let res: TSLexeme = null;
  let stored: LexemeInfo = null;
  let info: LexemeInfo = null;
  let curpos: number = 0;
  const moreres = [false];
  if (fcinfo.nargs !== 4 || dstate === null) {
    throw elog(21, $c, 800, 'thesaurus_lexize')("forbidden call of thesaurus or nested call");
  }
  if (dstate.isend) {
    return 0;
  }
  stored = dstate.private_state;
  if (stored) {
    curpos = stored.posinsubst + 1 & 0xffff;
  }
  if (!d.subdict.isvalid) {
    d.subdict = lookup_ts_dictionary_cache(d.subdictOid);
  }
  res = DatumGetPointer(FunctionCall4Coll(d.subdict.lexize, 0, d.subdict.dictData ?? 0, fcinfo.args[1].value, fcinfo.args[2].value, 0));
  if (res !== null && res.lexeme !== null) {
    let ptr: TSLexeme = res;
    let basevar: TSLexeme = null;
    while (ptr.lexeme) {
      const nv: number = ptr.nvariant;
      let i: number = 0;
      let nlex: number = 0;
      let infos: Arr<LexemeInfo> = null;
      basevar = ptr;
      while (ptr.lexeme !== null && nv === ptr.nvariant) {
        nlex = nlex + 1;
        ptr = TSLexeme.at(ptr, 1);
      }
      infos = newArray(nlex, null);
      for (i = 0; i < nlex; i++) {
        if ((infos[i] = findTheLexeme(d, TSLexeme.at(basevar, i).lexeme)) === null) {
          break;
        }
      }
      if (i < nlex) {
        // no chance to find
        pfree(infos);
        continue;
      }
      info = findVariant(info, stored, curpos, infos, nlex);
    }
  } else if (res) {
    // stop-word
    const infos = [findTheLexeme(d, null)];
    info = findVariant(null, stored, curpos, infos, 1);
  } else {
    info = null; // word isn't recognized
  }
  dstate.private_state = info;
  if (info === null) {
    dstate.getnext = false;
    return 0;
  }
  if ((res = checkMatch(d, info, curpos, moreres)) !== null) {
    dstate.getnext = moreres[0];
    return res ?? 0;
  }
  dstate.getnext = true;
  return 0;
}
