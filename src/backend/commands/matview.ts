// matview.c
//   materialized view support
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/matview.c
import { heap_freetuple } from '../access/common/heaptuple.ts';
import { FreeBulkInsertState, GetBulkInsertState } from '../access/heap/heapam.ts';
import { index_close, index_open } from '../access/index/indexam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { ReadNextMultiXactId } from '../access/transam/multixact.ts';
import { CommandCounterIncrement, GetCurrentCommandId } from '../access/transam/xact.ts';
import { CatalogTupleUpdate } from '../catalog/indexing.ts';
import { RangeVarGetRelidExtended } from '../catalog/namespace.ts';
import { finish_heap_swap, make_new_heap } from './repack.ts';
import { CheckTableNotInUse, RangeVarCallbackMaintainsTable } from './tablecmds.ts';
import { GetDefaultTablespace } from './tablespace.ts';
import { ExecutorEnd, ExecutorFinish, ExecutorRun, ExecutorStart } from '../executor/execMain.ts';
import { SPI_connect, SPI_exec, SPI_execute, SPI_finish, SPI_getvalue, SPI_processed, SPI_tuptable } from '../executor/spi.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { list_free } from '../nodes/list.ts';
import { AcquireRewriteLocks, QueryRewrite } from '../rewrite/rewriteHandler.ts';
import { pg_plan_query } from '../tcop/postgres.ts';
import { CreateQueryDesc, FreeQueryDesc } from '../tcop/pquery.ts';
import { pgstat_count_heap_insert, pgstat_count_truncate } from '../utils/activity/pgstat_relation.ts';
import { generate_operator_clause, quote_qualified_identifier } from '../utils/adt/ruleutils.ts';
import { get_namespace_name, get_opfamily_member_for_cmptype } from '../utils/cache/lsyscache.ts';
import { RelationGetIndexList, RelationGetIndexPredicate } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheCopy, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { GetUserIdAndSecContext, SetUserIdAndSecContext } from '../utils/init/miscinit.ts';
import { AtEOXact_GUC, NewGUCNestLevel, RestrictSearchPath } from '../utils/misc/guc.ts';
import { GetActiveSnapshot, PopActiveSnapshot, PushCopiedSnapshot, RecentXmin, UpdateActiveSnapshotCommandId } from '../utils/time/snapmgr.ts';
import { psprintf } from '../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { COMPARE_EQ } from '../../include/access/cmptype.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { TABLE_INSERT_FROZEN, TABLE_INSERT_SKIP_FSM } from '../../include/access/tableam.ts';
import { table_finish_bulk_insert, table_tuple_insert } from '../../include/access/tableam.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { oidvector } from '../../include/c.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { RELKIND_MATVIEW, RELPERSISTENCE_TEMP, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { Anum_pg_index_indclass } from '../../include/catalog/pg_index_d.ts';
import { FormData_pg_opclass } from '../../include/catalog/pg_opclass.ts';
import { CLAOID, INDEXRELID, RELOID } from '../../include/catalog/syscache_ids.ts';
import { SPI_OK_DELETE, SPI_OK_FINISH, SPI_OK_INSERT, SPI_OK_SELECT, SPI_OK_UTILITY } from '../../include/executor/spi.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { SECURITY_LOCAL_USERID_CHANGE, SECURITY_RESTRICTED_OPERATION } from '../../include/miscadmin.ts';
import { CMD_SELECT } from '../../include/nodes/nodes.ts';
import { CURSOR_OPT_PARALLEL_OK } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { AccessExclusiveLock, AccessShareLock, ExclusiveLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { CMDTAG_REFRESH_MATERIALIZED_VIEW, CMDTAG_SELECT } from '../../include/tcop/cmdtag.ts';
import { SetQueryCompletion } from '../../include/tcop/cmdtag.inline.ts';
import { DestReceiver, DestTransientRel } from '../../include/tcop/dest.ts';
import { $, Arr, Datum, Layout, Ptr, bare, elemAt, numbers, sizeof } from '../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { BulkInsertStateData } from '../../include/access/hio.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { CommandId } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { FormData_pg_index } from '../../include/catalog/pg_index.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { Query, RefreshMatViewStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RewriteRule } from '../../include/rewrite/prs2lock.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { QueryCompletion } from '../../include/tcop/cmdtag.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export class DR_transientrel extends bare(DestReceiver) {
  /** OID of new heap into which to store */
  transientoid: Oid = 0;
  /** relation to write to */
  transientrel: RelationData = null;
  /** cmin to insert in output tuples */
  output_cid: CommandId = 0;
  /** table_tuple_insert performance options */
  ti_options: number = 0;
  /** bulk insert state */
  bistate: BulkInsertStateData = null;
  constructor() { super(); this.receiveSlot = null; this.rStartup = null; this.rShutdown = null; this.rDestroy = null; this.mydest = 0; }
  $copy(s: any): void { super.$copy(s); this.transientoid = s.transientoid; this.transientrel = s.transientrel; this.output_cid = s.output_cid; this.ti_options = s.ti_options; this.bistate = s.bistate; }
  $clear(): void { super.$clear(); this.transientoid = 0; this.transientrel = null; this.output_cid = 0; this.ti_options = 0; this.bistate = null; }
  static at(p: DR_transientrel, i: number): DR_transientrel { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["transientoid", 40, "u32", 0], ["transientrel", 48, "ptr", 0], ["output_cid", 56, "u32", 0], ["ti_options", 60, "u32", 0], ["bistate", 64, "ptr", 0]];
}

/** For error reports. */
const $c = 'matview.c';

// publicly-known function pointers
// OID of new heap into which to store
// These fields are filled by transientrel_startup:
// relation to write to
// cmin to insert in output tuples
// table_tuple_insert performance options
// bulk insert state
export let matview_maintenance_depth: number = 0;
export function set_matview_maintenance_depth(v: number): number { return (matview_maintenance_depth = v); }

/**
 * SetMatViewPopulatedState
 *   Mark a materialized view as populated, or not.
 *
 * NOTE: caller must be holding an appropriate lock on the relation.
 */
export function SetMatViewPopulatedState(relation: RelationData, newstate: boolean): void {
  let pgrel: RelationData = null;
  let tuple: HeapTupleData = null;
  // Update relation's pg_class entry.  Crucial side-effect: other backends
  // (and this one too!) are sent SI message to make them rebuild relcache
  // entries.
  pgrel = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(relation.rd_id), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 94, 'SetMatViewPopulatedState')("cache lookup failed for relation %u", relation.rd_id);
  }
  FormData_pg_class.of(GETSTRUCT(tuple)).relispopulated = newstate;
  CatalogTupleUpdate(pgrel, tuple.t_self, tuple);
  heap_freetuple(tuple);
  table_close(pgrel, RowExclusiveLock);
  // Advance command counter to make the updated pg_class row locally
  // visible.
  CommandCounterIncrement();
}

