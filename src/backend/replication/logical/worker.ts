// worker.c
//    PostgreSQL logical replication worker (apply)
//
// Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/worker.c
//
// NOTES
//   This file contains the worker which applies logical changes as they come
//   from remote logical replication stream.
//
//   The main worker (apply) is started by logical replication worker
//   launcher for every enabled subscription in a database. It uses
//   walsender protocol to communicate with publisher.
//
//   This module includes server facing code and shares libpqwalreceiver
//   module with walreceiver for providing the libpq specific functionality.
//
//
// STREAMED TRANSACTIONS
// Streamed transactions (large transactions exceeding a memory limit on the
// upstream) are applied using one of two approaches:
//
// 1) Write to temporary files and apply when the final commit arrives
//
// This approach is used when the user has set the subscription's streaming
// option as on.
//
// Unlike the regular (non-streamed) case, handling streamed transactions has
// to handle aborts of both the toplevel transaction and subtransactions. This
// is achieved by tracking offsets for subtransactions, which is then used
// to truncate the file with serialized changes.
//
// The files are placed in tmp file directory by default, and the filenames
// include both the XID of the toplevel transaction and OID of the
// subscription. This is necessary so that different workers processing a
// remote transaction with the same XID doesn't interfere.
//
// We use BufFiles instead of using normal temporary files because (a) the
// BufFile infrastructure supports temporary files that exceed the OS file size
// limit, (b) provides a way for automatic clean up on the error and (c) provides
// a way to survive these files across local transactions and allow to open and
// close at stream start and close. We decided to use FileSet
// infrastructure as without that it deletes the files on the closure of the
// file and if we decide to keep stream files open across the start/stop stream
// then it will consume a lot of memory (more than 8K for each BufFile and
// there could be multiple such BufFiles as the subscriber could receive
// multiple start/stop streams for different transactions before getting the
// commit). Moreover, if we don't use FileSet then we also need to invent
// a new way to pass filenames to BufFile APIs so that we are allowed to open
// the file we desired across multiple stream-open calls for the same
// transaction.
//
// 2) Parallel apply workers.
//
// This approach is used when the user has set the subscription's streaming
// option as parallel. See logical/applyparallelworker.c for information about
// this approach.
//
// TWO_PHASE TRANSACTIONS
// Two phase transactions are replayed at prepare and then committed or
// rolled back at commit prepared and rollback prepared respectively. It is
// possible to have a prepared transaction that arrives at the apply worker
// when the tablesync is busy doing the initial copy. In this case, the apply
// worker skips all the prepared operations [e.g. inserts] while the tablesync
// is still busy (see the condition of should_apply_changes_for_rel). The
// tablesync worker might not get such a prepared transaction because say it
// was prior to the initial consistent point but might have got some later
// commits. Now, the tablesync worker will exit without doing anything for the
// prepared transaction skipped by the apply worker as the sync location for it
// will be already ahead of the apply worker's current location. This would lead
// to an "empty prepare", because later when the apply worker does the commit
// prepare, there is nothing in it (the inserts were skipped earlier).
//
// To avoid this, and similar prepare confusions the subscription's two_phase
// commit is enabled only after the initial sync is over. The two_phase option
// has been implemented as a tri-state with values DISABLED, PENDING, and
// ENABLED.
//
// Even if the user specifies they want a subscription with two_phase = on,
// internally it will start with a tri-state of PENDING which only becomes
// ENABLED after all tablesync initializations are completed - i.e. when all
// tablesync workers have reached their READY state. In other words, the value
// PENDING is only a temporary state for subscription start-up.
//
// Until the two_phase is properly available (ENABLED) the subscription will
// behave as if two_phase = off. When the apply worker detects that all
// tablesyncs have become READY (while the tri-state was PENDING) it will
// restart the apply worker process. This happens in
// ProcessSyncingTablesForApply.
//
// When the (re-started) apply worker finds that all tablesyncs are READY for a
// two_phase tri-state of PENDING it start streaming messages with the
// two_phase option which in turn enables the decoding of two-phase commits at
// the publisher. Then, it updates the tri-state value from PENDING to ENABLED.
// Now, it is possible that during the time we have not enabled two_phase, the
// publisher (replication server) would have skipped some prepares but we
// ensure that such prepares are sent along with commit prepare, see
// ReorderBufferFinishPrepared.
//
// If the subscription has no tables then a two_phase tri-state PENDING is
// left unchanged. This lets the user still do an ALTER SUBSCRIPTION REFRESH
// PUBLICATION which might otherwise be disallowed (see below).
//
// If ever a user needs to be aware of the tri-state value, they can fetch it
// from the pg_subscription catalog (see column subtwophasestate).
//
// Finally, to avoid problems mentioned in previous paragraphs from any
// subsequent (not READY) tablesyncs (need to toggle two_phase option from 'on'
// to 'off' and then again back to 'on') there is a restriction for
// ALTER SUBSCRIPTION REFRESH PUBLICATION. This command is not permitted when
// the two_phase tri-state is ENABLED, except when copy_data = false.
//
// We can get prepare of the same GID more than once for the genuine cases
// where we have defined multiple subscriptions for publications on the same
// server and prepared transaction has operations on tables subscribed to those
// subscriptions. For such cases, if we use the GID sent by publisher one of
// the prepares will be successful and others will fail, in which case the
// server will send them again. Now, this can lead to a deadlock if user has
// set synchronous_standby_names for all the subscriptions on subscriber. To
// avoid such deadlocks, we generate a unique GID (consisting of the
// subscription oid and the xid of the prepared transaction) for each prepare
// transaction on the subscriber.
//
// FAILOVER
// The logical slot on the primary can be synced to the standby by specifying
// failover = true when creating the subscription. Enabling failover allows us
// to smoothly transition to the promoted standby, ensuring that we can
// subscribe to the new primary without losing any data.
//
// RETAIN DEAD TUPLES
// Each apply worker that enabled retain_dead_tuples option maintains a
// non-removable transaction ID (oldest_nonremovable_xid) in shared memory to
// prevent dead rows from being removed prematurely when the apply worker still
// needs them to detect update_deleted conflicts. Additionally, this helps to
// retain the required commit_ts module information, which further helps to
// detect update_origin_differs and delete_origin_differs conflicts reliably, as
// otherwise, vacuum freeze could remove the required information.
//
// The logical replication launcher manages an internal replication slot named
// "pg_conflict_detection". It asynchronously aggregates the non-removable
// transaction ID from all apply workers to determine the appropriate xmin for
// the slot, thereby retaining necessary tuples.
//
// The non-removable transaction ID in the apply worker is advanced to the
// oldest running transaction ID once all concurrent transactions on the
// publisher have been applied and flushed locally. The process involves:
//
// - RDT_GET_CANDIDATE_XID:
//   Call GetOldestActiveTransactionId() to take oldestRunningXid as the
//   candidate xid.
//
// - RDT_REQUEST_PUBLISHER_STATUS:
//   Send a message to the walsender requesting the publisher status, which
//   includes the latest WAL insert position and information about
//   transactions that are in the commit phase.
//
// - RDT_WAIT_FOR_PUBLISHER_STATUS:
//   Wait for the status from the walsender. After receiving the first status,
//   do not proceed if there are concurrent remote transactions that are still
//   in the commit phase. These transactions might have been assigned an
//   earlier commit timestamp but have not yet written the commit WAL record.
//   Continue to request the publisher status (RDT_REQUEST_PUBLISHER_STATUS)
//   until all these transactions have completed.
//
// - RDT_WAIT_FOR_LOCAL_FLUSH:
//   Advance the non-removable transaction ID if the current flush location has
//   reached or surpassed the last received WAL position.
//
// - RDT_STOP_CONFLICT_INFO_RETENTION:
//   This phase is required only when max_retention_duration is defined. We
//   enter this phase if the wait time in either the
//   RDT_WAIT_FOR_PUBLISHER_STATUS or RDT_WAIT_FOR_LOCAL_FLUSH phase exceeds
//   configured max_retention_duration. In this phase,
//   pg_subscription.subretentionactive is updated to false within a new
//   transaction, and oldest_nonremovable_xid is set to InvalidTransactionId.
//
// - RDT_RESUME_CONFLICT_INFO_RETENTION:
//   This phase is required only when max_retention_duration is defined. We
//   enter this phase if the retention was previously stopped, and the time
//   required to advance the non-removable transaction ID in the
//   RDT_WAIT_FOR_LOCAL_FLUSH phase has decreased to within acceptable limits
//   (or if max_retention_duration is set to 0). During this phase,
//   pg_subscription.subretentionactive is updated to true within a new
//   transaction, and the worker will be restarted.
//
// The overall state progression is: GET_CANDIDATE_XID ->
// REQUEST_PUBLISHER_STATUS -> WAIT_FOR_PUBLISHER_STATUS -> (loop to
// REQUEST_PUBLISHER_STATUS till concurrent remote transactions end) ->
// WAIT_FOR_LOCAL_FLUSH -> loop back to GET_CANDIDATE_XID.
//
// Retaining the dead tuples for this period is sufficient for ensuring
// eventual consistency using last-update-wins strategy, as dead tuples are
// useful for detecting conflicts only during the application of concurrent
// transactions from remote nodes. After applying and flushing all remote
// transactions that occurred concurrently with the tuple DELETE, any
// subsequent UPDATE from a remote node should have a later timestamp. In such
// cases, it is acceptable to detect an update_missing scenario and convert the
// UPDATE to an INSERT when applying it. But, for concurrent remote
// transactions with earlier timestamps than the DELETE, detecting
// update_deleted is necessary, as the UPDATEs in remote transactions should be
// ignored if their timestamp is earlier than that of the dead tuples.
//
// Note that advancing the non-removable transaction ID is not supported if the
// publisher is also a physical standby. This is because the logical walsender
// on the standby can only get the WAL replay position but there may be more
// WALs that are being replicated from the primary and those WALs could have
// earlier commit timestamp.
//
// Similarly, when the publisher has subscribed to another publisher,
// information necessary for conflict detection cannot be retained for
// changes from origins other than the publisher. This is because publisher
// lacks the information on concurrent transactions of other publishers to
// which it subscribes. As the information on concurrent transactions is
// unavailable beyond subscriber's immediate publishers, the non-removable
// transaction ID might be advanced prematurely before changes from other
// origins have been fully applied.
//
// XXX Retaining information for changes from other origins might be possible
// by requesting the subscription on that origin to enable retain_dead_tuples
// and fetching the conflict detection slot.xmin along with the publisher's
// status. In the RDT_WAIT_FOR_PUBLISHER_STATUS phase, the apply worker could
// wait for the remote slot's xmin to reach the oldest active transaction ID,
// ensuring that all transactions from other origins have been applied on the
// publisher, thereby getting the latest WAL position that includes all
// concurrent changes. However, this approach may impact performance, so it
// might not worth the effort.
//
// XXX It seems feasible to get the latest commit's WAL location from the
// publisher and wait till that is applied. However, we can't do that
// because commit timestamps can regress as a commit with a later LSN is not
// guaranteed to have a later timestamp than those with earlier LSNs. Having
// said that, even if that is possible, it won't improve performance much as
// the apply always lag and moves slowly as compared with the transactions
// on the publisher.
import { heap_freetuple, heap_modify_tuple } from '../../access/common/heaptuple.ts';
import { convert_tuples_by_name, execute_attr_map_slot } from '../../access/common/tupconvert.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { table_slot_create } from '../../access/table/tableam.ts';
import { track_commit_timestamp } from '../../access/transam/commit_ts.ts';
import { FinishPreparedTransaction, LookupGXact, TwoPhaseTransactionGid } from '../../access/transam/twophase.ts';
import { AbortOutOfAnyTransaction, BeginTransactionBlock, CommandCounterIncrement, CommitTransactionCommand, EndTransactionBlock, GetCurrentCommandId, IsTransactionBlock, IsTransactionOrTransactionBlock, IsTransactionState, PrepareTransactionBlock, SetCurrentStatementStartTimestamp, StartTransactionCommand } from '../../access/transam/xact.ts';
import { GetFlushRecPtr, XactLastCommitEnd, wal_level } from '../../access/transam/xlog.ts';
import { aclcheck_error, pg_class_aclcheck } from '../../catalog/aclchk.ts';
import { IsCatalogRelation } from '../../catalog/catalog.ts';
import { CatalogTupleUpdate } from '../../catalog/indexing.ts';
import { get_relkind_objtype } from '../../catalog/objectaddress.ts';
import { find_all_inheritors } from '../../catalog/pg_inherits.ts';
import { DisableSubscription, GetSubscription, SubscriptionConninfo, UpdateDeadTupleRetentionStatus } from '../../catalog/pg_subscription.ts';
import { CheckPubDeadTupleRetention, CheckSubDeadTupleRetention } from '../../commands/subscriptioncmds.ts';
import { ExecuteTruncateGuts } from '../../commands/tablecmds.ts';
import { AfterTriggerBeginQuery, AfterTriggerEndQuery } from '../../commands/trigger.ts';
import { ExecInitExpr } from '../../executor/execExpr.ts';
import { ExecCloseIndices, ExecOpenIndices } from '../../executor/execIndexing.ts';
import { EvalPlanQualEnd, EvalPlanQualInit, ExecCloseTrigTargetRelations, ExecPartitionCheck, InitResultRelInfo } from '../../executor/execMain.ts';
import { ExecCleanupTupleRouting, ExecFindPartition, ExecSetupPartitionTupleRouting } from '../../executor/execPartition.ts';
import { CheckSubscriptionTargetRel, ExecSimpleRelationDelete, ExecSimpleRelationInsert, ExecSimpleRelationUpdate, RelationFindDeletedTupleInfoByIndex, RelationFindDeletedTupleInfoSeq, RelationFindReplTupleByIndex, RelationFindReplTupleSeq } from '../../executor/execReplication.ts';
import { ExecInitExtraTupleSlot, ExecResetTupleTable, ExecStoreVirtualTuple, TTSOpsVirtual } from '../../executor/execTuples.ts';
import { CreateExecutorState, ExecGetRootToChildMap, ExecInitRangeTable, FreeExecutorState, MakePerTupleExprContext } from '../../executor/execUtils.ts';
import { pq_getmsgbyte, pq_getmsgint, pq_getmsgint64 } from '../../libpq/pqformat.ts';
import { bms_add_member, bms_make_singleton } from '../../nodes/bitmapset.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lappend_oid, list_append_unique_oid, list_make1_impl, list_member_oid } from '../../nodes/list.ts';
import { expression_planner } from '../../optimizer/plan/planner.ts';
import { addRTEPermissionInfo } from '../../parser/parse_relation.ts';
import { BackgroundWorkerInitializeConnectionByOid, BackgroundWorkerUnblockSignals } from '../../postmaster/bgworker.ts';
import { ConfigReloadPending, SignalHandlerForConfigReload, set_ConfigReloadPending } from '../../postmaster/interrupt.ts';
import { WalWriterDelay } from '../../postmaster/walwriter.ts';
import { MyParallelShared, pa_allocate_worker, pa_decr_and_wait_stream_block, pa_find_worker, pa_lock_stream, pa_lock_transaction, pa_reset_subtrans, pa_send_data, pa_set_fileset_state, pa_set_stream_apply_worker, pa_set_xact_state, pa_start_subtrans, pa_stream_abort, pa_switch_to_partial_serialize, pa_unlock_stream, pa_unlock_transaction, pa_xact_finish } from './applyparallelworker.ts';
import { GetTupleTransactionInfo, InitConflictIndexes, ReportApplyConflict } from './conflict.ts';
import { ApplyLauncherForgetWorkerStartTime, ApplyLauncherWakeup, MyLogicalRepWorker, logicalrep_worker_attach, logicalrep_worker_find, logicalrep_worker_wakeup, logicalrep_worker_wakeup_ptr, logicalrep_workers_find } from './launcher.ts';
import { XLogLogicalInfo } from './logicalctl.ts';
import { replorigin_by_name, replorigin_create, replorigin_session_get_progress, replorigin_session_setup, replorigin_xact_clear, replorigin_xact_state } from './origin.ts';
import { logicalrep_message_type, logicalrep_read_begin, logicalrep_read_begin_prepare, logicalrep_read_commit, logicalrep_read_commit_prepared, logicalrep_read_delete, logicalrep_read_insert, logicalrep_read_prepare, logicalrep_read_rel, logicalrep_read_rollback_prepared, logicalrep_read_stream_abort, logicalrep_read_stream_commit, logicalrep_read_stream_prepare, logicalrep_read_stream_start, logicalrep_read_truncate, logicalrep_read_typ, logicalrep_read_update } from './proto.ts';
import { logicalrep_partition_open, logicalrep_partmap_reset_relmap, logicalrep_rel_close, logicalrep_rel_open, logicalrep_relmap_update } from './relation.ts';
import { InvalidateSyncingRelStates, ProcessSyncingRelations } from './syncutils.ts';
import { AllTablesyncsReady, HasSubscriptionTablesCached, UpdateTwoPhaseState } from './tablesync.ts';
import { WalReceiverFunctions, wal_receiver_status_interval, wal_receiver_timeout } from '../walreceiver.ts';
import { build_column_default } from '../../rewrite/rewriteHandler.ts';
import { BufFileClose, BufFileCreateFileSet, BufFileDeleteFileSet, BufFileOpenFileSet, BufFileReadExact, BufFileReadMaybeEOF, BufFileSeek, BufFileTell, BufFileTruncateFileSet, BufFileWrite } from '../../storage/file/buffile.ts';
import { FileSetInit } from '../../storage/file/fileset.ts';
import { before_shmem_exit, proc_exit } from '../../storage/ipc/ipc.ts';
import { ResetLatch, WaitLatchOrSocket } from '../../storage/ipc/latch.ts';
import { GetOldestActiveTransactionId } from '../../storage/ipc/procarray.ts';
import { LockSharedObject } from '../../storage/lmgr/lmgr.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { pgstat_report_activity } from '../../utils/activity/backend_status.ts';
import { pgstat_report_stat } from '../../utils/activity/pgstat.ts';
import { pgstat_report_subscription_error } from '../../utils/activity/pgstat_subscription.ts';
import { GetCurrentTimestamp, TimestampDifferenceExceeds, TimestampDifferenceMilliseconds } from '../../utils/adt/timestamp.ts';
import { AcceptInvalidationMessages, CacheRegisterSyscacheCallback } from '../../utils/cache/inval.ts';
import { getTypeBinaryInputInfo, getTypeInputInfo, get_namespace_name, get_rel_name } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheCopy } from '../../utils/cache/syscache.ts';
import { EmitErrorReport, FlushErrorState, errcode, errcontext_msg, errdetail, errdetail_internal, errmsg, errmsg_internal, errmsg_plural, error_context_stack, set_error_context_stack } from '../../utils/error/elog.ts';
import { load_file } from '../../utils/fmgr/dfmgr.ts';
import { OidInputFunctionCall, OidReceiveFunctionCall } from '../../utils/fmgr/fmgr.ts';
import { InterruptHoldoffCount, MyLatch, set_InterruptHoldoffCount } from '../../utils/init/globals.ts';
import { GetUserId, GetUserNameFromId } from '../../utils/init/miscinit.ts';
import { RestoreUserContext, SwitchToUntrustedUser } from '../../utils/init/usercontext.ts';
import { SetConfigOption, parse_int } from '../../utils/misc/guc.ts';
import { ProcessConfigFile } from '../../utils/misc/guc-file.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { check_enable_rls } from '../../utils/misc/rls.ts';
import { MemoryContextDelete, MemoryContextReset, MemoryContextSetParent, MemoryContextStrdup, TopMemoryContext, TopTransactionContext, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner, TopTransactionResourceOwner, set_CurrentResourceOwner } from '../../utils/resowner/resowner.ts';
import { GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot } from '../../utils/time/snapmgr.ts';
import { makeStringInfo, resetStringInfo } from '../../../common/stringinfo.ts';
import { GETSTRUCT, HeapTupleHeaderGetXmin } from '../../../include/access/htup_details.inline.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { FullTransactionId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { FullTransactionIdFromEpochAndXid, FullTransactionIdFromU64, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { RELKIND_PARTITIONED_TABLE } from '../../../include/catalog/pg_class_d.ts';
import { FormData_pg_subscription } from '../../../include/catalog/pg_subscription.ts';
import { Anum_pg_subscription_subskiplsn, LOGICALREP_STREAM_OFF, LOGICALREP_STREAM_PARALLEL, LOGICALREP_TWOPHASE_STATE_ENABLED, LOGICALREP_TWOPHASE_STATE_PENDING, SubscriptionRelationId } from '../../../include/catalog/pg_subscription_d.ts';
import { SUBREL_STATE_READY, SUBREL_STATE_SYNCDONE, SUBREL_STATE_UNKNOWN } from '../../../include/catalog/pg_subscription_rel_d.ts';
import { AUTHOID, FOREIGNDATAWRAPPEROID, FOREIGNSERVEROID, INDEXRELID, SUBSCRIPTIONOID, SUBSCRIPTIONRELMAP, USERMAPPINGOID } from '../../../include/catalog/syscache_ids.ts';
import { ExecEvalExpr } from '../../../include/executor/executor.inline.ts';
import { ExecClearTuple, ExecCopySlot, slot_getallattrs } from '../../../include/executor/tuptable.inline.ts';
import { dlist_head, dlist_mutable_iter, dlist_node } from '../../../include/lib/ilist.ts';
import { dlist_delete, dlist_is_empty, dlist_push_tail, dlist_tail_node } from '../../../include/lib/ilist.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { initReadOnlyStringInfo } from '../../../include/lib/stringinfo.inline.ts';
import { pq_sendbyte, pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { PqReplMsg_Keepalive, PqReplMsg_PrimaryStatusRequest, PqReplMsg_PrimaryStatusUpdate, PqReplMsg_StandbyStatusUpdate, PqReplMsg_WALData } from '../../../include/libpq/protocol.ts';
import { EPQState, ModifyTableState, ResultRelInfo } from '../../../include/nodes/execnodes.ts';
import { LockTupleExclusive } from '../../../include/nodes/lockoptions.ts';
import { CMD_DELETE, CMD_INSERT, CMD_UPDATE, T_List, T_ModifyTableState, T_RangeTblEntry, T_ResultRelInfo } from '../../../include/nodes/nodes.ts';
import { ACL_DELETE, ACL_INSERT, ACL_SELECT, ACL_TRUNCATE, ACL_UPDATE, DROP_RESTRICT, RTE_RELATION, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_make_ptr_cell, list_nth } from '../../../include/nodes/pg_list.inline.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { PGINVALID_SOCKET } from '../../../include/port.ts';
import { pg_ceil_log2_32 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { CT_DELETE_MISSING, CT_DELETE_ORIGIN_DIFFERS, CT_UPDATE_DELETED, CT_UPDATE_MISSING, CT_UPDATE_ORIGIN_DIFFERS, ConflictTupleInfo } from '../../../include/replication/conflict.ts';
import { LOGICALREP_COLUMN_BINARY, LOGICALREP_COLUMN_TEXT, LOGICALREP_COLUMN_UNCHANGED, LOGICALREP_PROTO_STREAM_PARALLEL_VERSION_NUM, LOGICALREP_PROTO_STREAM_VERSION_NUM, LOGICALREP_PROTO_TWOPHASE_VERSION_NUM, LOGICALREP_PROTO_VERSION_NUM, LOGICAL_REP_MSG_BEGIN, LOGICAL_REP_MSG_BEGIN_PREPARE, LOGICAL_REP_MSG_COMMIT, LOGICAL_REP_MSG_COMMIT_PREPARED, LOGICAL_REP_MSG_DELETE, LOGICAL_REP_MSG_INSERT, LOGICAL_REP_MSG_MESSAGE, LOGICAL_REP_MSG_ORIGIN, LOGICAL_REP_MSG_PREPARE, LOGICAL_REP_MSG_RELATION, LOGICAL_REP_MSG_ROLLBACK_PREPARED, LOGICAL_REP_MSG_STREAM_ABORT, LOGICAL_REP_MSG_STREAM_COMMIT, LOGICAL_REP_MSG_STREAM_PREPARE, LOGICAL_REP_MSG_STREAM_START, LOGICAL_REP_MSG_STREAM_STOP, LOGICAL_REP_MSG_TRUNCATE, LOGICAL_REP_MSG_TYPE, LOGICAL_REP_MSG_UPDATE, LogicalRepBeginData, LogicalRepCommitData, LogicalRepCommitPreparedTxnData, LogicalRepPreparedTxnData, LogicalRepRollbackPreparedTxnData, LogicalRepStreamAbortData, LogicalRepTupleData, LogicalRepTyp } from '../../../include/replication/logicalproto.ts';
import { WalRcvStreamOptions } from '../../../include/replication/walreceiver.ts';
import { FS_SERIALIZE_DONE, LogicalRepWorker, PARALLEL_TRANS_FINISHED, PARALLEL_TRANS_STARTED, WORKERTYPE_APPLY, WORKERTYPE_PARALLEL_APPLY, WORKERTYPE_SEQUENCESYNC, WORKERTYPE_TABLESYNC, WORKERTYPE_UNKNOWN } from '../../../include/replication/worker_internal.ts';
import { am_leader_apply_worker, am_parallel_apply_worker, am_sequencesync_worker, am_tablesync_worker } from '../../../include/replication/worker_internal.inline.ts';
import { FileSet } from '../../../include/storage/fileset.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { LWLockPadded, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_SOCKET_READABLE, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { O_RDONLY, O_RDWR, SEEK_END, SIGHUP } from '../../../include/system.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { STATE_IDLE, STATE_IDLEINTRANSACTION, STATE_RUNNING } from '../../../include/utils/backend_status.ts';
import { ErrorContextCallback, LOG, WARNING } from '../../../include/utils/elog.ts';
import { PGC_BACKEND, PGC_SIGHUP, PGC_SUSET, PGC_S_OVERRIDE, PGC_S_SESSION } from '../../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { LSNGetDatum } from '../../../include/utils/pg_lsn.inline.ts';
import { RLS_ENABLED } from '../../../include/utils/rls.ts';
import { UserContext } from '../../../include/utils/usercontext.ts';
import { WAIT_EVENT_LOGICAL_APPLY_MAIN } from '../../../include/utils/wait_event_types.ts';
import { pg_atomic_add_fetch_u32 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocator, asView, assignAs, byteBox, cloneAs, containerOf, copyAs, elemAt, fieldBox, fill, fillAs, makeNode, memset, newArray, newBytes, numbers, owned, reallocOf, refAt, reserve, reserved, samePtr, scalarBox, setPlain, shr64, struct, subArr, toInt8, typed } from '../../../runtime/c.ts';
import { DatumGetInt32, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree, repalloc } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, pqsignal_be, spinOff, spinOn } from '../../../runtime/process.ts';
import { testing } from '../../../runtime/testing.ts';
import type { PartitionTupleRouting } from '../../executor/execPartition.ts';
import type { WalReceiverConn } from '../libpqwalreceiver/libpqwalreceiver.ts';
import type { BufFile } from '../../storage/file/buffile.ts';
import type { AttrMap } from '../../../include/access/attmap.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleConversionMap } from '../../../include/access/tupconvert.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { ReplOriginId, TimeLineID, XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { Subscription } from '../../../include/catalog/pg_subscription.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { CmdType } from '../../../include/nodes/nodes.ts';
import type { AclMode, RTEPermissionInfo } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Expr } from '../../../include/nodes/primnodes.ts';
import type { pgsocket } from '../../../include/port.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ConflictType } from '../../../include/replication/conflict.ts';
import type { LogicalRepMsgType, LogicalRepRelId, LogicalRepRelation } from '../../../include/replication/logicalproto.ts';
import type { LogicalRepRelMapEntry } from '../../../include/replication/logicalrelation.ts';
import type { ParallelApplyWorkerInfo } from '../../../include/replication/worker_internal.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { AclResult } from '../../../include/utils/acl.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

export const NAPTIME_PER_CYCLE = 1000;
export const MAX_XID_ADVANCE_INTERVAL = 180000;
export const MIN_XID_ADVANCE_INTERVAL = 100;

/**
 * The action to be taken for the changes in the transaction.
 *
 * TRANS_LEADER_APPLY:
 * This action means that we are in the leader apply worker or table sync
 * worker. The changes of the transaction are either directly applied or
 * are read from temporary files (for streaming transactions) and then
 * applied by the worker.
 *
 * TRANS_LEADER_SERIALIZE:
 * This action means that we are in the leader apply worker or table sync
 * worker. Changes are written to temporary files and then applied when the
 * final commit arrives.
 *
 * TRANS_LEADER_SEND_TO_PARALLEL:
 * This action means that we are in the leader apply worker and need to send
 * the changes to the parallel apply worker.
 *
 * TRANS_LEADER_PARTIAL_SERIALIZE:
 * This action means that we are in the leader apply worker and have sent some
 * changes directly to the parallel apply worker and the remaining changes are
 * serialized to a file, due to timeout while sending data. The parallel apply
 * worker will apply these serialized changes when the final commit arrives.
 *
 * We can't use TRANS_LEADER_SERIALIZE for this case because, in addition to
 * serializing changes, the leader worker also needs to serialize the
 * STREAM_XXX message to a file, and wait for the parallel apply worker to
 * finish the transaction when processing the transaction finish command. So
 * this new action was introduced to keep the code and logic clear.
 *
 * TRANS_PARALLEL_APPLY:
 * This action means that we are in the parallel apply worker and changes of
 * the transaction are applied directly by the worker.
 */

export const TRANS_LEADER_APPLY: number = 0;
export const TRANS_LEADER_SERIALIZE: number = 1;
export const TRANS_LEADER_SEND_TO_PARALLEL: number = 2;
export const TRANS_LEADER_PARTIAL_SERIALIZE: number = 3;
export const TRANS_PARALLEL_APPLY: number = 4;

/**
 * The phases involved in advancing the non-removable transaction ID.
 *
 * See comments atop worker.c for details of the transition between these
 * phases.
 */

export const RDT_GET_CANDIDATE_XID: number = 0;
export const RDT_REQUEST_PUBLISHER_STATUS: number = 1;
export const RDT_WAIT_FOR_PUBLISHER_STATUS: number = 2;
export const RDT_WAIT_FOR_LOCAL_FLUSH: number = 3;
export const RDT_STOP_CONFLICT_INFO_RETENTION: number = 4;
export const RDT_RESUME_CONFLICT_INFO_RETENTION: number = 5;

export type TransApplyAction = number;

export type RetainDeadTuplesPhase = number;

export class FlushPosition extends Struct {
  node: dlist_node = owned(new dlist_node(), this);
  local_end: XLogRecPtr = 0;
  remote_end: XLogRecPtr = 0;
  $copy(s: any): void { this.node.$set(s.node); this.local_end = s.local_end; this.remote_end = s.remote_end; }
  $clear(): void { this.node.$zero(); this.local_end = 0; this.remote_end = 0; }
  static at(p: FlushPosition, i: number): FlushPosition { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["node", 0, "obj", 0, () => dlist_node], ["local_end", 16, "un64", 0], ["remote_end", 24, "un64", 0]];
}

export class ApplyExecutionData extends Struct {
  /** executor state, used to track resources */
  estate: EState = null;
  /** replication target rel */
  targetRel: LogicalRepRelMapEntry = null;
  /** ResultRelInfo for same */
  targetRelInfo: ResultRelInfo = null;
  /** dummy ModifyTable state */
  mtstate: ModifyTableState = null;
  /** partition routing info */
  proute: PartitionTupleRouting = null;
  $copy(s: any): void { this.estate = s.estate; this.targetRel = s.targetRel; this.targetRelInfo = s.targetRelInfo; this.mtstate = s.mtstate; this.proute = s.proute; }
  $clear(): void { this.estate = null; this.targetRel = null; this.targetRelInfo = null; this.mtstate = null; this.proute = null; }
  static at(p: ApplyExecutionData, i: number): ApplyExecutionData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["estate", 0, "ptr", 0], ["targetRel", 8, "ptr", 0], ["targetRelInfo", 16, "ptr", 0], ["mtstate", 24, "ptr", 0], ["proute", 32, "ptr", 0]];
}

