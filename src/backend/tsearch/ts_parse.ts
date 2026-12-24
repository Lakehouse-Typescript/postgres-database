// ts_parse.c
//   main parse functions for tsearch
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/ts_parse.c
import { tsCompareString } from '../utils/adt/tsvector_op.ts';
import { lookup_ts_config_cache, lookup_ts_dictionary_cache, lookup_ts_parser_cache } from '../utils/cache/ts_cache.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { FunctionCall1Coll, FunctionCall2Coll, FunctionCall3Coll, FunctionCall4Coll } from '../utils/fmgr/fmgr.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ListDictionary } from '../../include/tsearch/ts_cache.ts';
import { DictSubState, HeadlineWordEntry, TSL_ADDPOS, TSL_FILTER, TSL_PREFIX, TSLexeme } from '../../include/tsearch/ts_public.ts';
import { MAXSTRLEN, QI_VAL, QueryItem } from '../../include/tsearch/ts_type.ts';
import { ParsedWord } from '../../include/tsearch/ts_utils.ts';
import { Arr, Layout, Mem, Ptr, Struct, elemAt, indexOf, memOf, memcpy, offOf, ptrTo, reallocOf } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Int32GetDatum, SET_VARSIZE } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { palloc, pfree, repalloc } from '../../runtime/memory.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { TSConfigCacheEntry, TSDictionaryCacheEntry, TSParserCacheEntry } from '../../include/tsearch/ts_cache.ts';
import type { HeadlineParsedText } from '../../include/tsearch/ts_public.ts';
import type { TSQueryData } from '../../include/tsearch/ts_type.ts';
import type { ParsedText } from '../../include/tsearch/ts_utils.ts';

export class ParsedLex extends Struct {
  type: number = 0;
  lemm: Ptr = null;
  lenlemm: number = 0;
  next: ParsedLex = null;
  $copy(s: any): void { this.type = s.type; this.lemm = s.lemm; this.lenlemm = s.lenlemm; this.next = s.next; }
  $clear(): void { this.type = 0; this.lemm = null; this.lenlemm = 0; this.next = null; }
  static at(p: ParsedLex, i: number): ParsedLex { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "i32", 0], ["lemm", 8, "ptr", 0], ["lenlemm", 16, "i32", 0], ["next", 24, "ptr", 0]];
}

export class ListParsedLex extends Struct {
  head: ParsedLex = null;
  tail: ParsedLex = null;
  $copy(s: any): void { this.head = s.head; this.tail = s.tail; }
  $clear(): void { this.head = null; this.tail = null; }
  static at(p: ListParsedLex, i: number): ListParsedLex { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["head", 0, "ptr", 0], ["tail", 8, "ptr", 0]];
}

export class LexizeData extends Struct {
  cfg: TSConfigCacheEntry = null;
  curDictId: Oid = 0;
  posDict: number = 0;
  dictState: DictSubState = new DictSubState();
  curSub: ParsedLex = null;
  /** current list to work */
  towork: ListParsedLex = new ListParsedLex();
  /** list of lexemes that already lexized */
  waste: ListParsedLex = new ListParsedLex();
  lastRes: ParsedLex = null;
  tmpRes: TSLexeme = null;
  $copy(s: any): void { this.cfg = s.cfg; this.curDictId = s.curDictId; this.posDict = s.posDict; this.dictState.$set(s.dictState); this.curSub = s.curSub; this.towork.$set(s.towork); this.waste.$set(s.waste); this.lastRes = s.lastRes; this.tmpRes = s.tmpRes; }
  $clear(): void { this.cfg = null; this.curDictId = 0; this.posDict = 0; this.dictState.$zero(); this.curSub = null; this.towork.$zero(); this.waste.$zero(); this.lastRes = null; this.tmpRes = null; }
  static at(p: LexizeData, i: number): LexizeData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["cfg", 0, "ptr", 0], ["curDictId", 8, "u32", 0], ["posDict", 12, "i32", 0], ["dictState", 16, "obj", 0, () => DictSubState], ["curSub", 32, "ptr", 0], ["towork", 40, "obj", 0, () => ListParsedLex], ["waste", 56, "obj", 0, () => ListParsedLex], ["lastRes", 72, "ptr", 0], ["tmpRes", 80, "ptr", 0]];
}

/** For error reports. */
const $c = 'ts_parse.c';

// Lexize subsystem

// current list to work

// list of lexemes that already lexized

/**
 * fields to store last variant to lexize (basically, thesaurus or similar
 * to, which wants several lexemes
 */
