// tsvector_op.c
//   operations over tsvector
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsvector_op.c
import { heap_form_tuple, heap_modify_tuple_by_cols } from '../../access/common/heaptuple.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../../access/common/tupdesc.ts';
import { get_ts_config_oid } from '../../catalog/namespace.ts';
import { BuildTupleFromCStrings, TupleDescGetAttInMetadata } from '../../executor/execTuples.ts';
import { SPI_connect, SPI_cursor_close, SPI_cursor_fetch, SPI_cursor_open, SPI_finish, SPI_fnumber, SPI_freeplan, SPI_freetuptable, SPI_getbinval, SPI_gettypeid, SPI_prepare, SPI_processed, SPI_tuptable } from '../../executor/spi.ts';
import { bms_is_member } from '../../nodes/bitmapset.ts';
import { lappend, list_concat, list_make1_impl } from '../../nodes/list.ts';
import { IsBinaryCoercible } from '../../parser/parse_coerce.ts';
import { make_tsvector, plainto_tsquery, to_tsvector } from '../../tsearch/to_tsany.ts';
import { parsetext } from '../../tsearch/ts_parse.ts';
import { construct_array_builtin, deconstruct_array_builtin } from './arrayfuncs.ts';
import { stringToQualifiedNameList } from './regproc.ts';
import { compareWordEntryPos } from './tsvector.ts';
import { cstring_to_text_with_len, text_to_cstring } from './varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { pg_mblen_range } from '../mb/mbutils.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { CHAROID, INT2ARRAYOID, REGCONFIGOID, TEXTARRAYOID, TEXTOID, TSVECTOROID } from '../../../include/catalog/pg_type_d.ts';
import { pg_cmp_s32 } from '../../../include/common/int.inline.ts';
import { SPI_ERROR_NOATTRIBUTE } from '../../../include/executor/spi.ts';
import { TYPEFUNC_COMPOSITE } from '../../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { T_List, T_TriggerData } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell } from '../../../include/nodes/pg_list.inline.ts';
import { INT_MAX } from '../../../include/system.ts';
import { MAXENTRYPOS, MAXNUMPOS, MAXSTRLEN, MAXSTRPOS, OP_AND, OP_NOT, OP_OR, OP_PHRASE, QI_VAL, QueryItem, QueryOperand, TSQueryData, TSVectorData, WordEntry, WordEntryPosVector } from '../../../include/tsearch/ts_type.ts';
import { DatumGetTSQuery, DatumGetTSVector, DatumGetTSVectorCopy, TSQueryGetDatum, TSVectorGetDatum } from '../../../include/tsearch/ts_type.inline.ts';
import { ExecPhraseData, ParsedText, ParsedWord, TS_EXEC_EMPTY, TS_EXEC_PHRASE_NO_POS, TS_EXEC_SKIP_NOT, TS_MAYBE, TS_NO, TS_YES } from '../../../include/tsearch/ts_utils.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, allocObjs, allocOf, arrDiff, asArr, byteBox, copyNumbers, elemAt, memOf, memcmp, memcpy, memmove, newArray, newBytes, numbers, offOf, ptrTo, reallocArr, refAt, samePtr, subArr, toInt16, toInt8, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetChar, DatumGetObjectId, DatumGetPointer, Int16GetDatum, Int32GetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { pg_qsort, qunique } from '../../../runtime/sort.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { TriggerData } from '../../../include/commands/trigger.ts';
import type { _SPI_plan } from '../../../include/executor/spi_priv.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { WordEntryPos } from '../../../include/tsearch/ts_type.ts';
import type { TSExecuteCallback, TSTernaryValue } from '../../../include/tsearch/ts_utils.ts';
import type { PortalData } from '../../../include/utils/portal.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { Trigger } from '../../../include/utils/reltrigger.ts';

export const TSPO_R_ONLY = 2;
export const TSPO_L_ONLY = 1;
export const TSPO_BOTH = 4;
export const STATENTRYHDRSZ = 28;

export class CHKVAL extends Struct {
  arrb: WordEntry = null;
  arre: WordEntry = null;
  values: Ptr = null;
  operand: Ptr = null;
  $copy(s: any): void { this.arrb = s.arrb; this.arre = s.arre; this.values = s.values; this.operand = s.operand; }
  $clear(): void { this.arrb = null; this.arre = null; this.values = null; this.operand = null; }
  static at(p: CHKVAL, i: number): CHKVAL { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["arrb", 0, "ptr", 0], ["arre", 8, "ptr", 0], ["values", 16, "ptr", 0], ["operand", 24, "ptr", 0]];
}

export class StatEntry extends Struct {
  ndoc: number = 0;
  nentry: number = 0;
  left: StatEntry = null;
  right: StatEntry = null;
  lenlexeme: number = 0;
  lexeme: Ptr = null;
  $copy(s: any): void { this.ndoc = s.ndoc; this.nentry = s.nentry; this.left = s.left; this.right = s.right; this.lenlexeme = s.lenlexeme; }
  $clear(): void { this.ndoc = 0; this.nentry = 0; this.left = null; this.right = null; this.lenlexeme = 0; }
  static at(p: StatEntry, i: number): StatEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["ndoc", 0, "u32", 0], ["nentry", 4, "u32", 0], ["left", 8, "ptr", 0], ["right", 16, "ptr", 0], ["lenlexeme", 24, "u32", 0], ["lexeme", 28, "mem[]", -1]];
}

export class TSVectorStat extends Struct {
  weight: number = 0;
  maxdepth: number = 0;
  stack: Arr<StatEntry> = null;
  stackpos: number = 0;
  root: StatEntry = null;
  $copy(s: any): void { this.weight = s.weight; this.maxdepth = s.maxdepth; this.stack = s.stack; this.stackpos = s.stackpos; this.root = s.root; }
  $clear(): void { this.weight = 0; this.maxdepth = 0; this.stack = null; this.stackpos = 0; this.root = null; }
  static at(p: TSVectorStat, i: number): TSVectorStat { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["weight", 0, "i32", 0], ["maxdepth", 4, "u32", 0], ["stack", 8, "ptr", 0], ["stackpos", 16, "u32", 0], ["root", 24, "ptr", 0]];
}

/** For error reports. */
const $c = 'tsvector_op.c';

// zero indicates that we were already here
// while walking through the tree

/** Order: haspos, len, word, for all positions (pos, weight) */
export function silly_cmp_tsvector(a: TSVectorData, b: TSVectorData): number {
  if (VARSIZE(a) < VARSIZE(b)) {
    return -1;
  } else if (VARSIZE(a) > VARSIZE(b)) {
    return 1;
  } else if (a.size < b.size) {
    return -1;
  } else if (a.size > b.size) {
    return 1;
  } else {
    let aptr: WordEntry = a.entries;
    let bptr: WordEntry = b.entries;
    let i: number = 0;
    let res: number = 0;
    for (i = 0; i < a.size; i++) {
      if ((aptr.haspos | 0) !== (bptr.haspos | 0)) {
        return (aptr.haspos | 0) > (bptr.haspos | 0) ? -1 : 1;
      } else if ((res = tsCompareString(WordEntry.at(a.entries, a.size).$add(aptr.pos | 0), aptr.len | 0, WordEntry.at(b.entries, b.size).$add(bptr.pos | 0), bptr.len | 0, false)) !== 0) {
        return res;
      } else if (aptr.haspos) {
        let ap$: Arr<WordEntryPos> = WordEntryPosVector.from(WordEntry.at(a.entries, a.size), alignDown((aptr.pos | 0) + (aptr.len | 0) + 1, 2)).pos, ap = 0;
        let bp$: Arr<WordEntryPos> = WordEntryPosVector.from(WordEntry.at(b.entries, b.size), alignDown((bptr.pos | 0) + (bptr.len | 0) + 1, 2)).pos, bp = 0;
        let j: number = 0;
        if ((aptr.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(a.entries, a.size), alignDown((aptr.pos | 0) + (aptr.len | 0) + 1, 2)).npos : 0) !== (bptr.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(b.entries, b.size), alignDown((bptr.pos | 0) + (bptr.len | 0) + 1, 2)).npos : 0)) {
          return (aptr.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(a.entries, a.size), alignDown((aptr.pos | 0) + (aptr.len | 0) + 1, 2)).npos : 0) > (bptr.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(b.entries, b.size), alignDown((bptr.pos | 0) + (bptr.len | 0) + 1, 2)).npos : 0) ? -1 : 1;
        }
        for (j = 0; j < (aptr.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(a.entries, a.size), alignDown((aptr.pos | 0) + (aptr.len | 0) + 1, 2)).npos : 0); j++) {
          if ((ap$[ap] & 0x3fff) !== (bp$[bp] & 0x3fff)) {
            return (ap$[ap] & 0x3fff) > (bp$[bp] & 0x3fff) ? -1 : 1;
          } else if (ap$[ap] >> 14 !== bp$[bp] >> 14) {
            return ap$[ap] >> 14 > bp$[bp] >> 14 ? -1 : 1;
          }
          ap++, bp++;
        }
      }
      aptr = WordEntry.at(aptr, 1);
      bptr = WordEntry.at(bptr, 1);
    }
  }
  return 0;
}

/**
 * \
 * keep compiler quiet - no extra ;
 */
export function tsvector_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const b: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  const res: number = silly_cmp_tsvector(a, b);
  if (!samePtr(a, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res < 0);
}

export function tsvector_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const b: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  const res: number = silly_cmp_tsvector(a, b);
  if (!samePtr(a, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res <= 0);
}

export function tsvector_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const b: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  const res: number = silly_cmp_tsvector(a, b);
  if (!samePtr(a, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res === 0);
}

export function tsvector_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const b: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  const res: number = silly_cmp_tsvector(a, b);
  if (!samePtr(a, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res >= 0);
}

export function tsvector_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const b: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  const res: number = silly_cmp_tsvector(a, b);
  if (!samePtr(a, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res > 0);
}

export function tsvector_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const b: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  const res: number = silly_cmp_tsvector(a, b);
  if (!samePtr(a, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res !== 0);
}

