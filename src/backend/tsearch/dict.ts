// dict.c
//   Standard interface to dictionary
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/dict.c
import { construct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { lookup_ts_dictionary_cache } from '../utils/cache/ts_cache.ts';
import { FunctionCall4Coll, pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { DictSubState, TSLexeme } from '../../include/tsearch/ts_public.ts';
import { Arr, Datum, Ptr, indexOf, newArray } from '../../runtime/c.ts';
import { DatumGetObjectId, DatumGetPointer, Int32GetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { pfree } from '../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { TSDictionaryCacheEntry } from '../../include/tsearch/ts_cache.ts';
import type { ArrayType } from '../../include/utils/array.ts';

/** Lexize one word by dictionary, mostly debug function */
export function ts_lexize(fcinfo: FunctionCallInfoBaseData): Datum {
  const dictId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const in_: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let a: ArrayType = null;
  let dict: TSDictionaryCacheEntry = null;
  let res: TSLexeme = null;
  let ptr: TSLexeme = null;
  let da: Arr<Datum> = null;
  dict = lookup_ts_dictionary_cache(dictId);
  const dstate = new DictSubState();
  res = DatumGetPointer(FunctionCall4Coll(dict.lexize, 0, dict.dictData ?? 0, VARDATA_ANY(in_) ?? 0, Int32GetDatum(VARSIZE_ANY_EXHDR(in_) | 0), dstate ?? 0));
  if (dstate.getnext) {
    dstate.isend = true;
    ptr = DatumGetPointer(FunctionCall4Coll(dict.lexize, 0, dict.dictData ?? 0, VARDATA_ANY(in_) ?? 0, Int32GetDatum(VARSIZE_ANY_EXHDR(in_) | 0), dstate ?? 0));
    if (ptr !== null) {
      res = ptr;
    }
  }
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  ptr = res;
  while (ptr.lexeme) {
    ptr = TSLexeme.at(ptr, 1);
  }
  da = newArray<Datum>(indexOf(ptr) - indexOf(res), 0);
  ptr = res;
  while (ptr.lexeme) {
    da[indexOf(ptr) - indexOf(res)] = cstring_to_text(ptr.lexeme) ?? 0;
    ptr = TSLexeme.at(ptr, 1);
  }
  a = construct_array_builtin(da, indexOf(ptr) - indexOf(res) | 0, TEXTOID);
  ptr = res;
  while (ptr.lexeme) {
    pfree(DatumGetPointer(da[indexOf(ptr) - indexOf(res)]));
    pfree(ptr.lexeme);
    ptr = TSLexeme.at(ptr, 1);
  }
  pfree(res);
  pfree(da);
  return a ?? 0;
}
