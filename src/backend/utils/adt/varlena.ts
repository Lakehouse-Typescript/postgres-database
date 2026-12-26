// varlena.c
//   Functions for the variable-length built-in types.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/varlena.c
import { toast_datum_size, toast_raw_datum_size } from '../../access/common/detoast.ts';
import { toast_get_compression_id } from '../../access/common/toast_compression.ts';
import { AggCheckCallContext } from '../../executor/nodeAgg.ts';
import { addHyperLogLog, estimateHyperLogLog, initHyperLogLog } from '../../lib/hyperloglog.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgbytes, pq_getmsgend, pq_getmsgint, pq_getmsgtext, pq_sendbytes, pq_sendtext } from '../../libpq/pqformat.ts';
import { lappend, list_free } from '../../nodes/list.ts';
import { makeString } from '../../nodes/value.ts';
import { downcase_truncate_identifier, scanner_isspace, truncate_identifier } from '../../parser/scansup.ts';
import { pg_regerror } from '../../regex/regerror.ts';
import { pg_regexec } from '../../regex/regexec.ts';
import { accumArrayResult, construct_empty_array, deconstruct_array, makeArrayResult } from './arrayfuncs.ts';
import { ArrayGetNItems } from './arrayutils.ts';
import { pg_strtoint32 } from './numutils.ts';
import { pg_icu_unicode_version, pg_newlocale_from_collation, pg_strncoll, pg_strxfrm, pg_strxfrm_enabled, pg_strxfrm_prefix, pg_strxfrm_prefix_enabled } from './pg_locale.ts';
import { quote_literal_cstr } from './quote.ts';
import { RE_compile_and_cache } from './regexp.ts';
import { quote_identifier } from './ruleutils.ts';
import { bpchartruelen } from './varchar.ts';
import { getTypeOutputInfo, get_type_io_data, get_typlen, get_typlenbyvalalign } from '../cache/lsyscache.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall2Coll, OutputFunctionCall, fmgr_info, fmgr_info_cxt, get_fn_expr_argtype, get_fn_expr_variadic, pg_detoast_datum, pg_detoast_datum_packed, pg_detoast_datum_slice } from '../fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../fmgr/funcapi.ts';
import { GetDatabaseEncoding, pg_database_encoding_max_length, pg_mb2wchar_with_len, pg_mbcharcliplen, pg_mbcliplen, pg_mblen_range, pg_mblen_unbounded, pg_mblen_with_len, pg_mbstrlen, pg_mbstrlen_with_len, pg_unicode_to_server } from '../mb/mbutils.ts';
import { CurrentMemoryContext, pstrdup } from '../mmgr/mcxt.ts';
import { ssup_datum_unsigned_cmp, trace_sort } from '../sort/tuplesort.ts';
import { tuplestore_putvalues } from '../sort/tuplestore.ts';
import { appendBinaryStringInfo, appendStringInfo, appendStringInfoChar, appendStringInfoSpaces, appendStringInfoString, initStringInfo, makeStringInfo } from '../../../common/stringinfo.ts';
import { unicode_category } from '../../../common/unicode_category.ts';
import { unicode_is_normalized_quickcheck, unicode_normalize } from '../../../common/unicode_norm.ts';
import { pg_utf_mblen_private } from '../../../common/wchar.ts';
import { TOAST_INVALID_COMPRESSION_ID, TOAST_LZ4_COMPRESSION_ID, TOAST_PGLZ_COMPRESSION_ID } from '../../../include/access/toast_compression.ts';
import { typalign_to_alignby } from '../../../include/access/tupmacs.inline.ts';
import { NameData, PG_INT32_MAX, VARHDRSZ } from '../../../include/c.ts';
import { C_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { BPCHAROID, INT2OID, INT4OID, NAMEOID, TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { hash_any, hash_uint32 } from '../../../include/common/hashfn.inline.ts';
import { PG_U_UNASSIGNED } from '../../../include/common/unicode_category.ts';
import { UNICODE_NFC, UNICODE_NFD, UNICODE_NFKC, UNICODE_NFKD, UNICODE_NORM_QC_NO, UNICODE_NORM_QC_YES } from '../../../include/common/unicode_norm.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { MAT_SRF_USE_EXPECTED_DESC } from '../../../include/funcapi.ts';
import { hyperLogLogState } from '../../../include/lib/hyperloglog.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { initReadOnlyStringInfo } from '../../../include/lib/stringinfo.inline.ts';
import { pq_sendint } from '../../../include/libpq/pqformat.inline.ts';
import { PG_UTF8 } from '../../../include/mb/pg_wchar.ts';
import { is_utf16_surrogate_first, is_utf16_surrogate_second, is_valid_unicode_codepoint, surrogate_pair_to_codepoint, unicode_to_utf8, utf8_to_unicode } from '../../../include/mb/pg_wchar.inline.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { MAXPGPATH, NAMEDATALEN, PG_CACHE_LINE_SIZE } from '../../../include/pg_config_manual.ts';
import { pg_bswap64 } from '../../../include/port/pg_bswap.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { REG_NOMATCH, REG_NOSUB, REG_OKAY, pg_regmatch_t } from '../../../include/regex/regex.ts';
import { INT_MIN, _ISxdigit } from '../../../include/system.ts';
import { ArrayMetaState, ArrayType } from '../../../include/utils/array.ts';
import { IOFunc_output } from '../../../include/utils/lsyscache.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { varatt_external } from '../../../include/varatt.ts';
import { canonicalize_path } from '../../../port/path.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, addrOf, alignDown, alignPtr, allocArray, allocObjs, arrAt, asArr, byteBox, bytesOf, compareAs, copyText, elemAt, fieldRef, firstOf, memOf, memcmp, memcpy, memmove, memset, newArray, newBytes, numbers, offOf, ptrTo, samePtr, setArr, subArr, toInt8, typed, zeroArr } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt16, DatumGetInt32, DatumGetInt64, DatumGetName, DatumGetPointer, DatumGetUInt32, DatumGetUInt64, Int32GetDatum, NameGetDatum, ObjectIdGetDatum, SET_VARSIZE, UInt64GetDatum, VARATT_IS_COMPRESSED, VARATT_IS_EXTERNAL, VARATT_IS_EXTERNAL_ONDISK, VARDATA, VARDATA_ANY, VARDATA_EXTERNAL, VARSIZE_ANY, VARSIZE_ANY_EXHDR, fetch_att, inlineEqual, keyHash, shortKey } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { __ctype_b_loc, memchr, strchr, strlen, strncmp, strncpy } from '../../../runtime/libc.ts';
import { MemoryContextAlloc, palloc, pfree, repalloc } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { Tuplestorestate } from '../sort/tuplestore.ts';
import type { ToastCompressionId } from '../../../include/access/toast_compression.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { UnicodeNormalizationForm, UnicodeNormalizationQC } from '../../../include/common/unicode_norm.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { pg_wchar } from '../../../include/mb/pg_wchar.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { pg_regex_t } from '../../../include/regex/regex.ts';
import type { ArrayBuildState } from '../../../include/utils/array.ts';
import type { pg_locale_struct } from '../../../include/utils/pg_locale.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';
import type { ClosestMatchState } from '../../../include/utils/varlena.ts';

export const TEXTBUFLEN = 1024;
export const TEXT_FORMAT_FLAG_MINUS = 1;
export const MAX_LEVENSHTEIN_STRLEN = 255;
export const START_COLUMN = 0;

/** State for text_position_* functions. */
export class TextPositionState extends Struct {
  /** collation used for substring matching */
  locale: pg_locale_struct = null;
  /** need to check char boundaries? */
  is_multibyte_char_in_char: boolean = false;
  /** find longest possible substring? */
  greedy: boolean = false;
  /** haystack string */
  str1: Ptr = null;
  /** needle string */
  str2: Ptr = null;
  /** string lengths in bytes */
  len1: number = 0;
  len2: number = 0;
  /** mask for ANDing with skiptable subscripts */
  skiptablemask: number = 0;
  /** skip distance for given mismatched char */
  skiptable: Arr<number> = numbers(Int32Array, 256);
  /** pointer to last match in 'str1' */
  last_match: Ptr = null;
  /** length of last match */
  last_match_len: number = 0;
  /** same but for internal use */
  last_match_len_tmp: number = 0;
  /** pointer within original haystack string */
  refpoint: Ptr = null;
  /** 0-based character offset of the same point */
  refpos: number = 0;
  $copy(s: any): void { this.locale = s.locale; this.is_multibyte_char_in_char = s.is_multibyte_char_in_char; this.greedy = s.greedy; this.str1 = s.str1; this.str2 = s.str2; this.len1 = s.len1; this.len2 = s.len2; this.skiptablemask = s.skiptablemask; setArr(this.skiptable, s.skiptable, 256); this.last_match = s.last_match; this.last_match_len = s.last_match_len; this.last_match_len_tmp = s.last_match_len_tmp; this.refpoint = s.refpoint; this.refpos = s.refpos; }
  $clear(): void { this.locale = null; this.is_multibyte_char_in_char = false; this.greedy = false; this.str1 = null; this.str2 = null; this.len1 = 0; this.len2 = 0; this.skiptablemask = 0; zeroArr(this.skiptable, "i32", 256, null); this.last_match = null; this.last_match_len = 0; this.last_match_len_tmp = 0; this.refpoint = null; this.refpos = 0; }
  static at(p: TextPositionState, i: number): TextPositionState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1104;
  static $layout: Layout = [["locale", 0, "ptr", 0], ["is_multibyte_char_in_char", 8, "bool", 0], ["greedy", 9, "bool", 0], ["str1", 16, "ptr", 0], ["str2", 24, "ptr", 0], ["len1", 32, "i32", 0], ["len2", 36, "i32", 0], ["skiptablemask", 40, "i32", 0], ["skiptable", 44, "i32[]", 256], ["last_match", 1072, "ptr", 0], ["last_match_len", 1080, "i32", 0], ["last_match_len_tmp", 1084, "i32", 0], ["refpoint", 1088, "ptr", 0], ["refpos", 1096, "i32", 0]];
}

export class VarStringSortSupport extends Struct {
  buf1: Ptr = null;
  /** 2nd string, or abbreviation strxfrm() buf */
  buf2: Ptr = null;
  /** Allocated length of buf1 */
  buflen1: number = 0;
  /** Allocated length of buf2 */
  buflen2: number = 0;
  /** Length of last buf1 string/strxfrm() input */
  last_len1: number = 0;
  /** Length of last buf2 string/strxfrm() blob */
  last_len2: number = 0;
  /** Last comparison result (cache) */
  last_returned: number = 0;
  /** Does buf2 contain strxfrm() blob, etc? */
  cache_blob: boolean = false;
  collate_c: boolean = false;
  /** Actual datatype (text/bpchar/name) */
  typid: Oid = 0;
  /** Abbreviated key cardinality state */
  abbr_card: hyperLogLogState = new hyperLogLogState();
  /** Full key cardinality state */
  full_card: hyperLogLogState = new hyperLogLogState();
  /** Required cardinality proportion */
  prop_card: number = 0;
  locale: pg_locale_struct = null;
  $copy(s: any): void { this.buf1 = s.buf1; this.buf2 = s.buf2; this.buflen1 = s.buflen1; this.buflen2 = s.buflen2; this.last_len1 = s.last_len1; this.last_len2 = s.last_len2; this.last_returned = s.last_returned; this.cache_blob = s.cache_blob; this.collate_c = s.collate_c; this.typid = s.typid; this.abbr_card.$set(s.abbr_card); this.full_card.$set(s.full_card); this.prop_card = s.prop_card; this.locale = s.locale; }
  $clear(): void { this.buf1 = null; this.buf2 = null; this.buflen1 = 0; this.buflen2 = 0; this.last_len1 = 0; this.last_len2 = 0; this.last_returned = 0; this.cache_blob = false; this.collate_c = false; this.typid = 0; this.abbr_card.$zero(); this.full_card.$zero(); this.prop_card = 0; this.locale = null; }
  static at(p: VarStringSortSupport, i: number): VarStringSortSupport { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["buf1", 0, "ptr", 0], ["buf2", 8, "ptr", 0], ["buflen1", 16, "i32", 0], ["buflen2", 20, "i32", 0], ["last_len1", 24, "i32", 0], ["last_len2", 28, "i32", 0], ["last_returned", 32, "i32", 0], ["cache_blob", 36, "bool", 0], ["collate_c", 37, "bool", 0], ["typid", 40, "u32", 0], ["abbr_card", 48, "obj", 0, () => hyperLogLogState], ["full_card", 88, "obj", 0, () => hyperLogLogState], ["prop_card", 128, "f64", 0], ["locale", 136, "ptr", 0]];
}

/**
 * Output data for split_text(): we output either to an array or a table.
 * tupstore and tupdesc must be set up in advance to output to a table.
 */
export class SplitTextOutputData extends Struct {
  astate: ArrayBuildState = null;
  tupstore: Tuplestorestate = null;
  tupdesc: TupleDescData = null;
  $copy(s: any): void { this.astate = s.astate; this.tupstore = s.tupstore; this.tupdesc = s.tupdesc; }
  $clear(): void { this.astate = null; this.tupstore = null; this.tupdesc = null; }
  static at(p: SplitTextOutputData, i: number): SplitTextOutputData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["astate", 0, "ptr", 0], ["tupstore", 8, "ptr", 0], ["tupdesc", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'varlena.c';

export function varstr_levenshtein(source: Ptr, slen: number, target: Ptr, tlen: number, ins_c: number, del_c: number, sub_c: number, trusted: boolean): number {
  let m: number = 0;
  let n: number = 0;
  let prev: Arr<bigint> = null;
  let curr$: Arr<bigint> = null, curr = 0;
  let s_char_len: Arr<number> = null;
  let j: number = 0;
  let y$: Mem = null, y = 0;
  const send: Ptr = source.$add(slen);
  const tend: Ptr = target.$add(tlen);
  const ins_c_64: bigint = BigInt(ins_c);
  const del_c_64: bigint = BigInt(del_c);
  const sub_c_64: bigint = BigInt(sub_c);
  m = pg_mbstrlen_with_len(source, slen);
  n = pg_mbstrlen_with_len(target, tlen);
  if (m === 0) {
    return levenshtein_result(BigInt.asIntN(64, BigInt(n) * ins_c_64));
  }
  if (n === 0) {
    return levenshtein_result(BigInt.asIntN(64, BigInt(m) * del_c_64));
  }
  if (!trusted && (m > MAX_LEVENSHTEIN_STRLEN || n > MAX_LEVENSHTEIN_STRLEN)) {
    throw ereport(21, 'levenshtein.c', 135, 'varstr_levenshtein')(errcode(50856066), errmsg("levenshtein argument exceeds maximum length of %d characters", 255));
  }
  if (m !== slen || n !== tlen) {
    let i: number = 0;
    let cp$: Mem = memOf(source), cp = offOf(source);
    s_char_len = numbers(Int32Array, m + 1);
    for (i = 0; i < m; ++i) {
      s_char_len[i] = pg_mblen_range(ptrTo(cp$, cp), send);
      cp += s_char_len[i];
    }
    s_char_len[i] = 0;
  }
  ++m;
  ++n;
  prev = numbers(BigInt64Array, 2 * m);
  curr$ = prev, curr = m;
  for (let i: number = START_COLUMN; i < m; i++) {
    prev[i] = BigInt.asIntN(64, BigInt(i) * del_c_64);
  }
  for (y$ = memOf(target), y = offOf(target), j = 1; j < n; j++) {
    let temp: Arr<bigint> = null;
    let x$: Mem = memOf(source), x = offOf(source);
    const y_char_len: number = n !== tlen + 1 ? pg_mblen_range(ptrTo(y$, y), tend) : 1;
    let i: number = 0;
    curr$[curr] = BigInt.asIntN(64, BigInt(j) * ins_c_64);
    i = 1;
    if (s_char_len !== null) {
      for (; i < m; i++) {
        let ins: bigint = 0n;
        let del: bigint = 0n;
        let sub: bigint = 0n;
        const x_char_len: number = s_char_len[i - 1];
        ins = BigInt.asIntN(64, prev[i] + ins_c_64);
        del = BigInt.asIntN(64, curr$[curr + (i - 1)] + del_c_64);
        if (x$.i8[x + (x_char_len - 1)] === y$.i8[y + (y_char_len - 1)] && x_char_len === y_char_len && (x_char_len === 1 || rest_of_char_same(ptrTo(x$, x), ptrTo(y$, y), x_char_len))) {
          sub = prev[i - 1];
        } else {
          sub = BigInt.asIntN(64, prev[i - 1] + sub_c_64);
        }
        curr$[curr + i] = ins < del ? ins : del;
        curr$[curr + i] = curr$[curr + i] < sub ? curr$[curr + i] : sub;
        x += x_char_len;
      }
    } else {
      for (; i < m; i++) {
        let ins: bigint = 0n;
        let del: bigint = 0n;
        let sub: bigint = 0n;
        ins = BigInt.asIntN(64, prev[i] + ins_c_64);
        del = BigInt.asIntN(64, curr$[curr + (i - 1)] + del_c_64);
        sub = BigInt.asIntN(64, prev[i - 1] + (x$.i8[x] === y$.i8[y] ? 0n : sub_c_64));
        curr$[curr + i] = ins < del ? ins : del;
        curr$[curr + i] = curr$[curr + i] < sub ? curr$[curr + i] : sub;
        x++;
      }
    }
    temp = subArr(curr$, curr);
    curr$ = prev, curr = 0;
    prev = temp;
    y += y_char_len;
  }
  return levenshtein_result(prev[m - 1]);
}

export function varstr_levenshtein_less_equal(source_in: Ptr, slen: number, target: Ptr, tlen: number, ins_c: number, del_c: number, sub_c: number, max_d: number, trusted: boolean): number {
  let source$ = memOf(source_in), source = offOf(source_in);
  let m: number = 0;
  let n: number = 0;
  let prev: Arr<bigint> = null;
  let curr$: Arr<bigint> = null, curr = 0;
  let s_char_len: Arr<number> = null;
  let j: number = 0;
  let y$: Mem = null, y = 0;
  const send: Ptr = ptrTo(source$, source + slen);
  const tend: Ptr = target.$add(tlen);
  const ins_c_64: bigint = BigInt(ins_c);
  const del_c_64: bigint = BigInt(del_c);
  let sub_c_64: bigint = BigInt(sub_c);
  let start_column: number = 0;
  let stop_column: number = 0;
  m = pg_mbstrlen_with_len(ptrTo(source$, source), slen);
  n = pg_mbstrlen_with_len(target, tlen);
  if (m === 0) {
    return levenshtein_result(BigInt.asIntN(64, BigInt(n) * ins_c_64));
  }
  if (n === 0) {
    return levenshtein_result(BigInt.asIntN(64, BigInt(m) * del_c_64));
  }
  if (!trusted && (m > MAX_LEVENSHTEIN_STRLEN || n > MAX_LEVENSHTEIN_STRLEN)) {
    throw ereport(21, 'levenshtein.c', 135, 'varstr_levenshtein_less_equal')(errcode(50856066), errmsg("levenshtein argument exceeds maximum length of %d characters", 255));
  }
  start_column = 0;
  stop_column = m + 1;
  if (max_d >= 0) {
    let min_theo_d: bigint = 0n;
    let max_theo_d: bigint = 0n;
    const net_inserts: number = n - m;
    min_theo_d = net_inserts < 0 ? BigInt.asIntN(64, BigInt(-net_inserts) * del_c_64) : BigInt.asIntN(64, BigInt(net_inserts) * ins_c_64);
    if (min_theo_d > BigInt(max_d)) {
      return levenshtein_result(BigInt.asIntN(64, BigInt(max_d) + 1n));
    }
    if (BigInt.asIntN(64, ins_c_64 + del_c_64) < sub_c_64) {
      sub_c_64 = BigInt.asIntN(64, ins_c_64 + del_c_64);
    }
    max_theo_d = BigInt.asIntN(64, min_theo_d + BigInt.asIntN(64, sub_c_64 * BigInt(m < n ? m : n)));
    if (BigInt(max_d) >= max_theo_d) {
      max_d = -1;
    } else if (BigInt.asIntN(64, ins_c_64 + del_c_64) > 0n) {
      const slack_d: bigint = BigInt.asIntN(64, BigInt(max_d) - min_theo_d);
      const best_column: number = net_inserts < 0 ? -net_inserts : 0;
      let tmp: bigint = 0n;
      tmp = BigInt.asIntN(64, BigInt.asIntN(64, BigInt(best_column) + slack_d / BigInt.asIntN(64, ins_c_64 + del_c_64)) + 1n);
      stop_column = Number(BigInt.asIntN(32, tmp < BigInt(m + 1) ? tmp : BigInt(m + 1)));
    }
  }
  if (m !== slen || n !== tlen) {
    let i: number = 0;
    let cp$: Mem = source$, cp = source;
    s_char_len = numbers(Int32Array, m + 1);
    for (i = 0; i < m; ++i) {
      s_char_len[i] = pg_mblen_range(ptrTo(cp$, cp), send);
      cp += s_char_len[i];
    }
    s_char_len[i] = 0;
  }
  ++m;
  ++n;
  prev = numbers(BigInt64Array, 2 * m);
  curr$ = prev, curr = m;
  for (let i: number = start_column; i < stop_column; i++) {
    prev[i] = BigInt.asIntN(64, BigInt(i) * del_c_64);
  }
  for (y$ = memOf(target), y = offOf(target), j = 1; j < n; j++) {
    let temp: Arr<bigint> = null;
    let x$: Mem = source$, x = source;
    const y_char_len: number = n !== tlen + 1 ? pg_mblen_range(ptrTo(y$, y), tend) : 1;
    let i: number = 0;
    if (stop_column < m) {
      prev[stop_column] = BigInt.asIntN(64, BigInt(max_d) + 1n);
      ++stop_column;
    }
    if (start_column === 0) {
      curr$[curr] = BigInt.asIntN(64, BigInt(j) * ins_c_64);
      i = 1;
    } else {
      i = start_column;
    }
    if (s_char_len !== null) {
      for (; i < stop_column; i++) {
        let ins: bigint = 0n;
        let del: bigint = 0n;
        let sub: bigint = 0n;
        const x_char_len: number = s_char_len[i - 1];
        ins = BigInt.asIntN(64, prev[i] + ins_c_64);
        del = BigInt.asIntN(64, curr$[curr + (i - 1)] + del_c_64);
        if (x$.i8[x + (x_char_len - 1)] === y$.i8[y + (y_char_len - 1)] && x_char_len === y_char_len && (x_char_len === 1 || rest_of_char_same(ptrTo(x$, x), ptrTo(y$, y), x_char_len))) {
          sub = prev[i - 1];
        } else {
          sub = BigInt.asIntN(64, prev[i - 1] + sub_c_64);
        }
        curr$[curr + i] = ins < del ? ins : del;
        curr$[curr + i] = curr$[curr + i] < sub ? curr$[curr + i] : sub;
        x += x_char_len;
      }
    } else {
      for (; i < stop_column; i++) {
        let ins: bigint = 0n;
        let del: bigint = 0n;
        let sub: bigint = 0n;
        ins = BigInt.asIntN(64, prev[i] + ins_c_64);
        del = BigInt.asIntN(64, curr$[curr + (i - 1)] + del_c_64);
        sub = BigInt.asIntN(64, prev[i - 1] + (x$.i8[x] === y$.i8[y] ? 0n : sub_c_64));
        curr$[curr + i] = ins < del ? ins : del;
        curr$[curr + i] = curr$[curr + i] < sub ? curr$[curr + i] : sub;
        x++;
      }
    }
    temp = subArr(curr$, curr);
    curr$ = prev, curr = 0;
    prev = temp;
    y += y_char_len;
    if (max_d >= 0) {
      const zp: number = j - (n - m);
      while (stop_column > 0) {
        const ii: number = stop_column - 1;
        const net_inserts: number = ii - zp;
        if (BigInt.asIntN(64, prev[ii] + (net_inserts > 0 ? BigInt.asIntN(64, BigInt(net_inserts) * ins_c_64) : BigInt.asIntN(64, BigInt(-net_inserts) * del_c_64))) <= BigInt(max_d)) {
          break;
        }
        stop_column--;
      }
      while (start_column < stop_column) {
        const net_inserts: number = start_column - zp;
        if (BigInt.asIntN(64, prev[start_column] + (net_inserts > 0 ? BigInt.asIntN(64, BigInt(net_inserts) * ins_c_64) : BigInt.asIntN(64, BigInt(-net_inserts) * del_c_64))) <= BigInt(max_d)) {
          break;
        }
        prev[start_column] = BigInt.asIntN(64, BigInt(max_d) + 1n);
        curr$[curr + start_column] = BigInt.asIntN(64, BigInt(max_d) + 1n);
        if (start_column !== 0) {
          source += s_char_len !== null ? s_char_len[start_column - 1] : 1;
        }
        start_column++;
      }
      if (start_column >= stop_column) {
        return levenshtein_result(BigInt.asIntN(64, BigInt(max_d) + 1n));
      }
    }
  }
  return levenshtein_result(prev[m - 1]);
}

// State for text_position_* functions.

// collation used for substring matching

// need to check char boundaries?

// find longest possible substring?

// haystack string

// needle string

// string lengths in bytes

// Skip table for Boyer-Moore-Horspool search algorithm:

// mask for ANDing with skiptable subscripts

// skip distance for given mismatched char

// Note that with nondeterministic collations, the length of the last
// match is not necessarily equal to the length of the "needle" passed in.

// pointer to last match in 'str1'

// length of last match

// same but for internal use

// Sometimes we need to convert the byte position of a match to a
// character position.  These store the last position that was converted,
// so that on the next call, we can continue from that point, rather than
// count characters from the very beginning.

// pointer within original haystack string

// 0-based character offset of the same point

// 1st string, or abbreviation original string
// buf

// 2nd string, or abbreviation strxfrm() buf

// Allocated length of buf1

// Allocated length of buf2

// Length of last buf1 string/strxfrm() input

// Length of last buf2 string/strxfrm() blob

// Last comparison result (cache)

// Does buf2 contain strxfrm() blob, etc?

// Actual datatype (text/bpchar/name)

// Abbreviated key cardinality state

// Full key cardinality state

// Required cardinality proportion

// Output data for split_text(): we output either to an array or a table.
// tupstore and tupdesc must be set up in advance to output to a table.

// This should be large enough that most strings will fit, but small enough
// that we feel comfortable putting it on the stack

// CONVERSION ROUTINES EXPORTED FOR USE BY C CODE               *

/**
 * cstring_to_text
 *
 * Create a text value from a null-terminated C string.
 *
 * The new text value is freshly palloc'd with a full-size VARHDR.
 */
export function cstring_to_text(s: Ptr): Ptr {
  return cstring_to_text_with_len(s, strlen(s) | 0);
}

/**
 * cstring_to_text_with_len
 *
 * Same as cstring_to_text except the caller specifies the string length;
 * the string need not be null_terminated.
 */
export function cstring_to_text_with_len(s: Ptr, len: number): Ptr {
  const result: Ptr = palloc(len + VARHDRSZ);
  SET_VARSIZE(result, len + VARHDRSZ);
  copyText(VARDATA(result), s, len);
  return result;
}

/**
 * text_to_cstring
 *
 * Create a palloc'd, null-terminated C string from a text value.
 *
 * We support being passed a compressed or toasted text value.
 * This is a bit bogus since such values shouldn't really be referred to as
 * "text *", but it seems useful for robustness.  If we didn't handle that
 * case here, we'd need another routine that did, anyway.
 */
export function text_to_cstring(t: Ptr): Ptr {
  // must cast away the const, unfortunately
  const tunpacked: Ptr = pg_detoast_datum_packed(t);
  const len: number = VARSIZE_ANY_EXHDR(tunpacked) | 0;
  let result: Ptr = null;
  result = palloc(len + 1);
  copyText(result, VARDATA_ANY(tunpacked), len);
  result.$m.i8[result.$o + len] = 0 /* \x0 */;
  if (!samePtr(tunpacked, t)) {
    pfree(tunpacked);
  }
  return result;
}

/**
 * text_to_cstring_buffer
 *
 * Copy a text value into a caller-supplied buffer of size dst_len.
 *
 * The text string is truncated if necessary to fit.  The result is
 * guaranteed null-terminated (unless dst_len == 0).
 *
 * We support being passed a compressed or toasted text value.
 * This is a bit bogus since such values shouldn't really be referred to as
 * "text *", but it seems useful for robustness.  If we didn't handle that
 * case here, we'd need another routine that did, anyway.
 */
export function text_to_cstring_buffer(src: Ptr, dst: Ptr, dst_len: number): void {
  // must cast away the const, unfortunately
  const srcunpacked: Ptr = pg_detoast_datum_packed(src);
  const src_len: number = VARSIZE_ANY_EXHDR(srcunpacked);
  if (dst_len > 0) {
    dst_len--;
    if (dst_len >= src_len) {
      dst_len = src_len;
    } else {
      // ensure truncation is encoding-safe
      dst_len = pg_mbcliplen(VARDATA_ANY(srcunpacked), src_len | 0, dst_len | 0);
    }
    memcpy(dst, VARDATA_ANY(srcunpacked), dst_len);
    dst.$m.i8[dst.$o + dst_len] = 0 /* \x0 */;
  }
  if (!samePtr(srcunpacked, src)) {
    pfree(srcunpacked);
  }
}

// USER I/O ROUTINES                             *

/** textin      - converts cstring to internal representation */
export function textin(fcinfo: FunctionCallInfoBaseData): Datum {
  const inputText: Ptr = DatumGetCString(fcinfo.args[0].value);
  return cstring_to_text(inputText) ?? 0;
}

/** textout      - converts internal representation to cstring */
export function textout(fcinfo: FunctionCallInfoBaseData): Datum {
  const txt: Datum = fcinfo.args[0].value;
  return CStringGetDatum(text_to_cstring(DatumGetPointer(txt)));
}

/** textrecv      - converts external binary format to text */
export function textrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let result: Ptr = null;
  let str: Ptr = null;
  const nbytes = [0];
  str = pq_getmsgtext(buf, buf.len - buf.cursor, nbytes);
  result = cstring_to_text_with_len(str, nbytes[0]);
  pfree(str);
  return result ?? 0;
}

/** textsend      - converts text to binary format */
export function textsend(fcinfo: FunctionCallInfoBaseData): Datum {
  const t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendtext(buf, VARDATA_ANY(t), VARSIZE_ANY_EXHDR(t) | 0);
  return pq_endtypsend(buf) ?? 0;
}

/** unknownin      - converts cstring to internal representation */
export function unknownin(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  // representation is same as cstring
  return CStringGetDatum(pstrdup(str));
}

/** unknownout      - converts internal representation to cstring */
export function unknownout(fcinfo: FunctionCallInfoBaseData): Datum {
  // representation is same as cstring
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  return CStringGetDatum(pstrdup(str));
}

/** unknownrecv      - converts external binary format to unknown */
export function unknownrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let str: Ptr = null;
  const nbytes = [0];
  str = pq_getmsgtext(buf, buf.len - buf.cursor, nbytes);
  // representation is same as cstring
  return CStringGetDatum(str);
}

/** unknownsend      - converts unknown to binary format */
export function unknownsend(fcinfo: FunctionCallInfoBaseData): Datum {
  // representation is same as cstring
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendtext(buf, str, strlen(str) | 0);
  return pq_endtypsend(buf) ?? 0;
}

// ========== PUBLIC ROUTINES ==========

/**
 * textlen -
 *   returns the logical length of a text*
 *    (which is less than the VARSIZE of the text*)
 */
export function textlen(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Datum = fcinfo.args[0].value;
  // try to avoid decompressing argument
  return Int32GetDatum(text_length(str));
}

/**
 * text_length -
 * Does the real work for textlen()
 *
 * This is broken out so it can be called directly by other string processing
 * functions.  Note that the argument is passed as a Datum, to indicate that
 * it may still be in compressed form.  We can avoid decompressing it at all
 * in some cases.
 */
export function text_length(str: Datum): number {
  // fastpath when max encoding length is one
  if (pg_database_encoding_max_length() === 1) {
    return toast_raw_datum_size(str) - VARHDRSZ | 0;
  } else {
    const t: Ptr = pg_detoast_datum_packed(DatumGetPointer(str));
    return pg_mbstrlen_with_len(VARDATA_ANY(t), VARSIZE_ANY_EXHDR(t) | 0);
  }
}

/**
 * textoctetlen -
 *   returns the physical length of a text*
 *    (which is less than the VARSIZE of the text*)
 */
export function textoctetlen(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Datum = fcinfo.args[0].value;
  // We need not detoast the input at all
  return Int32GetDatum(toast_raw_datum_size(str) - 4 | 0);
}

/**
 * textcat -
 *   takes two text* and returns a text* that is the concatenation of
 *   the two.
 *
 * Rewritten by Sapa, sapa@hq.icb.chel.su. 8-Jul-96.
 * Updated by Thomas, Thomas.Lockhart@jpl.nasa.gov 1997-07-10.
 * Allocate space for output in all cases.
 * XXX - thomas 1997-07-10
 */
export function textcat(fcinfo: FunctionCallInfoBaseData): Datum {
  const t1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const t2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  return text_catenate(t1, t2) ?? 0;
}

/**
 * text_catenate
 * Guts of textcat(), broken out so it can be used by other functions
 *
 * Arguments can be in short-header form, but not compressed or out-of-line
 */
export function text_catenate(t1: Ptr, t2: Ptr): Ptr {
  let result: Ptr = null;
  let len1: number = 0;
  let len2: number = 0;
  let len: number = 0;
  let ptr: Ptr = null;
  len1 = VARSIZE_ANY_EXHDR(t1) | 0;
  len2 = VARSIZE_ANY_EXHDR(t2) | 0;
  // paranoia ... probably should throw error instead?
  if (len1 < 0) {
    len1 = 0;
  }
  if (len2 < 0) {
    len2 = 0;
  }
  len = len1 + len2 + VARHDRSZ;
  result = palloc(len);
  // Set size of result string...
  SET_VARSIZE(result, len);
  // Fill data field of result string...
  ptr = VARDATA(result);
  if (len1 > 0) {
    copyText(ptr, VARDATA_ANY(t1), len1);
  }
  if (len2 > 0) {
    copyText(ptr.$add(len1), VARDATA_ANY(t2), len2);
  }
  return result;
}

/**
 * charlen_to_bytelen()
 * Compute the number of bytes occupied by n characters starting at *p
 *
 * The caller shall ensure there are n complete characters.  Callers achieve
 * this by deriving "n" from regmatch_t findings from searching a wchar array.
 * pg_mb2wchar_with_len() skips any trailing incomplete character, so regex
 * matches will end no later than the last complete character.  (The string
 * need not be null-terminated.)
 */
export function charlen_to_bytelen(p: Ptr, n: number): number {
  if (pg_database_encoding_max_length() === 1) {
    // Optimization for single-byte encodings
    return n;
  } else {
    let s$: Mem = null, s = 0;
    for (s$ = memOf(p), s = offOf(p); n > 0; n--) {
      s += pg_mblen_unbounded(ptrTo(s$, s)); // caller verified encoding
    }
    return s - p.$o | 0;
  }
}

/**
 * text_substr()
 * Return a substring starting at the specified position.
 * - thomas 1997-12-31
 *
 * Input:
 * - string
 * - starting position (is one-based)
 * - string length
 *
 * If the starting position is zero or less, then return from the start of the string
 * adjusting the length to be consistent with the "negative start" per SQL.
 * If the length is less than zero, return the remaining string.
 *
 * Added multibyte support.
 * - Tatsuo Ishii 1998-4-21
 * Changed behavior if starting position is less than one to conform to SQL behavior.
 * Formerly returned the entire string; now returns a portion.
 * - Thomas Lockhart 1998-12-10
 * Now uses faster TOAST-slicing interface
 * - John Gray 2002-02-22
 * Remove "#ifdef MULTIBYTE" and test for encoding_max_length instead. Change
 * behaviors conflicting with SQL to meet SQL (if E = S + L < S throw
 * error; if E < 1, return '', not entire string). Fixed MB related bug when
 * S > LC and < LC + 4 sometimes garbage characters are returned.
 * - Joe Conway 2002-08-10
 */
export function text_substr(fcinfo: FunctionCallInfoBaseData): Datum {
  return text_substring(fcinfo.args[0].value, DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[2].value), false) ?? 0;
}

/**
 * text_substr_no_len -
 *   Wrapper to avoid opr_sanity failure due to
 *   one function accepting a different number of args.
 */
export function text_substr_no_len(fcinfo: FunctionCallInfoBaseData): Datum {
  return text_substring(fcinfo.args[0].value, DatumGetInt32(fcinfo.args[1].value), -1, true) ?? 0;
}

/**
 * text_substring -
 * Does the real work for text_substr() and text_substr_no_len()
 *
 * This is broken out so it can be called directly by other string processing
 * functions.  Note that the argument is passed as a Datum, to indicate that
 * it may still be in compressed/toasted form.  We can avoid detoasting all
 * of it in some cases.
 *
 * The result is always a freshly palloc'd datum.
 */
export function text_substring(str: Datum, start: number, length: number, length_not_specified: boolean): Ptr {
  let $tmp: Ptr;
  let $n: number;
  const eml: number = pg_database_encoding_max_length();
  const S: number = start; // start position
  let S1: number = 0; // adjusted start position
  let L1: number = 0; // adjusted substring length
  let E: number = 0; // end position, exclusive
  // SQL99 says S can be zero or negative (which we don't document), but we
  // still must fetch from the start of the string.
  // https://www.postgresql.org/message-id/170905442373.643.11536838320909376197%40wrigleys.postgresql.org
  S1 = S > 1 ? S : 1;
  // life is easy if the encoding max length is 1
  if (eml === 1) {
    if (length_not_specified) {
      // special case - get length to end of
      // string
      L1 = -1;
    } else if (length < 0) {
      // SQL99 says to throw an error for E < S, i.e., negative length
      throw ereport(21, $c, 610, 'text_substring')(errcode(17039490), errmsg("negative substring length not allowed"));
      L1 = -1; // silence stupider compilers
    } else if (($n = S + length) !== (E = $n | 0)) {
      // L could be large enough for S + L to overflow, in which case
      // the substring must run to end of string.
      L1 = -1;
    } else {
      // A zero or negative value for the end position can happen if the
      // start was negative or one. SQL99 says to return a zero-length
      // string.
      if (E < 1) {
        return cstring_to_text($(""));
      }
      L1 = E - S1;
    }
    // If the start position is past the end of the string, SQL99 says to
    // return a zero-length string -- DatumGetTextPSlice() will do that
    // for us.  We need only convert S1 to zero-based starting position.
    return pg_detoast_datum_slice(DatumGetPointer(str), S1 - 1, L1);
  } else if (eml > 1) {
    // When encoding max length is > 1, we can't get LC without
    // detoasting, so we'll grab a conservatively large slice now and go
    // back later to do the right thing
    let slice_start: number = 0;
    let slice_size: number = 0;
    let slice_strlen: number = 0;
    let slice_len: number = 0;
    let slice: Ptr = null;
    let E1: number = 0;
    let i: number = 0;
    let p$: Mem = null, p = 0;
    let s: Ptr = null;
    let ret: Ptr = null;
    // We need to start at position zero because there is no way to know
    // in advance which byte offset corresponds to the supplied start
    // position.
    slice_start = 0;
    if (length_not_specified) {
      // special case - get length to end of
      // string
      E = slice_size = L1 = -1;
    } else if (length < 0) {
      // SQL99 says to throw an error for E < S, i.e., negative length
      throw ereport(21, $c, 674, 'text_substring')(errcode(17039490), errmsg("negative substring length not allowed"));
      E = slice_size = L1 = -1; // silence stupider compilers
    } else if (($n = S + length) !== (E = $n | 0)) {
      // L could be large enough for S + L to overflow, in which case
      // the substring must run to end of string.
      slice_size = L1 = -1;
    } else {
      // Ending at position 1, exclusive, obviously yields an empty
      // string.  A zero or negative value can happen if the start was
      // negative or one. SQL99 says to return a zero-length string.
      if (E <= 1) {
        return cstring_to_text($(""));
      }
      // if E is past the end of the string, the tuple toaster will
      // truncate the length for us
      L1 = E - S1;
      // Total slice size in bytes can't be any longer than the
      // inclusive end position times the encoding max length.  If that
      // overflows, we can just use -1.
      if (($n = (E - 1) * eml) !== (slice_size = $n | 0)) {
        slice_size = -1;
      }
    }
    // If we're working with an untoasted source, no need to do an extra
    // copying step.
    if (VARATT_IS_COMPRESSED(DatumGetPointer(str)) || VARATT_IS_EXTERNAL(DatumGetPointer(str))) {
      slice = pg_detoast_datum_slice(DatumGetPointer(str), slice_start, slice_size);
    } else {
      slice = DatumGetPointer(str);
    }
    // see if we got back an empty string
    slice_len = VARSIZE_ANY_EXHDR(slice) | 0;
    if (slice_len === 0) {
      if (!samePtr(slice, DatumGetPointer(str))) {
        pfree(slice);
      }
      return cstring_to_text($(""));
    }
    // Now we can get the actual length of the slice in MB characters,
    // stopping at the end of the substring.  Continuing beyond the
    // substring end could find an incomplete character attributable
    // solely to DatumGetTextPSlice() chopping in the middle of a
    // character, and it would be superfluous work at best.
    slice_strlen = slice_size === -1 ? pg_mbstrlen_with_len(VARDATA_ANY(slice), slice_len) : pg_mbcharcliplen_chars(VARDATA_ANY(slice), slice_len, E - 1);
    // Check that the start position wasn't > slice_strlen. If so, SQL99
    // says to return a zero-length string.
    if (S1 > slice_strlen) {
      if (!samePtr(slice, DatumGetPointer(str))) {
        pfree(slice);
      }
      return cstring_to_text($(""));
    }
    // Adjust L1 and E1 now that we know the slice string length. Again
    // remember that S1 is one based, and slice_start is zero based.
    if (L1 > -1) {
      E1 = S1 + L1 < slice_start + 1 + slice_strlen ? S1 + L1 : slice_start + 1 + slice_strlen;
    } else {
      E1 = slice_start + 1 + slice_strlen;
    }
    // Find the start position in the slice; remember S1 is not zero based
    p$ = memOf($tmp = VARDATA_ANY(slice)), p = offOf($tmp);
    for (i = 0; i < S1 - 1; i++) {
      p += pg_mblen_unbounded(ptrTo(p$, p));
    }
    // hang onto a pointer to our start position
    s = ptrTo(p$, p);
    // Count the actual bytes used by the substring of the requested
    // length.
    for (i = S1; i < E1; i++) {
      p += pg_mblen_unbounded(ptrTo(p$, p));
    }
    ret = palloc(VARHDRSZ + (p - s.$o));
    SET_VARSIZE(ret, VARHDRSZ + (p - s.$o));
    copyText(VARDATA(ret), s, p - s.$o);
    if (!samePtr(slice, DatumGetPointer(str))) {
      pfree(slice);
    }
    return ret;
  } else {
    throw elog(21, $c, 790, 'text_substring')("invalid backend encoding: encoding max length < 1");
  }
  // not reached: suppress compiler warning
  return null;
}

/**
 * pg_mbcharcliplen_chars -
 * Mirror pg_mbcharcliplen(), except return value unit is chars, not bytes.
 *
 * This mirrors all the dubious historical behavior, so it's static to
 * discourage proliferation.  The assertions are specific to the one caller.
 */
export function pg_mbcharcliplen_chars(mbstr_in: Ptr, len: number, limit: number): number {
  let mbstr$ = memOf(mbstr_in), mbstr = offOf(mbstr_in);
  let nch: number = 0;
  let l: number = 0;
  while (len > 0 && mbstr$.i8[mbstr] !== 0) {
    l = pg_mblen_with_len(ptrTo(mbstr$, mbstr), len);
    nch++;
    if (nch === limit) {
      break;
    }
    len -= l;
    mbstr += l;
  }
  return nch;
}

/**
 * textoverlay
 * Replace specified substring of first string with second
 *
 * The SQL standard defines OVERLAY() in terms of substring and concatenation.
 * This code is a direct implementation of what the standard says.
 */
export function textoverlay(fcinfo: FunctionCallInfoBaseData): Datum {
  const t1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const t2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const sp: number = DatumGetInt32(fcinfo.args[2].value); // substring start position
  const sl: number = DatumGetInt32(fcinfo.args[3].value); // substring length
  return text_overlay(t1, t2, sp, sl) ?? 0;
}

export function textoverlay_no_len(fcinfo: FunctionCallInfoBaseData): Datum {
  const t1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const t2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const sp: number = DatumGetInt32(fcinfo.args[2].value); // substring start position
  let sl: number = 0;
  sl = text_length(t2 ?? 0); // defaults to length(t2)
  return text_overlay(t1, t2, sp, sl) ?? 0;
}

export function text_overlay(t1: Ptr, t2: Ptr, sp: number, sl: number): Ptr {
  let $n: number;
  let result: Ptr = null;
  let s1: Ptr = null;
  let s2: Ptr = null;
  let sp_pl_sl: number = 0;
  // Check for possible integer-overflow cases.  For negative sp, throw a
  // "substring length" error because that's what should be expected
  // according to the spec's definition of OVERLAY().
  if (sp <= 0) {
    throw ereport(21, $c, 869, 'text_overlay')(errcode(17039490), errmsg("negative substring length not allowed"));
  }
  if (($n = sp + sl) !== (sp_pl_sl = $n | 0)) {
    throw ereport(21, $c, 873, 'text_overlay')(errcode(50331778), errmsg("integer out of range"));
  }
  s1 = text_substring(t1 ?? 0, 1, sp - 1, false);
  s2 = text_substring(t1 ?? 0, sp_pl_sl, -1, true);
  result = text_catenate(s1, t2);
  result = text_catenate(result, s2);
  return result;
}

/**
 * textpos -
 *   Return the position of the specified substring.
 *   Implements the SQL POSITION() function.
 *   Ref: A Guide To The SQL Standard, Date & Darwen, 1997
 * - thomas 1997-07-27
 */
export function textpos(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const search_str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  return Int32GetDatum(text_position(str, search_str, fcinfo.fncollation));
}

/**
 * text_position -
 * Does the real work for textpos()
 *
 * Inputs:
 *   t1 - string to be searched
 *   t2 - pattern to match within t1
 * Result:
 *   Character index of the first matched char, starting from 1,
 *   or 0 if no match.
 *
 * This is broken out so it can be called directly by other string processing
 * functions.
 */
export function text_position(t1: Ptr, t2: Ptr, collid: Oid): number {
  let result: number = 0;
  check_collation_set(collid);
  // Empty needle always matches at position 1
  if (VARSIZE_ANY_EXHDR(t2) < 1) {
    return 1;
  }
  // Otherwise, can't match if haystack is shorter than needle
  if (VARSIZE_ANY_EXHDR(t1) < VARSIZE_ANY_EXHDR(t2) && pg_newlocale_from_collation(collid).deterministic) {
    return 0;
  }
  const state_ = new TextPositionState();
  text_position_setup(t1, t2, collid, state_);
  // don't need greedy mode here
  state_.greedy = false;
  if (!text_position_next(state_)) {
    result = 0;
  } else {
    result = text_position_get_match_pos(state_);
  }
  text_position_cleanup(state_);
  return result;
}

/**
 * text_position_setup, text_position_next, text_position_cleanup -
 * Component steps of text_position()
 *
 * These are broken out so that a string can be efficiently searched for
 * multiple occurrences of the same pattern.  text_position_next may be
 * called multiple times, and it advances to the next match on each call.
 * text_position_get_match_ptr() and text_position_get_match_pos() return
 * a pointer or 1-based character position of the last match, respectively.
 *
 * The "state" variable is normally just a local variable in the caller.
 *
 * NOTE: text_position_next skips over the matched portion.  For example,
 * searching for "xx" in "xxx" returns only one match, not two.
 */
export function text_position_setup(t1: Ptr, t2: Ptr, collid: Oid, state_: TextPositionState): void {
  const len1: number = VARSIZE_ANY_EXHDR(t1) | 0;
  const len2: number = VARSIZE_ANY_EXHDR(t2) | 0;
  check_collation_set(collid);
  state_.locale = pg_newlocale_from_collation(collid);
  // Most callers need greedy mode, but some might want to unset this to
  // optimize.
  state_.greedy = true;
  // Even with a multi-byte encoding, we perform the search using the raw
  // byte sequence, ignoring multibyte issues.  For UTF-8, that works fine,
  // because in UTF-8 the byte sequence of one character cannot contain
  // another character.  For other multi-byte encodings, we do the search
  // initially as a simple byte search, ignoring multibyte issues, but
  // verify afterwards that the match we found is at a character boundary,
  // and continue the search if it was a false match.
  if (pg_database_encoding_max_length() === 1) {
    state_.is_multibyte_char_in_char = false;
  } else if (GetDatabaseEncoding() === PG_UTF8) {
    state_.is_multibyte_char_in_char = false;
  } else {
    state_.is_multibyte_char_in_char = true;
  }
  state_.str1 = VARDATA_ANY(t1);
  state_.str2 = VARDATA_ANY(t2);
  state_.len1 = len1;
  state_.len2 = len2;
  state_.last_match = null;
  state_.refpoint = state_.str1;
  state_.refpos = 0;
  // Prepare the skip table for Boyer-Moore-Horspool searching.  In these
  // notes we use the terminology that the "haystack" is the string to be
  // searched (t1) and the "needle" is the pattern being sought (t2).
  //
  // If the needle is empty or bigger than the haystack then there is no
  // point in wasting cycles initializing the table.  We also choose not to
  // use B-M-H for needles of length 1, since the skip table can't possibly
  // save anything in that case.
  //
  // (With nondeterministic collations, the search is already
  // multibyte-aware, so we don't need this.)
  if (len1 >= len2 && len2 > 1 && state_.locale.deterministic) {
    const searchlength: number = len1 - len2;
    let skiptablemask: number = 0;
    let last: number = 0;
    let i: number = 0;
    const str2: Ptr = state_.str2;
    // First we must determine how much of the skip table to use.  The
    // declaration of TextPositionState allows up to 256 elements, but for
    // short search problems we don't really want to have to initialize so
    // many elements --- it would take too long in comparison to the
    // actual search time.  So we choose a useful skip table size based on
    // the haystack length minus the needle length.  The closer the needle
    // length is to the haystack length the less useful skipping becomes.
    //
    // Note: since we use bit-masking to select table elements, the skip
    // table size MUST be a power of 2, and so the mask must be 2^N-1.
    if (searchlength < 16) {
      skiptablemask = 3;
    } else if (searchlength < 64) {
      skiptablemask = 7;
    } else if (searchlength < 128) {
      skiptablemask = 15;
    } else if (searchlength < 512) {
      skiptablemask = 31;
    } else if (searchlength < 2048) {
      skiptablemask = 63;
    } else if (searchlength < 4096) {
      skiptablemask = 127;
    } else {
      skiptablemask = 255;
    }
    state_.skiptablemask = skiptablemask;
    // Initialize the skip table.  We set all elements to the needle
    // length, since this is the correct skip distance for any character
    // not found in the needle.
    for (i = 0; i <= skiptablemask; i++) {
      state_.skiptable[i] = len2;
    }
    // Now examine the needle.  For each character except the last one,
    // set the corresponding table element to the appropriate skip
    // distance.  Note that when two characters share the same skip table
    // entry, the one later in the needle must determine the skip
    // distance.
    last = len2 - 1;
    for (i = 0; i < last; i++) {
      state_.skiptable[str2.$m.i8[str2.$o + i] & 0xff & skiptablemask] = last - i;
    }
  }
}

/**
 * Advance to the next match, starting from the end of the previous match
 * (or the beginning of the string, on first call).  Returns true if a match
 * is found.
 *
 * Note that this refuses to match an empty-string needle.  Most callers
 * will have handled that case specially and we'll never see it here.
 */
export function text_position_next(state_: TextPositionState): boolean {
  let needle_len: number = 0;
  let start_ptr: Ptr = null;
  let matchptr: Ptr = null;
  needle_len = state_.len2;
  if (needle_len <= 0) {
    return false; // result for empty pattern
  }
  // Start from the point right after the previous match.
  if (state_.last_match) {
    start_ptr = state_.last_match.$add(state_.last_match_len);
  } else {
    start_ptr = state_.str1;
  }
  retry$again: for (;;) {
    matchptr = text_position_next_internal(start_ptr, state_);
    if (matchptr === null) {
      return false;
    }
    // Found a match for the byte sequence.  If this is a multibyte encoding,
    // where one character's byte sequence can appear inside a longer
    // multi-byte character, we need to verify that the match was at a
    // character boundary, not in the middle of a multi-byte character.
    if (state_.is_multibyte_char_in_char && state_.locale.deterministic) {
      const haystack_end: Ptr = state_.str1.$add(state_.len1);
      // Walk one character at a time, until we reach the match.
      // the search should never move backwards.
      while (state_.refpoint.$o < matchptr.$o) {
        // step to next character.
        state_.refpoint = state_.refpoint.$add(pg_mblen_range(state_.refpoint, haystack_end));
        state_.refpos++;
        // If we stepped over the match's start position, then it was a
        // false positive, where the byte sequence appeared in the middle
        // of a multi-byte character.  Skip it, and continue the search at
        // the next character boundary.
        if (state_.refpoint.$o > matchptr.$o) {
          start_ptr = state_.refpoint;
          continue retry$again;
        }
      }
    }
    state_.last_match = matchptr;
    state_.last_match_len = state_.last_match_len_tmp;
    return true;
  }
}

/**
 * Subroutine of text_position_next().  This searches for the raw byte
 * sequence, ignoring any multi-byte encoding issues.  Returns the first
 * match starting at 'start_ptr', or NULL if no match is found.
 */
export function text_position_next_internal(start_ptr: Ptr, state_: TextPositionState): Ptr {
  let $tmp: Ptr;
  const haystack_len: number = state_.len1;
  const needle_len: number = state_.len2;
  const skiptablemask: number = state_.skiptablemask;
  const haystack: Ptr = state_.str1;
  const needle: Ptr = state_.str2;
  const haystack_end: Ptr = haystack.$add(haystack_len);
  let hptr$: Mem = null, hptr = 0;
  state_.last_match_len_tmp = needle_len;
  if (!state_.locale.deterministic) {
    // With a nondeterministic collation, we have to use an unoptimized
    // route.  We walk through the haystack and see if at each position
    // there is a substring of the remaining string that is equal to the
    // needle under the given collation.
    //
    // Note, the found substring could have a different length than the
    // needle.  Callers that want to skip over the found string need to
    // read the length of the found substring from last_match_len rather
    // than just using the length of their needle.
    //
    // Most callers will require "greedy" semantics, meaning that we need
    // to find the longest such substring, not the shortest.  For callers
    // that don't need greedy semantics, we can finish on the first match.
    //
    // This loop depends on the assumption that the needle is nonempty and
    // any matching substring must also be nonempty.  (Even if the
    // collation would accept an empty match, returning one would send
    // callers that search for successive matches into an infinite loop.)
    let result_hptr: Ptr = null;
    hptr$ = memOf(start_ptr), hptr = offOf(start_ptr);
    while (hptr < haystack_end.$o) {
      let test_end$: Mem = null, test_end = 0;
      // First check the common case that there is a match in the
      // haystack of exactly the length of the needle.
      if (!state_.greedy && haystack_end.$o - hptr >= needle_len && pg_strncoll(ptrTo(hptr$, hptr), needle_len, needle, needle_len, state_.locale) === 0) {
        return ptrTo(hptr$, hptr);
      }
      // Else check if any of the non-empty substrings starting at hptr
      // compare equal to the needle.
      test_end$ = hptr$, test_end = hptr;
      do {
        test_end += pg_mblen_range(ptrTo(test_end$, test_end), haystack_end);
        if (pg_strncoll(ptrTo(hptr$, hptr), test_end - hptr, needle, needle_len, state_.locale) === 0) {
          state_.last_match_len_tmp = test_end - hptr | 0;
          result_hptr = ptrTo(hptr$, hptr);
          if (!state_.greedy) {
            break;
          }
        }
      } while (test_end < haystack_end.$o);
      if (result_hptr) {
        break;
      }
      hptr += pg_mblen_range(ptrTo(hptr$, hptr), haystack_end);
    }
    return result_hptr;
  } else if (needle_len === 1) {
    // No point in using B-M-H for a one-character needle
    const nchar: number = needle.$m.i8[needle.$o];
    hptr$ = memOf(start_ptr), hptr = offOf(start_ptr);
    while (hptr < haystack_end.$o) {
      if (hptr$.i8[hptr] === nchar) {
        return ptrTo(hptr$, hptr);
      }
      hptr++;
    }
  } else {
    const needle_last: Ptr = needle.$add(needle_len - 1);
    // Start at startpos plus the length of the needle
    hptr$ = memOf($tmp = start_ptr.$add(needle_len + -1)), hptr = offOf($tmp);
    while (hptr < haystack_end.$o) {
      // Match the needle scanning *backward*
      let nptr$: Mem = null, nptr = 0;
      let p$: Mem = null, p = 0;
      nptr$ = memOf(needle_last), nptr = offOf(needle_last);
      p$ = hptr$, p = hptr;
      while (nptr$.i8[nptr] === p$.i8[p]) {
        // Matched it all?  If so, return 1-based position
        if (samePtr(ptrTo(nptr$, nptr), needle)) {
          return ptrTo(p$, p);
        }
        nptr--, p--;
      }
      // No match, so use the haystack char at hptr to decide how far to
      // advance.  If the needle had any occurrence of that character
      // (or more precisely, one sharing the same skiptable entry)
      // before its last character, then we advance far enough to align
      // the last such needle character with that haystack position.
      // Otherwise we can advance by the whole needle length.
      hptr += state_.skiptable[hptr$.i8[hptr] & 0xff & skiptablemask];
    }
  }
  return null; // not found
}

/**
 * Return a pointer to the current match.
 *
 * The returned pointer points into the original haystack string.
 */
export function text_position_get_match_ptr(state_: TextPositionState): Ptr {
  return state_.last_match;
}

/**
 * Return the offset of the current match.
 *
 * The offset is in characters, 1-based.
 */
export function text_position_get_match_pos(state_: TextPositionState): number {
  // Convert the byte position to char position.
  state_.refpos += pg_mbstrlen_with_len(state_.refpoint, state_.last_match.$o - state_.refpoint.$o | 0);
  state_.refpoint = state_.last_match;
  return state_.refpos + 1;
}

/**
 * Reset search state to the initial state installed by text_position_setup.
 *
 * The next call to text_position_next will search from the beginning
 * of the string.
 */
export function text_position_reset(state_: TextPositionState): void {
  state_.last_match = null;
  state_.refpoint = state_.str1;
  state_.refpos = 0;
}

export function text_position_cleanup(state_: TextPositionState): void {
  // no cleanup needed
}

export function check_collation_set(collid: Oid): void {
  if (collid === 0) {
    // This typically means that the parser could not resolve a conflict
    // of implicit collations, so report it that way.
    throw ereport(21, $c, 1334, 'check_collation_set')(errcode(34209924), errmsg("could not determine which collation to use for string comparison"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
}

/**
 * varstr_cmp()
 *
 * Comparison function for text strings with given lengths, using the
 * appropriate locale. Returns an integer less than, equal to, or greater than
 * zero, indicating whether arg1 is less than, equal to, or greater than arg2.
 *
 * Note: many functions that depend on this are marked leakproof; therefore,
 * avoid reporting the actual contents of the input when throwing errors.
 * All errors herein should be things that can't happen except on corrupt
 * data, anyway; otherwise we will have trouble with indexing strings that
 * would cause them.
 */
export function varstr_cmp(arg1: Ptr, len1: number, arg2: Ptr, len2: number, collid: Oid): number {
  let result: number = 0;
  let mylocale: pg_locale_struct = null;
  check_collation_set(collid);
  mylocale = pg_newlocale_from_collation(collid);
  if (mylocale.collate_is_c) {
    result = memcmp(arg1, arg2, len1 < len2 ? len1 : len2);
    if (result === 0 && len1 !== len2) {
      result = len1 < len2 ? -1 : 1;
    }
  } else {
    // memcmp() can't tell us which of two unequal strings sorts first,
    // but it's a cheap way to tell if they're equal.  Testing shows that
    // memcmp() followed by strcoll() is only trivially slower than
    // strcoll() by itself, so we don't lose much if this doesn't work out
    // very often, and if it does - for example, because there are many
    // equal strings in the input - then we win big by avoiding expensive
    // collation-aware comparisons.
    if (len1 === len2 && memcmp(arg1, arg2, len1) === 0) {
      return 0;
    }
    result = pg_strncoll(arg1, len1, arg2, len2, mylocale);
    // Break tie if necessary.
    if (result === 0 && mylocale.deterministic) {
      result = memcmp(arg1, arg2, len1 < len2 ? len1 : len2);
      if (result === 0 && len1 !== len2) {
        result = len1 < len2 ? -1 : 1;
      }
    }
  }
  return result;
}

/**
 * text_cmp()
 * Internal comparison function for text strings.
 * Returns -1, 0 or 1
 */
export function text_cmp(arg1: Ptr, arg2: Ptr, collid: Oid): number {
  let a1p: Ptr = null;
  let a2p: Ptr = null;
  let len1: number = 0;
  let len2: number = 0;
  a1p = VARDATA_ANY(arg1);
  a2p = VARDATA_ANY(arg2);
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  return varstr_cmp(a1p, len1, a2p, len2, collid);
}

/**
 * Comparison functions for text strings.
 *
 * Note: btree indexes need these routines not to leak memory; therefore,
 * be careful to free working copies of toasted datums.  Most places don't
 * need to be so careful.
 */
export function texteq(fcinfo: FunctionCallInfoBaseData): Datum {
  const collid: Oid = fcinfo.fncollation;
  let mylocale: pg_locale_struct = null;
  let result: boolean = false;
  check_collation_set(collid);
  mylocale = pg_newlocale_from_collation(collid);
  if (mylocale.deterministic) {
    const arg1: Datum = fcinfo.args[0].value;
    const arg2: Datum = fcinfo.args[1].value;
    const equal = inlineEqual(arg1, arg2);
    if (equal !== null) return BoolGetDatum(equal);
    let len1: number = 0;
    let len2: number = 0;
    // Since we only care about equality or not-equality, we can avoid all
    // the expense of strcoll() here, and just do bitwise comparison.  In
    // fact, we don't even have to do a bitwise comparison if we can show
    // the lengths of the strings are unequal; which might save us from
    // having to detoast one or both values.
    len1 = toast_raw_datum_size(arg1);
    len2 = toast_raw_datum_size(arg2);
    if (len1 !== len2) {
      result = false;
    } else {
      const targ1: Ptr = pg_detoast_datum_packed(DatumGetPointer(arg1));
      const targ2: Ptr = pg_detoast_datum_packed(DatumGetPointer(arg2));
      result = memcmp(VARDATA_ANY(targ1), VARDATA_ANY(targ2), len1 - VARHDRSZ) === 0;
      if (!samePtr(targ1, DatumGetPointer(fcinfo.args[0].value))) {
        pfree(targ1);
      }
      if (!samePtr(targ2, DatumGetPointer(fcinfo.args[1].value))) {
        pfree(targ2);
      }
    }
  } else {
    const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
    result = text_cmp(arg1, arg2, collid) === 0;
    if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(arg1);
    }
    if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(arg2);
    }
  }
  return BoolGetDatum(result);
}

export function textne(fcinfo: FunctionCallInfoBaseData): Datum {
  const collid: Oid = fcinfo.fncollation;
  let mylocale: pg_locale_struct = null;
  let result: boolean = false;
  check_collation_set(collid);
  mylocale = pg_newlocale_from_collation(collid);
  if (mylocale.deterministic) {
    const arg1: Datum = fcinfo.args[0].value;
    const arg2: Datum = fcinfo.args[1].value;
    const equal = inlineEqual(arg1, arg2);
    if (equal !== null) return BoolGetDatum(!equal);
    let len1: number = 0;
    let len2: number = 0;
    // See comment in texteq()
    len1 = toast_raw_datum_size(arg1);
    len2 = toast_raw_datum_size(arg2);
    if (len1 !== len2) {
      result = true;
    } else {
      const targ1: Ptr = pg_detoast_datum_packed(DatumGetPointer(arg1));
      const targ2: Ptr = pg_detoast_datum_packed(DatumGetPointer(arg2));
      result = memcmp(VARDATA_ANY(targ1), VARDATA_ANY(targ2), len1 - VARHDRSZ) !== 0;
      if (!samePtr(targ1, DatumGetPointer(fcinfo.args[0].value))) {
        pfree(targ1);
      }
      if (!samePtr(targ2, DatumGetPointer(fcinfo.args[1].value))) {
        pfree(targ2);
      }
    }
  } else {
    const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
    result = text_cmp(arg1, arg2, collid) !== 0;
    if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(arg1);
    }
    if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(arg2);
    }
  }
  return BoolGetDatum(result);
}

