// bufmask.c
//   Routines for buffer masking. Used to mask certain bits
//   in a page which can be different when the WAL is generated
//   and when the WAL is applied.
//
// Portions Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
// Contains common routines required for masking a page.
//
// IDENTIFICATION
//   src/backend/access/common/bufmask.c
import { MASK_MARKER } from '../../../include/access/bufmask.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { PageHeaderData, SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageClearAllVisible, PageClearFull, PageClearHasFreeLinePointers, PageGetItemId, PageGetMaxOffsetNumber, PageXLogRecPtrSet } from '../../../include/storage/bufpage.inline.ts';
import { LP_UNUSED } from '../../../include/storage/itemid.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { Ptr, fillAs, memset, refAt } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { ItemIdData } from '../../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/** For error reports. */
const $c = 'bufmask.c';

/**
 * mask_page_lsn_and_checksum
 *
 * In consistency checks, the LSN of the two pages compared will likely be
 * different because of concurrent operations when the WAL is generated and
 * the state of the page when WAL is applied. Also, mask out checksum as
 * masking anything else on page means checksum is not going to match as well.
 */
export function mask_page_lsn_and_checksum(page: Ptr): void {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  PageXLogRecPtrSet(phdr, 0);
  phdr.pd_checksum = MASK_MARKER;
}

/**
 * mask_page_hint_bits
 *
 * Mask hint bits in PageHeader. We want to ignore differences in hint bits,
 * since they can be set without emitting any WAL.
 */
export function mask_page_hint_bits(page: Ptr): void {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  // Ignore prune_xid (it's like a hint-bit)
  phdr.pd_prune_xid = MASK_MARKER;
  // Ignore PD_PAGE_FULL and PD_HAS_FREE_LINES flags, they are just hints.
  PageClearFull(page);
  PageClearHasFreeLinePointers(page);
  // PD_ALL_VISIBLE is masked during WAL consistency checking. XXX: It is
  // worth investigating if we could stop doing this.
  PageClearAllVisible(page);
}

/**
 * mask_unused_space
 *
 * Mask the unused space of a page between pd_lower and pd_upper.
 */
export function mask_unused_space(page: Ptr): void {
  const pd_lower: number = PageHeaderData.of(page).pd_lower;
  const pd_upper: number = PageHeaderData.of(page).pd_upper;
  const pd_special: number = PageHeaderData.of(page).pd_special;
  // Sanity check
  if (pd_lower > pd_upper || pd_special < pd_upper || pd_lower < SizeOfPageHeaderData || pd_special > BLCKSZ) {
    throw elog(21, $c, 80, 'mask_unused_space')("invalid page pd_lower %u pd_upper %u pd_special %u", pd_lower, pd_upper, pd_special);
  }
  memset(page.$add(pd_lower), MASK_MARKER, pd_upper - pd_lower);
}

/**
 * mask_lp_flags
 *
 * In some index AMs, line pointer flags can be modified on the primary
 * without emitting any WAL record.
 */
export function mask_lp_flags(page: Ptr): void {
  let offnum: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  maxoff = PageGetMaxOffsetNumber(page);
  for (offnum = FirstOffsetNumber; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
    const itemId: ItemIdData = PageGetItemId(page, offnum);
    if ((itemId.lp_flags | 0) !== 0) {
      itemId.lp_flags = LP_UNUSED;
    }
  }
}

/**
 * mask_page_content
 *
 * In some index AMs, the contents of deleted pages need to be almost
 * completely ignored.
 */
export function mask_page_content(page: Ptr): void {
  // Mask Page Content
  memset(page.$add(SizeOfPageHeaderData), MASK_MARKER, BLCKSZ - SizeOfPageHeaderData);
  // Mask pd_lower and pd_upper
  fillAs(refAt(PageHeaderData.of(page), 12, "u16"), "u16", MASK_MARKER, 2);
  fillAs(refAt(PageHeaderData.of(page), 14, "u16"), "u16", MASK_MARKER, 2);
}
