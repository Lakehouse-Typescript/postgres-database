// heapdesc.c
//   rmgr descriptor routines for access/heap/heapam.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/heapdesc.c
import { array_desc, offset_elem_desc, oid_elem_desc, redirect_elem_desc } from './rmgrdesc_utils.ts';
import { standby_desc_invalidations } from './standbydesc.ts';
import { XLogRecGetBlockData } from '../transam/xlogreader.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString } from '../../../common/stringinfo.ts';
import { SizeOfHeapPrune, XLHL_KEYS_UPDATED, XLHL_XMAX_EXCL_LOCK, XLHL_XMAX_IS_MULTI, XLHL_XMAX_KEYSHR_LOCK, XLHL_XMAX_LOCK_ONLY, XLHP_HAS_CONFLICT_HORIZON, XLHP_HAS_DEAD_ITEMS, XLHP_HAS_FREEZE_PLANS, XLHP_HAS_NOW_UNUSED_ITEMS, XLHP_HAS_REDIRECTIONS, XLHP_IS_CATALOG_REL, XLHP_VM_ALL_FROZEN, XLHP_VM_ALL_VISIBLE, XLH_INSERT_ALL_FROZEN_SET, XLH_TRUNCATE_CASCADE, XLH_TRUNCATE_RESTART_SEQS, XLOG_HEAP2_LOCK_UPDATED, XLOG_HEAP2_MULTI_INSERT, XLOG_HEAP2_NEW_CID, XLOG_HEAP2_PRUNE_ON_ACCESS, XLOG_HEAP2_PRUNE_VACUUM_CLEANUP, XLOG_HEAP2_PRUNE_VACUUM_SCAN, XLOG_HEAP2_REWRITE, XLOG_HEAP_CONFIRM, XLOG_HEAP_DELETE, XLOG_HEAP_HOT_UPDATE, XLOG_HEAP_INIT_PAGE, XLOG_HEAP_INPLACE, XLOG_HEAP_INSERT, XLOG_HEAP_LOCK, XLOG_HEAP_OPMASK, XLOG_HEAP_TRUNCATE, XLOG_HEAP_UPDATE, xl_heap_confirm, xl_heap_delete, xl_heap_inplace, xl_heap_insert, xl_heap_lock, xl_heap_lock_updated, xl_heap_multi_insert, xl_heap_new_cid, xl_heap_prune, xl_heap_truncate, xl_heap_update, xlhp_freeze_plan, xlhp_freeze_plans, xlhp_prune_items } from '../../../include/access/heapam_xlog.ts';
import { VISIBILITYMAP_ALL_FROZEN, VISIBILITYMAP_ALL_VISIBLE } from '../../../include/access/visibilitymapdefs.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { $, Arr, Ptr, arrAt, memOf, offOf, peek, ptrTo, scalarBox, subArr, typed } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/**
 * NOTE: "keyname" argument cannot have trailing spaces or punctuation
 * characters
 */
export function infobits_desc(buf: StringInfoData, infobits: number, keyname: Ptr): void {
  appendStringInfo(buf, "%s: [", keyname);
  if (infobits & XLHL_XMAX_IS_MULTI) {
    appendStringInfoString(buf, $("IS_MULTI, "));
  }
  if (infobits & XLHL_XMAX_LOCK_ONLY) {
    appendStringInfoString(buf, $("LOCK_ONLY, "));
  }
  if (infobits & XLHL_XMAX_EXCL_LOCK) {
    appendStringInfoString(buf, $("EXCL_LOCK, "));
  }
  if (infobits & XLHL_XMAX_KEYSHR_LOCK) {
    appendStringInfoString(buf, $("KEYSHR_LOCK, "));
  }
  if (infobits & XLHL_KEYS_UPDATED) {
    appendStringInfoString(buf, $("KEYS_UPDATED, "));
  }
  if (buf.data.$i8(buf.len - 1) === 32 /* ' ' */) {
    // Truncate-away final unneeded ", "
    buf.len -= 2;
    buf.data.$put(buf.len, 0 /* \x0 */);
  }
  appendStringInfoChar(buf, 93 /* ']' */);
}