export function text_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  result = text_cmp(arg1, arg2, fcinfo.fncollation) < 0;
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function text_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  result = text_cmp(arg1, arg2, fcinfo.fncollation) <= 0;
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function text_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  result = text_cmp(arg1, arg2, fcinfo.fncollation) > 0;
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function text_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  result = text_cmp(arg1, arg2, fcinfo.fncollation) >= 0;
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function text_starts_with(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Datum = fcinfo.args[0].value;
  const arg2: Datum = fcinfo.args[1].value;
  const collid: Oid = fcinfo.fncollation;
  let mylocale: pg_locale_struct = null;
  let result: boolean = false;
  let len1: number = 0;
  let len2: number = 0;
  check_collation_set(collid);
  mylocale = pg_newlocale_from_collation(collid);
  if (!mylocale.deterministic) {
    throw ereport(21, $c, 1608, 'text_starts_with')(errcode(1088), errmsg("nondeterministic collations are not supported for substring searches"));
  }
  len1 = toast_raw_datum_size(arg1);
  len2 = toast_raw_datum_size(arg2);
  if (len2 > len1) {
    result = false;
  } else {
    const targ1: Ptr = text_substring(arg1, 1, len2 | 0, false);
    const targ2: Ptr = pg_detoast_datum_packed(DatumGetPointer(arg2));
    result = memcmp(VARDATA_ANY(targ1), VARDATA_ANY(targ2), VARSIZE_ANY_EXHDR(targ2)) === 0;
    if (!samePtr(targ1, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(targ1);
    }
    if (!samePtr(targ2, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(targ2);
    }
  }
  return BoolGetDatum(result);
}

export function bttextcmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = text_cmp(arg1, arg2, fcinfo.fncollation);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return Int32GetDatum(result);
}

export function bttextsortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  const collid: Oid = ssup.ssup_collation;
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(ssup.ssup_cxt);
  // Use generic string SortSupport
  varstr_sortsupport(ssup, TEXTOID, collid);
  MemoryContextSwitchTo(oldcontext);
  return 0;
}

