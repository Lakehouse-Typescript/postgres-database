// brindesc.c
//   rmgr descriptor routines for BRIN indexes
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/brindesc.c
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { XLOG_BRIN_CREATE_INDEX, XLOG_BRIN_DESUMMARIZE, XLOG_BRIN_INIT_PAGE, XLOG_BRIN_INSERT, XLOG_BRIN_OPMASK, XLOG_BRIN_REVMAP_EXTEND, XLOG_BRIN_SAMEPAGE_UPDATE, XLOG_BRIN_UPDATE, xl_brin_createidx, xl_brin_desummarize, xl_brin_insert, xl_brin_revmap_extend, xl_brin_samepage_update, xl_brin_update } from '../../../include/access/brin_xlog.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { $, Ptr } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function brin_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  let info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  info &= XLOG_BRIN_OPMASK;
  if (info === XLOG_BRIN_CREATE_INDEX) {
    const xlrec: xl_brin_createidx = xl_brin_createidx.of(rec);
    appendStringInfo(buf, "v%d pagesPerRange %u", xlrec.version, xlrec.pagesPerRange);
  } else if (info === XLOG_BRIN_INSERT) {
    const xlrec: xl_brin_insert = xl_brin_insert.of(rec);
    appendStringInfo(buf, "heapBlk %u pagesPerRange %u offnum %u", xlrec.heapBlk, xlrec.pagesPerRange, xlrec.offnum);
  } else if (info === XLOG_BRIN_UPDATE) {
    const xlrec: xl_brin_update = xl_brin_update.of(rec);
    appendStringInfo(buf, "heapBlk %u pagesPerRange %u old offnum %u, new offnum %u", xlrec.$m.getU32(xlrec.$o + 4 /* insert.heapBlk */), xlrec.$m.getU32(xlrec.$o + 8 /* insert.pagesPerRange */), xlrec.oldOffnum, xlrec.$m.getU16(xlrec.$o + 12 /* insert.offnum */));
  } else if (info === XLOG_BRIN_SAMEPAGE_UPDATE) {
    const xlrec: xl_brin_samepage_update = xl_brin_samepage_update.of(rec);
    appendStringInfo(buf, "offnum %u", xlrec.offnum);
  } else if (info === XLOG_BRIN_REVMAP_EXTEND) {
    const xlrec: xl_brin_revmap_extend = xl_brin_revmap_extend.of(rec);
    appendStringInfo(buf, "targetBlk %u", xlrec.targetBlk);
  } else if (info === XLOG_BRIN_DESUMMARIZE) {
    const xlrec: xl_brin_desummarize = xl_brin_desummarize.of(rec);
    appendStringInfo(buf, "pagesPerRange %u, heapBlk %u, page offset %u", xlrec.pagesPerRange, xlrec.heapBlk, xlrec.regOffset);
  }
}

export function brin_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_BRIN_CREATE_INDEX:
      id = $("CREATE_INDEX");
      break;
    case XLOG_BRIN_INSERT:
      id = $("INSERT");
      break;
    case XLOG_BRIN_INSERT | XLOG_BRIN_INIT_PAGE:
      id = $("INSERT+INIT");
      break;
    case XLOG_BRIN_UPDATE:
      id = $("UPDATE");
      break;
    case XLOG_BRIN_UPDATE | XLOG_BRIN_INIT_PAGE:
      id = $("UPDATE+INIT");
      break;
    case XLOG_BRIN_SAMEPAGE_UPDATE:
      id = $("SAMEPAGE_UPDATE");
      break;
    case XLOG_BRIN_REVMAP_EXTEND:
      id = $("REVMAP_EXTEND");
      break;
    case XLOG_BRIN_DESUMMARIZE:
      id = $("DESUMMARIZE");
      break;
  }
  return id;
}