export function tsvector_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const b: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  const res: number = silly_cmp_tsvector(a, b);
  if (!samePtr(a, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return Int32GetDatum(res + 0);
}

export function tsvector_strip(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const in_: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  let out: TSVectorData = null;
  let i: number = 0;
  let len: number = 0;
  const arrin: WordEntry = in_.entries;
  let arrout: WordEntry = null;
  let cur$: Mem = null, cur = 0;
  // Output can't be bigger than input, so no need for overflow checks
  for (i = 0; i < in_.size; i++) {
    len += WordEntry.at(arrin, i).len | 0;
  }
  len = 8 /* entries */ + in_.size * WordEntry.$size + len | 0;
  out = TSVectorData.palloc(len);
  SET_VARSIZE(out, len);
  out.size = in_.size;
  arrout = out.entries;
  cur$ = memOf($tmp = WordEntry.at(out.entries, out.size)), cur = offOf($tmp);
  for (i = 0; i < in_.size; i++) {
    memcpy(ptrTo(cur$, cur), WordEntry.at(in_.entries, in_.size).$add(WordEntry.at(arrin, i).pos | 0), WordEntry.at(arrin, i).len);
    WordEntry.at(arrout, i).haspos = 0;
    WordEntry.at(arrout, i).len = WordEntry.at(arrin, i).len;
    WordEntry.at(arrout, i).pos = cur - WordEntry.at(out.entries, out.size).$o >>> 0;
    cur += WordEntry.at(arrout, i).len | 0;
  }
  if (!samePtr(in_, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(in_);
  }
  return out ?? 0;
}

export function tsvector_length(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const ret: number = in_.size;
  if (!samePtr(in_, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(in_);
  }
  return Int32GetDatum(ret);
}

export function parse_weight(cw: number): number {
  let w: number = 0;
  switch (cw) {
    case 65 /* 'A' */:
    case 97 /* 'a' */:
      w = 3;
      break;
    case 66 /* 'B' */:
    case 98 /* 'b' */:
      w = 2;
      break;
    case 67 /* 'C' */:
    case 99 /* 'c' */:
      w = 1;
      break;
    case 68 /* 'D' */:
    case 100 /* 'd' */:
      w = 0;
      break;
    default:
      // Avoid printing non-ASCII bytes, else we have encoding issues
      if (cw >= 32 /* ' ' */ && cw < 0x7f) {
        throw ereport(21, $c, 237, 'parse_weight')(errcode(50856066), errmsg("unrecognized weight: \"%c\"", cw));
      } else {
        // use \ooo format, like charout()
        throw ereport(21, $c, 241, 'parse_weight')(errcode(50856066), errmsg("unrecognized weight: \"\\%03o\"", cw & 0xff));
      }
  }
  return w;
}

export function tsvector_setweight(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const cw: number = DatumGetChar(fcinfo.args[1].value);
  let out: TSVectorData = null;
  let i: number = 0;
  let j: number = 0;
  let entry: WordEntry = null;
  let p$: Arr<WordEntryPos> = null, p = 0;
  const w: number = parse_weight(cw);
  out = TSVectorData.palloc(VARSIZE(in_));
  memcpy(out, in_, VARSIZE(in_));
  entry = out.entries;
  i = out.size;
  while (i--) {
    if ((j = entry.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(out.entries, out.size), alignDown((entry.pos | 0) + (entry.len | 0) + 1, 2)).npos : 0) !== 0) {
      p$ = WordEntryPosVector.from(WordEntry.at(out.entries, out.size), alignDown((entry.pos | 0) + (entry.len | 0) + 1, 2)).pos, p = 0;
      while (j--) {
        p$[p] = (w << 14 | p$[p] & 0x3fff) & 0xffff;
        p++;
      }
    }
    entry = WordEntry.at(entry, 1);
  }
  if (!samePtr(in_, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(in_);
  }
  return out ?? 0;
}

/**
 * setweight(tsin tsvector, char_weight "char", lexemes "text"[])
 *
 * Assign weight w to elements of tsin that are listed in lexemes.
 */
export function tsvector_setweight_by_filter(fcinfo: FunctionCallInfoBaseData): Datum {
  const tsin: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const char_weight: number = DatumGetChar(fcinfo.args[1].value);
  const lexemes: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[2].value)));
  let tsout: TSVectorData = null;
  let i: number = 0;
  let j: number = 0;
  const nlexemes = [0];
  let weight: number = 0;
  let entry: WordEntry = null;
  const dlexemes = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  weight = parse_weight(char_weight);
  tsout = TSVectorData.palloc(VARSIZE(tsin));
  memcpy(tsout, tsin, VARSIZE(tsin));
  entry = tsout.entries;
  deconstruct_array_builtin(lexemes, TEXTOID, dlexemes, nulls, nlexemes);
  // Assuming that lexemes array is significantly shorter than tsvector we
  // can iterate through lexemes performing binary search of each lexeme
  // from lexemes in tsvector.
  for (i = 0; i < nlexemes[0]; i++) {
    let lex: Ptr = null;
    let lex_len: number = 0;
    let lex_pos: number = 0;
    // Ignore null array elements, they surely don't match
    if (nulls[0][i]) {
      continue;
    }
    lex = VARDATA(DatumGetPointer(dlexemes[0][i]));
    lex_len = VARSIZE(DatumGetPointer(dlexemes[0][i])) - VARHDRSZ | 0;
    lex_pos = tsvector_bsearch(tsout, lex, lex_len);
    if (lex_pos >= 0 && (j = WordEntry.at(entry, lex_pos).haspos | 0 ? WordEntryPosVector.from(WordEntry.at(tsout.entries, tsout.size), alignDown((WordEntry.at(entry, lex_pos).pos | 0) + (WordEntry.at(entry, lex_pos).len | 0) + 1, 2)).npos : 0) !== 0) {
      let p$: Arr<WordEntryPos> = WordEntryPosVector.from(WordEntry.at(tsout.entries, tsout.size), alignDown((WordEntry.at(entry, lex_pos).pos | 0) + (WordEntry.at(entry, lex_pos).len | 0) + 1, 2)).pos, p = 0;
      while (j--) {
        p$[p] = (weight << 14 | p$[p] & 0x3fff) & 0xffff;
        p++;
      }
    }
  }
  if (!samePtr(tsin, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(tsin);
  }
  if (!samePtr(lexemes, ArrayType.of(DatumGetPointer(fcinfo.args[2].value)))) {
    pfree(lexemes);
  }
  return tsout ?? 0;
}

/**
 * Add positions from src to dest after offsetting them by maxpos.
 * Return the number added (might be less than expected due to overflow)
 */
export function add_pos(src: TSVectorData, srcptr: WordEntry, dest: TSVectorData, destptr: WordEntry, maxpos: number): number {
  const clen: Arr<number> = refAt(WordEntryPosVector.from(WordEntry.at(dest.entries, dest.size), alignDown((destptr.pos | 0) + (destptr.len | 0) + 1, 2)), 0, "u16");
  let i: number = 0;
  const slen: number = (srcptr.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(src.entries, src.size), alignDown((srcptr.pos | 0) + (srcptr.len | 0) + 1, 2)).npos : 0) & 0xffff;
  let startlen: number = 0;
  const spos: Arr<WordEntryPos> = WordEntryPosVector.from(WordEntry.at(src.entries, src.size), alignDown((srcptr.pos | 0) + (srcptr.len | 0) + 1, 2)).pos;
  const dpos: Arr<WordEntryPos> = WordEntryPosVector.from(WordEntry.at(dest.entries, dest.size), alignDown((destptr.pos | 0) + (destptr.len | 0) + 1, 2)).pos;
  if (destptr.haspos === 0) {
    clen[0] = 0;
  }
  startlen = clen[0];
  for (i = 0; i < slen && clen[0] < MAXNUMPOS && (clen[0] === 0 || (dpos[clen[0] - 1] & 0x3fff) !== MAXENTRYPOS - 1); i++) {
    dpos[clen[0]] = (spos[i] >> 14 << 14 | dpos[clen[0]] & 0x3fff) & 0xffff;
    dpos[clen[0]] = (dpos[clen[0]] & 0xc000 | ((spos[i] & 0x3fff) + maxpos >= 16384 ? 16383 : (spos[i] & 0x3fff) + maxpos) & 0x3fff) & 0xffff;
    clen[0] = clen[0] + 1;
  }
  if (clen[0] !== startlen) {
    destptr.haspos = 1;
  }
  return clen[0] - startlen;
}

/**
 * Perform binary search of given lexeme in TSVector.
 * Returns lexeme position in TSVector's entry array or -1 if lexeme wasn't
 * found.
 */
export function tsvector_bsearch(tsv: TSVectorData, lexeme: Ptr, lexeme_len: number): number {
  const arrin: WordEntry = tsv.entries;
  let StopLow: number = 0;
  let StopHigh: number = tsv.size;
  let StopMiddle: number = 0;
  let cmp: number = 0;
  while (StopLow < StopHigh) {
    StopMiddle = Math.trunc((StopLow + StopHigh) / 2);
    cmp = tsCompareString(lexeme, lexeme_len, WordEntry.at(tsv.entries, tsv.size).$add(WordEntry.at(arrin, StopMiddle).pos | 0), WordEntry.at(arrin, StopMiddle).len | 0, false);
    if (cmp < 0) {
      StopHigh = StopMiddle;
    } else if (cmp > 0) {
      StopLow = StopMiddle + 1;
    } else {
      // found it
      return StopMiddle;
    }
  }
  return -1;
}

/** qsort comparator functions */
export function compare_int(va: any, vb: any): number {
  const a: number = asArr(va, "i32")[0];
  const b: number = asArr(vb, "i32")[0];
  return pg_cmp_s32(a, b);
}

export function compare_text_lexemes(va: any, vb: any): number {
  const a: Datum = va[0];
  const b: Datum = vb[0];
  const alex: Ptr = VARDATA_ANY(DatumGetPointer(a));
  const alex_len: number = VARSIZE_ANY_EXHDR(DatumGetPointer(a)) | 0;
  const blex: Ptr = VARDATA_ANY(DatumGetPointer(b));
  const blex_len: number = VARSIZE_ANY_EXHDR(DatumGetPointer(b)) | 0;
  return tsCompareString(alex, alex_len, blex, blex_len, false);
}

/**
 * Internal routine to delete lexemes from TSVector by array of offsets.
 *
 * int *indices_to_delete -- array of lexeme offsets to delete (modified here!)
 * int indices_count -- size of that array
 *
 * Returns new TSVector without given lexemes along with their positions
 * and weights.
 */
export function tsvector_delete_by_indices(tsv: TSVectorData, indices_to_delete: Arr<number>, indices_count: number): TSVectorData {
  let tsout: TSVectorData = null;
  const arrin: WordEntry = tsv.entries;
  let arrout: WordEntry = null;
  const data: Ptr = WordEntry.at(tsv.entries, tsv.size);
  let dataout: Ptr = null;
  let i: number = 0;
  let j: number = 0;
  let k: number = 0;
  let curoff: number = 0;
  // index in arrin
  // index in arrout
  // index in indices_to_delete
  // index in dataout area
  // Sort the filter array to simplify membership checks below.  Also, get
  // rid of any duplicate entries, so that we can assume that indices_count
  // is exactly equal to the number of lexemes that will be removed.
  if (indices_count > 1) {
    pg_qsort(typed(indices_to_delete, "i32"), indices_count, 4, compare_int);
    indices_count = qunique(typed(indices_to_delete, "i32"), indices_count, 4, compare_int) | 0;
  }
  // Here we overestimate tsout size, since we don't know how much space is
  // used by the deleted lexeme(s).  We will set exact size below.
  //
  // Counterintuitively, the output could be larger than the input: we emit
  // lexeme data in an order possibly different from what is in the input,
  // and hence it could require different/more padding before position data.
  // As in tsvector_concat(), allow for one pad byte per output entry.
  //
  // Since the MAXSTRPOS limit constrains the input to be considerably less
  // than MaxAllocSize, we don't need to worry about integer overflow here,
  // nor in the data-copying steps below.  We do need to enforce that the
  // result meets the MAXSTRPOS limit, but we check that once at the end.
  tsout = TSVectorData.palloc(VARSIZE(tsv) + tsv.size - indices_count);
  // This count must be correct because STRPTR(tsout) relies on it.
  tsout.size = tsv.size - indices_count;
  // Copy tsv to tsout, skipping lexemes listed in indices_to_delete.
  arrout = tsout.entries;
  dataout = WordEntry.at(tsout.entries, tsout.size);
  curoff = 0;
  for (i = j = k = 0; i < tsv.size; i++) {
    // If current i is present in indices_to_delete, skip this lexeme.
    // Since indices_to_delete is already sorted, we only need to check
    // the current (k'th) entry.
    if (k < indices_count && i === indices_to_delete[k]) {
      k++;
      continue;
    }
    // Copy lexeme and its positions and weights
    memcpy(dataout.$add(curoff), data.$add(WordEntry.at(arrin, i).pos | 0), WordEntry.at(arrin, i).len);
    WordEntry.at(arrout, j).haspos = WordEntry.at(arrin, i).haspos;
    WordEntry.at(arrout, j).len = WordEntry.at(arrin, i).len;
    WordEntry.at(arrout, j).pos = curoff >>> 0;
    curoff += WordEntry.at(arrin, i).len | 0;
    if (WordEntry.at(arrin, i).haspos) {
      const len: number = (WordEntry.at(arrin, i).haspos | 0 ? WordEntryPosVector.from(WordEntry.at(tsv.entries, tsv.size), alignDown((WordEntry.at(arrin, i).pos | 0) + (WordEntry.at(arrin, i).len | 0) + 1, 2)).npos : 0) * 2 + 2 | 0;
      curoff = alignDown(curoff + 1, 2) | 0;
      memcpy(dataout.$add(curoff), WordEntry.at(tsv.entries, tsv.size).$add(alignDown((WordEntry.at(arrin, i).pos | 0) + (WordEntry.at(arrin, i).len | 0) + 1, 2)), len);
      curoff += len;
    }
    j++;
  }
  // k should now be exactly equal to indices_count. If it isn't then the
  // caller provided us with indices outside of [0, tsv->size) range and
  // estimation of tsout's size is wrong.
  // Instead of checking each offset individually, we check for overflow of
  // pos fields once at the end.
  if (curoff > MAXSTRPOS) {
    throw ereport(21, $c, 556, 'tsvector_delete_by_indices')(errcode(261), errmsg("string is too long for tsvector (%zu bytes, max %zu bytes)", curoff, 1048575));
  }
  SET_VARSIZE(tsout, 8 /* entries */ + tsout.size * WordEntry.$size + curoff);
  return tsout;
}

/**
 * Delete given lexeme from tsvector.
 * Implementation of user-level ts_delete(tsvector, text).
 */
