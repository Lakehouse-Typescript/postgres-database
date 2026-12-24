// gindesc.c
//   rmgr descriptor routines for access/transam/gin/ginxlog.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/gindesc.c
import { XLogRecGetBlockData } from '../transam/xlogreader.ts';
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { GinPostingList } from '../../../include/access/ginblock.ts';
import { GIN_INSERT_ISDATA, GIN_INSERT_ISLEAF, GIN_SEGMENT_ADDITEMS, GIN_SEGMENT_DELETE, GIN_SEGMENT_INSERT, GIN_SEGMENT_REPLACE, GIN_SPLIT_ROOT, XLOG_GIN_CREATE_PTREE, XLOG_GIN_DELETE_LISTPAGE, XLOG_GIN_DELETE_PAGE, XLOG_GIN_INSERT, XLOG_GIN_INSERT_LISTPAGE, XLOG_GIN_SPLIT, XLOG_GIN_UPDATE_META_PAGE, XLOG_GIN_VACUUM_DATA_LEAF_PAGE, XLOG_GIN_VACUUM_PAGE, ginxlogDeleteListPages, ginxlogInsert, ginxlogInsertDataInternal, ginxlogInsertEntry, ginxlogInsertListPage, ginxlogRecompressDataLeaf, ginxlogSplit, ginxlogUpdateMeta, ginxlogVacuumDataLeafPage } from '../../../include/access/ginxlog.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { BlockIdData, InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockIdGetBlockNumber } from '../../../include/storage/block.inline.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { $, Mem, Ptr, alignDown, memOf, offOf, peek, ptrTo, scalarBox, sizeof } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';

export function desc_recompress_leaf(buf: StringInfoData, insertData: ginxlogRecompressDataLeaf): void {
  let $tmp: Ptr;
  let i: number = 0;
  let walbuf$: Mem = memOf($tmp = insertData.$add(ginxlogRecompressDataLeaf.$size)), walbuf = offOf($tmp);
  appendStringInfo(buf, " %d segments:", insertData.nactions);
  for (i = 0; i < insertData.nactions; i++) {
    const a_segno: number = walbuf$.u8[walbuf++];
    const a_action: number = walbuf$.u8[walbuf++];
    const nitems = scalarBox("u16", 0);
    let newsegsize: number = 0;
    if (a_action === GIN_SEGMENT_INSERT || a_action === GIN_SEGMENT_REPLACE) {
      newsegsize = 8 /* bytes */ + alignDown(GinPostingList.of(ptrTo(walbuf$, walbuf)).nbytes + 1, 2) | 0;
      walbuf += alignDown(newsegsize + 1, 2);
    }
    if (a_action === GIN_SEGMENT_ADDITEMS) {
      nitems[0] = peek(ptrTo(walbuf$, walbuf), "u16");
      walbuf += 2;
      walbuf += nitems[0] * sizeof(ItemPointerData);
    }
    switch (a_action) {
      case GIN_SEGMENT_ADDITEMS:
        appendStringInfo(buf, " %d (add %d items)", a_segno, nitems[0]);
        break;
      case GIN_SEGMENT_DELETE:
        appendStringInfo(buf, " %d (delete)", a_segno);
        break;
      case GIN_SEGMENT_INSERT:
        appendStringInfo(buf, " %d (insert)", a_segno);
        break;
      case GIN_SEGMENT_REPLACE:
        appendStringInfo(buf, " %d (replace)", a_segno);
        break;
      default:
        appendStringInfo(buf, " %d unknown action %d ???", a_segno, a_action);
        // cannot decode unrecognized actions further
        return;
    }
  }
}

