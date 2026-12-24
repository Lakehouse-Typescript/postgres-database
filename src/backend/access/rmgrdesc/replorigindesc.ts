// replorigindesc.c
//   rmgr descriptor routines for replication/logical/origin.c
//
// Portions Copyright (c) 2015-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/replorigindesc.c
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { XLOG_REPLORIGIN_DROP, XLOG_REPLORIGIN_SET, xl_replorigin_drop, xl_replorigin_set } from '../../../include/replication/origin.ts';
import { $, Layout, Ptr, Struct, elemAt, shr64 } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function replorigin_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  switch (info) {
    case XLOG_REPLORIGIN_SET:
      {
        let xlrec: xl_replorigin_set = null;
        xlrec = xl_replorigin_set.of(rec);
        appendStringInfo(buf, "set %u; lsn %X/%08X; force: %d", xlrec.node_id, shr64(xlrec.remote_lsn, 32) >>> 0, xlrec.remote_lsn >>> 0, xlrec.force);
        break;
      }
    case XLOG_REPLORIGIN_DROP:
      {
        let xlrec: xl_replorigin_drop = null;
        xlrec = xl_replorigin_drop.of(rec);
        appendStringInfo(buf, "drop %u", xlrec.node_id);
        break;
      }
  }
}

export function replorigin_identify(info: number): Ptr {
  switch (info) {
    case XLOG_REPLORIGIN_SET:
      return $("SET");
    case XLOG_REPLORIGIN_DROP:
      return $("DROP");
    default:
      return null;
  }
}