/**
 * ExecRefreshMatView -- execute a REFRESH MATERIALIZED VIEW command
 *
 * If WITH NO DATA was specified, this is effectively like a TRUNCATE;
 * otherwise it is like a TRUNCATE followed by an INSERT using the SELECT
 * statement associated with the materialized view.  The statement node's
 * skipData field shows whether the clause was used.
 */
export function ExecRefreshMatView(stmt: RefreshMatViewStmt, queryString: Ptr, qc: QueryCompletion): ObjectAddress {
  let matviewOid: Oid = 0;
  let lockmode: LOCKMODE = 0;
  // Determine strength of lock needed.
  lockmode = stmt.concurrent ? ExclusiveLock : AccessExclusiveLock;
  // Get a lock until end of transaction.
  matviewOid = RangeVarGetRelidExtended(stmt.relation, lockmode, 0, RangeVarCallbackMaintainsTable, null);
  return RefreshMatViewByOid(matviewOid, false, stmt.skipData, stmt.concurrent, queryString, qc);
}

/**
 * RefreshMatViewByOid -- refresh materialized view by OID
 *
 * This refreshes the materialized view by creating a new table and swapping
 * the relfilenumbers of the new table and the old materialized view, so the OID
 * of the original materialized view is preserved. Thus we do not lose GRANT
 * nor references to this materialized view.
 *
 * If skipData is true, this is effectively like a TRUNCATE; otherwise it is
 * like a TRUNCATE followed by an INSERT using the SELECT statement associated
 * with the materialized view.
 *
 * Indexes are rebuilt too, via REINDEX. Since we are effectively bulk-loading
 * the new heap, it's better to create the indexes afterwards than to fill them
 * incrementally while we load.
 *
 * The matview's "populated" state is changed based on whether the contents
 * reflect the result set of the materialized view's query.
 *
 * This is also used to populate the materialized view created by CREATE
 * MATERIALIZED VIEW command.
 */
