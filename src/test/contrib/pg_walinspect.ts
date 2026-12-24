// pg_walinspect.c
//     Functions to inspect contents of PostgreSQL Write-Ahead Log
//
// Copyright (c) 2022-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//     contrib/pg_walinspect/pg_walinspect.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { XLogRecGetBlockRefInfo } from '../../backend/access/rmgrdesc/xlogdesc.ts';
import { GetFlushRecPtr, RecoveryInProgress, wal_segment_size } from '../../backend/access/transam/xlog.ts';
import { RestoreBlockImage, XLogFindNextRecord, XLogReadRecord, XLogReaderAllocate, XLogReaderFree, XLogRecGetBlockTagExtended } from '../../backend/access/transam/xlogreader.ts';
import { GetXLogReplayRecPtr } from '../../backend/access/transam/xlogrecovery.ts';
import { XLogRecStoreStats } from '../../backend/access/transam/xlogstats.ts';
import { read_local_xlog_page_no_wait, wal_segment_close, wal_segment_open } from '../../backend/access/transam/xlogutils.ts';
import { construct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { cstring_to_text } from '../../backend/utils/adt/varlena.ts';
import { errcode, errcode_for_file_access, errdetail, errmsg, errmsg_internal } from '../../backend/utils/error/elog.ts';
import { InitMaterializedSRF, get_call_result_type } from '../../backend/utils/fmgr/funcapi.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../backend/utils/mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../../backend/utils/sort/tuplestore.ts';
import { psprintf } from '../../common/psprintf.ts';
import { initStringInfo } from '../../common/stringinfo.ts';
import { RM_MAX_ID } from '../../include/access/rmgr.ts';
import { RmgrIdIsBuiltin, RmgrIdIsCustom } from '../../include/access/rmgr.inline.ts';
import { RmgrData } from '../../include/access/xlog_internal.ts';
import { GetRmgr, RmgrIdExists } from '../../include/access/xlog_internal.inline.ts';
import { XLogReaderRoutine } from '../../include/access/xlogreader.ts';
import { BKPIMAGE_COMPRESS_LZ4, BKPIMAGE_COMPRESS_PGLZ, BKPIMAGE_COMPRESS_ZSTD, BKPIMAGE_HAS_HOLE, XLR_INFO_MASK } from '../../include/access/xlogrecord.ts';
import { MAX_XLINFO_TYPES, XLogStats } from '../../include/access/xlogstats.ts';
import { ReadLocalXLogPageNoWaitPrivate } from '../../include/access/xlogutils.ts';
import { PGAlignedBlock, VARHDRSZ } from '../../include/c.ts';
import { TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { BLCKSZ, XLOG_BLCKSZ } from '../../include/pg_config.ts';
import { pg_popcount } from '../../include/port/pg_bitutils.inline.ts';
import { RelFileLocator } from '../../include/storage/relfilelocator.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { DatumGetLSN, LSNGetDatum } from '../../include/utils/pg_lsn.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, charArray, elemAt, fieldRef, memcpy, newArray, padArray, shr64, struct, toInt16 } from '../../runtime/c.ts';
import { DatumGetBool, Float8GetDatum, Int16GetDatum, Int64GetDatum, ObjectIdGetDatum, SET_VARSIZE, TransactionIdGetDatum, UInt32GetDatum, VARDATA } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { DecodedBkpBlock, XLogReaderState } from '../../include/access/xlogreader.ts';
import type { XLogRecord } from '../../include/access/xlogrecord.ts';
import type { ForkNumber } from '../../include/common/relpath.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { ArrayType } from '../../include/utils/array.ts';

export const PG_GET_WAL_RECORD_INFO_COLS = 11;
export const PG_GET_WAL_RECORDS_INFO_COLS = 11;
export const PG_GET_WAL_STATS_COLS = 9;

/** For error reports. */
const $c = 'pg_walinspect.c';

/**
 * NOTE: For any code change or issue fix here, it is highly recommended to
 * give a thought about doing the same in pg_waldump tool as well.
 */
let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("pg_walinspect"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_pg_get_wal_block_info$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_get_wal_block_info(): Pg_finfo_record {
  return pg_finfo_pg_get_wal_block_info$my_finfo;
}

let pg_finfo_pg_get_wal_record_info$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_get_wal_record_info(): Pg_finfo_record {
  return pg_finfo_pg_get_wal_record_info$my_finfo;
}

let pg_finfo_pg_get_wal_records_info$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_get_wal_records_info(): Pg_finfo_record {
  return pg_finfo_pg_get_wal_records_info$my_finfo;
}

let pg_finfo_pg_get_wal_records_info_till_end_of_wal$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_get_wal_records_info_till_end_of_wal(): Pg_finfo_record {
  return pg_finfo_pg_get_wal_records_info_till_end_of_wal$my_finfo;
}

let pg_finfo_pg_get_wal_stats$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_get_wal_stats(): Pg_finfo_record {
  return pg_finfo_pg_get_wal_stats$my_finfo;
}

let pg_finfo_pg_get_wal_stats_till_end_of_wal$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pg_get_wal_stats_till_end_of_wal(): Pg_finfo_record {
  return pg_finfo_pg_get_wal_stats_till_end_of_wal$my_finfo;
}

/** Return the LSN up to which the server has WAL. */
export function GetCurrentLSN(): XLogRecPtr {
  let curr_lsn: XLogRecPtr = 0;
  // We determine the current LSN of the server similar to how page_read
  // callback read_local_xlog_page_no_wait does.
  if (!RecoveryInProgress()) {
    curr_lsn = GetFlushRecPtr(null);
  } else {
    curr_lsn = GetXLogReplayRecPtr(null);
  }
  return curr_lsn;
}

/** Initialize WAL reader and identify first valid LSN. */
export function InitXLogReaderState(lsn: XLogRecPtr): XLogReaderState {
  let xlogreader: XLogReaderState = null;
  let private_data: ReadLocalXLogPageNoWaitPrivate = null;
  let first_valid_record: XLogRecPtr = 0;
  const errormsg = [null] as Arr<Ptr>;
  // Reading WAL below the first page of the first segments isn't allowed.
  // This is a bootstrap WAL page and the page_read callback fails to read
  // it.
  if (lsn < XLOG_BLCKSZ) {
    throw ereport(21, $c, 110, 'InitXLogReaderState')(errcode(50856066), errmsg("could not read WAL at LSN %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0));
  }
  private_data = new ReadLocalXLogPageNoWaitPrivate();
  xlogreader = XLogReaderAllocate(wal_segment_size, null, struct(XLogReaderRoutine, { page_read: read_local_xlog_page_no_wait, segment_open: wal_segment_open, segment_close: wal_segment_close }), private_data);
  if (xlogreader === null) {
    throw ereport(21, $c, 124, 'InitXLogReaderState')(errcode(8389), errmsg("out of memory"), errdetail("Failed while allocating a WAL reading processor."));
  }
  // first find a valid recptr to start from
  first_valid_record = XLogFindNextRecord(xlogreader, lsn, errormsg);
  if (first_valid_record === 0) {
    if (errormsg[0]) {
      throw ereport(21, $c, 135, 'InitXLogReaderState')(errmsg("could not find a valid record after %X/%08X: %s", shr64(lsn, 32) >>> 0, lsn >>> 0, errormsg[0]));
    } else {
      throw ereport(21, $c, 139, 'InitXLogReaderState')(errmsg("could not find a valid record after %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0));
    }
  }
  return xlogreader;
}

/**
 * Read next WAL record.
 *
 * By design, to be less intrusive in a running system, no slot is allocated
 * to reserve the WAL we're about to read. Therefore this function can
 * encounter read errors for historical WAL.
 *
 * We guard against ordinary errors trying to read WAL that hasn't been
 * written yet by limiting end_lsn to the flushed WAL, but that can also
 * encounter errors if the flush pointer falls in the middle of a record. In
 * that case we'll return NULL.
 */
export function ReadNextXLogRecord(xlogreader: XLogReaderState): XLogRecord {
  let record: XLogRecord = null;
  const errormsg = [null] as Arr<Ptr>;
  record = XLogReadRecord(xlogreader, errormsg);
  if (record === null) {
    let private_data: ReadLocalXLogPageNoWaitPrivate = null;
    // return NULL, if end of WAL is reached
    private_data = xlogreader.private_data;
    if (private_data.end_of_wal) {
      return null;
    }
    if (errormsg[0]) {
      throw ereport(21, $c, 179, 'ReadNextXLogRecord')(errcode_for_file_access(), errmsg("could not read WAL at %X/%08X: %s", shr64(xlogreader.EndRecPtr, 32) >>> 0, xlogreader.EndRecPtr >>> 0, errormsg[0]));
    } else {
      throw ereport(21, $c, 184, 'ReadNextXLogRecord')(errcode_for_file_access(), errmsg("could not read WAL at %X/%08X", shr64(xlogreader.EndRecPtr, 32) >>> 0, xlogreader.EndRecPtr >>> 0));
    }
  }
  return record;
}

/**
 * Output values that make up a row describing caller's WAL record.
 *
 * This function leaks memory.  Caller may need to use its own custom memory
 * context.
 *
 * Keep this in sync with GetWALBlockInfo.
 */
export function GetWALRecordInfo(record: XLogReaderState, values: Arr<Datum>, nulls: Arr<boolean>, ncols: number): void {
  let record_type: Ptr = null;
  const fpi_len = [0];
  let i: number = 0;
  let desc = new RmgrData();
  desc.$set(GetRmgr(record.record.header.xl_rmid));
  record_type = desc.rm_identify(record.record.header.xl_info);
  if (record_type === null) {
    record_type = psprintf("UNKNOWN (%x)", record.record.header.xl_info & ~XLR_INFO_MASK);
  }
  const rec_desc = new StringInfoData();
  initStringInfo(rec_desc);
  desc.rm_desc(rec_desc, record);
  const rec_blk_ref = new StringInfoData();
  if (record.record.max_block_id >= 0) {
    initStringInfo(rec_blk_ref);
    XLogRecGetBlockRefInfo(record, false, true, rec_blk_ref, fpi_len);
  }
  values[i++] = LSNGetDatum(record.ReadRecPtr);
  values[i++] = LSNGetDatum(record.EndRecPtr);
  values[i++] = LSNGetDatum(record.record.header.xl_prev);
  values[i++] = TransactionIdGetDatum(record.record.header.xl_xid);
  values[i++] = cstring_to_text(desc.rm_name) ?? 0;
  values[i++] = cstring_to_text(record_type) ?? 0;
  values[i++] = UInt32GetDatum(record.record.header.xl_tot_len);
  values[i++] = UInt32GetDatum(record.record.main_data_len);
  values[i++] = UInt32GetDatum(fpi_len[0]);
  if (rec_desc.len > 0) {
    values[i++] = cstring_to_text(rec_desc.data) ?? 0;
  } else {
    nulls[i++] = true;
  }
  if (record.record.max_block_id >= 0) {
    values[i++] = cstring_to_text(rec_blk_ref.data) ?? 0;
  } else {
    nulls[i++] = true;
  }
}

/**
 * Output one or more rows in rsinfo tuple store, each describing a single
 * block reference from caller's WAL record. (Should only be called with
 * records that have block references.)
 *
 * This function leaks memory.  Caller may need to use its own custom memory
 * context.
 *
 * Keep this in sync with GetWALRecordInfo.
 */
export function GetWALBlockInfo(fcinfo: FunctionCallInfoBaseData, record: XLogReaderState, show_data: boolean): void {
  let block_id: number = 0;
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let record_type: Ptr = null;
  let desc = new RmgrData();
  desc.$set(GetRmgr(record.record.header.xl_rmid));
  record_type = desc.rm_identify(record.record.header.xl_info);
  if (record_type === null) {
    record_type = psprintf("UNKNOWN (%x)", record.record.header.xl_info & ~XLR_INFO_MASK);
  }
  const rec_desc = new StringInfoData();
  initStringInfo(rec_desc);
  desc.rm_desc(rec_desc, record);
  for (block_id = 0; block_id <= record.record.max_block_id; block_id++) {
    let blk: DecodedBkpBlock = null;
    const blkno = [0];
    const forknum = [0];
    let block_data_len: number = 0;
    let block_fpi_len: number = 0;
    let block_fpi_info: ArrayType = null;
    let i: number = 0;
    if (!(record.record.max_block_id >= block_id && record.record.blocks[block_id].in_use)) {
      continue;
    }
    blk = record.record.blocks[block_id];
    const rnode = RelFileLocator.alloc();
    XLogRecGetBlockTagExtended(record, block_id & 0xff, rnode, forknum, blkno, null);
    // Save block_data_len
    if (blk.has_data) {
      block_data_len = blk.data_len;
    }
    if (blk.has_image) {
      // Block reference has an FPI, so prepare relevant output
      let bitcnt: number = 0;
      let cnt: number = 0;
      let flags: Arr<Datum> = null;
      // Save block_fpi_len
      block_fpi_len = blk.bimg_len;
      // Construct and save block_fpi_info
      bitcnt = Number(BigInt.asIntN(32, pg_popcount(fieldRef(blk, "bimg_info", "u8"), 1)));
      flags = newArray<Datum>(bitcnt, 0);
      if ((blk.bimg_info & BKPIMAGE_HAS_HOLE) !== 0) {
        flags[cnt++] = cstring_to_text($("HAS_HOLE")) ?? 0;
      }
      if (blk.apply_image) {
        flags[cnt++] = cstring_to_text($("APPLY")) ?? 0;
      }
      if ((blk.bimg_info & BKPIMAGE_COMPRESS_PGLZ) !== 0) {
        flags[cnt++] = cstring_to_text($("COMPRESS_PGLZ")) ?? 0;
      }
      if ((blk.bimg_info & BKPIMAGE_COMPRESS_LZ4) !== 0) {
        flags[cnt++] = cstring_to_text($("COMPRESS_LZ4")) ?? 0;
      }
      if ((blk.bimg_info & BKPIMAGE_COMPRESS_ZSTD) !== 0) {
        flags[cnt++] = cstring_to_text($("COMPRESS_ZSTD")) ?? 0;
      }
      block_fpi_info = construct_array_builtin(flags, cnt, TEXTOID);
    }
    const values = padArray(newArray<Datum>(20, 0), [0]);
    // start_lsn, end_lsn, prev_lsn, and blockid outputs
    values[i++] = LSNGetDatum(record.ReadRecPtr);
    values[i++] = LSNGetDatum(record.EndRecPtr);
    values[i++] = LSNGetDatum(record.record.header.xl_prev);
    values[i++] = Int16GetDatum(toInt16(block_id));
    // relfile and block related outputs
    values[i++] = ObjectIdGetDatum(blk.rlocator.spcOid);
    values[i++] = ObjectIdGetDatum(blk.rlocator.dbOid);
    values[i++] = ObjectIdGetDatum(blk.rlocator.relNumber);
    values[i++] = Int16GetDatum(toInt16(forknum[0]));
    values[i++] = Int64GetDatum(BigInt(blkno[0]));
    // xid, resource_manager, and record_type outputs
    values[i++] = TransactionIdGetDatum(record.record.header.xl_xid);
    values[i++] = cstring_to_text(desc.rm_name) ?? 0;
    values[i++] = cstring_to_text(record_type) ?? 0;
    // record_length, main_data_length, block_data_len, and
    // block_fpi_length outputs
    values[i++] = UInt32GetDatum(record.record.header.xl_tot_len);
    values[i++] = UInt32GetDatum(record.record.main_data_len);
    values[i++] = UInt32GetDatum(block_data_len);
    values[i++] = UInt32GetDatum(block_fpi_len);
    const nulls = padArray(newArray(20, false), [false]);
    // block_fpi_info (text array) output
    if (block_fpi_info) {
      values[i++] = block_fpi_info ?? 0;
    } else {
      nulls[i++] = true;
    }
    // description output (describes WAL record)
    if (rec_desc.len > 0) {
      values[i++] = cstring_to_text(rec_desc.data) ?? 0;
    } else {
      nulls[i++] = true;
    }
    // block_data output
    if (blk.has_data && show_data) {
      let block_data: Ptr = null;
      block_data = palloc((block_data_len + VARHDRSZ) >>> 0);
      SET_VARSIZE(block_data, (block_data_len + VARHDRSZ) >>> 0);
      memcpy(VARDATA(block_data), blk.data, block_data_len);
      values[i++] = block_data ?? 0;
    } else {
      nulls[i++] = true;
    }
    // block_fpi_data output
    if (blk.has_image && show_data) {
      let page: Ptr = null;
      let block_fpi_data: Ptr = null;
      const buf = PGAlignedBlock.alloc();
      page = buf.data;
      if (!RestoreBlockImage(record, block_id & 0xff, page)) {
        throw ereport(21, $c, 399, 'GetWALBlockInfo')(errcode(2600), errmsg_internal("%s", record.errormsg_buf));
      }
      block_fpi_data = palloc(BLCKSZ + VARHDRSZ);
      SET_VARSIZE(block_fpi_data, BLCKSZ + VARHDRSZ);
      memcpy(VARDATA(block_fpi_data), page, BLCKSZ);
      values[i++] = block_fpi_data ?? 0;
    } else {
      nulls[i++] = true;
    }
    // Store a tuple for this block reference
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
}

/** Get WAL record info, unnested by block reference */
export function pg_get_wal_block_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const start_lsn: XLogRecPtr = DatumGetLSN(fcinfo.args[0].value);
  const end_lsn = [DatumGetLSN(fcinfo.args[1].value)];
  const show_data: boolean = DatumGetBool(fcinfo.args[2].value);
  let xlogreader: XLogReaderState = null;
  let old_cxt: MemoryContextData = null;
  let tmp_cxt: MemoryContextData = null;
  ValidateInputLSNs(start_lsn, end_lsn);
  InitMaterializedSRF(fcinfo, 0);
  xlogreader = InitXLogReaderState(start_lsn);
  tmp_cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("pg_get_wal_block_info temporary cxt"), 0, 8192, 8388608);
  while (ReadNextXLogRecord(xlogreader) !== null && xlogreader.EndRecPtr <= end_lsn[0]) {
    CHECK_FOR_INTERRUPTS();
    if (!(xlogreader.record.max_block_id >= 0)) {
      continue;
    }
    // Use the tmp context so we can clean up after each tuple is done
    old_cxt = MemoryContextSwitchTo(tmp_cxt);
    GetWALBlockInfo(fcinfo, xlogreader, show_data);
    // clean up and switch back
    MemoryContextSwitchTo(old_cxt);
    MemoryContextReset(tmp_cxt);
  }
  MemoryContextDelete(tmp_cxt);
  pfree(xlogreader.private_data);
  XLogReaderFree(xlogreader);
  return 0;
}

/** Get WAL record info. */
export function pg_get_wal_record_info(fcinfo: FunctionCallInfoBaseData): Datum {
  let result: Datum = 0;
  let lsn: XLogRecPtr = 0;
  let curr_lsn: XLogRecPtr = 0;
  let xlogreader: XLogReaderState = null;
  const tupdesc = [null] as Arr<TupleDescData>;
  let tuple: HeapTupleData = null;
  lsn = DatumGetLSN(fcinfo.args[0].value);
  curr_lsn = GetCurrentLSN();
  if (lsn > curr_lsn) {
    throw ereport(21, $c, 489, 'pg_get_wal_record_info')(errcode(50856066), errmsg("WAL input LSN must be less than current LSN"), errdetail("Current WAL LSN on the database system is at %X/%08X.", shr64(curr_lsn, 32) >>> 0, curr_lsn >>> 0));
  }
  // Build a tuple descriptor for our result type.
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 497, 'pg_get_wal_record_info')("return type must be a row type");
  }
  xlogreader = InitXLogReaderState(lsn);
  if (ReadNextXLogRecord(xlogreader) === null) {
    throw ereport(21, $c, 502, 'pg_get_wal_record_info')(errcode(50856066), errmsg("could not read WAL at %X/%08X", shr64(xlogreader.EndRecPtr, 32) >>> 0, xlogreader.EndRecPtr >>> 0));
  }
  const nulls = padArray(newArray(11, false), [false]);
  const values = padArray(newArray<Datum>(11, 0), [0]);
  GetWALRecordInfo(xlogreader, values, nulls, PG_GET_WAL_RECORD_INFO_COLS);
  pfree(xlogreader.private_data);
  XLogReaderFree(xlogreader);
  tuple = heap_form_tuple(tupdesc[0], values, nulls);
  result = HeapTupleGetDatum(tuple);
  return result;
}

/**
 * Validate start and end LSNs coming from the function inputs.
 *
 * If end_lsn is found to be higher than the current LSN reported by the
 * cluster, use the current LSN as the upper bound.
 */
export function ValidateInputLSNs(start_lsn: XLogRecPtr, end_lsn: Arr<XLogRecPtr>): void {
  const curr_lsn: XLogRecPtr = GetCurrentLSN();
  if (start_lsn > curr_lsn) {
    throw ereport(21, $c, 531, 'ValidateInputLSNs')(errcode(50856066), errmsg("WAL start LSN must be less than current LSN"), errdetail("Current WAL LSN on the database system is at %X/%08X.", shr64(curr_lsn, 32) >>> 0, curr_lsn >>> 0));
  }
  if (start_lsn > end_lsn[0]) {
    throw ereport(21, $c, 538, 'ValidateInputLSNs')(errcode(50856066), errmsg("WAL start LSN must be less than end LSN"));
  }
  if (end_lsn[0] > curr_lsn) {
    end_lsn[0] = curr_lsn;
  }
}

/** Get info of all WAL records between start LSN and end LSN. */
export function GetWALRecordsInfo(fcinfo: FunctionCallInfoBaseData, start_lsn: XLogRecPtr, end_lsn: XLogRecPtr): void {
  let xlogreader: XLogReaderState = null;
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let old_cxt: MemoryContextData = null;
  let tmp_cxt: MemoryContextData = null;
  InitMaterializedSRF(fcinfo, 0);
  xlogreader = InitXLogReaderState(start_lsn);
  tmp_cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("GetWALRecordsInfo temporary cxt"), 0, 8192, 8388608);
  while (ReadNextXLogRecord(xlogreader) !== null && xlogreader.EndRecPtr <= end_lsn) {
    // Use the tmp context so we can clean up after each tuple is done
    old_cxt = MemoryContextSwitchTo(tmp_cxt);
    const nulls = padArray(newArray(11, false), [false]);
    const values = padArray(newArray<Datum>(11, 0), [0]);
    GetWALRecordInfo(xlogreader, values, nulls, PG_GET_WAL_RECORDS_INFO_COLS);
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
    // clean up and switch back
    MemoryContextSwitchTo(old_cxt);
    MemoryContextReset(tmp_cxt);
    CHECK_FOR_INTERRUPTS();
  }
  MemoryContextDelete(tmp_cxt);
  pfree(xlogreader.private_data);
  XLogReaderFree(xlogreader);
}

/** Get info of all WAL records between start LSN and end LSN. */
export function pg_get_wal_records_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const start_lsn: XLogRecPtr = DatumGetLSN(fcinfo.args[0].value);
  const end_lsn = [DatumGetLSN(fcinfo.args[1].value)];
  ValidateInputLSNs(start_lsn, end_lsn);
  GetWALRecordsInfo(fcinfo, start_lsn, end_lsn[0]);
  return 0;
}

/** Fill single row of record counts and sizes for an rmgr or record. */
export function FillXLogStatsRow(name: Ptr, n: bigint, total_count: bigint, rec_len: bigint, total_rec_len: bigint, fpi_len: bigint, total_fpi_len: bigint, tot_len: bigint, total_len: bigint, values: Arr<Datum>, nulls: Arr<boolean>, ncols: number): void {
  let n_pct: number = 0;
  let rec_len_pct: number = 0;
  let fpi_len_pct: number = 0;
  let tot_len_pct: number = 0;
  let i: number = 0;
  n_pct = 0;
  if (total_count !== 0n) {
    n_pct = 100 * Number(n) / Number(total_count);
  }
  rec_len_pct = 0;
  if (total_rec_len !== 0n) {
    rec_len_pct = 100 * Number(rec_len) / Number(total_rec_len);
  }
  fpi_len_pct = 0;
  if (total_fpi_len !== 0n) {
    fpi_len_pct = 100 * Number(fpi_len) / Number(total_fpi_len);
  }
  tot_len_pct = 0;
  if (total_len !== 0n) {
    tot_len_pct = 100 * Number(tot_len) / Number(total_len);
  }
  values[i++] = cstring_to_text(name) ?? 0;
  values[i++] = Int64GetDatum(BigInt.asIntN(64, n));
  values[i++] = Float8GetDatum(n_pct);
  values[i++] = Int64GetDatum(BigInt.asIntN(64, rec_len));
  values[i++] = Float8GetDatum(rec_len_pct);
  values[i++] = Int64GetDatum(BigInt.asIntN(64, fpi_len));
  values[i++] = Float8GetDatum(fpi_len_pct);
  values[i++] = Int64GetDatum(BigInt.asIntN(64, tot_len));
  values[i++] = Float8GetDatum(tot_len_pct);
}

/** Get summary statistics about the records seen so far. */
export function GetXLogSummaryStats(stats: XLogStats, rsinfo: ReturnSetInfo, values: Arr<Datum>, nulls: Arr<boolean>, ncols: number, stats_per_record: boolean): void {
  let old_cxt: MemoryContextData = null;
  let tmp_cxt: MemoryContextData = null;
  let total_count: bigint = 0n;
  let total_rec_len: bigint = 0n;
  let total_fpi_len: bigint = 0n;
  let total_len: bigint = 0n;
  let ri: number = 0;
  // Each row shows its percentages of the total, so make a first pass to
  // calculate column totals.
  for (ri = 0; ri <= RM_MAX_ID; ri++) {
    if (!(RmgrIdIsBuiltin(ri) || RmgrIdIsCustom(ri))) {
      continue;
    }
    total_count = BigInt.asUintN(64, total_count + stats.rmgr_stats[ri].count);
    total_rec_len = BigInt.asUintN(64, total_rec_len + stats.rmgr_stats[ri].rec_len);
    total_fpi_len = BigInt.asUintN(64, total_fpi_len + stats.rmgr_stats[ri].fpi_len);
  }
  total_len = BigInt.asUintN(64, total_rec_len + total_fpi_len);
  tmp_cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("GetXLogSummaryStats temporary cxt"), 0, 8192, 8388608);
  for (ri = 0; ri <= RM_MAX_ID; ri++) {
    let count: bigint = 0n;
    let rec_len: bigint = 0n;
    let fpi_len: bigint = 0n;
    let tot_len: bigint = 0n;
    if (!(RmgrIdIsBuiltin(ri) || RmgrIdIsCustom(ri))) {
      continue;
    }
    if (!RmgrIdExists(ri & 0xff)) {
      continue;
    }
    let desc = new RmgrData();
    desc.$set(GetRmgr(ri & 0xff));
    if (stats_per_record) {
      let rj: number = 0;
      for (rj = 0; rj < MAX_XLINFO_TYPES; rj++) {
        let id: Ptr = null;
        count = stats.record_stats[ri][rj].count;
        rec_len = stats.record_stats[ri][rj].rec_len;
        fpi_len = stats.record_stats[ri][rj].fpi_len;
        tot_len = BigInt.asUintN(64, rec_len + fpi_len);
        // Skip undefined combinations and ones that didn't occur
        if (count === 0n) {
          continue;
        }
        old_cxt = MemoryContextSwitchTo(tmp_cxt);
        // the upper four bits in xl_info are the rmgr's
        id = desc.rm_identify(rj << 4 & 0xff);
        if (id === null) {
          id = psprintf("UNKNOWN (%x)", rj << 4);
        }
        FillXLogStatsRow(psprintf("%s/%s", desc.rm_name, id), count, total_count, rec_len, total_rec_len, fpi_len, total_fpi_len, tot_len, total_len, values, nulls, ncols);
        tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
        // clean up and switch back
        MemoryContextSwitchTo(old_cxt);
        MemoryContextReset(tmp_cxt);
      }
    } else {
      count = stats.rmgr_stats[ri].count;
      rec_len = stats.rmgr_stats[ri].rec_len;
      fpi_len = stats.rmgr_stats[ri].fpi_len;
      tot_len = BigInt.asUintN(64, rec_len + fpi_len);
      old_cxt = MemoryContextSwitchTo(tmp_cxt);
      FillXLogStatsRow(desc.rm_name, count, total_count, rec_len, total_rec_len, fpi_len, total_fpi_len, tot_len, total_len, values, nulls, ncols);
      tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
      // clean up and switch back
      MemoryContextSwitchTo(old_cxt);
      MemoryContextReset(tmp_cxt);
    }
  }
  MemoryContextDelete(tmp_cxt);
}

