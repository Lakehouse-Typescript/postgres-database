// hashdesc.c
//   rmgr descriptor routines for access/hash/hash.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/hashdesc.c
import { appendStringInfo } from '../../../common/stringinfo.ts';
import { XLH_SPLIT_META_UPDATE_MASKS, XLH_SPLIT_META_UPDATE_SPLITPOINT, XLOG_HASH_ADD_OVFL_PAGE, XLOG_HASH_DELETE, XLOG_HASH_INIT_BITMAP_PAGE, XLOG_HASH_INIT_META_PAGE, XLOG_HASH_INSERT, XLOG_HASH_MOVE_PAGE_CONTENTS, XLOG_HASH_SPLIT_ALLOCATE_PAGE, XLOG_HASH_SPLIT_CLEANUP, XLOG_HASH_SPLIT_COMPLETE, XLOG_HASH_SPLIT_PAGE, XLOG_HASH_SQUEEZE_PAGE, XLOG_HASH_UPDATE_META_PAGE, XLOG_HASH_VACUUM_ONE_PAGE, xl_hash_add_ovfl_page, xl_hash_delete, xl_hash_init_bitmap_page, xl_hash_init_meta_page, xl_hash_insert, xl_hash_move_page_contents, xl_hash_split_allocate_page, xl_hash_split_complete, xl_hash_squeeze_page, xl_hash_update_meta_page, xl_hash_vacuum_one_page } from '../../../include/access/hash_xlog.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { $, Ptr } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

export function hash_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  switch (info) {
    case XLOG_HASH_INIT_META_PAGE:
      {
        const xlrec: xl_hash_init_meta_page = xl_hash_init_meta_page.of(rec);
        appendStringInfo(buf, "num_tuples %g, procid %u, fillfactor %d", xlrec.num_tuples, xlrec.procid, xlrec.ffactor);
        break;
      }
    case XLOG_HASH_INIT_BITMAP_PAGE:
      {
        const xlrec: xl_hash_init_bitmap_page = xl_hash_init_bitmap_page.of(rec);
        appendStringInfo(buf, "bmsize %d", xlrec.bmsize);
        break;
      }
    case XLOG_HASH_INSERT:
      {
        const xlrec: xl_hash_insert = xl_hash_insert.of(rec);
        appendStringInfo(buf, "off %u", xlrec.offnum);
        break;
      }
    case XLOG_HASH_ADD_OVFL_PAGE:
      {
        const xlrec: xl_hash_add_ovfl_page = xl_hash_add_ovfl_page.of(rec);
        appendStringInfo(buf, "bmsize %d, bmpage_found %c", xlrec.bmsize, xlrec.bmpage_found ? 84 /* 'T' */ : 70 /* 'F' */);
        break;
      }
    case XLOG_HASH_SPLIT_ALLOCATE_PAGE:
      {
        const xlrec: xl_hash_split_allocate_page = xl_hash_split_allocate_page.of(rec);
        appendStringInfo(buf, "new_bucket %u, old_bucket_flag %u, new_bucket_flag %u, meta_page_masks_updated %c, issplitpoint_changed %c", xlrec.new_bucket, xlrec.old_bucket_flag, xlrec.new_bucket_flag, xlrec.flags & XLH_SPLIT_META_UPDATE_MASKS ? 84 /* 'T' */ : 70 /* 'F' */, xlrec.flags & XLH_SPLIT_META_UPDATE_SPLITPOINT ? 84 /* 'T' */ : 70 /* 'F' */);
        break;
      }
    case XLOG_HASH_SPLIT_COMPLETE:
      {
        const xlrec: xl_hash_split_complete = xl_hash_split_complete.of(rec);
        appendStringInfo(buf, "old_bucket_flag %u, new_bucket_flag %u", xlrec.old_bucket_flag, xlrec.new_bucket_flag);
        break;
      }
    case XLOG_HASH_MOVE_PAGE_CONTENTS:
      {
        const xlrec: xl_hash_move_page_contents = xl_hash_move_page_contents.of(rec);
        appendStringInfo(buf, "ntups %d, is_primary %c", xlrec.ntups, xlrec.is_prim_bucket_same_wrt ? 84 /* 'T' */ : 70 /* 'F' */);
        break;
      }
    case XLOG_HASH_SQUEEZE_PAGE:
      {
        const xlrec: xl_hash_squeeze_page = xl_hash_squeeze_page.of(rec);
        appendStringInfo(buf, "prevblkno %u, nextblkno %u, ntups %d, is_primary %c, is_previous %c", xlrec.prevblkno, xlrec.nextblkno, xlrec.ntups, xlrec.is_prim_bucket_same_wrt ? 84 /* 'T' */ : 70 /* 'F' */, xlrec.is_prev_bucket_same_wrt ? 84 /* 'T' */ : 70 /* 'F' */);
        break;
      }
    case XLOG_HASH_DELETE:
      {
        const xlrec: xl_hash_delete = xl_hash_delete.of(rec);
        appendStringInfo(buf, "clear_dead_marking %c, is_primary %c", xlrec.clear_dead_marking ? 84 /* 'T' */ : 70 /* 'F' */, xlrec.is_primary_bucket_page ? 84 /* 'T' */ : 70 /* 'F' */);
        break;
      }
    case XLOG_HASH_UPDATE_META_PAGE:
      {
        const xlrec: xl_hash_update_meta_page = xl_hash_update_meta_page.of(rec);
        appendStringInfo(buf, "ntuples %g", xlrec.ntuples);
        break;
      }
    case XLOG_HASH_VACUUM_ONE_PAGE:
      {
        const xlrec: xl_hash_vacuum_one_page = xl_hash_vacuum_one_page.of(rec);
        appendStringInfo(buf, "ntuples %d, snapshotConflictHorizon %u, isCatalogRel %c", xlrec.ntuples, xlrec.snapshotConflictHorizon, xlrec.isCatalogRel ? 84 /* 'T' */ : 70 /* 'F' */);
        break;
      }
  }
}

export function hash_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_HASH_INIT_META_PAGE:
      id = $("INIT_META_PAGE");
      break;
    case XLOG_HASH_INIT_BITMAP_PAGE:
      id = $("INIT_BITMAP_PAGE");
      break;
    case XLOG_HASH_INSERT:
      id = $("INSERT");
      break;
    case XLOG_HASH_ADD_OVFL_PAGE:
      id = $("ADD_OVFL_PAGE");
      break;
    case XLOG_HASH_SPLIT_ALLOCATE_PAGE:
      id = $("SPLIT_ALLOCATE_PAGE");
      break;
    case XLOG_HASH_SPLIT_PAGE:
      id = $("SPLIT_PAGE");
      break;
    case XLOG_HASH_SPLIT_COMPLETE:
      id = $("SPLIT_COMPLETE");
      break;
    case XLOG_HASH_MOVE_PAGE_CONTENTS:
      id = $("MOVE_PAGE_CONTENTS");
      break;
    case XLOG_HASH_SQUEEZE_PAGE:
      id = $("SQUEEZE_PAGE");
      break;
    case XLOG_HASH_DELETE:
      id = $("DELETE");
      break;
    case XLOG_HASH_SPLIT_CLEANUP:
      id = $("SPLIT_CLEANUP");
      break;
    case XLOG_HASH_UPDATE_META_PAGE:
      id = $("UPDATE_META_PAGE");
      break;
    case XLOG_HASH_VACUUM_ONE_PAGE:
      id = $("VACUUM_ONE_PAGE");
  }
  return id;
}
