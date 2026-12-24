// rewriteheap.c
//   Support functions to rewrite tables.
//
// These functions provide a facility to completely rewrite a heap, while
// preserving visibility information and update chains.
//
// INTERFACE
//
// The caller is responsible for creating the new heap, all catalog
// changes, supplying the tuples to be written to the new heap, and
// rebuilding indexes.  The caller must hold AccessExclusiveLock on the
// target table, because we assume no one else is writing into it.
//
// To use the facility:
//
// begin_heap_rewrite
// while (fetch next tuple)
// {
//    if (tuple is dead)
//      rewrite_heap_dead_tuple
//    else
//    {
//      // do any transformations here if required
//      rewrite_heap_tuple
//    }
// }
// end_heap_rewrite
//
// The contents of the new relation shouldn't be relied on until after
// end_heap_rewrite is called.
//
//
// IMPLEMENTATION
//
// This would be a fairly trivial affair, except that we need to maintain
// the ctid chains that link versions of an updated tuple together.
// Since the newly stored tuples will have tids different from the original
// ones, if we just copied t_ctid fields to the new table the links would
// be wrong.  When we are required to copy a (presumably recently-dead or
// delete-in-progress) tuple whose ctid doesn't point to itself, we have
// to substitute the correct ctid instead.
//
// For each ctid reference from A -> B, we might encounter either A first
// or B first.  (Note that a tuple in the middle of a chain is both A and B
// of different pairs.)
//
// If we encounter A first, we'll store the tuple in the unresolved_tups
// hash table. When we later encounter B, we remove A from the hash table,
// fix the ctid to point to the new location of B, and insert both A and B
// to the new heap.
//
// If we encounter B first, we can insert B to the new heap right away.
// We then add an entry to the old_new_tid_map hash table showing B's
// original tid (in the old heap) and new tid (in the new heap).
// When we later encounter A, we get the new location of B from the table,
// and can write A immediately with the correct ctid.
//
// Entries in the hash tables can be removed as soon as the later tuple
// is encountered.  That helps to keep the memory usage down.  At the end,
// both tables are usually empty; we should have encountered both A and B
// of each pair.  However, it's possible for A to be RECENTLY_DEAD and B
// entirely DEAD according to HeapTupleSatisfiesVacuum, because the test
// for deadness using OldestXmin is not exact.  In such a case we might
// encounter B first, and skip it, and find A later.  Then A would be added
// to unresolved_tups, and stay there until end of the rewrite.  Since
// this case is very unusual, we don't worry about the memory usage.
//
// Using in-memory hash tables means that we use some memory for each live
// update chain in the table, from the time we find one end of the
// reference until we find the other end.  That shouldn't be a problem in
// practice, but if you do something like an UPDATE without a where-clause
// on a large table, and then run CLUSTER in the same transaction, you
// could run out of memory.  It doesn't seem worthwhile to add support for
// spill-to-disk, as there shouldn't be that many RECENTLY_DEAD tuples in a
// table under normal circumstances.  Furthermore, in the typical scenario
// of CLUSTERing on an unchanging key column, we'll see all the versions
// of a given tuple together anyway, and so the peak memory usage is only
// proportional to the number of RECENTLY_DEAD versions of a single row, not
// in the whole table.  Note that if we do fail halfway through a CLUSTER,
// the old table is still valid, so failure is not catastrophic.
//
// We can't use the normal heap_insert function to insert into the new
// heap, because heap_insert overwrites the visibility information.
// We use a special-purpose raw_heap_insert function instead, which
// is optimized for bulk inserting a lot of tuples, knowing that we have
// exclusive access to the heap.  raw_heap_insert builds new pages in
// local storage.  When a page is full, or at the end of the process,
// we insert it to WAL as a single record and then write it to disk with
// the bulk smgr writer.  Note, however, that any data sent to the new
// heap's TOAST table will go through the normal bufmgr.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994-5, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/heap/rewriteheap.c
import { heap_copytuple, heap_freetuple } from '../common/heaptuple.ts';
import { heap_freeze_tuple } from './heapam.ts';
import { HeapTupleHeaderIsOnlyLocked } from './heapam_visibility.ts';
import { heap_toast_insert_or_update } from './heaptoast.ts';
import { GetCurrentTransactionId } from '../transam/xact.ts';
import { GetRedoRecPtr, GetXLogInsertRecPtr, wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData } from '../transam/xloginsert.ts';
import { IsCatalogRelation } from '../../catalog/catalog.ts';
import { XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { ReplicationSlotsComputeLogicalRestartLSN } from '../../replication/slot.ts';
import { RelationGetNumberOfBlocksInFork } from '../../storage/buffer/bufmgr.ts';
import { AllocateDir, CloseTransientFile, FileClose, FileSync, FreeDir, OpenTransientFile, PathNameOpenFile, ReadDir, data_sync_elevel, fsync_fname, pg_fsync } from '../../storage/file/fd.ts';
import { ProcArrayGetReplicationSlotXmin } from '../../storage/ipc/procarray.ts';
import { PageAddItemExtended, PageGetHeapFreeSpace, PageInit } from '../../storage/page/bufpage.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { smgr_bulk_finish, smgr_bulk_get_buf, smgr_bulk_start_rel, smgr_bulk_write } from '../../storage/smgr/bulk_write.ts';
import { errcode, errcode_for_file_access, errmsg } from '../../utils/error/elog.ts';
import { MyDatabaseId } from '../../utils/init/globals.ts';
import { CurrentMemoryContext, MemoryContextDelete } from '../../utils/mmgr/mcxt.ts';
import { get_dirent_type } from '../../../common/file_utils.ts';
import { HEAP_INSERT_NO_LOGICAL, HEAP_INSERT_SKIP_FSM } from '../../../include/access/heapam.ts';
import { XLOG_HEAP2_REWRITE, xl_heap_rewrite_mapping } from '../../../include/access/heapam_xlog.ts';
import { TOAST_TUPLE_THRESHOLD } from '../../../include/access/heaptoast.ts';
import { HEAP2_XACT_MASK, HEAP_UPDATED, HEAP_XACT_MASK, HEAP_XMAX_INVALID, HeapTupleFields, HeapTupleHeaderData, MaxHeapTupleSize } from '../../../include/access/htup_details.ts';
import { HEAP_XMAX_IS_LOCKED_ONLY, HeapTupleHasExternal, HeapTupleHeaderGetUpdateXid, HeapTupleHeaderGetXmin, HeapTupleHeaderIndicatesMovedPartitions } from '../../../include/access/htup_details.inline.ts';
import { LogicalRewriteMappingData } from '../../../include/access/rewriteheap.ts';
import { RM_HEAP2_ID } from '../../../include/access/rmgr.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { PG_BINARY } from '../../../include/c.ts';
import { RELKIND_TOASTVALUE } from '../../../include/catalog/pg_class_d.ts';
import { PGFILETYPE_ERROR, PGFILETYPE_REG } from '../../../include/common/file_utils.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { dclist_head, dlist_mutable_iter, dlist_node } from '../../../include/lib/ilist.ts';
import { dclist_count, dclist_delete_from, dclist_init, dclist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { PageGetItem, PageGetItemId } from '../../../include/storage/bufpage.inline.ts';
import { FileWrite } from '../../../include/storage/fd.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData, VersionedDatumOffsetNumber } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetOffsetNumberNoCheck, ItemPointerIsValid, ItemPointerSet, ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { ENOSPC, O_CREAT, O_EXCL, O_RDWR, O_WRONLY } from '../../../include/system.ts';
import { DEBUG1 } from '../../../include/utils/elog.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { StdRdOptions } from '../../../include/utils/rel.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_LOGICAL_REWRITE_CHECKPOINT_SYNC, WAIT_EVENT_LOGICAL_REWRITE_MAPPING_SYNC, WAIT_EVENT_LOGICAL_REWRITE_MAPPING_WRITE, WAIT_EVENT_LOGICAL_REWRITE_SYNC, WAIT_EVENT_LOGICAL_REWRITE_TRUNCATE, WAIT_EVENT_LOGICAL_REWRITE_WRITE } from '../../../include/utils/wait_event_types.ts';
import { $, Layout, Mem, Ptr, Struct, alignDown, bare, containerOf, elemAt, memOf, memcpy, memset, newBytes, offOf, owned, ptrTo, samePtr, scalarBox, setArr, setPlain, shr64, sizeof, typed, zeroArr } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { ftruncate, pwrite, unlink } from '../../../runtime/io.ts';
import { errno, set_errno, strcmp, strncmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, sscanf } from '../../../runtime/printf.ts';
import type { BulkWriteState } from '../../storage/smgr/bulk_write.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { MultiXactId, PGIOAlignedBlock, TransactionId } from '../../../include/c.ts';
import type { PGFileType } from '../../../include/common/file_utils.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { HTAB } from '../../../runtime/hash.ts';

/**
 * State associated with a rewrite operation. This is opaque to the user
 * of the rewrite facility.
 */
export class RewriteStateData extends Struct {
  /** source heap */
  rs_old_rel: RelationData = null;
  /** destination heap */
  rs_new_rel: RelationData = null;
  /** writer for the destination */
  rs_bulkstate: BulkWriteState = null;
  /** page currently being built */
  rs_buffer: PGIOAlignedBlock = null;
  /** block where page will go */
  rs_blockno: BlockNumber = 0;
  /** do we need to do logical rewriting */
  rs_logical_rewrite: boolean = false;
  rs_oldest_xmin: TransactionId = 0;
  rs_freeze_xid: TransactionId = 0;
  rs_logical_xmin: TransactionId = 0;
  rs_cutoff_multi: MultiXactId = 0;
  rs_cxt: MemoryContextData = null;
  /** XLogInsertLsn when starting the rewrite */
  rs_begin_lsn: XLogRecPtr = 0;
  /** unmatched A tuples */
  rs_unresolved_tups: HTAB = null;
  /** unmatched B tuples */
  rs_old_new_tid_map: HTAB = null;
  /** logical remapping files */
  rs_logical_mappings: HTAB = null;
  /** # in memory mappings */
  rs_num_rewrite_mappings: number = 0;
  $copy(s: any): void { this.rs_old_rel = s.rs_old_rel; this.rs_new_rel = s.rs_new_rel; this.rs_bulkstate = s.rs_bulkstate; this.rs_buffer = s.rs_buffer; this.rs_blockno = s.rs_blockno; this.rs_logical_rewrite = s.rs_logical_rewrite; this.rs_oldest_xmin = s.rs_oldest_xmin; this.rs_freeze_xid = s.rs_freeze_xid; this.rs_logical_xmin = s.rs_logical_xmin; this.rs_cutoff_multi = s.rs_cutoff_multi; this.rs_cxt = s.rs_cxt; this.rs_begin_lsn = s.rs_begin_lsn; this.rs_unresolved_tups = s.rs_unresolved_tups; this.rs_old_new_tid_map = s.rs_old_new_tid_map; this.rs_logical_mappings = s.rs_logical_mappings; this.rs_num_rewrite_mappings = s.rs_num_rewrite_mappings; }
  $clear(): void { this.rs_old_rel = null; this.rs_new_rel = null; this.rs_bulkstate = null; this.rs_buffer = null; this.rs_blockno = 0; this.rs_logical_rewrite = false; this.rs_oldest_xmin = 0; this.rs_freeze_xid = 0; this.rs_logical_xmin = 0; this.rs_cutoff_multi = 0; this.rs_cxt = null; this.rs_begin_lsn = 0; this.rs_unresolved_tups = null; this.rs_old_new_tid_map = null; this.rs_logical_mappings = null; this.rs_num_rewrite_mappings = 0; }
  static at(p: RewriteStateData, i: number): RewriteStateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["rs_old_rel", 0, "ptr", 0], ["rs_new_rel", 8, "ptr", 0], ["rs_bulkstate", 16, "ptr", 0], ["rs_buffer", 24, "ptr", 0], ["rs_blockno", 32, "u32", 0], ["rs_logical_rewrite", 36, "bool", 0], ["rs_oldest_xmin", 40, "u32", 0], ["rs_freeze_xid", 44, "u32", 0], ["rs_logical_xmin", 48, "u32", 0], ["rs_cutoff_multi", 52, "u32", 0], ["rs_cxt", 56, "ptr", 0], ["rs_begin_lsn", 64, "un64", 0], ["rs_unresolved_tups", 72, "ptr", 0], ["rs_old_new_tid_map", 80, "ptr", 0], ["rs_logical_mappings", 88, "ptr", 0], ["rs_num_rewrite_mappings", 96, "u32", 0]];
}