/** Get WAL stats between start LSN and end LSN. */
export function GetWalStats(fcinfo: FunctionCallInfoBaseData, start_lsn: XLogRecPtr, end_lsn: XLogRecPtr, stats_per_record: boolean): void {
  let xlogreader: XLogReaderState = null;
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  InitMaterializedSRF(fcinfo, 0);
  xlogreader = InitXLogReaderState(start_lsn);
  const stats = new XLogStats();
  while (ReadNextXLogRecord(xlogreader) !== null && xlogreader.EndRecPtr <= end_lsn) {
    XLogRecStoreStats(stats, xlogreader);
    CHECK_FOR_INTERRUPTS();
  }
  pfree(xlogreader.private_data);
  XLogReaderFree(xlogreader);
  const nulls = padArray(newArray(9, false), [false]);
  const values = padArray(newArray<Datum>(9, 0), [0]);
  GetXLogSummaryStats(stats, rsinfo, values, nulls, PG_GET_WAL_STATS_COLS, stats_per_record);
}

/** Get stats of all WAL records between start LSN and end LSN. */
export function pg_get_wal_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  const start_lsn: XLogRecPtr = DatumGetLSN(fcinfo.args[0].value);
  const end_lsn = [DatumGetLSN(fcinfo.args[1].value)];
  const stats_per_record: boolean = DatumGetBool(fcinfo.args[2].value);
  ValidateInputLSNs(start_lsn, end_lsn);
  GetWalStats(fcinfo, start_lsn, end_lsn[0], stats_per_record);
  return 0;
}