export function truncate_flags_desc(buf: StringInfoData, flags: number): void {
  appendStringInfoString(buf, $("flags: ["));
  if (flags & XLH_TRUNCATE_CASCADE) {
    appendStringInfoString(buf, $("CASCADE, "));
  }
  if (flags & XLH_TRUNCATE_RESTART_SEQS) {
    appendStringInfoString(buf, $("RESTART_SEQS, "));
  }
  if (buf.data.$i8(buf.len - 1) === 32 /* ' ' */) {
    // Truncate-away final unneeded ", "
    buf.len -= 2;
    buf.data.$put(buf.len, 0 /* \x0 */);
  }
  appendStringInfoChar(buf, 93 /* ']' */);
}

export function plan_elem_desc(buf: StringInfoData, plan: any, data: any): void {
  const new_plan: xlhp_freeze_plan = xlhp_freeze_plan.of(plan);
  const offsets: Arr<Arr<OffsetNumber>> = data;
  appendStringInfo(buf, "{ xmax: %u, infomask: %u, infomask2: %u, ntuples: %u", new_plan.xmax, new_plan.t_infomask, new_plan.t_infomask2, new_plan.ntuples);
  appendStringInfoString(buf, $(", offsets:"));
  array_desc(buf, offsets[0], 2, new_plan.ntuples, offset_elem_desc, null);
  offsets[0] = subArr(offsets[0], new_plan.ntuples);
  appendStringInfoString(buf, $(" }"));
}

/**
 * Given a MAXALIGNed buffer returned by XLogRecGetBlockData() and pointed to
 * by cursor and any xl_heap_prune flags, deserialize the arrays of
 * OffsetNumbers contained in an XLOG_HEAP2_PRUNE_* record.
 *
 * This is in heapdesc.c so it can be shared between heap2_redo and heap2_desc
 * code, the latter of which is used in frontend (pg_waldump) code.
 */
export function heap_xlog_deserialize_prune_and_freeze(cursor_in: Ptr, flags: number, nplans: Arr<number>, plans: Arr<xlhp_freeze_plan>, frz_offsets: Arr<Arr<OffsetNumber>>, nredirected: Arr<number>, redirected: Arr<Arr<OffsetNumber>>, ndead: Arr<number>, nowdead: Arr<Arr<OffsetNumber>>, nunused: Arr<number>, nowunused: Arr<Arr<OffsetNumber>>): void {
  let cursor$ = memOf(cursor_in), cursor = offOf(cursor_in);
  if (flags & XLHP_HAS_FREEZE_PLANS) {
    const freeze_plans: xlhp_freeze_plans = xlhp_freeze_plans.of(ptrTo(cursor$, cursor));
    nplans[0] = freeze_plans.nplans;
    plans[0] = freeze_plans.plans;
    cursor += 4 /* plans */;
    cursor += xlhp_freeze_plan.$size * nplans[0];
  } else {
    nplans[0] = 0;
    plans[0] = null;
  }
  if (flags & XLHP_HAS_REDIRECTIONS) {
    const subrecord: xlhp_prune_items = xlhp_prune_items.of(ptrTo(cursor$, cursor));
    nredirected[0] = subrecord.ntargets;
    redirected[0] = subrecord.data;
    cursor += 2 /* data */;
    cursor += 4 * nredirected[0];
  } else {
    nredirected[0] = 0;
    redirected[0] = null;
  }
  if (flags & XLHP_HAS_DEAD_ITEMS) {
    const subrecord: xlhp_prune_items = xlhp_prune_items.of(ptrTo(cursor$, cursor));
    ndead[0] = subrecord.ntargets;
    nowdead[0] = subrecord.data;
    cursor += 2 /* data */;
    cursor += 2 * ndead[0];
  } else {
    ndead[0] = 0;
    nowdead[0] = null;
  }
  if (flags & XLHP_HAS_NOW_UNUSED_ITEMS) {
    const subrecord: xlhp_prune_items = xlhp_prune_items.of(ptrTo(cursor$, cursor));
    nunused[0] = subrecord.ntargets;
    nowunused[0] = subrecord.data;
    cursor += 2 /* data */;
    cursor += 2 * nunused[0];
  } else {
    nunused[0] = 0;
    nowunused[0] = null;
  }
  frz_offsets[0] = arrAt(ptrTo(cursor$, cursor), "u16");
}

