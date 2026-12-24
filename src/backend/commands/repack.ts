// repack.c
//    REPACK a table; formerly known as CLUSTER.  VACUUM FULL also uses
//    parts of this code.
//
// There are two somewhat different ways to rewrite a table.  In non-
// concurrent mode, it's easy: take AccessExclusiveLock, create a new
// transient relation, copy the tuples over to the relfilenode of the new
// relation, swap the relfilenodes, then drop the old relation.
//
// In concurrent mode, we lock the table with only ShareUpdateExclusiveLock,
// then do an initial copy as above.  However, while the tuples are being
// copied, concurrent transactions could modify the table. To cope with those
// changes, we rely on logical decoding to obtain them from WAL.  A bgworker
// consumes WAL while the initial copy is ongoing (to prevent excessive WAL
// from being reserved), and accumulates the changes in a file.  Once the
// initial copy is complete, we read the changes from the file and re-apply
// them on the new heap.  Then we upgrade our ShareUpdateExclusiveLock to
// AccessExclusiveLock and swap the relfilenodes.  This way, the time we hold
// a strong lock on the table is much reduced, and the bloat is eliminated.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994-5, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/repack.c
import { heap_attisnull, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open, try_relation_open } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { toast_get_valid_index } from '../access/common/toast_internals.ts';
import { heap_getnext } from '../access/heap/heapam.ts';
import { GetHeapamTableAmRoutine } from '../access/heap/heapam_handler.ts';
import { IndexAmTranslateCompareType } from '../access/index/amapi.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { index_beginscan, index_close, index_endscan, index_getnext_slot, index_open, index_rescan } from '../access/index/indexam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_beginscan_catalog, table_slot_callbacks } from '../access/table/tableam.ts';
import { CommandCounterIncrement, CommitTransactionCommand, GetCurrentCommandId, PreventInTransactionBlock, StartTransactionCommand } from '../access/transam/xact.ts';
import { GetFlushRecPtr, GetXLogInsertEndRecPtr, XLogFlush, wal_level } from '../access/transam/xlog.ts';
import { pg_class_aclcheck_ext } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex, IsCatalogRelation, IsSystemClass, IsSystemRelation, IsToastRelation } from '../catalog/catalog.ts';
import { performDeletion } from '../catalog/dependency.ts';
import { RelationClearMissing, heap_create_with_catalog } from '../catalog/heap.ts';
import { IndexGetRelation, index_create_copy, reindex_relation } from '../catalog/index.ts';
import { CatalogCloseIndexes, CatalogOpenIndexes, CatalogTupleInsert, CatalogTupleUpdate, CatalogTupleUpdateWithInfo } from '../catalog/indexing.ts';
import { LookupCreationNamespace, RangeVarGetRelidExtended, isTempOrTempToastNamespace } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, object_access_hook } from '../catalog/objectaccess.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { changeDependencyFor, deleteDependencyRecordsFor, recordDependencyOn } from '../catalog/pg_depend.ts';
import { find_all_inheritors } from '../catalog/pg_inherits.ts';
import { NewHeapCreateToastTable } from '../catalog/toasting.ts';
import { analyze_rel } from './analyze.ts';
import { defGetBoolean } from './define.ts';
import { ChooseRelationName } from './indexcmds.ts';
import { CheckTableNotInUse, RangeVarCallbackMaintainsTable, RenameRelationInternal, ResetRelRewrite } from './tablecmds.ts';
import { vacuum_get_cutoffs } from './vacuum.ts';
import { ExecCloseIndices, ExecInsertIndexTuples, ExecOpenIndices } from '../executor/execIndexing.ts';
import { InitResultRelInfo } from '../executor/execMain.ts';
import { ExecDropSingleTupleTableSlot, ExecForceStoreHeapTuple, MakeSingleTupleTableSlot, TTSOpsVirtual } from '../executor/execTuples.ts';
import { CreateExecutorState, ExecInitRangeTable, FreeExecutorState, MakePerTupleExprContext } from '../executor/execUtils.ts';
import { pq_getmsgbyte } from '../libpq/pqformat.ts';
import { pq_parse_errornotice } from '../libpq/pqmq.ts';
import { bms_add_member, bms_make_singleton } from '../nodes/bitmapset.ts';
import { lappend, lappend_oid, list_free, list_make1_impl } from '../nodes/list.ts';
import { plan_cluster_use_sort } from '../optimizer/plan/planner.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { addRTEPermissionInfo, getRTEPermissionInfo } from '../parser/parse_relation.ts';
import { GetBackgroundWorkerPid, RegisterDynamicBackgroundWorker, TerminateBackgroundWorker, WaitForBackgroundWorkerShutdown } from '../postmaster/bgworker.ts';
import { RelationGetNumberOfBlocksInFork } from '../storage/buffer/bufmgr.ts';
import { BufFileClose, BufFileOpenFileSet, BufFileReadExact, BufFileReadMaybeEOF } from '../storage/file/buffile.ts';
import { SharedFileSetInit } from '../storage/file/sharedfileset.ts';
import { dsm_create, dsm_detach, dsm_segment_address, dsm_segment_handle } from '../storage/ipc/dsm.ts';
import { before_shmem_exit, cancel_before_shmem_exit } from '../storage/ipc/ipc.ts';
import { ResetLatch, SetLatch, WaitLatch } from '../storage/ipc/latch.ts';
import { shm_mq_attach, shm_mq_create, shm_mq_detach, shm_mq_get_queue, shm_mq_get_sender, shm_mq_receive, shm_mq_set_handle, shm_mq_set_receiver } from '../storage/ipc/shm_mq.ts';
import { ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariablePrepareToSleep, ConditionVariableSleep } from '../storage/lmgr/condition_variable.ts';
import { LockRelationOid } from '../storage/lmgr/lmgr.ts';
import { TransferPredicateLocksToHeapRelation } from '../storage/lmgr/predicate.ts';
import { BecomeLockGroupLeader, LockTimeout, MyProc, TransactionTimeout } from '../storage/lmgr/proc.ts';
import { pgstat_progress_end_command, pgstat_progress_incr_param, pgstat_progress_start_command, pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../utils/activity/backend_progress.ts';
import { CacheInvalidateCatalog, CacheInvalidateRelcacheByTuple } from '../utils/cache/inval.ts';
import { get_index_isclustered, get_namespace_name, get_opcode, get_opfamily_member, get_rel_name, get_rel_namespace, get_rel_relkind, get_relname_relid } from '../utils/cache/lsyscache.ts';
import { RelationAssumeNewRelfilelocator, RelationGetIndexList, RelationGetReplicaIndex } from '../utils/cache/relcache.ts';
import { RelationMapOidToFilenumber, RelationMapRemoveMapping, RelationMapUpdateMap } from '../utils/cache/relmapper.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCacheCopy, SearchSysCacheExists, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { ThrowErrorData, errcode, errdetail, errdetail_plural, errhint, errmsg } from '../utils/error/elog.ts';
import { FunctionCall2Coll } from '../utils/fmgr/fmgr.ts';
import { InterruptHoldoffCount, MyDatabaseId, MyLatch, MyProcNumber, MyProcPid, allowSystemTableMods, set_InterruptHoldoffCount, set_InterruptPending } from '../utils/init/globals.ts';
import { GetUserId, GetUserIdAndSecContext, SetUserIdAndSecContext } from '../utils/init/miscinit.ts';
import { AtEOXact_GUC, NewGUCNestLevel, RestrictSearchPath } from '../utils/misc/guc.ts';
import { temp_file_limit } from '../utils/misc/guc_tables.ts';
import { InjectionPointRun } from '../utils/misc/injection_point.ts';
import { pg_rusage_init, pg_rusage_show } from '../utils/misc/pg_rusage.ts';
import { MemoryContextDelete, MemoryContextReset, PortalContext, TopMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { GetActiveSnapshot, GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot, RestoreSnapshot, UpdateActiveSnapshotCommandId } from '../utils/time/snapmgr.ts';
import { psprintf } from '../../common/psprintf.ts';
import { appendBinaryStringInfo, appendStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { COMPARE_EQ } from '../../include/access/cmptype.ts';
import { HEAPTUPLESIZE, HeapTupleData } from '../../include/access/htup.ts';
import { HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { InvalidMultiXactId } from '../../include/access/multixact.ts';
import { MultiXactIdPrecedes } from '../../include/access/multixact.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber, InvalidStrategy } from '../../include/access/stratnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { TABLE_DELETE_NO_LOGICAL, TABLE_INSERT_NO_LOGICAL, TABLE_UPDATE_NO_LOGICAL, TM_FailureData, TM_Ok, TU_None, TU_Summarizing } from '../../include/access/tableam.ts';
import { table_endscan, table_relation_copy_for_cluster, table_tuple_delete, table_tuple_insert, table_tuple_update } from '../../include/access/tableam.inline.ts';
import { InvalidTransactionId } from '../../include/access/transam.ts';
import { TransactionIdPrecedes } from '../../include/access/transam.inline.ts';
import { TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_INTERNAL, PERFORM_DELETION_INTERNAL } from '../../include/catalog/dependency.ts';
import { INDEX_CREATE_SUPPRESS_PROGRESS, REINDEX_REL_CHECK_CONSTRAINTS, REINDEX_REL_FORCE_INDEXES_PERMANENT, REINDEX_REL_FORCE_INDEXES_UNLOGGED, REINDEX_REL_SUPPRESS_INDEX_USE, ReindexParams } from '../../include/catalog/index.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { AccessMethodRelationId, BTREE_AM_OID } from '../../include/catalog/pg_am_d.ts';
import { FormData_pg_attrdef } from '../../include/catalog/pg_attrdef.ts';
import { Anum_pg_attrdef_adrelid, Anum_pg_attrdef_oid, AttrDefaultIndexId, AttrDefaultOidIndexId, AttrDefaultRelationId } from '../../include/catalog/pg_attrdef_d.ts';
import { Anum_pg_attribute_atthasdef, AttributeRelationId } from '../../include/catalog/pg_attribute_d.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { Anum_pg_class_reloptions, RELKIND_INDEX, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_TOASTVALUE, RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RELPERSISTENCE_UNLOGGED, REPLICA_IDENTITY_FULL, REPLICA_IDENTITY_NOTHING, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_constraint } from '../../include/catalog/pg_constraint.ts';
import { Anum_pg_constraint_conindid, Anum_pg_constraint_conrelid, Anum_pg_constraint_oid, ConstraintOidIndexId, ConstraintRelationId, ConstraintRelidTypidNameIndexId } from '../../include/catalog/pg_constraint_d.ts';
import { FormData_pg_index } from '../../include/catalog/pg_index.ts';
import { Anum_pg_index_indisclustered, Anum_pg_index_indpred, Anum_pg_index_indrelid, IndexIndrelidIndexId, IndexRelationId } from '../../include/catalog/pg_index_d.ts';
import { ATTNUM, INDEXRELID, RELOID } from '../../include/catalog/syscache_ids.ts';
import { PROGRESS_REPACK_COMMAND, PROGRESS_REPACK_HEAP_TUPLES_DELETED, PROGRESS_REPACK_HEAP_TUPLES_INSERTED, PROGRESS_REPACK_HEAP_TUPLES_UPDATED, PROGRESS_REPACK_INDEX_REBUILD_COUNT, PROGRESS_REPACK_INDEX_RELID, PROGRESS_REPACK_PHASE, PROGRESS_REPACK_PHASE_CATCH_UP, PROGRESS_REPACK_PHASE_FINAL_CLEANUP, PROGRESS_REPACK_PHASE_REBUILD_INDEX, PROGRESS_REPACK_PHASE_SWAP_REL_FILES } from '../../include/commands/progress.ts';
import { CLUOPT_ANALYZE, CLUOPT_CONCURRENT, CLUOPT_RECHECK, CLUOPT_RECHECK_ISCLUSTERED, CLUOPT_VERBOSE, ClusterParams } from '../../include/commands/repack.ts';
import { CHANGE_DELETE, CHANGE_INSERT, CHANGE_UPDATE_NEW, CHANGE_UPDATE_OLD, DecodingWorkerShared, REPACK_ERROR_QUEUE_SIZE } from '../../include/commands/repack_internal.ts';
import { VACOPT_ANALYZE, VACOPT_VERBOSE, VacuumCutoffs, VacuumParams } from '../../include/commands/vacuum.ts';
import { MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { EIIT_IS_UPDATE, EIIT_ONLY_SUMMARIZING } from '../../include/executor/executor.ts';
import { ExecClearTuple, slot_attisnull, slot_getsomeattrs } from '../../include/executor/tuptable.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { PqMsg_ErrorResponse, PqMsg_NoticeResponse, PqRepackMsg_Terminate } from '../../include/libpq/protocol.ts';
import { SECURITY_RESTRICTED_OPERATION } from '../../include/miscadmin.ts';
import { ResultRelInfo } from '../../include/nodes/execnodes.ts';
import { T_List, T_RangeTblEntry, T_ResultRelInfo } from '../../include/nodes/nodes.ts';
import { ACL_MAINTAIN, DROP_RESTRICT, REPACK_COMMAND_CLUSTER, REPACK_COMMAND_REPACK, REPACK_COMMAND_VACUUMFULL, RTE_RELATION, RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth_oid } from '../../include/nodes/pg_list.inline.ts';
import { ONCOMMIT_NOOP } from '../../include/nodes/primnodes.ts';
import { MAXPGPATH, NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { BGWH_POSTMASTER_DIED, BGWH_STARTED, BGWH_STOPPED, BGWORKER_BACKEND_DATABASE_CONNECTION, BGWORKER_SHMEM_ACCESS, BGW_MAXLEN, BGW_NEVER_RESTART, BackgroundWorker, BgWorkerStart_RecoveryFinished } from '../../include/postmaster/bgworker.ts';
import { ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { SHM_MQ_DETACHED, SHM_MQ_SUCCESS, SHM_MQ_WOULD_BLOCK } from '../../include/storage/shm_mq.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET } from '../../include/storage/waiteventset.ts';
import { O_RDONLY } from '../../include/system.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { PROGRESS_COMMAND_REPACK } from '../../include/utils/backend_progress.ts';
import { DEBUG2, ErrorData, INFO } from '../../include/utils/elog.ts';
import { F_BOOLEQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { PGRUsage } from '../../include/utils/pg_rusage.ts';
import { StdRdOptions } from '../../include/utils/rel.ts';
import { WAIT_EVENT_BGWORKER_STARTUP, WAIT_EVENT_REPACK_WORKER_EXPORT } from '../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, addrOf, alignDown, alignPtr, allocObjs, allocOf, byteBox, copyAs, elemAt, fieldBox, fillAs, intPtr, makeNode, memset, newArray, newBytes, padArray, rawOf, refAt, scalarBox, subArr, toInt16, toInt8, typed } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetPointer, ObjectIdGetDatum, UInt32GetDatum, VARATT_IS_EXTERNAL_INDIRECT, VARATT_IS_EXTERNAL_ONDISK, VARSIZE_ANY } from '../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, spinOff, spinOn } from '../../runtime/process.ts';
import { testing } from '../../runtime/testing.ts';
import type { BackgroundWorkerHandle } from '../postmaster/bgworker.ts';
import type { BufFile } from '../storage/file/buffile.ts';
import type { dsm_segment } from '../storage/ipc/dsm.ts';
import type { shm_mq, shm_mq_handle } from '../storage/ipc/shm_mq.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { IndexScanDescData, SysScanDescData, TableScanDescData } from '../../include/access/relscan.ts';
import type { StrategyNumber } from '../../include/access/stratnum.ts';
import type { TM_Result, TU_UpdateIndexes } from '../../include/access/tableam.ts';
import type { CompactAttribute, TupleDescData } from '../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { MultiXactId, TransactionId } from '../../include/c.ts';
import type { ConcurrentChangeKind } from '../../include/commands/repack_internal.ts';
import type { RelFileNumber } from '../../include/common/relpath.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EState } from '../../include/nodes/execnodes.ts';
import type { LockTupleMode } from '../../include/nodes/lockoptions.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { DefElem, RTEPermissionInfo, RepackCommand, RepackStmt } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BgwHandleStatus } from '../../include/postmaster/bgworker.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { shm_mq_result } from '../../include/storage/shm_mq.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

export const WORKER_FILE_SNAPSHOT = 0;

/**
 * This struct is used to pass around the information on tables to be
 * clustered. We need this so we can make a list of them when invoked without
 * a specific table/index pair.
 */
export class RelToCluster extends Struct {
  tableOid: Oid = 0;
  indexOid: Oid = 0;
  $copy(s: any): void { this.tableOid = s.tableOid; this.indexOid = s.indexOid; }
  $clear(): void { this.tableOid = 0; this.indexOid = 0; }
  static at(p: RelToCluster, i: number): RelToCluster { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["tableOid", 0, "u32", 0], ["indexOid", 4, "u32", 0]];
}

/** Information needed to apply concurrent data changes. */
export class ChangeContext extends Struct {
  cc_rel: RelationData = null;
  cc_rri: ResultRelInfo = null;
  cc_estate: EState = null;
  cc_tupdesc: TupleDescData = null;
  cc_ident_index: RelationData = null;
  cc_ident_key: ScanKeyData = null;
  cc_ident_key_nentries: number = 0;
  cc_last_key_attno: AttrNumber = 0;
  cc_file_seq: number = 0;
  $copy(s: any): void { this.cc_rel = s.cc_rel; this.cc_rri = s.cc_rri; this.cc_estate = s.cc_estate; this.cc_tupdesc = s.cc_tupdesc; this.cc_ident_index = s.cc_ident_index; this.cc_ident_key = s.cc_ident_key; this.cc_ident_key_nentries = s.cc_ident_key_nentries; this.cc_last_key_attno = s.cc_last_key_attno; this.cc_file_seq = s.cc_file_seq; }
  $clear(): void { this.cc_rel = null; this.cc_rri = null; this.cc_estate = null; this.cc_tupdesc = null; this.cc_ident_index = null; this.cc_ident_key = null; this.cc_ident_key_nentries = 0; this.cc_last_key_attno = 0; this.cc_file_seq = 0; }
  static at(p: ChangeContext, i: number): ChangeContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["cc_rel", 0, "ptr", 0], ["cc_rri", 8, "ptr", 0], ["cc_estate", 16, "ptr", 0], ["cc_tupdesc", 24, "ptr", 0], ["cc_ident_index", 32, "ptr", 0], ["cc_ident_key", 40, "ptr", 0], ["cc_ident_key_nentries", 48, "i32", 0], ["cc_last_key_attno", 52, "i16", 0], ["cc_file_seq", 56, "i32", 0]];
}

/** Backend-local information to control the decoding worker. */
export class DecodingWorker extends Struct {
  handle$v: BackgroundWorkerHandle = null;
  handle$p: Arr<BackgroundWorkerHandle> = null;
  get handle(): BackgroundWorkerHandle { const p = this.handle$p; return p === null ? this.handle$v : p[0]; }
  set handle(v: BackgroundWorkerHandle) { const p = this.handle$p; if (p === null) this.handle$v = v; else p[0] = v; }
  get handle$(): Arr<BackgroundWorkerHandle> { return (this.handle$p ??= fieldBox(this.handle$v, "ptr")); }
  seg: dsm_segment = null;
  error_mqh: shm_mq_handle = null;
  $copy(s: any): void { this.handle = s.handle; this.seg = s.seg; this.error_mqh = s.error_mqh; }
  $clear(): void { this.handle = null; this.seg = null; this.error_mqh = null; }
  static at(p: DecodingWorker, i: number): DecodingWorker { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["handle", 0, "ptr", 0], ["seg", 8, "ptr", 0], ["error_mqh", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'repack.c';

// This struct is used to pass around the information on tables to be
// clustered. We need this so we can make a list of them when invoked without
// a specific table/index pair.
// The first file exported by the decoding worker must contain a snapshot, the
// following ones contain the data changes.
// Information needed to apply concurrent data changes.
// The relation the changes are applied to.
// Needed to update indexes of cc_rel.
// The tuple descriptor to deform decoded tuples with; it must have the
// attmissingval values from the relation being repacked.
// Existing tuples to UPDATE and DELETE are located via this index. We
// keep the scankey in partially initialized state to avoid repeated work.
// sk_argument is completed on the fly.
// The latest column we need to deform to have the tuple identity
// Sequential number of the file containing the changes.
// Backend-local information to control the decoding worker.
// The worker.
// DecodingWorkerShared is in this segment.
// Handle of the error queue.
// Pointer to currently running decoding worker.
export let decoding_worker: DecodingWorker = null;
export function set_decoding_worker(v: DecodingWorker): DecodingWorker { return (decoding_worker = v); }

// Is there a message sent by a repack worker that the backend needs to
// receive?
export let RepackMessagePending: number = 0;
export function set_RepackMessagePending(v: number): number { return (RepackMessagePending = v); }

/**
 * The repack code allows for processing multiple tables at once. Because
 * of this, we cannot just run everything on a single transaction, or we
 * would be forced to acquire exclusive locks on all the tables being
 * clustered, simultaneously --- very likely leading to deadlock.
 *
 * To solve this we follow a similar strategy to VACUUM code, processing each
 * relation in a separate transaction. For this to work, we need to:
 *
 * - provide a separate memory context so that we can pass information in
 *   a way that survives across transactions
 * - start a new transaction every time a new relation is clustered
 * - check for validity of the information on to-be-clustered relations,
 *   as someone might have deleted a relation behind our back, or
 *   clustered one on a different index
 * - end the transaction
 *
 * The single-relation case does not have any such overhead.
 *
 * We also allow a relation to be repacked following an index, but without
 * naming a specific one.  In that case, the indisclustered bit will be
 * looked up, and an ERROR will be thrown if no so-marked index is found.
 */
export function ExecRepack(pstate: ParseState, stmt: RepackStmt, isTopLevel: boolean): void {
  let rel: RelationData = null;
  let repack_context: MemoryContextData = null;
  let lockmode: LOCKMODE = 0;
  let rtcs: List = null;
  let verbose: boolean = false;
  let analyze: boolean = false;
  let concurrently: boolean = false;
  // Parse option list
  {
    let opt: DefElem = null;
    let opt__outerloop: DefElem = intPtr(1);
    for (; opt__outerloop; opt__outerloop = null) {
      for (let opt__state = { l: stmt.params, i: 0 } as ForEachState; opt__state.l !== null && opt__state.i < opt__state.l.length && (opt = ListCell.at(opt__state.l.elements, opt__state.i).ptr_value, true); opt__state.i++) {
        if (strcmp(opt.defname, $("verbose")) === 0) {
          verbose = defGetBoolean(opt);
        } else if (strcmp(opt.defname, $("analyze")) === 0 || strcmp(opt.defname, $("analyse")) === 0) {
          if (stmt.command !== REPACK_COMMAND_REPACK) {
            throw ereport(21, $c, 280, 'ExecRepack')(errcode(1088), errmsg("ANALYZE option not supported for %s", RepackCommandAsString(stmt.command)));
          }
          analyze = defGetBoolean(opt);
        } else if (strcmp(opt.defname, $("concurrently")) === 0) {
          if (stmt.command !== REPACK_COMMAND_REPACK) {
            throw ereport(21, $c, 289, 'ExecRepack')(errcode(1088), errmsg("CONCURRENTLY option not supported for %s", RepackCommandAsString(stmt.command)));
          }
          concurrently = defGetBoolean(opt);
        } else {
          throw ereport(21, $c, 296, 'ExecRepack')(errcode(16801924), errmsg("unrecognized %s option \"%s\"", RepackCommandAsString(stmt.command), opt.defname), parser_errposition(pstate, opt.location));
        }
      }
    }
  }
  const params = new ClusterParams();
  params.options = (params.options | ((verbose ? CLUOPT_VERBOSE : 0) | (analyze ? CLUOPT_ANALYZE : 0) | (concurrently ? CLUOPT_CONCURRENT : 0)) >>> 0) >>> 0;
  // Determine the lock mode to use.
  lockmode = RepackLockLevel((params.options & CLUOPT_CONCURRENT) !== 0);
  if ((params.options & CLUOPT_CONCURRENT) !== 0) {
    // In concurrent mode, make sure we're not in a transaction block.
    //
    // The reason is that repack_setup_logical_decoding() could wait
    // indefinitely for our XID to complete. (The deadlock detector would
    // not recognize it because we'd be waiting for ourselves, i.e. no
    // real lock conflict.) It would be possible to run in a transaction
    // block if we had no XID, but this restriction is simpler for users
    // to understand and we don't lose any functionality.
    PreventInTransactionBlock(isTopLevel, $("REPACK (CONCURRENTLY)"));
  } else if ((params.options & CLUOPT_ANALYZE) !== 0) {
    // With ANALYZE, process_single_relation() would commit the current
    // transaction and start a new one, which would break our state if
    // we're in a transaction block or PL-execution environment.  Reject
    // the option in that case.  It may be possible to remove this
    // restriction in the future.
    PreventInTransactionBlock(isTopLevel, $("REPACK (ANALYZE)"));
  }
  // If a single relation is specified, process it and we're done ... unless
  // the relation is a partitioned table, in which case we fall through.
  if (stmt.relation !== null) {
    rel = process_single_relation(stmt, lockmode, isTopLevel, params);
    if (rel === null) {
      return; // all done
    }
  }
  // Don't allow ANALYZE in the multiple-relation case for now.  Maybe we
  // can add support for this later.
  if (params.options & CLUOPT_ANALYZE) {
    throw ereport(21, $c, 354, 'ExecRepack')(errcode(1088), errmsg("cannot execute %s on multiple tables", "REPACK (ANALYZE)"));
  }
  // By here, we know we are in a multi-table situation.
  //
  // Concurrent processing is currently considered rather special (e.g. in
  // terms of resources consumed) so it is not performed in bulk.
  if (params.options & CLUOPT_CONCURRENT) {
    if (rel !== null) {
      throw ereport(21, $c, 370, 'ExecRepack')(errcode(1088), errmsg("%s is not supported for partitioned tables", "REPACK (CONCURRENTLY)"), errhint("Consider running the command on individual partitions."));
    } else {
      throw ereport(21, $c, 377, 'ExecRepack')(errcode(1088), errmsg("%s requires an explicit table name", "REPACK (CONCURRENTLY)"));
    }
  }
  // In order to avoid holding locks for too long, we want to process each
  // table in its own transaction.  This forces us to disallow running
  // inside a user transaction block.
  PreventInTransactionBlock(isTopLevel, RepackCommandAsString(stmt.command));
  // Also, we need a memory context to hold our list of relations
  repack_context = AllocSetContextCreateInternal(PortalContext, $("Repack"), 0, 8192, 8388608);
  // Since we open a new transaction for each relation, we have to check
  // that the relation still is what we think it is.
  //
  // In single-transaction CLUSTER, we don't need the overhead.
  params.options = (params.options | CLUOPT_RECHECK) >>> 0;
  // If we don't have a relation yet, determine a relation list.  If we do,
  // then it must be a partitioned table, and we want to process its
  // partitions.  Note that we don't acquire any locks on these tables, so
  // the returned list must be treated with suspicion.
  if (rel === null) {
    rtcs = get_tables_to_repack(stmt.command, stmt.usingindex, repack_context);
    params.options = (params.options | CLUOPT_RECHECK_ISCLUSTERED) >>> 0;
  } else {
    rtcs = get_tables_to_repack_partitioned(stmt, rel, repack_context);
    rel = null; // clobber no longer valid pointer
  }
  // Commit to get out of starting transaction
  PopActiveSnapshot();
  CommitTransactionCommand();
  // Cluster the tables, each in a separate transaction
  {
    let rtc: RelToCluster = null;
    let rtc__outerloop: RelToCluster = intPtr(1);
    for (; rtc__outerloop; rtc__outerloop = null) {
      for (let rtc__state = { l: rtcs, i: 0 } as ForEachState; rtc__state.l !== null && rtc__state.i < rtc__state.l.length && (rtc = ListCell.at(rtc__state.l.elements, rtc__state.i).ptr_value, true); rtc__state.i++) {
        // Start a new transaction for each relation.
        StartTransactionCommand();
        // Open the target table.  It may have been dropped or replaced with
        // something different, in which case silently skip it.
        rel = try_relation_open(rtc.tableOid, lockmode);
        if (rel === null) {
          CommitTransactionCommand();
          continue;
        }
        if (rel.rd_rel.relkind !== RELKIND_RELATION && rel.rd_rel.relkind !== RELKIND_MATVIEW) {
          relation_close(rel, lockmode);
          CommitTransactionCommand();
          continue;
        }
        // functions in indexes may want a snapshot set
        PushActiveSnapshot(GetTransactionSnapshot());
        // Process this table
        cluster_rel(stmt.command, rel, rtc.indexOid, params, isTopLevel);
        // cluster_rel closes the relation, but keeps lock
        PopActiveSnapshot();
        CommitTransactionCommand();
      }
    }
  }
  // Start a new transaction for the cleanup work.
  StartTransactionCommand();
  // Clean up working storage
  MemoryContextDelete(repack_context);
}

/**
 * In the non-concurrent case, we obtain AccessExclusiveLock throughout the
 * operation to avoid any lock-upgrade hazards.  In the concurrent case, we
 * grab ShareUpdateExclusiveLock (just like VACUUM) for most of the
 * processing and only acquire AccessExclusiveLock at the end, to swap the
 * relation -- supposedly for a short time.
 */
export function RepackLockLevel(concurrent: boolean): LOCKMODE {
  if (concurrent) {
    return ShareUpdateExclusiveLock;
  } else {
    return AccessExclusiveLock;
  }
}

/**
 * cluster_rel
 *
 * This clusters the table by creating a new, clustered table and
 * swapping the relfilenumbers of the new table and the old table, so
 * the OID of the original table is preserved.  Thus we do not lose
 * GRANT, inheritance nor references to this table.
 *
 * Indexes are rebuilt too, via REINDEX. Since we are effectively bulk-loading
 * the new table, it's better to create the indexes afterwards than to fill
 * them incrementally while we load the table.
 *
 * If indexOid is InvalidOid, the table will be rewritten in physical order
 * instead of index order.
 *
 * Note that, in the concurrent case, the function releases the lock at some
 * point, in order to get AccessExclusiveLock for the final steps (i.e. to
 * swap the relation files). To make things simpler, the caller should expect
 * OldHeap to be closed on return, regardless CLUOPT_CONCURRENT. (The
 * AccessExclusiveLock is kept till the end of the transaction.)
 *
 * 'cmd' indicates which command is being executed, to be used for error
 * messages.
 */
export function cluster_rel(cmd: RepackCommand, OldHeap: RelationData, indexOid: Oid, params: ClusterParams, isTopLevel: boolean): void {
  let tableOid: Oid = 0;
  let index: RelationData = null;
  let lmode: LOCKMODE = 0;
  let save_userid = [0];
  let save_sec_context = [0];
  let save_nestlevel: number = 0;
  let verbose: boolean = false;
  let recheck: boolean = false;
  let concurrent: boolean = false;
  let ident_idx = [0];
  let progress_index: Arr<number>;
  let progress_values: Arr<bigint>;
  out: {
    tableOid = OldHeap.rd_id;
    verbose = (params.options & CLUOPT_VERBOSE) !== 0;
    recheck = (params.options & CLUOPT_RECHECK) !== 0;
    concurrent = (params.options & CLUOPT_CONCURRENT) !== 0;
    ident_idx[0] = InvalidOid;
    progress_index = new Int32Array([PROGRESS_REPACK_COMMAND, PROGRESS_REPACK_INDEX_RELID]);
    progress_values = new BigInt64Array([BigInt(cmd), BigInt(indexOid)]);
    // Determine the lock mode to use.
    lmode = RepackLockLevel(concurrent);
    // Check some preconditions in the concurrent case.  This also obtains the
    // replica index OID.
    if (concurrent) {
      check_concurrent_repack_requirements(OldHeap, ident_idx);
    }
    // In concurrent mode, also lock the toast table.  Otherwise it would be
    // possible for the toast relfilenode to change (e.g. because VACUUM FULL
    // or REPACK is run on it).  This would break concurrent repack's system
    // for skipping decoding changes in other tables -- see
    // change_useless_for_repack().
    if (concurrent && OldHeap.rd_rel.reltoastrelid !== 0) {
      LockRelationOid(OldHeap.rd_rel.reltoastrelid, lmode);
    }
    // Also check the state of indexes; this can abort the command for REPACK.
    // Historically this hasn't affected CLUSTER or VACUUM FULL, so don't do
    // it for those commands.
    if (cmd === REPACK_COMMAND_REPACK) {
      check_index_requirements(OldHeap, cmd);
    }
    // Check for user-requested abort.
    CHECK_FOR_INTERRUPTS();
    pgstat_progress_start_command(PROGRESS_COMMAND_REPACK, tableOid);
    // Report the ordering index even when using a sequential scan and sort.
    pgstat_progress_update_multi_param(2, progress_index, progress_values);
    // Switch to the table owner's userid, so that any index functions are run
    // as that user.  Also lock down security-restricted operations and
    // arrange to make GUC variable changes local to this command.
    GetUserIdAndSecContext(save_userid, save_sec_context);
    SetUserIdAndSecContext(OldHeap.rd_rel.relowner, save_sec_context[0] | SECURITY_RESTRICTED_OPERATION);
    save_nestlevel = NewGUCNestLevel();
    RestrictSearchPath();
    // Recheck that the relation is still what it was when we started.
    //
    // Note that it's critical to skip this in single-relation CLUSTER;
    // otherwise, we would reject an attempt to cluster using a
    // not-previously-clustered index.
    if (recheck && !cluster_rel_recheck(cmd, OldHeap, indexOid, save_userid[0], lmode, params.options | 0)) {
      break out;
    }
    // We allow repacking shared catalogs only when not using an index. It
    // would work to use an index in most respects, but the index would only
    // get marked as indisclustered in the current database, leading to
    // unexpected behavior if CLUSTER were later invoked in another database.
    if (indexOid !== 0 && OldHeap.rd_rel.relisshared) {
      throw ereport(21, $c, 594, 'cluster_rel')(errcode(1088), errmsg("cannot execute %s on a shared catalog", cmd === REPACK_COMMAND_REPACK ? $("REPACK ... USING INDEX") : $("CLUSTER")), errdetail("Marking an index as clustered on a shared catalog would only take effect in the current database."));
    }
    // - translator: first %s is name of a SQL command, eg. REPACK
    // The CONCURRENTLY case should have been rejected earlier because it does
    // not support system catalogs.
    // Don't process temp tables of other backends ... their local buffer
    // manager is not going to cope.
    if (OldHeap.rd_rel.relpersistence === 116 /* 't' */ && !OldHeap.rd_islocaltemp) {
      throw ereport(21, $c, 612, 'cluster_rel')(errcode(1088), errmsg("cannot execute %s on temporary tables of other sessions", RepackCommandAsString(cmd)));
    }
    // - translator: first %s is name of a SQL command, eg. REPACK
    // Also check for active uses of the relation in the current transaction,
    // including open scans and pending AFTER trigger events.
    CheckTableNotInUse(OldHeap, RepackCommandAsString(cmd));
    // Check heap and index are valid to cluster on
    if (indexOid !== 0) {
      // verify the index is good and lock it
      check_index_is_clusterable(OldHeap, indexOid, lmode);
      // also open it
      index = index_open(indexOid, NoLock);
    } else {
      index = null;
    }
    // When allow_system_table_mods is turned off, we disallow repacking a
    // catalog on a particular index unless that's already the clustered index
    // for that catalog.
    //
    // XXX We don't check for this in CLUSTER, because it's historically been
    // allowed.
    if (cmd !== REPACK_COMMAND_CLUSTER && !allowSystemTableMods && indexOid !== 0 && IsCatalogRelation(OldHeap) && !index.rd_index.indisclustered) {
      throw ereport(21, $c, 646, 'cluster_rel')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", OldHeap.rd_rel.relname.data), errdetail("System catalogs can only be clustered by the index they're already clustered on, if any, unless \"%s\" is enabled.", "allow_system_table_mods"));
    }
    // Quietly ignore the request if this is a materialized view which has not
    // been populated from its query. No harm is done because there is no data
    // to deal with, and we don't want to throw an error if this is part of a
    // multi-relation request -- for example, CLUSTER was run on the entire
    // database.
    if (OldHeap.rd_rel.relkind === RELKIND_MATVIEW && !OldHeap.rd_rel.relispopulated) {
      if (index) {
        index_close(index, lmode);
      }
      relation_close(OldHeap, lmode);
      break out;
    }
    // All predicate locks on the tuples or pages are about to be made
    // invalid, because we move tuples around.  Promote them to relation
    // locks.  Predicate locks on indexes will be promoted when they are
    // reindexed.
    //
    // During concurrent processing, the heap as well as its indexes stay in
    // operation, so we postpone this step until they are locked using
    // AccessExclusiveLock near the end of the processing.
    if (!concurrent) {
      TransferPredicateLocksToHeapRelation(OldHeap);
    }
    // rebuild_relation does all the dirty work, and closes OldHeap and index,
    // if valid.
    //
    // In concurrent mode, make sure the worker terminates; normally it does
    // so by itself, but a PG_ENSURE_ERROR_CLEANUP callback ensures that this
    // happens even in case this backend dies early on a FATAL exit.  Normal
    // mode doesn't need that overhead.
    if (concurrent) {
      before_shmem_exit(stop_repack_decoding_worker_cb, 0);
      const $ctx1 = tryStart();
      try {
        {
          rebuild_relation(OldHeap, index, verbose, ident_idx[0]);
        }
        cancel_before_shmem_exit(stop_repack_decoding_worker_cb, 0);
      } catch ($e) {
        catchError($e, $ctx1);
        {
          cancel_before_shmem_exit(stop_repack_decoding_worker_cb, 0);
          stop_repack_decoding_worker_cb(0, 0);
          throw rethrow();
        }
      }
      tryEnd($ctx1);
      stop_repack_decoding_worker();
    } else {
      rebuild_relation(OldHeap, index, verbose, ident_idx[0]);
    }
  }
  // Roll back any GUC changes executed by index functions
  AtEOXact_GUC(false, save_nestlevel);
  // Restore userid and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  pgstat_progress_end_command();
}

/**
 * Check if the table (and its index) still meets the requirements of
 * cluster_rel().
 */
export function cluster_rel_recheck(cmd: RepackCommand, OldHeap: RelationData, indexOid: Oid, userid: Oid, lmode: LOCKMODE, options: number): boolean {
  const tableOid: Oid = OldHeap.rd_id;
  // Check that the user still has privileges for the relation
  if (!repack_is_permitted_for_relation(cmd, tableOid, userid, true)) {
    relation_close(OldHeap, lmode);
    return false;
  }
  // Silently skip a temp table for a remote session.  Only doing this check
  // in the "recheck" case is appropriate (which currently means somebody is
  // executing a database-wide CLUSTER or on a partitioned table), because
  // there is another check in cluster() which will stop any attempt to
  // cluster remote temp tables by name.  There is another check in
  // cluster_rel which is redundant, but we leave it for extra safety.
  if (OldHeap.rd_rel.relpersistence === 116 /* 't' */ && !OldHeap.rd_islocaltemp) {
    relation_close(OldHeap, lmode);
    return false;
  }
  if (indexOid !== 0) {
    // Check that the index still exists
    if (!SearchSysCacheExists(RELOID, ObjectIdGetDatum(indexOid), 0, 0, 0)) {
      relation_close(OldHeap, lmode);
      return false;
    }
    // Check that the index is still the one with indisclustered set, if
    // needed.
    if ((options & CLUOPT_RECHECK_ISCLUSTERED) !== 0 && !get_index_isclustered(indexOid)) {
      relation_close(OldHeap, lmode);
      return false;
    }
  }
  return true;
}

/**
 * Verify that the specified heap and index are valid to cluster on
 *
 * Side effect: obtains lock on the index.  The caller may
 * in some cases already have a lock of the same strength on the table, but
 * not in all cases so we can't rely on the table-level lock for
 * protection here.
 */
export function check_index_is_clusterable(OldHeap: RelationData, indexOid: Oid, lockmode: LOCKMODE): void {
  let OldIndex: RelationData = null;
  OldIndex = index_open(indexOid, lockmode);
  // Check that index is in fact an index on the given relation
  if (OldIndex.rd_index === null || OldIndex.rd_index.indrelid !== OldHeap.rd_id) {
    throw ereport(21, $c, 796, 'check_index_is_clusterable')(errcode(151027844), errmsg("\"%s\" is not an index for table \"%s\"", OldIndex.rd_rel.relname.data, OldHeap.rd_rel.relname.data));
  }
  // Index AM must allow clustering
  if (!OldIndex.rd_indam.amclusterable) {
    throw ereport(21, $c, 804, 'check_index_is_clusterable')(errcode(1088), errmsg("cannot cluster on index \"%s\" because access method does not support clustering", OldIndex.rd_rel.relname.data));
  }
  // Disallow clustering on incomplete indexes (those that might not index
  // every row of the relation).  We could relax this by making a separate
  // seqscan pass over the table to copy the missing rows, but that seems
  // expensive and tedious.
  if (!heap_attisnull(OldIndex.rd_indextuple, Anum_pg_index_indpred, null)) {
    throw ereport(21, $c, 816, 'check_index_is_clusterable')(errcode(1088), errmsg("cannot cluster on partial index \"%s\"", OldIndex.rd_rel.relname.data));
  }
  // Disallow if index is left over from a failed CREATE INDEX CONCURRENTLY;
  // it might well not contain entries for every heap row, or might not even
  // be internally consistent.  (But note that we don't check indcheckxmin;
  // the worst consequence of following broken HOT chains would be that we
  // might put recently-dead tuples out-of-order in the new table, and there
  // is little harm in that.)
  if (!OldIndex.rd_index.indisvalid) {
    throw ereport(21, $c, 830, 'check_index_is_clusterable')(errcode(1088), errmsg("cannot cluster on invalid index \"%s\"", OldIndex.rd_rel.relname.data));
  }
  // Drop relcache refcnt on OldIndex, but keep lock
  index_close(OldIndex, NoLock);
}

/**
 * mark_index_clustered: mark the specified index as the one clustered on
 *
 * With indexOid == InvalidOid, will mark all indexes of rel not-clustered.
 */
export function mark_index_clustered(rel: RelationData, indexOid: Oid, is_internal: boolean): void {
  let indexTuple: HeapTupleData = null;
  let indexForm: FormData_pg_index = null;
  let pg_index: RelationData = null;
  let index: ListCell = null;
  // If the index is already marked clustered, no need to do anything.
  if (indexOid !== 0) {
    if (get_index_isclustered(indexOid)) {
      return;
    }
  }
  // Check each index of the relation and set/clear the bit as needed.
  pg_index = table_open(IndexRelationId, RowExclusiveLock);
  for (let index__state = { l: RelationGetIndexList(rel), i: 0 } as ForEachState; index__state.l !== null && index__state.i < index__state.l.length ? (index = ListCell.at(index__state.l.elements, index__state.i), 1) : (index = null, 0); index__state.i++) {
    const thisIndexOid: Oid = index.oid_value;
    indexTuple = SearchSysCacheCopy(INDEXRELID, ObjectIdGetDatum(thisIndexOid), 0, 0, 0);
    if (indexTuple === null) {
      throw elog(21, $c, 875, 'mark_index_clustered')("cache lookup failed for index %u", thisIndexOid);
    }
    indexForm = FormData_pg_index.of(GETSTRUCT(indexTuple));
    // Unset the bit if set.  We know it's wrong because we checked this
    // earlier.
    if (indexForm.indisclustered) {
      indexForm.indisclustered = false;
      CatalogTupleUpdate(pg_index, indexTuple.t_self, indexTuple);
    } else if (thisIndexOid === indexOid) {
      // this was checked earlier, but let's be real sure
      if (!indexForm.indisvalid) {
        throw elog(21, $c, 891, 'mark_index_clustered')("cannot cluster on invalid index %u", indexOid);
      }
      indexForm.indisclustered = true;
      CatalogTupleUpdate(pg_index, indexTuple.t_self, indexTuple);
    }
    if (object_access_hook) {
      RunObjectPostAlterHook(2610, thisIndexOid, 0, 0, is_internal);
    }
    heap_freetuple(indexTuple);
  }
  table_close(pg_index, RowExclusiveLock);
}

/**
 * check_index_requirements: verify index state on relation being processed
 *
 * Throw an error if any incompletely-built indexes are found.
 *
 * Indexes that are not ready for inserts, such as ones left behind by failed
 * CREATE INDEX CONCURRENTLY, are not maintained by DML.  Indexes that aren't
 * marked valid could have been in the middle of validation when their build
 * failed, and thus it's not certain that they could be built.  In both cases,
 * attempting to rebuild may fail altogether.  Throwing an error here forces
 * the user to take action on these indexes separately from the table
 * reconstruction, which prevents perpetuating them for no reason.
 */
export function check_index_requirements(rel: RelationData, cmd: RepackCommand): void {
  let indrel: RelationData = null;
  let indscan: SysScanDescData = null;
  let htup: HeapTupleData = null;
  let num_invalid_idxs: number = 0;
  const dest = new StringInfoData();
  initStringInfo(dest);
  const skey = new ScanKeyData();
  // Prepare to scan pg_index for entries having indrelid = this rel.
  ScanKeyInit(skey, Anum_pg_index_indrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  indrel = table_open(IndexRelationId, AccessShareLock);
  indscan = systable_beginscan(indrel, IndexIndrelidIndexId, true, null, 1, skey);
  while ((htup = systable_getnext(indscan)) !== null) {
    const index: FormData_pg_index = FormData_pg_index.of(GETSTRUCT(htup));
    if (!index.indisvalid) {
      if (num_invalid_idxs === 0) {
        appendStringInfo(dest, "\"%s\"", get_rel_name(index.indexrelid));
      } else {
        appendStringInfo(dest, ", \"%s\"", get_rel_name(index.indexrelid));
      }
      num_invalid_idxs++;
    }
  }
  systable_endscan(indscan);
  table_close(indrel, AccessShareLock);
  if (num_invalid_idxs > 0) {
    throw ereport(21, $c, 957, 'check_index_requirements')(errcode(325), errmsg("cannot execute %s on relation \"%s\"", RepackCommandAsString(cmd), rel.rd_rel.relname.data), errdetail_plural($("An invalid index cannot be processed correctly: %s."), $("Some invalid indexes cannot be processed correctly: %s."), num_invalid_idxs, dest.data), errhint("Use DROP INDEX or REINDEX."));
  }
}

/**
 * Check if the CONCURRENTLY option is legal for the relation.
 *
 * *Ident_idx_p receives OID of the identity index.
 */
export function check_concurrent_repack_requirements(rel: RelationData, ident_idx_p: Arr<Oid>): void {
  let relpersistence: number = 0;
  let replident: number = 0;
  let ident_idx: Oid = 0;
  if (wal_level < WAL_LEVEL_REPLICA) {
    throw ereport(21, $c, 981, 'check_concurrent_repack_requirements')(errcode(50856066), errmsg("cannot execute %s in this configuration", "REPACK (CONCURRENTLY)"), errdetail("This operation requires \"wal_level\" to be set to \"replica\" or higher."));
  }
  // A table AM that doesn't support logical decoding would cause REPACK
  // (CONCURRENTLY) to silently lose the changes made during the rewrite.
  // Nothing in TableAmRoutine tells us whether it does, so for now restrict
  // to heap. Check the routine rather than the AM OID, so that an AM
  // reusing the heap handler still works.
  if (rel.rd_tableam !== GetHeapamTableAmRoutine()) {
    throw ereport(21, $c, 995, 'check_concurrent_repack_requirements')(errcode(1088), errmsg("cannot execute %s on relation \"%s\"", "REPACK (CONCURRENTLY)", rel.rd_rel.relname.data), errdetail("This operation is only supported for the \"heap\" access method."));
  }
  // Data changes in system relations are not logically decoded.
  if (IsCatalogRelation(rel)) {
    throw ereport(21, $c, 1003, 'check_concurrent_repack_requirements')(errcode(1088), errmsg("cannot execute %s on relation \"%s\"", "REPACK (CONCURRENTLY)", rel.rd_rel.relname.data), errdetail("This operation is not supported for system catalogs."));
  }
  // REPACK (CONCURRENTLY) is not MVCC-safe; it doesn't preserve visibility
  // information, which logical decoding needs because it reads user catalog
  // tables under a historic snapshot. Removing this check requires making
  // it MVCC-safe and logical rewrite mappings.
  if (rel.rd_options !== null && (rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(rel.rd_options).user_catalog_table : 0) {
    throw ereport(21, $c, 1016, 'check_concurrent_repack_requirements')(errcode(1088), errmsg("cannot execute %s on relation \"%s\"", "REPACK (CONCURRENTLY)", rel.rd_rel.relname.data), errdetail("This operation is not supported for user catalog tables."));
  }
  // reorderbuffer.c does not seem to handle processing of TOAST relation
  // alone.
  if (IsToastRelation(rel)) {
    throw ereport(21, $c, 1027, 'check_concurrent_repack_requirements')(errcode(1088), errmsg("cannot execute %s on relation \"%s\"", "REPACK (CONCURRENTLY)", rel.rd_rel.relname.data), errdetail("This operation is not supported for TOAST tables."));
  }
  relpersistence = rel.rd_rel.relpersistence;
  if (relpersistence !== RELPERSISTENCE_PERMANENT) {
    throw ereport(21, $c, 1035, 'check_concurrent_repack_requirements')(errcode(325), errmsg("cannot execute %s on relation \"%s\"", "REPACK (CONCURRENTLY)", rel.rd_rel.relname.data), errdetail("This operation is only supported for permanent relations."));
  }
  // A materialized view produces no logically decoded changes.
  if (rel.rd_rel.relkind === RELKIND_MATVIEW) {
    throw ereport(21, $c, 1043, 'check_concurrent_repack_requirements')(errcode(1088), errmsg("cannot execute %s on relation \"%s\"", "REPACK (CONCURRENTLY)", rel.rd_rel.relname.data), errdetail_relkind_not_supported(rel.rd_rel.relkind));
  }
  // With NOTHING, WAL does not contain the old tuple; FULL is not yet
  // supported.
  replident = rel.rd_rel.relreplident;
  if (replident === REPLICA_IDENTITY_NOTHING || replident === REPLICA_IDENTITY_FULL) {
    throw ereport(21, $c, 1056, 'check_concurrent_repack_requirements')(errcode(325), errmsg("cannot execute %s on relation \"%s\"", "REPACK (CONCURRENTLY)", rel.rd_rel.relname.data), errdetail("This operation does not support tables with %s.", replident === 110 /* 'n' */ ? $("REPLICA IDENTITY NOTHING") : $("REPLICA IDENTITY FULL")));
  }
  // Obtain the replica identity index to use.  If there isn't one, the
  // table cannot be repacked concurrently.  (Replica identity FULL is not
  // supported yet.)
  ident_idx = RelationGetReplicaIndex(rel);
  if (ident_idx === 0) {
    // This special case warrants its own error message
    if (rel.rd_pkindex !== 0 && rel.rd_ispkdeferrable) {
      throw ereport(21, $c, 1074, 'check_concurrent_repack_requirements')(errcode(1088), errmsg("cannot execute %s on relation \"%s\"", "REPACK (CONCURRENTLY)", rel.rd_rel.relname.data), errdetail("This operation does not support deferrable primary keys."), errhint("Use ALTER TABLE ... REPLICA IDENTITY USING INDEX to designate another index as replica identity."));
    }
    throw ereport(21, $c, 1082, 'check_concurrent_repack_requirements')(errcode(325), errmsg("cannot execute %s on relation \"%s\"", "REPACK (CONCURRENTLY)", rel.rd_rel.relname.data), errdetail("Relation \"%s\" has no identity index.", rel.rd_rel.relname.data));
  }
  ident_idx_p[0] = ident_idx;
}

/**
 * rebuild_relation: rebuild an existing relation in index or physical order
 *
 * OldHeap: table to rebuild.  See cluster_rel() for comments on the required
 * lock strength.
 *
 * index: index to cluster by, or NULL to rewrite in physical order.
 *
 * ident_idx: identity index, to handle replaying of concurrent data changes
 * to the new heap. InvalidOid if there's no CONCURRENTLY option.
 *
 * On entry, heap and index (if one is given) must be open, and the
 * appropriate lock held on them -- AccessExclusiveLock for exclusive
 * processing and ShareUpdateExclusiveLock for concurrent processing.
 *
 * On exit, they are closed, but still locked with AccessExclusiveLock.
 * (The function handles the lock upgrade if 'concurrent' is true.)
 */
export function rebuild_relation(OldHeap: RelationData, index: RelationData, verbose: boolean, ident_idx: Oid): void {
  const tableOid: Oid = OldHeap.rd_id;
  const accessMethod: Oid = OldHeap.rd_rel.relam;
  const tableSpace: Oid = OldHeap.rd_rel.reltablespace;
  let OIDNewHeap: Oid = 0;
  let NewHeap: RelationData = null;
  let relpersistence: number = 0;
  const swap_toast_by_content = [false];
  const frozenXid = [0];
  const cutoffMulti = [0];
  const concurrent: boolean = ident_idx !== 0;
  let snapshot: SnapshotData = null;
  if (concurrent) {
    // The worker needs to be member of the locking group we're the leader
    // of. We ought to become the leader before the worker starts. The
    // worker will join the group as soon as it starts.
    //
    // This is to make sure that the deadlock described below is
    // detectable by deadlock.c: if the worker waits for a transaction to
    // complete and we are waiting for the worker output, then effectively
    // we (i.e. this backend) are waiting for that transaction.
    BecomeLockGroupLeader();
    // If there is a toast table, it must have been locked already.
    // Otherwise we risk it changing underneath us (catastrophic).
    // Start the worker that decodes data changes applied while we're
    // copying the table contents.
    //
    // Note that the worker has to wait for all transactions with XID
    // already assigned to finish. If some of those transactions is
    // waiting for a lock conflicting with ShareUpdateExclusiveLock on our
    // table or its TOAST relation (e.g. it runs CREATE INDEX), we can end
    // up in a deadlock.
    start_repack_decoding_worker(tableOid);
    // Wait until the worker has the initial snapshot and retrieve it.
    snapshot = get_initial_snapshot(decoding_worker);
    PushActiveSnapshot(snapshot);
  }
  // for CLUSTER or REPACK USING INDEX, mark the index as the one to use
  if (index !== null) {
    mark_index_clustered(OldHeap, index.rd_id, true);
  }
  // Remember info about rel before closing OldHeap
  relpersistence = OldHeap.rd_rel.relpersistence;
  // Create the transient table that will receive the re-ordered data.
  //
  // OldHeap is already locked, so no need to lock it again.  make_new_heap
  // obtains AccessExclusiveLock on the new heap and its toast table.
  OIDNewHeap = make_new_heap(tableOid, tableSpace, accessMethod, relpersistence, NoLock);
  NewHeap = table_open(OIDNewHeap, NoLock);
  // In concurrent mode, create a copy of the attribute defaults on the temp
  // table, which the executor needs when replaying concurrent data changes.
  if (concurrent) {
    copy_attribute_defaults(tableOid, OIDNewHeap);
  }
  // Copy the heap data into the new table in the desired order
  copy_table_data(NewHeap, OldHeap, index, snapshot, verbose, swap_toast_by_content, frozenXid, cutoffMulti);
  // The historic snapshot won't be needed anymore.
  if (snapshot) {
    PopActiveSnapshot();
    UpdateActiveSnapshotCommandId();
  }
  if (concurrent) {
    // Close the index, but keep the lock. Both heaps will be closed by
    // the following call.
    if (index) {
      index_close(index, NoLock);
    }
    rebuild_relation_finish_concurrent(NewHeap, OldHeap, ident_idx, frozenXid[0], cutoffMulti[0]);
    pgstat_progress_update_param(PROGRESS_REPACK_PHASE, 8n);
  } else {
    const is_system_catalog: boolean = IsSystemRelation(OldHeap);
    // Close relcache entries, but keep lock until transaction commit
    table_close(OldHeap, NoLock);
    if (index) {
      index_close(index, NoLock);
    }
    // Close the new relation so it can be dropped as soon as the storage
    // is swapped. The relation is not visible to others, so no need to
    // unlock it explicitly.
    table_close(NewHeap, NoLock);
    // Swap the physical files of the target and transient tables, then
    // rebuild the target's indexes and throw away the transient table.
    finish_heap_swap(tableOid, OIDNewHeap, is_system_catalog, swap_toast_by_content[0], false, true, true, frozenXid[0], cutoffMulti[0], relpersistence);
    // reindex
  }
}

/**
 * Create the transient table that will be filled with new data during
 * CLUSTER, ALTER TABLE, and similar operations.  The transient table
 * duplicates the logical structure of the OldHeap; but will have the
 * specified physical storage properties NewTableSpace, NewAccessMethod, and
 * relpersistence.
 *
 * After this, the caller should load the new heap with transferred/modified
 * data, then call finish_heap_swap to complete the operation.
 */
export function make_new_heap(OIDOldHeap: Oid, NewTableSpace: Oid, NewAccessMethod: Oid, relpersistence: number, lockmode: LOCKMODE): Oid {
  let OldHeapDesc: TupleDescData = null;
  let OIDNewHeap: Oid = 0;
  let toastid: Oid = 0;
  let OldHeap: RelationData = null;
  let tuple: HeapTupleData = null;
  let reloptions: Datum = 0;
  const isNull = [false];
  let namespaceid: Oid = 0;
  OldHeap = table_open(OIDOldHeap, lockmode);
  OldHeapDesc = OldHeap.rd_att;
  // Note that the NewHeap will not receive any of the defaults or
  // constraints associated with the OldHeap; we don't need 'em, and there's
  // no reason to spend cycles inserting them into the catalogs only to
  // delete them.
  // But we do want to use reloptions of the old heap for new heap.
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(OIDOldHeap));
  if (tuple === null) {
    throw elog(21, $c, 1301, 'make_new_heap')("cache lookup failed for relation %u", OIDOldHeap);
  }
  reloptions = SysCacheGetAttr(RELOID, tuple, Anum_pg_class_reloptions, isNull);
  if (isNull[0]) {
    reloptions = 0;
  }
  if (relpersistence === RELPERSISTENCE_TEMP) {
    namespaceid = LookupCreationNamespace($("pg_temp"));
  } else {
    namespaceid = OldHeap.rd_rel.relnamespace;
  }
  const NewHeapName = newBytes(64);
  // Create the new heap, using a temporary name in the same namespace as
  // the existing table.  NOTE: there is some risk of collision with user
  // relnames.  Working around this seems more trouble than it's worth; in
  // particular, we can't create the new heap in a different namespace from
  // the old, or we will have problems with the TEMP status of temp tables.
  //
  // Note: the new heap is not a shared relation, even if we are rebuilding
  // a shared rel.  However, we do make the new heap mapped if the source is
  // mapped.  This simplifies swap_relation_files, and is absolutely
  // necessary for rebuilding pg_class, for reasons explained there.
  pg_snprintf(NewHeapName, 64, "pg_temp_%u", OIDOldHeap);
  OIDNewHeap = heap_create_with_catalog(NewHeapName, namespaceid, NewTableSpace, InvalidOid, InvalidOid, InvalidOid, OldHeap.rd_rel.relowner, NewAccessMethod, OldHeapDesc, null, RELKIND_RELATION, relpersistence, false, (OldHeap.rd_rel.relkind === 114 /* 'r' */ || OldHeap.rd_rel.relkind === 105 /* 'i' */ || OldHeap.rd_rel.relkind === 83 /* 'S' */ || OldHeap.rd_rel.relkind === 116 /* 't' */ || OldHeap.rd_rel.relkind === 109 /* 'm' */) && OldHeap.rd_rel.relfilenode === 0, ONCOMMIT_NOOP, reloptions, false, true, true, OIDOldHeap, null);
  ReleaseSysCache(tuple);
  // Advance command counter so that the newly-created relation's catalog
  // tuples will be visible to table_open.
  CommandCounterIncrement();
  // If necessary, create a TOAST table for the new relation.
  //
  // If the relation doesn't have a TOAST table already, we can't need one
  // for the new relation.  The other way around is possible though: if some
  // wide columns have been dropped, NewHeapCreateToastTable can decide that
  // no TOAST table is needed for the new table.
  //
  // Note that NewHeapCreateToastTable ends with CommandCounterIncrement, so
  // that the TOAST table will be visible for insertion.
  toastid = OldHeap.rd_rel.reltoastrelid;
  if (toastid !== 0) {
    // keep the existing toast table's reloptions, if any
    tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(toastid));
    if (tuple === null) {
      throw elog(21, $c, 1374, 'make_new_heap')("cache lookup failed for relation %u", toastid);
    }
    reloptions = SysCacheGetAttr(RELOID, tuple, Anum_pg_class_reloptions, isNull);
    if (isNull[0]) {
      reloptions = 0;
    }
    NewHeapCreateToastTable(OIDNewHeap, reloptions, lockmode, toastid);
    ReleaseSysCache(tuple);
  }
  table_close(OldHeap, NoLock);
  return OIDNewHeap;
}

/**
 * Do the physical copying of table data.
 *
 * 'snapshot' and 'decoding_ctx': see table_relation_copy_for_cluster(). Pass
 * iff concurrent processing is required.
 *
 * There are three output parameters:
 * *pSwapToastByContent is set true if toast tables must be swapped by content.
 * *pFreezeXid receives the TransactionId used as freeze cutoff point.
 * *pCutoffMulti receives the MultiXactId used as a cutoff point.
 */
export function copy_table_data(NewHeap: RelationData, OldHeap: RelationData, OldIndex: RelationData, snapshot: SnapshotData, verbose: boolean, pSwapToastByContent: Arr<boolean>, pFreezeXid: Arr<TransactionId>, pCutoffMulti: Arr<MultiXactId>): void {
  let relRelation: RelationData = null;
  let reltup: HeapTupleData = null;
  let relform: FormData_pg_class = null;
  let oldTupDesc: TupleDescData = null;
  let newTupDesc: TupleDescData = null;
  let use_sort: boolean = false;
  const num_tuples = [0];
  const tups_vacuumed = [0];
  const tups_recently_dead = [0];
  let num_pages: BlockNumber = 0;
  const elevel: number = verbose ? INFO : DEBUG2;
  let nspname: Ptr = null;
  const concurrent: boolean = snapshot !== null;
  let lmode: LOCKMODE = 0;
  lmode = RepackLockLevel(concurrent);
  const ru0 = new PGRUsage();
  pg_rusage_init(ru0);
  // Store a copy of the namespace name for logging purposes
  nspname = get_namespace_name(OldHeap.rd_rel.relnamespace);
  // Their tuple descriptors should be exactly alike, but here we only need
  // assume that they have the same number of columns.
  oldTupDesc = OldHeap.rd_att;
  newTupDesc = NewHeap.rd_att;
  // If the OldHeap has a toast table, get lock on the toast table to keep
  // it from being vacuumed.  This is needed because autovacuum processes
  // toast tables independently of their main tables, with no lock on the
  // latter.  If an autovacuum were to start on the toast table after we
  // compute our OldestXmin below, it would use a later OldestXmin, and then
  // possibly remove as DEAD toast tuples belonging to main tuples we think
  // are only RECENTLY_DEAD.  Then we'd fail while trying to copy those
  // tuples.
  //
  // We don't need to open the toast relation here, just lock it.  The lock
  // will be held till end of transaction.
  //
  // Concurrent repack must hold this lock already; see cluster_rel().
  if (OldHeap.rd_rel.reltoastrelid) {
    if (!concurrent) {
      LockRelationOid(OldHeap.rd_rel.reltoastrelid, lmode);
    } else {
    }
  }
  // If both tables have TOAST tables, perform toast swap by content.  It is
  // possible that the old table has a toast table but the new one doesn't,
  // if toastable columns have been dropped.  In that case we have to do
  // swap by links.  This is okay because swap by content is only essential
  // for system catalogs, and we don't support schema changes for them.
  if (OldHeap.rd_rel.reltoastrelid !== 0 && NewHeap.rd_rel.reltoastrelid !== 0 && !concurrent) {
    pSwapToastByContent[0] = true;
    // When doing swap by content, any toast pointers written into NewHeap
    // must use the old toast table's OID, because that's where the toast
    // data will eventually be found.  Set this up by setting rd_toastoid.
    // This also tells toast_save_datum() to preserve the toast value
    // OIDs, which we want so as not to invalidate toast pointers in
    // system catalog caches, and to avoid making multiple copies of a
    // single toast value.
    //
    // Note that we must hold NewHeap open until we are done writing data,
    // since the relcache will not guarantee to remember this setting once
    // the relation is closed.  Also, this technique depends on the fact
    // that no one will try to read from the NewHeap until after we've
    // finished writing it and swapping the rels --- otherwise they could
    // follow the toast pointers to the wrong place.  (It would actually
    // work for values copied over from the old toast table, but not for
    // any values that we toast which were previously not toasted.)
    //
    // This would not work with CONCURRENTLY because we may need to delete
    // TOASTed tuples from the new heap. With this hack, we'd delete them
    // from the old heap.
    NewHeap.rd_toastoid = OldHeap.rd_rel.reltoastrelid;
  } else {
    pSwapToastByContent[0] = false;
  }
  const params = new VacuumParams();
  // Compute xids used to freeze and weed out dead tuples and multixacts.
  // Since we're going to rewrite the whole table anyway, there's no reason
  // not to be aggressive about this.
  const cutoffs = new VacuumCutoffs();
  vacuum_get_cutoffs(OldHeap, params, cutoffs);
  {
    // FreezeXid will become the table's new relfrozenxid, and that mustn't go
    // backwards, so take the max.
    const relfrozenxid: TransactionId = OldHeap.rd_rel.relfrozenxid;
    if (relfrozenxid !== 0 && TransactionIdPrecedes(cutoffs.FreezeLimit, relfrozenxid)) {
      cutoffs.FreezeLimit = relfrozenxid;
    }
  }
  {
    // MultiXactCutoff, similarly, shouldn't go backwards either.
    const relminmxid: MultiXactId = OldHeap.rd_rel.relminmxid;
    if (relminmxid !== 0 && MultiXactIdPrecedes(cutoffs.MultiXactCutoff, relminmxid)) {
      cutoffs.MultiXactCutoff = relminmxid;
    }
  }
  // Decide whether to use an indexscan or seqscan-and-optional-sort to scan
  // the OldHeap.  If the index is a btree, ask the planner to choose via
  // normal path cost comparison.
  //
  // The underlying tuplesort.c code doesn't support AMs other than btree,
  // so we must always use a normal indexscan if a non-btree index is
  // specified -- or an unsorted seqscan if no index is given.
  if (OldIndex !== null && OldIndex.rd_rel.relam === BTREE_AM_OID) {
    use_sort = plan_cluster_use_sort(OldHeap.rd_id, OldIndex.rd_id);
  } else {
    use_sort = false;
  }
  // Log what we're doing
  if (OldIndex !== null && !use_sort) {
    ereport(elevel, $c, 1550, 'copy_table_data')?.(errmsg("repacking \"%s.%s\" using index scan on \"%s\"", nspname, OldHeap.rd_rel.relname.data, OldIndex.rd_rel.relname.data));
  } else if (use_sort) {
    ereport(elevel, $c, 1556, 'copy_table_data')?.(errmsg("repacking \"%s.%s\" using sequential scan and sort", nspname, OldHeap.rd_rel.relname.data));
  } else {
    ereport(elevel, $c, 1561, 'copy_table_data')?.(errmsg("repacking \"%s.%s\" in physical order", nspname, OldHeap.rd_rel.relname.data));
  }
  // Hand off the actual copying to AM specific function, the generic code
  // cannot know how to deal with visibility across AMs. Note that this
  // routine is allowed to set FreezeXid / MultiXactCutoff to different
  // values (e.g. because the AM doesn't use freezing).
  table_relation_copy_for_cluster(OldHeap, NewHeap, OldIndex, use_sort, cutoffs.OldestXmin, snapshot, cutoffs.FreezeLimit$, cutoffs.MultiXactCutoff$, num_tuples, tups_vacuumed, tups_recently_dead);
  // return selected values to caller, get set as relfrozenxid/minmxid
  pFreezeXid[0] = cutoffs.FreezeLimit;
  pCutoffMulti[0] = cutoffs.MultiXactCutoff;
  // Reset rd_toastoid just to be tidy --- it shouldn't be looked at again.
  // In the CONCURRENTLY case, we need to set it again before applying the
  // concurrent changes.
  NewHeap.rd_toastoid = InvalidOid;
  num_pages = RelationGetNumberOfBlocksInFork(NewHeap, MAIN_FORKNUM);
  // Log what we did
  ereport(elevel, $c, 1593, 'copy_table_data')?.(errmsg("\"%s.%s\": found %.0f removable, %.0f nonremovable row versions in %u pages", nspname, OldHeap.rd_rel.relname.data, tups_vacuumed[0], num_tuples[0], RelationGetNumberOfBlocksInFork(OldHeap, MAIN_FORKNUM)), errdetail("%.0f dead row versions cannot be removed yet.\n%s.", tups_recently_dead[0], pg_rusage_show(ru0)));
  // Update pg_class to reflect the correct values of pages and tuples.
  relRelation = table_open(RelationRelationId, RowExclusiveLock);
  reltup = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(NewHeap.rd_id), 0, 0, 0);
  if (reltup === null) {
    throw elog(21, $c, 1610, 'copy_table_data')("cache lookup failed for relation %u", NewHeap.rd_id);
  }
  relform = FormData_pg_class.of(GETSTRUCT(reltup));
  relform.relpages = num_pages | 0;
  relform.reltuples = Math.fround(num_tuples[0]);
  // Don't update the stats for pg_class.  See swap_relation_files.
  if (OldHeap.rd_id !== RelationRelationId) {
    CatalogTupleUpdate(relRelation, reltup.t_self, reltup);
  } else {
    CacheInvalidateRelcacheByTuple(reltup);
  }
  // Clean up.
  heap_freetuple(reltup);
  table_close(relRelation, RowExclusiveLock);
  // Make the update visible
  CommandCounterIncrement();
}

/**
 * Swap the physical files of two given relations.
 *
 * We swap the physical identity (reltablespace, relfilenumber) while keeping
 * the same logical identities of the two relations.  relpersistence is also
 * swapped, which is critical since it determines where buffers live for each
 * relation.
 *
 * We can swap associated TOAST data in either of two ways: recursively swap
 * the physical content of the toast tables (and their indexes), or swap the
 * TOAST links in the given relations' pg_class entries.  The former is needed
 * to manage rewrites of shared catalogs (where we cannot change the pg_class
 * links) while the latter is the only way to handle cases in which a toast
 * table is added or removed altogether.
 *
 * Additionally, the first relation is marked with relfrozenxid set to
 * frozenXid.  It seems a bit ugly to have this here, but the caller would
 * have to do it anyway, so having it here saves a heap_update.  Note: in
 * the swap-toast-links case, we assume we don't need to change the toast
 * table's relfrozenxid: the new version of the toast table should already
 * have relfrozenxid set to RecentXmin, which is good enough.
 *
 * Lastly, if r2 and its toast table and toast index (if any) are mapped,
 * their OIDs are emitted into mapped_tables[].  This is hacky but beats
 * having to look the information up again later in finish_heap_swap.
 */
export function swap_relation_files(r1: Oid, r2: Oid, target_is_pg_class: boolean, swap_toast_by_content: boolean, is_internal: boolean, frozenXid: TransactionId, cutoffMulti: MultiXactId, mapped_tables_in: Arr<Oid>): void {
  let mapped_tables$ = mapped_tables_in, mapped_tables = 0;
  let relRelation: RelationData = null;
  let reltup1: HeapTupleData = null;
  let reltup2: HeapTupleData = null;
  let relform1: FormData_pg_class = null;
  let relform2: FormData_pg_class = null;
  let relfilenumber1: RelFileNumber = 0;
  let relfilenumber2: RelFileNumber = 0;
  let swaptemp: RelFileNumber = 0;
  let swptmpchr: number = 0;
  let relam1: Oid = 0;
  let relam2: Oid = 0;
  // We need writable copies of both pg_class tuples.
  relRelation = table_open(RelationRelationId, RowExclusiveLock);
  reltup1 = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(r1), 0, 0, 0);
  if (reltup1 === null) {
    throw elog(21, $c, 1682, 'swap_relation_files')("cache lookup failed for relation %u", r1);
  }
  relform1 = FormData_pg_class.of(GETSTRUCT(reltup1));
  reltup2 = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(r2), 0, 0, 0);
  if (reltup2 === null) {
    throw elog(21, $c, 1687, 'swap_relation_files')("cache lookup failed for relation %u", r2);
  }
  relform2 = FormData_pg_class.of(GETSTRUCT(reltup2));
  relfilenumber1 = relform1.relfilenode;
  relfilenumber2 = relform2.relfilenode;
  relam1 = relform1.relam;
  relam2 = relform2.relam;
  if (relfilenumber1 !== 0 && relfilenumber2 !== 0) {
    // Normal non-mapped relations: swap relfilenumbers, reltablespaces,
    // relpersistence
    swaptemp = relform1.relfilenode;
    relform1.relfilenode = relform2.relfilenode;
    relform2.relfilenode = swaptemp;
    swaptemp = relform1.reltablespace;
    relform1.reltablespace = relform2.reltablespace;
    relform2.reltablespace = swaptemp;
    swaptemp = relform1.relam;
    relform1.relam = relform2.relam;
    relform2.relam = swaptemp;
    swptmpchr = relform1.relpersistence;
    relform1.relpersistence = relform2.relpersistence;
    relform2.relpersistence = swptmpchr;
    // Also swap toast links, if we're swapping by links
    if (!swap_toast_by_content) {
      swaptemp = relform1.reltoastrelid;
      relform1.reltoastrelid = relform2.reltoastrelid;
      relform2.reltoastrelid = swaptemp;
    }
  } else {
    // Mapped-relation case.  Here we have to swap the relation mappings
    // instead of modifying the pg_class columns.  Both must be mapped.
    if (relfilenumber1 !== 0 || relfilenumber2 !== 0) {
      throw elog(21, $c, 1736, 'swap_relation_files')("cannot swap mapped relation \"%s\" with non-mapped relation", relform1.relname.data);
    }
    // We can't change the tablespace nor persistence of a mapped rel, and
    // we can't handle toast link swapping for one either, because we must
    // not apply any critical changes to its pg_class row.  These cases
    // should be prevented by upstream permissions tests, so these checks
    // are non-user-facing emergency backstop.
    if (relform1.reltablespace !== relform2.reltablespace) {
      throw elog(21, $c, 1747, 'swap_relation_files')("cannot change tablespace of mapped relation \"%s\"", relform1.relname.data);
    }
    if (relform1.relpersistence !== relform2.relpersistence) {
      throw elog(21, $c, 1750, 'swap_relation_files')("cannot change persistence of mapped relation \"%s\"", relform1.relname.data);
    }
    if (relform1.relam !== relform2.relam) {
      throw elog(21, $c, 1753, 'swap_relation_files')("cannot change access method of mapped relation \"%s\"", relform1.relname.data);
    }
    if (!swap_toast_by_content && (relform1.reltoastrelid !== 0 || relform2.reltoastrelid !== 0)) {
      throw elog(21, $c, 1757, 'swap_relation_files')("cannot swap toast by links for mapped relation \"%s\"", relform1.relname.data);
    }
    // Fetch the mappings --- shouldn't fail, but be paranoid
    relfilenumber1 = RelationMapOidToFilenumber(r1, relform1.relisshared);
    if (relfilenumber1 === 0) {
      throw elog(21, $c, 1765, 'swap_relation_files')("could not find relation mapping for relation \"%s\", OID %u", relform1.relname.data, r1);
    }
    relfilenumber2 = RelationMapOidToFilenumber(r2, relform2.relisshared);
    if (relfilenumber2 === 0) {
      throw elog(21, $c, 1769, 'swap_relation_files')("could not find relation mapping for relation \"%s\", OID %u", relform2.relname.data, r2);
    }
    // Send replacement mappings to relmapper.  Note these won't actually
    // take effect until CommandCounterIncrement.
    RelationMapUpdateMap(r1, relfilenumber2, relform1.relisshared, false);
    RelationMapUpdateMap(r2, relfilenumber1, relform2.relisshared, false);
    // Pass OIDs of mapped r2 tables back to caller
    mapped_tables$[mapped_tables++] = r2;
  }
  {
    // Recognize that rel1's relfilenumber (swapped from rel2) is new in this
    // subtransaction. The rel2 storage (swapped from rel1) may or may not be
    // new.
    let rel1: RelationData = null;
    let rel2: RelationData = null;
    rel1 = relation_open(r1, NoLock);
    rel2 = relation_open(r2, NoLock);
    rel2.rd_createSubid = rel1.rd_createSubid;
    rel2.rd_newRelfilelocatorSubid = rel1.rd_newRelfilelocatorSubid;
    rel2.rd_firstRelfilelocatorSubid = rel1.rd_firstRelfilelocatorSubid;
    RelationAssumeNewRelfilelocator(rel1);
    relation_close(rel1, NoLock);
    relation_close(rel2, NoLock);
  }
  // In the case of a shared catalog, these next few steps will only affect
  // our own database's pg_class row; but that's okay, because they are all
  // noncritical updates.  That's also an important fact for the case of a
  // mapped catalog, because it's possible that we'll commit the map change
  // and then fail to commit the pg_class update.
  // set rel1's frozen Xid and minimum MultiXid
  if (relform1.relkind !== RELKIND_INDEX) {
    relform1.relfrozenxid = frozenXid;
    relform1.relminmxid = cutoffMulti;
  }
  {
    // swap size statistics too, since new rel has freshly-updated stats
    let swap_pages: number = 0;
    let swap_tuples: number = 0;
    let swap_allvisible: number = 0;
    let swap_allfrozen: number = 0;
    swap_pages = relform1.relpages;
    relform1.relpages = relform2.relpages;
    relform2.relpages = swap_pages;
    swap_tuples = relform1.reltuples;
    relform1.reltuples = relform2.reltuples;
    relform2.reltuples = swap_tuples;
    swap_allvisible = relform1.relallvisible;
    relform1.relallvisible = relform2.relallvisible;
    relform2.relallvisible = swap_allvisible;
    swap_allfrozen = relform1.relallfrozen;
    relform1.relallfrozen = relform2.relallfrozen;
    relform2.relallfrozen = swap_allfrozen;
  }
  // Update the tuples in pg_class --- unless the target relation of the
  // swap is pg_class itself.  In that case, there is zero point in making
  // changes because we'd be updating the old data that we're about to throw
  // away.  Because the real work being done here for a mapped relation is
  // just to change the relation map settings, it's all right to not update
  // the pg_class rows in this case. The most important changes will instead
  // performed later, in finish_heap_swap() itself.
  if (!target_is_pg_class) {
    let indstate: ResultRelInfo = null;
    indstate = CatalogOpenIndexes(relRelation);
    CatalogTupleUpdateWithInfo(relRelation, reltup1.t_self, reltup1, indstate);
    CatalogTupleUpdateWithInfo(relRelation, reltup2.t_self, reltup2, indstate);
    CatalogCloseIndexes(indstate);
  } else {
    // no update ... but we do still need relcache inval
    CacheInvalidateRelcacheByTuple(reltup1);
    CacheInvalidateRelcacheByTuple(reltup2);
  }
  // Now that pg_class has been updated with its relevant information for
  // the swap, update the dependency of the relations to point to their new
  // table AM, if it has changed.
  if (relam1 !== relam2) {
    if (changeDependencyFor(RelationRelationId, r1, AccessMethodRelationId, relam1, relam2) !== 1) {
      throw elog(21, $c, 1882, 'swap_relation_files')("could not change access method dependency for relation \"%s.%s\"", get_namespace_name(get_rel_namespace(r1)), get_rel_name(r1));
    }
    if (changeDependencyFor(RelationRelationId, r2, AccessMethodRelationId, relam2, relam1) !== 1) {
      throw elog(21, $c, 1890, 'swap_relation_files')("could not change access method dependency for relation \"%s.%s\"", get_namespace_name(get_rel_namespace(r2)), get_rel_name(r2));
    }
  }
  // Post alter hook for modified relations. The change to r2 is always
  // internal, but r1 depends on the invocation context.
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, r1, 0, 0, is_internal);
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, r2, 0, 0, true);
  }
  // If we have toast tables associated with the relations being swapped,
  // deal with them too.
  if (relform1.reltoastrelid !== 0 || relform2.reltoastrelid !== 0) {
    if (swap_toast_by_content) {
      if (relform1.reltoastrelid !== 0 && relform2.reltoastrelid !== 0) {
        // Recursively swap the contents of the toast tables
        swap_relation_files(relform1.reltoastrelid, relform2.reltoastrelid, target_is_pg_class, swap_toast_by_content, is_internal, frozenXid, cutoffMulti, subArr(mapped_tables$, mapped_tables));
      } else {
        // caller messed up
        throw elog(21, $c, 1927, 'swap_relation_files')("cannot swap toast files by content when there's only one");
      }
    } else {
      // We swapped the ownership links, so we need to change dependency
      // data to match.
      //
      // NOTE: it is possible that only one table has a toast table.
      //
      // NOTE: at present, a TOAST table's only dependency is the one on
      // its owning table.  If more are ever created, we'd need to use
      // something more selective than deleteDependencyRecordsFor() to
      // get rid of just the link we want.
      let count: number = 0;
      // We disallow this case for system catalogs, to avoid the
      // possibility that the catalog we're rebuilding is one of the
      // ones the dependency changes would change.  It's too late to be
      // making any data changes to the target catalog.
      if (IsSystemClass(r1, relform1)) {
        throw elog(21, $c, 1954, 'swap_relation_files')("cannot swap toast files by links for system catalogs");
      }
      // Delete old dependencies
      if (relform1.reltoastrelid) {
        count = deleteDependencyRecordsFor(RelationRelationId, relform1.reltoastrelid, false);
        if (count !== 1) {
          throw elog(21, $c, 1963, 'swap_relation_files')("expected one dependency record for TOAST table, found %ld", count);
        }
      }
      if (relform2.reltoastrelid) {
        count = deleteDependencyRecordsFor(RelationRelationId, relform2.reltoastrelid, false);
        if (count !== 1) {
          throw elog(21, $c, 1972, 'swap_relation_files')("expected one dependency record for TOAST table, found %ld", count);
        }
      }
      const baseobject = new ObjectAddress();
      // Register new dependencies
      baseobject.classId = RelationRelationId;
      baseobject.objectSubId = 0;
      const toastobject = new ObjectAddress();
      toastobject.classId = RelationRelationId;
      toastobject.objectSubId = 0;
      if (relform1.reltoastrelid) {
        baseobject.objectId = r1;
        toastobject.objectId = relform1.reltoastrelid;
        recordDependencyOn(toastobject, baseobject, DEPENDENCY_INTERNAL);
      }
      if (relform2.reltoastrelid) {
        baseobject.objectId = r2;
        toastobject.objectId = relform2.reltoastrelid;
        recordDependencyOn(toastobject, baseobject, DEPENDENCY_INTERNAL);
      }
    }
  }
  // If we're swapping two toast tables by content, do the same for their
  // valid index. The swap can actually be safely done only if the relations
  // have indexes.
  if (swap_toast_by_content && relform1.relkind === RELKIND_TOASTVALUE && relform2.relkind === RELKIND_TOASTVALUE) {
    let toastIndex1: Oid = 0;
    let toastIndex2: Oid = 0;
    // Get valid index for each relation
    toastIndex1 = toast_get_valid_index(r1, AccessExclusiveLock);
    toastIndex2 = toast_get_valid_index(r2, AccessExclusiveLock);
    swap_relation_files(toastIndex1, toastIndex2, target_is_pg_class, swap_toast_by_content, is_internal, InvalidTransactionId, InvalidMultiXactId, subArr(mapped_tables$, mapped_tables));
  }
  // Clean up.
  heap_freetuple(reltup1);
  heap_freetuple(reltup2);
  table_close(relRelation, RowExclusiveLock);
}

/**
 * Remove the transient table that was built by make_new_heap, and finish
 * cleaning up (including rebuilding all indexes on the old heap).
 */
export function finish_heap_swap(OIDOldHeap: Oid, OIDNewHeap: Oid, is_system_catalog: boolean, swap_toast_by_content: boolean, check_constraints: boolean, is_internal: boolean, reindex: boolean, frozenXid: TransactionId, cutoffMulti: MultiXactId, newrelpersistence: number): void {
  let i: number = 0;
  // Report that we are now swapping relation files
  pgstat_progress_update_param(PROGRESS_REPACK_PHASE, 6n);
  const mapped_tables = new Uint32Array(4);
  // Zero out possible results from swapped_relation_files
  fillAs(mapped_tables, "u32", 0, 16);
  // Swap the contents of the heap relations (including any toast tables).
  // Also set old heap's relfrozenxid to frozenXid.
  swap_relation_files(OIDOldHeap, OIDNewHeap, OIDOldHeap === RelationRelationId, swap_toast_by_content, is_internal, frozenXid, cutoffMulti, mapped_tables);
  // If it's a system catalog, queue a sinval message to flush all catcaches
  // on the catalog when we reach CommandCounterIncrement.
  if (is_system_catalog) {
    CacheInvalidateCatalog(OIDOldHeap);
  }
  if (reindex) {
    let reindex_flags: number = 0;
    // Rebuild each index on the relation (but not the toast table, which
    // is all-new at this point).  It is important to do this before the
    // DROP step because if we are processing a system catalog that will
    // be used during DROP, we want to have its indexes available.  There
    // is no advantage to the other order anyway because this is all
    // transactional, so no chance to reclaim disk space before commit. We
    // do not need a final CommandCounterIncrement() because
    // reindex_relation does it.
    //
    // Note: because index_build is called via reindex_relation, it will
    // never set indcheckxmin true for the indexes.  This is OK even
    // though in some sense we are building new indexes rather than
    // rebuilding existing ones, because the new heap won't contain any
    // HOT chains at all, let alone broken ones, so it can't be necessary
    // to set indcheckxmin.
    reindex_flags = REINDEX_REL_SUPPRESS_INDEX_USE;
    if (check_constraints) {
      reindex_flags |= REINDEX_REL_CHECK_CONSTRAINTS;
    }
    // Ensure that the indexes have the same persistence as the parent
    // relation.
    if (newrelpersistence === RELPERSISTENCE_UNLOGGED) {
      reindex_flags |= REINDEX_REL_FORCE_INDEXES_UNLOGGED;
    } else if (newrelpersistence === RELPERSISTENCE_PERMANENT) {
      reindex_flags |= REINDEX_REL_FORCE_INDEXES_PERMANENT;
    }
    // Report that we are now reindexing relations
    pgstat_progress_update_param(PROGRESS_REPACK_PHASE, 7n);
    const reindex_params = new ReindexParams();
    reindex_relation(null, OIDOldHeap, reindex_flags, reindex_params);
  }
  // Report that we are now doing clean up
  pgstat_progress_update_param(PROGRESS_REPACK_PHASE, 8n);
  // If the relation being rebuilt is pg_class, swap_relation_files()
  // couldn't update pg_class's own pg_class entry (check comments in
  // swap_relation_files()), thus relfrozenxid was not updated. That's
  // annoying because a potential reason for doing a VACUUM FULL is a
  // imminent or actual anti-wraparound shutdown.  So, now that we can
  // access the new relation using its indices, update relfrozenxid.
  // pg_class doesn't have a toast relation, so we don't need to update the
  // corresponding toast relation. Not that there's little point moving all
  // relfrozenxid updates here since swap_relation_files() needs to write to
  // pg_class for non-mapped relations anyway.
  if (OIDOldHeap === RelationRelationId) {
    let relRelation: RelationData = null;
    let reltup: HeapTupleData = null;
    let relform: FormData_pg_class = null;
    relRelation = table_open(RelationRelationId, RowExclusiveLock);
    reltup = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(OIDOldHeap), 0, 0, 0);
    if (reltup === null) {
      throw elog(21, $c, 2145, 'finish_heap_swap')("cache lookup failed for relation %u", OIDOldHeap);
    }
    relform = FormData_pg_class.of(GETSTRUCT(reltup));
    relform.relfrozenxid = frozenXid;
    relform.relminmxid = cutoffMulti;
    CatalogTupleUpdate(relRelation, reltup.t_self, reltup);
    table_close(relRelation, RowExclusiveLock);
  }
  const object = new ObjectAddress();
  // Destroy new heap with old filenumber
  object.classId = RelationRelationId;
  object.objectId = OIDNewHeap;
  object.objectSubId = 0;
  if (!reindex) {
    // Make sure the changes in pg_class are visible. This is especially
    // important if !swap_toast_by_content, so that the correct TOAST
    // relation is dropped. (reindex_relation() above did not help in this
    // case))
    CommandCounterIncrement();
  }
  // The new relation is local to our transaction and we know nothing
  // depends on it, so DROP_RESTRICT should be OK.
  performDeletion(object, DROP_RESTRICT, PERFORM_DELETION_INTERNAL);
  // performDeletion does CommandCounterIncrement at end
  // Now we must remove any relation mapping entries that we set up for the
  // transient table, as well as its toast table and toast index if any. If
  // we fail to do this before commit, the relmapper will complain about new
  // permanent map entries being added post-bootstrap.
  for (i = 0; mapped_tables[i] !== 0; i++) {
    RelationMapRemoveMapping(mapped_tables[i]);
  }
  // At this point, everything is kosher except that, if we did toast swap
  // by links, the toast table's name corresponds to the transient table.
  // The name is irrelevant to the backend because it's referenced by OID,
  // but users looking at the catalogs could be confused.  Rename it to
  // prevent this problem.
  //
  // Note no lock required on the relation, because we already hold an
  // exclusive lock on it.
  if (!swap_toast_by_content) {
    let newrel: RelationData = null;
    newrel = table_open(OIDOldHeap, NoLock);
    if (newrel.rd_rel.reltoastrelid !== 0) {
      let toastidx: Oid = 0;
      // Get the associated valid index to be renamed
      toastidx = toast_get_valid_index(newrel.rd_rel.reltoastrelid, AccessExclusiveLock);
      const NewToastName = newBytes(64);
      // rename the toast table ...
      pg_snprintf(NewToastName, NAMEDATALEN, "pg_toast_%u", OIDOldHeap);
      RenameRelationInternal(newrel.rd_rel.reltoastrelid, NewToastName, true, false);
      // ... and its valid index too.
      pg_snprintf(NewToastName, NAMEDATALEN, "pg_toast_%u_index", OIDOldHeap);
      RenameRelationInternal(toastidx, NewToastName, true, true);
      // Reset the relrewrite for the toast. The command-counter
      // increment is required here as we are about to update the tuple
      // that is updated as part of RenameRelationInternal.
      CommandCounterIncrement();
      ResetRelRewrite(newrel.rd_rel.reltoastrelid);
    }
    relation_close(newrel, NoLock);
  }
  // if it's not a catalog table, clear any missing attribute settings
  if (!is_system_catalog) {
    let newrel: RelationData = null;
    newrel = table_open(OIDOldHeap, NoLock);
    RelationClearMissing(newrel);
    relation_close(newrel, NoLock);
  }
}

/**
 * Determine which relations to process, when REPACK/CLUSTER is called
 * without specifying a table name.  The exact process depends on whether
 * USING INDEX was given or not, and in any case we only return tables and
 * materialized views that the current user has privileges to repack/cluster.
 *
 * If USING INDEX was given, we scan pg_index to find those that have
 * indisclustered set; if it was not given, scan pg_class and return all
 * tables.
 *
 * Return it as a list of RelToCluster in the given memory context.
 */
export function get_tables_to_repack(cmd: RepackCommand, usingindex: boolean, permcxt: MemoryContextData): List {
  let catalog: RelationData = null;
  let scan: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  let rtcs: List = null;
  if (usingindex) {
    // For USING INDEX, scan pg_index to find those with indisclustered.
    //
    // Note we don't obtain lock of any kind on the index, which means the
    // index or its owning table could be gone or change at any point.  We
    // have to be extra careful when examining catalog state for them.
    catalog = table_open(IndexRelationId, AccessShareLock);
    const entry = new ScanKeyData();
    ScanKeyInit(entry, Anum_pg_index_indisclustered, BTEqualStrategyNumber, F_BOOLEQ, BoolGetDatum(true));
    scan = table_beginscan_catalog(catalog, 1, entry);
    while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
      let rtc: RelToCluster = null;
      let index: FormData_pg_index = null;
      let classtup: HeapTupleData = null;
      let relnamespace: Oid = 0;
      let relpersistence: number = 0;
      let oldcxt: MemoryContextData = null;
      index = FormData_pg_index.of(GETSTRUCT(tuple));
      classtup = SearchSysCache1(RELOID, ObjectIdGetDatum(index.indrelid));
      if (classtup === null) {
        continue;
      }
      relnamespace = FormData_pg_class.of(GETSTRUCT(classtup)).relnamespace;
      relpersistence = FormData_pg_class.of(GETSTRUCT(classtup)).relpersistence;
      ReleaseSysCache(classtup);
      // Skip temp relations belonging to other sessions
      if (relpersistence === RELPERSISTENCE_TEMP && !isTempOrTempToastNamespace(relnamespace)) {
        continue;
      }
      // noisily skip rels which the user can't process
      if (!repack_is_permitted_for_relation(cmd, index.indrelid, GetUserId(), false)) {
        continue;
      }
      // Use a permanent memory context for the result list
      oldcxt = MemoryContextSwitchTo(permcxt);
      rtc = new RelToCluster();
      rtc.tableOid = index.indrelid;
      rtc.indexOid = index.indexrelid;
      rtcs = lappend(rtcs, rtc);
      MemoryContextSwitchTo(oldcxt);
    }
  } else {
    catalog = table_open(RelationRelationId, AccessShareLock);
    scan = table_beginscan_catalog(catalog, 0, null);
    while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
      let rtc: RelToCluster = null;
      let class_: FormData_pg_class = null;
      let oldcxt: MemoryContextData = null;
      class_ = FormData_pg_class.of(GETSTRUCT(tuple));
      // Can only process plain tables and matviews
      if (class_.relkind !== RELKIND_RELATION && class_.relkind !== RELKIND_MATVIEW) {
        continue;
      }
      // Skip temp relations belonging to other sessions
      if (class_.relpersistence === RELPERSISTENCE_TEMP && !isTempOrTempToastNamespace(class_.relnamespace)) {
        continue;
      }
      // noisily skip rels which the user can't process
      if (!repack_is_permitted_for_relation(cmd, class_.oid, GetUserId(), false)) {
        continue;
      }
      // Use a permanent memory context for the result list
      oldcxt = MemoryContextSwitchTo(permcxt);
      rtc = new RelToCluster();
      rtc.tableOid = class_.oid;
      rtc.indexOid = InvalidOid;
      rtcs = lappend(rtcs, rtc);
      MemoryContextSwitchTo(oldcxt);
    }
  }
  table_endscan(scan);
  table_close(catalog, AccessShareLock);
  return rtcs;
}