/**
 * The lookup keys for the hash tables are tuple TID and xmin (we must check
 * both to avoid false matches from dead tuples).  Beware that there is
 * probably some padding space in this struct; it must be zeroed out for
 * correct hashtable operation.
 */
export class TidHashKey extends Struct {
  /** tuple xmin */
  xmin: TransactionId = 0;
  /** tuple location in old heap */
  tid: ItemPointerData = ItemPointerData.alloc();
  $copy(s: any): void { this.xmin = s.xmin; this.tid.$set(s.tid); }
  $clear(): void { this.xmin = 0; memset(this.tid, 0, ItemPointerData.$size); }
  static at(p: TidHashKey, i: number): TidHashKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["xmin", 0, "u32", 0], ["tid", 4, "mem", 0, () => ItemPointerData]];
}

/** Entry structures for the hash tables */
export class UnresolvedTupData extends bare(TidHashKey) {
  /** A's location in the old heap */
  old_tid: ItemPointerData = ItemPointerData.alloc();
  /** A's tuple contents */
  tuple: HeapTupleData = null;
  constructor() { super(); this.xmin = 0; this.tid = ItemPointerData.alloc(); }
  $copy(s: any): void { super.$copy(s); this.old_tid.$set(s.old_tid); this.tuple = s.tuple; }
  $clear(): void { super.$clear(); memset(this.old_tid, 0, ItemPointerData.$size); this.tuple = null; }
  static at(p: UnresolvedTupData, i: number): UnresolvedTupData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["old_tid", 12, "mem", 0, () => ItemPointerData], ["tuple", 24, "ptr", 0]];
}

