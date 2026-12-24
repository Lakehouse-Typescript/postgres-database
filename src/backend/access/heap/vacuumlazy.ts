// vacuumlazy.c
//   Concurrent ("lazy") vacuuming.
//
// Heap relations are vacuumed in three main phases. In phase I, vacuum scans
// relation pages, pruning and freezing tuples and saving dead tuples' TIDs in
// a TID store. If that TID store fills up or vacuum finishes scanning the
// relation, it progresses to phase II: index vacuuming. Index vacuuming
// deletes the dead index entries referenced in the TID store. In phase III,
// vacuum scans the blocks of the relation referred to by the TIDs in the TID
// store and reaps the corresponding dead items, freeing that space for future
// tuples.
//
// If there are no indexes or index scanning is disabled, phase II may be
// skipped. If phase I identified very few dead index entries or if vacuum's
// failsafe mechanism has triggered (to avoid transaction ID wraparound),
// vacuum may skip phases II and III.
//
// If the TID store fills up in phase I, vacuum suspends phase I and proceeds
// to phases II and III, cleaning up the dead tuples referenced in the current
// TID store. This empties the TID store, allowing vacuum to resume phase I.
//
// In a way, the phases are more like states in a state machine, but they have
// been referred to colloquially as phases for so long that they are referred
// to as such here.
//
// Manually invoked VACUUMs may scan indexes during phase II in parallel. For
// more information on this, see the comment at the top of vacuumparallel.c.
//
// In between phases, vacuum updates the freespace map (every
// VACUUM_FSM_EVERY_PAGES).
//
// After completing all three phases, vacuum may truncate the relation if it
// has emptied pages at the end. Finally, vacuum updates relation statistics
// in pg_class and the cumulative statistics subsystem.
//
// Relation Scanning:
//
// Vacuum scans the heap relation, starting at the beginning and progressing
// to the end, skipping pages as permitted by their visibility status, vacuum
// options, and various other requirements.
//
// Vacuums are either aggressive or normal. Aggressive vacuums must scan every
// unfrozen tuple in order to advance relfrozenxid and avoid transaction ID
// wraparound. Normal vacuums may scan otherwise skippable pages for one of
// two reasons:
//
// When page skipping is not disabled, a normal vacuum may scan pages that are
// marked all-visible (and even all-frozen) in the visibility map if the range
// of skippable pages is below SKIP_PAGES_THRESHOLD. This is primarily for the
// benefit of kernel readahead (see comment in heap_vac_scan_next_block()).
//
// A normal vacuum may also scan skippable pages in an effort to freeze them
// and decrease the backlog of all-visible but not all-frozen pages that have
// to be processed by the next aggressive vacuum. These are referred to as
// eagerly scanned pages. Pages scanned due to SKIP_PAGES_THRESHOLD do not
// count as eagerly scanned pages.
//
// Eagerly scanned pages that are set all-frozen in the VM are successful
// eager freezes and those not set all-frozen in the VM are failed eager
// freezes.
//
// Because we want to amortize the overhead of freezing pages over multiple
// vacuums, normal vacuums cap the number of successful eager freezes to
// MAX_EAGER_FREEZE_SUCCESS_RATE of the number of all-visible but not
// all-frozen pages at the beginning of the vacuum. Since eagerly frozen pages
// may be unfrozen before the next aggressive vacuum, capping the number of
// successful eager freezes also caps the downside of eager freezing:
// potentially wasted work.
//
// Once the success cap has been hit, eager scanning is disabled for the
// remainder of the vacuum of the relation.
//
// Success is capped globally because we don't want to limit our successes if
// old data happens to be concentrated in a particular part of the table. This
// is especially likely to happen for append-mostly workloads where the oldest
// data is at the beginning of the unfrozen portion of the relation.
//
// On the assumption that different regions of the table are likely to contain
// similarly aged data, normal vacuums use a localized eager freeze failure
// cap. The failure count is reset for each region of the table -- comprised
// of EAGER_SCAN_REGION_SIZE blocks. In each region, we tolerate
// vacuum_max_eager_freeze_failure_rate of EAGER_SCAN_REGION_SIZE failures
// before suspending eager scanning until the end of the region.
// vacuum_max_eager_freeze_failure_rate is configurable both globally and per
// table.
//
// Aggressive vacuums must examine every unfrozen tuple and thus are not
// subject to any of the limits imposed by the eager scanning algorithm.
//
// Once vacuum has decided to scan a given block, it must read the block and
// obtain a cleanup lock to prune tuples on the page. A non-aggressive vacuum
// may choose to skip pruning and freezing if it cannot acquire a cleanup lock
// on the buffer right away. In this case, it may miss cleaning up dead tuples
// and their associated index entries (though it is free to reap any existing
// dead items on the page).
//
// After pruning and freezing, pages that are newly all-visible and all-frozen
// are marked as such in the visibility map.
//
// Dead TID Storage:
//
// The major space usage for vacuuming is storage for the dead tuple IDs that
// are to be removed from indexes.  We want to ensure we can vacuum even the
// very largest relations with finite memory space usage.  To do that, we set
// upper bounds on the memory that can be used for keeping track of dead TIDs
// at once.
//
// We are willing to use at most maintenance_work_mem (or perhaps
// autovacuum_work_mem) memory space to keep track of dead TIDs.  If the
// TID store is full, we must call lazy_vacuum to vacuum indexes (and to vacuum
// the pages that we've pruned). This frees up the memory space dedicated to
// store dead TIDs.
//
// In practice VACUUM will often complete its initial pass over the target
// heap relation without ever running out of space to store TIDs.  This means
// that there only needs to be one call to lazy_vacuum, after the initial pass
// completes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/heap/vacuumlazy.c
import { TidStoreBeginIterate, TidStoreCreateLocal, TidStoreDestroy, TidStoreEndIterate, TidStoreGetBlockOffsets, TidStoreIterateNext, TidStoreMemoryUsage, TidStoreSetBlockOffsets } from '../common/tidstore.ts';
import { heap_tuple_needs_eventual_freeze, heap_tuple_should_freeze } from './heapam.ts';
import { HeapTupleSatisfiesVacuum, HeapTupleSatisfiesVacuumHorizon } from './heapam_visibility.ts';
import { heap_page_prune_and_freeze, log_heap_prune_and_freeze } from './pruneheap.ts';
import { visibilitymap_count, visibilitymap_get_status, visibilitymap_pin, visibilitymap_set } from './visibilitymap.ts';
import { wal_level } from '../transam/xlog.ts';
import { RelationTruncate } from '../../catalog/storage.ts';
import { VacuumFailsafeActive, set_VacuumFailsafeActive, track_cost_delay_timing, vac_bulkdel_one_index, vac_cleanup_one_index, vac_close_indexes, vac_estimate_reltuples, vac_open_indexes, vac_update_relstats, vacuum_delay_point, vacuum_get_cutoffs, vacuum_xid_failsafe_check } from '../../commands/vacuum.ts';
import { parallel_vacuum_bulkdel_all_indexes, parallel_vacuum_cleanup_all_indexes, parallel_vacuum_end, parallel_vacuum_get_dead_items, parallel_vacuum_init, parallel_vacuum_reset_dead_items } from '../../commands/vacuumparallel.ts';
import { BufferUsageAccumDiff, WalUsageAccumDiff, pgBufferUsage, pgWalUsage } from '../../executor/instrument.ts';
import { autovacuum_work_mem } from '../../postmaster/autovacuum.ts';
import { read_stream_begin_relation, read_stream_clear_strategy, read_stream_end, read_stream_next_buffer } from '../../storage/aio/read_stream.ts';
import { BufferGetBlockNumber, CheckBufferIsPinnedOnce, ConditionalLockBufferForCleanup, LockBufferForCleanup, MarkBufferDirty, PrefetchBuffer, ReadBufferExtended, RelationGetNumberOfBlocksInFork, ReleaseBuffer, UnlockReleaseBuffer, track_io_timing } from '../../storage/buffer/bufmgr.ts';
import { FreeSpaceMapVacuumRange, GetRecordedFreeSpace, RecordPageWithFreeSpace } from '../../storage/freespace/freespace.ts';
import { ResetLatch, WaitLatch } from '../../storage/ipc/latch.ts';
import { GlobalVisTestFor, GlobalVisTestXidConsideredRunning } from '../../storage/ipc/procarray.ts';
import { ConditionalLockRelation, LockHasWaitersRelation, UnlockRelation } from '../../storage/lmgr/lmgr.ts';
import { PageGetHeapFreeSpace, PageTruncateLinePointerArray } from '../../storage/page/bufpage.ts';
import { pgstat_progress_end_command, pgstat_progress_start_command, pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../../utils/activity/backend_progress.ts';
import { MyBEEntry } from '../../utils/activity/backend_status.ts';
import { pgstat_report_vacuum } from '../../utils/activity/pgstat_relation.ts';
import { GetCurrentTimestamp, TimestampDifference, TimestampDifferenceExceeds } from '../../utils/adt/timestamp.ts';
import { get_database_name, get_namespace_name } from '../../utils/cache/lsyscache.ts';
import { errcontext_msg, errdetail, errhint, errmsg, errmsg_internal, error_context_stack, set_error_context_stack } from '../../utils/error/elog.ts';
import { CritSectionCount, MyDatabaseId, MyLatch, maintenance_work_mem, set_CritSectionCount, set_VacuumCostActive, set_VacuumCostBalance } from '../../utils/init/globals.ts';
import { MyBackendType } from '../../utils/init/miscinit.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { pg_rusage_init, pg_rusage_show } from '../../utils/misc/pg_rusage.ts';
import { pstrdup } from '../../utils/mmgr/mcxt.ts';
import { pg_global_prng_state, pg_prng_uint32 } from '../../../common/pg_prng.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { IndexVacuumInfo } from '../../../include/access/genam.ts';
import { HEAPTUPLE_DEAD, HEAPTUPLE_DELETE_IN_PROGRESS, HEAPTUPLE_INSERT_IN_PROGRESS, HEAPTUPLE_LIVE, HEAPTUPLE_RECENTLY_DEAD, HEAP_PAGE_PRUNE_ALLOW_FAST_PATH, HEAP_PAGE_PRUNE_FREEZE, HEAP_PAGE_PRUNE_MARK_UNUSED_NOW, HEAP_PAGE_PRUNE_SET_VM, PRUNE_VACUUM_CLEANUP, PRUNE_VACUUM_SCAN, PruneFreezeParams, PruneFreezeResult } from '../../../include/access/heapam.ts';
import { HeapTupleData } from '../../../include/access/htup.ts';
import { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import { HeapTupleHeaderGetXmin, HeapTupleHeaderXminCommitted } from '../../../include/access/htup_details.inline.ts';
import { InvalidMultiXactId } from '../../../include/access/multixact.ts';
import { MultiXactIdPrecedes } from '../../../include/access/multixact.inline.ts';
import { TidStoreIterResult } from '../../../include/access/tidstore.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { ReadNextTransactionId, TransactionIdFollows, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { VISIBILITYMAP_ALL_FROZEN, VISIBILITYMAP_ALL_VISIBLE, VISIBILITYMAP_VALID_BITS } from '../../../include/access/visibilitymapdefs.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { PROGRESS_VACUUM_DEAD_TUPLE_BYTES, PROGRESS_VACUUM_DELAY_TIME, PROGRESS_VACUUM_HEAP_BLKS_SCANNED, PROGRESS_VACUUM_HEAP_BLKS_VACUUMED, PROGRESS_VACUUM_INDEXES_PROCESSED, PROGRESS_VACUUM_INDEXES_TOTAL, PROGRESS_VACUUM_MAX_DEAD_TUPLE_BYTES, PROGRESS_VACUUM_MODE, PROGRESS_VACUUM_MODE_AGGRESSIVE, PROGRESS_VACUUM_MODE_FAILSAFE, PROGRESS_VACUUM_MODE_NORMAL, PROGRESS_VACUUM_NUM_DEAD_ITEM_IDS, PROGRESS_VACUUM_NUM_INDEX_VACUUMS, PROGRESS_VACUUM_PHASE, PROGRESS_VACUUM_PHASE_FINAL_CLEANUP, PROGRESS_VACUUM_PHASE_INDEX_CLEANUP, PROGRESS_VACUUM_PHASE_SCAN_HEAP, PROGRESS_VACUUM_PHASE_TRUNCATE, PROGRESS_VACUUM_PHASE_VACUUM_HEAP, PROGRESS_VACUUM_PHASE_VACUUM_INDEX, PROGRESS_VACUUM_STARTED_BY, PROGRESS_VACUUM_STARTED_BY_AUTOVACUUM, PROGRESS_VACUUM_STARTED_BY_AUTOVACUUM_WRAPAROUND, PROGRESS_VACUUM_STARTED_BY_MANUAL, PROGRESS_VACUUM_TOTAL_HEAP_BLKS } from '../../../include/commands/progress.ts';
import { PVWorkerUsage, VACOPTVALUE_DISABLED, VACOPTVALUE_ENABLED, VACOPT_DISABLE_PAGE_SKIPPING, VACOPT_VERBOSE, VacDeadItemsInfo, VacuumCutoffs } from '../../../include/commands/vacuum.ts';
import { pg_cmp_u16 } from '../../../include/common/int.inline.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { BufferUsage, WalUsage } from '../../../include/executor/instrument.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { B_AUTOVAC_WORKER } from '../../../include/miscadmin.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK, RBM_NORMAL } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData, SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsAllVisible, PageIsEmpty, PageIsNew, PageSetAllVisible } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerSet } from '../../../include/storage/itemptr.inline.ts';
import { AccessExclusiveLock, NoLock, RowExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { READ_STREAM_MAINTENANCE, READ_STREAM_USE_BATCHING } from '../../../include/storage/read_stream.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { PROGRESS_COMMAND_VACUUM } from '../../../include/utils/backend_progress.ts';
import { DEBUG2, ErrorContextCallback, INFO } from '../../../include/utils/elog.ts';
import { PGRUsage } from '../../../include/utils/pg_rusage.ts';
import { WAIT_EVENT_VACUUM_TRUNCATE } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Layout, Ptr, Struct, asArr, copyAs, elemAt, fieldBox, memset, newArray, numbers, setPlain, typed, viewRef } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { pg_get_ticks, pg_ticks_to_ns } from '../../../runtime/sys.ts';
import { testing } from '../../../runtime/testing.ts';
import type { TidStore, TidStoreIter } from '../common/tidstore.ts';
import type { ParallelVacuumState } from '../../commands/vacuumparallel.ts';
import type { ReadStream } from '../../storage/aio/read_stream.ts';
import type { BufferAccessStrategyData } from '../../storage/buffer/freelist.ts';
import type { GlobalVisState } from '../../storage/ipc/procarray.ts';
import type { IndexBulkDeleteResult } from '../../../include/access/genam.ts';
import type { MultiXactId, TransactionId } from '../../../include/c.ts';
import type { VacuumParams } from '../../../include/commands/vacuum.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const EAGER_SCAN_REGION_SIZE = 4096;
export const MAX_EAGER_FREEZE_SUCCESS_RATE = 0.2;
export const FAILSAFE_EVERY_PAGES = 524288;
export const VACUUM_FSM_EVERY_PAGES = 1048576;
export const SKIP_PAGES_THRESHOLD = 32;
export const BYPASS_THRESHOLD_PAGES = 0.02;
export const REL_TRUNCATE_MINIMUM = 1000;
export const REL_TRUNCATE_FRACTION = 16;
export const VACUUM_TRUNCATE_LOCK_TIMEOUT = 5000;
export const VACUUM_TRUNCATE_LOCK_WAIT_INTERVAL = 50;
export const VACUUM_TRUNCATE_LOCK_CHECK_INTERVAL = 20;
export const PREFETCH_SIZE = 32;

/** Phases of vacuum during which we report error context. */

export const VACUUM_ERRCB_PHASE_UNKNOWN: number = 0;
export const VACUUM_ERRCB_PHASE_SCAN_HEAP: number = 1;
export const VACUUM_ERRCB_PHASE_VACUUM_INDEX: number = 2;
export const VACUUM_ERRCB_PHASE_VACUUM_HEAP: number = 3;
export const VACUUM_ERRCB_PHASE_INDEX_CLEANUP: number = 4;
export const VACUUM_ERRCB_PHASE_TRUNCATE: number = 5;

export type VacErrPhase = number;

export class LVRelState extends Struct {
  rel: RelationData = null;
  indrels$v: Arr<RelationData> = null;
  indrels$p: Arr<Arr<RelationData>> = null;
  get indrels(): Arr<RelationData> { const p = this.indrels$p; return p === null ? this.indrels$v : p[0]; }
  set indrels(v: Arr<RelationData>) { const p = this.indrels$p; if (p === null) this.indrels$v = v; else p[0] = v; }
  get indrels$(): Arr<Arr<RelationData>> { return (this.indrels$p ??= fieldBox(this.indrels$v, "ptr")); }
  nindexes$v: number = 0;
  nindexes$p: Arr<number> = null;
  get nindexes(): number { const p = this.nindexes$p; return p === null ? this.nindexes$v : p[0]; }
  set nindexes(v: number) { const p = this.nindexes$p; if (p === null) this.nindexes$v = v; else p[0] = v; }
  get nindexes$(): Arr<number> { return (this.nindexes$p ??= fieldBox(this.nindexes$v, "i32")); }
  bstrategy: BufferAccessStrategyData = null;
  pvs: ParallelVacuumState = null;
  aggressive: boolean = false;
  skipwithvm: boolean = false;
  consider_bypass_optimization: boolean = false;
  do_index_vacuuming: boolean = false;
  do_index_cleanup: boolean = false;
  do_rel_truncate: boolean = false;
  cutoffs: VacuumCutoffs = new VacuumCutoffs();
  vistest: GlobalVisState = null;
  NewRelfrozenXid$v: TransactionId = 0;
  NewRelfrozenXid$p: Arr<TransactionId> = null;
  get NewRelfrozenXid(): TransactionId { const p = this.NewRelfrozenXid$p; return p === null ? this.NewRelfrozenXid$v : p[0]; }
  set NewRelfrozenXid(v: TransactionId) { const p = this.NewRelfrozenXid$p; if (p === null) this.NewRelfrozenXid$v = v; else p[0] = v; }
  get NewRelfrozenXid$(): Arr<TransactionId> { return (this.NewRelfrozenXid$p ??= fieldBox(this.NewRelfrozenXid$v, "u32")); }
  NewRelminMxid$v: MultiXactId = 0;
  NewRelminMxid$p: Arr<MultiXactId> = null;
  get NewRelminMxid(): MultiXactId { const p = this.NewRelminMxid$p; return p === null ? this.NewRelminMxid$v : p[0]; }
  set NewRelminMxid(v: MultiXactId) { const p = this.NewRelminMxid$p; if (p === null) this.NewRelminMxid$v = v; else p[0] = v; }
  get NewRelminMxid$(): Arr<MultiXactId> { return (this.NewRelminMxid$p ??= fieldBox(this.NewRelminMxid$v, "u32")); }
  skippedallvis: boolean = false;
  dbname: Ptr = null;
  relnamespace: Ptr = null;
  relname: Ptr = null;
  /** Current index name */
  indname: Ptr = null;
  /** used only for heap operations */
  blkno: BlockNumber = 0;
  /** used only for heap operations */
  offnum$v: OffsetNumber = 0;
  offnum$p: Arr<OffsetNumber> = null;
  get offnum(): OffsetNumber { const p = this.offnum$p; return p === null ? this.offnum$v : p[0]; }
  set offnum(v: OffsetNumber) { const p = this.offnum$p; if (p === null) this.offnum$v = v; else p[0] = v; }
  get offnum$(): Arr<OffsetNumber> { return (this.offnum$p ??= fieldBox(this.offnum$v, "u16")); }
  phase: number = 0;
  /** VACUUM VERBOSE? */
  verbose: boolean = false;
  /** TIDs whose index tuples we'll delete */
  dead_items: TidStore = null;
  dead_items_info$v: VacDeadItemsInfo = null;
  dead_items_info$p: Arr<VacDeadItemsInfo> = null;
  get dead_items_info(): VacDeadItemsInfo { const p = this.dead_items_info$p; return p === null ? this.dead_items_info$v : p[0]; }
  set dead_items_info(v: VacDeadItemsInfo) { const p = this.dead_items_info$p; if (p === null) this.dead_items_info$v = v; else p[0] = v; }
  get dead_items_info$(): Arr<VacDeadItemsInfo> { return (this.dead_items_info$p ??= fieldBox(this.dead_items_info$v, "ptr")); }
  /** total number of pages */
  rel_pages: BlockNumber = 0;
  /** # pages examined (not skipped via VM) */
  scanned_pages: BlockNumber = 0;
  /** # scanned pages that were PageIsNew */
  scanned_new_pages: BlockNumber = 0;
  eager_scanned_pages: BlockNumber = 0;
  /** # pages removed by relation truncation */
  removed_pages: BlockNumber = 0;
  /** # pages with newly frozen tuples */
  new_frozen_tuple_pages: BlockNumber = 0;
  new_all_visible_pages: BlockNumber = 0;
  new_all_visible_all_frozen_pages: BlockNumber = 0;
  new_all_frozen_pages: BlockNumber = 0;
  /** # pages with LP_DEAD items */
  lpdead_item_pages: BlockNumber = 0;
  /** # pages with missed dead tuples */
  missed_dead_pages: BlockNumber = 0;
  /** actually, last nonempty page + 1 */
  nonempty_pages: BlockNumber = 0;
  /** new estimated total # of tuples */
  new_rel_tuples: number = 0;
  /** new estimated total # of live tuples */
  new_live_tuples: number = 0;
  indstats: Arr<IndexBulkDeleteResult> = null;
  num_index_scans: number = 0;
  num_dead_items_resets: number = 0;
  total_dead_items_bytes: number = 0;
  worker_usage: PVWorkerUsage = new PVWorkerUsage();
  /** # deleted from table */
  tuples_deleted: bigint = 0n;
  /** # newly frozen */
  tuples_frozen: bigint = 0n;
  /** # deleted from indexes */
  lpdead_items: bigint = 0n;
  /** # live tuples remaining */
  live_tuples: bigint = 0n;
  /** # dead, but not yet removable */
  recently_dead_tuples: bigint = 0n;
  /** # removable, but not removed */
  missed_dead_tuples: bigint = 0n;
  /** last block returned */
  current_block: BlockNumber = 0;
  /** next unskippable block */
  next_unskippable_block: BlockNumber = 0;
  /** if it was eagerly scanned */
  next_unskippable_eager_scanned: boolean = false;
  /** buffer containing its VM bit */
  next_unskippable_vmbuffer: Buffer = 0;
  next_eager_scan_region_start: BlockNumber = 0;
  eager_scan_remaining_successes: BlockNumber = 0;
  eager_scan_max_fails_per_region: BlockNumber = 0;
  eager_scan_remaining_fails: BlockNumber = 0;
  $copy(s: any): void { this.rel = s.rel; this.indrels = s.indrels; this.nindexes = s.nindexes; this.bstrategy = s.bstrategy; this.pvs = s.pvs; this.aggressive = s.aggressive; this.skipwithvm = s.skipwithvm; this.consider_bypass_optimization = s.consider_bypass_optimization; this.do_index_vacuuming = s.do_index_vacuuming; this.do_index_cleanup = s.do_index_cleanup; this.do_rel_truncate = s.do_rel_truncate; this.cutoffs.$set(s.cutoffs); this.vistest = s.vistest; this.NewRelfrozenXid = s.NewRelfrozenXid; this.NewRelminMxid = s.NewRelminMxid; this.skippedallvis = s.skippedallvis; this.dbname = s.dbname; this.relnamespace = s.relnamespace; this.relname = s.relname; this.indname = s.indname; this.blkno = s.blkno; this.offnum = s.offnum; this.phase = s.phase; this.verbose = s.verbose; this.dead_items = s.dead_items; this.dead_items_info = s.dead_items_info; this.rel_pages = s.rel_pages; this.scanned_pages = s.scanned_pages; this.scanned_new_pages = s.scanned_new_pages; this.eager_scanned_pages = s.eager_scanned_pages; this.removed_pages = s.removed_pages; this.new_frozen_tuple_pages = s.new_frozen_tuple_pages; this.new_all_visible_pages = s.new_all_visible_pages; this.new_all_visible_all_frozen_pages = s.new_all_visible_all_frozen_pages; this.new_all_frozen_pages = s.new_all_frozen_pages; this.lpdead_item_pages = s.lpdead_item_pages; this.missed_dead_pages = s.missed_dead_pages; this.nonempty_pages = s.nonempty_pages; this.new_rel_tuples = s.new_rel_tuples; this.new_live_tuples = s.new_live_tuples; this.indstats = s.indstats; this.num_index_scans = s.num_index_scans; this.num_dead_items_resets = s.num_dead_items_resets; this.total_dead_items_bytes = s.total_dead_items_bytes; this.worker_usage.$set(s.worker_usage); this.tuples_deleted = s.tuples_deleted; this.tuples_frozen = s.tuples_frozen; this.lpdead_items = s.lpdead_items; this.live_tuples = s.live_tuples; this.recently_dead_tuples = s.recently_dead_tuples; this.missed_dead_tuples = s.missed_dead_tuples; this.current_block = s.current_block; this.next_unskippable_block = s.next_unskippable_block; this.next_unskippable_eager_scanned = s.next_unskippable_eager_scanned; this.next_unskippable_vmbuffer = s.next_unskippable_vmbuffer; this.next_eager_scan_region_start = s.next_eager_scan_region_start; this.eager_scan_remaining_successes = s.eager_scan_remaining_successes; this.eager_scan_max_fails_per_region = s.eager_scan_max_fails_per_region; this.eager_scan_remaining_fails = s.eager_scan_remaining_fails; }
  $clear(): void { this.rel = null; this.indrels = null; this.nindexes = 0; this.bstrategy = null; this.pvs = null; this.aggressive = false; this.skipwithvm = false; this.consider_bypass_optimization = false; this.do_index_vacuuming = false; this.do_index_cleanup = false; this.do_rel_truncate = false; this.cutoffs.$zero(); this.vistest = null; this.NewRelfrozenXid = 0; this.NewRelminMxid = 0; this.skippedallvis = false; this.dbname = null; this.relnamespace = null; this.relname = null; this.indname = null; this.blkno = 0; this.offnum = 0; this.phase = 0; this.verbose = false; this.dead_items = null; this.dead_items_info = null; this.rel_pages = 0; this.scanned_pages = 0; this.scanned_new_pages = 0; this.eager_scanned_pages = 0; this.removed_pages = 0; this.new_frozen_tuple_pages = 0; this.new_all_visible_pages = 0; this.new_all_visible_all_frozen_pages = 0; this.new_all_frozen_pages = 0; this.lpdead_item_pages = 0; this.missed_dead_pages = 0; this.nonempty_pages = 0; this.new_rel_tuples = 0; this.new_live_tuples = 0; this.indstats = null; this.num_index_scans = 0; this.num_dead_items_resets = 0; this.total_dead_items_bytes = 0; this.worker_usage.$zero(); this.tuples_deleted = 0n; this.tuples_frozen = 0n; this.lpdead_items = 0n; this.live_tuples = 0n; this.recently_dead_tuples = 0n; this.missed_dead_tuples = 0n; this.current_block = 0; this.next_unskippable_block = 0; this.next_unskippable_eager_scanned = false; this.next_unskippable_vmbuffer = 0; this.next_eager_scan_region_start = 0; this.eager_scan_remaining_successes = 0; this.eager_scan_max_fails_per_region = 0; this.eager_scan_remaining_fails = 0; }
  static at(p: LVRelState, i: number): LVRelState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 344;
  static $layout: Layout = [["rel", 0, "ptr", 0], ["indrels", 8, "ptr", 0], ["nindexes", 16, "i32", 0], ["bstrategy", 24, "ptr", 0], ["pvs", 32, "ptr", 0], ["aggressive", 40, "bool", 0], ["skipwithvm", 41, "bool", 0], ["consider_bypass_optimization", 42, "bool", 0], ["do_index_vacuuming", 43, "bool", 0], ["do_index_cleanup", 44, "bool", 0], ["do_rel_truncate", 45, "bool", 0], ["cutoffs", 48, "obj", 0, () => VacuumCutoffs], ["vistest", 72, "ptr", 0], ["NewRelfrozenXid", 80, "u32", 0], ["NewRelminMxid", 84, "u32", 0], ["skippedallvis", 88, "bool", 0], ["dbname", 96, "ptr", 0], ["relnamespace", 104, "ptr", 0], ["relname", 112, "ptr", 0], ["indname", 120, "ptr", 0], ["blkno", 128, "u32", 0], ["offnum", 132, "u16", 0], ["phase", 136, "e32", 0], ["verbose", 140, "bool", 0], ["dead_items", 144, "ptr", 0], ["dead_items_info", 152, "ptr", 0], ["rel_pages", 160, "u32", 0], ["scanned_pages", 164, "u32", 0], ["scanned_new_pages", 168, "u32", 0], ["eager_scanned_pages", 172, "u32", 0], ["removed_pages", 176, "u32", 0], ["new_frozen_tuple_pages", 180, "u32", 0], ["new_all_visible_pages", 184, "u32", 0], ["new_all_visible_all_frozen_pages", 188, "u32", 0], ["new_all_frozen_pages", 192, "u32", 0], ["lpdead_item_pages", 196, "u32", 0], ["missed_dead_pages", 200, "u32", 0], ["nonempty_pages", 204, "u32", 0], ["new_rel_tuples", 208, "f64", 0], ["new_live_tuples", 216, "f64", 0], ["indstats", 224, "ptr", 0], ["num_index_scans", 232, "i32", 0], ["num_dead_items_resets", 236, "i32", 0], ["total_dead_items_bytes", 240, "un64", 0], ["worker_usage", 248, "obj", 0, () => PVWorkerUsage], ["tuples_deleted", 264, "i64", 0], ["tuples_frozen", 272, "i64", 0], ["lpdead_items", 280, "i64", 0], ["live_tuples", 288, "i64", 0], ["recently_dead_tuples", 296, "i64", 0], ["missed_dead_tuples", 304, "i64", 0], ["current_block", 312, "u32", 0], ["next_unskippable_block", 316, "u32", 0], ["next_unskippable_eager_scanned", 320, "bool", 0], ["next_unskippable_vmbuffer", 324, "i32", 0], ["next_eager_scan_region_start", 328, "u32", 0], ["eager_scan_remaining_successes", 332, "u32", 0], ["eager_scan_max_fails_per_region", 336, "u32", 0], ["eager_scan_remaining_fails", 340, "u32", 0]];
}

/** Struct for saving and restoring vacuum error information. */
export class LVSavedErrInfo extends Struct {
  blkno: BlockNumber = 0;
  offnum: OffsetNumber = 0;
  phase: number = 0;
  $copy(s: any): void { this.blkno = s.blkno; this.offnum = s.offnum; this.phase = s.phase; }
  $clear(): void { this.blkno = 0; this.offnum = 0; this.phase = 0; }
  static at(p: LVSavedErrInfo, i: number): LVSavedErrInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["blkno", 0, "u32", 0], ["offnum", 4, "u16", 0], ["phase", 8, "e32", 0]];
}

/** For error reports. */
const $c = 'vacuumlazy.c';

// Space/time tradeoff parameters: do these need to be user-tunable?
//
// To consider truncating the relation, we want there to be at least
// REL_TRUNCATE_MINIMUM or (relsize / REL_TRUNCATE_FRACTION) (whichever
// is less) potentially-freeable pages.

// Timing parameters for truncate locking heuristics.
//
// These were not exposed as user tunable GUC values because it didn't seem
// that the potential for improvement was great enough to merit the cost of
// supporting them.

// ms

// ms

// ms

// Threshold that controls whether we bypass index vacuuming and heap
// vacuuming as an optimization

// i.e. 2% of rel_pages

// Perform a failsafe check each time we scan another 4GB of pages.
// (Note that this is deliberately kept to a power-of-two, usually 2^19.)

// When a table has no indexes, vacuum the FSM after every 8GB, approximately
// (it won't be exact because we only vacuum FSM after processing a heap page
// that has some removable tuples).  When there are indexes, this is ignored,
// and we vacuum FSM after each index/heap cleaning pass.

// Before we consider skipping a page that's marked as clean in
// visibility map, we must've seen at least this many clean pages.

// Size of the prefetch window for lazy vacuum backwards truncation scan.
// Needs to be a power of 2.

// Macro to check if we are in a parallel vacuum.  If true, we are in the
// parallel mode and the DSM segment is initialized.

// Phases of vacuum during which we report error context.

// An eager scan of a page that is set all-frozen in the VM is considered
// "successful". To spread out freezing overhead across multiple normal
// vacuums, we limit the number of successful eager page freezes. The maximum
// number of eager page freezes is calculated as a ratio of the all-visible
// but not all-frozen pages at the beginning of the vacuum.

// On the assumption that different regions of the table tend to have
// similarly aged data, once vacuum fails to freeze
// vacuum_max_eager_freeze_failure_rate of the blocks in a region of size
// EAGER_SCAN_REGION_SIZE, it suspends eager scanning until it has progressed
// to another region of the table with potentially older data.

// Target heap relation and its indexes

// Buffer access strategy and parallel vacuum state

// Aggressive VACUUM? (must set relfrozenxid >= FreezeLimit)

// Use visibility map to skip? (disabled by DISABLE_PAGE_SKIPPING)

// Consider index vacuuming bypass optimization?

// Doing index vacuuming, index cleanup, rel truncation?

// VACUUM operation's cutoffs for freezing and pruning

// Tracks oldest extant XID/MXID for setting relfrozenxid/relminmxid

// Error reporting state

// Current index name

// used only for heap operations

// used only for heap operations

// VACUUM VERBOSE?

// dead_items stores TIDs whose index tuples are deleted by index
// vacuuming. Each TID points to an LP_DEAD line pointer from a heap page
// that has been processed by lazy_scan_prune.  Also needed by
// lazy_vacuum_heap_rel, which marks the same LP_DEAD line pointers as
// LP_UNUSED during second heap pass.
//
// Both dead_items and dead_items_info are allocated in shared memory in
// parallel vacuum cases.

// TIDs whose index tuples we'll delete

// total number of pages

// # pages examined (not skipped via VM)

// # scanned pages that were PageIsNew

// Count of all-visible blocks eagerly scanned (for logging only). This
// does not include skippable blocks scanned due to SKIP_PAGES_THRESHOLD.

// # pages removed by relation truncation

// # pages with newly frozen tuples

// # pages newly set all-visible in the VM

// # pages newly set all-visible and all-frozen in the VM. This is a
// subset of new_all_visible_pages. That is, new_all_visible_pages
// includes all pages set all-visible, but
// new_all_visible_all_frozen_pages includes only those which were also
// set all-frozen.

// # all-visible pages newly set all-frozen in the VM

// # pages with LP_DEAD items

// # pages with missed dead tuples

// actually, last nonempty page + 1

// Statistics output by us, for table

// new estimated total # of tuples

// new estimated total # of live tuples

// Statistics output by index AMs

// Instrumentation counters

// Total number of planned and actually launched parallel workers for
// index vacuuming and index cleanup.

// Counters that follow are only for scanned_pages

// # deleted from table

// # newly frozen

// # deleted from indexes

// # live tuples remaining

// # dead, but not yet removable

// # removable, but not removed

// State maintained by heap_vac_scan_next_block()

// last block returned

// next unskippable block

// if it was eagerly scanned

// buffer containing its VM bit

// State related to managing eager scanning of all-visible pages

// A normal vacuum that has failed to freeze too many eagerly scanned
// blocks in a region suspends eager scanning.
// next_eager_scan_region_start is the block number of the first block
// eligible for resumed eager scanning.
//
// When eager scanning is permanently disabled, either initially
// (including for aggressive vacuum) or due to hitting the success cap,
// this is set to InvalidBlockNumber.

// The remaining number of blocks a normal vacuum will consider eager
// scanning when it is successful. When eager scanning is enabled, this is
// initialized to MAX_EAGER_FREEZE_SUCCESS_RATE of the total number of
// all-visible but not all-frozen pages. For each eager freeze success,
// this is decremented. Once it hits 0, eager scanning is permanently
// disabled. It is initialized to 0 if eager scanning starts out disabled
// (including for aggressive vacuum).

// The maximum number of blocks which may be eagerly scanned and not
// frozen before eager scanning is temporarily suspended. This is
// configurable both globally, via the
// vacuum_max_eager_freeze_failure_rate GUC, and per table, with a table
// storage parameter of the same name. It is calculated as
// vacuum_max_eager_freeze_failure_rate of EAGER_SCAN_REGION_SIZE blocks.
// It is 0 when eager scanning is disabled.

// The number of eagerly scanned blocks vacuum failed to freeze (due to
// age) in the current eager scan region. Vacuum resets it to
// eager_scan_max_fails_per_region each time it enters a new region of the
// relation. If eager_scan_remaining_fails hits 0, eager scanning is
// suspended until the next region. It is also 0 if eager scanning has
// been permanently disabled.

// Struct for saving and restoring vacuum error information.

// non-export function prototypes

/**
 * Helper to set up the eager scanning state for vacuuming a single relation.
 * Initializes the eager scan management related members of the LVRelState.
 *
 * Caller provides whether or not an aggressive vacuum is required due to
 * vacuum options or for relfrozenxid/relminmxid advancement.
 */
export function heap_vacuum_eager_scan_setup(vacrel: LVRelState, params: VacuumParams): void {
  let randseed: number = 0;
  const allvisible = [0];
  const allfrozen = [0];
  let first_region_ratio: number = 0;
  let oldest_unfrozen_before_cutoff: boolean = false;
  // Initialize eager scan management fields to their disabled values.
  // Aggressive vacuums, normal vacuums of small tables, and normal vacuums
  // of tables without sufficiently old tuples disable eager scanning.
  vacrel.next_eager_scan_region_start = InvalidBlockNumber;
  vacrel.eager_scan_max_fails_per_region = 0;
  vacrel.eager_scan_remaining_fails = 0;
  vacrel.eager_scan_remaining_successes = 0;
  // If eager scanning is explicitly disabled, just return.
  if (params.max_eager_freeze_failure_rate === 0) {
    return;
  }
  // The caller will have determined whether or not an aggressive vacuum is
  // required by either the vacuum parameters or the relative age of the
  // oldest unfrozen transaction IDs. An aggressive vacuum must scan every
  // all-visible page to safely advance the relfrozenxid and/or relminmxid,
  // so scans of all-visible pages are not considered eager.
  if (vacrel.aggressive) {
    return;
  }
  // Aggressively vacuuming a small relation shouldn't take long, so it
  // isn't worth amortizing. We use two times the region size as the size
  // cutoff because the eager scan start block is a random spot somewhere in
  // the first region, making the second region the first to be eager
  // scanned normally.
  if (vacrel.rel_pages < 2 * EAGER_SCAN_REGION_SIZE) {
    return;
  }
  // We only want to enable eager scanning if we are likely to be able to
  // freeze some of the pages in the relation.
  //
  // Tuples with XIDs older than OldestXmin or MXIDs older than OldestMxact
  // are technically freezable, but we won't freeze them unless the criteria
  // for opportunistic freezing is met. Only tuples with XIDs/MXIDs older
  // than the FreezeLimit/MultiXactCutoff are frozen in the common case.
  //
  // So, as a heuristic, we wait until the FreezeLimit has advanced past the
  // relfrozenxid or the MultiXactCutoff has advanced past the relminmxid to
  // enable eager scanning.
  if (vacrel.cutoffs.relfrozenxid >= 3 && TransactionIdPrecedes(vacrel.cutoffs.relfrozenxid, vacrel.cutoffs.FreezeLimit)) {
    oldest_unfrozen_before_cutoff = true;
  }
  if (!oldest_unfrozen_before_cutoff && vacrel.cutoffs.relminmxid !== 0 && MultiXactIdPrecedes(vacrel.cutoffs.relminmxid, vacrel.cutoffs.MultiXactCutoff)) {
    oldest_unfrozen_before_cutoff = true;
  }
  if (!oldest_unfrozen_before_cutoff) {
    return;
  }
  // We have met the criteria to eagerly scan some pages.
  // Our success cap is MAX_EAGER_FREEZE_SUCCESS_RATE of the number of
  // all-visible but not all-frozen blocks in the relation.
  visibilitymap_count(vacrel.rel, allvisible, allfrozen);
  vacrel.eager_scan_remaining_successes = Math.trunc(MAX_EAGER_FREEZE_SUCCESS_RATE * ((allvisible[0] - allfrozen[0]) >>> 0)) >>> 0;
  // If every all-visible page is frozen, eager scanning is disabled.
  if (vacrel.eager_scan_remaining_successes === 0) {
    return;
  }
  // Now calculate the bounds of the first eager scan region. Its end block
  // will be a random spot somewhere in the first EAGER_SCAN_REGION_SIZE
  // blocks. This affects the bounds of all subsequent regions and avoids
  // eager scanning and failing to freeze the same blocks each vacuum of the
  // relation.
  randseed = pg_prng_uint32(pg_global_prng_state);
  vacrel.next_eager_scan_region_start = randseed % EAGER_SCAN_REGION_SIZE;
  vacrel.eager_scan_max_fails_per_region = Math.trunc(params.max_eager_freeze_failure_rate * EAGER_SCAN_REGION_SIZE) >>> 0;
  // The first region will be smaller than subsequent regions. As such,
  // adjust the eager freeze failures tolerated for this region.
  first_region_ratio = Math.fround(Math.fround(1) - Math.fround(Math.fround(vacrel.next_eager_scan_region_start) / EAGER_SCAN_REGION_SIZE));
  vacrel.eager_scan_remaining_fails = Math.trunc(Math.fround(Math.fround(vacrel.eager_scan_max_fails_per_region) * first_region_ratio)) >>> 0;
}

/**
 * heap_vacuum_rel() -- perform VACUUM for one heap relation
 *
 *   This routine sets things up for and then calls lazy_scan_heap, where
 *   almost all work actually takes place.  Finalizes everything after call
 *   returns by managing relation truncation and updating rel's pg_class
 *   entry. (Also updates pg_class entries for any indexes that need it.)
 *
 *   At entry, we have already established a transaction and opened
 *   and locked the relation.
 */
export function heap_vacuum_rel(rel: RelationData, params: VacuumParams, bstrategy: BufferAccessStrategyData): void {
  let vacrel: LVRelState = null;
  let verbose: boolean = false;
  let instrument: boolean = false;
  let skipwithvm: boolean = false;
  const frozenxid_updated = [false];
  const minmulti_updated = [false];
  let orig_rel_pages: BlockNumber = 0;
  let new_rel_pages: BlockNumber = 0;
  const new_rel_allvisible = [0];
  const new_rel_allfrozen = [0];
  let starttime: TimestampTz = 0n;
  const startwalusage = setPlain(WalUsage.alloc(), pgWalUsage, 40);
  const startbufferusage = pgBufferUsage.$clone();
  let indnames: Arr<Ptr> = null;
  let dead_items_max_bytes: number = 0;
  verbose = (params.options & VACOPT_VERBOSE) !== 0;
  instrument = verbose || MyBackendType === B_AUTOVAC_WORKER && params.log_vacuum_min_duration >= 0;
  const ru0 = new PGRUsage();
  if (instrument) {
    pg_rusage_init(ru0);
  }
  // Used for instrumentation and stats report
  starttime = GetCurrentTimestamp();
  pgstat_progress_start_command(PROGRESS_COMMAND_VACUUM, rel.rd_id);
  if (MyBackendType === B_AUTOVAC_WORKER) {
    pgstat_progress_update_param(PROGRESS_VACUUM_STARTED_BY, BigInt(params.is_wraparound ? PROGRESS_VACUUM_STARTED_BY_AUTOVACUUM_WRAPAROUND : PROGRESS_VACUUM_STARTED_BY_AUTOVACUUM));
  } else {
    pgstat_progress_update_param(PROGRESS_VACUUM_STARTED_BY, 1n);
  }
  // Setup error traceback support for ereport() first.  The idea is to set
  // up an error context callback to display additional information on any
  // error during a vacuum.  During different phases of vacuum, we update
  // the state so that the error context callback always display current
  // information.
  //
  // Copy the names of heap rel into local memory for error reporting
  // purposes, too.  It isn't always safe to assume that we can get the name
  // of each rel.  It's convenient for code in lazy_scan_heap to always use
  // these temp copies.
  vacrel = new LVRelState();
  vacrel.dbname = get_database_name(MyDatabaseId);
  vacrel.relnamespace = get_namespace_name(rel.rd_rel.relnamespace);
  vacrel.relname = pstrdup(rel.rd_rel.relname.data);
  vacrel.indname = null;
  vacrel.phase = VACUUM_ERRCB_PHASE_UNKNOWN;
  vacrel.verbose = verbose;
  const errcallback = new ErrorContextCallback();
  errcallback.callback = vacuum_error_callback;
  errcallback.arg = vacrel;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // Set up high level stuff about rel and its indexes
  vacrel.rel = rel;
  vac_open_indexes(vacrel.rel, RowExclusiveLock, vacrel.nindexes$, vacrel.indrels$);
  vacrel.bstrategy = bstrategy;
  if (instrument && vacrel.nindexes > 0) {
    // Copy index names used by instrumentation (not error reporting)
    indnames = newArray(vacrel.nindexes, null);
    for (let i: number = 0; i < vacrel.nindexes; i++) {
      indnames[i] = pstrdup(vacrel.indrels[i].rd_rel.relname.data);
    }
  }
  // The index_cleanup param either disables index vacuuming and cleanup or
  // forces it to go ahead when we would otherwise apply the index bypass
  // optimization.  The default is 'auto', which leaves the final decision
  // up to lazy_vacuum().
  //
  // The truncate param allows user to avoid attempting relation truncation,
  // though it can't force truncation to happen.
  // While VacuumFailSafeActive is reset to false before calling this, we
  // still need to reset it here due to recursive calls.
  set_VacuumFailsafeActive(false);
  vacrel.consider_bypass_optimization = true;
  vacrel.do_index_vacuuming = true;
  vacrel.do_index_cleanup = true;
  vacrel.do_rel_truncate = params.truncate !== VACOPTVALUE_DISABLED;
  if (params.index_cleanup === VACOPTVALUE_DISABLED) {
    // Force disable index vacuuming up-front
    vacrel.do_index_vacuuming = false;
    vacrel.do_index_cleanup = false;
  } else if (params.index_cleanup === VACOPTVALUE_ENABLED) {
    // Force index vacuuming.  Note that failsafe can still bypass.
    vacrel.consider_bypass_optimization = false;
  } else {
    // Default/auto, make all decisions dynamically
  }
  // Initialize page counters explicitly (be tidy)
  vacrel.scanned_pages = 0;
  vacrel.scanned_new_pages = 0;
  vacrel.eager_scanned_pages = 0;
  vacrel.removed_pages = 0;
  vacrel.new_frozen_tuple_pages = 0;
  vacrel.lpdead_item_pages = 0;
  vacrel.missed_dead_pages = 0;
  vacrel.nonempty_pages = 0;
  // dead_items_alloc allocates vacrel->dead_items later on
  // Allocate/initialize output statistics state
  vacrel.new_rel_tuples = 0;
  vacrel.new_live_tuples = 0;
  vacrel.indstats = newArray(vacrel.nindexes, null);
  // Initialize remaining counters (be tidy)
  vacrel.num_index_scans = 0;
  vacrel.num_dead_items_resets = 0;
  vacrel.total_dead_items_bytes = 0;
  vacrel.tuples_deleted = 0n;
  vacrel.tuples_frozen = 0n;
  vacrel.lpdead_items = 0n;
  vacrel.live_tuples = 0n;
  vacrel.recently_dead_tuples = 0n;
  vacrel.missed_dead_tuples = 0n;
  vacrel.new_all_visible_pages = 0;
  vacrel.new_all_visible_all_frozen_pages = 0;
  vacrel.new_all_frozen_pages = 0;
  vacrel.worker_usage.nlaunched = 0;
  vacrel.worker_usage.nplanned = 0;
  vacrel.worker_usage.cleanup.nlaunched = 0;
  vacrel.worker_usage.cleanup.nplanned = 0;
  // Get cutoffs that determine which deleted tuples are considered DEAD,
  // not just RECENTLY_DEAD, and which XIDs/MXIDs to freeze.  Then determine
  // the extent of the blocks that we'll scan in lazy_scan_heap.  It has to
  // happen in this order to ensure that the OldestXmin cutoff field works
  // as an upper bound on the XIDs stored in the pages we'll actually scan
  // (NewRelfrozenXid tracking must never be allowed to miss unfrozen XIDs).
  //
  // Next acquire vistest, a related cutoff that's used in pruning.  We use
  // vistest in combination with OldestXmin to ensure that
  // heap_page_prune_and_freeze() always removes any deleted tuple whose
  // xmax is < OldestXmin.  lazy_scan_prune must never become confused about
  // whether a tuple should be frozen or removed.  (In the future we might
  // want to teach lazy_scan_prune to recompute vistest from time to time,
  // to increase the number of dead tuples it can prune away.)
  vacrel.aggressive = vacuum_get_cutoffs(rel, params, vacrel.cutoffs);
  vacrel.rel_pages = orig_rel_pages = RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM);
  vacrel.vistest = GlobalVisTestFor(rel);
  // Initialize state used to track oldest extant XID/MXID
  vacrel.NewRelfrozenXid = vacrel.cutoffs.OldestXmin;
  vacrel.NewRelminMxid = vacrel.cutoffs.OldestMxact;
  // Initialize state related to tracking all-visible page skipping. This is
  // very important to determine whether or not it is safe to advance the
  // relfrozenxid/relminmxid.
  vacrel.skippedallvis = false;
  skipwithvm = true;
  if (params.options & VACOPT_DISABLE_PAGE_SKIPPING) {
    // Force aggressive mode, and disable skipping blocks using the
    // visibility map (even those set all-frozen)
    vacrel.aggressive = true;
    skipwithvm = false;
  }
  vacrel.skipwithvm = skipwithvm;
  // Set up eager scan tracking state. This must happen after determining
  // whether or not the vacuum must be aggressive, because only normal
  // vacuums use the eager scan algorithm.
  heap_vacuum_eager_scan_setup(vacrel, params);
  // Report the vacuum mode: 'normal' or 'aggressive'
  pgstat_progress_update_param(PROGRESS_VACUUM_MODE, BigInt(vacrel.aggressive ? PROGRESS_VACUUM_MODE_AGGRESSIVE : PROGRESS_VACUUM_MODE_NORMAL));
  if (verbose) {
    if (vacrel.aggressive) {
      ereport(17, $c, 838, 'heap_vacuum_rel')?.(errmsg("aggressively vacuuming \"%s.%s.%s\"", vacrel.dbname, vacrel.relnamespace, vacrel.relname));
    } else {
      ereport(17, $c, 843, 'heap_vacuum_rel')?.(errmsg("vacuuming \"%s.%s.%s\"", vacrel.dbname, vacrel.relnamespace, vacrel.relname));
    }
  }
  // Allocate dead_items memory using dead_items_alloc.  This handles
  // parallel VACUUM initialization as part of allocating shared memory
  // space used for dead_items.  (But do a failsafe precheck first, to
  // ensure that parallel VACUUM won't be attempted at all when relfrozenxid
  // is already dangerously old.)
  lazy_check_wraparound_failsafe(vacrel);
  dead_items_alloc(vacrel, params.nworkers);
  // Used by tests to pause before parallel vacuum is launched, allowing
  // test code to modify configuration that the leader then propagates to
  // workers.
  if (MyBackendType === B_AUTOVAC_WORKER && vacrel.pvs !== null) {
    if (testing) {
      InjectionPointRun($("autovacuum-start-parallel-vacuum"), null);
    }
  }
  // Call lazy_scan_heap to perform all required heap pruning, index
  // vacuuming, and heap vacuuming (plus related processing)
  lazy_scan_heap(vacrel);
  // Save dead items max_bytes and update the memory usage statistics before
  // cleanup, they are freed in parallel vacuum cases during
  // dead_items_cleanup().
  dead_items_max_bytes = vacrel.dead_items_info.max_bytes;
  vacrel.total_dead_items_bytes += TidStoreMemoryUsage(vacrel.dead_items);
  // Free resources managed by dead_items_alloc.  This ends parallel mode in
  // passing when necessary.
  dead_items_cleanup(vacrel);
  // Update pg_class entries for each of rel's indexes where appropriate.
  //
  // Unlike the later update to rel's pg_class entry, this is not critical.
  // Maintains relpages/reltuples statistics used by the planner only.
  if (vacrel.do_index_cleanup) {
    update_relstats_all_indexes(vacrel);
  }
  // Done with rel's indexes
  vac_close_indexes(vacrel.nindexes, vacrel.indrels, NoLock);
  // Optionally truncate rel
  if (should_attempt_truncation(vacrel)) {
    lazy_truncate_heap(vacrel);
  }
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
  // Report that we are now doing final cleanup
  pgstat_progress_update_param(PROGRESS_VACUUM_PHASE, 6n);
  // Prepare to update rel's pg_class entry.
  //
  // Aggressive VACUUMs must always be able to advance relfrozenxid to a
  // value >= FreezeLimit, and relminmxid to a value >= MultiXactCutoff.
  // Non-aggressive VACUUMs may advance them by any amount, or not at all.
  if (vacrel.skippedallvis) {
    // Must keep original relfrozenxid in a non-aggressive VACUUM that
    // chose to skip an all-visible page range.  The state that tracks new
    // values will have missed unfrozen XIDs from the pages we skipped.
    vacrel.NewRelfrozenXid = InvalidTransactionId;
    vacrel.NewRelminMxid = InvalidMultiXactId;
  }
  // For safety, clamp relallvisible to be not more than what we're setting
  // pg_class.relpages to
  new_rel_pages = vacrel.rel_pages; // After possible rel truncation
  visibilitymap_count(rel, new_rel_allvisible, new_rel_allfrozen);
  if (new_rel_allvisible[0] > new_rel_pages) {
    new_rel_allvisible[0] = new_rel_pages;
  }
  // An all-frozen block _must_ be all-visible. As such, clamp the count of
  // all-frozen blocks to the count of all-visible blocks. This matches the
  // clamping of relallvisible above.
  if (new_rel_allfrozen[0] > new_rel_allvisible[0]) {
    new_rel_allfrozen[0] = new_rel_allvisible[0];
  }
  // Now actually update rel's pg_class entry.
  //
  // new_live_tuples can be -1 when VACUUM skipped nearly all initialized
  // pages and had no prior tuple-density estimate.
  vac_update_relstats(rel, new_rel_pages, vacrel.new_live_tuples, new_rel_allvisible[0], new_rel_allfrozen[0], vacrel.nindexes > 0, vacrel.NewRelfrozenXid, vacrel.NewRelminMxid, frozenxid_updated, minmulti_updated, false);
  // Report results to the cumulative stats system, too.
  //
  // Deliberately avoid telling the stats system about LP_DEAD items that
  // remain in the table due to VACUUM bypassing index and heap vacuuming.
  // ANALYZE will consider the remaining LP_DEAD items to be dead "tuples".
  // It seems like a good idea to err on the side of not vacuuming again too
  // soon in cases where the failsafe prevented significant amounts of heap
  // vacuuming.
  pgstat_report_vacuum(rel, Math.trunc(vacrel.new_live_tuples), Number(BigInt.asIntN(64, vacrel.recently_dead_tuples + vacrel.missed_dead_tuples)), starttime);
  pgstat_progress_end_command();
  if (instrument) {
    const endtime: TimestampTz = GetCurrentTimestamp();
    if (verbose || params.log_vacuum_min_duration === 0 || TimestampDifferenceExceeds(starttime, endtime, params.log_vacuum_min_duration)) {
      const secs_dur = [0];
      const usecs_dur = [0];
      let msgfmt: Ptr = null;
      let diff: number = 0;
      let read_rate: number = 0;
      let write_rate: number = 0;
      let total_blks_hit: bigint = 0n;
      let total_blks_read: bigint = 0n;
      let total_blks_dirtied: bigint = 0n;
      TimestampDifference(starttime, endtime, secs_dur, usecs_dur);
      const walusage = WalUsage.alloc();
      memset(walusage, 0, WalUsage.$size);
      WalUsageAccumDiff(walusage, pgWalUsage, startwalusage);
      const bufferusage = BufferUsage.alloc();
      memset(bufferusage, 0, BufferUsage.$size);
      BufferUsageAccumDiff(bufferusage, pgBufferUsage, startbufferusage);
      total_blks_hit = BigInt.asIntN(64, BigInt(bufferusage.shared_blks_hit) + BigInt(bufferusage.local_blks_hit));
      total_blks_read = BigInt.asIntN(64, BigInt(bufferusage.shared_blks_read) + BigInt(bufferusage.local_blks_read));
      total_blks_dirtied = BigInt.asIntN(64, BigInt(bufferusage.shared_blks_dirtied) + BigInt(bufferusage.local_blks_dirtied));
      const buf = new StringInfoData();
      initStringInfo(buf);
      if (verbose) {
        // Aggressiveness already reported earlier, in dedicated
        // VACUUM VERBOSE ereport
        msgfmt = $("finished vacuuming \"%s.%s.%s\": index scans: %d\n");
      } else if (params.is_wraparound) {
        // While it's possible for a VACUUM to be both is_wraparound
        // and !aggressive, that's just a corner-case -- is_wraparound
        // implies aggressive.  Produce distinct output for the corner
        // case all the same, just in case.
        if (vacrel.aggressive) {
          msgfmt = $("automatic aggressive vacuum to prevent wraparound of table \"%s.%s.%s\": index scans: %d\n");
        } else {
          msgfmt = $("automatic vacuum to prevent wraparound of table \"%s.%s.%s\": index scans: %d\n");
        }
      } else {
        if (vacrel.aggressive) {
          msgfmt = $("automatic aggressive vacuum of table \"%s.%s.%s\": index scans: %d\n");
        } else {
          msgfmt = $("automatic vacuum of table \"%s.%s.%s\": index scans: %d\n");
        }
      }
      appendStringInfo(buf, msgfmt, vacrel.dbname, vacrel.relnamespace, vacrel.relname, vacrel.num_index_scans);
      appendStringInfo(buf, "pages: %u removed, %u remain, %u scanned (%.2f%% of total), %u eagerly scanned\n", vacrel.removed_pages, new_rel_pages, vacrel.scanned_pages, orig_rel_pages === 0 ? 100 : 100 * vacrel.scanned_pages / orig_rel_pages, vacrel.eager_scanned_pages);
      appendStringInfo(buf, "tuples: %ld removed, %ld remain, %ld are dead but not yet removable\n", vacrel.tuples_deleted, BigInt(Math.trunc(vacrel.new_rel_tuples)), vacrel.recently_dead_tuples);
      if (vacrel.missed_dead_tuples > 0n) {
        appendStringInfo(buf, "tuples missed: %ld dead from %u pages not removed due to cleanup lock contention\n", vacrel.missed_dead_tuples, vacrel.missed_dead_pages);
      }
      diff = (ReadNextTransactionId() - vacrel.cutoffs.OldestXmin) >>> 0 | 0;
      appendStringInfo(buf, "removable cutoff: %u, which was %d XIDs old when operation ended\n", vacrel.cutoffs.OldestXmin, diff);
      if (frozenxid_updated[0]) {
        diff = (vacrel.NewRelfrozenXid - vacrel.cutoffs.relfrozenxid) >>> 0 | 0;
        appendStringInfo(buf, "new relfrozenxid: %u, which is %d XIDs ahead of previous value\n", vacrel.NewRelfrozenXid, diff);
      }
      if (minmulti_updated[0]) {
        diff = (vacrel.NewRelminMxid - vacrel.cutoffs.relminmxid) >>> 0 | 0;
        appendStringInfo(buf, "new relminmxid: %u, which is %d MXIDs ahead of previous value\n", vacrel.NewRelminMxid, diff);
      }
      appendStringInfo(buf, "frozen: %u pages from table (%.2f%% of total) had %ld tuples frozen\n", vacrel.new_frozen_tuple_pages, orig_rel_pages === 0 ? 100 : 100 * vacrel.new_frozen_tuple_pages / orig_rel_pages, vacrel.tuples_frozen);
      appendStringInfo(buf, "visibility map: %u pages set all-visible, %u pages set all-frozen (%u were all-visible)\n", vacrel.new_all_visible_pages, (vacrel.new_all_visible_all_frozen_pages + vacrel.new_all_frozen_pages) >>> 0, vacrel.new_all_frozen_pages);
      if (vacrel.do_index_vacuuming) {
        if (vacrel.nindexes === 0 || vacrel.num_index_scans === 0) {
          appendStringInfoString(buf, $("index scan not needed: "));
        } else {
          appendStringInfoString(buf, $("index scan needed: "));
        }
        msgfmt = $("%u pages from table (%.2f%% of total) had %ld dead item identifiers removed\n");
      } else {
        if (!VacuumFailsafeActive) {
          appendStringInfoString(buf, $("index scan bypassed: "));
        } else {
          appendStringInfoString(buf, $("index scan bypassed by failsafe: "));
        }
        msgfmt = $("%u pages from table (%.2f%% of total) have %ld dead item identifiers\n");
      }
      appendStringInfo(buf, msgfmt, vacrel.lpdead_item_pages, orig_rel_pages === 0 ? 100 : 100 * vacrel.lpdead_item_pages / orig_rel_pages, vacrel.lpdead_items);
      if (vacrel.worker_usage.nplanned > 0) {
        appendStringInfo(buf, "parallel workers: index vacuum: %d planned, %d launched in total\n", vacrel.worker_usage.nplanned, vacrel.worker_usage.nlaunched);
      }
      if (vacrel.worker_usage.cleanup.nplanned > 0) {
        appendStringInfo(buf, "parallel workers: index cleanup: %d planned, %d launched\n", vacrel.worker_usage.cleanup.nplanned, vacrel.worker_usage.cleanup.nlaunched);
      }
      for (let i: number = 0; i < vacrel.nindexes; i++) {
        const istat: IndexBulkDeleteResult = vacrel.indstats[i];
        if (istat === null) {
          continue;
        }
        appendStringInfo(buf, "index \"%s\": pages: %u in total, %u newly deleted, %u currently deleted, %u reusable\n", indnames[i], istat.num_pages, istat.pages_newly_deleted, istat.pages_deleted, istat.pages_free);
      }
      if (track_cost_delay_timing) {
        // We bypass the changecount mechanism because this value is
        // only updated by the calling process.  We also rely on the
        // above call to pgstat_progress_end_command() to not clear
        // the st_progress_param array.
        appendStringInfo(buf, "delay time: %.3f ms\n", Number(MyBEEntry.st_progress_param$at(PROGRESS_VACUUM_DELAY_TIME)) / 1000000);
      }
      if (track_io_timing) {
        // Take the timings from the same buffer usage delta as the
        // block counts, so that the parallel workers are included in
        // both.
        const read_ms: number = Number(pg_ticks_to_ns(bufferusage.shared_blk_read_time.ticks)) / 1000000 + Number(pg_ticks_to_ns(bufferusage.local_blk_read_time.ticks)) / 1000000;
        const write_ms: number = Number(pg_ticks_to_ns(bufferusage.shared_blk_write_time.ticks)) / 1000000 + Number(pg_ticks_to_ns(bufferusage.local_blk_write_time.ticks)) / 1000000;
        appendStringInfo(buf, "I/O timings: read: %.3f ms, write: %.3f ms\n", read_ms, write_ms);
      }
      if (secs_dur[0] > 0 || usecs_dur[0] > 0) {
        read_rate = BLCKSZ * Number(total_blks_read) / 1048576 / (secs_dur[0] + usecs_dur[0] / 1000000);
        write_rate = BLCKSZ * Number(total_blks_dirtied) / 1048576 / (secs_dur[0] + usecs_dur[0] / 1000000);
      }
      appendStringInfo(buf, "avg read rate: %.3f MB/s, avg write rate: %.3f MB/s\n", read_rate, write_rate);
      appendStringInfo(buf, "buffer usage: %ld hits, %ld reads, %ld dirtied\n", total_blks_hit, total_blks_read, total_blks_dirtied);
      appendStringInfo(buf, "WAL usage: %ld records, %ld full page images, %lu bytes, %lu full page image bytes, %ld buffers full\n", walusage.wal_records, walusage.wal_fpi, walusage.wal_bytes, walusage.wal_fpi_bytes, walusage.wal_buffers_full);
      // Report the dead items memory usage.
      //
      // The num_dead_items_resets counter increases when we reset the
      // collected dead items, so the counter is non-zero if at least
      // one dead items are collected, even if index vacuuming is
      // disabled.
      appendStringInfo(buf, vacrel.num_dead_items_resets === 1 ? "memory usage: dead item storage %.2f MB accumulated across %d reset (limit %.2f MB each)\n" : "memory usage: dead item storage %.2f MB accumulated across %d resets (limit %.2f MB each)\n", vacrel.total_dead_items_bytes / 1048576, vacrel.num_dead_items_resets, dead_items_max_bytes / 1048576);
      appendStringInfo(buf, "system usage: %s", pg_rusage_show(ru0));
      ereport(verbose ? 17 : 15, $c, 1226, 'heap_vacuum_rel')?.(errmsg_internal("%s", buf.data));
      pfree(buf.data);
    }
  }
  // Cleanup index statistics and index names
  for (let i: number = 0; i < vacrel.nindexes; i++) {
    if (vacrel.indstats[i]) {
      pfree(vacrel.indstats[i]);
    }
    if (instrument) {
      pfree(indnames[i]);
    }
  }
}

