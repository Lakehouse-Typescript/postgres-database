// dict_ispell.c
//   Ispell dictionary interface
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/dict_ispell.c
import { defGetString } from '../commands/define.ts';
import { NIFinishBuild, NIImportAffixes, NIImportDictionary, NINormalizeWord, NISortAffixes, NISortDictionary, NIStartBuild } from './spell.ts';
import { get_tsearch_config_filename, readstoplist, searchstoplist } from './ts_utils.ts';
import { str_tolower } from '../utils/adt/formatting.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { IspellDict } from '../../include/tsearch/dicts/spell.ts';
import { StopList, TSLexeme } from '../../include/tsearch/ts_public.ts';
import { $, Datum, Layout, Ptr, bare, elemAt, sizeof } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';

export class DictISpell extends bare(StopList) {
  obj: IspellDict = new IspellDict();
  constructor() { super(); this.len = 0; this.stop = null; }
  $copy(s: any): void { super.$copy(s); this.obj.$set(s.obj); }
  $clear(): void { super.$clear(); this.obj.$zero(); }
  static at(p: DictISpell, i: number): DictISpell { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["obj", 16, "obj", 0, () => IspellDict]];
}

/** For error reports. */
const $c = 'dict_ispell.c';

export function dispell_init(fcinfo: FunctionCallInfoBaseData): Datum {
  const dictoptions: List = DatumGetPointer(fcinfo.args[0].value);
  let d: DictISpell = null;
  let affloaded: boolean = false;
  let dictloaded: boolean = false;
  let stoploaded: boolean = false;
  let l: ListCell = null;
  d = new DictISpell();
  NIStartBuild(d.obj);
  for (let l__state = { l: dictoptions, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const defel: DefElem = l.ptr_value;
    if (strcmp(defel.defname, $("dictfile")) === 0) {
      let filename: Ptr = null;
      if (dictloaded) {
        throw ereport(21, $c, 53, 'dispell_init')(errcode(50856066), errmsg("multiple DictFile parameters"));
      }
      filename = get_tsearch_config_filename(defGetString(defel), $("dict"));
      NIImportDictionary(d.obj, filename);
      pfree(filename);
      dictloaded = true;
    } else if (strcmp(defel.defname, $("afffile")) === 0) {
      let filename: Ptr = null;
      if (affloaded) {
        throw ereport(21, $c, 67, 'dispell_init')(errcode(50856066), errmsg("multiple AffFile parameters"));
      }
      filename = get_tsearch_config_filename(defGetString(defel), $("affix"));
      NIImportAffixes(d.obj, filename);
      pfree(filename);
      affloaded = true;
    } else if (strcmp(defel.defname, $("stopwords")) === 0) {
      if (stoploaded) {
        throw ereport(21, $c, 79, 'dispell_init')(errcode(50856066), errmsg("multiple StopWords parameters"));
      }
      readstoplist(defGetString(defel), d, str_tolower);
      stoploaded = true;
    } else {
      throw ereport(21, $c, 87, 'dispell_init')(errcode(50856066), errmsg("unrecognized Ispell parameter: \"%s\"", defel.defname));
    }
  }
  if (affloaded && dictloaded) {
    NISortDictionary(d.obj);
    NISortAffixes(d.obj);
  } else if (!affloaded) {
    throw ereport(21, $c, 101, 'dispell_init')(errcode(50856066), errmsg("missing AffFile parameter"));
  } else {
    throw ereport(21, $c, 107, 'dispell_init')(errcode(50856066), errmsg("missing DictFile parameter"));
  }
  NIFinishBuild(d.obj);
  return d ?? 0;
}

export function dispell_lexize(fcinfo: FunctionCallInfoBaseData): Datum {
  const d: DictISpell = DatumGetPointer(fcinfo.args[0].value);
  const in_: Ptr = DatumGetPointer(fcinfo.args[1].value);
  const len: number = DatumGetInt32(fcinfo.args[2].value);
  let txt: Ptr = null;
  let res: TSLexeme = null;
  let ptr: TSLexeme = null;
  let cptr: TSLexeme = null;
  if (len <= 0) {
    return 0;
  }
  txt = str_tolower(in_, len, DEFAULT_COLLATION_OID);
  res = NINormalizeWord(d.obj, txt);
  if (res === null) {
    return 0;
  }
  cptr = res;
  for (ptr = cptr; ptr.lexeme; ptr = TSLexeme.at(ptr, 1)) {
    if (searchstoplist(d, ptr.lexeme)) {
      pfree(ptr.lexeme);
      ptr.lexeme = null;
    } else {
      if (cptr !== ptr) {
        cptr.$set(ptr);
      }
      cptr = TSLexeme.at(cptr, 1);
    }
  }
  cptr.lexeme = null;
  return res ?? 0;
}