export function RefreshMatViewByOid(matviewOid: Oid, is_create: boolean, skipData: boolean, concurrent: boolean, queryString: Ptr, qc: QueryCompletion): ObjectAddress {
  let matviewRel: RelationData = null;
  let rule_: RewriteRule = null;
  let actions: List = null;
  let dataQuery: Query = null;
  let tableSpace: Oid = 0;
  let relowner: Oid = 0;
  let OIDNewHeap: Oid = 0;
  let processed: bigint = 0n;
  let relpersistence: number = 0;
  const save_userid = [0];
  const save_sec_context = [0];
  let save_nestlevel: number = 0;
  matviewRel = table_open(matviewOid, NoLock);
  relowner = matviewRel.rd_rel.relowner;
  // Switch to the owner's userid, so that any functions are run as that
  // user.  Also lock down security-restricted operations and arrange to
  // make GUC variable changes local to this command.
  GetUserIdAndSecContext(save_userid, save_sec_context);
  SetUserIdAndSecContext(relowner, save_sec_context[0] | SECURITY_RESTRICTED_OPERATION);
  save_nestlevel = NewGUCNestLevel();
  RestrictSearchPath();
  // Make sure it is a materialized view.
  if (matviewRel.rd_rel.relkind !== RELKIND_MATVIEW) {
    throw ereport(21, $c, 198, 'RefreshMatViewByOid')(errcode(1088), errmsg("\"%s\" is not a materialized view", matviewRel.rd_rel.relname.data));
  }
  // Check that CONCURRENTLY is not specified if not populated.
  if (concurrent && !matviewRel.rd_rel.relispopulated) {
    throw ereport(21, $c, 205, 'RefreshMatViewByOid')(errcode(1088), errmsg("CONCURRENTLY cannot be used when the materialized view is not populated"));
  }
  // Check that conflicting options have not been specified.
  if (concurrent && skipData) {
    throw ereport(21, $c, 211, 'RefreshMatViewByOid')(errcode(16801924), errmsg("%s options %s and %s cannot be used together", "REFRESH", "CONCURRENTLY", "WITH NO DATA"));
  }
  // Check that everything is correct for a refresh. Problems at this point
  // are internal errors, so elog is sufficient.
  if (matviewRel.rd_rel.relhasrules === false || matviewRel.rd_rules.numLocks < 1) {
    throw elog(21, $c, 222, 'RefreshMatViewByOid')("materialized view \"%s\" is missing rewrite information", matviewRel.rd_rel.relname.data);
  }
  if (matviewRel.rd_rules.numLocks > 1) {
    throw elog(21, $c, 227, 'RefreshMatViewByOid')("materialized view \"%s\" has too many rules", matviewRel.rd_rel.relname.data);
  }
  rule_ = matviewRel.rd_rules.rules[0];
  if (rule_.event !== CMD_SELECT || !rule_.isInstead) {
    throw elog(21, $c, 233, 'RefreshMatViewByOid')("the rule for materialized view \"%s\" is not a SELECT INSTEAD OF rule", matviewRel.rd_rel.relname.data);
  }
  actions = rule_.actions;
  if (list_length(actions) !== 1) {
    throw elog(21, $c, 239, 'RefreshMatViewByOid')("the rule for materialized view \"%s\" is not a single action", matviewRel.rd_rel.relname.data);
  }
  // Check that there is a unique index with no WHERE clause on one or more
  // columns of the materialized view if CONCURRENTLY is specified.
  if (concurrent) {
    const indexoidlist: List = RelationGetIndexList(matviewRel);
    let indexoidscan: ListCell = null;
    let hasUniqueIndex: boolean = false;
    for (let indexoidscan__state = { l: indexoidlist, i: 0 } as ForEachState; indexoidscan__state.l !== null && indexoidscan__state.i < indexoidscan__state.l.length ? (indexoidscan = ListCell.at(indexoidscan__state.l.elements, indexoidscan__state.i), 1) : (indexoidscan = null, 0); indexoidscan__state.i++) {
      const indexoid: Oid = indexoidscan.oid_value;
      let indexRel: RelationData = null;
      indexRel = index_open(indexoid, AccessShareLock);
      hasUniqueIndex = is_usable_unique_index(indexRel);
      index_close(indexRel, AccessShareLock);
      if (hasUniqueIndex) {
        break;
      }
    }
    list_free(indexoidlist);
    if (!hasUniqueIndex) {
      throw ereport(21, $c, 270, 'RefreshMatViewByOid')(errcode(325), errmsg("cannot refresh materialized view \"%s\" concurrently", quote_qualified_identifier(get_namespace_name(matviewRel.rd_rel.relnamespace), matviewRel.rd_rel.relname.data)), errhint("Create a unique index with no WHERE clause on one or more columns of the materialized view."));
    }
  }
  // The stored query was rewritten at the time of the MV definition, but
  // has not been scribbled on by the planner.
  dataQuery = list_nth_cell(actions, 0).ptr_value;
  // Check for active uses of the relation in the current transaction, such
  // as open scans.
  //
  // NB: We count on this to protect us against problems with refreshing the
  // data using TABLE_INSERT_FROZEN.
  CheckTableNotInUse(matviewRel, is_create ? $("CREATE MATERIALIZED VIEW") : $("REFRESH MATERIALIZED VIEW"));
  // Tentatively mark the matview as populated or not (this will roll back
  // if we fail later).
  SetMatViewPopulatedState(matviewRel, !skipData);
  // Concurrent refresh builds new data in temp tablespace, and does diff.
  if (concurrent) {
    tableSpace = GetDefaultTablespace(RELPERSISTENCE_TEMP, false);
    relpersistence = RELPERSISTENCE_TEMP;
  } else {
    tableSpace = matviewRel.rd_rel.reltablespace;
    relpersistence = matviewRel.rd_rel.relpersistence;
  }
  // Create the transient table that will receive the regenerated data. Lock
  // it against access by any other process until commit (by which time it
  // will be gone).
  OIDNewHeap = make_new_heap(matviewOid, tableSpace, matviewRel.rd_rel.relam, relpersistence, ExclusiveLock);
  // Generate the data, if wanted.
  if (!skipData) {
    let dest: DestReceiver = null;
    dest = CreateTransientRelDestReceiver(OIDNewHeap);
    processed = refresh_matview_datafill(dest, dataQuery, queryString, is_create);
  }
  // Make the matview match the newly generated data.
  if (concurrent) {
    const old_depth: number = matview_maintenance_depth;
    const $ctx1 = tryStart();
    try {
      {
        refresh_by_match_merge(matviewOid, OIDNewHeap, relowner, save_sec_context[0]);
      }
    } catch ($e) {
      catchError($e, $ctx1);
      {
        matview_maintenance_depth = old_depth;
        throw rethrow();
      }
    }
    tryEnd($ctx1);
  } else {
    refresh_by_heap_swap(matviewOid, OIDNewHeap, relpersistence);
    // Inform cumulative stats system about our activity: basically, we
    // truncated the matview and inserted some new data.  (The concurrent
    // code path above doesn't need to worry about this because the
    // inserts and deletes it issues get counted by lower-level code.)
    pgstat_count_truncate(matviewRel);
    if (!skipData) {
      pgstat_count_heap_insert(matviewRel, Number(processed));
    }
  }
  table_close(matviewRel, NoLock);
  // Roll back any GUC changes
  AtEOXact_GUC(false, save_nestlevel);
  // Restore userid and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = matviewOid;
  address.objectSubId = 0;
  // Save the rowcount so that pg_stat_statements can track the total number
  // of rows processed by REFRESH MATERIALIZED VIEW command. Note that we
  // still don't display the rowcount in the command completion tag output,
  // i.e., the display_rowcount flag of CMDTAG_REFRESH_MATERIALIZED_VIEW
  // command tag is left false in cmdtaglist.h. Otherwise, the change of
  // completion tag output might break applications using it.
  //
  // When called from CREATE MATERIALIZED VIEW command, the rowcount is
  // displayed with the command tag CMDTAG_SELECT.
  if (qc) {
    SetQueryCompletion(qc, (is_create ? CMDTAG_SELECT : CMDTAG_REFRESH_MATERIALIZED_VIEW) >>> 0, processed);
  }
  return address;
}