/**
 * lazy_scan_heap() -- workhorse function for VACUUM
 *
 *   This routine prunes each page in the heap, and considers the need to
 *   freeze remaining tuples with storage (not including pages that can be
 *   skipped using the visibility map).  Also performs related maintenance
 *   of the FSM and visibility map.  These steps all take place during an
 *   initial pass over the target heap relation.
 *
 *   Also invokes lazy_vacuum_all_indexes to vacuum indexes, which largely
 *   consists of deleting index tuples that point to LP_DEAD items left in
 *   heap pages following pruning.  Earlier initial pass over the heap will
 *   have collected the TIDs whose index tuples need to be removed.
 *
 *   Finally, invokes lazy_vacuum_heap_rel to vacuum heap pages, which
 *   largely consists of marking LP_DEAD items (from vacrel->dead_items)
 *   as LP_UNUSED.  This has to happen in a second, final pass over the
 *   heap, to preserve a basic invariant that all index AMs rely on: no
 *   extant index tuple can ever be allowed to contain a TID that points to
 *   an LP_UNUSED line pointer in the heap.  We must disallow premature
 *   recycling of line pointers to avoid index scans that get confused
 *   about which TID points to which tuple immediately after recycling.
 *   (Actually, this isn't a concern when target heap relation happens to
 *   have no indexes, which allows us to safely apply the one-pass strategy
 *   as an optimization).
 *
 *   In practice we often have enough space to fit all TIDs, and so won't
 *   need to call lazy_vacuum more than once, after our initial pass over
 *   the heap has totally finished.  Otherwise things are slightly more
 *   complicated: our "initial pass" over the heap applies only to those
 *   pages that were pruned before we needed to call lazy_vacuum, and our
 *   "final pass" over the heap only vacuums these same heap pages.
 *   However, we process indexes in full every time lazy_vacuum is called,
 *   which makes index processing very inefficient when memory is in short
 *   supply.
 */