/** Struct for saving and restoring apply errcontext information */
export class ApplyErrorCallbackArg extends Struct {
  /** 0 if invalid */
  command: LogicalRepMsgType = 0;
  rel: LogicalRepRelMapEntry = null;
  /** -1 if invalid */
  remote_attnum: number = 0;
  remote_xid: TransactionId = 0;
  finish_lsn: XLogRecPtr = 0;
  origin_name: Ptr = null;
  $copy(s: any): void { this.command = s.command; this.rel = s.rel; this.remote_attnum = s.remote_attnum; this.remote_xid = s.remote_xid; this.finish_lsn = s.finish_lsn; this.origin_name = s.origin_name; }
  $clear(): void { this.command = 0; this.rel = null; this.remote_attnum = 0; this.remote_xid = 0; this.finish_lsn = 0; this.origin_name = null; }
  static at(p: ApplyErrorCallbackArg, i: number): ApplyErrorCallbackArg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["command", 0, "e32", 0], ["rel", 8, "ptr", 0], ["remote_attnum", 16, "i32", 0], ["remote_xid", 20, "u32", 0], ["finish_lsn", 24, "un64", 0], ["origin_name", 32, "ptr", 0]];
}

/**
 * Critical information for managing phase transitions within the
 * RetainDeadTuplesPhase.
 */
export class RetainDeadTuplesData extends Struct {
  /** current phase */
  phase: number = 0;
  /** WAL insert position on the publisher */
  remote_lsn: XLogRecPtr = 0;
  remote_oldestxid: FullTransactionId = FullTransactionId.alloc();
  remote_nextxid: FullTransactionId = FullTransactionId.alloc();
  /** when the publisher responds with status */
  reply_time: TimestampTz = 0n;
  remote_wait_for: FullTransactionId = FullTransactionId.alloc();
  candidate_xid: TransactionId = 0;
  flushpos_update_time: TimestampTz = 0n;
  table_sync_wait_time: number = 0;
  /** when the last message was received */
  last_recv_time: TimestampTz = 0n;
  /** when the candidate_xid is decided */
  candidate_xid_time: TimestampTz = 0n;
  xid_advance_interval: number = 0;
  $copy(s: any): void { this.phase = s.phase; this.remote_lsn = s.remote_lsn; this.remote_oldestxid.$set(s.remote_oldestxid); this.remote_nextxid.$set(s.remote_nextxid); this.reply_time = s.reply_time; this.remote_wait_for.$set(s.remote_wait_for); this.candidate_xid = s.candidate_xid; this.flushpos_update_time = s.flushpos_update_time; this.table_sync_wait_time = s.table_sync_wait_time; this.last_recv_time = s.last_recv_time; this.candidate_xid_time = s.candidate_xid_time; this.xid_advance_interval = s.xid_advance_interval; }
  $clear(): void { this.phase = 0; this.remote_lsn = 0; memset(this.remote_oldestxid, 0, FullTransactionId.$size); memset(this.remote_nextxid, 0, FullTransactionId.$size); this.reply_time = 0n; memset(this.remote_wait_for, 0, FullTransactionId.$size); this.candidate_xid = 0; this.flushpos_update_time = 0n; this.table_sync_wait_time = 0; this.last_recv_time = 0n; this.candidate_xid_time = 0n; this.xid_advance_interval = 0; }
  static at(p: RetainDeadTuplesData, i: number): RetainDeadTuplesData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["phase", 0, "e32", 0], ["remote_lsn", 8, "un64", 0], ["remote_oldestxid", 16, "mem", 0, () => FullTransactionId], ["remote_nextxid", 24, "mem", 0, () => FullTransactionId], ["reply_time", 32, "i64", 0], ["remote_wait_for", 40, "mem", 0, () => FullTransactionId], ["candidate_xid", 48, "u32", 0], ["flushpos_update_time", 56, "i64", 0], ["table_sync_wait_time", 64, "n64", 0], ["last_recv_time", 72, "i64", 0], ["candidate_xid_time", 80, "i64", 0], ["xid_advance_interval", 88, "i32", 0]];
}

