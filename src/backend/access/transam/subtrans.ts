// subtrans.c
//   PostgreSQL subtransaction-log manager
//
// The pg_subtrans manager is a pg_xact-like manager that stores the parent
// transaction Id for each transaction.  It is a fundamental part of the
// nested transactions implementation.  A main transaction has a parent
// of InvalidTransactionId, and each subtransaction has its immediate parent.
// The tree can easily be walked from child to parent, but not in the
// opposite direction.
//
// This code is based on xact.c, but the robustness requirements
// are completely different from pg_xact, because we only need to remember
// pg_subtrans information for currently-open transactions.  Thus, there is
// no need to preserve data over a crash and restart.
//
// There are no XLOG interactions since we do not care about preserving
// data across crashes.  During database startup, we simply force the
// currently-active page of SUBTRANS to zeroes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/subtrans.c
import { SimpleLruAutotuneBuffers, SimpleLruReadPage, SimpleLruReadPage_ReadOnly, SimpleLruRequestWithOpts, SimpleLruTruncate, SimpleLruWriteAll, SimpleLruZeroAndWritePage, SimpleLruZeroPage, check_slru_buffers } from './slru.ts';
import { TransamVariables } from './varsup.ts';
import { LWLockAcquire, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { errdetail } from '../../utils/error/elog.ts';
import { subtransaction_buffers } from '../../utils/init/globals.ts';
import { SetConfigOption } from '../../utils/misc/guc.ts';
import { TransactionXmin } from '../../utils/time/snapmgr.ts';
import { SlruDesc, SlruOpts } from '../../../include/access/slru.ts';
import { SimpleLruGetBankLock } from '../../../include/access/slru.inline.ts';
import { FirstNormalTransactionId, FullTransactionId, InvalidTransactionId, MaxTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { LWTRANCHE_SUBTRANS_BUFFER, LWTRANCHE_SUBTRANS_SLRU, LW_EXCLUSIVE } from '../../../include/storage/lwlock.ts';
import { ShmemCallbacks } from '../../../include/storage/shmem.ts';
import { SYNC_HANDLER_NONE } from '../../../include/storage/sync.ts';
import { PGC_POSTMASTER, PGC_S_DYNAMIC_DEFAULT, PGC_S_OVERRIDE } from '../../../include/utils/guc.ts';
import { $, Arr, Ptr, arrAt, asArr, newBytes, samePtr, scalarBox, setPlain, struct, typed } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { LWLock } from '../../../include/storage/lwlock.ts';
import type { GucSource } from '../../../include/utils/guc.ts';

export const SUBTRANS_XACTS_PER_PAGE = 2048;

/** For error reports. */
const $c = 'subtrans.c';

// Defines for SubTrans page sizes.  A page is the same BLCKSZ as is used
// everywhere else in Postgres.
//
// Note: because TransactionIds are 32 bits and wrap around at 0xFFFFFFFF,
// SubTrans page numbering also wraps around at
// 0xFFFFFFFF/SUBTRANS_XACTS_PER_PAGE, and segment numbering at
// 0xFFFFFFFF/SUBTRANS_XACTS_PER_PAGE/SLRU_PAGES_PER_SEGMENT.  We need take no
// explicit notice of that fact in this module, except when comparing segment
// and page numbers in TruncateSUBTRANS (see SubTransPagePrecedes) and zeroing
// them in StartupSUBTRANS.

// We need four bytes per xact

/**
 * Although we return an int64 the actual value can't currently exceed
 * 0xFFFFFFFF/SUBTRANS_XACTS_PER_PAGE.
 */
export function TransactionIdToPage(xid: TransactionId): bigint {
  return BigInt(xid) / 2048n;
}

export const SUBTRANSShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: SUBTRANSShmemRequest, init_fn: SUBTRANSShmemInit });

// Link to shared-memory data structures for SUBTRANS control
export const SubTransSlruDesc: SlruDesc = new SlruDesc();