export function lazy_scan_heap(vacrel: LVRelState): void {
  let stream: ReadStream = null;
  const rel_pages: BlockNumber = vacrel.rel_pages;
  let blkno: BlockNumber = 0;
  let next_fsm_block_to_vacuum: BlockNumber = 0;
  const orig_eager_scan_success_limit: BlockNumber = vacrel.eager_scan_remaining_successes; // for logging
  const vmbuffer = [InvalidBuffer];
  let strategy_cleared: boolean = false;
  const initprog_val = new BigInt64Array(3);
  // Report that we're scanning the heap, advertising total # of blocks
  initprog_val[0] = 1n;
  initprog_val[1] = BigInt(rel_pages);
  initprog_val[2] = BigInt(vacrel.dead_items_info.max_bytes);
  const initprog_index = new Int32Array([PROGRESS_VACUUM_PHASE, PROGRESS_VACUUM_TOTAL_HEAP_BLKS, PROGRESS_VACUUM_MAX_DEAD_TUPLE_BYTES]);
  pgstat_progress_update_multi_param(3, initprog_index, initprog_val);
  // Initialize for the first heap_vac_scan_next_block() call
  vacrel.current_block = InvalidBlockNumber;
  vacrel.next_unskippable_block = InvalidBlockNumber;
  vacrel.next_unskippable_eager_scanned = false;
  vacrel.next_unskippable_vmbuffer = InvalidBuffer;
  // Set up the read stream for vacuum's first pass through the heap.
  //
  // This could be made safe for READ_STREAM_USE_BATCHING, but only with
  // explicit work in heap_vac_scan_next_block.
  stream = read_stream_begin_relation(READ_STREAM_MAINTENANCE, vacrel.bstrategy, vacrel.rel, MAIN_FORKNUM, heap_vac_scan_next_block, vacrel, 1);
  while (true) {
    let buf: Buffer = 0;
    let page: Ptr = null;
    let was_eager_scanned: boolean = false;
    let ndeleted: number = 0;
    const has_lpdead_items = [false];
    const per_buffer_data = [null] as Arr<any>;
    const vm_page_frozen = [false];
    let got_cleanup_lock: boolean = false;
    vacuum_delay_point(false);
    // Regularly check if wraparound failsafe should trigger.
    //
    // There is a similar check inside lazy_vacuum_all_indexes(), but
    // relfrozenxid might start to look dangerously old before we reach
    // that point.  This check also provides failsafe coverage for the
    // one-pass strategy, and the two-pass strategy with the index_cleanup
    // param set to 'off'.
    if (vacrel.scanned_pages > 0 && vacrel.scanned_pages % FAILSAFE_EVERY_PAGES === 0) {
      lazy_check_wraparound_failsafe(vacrel);
    }
    // Consider if we definitely have enough space to process TIDs on page
    // already.  If we are close to overrunning the available space for
    // dead_items TIDs, pause and do a cycle of vacuuming before we tackle
    // this page. However, let's force at least one page-worth of tuples
    // to be stored as to ensure we do at least some work when the memory
    // configured is so low that we run out before storing anything.
    if (vacrel.dead_items_info.num_items > 0n && TidStoreMemoryUsage(vacrel.dead_items) > vacrel.dead_items_info.max_bytes) {
      // Before beginning index vacuuming, we release any pin we may
      // hold on the visibility map page.  This isn't necessary for
      // correctness, but we do it anyway to avoid holding the pin
      // across a lengthy, unrelated operation.
      if (BufferIsValid(vmbuffer[0])) {
        ReleaseBuffer(vmbuffer[0]);
        vmbuffer[0] = InvalidBuffer;
      }
      // Perform a round of index and heap vacuuming
      vacrel.consider_bypass_optimization = false;
      lazy_vacuum(vacrel);
      // Vacuum the Free Space Map to make newly-freed space visible on
      // upper-level FSM pages. Note that blkno is the previously
      // processed block.
      FreeSpaceMapVacuumRange(vacrel.rel, next_fsm_block_to_vacuum, (blkno + 1) >>> 0);
      next_fsm_block_to_vacuum = blkno;
      // Report that we are once again scanning the heap
      pgstat_progress_update_param(PROGRESS_VACUUM_PHASE, 1n);
    }
    // If the wraparound failsafe has engaged -- either via the check
    // above or during index vacuuming invoked from this loop -- stop
    // using the buffer access strategy so that the rest of the vacuum may
    // use all of shared buffers. Failsafe mode stays engaged once
    // triggered, so we only need to do this once.
    if (VacuumFailsafeActive && !strategy_cleared) {
      read_stream_clear_strategy(stream);
      strategy_cleared = true;
    }
    buf = read_stream_next_buffer(stream, per_buffer_data);
    // The relation is exhausted.
    if (!BufferIsValid(buf)) {
      break;
    }
    was_eager_scanned = asArr(per_buffer_data[0], "bool")[0];
    CheckBufferIsPinnedOnce(buf);
    page = BufferGetPage(buf);
    blkno = BufferGetBlockNumber(buf);
    vacrel.scanned_pages = (vacrel.scanned_pages + 1) >>> 0;
    if (was_eager_scanned) {
      vacrel.eager_scanned_pages = (vacrel.eager_scanned_pages + 1) >>> 0;
    }
    // Report as block scanned, update error traceback information
    pgstat_progress_update_param(PROGRESS_VACUUM_HEAP_BLKS_SCANNED, BigInt(blkno));
    update_vacuum_error_info(vacrel, null, VACUUM_ERRCB_PHASE_SCAN_HEAP, blkno, InvalidOffsetNumber);
    // Pin the visibility map page in case we need to mark the page
    // all-visible.  In most cases this will be very cheap, because we'll
    // already have the correct page pinned anyway.
    visibilitymap_pin(vacrel.rel, blkno, vmbuffer);
    // We need a buffer cleanup lock to prune HOT chains and defragment
    // the page in lazy_scan_prune.  But when it's not possible to acquire
    // a cleanup lock right away, we may be able to settle for reduced
    // processing using lazy_scan_noprune.
    got_cleanup_lock = ConditionalLockBufferForCleanup(buf);
    if (!got_cleanup_lock) {
      LockBuffer(buf, BUFFER_LOCK_SHARE);
    }
    // Check for new or empty pages before lazy_scan_[no]prune call
    if (lazy_scan_new_or_empty(vacrel, buf, blkno, page, !got_cleanup_lock, vmbuffer[0])) {
      // Processed as new/empty page (lock and pin released)
      continue;
    }
    // If we didn't get the cleanup lock, we can still collect LP_DEAD
    // items in the dead_items area for later vacuuming, count live and
    // recently dead tuples for vacuum logging, and determine if this
    // block could later be truncated. If we encounter any xid/mxids that
    // require advancing the relfrozenxid/relminxid, we'll have to wait
    // for a cleanup lock and call lazy_scan_prune().
    if (!got_cleanup_lock && !lazy_scan_noprune(vacrel, buf, blkno, page, has_lpdead_items)) {
      // lazy_scan_noprune could not do all required processing.  Wait
      // for a cleanup lock, and call lazy_scan_prune in the usual way.
      LockBuffer(buf, BUFFER_LOCK_UNLOCK);
      LockBufferForCleanup(buf);
      got_cleanup_lock = true;
    }
    // If we have a cleanup lock, we must now prune, freeze, and count
    // tuples. We may have acquired the cleanup lock originally, or we may
    // have gone back and acquired it after lazy_scan_noprune() returned
    // false. Either way, the page hasn't been processed yet.
    //
    // Like lazy_scan_noprune(), lazy_scan_prune() will count
    // recently_dead_tuples and live tuples for vacuum logging, determine
    // if the block can later be truncated, and accumulate the details of
    // remaining LP_DEAD line pointers on the page into dead_items. These
    // dead items include those pruned by lazy_scan_prune() as well as
    // line pointers previously marked LP_DEAD.
    if (got_cleanup_lock) {
      ndeleted = lazy_scan_prune(vacrel, buf, blkno, page, vmbuffer[0], has_lpdead_items, vm_page_frozen);
    }
    // Count an eagerly scanned page as a failure or a success.
    //
    // Only lazy_scan_prune() freezes pages, so if we didn't get the
    // cleanup lock, we won't have frozen the page. However, we only count
    // pages that were too new to require freezing as eager freeze
    // failures.
    //
    // We could gather more information from lazy_scan_noprune() about
    // whether or not there were tuples with XIDs or MXIDs older than the
    // FreezeLimit or MultiXactCutoff. However, for simplicity, we simply
    // exclude pages skipped due to cleanup lock contention from eager
    // freeze algorithm caps.
    if (got_cleanup_lock && was_eager_scanned) {
      // Aggressive vacuums do not eager scan.
      if (vm_page_frozen[0]) {
        if (vacrel.eager_scan_remaining_successes > 0) {
          vacrel.eager_scan_remaining_successes = (vacrel.eager_scan_remaining_successes - 1) >>> 0;
        }
        if (vacrel.eager_scan_remaining_successes === 0) {
          // Report only once that we disabled eager scanning. We
          // may eagerly read ahead blocks in excess of the success
          // or failure caps before attempting to freeze them, so we
          // could reach here even after disabling additional eager
          // scanning.
          if (vacrel.eager_scan_max_fails_per_region > 0) {
            ereport(vacrel.verbose ? 17 : 13, $c, 1522, 'lazy_scan_heap')?.(errmsg("disabling eager scanning after freezing %u eagerly scanned blocks of relation \"%s.%s.%s\"", orig_eager_scan_success_limit, vacrel.dbname, vacrel.relnamespace, vacrel.relname));
          }
          // If we hit our success cap, permanently disable eager
          // scanning by setting the other eager scan management
          // fields to their disabled values.
          vacrel.eager_scan_remaining_fails = 0;
          vacrel.next_eager_scan_region_start = InvalidBlockNumber;
          vacrel.eager_scan_max_fails_per_region = 0;
        }
      } else if (vacrel.eager_scan_remaining_fails > 0) {
        vacrel.eager_scan_remaining_fails = (vacrel.eager_scan_remaining_fails - 1) >>> 0;
      }
    }
    // Now drop the buffer lock and, potentially, update the FSM.
    //
    // Our goal is to update the freespace map the last time we touch the
    // page. If we'll process a block in the second pass, we may free up
    // additional space on the page, so it is better to update the FSM
    // after the second pass. If the relation has no indexes, or if index
    // vacuuming is disabled, there will be no second heap pass; if this
    // particular page has no dead items, the second heap pass will not
    // touch this page. So, in those cases, update the FSM now.
    //
    // Note: In corner cases, it's possible to miss updating the FSM
    // entirely. If index vacuuming is currently enabled, we'll skip the
    // FSM update now. But if failsafe mode is later activated, or there
    // are so few dead tuples that index vacuuming is bypassed, there will
    // also be no opportunity to update the FSM later, because we'll never
    // revisit this page. Since updating the FSM is desirable but not
    // absolutely required, that's OK.
    if (vacrel.nindexes === 0 || !vacrel.do_index_vacuuming || !has_lpdead_items[0]) {
      const freespace: number = PageGetHeapFreeSpace(page);
      UnlockReleaseBuffer(buf);
      RecordPageWithFreeSpace(vacrel.rel, blkno, freespace);
      // Periodically perform FSM vacuuming to make newly-freed space
      // visible on upper FSM pages. This is done after vacuuming if the
      // table has indexes. There will only be newly-freed space if we
      // held the cleanup lock and lazy_scan_prune() was called.
      if (got_cleanup_lock && vacrel.nindexes === 0 && ndeleted > 0 && (blkno - next_fsm_block_to_vacuum) >>> 0 >= VACUUM_FSM_EVERY_PAGES) {
        FreeSpaceMapVacuumRange(vacrel.rel, next_fsm_block_to_vacuum, blkno);
        next_fsm_block_to_vacuum = blkno;
      }
    } else {
      UnlockReleaseBuffer(buf);
    }
  }
  vacrel.blkno = InvalidBlockNumber;
  if (BufferIsValid(vmbuffer[0])) {
    ReleaseBuffer(vmbuffer[0]);
  }
  // Report that everything is now scanned. We never skip scanning the last
  // block in the relation, so we can pass rel_pages here.
  pgstat_progress_update_param(PROGRESS_VACUUM_HEAP_BLKS_SCANNED, BigInt(rel_pages));
  // now we can compute the new value for pg_class.reltuples
  vacrel.new_live_tuples = vac_estimate_reltuples(vacrel.rel, rel_pages, vacrel.scanned_pages, vacrel.scanned_new_pages, Number(vacrel.live_tuples));
  // Also compute the total number of surviving heap entries.  In the
  // (unlikely) scenario that new_live_tuples is -1, take it as zero.
  vacrel.new_rel_tuples = (vacrel.new_live_tuples > 0 ? vacrel.new_live_tuples : 0) + Number(vacrel.recently_dead_tuples) + Number(vacrel.missed_dead_tuples);
  read_stream_end(stream);
  // Do index vacuuming (call each index's ambulkdelete routine), then do
  // related heap vacuuming
  if (vacrel.dead_items_info.num_items > 0n) {
    lazy_vacuum(vacrel);
  }
  // Vacuum the remainder of the Free Space Map.  We must do this whether or
  // not there were indexes, and whether or not we bypassed index vacuuming.
  // We can pass rel_pages here because we never skip scanning the last
  // block of the relation.
  if (rel_pages > next_fsm_block_to_vacuum) {
    FreeSpaceMapVacuumRange(vacrel.rel, next_fsm_block_to_vacuum, rel_pages);
  }
  // report all blocks vacuumed
  pgstat_progress_update_param(PROGRESS_VACUUM_HEAP_BLKS_VACUUMED, BigInt(rel_pages));
  // Do final index cleanup (call each index's amvacuumcleanup routine)
  if (vacrel.nindexes > 0 && vacrel.do_index_cleanup) {
    lazy_cleanup_all_indexes(vacrel);
  }
}

