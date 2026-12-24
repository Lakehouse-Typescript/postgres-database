// brin.c
//   Implementation of BRIN indexes for Postgres
//
// See src/backend/access/brin/README for details.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/brin/brin.c
//
// TODO
//   * ScalarArrayOpExpr (amsearcharray -> SK_SEARCHARRAY)
import { brin_can_do_samepage_update, brin_doinsert, brin_doupdate, brin_metapage_init, brin_page_cleanup } from './brin_pageops.ts';
import { brinGetTupleForHeapBlock, brinRevmapDesummarizeRange, brinRevmapInitialize, brinRevmapTerminate } from './brin_revmap.ts';
import { brin_copy_tuple, brin_deform_tuple, brin_form_placeholder_tuple, brin_form_tuple, brin_free_tuple, brin_memtuple_initialize, brin_new_memtuple } from './brin_tuple.ts';
import { brinvalidate } from './brin_validate.ts';
import { build_reloptions } from '../common/reloptions.ts';
import { RelationGetIndexScan } from '../index/genam.ts';
import { index_close, index_getprocinfo, index_open } from '../index/indexam.ts';
import { table_close, table_open } from '../table/table.ts';
import { table_beginscan_parallel, table_parallelscan_estimate, table_parallelscan_initialize } from '../table/tableam.ts';
import { CreateParallelContext, DestroyParallelContext, InitializeParallelDSM, LaunchParallelWorkers, ParallelWorkerNumber, WaitForParallelWorkersToAttach, WaitForParallelWorkersToFinish } from '../transam/parallel.ts';
import { EnterParallelMode, ExitParallelMode } from '../transam/xact.ts';
import { RecoveryInProgress, wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBuffer, XLogRegisterData, log_newpage_buffer } from '../transam/xloginsert.ts';
import { aclcheck_error, object_ownercheck } from '../../catalog/aclchk.ts';
import { BuildIndexInfo, IndexGetRelation } from '../../catalog/index.ts';
import { InstrAccumParallelQuery, InstrEndParallelQuery, InstrStartParallelQuery } from '../../executor/instrument.ts';
import { tbm_add_page } from '../../nodes/tidbitmap.ts';
import { AutoVacuumRequestWork } from '../../postmaster/autovacuum.ts';
import { block_range_read_stream_cb, read_stream_begin_relation, read_stream_end, read_stream_next_buffer } from '../../storage/aio/read_stream.ts';
import { BufferGetBlockNumber, ExtendBufferedRel, MarkBufferDirty, ReadBuffer, RelationGetNumberOfBlocksInFork, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { FreeSpaceMapVacuum, FreeSpaceMapVacuumRange, RecordPageWithFreeSpace } from '../../storage/freespace/freespace.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../../storage/ipc/shm_toc.ts';
import { ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariableSignal, ConditionVariableSleep } from '../../storage/lmgr/condition_variable.ts';
import { PageGetFreeSpace } from '../../storage/page/bufpage.ts';
import { debug_query_string, set_debug_query_string } from '../../tcop/postgres.ts';
import { pgstat_get_my_query_id, pgstat_report_activity, pgstat_report_query_id } from '../../utils/activity/backend_status.ts';
import { pgstat_assoc_relation } from '../../utils/activity/pgstat_relation.ts';
import { datumCopy } from '../../utils/adt/datum.ts';
import { brincostestimate } from '../../utils/adt/selfuncs.ts';
import { errcode, errhint, errmsg } from '../../utils/error/elog.ts';
import { DirectFunctionCall2Coll, FunctionCall1Coll, FunctionCall3Coll, FunctionCall4Coll, fmgr_info_copy } from '../../utils/fmgr/fmgr.ts';
import { CritSectionCount, maintenance_work_mem, set_CritSectionCount } from '../../utils/init/globals.ts';
import { GetUserId, GetUserIdAndSecContext, SetUserIdAndSecContext } from '../../utils/init/miscinit.ts';
import { AtEOXact_GUC, NewGUCNestLevel, RestrictSearchPath } from '../../utils/misc/guc.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { Sharedsort, tuplesort_attach_shared, tuplesort_end, tuplesort_estimate_shared, tuplesort_initialize_shared, tuplesort_performsort } from '../../utils/sort/tuplesort.ts';
import { tuplesort_begin_index_brin, tuplesort_getbrintuple, tuplesort_putbrintuple } from '../../utils/sort/tuplesortvariants.ts';
import { GetTransactionSnapshot, RegisterSnapshot, SnapshotAnyData, UnregisterSnapshot } from '../../utils/time/snapmgr.ts';
import { IndexAmRoutine } from '../../../include/access/amapi.ts';
import { BrinOptions } from '../../../include/access/brin.ts';
import { BRIN_LAST_OPTIONAL_PROCNUM, BRIN_PROCNUM_ADDVALUE, BRIN_PROCNUM_CONSISTENT, BRIN_PROCNUM_OPCINFO, BRIN_PROCNUM_OPTIONS, BRIN_PROCNUM_UNION, BrinDesc } from '../../../include/access/brin_internal.ts';
import { BRIN_CURRENT_VERSION, BRIN_METAPAGE_BLKNO, BrinMetaPageData } from '../../../include/access/brin_page.ts';
import { SizeOfBrinCreateIdx, XLOG_BRIN_CREATE_INDEX, xl_brin_createidx } from '../../../include/access/brin_xlog.ts';
import { IndexBuildResult, IndexBulkDeleteResult } from '../../../include/access/genam.ts';
import { RELOPT_KIND_BRIN, RELOPT_TYPE_BOOL, RELOPT_TYPE_INT, relopt_parse_elt } from '../../../include/access/reloptions.ts';
import { ParallelTableScanDescData } from '../../../include/access/relscan.ts';
import { RM_BRIN_ID } from '../../../include/access/rmgr.ts';
import { SK_ISNULL, SK_SEARCHNOTNULL, SK_SEARCHNULL, ScanKeyData } from '../../../include/access/skey.ts';
import { SO_NONE } from '../../../include/access/tableam.ts';
import { table_index_build_range_scan, table_index_build_scan } from '../../../include/access/tableam.inline.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD, REGBUF_WILL_INIT } from '../../../include/access/xloginsert.ts';
import { BRIN_AM_OID } from '../../../include/catalog/pg_am_d.ts';
import { RELKIND_INDEX, RelationRelationId } from '../../../include/catalog/pg_class_d.ts';
import { VACUUM_OPTION_PARALLEL_CLEANUP } from '../../../include/commands/vacuum.ts';
import { INIT_FORKNUM, MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { BufferUsage, WalUsage } from '../../../include/executor/instrument.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { SECURITY_RESTRICTED_OPERATION } from '../../../include/miscadmin.ts';
import { T_IndexAmRoutine } from '../../../include/nodes/nodes.ts';
import { OBJECT_INDEX } from '../../../include/nodes/parsenodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AVW_BRINSummarizeRange } from '../../../include/postmaster/autovacuum.ts';
import { InvalidBlockNumber, MaxBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK, BufferManagerRelation, EB_LOCK_FIRST, EB_SKIP_EXTENSION_LOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageGetContents, PageGetItemId, PageSetLSN } from '../../../include/storage/bufpage.inline.ts';
import { ConditionVariable } from '../../../include/storage/condition_variable.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { AccessExclusiveLock, AccessShareLock, RowExclusiveLock, ShareLock, ShareUpdateExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { BlockRangeReadStreamPrivate, READ_STREAM_FULL, READ_STREAM_MAINTENANCE, READ_STREAM_USE_BATCHING } from '../../../include/storage/read_stream.ts';
import { ACLCHECK_NOT_OWNER } from '../../../include/utils/acl.ts';
import { STATE_RUNNING } from '../../../include/utils/backend_status.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { SNAPSHOT_MVCC } from '../../../include/utils/snapshot.ts';
import { SortCoordinateData, TUPLESORT_NONE } from '../../../include/utils/tuplesort.ts';
import { WAIT_EVENT_PARALLEL_CREATE_INDEX_SCAN } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, alignDown, allocObjs, allocSome, allocator, arrAt, asView, copyAs, elemAt, fieldBox, fillAs, firstOf, memOf, memcpy, newArray, offOf, ptrTo, refAt, reserve, reserved, struct, structArray, toInt16 } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt64, DatumGetObjectId, DatumGetPointer, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, spinOff, spinOn } from '../../../runtime/process.ts';
import type { BrinRevmap } from './brin_revmap.ts';
import type { TIDBitmap } from '../../nodes/tidbitmap.ts';
import type { ReadStream } from '../../storage/aio/read_stream.ts';
import type { BufferAccessStrategyData } from '../../storage/buffer/freelist.ts';
import type { dsm_segment } from '../../storage/ipc/dsm.ts';
import type { shm_toc } from '../../storage/ipc/shm_toc.ts';
import type { Tuplesortstate } from '../../utils/sort/tuplesort.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { BrinStatsData } from '../../../include/access/brin.ts';
import type { BrinOpcInfo } from '../../../include/access/brin_internal.ts';
import type { BrinMemTuple, BrinTuple, BrinValues } from '../../../include/access/brin_tuple.ts';
import type { IndexBulkDeleteCallback, IndexUniqueCheck, IndexVacuumInfo } from '../../../include/access/genam.ts';
import type { ParallelContext } from '../../../include/access/parallel.ts';
import type { IndexScanDescData, TableScanDescData } from '../../../include/access/relscan.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { IndexInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemIdData } from '../../../include/storage/itemid.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export const BRIN_ALL_BLOCKRANGES = 4294967295;
export const PARALLEL_KEY_BRIN_SHARED = 12682136550675316737n;
export const PARALLEL_KEY_TUPLESORT = 12682136550675316738n;
export const PARALLEL_KEY_QUERY_TEXT = 12682136550675316739n;
export const PARALLEL_KEY_WAL_USAGE = 12682136550675316740n;
export const PARALLEL_KEY_BUFFER_USAGE = 12682136550675316741n;

/**
 * Status for index builds performed in parallel.  This is allocated in a
 * dynamic shared memory segment.
 */
export class BrinShared extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get heaprelid(): Oid { return this.$m.getU32(this.$o); }
  set heaprelid(v: Oid) { this.$m.setU32(this.$o, v); }
  get indexrelid(): Oid { return this.$m.getU32(this.$o + 4); }
  set indexrelid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get isconcurrent(): boolean { return this.$m.getBool(this.$o + 8); }
  set isconcurrent(v: boolean) { this.$m.setBool(this.$o + 8, v); }
  get pagesPerRange(): BlockNumber { return this.$m.getU32(this.$o + 12); }
  set pagesPerRange(v: BlockNumber) { this.$m.setU32(this.$o + 12, v); }
  get scantuplesortstates(): number { return this.$m.getI32(this.$o + 16); }
  set scantuplesortstates(v: number) { this.$m.setI32(this.$o + 16, v); }
  get queryid(): bigint { return this.$m.getI64(this.$o + 24); }
  set queryid(v: bigint) { this.$m.setI64(this.$o + 24, v); }
  get workersdonecv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 32); }
  set workersdonecv(v: ConditionVariable) { this.workersdonecv.$set(v); }
  get mutex(): slock_t { return this.$m.getI32(this.$o + 44); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 44, v); }
  get nparticipantsdone(): number { return this.$m.getI32(this.$o + 48); }
  set nparticipantsdone(v: number) { this.$m.setI32(this.$o + 48, v); }
  get reltuples(): number { return this.$m.getF64(this.$o + 56); }
  set reltuples(v: number) { this.$m.setF64(this.$o + 56, v); }
  get indtuples(): number { return this.$m.getF64(this.$o + 64); }
  set indtuples(v: number) { this.$m.setF64(this.$o + 64, v); }
  static of(p: any): BrinShared { return p === null || p.constructor === BrinShared ? p : p.$m !== undefined ? new BrinShared(p.$m, p.$o) : asView(BrinShared, p); }
  static at(p: Ptr, i: number): BrinShared { return new BrinShared(p.$m, p.$o + i * 72); }
  static from(p: Ptr, n: number): BrinShared { return new BrinShared(p.$m, p.$o + n); }
  static alloc(n: number = 72): BrinShared { const o = reserve(n); return new BrinShared(reserved, o); }
  static palloc(n: number = 72): BrinShared { const o = allocator.take(allocator.current(), n); return new BrinShared(reserved, o); }
  static $size = 72;
}

/** Status for leader in parallel index build. */
export class BrinLeader extends Struct {
  pcxt: ParallelContext = null;
  nparticipanttuplesorts: number = 0;
  brinshared: BrinShared = null;
  sharedsort: Sharedsort = null;
  snapshot: SnapshotData = null;
  walusage: WalUsage = null;
  bufferusage: BufferUsage = null;
  $copy(s: any): void { this.pcxt = s.pcxt; this.nparticipanttuplesorts = s.nparticipanttuplesorts; this.brinshared = s.brinshared; this.sharedsort = s.sharedsort; this.snapshot = s.snapshot; this.walusage = s.walusage; this.bufferusage = s.bufferusage; }
  $clear(): void { this.pcxt = null; this.nparticipanttuplesorts = 0; this.brinshared = null; this.sharedsort = null; this.snapshot = null; this.walusage = null; this.bufferusage = null; }
  static at(p: BrinLeader, i: number): BrinLeader { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["pcxt", 0, "ptr", 0], ["nparticipanttuplesorts", 8, "i32", 0], ["brinshared", 16, "ptr", 0], ["sharedsort", 24, "ptr", 0], ["snapshot", 32, "ptr", 0], ["walusage", 40, "ptr", 0], ["bufferusage", 48, "ptr", 0]];
}

/**
 * We use a BrinBuildState during initial construction of a BRIN index.
 * The running state is kept in a BrinMemTuple.
 */
