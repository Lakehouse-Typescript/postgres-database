// varchar.c
//   Functions for the built-in types char(n) and varchar(n).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/varchar.c
import { toast_raw_datum_size } from '../../access/common/detoast.ts';
import { pq_getmsgtext } from '../../libpq/pqformat.ts';
import { exprTypmod, relabel_to_typmod } from '../../nodes/nodeFuncs.ts';
import { ArrayGetIntegerTypmods } from './arrayutils.ts';
import { pg_newlocale_from_collation, pg_strnxfrm } from './pg_locale.ts';
import { cstring_to_text, cstring_to_text_with_len, text_to_cstring, textsend, varstr_cmp, varstr_sortsupport } from './varlena.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { pg_database_encoding_max_length, pg_mbcharcliplen, pg_mbcliplen, pg_mbstrlen_with_len } from '../mb/mbutils.ts';
import { MaxAttrSize } from '../../../include/access/htup_details.ts';
import { NameData, VARHDRSZ } from '../../../include/c.ts';
import { C_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { BPCHAROID } from '../../../include/catalog/pg_type_d.ts';
import { hash_any, hash_any_extended } from '../../../include/common/hashfn.inline.ts';
import { T_Const, T_SupportRequestSimplify } from '../../../include/nodes/nodes.ts';
import { list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Ptr, memcmp, memcpy, memset, samePtr } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetChar, DatumGetInt32, DatumGetInt64, DatumGetName, DatumGetPointer, Int32GetDatum, NameGetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Const, FuncExpr } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestSimplify } from '../../../include/nodes/supportnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { pg_locale_struct } from '../../../include/utils/pg_locale.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

/** For error reports. */
const $c = 'varchar.c';

/** common code for bpchartypmodin and varchartypmodin */
export function anychar_typmodin(ta: ArrayType, typename: Ptr): number {
  let typmod: number = 0;
  let tl: Arr<number> = null;
  const n = [0];
  tl = ArrayGetIntegerTypmods(ta, n);
  // we're not too tense about good error message here because grammar
  // shouldn't allow wrong number of modifiers for CHAR
  if (n[0] !== 1) {
    throw ereport(21, $c, 46, 'anychar_typmodin')(errcode(50856066), errmsg("invalid type modifier"));
  }
  if (tl[0] < 1) {
    throw ereport(21, $c, 51, 'anychar_typmodin')(errcode(50856066), errmsg("length for type %s must be at least 1", typename));
  }
  if (tl[0] > MaxAttrSize) {
    throw ereport(21, $c, 55, 'anychar_typmodin')(errcode(50856066), errmsg("length for type %s cannot exceed %d", typename, 10485760));
  }
  // For largely historical reasons, the typmod is VARHDRSZ plus the number
  // of characters; there is enough client-side code that knows about that
  // that we'd better not change it.
  typmod = VARHDRSZ + tl[0];
  return typmod;
}

/** common code for bpchartypmodout and varchartypmodout */
export function anychar_typmodout(typmod: number): Ptr {
  const res: Ptr = palloc(64);
  if (typmod > VARHDRSZ) {
    pg_snprintf(res, 64, "(%d)", typmod - VARHDRSZ);
  } else {
    res.$m.i8[res.$o] = 0 /* \x0 */;
  }
  return res;
}

// CHAR() and VARCHAR() types are part of the SQL standard. CHAR()
// is for blank-padded string whose length is specified in CREATE TABLE.
// VARCHAR is for storing string whose length is at most the length specified
// at CREATE TABLE time.
//
// It's hard to implement these types because we cannot figure out
// the length of the type from the type itself. I changed (hopefully all) the
// fmgr calls that invoke input functions of a data type to supply the
// length also. (eg. in INSERTs, we have the tupleDescriptor which contains
// the length of the attributes and hence the exact length of the char() or
// varchar(). We pass this to bpcharin() or varcharin().) In the case where
// we cannot determine the length, we pass in -1 instead and the input
// converter does not enforce any length check.
//
// We actually implement this as a varlena so that we don't have to pass in
// the length for the comparison functions. (The difference between these
// types and "text" is that we truncate and possibly blank-pad the string
// at insertion time.)
//
//                               - ay 6/95