/**
 * Determine relations to process, when REPACK/CLUSTER is called with a
 * partitioning table; that is, a list of its leaf partitions.  That table has
 * already been opened by caller and is passed as 'rel'.  It is closed and
 * unlocked here before return, so caller should clobber its pointer to avoid
 * confusion.
 *
 * Return it as a list of RelToCluster.
 *
 * XXX we don't support CONCURRENTLY for partitioned tables yet.
 */
export function get_tables_to_repack_partitioned(stmt: RepackStmt, rel: RelationData, permcxt: MemoryContextData): List {
  let relid: Oid = 0;
  let rel_is_index: boolean = false;
  let inhoids: List = null;
  let rtcs: List = null;
  // We find the list of tables by looking for inheritors.  If USING INDEX
  // was given, look for inheritors of that index, whose name we resolve
  // now.
  //
  // Otherwise we look for inheritors of the table itself.
  if (stmt.usingindex) {
    // If no index name was specified when repacking a partitioned table,
    // punt for now.  Maybe we can improve this later.
    if (stmt.indexname === null) {
      if (stmt.command === REPACK_COMMAND_CLUSTER) {
        throw ereport(21, $c, 2405, 'get_tables_to_repack_partitioned')(errcode(325), errmsg("there is no previously clustered index for table \"%s\"", rel.rd_rel.relname.data));
      } else {
        throw ereport(21, $c, 2410, 'get_tables_to_repack_partitioned')(errcode(325), errmsg("cannot execute %s on partitioned table \"%s\" USING INDEX with no index name", RepackCommandAsString(stmt.command), rel.rd_rel.relname.data));
      }
      // - translator: first %s is name of a SQL command, eg. REPACK
    }
    relid = determine_clustered_index(rel, stmt.usingindex, stmt.indexname);
    if (relid === 0) {
      throw elog(21, $c, 2421, 'get_tables_to_repack_partitioned')("unable to determine index to cluster on");
    }
    check_index_is_clusterable(rel, relid, AccessExclusiveLock);
    rel_is_index = true;
  } else {
    relid = rel.rd_id;
    rel_is_index = false;
  }
  // Do not lock the children until they're processed.  Note that we do hold
  // a lock on the parent partitioned table.
  inhoids = find_all_inheritors(relid, NoLock, null);
  {
    let child_oid: Oid = 0;
    let child_oid__outerloop: Oid = 1;
    for (; child_oid__outerloop; child_oid__outerloop = 0) {
      for (let child_oid__state = { l: inhoids, i: 0 } as ForEachState; child_oid__state.l !== null && child_oid__state.i < child_oid__state.l.length && (child_oid = ListCell.at(child_oid__state.l.elements, child_oid__state.i).oid_value, true); child_oid__state.i++) {
        let table_oid: Oid = 0;
        let index_oid: Oid = 0;
        let rtc: RelToCluster = null;
        let oldcxt: MemoryContextData = null;
        if (rel_is_index) {
          // consider only leaf indexes
          if (get_rel_relkind(child_oid) !== RELKIND_INDEX) {
            continue;
          }
          // Although we do have a lock on some ancestor partitioned index,
          // we may not have one on the immediate parent, so this lookup may
          // still return invalid.
          table_oid = IndexGetRelation(child_oid, true);
          if (table_oid === 0) {
            continue;
          }
          index_oid = child_oid;
        } else {
          // consider only leaf relations
          if (get_rel_relkind(child_oid) !== RELKIND_RELATION) {
            continue;
          }
          table_oid = child_oid;
          index_oid = InvalidOid;
        }
        // It's possible that the user does not have privileges to CLUSTER the
        // leaf partition despite having them on the partitioned table.  Skip
        // if so.
        if (!repack_is_permitted_for_relation(stmt.command, table_oid, GetUserId(), false)) {
          continue;
        }
        // Use a permanent memory context for the result list
        oldcxt = MemoryContextSwitchTo(permcxt);
        rtc = new RelToCluster();
        rtc.tableOid = table_oid;
        rtc.indexOid = index_oid;
        rtcs = lappend(rtcs, rtc);
        MemoryContextSwitchTo(oldcxt);
      }
    }
  }
  // close parent relation, releasing lock on it
  table_close(rel, AccessExclusiveLock);
  return rtcs;
}

