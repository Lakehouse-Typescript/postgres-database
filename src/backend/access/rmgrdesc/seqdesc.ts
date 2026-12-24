// seqdesc.c
//   rmgr descriptor routines for commands/sequence.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/seqdesc.c
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { XLOG_SEQ_LOG, xl_seq_rec } from '../../../include/commands/sequence_xlog.ts';
import { $, Ptr } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function seq_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  const xlrec: xl_seq_rec = xl_seq_rec.of(rec);
  if (info === XLOG_SEQ_LOG) {
    appendStringInfo(buf, "rel %u/%u/%u", xlrec.$m.getU32(xlrec.$o /* locator.spcOid */), xlrec.$m.getU32(xlrec.$o + 4 /* locator.dbOid */), xlrec.$m.getU32(xlrec.$o + 8 /* locator.relNumber */));
  }
}

export function seq_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_SEQ_LOG:
      id = $("LOG");
      break;
  }
  return id;
}