export function tsvector_delete_str(fcinfo: FunctionCallInfoBaseData): Datum {
  const tsin: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  let tsout: TSVectorData = null;
  const tlexeme: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const lexeme: Ptr = VARDATA_ANY(tlexeme);
  const lexeme_len: number = VARSIZE_ANY_EXHDR(tlexeme) | 0;
  const skip_index = [0];
  if ((skip_index[0] = tsvector_bsearch(tsin, lexeme, lexeme_len)) === -1) {
    return tsin ?? 0;
  }
  tsout = tsvector_delete_by_indices(tsin, skip_index, 1);
  if (!samePtr(tsin, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(tsin);
  }
  if (!samePtr(tlexeme, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(tlexeme);
  }
  return tsout ?? 0;
}

/**
 * Delete given array of lexemes from tsvector.
 * Implementation of user-level ts_delete(tsvector, text[]).
 */
export function tsvector_delete_arr(fcinfo: FunctionCallInfoBaseData): Datum {
  const tsin: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  let tsout: TSVectorData = null;
  const lexemes: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  let i: number = 0;
  const nlex = [0];
  let skip_count: number = 0;
  let skip_indices: Arr<number> = null;
  const dlexemes = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  deconstruct_array_builtin(lexemes, TEXTOID, dlexemes, nulls, nlex);
  // In typical use case array of lexemes to delete is relatively small. So
  // here we optimize things for that scenario: iterate through lexarr
  // performing binary search of each lexeme from lexarr in tsvector.
  skip_indices = numbers(Int32Array, nlex[0]);
  for (i = skip_count = 0; i < nlex[0]; i++) {
    let lex: Ptr = null;
    let lex_len: number = 0;
    let lex_pos: number = 0;
    // Ignore null array elements, they surely don't match
    if (nulls[0][i]) {
      continue;
    }
    lex = VARDATA(DatumGetPointer(dlexemes[0][i]));
    lex_len = VARSIZE(DatumGetPointer(dlexemes[0][i])) - VARHDRSZ | 0;
    lex_pos = tsvector_bsearch(tsin, lex, lex_len);
    if (lex_pos >= 0) {
      skip_indices[skip_count++] = lex_pos;
    }
  }
  tsout = tsvector_delete_by_indices(tsin, skip_indices, skip_count);
  pfree(typed(skip_indices, "i32"));
  if (!samePtr(tsin, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(tsin);
  }
  if (!samePtr(lexemes, ArrayType.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(lexemes);
  }
  return tsout ?? 0;
}

/**
 * Expand tsvector as table with following columns:
 *    lexeme: lexeme text
 *    positions: integer array of lexeme positions
 *    weights: char array of weights corresponding to positions
 */
export function tsvector_unnest(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let tsin: TSVectorData = null;
  if (fcinfo.flinfo.fn_extra === null) {
    let oldcontext: MemoryContextData = null;
    const tupdesc = [null] as Arr<TupleDescData>;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    tupdesc[0] = CreateTemplateTupleDesc(3);
    TupleDescInitEntry(tupdesc[0], 1, $("lexeme"), TEXTOID, -1, 0);
    TupleDescInitEntry(tupdesc[0], 2, $("positions"), INT2ARRAYOID, -1, 0);
    TupleDescInitEntry(tupdesc[0], 3, $("weights"), TEXTARRAYOID, -1, 0);
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 669, 'tsvector_unnest')("return type must be a row type");
    }
    TupleDescFinalize(tupdesc[0]);
    funcctx.tuple_desc = tupdesc[0];
    funcctx.user_fctx = DatumGetTSVectorCopy(fcinfo.args[0].value);
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  tsin = TSVectorData.of(funcctx.user_fctx);
  if (funcctx.call_cntr < BigInt.asUintN(64, BigInt(tsin.size))) {
    const arrin: WordEntry = tsin.entries;
    const data: Ptr = WordEntry.at(tsin.entries, tsin.size);
    let tuple: HeapTupleData = null;
    let j: number = 0;
    const i: number = Number(BigInt.asIntN(32, funcctx.call_cntr));
    const values = newArray<Datum>(3, 0);
    values[0] = cstring_to_text_with_len(data.$add(WordEntry.at(arrin, i).pos | 0), WordEntry.at(arrin, i).len | 0) ?? 0;
    const nulls = [false, false, false];
    if (WordEntry.at(arrin, i).haspos) {
      let posv: WordEntryPosVector = null;
      let positions: Arr<Datum> = null;
      let weights: Arr<Datum> = null;
      const weight = byteBox(0);
      // Internally tsvector stores position and weight in the same
      // uint16 (2 bits for weight, 14 for position). Here we extract
      // that in two separate arrays.
      posv = WordEntryPosVector.from(WordEntry.at(tsin.entries, tsin.size), alignDown((WordEntry.at(arrin, i).pos | 0) + (WordEntry.at(arrin, i).len | 0) + 1, 2));
      positions = newArray<Datum>(posv.npos, 0);
      weights = newArray<Datum>(posv.npos, 0);
      for (j = 0; j < posv.npos; j++) {
        positions[j] = Int16GetDatum(toInt16(posv.pos$at(j) & 0x3fff));
        weight.$m.i8[weight.$o] = toInt8(68 /* 'D' */ - (posv.pos$at(j) >> 14));
        weights[j] = cstring_to_text_with_len(weight, 1) ?? 0;
      }
      values[1] = construct_array_builtin(positions, posv.npos, 21) ?? 0;
      values[2] = construct_array_builtin(weights, posv.npos, 25) ?? 0;
    } else {
      nulls[1] = nulls[2] = true;
    }
    tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return HeapTupleGetDatum(tuple);
    }
  } else {
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, funcctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
}

/** Convert tsvector to array of lexemes. */
export function tsvector_to_array(fcinfo: FunctionCallInfoBaseData): Datum {
  const tsin: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const arrin: WordEntry = tsin.entries;
  let elements: Arr<Datum> = null;
  let i: number = 0;
  let array: ArrayType = null;
  elements = newArray<Datum>(tsin.size, 0);
  for (i = 0; i < tsin.size; i++) {
    elements[i] = cstring_to_text_with_len(WordEntry.at(tsin.entries, tsin.size).$add(WordEntry.at(arrin, i).pos | 0), WordEntry.at(arrin, i).len | 0) ?? 0;
  }
  array = construct_array_builtin(elements, tsin.size, TEXTOID);
  pfree(elements);
  if (!samePtr(tsin, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(tsin);
  }
  return array ?? 0;
}

/** Build tsvector from array of lexemes. */
export function array_to_tsvector(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const v: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let tsout: TSVectorData = null;
  const dlexemes = [null] as Arr<Arr<Datum>>;
  let arrout: WordEntry = null;
  const nulls = [null] as Arr<Arr<boolean>>;
  const nitems = [0];
  let i: number = 0;
  let tslen: number = 0;
  let datalen: number = 0;
  let cur$: Mem = null, cur = 0;
  deconstruct_array_builtin(v, TEXTOID, dlexemes, nulls, nitems);
  // Reject nulls and zero-length or over-length strings (maybe we should
  // just ignore them, instead?)
  for (i = 0; i < nitems[0]; i++) {
    let toklen: number = 0;
    if (nulls[0][i]) {
      throw ereport(21, $c, 788, 'array_to_tsvector')(errcode(67108994), errmsg("lexeme array may not contain nulls"));
    }
    toklen = VARSIZE(DatumGetPointer(dlexemes[0][i])) - VARHDRSZ | 0;
    if (toklen === 0) {
      throw ereport(21, $c, 794, 'array_to_tsvector')(errcode(369098882), errmsg("lexeme array may not contain empty strings"));
    }
    if (toklen > MAXSTRLEN) {
      throw ereport(21, $c, 798, 'array_to_tsvector')(errcode(261), errmsg("word is too long (%d bytes, max %d bytes)", toklen, 2047));
    }
  }
  // Sort and de-dup, because this is required for a valid tsvector.
  if (nitems[0] > 1) {
    pg_qsort(dlexemes[0], nitems[0], 8, compare_text_lexemes);
    nitems[0] = qunique(dlexemes[0], nitems[0], 8, compare_text_lexemes) | 0;
  }
  // Calculate space needed for surviving lexemes.
  for (i = 0; i < nitems[0]; i++) {
    datalen = datalen + (VARSIZE(DatumGetPointer(dlexemes[0][i])) - VARHDRSZ) | 0;
  }
  if (datalen > MAXSTRPOS) {
    throw ereport(21, $c, 817, 'array_to_tsvector')(errcode(261), errmsg("string is too long for tsvector (%zu bytes, max %zu bytes)", datalen, 1048575));
  }
  tslen = 8 /* entries */ + nitems[0] * WordEntry.$size + datalen | 0;
  // Allocate and fill tsvector.
  tsout = TSVectorData.palloc(tslen);
  SET_VARSIZE(tsout, tslen);
  tsout.size = nitems[0];
  arrout = tsout.entries;
  cur$ = memOf($tmp = WordEntry.at(tsout.entries, tsout.size)), cur = offOf($tmp);
  for (i = 0; i < nitems[0]; i++) {
    const lex: Ptr = VARDATA(DatumGetPointer(dlexemes[0][i]));
    const lex_len: number = VARSIZE(DatumGetPointer(dlexemes[0][i])) - VARHDRSZ | 0;
    memcpy(ptrTo(cur$, cur), lex, lex_len);
    WordEntry.at(arrout, i).haspos = 0;
    WordEntry.at(arrout, i).len = lex_len >>> 0;
    WordEntry.at(arrout, i).pos = cur - WordEntry.at(tsout.entries, tsout.size).$o >>> 0;
    cur += lex_len;
  }
  if (!samePtr(v, ArrayType.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(v);
  }
  return tsout ?? 0;
}

/** ts_filter(): keep only lexemes with given weights in tsvector. */
export function tsvector_filter(fcinfo: FunctionCallInfoBaseData): Datum {
  const tsin: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  let tsout: TSVectorData = null;
  const weights: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const arrin: WordEntry = tsin.entries;
  let arrout: WordEntry = null;
  const datain: Ptr = WordEntry.at(tsin.entries, tsin.size);
  let dataout: Ptr = null;
  const dweights = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  const nweights = [0];
  let i: number = 0;
  let j: number = 0;
  let cur_pos: number = 0;
  let mask: number = 0;
  deconstruct_array_builtin(weights, CHAROID, dweights, nulls, nweights);
  for (i = 0; i < nweights[0]; i++) {
    let char_weight: number = 0;
    if (nulls[0][i]) {
      throw ereport(21, $c, 874, 'tsvector_filter')(errcode(67108994), errmsg("weight array may not contain nulls"));
    }
    char_weight = DatumGetChar(dweights[0][i]);
    mask |= 1 << parse_weight(char_weight);
  }
  // The output tsvector might be smaller than the input, but it can't be
  // bigger, so VARSIZE(tsin) is surely enough space.  Also, we don't need
  // to worry about overflows below.
  tsout = TSVectorData.palloc(VARSIZE(tsin));
  tsout.size = tsin.size;
  arrout = tsout.entries;
  // worst-case location of output's lexemes; we may need to adjust below
  dataout = WordEntry.at(tsout.entries, tsout.size);
  for (i = j = 0; i < tsin.size; i++) {
    let posvin: WordEntryPosVector = null;
    let posvout: WordEntryPosVector = null;
    let npos: number = 0;
    let k: number = 0;
    if (WordEntry.at(arrin, i).haspos === 0) {
      continue;
    }
    posvin = WordEntryPosVector.from(WordEntry.at(tsin.entries, tsin.size), alignDown((WordEntry.at(arrin, i).pos | 0) + (WordEntry.at(arrin, i).len | 0) + 1, 2));
    posvout = WordEntryPosVector.from(dataout, alignDown(cur_pos + (WordEntry.at(arrin, i).len | 0) + 1, 2));
    for (k = 0; k < posvin.npos; k++) {
      if (mask & 1 << (posvin.pos$at(k) >> 14)) {
        posvout.pos$put(npos++, posvin.pos$at(k));
      }
    }
    // if no satisfactory positions found, skip lexeme
    if (npos === 0) {
      continue;
    }
    WordEntry.at(arrout, j).haspos = 1;
    WordEntry.at(arrout, j).len = WordEntry.at(arrin, i).len;
    WordEntry.at(arrout, j).pos = cur_pos >>> 0;
    memcpy(dataout.$add(cur_pos), datain.$add(WordEntry.at(arrin, i).pos | 0), WordEntry.at(arrin, i).len);
    posvout.npos = npos & 0xffff;
    cur_pos = cur_pos + alignDown(WordEntry.at(arrin, i).len + 1, 2) | 0;
    cur_pos = cur_pos + ((WordEntry.at(arrout, j).haspos | 0 ? WordEntryPosVector.from(WordEntry.at(tsout.entries, tsout.size), alignDown((WordEntry.at(arrout, j).pos | 0) + (WordEntry.at(arrout, j).len | 0) + 1, 2)).npos : 0) * 2 + 2) | 0;
    j++;
  }
  tsout.size = j;
  if (!samePtr(dataout, WordEntry.at(tsout.entries, tsout.size))) {
    memmove(WordEntry.at(tsout.entries, tsout.size), dataout, cur_pos);
  }
  SET_VARSIZE(tsout, 8 /* entries */ + tsout.size * WordEntry.$size + cur_pos);
  if (!samePtr(tsin, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(tsin);
  }
  return tsout ?? 0;
}

export function tsvector_concat(fcinfo: FunctionCallInfoBaseData): Datum {
  const in1: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const in2: TSVectorData = DatumGetTSVector(fcinfo.args[1].value);
  let out: TSVectorData = null;
  let ptr: WordEntry = null;
  let ptr1: WordEntry = null;
  let ptr2: WordEntry = null;
  let p$: Arr<WordEntryPos> = null, p = 0;
  let maxpos: number = 0;
  let i: number = 0;
  let j: number = 0;
  let i1: number = 0;
  let i2: number = 0;
  let dataoff: number = 0;
  let output_bytes: number = 0;
  let output_size: number = 0;
  let data: Ptr = null;
  let data1: Ptr = null;
  let data2: Ptr = null;
  // Get max position in in1; we'll need this to offset in2's positions
  ptr = in1.entries;
  i = in1.size;
  while (i--) {
    if ((j = ptr.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(in1.entries, in1.size), alignDown((ptr.pos | 0) + (ptr.len | 0) + 1, 2)).npos : 0) !== 0) {
      p$ = WordEntryPosVector.from(WordEntry.at(in1.entries, in1.size), alignDown((ptr.pos | 0) + (ptr.len | 0) + 1, 2)).pos, p = 0;
      while (j--) {
        if ((p$[p] & 0x3fff) > maxpos) {
          maxpos = p$[p] & 0x3fff;
        }
        p++;
      }
    }
    ptr = WordEntry.at(ptr, 1);
  }
  ptr1 = in1.entries;
  ptr2 = in2.entries;
  data1 = WordEntry.at(in1.entries, in1.size);
  data2 = WordEntry.at(in2.entries, in2.size);
  i1 = in1.size;
  i2 = in2.size;
  // Conservative estimate of space needed.  We might need all the data in
  // both inputs, and conceivably add a pad byte before position data for
  // each item where there was none before.
  //
  // Note: since the MAXSTRPOS limit constrains each input tsvector to be
  // considerably less than MaxAllocSize, we don't need to worry about
  // integer overflow here, nor in the data-copying steps below.  We do need
  // to enforce that the result meets the MAXSTRPOS limit, but we check that
  // once at the end.
  output_bytes = VARSIZE(in1) + VARSIZE(in2) + i1 + i2 | 0;
  out = TSVectorData.palloc(output_bytes);
  SET_VARSIZE(out, output_bytes);
  // We must make out->size valid so that STRPTR(out) is sensible.  We'll
  // collapse out any unused space at the end.
  out.size = in1.size + in2.size;
  ptr = out.entries;
  data = WordEntry.at(out.entries, out.size);
  dataoff = 0;
  while (i1 !== 0 && i2 !== 0) {
    const cmp: number = tsCompareString(data1.$add(ptr1.pos | 0), ptr1.len | 0, data2.$add(ptr2.pos | 0), ptr2.len | 0, false);
    if (cmp < 0) {
      // in1 first
      ptr.haspos = ptr1.haspos;
      ptr.len = ptr1.len;
      memcpy(data.$add(dataoff), data1.$add(ptr1.pos | 0), ptr1.len);
      ptr.pos = dataoff >>> 0;
      dataoff += ptr1.len | 0;
      if (ptr.haspos) {
        dataoff = alignDown(dataoff + 1, 2) | 0;
        memcpy(data.$add(dataoff), WordEntryPosVector.from(WordEntry.at(in1.entries, in1.size), alignDown((ptr1.pos | 0) + (ptr1.len | 0) + 1, 2)), (ptr1.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(in1.entries, in1.size), alignDown((ptr1.pos | 0) + (ptr1.len | 0) + 1, 2)).npos : 0) * 2 + 2);
        dataoff = dataoff + ((ptr1.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(in1.entries, in1.size), alignDown((ptr1.pos | 0) + (ptr1.len | 0) + 1, 2)).npos : 0) * 2 + 2) | 0;
      }
      ptr = WordEntry.at(ptr, 1);
      ptr1 = WordEntry.at(ptr1, 1);
      i1--;
    } else if (cmp > 0) {
      // in2 first
      ptr.haspos = ptr2.haspos;
      ptr.len = ptr2.len;
      memcpy(data.$add(dataoff), data2.$add(ptr2.pos | 0), ptr2.len);
      ptr.pos = dataoff >>> 0;
      dataoff += ptr2.len | 0;
      if (ptr.haspos) {
        const addlen: number = add_pos(in2, ptr2, out, ptr, maxpos);
        if (addlen === 0) {
          ptr.haspos = 0;
        } else {
          dataoff = alignDown(dataoff + 1, 2) | 0;
          dataoff = dataoff + (addlen * 2 + 2) | 0;
        }
      }
      ptr = WordEntry.at(ptr, 1);
      ptr2 = WordEntry.at(ptr2, 1);
      i2--;
    } else {
      ptr.haspos = (ptr1.haspos | 0 | ptr2.haspos | 0) >>> 0;
      ptr.len = ptr1.len;
      memcpy(data.$add(dataoff), data1.$add(ptr1.pos | 0), ptr1.len);
      ptr.pos = dataoff >>> 0;
      dataoff += ptr1.len | 0;
      if (ptr.haspos) {
        if (ptr1.haspos) {
          dataoff = alignDown(dataoff + 1, 2) | 0;
          memcpy(data.$add(dataoff), WordEntryPosVector.from(WordEntry.at(in1.entries, in1.size), alignDown((ptr1.pos | 0) + (ptr1.len | 0) + 1, 2)), (ptr1.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(in1.entries, in1.size), alignDown((ptr1.pos | 0) + (ptr1.len | 0) + 1, 2)).npos : 0) * 2 + 2);
          dataoff = dataoff + ((ptr1.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(in1.entries, in1.size), alignDown((ptr1.pos | 0) + (ptr1.len | 0) + 1, 2)).npos : 0) * 2 + 2) | 0;
          if (ptr2.haspos) {
            dataoff = dataoff + add_pos(in2, ptr2, out, ptr, maxpos) * 2 | 0;
          }
        } else {
          // must have ptr2->haspos
          const addlen: number = add_pos(in2, ptr2, out, ptr, maxpos);
          if (addlen === 0) {
            ptr.haspos = 0;
          } else {
            dataoff = alignDown(dataoff + 1, 2) | 0;
            dataoff = dataoff + (addlen * 2 + 2) | 0;
          }
        }
      }
      ptr = WordEntry.at(ptr, 1);
      ptr1 = WordEntry.at(ptr1, 1);
      ptr2 = WordEntry.at(ptr2, 1);
      i1--;
      i2--;
    }
  }
  while (i1) {
    ptr.haspos = ptr1.haspos;
    ptr.len = ptr1.len;
    memcpy(data.$add(dataoff), data1.$add(ptr1.pos | 0), ptr1.len);
    ptr.pos = dataoff >>> 0;
    dataoff += ptr1.len | 0;
    if (ptr.haspos) {
      dataoff = alignDown(dataoff + 1, 2) | 0;
      memcpy(data.$add(dataoff), WordEntryPosVector.from(WordEntry.at(in1.entries, in1.size), alignDown((ptr1.pos | 0) + (ptr1.len | 0) + 1, 2)), (ptr1.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(in1.entries, in1.size), alignDown((ptr1.pos | 0) + (ptr1.len | 0) + 1, 2)).npos : 0) * 2 + 2);
      dataoff = dataoff + ((ptr1.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(in1.entries, in1.size), alignDown((ptr1.pos | 0) + (ptr1.len | 0) + 1, 2)).npos : 0) * 2 + 2) | 0;
    }
    ptr = WordEntry.at(ptr, 1);
    ptr1 = WordEntry.at(ptr1, 1);
    i1--;
  }
  while (i2) {
    ptr.haspos = ptr2.haspos;
    ptr.len = ptr2.len;
    memcpy(data.$add(dataoff), data2.$add(ptr2.pos | 0), ptr2.len);
    ptr.pos = dataoff >>> 0;
    dataoff += ptr2.len | 0;
    if (ptr.haspos) {
      const addlen: number = add_pos(in2, ptr2, out, ptr, maxpos);
      if (addlen === 0) {
        ptr.haspos = 0;
      } else {
        dataoff = alignDown(dataoff + 1, 2) | 0;
        dataoff = dataoff + (addlen * 2 + 2) | 0;
      }
    }
    ptr = WordEntry.at(ptr, 1);
    ptr2 = WordEntry.at(ptr2, 1);
    i2--;
  }
  // Instead of checking each offset individually, we check for overflow of
  // pos fields once at the end.
  if (dataoff > MAXSTRPOS) {
    throw ereport(21, $c, 1145, 'tsvector_concat')(errcode(261), errmsg("string is too long for tsvector (%zu bytes, max %zu bytes)", dataoff, 1048575));
  }
  // Adjust sizes (asserting that we didn't overrun the original estimates)
  // and collapse out any unused array entries.
  output_size = (ptr.$o - out.entries.$o) / 4 | 0;
  out.size = output_size;
  if (!samePtr(data, WordEntry.at(out.entries, out.size))) {
    memmove(WordEntry.at(out.entries, out.size), data, dataoff);
  }
  output_bytes = 8 /* entries */ + out.size * WordEntry.$size + dataoff | 0;
  SET_VARSIZE(out, output_bytes);
  if (!samePtr(in1, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(in1);
  }
  if (!samePtr(in2, TSVectorData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(in2);
  }
  return out ?? 0;
}

/**
 * Compare two strings by tsvector rules.
 *
 * if prefix = true then it returns zero value iff b has prefix a
 */
export function tsCompareString(a: Ptr, lena: number, b: Ptr, lenb: number, prefix: boolean): number {
  let cmp: number = 0;
  if (lena === 0) {
    if (prefix) {
      cmp = 0; // empty string is prefix of anything
    } else {
      cmp = lenb > 0 ? -1 : 0;
    }
  } else if (lenb === 0) {
    cmp = lena > 0 ? 1 : 0;
  } else {
    cmp = memcmp(a, b, lena >>> 0 < lenb >>> 0 ? lena >>> 0 : lenb >>> 0);
    if (prefix) {
      if (cmp === 0 && lena > lenb) {
        cmp = 1; // a is longer, so not a prefix of b
      }
    } else if (cmp === 0 && lena !== lenb) {
      cmp = lena < lenb ? -1 : 1;
    }
  }
  return cmp;
}

/** Check weight info or/and fill 'data' with the required positions */
export function checkclass_str(chkval: CHKVAL, entry: WordEntry, val: QueryOperand, data: ExecPhraseData): TSTernaryValue {
  let result: TSTernaryValue = TS_NO;
  if (entry.haspos) {
    let posvec: WordEntryPosVector = null;
    // We can't use the _POSVECPTR macro here because the pointer to the
    // tsvector's lexeme storage is already contained in chkval->values.
    posvec = WordEntryPosVector.from(chkval.values, alignDown((entry.pos | 0) + (entry.len | 0) + 1, 2));
    if (val.weight !== 0 && data !== null) {
      let posvec_iter$: Arr<WordEntryPos> = posvec.pos, posvec_iter = 0;
      let dptr$: Arr<WordEntryPos> = null, dptr = 0;
      // Filter position information by weights
      dptr$ = data.pos = numbers(Uint16Array, posvec.npos), dptr = 0;
      data.allocated = true;
      // Is there a position with a matching weight?
      while (arrDiff(posvec_iter$, posvec_iter, subArr(posvec.pos, posvec.npos), 0) < 0) {
        // If true, append this position to the data->pos
        if (val.weight & 1 << (posvec_iter$[posvec_iter] >> 14)) {
          dptr$[dptr] = (posvec_iter$[posvec_iter] & 0x3fff) & 0xffff;
          dptr++;
        }
        posvec_iter++;
      }
      data.npos = arrDiff(dptr$, dptr, data.pos, 0) | 0;
      if (data.npos > 0) {
        result = TS_YES;
      } else {
        pfree(typed(data.pos, "u16"));
        data.pos = null;
        data.allocated = false;
      }
    } else if (val.weight) {
      let posvec_iter$: Arr<WordEntryPos> = posvec.pos, posvec_iter = 0;
      // Is there a position with a matching weight?
      while (arrDiff(posvec_iter$, posvec_iter, subArr(posvec.pos, posvec.npos), 0) < 0) {
        if (val.weight & 1 << (posvec_iter$[posvec_iter] >> 14)) {
          result = TS_YES;
          break;
          // no need to go further
        }
        posvec_iter++;
      }
    } else if (data) {
      data.npos = posvec.npos;
      data.pos = posvec.pos;
      data.allocated = false;
      result = TS_YES;
    } else {
      // simplest case: no weight check, positions not needed
      result = TS_YES;
    }
  } else {
    // Position info is lacking, so if the caller requires it, we can only
    // say that maybe there is a match.
    //
    // Notice, however, that we *don't* check val->weight here.
    // Historically, stripped tsvectors are considered to match queries
    // whether or not the query has a weight restriction; that's a little
    // dubious but we'll preserve the behavior.
    if (data) {
      result = TS_MAYBE;
    } else {
      result = TS_YES;
    }
  }
  return result;
}

/** TS_execute callback for matching a tsquery operand to plain tsvector data */
export function checkcondition_str(checkval: any, val: QueryOperand, data: ExecPhraseData): TSTernaryValue {
  const chkval: CHKVAL = checkval;
  let StopLow: WordEntry = chkval.arrb;
  let StopHigh: WordEntry = chkval.arre;
  let StopMiddle: WordEntry = StopHigh;
  let res: TSTernaryValue = TS_NO;
  // Loop invariant: StopLow <= val < StopHigh
  while (StopLow.$o < StopHigh.$o) {
    let difference: number = 0;
    StopMiddle = WordEntry.at(StopLow, Math.trunc((StopHigh.$o - StopLow.$o) / 4 / 2));
    difference = tsCompareString(chkval.operand.$add(val.distance | 0), val.length | 0, chkval.values.$add(StopMiddle.pos | 0), StopMiddle.len | 0, false);
    if (difference === 0) {
      // Check weight info & fill 'data' with positions
      res = checkclass_str(chkval, StopMiddle, val, data);
      break;
    } else if (difference > 0) {
      StopLow = WordEntry.at(StopMiddle, 1);
    } else {
      StopHigh = StopMiddle;
    }
  }
  // If it's a prefix search, we should also consider lexemes that the
  // search term is a prefix of (which will necessarily immediately follow
  // the place we found in the above loop).  But we can skip them if there
  // was a definite match on the exact term AND the caller doesn't need
  // position info.
  if (val.prefix && (res !== TS_YES || data !== null)) {
    let allpos: Arr<WordEntryPos> = null;
    let npos: number = 0;
    let totalpos: number = 0;
    // adjust start position for corner case
    if (StopLow.$o >= StopHigh.$o) {
      StopMiddle = StopHigh;
    }
    // we don't try to re-use any data from the initial match
    if (data) {
      if (data.allocated) {
        pfree(typed(data.pos, "u16"));
      }
      data.pos = null;
      data.allocated = false;
      data.npos = 0;
    }
    res = TS_NO;
    while ((res !== TS_YES || data !== null) && StopMiddle.$o < chkval.arre.$o && tsCompareString(chkval.operand.$add(val.distance | 0), val.length | 0, chkval.values.$add(StopMiddle.pos | 0), StopMiddle.len | 0, true) === 0) {
      let subres: TSTernaryValue = 0;
      subres = checkclass_str(chkval, StopMiddle, val, data);
      if (subres !== TS_NO) {
        if (data) {
          // We need to join position information
          if (subres === TS_MAYBE) {
            // No position info for this match, so we must report
            // MAYBE overall.
            res = TS_MAYBE;
            // forget any previous positions
            npos = 0;
            // don't leak storage
            if (allpos) {
              pfree(typed(allpos, "u16"));
            }
            break;
          }
          while (npos + data.npos > totalpos) {
            if (totalpos === 0) {
              totalpos = 256;
              allpos = numbers(Uint16Array, totalpos);
            } else {
              totalpos = totalpos * 2;
              allpos = reallocArr(allpos, "u16", 2 * totalpos);
            }
          }
          copyNumbers(allpos, npos, data.pos, 0, "u16", 2 * data.npos);
          npos += data.npos;
          // don't leak storage from individual matches
          if (data.allocated) {
            pfree(typed(data.pos, "u16"));
          }
          data.pos = null;
          data.allocated = false;
          // it's important to reset data->npos before next loop
          data.npos = 0;
        } else {
          // Don't need positions, just handle YES/MAYBE
          if (subres === TS_YES || res === TS_NO) {
            res = subres;
          }
        }
      }
      StopMiddle = WordEntry.at(StopMiddle, 1);
    }
    if (data !== null && npos > 0) {
      // Sort and make unique array of found positions
      data.pos = allpos;
      pg_qsort(typed(data.pos, "u16"), npos, 2, compareWordEntryPos);
      data.npos = qunique(typed(data.pos, "u16"), npos, 2, compareWordEntryPos) | 0;
      data.allocated = true;
      res = TS_YES;
    }
  }
  return res;
}

// Compute output position list for a tsquery operator in phrase mode.
//
// Merge the position lists in Ldata and Rdata as specified by "emit",
// returning the result list into *data.  The input position lists must be
// sorted and unique, and the output will be as well.
//
// data: pointer to initially-all-zeroes output struct, or NULL
// Ldata, Rdata: input position lists
// emit: bitmask of TSPO_XXX flags
// Loffset: offset to be added to Ldata positions before comparing/outputting
// Roffset: offset to be added to Rdata positions before comparing/outputting
// max_npos: maximum possible required size of output position array
//
// Loffset and Roffset should not be negative, else we risk trying to output
// negative positions, which won't fit into WordEntryPos.
//
// The result is boolean (TS_YES or TS_NO), but for the caller's convenience
// we return it as TSTernaryValue.
//
// Returns TS_YES if any positions were emitted to *data; or if data is NULL,
// returns TS_YES if any positions would have been emitted.

// emit positions appearing only in L

// emit positions appearing only in R

/** emit positions appearing in both L&R */
export function TS_phrase_output(data: ExecPhraseData, Ldata: ExecPhraseData, Rdata: ExecPhraseData, emit: number, Loffset: number, Roffset: number, max_npos: number): TSTernaryValue {
  let Lindex: number = 0;
  let Rindex: number = 0;
  // Loop until both inputs are exhausted
  Lindex = Rindex = 0;
  while (Lindex < Ldata.npos || Rindex < Rdata.npos) {
    let Lpos: number = 0;
    let Rpos: number = 0;
    let output_pos: number = 0;
    // Fetch current values to compare.  WEP_GETPOS() is needed because
    // ExecPhraseData->data can point to a tsvector's WordEntryPosVector.
    if (Lindex < Ldata.npos) {
      Lpos = (Ldata.pos[Lindex] & 0x3fff) + Loffset;
    } else {
      // L array exhausted, so we're done if R_ONLY isn't set
      if ((emit & TSPO_R_ONLY) === 0) {
        break;
      }
      Lpos = INT_MAX;
    }
    if (Rindex < Rdata.npos) {
      Rpos = (Rdata.pos[Rindex] & 0x3fff) + Roffset;
    } else {
      // R array exhausted, so we're done if L_ONLY isn't set
      if ((emit & TSPO_L_ONLY) === 0) {
        break;
      }
      Rpos = INT_MAX;
    }
    // Merge-join the two input lists
    if (Lpos < Rpos) {
      // Lpos is not matched in Rdata, should we output it?
      if (emit & TSPO_L_ONLY) {
        output_pos = Lpos;
      }
      Lindex++;
    } else if (Lpos === Rpos) {
      // Lpos and Rpos match ... should we output it?
      if (emit & TSPO_BOTH) {
        output_pos = Rpos;
      }
      Lindex++;
      Rindex++;
    } else {
      // Lpos > Rpos
      // Rpos is not matched in Ldata, should we output it?
      if (emit & TSPO_R_ONLY) {
        output_pos = Rpos;
      }
      Rindex++;
    }
    if (output_pos > 0) {
      if (data) {
        // Store position, first allocating output array if needed
        if (data.pos === null) {
          data.pos = numbers(Uint16Array, max_npos);
          data.allocated = true;
        }
        data.pos[data.npos++] = output_pos & 0xffff;
      } else {
        // Exact positions not needed, so return TS_YES as soon as we
        // know there is at least one.
        return TS_YES;
      }
    }
  }
  if (data !== null && data.npos > 0) {
    // Let's assert we didn't overrun the array
    return TS_YES;
  }
  return TS_NO;
}

/**
 * Execute tsquery at or below an OP_PHRASE operator.
 *
 * This handles tsquery execution at recursion levels where we need to care
 * about match locations.
 *
 * In addition to the same arguments used for TS_execute, the caller may pass
 * a preinitialized-to-zeroes ExecPhraseData struct, to be filled with lexeme
 * match position info on success.  data == NULL if no position data need be
 * returned.
 * Note: the function assumes data != NULL for operators other than OP_PHRASE.
 * This is OK because an outside call always starts from an OP_PHRASE node,
 * and all internal recursion cases pass data != NULL.
 *
 * The detailed semantics of the match data, given that the function returned
 * TS_YES (successful match), are:
 *
 * npos > 0, negate = false:
 *  query is matched at specified position(s) (and only those positions)
 * npos > 0, negate = true:
 *  query is matched at all positions *except* specified position(s)
 * npos = 0, negate = true:
 *  query is matched at all positions
 * npos = 0, negate = false:
 *  disallowed (this should result in TS_NO or TS_MAYBE, as appropriate)
 *
 * Successful matches also return a "width" value which is the match width in
 * lexemes, less one.  Hence, "width" is zero for simple one-lexeme matches,
 * and is the sum of the phrase operator distances for phrase matches.  Note
 * that when width > 0, the listed positions represent the ends of matches not
 * the starts.  (This unintuitive rule is needed to avoid possibly generating
 * negative positions, which wouldn't fit into the WordEntryPos arrays.)
 *
 * If the TSExecuteCallback function reports that an operand is present
 * but fails to provide position(s) for it, we will return TS_MAYBE when
 * it is possible but not certain that the query is matched.
 *
 * When the function returns TS_NO or TS_MAYBE, it must return npos = 0,
 * negate = false (which is the state initialized by the caller); but the
 * "width" output in such cases is undefined.
 */
export function TS_phrase_execute(curitem: QueryItem, arg: any, flags: number, chkcond: TSExecuteCallback, data: ExecPhraseData): TSTernaryValue {
  let lmatch: TSTernaryValue = 0;
  let rmatch: TSTernaryValue = 0;
  let Loffset: number = 0;
  let Roffset: number = 0;
  let maxwidth: number = 0;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  // ... and let's check for query cancel while we're at it
  CHECK_FOR_INTERRUPTS();
  if (curitem.type === QI_VAL) {
    return chkcond(arg, QueryOperand.of(curitem), data);
  }
  const Ldata = new ExecPhraseData();
  const Rdata = new ExecPhraseData();
  switch (curitem.$m.getI8(curitem.$o + 1 /* qoperator.oper */)) {
    case OP_NOT:
      // We need not touch data->width, since a NOT operation does not
      // change the match width.
      if (flags & TS_EXEC_SKIP_NOT) {
        // with SKIP_NOT, report NOT as "match everywhere"
        data.negate = true;
        return TS_YES;
      }
      switch (TS_phrase_execute(QueryItem.at(curitem, 1), arg, flags, chkcond, data)) {
        case TS_NO:
          // change "match nowhere" to "match everywhere"
          data.negate = true;
          return TS_YES;
        case TS_YES:
          if (data.npos > 0) {
            // we have some positions, invert negate flag
            data.negate = !data.negate;
            return TS_YES;
          } else if (data.negate) {
            // change "match everywhere" to "match nowhere"
            data.negate = false;
            return TS_NO;
          }
          // Should not get here if result was TS_YES
          break;
        case TS_MAYBE:
          // match positions are, and remain, uncertain
          return TS_MAYBE;
      }
      break;
    case OP_PHRASE:
    case OP_AND:
      Ldata.$zero();
      Rdata.$zero();
      lmatch = TS_phrase_execute(QueryItem.at(curitem, curitem.$m.getU32(curitem.$o + 4 /* qoperator.left */)), arg, flags, chkcond, Ldata);
      if (lmatch === TS_NO) {
        return TS_NO;
      }
      rmatch = TS_phrase_execute(QueryItem.at(curitem, 1), arg, flags, chkcond, Rdata);
      if (rmatch === TS_NO) {
        return TS_NO;
      }
      // If either operand has no position information, then we can't
      // return reliable position data, only a MAYBE result.
      if (lmatch === TS_MAYBE || rmatch === TS_MAYBE) {
        return TS_MAYBE;
      }
      if (curitem.$m.getI8(curitem.$o + 1 /* qoperator.oper */) === OP_PHRASE) {
        // Compute Loffset and Roffset suitable for phrase match, and
        // compute overall width of whole phrase match.
        Loffset = curitem.$m.getI16(curitem.$o + 2 /* qoperator.distance */) + Rdata.width;
        Roffset = 0;
        if (data) {
          data.width = curitem.$m.getI16(curitem.$o + 2 /* qoperator.distance */) + Ldata.width + Rdata.width;
        }
      } else {
        // For OP_AND, set output width and alignment like OP_OR (see
        // comment below)
        maxwidth = Ldata.width > Rdata.width ? Ldata.width : Rdata.width;
        Loffset = maxwidth - Ldata.width;
        Roffset = maxwidth - Rdata.width;
        if (data) {
          data.width = maxwidth;
        }
      }
      if (Ldata.negate && Rdata.negate) {
        // !L & !R: treat as !(L | R)
        TS_phrase_output(data, Ldata, Rdata, TSPO_BOTH | TSPO_L_ONLY | TSPO_R_ONLY, Loffset, Roffset, Ldata.npos + Rdata.npos);
        if (data) {
          data.negate = true;
        }
        return TS_YES;
      } else if (Ldata.negate) {
        // !L & R
        return TS_phrase_output(data, Ldata, Rdata, TSPO_R_ONLY, Loffset, Roffset, Rdata.npos);
      } else if (Rdata.negate) {
        // L & !R
        return TS_phrase_output(data, Ldata, Rdata, TSPO_L_ONLY, Loffset, Roffset, Ldata.npos);
      } else {
        // straight AND
        return TS_phrase_output(data, Ldata, Rdata, TSPO_BOTH, Loffset, Roffset, Ldata.npos < Rdata.npos ? Ldata.npos : Rdata.npos);
      }
    case OP_OR:
      Ldata.$zero();
      Rdata.$zero();
      lmatch = TS_phrase_execute(QueryItem.at(curitem, curitem.$m.getU32(curitem.$o + 4 /* qoperator.left */)), arg, flags, chkcond, Ldata);
      rmatch = TS_phrase_execute(QueryItem.at(curitem, 1), arg, flags, chkcond, Rdata);
      if (lmatch === TS_NO && rmatch === TS_NO) {
        return TS_NO;
      }
      // If either operand has no position information, then we can't
      // return reliable position data, only a MAYBE result.
      if (lmatch === TS_MAYBE || rmatch === TS_MAYBE) {
        return TS_MAYBE;
      }
      // Cope with undefined output width from failed submatch.  (This
      // takes less code than trying to ensure that all failure returns
      // set data->width to zero.)
      if (lmatch === TS_NO) {
        Ldata.width = 0;
      }
      if (rmatch === TS_NO) {
        Rdata.width = 0;
      }
      // For OP_AND and OP_OR, report the width of the wider of the two
      // inputs, and align the narrower input's positions to the right
      // end of that width.  This rule deals at least somewhat
      // reasonably with cases like "x <-> (y | z <-> q)".
      maxwidth = Ldata.width > Rdata.width ? Ldata.width : Rdata.width;
      Loffset = maxwidth - Ldata.width;
      Roffset = maxwidth - Rdata.width;
      data.width = maxwidth;
      if (Ldata.negate && Rdata.negate) {
        // !L | !R: treat as !(L & R)
        TS_phrase_output(data, Ldata, Rdata, TSPO_BOTH, Loffset, Roffset, Ldata.npos < Rdata.npos ? Ldata.npos : Rdata.npos);
        data.negate = true;
        return TS_YES;
      } else if (Ldata.negate) {
        // !L | R: treat as !(L & !R)
        TS_phrase_output(data, Ldata, Rdata, TSPO_L_ONLY, Loffset, Roffset, Ldata.npos);
        data.negate = true;
        return TS_YES;
      } else if (Rdata.negate) {
        // L | !R: treat as !(!L & R)
        TS_phrase_output(data, Ldata, Rdata, TSPO_R_ONLY, Loffset, Roffset, Rdata.npos);
        data.negate = true;
        return TS_YES;
      } else {
        // straight OR
        return TS_phrase_output(data, Ldata, Rdata, TSPO_BOTH | TSPO_L_ONLY | TSPO_R_ONLY, Loffset, Roffset, Ldata.npos + Rdata.npos);
      }
    default:
      throw elog(21, $c, 1859, 'TS_phrase_execute')("unrecognized operator: %d", curitem.$m.getI8(curitem.$o + 1 /* qoperator.oper */));
  }
  // not reachable, but keep compiler quiet
  return TS_NO;
}

/**
 * Evaluate tsquery boolean expression.
 *
 * curitem: current tsquery item (initially, the first one)
 * arg: opaque value to pass through to callback function
 * flags: bitmask of flag bits shown in ts_utils.h
 * chkcond: callback function to check whether a primitive value is present
 */
export function TS_execute(curitem: QueryItem, arg: any, flags: number, chkcond: TSExecuteCallback): boolean {
  // If we get TS_MAYBE from the recursion, return true.  We could only see
  // that result if the caller passed TS_EXEC_PHRASE_NO_POS, so there's no
  // need to check again.
  return TS_execute_recurse(curitem, arg, flags, chkcond) !== TS_NO;
}

/**
 * Evaluate tsquery boolean expression.
 *
 * This is the same as TS_execute except that TS_MAYBE is returned as-is.
 */
export function TS_execute_ternary(curitem: QueryItem, arg: any, flags: number, chkcond: TSExecuteCallback): TSTernaryValue {
  return TS_execute_recurse(curitem, arg, flags, chkcond);
}

/**
 * TS_execute recursion for operators above any phrase operator.  Here we do
 * not need to worry about lexeme positions.  As soon as we hit an OP_PHRASE
 * operator, we pass it off to TS_phrase_execute which does worry.
 */
export function TS_execute_recurse(curitem: QueryItem, arg: any, flags: number, chkcond: TSExecuteCallback): TSTernaryValue {
  let lmatch: TSTernaryValue = 0;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  // ... and let's check for query cancel while we're at it
  CHECK_FOR_INTERRUPTS();
  if (curitem.type === QI_VAL) {
    return chkcond(arg, QueryOperand.of(curitem), null); // don't need position info
  }
  switch (curitem.$m.getI8(curitem.$o + 1 /* qoperator.oper */)) {
    case OP_NOT:
      if (flags & TS_EXEC_SKIP_NOT) {
        return TS_YES;
      }
      switch (TS_execute_recurse(QueryItem.at(curitem, 1), arg, flags, chkcond)) {
        case TS_NO:
          return TS_YES;
        case TS_YES:
          return TS_NO;
        case TS_MAYBE:
          return TS_MAYBE;
      }
      break;
    case OP_AND:
      lmatch = TS_execute_recurse(QueryItem.at(curitem, curitem.$m.getU32(curitem.$o + 4 /* qoperator.left */)), arg, flags, chkcond);
      if (lmatch === TS_NO) {
        return TS_NO;
      }
      switch (TS_execute_recurse(QueryItem.at(curitem, 1), arg, flags, chkcond)) {
        case TS_NO:
          return TS_NO;
        case TS_YES:
          return lmatch;
        case TS_MAYBE:
          return TS_MAYBE;
      }
      break;
    case OP_OR:
      lmatch = TS_execute_recurse(QueryItem.at(curitem, curitem.$m.getU32(curitem.$o + 4 /* qoperator.left */)), arg, flags, chkcond);
      if (lmatch === TS_YES) {
        return TS_YES;
      }
      switch (TS_execute_recurse(QueryItem.at(curitem, 1), arg, flags, chkcond)) {
        case TS_NO:
          return lmatch;
        case TS_YES:
          return TS_YES;
        case TS_MAYBE:
          return TS_MAYBE;
      }
      break;
    case OP_PHRASE:
      // If we get a MAYBE result, and the caller doesn't want that,
      // convert it to NO.  It would be more consistent, perhaps, to
      // return the result of TS_phrase_execute() verbatim and then
      // convert MAYBE results at the top of the recursion.  But
      // converting at the topmost phrase operator gives results that
      // are bug-compatible with the old implementation, so do it like
      // this for now.
      switch (TS_phrase_execute(curitem, arg, flags, chkcond, null)) {
        case TS_NO:
          return TS_NO;
        case TS_YES:
          return TS_YES;
        case TS_MAYBE:
          return (flags & TS_EXEC_PHRASE_NO_POS ? TS_MAYBE : TS_NO) >>> 0;
      }
      break;
    default:
      throw elog(21, $c, 1991, 'TS_execute_recurse')("unrecognized operator: %d", curitem.$m.getI8(curitem.$o + 1 /* qoperator.oper */));
  }
  // not reachable, but keep compiler quiet
  return TS_NO;
}

/**
 * Evaluate tsquery and report locations of matching terms.
 *
 * This is like TS_execute except that it returns match locations not just
 * success/failure status.  The callback function is required to provide
 * position data (we report failure if it doesn't).
 *
 * On successful match, the result is a List of ExecPhraseData structs, one
 * for each AND'ed term or phrase operator in the query.  Each struct includes
 * a sorted array of lexeme positions matching that term.  (Recall that for
 * phrase operators, the match includes width+1 lexemes, and the recorded
 * position is that of the rightmost lexeme.)
 *
 * OR subexpressions are handled by union'ing their match locations into a
 * single List element, which is valid since any of those locations contains
 * a match.  However, when some of the OR'ed terms are phrase operators, we
 * report the maximum width of any of the OR'ed terms, making such cases
 * slightly imprecise in the conservative direction.  (For example, if the
 * tsquery is "(A <-> B) | C", an occurrence of C in the data would be
 * reported as though it includes the lexeme to the left of C.)
 *
 * Locations of NOT subexpressions are not reported.  (Obviously, there can
 * be no successful NOT matches at top level, or the match would have failed.
 * So this amounts to ignoring NOTs underneath ORs.)
 *
 * The result is NIL if no match, or if position data was not returned.
 *
 * Arguments are the same as for TS_execute, although flags is currently
 * vestigial since none of the defined bits are sensible here.
 */
export function TS_execute_locations(curitem: QueryItem, arg: any, flags: number, chkcond: TSExecuteCallback): List {
  const result = [null] as Arr<List>;
  // No flags supported, as yet
  if (TS_execute_locations_recurse(curitem, arg, chkcond, result)) {
    return result[0];
  }
  return null;
}

/**
 * TS_execute_locations recursion for operators above any phrase operator.
 * OP_PHRASE subexpressions can be passed off to TS_phrase_execute.
 */
export function TS_execute_locations_recurse(curitem: QueryItem, arg: any, chkcond: TSExecuteCallback, locations: Arr<List>): boolean {
  let lmatch: boolean = false;
  let rmatch: boolean = false;
  const llocations = [null] as Arr<List>;
  const rlocations = [null] as Arr<List>;
  let data: ExecPhraseData = null;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  // ... and let's check for query cancel while we're at it
  CHECK_FOR_INTERRUPTS();
  // Default locations result is empty
  locations[0] = null;
  if (curitem.type === QI_VAL) {
    data = new ExecPhraseData();
    if (chkcond(arg, QueryOperand.of(curitem), data) === TS_YES) {
      locations[0] = list_make1_impl(T_List, list_make_ptr_cell(data));
      return true;
    }
    pfree(data);
    return false;
  }
  switch (curitem.$m.getI8(curitem.$o + 1 /* qoperator.oper */)) {
    case OP_NOT:
      if (!TS_execute_locations_recurse(QueryItem.at(curitem, 1), arg, chkcond, llocations)) {
        return true; // we don't pass back any locations
      }
      return false;
    case OP_AND:
      if (!TS_execute_locations_recurse(QueryItem.at(curitem, curitem.$m.getU32(curitem.$o + 4 /* qoperator.left */)), arg, chkcond, llocations)) {
        return false;
      }
      if (!TS_execute_locations_recurse(QueryItem.at(curitem, 1), arg, chkcond, rlocations)) {
        return false;
      }
      locations[0] = list_concat(llocations[0], rlocations[0]);
      return true;
    case OP_OR:
      lmatch = TS_execute_locations_recurse(QueryItem.at(curitem, curitem.$m.getU32(curitem.$o + 4 /* qoperator.left */)), arg, chkcond, llocations);
      rmatch = TS_execute_locations_recurse(QueryItem.at(curitem, 1), arg, chkcond, rlocations);
      if (lmatch || rmatch) {
        // We generate an AND'able location struct from each
        // combination of sub-matches, following the disjunctive law
        // (A & B) | (C & D) = (A | C) & (A | D) & (B | C) & (B | D).
        //
        // However, if either input didn't produce locations (i.e., it
        // failed or was a NOT), we must just return the other list.
        if (llocations[0] === null) {
          locations[0] = rlocations[0];
        } else if (rlocations[0] === null) {
          locations[0] = llocations[0];
        } else {
          let ll: ListCell = null;
          for (let ll__state = { l: llocations[0], i: 0 } as ForEachState; ll__state.l !== null && ll__state.i < ll__state.l.length ? (ll = ListCell.at(ll__state.l.elements, ll__state.i), 1) : (ll = null, 0); ll__state.i++) {
            const ldata: ExecPhraseData = ll.ptr_value;
            let lr: ListCell = null;
            for (let lr__state = { l: rlocations[0], i: 0 } as ForEachState; lr__state.l !== null && lr__state.i < lr__state.l.length ? (lr = ListCell.at(lr__state.l.elements, lr__state.i), 1) : (lr = null, 0); lr__state.i++) {
              const rdata: ExecPhraseData = lr.ptr_value;
              data = new ExecPhraseData();
              TS_phrase_output(data, ldata, rdata, TSPO_BOTH | TSPO_L_ONLY | TSPO_R_ONLY, 0, 0, ldata.npos + rdata.npos);
              // Report the larger width, as explained above.
              data.width = ldata.width > rdata.width ? ldata.width : rdata.width;
              locations[0] = lappend(locations[0], data);
            }
          }
        }
        return true;
      }
      return false;
    case OP_PHRASE:
      // We can hand this off to TS_phrase_execute
      data = new ExecPhraseData();
      if (TS_phrase_execute(curitem, arg, TS_EXEC_EMPTY, chkcond, data) === TS_YES) {
        if (!data.negate) {
          locations[0] = list_make1_impl(T_List, list_make_ptr_cell(data));
        }
        return true;
      }
      pfree(data);
      return false;
    default:
      throw elog(21, $c, 2162, 'TS_execute_locations_recurse')("unrecognized operator: %d", curitem.$m.getI8(curitem.$o + 1 /* qoperator.oper */));
  }
  // not reachable, but keep compiler quiet
  return false;
}

/**
 * Detect whether a tsquery boolean expression requires any positive matches
 * to values shown in the tsquery.
 *
 * This is needed to know whether a GIN index search requires full index scan.
 * For example, 'x & !y' requires a match of x, so it's sufficient to scan
 * entries for x; but 'x | !y' could match rows containing neither x nor y.
 */
export function tsquery_requires_match(curitem: QueryItem): boolean {
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  if (curitem.type === QI_VAL) {
    return true;
  }
  switch (curitem.$m.getI8(curitem.$o + 1 /* qoperator.oper */)) {
    case OP_NOT:
      // Assume there are no required matches underneath a NOT.  For
      // some cases with nested NOTs, we could prove there's a required
      // match, but it seems unlikely to be worth the trouble.
      return false;
    case OP_PHRASE:
    // Treat OP_PHRASE as OP_AND here
    case OP_AND:
      // If either side requires a match, we're good
      if (tsquery_requires_match(QueryItem.at(curitem, curitem.$m.getU32(curitem.$o + 4 /* qoperator.left */)))) {
        return true;
      } else {
        return tsquery_requires_match(QueryItem.at(curitem, 1));
      }
    case OP_OR:
      // Both sides must require a match
      if (tsquery_requires_match(QueryItem.at(curitem, curitem.$m.getU32(curitem.$o + 4 /* qoperator.left */)))) {
        return tsquery_requires_match(QueryItem.at(curitem, 1));
      } else {
        return false;
      }
    default:
      throw elog(21, $c, 2217, 'tsquery_requires_match')("unrecognized operator: %d", curitem.$m.getI8(curitem.$o + 1 /* qoperator.oper */));
  }
  // not reachable, but keep compiler quiet
  return false;
}

/** boolean operations */
export function ts_match_qv(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall2Coll(ts_match_vq, 0, fcinfo.args[1].value, fcinfo.args[0].value);
}

export function ts_match_vq(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: TSVectorData = DatumGetTSVector(fcinfo.args[0].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[1].value);
  let result: boolean = false;
  // empty query matches nothing
  if (query.size === 0) {
    if (!samePtr(val, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
      pfree(val);
    }
    if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
      pfree(query);
    }
    return BoolGetDatum(false);
  }
  const chkval = new CHKVAL();
  chkval.arrb = val.entries;
  chkval.arre = WordEntry.at(chkval.arrb, val.size);
  chkval.values = WordEntry.at(val.entries, val.size);
  chkval.operand = QueryItem.from(query, 8).$add(query.size * QueryItem.$size);
  result = TS_execute(QueryItem.from(query, 8), chkval, TS_EXEC_EMPTY, checkcondition_str);
  if (!samePtr(val, TSVectorData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(val);
  }
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(query);
  }
  return BoolGetDatum(result);
}

export function ts_match_tt(fcinfo: FunctionCallInfoBaseData): Datum {
  let vector: TSVectorData = null;
  let query: TSQueryData = null;
  let res: boolean = false;
  vector = DatumGetTSVector(DirectFunctionCall1Coll(to_tsvector, 0, fcinfo.args[0].value));
  query = DatumGetTSQuery(DirectFunctionCall1Coll(plainto_tsquery, 0, fcinfo.args[1].value));
  res = DatumGetBool(DirectFunctionCall2Coll(ts_match_vq, 0, TSVectorGetDatum(vector), TSQueryGetDatum(query)));
  pfree(vector);
  pfree(query);
  return BoolGetDatum(res);
}

export function ts_match_tq(fcinfo: FunctionCallInfoBaseData): Datum {
  let vector: TSVectorData = null;
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[1].value);
  let res: boolean = false;
  vector = DatumGetTSVector(DirectFunctionCall1Coll(to_tsvector, 0, fcinfo.args[0].value));
  res = DatumGetBool(DirectFunctionCall2Coll(ts_match_vq, 0, TSVectorGetDatum(vector), TSQueryGetDatum(query)));
  pfree(vector);
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(query);
  }
  return BoolGetDatum(res);
}

