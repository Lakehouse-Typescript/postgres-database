// createas.c
//   Execution of CREATE TABLE ... AS, a/k/a SELECT INTO.
//   Since CREATE MATERIALIZED VIEW shares syntax and most behaviors,
//   we implement that here, too.
//
// We implement this by diverting the query's normal output to a
// specialized DestReceiver type.
//
// Formerly, CTAS was implemented as a variant of SELECT, which led
// to assorted legacy behaviors that we still try to preserve, notably that
// we must return a tuples-processed count in the QueryCompletion.  (We no
// longer do that for CTAS ... WITH NO DATA, however.)
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/createas.c
import { heap_reloptions, transformRelOptions } from '../access/common/reloptions.ts';
import { FreeBulkInsertState, GetBulkInsertState } from '../access/heap/heapam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement, GetCurrentCommandId } from '../access/transam/xact.ts';
import { RangeVarGetCreationNamespace } from '../catalog/namespace.ts';
import { InvalidObjectAddress } from '../catalog/objectaddress.ts';
import { checkMembershipInCurrentExtension } from '../catalog/pg_depend.ts';
import { NewRelationCreateToastTable } from '../catalog/toasting.ts';
import { RefreshMatViewByOid, SetMatViewPopulatedState } from './matview.ts';
import { ExecuteQuery } from './prepare.ts';
import { DefineRelation } from './tablecmds.ts';
import { StoreViewQuery } from './view.ts';
import { ExecutorEnd, ExecutorFinish, ExecutorRun, ExecutorStart } from '../executor/execMain.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend } from '../nodes/list.ts';
import { makeColumnDef } from '../nodes/makefuncs.ts';
import { exprCollation, exprType, exprTypmod } from '../nodes/nodeFuncs.ts';
import { JumbleQuery } from '../nodes/queryjumblefuncs.ts';
import { post_parse_analyze_hook } from '../parser/analyze.ts';
import { QueryRewrite } from '../rewrite/rewriteHandler.ts';
import { pg_plan_query } from '../tcop/postgres.ts';
import { CreateQueryDesc, FreeQueryDesc } from '../tcop/pquery.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { get_relname_relid, type_is_collatable } from '../utils/cache/lsyscache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { check_enable_rls } from '../utils/misc/rls.ts';
import { GetActiveSnapshot, PopActiveSnapshot, PushCopiedSnapshot, UpdateActiveSnapshotCommandId } from '../utils/time/snapmgr.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { TABLE_INSERT_SKIP_FSM } from '../../include/access/tableam.ts';
import { table_finish_bulk_insert, table_tuple_insert } from '../../include/access/tableam.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { RELKIND_MATVIEW, RELKIND_RELATION, RELKIND_TOASTVALUE } from '../../include/catalog/pg_class_d.ts';
import { EXEC_FLAG_WITH_NO_DATA } from '../../include/executor/executor.ts';
import { CMD_UTILITY, T_CreateStmt, T_ExecuteStmt } from '../../include/nodes/nodes.ts';
import { CURSOR_OPT_PARALLEL_OK, CreateStmt } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_length, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { IsQueryIdEnabled } from '../../include/nodes/queryjumble.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, NoLock } from '../../include/storage/lockdefs.ts';
import { CMDTAG_SELECT } from '../../include/tcop/cmdtag.ts';
import { SetQueryCompletion } from '../../include/tcop/cmdtag.inline.ts';
import { DestIntoRel, DestReceiver } from '../../include/tcop/dest.ts';
import { RLS_ENABLED } from '../../include/utils/rls.ts';
import { $, Arr, Datum, Layout, Ptr, assignAs, bare, cloneAs, elemAt, makeNode, sizeof, toInt8 } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { QueryEnvironment } from '../utils/misc/queryenvironment.ts';
import type { BulkInsertStateData } from '../../include/access/hio.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { CommandId } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { ColumnDef, CreateTableAsStmt, ExecuteStmt, Query } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { IntoClause, TargetEntry } from '../../include/nodes/primnodes.ts';
import type { JumbleState } from '../../include/nodes/queryjumble.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { QueryCompletion } from '../../include/tcop/cmdtag.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export class DR_intorel extends bare(DestReceiver) {
  /** target relation specification */
  into: IntoClause = null;
  /** relation to write to */
  rel: RelationData = null;
  /** address of rel, for ExecCreateTableAs */
  reladdr: ObjectAddress = new ObjectAddress();
  /** cmin to insert in output tuples */
  output_cid: CommandId = 0;
  /** table_tuple_insert performance options */
  ti_options: number = 0;
  /** bulk insert state */
  bistate: BulkInsertStateData = null;
  constructor() { super(); this.receiveSlot = null; this.rStartup = null; this.rShutdown = null; this.rDestroy = null; this.mydest = 0; }
  $copy(s: any): void { super.$copy(s); this.into = s.into; this.rel = s.rel; this.reladdr.$set(s.reladdr); this.output_cid = s.output_cid; this.ti_options = s.ti_options; this.bistate = s.bistate; }
  $clear(): void { super.$clear(); this.into = null; this.rel = null; this.reladdr.$zero(); this.output_cid = 0; this.ti_options = 0; this.bistate = null; }
  static at(p: DR_intorel, i: number): DR_intorel { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["into", 40, "ptr", 0], ["rel", 48, "ptr", 0], ["reladdr", 56, "obj", 0, () => ObjectAddress], ["output_cid", 68, "u32", 0], ["ti_options", 72, "u32", 0], ["bistate", 80, "ptr", 0]];
}