export class SubXactInfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** XID of the subxact */
  get xid(): TransactionId { return this.$m.getU32(this.$o); }
  set xid(v: TransactionId) { this.$m.setU32(this.$o, v); }
  /** file number in the buffile */
  get fileno(): number { return this.$m.getI32(this.$o + 4); }
  set fileno(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** offset in the file */
  get offset(): number { return this.$m.getN64(this.$o + 8); }
  set offset(v: number) { this.$m.setN64(this.$o + 8, v); }
  static of(p: any): SubXactInfo { return p === null || p.constructor === SubXactInfo ? p : p.$m !== undefined ? new SubXactInfo(p.$m, p.$o) : asView(SubXactInfo, p); }
  static at(p: Ptr, i: number): SubXactInfo { return new SubXactInfo(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): SubXactInfo { return new SubXactInfo(p.$m, p.$o + n); }
  static alloc(n: number = 16): SubXactInfo { const o = reserve(n); return new SubXactInfo(reserved, o); }
  static palloc(n: number = 16): SubXactInfo { const o = allocator.take(allocator.current(), n); return new SubXactInfo(reserved, o); }
  static $size = 16;
}

/** Sub-transaction data for the current streaming transaction */
export class ApplySubXactData extends Struct {
  /** number of sub-transactions */
  nsubxacts$v: number = 0;
  nsubxacts$p: Arr<number> = null;
  get nsubxacts(): number { const p = this.nsubxacts$p; return p === null ? this.nsubxacts$v : p[0]; }
  set nsubxacts(v: number) { const p = this.nsubxacts$p; if (p === null) this.nsubxacts$v = v; else p[0] = v; }
  get nsubxacts$(): Arr<number> { return (this.nsubxacts$p ??= fieldBox(this.nsubxacts$v, "u32")); }
  /** current capacity of subxacts */
  nsubxacts_max: number = 0;
  /** xid of the last sub-transaction */
  subxact_last: TransactionId = 0;
  /** sub-xact offset in changes file */
  subxacts: SubXactInfo = null;
  $copy(s: any): void { this.nsubxacts = s.nsubxacts; this.nsubxacts_max = s.nsubxacts_max; this.subxact_last = s.subxact_last; this.subxacts = s.subxacts; }
  $clear(): void { this.nsubxacts = 0; this.nsubxacts_max = 0; this.subxact_last = 0; this.subxacts = null; }
  static at(p: ApplySubXactData, i: number): ApplySubXactData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["nsubxacts", 0, "u32", 0], ["nsubxacts_max", 4, "u32", 0], ["subxact_last", 8, "u32", 0], ["subxacts", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'worker.c';

// max sleep time between cycles (1s)
export const lsn_mapping: dlist_head = new dlist_head();
fill(lsn_mapping, { prev: lsn_mapping, next: lsn_mapping });

// executor state, used to track resources
// replication target rel
// ResultRelInfo for same
// These fields are used when the target relation is partitioned:
// dummy ModifyTable state
// partition routing info
// Struct for saving and restoring apply errcontext information
// 0 if invalid
// Remote node information
// -1 if invalid
// The action to be taken for the changes in the transaction.
//
// TRANS_LEADER_APPLY:
// This action means that we are in the leader apply worker or table sync
// worker. The changes of the transaction are either directly applied or
// are read from temporary files (for streaming transactions) and then
// applied by the worker.
//
// TRANS_LEADER_SERIALIZE:
// This action means that we are in the leader apply worker or table sync
// worker. Changes are written to temporary files and then applied when the
// final commit arrives.
//
// TRANS_LEADER_SEND_TO_PARALLEL:
// This action means that we are in the leader apply worker and need to send
// the changes to the parallel apply worker.
//
// TRANS_LEADER_PARTIAL_SERIALIZE:
// This action means that we are in the leader apply worker and have sent some
// changes directly to the parallel apply worker and the remaining changes are
// serialized to a file, due to timeout while sending data. The parallel apply
// worker will apply these serialized changes when the final commit arrives.
//
// We can't use TRANS_LEADER_SERIALIZE for this case because, in addition to
// serializing changes, the leader worker also needs to serialize the
// STREAM_XXX message to a file, and wait for the parallel apply worker to
// finish the transaction when processing the transaction finish command. So
// this new action was introduced to keep the code and logic clear.
//
// TRANS_PARALLEL_APPLY:
// This action means that we are in the parallel apply worker and changes of
// the transaction are applied directly by the worker.
// The action for non-streaming transactions.
// Actions for streaming transactions.
// The phases involved in advancing the non-removable transaction ID.
//
// See comments atop worker.c for details of the transition between these
// phases.
// Critical information for managing phase transitions within the
// RetainDeadTuplesPhase.
// current phase
// WAL insert position on the publisher
// Oldest transaction ID that was in the commit phase on the publisher.
// Use FullTransactionId to prevent issues with transaction ID wraparound,
// where a new remote_oldestxid could falsely appear to originate from the
// past and block advancement.
// Next transaction ID to be assigned on the publisher. Use
// FullTransactionId for consistency and to allow straightforward
// comparisons with remote_oldestxid.
// when the publisher responds with status
// Publisher transaction ID that must be awaited to complete before
// entering the final phase (RDT_WAIT_FOR_LOCAL_FLUSH). Use
// FullTransactionId for the same reason as remote_nextxid.
// candidate for the non-removable
// transaction ID
// when the remote flush position was
// updated in final phase
// (RDT_WAIT_FOR_LOCAL_FLUSH)
// time spent waiting for table sync
// to finish
// The following fields are used to determine the timing for the next
// round of transaction ID advancement.
// when the last message was received
// when the candidate_xid is decided
// how much time (ms) to wait before
// attempting to advance the
// non-removable transaction ID
// The minimum (100ms) and maximum (3 minutes) intervals for advancing
// non-removable transaction IDs. The maximum interval is a bit arbitrary but
// is sufficient to not cause any undue network traffic.
// errcontext tracker
export const apply_error_callback_arg: ApplyErrorCallbackArg = struct(ApplyErrorCallbackArg, { command: 0, rel: null, remote_attnum: -1, remote_xid: InvalidTransactionId, finish_lsn: InvalidXLogRecPtr, origin_name: null });

export let apply_error_context_stack: ErrorContextCallback = null;
export function set_apply_error_context_stack(v: ErrorContextCallback): ErrorContextCallback { return (apply_error_context_stack = v); }

export let ApplyMessageContext: MemoryContextData = null;
export function set_ApplyMessageContext(v: MemoryContextData): MemoryContextData { return (ApplyMessageContext = v); }

export let ApplyContext: MemoryContextData = null;
export function set_ApplyContext(v: MemoryContextData): MemoryContextData { return (ApplyContext = v); }

// per stream context for streaming transactions
export let LogicalStreamingContext: MemoryContextData = null;
export function set_LogicalStreamingContext(v: MemoryContextData): MemoryContextData { return (LogicalStreamingContext = v); }

export let LogRepWorkerWalRcvConn: WalReceiverConn = null;
export function set_LogRepWorkerWalRcvConn(v: WalReceiverConn): WalReceiverConn { return (LogRepWorkerWalRcvConn = v); }

export let MySubscription: Subscription = null;
export function set_MySubscription(v: Subscription): Subscription { return (MySubscription = v); }

export let MySubscriptionConninfo: Ptr = null;
export function set_MySubscriptionConninfo(v: Ptr): Ptr { return (MySubscriptionConninfo = v); }

export let MySubscriptionValid: boolean = false;
export function set_MySubscriptionValid(v: boolean): boolean { return (MySubscriptionValid = v); }

export let on_commit_wakeup_workers_subids: List = null;
export function set_on_commit_wakeup_workers_subids(v: List): List { return (on_commit_wakeup_workers_subids = v); }

export let in_remote_transaction: boolean = false;
export function set_in_remote_transaction(v: boolean): boolean { return (in_remote_transaction = v); }

export let remote_final_lsn: XLogRecPtr = InvalidXLogRecPtr;
export function set_remote_final_lsn(v: XLogRecPtr): XLogRecPtr { return (remote_final_lsn = v); }

// fields valid only when processing streamed transaction
export let in_streamed_transaction: boolean = false;
export function set_in_streamed_transaction(v: boolean): boolean { return (in_streamed_transaction = v); }

export let stream_xid: TransactionId = InvalidTransactionId;
export function set_stream_xid(v: TransactionId): TransactionId { return (stream_xid = v); }

// The number of changes applied by parallel apply worker during one streaming
// block.
export let parallel_stream_nchanges: number = 0;
export function set_parallel_stream_nchanges(v: number): number { return (parallel_stream_nchanges = v); }

// Are we initializing an apply worker?
export let InitializingApplyWorker: boolean = false;
export function set_InitializingApplyWorker(v: boolean): boolean { return (InitializingApplyWorker = v); }

// We enable skipping all data modification changes (INSERT, UPDATE, etc.) for
// the subscription if the remote transaction's finish LSN matches the subskiplsn.
// Once we start skipping changes, we don't stop it until we skip all changes of
// the transaction even if pg_subscription is updated and MySubscription->skiplsn
// gets changed or reset during that. Also, in streaming transaction cases (streaming = on),
// we don't skip receiving and spooling the changes since we decide whether or not
// to skip applying the changes when starting to apply changes. The subskiplsn is
// cleared after successfully skipping the transaction or applying non-empty
// transaction. The latter prevents the mistakenly specified subskiplsn from
// being left. Note that we cannot skip the streaming transactions when using
// parallel apply workers because we cannot get the finish LSN before applying
// the changes. So, we don't start parallel apply worker when finish LSN is set
// by the user.
export let skip_xact_finish_lsn: XLogRecPtr = InvalidXLogRecPtr;
export function set_skip_xact_finish_lsn(v: XLogRecPtr): XLogRecPtr { return (skip_xact_finish_lsn = v); }

// BufFile handle of the current streaming file
export let stream_fd: BufFile = null;
export function set_stream_fd(v: BufFile): BufFile { return (stream_fd = v); }

// The remote WAL position that has been applied and flushed locally. We record
// and use this information both while sending feedback to the server and
// advancing oldest_nonremovable_xid.
export let last_flushpos: XLogRecPtr = InvalidXLogRecPtr;
export function set_last_flushpos(v: XLogRecPtr): XLogRecPtr { return (last_flushpos = v); }

// XID of the subxact
// file number in the buffile
// offset in the file
// Sub-transaction data for the current streaming transaction
// number of sub-transactions
// current capacity of subxacts
// xid of the last sub-transaction
// sub-xact offset in changes file
export const subxact_data: ApplySubXactData = struct(ApplySubXactData, { nsubxacts: 0, nsubxacts_max: 0, subxact_last: InvalidTransactionId, subxacts: null });

// Information about subtransactions of a given toplevel transaction.

// Serialize and deserialize changes for a toplevel transaction.

// Functions for skipping changes

// Functions for apply error callback

/**
 * Form the origin name for the subscription.
 *
 * This is a common function for tablesync and other workers. Tablesync workers
 * must pass a valid relid. Other callers must pass relid = InvalidOid.
 *
 * Return the name in the supplied buffer.
 */
export function ReplicationOriginNameForLogicalRep(suboid: Oid, relid: Oid, originname: Ptr, szoriginname: number): void {
  if (relid !== 0) {
    // Replication origin name for tablesync workers.
    pg_snprintf(originname, szoriginname, "pg_%u_%u", suboid, relid);
  } else {
    // Replication origin name for non-tablesync workers.
    pg_snprintf(originname, szoriginname, "pg_%u", suboid);
  }
}

/**
 * Should this worker apply changes for given relation.
 *
 * This is mainly needed for initial relation data sync as that runs in
 * separate worker process running in parallel and we need some way to skip
 * changes coming to the leader apply worker during the sync of a table.
 *
 * Note we need to do smaller or equals comparison for SYNCDONE state because
 * it might hold position of end of initial slot consistent point WAL
 * record + 1 (ie start of next record) and next record can be COMMIT of
 * transaction we are now processing (which is what we set remote_final_lsn
 * to in apply_handle_begin).
 *
 * Note that for streaming transactions that are being applied in the parallel
 * apply worker, we disallow applying changes if the target table in the
 * subscription is not in the READY state, because we cannot decide whether to
 * apply the change as we won't know remote_final_lsn by that time.
 *
 * We already checked this in pa_can_start() before assigning the
 * streaming transaction to the parallel worker, but it also needs to be
 * checked here because if the user executes ALTER SUBSCRIPTION ... REFRESH
 * PUBLICATION in parallel, the new table can be added to pg_subscription_rel
 * while applying this transaction.
 */
export function should_apply_changes_for_rel(rel: LogicalRepRelMapEntry): boolean {
  switch (MyLogicalRepWorker.type) {
    case WORKERTYPE_TABLESYNC:
      return MyLogicalRepWorker.relid === rel.localreloid;
    case WORKERTYPE_PARALLEL_APPLY:
      // We don't synchronize rel's that are in unknown state.
      if (rel.state !== SUBREL_STATE_READY && rel.state !== SUBREL_STATE_UNKNOWN) {
        throw ereport(21, $c, 699, 'should_apply_changes_for_rel')(errcode(325), errmsg("logical replication parallel apply worker for subscription \"%s\" will stop", MySubscription.name), errdetail("Cannot handle streamed replication transactions using parallel apply workers until all tables have been synchronized."));
      }
      return rel.state === SUBREL_STATE_READY;
    case WORKERTYPE_APPLY:
      return rel.state === SUBREL_STATE_READY || rel.state === SUBREL_STATE_SYNCDONE && rel.statelsn <= remote_final_lsn;
    case WORKERTYPE_SEQUENCESYNC:
      // Should never happen.
      throw elog(21, $c, 714, 'should_apply_changes_for_rel')("sequence synchronization worker is not expected to apply changes");
      break;
    case WORKERTYPE_UNKNOWN:
      // Should never happen.
      throw elog(21, $c, 719, 'should_apply_changes_for_rel')("Unknown worker type");
  }
  return false; // dummy for compiler
}

/**
 * Begin one step (one INSERT, UPDATE, etc) of a replication transaction.
 *
 * Start a transaction, if this is the first step (else we keep using the
 * existing transaction).
 * Also provide a global snapshot and ensure we run in ApplyMessageContext.
 */
export function begin_replication_step(): void {
  SetCurrentStatementStartTimestamp();
  if (!IsTransactionState()) {
    StartTransactionCommand();
    maybe_reread_subscription();
  }
  PushActiveSnapshot(GetTransactionSnapshot());
  MemoryContextSwitchTo(ApplyMessageContext);
}

/**
 * Finish up one step of a replication transaction.
 * Callers of begin_replication_step() must also call this.
 *
 * We don't close out the transaction here, but we should increment
 * the command counter to make the effects of this step visible.
 */
export function end_replication_step(): void {
  PopActiveSnapshot();
  CommandCounterIncrement();
}

/**
 * Handle streamed transactions for both the leader apply worker and the
 * parallel apply workers.
 *
 * In the streaming case (receiving a block of the streamed transaction), for
 * serialize mode, simply redirect it to a file for the proper toplevel
 * transaction, and for parallel mode, the leader apply worker will send the
 * changes to parallel apply workers and the parallel apply worker will define
 * savepoints if needed. (LOGICAL_REP_MSG_RELATION or LOGICAL_REP_MSG_TYPE
 * messages will be applied by both leader apply worker and parallel apply
 * workers).
 *
 * Returns true for streamed transactions (when the change is either serialized
 * to file or sent to parallel apply worker), false otherwise (regular mode or
 * needs to be processed by parallel apply worker).
 *
 * Exception: If the message being processed is LOGICAL_REP_MSG_RELATION
 * or LOGICAL_REP_MSG_TYPE, return false even if the message needs to be sent
 * to a parallel apply worker.
 */
export function handle_streamed_transaction(action: LogicalRepMsgType, s: StringInfoData): boolean {
  let current_xid: TransactionId = 0;
  const winfo = [null] as Arr<ParallelApplyWorkerInfo>;
  let apply_action: number = 0;
  apply_action = get_transaction_apply_action(stream_xid, winfo);
  // not in streaming mode
  if (apply_action === TRANS_LEADER_APPLY) {
    return false;
  }
  let original_msg = new StringInfoData();
  // The parallel apply worker needs the xid in this message to decide
  // whether to define a savepoint, so save the original message that has
  // not moved the cursor after the xid. We will serialize this message to a
  // file in PARTIAL_SERIALIZE mode.
  assignAs(StringInfoData, original_msg, s);
  // We should have received XID of the subxact as the first part of the
  // message, so extract it.
  current_xid = pq_getmsgint(s, 4);
  if (current_xid === 0) {
    throw ereport(21, $c, 814, 'handle_streamed_transaction')(errcode(16908800), errmsg_internal("invalid transaction ID in streamed replication transaction"));
  }
  switch (apply_action) {
    case TRANS_LEADER_SERIALIZE:
      // Add the new subxact to the array (unless already there).
      subxact_info_add(current_xid);
      // Write the change to the current file
      stream_write_change(toInt8(action), s);
      return true;
    case TRANS_LEADER_SEND_TO_PARALLEL:
      // XXX The publisher side doesn't always send relation/type update
      // messages after the streaming transaction, so also update the
      // relation/type in leader apply worker. See function
      // cleanup_rel_sync_cache.
      if (pa_send_data(winfo[0], s.len, s.data)) {
        return action !== LOGICAL_REP_MSG_RELATION && action !== LOGICAL_REP_MSG_TYPE;
      }
      // Switch to serialize mode when we are not able to send the
      // change to parallel apply worker.
      pa_switch_to_partial_serialize(winfo[0], false);
    case TRANS_LEADER_PARTIAL_SERIALIZE:
      stream_write_change(toInt8(action), original_msg);
      // Same reason as TRANS_LEADER_SEND_TO_PARALLEL case.
      return action !== LOGICAL_REP_MSG_RELATION && action !== LOGICAL_REP_MSG_TYPE;
    case TRANS_PARALLEL_APPLY:
      parallel_stream_nchanges = (parallel_stream_nchanges + 1) >>> 0;
      // Define a savepoint for a subxact if needed.
      pa_start_subtrans(current_xid, stream_xid);
      return false;
    default:
      throw elog(21, $c, 865, 'handle_streamed_transaction')("unexpected apply action: %d", apply_action | 0);
      return false; // silence compiler warning
  }
}

/**
 * Executor state preparation for evaluation of constraint expressions,
 * indexes and triggers for the specified relation.
 *
 * Note that the caller must open and close any indexes to be updated.
 */
export function create_edata_for_relation(rel: LogicalRepRelMapEntry): ApplyExecutionData {
  let edata: ApplyExecutionData = null;
  let estate: EState = null;
  let rte: RangeTblEntry = null;
  const perminfos = [null] as Arr<List>;
  let resultRelInfo: ResultRelInfo = null;
  edata = new ApplyExecutionData();
  edata.targetRel = rel;
  edata.estate = estate = CreateExecutorState();
  rte = makeNode(RangeTblEntry, T_RangeTblEntry);
  rte.rtekind = RTE_RELATION;
  rte.relid = rel.localrel.rd_id;
  rte.relkind = rel.localrel.rd_rel.relkind;
  rte.rellockmode = AccessShareLock;
  addRTEPermissionInfo(perminfos, rte);
  ExecInitRangeTable(estate, list_make1_impl(T_List, list_make_ptr_cell(rte)), perminfos[0], bms_make_singleton(1));
  edata.targetRelInfo = resultRelInfo = makeNode(ResultRelInfo, T_ResultRelInfo);
  // Use Relation opened by logicalrep_rel_open() instead of opening it
  // again.
  InitResultRelInfo(resultRelInfo, rel.localrel, 1, null, 0);
  // We put the ResultRelInfo in the es_opened_result_relations list, even
  // though we don't populate the es_result_relations array.  That's a bit
  // bogus, but it's enough to make ExecGetTriggerResultRel() find them.
  //
  // ExecOpenIndices() is not called here either, each execution path doing
  // an apply operation being responsible for that.
  estate.es_opened_result_relations = lappend(estate.es_opened_result_relations, resultRelInfo);
  estate.es_output_cid = GetCurrentCommandId(true);
  // Prepare to catch AFTER triggers.
  AfterTriggerBeginQuery();
  // other fields of edata remain NULL for now
  return edata;
}

/**
 * Finish any operations related to the executor state created by
 * create_edata_for_relation().
 */
export function finish_edata(edata: ApplyExecutionData): void {
  const estate: EState = edata.estate;
  // Handle any queued AFTER triggers.
  AfterTriggerEndQuery(estate);
  // Shut down tuple routing, if any was done.
  if (edata.proute) {
    ExecCleanupTupleRouting(edata.mtstate, edata.proute);
  }
  // Close relations opened specifically for trigger targets.  It might seem
  // that we should call ExecCloseResultRelations() here, but we
  // intentionally don't as that would close the rel we added to
  // es_opened_result_relations above, which is wrong because we took no
  // corresponding refcount.  ExecCleanupTupleRouting() closes relations
  // opened for tuple routing, while ExecCloseTrigTargetRelations() closes
  // any relations we opened for AFTER triggers.
  ExecCloseTrigTargetRelations(estate);
  ExecResetTupleTable(estate.es_tupleTable, false);
  FreeExecutorState(estate);
  pfree(edata);
}

/**
 * Executes default values for columns for which we can't map to remote
 * relation columns.
 *
 * This allows us to support tables which have more columns on the downstream
 * than on the upstream.
 */
export function slot_fill_defaults(rel: LogicalRepRelMapEntry, estate: EState, slot: TupleTableSlot): void {
  const desc: TupleDescData = rel.localrel.rd_att;
  const num_phys_attrs: number = desc.natts;
  let i: number = 0;
  let attnum: number = 0;
  let num_defaults: number = 0;
  let defmap: Arr<number> = null;
  let defexprs: Arr<ExprState> = null;
  let econtext: ExprContext = null;
  econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  // We got all the data via replication, no need to evaluate anything.
  if (num_phys_attrs === rel.natts) {
    return;
  }
  defmap = numbers(Int32Array, num_phys_attrs);
  defexprs = newArray(num_phys_attrs, null);
  for (attnum = 0; attnum < num_phys_attrs; attnum++) {
    const cattr: CompactAttribute = TupleDescCompactAttr(desc, attnum);
    let defexpr: Expr = null;
    if (cattr.attisdropped || cattr.attgenerated) {
      continue;
    }
    if (rel.attrmap.attnums[attnum] >= 0) {
      continue;
    }
    defexpr = build_column_default(rel.localrel, attnum + 1) as any as Expr;
    if (defexpr !== null) {
      // Run the expression through planner
      defexpr = expression_planner(defexpr);
      // Initialize executable expression in copycontext
      defexprs[num_defaults] = ExecInitExpr(defexpr, null);
      defmap[num_defaults] = attnum;
      num_defaults++;
    }
  }
  for (i = 0; i < num_defaults; i++) {
    slot.tts_values[defmap[i]] = ExecEvalExpr(defexprs[i], econtext, subArr(slot.tts_isnull, defmap[i]));
  }
}

/**
 * Store tuple data into slot.
 *
 * Incoming data can be either text or binary format.
 */
export function slot_store_data(slot: TupleTableSlot, rel: LogicalRepRelMapEntry, tupleData: LogicalRepTupleData): void {
  const natts: number = slot.tts_tupleDescriptor.natts;
  let i: number = 0;
  ExecClearTuple(slot);
  // Call the "in" function for each non-dropped, non-null attribute
  for (i = 0; i < natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(slot.tts_tupleDescriptor, i);
    const remoteattnum: number = rel.attrmap.attnums[i];
    if (!att.attisdropped && remoteattnum >= 0) {
      let colvalue: StringInfoData = null;
      if (remoteattnum >= tupleData.ncols) {
        throw ereport(21, $c, 1048, 'slot_store_data')(errcode(16908800), errmsg_plural($("logical replication column %d not found in tuple: only %d column received"), $("logical replication column %d not found in tuple: only %d columns received"), tupleData.ncols, remoteattnum + 1, tupleData.ncols));
      }
      colvalue = StringInfoData.at(tupleData.colvalues, remoteattnum);
      // Set attnum for error callback
      apply_error_callback_arg.remote_attnum = remoteattnum;
      if (tupleData.colstatus.$i8(remoteattnum) === LOGICALREP_COLUMN_TEXT) {
        const typinput = [0];
        const typioparam = [0];
        getTypeInputInfo(att.atttypid, typinput, typioparam);
        slot.tts_values[i] = OidInputFunctionCall(typinput[0], colvalue.data, typioparam[0], att.atttypmod);
        slot.tts_isnull[i] = false;
      } else if (tupleData.colstatus.$i8(remoteattnum) === LOGICALREP_COLUMN_BINARY) {
        const typreceive = [0];
        const typioparam = [0];
        // In some code paths we may be asked to re-parse the same
        // tuple data.  Reset the StringInfo's cursor so that works.
        colvalue.cursor = 0;
        getTypeBinaryInputInfo(att.atttypid, typreceive, typioparam);
        slot.tts_values[i] = OidReceiveFunctionCall(typreceive[0], colvalue, typioparam[0], att.atttypmod);
        // Trouble if it didn't eat the whole buffer
        if (colvalue.cursor !== colvalue.len) {
          throw ereport(21, $c, 1089, 'slot_store_data')(errcode(50462850), errmsg("incorrect binary data format in logical replication column %d", remoteattnum + 1));
        }
        slot.tts_isnull[i] = false;
      } else {
        // NULL value from remote.  (We don't expect to see
        // LOGICALREP_COLUMN_UNCHANGED here, but if we do, treat it as
        // NULL.)
        slot.tts_values[i] = 0;
        slot.tts_isnull[i] = true;
      }
      // Reset attnum for error callback
      apply_error_callback_arg.remote_attnum = -1;
    } else {
      // We assign NULL to dropped attributes and missing values
      // (missing values should be later filled using
      // slot_fill_defaults).
      slot.tts_values[i] = 0;
      slot.tts_isnull[i] = true;
    }
  }
  ExecStoreVirtualTuple(slot);
}

/**
 * Replace updated columns with data from the LogicalRepTupleData struct.
 * This is somewhat similar to heap_modify_tuple but also calls the type
 * input functions on the user data.
 *
 * "slot" is filled with a copy of the tuple in "srcslot", replacing
 * columns provided in "tupleData" and leaving others as-is.
 *
 * Caution: unreplaced pass-by-ref columns in "slot" will point into the
 * storage for "srcslot".  This is OK for current usage, but someday we may
 * need to materialize "slot" at the end to make it independent of "srcslot".
 */
export function slot_modify_data(slot: TupleTableSlot, srcslot: TupleTableSlot, rel: LogicalRepRelMapEntry, tupleData: LogicalRepTupleData): void {
  const natts: number = slot.tts_tupleDescriptor.natts;
  let i: number = 0;
  // We'll fill "slot" with a virtual tuple, so we must start with ...
  ExecClearTuple(slot);
  // Copy all the column data from srcslot, so that we'll have valid values
  // for unreplaced columns.
  slot_getallattrs(srcslot);
  copyAs(slot.tts_values, "datum", srcslot.tts_values, "datum", natts * 8);
  copyAs(slot.tts_isnull, "bool", srcslot.tts_isnull, "bool", natts * 1);
  // Call the "in" function for each replaced attribute
  for (i = 0; i < natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(slot.tts_tupleDescriptor, i);
    const remoteattnum: number = rel.attrmap.attnums[i];
    if (remoteattnum < 0) {
      continue;
    }
    if (remoteattnum >= tupleData.ncols) {
      throw ereport(21, $c, 1167, 'slot_modify_data')(errcode(16908800), errmsg_plural($("logical replication column %d not found in tuple: only %d column received"), $("logical replication column %d not found in tuple: only %d columns received"), tupleData.ncols, remoteattnum + 1, tupleData.ncols));
    }
    if (tupleData.colstatus.$i8(remoteattnum) !== LOGICALREP_COLUMN_UNCHANGED) {
      const colvalue: StringInfoData = StringInfoData.at(tupleData.colvalues, remoteattnum);
      // Set attnum for error callback
      apply_error_callback_arg.remote_attnum = remoteattnum;
      if (tupleData.colstatus.$i8(remoteattnum) === LOGICALREP_COLUMN_TEXT) {
        const typinput = [0];
        const typioparam = [0];
        getTypeInputInfo(att.atttypid, typinput, typioparam);
        slot.tts_values[i] = OidInputFunctionCall(typinput[0], colvalue.data, typioparam[0], att.atttypmod);
        slot.tts_isnull[i] = false;
      } else if (tupleData.colstatus.$i8(remoteattnum) === LOGICALREP_COLUMN_BINARY) {
        const typreceive = [0];
        const typioparam = [0];
        // In some code paths we may be asked to re-parse the same
        // tuple data.  Reset the StringInfo's cursor so that works.
        colvalue.cursor = 0;
        getTypeBinaryInputInfo(att.atttypid, typreceive, typioparam);
        slot.tts_values[i] = OidReceiveFunctionCall(typreceive[0], colvalue, typioparam[0], att.atttypmod);
        // Trouble if it didn't eat the whole buffer
        if (colvalue.cursor !== colvalue.len) {
          throw ereport(21, $c, 1210, 'slot_modify_data')(errcode(50462850), errmsg("incorrect binary data format in logical replication column %d", remoteattnum + 1));
        }
        slot.tts_isnull[i] = false;
      } else {
        // must be LOGICALREP_COLUMN_NULL
        slot.tts_values[i] = 0;
        slot.tts_isnull[i] = true;
      }
      // Reset attnum for error callback
      apply_error_callback_arg.remote_attnum = -1;
    }
  }
  // And finally, declare that "slot" contains a valid virtual tuple
  ExecStoreVirtualTuple(slot);
}

/** Handle BEGIN message. */
export function apply_handle_begin(s: StringInfoData): void {
  // There must not be an active streaming transaction.
  const begin_data = new LogicalRepBeginData();
  logicalrep_read_begin(s, begin_data);
  set_apply_error_context_xact(begin_data.xid, begin_data.final_lsn);
  remote_final_lsn = begin_data.final_lsn;
  maybe_start_skipping_changes(begin_data.final_lsn);
  in_remote_transaction = true;
  pgstat_report_activity(STATE_RUNNING, null);
}

/**
 * Handle COMMIT message.
 *
 * TODO, support tracking of multiple origins
 */
export function apply_handle_commit(s: StringInfoData): void {
  const commit_data = new LogicalRepCommitData();
  logicalrep_read_commit(s, commit_data);
  if (commit_data.commit_lsn !== remote_final_lsn) {
    throw ereport(21, $c, 1268, 'apply_handle_commit')(errcode(16908800), errmsg_internal("incorrect commit LSN %X/%08X in commit message (expected %X/%08X)", shr64(commit_data.commit_lsn, 32) >>> 0, commit_data.commit_lsn >>> 0, shr64(remote_final_lsn, 32) >>> 0, remote_final_lsn >>> 0));
  }
  apply_handle_commit_internal(commit_data);
  // Process any tables that are being synchronized in parallel, as well as
  // any newly added tables or sequences.
  ProcessSyncingRelations(commit_data.end_lsn);
  pgstat_report_activity(STATE_IDLE, null);
  reset_apply_error_context_info();
}

/** Handle BEGIN PREPARE message. */
export function apply_handle_begin_prepare(s: StringInfoData): void {
  // Tablesync should never receive prepare.
  if (am_tablesync_worker()) {
    throw ereport(21, $c, 1296, 'apply_handle_begin_prepare')(errcode(16908800), errmsg_internal("tablesync worker received a BEGIN PREPARE message"));
  }
  // There must not be an active streaming transaction.
  const begin_data = new LogicalRepPreparedTxnData();
  logicalrep_read_begin_prepare(s, begin_data);
  set_apply_error_context_xact(begin_data.xid, begin_data.prepare_lsn);
  remote_final_lsn = begin_data.prepare_lsn;
  maybe_start_skipping_changes(begin_data.prepare_lsn);
  in_remote_transaction = true;
  pgstat_report_activity(STATE_RUNNING, null);
}

/** Common function to prepare the GID. */
export function apply_handle_prepare_internal(prepare_data: LogicalRepPreparedTxnData): void {
  const gid = newBytes(200);
  // Compute unique GID for two_phase transactions. We don't use GID of
  // prepared transaction sent by server as that can lead to deadlock when
  // we have multiple subscriptions from same node point to publications on
  // the same node. See comments atop worker.c
  TwoPhaseTransactionGid(MySubscription.oid, prepare_data.xid, gid, 200);
  // BeginTransactionBlock is necessary to balance the EndTransactionBlock
  // called within the PrepareTransactionBlock below.
  if (!IsTransactionBlock()) {
    BeginTransactionBlock();
    CommitTransactionCommand(); // Completes the preceding Begin command.
  }
  // Update origin state so we can restart streaming from correct position
  // in case of crash.
  replorigin_xact_state.origin_lsn = prepare_data.end_lsn;
  replorigin_xact_state.origin_timestamp = prepare_data.prepare_time;
  PrepareTransactionBlock(gid);
}

/** Handle PREPARE message. */
export function apply_handle_prepare(s: StringInfoData): void {
  const prepare_data = new LogicalRepPreparedTxnData();
  logicalrep_read_prepare(s, prepare_data);
  if (prepare_data.prepare_lsn !== remote_final_lsn) {
    throw ereport(21, $c, 1363, 'apply_handle_prepare')(errcode(16908800), errmsg_internal("incorrect prepare LSN %X/%08X in prepare message (expected %X/%08X)", shr64(prepare_data.prepare_lsn, 32) >>> 0, prepare_data.prepare_lsn >>> 0, shr64(remote_final_lsn, 32) >>> 0, remote_final_lsn >>> 0));
  }
  // Unlike commit, here, we always prepare the transaction even though no
  // change has happened in this transaction or all changes are skipped. It
  // is done this way because at commit prepared time, we won't know whether
  // we have skipped preparing a transaction because of those reasons.
  //
  // XXX, We can optimize such that at commit prepared time, we first check
  // whether we have prepared the transaction or not but that doesn't seem
  // worthwhile because such cases shouldn't be common.
  begin_replication_step();
  apply_handle_prepare_internal(prepare_data);
  end_replication_step();
  CommitTransactionCommand();
  pgstat_report_stat(false);
  // It is okay not to set the local_end LSN for the prepare because we
  // always flush the prepare record. So, we can send the acknowledgment of
  // the remote_end LSN as soon as prepare is finished.
  //
  // XXX For the sake of consistency with commit, we could have set it with
  // the LSN of prepare but as of now we don't track that value similar to
  // XactLastCommitEnd, and adding it for this purpose doesn't seems worth
  // it.
  store_flush_position(prepare_data.end_lsn, InvalidXLogRecPtr);
  in_remote_transaction = false;
  // Process any tables that are being synchronized in parallel, as well as
  // any newly added tables or sequences.
  ProcessSyncingRelations(prepare_data.end_lsn);
  // Since we have already prepared the transaction, in a case where the
  // server crashes before clearing the subskiplsn, it will be left but the
  // transaction won't be resent. But that's okay because it's a rare case
  // and the subskiplsn will be cleared when finishing the next transaction.
  stop_skipping_changes();
  clear_subscription_skip_lsn(prepare_data.prepare_lsn);
  pgstat_report_activity(STATE_IDLE, null);
  reset_apply_error_context_info();
}

/**
 * Handle a COMMIT PREPARED of a previously PREPARED transaction.
 *
 * Note that we don't need to wait here if the transaction was prepared in a
 * parallel apply worker. In that case, we have already waited for the prepare
 * to finish in apply_handle_stream_prepare() which will ensure all the
 * operations in that transaction have happened in the subscriber, so no
 * concurrent transaction can cause deadlock or transaction dependency issues.
 */
export function apply_handle_commit_prepared(s: StringInfoData): void {
  const prepare_data = new LogicalRepCommitPreparedTxnData();
  logicalrep_read_commit_prepared(s, prepare_data);
  set_apply_error_context_xact(prepare_data.xid, prepare_data.commit_lsn);
  const gid = newBytes(200);
  // Compute GID for two_phase transactions.
  TwoPhaseTransactionGid(MySubscription.oid, prepare_data.xid, gid, 200);
  // There is no transaction when COMMIT PREPARED is called
  begin_replication_step();
  // Update origin state so we can restart streaming from correct position
  // in case of crash.
  replorigin_xact_state.origin_lsn = prepare_data.end_lsn;
  replorigin_xact_state.origin_timestamp = prepare_data.commit_time;
  FinishPreparedTransaction(gid, true);
  end_replication_step();
  CommitTransactionCommand();
  pgstat_report_stat(false);
  store_flush_position(prepare_data.end_lsn, XactLastCommitEnd);
  in_remote_transaction = false;
  // Process any tables that are being synchronized in parallel, as well as
  // any newly added tables or sequences.
  ProcessSyncingRelations(prepare_data.end_lsn);
  clear_subscription_skip_lsn(prepare_data.end_lsn);
  pgstat_report_activity(STATE_IDLE, null);
  reset_apply_error_context_info();
}

/**
 * Handle a ROLLBACK PREPARED of a previously PREPARED TRANSACTION.
 *
 * Note that we don't need to wait here if the transaction was prepared in a
 * parallel apply worker. In that case, we have already waited for the prepare
 * to finish in apply_handle_stream_prepare() which will ensure all the
 * operations in that transaction have happened in the subscriber, so no
 * concurrent transaction can cause deadlock or transaction dependency issues.
 */
export function apply_handle_rollback_prepared(s: StringInfoData): void {
  const rollback_data = new LogicalRepRollbackPreparedTxnData();
  logicalrep_read_rollback_prepared(s, rollback_data);
  set_apply_error_context_xact(rollback_data.xid, rollback_data.rollback_end_lsn);
  const gid = newBytes(200);
  // Compute GID for two_phase transactions.
  TwoPhaseTransactionGid(MySubscription.oid, rollback_data.xid, gid, 200);
  // It is possible that we haven't received prepare because it occurred
  // before walsender reached a consistent point or the two_phase was still
  // not enabled by that time, so in such cases, we need to skip rollback
  // prepared.
  if (LookupGXact(gid, rollback_data.prepare_end_lsn, rollback_data.prepare_time)) {
    // Update origin state so we can restart streaming from correct
    // position in case of crash.
    replorigin_xact_state.origin_lsn = rollback_data.rollback_end_lsn;
    replorigin_xact_state.origin_timestamp = rollback_data.rollback_time;
    // There is no transaction when ABORT/ROLLBACK PREPARED is called
    begin_replication_step();
    FinishPreparedTransaction(gid, false);
    end_replication_step();
    CommitTransactionCommand();
    clear_subscription_skip_lsn(rollback_data.rollback_end_lsn);
  }
  pgstat_report_stat(false);
  // It is okay not to set the local_end LSN for the rollback of prepared
  // transaction because we always flush the WAL record for it. See
  // apply_handle_prepare.
  store_flush_position(rollback_data.rollback_end_lsn, InvalidXLogRecPtr);
  in_remote_transaction = false;
  // Process any tables that are being synchronized in parallel, as well as
  // any newly added tables or sequences.
  ProcessSyncingRelations(rollback_data.rollback_end_lsn);
  pgstat_report_activity(STATE_IDLE, null);
  reset_apply_error_context_info();
}

/** Handle STREAM PREPARE. */
export function apply_handle_stream_prepare(s: StringInfoData): void {
  const winfo = [null] as Arr<ParallelApplyWorkerInfo>;
  let apply_action: number = 0;
  // Save the message before it is consumed.
  const original_msg = cloneAs(StringInfoData, s);
  if (in_streamed_transaction) {
    throw ereport(21, $c, 1553, 'apply_handle_stream_prepare')(errcode(16908800), errmsg_internal("STREAM PREPARE message without STREAM STOP"));
  }
  // Tablesync should never receive prepare.
  if (am_tablesync_worker()) {
    throw ereport(21, $c, 1559, 'apply_handle_stream_prepare')(errcode(16908800), errmsg_internal("tablesync worker received a STREAM PREPARE message"));
  }
  const prepare_data = new LogicalRepPreparedTxnData();
  logicalrep_read_stream_prepare(s, prepare_data);
  set_apply_error_context_xact(prepare_data.xid, prepare_data.prepare_lsn);
  apply_action = get_transaction_apply_action(prepare_data.xid, winfo);
  switch (apply_action) {
    case TRANS_LEADER_APPLY:
      // The transaction has been serialized to file, so replay all the
      // spooled operations.
      apply_spooled_messages(MyLogicalRepWorker.stream_fileset, prepare_data.xid, prepare_data.prepare_lsn);
      // Mark the transaction as prepared.
      apply_handle_prepare_internal(prepare_data);
      CommitTransactionCommand();
      // It is okay not to set the local_end LSN for the prepare because
      // we always flush the prepare record. See apply_handle_prepare.
      store_flush_position(prepare_data.end_lsn, InvalidXLogRecPtr);
      in_remote_transaction = false;
      // Unlink the files with serialized changes and subxact info.
      stream_cleanup_files(MyLogicalRepWorker.subid, prepare_data.xid);
      elog(14, $c, 1595, 'apply_handle_stream_prepare')?.("finished processing the STREAM PREPARE command");
      break;
    case TRANS_LEADER_SEND_TO_PARALLEL:
      if (pa_send_data(winfo[0], s.len, s.data)) {
        // Finish processing the streaming transaction.
        pa_xact_finish(winfo[0], prepare_data.end_lsn);
        break;
      }
      // Switch to serialize mode when we are not able to send the
      // change to parallel apply worker.
      pa_switch_to_partial_serialize(winfo[0], true);
    case TRANS_LEADER_PARTIAL_SERIALIZE:
      stream_open_and_write_change(prepare_data.xid, LOGICAL_REP_MSG_STREAM_PREPARE, original_msg);
      pa_set_fileset_state(winfo[0].shared, FS_SERIALIZE_DONE);
      // Finish processing the streaming transaction.
      pa_xact_finish(winfo[0], prepare_data.end_lsn);
      break;
    case TRANS_PARALLEL_APPLY:
      // If the parallel apply worker is applying spooled messages then
      // close the file before preparing.
      if (stream_fd) {
        stream_close_file();
      }
      begin_replication_step();
      // Mark the transaction as prepared.
      apply_handle_prepare_internal(prepare_data);
      end_replication_step();
      CommitTransactionCommand();
      // It is okay not to set the local_end LSN for the prepare because
      // we always flush the prepare record. See apply_handle_prepare.
      MyParallelShared.last_commit_end = InvalidXLogRecPtr;
      pa_set_xact_state(MyParallelShared, PARALLEL_TRANS_FINISHED);
      pa_unlock_transaction(MyParallelShared.xid, AccessExclusiveLock);
      pa_reset_subtrans();
      elog(14, $c, 1657, 'apply_handle_stream_prepare')?.("finished processing the STREAM PREPARE command");
      break;
    default:
      throw elog(21, $c, 1661, 'apply_handle_stream_prepare')("unexpected apply action: %d", apply_action | 0);
      break;
  }
  pgstat_report_stat(false);
  // Process any tables that are being synchronized in parallel, as well as
  // any newly added tables or sequences.
  ProcessSyncingRelations(prepare_data.end_lsn);
  // Similar to prepare case, the subskiplsn could be left in a case of
  // server crash but it's okay. See the comments in apply_handle_prepare().
  stop_skipping_changes();
  clear_subscription_skip_lsn(prepare_data.prepare_lsn);
  pgstat_report_activity(STATE_IDLE, null);
  reset_apply_error_context_info();
}

/**
 * Handle ORIGIN message.
 *
 * TODO, support tracking of multiple origins
 */
export function apply_handle_origin(s: StringInfoData): void {
  // ORIGIN message can only come inside streaming transaction or inside
  // remote transaction and before any actual writes.
  if (!in_streamed_transaction && (!in_remote_transaction || IsTransactionState() && !am_tablesync_worker())) {
    throw ereport(21, $c, 1700, 'apply_handle_origin')(errcode(16908800), errmsg_internal("ORIGIN message sent out of order"));
  }
}

/**
 * Initialize fileset (if not already done).
 *
 * Create a new file when first_segment is true, otherwise open the existing
 * file.
 */
export function stream_start_internal(xid: TransactionId, first_segment: boolean): void {
  begin_replication_step();
  // Initialize the worker's stream_fileset if we haven't yet. This will be
  // used for the entire duration of the worker so create it in a permanent
  // context. We create this on the very first streaming message from any
  // transaction and then use it for this and other streaming transactions.
  // Now, we could create a fileset at the start of the worker as well but
  // then we won't be sure that it will ever be used.
  if (MyLogicalRepWorker.stream_fileset === null) {
    let oldctx: MemoryContextData = null;
    oldctx = MemoryContextSwitchTo(ApplyContext);
    MyLogicalRepWorker.stream_fileset = FileSet.palloc();
    FileSetInit(MyLogicalRepWorker.stream_fileset);
    MemoryContextSwitchTo(oldctx);
  }
  // Open the spool file for this transaction.
  stream_open_file(MyLogicalRepWorker.subid, xid, first_segment);
  // If this is not the first segment, open existing subxact file.
  if (!first_segment) {
    subxact_info_read(MyLogicalRepWorker.subid, xid);
  }
  end_replication_step();
}

/** Handle STREAM START message. */
export function apply_handle_stream_start(s: StringInfoData): void {
  const first_segment = [false];
  const winfo = [null] as Arr<ParallelApplyWorkerInfo>;
  let apply_action: number = 0;
  // Save the message before it is consumed.
  const original_msg = cloneAs(StringInfoData, s);
  if (in_streamed_transaction) {
    throw ereport(21, $c, 1760, 'apply_handle_stream_start')(errcode(16908800), errmsg_internal("duplicate STREAM START message"));
  }
  // There must not be an active streaming transaction.
  // notify handle methods we're processing a remote transaction
  in_streamed_transaction = true;
  // extract XID of the top-level transaction
  stream_xid = logicalrep_read_stream_start(s, first_segment);
  if (stream_xid === 0) {
    throw ereport(21, $c, 1774, 'apply_handle_stream_start')(errcode(16908800), errmsg_internal("invalid transaction ID in streamed replication transaction"));
  }
  set_apply_error_context_xact(stream_xid, InvalidXLogRecPtr);
  // Try to allocate a worker for the streaming transaction.
  if (first_segment[0]) {
    pa_allocate_worker(stream_xid);
  }
  apply_action = get_transaction_apply_action(stream_xid, winfo);
  switch (apply_action) {
    case TRANS_LEADER_SERIALIZE:
      // Function stream_start_internal starts a transaction. This
      // transaction will be committed on the stream stop unless it is a
      // tablesync worker in which case it will be committed after
      // processing all the messages. We need this transaction for
      // handling the BufFile, used for serializing the streaming data
      // and subxact info.
      stream_start_internal(stream_xid, first_segment[0]);
      break;
    case TRANS_LEADER_SEND_TO_PARALLEL:
      // Once we start serializing the changes, the parallel apply
      // worker will wait for the leader to release the stream lock
      // until the end of the transaction. So, we don't need to release
      // the lock or increment the stream count in that case.
      if (pa_send_data(winfo[0], s.len, s.data)) {
        // Unlock the shared object lock so that the parallel apply
        // worker can continue to receive changes.
        if (!first_segment[0]) {
          pa_unlock_stream(winfo[0].shared.xid, AccessExclusiveLock);
        }
        // Increment the number of streaming blocks waiting to be
        // processed by parallel apply worker.
        pg_atomic_add_fetch_u32(winfo[0].shared.pending_stream_count, 1);
        // Cache the parallel apply worker for this transaction.
        pa_set_stream_apply_worker(winfo[0]);
        break;
      }
      // Switch to serialize mode when we are not able to send the
      // change to parallel apply worker.
      pa_switch_to_partial_serialize(winfo[0], !first_segment[0]);
    case TRANS_LEADER_PARTIAL_SERIALIZE:
      // Open the spool file unless it was already opened when switching
      // to serialize mode. The transaction started in
      // stream_start_internal will be committed on the stream stop.
      if (apply_action !== TRANS_LEADER_SEND_TO_PARALLEL) {
        stream_start_internal(stream_xid, first_segment[0]);
      }
      stream_write_change(LOGICAL_REP_MSG_STREAM_START, original_msg);
      // Cache the parallel apply worker for this transaction.
      pa_set_stream_apply_worker(winfo[0]);
      break;
    case TRANS_PARALLEL_APPLY:
      if (first_segment[0]) {
        // Hold the lock until the end of the transaction.
        pa_lock_transaction(MyParallelShared.xid, AccessExclusiveLock);
        pa_set_xact_state(MyParallelShared, PARALLEL_TRANS_STARTED);
        // Signal the leader apply worker, as it may be waiting for
        // us.
        logicalrep_worker_wakeup(WORKERTYPE_APPLY, MyLogicalRepWorker.subid, InvalidOid);
      }
      parallel_stream_nchanges = 0;
      break;
    default:
      throw elog(21, $c, 1873, 'apply_handle_stream_start')("unexpected apply action: %d", apply_action | 0);
      break;
  }
  pgstat_report_activity(STATE_RUNNING, null);
}

/**
 * Update the information about subxacts and close the file.
 *
 * This function should be called when the stream_start_internal function has
 * been called.
 */
export function stream_stop_internal(xid: TransactionId): void {
  // Serialize information about subxacts for the toplevel transaction, then
  // close the stream messages spool file.
  subxact_info_write(MyLogicalRepWorker.subid, xid);
  stream_close_file();
  // We must be in a valid transaction state
  // Commit the per-stream transaction
  CommitTransactionCommand();
  // Reset per-stream context
  MemoryContextReset(LogicalStreamingContext);
}

/** Handle STREAM STOP message. */
export function apply_handle_stream_stop(s: StringInfoData): void {
  const winfo = [null] as Arr<ParallelApplyWorkerInfo>;
  let apply_action: number = 0;
  if (!in_streamed_transaction) {
    throw ereport(21, $c, 1916, 'apply_handle_stream_stop')(errcode(16908800), errmsg_internal("STREAM STOP message without STREAM START"));
  }
  apply_action = get_transaction_apply_action(stream_xid, winfo);
  switch (apply_action) {
    case TRANS_LEADER_SERIALIZE:
      stream_stop_internal(stream_xid);
      break;
    case TRANS_LEADER_SEND_TO_PARALLEL:
      // Lock before sending the STREAM_STOP message so that the leader
      // can hold the lock first and the parallel apply worker will wait
      // for leader to release the lock. See Locking Considerations atop
      // applyparallelworker.c.
      pa_lock_stream(winfo[0].shared.xid, AccessExclusiveLock);
      if (pa_send_data(winfo[0], s.len, s.data)) {
        pa_set_stream_apply_worker(null);
        break;
      }
      // Switch to serialize mode when we are not able to send the
      // change to parallel apply worker.
      pa_switch_to_partial_serialize(winfo[0], true);
    case TRANS_LEADER_PARTIAL_SERIALIZE:
      stream_write_change(LOGICAL_REP_MSG_STREAM_STOP, s);
      stream_stop_internal(stream_xid);
      pa_set_stream_apply_worker(null);
      break;
    case TRANS_PARALLEL_APPLY:
      elog(14, $c, 1959, 'apply_handle_stream_stop')?.("applied %u changes in the streaming chunk", parallel_stream_nchanges);
      // By the time parallel apply worker is processing the changes in
      // the current streaming block, the leader apply worker may have
      // sent multiple streaming blocks. This can lead to parallel apply
      // worker start waiting even when there are more chunk of streams
      // in the queue. So, try to lock only if there is no message left
      // in the queue. See Locking Considerations atop
      // applyparallelworker.c.
      //
      // Note that here we have a race condition where we can start
      // waiting even when there are pending streaming chunks. This can
      // happen if the leader sends another streaming block and acquires
      // the stream lock again after the parallel apply worker checks
      // that there is no pending streaming block and before it actually
      // starts waiting on a lock. We can handle this case by not
      // allowing the leader to increment the stream block count during
      // the time parallel apply worker acquires the lock but it is not
      // clear whether that is worth the complexity.
      //
      // Now, if this missed chunk contains rollback to savepoint, then
      // there is a risk of deadlock which probably shouldn't happen
      // after restart.
      pa_decr_and_wait_stream_block();
      break;
    default:
      throw elog(21, $c, 1989, 'apply_handle_stream_stop')("unexpected apply action: %d", apply_action | 0);
      break;
  }
  in_streamed_transaction = false;
  stream_xid = InvalidTransactionId;
  // The parallel apply worker could be in a transaction in which case we
  // need to report the state as STATE_IDLEINTRANSACTION.
  if (IsTransactionOrTransactionBlock()) {
    pgstat_report_activity(STATE_IDLEINTRANSACTION, null);
  } else {
    pgstat_report_activity(STATE_IDLE, null);
  }
  reset_apply_error_context_info();
}

/**
 * Helper function to handle STREAM ABORT message when the transaction was
 * serialized to file.
 */
export function stream_abort_internal(xid: TransactionId, subxid: TransactionId): void {
  // If the two XIDs are the same, it's in fact abort of toplevel xact, so
  // just delete the files with serialized info.
  if (xid === subxid) {
    stream_cleanup_files(MyLogicalRepWorker.subid, xid);
  } else {
    // OK, so it's a subxact. We need to read the subxact file for the
    // toplevel transaction, determine the offset tracked for the subxact,
    // and truncate the file with changes. We also remove the subxacts
    // with higher offsets (or rather higher XIDs).
    //
    // We intentionally scan the array from the tail, because we're likely
    // aborting a change for the most recent subtransactions.
    //
    // We can't use the binary search here as subxact XIDs won't
    // necessarily arrive in sorted order, consider the case where we have
    // released the savepoint for multiple subtransactions and then
    // performed rollback to savepoint for one of the earlier
    // sub-transaction.
    let i: bigint = 0n;
    let subidx: bigint = 0n;
    let fd: BufFile = null;
    let found: boolean = false;
    subidx = -1n;
    begin_replication_step();
    subxact_info_read(MyLogicalRepWorker.subid, xid);
    for (i = BigInt(subxact_data.nsubxacts); i > 0n; i--) {
      if (SubXactInfo.at(subxact_data.subxacts, Number(BigInt.asIntN(64, i - 1n))).xid === subxid) {
        subidx = BigInt.asIntN(64, i - 1n);
        found = true;
        break;
      }
    }
    // If it's an empty sub-transaction then we will not find the subxid
    // here so just cleanup the subxact info and return.
    if (!found) {
      // Cleanup the subxact info
      cleanup_subxact_info();
      end_replication_step();
      CommitTransactionCommand();
      return;
    }
    const path = newBytes(1024);
    // open the changes file
    changes_filename(path, MyLogicalRepWorker.subid, xid);
    fd = BufFileOpenFileSet(MyLogicalRepWorker.stream_fileset, path, O_RDWR, false);
    // OK, truncate the file at the right offset
    BufFileTruncateFileSet(fd, SubXactInfo.at(subxact_data.subxacts, Number(subidx)).fileno, SubXactInfo.at(subxact_data.subxacts, Number(subidx)).offset);
    BufFileClose(fd);
    // discard the subxacts added later
    subxact_data.nsubxacts = Number(BigInt.asUintN(32, subidx));
    // write the updated subxact list
    subxact_info_write(MyLogicalRepWorker.subid, xid);
    end_replication_step();
    CommitTransactionCommand();
  }
}

/** Handle STREAM ABORT message. */
export function apply_handle_stream_abort(s: StringInfoData): void {
  let xid: TransactionId = 0;
  let subxid: TransactionId = 0;
  const winfo = [null] as Arr<ParallelApplyWorkerInfo>;
  let apply_action: number = 0;
  // Save the message before it is consumed.
  const original_msg = cloneAs(StringInfoData, s);
  let toplevel_xact: boolean = false;
  if (in_streamed_transaction) {
    throw ereport(21, $c, 2109, 'apply_handle_stream_abort')(errcode(16908800), errmsg_internal("STREAM ABORT message without STREAM STOP"));
  }
  const abort_data = new LogicalRepStreamAbortData();
  // We receive abort information only when we can apply in parallel.
  logicalrep_read_stream_abort(s, abort_data, MyLogicalRepWorker.parallel_apply);
  xid = abort_data.xid;
  subxid = abort_data.subxid;
  toplevel_xact = xid === subxid;
  set_apply_error_context_xact(subxid, abort_data.abort_lsn);
  apply_action = get_transaction_apply_action(xid, winfo);
  switch (apply_action) {
    case TRANS_LEADER_APPLY:
      // We are in the leader apply worker and the transaction has been
      // serialized to file.
      stream_abort_internal(xid, subxid);
      elog(14, $c, 2135, 'apply_handle_stream_abort')?.("finished processing the STREAM ABORT command");
      break;
    case TRANS_LEADER_SEND_TO_PARALLEL:
      // For the case of aborting the subtransaction, we increment the
      // number of streaming blocks and take the lock again before
      // sending the STREAM_ABORT to ensure that the parallel apply
      // worker will wait on the lock for the next set of changes after
      // processing the STREAM_ABORT message if it is not already
      // waiting for STREAM_STOP message.
      //
      // It is important to perform this locking before sending the
      // STREAM_ABORT message so that the leader can hold the lock first
      // and the parallel apply worker will wait for the leader to
      // release the lock. This is the same as what we do in
      // apply_handle_stream_stop. See Locking Considerations atop
      // applyparallelworker.c.
      if (!toplevel_xact) {
        pa_unlock_stream(xid, AccessExclusiveLock);
        pg_atomic_add_fetch_u32(winfo[0].shared.pending_stream_count, 1);
        pa_lock_stream(xid, AccessExclusiveLock);
      }
      if (pa_send_data(winfo[0], s.len, s.data)) {
        // Unlike STREAM_COMMIT and STREAM_PREPARE, we don't need to
        // wait here for the parallel apply worker to finish as that
        // is not required to maintain the commit order and won't have
        // the risk of failures due to transaction dependencies and
        // deadlocks. However, it is possible that before the parallel
        // worker finishes and we clear the worker info, the xid
        // wraparound happens on the upstream and a new transaction
        // with the same xid can appear and that can lead to duplicate
        // entries in ParallelApplyTxnHash. Yet another problem could
        // be that we may have serialized the changes in partial
        // serialize mode and the file containing xact changes may
        // already exist, and after xid wraparound trying to create
        // the file for the same xid can lead to an error. To avoid
        // these problems, we decide to wait for the aborts to finish.
        //
        // Note, it is okay to not update the flush location position
        // for aborts as in worst case that means such a transaction
        // won't be sent again after restart.
        if (toplevel_xact) {
          pa_xact_finish(winfo[0], InvalidXLogRecPtr);
        }
        break;
      }
      // Switch to serialize mode when we are not able to send the
      // change to parallel apply worker.
      pa_switch_to_partial_serialize(winfo[0], true);
    case TRANS_LEADER_PARTIAL_SERIALIZE:
      // Parallel apply worker might have applied some changes, so write
      // the STREAM_ABORT message so that it can rollback the
      // subtransaction if needed.
      stream_open_and_write_change(xid, LOGICAL_REP_MSG_STREAM_ABORT, original_msg);
      if (toplevel_xact) {
        pa_set_fileset_state(winfo[0].shared, FS_SERIALIZE_DONE);
        pa_xact_finish(winfo[0], InvalidXLogRecPtr);
      }
      break;
    case TRANS_PARALLEL_APPLY:
      // If the parallel apply worker is applying spooled messages then
      // close the file before aborting.
      if (toplevel_xact && stream_fd !== null) {
        stream_close_file();
      }
      pa_stream_abort(abort_data);
      // We need to wait after processing rollback to savepoint for the
      // next set of changes.
      //
      // We have a race condition here due to which we can start waiting
      // here when there are more chunk of streams in the queue. See
      // apply_handle_stream_stop.
      if (!toplevel_xact) {
        pa_decr_and_wait_stream_block();
      }
      elog(14, $c, 2238, 'apply_handle_stream_abort')?.("finished processing the STREAM ABORT command");
      break;
    default:
      throw elog(21, $c, 2242, 'apply_handle_stream_abort')("unexpected apply action: %d", apply_action | 0);
      break;
  }
  reset_apply_error_context_info();
}

/** Ensure that the passed location is fileset's end. */
export function ensure_last_message(stream_fileset: FileSet, xid: TransactionId, fileno: number, offset: number): void {
  let fd: BufFile = null;
  const last_fileno = [0];
  const last_offset = [0];
  begin_replication_step();
  const path = newBytes(1024);
  changes_filename(path, MyLogicalRepWorker.subid, xid);
  fd = BufFileOpenFileSet(stream_fileset, path, O_RDONLY, false);
  BufFileSeek(fd, 0, 0, SEEK_END);
  BufFileTell(fd, last_fileno, last_offset);
  BufFileClose(fd);
  end_replication_step();
  if (last_fileno[0] !== fileno || last_offset[0] !== offset) {
    throw elog(21, $c, 2277, 'ensure_last_message')("unexpected message left in streaming transaction's changes file \"%s\"", path);
  }
}

/** Common spoolfile processing. */
export function apply_spooled_messages(stream_fileset: FileSet, xid: TransactionId, lsn: XLogRecPtr): void {
  let nchanges: number = 0;
  let buffer: Ptr = null;
  let oldcxt: MemoryContextData = null;
  let oldowner: ResourceOwnerData = null;
  const fileno = [0];
  const offset = [0];
  if (!am_parallel_apply_worker()) {
    maybe_start_skipping_changes(lsn);
  }
  // Make sure we have an open transaction
  begin_replication_step();
  // Allocate file handle and memory required to process all the messages in
  // TopTransactionContext to avoid them getting reset after each message is
  // processed.
  oldcxt = MemoryContextSwitchTo(TopTransactionContext);
  const path = newBytes(1024);
  // Open the spool file for the committed/prepared transaction
  changes_filename(path, MyLogicalRepWorker.subid, xid);
  elog(14, $c, 2311, 'apply_spooled_messages')?.("replaying changes from file \"%s\"", path);
  // Make sure the file is owned by the toplevel transaction so that the
  // file will not be accidentally closed when aborting a subtransaction.
  oldowner = CurrentResourceOwner;
  set_CurrentResourceOwner(TopTransactionResourceOwner);
  stream_fd = BufFileOpenFileSet(stream_fileset, path, O_RDONLY, false);
  set_CurrentResourceOwner(oldowner);
  buffer = palloc(BLCKSZ);
  MemoryContextSwitchTo(oldcxt);
  remote_final_lsn = lsn;
  // Make sure the handle apply_dispatch methods are aware we're in a remote
  // transaction.
  in_remote_transaction = true;
  pgstat_report_activity(STATE_RUNNING, null);
  end_replication_step();
  // Read the entries one by one and pass them through the same logic as in
  // apply_dispatch.
  nchanges = 0;
  while (true) {
    let nbytes: number = 0;
    const len = scalarBox("i32", 0);
    CHECK_FOR_INTERRUPTS();
    // read length of the on-disk record
    nbytes = BufFileReadMaybeEOF(stream_fd, typed(len, "i32"), 4, true);
    // have we reached end of the file?
    if (nbytes === 0) {
      break;
    }
    // do we have a correct length?
    if (len[0] <= 0) {
      throw elog(21, $c, 2361, 'apply_spooled_messages')("incorrect length %d in streaming transaction's changes file \"%s\"", len[0], path);
    }
    // make sure we have sufficiently large buffer
    buffer = repalloc(buffer, len[0]);
    // and finally read the data into the buffer
    BufFileReadExact(stream_fd, buffer, len[0]);
    BufFileTell(stream_fd, fileno, offset);
    const s2 = new StringInfoData();
    // init a stringinfo using the buffer and call apply_dispatch
    initReadOnlyStringInfo(s2, buffer, len[0]);
    // Ensure we are reading the data into our memory context.
    oldcxt = MemoryContextSwitchTo(ApplyMessageContext);
    apply_dispatch(s2);
    MemoryContextReset(ApplyMessageContext);
    MemoryContextSwitchTo(oldcxt);
    nchanges++;
    // It is possible the file has been closed because we have processed
    // the transaction end message like stream_commit in which case that
    // must be the last message.
    if (stream_fd === null) {
      ensure_last_message(stream_fileset, xid, fileno[0], offset[0]);
      break;
    }
    if (nchanges % 1000 === 0) {
      elog(14, $c, 2398, 'apply_spooled_messages')?.("replayed %d changes from file \"%s\"", nchanges, path);
    }
  }
  if (stream_fd) {
    stream_close_file();
  }
  elog(14, $c, 2405, 'apply_spooled_messages')?.("replayed %d (all) changes from file \"%s\"", nchanges, path);
  return;
}

/** Handle STREAM COMMIT message. */
export function apply_handle_stream_commit(s: StringInfoData): void {
  let xid: TransactionId = 0;
  const winfo = [null] as Arr<ParallelApplyWorkerInfo>;
  let apply_action: number = 0;
  // Save the message before it is consumed.
  const original_msg = cloneAs(StringInfoData, s);
  if (in_streamed_transaction) {
    throw ereport(21, $c, 2426, 'apply_handle_stream_commit')(errcode(16908800), errmsg_internal("STREAM COMMIT message without STREAM STOP"));
  }
  const commit_data = new LogicalRepCommitData();
  xid = logicalrep_read_stream_commit(s, commit_data);
  set_apply_error_context_xact(xid, commit_data.commit_lsn);
  apply_action = get_transaction_apply_action(xid, winfo);
  switch (apply_action) {
    case TRANS_LEADER_APPLY:
      // The transaction has been serialized to file, so replay all the
      // spooled operations.
      apply_spooled_messages(MyLogicalRepWorker.stream_fileset, xid, commit_data.commit_lsn);
      apply_handle_commit_internal(commit_data);
      // Unlink the files with serialized changes and subxact info.
      stream_cleanup_files(MyLogicalRepWorker.subid, xid);
      elog(14, $c, 2451, 'apply_handle_stream_commit')?.("finished processing the STREAM COMMIT command");
      break;
    case TRANS_LEADER_SEND_TO_PARALLEL:
      if (pa_send_data(winfo[0], s.len, s.data)) {
        // Finish processing the streaming transaction.
        pa_xact_finish(winfo[0], commit_data.end_lsn);
        break;
      }
      // Switch to serialize mode when we are not able to send the
      // change to parallel apply worker.
      pa_switch_to_partial_serialize(winfo[0], true);
    case TRANS_LEADER_PARTIAL_SERIALIZE:
      stream_open_and_write_change(xid, LOGICAL_REP_MSG_STREAM_COMMIT, original_msg);
      pa_set_fileset_state(winfo[0].shared, FS_SERIALIZE_DONE);
      // Finish processing the streaming transaction.
      pa_xact_finish(winfo[0], commit_data.end_lsn);
      break;
    case TRANS_PARALLEL_APPLY:
      // If the parallel apply worker is applying spooled messages then
      // close the file before committing.
      if (stream_fd) {
        stream_close_file();
      }
      apply_handle_commit_internal(commit_data);
      MyParallelShared.last_commit_end = XactLastCommitEnd;
      // It is important to set the transaction state as finished before
      // releasing the lock. See pa_wait_for_xact_finish.
      pa_set_xact_state(MyParallelShared, PARALLEL_TRANS_FINISHED);
      pa_unlock_transaction(xid, AccessExclusiveLock);
      pa_reset_subtrans();
      elog(14, $c, 2505, 'apply_handle_stream_commit')?.("finished processing the STREAM COMMIT command");
      break;
    default:
      throw elog(21, $c, 2509, 'apply_handle_stream_commit')("unexpected apply action: %d", apply_action | 0);
      break;
  }
  // Process any tables that are being synchronized in parallel, as well as
  // any newly added tables or sequences.
  ProcessSyncingRelations(commit_data.end_lsn);
  pgstat_report_activity(STATE_IDLE, null);
  reset_apply_error_context_info();
}

/** Helper function for apply_handle_commit and apply_handle_stream_commit. */
export function apply_handle_commit_internal(commit_data: LogicalRepCommitData): void {
  if (skip_xact_finish_lsn !== 0) {
    stop_skipping_changes();
    // Start a new transaction to clear the subskiplsn, if not started
    // yet.
    if (!IsTransactionState()) {
      StartTransactionCommand();
    }
  }
  if (IsTransactionState()) {
    // The transaction is either non-empty or skipped, so we clear the
    // subskiplsn.
    clear_subscription_skip_lsn(commit_data.commit_lsn);
    // Update origin state so we can restart streaming from correct
    // position in case of crash.
    replorigin_xact_state.origin_lsn = commit_data.end_lsn;
    replorigin_xact_state.origin_timestamp = commit_data.committime;
    CommitTransactionCommand();
    if (IsTransactionBlock()) {
      EndTransactionBlock(false);
      CommitTransactionCommand();
    }
    pgstat_report_stat(false);
    store_flush_position(commit_data.end_lsn, XactLastCommitEnd);
  } else {
    // Process any invalidation messages that might have accumulated.
    AcceptInvalidationMessages();
    maybe_reread_subscription();
  }
  in_remote_transaction = false;
}

/**
 * Handle RELATION message.
 *
 * Note we don't do validation against local schema here. The validation
 * against local schema is postponed until first change for given relation
 * comes as we only care about it when applying changes for it anyway and we
 * do less locking this way.
 */
export function apply_handle_relation(s: StringInfoData): void {
  let rel: LogicalRepRelation = null;
  if (handle_streamed_transaction(LOGICAL_REP_MSG_RELATION, s)) {
    return;
  }
  rel = logicalrep_read_rel(s);
  if (testing) {
    InjectionPointRun($("logical-replication-relation-received"), rel);
  }
  logicalrep_relmap_update(rel);
  // Also reset all entries in the partition map that refer to remoterel.
  logicalrep_partmap_reset_relmap(rel);
}

/**
 * Handle TYPE message.
 *
 * This implementation pays no attention to TYPE messages; we expect the user
 * to have set things up so that the incoming data is acceptable to the input
 * functions for the locally subscribed tables.  Hence, we just read and
 * discard the message.
 */
export function apply_handle_type(s: StringInfoData): void {
  if (handle_streamed_transaction(LOGICAL_REP_MSG_TYPE, s)) {
    return;
  }
  const typ = new LogicalRepTyp();
  logicalrep_read_typ(s, typ);
}

/**
 * Check that we (the subscription owner) have sufficient privileges on the
 * target relation to perform the given operation.
 */
export function TargetPrivilegesCheck(rel: RelationData, mode: AclMode): void {
  let relid: Oid = 0;
  let aclresult: AclResult = 0;
  relid = rel.rd_id;
  aclresult = pg_class_aclcheck(relid, GetUserId(), mode);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, get_relkind_objtype(rel.rd_rel.relkind), get_rel_name(relid));
  }
  // We lack the infrastructure to honor RLS policies.  It might be possible
  // to add such infrastructure here, but tablesync workers lack it, too, so
  // we don't bother.  RLS does not ordinarily apply to TRUNCATE commands,
  // but it seems dangerous to replicate a TRUNCATE and then refuse to
  // replicate subsequent INSERTs, so we forbid all commands the same.
  if (check_enable_rls(relid, InvalidOid, false) === RLS_ENABLED) {
    throw ereport(21, $c, 2647, 'TargetPrivilegesCheck')(errcode(1088), errmsg("user \"%s\" cannot replicate into relation with row-level security enabled: \"%s\"", GetUserNameFromId(GetUserId(), true), rel.rd_rel.relname.data));
  }
}

/** Handle INSERT message. */
export function apply_handle_insert(s: StringInfoData): void {
  let rel: LogicalRepRelMapEntry = null;
  let relid: LogicalRepRelId = 0;
  let edata: ApplyExecutionData = null;
  let estate: EState = null;
  let remoteslot: TupleTableSlot = null;
  let oldctx: MemoryContextData = null;
  let run_as_owner: boolean = false;
  // Quick return if we are skipping data modification changes or handling
  // streamed transactions.
  if (skip_xact_finish_lsn !== 0 || handle_streamed_transaction(LOGICAL_REP_MSG_INSERT, s)) {
    return;
  }
  begin_replication_step();
  const newtup = new LogicalRepTupleData();
  relid = logicalrep_read_insert(s, newtup);
  rel = logicalrep_rel_open(relid, RowExclusiveLock);
  if (!should_apply_changes_for_rel(rel)) {
    // The relation can't become interesting in the middle of the
    // transaction so it's safe to unlock it.
    logicalrep_rel_close(rel, RowExclusiveLock);
    end_replication_step();
    return;
  }
  // Make sure that any user-supplied code runs as the table owner, unless
  // the user has opted out of that behavior.
  run_as_owner = MySubscription.runasowner;
  const ucxt = new UserContext();
  if (!run_as_owner) {
    SwitchToUntrustedUser(rel.localrel.rd_rel.relowner, ucxt);
  }
  // Set relation for error callback
  apply_error_callback_arg.rel = rel;
  // Initialize the executor state.
  edata = create_edata_for_relation(rel);
  estate = edata.estate;
  remoteslot = ExecInitExtraTupleSlot(estate, rel.localrel.rd_att, TTSOpsVirtual);
  // Process and store remote tuple in the slot
  oldctx = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
  slot_store_data(remoteslot, rel, newtup);
  slot_fill_defaults(rel, estate, remoteslot);
  MemoryContextSwitchTo(oldctx);
  // For a partitioned table, insert the tuple into a partition.
  if (rel.localrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    apply_handle_tuple_routing(edata, remoteslot, null, CMD_INSERT);
  } else {
    const relinfo: ResultRelInfo = edata.targetRelInfo;
    ExecOpenIndices(relinfo, false);
    apply_handle_insert_internal(edata, relinfo, remoteslot);
    ExecCloseIndices(relinfo);
  }
  finish_edata(edata);
  // Reset relation for error callback
  apply_error_callback_arg.rel = null;
  if (!run_as_owner) {
    RestoreUserContext(ucxt);
  }
  logicalrep_rel_close(rel, NoLock);
  end_replication_step();
}

/**
 * Workhorse for apply_handle_insert()
 * relinfo is for the relation we're actually inserting into
 * (could be a child partition of edata->targetRelInfo)
 */
export function apply_handle_insert_internal(edata: ApplyExecutionData, relinfo: ResultRelInfo, remoteslot: TupleTableSlot): void {
  const estate: EState = edata.estate;
  // Caller should have opened indexes already.
  // Caller will not have done this bit.
  InitConflictIndexes(relinfo);
  // Do the insert.
  TargetPrivilegesCheck(relinfo.ri_RelationDesc, 1n);
  ExecSimpleRelationInsert(relinfo, estate, remoteslot);
}

/**
 * Check if the logical replication relation is updatable and throw
 * appropriate error if it isn't.
 */
export function check_relation_updatable(rel: LogicalRepRelMapEntry): void {
  // For partitioned tables, we only need to care if the target partition is
  // updatable (aka has PK or RI defined for it).
  if (rel.localrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    return;
  }
  // Updatable, no error.
  if (rel.updatable) {
    return;
  }
  // Use the entry, so this matches what updatable was decided from.
  if (rel.idxisreplident) {
    throw ereport(21, $c, 2791, 'check_relation_updatable')(errcode(325), errmsg("publisher did not send replica identity column expected by the logical replication target relation \"%s.%s\"", rel.nspname, rel.relname));
  }
  throw ereport(21, $c, 2798, 'check_relation_updatable')(errcode(325), errmsg("logical replication target relation \"%s.%s\" has neither REPLICA IDENTITY index nor PRIMARY KEY and published relation does not have REPLICA IDENTITY FULL", rel.nspname, rel.relname));
}

/**
 * Handle UPDATE message.
 *
 * TODO: FDW support
 */
export function apply_handle_update(s: StringInfoData): void {
  let rel: LogicalRepRelMapEntry = null;
  let relid: LogicalRepRelId = 0;
  let edata: ApplyExecutionData = null;
  let estate: EState = null;
  const has_oldtup = [false];
  let remoteslot: TupleTableSlot = null;
  let target_perminfo: RTEPermissionInfo = null;
  let oldctx: MemoryContextData = null;
  let run_as_owner: boolean = false;
  // Quick return if we are skipping data modification changes or handling
  // streamed transactions.
  if (skip_xact_finish_lsn !== 0 || handle_streamed_transaction(LOGICAL_REP_MSG_UPDATE, s)) {
    return;
  }
  begin_replication_step();
  const newtup = new LogicalRepTupleData();
  const oldtup = new LogicalRepTupleData();
  relid = logicalrep_read_update(s, has_oldtup, oldtup, newtup);
  rel = logicalrep_rel_open(relid, RowExclusiveLock);
  if (!should_apply_changes_for_rel(rel)) {
    // The relation can't become interesting in the middle of the
    // transaction so it's safe to unlock it.
    logicalrep_rel_close(rel, RowExclusiveLock);
    end_replication_step();
    return;
  }
  // Set relation for error callback
  apply_error_callback_arg.rel = rel;
  // Check if we can do the update.
  check_relation_updatable(rel);
  // Make sure that any user-supplied code runs as the table owner, unless
  // the user has opted out of that behavior.
  run_as_owner = MySubscription.runasowner;
  const ucxt = new UserContext();
  if (!run_as_owner) {
    SwitchToUntrustedUser(rel.localrel.rd_rel.relowner, ucxt);
  }
  // Initialize the executor state.
  edata = create_edata_for_relation(rel);
  estate = edata.estate;
  remoteslot = ExecInitExtraTupleSlot(estate, rel.localrel.rd_att, TTSOpsVirtual);
  // Populate updatedCols so that per-column triggers can fire, and so
  // executor can correctly pass down indexUnchanged hint.  This could
  // include more columns than were actually changed on the publisher
  // because the logical replication protocol doesn't contain that
  // information.  But it would for example exclude columns that only exist
  // on the subscriber, since we are not touching those.
  target_perminfo = list_nth(estate.es_rteperminfos, 0);
  for (let i: number = 0; i < remoteslot.tts_tupleDescriptor.natts; i++) {
    const att: CompactAttribute = TupleDescCompactAttr(remoteslot.tts_tupleDescriptor, i);
    const remoteattnum: number = rel.attrmap.attnums[i];
    if (!att.attisdropped && remoteattnum >= 0) {
      if (remoteattnum >= newtup.ncols) {
        throw ereport(21, $c, 2890, 'apply_handle_update')(errcode(16908800), errmsg_plural($("logical replication column %d not found in tuple: only %d column received"), $("logical replication column %d not found in tuple: only %d columns received"), newtup.ncols, remoteattnum + 1, newtup.ncols));
      }
      if (newtup.colstatus.$i8(remoteattnum) !== LOGICALREP_COLUMN_UNCHANGED) {
        target_perminfo.updatedCols = bms_add_member(target_perminfo.updatedCols, i + 1 - FirstLowInvalidHeapAttributeNumber);
      }
    }
  }
  // Build the search tuple.
  oldctx = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
  slot_store_data(remoteslot, rel, has_oldtup[0] ? oldtup : newtup);
  MemoryContextSwitchTo(oldctx);
  // For a partitioned table, apply update to correct partition.
  if (rel.localrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    apply_handle_tuple_routing(edata, remoteslot, newtup, CMD_UPDATE);
  } else {
    apply_handle_update_internal(edata, edata.targetRelInfo, remoteslot, newtup);
  }
  finish_edata(edata);
  // Reset relation for error callback
  apply_error_callback_arg.rel = null;
  if (!run_as_owner) {
    RestoreUserContext(ucxt);
  }
  logicalrep_rel_close(rel, NoLock);
  end_replication_step();
}

/**
 * Workhorse for apply_handle_update()
 * relinfo is for the relation we're actually updating in
 * (could be a child partition of edata->targetRelInfo)
 */
export function apply_handle_update_internal(edata: ApplyExecutionData, relinfo: ResultRelInfo, remoteslot: TupleTableSlot, newtup: LogicalRepTupleData): void {
  const estate: EState = edata.estate;
  const relmapentry: LogicalRepRelMapEntry = edata.targetRel;
  const localrel: RelationData = relinfo.ri_RelationDesc;
  const localslot = [null] as Arr<TupleTableSlot>;
  let found: boolean = false;
  let oldctx: MemoryContextData = null;
  const epqstate = new EPQState();
  EvalPlanQualInit(epqstate, estate, null, null, -1, null);
  if (testing) {
    InjectionPointRun($("apply-update-before-open-indices"), null);
  }
  ExecOpenIndices(relinfo, false);
  found = FindReplTupleInLocalRel(edata, localrel, relmapentry, remoteslot, localslot);
  const conflicttuple = new ConflictTupleInfo();
  // Tuple found.
  //
  // Note this will fail if there are other conflicting unique indexes.
  if (found) {
    // Report the conflict if the tuple was modified by a different
    // origin.
    if (GetTupleTransactionInfo(localslot[0], conflicttuple.xmin$, conflicttuple.origin$, conflicttuple.ts$) && conflicttuple.origin !== replorigin_xact_state.origin) {
      let newslot: TupleTableSlot = null;
      // Store the new tuple for conflict reporting
      newslot = table_slot_create(localrel, estate.es_tupleTable$);
      slot_store_data(newslot, relmapentry, newtup);
      conflicttuple.slot = localslot[0];
      ReportApplyConflict(estate, relinfo, LOG, CT_UPDATE_ORIGIN_DIFFERS, remoteslot, newslot, list_make1_impl(T_List, list_make_ptr_cell(conflicttuple)));
    }
    // Process and store remote tuple in the slot
    oldctx = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    slot_modify_data(remoteslot, localslot[0], relmapentry, newtup);
    MemoryContextSwitchTo(oldctx);
    epqstate.origslot = remoteslot;
    InitConflictIndexes(relinfo);
    // Do the actual update.
    TargetPrivilegesCheck(relinfo.ri_RelationDesc, 4n);
    ExecSimpleRelationUpdate(relinfo, estate, epqstate, localslot[0], remoteslot);
  } else {
    let type: ConflictType = 0;
    const newslot: TupleTableSlot = localslot[0];
    // Detecting whether the tuple was recently deleted or never existed
    // is crucial to avoid misleading the user during conflict handling.
    if (FindDeletedTupleInLocalRel(localrel, relmapentry, remoteslot, conflicttuple.xmin$, conflicttuple.origin$, conflicttuple.ts$) && conflicttuple.origin !== replorigin_xact_state.origin) {
      type = CT_UPDATE_DELETED;
    } else {
      type = CT_UPDATE_MISSING;
    }
    // Store the new tuple for conflict reporting
    slot_store_data(newslot, relmapentry, newtup);
    // The tuple to be updated could not be found or was deleted.  Do
    // nothing except for emitting a log message.
    ReportApplyConflict(estate, relinfo, LOG, type, remoteslot, newslot, list_make1_impl(T_List, list_make_ptr_cell(conflicttuple)));
  }
  // Cleanup.
  ExecCloseIndices(relinfo);
  EvalPlanQualEnd(epqstate);
}

/**
 * Handle DELETE message.
 *
 * TODO: FDW support
 */
export function apply_handle_delete(s: StringInfoData): void {
  let rel: LogicalRepRelMapEntry = null;
  let relid: LogicalRepRelId = 0;
  let edata: ApplyExecutionData = null;
  let estate: EState = null;
  let remoteslot: TupleTableSlot = null;
  let oldctx: MemoryContextData = null;
  let run_as_owner: boolean = false;
  // Quick return if we are skipping data modification changes or handling
  // streamed transactions.
  if (skip_xact_finish_lsn !== 0 || handle_streamed_transaction(LOGICAL_REP_MSG_DELETE, s)) {
    return;
  }
  begin_replication_step();
  const oldtup = new LogicalRepTupleData();
  relid = logicalrep_read_delete(s, oldtup);
  rel = logicalrep_rel_open(relid, RowExclusiveLock);
  if (!should_apply_changes_for_rel(rel)) {
    // The relation can't become interesting in the middle of the
    // transaction so it's safe to unlock it.
    logicalrep_rel_close(rel, RowExclusiveLock);
    end_replication_step();
    return;
  }
  // Set relation for error callback
  apply_error_callback_arg.rel = rel;
  // Check if we can do the delete.
  check_relation_updatable(rel);
  // Make sure that any user-supplied code runs as the table owner, unless
  // the user has opted out of that behavior.
  run_as_owner = MySubscription.runasowner;
  const ucxt = new UserContext();
  if (!run_as_owner) {
    SwitchToUntrustedUser(rel.localrel.rd_rel.relowner, ucxt);
  }
  // Initialize the executor state.
  edata = create_edata_for_relation(rel);
  estate = edata.estate;
  remoteslot = ExecInitExtraTupleSlot(estate, rel.localrel.rd_att, TTSOpsVirtual);
  // Build the search tuple.
  oldctx = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
  slot_store_data(remoteslot, rel, oldtup);
  MemoryContextSwitchTo(oldctx);
  // For a partitioned table, apply delete to correct partition.
  if (rel.localrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    apply_handle_tuple_routing(edata, remoteslot, null, CMD_DELETE);
  } else {
    const relinfo: ResultRelInfo = edata.targetRelInfo;
    ExecOpenIndices(relinfo, false);
    apply_handle_delete_internal(edata, relinfo, remoteslot, rel);
    ExecCloseIndices(relinfo);
  }
  finish_edata(edata);
  // Reset relation for error callback
  apply_error_callback_arg.rel = null;
  if (!run_as_owner) {
    RestoreUserContext(ucxt);
  }
  logicalrep_rel_close(rel, NoLock);
  end_replication_step();
}

/**
 * Workhorse for apply_handle_delete()
 * relinfo is for the relation we're actually deleting from
 * (could be a child partition of edata->targetRelInfo)
 */
export function apply_handle_delete_internal(edata: ApplyExecutionData, relinfo: ResultRelInfo, remoteslot: TupleTableSlot, relmapentry: LogicalRepRelMapEntry): void {
  const estate: EState = edata.estate;
  const localrel: RelationData = relinfo.ri_RelationDesc;
  const localslot = [null] as Arr<TupleTableSlot>;
  let found: boolean = false;
  const epqstate = new EPQState();
  EvalPlanQualInit(epqstate, estate, null, null, -1, null);
  // Caller should have opened indexes already.
  found = FindReplTupleInLocalRel(edata, localrel, relmapentry, remoteslot, localslot);
  const conflicttuple = new ConflictTupleInfo();
  // If found delete it.
  if (found) {
    // Report the conflict if the tuple was modified by a different
    // origin.
    if (GetTupleTransactionInfo(localslot[0], conflicttuple.xmin$, conflicttuple.origin$, conflicttuple.ts$) && conflicttuple.origin !== replorigin_xact_state.origin) {
      conflicttuple.slot = localslot[0];
      ReportApplyConflict(estate, relinfo, LOG, CT_DELETE_ORIGIN_DIFFERS, remoteslot, null, list_make1_impl(T_List, list_make_ptr_cell(conflicttuple)));
    }
    epqstate.origslot = localslot[0];
    // Do the actual delete.
    TargetPrivilegesCheck(relinfo.ri_RelationDesc, 8n);
    ExecSimpleRelationDelete(relinfo, estate, epqstate, localslot[0]);
  } else {
    // The tuple to be deleted could not be found.  Do nothing except for
    // emitting a log message.
    ReportApplyConflict(estate, relinfo, LOG, CT_DELETE_MISSING, remoteslot, null, list_make1_impl(T_List, list_make_ptr_cell(conflicttuple)));
  }
  // Cleanup.
  EvalPlanQualEnd(epqstate);
}

/**
 * Try to find a tuple received from the publication side (in 'remoteslot') in
 * the corresponding local relation using either replica identity index,
 * primary key, index or if needed, sequential scan.
 *
 * 'relmapentry' is the relation map entry for 'localrel'. It tells which
 * index to use, if any, and whether that index is the relation's replica
 * identity or primary key.
 *
 * Local tuple, if found, is returned in '*localslot'.
 */
export function FindReplTupleInLocalRel(edata: ApplyExecutionData, localrel: RelationData, relmapentry: LogicalRepRelMapEntry, remoteslot: TupleTableSlot, localslot: Arr<TupleTableSlot>): boolean {
  const estate: EState = edata.estate;
  const localidxoid: Oid = relmapentry.localindexoid;
  let found: boolean = false;
  // Regardless of the top-level operation, we're performing a read here, so
  // check for SELECT privileges.
  TargetPrivilegesCheck(localrel, 2n);
  localslot[0] = table_slot_create(localrel, estate.es_tupleTable$);
  if (localidxoid !== 0) {
    found = RelationFindReplTupleByIndex(localrel, localidxoid, relmapentry.idxisreplident, LockTupleExclusive, remoteslot, localslot[0]);
  } else {
    found = RelationFindReplTupleSeq(localrel, LockTupleExclusive, remoteslot, localslot[0]);
  }
  return found;
}

/**
 * Determine whether the index can reliably locate the deleted tuple in the
 * local relation.
 *
 * An index may exclude deleted tuples if it was re-indexed or re-created during
 * change application. Therefore, an index is considered usable only if the
 * conflict detection slot.xmin (conflict_detection_xmin) is greater than the
 * index tuple's xmin. This ensures that any tuples deleted prior to the index
 * creation or re-indexing are not relevant for conflict detection in the
 * current apply worker.
 *
 * Note that indexes may also be excluded if they were modified by other DDL
 * operations, such as ALTER INDEX. However, this is acceptable, as the
 * likelihood of such DDL changes coinciding with the need to scan dead
 * tuples for the update_deleted is low.
 */
export function IsIndexUsableForFindingDeletedTuple(localindexoid: Oid, conflict_detection_xmin: TransactionId): boolean {
  let index_tuple: HeapTupleData = null;
  let index_xmin: TransactionId = 0;
  index_tuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(localindexoid));
  if (index_tuple === null) { // should not happen
    throw elog(21, $c, 3294, 'IsIndexUsableForFindingDeletedTuple')("cache lookup failed for index %u", localindexoid);
  }
  // No need to check for a frozen transaction ID, as
  // TransactionIdPrecedes() manages it internally, treating it as falling
  // behind the conflict_detection_xmin.
  index_xmin = HeapTupleHeaderGetXmin(index_tuple.t_data);
  ReleaseSysCache(index_tuple);
  return TransactionIdPrecedes(index_xmin, conflict_detection_xmin);
}

