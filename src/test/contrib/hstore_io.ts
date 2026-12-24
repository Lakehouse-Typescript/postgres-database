// contrib/hstore/hstore_io.c
import { DatumGetHeapTupleHeader, heap_deform_tuple, heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { DecrTupleDescRefCount } from '../../backend/access/common/tupdesc.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgint, pq_getmsgtext, pq_sendtext } from '../../backend/libpq/pqformat.ts';
import { scanner_isspace } from '../../backend/parser/scansup.ts';
import { deconstruct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { domain_check } from '../../backend/utils/adt/domains.ts';
import { escape_json_with_len } from '../../backend/utils/adt/json.ts';
import { JsonbValueToJsonb, pushJsonbValue } from '../../backend/utils/adt/jsonb_util.ts';
import { numeric_in } from '../../backend/utils/adt/numeric.ts';
import { cstring_to_text_with_len } from '../../backend/utils/adt/varlena.ts';
import { getTypeInputInfo, getTypeOutputInfo, type_is_rowtype } from '../../backend/utils/cache/lsyscache.ts';
import { lookup_rowtype_tupdesc_domain } from '../../backend/utils/cache/typcache.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { DirectFunctionCall3Coll, InputFunctionCall, OutputFunctionCall, fmgr_info_cxt, get_fn_expr_argtype, pg_detoast_datum, pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { pg_mblen_cstr } from '../../backend/utils/mb/mbutils.ts';
import { pstrdup } from '../../backend/utils/mmgr/mcxt.ts';
import { IsValidJsonNumber } from '../../common/jsonapi.ts';
import { appendBinaryStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId } from '../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { FmgrInfo, Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { pq_sendint32 } from '../../include/libpq/pqformat.inline.ts';
import { T_ErrorSaveContext } from '../../include/nodes/nodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { JsonbInState, JsonbValue, WJB_BEGIN_OBJECT, WJB_END_OBJECT, WJB_KEY, WJB_VALUE, jbvBool, jbvNull, jbvNumeric, jbvString } from '../../include/utils/jsonb.ts';
import { MaxAllocSize } from '../../include/utils/memutils.ts';
import { DatumGetNumeric } from '../../include/utils/numeric.inline.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocObjs, allocOf, arrAt, charArray, elemAt, fieldBox, fillAs, indexOf, memOf, memcmp, memcpy, memmove, newArray, offOf, or64, ptrTo, readI32, reallocOf, struct, toInt8 } from '../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { palloc, pfree, repalloc } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { HEntry, HSTORE_MAX_KEY_LEN, HSTORE_MAX_VALUE_LEN, HStore, Pairs } from './hstore.ts';
import { hstoreUpgrade } from './hstore_compat.ts';
import { hstoreFindKey } from './hstore_op.ts';
import type { HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ErrorSaveContext } from '../../include/nodes/miscnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

export const GV_WAITVAL = 0;
export const GV_INESCVAL = 2;
export const GV_WAITESCIN = 3;
export const GV_INVAL = 1;
export const GV_WAITESCESCIN = 4;
export const WKEY = 0;
export const WEQ = 2;
export const WGT = 3;
export const WVAL = 1;
export const WDEL = 4;

export class HSParser extends Struct {
  begin: Ptr = null;
  ptr: Ptr = null;
  cur: Ptr = null;
  word: Ptr = null;
  wordlen: number = 0;
  escontext: Node = null;
  pairs: Pairs = null;
  pcur: number = 0;
  plen: number = 0;
  $copy(s: any): void { this.begin = s.begin; this.ptr = s.ptr; this.cur = s.cur; this.word = s.word; this.wordlen = s.wordlen; this.escontext = s.escontext; this.pairs = s.pairs; this.pcur = s.pcur; this.plen = s.plen; }
  $clear(): void { this.begin = null; this.ptr = null; this.cur = null; this.word = null; this.wordlen = 0; this.escontext = null; this.pairs = null; this.pcur = 0; this.plen = 0; }
  static at(p: HSParser, i: number): HSParser { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["begin", 0, "ptr", 0], ["ptr", 8, "ptr", 0], ["cur", 16, "ptr", 0], ["word", 24, "ptr", 0], ["wordlen", 32, "i32", 0], ["escontext", 40, "ptr", 0], ["pairs", 48, "ptr", 0], ["pcur", 56, "i32", 0], ["plen", 60, "i32", 0]];
}

/** structure to cache metadata needed for record I/O */
export class ColumnIOData extends Struct {
  column_type: Oid = 0;
  typiofunc$v: Oid = 0;
  typiofunc$p: Arr<Oid> = null;
  get typiofunc(): Oid { const p = this.typiofunc$p; return p === null ? this.typiofunc$v : p[0]; }
  set typiofunc(v: Oid) { const p = this.typiofunc$p; if (p === null) this.typiofunc$v = v; else p[0] = v; }
  get typiofunc$(): Arr<Oid> { return (this.typiofunc$p ??= fieldBox(this.typiofunc$v, "u32")); }
  typioparam$v: Oid = 0;
  typioparam$p: Arr<Oid> = null;
  get typioparam(): Oid { const p = this.typioparam$p; return p === null ? this.typioparam$v : p[0]; }
  set typioparam(v: Oid) { const p = this.typioparam$p; if (p === null) this.typioparam$v = v; else p[0] = v; }
  get typioparam$(): Arr<Oid> { return (this.typioparam$p ??= fieldBox(this.typioparam$v, "u32")); }
  proc: FmgrInfo = new FmgrInfo();
  $copy(s: any): void { this.column_type = s.column_type; this.typiofunc = s.typiofunc; this.typioparam = s.typioparam; this.proc.$set(s.proc); }
  $clear(): void { this.column_type = 0; this.typiofunc = 0; this.typioparam = 0; this.proc.$zero(); }
  static at(p: ColumnIOData, i: number): ColumnIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["column_type", 0, "u32", 0], ["typiofunc", 4, "u32", 0], ["typioparam", 8, "u32", 0], ["proc", 16, "obj", 0, () => FmgrInfo]];
}

export class RecordIOData extends Struct {
  record_type: Oid = 0;
  record_typmod: number = 0;
  /** opaque cache for domain checks */
  domain_info$v: any = null;
  domain_info$p: Arr<any> = null;
  get domain_info(): any { const p = this.domain_info$p; return p === null ? this.domain_info$v : p[0]; }
  set domain_info(v: any) { const p = this.domain_info$p; if (p === null) this.domain_info$v = v; else p[0] = v; }
  get domain_info$(): Arr<any> { return (this.domain_info$p ??= fieldBox(this.domain_info$v, "ptr")); }
  ncolumns: number = 0;
  columns: ColumnIOData[] = null;
  $copy(s: any): void { this.record_type = s.record_type; this.record_typmod = s.record_typmod; this.domain_info = s.domain_info; this.ncolumns = s.ncolumns; }
  $clear(): void { this.record_type = 0; this.record_typmod = 0; this.domain_info = null; this.ncolumns = 0; }
  static at(p: RecordIOData, i: number): RecordIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["record_type", 0, "u32", 0], ["record_typmod", 4, "i32", 0], ["domain_info", 8, "ptr", 0], ["ncolumns", 16, "i32", 0], ["columns", 24, "obj[]", -1, () => ColumnIOData]];
}

