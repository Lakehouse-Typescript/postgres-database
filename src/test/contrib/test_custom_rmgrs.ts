// test_custom_rmgrs.c
//   Code for testing custom WAL resource managers.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/test/modules/test_custom_rmgrs/test_custom_rmgrs.c
//
// Custom WAL resource manager for records containing a simple textual
// payload, no-op redo, and no decoding.
import { RegisterCustomRmgr } from '../../backend/access/transam/rmgr.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData, XLogSetRecordFlags } from '../../backend/access/transam/xloginsert.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { appendBinaryStringInfo, appendStringInfo } from '../../common/stringinfo.ts';
import { XLOG_MARK_UNIMPORTANT } from '../../include/access/xlog.ts';
import { RmgrData } from '../../include/access/xlog_internal.ts';
import { XLR_INFO_MASK } from '../../include/access/xlogrecord.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { LSNGetDatum } from '../../include/utils/pg_lsn.inline.ts';
import { $, Datum, Mem, Ptr, View, allocator, asView, charArray, reserve, reserved, setArr, struct } from '../../runtime/c.ts';
import { DatumGetPointer, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../include/access/xlogreader.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { StringInfoData } from '../../include/lib/stringinfo.ts';

export const RM_TESTCUSTOMRMGRS_ID = 128;
export const XLOG_TEST_CUSTOM_RMGRS_MESSAGE = 0;
export const SizeOfTestCustomRmgrsMessage = 8;

/** test_custom_rmgrs WAL record message. */
export class xl_testcustomrmgrs_message extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** size of the message */
  get message_size(): number { return this.$m.getUn64(this.$o); }
  set message_size(v: number) { this.$m.setUn64(this.$o, v); }
  /** payload */
  message$at(i: number): number { return this.$m.getI8(this.$o + 8 + i); }
  message$put(i: number, v: number): number { this.$m.setI8(this.$o + 8 + i, v); return v; }
  get message(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set message(v: Ptr) { setArr(this.message, v, -1); }
  static of(p: any): xl_testcustomrmgrs_message { return p === null || p.constructor === xl_testcustomrmgrs_message ? p : p.$m !== undefined ? new xl_testcustomrmgrs_message(p.$m, p.$o) : asView(xl_testcustomrmgrs_message, p); }
  static at(p: Ptr, i: number): xl_testcustomrmgrs_message { return new xl_testcustomrmgrs_message(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_testcustomrmgrs_message { return new xl_testcustomrmgrs_message(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_testcustomrmgrs_message { const o = reserve(n); return new xl_testcustomrmgrs_message(reserved, o); }
  static palloc(n: number = 8): xl_testcustomrmgrs_message { const o = allocator.take(allocator.current(), n); return new xl_testcustomrmgrs_message(reserved, o); }
  static $size = 8;
}

/** For error reports. */
const $c = 'test_custom_rmgrs.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// test_custom_rmgrs WAL record message.
// size of the message
// payload
// While developing or testing, use RM_EXPERIMENTAL_ID for rmid. For a real
// extension, reserve a new resource manager ID to avoid conflicting with
// other extensions; see:
// https://wiki.postgresql.org/wiki/CustomWALResourceManagers
// RMGR API, see xlog_internal.h
export const testcustomrmgrs_rmgr: RmgrData = struct(RmgrData, { rm_name: $("test_custom_rmgrs"), rm_redo: testcustomrmgrs_redo, rm_desc: testcustomrmgrs_desc, rm_identify: testcustomrmgrs_identify });

/** Module load callback */
export function _PG_init(): void {
  // In order to create our own custom resource manager, we have to be
  // loaded via shared_preload_libraries. Otherwise, registration will fail.
  RegisterCustomRmgr(RM_TESTCUSTOMRMGRS_ID, testcustomrmgrs_rmgr);
}

// RMGR API implementation

/**
 * Redo is just a noop for this module, because we aren't testing recovery of
 * any real structure.
 */
export function testcustomrmgrs_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info !== XLOG_TEST_CUSTOM_RMGRS_MESSAGE) {
    throw elog(24, $c, 87, 'testcustomrmgrs_redo')("testcustomrmgrs_redo: unknown op code %u", info);
  }
}

export function testcustomrmgrs_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === XLOG_TEST_CUSTOM_RMGRS_MESSAGE) {
    const xlrec: xl_testcustomrmgrs_message = xl_testcustomrmgrs_message.of(rec);
    appendStringInfo(buf, "payload (%zu bytes): ", xlrec.message_size);
    appendBinaryStringInfo(buf, xlrec.message, xlrec.message_size | 0);
  }
}

export function testcustomrmgrs_identify(info: number): Ptr {
  if ((info & ~XLR_INFO_MASK) === XLOG_TEST_CUSTOM_RMGRS_MESSAGE) {
    return $("TEST_CUSTOM_RMGRS_MESSAGE");
  }
  return null;
}

/**
 * SQL function for writing a simple message into WAL with the help of custom
 * WAL resource manager.
 */
let pg_finfo_test_custom_rmgrs_insert_wal_record$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_custom_rmgrs_insert_wal_record(): Pg_finfo_record {
  return pg_finfo_test_custom_rmgrs_insert_wal_record$my_finfo;
}

export function test_custom_rmgrs_insert_wal_record(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const payload: Ptr = VARDATA_ANY(arg);
  const len: number = VARSIZE_ANY_EXHDR(arg);
  let lsn: XLogRecPtr = 0;
  const xlrec = xl_testcustomrmgrs_message.alloc();
  xlrec.message_size = len;
  XLogBeginInsert();
  XLogRegisterData(xlrec, SizeOfTestCustomRmgrsMessage);
  XLogRegisterData(payload, len >>> 0);
  // Let's mark this record as unimportant, just in case.
  XLogSetRecordFlags(XLOG_MARK_UNIMPORTANT);
  lsn = XLogInsert(RM_TESTCUSTOMRMGRS_ID, XLOG_TEST_CUSTOM_RMGRS_MESSAGE);
  return LSNGetDatum(lsn);
}