export function heap_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  let info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  info &= XLOG_HEAP_OPMASK;
  if (info === XLOG_HEAP_INSERT) {
    const xlrec: xl_heap_insert = xl_heap_insert.of(rec);
    appendStringInfo(buf, "off: %u, flags: 0x%02X", xlrec.offnum, xlrec.flags);
  } else if (info === XLOG_HEAP_DELETE) {
    const xlrec: xl_heap_delete = xl_heap_delete.of(rec);
    appendStringInfo(buf, "xmax: %u, off: %u, ", xlrec.xmax, xlrec.offnum);
    infobits_desc(buf, xlrec.infobits_set, $("infobits"));
    appendStringInfo(buf, ", flags: 0x%02X", xlrec.flags);
  } else if (info === XLOG_HEAP_UPDATE) {
    const xlrec: xl_heap_update = xl_heap_update.of(rec);
    appendStringInfo(buf, "old_xmax: %u, old_off: %u, ", xlrec.old_xmax, xlrec.old_offnum);
    infobits_desc(buf, xlrec.old_infobits_set, $("old_infobits"));
    appendStringInfo(buf, ", flags: 0x%02X, new_xmax: %u, new_off: %u", xlrec.flags, xlrec.new_xmax, xlrec.new_offnum);
  } else if (info === XLOG_HEAP_HOT_UPDATE) {
    const xlrec: xl_heap_update = xl_heap_update.of(rec);
    appendStringInfo(buf, "old_xmax: %u, old_off: %u, ", xlrec.old_xmax, xlrec.old_offnum);
    infobits_desc(buf, xlrec.old_infobits_set, $("old_infobits"));
    appendStringInfo(buf, ", flags: 0x%02X, new_xmax: %u, new_off: %u", xlrec.flags, xlrec.new_xmax, xlrec.new_offnum);
  } else if (info === XLOG_HEAP_TRUNCATE) {
    const xlrec: xl_heap_truncate = xl_heap_truncate.of(rec);
    truncate_flags_desc(buf, xlrec.flags);
    appendStringInfo(buf, ", nrelids: %u", xlrec.nrelids);
    appendStringInfoString(buf, $(", relids:"));
    array_desc(buf, typed(xlrec.relids, "u32"), 4, xlrec.nrelids | 0, oid_elem_desc, null);
  } else if (info === XLOG_HEAP_CONFIRM) {
    const xlrec: xl_heap_confirm = xl_heap_confirm.of(rec);
    appendStringInfo(buf, "off: %u", xlrec.offnum);
  } else if (info === XLOG_HEAP_LOCK) {
    const xlrec: xl_heap_lock = xl_heap_lock.of(rec);
    appendStringInfo(buf, "xmax: %u, off: %u, ", xlrec.xmax, xlrec.offnum);
    infobits_desc(buf, xlrec.infobits_set, $("infobits"));
    appendStringInfo(buf, ", flags: 0x%02X", xlrec.flags);
  } else if (info === XLOG_HEAP_INPLACE) {
    const xlrec: xl_heap_inplace = xl_heap_inplace.of(rec);
    appendStringInfo(buf, "off: %u", xlrec.offnum);
    standby_desc_invalidations(buf, xlrec.nmsgs, xlrec.msgs, xlrec.dbId, xlrec.tsId, xlrec.relcacheInitFileInval);
  }
}