/** For error reports. */
const $c = 'hstore_io.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("hstore"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/** old names for C functions */
let pg_finfo_tconvert$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_tconvert(): Pg_finfo_record {
  return pg_finfo_tconvert$my_finfo;
}

export function tconvert(fcinfo: FunctionCallInfoBaseData): Datum {
  return hstore_from_text(fcinfo);
}

export function prssyntaxerror(state_: HSParser): boolean {
  errsave(state_.escontext, $c, 67, 'prssyntaxerror')?.(errcode(16801924), errmsg("syntax error in hstore, near \"%.*s\" at position %d", pg_mblen_cstr(state_.ptr), state_.ptr, state_.ptr.$o - state_.begin.$o | 0));
  // In soft error situation, return false as convenience for caller
  return false;
}

export function prseof(state_: HSParser): boolean {
  errsave(state_.escontext, $c, 81, 'prseof')?.(errcode(16801924), errmsg("syntax error in hstore: unexpected end of string"));
  // In soft error situation, return false as convenience for caller
  return false;
}

export function get_val(state_: HSParser, ignoreeq: boolean, escaped: Arr<boolean>): boolean {
  let st: number = GV_WAITVAL;
  state_.wordlen = 32;
  state_.cur = state_.word = palloc(state_.wordlen);
  escaped[0] = false;
  while (true) {
    if (st === GV_WAITVAL) {
      if (state_.ptr.$i8(0) === 34 /* '"' */) {
        escaped[0] = true;
        st = GV_INESCVAL;
      } else if (state_.ptr.$i8(0) === 0 /* \x0 */) {
        return false;
      } else if (state_.ptr.$i8(0) === 61 /* '=' */ && !ignoreeq) {
        return prssyntaxerror(state_);
      } else if (state_.ptr.$i8(0) === 92 /* '\' */) {
        st = GV_WAITESCIN;
      } else if (!scanner_isspace(toInt8(state_.ptr.$i8(0) & 0xff))) {
        state_.cur.$put(0, state_.ptr.$i8(0));
        state_.cur = state_.cur.$add(1);
        st = GV_INVAL;
      }
    } else if (st === GV_INVAL) {
      if (state_.ptr.$i8(0) === 92 /* '\' */) {
        st = GV_WAITESCIN;
      } else if (state_.ptr.$i8(0) === 61 /* '=' */ && !ignoreeq) {
        state_.ptr = state_.ptr.$add(-1);
        return true;
      } else if (state_.ptr.$i8(0) === 44 /* ',' */ && ignoreeq) {
        state_.ptr = state_.ptr.$add(-1);
        return true;
      } else if (scanner_isspace(toInt8(state_.ptr.$i8(0) & 0xff))) {
        return true;
      } else if (state_.ptr.$i8(0) === 0 /* \x0 */) {
        state_.ptr = state_.ptr.$add(-1);
        return true;
      } else {
        if (state_.cur.$o - state_.word.$o + 1 >= state_.wordlen) {
          const clen: number = state_.cur.$o - state_.word.$o | 0;
          state_.wordlen = state_.wordlen * 2;
          state_.word = repalloc(state_.word, state_.wordlen);
          state_.cur = state_.word.$add(clen);
        }
        state_.cur.$put(0, state_.ptr.$i8(0));
        state_.cur = state_.cur.$add(1);
      }
    } else if (st === GV_INESCVAL) {
      if (state_.ptr.$i8(0) === 92 /* '\' */) {
        st = GV_WAITESCESCIN;
      } else if (state_.ptr.$i8(0) === 34 /* '"' */) {
        return true;
      } else if (state_.ptr.$i8(0) === 0 /* \x0 */) {
        return prseof(state_);
      } else {
        if (state_.cur.$o - state_.word.$o + 1 >= state_.wordlen) {
          const clen: number = state_.cur.$o - state_.word.$o | 0;
          state_.wordlen = state_.wordlen * 2;
          state_.word = repalloc(state_.word, state_.wordlen);
          state_.cur = state_.word.$add(clen);
        }
        state_.cur.$put(0, state_.ptr.$i8(0));
        state_.cur = state_.cur.$add(1);
      }
    } else if (st === GV_WAITESCIN) {
      if (state_.ptr.$i8(0) === 0 /* \x0 */) {
        return prseof(state_);
      }
      if (state_.cur.$o - state_.word.$o + 1 >= state_.wordlen) {
        const clen: number = state_.cur.$o - state_.word.$o | 0;
        state_.wordlen = state_.wordlen * 2;
        state_.word = repalloc(state_.word, state_.wordlen);
        state_.cur = state_.word.$add(clen);
      }
      state_.cur.$put(0, state_.ptr.$i8(0));
      state_.cur = state_.cur.$add(1);
      st = GV_INVAL;
    } else if (st === GV_WAITESCESCIN) {
      if (state_.ptr.$i8(0) === 0 /* \x0 */) {
        return prseof(state_);
      }
      if (state_.cur.$o - state_.word.$o + 1 >= state_.wordlen) {
        const clen: number = state_.cur.$o - state_.word.$o | 0;
        state_.wordlen = state_.wordlen * 2;
        state_.word = repalloc(state_.word, state_.wordlen);
        state_.cur = state_.word.$add(clen);
      }
      state_.cur.$put(0, state_.ptr.$i8(0));
      state_.cur = state_.cur.$add(1);
      st = GV_INESCVAL;
    } else {
      throw elog(21, $c, 204, 'get_val')("unrecognized get_val state: %d", st);
    }
    state_.ptr = state_.ptr.$add(1);
  }
}