/** Record the parent of a subtransaction in the subtrans log. */
export function SubTransSetParent(xid_in: TransactionId, parent: TransactionId): void {
  const xid = scalarBox("u32", xid_in);
  const pageno: bigint = TransactionIdToPage(xid[0]);
  const entryno: number = xid[0] % 2048 | 0;
  let slotno: number = 0;
  let lock: LWLock = null;
  let ptr$: Arr<TransactionId> = null, ptr = 0;
  lock = SimpleLruGetBankLock(SubTransSlruDesc, pageno);
  LWLockAcquire(lock, LW_EXCLUSIVE);
  slotno = SimpleLruReadPage(SubTransSlruDesc, pageno, true, typed(xid, "u32"));
  ptr$ = arrAt(SubTransSlruDesc.shared.page_buffer[slotno], "u32"), ptr = 0;
  ptr += entryno;
  // It's possible we'll try to set the parent xid multiple times but we
  // shouldn't ever be changing the xid from one valid xid to another valid
  // xid, which would corrupt the data structure.
  if (ptr$[ptr] !== parent) {
    ptr$[ptr] = parent;
    SubTransSlruDesc.shared.page_dirty[slotno] = true;
  }
  LWLockRelease(lock);
}

/** Interrogate the parent of a transaction in the subtrans log. */
export function SubTransGetParent(xid_in: TransactionId): TransactionId {
  const xid = scalarBox("u32", xid_in);
  const pageno: bigint = TransactionIdToPage(xid[0]);
  const entryno: number = xid[0] % 2048 | 0;
  let slotno: number = 0;
  let ptr$: Arr<TransactionId> = null, ptr = 0;
  let parent: TransactionId = 0;
  // Can't ask about stuff that might not be around anymore
  // Bootstrap and frozen XIDs have no parent
  if (!(xid[0] >= 3)) {
    return InvalidTransactionId;
  }
  // lock is acquired by SimpleLruReadPage_ReadOnly
  slotno = SimpleLruReadPage_ReadOnly(SubTransSlruDesc, pageno, typed(xid, "u32"));
  ptr$ = arrAt(SubTransSlruDesc.shared.page_buffer[slotno], "u32"), ptr = 0;
  ptr += entryno;
  parent = ptr$[ptr];
  LWLockRelease(SimpleLruGetBankLock(SubTransSlruDesc, pageno));
  return parent;
}

/**
 * SubTransGetTopmostTransaction
 *
 * Returns the topmost transaction of the given transaction id.
 *
 * Because we cannot look back further than TransactionXmin, it is possible
 * that this function will lie and return an intermediate subtransaction ID
 * instead of the true topmost parent ID.  This is OK, because in practice
 * we only care about detecting whether the topmost parent is still running
 * or is part of a current snapshot's list of still-running transactions.
 * Therefore, any XID before TransactionXmin is as good as any other.
 */
export function SubTransGetTopmostTransaction(xid: TransactionId): TransactionId {
  let parentXid: TransactionId = xid;
  let previousXid: TransactionId = xid;
  // Can't ask about stuff that might not be around anymore
  while (parentXid !== 0) {
    previousXid = parentXid;
    if (TransactionIdPrecedes(parentXid, TransactionXmin)) {
      break;
    }
    parentXid = SubTransGetParent(parentXid);
    // By convention the parent xid gets allocated first, so should always
    // precede the child xid. Anything else points to a corrupted data
    // structure that could lead to an infinite loop, so exit.
    if (!TransactionIdPrecedes(parentXid, previousXid)) {
      throw elog(21, $c, 191, 'SubTransGetTopmostTransaction')("pg_subtrans contains invalid entry: xid %u points to parent xid %u", previousXid, parentXid);
    }
  }
  return previousXid;
}

/**
 * Number of shared SUBTRANS buffers.
 *
 * If asked to autotune, use 2MB for every 1GB of shared buffers, up to 8MB.
 * Otherwise just cap the configured amount to be between 16 and the maximum
 * allowed.
 */