/**
 * Attempts to locate a deleted tuple in the local relation that matches the
 * values of the tuple received from the publication side (in 'remoteslot').
 * The search is performed using either the replica identity index, primary
 * key, other available index, or a sequential scan if necessary.
 *
 * 'relmapentry' is the relation map entry for 'localrel', as in
 * FindReplTupleInLocalRel().
 *
 * Returns true if the deleted tuple is found. If found, the transaction ID,
 * origin, and commit timestamp of the deletion are stored in '*delete_xid',
 * '*delete_origin', and '*delete_time' respectively.
 */
export function FindDeletedTupleInLocalRel(localrel: RelationData, relmapentry: LogicalRepRelMapEntry, remoteslot: TupleTableSlot, delete_xid: Arr<TransactionId>, delete_origin: Arr<ReplOriginId>, delete_time: Arr<TimestampTz>): boolean {
  const localidxoid: Oid = relmapentry.localindexoid;
  let oldestxmin: TransactionId = 0;
  // Return false if either dead tuples are not retained or commit timestamp
  // data is not available.
  if (!MySubscription.retaindeadtuples || !track_commit_timestamp) {
    return false;
  }
  // For conflict detection, we use the leader worker's
  // oldest_nonremovable_xid value instead of invoking
  // GetOldestNonRemovableTransactionId() or using the conflict detection
  // slot's xmin. The oldest_nonremovable_xid acts as a threshold to
  // identify tuples that were recently deleted. These deleted tuples are no
  // longer visible to concurrent transactions. However, if a remote update
  // matches such a tuple, we log an update_deleted conflict.
  //
  // While GetOldestNonRemovableTransactionId() and slot.xmin may return
  // transaction IDs older than oldest_nonremovable_xid, for our current
  // purpose, it is acceptable to treat tuples deleted by transactions prior
  // to oldest_nonremovable_xid as update_missing conflicts.
  if (am_leader_apply_worker()) {
    oldestxmin = MyLogicalRepWorker.oldest_nonremovable_xid;
  } else {
    let leader: LogicalRepWorker = null;
    // Obtain the information from the leader apply worker as only the
    // leader manages oldest_nonremovable_xid (see
    // maybe_advance_nonremovable_xid() for details).
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
    leader = logicalrep_worker_find(WORKERTYPE_APPLY, MyLogicalRepWorker.subid, InvalidOid, false);
    if (leader === null) {
      throw ereport(21, $c, 3371, 'FindDeletedTupleInLocalRel')(errcode(325), errmsg("could not detect conflict as the leader apply worker has exited"));
    }
    spinOn(leader.$m, leader.$o + 64);
    oldestxmin = leader.oldest_nonremovable_xid;
    spinOff(leader.$m, leader.$o + 64);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
  }
  // Return false if the leader apply worker has stopped retaining
  // information for detecting conflicts. This implies that update_deleted
  // can no longer be reliably detected.
  if (oldestxmin === 0) {
    return false;
  }
  if (localidxoid !== 0 && IsIndexUsableForFindingDeletedTuple(localidxoid, oldestxmin)) {
    return RelationFindDeletedTupleInfoByIndex(localrel, localidxoid, relmapentry.idxisreplident, remoteslot, oldestxmin, delete_xid, delete_origin, delete_time);
  } else {
    return RelationFindDeletedTupleInfoSeq(localrel, relmapentry.idxisreplident ? localidxoid : InvalidOid, remoteslot, oldestxmin, delete_xid, delete_origin, delete_time);
  }
}