/** For error reports. */
const $c = 'createas.c';

// publicly-known function pointers

// target relation specification

// These fields are filled by intorel_startup:

// relation to write to

// address of rel, for ExecCreateTableAs

// cmin to insert in output tuples

// table_tuple_insert performance options

// bulk insert state

// utility functions for CTAS definition creation

// DestReceiver routines for collecting data

/**
 * create_ctas_internal
 *
 * Internal utility used for the creation of the definition of a relation
 * created via CREATE TABLE AS or a materialized view.  Caller needs to
 * provide a list of attributes (ColumnDef nodes).
 */
export function create_ctas_internal(attrList: List, into: IntoClause): ObjectAddress {
  const create: CreateStmt = makeNode(CreateStmt, T_CreateStmt);
  let is_matview: boolean = false;
  let relkind: number = 0;
  let toast_options: Datum = 0;
  // This code supports both CREATE TABLE AS and CREATE MATERIALIZED VIEW
  is_matview = into.viewQuery !== null;
  relkind = toInt8(is_matview ? RELKIND_MATVIEW : RELKIND_RELATION);
  // Create the target relation by faking up a CREATE TABLE parsetree and
  // passing it to DefineRelation.
  create.relation = into.rel;
  create.tableElts = attrList;
  create.inhRelations = null;
  create.ofTypename = null;
  create.constraints = null;
  create.options = into.options;
  create.oncommit = into.onCommit;
  create.tablespacename = into.tableSpaceName;
  create.if_not_exists = false;
  create.accessMethod = into.accessMethod;
  let intoRelationAddr = new ObjectAddress();
  // Create the relation.  (This will error out if there's an existing view,
  // so we don't need more code to complain if "replace" is false.)
  assignAs(ObjectAddress, intoRelationAddr, DefineRelation(create, relkind, InvalidOid, null, null));
  // If necessary, create a TOAST table for the target table.  Note that
  // NewRelationCreateToastTable ends with CommandCounterIncrement(), so
  // that the TOAST table will be visible for insertion.
  CommandCounterIncrement();
  const validnsps: Arr<Ptr> = [$("toast"), null];
  // parse and validate reloptions for the toast table
  toast_options = transformRelOptions(0, create.options, $("toast"), validnsps, true, false);
  heap_reloptions(RELKIND_TOASTVALUE, toast_options, true);
  NewRelationCreateToastTable(intoRelationAddr.objectId, toast_options);
  // Create the "view" part of a materialized view.
  if (is_matview) {
    // StoreViewQuery scribbles on tree, so make a copy
    const query: Query = copyObjectImpl(into.viewQuery);
    StoreViewQuery(intoRelationAddr.objectId, query, false);
    CommandCounterIncrement();
  }
  return intoRelationAddr;
}