/**
 * Generic sortsupport interface for character type's operator classes.
 * Includes locale support, and support for BpChar semantics (i.e. removing
 * trailing spaces before comparison).
 *
 * Relies on the assumption that text, VarChar, and BpChar all have the
 * same representation.
 */
export function varstr_sortsupport(ssup: SortSupportData, typid: Oid, collid: Oid): void {
  let abbreviate: boolean = ssup.abbreviate;
  let collate_c: boolean = false;
  let sss: VarStringSortSupport = null;
  let locale: pg_locale_struct = null;
  check_collation_set(collid);
  locale = pg_newlocale_from_collation(collid);
  // If possible, set ssup->comparator to a function which can be used to
  // directly compare two datums.  If we can do this, we'll avoid the
  // overhead of a trip through the fmgr layer for every comparison, which
  // can be substantial.
  //
  // Most typically, we'll set the comparator to varlenafastcmp_locale,
  // which uses strcoll() to perform comparisons.  We use that for the
  // BpChar case too, but type NAME uses namefastcmp_locale. However, if
  // LC_COLLATE = C, we can make things quite a bit faster with
  // varstrfastcmp_c, bpcharfastcmp_c, or namefastcmp_c, all of which use
  // memcmp() rather than strcoll().
  if (locale.collate_is_c) {
    if (typid === BPCHAROID) {
      ssup.comparator = bpcharfastcmp_c;
    } else if (typid === NAMEOID) {
      ssup.comparator = namefastcmp_c;
      // Not supporting abbreviation with type NAME, for now
      abbreviate = false;
    } else {
      ssup.comparator = varstrfastcmp_c;
    }
    collate_c = true;
  } else {
    // We use varlenafastcmp_locale except for type NAME.
    if (typid === NAMEOID) {
      ssup.comparator = namefastcmp_locale;
      // Not supporting abbreviation with type NAME, for now
      abbreviate = false;
    } else {
      ssup.comparator = varlenafastcmp_locale;
    }
    // Unfortunately, it seems that abbreviation for non-C collations is
    // broken on many common platforms; see pg_strxfrm_enabled().
    //
    // Even apart from the risk of broken locales, it's possible that
    // there are platforms where the use of abbreviated keys should be
    // disabled at compile time.  For example, macOS's strxfrm()
    // implementation is known to not effectively concentrate a
    // significant amount of entropy from the original string in earlier
    // transformed blobs.  It's possible that other supported platforms
    // are similarly encumbered.  So, if we ever get past disabling this
    // categorically, we may still want or need to disable it for
    // particular platforms.
    if (!pg_strxfrm_enabled(locale)) {
      abbreviate = false;
    }
  }
  // If we're using abbreviated keys, or if we're using a locale-aware
  // comparison, we need to initialize a VarStringSortSupport object. Both
  // cases will make use of the temporary buffers we initialize here for
  // scratch space (and to detect requirement for BpChar semantics from
  // caller), and the abbreviation case requires additional state.
  if (abbreviate || !collate_c) {
    sss = new VarStringSortSupport();
    sss.buf1 = palloc(TEXTBUFLEN);
    sss.buflen1 = TEXTBUFLEN;
    sss.buf2 = palloc(TEXTBUFLEN);
    sss.buflen2 = TEXTBUFLEN;
    // Start with invalid values
    sss.last_len1 = -1;
    sss.last_len2 = -1;
    // Initialize
    sss.last_returned = 0;
    if (collate_c) {
      sss.locale = null;
    } else {
      sss.locale = locale;
    }
    // To avoid somehow confusing a strxfrm() blob and an original string,
    // constantly keep track of the variety of data that buf1 and buf2
    // currently contain.
    //
    // Comparisons may be interleaved with conversion calls.  Frequently,
    // conversions and comparisons are batched into two distinct phases,
    // but the correctness of caching cannot hinge upon this.  For
    // comparison caching, buffer state is only trusted if cache_blob is
    // found set to false, whereas strxfrm() caching only trusts the state
    // when cache_blob is found set to true.
    //
    // Arbitrarily initialize cache_blob to true.
    sss.cache_blob = true;
    sss.collate_c = collate_c;
    sss.typid = typid;
    ssup.ssup_extra = sss;
    // If possible, plan to use the abbreviated keys optimization.  The
    // core code may switch back to authoritative comparator should
    // abbreviation be aborted.
    if (abbreviate) {
      sss.prop_card = 0.2;
      initHyperLogLog(sss.abbr_card, 10);
      initHyperLogLog(sss.full_card, 10);
      ssup.abbrev_full_comparator = ssup.comparator;
      ssup.comparator = ssup_datum_unsigned_cmp;
      ssup.abbrev_converter = varstr_abbrev_convert;
      ssup.abbrev_abort = varstr_abbrev_abort;
    }
  }
}