// bpchar - char()                             *

/**
 * bpchar_input -- common guts of bpcharin and bpcharrecv
 *
 * s is the input text of length len (may not be null-terminated)
 * atttypmod is the typmod value to apply
 *
 * Note that atttypmod is measured in characters, which
 * is not necessarily the same as the number of bytes.
 *
 * If the input string is too long, raise an error, unless the extra
 * characters are spaces, in which case they're truncated.  (per SQL)
 *
 * If escontext points to an ErrorSaveContext node, that is filled instead
 * of throwing an error; the caller must check SOFT_ERROR_OCCURRED()
 * to detect errors.
 */
export function bpchar_input(s: Ptr, len: number, atttypmod: number, escontext: Node): Ptr {
  let result: Ptr = null;
  let r: Ptr = null;
  let maxlen: number = 0;
  // If typmod is -1 (or invalid), use the actual string length
  if (atttypmod < VARHDRSZ) {
    maxlen = len;
  } else {
    let charlen: number = 0; // number of CHARACTERS in the input
    maxlen = atttypmod - VARHDRSZ;
    charlen = pg_mbstrlen_with_len(s, len | 0);
    if (charlen > maxlen) {
      // Verify that extra characters are spaces, and clip them off
      const mbmaxlen: number = pg_mbcharcliplen(s, len | 0, maxlen | 0);
      let j: number = 0;
      // at this point, len is the actual BYTE length of the input
      // string, maxlen is the max number of CHARACTERS allowed for this
      // bpchar type, mbmaxlen is the length in BYTES of those chars.
      for (j = mbmaxlen; j < len; j++) {
        if (s.$m.i8[s.$o + j] !== 32 /* ' ' */) {
          errsave(escontext, $c, 159, 'bpchar_input')?.(errcode(16777346), errmsg("value too long for type character(%zu)", maxlen));
          return null;
        }
      }
      // Now we set maxlen to the necessary byte length, not the number
      // of CHARACTERS!
      maxlen = len = mbmaxlen;
    } else {
      // Now we set maxlen to the necessary byte length, not the number
      // of CHARACTERS!
      maxlen = len + (maxlen - charlen);
    }
  }
  result = palloc(maxlen + VARHDRSZ);
  SET_VARSIZE(result, maxlen + VARHDRSZ);
  r = VARDATA(result);
  memcpy(r, s, len);
  // blank pad the string if necessary
  if (maxlen > len) {
    memset(r.$add(len), 32 /* ' ' */, maxlen - len);
  }
  return result;
}

/**
 * Convert a C string to CHARACTER internal representation.  atttypmod
 * is the declared length of the type plus VARHDRSZ.
 */
export function bpcharin(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = DatumGetCString(fcinfo.args[0].value);
  const atttypmod: number = DatumGetInt32(fcinfo.args[2].value);
  let result: Ptr = null;
  result = bpchar_input(s, strlen(s), atttypmod, fcinfo.context);
  return result ?? 0;
}

/**
 * Convert a CHARACTER value to a C string.
 *
 * Uses the text conversion functions, which is only appropriate if BpChar
 * and text are equivalent types.
 */
export function bpcharout(fcinfo: FunctionCallInfoBaseData): Datum {
  const txt: Datum = fcinfo.args[0].value;
  return CStringGetDatum(text_to_cstring(DatumGetPointer(txt)));
}

/** bpcharrecv      - converts external binary format to bpchar */
export function bpcharrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const atttypmod: number = DatumGetInt32(fcinfo.args[2].value);
  let result: Ptr = null;
  let str: Ptr = null;
  const nbytes = [0];
  str = pq_getmsgtext(buf, buf.len - buf.cursor, nbytes);
  result = bpchar_input(str, nbytes[0], atttypmod, null);
  pfree(str);
  return result ?? 0;
}

/** bpcharsend      - converts bpchar to binary format */
export function bpcharsend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as textsend, so share code
  return textsend(fcinfo);
}

/**
 * Converts a CHARACTER type to the specified size.
 *
 * maxlen is the typmod, ie, declared length plus VARHDRSZ bytes.
 * isExplicit is true if this is for an explicit cast to char(N).
 *
 * Truncation rules: for an explicit cast, silently truncate to the given
 * length; for an implicit cast, raise error unless extra characters are
 * all spaces.  (This is sort-of per SQL: the spec would actually have us
 * raise a "completion condition" for the explicit cast case, but Postgres
 * hasn't got such a concept.)
 */
