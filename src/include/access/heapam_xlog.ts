import { ItemPointerData } from '../storage/itemptr.ts';
import { RelFileLocator } from '../storage/relfilelocator.ts';
import { SharedInvalidationMessage } from '../storage/sinval.ts';
import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { XLogRecPtr } from './xlogdefs.ts';
import type { CommandId, TransactionId } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';
import type { OffsetNumber } from '../storage/off.ts';

export const XLOG_HEAP_INSERT = 0;
export const XLOG_HEAP_INIT_PAGE = 128;
export const XLH_INSERT_ALL_VISIBLE_CLEARED = 1;
export const XLH_INSERT_IS_SPECULATIVE = 4;
export const XLH_INSERT_CONTAINS_NEW_TUPLE = 8;
export const XLH_INSERT_ON_TOAST_RELATION = 16;
export const SizeOfHeapInsert = 3;
export const HEAP_INSERT_BLKREF_HEAP = 0;
export const SizeOfHeapHeader = 5;
export const HEAP_INSERT_BLKREF_VM = 1;
export const XLOG_HEAP2_MULTI_INSERT = 80;
export const SizeOfHeapMultiInsert = 4;
export const XLH_INSERT_ALL_FROZEN_SET = 32;
export const SizeOfMultiInsertTuple = 7;
export const XLH_INSERT_LAST_IN_MULTI = 2;
export const HEAP_MULTI_INSERT_BLKREF_HEAP = 0;
export const HEAP_MULTI_INSERT_BLKREF_VM = 1;
export const XLHL_XMAX_IS_MULTI = 1;
export const XLHL_XMAX_LOCK_ONLY = 2;
export const XLHL_XMAX_EXCL_LOCK = 4;
export const XLHL_XMAX_KEYSHR_LOCK = 8;
export const XLHL_KEYS_UPDATED = 16;
export const XLH_DELETE_ALL_VISIBLE_CLEARED = 1;
export const XLH_DELETE_IS_PARTITION_MOVE = 16;
export const XLH_DELETE_CONTAINS_OLD_TUPLE = 2;
export const XLH_DELETE_CONTAINS_OLD_KEY = 4;
export const XLH_DELETE_NO_LOGICAL = 32;
export const SizeOfHeapDelete = 8;
export const HEAP_DELETE_BLKREF_HEAP = 0;
export const HEAP_DELETE_BLKREF_VM = 1;
export const XLOG_HEAP_DELETE = 16;
export const HEAP_LOCK_BLKREF_HEAP = 0;
export const XLH_LOCK_ALL_FROZEN_CLEARED = 1;
export const SizeOfHeapLock = 8;
export const HEAP_LOCK_BLKREF_VM = 1;
export const XLOG_HEAP_LOCK = 96;
export const SizeOfHeapLockUpdated = 8;
export const XLOG_HEAP2_LOCK_UPDATED = 96;
export const SizeOfHeapConfirm = 2;
export const XLOG_HEAP_CONFIRM = 80;
export const XLH_DELETE_IS_SUPER = 8;
export const MinSizeOfHeapInplace = 20;
export const XLOG_HEAP_INPLACE = 112;
export const XLH_INVALID_XVAC = 4;
export const XLH_FREEZE_XVAC = 2;
export const XLOG_HEAP_HOT_UPDATE = 64;
export const XLOG_HEAP_UPDATE = 32;
export const XLH_UPDATE_OLD_ALL_VISIBLE_CLEARED = 1;
export const XLH_UPDATE_NEW_ALL_VISIBLE_CLEARED = 2;
export const XLH_UPDATE_PREFIX_FROM_OLD = 32;
export const XLH_UPDATE_SUFFIX_FROM_OLD = 64;
export const XLH_UPDATE_CONTAINS_NEW_TUPLE = 16;
export const XLH_UPDATE_CONTAINS_OLD_TUPLE = 4;
export const XLH_UPDATE_CONTAINS_OLD_KEY = 8;
export const HEAP_UPDATE_BLKREF_HEAP_NEW = 0;
export const HEAP_UPDATE_BLKREF_HEAP_OLD = 1;
export const SizeOfHeapUpdate = 14;
export const HEAP_UPDATE_BLKREF_VM_NEW = 2;
export const HEAP_UPDATE_BLKREF_VM_OLD = 3;
export const SizeOfHeapNewCid = 34;
export const XLOG_HEAP2_NEW_CID = 112;
export const SizeOfHeapPrune = 2;
export const XLHP_VM_ALL_VISIBLE = 256;
export const XLHP_VM_ALL_FROZEN = 512;
export const XLHP_HAS_CONFLICT_HORIZON = 8;
export const XLHP_IS_CATALOG_REL = 2;
export const XLHP_CLEANUP_LOCK = 4;
export const XLHP_HAS_REDIRECTIONS = 32;
export const XLHP_HAS_DEAD_ITEMS = 64;
export const XLHP_HAS_NOW_UNUSED_ITEMS = 128;
export const XLOG_HEAP_OPMASK = 112;
export const XLOG_HEAP_TRUNCATE = 48;
export const XLOG_HEAP2_PRUNE_ON_ACCESS = 16;
export const XLOG_HEAP2_PRUNE_VACUUM_SCAN = 32;
export const XLOG_HEAP2_PRUNE_VACUUM_CLEANUP = 48;
export const XLOG_HEAP2_REWRITE = 0;
export const XLHP_HAS_FREEZE_PLANS = 16;
export const XLH_TRUNCATE_CASCADE = 1;
export const XLH_TRUNCATE_RESTART_SEQS = 2;
export const SizeOfHeapTruncate = 12;
export const XLH_UPDATE_CONTAINS_OLD = 12;
export const XLH_DELETE_CONTAINS_OLD = 6;

