// relmapdesc.c
//   rmgr descriptor routines for utils/cache/relmapper.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/relmapdesc.c
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { XLOG_RELMAP_UPDATE, xl_relmap_update } from '../../../include/utils/relmapper.ts';
import { $, Ptr } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function relmap_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === XLOG_RELMAP_UPDATE) {
    const xlrec: xl_relmap_update = xl_relmap_update.of(rec);
    appendStringInfo(buf, "database %u tablespace %u size %d", xlrec.dbid, xlrec.tsid, xlrec.nbytes);
  }
}

export function relmap_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_RELMAP_UPDATE:
      id = $("UPDATE");
      break;
  }
  return id;
}