/** sortsupport comparison func (for C locale case) */
export function varstrfastcmp_c(x: Datum, y: Datum, ssup: SortSupportData): number {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(x));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(y));
  let a1p: Ptr = null;
  let a2p: Ptr = null;
  let len1: number = 0;
  let len2: number = 0;
  let result: number = 0;
  a1p = VARDATA_ANY(arg1);
  a2p = VARDATA_ANY(arg2);
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  result = memcmp(a1p, a2p, len1 < len2 ? len1 : len2);
  if (result === 0 && len1 !== len2) {
    result = len1 < len2 ? -1 : 1;
  }
  // We can't afford to leak memory here.
  if ((arg1 ?? 0) !== x) {
    pfree(arg1);
  }
  if ((arg2 ?? 0) !== y) {
    pfree(arg2);
  }
  return result;
}

/**
 * sortsupport comparison func (for BpChar C locale case)
 *
 * BpChar outsources its sortsupport to this module.  Specialization for the
 * varstr_sortsupport BpChar case, modeled on
 * internal_bpchar_pattern_compare().
 */
export function bpcharfastcmp_c(x: Datum, y: Datum, ssup: SortSupportData): number {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(x));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(y));
  let a1p: Ptr = null;
  let a2p: Ptr = null;
  let len1: number = 0;
  let len2: number = 0;
  let result: number = 0;
  a1p = VARDATA_ANY(arg1);
  a2p = VARDATA_ANY(arg2);
  len1 = bpchartruelen(a1p, VARSIZE_ANY_EXHDR(arg1) | 0);
  len2 = bpchartruelen(a2p, VARSIZE_ANY_EXHDR(arg2) | 0);
  result = memcmp(a1p, a2p, len1 < len2 ? len1 : len2);
  if (result === 0 && len1 !== len2) {
    result = len1 < len2 ? -1 : 1;
  }
  // We can't afford to leak memory here.
  if ((arg1 ?? 0) !== x) {
    pfree(arg1);
  }
  if ((arg2 ?? 0) !== y) {
    pfree(arg2);
  }
  return result;
}

/** sortsupport comparison func (for NAME C locale case) */
export function namefastcmp_c(x: Datum, y: Datum, ssup: SortSupportData): number {
  const arg1: NameData = DatumGetName(x);
  const arg2: NameData = DatumGetName(y);
  return strncmp(arg1.data, arg2.data, NAMEDATALEN);
}

/** sortsupport comparison func (for locale case with all varlena types) */
export function varlenafastcmp_locale(x: Datum, y: Datum, ssup: SortSupportData): number {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(x));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(y));
  let a1p: Ptr = null;
  let a2p: Ptr = null;
  let len1: number = 0;
  let len2: number = 0;
  let result: number = 0;
  a1p = VARDATA_ANY(arg1);
  a2p = VARDATA_ANY(arg2);
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  result = varstrfastcmp_locale(a1p, len1, a2p, len2, ssup);
  // We can't afford to leak memory here.
  if ((arg1 ?? 0) !== x) {
    pfree(arg1);
  }
  if ((arg2 ?? 0) !== y) {
    pfree(arg2);
  }
  return result;
}

/** sortsupport comparison func (for locale case with NAME type) */
export function namefastcmp_locale(x: Datum, y: Datum, ssup: SortSupportData): number {
  const arg1: NameData = DatumGetName(x);
  const arg2: NameData = DatumGetName(y);
  return varstrfastcmp_locale(arg1.data, strlen(arg1.data) | 0, arg2.data, strlen(arg2.data) | 0, ssup);
}

/** sortsupport comparison func for locale cases */
export function varstrfastcmp_locale(a1p: Ptr, len1: number, a2p: Ptr, len2: number, ssup: SortSupportData): number {
  const sss: VarStringSortSupport = ssup.ssup_extra;
  let result: number = 0;
  // Fast pre-check for equality, as discussed in varstr_cmp()
  if (len1 === len2 && memcmp(a1p, a2p, len1) === 0) {
    // No change in buf1 or buf2 contents, so avoid changing last_len1 or
    // last_len2.  Existing contents of buffers might still be used by
    // next call.
    //
    // It's fine to allow the comparison of BpChar padding bytes here,
    // even though that implies that the memcmp() will usually be
    // performed for BpChar callers (though multibyte characters could
    // still prevent that from occurring).  The memcmp() is still very
    // cheap, and BpChar's funny semantics have us remove trailing spaces
    // (not limited to padding), so we need make no distinction between
    // padding space characters and "real" space characters.
    return 0;
  }
  if (sss.typid === BPCHAROID) {
    // Get true number of bytes, ignoring trailing spaces
    len1 = bpchartruelen(a1p, len1);
    len2 = bpchartruelen(a2p, len2);
  }
  result = pg_strncoll(a1p, len1, a2p, len2, sss.locale);
  // Break tie if necessary.
  if (result === 0 && sss.locale.deterministic) {
    result = memcmp(a1p, a2p, len1 < len2 ? len1 : len2);
    if (result === 0) {
      result = len1 - len2;
    }
  }
  return result;
}

/**
 * Conversion routine for sortsupport.  Converts original to abbreviated key
 * representation.  Our encoding strategy is simple -- pack the first 8 bytes
 * of a strxfrm() blob into a Datum (on little-endian machines, the 8 bytes are
 * stored in reverse order), and treat it as an unsigned integer.  When the "C"
 * locale is used just memcpy() from original instead.
 */
export function varstr_abbrev_convert(original: Datum, ssup: SortSupportData): Datum {
  let max_prefix_bytes: number = 0;
  let sss: VarStringSortSupport = null;
  let authoritative: Ptr = null;
  let authoritative_data: Ptr = null;
  let res: Datum[] = [0];
  let pres: Ptr = null;
  let len: number = 0;
  let hash: number = 0;
  done: {
    max_prefix_bytes = 8;
    sss = ssup.ssup_extra;
    authoritative = pg_detoast_datum_packed(DatumGetPointer(original));
    authoritative_data = VARDATA_ANY(authoritative);
    // working state
    pres = newBytes(8);
    // memset(), so any non-overwritten bytes are NUL
    memset(pres, 0, max_prefix_bytes);
    len = VARSIZE_ANY_EXHDR(authoritative) | 0;
    // Get number of bytes, ignoring trailing spaces
    if (sss.typid === BPCHAROID) {
      len = bpchartruelen(authoritative_data, len);
    }
    // If we're using the C collation, use memcpy(), rather than strxfrm(), to
    // abbreviate keys.  The full comparator for the C locale is also
    // memcmp().  This should be faster than strxfrm().
    if (sss.collate_c) {
      memcpy(pres, authoritative_data, len < max_prefix_bytes ? len : max_prefix_bytes);
    } else {
      let bsize: number = 0;
      // We're not using the C collation, so fall back on strxfrm or ICU
      // analogs.
      // By convention, we use buffer 1 to store and NUL-terminate
      if (len >= sss.buflen1) {
        sss.buflen1 = (len + 1 > (sss.buflen1 * 2 < 0x3fffffff ? sss.buflen1 * 2 : 0x3fffffff) ? len + 1 : sss.buflen1 * 2 < 0x3fffffff ? sss.buflen1 * 2 : 0x3fffffff) | 0;
        sss.buf1 = repalloc(sss.buf1, sss.buflen1);
      }
      // Might be able to reuse strxfrm() blob from last call
      if (sss.last_len1 === len && sss.cache_blob && memcmp(sss.buf1, authoritative_data, len) === 0) {
        memcpy(pres, sss.buf2, max_prefix_bytes < sss.last_len2 ? max_prefix_bytes : sss.last_len2);
        // No change affecting cardinality, so no hashing required
        break done;
      }
      memcpy(sss.buf1, authoritative_data, len);
      // pg_strxfrm() and pg_strxfrm_prefix expect NUL-terminated strings.
      sss.buf1.$put(len, 0 /* \x0 */);
      sss.last_len1 = len;
      if (pg_strxfrm_prefix_enabled(sss.locale)) {
        if (sss.buflen2 < max_prefix_bytes) {
          sss.buflen2 = (max_prefix_bytes > (sss.buflen2 * 2 < 0x3fffffff ? sss.buflen2 * 2 : 0x3fffffff) ? max_prefix_bytes : sss.buflen2 * 2 < 0x3fffffff ? sss.buflen2 * 2 : 0x3fffffff) | 0;
          sss.buf2 = repalloc(sss.buf2, sss.buflen2);
        }
        bsize = pg_strxfrm_prefix(sss.buf2, sss.buf1, max_prefix_bytes, sss.locale);
        sss.last_len2 = bsize | 0;
      } else {
        // Loop: Call pg_strxfrm(), possibly enlarge buffer, and try
        // again.  The pg_strxfrm() function leaves the result buffer
        // content undefined if the result did not fit, so we need to
        // retry until everything fits, even though we only need the first
        // few bytes in the end.
        for (;;) {
          bsize = pg_strxfrm(sss.buf2, sss.buf1, sss.buflen2, sss.locale);
          sss.last_len2 = bsize | 0;
          if (bsize < sss.buflen2) {
            break;
          }
          // Grow buffer and retry.
          sss.buflen2 = (bsize + 1 > (sss.buflen2 * 2 < 0x3fffffff ? sss.buflen2 * 2 : 0x3fffffff) ? bsize + 1 : sss.buflen2 * 2 < 0x3fffffff ? sss.buflen2 * 2 : 0x3fffffff) | 0;
          sss.buf2 = repalloc(sss.buf2, sss.buflen2);
        }
      }
      // Every Datum byte is always compared.  This is safe because the
      // strxfrm() blob is itself NUL terminated, leaving no danger of
      // misinterpreting any NUL bytes not intended to be interpreted as
      // logically representing termination.
      memcpy(pres, sss.buf2, max_prefix_bytes < bsize ? max_prefix_bytes : bsize);
    }
    // Maintain approximate cardinality of both abbreviated keys and original,
    // authoritative keys using HyperLogLog.  Used as cheap insurance against
    // the worst case, where we do many string transformations for no saving
    // in full strcoll()-based comparisons.  These statistics are used by
    // varstr_abbrev_abort().
    //
    // First, Hash key proper, or a significant fraction of it.  Mix in length
    // in order to compensate for cases where differences are past
    // PG_CACHE_LINE_SIZE bytes, so as to limit the overhead of hashing.
    hash = DatumGetUInt32(hash_any(authoritative_data, len < 128 ? len : 128));
    if (len > PG_CACHE_LINE_SIZE) {
      hash = (hash ^ DatumGetUInt32(hash_uint32(len >>> 0))) >>> 0;
    }
    addHyperLogLog(sss.full_card, hash);
    {
      // Hash abbreviated key
      let tmp: number = 0;
      tmp = keyHash(shortKey(pres));
      hash = DatumGetUInt32(hash_uint32(tmp));
    }
    addHyperLogLog(sss.abbr_card, hash);
    // Cache result, perhaps saving an expensive strxfrm() call next time
    sss.cache_blob = true;
  }
  // Byteswap on little-endian machines.
  //
  // This is needed so that ssup_datum_unsigned_cmp() (an unsigned integer
  // 3-way comparator) works correctly on all platforms.  If we didn't do
  // this, the comparator would have to call memcmp() with a pair of
  // pointers to the first byte of each abbreviated key, which is slower.
  res[0] = shortKey(pres);
  // Don't leak memory here
  if ((authoritative ?? 0) !== original) {
    pfree(authoritative);
  }
  return res[0];
}

/**
 * Callback for estimating effectiveness of abbreviated key optimization, using
 * heuristic rules.  Returns value indicating if the abbreviation optimization
 * should be aborted, based on its projected effectiveness.
 */
export function varstr_abbrev_abort(memtupcount: number, ssup: SortSupportData): boolean {
  const sss: VarStringSortSupport = ssup.ssup_extra;
  let abbrev_distinct: number = 0;
  let key_distinct: number = 0;
  // Have a little patience
  if (memtupcount < 100) {
    return false;
  }
  abbrev_distinct = estimateHyperLogLog(sss.abbr_card);
  key_distinct = estimateHyperLogLog(sss.full_card);
  // Clamp cardinality estimates to at least one distinct value.  While
  // NULLs are generally disregarded, if only NULL values were seen so far,
  // that might misrepresent costs if we failed to clamp.
  if (abbrev_distinct < 1) {
    abbrev_distinct = 1;
  }
  if (key_distinct < 1) {
    key_distinct = 1;
  }
  // In the worst case all abbreviated keys are identical, while at the same
  // time there are differences within full key strings not captured in
  // abbreviations.
  if (trace_sort) {
    const norm_abbrev_card: number = abbrev_distinct / memtupcount;
    elog(15, $c, 2237, 'varstr_abbrev_abort')?.("varstr_abbrev: abbrev_distinct after %d: %f (key_distinct: %f, norm_abbrev_card: %f, prop_card: %f)", memtupcount, abbrev_distinct, key_distinct, norm_abbrev_card, sss.prop_card);
  }
  // If the number of distinct abbreviated keys approximately matches the
  // number of distinct authoritative original keys, that's reason enough to
  // proceed.  We can win even with a very low cardinality set if most
  // tie-breakers only memcmp().  This is by far the most important
  // consideration.
  //
  // While comparisons that are resolved at the abbreviated key level are
  // considerably cheaper than tie-breakers resolved with memcmp(), both of
  // those two outcomes are so much cheaper than a full strcoll() once
  // sorting is underway that it doesn't seem worth it to weigh abbreviated
  // cardinality against the overall size of the set in order to more
  // accurately model costs.  Assume that an abbreviated comparison, and an
  // abbreviated comparison with a cheap memcmp()-based authoritative
  // resolution are equivalent.
  if (abbrev_distinct > key_distinct * sss.prop_card) {
    // When we have exceeded 10,000 tuples, decay required cardinality
    // aggressively for next call.
    //
    // This is useful because the number of comparisons required on
    // average increases at a linearithmic rate, and at roughly 10,000
    // tuples that factor will start to dominate over the linear costs of
    // string transformation (this is a conservative estimate).  The decay
    // rate is chosen to be a little less aggressive than halving -- which
    // (since we're called at points at which memtupcount has doubled)
    // would never see the cost model actually abort past the first call
    // following a decay.  This decay rate is mostly a precaution against
    // a sudden, violent swing in how well abbreviated cardinality tracks
    // full key cardinality.  The decay also serves to prevent a marginal
    // case from being aborted too late, when too much has already been
    // invested in string transformation.
    //
    // It's possible for sets of several million distinct strings with
    // mere tens of thousands of distinct abbreviated keys to still
    // benefit very significantly.  This will generally occur provided
    // each abbreviated key is a proxy for a roughly uniform number of the
    // set's full keys. If it isn't so, we hope to catch that early and
    // abort.  If it isn't caught early, by the time the problem is
    // apparent it's probably not worth aborting.
    if (memtupcount > 10000) {
      sss.prop_card *= 0.65;
    }
    return false;
  }
  // Abort abbreviation strategy.
  //
  // The worst case, where all abbreviated keys are identical while all
  // original strings differ will typically only see a regression of about
  // 10% in execution time for small to medium sized lists of strings.
  // Whereas on modern CPUs where cache stalls are the dominant cost, we can
  // often expect very large improvements, particularly with sets of strings
  // of moderately high to high abbreviated cardinality.  There is little to
  // lose but much to gain, which our strategy reflects.
  if (trace_sort) {
    elog(15, $c, 2304, 'varstr_abbrev_abort')?.("varstr_abbrev: aborted abbreviation at %d (abbrev_distinct: %f, key_distinct: %f, prop_card: %f)", memtupcount, abbrev_distinct, key_distinct, sss.prop_card);
  }
  return true;
}

/**
 * Generic equalimage support function for character type's operator classes.
 * Disables the use of deduplication with nondeterministic collations.
 */
export function btvarstrequalimage(fcinfo: FunctionCallInfoBaseData): Datum {
  const collid: Oid = fcinfo.fncollation;
  let locale: pg_locale_struct = null;
  check_collation_set(collid);
  locale = pg_newlocale_from_collation(collid);
  return BoolGetDatum(locale.deterministic);
}

export function text_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: Ptr = null;
  result = text_cmp(arg1, arg2, fcinfo.fncollation) > 0 ? arg1 : arg2;
  return result ?? 0;
}

export function text_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: Ptr = null;
  result = text_cmp(arg1, arg2, fcinfo.fncollation) < 0 ? arg1 : arg2;
  return result ?? 0;
}

/** Cross-type comparison functions for types text and name. */
export function nameeqtext(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: NameData = DatumGetName(fcinfo.args[0].value);
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const len1: number = strlen(arg1.data);
  const len2: number = VARSIZE_ANY_EXHDR(arg2);
  const collid: Oid = fcinfo.fncollation;
  let result: boolean = false;
  check_collation_set(collid);
  if (collid === C_COLLATION_OID) {
    result = len1 === len2 && memcmp(arg1.data, VARDATA_ANY(arg2), len1) === 0;
  } else {
    result = varstr_cmp(arg1.data, len1 | 0, VARDATA_ANY(arg2), len2 | 0, collid) === 0;
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function texteqname(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: NameData = DatumGetName(fcinfo.args[1].value);
  const len1: number = VARSIZE_ANY_EXHDR(arg1);
  const len2: number = strlen(arg2.data);
  const collid: Oid = fcinfo.fncollation;
  let result: boolean = false;
  check_collation_set(collid);
  if (collid === C_COLLATION_OID) {
    result = len1 === len2 && memcmp(VARDATA_ANY(arg1), arg2.data, len1) === 0;
  } else {
    result = varstr_cmp(VARDATA_ANY(arg1), len1 | 0, arg2.data, len2 | 0, collid) === 0;
  }
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  return BoolGetDatum(result);
}

export function namenetext(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: NameData = DatumGetName(fcinfo.args[0].value);
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const len1: number = strlen(arg1.data);
  const len2: number = VARSIZE_ANY_EXHDR(arg2);
  const collid: Oid = fcinfo.fncollation;
  let result: boolean = false;
  check_collation_set(collid);
  if (collid === C_COLLATION_OID) {
    result = !(len1 === len2 && memcmp(arg1.data, VARDATA_ANY(arg2), len1) === 0);
  } else {
    result = !(varstr_cmp(arg1.data, len1 | 0, VARDATA_ANY(arg2), len2 | 0, collid) === 0);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function textnename(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: NameData = DatumGetName(fcinfo.args[1].value);
  const len1: number = VARSIZE_ANY_EXHDR(arg1);
  const len2: number = strlen(arg2.data);
  const collid: Oid = fcinfo.fncollation;
  let result: boolean = false;
  check_collation_set(collid);
  if (collid === C_COLLATION_OID) {
    result = !(len1 === len2 && memcmp(VARDATA_ANY(arg1), arg2.data, len1) === 0);
  } else {
    result = !(varstr_cmp(VARDATA_ANY(arg1), len1 | 0, arg2.data, len2 | 0, collid) === 0);
  }
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  return BoolGetDatum(result);
}

export function btnametextcmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: NameData = DatumGetName(fcinfo.args[0].value);
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = varstr_cmp(arg1.data, strlen(arg1.data) | 0, VARDATA_ANY(arg2), VARSIZE_ANY_EXHDR(arg2) | 0, fcinfo.fncollation);
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return Int32GetDatum(result);
}

export function bttextnamecmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: NameData = DatumGetName(fcinfo.args[1].value);
  let result: number = 0;
  result = varstr_cmp(VARDATA_ANY(arg1), VARSIZE_ANY_EXHDR(arg1) | 0, arg2.data, strlen(arg2.data) | 0, fcinfo.fncollation);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  return Int32GetDatum(result);
}

export function namelttext(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(DatumGetInt32(DirectFunctionCall2Coll(btnametextcmp, fcinfo.fncollation, fcinfo.args[0].value, fcinfo.args[1].value)) < 0);
}

export function nameletext(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(DatumGetInt32(DirectFunctionCall2Coll(btnametextcmp, fcinfo.fncollation, fcinfo.args[0].value, fcinfo.args[1].value)) <= 0);
}

export function namegttext(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(DatumGetInt32(DirectFunctionCall2Coll(btnametextcmp, fcinfo.fncollation, fcinfo.args[0].value, fcinfo.args[1].value)) > 0);
}

export function namegetext(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(DatumGetInt32(DirectFunctionCall2Coll(btnametextcmp, fcinfo.fncollation, fcinfo.args[0].value, fcinfo.args[1].value)) >= 0);
}

export function textltname(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(DatumGetInt32(DirectFunctionCall2Coll(bttextnamecmp, fcinfo.fncollation, fcinfo.args[0].value, fcinfo.args[1].value)) < 0);
}

export function textlename(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(DatumGetInt32(DirectFunctionCall2Coll(bttextnamecmp, fcinfo.fncollation, fcinfo.args[0].value, fcinfo.args[1].value)) <= 0);
}

export function textgtname(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(DatumGetInt32(DirectFunctionCall2Coll(bttextnamecmp, fcinfo.fncollation, fcinfo.args[0].value, fcinfo.args[1].value)) > 0);
}

export function textgename(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(DatumGetInt32(DirectFunctionCall2Coll(bttextnamecmp, fcinfo.fncollation, fcinfo.args[0].value, fcinfo.args[1].value)) >= 0);
}

/**
 * The following operators support character-by-character comparison
 * of text datums, to allow building indexes suitable for LIKE clauses.
 * Note that the regular texteq/textne comparison operators, and regular
 * support functions 1 and 2 with "C" collation are assumed to be
 * compatible with these!
 */
export function internal_text_pattern_compare(arg1: Ptr, arg2: Ptr): number {
  let result: number = 0;
  let len1: number = 0;
  let len2: number = 0;
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  result = memcmp(VARDATA_ANY(arg1), VARDATA_ANY(arg2), len1 < len2 ? len1 : len2);
  if (result !== 0) {
    return result;
  } else if (len1 < len2) {
    return -1;
  } else if (len1 > len2) {
    return 1;
  } else {
    return 0;
  }
}

export function text_pattern_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = internal_text_pattern_compare(arg1, arg2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result < 0);
}

export function text_pattern_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = internal_text_pattern_compare(arg1, arg2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result <= 0);
}