export function heap2_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  let info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  info &= XLOG_HEAP_OPMASK;
  if (info === XLOG_HEAP2_PRUNE_ON_ACCESS || info === XLOG_HEAP2_PRUNE_VACUUM_SCAN || info === XLOG_HEAP2_PRUNE_VACUUM_CLEANUP) {
    const xlrec: xl_heap_prune = xl_heap_prune.of(rec);
    if (xlrec.flags & XLHP_HAS_CONFLICT_HORIZON) {
      const conflict_xid = scalarBox("u32", 0);
      conflict_xid[0] = peek(rec.$add(SizeOfHeapPrune), "u32");
      appendStringInfo(buf, "snapshotConflictHorizon: %u", conflict_xid[0]);
    }
    appendStringInfo(buf, ", isCatalogRel: %c", xlrec.flags & XLHP_IS_CATALOG_REL ? 84 /* 'T' */ : 70 /* 'F' */);
    if (xlrec.flags & XLHP_VM_ALL_VISIBLE) {
      let vmflags: number = VISIBILITYMAP_ALL_VISIBLE;
      if (xlrec.flags & XLHP_VM_ALL_FROZEN) {
        vmflags |= VISIBILITYMAP_ALL_FROZEN;
      }
      appendStringInfo(buf, ", vm_flags: 0x%02X", vmflags);
    }
    if (record.record.blocks[0].has_data) {
      const datalen = [0];
      const redirected = [null] as Arr<Arr<OffsetNumber>>;
      const nowdead = [null] as Arr<Arr<OffsetNumber>>;
      const nowunused = [null] as Arr<Arr<OffsetNumber>>;
      const nredirected = [0];
      const nunused = [0];
      const ndead = [0];
      const nplans = [0];
      const plans = [null] as Arr<xlhp_freeze_plan>;
      const frz_offsets = [null] as Arr<Arr<OffsetNumber>>;
      const cursor: Ptr = XLogRecGetBlockData(record, 0, datalen);
      heap_xlog_deserialize_prune_and_freeze(cursor, xlrec.flags, nplans, plans, frz_offsets, nredirected, redirected, ndead, nowdead, nunused, nowunused);
      appendStringInfo(buf, ", nplans: %u, nredirected: %u, ndead: %u, nunused: %u", nplans[0], nredirected[0], ndead[0], nunused[0]);
      if (nplans[0] > 0) {
        appendStringInfoString(buf, $(", plans:"));
        array_desc(buf, plans[0], xlhp_freeze_plan.$size, nplans[0], plan_elem_desc, frz_offsets);
      }
      if (nredirected[0] > 0) {
        appendStringInfoString(buf, $(", redirected:"));
        array_desc(buf, redirected[0], 4, nredirected[0], redirect_elem_desc, null);
      }
      if (ndead[0] > 0) {
        appendStringInfoString(buf, $(", dead:"));
        array_desc(buf, nowdead[0], 2, ndead[0], offset_elem_desc, null);
      }
      if (nunused[0] > 0) {
        appendStringInfoString(buf, $(", unused:"));
        array_desc(buf, nowunused[0], 2, nunused[0], offset_elem_desc, null);
      }
    }
  } else if (info === XLOG_HEAP2_MULTI_INSERT) {
    const xlrec: xl_heap_multi_insert = xl_heap_multi_insert.of(rec);
    const isinit: boolean = (record.record.header.xl_info & XLOG_HEAP_INIT_PAGE) !== 0;
    appendStringInfo(buf, "ntuples: %d, flags: 0x%02X", xlrec.ntuples, xlrec.flags);
    if (xlrec.flags & XLH_INSERT_ALL_FROZEN_SET) {
      appendStringInfo(buf, ", vm_flags: 0x%02X", VISIBILITYMAP_ALL_VISIBLE | VISIBILITYMAP_ALL_FROZEN);
    }
    if (record.record.blocks[0].has_data && !isinit) {
      appendStringInfoString(buf, $(", offsets:"));
      array_desc(buf, typed(xlrec.offsets, "u16"), 2, xlrec.ntuples, offset_elem_desc, null);
    }
  } else if (info === XLOG_HEAP2_LOCK_UPDATED) {
    const xlrec: xl_heap_lock_updated = xl_heap_lock_updated.of(rec);
    appendStringInfo(buf, "xmax: %u, off: %u, ", xlrec.xmax, xlrec.offnum);
    infobits_desc(buf, xlrec.infobits_set, $("infobits"));
    appendStringInfo(buf, ", flags: 0x%02X", xlrec.flags);
  } else if (info === XLOG_HEAP2_NEW_CID) {
    const xlrec: xl_heap_new_cid = xl_heap_new_cid.of(rec);
    appendStringInfo(buf, "rel: %u/%u/%u, tid: %u/%u", xlrec.$m.getU32(xlrec.$o + 16 /* target_locator.spcOid */), xlrec.$m.getU32(xlrec.$o + 20 /* target_locator.dbOid */), xlrec.$m.getU32(xlrec.$o + 24 /* target_locator.relNumber */), ItemPointerGetBlockNumber(xlrec.target_tid), ItemPointerGetOffsetNumber(xlrec.target_tid));
    appendStringInfo(buf, ", cmin: %u, cmax: %u, combo: %u", xlrec.cmin, xlrec.cmax, xlrec.combocid);
  }
}