/**
 * Return whether userid has privileges to execute REPACK/CLUSTER on relid.
 *
 * The relation may already be locked by caller, in which case it cannot
 * possibly go missing; otherwise it may have been removed recently.  If
 * it's been removed, silently return false.  If the relation exists but
 * the user doesn't have the required privs, emit a WARNING and return false.
 *
 * Otherwise the relation exists and user has required perms, so return true.
 */
export function repack_is_permitted_for_relation(cmd: RepackCommand, relid: Oid, userid: Oid, already_locked: boolean): boolean {
  const is_missing = [false];
  let result: AclResult = 0;
  let relname: Ptr = null;
  result = pg_class_aclcheck_ext(relid, userid, 16384n, is_missing);
  // If the relation was concurrently dropped, nothing to do.  This is only
  // reachable when the caller doesn't already have a lock on the relation.
  if (is_missing[0]) {
    return false;
  }
  if (result === ACLCHECK_OK) {
    return true;
  }
  // The relation can also be dropped after we tested its ACL and before we
  // read its relname, so be careful here.
  relname = get_rel_name(relid);
  if (relname !== null) {
    ereport(19, $c, 2539, 'repack_is_permitted_for_relation')?.(errmsg("permission denied to execute %s on \"%s\", skipping it", RepackCommandAsString(cmd), relname));
    pfree(relname);
  }
  return false;
}

