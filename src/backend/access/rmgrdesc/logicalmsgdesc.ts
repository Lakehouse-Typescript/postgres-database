// logicalmsgdesc.c
//   rmgr descriptor routines for replication/logical/message.c
//
// Portions Copyright (c) 2015-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/logicalmsgdesc.c
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { XLOG_LOGICAL_MESSAGE, xl_logical_message } from '../../../include/replication/message.ts';
import { $, Ptr } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function logicalmsg_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === XLOG_LOGICAL_MESSAGE) {
    const xlrec: xl_logical_message = xl_logical_message.of(rec);
    const prefix: Ptr = xlrec.message;
    const message: Ptr = xlrec.message.$add(xlrec.prefix_size);
    let sep: Ptr = $("");
    appendStringInfo(buf, "%s, prefix \"%s\"; payload (%zu bytes): ", xlrec.transactional ? $("transactional") : $("non-transactional"), prefix, xlrec.message_size);
    // Write message payload as a series of hex bytes
    for (let cnt: number = 0; cnt < xlrec.message_size; cnt++) {
      appendStringInfo(buf, "%s%02X", sep, message.$m.i8[message.$o + cnt] & 0xff);
      sep = $(" ");
    }
  }
}

export function logicalmsg_identify(info: number): Ptr {
  if ((info & ~XLR_INFO_MASK) === XLOG_LOGICAL_MESSAGE) {
    return $("MESSAGE");
  }
  return null;
}