export function parse_hstore(state_: HSParser): boolean {
  let st: number = WKEY;
  const escaped = [false];
  state_.plen = 16;
  state_.pairs = allocObjs(Pairs, state_.plen);
  state_.pcur = 0;
  state_.ptr = state_.begin;
  state_.word = null;
  while (true) {
    if (st === WKEY) {
      if (!get_val(state_, false, escaped)) {
        if (state_.escontext !== null && state_.escontext.type === T_ErrorSaveContext && (state_.escontext as any as ErrorSaveContext).error_occurred) {
          return false;
        }
        return true; // EOF, all okay
      }
      if (state_.pcur >= state_.plen) {
        state_.plen = state_.plen * 2;
        state_.pairs = reallocOf(state_.pairs, Pairs, Pairs.$size * state_.plen);
      }
      if (!hstoreCheckKeyLength(state_.cur.$o - state_.word.$o, state_)) {
        return false;
      }
      Pairs.at(state_.pairs, state_.pcur).key = state_.word;
      Pairs.at(state_.pairs, state_.pcur).keylen = state_.cur.$o - state_.word.$o;
      Pairs.at(state_.pairs, state_.pcur).val = null;
      state_.word = null;
      st = WEQ;
    } else if (st === WEQ) {
      if (state_.ptr.$i8(0) === 61 /* '=' */) {
        st = WGT;
      } else if (state_.ptr.$i8(0) === 0 /* \x0 */) {
        return prseof(state_);
      } else if (!scanner_isspace(toInt8(state_.ptr.$i8(0) & 0xff))) {
        return prssyntaxerror(state_);
      }
    } else if (st === WGT) {
      if (state_.ptr.$i8(0) === 62 /* '>' */) {
        st = WVAL;
      } else if (state_.ptr.$i8(0) === 0 /* \x0 */) {
        return prseof(state_);
      } else {
        return prssyntaxerror(state_);
      }
    } else if (st === WVAL) {
      if (!get_val(state_, true, escaped)) {
        if (state_.escontext !== null && state_.escontext.type === T_ErrorSaveContext && (state_.escontext as any as ErrorSaveContext).error_occurred) {
          return false;
        }
        return prseof(state_);
      }
      if (!hstoreCheckValLength(state_.cur.$o - state_.word.$o, state_)) {
        return false;
      }
      Pairs.at(state_.pairs, state_.pcur).val = state_.word;
      Pairs.at(state_.pairs, state_.pcur).vallen = state_.cur.$o - state_.word.$o;
      Pairs.at(state_.pairs, state_.pcur).isnull = false;
      Pairs.at(state_.pairs, state_.pcur).needfree = true;
      if (state_.cur.$o - state_.word.$o === 4 && !escaped[0]) {
        state_.word.$put(4, 0 /* \x0 */);
        if (pg_strcasecmp(state_.word, $("null")) === 0) {
          Pairs.at(state_.pairs, state_.pcur).isnull = true;
        }
      }
      state_.word = null;
      state_.pcur++;
      st = WDEL;
    } else if (st === WDEL) {
      if (state_.ptr.$i8(0) === 44 /* ',' */) {
        st = WKEY;
      } else if (state_.ptr.$i8(0) === 0 /* \x0 */) {
        return true;
      } else if (!scanner_isspace(toInt8(state_.ptr.$i8(0) & 0xff))) {
        return prssyntaxerror(state_);
      }
    } else {
      throw elog(21, $c, 322, 'parse_hstore')("unrecognized parse_hstore state: %d", st);
    }
    state_.ptr = state_.ptr.$add(1);
  }
}

export function comparePairs(a: any, b: any): number {
  const pa: Pairs = a;
  const pb: Pairs = b;
  if (pa.keylen === pb.keylen) {
    const res: number = memcmp(pa.key, pb.key, pa.keylen);
    if (res) {
      return res;
    }
    // guarantee that needfree will be later
    if (pb.needfree === pa.needfree) {
      return 0;
    } else if (pa.needfree) {
      return 1;
    } else {
      return -1;
    }
  }
  return pa.keylen > pb.keylen ? 1 : -1;
}

/**
 * this code still respects pairs.needfree, even though in general
 * it should never be called in a context where anything needs freeing.
 * we keep it because (a) those calls are in a rare code path anyway,
 * and (b) who knows whether they might be needed by some caller.
 */
export function hstoreUniquePairs(a: Pairs, l: number, buflen: Arr<number>): number {
  let ptr: Pairs = null;
  let res: Pairs = null;
  buflen[0] = 0;
  if (l < 2) {
    if (l === 1) {
      buflen[0] = a.keylen + (a.isnull ? 0 : a.vallen) | 0;
    }
    return l;
  }
  pg_qsort(a, l, Pairs.$size, comparePairs);
  // We can't use qunique here because we have some clean-up code to run on
  // removed elements.
  ptr = Pairs.at(a, 1);
  res = a;
  while (indexOf(ptr) - indexOf(a) < l) {
    if (ptr.keylen === res.keylen && memcmp(ptr.key, res.key, res.keylen) === 0) {
      if (ptr.needfree) {
        pfree(ptr.key);
        if (ptr.val !== null) {
          pfree(ptr.val);
        }
      }
    } else {
      buflen[0] = buflen[0] + (res.keylen + (res.isnull ? 0 : res.vallen)) | 0;
      res = Pairs.at(res, 1);
      if (res !== ptr) {
        res.$set(ptr);
      }
    }
    ptr = Pairs.at(ptr, 1);
  }
  buflen[0] = buflen[0] + (res.keylen + (res.isnull ? 0 : res.vallen)) | 0;
  return indexOf(Pairs.at(res, 1)) - indexOf(a) | 0;
}

export function hstoreCheckKeyLen(len: number): number {
  if (len > HSTORE_MAX_KEY_LEN) {
    throw ereport(21, $c, 411, 'hstoreCheckKeyLen')(errcode(16777346), errmsg("string too long for hstore key"));
  }
  return len;
}

export function hstoreCheckKeyLength(len: number, state_: HSParser): boolean {
  if (len > HSTORE_MAX_KEY_LEN) {
    errsave(state_.escontext, $c, 421, 'hstoreCheckKeyLength')?.(errcode(16777346), errmsg("string too long for hstore key"));
    return false;
  }
  return true;
}

export function hstoreCheckValLen(len: number): number {
  if (len > HSTORE_MAX_VALUE_LEN) {
    throw ereport(21, $c, 431, 'hstoreCheckValLen')(errcode(16777346), errmsg("string too long for hstore value"));
  }
  return len;
}

export function hstoreCheckValLength(len: number, state_: HSParser): boolean {
  if (len > HSTORE_MAX_VALUE_LEN) {
    errsave(state_.escontext, $c, 441, 'hstoreCheckValLength')?.(errcode(16777346), errmsg("string too long for hstore value"));
    return false;
  }
  return true;
}

export function hstorePairs(pairs: Pairs, pcount: number, buflen: number): HStore {
  let $tmp: Ptr;
  let out: HStore = null;
  let entry: HEntry = null;
  let ptr$: Mem = null, ptr = 0;
  let buf: Ptr = null;
  let len: number = 0;
  let i: number = 0;
  len = pcount * 2 * HEntry.$size + HStore.$size + buflen | 0;
  out = HStore.palloc(len);
  SET_VARSIZE(out, len);
  out.size_ = (pcount >>> 0 | 0x80000000) >>> 0;
  if (pcount === 0) {
    return out;
  }
  entry = HEntry.of(HStore.at(out, 1));
  buf = (ptr$ = memOf($tmp = HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0)), ptr = offOf($tmp), $tmp);
  for (i = 0; i < pcount; i++) {
    memcpy(ptrTo(ptr$, ptr), Pairs.at(pairs, i).key, Pairs.at(pairs, i).keylen);
    ptr += Pairs.at(pairs, i).keylen;
    (entry = HEntry.at(entry, 1), HEntry.at(entry, -1)).entry = (ptr - buf.$o & 0x3fffffff) >>> 0;
    if (Pairs.at(pairs, i).isnull) {
      (entry = HEntry.at(entry, 1), HEntry.at(entry, -1)).entry = or64(ptr - buf.$o & 0x3fffffff, 0x40000000) >>> 0;
    } else {
      memcpy(ptrTo(ptr$, ptr), Pairs.at(pairs, i).val, Pairs.at(pairs, i).vallen);
      ptr += Pairs.at(pairs, i).vallen;
      (entry = HEntry.at(entry, 1), HEntry.at(entry, -1)).entry = (ptr - buf.$o & 0x3fffffff) >>> 0;
    }
  }
  {
    const _buflen: number = ptr - buf.$o | 0;
    if (pcount) {
      HEntry.of(HStore.at(out, 1)).entry = (HEntry.of(HStore.at(out, 1)).entry | 0x80000000) >>> 0;
    }
    if (pcount >>> 0 !== (out.size_ & 0xfffffff)) {
      out.size_ = (pcount >>> 0 | 0x80000000) >>> 0;
      memmove(HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0), buf, _buflen);
    }
    SET_VARSIZE(out, pcount * 2 * HEntry.$size + HStore.$size + _buflen);
  }
  return out;
}