export class xl_heap_delete extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** xmax of the deleted tuple */
  get xmax(): TransactionId { return this.$m.getU32(this.$o); }
  set xmax(v: TransactionId) { this.$m.setU32(this.$o, v); }
  /** deleted tuple's offset */
  get offnum(): OffsetNumber { return this.$m.getU16(this.$o + 4); }
  set offnum(v: OffsetNumber) { this.$m.setU16(this.$o + 4, v); }
  /** infomask bits */
  get infobits_set(): number { return this.$m.getU8(this.$o + 6); }
  set infobits_set(v: number) { this.$m.setU8(this.$o + 6, v); }
  get flags(): number { return this.$m.getU8(this.$o + 7); }
  set flags(v: number) { this.$m.setU8(this.$o + 7, v); }
  static of(p: any): xl_heap_delete { return p === null || p.constructor === xl_heap_delete ? p : p.$m !== undefined ? new xl_heap_delete(p.$m, p.$o) : asView(xl_heap_delete, p); }
  static at(p: Ptr, i: number): xl_heap_delete { return new xl_heap_delete(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_heap_delete { return new xl_heap_delete(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_heap_delete { const o = reserve(n); return new xl_heap_delete(reserved, o); }
  static palloc(n: number = 8): xl_heap_delete { const o = allocator.take(allocator.current(), n); return new xl_heap_delete(reserved, o); }
  static $size = 8;
}

/**
 * For truncate we list all truncated relids in an array, followed by all
 * sequence relids that need to be restarted, if any.
 * All rels are always within the same database, so we just list dbid once.
 */
export class xl_heap_truncate extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get dbId(): Oid { return this.$m.getU32(this.$o); }
  set dbId(v: Oid) { this.$m.setU32(this.$o, v); }
  get nrelids(): number { return this.$m.getU32(this.$o + 4); }
  set nrelids(v: number) { this.$m.setU32(this.$o + 4, v); }
  get flags(): number { return this.$m.getU8(this.$o + 8); }
  set flags(v: number) { this.$m.setU8(this.$o + 8, v); }
  relids$at(i: number): Oid { return this.$m.getU32(this.$o + 12 + i * 4); }
  relids$put(i: number, v: Oid): Oid { this.$m.setU32(this.$o + 12 + i * 4, v); return v; }
  get relids(): Arr<Oid> { return arrIn(this.$m, this.$o + 12, "u32", -1) as any; }
  set relids(v: Arr<Oid>) { setArr(this.relids, v, -1); }
  static of(p: any): xl_heap_truncate { return p === null || p.constructor === xl_heap_truncate ? p : p.$m !== undefined ? new xl_heap_truncate(p.$m, p.$o) : asView(xl_heap_truncate, p); }
  static at(p: Ptr, i: number): xl_heap_truncate { return new xl_heap_truncate(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): xl_heap_truncate { return new xl_heap_truncate(p.$m, p.$o + n); }
  static alloc(n: number = 12): xl_heap_truncate { const o = reserve(n); return new xl_heap_truncate(reserved, o); }
  static palloc(n: number = 12): xl_heap_truncate { const o = allocator.take(allocator.current(), n); return new xl_heap_truncate(reserved, o); }
  static $size = 12;
}

/**
 * We don't store the whole fixed part (HeapTupleHeaderData) of an inserted
 * or updated tuple in WAL; we can save a few bytes by reconstructing the
 * fields that are available elsewhere in the WAL record, or perhaps just
 * plain needn't be reconstructed.  These are the fields we must store.
 */
export class xl_heap_header extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get t_infomask2(): number { return this.$m.getU16(this.$o); }
  set t_infomask2(v: number) { this.$m.setU16(this.$o, v); }
  get t_infomask(): number { return this.$m.getU16(this.$o + 2); }
  set t_infomask(v: number) { this.$m.setU16(this.$o + 2, v); }
  get t_hoff(): number { return this.$m.getU8(this.$o + 4); }
  set t_hoff(v: number) { this.$m.setU8(this.$o + 4, v); }
  static of(p: any): xl_heap_header { return p === null || p.constructor === xl_heap_header ? p : p.$m !== undefined ? new xl_heap_header(p.$m, p.$o) : asView(xl_heap_header, p); }
  static at(p: Ptr, i: number): xl_heap_header { return new xl_heap_header(p.$m, p.$o + i * 6); }
  static from(p: Ptr, n: number): xl_heap_header { return new xl_heap_header(p.$m, p.$o + n); }
  static alloc(n: number = 6): xl_heap_header { const o = reserve(n); return new xl_heap_header(reserved, o); }
  static palloc(n: number = 6): xl_heap_header { const o = allocator.take(allocator.current(), n); return new xl_heap_header(reserved, o); }
  static $size = 6;
}

export class xl_heap_insert extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** inserted tuple's offset */
  get offnum(): OffsetNumber { return this.$m.getU16(this.$o); }
  set offnum(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  get flags(): number { return this.$m.getU8(this.$o + 2); }
  set flags(v: number) { this.$m.setU8(this.$o + 2, v); }
  static of(p: any): xl_heap_insert { return p === null || p.constructor === xl_heap_insert ? p : p.$m !== undefined ? new xl_heap_insert(p.$m, p.$o) : asView(xl_heap_insert, p); }
  static at(p: Ptr, i: number): xl_heap_insert { return new xl_heap_insert(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_heap_insert { return new xl_heap_insert(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_heap_insert { const o = reserve(n); return new xl_heap_insert(reserved, o); }
  static palloc(n: number = 4): xl_heap_insert { const o = allocator.take(allocator.current(), n); return new xl_heap_insert(reserved, o); }
  static $size = 4;
}

/**
 * In HEAP_MULTI_INSERT_BLKREF_HEAP's data portion, there is an
 * xl_multi_insert_tuple struct, followed by the tuple data for each tuple.
 * There is padding to align each xl_multi_insert_tuple struct.
 */
export class xl_heap_multi_insert extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get flags(): number { return this.$m.getU8(this.$o); }
  set flags(v: number) { this.$m.setU8(this.$o, v); }
  get ntuples(): number { return this.$m.getU16(this.$o + 2); }
  set ntuples(v: number) { this.$m.setU16(this.$o + 2, v); }
  offsets$at(i: number): OffsetNumber { return this.$m.getU16(this.$o + 4 + i * 2); }
  offsets$put(i: number, v: OffsetNumber): OffsetNumber { this.$m.setU16(this.$o + 4 + i * 2, v); return v; }
  get offsets(): Arr<OffsetNumber> { return arrIn(this.$m, this.$o + 4, "u16", -1) as any; }
  set offsets(v: Arr<OffsetNumber>) { setArr(this.offsets, v, -1); }
  static of(p: any): xl_heap_multi_insert { return p === null || p.constructor === xl_heap_multi_insert ? p : p.$m !== undefined ? new xl_heap_multi_insert(p.$m, p.$o) : asView(xl_heap_multi_insert, p); }
  static at(p: Ptr, i: number): xl_heap_multi_insert { return new xl_heap_multi_insert(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_heap_multi_insert { return new xl_heap_multi_insert(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_heap_multi_insert { const o = reserve(n); return new xl_heap_multi_insert(reserved, o); }
  static palloc(n: number = 4): xl_heap_multi_insert { const o = allocator.take(allocator.current(), n); return new xl_heap_multi_insert(reserved, o); }
  static $size = 4;
}

export class xl_multi_insert_tuple extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** size of tuple data that follows */
  get datalen(): number { return this.$m.getU16(this.$o); }
  set datalen(v: number) { this.$m.setU16(this.$o, v); }
  get t_infomask2(): number { return this.$m.getU16(this.$o + 2); }
  set t_infomask2(v: number) { this.$m.setU16(this.$o + 2, v); }
  get t_infomask(): number { return this.$m.getU16(this.$o + 4); }
  set t_infomask(v: number) { this.$m.setU16(this.$o + 4, v); }
  get t_hoff(): number { return this.$m.getU8(this.$o + 6); }
  set t_hoff(v: number) { this.$m.setU8(this.$o + 6, v); }
  static of(p: any): xl_multi_insert_tuple { return p === null || p.constructor === xl_multi_insert_tuple ? p : p.$m !== undefined ? new xl_multi_insert_tuple(p.$m, p.$o) : asView(xl_multi_insert_tuple, p); }
  static at(p: Ptr, i: number): xl_multi_insert_tuple { return new xl_multi_insert_tuple(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_multi_insert_tuple { return new xl_multi_insert_tuple(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_multi_insert_tuple { const o = reserve(n); return new xl_multi_insert_tuple(reserved, o); }
  static palloc(n: number = 8): xl_multi_insert_tuple { const o = allocator.take(allocator.current(), n); return new xl_multi_insert_tuple(reserved, o); }
  static $size = 8;
}

export class xl_heap_update extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** xmax of the old tuple */
  get old_xmax(): TransactionId { return this.$m.getU32(this.$o); }
  set old_xmax(v: TransactionId) { this.$m.setU32(this.$o, v); }
  /** old tuple's offset */
  get old_offnum(): OffsetNumber { return this.$m.getU16(this.$o + 4); }
  set old_offnum(v: OffsetNumber) { this.$m.setU16(this.$o + 4, v); }
  /** infomask bits to set on old tuple */
  get old_infobits_set(): number { return this.$m.getU8(this.$o + 6); }
  set old_infobits_set(v: number) { this.$m.setU8(this.$o + 6, v); }
  get flags(): number { return this.$m.getU8(this.$o + 7); }
  set flags(v: number) { this.$m.setU8(this.$o + 7, v); }
  /** xmax of the new tuple */
  get new_xmax(): TransactionId { return this.$m.getU32(this.$o + 8); }
  set new_xmax(v: TransactionId) { this.$m.setU32(this.$o + 8, v); }
  /** new tuple's offset */
  get new_offnum(): OffsetNumber { return this.$m.getU16(this.$o + 12); }
  set new_offnum(v: OffsetNumber) { this.$m.setU16(this.$o + 12, v); }
  static of(p: any): xl_heap_update { return p === null || p.constructor === xl_heap_update ? p : p.$m !== undefined ? new xl_heap_update(p.$m, p.$o) : asView(xl_heap_update, p); }
  static at(p: Ptr, i: number): xl_heap_update { return new xl_heap_update(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_heap_update { return new xl_heap_update(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_heap_update { const o = reserve(n); return new xl_heap_update(reserved, o); }
  static palloc(n: number = 16): xl_heap_update { const o = allocator.take(allocator.current(), n); return new xl_heap_update(reserved, o); }
  static $size = 16;
}

/**
 * These structures and flags encode VACUUM pruning and freezing and on-access
 * pruning page modifications.
 *
 * xl_heap_prune is the main record.  The XLHP_HAS_* flags indicate which
 * "sub-records" are included and the other XLHP_* flags provide additional
 * information about the conditions for replay.
 *
 * The data for block reference 0 contains "sub-records" depending on which of
 * the XLHP_HAS_* flags are set.  See xlhp_* struct definitions below.  The
 * sub-records appear in the same order as the XLHP_* flags.  An example
 * record with every sub-record included:
 *
 * Main data section:
 *
 * xl_heap_prune
 *   uint16        flags
 * TransactionId      snapshot_conflict_horizon
 *
 * Block 0 data section:
 *
 * xlhp_freeze_plans
 *   uint16        nplans
 *   [2 bytes of padding]
 *   xlhp_freeze_plan  plans[nplans]
 *
 * xlhp_prune_items
 *   uint16        nredirected
 *   OffsetNumber    redirected[2 * nredirected]
 *
 * xlhp_prune_items
 *   uint16        ndead
 *   OffsetNumber    nowdead[ndead]
 *
 * xlhp_prune_items
 *   uint16        nunused
 *   OffsetNumber    nowunused[nunused]
 *
 * OffsetNumber      frz_offsets[sum([plan.ntuples for plan in plans])]
 *
 * NOTE: because the record data is assembled from many optional parts, we
 * have to pay close attention to alignment.  In the main data section,
 * 'snapshot_conflict_horizon' is stored unaligned after 'flags', to save
 * space.  In the block 0 data section, the freeze plans appear first, because
 * they contain TransactionId fields that require 4-byte alignment.  All the
 * other fields require only 2-byte alignment.  This is also the reason that
 * 'frz_offsets' is stored separately from the xlhp_freeze_plan structs.
 */
export class xl_heap_prune extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get flags(): number { return this.$m.getU16(this.$o); }
  set flags(v: number) { this.$m.setU16(this.$o, v); }
  static of(p: any): xl_heap_prune { return p === null || p.constructor === xl_heap_prune ? p : p.$m !== undefined ? new xl_heap_prune(p.$m, p.$o) : asView(xl_heap_prune, p); }
  static at(p: Ptr, i: number): xl_heap_prune { return new xl_heap_prune(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): xl_heap_prune { return new xl_heap_prune(p.$m, p.$o + n); }
  static alloc(n: number = 2): xl_heap_prune { const o = reserve(n); return new xl_heap_prune(reserved, o); }
  static palloc(n: number = 2): xl_heap_prune { const o = allocator.take(allocator.current(), n); return new xl_heap_prune(reserved, o); }
  static $size = 2;
}

export class xlhp_freeze_plan extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xmax(): TransactionId { return this.$m.getU32(this.$o); }
  set xmax(v: TransactionId) { this.$m.setU32(this.$o, v); }
  get t_infomask2(): number { return this.$m.getU16(this.$o + 4); }
  set t_infomask2(v: number) { this.$m.setU16(this.$o + 4, v); }
  get t_infomask(): number { return this.$m.getU16(this.$o + 6); }
  set t_infomask(v: number) { this.$m.setU16(this.$o + 6, v); }
  get frzflags(): number { return this.$m.getU8(this.$o + 8); }
  set frzflags(v: number) { this.$m.setU8(this.$o + 8, v); }
  get ntuples(): number { return this.$m.getU16(this.$o + 10); }
  set ntuples(v: number) { this.$m.setU16(this.$o + 10, v); }
  static of(p: any): xlhp_freeze_plan { return p === null || p.constructor === xlhp_freeze_plan ? p : p.$m !== undefined ? new xlhp_freeze_plan(p.$m, p.$o) : asView(xlhp_freeze_plan, p); }
  static at(p: Ptr, i: number): xlhp_freeze_plan { return new xlhp_freeze_plan(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): xlhp_freeze_plan { return new xlhp_freeze_plan(p.$m, p.$o + n); }
  static alloc(n: number = 12): xlhp_freeze_plan { const o = reserve(n); return new xlhp_freeze_plan(reserved, o); }
  static palloc(n: number = 12): xlhp_freeze_plan { const o = allocator.take(allocator.current(), n); return new xlhp_freeze_plan(reserved, o); }
  static $size = 12;
}

/**
 * This is what we need to know about a block being frozen during vacuum
 *
 * The backup block's data contains an array of xlhp_freeze_plan structs (with
 * nplans elements).  The individual item offsets are located in an array at
 * the end of the entire record with nplans * (each plan's ntuples) members
 * Those offsets are in the same order as the plans.  The REDO routine uses
 * the offsets to freeze the corresponding heap tuples.
 *
 * (As of PostgreSQL 17, XLOG_HEAP2_PRUNE_VACUUM_SCAN records replace the
 * separate XLOG_HEAP2_FREEZE_PAGE records.)
 */
export class xlhp_freeze_plans extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get nplans(): number { return this.$m.getU16(this.$o); }
  set nplans(v: number) { this.$m.setU16(this.$o, v); }
  get plans(): xlhp_freeze_plan { return new xlhp_freeze_plan(this.$m, this.$o + 4); }
  set plans(v: xlhp_freeze_plan) { setArr(this.plans, v, -1); }
  static of(p: any): xlhp_freeze_plans { return p === null || p.constructor === xlhp_freeze_plans ? p : p.$m !== undefined ? new xlhp_freeze_plans(p.$m, p.$o) : asView(xlhp_freeze_plans, p); }
  static at(p: Ptr, i: number): xlhp_freeze_plans { return new xlhp_freeze_plans(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xlhp_freeze_plans { return new xlhp_freeze_plans(p.$m, p.$o + n); }
  static alloc(n: number = 4): xlhp_freeze_plans { const o = reserve(n); return new xlhp_freeze_plans(reserved, o); }
  static palloc(n: number = 4): xlhp_freeze_plans { const o = allocator.take(allocator.current(), n); return new xlhp_freeze_plans(reserved, o); }
  static $size = 4;
}

/**
 * Generic sub-record type contained in block reference 0 of an xl_heap_prune
 * record and used for redirect, dead, and unused items if any of
 * XLHP_HAS_REDIRECTIONS/XLHP_HAS_DEAD_ITEMS/XLHP_HAS_NOW_UNUSED_ITEMS are
 * set.  Note that in the XLHP_HAS_REDIRECTIONS variant, there are actually 2
 * * length number of OffsetNumbers in the data.
 */
export class xlhp_prune_items extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ntargets(): number { return this.$m.getU16(this.$o); }
  set ntargets(v: number) { this.$m.setU16(this.$o, v); }
  data$at(i: number): OffsetNumber { return this.$m.getU16(this.$o + 2 + i * 2); }
  data$put(i: number, v: OffsetNumber): OffsetNumber { this.$m.setU16(this.$o + 2 + i * 2, v); return v; }
  get data(): Arr<OffsetNumber> { return arrIn(this.$m, this.$o + 2, "u16", -1) as any; }
  set data(v: Arr<OffsetNumber>) { setArr(this.data, v, -1); }
  static of(p: any): xlhp_prune_items { return p === null || p.constructor === xlhp_prune_items ? p : p.$m !== undefined ? new xlhp_prune_items(p.$m, p.$o) : asView(xlhp_prune_items, p); }
  static at(p: Ptr, i: number): xlhp_prune_items { return new xlhp_prune_items(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): xlhp_prune_items { return new xlhp_prune_items(p.$m, p.$o + n); }
  static alloc(n: number = 2): xlhp_prune_items { const o = reserve(n); return new xlhp_prune_items(reserved, o); }
  static palloc(n: number = 2): xlhp_prune_items { const o = allocator.take(allocator.current(), n); return new xlhp_prune_items(reserved, o); }
  static $size = 2;
}

export class xl_heap_lock extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** might be a MultiXactId */
  get xmax(): TransactionId { return this.$m.getU32(this.$o); }
  set xmax(v: TransactionId) { this.$m.setU32(this.$o, v); }
  /** locked tuple's offset on page */
  get offnum(): OffsetNumber { return this.$m.getU16(this.$o + 4); }
  set offnum(v: OffsetNumber) { this.$m.setU16(this.$o + 4, v); }
  /** infomask and infomask2 bits to set */
  get infobits_set(): number { return this.$m.getU8(this.$o + 6); }
  set infobits_set(v: number) { this.$m.setU8(this.$o + 6, v); }
  /** XLH_LOCK_* flag bits */
  get flags(): number { return this.$m.getU8(this.$o + 7); }
  set flags(v: number) { this.$m.setU8(this.$o + 7, v); }
  static of(p: any): xl_heap_lock { return p === null || p.constructor === xl_heap_lock ? p : p.$m !== undefined ? new xl_heap_lock(p.$m, p.$o) : asView(xl_heap_lock, p); }
  static at(p: Ptr, i: number): xl_heap_lock { return new xl_heap_lock(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_heap_lock { return new xl_heap_lock(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_heap_lock { const o = reserve(n); return new xl_heap_lock(reserved, o); }
  static palloc(n: number = 8): xl_heap_lock { const o = allocator.take(allocator.current(), n); return new xl_heap_lock(reserved, o); }
  static $size = 8;
}

/** This is what we need to know about locking an updated version of a row */
export class xl_heap_lock_updated extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xmax(): TransactionId { return this.$m.getU32(this.$o); }
  set xmax(v: TransactionId) { this.$m.setU32(this.$o, v); }
  get offnum(): OffsetNumber { return this.$m.getU16(this.$o + 4); }
  set offnum(v: OffsetNumber) { this.$m.setU16(this.$o + 4, v); }
  get infobits_set(): number { return this.$m.getU8(this.$o + 6); }
  set infobits_set(v: number) { this.$m.setU8(this.$o + 6, v); }
  get flags(): number { return this.$m.getU8(this.$o + 7); }
  set flags(v: number) { this.$m.setU8(this.$o + 7, v); }
  static of(p: any): xl_heap_lock_updated { return p === null || p.constructor === xl_heap_lock_updated ? p : p.$m !== undefined ? new xl_heap_lock_updated(p.$m, p.$o) : asView(xl_heap_lock_updated, p); }
  static at(p: Ptr, i: number): xl_heap_lock_updated { return new xl_heap_lock_updated(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_heap_lock_updated { return new xl_heap_lock_updated(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_heap_lock_updated { const o = reserve(n); return new xl_heap_lock_updated(reserved, o); }
  static palloc(n: number = 8): xl_heap_lock_updated { const o = allocator.take(allocator.current(), n); return new xl_heap_lock_updated(reserved, o); }
  static $size = 8;
}

/** This is what we need to know about confirmation of speculative insertion */
export class xl_heap_confirm extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** confirmed tuple's offset on page */
  get offnum(): OffsetNumber { return this.$m.getU16(this.$o); }
  set offnum(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  static of(p: any): xl_heap_confirm { return p === null || p.constructor === xl_heap_confirm ? p : p.$m !== undefined ? new xl_heap_confirm(p.$m, p.$o) : asView(xl_heap_confirm, p); }
  static at(p: Ptr, i: number): xl_heap_confirm { return new xl_heap_confirm(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): xl_heap_confirm { return new xl_heap_confirm(p.$m, p.$o + n); }
  static alloc(n: number = 2): xl_heap_confirm { const o = reserve(n); return new xl_heap_confirm(reserved, o); }
  static palloc(n: number = 2): xl_heap_confirm { const o = allocator.take(allocator.current(), n); return new xl_heap_confirm(reserved, o); }
  static $size = 2;
}

/** This is what we need to know about in-place update */
export class xl_heap_inplace extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** updated tuple's offset on page */
  get offnum(): OffsetNumber { return this.$m.getU16(this.$o); }
  set offnum(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  /** MyDatabaseId */
  get dbId(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbId(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** MyDatabaseTableSpace */
  get tsId(): Oid { return this.$m.getU32(this.$o + 8); }
  set tsId(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  /** invalidate relcache init files */
  get relcacheInitFileInval(): boolean { return this.$m.getBool(this.$o + 12); }
  set relcacheInitFileInval(v: boolean) { this.$m.setBool(this.$o + 12, v); }
  /** number of shared inval msgs */
  get nmsgs(): number { return this.$m.getI32(this.$o + 16); }
  set nmsgs(v: number) { this.$m.setI32(this.$o + 16, v); }
  get msgs(): SharedInvalidationMessage { return new SharedInvalidationMessage(this.$m, this.$o + 20); }
  set msgs(v: SharedInvalidationMessage) { setArr(this.msgs, v, -1); }
  static of(p: any): xl_heap_inplace { return p === null || p.constructor === xl_heap_inplace ? p : p.$m !== undefined ? new xl_heap_inplace(p.$m, p.$o) : asView(xl_heap_inplace, p); }
  static at(p: Ptr, i: number): xl_heap_inplace { return new xl_heap_inplace(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): xl_heap_inplace { return new xl_heap_inplace(p.$m, p.$o + n); }
  static alloc(n: number = 20): xl_heap_inplace { const o = reserve(n); return new xl_heap_inplace(reserved, o); }
  static palloc(n: number = 20): xl_heap_inplace { const o = allocator.take(allocator.current(), n); return new xl_heap_inplace(reserved, o); }
  static $size = 20;
}

export class xl_heap_new_cid extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get top_xid(): TransactionId { return this.$m.getU32(this.$o); }
  set top_xid(v: TransactionId) { this.$m.setU32(this.$o, v); }
  get cmin(): CommandId { return this.$m.getU32(this.$o + 4); }
  set cmin(v: CommandId) { this.$m.setU32(this.$o + 4, v); }
  get cmax(): CommandId { return this.$m.getU32(this.$o + 8); }
  set cmax(v: CommandId) { this.$m.setU32(this.$o + 8, v); }
  /** just for debugging */
  get combocid(): CommandId { return this.$m.getU32(this.$o + 12); }
  set combocid(v: CommandId) { this.$m.setU32(this.$o + 12, v); }
  get target_locator(): RelFileLocator { return new RelFileLocator(this.$m, this.$o + 16); }
  set target_locator(v: RelFileLocator) { this.target_locator.$set(v); }
  get target_tid(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 28); }
  set target_tid(v: ItemPointerData) { this.target_tid.$set(v); }
  static of(p: any): xl_heap_new_cid { return p === null || p.constructor === xl_heap_new_cid ? p : p.$m !== undefined ? new xl_heap_new_cid(p.$m, p.$o) : asView(xl_heap_new_cid, p); }
  static at(p: Ptr, i: number): xl_heap_new_cid { return new xl_heap_new_cid(p.$m, p.$o + i * 36); }
  static from(p: Ptr, n: number): xl_heap_new_cid { return new xl_heap_new_cid(p.$m, p.$o + n); }
  static alloc(n: number = 36): xl_heap_new_cid { const o = reserve(n); return new xl_heap_new_cid(reserved, o); }
  static palloc(n: number = 36): xl_heap_new_cid { const o = allocator.take(allocator.current(), n); return new xl_heap_new_cid(reserved, o); }
  static $size = 36;
}

/** logical rewrite xlog record header */
export class xl_heap_rewrite_mapping extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** xid that might need to see the row */
  get mapped_xid(): TransactionId { return this.$m.getU32(this.$o); }
  set mapped_xid(v: TransactionId) { this.$m.setU32(this.$o, v); }
  /** DbOid or InvalidOid for shared rels */
  get mapped_db(): Oid { return this.$m.getU32(this.$o + 4); }
  set mapped_db(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** Oid of the mapped relation */
  get mapped_rel(): Oid { return this.$m.getU32(this.$o + 8); }
  set mapped_rel(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  /** How far have we written so far */
  get offset(): number { return this.$m.getN64(this.$o + 16); }
  set offset(v: number) { this.$m.setN64(this.$o + 16, v); }
  /** Number of in-memory mappings */
  get num_mappings(): number { return this.$m.getU32(this.$o + 24); }
  set num_mappings(v: number) { this.$m.setU32(this.$o + 24, v); }
  /** Insert LSN at begin of rewrite */
  get start_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 32); }
  set start_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 32, v); }
  static of(p: any): xl_heap_rewrite_mapping { return p === null || p.constructor === xl_heap_rewrite_mapping ? p : p.$m !== undefined ? new xl_heap_rewrite_mapping(p.$m, p.$o) : asView(xl_heap_rewrite_mapping, p); }
  static at(p: Ptr, i: number): xl_heap_rewrite_mapping { return new xl_heap_rewrite_mapping(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): xl_heap_rewrite_mapping { return new xl_heap_rewrite_mapping(p.$m, p.$o + n); }
  static alloc(n: number = 40): xl_heap_rewrite_mapping { const o = reserve(n); return new xl_heap_rewrite_mapping(reserved, o); }
  static palloc(n: number = 40): xl_heap_rewrite_mapping { const o = allocator.take(allocator.current(), n); return new xl_heap_rewrite_mapping(reserved, o); }
  static $size = 40;
}