export function bpchar(fcinfo: FunctionCallInfoBaseData): Datum {
  const source: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let maxlen: number = DatumGetInt32(fcinfo.args[1].value);
  const isExplicit: boolean = DatumGetBool(fcinfo.args[2].value);
  let result: Ptr = null;
  let len: number = 0;
  let r: Ptr = null;
  let s: Ptr = null;
  let i: number = 0;
  let charlen: number = 0;
  // number of characters in the input string +
  // VARHDRSZ
  // No work if typmod is invalid
  if (maxlen < VARHDRSZ) {
    return source ?? 0;
  }
  maxlen -= VARHDRSZ;
  len = VARSIZE_ANY_EXHDR(source) | 0;
  s = VARDATA_ANY(source);
  charlen = pg_mbstrlen_with_len(s, len);
  // No work if supplied data matches typmod already
  if (charlen === maxlen) {
    return source ?? 0;
  }
  if (charlen > maxlen) {
    // Verify that extra characters are spaces, and clip them off
    let maxmblen: number = 0;
    maxmblen = pg_mbcharcliplen(s, len, maxlen);
    if (!isExplicit) {
      for (i = maxmblen | 0; i < len; i++) {
        if (s.$m.i8[s.$o + i] !== 32 /* ' ' */) {
          errsave(fcinfo.context, $c, 310, 'bpchar')?.(errcode(16777346), errmsg("value too long for type character(%d)", maxlen));
          return 0;
        }
      }
    }
    len = maxmblen | 0;
    // At this point, maxlen is the necessary byte length, not the number
    // of CHARACTERS!
    maxlen = len;
  } else {
    // At this point, maxlen is the necessary byte length, not the number
    // of CHARACTERS!
    maxlen = len + (maxlen - charlen);
  }
  result = palloc(maxlen + VARHDRSZ);
  SET_VARSIZE(result, maxlen + VARHDRSZ);
  r = VARDATA(result);
  memcpy(r, s, len);
  // blank pad the string if necessary
  if (maxlen > len) {
    memset(r.$add(len), 32 /* ' ' */, maxlen - len);
  }
  return result ?? 0;
}

/**
 * char_bpchar()
 * Convert char to bpchar(1).
 */
export function char_bpchar(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: number = DatumGetChar(fcinfo.args[0].value);
  let result: Ptr = null;
  result = palloc(VARHDRSZ + 1);
  SET_VARSIZE(result, VARHDRSZ + 1);
  VARDATA(result).$put(0, c);
  return result ?? 0;
}

/**
 * bpchar_name()
 * Converts a bpchar() type to a NameData type.
 */
export function bpchar_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let s_data: Ptr = null;
  let result: NameData = null;
  let len: number = 0;
  len = VARSIZE_ANY_EXHDR(s) | 0;
  s_data = VARDATA_ANY(s);
  // Truncate oversize input
  if (len >= NAMEDATALEN) {
    len = pg_mbcliplen(s_data, len, NAMEDATALEN - 1);
  }
  // Remove trailing blanks
  while (len > 0) {
    if (s_data.$m.i8[s_data.$o + (len - 1)] !== 32 /* ' ' */) {
      break;
    }
    len--;
  }
  // We use palloc0 here to ensure result is zero-padded
  result = NameData.palloc(NAMEDATALEN);
  memcpy(result.data, s_data, len);
  return NameGetDatum(result);
}

/**
 * name_bpchar()
 * Converts a NameData type to a bpchar type.
 *
 * Uses the text conversion functions, which is only appropriate if BpChar
 * and text are equivalent types.
 */
export function name_bpchar(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: NameData = DatumGetName(fcinfo.args[0].value);
  let result: Ptr = null;
  result = cstring_to_text(s.data);
  return result ?? 0;
}

export function bpchartypmodin(fcinfo: FunctionCallInfoBaseData): Datum {
  const ta: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  return Int32GetDatum(anychar_typmodin(ta, $("char")));
}