let pg_finfo_hstore_in$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_in(): Pg_finfo_record {
  return pg_finfo_hstore_in$my_finfo;
}

export function hstore_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const buflen = [0];
  let out: HStore = null;
  const state_ = new HSParser();
  state_.begin = str;
  state_.escontext = escontext;
  if (!parse_hstore(state_)) {
    fcinfo.isnull = true;
    return 0;
  }
  state_.pcur = hstoreUniquePairs(state_.pairs, state_.pcur, buflen);
  out = hstorePairs(state_.pairs, state_.pcur, buflen[0]);
  return out ?? 0;
}

let pg_finfo_hstore_recv$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_recv(): Pg_finfo_record {
  return pg_finfo_hstore_recv$my_finfo;
}

export function hstore_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buflen = [0];
  let out: HStore = null;
  let pairs: Pairs = null;
  let i: number = 0;
  let pcount: number = 0;
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  pcount = pq_getmsgint(buf, 4) | 0;
  if (pcount === 0) {
    out = hstorePairs(null, 0, 0);
    return out ?? 0;
  }
  if (pcount < 0 || pcount > Math.trunc(MaxAllocSize / Pairs.$size)) {
    throw ereport(21, $c, 522, 'hstore_recv')(errcode(261), errmsg("number of pairs (%d) exceeds the maximum allowed (%d)", pcount, 26843545));
  }
  pairs = allocObjs(Pairs, pcount);
  for (i = 0; i < pcount; ++i) {
    let rawlen: number = pq_getmsgint(buf, 4) | 0;
    const len = [0];
    if (rawlen < 0) {
      throw ereport(21, $c, 534, 'hstore_recv')(errcode(67108994), errmsg("null value not allowed for hstore key"));
    }
    Pairs.at(pairs, i).key = pq_getmsgtext(buf, rawlen, len);
    Pairs.at(pairs, i).keylen = hstoreCheckKeyLen(len[0]);
    Pairs.at(pairs, i).needfree = true;
    rawlen = pq_getmsgint(buf, 4) | 0;
    if (rawlen < 0) {
      Pairs.at(pairs, i).val = null;
      Pairs.at(pairs, i).vallen = 0;
      Pairs.at(pairs, i).isnull = true;
    } else {
      Pairs.at(pairs, i).val = pq_getmsgtext(buf, rawlen, len);
      Pairs.at(pairs, i).vallen = hstoreCheckValLen(len[0]);
      Pairs.at(pairs, i).isnull = false;
    }
  }
  pcount = hstoreUniquePairs(pairs, pcount, buflen);
  out = hstorePairs(pairs, pcount, buflen[0]);
  return out ?? 0;
}

let pg_finfo_hstore_from_text$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_from_text(): Pg_finfo_record {
  return pg_finfo_hstore_from_text$my_finfo;
}

export function hstore_from_text(fcinfo: FunctionCallInfoBaseData): Datum {
  let key: Ptr = null;
  let val: Ptr = null;
  let out: HStore = null;
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  const p = new Pairs();
  p.needfree = false;
  key = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  p.key = VARDATA_ANY(key);
  p.keylen = hstoreCheckKeyLen(VARSIZE_ANY_EXHDR(key));
  if (fcinfo.args[1].isnull) {
    p.vallen = 0;
    p.isnull = true;
  } else {
    val = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
    p.val = VARDATA_ANY(val);
    p.vallen = hstoreCheckValLen(VARSIZE_ANY_EXHDR(val));
    p.isnull = false;
  }
  out = hstorePairs(p, 1, p.keylen + p.vallen | 0);
  return out ?? 0;
}

let pg_finfo_hstore_from_arrays$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_from_arrays(): Pg_finfo_record {
  return pg_finfo_hstore_from_arrays$my_finfo;
}