export class BrinBuildState extends Struct {
  bs_irel: RelationData = null;
  bs_numtuples: number = 0;
  bs_reltuples: number = 0;
  bs_currentInsertBuf$v: Buffer = 0;
  bs_currentInsertBuf$p: Arr<Buffer> = null;
  get bs_currentInsertBuf(): Buffer { const p = this.bs_currentInsertBuf$p; return p === null ? this.bs_currentInsertBuf$v : p[0]; }
  set bs_currentInsertBuf(v: Buffer) { const p = this.bs_currentInsertBuf$p; if (p === null) this.bs_currentInsertBuf$v = v; else p[0] = v; }
  get bs_currentInsertBuf$(): Arr<Buffer> { return (this.bs_currentInsertBuf$p ??= fieldBox(this.bs_currentInsertBuf$v, "i32")); }
  bs_pagesPerRange: BlockNumber = 0;
  bs_currRangeStart: BlockNumber = 0;
  bs_maxRangeStart: BlockNumber = 0;
  bs_rmAccess: BrinRevmap = null;
  bs_bdesc: BrinDesc = null;
  bs_dtuple: BrinMemTuple = null;
  bs_emptyTuple: BrinTuple = null;
  bs_emptyTupleLen$v: number = 0;
  bs_emptyTupleLen$p: Arr<number> = null;
  get bs_emptyTupleLen(): number { const p = this.bs_emptyTupleLen$p; return p === null ? this.bs_emptyTupleLen$v : p[0]; }
  set bs_emptyTupleLen(v: number) { const p = this.bs_emptyTupleLen$p; if (p === null) this.bs_emptyTupleLen$v = v; else p[0] = v; }
  get bs_emptyTupleLen$(): Arr<number> { return (this.bs_emptyTupleLen$p ??= fieldBox(this.bs_emptyTupleLen$v, "un64")); }
  bs_context: MemoryContextData = null;
  bs_leader: BrinLeader = null;
  bs_worker_id: number = 0;
  bs_sortstate: Tuplesortstate = null;
  $copy(s: any): void { this.bs_irel = s.bs_irel; this.bs_numtuples = s.bs_numtuples; this.bs_reltuples = s.bs_reltuples; this.bs_currentInsertBuf = s.bs_currentInsertBuf; this.bs_pagesPerRange = s.bs_pagesPerRange; this.bs_currRangeStart = s.bs_currRangeStart; this.bs_maxRangeStart = s.bs_maxRangeStart; this.bs_rmAccess = s.bs_rmAccess; this.bs_bdesc = s.bs_bdesc; this.bs_dtuple = s.bs_dtuple; this.bs_emptyTuple = s.bs_emptyTuple; this.bs_emptyTupleLen = s.bs_emptyTupleLen; this.bs_context = s.bs_context; this.bs_leader = s.bs_leader; this.bs_worker_id = s.bs_worker_id; this.bs_sortstate = s.bs_sortstate; }
  $clear(): void { this.bs_irel = null; this.bs_numtuples = 0; this.bs_reltuples = 0; this.bs_currentInsertBuf = 0; this.bs_pagesPerRange = 0; this.bs_currRangeStart = 0; this.bs_maxRangeStart = 0; this.bs_rmAccess = null; this.bs_bdesc = null; this.bs_dtuple = null; this.bs_emptyTuple = null; this.bs_emptyTupleLen = 0; this.bs_context = null; this.bs_leader = null; this.bs_worker_id = 0; this.bs_sortstate = null; }
  static at(p: BrinBuildState, i: number): BrinBuildState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["bs_irel", 0, "ptr", 0], ["bs_numtuples", 8, "f64", 0], ["bs_reltuples", 16, "f64", 0], ["bs_currentInsertBuf", 24, "i32", 0], ["bs_pagesPerRange", 28, "u32", 0], ["bs_currRangeStart", 32, "u32", 0], ["bs_maxRangeStart", 36, "u32", 0], ["bs_rmAccess", 40, "ptr", 0], ["bs_bdesc", 48, "ptr", 0], ["bs_dtuple", 56, "ptr", 0], ["bs_emptyTuple", 64, "ptr", 0], ["bs_emptyTupleLen", 72, "un64", 0], ["bs_context", 80, "ptr", 0], ["bs_leader", 88, "ptr", 0], ["bs_worker_id", 96, "i32", 0], ["bs_sortstate", 104, "ptr", 0]];
}

/**
 * We use a BrinInsertState to capture running state spanning multiple
 * brininsert invocations, within the same command.
 */
export class BrinInsertState extends Struct {
  bis_rmAccess: BrinRevmap = null;
  bis_desc: BrinDesc = null;
  bis_pages_per_range$v: BlockNumber = 0;
  bis_pages_per_range$p: Arr<BlockNumber> = null;
  get bis_pages_per_range(): BlockNumber { const p = this.bis_pages_per_range$p; return p === null ? this.bis_pages_per_range$v : p[0]; }
  set bis_pages_per_range(v: BlockNumber) { const p = this.bis_pages_per_range$p; if (p === null) this.bis_pages_per_range$v = v; else p[0] = v; }
  get bis_pages_per_range$(): Arr<BlockNumber> { return (this.bis_pages_per_range$p ??= fieldBox(this.bis_pages_per_range$v, "u32")); }
  $copy(s: any): void { this.bis_rmAccess = s.bis_rmAccess; this.bis_desc = s.bis_desc; this.bis_pages_per_range = s.bis_pages_per_range; }
  $clear(): void { this.bis_rmAccess = null; this.bis_desc = null; this.bis_pages_per_range = 0; }
  static at(p: BrinInsertState, i: number): BrinInsertState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["bis_rmAccess", 0, "ptr", 0], ["bis_desc", 8, "ptr", 0], ["bis_pages_per_range", 16, "u32", 0]];
}

