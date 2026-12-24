// mbutils.c
//   This file contains functions for encoding conversion.
//
// The string-conversion functions in this file share some API quirks.
// Note the following:
//
// The functions return a palloc'd, null-terminated string if conversion
// is required.  However, if no conversion is performed, the given source
// string pointer is returned as-is.
//
// Although the presence of a length argument means that callers can pass
// non-null-terminated strings, care is required because the same string
// will be passed back if no conversion occurs.  Such callers *must* check
// whether result == src and handle that case differently.
//
// If the source and destination encodings are the same, the source string
// is returned without any verification; it's assumed to be valid data.
// If that might not be the case, the caller is responsible for validating
// the string using a separate call to pg_verify_mbstr().  Whenever the
// source and destination encodings are different, the functions ensure that
// the result is validly encoded according to the destination encoding.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/mb/mbutils.c
import { IsTransactionState } from '../../access/transam/xact.ts';
import { FindDefaultConversionProc } from '../../catalog/namespace.ts';
import { lcons, list_delete_nth_cell } from '../../nodes/list.ts';
import { namein } from '../adt/name.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall3Coll, FunctionCall6Coll, OidFunctionCall6Coll, fmgr_info_cxt, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { pg_wchar_strlen } from './wstrncmp.ts';
import { CurrentMemoryContext, TopMemoryContext } from '../mmgr/mcxt.ts';
import { pg_char_to_encoding_private, pg_enc2name_tbl, pg_encoding_to_char_private } from '../../../common/encnames.ts';
import { pg_encoding_max_length, pg_encoding_mblen_or_incomplete, pg_utf_mblen_private, pg_wchar_table } from '../../../common/wchar.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { MAX_CONVERSION_GROWTH, PG_EUC_JP, PG_KOI8U, PG_SQL_ASCII, PG_UNUSED_1, PG_UTF8, SS2, SS3, _PG_LAST_ENCODING_ } from '../../../include/mb/pg_wchar.ts';
import { is_valid_unicode_codepoint, unicode_to_utf8 } from '../../../include/mb/pg_wchar.inline.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { MaxAllocHugeSize, MaxAllocSize } from '../../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { AssertCouldGetRelation } from '../../../include/utils/relcache.inline.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, elemAt, memOf, memcpy, newBytes, offOf, onLoad, ptrTo, samePtr } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetInt32, DatumGetName, DatumGetPointer, Int32GetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { memchr, strlen } from '../../../runtime/libc.ts';
import { MemoryContextAllocHuge, palloc, pfree, repalloc } from '../../../runtime/memory.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import type { NameData } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { mbchar_verifier, mbcharacter_incrementer, mblen_converter, pg_enc2name, pg_wchar } from '../../../include/mb/pg_wchar.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/**
 * We maintain a simple linked list caching the fmgr lookup info for the
 * currently selected conversion functions, as well as any that have been
 * selected previously in the current session.  (We remember previous
 * settings because we must be able to restore a previous setting during
 * transaction rollback, without doing any fresh catalog accesses.)
 *
 * Since we'll never release this data, we just keep it in TopMemoryContext.
 */
export class ConvProcInfo extends Struct {
  /** server and client encoding IDs */
  s_encoding: number = 0;
  c_encoding: number = 0;
  /** lookup info for conversion procs */
  to_server_info: FmgrInfo = new FmgrInfo();
  to_client_info: FmgrInfo = new FmgrInfo();
  $copy(s: any): void { this.s_encoding = s.s_encoding; this.c_encoding = s.c_encoding; this.to_server_info.$set(s.to_server_info); this.to_client_info.$set(s.to_client_info); }
  $clear(): void { this.s_encoding = 0; this.c_encoding = 0; this.to_server_info.$zero(); this.to_client_info.$zero(); }
  static at(p: ConvProcInfo, i: number): ConvProcInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["s_encoding", 0, "i32", 0], ["c_encoding", 4, "i32", 0], ["to_server_info", 8, "obj", 0, () => FmgrInfo], ["to_client_info", 56, "obj", 0, () => FmgrInfo]];
}

/** For error reports. */
const $c = 'mbutils.c';

// We maintain a simple linked list caching the fmgr lookup info for the
// currently selected conversion functions, as well as any that have been
// selected previously in the current session.  (We remember previous
// settings because we must be able to restore a previous setting during
// transaction rollback, without doing any fresh catalog accesses.)
//
// Since we'll never release this data, we just keep it in TopMemoryContext.
// server and client encoding IDs
// lookup info for conversion procs
export let ConvProcList: List = null; // List of ConvProcInfo
export function set_ConvProcList(v: List): List { return (ConvProcList = v); }

// These variables point to the currently active conversion functions,
// or are NULL when no conversion is needed.
export let ToServerConvProc: FmgrInfo = null;
export function set_ToServerConvProc(v: FmgrInfo): FmgrInfo { return (ToServerConvProc = v); }

export let ToClientConvProc: FmgrInfo = null;
export function set_ToClientConvProc(v: FmgrInfo): FmgrInfo { return (ToClientConvProc = v); }

// This variable stores the conversion function to convert from UTF-8
// to the server encoding.  It's NULL if the server encoding *is* UTF-8,
// or if we lack a conversion function for this.
export let Utf8ToServerConvProc: FmgrInfo = null;
export function set_Utf8ToServerConvProc(v: FmgrInfo): FmgrInfo { return (Utf8ToServerConvProc = v); }

// These variables track the currently-selected encodings.
export let ClientEncoding: pg_enc2name = null;
onLoad(() => { ClientEncoding = pg_enc2name_tbl[PG_SQL_ASCII]; });
export function set_ClientEncoding(v: pg_enc2name): pg_enc2name { return (ClientEncoding = v); }

export let DatabaseEncoding: pg_enc2name = null;
onLoad(() => { DatabaseEncoding = pg_enc2name_tbl[PG_SQL_ASCII]; });
export function set_DatabaseEncoding(v: pg_enc2name): pg_enc2name { return (DatabaseEncoding = v); }

export let MessageEncoding: pg_enc2name = null;
onLoad(() => { MessageEncoding = pg_enc2name_tbl[PG_SQL_ASCII]; });
export function set_MessageEncoding(v: pg_enc2name): pg_enc2name { return (MessageEncoding = v); }

// During backend startup we can't set client encoding because we (a)
// can't look up the conversion functions, and (b) may not know the database
// encoding yet either.  So SetClientEncoding() just accepts anything and
// remembers it for InitializeClientEncoding() to apply later.
export let backend_startup_complete: boolean = false;
export function set_backend_startup_complete(v: boolean): boolean { return (backend_startup_complete = v); }

export let pending_client_encoding: number = PG_SQL_ASCII;
export function set_pending_client_encoding(v: number): number { return (pending_client_encoding = v); }

// Internal functions

/**
 * Prepare for a future call to SetClientEncoding.  Success should mean
 * that SetClientEncoding is guaranteed to succeed for this encoding request.
 *
 * (But note that success before backend_startup_complete does not guarantee
 * success after ...)
 *
 * Returns 0 if okay, -1 if not (bad encoding or can't support conversion)
 */