/**
 * Given a RepackStmt with an indicated relation name, resolve the relation
 * name, obtain lock on it, then determine what to do based on the relation
 * type: if it's table and not partitioned, repack it as indicated (using an
 * existing clustered index, or following the given one), and return NULL.
 *
 * On the other hand, if the table is partitioned, do nothing further and
 * instead return the opened and locked relcache entry, so that caller can
 * process the partitions using the multiple-table handling code.  In this
 * case, if an index name is given, it's up to the caller to resolve it.
 */
export function process_single_relation(stmt: RepackStmt, lockmode: LOCKMODE, isTopLevel: boolean, params: ClusterParams): RelationData {
  let rel: RelationData = null;
  let tableOid: Oid = 0;
  // Make sure ANALYZE is specified if a column list is present.
  if ((params.options & CLUOPT_ANALYZE) === 0 && stmt.relation.va_cols !== null) {
    throw ereport(21, $c, 2575, 'process_single_relation')(errcode(1088), errmsg("ANALYZE option must be specified when a column list is provided"));
  }
  // Find, lock, and check permissions on the table.
  tableOid = RangeVarGetRelidExtended(stmt.relation.relation, lockmode, 0, RangeVarCallbackMaintainsTable, null);
  rel = table_open(tableOid, NoLock);
  // Reject clustering a remote temp table ... their local buffer manager is
  // not going to cope.
  if (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp) {
    throw ereport(21, $c, 2592, 'process_single_relation')(errcode(1088), errmsg("cannot execute %s on temporary tables of other sessions", RepackCommandAsString(stmt.command)));
  }
  // - translator: first %s is name of a SQL command, eg. REPACK
  // For partitioned tables, let caller handle this.  Otherwise, process it
  // here and we're done.
  if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    return rel;
  } else {
    let indexOid: Oid = InvalidOid;
    indexOid = determine_clustered_index(rel, stmt.usingindex, stmt.indexname);
    if (indexOid !== 0) {
      check_index_is_clusterable(rel, indexOid, lockmode);
    }
    cluster_rel(stmt.command, rel, indexOid, params, isTopLevel);
    // Do an analyze, if requested.  We close the transaction and start a
    // new one, so that we don't hold the stronger lock for longer than
    // needed.
    if (params.options & CLUOPT_ANALYZE) {
      PopActiveSnapshot();
      CommitTransactionCommand();
      StartTransactionCommand();
      PushActiveSnapshot(GetTransactionSnapshot());
      const vac_params = new VacuumParams();
      vac_params.options = (vac_params.options | VACOPT_ANALYZE) >>> 0;
      if (params.options & CLUOPT_VERBOSE) {
        vac_params.options = (vac_params.options | VACOPT_VERBOSE) >>> 0;
      }
      analyze_rel(tableOid, null, vac_params, stmt.relation.va_cols, true, null);
      PopActiveSnapshot();
      CommandCounterIncrement();
    }
    return null;
  }
}