export class OldToNewMappingData extends bare(TidHashKey) {
  /** where we put it in the new heap */
  new_tid: ItemPointerData = ItemPointerData.alloc();
  constructor() { super(); this.xmin = 0; this.tid = ItemPointerData.alloc(); }
  $copy(s: any): void { super.$copy(s); this.new_tid.$set(s.new_tid); }
  $clear(): void { super.$clear(); memset(this.new_tid, 0, ItemPointerData.$size); }
  static at(p: OldToNewMappingData, i: number): OldToNewMappingData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["new_tid", 12, "mem", 0, () => ItemPointerData]];
}

/**
 * In-Memory data for an xid that might need logical remapping entries
 * to be logged.
 */
export class RewriteMappingFile extends Struct {
  /** xid that might need to see the row */
  xid: TransactionId = 0;
  /** fd of mappings file */
  vfd: number = 0;
  /** how far have we written yet */
  off: number = 0;
  /** list of in-memory mappings */
  mappings: dclist_head = new dclist_head();
  /** path, for error messages */
  path: Ptr = newBytes(1024);
  $copy(s: any): void { this.xid = s.xid; this.vfd = s.vfd; this.off = s.off; this.mappings.$set(s.mappings); setArr(this.path, s.path, 1024); }
  $clear(): void { this.xid = 0; this.vfd = 0; this.off = 0; this.mappings.$zero(); zeroArr(this.path, "mem", 1024, null); }
  static at(p: RewriteMappingFile, i: number): RewriteMappingFile { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1064;
  static $layout: Layout = [["xid", 0, "u32", 0], ["vfd", 4, "i32", 0], ["off", 8, "n64", 0], ["mappings", 16, "obj", 0, () => dclist_head], ["path", 40, "mem[]", 1024]];
}

/**
 * A single In-Memory logical rewrite mapping, hanging off
 * RewriteMappingFile->mappings.
 */
export class RewriteMappingDataEntry extends Struct {
  map: LogicalRewriteMappingData = LogicalRewriteMappingData.alloc();
  node: dlist_node = owned(new dlist_node(), this);
  $copy(s: any): void { this.map.$set(s.map); this.node.$set(s.node); }
  $clear(): void { memset(this.map, 0, LogicalRewriteMappingData.$size); this.node.$zero(); }
  static at(p: RewriteMappingDataEntry, i: number): RewriteMappingDataEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["map", 0, "mem", 0, () => LogicalRewriteMappingData], ["node", 40, "obj", 0, () => dlist_node]];
}

/** For error reports. */
const $c = 'rewriteheap.c';

// State associated with a rewrite operation. This is opaque to the user
// of the rewrite facility.

// source heap

// destination heap

// writer for the destination

// page currently being built

// block where page will go

// do we need to do logical rewriting

// oldest xmin used by caller to determine
// tuple visibility

// Xid that will be used as freeze cutoff
// point

// Xid that will be used as cutoff point
// for logical rewrites

// MultiXactId that will be used as cutoff
// point for multixacts

// for hash tables and entries and tuples in
// them

// XLogInsertLsn when starting the rewrite

// unmatched A tuples

// unmatched B tuples

// logical remapping files

// # in memory mappings

// The lookup keys for the hash tables are tuple TID and xmin (we must check
// both to avoid false matches from dead tuples).  Beware that there is
// probably some padding space in this struct; it must be zeroed out for
// correct hashtable operation.

// tuple xmin

// tuple location in old heap

// Entry structures for the hash tables

// expected xmin/old location of B tuple

// A's location in the old heap

// A's tuple contents

// actual xmin/old location of B tuple

// where we put it in the new heap

// In-Memory data for an xid that might need logical remapping entries
// to be logged.

// xid that might need to see the row

// fd of mappings file

// how far have we written yet

// list of in-memory mappings

// path, for error messages

// A single In-Memory logical rewrite mapping, hanging off
// RewriteMappingFile->mappings.

// map between old and new location of the
// tuple

// prototypes for internal functions

// internal logical remapping prototypes

/**
 * Begin a rewrite of a table
 *
 * old_heap    old, locked heap relation tuples will be read from
 * new_heap    new, locked heap relation to insert tuples to
 * oldest_xmin  xid used by the caller to determine which tuples are dead
 * freeze_xid  xid before which tuples will be frozen
 * cutoff_multi  multixact before which multis will be removed
 *
 * Returns an opaque RewriteState, allocated in current memory context,
 * to be used in subsequent calls to the other functions.
 */
