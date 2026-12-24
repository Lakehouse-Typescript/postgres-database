// rawpage.c
//   Functions to extract a raw page as bytea and inspect it
//
// Access-method specific inspection functions are in separate files.
//
// Copyright (c) 2007-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/pageinspect/rawpage.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { relation_close, relation_openrv } from '../../backend/access/common/relation.ts';
import { makeRangeVarFromNameList } from '../../backend/catalog/namespace.ts';
import { errdetail_relkind_not_supported } from '../../backend/catalog/pg_class.ts';
import { ReadBufferExtended, RelationGetNumberOfBlocksInFork, UnlockReleaseBuffer } from '../../backend/storage/buffer/bufmgr.ts';
import { cstring_to_text, textToQualifiedNameList, text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { errcode, errdetail, errhint, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum, pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { get_call_result_type } from '../../backend/utils/fmgr/funcapi.ts';
import { superuser } from '../../backend/utils/misc/superuser.ts';
import { forkname_to_number } from '../../common/relpath.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { INT2OID, INT4OID, TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { MaxBlockNumber } from '../../include/storage/block.ts';
import { BUFFER_LOCK_SHARE, RBM_NORMAL } from '../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../include/storage/bufpage.ts';
import { PageGetLSN, PageGetPageLayoutVersion, PageGetPageSize, PageIsNew } from '../../include/storage/bufpage.inline.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { LSNGetDatum } from '../../include/utils/pg_lsn.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, charArray, elemAt, fillAs, memcpy, newArray, newBytes, shr64, struct, toInt16 } from '../../runtime/c.ts';
import { DatumGetInt64, DatumGetPointer, DatumGetUInt32, Int16GetDatum, Int32GetDatum, SET_VARSIZE, TransactionIdGetDatum, UInt16GetDatum, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { palloc } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { pg_checksum_page } from '../../runtime/sys.ts';
import { PAGEINSPECT_V1_8, PAGEINSPECT_V1_9 } from './pageinspect.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { ForkNumber } from '../../include/common/relpath.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'rawpage.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("pageinspect"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/**
 * get_raw_page
 *
 * Returns a copy of a page from shared buffers as a bytea
 */
let pg_finfo_get_raw_page_1_9$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_get_raw_page_1_9(): Pg_finfo_record {
  return pg_finfo_get_raw_page_1_9$my_finfo;
}

export function get_raw_page_1_9(fcinfo: FunctionCallInfoBaseData): Datum {
  const relname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const blkno: bigint = DatumGetInt64(fcinfo.args[1].value);
  let raw_page: Ptr = null;
  if (blkno < 0n || blkno > 4294967294n) {
    throw ereport(21, $c, 56, 'get_raw_page_1_9')(errcode(50856066), errmsg("invalid block number"));
  }
  raw_page = get_raw_page_internal(relname, MAIN_FORKNUM, Number(BigInt.asUintN(32, blkno)));
  return raw_page ?? 0;
}

/** entry point for old extension version */
let pg_finfo_get_raw_page$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_get_raw_page(): Pg_finfo_record {
  return pg_finfo_get_raw_page$my_finfo;
}

export function get_raw_page(fcinfo: FunctionCallInfoBaseData): Datum {
  const relname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const blkno: number = DatumGetUInt32(fcinfo.args[1].value);
  let raw_page: Ptr = null;
  // We don't normally bother to check the number of arguments to a C
  // function, but here it's needed for safety because early 8.4 beta
  // releases mistakenly redefined get_raw_page() as taking three arguments.
  if (fcinfo.nargs !== 2) {
    throw ereport(21, $c, 83, 'get_raw_page')(errmsg("wrong number of arguments to get_raw_page()"), errhint("Run the updated pageinspect.sql script."));
  }
  raw_page = get_raw_page_internal(relname, MAIN_FORKNUM, blkno);
  return raw_page ?? 0;
}

/**
 * get_raw_page_fork
 *
 * Same, for any fork
 */
let pg_finfo_get_raw_page_fork_1_9$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_get_raw_page_fork_1_9(): Pg_finfo_record {
  return pg_finfo_get_raw_page_fork_1_9$my_finfo;
}

export function get_raw_page_fork_1_9(fcinfo: FunctionCallInfoBaseData): Datum {
  const relname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const forkname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const blkno: bigint = DatumGetInt64(fcinfo.args[2].value);
  let raw_page: Ptr = null;
  let forknum: ForkNumber = 0;
  forknum = forkname_to_number(text_to_cstring(forkname));
  if (blkno < 0n || blkno > 4294967294n) {
    throw ereport(21, $c, 111, 'get_raw_page_fork_1_9')(errcode(50856066), errmsg("invalid block number"));
  }
  raw_page = get_raw_page_internal(relname, forknum, Number(BigInt.asUintN(32, blkno)));
  return raw_page ?? 0;
}

/** Entry point for old extension version */
let pg_finfo_get_raw_page_fork$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_get_raw_page_fork(): Pg_finfo_record {
  return pg_finfo_get_raw_page_fork$my_finfo;
}

export function get_raw_page_fork(fcinfo: FunctionCallInfoBaseData): Datum {
  const relname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const forkname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const blkno: number = DatumGetUInt32(fcinfo.args[2].value);
  let raw_page: Ptr = null;
  let forknum: ForkNumber = 0;
  forknum = forkname_to_number(text_to_cstring(forkname));
  raw_page = get_raw_page_internal(relname, forknum, blkno);
  return raw_page ?? 0;
}

/** workhorse */
export function get_raw_page_internal(relname: Ptr, forknum: ForkNumber, blkno: BlockNumber): Ptr {
  let raw_page: Ptr = null;
  let relrv: RangeVar = null;
  let rel: RelationData = null;
  let raw_page_data: Ptr = null;
  let buf: Buffer = 0;
  if (!superuser()) {
    throw ereport(21, $c, 154, 'get_raw_page_internal')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  relrv = makeRangeVarFromNameList(textToQualifiedNameList(relname));
  rel = relation_openrv(relrv, AccessShareLock);
  if (!(rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 105 /* 'i' */ || rel.rd_rel.relkind === 83 /* 'S' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */)) {
    throw ereport(21, $c, 162, 'get_raw_page_internal')(errcode(151027844), errmsg("cannot get raw page from relation \"%s\"", rel.rd_rel.relname.data), errdetail_relkind_not_supported(rel.rd_rel.relkind));
  }
  // Reject attempts to read non-local temporary relations; we would be
  // likely to get wrong data since we have no visibility into the owning
  // session's local buffers.
  if (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp) {
    throw ereport(21, $c, 174, 'get_raw_page_internal')(errcode(1088), errmsg("cannot access temporary tables of other sessions"));
  }
  if (blkno >= RelationGetNumberOfBlocksInFork(rel, forknum)) {
    throw ereport(21, $c, 179, 'get_raw_page_internal')(errcode(50856066), errmsg("block number %u is out of range for relation \"%s\"", blkno, rel.rd_rel.relname.data));
  }
  // Initialize buffer to copy to
  raw_page = palloc(BLCKSZ + VARHDRSZ);
  SET_VARSIZE(raw_page, BLCKSZ + VARHDRSZ);
  raw_page_data = VARDATA(raw_page);
  // Take a verbatim copy of the page
  buf = ReadBufferExtended(rel, forknum, blkno, RBM_NORMAL, null);
  LockBuffer(buf, BUFFER_LOCK_SHARE);
  memcpy(raw_page_data, BufferGetPage(buf), BLCKSZ);
  UnlockReleaseBuffer(buf);
  relation_close(rel, AccessShareLock);
  return raw_page;
}

/**
 * get_page_from_raw
 *
 * Get a palloc'd, maxalign'ed page image from the result of get_raw_page()
 *
 * On machines with MAXALIGN = 8, the payload of a bytea is not maxaligned,
 * since it will start 4 bytes into a palloc'd value.  PageHeaderData requires
 * 8 byte alignment, so always use this function when accessing page header
 * fields from a raw page bytea.
 */
export function get_page_from_raw(raw_page: Ptr): Ptr {
  let page: Ptr = null;
  let raw_page_size: number = 0;
  raw_page_size = VARSIZE_ANY_EXHDR(raw_page) | 0;
  if (raw_page_size !== BLCKSZ) {
    throw ereport(21, $c, 223, 'get_page_from_raw')(errcode(50856066), errmsg("invalid page size"), errdetail("Expected %d bytes, got %d.", 8192, raw_page_size));
  }
  page = palloc(raw_page_size);
  memcpy(page, VARDATA_ANY(raw_page), raw_page_size);
  return page;
}

/**
 * page_header
 *
 * Allows inspection of page header fields of a raw page
 */
let pg_finfo_page_header$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_page_header(): Pg_finfo_record {
  return pg_finfo_page_header$my_finfo;
}

export function page_header(fcinfo: FunctionCallInfoBaseData): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  const tupdesc = [null] as Arr<TupleDescData>;
  let result: Datum = 0;
  let tuple: HeapTupleData = null;
  let page: Ptr = null;
  let pageheader: PageHeaderData = null;
  let lsn: XLogRecPtr = 0;
  if (!superuser()) {
    throw ereport(21, $c, 262, 'page_header')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  page = get_page_from_raw(raw_page);
  pageheader = PageHeaderData.of(page);
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 271, 'page_header')("return type must be a row type");
  }
  // Extract information from the page header
  lsn = PageGetLSN(page);
  const values = newArray<Datum>(9, 0);
  // pageinspect >= 1.2 uses pg_lsn instead of text for the LSN field.
  if (TupleDescAttr(tupdesc[0], 0).atttypid === TEXTOID) {
    const lsnchar = newBytes(64);
    pg_snprintf(lsnchar, 64, "%X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0);
    values[0] = cstring_to_text(lsnchar) ?? 0;
  } else {
    values[0] = LSNGetDatum(lsn);
  }
  values[1] = UInt16GetDatum(pageheader.pd_checksum);
  values[2] = UInt16GetDatum(pageheader.pd_flags);
  // pageinspect >= 1.10 uses int4 instead of int2 for those fields
  switch (TupleDescAttr(tupdesc[0], 3).atttypid) {
    case INT2OID:
      values[3] = UInt16GetDatum(pageheader.pd_lower);
      values[4] = UInt16GetDatum(pageheader.pd_upper);
      values[5] = UInt16GetDatum(pageheader.pd_special);
      values[6] = UInt16GetDatum(PageGetPageSize(page) & 0xffff);
      break;
    case INT4OID:
      values[3] = Int32GetDatum(pageheader.pd_lower);
      values[4] = Int32GetDatum(pageheader.pd_upper);
      values[5] = Int32GetDatum(pageheader.pd_special);
      values[6] = Int32GetDatum(PageGetPageSize(page) | 0);
      break;
    default:
      throw elog(21, $c, 312, 'page_header')("incorrect output types");
      break;
  }
  values[7] = UInt16GetDatum(PageGetPageLayoutVersion(page));
  values[8] = TransactionIdGetDatum(pageheader.pd_prune_xid);
  const nulls = newArray(9, false);
  // Build and return the tuple.
  fillAs(nulls, "bool", 0, 9);
  tuple = heap_form_tuple(tupdesc[0], values, nulls);
  result = HeapTupleGetDatum(tuple);
  return result;
}

/**
 * page_checksum
 *
 * Compute checksum of a raw page
 */
let pg_finfo_page_checksum_1_9$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_page_checksum_1_9(): Pg_finfo_record {
  return pg_finfo_page_checksum_1_9$my_finfo;
}

let pg_finfo_page_checksum$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_page_checksum(): Pg_finfo_record {
  return pg_finfo_page_checksum$my_finfo;
}

export function page_checksum_internal(fcinfo: FunctionCallInfoBaseData, ext_version: number): Datum {
  const raw_page: Ptr = pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value));
  const blkno: bigint = ext_version === PAGEINSPECT_V1_8 ? BigInt(DatumGetUInt32(fcinfo.args[1].value)) : DatumGetInt64(fcinfo.args[1].value);
  let page: Ptr = null;
  if (!superuser()) {
    throw ereport(21, $c, 346, 'page_checksum_internal')(errcode(16797828), errmsg("must be superuser to use raw page functions"));
  }
  if (blkno < 0n || blkno > 4294967294n) {
    throw ereport(21, $c, 351, 'page_checksum_internal')(errcode(50856066), errmsg("invalid block number"));
  }
  page = get_page_from_raw(raw_page);
  if (PageIsNew(page)) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int16GetDatum(toInt16(pg_checksum_page(page, Number(BigInt.asUintN(32, blkno)))));
}

export function page_checksum_1_9(fcinfo: FunctionCallInfoBaseData): Datum {
  return page_checksum_internal(fcinfo, PAGEINSPECT_V1_9);
}

/** Entry point for old extension version */
export function page_checksum(fcinfo: FunctionCallInfoBaseData): Datum {
  return page_checksum_internal(fcinfo, PAGEINSPECT_V1_8);
}