/**
 * Given a relation and the usingindex/indexname options in a
 * REPACK USING INDEX or CLUSTER command, return the OID of the
 * index to use for clustering the table.
 *
 * Caller must hold lock on the relation so that the set of indexes
 * doesn't change, and must call check_index_is_clusterable.
 */
export function determine_clustered_index(rel: RelationData, usingindex: boolean, indexname: Ptr): Oid {
  let indexOid: Oid = 0;
  if (indexname === null && usingindex) {
    // If USING INDEX with no name is given, find a clustered index, or
    // error out if none.
    indexOid = InvalidOid;
    {
      let idxoid: Oid = 0;
      let idxoid__outerloop: Oid = 1;
      for (; idxoid__outerloop; idxoid__outerloop = 0) {
        for (let idxoid__state = { l: RelationGetIndexList(rel), i: 0 } as ForEachState; idxoid__state.l !== null && idxoid__state.i < idxoid__state.l.length && (idxoid = ListCell.at(idxoid__state.l.elements, idxoid__state.i).oid_value, true); idxoid__state.i++) {
          if (get_index_isclustered(idxoid)) {
            indexOid = idxoid;
            break;
          }
        }
      }
    }
    if (indexOid === 0) {
      throw ereport(21, $c, 2673, 'determine_clustered_index')(errcode(67137668), errmsg("there is no previously clustered index for table \"%s\"", rel.rd_rel.relname.data));
    }
  } else if (indexname !== null) {
    // An index was specified; obtain its OID.
    indexOid = get_relname_relid(indexname, rel.rd_rel.relnamespace);
    if (indexOid === 0) {
      throw ereport(21, $c, 2683, 'determine_clustered_index')(errcode(67137668), errmsg("index \"%s\" for table \"%s\" does not exist", indexname, rel.rd_rel.relname.data));
    }
  } else {
    indexOid = InvalidOid;
  }
  return indexOid;
}