// ts_stat statistic function support

/**
 * Returns the number of positions in value 'wptr' within tsvector 'txt',
 * that have a weight equal to one of the weights in 'weight' bitmask.
 */
export function check_weight(txt: TSVectorData, wptr: WordEntry, weight: number): number {
  let len: number = wptr.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(txt.entries, txt.size), alignDown((wptr.pos | 0) + (wptr.len | 0) + 1, 2)).npos : 0;
  let num: number = 0;
  let ptr$: Arr<WordEntryPos> = WordEntryPosVector.from(WordEntry.at(txt.entries, txt.size), alignDown((wptr.pos | 0) + (wptr.len | 0) + 1, 2)).pos, ptr = 0;
  while (len--) {
    if (weight & 1 << (ptr$[ptr] >> 14)) {
      num++;
    }
    ptr++;
  }
  return num;
}

export function insertStatEntry(persistentContext: MemoryContextData, stat: TSVectorStat, txt: TSVectorData, off: number): void {
  const we: WordEntry = WordEntry.at(txt.entries, off);
  let node: StatEntry = stat.root;
  let pnode: StatEntry = null;
  let n: number = 0;
  let res: number = 0;
  let depth: number = 1;
  if (stat.weight === 0) {
    n = we.haspos | 0 ? we.haspos | 0 ? WordEntryPosVector.from(WordEntry.at(txt.entries, txt.size), alignDown((we.pos | 0) + (we.len | 0) + 1, 2)).npos : 0 : 1;
  } else {
    n = we.haspos | 0 ? check_weight(txt, we, toInt8(stat.weight)) : 0;
  }
  if (n === 0) {
    return; // nothing to insert
  }
  while (node) {
    res = tsCompareString(node.lexeme, node.lenlexeme | 0, WordEntry.at(txt.entries, txt.size).$add(we.pos | 0), we.len | 0, false);
    if (res === 0) {
      break;
    } else {
      pnode = node;
      node = res < 0 ? node.left : node.right;
    }
    depth = (depth + 1) >>> 0;
  }
  if (depth > stat.maxdepth) {
    stat.maxdepth = depth;
  }
  if (node === null) {
    node = allocOf(StatEntry, STATENTRYHDRSZ + we.len);
    node.left = node.right = null;
    node.ndoc = 1;
    node.nentry = n >>> 0;
    node.lenlexeme = we.len;
    memcpy(node.lexeme, WordEntry.at(txt.entries, txt.size).$add(we.pos | 0), node.lenlexeme);
    if (pnode === null) {
      stat.root = node;
    } else {
      if (res < 0) {
        pnode.left = node;
      } else {
        pnode.right = node;
      }
    }
  } else {
    node.ndoc = (node.ndoc + 1) >>> 0;
    node.nentry = (node.nentry + (n >>> 0)) >>> 0;
  }
}

