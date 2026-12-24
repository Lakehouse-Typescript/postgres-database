// sequencesync.c
//   PostgreSQL logical replication: sequence synchronization
//
// Copyright (c) 2025-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/sequencesync.c
//
// NOTES
//   This file contains code for sequence synchronization for
//   logical replication.
//
// Sequences requiring synchronization are tracked in the pg_subscription_rel
// catalog.
//
// Sequences to be synchronized will be added with state INIT when either of
// the following commands is executed:
// CREATE SUBSCRIPTION
// ALTER SUBSCRIPTION ... REFRESH PUBLICATION
//
// Executing the following command resets all sequences in the subscription to
// state INIT, triggering re-synchronization:
// ALTER SUBSCRIPTION ... REFRESH SEQUENCES
//
// The apply worker periodically scans pg_subscription_rel for sequences in
// INIT state. When such sequences are found, it spawns a sequencesync worker
// to handle synchronization.
//
// A single sequencesync worker is responsible for synchronizing all sequences.
// It begins by retrieving the list of sequences that are flagged for
// synchronization, i.e., those in the INIT state. These sequences are then
// processed in batches, allowing multiple entries to be synchronized within a
// single transaction. The worker fetches the current sequence values and page
// LSNs from the remote publisher, updates the corresponding sequences on the
// local subscriber, and finally marks each sequence as READY upon successful
// synchronization.
//
// Sequence state transitions follow this pattern:
//   INIT -> READY
//
// To avoid creating too many transactions, up to MAX_SEQUENCES_SYNC_PER_BATCH
// sequences are synchronized per transaction. The locks on the sequence
// relation will be periodically released at each transaction commit.
//
// XXX: We didn't choose launcher process to maintain the launch of sequencesync
// worker as it didn't have database connection to access the sequences from the
// pg_subscription_rel system catalog that need to be synchronized.
import { ScanKeyInit } from '../../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../../access/index/genam.ts';
import { table_close, table_open, try_table_open } from '../../access/table/table.ts';
import { AbortOutOfAnyTransaction, CommitTransactionCommand, StartTransactionCommand } from '../../access/transam/xact.ts';
import { GetSystemIdentifier } from '../../access/transam/xlog.ts';
import { pg_class_aclcheck } from '../../catalog/aclchk.ts';
import { UpdateSubscriptionRelState } from '../../catalog/pg_subscription.ts';
import { SetSequence } from '../../commands/sequence.ts';
import { ExecDropSingleTupleTableSlot, MakeSingleTupleTableSlot, TTSOpsMinimalTuple } from '../../executor/execTuples.ts';
import { lappend, lappend_int } from '../../nodes/list.ts';
import { ConfigReloadPending, set_ConfigReloadPending } from '../../postmaster/interrupt.ts';
import { MyLogicalRepWorker, logicalrep_sync_worker_count, logicalrep_worker_find } from './launcher.ts';
import { FetchRelationStates, FinishSyncWorker, launch_sync_worker } from './syncutils.ts';
import { ApplyContext, DisableSubscriptionAndExit, LogRepWorkerWalRcvConn, MySubscription, MySubscriptionConninfo, SetupApplyOrSyncWorker, maybe_reread_subscription, set_LogRepWorkerWalRcvConn } from './worker.ts';
import { WalReceiverFunctions } from '../walreceiver.ts';
import { LockSharedObject } from '../../storage/lmgr/lmgr.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { pgstat_report_stat } from '../../utils/activity/pgstat.ts';
import { pgstat_report_subscription_error } from '../../utils/activity/pgstat_subscription.ts';
import { quote_literal_cstr } from '../../utils/adt/quote.ts';
import { get_namespace_name } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheExists } from '../../utils/cache/syscache.ts';
import { errcode, errcontext_msg, errhint_plural, errmsg, errmsg_plural, error_context_stack, set_error_context_stack } from '../../utils/error/elog.ts';
import { GetUserId } from '../../utils/init/miscinit.ts';
import { RestoreUserContext, SwitchToUntrustedUser } from '../../utils/init/usercontext.ts';
import { SetConfigOption } from '../../utils/misc/guc.ts';
import { ProcessConfigFile } from '../../utils/misc/guc-file.ts';
import { pstrdup } from '../../utils/mmgr/mcxt.ts';
import { tuplestore_gettupleslot } from '../../utils/sort/tuplestore.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo, resetStringInfo } from '../../../common/stringinfo.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { RELKIND_SEQUENCE } from '../../../include/catalog/pg_class_d.ts';
import { FormData_pg_sequence } from '../../../include/catalog/pg_sequence.ts';
import { SubscriptionRelationId } from '../../../include/catalog/pg_subscription_d.ts';
import { FormData_pg_subscription_rel, LogicalRepSequenceInfo } from '../../../include/catalog/pg_subscription_rel.ts';
import { Anum_pg_subscription_rel_srsubid, Anum_pg_subscription_rel_srsubstate, SUBREL_STATE_INIT, SUBREL_STATE_READY, SubscriptionRelRelationId } from '../../../include/catalog/pg_subscription_rel_d.ts';
import { BOOLOID, INT4OID, INT8OID, LSNOID, OIDOID } from '../../../include/catalog/pg_type_d.ts';
import { SEQRELID, SUBSCRIPTIONRELMAP } from '../../../include/catalog/syscache_ids.ts';
import { slot_getattr } from '../../../include/executor/tuptable.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { ACL_UPDATE } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth } from '../../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { WALRCV_OK_TUPLES } from '../../../include/replication/walreceiver.ts';
import { walrcv_clear_result } from '../../../include/replication/walreceiver.inline.ts';
import { WORKERTYPE_SEQUENCESYNC } from '../../../include/replication/worker_internal.ts';
import { AccessShareLock, NoLock, RowExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { LWLockPadded, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { ErrorContextCallback } from '../../../include/utils/elog.ts';
import { F_CHAREQ, F_OIDEQ } from '../../../include/utils/fmgroids.ts';
import { PGC_SIGHUP, PGC_SUSET, PGC_S_OVERRIDE } from '../../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { DatumGetLSN } from '../../../include/utils/pg_lsn.inline.ts';
import { UserContext } from '../../../include/utils/usercontext.ts';
import { $, Arr, Datum, Ptr, allocArray, firstOf, refAt } from '../../../runtime/c.ts';
import { CharGetDatum, DatumGetBool, DatumGetInt32, DatumGetInt64, DatumGetObjectId, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { WalReceiverConn } from '../libpqwalreceiver/libpqwalreceiver.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { WalRcvExecResult } from '../../../include/replication/walreceiver.ts';
import type { LogicalRepWorker } from '../../../include/replication/worker_internal.ts';
import type { AclResult } from '../../../include/utils/acl.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const MAX_SEQUENCES_SYNC_PER_BATCH = 100;
export const COPYSEQ_SUCCESS: number = 0;
export const COPYSEQ_MISMATCH: number = 1;
export const COPYSEQ_SUBSCRIBER_INSUFFICIENT_PERM: number = 2;
export const COPYSEQ_PUBLISHER_INSUFFICIENT_PERM: number = 3;
export const COPYSEQ_SKIPPED: number = 4;
export const COPYSEQ_NOT_SUBSCRIBED: number = 5;

export type CopySeqResult = number;

/** For error reports. */
const $c = 'sequencesync.c';

export let seqinfos: List = null;
export function set_seqinfos(v: List): List { return (seqinfos = v); }

/**
 * Apply worker determines if sequence synchronization is needed.
 *
 * Start a sequencesync worker if one is not already running. The active
 * sequencesync worker will handle all pending sequence synchronization. If any
 * sequences remain unsynchronized after it exits, a new worker can be started
 * in the next iteration.
 */
export function ProcessSequencesForSync(): void {
  let sequencesync_worker: LogicalRepWorker = null;
  let nsyncworkers: number = 0;
  const has_pending_sequences = [false];
  const started_tx = [false];
  FetchRelationStates(null, has_pending_sequences, started_tx);
  if (started_tx[0]) {
    CommitTransactionCommand();
    pgstat_report_stat(true);
  }
  if (!has_pending_sequences[0]) {
    return;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
  // Check if there is a sequencesync worker already running?
  sequencesync_worker = logicalrep_worker_find(WORKERTYPE_SEQUENCESYNC, MyLogicalRepWorker.subid, InvalidOid, true);
  if (sequencesync_worker) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
    return;
  }
  // Count running sync workers for this subscription, while we have the
  // lock.
  nsyncworkers = logicalrep_sync_worker_count(MyLogicalRepWorker.subid);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
  // It is okay to read/update last_seqsync_start_time here in apply worker
  // as we have already ensured that sync worker doesn't exist.
  launch_sync_worker(WORKERTYPE_SEQUENCESYNC, nsyncworkers, InvalidOid, refAt(MyLogicalRepWorker, 136, "i64"));
}

/**
 * get_sequences_string
 *
 * Build a comma-separated string of schema-qualified sequence names
 * for the given list of sequence indexes.
 */
export function get_sequences_string(seqindexes: List, buf: StringInfoData): void {
  resetStringInfo(buf);
  {
    let seqidx: number = 0;
    let seqidx__outerloop: number = 1;
    for (; seqidx__outerloop; seqidx__outerloop = 0) {
      for (let seqidx__state = { l: seqindexes, i: 0 } as ForEachState; seqidx__state.l !== null && seqidx__state.i < seqidx__state.l.length && (seqidx = ListCell.at(seqidx__state.l.elements, seqidx__state.i).int_value, true); seqidx__state.i++) {
        const seqinfo: LogicalRepSequenceInfo = list_nth(seqinfos, seqidx);
        if (buf.len > 0) {
          appendStringInfoString(buf, $(", "));
        }
        appendStringInfo(buf, "\"%s.%s\"", seqinfo.nspname, seqinfo.seqname);
      }
    }
  }
}

/**
 * Error callback to give more context info about the sequence being
 * synchronized.
 */
export function sequence_sync_error_callback(arg: any): void {
  const seqinfo: LogicalRepSequenceInfo = arg[0];
  if (seqinfo === null) {
    return;
  }
  errcontext_msg("synchronizing sequence \"%s.%s\" for subscription \"%s\"", seqinfo.nspname, seqinfo.seqname, MySubscription.name);
}

/**
 * report_sequence_errors
 *
 * Report discrepancies found during sequence synchronization between
 * the publisher and subscriber. Emits warnings for:
 * a) mismatched definitions or concurrent rename
 * b) insufficient privileges on the subscriber
 * c) insufficient privileges on the publisher
 * d) missing sequences on the publisher
 * Then raises an ERROR to indicate synchronization failure.
 */
export function report_sequence_errors(mismatched_seqs_idx: List, sub_insuffperm_seqs_idx: List, pub_insuffperm_seqs_idx: List, missing_seqs_idx: List): void {
  // Quick exit if there are no errors to report
  if (mismatched_seqs_idx === null && sub_insuffperm_seqs_idx === null && pub_insuffperm_seqs_idx === null && missing_seqs_idx === null) {
    return;
  }
  const seqstr = new StringInfoData();
  initStringInfo(seqstr);
  if (mismatched_seqs_idx) {
    get_sequences_string(mismatched_seqs_idx, seqstr);
    ereport(19, $c, 211, 'report_sequence_errors')?.(errcode(325), errmsg_plural($("mismatched or renamed sequence on subscriber (%s)"), $("mismatched or renamed sequences on subscriber (%s)"), list_length(mismatched_seqs_idx), seqstr.data));
  }
  if (sub_insuffperm_seqs_idx) {
    get_sequences_string(sub_insuffperm_seqs_idx, seqstr);
    // With run_as_owner enabled, sequence synchronization runs as the
    // subscription owner, so a missing UPDATE privilege should be granted
    // to that role. Otherwise, the worker switches to the sequence owner
    // before checking privileges, so no useful GRANT hint can be
    // provided.
    ereport(19, $c, 230, 'report_sequence_errors')?.(errcode(325), errmsg_plural($("insufficient privileges on subscriber sequence (%s)"), $("insufficient privileges on subscriber sequences (%s)"), list_length(sub_insuffperm_seqs_idx), seqstr.data), MySubscription.runasowner ? errhint_plural($("Grant UPDATE on the sequence to the subscription owner on the subscriber."), $("Grant UPDATE on the sequences to the subscription owner on the subscriber."), list_length(sub_insuffperm_seqs_idx)) : 0);
  }
  if (pub_insuffperm_seqs_idx) {
    get_sequences_string(pub_insuffperm_seqs_idx, seqstr);
    ereport(19, $c, 247, 'report_sequence_errors')?.(errcode(325), errmsg_plural($("insufficient privileges on publisher sequence (%s)"), $("insufficient privileges on publisher sequences (%s)"), list_length(pub_insuffperm_seqs_idx), seqstr.data), errhint_plural($("Grant SELECT on the sequence to the role used for the replication connection on the publisher."), $("Grant SELECT on the sequences to the role used for the replication connection on the publisher."), list_length(pub_insuffperm_seqs_idx)));
  }
  if (missing_seqs_idx) {
    get_sequences_string(missing_seqs_idx, seqstr);
    ereport(19, $c, 263, 'report_sequence_errors')?.(errcode(325), errmsg_plural($("missing sequence on publisher (%s)"), $("missing sequences on publisher (%s)"), list_length(missing_seqs_idx), seqstr.data));
  }
  throw ereport(21, $c, 271, 'report_sequence_errors')(errcode(325), errmsg("logical replication sequence synchronization failed for subscription \"%s\"", MySubscription.name));
}

/**
 * get_and_validate_seq_info
 *
 * Extracts remote sequence information from the tuple slot received from the
 * publisher, and validates it against the corresponding local sequence
 * definition.
 */
export function get_and_validate_seq_info(slot: TupleTableSlot, sequence_rel: Arr<RelationData>, seqinfo: Arr<LogicalRepSequenceInfo>, seqidx: Arr<number>): number {
  const isnull = [false];
  let col: number = 0;
  let datum: Datum = 0;
  let remote_has_select_priv: boolean = false;
  let remote_typid: Oid = 0;
  let remote_start: bigint = 0n;
  let remote_increment: bigint = 0n;
  let remote_min: bigint = 0n;
  let remote_max: bigint = 0n;
  let remote_cycle: boolean = false;
  let result: number = COPYSEQ_SUCCESS;
  let tup: HeapTupleData = null;
  let local_seq: FormData_pg_sequence = null;
  let seqinfo_local: LogicalRepSequenceInfo = null;
  seqidx[0] = DatumGetInt32(slot_getattr(slot, ++col, isnull));
  // The publisher only echoes back an index that we put in the VALUES list,
  // so this should always identify an entry of seqinfos. Check it anyway
  // before using it as a list subscript, since list_nth() does not
  // bounds-check on non-assert builds and we would then write the remote
  // sequence state through a pointer fetched from beyond the list.
  //
  // This only keeps the subscript inside the list. An index that is wrong
  // but still in range is not detected, and cannot be; the sequence it
  // points at then receives another sequence's data. That is the same kind
  // of damage as the publisher reporting a wrong value in any other column,
  // and is likewise beyond what we can check.
  if (seqidx[0] < 0 || seqidx[0] >= list_length(seqinfos)) {
    throw elog(21, $c, 320, 'get_and_validate_seq_info')("invalid sequence index %d received from the publisher", seqidx[0]);
  }
  // Identify the corresponding local sequence for the given index.
  seqinfo[0] = seqinfo_local = list_nth(seqinfos, seqidx[0]);
  // has_sequence_privilege() itself returns NULL, rather than false, when
  // the sequence has been dropped concurrently after it was identified in
  // the catalog snapshot (see has_sequence_privilege_id()). Treat that as a
  // missing sequence on the publisher.
  datum = slot_getattr(slot, ++col, isnull);
  if (isnull[0]) {
    return COPYSEQ_SKIPPED;
  }
  remote_has_select_priv = DatumGetBool(datum);
  // The remote sequence state can be NULL if the publisher lacks the
  // required privileges or if the sequence was dropped concurrently after
  // it was identified in the catalog snapshot (see pg_get_sequence_data()).
  datum = slot_getattr(slot, ++col, isnull);
  if (isnull[0]) {
    // The sequence was dropped concurrently after it was identified in
    // the catalog snapshot. Treat it as skipped (and, since it no longer
    // exists on the publisher, ultimately missing).
    if (remote_has_select_priv) {
      return COPYSEQ_SKIPPED;
    }
    // The publisher lacks the SELECT privilege required by
    // pg_get_sequence_data(). Since has_sequence_privilege() returned
    // false, not NULL, do not classify this sequence as missing on the
    // publisher.
    seqinfo_local.found_on_pub = true;
    return COPYSEQ_PUBLISHER_INSUFFICIENT_PERM;
  }
  seqinfo_local.last_value = DatumGetInt64(datum);
  seqinfo_local.is_called = DatumGetBool(slot_getattr(slot, ++col, isnull));
  seqinfo_local.page_lsn = DatumGetLSN(slot_getattr(slot, ++col, isnull));
  remote_typid = DatumGetObjectId(slot_getattr(slot, ++col, isnull));
  remote_start = DatumGetInt64(slot_getattr(slot, ++col, isnull));
  remote_increment = DatumGetInt64(slot_getattr(slot, ++col, isnull));
  remote_min = DatumGetInt64(slot_getattr(slot, ++col, isnull));
  remote_max = DatumGetInt64(slot_getattr(slot, ++col, isnull));
  remote_cycle = DatumGetBool(slot_getattr(slot, ++col, isnull));
  // Sanity check
  seqinfo_local.found_on_pub = true;
  sequence_rel[0] = try_table_open(seqinfo_local.localrelid, RowExclusiveLock);
  // Sequence was concurrently dropped?
  if (sequence_rel[0] === null) {
    return COPYSEQ_SKIPPED;
  }
  tup = SearchSysCache1(SEQRELID, ObjectIdGetDatum(seqinfo_local.localrelid));
  // Sequence was concurrently dropped?
  if (tup === null) {
    throw elog(21, $c, 406, 'get_and_validate_seq_info')("cache lookup failed for sequence %u", seqinfo_local.localrelid);
  }
  local_seq = FormData_pg_sequence.of(GETSTRUCT(tup));
  // Sequence parameters for remote/local are the same?
  if (local_seq.seqtypid !== remote_typid || local_seq.seqstart !== remote_start || local_seq.seqincrement !== remote_increment || local_seq.seqmin !== remote_min || local_seq.seqmax !== remote_max || local_seq.seqcycle !== remote_cycle) {
    result = COPYSEQ_MISMATCH;
  }
  // Sequence was concurrently renamed?
  if (strcmp(seqinfo_local.nspname, get_namespace_name(sequence_rel[0].rd_rel.relnamespace)) !== 0 || strcmp(seqinfo_local.seqname, sequence_rel[0].rd_rel.relname.data) !== 0) {
    result = COPYSEQ_MISMATCH;
  }
  ReleaseSysCache(tup);
  return result;
}

/**
 * Apply remote sequence state to local sequence and mark it as
 * synchronized (READY).
 */
export function copy_sequence(seqinfo: LogicalRepSequenceInfo, seqowner: Oid): number {
  let aclresult: AclResult = 0;
  const run_as_owner: boolean = MySubscription.runasowner;
  const seqoid: Oid = seqinfo.localrelid;
  let rel: RelationData = null;
  // Take the subscription object lock before checking whether this sequence
  // is still part of the subscription. The lock is held until the end of
  // the transaction, so the check and the state update below are protected
  // from a concurrent ALTER SUBSCRIPTION ... REFRESH PUBLICATION.
  //
  // AlterSubscription() takes this lock in AccessExclusiveLock mode while
  // removing pg_subscription_rel rows, so the row cannot be removed between
  // the check and the state update.
  LockSharedObject(SubscriptionRelationId, MySubscription.oid, 0, AccessShareLock);
  // The sequence may no longer be part of the subscription, in which case
  // there is nothing to synchronize and the caller just skips it.
  if (!SearchSysCacheExists(SUBSCRIPTIONRELMAP, ObjectIdGetDatum(seqoid), ObjectIdGetDatum(MySubscription.oid), 0, 0)) {
    return COPYSEQ_NOT_SUBSCRIBED;
  }
  const ucxt = new UserContext();
  // If the user did not opt to run as the owner of the subscription
  // ('run_as_owner'), then copy the sequence as the owner of the sequence.
  if (!run_as_owner) {
    SwitchToUntrustedUser(seqowner, ucxt);
  }
  aclresult = pg_class_aclcheck(seqoid, GetUserId(), 4n);
  if (aclresult !== ACLCHECK_OK) {
    if (!run_as_owner) {
      RestoreUserContext(ucxt);
    }
    return COPYSEQ_SUBSCRIBER_INSUFFICIENT_PERM;
  }
  // The log counter (log_cnt) tracks how many sequence values are still
  // unused locally. It is only relevant to the local node and managed
  // internally by nextval() when allocating new ranges. Since log_cnt does
  // not affect the visible sequence state (like last_value or is_called)
  // and is only used for local caching, it need not be copied to the
  // subscriber during synchronization.
  SetSequence(seqoid, seqinfo.last_value, seqinfo.is_called);
  if (!run_as_owner) {
    RestoreUserContext(ucxt);
  }
  rel = table_open(SubscriptionRelRelationId, RowExclusiveLock);
  // Record the remote sequence's LSN in pg_subscription_rel and mark the
  // sequence as READY. Both locks it needs are held already, the object
  // lock from further up and the relation lock just taken, so say so rather
  // than have it take and release them again.
  UpdateSubscriptionRelState(MySubscription.oid, seqoid, SUBREL_STATE_READY, seqinfo.page_lsn, true);
  table_close(rel, NoLock);
  return COPYSEQ_SUCCESS;
}

/** Copy existing data of sequences from the publisher. */
export function copy_sequences(conn: WalReceiverConn): void {
  let cur_batch_base_index: number = 0;
  const n_seqinfos: number = list_length(seqinfos);
  let mismatched_seqs_idx: List = null;
  let missing_seqs_idx: List = null;
  let sub_insuffperm_seqs_idx: List = null;
  let pub_insuffperm_seqs_idx: List = null;
  let oldctx: MemoryContextData = null;
  // Sequence synchronization depends on publisher-side functionality
  // introduced in PostgreSQL 19, so it cannot work against an older
  // publisher.
  if (WalReceiverFunctions.walrcv_server_version(conn) < 190000) {
    throw ereport(21, $c, 533, 'copy_sequences')(errcode(325), errmsg("cannot synchronize sequences if the publisher is running a version earlier than PostgreSQL 19"));
  }
  const seqstr = new StringInfoData();
  initStringInfo(seqstr);
  const cmd = new StringInfoData();
  initStringInfo(cmd);
  elog(14, $c, 542, 'copy_sequences')?.("logical replication sequence synchronization for subscription \"%s\" - total unsynchronized: %d", MySubscription.name, n_seqinfos);
  while (cur_batch_base_index < n_seqinfos) {
    let batch_size: number = 0;
    let batch_succeeded_count: number = 0;
    let batch_mismatched_count: number = 0;
    let batch_skipped_count: number = 0;
    let batch_sub_insuffperm_count: number = 0;
    let batch_pub_insuffperm_count: number = 0;
    let batch_missing_count: number = 0;
    let res: WalRcvExecResult = null;
    let slot: TupleTableSlot = null;
    StartTransactionCommand();
    maybe_reread_subscription();
    for (let idx: number = cur_batch_base_index; idx < n_seqinfos; idx++) {
      let nspname_literal: Ptr = null;
      let seqname_literal: Ptr = null;
      const seqinfo: LogicalRepSequenceInfo = list_nth(seqinfos, idx);
      if (seqstr.len > 0) {
        appendStringInfoString(seqstr, $(", "));
      }
      nspname_literal = quote_literal_cstr(seqinfo.nspname);
      seqname_literal = quote_literal_cstr(seqinfo.seqname);
      appendStringInfo(seqstr, "(%s, %s, %d)", nspname_literal, seqname_literal, idx);
      if (++batch_size === MAX_SEQUENCES_SYNC_PER_BATCH) {
        break;
      }
    }
    // We deliberately avoid acquiring a local lock on the sequence before
    // querying the publisher to prevent potential distributed deadlocks
    // in bi-directional replication setups.
    //
    // Example scenario:
    //
    // - On each node, a background worker acquires a lock on a sequence
    // as part of a sync operation.
    //
    // - Concurrently, a user transaction attempts to alter the same
    // sequence, waiting on the background worker's lock.
    //
    // - Meanwhile, a query from the other node tries to access metadata
    // that depends on the completion of the alter operation.
    //
    // - This creates a circular wait across nodes:
    //
    // Node-1: Query -> waits on Alter -> waits on Sync Worker
    //
    // Node-2: Query -> waits on Alter -> waits on Sync Worker
    //
    // Since each node only sees part of the wait graph, the deadlock may
    // go undetected, leading to indefinite blocking.
    //
    // Note: Each entry in VALUES includes an index 'seqidx' that
    // represents the sequence's position in the local 'seqinfos' list.
    // This index is propagated to the query results and later used to
    // directly map the fetched publisher sequence rows back to their
    // corresponding local entries without relying on result order or name
    // matching.
    appendStringInfo(cmd, "SELECT s.seqidx, has_sequence_privilege(c.oid, 'SELECT'),\n       ps.*, seq.seqtypid,\n       seq.seqstart, seq.seqincrement, seq.seqmin,\n       seq.seqmax, seq.seqcycle\nFROM ( VALUES %s ) AS s (schname, seqname, seqidx)\nJOIN pg_namespace n ON n.nspname = s.schname\nJOIN pg_class c ON c.relnamespace = n.oid AND c.relname = s.seqname\nJOIN pg_sequence seq ON seq.seqrelid = c.oid\nJOIN LATERAL pg_get_sequence_data(seq.seqrelid) AS ps ON true\n", seqstr.data);
    const seqRow = new Uint32Array([INT4OID, BOOLOID, INT8OID, BOOLOID, LSNOID, OIDOID, INT8OID, INT8OID, INT8OID, INT8OID, BOOLOID]);
    res = WalReceiverFunctions.walrcv_exec(conn, cmd.data, 11, seqRow);
    if (res.status !== WALRCV_OK_TUPLES) {
      throw ereport(21, $c, 631, 'copy_sequences')(errcode(100663808), errmsg("could not fetch sequence information from the publisher: %s", res.err));
    }
    slot = MakeSingleTupleTableSlot(res.tupledesc, TTSOpsMinimalTuple);
    while (tuplestore_gettupleslot(res.tuplestore, true, false, slot)) {
      let sync_status: number = 0;
      const seqinfo = [null] as Arr<LogicalRepSequenceInfo>;
      const sequence_rel = [null] as Arr<RelationData>;
      const seqidx = [0];
      CHECK_FOR_INTERRUPTS();
      if (ConfigReloadPending) {
        set_ConfigReloadPending(0);
        ProcessConfigFile(PGC_SIGHUP);
      }
      const errcallback = new ErrorContextCallback();
      // Set up callback to identify the sequence in error messages.
      // seqinfo will be filled once get_and_validate_seq_info()
      // resolves the sequence index.
      errcallback.callback = sequence_sync_error_callback;
      errcallback.arg = seqinfo;
      errcallback.previous = error_context_stack;
      set_error_context_stack(errcallback);
      sync_status = get_and_validate_seq_info(slot, sequence_rel, seqinfo, seqidx);
      if (sync_status === COPYSEQ_SUCCESS) {
        sync_status = copy_sequence(seqinfo[0], sequence_rel[0].rd_rel.relowner);
      }
      // Pop the error context stack
      set_error_context_stack(errcallback.previous);
      switch (sync_status) {
        case COPYSEQ_SUCCESS:
          elog(14, $c, 675, 'copy_sequences')?.("logical replication synchronization for subscription \"%s\", sequence \"%s.%s\" has finished", MySubscription.name, seqinfo[0].nspname, seqinfo[0].seqname);
          batch_succeeded_count++;
          break;
        case COPYSEQ_MISMATCH:
          // Remember mismatched sequences in a long-lived memory
          // context since these will be used after the transaction
          // is committed.
          oldctx = MemoryContextSwitchTo(ApplyContext);
          mismatched_seqs_idx = lappend_int(mismatched_seqs_idx, seqidx[0]);
          MemoryContextSwitchTo(oldctx);
          batch_mismatched_count++;
          break;
        case COPYSEQ_SUBSCRIBER_INSUFFICIENT_PERM:
          // Remember sequences with insufficient privileges in a
          // long-lived memory context since these will be used
          // after the transaction is committed.
          oldctx = MemoryContextSwitchTo(ApplyContext);
          sub_insuffperm_seqs_idx = lappend_int(sub_insuffperm_seqs_idx, seqidx[0]);
          MemoryContextSwitchTo(oldctx);
          batch_sub_insuffperm_count++;
          break;
        case COPYSEQ_PUBLISHER_INSUFFICIENT_PERM:
          // Remember sequences for which the publisher lacks the
          // privileges required by pg_get_sequence_data().
          oldctx = MemoryContextSwitchTo(ApplyContext);
          pub_insuffperm_seqs_idx = lappend_int(pub_insuffperm_seqs_idx, seqidx[0]);
          MemoryContextSwitchTo(oldctx);
          batch_pub_insuffperm_count++;
          break;
        case COPYSEQ_SKIPPED:
          // Concurrent removal of a sequence on the subscriber is
          // treated as success, since the only viable action is to
          // skip the corresponding sequence data. Missing sequences
          // on the publisher are treated as ERROR.
          if (seqinfo[0].found_on_pub) {
            ereport(15, $c, 729, 'copy_sequences')?.(errmsg("skip synchronization of sequence \"%s.%s\" because it has been dropped concurrently", seqinfo[0].nspname, seqinfo[0].seqname));
            batch_skipped_count++;
          }
          break;
        case COPYSEQ_NOT_SUBSCRIBED:
          // A concurrent refresh removed this sequence from the
          // subscription. Skipping it is the only sensible action,
          // and it must not be treated as an error.
          ereport(15, $c, 743, 'copy_sequences')?.(errmsg("skip synchronization of sequence \"%s.%s\" because it is no longer part of subscription \"%s\"", seqinfo[0].nspname, seqinfo[0].seqname, MySubscription.name));
          batch_skipped_count++;
          break;
      }
      if (sequence_rel[0]) {
        table_close(sequence_rel[0], NoLock);
      }
    }
    ExecDropSingleTupleTableSlot(slot);
    walrcv_clear_result(res);
    resetStringInfo(seqstr);
    resetStringInfo(cmd);
    batch_missing_count = batch_size - (batch_succeeded_count + batch_mismatched_count + batch_sub_insuffperm_count + batch_pub_insuffperm_count + batch_skipped_count);
    elog(14, $c, 766, 'copy_sequences')?.("logical replication sequence synchronization for subscription \"%s\" - batch #%d = %d attempted, %d succeeded, %d mismatched, %d subscriber insufficient permission, %d publisher insufficient permission, %d missing from publisher, %d skipped", MySubscription.name, Math.trunc(cur_batch_base_index / 100) + 1, batch_size, batch_succeeded_count, batch_mismatched_count, batch_sub_insuffperm_count, batch_pub_insuffperm_count, batch_missing_count, batch_skipped_count);
    // Commit this batch, and prepare for next batch
    CommitTransactionCommand();
    if (batch_missing_count) {
      for (let idx: number = cur_batch_base_index; idx < cur_batch_base_index + batch_size; idx++) {
        const seqinfo: LogicalRepSequenceInfo = list_nth(seqinfos, idx);
        // If the sequence was not found on publisher, record it
        if (!seqinfo.found_on_pub) {
          missing_seqs_idx = lappend_int(missing_seqs_idx, idx);
        }
      }
    }
    // cur_batch_base_index is not incremented sequentially because some
    // sequences may be missing, and the number of fetched rows may not
    // match the batch size.
    cur_batch_base_index += batch_size;
  }
  // Report mismatches, permission issues, or missing sequences
  report_sequence_errors(mismatched_seqs_idx, sub_insuffperm_seqs_idx, pub_insuffperm_seqs_idx, missing_seqs_idx);
}

/**
 * Identifies sequences that require synchronization and initiates the
 * synchronization process.
 */
export function LogicalRepSyncSequences(): void {
  const err = [null] as Arr<Ptr>;
  let must_use_password: boolean = false;
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let scan: SysScanDescData = null;
  const subid: Oid = MyLogicalRepWorker.subid;
  StartTransactionCommand();
  maybe_reread_subscription();
  rel = table_open(SubscriptionRelRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 2);
  ScanKeyInit(skey[0], Anum_pg_subscription_rel_srsubid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(subid));
  ScanKeyInit(skey[1], Anum_pg_subscription_rel_srsubstate, BTEqualStrategyNumber, F_CHAREQ, CharGetDatum(SUBREL_STATE_INIT));
  scan = systable_beginscan(rel, InvalidOid, false, null, 2, firstOf(skey));
  while ((tup = systable_getnext(scan)) !== null) {
    let subrel: FormData_pg_subscription_rel = null;
    let seq: LogicalRepSequenceInfo = null;
    let sequence_rel: RelationData = null;
    let oldctx: MemoryContextData = null;
    CHECK_FOR_INTERRUPTS();
    subrel = FormData_pg_subscription_rel.of(GETSTRUCT(tup));
    // Lock the sequence so its identity (namespace and name) cannot
    // change under us via a concurrent DROP, RENAME or SET SCHEMA. The
    // lock is released immediately rather than at the transaction end.
    // The later synchronization does not depend on this captured identity
    // remaining valid, as it re-opens the sequence and tolerates
    // concurrent changes. Releasing early also avoids holding one lock
    // per sequence, which could exhaust the lock table.
    sequence_rel = try_table_open(subrel.srrelid, AccessShareLock);
    // Skip if sequence was dropped concurrently
    if (sequence_rel === null) {
      continue;
    }
    // Skip if the relation is not a sequence
    if (sequence_rel.rd_rel.relkind !== RELKIND_SEQUENCE) {
      table_close(sequence_rel, AccessShareLock);
      continue;
    }
    // Worker needs to process sequences across transaction boundary, so
    // allocate them under long-lived context.
    oldctx = MemoryContextSwitchTo(ApplyContext);
    seq = new LogicalRepSequenceInfo();
    seq.localrelid = subrel.srrelid;
    seq.nspname = get_namespace_name(sequence_rel.rd_rel.relnamespace);
    seq.seqname = pstrdup(sequence_rel.rd_rel.relname.data);
    seqinfos = lappend(seqinfos, seq);
    MemoryContextSwitchTo(oldctx);
    table_close(sequence_rel, AccessShareLock);
  }
  // Cleanup
  systable_endscan(scan);
  table_close(rel, AccessShareLock);
  CommitTransactionCommand();
  // Exit early if no catalog entries found, likely due to concurrent drops.
  if (seqinfos === null) {
    return;
  }
  // Is the use of a password mandatory?
  must_use_password = MySubscription.passwordrequired && !MySubscription.ownersuperuser;
  const app_name = new StringInfoData();
  initStringInfo(app_name);
  appendStringInfo(app_name, "pg_%u_sequence_sync_%lu", MySubscription.oid, GetSystemIdentifier());
  // Establish the connection to the publisher for sequence synchronization.
  set_LogRepWorkerWalRcvConn(WalReceiverFunctions.walrcv_connect(MySubscriptionConninfo, true, true, must_use_password, app_name.data, err));
  if (LogRepWorkerWalRcvConn === null) {
    throw ereport(21, $c, 913, 'LogicalRepSyncSequences')(errcode(100663808), errmsg("sequencesync worker for subscription \"%s\" could not connect to the publisher: %s", MySubscription.name, err[0]));
  }
  pfree(app_name.data);
  copy_sequences(LogRepWorkerWalRcvConn);
}

/**
 * Execute the initial sync with error handling. Disable the subscription,
 * if required.
 *
 * Note that we don't handle FATAL errors which are probably because of system
 * resource error and are not repeatable.
 */
export function start_sequence_sync(): void {
  const $ctx1 = tryStart();
  try {
    {
      // Call initial sync.
      LogicalRepSyncSequences();
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      if (MySubscription.disableonerr) {
        DisableSubscriptionAndExit();
      } else {
        // Report the worker failed during sequence synchronization. Abort
        // the current transaction so that the stats message is sent in an
        // idle state.
        AbortOutOfAnyTransaction();
        pgstat_report_subscription_error(MySubscription.oid);
        throw rethrow();
      }
    }
  }
  tryEnd($ctx1);
}

/** Logical Replication sequencesync worker entry point */
export function SequenceSyncWorkerMain(main_arg: Datum): void {
  const worker_slot: number = DatumGetInt32(main_arg);
  // Ignore default_transaction_read_only for sequence synchronization
  // workers, as they need to be able to modify sequences regardless of that
  // setting.
  SetConfigOption($("default_transaction_read_only"), $("off"), PGC_SUSET, PGC_S_OVERRIDE);
  SetupApplyOrSyncWorker(worker_slot);
  start_sequence_sync();
  FinishSyncWorker();
}
