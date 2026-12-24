// committsdesc.c
//   rmgr descriptor routines for access/transam/commit_ts.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/committsdesc.c
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { COMMIT_TS_TRUNCATE, COMMIT_TS_ZEROPAGE, xl_commit_ts_truncate } from '../../../include/access/commit_ts.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { $, Ptr, peek, scalarBox } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function commit_ts_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === COMMIT_TS_ZEROPAGE) {
    const pageno = scalarBox("i64", 0n);
    pageno[0] = peek(rec, "i64");
    appendStringInfo(buf, "%ld", pageno[0]);
  } else if (info === COMMIT_TS_TRUNCATE) {
    const trunc: xl_commit_ts_truncate = xl_commit_ts_truncate.of(rec);
    appendStringInfo(buf, "pageno %ld, oldestXid %u", trunc.pageno, trunc.oldestXid);
  }
}

export function commit_ts_identify(info: number): Ptr {
  switch (info) {
    case COMMIT_TS_ZEROPAGE:
      return $("ZEROPAGE");
    case COMMIT_TS_TRUNCATE:
      return $("TRUNCATE");
    default:
      return null;
  }
}