export function chooseNextStatEntry(persistentContext: MemoryContextData, stat: TSVectorStat, txt: TSVectorData, low: number, high: number, offset: number): void {
  let pos: number = 0;
  const middle: number = (low + high) >>> 0 >>> 1;
  pos = (low + middle) >>> 0 >>> 1;
  if (low !== middle && pos >= offset && (pos - offset) >>> 0 < txt.size >>> 0) {
    insertStatEntry(persistentContext, stat, txt, (pos - offset) >>> 0);
  }
  pos = (((high + middle) >>> 0) + 1) >>> 0 >>> 1;
  if ((middle + 1) >>> 0 !== high && pos >= offset && (pos - offset) >>> 0 < txt.size >>> 0) {
    insertStatEntry(persistentContext, stat, txt, (pos - offset) >>> 0);
  }
  if (low !== middle) {
    chooseNextStatEntry(persistentContext, stat, txt, low, middle, offset);
  }
  if (high !== (middle + 1) >>> 0) {
    chooseNextStatEntry(persistentContext, stat, txt, (middle + 1) >>> 0, high, offset);
  }
}

/**
 * This is written like a custom aggregate function, because the
 * original plan was to do just that. Unfortunately, an aggregate function
 * can't return a set, so that plan was abandoned. If that limitation is
 * lifted in the future, ts_stat could be a real aggregate function so that
 * you could use it like this:
 *
 *  SELECT ts_stat(vector_column) FROM vector_table;
 *
 * where vector_column is a tsvector-type column in vector_table.
 */
