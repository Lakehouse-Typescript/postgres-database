// clogdesc.c
//   rmgr descriptor routines for access/transam/clog.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/clogdesc.c
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { CLOG_TRUNCATE, CLOG_ZEROPAGE, xl_clog_truncate } from '../../../include/access/clog.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { $, Ptr, memcpy, peek, scalarBox } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function clog_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === CLOG_ZEROPAGE) {
    const pageno = scalarBox("i64", 0n);
    pageno[0] = peek(rec, "i64");
    appendStringInfo(buf, "page %ld", pageno[0]);
  } else if (info === CLOG_TRUNCATE) {
    const xlrec = xl_clog_truncate.alloc();
    memcpy(xlrec, rec, xl_clog_truncate.$size);
    appendStringInfo(buf, "page %ld; oldestXact %u", xlrec.pageno, xlrec.oldestXact);
  }
}

export function clog_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case CLOG_ZEROPAGE:
      id = $("ZEROPAGE");
      break;
    case CLOG_TRUNCATE:
      id = $("TRUNCATE");
      break;
  }
  return id;
}