/**
 * refresh_matview_datafill
 *
 * Execute the given query, sending result rows to "dest" (which will
 * insert them into the target matview).
 *
 * Returns number of rows inserted.
 */
export function refresh_matview_datafill(dest: DestReceiver, query: Query, queryString: Ptr, is_create: boolean): bigint {
  let rewritten: List = null;
  let plan: PlannedStmt = null;
  let queryDesc: QueryDesc = null;
  let copied_query: Query = null;
  let processed: bigint = 0n;
  // Lock and rewrite, using a copy to preserve the original query.
  copied_query = copyObjectImpl(query);
  AcquireRewriteLocks(copied_query, true, false);
  rewritten = QueryRewrite(copied_query);
  // SELECT should never rewrite to more or less than one SELECT query
  if (list_length(rewritten) !== 1) {
    throw elog(21, $c, 420, 'refresh_matview_datafill')("unexpected rewrite result for %s", is_create ? $("CREATE MATERIALIZED VIEW ") : $("REFRESH MATERIALIZED VIEW"));
  }
  query = list_nth_cell(rewritten, 0).ptr_value;
  // Check for user-requested abort.
  CHECK_FOR_INTERRUPTS();
  // Plan the query which will generate data for the refresh.
  plan = pg_plan_query(query, queryString, CURSOR_OPT_PARALLEL_OK, null, null);
  // Use a snapshot with an updated command ID to ensure this query sees
  // results of any previously executed queries.  (This could only matter if
  // the planner executed an allegedly-stable function that changed the
  // database contents, but let's do it anyway to be safe.)
  PushCopiedSnapshot(GetActiveSnapshot());
  UpdateActiveSnapshotCommandId();
  // Create a QueryDesc, redirecting output to our tuple receiver
  queryDesc = CreateQueryDesc(plan, queryString, GetActiveSnapshot(), null, dest, null, null, 0);
  // call ExecutorStart to prepare the plan for execution
  ExecutorStart(queryDesc, 0);
  // run the plan
  ExecutorRun(queryDesc, ForwardScanDirection, 0n);
  processed = queryDesc.estate.es_processed;
  // and clean up
  ExecutorFinish(queryDesc);
  ExecutorEnd(queryDesc);
  FreeQueryDesc(queryDesc);
  PopActiveSnapshot();
  return processed;
}

