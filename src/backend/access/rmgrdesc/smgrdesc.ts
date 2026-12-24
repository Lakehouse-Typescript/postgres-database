// smgrdesc.c
//   rmgr descriptor routines for catalog/storage.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/smgrdesc.c
import { GetRelationPath } from '../../../common/relpath.ts';
import { appendStringInfo, appendStringInfoString } from '../../../common/stringinfo.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { XLOG_SMGR_CREATE, XLOG_SMGR_TRUNCATE, xl_smgr_create, xl_smgr_truncate } from '../../../include/catalog/storage_xlog.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { $, Ptr } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function smgr_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === XLOG_SMGR_CREATE) {
    const xlrec: xl_smgr_create = xl_smgr_create.of(rec);
    appendStringInfoString(buf, GetRelationPath(xlrec.$m.getU32(xlrec.$o + 4 /* rlocator.dbOid */), xlrec.$m.getU32(xlrec.$o /* rlocator.spcOid */), xlrec.$m.getU32(xlrec.$o + 8 /* rlocator.relNumber */), -1, xlrec.forkNum).str);
  } else if (info === XLOG_SMGR_TRUNCATE) {
    const xlrec: xl_smgr_truncate = xl_smgr_truncate.of(rec);
    appendStringInfo(buf, "%s to %u blocks flags %d", GetRelationPath(xlrec.$m.getU32(xlrec.$o + 8 /* rlocator.dbOid */), xlrec.$m.getU32(xlrec.$o + 4 /* rlocator.spcOid */), xlrec.$m.getU32(xlrec.$o + 12 /* rlocator.relNumber */), -1, MAIN_FORKNUM).str, xlrec.blkno, xlrec.flags);
  }
}

export function smgr_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_SMGR_CREATE:
      id = $("CREATE");
      break;
    case XLOG_SMGR_TRUNCATE:
      id = $("TRUNCATE");
      break;
  }
  return id;
}
