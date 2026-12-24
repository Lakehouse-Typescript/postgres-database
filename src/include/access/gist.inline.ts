import { F_DELETED, GISTDeletedPageContents, GISTPageOpaqueData } from './gist.ts';
import { FirstNormalTransactionId, FullTransactionId } from './transam.ts';
import { FullTransactionIdFromEpochAndXid } from './transam.inline.ts';
import { PageHeaderData } from '../storage/bufpage.ts';
import { PageGetContents, PageValidateSpecialPointer } from '../storage/bufpage.inline.ts';
import { Ptr, setPlain, sizeof } from '../../runtime/c.ts';

export function GistPageSetDeleted(page: Ptr, deletexid: FullTransactionId): void {
  GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags |= F_DELETED;
  PageHeaderData.of(page).pd_lower = 32;
  setPlain(GISTDeletedPageContents.of(PageGetContents(page)), deletexid, 8);
}

export function GistPageGetDeleteXid(page: Ptr): FullTransactionId {
  if (PageHeaderData.of(page).pd_lower >= 32) {
    return setPlain(FullTransactionId.alloc(), GISTDeletedPageContents.of(PageGetContents(page)), 8);
  } else {
    return FullTransactionIdFromEpochAndXid(0, FirstNormalTransactionId);
  }
}