/** Struct used as "opaque" during index scans */
export class BrinOpaque extends Struct {
  bo_pagesPerRange$v: BlockNumber = 0;
  bo_pagesPerRange$p: Arr<BlockNumber> = null;
  get bo_pagesPerRange(): BlockNumber { const p = this.bo_pagesPerRange$p; return p === null ? this.bo_pagesPerRange$v : p[0]; }
  set bo_pagesPerRange(v: BlockNumber) { const p = this.bo_pagesPerRange$p; if (p === null) this.bo_pagesPerRange$v = v; else p[0] = v; }
  get bo_pagesPerRange$(): Arr<BlockNumber> { return (this.bo_pagesPerRange$p ??= fieldBox(this.bo_pagesPerRange$v, "u32")); }
  bo_rmAccess: BrinRevmap = null;
  bo_bdesc: BrinDesc = null;
  $copy(s: any): void { this.bo_pagesPerRange = s.bo_pagesPerRange; this.bo_rmAccess = s.bo_rmAccess; this.bo_bdesc = s.bo_bdesc; }
  $clear(): void { this.bo_pagesPerRange = 0; this.bo_rmAccess = null; this.bo_bdesc = null; }
  static at(p: BrinOpaque, i: number): BrinOpaque { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["bo_pagesPerRange", 0, "u32", 0], ["bo_rmAccess", 8, "ptr", 0], ["bo_bdesc", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'brin.c';

// Magic numbers for parallel state sharing

// Status for index builds performed in parallel.  This is allocated in a
// dynamic shared memory segment.

// These fields are not modified during the build.  They primarily exist
// for the benefit of worker processes that need to create state
// corresponding to that used by the leader.

// Query ID, for report in worker processes

// workersdonecv is used to monitor the progress of workers.  All parallel
// participants must indicate that they are done before leader can use
// results built by the workers (and before leader can write the data into
// the index).

// mutex protects all fields before heapdesc.
//
// These fields contain status information of interest to BRIN index
// builds that must work just the same when an index is built in parallel.

// Mutable state that is maintained by workers, and reported back to
// leader at end of the scans.
//
// nparticipantsdone is number of worker processes finished.
//
// reltuples is the total number of input heap tuples.
//
// indtuples is the total number of tuples that made it into the index.

// ParallelTableScanDescData data follows. Can't directly embed here, as
// implementations of the parallel table scan desc interface might need
// stronger alignment.

// Return pointer to a BrinShared's parallel table scan.
//
// c.f. shm_toc_allocate as to why BUFFERALIGN is used, rather than just
// MAXALIGN.

// Status for leader in parallel index build.

// parallel context itself

// nparticipanttuplesorts is the exact number of worker processes
// successfully launched, plus one leader process if it participates as a
// worker (only DISABLE_LEADER_PARTICIPATION builds avoid leader
// participating as a worker).

// Leader process convenience pointers to shared state (leader avoids TOC
// lookups).
//
// brinshared is the shared state for entire build.  sharedsort is the
// shared, tuplesort-managed state passed to each process tuplesort.
// snapshot is the snapshot used by the scan iff an MVCC snapshot is
// required.

// We use a BrinBuildState during initial construction of a BRIN index.
// The running state is kept in a BrinMemTuple.

// bs_leader is only present when a parallel index build is performed, and
// only in the leader process. (Actually, only the leader process has a
// BrinBuildState.)

// The sortstate is used by workers (including the leader). It has to be
// part of the build state, because that's the only thing passed to the
// build callback etc.

// We use a BrinInsertState to capture running state spanning multiple
// brininsert invocations, within the same command.

// Struct used as "opaque" during index scans

// parallel index builds

/**
 * BRIN handler function: return IndexAmRoutine with access method parameters
 * and callbacks.
 */
let brinhandler$amroutine: IndexAmRoutine = struct(IndexAmRoutine, { type: T_IndexAmRoutine, amstrategies: 0, amsupport: BRIN_LAST_OPTIONAL_PROCNUM, amoptsprocnum: BRIN_PROCNUM_OPTIONS, amcanorder: false, amcanorderbyop: false, amcanhash: false, amconsistentequality: false, amconsistentordering: false, amcanbackward: false, amcanunique: false, amcanmulticol: true, amoptionalkey: true, amsearcharray: false, amsearchnulls: true, amstorage: true, amclusterable: false, ampredlocks: false, amcanparallel: false, amcanbuildparallel: true, amcaninclude: false, amusemaintenanceworkmem: false, amsummarizing: true, amparallelvacuumoptions: VACUUM_OPTION_PARALLEL_CLEANUP, amkeytype: InvalidOid, ambuild: brinbuild, ambuildempty: brinbuildempty, aminsert: brininsert, aminsertcleanup: brininsertcleanup, ambulkdelete: brinbulkdelete, amvacuumcleanup: brinvacuumcleanup, amcanreturn: null, amcostestimate: brincostestimate, amgettreeheight: null, amoptions: brinoptions, amproperty: null, ambuildphasename: null, amvalidate: brinvalidate, amadjustmembers: null, ambeginscan: brinbeginscan, amrescan: brinrescan, amgettuple: null, amgetbitmap: bringetbitmap, amendscan: brinendscan, ammarkpos: null, amrestrpos: null, amestimateparallelscan: null, aminitparallelscan: null, amparallelrescan: null, amtranslatestrategy: null, amtranslatecmptype: null });

export function brinhandler(fcinfo: FunctionCallInfoBaseData): Datum {
  return brinhandler$amroutine ?? 0;
}

/**
 * Initialize a BrinInsertState to maintain state to be used across multiple
 * tuple inserts, within the same command.
 */
export function initialize_brin_insertstate(idxRel: RelationData, indexInfo: IndexInfo): BrinInsertState {
  let bistate: BrinInsertState = null;
  let oldcxt: MemoryContextData = null;
  oldcxt = MemoryContextSwitchTo(indexInfo.ii_Context);
  bistate = new BrinInsertState();
  bistate.bis_desc = brin_build_desc(idxRel);
  bistate.bis_rmAccess = brinRevmapInitialize(idxRel, bistate.bis_pages_per_range$);
  indexInfo.ii_AmCache = bistate;
  MemoryContextSwitchTo(oldcxt);
  return bistate;
}

/**
 * A tuple in the heap is being inserted.  To keep a brin index up to date,
 * we need to obtain the relevant index tuple and compare its stored values
 * with those of the new tuple.  If the tuple values are not consistent with
 * the summary tuple, we need to update the index tuple.
 *
 * If autosummarization is enabled, check if we need to summarize the previous
 * page range.
 *
 * If the range is not currently summarized (i.e. the revmap returns NULL for
 * it), there's nothing to do for this tuple.
 */
export function brininsert(idxRel: RelationData, values: Arr<Datum>, nulls: Arr<boolean>, heaptid: ItemPointerData, heapRel: RelationData, checkUnique: IndexUniqueCheck, indexUnchanged: boolean, indexInfo: IndexInfo): boolean {
  let pagesPerRange: BlockNumber = 0;
  let origHeapBlk: BlockNumber = 0;
  let heapBlk: BlockNumber = 0;
  let bistate: BrinInsertState = indexInfo.ii_AmCache;
  let revmap: BrinRevmap = null;
  let bdesc: BrinDesc = null;
  const buf = [InvalidBuffer];
  let tupcxt: MemoryContextData = null;
  const oldcxt: MemoryContextData = CurrentMemoryContext;
  const autosummarize: boolean = (idxRel.rd_options ? +BrinOptions.of(idxRel.rd_options).autosummarize : 0) !== 0;
  // If first time through in this statement, initialize the insert state
  // that we keep for all the inserts in the command.
  if (bistate === null) {
    bistate = initialize_brin_insertstate(idxRel, indexInfo);
  }
  revmap = bistate.bis_rmAccess;
  bdesc = bistate.bis_desc;
  pagesPerRange = bistate.bis_pages_per_range;
  // origHeapBlk is the block number where the insertion occurred.  heapBlk
  // is the first block in the corresponding page range.
  origHeapBlk = ItemPointerGetBlockNumber(heaptid);
  heapBlk = Math.imul((origHeapBlk / pagesPerRange) >>> 0, pagesPerRange) >>> 0;
  for (;;) {
    let need_insert: boolean = false;
    const off = [0];
    let brtup: BrinTuple = null;
    let dtup: BrinMemTuple = null;
    CHECK_FOR_INTERRUPTS();
    // If auto-summarization is enabled and we just inserted the first
    // tuple into the first block of a new non-first page range, request a
    // summarization run of the previous range.
    if (autosummarize && heapBlk > 0 && heapBlk === origHeapBlk && ItemPointerGetOffsetNumber(heaptid) === FirstOffsetNumber) {
      const lastPageRange: BlockNumber = (heapBlk - 1) >>> 0;
      let lastPageTuple: BrinTuple = null;
      lastPageTuple = brinGetTupleForHeapBlock(revmap, lastPageRange, buf, off, null, BUFFER_LOCK_SHARE);
      if (lastPageTuple === null) {
        let recorded: boolean = false;
        recorded = AutoVacuumRequestWork(AVW_BRINSummarizeRange, idxRel.rd_id, lastPageRange);
        if (!recorded) {
          ereport(15, $c, 417, 'brininsert')?.(errcode(261), errmsg("request for BRIN range summarization for index \"%s\" page %u was not recorded", idxRel.rd_rel.relname.data, lastPageRange));
        }
      } else {
        LockBuffer(buf[0], BUFFER_LOCK_UNLOCK);
      }
    }
    brtup = brinGetTupleForHeapBlock(revmap, heapBlk, buf, off, null, BUFFER_LOCK_SHARE);
    // if range is unsummarized, there's nothing to do
    if (brtup === null) {
      break;
    }
    // First time through in this brininsert call?
    if (tupcxt === null) {
      tupcxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("brininsert cxt"), 0, 8192, 8388608);
      MemoryContextSwitchTo(tupcxt);
    }
    dtup = brin_deform_tuple(bdesc, brtup, null);
    need_insert = add_values_to_range(idxRel, bdesc, dtup, values, nulls);
    if (!need_insert) {
      // The tuple is consistent with the new values, so there's nothing
      // to do.
      LockBuffer(buf[0], BUFFER_LOCK_UNLOCK);
    } else {
      const page: Ptr = BufferGetPage(buf[0]);
      const lp: ItemIdData = PageGetItemId(page, off[0]);
      let origsz: number = 0;
      let origtup: BrinTuple = null;
      const newsz = [0];
      let newtup: BrinTuple = null;
      let samepage: boolean = false;
      // Make a copy of the old tuple, so that we can compare it after
      // re-acquiring the lock.
      origsz = lp.lp_len;
      origtup = brin_copy_tuple(brtup, origsz, null, null);
      // Before releasing the lock, check if we can attempt a same-page
      // update.  Another process could insert a tuple concurrently in
      // the same page though, so downstream we must be prepared to cope
      // if this turns out to not be possible after all.
      newtup = brin_form_tuple(bdesc, heapBlk, dtup, newsz);
      samepage = brin_can_do_samepage_update(buf[0], origsz, newsz[0]);
      LockBuffer(buf[0], BUFFER_LOCK_UNLOCK);
      // Try to update the tuple.  If this doesn't work for whatever
      // reason, we need to restart from the top; the revmap might be
      // pointing at a different tuple for this block now, so we need to
      // recompute to ensure both our new heap tuple and the other
      // inserter's are covered by the combined tuple.  It might be that
      // we don't need to update at all.
      if (!brin_doupdate(idxRel, pagesPerRange, revmap, heapBlk, buf[0], off[0], origtup, origsz, newtup, newsz[0], samepage)) {
        // no luck; start over
        MemoryContextReset(tupcxt);
        continue;
      }
    }
    // success!
    break;
  }
  if (BufferIsValid(buf[0])) {
    ReleaseBuffer(buf[0]);
  }
  MemoryContextSwitchTo(oldcxt);
  if (tupcxt !== null) {
    MemoryContextDelete(tupcxt);
  }
  return false;
}

/** Callback to clean up the BrinInsertState once all tuple inserts are done. */
export function brininsertcleanup(index: RelationData, indexInfo: IndexInfo): void {
  const bistate: BrinInsertState = indexInfo.ii_AmCache;
  // bail out if cache not initialized
  if (bistate === null) {
    return;
  }
  // do this first to avoid dangling pointer if we fail partway through
  indexInfo.ii_AmCache = null;
  // Clean up the revmap. Note that the brinDesc has already been cleaned up
  // as part of its own memory context.
  brinRevmapTerminate(bistate.bis_rmAccess);
  pfree(bistate);
}

/**
 * Initialize state for a BRIN index scan.
 *
 * We read the metapage here to determine the pages-per-range number that this
 * index was built with.  Note that since this cannot be changed while we're
 * holding lock on index, it's not necessary to recompute it during brinrescan.
 */
export function brinbeginscan(r: RelationData, nkeys: number, norderbys: number): IndexScanDescData {
  let scan: IndexScanDescData = null;
  let opaque: BrinOpaque = null;
  scan = RelationGetIndexScan(r, nkeys, norderbys);
  opaque = new BrinOpaque();
  opaque.bo_rmAccess = brinRevmapInitialize(r, opaque.bo_pagesPerRange$);
  opaque.bo_bdesc = brin_build_desc(r);
  scan.opaque = opaque;
  return scan;
}

/**
 * Execute the index scan.
 *
 * This works by reading index TIDs from the revmap, and obtaining the index
 * tuples pointed to by them; the summary values in the index tuples are
 * compared to the scan keys.  We return into the TID bitmap all the pages in
 * ranges corresponding to index tuples that match the scan keys.
 *
 * If a TID from the revmap is read as InvalidTID, we know that range is
 * unsummarized.  Pages in those ranges need to be returned regardless of scan
 * keys.
 */
export function bringetbitmap(scan: IndexScanDescData, tbm: TIDBitmap): bigint {
  let $tmp: Ptr;
  const idxRel: RelationData = scan.indexRelation;
  const buf = [InvalidBuffer];
  let bdesc: BrinDesc = null;
  let heapOid: Oid = 0;
  let heapRel: RelationData = null;
  let opaque: BrinOpaque = null;
  let nblocks: BlockNumber = 0;
  let totalpages: bigint = 0n;
  let consistentFn: FmgrInfo = null;
  let oldcxt: MemoryContextData = null;
  let perRangeCxt: MemoryContextData = null;
  let dtup: BrinMemTuple = null;
  let btup: BrinTuple = null;
  const btupsz = [0];
  let keys: Arr<Arr<ScanKeyData>> = null;
  let nullkeys: Arr<Arr<ScanKeyData>> = null;
  let nkeys: Arr<number> = null;
  let nnullkeys: Arr<number> = null;
  let ptr$: Mem = null, ptr = 0;
  let len: number = 0;
  let tmp: Ptr = null;
  opaque = scan.opaque;
  bdesc = opaque.bo_bdesc;
  if (idxRel.pgstat_info !== null ? 1 : idxRel.pgstat_enabled ? (pgstat_assoc_relation(idxRel), 1) : 0) {
    idxRel.pgstat_info.counts.numscans++;
  }
  if (scan.instrument) {
    scan.instrument.nsearches++;
  }
  // We need to know the size of the table so that we know how long to
  // iterate on the revmap.
  heapOid = IndexGetRelation(idxRel.rd_id, false);
  heapRel = table_open(heapOid, AccessShareLock);
  nblocks = RelationGetNumberOfBlocksInFork(heapRel, MAIN_FORKNUM);
  table_close(heapRel, AccessShareLock);
  // Make room for the consistent support procedures of indexed columns.  We
  // don't look them up here; we do that lazily the first time we see a scan
  // key reference each of them.  We rely on zeroing fn_oid to InvalidOid.
  consistentFn = allocObjs(FmgrInfo, bdesc.bd_tupdesc.natts);
  // Make room for per-attribute lists of scan keys that we'll pass to the
  // consistent support procedure. We don't know which attributes have scan
  // keys, so we allocate space for all attributes. That may use more memory
  // but it's probably cheaper than determining which attributes are used.
  //
  // We keep null and regular keys separate, so that we can pass just the
  // regular keys to the consistent function easily.
  //
  // To reduce the allocation overhead, we allocate one big chunk and then
  // carve it into smaller arrays ourselves. All the pieces have exactly the
  // same lifetime, so that's OK.
  //
  // XXX The widest index can have 32 attributes, so the amount of wasted
  // memory is negligible. We could invent a more compact approach (with
  // just space for used attributes) but that would make the matching more
  // complex so it's not a good trade-off.
  len = alignDown(8 * bdesc.bd_tupdesc.natts + 7, 8) + alignDown(8 * scan.numberOfKeys + 7, 8) * bdesc.bd_tupdesc.natts + alignDown(4 * bdesc.bd_tupdesc.natts + 7, 8) + alignDown(8 * bdesc.bd_tupdesc.natts + 7, 8) + alignDown(8 * scan.numberOfKeys + 7, 8) * bdesc.bd_tupdesc.natts + alignDown(4 * bdesc.bd_tupdesc.natts + 7, 8);
  // regular keys
  // NULL keys
  ptr$ = memOf($tmp = palloc(len)), ptr = offOf($tmp);
  tmp = ptrTo(ptr$, ptr);
  keys = arrAt(ptrTo(ptr$, ptr), "ptr");
  ptr += alignDown(8 * bdesc.bd_tupdesc.natts + 7, 8);
  nullkeys = arrAt(ptrTo(ptr$, ptr), "ptr");
  ptr += alignDown(8 * bdesc.bd_tupdesc.natts + 7, 8);
  nkeys = arrAt(ptrTo(ptr$, ptr), "i32");
  ptr += alignDown(4 * bdesc.bd_tupdesc.natts + 7, 8);
  nnullkeys = arrAt(ptrTo(ptr$, ptr), "i32");
  ptr += alignDown(4 * bdesc.bd_tupdesc.natts + 7, 8);
  for (let i: number = 0; i < bdesc.bd_tupdesc.natts; i++) {
    keys[i] = arrAt(ptrTo(ptr$, ptr), "ptr");
    ptr += alignDown(8 * scan.numberOfKeys + 7, 8);
    nullkeys[i] = arrAt(ptrTo(ptr$, ptr), "ptr");
    ptr += alignDown(8 * scan.numberOfKeys + 7, 8);
  }
  // zero the number of keys
  fillAs(nkeys, "i32", 0, 4 * bdesc.bd_tupdesc.natts);
  fillAs(nnullkeys, "i32", 0, 4 * bdesc.bd_tupdesc.natts);
  // Preprocess the scan keys - split them into per-attribute arrays.
  for (let keyno: number = 0; keyno < scan.numberOfKeys; keyno++) {
    const key: ScanKeyData = ScanKeyData.at(scan.keyData, keyno);
    const keyattno: AttrNumber = key.sk_attno;
    // The collation of the scan key must match the collation used in the
    // index column (but only if the search is not IS NULL/ IS NOT NULL).
    // Otherwise we shouldn't be using this index ...
    // First time we see this index attribute, so init as needed.
    //
    // This is a bit of an overkill - we don't know how many scan keys are
    // there for this attribute, so we simply allocate the largest number
    // possible (as if all keys were for this attribute). This may waste a
    // bit of memory, but we only expect small number of scan keys in
    // general, so this should be negligible, and repeated repalloc calls
    // are not free either.
    if (FmgrInfo.at(consistentFn, keyattno - 1).fn_oid === InvalidOid) {
      let tmp: FmgrInfo = null;
      // First time we see this attribute, so no key/null keys.
      tmp = index_getprocinfo(idxRel, keyattno, BRIN_PROCNUM_CONSISTENT);
      fmgr_info_copy(FmgrInfo.at(consistentFn, keyattno - 1), tmp, CurrentMemoryContext);
    }
    // Add key to the proper per-attribute array.
    if (key.sk_flags & SK_ISNULL) {
      nullkeys[keyattno - 1][nnullkeys[keyattno - 1]] = key;
      nnullkeys[keyattno - 1]++;
    } else {
      keys[keyattno - 1][nkeys[keyattno - 1]] = key;
      nkeys[keyattno - 1]++;
    }
  }
  // allocate an initial in-memory tuple, out of the per-range memcxt
  dtup = brin_new_memtuple(bdesc);
  // Setup and use a per-range memory context, which is reset every time we
  // loop below.  This avoids having to free the tuples within the loop.
  perRangeCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("bringetbitmap cxt"), 0, 8192, 8388608);
  oldcxt = MemoryContextSwitchTo(perRangeCxt);
  // Now scan the revmap.  We start by querying for heap page 0,
  // incrementing by the number of pages per range; this gives us a full
  // view of the table.  We make use of uint64 for heapBlk as a BlockNumber
  // could wrap for tables with close to 2^32 pages.
  for (let heapBlk: bigint = 0n; heapBlk < BigInt(nblocks); heapBlk = BigInt.asUintN(64, heapBlk + BigInt(opaque.bo_pagesPerRange))) {
    let addrange: boolean = false;
    let gottuple: boolean = false;
    let tup: BrinTuple = null;
    const off = [0];
    const size = [0];
    CHECK_FOR_INTERRUPTS();
    MemoryContextReset(perRangeCxt);
    tup = brinGetTupleForHeapBlock(opaque.bo_rmAccess, Number(BigInt.asUintN(32, heapBlk)), buf, off, size, BUFFER_LOCK_SHARE);
    if (tup) {
      gottuple = true;
      btup = brin_copy_tuple(tup, size[0], btup, btupsz);
      LockBuffer(buf[0], BUFFER_LOCK_UNLOCK);
    }
    // For page ranges with no indexed tuple, we must return the whole
    // range; otherwise, compare it to the scan keys.
    if (!gottuple) {
      addrange = true;
    } else {
      dtup = brin_deform_tuple(bdesc, btup, dtup);
      if (dtup.bt_placeholder) {
        // Placeholder tuples are always returned, regardless of the
        // values stored in them.
        addrange = true;
      } else {
        let attno: number = 0;
        // Compare scan keys with summary values stored for the range.
        // If scan keys are matched, the page range must be added to
        // the bitmap.  We initially assume the range needs to be
        // added; in particular this serves the case where there are
        // no keys.
        addrange = true;
        for (attno = 1; attno <= bdesc.bd_tupdesc.natts; attno++) {
          let bval: BrinValues = null;
          let add: Datum = 0;
          let collation: Oid = 0;
          // skip attributes without any scan keys (both regular and
          // IS [NOT] NULL)
          if (nkeys[attno - 1] === 0 && nnullkeys[attno - 1] === 0) {
            continue;
          }
          bval = dtup.bt_columns[attno - 1];
          // If the BRIN tuple indicates that this range is empty,
          // we can skip it: there's nothing to match.  We don't
          // need to examine the next columns.
          if (dtup.bt_empty_range) {
            addrange = false;
            break;
          }
          // First check if there are any IS [NOT] NULL scan keys,
          // and if we're violating them. In that case we can
          // terminate early, without invoking the support function.
          //
          // As there may be more keys, we can only determine
          // mismatch within this loop.
          if (bdesc.bd_info[attno - 1].oi_regular_nulls && !check_null_keys(bval, nullkeys[attno - 1], nnullkeys[attno - 1])) {
            // If any of the IS [NOT] NULL keys failed, the page
            // range as a whole can't pass. So terminate the loop.
            addrange = false;
            break;
          }
          // So either there are no IS [NOT] NULL keys, or all
          // passed. If there are no regular scan keys, we're done -
          // the page range matches. If there are regular keys, but
          // the page range is marked as 'all nulls' it can't
          // possibly pass (we're assuming the operators are
          // strict).
          // No regular scan keys - page range as a whole passes.
          if (nkeys[attno - 1] === 0) {
            continue;
          }
          // If it is all nulls, it cannot possibly be consistent.
          if (bval.bv_allnulls) {
            addrange = false;
            break;
          }
          // Collation from the first key (has to be the same for
          // all keys for the same attribute).
          collation = keys[attno - 1][0].sk_collation;
          // Check whether the scan key is consistent with the page
          // range values; if so, have the pages in the range added
          // to the output bitmap.
          //
          // The opclass may or may not support processing of
          // multiple scan keys. We can determine that based on the
          // number of arguments - functions with extra parameter
          // (number of scan keys) do support this, otherwise we
          // have to simply pass the scan keys one by one.
          if (FmgrInfo.at(consistentFn, attno - 1).fn_nargs >= 4) {
            // Check all keys at once
            add = FunctionCall4Coll(FmgrInfo.at(consistentFn, attno - 1), collation, bdesc ?? 0, bval ?? 0, keys[attno - 1] ?? 0, Int32GetDatum(nkeys[attno - 1]));
            addrange = DatumGetBool(add);
          } else {
            // Check keys one by one
            //
            // When there are multiple scan keys, failure to meet
            // the criteria for a single one of them is enough to
            // discard the range as a whole, so break out of the
            // loop as soon as a false return value is obtained.
            let keyno: number = 0;
            for (keyno = 0; keyno < nkeys[attno - 1]; keyno++) {
              add = FunctionCall3Coll(FmgrInfo.at(consistentFn, attno - 1), keys[attno - 1][keyno].sk_collation, bdesc ?? 0, bval ?? 0, keys[attno - 1][keyno] ?? 0);
              addrange = DatumGetBool(add);
              if (!addrange) {
                break;
              }
            }
          }
          // If we found a scan key eliminating the range, no need
          // to check additional ones.
          if (!addrange) {
            break;
          }
        }
      }
    }
    // add the pages in the range to the output bitmap, if needed
    if (addrange) {
      let pageno: bigint = 0n;
      for (pageno = heapBlk; pageno <= BigInt.asUintN(64, (BigInt(nblocks) < BigInt.asUintN(64, heapBlk + BigInt(opaque.bo_pagesPerRange)) ? BigInt(nblocks) : BigInt.asUintN(64, heapBlk + BigInt(opaque.bo_pagesPerRange))) - 1n); pageno++) {
        MemoryContextSwitchTo(oldcxt);
        tbm_add_page(tbm, Number(BigInt.asUintN(32, pageno)));
        totalpages++;
        MemoryContextSwitchTo(perRangeCxt);
      }
    }
  }
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(perRangeCxt);
  if (buf[0] !== InvalidBuffer) {
    ReleaseBuffer(buf[0]);
  }
  // XXX We have an approximation of the number of *pages* that our scan
  // returns, but we don't have a precise idea of the number of heap tuples
  // involved.
  return BigInt.asIntN(64, totalpages * 10n);
}

/** Re-initialize state for a BRIN index scan */
export function brinrescan(scan: IndexScanDescData, scankey: ScanKeyData, nscankeys: number, orderbys: ScanKeyData, norderbys: number): void {
  // Other index AMs preprocess the scan keys at this point, or sometime
  // early during the scan; this lets them optimize by removing redundant
  // keys, or doing early returns when they are impossible to satisfy; see
  // _bt_preprocess_keys for an example.  Something like that could be added
  // here someday, too.
  if (scankey !== null && scan.numberOfKeys > 0) {
    copyAs(scan.keyData, "obj", scankey, "obj", scan.numberOfKeys * ScanKeyData.$size);
  }
}

/** Close down a BRIN index scan */
export function brinendscan(scan: IndexScanDescData): void {
  const opaque: BrinOpaque = scan.opaque;
  brinRevmapTerminate(opaque.bo_rmAccess);
  brin_free_desc(opaque.bo_bdesc);
  pfree(opaque);
}

/**
 * Per-heap-tuple callback for table_index_build_scan.
 *
 * Note we don't worry about the page range at the end of the table here; it is
 * present in the build state struct after we're called the last time, but not
 * inserted into the index.  Caller must ensure to do so, if appropriate.
 */
export function brinbuildCallback(index: RelationData, tid: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>, tupleIsAlive: boolean, brstate: any): void {
  const state_: BrinBuildState = brstate;
  let thisblock: BlockNumber = 0;
  thisblock = ItemPointerGetBlockNumber(tid);
  // If we're in a block that belongs to a future range, summarize what
  // we've got and start afresh.  Note the scan might have skipped many
  // pages, if they were devoid of live tuples; make sure to insert index
  // tuples for those too.
  while (thisblock > (((state_.bs_currRangeStart + state_.bs_pagesPerRange) >>> 0) - 1) >>> 0) {
    // create the index tuple and insert it
    form_and_insert_tuple(state_);
    // set state to correspond to the next range
    state_.bs_currRangeStart = (state_.bs_currRangeStart + state_.bs_pagesPerRange) >>> 0;
    // re-initialize state for it
    brin_memtuple_initialize(state_.bs_dtuple, state_.bs_bdesc);
  }
  // Accumulate the current tuple into the running state
  add_values_to_range(index, state_.bs_bdesc, state_.bs_dtuple, values, isnull);
}

/**
 * Per-heap-tuple callback for table_index_build_scan with parallelism.
 *
 * A version of the callback used by parallel index builds. The main difference
 * is that instead of writing the BRIN tuples into the index, we write them
 * into a shared tuplesort, and leave the insertion up to the leader (which may
 * reorder them a bit etc.). The callback also does not generate empty ranges,
 * those will be added by the leader when merging results from workers.
 */
export function brinbuildCallbackParallel(index: RelationData, tid: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>, tupleIsAlive: boolean, brstate: any): void {
  const state_: BrinBuildState = brstate;
  let thisblock: BlockNumber = 0;
  thisblock = ItemPointerGetBlockNumber(tid);
  // If we're in a block that belongs to a different range, summarize what
  // we've got and start afresh.  Note the scan might have skipped many
  // pages, if they were devoid of live tuples; we do not create empty BRIN
  // ranges here - the leader is responsible for filling them in.
  //
  // Unlike serial builds, parallel index builds allow synchronized seqscans
  // (because that's what parallel scans do). This means the block may wrap
  // around to the beginning of the relation, so the condition needs to
  // check for both future and past ranges.
  if (thisblock < state_.bs_currRangeStart || thisblock > (((state_.bs_currRangeStart + state_.bs_pagesPerRange) >>> 0) - 1) >>> 0) {
    // create the index tuple and write it into the tuplesort
    form_and_spill_tuple(state_);
    // Set state to correspond to the next range (for this block).
    //
    // This skips ranges that are either empty (and so we don't get any
    // tuples to summarize), or processed by other workers. We can't
    // differentiate those cases here easily, so we leave it up to the
    // leader to fill empty ranges where needed.
    state_.bs_currRangeStart = Math.imul(state_.bs_pagesPerRange, (thisblock / state_.bs_pagesPerRange) >>> 0) >>> 0;
    // re-initialize state for it
    brin_memtuple_initialize(state_.bs_dtuple, state_.bs_bdesc);
  }
  // Accumulate the current tuple into the running state
  add_values_to_range(index, state_.bs_bdesc, state_.bs_dtuple, values, isnull);
}

/** brinbuild() -- build a new BRIN index. */
export function brinbuild(heap: RelationData, index: RelationData, indexInfo: IndexInfo): IndexBuildResult {
  let result: IndexBuildResult = null;
  let reltuples: number = 0;
  let idxtuples: number = 0;
  let revmap: BrinRevmap = null;
  let state_: BrinBuildState = null;
  let meta: Buffer = 0;
  const pagesPerRange = [0];
  // We expect to be called exactly once for any index relation.
  if (RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM) !== 0) {
    throw elog(21, $c, 1124, 'brinbuild')("index \"%s\" already contains data", index.rd_rel.relname.data);
  }
  // Critical section not required, because on error the creation of the
  // whole relation will be rolled back.
  meta = ExtendBufferedRel(struct(BufferManagerRelation, { rel: index }), MAIN_FORKNUM, null, EB_LOCK_FIRST | EB_SKIP_EXTENSION_LOCK);
  brin_metapage_init(BufferGetPage(meta), index.rd_options ? BrinOptions.of(index.rd_options).pagesPerRange : 128, BRIN_CURRENT_VERSION);
  MarkBufferDirty(meta);
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0)) {
    let recptr: XLogRecPtr = 0;
    let page: Ptr = null;
    const xlrec = xl_brin_createidx.alloc();
    xlrec.version = BRIN_CURRENT_VERSION;
    xlrec.pagesPerRange = index.rd_options ? BrinOptions.of(index.rd_options).pagesPerRange : 128;
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfBrinCreateIdx);
    XLogRegisterBuffer(0, meta, REGBUF_WILL_INIT | REGBUF_STANDARD);
    recptr = XLogInsert(RM_BRIN_ID, XLOG_BRIN_CREATE_INDEX);
    page = BufferGetPage(meta);
    PageSetLSN(page, recptr);
  }
  UnlockReleaseBuffer(meta);
  // Initialize our state, including the deformed tuple state.
  revmap = brinRevmapInitialize(index, pagesPerRange);
  state_ = initialize_brin_buildstate(index, revmap, pagesPerRange[0], RelationGetNumberOfBlocksInFork(heap, MAIN_FORKNUM));
  // Attempt to launch parallel worker scan when required
  //
  // XXX plan_create_index_workers makes the number of workers dependent on
  // maintenance_work_mem, requiring 32MB for each worker. That makes sense
  // for btree, but not for BRIN, which can do with much less memory. So
  // maybe make that somehow less strict, optionally?
  if (indexInfo.ii_ParallelWorkers > 0) {
    _brin_begin_parallel(state_, heap, index, indexInfo.ii_Concurrent, indexInfo.ii_ParallelWorkers);
  }
  // If parallel build requested and at least one worker process was
  // successfully launched, set up coordination state, wait for workers to
  // complete. Then read all tuples from the shared tuplesort and insert
  // them into the index.
  //
  // In serial mode, simply scan the table and build the index one index
  // tuple at a time.
  if (state_.bs_leader) {
    let coordinate: SortCoordinateData = null;
    coordinate = new SortCoordinateData();
    coordinate.isWorker = false;
    coordinate.nParticipants = state_.bs_leader.nparticipanttuplesorts;
    coordinate.sharedsort = state_.bs_leader.sharedsort;
    // Begin leader tuplesort.
    //
    // In cases where parallelism is involved, the leader receives the
    // same share of maintenance_work_mem as a serial sort (it is
    // generally treated in the same way as a serial sort once we return).
    // Parallel worker Tuplesortstates will have received only a fraction
    // of maintenance_work_mem, though.
    //
    // We rely on the lifetime of the Leader Tuplesortstate almost not
    // overlapping with any worker Tuplesortstate's lifetime.  There may
    // be some small overlap, but that's okay because we rely on leader
    // Tuplesortstate only allocating a small, fixed amount of memory
    // here. When its tuplesort_performsort() is called (by our caller),
    // and significant amounts of memory are likely to be used, all
    // workers must have already freed almost all memory held by their
    // Tuplesortstates (they are about to go away completely, too).  The
    // overall effect is that maintenance_work_mem always represents an
    // absolute high watermark on the amount of memory used by a CREATE
    // INDEX operation, regardless of the use of parallelism or any other
    // factor.
    state_.bs_sortstate = tuplesort_begin_index_brin(maintenance_work_mem, coordinate, TUPLESORT_NONE);
    // scan the relation and merge per-worker results
    reltuples = _brin_parallel_merge(state_);
    _brin_end_parallel(state_.bs_leader, state_);
  } else {
    // no parallel index build
    // Now scan the relation.  No syncscan allowed here because we want
    // the heap blocks in physical order (we want to produce the ranges
    // starting from block 0, and the callback also relies on this to not
    // generate summary for the same range twice).
    reltuples = table_index_build_scan(heap, index, indexInfo, false, true, brinbuildCallback, state_, null);
    // process the final batch
    //
    // XXX Note this does not update state->bs_currRangeStart, i.e. it
    // stays set to the last range added to the index. This is OK, because
    // that's what brin_fill_empty_ranges expects.
    form_and_insert_tuple(state_);
    // Backfill the final ranges with empty data.
    //
    // This saves us from doing what amounts to full table scans when the
    // index with a predicate like WHERE (nonnull_column IS NULL), or
    // other very selective predicates.
    brin_fill_empty_ranges(state_, state_.bs_currRangeStart, state_.bs_maxRangeStart);
  }
  // release resources
  idxtuples = state_.bs_numtuples;
  brinRevmapTerminate(state_.bs_rmAccess);
  terminate_brin_buildstate(state_);
  // Return statistics
  result = new IndexBuildResult();
  result.heap_tuples = reltuples;
  result.index_tuples = idxtuples;
  return result;
}