export function bpchartypmodout(fcinfo: FunctionCallInfoBaseData): Datum {
  const typmod: number = DatumGetInt32(fcinfo.args[0].value);
  return CStringGetDatum(anychar_typmodout(typmod));
}

//  varchar - varchar(n)
//
// Note: varchar piggybacks on type text for most operations, and so has no
// C-coded functions except for I/O and typmod checking.

/**
 * varchar_input -- common guts of varcharin and varcharrecv
 *
 * s is the input text of length len (may not be null-terminated)
 * atttypmod is the typmod value to apply
 *
 * Note that atttypmod is measured in characters, which
 * is not necessarily the same as the number of bytes.
 *
 * If the input string is too long, raise an error, unless the extra
 * characters are spaces, in which case they're truncated.  (per SQL)
 *
 * If escontext points to an ErrorSaveContext node, that is filled instead
 * of throwing an error; the caller must check SOFT_ERROR_OCCURRED()
 * to detect errors.
 */
export function varchar_input(s: Ptr, len: number, atttypmod: number, escontext: Node): Ptr {
  let result: Ptr = null;
  let maxlen: number = 0;
  maxlen = atttypmod - VARHDRSZ;
  if (atttypmod >= VARHDRSZ && len > maxlen) {
    // Verify that extra characters are spaces, and clip them off
    const mbmaxlen: number = pg_mbcharcliplen(s, len | 0, maxlen | 0);
    let j: number = 0;
    for (j = mbmaxlen; j < len; j++) {
      if (s.$m.i8[s.$o + j] !== 32 /* ' ' */) {
        errsave(escontext, $c, 476, 'varchar_input')?.(errcode(16777346), errmsg("value too long for type character varying(%zu)", maxlen));
        return null;
      }
    }
    len = mbmaxlen;
  }
  // We can use cstring_to_text_with_len because VarChar and text are
  // binary-compatible types.
  result = cstring_to_text_with_len(s, len | 0);
  return result;
}

/**
 * Convert a C string to VARCHAR internal representation.  atttypmod
 * is the declared length of the type plus VARHDRSZ.
 */
export function varcharin(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = DatumGetCString(fcinfo.args[0].value);
  const atttypmod: number = DatumGetInt32(fcinfo.args[2].value);
  let result: Ptr = null;
  result = varchar_input(s, strlen(s), atttypmod, fcinfo.context);
  return result ?? 0;
}

/**
 * Convert a VARCHAR value to a C string.
 *
 * Uses the text to C string conversion function, which is only appropriate
 * if VarChar and text are equivalent types.
 */
export function varcharout(fcinfo: FunctionCallInfoBaseData): Datum {
  const txt: Datum = fcinfo.args[0].value;
  return CStringGetDatum(text_to_cstring(DatumGetPointer(txt)));
}

/** varcharrecv      - converts external binary format to varchar */
export function varcharrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const atttypmod: number = DatumGetInt32(fcinfo.args[2].value);
  let result: Ptr = null;
  let str: Ptr = null;
  const nbytes = [0];
  str = pq_getmsgtext(buf, buf.len - buf.cursor, nbytes);
  result = varchar_input(str, nbytes[0], atttypmod, null);
  pfree(str);
  return result ?? 0;
}

/** varcharsend      - converts varchar to binary format */
export function varcharsend(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as textsend, so share code
  return textsend(fcinfo);
}

/**
 * varchar_support()
 *
 * Planner support function for the varchar() length coercion function.
 *
 * Currently, the only interesting thing we can do is flatten calls that set
 * the new maximum length >= the previous maximum length.  We can ignore the
 * isExplicit argument, since that only affects truncation cases.
 */
export function varchar_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestSimplify) {
    const req: SupportRequestSimplify = rawreq as any as SupportRequestSimplify;
    const expr: FuncExpr = req.fcall;
    let typmod: Node = null;
    typmod = list_nth_cell(expr.args, 1).ptr_value;
    if (typmod.type === T_Const && !(typmod as any as Const).constisnull) {
      const source: Node = list_nth_cell(expr.args, 0).ptr_value;
      const old_typmod: number = exprTypmod(source);
      const new_typmod: number = DatumGetInt32((typmod as any as Const).constvalue);
      const old_max: number = old_typmod - VARHDRSZ;
      const new_max: number = new_typmod - VARHDRSZ;
      if (new_typmod < 0 || old_typmod >= 0 && old_max <= new_max) {
        ret = relabel_to_typmod(source, new_typmod);
      }
    }
  }
  return ret ?? 0;
}

