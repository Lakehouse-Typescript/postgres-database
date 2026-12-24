// pg_controldata.c
//
// Routines to expose the contents of the control data file via
// a set of SQL functions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/misc/pg_controldata.c
import { heap_form_tuple } from '../../access/common/heaptuple.ts';
import { wal_segment_size } from '../../access/transam/xlog.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { time_t_to_timestamptz } from '../adt/timestamp.ts';
import { cstring_to_text } from '../adt/varlena.ts';
import { errmsg } from '../error/elog.ts';
import { get_call_result_type } from '../fmgr/funcapi.ts';
import { DataDir } from '../init/globals.ts';
import { get_controlfile } from '../../../common/controldata_utils.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { XLogFileName } from '../../../include/access/xlog_internal.inline.ts';
import { TYPEFUNC_COMPOSITE } from '../../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { LWLockPadded, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { LSNGetDatum } from '../../../include/utils/pg_lsn.inline.ts';
import { TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { Arr, Datum, Ptr, newArray, newBytes } from '../../../runtime/c.ts';
import { BoolGetDatum, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum, TransactionIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogSegNo } from '../../../include/access/xlogdefs.ts';
import type { ControlFileData } from '../../../include/catalog/pg_control.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

/** For error reports. */
const $c = 'pg_controldata.c';

export function pg_control_system(fcinfo: FunctionCallInfoBaseData): Datum {
  const tupdesc = [null] as Arr<TupleDescData>;
  let htup: HeapTupleData = null;
  let ControlFile: ControlFileData = null;
  const crc_ok = [false];
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 42, 'pg_control_system')("return type must be a row type");
  }
  // read the control file
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_SHARED);
  ControlFile = get_controlfile(DataDir, crc_ok);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  if (!crc_ok[0]) {
    throw ereport(21, $c, 49, 'pg_control_system')(errmsg("calculated CRC checksum does not match value stored in file"));
  }
  const values = newArray<Datum>(4, 0);
  values[0] = Int32GetDatum(ControlFile.pg_control_version | 0);
  const nulls = newArray(4, false);
  nulls[0] = false;
  values[1] = Int32GetDatum(ControlFile.catalog_version_no | 0);
  nulls[1] = false;
  values[2] = Int64GetDatum(BigInt.asIntN(64, ControlFile.system_identifier));
  nulls[2] = false;
  values[3] = TimestampTzGetDatum(time_t_to_timestamptz(ControlFile.time));
  nulls[3] = false;
  htup = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(htup);
}

export function pg_control_checkpoint(fcinfo: FunctionCallInfoBaseData): Datum {
  const tupdesc = [null] as Arr<TupleDescData>;
  let htup: HeapTupleData = null;
  let ControlFile: ControlFileData = null;
  let segno: XLogSegNo = 0;
  const crc_ok = [false];
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 82, 'pg_control_checkpoint')("return type must be a row type");
  }
  // Read the control file.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_SHARED);
  ControlFile = get_controlfile(DataDir, crc_ok);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  if (!crc_ok[0]) {
    throw ereport(21, $c, 89, 'pg_control_checkpoint')(errmsg("calculated CRC checksum does not match value stored in file"));
  }
  // Calculate name of the WAL file containing the latest checkpoint's REDO
  // start point.
  segno = Math.trunc(ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */) / wal_segment_size);
  const xlogfilename = newBytes(64);
  XLogFileName(xlogfilename, ControlFile.$m.getU32(ControlFile.$o + 48 /* checkPointCopy.ThisTimeLineID */), segno, wal_segment_size);
  const values = newArray<Datum>(19, 0);
  // Populate the values and null arrays
  values[0] = LSNGetDatum(ControlFile.checkPoint);
  const nulls = newArray(19, false);
  nulls[0] = false;
  values[1] = LSNGetDatum(ControlFile.$m.getUn64(ControlFile.$o + 40 /* checkPointCopy.redo */));
  nulls[1] = false;
  values[2] = cstring_to_text(xlogfilename) ?? 0;
  nulls[2] = false;
  values[3] = Int32GetDatum(ControlFile.$m.getU32(ControlFile.$o + 48 /* checkPointCopy.ThisTimeLineID */) | 0);
  nulls[3] = false;
  values[4] = Int32GetDatum(ControlFile.$m.getU32(ControlFile.$o + 52 /* checkPointCopy.PrevTimeLineID */) | 0);
  nulls[4] = false;
  values[5] = BoolGetDatum(ControlFile.$m.getBool(ControlFile.$o + 56 /* checkPointCopy.fullPageWrites */));
  nulls[5] = false;
  values[6] = BoolGetDatum(ControlFile.$m.getBool(ControlFile.$o + 64 /* checkPointCopy.logicalDecodingEnabled */));
  nulls[6] = false;
  values[7] = cstring_to_text(psprintf("%u:%u", Number(BigInt.asUintN(32, ControlFile.$m.getU64(ControlFile.$o + 72 /* checkPointCopy.nextXid.value */) >> 32n)), Number(BigInt.asUintN(32, ControlFile.$m.getU64(ControlFile.$o + 72 /* checkPointCopy.nextXid.value */))))) ?? 0;
  nulls[7] = false;
  values[8] = ObjectIdGetDatum(ControlFile.$m.getU32(ControlFile.$o + 80 /* checkPointCopy.nextOid */));
  nulls[8] = false;
  values[9] = TransactionIdGetDatum(ControlFile.$m.getU32(ControlFile.$o + 84 /* checkPointCopy.nextMulti */));
  nulls[9] = false;
  values[10] = Int64GetDatum(BigInt(ControlFile.$m.getUn64(ControlFile.$o + 88 /* checkPointCopy.nextMultiOffset */)));
  nulls[10] = false;
  values[11] = TransactionIdGetDatum(ControlFile.$m.getU32(ControlFile.$o + 96 /* checkPointCopy.oldestXid */));
  nulls[11] = false;
  values[12] = ObjectIdGetDatum(ControlFile.$m.getU32(ControlFile.$o + 100 /* checkPointCopy.oldestXidDB */));
  nulls[12] = false;
  values[13] = TransactionIdGetDatum(ControlFile.$m.getU32(ControlFile.$o + 128 /* checkPointCopy.oldestActiveXid */));
  nulls[13] = false;
  values[14] = TransactionIdGetDatum(ControlFile.$m.getU32(ControlFile.$o + 104 /* checkPointCopy.oldestMulti */));
  nulls[14] = false;
  values[15] = ObjectIdGetDatum(ControlFile.$m.getU32(ControlFile.$o + 108 /* checkPointCopy.oldestMultiDB */));
  nulls[15] = false;
  values[16] = TransactionIdGetDatum(ControlFile.$m.getU32(ControlFile.$o + 120 /* checkPointCopy.oldestCommitTsXid */));
  nulls[16] = false;
  values[17] = TransactionIdGetDatum(ControlFile.$m.getU32(ControlFile.$o + 124 /* checkPointCopy.newestCommitTsXid */));
  nulls[17] = false;
  values[18] = TimestampTzGetDatum(time_t_to_timestamptz(ControlFile.$m.getN64(ControlFile.$o + 112 /* checkPointCopy.time */)));
  nulls[18] = false;
  htup = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(htup);
}