export function PrepareClientEncoding(encoding: number): number {
  let current_server_encoding: number = 0;
  let lc: ListCell = null;
  if (!(encoding >= 0 && encoding < _PG_LAST_ENCODING_ && encoding !== PG_UNUSED_1)) {
    return -1;
  }
  // Can't do anything during startup, per notes above
  if (!backend_startup_complete) {
    return 0;
  }
  current_server_encoding = GetDatabaseEncoding();
  // Check for cases that require no conversion function.
  if (current_server_encoding === encoding || current_server_encoding === PG_SQL_ASCII || encoding === PG_SQL_ASCII) {
    return 0;
  }
  if (IsTransactionState()) {
    // If we're in a live transaction, it's safe to access the catalogs,
    // so look up the functions.  We repeat the lookup even if the info is
    // already cached, so that we can react to changes in the contents of
    // pg_conversion.
    let to_server_proc: Oid = 0;
    let to_client_proc: Oid = 0;
    let convinfo: ConvProcInfo = null;
    let oldcontext: MemoryContextData = null;
    to_server_proc = FindDefaultConversionProc(encoding, current_server_encoding);
    if (to_server_proc === 0) {
      return -1;
    }
    to_client_proc = FindDefaultConversionProc(current_server_encoding, encoding);
    if (to_client_proc === 0) {
      return -1;
    }
    // Load the fmgr info into TopMemoryContext (could still fail here)
    convinfo = new ConvProcInfo();
    convinfo.s_encoding = current_server_encoding;
    convinfo.c_encoding = encoding;
    fmgr_info_cxt(to_server_proc, convinfo.to_server_info, TopMemoryContext);
    fmgr_info_cxt(to_client_proc, convinfo.to_client_info, TopMemoryContext);
    // Attach new info to head of list
    oldcontext = MemoryContextSwitchTo(TopMemoryContext);
    ConvProcList = lcons(convinfo, ConvProcList);
    MemoryContextSwitchTo(oldcontext);
    // We cannot yet remove any older entry for the same encoding pair,
    // since it could still be in use.  SetClientEncoding will clean up.
    return 0; // success
  } else {
    // If we're not in a live transaction, the only thing we can do is
    // restore a previous setting using the cache.  This covers all
    // transaction-rollback cases.  The only case it might not work for is
    // trying to change client_encoding on the fly by editing
    // postgresql.conf and SIGHUP'ing.  Which would probably be a stupid
    // thing to do anyway.
    for (let lc__state = { l: ConvProcList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const oldinfo: ConvProcInfo = lc.ptr_value;
      if (oldinfo.s_encoding === current_server_encoding && oldinfo.c_encoding === encoding) {
        return 0;
      }
    }
    return -1; // it's not cached, so fail
  }
}

/**
 * Set the active client encoding and set up the conversion-function pointers.
 * PrepareClientEncoding should have been called previously for this encoding.
 *
 * Returns 0 if okay, -1 if not (bad encoding or can't support conversion)
 */
export function SetClientEncoding(encoding: number): number {
  let current_server_encoding: number = 0;
  let found: boolean = false;
  let lc: ListCell = null;
  if (!(encoding >= 0 && encoding < _PG_LAST_ENCODING_ && encoding !== PG_UNUSED_1)) {
    return -1;
  }
  // Can't do anything during startup, per notes above
  if (!backend_startup_complete) {
    pending_client_encoding = encoding;
    return 0;
  }
  current_server_encoding = GetDatabaseEncoding();
  // Check for cases that require no conversion function.
  if (current_server_encoding === encoding || current_server_encoding === PG_SQL_ASCII || encoding === PG_SQL_ASCII) {
    ClientEncoding = pg_enc2name_tbl[encoding];
    ToServerConvProc = null;
    ToClientConvProc = null;
    return 0;
  }
  // Search the cache for the entry previously prepared by
  // PrepareClientEncoding; if there isn't one, we lose.  While at it,
  // release any duplicate entries so that repeated Prepare/Set cycles don't
  // leak memory.
  found = false;
  for (let lc__state = { l: ConvProcList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const convinfo: ConvProcInfo = lc.ptr_value;
    if (convinfo.s_encoding === current_server_encoding && convinfo.c_encoding === encoding) {
      if (!found) {
        // Found newest entry, so set up
        ClientEncoding = pg_enc2name_tbl[encoding];
        ToServerConvProc = convinfo.to_server_info;
        ToClientConvProc = convinfo.to_client_info;
        found = true;
      } else {
        // Duplicate entry, release it
        ConvProcList = lc__state.l = list_delete_nth_cell(ConvProcList, lc__state.i--);
        pfree(convinfo);
      }
    }
  }
  if (found) {
    return 0; // success
  } else {
    return -1; // it's not cached, so fail
  }
}

/**
 * Initialize client encoding conversions.
 *   Called from InitPostgres() once during backend startup.
 */
export function InitializeClientEncoding(): void {
  let current_server_encoding: number = 0;
  backend_startup_complete = true;
  if (PrepareClientEncoding(pending_client_encoding) < 0 || SetClientEncoding(pending_client_encoding) < 0) {
    // Oops, the requested conversion is not available. We couldn't fail
    // before, but we can now.
    throw ereport(22, $c, 304, 'InitializeClientEncoding')(errcode(1088), errmsg("conversion between %s and %s is not supported", pg_enc2name_tbl[pending_client_encoding].name, GetDatabaseEncodingName()));
  }
  // Also look up the UTF8-to-server conversion function if needed.  Since
  // the server encoding is fixed within any one backend process, we don't
  // have to do this more than once.
  current_server_encoding = GetDatabaseEncoding();
  if (current_server_encoding !== PG_UTF8 && current_server_encoding !== PG_SQL_ASCII) {
    let utf8_to_server_proc: Oid = 0;
    AssertCouldGetRelation();
    utf8_to_server_proc = FindDefaultConversionProc(PG_UTF8, current_server_encoding);
    // If there's no such conversion, just leave the pointer as NULL
    if (utf8_to_server_proc !== 0) {
      let finfo: FmgrInfo = null;
      finfo = new FmgrInfo();
      fmgr_info_cxt(utf8_to_server_proc, finfo, TopMemoryContext);
      // Set Utf8ToServerConvProc only after data is fully valid
      Utf8ToServerConvProc = finfo;
    }
  }
}

/** returns the current client encoding */
export function pg_get_client_encoding(): number {
  return ClientEncoding.encoding | 0;
}

/** returns the current client encoding name */
export function pg_get_client_encoding_name(): Ptr {
  return ClientEncoding.name;
}

/**
 * Convert src string to another encoding (general case).
 *
 * See the notes about string conversion functions at the top of this file.
 */
export function pg_do_encoding_conversion(src: Ptr, len: number, src_encoding: number, dest_encoding: number): Ptr {
  let result: Ptr = null;
  let proc: Oid = 0;
  if (len <= 0) {
    return src; // empty string is always valid
  }
  if (src_encoding === dest_encoding) {
    return src; // no conversion required, assume valid
  }
  if (dest_encoding === PG_SQL_ASCII) {
    return src; // any string is valid in SQL_ASCII
  }
  if (src_encoding === PG_SQL_ASCII) {
    // No conversion is possible, but we must validate the result
    pg_verify_mbstr(dest_encoding, src, len, false);
    return src;
  }
  if (!IsTransactionState()) { // shouldn't happen
    throw elog(21, $c, 388, 'pg_do_encoding_conversion')("cannot perform encoding conversion outside a transaction");
  }
  proc = FindDefaultConversionProc(src_encoding, dest_encoding);
  if (proc === 0) {
    throw ereport(21, $c, 392, 'pg_do_encoding_conversion')(errcode(52461700), errmsg("default conversion function for encoding \"%s\" to \"%s\" does not exist", pg_encoding_to_char_private(src_encoding), pg_encoding_to_char_private(dest_encoding)));
  }
  // Allocate space for conversion result, being wary of integer overflow.
  //
  // len * MAX_CONVERSION_GROWTH is typically a vast overestimate of the
  // required space, so it might exceed MaxAllocSize even though the result
  // would actually fit.  We do not want to hand back a result string that
  // exceeds MaxAllocSize, because callers might not cope gracefully --- but
  // if we just allocate more than that, and don't use it, that's fine.
  if (len >= 2305843009213693951) {
    throw ereport(21, $c, 408, 'pg_do_encoding_conversion')(errcode(261), errmsg("out of memory"), errdetail("String of %d bytes is too long for encoding conversion.", len));
  }
  result = MemoryContextAllocHuge(CurrentMemoryContext, len * MAX_CONVERSION_GROWTH + 1);
  OidFunctionCall6Coll(proc, 0, Int32GetDatum(src_encoding), Int32GetDatum(dest_encoding), CStringGetDatum(src), CStringGetDatum(result), Int32GetDatum(len), BoolGetDatum(false));
  // If the result is large, it's worth repalloc'ing to release any extra
  // space we asked for.  The cutoff here is somewhat arbitrary, but we
  // *must* check when len * MAX_CONVERSION_GROWTH exceeds MaxAllocSize.
  if (len > 1000000) {
    const resultlen: number = strlen(result);
    if (resultlen >= MaxAllocSize) {
      throw ereport(21, $c, 436, 'pg_do_encoding_conversion')(errcode(261), errmsg("out of memory"), errdetail("String of %d bytes is too long for encoding conversion.", len));
    }
    result = repalloc(result, resultlen + 1);
  }
  return result;
}

/**
 * Convert src string to another encoding.
 *
 * This function has a different API than the other conversion functions.
 * The caller should've looked up the conversion function using
 * FindDefaultConversionProc().  Unlike the other functions, the converted
 * result is not palloc'd.  It is written to the caller-supplied buffer
 * instead.
 *
 * src_encoding   - encoding to convert from
 * dest_encoding  - encoding to convert to
 * src, srclen    - input buffer and its length in bytes
 * dest, destlen  - destination buffer and its size in bytes
 *
 * The output is null-terminated.
 *
 * If destlen < srclen * MAX_CONVERSION_INPUT_LENGTH + 1, the converted output
 * wouldn't necessarily fit in the output buffer, and the function will not
 * convert the whole input.
 *
 * TODO: The conversion function interface is not great.  Firstly, it
 * would be nice to pass through the destination buffer size to the
 * conversion function, so that if you pass a shorter destination buffer, it
 * could still continue to fill up the whole buffer.  Currently, we have to
 * assume worst case expansion and stop the conversion short, even if there
 * is in fact space left in the destination buffer.  Secondly, it would be
 * nice to return the number of bytes written to the caller, to avoid a call
 * to strlen().
 */
export function pg_do_encoding_conversion_buf(proc: Oid, src_encoding: number, dest_encoding: number, src: Ptr, srclen: number, dest: Ptr, destlen: number, noError: boolean): number {
  let result: Datum = 0;
  // If the destination buffer is not large enough to hold the result in the
  // worst case, limit the input size passed to the conversion function.
  if (srclen >= Math.trunc((destlen - 1) / MAX_CONVERSION_GROWTH)) {
    srclen = Math.trunc((destlen - 1) / MAX_CONVERSION_GROWTH) | 0;
  }
  result = OidFunctionCall6Coll(proc, 0, Int32GetDatum(src_encoding), Int32GetDatum(dest_encoding), CStringGetDatum(src), CStringGetDatum(dest), Int32GetDatum(srclen), BoolGetDatum(noError));
  return DatumGetInt32(result);
}

/**
 * Convert string to encoding encoding_name. The source
 * encoding is the DB encoding.
 *
 * BYTEA convert_to(TEXT string, NAME encoding_name)
 */
export function pg_convert_to(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Datum = fcinfo.args[0].value;
  const dest_encoding_name: Datum = fcinfo.args[1].value;
  const src_encoding_name: Datum = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(DatabaseEncoding.name));
  let result: Datum = 0;
  // pg_convert expects a bytea as its first argument. We're passing it a
  // text argument here, relying on the fact that they are both in fact
  // varlena types, and thus structurally identical.
  result = DirectFunctionCall3Coll(pg_convert, 0, string, src_encoding_name, dest_encoding_name);
  return result;
}

/**
 * Convert string from encoding encoding_name. The destination
 * encoding is the DB encoding.
 *
 * TEXT convert_from(BYTEA string, NAME encoding_name)
 */
export function pg_convert_from(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Datum = fcinfo.args[0].value;
  const src_encoding_name: Datum = fcinfo.args[1].value;
  const dest_encoding_name: Datum = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(DatabaseEncoding.name));
  let result: Datum = 0;
  result = DirectFunctionCall3Coll(pg_convert, 0, string, src_encoding_name, dest_encoding_name);
  // pg_convert returns a bytea, which we in turn return as text, relying on
  // the fact that they are both in fact varlena types, and thus
  // structurally identical. Although not all bytea values are valid text,
  // in this case it will be because we've told pg_convert to return one
  // that is valid as text in the current database encoding.
  return result;
}