export function ts_accum(persistentContext: MemoryContextData, stat: TSVectorStat, data: Datum): TSVectorStat {
  const txt: TSVectorData = DatumGetTSVector(data);
  let i: number = 0;
  let nbit: number = 0;
  let offset: number = 0;
  if (stat === null) {
    // Init in first
    stat = new TSVectorStat();
    stat.maxdepth = 1;
  }
  // simple check of correctness
  if (txt === null || txt.size === 0) {
    if (txt !== null && !samePtr(txt, TSVectorData.of(DatumGetPointer(data)))) {
      pfree(txt);
    }
    return stat;
  }
  i = txt.size - 1 >>> 0;
  for (; i > 0; i = i >>> 1) {
    nbit = (nbit + 1) >>> 0;
  }
  nbit = 1 << nbit >>> 0;
  offset = (((nbit - (txt.size >>> 0)) >>> 0) / 2) >>> 0;
  insertStatEntry(persistentContext, stat, txt, ((nbit >>> 1) - offset) >>> 0);
  chooseNextStatEntry(persistentContext, stat, txt, 0, nbit, offset);
  return stat;
}

export function ts_setup_firstcall(fcinfo: FunctionCallInfoBaseData, funcctx: FuncCallContext, stat: TSVectorStat): void {
  const tupdesc = [null] as Arr<TupleDescData>;
  let oldcontext: MemoryContextData = null;
  let node: StatEntry = null;
  funcctx.user_fctx = stat;
  oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
  stat.stack = newArray((stat.maxdepth + 1) >>> 0, null);
  stat.stackpos = 0;
  node = stat.root;
  // find leftmost value
  if (node === null) {
    stat.stack[stat.stackpos] = null;
  } else {
    for (;;) {
      stat.stack[stat.stackpos] = node;
      if (node.left) {
        stat.stackpos = (stat.stackpos + 1) >>> 0;
        node = node.left;
      } else {
        break;
      }
    }
  }
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 2503, 'ts_setup_firstcall')("return type must be a row type");
  }
  funcctx.tuple_desc = tupdesc[0];
  funcctx.attinmeta = TupleDescGetAttInMetadata(tupdesc[0]);
  MemoryContextSwitchTo(oldcontext);
}

