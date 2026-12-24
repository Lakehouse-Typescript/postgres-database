// spgdesc.c
//   rmgr descriptor routines for access/spgist/spgxlog.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/spgdesc.c
import { appendStringInfo, appendStringInfoString } from '../../../common/stringinfo.ts';
import { XLOG_SPGIST_ADD_LEAF, XLOG_SPGIST_ADD_NODE, XLOG_SPGIST_MOVE_LEAFS, XLOG_SPGIST_PICKSPLIT, XLOG_SPGIST_SPLIT_TUPLE, XLOG_SPGIST_VACUUM_LEAF, XLOG_SPGIST_VACUUM_REDIRECT, XLOG_SPGIST_VACUUM_ROOT, spgxlogAddLeaf, spgxlogAddNode, spgxlogMoveLeafs, spgxlogPickSplit, spgxlogSplitTuple, spgxlogVacuumLeaf, spgxlogVacuumRedirect, spgxlogVacuumRoot } from '../../../include/access/spgxlog.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { $, Ptr } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function spg_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  switch (info) {
    case XLOG_SPGIST_ADD_LEAF:
      {
        const xlrec: spgxlogAddLeaf = spgxlogAddLeaf.of(rec);
        appendStringInfo(buf, "off: %u, headoff: %u, parentoff: %u, nodeI: %u", xlrec.offnumLeaf, xlrec.offnumHeadLeaf, xlrec.offnumParent, xlrec.nodeI);
        if (xlrec.newPage) {
          appendStringInfoString(buf, $(" (newpage)"));
        }
        if (xlrec.storesNulls) {
          appendStringInfoString(buf, $(" (nulls)"));
        }
      }
      break;
    case XLOG_SPGIST_MOVE_LEAFS:
      {
        const xlrec: spgxlogMoveLeafs = spgxlogMoveLeafs.of(rec);
        appendStringInfo(buf, "nmoves: %u, parentoff: %u, nodeI: %u", xlrec.nMoves, xlrec.offnumParent, xlrec.nodeI);
        if (xlrec.newPage) {
          appendStringInfoString(buf, $(" (newpage)"));
        }
        if (xlrec.replaceDead) {
          appendStringInfoString(buf, $(" (replacedead)"));
        }
        if (xlrec.storesNulls) {
          appendStringInfoString(buf, $(" (nulls)"));
        }
      }
      break;
    case XLOG_SPGIST_ADD_NODE:
      {
        const xlrec: spgxlogAddNode = spgxlogAddNode.of(rec);
        appendStringInfo(buf, "off: %u, newoff: %u, parentBlk: %d, parentoff: %u, nodeI: %u", xlrec.offnum, xlrec.offnumNew, xlrec.parentBlk, xlrec.offnumParent, xlrec.nodeI);
        if (xlrec.newPage) {
          appendStringInfoString(buf, $(" (newpage)"));
        }
      }
      break;
    case XLOG_SPGIST_SPLIT_TUPLE:
      {
        const xlrec: spgxlogSplitTuple = spgxlogSplitTuple.of(rec);
        appendStringInfo(buf, "prefixoff: %u, postfixoff: %u", xlrec.offnumPrefix, xlrec.offnumPostfix);
        if (xlrec.newPage) {
          appendStringInfoString(buf, $(" (newpage)"));
        }
        if (xlrec.postfixBlkSame) {
          appendStringInfoString(buf, $(" (same)"));
        }
      }
      break;
    case XLOG_SPGIST_PICKSPLIT:
      {
        const xlrec: spgxlogPickSplit = spgxlogPickSplit.of(rec);
        appendStringInfo(buf, "ndelete: %u, ninsert: %u, inneroff: %u, parentoff: %u, nodeI: %u", xlrec.nDelete, xlrec.nInsert, xlrec.offnumInner, xlrec.offnumParent, xlrec.nodeI);
        if (xlrec.innerIsParent) {
          appendStringInfoString(buf, $(" (innerIsParent)"));
        }
        if (xlrec.storesNulls) {
          appendStringInfoString(buf, $(" (nulls)"));
        }
        if (xlrec.isRootSplit) {
          appendStringInfoString(buf, $(" (isRootSplit)"));
        }
      }
      break;
    case XLOG_SPGIST_VACUUM_LEAF:
      {
        const xlrec: spgxlogVacuumLeaf = spgxlogVacuumLeaf.of(rec);
        appendStringInfo(buf, "ndead: %u, nplaceholder: %u, nmove: %u, nchain: %u", xlrec.nDead, xlrec.nPlaceholder, xlrec.nMove, xlrec.nChain);
      }
      break;
    case XLOG_SPGIST_VACUUM_ROOT:
      {
        const xlrec: spgxlogVacuumRoot = spgxlogVacuumRoot.of(rec);
        appendStringInfo(buf, "ndelete: %u", xlrec.nDelete);
      }
      break;
    case XLOG_SPGIST_VACUUM_REDIRECT:
      {
        const xlrec: spgxlogVacuumRedirect = spgxlogVacuumRedirect.of(rec);
        appendStringInfo(buf, "ntoplaceholder: %u, firstplaceholder: %u, snapshotConflictHorizon: %u, isCatalogRel: %c", xlrec.nToPlaceholder, xlrec.firstPlaceholder, xlrec.snapshotConflictHorizon, xlrec.isCatalogRel ? 84 /* 'T' */ : 70 /* 'F' */);
      }
      break;
  }
}

export function spg_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_SPGIST_ADD_LEAF:
      id = $("ADD_LEAF");
      break;
    case XLOG_SPGIST_MOVE_LEAFS:
      id = $("MOVE_LEAFS");
      break;
    case XLOG_SPGIST_ADD_NODE:
      id = $("ADD_NODE");
      break;
    case XLOG_SPGIST_SPLIT_TUPLE:
      id = $("SPLIT_TUPLE");
      break;
    case XLOG_SPGIST_PICKSPLIT:
      id = $("PICKSPLIT");
      break;
    case XLOG_SPGIST_VACUUM_LEAF:
      id = $("VACUUM_LEAF");
      break;
    case XLOG_SPGIST_VACUUM_ROOT:
      id = $("VACUUM_ROOT");
      break;
    case XLOG_SPGIST_VACUUM_REDIRECT:
      id = $("VACUUM_REDIRECT");
      break;
  }
  return id;
}