export function CreateTransientRelDestReceiver(transientoid: Oid): DestReceiver {
  const self: DR_transientrel = new DR_transientrel();
  self.receiveSlot = transientrel_receive;
  self.rStartup = transientrel_startup;
  self.rShutdown = transientrel_shutdown;
  self.rDestroy = transientrel_destroy;
  self.mydest = DestTransientRel;
  self.transientoid = transientoid;
  return self;
}

/** transientrel_startup --- executor startup */
export function transientrel_startup(self: DestReceiver, operation: number, typeinfo: TupleDescData): void {
  const myState: DR_transientrel = self as any as DR_transientrel;
  let transientrel: RelationData = null;
  transientrel = table_open(myState.transientoid, NoLock);
  // Fill private fields of myState for use by later routines
  myState.transientrel = transientrel;
  myState.output_cid = GetCurrentCommandId(true);
  myState.ti_options = TABLE_INSERT_SKIP_FSM | TABLE_INSERT_FROZEN;
  myState.bistate = GetBulkInsertState();
  // Valid smgr_targblock implies something already wrote to the relation.
  // This may be harmless, but this function hasn't planned for it.
}

/** transientrel_receive --- receive one tuple */
export function transientrel_receive(slot: TupleTableSlot, self: DestReceiver): boolean {
  const myState: DR_transientrel = self as any as DR_transientrel;
  // Note that the input slot might not be of the type of the target
  // relation. That's supported by table_tuple_insert(), but slightly less
  // efficient than inserting with the right slot - but the alternative
  // would be to copy into a slot of the right type, which would not be
  // cheap either. This also doesn't allow accessing per-AM data (say a
  // tuple's xmin), but since we don't do that here...
  table_tuple_insert(myState.transientrel, slot, myState.output_cid, myState.ti_options, myState.bistate);
  // We know this is a newly created relation, so there are no indexes
  return true;
}

/** transientrel_shutdown --- executor end */
export function transientrel_shutdown(self: DestReceiver): void {
  const myState: DR_transientrel = self as any as DR_transientrel;
  FreeBulkInsertState(myState.bistate);
  table_finish_bulk_insert(myState.transientrel, myState.ti_options);
  // close transientrel, but keep lock until commit
  table_close(myState.transientrel, NoLock);
  myState.transientrel = null;
}

/** transientrel_destroy --- release DestReceiver object */
export function transientrel_destroy(self: DestReceiver): void {
  pfree(self);
}

/**
 * refresh_by_match_merge
 *
 * Refresh a materialized view with transactional semantics, while allowing
 * concurrent reads.
 *
 * This is called after a new version of the data has been created in a
 * temporary table.  It performs a full outer join against the old version of
 * the data, producing "diff" results.  This join cannot work if there are any
 * duplicated rows in either the old or new versions, in the sense that every
 * column would compare as equal between the two rows.  It does work correctly
 * in the face of rows which have at least one NULL value, with all non-NULL
 * columns equal.  The behavior of NULLs on equality tests and on UNIQUE
 * indexes turns out to be quite convenient here; the tests we need to make
 * are consistent with default behavior.  If there is at least one UNIQUE
 * index on the materialized view, we have exactly the guarantee we need.
 *
 * The temporary table used to hold the diff results contains just the TID of
 * the old record (if matched) and the ROW from the new table as a single
 * column of complex record type (if matched).
 *
 * Once we have the diff table, we perform set-based DELETE and INSERT
 * operations against the materialized view, and discard both temporary
 * tables.
 *
 * Everything from the generation of the new data to applying the differences
 * takes place under cover of an ExclusiveLock, since it seems as though we
 * would want to prohibit not only concurrent REFRESH operations, but also
 * incremental maintenance.  It also doesn't seem reasonable or safe to allow
 * SELECT FOR UPDATE or SELECT FOR SHARE on rows being updated or deleted by
 * this command.
 */