/**
 * create_ctas_nodata
 *
 * Create CTAS or materialized view when WITH NO DATA is used, starting from
 * the targetlist of the SELECT or view definition.
 */
export function create_ctas_nodata(tlist: List, into: IntoClause): ObjectAddress {
  let attrList: List = null;
  let t: ListCell = null;
  let lc: ListCell = null;
  // Build list of ColumnDefs from non-junk elements of the tlist.  If a
  // column name list was specified in CREATE TABLE AS, override the column
  // names in the query.  (Too few column names are OK, too many are not.)
  attrList = null;
  lc = list_head(into.colNames);
  for (let t__state = { l: tlist, i: 0 } as ForEachState; t__state.l !== null && t__state.i < t__state.l.length ? (t = ListCell.at(t__state.l.elements, t__state.i), 1) : (t = null, 0); t__state.i++) {
    const tle: TargetEntry = t.ptr_value;
    if (!tle.resjunk) {
      let col: ColumnDef = null;
      let colname: Ptr = null;
      if (lc) {
        colname = lc.ptr_value.sval;
        lc = lnext(into.colNames, lc);
      } else {
        colname = tle.resname;
      }
      col = makeColumnDef(colname, exprType(tle.expr as any as Node), exprTypmod(tle.expr as any as Node), exprCollation(tle.expr as any as Node));
      // It's possible that the column is of a collatable type but the
      // collation could not be resolved, so double-check.  (We must
      // check this here because DefineRelation would adopt the type's
      // default collation rather than complaining.)
      if (col.collOid === 0 && type_is_collatable(col.typeName.typeOid)) {
        throw ereport(21, $c, 198, 'create_ctas_nodata')(errcode(34209924), errmsg("no collation was derived for column \"%s\" with collatable type %s", col.colname, format_type_be(col.typeName.typeOid)), errhint("Use the COLLATE clause to set the collation explicitly."));
      }
      attrList = lappend(attrList, col);
    }
  }
  if (lc !== null) {
    throw ereport(21, $c, 210, 'create_ctas_nodata')(errcode(16801924), errmsg("too many column names were specified"));
  }
  // Create the relation definition using the ColumnDef list
  return create_ctas_internal(attrList, into);
}