export function walkStatEntryTree(stat: TSVectorStat): StatEntry {
  let node: StatEntry = stat.stack[stat.stackpos];
  if (node === null) {
    return null;
  }
  if (node.ndoc !== 0) {
    // return entry itself: we already was at left sublink
    return node;
  } else if (node.right !== null && node.right !== stat.stack[(stat.stackpos + 1) >>> 0]) {
    // go on right sublink
    stat.stackpos = (stat.stackpos + 1) >>> 0;
    node = node.right;
    // find most-left value
    for (;;) {
      stat.stack[stat.stackpos] = node;
      if (node.left) {
        stat.stackpos = (stat.stackpos + 1) >>> 0;
        node = node.left;
      } else {
        break;
      }
    }
  } else {
    // we already return all left subtree, itself and  right subtree
    if (stat.stackpos === 0) {
      return null;
    }
    stat.stackpos = (stat.stackpos - 1) >>> 0;
    return walkStatEntryTree(stat);
  }
  return node;
}

export function ts_process_call(funcctx: FuncCallContext): Datum {
  let st: TSVectorStat = null;
  let entry: StatEntry = null;
  st = funcctx.user_fctx;
  entry = walkStatEntryTree(st);
  if (entry !== null) {
    let result: Datum = 0;
    let tuple: HeapTupleData = null;
    const values: Arr<Ptr> = newArray(3, null);
    values[0] = palloc((entry.lenlexeme + 1) >>> 0);
    memcpy(values[0], entry.lexeme, entry.lenlexeme);
    values[0].$put(entry.lenlexeme, 0 /* \x0 */);
    const ndoc = newBytes(16);
    pg_sprintf(ndoc, "%d", entry.ndoc);
    values[1] = ndoc;
    const nentry = newBytes(16);
    pg_sprintf(nentry, "%d", entry.nentry);
    values[2] = nentry;
    tuple = BuildTupleFromCStrings(funcctx.attinmeta, values);
    result = HeapTupleGetDatum(tuple);
    pfree(values[0]);
    // mark entry as already visited
    entry.ndoc = 0;
    return result;
  }
  return 0;
}