export function LexizeInit(ld: LexizeData, cfg: TSConfigCacheEntry): void {
  ld.cfg = cfg;
  ld.curDictId = InvalidOid;
  ld.posDict = 0;
  ld.towork.head = ld.towork.tail = ld.curSub = null;
  ld.waste.head = ld.waste.tail = null;
  ld.lastRes = null;
  ld.tmpRes = null;
}

export function LPLAddTail(list: ListParsedLex, newpl: ParsedLex): void {
  if (list.tail) {
    list.tail.next = newpl;
    list.tail = newpl;
  } else {
    list.head = list.tail = newpl;
  }
  newpl.next = null;
}

export function LPLRemoveHead(list: ListParsedLex): ParsedLex {
  const res: ParsedLex = list.head;
  if (list.head) {
    list.head = list.head.next;
  }
  if (list.head === null) {
    list.tail = null;
  }
  return res;
}

export function LexizeAddLemm(ld: LexizeData, type: number, lemm: Ptr, lenlemm: number): void {
  const newpl: ParsedLex = new ParsedLex();
  newpl.type = type;
  newpl.lemm = lemm;
  newpl.lenlemm = lenlemm;
  LPLAddTail(ld.towork, newpl);
  ld.curSub = ld.towork.tail;
}

export function RemoveHead(ld: LexizeData): void {
  LPLAddTail(ld.waste, LPLRemoveHead(ld.towork));
  ld.posDict = 0;
}

export function setCorrLex(ld: LexizeData, correspondLexem: Arr<ParsedLex>): void {
  if (correspondLexem) {
    correspondLexem[0] = ld.waste.head;
  } else {
    let tmp: ParsedLex = null;
    let ptr: ParsedLex = ld.waste.head;
    while (ptr) {
      tmp = ptr.next;
      pfree(ptr);
      ptr = tmp;
    }
  }
  ld.waste.head = ld.waste.tail = null;
}

export function moveToWaste(ld: LexizeData, stop: ParsedLex): void {
  let go: boolean = true;
  while (ld.towork.head !== null && go) {
    if (ld.towork.head === stop) {
      ld.curSub = stop.next;
      go = false;
    }
    RemoveHead(ld);
  }
}

export function setNewTmpRes(ld: LexizeData, lex: ParsedLex, res: TSLexeme): void {
  if (ld.tmpRes) {
    let ptr: TSLexeme = null;
    for (ptr = ld.tmpRes; ptr.lexeme; ptr = TSLexeme.at(ptr, 1)) {
      pfree(ptr.lexeme);
    }
    pfree(ld.tmpRes);
  }
  ld.tmpRes = res;
  ld.lastRes = lex;
}