/**
 * The following functions have been removed in newer versions in 1.1, but
 * they are kept around for compatibility.
 */
export function pg_get_wal_records_info_till_end_of_wal(fcinfo: FunctionCallInfoBaseData): Datum {
  const start_lsn: XLogRecPtr = DatumGetLSN(fcinfo.args[0].value);
  const end_lsn: XLogRecPtr = GetCurrentLSN();
  if (start_lsn > end_lsn) {
    throw ereport(21, $c, 837, 'pg_get_wal_records_info_till_end_of_wal')(errcode(50856066), errmsg("WAL start LSN must be less than current LSN"), errdetail("Current WAL LSN on the database system is at %X/%08X.", shr64(end_lsn, 32) >>> 0, end_lsn >>> 0));
  }
  GetWALRecordsInfo(fcinfo, start_lsn, end_lsn);
  return 0;
}

export function pg_get_wal_stats_till_end_of_wal(fcinfo: FunctionCallInfoBaseData): Datum {
  const start_lsn: XLogRecPtr = DatumGetLSN(fcinfo.args[0].value);
  const end_lsn: XLogRecPtr = GetCurrentLSN();
  const stats_per_record: boolean = DatumGetBool(fcinfo.args[1].value);
  if (start_lsn > end_lsn) {
    throw ereport(21, $c, 856, 'pg_get_wal_stats_till_end_of_wal')(errcode(50856066), errmsg("WAL start LSN must be less than current LSN"), errdetail("Current WAL LSN on the database system is at %X/%08X.", shr64(end_lsn, 32) >>> 0, end_lsn >>> 0));
  }
  GetWalStats(fcinfo, start_lsn, end_lsn, stats_per_record);
  return 0;
}
