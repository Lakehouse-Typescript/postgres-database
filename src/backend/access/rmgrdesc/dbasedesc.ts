// dbasedesc.c
//   rmgr descriptor routines for commands/dbcommands.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/dbasedesc.c
import { appendStringInfo, appendStringInfoString } from '../../../common/stringinfo.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { XLOG_DBASE_CREATE_FILE_COPY, XLOG_DBASE_CREATE_WAL_LOG, XLOG_DBASE_DROP, xl_dbase_create_file_copy_rec, xl_dbase_create_wal_log_rec, xl_dbase_drop_rec } from '../../../include/commands/dbcommands_xlog.ts';
import { $, Ptr } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function dbase_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === XLOG_DBASE_CREATE_FILE_COPY) {
    const xlrec: xl_dbase_create_file_copy_rec = xl_dbase_create_file_copy_rec.of(rec);
    appendStringInfo(buf, "copy dir %u/%u to %u/%u", xlrec.src_tablespace_id, xlrec.src_db_id, xlrec.tablespace_id, xlrec.db_id);
  } else if (info === XLOG_DBASE_CREATE_WAL_LOG) {
    const xlrec: xl_dbase_create_wal_log_rec = xl_dbase_create_wal_log_rec.of(rec);
    appendStringInfo(buf, "create dir %u/%u", xlrec.tablespace_id, xlrec.db_id);
  } else if (info === XLOG_DBASE_DROP) {
    const xlrec: xl_dbase_drop_rec = xl_dbase_drop_rec.of(rec);
    let i: number = 0;
    appendStringInfoString(buf, $("dir"));
    for (i = 0; i < xlrec.ntablespaces; i++) {
      appendStringInfo(buf, " %u/%u", xlrec.tablespace_ids$at(i), xlrec.db_id);
    }
  }
}

export function dbase_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_DBASE_CREATE_FILE_COPY:
      id = $("CREATE_FILE_COPY");
      break;
    case XLOG_DBASE_CREATE_WAL_LOG:
      id = $("CREATE_WAL_LOG");
      break;
    case XLOG_DBASE_DROP:
      id = $("DROP");
      break;
  }
  return id;
}