export function RepackCommandAsString(cmd: RepackCommand): Ptr {
  switch (cmd) {
    case REPACK_COMMAND_REPACK:
      return $("REPACK");
    case REPACK_COMMAND_VACUUMFULL:
      return $("VACUUM");
    case REPACK_COMMAND_CLUSTER:
      return $("CLUSTER");
  }
  return $("???"); // keep compiler quiet
}

/** Apply all the changes stored in 'file'. */
export function apply_concurrent_changes(file: BufFile, chgcxt: ChangeContext): void {
  const kind = byteBox(0 /* \x0 */);
  const rel: RelationData = chgcxt.cc_rel;
  let spilled_tuple: TupleTableSlot = null;
  let old_update_tuple: TupleTableSlot = null;
  let ondisk_tuple: TupleTableSlot = null;
  let have_old_tuple: boolean = false;
  let oldcxt: MemoryContextData = null;
  // Set up the tuple table slots for the operations.
  //
  // spilled_tuple is a tuple we read from the file spilled by the decoding
  // worker.  It must be read using the tuple descriptor of the original
  // relation, because it may contain attributes with 'attmissingval'.
  //
  // old_update_tuple is an update's OLD tuple to extract the tuple's key
  // from, read from the spill file, so we also use the original rel's
  // tupdesc.  (XXX Many places aren't prepared for that tupdesc's attribute
  // layout to differ from the transient rel's tupdesc.)
  //
  // ondisk_tuple is the tuple in the transient relation for UPDATEs and
  // DELETEs, as obtained by searching by replication identity.  It uses
  // tupdesc and tuptable ops appropriate for the transient relation.
  spilled_tuple = MakeSingleTupleTableSlot(chgcxt.cc_tupdesc, TTSOpsVirtual);
  old_update_tuple = MakeSingleTupleTableSlot(chgcxt.cc_tupdesc, TTSOpsVirtual);
  ondisk_tuple = MakeSingleTupleTableSlot(rel.rd_att, table_slot_callbacks(rel));
  oldcxt = MemoryContextSwitchTo((chgcxt.cc_estate.es_per_tuple_exprcontext ? chgcxt.cc_estate.es_per_tuple_exprcontext : MakePerTupleExprContext(chgcxt.cc_estate)).ecxt_per_tuple_memory);
  while (true) {
    let nread: number = 0;
    const prevkind: ConcurrentChangeKind = kind.$m.i8[kind.$o];
    CHECK_FOR_INTERRUPTS();
    nread = BufFileReadMaybeEOF(file, kind, 1, true);
    if (nread === 0) {
      // done with the file?
      break;
    }
    // If this is the old tuple for an update, read it into the tuple slot
    // and go to the next one.  The update itself will be executed on the
    // next iteration, when we receive the NEW tuple.
    if (kind.$m.i8[kind.$o] === CHANGE_UPDATE_OLD) {
      restore_tuple(file, rel, old_update_tuple);
      have_old_tuple = true;
      continue;
    }
    // Just before an UPDATE or DELETE, we must update the command
    // counter, because the change could refer to a tuple that we have
    // just inserted; and before an INSERT, we have to do this also if the
    // previous command was either update or delete.
    //
    // With this approach we don't spend so many CCIs for long strings of
    // only INSERTs, which can't affect one another.
    if (kind.$m.i8[kind.$o] === CHANGE_UPDATE_NEW || kind.$m.i8[kind.$o] === CHANGE_DELETE || kind.$m.i8[kind.$o] === CHANGE_INSERT && (prevkind === CHANGE_UPDATE_NEW || prevkind === CHANGE_DELETE)) {
      CommandCounterIncrement();
      UpdateActiveSnapshotCommandId();
    }
    // Now restore the tuple into the slot and execute the change.
    restore_tuple(file, rel, spilled_tuple);
    if (kind.$m.i8[kind.$o] === CHANGE_INSERT) {
      apply_concurrent_insert(rel, spilled_tuple, chgcxt);
    } else if (kind.$m.i8[kind.$o] === CHANGE_DELETE) {
      let found: boolean = false;
      // Find the tuple to be deleted
      found = find_target_tuple(rel, chgcxt, spilled_tuple, ondisk_tuple);
      if (!found) {
        throw elog(21, $c, 2802, 'apply_concurrent_changes')("could not find target tuple");
      }
      apply_concurrent_delete(rel, ondisk_tuple);
    } else if (kind.$m.i8[kind.$o] === CHANGE_UPDATE_NEW) {
      let key: TupleTableSlot = null;
      let found: boolean = false;
      if (have_old_tuple) {
        key = old_update_tuple;
      } else {
        key = spilled_tuple;
      }
      // Find the tuple to be updated or deleted.
      found = find_target_tuple(rel, chgcxt, key, ondisk_tuple);
      if (!found) {
        throw elog(21, $c, 2818, 'apply_concurrent_changes')("could not find target tuple");
      }
      // Adjust spilled_tuple so that it can be used as the new tuple in
      // the update that we're about to replay.  This fixes TOAST
      // pointers.
      prepare_concurrent_update(spilled_tuple, ondisk_tuple);
      apply_concurrent_update(rel, spilled_tuple, ondisk_tuple, chgcxt);
      ExecClearTuple(old_update_tuple);
      have_old_tuple = false;
    } else {
      throw elog(21, $c, 2833, 'apply_concurrent_changes')("unrecognized kind of change: %d", kind.$m.i8[kind.$o]);
    }
    if (chgcxt.cc_estate.es_per_tuple_exprcontext) {
      MemoryContextReset(chgcxt.cc_estate.es_per_tuple_exprcontext.ecxt_per_tuple_memory);
    }
  }
  // Cleanup.
  ExecDropSingleTupleTableSlot(spilled_tuple);
  ExecDropSingleTupleTableSlot(ondisk_tuple);
  ExecDropSingleTupleTableSlot(old_update_tuple);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * Apply an insert from the spill of concurrent changes to the new copy of the
 * table.
 */
export function apply_concurrent_insert(rel: RelationData, slot: TupleTableSlot, chgcxt: ChangeContext): void {
  // Put the tuple in the table, but make sure it won't be decoded
  table_tuple_insert(rel, slot, GetCurrentCommandId(true), TABLE_INSERT_NO_LOGICAL, null);
  // Update indexes with this new tuple.
  ExecInsertIndexTuples(chgcxt.cc_rri, chgcxt.cc_estate, 0, slot, null, null);
  pgstat_progress_incr_param(PROGRESS_REPACK_HEAP_TUPLES_INSERTED, 1n);
}

/**
 * Apply an update from the spill of concurrent changes to the new copy of the
 * table.
 */
export function apply_concurrent_update(rel: RelationData, spilled_tuple: TupleTableSlot, ondisk_tuple: TupleTableSlot, chgcxt: ChangeContext): void {
  const lockmode = [0];
  const update_indexes = [0];
  let res: TM_Result = 0;
  const tmfd = new TM_FailureData();
  // Carry out the update, skipping logical decoding for it.
  res = table_tuple_update(rel, ondisk_tuple.tts_tid, spilled_tuple, GetCurrentCommandId(true), TABLE_UPDATE_NO_LOGICAL, null, null, false, tmfd, lockmode, update_indexes);
  if (res !== TM_Ok) {
    throw ereport(21, $c, 2892, 'apply_concurrent_update')(errcode(16777220), errmsg("could not apply concurrent %s on relation \"%s\"", "UPDATE", rel.rd_rel.relname.data));
  }
  if (update_indexes[0] !== TU_None) {
    let flags: number = EIIT_IS_UPDATE;
    if (update_indexes[0] === TU_Summarizing) {
      flags = (flags | EIIT_ONLY_SUMMARIZING) >>> 0;
    }
    ExecInsertIndexTuples(chgcxt.cc_rri, chgcxt.cc_estate, flags, spilled_tuple, null, null);
  }
  pgstat_progress_incr_param(PROGRESS_REPACK_HEAP_TUPLES_UPDATED, 1n);
}

export function apply_concurrent_delete(rel: RelationData, slot: TupleTableSlot): void {
  let res: TM_Result = 0;
  const tmfd = new TM_FailureData();
  // Delete tuple from the new heap, skipping logical decoding for it.
  res = table_tuple_delete(rel, slot.tts_tid, GetCurrentCommandId(true), TABLE_DELETE_NO_LOGICAL, null, null, false, tmfd);
  if (res !== TM_Ok) {
    throw ereport(21, $c, 2930, 'apply_concurrent_delete')(errcode(16777220), errmsg("could not apply concurrent %s on relation \"%s\"", "DELETE", rel.rd_rel.relname.data));
  }
  pgstat_progress_incr_param(PROGRESS_REPACK_HEAP_TUPLES_DELETED, 1n);
}

/**
 * Read tuple from file and put it in the input slot.  All memory is allocated
 * in the current memory context; caller is responsible for freeing it as
 * appropriate.
 *
 * External attributes are stored in separate memory chunks, in order to avoid
 * exceeding MaxAllocSize - that could happen if the individual attributes are
 * smaller than MaxAllocSize but the whole tuple is bigger.
 */
export function restore_tuple(file: BufFile, relation: RelationData, slot: TupleTableSlot): void {
  const t_len = scalarBox("u32", 0);
  let tup: HeapTupleData = null;
  const desc: TupleDescData = slot.tts_tupleDescriptor;
  const natt_ext = scalarBox("i32", 0);
  // Read the tuple.
  BufFileReadExact(file, typed(t_len, "u32"), 4);
  tup = allocOf(HeapTupleData, HEAPTUPLESIZE + t_len[0]);
  tup.t_data = HeapTupleHeaderData.from(rawOf(tup), HEAPTUPLESIZE);
  BufFileReadExact(file, tup.t_data, t_len[0]);
  tup.t_len = t_len[0];
  ItemPointerSetInvalid(tup.t_self);
  tup.t_tableOid = relation.rd_id;
  // Put the tuple we read in a slot. This deforms it, so that we can hack
  // the external attributes in place.
  ExecForceStoreHeapTuple(tup, slot, false);
  // Dropped columns can still have values in some tuples.  Null them out.
  // This saves space, and the new heap might not even have a TOAST table.
  for (let i: number = 0; i < desc.natts; i++) {
    if (TupleDescCompactAttr(desc, i).attisdropped) {
      slot.tts_isnull[i] = true;
    }
  }
  // Next, read any attributes we stored separately into the tts_values
  // array elements expecting them, if any.  This matches
  // repack_store_change.
  BufFileReadExact(file, typed(natt_ext, "i32"), 4);
  if (natt_ext[0] > 0) {
    for (let i: number = 0; i < desc.natts; i++) {
      const attr: CompactAttribute = TupleDescCompactAttr(desc, i);
      let varlen: Ptr = null;
      const chunk_header = newBytes(8);
      let value: any = null;
      let varlensz: number = 0;
      if (attr.attisdropped || attr.attlen !== -1) {
        continue;
      }
      if (slot_attisnull(slot, i + 1)) {
        continue;
      }
      varlen = DatumGetPointer(slot.tts_values[i]);
      if (!VARATT_IS_EXTERNAL_INDIRECT(varlen)) {
        continue;
      }
      slot_getsomeattrs(slot, i + 1);
      BufFileReadExact(file, chunk_header, VARHDRSZ);
      varlensz = VARSIZE_ANY(chunk_header);
      value = palloc(varlensz);
      copyAs(value, "any", chunk_header, "mem", VARHDRSZ);
      BufFileReadExact(file, value.$add(VARHDRSZ), varlensz - VARHDRSZ);
      slot.tts_values[i] = value ?? 0;
      natt_ext[0]--;
      if (natt_ext[0] < 0) {
        throw elog(21, $c, 3015, 'restore_tuple')("insufficient number of attributes stored separately");
      }
    }
    if (natt_ext[0] !== 0) {
      throw elog(21, $c, 3019, 'restore_tuple')("unexpected number of attributes stored separately (%d remaining)", natt_ext[0]);
    }
  }
}

/**
 * Adjust the tuple in 'dest' so that it can be used as the NEW tuple in an
 * update that we're about to replay.
 *
 * We perform the following critical change:
 * - Update any EXTERNAL_ONDISK toast pointers so that they point to the
 *   corresponding toast values in 'src' (the transient table) instead.
 *   The TOAST storage for 'dest' is going to be dropped, so these values
 *   cannot be used any longer.
 */
export function prepare_concurrent_update(dest: TupleTableSlot, src: TupleTableSlot): void {
  const desc: TupleDescData = dest.tts_tupleDescriptor;
  for (let i: number = 0; i < desc.natts; i++) {
    const attr: CompactAttribute = TupleDescCompactAttr(desc, i);
    let varlena_dst: Ptr = null;
    if (attr.attisdropped) {
      continue;
    }
    if (attr.attlen !== -1) {
      continue;
    }
    if (slot_attisnull(dest, i + 1)) {
      continue;
    }
    slot_getsomeattrs(dest, i + 1);
    varlena_dst = DatumGetPointer(dest.tts_values[i]);
    if (!VARATT_IS_EXTERNAL_ONDISK(varlena_dst)) {
      continue;
    }
    slot_getsomeattrs(src, i + 1);
    dest.tts_values[i] = src.tts_values[i];
  }
}

/**
 * Find the tuple to be updated or deleted by the given data change, whose
 * tuple has already been loaded into locator.
 *
 * If the tuple is found, put it in retrieved and return true.  If the tuple is
 * not found, return false.
 */
export function find_target_tuple(rel: RelationData, chgcxt: ChangeContext, locator: TupleTableSlot, retrieved: TupleTableSlot): boolean {
  const idx: FormData_pg_index = chgcxt.cc_ident_index.rd_index;
  let scan: IndexScanDescData = null;
  let retval: boolean = false;
  // Scan key is passed by caller, so it does not have to be constructed
  // multiple times. Key entries have all fields initialized, except for
  // sk_argument.
  //
  // Use the incoming tuple to finalize the scan key.
  for (let i: number = 0; i < chgcxt.cc_ident_key_nentries; i++) {
    const entry: ScanKeyData = ScanKeyData.at(chgcxt.cc_ident_key, i);
    const attno: AttrNumber = idx.indkey.values$at(i);
    entry.sk_argument = locator.tts_values[attno - 1];
  }
  // XXX no instrumentation for now
  scan = index_beginscan(rel, chgcxt.cc_ident_index, GetActiveSnapshot(), null, chgcxt.cc_ident_key_nentries, 0, 0);
  index_rescan(scan, chgcxt.cc_ident_key, chgcxt.cc_ident_key_nentries, null, 0);
  while (index_getnext_slot(scan, ForwardScanDirection, retrieved)) {
    // Be wary of temporal constraints
    if (scan.xs_recheck && !identity_key_equal(chgcxt, locator, retrieved)) {
      CHECK_FOR_INTERRUPTS();
      continue;
    }
    retval = true;
    break;
  }
  index_endscan(scan);
  return retval;
}

/**
 * Check whether the candidate tuple matches the locator tuple on all replica
 * identity key columns, using the same equality operators as the identity
 * index scan.  The locator tuple has already been loaded into cc_ident_key.
 *
 * This is needed to filter lossy index matches, such as GiST multirange scans
 * used for temporal constraints.
 */
export function identity_key_equal(chgcxt: ChangeContext, locator: TupleTableSlot, candidate: TupleTableSlot): boolean {
  slot_getsomeattrs(locator, chgcxt.cc_last_key_attno);
  slot_getsomeattrs(candidate, chgcxt.cc_last_key_attno);
  for (let i: number = 0; i < chgcxt.cc_ident_key_nentries; i++) {
    const entry: ScanKeyData = ScanKeyData.at(chgcxt.cc_ident_key, i);
    const attno: AttrNumber = chgcxt.cc_ident_index.rd_index.indkey.values$at(i);
    if (locator.tts_isnull[attno - 1] !== candidate.tts_isnull[attno - 1]) {
      return false;
    }
    if (locator.tts_isnull[attno - 1]) {
      continue;
    }
    if (!DatumGetBool(FunctionCall2Coll(entry.sk_func, entry.sk_collation, candidate.tts_values[attno - 1], entry.sk_argument))) {
      return false;
    }
  }
  return true;
}

/**
 * Decode and apply concurrent changes, up to (and including) the record whose
 * LSN is 'end_of_wal'.
 *
 * XXX the names "process_concurrent_changes" and "apply_concurrent_changes"
 * are far too similar to each other.
 */
export function process_concurrent_changes(end_of_wal: XLogRecPtr, chgcxt: ChangeContext, done: boolean): void {
  let shared: DecodingWorkerShared = null;
  let file: BufFile = null;
  pgstat_progress_update_param(PROGRESS_REPACK_PHASE, 5n);
  // Ask the worker for the file.
  shared = DecodingWorkerShared.of(dsm_segment_address(decoding_worker.seg));
  spinOn(shared.$m, shared.$o + 76);
  shared.lsn_upto = end_of_wal;
  shared.done = done;
  spinOff(shared.$m, shared.$o + 76);
  // The worker needs to finish processing of the current WAL record. Even
  // if it's idle, it'll need to close the output file. Thus we're likely to
  // wait, so prepare for sleep.
  ConditionVariablePrepareToSleep(shared.cv);
  for (;;) {
    let last_exported: number = 0;
    spinOn(shared.$m, shared.$o + 76);
    last_exported = shared.last_exported;
    spinOff(shared.$m, shared.$o + 76);
    // Has the worker exported the file we are waiting for?
    if (last_exported === chgcxt.cc_file_seq) {
      break;
    }
    ConditionVariableSleep(shared.cv, WAIT_EVENT_REPACK_WORKER_EXPORT);
  }
  ConditionVariableCancelSleep();
  const fname = newBytes(1024);
  // Open the file.
  DecodingWorkerFileName(fname, shared.relid, chgcxt.cc_file_seq >>> 0);
  file = BufFileOpenFileSet(shared.sfs, fname, O_RDONLY, false);
  apply_concurrent_changes(file, chgcxt);
  BufFileClose(file);
  // Get ready for the next file.
  chgcxt.cc_file_seq++;
}

/**
 * Initialize ChangeContext to propagate changes of src_relation (the relation
 * being repacked) into tgt_relation (the transient relation), using the given
 * index (on tgt_relation) as identity.
 */
export function initialize_change_context(chgcxt: ChangeContext, src_relation: RelationData, tgt_relation: RelationData, ident_index_id: Oid): void {
  chgcxt.cc_rel = tgt_relation;
  // Use the descriptor of the source relation as the one to deform the
  // decoded tuples with; in particular, this descriptor contains all the
  // missing attributes.  Tuples formed with it are also valid for the
  // transient relation, as the attributes are otherwise identical.
  chgcxt.cc_tupdesc = src_relation.rd_att;
  // Only initialize fields needed by ExecInsertIndexTuples().
  chgcxt.cc_estate = CreateExecutorState();
  {
    // Set up a range table for the executor, containing our repacked table as
    // its only member.
    let rte: RangeTblEntry = null;
    const desc: TupleDescData = tgt_relation.rd_att;
    const perminfos = [null] as Arr<List>;
    let updatedCols: Bitmapset = null;
    let perminfo: RTEPermissionInfo = null;
    // For our use, the RTE only needs to have perminfoindex initialized,
    // but there's no reason to not set the fields whose values we have at
    // hand.
    rte = makeNode(RangeTblEntry, T_RangeTblEntry);
    rte.rtekind = RTE_RELATION;
    rte.relid = tgt_relation.rd_id;
    rte.relkind = tgt_relation.rd_rel.relkind;
    // Create the RTEPermissionInfo instance (and set ->perminfoindex).
    addRTEPermissionInfo(perminfos, rte);
    // Initialize updatedCols to show that all columns are updated.  This
    // is of course not necessarily true, and we cannot know this early;
    // but this is only used by ExecInsertIndexTuples to flag index
    // updates with no logical value changes, so if it's wrong, nothing
    // terribly bad happens. We may want to improve this someday though.
    //
    // Don't claim that dropped columns are changed though.
    for (let i: number = 0; i < desc.natts; i++) {
      const attr: CompactAttribute = TupleDescCompactAttr(desc, i);
      if (attr.attisdropped) {
        continue;
      }
      updatedCols = bms_add_member(updatedCols, i + 1 - FirstLowInvalidHeapAttributeNumber);
    }
    // install updatedCols in the right place
    perminfo = getRTEPermissionInfo(perminfos[0], rte);
    perminfo.updatedCols = updatedCols;
    // finally we can initialize the range table proper
    ExecInitRangeTable(chgcxt.cc_estate, list_make1_impl(T_List, list_make_ptr_cell(rte)), perminfos[0], bms_make_singleton(1));
  }
  // Set up our ResultRelInfo to use for index updates
  chgcxt.cc_rri = makeNode(ResultRelInfo, T_ResultRelInfo);
  InitResultRelInfo(chgcxt.cc_rri, tgt_relation, 1, null, 0);
  ExecOpenIndices(chgcxt.cc_rri, false);
  // The table's relcache entry already has the relcache entry for the
  // identity index; find that.
  chgcxt.cc_ident_index = null;
  for (let i: number = 0; i < chgcxt.cc_rri.ri_NumIndices; i++) {
    let ind_rel: RelationData = null;
    ind_rel = chgcxt.cc_rri.ri_IndexRelationDescs[i];
    if (ind_rel.rd_id === ident_index_id) {
      chgcxt.cc_ident_index = ind_rel;
      break;
    }
  }
  if (chgcxt.cc_ident_index === null) {
    throw elog(21, $c, 3308, 'initialize_change_context')("could not find identity index");
  }
  {
    // Set up for scanning said identity index
    let indexForm: FormData_pg_index = null;
    indexForm = chgcxt.cc_ident_index.rd_index;
    chgcxt.cc_ident_key_nentries = indexForm.indnkeyatts;
    chgcxt.cc_ident_key = allocObjs(ScanKeyData, indexForm.indnkeyatts);
    for (let i: number = 0; i < indexForm.indnkeyatts; i++) {
      let entry: ScanKeyData = null;
      let opfamily: Oid = 0;
      let opcintype: Oid = 0;
      let opno: Oid = 0;
      let opcode: Oid = 0;
      let eq_strategy: StrategyNumber = 0;
      entry = ScanKeyData.at(chgcxt.cc_ident_key, i);
      opfamily = chgcxt.cc_ident_index.rd_opfamily[i];
      opcintype = chgcxt.cc_ident_index.rd_opcintype[i];
      eq_strategy = IndexAmTranslateCompareType(COMPARE_EQ, chgcxt.cc_ident_index.rd_rel.relam, opfamily, false);
      if (eq_strategy === InvalidStrategy) {
        throw elog(21, $c, 3334, 'initialize_change_context')("could not find equality strategy for index operator family %u for type %u", opfamily, opcintype);
      }
      opno = get_opfamily_member(opfamily, opcintype, opcintype, toInt16(eq_strategy));
      if (opno === 0) {
        throw elog(21, $c, 3339, 'initialize_change_context')("missing operator %d(%u,%u) in opfamily %u", eq_strategy, opcintype, opcintype, opfamily);
      }
      opcode = get_opcode(opno);
      if (opcode === 0) {
        throw elog(21, $c, 3343, 'initialize_change_context')("missing oprcode for operator %u", opno);
      }
      // Initialize everything but argument.
      ScanKeyInit(entry, toInt16(i + 1), eq_strategy, opcode, 0);
      entry.sk_collation = chgcxt.cc_ident_index.rd_indcollation[i];
    }
  }
  // Determine the last column we must deform to read the identity
  chgcxt.cc_last_key_attno = InvalidAttrNumber;
  for (let i: number = 0; i < chgcxt.cc_ident_key_nentries; i++) {
    const attno: AttrNumber = chgcxt.cc_ident_index.rd_index.indkey.values$at(i);
    chgcxt.cc_last_key_attno = toInt16(chgcxt.cc_last_key_attno > attno ? chgcxt.cc_last_key_attno : attno);
  }
  chgcxt.cc_file_seq = WORKER_FILE_SNAPSHOT + 1;
}

/** Free up resources taken by a ChangeContext. */
export function release_change_context(chgcxt: ChangeContext): void {
  ExecCloseIndices(chgcxt.cc_rri);
  FreeExecutorState(chgcxt.cc_estate);
  // XXX are these pfrees necessary?
  pfree(chgcxt.cc_rri);
  pfree(chgcxt.cc_ident_key);
}

/**
 * The final steps of rebuild_relation() for concurrent processing.
 *
 * On entry, NewHeap is locked in AccessExclusiveLock mode. OldHeap and its
 * clustering index (if one is passed) are still locked in a mode that allows
 * concurrent data changes. On exit, both tables and their indexes are closed,
 * but locked in AccessExclusiveLock mode.
 */
export function rebuild_relation_finish_concurrent(NewHeap: RelationData, OldHeap: RelationData, identIdx: Oid, frozenXid: TransactionId, cutoffMulti: MultiXactId): void {
  let ind_oids_new: List = null;
  const old_table_oid: Oid = OldHeap.rd_id;
  const new_table_oid: Oid = NewHeap.rd_id;
  const ind_oids_old: List = RelationGetIndexList(OldHeap);
  let lc: ListCell = null;
  let lc2: ListCell = null;
  let relpersistence: number = 0;
  let is_system_catalog: boolean = false;
  let ident_idx_new: Oid = 0;
  let end_of_wal: XLogRecPtr = 0;
  let indexrels: List = null;
  // Unlike the exclusive case, we build new indexes for the new relation
  // rather than swapping the storage and reindexing the old relation. The
  // point is that the index build can take some time, so we do it before we
  // get AccessExclusiveLock on the old heap and therefore we cannot swap
  // the heap storage yet.
  //
  // index_create() will lock the new indexes using AccessExclusiveLock - no
  // need to change that. At the same time, we use ShareUpdateExclusiveLock
  // to lock the existing indexes - that should be enough to prevent others
  // from changing them while we're repacking the relation. The lock on
  // table should prevent others from changing the index column list, but
  // might not be enough for commands like ALTER INDEX ... SET ... (Those
  // are not necessarily dangerous, but can make user confused if the
  // changes they do get lost due to REPACK.)
  ind_oids_new = build_new_indexes(NewHeap, OldHeap, ind_oids_old);
  // The identity index in the new relation appears in the same relative
  // position as the corresponding index in the old relation.  Find it.
  ident_idx_new = InvalidOid;
  {
    let ind_old: Oid = 0;
    let ind_old__outerloop: Oid = 1;
    for (; ind_old__outerloop; ind_old__outerloop = 0) {
      for (let ind_old__state = { l: ind_oids_old, i: 0 } as ForEachState; ind_old__state.l !== null && ind_old__state.i < ind_old__state.l.length && (ind_old = ListCell.at(ind_old__state.l.elements, ind_old__state.i).oid_value, true); ind_old__state.i++) {
        if (identIdx === ind_old) {
          const pos: number = ind_old__state.i;
          if (list_length(ind_oids_new) <= pos) {
            throw elog(21, $c, 3439, 'rebuild_relation_finish_concurrent')("list of new indexes too short");
          }
          ident_idx_new = list_nth_oid(ind_oids_new, pos);
          break;
        }
      }
    }
  }
  if (ident_idx_new === 0) {
    throw elog(21, $c, 3445, 'rebuild_relation_finish_concurrent')("could not find index matching \"%s\" at the new relation", get_rel_name(identIdx));
  }
  const chgcxt = new ChangeContext();
  // Gather information to apply concurrent changes.
  initialize_change_context(chgcxt, OldHeap, NewHeap, ident_idx_new);
  // During testing, wait for another backend to perform concurrent data
  // changes which we will process below.
  if (testing) {
    InjectionPointRun($("repack-concurrently-before-lock"), null);
  }
  // Flush all WAL records inserted so far (possibly except for the last
  // incomplete page; see GetInsertRecPtr), to minimize the amount of data
  // we need to flush while holding exclusive lock on the source table.
  XLogFlush(GetXLogInsertEndRecPtr());
  end_of_wal = GetFlushRecPtr(null);
  // Apply concurrent changes first time, to minimize the time we need to
  // hold AccessExclusiveLock. (Quite some amount of WAL could have been
  // written during the data copying and index creation.)
  process_concurrent_changes(end_of_wal, chgcxt, false);
  // Acquire AccessExclusiveLock on the table, its TOAST relation (if there
  // is one), all its indexes, so that we can swap the files.
  LockRelationOid(old_table_oid, AccessExclusiveLock);
  // Lock all indexes now, not only the clustering one: all indexes need to
  // have their files swapped. While doing that, store their relation
  // references in a zero-terminated array, to handle predicate locks below.
  indexrels = null;
  {
    let ind_oid: Oid = 0;
    let ind_oid__outerloop: Oid = 1;
    for (; ind_oid__outerloop; ind_oid__outerloop = 0) {
      for (let ind_oid__state = { l: ind_oids_old, i: 0 } as ForEachState; ind_oid__state.l !== null && ind_oid__state.i < ind_oid__state.l.length && (ind_oid = ListCell.at(ind_oid__state.l.elements, ind_oid__state.i).oid_value, true); ind_oid__state.i++) {
        let index: RelationData = null;
        index = index_open(ind_oid, AccessExclusiveLock);
        // Some things about the index may have changed before we locked the
        // index, such as ALTER INDEX RENAME.  We don't need to do anything
        // here to absorb those changes in the new index.
        indexrels = lappend(indexrels, index);
      }
    }
  }
  // Lock the OldHeap's TOAST relation exclusively - again, the lock is
  // needed to swap the files.
  if (OldHeap.rd_rel.reltoastrelid !== 0) {
    LockRelationOid(OldHeap.rd_rel.reltoastrelid, AccessExclusiveLock);
  }
  // Tuples and pages of the old heap will be gone, but the heap will stay.
  TransferPredicateLocksToHeapRelation(OldHeap);
  {
    let index: RelationData = null;
    let index__outerloop: RelationData = intPtr(1);
    for (; index__outerloop; index__outerloop = null) {
      for (let index__state = { l: indexrels, i: 0 } as ForEachState; index__state.l !== null && index__state.i < index__state.l.length && (index = ListCell.at(index__state.l.elements, index__state.i).ptr_value, true); index__state.i++) {
        TransferPredicateLocksToHeapRelation(index);
        index_close(index, NoLock);
      }
    }
  }
  list_free(indexrels);
  // Flush WAL again, to make sure that all changes committed while we were
  // waiting for the exclusive lock are available for decoding.
  XLogFlush(GetXLogInsertEndRecPtr());
  end_of_wal = GetFlushRecPtr(null);
  // Apply the concurrent changes again. Indicate that the decoding worker
  // won't be needed anymore.
  process_concurrent_changes(end_of_wal, chgcxt, true);
  // Remember info about rel before closing OldHeap
  relpersistence = OldHeap.rd_rel.relpersistence;
  is_system_catalog = IsSystemRelation(OldHeap);
  pgstat_progress_update_param(PROGRESS_REPACK_PHASE, 6n);
  // Even ShareUpdateExclusiveLock should have prevented others from
  // creating / dropping indexes (even using the CONCURRENTLY option), so we
  // do not need to check whether the lists match.
  for (let lc__state = { l1: ind_oids_old, l2: ind_oids_new, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
    const ind_old: Oid = lc.oid_value;
    const ind_new: Oid = lc2.oid_value;
    const mapped_tables = padArray(new Uint32Array(4), [0]);
    swap_relation_files(ind_old, ind_new, old_table_oid === RelationRelationId, false, true, InvalidTransactionId, InvalidMultiXactId, mapped_tables);
    // swap_toast_by_content
  }
  // The new indexes must be visible for deletion.
  CommandCounterIncrement();
  // Close the old heap but keep lock until transaction commit.
  table_close(OldHeap, NoLock);
  // Close the new heap. (We didn't have to open its indexes).
  table_close(NewHeap, NoLock);
  // Cleanup what we don't need anymore. (And close the identity index.)
  release_change_context(chgcxt);
  // Swap the relations and their TOAST relations and TOAST indexes. This
  // also drops the new relation and its indexes.
  //
  // (System catalogs are currently not supported.)
  finish_heap_swap(old_table_oid, new_table_oid, is_system_catalog, false, false, true, false, frozenXid, cutoffMulti, relpersistence);
  // swap_toast_by_content
  // reindex
}

/**
 * Build indexes on NewHeap according to those on OldHeap.
 *
 * OldIndexes is the list of index OIDs on OldHeap. The contained indexes end
 * up locked using ShareUpdateExclusiveLock.
 *
 * A list of OIDs of the corresponding indexes created on NewHeap is
 * returned. The order of items does match, so we can use these arrays to swap
 * index storage.
 */
export function build_new_indexes(NewHeap: RelationData, OldHeap: RelationData, OldIndexes: List): List {
  let result: List = null;
  pgstat_progress_update_param(PROGRESS_REPACK_PHASE, 7n);
  {
    let oldindex: Oid = 0;
    let oldindex__outerloop: Oid = 1;
    for (; oldindex__outerloop; oldindex__outerloop = 0) {
      for (let oldindex__state = { l: OldIndexes, i: 0 } as ForEachState; oldindex__state.l !== null && oldindex__state.i < oldindex__state.l.length && (oldindex = ListCell.at(oldindex__state.l.elements, oldindex__state.i).oid_value, true); oldindex__state.i++) {
        let newindex: Oid = 0;
        let newName: Ptr = null;
        let ind: RelationData = null;
        ind = index_open(oldindex, ShareUpdateExclusiveLock);
        newName = ChooseRelationName(get_rel_name(oldindex), null, $("repacknew"), get_rel_namespace(ind.rd_index.indrelid), false);
        newindex = index_create_copy(NewHeap, INDEX_CREATE_SUPPRESS_PROGRESS, oldindex, ind.rd_rel.reltablespace, newName);
        copy_index_constraints(ind, newindex, NewHeap.rd_id);
        result = lappend_oid(result, newindex);
        index_close(ind, NoLock);
        pgstat_progress_incr_param(PROGRESS_REPACK_INDEX_REBUILD_COUNT, 1n);
      }
    }
  }
  return result;
}

/**
 * Create a transient copy of a constraint -- supported by a transient
 * copy of the index that supports the original constraint.
 *
 * When repacking a table that contains exclusion constraints, the executor
 * relies on these constraints being properly catalogued.  These copies are
 * to support that.
 *
 * We don't need the constraints for anything else (the original constraints
 * will be there once repack completes), so we add pg_depend entries so that
 * they are dropped when the transient table is dropped.
 */
export function copy_index_constraints(old_index: RelationData, new_index_id: Oid, new_heap_id: Oid): void {
  let rel: RelationData = null;
  let desc: TupleDescData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  rel = table_open(ConstraintRelationId, RowExclusiveLock);
  const objrel = new ObjectAddress();
  objrel.classId = 1259;
  objrel.objectId = new_heap_id;
  objrel.objectSubId = 0;
  const skey = new ScanKeyData();
  // Retrieve the constraints supported by the old index and create an
  // identical one that points to the new index.
  ScanKeyInit(skey, Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(old_index.rd_index.indrelid));
  scan = systable_beginscan(rel, ConstraintRelidTypidNameIndexId, true, null, 1, skey);
  desc = rel.rd_att;
  while ((tup = systable_getnext(scan)) !== null) {
    const conform: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tup));
    let oid: Oid = 0;
    let new_tup: HeapTupleData = null;
    if (conform.conindid !== old_index.rd_id) {
      continue;
    }
    oid = GetNewOidWithIndex(rel, ConstraintOidIndexId, Anum_pg_constraint_oid);
    const values = padArray(newArray<Datum>(28, 0), [0]);
    values[Anum_pg_constraint_oid - 1] = ObjectIdGetDatum(oid);
    const replaces = padArray(newArray(28, false), [false]);
    replaces[Anum_pg_constraint_oid - 1] = true;
    values[Anum_pg_constraint_conrelid - 1] = ObjectIdGetDatum(new_heap_id);
    replaces[Anum_pg_constraint_conrelid - 1] = true;
    values[Anum_pg_constraint_conindid - 1] = ObjectIdGetDatum(new_index_id);
    replaces[Anum_pg_constraint_conindid - 1] = true;
    const nulls = padArray(newArray(28, false), [false]);
    new_tup = heap_modify_tuple(tup, desc, values, nulls, replaces);
    // Insert it into the catalog.
    CatalogTupleInsert(rel, new_tup);
    const objcon = new ObjectAddress();
    // Create a dependency so it's removed when we drop the new heap.
    objcon.classId = 2606;
    objcon.objectId = oid;
    objcon.objectSubId = 0;
    recordDependencyOn(objcon, objrel, DEPENDENCY_AUTO);
  }
  systable_endscan(scan);
  table_close(rel, RowExclusiveLock);
  CommandCounterIncrement();
}

