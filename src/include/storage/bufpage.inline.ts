import { PD_ALL_VISIBLE, PD_HAS_FREE_LINES, PD_PAGE_FULL, PageHeaderData, PageXLogRecPtr, SizeOfPageHeaderData } from './bufpage.ts';
import { ItemIdData } from './itemid.ts';
import { Ptr, or64, shl64, shr64 } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { TransactionId } from '../c.ts';
import type { OffsetNumber } from './off.ts';

export function PageXLogRecPtrGet(val: PageXLogRecPtr): XLogRecPtr {
  const tmp = PageXLogRecPtr.alloc();
  tmp.lsn = val.lsn;
  return Number(BigInt.asUintN(64, tmp.lsn << 32n) | tmp.lsn >> 32n);
}

export function PageXLogRecPtrSet(ptr: PageXLogRecPtr, lsn: XLogRecPtr): void {
  ptr.lsn = BigInt(or64(shl64(lsn, 32), shr64(lsn, 32)));
}

/**
 * PageIsEmpty
 *   returns true iff no itemid has been allocated on the page
 */
export function PageIsEmpty(page: Ptr): boolean {
  return PageHeaderData.of(page).pd_lower <= SizeOfPageHeaderData;
}

/**
 * PageIsNew
 *   returns true iff page has not been initialized (by PageInit)
 */
export function PageIsNew(page: Ptr): boolean {
  return PageHeaderData.of(page).pd_upper === 0;
}

/**
 * PageGetItemId
 *   Returns an item identifier of a page.
 */
export function PageGetItemId(page: Ptr, offsetNumber: OffsetNumber): ItemIdData {
  return ItemIdData.at(PageHeaderData.of(page).pd_linp, offsetNumber - 1);
}

/**
 * PageGetContents
 *   To be used in cases where the page does not contain line pointers.
 *
 * Note: prior to 8.3 this was not guaranteed to yield a MAXALIGN'd result.
 * Now it is.  Beware of old code that might think the offset to the contents
 * is just SizeOfPageHeaderData rather than MAXALIGN(SizeOfPageHeaderData).
 */
export function PageGetContents(page: Ptr): Ptr {
  return page.$add(24);
}

/**
 * PageGetPageSize
 *   Returns the page size of a page.
 *
 * this can only be called on a formatted page (unlike
 * BufferGetPageSize, which can be called on an unformatted page).
 * however, it can be called on a page that is not stored in a buffer.
 */
export function PageGetPageSize(page: Ptr): number {
  return PageHeaderData.of(page).pd_pagesize_version & 0xff00;
}

/**
 * PageGetPageLayoutVersion
 *   Returns the page layout version of a page.
 */
export function PageGetPageLayoutVersion(page: Ptr): number {
  return (PageHeaderData.of(page).pd_pagesize_version & 0xff) & 0xff;
}

/**
 * PageSetPageSizeAndVersion
 *   Sets the page size and page layout version number of a page.
 *
 * We could support setting these two values separately, but there's
 * no real need for it at the moment.
 */
export function PageSetPageSizeAndVersion(page: Ptr, size: number, version: number): void {
  PageHeaderData.of(page).pd_pagesize_version = or64(size, version) & 0xffff;
}

/**
 * PageGetSpecialSize
 *   Returns size of special space on a page.
 */
export function PageGetSpecialSize(page: Ptr): number {
  return PageGetPageSize(page) - PageHeaderData.of(page).pd_special & 0xffff;
}

/**
 * Using assertions, validate that the page special pointer is OK.
 *
 * This is intended to catch use of the pointer before page initialization.
 */
export function PageValidateSpecialPointer(page: Ptr): void {

}

/**
 * PageGetItem
 *   Retrieves an item on the given page.
 *
 * Note:
 *   This does not change the status of any of the resources passed.
 *   The semantics may change in the future.
 */
export function PageGetItem(page: Ptr, itemId: ItemIdData): any {
  return page.$add(itemId.lp_off | 0);
}

/**
 * PageGetMaxOffsetNumber
 *   Returns the maximum offset number used by the given page.
 *   Since offset numbers are 1-based, this is also the number
 *   of items on the page.
 *
 *   NOTE: if the page is not initialized (pd_lower == 0), we must
 *   return zero to ensure sane behavior.
 */
export function PageGetMaxOffsetNumber(page: Ptr): OffsetNumber {
  const pageheader: PageHeaderData = PageHeaderData.of(page);
  if (pageheader.pd_lower <= SizeOfPageHeaderData) {
    return 0;
  } else {
    return Math.trunc((pageheader.pd_lower - SizeOfPageHeaderData) / ItemIdData.$size) & 0xffff;
  }
}

/** Additional functions for access to page headers. */
export function PageGetLSN(page: Ptr): XLogRecPtr {
  // one load, so that it never sees half of a new value
  const v = page.$m.getU64(page.$o);
  return Number(BigInt.asUintN(32, v)) * 4294967296 + Number(v >> 32n);
}

export function PageSetLSN(page: Ptr, lsn: XLogRecPtr): void {
  const hi = Math.floor(lsn / 4294967296);
  page.$m.setU64(page.$o, BigInt((lsn - hi * 4294967296)) << 32n | BigInt(hi));
}

export function PageHasFreeLinePointers(page: Ptr): boolean {
  return (PageHeaderData.of(page).pd_flags & PD_HAS_FREE_LINES) !== 0;
}

export function PageSetHasFreeLinePointers(page: Ptr): void {
  PageHeaderData.of(page).pd_flags |= PD_HAS_FREE_LINES;
}

export function PageClearHasFreeLinePointers(page: Ptr): void {
  PageHeaderData.of(page).pd_flags &= ~PD_HAS_FREE_LINES;
}

export function PageIsFull(page: Ptr): boolean {
  return (PageHeaderData.of(page).pd_flags & PD_PAGE_FULL) !== 0;
}

export function PageSetFull(page: Ptr): void {
  PageHeaderData.of(page).pd_flags |= PD_PAGE_FULL;
}

export function PageClearFull(page: Ptr): void {
  PageHeaderData.of(page).pd_flags &= ~PD_PAGE_FULL;
}

export function PageIsAllVisible(page: Ptr): boolean {
  return (PageHeaderData.of(page).pd_flags & PD_ALL_VISIBLE) !== 0;
}

export function PageSetAllVisible(page: Ptr): void {
  PageHeaderData.of(page).pd_flags |= PD_ALL_VISIBLE;
}

export function PageClearAllVisible(page: Ptr): void {
  PageHeaderData.of(page).pd_flags &= ~PD_ALL_VISIBLE;
}

export function PageGetPruneXid(page: Ptr): TransactionId {
  return PageHeaderData.of(page).pd_prune_xid;
}