export function SUBTRANSShmemBuffers(): number {
  // auto-tune based on shared buffers
  if (subtransaction_buffers === 0) {
    return SimpleLruAutotuneBuffers(512, 1024);
  }
  return (16 > subtransaction_buffers ? 16 : subtransaction_buffers) < 131072 ? 16 > subtransaction_buffers ? 16 : subtransaction_buffers : 131072;
}

/** Register shared memory for SUBTRANS */
export function SUBTRANSShmemRequest(arg: any): void {
  // If auto-tuning is requested, now is the time to do it
  if (subtransaction_buffers === 0) {
    const buf = newBytes(32);
    pg_snprintf(buf, 32, "%d", SUBTRANSShmemBuffers());
    SetConfigOption($("subtransaction_buffers"), buf, PGC_POSTMASTER, PGC_S_DYNAMIC_DEFAULT);
    // We prefer to report this value's source as PGC_S_DYNAMIC_DEFAULT.
    // However, if the DBA explicitly set subtransaction_buffers = 0 in
    // the config file, then PGC_S_DYNAMIC_DEFAULT will fail to override
    // that and we must force the matter with PGC_S_OVERRIDE.
    if (subtransaction_buffers === 0) {
      // failed to apply it?
      SetConfigOption($("subtransaction_buffers"), buf, PGC_POSTMASTER, PGC_S_OVERRIDE);
    }
  }
  SimpleLruRequestWithOpts(struct(SlruOpts, { name_: $("subtransaction"), desc: SubTransSlruDesc, nslots: SUBTRANSShmemBuffers(), sync_handler: SYNC_HANDLER_NONE, Dir: $("pg_subtrans"), long_segment_names: false, PagePrecedes: SubTransPagePrecedes, errdetail_for_io_error: subtrans_errdetail_for_io_error, buffer_tranche_id: LWTRANCHE_SUBTRANS_BUFFER, bank_tranche_id: LWTRANCHE_SUBTRANS_SLRU }));
}

export function SUBTRANSShmemInit(arg: any): void {

}

/** GUC check_hook for subtransaction_buffers */
export function check_subtrans_buffers(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  return check_slru_buffers($("subtransaction_buffers"), newval);
}

/**
 * This func must be called ONCE on system install.  It creates
 * the initial SUBTRANS segment.  (The SUBTRANS directory is assumed to
 * have been created by the initdb shell script, and SUBTRANSShmemInit
 * must have been called already.)
 *
 * Note: it's not really necessary to create the initial segment now,
 * since slru.c would create it on first write anyway.  But we may as well
 * do it to be sure the directory is set up correctly.
 */
export function BootStrapSUBTRANS(): void {
  // Zero the initial page and flush it to disk
  SimpleLruZeroAndWritePage(SubTransSlruDesc, 0n);
}

/**
 * This must be called ONCE during postmaster or standalone-backend startup,
 * after StartupXLOG has initialized TransamVariables->nextXid.
 *
 * oldestActiveXID is the oldest XID of any prepared transaction, or nextXid
 * if there are none.
 */
export function StartupSUBTRANS(oldestActiveXID: TransactionId): void {
  let startPage: bigint = 0n;
  let endPage: bigint = 0n;
  let prevlock: LWLock = null;
  let lock: LWLock = null;
  // Since we don't expect pg_subtrans to be valid across crashes, we
  // initialize the currently-active page(s) to zeroes during startup.
  // Whenever we advance into a new page, ExtendSUBTRANS will likewise zero
  // the new page without regard to whatever was previously on disk.
  startPage = TransactionIdToPage(oldestActiveXID);
  let nextXid = FullTransactionId.alloc();
  setPlain(nextXid, TransamVariables.nextXid, 8);
  endPage = TransactionIdToPage(Number(BigInt.asUintN(32, nextXid.value)));
  for (;;) {
    lock = SimpleLruGetBankLock(SubTransSlruDesc, startPage);
    if (!samePtr(prevlock, lock)) {
      if (prevlock) {
        LWLockRelease(prevlock);
      }
      LWLockAcquire(lock, LW_EXCLUSIVE);
      prevlock = lock;
    }
    SimpleLruZeroPage(SubTransSlruDesc, startPage);
    if (startPage === endPage) {
      break;
    }
    startPage++;
    // must account for wraparound
    if (startPage > TransactionIdToPage(MaxTransactionId)) {
      startPage = 0n;
    }
  }
  LWLockRelease(lock);
}