export function refresh_by_match_merge(matviewOid: Oid, tempOid: Oid, relowner: Oid, save_sec_context: number): void {
  let matviewRel: RelationData = null;
  let tempRel: RelationData = null;
  let matviewname: Ptr = null;
  let tempname: Ptr = null;
  let diffname: Ptr = null;
  let temprelname: Ptr = null;
  let diffrelname: Ptr = null;
  let nsp: Ptr = null;
  let tupdesc: TupleDescData = null;
  let foundUniqueIndex: boolean = false;
  let indexoidlist: List = null;
  let indexoidscan: ListCell = null;
  let relnatts: number = 0;
  let opUsedForQual: Arr<Oid> = null;
  const querybuf = new StringInfoData();
  initStringInfo(querybuf);
  matviewRel = table_open(matviewOid, NoLock);
  matviewname = quote_qualified_identifier(get_namespace_name(matviewRel.rd_rel.relnamespace), matviewRel.rd_rel.relname.data);
  tempRel = table_open(tempOid, NoLock);
  // Build qualified names of the temporary table and the diff table.  The
  // only difference between them is the "_2" suffix on the diff table name.
  nsp = get_namespace_name(tempRel.rd_rel.relnamespace);
  temprelname = tempRel.rd_rel.relname.data;
  diffrelname = psprintf("%s_2", temprelname);
  tempname = quote_qualified_identifier(nsp, temprelname);
  diffname = quote_qualified_identifier(nsp, diffrelname);
  relnatts = matviewRel.rd_rel.relnatts;
  // Open SPI context.
  SPI_connect();
  // Analyze the temp table with the new contents.
  appendStringInfo(querybuf, "ANALYZE %s", tempname);
  if (SPI_exec(querybuf.data, 0) !== SPI_OK_UTILITY) {
    throw elog(21, $c, 635, 'refresh_by_match_merge')("SPI_exec failed: %s", querybuf.data);
  }
  // We need to ensure that there are not duplicate rows without NULLs in
  // the new data set before we can count on the "diff" results.  Check for
  // that in a way that allows showing the first duplicated row found.  Even
  // after we pass this test, a unique index on the materialized view may
  // find a duplicate key problem.
  //
  // Note: here and below, we use "tablename.*::tablerowtype" as a hack to
  // keep ".*" from being expanded into multiple columns in a SELECT list.
  // Compare ruleutils.c's get_variable().
  resetStringInfo(querybuf);
  appendStringInfo(querybuf, "SELECT newdata.*::%s FROM %s newdata WHERE newdata.* IS NOT NULL AND EXISTS (SELECT 1 FROM %s newdata2 WHERE newdata2.* IS NOT NULL AND newdata2.* OPERATOR(pg_catalog.*=) newdata.* AND newdata2.ctid OPERATOR(pg_catalog.<>) newdata.ctid)", tempname, tempname, tempname);
  if (SPI_execute(querybuf.data, false, 1) !== SPI_OK_SELECT) {
    throw elog(21, $c, 658, 'refresh_by_match_merge')("SPI_exec failed: %s", querybuf.data);
  }
  if (SPI_processed > 0n) {
    // Note that this ereport() is returning data to the user.  Generally,
    // we would want to make sure that the user has been granted access to
    // this data.  However, REFRESH MAT VIEW is only able to be run by the
    // owner of the mat view (or a superuser) and therefore there is no
    // need to check for access to data in the mat view.
    throw ereport(21, $c, 668, 'refresh_by_match_merge')(errcode(66), errmsg("new data for materialized view \"%s\" contains duplicate rows without any null columns", matviewRel.rd_rel.relname.data), errdetail("Row: %s", SPI_getvalue(SPI_tuptable.vals[0], SPI_tuptable.tupdesc, 1)));
  }
  // Create the temporary "diff" table.
  //
  // Temporarily switch out of the SECURITY_RESTRICTED_OPERATION context,
  // because you cannot create temp tables in SRO context.  For extra
  // paranoia, add the composite type column only after switching back to
  // SRO context.
  SetUserIdAndSecContext(relowner, save_sec_context | SECURITY_LOCAL_USERID_CHANGE);
  resetStringInfo(querybuf);
  appendStringInfo(querybuf, "CREATE TEMP TABLE %s (tid pg_catalog.tid)", diffname);
  if (SPI_exec(querybuf.data, 0) !== SPI_OK_UTILITY) {
    throw elog(21, $c, 691, 'refresh_by_match_merge')("SPI_exec failed: %s", querybuf.data);
  }
  SetUserIdAndSecContext(relowner, save_sec_context | SECURITY_RESTRICTED_OPERATION);
  resetStringInfo(querybuf);
  appendStringInfo(querybuf, "ALTER TABLE %s ADD COLUMN newdata %s", diffname, tempname);
  if (SPI_exec(querybuf.data, 0) !== SPI_OK_UTILITY) {
    throw elog(21, $c, 699, 'refresh_by_match_merge')("SPI_exec failed: %s", querybuf.data);
  }
  // Start building the query for populating the diff table.
  resetStringInfo(querybuf);
  appendStringInfo(querybuf, "INSERT INTO %s SELECT mv.ctid AS tid, newdata.*::%s AS newdata FROM %s mv FULL JOIN %s newdata ON (", diffname, tempname, matviewname, tempname);
  // Get the list of index OIDs for the table from the relcache, and look up
  // each one in the pg_index syscache.  We will test for equality on all
  // columns present in all unique indexes which only reference columns and
  // include all rows.
  tupdesc = matviewRel.rd_att;
  opUsedForQual = numbers(Uint32Array, relnatts);
  foundUniqueIndex = false;
  indexoidlist = RelationGetIndexList(matviewRel);
  for (let indexoidscan__state = { l: indexoidlist, i: 0 } as ForEachState; indexoidscan__state.l !== null && indexoidscan__state.i < indexoidscan__state.l.length ? (indexoidscan = ListCell.at(indexoidscan__state.l.elements, indexoidscan__state.i), 1) : (indexoidscan = null, 0); indexoidscan__state.i++) {
    const indexoid: Oid = indexoidscan.oid_value;
    let indexRel: RelationData = null;
    indexRel = index_open(indexoid, RowExclusiveLock);
    if (is_usable_unique_index(indexRel)) {
      const indexStruct: FormData_pg_index = indexRel.rd_index;
      const indnkeyatts: number = indexStruct.indnkeyatts;
      let indclass: oidvector = null;
      let indclassDatum: Datum = 0;
      let i: number = 0;
      // Must get indclass the hard way.
      indclassDatum = SysCacheGetAttrNotNull(INDEXRELID, indexRel.rd_indextuple, Anum_pg_index_indclass);
      indclass = oidvector.of(DatumGetPointer(indclassDatum));
      // Add quals for all columns from this index.
      for (i = 0; i < indnkeyatts; i++) {
        const attnum: number = indexStruct.indkey.values$at(i);
        const opclass: Oid = indclass.values$at(i);
        const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, attnum - 1);
        const attrtype: Oid = attr.atttypid;
        let cla_ht: HeapTupleData = null;
        let cla_tup: FormData_pg_opclass = null;
        let opfamily: Oid = 0;
        let opcintype: Oid = 0;
        let op: Oid = 0;
        let leftop: Ptr = null;
        let rightop: Ptr = null;
        // Identify the equality operator associated with this index
        // column.  First we need to look up the column's opclass.
        cla_ht = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclass));
        if (cla_ht === null) {
          throw elog(21, $c, 762, 'refresh_by_match_merge')("cache lookup failed for opclass %u", opclass);
        }
        cla_tup = FormData_pg_opclass.of(GETSTRUCT(cla_ht));
        opfamily = cla_tup.opcfamily;
        opcintype = cla_tup.opcintype;
        ReleaseSysCache(cla_ht);
        op = get_opfamily_member_for_cmptype(opfamily, opcintype, opcintype, COMPARE_EQ);
        if (op === 0) {
          throw elog(21, $c, 770, 'refresh_by_match_merge')("missing equality operator for (%u,%u) in opfamily %u", opcintype, opcintype, opfamily);
        }
        // If we find the same column with the same equality semantics
        // in more than one index, we only need to emit the equality
        // clause once.
        //
        // Since we only remember the last equality operator, this
        // code could be fooled into emitting duplicate clauses given
        // multiple indexes with several different opclasses ... but
        // that's so unlikely it doesn't seem worth spending extra
        // code to avoid.
        if (opUsedForQual[attnum - 1] === op) {
          continue;
        }
        opUsedForQual[attnum - 1] = op;
        // Actually add the qual, ANDed with any others.
        if (foundUniqueIndex) {
          appendStringInfoString(querybuf, $(" AND "));
        }
        leftop = quote_qualified_identifier($("newdata"), attr.attname.data);
        rightop = quote_qualified_identifier($("mv"), attr.attname.data);
        generate_operator_clause(querybuf, leftop, attrtype, op, rightop, attrtype);
        foundUniqueIndex = true;
      }
    }
    // Keep the locks, since we're about to run DML which needs them.
    index_close(indexRel, NoLock);
  }
  list_free(indexoidlist);
  // There must be at least one usable unique index on the matview.
  //
  // ExecRefreshMatView() checks that after taking the exclusive lock on the
  // matview. So at least one unique index is guaranteed to exist here
  // because the lock is still being held.  (One known exception is if a
  // function called as part of refreshing the matview drops the index.
  // That's a pretty silly thing to do.)
  if (!foundUniqueIndex) {
    throw ereport(21, $c, 824, 'refresh_by_match_merge')(errcode(1088), errmsg("could not find suitable unique index on materialized view \"%s\"", matviewRel.rd_rel.relname.data));
  }
  appendStringInfoString(querybuf, $(" AND newdata.* OPERATOR(pg_catalog.*=) mv.*) WHERE newdata.* IS NULL OR mv.* IS NULL ORDER BY tid"));
  // Populate the temporary "diff" table.
  if (SPI_exec(querybuf.data, 0) !== SPI_OK_INSERT) {
    throw elog(21, $c, 836, 'refresh_by_match_merge')("SPI_exec failed: %s", querybuf.data);
  }
  // We have no further use for data from the "full-data" temp table, but we
  // must keep it around because its type is referenced from the diff table.
  // Analyze the diff table.
  resetStringInfo(querybuf);
  appendStringInfo(querybuf, "ANALYZE %s", diffname);
  if (SPI_exec(querybuf.data, 0) !== SPI_OK_UTILITY) {
    throw elog(21, $c, 847, 'refresh_by_match_merge')("SPI_exec failed: %s", querybuf.data);
  }
  OpenMatViewIncrementalMaintenance();
  // Deletes must come before inserts; do them first.
  resetStringInfo(querybuf);
  appendStringInfo(querybuf, "DELETE FROM %s mv WHERE ctid OPERATOR(pg_catalog.=) ANY (SELECT diff.tid FROM %s diff WHERE diff.tid IS NOT NULL AND diff.newdata IS NULL)", matviewname, diffname);
  if (SPI_exec(querybuf.data, 0) !== SPI_OK_DELETE) {
    throw elog(21, $c, 860, 'refresh_by_match_merge')("SPI_exec failed: %s", querybuf.data);
  }
  // Inserts go last.
  resetStringInfo(querybuf);
  appendStringInfo(querybuf, "INSERT INTO %s SELECT (diff.newdata).* FROM %s diff WHERE tid IS NULL", matviewname, diffname);
  if (SPI_exec(querybuf.data, 0) !== SPI_OK_INSERT) {
    throw elog(21, $c, 869, 'refresh_by_match_merge')("SPI_exec failed: %s", querybuf.data);
  }
  // We're done maintaining the materialized view.
  CloseMatViewIncrementalMaintenance();
  table_close(tempRel, NoLock);
  table_close(matviewRel, NoLock);
  // Clean up temp tables.
  resetStringInfo(querybuf);
  appendStringInfo(querybuf, "DROP TABLE %s, %s", diffname, tempname);
  if (SPI_exec(querybuf.data, 0) !== SPI_OK_UTILITY) {
    throw elog(21, $c, 880, 'refresh_by_match_merge')("SPI_exec failed: %s", querybuf.data);
  }
  // Close SPI context.
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 884, 'refresh_by_match_merge')("SPI_finish failed");
  }
}