/**
 * heap_vac_scan_next_block() -- read stream callback to get the next block
 * for vacuum to process
 *
 * Every time lazy_scan_heap() needs a new block to process during its first
 * phase, it invokes read_stream_next_buffer() with a stream set up to call
 * heap_vac_scan_next_block() to get the next block.
 *
 * heap_vac_scan_next_block() uses the visibility map, vacuum options, and
 * various thresholds to skip blocks which do not need to be processed and
 * returns the next block to process or InvalidBlockNumber if there are no
 * remaining blocks.
 *
 * The visibility status of the next block to process and whether or not it
 * was eager scanned is set in the per_buffer_data.
 *
 * callback_private_data contains a reference to the LVRelState, passed to the
 * read stream API during stream setup. The LVRelState is an in/out parameter
 * here (locally named `vacrel`). Vacuum options and information about the
 * relation are read from it. vacrel->skippedallvis is set if we skip a block
 * that's all-visible but not all-frozen (to ensure that we don't update
 * relfrozenxid in that case). vacrel also holds information about the next
 * unskippable block -- as bookkeeping for this function.
 */
export function heap_vac_scan_next_block(stream: ReadStream, callback_private_data: any, per_buffer_data: any): BlockNumber {
  let next_block: BlockNumber = 0;
  const vacrel: LVRelState = callback_private_data;
  // relies on InvalidBlockNumber + 1 overflowing to 0 on first call
  next_block = (vacrel.current_block + 1) >>> 0;
  // Have we reached the end of the relation?
  if (next_block >= vacrel.rel_pages) {
    if (BufferIsValid(vacrel.next_unskippable_vmbuffer)) {
      ReleaseBuffer(vacrel.next_unskippable_vmbuffer);
      vacrel.next_unskippable_vmbuffer = InvalidBuffer;
    }
    return InvalidBlockNumber;
  }
  // We must be in one of the three following states:
  if (next_block > vacrel.next_unskippable_block || vacrel.next_unskippable_block === InvalidBlockNumber) {
    // 1. We have just processed an unskippable block (or we're at the
    // beginning of the scan).  Find the next unskippable block using the
    // visibility map.
    const skipsallvis = [false];
    find_next_unskippable_block(vacrel, skipsallvis);
    // We now know the next block that we must process.  It can be the
    // next block after the one we just processed, or something further
    // ahead.  If it's further ahead, we can jump to it, but we choose to
    // do so only if we can skip at least SKIP_PAGES_THRESHOLD consecutive
    // pages.  Since we're reading sequentially, the OS should be doing
    // readahead for us, so there's no gain in skipping a page now and
    // then.  Skipping such a range might even discourage sequential
    // detection.
    //
    // This test also enables more frequent relfrozenxid advancement
    // during non-aggressive VACUUMs.  If the range has any all-visible
    // pages then skipping makes updating relfrozenxid unsafe, which is a
    // real downside.
    if ((vacrel.next_unskippable_block - next_block) >>> 0 >= SKIP_PAGES_THRESHOLD) {
      next_block = vacrel.next_unskippable_block;
      if (skipsallvis[0]) {
        vacrel.skippedallvis = true;
      }
    }
  }
  // Now we must be in one of the two remaining states:
  if (next_block < vacrel.next_unskippable_block) {
    // 2. We are processing a range of blocks that we could have skipped
    // but chose not to.  We know that they are all-visible in the VM,
    // otherwise they would've been unskippable.
    vacrel.current_block = next_block;
    // Block was not eager scanned
    asArr(per_buffer_data, "bool")[0] = false;
    return vacrel.current_block;
  } else {
    // 3. We reached the next unskippable block.  Process it.  On next
    // iteration, we will be back in state 1.
    vacrel.current_block = next_block;
    asArr(per_buffer_data, "bool")[0] = vacrel.next_unskippable_eager_scanned;
    return vacrel.current_block;
  }
}