export function pg_control_recovery(fcinfo: FunctionCallInfoBaseData): Datum {
  const tupdesc = [null] as Arr<TupleDescData>;
  let htup: HeapTupleData = null;
  let ControlFile: ControlFileData = null;
  const crc_ok = [false];
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 176, 'pg_control_recovery')("return type must be a row type");
  }
  // read the control file
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_SHARED);
  ControlFile = get_controlfile(DataDir, crc_ok);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  if (!crc_ok[0]) {
    throw ereport(21, $c, 183, 'pg_control_recovery')(errmsg("calculated CRC checksum does not match value stored in file"));
  }
  const values = newArray<Datum>(5, 0);
  values[0] = LSNGetDatum(ControlFile.minRecoveryPoint);
  const nulls = newArray(5, false);
  nulls[0] = false;
  values[1] = Int32GetDatum(ControlFile.minRecoveryPointTLI | 0);
  nulls[1] = false;
  values[2] = LSNGetDatum(ControlFile.backupStartPoint);
  nulls[2] = false;
  values[3] = LSNGetDatum(ControlFile.backupEndPoint);
  nulls[3] = false;
  values[4] = BoolGetDatum(ControlFile.backupEndRequired);
  nulls[4] = false;
  htup = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(htup);
}

export function pg_control_init(fcinfo: FunctionCallInfoBaseData): Datum {
  const tupdesc = [null] as Arr<TupleDescData>;
  let htup: HeapTupleData = null;
  let ControlFile: ControlFileData = null;
  const crc_ok = [false];
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 217, 'pg_control_init')("return type must be a row type");
  }
  // read the control file
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_SHARED);
  ControlFile = get_controlfile(DataDir, crc_ok);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
  if (!crc_ok[0]) {
    throw ereport(21, $c, 224, 'pg_control_init')(errmsg("calculated CRC checksum does not match value stored in file"));
  }
  const values = newArray<Datum>(12, 0);
  values[0] = Int32GetDatum(ControlFile.maxAlign | 0);
  const nulls = newArray(12, false);
  nulls[0] = false;
  values[1] = Int32GetDatum(ControlFile.blcksz | 0);
  nulls[1] = false;
  values[2] = Int32GetDatum(ControlFile.relseg_size | 0);
  nulls[2] = false;
  values[3] = Int32GetDatum(ControlFile.xlog_blcksz | 0);
  nulls[3] = false;
  values[4] = Int32GetDatum(ControlFile.xlog_seg_size | 0);
  nulls[4] = false;
  values[5] = Int32GetDatum(ControlFile.nameDataLen | 0);
  nulls[5] = false;
  values[6] = Int32GetDatum(ControlFile.indexMaxKeys | 0);
  nulls[6] = false;
  values[7] = Int32GetDatum(ControlFile.toast_max_chunk_size | 0);
  nulls[7] = false;
  values[8] = Int32GetDatum(ControlFile.loblksize | 0);
  nulls[8] = false;
  values[9] = BoolGetDatum(ControlFile.float8ByVal);
  nulls[9] = false;
  values[10] = Int32GetDatum(ControlFile.data_checksum_version_init | 0);
  nulls[10] = false;
  values[11] = BoolGetDatum(ControlFile.default_char_signedness);
  nulls[11] = false;
  htup = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(htup);
}