export function heap_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_HEAP_INSERT:
      id = $("INSERT");
      break;
    case XLOG_HEAP_INSERT | XLOG_HEAP_INIT_PAGE:
      id = $("INSERT+INIT");
      break;
    case XLOG_HEAP_DELETE:
      id = $("DELETE");
      break;
    case XLOG_HEAP_UPDATE:
      id = $("UPDATE");
      break;
    case XLOG_HEAP_UPDATE | XLOG_HEAP_INIT_PAGE:
      id = $("UPDATE+INIT");
      break;
    case XLOG_HEAP_HOT_UPDATE:
      id = $("HOT_UPDATE");
      break;
    case XLOG_HEAP_HOT_UPDATE | XLOG_HEAP_INIT_PAGE:
      id = $("HOT_UPDATE+INIT");
      break;
    case XLOG_HEAP_TRUNCATE:
      id = $("TRUNCATE");
      break;
    case XLOG_HEAP_CONFIRM:
      id = $("HEAP_CONFIRM");
      break;
    case XLOG_HEAP_LOCK:
      id = $("LOCK");
      break;
    case XLOG_HEAP_INPLACE:
      id = $("INPLACE");
      break;
  }
  return id;
}

export function heap2_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_HEAP2_PRUNE_ON_ACCESS:
      id = $("PRUNE_ON_ACCESS");
      break;
    case XLOG_HEAP2_PRUNE_VACUUM_SCAN:
      id = $("PRUNE_VACUUM_SCAN");
      break;
    case XLOG_HEAP2_PRUNE_VACUUM_CLEANUP:
      id = $("PRUNE_VACUUM_CLEANUP");
      break;
    case XLOG_HEAP2_MULTI_INSERT:
      id = $("MULTI_INSERT");
      break;
    case XLOG_HEAP2_MULTI_INSERT | XLOG_HEAP_INIT_PAGE:
      id = $("MULTI_INSERT+INIT");
      break;
    case XLOG_HEAP2_LOCK_UPDATED:
      id = $("LOCK_UPDATED");
      break;
    case XLOG_HEAP2_NEW_CID:
      id = $("NEW_CID");
      break;
    case XLOG_HEAP2_REWRITE:
      id = $("REWRITE");
      break;
  }
  return id;
}