/**
 * Find the next unskippable block in a vacuum scan using the visibility map.
 * The next unskippable block and its visibility information is updated in
 * vacrel.
 *
 * Note: our opinion of which blocks can be skipped can go stale immediately.
 * It's okay if caller "misses" a page whose all-visible or all-frozen marking
 * was concurrently cleared, though.  All that matters is that caller scan all
 * pages whose tuples might contain XIDs < OldestXmin, or MXIDs < OldestMxact.
 * (Actually, non-aggressive VACUUMs can choose to skip all-visible pages with
 * older XIDs/MXIDs.  The *skippedallvis flag will be set here when the choice
 * to skip such a range is actually made, making everything safe.)
 */
export function find_next_unskippable_block(vacrel: LVRelState, skipsallvis: Arr<boolean>): void {
  const rel_pages: BlockNumber = vacrel.rel_pages;
  let next_unskippable_block: BlockNumber = (vacrel.next_unskippable_block + 1) >>> 0;
  const next_unskippable_vmbuffer = [vacrel.next_unskippable_vmbuffer];
  let next_unskippable_eager_scanned: boolean = false;
  skipsallvis[0] = false;
  for (; ; next_unskippable_block++) {
    const mapbits: number = visibilitymap_get_status(vacrel.rel, next_unskippable_block, next_unskippable_vmbuffer);
    // At the start of each eager scan region, normal vacuums with eager
    // scanning enabled reset the failure counter, allowing vacuum to
    // resume eager scanning if it had been suspended in the previous
    // region.
    if (next_unskippable_block >= vacrel.next_eager_scan_region_start) {
      vacrel.eager_scan_remaining_fails = vacrel.eager_scan_max_fails_per_region;
      vacrel.next_eager_scan_region_start = (vacrel.next_eager_scan_region_start + EAGER_SCAN_REGION_SIZE) >>> 0;
    }
    // A block is unskippable if it is not all visible according to the
    // visibility map.
    if ((mapbits & VISIBILITYMAP_ALL_VISIBLE) === 0) {
      break;
    }
    // Caller must scan the last page to determine whether it has tuples
    // (caller must have the opportunity to set vacrel->nonempty_pages).
    // This rule avoids having lazy_truncate_heap() take access-exclusive
    // lock on rel to attempt a truncation that fails anyway, just because
    // there are tuples on the last page (it is likely that there will be
    // tuples on other nearby pages as well, but those can be skipped).
    //
    // Implement this by always treating the last block as unsafe to skip.
    if (next_unskippable_block === (rel_pages - 1) >>> 0) {
      break;
    }
    // DISABLE_PAGE_SKIPPING makes all skipping unsafe
    if (!vacrel.skipwithvm) {
      break;
    }
    // All-frozen pages cannot contain XIDs < OldestXmin (XIDs that aren't
    // already frozen by now), so this page can be skipped.
    if ((mapbits & VISIBILITYMAP_ALL_FROZEN) !== 0) {
      continue;
    }
    // Aggressive vacuums cannot skip any all-visible pages that are not
    // also all-frozen.
    if (vacrel.aggressive) {
      break;
    }
    // Normal vacuums with eager scanning enabled only skip all-visible
    // but not all-frozen pages if they have hit the failure limit for the
    // current eager scan region.
    if (vacrel.eager_scan_remaining_fails > 0) {
      next_unskippable_eager_scanned = true;
      break;
    }
    // All-visible blocks are safe to skip in a normal vacuum. But
    // remember that the final range contains such a block for later.
    skipsallvis[0] = true;
  }
  // write the local variables back to vacrel
  vacrel.next_unskippable_block = next_unskippable_block;
  vacrel.next_unskippable_eager_scanned = next_unskippable_eager_scanned;
  vacrel.next_unskippable_vmbuffer = next_unskippable_vmbuffer[0];
}

/**
 * lazy_scan_new_or_empty() -- lazy_scan_heap() new/empty page handling.
 *
 * Must call here to handle both new and empty pages before calling
 * lazy_scan_prune or lazy_scan_noprune, since they're not prepared to deal
 * with new or empty pages.
 *
 * It's necessary to consider new pages as a special case, since the rules for
 * maintaining the visibility map and FSM with empty pages are a little
 * different (though new pages can be truncated away during rel truncation).
 *
 * Empty pages are not really a special case -- they're just heap pages that
 * have no allocated tuples (including even LP_UNUSED items).  You might
 * wonder why we need to handle them here all the same.  It's only necessary
 * because of a corner-case involving a hard crash during heap relation
 * extension.  If we ever make relation-extension crash safe, then it should
 * no longer be necessary to deal with empty pages here (or new pages, for
 * that matter).
 *
 * Caller must hold at least a shared lock.  We might need to escalate the
 * lock in that case, so the type of lock caller holds needs to be specified
 * using 'sharelock' argument.
 *
 * Returns false in common case where caller should go on to call
 * lazy_scan_prune (or lazy_scan_noprune).  Otherwise returns true, indicating
 * that lazy_scan_heap is done processing the page, releasing lock on caller's
 * behalf.
 *
 * No vm_page_frozen output parameter (like that passed to lazy_scan_prune())
 * is passed here because neither empty nor new pages can be eagerly frozen.
 * New pages are never frozen. Empty pages are always set frozen in the VM at
 * the same time that they are set all-visible, and we don't eagerly scan
 * frozen pages.
 */
export function lazy_scan_new_or_empty(vacrel: LVRelState, buf: Buffer, blkno: BlockNumber, page: Ptr, sharelock: boolean, vmbuffer: Buffer): boolean {
  let freespace: number = 0;
  if (PageIsNew(page)) {
    vacrel.scanned_new_pages = (vacrel.scanned_new_pages + 1) >>> 0;
    // All-zeroes pages can be left over if either a backend extends the
    // relation by a single page, but crashes before the newly initialized
    // page has been written out, or when bulk-extending the relation
    // (which creates a number of empty pages at the tail end of the
    // relation), and then enters them into the FSM.
    //
    // Note we do not enter the page into the visibilitymap. That has the
    // downside that we repeatedly visit this page in subsequent vacuums,
    // but otherwise we'll never discover the space on a promoted standby.
    // The harm of repeated checking ought to normally not be too bad. The
    // space usually should be used at some point, otherwise there
    // wouldn't be any regular vacuums.
    //
    // Make sure these pages are in the FSM, to ensure they can be reused.
    // Do that by testing if there's any space recorded for the page. If
    // not, enter it. We do so after releasing the lock on the heap page,
    // the FSM is approximate, after all.
    UnlockReleaseBuffer(buf);
    if (GetRecordedFreeSpace(vacrel.rel, blkno) === 0) {
      freespace = BLCKSZ - SizeOfPageHeaderData;
      RecordPageWithFreeSpace(vacrel.rel, blkno, freespace);
    }
    return true;
  }
  if (PageIsEmpty(page)) {
    // It seems likely that caller will always be able to get a cleanup
    // lock on an empty page.  But don't take any chances -- escalate to
    // an exclusive lock (still don't need a cleanup lock, though).
    if (sharelock) {
      LockBuffer(buf, BUFFER_LOCK_UNLOCK);
      LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
      if (!PageIsEmpty(page)) {
        // page isn't new or empty -- keep lock and pin for now
        return false;
      }
    }
    // Already have a full cleanup lock (which is more than enough)
    // Unlike new pages, empty pages are always set all-visible and
    // all-frozen.
    if (!PageIsAllVisible(page)) {
      // Lock vmbuffer before entering critical section
      LockBuffer(vmbuffer, BUFFER_LOCK_EXCLUSIVE);
      set_CritSectionCount((CritSectionCount + 1) >>> 0);
      // mark buffer dirty before writing a WAL record
      MarkBufferDirty(buf);
      PageSetAllVisible(page);
      PageHeaderData.of(page).pd_prune_xid = 0;
      visibilitymap_set(blkno, vmbuffer, VISIBILITYMAP_ALL_VISIBLE | VISIBILITYMAP_ALL_FROZEN, setPlain(RelFileLocator.alloc(), vacrel.rel.rd_locator, 12));
      // Emit WAL for setting PD_ALL_VISIBLE on the heap page and
      // setting the VM.
      if (vacrel.rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || vacrel.rel.rd_createSubid === 0 && vacrel.rel.rd_firstRelfilelocatorSubid === 0)) {
        log_heap_prune_and_freeze(vacrel.rel, buf, vmbuffer, VISIBILITYMAP_ALL_VISIBLE | VISIBILITYMAP_ALL_FROZEN, InvalidTransactionId, false, PRUNE_VACUUM_SCAN, null, 0, null, 0, null, 0, null, 0);
      }
      // conflict xid
      // cleanup lock
      // reason
      set_CritSectionCount((CritSectionCount - 1) >>> 0);
      LockBuffer(vmbuffer, BUFFER_LOCK_UNLOCK);
      // Count the newly all-frozen pages for logging
      vacrel.new_all_visible_pages = (vacrel.new_all_visible_pages + 1) >>> 0;
      vacrel.new_all_visible_all_frozen_pages = (vacrel.new_all_visible_all_frozen_pages + 1) >>> 0;
    }
    freespace = PageGetHeapFreeSpace(page);
    UnlockReleaseBuffer(buf);
    RecordPageWithFreeSpace(vacrel.rel, blkno, freespace);
    return true;
  }
  // page isn't new or empty -- keep lock and pin
  return false;
}

/** qsort comparator for sorting OffsetNumbers */
export function cmpOffsetNumbers(a: any, b: any): number {
  return pg_cmp_u16(asArr(a, "u16")[0], asArr(b, "u16")[0]);
}

/**
 * lazy_scan_prune() -- lazy_scan_heap() pruning and freezing.
 *
 * Caller must hold pin and buffer cleanup lock on the buffer.
 *
 * vmbuffer is the buffer containing the VM block with visibility information
 * for the heap block, blkno.
 *
 * *has_lpdead_items is set to true or false depending on whether, upon return
 * from this function, any LP_DEAD items are still present on the page.
 *
 * *vm_page_frozen is set to true if the page is newly set all-frozen in the
 * VM. The caller currently only uses this for determining whether an eagerly
 * scanned page was successfully set all-frozen.
 *
 * Returns the number of tuples deleted from the page during HOT pruning.
 */
export function lazy_scan_prune(vacrel: LVRelState, buf: Buffer, blkno: BlockNumber, page: Ptr, vmbuffer: Buffer, has_lpdead_items: Arr<boolean>, vm_page_frozen: Arr<boolean>): number {
  const rel: RelationData = vacrel.rel;
  const params = new PruneFreezeParams();
  params.relation = rel;
  params.buffer = buf;
  params.vmbuffer = vmbuffer;
  params.reason = PRUNE_VACUUM_SCAN;
  params.options = HEAP_PAGE_PRUNE_FREEZE | HEAP_PAGE_PRUNE_SET_VM;
  params.vistest = vacrel.vistest;
  params.cutoffs = vacrel.cutoffs;
  // Prune all HOT-update chains and potentially freeze tuples on this page.
  //
  // If the relation has no indexes, we can immediately mark would-be dead
  // items LP_UNUSED.
  //
  // The number of tuples removed from the page is returned in
  // presult.ndeleted.  It should not be confused with presult.lpdead_items;
  // presult.lpdead_items's final value can be thought of as the number of
  // tuples that were deleted from indexes.
  //
  // We will update the VM after collecting LP_DEAD items and freezing
  // tuples. Pruning will have determined whether or not the page is
  // all-visible.
  if (vacrel.nindexes === 0) {
    params.options |= HEAP_PAGE_PRUNE_MARK_UNUSED_NOW;
  }
  // Allow skipping full inspection of pages that the VM indicates are
  // already all-frozen (which may be scanned due to SKIP_PAGES_THRESHOLD).
  // However, if DISABLE_PAGE_SKIPPING was specified, we can't trust the VM,
  // so we must examine the page to make sure it is truly all-frozen and fix
  // it otherwise.
  if (vacrel.skipwithvm) {
    params.options |= HEAP_PAGE_PRUNE_ALLOW_FAST_PATH;
  }
  const presult = new PruneFreezeResult();
  heap_page_prune_and_freeze(params, presult, vacrel.offnum$, vacrel.NewRelfrozenXid$, vacrel.NewRelminMxid$);
  if (presult.nfrozen > 0) {
    // We don't increment the new_frozen_tuple_pages instrumentation
    // counter when nfrozen == 0, since it only counts pages with newly
    // frozen tuples (don't confuse that with pages newly set all-frozen
    // in VM).
    vacrel.new_frozen_tuple_pages = (vacrel.new_frozen_tuple_pages + 1) >>> 0;
  }
  // Now save details of the LP_DEAD items from the page in vacrel
  if (presult.lpdead_items > 0) {
    vacrel.lpdead_item_pages = (vacrel.lpdead_item_pages + 1) >>> 0;
    // deadoffsets are collected incrementally in
    // heap_page_prune_and_freeze() as each dead line pointer is recorded,
    // with an indeterminate order, but dead_items_add requires them to be
    // sorted.
    pg_qsort(typed(presult.deadoffsets, "u16"), presult.lpdead_items, 2, cmpOffsetNumbers);
    dead_items_add(vacrel, blkno, presult.deadoffsets, presult.lpdead_items);
  }
  // Finally, add page-local counts to whole-VACUUM counts
  if (presult.newly_all_visible) {
    vacrel.new_all_visible_pages = (vacrel.new_all_visible_pages + 1) >>> 0;
  }
  if (presult.newly_all_visible_frozen) {
    vacrel.new_all_visible_all_frozen_pages = (vacrel.new_all_visible_all_frozen_pages + 1) >>> 0;
  }
  if (presult.newly_all_frozen) {
    vacrel.new_all_frozen_pages = (vacrel.new_all_frozen_pages + 1) >>> 0;
  }
  // Capture if the page was newly set frozen
  vm_page_frozen[0] = presult.newly_all_visible_frozen || presult.newly_all_frozen;
  vacrel.tuples_deleted = BigInt.asIntN(64, vacrel.tuples_deleted + BigInt(presult.ndeleted));
  vacrel.tuples_frozen = BigInt.asIntN(64, vacrel.tuples_frozen + BigInt(presult.nfrozen));
  vacrel.lpdead_items = BigInt.asIntN(64, vacrel.lpdead_items + BigInt(presult.lpdead_items));
  vacrel.live_tuples = BigInt.asIntN(64, vacrel.live_tuples + BigInt(presult.live_tuples));
  vacrel.recently_dead_tuples = BigInt.asIntN(64, vacrel.recently_dead_tuples + BigInt(presult.recently_dead_tuples));
  // Can't truncate this page
  if (presult.hastup) {
    vacrel.nonempty_pages = (blkno + 1) >>> 0;
  }
  // Did we find LP_DEAD items?
  has_lpdead_items[0] = presult.lpdead_items > 0;
  return presult.ndeleted;
}