/**
 * Convert string between two arbitrary encodings.
 *
 * BYTEA convert(BYTEA string, NAME src_encoding_name, NAME dest_encoding_name)
 */
export function pg_convert(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const src_encoding_name: Ptr = DatumGetName(fcinfo.args[1].value).data;
  const src_encoding: number = pg_char_to_encoding_private(src_encoding_name);
  const dest_encoding_name: Ptr = DatumGetName(fcinfo.args[2].value).data;
  const dest_encoding: number = pg_char_to_encoding_private(dest_encoding_name);
  let src_str: Ptr = null;
  let dest_str: Ptr = null;
  let retval: Ptr = null;
  let len: number = 0;
  if (src_encoding < 0) {
    throw ereport(21, $c, 577, 'pg_convert')(errcode(50856066), errmsg("invalid source encoding name \"%s\"", src_encoding_name));
  }
  if (dest_encoding < 0) {
    throw ereport(21, $c, 582, 'pg_convert')(errcode(50856066), errmsg("invalid destination encoding name \"%s\"", dest_encoding_name));
  }
  // make sure that source string is valid
  len = VARSIZE_ANY_EXHDR(string) | 0;
  src_str = VARDATA_ANY(string);
  pg_verify_mbstr(src_encoding, src_str, len, false);
  // perform conversion
  dest_str = pg_do_encoding_conversion(src_str, len, src_encoding, dest_encoding);
  // return source string if no conversion happened
  if (samePtr(dest_str, src_str)) {
    return string ?? 0;
  }
  // build bytea data type structure.
  len = strlen(dest_str) | 0;
  retval = palloc(len + VARHDRSZ);
  SET_VARSIZE(retval, len + VARHDRSZ);
  memcpy(VARDATA(retval), dest_str, len);
  pfree(dest_str);
  // free memory if allocated by the toaster
  if (!samePtr(string, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(string);
  }
  return retval ?? 0;
}

/**
 * get the length of the string considered as text in the specified
 * encoding. Raises an error if the data is not valid in that
 * encoding.
 *
 * INT4 length (BYTEA string, NAME src_encoding_name)
 */
export function length_in_encoding(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const src_encoding_name: Ptr = DatumGetName(fcinfo.args[1].value).data;
  const src_encoding: number = pg_char_to_encoding_private(src_encoding_name);
  let src_str: Ptr = null;
  let len: number = 0;
  let retval: number = 0;
  if (src_encoding < 0) {
    throw ereport(21, $c, 636, 'length_in_encoding')(errcode(50856066), errmsg("invalid encoding name \"%s\"", src_encoding_name));
  }
  len = VARSIZE_ANY_EXHDR(string) | 0;
  src_str = VARDATA_ANY(string);
  retval = pg_verify_mbstr_len(src_encoding, src_str, len, false);
  return Int32GetDatum(retval);
}

/**
 * Get maximum multibyte character length in the specified encoding.
 *
 * Note encoding is specified numerically, not by name as above.
 */
export function pg_encoding_max_length_sql(fcinfo: FunctionCallInfoBaseData): Datum {
  const encoding: number = DatumGetInt32(fcinfo.args[0].value);
  if (encoding >= 0 && encoding < _PG_LAST_ENCODING_ && encoding !== PG_UNUSED_1) {
    return Int32GetDatum(pg_wchar_table[encoding].maxmblen);
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * Convert client encoding to server encoding.
 *
 * See the notes about string conversion functions at the top of this file.
 */
export function pg_client_to_server(s: Ptr, len: number): Ptr {
  return pg_any_to_server(s, len, ClientEncoding.encoding | 0);
}

/**
 * Convert any encoding to server encoding.
 *
 * See the notes about string conversion functions at the top of this file.
 *
 * Unlike the other string conversion functions, this will apply validation
 * even if encoding == DatabaseEncoding->encoding.  This is because this is
 * used to process data coming in from outside the database, and we never
 * want to just assume validity.
 */
export function pg_any_to_server(s: Ptr, len: number, encoding: number): Ptr {
  if (len <= 0) {
    return s; // empty string is always valid
  }
  if (encoding >>> 0 === DatabaseEncoding.encoding || encoding === PG_SQL_ASCII) {
    // No conversion is needed, but we must still validate the data.
    pg_verify_mbstr(DatabaseEncoding.encoding | 0, s, len, false);
    return s;
  }
  if (DatabaseEncoding.encoding === PG_SQL_ASCII) {
    // No conversion is possible, but we must still validate the data,
    // because the client-side code might have done string escaping using
    // the selected client_encoding.  If the client encoding is ASCII-safe
    // then we just do a straight validation under that encoding.  For an
    // ASCII-unsafe encoding we have a problem: we dare not pass such data
    // to the parser but we have no way to convert it.  We compromise by
    // rejecting the data if it contains any non-ASCII characters.
    if (encoding >= 0 && encoding <= PG_KOI8U && encoding !== PG_UNUSED_1) {
      pg_verify_mbstr(encoding, s, len, false);
    } else {
      let i: number = 0;
      for (i = 0; i < len; i++) {
        if (s.$m.i8[s.$o + i] === 0 /* \x0 */ || (s.$m.i8[s.$o + i] & 0xff & 0x80) !== 0) {
          throw ereport(21, $c, 722, 'pg_any_to_server')(errcode(17301634), errmsg("invalid byte value for encoding \"%s\": 0x%02x", pg_enc2name_tbl[PG_SQL_ASCII].name, s.$m.i8[s.$o + i] & 0xff));
        }
      }
    }
    return s;
  }
  // Fast path if we can use cached conversion function
  if (encoding >>> 0 === ClientEncoding.encoding) {
    return perform_default_encoding_conversion(s, len, true);
  }
  // General case ... will not work outside transactions
  return pg_do_encoding_conversion(s, len, encoding, DatabaseEncoding.encoding | 0);
}

/**
 * Convert server encoding to client encoding.
 *
 * See the notes about string conversion functions at the top of this file.
 */
export function pg_server_to_client(s: Ptr, len: number): Ptr {
  return pg_server_to_any(s, len, ClientEncoding.encoding | 0);
}

/**
 * Convert server encoding to any encoding.
 *
 * See the notes about string conversion functions at the top of this file.
 */
export function pg_server_to_any(s: Ptr, len: number, encoding: number): Ptr {
  if (len <= 0) {
    return s; // empty string is always valid
  }
  if (encoding >>> 0 === DatabaseEncoding.encoding || encoding === PG_SQL_ASCII) {
    return s; // assume data is valid
  }
  if (DatabaseEncoding.encoding === PG_SQL_ASCII) {
    // No conversion is possible, but we must validate the result
    pg_verify_mbstr(encoding, s, len, false);
    return s;
  }
  // Fast path if we can use cached conversion function
  if (encoding >>> 0 === ClientEncoding.encoding) {
    return perform_default_encoding_conversion(s, len, false);
  }
  // General case ... will not work outside transactions
  return pg_do_encoding_conversion(s, len, DatabaseEncoding.encoding | 0, encoding);
}

/**
 * Perform default encoding conversion using cached FmgrInfo. Since
 * this function does not access database at all, it is safe to call
 * outside transactions.  If the conversion has not been set up by
 * SetClientEncoding(), no conversion is performed.
 */
export function perform_default_encoding_conversion(src: Ptr, len: number, is_client_to_server: boolean): Ptr {
  let result: Ptr = null;
  let src_encoding: number = 0;
  let dest_encoding: number = 0;
  let flinfo: FmgrInfo = null;
  if (is_client_to_server) {
    src_encoding = ClientEncoding.encoding | 0;
    dest_encoding = DatabaseEncoding.encoding | 0;
    flinfo = ToServerConvProc;
  } else {
    src_encoding = DatabaseEncoding.encoding | 0;
    dest_encoding = ClientEncoding.encoding | 0;
    flinfo = ToClientConvProc;
  }
  if (flinfo === null) {
    return src;
  }
  // Allocate space for conversion result, being wary of integer overflow.
  // See comments in pg_do_encoding_conversion.
  if (len >= 2305843009213693951) {
    throw ereport(21, $c, 823, 'perform_default_encoding_conversion')(errcode(261), errmsg("out of memory"), errdetail("String of %d bytes is too long for encoding conversion.", len));
  }
  result = MemoryContextAllocHuge(CurrentMemoryContext, len * MAX_CONVERSION_GROWTH + 1);
  FunctionCall6Coll(flinfo, 0, Int32GetDatum(src_encoding), Int32GetDatum(dest_encoding), CStringGetDatum(src), CStringGetDatum(result), Int32GetDatum(len), BoolGetDatum(false));
  // Release extra space if there might be a lot --- see comments in
  // pg_do_encoding_conversion.
  if (len > 1000000) {
    const resultlen: number = strlen(result);
    if (resultlen >= MaxAllocSize) {
      throw ereport(21, $c, 850, 'perform_default_encoding_conversion')(errcode(261), errmsg("out of memory"), errdetail("String of %d bytes is too long for encoding conversion.", len));
    }
    result = repalloc(result, resultlen + 1);
  }
  return result;
}

/**
 * Convert a single Unicode code point into a string in the server encoding.
 *
 * The code point given by "c" is converted and stored at *s, which must
 * have at least MAX_UNICODE_EQUIVALENT_STRING+1 bytes available.
 * The output will have a trailing '\0'.  Throws error if the conversion
 * cannot be performed.
 *
 * Note that this relies on having previously looked up any required
 * conversion function.  That's partly for speed but mostly because the parser
 * may call this outside any transaction, or in an aborted transaction.
 */
export function pg_unicode_to_server(c: number, s: Ptr): void {
  let c_as_utf8_len: number = 0;
  let server_encoding: number = 0;
  // Complain if invalid Unicode code point.  The choice of errcode here is
  // debatable, but really our caller should have checked this anyway.
  if (!is_valid_unicode_codepoint(c)) {
    throw ereport(21, $c, 886, 'pg_unicode_to_server')(errcode(16801924), errmsg("invalid Unicode code point"));
  }
  // Otherwise, if it's in ASCII range, conversion is trivial
  if (c <= 0x7f) {
    s.$m.u8[s.$o] = c & 0xff;
    s.$m.u8[s.$o + 1] = 0 /* \x0 */;
    return;
  }
  // If the server encoding is UTF-8, we just need to reformat the code
  server_encoding = GetDatabaseEncoding();
  if (server_encoding === PG_UTF8) {
    unicode_to_utf8(c, s);
    s.$m.u8[s.$o + pg_utf_mblen_private(s)] = 0 /* \x0 */;
    return;
  }
  // For all other cases, we must have a conversion function available
  if (Utf8ToServerConvProc === null) {
    throw ereport(21, $c, 909, 'pg_unicode_to_server')(errcode(1088), errmsg("conversion between %s and %s is not supported", pg_enc2name_tbl[PG_UTF8].name, GetDatabaseEncodingName()));
  }
  const c_as_utf8 = newBytes(5);
  // Construct UTF-8 source string
  unicode_to_utf8(c, c_as_utf8);
  c_as_utf8_len = pg_utf_mblen_private(c_as_utf8);
  c_as_utf8.$m.u8[c_as_utf8.$o + c_as_utf8_len] = 0 /* \x0 */;
  // Convert, or throw error if we can't
  FunctionCall6Coll(Utf8ToServerConvProc, 0, Int32GetDatum(PG_UTF8), Int32GetDatum(server_encoding), CStringGetDatum(c_as_utf8), CStringGetDatum(s), Int32GetDatum(c_as_utf8_len), BoolGetDatum(false));
}

/**
 * Convert a single Unicode code point into a string in the server encoding.
 *
 * Same as pg_unicode_to_server(), except that we don't throw errors,
 * but simply return false on conversion failure.
 */
export function pg_unicode_to_server_noerror(c: number, s: Ptr): boolean {
  let c_as_utf8_len: number = 0;
  let converted_len: number = 0;
  let server_encoding: number = 0;
  // Fail if invalid Unicode code point
  if (!is_valid_unicode_codepoint(c)) {
    return false;
  }
  // Otherwise, if it's in ASCII range, conversion is trivial
  if (c <= 0x7f) {
    s.$m.u8[s.$o] = c & 0xff;
    s.$m.u8[s.$o + 1] = 0 /* \x0 */;
    return true;
  }
  // If the server encoding is UTF-8, we just need to reformat the code
  server_encoding = GetDatabaseEncoding();
  if (server_encoding === PG_UTF8) {
    unicode_to_utf8(c, s);
    s.$m.u8[s.$o + pg_utf_mblen_private(s)] = 0 /* \x0 */;
    return true;
  }
  // For all other cases, we must have a conversion function available
  if (Utf8ToServerConvProc === null) {
    return false;
  }
  const c_as_utf8 = newBytes(5);
  // Construct UTF-8 source string
  unicode_to_utf8(c, c_as_utf8);
  c_as_utf8_len = pg_utf_mblen_private(c_as_utf8);
  c_as_utf8.$m.u8[c_as_utf8.$o + c_as_utf8_len] = 0 /* \x0 */;
  // Convert, but without throwing error if we can't
  converted_len = DatumGetInt32(FunctionCall6Coll(Utf8ToServerConvProc, 0, Int32GetDatum(PG_UTF8), Int32GetDatum(server_encoding), CStringGetDatum(c_as_utf8), CStringGetDatum(s), Int32GetDatum(c_as_utf8_len), BoolGetDatum(true)));
  // Conversion was successful iff it consumed the whole input
  return converted_len === c_as_utf8_len;
}

/** convert a multibyte string to a wchar */
export function pg_mb2wchar(from: Ptr, to: Arr<pg_wchar>): number {
  return pg_wchar_table[DatabaseEncoding.encoding].mb2wchar_with_len(from, to, strlen(from) | 0);
}

/** convert a multibyte string to a wchar with a limited length */
export function pg_mb2wchar_with_len(from: Ptr, to: Arr<pg_wchar>, len: number): number {
  return pg_wchar_table[DatabaseEncoding.encoding].mb2wchar_with_len(from, to, len);
}

/** same, with any encoding */
export function pg_encoding_mb2wchar_with_len(encoding: number, from: Ptr, to: Arr<pg_wchar>, len: number): number {
  return pg_wchar_table[encoding].mb2wchar_with_len(from, to, len);
}

/** convert a wchar string to a multibyte */
export function pg_wchar2mb(from: Arr<pg_wchar>, to: Ptr): number {
  return pg_wchar_table[DatabaseEncoding.encoding].wchar2mb_with_len(from, to, pg_wchar_strlen(from) | 0);
}

/** convert a wchar string to a multibyte with a limited length */
export function pg_wchar2mb_with_len(from: Arr<pg_wchar>, to: Ptr, len: number): number {
  return pg_wchar_table[DatabaseEncoding.encoding].wchar2mb_with_len(from, to, len);
}

/** same, with any encoding */
export function pg_encoding_wchar2mb_with_len(encoding: number, from: Arr<pg_wchar>, to: Ptr, len: number): number {
  return pg_wchar_table[encoding].wchar2mb_with_len(from, to, len);
}

/**
 * Returns the byte length of a multibyte character sequence in a
 * null-terminated string.  Raises an illegal byte sequence error if the
 * sequence would hit a null terminator.
 *
 * The caller is expected to have checked for a terminator at *mbstr == 0
 * before calling, but some callers want 1 in that case, so this function
 * continues that tradition.
 *
 * This must only be used for strings that have a null-terminator to enable
 * bounds detection.
 */
export function pg_mblen_cstr(mbstr: Ptr): number {
  if (mbstr.$m.u8[mbstr.$o] < 128) {
    return 1;
  }
  const length: number = pg_wchar_table[DatabaseEncoding.encoding].mblen(mbstr);
  // The .mblen functions return 1 when given a pointer to a terminator.
  // Some callers depend on that, so we tolerate it for now.  Well-behaved
  // callers check the leading byte for a terminator *before* calling.
  for (let i: number = 1; i < length; ++i) {
    if (mbstr.$m.i8[mbstr.$o + i] === 0) {
      report_invalid_encoding_db(mbstr, length, i);
    }
  }
  // String should be NUL-terminated, but checking that would make typical
  // callers O(N^2), tripling Valgrind check-world time.  Unless
  // VALGRIND_EXPENSIVE, check 1 byte after each actual character.  (If we
  // found a character, not a terminator, the next byte must be a terminator
  // or the start of the next character.)  If the caller iterates the whole
  // string, the last call will diagnose a missing terminator.
  if (mbstr.$m.i8[mbstr.$o] !== 0 /* \x0 */) {
  }
  return length;
}

/**
 * Returns the byte length of a multibyte character sequence bounded by a range
 * [mbstr, end) of at least one byte in size.  Raises an illegal byte sequence
 * error if the sequence would exceed the range.
 */
export function pg_mblen_range(mbstr: Ptr, end: Ptr): number {
  if (mbstr.$m.u8[mbstr.$o] < 128 && mbstr.$o < end.$o) {
    return 1;
  }
  const length: number = pg_wchar_table[DatabaseEncoding.encoding].mblen(mbstr);
  if (mbstr.$add(length).$o > end.$o) {
    report_invalid_encoding_db(mbstr, length, end.$o - mbstr.$o | 0);
  }
  return length;
}

/**
 * Returns the byte length of a multibyte character sequence bounded by a range
 * extending for 'limit' bytes, which must be at least one.  Raises an illegal
 * byte sequence error if the sequence would exceed the range.
 */
export function pg_mblen_with_len(mbstr: Ptr, limit: number): number {
  if (mbstr.$m.u8[mbstr.$o] < 128 && limit > 0) {
    return 1;
  }
  const length: number = pg_wchar_table[DatabaseEncoding.encoding].mblen(mbstr);
  if (length > limit) {
    report_invalid_encoding_db(mbstr, length, limit);
  }
  return length;
}

/**
 * Returns the length of a multibyte character sequence, without any
 * validation of bounds.
 *
 * PLEASE NOTE:  This function can only be used safely if the caller has
 * already verified the input string, since otherwise there is a risk of
 * overrunning the buffer if the string is invalid.  A prior call to a
 * pg_mbstrlen* function suffices.
 */
export function pg_mblen_unbounded(mbstr: Ptr): number {
  if (mbstr.$m.u8[mbstr.$o] < 128) {
    return 1;
  }
  const length: number = pg_wchar_table[DatabaseEncoding.encoding].mblen(mbstr);
  return length;
}

/**
 * Historical name for pg_mblen_unbounded().  Should not be used and will be
 * removed in a later version.
 */
export function pg_mblen(mbstr: Ptr): number {
  return pg_mblen_unbounded(mbstr);
}

/** returns the display length of a multibyte character */
export function pg_dsplen(mbstr: Ptr): number {
  return pg_wchar_table[DatabaseEncoding.encoding].dsplen(mbstr);
}

/** returns the length (counted in wchars) of a multibyte string */
export function pg_mbstrlen(mbstr_in: Ptr): number {
  let mbstr$ = memOf(mbstr_in), mbstr = offOf(mbstr_in);
  let len: number = 0;
  // optimization for single byte encoding
  if (pg_database_encoding_max_length() === 1) {
    return strlen(ptrTo(mbstr$, mbstr)) | 0;
  }
  while (mbstr$.i8[mbstr]) {
    mbstr += pg_mblen_cstr(ptrTo(mbstr$, mbstr));
    len++;
  }
  return len;
}

/**
 * returns the length (counted in wchars) of a multibyte string
 * (stops at the first of "limit" or a NUL)
 */
export function pg_mbstrlen_with_len(mbstr_in: Ptr, limit: number): number {
  if (pg_database_encoding_max_length() !== 1) {
    // ASCII characters are a byte of their own in every encoding of a database
    const m = mbstr_in.$m, u = m.u8, end = mbstr_in.$o + limit;
    let count = 0;
    for (let o = mbstr_in.$o; o < end && u[o] !== 0; count++) {
      o += u[o] < 128 ? 1 : pg_mblen_with_len(new Ptr(m, o), end - o);
    }
    return count;
  }
  let mbstr$ = memOf(mbstr_in), mbstr = offOf(mbstr_in);
  let len: number = 0;
  // optimization for single byte encoding
  if (pg_database_encoding_max_length() === 1) {
    return limit;
  }
  while (limit > 0 && mbstr$.i8[mbstr] !== 0) {
    const l: number = pg_mblen_with_len(ptrTo(mbstr$, mbstr), limit);
    limit -= l;
    mbstr += l;
    len++;
  }
  return len;
}

/**
 * returns the byte length of a multibyte string
 * (not necessarily NULL terminated)
 * that is no longer than limit.
 * this function does not break multibyte character boundary.
 */
export function pg_mbcliplen(mbstr: Ptr, len: number, limit: number): number {
  return pg_encoding_mbcliplen(DatabaseEncoding.encoding | 0, mbstr, len, limit);
}

/** pg_mbcliplen with specified encoding; string must be valid in encoding */
export function pg_encoding_mbcliplen(encoding: number, mbstr_in: Ptr, len: number, limit: number): number {
  let mbstr$ = memOf(mbstr_in), mbstr = offOf(mbstr_in);
  let mblen_fn: mblen_converter = null;
  let clen: number = 0;
  let l: number = 0;
  // optimization for single byte encoding
  if (pg_encoding_max_length(encoding) === 1) {
    return cliplen(ptrTo(mbstr$, mbstr), len, limit);
  }
  mblen_fn = pg_wchar_table[encoding].mblen;
  while (len > 0 && mbstr$.i8[mbstr] !== 0) {
    l = mblen_fn(ptrTo(mbstr$, mbstr));
    if (clen + l > limit) {
      break;
    }
    clen += l;
    if (clen === limit) {
      break;
    }
    len -= l;
    mbstr += l;
  }
  return clen;
}

/**
 * Similar to pg_mbcliplen except the limit parameter specifies the
 * character length, not the byte length.
 */
export function pg_mbcharcliplen(mbstr_in: Ptr, len: number, limit: number): number {
  let mbstr$ = memOf(mbstr_in), mbstr = offOf(mbstr_in);
  let clen: number = 0;
  let nch: number = 0;
  let l: number = 0;
  // optimization for single byte encoding
  if (pg_database_encoding_max_length() === 1) {
    return cliplen(ptrTo(mbstr$, mbstr), len, limit);
  }
  while (len > 0 && mbstr$.i8[mbstr] !== 0) {
    l = pg_mblen_with_len(ptrTo(mbstr$, mbstr), len);
    nch++;
    if (nch > limit) {
      break;
    }
    clen += l;
    len -= l;
    mbstr += l;
  }
  return clen;
}

/** mbcliplen for any single-byte encoding */
export function cliplen(str: Ptr, len: number, limit: number): number {
  let l: number = 0;
  len = len < limit ? len : limit;
  while (l < len && str.$m.i8[str.$o + l] !== 0) {
    l++;
  }
  return l;
}

export function SetDatabaseEncoding(encoding: number): void {
  if (!(encoding >= 0 && encoding <= PG_KOI8U && encoding !== PG_UNUSED_1)) {
    throw elog(21, $c, 1293, 'SetDatabaseEncoding')("invalid database encoding: %d", encoding);
  }
  DatabaseEncoding = pg_enc2name_tbl[encoding];
}

export function SetMessageEncoding(encoding: number): void {
  // Some calls happen before we can elog()!
  MessageEncoding = pg_enc2name_tbl[encoding];
}

/**
 * The database encoding, also called the server encoding, represents the
 * encoding of data stored in text-like data types.  Affected types include
 * cstring, text, varchar, name, xml, and json.
 */
export function GetDatabaseEncoding(): number {
  return DatabaseEncoding.encoding | 0;
}

export function GetDatabaseEncodingName(): Ptr {
  return DatabaseEncoding.name;
}

export function getdatabaseencoding(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall1Coll(namein, 0, CStringGetDatum(DatabaseEncoding.name));
}

export function pg_client_encoding(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall1Coll(namein, 0, CStringGetDatum(ClientEncoding.name));
}

export function PG_char_to_encoding(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: NameData = DatumGetName(fcinfo.args[0].value);
  return Int32GetDatum(pg_char_to_encoding_private(s.data));
}

export function PG_encoding_to_char(fcinfo: FunctionCallInfoBaseData): Datum {
  const encoding: number = DatumGetInt32(fcinfo.args[0].value);
  const encoding_name: Ptr = pg_encoding_to_char_private(encoding);
  return DirectFunctionCall1Coll(namein, 0, CStringGetDatum(encoding_name));
}

/**
 * gettext() returns messages in this encoding.  This often matches the
 * database encoding, but it differs for SQL_ASCII databases, for processes
 * not attached to a database.
 */
export function GetMessageEncoding(): number {
  return MessageEncoding.encoding | 0;
}

/**
 * Generic character incrementer function.
 *
 * Not knowing anything about the properties of the encoding in use, we just
 * keep incrementing the last byte until we get a validly-encoded result,
 * or we run out of values to try.  We don't bother to try incrementing
 * higher-order bytes, so there's no growth in runtime for wider characters.
 * (If we did try to do that, we'd need to consider the likelihood that 255
 * is not a valid final byte in the encoding.)
 */
export function pg_generic_charinc(charptr: Ptr, len: number): boolean {
  const lastbyte: Ptr = charptr.$add(len + -1);
  let mbverify: mbchar_verifier = null;
  // We can just invoke the character verifier directly.
  mbverify = pg_wchar_table[GetDatabaseEncoding()].mbverifychar;
  while (lastbyte.$m.u8[lastbyte.$o] < 255) {
    lastbyte.$m.u8[lastbyte.$o] = lastbyte.$m.u8[lastbyte.$o] + 1;
    if (mbverify(charptr, len) === len) {
      return true;
    }
  }
  return false;
}

/**
 * UTF-8 character incrementer function.
 *
 * For a one-byte character less than 0x7F, we just increment the byte.
 *
 * For a multibyte character, every byte but the first must fall between 0x80
 * and 0xBF; and the first byte must be between 0xC0 and 0xF4.  We increment
 * the last byte that's not already at its maximum value.  If we can't find a
 * byte that's less than the maximum allowable value, we simply fail.  We also
 * need some special-case logic to skip regions used for surrogate pair
 * handling, as those should not occur in valid UTF-8.
 *
 * Note that we don't reset lower-order bytes back to their minimums, since
 * we can't afford to make an exhaustive search (see make_greater_string).
 */
export function pg_utf8_increment(charptr: Ptr, length: number): boolean {
  let a: number = 0;
  let limit: number = 0;
  switch (length) {
    default:
      // reject lengths 5 and 6 for now
      return false;
    case 4:
      a = charptr.$m.u8[charptr.$o + 3];
      if (a < 0xbf) {
        charptr.$m.u8[charptr.$o + 3] = charptr.$m.u8[charptr.$o + 3] + 1;
        break;
      }
    case 3:
      a = charptr.$m.u8[charptr.$o + 2];
      if (a < 0xbf) {
        charptr.$m.u8[charptr.$o + 2] = charptr.$m.u8[charptr.$o + 2] + 1;
        break;
      }
    case 2:
      a = charptr.$m.u8[charptr.$o + 1];
      switch (charptr.$m.u8[charptr.$o]) {
        case 0xed:
          limit = 0x9f;
          break;
        case 0xf4:
          limit = 0x8f;
          break;
        default:
          limit = 0xbf;
          break;
      }
      if (a < limit) {
        charptr.$m.u8[charptr.$o + 1] = charptr.$m.u8[charptr.$o + 1] + 1;
        break;
      }
    case 1:
      a = charptr.$m.u8[charptr.$o];
      if (a === 0x7f || a === 0xdf || a === 0xef || a === 0xf4) {
        return false;
      }
      charptr.$m.u8[charptr.$o] = charptr.$m.u8[charptr.$o] + 1;
      break;
  }
  return true;
}

/**
 * EUC-JP character incrementer function.
 *
 * If the sequence starts with SS2 (0x8e), it must be a two-byte sequence
 * representing JIS X 0201 characters with the second byte ranging between
 * 0xa1 and 0xdf.  We just increment the last byte if it's less than 0xdf,
 * and otherwise rewrite the whole sequence to 0xa1 0xa1.
 *
 * If the sequence starts with SS3 (0x8f), it must be a three-byte sequence
 * in which the last two bytes range between 0xa1 and 0xfe.  The last byte
 * is incremented if possible, otherwise the second-to-last byte.
 *
 * If the sequence starts with a value other than the above and its MSB
 * is set, it must be a two-byte sequence representing JIS X 0208 characters
 * with both bytes ranging between 0xa1 and 0xfe.  The last byte is
 * incremented if possible, otherwise the second-to-last byte.
 *
 * Otherwise, the sequence is a single-byte ASCII character. It is
 * incremented up to 0x7f.
 */
export function pg_eucjp_increment(charptr: Ptr, length: number): boolean {
  let c1: number = 0;
  let c2: number = 0;
  let i: number = 0;
  c1 = charptr.$m.u8[charptr.$o];
  switch (c1) {
    case SS2: // JIS X 0201
      if (length !== 2) {
        return false;
      }
      c2 = charptr.$m.u8[charptr.$o + 1];
      if (c2 >= 0xdf) {
        charptr.$m.u8[charptr.$o] = charptr.$m.u8[charptr.$o + 1] = 0xa1;
      } else if (c2 < 0xa1) {
        charptr.$m.u8[charptr.$o + 1] = 0xa1;
      } else {
        charptr.$m.u8[charptr.$o + 1] = charptr.$m.u8[charptr.$o + 1] + 1;
      }
      break;
    case SS3: // JIS X 0212
      if (length !== 3) {
        return false;
      }
      for (i = 2; i > 0; i--) {
        c2 = charptr.$m.u8[charptr.$o + i];
        if (c2 < 0xa1) {
          charptr.$m.u8[charptr.$o + i] = 0xa1;
          return true;
        } else if (c2 < 0xfe) {
          charptr.$m.u8[charptr.$o + i] = charptr.$m.u8[charptr.$o + i] + 1;
          return true;
        }
      }
      // Out of 3-byte code region
      return false;
    default:
      if (c1 & 0x80) {
        // JIS X 0208?
        if (length !== 2) {
          return false;
        }
        for (i = 1; i >= 0; i--) {
          c2 = charptr.$m.u8[charptr.$o + i];
          if (c2 < 0xa1) {
            charptr.$m.u8[charptr.$o + i] = 0xa1;
            return true;
          } else if (c2 < 0xfe) {
            charptr.$m.u8[charptr.$o + i] = charptr.$m.u8[charptr.$o + i] + 1;
            return true;
          }
        }
        // Out of 2 byte code region
        return false;
      } else {
        // ASCII, single byte
        if (c1 > 0x7e) {
          return false;
        }
        charptr.$m.u8[charptr.$o] = charptr.$m.u8[charptr.$o] + 1;
      }
      break;
  }
  return true;
}

/** get the character incrementer for the encoding for the current database */
export function pg_database_encoding_character_incrementer(): mbcharacter_incrementer {
  // Eventually it might be best to add a field to pg_wchar_table[], but for
  // now we just use a switch.
  switch (GetDatabaseEncoding()) {
    case PG_UTF8:
      return pg_utf8_increment;
    case PG_EUC_JP:
      return pg_eucjp_increment;
    default:
      return pg_generic_charinc;
  }
}

/** fetch maximum length of the encoding for the current database */
export function pg_database_encoding_max_length(): number {
  return pg_wchar_table[GetDatabaseEncoding()].maxmblen;
}

/**
 * Verify mbstr to make sure that it is validly encoded in the current
 * database encoding.  Otherwise same as pg_verify_mbstr().
 */
export function pg_verifymbstr(mbstr: Ptr, len: number, noError: boolean): boolean {
  return pg_verify_mbstr(GetDatabaseEncoding(), mbstr, len, noError);
}

/**
 * Verify mbstr to make sure that it is validly encoded in the specified
 * encoding.
 */
export function pg_verify_mbstr(encoding: number, mbstr: Ptr, len: number, noError: boolean): boolean {
  let oklen: number = 0;
  oklen = pg_wchar_table[encoding].mbverifystr(mbstr, len);
  if (oklen !== len) {
    if (noError) {
      return false;
    }
    report_invalid_encoding(encoding, mbstr.$add(oklen), len - oklen);
  }
  return true;
}

/**
 * Verify mbstr to make sure that it is validly encoded in the specified
 * encoding.
 *
 * mbstr is not necessarily zero terminated; length of mbstr is
 * specified by len.
 *
 * If OK, return length of string in the encoding.
 * If a problem is found, return -1 when noError is
 * true; when noError is false, ereport() a descriptive message.
 *
 * Note: We cannot use the faster encoding-specific mbverifystr() function
 * here, because we need to count the number of characters in the string.
 */
export function pg_verify_mbstr_len(encoding: number, mbstr_in: Ptr, len: number, noError: boolean): number {
  let mbstr$ = memOf(mbstr_in), mbstr = offOf(mbstr_in);
  let mbverifychar: mbchar_verifier = null;
  let mb_len: number = 0;
  // In single-byte encodings, we need only reject nulls (\0).
  if (pg_encoding_max_length(encoding) <= 1) {
    const nullpos: Ptr = memchr(ptrTo(mbstr$, mbstr), 0, len);
    if (nullpos === null) {
      return len;
    }
    if (noError) {
      return -1;
    }
    report_invalid_encoding(encoding, nullpos, 1);
  }
  // fetch function pointer just once
  mbverifychar = pg_wchar_table[encoding].mbverifychar;
  mb_len = 0;
  while (len > 0) {
    let l: number = 0;
    // fast path for ASCII-subset characters
    if ((mbstr$.i8[mbstr] & 0xff & 0x80) === 0) {
      if (mbstr$.i8[mbstr] !== 0 /* \x0 */) {
        mb_len++;
        mbstr++;
        len--;
        continue;
      }
      if (noError) {
        return -1;
      }
      report_invalid_encoding(encoding, ptrTo(mbstr$, mbstr), len);
    }
    l = mbverifychar(ptrTo(mbstr$, mbstr), len);
    if (l < 0) {
      if (noError) {
        return -1;
      }
      report_invalid_encoding(encoding, ptrTo(mbstr$, mbstr), len);
    }
    mbstr += l;
    len -= l;
    mb_len++;
  }
  return mb_len;
}

/**
 * check_encoding_conversion_args: check arguments of a conversion function
 *
 * "expected" arguments can be either an encoding ID or -1 to indicate that
 * the caller will check whether it accepts the ID.
 *
 * Note: the errors here are not really user-facing, so elog instead of
 * ereport seems sufficient.  Also, we trust that the "expected" encoding
 * arguments are valid encoding IDs, but we don't trust the actuals.
 */
export function check_encoding_conversion_args(src_encoding: number, dest_encoding: number, len: number, expected_src_encoding: number, expected_dest_encoding: number): void {
  if (!(src_encoding >= 0 && src_encoding < _PG_LAST_ENCODING_ && src_encoding !== PG_UNUSED_1)) {
    throw elog(21, $c, 1803, 'check_encoding_conversion_args')("invalid source encoding ID: %d", src_encoding);
  }
  if (src_encoding !== expected_src_encoding && expected_src_encoding >= 0) {
    throw elog(21, $c, 1805, 'check_encoding_conversion_args')("expected source encoding \"%s\", but got \"%s\"", pg_enc2name_tbl[expected_src_encoding].name, pg_enc2name_tbl[src_encoding].name);
  }
  if (!(dest_encoding >= 0 && dest_encoding < _PG_LAST_ENCODING_ && dest_encoding !== PG_UNUSED_1)) {
    throw elog(21, $c, 1809, 'check_encoding_conversion_args')("invalid destination encoding ID: %d", dest_encoding);
  }
  if (dest_encoding !== expected_dest_encoding && expected_dest_encoding >= 0) {
    throw elog(21, $c, 1811, 'check_encoding_conversion_args')("expected destination encoding \"%s\", but got \"%s\"", pg_enc2name_tbl[expected_dest_encoding].name, pg_enc2name_tbl[dest_encoding].name);
  }
  if (len < 0) {
    throw elog(21, $c, 1815, 'check_encoding_conversion_args')("encoding conversion length must not be negative");
  }
}

/**
 * report_invalid_encoding: complain about invalid multibyte character
 *
 * note: len is remaining length of string, not length of character;
 * len must be greater than zero (or we'd neglect initializing "buf").
 */
export function report_invalid_encoding(encoding: number, mbstr: Ptr, len: number): never {
  const l: number = pg_encoding_mblen_or_incomplete(encoding, mbstr, len);
  report_invalid_encoding_int(encoding, mbstr, l, len);
  throw new Error('unreachable');
}

export function report_invalid_encoding_int(encoding: number, mbstr: Ptr, mblen: number, len: number): never {
  const buf = newBytes(41);
  let p$: Mem = memOf(buf), p = offOf(buf);
  let j: number = 0;
  let jlimit: number = 0;
  jlimit = mblen < len ? mblen : len;
  jlimit = jlimit < 8 ? jlimit : 8; // prevent buffer overrun
  for (j = 0; j < jlimit; j++) {
    p += pg_sprintf(ptrTo(p$, p), "0x%02x", mbstr.$m.i8[mbstr.$o + j] & 0xff);
    if (j < jlimit - 1) {
      p += pg_sprintf(ptrTo(p$, p), " ");
    }
  }
  throw ereport(21, $c, 1850, 'report_invalid_encoding_int')(errcode(17301634), errmsg("invalid byte sequence for encoding \"%s\": %s", pg_enc2name_tbl[encoding].name, buf));
}

export function report_invalid_encoding_db(mbstr: Ptr, mblen: number, len: number): never {
  report_invalid_encoding_int(GetDatabaseEncoding(), mbstr, mblen, len);
  throw new Error('unreachable');
}

/**
 * report_untranslatable_char: complain about untranslatable character
 *
 * note: len is remaining length of string, not length of character;
 * len must be greater than zero (or we'd neglect initializing "buf").
 */
export function report_untranslatable_char(src_encoding: number, dest_encoding: number, mbstr: Ptr, len: number): never {
  let l: number = 0;
  const buf = newBytes(41);
  let p$: Mem = memOf(buf), p = offOf(buf);
  let j: number = 0;
  let jlimit: number = 0;
  // We probably could use plain pg_encoding_mblen(), because
  // gb18030_to_utf8() verifies before it converts.  All conversions should.
  // For src_encoding!=GB18030, len>0 meets pg_encoding_mblen() needs.  Even
  // so, be defensive, since a buggy conversion might pass invalid data.
  // This is not a performance-critical path.
  l = pg_encoding_mblen_or_incomplete(src_encoding, mbstr, len);
  jlimit = l < len ? l : len;
  jlimit = jlimit < 8 ? jlimit : 8; // prevent buffer overrun
  for (j = 0; j < jlimit; j++) {
    p += pg_sprintf(ptrTo(p$, p), "0x%02x", mbstr.$m.i8[mbstr.$o + j] & 0xff);
    if (j < jlimit - 1) {
      p += pg_sprintf(ptrTo(p$, p), " ");
    }
  }
  throw ereport(21, $c, 1897, 'report_untranslatable_char')(errcode(84017282), errmsg("character with byte sequence %s in encoding \"%s\" has no equivalent in encoding \"%s\"", buf, pg_enc2name_tbl[src_encoding].name, pg_enc2name_tbl[dest_encoding].name));
}