/** Perform a checkpoint --- either during shutdown, or on-the-fly */
export function CheckPointSUBTRANS(): void {
  // Write dirty SUBTRANS pages to disk
  //
  // This is not actually necessary from a correctness point of view. We do
  // it merely to improve the odds that writing of dirty pages is done by
  // the checkpoint process and not by backends.
  SimpleLruWriteAll(SubTransSlruDesc, true);
}

/**
 * Make sure that SUBTRANS has room for a newly-allocated XID.
 *
 * NB: this is called while holding XidGenLock.  We want it to be very fast
 * most of the time; even when it's not so fast, no actual I/O need happen
 * unless we're forced to write out a dirty subtrans page to make room
 * in shared memory.
 */
export function ExtendSUBTRANS(newestXact: TransactionId): void {
  let pageno: bigint = 0n;
  let lock: LWLock = null;
  // No work except at first XID of a page.  But beware: just after
  // wraparound, the first XID of page zero is FirstNormalTransactionId.
  if (newestXact % 2048 !== 0 && newestXact !== 3) {
    return;
  }
  pageno = TransactionIdToPage(newestXact);
  lock = SimpleLruGetBankLock(SubTransSlruDesc, pageno);
  LWLockAcquire(lock, LW_EXCLUSIVE);
  // Zero the page
  SimpleLruZeroPage(SubTransSlruDesc, pageno);
  LWLockRelease(lock);
}

/**
 * Remove all SUBTRANS segments before the one holding the passed transaction ID
 *
 * oldestXact is the oldest TransactionXmin of any running transaction.  This
 * is called only during checkpoint.
 */
export function TruncateSUBTRANS(oldestXact: TransactionId): void {
  let cutoffPage: bigint = 0n;
  // The cutoff point is the start of the segment containing oldestXact. We
  // pass the *page* containing oldestXact to SimpleLruTruncate.  We step
  // back one transaction to avoid passing a cutoff page that hasn't been
  // created yet in the rare case that oldestXact would be the first item on
  // a page and oldestXact == next XID.  In that case, if we didn't subtract
  // one, we'd trigger SimpleLruTruncate's wraparound detection.
  do {
    oldestXact = (oldestXact - 1) >>> 0;
  } while (oldestXact < 3);
  cutoffPage = TransactionIdToPage(oldestXact);
  SimpleLruTruncate(SubTransSlruDesc, cutoffPage);
}

/**
 * Decide whether a SUBTRANS page number is "older" for truncation purposes.
 * Analogous to CLOGPagePrecedes().
 */
export function SubTransPagePrecedes(page1: bigint, page2: bigint): boolean {
  let xid1: TransactionId = 0;
  let xid2: TransactionId = 0;
  xid1 = Number(BigInt.asUintN(32, page1)) * SUBTRANS_XACTS_PER_PAGE >>> 0;
  xid1 = (xid1 + ((FirstNormalTransactionId + 1) >>> 0)) >>> 0;
  xid2 = Number(BigInt.asUintN(32, page2)) * SUBTRANS_XACTS_PER_PAGE >>> 0;
  xid2 = (xid2 + ((FirstNormalTransactionId + 1) >>> 0)) >>> 0;
  return TransactionIdPrecedes(xid1, xid2) && TransactionIdPrecedes(xid1, xid2 + SUBTRANS_XACTS_PER_PAGE - 1 >>> 0);
}

export function subtrans_errdetail_for_io_error(opaque_data: any): number {
  const xid: TransactionId = asArr(opaque_data, "u32")[0];
  return errdetail("Could not access subtransaction status of transaction %u.", xid);
}