/** This handles insert, update, delete on a partitioned table. */
export function apply_handle_tuple_routing(edata: ApplyExecutionData, remoteslot: TupleTableSlot, newtup: LogicalRepTupleData, operation: CmdType): void {
  const estate: EState = edata.estate;
  const relmapentry: LogicalRepRelMapEntry = edata.targetRel;
  const relinfo: ResultRelInfo = edata.targetRelInfo;
  const parentrel: RelationData = relinfo.ri_RelationDesc;
  let mtstate: ModifyTableState = null;
  let proute: PartitionTupleRouting = null;
  let partrelinfo: ResultRelInfo = null;
  let partrel: RelationData = null;
  let remoteslot_part: TupleTableSlot = null;
  let map: TupleConversionMap = null;
  let oldctx: MemoryContextData = null;
  let part_entry: LogicalRepRelMapEntry = null;
  let attrmap: AttrMap = null;
  // ModifyTableState is needed for ExecFindPartition().
  edata.mtstate = mtstate = makeNode(ModifyTableState, T_ModifyTableState);
  mtstate.plan = null;
  mtstate.state = estate;
  mtstate.operation = operation;
  mtstate.resultRelInfo = relinfo;
  // ... as is PartitionTupleRouting.
  edata.proute = proute = ExecSetupPartitionTupleRouting(estate, parentrel);
  // Find the partition to which the "search tuple" belongs.
  oldctx = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
  partrelinfo = ExecFindPartition(mtstate, relinfo, proute, remoteslot, estate);
  partrel = partrelinfo.ri_RelationDesc;
  // Check for supported relkind.  We need this since partitions might be of
  // unsupported relkinds; and the set of partitions can change, so checking
  // at CREATE/ALTER SUBSCRIPTION would be insufficient.
  CheckSubscriptionTargetRel(partrel.rd_id, relmapentry.relkind, get_namespace_name(partrel.rd_rel.relnamespace), partrel.rd_rel.relname.data);
  // To perform any of the operations below, the tuple must match the
  // partition's rowtype. Convert if needed or just copy, using a dedicated
  // slot to store the tuple in any case.
  remoteslot_part = partrelinfo.ri_PartitionTupleSlot;
  if (remoteslot_part === null) {
    remoteslot_part = table_slot_create(partrel, estate.es_tupleTable$);
  }
  map = ExecGetRootToChildMap(partrelinfo, estate);
  if (map !== null) {
    attrmap = map.attrMap;
    remoteslot_part = execute_attr_map_slot(attrmap, remoteslot, remoteslot_part);
  } else {
    remoteslot_part = ExecCopySlot(remoteslot_part, remoteslot);
    slot_getallattrs(remoteslot_part);
  }
  MemoryContextSwitchTo(oldctx);
  // Check if we can do the update or delete on the leaf partition.
  if (operation === CMD_UPDATE || operation === CMD_DELETE) {
    part_entry = logicalrep_partition_open(relmapentry, partrel, attrmap);
    check_relation_updatable(part_entry);
  }
  switch (operation) {
    case CMD_INSERT:
      apply_handle_insert_internal(edata, partrelinfo, remoteslot_part);
      break;
    case CMD_DELETE:
      apply_handle_delete_internal(edata, partrelinfo, remoteslot_part, part_entry);
      break;
    case CMD_UPDATE:
      {
        // For UPDATE, depending on whether or not the updated tuple
        // satisfies the partition's constraint, perform a simple UPDATE
        // of the partition or move the updated tuple into a different
        // suitable partition.
        const localslot = [null] as Arr<TupleTableSlot>;
        let partrelinfo_new: ResultRelInfo = null;
        let partrel_new: RelationData = null;
        let found: boolean = false;
        // Get the matching local tuple from the partition.
        found = FindReplTupleInLocalRel(edata, partrel, part_entry, remoteslot_part, localslot);
        const conflicttuple = new ConflictTupleInfo();
        if (!found) {
          let type: ConflictType = 0;
          const newslot: TupleTableSlot = localslot[0];
          // Detecting whether the tuple was recently deleted or
          // never existed is crucial to avoid misleading the user
          // during conflict handling.
          if (FindDeletedTupleInLocalRel(partrel, part_entry, remoteslot_part, conflicttuple.xmin$, conflicttuple.origin$, conflicttuple.ts$) && conflicttuple.origin !== replorigin_xact_state.origin) {
            type = CT_UPDATE_DELETED;
          } else {
            type = CT_UPDATE_MISSING;
          }
          // Store the new tuple for conflict reporting
          slot_store_data(newslot, part_entry, newtup);
          // The tuple to be updated could not be found or was
          // deleted.  Do nothing except for emitting a log message.
          ReportApplyConflict(estate, partrelinfo, LOG, type, remoteslot_part, newslot, list_make1_impl(T_List, list_make_ptr_cell(conflicttuple)));
          return;
        }
        // Report the conflict if the tuple was modified by a
        // different origin.
        if (GetTupleTransactionInfo(localslot[0], conflicttuple.xmin$, conflicttuple.origin$, conflicttuple.ts$) && conflicttuple.origin !== replorigin_xact_state.origin) {
          let newslot: TupleTableSlot = null;
          // Store the new tuple for conflict reporting
          newslot = table_slot_create(partrel, estate.es_tupleTable$);
          slot_store_data(newslot, part_entry, newtup);
          conflicttuple.slot = localslot[0];
          ReportApplyConflict(estate, partrelinfo, LOG, CT_UPDATE_ORIGIN_DIFFERS, remoteslot_part, newslot, list_make1_impl(T_List, list_make_ptr_cell(conflicttuple)));
        }
        // Apply the update to the local tuple, putting the result in
        // remoteslot_part.
        oldctx = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
        slot_modify_data(remoteslot_part, localslot[0], part_entry, newtup);
        MemoryContextSwitchTo(oldctx);
        const epqstate = new EPQState();
        EvalPlanQualInit(epqstate, estate, null, null, -1, null);
        // Does the updated tuple still satisfy the current
        // partition's constraint?
        if (!partrel.rd_rel.relispartition || ExecPartitionCheck(partrelinfo, remoteslot_part, estate, false)) {
          // Yes, so simply UPDATE the partition.  We don't call
          // apply_handle_update_internal() here, which would
          // normally do the following work, to avoid repeating some
          // work already done above to find the local tuple in the
          // partition.
          InitConflictIndexes(partrelinfo);
          epqstate.origslot = remoteslot_part;
          TargetPrivilegesCheck(partrelinfo.ri_RelationDesc, 4n);
          ExecSimpleRelationUpdate(partrelinfo, estate, epqstate, localslot[0], remoteslot_part);
        } else {
          // Move the tuple into the new partition.
          // New partition will be found using tuple routing, which
          // can only occur via the parent table.  We might need to
          // convert the tuple to the parent's rowtype.  Note that
          // this is the tuple found in the partition, not the
          // original search tuple received by this function.
          if (map) {
            const PartitionToRootMap: TupleConversionMap = convert_tuples_by_name(partrel.rd_att, parentrel.rd_att);
            remoteslot = execute_attr_map_slot(PartitionToRootMap.attrMap, remoteslot_part, remoteslot);
          } else {
            remoteslot = ExecCopySlot(remoteslot, remoteslot_part);
            slot_getallattrs(remoteslot);
          }
          // Find the new partition.
          oldctx = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
          partrelinfo_new = ExecFindPartition(mtstate, relinfo, proute, remoteslot, estate);
          MemoryContextSwitchTo(oldctx);
          partrel_new = partrelinfo_new.ri_RelationDesc;
          // Check that new partition also has supported relkind.
          CheckSubscriptionTargetRel(partrel_new.rd_id, relmapentry.relkind, get_namespace_name(partrel_new.rd_rel.relnamespace), partrel_new.rd_rel.relname.data);
          // DELETE old tuple found in the old partition.
          epqstate.origslot = localslot[0];
          TargetPrivilegesCheck(partrelinfo.ri_RelationDesc, 8n);
          ExecSimpleRelationDelete(partrelinfo, estate, epqstate, localslot[0]);
          // INSERT new tuple into the new partition.
          // Convert the replacement tuple to match the destination
          // partition rowtype.
          oldctx = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
          remoteslot_part = partrelinfo_new.ri_PartitionTupleSlot;
          if (remoteslot_part === null) {
            remoteslot_part = table_slot_create(partrel_new, estate.es_tupleTable$);
          }
          map = ExecGetRootToChildMap(partrelinfo_new, estate);
          if (map !== null) {
            remoteslot_part = execute_attr_map_slot(map.attrMap, remoteslot, remoteslot_part);
          } else {
            remoteslot_part = ExecCopySlot(remoteslot_part, remoteslot);
            slot_getallattrs(remoteslot);
          }
          MemoryContextSwitchTo(oldctx);
          apply_handle_insert_internal(edata, partrelinfo_new, remoteslot_part);
        }
        EvalPlanQualEnd(epqstate);
      }
      break;
    default:
      throw elog(21, $c, 3691, 'apply_handle_tuple_routing')("unrecognized CmdType: %d", operation | 0);
      break;
  }
}

/**
 * Handle TRUNCATE message.
 *
 * TODO: FDW support
 */