/** ExecCreateTableAs -- execute a CREATE TABLE AS command */
export function ExecCreateTableAs(pstate: ParseState, stmt: CreateTableAsStmt, params: ParamListInfoData, queryEnv: QueryEnvironment, qc: QueryCompletion): ObjectAddress {
  let query: Query = stmt.query as any as Query;
  const into: IntoClause = stmt.into;
  let jstate: JumbleState = null;
  const is_matview: boolean = into.viewQuery !== null;
  let do_refresh: boolean = false;
  let dest: DestReceiver = null;
  // Check if the relation exists or not
  if (CreateTableAsRelExists(stmt)) {
    return cloneAs(ObjectAddress, InvalidObjectAddress);
  }
  // Create the tuple receiver object and insert info it will need
  dest = CreateIntoRelDestReceiver(into);
  // Query contained by CTAS needs to be jumbled if requested
  if (IsQueryIdEnabled()) {
    jstate = JumbleQuery(query);
  }
  if (post_parse_analyze_hook) {
    post_parse_analyze_hook(pstate, query, jstate);
  }
  let address = new ObjectAddress();
  // The contained Query could be a SELECT, or an EXECUTE utility command.
  // If the latter, we just pass it off to ExecuteQuery.
  if (query.commandType === CMD_UTILITY && query.utilityStmt.type === T_ExecuteStmt) {
    const estmt: ExecuteStmt = query.utilityStmt as any as ExecuteStmt; // excluded by syntax
    ExecuteQuery(pstate, estmt, into, params, dest, qc);
    // get object address that intorel_startup saved for us
    assignAs(ObjectAddress, address, (dest as any as DR_intorel).reladdr);
    return address;
  }
  // For materialized views, always skip data during table creation, and use
  // REFRESH instead (see below).
  if (is_matview) {
    do_refresh = !into.skipData;
    into.skipData = true;
  }
  if (into.skipData) {
    // If WITH NO DATA was specified, do not go through the rewriter,
    // planner and executor.  Just define the relation using a code path
    // similar to CREATE VIEW.  This avoids dump/restore problems stemming
    // from running the planner before all dependencies are set up.
    assignAs(ObjectAddress, address, create_ctas_nodata(query.targetList, into));
    // For materialized views, reuse the REFRESH logic, which locks down
    // security-restricted operations and restricts the search_path.  This
    // reduces the chance that a subsequent refresh will fail.
    if (do_refresh) {
      RefreshMatViewByOid(address.objectId, true, false, false, pstate.p_sourcetext, qc);
    }
  } else {
    let rewritten: List = null;
    let plan: PlannedStmt = null;
    let queryDesc: QueryDesc = null;
    // Parse analysis was done already, but we still have to run the rule
    // rewriter.  We do not do AcquireRewriteLocks: we assume the query
    // either came straight from the parser, or suitable locks were
    // acquired by plancache.c.
    rewritten = QueryRewrite(query);
    // SELECT should never rewrite to more or less than one SELECT query
    if (list_length(rewritten) !== 1) {
      throw elog(21, $c, 318, 'ExecCreateTableAs')("unexpected rewrite result for CREATE TABLE AS SELECT");
    }
    query = list_nth_cell(rewritten, 0).ptr_value;
    // plan the query
    plan = pg_plan_query(query, pstate.p_sourcetext, CURSOR_OPT_PARALLEL_OK, params, null);
    // Use a snapshot with an updated command ID to ensure this query sees
    // results of any previously executed queries.  (This could only
    // matter if the planner executed an allegedly-stable function that
    // changed the database contents, but let's do it anyway to be
    // parallel to the EXPLAIN code path.)
    PushCopiedSnapshot(GetActiveSnapshot());
    UpdateActiveSnapshotCommandId();
    // Create a QueryDesc, redirecting output to our tuple receiver
    queryDesc = CreateQueryDesc(plan, pstate.p_sourcetext, GetActiveSnapshot(), null, dest, params, queryEnv, 0);
    // call ExecutorStart to prepare the plan for execution
    ExecutorStart(queryDesc, GetIntoRelEFlags(into));
    // run the plan to completion
    ExecutorRun(queryDesc, ForwardScanDirection, 0n);
    // save the rowcount if we're given a qc to fill
    if (qc) {
      SetQueryCompletion(qc, CMDTAG_SELECT, queryDesc.estate.es_processed);
    }
    // get object address that intorel_startup saved for us
    assignAs(ObjectAddress, address, (dest as any as DR_intorel).reladdr);
    // and clean up
    ExecutorFinish(queryDesc);
    ExecutorEnd(queryDesc);
    FreeQueryDesc(queryDesc);
    PopActiveSnapshot();
  }
  return address;
}

/**
 * GetIntoRelEFlags --- compute executor flags needed for CREATE TABLE AS
 *
 * This is exported because EXPLAIN and PREPARE need it too.  (Note: those
 * callers still need to deal explicitly with the skipData flag; since they
 * use different methods for suppressing execution, it doesn't seem worth
 * trying to encapsulate that part.)
 */