export function LexizeExec(ld: LexizeData, correspondLexem: Arr<ParsedLex>): TSLexeme {
  let i: number = 0;
  let map: ListDictionary = null;
  let dict: TSDictionaryCacheEntry = null;
  let res: TSLexeme = null;
  if (ld.curDictId === InvalidOid) {
    // usual mode: dictionary wants only one word, but we should keep in
    // mind that we should go through all stack
    while (ld.towork.head) {
      const curVal: ParsedLex = ld.towork.head;
      let curValLemm: Ptr = curVal.lemm;
      let curValLenLemm: number = curVal.lenlemm;
      map = ListDictionary.at(ld.cfg.map, curVal.type);
      if (curVal.type === 0 || curVal.type >= ld.cfg.lenmap || map.len === 0) {
        // skip this type of lexeme
        RemoveHead(ld);
        continue;
      }
      for (i = ld.posDict; i < map.len; i++) {
        dict = lookup_ts_dictionary_cache(map.dictIds[i]);
        ld.dictState.isend = ld.dictState.getnext = false;
        ld.dictState.private_state = null;
        res = DatumGetPointer(FunctionCall4Coll(dict.lexize, 0, dict.dictData ?? 0, curValLemm ?? 0, Int32GetDatum(curValLenLemm), ld.dictState ?? 0));
        if (ld.dictState.getnext) {
          // dictionary wants next word, so setup and store current
          // position and go to multiword mode
          ld.curDictId = map.dictIds[i];
          ld.posDict = i + 1;
          ld.curSub = curVal.next;
          if (res) {
            setNewTmpRes(ld, curVal, res);
          }
          return LexizeExec(ld, correspondLexem);
        }
        if (res === null) { // dictionary doesn't know this lexeme
          continue;
        }
        if (res.flags & TSL_FILTER) {
          curValLemm = res.lexeme;
          curValLenLemm = strlen(res.lexeme) | 0;
          continue;
        }
        RemoveHead(ld);
        setCorrLex(ld, correspondLexem);
        return res;
      }
      RemoveHead(ld);
    }
  } else {
    // curDictId is valid
    dict = lookup_ts_dictionary_cache(ld.curDictId);
    // Dictionary ld->curDictId asks us about following words
    while (ld.curSub) {
      const curVal: ParsedLex = ld.curSub;
      map = ListDictionary.at(ld.cfg.map, curVal.type);
      if (curVal.type !== 0) {
        let dictExists: boolean = false;
        if (curVal.type >= ld.cfg.lenmap || map.len === 0) {
          // skip this type of lexeme
          ld.curSub = curVal.next;
          continue;
        }
        // We should be sure that current type of lexeme is recognized
        // by our dictionary: we just check is it exist in list of
        // dictionaries ?
        for (i = 0; i < map.len && !dictExists; i++) {
          if (ld.curDictId === map.dictIds[i]) {
            dictExists = true;
          }
        }
        if (!dictExists) {
          // Dictionary can't work with current type of lexeme,
          // return to basic mode and redo all stored lexemes
          ld.curDictId = InvalidOid;
          return LexizeExec(ld, correspondLexem);
        }
      }
      ld.dictState.isend = curVal.type === 0;
      ld.dictState.getnext = false;
      res = DatumGetPointer(FunctionCall4Coll(dict.lexize, 0, dict.dictData ?? 0, curVal.lemm ?? 0, Int32GetDatum(curVal.lenlemm), ld.dictState ?? 0));
      if (ld.dictState.getnext) {
        // Dictionary wants one more
        ld.curSub = curVal.next;
        if (res) {
          setNewTmpRes(ld, curVal, res);
        }
        continue;
      }
      if (res !== null || ld.tmpRes !== null) {
        // Dictionary normalizes lexemes, so we remove from stack all
        // used lexemes, return to basic mode and redo end of stack
        // (if it exists)
        if (res) {
          moveToWaste(ld, ld.curSub);
        } else {
          res = ld.tmpRes;
          moveToWaste(ld, ld.lastRes);
        }
        // reset to initial state
        ld.curDictId = InvalidOid;
        ld.posDict = 0;
        ld.lastRes = null;
        ld.tmpRes = null;
        setCorrLex(ld, correspondLexem);
        return res;
      }
      // Dict don't want next lexem and didn't recognize anything, redo
      // from ld->towork.head
      ld.curDictId = InvalidOid;
      return LexizeExec(ld, correspondLexem);
    }
  }
  setCorrLex(ld, correspondLexem);
  return null;
}

/**
 * Parse string and lexize words.
 *
 * prs will be filled in.
 */
export function parsetext(cfgId: Oid, prs: ParsedText, buf: Ptr, buflen: number): void {
  let type: number = 0;
  const lenlemm = [0]; // silence compiler warning
  const lemm = [null] as Arr<Ptr>;
  let norms: TSLexeme = null;
  let cfg: TSConfigCacheEntry = null;
  let prsobj: TSParserCacheEntry = null;
  let prsdata: any = null;
  cfg = lookup_ts_config_cache(cfgId);
  prsobj = lookup_ts_parser_cache(cfg.prsId);
  prsdata = DatumGetPointer(FunctionCall2Coll(prsobj.prsstart, 0, buf ?? 0, Int32GetDatum(buflen)));
  const ldata = new LexizeData();
  LexizeInit(ldata, cfg);
  do {
    type = DatumGetInt32(FunctionCall3Coll(prsobj.prstoken, 0, prsdata ?? 0, lemm ?? 0, lenlemm ?? 0));
    if (type > 0 && lenlemm[0] > MAXSTRLEN) {
      ereport(18, $c, 385, 'parsetext')?.(errcode(261), errmsg("word is too long to be indexed"), errdetail("Words longer than %d characters are ignored.", 2047));
      continue;
    }
    LexizeAddLemm(ldata, type, lemm[0], lenlemm[0]);
    while ((norms = LexizeExec(ldata, null)) !== null) {
      prs.pos++; // set pos
      for (let ptr: TSLexeme = norms; ptr.lexeme; ptr = TSLexeme.at(ptr, 1)) {
        const lexeme_len: number = strlen(ptr.lexeme);
        if (lexeme_len > MAXSTRLEN) {
          ereport(18, $c, 413, 'parsetext')?.(errcode(261), errmsg("word is too long to be indexed"), errdetail("Words longer than %d characters are ignored.", 2047));
          continue;
        }
        if (prs.curwords === prs.lenwords) {
          prs.lenwords = prs.lenwords * 2;
          prs.words = reallocOf(prs.words, ParsedWord, prs.lenwords * ParsedWord.$size);
        }
        if (ptr.flags & TSL_ADDPOS) {
          prs.pos++;
        }
        ParsedWord.at(prs.words, prs.curwords).len = lexeme_len & 0xffff;
        ParsedWord.at(prs.words, prs.curwords).word = ptr.lexeme;
        ParsedWord.at(prs.words, prs.curwords).nvariant = ptr.nvariant;
        ParsedWord.at(prs.words, prs.curwords).flags = (ptr.flags & TSL_PREFIX) & 0xffff;
        ParsedWord.at(prs.words, prs.curwords).alen = 0;
        ParsedWord.at(prs.words, prs.curwords).pos.pos = (prs.pos >= 16384 ? 16383 : prs.pos) & 0xffff;
        prs.curwords++;
      }
      pfree(norms);
    }
  } while (type > 0);
  FunctionCall1Coll(prsobj.prsend, 0, prsdata ?? 0);
}