export function brinbuildempty(index: RelationData): void {
  let metabuf: Buffer = 0;
  // An empty BRIN index has a metapage only.
  metabuf = ExtendBufferedRel(struct(BufferManagerRelation, { rel: index }), INIT_FORKNUM, null, EB_LOCK_FIRST | EB_SKIP_EXTENSION_LOCK);
  // Initialize and xlog metabuffer.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  brin_metapage_init(BufferGetPage(metabuf), index.rd_options ? BrinOptions.of(index.rd_options).pagesPerRange : 128, BRIN_CURRENT_VERSION);
  MarkBufferDirty(metabuf);
  log_newpage_buffer(metabuf, true);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(metabuf);
}

/**
 * brinbulkdelete
 *   Since there are no per-heap-tuple index tuples in BRIN indexes,
 *   there's not a lot we can do here.
 *
 * XXX we could mark item tuples as "dirty" (when a minimum or maximum heap
 * tuple is deleted), meaning the need to re-run summarization on the affected
 * range.  Would need to add an extra flag in brintuples for that.
 */
export function brinbulkdelete(info: IndexVacuumInfo, stats: IndexBulkDeleteResult, callback: IndexBulkDeleteCallback, callback_state: any): IndexBulkDeleteResult {
  // allocate stats if first time through, else re-use existing struct
  if (stats === null) {
    stats = IndexBulkDeleteResult.palloc();
  }
  return stats;
}