export function ts_stat_sql(persistentContext: MemoryContextData, txt: Ptr, ws: Ptr): TSVectorStat {
  let $tmp: Ptr;
  const query: Ptr = text_to_cstring(txt);
  let stat: TSVectorStat = null;
  const isnull = [false];
  let portal: PortalData = null;
  let plan: _SPI_plan = null;
  if ((plan = SPI_prepare(query, 0, null)) === null) {
    // internal error
    throw elog(21, $c, 2607, 'ts_stat_sql')("SPI_prepare(\"%s\") failed", query);
  }
  if ((portal = SPI_cursor_open(null, plan, null, null, true)) === null) {
    // internal error
    throw elog(21, $c, 2611, 'ts_stat_sql')("SPI_cursor_open(\"%s\") failed", query);
  }
  SPI_cursor_fetch(portal, true, 100);
  if (SPI_tuptable === null || SPI_tuptable.tupdesc.natts !== 1 || !IsBinaryCoercible(SPI_gettypeid(SPI_tuptable.tupdesc, 1), TSVECTOROID)) {
    throw ereport(21, $c, 2619, 'ts_stat_sql')(errcode(50856066), errmsg("ts_stat query must return one tsvector column"));
  }
  stat = new TSVectorStat();
  stat.maxdepth = 1;
  if (ws) {
    let buf$: Mem = null, buf = 0;
    let end: Ptr = null;
    buf$ = memOf($tmp = VARDATA_ANY(ws)), buf = offOf($tmp);
    end = ptrTo(buf$, buf + VARSIZE_ANY_EXHDR(ws));
    while (buf < end.$o) {
      const len: number = pg_mblen_range(ptrTo(buf$, buf), end);
      if (len === 1) {
        switch (buf$.i8[buf]) {
          case 65 /* 'A' */:
          case 97 /* 'a' */:
            stat.weight |= 8;
            break;
          case 66 /* 'B' */:
          case 98 /* 'b' */:
            stat.weight |= 4;
            break;
          case 67 /* 'C' */:
          case 99 /* 'c' */:
            stat.weight |= 2;
            break;
          case 68 /* 'D' */:
          case 100 /* 'd' */:
            stat.weight |= 1;
            break;
          default:
            stat.weight |= 0;
        }
      }
      buf += len;
    }
  }
  while (SPI_processed > 0n) {
    let i: bigint = 0n;
    for (i = 0n; i < SPI_processed; i++) {
      const data: Datum = SPI_getbinval(SPI_tuptable.vals[Number(i)], SPI_tuptable.tupdesc, 1, isnull);
      if (!isnull[0]) {
        stat = ts_accum(persistentContext, stat, data);
      }
    }
    SPI_freetuptable(SPI_tuptable);
    SPI_cursor_fetch(portal, true, 100);
  }
  SPI_freetuptable(SPI_tuptable);
  SPI_cursor_close(portal);
  SPI_freeplan(plan);
  pfree(query);
  return stat;
}

export function ts_stat1(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let result: Datum = 0;
  if (fcinfo.flinfo.fn_extra === null) {
    let stat: TSVectorStat = null;
    const txt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    funcctx = init_MultiFuncCall(fcinfo);
    SPI_connect();
    stat = ts_stat_sql(funcctx.multi_call_memory_ctx, txt, null);
    if (!samePtr(txt, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(txt);
    }
    ts_setup_firstcall(fcinfo, funcctx, stat);
    SPI_finish();
  }
  funcctx = per_MultiFuncCall(fcinfo);
  if ((result = ts_process_call(funcctx)) !== 0) {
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

export function ts_stat2(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let result: Datum = 0;
  if (fcinfo.flinfo.fn_extra === null) {
    let stat: TSVectorStat = null;
    const txt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    const ws: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
    funcctx = init_MultiFuncCall(fcinfo);
    SPI_connect();
    stat = ts_stat_sql(funcctx.multi_call_memory_ctx, txt, ws);
    if (!samePtr(txt, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(txt);
    }
    if (!samePtr(ws, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(ws);
    }
    ts_setup_firstcall(fcinfo, funcctx, stat);
    SPI_finish();
  }
  funcctx = per_MultiFuncCall(fcinfo);
  if ((result = ts_process_call(funcctx)) !== 0) {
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

/**
 * Triggers for automatic update of a tsvector column from text column(s)
 *
 * Trigger arguments are either
 *   name of tsvector col, name of tsconfig to use, name(s) of text col(s)
 *   name of tsvector col, name of regconfig col, name(s) of text col(s)
 * ie, tsconfig can either be specified by name, or indirectly as the
 * contents of a regconfig field in the row.  If the name is used, it must
 * be explicitly schema-qualified.
 */
export function tsvector_update_trigger_byid(fcinfo: FunctionCallInfoBaseData): Datum {
  return tsvector_update_trigger(fcinfo, false);
}

export function tsvector_update_trigger_bycolumn(fcinfo: FunctionCallInfoBaseData): Datum {
  return tsvector_update_trigger(fcinfo, true);
}

export function tsvector_update_trigger(fcinfo: FunctionCallInfoBaseData, config_column: boolean): Datum {
  let trigdata: TriggerData = null;
  let trigger: Trigger = null;
  let rel: RelationData = null;
  let rettuple: HeapTupleData = null;
  const tsvector_attr_num = [0];
  let i: number = 0;
  const datum: Datum[] = [0];
  const isnull = [false];
  let txt: Ptr = null;
  let cfgId: Oid = 0;
  let update_needed: boolean = false;
  // Check call context
  if (!(fcinfo.context !== null && fcinfo.context.type === T_TriggerData)) { // internal error
    throw elog(21, $c, 2782, 'tsvector_update_trigger')("tsvector_update_trigger: not fired by trigger manager");
  }
  trigdata = fcinfo.context as any as TriggerData;
  if ((trigdata.tg_event & 0x4) === 0) {
    throw elog(21, $c, 2786, 'tsvector_update_trigger')("tsvector_update_trigger: must be fired for row");
  }
  if (!((trigdata.tg_event & 0x18) === 0x8)) {
    throw elog(21, $c, 2788, 'tsvector_update_trigger')("tsvector_update_trigger: must be fired BEFORE event");
  }
  if ((trigdata.tg_event & 0x3) === 0x0) {
    rettuple = trigdata.tg_trigtuple;
    update_needed = true;
  } else if ((trigdata.tg_event & 0x3) === 0x2) {
    rettuple = trigdata.tg_newtuple;
    update_needed = false; // computed below
  } else {
    throw elog(21, $c, 2801, 'tsvector_update_trigger')("tsvector_update_trigger: must be fired for INSERT or UPDATE");
  }
  trigger = trigdata.tg_trigger;
  rel = trigdata.tg_relation;
  if (trigger.tgnargs < 3) {
    throw elog(21, $c, 2807, 'tsvector_update_trigger')("tsvector_update_trigger: arguments must be tsvector_field, ts_config, text_field1, ...)");
  }
  // Find the target tsvector column
  tsvector_attr_num[0] = SPI_fnumber(rel.rd_att, trigger.tgargs[0]);
  if (tsvector_attr_num[0] === SPI_ERROR_NOATTRIBUTE) {
    throw ereport(21, $c, 2812, 'tsvector_update_trigger')(errcode(50360452), errmsg("tsvector column \"%s\" does not exist", trigger.tgargs[0]));
  }
  // This will effectively reject system columns, so no separate test:
  if (!IsBinaryCoercible(SPI_gettypeid(rel.rd_att, tsvector_attr_num[0]), TSVECTOROID)) {
    throw ereport(21, $c, 2819, 'tsvector_update_trigger')(errcode(67141764), errmsg("column \"%s\" is not of tsvector type", trigger.tgargs[0]));
  }
  // Find the configuration to use
  if (config_column) {
    let config_attr_num: number = 0;
    config_attr_num = SPI_fnumber(rel.rd_att, trigger.tgargs[1]);
    if (config_attr_num === SPI_ERROR_NOATTRIBUTE) {
      throw ereport(21, $c, 2831, 'tsvector_update_trigger')(errcode(50360452), errmsg("configuration column \"%s\" does not exist", trigger.tgargs[1]));
    }
    if (!IsBinaryCoercible(SPI_gettypeid(rel.rd_att, config_attr_num), REGCONFIGOID)) {
      throw ereport(21, $c, 2837, 'tsvector_update_trigger')(errcode(67141764), errmsg("column \"%s\" is not of regconfig type", trigger.tgargs[1]));
    }
    datum[0] = SPI_getbinval(rettuple, rel.rd_att, config_attr_num, isnull);
    if (isnull[0]) {
      throw ereport(21, $c, 2844, 'tsvector_update_trigger')(errcode(67108994), errmsg("configuration column \"%s\" must not be null", trigger.tgargs[1]));
    }
    cfgId = DatumGetObjectId(datum[0]);
  } else {
    let names: List = null;
    names = stringToQualifiedNameList(trigger.tgargs[1], null);
    // require a schema so that results are not search path dependent
    if (list_length(names) < 2) {
      throw ereport(21, $c, 2857, 'tsvector_update_trigger')(errcode(50856066), errmsg("text search configuration name \"%s\" must be schema-qualified", trigger.tgargs[1]));
    }
    cfgId = get_ts_config_oid(names, false);
  }
  const prs = new ParsedText();
  // initialize parse state
  prs.lenwords = 32;
  prs.curwords = 0;
  prs.pos = 0;
  prs.words = allocObjs(ParsedWord, prs.lenwords);
  // find all words in indexable column(s)
  for (i = 2; i < trigger.tgnargs; i++) {
    let numattr: number = 0;
    numattr = SPI_fnumber(rel.rd_att, trigger.tgargs[i]);
    if (numattr === SPI_ERROR_NOATTRIBUTE) {
      throw ereport(21, $c, 2877, 'tsvector_update_trigger')(errcode(50360452), errmsg("column \"%s\" does not exist", trigger.tgargs[i]));
    }
    if (!IsBinaryCoercible(SPI_gettypeid(rel.rd_att, numattr), TEXTOID)) {
      throw ereport(21, $c, 2882, 'tsvector_update_trigger')(errcode(67141764), errmsg("column \"%s\" is not of a character type", trigger.tgargs[i]));
    }
    if (bms_is_member(numattr - FirstLowInvalidHeapAttributeNumber, trigdata.tg_updatedcols)) {
      update_needed = true;
    }
    datum[0] = SPI_getbinval(rettuple, rel.rd_att, numattr, isnull);
    if (isnull[0]) {
      continue;
    }
    txt = pg_detoast_datum_packed(DatumGetPointer(datum[0]));
    parsetext(cfgId, prs, VARDATA_ANY(txt), VARSIZE_ANY_EXHDR(txt) | 0);
    if (!samePtr(txt, DatumGetPointer(datum[0]))) {
      pfree(txt);
    }
  }
  if (update_needed) {
    // make tsvector value
    datum[0] = TSVectorGetDatum(make_tsvector(prs));
    isnull[0] = false;
    // and insert it into tuple
    rettuple = heap_modify_tuple_by_cols(rettuple, rel.rd_att, 1, tsvector_attr_num, datum, isnull);
    pfree(DatumGetPointer(datum[0]));
  }
  return rettuple ?? 0;
}