export function text_pattern_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = internal_text_pattern_compare(arg1, arg2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result >= 0);
}

export function text_pattern_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = internal_text_pattern_compare(arg1, arg2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result > 0);
}

export function bttext_pattern_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = internal_text_pattern_compare(arg1, arg2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return Int32GetDatum(result);
}

export function bttext_pattern_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(ssup.ssup_cxt);
  // Use generic string SortSupport, forcing "C" collation
  varstr_sortsupport(ssup, TEXTOID, C_COLLATION_OID);
  MemoryContextSwitchTo(oldcontext);
  return 0;
}

/**
 * text_name()
 * Converts a text type to a Name type.
 */
export function text_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let result: NameData = null;
  let len: number = 0;
  len = VARSIZE_ANY_EXHDR(s) | 0;
  // Truncate oversize input
  if (len >= NAMEDATALEN) {
    len = pg_mbcliplen(VARDATA_ANY(s), len, NAMEDATALEN - 1);
  }
  // We use palloc0 here to ensure result is zero-padded
  result = NameData.palloc(NAMEDATALEN);
  memcpy(result.data, VARDATA_ANY(s), len);
  return NameGetDatum(result);
}

/**
 * name_text()
 * Converts a Name type to a text type.
 */
export function name_text(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: NameData = DatumGetName(fcinfo.args[0].value);
  return cstring_to_text(s.data) ?? 0;
}

/**
 * textToQualifiedNameList - convert a text object to list of names
 *
 * This implements the input parsing needed by nextval() and other
 * functions that take a text parameter representing a qualified name.
 * We split the name at dots, downcase if not double-quoted, and
 * truncate names if they're too long.
 */
export function textToQualifiedNameList(textval: Ptr): List {
  let rawname: Ptr = null;
  let result: List = null;
  const namelist = [null] as Arr<List>;
  let l: ListCell = null;
  // Convert to C string (handles possible detoasting).
  // Note we rely on being able to modify rawname below.
  rawname = text_to_cstring(textval);
  if (!SplitIdentifierString(rawname, 46 /* '.' */, namelist)) {
    throw ereport(21, $c, 2734, 'textToQualifiedNameList')(errcode(33579140), errmsg("invalid name syntax"));
  }
  if (namelist[0] === null) {
    throw ereport(21, $c, 2739, 'textToQualifiedNameList')(errcode(33579140), errmsg("invalid name syntax"));
  }
  for (let l__state = { l: namelist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const curname: Ptr = l.ptr_value;
    result = lappend(result, makeString(pstrdup(curname)));
  }
  pfree(rawname);
  list_free(namelist[0]);
  return result;
}

/**
 * scan_quoted_identifier - In-place scanner for quoted identifiers.
 *
 * *nextp should point to the opening double-quote character, and will be
 * updated to point just past the end.  *endp is set to the position of
 * the closing quote. The return value is the identifier, or NULL if the
 * matching close-quote cannot be found.
 *
 * If we find two consecutive double quote characters, that doesn't end the
 * identifier: instead, we collapse them into a double quote and include them
 * in the resulting token. Note that this requires overwriting the rest of the
 * string in place, including the portion beyond the final value of *nextp.
 */
export function scan_quoted_identifier(endp: Arr<Ptr>, nextp: Arr<Ptr>): Ptr {
  const token: Ptr = nextp[0].$add(1);
  for (;;) {
    endp[0] = strchr(nextp[0].$add(1), 34 /* '"' */);
    if (endp[0] === null) {
      return null; // mismatched quotes
    }
    if (endp[0].$i8(1) !== 34 /* '"' */) {
      break;
    }
    // found end of quoted identifier
    // Collapse adjacent quotes into one quote, and look again
    memmove(endp[0], endp[0].$add(1), strlen(endp[0]));
    nextp[0] = endp[0];
  }
  // endp now points at the terminating quote
  nextp[0] = endp[0].$add(1);
  return token;
}

/**
 * scan_identifier - In-place scanner for quoted or unquoted identifiers.
 *
 * On success, *endp is set to the position where the caller should write '\0'
 * to null-terminate the token, and *nextp is advanced past the token (and past
 * the closing quote, if any).  The return value is the token content, or NULL
 * if there is a syntax error (mismatched quotes or empty unquoted token).
 *
 * Unquoted identifiers are terminated by whitespace or the first occurrence
 * of the separator character. Additionally, if downcase_unquoted = true,
 * unquoted identifiers are downcased in place. See scan_quoted_identifier for
 * an additional way in which we modify the string in place.
 */
export function scan_identifier(endp: Arr<Ptr>, nextp: Arr<Ptr>, separator: number, downcase_unquoted: boolean): Ptr {
  let token: Ptr = null;
  if (nextp[0].$i8(0) === 34 /* '"' */) {
    return scan_quoted_identifier(endp, nextp);
  }
  // Unquoted identifier --- extends to separator or whitespace
  token = nextp[0];
  while (nextp[0].$i8(0) !== 0 && nextp[0].$i8(0) !== separator && !scanner_isspace(nextp[0].$i8(0))) {
    nextp[0] = nextp[0].$add(1);
  }
  if (samePtr(nextp[0], token)) {
    return null; // empty token
  }
  endp[0] = nextp[0];
  if (downcase_unquoted) {
    // Downcase the identifier, using same code as main lexer does.
    //
    // XXX because we want to overwrite the input in-place, we cannot
    // support a downcasing transformation that increases the string
    // length.  This is not a problem given the current implementation of
    // downcase_truncate_identifier, but we'll probably have to do
    // something about this someday.
    const len: number = endp[0].$o - token.$o | 0;
    const downname: Ptr = downcase_truncate_identifier(token, len, false);
    strncpy(token, downname, len); // strncpy is required here
    pfree(downname);
  }
  return token;
}

/**
 * SplitIdentifierString --- parse a string containing identifiers
 *
 * This is the guts of textToQualifiedNameList, and is exported for use in
 * other situations such as parsing GUC variables.  In the GUC case, it's
 * important to avoid memory leaks, so the API is designed to minimize the
 * amount of stuff that needs to be allocated and freed.
 *
 * Inputs:
 * rawstring: the input string; must be overwritable!  On return, it's
 *        been modified to contain the separated identifiers.
 * separator: the separator punctuation expected between identifiers
 *        (typically '.' or ',').  Whitespace may also appear around
 *        identifiers.
 * Outputs:
 * namelist: filled with a palloc'd list of pointers to identifiers within
 *       rawstring.  Caller should list_free() this even on error return.
 *
 * Returns true if okay, false if there is a syntax error in the string.
 *
 * Note that an empty string is considered okay here, though not in
 * textToQualifiedNameList.
 */
export function SplitIdentifierString(rawstring: Ptr, separator: number, namelist: Arr<List>): boolean {
  const nextp = [rawstring];
  let done: boolean = false;
  namelist[0] = null;
  while (scanner_isspace(nextp[0].$i8(0))) {
    nextp[0] = nextp[0].$add(1); // skip leading whitespace
  }
  if (nextp[0].$i8(0) === 0 /* \x0 */) {
    return true; // empty string represents empty list
  }
  // At the top of the loop, we are at start of a new identifier.
  do {
    let curname: Ptr = null;
    const endp = [null] as Arr<Ptr>;
    curname = scan_identifier(endp, nextp, separator, true);
    if (curname === null) {
      return false; // mismatched quotes or empty name
    }
    while (scanner_isspace(nextp[0].$i8(0))) {
      nextp[0] = nextp[0].$add(1); // skip trailing whitespace
    }
    if (nextp[0].$i8(0) === separator) {
      nextp[0] = nextp[0].$add(1);
      while (scanner_isspace(nextp[0].$i8(0))) {
        nextp[0] = nextp[0].$add(1); // skip leading whitespace for next
      }
      // we expect another name, so done remains false
    } else if (nextp[0].$i8(0) === 0 /* \x0 */) {
      done = true;
    } else {
      return false; // invalid syntax
    }
    // Now safe to overwrite separator with a null
    endp[0].$put(0, 0 /* \x0 */);
    // Truncate name if it's overlength
    truncate_identifier(curname, strlen(curname) | 0, false);
    // Finished isolating current name --- add it to list
    namelist[0] = lappend(namelist[0], curname);
    // Loop back if we didn't reach end of string
  } while (!done);
  return true;
}

/**
 * SplitDirectoriesString --- parse a string containing file/directory names
 *
 * This works fine on file names too; the function name is historical.
 *
 * This is similar to SplitIdentifierString, except that the parsing
 * rules are meant to handle pathnames instead of identifiers: there is
 * no downcasing, embedded spaces are allowed, the max length is MAXPGPATH-1,
 * and we apply canonicalize_path() to each extracted string.  Because of the
 * last, the returned strings are separately palloc'd rather than being
 * pointers into rawstring --- but we still scribble on rawstring.
 *
 * Inputs:
 * rawstring: the input string; must be modifiable!
 * separator: the separator punctuation expected between directories
 *        (typically ',' or ';').  Whitespace may also appear around
 *        directories.
 * Outputs:
 * namelist: filled with a palloc'd list of directory names.
 *       Caller should list_free_deep() this even on error return.
 *
 * Returns true if okay, false if there is a syntax error in the string.
 *
 * Note that an empty string is considered okay here.
 */
export function SplitDirectoriesString(rawstring: Ptr, separator: number, namelist: Arr<List>): boolean {
  const nextp = [rawstring];
  let done: boolean = false;
  namelist[0] = null;
  while (scanner_isspace(nextp[0].$i8(0))) {
    nextp[0] = nextp[0].$add(1); // skip leading whitespace
  }
  if (nextp[0].$i8(0) === 0 /* \x0 */) {
    return true; // empty string represents empty list
  }
  // At the top of the loop, we are at start of a new directory.
  do {
    let curname: Ptr = null;
    const endp = [null] as Arr<Ptr>;
    if (nextp[0].$i8(0) === 34 /* '"' */) {
      // Quoted name --- collapse quote-quote pairs
      curname = scan_quoted_identifier(endp, nextp);
      if (curname === null) {
        return false; // mismatched quotes
      }
    } else {
      // Unquoted name --- extends to separator or end of string
      curname = endp[0] = nextp[0];
      while (nextp[0].$i8(0) !== 0 && nextp[0].$i8(0) !== separator) {
        // trailing whitespace should not be included in name
        if (!scanner_isspace(nextp[0].$i8(0))) {
          endp[0] = nextp[0].$add(1);
        }
        nextp[0] = nextp[0].$add(1);
      }
      if (samePtr(curname, endp[0])) {
        return false; // empty unquoted name not allowed
      }
    }
    while (scanner_isspace(nextp[0].$i8(0))) {
      nextp[0] = nextp[0].$add(1); // skip trailing whitespace
    }
    if (nextp[0].$i8(0) === separator) {
      nextp[0] = nextp[0].$add(1);
      while (scanner_isspace(nextp[0].$i8(0))) {
        nextp[0] = nextp[0].$add(1); // skip leading whitespace for next
      }
      // we expect another name, so done remains false
    } else if (nextp[0].$i8(0) === 0 /* \x0 */) {
      done = true;
    } else {
      return false; // invalid syntax
    }
    // Now safe to overwrite separator with a null
    endp[0].$put(0, 0 /* \x0 */);
    // Truncate path if it's overlength
    if (strlen(curname) >= MAXPGPATH) {
      curname.$m.i8[curname.$o + (MAXPGPATH - 1)] = 0 /* \x0 */;
    }
    // Finished isolating current name --- add it to list
    curname = pstrdup(curname);
    canonicalize_path(curname);
    namelist[0] = lappend(namelist[0], curname);
    // Loop back if we didn't reach end of string
  } while (!done);
  return true;
}

/**
 * SplitGUCList --- parse a string containing identifiers or file names
 *
 * This is used to split the value of a GUC_LIST_QUOTE GUC variable, without
 * presuming whether the elements will be taken as identifiers or file names.
 * We assume the input has already been through flatten_set_variable_args(),
 * so that we need never downcase (if appropriate, that was done already).
 * Nor do we ever truncate, since we don't know the correct max length.
 * We disallow embedded whitespace for simplicity (it shouldn't matter,
 * because any embedded whitespace should have led to double-quoting).
 * Otherwise the API is identical to SplitIdentifierString.
 *
 * XXX it's annoying to have so many copies of this string-splitting logic.
 * However, it's not clear that having one function with a bunch of option
 * flags would be much better.
 *
 * XXX there is a version of this function in src/fe_utils/string_utils.c.
 * Be sure to update that if you have to change this.
 *
 * Inputs:
 * rawstring: the input string; must be overwritable!  On return, it's
 *        been modified to contain the separated identifiers.
 * separator: the separator punctuation expected between identifiers
 *        (typically '.' or ',').  Whitespace may also appear around
 *        identifiers.
 * Outputs:
 * namelist: filled with a palloc'd list of pointers to identifiers within
 *       rawstring.  Caller should list_free() this even on error return.
 *
 * Returns true if okay, false if there is a syntax error in the string.
 */
export function SplitGUCList(rawstring: Ptr, separator: number, namelist: Arr<List>): boolean {
  const nextp = [rawstring];
  let done: boolean = false;
  namelist[0] = null;
  while (scanner_isspace(nextp[0].$i8(0))) {
    nextp[0] = nextp[0].$add(1); // skip leading whitespace
  }
  if (nextp[0].$i8(0) === 0 /* \x0 */) {
    return true; // empty string represents empty list
  }
  // At the top of the loop, we are at start of a new identifier.
  do {
    let curname: Ptr = null;
    const endp = [null] as Arr<Ptr>;
    curname = scan_identifier(endp, nextp, separator, false);
    if (curname === null) {
      return false; // mismatched quotes or empty name
    }
    while (scanner_isspace(nextp[0].$i8(0))) {
      nextp[0] = nextp[0].$add(1); // skip trailing whitespace
    }
    if (nextp[0].$i8(0) === separator) {
      nextp[0] = nextp[0].$add(1);
      while (scanner_isspace(nextp[0].$i8(0))) {
        nextp[0] = nextp[0].$add(1); // skip leading whitespace for next
      }
      // we expect another name, so done remains false
    } else if (nextp[0].$i8(0) === 0 /* \x0 */) {
      done = true;
    } else {
      return false; // invalid syntax
    }
    // Now safe to overwrite separator with a null
    endp[0].$put(0, 0 /* \x0 */);
    // Finished isolating current name --- add it to list
    namelist[0] = lappend(namelist[0], curname);
    // Loop back if we didn't reach end of string
  } while (!done);
  return true;
}

/**
 * appendStringInfoText
 *
 * Append a text to str.
 * Like appendStringInfoString(str, text_to_cstring(t)) but faster.
 */
export function appendStringInfoText(str: StringInfoData, t: Ptr): void {
  appendBinaryStringInfo(str, VARDATA_ANY(t), VARSIZE_ANY_EXHDR(t) | 0);
}

/**
 * replace_text
 * replace all occurrences of 'old_sub_str' in 'orig_str'
 * with 'new_sub_str' to form 'new_str'
 *
 * returns 'orig_str' if 'old_sub_str' == '' or 'orig_str' == ''
 * otherwise returns 'new_str'
 */
export function replace_text(fcinfo: FunctionCallInfoBaseData): Datum {
  const src_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const from_sub_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const to_sub_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let src_text_len: number = 0;
  let from_sub_text_len: number = 0;
  let ret_text: Ptr = null;
  let chunk_len: number = 0;
  let curr_ptr: Ptr = null;
  let start_ptr: Ptr = null;
  let found: boolean = false;
  src_text_len = VARSIZE_ANY_EXHDR(src_text) | 0;
  from_sub_text_len = VARSIZE_ANY_EXHDR(from_sub_text) | 0;
  // Return unmodified source string if empty source or pattern
  if (src_text_len < 1 || from_sub_text_len < 1) {
    return src_text ?? 0;
  }
  const state_ = new TextPositionState();
  text_position_setup(src_text, from_sub_text, fcinfo.fncollation, state_);
  found = text_position_next(state_);
  // When the from_sub_text is not found, there is nothing to do.
  if (!found) {
    text_position_cleanup(state_);
    return src_text ?? 0;
  }
  curr_ptr = text_position_get_match_ptr(state_);
  start_ptr = VARDATA_ANY(src_text);
  const str = new StringInfoData();
  initStringInfo(str);
  do {
    CHECK_FOR_INTERRUPTS();
    // copy the data skipped over by last text_position_next()
    chunk_len = curr_ptr.$o - start_ptr.$o | 0;
    appendBinaryStringInfo(str, start_ptr, chunk_len);
    appendStringInfoText(str, to_sub_text);
    start_ptr = curr_ptr.$add(state_.last_match_len);
    found = text_position_next(state_);
    if (found) {
      curr_ptr = text_position_get_match_ptr(state_);
    }
  } while (found);
  // copy trailing data
  chunk_len = src_text.$add(VARSIZE_ANY(src_text)).$o - start_ptr.$o | 0;
  appendBinaryStringInfo(str, start_ptr, chunk_len);
  text_position_cleanup(state_);
  ret_text = cstring_to_text_with_len(str.data, str.len);
  pfree(str.data);
  return ret_text ?? 0;
}

/**
 * check_replace_text_has_escape
 *
 * Returns 0 if text contains no backslashes that need processing.
 * Returns 1 if text contains backslashes, but not regexp submatch specifiers.
 * Returns 2 if text contains regexp submatch specifiers (\1 .. \9).
 */
export function check_replace_text_has_escape(replace_text: Ptr): number {
  let $tmp: Ptr;
  let result: number = 0;
  let p$: Mem = memOf($tmp = VARDATA_ANY(replace_text)), p = offOf($tmp);
  const p_end: Ptr = ptrTo(p$, p + VARSIZE_ANY_EXHDR(replace_text));
  while (p < p_end.$o) {
    // Find next escape char, if any.
    p$ = memOf($tmp = memchr(ptrTo(p$, p), 92 /* '\' */, p_end.$o - p)), p = offOf($tmp);
    if (p$ === null) {
      break;
    }
    p++;
    // Note: a backslash at the end doesn't require extra processing.
    if (p < p_end.$o) {
      if (p$.i8[p] >= 49 /* '1' */ && p$.i8[p] <= 57 /* '9' */) {
        return 2; // Found a submatch specifier, so done
      }
      result = 1; // Found some other sequence, keep looking
      p++;
    }
  }
  return result;
}

/**
 * appendStringInfoRegexpSubstr
 *
 * Append replace_text to str, substituting regexp back references for
 * \n escapes.  start_ptr is the start of the match in the source string,
 * at logical character position data_pos.
 */
export function appendStringInfoRegexpSubstr(str: StringInfoData, replace_text: Ptr, pmatch: pg_regmatch_t, start_ptr: Ptr, data_pos: number): void {
  let $tmp: Ptr;
  let p$: Mem = memOf($tmp = VARDATA_ANY(replace_text)), p = offOf($tmp);
  const p_end: Ptr = ptrTo(p$, p + VARSIZE_ANY_EXHDR(replace_text));
  while (p < p_end.$o) {
    const chunk_start: Ptr = ptrTo(p$, p);
    let so: number = 0;
    let eo: number = 0;
    // Find next escape char, if any.
    p$ = memOf($tmp = memchr(ptrTo(p$, p), 92 /* '\' */, p_end.$o - p)), p = offOf($tmp);
    if (p$ === null) {
      p$ = memOf(p_end), p = offOf(p_end);
    }
    // Copy the text we just scanned over, if any.
    if (p > chunk_start.$o) {
      appendBinaryStringInfo(str, chunk_start, p - chunk_start.$o | 0);
    }
    // Done if at end of string, else advance over escape char.
    if (p >= p_end.$o) {
      break;
    }
    p++;
    if (p >= p_end.$o) {
      // Escape at very end of input.  Treat same as unexpected char
      appendStringInfoChar(str, 92 /* '\' */);
      break;
    }
    if (p$.i8[p] >= 49 /* '1' */ && p$.i8[p] <= 57 /* '9' */) {
      // Use the back reference of regexp.
      const idx: number = p$.i8[p] - 48 /* '0' */;
      so = pg_regmatch_t.at(pmatch, idx).rm_so | 0;
      eo = pg_regmatch_t.at(pmatch, idx).rm_eo | 0;
      p++;
    } else if (p$.i8[p] === 38 /* '&' */) {
      // Use the entire matched string.
      so = pmatch.rm_so | 0;
      eo = pmatch.rm_eo | 0;
      p++;
    } else if (p$.i8[p] === 92 /* '\' */) {
      // \\ means transfer one \ to output.
      appendStringInfoChar(str, 92 /* '\' */);
      p++;
      continue;
    } else {
      // If escape char is not followed by any expected char, just treat
      // it as ordinary data to copy.  (XXX would it be better to throw
      // an error?)
      appendStringInfoChar(str, 92 /* '\' */);
      continue;
    }
    if (so >= 0 && eo >= 0) {
      // Copy the text that is back reference of regexp.  Note so and eo
      // are counted in characters not bytes.
      let chunk_start$: Mem = null, chunk_start = 0;
      let chunk_len: number = 0;
      chunk_start$ = memOf(start_ptr), chunk_start = offOf(start_ptr);
      chunk_start += charlen_to_bytelen(ptrTo(chunk_start$, chunk_start), so - data_pos);
      chunk_len = charlen_to_bytelen(ptrTo(chunk_start$, chunk_start), eo - so);
      appendBinaryStringInfo(str, ptrTo(chunk_start$, chunk_start), chunk_len);
    }
  }
}

/**
 * replace_text_regexp
 *
 * replace substring(s) in src_text that match pattern with replace_text.
 * The replace_text can contain backslash markers to substitute
 * (parts of) the matched text.
 *
 * cflags: regexp compile flags.
 * collation: collation to use.
 * search_start: the character (not byte) offset in src_text at which to
 * begin searching.
 * n: if 0, replace all matches; if > 0, replace only the N'th match.
 */
export function replace_text_regexp(src_text: Ptr, pattern_text: Ptr, replace_text: Ptr, cflags: number, collation: Oid, search_start: number, n: number): Ptr {
  let $tmp: Ptr;
  let ret_text: Ptr = null;
  let re: pg_regex_t = null;
  const src_text_len: number = VARSIZE_ANY_EXHDR(src_text) | 0;
  let nmatches: number = 0;
  // main match, plus \1 to \9
  let nmatch: number = 10;
  let data: Arr<pg_wchar> = null;
  let data_len: number = 0;
  let data_pos: number = 0;
  let start_ptr$: Mem = null, start_ptr = 0;
  let escape_status: number = 0;
  const buf = new StringInfoData();
  initStringInfo(buf);
  // Convert data string to wide characters.
  data = numbers(Uint32Array, src_text_len + 1);
  data_len = pg_mb2wchar_with_len(VARDATA_ANY(src_text), data, src_text_len);
  // Check whether replace_text has escapes, especially regexp submatches.
  escape_status = check_replace_text_has_escape(replace_text);
  // If no regexp submatches, we can use REG_NOSUB.
  if (escape_status < 2) {
    cflags |= REG_NOSUB;
    // Also tell pg_regexec we only want the whole-match location.
    nmatch = 1;
  }
  // Prepare the regexp.
  re = RE_compile_and_cache(pattern_text, cflags, collation);
  // start_ptr points to the data_pos'th character of src_text
  start_ptr$ = memOf($tmp = VARDATA_ANY(src_text)), start_ptr = offOf($tmp);
  data_pos = 0;
  const pmatch = allocArray(pg_regmatch_t, 10);
  while (search_start <= data_len) {
    let regexec_result: number = 0;
    CHECK_FOR_INTERRUPTS();
    regexec_result = pg_regexec(re, data, data_len, search_start, null, nmatch, firstOf(pmatch), 0);
    // no details
    if (regexec_result === REG_NOMATCH) {
      break;
    }
    if (regexec_result !== REG_OKAY) {
      const errMsg = newBytes(100);
      pg_regerror(regexec_result, re, errMsg, 100);
      throw ereport(21, $c, 3412, 'replace_text_regexp')(errcode(302252162), errmsg("regular expression failed: %s", errMsg));
    }
    // Count matches, and decide whether to replace this match.
    nmatches++;
    if (n > 0 && nmatches !== n) {
      // No, so advance search_start, but not start_ptr/data_pos. (Thus,
      // we treat the matched text as if it weren't matched, and copy it
      // to the output later.)
      search_start = pmatch[0].rm_eo | 0;
      if (pmatch[0].rm_so === pmatch[0].rm_eo) {
        search_start++;
      }
      continue;
    }
    // Copy the text to the left of the match position.  Note we are given
    // character not byte indexes.
    if (pmatch[0].rm_so - data_pos > 0) {
      let chunk_len: number = 0;
      chunk_len = charlen_to_bytelen(ptrTo(start_ptr$, start_ptr), pmatch[0].rm_so - data_pos | 0);
      appendBinaryStringInfo(buf, ptrTo(start_ptr$, start_ptr), chunk_len);
      // Advance start_ptr over that text, to avoid multiple rescans of
      // it if the replace_text contains multiple back-references.
      start_ptr += chunk_len;
      data_pos = pmatch[0].rm_so | 0;
    }
    // Copy the replace_text, processing escapes if any are present.
    if (escape_status > 0) {
      appendStringInfoRegexpSubstr(buf, replace_text, firstOf(pmatch), ptrTo(start_ptr$, start_ptr), data_pos);
    } else {
      appendStringInfoText(buf, replace_text);
    }
    // Advance start_ptr and data_pos over the matched text.
    start_ptr += charlen_to_bytelen(ptrTo(start_ptr$, start_ptr), pmatch[0].rm_eo - data_pos | 0);
    data_pos = pmatch[0].rm_eo | 0;
    // If we only want to replace one occurrence, we're done.
    if (n > 0) {
      break;
    }
    // Advance search position.  Normally we start the next search at the
    // end of the previous match; but if the match was of zero length, we
    // have to advance by one character, or we'd just find the same match
    // again.
    search_start = data_pos;
    if (pmatch[0].rm_so === pmatch[0].rm_eo) {
      search_start++;
    }
  }
  // Copy the text to the right of the last match.
  if (data_pos < data_len) {
    let chunk_len: number = 0;
    chunk_len = src_text.$add(VARSIZE_ANY(src_text)).$o - start_ptr | 0;
    appendBinaryStringInfo(buf, ptrTo(start_ptr$, start_ptr), chunk_len);
  }
  ret_text = cstring_to_text_with_len(buf.data, buf.len);
  pfree(buf.data);
  pfree(typed(data, "u32"));
  return ret_text;
}

/**
 * split_part
 * parse input string based on provided field separator
 * return N'th item (1 based, negative counts from end)
 */
export function split_part(fcinfo: FunctionCallInfoBaseData): Datum {
  const inputstring: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const fldsep: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let fldnum: number = DatumGetInt32(fcinfo.args[2].value);
  let inputstring_len: number = 0;
  let fldsep_len: number = 0;
  let start_ptr: Ptr = null;
  let end_ptr: Ptr = null;
  let result_text: Ptr = null;
  let found: boolean = false;
  // field number is 1 based
  if (fldnum === 0) {
    throw ereport(21, $c, 3524, 'split_part')(errcode(50856066), errmsg("field position must not be zero"));
  }
  inputstring_len = VARSIZE_ANY_EXHDR(inputstring) | 0;
  fldsep_len = VARSIZE_ANY_EXHDR(fldsep) | 0;
  // return empty string for empty input string
  if (inputstring_len < 1) {
    return cstring_to_text($("")) ?? 0;
  }
  // handle empty field separator
  if (fldsep_len < 1) {
    // if first or last field, return input string, else empty string
    if (fldnum === 1 || fldnum === -1) {
      return inputstring ?? 0;
    } else {
      return cstring_to_text($("")) ?? 0;
    }
  }
  const state_ = new TextPositionState();
  // find the first field separator
  text_position_setup(inputstring, fldsep, fcinfo.fncollation, state_);
  found = text_position_next(state_);
  // special case if fldsep not found at all
  if (!found) {
    text_position_cleanup(state_);
    // if first or last field, return input string, else empty string
    if (fldnum === 1 || fldnum === -1) {
      return inputstring ?? 0;
    } else {
      return cstring_to_text($("")) ?? 0;
    }
  }
  // take care of a negative field number (i.e. count from the right) by
  // converting to a positive field number; we need total number of fields
  if (fldnum < 0) {
    // we found a fldsep, so there are at least two fields
    let numfields: number = 2;
    while (text_position_next(state_)) {
      numfields++;
    }
    // special case of last field does not require an extra pass
    if (fldnum === -1) {
      start_ptr = text_position_get_match_ptr(state_).$add(state_.last_match_len);
      end_ptr = VARDATA_ANY(inputstring).$add(inputstring_len);
      text_position_cleanup(state_);
      return cstring_to_text_with_len(start_ptr, end_ptr.$o - start_ptr.$o | 0) ?? 0;
    }
    // else, convert fldnum to positive notation
    fldnum += numfields + 1;
    // if nonexistent field, return empty string
    if (fldnum <= 0) {
      text_position_cleanup(state_);
      return cstring_to_text($("")) ?? 0;
    }
    // reset to pointing at first match, but now with positive fldnum
    text_position_reset(state_);
    found = text_position_next(state_);
  }
  // identify bounds of first field
  start_ptr = VARDATA_ANY(inputstring);
  end_ptr = text_position_get_match_ptr(state_);
  while (found && --fldnum > 0) {
    // identify bounds of next field
    start_ptr = end_ptr.$add(state_.last_match_len);
    found = text_position_next(state_);
    if (found) {
      end_ptr = text_position_get_match_ptr(state_);
    }
  }
  text_position_cleanup(state_);
  if (fldnum > 0) {
    // N'th field separator not found
    // if last field requested, return it, else empty string
    if (fldnum === 1) {
      const last_len: number = start_ptr.$o - VARDATA_ANY(inputstring).$o | 0;
      result_text = cstring_to_text_with_len(start_ptr, inputstring_len - last_len);
    } else {
      result_text = cstring_to_text($(""));
    }
  } else {
    // non-last field requested
    result_text = cstring_to_text_with_len(start_ptr, end_ptr.$o - start_ptr.$o | 0);
  }
  return result_text ?? 0;
}

/** Convenience function to return true when two text params are equal. */
export function text_isequal(txt1: Ptr, txt2: Ptr, collid: Oid): boolean {
  return DatumGetBool(DirectFunctionCall2Coll(texteq, collid, txt1 ?? 0, txt2 ?? 0));
}

/**
 * text_to_array
 * parse input string and return text array of elements,
 * based on provided field separator
 */
export function text_to_array(fcinfo: FunctionCallInfoBaseData): Datum {
  const tstate = new SplitTextOutputData();
  // For array output, tstate should start as all zeroes
  if (!split_text(fcinfo, tstate)) {
    fcinfo.isnull = true;
    return 0;
  }
  if (tstate.astate === null) {
    return construct_empty_array(25) ?? 0;
  }
  return makeArrayResult(tstate.astate, CurrentMemoryContext);
}

/**
 * text_to_array_null
 * parse input string and return text array of elements,
 * based on provided field separator and null string
 *
 * This is a separate entry point only to prevent the regression tests from
 * complaining about different argument sets for the same internal function.
 */
export function text_to_array_null(fcinfo: FunctionCallInfoBaseData): Datum {
  return text_to_array(fcinfo);
}

/**
 * text_to_table
 * parse input string and return table of elements,
 * based on provided field separator
 */
export function text_to_table(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsi: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  const tstate = new SplitTextOutputData();
  tstate.astate = null;
  InitMaterializedSRF(fcinfo, MAT_SRF_USE_EXPECTED_DESC);
  tstate.tupstore = rsi.setResult;
  tstate.tupdesc = rsi.setDesc;
  split_text(fcinfo, tstate);
  return 0;
}

/**
 * text_to_table_null
 * parse input string and return table of elements,
 * based on provided field separator and null string
 *
 * This is a separate entry point only to prevent the regression tests from
 * complaining about different argument sets for the same internal function.
 */
export function text_to_table_null(fcinfo: FunctionCallInfoBaseData): Datum {
  return text_to_table(fcinfo);
}

/**
 * Common code for text_to_array, text_to_array_null, text_to_table
 * and text_to_table_null functions.
 *
 * These are not strict so we have to test for null inputs explicitly.
 * Returns false if result is to be null, else returns true.
 *
 * Note that if the result is valid but empty (zero elements), we return
 * without changing *tstate --- caller must handle that case, too.
 */
export function split_text(fcinfo: FunctionCallInfoBaseData, tstate: SplitTextOutputData): boolean {
  let $tmp: Ptr;
  let inputstring: Ptr = null;
  let fldsep: Ptr = null;
  let null_string: Ptr = null;
  const collation: Oid = fcinfo.fncollation;
  let inputstring_len: number = 0;
  let fldsep_len: number = 0;
  let start_ptr$: Mem = null, start_ptr = 0;
  let result_text: Ptr = null;
  // when input string is NULL, then result is NULL too
  if (fcinfo.args[0].isnull) {
    return false;
  }
  inputstring = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  // fldsep can be NULL
  if (!fcinfo.args[1].isnull) {
    fldsep = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  } else {
    fldsep = null;
  }
  // null_string can be NULL or omitted
  if (fcinfo.nargs > 2 && !fcinfo.args[2].isnull) {
    null_string = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  } else {
    null_string = null;
  }
  if (fldsep !== null) {
    // Normal case with non-null fldsep.  Use the text_position machinery
    // to search for occurrences of fldsep.
    inputstring_len = VARSIZE_ANY_EXHDR(inputstring) | 0;
    fldsep_len = VARSIZE_ANY_EXHDR(fldsep) | 0;
    // return empty set for empty input string
    if (inputstring_len < 1) {
      return true;
    }
    // empty field separator: return input string as a one-element set
    if (fldsep_len < 1) {
      split_text_accum_result(tstate, inputstring, null_string, collation);
      return true;
    }
    const state_ = new TextPositionState();
    text_position_setup(inputstring, fldsep, collation, state_);
    start_ptr$ = memOf($tmp = VARDATA_ANY(inputstring)), start_ptr = offOf($tmp);
    for (;;) {
      let found: boolean = false;
      let end_ptr: Ptr = null;
      let chunk_len: number = 0;
      CHECK_FOR_INTERRUPTS();
      found = text_position_next(state_);
      if (!found) {
        // fetch last field
        chunk_len = inputstring.$add(VARSIZE_ANY(inputstring)).$o - start_ptr | 0;
        end_ptr = null; // not used, but some compilers complain
      } else {
        // fetch non-last field
        end_ptr = text_position_get_match_ptr(state_);
        chunk_len = end_ptr.$o - start_ptr | 0;
      }
      // build a temp text datum to pass to split_text_accum_result
      result_text = cstring_to_text_with_len(ptrTo(start_ptr$, start_ptr), chunk_len);
      // stash away this field
      split_text_accum_result(tstate, result_text, null_string, collation);
      pfree(result_text);
      if (!found) {
        break;
      }
      start_ptr$ = memOf($tmp = end_ptr.$add(state_.last_match_len)), start_ptr = offOf($tmp);
    }
    text_position_cleanup(state_);
  } else {
    let end_ptr: Ptr = null;
    // When fldsep is NULL, each character in the input string becomes a
    // separate element in the result set.  The separator is effectively
    // the space between characters.
    inputstring_len = VARSIZE_ANY_EXHDR(inputstring) | 0;
    start_ptr$ = memOf($tmp = VARDATA_ANY(inputstring)), start_ptr = offOf($tmp);
    end_ptr = ptrTo(start_ptr$, start_ptr + inputstring_len);
    while (inputstring_len > 0) {
      const chunk_len: number = pg_mblen_range(ptrTo(start_ptr$, start_ptr), end_ptr);
      CHECK_FOR_INTERRUPTS();
      // build a temp text datum to pass to split_text_accum_result
      result_text = cstring_to_text_with_len(ptrTo(start_ptr$, start_ptr), chunk_len);
      // stash away this field
      split_text_accum_result(tstate, result_text, null_string, collation);
      pfree(result_text);
      start_ptr += chunk_len;
      inputstring_len -= chunk_len;
    }
  }
  return true;
}

/**
 * Add text item to result set (table or array).
 *
 * This is also responsible for checking to see if the item matches
 * the null_string, in which case we should emit NULL instead.
 */
export function split_text_accum_result(tstate: SplitTextOutputData, field_value: Ptr, null_string: Ptr, collation: Oid): void {
  let is_null: boolean = false;
  if (null_string !== null && text_isequal(field_value, null_string, collation)) {
    is_null = true;
  }
  if (tstate.tupstore) {
    const values = newArray<Datum>(1, 0);
    values[0] = field_value ?? 0;
    const nulls = newArray(1, false);
    nulls[0] = is_null;
    tuplestore_putvalues(tstate.tupstore, tstate.tupdesc, values, nulls);
  } else {
    tstate.astate = accumArrayResult(tstate.astate, field_value ?? 0, is_null, TEXTOID, CurrentMemoryContext);
  }
}

/**
 * array_to_text
 * concatenate Cstring representation of input array elements
 * using provided field separator
 */
export function array_to_text(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const fldsep: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  return array_to_text_internal(fcinfo, v, fldsep, null) ?? 0;
}

/**
 * array_to_text_null
 * concatenate Cstring representation of input array elements
 * using provided field separator and null string
 *
 * This version is not strict so we have to test for null inputs explicitly.
 */
export function array_to_text_null(fcinfo: FunctionCallInfoBaseData): Datum {
  let v: ArrayType = null;
  let fldsep: Ptr = null;
  let null_string: Ptr = null;
  // returns NULL when first or second parameter is NULL
  if (fcinfo.args[0].isnull || fcinfo.args[1].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  v = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  fldsep = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  // NULL null string is passed through as a null pointer
  if (!fcinfo.args[2].isnull) {
    null_string = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)));
  } else {
    null_string = null;
  }
  return array_to_text_internal(fcinfo, v, fldsep, null_string) ?? 0;
}