/**
 * Create a transient copy of attribute defaults.
 *
 * When repacking a table that has stored generated columns, the executor
 * relies on these entries to generate the values for them during apply of
 * concurrent operations.  These copies are there to support that.
 *
 * We don't need the defaults for anything else, so we add pg_depend entries
 * so that they are dropped when the transient table is dropped.
 */
export function copy_attribute_defaults(old_heap_oid: Oid, new_heap_oid: Oid): void {
  let rel: RelationData = null;
  let att_rel: RelationData = null;
  let scan: SysScanDescData = null;
  let def_tup: HeapTupleData = null;
  rel = table_open(AttrDefaultRelationId, RowExclusiveLock);
  att_rel = table_open(AttributeRelationId, RowExclusiveLock);
  const objrel = new ObjectAddress();
  objrel.classId = 1259;
  objrel.objectId = new_heap_oid;
  objrel.objectSubId = 0;
  const skey = new ScanKeyData();
  ScanKeyInit(skey, Anum_pg_attrdef_adrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(old_heap_oid));
  scan = systable_beginscan(rel, AttrDefaultIndexId, true, null, 1, skey);
  while ((def_tup = systable_getnext(scan)) !== null) {
    let adform: FormData_pg_attrdef = null;
    let oid: Oid = 0;
    let new_def_tup: HeapTupleData = null;
    let att_tup: HeapTupleData = null;
    let new_att_tup: HeapTupleData = null;
    adform = FormData_pg_attrdef.of(GETSTRUCT(def_tup));
    // Insert a new tuple that's identical to the existing one, other than
    // its OID and the relation it refers to.
    oid = GetNewOidWithIndex(rel, AttrDefaultOidIndexId, Anum_pg_attrdef_oid);
    const def_values = newArray<Datum>(4, 0);
    def_values[Anum_pg_attrdef_oid - 1] = ObjectIdGetDatum(oid);
    const def_nulls = newArray(4, false);
    def_nulls[Anum_pg_attrdef_oid - 1] = false;
    const def_replaces = padArray(newArray(4, false), [false]);
    def_replaces[Anum_pg_attrdef_oid - 1] = true;
    def_values[Anum_pg_attrdef_adrelid - 1] = ObjectIdGetDatum(new_heap_oid);
    def_nulls[Anum_pg_attrdef_adrelid - 1] = false;
    def_replaces[Anum_pg_attrdef_adrelid - 1] = true;
    new_def_tup = heap_modify_tuple(def_tup, rel.rd_att, def_values, def_nulls, def_replaces);
    CatalogTupleInsert(rel, new_def_tup);
    // Set atthasdef for this attribute in the transient table
    att_tup = SearchSysCache2(ATTNUM, ObjectIdGetDatum(new_heap_oid), ObjectIdGetDatum(adform.adnum >>> 0));
    if (att_tup === null) {
      throw elog(21, $c, 3783, 'copy_attribute_defaults')("cache lookup failed for attribute %d of relation %u", adform.adnum, new_heap_oid);
    }
    const att_values = newArray<Datum>(25, 0);
    att_values[Anum_pg_attribute_atthasdef - 1] = BoolGetDatum(true);
    const att_nulls = newArray(25, false);
    att_nulls[Anum_pg_attribute_atthasdef - 1] = false;
    const att_replaces = padArray(newArray(25, false), [false]);
    att_replaces[Anum_pg_attribute_atthasdef - 1] = true;
    new_att_tup = heap_modify_tuple(att_tup, att_rel.rd_att, att_values, att_nulls, att_replaces);
    CatalogTupleUpdate(att_rel, new_att_tup.t_self, new_att_tup);
    ReleaseSysCache(att_tup);
    const objad = new ObjectAddress();
    // Add a pg_depend record so it's removed with the transient table
    objad.classId = 2604;
    objad.objectId = oid;
    objad.objectSubId = 0;
    recordDependencyOn(objad, objrel, DEPENDENCY_AUTO);
  }
  systable_endscan(scan);
  table_close(rel, RowExclusiveLock);
  table_close(att_rel, RowExclusiveLock);
  CommandCounterIncrement();
}