// Headline framework

/** Add a word to prs->words[] */
export function hladdword(prs: HeadlineParsedText, buf: Ptr, buflen: number, type: number): void {
  if (prs.curwords >= prs.lenwords) {
    prs.lenwords = prs.lenwords * 2;
    prs.words = reallocOf(prs.words, HeadlineWordEntry, prs.lenwords * HeadlineWordEntry.$size);
  }
  (HeadlineWordEntry.at(prs.words, prs.curwords)).$zero();
  HeadlineWordEntry.at(prs.words, prs.curwords).type = type & 0xff;
  HeadlineWordEntry.at(prs.words, prs.curwords).len = buflen >>> 0;
  HeadlineWordEntry.at(prs.words, prs.curwords).word = palloc(buflen);
  memcpy(HeadlineWordEntry.at(prs.words, prs.curwords).word, buf, buflen);
  prs.curwords++;
}

/**
 * Add pos and matching-query-item data to the just-added word.
 * Here, buf/buflen represent a processed lexeme, not raw token text.
 *
 * If the query contains more than one matching item, we replicate
 * the last-added word so that each item can be pointed to.  The
 * duplicate entries are marked with repeated = 1.
 */
export function hlfinditem(prs: HeadlineParsedText, query: TSQueryData, pos: number, buf: Ptr, buflen: number): void {
  let i: number = 0;
  let item: QueryItem = QueryItem.from(query, 8);
  let word_: HeadlineWordEntry = null;
  while (prs.curwords + query.size >= prs.lenwords) {
    prs.lenwords = prs.lenwords * 2;
    prs.words = reallocOf(prs.words, HeadlineWordEntry, prs.lenwords * HeadlineWordEntry.$size);
  }
  word_ = HeadlineWordEntry.at(prs.words, prs.curwords - 1);
  word_.pos = (pos >= 16384 ? 16383 : pos) & 0xffff;
  for (i = 0; i < query.size; i++) {
    if (item.type === QI_VAL && tsCompareString(QueryItem.from(query, 8).$add((query.size * QueryItem.$size) + (item.qoperand.distance | 0)), item.qoperand.length | 0, buf, buflen, item.$m.getBool(item.$o + 2 /* qoperand.prefix */)) === 0) {
      if (word_.item) {
        (HeadlineWordEntry.at(prs.words, prs.curwords)).$set(word_);
        HeadlineWordEntry.at(prs.words, prs.curwords).item = item.qoperand;
        HeadlineWordEntry.at(prs.words, prs.curwords).repeated = 1;
        prs.curwords++;
      } else {
        word_.item = item.qoperand;
      }
    }
    item = QueryItem.at(item, 1);
  }
}

export function addHLParsedLex(prs: HeadlineParsedText, query: TSQueryData, lexs: ParsedLex, norms: TSLexeme): void {
  let tmplexs: ParsedLex = null;
  let ptr: TSLexeme = null;
  let savedpos: number = 0;
  while (lexs) {
    if (lexs.type > 0) {
      hladdword(prs, lexs.lemm, lexs.lenlemm, lexs.type);
    }
    ptr = norms;
    savedpos = prs.vectorpos;
    while (ptr !== null && ptr.lexeme !== null) {
      if (ptr.flags & TSL_ADDPOS) {
        savedpos++;
      }
      hlfinditem(prs, query, savedpos, ptr.lexeme, strlen(ptr.lexeme) | 0);
      ptr = TSLexeme.at(ptr, 1);
    }
    tmplexs = lexs.next;
    pfree(lexs);
    lexs = tmplexs;
  }
  if (norms) {
    ptr = norms;
    while (ptr.lexeme) {
      if (ptr.flags & TSL_ADDPOS) {
        prs.vectorpos++;
      }
      pfree(ptr.lexeme);
      ptr = TSLexeme.at(ptr, 1);
    }
    pfree(norms);
  }
}