/** common code for array_to_text and array_to_text_null functions */
export function array_to_text_internal(fcinfo: FunctionCallInfoBaseData, v: ArrayType, fldsep: Ptr, null_string: Ptr): Ptr {
  let $tmp: Ptr;
  let result: Ptr = null;
  let nitems: number = 0;
  let dims: Arr<number> = null;
  let ndims: number = 0;
  let element_type: Oid = 0;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let typalignby: number = 0;
  let printed: boolean = false;
  let p: Ptr = null;
  let bitmap$: Mem = null, bitmap = 0;
  let bitmask: number = 0;
  let i: number = 0;
  let my_extra: ArrayMetaState = null;
  ndims = v.ndim;
  dims = arrAt(v.$add(ArrayType.$size), "i32");
  nitems = ArrayGetNItems(ndims, dims);
  // if there are no elements, return an empty string
  if (nitems === 0) {
    return cstring_to_text_with_len($(""), 0);
  }
  element_type = v.elemtype;
  const buf = new StringInfoData();
  initStringInfo(buf);
  // We arrange to look up info about element type, including its output
  // conversion proc, only once per series of calls, assuming the element
  // type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null) {
    fcinfo.flinfo.fn_extra = new ArrayMetaState();
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.element_type = ~element_type >>> 0;
  }
  if (my_extra.element_type !== element_type) {
    // Get info about element type, including its output conversion proc
    get_type_io_data(element_type, IOFunc_output, my_extra.typlen$, my_extra.typbyval$, fieldRef(my_extra, "typalign", "i8"), fieldRef(my_extra, "typdelim", "i8"), my_extra.typioparam$, my_extra.typiofunc$);
    fmgr_info_cxt(my_extra.typiofunc, my_extra.proc, fcinfo.flinfo.fn_mcxt);
    my_extra.element_type = element_type;
  }
  typlen = my_extra.typlen;
  typbyval = my_extra.typbyval;
  typalign = my_extra.typalign;
  typalignby = typalign_to_alignby(typalign);
  p = v.$add(v.dataoffset !== 0 ? v.dataoffset : alignDown(ArrayType.$size + 8 * v.ndim + 7, 8));
  bitmap$ = memOf($tmp = v.dataoffset !== 0 ? v.$add(ArrayType.$size + (8 * v.ndim)) : null), bitmap = offOf($tmp);
  bitmask = 1;
  for (i = 0; i < nitems; i++) {
    let itemvalue: Datum = 0;
    let value: Ptr = null;
    // Get source element, checking for NULL
    if (bitmap$ !== null && (bitmap$.u8[bitmap] & bitmask) === 0) {
      // if null_string is NULL, we just ignore null elements
      if (null_string !== null) {
        if (printed) {
          appendStringInfo(buf, "%s%s", fldsep, null_string);
        } else {
          appendStringInfoString(buf, null_string);
        }
        printed = true;
      }
    } else {
      itemvalue = fetch_att(p, typbyval, typlen);
      value = OutputFunctionCall(my_extra.proc, itemvalue);
      if (printed) {
        appendStringInfo(buf, "%s%s", fldsep, value);
      } else {
        appendStringInfoString(buf, value);
      }
      printed = true;
      p = typlen > 0 ? p.$add(typlen) : typlen === -1 ? p.$add(VARSIZE_ANY(p)) : p.$add(strlen(p) + 1);
      p = alignPtr(p, typalignby);
    }
    // advance bitmap pointer if any
    if (bitmap$ !== null) {
      bitmask <<= 1;
      if (bitmask === 0x100) {
        bitmap++;
        bitmask = 1;
      }
    }
  }
  result = cstring_to_text_with_len(buf.data, buf.len);
  pfree(buf.data);
  return result;
}

/**
 * Workhorse for to_bin, to_oct, and to_hex.  Note that base must be > 1 and <=
 * 16.
 */
export function convert_to_base(value: bigint, base: number): Ptr {
  const digits: Ptr = $("0123456789abcdef");
  // We size the buffer for to_bin's longest possible return value.
  const buf = newBytes(64);
  const end: Ptr = buf.$add(64);
  let ptr$: Mem = memOf(end), ptr = offOf(end);
  do {
    ptr$.i8[--ptr] = digits.$m.i8[digits.$o + Number(value % BigInt.asUintN(64, BigInt(base)))];
    value = value / BigInt.asUintN(64, BigInt(base));
  } while (ptr > buf.$o && value !== 0n);
  return cstring_to_text_with_len(ptrTo(ptr$, ptr), end.$o - ptr | 0);
}

/**
 * Convert an integer to a string containing a base-2 (binary) representation
 * of the number.
 */
export function to_bin32(fcinfo: FunctionCallInfoBaseData): Datum {
  const value: bigint = BigInt(DatumGetInt32(fcinfo.args[0].value) >>> 0);
  return convert_to_base(value, 2) ?? 0;
}

export function to_bin64(fcinfo: FunctionCallInfoBaseData): Datum {
  const value: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[0].value));
  return convert_to_base(value, 2) ?? 0;
}

/**
 * Convert an integer to a string containing a base-8 (oct) representation of
 * the number.
 */
export function to_oct32(fcinfo: FunctionCallInfoBaseData): Datum {
  const value: bigint = BigInt(DatumGetInt32(fcinfo.args[0].value) >>> 0);
  return convert_to_base(value, 8) ?? 0;
}

export function to_oct64(fcinfo: FunctionCallInfoBaseData): Datum {
  const value: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[0].value));
  return convert_to_base(value, 8) ?? 0;
}

/**
 * Convert an integer to a string containing a base-16 (hex) representation of
 * the number.
 */
export function to_hex32(fcinfo: FunctionCallInfoBaseData): Datum {
  const value: bigint = BigInt(DatumGetInt32(fcinfo.args[0].value) >>> 0);
  return convert_to_base(value, 16) ?? 0;
}

export function to_hex64(fcinfo: FunctionCallInfoBaseData): Datum {
  const value: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[0].value));
  return convert_to_base(value, 16) ?? 0;
}

/**
 * Return the size of a datum, possibly compressed
 *
 * Works on any data type
 */
export function pg_column_size(fcinfo: FunctionCallInfoBaseData): Datum {
  const value: Datum = fcinfo.args[0].value;
  let result: number = 0;
  let typlen: number = 0;
  // On first call, get the input type's typlen, and save at *fn_extra
  if (fcinfo.flinfo.fn_extra === null) {
    // Lookup the datatype of the supplied argument
    const argtypeid: Oid = get_fn_expr_argtype(fcinfo.flinfo, 0);
    typlen = get_typlen(argtypeid);
    if (typlen === 0) {
      // should not happen
      throw elog(21, $c, 4174, 'pg_column_size')("cache lookup failed for type %u", argtypeid);
    }
    fcinfo.flinfo.fn_extra = MemoryContextAlloc(fcinfo.flinfo.fn_mcxt, 4);
    asArr(fcinfo.flinfo.fn_extra, "i32")[0] = typlen;
  } else {
    typlen = asArr(fcinfo.flinfo.fn_extra, "i32")[0];
  }
  if (typlen === -1) {
    // varlena type, possibly toasted
    result = toast_datum_size(value) | 0;
  } else if (typlen === -2) {
    // cstring
    result = strlen(DatumGetCString(value)) + 1 | 0;
  } else {
    // ordinary fixed-width type
    result = typlen;
  }
  return Int32GetDatum(result);
}

/**
 * Return the compression method stored in the compressed attribute.  Return
 * NULL for non varlena type or uncompressed data.
 */
export function pg_column_compression(fcinfo: FunctionCallInfoBaseData): Datum {
  let typlen: number = 0;
  let result: Ptr = null;
  let cmid: ToastCompressionId = 0;
  // On first call, get the input type's typlen, and save at *fn_extra
  if (fcinfo.flinfo.fn_extra === null) {
    // Lookup the datatype of the supplied argument
    const argtypeid: Oid = get_fn_expr_argtype(fcinfo.flinfo, 0);
    typlen = get_typlen(argtypeid);
    if (typlen === 0) {
      // should not happen
      throw elog(21, $c, 4221, 'pg_column_compression')("cache lookup failed for type %u", argtypeid);
    }
    fcinfo.flinfo.fn_extra = MemoryContextAlloc(fcinfo.flinfo.fn_mcxt, 4);
    asArr(fcinfo.flinfo.fn_extra, "i32")[0] = typlen;
  } else {
    typlen = asArr(fcinfo.flinfo.fn_extra, "i32")[0];
  }
  if (typlen !== -1) {
    fcinfo.isnull = true;
    return 0;
  }
  // get the compression method id stored in the compressed varlena
  cmid = toast_get_compression_id(DatumGetPointer(fcinfo.args[0].value));
  if (cmid === TOAST_INVALID_COMPRESSION_ID) {
    fcinfo.isnull = true;
    return 0;
  }
  // convert compression method id to compression method name
  switch (cmid) {
    case TOAST_PGLZ_COMPRESSION_ID:
      result = $("pglz");
      break;
    case TOAST_LZ4_COMPRESSION_ID:
      result = $("lz4");
      break;
    default:
      throw elog(21, $c, 4249, 'pg_column_compression')("invalid compression method id %d", cmid);
  }
  return cstring_to_text(result) ?? 0;
}