/**
 * Converts a VARCHAR type to the specified size.
 *
 * maxlen is the typmod, ie, declared length plus VARHDRSZ bytes.
 * isExplicit is true if this is for an explicit cast to varchar(N).
 *
 * Truncation rules: for an explicit cast, silently truncate to the given
 * length; for an implicit cast, raise error unless extra characters are
 * all spaces.  (This is sort-of per SQL: the spec would actually have us
 * raise a "completion condition" for the explicit cast case, but Postgres
 * hasn't got such a concept.)
 */
export function varchar(fcinfo: FunctionCallInfoBaseData): Datum {
  const source: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const typmod: number = DatumGetInt32(fcinfo.args[1].value);
  const isExplicit: boolean = DatumGetBool(fcinfo.args[2].value);
  let len: number = 0;
  let maxlen: number = 0;
  let maxmblen: number = 0;
  let i: number = 0;
  let s_data: Ptr = null;
  len = VARSIZE_ANY_EXHDR(source) | 0;
  s_data = VARDATA_ANY(source);
  maxlen = typmod - VARHDRSZ;
  // No work if typmod is invalid or supplied data fits it already
  if (maxlen < 0 || len <= maxlen) {
    return source ?? 0;
  }
  // only reach here if string is too long...
  // truncate multibyte string preserving multibyte boundary
  maxmblen = pg_mbcharcliplen(s_data, len, maxlen);
  if (!isExplicit) {
    for (i = maxmblen | 0; i < len; i++) {
      if (s_data.$m.i8[s_data.$o + i] !== 32 /* ' ' */) {
        errsave(fcinfo.context, $c, 640, 'varchar')?.(errcode(16777346), errmsg("value too long for type character varying(%d)", maxlen));
        return 0;
      }
    }
  }
  return cstring_to_text_with_len(s_data, maxmblen | 0) ?? 0;
}

export function varchartypmodin(fcinfo: FunctionCallInfoBaseData): Datum {
  const ta: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  return Int32GetDatum(anychar_typmodin(ta, $("varchar")));
}

export function varchartypmodout(fcinfo: FunctionCallInfoBaseData): Datum {
  const typmod: number = DatumGetInt32(fcinfo.args[0].value);
  return CStringGetDatum(anychar_typmodout(typmod));
}

// Exported functions

/** "True" length (not counting trailing blanks) of a BpChar */
export function bcTruelen(arg: Ptr): number {
  return bpchartruelen(VARDATA_ANY(arg), VARSIZE_ANY_EXHDR(arg) | 0);
}

export function bpchartruelen(s: Ptr, len: number): number {
  let i: number = 0;
  // Note that we rely on the assumption that ' ' is a singleton unit on
  // every supported multibyte server encoding.
  for (i = len - 1; i >= 0; i--) {
    if (s.$m.i8[s.$o + i] !== 32 /* ' ' */) {
      break;
    }
  }
  return i + 1;
}

export function bpcharlen(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let len: number = 0;
  // get number of bytes, ignoring trailing spaces
  len = bcTruelen(arg);
  // in multibyte encoding, convert to number of characters
  if (pg_database_encoding_max_length() !== 1) {
    len = pg_mbstrlen_with_len(VARDATA_ANY(arg), len);
  }
  return Int32GetDatum(len);
}

export function bpcharoctetlen(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: Datum = fcinfo.args[0].value;
  // We need not detoast the input at all
  return Int32GetDatum(toast_raw_datum_size(arg) - 4 | 0);
}

/**
 * Comparison Functions used for bpchar
 *
 * Note: btree indexes need these routines not to leak memory; therefore,
 * be careful to free working copies of toasted datums.  Most places don't
 * need to be so careful.
 */