/**
 * lazy_scan_noprune() -- lazy_scan_prune() without pruning or freezing
 *
 * Caller need only hold a pin and share lock on the buffer, unlike
 * lazy_scan_prune, which requires a full cleanup lock.  While pruning isn't
 * performed here, it's quite possible that an earlier opportunistic pruning
 * operation left LP_DEAD items behind.  We'll at least collect any such items
 * in dead_items for removal from indexes.
 *
 * For aggressive VACUUM callers, we may return false to indicate that a full
 * cleanup lock is required for processing by lazy_scan_prune.  This is only
 * necessary when the aggressive VACUUM needs to freeze some tuple XIDs from
 * one or more tuples on the page.  We always return true for non-aggressive
 * callers.
 *
 * If this function returns true, *has_lpdead_items gets set to true or false
 * depending on whether, upon return from this function, any LP_DEAD items are
 * present on the page. If this function returns false, *has_lpdead_items
 * is not updated.
 */
export function lazy_scan_noprune(vacrel: LVRelState, buf: Buffer, blkno: BlockNumber, page: Ptr, has_lpdead_items: Arr<boolean>): boolean {
  let offnum: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let lpdead_items: number = 0;
  let live_tuples: number = 0;
  let recently_dead_tuples: number = 0;
  let missed_dead_tuples: number = 0;
  let hastup: boolean = false;
  let tupleheader: HeapTupleHeaderData = null;
  const NoFreezePageRelfrozenXid = [vacrel.NewRelfrozenXid];
  const NoFreezePageRelminMxid = [vacrel.NewRelminMxid];
  hastup = false; // for now
  lpdead_items = 0;
  live_tuples = 0;
  recently_dead_tuples = 0;
  missed_dead_tuples = 0;
  maxoff = PageGetMaxOffsetNumber(page);
  const deadoffsets = numbers(Uint16Array, 291);
  for (offnum = FirstOffsetNumber; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
    let itemid: ItemIdData = null;
    vacrel.offnum = offnum;
    itemid = PageGetItemId(page, offnum);
    if (!((itemid.lp_flags | 0) !== 0)) {
      continue;
    }
    if ((itemid.lp_flags | 0) === 2) {
      hastup = true;
      continue;
    }
    if ((itemid.lp_flags | 0) === 3) {
      // Deliberately don't set hastup=true here.  See same point in
      // lazy_scan_prune for an explanation.
      deadoffsets[lpdead_items++] = offnum;
      continue;
    }
    hastup = true; // page prevents rel truncation
    tupleheader = HeapTupleHeaderData.of(PageGetItem(page, itemid));
    if (heap_tuple_should_freeze(tupleheader, vacrel.cutoffs, NoFreezePageRelfrozenXid, NoFreezePageRelminMxid)) {
      // Tuple with XID < FreezeLimit (or MXID < MultiXactCutoff)
      if (vacrel.aggressive) {
        // Aggressive VACUUMs must always be able to advance rel's
        // relfrozenxid to a value >= FreezeLimit (and be able to
        // advance rel's relminmxid to a value >= MultiXactCutoff).
        // The ongoing aggressive VACUUM won't be able to do that
        // unless it can freeze an XID (or MXID) from this tuple now.
        //
        // The only safe option is to have caller perform processing
        // of this page using lazy_scan_prune.  Caller might have to
        // wait a while for a cleanup lock, but it can't be helped.
        vacrel.offnum = InvalidOffsetNumber;
        return false;
      }
      // Non-aggressive VACUUMs are under no obligation to advance
      // relfrozenxid (even by one XID).  We can be much laxer here.
      //
      // Currently we always just accept an older final relfrozenxid
      // and/or relminmxid value.  We never make caller wait or work a
      // little harder, even when it likely makes sense to do so.
    }
    const tuple = new HeapTupleData();
    ItemPointerSet(tuple.t_self, blkno, offnum);
    tuple.t_data = HeapTupleHeaderData.of(PageGetItem(page, itemid));
    tuple.t_len = itemid.lp_len;
    tuple.t_tableOid = vacrel.rel.rd_id;
    switch (HeapTupleSatisfiesVacuum(tuple, vacrel.cutoffs.OldestXmin, buf)) {
      case HEAPTUPLE_DELETE_IN_PROGRESS:
      case HEAPTUPLE_LIVE:
        // Count both cases as live, just like lazy_scan_prune
        live_tuples++;
        break;
      case HEAPTUPLE_DEAD:
        // There is some useful work for pruning to do, that won't be
        // done due to failure to get a cleanup lock.
        missed_dead_tuples++;
        break;
      case HEAPTUPLE_RECENTLY_DEAD:
        // Count in recently_dead_tuples, just like lazy_scan_prune
        recently_dead_tuples++;
        break;
      case HEAPTUPLE_INSERT_IN_PROGRESS:
        // Do not count these rows as live, just like lazy_scan_prune
        break;
      default:
        throw elog(21, $c, 2307, 'lazy_scan_noprune')("unexpected HeapTupleSatisfiesVacuum result");
        break;
    }
  }
  vacrel.offnum = InvalidOffsetNumber;
  // By here we know for sure that caller can put off freezing and pruning
  // this particular page until the next VACUUM.  Remember its details now.
  // (lazy_scan_prune expects a clean slate, so we have to do this last.)
  vacrel.NewRelfrozenXid = NoFreezePageRelfrozenXid[0];
  vacrel.NewRelminMxid = NoFreezePageRelminMxid[0];
  // Save any LP_DEAD items found on the page in dead_items
  if (vacrel.nindexes === 0) {
    // Using one-pass strategy (since table has no indexes)
    if (lpdead_items > 0) {
      // Perfunctory handling for the corner case where a single pass
      // strategy VACUUM cannot get a cleanup lock, and it turns out
      // that there is one or more LP_DEAD items: just count the LP_DEAD
      // items as missed_dead_tuples instead. (This is a bit dishonest,
      // but it beats having to maintain specialized heap vacuuming code
      // forever, for vanishingly little benefit.)
      hastup = true;
      missed_dead_tuples += lpdead_items;
    }
  } else if (lpdead_items > 0) {
    // Page has LP_DEAD items, and so any references/TIDs that remain in
    // indexes will be deleted during index vacuuming (and then marked
    // LP_UNUSED in the heap)
    vacrel.lpdead_item_pages = (vacrel.lpdead_item_pages + 1) >>> 0;
    dead_items_add(vacrel, blkno, deadoffsets, lpdead_items);
    vacrel.lpdead_items = BigInt.asIntN(64, vacrel.lpdead_items + BigInt(lpdead_items));
  }
  // Finally, add relevant page-local counts to whole-VACUUM counts
  vacrel.live_tuples = BigInt.asIntN(64, vacrel.live_tuples + BigInt(live_tuples));
  vacrel.recently_dead_tuples = BigInt.asIntN(64, vacrel.recently_dead_tuples + BigInt(recently_dead_tuples));
  vacrel.missed_dead_tuples = BigInt.asIntN(64, vacrel.missed_dead_tuples + BigInt(missed_dead_tuples));
  if (missed_dead_tuples > 0) {
    vacrel.missed_dead_pages = (vacrel.missed_dead_pages + 1) >>> 0;
  }
  // Can't truncate this page
  if (hastup) {
    vacrel.nonempty_pages = (blkno + 1) >>> 0;
  }
  // Did we find LP_DEAD items?
  has_lpdead_items[0] = lpdead_items > 0;
  // Caller won't need to call lazy_scan_prune with same page
  return true;
}

/**
 * Main entry point for index vacuuming and heap vacuuming.
 *
 * Removes items collected in dead_items from table's indexes, then marks the
 * same items LP_UNUSED in the heap.  See the comments above lazy_scan_heap
 * for full details.
 *
 * Also empties dead_items, freeing up space for later TIDs.
 *
 * We may choose to bypass index vacuuming at this point, though only when the
 * ongoing VACUUM operation will definitely only have one index scan/round of
 * index vacuuming.
 */
export function lazy_vacuum(vacrel: LVRelState): void {
  let bypass: boolean = false;
  // Should not end up here with no indexes
  if (!vacrel.do_index_vacuuming) {
    dead_items_reset(vacrel);
    return;
  }
  // Consider bypassing index vacuuming (and heap vacuuming) entirely.
  //
  // We currently only do this in cases where the number of LP_DEAD items
  // for the entire VACUUM operation is close to zero.  This avoids sharp
  // discontinuities in the duration and overhead of successive VACUUM
  // operations that run against the same table with a fixed workload.
  // Ideally, successive VACUUM operations will behave as if there are
  // exactly zero LP_DEAD items in cases where there are close to zero.
  //
  // This is likely to be helpful with a table that is continually affected
  // by UPDATEs that can mostly apply the HOT optimization, but occasionally
  // have small aberrations that lead to just a few heap pages retaining
  // only one or two LP_DEAD items.  This is pretty common; even when the
  // DBA goes out of their way to make UPDATEs use HOT, it is practically
  // impossible to predict whether HOT will be applied in 100% of cases.
  // It's far easier to ensure that 99%+ of all UPDATEs against a table use
  // HOT through careful tuning.
  bypass = false;
  if (vacrel.consider_bypass_optimization && vacrel.rel_pages > 0) {
    let threshold: BlockNumber = 0;
    // This crossover point at which we'll start to do index vacuuming is
    // expressed as a percentage of the total number of heap pages in the
    // table that are known to have at least one LP_DEAD item.  This is
    // much more important than the total number of LP_DEAD items, since
    // it's a proxy for the number of heap pages whose visibility map bits
    // cannot be set on account of bypassing index and heap vacuuming.
    //
    // We apply one further precautionary test: the space currently used
    // to store the TIDs (TIDs that now all point to LP_DEAD items) must
    // not exceed 32MB.  This limits the risk that we will bypass index
    // vacuuming again and again until eventually there is a VACUUM whose
    // dead_items space is not CPU cache resident.
    //
    // We don't take any special steps to remember the LP_DEAD items (such
    // as counting them in our final update to the stats system) when the
    // optimization is applied.  Though the accounting used in analyze.c's
    // acquire_sample_rows() will recognize the same LP_DEAD items as dead
    // rows in its own stats report, that's okay. The discrepancy should
    // be negligible.  If this optimization is ever expanded to cover more
    // cases then this may need to be reconsidered.
    threshold = Math.trunc(vacrel.rel_pages * BYPASS_THRESHOLD_PAGES) >>> 0;
    bypass = vacrel.lpdead_item_pages < threshold && TidStoreMemoryUsage(vacrel.dead_items) < 33554432;
  }
  if (bypass) {
    // There are almost zero TIDs.  Behave as if there were precisely
    // zero: bypass index vacuuming, but do index cleanup.
    //
    // We expect that the ongoing VACUUM operation will finish very
    // quickly, so there is no point in considering speeding up as a
    // failsafe against wraparound failure. (Index cleanup is expected to
    // finish very quickly in cases where there were no ambulkdelete()
    // calls.)
    vacrel.do_index_vacuuming = false;
  } else if (lazy_vacuum_all_indexes(vacrel)) {
    // We successfully completed a round of index vacuuming.  Do related
    // heap vacuuming now.
    lazy_vacuum_heap_rel(vacrel);
  } else {
    // Failsafe case.
    //
    // We attempted index vacuuming, but didn't finish a full round/full
    // index scan.  This happens when relfrozenxid or relminmxid is too
    // far in the past.
    //
    // From this point on the VACUUM operation will do no further index
    // vacuuming or heap vacuuming.  This VACUUM operation won't end up
    // back here again.
  }
  // Forget the LP_DEAD items that we just vacuumed (or just decided to not
  // vacuum)
  dead_items_reset(vacrel);
}

/**
 * lazy_vacuum_all_indexes() -- Main entry for index vacuuming
 *
 * Returns true in the common case when all indexes were successfully
 * vacuumed.  Returns false in rare cases where we determined that the ongoing
 * VACUUM operation is at risk of taking too long to finish, leading to
 * wraparound failure.
 */
export function lazy_vacuum_all_indexes(vacrel: LVRelState): boolean {
  let allindexes: boolean = true;
  const old_live_tuples: number = vacrel.rel.rd_rel.reltuples;
  // Precheck for XID wraparound emergencies
  if (lazy_check_wraparound_failsafe(vacrel)) {
    // Wraparound emergency -- don't even start an index scan
    return false;
  }
  const progress_start_val = new BigInt64Array(2);
  // Report that we are now vacuuming indexes and the number of indexes to
  // vacuum.
  progress_start_val[0] = 2n;
  progress_start_val[1] = BigInt(vacrel.nindexes);
  const progress_start_index = new Int32Array([PROGRESS_VACUUM_PHASE, PROGRESS_VACUUM_INDEXES_TOTAL]);
  pgstat_progress_update_multi_param(2, progress_start_index, progress_start_val);
  if (vacrel.pvs === null) {
    for (let idx: number = 0; idx < vacrel.nindexes; idx++) {
      const indrel: RelationData = vacrel.indrels[idx];
      const istat: IndexBulkDeleteResult = vacrel.indstats[idx];
      vacrel.indstats[idx] = lazy_vacuum_one_index(indrel, istat, old_live_tuples, vacrel);
      // Report the number of indexes vacuumed
      pgstat_progress_update_param(PROGRESS_VACUUM_INDEXES_PROCESSED, BigInt(idx + 1));
      if (lazy_check_wraparound_failsafe(vacrel)) {
        // Wraparound emergency -- end current index scan
        allindexes = false;
        break;
      }
    }
  } else {
    // Outsource everything to parallel variant
    parallel_vacuum_bulkdel_all_indexes(vacrel.pvs, old_live_tuples, vacrel.num_index_scans, vacrel.worker_usage);
    // Do a postcheck to consider applying wraparound failsafe now.  Note
    // that parallel VACUUM only gets the precheck and this postcheck.
    if (lazy_check_wraparound_failsafe(vacrel)) {
      allindexes = false;
    }
  }
  // We delete all LP_DEAD items from the first heap pass in all indexes on
  // each call here (except calls where we choose to do the failsafe). This
  // makes the next call to lazy_vacuum_heap_rel() safe (except in the event
  // of the failsafe triggering, which prevents the next call from taking
  // place).
  // Increase and report the number of index scans.  Also, we reset
  // PROGRESS_VACUUM_INDEXES_TOTAL and PROGRESS_VACUUM_INDEXES_PROCESSED.
  //
  // We deliberately include the case where we started a round of bulk
  // deletes that we weren't able to finish due to the failsafe triggering.
  vacrel.num_index_scans++;
  const progress_end_val = new BigInt64Array(3);
  progress_end_val[0] = 0n;
  progress_end_val[1] = 0n;
  progress_end_val[2] = BigInt(vacrel.num_index_scans);
  const progress_end_index = new Int32Array([PROGRESS_VACUUM_INDEXES_TOTAL, PROGRESS_VACUUM_INDEXES_PROCESSED, PROGRESS_VACUUM_NUM_INDEX_VACUUMS]);
  pgstat_progress_update_multi_param(3, progress_end_index, progress_end_val);
  return allindexes;
}

/**
 * Read stream callback for vacuum's third phase (second pass over the heap).
 * Gets the next block from the TID store and returns it or InvalidBlockNumber
 * if there are no further blocks to vacuum.
 *
 * NB: Assumed to be safe to use with READ_STREAM_USE_BATCHING.
 */
export function vacuum_reap_lp_read_stream_next(stream: ReadStream, callback_private_data: any, per_buffer_data: any): BlockNumber {
  const iter: TidStoreIter = callback_private_data;
  let iter_result: TidStoreIterResult = null;
  iter_result = TidStoreIterateNext(iter);
  if (iter_result === null) {
    return InvalidBlockNumber;
  }
  // Save the TidStoreIterResult for later, so we can extract the offsets.
  // It is safe to copy the result, according to TidStoreIterateNext().
  copyAs(per_buffer_data, "any", iter_result, "mem", TidStoreIterResult.$size);
  return iter_result.blkno;
}

/**
 * lazy_vacuum_heap_rel() -- second pass over the heap for two pass strategy
 *
 * This routine marks LP_DEAD items in vacrel->dead_items as LP_UNUSED. Pages
 * that never had lazy_scan_prune record LP_DEAD items are not visited at all.
 *
 * We may also be able to truncate the line pointer array of the heap pages we
 * visit.  If there is a contiguous group of LP_UNUSED items at the end of the
 * array, it can be reclaimed as free space.  These LP_UNUSED items usually
 * start out as LP_DEAD items recorded by lazy_scan_prune (we set items from
 * each page to LP_UNUSED, and then consider if it's possible to truncate the
 * page's line pointer array).
 *
 * Note: the reason for doing this as a second pass is we cannot remove the
 * tuples until we've removed their index entries, and we want to process
 * index entry removal in batches as large as possible.
 */