export function GetIntoRelEFlags(intoClause: IntoClause): number {
  let flags: number = 0;
  if (intoClause.skipData) {
    flags |= EXEC_FLAG_WITH_NO_DATA;
  }
  return flags;
}

/**
 * CreateTableAsRelExists --- check existence of relation for CreateTableAsStmt
 *
 * Utility wrapper checking if the relation pending for creation in this
 * CreateTableAsStmt query already exists or not.  Returns true if the
 * relation exists, otherwise false.
 */
export function CreateTableAsRelExists(ctas: CreateTableAsStmt): boolean {
  let nspid: Oid = 0;
  let oldrelid: Oid = 0;
  const into: IntoClause = ctas.into;
  nspid = RangeVarGetCreationNamespace(into.rel);
  oldrelid = get_relname_relid(into.rel.relname, nspid);
  if (oldrelid !== 0) {
    if (!ctas.if_not_exists) {
      throw ereport(21, $c, 406, 'CreateTableAsRelExists')(errcode(117571716), errmsg("relation \"%s\" already exists", into.rel.relname));
    }
    const address = new ObjectAddress();
    // The relation exists and IF NOT EXISTS has been specified.
    //
    // If we are in an extension script, insist that the pre-existing
    // object be a member of the extension, to avoid security risks.
    address.classId = 1259;
    address.objectId = oldrelid;
    address.objectSubId = 0;
    checkMembershipInCurrentExtension(address);
    // OK to skip
    ereport(18, $c, 421, 'CreateTableAsRelExists')?.(errcode(117571716), errmsg("relation \"%s\" already exists, skipping", into.rel.relname));
    return true;
  }
  // Relation does not exist, it can be created
  return false;
}

/**
 * CreateIntoRelDestReceiver -- create a suitable DestReceiver object
 *
 * intoClause will be NULL if called from CreateDestReceiver(), in which
 * case it has to be provided later.  However, it is convenient to allow
 * self->into to be filled in immediately for other callers.
 */
export function CreateIntoRelDestReceiver(intoClause: IntoClause): DestReceiver {
  const self: DR_intorel = new DR_intorel();
  self.receiveSlot = intorel_receive;
  self.rStartup = intorel_startup;
  self.rShutdown = intorel_shutdown;
  self.rDestroy = intorel_destroy;
  self.mydest = DestIntoRel;
  self.into = intoClause;
  // other private fields will be set during intorel_startup
  return self;
}

