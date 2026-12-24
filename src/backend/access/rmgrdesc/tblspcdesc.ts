// tblspcdesc.c
//   rmgr descriptor routines for commands/tablespace.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/tblspcdesc.c
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { XLOG_TBLSPC_CREATE, XLOG_TBLSPC_DROP, xl_tblspc_create_rec, xl_tblspc_drop_rec } from '../../../include/commands/tablespace.ts';
import { $, Ptr } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function tblspc_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === XLOG_TBLSPC_CREATE) {
    const xlrec: xl_tblspc_create_rec = xl_tblspc_create_rec.of(rec);
    appendStringInfo(buf, "%u \"%s\"", xlrec.ts_id, xlrec.ts_path);
  } else if (info === XLOG_TBLSPC_DROP) {
    const xlrec: xl_tblspc_drop_rec = xl_tblspc_drop_rec.of(rec);
    appendStringInfo(buf, "%u", xlrec.ts_id);
  }
}

export function tblspc_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_TBLSPC_CREATE:
      id = $("CREATE");
      break;
    case XLOG_TBLSPC_DROP:
      id = $("DROP");
      break;
  }
  return id;
}