/**
 * This routine is in charge of "vacuuming" a BRIN index: we just summarize
 * ranges that are currently unsummarized.
 */
export function brinvacuumcleanup(info: IndexVacuumInfo, stats: IndexBulkDeleteResult): IndexBulkDeleteResult {
  let heapRel: RelationData = null;
  // No-op in ANALYZE ONLY mode
  if (info.analyze_only) {
    return stats;
  }
  if (stats === null) {
    stats = IndexBulkDeleteResult.palloc();
  }
  stats.num_pages = RelationGetNumberOfBlocksInFork(info.index, MAIN_FORKNUM);
  // rest of stats is initialized by zeroing
  heapRel = table_open(IndexGetRelation(info.index.rd_id, false), AccessShareLock);
  brin_vacuum_scan(info.index, info.strategy);
  brinsummarize(info.index, heapRel, BRIN_ALL_BLOCKRANGES, false, refAt(stats, 8, "f64"), refAt(stats, 8, "f64"));
  table_close(heapRel, AccessShareLock);
  return stats;
}

/** reloptions processor for BRIN indexes */
let brinoptions$tab: relopt_parse_elt[] = structArray(relopt_parse_elt, 2, [{ optname: $("pages_per_range"), opttype: RELOPT_TYPE_INT, offset: 4 /* pagesPerRange */ }, { optname: $("autosummarize"), opttype: RELOPT_TYPE_BOOL, offset: 8 /* autosummarize */ }]);

export function brinoptions(reloptions: Datum, validate: boolean): Ptr {
  return build_reloptions(reloptions, validate, RELOPT_KIND_BRIN, BrinOptions.$size, firstOf(brinoptions$tab), 2);
}

/**
 * SQL-callable function to scan through an index and summarize all ranges
 * that are not currently summarized.
 */
export function brin_summarize_new_values(fcinfo: FunctionCallInfoBaseData): Datum {
  const relation: Datum = fcinfo.args[0].value;
  return DirectFunctionCall2Coll(brin_summarize_range, 0, relation, Int64GetDatum(4294967295n));
}

/**
 * SQL-callable function to summarize the indicated page range, if not already
 * summarized.  If the second argument is BRIN_ALL_BLOCKRANGES, all
 * unsummarized ranges are summarized.
 */
export function brin_summarize_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const indexoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const heapBlk64: bigint = DatumGetInt64(fcinfo.args[1].value);
  let heapBlk: BlockNumber = 0;
  let heapoid: Oid = 0;
  let indexRel: RelationData = null;
  let heapRel: RelationData = null;
  const save_userid = [0];
  const save_sec_context = [0];
  let save_nestlevel: number = 0;
  const numSummarized = [0];
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 1400, 'brin_summarize_range')(errcode(325), errmsg("recovery is in progress"), errhint("BRIN control functions cannot be executed during recovery."));
  }
  if (heapBlk64 > 4294967295n || heapBlk64 < 0n) {
    throw ereport(21, $c, 1406, 'brin_summarize_range')(errcode(50331778), errmsg("block number out of range: %ld", heapBlk64));
  }
  heapBlk = Number(BigInt.asUintN(32, heapBlk64));
  // We must lock table before index to avoid deadlocks.  However, if the
  // passed indexoid isn't an index then IndexGetRelation() will fail.
  // Rather than emitting a not-very-helpful error message, postpone
  // complaining, expecting that the is-it-an-index test below will fail.
  heapoid = IndexGetRelation(indexoid, true);
  if (heapoid !== 0) {
    heapRel = table_open(heapoid, ShareUpdateExclusiveLock);
    // Autovacuum calls us.  For its benefit, switch to the table owner's
    // userid, so that any index functions are run as that user.  Also
    // lock down security-restricted operations and arrange to make GUC
    // variable changes local to this command.  This is harmless, albeit
    // unnecessary, when called from SQL, because we fail shortly if the
    // user does not own the index.
    GetUserIdAndSecContext(save_userid, save_sec_context);
    SetUserIdAndSecContext(heapRel.rd_rel.relowner, save_sec_context[0] | SECURITY_RESTRICTED_OPERATION);
    save_nestlevel = NewGUCNestLevel();
    RestrictSearchPath();
  } else {
    heapRel = null;
    // Set these just to suppress "uninitialized variable" warnings
    save_userid[0] = InvalidOid;
    save_sec_context[0] = -1;
    save_nestlevel = -1;
  }
  indexRel = index_open(indexoid, ShareUpdateExclusiveLock);
  // Must be a BRIN index
  if (indexRel.rd_rel.relkind !== RELKIND_INDEX || indexRel.rd_rel.relam !== BRIN_AM_OID) {
    throw ereport(21, $c, 1450, 'brin_summarize_range')(errcode(151027844), errmsg("\"%s\" is not a BRIN index", indexRel.rd_rel.relname.data));
  }
  // User must own the index (comparable to privileges needed for VACUUM)
  if (heapRel !== null && !object_ownercheck(RelationRelationId, indexoid, save_userid[0])) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_INDEX, indexRel.rd_rel.relname.data);
  }
  // Since we did the IndexGetRelation call above without any lock, it's
  // barely possible that a race against an index drop/recreation could have
  // netted us the wrong table.  Recheck.
  if (heapRel === null || heapoid !== IndexGetRelation(indexoid, false)) {
    throw ereport(21, $c, 1466, 'brin_summarize_range')(errcode(16908420), errmsg("could not open parent table of index \"%s\"", indexRel.rd_rel.relname.data));
  }
  // see gin_clean_pending_list()
  if (indexRel.rd_index.indisvalid) {
    brinsummarize(indexRel, heapRel, heapBlk, true, numSummarized, null);
  } else {
    ereport(14, $c, 1475, 'brin_summarize_range')?.(errcode(325), errmsg("index \"%s\" is not valid", indexRel.rd_rel.relname.data));
  }
  // Roll back any GUC changes executed by index functions
  AtEOXact_GUC(false, save_nestlevel);
  // Restore userid and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  index_close(indexRel, ShareUpdateExclusiveLock);
  table_close(heapRel, ShareUpdateExclusiveLock);
  return Int32GetDatum(Math.trunc(numSummarized[0]));
}

/** SQL-callable interface to mark a range as no longer summarized */
export function brin_desummarize_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const indexoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const heapBlk64: bigint = DatumGetInt64(fcinfo.args[1].value);
  let heapBlk: BlockNumber = 0;
  let heapoid: Oid = 0;
  let heapRel: RelationData = null;
  let indexRel: RelationData = null;
  let done: boolean = false;
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 1507, 'brin_desummarize_range')(errcode(325), errmsg("recovery is in progress"), errhint("BRIN control functions cannot be executed during recovery."));
  }
  if (heapBlk64 > 4294967294n || heapBlk64 < 0n) {
    throw ereport(21, $c, 1513, 'brin_desummarize_range')(errcode(50331778), errmsg("block number out of range: %ld", heapBlk64));
  }
  heapBlk = Number(BigInt.asUintN(32, heapBlk64));
  // We must lock table before index to avoid deadlocks.  However, if the
  // passed indexoid isn't an index then IndexGetRelation() will fail.
  // Rather than emitting a not-very-helpful error message, postpone
  // complaining, expecting that the is-it-an-index test below will fail.
  //
  // Unlike brin_summarize_range(), autovacuum never calls this.  Hence, we
  // don't switch userid.
  heapoid = IndexGetRelation(indexoid, true);
  if (heapoid !== 0) {
    heapRel = table_open(heapoid, ShareUpdateExclusiveLock);
  } else {
    heapRel = null;
  }
  indexRel = index_open(indexoid, ShareUpdateExclusiveLock);
  // Must be a BRIN index
  if (indexRel.rd_rel.relkind !== RELKIND_INDEX || indexRel.rd_rel.relam !== BRIN_AM_OID) {
    throw ereport(21, $c, 1539, 'brin_desummarize_range')(errcode(151027844), errmsg("\"%s\" is not a BRIN index", indexRel.rd_rel.relname.data));
  }
  // User must own the index (comparable to privileges needed for VACUUM)
  if (!object_ownercheck(RelationRelationId, indexoid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_INDEX, indexRel.rd_rel.relname.data);
  }
  // Since we did the IndexGetRelation call above without any lock, it's
  // barely possible that a race against an index drop/recreation could have
  // netted us the wrong table.  Recheck.
  if (heapRel === null || heapoid !== IndexGetRelation(indexoid, false)) {
    throw ereport(21, $c, 1555, 'brin_desummarize_range')(errcode(16908420), errmsg("could not open parent table of index \"%s\"", indexRel.rd_rel.relname.data));
  }
  // see gin_clean_pending_list()
  if (indexRel.rd_index.indisvalid) {
    // the revmap does the hard work
    do {
      done = brinRevmapDesummarizeRange(indexRel, heapBlk);
    } while (!done);
  } else {
    ereport(14, $c, 1571, 'brin_desummarize_range')?.(errcode(325), errmsg("index \"%s\" is not valid", indexRel.rd_rel.relname.data));
  }
  index_close(indexRel, ShareUpdateExclusiveLock);
  table_close(heapRel, ShareUpdateExclusiveLock);
  return 0;
}

/** Build a BrinDesc used to create or scan a BRIN index */
export function brin_build_desc(rel: RelationData): BrinDesc {
  let opcinfo: Arr<BrinOpcInfo> = null;
  let bdesc: BrinDesc = null;
  let tupdesc: TupleDescData = null;
  let totalstored: number = 0;
  let keyno: number = 0;
  let totalsize: number = 0;
  let cxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("brin desc cxt"), 0, 1024, 8192);
  oldcxt = MemoryContextSwitchTo(cxt);
  tupdesc = rel.rd_att;
  // Obtain BrinOpcInfo for each indexed column.  While at it, accumulate
  // the number of columns stored, since the number is opclass-defined.
  opcinfo = newArray(tupdesc.natts, null);
  for (keyno = 0; keyno < tupdesc.natts; keyno++) {
    let opcInfoFn: FmgrInfo = null;
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, keyno);
    opcInfoFn = index_getprocinfo(rel, toInt16(keyno + 1), BRIN_PROCNUM_OPCINFO);
    opcinfo[keyno] = DatumGetPointer(FunctionCall1Coll(opcInfoFn, 0, ObjectIdGetDatum(attr.atttypid)));
    totalstored += opcinfo[keyno].oi_nstored;
  }
  // Allocate our result struct and fill it in
  totalsize = 40 /* bd_info */ + 8 * tupdesc.natts;
  bdesc = allocSome(BrinDesc, totalsize);
  bdesc.bd_context = cxt;
  bdesc.bd_index = rel;
  bdesc.bd_tupdesc = tupdesc;
  bdesc.bd_disktdesc = null; // generated lazily
  bdesc.bd_totalstored = totalstored;
  for (keyno = 0; keyno < tupdesc.natts; keyno++) {
    bdesc.bd_info[keyno] = opcinfo[keyno];
  }
  pfree(opcinfo);
  MemoryContextSwitchTo(oldcxt);
  return bdesc;
}

export function brin_free_desc(bdesc: BrinDesc): void {
  // make sure the tupdesc is still valid
  // no need for retail pfree
  MemoryContextDelete(bdesc.bd_context);
}

/** Fetch index's statistical data into *stats */
export function brinGetStats(index: RelationData, stats: BrinStatsData): void {
  let metabuffer: Buffer = 0;
  let metapage: Ptr = null;
  let metadata: BrinMetaPageData = null;
  metabuffer = ReadBuffer(index, BRIN_METAPAGE_BLKNO);
  LockBuffer(metabuffer, BUFFER_LOCK_SHARE);
  metapage = BufferGetPage(metabuffer);
  metadata = BrinMetaPageData.of(PageGetContents(metapage));
  stats.pagesPerRange = metadata.pagesPerRange;
  stats.revmapNumPages = (metadata.lastRevmapPage - 1) >>> 0;
  UnlockReleaseBuffer(metabuffer);
}

/** Initialize a BrinBuildState appropriate to create tuples on the given index. */
export function initialize_brin_buildstate(idxRel: RelationData, revmap: BrinRevmap, pagesPerRange: BlockNumber, tablePages: BlockNumber): BrinBuildState {
  let state_: BrinBuildState = null;
  let lastRange: BlockNumber = 0;
  state_ = new BrinBuildState();
  state_.bs_irel = idxRel;
  state_.bs_numtuples = 0;
  state_.bs_reltuples = 0;
  state_.bs_currentInsertBuf = InvalidBuffer;
  state_.bs_pagesPerRange = pagesPerRange;
  state_.bs_currRangeStart = 0;
  state_.bs_rmAccess = revmap;
  state_.bs_bdesc = brin_build_desc(idxRel);
  state_.bs_dtuple = brin_new_memtuple(state_.bs_bdesc);
  state_.bs_leader = null;
  state_.bs_worker_id = 0;
  state_.bs_sortstate = null;
  // Remember the memory context to use for an empty tuple, if needed.
  state_.bs_context = CurrentMemoryContext;
  state_.bs_emptyTuple = null;
  state_.bs_emptyTupleLen = 0;
  // Calculate the start of the last page range. Page numbers are 0-based,
  // so to calculate the index we need to subtract one. The integer division
  // gives us the index of the page range.
  if (tablePages > 0) {
    lastRange = Math.imul((((tablePages - 1) >>> 0) / pagesPerRange) >>> 0, pagesPerRange) >>> 0;
  }
  // Now calculate the start of the next range.
  state_.bs_maxRangeStart = (lastRange + state_.bs_pagesPerRange) >>> 0;
  return state_;
}

/** Release resources associated with a BrinBuildState. */
export function terminate_brin_buildstate(state_: BrinBuildState): void {
  // Release the last index buffer used.  We might as well ensure that
  // whatever free space remains in that page is available in FSM, too.
  if (state_.bs_currentInsertBuf !== 0) {
    let page: Ptr = null;
    let freespace: number = 0;
    let blk: BlockNumber = 0;
    page = BufferGetPage(state_.bs_currentInsertBuf);
    freespace = PageGetFreeSpace(page);
    blk = BufferGetBlockNumber(state_.bs_currentInsertBuf);
    ReleaseBuffer(state_.bs_currentInsertBuf);
    RecordPageWithFreeSpace(state_.bs_irel, blk, freespace);
    FreeSpaceMapVacuumRange(state_.bs_irel, blk, (blk + 1) >>> 0);
  }
  brin_free_desc(state_.bs_bdesc);
  pfree(state_.bs_dtuple);
  pfree(state_);
}