export function gin_desc(buf: StringInfoData, record: XLogReaderState): void {
  let $tmp: Ptr;
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  switch (info) {
    case XLOG_GIN_CREATE_PTREE:
      // no further information
      break;
    case XLOG_GIN_INSERT:
      {
        const xlrec: ginxlogInsert = ginxlogInsert.of(rec);
        appendStringInfo(buf, "isdata: %c isleaf: %c", xlrec.flags & GIN_INSERT_ISDATA ? 84 /* 'T' */ : 70 /* 'F' */, xlrec.flags & GIN_INSERT_ISLEAF ? 84 /* 'T' */ : 70 /* 'F' */);
        if ((xlrec.flags & GIN_INSERT_ISLEAF) === 0) {
          let payload$: Mem = memOf($tmp = rec.$add(ginxlogInsert.$size)), payload = offOf($tmp);
          let leftChildBlkno: BlockNumber = 0;
          let rightChildBlkno: BlockNumber = 0;
          leftChildBlkno = BlockIdGetBlockNumber(BlockIdData.of(ptrTo(payload$, payload)));
          payload += BlockIdData.$size;
          rightChildBlkno = BlockIdGetBlockNumber(BlockIdData.of(ptrTo(payload$, payload)));
          payload += 4;
          appendStringInfo(buf, " children: %u/%u", leftChildBlkno, rightChildBlkno);
        }
        if (!record.record.blocks[0].has_image) {
          const payload: Ptr = XLogRecGetBlockData(record, 0, null);
          if ((xlrec.flags & GIN_INSERT_ISDATA) === 0) {
            appendStringInfo(buf, " isdelete: %c", ginxlogInsertEntry.of(payload).isDelete ? 84 /* 'T' */ : 70 /* 'F' */);
          } else if (xlrec.flags & GIN_INSERT_ISLEAF) {
            desc_recompress_leaf(buf, ginxlogRecompressDataLeaf.of(payload));
          } else {
            const insertData: ginxlogInsertDataInternal = ginxlogInsertDataInternal.of(payload);
            appendStringInfo(buf, " pitem: %u-%u/%u", BlockIdGetBlockNumber(insertData.newitem), ItemPointerGetBlockNumber(insertData.newitem.key), ItemPointerGetOffsetNumber(insertData.newitem.key));
          }
        }
      }
      break;
    case XLOG_GIN_SPLIT:
      {
        const xlrec: ginxlogSplit = ginxlogSplit.of(rec);
        appendStringInfo(buf, "isrootsplit: %c", xlrec.flags & GIN_SPLIT_ROOT ? 84 /* 'T' */ : 70 /* 'F' */);
        appendStringInfo(buf, " isdata: %c isleaf: %c", xlrec.flags & GIN_INSERT_ISDATA ? 84 /* 'T' */ : 70 /* 'F' */, xlrec.flags & GIN_INSERT_ISLEAF ? 84 /* 'T' */ : 70 /* 'F' */);
        if (xlrec.leftChildBlkno !== InvalidBlockNumber) {
          appendStringInfo(buf, " children: %u/%u", xlrec.leftChildBlkno, xlrec.rightChildBlkno);
        }
      }
      break;
    case XLOG_GIN_VACUUM_PAGE:
      // no further information
      break;
    case XLOG_GIN_VACUUM_DATA_LEAF_PAGE:
      {
        if (!record.record.blocks[0].has_image) {
          const xlrec: ginxlogVacuumDataLeafPage = ginxlogVacuumDataLeafPage.of(XLogRecGetBlockData(record, 0, null));
          desc_recompress_leaf(buf, xlrec);
        }
      }
      break;
    case XLOG_GIN_DELETE_PAGE:
      // no further information
      break;
    case XLOG_GIN_UPDATE_META_PAGE:
      {
        const xlrec: ginxlogUpdateMeta = ginxlogUpdateMeta.of(rec);
        appendStringInfo(buf, "ntuples: %d", xlrec.ntuples);
        if (xlrec.prevTail !== InvalidBlockNumber) {
          appendStringInfo(buf, " prevTail: %u", xlrec.prevTail);
        }
        if (xlrec.newRightlink !== InvalidBlockNumber) {
          appendStringInfo(buf, " newRightlink: %u", xlrec.newRightlink);
        }
      }
      break;
    case XLOG_GIN_INSERT_LISTPAGE:
      {
        const xlrec: ginxlogInsertListPage = ginxlogInsertListPage.of(rec);
        appendStringInfo(buf, "ntuples: %d", xlrec.ntuples);
        if (xlrec.rightlink !== InvalidBlockNumber) {
          appendStringInfo(buf, " rightlink: %u", xlrec.rightlink);
        }
      }
      break;
    case XLOG_GIN_DELETE_LISTPAGE:
      appendStringInfo(buf, "ndeleted: %d", ginxlogDeleteListPages.of(rec).ndeleted);
      break;
  }
}

export function gin_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_GIN_CREATE_PTREE:
      id = $("CREATE_PTREE");
      break;
    case XLOG_GIN_INSERT:
      id = $("INSERT");
      break;
    case XLOG_GIN_SPLIT:
      id = $("SPLIT");
      break;
    case XLOG_GIN_VACUUM_PAGE:
      id = $("VACUUM_PAGE");
      break;
    case XLOG_GIN_VACUUM_DATA_LEAF_PAGE:
      id = $("VACUUM_DATA_LEAF_PAGE");
      break;
    case XLOG_GIN_DELETE_PAGE:
      id = $("DELETE_PAGE");
      break;
    case XLOG_GIN_UPDATE_META_PAGE:
      id = $("UPDATE_META_PAGE");
      break;
    case XLOG_GIN_INSERT_LISTPAGE:
      id = $("INSERT_LISTPAGE");
      break;
    case XLOG_GIN_DELETE_LISTPAGE:
      id = $("DELETE_LISTPAGE");
      break;
  }
  return id;
}