/**
 * Return the chunk_id of the on-disk TOASTed value.  Return NULL if the value
 * is un-TOASTed or not on-disk.
 */
export function pg_column_toast_chunk_id(fcinfo: FunctionCallInfoBaseData): Datum {
  let typlen: number = 0;
  let attr: Ptr = null;
  // On first call, get the input type's typlen, and save at *fn_extra
  if (fcinfo.flinfo.fn_extra === null) {
    // Lookup the datatype of the supplied argument
    const argtypeid: Oid = get_fn_expr_argtype(fcinfo.flinfo, 0);
    typlen = get_typlen(argtypeid);
    if (typlen === 0) {
      // should not happen
      throw elog(21, $c, 4274, 'pg_column_toast_chunk_id')("cache lookup failed for type %u", argtypeid);
    }
    fcinfo.flinfo.fn_extra = MemoryContextAlloc(fcinfo.flinfo.fn_mcxt, 4);
    asArr(fcinfo.flinfo.fn_extra, "i32")[0] = typlen;
  } else {
    typlen = asArr(fcinfo.flinfo.fn_extra, "i32")[0];
  }
  if (typlen !== -1) {
    fcinfo.isnull = true;
    return 0;
  }
  attr = DatumGetPointer(fcinfo.args[0].value);
  if (!VARATT_IS_EXTERNAL_ONDISK(attr)) {
    fcinfo.isnull = true;
    return 0;
  }
  const toast_pointer = varatt_external.alloc();
  {
    const attre: Ptr = attr;
    memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
  }
  return ObjectIdGetDatum(toast_pointer.va_valueid);
}

// string_agg - Concatenates values and returns string.
//
// Syntax: string_agg(value text, delimiter text) RETURNS text
//
// Note: Any NULL values are ignored. The first-call delimiter isn't
// actually used at all, and on subsequent calls the delimiter precedes
// the associated value.

/** subroutine to initialize state */
export function makeStringAggState(fcinfo: FunctionCallInfoBaseData): StringInfoData {
  let state_: StringInfoData = null;
  const aggcontext = [null] as Arr<MemoryContextData>;
  let oldcontext: MemoryContextData = null;
  if (AggCheckCallContext(fcinfo, aggcontext) === 0) {
    // cannot be called directly because of internal-type argument
    throw elog(21, $c, 4317, 'makeStringAggState')("string_agg_transfn called in non-aggregate context");
  }
  // Create state in aggregate context.  It'll stay there across subsequent
  // calls.
  oldcontext = MemoryContextSwitchTo(aggcontext[0]);
  state_ = makeStringInfo();
  MemoryContextSwitchTo(oldcontext);
  return state_;
}

export function string_agg_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: StringInfoData = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Append the value unless null, preceding it with the delimiter.
  if (!fcinfo.args[1].isnull) {
    const value: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
    let isfirst: boolean = false;
    // You might think we can just throw away the first delimiter, however
    // we must keep it as we may be a parallel worker doing partial
    // aggregation building a state to send to the main process.  We need
    // to keep the delimiter of every aggregation so that the combine
    // function can properly join up the strings of two separately
    // partially aggregated results.  The first delimiter is only stripped
    // off in the final function.  To know how much to strip off the front
    // of the string, we store the length of the first delimiter in the
    // StringInfo's cursor field, which we don't otherwise need here.
    if (state_ === null) {
      state_ = makeStringAggState(fcinfo);
      isfirst = true;
    }
    if (!fcinfo.args[2].isnull) {
      const delim: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
      appendStringInfoText(state_, delim);
      if (isfirst) {
        state_.cursor = VARSIZE_ANY_EXHDR(delim) | 0;
      }
    }
    appendStringInfoText(state_, value);
  }
  // The transition type for string_agg() is declared to be "internal",
  // which is a pass-by-value type the same size as a pointer.
  if (state_) {
    return state_ ?? 0;
  }
  fcinfo.isnull = true;
  return 0;
}

/**
 * string_agg_combine
 *   Aggregate combine function for string_agg(text) and string_agg(bytea)
 */
export function string_agg_combine(fcinfo: FunctionCallInfoBaseData): Datum {
  let state1: StringInfoData = null;
  let state2: StringInfoData = null;
  const agg_context = [null] as Arr<MemoryContextData>;
  if (AggCheckCallContext(fcinfo, agg_context) === 0) {
    throw elog(21, $c, 4394, 'string_agg_combine')("aggregate function called in non-aggregate context");
  }
  state1 = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  state2 = fcinfo.args[1].isnull ? null : DatumGetPointer(fcinfo.args[1].value);
  if (state2 === null) {
    // NULL state2 is easy, just return state1, which we know is already
    // in the agg_context
    if (state1 === null) {
      fcinfo.isnull = true;
      return 0;
    }
    return state1 ?? 0;
  }
  if (state1 === null) {
    // We must copy state2's data into the agg_context
    let old_context: MemoryContextData = null;
    old_context = MemoryContextSwitchTo(agg_context[0]);
    state1 = makeStringAggState(fcinfo);
    appendBinaryStringInfo(state1, state2.data, state2.len);
    state1.cursor = state2.cursor;
    MemoryContextSwitchTo(old_context);
  } else if (state2.len > 0) {
    // Combine ... state1->cursor does not change in this case
    appendBinaryStringInfo(state1, state2.data, state2.len);
  }
  return state1 ?? 0;
}

/**
 * string_agg_serialize
 *   Aggregate serialize function for string_agg(text) and string_agg(bytea)
 *
 * This is strict, so we need not handle NULL input
 */
export function string_agg_serialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: StringInfoData = null;
  let result: Ptr = null;
  // cannot be called directly because of internal-type argument
  state_ = DatumGetPointer(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  // cursor
  pq_sendint(buf, state_.cursor >>> 0, 4);
  // data
  pq_sendbytes(buf, state_.data, state_.len);
  result = pq_endtypsend(buf);
  return result ?? 0;
}

/**
 * string_agg_deserialize
 *   Aggregate deserial function for string_agg(text) and string_agg(bytea)
 *
 * This is strict, so we need not handle NULL input
 */
export function string_agg_deserialize(fcinfo: FunctionCallInfoBaseData): Datum {
  let sstate: Ptr = null;
  let result: StringInfoData = null;
  let data: Ptr = null;
  let datalen: number = 0;
  // cannot be called directly because of internal-type argument
  sstate = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const buf = new StringInfoData();
  // Initialize a StringInfo so that we can "receive" it using the standard
  // recv-function infrastructure.
  initReadOnlyStringInfo(buf, VARDATA_ANY(sstate), VARSIZE_ANY_EXHDR(sstate) | 0);
  result = makeStringAggState(fcinfo);
  // cursor
  result.cursor = pq_getmsgint(buf, 4) | 0;
  // data
  datalen = VARSIZE_ANY_EXHDR(sstate) - 4 | 0;
  data = pq_getmsgbytes(buf, datalen);
  appendBinaryStringInfo(result, data, datalen);
  pq_getmsgend(buf);
  return result ?? 0;
}

export function string_agg_finalfn(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: StringInfoData = null;
  // cannot be called directly because of internal-type argument
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  if (state_ !== null) {
    // As per comment in transfn, strip data before the cursor position
    return cstring_to_text_with_len(state_.data.$add(state_.cursor), state_.len - state_.cursor) ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * Prepare cache with fmgr info for the output functions of the datatypes of
 * the arguments of a concat-like function, beginning with argument "argidx".
 * (Arguments before that will have corresponding slots in the resulting
 * FmgrInfo array, but we don't fill those slots.)
 */
export function build_concat_foutcache(fcinfo: FunctionCallInfoBaseData, argidx: number): FmgrInfo {
  let foutcache: FmgrInfo = null;
  let i: number = 0;
  // We keep the info in fn_mcxt so it survives across calls
  foutcache = allocObjs(FmgrInfo, fcinfo.nargs);
  for (i = argidx; i < fcinfo.nargs; i++) {
    let valtype: Oid = 0;
    const typOutput = [0];
    const typIsVarlena = [false];
    valtype = get_fn_expr_argtype(fcinfo.flinfo, i);
    if (valtype === 0) {
      throw elog(21, $c, 4547, 'build_concat_foutcache')("could not determine data type of concat() input");
    }
    getTypeOutputInfo(valtype, typOutput, typIsVarlena);
    fmgr_info_cxt(typOutput[0], FmgrInfo.at(foutcache, i), fcinfo.flinfo.fn_mcxt);
  }
  fcinfo.flinfo.fn_extra = foutcache;
  return foutcache;
}

/**
 * Implementation of both concat() and concat_ws().
 *
 * sepstr is the separator string to place between values.
 * argidx identifies the first argument to concatenate (counting from zero);
 * note that this must be constant across any one series of calls.
 *
 * Returns NULL if result should be NULL, else text value.
 */
export function concat_internal(sepstr: Ptr, argidx: number, fcinfo: FunctionCallInfoBaseData): Ptr {
  let result: Ptr = null;
  let foutcache: FmgrInfo = null;
  let first_arg: boolean = true;
  let i: number = 0;
  // concat(VARIADIC some-array) is essentially equivalent to
  // array_to_text(), ie concat the array elements with the given separator.
  // So we just pass the case off to that code.
  if (get_fn_expr_variadic(fcinfo.flinfo)) {
    let arr: ArrayType = null;
    // Should have just the one argument
    // concat(VARIADIC NULL) is defined as NULL
    if (fcinfo.args[argidx].isnull) {
      return null;
    }
    // Non-null argument had better be an array.  We assume that any call
    // context that could let get_fn_expr_variadic return true will have
    // checked that a VARIADIC-labeled parameter actually is an array.  So
    // it should be okay to just Assert that it's an array rather than
    // doing a full-fledged error check.
    // OK, safe to fetch the array value
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[argidx].value)));
    // And serialize the array.  We tell array_to_text to ignore null
    // elements, which matches the behavior of the loop below.
    return array_to_text_internal(fcinfo, arr, sepstr, null);
  }
  const str = new StringInfoData();
  // Normal case without explicit VARIADIC marker
  initStringInfo(str);
  // Get output function info, building it if first time through
  foutcache = fcinfo.flinfo.fn_extra;
  if (foutcache === null) {
    foutcache = build_concat_foutcache(fcinfo, argidx);
  }
  for (i = argidx; i < fcinfo.nargs; i++) {
    if (!fcinfo.args[i].isnull) {
      const value: Datum = fcinfo.args[i].value;
      // add separator if appropriate
      if (first_arg) {
        first_arg = false;
      } else {
        appendStringInfoString(str, sepstr);
      }
      // call the appropriate type output function, append the result
      appendStringInfoString(str, OutputFunctionCall(FmgrInfo.at(foutcache, i), value));
    }
  }
  result = cstring_to_text_with_len(str.data, str.len);
  pfree(str.data);
  return result;
}