export function lazy_vacuum_heap_rel(vacrel: LVRelState): void {
  let stream: ReadStream = null;
  let vacuumed_pages: BlockNumber = 0;
  const vmbuffer = [InvalidBuffer];
  let iter: TidStoreIter = null;
  // Report that we are now vacuuming the heap
  pgstat_progress_update_param(PROGRESS_VACUUM_PHASE, 3n);
  const saved_err_info = new LVSavedErrInfo();
  // Update error traceback information
  update_vacuum_error_info(vacrel, saved_err_info, VACUUM_ERRCB_PHASE_VACUUM_HEAP, InvalidBlockNumber, InvalidOffsetNumber);
  iter = TidStoreBeginIterate(vacrel.dead_items);
  // Set up the read stream for vacuum's second pass through the heap.
  //
  // It is safe to use batchmode, as vacuum_reap_lp_read_stream_next() does
  // not need to wait for IO and does not perform locking. Once we support
  // parallelism it should still be fine, as presumably the holder of locks
  // would never be blocked by IO while holding the lock.
  stream = read_stream_begin_relation(READ_STREAM_MAINTENANCE | READ_STREAM_USE_BATCHING, vacrel.bstrategy, vacrel.rel, MAIN_FORKNUM, vacuum_reap_lp_read_stream_next, iter, TidStoreIterResult.$size);
  while (true) {
    let blkno: BlockNumber = 0;
    let buf: Buffer = 0;
    let page: Ptr = null;
    const iter_result = [null] as Arr<TidStoreIterResult>;
    let freespace: number = 0;
    let num_offsets: number = 0;
    vacuum_delay_point(false);
    buf = read_stream_next_buffer(stream, viewRef(iter_result, TidStoreIterResult));
    // The relation is exhausted
    if (!BufferIsValid(buf)) {
      break;
    }
    vacrel.blkno = blkno = BufferGetBlockNumber(buf);
    const offsets = numbers(Uint16Array, 2048);
    num_offsets = TidStoreGetBlockOffsets(iter_result[0], offsets, 2048);
    // Pin the visibility map page in case we need to mark the page
    // all-visible.  In most cases this will be very cheap, because we'll
    // already have the correct page pinned anyway.
    visibilitymap_pin(vacrel.rel, blkno, vmbuffer);
    // We need a non-cleanup exclusive lock to mark dead_items unused
    LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
    lazy_vacuum_heap_page(vacrel, blkno, buf, offsets, num_offsets, vmbuffer[0]);
    // Now that we've vacuumed the page, record its available space
    page = BufferGetPage(buf);
    freespace = PageGetHeapFreeSpace(page);
    UnlockReleaseBuffer(buf);
    RecordPageWithFreeSpace(vacrel.rel, blkno, freespace);
    vacuumed_pages = (vacuumed_pages + 1) >>> 0;
  }
  read_stream_end(stream);
  TidStoreEndIterate(iter);
  vacrel.blkno = InvalidBlockNumber;
  if (BufferIsValid(vmbuffer[0])) {
    ReleaseBuffer(vmbuffer[0]);
  }
  // We set all LP_DEAD items from the first heap pass to LP_UNUSED during
  // the second heap pass.  No more, no less.
  ereport(13, $c, 2759, 'lazy_vacuum_heap_rel')?.(errmsg("table \"%s\": removed %ld dead item identifiers in %u pages", vacrel.relname, vacrel.dead_items_info.num_items, vacuumed_pages));
  // Revert to the previous phase information for error traceback
  restore_vacuum_error_info(vacrel, saved_err_info);
}

/**
 * lazy_vacuum_heap_page() -- free page's LP_DEAD items listed in the
 *             vacrel->dead_items store.
 *
 * Caller must have an exclusive buffer lock on the buffer (though a full
 * cleanup lock is also acceptable).  vmbuffer must be valid and already have
 * a pin on blkno's visibility map page.
 */
export function lazy_vacuum_heap_page(vacrel: LVRelState, blkno: BlockNumber, buffer: Buffer, deadoffsets: Arr<OffsetNumber>, num_offsets: number, vmbuffer: Buffer): void {
  const page: Ptr = BufferGetPage(buffer);
  let nunused: number = 0;
  const newest_live_xid = [0];
  let conflict_xid: TransactionId = InvalidTransactionId;
  const all_frozen = [false];
  let vmflags: number = 0;
  pgstat_progress_update_param(PROGRESS_VACUUM_HEAP_BLKS_VACUUMED, BigInt(blkno));
  const saved_err_info = new LVSavedErrInfo();
  // Update error traceback information
  update_vacuum_error_info(vacrel, saved_err_info, VACUUM_ERRCB_PHASE_VACUUM_HEAP, blkno, InvalidOffsetNumber);
  // Before marking dead items unused, check whether the page will become
  // all-visible once that change is applied. This lets us reap the tuples
  // and mark the page all-visible within the same critical section,
  // enabling both changes to be emitted in a single WAL record. Since the
  // visibility checks may perform I/O and allocate memory, they must be
  // done outside the critical section.
  if (heap_page_would_be_all_visible(vacrel.rel, buffer, vacrel.vistest, true, deadoffsets, num_offsets, all_frozen, newest_live_xid, vacrel.offnum$)) {
    vmflags |= VISIBILITYMAP_ALL_VISIBLE;
    if (all_frozen[0]) {
      vmflags |= VISIBILITYMAP_ALL_FROZEN;
    }
    // Take the lock on the vmbuffer before entering a critical section.
    // The heap page lock must also be held while updating the VM to
    // ensure consistency.
    LockBuffer(vmbuffer, BUFFER_LOCK_EXCLUSIVE);
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  const unused = numbers(Uint16Array, 291);
  for (let i: number = 0; i < num_offsets; i++) {
    let itemid: ItemIdData = null;
    const toff: OffsetNumber = deadoffsets[i];
    itemid = PageGetItemId(page, toff);
    itemid.lp_flags = 0, itemid.lp_off = 0, itemid.lp_len = 0;
    unused[nunused++] = toff;
  }
  // Attempt to truncate line pointer array now
  PageTruncateLinePointerArray(page);
  if ((vmflags & VISIBILITYMAP_VALID_BITS) !== 0) {
    // The page is guaranteed to have had dead line pointers, so we always
    // set PD_ALL_VISIBLE.
    PageSetAllVisible(page);
    PageHeaderData.of(page).pd_prune_xid = 0;
    visibilitymap_set(blkno, vmbuffer, vmflags, setPlain(RelFileLocator.alloc(), vacrel.rel.rd_locator, 12));
    conflict_xid = newest_live_xid[0];
  }
  // Mark buffer dirty before we write WAL.
  MarkBufferDirty(buffer);
  // XLOG stuff
  if (vacrel.rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || vacrel.rel.rd_createSubid === 0 && vacrel.rel.rd_firstRelfilelocatorSubid === 0)) {
    log_heap_prune_and_freeze(vacrel.rel, buffer, vmflags !== 0 ? vmbuffer : InvalidBuffer, vmflags, conflict_xid, false, PRUNE_VACUUM_CLEANUP, null, 0, null, 0, null, 0, unused, nunused);
    // no cleanup lock required
    // frozen
    // redirected
    // dead
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  if ((vmflags & VISIBILITYMAP_ALL_VISIBLE) !== 0) {
    // Count the newly set VM page for logging
    LockBuffer(vmbuffer, BUFFER_LOCK_UNLOCK);
    vacrel.new_all_visible_pages = (vacrel.new_all_visible_pages + 1) >>> 0;
    if (all_frozen[0]) {
      vacrel.new_all_visible_all_frozen_pages = (vacrel.new_all_visible_all_frozen_pages + 1) >>> 0;
    }
  }
  // Revert to the previous phase information for error traceback
  restore_vacuum_error_info(vacrel, saved_err_info);
}

/**
 * Trigger the failsafe to avoid wraparound failure when vacrel table has a
 * relfrozenxid and/or relminmxid that is dangerously far in the past.
 * Triggering the failsafe makes the ongoing VACUUM bypass any further index
 * vacuuming and heap vacuuming.  Truncating the heap is also bypassed.
 *
 * Any remaining work (work that VACUUM cannot just bypass) is typically sped
 * up when the failsafe triggers.  VACUUM stops applying any cost-based delay
 * that it started out with.
 *
 * Returns true when failsafe has been triggered.
 */
export function lazy_check_wraparound_failsafe(vacrel: LVRelState): boolean {
  // Don't warn more than once per VACUUM
  if (VacuumFailsafeActive) {
    return true;
  }
  if (vacuum_xid_failsafe_check(vacrel.cutoffs)) {
    set_VacuumFailsafeActive(true);
    // We abandon use of the strategy in failsafe mode to allow use of all
    // of shared buffers. vacrel->bstrategy is not the source of truth for
    // an ongoing heap scan, but clear it just for tidiness. Any ongoing
    // phase I heap scan has its own references to the strategy and clears
    // them separately (see lazy_scan_heap()). And none of the other
    // vacuum phases will read from vacrel->bstrategy once failsafe mode
    // is engaged. The phase I read stream clears the strategy references
    // held by the ReadBuffersOperations outside of this function because
    // lazy_check_wraparound_failsafe() may be called from any phase of
    // vacuum, including when the phase I stream is inactive.
    //
    // We assume the caller who allocated the memory for the
    // BufferAccessStrategy will free it.
    vacrel.bstrategy = null;
    // Disable index vacuuming, index cleanup, and heap rel truncation
    vacrel.do_index_vacuuming = false;
    vacrel.do_index_cleanup = false;
    vacrel.do_rel_truncate = false;
    const progress_val = new BigInt64Array([0n, 0n, 3n]);
    const progress_index = new Int32Array([PROGRESS_VACUUM_INDEXES_TOTAL, PROGRESS_VACUUM_INDEXES_PROCESSED, PROGRESS_VACUUM_MODE]);
    // Reset the progress counters and set the failsafe mode
    pgstat_progress_update_multi_param(3, progress_index, progress_val);
    ereport(19, $c, 2951, 'lazy_check_wraparound_failsafe')?.(errmsg("bypassing nonessential maintenance of table \"%s.%s.%s\" as a failsafe after %d index scans", vacrel.dbname, vacrel.relnamespace, vacrel.relname, vacrel.num_index_scans), errdetail("The table's relfrozenxid or relminmxid is too far in the past."), errhint("Consider increasing configuration parameter \"maintenance_work_mem\" or \"autovacuum_work_mem\".\nYou might also need to consider other ways for VACUUM to keep up with the allocation of transaction IDs."));
    // Stop applying cost limits from this point on
    set_VacuumCostActive(false);
    set_VacuumCostBalance(0);
    return true;
  }
  return false;
}

/** lazy_cleanup_all_indexes() -- cleanup all indexes of relation. */
export function lazy_cleanup_all_indexes(vacrel: LVRelState): void {
  const reltuples: number = vacrel.new_rel_tuples;
  const estimated_count: boolean = vacrel.scanned_pages < vacrel.rel_pages;
  const progress_start_val = new BigInt64Array(2);
  // Report that we are now cleaning up indexes and the number of indexes to
  // cleanup.
  progress_start_val[0] = 4n;
  progress_start_val[1] = BigInt(vacrel.nindexes);
  const progress_start_index = new Int32Array([PROGRESS_VACUUM_PHASE, PROGRESS_VACUUM_INDEXES_TOTAL]);
  pgstat_progress_update_multi_param(2, progress_start_index, progress_start_val);
  if (vacrel.pvs === null) {
    for (let idx: number = 0; idx < vacrel.nindexes; idx++) {
      const indrel: RelationData = vacrel.indrels[idx];
      const istat: IndexBulkDeleteResult = vacrel.indstats[idx];
      vacrel.indstats[idx] = lazy_cleanup_one_index(indrel, istat, reltuples, estimated_count, vacrel);
      // Report the number of indexes cleaned up
      pgstat_progress_update_param(PROGRESS_VACUUM_INDEXES_PROCESSED, BigInt(idx + 1));
    }
  } else {
    // Outsource everything to parallel variant
    parallel_vacuum_cleanup_all_indexes(vacrel.pvs, reltuples, vacrel.num_index_scans, estimated_count, vacrel.worker_usage.cleanup);
  }
  const progress_end_val = new BigInt64Array([0n, 0n]);
  const progress_end_index = new Int32Array([PROGRESS_VACUUM_INDEXES_TOTAL, PROGRESS_VACUUM_INDEXES_PROCESSED]);
  // Reset the progress counters
  pgstat_progress_update_multi_param(2, progress_end_index, progress_end_val);
}

/**
 * lazy_vacuum_one_index() -- vacuum index relation.
 *
 *   Delete all the index tuples containing a TID collected in
 *   vacrel->dead_items.  Also update running statistics. Exact
 *   details depend on index AM's ambulkdelete routine.
 *
 *   reltuples is the number of heap tuples to be passed to the
 *   bulkdelete callback.  It's always assumed to be estimated.
 *   See indexam.sgml for more info.
 *
 * Returns bulk delete stats derived from input stats
 */
export function lazy_vacuum_one_index(indrel: RelationData, istat: IndexBulkDeleteResult, reltuples: number, vacrel: LVRelState): IndexBulkDeleteResult {
  const ivinfo = new IndexVacuumInfo();
  ivinfo.index = indrel;
  ivinfo.heaprel = vacrel.rel;
  ivinfo.analyze_only = false;
  ivinfo.is_autovacuum = MyBackendType === B_AUTOVAC_WORKER;
  ivinfo.report_progress = false;
  ivinfo.estimated_count = true;
  ivinfo.message_level = DEBUG2;
  ivinfo.num_heap_tuples = reltuples;
  ivinfo.strategy = vacrel.bstrategy;
  // Update error traceback information.
  //
  // The index name is saved during this phase and restored immediately
  // after this phase.  See vacuum_error_callback.
  vacrel.indname = pstrdup(indrel.rd_rel.relname.data);
  const saved_err_info = new LVSavedErrInfo();
  update_vacuum_error_info(vacrel, saved_err_info, VACUUM_ERRCB_PHASE_VACUUM_INDEX, InvalidBlockNumber, InvalidOffsetNumber);
  // Do bulk deletion
  istat = vac_bulkdel_one_index(ivinfo, istat, vacrel.dead_items, vacrel.dead_items_info);
  // Revert to the previous phase information for error traceback
  restore_vacuum_error_info(vacrel, saved_err_info);
  pfree(vacrel.indname);
  vacrel.indname = null;
  return istat;
}

/**
 * lazy_cleanup_one_index() -- do post-vacuum cleanup for index relation.
 *
 *   Calls index AM's amvacuumcleanup routine.  reltuples is the number
 *   of heap tuples and estimated_count is true if reltuples is an
 *   estimated value.  See indexam.sgml for more info.
 *
 * Returns bulk delete stats derived from input stats
 */
export function lazy_cleanup_one_index(indrel: RelationData, istat: IndexBulkDeleteResult, reltuples: number, estimated_count: boolean, vacrel: LVRelState): IndexBulkDeleteResult {
  const ivinfo = new IndexVacuumInfo();
  ivinfo.index = indrel;
  ivinfo.heaprel = vacrel.rel;
  ivinfo.analyze_only = false;
  ivinfo.is_autovacuum = MyBackendType === B_AUTOVAC_WORKER;
  ivinfo.report_progress = false;
  ivinfo.estimated_count = estimated_count;
  ivinfo.message_level = DEBUG2;
  ivinfo.num_heap_tuples = reltuples;
  ivinfo.strategy = vacrel.bstrategy;
  // Update error traceback information.
  //
  // The index name is saved during this phase and restored immediately
  // after this phase.  See vacuum_error_callback.
  vacrel.indname = pstrdup(indrel.rd_rel.relname.data);
  const saved_err_info = new LVSavedErrInfo();
  update_vacuum_error_info(vacrel, saved_err_info, VACUUM_ERRCB_PHASE_INDEX_CLEANUP, InvalidBlockNumber, InvalidOffsetNumber);
  istat = vac_cleanup_one_index(ivinfo, istat);
  // Revert to the previous phase information for error traceback
  restore_vacuum_error_info(vacrel, saved_err_info);
  pfree(vacrel.indname);
  vacrel.indname = null;
  return istat;
}

/**
 * should_attempt_truncation - should we attempt to truncate the heap?
 *
 * Don't even think about it unless we have a shot at releasing a goodly
 * number of pages.  Otherwise, the time taken isn't worth it, mainly because
 * an AccessExclusive lock must be replayed on any hot standby, where it can
 * be particularly disruptive.
 *
 * Also don't attempt it if wraparound failsafe is in effect.  The entire
 * system might be refusing to allocate new XIDs at this point.  The system
 * definitely won't return to normal unless and until VACUUM actually advances
 * the oldest relfrozenxid -- which hasn't happened for target rel just yet.
 * If lazy_truncate_heap attempted to acquire an AccessExclusiveLock to
 * truncate the table under these circumstances, an XID exhaustion error might
 * make it impossible for VACUUM to fix the underlying XID exhaustion problem.
 * There is very little chance of truncation working out when the failsafe is
 * in effect in any case.  lazy_scan_prune makes the optimistic assumption
 * that any LP_DEAD items it encounters will always be LP_UNUSED by the time
 * we're called.
 */
export function should_attempt_truncation(vacrel: LVRelState): boolean {
  let possibly_freeable: BlockNumber = 0;
  if (!vacrel.do_rel_truncate || VacuumFailsafeActive) {
    return false;
  }
  possibly_freeable = (vacrel.rel_pages - vacrel.nonempty_pages) >>> 0;
  if (possibly_freeable > 0 && (possibly_freeable >= REL_TRUNCATE_MINIMUM || possibly_freeable >= (vacrel.rel_pages / REL_TRUNCATE_FRACTION) >>> 0)) {
    return true;
  }
  return false;
}

/** lazy_truncate_heap - try to truncate off any empty pages at the end */
export function lazy_truncate_heap(vacrel: LVRelState): void {
  let orig_rel_pages: BlockNumber = vacrel.rel_pages;
  let new_rel_pages: BlockNumber = 0;
  const lock_waiter_detected = [false];
  let lock_retry: number = 0;
  // Report that we are now truncating
  pgstat_progress_update_param(PROGRESS_VACUUM_PHASE, 5n);
  // Update error traceback information one last time
  update_vacuum_error_info(vacrel, null, VACUUM_ERRCB_PHASE_TRUNCATE, vacrel.nonempty_pages, InvalidOffsetNumber);
  // Loop until no more truncating can be done.
  do {
    // We need full exclusive lock on the relation in order to do
    // truncation. If we can't get it, give up rather than waiting --- we
    // don't want to block other backends, and we don't want to deadlock
    // (which is quite possible considering we already hold a lower-grade
    // lock).
    lock_waiter_detected[0] = false;
    lock_retry = 0;
    while (true) {
      if (ConditionalLockRelation(vacrel.rel, AccessExclusiveLock)) {
        break;
      }
      // Check for interrupts while trying to (re-)acquire the exclusive
      // lock.
      CHECK_FOR_INTERRUPTS();
      if (++lock_retry > Math.trunc(VACUUM_TRUNCATE_LOCK_TIMEOUT / VACUUM_TRUNCATE_LOCK_WAIT_INTERVAL)) {
        // We failed to establish the lock in the specified number of
        // retries. This means we give up truncating.
        ereport(vacrel.verbose ? 17 : 13, $c, 3220, 'lazy_truncate_heap')?.(errmsg("\"%s\": stopping truncate due to conflicting lock request", vacrel.relname));
        return;
      }
      WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, VACUUM_TRUNCATE_LOCK_WAIT_INTERVAL, WAIT_EVENT_VACUUM_TRUNCATE);
      ResetLatch(MyLatch);
    }
    // Now that we have exclusive lock, look to see if the rel has grown
    // whilst we were vacuuming with non-exclusive lock.  If so, give up;
    // the newly added pages presumably contain non-deletable tuples.
    new_rel_pages = RelationGetNumberOfBlocksInFork(vacrel.rel, MAIN_FORKNUM);
    if (new_rel_pages !== orig_rel_pages) {
      // Note: we intentionally don't update vacrel->rel_pages with the
      // new rel size here.  If we did, it would amount to assuming that
      // the new pages are empty, which is unlikely. Leaving the numbers
      // alone amounts to assuming that the new pages have the same
      // tuple density as existing ones, which is less unlikely.
      UnlockRelation(vacrel.rel, AccessExclusiveLock);
      return;
    }
    // Scan backwards from the end to verify that the end pages actually
    // contain no tuples.  This is *necessary*, not optional, because
    // other backends could have added tuples to these pages whilst we
    // were vacuuming.
    new_rel_pages = count_nondeletable_pages(vacrel, lock_waiter_detected);
    vacrel.blkno = new_rel_pages;
    if (new_rel_pages >= orig_rel_pages) {
      // can't do anything after all
      UnlockRelation(vacrel.rel, AccessExclusiveLock);
      return;
    }
    // Okay to truncate.
    RelationTruncate(vacrel.rel, new_rel_pages);
    // We can release the exclusive lock as soon as we have truncated.
    // Other backends can't safely access the relation until they have
    // processed the smgr invalidation that smgrtruncate sent out ... but
    // that should happen as part of standard invalidation processing once
    // they acquire lock on the relation.
    UnlockRelation(vacrel.rel, AccessExclusiveLock);
    // Update statistics.  Here, it *is* correct to adjust rel_pages
    // without also touching reltuples, since the tuple count wasn't
    // changed by the truncation.
    vacrel.removed_pages = (vacrel.removed_pages + ((orig_rel_pages - new_rel_pages) >>> 0)) >>> 0;
    vacrel.rel_pages = new_rel_pages;
    ereport(vacrel.verbose ? 17 : 13, $c, 3290, 'lazy_truncate_heap')?.(errmsg("table \"%s\": truncated %u to %u pages", vacrel.relname, orig_rel_pages, new_rel_pages));
    orig_rel_pages = new_rel_pages;
  } while (new_rel_pages > vacrel.nonempty_pages && lock_waiter_detected[0]);
}