export function apply_handle_truncate(s: StringInfoData): void {
  const cascade = [false];
  const restart_seqs = [false];
  let remote_relids: List = null;
  let remote_rels: List = null;
  let rels: List = null;
  let part_rels: List = null;
  let relids: List = null;
  let relids_logged: List = null;
  let lc: ListCell = null;
  const lockmode: LOCKMODE = AccessExclusiveLock;
  // Quick return if we are skipping data modification changes or handling
  // streamed transactions.
  if (skip_xact_finish_lsn !== 0 || handle_streamed_transaction(LOGICAL_REP_MSG_TRUNCATE, s)) {
    return;
  }
  begin_replication_step();
  remote_relids = logicalrep_read_truncate(s, cascade, restart_seqs);
  for (let lc__state = { l: remote_relids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const relid: LogicalRepRelId = lc.oid_value;
    let rel: LogicalRepRelMapEntry = null;
    rel = logicalrep_rel_open(relid, lockmode);
    if (!should_apply_changes_for_rel(rel)) {
      // The relation can't become interesting in the middle of the
      // transaction so it's safe to unlock it.
      logicalrep_rel_close(rel, lockmode);
      continue;
    }
    remote_rels = lappend(remote_rels, rel);
    TargetPrivilegesCheck(rel.localrel, 16n);
    rels = lappend(rels, rel.localrel);
    relids = lappend_oid(relids, rel.localreloid);
    if ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (rel.localrel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.localrel.rd_createSubid === 0 && rel.localrel.rd_firstRelfilelocatorSubid === 0)) && rel.localrel.rd_rel.relkind !== 102 /* 'f' */ && !IsCatalogRelation(rel.localrel)) {
      relids_logged = lappend_oid(relids_logged, rel.localreloid);
    }
    // Truncate partitions if we got a message to truncate a partitioned
    // table.
    if (rel.localrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      let child: ListCell = null;
      const children: List = find_all_inheritors(rel.localreloid, lockmode, null);
      for (let child__state = { l: children, i: 0 } as ForEachState; child__state.l !== null && child__state.i < child__state.l.length ? (child = ListCell.at(child__state.l.elements, child__state.i), 1) : (child = null, 0); child__state.i++) {
        const childrelid: Oid = child.oid_value;
        let childrel: RelationData = null;
        if (list_member_oid(relids, childrelid)) {
          continue;
        }
        // find_all_inheritors already got lock
        childrel = table_open(childrelid, NoLock);
        // Ignore temp tables of other backends.  See similar code in
        // ExecuteTruncate().
        if (childrel.rd_rel.relpersistence === 116 /* 't' */ && !childrel.rd_islocaltemp) {
          table_close(childrel, lockmode);
          continue;
        }
        TargetPrivilegesCheck(childrel, 16n);
        rels = lappend(rels, childrel);
        part_rels = lappend(part_rels, childrel);
        relids = lappend_oid(relids, childrelid);
        // Log this relation only if needed for logical decoding
        if ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (childrel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || childrel.rd_createSubid === 0 && childrel.rd_firstRelfilelocatorSubid === 0)) && childrel.rd_rel.relkind !== 102 /* 'f' */ && !IsCatalogRelation(childrel)) {
          relids_logged = lappend_oid(relids_logged, childrelid);
        }
      }
    }
  }
  // Even if we used CASCADE on the upstream primary we explicitly default
  // to replaying changes without further cascading. This might be later
  // changeable with a user specified option.
  //
  // MySubscription->runasowner tells us whether we want to execute
  // replication actions as the subscription owner; the last argument to
  // TruncateGuts tells it whether we want to switch to the table owner.
  // Those are exactly opposite conditions.
  ExecuteTruncateGuts(rels, relids, relids_logged, DROP_RESTRICT, restart_seqs[0], !MySubscription.runasowner);
  for (let lc__state = { l: remote_rels, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rel: LogicalRepRelMapEntry = lc.ptr_value;
    logicalrep_rel_close(rel, NoLock);
  }
  for (let lc__state = { l: part_rels, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rel: RelationData = lc.ptr_value;
    table_close(rel, NoLock);
  }
  end_replication_step();
}

/** Logical replication protocol message dispatcher. */
export function apply_dispatch(s: StringInfoData): void {
  const action: LogicalRepMsgType = pq_getmsgbyte(s) >>> 0;
  let saved_command: LogicalRepMsgType = 0;
  // Set the current command being applied. Since this function can be
  // called recursively when applying spooled changes, save the current
  // command.
  saved_command = apply_error_callback_arg.command;
  apply_error_callback_arg.command = action;
  switch (action) {
    case LOGICAL_REP_MSG_BEGIN:
      apply_handle_begin(s);
      break;
    case LOGICAL_REP_MSG_COMMIT:
      apply_handle_commit(s);
      break;
    case LOGICAL_REP_MSG_INSERT:
      apply_handle_insert(s);
      break;
    case LOGICAL_REP_MSG_UPDATE:
      apply_handle_update(s);
      break;
    case LOGICAL_REP_MSG_DELETE:
      apply_handle_delete(s);
      break;
    case LOGICAL_REP_MSG_TRUNCATE:
      apply_handle_truncate(s);
      break;
    case LOGICAL_REP_MSG_RELATION:
      apply_handle_relation(s);
      break;
    case LOGICAL_REP_MSG_TYPE:
      apply_handle_type(s);
      break;
    case LOGICAL_REP_MSG_ORIGIN:
      apply_handle_origin(s);
      break;
    case LOGICAL_REP_MSG_MESSAGE:
      // Logical replication does not use generic logical messages yet.
      // Although, it could be used by other applications that use this
      // output plugin.
      break;
    case LOGICAL_REP_MSG_STREAM_START:
      apply_handle_stream_start(s);
      break;
    case LOGICAL_REP_MSG_STREAM_STOP:
      apply_handle_stream_stop(s);
      break;
    case LOGICAL_REP_MSG_STREAM_ABORT:
      apply_handle_stream_abort(s);
      break;
    case LOGICAL_REP_MSG_STREAM_COMMIT:
      apply_handle_stream_commit(s);
      break;
    case LOGICAL_REP_MSG_BEGIN_PREPARE:
      apply_handle_begin_prepare(s);
      break;
    case LOGICAL_REP_MSG_PREPARE:
      apply_handle_prepare(s);
      break;
    case LOGICAL_REP_MSG_COMMIT_PREPARED:
      apply_handle_commit_prepared(s);
      break;
    case LOGICAL_REP_MSG_ROLLBACK_PREPARED:
      apply_handle_rollback_prepared(s);
      break;
    case LOGICAL_REP_MSG_STREAM_PREPARE:
      apply_handle_stream_prepare(s);
      break;
    default:
      throw ereport(21, $c, 3927, 'apply_dispatch')(errcode(16908800), errmsg("invalid logical replication message type \"??? (%d)\"", action));
  }
  // Reset the current command
  apply_error_callback_arg.command = saved_command;
}

/**
 * Figure out which write/flush positions to report to the walsender process.
 *
 * We can't simply report back the last LSN the walsender sent us because the
 * local transaction might not yet be flushed to disk locally. Instead we
 * build a list that associates local with remote LSNs for every commit. When
 * reporting back the flush position to the sender we iterate that list and
 * check which entries on it are already locally flushed. Those we can report
 * as having been flushed.
 *
 * The have_pending_txes is true if there are outstanding transactions that
 * need to be flushed.
 */
export function get_flush_position(write: Arr<XLogRecPtr>, flush: Arr<XLogRecPtr>, have_pending_txes: Arr<boolean>): void {
  const local_flush: XLogRecPtr = GetFlushRecPtr(null);
  write[0] = InvalidXLogRecPtr;
  flush[0] = InvalidXLogRecPtr;
  const iter = new dlist_mutable_iter();
  for (iter.end = lsn_mapping, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    let pos: FlushPosition = containerOf(iter.cur, FlushPosition, 0);
    write[0] = pos.remote_end;
    if (pos.local_end <= local_flush) {
      flush[0] = pos.remote_end;
      dlist_delete(iter.cur);
      pfree(pos);
    } else {
      // Don't want to uselessly iterate over the rest of the list which
      // could potentially be long. Instead get the last element and
      // grab the write position from there.
      pos = containerOf(dlist_tail_node(lsn_mapping), FlushPosition, 0);
      write[0] = pos.remote_end;
      have_pending_txes[0] = true;
      return;
    }
  }
  have_pending_txes[0] = !dlist_is_empty(lsn_mapping);
}

/** Store current remote/local lsn pair in the tracking list. */
export function store_flush_position(remote_lsn: XLogRecPtr, local_lsn: XLogRecPtr): void {
  let flushpos: FlushPosition = null;
  // Skip for parallel apply workers, because the lsn_mapping is maintained
  // by the leader apply worker.
  if (am_parallel_apply_worker()) {
    return;
  }
  // Need to do this in permanent context
  MemoryContextSwitchTo(ApplyContext);
  // Track commit lsn
  flushpos = new FlushPosition();
  flushpos.local_end = local_lsn;
  flushpos.remote_end = remote_lsn;
  dlist_push_tail(lsn_mapping, flushpos.node);
  MemoryContextSwitchTo(ApplyMessageContext);
}

/** Update statistics of the worker. */
export function UpdateWorkerStats(last_lsn: XLogRecPtr, send_time: TimestampTz, reply: boolean): void {
  MyLogicalRepWorker.last_lsn = last_lsn;
  MyLogicalRepWorker.last_send_time = send_time;
  MyLogicalRepWorker.last_recv_time = GetCurrentTimestamp();
  if (reply) {
    MyLogicalRepWorker.reply_lsn = last_lsn;
    MyLogicalRepWorker.reply_time = send_time;
  }
}

/** Apply main loop. */
export function LogicalRepApplyLoop(last_received: XLogRecPtr): void {
  let last_recv_timestamp: TimestampTz = GetCurrentTimestamp();
  let ping_sent: boolean = false;
  const tli = [0];
  // Init the ApplyMessageContext which we clean up after each replication
  // protocol message.
  ApplyMessageContext = AllocSetContextCreateInternal(ApplyContext, $("ApplyMessageContext"), 0, 8192, 8388608);
  // This memory context is used for per-stream data when the streaming mode
  // is enabled. This context is reset on each stream stop.
  LogicalStreamingContext = AllocSetContextCreateInternal(ApplyContext, $("LogicalStreamingContext"), 0, 8192, 8388608);
  // mark as idle, before starting to loop
  pgstat_report_activity(STATE_IDLE, null);
  const errcallback = new ErrorContextCallback();
  // Push apply error context callback. Fields will be filled while applying
  // a change.
  errcallback.callback = apply_error_callback;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  apply_error_context_stack = error_context_stack;
  const rdt_data = new RetainDeadTuplesData();
  // This outer loop iterates once per wait.
  for (;;) {
    const fd = [PGINVALID_SOCKET];
    let rc: number = 0;
    let len: number = 0;
    const buf = [null] as Arr<Ptr>;
    let endofstream: boolean = false;
    let wait_time: number = 0;
    CHECK_FOR_INTERRUPTS();
    MemoryContextSwitchTo(ApplyMessageContext);
    len = WalReceiverFunctions.walrcv_receive(LogRepWorkerWalRcvConn, buf, fd);
    if (len !== 0) {
      // Loop to process all available data (without blocking).
      for (;;) {
        CHECK_FOR_INTERRUPTS();
        if (len === 0) {
          break;
        } else if (len < 0) {
          ereport(15, $c, 4101, 'LogicalRepApplyLoop')?.(errmsg("data stream from publisher has ended"));
          endofstream = true;
          break;
        } else {
          let c: number = 0;
          if (ConfigReloadPending) {
            set_ConfigReloadPending(0);
            ProcessConfigFile(PGC_SIGHUP);
          }
          // Reset timeout.
          last_recv_timestamp = GetCurrentTimestamp();
          ping_sent = false;
          rdt_data.last_recv_time = last_recv_timestamp;
          // Ensure we are reading the data into our memory context.
          MemoryContextSwitchTo(ApplyMessageContext);
          const s = new StringInfoData();
          initReadOnlyStringInfo(s, buf[0], len);
          c = pq_getmsgbyte(s);
          if (c === PqReplMsg_WALData) {
            let start_lsn: XLogRecPtr = 0;
            let end_lsn: XLogRecPtr = 0;
            let send_time: TimestampTz = 0n;
            start_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(s)));
            end_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(s)));
            send_time = pq_getmsgint64(s);
            if (last_received < start_lsn) {
              last_received = start_lsn;
            }
            if (last_received < end_lsn) {
              last_received = end_lsn;
            }
            UpdateWorkerStats(last_received, send_time, false);
            apply_dispatch(s);
            maybe_advance_nonremovable_xid(rdt_data, false);
          } else if (c === PqReplMsg_Keepalive) {
            let end_lsn: XLogRecPtr = 0;
            let timestamp: TimestampTz = 0n;
            let reply_requested: boolean = false;
            end_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(s)));
            timestamp = pq_getmsgint64(s);
            reply_requested = pq_getmsgbyte(s) !== 0;
            if (last_received < end_lsn) {
              last_received = end_lsn;
            }
            send_feedback(last_received, reply_requested, false);
            maybe_advance_nonremovable_xid(rdt_data, false);
            UpdateWorkerStats(last_received, timestamp, true);
          } else if (c === PqReplMsg_PrimaryStatusUpdate) {
            rdt_data.remote_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(s)));
            setPlain(rdt_data.remote_oldestxid, FullTransactionIdFromU64(BigInt.asUintN(64, pq_getmsgint64(s))), 8);
            setPlain(rdt_data.remote_nextxid, FullTransactionIdFromU64(BigInt.asUintN(64, pq_getmsgint64(s))), 8);
            rdt_data.reply_time = pq_getmsgint64(s);
            // This should never happen, see
            // ProcessStandbyPSRequestMessage. But if it happens
            // due to a bug, we don't want to proceed as it can
            // incorrectly advance oldest_nonremovable_xid.
            if (rdt_data.remote_lsn === 0) {
              throw elog(21, $c, 4185, 'LogicalRepApplyLoop')("cannot get the latest WAL position from the publisher");
            }
            maybe_advance_nonremovable_xid(rdt_data, true);
            UpdateWorkerStats(last_received, rdt_data.reply_time, false);
          }
          // other message types are purposefully ignored
          MemoryContextReset(ApplyMessageContext);
        }
        len = WalReceiverFunctions.walrcv_receive(LogRepWorkerWalRcvConn, buf, fd);
      }
    }
    // confirm all writes so far
    send_feedback(last_received, false, false);
    // Reset the timestamp if no message was received
    rdt_data.last_recv_time = 0n;
    maybe_advance_nonremovable_xid(rdt_data, false);
    if (!in_remote_transaction && !in_streamed_transaction) {
      // If we didn't get any transactions for a while there might be
      // unconsumed invalidation messages in the queue, consume them
      // now.
      AcceptInvalidationMessages();
      maybe_reread_subscription();
      // Process any relations that are being synchronized in parallel
      // and any newly added tables or sequences.
      ProcessSyncingRelations(last_received);
    }
    // Cleanup the memory.
    MemoryContextReset(ApplyMessageContext);
    MemoryContextSwitchTo(TopMemoryContext);
    // Check if we need to exit the streaming loop.
    if (endofstream) {
      break;
    }
    // Wait for more data or latch.  If we have unflushed transactions,
    // wake up after WalWriterDelay to see if they've been flushed yet (in
    // which case we should send a feedback message).  Otherwise, there's
    // no particular urgency about waking up unless we get data or a
    // signal.
    if (!dlist_is_empty(lsn_mapping)) {
      wait_time = WalWriterDelay;
    } else {
      wait_time = NAPTIME_PER_CYCLE;
    }
    // Ensure to wake up when it's possible to advance the non-removable
    // transaction ID, or when the retention duration may have exceeded
    // max_retention_duration.
    if (MySubscription.retentionactive) {
      if (rdt_data.phase === RDT_GET_CANDIDATE_XID && rdt_data.xid_advance_interval !== 0) {
        wait_time = wait_time < rdt_data.xid_advance_interval ? wait_time : rdt_data.xid_advance_interval;
      } else if (MySubscription.maxretention > 0) {
        wait_time = wait_time < MySubscription.maxretention ? wait_time : MySubscription.maxretention;
      }
    }
    rc = WaitLatchOrSocket(MyLatch, WL_SOCKET_READABLE | WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, fd[0], wait_time, WAIT_EVENT_LOGICAL_APPLY_MAIN);
    if (rc & WL_LATCH_SET) {
      ResetLatch(MyLatch);
      CHECK_FOR_INTERRUPTS();
    }
    if (ConfigReloadPending) {
      set_ConfigReloadPending(0);
      ProcessConfigFile(PGC_SIGHUP);
    }
    if (rc & WL_TIMEOUT) {
      // We didn't receive anything new. If we haven't heard anything
      // from the server for more than wal_receiver_timeout / 2, ping
      // the server. Also, if it's been longer than
      // wal_receiver_status_interval since the last update we sent,
      // send a status update to the primary anyway, to report any
      // progress in applying WAL.
      let requestReply: boolean = false;
      // Check if time since last receive from primary has reached the
      // configured limit.
      if (wal_receiver_timeout > 0) {
        const now: TimestampTz = GetCurrentTimestamp();
        let timeout: TimestampTz = 0n;
        timeout = BigInt.asIntN(64, last_recv_timestamp + BigInt.asIntN(64, BigInt(wal_receiver_timeout) * 1000n));
        if (now >= timeout) {
          throw ereport(21, $c, 4303, 'LogicalRepApplyLoop')(errcode(100663808), errmsg("terminating logical replication worker due to timeout"));
        }
        // Check to see if it's time for a ping.
        if (!ping_sent) {
          timeout = BigInt.asIntN(64, last_recv_timestamp + BigInt.asIntN(64, BigInt(Math.trunc(wal_receiver_timeout / 2)) * 1000n));
          if (now >= timeout) {
            requestReply = true;
            ping_sent = true;
          }
        }
      }
      send_feedback(last_received, requestReply, requestReply);
      maybe_advance_nonremovable_xid(rdt_data, false);
      // Force reporting to ensure long idle periods don't lead to
      // arbitrarily delayed stats. Stats can only be reported outside
      // of (implicit or explicit) transactions. That shouldn't lead to
      // stats being delayed for long, because transactions are either
      // sent as a whole on commit or streamed. Streamed transactions
      // are spilled to disk and applied on commit.
      if (!IsTransactionState()) {
        pgstat_report_stat(true);
      }
    }
  }
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
  apply_error_context_stack = error_context_stack;
  // All done
  WalReceiverFunctions.walrcv_endstreaming(LogRepWorkerWalRcvConn, tli);
}

/**
 * Send a Standby Status Update message to server.
 *
 * 'recvpos' is the latest LSN we've received data to, force is set if we need
 * to send a response to avoid timeouts.
 */
let send_feedback$reply_message: StringInfoData = null;
let send_feedback$send_time: TimestampTz = 0n;
let send_feedback$last_recvpos: XLogRecPtr = InvalidXLogRecPtr;
let send_feedback$last_writepos: XLogRecPtr = InvalidXLogRecPtr;

export function send_feedback(recvpos: XLogRecPtr, force: boolean, requestReply: boolean): void {
  const writepos = [0];
  const flushpos = [0];
  let now: TimestampTz = 0n;
  const have_pending_txes = [false];
  // If the user doesn't want status to be reported to the publisher, be
  // sure to exit before doing anything at all.
  if (!force && wal_receiver_status_interval <= 0) {
    return;
  }
  // It's legal to not pass a recvpos
  if (recvpos < send_feedback$last_recvpos) {
    recvpos = send_feedback$last_recvpos;
  }
  get_flush_position(writepos, flushpos, have_pending_txes);
  // No outstanding transactions to flush, we can report the latest received
  // position. This is important for synchronous replication.
  if (!have_pending_txes[0]) {
    flushpos[0] = writepos[0] = recvpos;
  }
  if (writepos[0] < send_feedback$last_writepos) {
    writepos[0] = send_feedback$last_writepos;
  }
  if (flushpos[0] < last_flushpos) {
    flushpos[0] = last_flushpos;
  }
  now = GetCurrentTimestamp();
  // if we've already reported everything we're good
  if (!force && writepos[0] === send_feedback$last_writepos && flushpos[0] === last_flushpos && !TimestampDifferenceExceeds(send_feedback$send_time, now, wal_receiver_status_interval * 1000)) {
    return;
  }
  send_feedback$send_time = now;
  if (send_feedback$reply_message === null) {
    const oldctx: MemoryContextData = MemoryContextSwitchTo(ApplyContext);
    send_feedback$reply_message = makeStringInfo();
    MemoryContextSwitchTo(oldctx);
  } else {
    resetStringInfo(send_feedback$reply_message);
  }
  pq_sendbyte(send_feedback$reply_message, PqReplMsg_StandbyStatusUpdate);
  pq_sendint64(send_feedback$reply_message, BigInt(recvpos)); // write
  pq_sendint64(send_feedback$reply_message, BigInt(flushpos[0])); // flush
  pq_sendint64(send_feedback$reply_message, BigInt(writepos[0])); // apply
  pq_sendint64(send_feedback$reply_message, BigInt.asUintN(64, now)); // sendTime
  pq_sendbyte(send_feedback$reply_message, +requestReply); // replyRequested
  elog(13, $c, 4419, 'send_feedback')?.("sending feedback (force %d) to recv %X/%08X, write %X/%08X, flush %X/%08X", force, shr64(recvpos, 32) >>> 0, recvpos >>> 0, shr64(writepos[0], 32) >>> 0, writepos[0] >>> 0, shr64(flushpos[0], 32) >>> 0, flushpos[0] >>> 0);
  WalReceiverFunctions.walrcv_send(LogRepWorkerWalRcvConn, send_feedback$reply_message.data, send_feedback$reply_message.len);
  if (recvpos > send_feedback$last_recvpos) {
    send_feedback$last_recvpos = recvpos;
  }
  if (writepos[0] > send_feedback$last_writepos) {
    send_feedback$last_writepos = writepos[0];
  }
  if (flushpos[0] > last_flushpos) {
    last_flushpos = flushpos[0];
  }
}

/**
 * Attempt to advance the non-removable transaction ID.
 *
 * See comments atop worker.c for details.
 */
export function maybe_advance_nonremovable_xid(rdt_data: RetainDeadTuplesData, status_received: boolean): void {
  if (!can_advance_nonremovable_xid(rdt_data)) {
    return;
  }
  process_rdt_phase_transition(rdt_data, status_received);
}

/**
 * Preliminary check to determine if advancing the non-removable transaction ID
 * is allowed.
 */
export function can_advance_nonremovable_xid(rdt_data: RetainDeadTuplesData): boolean {
  // It is sufficient to manage non-removable transaction ID for a
  // subscription by the main apply worker to detect update_deleted reliably
  // even for table sync or parallel apply workers.
  if (!am_leader_apply_worker()) {
    return false;
  }
  // No need to advance if retaining dead tuples is not required
  if (!MySubscription.retaindeadtuples) {
    return false;
  }
  return true;
}

/**
 * Process phase transitions during the non-removable transaction ID
 * advancement. See comments atop worker.c for details of the transition.
 */
export function process_rdt_phase_transition(rdt_data: RetainDeadTuplesData, status_received: boolean): void {
  switch (rdt_data.phase) {
    case RDT_GET_CANDIDATE_XID:
      get_candidate_xid(rdt_data);
      break;
    case RDT_REQUEST_PUBLISHER_STATUS:
      request_publisher_status(rdt_data);
      break;
    case RDT_WAIT_FOR_PUBLISHER_STATUS:
      wait_for_publisher_status(rdt_data, status_received);
      break;
    case RDT_WAIT_FOR_LOCAL_FLUSH:
      wait_for_local_flush(rdt_data);
      break;
    case RDT_STOP_CONFLICT_INFO_RETENTION:
      stop_conflict_info_retention(rdt_data);
      break;
    case RDT_RESUME_CONFLICT_INFO_RETENTION:
      resume_conflict_info_retention(rdt_data);
      break;
  }
}

/** Workhorse for the RDT_GET_CANDIDATE_XID phase. */
export function get_candidate_xid(rdt_data: RetainDeadTuplesData): void {
  let oldest_running_xid: TransactionId = 0;
  let now: TimestampTz = 0n;
  // Use last_recv_time when applying changes in the loop to avoid
  // unnecessary system time retrieval. If last_recv_time is not available,
  // obtain the current timestamp.
  now = rdt_data.last_recv_time ? rdt_data.last_recv_time : GetCurrentTimestamp();
  // Compute the candidate_xid and request the publisher status at most once
  // per xid_advance_interval. Refer to adjust_xid_advance_interval() for
  // details on how this value is dynamically adjusted. This is to avoid
  // using CPU and network resources without making much progress.
  if (!TimestampDifferenceExceeds(rdt_data.candidate_xid_time, now, rdt_data.xid_advance_interval)) {
    return;
  }
  // Immediately update the timer, even if the function returns later
  // without setting candidate_xid due to inactivity on the subscriber. This
  // avoids frequent calls to GetOldestActiveTransactionId.
  rdt_data.candidate_xid_time = now;
  // Consider transactions in the current database, as only dead tuples from
  // this database are required for conflict detection.
  oldest_running_xid = GetOldestActiveTransactionId(false, false);
  // Oldest active transaction ID (oldest_running_xid) can't be behind any
  // of its previously computed value.
  // Return if the oldest_nonremovable_xid cannot be advanced
  if (MyLogicalRepWorker.oldest_nonremovable_xid === oldest_running_xid) {
    adjust_xid_advance_interval(rdt_data, false);
    return;
  }
  adjust_xid_advance_interval(rdt_data, true);
  rdt_data.candidate_xid = oldest_running_xid;
  rdt_data.phase = RDT_REQUEST_PUBLISHER_STATUS;
  // process the next phase
  process_rdt_phase_transition(rdt_data, false);
}

/** Workhorse for the RDT_REQUEST_PUBLISHER_STATUS phase. */
let request_publisher_status$request_message: StringInfoData = null;

export function request_publisher_status(rdt_data: RetainDeadTuplesData): void {
  if (request_publisher_status$request_message === null) {
    const oldctx: MemoryContextData = MemoryContextSwitchTo(ApplyContext);
    request_publisher_status$request_message = makeStringInfo();
    MemoryContextSwitchTo(oldctx);
  } else {
    resetStringInfo(request_publisher_status$request_message);
  }
  // Send the current time to update the remote walsender's latest reply
  // message received time.
  pq_sendbyte(request_publisher_status$request_message, PqReplMsg_PrimaryStatusRequest);
  pq_sendint64(request_publisher_status$request_message, BigInt.asUintN(64, GetCurrentTimestamp()));
  elog(13, $c, 4592, 'request_publisher_status')?.("sending publisher status request message");
  // Send a request for the publisher status
  WalReceiverFunctions.walrcv_send(LogRepWorkerWalRcvConn, request_publisher_status$request_message.data, request_publisher_status$request_message.len);
  rdt_data.phase = RDT_WAIT_FOR_PUBLISHER_STATUS;
  // Skip calling maybe_advance_nonremovable_xid() since further transition
  // is possible only once we receive the publisher status message.
}

/** Workhorse for the RDT_WAIT_FOR_PUBLISHER_STATUS phase. */
export function wait_for_publisher_status(rdt_data: RetainDeadTuplesData, status_received: boolean): void {
  // Return if we have requested but not yet received the publisher status.
  if (!status_received) {
    return;
  }
  // We don't need to maintain oldest_nonremovable_xid if we decide to stop
  // retaining conflict information for this worker.
  if (should_stop_conflict_info_retention(rdt_data)) {
    rdt_data.phase = RDT_STOP_CONFLICT_INFO_RETENTION;
    return;
  }
  if (!(Number(BigInt.asUintN(32, rdt_data.remote_wait_for.value)) !== 0)) {
    setPlain(rdt_data.remote_wait_for, rdt_data.remote_nextxid, 8);
  }
  // Check if all remote concurrent transactions that were active at the
  // first status request have now completed. If completed, proceed to the
  // next phase; otherwise, continue checking the publisher status until
  // these transactions finish.
  //
  // It's possible that transactions in the commit phase during the last
  // cycle have now finished committing, but remote_oldestxid remains older
  // than remote_wait_for. This can happen if some old transaction came in
  // the commit phase when we requested status in this cycle. We do not
  // handle this case explicitly as it's rare and the benefit doesn't
  // justify the required complexity. Tracking would require either caching
  // all xids at the publisher or sending them to subscribers. The condition
  // will resolve naturally once the remaining transactions are finished.
  //
  // Directly advancing the non-removable transaction ID is possible if
  // there are no activities on the publisher since the last advancement
  // cycle. However, it requires maintaining two fields, last_remote_nextxid
  // and last_remote_lsn, within the structure for comparison with the
  // current cycle's values. Considering the minimal cost of continuing in
  // RDT_WAIT_FOR_LOCAL_FLUSH without awaiting changes, we opted not to
  // advance the transaction ID here.
  if (rdt_data.remote_wait_for.value <= rdt_data.remote_oldestxid.value) {
    rdt_data.phase = RDT_WAIT_FOR_LOCAL_FLUSH;
  } else {
    rdt_data.phase = RDT_REQUEST_PUBLISHER_STATUS;
  }
  // process the next phase
  process_rdt_phase_transition(rdt_data, false);
}