/**
 * On the given BRIN index, summarize the heap page range that corresponds
 * to the heap block number given.
 *
 * This routine can run in parallel with insertions into the heap.  To avoid
 * missing those values from the summary tuple, we first insert a placeholder
 * index tuple into the index, then execute the heap scan; transactions
 * concurrent with the scan update the placeholder tuple.  After the scan, we
 * union the placeholder tuple with the one computed by this routine.  The
 * update of the index value happens in a loop, so that if somebody updates
 * the placeholder tuple after we read it, we detect the case and try again.
 * This ensures that the concurrently inserted tuples are not lost.
 *
 * A further corner case is this routine being asked to summarize the partial
 * range at the end of the table.  heapNumBlocks is the (possibly outdated)
 * table size; if we notice that the requested range lies beyond that size,
 * we re-compute the table size after inserting the placeholder tuple, to
 * avoid missing pages that were appended recently.
 */
export function summarize_range(indexInfo: IndexInfo, state_: BrinBuildState, heapRel: RelationData, heapBlk: BlockNumber, heapNumBlks: BlockNumber): void {
  const phbuf = [0];
  let phtup: BrinTuple = null;
  const phsz = [0];
  const offset = [0];
  let scanNumBlks: BlockNumber = 0;
  // Insert the placeholder tuple
  phbuf[0] = InvalidBuffer;
  phtup = brin_form_placeholder_tuple(state_.bs_bdesc, heapBlk, phsz);
  offset[0] = brin_doinsert(state_.bs_irel, state_.bs_pagesPerRange, state_.bs_rmAccess, phbuf, heapBlk, phtup, phsz[0]);
  // Compute range end.  We hold ShareUpdateExclusive lock on table, so it
  // cannot shrink concurrently (but it can grow).
  if ((heapBlk + state_.bs_pagesPerRange) >>> 0 > heapNumBlks) {
    // If we're asked to scan what we believe to be the final range on the
    // table (i.e. a range that might be partial) we need to recompute our
    // idea of what the latest page is after inserting the placeholder
    // tuple.  Anyone that grows the table later will update the
    // placeholder tuple, so it doesn't matter that we won't scan these
    // pages ourselves.  Careful: the table might have been extended
    // beyond the current range, so clamp our result.
    //
    // Fortunately, this should occur infrequently.
    scanNumBlks = (RelationGetNumberOfBlocksInFork(heapRel, MAIN_FORKNUM) - heapBlk) >>> 0 < state_.bs_pagesPerRange ? (RelationGetNumberOfBlocksInFork(heapRel, MAIN_FORKNUM) - heapBlk) >>> 0 : state_.bs_pagesPerRange;
  } else {
    // Easy case: range is known to be complete
    scanNumBlks = state_.bs_pagesPerRange;
  }
  // Execute the partial heap scan covering the heap blocks in the specified
  // page range, summarizing the heap tuples in it.  This scan stops just
  // short of brinbuildCallback creating the new index entry.
  //
  // Note that it is critical we use the "any visible" mode of
  // table_index_build_range_scan here: otherwise, we would miss tuples
  // inserted by transactions that are still in progress, among other corner
  // cases.
  state_.bs_currRangeStart = heapBlk;
  table_index_build_range_scan(heapRel, state_.bs_irel, indexInfo, false, true, false, heapBlk, scanNumBlks, brinbuildCallback, state_, null);
  // Now we update the values obtained by the scan with the placeholder
  // tuple.  We do this in a loop which only terminates if we're able to
  // update the placeholder tuple successfully; if we are not, this means
  // somebody else modified the placeholder tuple after we read it.
  for (;;) {
    let newtup: BrinTuple = null;
    const newsize = [0];
    let didupdate: boolean = false;
    let samepage: boolean = false;
    CHECK_FOR_INTERRUPTS();
    // Update the summary tuple and try to update.
    newtup = brin_form_tuple(state_.bs_bdesc, heapBlk, state_.bs_dtuple, newsize);
    samepage = brin_can_do_samepage_update(phbuf[0], phsz[0], newsize[0]);
    didupdate = brin_doupdate(state_.bs_irel, state_.bs_pagesPerRange, state_.bs_rmAccess, heapBlk, phbuf[0], offset[0], phtup, phsz[0], newtup, newsize[0], samepage);
    brin_free_tuple(phtup);
    brin_free_tuple(newtup);
    // If the update succeeded, we're done.
    if (didupdate) {
      break;
    }
    // If the update didn't work, it might be because somebody updated the
    // placeholder tuple concurrently.  Extract the new version, union it
    // with the values we have from the scan, and start over.  (There are
    // other reasons for the update to fail, but it's simple to treat them
    // the same.)
    phtup = brinGetTupleForHeapBlock(state_.bs_rmAccess, heapBlk, phbuf, offset, phsz, BUFFER_LOCK_SHARE);
    // the placeholder tuple must exist
    if (phtup === null) {
      throw elog(21, $c, 1866, 'summarize_range')("missing placeholder tuple");
    }
    phtup = brin_copy_tuple(phtup, phsz[0], null, null);
    LockBuffer(phbuf[0], BUFFER_LOCK_UNLOCK);
    // merge it into the tuple from the heap scan
    union_tuples(state_.bs_bdesc, state_.bs_dtuple, phtup);
  }
  ReleaseBuffer(phbuf[0]);
}

/**
 * Summarize page ranges that are not already summarized.  If pageRange is
 * BRIN_ALL_BLOCKRANGES then the whole table is scanned; otherwise, only the
 * page range containing the given heap page number is scanned.
 * If include_partial is true, then the partial range at the end of the table
 * is summarized, otherwise not.
 *
 * For each new index tuple inserted, *numSummarized (if not NULL) is
 * incremented; for each existing tuple, *numExisting (if not NULL) is
 * incremented.
 */
export function brinsummarize(index: RelationData, heapRel: RelationData, pageRange: BlockNumber, include_partial: boolean, numSummarized: Arr<number>, numExisting: Arr<number>): void {
  let revmap: BrinRevmap = null;
  let state_: BrinBuildState = null;
  let indexInfo: IndexInfo = null;
  let heapNumBlocks: BlockNumber = 0;
  const pagesPerRange = [0];
  const buf = [0];
  let startBlk: BlockNumber = 0;
  revmap = brinRevmapInitialize(index, pagesPerRange);
  // determine range of pages to process
  heapNumBlocks = RelationGetNumberOfBlocksInFork(heapRel, MAIN_FORKNUM);
  if (pageRange === BRIN_ALL_BLOCKRANGES) {
    startBlk = 0;
  } else {
    startBlk = Math.imul((pageRange / pagesPerRange[0]) >>> 0, pagesPerRange[0]) >>> 0;
    heapNumBlocks = heapNumBlocks < (startBlk + pagesPerRange[0]) >>> 0 ? heapNumBlocks : (startBlk + pagesPerRange[0]) >>> 0;
  }
  if (startBlk > heapNumBlocks) {
    // Nothing to do if start point is beyond end of table
    brinRevmapTerminate(revmap);
    return;
  }
  // Scan the revmap to find unsummarized items.
  buf[0] = InvalidBuffer;
  for (; startBlk < heapNumBlocks; startBlk = (startBlk + pagesPerRange[0]) >>> 0) {
    let tup: BrinTuple = null;
    const off = [0];
    // Unless requested to summarize even a partial range, go away now if
    // we think the next range is partial.  Caller would pass true when it
    // is typically run once bulk data loading is done
    // (brin_summarize_new_values), and false when it is typically the
    // result of arbitrarily-scheduled maintenance command (vacuuming).
    if (!include_partial && (startBlk + pagesPerRange[0]) >>> 0 > heapNumBlocks) {
      break;
    }
    CHECK_FOR_INTERRUPTS();
    tup = brinGetTupleForHeapBlock(revmap, startBlk, buf, off, null, BUFFER_LOCK_SHARE);
    if (tup === null) {
      // no revmap entry for this heap range. Summarize it.
      if (state_ === null) {
        // first time through
        state_ = initialize_brin_buildstate(index, revmap, pagesPerRange[0], InvalidBlockNumber);
        indexInfo = BuildIndexInfo(index);
      }
      summarize_range(indexInfo, state_, heapRel, startBlk, heapNumBlocks);
      // and re-initialize state for the next range
      brin_memtuple_initialize(state_.bs_dtuple, state_.bs_bdesc);
      if (numSummarized) {
        numSummarized[0] += 1;
      }
    } else {
      if (numExisting) {
        numExisting[0] += 1;
      }
      LockBuffer(buf[0], BUFFER_LOCK_UNLOCK);
    }
  }
  if (BufferIsValid(buf[0])) {
    ReleaseBuffer(buf[0]);
  }
  // free resources
  brinRevmapTerminate(revmap);
  if (state_) {
    terminate_brin_buildstate(state_);
    pfree(indexInfo);
  }
}

/**
 * Given a deformed tuple in the build state, convert it into the on-disk
 * format and insert it into the index, making the revmap point to it.
 */
export function form_and_insert_tuple(state_: BrinBuildState): void {
  let tup: BrinTuple = null;
  const size = [0];
  tup = brin_form_tuple(state_.bs_bdesc, state_.bs_currRangeStart, state_.bs_dtuple, size);
  brin_doinsert(state_.bs_irel, state_.bs_pagesPerRange, state_.bs_rmAccess, state_.bs_currentInsertBuf$, state_.bs_currRangeStart, tup, size[0]);
  state_.bs_numtuples++;
  pfree(tup);
}

/**
 * Given a deformed tuple in the build state, convert it into the on-disk
 * format and write it to a (shared) tuplesort (the leader will insert it
 * into the index later).
 */
export function form_and_spill_tuple(state_: BrinBuildState): void {
  let tup: BrinTuple = null;
  const size = [0];
  // don't insert empty tuples in parallel build
  if (state_.bs_dtuple.bt_empty_range) {
    return;
  }
  tup = brin_form_tuple(state_.bs_bdesc, state_.bs_currRangeStart, state_.bs_dtuple, size);
  // write the BRIN tuple to the tuplesort
  tuplesort_putbrintuple(state_.bs_sortstate, tup, size[0]);
  state_.bs_numtuples++;
  pfree(tup);
}

/**
 * Given two deformed tuples, adjust the first one so that it's consistent
 * with the summary values in both.
 */
export function union_tuples(bdesc: BrinDesc, a: BrinMemTuple, b: BrinTuple): void {
  let keyno: number = 0;
  let db: BrinMemTuple = null;
  let cxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  // Use our own memory context to avoid retail pfree
  cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("brin union"), 0, 8192, 8388608);
  oldcxt = MemoryContextSwitchTo(cxt);
  db = brin_deform_tuple(bdesc, b, null);
  MemoryContextSwitchTo(oldcxt);
  // Check if the ranges are empty.
  //
  // If at least one of them is empty, we don't need to call per-key union
  // functions at all. If "b" is empty, we just use "a" as the result (it
  // might be empty fine, but that's fine). If "a" is empty but "b" is not,
  // we use "b" as the result (but we have to copy the data into "a" first).
  //
  // Only when both ranges are non-empty, we actually do the per-key merge.
  // If "b" is empty - ignore it and just use "a" (even if it's empty etc.).
  if (db.bt_empty_range) {
    // skip the per-key merge
    MemoryContextDelete(cxt);
    return;
  }
  // Now we know "b" is not empty. If "a" is empty, then "b" is the result.
  // But we need to copy the data from "b" to "a" first, because that's how
  // we pass result out.
  //
  // We have to copy all the global/per-key flags etc. too.
  if (a.bt_empty_range) {
    for (keyno = 0; keyno < bdesc.bd_tupdesc.natts; keyno++) {
      let i: number = 0;
      const col_a: BrinValues = a.bt_columns[keyno];
      const col_b: BrinValues = db.bt_columns[keyno];
      const opcinfo: BrinOpcInfo = bdesc.bd_info[keyno];
      col_a.bv_allnulls = col_b.bv_allnulls;
      col_a.bv_hasnulls = col_b.bv_hasnulls;
      // If "b" has no data, we're done.
      if (col_b.bv_allnulls) {
        continue;
      }
      for (i = 0; i < opcinfo.oi_nstored; i++) {
        col_a.bv_values[i] = datumCopy(col_b.bv_values[i], opcinfo.oi_typcache[i].typbyval, opcinfo.oi_typcache[i].typlen);
      }
    }
    // "a" started empty, but "b" was not empty, so remember that
    a.bt_empty_range = false;
    // skip the per-key merge
    MemoryContextDelete(cxt);
    return;
  }
  // Now we know neither range is empty.
  for (keyno = 0; keyno < bdesc.bd_tupdesc.natts; keyno++) {
    let unionFn: FmgrInfo = null;
    const col_a: BrinValues = a.bt_columns[keyno];
    const col_b: BrinValues = db.bt_columns[keyno];
    const opcinfo: BrinOpcInfo = bdesc.bd_info[keyno];
    if (opcinfo.oi_regular_nulls) {
      // Does the "b" summary represent any NULL values?
      const b_has_nulls: boolean = col_b.bv_hasnulls || col_b.bv_allnulls;
      // Adjust "hasnulls".
      if (!col_a.bv_allnulls && b_has_nulls) {
        col_a.bv_hasnulls = true;
      }
      // If there are no values in B, there's nothing left to do.
      if (col_b.bv_allnulls) {
        continue;
      }
      // Adjust "allnulls".  If A doesn't have values, just copy the
      // values from B into A, and we're done.  We cannot run the
      // operators in this case, because values in A might contain
      // garbage.  Note we already established that B contains values.
      //
      // Also adjust "hasnulls" in order not to forget the summary
      // represents NULL values. This is not redundant with the earlier
      // update, because that only happens when allnulls=false.
      if (col_a.bv_allnulls) {
        let i: number = 0;
        col_a.bv_allnulls = false;
        col_a.bv_hasnulls = true;
        for (i = 0; i < opcinfo.oi_nstored; i++) {
          col_a.bv_values[i] = datumCopy(col_b.bv_values[i], opcinfo.oi_typcache[i].typbyval, opcinfo.oi_typcache[i].typlen);
        }
        continue;
      }
    }
    unionFn = index_getprocinfo(bdesc.bd_index, toInt16(keyno + 1), BRIN_PROCNUM_UNION);
    FunctionCall3Coll(unionFn, bdesc.bd_index.rd_indcollation[keyno], bdesc ?? 0, col_a ?? 0, col_b ?? 0);
  }
  MemoryContextDelete(cxt);
}