/** intorel_startup --- executor startup */
export function intorel_startup(self: DestReceiver, operation: number, typeinfo: TupleDescData): void {
  const myState: DR_intorel = self as any as DR_intorel;
  const into: IntoClause = myState.into;
  let is_matview: boolean = false;
  let attrList: List = null;
  let intoRelationDesc: RelationData = null;
  let lc: ListCell = null;
  let attnum: number = 0; // else somebody forgot to set it
  // This code supports both CREATE TABLE AS and CREATE MATERIALIZED VIEW
  is_matview = into.viewQuery !== null;
  // Build column definitions using "pre-cooked" type and collation info. If
  // a column name list was specified in CREATE TABLE AS, override the
  // column names derived from the query.  (Too few column names are OK, too
  // many are not.)
  attrList = null;
  lc = list_head(into.colNames);
  for (attnum = 0; attnum < typeinfo.natts; attnum++) {
    const attribute: FormData_pg_attribute = TupleDescAttr(typeinfo, attnum);
    let col: ColumnDef = null;
    let colname: Ptr = null;
    if (lc) {
      colname = lc.ptr_value.sval;
      lc = lnext(into.colNames, lc);
    } else {
      colname = attribute.attname.data;
    }
    col = makeColumnDef(colname, attribute.atttypid, attribute.atttypmod, attribute.attcollation);
    // It's possible that the column is of a collatable type but the
    // collation could not be resolved, so double-check.  (We must check
    // this here because DefineRelation would adopt the type's default
    // collation rather than complaining.)
    if (col.collOid === 0 && type_is_collatable(col.typeName.typeOid)) {
      throw ereport(21, $c, 510, 'intorel_startup')(errcode(34209924), errmsg("no collation was derived for column \"%s\" with collatable type %s", col.colname, format_type_be(col.typeName.typeOid)), errhint("Use the COLLATE clause to set the collation explicitly."));
    }
    attrList = lappend(attrList, col);
  }
  if (lc !== null) {
    throw ereport(21, $c, 521, 'intorel_startup')(errcode(16801924), errmsg("too many column names were specified"));
  }
  let intoRelationAddr = new ObjectAddress();
  // Actually create the target table
  assignAs(ObjectAddress, intoRelationAddr, create_ctas_internal(attrList, into));
  // Finally we can open the target table
  intoRelationDesc = table_open(intoRelationAddr.objectId, AccessExclusiveLock);
  // Make sure the constructed table does not have RLS enabled.
  //
  // check_enable_rls() will ereport(ERROR) itself if the user has requested
  // something invalid, and otherwise will return RLS_ENABLED if RLS should
  // be enabled here.  We don't actually support that currently, so throw
  // our own ereport(ERROR) if that happens.
  if (check_enable_rls(intoRelationAddr.objectId, InvalidOid, false) === RLS_ENABLED) {
    throw ereport(21, $c, 544, 'intorel_startup')(errcode(1088), errmsg("policies not yet implemented for this command"));
  }
  // Tentatively mark the target as populated, if it's a matview and we're
  // going to fill it; otherwise, no change needed.
  if (is_matview && !into.skipData) {
    SetMatViewPopulatedState(intoRelationDesc, true);
  }
  // Fill private fields of myState for use by later routines
  myState.rel = intoRelationDesc;
  assignAs(ObjectAddress, myState.reladdr, intoRelationAddr);
  myState.output_cid = GetCurrentCommandId(true);
  myState.ti_options = TABLE_INSERT_SKIP_FSM;
  // If WITH NO DATA is specified, there is no need to set up the state for
  // bulk inserts as there are no tuples to insert.
  if (!into.skipData) {
    myState.bistate = GetBulkInsertState();
  } else {
    myState.bistate = null;
  }
  // Valid smgr_targblock implies something already wrote to the relation.
  // This may be harmless, but this function hasn't planned for it.
}

/** intorel_receive --- receive one tuple */
export function intorel_receive(slot: TupleTableSlot, self: DestReceiver): boolean {
  const myState: DR_intorel = self as any as DR_intorel;
  // Nothing to insert if WITH NO DATA is specified.
  if (!myState.into.skipData) {
    // Note that the input slot might not be of the type of the target
    // relation. That's supported by table_tuple_insert(), but slightly
    // less efficient than inserting with the right slot - but the
    // alternative would be to copy into a slot of the right type, which
    // would not be cheap either. This also doesn't allow accessing per-AM
    // data (say a tuple's xmin), but since we don't do that here...
    table_tuple_insert(myState.rel, slot, myState.output_cid, myState.ti_options, myState.bistate);
  }
  // We know this is a newly created relation, so there are no indexes
  return true;
}

/** intorel_shutdown --- executor end */
export function intorel_shutdown(self: DestReceiver): void {
  const myState: DR_intorel = self as any as DR_intorel;
  const into: IntoClause = myState.into;
  if (!into.skipData) {
    FreeBulkInsertState(myState.bistate);
    table_finish_bulk_insert(myState.rel, myState.ti_options);
  }
  // close rel, but keep lock until commit
  table_close(myState.rel, NoLock);
  myState.rel = null;
}

/** intorel_destroy --- release DestReceiver object */
export function intorel_destroy(self: DestReceiver): void {
  pfree(self);
}