export function check_collation_set(collid: Oid): void {
  if (collid === 0) {
    // This typically means that the parser could not resolve a conflict
    // of implicit collations, so report it that way.
    throw ereport(21, $c, 738, 'check_collation_set')(errcode(34209924), errmsg("could not determine which collation to use for string comparison"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
}

export function bpchareq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let result: boolean = false;
  const collid: Oid = fcinfo.fncollation;
  let mylocale: pg_locale_struct = null;
  check_collation_set(collid);
  len1 = bcTruelen(arg1);
  len2 = bcTruelen(arg2);
  mylocale = pg_newlocale_from_collation(collid);
  if (mylocale.deterministic) {
    // Since we only care about equality or not-equality, we can avoid all
    // the expense of strcoll() here, and just do bitwise comparison.
    if (len1 !== len2) {
      result = false;
    } else {
      result = memcmp(VARDATA_ANY(arg1), VARDATA_ANY(arg2), len1) === 0;
    }
  } else {
    result = varstr_cmp(VARDATA_ANY(arg1), len1, VARDATA_ANY(arg2), len2, collid) === 0;
  }
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function bpcharne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let result: boolean = false;
  const collid: Oid = fcinfo.fncollation;
  let mylocale: pg_locale_struct = null;
  check_collation_set(collid);
  len1 = bcTruelen(arg1);
  len2 = bcTruelen(arg2);
  mylocale = pg_newlocale_from_collation(collid);
  if (mylocale.deterministic) {
    // Since we only care about equality or not-equality, we can avoid all
    // the expense of strcoll() here, and just do bitwise comparison.
    if (len1 !== len2) {
      result = true;
    } else {
      result = memcmp(VARDATA_ANY(arg1), VARDATA_ANY(arg2), len1) !== 0;
    }
  } else {
    result = varstr_cmp(VARDATA_ANY(arg1), len1, VARDATA_ANY(arg2), len2, collid) !== 0;
  }
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function bpcharlt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = bcTruelen(arg1);
  len2 = bcTruelen(arg2);
  cmp = varstr_cmp(VARDATA_ANY(arg1), len1, VARDATA_ANY(arg2), len2, fcinfo.fncollation);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(cmp < 0);
}

export function bpcharle(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = bcTruelen(arg1);
  len2 = bcTruelen(arg2);
  cmp = varstr_cmp(VARDATA_ANY(arg1), len1, VARDATA_ANY(arg2), len2, fcinfo.fncollation);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(cmp <= 0);
}

export function bpchargt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = bcTruelen(arg1);
  len2 = bcTruelen(arg2);
  cmp = varstr_cmp(VARDATA_ANY(arg1), len1, VARDATA_ANY(arg2), len2, fcinfo.fncollation);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(cmp > 0);
}

export function bpcharge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = bcTruelen(arg1);
  len2 = bcTruelen(arg2);
  cmp = varstr_cmp(VARDATA_ANY(arg1), len1, VARDATA_ANY(arg2), len2, fcinfo.fncollation);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(cmp >= 0);
}

export function bpcharcmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = bcTruelen(arg1);
  len2 = bcTruelen(arg2);
  cmp = varstr_cmp(VARDATA_ANY(arg1), len1, VARDATA_ANY(arg2), len2, fcinfo.fncollation);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return Int32GetDatum(cmp);
}

export function bpchar_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  const collid: Oid = ssup.ssup_collation;
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(ssup.ssup_cxt);
  // Use generic string SortSupport
  varstr_sortsupport(ssup, BPCHAROID, collid);
  MemoryContextSwitchTo(oldcontext);
  return 0;
}

export function bpchar_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = bcTruelen(arg1);
  len2 = bcTruelen(arg2);
  cmp = varstr_cmp(VARDATA_ANY(arg1), len1, VARDATA_ANY(arg2), len2, fcinfo.fncollation);
  return (cmp >= 0 ? arg1 : arg2) ?? 0;
}

export function bpchar_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = bcTruelen(arg1);
  len2 = bcTruelen(arg2);
  cmp = varstr_cmp(VARDATA_ANY(arg1), len1, VARDATA_ANY(arg2), len2, fcinfo.fncollation);
  return (cmp <= 0 ? arg1 : arg2) ?? 0;
}

/**
 * bpchar needs a specialized hash function because we want to ignore
 * trailing blanks in comparisons.
 */