/**
 * brin_vacuum_scan
 *   Do a complete scan of the index during VACUUM.
 *
 * This routine scans the complete index looking for uncataloged index pages,
 * i.e. those that might have been lost due to a crash after index extension
 * and such.
 */
export function brin_vacuum_scan(idxrel: RelationData, strategy: BufferAccessStrategyData): void {
  let stream: ReadStream = null;
  let buf: Buffer = 0;
  const p = new BlockRangeReadStreamPrivate();
  p.current_blocknum = 0;
  p.last_exclusive = RelationGetNumberOfBlocksInFork(idxrel, MAIN_FORKNUM);
  // It is safe to use batchmode as block_range_read_stream_cb takes no
  // locks.
  stream = read_stream_begin_relation(READ_STREAM_MAINTENANCE | READ_STREAM_FULL | READ_STREAM_USE_BATCHING, strategy, idxrel, MAIN_FORKNUM, block_range_read_stream_cb, p, 0);
  // Scan the index in physical order, and clean up any possible mess in
  // each page.
  while ((buf = read_stream_next_buffer(stream, null)) !== InvalidBuffer) {
    CHECK_FOR_INTERRUPTS();
    brin_page_cleanup(idxrel, buf);
    ReleaseBuffer(buf);
  }
  read_stream_end(stream);
  // Update all upper pages in the index's FSM, as well.  This ensures not
  // only that we propagate leaf-page FSM updates made by brin_page_cleanup,
  // but also that any pre-existing damage or out-of-dateness is repaired.
  FreeSpaceMapVacuum(idxrel);
}

export function add_values_to_range(idxRel: RelationData, bdesc: BrinDesc, dtup: BrinMemTuple, values: Arr<Datum>, nulls: Arr<boolean>): boolean {
  let keyno: number = 0;
  // If the range starts empty, we're certainly going to modify it.
  let modified: boolean = dtup.bt_empty_range;
  // Compare the key values of the new tuple to the stored index values; our
  // deformed tuple will get updated if the new tuple doesn't fit the
  // original range (note this means we can't break out of the loop early).
  // Make a note of whether this happens, so that we know to insert the
  // modified tuple later.
  for (keyno = 0; keyno < bdesc.bd_tupdesc.natts; keyno++) {
    let result: Datum = 0;
    let bval: BrinValues = null;
    let addValue: FmgrInfo = null;
    let has_nulls: boolean = false;
    bval = dtup.bt_columns[keyno];
    // Does the range have actual NULL values? Either of the flags can be
    // set, but we ignore the state before adding first row.
    //
    // We have to remember this, because we'll modify the flags and we
    // need to know if the range started as empty.
    has_nulls = !dtup.bt_empty_range && (bval.bv_hasnulls || bval.bv_allnulls);
    // If the value we're adding is NULL, handle it locally. Otherwise
    // call the BRIN_PROCNUM_ADDVALUE procedure.
    if (bdesc.bd_info[keyno].oi_regular_nulls && nulls[keyno]) {
      // If the new value is null, we record that we saw it if it's the
      // first one; otherwise, there's nothing to do.
      if (!bval.bv_hasnulls) {
        bval.bv_hasnulls = true;
        modified = true;
      }
      continue;
    }
    addValue = index_getprocinfo(idxRel, toInt16(keyno + 1), BRIN_PROCNUM_ADDVALUE);
    result = FunctionCall4Coll(addValue, idxRel.rd_indcollation[keyno], bdesc ?? 0, bval ?? 0, values[keyno], BoolGetDatum(nulls[keyno]));
    // if that returned true, we need to insert the updated tuple
    modified = (+modified | +DatumGetBool(result)) !== 0;
    // If the range was had actual NULL values (i.e. did not start empty),
    // make sure we don't forget about the NULL values. Either the
    // allnulls flag is still set to true, or (if the opclass cleared it)
    // we need to set hasnulls=true.
    //
    // XXX This can only happen when the opclass modified the tuple, so
    // the modified flag should be set.
    if (has_nulls && !(bval.bv_hasnulls || bval.bv_allnulls)) {
      bval.bv_hasnulls = true;
    }
  }
  // After updating summaries for all the keys, mark it as not empty.
  //
  // If we're actually changing the flag value (i.e. tuple started as
  // empty), we should have modified the tuple. So we should not see empty
  // range that was not modified.
  dtup.bt_empty_range = false;
  return modified;
}

export function check_null_keys(bval: BrinValues, nullkeys: Arr<ScanKeyData>, nnullkeys: number): boolean {
  let keyno: number = 0;
  // First check if there are any IS [NOT] NULL scan keys, and if we're
  // violating them.
  for (keyno = 0; keyno < nnullkeys; keyno++) {
    const key: ScanKeyData = nullkeys[keyno];
    // Handle only IS NULL/IS NOT NULL tests
    if ((key.sk_flags & SK_ISNULL) === 0) {
      continue;
    }
    if (key.sk_flags & SK_SEARCHNULL) {
      // IS NULL scan key, but range has no NULLs
      if (!bval.bv_allnulls && !bval.bv_hasnulls) {
        return false;
      }
    } else if (key.sk_flags & SK_SEARCHNOTNULL) {
      // For IS NOT NULL, we can only skip ranges that are known to have
      // only nulls.
      if (bval.bv_allnulls) {
        return false;
      }
    } else {
      // Neither IS NULL nor IS NOT NULL was used; assume all indexable
      // operators are strict and thus return false with NULL value in
      // the scan key.
      return false;
    }
  }
  return true;
}

/**
 * Create parallel context, and launch workers for leader.
 *
 * buildstate argument should be initialized (with the exception of the
 * tuplesort states, which may later be created based on shared
 * state initially set up here).
 *
 * isconcurrent indicates if operation is CREATE INDEX CONCURRENTLY.
 *
 * request is the target number of parallel worker processes to launch.
 *
 * Sets buildstate's BrinLeader, which caller must use to shut down parallel
 * mode by passing it to _brin_end_parallel() at the very end of its index
 * build.  If not even a single worker process can be launched, this is
 * never set, and caller should proceed with a serial index build.
 */
export function _brin_begin_parallel(buildstate: BrinBuildState, heap: RelationData, index: RelationData, isconcurrent: boolean, request: number): void {
  let pcxt: ParallelContext = null;
  let scantuplesortstates: number = 0;
  let snapshot: SnapshotData = null;
  let estbrinshared: number = 0;
  let estsort: number = 0;
  let brinshared: BrinShared = null;
  let sharedsort: Sharedsort = null;
  const brinleader: BrinLeader = new BrinLeader();
  let walusage: WalUsage = null;
  let bufferusage: BufferUsage = null;
  const leaderparticipates: boolean = true;
  let querylen: number = 0;
  // Enter parallel mode, and create context for parallel build of brin
  // index
  EnterParallelMode();
  pcxt = CreateParallelContext($("postgres"), $("_brin_parallel_build_main"), request);
  scantuplesortstates = leaderparticipates ? request + 1 : request;
  // Prepare for scan of the base relation.  In a normal index build, we use
  // SnapshotAny because we must retrieve all tuples and do our own time
  // qual checks (because we have to index RECENTLY_DEAD tuples).  In a
  // concurrent build, we take a regular MVCC snapshot and index whatever's
  // live according to that.
  if (!isconcurrent) {
    snapshot = SnapshotAnyData;
  } else {
    snapshot = RegisterSnapshot(GetTransactionSnapshot());
  }
  // Estimate size for our own PARALLEL_KEY_BRIN_SHARED workspace.
  estbrinshared = _brin_parallel_estimate_shared(heap, snapshot);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(estbrinshared + 31, 32));
  estsort = tuplesort_estimate_shared(scantuplesortstates);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(estsort + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 2);
  // Estimate space for WalUsage and BufferUsage -- PARALLEL_KEY_WAL_USAGE
  // and PARALLEL_KEY_BUFFER_USAGE.
  //
  // If there are no extensions loaded that care, we could skip this.  We
  // have no way of knowing whether anyone's looking at pgWalUsage or
  // pgBufferUsage, so do it unconditionally.
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(mul_size(WalUsage.$size, pcxt.nworkers) + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(mul_size(BufferUsage.$size, pcxt.nworkers) + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // Finally, estimate PARALLEL_KEY_QUERY_TEXT space
  if (debug_query_string) {
    querylen = strlen(debug_query_string) | 0;
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(querylen + 1 + 31, 32));
    pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  } else {
    querylen = 0; // keep compiler quiet
  }
  // Everyone's had a chance to ask for space, so now create the DSM
  InitializeParallelDSM(pcxt);
  // If no DSM segment was available, back out (do serial build)
  if (pcxt.seg === null) {
    if (snapshot.snapshot_type === SNAPSHOT_MVCC) {
      UnregisterSnapshot(snapshot);
    }
    DestroyParallelContext(pcxt);
    ExitParallelMode();
    return;
  }
  // Store shared build state, for which we reserved space
  brinshared = BrinShared.of(shm_toc_allocate(pcxt.toc, estbrinshared));
  // Initialize immutable state
  brinshared.heaprelid = heap.rd_id;
  brinshared.indexrelid = index.rd_id;
  brinshared.isconcurrent = isconcurrent;
  brinshared.scantuplesortstates = scantuplesortstates;
  brinshared.pagesPerRange = buildstate.bs_pagesPerRange;
  brinshared.queryid = pgstat_get_my_query_id();
  ConditionVariableInit(brinshared.workersdonecv);
  SpinLockInit(refAt(brinshared, 44, "i32"));
  // Initialize mutable state
  brinshared.nparticipantsdone = 0;
  brinshared.reltuples = 0;
  brinshared.indtuples = 0;
  table_parallelscan_initialize(heap, ParallelTableScanDescData.from(brinshared, 96), snapshot);
  // Store shared tuplesort-private state, for which we reserved space.
  // Then, initialize opaque state using tuplesort routine.
  sharedsort = Sharedsort.of(shm_toc_allocate(pcxt.toc, estsort));
  tuplesort_initialize_shared(sharedsort, scantuplesortstates, pcxt.seg);
  // Store shared tuplesort-private state, for which we reserved space.
  // Then, initialize opaque state using tuplesort routine.
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_BRIN_SHARED, brinshared);
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_TUPLESORT, sharedsort);
  // Store query string for workers
  if (debug_query_string) {
    let sharedquery: Ptr = null;
    sharedquery = shm_toc_allocate(pcxt.toc, querylen + 1);
    memcpy(sharedquery, debug_query_string, querylen + 1);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_QUERY_TEXT, sharedquery);
  }
  // Allocate space for each worker's WalUsage and BufferUsage; no need to
  // initialize.
  walusage = WalUsage.of(shm_toc_allocate(pcxt.toc, mul_size(WalUsage.$size, pcxt.nworkers)));
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_WAL_USAGE, walusage);
  bufferusage = BufferUsage.of(shm_toc_allocate(pcxt.toc, mul_size(BufferUsage.$size, pcxt.nworkers)));
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_BUFFER_USAGE, bufferusage);
  // Launch workers, saving status for leader/caller
  LaunchParallelWorkers(pcxt);
  brinleader.pcxt = pcxt;
  brinleader.nparticipanttuplesorts = pcxt.nworkers_launched;
  if (leaderparticipates) {
    brinleader.nparticipanttuplesorts++;
  }
  brinleader.brinshared = brinshared;
  brinleader.sharedsort = sharedsort;
  brinleader.snapshot = snapshot;
  brinleader.walusage = walusage;
  brinleader.bufferusage = bufferusage;
  // If no workers were successfully launched, back out (do serial build)
  if (pcxt.nworkers_launched === 0) {
    _brin_end_parallel(brinleader, null);
    return;
  }
  // Save leader state now that it's clear build will be parallel
  buildstate.bs_leader = brinleader;
  // Join heap scan ourselves
  if (leaderparticipates) {
    _brin_leader_participate_as_worker(buildstate, heap, index);
  }
  // Caller needs to wait for all launched workers when we return.  Make
  // sure that the failure-to-start case will not hang forever.
  WaitForParallelWorkersToAttach(pcxt);
}

/** Shut down workers, destroy parallel context, and end parallel mode. */
export function _brin_end_parallel(brinleader: BrinLeader, state_: BrinBuildState): void {
  let i: number = 0;
  // Shutdown worker processes
  WaitForParallelWorkersToFinish(brinleader.pcxt);
  // Next, accumulate WAL usage.  (This must wait for the workers to finish,
  // or we might get incomplete data.)
  for (i = 0; i < brinleader.pcxt.nworkers_launched; i++) {
    InstrAccumParallelQuery(BufferUsage.at(brinleader.bufferusage, i), WalUsage.at(brinleader.walusage, i));
  }
  // Free last reference to MVCC snapshot, if one was used
  if (brinleader.snapshot.snapshot_type === SNAPSHOT_MVCC) {
    UnregisterSnapshot(brinleader.snapshot);
  }
  DestroyParallelContext(brinleader.pcxt);
  ExitParallelMode();
}

/**
 * Within leader, wait for end of heap scan.
 *
 * When called, parallel heap scan started by _brin_begin_parallel() will
 * already be underway within worker processes (when leader participates
 * as a worker, we should end up here just as workers are finishing).
 *
 * Returns the total number of heap tuples scanned.
 */