export function hstore_from_arrays(fcinfo: FunctionCallInfoBaseData): Datum {
  const buflen = [0];
  let out: HStore = null;
  let pairs: Pairs = null;
  const key_datums = [null] as Arr<Arr<Datum>>;
  const key_nulls = [null] as Arr<Arr<boolean>>;
  const key_count = [0];
  const value_datums = [null] as Arr<Arr<Datum>>;
  const value_nulls = [null] as Arr<Arr<boolean>>;
  const value_count = [0];
  let key_array: ArrayType = null;
  let value_array: ArrayType = null;
  let i: number = 0;
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  key_array = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  // must check >1 rather than != 1 because empty arrays have 0 dimensions,
  // not 1
  if (key_array.ndim > 1) {
    throw ereport(21, $c, 631, 'hstore_from_arrays')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  deconstruct_array_builtin(key_array, TEXTOID, key_datums, key_nulls, key_count);
  // see discussion in hstoreArrayToPairs()
  if (key_count[0] > Math.trunc(MaxAllocSize / Pairs.$size)) {
    throw ereport(21, $c, 639, 'hstore_from_arrays')(errcode(261), errmsg("number of pairs (%d) exceeds the maximum allowed (%d)", key_count[0], 26843545));
  }
  // value_array might be NULL
  if (fcinfo.args[1].isnull) {
    value_array = null;
    value_count[0] = key_count[0];
    value_datums[0] = null;
    value_nulls[0] = null;
  } else {
    value_array = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
    if (value_array.ndim > 1) {
      throw ereport(21, $c, 660, 'hstore_from_arrays')(errcode(352845954), errmsg("wrong number of array subscripts"));
    }
    if ((key_array.ndim > 0 || value_array.ndim > 0) && (key_array.ndim !== value_array.ndim || readI32(key_array.$add(ArrayType.$size)) !== readI32(value_array.$add(ArrayType.$size)) || readI32(key_array.$add(ArrayType.$size + (4 * key_array.ndim))) !== readI32(value_array.$add(ArrayType.$size + (4 * value_array.ndim))))) {
      throw ereport(21, $c, 668, 'hstore_from_arrays')(errcode(352845954), errmsg("arrays must have same bounds"));
    }
    deconstruct_array_builtin(value_array, TEXTOID, value_datums, value_nulls, value_count);
  }
  pairs = allocObjs(Pairs, key_count[0]);
  for (i = 0; i < key_count[0]; ++i) {
    if (key_nulls[0][i]) {
      throw ereport(21, $c, 682, 'hstore_from_arrays')(errcode(67108994), errmsg("null value not allowed for hstore key"));
    }
    if (value_nulls[0] === null || value_nulls[0][i]) {
      Pairs.at(pairs, i).key = VARDATA(DatumGetPointer(key_datums[0][i]));
      Pairs.at(pairs, i).val = null;
      Pairs.at(pairs, i).keylen = hstoreCheckKeyLen(VARSIZE(DatumGetPointer(key_datums[0][i])) - VARHDRSZ);
      Pairs.at(pairs, i).vallen = 4;
      Pairs.at(pairs, i).isnull = true;
      Pairs.at(pairs, i).needfree = false;
    } else {
      Pairs.at(pairs, i).key = VARDATA(DatumGetPointer(key_datums[0][i]));
      Pairs.at(pairs, i).val = VARDATA(DatumGetPointer(value_datums[0][i]));
      Pairs.at(pairs, i).keylen = hstoreCheckKeyLen(VARSIZE(DatumGetPointer(key_datums[0][i])) - VARHDRSZ);
      Pairs.at(pairs, i).vallen = hstoreCheckValLen(VARSIZE(DatumGetPointer(value_datums[0][i])) - VARHDRSZ);
      Pairs.at(pairs, i).isnull = false;
      Pairs.at(pairs, i).needfree = false;
    }
  }
  key_count[0] = hstoreUniquePairs(pairs, key_count[0], buflen);
  out = hstorePairs(pairs, key_count[0], buflen[0]);
  return out ?? 0;
}

let pg_finfo_hstore_from_array$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_from_array(): Pg_finfo_record {
  return pg_finfo_hstore_from_array$my_finfo;
}

export function hstore_from_array(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const ndims: number = in_array.ndim;
  let count: number = 0;
  const buflen = [0];
  let out: HStore = null;
  let pairs: Pairs = null;
  const in_datums = [null] as Arr<Arr<Datum>>;
  const in_nulls = [null] as Arr<Arr<boolean>>;
  const in_count = [0];
  let i: number = 0;
  switch (ndims) {
    case 0:
      out = hstorePairs(null, 0, 0);
      return out ?? 0;
    case 1:
      if (readI32(in_array.$add(ArrayType.$size)) % 2) {
        throw ereport(21, $c, 742, 'hstore_from_array')(errcode(352845954), errmsg("array must have even number of elements"));
      }
      break;
    case 2:
      if (arrAt(in_array.$add(ArrayType.$size), "i32")[1] !== 2) {
        throw ereport(21, $c, 749, 'hstore_from_array')(errcode(352845954), errmsg("array must have two columns"));
      }
      break;
    default:
      throw ereport(21, $c, 755, 'hstore_from_array')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  deconstruct_array_builtin(in_array, TEXTOID, in_datums, in_nulls, in_count);
  count = Math.trunc(in_count[0] / 2);
  // see discussion in hstoreArrayToPairs()
  if (count > Math.trunc(MaxAllocSize / Pairs.$size)) {
    throw ereport(21, $c, 766, 'hstore_from_array')(errcode(261), errmsg("number of pairs (%d) exceeds the maximum allowed (%d)", count, 26843545));
  }
  pairs = allocObjs(Pairs, count);
  for (i = 0; i < count; ++i) {
    if (in_nulls[0][i * 2]) {
      throw ereport(21, $c, 776, 'hstore_from_array')(errcode(67108994), errmsg("null value not allowed for hstore key"));
    }
    if (in_nulls[0][i * 2 + 1]) {
      Pairs.at(pairs, i).key = VARDATA(DatumGetPointer(in_datums[0][i * 2]));
      Pairs.at(pairs, i).val = null;
      Pairs.at(pairs, i).keylen = hstoreCheckKeyLen(VARSIZE(DatumGetPointer(in_datums[0][i * 2])) - VARHDRSZ);
      Pairs.at(pairs, i).vallen = 4;
      Pairs.at(pairs, i).isnull = true;
      Pairs.at(pairs, i).needfree = false;
    } else {
      Pairs.at(pairs, i).key = VARDATA(DatumGetPointer(in_datums[0][i * 2]));
      Pairs.at(pairs, i).val = VARDATA(DatumGetPointer(in_datums[0][i * 2 + 1]));
      Pairs.at(pairs, i).keylen = hstoreCheckKeyLen(VARSIZE(DatumGetPointer(in_datums[0][i * 2])) - VARHDRSZ);
      Pairs.at(pairs, i).vallen = hstoreCheckValLen(VARSIZE(DatumGetPointer(in_datums[0][i * 2 + 1])) - VARHDRSZ);
      Pairs.at(pairs, i).isnull = false;
      Pairs.at(pairs, i).needfree = false;
    }
  }
  count = hstoreUniquePairs(pairs, count, buflen);
  out = hstorePairs(pairs, count, buflen[0]);
  return out ?? 0;
}

// most of hstore_from_record is shamelessly swiped from record_out

// structure to cache metadata needed for record I/O

// this field is used only if target type is domain over composite:

/** opaque cache for domain checks */
let pg_finfo_hstore_from_record$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_from_record(): Pg_finfo_record {
  return pg_finfo_hstore_from_record$my_finfo;
}

export function hstore_from_record(fcinfo: FunctionCallInfoBaseData): Datum {
  let rec: HeapTupleHeaderData = null;
  const buflen = [0];
  let out: HStore = null;
  let pairs: Pairs = null;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupdesc: TupleDescData = null;
  let my_extra: RecordIOData = null;
  let ncolumns: number = 0;
  let i: number = 0;
  let j: number = 0;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  if (fcinfo.args[0].isnull) {
    const argtype: Oid = get_fn_expr_argtype(fcinfo.flinfo, 0);
    // We have no tuple to look at, so the only source of type info is the
    // argtype --- which might be domain over composite, but we don't care
    // here, since we have no need to be concerned about domain
    // constraints.  The lookup_rowtype_tupdesc_domain call below will
    // error out if we don't have a known composite type oid here.
    tupType = argtype;
    tupTypmod = -1;
    rec = null;
  } else {
    rec = DatumGetHeapTupleHeader(fcinfo.args[0].value);
    // Extract type info from the tuple itself -- this will work even for
    // anonymous record types.
    tupType = HeapTupleHeaderGetTypeId(rec);
    tupTypmod = HeapTupleHeaderGetTypMod(rec);
  }
  tupdesc = lookup_rowtype_tupdesc_domain(tupType, tupTypmod, false);
  ncolumns = tupdesc.natts;
  // We arrange to look up the needed I/O info just once per series of
  // calls, assuming the record type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.ncolumns !== ncolumns) {
    fcinfo.flinfo.fn_extra = allocOf(RecordIOData, 24 /* columns */ + ncolumns * ColumnIOData.$size);
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.record_type = InvalidOid;
    my_extra.record_typmod = 0;
  }
  if (my_extra.record_type !== tupType || my_extra.record_typmod !== tupTypmod) {
    fillAs(my_extra, "obj", 0, 24 /* columns */ + ncolumns * ColumnIOData.$size);
    my_extra.record_type = tupType;
    my_extra.record_typmod = tupTypmod;
    my_extra.ncolumns = ncolumns;
  } // thus, no overflow
  pairs = allocObjs(Pairs, ncolumns);
  if (rec) {
    const tuple = new HeapTupleData();
    // Build a temporary HeapTuple control structure
    tuple.t_len = HeapTupleHeaderGetDatumLength(rec);
    ItemPointerSetInvalid(tuple.t_self);
    tuple.t_tableOid = InvalidOid;
    tuple.t_data = rec;
    values = newArray<Datum>(ncolumns, 0);
    nulls = newArray(ncolumns, false);
    // Break down the tuple into fields
    heap_deform_tuple(tuple, tupdesc, values, nulls);
  } else {
    values = null;
    nulls = null;
  }
  for (i = 0, j = 0; i < ncolumns; ++i) {
    const column_info: ColumnIOData = my_extra.columns[i];
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    const column_type: Oid = att.atttypid;
    let value: Ptr = null;
    // Ignore dropped columns in datatype
    if (att.attisdropped) {
      continue;
    }
    Pairs.at(pairs, j).key = att.attname.data;
    Pairs.at(pairs, j).keylen = hstoreCheckKeyLen(strlen(att.attname.data));
    if (nulls === null || nulls[i]) {
      Pairs.at(pairs, j).val = null;
      Pairs.at(pairs, j).vallen = 4;
      Pairs.at(pairs, j).isnull = true;
      Pairs.at(pairs, j).needfree = false;
      ++j;
      continue;
    }
    // Convert the column value to text
    if (column_info.column_type !== column_type) {
      const typIsVarlena = [false];
      getTypeOutputInfo(column_type, column_info.typiofunc$, typIsVarlena);
      fmgr_info_cxt(column_info.typiofunc, column_info.proc, fcinfo.flinfo.fn_mcxt);
      column_info.column_type = column_type;
    }
    value = OutputFunctionCall(column_info.proc, values[i]);
    Pairs.at(pairs, j).val = value;
    Pairs.at(pairs, j).vallen = hstoreCheckValLen(strlen(value));
    Pairs.at(pairs, j).isnull = false;
    Pairs.at(pairs, j).needfree = false;
    ++j;
  }
  ncolumns = hstoreUniquePairs(pairs, j, buflen);
  out = hstorePairs(pairs, ncolumns, buflen[0]);
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
  return out ?? 0;
}

let pg_finfo_hstore_populate_record$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_populate_record(): Pg_finfo_record {
  return pg_finfo_hstore_populate_record$my_finfo;
}

export function hstore_populate_record(fcinfo: FunctionCallInfoBaseData): Datum {
  const argtype: Oid = get_fn_expr_argtype(fcinfo.flinfo, 0);
  let hs: HStore = null;
  let entries: HEntry = null;
  let ptr: Ptr = null;
  let rec: HeapTupleHeaderData = null;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupdesc: TupleDescData = null;
  let rettuple: HeapTupleData = null;
  let my_extra: RecordIOData = null;
  let ncolumns: number = 0;
  let i: number = 0;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  if (!type_is_rowtype(argtype)) {
    throw ereport(21, $c, 1013, 'hstore_populate_record')(errcode(67141764), errmsg("first argument must be a rowtype"));
  }
  if (fcinfo.args[0].isnull) {
    if (fcinfo.args[1].isnull) {
      fcinfo.isnull = true;
      return 0;
    }
    rec = null;
    // We have no tuple to look at, so the only source of type info is the
    // argtype.  The lookup_rowtype_tupdesc_domain call below will error
    // out if we don't have a known composite type oid here.
    tupType = argtype;
    tupTypmod = -1;
  } else {
    rec = DatumGetHeapTupleHeader(fcinfo.args[0].value);
    if (fcinfo.args[1].isnull) {
      return rec ?? 0;
    }
    // Extract type info from the tuple itself -- this will work even for
    // anonymous record types.
    tupType = HeapTupleHeaderGetTypeId(rec);
    tupTypmod = HeapTupleHeaderGetTypMod(rec);
  }
  hs = hstoreUpgrade(fcinfo.args[1].value);
  entries = HEntry.of(HStore.at(hs, 1));
  ptr = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
  // if the input hstore is empty, we can only skip the rest if we were
  // passed in a non-null record, since otherwise there may be issues with
  // domain nulls.
  if ((hs.size_ & 0xfffffff) === 0 && rec !== null) {
    return rec ?? 0;
  }
  // Lookup the input record's tupdesc.  For the moment, we don't worry
  // about whether it is a domain over composite.
  tupdesc = lookup_rowtype_tupdesc_domain(tupType, tupTypmod, false);
  ncolumns = tupdesc.natts;
  const tuple = new HeapTupleData();
  if (rec) {
    // Build a temporary HeapTuple control structure
    tuple.t_len = HeapTupleHeaderGetDatumLength(rec);
    ItemPointerSetInvalid(tuple.t_self);
    tuple.t_tableOid = InvalidOid;
    tuple.t_data = rec;
  }
  // We arrange to look up the needed I/O info just once per series of
  // calls, assuming the record type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null || my_extra.ncolumns !== ncolumns) {
    fcinfo.flinfo.fn_extra = allocOf(RecordIOData, 24 /* columns */ + ncolumns * ColumnIOData.$size);
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.record_type = InvalidOid;
    my_extra.record_typmod = 0;
    my_extra.domain_info = null;
  }
  if (my_extra.record_type !== tupType || my_extra.record_typmod !== tupTypmod) {
    fillAs(my_extra, "obj", 0, 24 /* columns */ + ncolumns * ColumnIOData.$size);
    my_extra.record_type = tupType;
    my_extra.record_typmod = tupTypmod;
    my_extra.ncolumns = ncolumns;
  }
  values = newArray<Datum>(ncolumns, 0);
  nulls = newArray(ncolumns, false);
  if (rec) {
    // Break down the tuple into fields
    heap_deform_tuple(tuple, tupdesc, values, nulls);
  } else {
    for (i = 0; i < ncolumns; ++i) {
      values[i] = 0;
      nulls[i] = true;
    }
  }
  for (i = 0; i < ncolumns; ++i) {
    const column_info: ColumnIOData = my_extra.columns[i];
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    const column_type: Oid = att.atttypid;
    let value: Ptr = null;
    let idx: number = 0;
    let vallen: number = 0;
    // Ignore dropped columns in datatype
    if (att.attisdropped) {
      nulls[i] = true;
      continue;
    }
    idx = hstoreFindKey(hs, null, att.attname.data, strlen(att.attname.data) | 0);
    // we can't just skip here if the key wasn't found since we might have
    // a domain to deal with. If we were passed in a non-null record
    // datum, we assume that the existing values are valid (if they're
    // not, then it's not our fault), but if we were passed in a null,
    // then every field which we don't populate needs to be run through
    // the input function just in case it's a domain type.
    if (idx < 0 && rec !== null) {
      continue;
    }
    // Prepare to convert the column value from text
    if (column_info.column_type !== column_type) {
      getTypeInputInfo(column_type, column_info.typiofunc$, column_info.typioparam$);
      fmgr_info_cxt(column_info.typiofunc, column_info.proc, fcinfo.flinfo.fn_mcxt);
      column_info.column_type = column_type;
    }
    if (idx < 0 || (HEntry.at(entries, 2 * idx + 1).entry & 0x40000000) !== 0) {
      // need InputFunctionCall to happen even for nulls, so that domain
      // checks are done
      values[i] = InputFunctionCall(column_info.proc, null, column_info.typioparam, att.atttypmod);
      nulls[i] = true;
    } else {
      vallen = ((HEntry.at(entries, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * idx + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * idx + 1), -1).entry & 0x3fffffff)) >>> 0) | 0;
      value = palloc(1 + vallen);
      memcpy(value, ptr.$add((HEntry.at(entries, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * idx + 1), -1).entry & 0x3fffffff), vallen);
      value.$m.i8[value.$o + vallen] = 0;
      values[i] = InputFunctionCall(column_info.proc, value, column_info.typioparam, att.atttypmod);
      nulls[i] = false;
    }
  }
  rettuple = heap_form_tuple(tupdesc, values, nulls);
  // If the target type is domain over composite, all we know at this point
  // is that we've made a valid value of the base composite type.  Must
  // check domain constraints before deciding we're done.
  if (argtype !== tupdesc.tdtypeid) {
    domain_check(HeapTupleGetDatum(rettuple), false, argtype, my_extra.domain_info$, fcinfo.flinfo.fn_mcxt);
  }
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
  return HeapTupleGetDatum(rettuple);
}

