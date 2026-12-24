// gistdesc.c
//   rmgr descriptor routines for access/gist/gistxlog.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/gistdesc.c
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { XLOG_GIST_DELETE, XLOG_GIST_PAGE_DELETE, XLOG_GIST_PAGE_REUSE, XLOG_GIST_PAGE_SPLIT, XLOG_GIST_PAGE_UPDATE, gistxlogDelete, gistxlogPageDelete, gistxlogPageReuse, gistxlogPageSplit, gistxlogPageUpdate } from '../../../include/access/gistxlog.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { $, Ptr } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function out_gistxlogPageUpdate(buf: StringInfoData, xlrec: gistxlogPageUpdate): void {

}

export function out_gistxlogPageReuse(buf: StringInfoData, xlrec: gistxlogPageReuse): void {
  appendStringInfo(buf, "rel %u/%u/%u; blk %u; snapshotConflictHorizon %u:%u, isCatalogRel %c", xlrec.$m.getU32(xlrec.$o /* locator.spcOid */), xlrec.$m.getU32(xlrec.$o + 4 /* locator.dbOid */), xlrec.$m.getU32(xlrec.$o + 8 /* locator.relNumber */), xlrec.block, Number(BigInt.asUintN(32, xlrec.$m.getU64(xlrec.$o + 16 /* snapshotConflictHorizon.value */) >> 32n)), Number(BigInt.asUintN(32, xlrec.$m.getU64(xlrec.$o + 16 /* snapshotConflictHorizon.value */))), xlrec.isCatalogRel ? 84 /* 'T' */ : 70 /* 'F' */);
}

export function out_gistxlogDelete(buf: StringInfoData, xlrec: gistxlogDelete): void {
  appendStringInfo(buf, "delete: snapshotConflictHorizon %u, nitems: %u, isCatalogRel %c", xlrec.snapshotConflictHorizon, xlrec.ntodelete, xlrec.isCatalogRel ? 84 /* 'T' */ : 70 /* 'F' */);
}

export function out_gistxlogPageSplit(buf: StringInfoData, xlrec: gistxlogPageSplit): void {
  appendStringInfo(buf, "page_split: splits to %d pages", xlrec.npage);
}

export function out_gistxlogPageDelete(buf: StringInfoData, xlrec: gistxlogPageDelete): void {
  appendStringInfo(buf, "deleteXid %u:%u; downlink %u", Number(BigInt.asUintN(32, xlrec.$m.getU64(xlrec.$o /* deleteXid.value */) >> 32n)), Number(BigInt.asUintN(32, xlrec.$m.getU64(xlrec.$o /* deleteXid.value */))), xlrec.downlinkOffset);
}

export function gist_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  switch (info) {
    case XLOG_GIST_PAGE_UPDATE:
      out_gistxlogPageUpdate(buf, gistxlogPageUpdate.of(rec));
      break;
    case XLOG_GIST_PAGE_REUSE:
      out_gistxlogPageReuse(buf, gistxlogPageReuse.of(rec));
      break;
    case XLOG_GIST_DELETE:
      out_gistxlogDelete(buf, gistxlogDelete.of(rec));
      break;
    case XLOG_GIST_PAGE_SPLIT:
      out_gistxlogPageSplit(buf, gistxlogPageSplit.of(rec));
      break;
    case XLOG_GIST_PAGE_DELETE:
      out_gistxlogPageDelete(buf, gistxlogPageDelete.of(rec));
      break;
  }
}

export function gist_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_GIST_PAGE_UPDATE:
      id = $("PAGE_UPDATE");
      break;
    case XLOG_GIST_DELETE:
      id = $("DELETE");
      break;
    case XLOG_GIST_PAGE_REUSE:
      id = $("PAGE_REUSE");
      break;
    case XLOG_GIST_PAGE_SPLIT:
      id = $("PAGE_SPLIT");
      break;
    case XLOG_GIST_PAGE_DELETE:
      id = $("PAGE_DELETE");
      break;
  }
  return id;
}