export function hashbpchar(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const collid: Oid = fcinfo.fncollation;
  let keydata: Ptr = null;
  let keylen: number = 0;
  let mylocale: pg_locale_struct = null;
  let result: Datum = 0;
  if (collid === 0) {
    throw ereport(21, $c, 1001, 'hashbpchar')(errcode(34209924), errmsg("could not determine which collation to use for string hashing"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  keydata = VARDATA_ANY(key);
  keylen = bcTruelen(key);
  mylocale = pg_newlocale_from_collation(collid);
  if (mylocale.deterministic) {
    result = hash_any(keydata, keylen);
  } else {
    let bsize: number = 0;
    let rsize: number = 0;
    let buf: Ptr = null;
    bsize = pg_strnxfrm(null, 0, keydata, keylen, mylocale);
    buf = palloc(bsize + 1);
    rsize = pg_strnxfrm(buf, bsize + 1, keydata, keylen, mylocale);
    // the second call may return a smaller value than the first
    if (rsize > bsize) {
      throw elog(21, $c, 1028, 'hashbpchar')("pg_strnxfrm() returned unexpected result");
    }
    // In principle, there's no reason to include the terminating NUL
    // character in the hash, but it was done before and the behavior must
    // be preserved.
    result = hash_any(buf, rsize + 1 | 0);
    pfree(buf);
  }
  // Avoid leaking memory for toasted inputs
  if (!samePtr(key, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(key);
  }
  return result;
}

export function hashbpcharextended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const collid: Oid = fcinfo.fncollation;
  let keydata: Ptr = null;
  let keylen: number = 0;
  let mylocale: pg_locale_struct = null;
  let result: Datum = 0;
  if (collid === 0) {
    throw ereport(21, $c, 1057, 'hashbpcharextended')(errcode(34209924), errmsg("could not determine which collation to use for string hashing"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  keydata = VARDATA_ANY(key);
  keylen = bcTruelen(key);
  mylocale = pg_newlocale_from_collation(collid);
  if (mylocale.deterministic) {
    result = hash_any_extended(keydata, keylen, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
  } else {
    let bsize: number = 0;
    let rsize: number = 0;
    let buf: Ptr = null;
    bsize = pg_strnxfrm(null, 0, keydata, keylen, mylocale);
    buf = palloc(bsize + 1);
    rsize = pg_strnxfrm(buf, bsize + 1, keydata, keylen, mylocale);
    // the second call may return a smaller value than the first
    if (rsize > bsize) {
      throw elog(21, $c, 1085, 'hashbpcharextended')("pg_strnxfrm() returned unexpected result");
    }
    // In principle, there's no reason to include the terminating NUL
    // character in the hash, but it was done before and the behavior must
    // be preserved.
    result = hash_any_extended(buf, rsize + 1 | 0, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
    pfree(buf);
  }
  if (!samePtr(key, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(key);
  }
  return result;
}

/**
 * The following operators support character-by-character comparison
 * of bpchar datums, to allow building indexes suitable for LIKE clauses.
 * Note that the regular bpchareq/bpcharne comparison operators, and
 * regular support functions 1 and 2 with "C" collation are assumed to be
 * compatible with these!
 */
export function internal_bpchar_pattern_compare(arg1: Ptr, arg2: Ptr): number {
  let result: number = 0;
  let len1: number = 0;
  let len2: number = 0;
  len1 = bcTruelen(arg1);
  len2 = bcTruelen(arg2);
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

export function bpchar_pattern_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = internal_bpchar_pattern_compare(arg1, arg2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result < 0);
}

export function bpchar_pattern_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = internal_bpchar_pattern_compare(arg1, arg2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result <= 0);
}

export function bpchar_pattern_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = internal_bpchar_pattern_compare(arg1, arg2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result >= 0);
}

export function bpchar_pattern_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = internal_bpchar_pattern_compare(arg1, arg2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(result > 0);
}

export function btbpchar_pattern_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: number = 0;
  result = internal_bpchar_pattern_compare(arg1, arg2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return Int32GetDatum(result);
}

export function btbpchar_pattern_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(ssup.ssup_cxt);
  // Use generic string SortSupport, forcing "C" collation
  varstr_sortsupport(ssup, BPCHAROID, C_COLLATION_OID);
  MemoryContextSwitchTo(oldcontext);
  return 0;
}
