// test_slru.c
//   Test correctness of SLRU functions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/test/modules/test_slru/test_slru.c
import { SimpleLruDoesPhysicalPageExist, SimpleLruReadPage, SimpleLruReadPage_ReadOnly, SimpleLruRequestWithOpts, SimpleLruTruncate, SimpleLruWriteAll, SimpleLruWritePage, SimpleLruZeroPage, SlruDeleteSegment, SlruScanDirCbDeleteAll, SlruScanDirectory, SlruSyncFileTag } from '../../backend/access/transam/slru.ts';
import { MakePGDirectory } from '../../backend/storage/file/fd.ts';
import { RegisterShmemCallbacks } from '../../backend/storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockRelease } from '../../backend/storage/lmgr/lwlock.ts';
import { cstring_to_text, text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { errdetail, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { process_shared_preload_libraries_in_progress } from '../../backend/utils/init/miscinit.ts';
import { SLRU_PAGE_VALID, SlruDesc, SlruOpts } from '../../include/access/slru.ts';
import { SimpleLruGetBankLock } from '../../include/access/slru.inline.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { SLRU_PAGES_PER_SEGMENT } from '../../include/pg_config_manual.ts';
import { LW_EXCLUSIVE } from '../../include/storage/lwlock.ts';
import { ShmemCallbacks } from '../../include/storage/shmem.ts';
import { FileTag, SYNC_HANDLER_NONE } from '../../include/storage/sync.ts';
import { $, Datum, Ptr, asArr, charArray, newBytes, scalarBox, struct, typed } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt64, DatumGetPointer, DatumGetTransactionId } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strncpy } from '../../runtime/libc.ts';
import type { TransactionId } from '../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { LWLock } from '../../include/storage/lwlock.ts';

/** For error reports. */
const $c = 'test_slru.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/** SQL-callable entry points */
let pg_finfo_test_slru_page_write$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_slru_page_write(): Pg_finfo_record {
  return pg_finfo_test_slru_page_write$my_finfo;
}

let pg_finfo_test_slru_page_writeall$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_slru_page_writeall(): Pg_finfo_record {
  return pg_finfo_test_slru_page_writeall$my_finfo;
}

let pg_finfo_test_slru_page_read$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_slru_page_read(): Pg_finfo_record {
  return pg_finfo_test_slru_page_read$my_finfo;
}

let pg_finfo_test_slru_page_readonly$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_slru_page_readonly(): Pg_finfo_record {
  return pg_finfo_test_slru_page_readonly$my_finfo;
}

let pg_finfo_test_slru_page_exists$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_slru_page_exists(): Pg_finfo_record {
  return pg_finfo_test_slru_page_exists$my_finfo;
}

let pg_finfo_test_slru_page_sync$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_slru_page_sync(): Pg_finfo_record {
  return pg_finfo_test_slru_page_sync$my_finfo;
}

let pg_finfo_test_slru_page_delete$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_slru_page_delete(): Pg_finfo_record {
  return pg_finfo_test_slru_page_delete$my_finfo;
}

let pg_finfo_test_slru_page_truncate$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_slru_page_truncate(): Pg_finfo_record {
  return pg_finfo_test_slru_page_truncate$my_finfo;
}

let pg_finfo_test_slru_delete_all$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_slru_delete_all(): Pg_finfo_record {
  return pg_finfo_test_slru_delete_all$my_finfo;
}

// Number of SLRU page slots
export let TestSlruDir: Ptr = $("pg_test_slru");
export function set_TestSlruDir(v: Ptr): Ptr { return (TestSlruDir = v); }

export const TestSlruDesc: SlruDesc = new SlruDesc();
export const test_slru_shmem_callbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: test_slru_shmem_request });

export function test_slru_scan_cb(ctl: SlruDesc, filename: Ptr, segpage: bigint, data: any): boolean {
  elog(18, $c, 60, 'test_slru_scan_cb')?.("Calling test_slru_scan_cb()");
  return SlruScanDirCbDeleteAll(ctl, filename, segpage, data);
}

export function test_slru_page_write(fcinfo: FunctionCallInfoBaseData): Datum {
  const pageno: bigint = DatumGetInt64(fcinfo.args[0].value);
  const data: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  let slotno: number = 0;
  const lock: LWLock = SimpleLruGetBankLock(TestSlruDesc, pageno);
  LWLockAcquire(lock, LW_EXCLUSIVE);
  slotno = SimpleLruZeroPage(TestSlruDesc, pageno);
  // these should match
  // mark the page as dirty so as it would get written
  TestSlruDesc.shared.page_dirty[slotno] = true;
  TestSlruDesc.shared.page_status[slotno] = SLRU_PAGE_VALID;
  // write given data to the page, up to the limit of the page
  strncpy(TestSlruDesc.shared.page_buffer[slotno], data, BLCKSZ - 1);
  SimpleLruWritePage(TestSlruDesc, slotno);
  LWLockRelease(lock);
  return 0;
}

export function test_slru_page_writeall(fcinfo: FunctionCallInfoBaseData): Datum {
  SimpleLruWriteAll(TestSlruDesc, true);
  return 0;
}