/**
 * Try to start a background worker to perform logical decoding of data
 * changes applied to relation while REPACK CONCURRENTLY is copying its
 * contents to a new table.
 */
export function start_repack_decoding_worker(relid: Oid): void {
  let size: number = 0;
  let shared: DecodingWorkerShared = null;
  let mq: shm_mq = null;
  decoding_worker = new DecodingWorker();
  // Setup shared memory.
  size = 16512;
  decoding_worker.seg = dsm_create(size, 0);
  shared = DecodingWorkerShared.of(dsm_segment_address(decoding_worker.seg));
  shared.initialized = false;
  shared.lsn_upto = InvalidXLogRecPtr;
  shared.done = false;
  SharedFileSetInit(shared.sfs, decoding_worker.seg);
  shared.last_exported = -1;
  SpinLockInit(refAt(shared, 76, "i32"));
  shared.dbid = MyDatabaseId;
  // This is the UserId set in cluster_rel(). Security context shouldn't be
  // needed for decoding worker.
  shared.roleid = GetUserId();
  shared.relid = relid;
  ConditionVariableInit(shared.cv);
  shared.backend_pid = MyProcPid;
  shared.backend_proc_number = MyProcNumber;
  // Transmit any relevant settings to the worker too.  These would override
  // any role- or database-level configuration with that from this session.
  shared.lock_timeout = LockTimeout;
  shared.transaction_timeout = TransactionTimeout;
  shared.temp_file_limit = temp_file_limit;
  mq = shm_mq_create(alignPtr(shared.error_queue, 32), REPACK_ERROR_QUEUE_SIZE);
  shm_mq_set_receiver(mq, MyProc);
  decoding_worker.error_mqh = shm_mq_attach(mq, decoding_worker.seg, null);
  const bgw = BackgroundWorker.alloc();
  memset(bgw, 0, BackgroundWorker.$size);
  pg_snprintf(bgw.bgw_name, BGW_MAXLEN, "REPACK decoding worker for relation \"%s\"", get_rel_name(relid));
  pg_snprintf(bgw.bgw_type, BGW_MAXLEN, "REPACK decoding worker");
  bgw.bgw_flags = BGWORKER_SHMEM_ACCESS | BGWORKER_BACKEND_DATABASE_CONNECTION;
  bgw.bgw_start_time = BgWorkerStart_RecoveryFinished;
  bgw.bgw_restart_time = BGW_NEVER_RESTART;
  pg_snprintf(bgw.bgw_library_name, MAXPGPATH, "postgres");
  pg_snprintf(bgw.bgw_function_name, BGW_MAXLEN, "RepackWorkerMain");
  bgw.bgw_main_arg = UInt32GetDatum(dsm_segment_handle(decoding_worker.seg));
  bgw.bgw_notify_pid = MyProcPid;
  if (!RegisterDynamicBackgroundWorker(bgw, decoding_worker.handle$)) {
    throw ereport(21, $c, 3873, 'start_repack_decoding_worker')(errcode(16581), errmsg("out of background worker slots"), errhint("You might need to increase \"%s\".", "max_worker_processes"));
  }
  // Now that the worker is registered, connect the error message queue to
  // it.
  shm_mq_set_handle(decoding_worker.error_mqh, decoding_worker.handle);
  // Make sure the worker has started before we wait for it to initialize
  // decoding below, so that the failure-to-start case does not hang
  // forever.
  wait_for_repack_decoding_worker();
  // The decoding setup must be done before the caller can have XID assigned
  // for any reason, otherwise the worker might end up in a deadlock,
  // waiting for the caller's transaction to end. Therefore wait here until
  // the worker indicates that it has the logical decoding initialized.
  ConditionVariablePrepareToSleep(shared.cv);
  for (;;) {
    let initialized: boolean = false;
    spinOn(shared.$m, shared.$o + 76);
    initialized = shared.initialized;
    spinOff(shared.$m, shared.$o + 76);
    if (initialized) {
      break;
    }
    ConditionVariableSleep(shared.cv, WAIT_EVENT_REPACK_WORKER_EXPORT);
  }
  ConditionVariableCancelSleep();
}

/**
 * Wait for the decoding worker to start up, and throw an error if it fails
 * to do so.
 *
 * This is similar to WaitForParallelWorkersToAttach(). The only reliable way
 * to tell a worker that failed to start (fork failure, or an exit before it
 * attached) from one that is merely slow is to check whether it became the
 * sender on the error message queue. If it stopped without attaching, nothing
 * was queued and we report the generic failure ourselves. If it attached, any
 * error it reported is in the queue and is thrown when we process pending
 * messages, either here or later while we wait for it to initialize decoding.
 */
export function wait_for_repack_decoding_worker(): void {
  for (;;) {
    let status: BgwHandleStatus = 0;
    let mq: shm_mq = null;
    let rc: number = 0;
    const pid = [0];
    // This will process any repack messages that are pending and it may
    // also throw an error propagated from a worker.
    CHECK_FOR_INTERRUPTS();
    // If error_mqh is NULL, the worker has exited cleanly
    if (decoding_worker.error_mqh === null) {
      break;
    }
    status = GetBackgroundWorkerPid(decoding_worker.handle, pid);
    if (status === BGWH_STARTED) {
      // Has the worker attached to the error message queue?
      mq = shm_mq_get_queue(decoding_worker.error_mqh);
      if (shm_mq_get_sender(mq) !== null) {
        break;
      }
    } else if (status === BGWH_STOPPED) {
      // If the worker stopped without attaching to the error message
      // queue, throw an error. Otherwise, assume it attached and
      // reported an error before exiting, so mark it attached and let
      // the next attempt to process pending messages, here or later
      // while the initial snapshot is set up, throw that error.
      mq = shm_mq_get_queue(decoding_worker.error_mqh);
      if (shm_mq_get_sender(mq) === null) {
        throw ereport(21, $c, 3965, 'wait_for_repack_decoding_worker')(errcode(325), errmsg("REPACK decoding worker failed to start"), errhint("More details may be available in the server log."));
      }
      break;
    }
    // Worker neither started or stopped yet, so wait.
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, -1, WAIT_EVENT_BGWORKER_STARTUP);
    if (rc & WL_LATCH_SET) {
      ResetLatch(MyLatch);
    }
  }
}

/**
 * Stop the decoding worker and cleanup the related resources.
 *
 * The worker stops on its own when it knows there is no more work to do, but
 * we need to stop it explicitly at least on ERROR in the launching backend.
 */
export function stop_repack_decoding_worker(): void {
  // Nothing to do if no worker was set up.
  if (decoding_worker === null) {
    return;
  }
  // Terminate the decoding worker, if one is running
  if (decoding_worker.handle !== null) {
    TerminateBackgroundWorker(decoding_worker.handle);
  }
  // The error queue should have already been nulled out during worker
  // shutdown, but if that didn't happen, do it now.
  if (decoding_worker.error_mqh !== null) {
    shm_mq_detach(decoding_worker.error_mqh);
    decoding_worker.error_mqh = null;
  }
  // Cancel any sleep on the condition variable before detaching the shared
  // memory segment, because the CV lives in that segment.  Otherwise later
  // cleanup would touch freed memory.
  ConditionVariableCancelSleep();
  // We can't finish the REPACK command until the worker has exited.  This
  // means, in particular, that we can't respond to interrupts at this
  // stage.
  if (decoding_worker.handle !== null) {
    let status: BgwHandleStatus = 0;
    set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
    status = WaitForBackgroundWorkerShutdown(decoding_worker.handle);
    set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
    if (status === BGWH_POSTMASTER_DIED) {
      throw ereport(22, $c, 4030, 'stop_repack_decoding_worker')(errcode(16908741), errmsg("postmaster exited during REPACK command"));
    }
  }
  // Detach from the shared memory segment only now that the worker is gone.
  // The worker attaches to the shared file set after it maps the segment,
  // so detaching any earlier can destroy the file set under a worker that
  // is still starting up.
  if (decoding_worker.seg !== null) {
    dsm_detach(decoding_worker.seg);
    decoding_worker.seg = null;
  }
  pfree(decoding_worker);
  decoding_worker = null;
}

/** stop_repack_decoding_worker, wrapped as a before_shmem_exit callback */
export function stop_repack_decoding_worker_cb(code: number, arg: Datum): void {
  stop_repack_decoding_worker();
}

/** Get the initial snapshot from the decoding worker. */
export function get_initial_snapshot(worker: DecodingWorker): SnapshotData {
  let shared: DecodingWorkerShared = null;
  let file: BufFile = null;
  const snap_size = [0];
  let snap_space: Ptr = null;
  let snapshot: SnapshotData = null;
  shared = DecodingWorkerShared.of(dsm_segment_address(worker.seg));
  // The worker needs to initialize the logical decoding, which usually
  // takes some time. Therefore it makes sense to prepare for the sleep
  // first.
  ConditionVariablePrepareToSleep(shared.cv);
  for (;;) {
    let last_exported: number = 0;
    spinOn(shared.$m, shared.$o + 76);
    last_exported = shared.last_exported;
    spinOff(shared.$m, shared.$o + 76);
    // Has the worker exported the file we are waiting for?
    if (last_exported === WORKER_FILE_SNAPSHOT) {
      break;
    }
    ConditionVariableSleep(shared.cv, WAIT_EVENT_REPACK_WORKER_EXPORT);
  }
  ConditionVariableCancelSleep();
  const fname = newBytes(1024);
  // Read the snapshot from a file.
  DecodingWorkerFileName(fname, shared.relid, WORKER_FILE_SNAPSHOT);
  file = BufFileOpenFileSet(shared.sfs, fname, O_RDONLY, false);
  BufFileReadExact(file, typed(snap_size, "un64"), 8);
  snap_space = palloc(snap_size[0]);
  BufFileReadExact(file, snap_space, snap_size[0]);
  BufFileClose(file);
  // Restore it.
  snapshot = RestoreSnapshot(snap_space);
  pfree(snap_space);
  return snapshot;
}

/**
 * Generate worker's file name into 'fname', which must be of size MAXPGPATH.
 * If relations of the same 'relid' happen to be processed at the same time,
 * they must be from different databases and therefore different backends must
 * be involved.
 */
export function DecodingWorkerFileName(fname: Ptr, relid: Oid, seq: number): void {
  // The PID is already present in the fileset name, so we needn't add it
  pg_snprintf(fname, MAXPGPATH, "%u-%u", relid, seq);
}

/**
 * Handle receipt of an interrupt indicating a repack worker message.
 *
 * Note: this is called within a signal handler!  All we can do is set
 * a flag that will cause the next CHECK_FOR_INTERRUPTS() to invoke
 * ProcessRepackMessages().
 */
export function HandleRepackMessageInterrupt(): void {
  set_InterruptPending(1);
  RepackMessagePending = 1;
  SetLatch(MyLatch);
}

/** Process any queued protocol messages received from the repack worker. */
let ProcessRepackMessages$hpm_context: MemoryContextData = null;

export function ProcessRepackMessages(): void {
  let oldcontext: MemoryContextData = null;
  out: {
    // Nothing to do if we haven't launched the worker yet or have already
    // terminated it. Stopping the worker detaches the error message queue
    // before clearing decoding_worker, so also bail out once error_mqh is
    // gone.
    if (decoding_worker === null || decoding_worker.error_mqh === null) {
      return;
    }
    // This is invoked from ProcessInterrupts(), and since some of the
    // functions it calls contain CHECK_FOR_INTERRUPTS(), there is a potential
    // for recursive calls if more signals are received while this runs.  It's
    // unclear that recursive entry would be safe, and it doesn't seem useful
    // even if it is safe, so let's block interrupts until done.
    set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
    // Moreover, CurrentMemoryContext might be pointing almost anywhere.  We
    // don't want to risk leaking data into long-lived contexts, so let's do
    // our work here in a private context that we can reset on each use.
    if (ProcessRepackMessages$hpm_context === null) {
      // first time through?
      ProcessRepackMessages$hpm_context = AllocSetContextCreateInternal(TopMemoryContext, $("ProcessRepackMessages"), 0, 8192, 8388608);
    } else {
      MemoryContextReset(ProcessRepackMessages$hpm_context);
    }
    oldcontext = MemoryContextSwitchTo(ProcessRepackMessages$hpm_context);
    // OK to process messages.  Reset the flag saying there are more to do.
    RepackMessagePending = 0;
    // Read messages from the worker, but stop if the error queue disappears,
    // which happens when a PqRepackMsg_Terminate is received; or as soon as
    // no more messages can be read without blocking.  Messages are
    // infrequent, so no point optimizing stringinfo allocation.
    while (decoding_worker.error_mqh !== null) {
      let res: shm_mq_result = 0;
      const nbytes = [0];
      const data = [null] as Arr<any>;
      res = shm_mq_receive(decoding_worker.error_mqh, nbytes, data, true);
      const msg = new StringInfoData();
      switch (res) {
        case SHM_MQ_SUCCESS:
          initStringInfo(msg);
          appendBinaryStringInfo(msg, data[0], nbytes[0] | 0);
          ProcessRepackMessage(msg);
          pfree(msg.data);
          break;
        case SHM_MQ_WOULD_BLOCK:
          // no more messages to process for now
          break out;
        case SHM_MQ_DETACHED:
          // Normal worker stop sends a Terminate message, causing
          // ProcessRepackMessage to set error_mqh to NULL, thus exiting
          // this loop; so this case should never happen.  If it does,
          // the worker terminated abnormally, so report that.
          throw ereport(21, $c, 4220, 'ProcessRepackMessages')(errcode(325), errmsg("lost connection to REPACK decoding worker"), errhint("More details may be available in the server log."));
      }
    }
  }
  MemoryContextSwitchTo(oldcontext);
  // Might as well clear the context on our way out
  MemoryContextReset(ProcessRepackMessages$hpm_context);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/** Process a single protocol message received from a repack worker. */
export function ProcessRepackMessage(msg: StringInfoData): void {
  let msgtype: number = 0;
  msgtype = toInt8(pq_getmsgbyte(msg));
  switch (msgtype) {
    case PqMsg_ErrorResponse:
    case PqMsg_NoticeResponse:
      {
        const edata = new ErrorData();
        // Parse ErrorResponse or NoticeResponse.
        pq_parse_errornotice(msg, edata);
        // Death of a worker isn't enough justification for suicide.
        edata.elevel = edata.elevel < 21 ? edata.elevel : 21;
        // Add a context line to show that this is a message
        // propagated from the worker.  Otherwise, it can sometimes be
        // confusing to understand what actually happened.
        if (edata.context) {
          edata.context = psprintf("%s\n%s", edata.context, "REPACK decoding worker");
        } else {
          edata.context = pstrdup($("REPACK decoding worker"));
        }
        // Rethrow error or print notice.
        ThrowErrorData(edata);
        break;
      }
    case PqRepackMsg_Terminate:
      // The worker has completed its work; stop watching its message
      // queue now for orderly shutdown.
      shm_mq_detach(decoding_worker.error_mqh);
      decoding_worker.error_mqh = null;
      break;
    default:
      throw elog(21, $c, 4287, 'ProcessRepackMessage')("unrecognized message type received from decoding worker: %c (message length %d bytes)", msgtype, msg.len);
  }
}