export function _brin_parallel_heapscan(state_: BrinBuildState): number {
  const brinshared: BrinShared = state_.bs_leader.brinshared;
  let nparticipanttuplesorts: number = 0;
  nparticipanttuplesorts = state_.bs_leader.nparticipanttuplesorts;
  for (;;) {
    spinOn(brinshared.$m, brinshared.$o + 44);
    if (brinshared.nparticipantsdone === nparticipanttuplesorts) {
      // copy the data into leader state
      state_.bs_reltuples = brinshared.reltuples;
      state_.bs_numtuples = brinshared.indtuples;
      spinOff(brinshared.$m, brinshared.$o + 44);
      break;
    }
    spinOff(brinshared.$m, brinshared.$o + 44);
    ConditionVariableSleep(brinshared.workersdonecv, WAIT_EVENT_PARALLEL_CREATE_INDEX_SCAN);
  }
  ConditionVariableCancelSleep();
  return state_.bs_reltuples;
}

/**
 * Within leader, wait for end of heap scan and merge per-worker results.
 *
 * After waiting for all workers to finish, merge the per-worker results into
 * the complete index. The results from each worker are sorted by block number
 * (start of the page range). While combining the per-worker results we merge
 * summaries for the same page range, and also fill-in empty summaries for
 * ranges without any tuples.
 *
 * Returns the total number of heap tuples scanned.
 */
export function _brin_parallel_merge(state_: BrinBuildState): number {
  let btup: BrinTuple = null;
  let memtuple: BrinMemTuple = null;
  const tuplen = [0];
  let prevblkno: BlockNumber = InvalidBlockNumber;
  let rangeCxt: MemoryContextData = null;
  let oldCxt: MemoryContextData = null;
  let reltuples: number = 0;
  // wait for workers to scan table and produce partial results
  reltuples = _brin_parallel_heapscan(state_);
  // do the actual sort in the leader
  tuplesort_performsort(state_.bs_sortstate);
  // Initialize BrinMemTuple we'll use to union summaries from workers (in
  // case they happened to produce parts of the same page range).
  memtuple = brin_new_memtuple(state_.bs_bdesc);
  // Create a memory context we'll reset to combine results for a single
  // page range (received from the workers). We don't expect huge number of
  // overlaps under regular circumstances, because for large tables the
  // chunk size is likely larger than the BRIN page range), but it can
  // happen, and the union functions may do all kinds of stuff. So we better
  // reset the context once in a while.
  rangeCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("brin union"), 0, 8192, 8388608);
  oldCxt = MemoryContextSwitchTo(rangeCxt);
  // Read the BRIN tuples from the shared tuplesort, sorted by block number.
  // That probably gives us an index that is cheaper to scan, thanks to
  // mostly getting data from the same index page as before.
  while ((btup = tuplesort_getbrintuple(state_.bs_sortstate, tuplen, true)) !== null) {
    // Ranges should be multiples of pages_per_range for the index.
    // Do we need to union summaries for the same page range?
    //
    // If this is the first brin tuple we read, then just deform it into
    // the memtuple, and continue with the next one from tuplesort. We
    // however may need to insert empty summaries into the index.
    //
    // If it's the same block as the last we saw, we simply union the brin
    // tuple into it, and we're done - we don't even need to insert empty
    // ranges, because that was done earlier when we saw the first brin
    // tuple (for this range).
    //
    // Finally, if it's not the first brin tuple, and it's not the same
    // page range, we need to do the insert and then deform the tuple into
    // the memtuple. Then we'll insert empty ranges before the new brin
    // tuple, if needed.
    if (prevblkno === InvalidBlockNumber) {
      // First brin tuples, just deform into memtuple.
      memtuple = brin_deform_tuple(state_.bs_bdesc, btup, memtuple);
      // continue to insert empty pages before thisblock
    } else if (memtuple.bt_blkno === btup.bt_blkno) {
      // Not the first brin tuple, but same page range as the previous
      // one, so we can merge it into the memtuple.
      union_tuples(state_.bs_bdesc, memtuple, btup);
      continue;
    } else {
      let tmp: BrinTuple = null;
      const len = [0];
      // We got brin tuple for a different page range, so form a brin
      // tuple from the memtuple, insert it, and re-init the memtuple
      // from the new brin tuple.
      tmp = brin_form_tuple(state_.bs_bdesc, memtuple.bt_blkno, memtuple, len);
      brin_doinsert(state_.bs_irel, state_.bs_pagesPerRange, state_.bs_rmAccess, state_.bs_currentInsertBuf$, tmp.bt_blkno, tmp, len[0]);
      // Reset the per-output-range context. This frees all the memory
      // possibly allocated by the union functions, and also the BRIN
      // tuple we just formed and inserted.
      MemoryContextReset(rangeCxt);
      memtuple = brin_deform_tuple(state_.bs_bdesc, btup, memtuple);
      // continue to insert empty pages before thisblock
    }
    // Fill empty ranges for all ranges missing in the tuplesort.
    brin_fill_empty_ranges(state_, prevblkno, btup.bt_blkno);
    prevblkno = btup.bt_blkno;
  }
  tuplesort_end(state_.bs_sortstate);
  // Fill the BRIN tuple for the last page range with data.
  if (prevblkno !== InvalidBlockNumber) {
    let tmp: BrinTuple = null;
    const len = [0];
    tmp = brin_form_tuple(state_.bs_bdesc, memtuple.bt_blkno, memtuple, len);
    brin_doinsert(state_.bs_irel, state_.bs_pagesPerRange, state_.bs_rmAccess, state_.bs_currentInsertBuf$, tmp.bt_blkno, tmp, len[0]);
    pfree(tmp);
  }
  // Fill empty ranges at the end, for all ranges missing in the tuplesort.
  brin_fill_empty_ranges(state_, prevblkno, state_.bs_maxRangeStart);
  // Switch back to the original memory context, and destroy the one we
  // created to isolate the union_tuple calls.
  MemoryContextSwitchTo(oldCxt);
  MemoryContextDelete(rangeCxt);
  return reltuples;
}

/**
 * Returns size of shared memory required to store state for a parallel
 * brin index build based on the snapshot its parallel scan will use.
 */
export function _brin_parallel_estimate_shared(heap: RelationData, snapshot: SnapshotData): number {
  // c.f. shm_toc_allocate as to why BUFFERALIGN is used
  return add_size(96, table_parallelscan_estimate(heap, snapshot));
}

/** Within leader, participate as a parallel worker. */
export function _brin_leader_participate_as_worker(buildstate: BrinBuildState, heap: RelationData, index: RelationData): void {
  const brinleader: BrinLeader = buildstate.bs_leader;
  let sortmem: number = 0;
  // Might as well use reliable figure when doling out maintenance_work_mem
  // (when requested number of workers were not launched, this will be
  // somewhat higher than it is for other workers).
  sortmem = Math.trunc(maintenance_work_mem / brinleader.nparticipanttuplesorts);
  // Perform work common to all participants
  _brin_parallel_scan_and_build(buildstate, brinleader.brinshared, brinleader.sharedsort, heap, index, sortmem, true);
}

/**
 * Perform a worker's portion of a parallel sort.
 *
 * This generates a tuplesort for the worker portion of the table.
 *
 * sortmem is the amount of working memory to use within each worker,
 * expressed in KBs.
 *
 * When this returns, workers are done, and need only release resources.
 */
export function _brin_parallel_scan_and_build(state_: BrinBuildState, brinshared: BrinShared, sharedsort: Sharedsort, heap: RelationData, index: RelationData, sortmem: number, progress: boolean): void {
  let coordinate: SortCoordinateData = null;
  let scan: TableScanDescData = null;
  let reltuples: number = 0;
  let indexInfo: IndexInfo = null;
  // Initialize local tuplesort coordination state
  coordinate = new SortCoordinateData();
  coordinate.isWorker = true;
  coordinate.nParticipants = -1;
  coordinate.sharedsort = sharedsort;
  // Begin "partial" tuplesort
  state_.bs_sortstate = tuplesort_begin_index_brin(sortmem, coordinate, TUPLESORT_NONE);
  // Join parallel scan
  indexInfo = BuildIndexInfo(index);
  indexInfo.ii_Concurrent = brinshared.isconcurrent;
  scan = table_beginscan_parallel(heap, ParallelTableScanDescData.from(brinshared, 96), SO_NONE);
  reltuples = table_index_build_scan(heap, index, indexInfo, true, true, brinbuildCallbackParallel, state_, scan);
  // insert the last item
  form_and_spill_tuple(state_);
  // sort the BRIN ranges built by this worker
  tuplesort_performsort(state_.bs_sortstate);
  state_.bs_reltuples += reltuples;
  // Done.  Record ambuild statistics.
  spinOn(brinshared.$m, brinshared.$o + 44);
  brinshared.nparticipantsdone++;
  brinshared.reltuples += state_.bs_reltuples;
  brinshared.indtuples += state_.bs_numtuples;
  spinOff(brinshared.$m, brinshared.$o + 44);
  // Notify leader
  ConditionVariableSignal(brinshared.workersdonecv);
  tuplesort_end(state_.bs_sortstate);
}

/** Perform work within a launched parallel process. */
export function _brin_parallel_build_main(seg: dsm_segment, toc: shm_toc): void {
  let sharedquery: Ptr = null;
  let brinshared: BrinShared = null;
  let sharedsort: Sharedsort = null;
  let buildstate: BrinBuildState = null;
  let heapRel: RelationData = null;
  let indexRel: RelationData = null;
  let heapLockmode: LOCKMODE = 0;
  let indexLockmode: LOCKMODE = 0;
  let walusage: WalUsage = null;
  let bufferusage: BufferUsage = null;
  let sortmem: number = 0;
  // The only possible status flag that can be set to the parallel worker is
  // PROC_IN_SAFE_IC.
  // Set debug_query_string for individual workers first
  sharedquery = shm_toc_lookup(toc, PARALLEL_KEY_QUERY_TEXT, true);
  set_debug_query_string(sharedquery);
  // Report the query string from leader
  pgstat_report_activity(STATE_RUNNING, debug_query_string);
  // Look up brin shared state
  brinshared = BrinShared.of(shm_toc_lookup(toc, PARALLEL_KEY_BRIN_SHARED, false));
  // Open relations using lock modes known to be obtained by index.c
  if (!brinshared.isconcurrent) {
    heapLockmode = ShareLock;
    indexLockmode = AccessExclusiveLock;
  } else {
    heapLockmode = ShareUpdateExclusiveLock;
    indexLockmode = RowExclusiveLock;
  }
  // Track query ID
  pgstat_report_query_id(brinshared.queryid, false);
  // Open relations within worker
  heapRel = table_open(brinshared.heaprelid, heapLockmode);
  indexRel = index_open(brinshared.indexrelid, indexLockmode);
  buildstate = initialize_brin_buildstate(indexRel, null, brinshared.pagesPerRange, InvalidBlockNumber);
  // Look up shared state private to tuplesort.c
  sharedsort = Sharedsort.of(shm_toc_lookup(toc, PARALLEL_KEY_TUPLESORT, false));
  tuplesort_attach_shared(sharedsort, seg);
  // Prepare to track buffer usage during parallel execution
  InstrStartParallelQuery();
  // Might as well use reliable figure when doling out maintenance_work_mem
  // (when requested number of workers were not launched, this will be
  // somewhat higher than it is for other workers).
  sortmem = Math.trunc(maintenance_work_mem / brinshared.scantuplesortstates);
  _brin_parallel_scan_and_build(buildstate, brinshared, sharedsort, heapRel, indexRel, sortmem, false);
  // Report WAL/buffer usage during parallel execution
  bufferusage = BufferUsage.of(shm_toc_lookup(toc, PARALLEL_KEY_BUFFER_USAGE, false));
  walusage = WalUsage.of(shm_toc_lookup(toc, PARALLEL_KEY_WAL_USAGE, false));
  InstrEndParallelQuery(BufferUsage.at(bufferusage, ParallelWorkerNumber), WalUsage.at(walusage, ParallelWorkerNumber));
  index_close(indexRel, indexLockmode);
  table_close(heapRel, heapLockmode);
}

/**
 * brin_build_empty_tuple
 *   Maybe initialize a BRIN tuple representing empty range.
 *
 * Returns a BRIN tuple representing an empty page range starting at the
 * specified block number. The empty tuple is initialized only once, when it's
 * needed for the first time, stored in the memory context bs_context to ensure
 * proper life span, and reused on following calls. All empty tuples are
 * exactly the same except for the bt_blkno field, which is set to the value
 * in blkno parameter.
 */
export function brin_build_empty_tuple(state_: BrinBuildState, blkno: BlockNumber): void {
  // First time an empty tuple is requested? If yes, initialize it.
  if (state_.bs_emptyTuple === null) {
    let oldcxt: MemoryContextData = null;
    const dtuple: BrinMemTuple = brin_new_memtuple(state_.bs_bdesc);
    // Allocate the tuple in context for the whole index build.
    oldcxt = MemoryContextSwitchTo(state_.bs_context);
    state_.bs_emptyTuple = brin_form_tuple(state_.bs_bdesc, blkno, dtuple, state_.bs_emptyTupleLen$);
    MemoryContextSwitchTo(oldcxt);
  } else {
    // If we already have an empty tuple, just update the block.
    state_.bs_emptyTuple.bt_blkno = blkno;
  }
}

/**
 * brin_fill_empty_ranges
 *   Add BRIN index tuples representing empty page ranges.
 *
 * prevRange/nextRange determine for which page ranges to add empty summaries.
 * Both boundaries are exclusive, i.e. only ranges starting at blkno for which
 * (prevRange < blkno < nextRange) will be added to the index.
 *
 * If prevRange is InvalidBlockNumber, this means there was no previous page
 * range (i.e. the first empty range to add is for blkno=0).
 *
 * The empty tuple is built only once, and then reused for all future calls.
 */
export function brin_fill_empty_ranges(state_: BrinBuildState, prevRange: BlockNumber, nextRange: BlockNumber): void {
  let blkno: BlockNumber = 0;
  // If we already summarized some ranges, we need to start with the next
  // one. Otherwise start from the first range of the table.
  blkno = prevRange === InvalidBlockNumber ? 0 : (prevRange + state_.bs_pagesPerRange) >>> 0;
  // Generate empty ranges until we hit the next non-empty range.
  while (blkno < nextRange) {
    // Did we already build the empty tuple? If not, do it now.
    brin_build_empty_tuple(state_, blkno);
    brin_doinsert(state_.bs_irel, state_.bs_pagesPerRange, state_.bs_rmAccess, state_.bs_currentInsertBuf$, blkno, state_.bs_emptyTuple, state_.bs_emptyTupleLen);
    // try next page range
    blkno = (blkno + state_.bs_pagesPerRange) >>> 0;
  }
}