export function test_slru_page_read(fcinfo: FunctionCallInfoBaseData): Datum {
  const pageno: bigint = DatumGetInt64(fcinfo.args[0].value);
  const write_ok: boolean = DatumGetBool(fcinfo.args[1].value);
  const xid = scalarBox("u32", DatumGetTransactionId(fcinfo.args[2].value));
  let data: Ptr = null;
  let slotno: number = 0;
  const lock: LWLock = SimpleLruGetBankLock(TestSlruDesc, pageno);
  // find page in buffers, reading it if necessary
  LWLockAcquire(lock, LW_EXCLUSIVE);
  slotno = SimpleLruReadPage(TestSlruDesc, pageno, write_ok, typed(xid, "u32"));
  data = TestSlruDesc.shared.page_buffer[slotno];
  LWLockRelease(lock);
  return cstring_to_text(data) ?? 0;
}

export function test_slru_page_readonly(fcinfo: FunctionCallInfoBaseData): Datum {
  const pageno: bigint = DatumGetInt64(fcinfo.args[0].value);
  let data: Ptr = null;
  let slotno: number = 0;
  const lock: LWLock = SimpleLruGetBankLock(TestSlruDesc, pageno);
  // find page in buffers, reading it if necessary
  slotno = SimpleLruReadPage_ReadOnly(TestSlruDesc, pageno, null);
  data = TestSlruDesc.shared.page_buffer[slotno];
  LWLockRelease(lock);
  return cstring_to_text(data) ?? 0;
}

export function test_slru_page_exists(fcinfo: FunctionCallInfoBaseData): Datum {
  const pageno: bigint = DatumGetInt64(fcinfo.args[0].value);
  let found: boolean = false;
  const lock: LWLock = SimpleLruGetBankLock(TestSlruDesc, pageno);
  LWLockAcquire(lock, LW_EXCLUSIVE);
  found = SimpleLruDoesPhysicalPageExist(TestSlruDesc, pageno);
  LWLockRelease(lock);
  return BoolGetDatum(found);
}

export function test_slru_page_sync(fcinfo: FunctionCallInfoBaseData): Datum {
  const pageno: bigint = DatumGetInt64(fcinfo.args[0].value);
  const ftag = FileTag.alloc();
  // note that this flushes the full file a segment is located in
  ftag.segno = BigInt.asUintN(64, pageno / 32n);
  const path = newBytes(1024);
  SlruSyncFileTag(TestSlruDesc, ftag, path);
  elog(18, $c, 162, 'test_slru_page_sync')?.("Called SlruSyncFileTag() for segment %lu on path %s", ftag.segno, path);
  return 0;
}

export function test_slru_page_delete(fcinfo: FunctionCallInfoBaseData): Datum {
  const pageno: bigint = DatumGetInt64(fcinfo.args[0].value);
  const ftag = FileTag.alloc();
  ftag.segno = BigInt.asUintN(64, pageno / 32n);
  SlruDeleteSegment(TestSlruDesc, BigInt.asIntN(64, ftag.segno));
  elog(18, $c, 177, 'test_slru_page_delete')?.("Called SlruDeleteSegment() for segment %lu", ftag.segno);
  return 0;
}

export function test_slru_page_truncate(fcinfo: FunctionCallInfoBaseData): Datum {
  const pageno: bigint = DatumGetInt64(fcinfo.args[0].value);
  SimpleLruTruncate(TestSlruDesc, pageno);
  return 0;
}

export function test_slru_delete_all(fcinfo: FunctionCallInfoBaseData): Datum {
  // this calls SlruScanDirCbDeleteAll() internally, ensuring deletion
  SlruScanDirectory(TestSlruDesc, test_slru_scan_cb, null);
  return 0;
}

export function test_slru_page_precedes_logically(page1: bigint, page2: bigint): boolean {
  return page1 < page2;
}

export function test_slru_errdetail_for_io_error(opaque_data: any): number {
  const xid: TransactionId = asArr(opaque_data, "u32")[0];
  return errdetail("Could not access test_slru entry %u.", xid);
}

export function _PG_init(): void {
  if (!process_shared_preload_libraries_in_progress) {
    throw ereport(21, $c, 219, '_PG_init')(errmsg("cannot load \"%s\" after startup", "test_slru"), errdetail("\"%s\" must be loaded with \"shared_preload_libraries\".", "test_slru"));
  }
  // Create the SLRU directory if it does not exist yet, from the root of
  // the data directory.
  MakePGDirectory(TestSlruDir);
  RegisterShmemCallbacks(test_slru_shmem_callbacks);
}

export function test_slru_shmem_request(arg: any): void {
  SimpleLruRequestWithOpts(struct(SlruOpts, { name_: $("TestSLRU"), desc: TestSlruDesc, nslots: 16, nlsns: 0, sync_handler: SYNC_HANDLER_NONE, Dir: TestSlruDir, long_segment_names: true, PagePrecedes: test_slru_page_precedes_logically, errdetail_for_io_error: test_slru_errdetail_for_io_error, buffer_tranche_id: 0, bank_tranche_id: 0 }));
  // Short segments names are well tested elsewhere so in this test we are
  // focusing on long names.
  // let slru.c assign these
}
