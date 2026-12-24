// mxactdesc.c
//   rmgr descriptor routines for access/transam/multixact.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/mxactdesc.c
import { appendStringInfo, appendStringInfoString } from '../../../common/stringinfo.ts';
import { MultiXactMember, MultiXactStatusForKeyShare, MultiXactStatusForNoKeyUpdate, MultiXactStatusForShare, MultiXactStatusForUpdate, MultiXactStatusNoKeyUpdate, MultiXactStatusUpdate, XLOG_MULTIXACT_CREATE_ID, XLOG_MULTIXACT_TRUNCATE_ID, XLOG_MULTIXACT_ZERO_MEM_PAGE, XLOG_MULTIXACT_ZERO_OFF_PAGE, xl_multixact_create, xl_multixact_truncate } from '../../../include/access/multixact.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { $, Ptr, peek, scalarBox } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function out_member(buf: StringInfoData, member: MultiXactMember): void {
  appendStringInfo(buf, "%u ", member.xid);
  switch (member.status) {
    case MultiXactStatusForKeyShare:
      appendStringInfoString(buf, $("(keysh) "));
      break;
    case MultiXactStatusForShare:
      appendStringInfoString(buf, $("(sh) "));
      break;
    case MultiXactStatusForNoKeyUpdate:
      appendStringInfoString(buf, $("(fornokeyupd) "));
      break;
    case MultiXactStatusForUpdate:
      appendStringInfoString(buf, $("(forupd) "));
      break;
    case MultiXactStatusNoKeyUpdate:
      appendStringInfoString(buf, $("(nokeyupd) "));
      break;
    case MultiXactStatusUpdate:
      appendStringInfoString(buf, $("(upd) "));
      break;
    default:
      appendStringInfoString(buf, $("(unk) "));
      break;
  }
}

export function multixact_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === XLOG_MULTIXACT_ZERO_OFF_PAGE || info === XLOG_MULTIXACT_ZERO_MEM_PAGE) {
    const pageno = scalarBox("i64", 0n);
    pageno[0] = peek(rec, "i64");
    appendStringInfo(buf, "%ld", pageno[0]);
  } else if (info === XLOG_MULTIXACT_CREATE_ID) {
    const xlrec: xl_multixact_create = xl_multixact_create.of(rec);
    let i: number = 0;
    appendStringInfo(buf, "%u offset %lu nmembers %d: ", xlrec.mid, xlrec.moff, xlrec.nmembers);
    for (i = 0; i < xlrec.nmembers; i++) {
      out_member(buf, MultiXactMember.at(xlrec.members, i));
    }
  } else if (info === XLOG_MULTIXACT_TRUNCATE_ID) {
    const xlrec: xl_multixact_truncate = xl_multixact_truncate.of(rec);
    appendStringInfo(buf, "oldestMulti %u, oldestOffset %lu", xlrec.oldestMulti, xlrec.oldestOffset);
  }
}

export function multixact_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_MULTIXACT_ZERO_OFF_PAGE:
      id = $("ZERO_OFF_PAGE");
      break;
    case XLOG_MULTIXACT_ZERO_MEM_PAGE:
      id = $("ZERO_MEM_PAGE");
      break;
    case XLOG_MULTIXACT_CREATE_ID:
      id = $("CREATE_ID");
      break;
    case XLOG_MULTIXACT_TRUNCATE_ID:
      id = $("TRUNCATE_ID");
      break;
  }
  return id;
}