/**
 * Swap the physical files of the target and transient tables, then rebuild
 * the target's indexes and throw away the transient table.  Security context
 * swapping is handled by the called function, so it is not needed here.
 */
export function refresh_by_heap_swap(matviewOid: Oid, OIDNewHeap: Oid, relpersistence: number): void {
  finish_heap_swap(matviewOid, OIDNewHeap, false, false, true, true, true, RecentXmin, ReadNextMultiXactId(), relpersistence);
  // reindex
}

/** Check whether specified index is usable for match merge. */
export function is_usable_unique_index(indexRel: RelationData): boolean {
  const indexStruct: FormData_pg_index = indexRel.rd_index;
  // Must be unique, valid, immediate, non-partial, and be defined over
  // plain user columns (not expressions).
  if (indexStruct.indisunique && indexStruct.indimmediate && indexStruct.indisvalid && RelationGetIndexPredicate(indexRel) === null && indexStruct.indnatts > 0) {
    // The point of groveling through the index columns individually is to
    // reject both index expressions and system columns.  Currently,
    // matviews couldn't have OID columns so there's no way to create an
    // index on a system column; but maybe someday that wouldn't be true,
    // so let's be safe.
    const numatts: number = indexStruct.indnatts;
    let i: number = 0;
    for (i = 0; i < numatts; i++) {
      const attnum: number = indexStruct.indkey.values$at(i);
      if (attnum <= 0) {
        return false;
      }
    }
    return true;
  }
  return false;
}

/**
 * This should be used to test whether the backend is in a context where it is
 * OK to allow DML statements to modify materialized views.  We only want to
 * allow that for internal code driven by the materialized view definition,
 * not for arbitrary user-supplied code.
 *
 * While the function names reflect the fact that their main intended use is
 * incremental maintenance of materialized views (in response to changes to
 * the data in referenced relations), they are initially used to allow REFRESH
 * without blocking concurrent reads.
 */
export function MatViewIncrementalMaintenanceIsEnabled(): boolean {
  return matview_maintenance_depth > 0;
}

export function OpenMatViewIncrementalMaintenance(): void {
  matview_maintenance_depth++;
}

export function CloseMatViewIncrementalMaintenance(): void {
  matview_maintenance_depth--;
}
