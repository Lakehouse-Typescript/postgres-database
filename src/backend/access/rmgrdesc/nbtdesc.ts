// nbtdesc.c
//   rmgr descriptor routines for access/nbtree/nbtxlog.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/nbtdesc.c
import { array_desc, offset_elem_desc } from './rmgrdesc_utils.ts';
import { XLogRecGetBlockData } from '../transam/xlogreader.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString } from '../../../common/stringinfo.ts';
import { SizeOfBtreeUpdate, XLOG_BTREE_DEDUP, XLOG_BTREE_DELETE, XLOG_BTREE_INSERT_LEAF, XLOG_BTREE_INSERT_META, XLOG_BTREE_INSERT_POST, XLOG_BTREE_INSERT_UPPER, XLOG_BTREE_MARK_PAGE_HALFDEAD, XLOG_BTREE_META_CLEANUP, XLOG_BTREE_NEWROOT, XLOG_BTREE_REUSE_PAGE, XLOG_BTREE_SPLIT_L, XLOG_BTREE_SPLIT_R, XLOG_BTREE_UNLINK_PAGE, XLOG_BTREE_UNLINK_PAGE_META, XLOG_BTREE_VACUUM, xl_btree_dedup, xl_btree_delete, xl_btree_insert, xl_btree_mark_page_halfdead, xl_btree_metadata, xl_btree_newroot, xl_btree_reuse_page, xl_btree_split, xl_btree_unlink_page, xl_btree_update, xl_btree_vacuum } from '../../../include/access/nbtxlog.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { $, Arr, Ptr, arrAt, bytesOf, subArr, typed } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

export function btree_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  switch (info) {
    case XLOG_BTREE_INSERT_LEAF:
    case XLOG_BTREE_INSERT_UPPER:
    case XLOG_BTREE_INSERT_META:
    case XLOG_BTREE_INSERT_POST:
      {
        const xlrec: xl_btree_insert = xl_btree_insert.of(rec);
        appendStringInfo(buf, "off: %u", xlrec.offnum);
        break;
      }
    case XLOG_BTREE_SPLIT_L:
    case XLOG_BTREE_SPLIT_R:
      {
        const xlrec: xl_btree_split = xl_btree_split.of(rec);
        appendStringInfo(buf, "level: %u, firstrightoff: %d, newitemoff: %d, postingoff: %d", xlrec.level, xlrec.firstrightoff, xlrec.newitemoff, xlrec.postingoff);
        break;
      }
    case XLOG_BTREE_DEDUP:
      {
        const xlrec: xl_btree_dedup = xl_btree_dedup.of(rec);
        appendStringInfo(buf, "nintervals: %u", xlrec.nintervals);
        break;
      }
    case XLOG_BTREE_VACUUM:
      {
        const xlrec: xl_btree_vacuum = xl_btree_vacuum.of(rec);
        appendStringInfo(buf, "ndeleted: %u, nupdated: %u", xlrec.ndeleted, xlrec.nupdated);
        if (record.record.blocks[0].has_data) {
          delvacuum_desc(buf, XLogRecGetBlockData(record, 0, null), xlrec.ndeleted, xlrec.nupdated);
        }
        break;
      }
    case XLOG_BTREE_DELETE:
      {
        const xlrec: xl_btree_delete = xl_btree_delete.of(rec);
        appendStringInfo(buf, "snapshotConflictHorizon: %u, ndeleted: %u, nupdated: %u, isCatalogRel: %c", xlrec.snapshotConflictHorizon, xlrec.ndeleted, xlrec.nupdated, xlrec.isCatalogRel ? 84 /* 'T' */ : 70 /* 'F' */);
        if (record.record.blocks[0].has_data) {
          delvacuum_desc(buf, XLogRecGetBlockData(record, 0, null), xlrec.ndeleted, xlrec.nupdated);
        }
        break;
      }
    case XLOG_BTREE_MARK_PAGE_HALFDEAD:
      {
        const xlrec: xl_btree_mark_page_halfdead = xl_btree_mark_page_halfdead.of(rec);
        appendStringInfo(buf, "topparent: %u, leaf: %u, left: %u, right: %u", xlrec.topparent, xlrec.leafblk, xlrec.leftblk, xlrec.rightblk);
        break;
      }
    case XLOG_BTREE_UNLINK_PAGE_META:
    case XLOG_BTREE_UNLINK_PAGE:
      {
        const xlrec: xl_btree_unlink_page = xl_btree_unlink_page.of(rec);
        appendStringInfo(buf, "left: %u, right: %u, level: %u, safexid: %u:%u, ", xlrec.leftsib, xlrec.rightsib, xlrec.level, Number(BigInt.asUintN(32, xlrec.$m.getU64(xlrec.$o + 16 /* safexid.value */) >> 32n)), Number(BigInt.asUintN(32, xlrec.$m.getU64(xlrec.$o + 16 /* safexid.value */))));
        appendStringInfo(buf, "leafleft: %u, leafright: %u, leaftopparent: %u", xlrec.leafleftsib, xlrec.leafrightsib, xlrec.leaftopparent);
        break;
      }
    case XLOG_BTREE_NEWROOT:
      {
        const xlrec: xl_btree_newroot = xl_btree_newroot.of(rec);
        appendStringInfo(buf, "level: %u", xlrec.level);
        break;
      }
    case XLOG_BTREE_REUSE_PAGE:
      {
        const xlrec: xl_btree_reuse_page = xl_btree_reuse_page.of(rec);
        appendStringInfo(buf, "rel: %u/%u/%u, snapshotConflictHorizon: %u:%u, isCatalogRel: %c", xlrec.$m.getU32(xlrec.$o /* locator.spcOid */), xlrec.$m.getU32(xlrec.$o + 4 /* locator.dbOid */), xlrec.$m.getU32(xlrec.$o + 8 /* locator.relNumber */), Number(BigInt.asUintN(32, xlrec.$m.getU64(xlrec.$o + 16 /* snapshotConflictHorizon.value */) >> 32n)), Number(BigInt.asUintN(32, xlrec.$m.getU64(xlrec.$o + 16 /* snapshotConflictHorizon.value */))), xlrec.isCatalogRel ? 84 /* 'T' */ : 70 /* 'F' */);
        break;
      }
    case XLOG_BTREE_META_CLEANUP:
      {
        let xlrec: xl_btree_metadata = null;
        xlrec = xl_btree_metadata.of(XLogRecGetBlockData(record, 0, null));
        appendStringInfo(buf, "last_cleanup_num_delpages: %u", xlrec.last_cleanup_num_delpages);
        break;
      }
  }
}