/**
 * Rescan end pages to verify that they are (still) empty of tuples.
 *
 * Returns number of nondeletable pages (last nonempty page + 1).
 */
export function count_nondeletable_pages(vacrel: LVRelState, lock_waiter_detected: Arr<boolean>): BlockNumber {
  let blkno: BlockNumber = 0;
  let prefetchedUntil: BlockNumber = 0;
  let starttime = new instr_time();
  // Initialize the starttime if we check for conflicting lock requests
  starttime.$set(pg_get_ticks());
  // Start checking blocks at what we believe relation end to be and move
  // backwards.  (Strange coding of loop control is needed because blkno is
  // unsigned.)  To make the scan faster, we prefetch a few blocks at a time
  // in forward direction, so that OS-level readahead can kick in.
  blkno = vacrel.rel_pages;
  prefetchedUntil = InvalidBlockNumber;
  while (blkno > vacrel.nonempty_pages) {
    let buf: Buffer = 0;
    let page: Ptr = null;
    let offnum: OffsetNumber = 0;
    let maxoff: OffsetNumber = 0;
    let hastup: boolean = false;
    // Check if another process requests a lock on our relation. We are
    // holding an AccessExclusiveLock here, so they will be waiting. We
    // only do this once per VACUUM_TRUNCATE_LOCK_CHECK_INTERVAL, and we
    // only check if that interval has elapsed once every 32 blocks to
    // keep the number of system calls and actual shared lock table
    // lookups to a minimum.
    if (blkno % 32 === 0) {
      let currenttime = new instr_time();
      currenttime.$set(pg_get_ticks());
      let elapsed = new instr_time();
      elapsed.$set(currenttime);
      elapsed.ticks = BigInt.asIntN(64, elapsed.ticks - starttime.ticks);
      if (pg_ticks_to_ns(elapsed.ticks) / 1000n / 1000n >= 20n) {
        if (LockHasWaitersRelation(vacrel.rel, AccessExclusiveLock)) {
          ereport(vacrel.verbose ? 17 : 13, $c, 3353, 'count_nondeletable_pages')?.(errmsg("table \"%s\": suspending truncate due to conflicting lock request", vacrel.relname));
          lock_waiter_detected[0] = true;
          return blkno;
        }
        starttime.$set(currenttime);
      }
    }
    // We don't insert a vacuum delay point here, because we have an
    // exclusive lock on the table which we want to hold for as short a
    // time as possible.  We still need to check for interrupts however.
    CHECK_FOR_INTERRUPTS();
    blkno = (blkno - 1) >>> 0;
    // If we haven't prefetched this lot yet, do so now.
    if (prefetchedUntil > blkno) {
      let prefetchStart: BlockNumber = 0;
      let pblkno: BlockNumber = 0;
      prefetchStart = (blkno & 4294967264) >>> 0;
      for (pblkno = prefetchStart; pblkno <= blkno; pblkno++) {
        PrefetchBuffer(vacrel.rel, MAIN_FORKNUM, pblkno);
        CHECK_FOR_INTERRUPTS();
      }
      prefetchedUntil = prefetchStart;
    }
    buf = ReadBufferExtended(vacrel.rel, MAIN_FORKNUM, blkno, RBM_NORMAL, vacrel.bstrategy);
    // In this phase we only need shared access to the buffer
    LockBuffer(buf, BUFFER_LOCK_SHARE);
    page = BufferGetPage(buf);
    if (PageIsNew(page) || PageIsEmpty(page)) {
      UnlockReleaseBuffer(buf);
      continue;
    }
    hastup = false;
    maxoff = PageGetMaxOffsetNumber(page);
    for (offnum = FirstOffsetNumber; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
      let itemid: ItemIdData = null;
      itemid = PageGetItemId(page, offnum);
      // Note: any non-unused item should be taken as a reason to keep
      // this page.  Even an LP_DEAD item makes truncation unsafe, since
      // we must not have cleaned out its index entries.
      if ((itemid.lp_flags | 0) !== 0) {
        hastup = true;
        break;
        // can stop scanning
      }
    }
    // scan along page
    UnlockReleaseBuffer(buf);
    // Done scanning if we found a tuple here
    if (hastup) {
      return (blkno + 1) >>> 0;
    }
  }
  // If we fall out of the loop, all the previously-thought-to-be-empty
  // pages still are; we need not bother to look at the last known-nonempty
  // page.
  return vacrel.nonempty_pages;
}

/**
 * Allocate dead_items and dead_items_info (either using palloc, or in dynamic
 * shared memory). Sets both in vacrel for caller.
 *
 * Also handles parallel initialization as part of allocating dead_items in
 * DSM when required.
 */
export function dead_items_alloc(vacrel: LVRelState, nworkers: number): void {
  let dead_items_info: VacDeadItemsInfo = null;
  const vac_work_mem: number = MyBackendType === B_AUTOVAC_WORKER && autovacuum_work_mem !== -1 ? autovacuum_work_mem : maintenance_work_mem;
  // Initialize state for a parallel vacuum.  As of now, only one worker can
  // be used for an index, so we invoke parallelism only if there are at
  // least two indexes on a table.
  if (nworkers >= 0 && vacrel.nindexes > 1 && vacrel.do_index_vacuuming) {
    // Since parallel workers cannot access data in temporary tables, we
    // can't perform parallel vacuum on them.
    if (vacrel.rel.rd_rel.relpersistence === 116 /* 't' */) {
      // Give warning only if the user explicitly tries to perform a
      // parallel vacuum on the temporary table.
      if (nworkers > 0) {
        ereport(19, $c, 3472, 'dead_items_alloc')?.(errmsg("disabling parallel option of vacuum on \"%s\" --- cannot vacuum temporary tables in parallel", vacrel.relname));
      }
    } else {
      vacrel.pvs = parallel_vacuum_init(vacrel.rel, vacrel.indrels, vacrel.nindexes, nworkers, vac_work_mem, vacrel.verbose ? INFO : DEBUG2, vacrel.bstrategy);
    }
    // If parallel mode started, dead_items and dead_items_info spaces are
    // allocated in DSM.
    if (vacrel.pvs !== null) {
      vacrel.dead_items = parallel_vacuum_get_dead_items(vacrel.pvs, vacrel.dead_items_info$);
      return;
    }
  }
  // Serial VACUUM case. Allocate both dead_items and dead_items_info
  // locally.
  dead_items_info = VacDeadItemsInfo.palloc();
  dead_items_info.max_bytes = vac_work_mem * 1024;
  dead_items_info.num_items = 0n;
  vacrel.dead_items_info = dead_items_info;
  vacrel.dead_items = TidStoreCreateLocal(dead_items_info.max_bytes, true);
}

/** Add the given block number and offset numbers to dead_items. */
export function dead_items_add(vacrel: LVRelState, blkno: BlockNumber, offsets: Arr<OffsetNumber>, num_offsets: number): void {
  TidStoreSetBlockOffsets(vacrel.dead_items, blkno, offsets, num_offsets);
  vacrel.dead_items_info.num_items = BigInt.asIntN(64, vacrel.dead_items_info.num_items + BigInt(num_offsets));
  const prog_val = new BigInt64Array(2);
  // update the progress information
  prog_val[0] = vacrel.dead_items_info.num_items;
  prog_val[1] = BigInt(TidStoreMemoryUsage(vacrel.dead_items));
  const prog_index = new Int32Array([PROGRESS_VACUUM_NUM_DEAD_ITEM_IDS, PROGRESS_VACUUM_DEAD_TUPLE_BYTES]);
  pgstat_progress_update_multi_param(2, prog_index, prog_val);
}

/** Forget all collected dead items. */
export function dead_items_reset(vacrel: LVRelState): void {
  // Update statistics for dead items
  vacrel.num_dead_items_resets++;
  vacrel.total_dead_items_bytes += TidStoreMemoryUsage(vacrel.dead_items);
  if (vacrel.pvs !== null) {
    parallel_vacuum_reset_dead_items(vacrel.pvs);
    vacrel.dead_items = parallel_vacuum_get_dead_items(vacrel.pvs, vacrel.dead_items_info$);
    return;
  }
  // Recreate the tidstore with the same max_bytes limitation
  TidStoreDestroy(vacrel.dead_items);
  vacrel.dead_items = TidStoreCreateLocal(vacrel.dead_items_info.max_bytes, true);
  // Reset the counter
  vacrel.dead_items_info.num_items = 0n;
}

/** Perform cleanup for resources allocated in dead_items_alloc */
export function dead_items_cleanup(vacrel: LVRelState): void {
  if (vacrel.pvs === null) {
    // Don't bother with pfree here
    return;
  }
  // End parallel mode
  parallel_vacuum_end(vacrel.pvs, vacrel.indstats);
  vacrel.pvs = null;
}

/**
 * Check whether the heap page in buf is all-visible except for the dead
 * tuples referenced in the deadoffsets array.
 *
 * Vacuum uses this to check if a page would become all-visible after reaping
 * known dead tuples. This function does not remove the dead items.
 *
 * This cannot be called in a critical section, as the visibility checks may
 * perform IO and allocate memory.
 *
 * Returns true if the page is all-visible other than the provided
 * deadoffsets and false otherwise.
 *
 * vistest is used to determine visibility. If allow_update_vistest is true,
 * the boundaries of the GlobalVisState may be updated when checking the
 * visibility of the newest live XID on the page.
 *
 * Output parameters:
 *
 *  - *all_frozen: true if every tuple on the page is frozen
 *  - *newest_live_xid: newest xmin of live tuples on the page
 *  - *logging_offnum: OffsetNumber of current tuple being processed;
 *     used by vacuum's error callback system.
 *
 * Callers looking to verify that the page is already all-visible can call
 * heap_page_is_all_visible().
 *
 * This logic is closely related to heap_prune_record_unchanged_lp_normal().
 * If you modify this function, ensure consistency with that code. An
 * assertion cross-checks that both remain in agreement. Do not introduce new
 * side-effects.
 */
export function heap_page_would_be_all_visible(rel: RelationData, buf: Buffer, vistest: GlobalVisState, allow_update_vistest: boolean, deadoffsets: Arr<OffsetNumber>, ndeadoffsets: number, all_frozen: Arr<boolean>, newest_live_xid: Arr<TransactionId>, logging_offnum: Arr<OffsetNumber>): boolean {
  const page: Ptr = BufferGetPage(buf);
  const blockno: BlockNumber = BufferGetBlockNumber(buf);
  let offnum: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let all_visible: boolean = true;
  let matched_dead_count: number = 0;
  newest_live_xid[0] = InvalidTransactionId;
  all_frozen[0] = true;
  maxoff = PageGetMaxOffsetNumber(page);
  for (offnum = FirstOffsetNumber; offnum <= maxoff && all_visible; offnum = 1 + offnum & 0xffff) {
    let itemid: ItemIdData = null;
    const dead_after = [0];
    // Set the offset number so that we can display it along with any
    // error that occurred while processing this tuple.
    logging_offnum[0] = offnum;
    itemid = PageGetItemId(page, offnum);
    // Unused or redirect line pointers are of no interest
    if (!((itemid.lp_flags | 0) !== 0) || (itemid.lp_flags | 0) === 2) {
      continue;
    }
    const tuple = new HeapTupleData();
    ItemPointerSet(tuple.t_self, blockno, offnum);
    // Dead line pointers can have index pointers pointing to them. So
    // they can't be treated as visible
    if ((itemid.lp_flags | 0) === 3) {
      if (deadoffsets === null || matched_dead_count >= ndeadoffsets || deadoffsets[matched_dead_count] !== offnum) {
        all_frozen[0] = all_visible = false;
        break;
      }
      matched_dead_count++;
      continue;
    }
    tuple.t_data = HeapTupleHeaderData.of(PageGetItem(page, itemid));
    tuple.t_len = itemid.lp_len;
    tuple.t_tableOid = rel.rd_id;
    // Visibility checks may do IO or allocate memory
    switch (HeapTupleSatisfiesVacuumHorizon(tuple, buf, dead_after)) {
      case HEAPTUPLE_LIVE:
        {
          let xmin: TransactionId = 0;
          // Check heap_prune_record_unchanged_lp_normal comments
          if (!HeapTupleHeaderXminCommitted(tuple.t_data)) {
            all_visible = false;
            all_frozen[0] = false;
            break;
          }
          // The inserter definitely committed. But we don't know if
          // it is old enough that everyone sees it as committed.
          // Don't check that now.
          //
          // If we scan all tuples without finding one that prevents
          // the page from being all-visible, we then check whether
          // any snapshot still considers the newest XID on the page
          // to be running. In that case, the page is not considered
          // all-visible.
          xmin = HeapTupleHeaderGetXmin(tuple.t_data);
          // Track newest xmin on page.
          if (TransactionIdFollows(xmin, newest_live_xid[0]) && xmin >= 3) {
            newest_live_xid[0] = xmin;
          }
          // Check whether this tuple is already frozen or not
          if (all_visible && all_frozen[0] && heap_tuple_needs_eventual_freeze(tuple.t_data)) {
            all_frozen[0] = false;
          }
        }
        break;
      case HEAPTUPLE_DEAD:
      case HEAPTUPLE_RECENTLY_DEAD:
      case HEAPTUPLE_INSERT_IN_PROGRESS:
      case HEAPTUPLE_DELETE_IN_PROGRESS:
        {
          all_visible = false;
          all_frozen[0] = false;
          break;
        }
      default:
        throw elog(21, $c, 3761, 'heap_page_would_be_all_visible')("unexpected HeapTupleSatisfiesVacuum result");
        break;
    }
  }
  // scan along page
  // After processing all the live tuples on the page, if the newest xmin
  // among them may still be considered running by any snapshot, the page
  // cannot be all-visible.
  if (all_visible && newest_live_xid[0] >= 3 && GlobalVisTestXidConsideredRunning(vistest, newest_live_xid[0], allow_update_vistest)) {
    all_visible = false;
    all_frozen[0] = false;
  }
  // Clear the offset information once we have processed the given page.
  logging_offnum[0] = InvalidOffsetNumber;
  return all_visible;
}

/** Update index statistics in pg_class if the statistics are accurate. */
export function update_relstats_all_indexes(vacrel: LVRelState): void {
  const indrels: Arr<RelationData> = vacrel.indrels;
  const nindexes: number = vacrel.nindexes;
  const indstats: Arr<IndexBulkDeleteResult> = vacrel.indstats;
  for (let idx: number = 0; idx < nindexes; idx++) {
    const indrel: RelationData = indrels[idx];
    const istat: IndexBulkDeleteResult = indstats[idx];
    if (istat === null || istat.estimated_count) {
      continue;
    }
    // Update index statistics
    vac_update_relstats(indrel, istat.num_pages, istat.num_index_tuples, 0, 0, false, InvalidTransactionId, InvalidMultiXactId, null, null, false);
  }
}

/**
 * Error context callback for errors occurring during vacuum.  The error
 * context messages for index phases should match the messages set in parallel
 * vacuum.  If you change this function for those phases, change
 * parallel_vacuum_error_callback() as well.
 */
export function vacuum_error_callback(arg: any): void {
  const errinfo: LVRelState = arg;
  switch (errinfo.phase) {
    case VACUUM_ERRCB_PHASE_SCAN_HEAP:
      if (BlockNumberIsValid(errinfo.blkno)) {
        if (errinfo.offnum !== 0 && errinfo.offnum <= 2048) {
          errcontext_msg("while scanning block %u offset %u of relation \"%s.%s\"", errinfo.blkno, errinfo.offnum, errinfo.relnamespace, errinfo.relname);
        } else {
          errcontext_msg("while scanning block %u of relation \"%s.%s\"", errinfo.blkno, errinfo.relnamespace, errinfo.relname);
        }
      } else {
        errcontext_msg("while scanning relation \"%s.%s\"", errinfo.relnamespace, errinfo.relname);
      }
      break;
    case VACUUM_ERRCB_PHASE_VACUUM_HEAP:
      if (BlockNumberIsValid(errinfo.blkno)) {
        if (errinfo.offnum !== 0 && errinfo.offnum <= 2048) {
          errcontext_msg("while vacuuming block %u offset %u of relation \"%s.%s\"", errinfo.blkno, errinfo.offnum, errinfo.relnamespace, errinfo.relname);
        } else {
          errcontext_msg("while vacuuming block %u of relation \"%s.%s\"", errinfo.blkno, errinfo.relnamespace, errinfo.relname);
        }
      } else {
        errcontext_msg("while vacuuming relation \"%s.%s\"", errinfo.relnamespace, errinfo.relname);
      }
      break;
    case VACUUM_ERRCB_PHASE_VACUUM_INDEX:
      errcontext_msg("while vacuuming index \"%s\" of relation \"%s.%s\"", errinfo.indname, errinfo.relnamespace, errinfo.relname);
      break;
    case VACUUM_ERRCB_PHASE_INDEX_CLEANUP:
      errcontext_msg("while cleaning up index \"%s\" of relation \"%s.%s\"", errinfo.indname, errinfo.relnamespace, errinfo.relname);
      break;
    case VACUUM_ERRCB_PHASE_TRUNCATE:
      if (BlockNumberIsValid(errinfo.blkno)) {
        errcontext_msg("while truncating relation \"%s.%s\" to %u blocks", errinfo.relnamespace, errinfo.relname, errinfo.blkno);
      }
      break;
    case VACUUM_ERRCB_PHASE_UNKNOWN:
    default:
      return;
  }
  // do nothing; the errinfo may not be
  // initialized
}

/**
 * Updates the information required for vacuum error callback.  This also saves
 * the current information which can be later restored via restore_vacuum_error_info.
 */
export function update_vacuum_error_info(vacrel: LVRelState, saved_vacrel: LVSavedErrInfo, phase: number, blkno: BlockNumber, offnum: OffsetNumber): void {
  if (saved_vacrel) {
    saved_vacrel.offnum = vacrel.offnum;
    saved_vacrel.blkno = vacrel.blkno;
    saved_vacrel.phase = vacrel.phase;
  }
  vacrel.blkno = blkno;
  vacrel.offnum = offnum;
  vacrel.phase = phase >>> 0;
}

/** Restores the vacuum information saved via a prior call to update_vacuum_error_info. */
export function restore_vacuum_error_info(vacrel: LVRelState, saved_vacrel: LVSavedErrInfo): void {
  vacrel.blkno = saved_vacrel.blkno;
  vacrel.offnum = saved_vacrel.offnum;
  vacrel.phase = saved_vacrel.phase;
}