export function begin_heap_rewrite(old_heap: RelationData, new_heap: RelationData, oldest_xmin: TransactionId, freeze_xid: TransactionId, cutoff_multi: MultiXactId): RewriteStateData {
  let state_: RewriteStateData = null;
  let rw_cxt: MemoryContextData = null;
  let old_cxt: MemoryContextData = null;
  // To ease cleanup, make a separate context that will contain the
  // RewriteState struct itself plus all subsidiary data.
  rw_cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("Table rewrite"), 0, 8192, 8388608);
  old_cxt = MemoryContextSwitchTo(rw_cxt);
  // Create and fill in the state struct
  state_ = new RewriteStateData();
  state_.rs_old_rel = old_heap;
  state_.rs_new_rel = new_heap;
  state_.rs_buffer = null;
  // new_heap needn't be empty, just locked
  state_.rs_blockno = RelationGetNumberOfBlocksInFork(new_heap, MAIN_FORKNUM);
  state_.rs_oldest_xmin = oldest_xmin;
  state_.rs_freeze_xid = freeze_xid;
  state_.rs_cutoff_multi = cutoff_multi;
  state_.rs_cxt = rw_cxt;
  state_.rs_bulkstate = smgr_bulk_start_rel(new_heap, MAIN_FORKNUM);
  const hash_ctl = new HASHCTL();
  // Initialize hash tables used to track update chains
  hash_ctl.keysize = TidHashKey.$size;
  hash_ctl.entrysize = sizeof(UnresolvedTupData), hash_ctl.$entry = UnresolvedTupData;
  hash_ctl.hcxt = state_.rs_cxt;
  state_.rs_unresolved_tups = hash_create($("Rewrite / Unresolved ctids"), 128n, hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  // arbitrary initial size
  hash_ctl.entrysize = sizeof(OldToNewMappingData), hash_ctl.$entry = OldToNewMappingData;
  state_.rs_old_new_tid_map = hash_create($("Rewrite / Old to new tid map"), 128n, hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  // arbitrary initial size
  MemoryContextSwitchTo(old_cxt);
  logical_begin_heap_rewrite(state_);
  return state_;
}

/**
 * End a rewrite.
 *
 * state and any other resources are freed.
 */
export function end_heap_rewrite(state_: RewriteStateData): void {
  let unresolved: UnresolvedTupData = null;
  const seq_status = new HASH_SEQ_STATUS();
  // Write any remaining tuples in the UnresolvedTups table. If we have any
  // left, they should in fact be dead, but let's err on the safe side.
  hash_seq_init(seq_status, state_.rs_unresolved_tups);
  while ((unresolved = hash_seq_search(seq_status)) !== null) {
    ItemPointerSetInvalid(unresolved.tuple.t_data.t_ctid);
    raw_heap_insert(state_, unresolved.tuple);
  }
  // Write the last page, if any
  if (state_.rs_buffer) {
    smgr_bulk_write(state_.rs_bulkstate, state_.rs_blockno, state_.rs_buffer, true);
    state_.rs_buffer = null;
  }
  smgr_bulk_finish(state_.rs_bulkstate);
  logical_end_heap_rewrite(state_);
  // Deleting the context frees everything
  MemoryContextDelete(state_.rs_cxt);
}

/**
 * Add a tuple to the new heap.
 *
 * Visibility information is copied from the original tuple, except that
 * we "freeze" very-old tuples.  Note that since we scribble on new_tuple,
 * it had better be temp storage not a pointer to the original tuple.
 *
 * state    opaque state as returned by begin_heap_rewrite
 * old_tuple  original tuple in the old heap
 * new_tuple  new, rewritten tuple to be inserted to new heap
 */
export function rewrite_heap_tuple(state_: RewriteStateData, old_tuple: HeapTupleData, new_tuple: HeapTupleData): void {
  let old_cxt: MemoryContextData = null;
  const found = [false];
  let free_new: boolean = false;
  old_cxt = MemoryContextSwitchTo(state_.rs_cxt);
  // Copy the original tuple's visibility information into new_tuple.
  //
  // XXX we might later need to copy some t_infomask2 bits, too? Right now,
  // we intentionally clear the HOT status bits.
  memcpy(new_tuple.t_data.t_choice.t_heap, old_tuple.t_data.t_choice.t_heap, HeapTupleFields.$size);
  new_tuple.t_data.t_infomask &= ~HEAP_XACT_MASK;
  new_tuple.t_data.t_infomask2 &= ~HEAP2_XACT_MASK;
  new_tuple.t_data.t_infomask |= old_tuple.t_data.t_infomask & HEAP_XACT_MASK;
  // While we have our hands on the tuple, we may as well freeze any
  // eligible xmin or xmax, so that future VACUUM effort can be saved.
  heap_freeze_tuple(new_tuple.t_data, state_.rs_old_rel.rd_rel.relfrozenxid, state_.rs_old_rel.rd_rel.relminmxid, state_.rs_freeze_xid, state_.rs_cutoff_multi);
  // Invalid ctid means that ctid should point to the tuple itself. We'll
  // override it later if the tuple is part of an update chain.
  ItemPointerSetInvalid(new_tuple.t_data.t_ctid);
  const hashkey = new TidHashKey();
  // If the tuple has been updated, check the old-to-new mapping hash table.
  //
  // Note that this check relies on the HeapTupleSatisfiesVacuum() in
  // heapam_relation_copy_for_cluster() to have set hint bits.
  //
  // TimescaleDB passes a freshly formed tuple as the old tuple, after
  // copying the visibility information of an on-disk tuple into it. Its
  // t_ctid then still holds the datum version, which, like the marker of a
  // tuple moved to another partition, doesn't point to a newer version.
  if (!((old_tuple.t_data.t_infomask & HEAP_XMAX_INVALID) !== 0 || HeapTupleHeaderIsOnlyLocked(old_tuple.t_data)) && !HeapTupleHeaderIndicatesMovedPartitions(old_tuple.t_data) && ItemPointerGetOffsetNumberNoCheck(old_tuple.t_data.t_ctid) !== VersionedDatumOffsetNumber && !ItemPointerEquals(old_tuple.t_self, old_tuple.t_data.t_ctid)) {
    let mapping: OldToNewMappingData = null;
    hashkey.$zero();
    hashkey.xmin = HeapTupleHeaderGetUpdateXid(old_tuple.t_data);
    setPlain(hashkey.tid, old_tuple.t_data.t_ctid, 6);
    mapping = hash_search(state_.rs_old_new_tid_map, hashkey, HASH_FIND, null);
    if (mapping !== null) {
      // We've already copied the tuple that t_ctid points to, so we can
      // set the ctid of this tuple to point to the new location, and
      // insert it right away.
      setPlain(new_tuple.t_data.t_ctid, mapping.new_tid, 6);
      // We don't need the mapping entry anymore
      hash_search(state_.rs_old_new_tid_map, hashkey, HASH_REMOVE, found);
    } else {
      // We haven't seen the tuple t_ctid points to yet. Stash this
      // tuple into unresolved_tups to be written later.
      let unresolved: UnresolvedTupData = null;
      unresolved = hash_search(state_.rs_unresolved_tups, hashkey, HASH_ENTER, found);
      setPlain(unresolved.old_tid, old_tuple.t_self, 6);
      unresolved.tuple = heap_copytuple(new_tuple);
      // We can't do anything more now, since we don't know where the
      // tuple will be written.
      MemoryContextSwitchTo(old_cxt);
      return;
    }
  }
  let old_tid = ItemPointerData.alloc();
  // Now we will write the tuple, and then check to see if it is the B tuple
  // in any new or known pair.  When we resolve a known pair, we will be
  // able to write that pair's A tuple, and then we have to check if it
  // resolves some other pair.  Hence, we need a loop here.
  setPlain(old_tid, old_tuple.t_self, 6);
  free_new = false;
  for (;;) {
    // Insert the tuple and find out where it's put in new_heap
    raw_heap_insert(state_, new_tuple);
    let new_tid = ItemPointerData.alloc();
    setPlain(new_tid, new_tuple.t_self, 6);
    logical_rewrite_heap_tuple(state_, setPlain(ItemPointerData.alloc(), old_tid, 6), new_tuple);
    // If the tuple is the updated version of a row, and the prior version
    // wouldn't be DEAD yet, then we need to either resolve the prior
    // version (if it's waiting in rs_unresolved_tups), or make an entry
    // in rs_old_new_tid_map (so we can resolve it when we do see it). The
    // previous tuple's xmax would equal this one's xmin, so it's
    // RECENTLY_DEAD if and only if the xmin is not before OldestXmin.
    if ((new_tuple.t_data.t_infomask & HEAP_UPDATED) !== 0 && !TransactionIdPrecedes(HeapTupleHeaderGetXmin(new_tuple.t_data), state_.rs_oldest_xmin)) {
      // Okay, this is B in an update pair.  See if we've seen A.
      let unresolved: UnresolvedTupData = null;
      hashkey.$zero();
      hashkey.xmin = HeapTupleHeaderGetXmin(new_tuple.t_data);
      setPlain(hashkey.tid, old_tid, 6);
      unresolved = hash_search(state_.rs_unresolved_tups, hashkey, HASH_FIND, null);
      if (unresolved !== null) {
        // We have seen and memorized the previous tuple already. Now
        // that we know where we inserted the tuple its t_ctid points
        // to, fix its t_ctid and insert it to the new heap.
        if (free_new) {
          heap_freetuple(new_tuple);
        }
        new_tuple = unresolved.tuple;
        free_new = true;
        setPlain(old_tid, unresolved.old_tid, 6);
        setPlain(new_tuple.t_data.t_ctid, new_tid, 6);
        // We don't need the hash entry anymore, but don't free its
        // tuple just yet.
        hash_search(state_.rs_unresolved_tups, hashkey, HASH_REMOVE, found);
        // loop back to insert the previous tuple in the chain
        continue;
      } else {
        // Remember the new tid of this tuple. We'll use it to set the
        // ctid when we find the previous tuple in the chain.
        let mapping: OldToNewMappingData = null;
        mapping = hash_search(state_.rs_old_new_tid_map, hashkey, HASH_ENTER, found);
        setPlain(mapping.new_tid, new_tid, 6);
      }
    }
    // Done with this (chain of) tuples, for now
    if (free_new) {
      heap_freetuple(new_tuple);
    }
    break;
  }
  MemoryContextSwitchTo(old_cxt);
}

/**
 * Register a dead tuple with an ongoing rewrite. Dead tuples are not
 * copied to the new table, but we still make note of them so that we
 * can release some resources earlier.
 *
 * Returns true if a tuple was removed from the unresolved_tups table.
 * This indicates that that tuple, previously thought to be "recently dead",
 * is now known really dead and won't be written to the output.
 */
export function rewrite_heap_dead_tuple(state_: RewriteStateData, old_tuple: HeapTupleData): boolean {
  // If we have already seen an earlier tuple in the update chain that
  // points to this tuple, let's forget about that earlier tuple. It's in
  // fact dead as well, our simple xmax < OldestXmin test in
  // HeapTupleSatisfiesVacuum just wasn't enough to detect it. It happens
  // when xmin of a tuple is greater than xmax, which sounds
  // counter-intuitive but is perfectly valid.
  //
  // We don't bother to try to detect the situation the other way round,
  // when we encounter the dead tuple first and then the recently dead one
  // that points to it. If that happens, we'll have some unmatched entries
  // in the UnresolvedTups hash table at the end. That can happen anyway,
  // because a vacuum might have removed the dead tuple in the chain before
  // us.
  let unresolved: UnresolvedTupData = null;
  const found = [false];
  const hashkey = new TidHashKey();
  hashkey.xmin = HeapTupleHeaderGetXmin(old_tuple.t_data);
  setPlain(hashkey.tid, old_tuple.t_self, 6);
  unresolved = hash_search(state_.rs_unresolved_tups, hashkey, HASH_FIND, null);
  if (unresolved !== null) {
    // Need to free the contained tuple as well as the hashtable entry
    heap_freetuple(unresolved.tuple);
    hash_search(state_.rs_unresolved_tups, hashkey, HASH_REMOVE, found);
    return true;
  }
  return false;
}

/**
 * Insert a tuple to the new relation.  This has to track heap_insert
 * and its subsidiary functions!
 *
 * t_self of the tuple is set to the new TID of the tuple. If t_ctid of the
 * tuple is invalid on entry, it's replaced with the new TID as well (in
 * the inserted data only, not in the caller's copy).
 */
export function raw_heap_insert(state_: RewriteStateData, tup: HeapTupleData): void {
  let page: Ptr = null;
  let pageFreeSpace: number = 0;
  let saveFreeSpace: number = 0;
  let len: number = 0;
  let newoff: OffsetNumber = 0;
  let heaptup: HeapTupleData = null;
  // should never get here with a datum tuple
  // If the new tuple is too big for storage or contains already toasted
  // out-of-line attributes from some other relation, invoke the toaster.
  //
  // Note: below this point, heaptup is the data we actually intend to store
  // into the relation; tup is the caller's original untoasted data.
  if (state_.rs_new_rel.rd_rel.relkind === RELKIND_TOASTVALUE) {
    // toast table entries should never be recursively toasted
    heaptup = tup;
  } else if (HeapTupleHasExternal(tup) || tup.t_len > TOAST_TUPLE_THRESHOLD) {
    let options: number = HEAP_INSERT_SKIP_FSM;
    // While rewriting the heap for REPACK, make sure data for the TOAST
    // table are not logically decoded.  The main heap is WAL-logged as
    // XLOG FPI records, which are not logically decoded.
    options = (options | HEAP_INSERT_NO_LOGICAL) >>> 0;
    heaptup = heap_toast_insert_or_update(state_.rs_new_rel, tup, null, options);
  } else {
    heaptup = tup;
  }
  len = alignDown(heaptup.t_len + 7, 8); // be conservative
  // If we're gonna fail for oversize tuple, do it right away
  if (len > MaxHeapTupleSize) {
    throw ereport(21, $c, 652, 'raw_heap_insert')(errcode(261), errmsg("row is too big: size %zu, maximum size %zu", len, 8160));
  }
  // Compute desired extra freespace due to fillfactor option
  saveFreeSpace = Math.trunc(8192 * (100 - (state_.rs_new_rel.rd_options ? StdRdOptions.of(state_.rs_new_rel.rd_options).fillfactor : 100)) / 100);
  // Now we can check to see if there's enough free space already.
  page = state_.rs_buffer;
  if (page) {
    pageFreeSpace = PageGetHeapFreeSpace(page);
    if (len + saveFreeSpace > pageFreeSpace) {
      // Doesn't fit, so write out the existing page.  It always
      // contains a tuple.  Hence, unlike RelationGetBufferForTuple(),
      // enforce saveFreeSpace unconditionally.
      smgr_bulk_write(state_.rs_bulkstate, state_.rs_blockno, state_.rs_buffer, true);
      state_.rs_buffer = null;
      page = null;
      state_.rs_blockno = (state_.rs_blockno + 1) >>> 0;
    }
  }
  if (page === null) {
    // Initialize a new empty page
    state_.rs_buffer = smgr_bulk_get_buf(state_.rs_bulkstate);
    page = state_.rs_buffer;
    PageInit(page, BLCKSZ, 0);
  }
  // And now we can insert the tuple into the page
  newoff = PageAddItemExtended(page, heaptup.t_data, heaptup.t_len, 0, 2);
  if (newoff === InvalidOffsetNumber) {
    throw elog(21, $c, 692, 'raw_heap_insert')("failed to add tuple");
  }
  // Update caller's t_self to the actual position where it was stored
  ItemPointerSet(tup.t_self, state_.rs_blockno, newoff);
  // Insert the correct position into CTID of the stored tuple, too, if the
  // caller didn't supply a valid CTID.
  if (!ItemPointerIsValid(tup.t_data.t_ctid)) {
    let newitemid: ItemIdData = null;
    let onpage_tup: HeapTupleHeaderData = null;
    newitemid = PageGetItemId(page, newoff);
    onpage_tup = HeapTupleHeaderData.of(PageGetItem(page, newitemid));
    setPlain(onpage_tup.t_ctid, tup.t_self, 6);
  }
  // If heaptup is a private copy, release it.
  if (heaptup !== tup) {
    heap_freetuple(heaptup);
  }
}

// Logical rewrite support
//
// When doing logical decoding - which relies on using cmin/cmax of catalog
// tuples, via xl_heap_new_cid records - heap rewrites have to log enough
// information to allow the decoding backend to update its internal mapping
// of (relfilelocator,ctid) => (cmin, cmax) to be correct for the rewritten heap.
//
// For that, every time we find a tuple that's been modified in a catalog
// relation within the xmin horizon of any decoding slot, we log a mapping
// from the old to the new location.
//
// To deal with rewrites that abort the filename of a mapping file contains
// the xid of the transaction performing the rewrite, which then can be
// checked before being read in.
//
// For efficiency we don't immediately spill every single map mapping for a
// row to disk but only do so in batches when we've collected several of them
// in memory or when end_heap_rewrite() has been called.
//
// Crash-Safety: This module diverts from the usual patterns of doing WAL
// since it cannot rely on checkpoint flushing out all buffers and thus
// waiting for exclusive locks on buffers. Usually the XLogInsert() covering
// buffer modifications is performed while the buffer(s) that are being
// modified are exclusively locked guaranteeing that both the WAL record and
// the modified heap are on either side of the checkpoint. But since the
// mapping files we log aren't in shared_buffers that interlock doesn't work.
//
// Instead we simply write the mapping files out to disk, *before* the
// XLogInsert() is performed. That guarantees that either the XLogInsert() is
// inserted after the checkpoint's redo pointer or that the checkpoint (via
// CheckPointLogicalRewriteHeap()) has flushed the (partial) mapping file to
// disk. That leaves the tail end that has not yet been flushed open to
// corruption, which is solved by including the current offset in the
// xl_heap_rewrite_mapping records and truncating the mapping file to it
// during replay. Every time a rewrite is finished all generated mapping files
// are synced to disk.
//
// Note that if we were only concerned about crash safety we wouldn't have to
// deal with WAL logging at all - an fsync() at the end of a rewrite would be
// sufficient for crash safety. Any mapping that hasn't been safely flushed to
// disk has to be by an aborted (explicitly or via a crash) transaction and is
// ignored by virtue of the xid in its name being subject to a
// TransactionDidCommit() check. But we want to support having standbys via
// physical replication, both for availability and to do logical decoding
// there.

/**
 * Do preparations for logging logical mappings during a rewrite if
 * necessary. If we detect that we don't need to log anything we'll prevent
 * any further action by the various logical rewrite functions.
 */
export function logical_begin_heap_rewrite(state_: RewriteStateData): void {
  const logical_xmin = [0];
  // We only need to persist these mappings if the rewritten table can be
  // accessed during logical decoding, if not, we can skip doing any
  // additional work.
  state_.rs_logical_rewrite = (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (state_.rs_old_rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || state_.rs_old_rel.rd_createSubid === 0 && state_.rs_old_rel.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(state_.rs_old_rel) || (state_.rs_old_rel.rd_options !== null && (state_.rs_old_rel.rd_rel.relkind === 114 /* 'r' */ || state_.rs_old_rel.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(state_.rs_old_rel.rd_options).user_catalog_table : 0) !== 0);
  if (!state_.rs_logical_rewrite) {
    return;
  }
  ProcArrayGetReplicationSlotXmin(null, logical_xmin);
  // If there are no logical slots in progress we don't need to do anything,
  // there cannot be any remappings for relevant rows yet. The relation's
  // lock protects us against races.
  if (logical_xmin[0] === InvalidTransactionId) {
    state_.rs_logical_rewrite = false;
    return;
  }
  state_.rs_logical_xmin = logical_xmin[0];
  state_.rs_begin_lsn = GetXLogInsertRecPtr();
  state_.rs_num_rewrite_mappings = 0;
  const hash_ctl = new HASHCTL();
  hash_ctl.keysize = 4;
  hash_ctl.entrysize = RewriteMappingFile.$size, hash_ctl.$entry = RewriteMappingFile;
  hash_ctl.hcxt = state_.rs_cxt;
  state_.rs_logical_mappings = hash_create($("Logical rewrite mapping"), 128n, hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  // arbitrary initial size
}

/** Flush all logical in-memory mappings to disk, but don't fsync them yet. */
export function logical_heap_rewrite_flush_mappings(state_: RewriteStateData): void {
  let $tmp: Ptr;
  let src: RewriteMappingFile = null;
  // no logical rewrite in progress, no need to iterate over mappings
  if (state_.rs_num_rewrite_mappings === 0) {
    return;
  }
  elog(14, $c, 832, 'logical_heap_rewrite_flush_mappings')?.("flushing %u logical rewrite mapping entries", state_.rs_num_rewrite_mappings);
  const seq_status = new HASH_SEQ_STATUS();
  hash_seq_init(seq_status, state_.rs_logical_mappings);
  const iter = new dlist_mutable_iter();
  while ((src = hash_seq_search(seq_status)) !== null) {
    let waldata$: Mem = null, waldata = 0;
    let waldata_start: Ptr = null;
    let dboid: Oid = 0;
    let len: number = 0;
    let written: number = 0;
    const num_mappings: number = dclist_count(src.mappings);
    // this file hasn't got any new mappings
    if (num_mappings === 0) {
      continue;
    }
    if (state_.rs_old_rel.rd_rel.relisshared) {
      dboid = InvalidOid;
    } else {
      dboid = MyDatabaseId;
    }
    const xlrec = xl_heap_rewrite_mapping.alloc();
    xlrec.num_mappings = num_mappings;
    xlrec.mapped_rel = state_.rs_old_rel.rd_id;
    xlrec.mapped_xid = src.xid;
    xlrec.mapped_db = dboid;
    xlrec.offset = src.off;
    xlrec.start_lsn = state_.rs_begin_lsn;
    // write all mappings consecutively
    len = num_mappings * sizeof(LogicalRewriteMappingData) >>> 0;
    waldata_start = (waldata$ = memOf($tmp = palloc(len)), waldata = offOf($tmp), $tmp);
    // collect data we need to write out, but don't modify ondisk data yet
    for (iter.end = src.mappings, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      let pmap: RewriteMappingDataEntry = null;
      pmap = containerOf(iter.cur, RewriteMappingDataEntry, 40);
      memcpy(ptrTo(waldata$, waldata), pmap.map, sizeof(LogicalRewriteMappingData));
      waldata += sizeof(LogicalRewriteMappingData);
      // remove from the list and free
      dclist_delete_from(src.mappings, pmap.node);
      pfree(pmap);
      // update bookkeeping
      state_.rs_num_rewrite_mappings = (state_.rs_num_rewrite_mappings - 1) >>> 0;
    }
    // Note that we deviate from the usual WAL coding practices here,
    // check the above "Logical rewrite support" comment for reasoning.
    written = FileWrite(src.vfd, waldata_start, len, src.off, WAIT_EVENT_LOGICAL_REWRITE_WRITE) | 0;
    if (written >>> 0 !== len) {
      throw ereport(21, $c, 896, 'logical_heap_rewrite_flush_mappings')(errcode_for_file_access(), errmsg("could not write to file \"%s\", wrote %d of %d: %m", src.path, written, len));
    }
    src.off += len;
    XLogBeginInsert();
    XLogRegisterData(xlrec, xl_heap_rewrite_mapping.$size);
    XLogRegisterData(waldata_start, len);
    // write xlog record
    XLogInsert(RM_HEAP2_ID, XLOG_HEAP2_REWRITE);
    pfree(waldata_start);
  }
}

/** Logical remapping part of end_heap_rewrite(). */
export function logical_end_heap_rewrite(state_: RewriteStateData): void {
  let src: RewriteMappingFile = null;
  // done, no logical rewrite in progress
  if (!state_.rs_logical_rewrite) {
    return;
  }
  // writeout remaining in-memory entries
  if (state_.rs_num_rewrite_mappings > 0) {
    logical_heap_rewrite_flush_mappings(state_);
  }
  const seq_status = new HASH_SEQ_STATUS();
  // Iterate over all mappings we have written and fsync the files.
  hash_seq_init(seq_status, state_.rs_logical_mappings);
  while ((src = hash_seq_search(seq_status)) !== null) {
    if (FileSync(src.vfd, WAIT_EVENT_LOGICAL_REWRITE_SYNC) !== 0) {
      ereport(data_sync_elevel(21), $c, 936, 'logical_end_heap_rewrite')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", src.path));
    }
    FileClose(src.vfd);
  }
  // memory context cleanup will deal with the rest
}

/** Log a single (old->new) mapping for 'xid'. */
export function logical_rewrite_log_mapping(state_: RewriteStateData, xid_in: TransactionId, map: LogicalRewriteMappingData): void {
  const xid = scalarBox("u32", xid_in);
  let src: RewriteMappingFile = null;
  let pmap: RewriteMappingDataEntry = null;
  let relid: Oid = 0;
  const found = [false];
  relid = state_.rs_old_rel.rd_id;
  // look for existing mappings for this 'mapped' xid
  src = hash_search(state_.rs_logical_mappings, typed(xid, "u32"), HASH_ENTER, found);
  // We haven't yet had the need to map anything for this xid, create
  // per-xid data structures.
  if (!found[0]) {
    let dboid: Oid = 0;
    if (state_.rs_old_rel.rd_rel.relisshared) {
      dboid = InvalidOid;
    } else {
      dboid = MyDatabaseId;
    }
    const path = newBytes(1024);
    pg_snprintf(path, MAXPGPATH, "%s/map-%x-%x-%X_%X-%x-%x", "pg_logical/mappings", dboid, relid, shr64(state_.rs_begin_lsn, 32) >>> 0, state_.rs_begin_lsn >>> 0, xid[0], GetCurrentTransactionId());
    dclist_init(src.mappings);
    src.off = 0;
    memcpy(src.path, path, 1024);
    src.vfd = PathNameOpenFile(path, O_CREAT | O_EXCL | O_WRONLY | PG_BINARY);
    if (src.vfd < 0) {
      throw ereport(21, $c, 988, 'logical_rewrite_log_mapping')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", path));
    }
  }
  pmap = new RewriteMappingDataEntry();
  memcpy(pmap.map, map, sizeof(LogicalRewriteMappingData));
  dclist_push_tail(src.mappings, pmap.node);
  state_.rs_num_rewrite_mappings = (state_.rs_num_rewrite_mappings + 1) >>> 0;
  // Write out buffer every time we've too many in-memory entries across all
  // mapping files.
  if (state_.rs_num_rewrite_mappings >= 1000) {
    // arbitrary number
    logical_heap_rewrite_flush_mappings(state_);
  }
}

/**
 * Perform logical remapping for a tuple that's mapped from old_tid to
 * new_tuple->t_self by rewrite_heap_tuple() if necessary for the tuple.
 */
export function logical_rewrite_heap_tuple(state_: RewriteStateData, old_tid: ItemPointerData, new_tuple: HeapTupleData): void {
  const new_tid = setPlain(ItemPointerData.alloc(), new_tuple.t_self, 6);
  const cutoff: TransactionId = state_.rs_logical_xmin;
  let xmin: TransactionId = 0;
  let xmax: TransactionId = 0;
  let do_log_xmin: boolean = false;
  let do_log_xmax: boolean = false;
  // no logical rewrite in progress, we don't need to log anything
  if (!state_.rs_logical_rewrite) {
    return;
  }
  xmin = HeapTupleHeaderGetXmin(new_tuple.t_data);
  // use *GetUpdateXid to correctly deal with multixacts
  xmax = HeapTupleHeaderGetUpdateXid(new_tuple.t_data);
  // Log the mapping iff the tuple has been created recently.
  if (xmin >= 3 && !TransactionIdPrecedes(xmin, cutoff)) {
    do_log_xmin = true;
  }
  if (!(xmax >= 3)) {
    // no xmax is set, can't have any permanent ones, so this check is
    // sufficient
  } else if (HEAP_XMAX_IS_LOCKED_ONLY(new_tuple.t_data.t_infomask)) {
    // only locked, we don't care
  } else if (!TransactionIdPrecedes(xmax, cutoff)) {
    // tuple has been deleted recently, log
    do_log_xmax = true;
  }
  // if neither needs to be logged, we're done
  if (!do_log_xmin && !do_log_xmax) {
    return;
  }
  const map = LogicalRewriteMappingData.alloc();
  // fill out mapping information
  setPlain(map, state_.rs_old_rel.rd_locator, 12);
  setPlain(map.old_tid, old_tid, 6);
  setPlain(map.new_locator, state_.rs_new_rel.rd_locator, 12);
  setPlain(map.new_tid, new_tid, 6);
  // ---
  // Now persist the mapping for the individual xids that are affected. We
  // need to log for both xmin and xmax if they aren't the same transaction
  // since the mapping files are per "affected" xid.
  // We don't muster all that much effort detecting whether xmin and xmax
  // are actually the same transaction, we just check whether the xid is the
  // same disregarding subtransactions. Logging too much is relatively
  // harmless and we could never do the check fully since subtransaction
  // data is thrown away during restarts.
  // ---
  if (do_log_xmin) {
    logical_rewrite_log_mapping(state_, xmin, map);
  }
  // separately log mapping for xmax unless it'd be redundant
  if (do_log_xmax && xmin !== xmax) {
    logical_rewrite_log_mapping(state_, xmax, map);
  }
}

/** Replay XLOG_HEAP2_REWRITE records */
export function heap_xlog_logical_rewrite(r: XLogReaderState): void {
  let fd: number = 0;
  let xlrec: xl_heap_rewrite_mapping = null;
  let len: number = 0;
  let data: Ptr = null;
  xlrec = xl_heap_rewrite_mapping.of(r.record.main_data);
  const path = newBytes(1024);
  pg_snprintf(path, MAXPGPATH, "%s/map-%x-%x-%X_%X-%x-%x", "pg_logical/mappings", xlrec.mapped_db, xlrec.mapped_rel, shr64(xlrec.start_lsn, 32) >>> 0, xlrec.start_lsn >>> 0, xlrec.mapped_xid, r.record.header.xl_xid);
  fd = OpenTransientFile(path, O_CREAT | O_WRONLY | PG_BINARY);
  if (fd < 0) {
    throw ereport(21, $c, 1105, 'heap_xlog_logical_rewrite')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", path));
  }
  // Truncate all data that's not guaranteed to have been safely fsynced (by
  // previous record or by the last checkpoint).
  pgstat_report_wait_start(WAIT_EVENT_LOGICAL_REWRITE_TRUNCATE);
  if (ftruncate(fd, xlrec.offset) !== 0) {
    throw ereport(21, $c, 1115, 'heap_xlog_logical_rewrite')(errcode_for_file_access(), errmsg("could not truncate file \"%s\" to %u: %m", path, xlrec.offset >>> 0));
  }
  pgstat_report_wait_end();
  data = r.record.main_data.$add(xl_heap_rewrite_mapping.$size);
  len = xlrec.num_mappings * sizeof(LogicalRewriteMappingData) >>> 0;
  // write out tail end of mapping file (again)
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_LOGICAL_REWRITE_MAPPING_WRITE);
  if (pwrite(fd, data, len, xlrec.offset) !== len) {
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    throw ereport(21, $c, 1133, 'heap_xlog_logical_rewrite')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", path));
  }
  pgstat_report_wait_end();
  // Now fsync all previously written data. We could improve things and only
  // do this for the last write to a file, but the required bookkeeping
  // doesn't seem worth the trouble.
  pgstat_report_wait_start(WAIT_EVENT_LOGICAL_REWRITE_MAPPING_SYNC);
  if (pg_fsync(fd) !== 0) {
    ereport(data_sync_elevel(21), $c, 1146, 'heap_xlog_logical_rewrite')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", path));
  }
  pgstat_report_wait_end();
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 1152, 'heap_xlog_logical_rewrite')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", path));
  }
}

/**
 * ---
 * Perform a checkpoint for logical rewrite mappings
 *
 * This serves two tasks:
 * 1) Remove all mappings not needed anymore based on the logical restart LSN
 * 2) Flush all remaining mappings to disk, so that replay after a checkpoint
 *   only has to deal with the parts of a mapping that have been written out
 *   after the checkpoint started.
 * ---
 */
export function CheckPointLogicalRewriteHeap(): void {
  let cutoff: XLogRecPtr = 0;
  let redo: XLogRecPtr = 0;
  let mappings_dir: DIR = null;
  let mapping_de: dirent = null;
  // We start of with a minimum of the last redo pointer. No new decoding
  // slot will start before that, so that's a safe upper bound for removal.
  redo = GetRedoRecPtr();
  // now check for the restart ptrs from existing slots
  cutoff = ReplicationSlotsComputeLogicalRestartLSN();
  // don't start earlier than the restart lsn
  if (cutoff !== 0 && redo < cutoff) {
    cutoff = redo;
  }
  mappings_dir = AllocateDir($("pg_logical/mappings"));
  const path = newBytes(1044);
  while ((mapping_de = ReadDir(mappings_dir, $("pg_logical/mappings"))) !== null) {
    const dboid = [0];
    const relid = [0];
    let lsn: XLogRecPtr = 0;
    const rewrite_xid = [0];
    const create_xid = [0];
    const hi = [0];
    const lo = [0];
    let de_type: PGFileType = 0;
    if (strcmp(mapping_de.d_name, $(".")) === 0 || strcmp(mapping_de.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(path, 1044, "%s/%s", "pg_logical/mappings", mapping_de.d_name);
    de_type = get_dirent_type(path, mapping_de, false, DEBUG1);
    if (de_type !== PGFILETYPE_ERROR && de_type !== PGFILETYPE_REG) {
      continue;
    }
    // Skip over files that cannot be ours.
    if (strncmp(mapping_de.d_name, $("map-"), 4) !== 0) {
      continue;
    }
    if (sscanf(mapping_de.d_name, "map-%x-%x-%X_%X-%x-%x", dboid, relid, hi, lo, rewrite_xid, create_xid) !== 6) {
      throw elog(21, $c, 1217, 'CheckPointLogicalRewriteHeap')("could not parse filename \"%s\"", mapping_de.d_name);
    }
    lsn = Number(BigInt.asUintN(64, BigInt(hi[0]) << 32n) | BigInt(lo[0]));
    if (lsn < cutoff || cutoff === 0) {
      elog(14, $c, 1223, 'CheckPointLogicalRewriteHeap')?.("removing logical rewrite file \"%s\"", path);
      if (unlink(path) < 0) {
        throw ereport(21, $c, 1225, 'CheckPointLogicalRewriteHeap')(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", path));
      }
    } else {
      // on some operating systems fsyncing a file requires O_RDWR
      const fd: number = OpenTransientFile(path, O_RDWR | PG_BINARY);
      // The file cannot vanish due to concurrency since this function
      // is the only one removing logical mappings and only one
      // checkpoint can be in progress at a time.
      if (fd < 0) {
        throw ereport(21, $c, 1240, 'CheckPointLogicalRewriteHeap')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
      }
      // We could try to avoid fsyncing files that either haven't
      // changed or have only been created since the checkpoint's start,
      // but it's currently not deemed worth the effort.
      pgstat_report_wait_start(WAIT_EVENT_LOGICAL_REWRITE_CHECKPOINT_SYNC);
      if (pg_fsync(fd) !== 0) {
        ereport(data_sync_elevel(21), $c, 1251, 'CheckPointLogicalRewriteHeap')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", path));
      }
      pgstat_report_wait_end();
      if (CloseTransientFile(fd) !== 0) {
        throw ereport(21, $c, 1257, 'CheckPointLogicalRewriteHeap')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", path));
      }
    }
  }
  FreeDir(mappings_dir);
  // persist directory entries to disk
  fsync_fname($("pg_logical/mappings"), true);
}