export function btree_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_BTREE_INSERT_LEAF:
      id = $("INSERT_LEAF");
      break;
    case XLOG_BTREE_INSERT_UPPER:
      id = $("INSERT_UPPER");
      break;
    case XLOG_BTREE_INSERT_META:
      id = $("INSERT_META");
      break;
    case XLOG_BTREE_SPLIT_L:
      id = $("SPLIT_L");
      break;
    case XLOG_BTREE_SPLIT_R:
      id = $("SPLIT_R");
      break;
    case XLOG_BTREE_INSERT_POST:
      id = $("INSERT_POST");
      break;
    case XLOG_BTREE_DEDUP:
      id = $("DEDUP");
      break;
    case XLOG_BTREE_VACUUM:
      id = $("VACUUM");
      break;
    case XLOG_BTREE_DELETE:
      id = $("DELETE");
      break;
    case XLOG_BTREE_MARK_PAGE_HALFDEAD:
      id = $("MARK_PAGE_HALFDEAD");
      break;
    case XLOG_BTREE_UNLINK_PAGE:
      id = $("UNLINK_PAGE");
      break;
    case XLOG_BTREE_UNLINK_PAGE_META:
      id = $("UNLINK_PAGE_META");
      break;
    case XLOG_BTREE_NEWROOT:
      id = $("NEWROOT");
      break;
    case XLOG_BTREE_REUSE_PAGE:
      id = $("REUSE_PAGE");
      break;
    case XLOG_BTREE_META_CLEANUP:
      id = $("META_CLEANUP");
      break;
  }
  return id;
}

export function delvacuum_desc(buf: StringInfoData, block_data: Ptr, ndeleted: number, nupdated: number): void {
  let deletedoffsets: Arr<OffsetNumber> = null;
  let updatedoffsets: Arr<OffsetNumber> = null;
  let updates: xl_btree_update = null;
  // Output deleted page offset number array
  appendStringInfoString(buf, $(", deleted:"));
  deletedoffsets = arrAt(block_data, "u16");
  array_desc(buf, typed(deletedoffsets, "u16"), 2, ndeleted, offset_elem_desc, null);
  // Output updates as an array of "update objects", where each element
  // contains a page offset number from updated array.  (This is not the
  // most literal representation of the underlying physical data structure
  // that we could use.  Readability seems more important here.)
  appendStringInfoString(buf, $(", updated: ["));
  updatedoffsets = arrAt(block_data.$add(ndeleted * 2), "u16");
  updates = xl_btree_update.of(bytesOf(updatedoffsets, "u16").$add(nupdated * 2));
  for (let i: number = 0; i < nupdated; i++) {
    const off: OffsetNumber = updatedoffsets[i];
    // "ptid" is the symbol name used when building each xl_btree_update's
    // array of offsets into a posting list tuple's ItemPointerData array.
    // xl_btree_update describes a subset of the existing TIDs to delete.
    appendStringInfo(buf, "{ off: %u, nptids: %u, ptids: [", off, updates.ndeletedtids);
    for (let p: number = 0; p < updates.ndeletedtids; p++) {
      let ptid$: Arr<number> = null, ptid = 0;
      ptid$ = arrAt(updates.$add(SizeOfBtreeUpdate), "u16"), ptid = p;
      appendStringInfo(buf, "%u", ptid$[ptid]);
      if (p < updates.ndeletedtids - 1) {
        appendStringInfoString(buf, $(", "));
      }
    }
    appendStringInfoString(buf, $("] }"));
    if (i < nupdated - 1) {
      appendStringInfoString(buf, $(", "));
    }
    updates = xl_btree_update.from(updates, SizeOfBtreeUpdate + (updates.ndeletedtids * 2));
  }
  appendStringInfoChar(buf, 93 /* ']' */);
}