/** Concatenate all arguments. NULL arguments are ignored. */
export function text_concat(fcinfo: FunctionCallInfoBaseData): Datum {
  let result: Ptr = null;
  result = concat_internal($(""), 0, fcinfo);
  if (result === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return result ?? 0;
}

/**
 * Concatenate all but first argument value with separators. The first
 * parameter is used as the separator. NULL arguments are ignored.
 */
export function text_concat_ws(fcinfo: FunctionCallInfoBaseData): Datum {
  let sep: Ptr = null;
  let result: Ptr = null;
  // return NULL when separator is NULL
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  sep = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  result = concat_internal(sep, 1, fcinfo);
  if (result === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return result ?? 0;
}

/**
 * Return first n characters in the string. When n is negative,
 * return all but last |n| characters.
 */
export function text_left(fcinfo: FunctionCallInfoBaseData): Datum {
  let n: number = DatumGetInt32(fcinfo.args[1].value);
  if (n < 0) {
    const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    const p: Ptr = VARDATA_ANY(str);
    const len: number = VARSIZE_ANY_EXHDR(str) | 0;
    let rlen: number = 0;
    n = pg_mbstrlen_with_len(p, len) + n;
    rlen = pg_mbcharcliplen(p, len, n);
    return cstring_to_text_with_len(p, rlen) ?? 0;
  } else {
    return text_substring(fcinfo.args[0].value, 1, n, false) ?? 0;
  }
}

/**
 * Return last n characters in the string. When n is negative,
 * return all but first |n| characters.
 */
export function text_right(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const p: Ptr = VARDATA_ANY(str);
  const len: number = VARSIZE_ANY_EXHDR(str) | 0;
  let n: number = DatumGetInt32(fcinfo.args[1].value);
  let off: number = 0;
  if (n < 0) {
    // Negating PG_INT32_MIN would overflow, so clamp instead.  Any n
    // whose absolute value is at least the string's length skips the
    // whole string, and len can't exceed PG_INT32_MAX, so this is
    // equivalent.
    if (n === -2147483648) {
      n = PG_INT32_MAX;
    } else {
      n = -n;
    }
  } else {
    n = pg_mbstrlen_with_len(p, len) - n;
  }
  off = pg_mbcharcliplen(p, len, n);
  return cstring_to_text_with_len(p.$add(off), len - off) ?? 0;
}

/** Return reversed string */
export function text_reverse(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const str: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let p$: Mem = memOf($tmp = VARDATA_ANY(str)), p = offOf($tmp);
  const len: number = VARSIZE_ANY_EXHDR(str) | 0;
  const endp: Ptr = ptrTo(p$, p + len);
  let result: Ptr = null;
  let dst$: Mem = null, dst = 0;
  result = palloc(len + VARHDRSZ);
  dst$ = memOf($tmp = VARDATA(result).$add(len)), dst = offOf($tmp);
  SET_VARSIZE(result, len + VARHDRSZ);
  if (pg_database_encoding_max_length() > 1) {
    // multibyte version
    while (p < endp.$o) {
      let sz: number = 0;
      sz = pg_mblen_range(ptrTo(p$, p), endp);
      dst -= sz;
      memcpy(ptrTo(dst$, dst), ptrTo(p$, p), sz);
      p += sz;
    }
  } else {
    // single byte version
    while (p < endp.$o) {
      dst$.i8[--dst] = p$.i8[p++];
    }
  }
  return result ?? 0;
}

// Support macros for text_format()

// is minus flag present?

/** Returns a formatted string */
export function text_format(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let fmt: Ptr = null;
  let cp$: Mem = null, cp = 0;
  let start_ptr: Ptr = null;
  let end_ptr: Ptr = null;
  let result: Ptr = null;
  let arg: number = 0;
  let funcvariadic: boolean = false;
  let nargs: number = 0;
  const elements = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  let element_type: Oid = InvalidOid;
  let prev_type: Oid = InvalidOid;
  let prev_width_type: Oid = InvalidOid;
  // When format string is null, immediately return null
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  // If argument is marked VARIADIC, expand array into elements
  if (get_fn_expr_variadic(fcinfo.flinfo)) {
    let arr: ArrayType = null;
    const elmlen = [0];
    const elmbyval = [false];
    const elmalign = byteBox(0);
    const nitems = [0];
    // Should have just the one argument
    // If argument is NULL, we treat it as zero-length array
    if (fcinfo.args[1].isnull) {
      nitems[0] = 0;
    } else {
      // Non-null argument had better be an array.  We assume that any
      // call context that could let get_fn_expr_variadic return true
      // will have checked that a VARIADIC-labeled parameter actually is
      // an array.  So it should be okay to just Assert that it's an
      // array rather than doing a full-fledged error check.
      // OK, safe to fetch the array value
      arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
      // Get info about array element type
      element_type = arr.elemtype;
      get_typlenbyvalalign(element_type, elmlen, elmbyval, elmalign);
      // Extract all array elements
      deconstruct_array(arr, element_type, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o], elements, nulls, nitems);
    }
    nargs = nitems[0] + 1;
    funcvariadic = true;
  } else {
    // Non-variadic case, we'll process the arguments individually
    nargs = fcinfo.nargs;
    funcvariadic = false;
  }
  // Setup for main loop.
  fmt = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  start_ptr = VARDATA_ANY(fmt);
  end_ptr = start_ptr.$add(VARSIZE_ANY_EXHDR(fmt));
  const str = new StringInfoData();
  initStringInfo(str);
  arg = 1; // next argument position to print
  const typoutputinfo_width = new FmgrInfo();
  const typoutputfinfo = new FmgrInfo();
  // Scan format string, looking for conversion specifiers.
  for (cp$ = memOf(start_ptr), cp = offOf(start_ptr); cp < end_ptr.$o; ptrTo(cp$, cp++)) {
    const argpos = [0];
    const widthpos = [0];
    const flags = [0];
    const width = [0];
    let value: Datum = 0;
    let isNull: boolean = false;
    let typid: Oid = 0;
    // If it's not the start of a conversion specifier, just copy it to
    // the output buffer.
    if (cp$.i8[cp] !== 37 /* '%' */) {
      str.len + 1 >= str.maxlen ? appendStringInfoChar(str, cp$.i8[cp]) : (str.data.$put(str.len, cp$.i8[cp]), str.data.$put(++str.len, 0 /* \x0 */));
      continue;
    }
    if (++cp >= end_ptr.$o) {
      throw ereport(21, $c, 4895, 'text_format')(errcode(50856066), errmsg("unterminated format() type specifier"), errhint("For a single \"%%\" use \"%%%%\"."));
    }
    // Easy case: %% outputs a single %
    if (cp$.i8[cp] === 37 /* '%' */) {
      str.len + 1 >= str.maxlen ? appendStringInfoChar(str, cp$.i8[cp]) : (str.data.$put(str.len, cp$.i8[cp]), str.data.$put(++str.len, 0 /* \x0 */));
      continue;
    }
    // Parse the optional portions of the format specifier
    cp$ = memOf($tmp = text_format_parse_format(ptrTo(cp$, cp), end_ptr, argpos, widthpos, flags, width)), cp = offOf($tmp);
    // Next we should see the main conversion specifier.  Whether or not
    // an argument position was present, it's known that at least one
    // character remains in the string at this point.  Experience suggests
    // that it's worth checking that that character is one of the expected
    // ones before we try to fetch arguments, so as to produce the least
    // confusing response to a mis-formatted specifier.
    if (strchr($("sIL"), cp$.i8[cp]) === null) {
      throw ereport(21, $c, 4918, 'text_format')(errcode(50856066), errmsg("unrecognized format() type specifier \"%.*s\"", pg_mblen_range(ptrTo(cp$, cp), end_ptr), ptrTo(cp$, cp)), errhint("For a single \"%%\" use \"%%%%\"."));
    }
    // If indirect width was specified, get its value
    if (widthpos[0] >= 0) {
      // Collect the specified or next argument position
      if (widthpos[0] > 0) {
        arg = widthpos[0];
      }
      if (arg >= nargs) {
        throw ereport(21, $c, 4931, 'text_format')(errcode(50856066), errmsg("too few arguments for format()"));
      }
      // Get the value and type of the selected argument
      if (!funcvariadic) {
        value = fcinfo.args[arg].value;
        isNull = fcinfo.args[arg].isnull;
        typid = get_fn_expr_argtype(fcinfo.flinfo, arg);
      } else {
        value = elements[0][arg - 1];
        isNull = nulls[0][arg - 1];
        typid = element_type;
      }
      if (typid === 0) {
        throw elog(21, $c, 4949, 'text_format')("could not determine data type of format() input");
      }
      arg++;
      // We can treat NULL width the same as zero
      if (isNull) {
        width[0] = 0;
      } else if (typid === INT4OID) {
        width[0] = DatumGetInt32(value);
      } else if (typid === INT2OID) {
        width[0] = DatumGetInt16(value);
      } else {
        // For less-usual datatypes, convert to text then to int
        let str: Ptr = null;
        if (typid !== prev_width_type) {
          const typoutputfunc = [0];
          const typIsVarlena = [false];
          getTypeOutputInfo(typid, typoutputfunc, typIsVarlena);
          fmgr_info(typoutputfunc[0], typoutputinfo_width);
          prev_width_type = typid;
        }
        str = OutputFunctionCall(typoutputinfo_width, value);
        // pg_strtoint32 will complain about bad data or overflow
        width[0] = pg_strtoint32(str);
        pfree(str);
      }
    }
    // Collect the specified or next argument position
    if (argpos[0] > 0) {
      arg = argpos[0];
    }
    if (arg >= nargs) {
      throw ereport(21, $c, 4988, 'text_format')(errcode(50856066), errmsg("too few arguments for format()"));
    }
    // Get the value and type of the selected argument
    if (!funcvariadic) {
      value = fcinfo.args[arg].value;
      isNull = fcinfo.args[arg].isnull;
      typid = get_fn_expr_argtype(fcinfo.flinfo, arg);
    } else {
      value = elements[0][arg - 1];
      isNull = nulls[0][arg - 1];
      typid = element_type;
    }
    if (typid === 0) {
      throw elog(21, $c, 5006, 'text_format')("could not determine data type of format() input");
    }
    arg++;
    // Get the appropriate typOutput function, reusing previous one if
    // same type as previous argument.  That's particularly useful in the
    // variadic-array case, but often saves work even for ordinary calls.
    if (typid !== prev_type) {
      const typoutputfunc = [0];
      const typIsVarlena = [false];
      getTypeOutputInfo(typid, typoutputfunc, typIsVarlena);
      fmgr_info(typoutputfunc[0], typoutputfinfo);
      prev_type = typid;
    }
    // And now we can format the value.
    switch (cp$.i8[cp]) {
      case 115 /* 's' */:
      case 73 /* 'I' */:
      case 76 /* 'L' */:
        text_format_string_conversion(str, cp$.i8[cp], typoutputfinfo, value, isNull, flags[0], width[0]);
        break;
      default:
        // should not get here, because of previous check
        throw ereport(21, $c, 5039, 'text_format')(errcode(50856066), errmsg("unrecognized format() type specifier \"%.*s\"", pg_mblen_range(ptrTo(cp$, cp), end_ptr), ptrTo(cp$, cp)), errhint("For a single \"%%\" use \"%%%%\"."));
        break;
    }
  }
  // Don't need deconstruct_array results anymore.
  if (elements[0] !== null) {
    pfree(elements[0]);
  }
  if (nulls[0] !== null) {
    pfree(nulls[0]);
  }
  // Generate results.
  result = cstring_to_text_with_len(str.data, str.len);
  pfree(str.data);
  return result ?? 0;
}

/**
 * Parse contiguous digits as a decimal number.
 *
 * Returns true if some digits could be parsed.
 * The value is returned into *value, and *ptr is advanced to the next
 * character to be parsed.
 *
 * Note parsing invariant: at least one character is known available before
 * string end (end_ptr) at entry, and this is still true at exit.
 */
export function text_format_parse_digits(ptr: Arr<Ptr>, end_ptr: Ptr, value: Arr<number>): boolean {
  let $tmp: Ptr;
  let $n: number;
  let found: boolean = false;
  let cp$: Mem = memOf($tmp = ptr[0]), cp = offOf($tmp);
  let val: number = 0;
  while (cp$.i8[cp] >= 48 /* '0' */ && cp$.i8[cp] <= 57 /* '9' */) {
    const digit: number = toInt8(cp$.i8[cp] - 48 /* '0' */);
    if (($n = val * 10) !== (val = $n | 0) || ($n = val + digit) !== (val = $n | 0)) {
      throw ereport(21, $c, 5084, 'text_format_parse_digits')(errcode(50331778), errmsg("number is out of range"));
    }
    if (++cp >= end_ptr.$o) {
      throw ereport(21, $c, 5087, 'text_format_parse_digits')(errcode(50856066), errmsg("unterminated format() type specifier"), errhint("For a single \"%%\" use \"%%%%\"."));
    }
    found = true;
  }
  ptr[0] = ptrTo(cp$, cp);
  value[0] = val;
  return found;
}

/**
 * Parse a format specifier (generally following the SUS printf spec).
 *
 * We have already advanced over the initial '%', and we are looking for
 * [argpos][flags][width]type (but the type character is not consumed here).
 *
 * Inputs are start_ptr (the position after '%') and end_ptr (string end + 1).
 * Output parameters:
 * argpos: argument position for value to be printed.  -1 means unspecified.
 * widthpos: argument position for width.  Zero means the argument position
 *     was unspecified (ie, take the next arg) and -1 means no width
 *     argument (width was omitted or specified as a constant).
 * flags: bitmask of flags.
 * width: directly-specified width value.  Zero means the width was omitted
 *     (note it's not necessary to distinguish this case from an explicit
 *     zero width value).
 *
 * The function result is the next character position to be parsed, ie, the
 * location where the type character is/should be.
 *
 * Note parsing invariant: at least one character is known available before
 * string end (end_ptr) at entry, and this is still true at exit.
 */
export function text_format_parse_format(start_ptr: Ptr, end_ptr: Ptr, argpos: Arr<number>, widthpos: Arr<number>, flags: Arr<number>, width: Arr<number>): Ptr {
  const cp = [start_ptr];
  const n = [0];
  // set defaults for output parameters
  argpos[0] = -1;
  widthpos[0] = -1;
  flags[0] = 0;
  width[0] = 0;
  // try to identify first number
  if (text_format_parse_digits(cp, end_ptr, n)) {
    if (cp[0].$i8(0) !== 36 /* '$' */) {
      // Must be just a width and a type, so we're done
      width[0] = n[0];
      return cp[0];
    }
    // The number was argument position
    argpos[0] = n[0];
    // Explicit 0 for argument index is immediately refused
    if (n[0] === 0) {
      throw ereport(21, $c, 5147, 'text_format_parse_format')(errcode(50856066), errmsg("format specifies argument 0, but arguments are numbered from 1"));
    }
    if ((cp[0] = cp[0].$add(1)).$o >= end_ptr.$o) {
      throw ereport(21, $c, 5150, 'text_format_parse_format')(errcode(50856066), errmsg("unterminated format() type specifier"), errhint("For a single \"%%\" use \"%%%%\"."));
    }
  }
  // Handle flags (only minus is supported now)
  while (cp[0].$i8(0) === 45 /* '-' */) {
    flags[0] |= TEXT_FORMAT_FLAG_MINUS;
    if ((cp[0] = cp[0].$add(1)).$o >= end_ptr.$o) {
      throw ereport(21, $c, 5157, 'text_format_parse_format')(errcode(50856066), errmsg("unterminated format() type specifier"), errhint("For a single \"%%\" use \"%%%%\"."));
    }
  }
  if (cp[0].$i8(0) === 42 /* \x2a */) {
    // Handle indirect width
    if ((cp[0] = cp[0].$add(1)).$o >= end_ptr.$o) {
      throw ereport(21, $c, 5163, 'text_format_parse_format')(errcode(50856066), errmsg("unterminated format() type specifier"), errhint("For a single \"%%\" use \"%%%%\"."));
    }
    if (text_format_parse_digits(cp, end_ptr, n)) {
      // number in this position must be closed by $
      if (cp[0].$i8(0) !== 36 /* '$' */) {
        throw ereport(21, $c, 5168, 'text_format_parse_format')(errcode(50856066), errmsg("width argument position must be ended by \"$\""));
      }
      // The number was width argument position
      widthpos[0] = n[0];
      // Explicit 0 for argument index is immediately refused
      if (n[0] === 0) {
        throw ereport(21, $c, 5175, 'text_format_parse_format')(errcode(50856066), errmsg("format specifies argument 0, but arguments are numbered from 1"));
      }
      if ((cp[0] = cp[0].$add(1)).$o >= end_ptr.$o) {
        throw ereport(21, $c, 5178, 'text_format_parse_format')(errcode(50856066), errmsg("unterminated format() type specifier"), errhint("For a single \"%%\" use \"%%%%\"."));
      }
    } else {
      widthpos[0] = 0; // width's argument position is unspecified
    }
  } else {
    // Check for direct width specification
    if (text_format_parse_digits(cp, end_ptr, n)) {
      width[0] = n[0];
    }
  }
  // cp should now be pointing at type character
  return cp[0];
}

/** Format a %s, %I, or %L conversion */
export function text_format_string_conversion(buf: StringInfoData, conversion: number, typOutputInfo: FmgrInfo, value: Datum, isNull: boolean, flags: number, width: number): void {
  let str: Ptr = null;
  // Handle NULL arguments before trying to stringify the value.
  if (isNull) {
    if (conversion === 115 /* 's' */) {
      text_format_append_string(buf, $(""), flags, width);
    } else if (conversion === 76 /* 'L' */) {
      text_format_append_string(buf, $("NULL"), flags, width);
    } else if (conversion === 73 /* 'I' */) {
      throw ereport(21, $c, 5213, 'text_format_string_conversion')(errcode(67108994), errmsg("null values cannot be formatted as an SQL identifier"));
    }
    return;
  }
  // Stringify.
  str = OutputFunctionCall(typOutputInfo, value);
  // Escape.
  if (conversion === 73 /* 'I' */) {
    // quote_identifier may or may not allocate a new string.
    text_format_append_string(buf, quote_identifier(str), flags, width);
  } else if (conversion === 76 /* 'L' */) {
    const qstr: Ptr = quote_literal_cstr(str);
    text_format_append_string(buf, qstr, flags, width);
    // quote_literal_cstr() always allocates a new string
    pfree(qstr);
  } else {
    text_format_append_string(buf, str, flags, width);
  }
  // Cleanup.
  pfree(str);
}

/** Append str to buf, padding as directed by flags/width */
export function text_format_append_string(buf: StringInfoData, str: Ptr, flags: number, width: number): void {
  let align_to_left: boolean = false;
  let len: number = 0;
  // fast path for typical easy case
  if (width === 0) {
    appendStringInfoString(buf, str);
    return;
  }
  if (width < 0) {
    // Negative width: implicit '-' flag, then take absolute value
    align_to_left = true;
    // -INT_MIN is undefined
    if (width <= INT_MIN) {
      throw ereport(21, $c, 5266, 'text_format_append_string')(errcode(50331778), errmsg("number is out of range"));
    }
    width = -width;
  } else if (flags & TEXT_FORMAT_FLAG_MINUS) {
    align_to_left = true;
  }
  len = pg_mbstrlen(str);
  if (align_to_left) {
    // left justify
    appendStringInfoString(buf, str);
    if (len < width) {
      appendStringInfoSpaces(buf, width - len);
    }
  } else {
    // right justify
    if (len < width) {
      appendStringInfoSpaces(buf, width - len);
    }
    appendStringInfoString(buf, str);
  }
}

/**
 * text_format_nv - nonvariadic wrapper for text_format function.
 *
 * note: this wrapper is necessary to pass the sanity check in opr_sanity,
 * which checks that all built-in functions that share the implementing C
 * function take the same number of arguments.
 */
export function text_format_nv(fcinfo: FunctionCallInfoBaseData): Datum {
  return text_format(fcinfo);
}

/**
 * Helper function for Levenshtein distance functions. Faster than memcmp(),
 * for this use case.
 */
export function rest_of_char_same(s1: Ptr, s2: Ptr, len: number): boolean {
  while (len > 0) {
    len--;
    if (s1.$m.i8[s1.$o + len] !== s2.$m.i8[s2.$o + len]) {
      return false;
    }
  }
  return true;
}

/**
 * Helper function for checking return value of Levenshtein distance functions.
 * We calculate it as an int64, but the distance functions return an int32.
 */
export function levenshtein_result(res: bigint): number {
  if (res < -2147483648n || res > 2147483647n) {
    throw ereport(21, $c, 5328, 'levenshtein_result')(errcode(50331778), errmsg("levenshtein distance out of range"));
  }
  return Number(BigInt.asIntN(32, res));
}

// Expand each Levenshtein distance variant

// The following *ClosestMatch() functions can be used to determine whether a
// user-provided string resembles any known valid values, which is useful for
// providing hints in log messages, among other things.  Use these functions
// like so:
//
//   initClosestMatch(&state, source_string, max_distance);
//
//   for (int i = 0; i < num_valid_strings; i++)
//     updateClosestMatch(&state, valid_strings[i]);
//
//   closestMatch = getClosestMatch(&state);

/**
 * Initialize the given state with the source string and maximum Levenshtein
 * distance to consider.
 */
export function initClosestMatch(state_: ClosestMatchState, source: Ptr, max_d: number): void {
  state_.source = source;
  state_.min_d = -1;
  state_.max_d = max_d;
  state_.match = null;
}

/**
 * If the candidate string is a closer match than the current one saved (or
 * there is no match saved), save it as the closest match.
 *
 * If the source or candidate string is NULL, empty, or too long, this function
 * takes no action.  Likewise, if the Levenshtein distance exceeds the maximum
 * allowed or more than half the characters are different, no action is taken.
 */
export function updateClosestMatch(state_: ClosestMatchState, candidate: Ptr): void {
  let dist: number = 0;
  if (state_.source === null || state_.source.$i8(0) === 0 /* \x0 */ || candidate === null || candidate.$m.i8[candidate.$o] === 0 /* \x0 */) {
    return;
  }
  // To avoid ERROR-ing, we check the lengths here instead of setting
  // 'trusted' to false in the call to varstr_levenshtein_less_equal().
  if (strlen(state_.source) > MAX_LEVENSHTEIN_STRLEN || strlen(candidate) > MAX_LEVENSHTEIN_STRLEN) {
    return;
  }
  dist = varstr_levenshtein_less_equal(state_.source, strlen(state_.source) | 0, candidate, strlen(candidate) | 0, 1, 1, 1, state_.max_d, true);
  if (dist <= state_.max_d && dist <= Math.trunc(strlen(state_.source) / 2) && (state_.min_d === -1 || dist < state_.min_d)) {
    state_.min_d = dist;
    state_.match = candidate;
  }
}

/**
 * Return the closest match.  If no suitable candidates were provided via
 * updateClosestMatch(), return NULL.
 */
export function getClosestMatch(state_: ClosestMatchState): Ptr {
  return state_.match;
}

/** Unicode support */
export function unicode_norm_form_from_string(formstr: Ptr): UnicodeNormalizationForm {
  let form: UnicodeNormalizationForm = 4294967295;
  // Might as well check this while we're here.
  if (GetDatabaseEncoding() !== PG_UTF8) {
    throw ereport(21, $c, 5435, 'unicode_norm_form_from_string')(errcode(16801924), errmsg("Unicode normalization can only be performed if server encoding is UTF8"));
  }
  if (pg_strcasecmp(formstr, $("NFC")) === 0) {
    form = UNICODE_NFC;
  } else if (pg_strcasecmp(formstr, $("NFD")) === 0) {
    form = UNICODE_NFD;
  } else if (pg_strcasecmp(formstr, $("NFKC")) === 0) {
    form = UNICODE_NFKC;
  } else if (pg_strcasecmp(formstr, $("NFKD")) === 0) {
    form = UNICODE_NFKD;
  } else {
    throw ereport(21, $c, 5448, 'unicode_norm_form_from_string')(errcode(50856066), errmsg("invalid normalization form: %s", formstr));
  }
  return form;
}

/**
 * Returns version of Unicode used by Postgres in "major.minor" format (the
 * same format as the Unicode version reported by ICU). The third component
 * ("update version") never involves additions to the character repertoire and
 * is unimportant for most purposes.
 *
 * See: https://unicode.org/versions/
 */
export function unicode_version(fcinfo: FunctionCallInfoBaseData): Datum {
  return cstring_to_text($("17.0")) ?? 0;
}

/** Returns version of Unicode used by ICU, if enabled; otherwise NULL. */
export function icu_unicode_version(fcinfo: FunctionCallInfoBaseData): Datum {
  const version: Ptr = pg_icu_unicode_version();
  if (version) {
    return cstring_to_text(version) ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * Check whether the string contains only assigned Unicode code
 * points. Requires that the database encoding is UTF-8.
 */
export function unicode_assigned(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const input: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let p$: Mem = null, p = 0;
  let size: number = 0;
  if (GetDatabaseEncoding() !== PG_UTF8) {
    throw ereport(21, $c, 5495, 'unicode_assigned')(errmsg("Unicode categorization can only be performed if server encoding is UTF8"));
  }
  // convert to char32_t
  size = pg_mbstrlen_with_len(VARDATA_ANY(input), VARSIZE_ANY_EXHDR(input) | 0);
  p$ = memOf($tmp = VARDATA_ANY(input)), p = offOf($tmp);
  for (let i: number = 0; i < size; i++) {
    const uchar: number = utf8_to_unicode(ptrTo(p$, p));
    const category: number = unicode_category(uchar) | 0;
    if (category === PG_U_UNASSIGNED) {
      return BoolGetDatum(false);
    }
    p += pg_utf_mblen_private(ptrTo(p$, p));
  }
  return BoolGetDatum(true);
}

export function unicode_normalize_func(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const input: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const formstr: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  let form: UnicodeNormalizationForm = 0;
  let size: number = 0;
  let input_chars: Arr<number> = null;
  let output_chars: Arr<number> = null;
  let p$: Mem = null, p = 0;
  let result: Ptr = null;
  let i: number = 0;
  form = unicode_norm_form_from_string(formstr);
  // convert to char32_t
  size = pg_mbstrlen_with_len(VARDATA_ANY(input), VARSIZE_ANY_EXHDR(input) | 0);
  input_chars = numbers(Uint32Array, size + 1);
  p$ = memOf($tmp = VARDATA_ANY(input)), p = offOf($tmp);
  for (i = 0; i < size; i++) {
    input_chars[i] = utf8_to_unicode(ptrTo(p$, p));
    p += pg_utf_mblen_private(ptrTo(p$, p));
  }
  input_chars[i] = 0 /* \x0 */;
  // action
  output_chars = unicode_normalize(form, input_chars);
  // convert back to UTF-8 string
  size = 0;
  for (let wp$: Arr<number> = output_chars, wp = 0; wp$[wp]; subArr(wp$, wp++)) {
    const buf = newBytes(4);
    unicode_to_utf8(wp$[wp], buf);
    size += pg_utf_mblen_private(buf);
  }
  result = palloc(size + VARHDRSZ);
  SET_VARSIZE(result, size + VARHDRSZ);
  p$ = memOf($tmp = VARDATA_ANY(result)), p = offOf($tmp);
  for (let wp$: Arr<number> = output_chars, wp = 0; wp$[wp]; subArr(wp$, wp++)) {
    unicode_to_utf8(wp$[wp], ptrTo(p$, p));
    p += pg_utf_mblen_private(ptrTo(p$, p));
  }
  return result ?? 0;
}

/**
 * Check whether the string is in the specified Unicode normalization form.
 *
 * This is done by converting the string to the specified normal form and then
 * comparing that to the original string.  To speed that up, we also apply the
 * "quick check" algorithm specified in UAX #15, which can give a yes or no
 * answer for many strings by just scanning the string once.
 *
 * This function should generally be optimized for the case where the string
 * is in fact normalized.  In that case, we'll end up looking at the entire
 * string, so it's probably not worth doing any incremental conversion etc.
 */
export function unicode_is_normalized(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const input: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const formstr: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  let form: UnicodeNormalizationForm = 0;
  let size: number = 0;
  let input_chars: Arr<number> = null;
  let output_chars: Arr<number> = null;
  let p$: Mem = null, p = 0;
  let i: number = 0;
  let quickcheck: UnicodeNormalizationQC = 0;
  let output_size: number = 0;
  let result: boolean = false;
  form = unicode_norm_form_from_string(formstr);
  // convert to char32_t
  size = pg_mbstrlen_with_len(VARDATA_ANY(input), VARSIZE_ANY_EXHDR(input) | 0);
  input_chars = numbers(Uint32Array, size + 1);
  p$ = memOf($tmp = VARDATA_ANY(input)), p = offOf($tmp);
  for (i = 0; i < size; i++) {
    input_chars[i] = utf8_to_unicode(ptrTo(p$, p));
    p += pg_utf_mblen_private(ptrTo(p$, p));
  }
  input_chars[i] = 0 /* \x0 */;
  // quick check (see UAX #15)
  quickcheck = unicode_is_normalized_quickcheck(form, input_chars);
  if ((quickcheck | 0) === UNICODE_NORM_QC_YES) {
    return BoolGetDatum(true);
  } else if ((quickcheck | 0) === UNICODE_NORM_QC_NO) {
    return BoolGetDatum(false);
  }
  // normalize and compare with original
  output_chars = unicode_normalize(form, input_chars);
  output_size = 0;
  for (let wp$: Arr<number> = output_chars, wp = 0; wp$[wp]; subArr(wp$, wp++)) {
    output_size++;
  }
  result = size === output_size && compareAs(input_chars, "u32", output_chars, "u32", size * 4) === 0;
  return BoolGetDatum(result);
}

/** Check if first n chars are hexadecimal digits */
export function isxdigits_n(instr: Ptr, n: number): boolean {
  for (let i: number = 0; i < n; i++) {
    if ((__ctype_b_loc()[0][instr.$m.i8[instr.$o + i] & 0xff] & _ISxdigit) === 0) {
      return false;
    }
  }
  return true;
}

export function hexval(c: number): number {
  if (c >= 48 /* '0' */ && c <= 57 /* '9' */) {
    return c - 48 /* '0' */ >>> 0;
  }
  if (c >= 97 /* 'a' */ && c <= 102 /* 'f' */) {
    return c - 97 /* 'a' */ + 0xa >>> 0;
  }
  if (c >= 65 /* 'A' */ && c <= 70 /* 'F' */) {
    return c - 65 /* 'A' */ + 0xa >>> 0;
  }
  throw elog(21, $c, 5652, 'hexval')("invalid hexadecimal digit");
  return 0; // not reached
}

/** Translate string with hexadecimal digits to number */
export function hexval_n(instr: Ptr, n: number): number {
  let result: number = 0;
  for (let i: number = 0; i < n; i++) {
    result = (result + ((hexval(instr.$m.i8[instr.$o + i] & 0xff) << 4 * (n - i - 1)) >>> 0)) >>> 0;
  }
  return result;
}

/** Replaces Unicode escape sequences by Unicode characters */
export function unistr(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let input_text: Ptr = null;
  let instr$: Mem = null, instr = 0;
  let len: number = 0;
  let str: StringInfoData;
  let result: Ptr = null;
  let pair_first: number = 0;
  let cbuf: Ptr;
  invalid_pair: {
    input_text = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    str = new StringInfoData();
    pair_first = 0;
    cbuf = newBytes(17);
    instr$ = memOf($tmp = VARDATA_ANY(input_text)), instr = offOf($tmp);
    len = VARSIZE_ANY_EXHDR(input_text) | 0;
    initStringInfo(str);
    while (len > 0) {
      if (instr$.i8[instr] === 92 /* '\' */) {
        if (len >= 2 && instr$.i8[instr + 1] === 92 /* '\' */) {
          if (pair_first) {
            break invalid_pair;
          }
          appendStringInfoChar(str, 92 /* '\' */);
          instr += 2;
          len -= 2;
        } else if (len >= 5 && isxdigits_n(ptrTo(instr$, instr + 1), 4) || len >= 6 && instr$.i8[instr + 1] === 117 /* 'u' */ && isxdigits_n(ptrTo(instr$, instr + 2), 4)) {
          let unicode: number = 0;
          const offset: number = instr$.i8[instr + 1] === 117 /* 'u' */ ? 2 : 1;
          unicode = hexval_n(ptrTo(instr$, instr + offset), 4);
          if (!is_valid_unicode_codepoint(unicode)) {
            throw ereport(21, $c, 5711, 'unistr')(errcode(50856066), errmsg("invalid Unicode code point: %04X", unicode));
          }
          if (pair_first) {
            if (is_utf16_surrogate_second(unicode)) {
              unicode = surrogate_pair_to_codepoint(pair_first, unicode & 0xffff);
              pair_first = 0;
            } else {
              break invalid_pair;
            }
          } else if (is_utf16_surrogate_second(unicode)) {
            break invalid_pair;
          }
          if (is_utf16_surrogate_first(unicode)) {
            pair_first = unicode & 0xffff;
          } else {
            pg_unicode_to_server(unicode, cbuf);
            appendStringInfoString(str, cbuf);
          }
          instr += 4 + offset;
          len -= 4 + offset;
        } else if (len >= 8 && instr$.i8[instr + 1] === 43 /* '+' */ && isxdigits_n(ptrTo(instr$, instr + 2), 6)) {
          let unicode: number = 0;
          unicode = hexval_n(ptrTo(instr$, instr + 2), 6);
          if (!is_valid_unicode_codepoint(unicode)) {
            throw ereport(21, $c, 5746, 'unistr')(errcode(50856066), errmsg("invalid Unicode code point: %04X", unicode));
          }
          if (pair_first) {
            if (is_utf16_surrogate_second(unicode)) {
              unicode = surrogate_pair_to_codepoint(pair_first, unicode & 0xffff);
              pair_first = 0;
            } else {
              break invalid_pair;
            }
          } else if (is_utf16_surrogate_second(unicode)) {
            break invalid_pair;
          }
          if (is_utf16_surrogate_first(unicode)) {
            pair_first = unicode & 0xffff;
          } else {
            pg_unicode_to_server(unicode, cbuf);
            appendStringInfoString(str, cbuf);
          }
          instr += 8;
          len -= 8;
        } else if (len >= 10 && instr$.i8[instr + 1] === 85 /* 'U' */ && isxdigits_n(ptrTo(instr$, instr + 2), 8)) {
          let unicode: number = 0;
          unicode = hexval_n(ptrTo(instr$, instr + 2), 8);
          if (!is_valid_unicode_codepoint(unicode)) {
            throw ereport(21, $c, 5781, 'unistr')(errcode(50856066), errmsg("invalid Unicode code point: %04X", unicode));
          }
          if (pair_first) {
            if (is_utf16_surrogate_second(unicode)) {
              unicode = surrogate_pair_to_codepoint(pair_first, unicode & 0xffff);
              pair_first = 0;
            } else {
              break invalid_pair;
            }
          } else if (is_utf16_surrogate_second(unicode)) {
            break invalid_pair;
          }
          if (is_utf16_surrogate_first(unicode)) {
            pair_first = unicode & 0xffff;
          } else {
            pg_unicode_to_server(unicode, cbuf);
            appendStringInfoString(str, cbuf);
          }
          instr += 10;
          len -= 10;
        } else {
          throw ereport(21, $c, 5810, 'unistr')(errcode(16801924), errmsg("invalid Unicode escape"), errhint("Unicode escapes must be \\XXXX, \\+XXXXXX, \\uXXXX, or \\UXXXXXXXX."));
        }
      } else {
        if (pair_first) {
          break invalid_pair;
        }
        appendStringInfoChar(str, instr$.i8[instr++]);
        len--;
      }
    }
    // unfinished surrogate pair?
    if (pair_first) {
      break invalid_pair;
    }
    result = cstring_to_text_with_len(str.data, str.len);
    pfree(str.data);
    return result ?? 0;
  }
  throw ereport(21, $c, 5835, 'unistr')(errcode(16801924), errmsg("invalid Unicode surrogate pair"));
  fcinfo.isnull = true; // keep compiler quiet
  return 0;
}