export function cpw(dst_in: Ptr, src: Ptr, len: number): Ptr {
  let dst$ = memOf(dst_in), dst = offOf(dst_in);
  let ptr$: Mem = memOf(src), ptr = offOf(src);
  while (ptr - src.$o < len) {
    if (ptr$.i8[ptr] === 34 /* '"' */ || ptr$.i8[ptr] === 92 /* '\' */) {
      dst$.i8[dst++] = 92 /* '\' */;
    }
    dst$.i8[dst++] = ptr$.i8[ptr++];
  }
  return ptrTo(dst$, dst);
}

let pg_finfo_hstore_out$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_out(): Pg_finfo_record {
  return pg_finfo_hstore_out$my_finfo;
}

export function hstore_out(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const in_: HStore = hstoreUpgrade(fcinfo.args[0].value);
  let buflen: number = 0;
  let i: number = 0;
  const count: number = in_.size_ & 0xfffffff | 0;
  let out: Ptr = null;
  let ptr$: Mem = null, ptr = 0;
  const base: Ptr = HEntry.at(HEntry.of(HStore.at(in_, 1)), Math.imul(in_.size_ & 0xfffffff, 2) >>> 0);
  const entries: HEntry = HEntry.of(HStore.at(in_, 1));
  if (count === 0) {
    return CStringGetDatum(pstrdup($("")));
  }
  buflen = 0;
  // this loop overestimates due to pessimistic assumptions about escaping,
  // so very large hstore values can't be output. this could be fixed, but
  // many other data types probably have the same issue. This replaced code
  // that used the original varlena size for calculations, which was wrong
  // in some subtle ways.
  for (i = 0; i < count; i++) {
    // include "" and => and comma-space
    buflen = ((buflen >>> 0) + ((6 + (Math.imul(2, (HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) >>> 0)) >>> 0)) >>> 0 | 0;
    // include "" only if nonnull
    buflen = ((buflen >>> 0) + ((2 + ((HEntry.at(entries, 2 * i + 1).entry & 0x40000000) !== 0 ? 2 : Math.imul(2, (HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) >>> 0)) >>> 0)) >>> 0 | 0;
  }
  out = (ptr$ = memOf($tmp = palloc(buflen)), ptr = offOf($tmp), $tmp);
  for (i = 0; i < count; i++) {
    ptr$.i8[ptr++] = 34 /* '"' */;
    ptr$ = memOf($tmp = cpw(ptrTo(ptr$, ptr), base.$add((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0)), ptr = offOf($tmp);
    ptr$.i8[ptr++] = 34 /* '"' */;
    ptr$.i8[ptr++] = 61 /* '=' */;
    ptr$.i8[ptr++] = 62 /* '>' */;
    if ((HEntry.at(entries, 2 * i + 1).entry & 0x40000000) !== 0) {
      ptr$.i8[ptr++] = 78 /* 'N' */;
      ptr$.i8[ptr++] = 85 /* 'U' */;
      ptr$.i8[ptr++] = 76 /* 'L' */;
      ptr$.i8[ptr++] = 76 /* 'L' */;
    } else {
      ptr$.i8[ptr++] = 34 /* '"' */;
      ptr$ = memOf($tmp = cpw(ptrTo(ptr$, ptr), base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0)), ptr = offOf($tmp);
      ptr$.i8[ptr++] = 34 /* '"' */;
    }
    if (i + 1 !== count) {
      ptr$.i8[ptr++] = 44 /* ',' */;
      ptr$.i8[ptr++] = 32 /* ' ' */;
    }
  }
  ptr$.i8[ptr] = 0 /* \x0 */;
  return CStringGetDatum(out);
}

let pg_finfo_hstore_send$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_send(): Pg_finfo_record {
  return pg_finfo_hstore_send$my_finfo;
}

export function hstore_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: HStore = hstoreUpgrade(fcinfo.args[0].value);
  let i: number = 0;
  const count: number = in_.size_ & 0xfffffff | 0;
  const base: Ptr = HEntry.at(HEntry.of(HStore.at(in_, 1)), Math.imul(in_.size_ & 0xfffffff, 2) >>> 0);
  const entries: HEntry = HEntry.of(HStore.at(in_, 1));
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, count >>> 0);
  for (i = 0; i < count; i++) {
    const keylen: number = ((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0;
    pq_sendint32(buf, keylen >>> 0);
    pq_sendtext(buf, base.$add((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff), keylen);
    if ((HEntry.at(entries, 2 * i + 1).entry & 0x40000000) !== 0) {
      pq_sendint32(buf, 4294967295);
    } else {
      const vallen: number = ((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0;
      pq_sendint32(buf, vallen >>> 0);
      pq_sendtext(buf, base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff), vallen);
    }
  }
  return pq_endtypsend(buf) ?? 0;
}

/**
 * hstore_to_json_loose
 *
 * This is a heuristic conversion to json which treats
 * 't' and 'f' as booleans and strings that look like numbers as numbers,
 * as long as they don't start with a leading zero followed by another digit
 * (think zip codes or phone numbers starting with 0).
 */
let pg_finfo_hstore_to_json_loose$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_to_json_loose(): Pg_finfo_record {
  return pg_finfo_hstore_to_json_loose$my_finfo;
}

export function hstore_to_json_loose(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: HStore = hstoreUpgrade(fcinfo.args[0].value);
  let i: number = 0;
  const count: number = in_.size_ & 0xfffffff | 0;
  const base: Ptr = HEntry.at(HEntry.of(HStore.at(in_, 1)), Math.imul(in_.size_ & 0xfffffff, 2) >>> 0);
  const entries: HEntry = HEntry.of(HStore.at(in_, 1));
  if (count === 0) {
    return cstring_to_text_with_len($("{}"), 2) ?? 0;
  }
  const dst = new StringInfoData();
  initStringInfo(dst);
  appendStringInfoChar(dst, 123 /* '{' */);
  for (i = 0; i < count; i++) {
    escape_json_with_len(dst, base.$add((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0);
    appendStringInfoString(dst, $(": "));
    if ((HEntry.at(entries, 2 * i + 1).entry & 0x40000000) !== 0) {
      appendStringInfoString(dst, $("null"));
    // guess that values of 't' or 'f' are booleans
    } else if (((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) === 1 && base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff).$i8(0) === 116 /* 't' */) {
      appendStringInfoString(dst, $("true"));
    } else if (((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) === 1 && base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff).$i8(0) === 102 /* 'f' */) {
      appendStringInfoString(dst, $("false"));
    } else {
      const str: Ptr = base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff);
      const len: number = ((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0;
      if (IsValidJsonNumber(str, len)) {
        appendBinaryStringInfo(dst, str, len);
      } else {
        escape_json_with_len(dst, str, len);
      }
    }
    if (i + 1 !== count) {
      appendStringInfoString(dst, $(", "));
    }
  }
  appendStringInfoChar(dst, 125 /* '}' */);
  return cstring_to_text_with_len(dst.data, dst.len) ?? 0;
}

let pg_finfo_hstore_to_json$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_to_json(): Pg_finfo_record {
  return pg_finfo_hstore_to_json$my_finfo;
}

export function hstore_to_json(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: HStore = hstoreUpgrade(fcinfo.args[0].value);
  let i: number = 0;
  const count: number = in_.size_ & 0xfffffff | 0;
  const base: Ptr = HEntry.at(HEntry.of(HStore.at(in_, 1)), Math.imul(in_.size_ & 0xfffffff, 2) >>> 0);
  const entries: HEntry = HEntry.of(HStore.at(in_, 1));
  if (count === 0) {
    return cstring_to_text_with_len($("{}"), 2) ?? 0;
  }
  const dst = new StringInfoData();
  initStringInfo(dst);
  appendStringInfoChar(dst, 123 /* '{' */);
  for (i = 0; i < count; i++) {
    escape_json_with_len(dst, base.$add((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0);
    appendStringInfoString(dst, $(": "));
    if ((HEntry.at(entries, 2 * i + 1).entry & 0x40000000) !== 0) {
      appendStringInfoString(dst, $("null"));
    } else {
      escape_json_with_len(dst, base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0);
    }
    if (i + 1 !== count) {
      appendStringInfoString(dst, $(", "));
    }
  }
  appendStringInfoChar(dst, 125 /* '}' */);
  return cstring_to_text_with_len(dst.data, dst.len) ?? 0;
}

let pg_finfo_hstore_to_jsonb$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_to_jsonb(): Pg_finfo_record {
  return pg_finfo_hstore_to_jsonb$my_finfo;
}

export function hstore_to_jsonb(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: HStore = hstoreUpgrade(fcinfo.args[0].value);
  let i: number = 0;
  const count: number = in_.size_ & 0xfffffff | 0;
  const base: Ptr = HEntry.at(HEntry.of(HStore.at(in_, 1)), Math.imul(in_.size_ & 0xfffffff, 2) >>> 0);
  const entries: HEntry = HEntry.of(HStore.at(in_, 1));
  const state_ = new JsonbInState();
  pushJsonbValue(state_, WJB_BEGIN_OBJECT, null);
  for (i = 0; i < count; i++) {
    const key = new JsonbValue();
    key.type = jbvString;
    key.val.string.len = ((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0;
    key.val.string.val = base.$add((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff);
    pushJsonbValue(state_, WJB_KEY, key);
    const val = new JsonbValue();
    if ((HEntry.at(entries, 2 * i + 1).entry & 0x40000000) !== 0) {
      val.type = jbvNull;
    } else {
      val.type = jbvString;
      val.val.string.len = ((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0;
      val.val.string.val = base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff);
    }
    pushJsonbValue(state_, WJB_VALUE, val);
  }
  pushJsonbValue(state_, WJB_END_OBJECT, null);
  return JsonbValueToJsonb(state_.result) ?? 0;
}

let pg_finfo_hstore_to_jsonb_loose$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_to_jsonb_loose(): Pg_finfo_record {
  return pg_finfo_hstore_to_jsonb_loose$my_finfo;
}

export function hstore_to_jsonb_loose(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: HStore = hstoreUpgrade(fcinfo.args[0].value);
  let i: number = 0;
  const count: number = in_.size_ & 0xfffffff | 0;
  const base: Ptr = HEntry.at(HEntry.of(HStore.at(in_, 1)), Math.imul(in_.size_ & 0xfffffff, 2) >>> 0);
  const entries: HEntry = HEntry.of(HStore.at(in_, 1));
  const tmp = new StringInfoData();
  initStringInfo(tmp);
  const state_ = new JsonbInState();
  pushJsonbValue(state_, WJB_BEGIN_OBJECT, null);
  for (i = 0; i < count; i++) {
    const key = new JsonbValue();
    key.type = jbvString;
    key.val.string.len = ((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0;
    key.val.string.val = base.$add((HEntry.at(entries, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i), -1).entry & 0x3fffffff);
    pushJsonbValue(state_, WJB_KEY, key);
    const val = new JsonbValue();
    if ((HEntry.at(entries, 2 * i + 1).entry & 0x40000000) !== 0) {
      val.type = jbvNull;
    // guess that values of 't' or 'f' are booleans
    } else if (((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) === 1 && base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff).$i8(0) === 116 /* 't' */) {
      val.type = jbvBool;
      val.val.boolean = true;
    } else if (((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) === 1 && base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff).$i8(0) === 102 /* 'f' */) {
      val.type = jbvBool;
      val.val.boolean = false;
    } else {
      resetStringInfo(tmp);
      appendBinaryStringInfo(tmp, base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0);
      if (IsValidJsonNumber(tmp.data, tmp.len)) {
        let numd: Datum = 0;
        val.type = jbvNumeric;
        numd = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(tmp.data), ObjectIdGetDatum(0), Int32GetDatum(-1));
        val.val.numeric = DatumGetNumeric(numd);
      } else {
        val.type = jbvString;
        val.val.string.len = ((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0;
        val.val.string.val = base.$add((HEntry.at(entries, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * i + 1), -1).entry & 0x3fffffff);
      }
    }
    pushJsonbValue(state_, WJB_VALUE, val);
  }
  pushJsonbValue(state_, WJB_END_OBJECT, null);
  return JsonbValueToJsonb(state_.result) ?? 0;
}
