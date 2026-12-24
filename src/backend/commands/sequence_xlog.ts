// sequence.c
//   RMGR WAL routines for sequences.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/sequence_xlog.c
import { mask_page_lsn_and_checksum, mask_unused_space } from '../access/common/bufmask.ts';
import { XLogFlushBufferForRedoIfInit, XLogInitBufferForRedo } from '../access/transam/xlogutils.ts';
import { MarkBufferDirty, UnlockReleaseBuffer } from '../storage/buffer/bufmgr.ts';
import { PageAddItemExtended, PageInit } from '../storage/page/bufpage.ts';
import { XLR_INFO_MASK } from '../../include/access/xlogrecord.ts';
import { SEQ_MAGIC, XLOG_SEQ_LOG, sequence_magic, xl_seq_rec } from '../../include/commands/sequence_xlog.ts';
import { BufferGetPage, BufferGetPageSize } from '../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../include/storage/bufpage.ts';
import { PageSetLSN, PageValidateSpecialPointer } from '../../include/storage/bufpage.inline.ts';
import { InvalidOffsetNumber } from '../../include/storage/off.ts';
import { Ptr, memcpy, sizeof } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../include/access/xlogreader.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { Buffer } from '../../include/storage/buf.ts';

/** For error reports. */
const $c = 'sequence_xlog.c';

export function seq_redo(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let localpage: Ptr = null;
  let item: Ptr = null;
  let itemsz: number = 0;
  const xlrec: xl_seq_rec = xl_seq_rec.of(record.record.main_data);
  let sm: sequence_magic = null;
  if (info !== XLOG_SEQ_LOG) {
    throw elog(24, $c, 36, 'seq_redo')("seq_redo: unknown op code %u", info);
  }
  buffer = XLogInitBufferForRedo(record, 0);
  page = BufferGetPage(buffer);
  // We always reinit the page.  However, since this WAL record type is also
  // used for updating sequences, it's possible that a hot-standby backend
  // is examining the page concurrently; so we mustn't transiently trash the
  // buffer.  The solution is to build the correct new page contents in
  // local workspace and then memcpy into the buffer.  Then only bytes that
  // are supposed to change will change, even transiently. We must palloc
  // the local page for alignment reasons.
  localpage = palloc(BufferGetPageSize(buffer));
  PageInit(localpage, BufferGetPageSize(buffer), sequence_magic.$size);
  sm = sequence_magic.of((PageValidateSpecialPointer(localpage), localpage.$add(PageHeaderData.of(localpage).pd_special)));
  sm.magic = SEQ_MAGIC;
  item = xlrec.$add(sizeof(xl_seq_rec));
  itemsz = record.record.main_data_len - sizeof(xl_seq_rec);
  if (PageAddItemExtended(localpage, item, itemsz, 1, 0) === InvalidOffsetNumber) {
    throw elog(24, $c, 60, 'seq_redo')("seq_redo: failed to add item to page");
  }
  PageSetLSN(localpage, lsn);
  memcpy(page, localpage, BufferGetPageSize(buffer));
  MarkBufferDirty(buffer);
  XLogFlushBufferForRedoIfInit(record, 0, buffer);
  UnlockReleaseBuffer(buffer);
  pfree(localpage);
}

/** Mask a Sequence page before performing consistency checks on it. */
export function seq_mask(page: Ptr, blkno: BlockNumber): void {
  mask_page_lsn_and_checksum(page);
  mask_unused_space(page);
}