export function hlparsetext(cfgId: Oid, prs: HeadlineParsedText, query: TSQueryData, buf: Ptr, buflen: number): void {
  let type: number = 0;
  const lenlemm = [0]; // silence compiler warning
  const lemm = [null] as Arr<Ptr>;
  let norms: TSLexeme = null;
  const lexs = [null] as Arr<ParsedLex>;
  let cfg: TSConfigCacheEntry = null;
  let prsobj: TSParserCacheEntry = null;
  let prsdata: any = null;
  cfg = lookup_ts_config_cache(cfgId);
  prsobj = lookup_ts_parser_cache(cfg.prsId);
  prsdata = DatumGetPointer(FunctionCall2Coll(prsobj.prsstart, 0, buf ?? 0, Int32GetDatum(buflen)));
  const ldata = new LexizeData();
  LexizeInit(ldata, cfg);
  do {
    type = DatumGetInt32(FunctionCall3Coll(prsobj.prstoken, 0, prsdata ?? 0, lemm ?? 0, lenlemm ?? 0));
    if (type > 0 && lenlemm[0] > MAXSTRLEN) {
      ereport(18, $c, 588, 'hlparsetext')?.(errcode(261), errmsg("word is too long to be indexed"), errdetail("Words longer than %d characters are ignored.", 2047));
      continue;
    }
    LexizeAddLemm(ldata, type, lemm[0], lenlemm[0]);
    do {
      if ((norms = LexizeExec(ldata, lexs)) !== null) {
        prs.vectorpos++;
        addHLParsedLex(prs, query, lexs[0], norms);
      } else {
        addHLParsedLex(prs, query, lexs[0], null);
      }
    } while (norms);
  } while (type > 0);
  FunctionCall1Coll(prsobj.prsend, 0, prsdata ?? 0);
}

/** Generate the headline, as a text object, from HeadlineParsedText. */
export function generateHeadline(prs: HeadlineParsedText): Ptr {
  let $tmp: Ptr;
  let out: Ptr = null;
  let ptr$: Mem = null, ptr = 0;
  let len: number = 128;
  let numfragments: number = 0;
  let infrag: number = 0;
  let wrd: HeadlineWordEntry = prs.words;
  out = palloc(len);
  ptr$ = memOf($tmp = out.$add(VARHDRSZ)), ptr = offOf($tmp);
  while (indexOf(wrd) - indexOf(prs.words) < prs.curwords) {
    while ((wrd.len | 0) + prs.stopsellen + prs.startsellen + prs.fragdelimlen + (ptr - out.$o) >= len) {
      const dist: number = ptr - out.$o | 0;
      len = len * 2;
      out = repalloc(out, len);
      ptr$ = memOf($tmp = out.$add(dist)), ptr = offOf($tmp);
    }
    if ((wrd.in | 0) !== 0 && wrd.repeated === 0) {
      if (infrag === 0) {
        // start of a new fragment
        infrag = 1;
        numfragments++;
        // add a fragment delimiter if this is after the first one
        if (numfragments > 1) {
          memcpy(ptrTo(ptr$, ptr), prs.fragdelim, prs.fragdelimlen);
          ptr += prs.fragdelimlen;
        }
      }
      if (wrd.replace) {
        ptr$.i8[ptr] = 32 /* ' ' */;
        ptr++;
      } else if (wrd.skip === 0) {
        if (wrd.selected) {
          memcpy(ptrTo(ptr$, ptr), prs.startsel, prs.startsellen);
          ptr += prs.startsellen;
        }
        memcpy(ptrTo(ptr$, ptr), wrd.word, wrd.len);
        ptr += wrd.len | 0;
        if (wrd.selected) {
          memcpy(ptrTo(ptr$, ptr), prs.stopsel, prs.stopsellen);
          ptr += prs.stopsellen;
        }
      }
    } else if (wrd.repeated === 0) {
      if (infrag) {
        infrag = 0;
      }
      pfree(wrd.word);
    }
    wrd = HeadlineWordEntry.at(wrd, 1);
  }
  SET_VARSIZE(out, ptr - out.$o);
  return out;
}