/** Workhorse for the RDT_WAIT_FOR_LOCAL_FLUSH phase. */
export function wait_for_local_flush(rdt_data: RetainDeadTuplesData): void {
  // We expect the publisher and subscriber clocks to be in sync using time
  // sync service like NTP. Otherwise, we will advance this worker's
  // oldest_nonremovable_xid prematurely, leading to the removal of rows
  // required to detect update_deleted reliably. This check primarily
  // addresses scenarios where the publisher's clock falls behind; if the
  // publisher's clock is ahead, subsequent transactions will naturally bear
  // later commit timestamps, conforming to the design outlined atop
  // worker.c.
  //
  // XXX Consider waiting for the publisher's clock to catch up with the
  // subscriber's before proceeding to the next phase.
  if (TimestampDifferenceExceeds(rdt_data.reply_time, rdt_data.candidate_xid_time, 0)) {
    throw ereport(21, $c, 4689, 'wait_for_local_flush')(errmsg_internal("oldest_nonremovable_xid transaction ID could be advanced prematurely"), errdetail_internal("The clock on the publisher is behind that of the subscriber."));
  }
  // Do not attempt to advance the non-removable transaction ID when table
  // sync is in progress. During this time, changes from a single
  // transaction may be applied by multiple table sync workers corresponding
  // to the target tables. So, it's necessary for all table sync workers to
  // apply and flush the corresponding changes before advancing the
  // transaction ID, otherwise, dead tuples that are still needed for
  // conflict detection in table sync workers could be removed prematurely.
  // However, confirming the apply and flush progress across all table sync
  // workers is complex and not worth the effort, so we simply return if not
  // all tables are in the READY state.
  //
  // Advancing the transaction ID is necessary even when no tables are
  // currently subscribed, to avoid retaining dead tuples unnecessarily.
  // While it might seem safe to skip all phases and directly assign
  // candidate_xid to oldest_nonremovable_xid during the
  // RDT_GET_CANDIDATE_XID phase in such cases, this is unsafe. If users
  // concurrently add tables to the subscription, the apply worker may not
  // process invalidations in time. Consequently,
  // HasSubscriptionTablesCached() might miss the new tables, leading to
  // premature advancement of oldest_nonremovable_xid.
  //
  // Performing the check during RDT_WAIT_FOR_LOCAL_FLUSH is safe, as
  // invalidations are guaranteed to be processed before applying changes
  // from newly added tables while waiting for the local flush to reach
  // remote_lsn.
  //
  // Additionally, even if we check for subscription tables during
  // RDT_GET_CANDIDATE_XID, they might be dropped before reaching
  // RDT_WAIT_FOR_LOCAL_FLUSH. Therefore, it's still necessary to verify
  // subscription tables at this stage to prevent unnecessary tuple
  // retention.
  if (HasSubscriptionTablesCached() && !AllTablesyncsReady()) {
    let now: TimestampTz = 0n;
    now = rdt_data.last_recv_time ? rdt_data.last_recv_time : GetCurrentTimestamp();
    // Record the time spent waiting for table sync, it is needed for the
    // timeout check in should_stop_conflict_info_retention().
    rdt_data.table_sync_wait_time = TimestampDifferenceMilliseconds(rdt_data.candidate_xid_time, now);
    return;
  }
  // We don't need to maintain oldest_nonremovable_xid if we decide to stop
  // retaining conflict information for this worker.
  if (should_stop_conflict_info_retention(rdt_data)) {
    rdt_data.phase = RDT_STOP_CONFLICT_INFO_RETENTION;
    return;
  }
  // Update and check the remote flush position if we are applying changes
  // in a loop. This is done at most once per WalWriterDelay to avoid
  // performing costly operations in get_flush_position() too frequently
  // during change application.
  if (last_flushpos < rdt_data.remote_lsn && rdt_data.last_recv_time !== 0n && TimestampDifferenceExceeds(rdt_data.flushpos_update_time, rdt_data.last_recv_time, WalWriterDelay)) {
    const writepos = [0];
    const flushpos = [0];
    const have_pending_txes = [false];
    // Fetch the latest remote flush position
    get_flush_position(writepos, flushpos, have_pending_txes);
    if (flushpos[0] > last_flushpos) {
      last_flushpos = flushpos[0];
    }
    rdt_data.flushpos_update_time = rdt_data.last_recv_time;
  }
  // Return to wait for the changes to be applied
  if (last_flushpos < rdt_data.remote_lsn) {
    return;
  }
  // Reaching this point implies should_stop_conflict_info_retention()
  // returned false earlier, meaning that the most recent duration for
  // advancing the non-removable transaction ID is within the
  // max_retention_duration or max_retention_duration is set to 0.
  //
  // Therefore, if conflict info retention was previously stopped due to a
  // timeout, it is now safe to resume retention.
  if (!MySubscription.retentionactive) {
    rdt_data.phase = RDT_RESUME_CONFLICT_INFO_RETENTION;
    return;
  }
  // Reaching here means the remote WAL position has been received, and all
  // transactions up to that position on the publisher have been applied and
  // flushed locally. So, we can advance the non-removable transaction ID.
  spinOn(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
  MyLogicalRepWorker.oldest_nonremovable_xid = rdt_data.candidate_xid;
  spinOff(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
  elog(13, $c, 4804, 'wait_for_local_flush')?.("confirmed flush up to remote lsn %X/%08X: new oldest_nonremovable_xid %u", shr64(rdt_data.remote_lsn, 32) >>> 0, rdt_data.remote_lsn >>> 0, rdt_data.candidate_xid);
  // Notify launcher to update the xmin of the conflict slot
  ApplyLauncherWakeup();
  reset_retention_data_fields(rdt_data);
  // process the next phase
  process_rdt_phase_transition(rdt_data, false);
}

/**
 * Check whether conflict information retention should be stopped due to
 * exceeding the maximum wait time (max_retention_duration).
 *
 * If retention should be stopped, return true. Otherwise, return false.
 */
export function should_stop_conflict_info_retention(rdt_data: RetainDeadTuplesData): boolean {
  let now: TimestampTz = 0n;
  if (MySubscription.maxretention === 0) {
    return false;
  }
  // Use last_recv_time when applying changes in the loop to avoid
  // unnecessary system time retrieval. If last_recv_time is not available,
  // obtain the current timestamp.
  now = rdt_data.last_recv_time ? rdt_data.last_recv_time : GetCurrentTimestamp();
  // Return early if the wait time has not exceeded the configured maximum
  // (max_retention_duration). Time spent waiting for table synchronization
  // is excluded from this calculation, as it occurs infrequently.
  if (!TimestampDifferenceExceeds(rdt_data.candidate_xid_time, now, MySubscription.maxretention + rdt_data.table_sync_wait_time | 0)) {
    return false;
  }
  return true;
}

/** Workhorse for the RDT_STOP_CONFLICT_INFO_RETENTION phase. */
export function stop_conflict_info_retention(rdt_data: RetainDeadTuplesData): void {
  // Stop retention if not yet
  if (MySubscription.retentionactive) {
    // If the retention status cannot be updated (e.g., due to active
    // transaction), skip further processing to avoid inconsistent
    // retention behavior.
    if (!update_retention_status(false)) {
      return;
    }
    spinOn(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
    MyLogicalRepWorker.oldest_nonremovable_xid = InvalidTransactionId;
    spinOff(MyLogicalRepWorker.$m, MyLogicalRepWorker.$o + 64);
    ereport(15, $c, 4876, 'stop_conflict_info_retention')?.(errmsg("logical replication worker for subscription \"%s\" has stopped retaining the information for detecting conflicts", MySubscription.name), errdetail("Retention is stopped because the apply process has not caught up with the publisher within the configured max_retention_duration."));
  }
  // If retention has been stopped, reset to the initial phase to retry
  // resuming retention. This reset is required to recalculate the current
  // wait time and resume retention if the time falls within
  // max_retention_duration.
  reset_retention_data_fields(rdt_data);
}

/** Workhorse for the RDT_RESUME_CONFLICT_INFO_RETENTION phase. */
export function resume_conflict_info_retention(rdt_data: RetainDeadTuplesData): void {
  // We can't resume retention without updating retention status.
  if (!update_retention_status(true)) {
    return;
  }
  ereport(15, $c, 4903, 'resume_conflict_info_retention')?.(errmsg("logical replication worker for subscription \"%s\" will resume retaining the information for detecting conflicts", MySubscription.name), MySubscription.maxretention ? errdetail("Retention is re-enabled because the apply process has caught up with the publisher within the configured max_retention_duration.") : errdetail("Retention is re-enabled because max_retention_duration has been set to unlimited."));
  // Restart the worker to let the launcher initialize
  // oldest_nonremovable_xid at startup.
  //
  // While it's technically possible to derive this value on-the-fly using
  // the conflict detection slot's xmin, doing so risks a race condition:
  // the launcher might clean slot.xmin just after retention resumes. This
  // would make oldest_nonremovable_xid unreliable, especially during xid
  // wraparound.
  //
  // Although this can be prevented by introducing heavy weight locking, the
  // complexity it will bring doesn't seem worthwhile given how rarely
  // retention is resumed.
  apply_worker_exit();
}

/**
 * Updates pg_subscription.subretentionactive to the given value within a
 * new transaction.
 *
 * If already inside an active transaction, skips the update and returns
 * false.
 *
 * Returns true if the update is successfully performed.
 */
export function update_retention_status(active: boolean): boolean {
  // Do not update the catalog during an active transaction. The transaction
  // may be started during change application, leading to a possible
  // rollback of catalog updates if the application fails subsequently.
  if (IsTransactionState()) {
    return false;
  }
  StartTransactionCommand();
  // Updating pg_subscription might involve TOAST table access, so ensure we
  // have a valid snapshot.
  PushActiveSnapshot(GetTransactionSnapshot());
  // Update pg_subscription.subretentionactive
  UpdateDeadTupleRetentionStatus(MySubscription.oid, active);
  PopActiveSnapshot();
  CommitTransactionCommand();
  // Notify launcher to update the conflict slot
  ApplyLauncherWakeup();
  MySubscription.retentionactive = active;
  return true;
}

/**
 * Reset all data fields of RetainDeadTuplesData except those used to
 * determine the timing for the next round of transaction ID advancement. We
 * can even use flushpos_update_time in the next round to decide whether to get
 * the latest flush position.
 */
export function reset_retention_data_fields(rdt_data: RetainDeadTuplesData): void {
  rdt_data.phase = RDT_GET_CANDIDATE_XID;
  rdt_data.remote_lsn = InvalidXLogRecPtr;
  setPlain(rdt_data.remote_oldestxid, FullTransactionIdFromEpochAndXid(0, 0), 8);
  setPlain(rdt_data.remote_nextxid, FullTransactionIdFromEpochAndXid(0, 0), 8);
  rdt_data.reply_time = 0n;
  setPlain(rdt_data.remote_wait_for, FullTransactionIdFromEpochAndXid(0, 0), 8);
  rdt_data.candidate_xid = InvalidTransactionId;
  rdt_data.table_sync_wait_time = 0;
}

/**
 * Adjust the interval for advancing non-removable transaction IDs.
 *
 * If there is no activity on the node or retention has been stopped, we
 * progressively double the interval used to advance non-removable transaction
 * ID. This helps conserve CPU and network resources when there's little benefit
 * to frequent updates.
 *
 * The interval is capped by the lowest of the following:
 * - wal_receiver_status_interval (if set and retention is active),
 * - a default maximum of 3 minutes,
 * - max_retention_duration (if retention is active).
 *
 * This ensures the interval never exceeds the retention boundary, even if other
 * limits are higher. Once activity resumes on the node and the retention is
 * active, the interval is reset to lesser of 100ms and max_retention_duration,
 * allowing timely advancement of non-removable transaction ID.
 *
 * XXX The use of wal_receiver_status_interval is a bit arbitrary so we can
 * consider the other interval or a separate GUC if the need arises.
 */
export function adjust_xid_advance_interval(rdt_data: RetainDeadTuplesData, new_xid_found: boolean): void {
  if (rdt_data.xid_advance_interval !== 0 && !new_xid_found) {
    const max_interval: number = wal_receiver_status_interval ? wal_receiver_status_interval * 1000 : MAX_XID_ADVANCE_INTERVAL;
    // No new transaction ID has been assigned since the last check, so
    // double the interval, but not beyond the maximum allowable value.
    rdt_data.xid_advance_interval = rdt_data.xid_advance_interval * 2 < max_interval ? rdt_data.xid_advance_interval * 2 : max_interval;
  } else if (rdt_data.xid_advance_interval !== 0 && !MySubscription.retentionactive) {
    // Retention has been stopped, so double the interval-capped at a
    // maximum of 3 minutes. The wal_receiver_status_interval is
    // intentionally not used as an upper bound, since the likelihood of
    // retention resuming is lower than that of general activity resuming.
    rdt_data.xid_advance_interval = rdt_data.xid_advance_interval * 2 < 180000 ? rdt_data.xid_advance_interval * 2 : 180000;
  } else {
    // A new transaction ID was found or the interval is not yet
    // initialized, so set the interval to the minimum value.
    rdt_data.xid_advance_interval = MIN_XID_ADVANCE_INTERVAL;
  }
  // Ensure the wait time remains within the maximum retention time limit
  // when retention is active.  Skip this cap when maxretention is zero,
  // which means unlimited retention (no timeout).
  if (MySubscription.retentionactive && MySubscription.maxretention > 0) {
    rdt_data.xid_advance_interval = rdt_data.xid_advance_interval < MySubscription.maxretention ? rdt_data.xid_advance_interval : MySubscription.maxretention;
  }
}

/** Exit routine for apply workers due to subscription parameter changes. */
export function apply_worker_exit(): void {
  if (am_parallel_apply_worker()) {
    // Don't stop the parallel apply worker as the leader will detect the
    // subscription parameter change and restart logical replication later
    // anyway. This also prevents the leader from reporting errors when
    // trying to communicate with a stopped parallel apply worker, which
    // would accidentally disable subscriptions if disable_on_error was
    // set.
    return;
  }
  // Reset the last-start time for this apply worker so that the launcher
  // will restart it without waiting for wal_retrieve_retry_interval if the
  // subscription is still active, and so that we won't leak that hash table
  // entry if it isn't.
  if (am_leader_apply_worker()) {
    ApplyLauncherForgetWorkerStartTime(MyLogicalRepWorker.subid);
  }
  proc_exit(0);
}

/**
 * Reread subscription info if needed.
 *
 * For significant changes, we react by exiting the current process; a new
 * one will be launched afterwards if needed.
 */
export function maybe_reread_subscription(): void {
  let newsub: Subscription = null;
  let old_conninfo: Ptr = null;
  let new_conninfo: Ptr = null;
  let started_tx: boolean = false;
  // When cache state is valid there is nothing to do here.
  if (MySubscriptionValid) {
    return;
  }
  // This function might be called inside or outside of transaction.
  if (!IsTransactionState()) {
    StartTransactionCommand();
    started_tx = true;
  }
  newsub = GetSubscription(MyLogicalRepWorker.subid, true);
  if (newsub) {
    MemoryContextSetParent(newsub.cxt, ApplyContext);
  } else {
    // Exit if the subscription was removed. This normally should not
    // happen as the worker gets killed during DROP SUBSCRIPTION.
    ereport(15, $c, 5124, 'maybe_reread_subscription')?.(errmsg("logical replication worker for subscription \"%s\" will stop because the subscription was removed", MySubscription.name));
    // Ensure we remove no-longer-useful entry for worker's start time
    if (am_leader_apply_worker()) {
      ApplyLauncherForgetWorkerStartTime(MyLogicalRepWorker.subid);
    }
    proc_exit(0);
  }
  // Exit if the subscription was disabled.
  if (!newsub.enabled) {
    ereport(15, $c, 5138, 'maybe_reread_subscription')?.(errmsg("logical replication worker for subscription \"%s\" will stop because the subscription was disabled", MySubscription.name));
    apply_worker_exit();
  }
  // May raise error, so build conninfo after checking that the subscription
  // is enabled. Allocated in transaction context; must be copied to
  // ApplyContext when we set MySubscriptionConninfo.
  new_conninfo = SubscriptionConninfo(newsub);
  // !slotname should never happen when enabled is true.
  // two-phase cannot be altered while the worker is running
  // Exit if any parameter that affects the remote connection was changed.
  // The launcher will start a new worker but note that the parallel apply
  // worker won't restart if the streaming option's value is changed from
  // 'parallel' to any other value or the server decides not to stream the
  // in-progress transaction.
  if (strcmp(new_conninfo, MySubscriptionConninfo) !== 0 || strcmp(newsub.name, MySubscription.name) !== 0 || strcmp(newsub.slotname, MySubscription.slotname) !== 0 || newsub.binary !== MySubscription.binary || newsub.stream !== MySubscription.stream || newsub.passwordrequired !== MySubscription.passwordrequired || strcmp(newsub.origin, MySubscription.origin) !== 0 || newsub.owner !== MySubscription.owner || !equal(newsub.publications, MySubscription.publications)) {
    if (am_parallel_apply_worker()) {
      ereport(15, $c, 5176, 'maybe_reread_subscription')?.(errmsg("logical replication parallel apply worker for subscription \"%s\" will stop because of a parameter change", MySubscription.name));
    } else {
      ereport(15, $c, 5180, 'maybe_reread_subscription')?.(errmsg("logical replication worker for subscription \"%s\" will restart because of a parameter change", MySubscription.name));
    }
    apply_worker_exit();
  }
  // Exit if the subscription owner's superuser privileges have been
  // revoked.
  if (!newsub.ownersuperuser && MySubscription.ownersuperuser) {
    if (am_parallel_apply_worker()) {
      ereport(15, $c, 5194, 'maybe_reread_subscription')?.(errmsg("logical replication parallel apply worker for subscription \"%s\" will stop because the subscription owner's superuser privileges have been revoked", MySubscription.name));
    } else {
      ereport(15, $c, 5198, 'maybe_reread_subscription')?.(errmsg("logical replication worker for subscription \"%s\" will restart because the subscription owner's superuser privileges have been revoked", MySubscription.name));
    }
    apply_worker_exit();
  }
  // Check for other changes that should never happen too.
  if (newsub.dbid !== MySubscription.dbid) {
    throw elog(21, $c, 5208, 'maybe_reread_subscription')("subscription %u changed unexpectedly", MyLogicalRepWorker.subid);
  }
  // Clean old subscription info and switch to new one.
  MemoryContextDelete(MySubscription.cxt);
  MySubscription = newsub;
  // copy to ApplyContext and update MySubscriptionConninfo
  old_conninfo = MySubscriptionConninfo;
  MySubscriptionConninfo = MemoryContextStrdup(ApplyContext, new_conninfo);
  pfree(old_conninfo);
  // Change synchronous commit according to the user's wishes
  SetConfigOption($("synchronous_commit"), MySubscription.synccommit, PGC_BACKEND, PGC_S_OVERRIDE);
  // Change wal_receiver_timeout according to the user's wishes
  set_wal_receiver_timeout();
  if (started_tx) {
    CommitTransactionCommand();
  }
  MySubscriptionValid = true;
}

/** Change wal_receiver_timeout to MySubscription->walrcvtimeout. */
export function set_wal_receiver_timeout(): void {
  let parsed: boolean = false;
  const val = [0];
  const prev_timeout: number = wal_receiver_timeout;
  // Set the wal_receiver_timeout GUC to MySubscription->walrcvtimeout,
  // which comes from the subscription's wal_receiver_timeout option. If the
  // value is -1, reset the GUC to its default, meaning it will inherit from
  // the server config, command line, or role/database settings.
  parsed = parse_int(MySubscription.walrcvtimeout, val, 0, null);
  if (parsed && val[0] === -1) {
    SetConfigOption($("wal_receiver_timeout"), null, PGC_BACKEND, PGC_S_SESSION);
  } else {
    SetConfigOption($("wal_receiver_timeout"), MySubscription.walrcvtimeout, PGC_BACKEND, PGC_S_SESSION);
  }
  // Log the wal_receiver_timeout setting (in milliseconds) as a debug
  // message when it changes, to verify it was set correctly.
  if (prev_timeout !== wal_receiver_timeout) {
    elog(14, $c, 5263, 'set_wal_receiver_timeout')?.("logical replication worker for subscription \"%s\" wal_receiver_timeout: %d ms", MySubscription.name, wal_receiver_timeout);
  }
}

/**
 * Callback from subscription syscache invalidation. Also needed for server or
 * user mapping invalidation, which can change the connection information for
 * subscriptions that connect using a server object.
 */
export function subscription_change_cb(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  MySubscriptionValid = false;
}

/**
 * subxact_info_write
 *   Store information about subxacts for a toplevel transaction.
 *
 * For each subxact we store offset of its first change in the main file.
 * The file is always over-written as a whole.
 *
 * XXX We should only store subxacts that were not aborted yet.
 */
export function subxact_info_write(subid: Oid, xid: TransactionId): void {
  let len: number = 0;
  let fd: BufFile = null;
  const path = newBytes(1024);
  // construct the subxact filename
  subxact_filename(path, subid, xid);
  // Delete the subxacts file, if exists.
  if (subxact_data.nsubxacts === 0) {
    cleanup_subxact_info();
    BufFileDeleteFileSet(MyLogicalRepWorker.stream_fileset, path, true);
    return;
  }
  // Create the subxact file if it not already created, otherwise open the
  // existing file.
  fd = BufFileOpenFileSet(MyLogicalRepWorker.stream_fileset, path, O_RDWR, true);
  if (fd === null) {
    fd = BufFileCreateFileSet(MyLogicalRepWorker.stream_fileset, path);
  }
  len = SubXactInfo.$size * subxact_data.nsubxacts;
  // Write the subxact count and subxact info
  BufFileWrite(fd, typed(subxact_data.nsubxacts$, "u32"), 4);
  BufFileWrite(fd, subxact_data.subxacts, len);
  BufFileClose(fd);
  // free the memory allocated for subxact info
  cleanup_subxact_info();
}

/**
 * subxact_info_read
 *   Restore information about subxacts of a streamed transaction.
 *
 * Read information about subxacts into the structure subxact_data that can be
 * used later.
 */
export function subxact_info_read(subid: Oid, xid: TransactionId): void {
  let len: number = 0;
  let fd: BufFile = null;
  let oldctx: MemoryContextData = null;
  const path = newBytes(1024);
  // If the subxact file doesn't exist that means we don't have any subxact
  // info.
  subxact_filename(path, subid, xid);
  fd = BufFileOpenFileSet(MyLogicalRepWorker.stream_fileset, path, O_RDONLY, true);
  if (fd === null) {
    return;
  }
  // read number of subxact items
  BufFileReadExact(fd, typed(subxact_data.nsubxacts$, "u32"), 4);
  len = SubXactInfo.$size * subxact_data.nsubxacts;
  // we keep the maximum as a power of 2
  subxact_data.nsubxacts_max = 1 << pg_ceil_log2_32(subxact_data.nsubxacts) >>> 0;
  // Allocate subxact information in the logical streaming context. We need
  // this information during the complete stream so that we can add the sub
  // transaction info to this. On stream stop we will flush this information
  // to the subxact file and reset the logical streaming context.
  oldctx = MemoryContextSwitchTo(LogicalStreamingContext);
  subxact_data.subxacts = SubXactInfo.palloc(SubXactInfo.$size * subxact_data.nsubxacts_max);
  MemoryContextSwitchTo(oldctx);
  if (len > 0) {
    BufFileReadExact(fd, subxact_data.subxacts, len);
  }
  BufFileClose(fd);
}

/**
 * subxact_info_add
 *   Add information about a subxact (offset in the main file).
 */
export function subxact_info_add(xid: TransactionId): void {
  let subxacts: SubXactInfo = subxact_data.subxacts;
  let i: bigint = 0n;
  // We must have a valid top level stream xid and a stream fd.
  // If the XID matches the toplevel transaction, we don't want to add it.
  if (stream_xid === xid) {
    return;
  }
  // In most cases we're checking the same subxact as we've already seen in
  // the last call, so make sure to ignore it (this change comes later).
  if (subxact_data.subxact_last === xid) {
    return;
  }
  // OK, remember we're processing this XID.
  subxact_data.subxact_last = xid;
  // Check if the transaction is already present in the array of subxact. We
  // intentionally scan the array from the tail, because we're likely adding
  // a change for the most recent subtransactions.
  //
  // XXX Can we rely on the subxact XIDs arriving in sorted order? That
  // would allow us to use binary search here.
  for (i = BigInt(subxact_data.nsubxacts); i > 0n; i--) {
    // found, so we're done
    if (SubXactInfo.at(subxacts, Number(BigInt.asIntN(64, i - 1n))).xid === xid) {
      return;
    }
  }
  // This is a new subxact, so we need to add it to the array.
  if (subxact_data.nsubxacts === 0) {
    let oldctx: MemoryContextData = null;
    subxact_data.nsubxacts_max = 128;
    // Allocate this memory for subxacts in per-stream context, see
    // subxact_info_read.
    oldctx = MemoryContextSwitchTo(LogicalStreamingContext);
    subxacts = SubXactInfo.palloc(SubXactInfo.$size * subxact_data.nsubxacts_max);
    MemoryContextSwitchTo(oldctx);
  } else if (subxact_data.nsubxacts === subxact_data.nsubxacts_max) {
    subxact_data.nsubxacts_max = Math.imul(subxact_data.nsubxacts_max, 2) >>> 0;
    subxacts = reallocOf(subxacts, SubXactInfo, SubXactInfo.$size * subxact_data.nsubxacts_max);
  }
  SubXactInfo.at(subxacts, subxact_data.nsubxacts).xid = xid;
  // Get the current offset of the stream file and store it as offset of
  // this subxact.
  BufFileTell(stream_fd, refAt(SubXactInfo.at(subxacts, subxact_data.nsubxacts), 4, "i32"), refAt(SubXactInfo.at(subxacts, subxact_data.nsubxacts), 8, "n64"));
  subxact_data.nsubxacts = (subxact_data.nsubxacts + 1) >>> 0;
  subxact_data.subxacts = subxacts;
}

/** format filename for file containing the info about subxacts */
export function subxact_filename(path: Ptr, subid: Oid, xid: TransactionId): void {
  pg_snprintf(path, MAXPGPATH, "%u-%u.subxacts", subid, xid);
}

/** format filename for file containing serialized changes */
export function changes_filename(path: Ptr, subid: Oid, xid: TransactionId): void {
  pg_snprintf(path, MAXPGPATH, "%u-%u.changes", subid, xid);
}

/**
 * stream_cleanup_files
 *   Cleanup files for a subscription / toplevel transaction.
 *
 * Remove files with serialized changes and subxact info for a particular
 * toplevel transaction. Each subscription has a separate set of files
 * for any toplevel transaction.
 */
export function stream_cleanup_files(subid: Oid, xid: TransactionId): void {
  const path = newBytes(1024);
  // Delete the changes file.
  changes_filename(path, subid, xid);
  BufFileDeleteFileSet(MyLogicalRepWorker.stream_fileset, path, false);
  // Delete the subxact file, if it exists.
  subxact_filename(path, subid, xid);
  BufFileDeleteFileSet(MyLogicalRepWorker.stream_fileset, path, true);
}

/**
 * stream_open_file
 *   Open a file that we'll use to serialize changes for a toplevel
 * transaction.
 *
 * Open a file for streamed changes from a toplevel transaction identified
 * by stream_xid (global variable). If it's the first chunk of streamed
 * changes for this transaction, create the buffile, otherwise open the
 * previously created file.
 */
export function stream_open_file(subid: Oid, xid: TransactionId, first_segment: boolean): void {
  let oldcxt: MemoryContextData = null;
  const path = newBytes(1024);
  changes_filename(path, subid, xid);
  elog(14, $c, 5522, 'stream_open_file')?.("opening file \"%s\" for streamed changes", path);
  // Create/open the buffiles under the logical streaming context so that we
  // have those files until stream stop.
  oldcxt = MemoryContextSwitchTo(LogicalStreamingContext);
  // If this is the first streamed segment, create the changes file.
  // Otherwise, just open the file for writing, in append mode.
  if (first_segment) {
    stream_fd = BufFileCreateFileSet(MyLogicalRepWorker.stream_fileset, path);
  } else {
    // Open the file and seek to the end of the file because we always
    // append the changes file.
    stream_fd = BufFileOpenFileSet(MyLogicalRepWorker.stream_fileset, path, O_RDWR, false);
    BufFileSeek(stream_fd, 0, 0, SEEK_END);
  }
  MemoryContextSwitchTo(oldcxt);
}

/**
 * stream_close_file
 *   Close the currently open file with streamed changes.
 */
export function stream_close_file(): void {
  BufFileClose(stream_fd);
  stream_fd = null;
}

/**
 * stream_write_change
 *   Serialize a change to a file for the current toplevel transaction.
 *
 * The change is serialized in a simple format, with length (not including
 * the length), action code (identifying the message type) and message
 * contents (without the subxact TransactionId value).
 */
export function stream_write_change(action_in: number, s: StringInfoData): void {
  const action = byteBox(action_in);
  const len = scalarBox("i32", 0);
  // total on-disk size, including the action type character
  len[0] = s.len - s.cursor + 1 | 0;
  // first write the size
  BufFileWrite(stream_fd, typed(len, "i32"), 4);
  // then the action
  BufFileWrite(stream_fd, action, 1);
  // and finally the remaining part of the buffer (after the XID)
  len[0] = s.len - s.cursor;
  BufFileWrite(stream_fd, s.data.$add(s.cursor), len[0]);
}

/**
 * stream_open_and_write_change
 *   Serialize a message to a file for the given transaction.
 *
 * This function is similar to stream_write_change except that it will open the
 * target file if not already before writing the message and close the file at
 * the end.
 */
export function stream_open_and_write_change(xid: TransactionId, action: number, s: StringInfoData): void {
  if (stream_fd === null) {
    stream_start_internal(xid, false);
  }
  stream_write_change(action, s);
  stream_stop_internal(xid);
}

/**
 * Sets streaming options including replication slot name and origin start
 * position. Workers need these options for logical replication.
 */
export function set_stream_options(options: WalRcvStreamOptions, slotname: Ptr, origin_startpos: Arr<XLogRecPtr>): void {
  let server_version: number = 0;
  options.logical = true;
  options.startpoint = origin_startpos[0];
  options.slotname = slotname;
  server_version = WalReceiverFunctions.walrcv_server_version(LogRepWorkerWalRcvConn);
  options.proto.logical.proto_version = (server_version >= 160000 ? LOGICALREP_PROTO_STREAM_PARALLEL_VERSION_NUM : server_version >= 150000 ? LOGICALREP_PROTO_TWOPHASE_VERSION_NUM : server_version >= 140000 ? LOGICALREP_PROTO_STREAM_VERSION_NUM : LOGICALREP_PROTO_VERSION_NUM) >>> 0;
  options.proto.logical.publication_names = MySubscription.publications;
  options.proto.logical.binary = MySubscription.binary;
  // Assign the appropriate option value for streaming option according to
  // the 'streaming' mode and the publisher's ability to support that mode.
  if (server_version >= 160000 && MySubscription.stream === LOGICALREP_STREAM_PARALLEL) {
    options.proto.logical.streaming_str = $("parallel");
    MyLogicalRepWorker.parallel_apply = true;
  } else if (server_version >= 140000 && MySubscription.stream !== LOGICALREP_STREAM_OFF) {
    options.proto.logical.streaming_str = $("on");
    MyLogicalRepWorker.parallel_apply = false;
  } else {
    options.proto.logical.streaming_str = null;
    MyLogicalRepWorker.parallel_apply = false;
  }
  options.proto.logical.twophase = false;
  options.proto.logical.origin = pstrdup(MySubscription.origin);
}

/** Cleanup the memory for subxacts and reset the related variables. */
export function cleanup_subxact_info(): void {
  if (subxact_data.subxacts) {
    pfree(subxact_data.subxacts);
  }
  subxact_data.subxacts = null;
  subxact_data.subxact_last = InvalidTransactionId;
  subxact_data.nsubxacts = 0;
  subxact_data.nsubxacts_max = 0;
}

/**
 * Common function to run the apply loop with error handling. Disable the
 * subscription, if necessary.
 *
 * Note that we don't handle FATAL errors which are probably because
 * of system resource error and are not repeatable.
 */
export function start_apply(origin_startpos: XLogRecPtr): void {
  const $ctx1 = tryStart();
  try {
    {
      LogicalRepApplyLoop(origin_startpos);
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // Reset the origin state to prevent the advancement of origin
      // progress if we fail to apply. Otherwise, this will result in
      // transaction loss as that transaction won't be sent again by the
      // server.
      replorigin_xact_clear(true);
      if (MySubscription.disableonerr) {
        DisableSubscriptionAndExit();
      } else {
        // Report the worker failed while applying changes. Abort the
        // current transaction so that the stats message is sent in an
        // idle state.
        AbortOutOfAnyTransaction();
        pgstat_report_subscription_error(MySubscription.oid);
        throw rethrow();
      }
    }
  }
  tryEnd($ctx1);
}

/**
 * Runs the leader apply worker.
 *
 * It sets up replication origin, streaming options and then starts streaming.
 */
export function run_apply_worker(): void {
  const origin_startpos = [InvalidXLogRecPtr];
  let slotname: Ptr = null;
  let originid: ReplOriginId = 0;
  const startpointTLI = [0];
  const err = [null] as Arr<Ptr>;
  let must_use_password: boolean = false;
  slotname = MySubscription.slotname;
  // This shouldn't happen if the subscription is enabled, but guard against
  // DDL bugs or manual catalog changes.  (libpqwalreceiver will crash if
  // slot is NULL.)
  if (slotname === null) {
    throw ereport(21, $c, 5748, 'run_apply_worker')(errcode(325), errmsg("subscription has no replication slot set"));
  }
  const originname = newBytes(64);
  // Setup replication origin tracking.
  ReplicationOriginNameForLogicalRep(MySubscription.oid, InvalidOid, originname, 64);
  StartTransactionCommand();
  originid = replorigin_by_name(originname, true);
  if (originid === 0) {
    originid = replorigin_create(originname);
  }
  replorigin_session_setup(originid, 0);
  replorigin_xact_state.origin = originid;
  origin_startpos[0] = replorigin_session_get_progress(false);
  CommitTransactionCommand();
  // Is the use of a password mandatory?
  must_use_password = MySubscription.passwordrequired && !MySubscription.ownersuperuser;
  LogRepWorkerWalRcvConn = WalReceiverFunctions.walrcv_connect(MySubscriptionConninfo, true, true, must_use_password, MySubscription.name, err);
  if (LogRepWorkerWalRcvConn === null) {
    throw ereport(21, $c, 5773, 'run_apply_worker')(errcode(100663808), errmsg("apply worker for subscription \"%s\" could not connect to the publisher: %s", MySubscription.name, err[0]));
  }
  // We don't really use the output identify_system for anything but it does
  // some initializations on the upstream so let's still call it.
  WalReceiverFunctions.walrcv_identify_system(LogRepWorkerWalRcvConn, startpointTLI, null);
  // If retain_dead_tuples is enabled, verify that the publisher is
  // suitable, that is, it runs a version that supports the feature and is
  // not in recovery. This is the authoritative check. Although the same
  // validation is performed opportunistically at DDL time, the publisher's
  // version or recovery status may have changed since then, for example
  // after a failover.
  if (MySubscription.retaindeadtuples) {
    StartTransactionCommand();
    CheckPubDeadTupleRetention(LogRepWorkerWalRcvConn);
    CommitTransactionCommand();
  }
  set_apply_error_context_origin(originname);
  const options = new WalRcvStreamOptions();
  set_stream_options(options, slotname, origin_startpos);
  // Even when the two_phase mode is requested by the user, it remains as
  // the tri-state PENDING until all tablesyncs have reached READY state.
  // Only then, can it become ENABLED.
  //
  // Note: If the subscription has no tables then leave the state as
  // PENDING, which allows ALTER SUBSCRIPTION ... REFRESH PUBLICATION to
  // work.
  if (MySubscription.twophasestate === LOGICALREP_TWOPHASE_STATE_PENDING && AllTablesyncsReady()) {
    // Start streaming with two_phase enabled
    options.proto.logical.twophase = true;
    WalReceiverFunctions.walrcv_startstreaming(LogRepWorkerWalRcvConn, options);
    StartTransactionCommand();
    // Updating pg_subscription might involve TOAST table access, so
    // ensure we have a valid snapshot.
    PushActiveSnapshot(GetTransactionSnapshot());
    UpdateTwoPhaseState(MySubscription.oid, LOGICALREP_TWOPHASE_STATE_ENABLED);
    MySubscription.twophasestate = LOGICALREP_TWOPHASE_STATE_ENABLED;
    PopActiveSnapshot();
    CommitTransactionCommand();
  } else {
    WalReceiverFunctions.walrcv_startstreaming(LogRepWorkerWalRcvConn, options);
  }
  ereport(14, $c, 5837, 'run_apply_worker')?.(errmsg_internal("logical replication apply worker for subscription \"%s\" two_phase is %s", MySubscription.name, MySubscription.twophasestate === 100 /* 'd' */ ? $("DISABLED") : MySubscription.twophasestate === 112 /* 'p' */ ? $("PENDING") : MySubscription.twophasestate === 101 /* 'e' */ ? $("ENABLED") : $("?")));
  // Run the main loop.
  start_apply(origin_startpos[0]);
}

/**
 * Common initialization for leader apply worker, parallel apply worker,
 * tablesync worker and sequencesync worker.
 *
 * Initialize the database connection, in-memory subscription and necessary
 * config options.
 */
export function InitializeLogRepWorker(): void {
  // Run as replica session replication role.
  SetConfigOption($("session_replication_role"), $("replica"), PGC_SUSET, PGC_S_OVERRIDE);
  // Connect to our database.
  BackgroundWorkerInitializeConnectionByOid(MyLogicalRepWorker.dbid, MyLogicalRepWorker.userid, 0);
  // Set always-secure search path, so malicious users can't redirect user
  // code (e.g. pg_index.indexprs).
  SetConfigOption($("search_path"), $(""), PGC_SUSET, PGC_S_OVERRIDE);
  ApplyContext = AllocSetContextCreateInternal(TopMemoryContext, $("ApplyContext"), 0, 8192, 8388608);
  StartTransactionCommand();
  // Lock the subscription to prevent it from being concurrently dropped,
  // then re-verify its existence. After the initialization, the worker will
  // be terminated gracefully if the subscription is dropped.
  LockSharedObject(SubscriptionRelationId, MyLogicalRepWorker.subid, 0, AccessShareLock);
  MySubscription = GetSubscription(MyLogicalRepWorker.subid, true);
  if (MySubscription) {
    MemoryContextSetParent(MySubscription.cxt, ApplyContext);
  } else {
    ereport(15, $c, 5896, 'InitializeLogRepWorker')?.(errmsg("logical replication worker for subscription %u will not start because the subscription was removed during startup", MyLogicalRepWorker.subid));
    // Ensure we remove no-longer-useful entry for worker's start time
    if (am_leader_apply_worker()) {
      ApplyLauncherForgetWorkerStartTime(MyLogicalRepWorker.subid);
    }
    proc_exit(0);
  }
  if (!MySubscription.enabled) {
    ereport(15, $c, 5909, 'InitializeLogRepWorker')?.(errmsg("logical replication worker for subscription \"%s\" will not start because the subscription was disabled during startup", MySubscription.name));
    apply_worker_exit();
  }
  // May raise error for server-based subscriptions, so build conninfo after
  // checking that the subscription is enabled. Build in transaction context
  // and copy to ApplyContext.
  MySubscriptionConninfo = MemoryContextStrdup(ApplyContext, SubscriptionConninfo(MySubscription));
  MySubscriptionValid = true;
  // Restart the worker if retain_dead_tuples was enabled during startup.
  //
  // At this point, the replication slot used for conflict detection might
  // not exist yet, or could be dropped soon if the launcher perceives
  // retain_dead_tuples as disabled. To avoid unnecessary tracking of
  // oldest_nonremovable_xid when the slot is absent or at risk of being
  // dropped, a restart is initiated.
  //
  // The oldest_nonremovable_xid should be initialized only when the
  // subscription's retention is active before launching the worker. See
  // logicalrep_worker_launch.
  if (am_leader_apply_worker() && MySubscription.retaindeadtuples && MySubscription.retentionactive && MyLogicalRepWorker.oldest_nonremovable_xid === 0) {
    ereport(15, $c, 5945, 'InitializeLogRepWorker')?.(errmsg("logical replication worker for subscription \"%s\" will restart because the option %s was enabled during startup", MySubscription.name, "retain_dead_tuples"));
    apply_worker_exit();
  }
  // Setup synchronous commit according to the user's wishes
  SetConfigOption($("synchronous_commit"), MySubscription.synccommit, PGC_BACKEND, PGC_S_OVERRIDE);
  // Change wal_receiver_timeout according to the user's wishes
  set_wal_receiver_timeout();
  // Keep us informed about subscription or role changes. Note that the
  // role's superuser privilege can be revoked.
  CacheRegisterSyscacheCallback(SUBSCRIPTIONOID, subscription_change_cb, 0);
  // Changes to foreign servers may affect subscriptions using SERVER.
  CacheRegisterSyscacheCallback(FOREIGNSERVEROID, subscription_change_cb, 0);
  // Changes to user mappings may affect subscriptions using SERVER.
  CacheRegisterSyscacheCallback(USERMAPPINGOID, subscription_change_cb, 0);
  // Changes to FDW connection_function may affect subscriptions using
  // SERVER.
  CacheRegisterSyscacheCallback(FOREIGNDATAWRAPPEROID, subscription_change_cb, 0);
  CacheRegisterSyscacheCallback(AUTHOID, subscription_change_cb, 0);
  if (am_tablesync_worker()) {
    ereport(15, $c, 5988, 'InitializeLogRepWorker')?.(errmsg("logical replication table synchronization worker for subscription \"%s\", table \"%s\" has started", MySubscription.name, get_rel_name(MyLogicalRepWorker.relid)));
  } else if (am_sequencesync_worker()) {
    ereport(15, $c, 5993, 'InitializeLogRepWorker')?.(errmsg("logical replication sequence synchronization worker for subscription \"%s\" has started", MySubscription.name));
  } else {
    ereport(15, $c, 5997, 'InitializeLogRepWorker')?.(errmsg("logical replication apply worker for subscription \"%s\" has started", MySubscription.name));
  }
  CommitTransactionCommand();
  // Register a callback to reset the origin state before aborting any
  // pending transaction during shutdown (see ShutdownPostgres()). This will
  // avoid origin advancement for an incomplete transaction which could
  // otherwise lead to its loss as such a transaction won't be sent by the
  // server again.
  //
  // Note that even a LOG or DEBUG statement placed after setting the origin
  // state may process a shutdown signal before committing the current apply
  // operation. So, it is important to register such a callback here.
  //
  // Register this callback here to ensure that all types of logical
  // replication workers that set up origins and apply remote transactions
  // are protected.
  before_shmem_exit(on_exit_clear_xact_state, 0);
}

/** Callback on exit to clear transaction-level replication origin state. */
export function on_exit_clear_xact_state(code: number, arg: Datum): void {
  replorigin_xact_clear(true);
}

/** Common function to setup the leader apply, tablesync and sequencesync worker. */
export function SetupApplyOrSyncWorker(worker_slot: number): void {
  // Attach to slot
  logicalrep_worker_attach(worker_slot);
  // Setup signal handling
  pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
  BackgroundWorkerUnblockSignals();
  // We don't currently need any ResourceOwner in a walreceiver process, but
  // if we did, we could call CreateAuxProcessResourceOwner here.
  // Initialise stats to a sanish value
  if (am_sequencesync_worker()) {
    MyLogicalRepWorker.last_send_time = MyLogicalRepWorker.last_recv_time = MyLogicalRepWorker.reply_time = 0n;
  } else {
    MyLogicalRepWorker.last_send_time = MyLogicalRepWorker.last_recv_time = MyLogicalRepWorker.reply_time = GetCurrentTimestamp();
  }
  // Load the libpq-specific functions
  load_file($("libpqwalreceiver"), false);
  InitializeLogRepWorker();
  // Setup callback for syscache so that we know when something changes in
  // the subscription relation state.
  CacheRegisterSyscacheCallback(SUBSCRIPTIONRELMAP, InvalidateSyncingRelStates, 0);
}

/** Logical Replication Apply worker entry point */
export function ApplyWorkerMain(main_arg: Datum): void {
  const worker_slot: number = DatumGetInt32(main_arg);
  InitializingApplyWorker = true;
  SetupApplyOrSyncWorker(worker_slot);
  InitializingApplyWorker = false;
  run_apply_worker();
  proc_exit(0);
}

/**
 * After error recovery, disable the subscription in a new transaction
 * and exit cleanly.
 */
export function DisableSubscriptionAndExit(): void {
  // Emit the error message, and recover from the error state to an idle
  // state
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  EmitErrorReport();
  AbortOutOfAnyTransaction();
  FlushErrorState();
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  // Report the worker failed during sequence synchronization, table
  // synchronization, or apply.
  pgstat_report_subscription_error(MyLogicalRepWorker.subid);
  // Disable the subscription
  StartTransactionCommand();
  // Updating pg_subscription might involve TOAST table access, so ensure we
  // have a valid snapshot.
  PushActiveSnapshot(GetTransactionSnapshot());
  DisableSubscription(MySubscription.oid);
  PopActiveSnapshot();
  CommitTransactionCommand();
  // Ensure we remove no-longer-useful entry for worker's start time
  if (am_leader_apply_worker()) {
    ApplyLauncherForgetWorkerStartTime(MyLogicalRepWorker.subid);
  }
  // Notify the subscription has been disabled and exit
  ereport(15, $c, 6138, 'DisableSubscriptionAndExit')?.(errmsg("subscription \"%s\" has been disabled because of an error", MySubscription.name));
  // Skip the track_commit_timestamp check when disabling the worker due to
  // an error, as verifying commit timestamps is unnecessary in this
  // context.
  CheckSubDeadTupleRetention(false, true, WARNING, MySubscription.retaindeadtuples, MySubscription.retentionactive, false);
  proc_exit(0);
}

/** Is current process a logical replication worker? */
export function IsLogicalWorker(): boolean {
  return MyLogicalRepWorker !== null;
}

/** Is current process a logical replication parallel apply worker? */
export function IsLogicalParallelApplyWorker(): boolean {
  return IsLogicalWorker() && am_parallel_apply_worker();
}

/**
 * Start skipping changes of the transaction if the given LSN matches the
 * LSN specified by subscription's skiplsn.
 */
export function maybe_start_skipping_changes(finish_lsn: XLogRecPtr): void {
  // Quick return if it's not requested to skip this transaction. This
  // function is called for every remote transaction and we assume that
  // skipping the transaction is not used often.
  if (MySubscription.skiplsn === 0 || MySubscription.skiplsn !== finish_lsn) {
    return;
  }
  // Start skipping all changes of this transaction
  skip_xact_finish_lsn = finish_lsn;
  ereport(15, $c, 6195, 'maybe_start_skipping_changes')?.(errmsg("logical replication starts skipping transaction at LSN %X/%08X", shr64(skip_xact_finish_lsn, 32) >>> 0, skip_xact_finish_lsn >>> 0));
}

/** Stop skipping changes by resetting skip_xact_finish_lsn if enabled. */
export function stop_skipping_changes(): void {
  if (skip_xact_finish_lsn === 0) {
    return;
  }
  ereport(15, $c, 6209, 'stop_skipping_changes')?.(errmsg("logical replication completed skipping transaction at LSN %X/%08X", shr64(skip_xact_finish_lsn, 32) >>> 0, skip_xact_finish_lsn >>> 0));
  // Stop skipping changes
  skip_xact_finish_lsn = InvalidXLogRecPtr;
}

/**
 * Clear subskiplsn of pg_subscription catalog.
 *
 * finish_lsn is the transaction's finish LSN that is used to check if the
 * subskiplsn matches it. If not matched, we raise a warning when clearing the
 * subskiplsn in order to inform users for cases e.g., where the user mistakenly
 * specified the wrong subskiplsn.
 */
export function clear_subscription_skip_lsn(finish_lsn: XLogRecPtr): void {
  let rel: RelationData = null;
  let subform: FormData_pg_subscription = null;
  let tup: HeapTupleData = null;
  const myskiplsn: XLogRecPtr = MySubscription.skiplsn;
  let started_tx: boolean = false;
  if (myskiplsn === 0 || am_parallel_apply_worker()) {
    return;
  }
  if (!IsTransactionState()) {
    StartTransactionCommand();
    started_tx = true;
  }
  // Updating pg_subscription might involve TOAST table access, so ensure we
  // have a valid snapshot.
  PushActiveSnapshot(GetTransactionSnapshot());
  // Protect subskiplsn of pg_subscription from being concurrently updated
  // while clearing it.
  LockSharedObject(SubscriptionRelationId, MySubscription.oid, 0, AccessShareLock);
  rel = table_open(SubscriptionRelationId, RowExclusiveLock);
  // Fetch the existing tuple.
  tup = SearchSysCacheCopy(SUBSCRIPTIONOID, ObjectIdGetDatum(MySubscription.oid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 6263, 'clear_subscription_skip_lsn')("subscription \"%s\" does not exist", MySubscription.name);
  }
  subform = FormData_pg_subscription.of(GETSTRUCT(tup));
  // Clear the subskiplsn. If the user has already changed subskiplsn before
  // clearing it we don't update the catalog and the replication origin
  // state won't get advanced. So in the worst case, if the server crashes
  // before sending an acknowledgment of the flush position the transaction
  // will be sent again and the user needs to set subskiplsn again. We can
  // reduce the possibility by logging a replication origin WAL record to
  // advance the origin LSN instead but there is no way to advance the
  // origin timestamp and it doesn't seem to be worth doing anything about
  // it since it's a very rare case.
  if (subform.subskiplsn === myskiplsn) {
    const values = newArray<Datum>(23, 0);
    fillAs(values, "datum", 0, 184);
    const nulls = newArray(23, false);
    fillAs(nulls, "bool", 0, 23);
    const replaces = newArray(23, false);
    fillAs(replaces, "bool", 0, 23);
    // reset subskiplsn
    values[Anum_pg_subscription_subskiplsn - 1] = LSNGetDatum(InvalidXLogRecPtr);
    replaces[Anum_pg_subscription_subskiplsn - 1] = true;
    tup = heap_modify_tuple(tup, rel.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(rel, tup.t_self, tup);
    if (myskiplsn !== finish_lsn) {
      ereport(19, $c, 6297, 'clear_subscription_skip_lsn')?.(errmsg("skip-LSN of subscription \"%s\" cleared", MySubscription.name), errdetail("Remote transaction's finish WAL location (LSN) %X/%08X did not match skip-LSN %X/%08X.", shr64(finish_lsn, 32) >>> 0, finish_lsn >>> 0, shr64(myskiplsn, 32) >>> 0, myskiplsn >>> 0));
    }
  }
  heap_freetuple(tup);
  table_close(rel, NoLock);
  PopActiveSnapshot();
  if (started_tx) {
    CommitTransactionCommand();
  }
}

/** Error callback to give more context info about the change being applied */
export function apply_error_callback(arg: any): void {
  const errarg: ApplyErrorCallbackArg = apply_error_callback_arg;
  if (apply_error_callback_arg.command === 0) {
    return;
  }
  if (errarg.rel === null) {
    if (errarg.remote_xid === 0) {
      errcontext_msg("processing remote data for replication origin \"%s\" during message type \"%s\"", errarg.origin_name, logicalrep_message_type(errarg.command));
    } else if (errarg.finish_lsn === 0) {
      errcontext_msg("processing remote data for replication origin \"%s\" during message type \"%s\" in transaction %u", errarg.origin_name, logicalrep_message_type(errarg.command), errarg.remote_xid);
    } else {
      errcontext_msg("processing remote data for replication origin \"%s\" during message type \"%s\" in transaction %u, finished at %X/%08X", errarg.origin_name, logicalrep_message_type(errarg.command), errarg.remote_xid, shr64(errarg.finish_lsn, 32) >>> 0, errarg.finish_lsn >>> 0);
    }
  } else {
    if (errarg.remote_attnum < 0) {
      if (errarg.finish_lsn === 0) {
        errcontext_msg("processing remote data for replication origin \"%s\" during message type \"%s\" for replication target relation \"%s.%s\" in transaction %u", errarg.origin_name, logicalrep_message_type(errarg.command), errarg.rel.nspname, errarg.rel.relname, errarg.remote_xid);
      } else {
        errcontext_msg("processing remote data for replication origin \"%s\" during message type \"%s\" for replication target relation \"%s.%s\" in transaction %u, finished at %X/%08X", errarg.origin_name, logicalrep_message_type(errarg.command), errarg.rel.nspname, errarg.rel.relname, errarg.remote_xid, shr64(errarg.finish_lsn, 32) >>> 0, errarg.finish_lsn >>> 0);
      }
    } else {
      if (errarg.finish_lsn === 0) {
        errcontext_msg("processing remote data for replication origin \"%s\" during message type \"%s\" for replication target relation \"%s.%s\" column \"%s\" in transaction %u", errarg.origin_name, logicalrep_message_type(errarg.command), errarg.rel.nspname, errarg.rel.relname, errarg.rel.attnames[errarg.remote_attnum], errarg.remote_xid);
      } else {
        errcontext_msg("processing remote data for replication origin \"%s\" during message type \"%s\" for replication target relation \"%s.%s\" column \"%s\" in transaction %u, finished at %X/%08X", errarg.origin_name, logicalrep_message_type(errarg.command), errarg.rel.nspname, errarg.rel.relname, errarg.rel.attnames[errarg.remote_attnum], errarg.remote_xid, shr64(errarg.finish_lsn, 32) >>> 0, errarg.finish_lsn >>> 0);
      }
    }
  }
}

/** Set transaction information of apply error callback */
export function set_apply_error_context_xact(xid: TransactionId, lsn: XLogRecPtr): void {
  apply_error_callback_arg.remote_xid = xid;
  apply_error_callback_arg.finish_lsn = lsn;
}

/** Reset all information of apply error callback */
export function reset_apply_error_context_info(): void {
  apply_error_callback_arg.command = 0;
  apply_error_callback_arg.rel = null;
  apply_error_callback_arg.remote_attnum = -1;
  set_apply_error_context_xact(InvalidTransactionId, InvalidXLogRecPtr);
}

/**
 * Request wakeup of the workers for the given subscription OID
 * at commit of the current transaction.
 *
 * This is used to ensure that the workers process assorted changes
 * as soon as possible.
 */
export function LogicalRepWorkersWakeupAtCommit(subid: Oid): void {
  let oldcxt: MemoryContextData = null;
  oldcxt = MemoryContextSwitchTo(TopTransactionContext);
  on_commit_wakeup_workers_subids = list_append_unique_oid(on_commit_wakeup_workers_subids, subid);
  MemoryContextSwitchTo(oldcxt);
}

/** Wake up the workers of any subscriptions that were changed in this xact. */
export function AtEOXact_LogicalRepWorkers(isCommit: boolean): void {
  if (isCommit && on_commit_wakeup_workers_subids !== null) {
    let lc: ListCell = null;
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
    for (let lc__state = { l: on_commit_wakeup_workers_subids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const subid: Oid = lc.oid_value;
      let workers: List = null;
      let lc2: ListCell = null;
      workers = logicalrep_workers_find(subid, true, false);
      for (let lc2__state = { l: workers, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const worker: LogicalRepWorker = LogicalRepWorker.of(lc2.ptr_value);
        logicalrep_worker_wakeup_ptr(worker);
      }
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
  }
  // The List storage will be reclaimed automatically in xact cleanup.
  on_commit_wakeup_workers_subids = null;
}

/** Allocate the origin name in long-lived context for error context message. */
export function set_apply_error_context_origin(originname: Ptr): void {
  apply_error_callback_arg.origin_name = MemoryContextStrdup(ApplyContext, originname);
}

/**
 * Return the action to be taken for the given transaction. See
 * TransApplyAction for information on each of the actions.
 *
 * *winfo is assigned to the destination parallel worker info when the leader
 * apply worker has to pass all the transaction's changes to the parallel
 * apply worker.
 */
export function get_transaction_apply_action(xid: TransactionId, winfo: Arr<ParallelApplyWorkerInfo>): number {
  winfo[0] = null;
  if (am_parallel_apply_worker()) {
    return TRANS_PARALLEL_APPLY;
  }
  // If we are processing this transaction using a parallel apply worker
  // then either we send the changes to the parallel worker or if the worker
  // is busy then serialize the changes to the file which will later be
  // processed by the parallel worker.
  winfo[0] = pa_find_worker(xid);
  if (winfo[0] !== null && winfo[0].serialize_changes) {
    return TRANS_LEADER_PARTIAL_SERIALIZE;
  } else if (winfo[0]) {
    return TRANS_LEADER_SEND_TO_PARALLEL;
  // If there is no parallel worker involved to process this transaction
  // then we either directly apply the change or serialize it to a file
  // which will later be applied when the transaction finish message is
  // processed.
  } else if (in_streamed_transaction) {
    return TRANS_LEADER_SERIALIZE;
  } else {
    return TRANS_LEADER_APPLY;
  }
}
