// dict_simple.c
//   Simple dictionary: just lowercase and check for stopword
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/dict_simple.c
import { defGetBoolean, defGetString } from '../commands/define.ts';
import { readstoplist, searchstoplist } from './ts_utils.ts';
import { str_tolower } from '../utils/adt/formatting.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { StopList, TSLexeme } from '../../include/tsearch/ts_public.ts';
import { $, Datum, Layout, Ptr, allocObjs, bare, elemAt, sizeof } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';

export class DictSimple extends bare(StopList) {
  accept: boolean = false;
  constructor() { super(); this.len = 0; this.stop = null; }
  $copy(s: any): void { super.$copy(s); this.accept = s.accept; }
  $clear(): void { super.$clear(); this.accept = false; }
  static at(p: DictSimple, i: number): DictSimple { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["accept", 16, "bool", 0]];
}

/** For error reports. */
const $c = 'dict_simple.c';

export function dsimple_init(fcinfo: FunctionCallInfoBaseData): Datum {
  const dictoptions: List = DatumGetPointer(fcinfo.args[0].value);
  const d: DictSimple = new DictSimple();
  let stoploaded: boolean = false;
  let acceptloaded: boolean = false;
  let l: ListCell = null;
  d.accept = true; // default
  for (let l__state = { l: dictoptions, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const defel: DefElem = l.ptr_value;
    if (strcmp(defel.defname, $("stopwords")) === 0) {
      if (stoploaded) {
        throw ereport(21, $c, 48, 'dsimple_init')(errcode(50856066), errmsg("multiple StopWords parameters"));
      }
      readstoplist(defGetString(defel), d, str_tolower);
      stoploaded = true;
    } else if (strcmp(defel.defname, $("accept")) === 0) {
      if (acceptloaded) {
        throw ereport(21, $c, 57, 'dsimple_init')(errcode(50856066), errmsg("multiple Accept parameters"));
      }
      d.accept = defGetBoolean(defel);
      acceptloaded = true;
    } else {
      throw ereport(21, $c, 65, 'dsimple_init')(errcode(50856066), errmsg("unrecognized simple dictionary parameter: \"%s\"", defel.defname));
    }
  }
  return d ?? 0;
}

export function dsimple_lexize(fcinfo: FunctionCallInfoBaseData): Datum {
  const d: DictSimple = DatumGetPointer(fcinfo.args[0].value);
  const in_: Ptr = DatumGetPointer(fcinfo.args[1].value);
  const len: number = DatumGetInt32(fcinfo.args[2].value);
  let txt: Ptr = null;
  let res: TSLexeme = null;
  txt = str_tolower(in_, len, DEFAULT_COLLATION_OID);
  if (txt.$m.i8[txt.$o] === 0 /* \x0 */ || searchstoplist(d, txt)) {
    // reject as stopword
    pfree(txt);
    res = allocObjs(TSLexeme, 2);
    return res ?? 0;
  } else if (d.accept) {
    // accept
    res = allocObjs(TSLexeme, 2);
    res.lexeme = txt;
    return res ?? 0;
  } else {
    // report as unrecognized
    pfree(txt);
    return 0;
  }
}
