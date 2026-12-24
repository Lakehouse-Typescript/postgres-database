// parse_utilcmd.c
//   Perform parse analysis work for various utility commands
//
// Formerly we did this work during parse_analyze_*() in analyze.c.  However
// that is fairly unsafe in the presence of querytree caching, since any
// database state that we depend on in making the transformations might be
// obsolete by the time the utility command is executed; and utility commands
// have no infrastructure for holding locks or rechecking plan validity.
// Hence these functions are now called at the start of execution of their
// respective utility commands.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/parser/parse_utilcmd.c
import { build_attrmap_by_name } from '../access/common/attmap.ts';
import { relation_close, relation_open, relation_openrv } from '../access/common/relation.ts';
import { untransformRelOptions } from '../access/common/reloptions.ts';
import { GetCompressionMethodName } from '../access/common/toast_compression.ts';
import { DecrTupleDescRefCount, TupleDescGetDefault } from '../access/common/tupdesc.ts';
import { index_close, index_open } from '../access/index/indexam.ts';
import { table_close, table_openrv } from '../access/table/table.ts';
import { aclcheck_error, object_aclcheck, pg_class_aclcheck } from '../catalog/aclchk.ts';
import { CheckUsageOnTypesInSingleRelExpr } from '../catalog/dependency.ts';
import { SystemAttributeByName, SystemAttributeDefinition } from '../catalog/heap.ts';
import { RangeVarAdjustRelationPersistence, RangeVarGetAndCheckCreationNamespace, RangeVarGetCreationNamespace, makeRangeVarFromNameList } from '../catalog/namespace.ts';
import { get_relkind_objtype } from '../catalog/objectaddress.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { RelationGetNotNullConstraints, get_relation_constraint_oid } from '../catalog/pg_constraint.ts';
import { checkMembershipInCurrentExtension, getIdentitySequence, get_index_constraint } from '../catalog/pg_depend.ts';
import { get_index_am_oid } from '../commands/amcmds.ts';
import { GetComment } from '../commands/comment.ts';
import { errorConflictingDefElem } from '../commands/define.ts';
import { ChooseRelationName, GetDefaultOpClass } from '../commands/indexcmds.ts';
import { sequence_options } from '../commands/sequence.ts';
import { check_of_type } from '../commands/tablecmds.ts';
import { get_tablespace_name } from '../commands/tablespace.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend, lcons, list_concat, list_copy, list_delete_nth_cell, list_free, list_make1_impl, list_make2_impl, list_make3_impl } from '../nodes/list.ts';
import { makeAlias, makeColumnDef, makeDefElem, makeFromExpr, makeFuncCall, makeNotNullConstraint, makeRangeVar, makeTypeNameFromOid } from '../nodes/makefuncs.ts';
import { exprLocation, exprType } from '../nodes/nodeFuncs.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { makeString } from '../nodes/value.ts';
import { expression_planner } from '../optimizer/plan/planner.ts';
import { evaluate_expr } from '../optimizer/util/clauses.ts';
import { transformStmt } from './analyze.ts';
import { SystemFuncName, SystemTypeName } from './gram.ts';
import { transformWhereClause } from './parse_clause.ts';
import { coerce_to_target_type } from './parse_coerce.ts';
import { assign_expr_collations } from './parse_collate.ts';
import { transformExpr } from './parse_expr.ts';
import { cancel_parser_errposition_callback, free_parsestate, make_parsestate, parser_errposition, setup_parser_errposition_callback } from './parse_node.ts';
import { addNSItemToQuery, addRangeTableEntryForRelation } from './parse_relation.ts';
import { FigureIndexColname } from './parse_target.ts';
import { LookupCollation, typenameType, typenameTypeId } from './parse_type.ts';
import { getInsertSelectQuery, map_variable_attnos, rangeTableEntry_used } from '../rewrite/rewriteManip.ts';
import { deconstruct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { deparse_context_for, deparse_expression, quote_qualified_identifier } from '../utils/adt/ruleutils.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { getBaseType, get_attname, get_attnum, get_attoptions, get_atttype, get_namespace_name, get_rel_name, get_rel_namespace, get_relname_relid, get_typcollation, type_is_multirange, type_is_range } from '../utils/cache/lsyscache.ts';
import { RelationGetPartitionKey } from '../utils/cache/partcache.ts';
import { RelationGetIndexExpressions, RelationGetIndexList, RelationGetIndexPredicate, RelationGetStatExtList } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { lookup_rowtype_tupdesc } from '../utils/cache/typcache.ts';
import { errcode, errdetail, errmsg, errmsg_internal } from '../utils/error/elog.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ConstrCheck } from '../../include/access/tupdesc.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { InvalidSubTransactionId, oidvector } from '../../include/c.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_am } from '../../include/catalog/pg_am.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { Anum_pg_class_reloptions, RELKIND_COMPOSITE_TYPE, RELKIND_FOREIGN_TABLE, RELKIND_INDEX, RELKIND_MATVIEW, RELKIND_PARTITIONED_INDEX, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_VIEW, RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RELPERSISTENCE_UNLOGGED, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_collation } from '../../include/catalog/pg_collation.ts';
import { FormData_pg_constraint } from '../../include/catalog/pg_constraint.ts';
import { Anum_pg_constraint_conexclop, ConstraintRelationId } from '../../include/catalog/pg_constraint_d.ts';
import { FormData_pg_index } from '../../include/catalog/pg_index.ts';
import { Anum_pg_index_indclass, Anum_pg_index_indcollation, Anum_pg_index_indexprs, Anum_pg_index_indpred, INDOPTION_DESC, INDOPTION_NULLS_FIRST } from '../../include/catalog/pg_index_d.ts';
import { FormData_pg_opclass } from '../../include/catalog/pg_opclass.ts';
import { FormData_pg_operator } from '../../include/catalog/pg_operator.ts';
import { FormData_pg_statistic_ext } from '../../include/catalog/pg_statistic_ext.ts';
import { Anum_pg_statistic_ext_stxexprs, Anum_pg_statistic_ext_stxkind, STATS_EXT_DEPENDENCIES, STATS_EXT_EXPRESSIONS, STATS_EXT_MCV, STATS_EXT_NDISTINCT, StatisticExtRelationId } from '../../include/catalog/pg_statistic_ext_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { CHAROID, INT2OID, INT4OID, INT8OID, OIDOID, TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { AMOID, CLAOID, COLLOID, CONSTROID, INDEXRELID, OPEROID, RELOID, STATEXTOID } from '../../include/catalog/syscache_ids.ts';
import { InvalidRelFileNumber } from '../../include/common/relpath.ts';
import { CMD_DELETE, CMD_INSERT, CMD_NOTHING, CMD_SELECT, CMD_UPDATE, CMD_UTILITY, T_A_Const, T_AlterSeqStmt, T_AlterTableCmd, T_AlterTableStmt, T_ColumnDef, T_ColumnRef, T_CommentStmt, T_Const, T_Constraint, T_CreateForeignTableStmt, T_CreateSeqStmt, T_CreateStatsStmt, T_CreateStmt, T_CreateTrigStmt, T_GrantStmt, T_IndexElem, T_IndexStmt, T_List, T_PartitionRangeDatum, T_Query, T_RangeTblRef, T_StatsElem, T_String, T_TableLikeClause, T_TypeCast, T_ViewStmt } from '../../include/nodes/nodes.ts';
import { ACL_SELECT, ACL_USAGE, AT_AddColumn, AT_AddConstraint, AT_AddIdentity, AT_AddIndex, AT_AddIndexConstraint, AT_AlterColumnGenericOptions, AT_AlterColumnType, AT_AttachPartition, AT_CookedColumnDefault, AT_DetachPartition, AT_SetIdentity, A_Const, AlterSeqStmt, AlterTableCmd, AlterTableStmt, CONSTR_ATTR_DEFERRABLE, CONSTR_ATTR_DEFERRED, CONSTR_ATTR_ENFORCED, CONSTR_ATTR_IMMEDIATE, CONSTR_ATTR_NOT_DEFERRABLE, CONSTR_ATTR_NOT_ENFORCED, CONSTR_CHECK, CONSTR_DEFAULT, CONSTR_EXCLUSION, CONSTR_FOREIGN, CONSTR_GENERATED, CONSTR_IDENTITY, CONSTR_NOTNULL, CONSTR_NULL, CONSTR_PRIMARY, CONSTR_UNIQUE, CREATE_TABLE_LIKE_COMMENTS, CREATE_TABLE_LIKE_COMPRESSION, CREATE_TABLE_LIKE_CONSTRAINTS, CREATE_TABLE_LIKE_DEFAULTS, CREATE_TABLE_LIKE_GENERATED, CREATE_TABLE_LIKE_IDENTITY, CREATE_TABLE_LIKE_INDEXES, CREATE_TABLE_LIKE_STATISTICS, CREATE_TABLE_LIKE_STORAGE, ColumnDef, CommentStmt, Constraint, CreateSeqStmt, CreateStatsStmt, CreateStmt, DROP_RESTRICT, IndexElem, IndexStmt, OBJECT_COLUMN, OBJECT_FOREIGN_TABLE, OBJECT_TABCONSTRAINT, OBJECT_TABLE, OBJECT_TYPE, PARTITION_RANGE_DATUM_MAXVALUE, PARTITION_RANGE_DATUM_MINVALUE, PARTITION_RANGE_DATUM_VALUE, PARTITION_STRATEGY_HASH, PARTITION_STRATEGY_LIST, PARTITION_STRATEGY_RANGE, PartitionRangeDatum, Query, SORTBY_DEFAULT, SORTBY_DESC, SORTBY_NULLS_DEFAULT, SORTBY_NULLS_FIRST, SORTBY_NULLS_LAST, StatsElem, TypeCast } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_last_cell, list_length, list_make_ptr_cell, list_nth, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { COERCE_EXPLICIT_CALL, COERCE_IMPLICIT_CAST, COERCION_ASSIGNMENT, PRS2_NEW_VARNO, PRS2_OLD_VARNO, RangeTblRef } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_ALTER_COL_TRANSFORM, EXPR_KIND_INDEX_EXPRESSION, EXPR_KIND_INDEX_PREDICATE, EXPR_KIND_PARTITION_BOUND, EXPR_KIND_STATS_EXPRESSION, EXPR_KIND_WHERE, ParseCallbackState } from '../../include/parser/parse_node.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { get_partition_col_collation, get_partition_col_typid, get_partition_col_typmod, get_partition_exprs, get_partition_natts, get_partition_strategy } from '../../include/utils/partcache.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, arrAt, elemAt, fieldBox, intPtr, makeNode, readI32, toInt16, toInt8 } from '../../runtime/c.ts';
import { DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { AttrMap } from '../../include/access/attmap.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleConstr, TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ColumnRef, CreateTrigStmt, DefElem, FuncCall, PartitionBoundSpec, PartitionCmd, PartitionRangeDatumKind, RuleStmt, TableLikeClause, TypeName, ViewStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Const, Expr, RangeVar } from '../../include/nodes/primnodes.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { PartitionKeyData } from '../../include/utils/partcache.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** State shared by transformCreateStmt and its subroutines */
export class CreateStmtContext extends Struct {
  /** overall parser state */
  pstate: ParseState = null;
  /** "CREATE [FOREIGN] TABLE" or "ALTER TABLE" */
  stmtType: Ptr = null;
  /** relation to create */
  relation: RangeVar = null;
  /** opened/locked rel, if ALTER */
  rel: RelationData = null;
  /** relations to inherit from */
  inhRelations: List = null;
  /** true if CREATE/ALTER FOREIGN TABLE */
  isforeign: boolean = false;
  /** true if altering existing table */
  isalter: boolean = false;
  /** ColumnDef items */
  columns: List = null;
  /** CHECK constraints */
  ckconstraints: List = null;
  /** NOT NULL constraints */
  nnconstraints: List = null;
  /** FOREIGN KEY constraints */
  fkconstraints: List = null;
  /** index-creating constraints */
  ixconstraints: List = null;
  /** LIKE clauses that need post-processing */
  likeclauses: List = null;
  blist: List = null;
  alist: List = null;
  /** PRIMARY KEY index, if any */
  pkey: IndexStmt = null;
  /** true if table is partitioned */
  ispartitioned: boolean = false;
  /** transformed FOR VALUES */
  partbound: PartitionBoundSpec = null;
  /** true if statement contains OF typename */
  ofType: boolean = false;
  $copy(s: any): void { this.pstate = s.pstate; this.stmtType = s.stmtType; this.relation = s.relation; this.rel = s.rel; this.inhRelations = s.inhRelations; this.isforeign = s.isforeign; this.isalter = s.isalter; this.columns = s.columns; this.ckconstraints = s.ckconstraints; this.nnconstraints = s.nnconstraints; this.fkconstraints = s.fkconstraints; this.ixconstraints = s.ixconstraints; this.likeclauses = s.likeclauses; this.blist = s.blist; this.alist = s.alist; this.pkey = s.pkey; this.ispartitioned = s.ispartitioned; this.partbound = s.partbound; this.ofType = s.ofType; }
  $clear(): void { this.pstate = null; this.stmtType = null; this.relation = null; this.rel = null; this.inhRelations = null; this.isforeign = false; this.isalter = false; this.columns = null; this.ckconstraints = null; this.nnconstraints = null; this.fkconstraints = null; this.ixconstraints = null; this.likeclauses = null; this.blist = null; this.alist = null; this.pkey = null; this.ispartitioned = false; this.partbound = null; this.ofType = false; }
  static at(p: CreateStmtContext, i: number): CreateStmtContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["pstate", 0, "ptr", 0], ["stmtType", 8, "ptr", 0], ["relation", 16, "ptr", 0], ["rel", 24, "ptr", 0], ["inhRelations", 32, "ptr", 0], ["isforeign", 40, "bool", 0], ["isalter", 41, "bool", 0], ["columns", 48, "ptr", 0], ["ckconstraints", 56, "ptr", 0], ["nnconstraints", 64, "ptr", 0], ["fkconstraints", 72, "ptr", 0], ["ixconstraints", 80, "ptr", 0], ["likeclauses", 88, "ptr", 0], ["blist", 96, "ptr", 0], ["alist", 104, "ptr", 0], ["pkey", 112, "ptr", 0], ["ispartitioned", 120, "bool", 0], ["partbound", 128, "ptr", 0], ["ofType", 136, "bool", 0]];
}

/** State shared by transformCreateSchemaStmtElements and its subroutines */
export class CreateSchemaStmtContext extends Struct {
  /** overall parse state */
  pstate: ParseState = null;
  /** name of schema */
  schemaname: Ptr = null;
  /** CREATE SEQUENCE items */
  sequences: List = null;
  /** CREATE TABLE items */
  tables: List = null;
  /** CREATE VIEW items */
  views: List = null;
  /** CREATE INDEX items */
  indexes: List = null;
  /** CREATE TRIGGER items */
  triggers: List = null;
  /** GRANT items */
  grants: List = null;
  /** generated ALTER ADD FOREIGN KEY items */
  foreign_keys$v: List = null;
  foreign_keys$p: Arr<List> = null;
  get foreign_keys(): List { const p = this.foreign_keys$p; return p === null ? this.foreign_keys$v : p[0]; }
  set foreign_keys(v: List) { const p = this.foreign_keys$p; if (p === null) this.foreign_keys$v = v; else p[0] = v; }
  get foreign_keys$(): Arr<List> { return (this.foreign_keys$p ??= fieldBox(this.foreign_keys$v, "ptr")); }
  $copy(s: any): void { this.pstate = s.pstate; this.schemaname = s.schemaname; this.sequences = s.sequences; this.tables = s.tables; this.views = s.views; this.indexes = s.indexes; this.triggers = s.triggers; this.grants = s.grants; this.foreign_keys = s.foreign_keys; }
  $clear(): void { this.pstate = null; this.schemaname = null; this.sequences = null; this.tables = null; this.views = null; this.indexes = null; this.triggers = null; this.grants = null; this.foreign_keys = null; }
  static at(p: CreateSchemaStmtContext, i: number): CreateSchemaStmtContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["pstate", 0, "ptr", 0], ["schemaname", 8, "ptr", 0], ["sequences", 16, "ptr", 0], ["tables", 24, "ptr", 0], ["views", 32, "ptr", 0], ["indexes", 40, "ptr", 0], ["triggers", 48, "ptr", 0], ["grants", 56, "ptr", 0], ["foreign_keys", 64, "ptr", 0]];
}

/** For error reports. */
const $c = 'parse_utilcmd.c';

// State shared by transformCreateStmt and its subroutines

// overall parser state

// "CREATE [FOREIGN] TABLE" or "ALTER TABLE"

// relation to create

// opened/locked rel, if ALTER

// relations to inherit from

// true if CREATE/ALTER FOREIGN TABLE

// true if altering existing table

// ColumnDef items

// CHECK constraints

// NOT NULL constraints

// FOREIGN KEY constraints

// index-creating constraints

// LIKE clauses that need post-processing

// "before list" of things to do before
// creating the table

// "after list" of things to do after creating
// the table

// PRIMARY KEY index, if any

// true if table is partitioned

// transformed FOR VALUES

// true if statement contains OF typename

// State shared by transformCreateSchemaStmtElements and its subroutines

// overall parse state

// name of schema

// CREATE SEQUENCE items

// CREATE TABLE items

// CREATE VIEW items

// CREATE INDEX items

// CREATE TRIGGER items

// GRANT items

// generated ALTER ADD FOREIGN KEY items

/**
 * transformCreateStmt -
 *   parse analysis for CREATE TABLE
 *
 * Returns a List of utility commands to be done in sequence.  One of these
 * will be the transformed CreateStmt, but there may be additional actions
 * to be done before and after the actual DefineRelation() call.
 * In addition to normal utility commands such as AlterTableStmt and
 * IndexStmt, the result list may contain TableLikeClause(s), representing
 * the need to perform additional parse analysis after DefineRelation().
 *
 * SQL allows constraints to be scattered all over, so thumb through
 * the columns and collect all constraints into one place.
 * If there are any implied indices (e.g. UNIQUE or PRIMARY KEY)
 * then expand those into multiple IndexStmt blocks.
 *   - thomas 1997-12-02
 */
export function transformCreateStmt(stmt: CreateStmt, queryString: Ptr): List {
  let pstate: ParseState = null;
  let result: List = null;
  let save_alist: List = null;
  let elements: ListCell = null;
  let namespaceid: Oid = 0;
  const existing_relid = [0];
  // Set up pstate
  pstate = make_parsestate(null);
  pstate.p_sourcetext = queryString;
  const pcbstate = new ParseCallbackState();
  // Look up the creation namespace.  This also checks permissions on the
  // target namespace, locks it against concurrent drops, checks for a
  // preexisting relation in that namespace with the same name, and updates
  // stmt->relation->relpersistence if the selected namespace is temporary.
  setup_parser_errposition_callback(pcbstate, pstate, stmt.relation.location);
  namespaceid = RangeVarGetAndCheckCreationNamespace(stmt.relation, NoLock, existing_relid);
  cancel_parser_errposition_callback(pcbstate);
  // If the relation already exists and the user specified "IF NOT EXISTS",
  // bail out with a NOTICE.
  if (stmt.if_not_exists && existing_relid[0] !== 0) {
    // If we are in an extension script, insist that the pre-existing
    // object be a member of the extension, to avoid security risks.
    const address = new ObjectAddress();
    address.classId = 1259;
    address.objectId = existing_relid[0];
    address.objectSubId = 0;
    checkMembershipInCurrentExtension(address);
    // OK to skip
    ereport(18, $c, 214, 'transformCreateStmt')?.(errcode(117571716), errmsg("relation \"%s\" already exists, skipping", stmt.relation.relname));
    return null;
  }
  // If the target relation name isn't schema-qualified, make it so.  This
  // prevents some corner cases in which added-on rewritten commands might
  // think they should apply to other relations that have the same name and
  // are earlier in the search path.  But a local temp table is effectively
  // specified to be in pg_temp, so no need for anything extra in that case.
  if (stmt.relation.schemaname === null && stmt.relation.relpersistence !== RELPERSISTENCE_TEMP) {
    stmt.relation.schemaname = get_namespace_name(namespaceid);
  }
  const cxt = new CreateStmtContext();
  // Set up CreateStmtContext
  cxt.pstate = pstate;
  if ((stmt as any as Node).type === T_CreateForeignTableStmt) {
    cxt.stmtType = $("CREATE FOREIGN TABLE");
    cxt.isforeign = true;
  } else {
    cxt.stmtType = $("CREATE TABLE");
    cxt.isforeign = false;
  }
  cxt.relation = stmt.relation;
  cxt.rel = null;
  cxt.inhRelations = stmt.inhRelations;
  cxt.isalter = false;
  cxt.columns = null;
  cxt.ckconstraints = null;
  cxt.nnconstraints = null;
  cxt.fkconstraints = null;
  cxt.ixconstraints = null;
  cxt.likeclauses = null;
  cxt.blist = null;
  cxt.alist = null;
  cxt.pkey = null;
  cxt.ispartitioned = stmt.partspec !== null;
  cxt.partbound = stmt.partbound;
  cxt.ofType = stmt.ofTypename !== null; // grammar enforces
  if (stmt.ofTypename) {
    transformOfType(cxt, stmt.ofTypename);
  }
  if (stmt.partspec) {
    if (stmt.inhRelations !== null && stmt.partbound === null) {
      throw ereport(21, $c, 269, 'transformCreateStmt')(errcode(117833860), errmsg("cannot create partitioned table as inheritance child"));
    }
  }
  // Run through each primary element in the table creation clause. Separate
  // column defs from constraints, and do preliminary analysis.
  for (let elements__state = { l: stmt.tableElts, i: 0 } as ForEachState; elements__state.l !== null && elements__state.i < elements__state.l.length ? (elements = ListCell.at(elements__state.l.elements, elements__state.i), 1) : (elements = null, 0); elements__state.i++) {
    const element: Node = elements.ptr_value;
    switch (element.type) {
      case T_ColumnDef:
        transformColumnDefinition(cxt, element as any as ColumnDef);
        break;
      case T_Constraint:
        transformTableConstraint(cxt, element as any as Constraint);
        break;
      case T_TableLikeClause:
        transformTableLikeClause(cxt, element as any as TableLikeClause);
        break;
      default:
        throw elog(21, $c, 297, 'transformCreateStmt')("unrecognized node type: %d", element.type | 0);
        break;
    }
  }
  // Transfer anything we already have in cxt.alist into save_alist, to keep
  // it separate from the output of transformIndexConstraints.  (This may
  // not be necessary anymore, but we'll keep doing it to preserve the
  // historical order of execution of the alist commands.)
  save_alist = cxt.alist;
  cxt.alist = null;
  // Before processing index constraints, which could include a primary key,
  // we must scan all not-null constraints to propagate the is_not_null flag
  // to each corresponding ColumnDef.  This is necessary because table-level
  // not-null constraints have not been marked in each ColumnDef, and the PK
  // processing code needs to know whether one constraint has already been
  // declared in order not to declare a redundant one.
  {
    let nn: Constraint = null;
    let nn__outerloop: Constraint = intPtr(1);
    for (; nn__outerloop; nn__outerloop = null) {
      for (let nn__state = { l: cxt.nnconstraints, i: 0 } as ForEachState; nn__state.l !== null && nn__state.i < nn__state.l.length && (nn = ListCell.at(nn__state.l.elements, nn__state.i).ptr_value, true); nn__state.i++) {
        const colname: Ptr = list_nth_cell(nn.keys, 0).ptr_value.sval;
        {
          let cd: ColumnDef = null;
          let cd__outerloop: ColumnDef = intPtr(1);
          for (; cd__outerloop; cd__outerloop = null) {
            for (let cd__state = { l: cxt.columns, i: 0 } as ForEachState; cd__state.l !== null && cd__state.i < cd__state.l.length && (cd = ListCell.at(cd__state.l.elements, cd__state.i).ptr_value, true); cd__state.i++) {
              // not our column?
              if (strcmp(cd.colname, colname) !== 0) {
                continue;
              }
              // Already marked not-null? Nothing to do
              if (cd.is_not_null) {
                break;
              }
              // Bingo, we're done for this constraint
              cd.is_not_null = true;
              break;
            }
          }
        }
      }
    }
  }
  // Postprocess constraints that give rise to index definitions.
  transformIndexConstraints(cxt);
  // Re-consideration of LIKE clauses should happen after creation of
  // indexes, but before creation of foreign keys.  This order is critical
  // because a LIKE clause may attempt to create a primary key.  If there's
  // also a pkey in the main CREATE TABLE list, creation of that will not
  // check for a duplicate at runtime (since index_check_primary_key()
  // expects that we rejected dups here).  Creation of the LIKE-generated
  // pkey behaves like ALTER TABLE ADD, so it will check, but obviously that
  // only works if it happens second.  On the other hand, we want to make
  // pkeys before foreign key constraints, in case the user tries to make a
  // self-referential FK.
  cxt.alist = list_concat(cxt.alist, cxt.likeclauses);
  // Postprocess foreign-key constraints.
  transformFKConstraints(cxt, true, false);
  // Postprocess check constraints.
  //
  // For regular tables all constraints can be marked valid immediately,
  // because the table is new therefore empty. Not so for foreign tables.
  transformCheckConstraints(cxt, !cxt.isforeign);
  // Output results.
  stmt.tableElts = cxt.columns;
  stmt.constraints = cxt.ckconstraints;
  stmt.nnconstraints = cxt.nnconstraints;
  result = lappend(cxt.blist, stmt);
  result = list_concat(result, cxt.alist);
  result = list_concat(result, save_alist);
  return result;
}

/**
 * generateSerialExtraStmts
 *   Generate CREATE SEQUENCE and ALTER SEQUENCE ... OWNED BY statements
 *   to create the sequence for a serial or identity column.
 *
 * This includes determining the name the sequence will have.  The caller
 * can ask to get back the name components by passing non-null pointers
 * for snamespace_p and sname_p.
 */
export function generateSerialExtraStmts(cxt: CreateStmtContext, column: ColumnDef, seqtypid: Oid, seqoptions: List, for_identity: boolean, col_exists: boolean, snamespace_p: Arr<Ptr>, sname_p: Arr<Ptr>): void {
  let option: ListCell = null;
  let nameEl: DefElem = null;
  let loggedEl: DefElem = null;
  let snamespaceid: Oid = 0;
  let snamespace: Ptr = null;
  let sname: Ptr = null;
  let seqpersistence: number = 0;
  let seqstmt: CreateSeqStmt = null;
  let altseqstmt: AlterSeqStmt = null;
  let attnamelist: List = null;
  // Make a copy of this as we may end up modifying it in the code below
  seqoptions = list_copy(seqoptions);
  // Check for non-SQL-standard options (not supported within CREATE
  // SEQUENCE, because they'd be redundant), and remove them from the
  // seqoptions list if found.
  for (let option__state = { l: seqoptions, i: 0 } as ForEachState; option__state.l !== null && option__state.i < option__state.l.length ? (option = ListCell.at(option__state.l.elements, option__state.i), 1) : (option = null, 0); option__state.i++) {
    const defel: DefElem = option.ptr_value;
    if (strcmp(defel.defname, $("sequence_name")) === 0) {
      if (nameEl) {
        errorConflictingDefElem(defel, cxt.pstate);
      }
      nameEl = defel;
      seqoptions = option__state.l = list_delete_nth_cell(seqoptions, option__state.i--);
    } else if (strcmp(defel.defname, $("logged")) === 0 || strcmp(defel.defname, $("unlogged")) === 0) {
      if (loggedEl) {
        errorConflictingDefElem(defel, cxt.pstate);
      }
      loggedEl = defel;
      seqoptions = option__state.l = list_delete_nth_cell(seqoptions, option__state.i--);
    }
  }
  // Determine namespace and name to use for the sequence.
  if (nameEl) {
    // Use specified name
    const rv: RangeVar = makeRangeVarFromNameList(nameEl.arg as any as List);
    snamespace = rv.schemaname;
    if (snamespace === null) {
      // Given unqualified SEQUENCE NAME, select namespace
      if (cxt.rel) {
        snamespaceid = cxt.rel.rd_rel.relnamespace;
      } else {
        snamespaceid = RangeVarGetCreationNamespace(cxt.relation);
      }
      snamespace = get_namespace_name(snamespaceid);
    }
    sname = rv.relname;
  } else {
    // Generate a name.
    //
    // Although we use ChooseRelationName, it's not guaranteed that the
    // selected sequence name won't conflict; given sufficiently long
    // field names, two different serial columns in the same table could
    // be assigned the same sequence name, and we'd not notice since we
    // aren't creating the sequence quite yet.  In practice this seems
    // quite unlikely to be a problem, especially since few people would
    // need two serial columns in one table.
    if (cxt.rel) {
      snamespaceid = cxt.rel.rd_rel.relnamespace;
    } else {
      snamespaceid = RangeVarGetCreationNamespace(cxt.relation);
      RangeVarAdjustRelationPersistence(cxt.relation, snamespaceid);
    }
    snamespace = get_namespace_name(snamespaceid);
    sname = ChooseRelationName(cxt.relation.relname, column.colname, $("seq"), snamespaceid, false);
  }
  ereport(14, $c, 489, 'generateSerialExtraStmts')?.(errmsg_internal("%s will create implicit sequence \"%s\" for serial column \"%s.%s\"", cxt.stmtType, sname, cxt.relation.relname, column.colname));
  // Determine the persistence of the sequence.  By default we copy the
  // persistence of the table, but if LOGGED or UNLOGGED was specified, use
  // that (as long as the table isn't TEMP).
  //
  // For CREATE TABLE, we get the persistence from cxt->relation, which
  // comes from the CreateStmt in progress.  For ALTER TABLE, the parser
  // won't set cxt->relation->relpersistence, but we have cxt->rel as the
  // existing table, so we copy the persistence from there.
  seqpersistence = toInt8(cxt.rel ? cxt.rel.rd_rel.relpersistence : cxt.relation.relpersistence);
  if (loggedEl) {
    if (seqpersistence === RELPERSISTENCE_TEMP) {
      throw ereport(21, $c, 508, 'generateSerialExtraStmts')(errcode(101056644), errmsg("cannot set logged status of a temporary sequence"), parser_errposition(cxt.pstate, loggedEl.location));
    } else if (strcmp(loggedEl.defname, $("logged")) === 0) {
      seqpersistence = RELPERSISTENCE_PERMANENT;
    } else {
      seqpersistence = RELPERSISTENCE_UNLOGGED;
    }
  }
  // Build a CREATE SEQUENCE command to create the sequence object, and add
  // it to the list of things to be done before this CREATE/ALTER TABLE.
  seqstmt = makeNode(CreateSeqStmt, T_CreateSeqStmt);
  seqstmt.for_identity = for_identity;
  seqstmt.sequence = makeRangeVar(snamespace, sname, -1);
  seqstmt.sequence.relpersistence = seqpersistence;
  seqstmt.options = seqoptions;
  // If a sequence data type was specified, add it to the options.  Prepend
  // to the list rather than append; in case a user supplied their own AS
  // clause, the "redundant options" error will point to their occurrence,
  // not our synthetic one.
  if (seqtypid) {
    seqstmt.options = lcons(makeDefElem($("as"), makeTypeNameFromOid(seqtypid, -1) as any as Node, -1), seqstmt.options);
  }
  // If this is ALTER ADD COLUMN, make sure the sequence will be owned by
  // the table's owner.  The current user might be someone else (perhaps a
  // superuser, or someone who's only a member of the owning role), but the
  // SEQUENCE OWNED BY mechanisms will bleat unless table and sequence have
  // exactly the same owning role.
  if (cxt.rel) {
    seqstmt.ownerId = cxt.rel.rd_rel.relowner;
  } else {
    seqstmt.ownerId = InvalidOid;
  }
  cxt.blist = lappend(cxt.blist, seqstmt);
  // Store the identity sequence name that we decided on.  ALTER TABLE ...
  // ADD COLUMN ... IDENTITY needs this so that it can fill the new column
  // with values from the sequence, while the association of the sequence
  // with the table is not set until after the ALTER TABLE.
  column.identitySequence = seqstmt.sequence;
  // Build an ALTER SEQUENCE ... OWNED BY command to mark the sequence as
  // owned by this column, and add it to the appropriate list of things to
  // be done along with this CREATE/ALTER TABLE.  In a CREATE or ALTER ADD
  // COLUMN, it must be done after the statement because we don't know the
  // column's attnum yet.  But if we do have the attnum (in AT_AddIdentity),
  // we can do the marking immediately, which improves some ALTER TABLE
  // behaviors.
  altseqstmt = makeNode(AlterSeqStmt, T_AlterSeqStmt);
  altseqstmt.sequence = makeRangeVar(snamespace, sname, -1);
  attnamelist = list_make3_impl(T_List, list_make_ptr_cell(makeString(snamespace)), list_make_ptr_cell(makeString(cxt.relation.relname)), list_make_ptr_cell(makeString(column.colname)));
  altseqstmt.options = list_make1_impl(T_List, list_make_ptr_cell(makeDefElem($("owned_by"), attnamelist as any as Node, -1)));
  altseqstmt.for_identity = for_identity;
  if (col_exists) {
    cxt.blist = lappend(cxt.blist, altseqstmt);
  } else {
    cxt.alist = lappend(cxt.alist, altseqstmt);
  }
  if (snamespace_p) {
    snamespace_p[0] = snamespace;
  }
  if (sname_p) {
    sname_p[0] = sname;
  }
}

/**
 * transformColumnDefinition -
 *   transform a single ColumnDef within CREATE TABLE
 *   Also used in ALTER TABLE ADD COLUMN
 */
export function transformColumnDefinition(cxt: CreateStmtContext, column: ColumnDef): void {
  let is_serial: boolean = false;
  let saw_nullable: boolean = false;
  let saw_default: boolean = false;
  let saw_identity: boolean = false;
  let saw_generated: boolean = false;
  let need_notnull: boolean = false;
  let disallow_noinherit_notnull: boolean = false;
  let notnull_constraint: Constraint = null;
  cxt.columns = lappend(cxt.columns, column);
  // Check for SERIAL pseudo-types
  is_serial = false;
  if (column.typeName !== null && list_length(column.typeName.names) === 1 && !column.typeName.pct_type) {
    const typname: Ptr = list_nth_cell(column.typeName.names, 0).ptr_value.sval;
    if (strcmp(typname, $("smallserial")) === 0 || strcmp(typname, $("serial2")) === 0) {
      is_serial = true;
      column.typeName.names = null;
      column.typeName.typeOid = INT2OID;
    } else if (strcmp(typname, $("serial")) === 0 || strcmp(typname, $("serial4")) === 0) {
      is_serial = true;
      column.typeName.names = null;
      column.typeName.typeOid = INT4OID;
    } else if (strcmp(typname, $("bigserial")) === 0 || strcmp(typname, $("serial8")) === 0) {
      is_serial = true;
      column.typeName.names = null;
      column.typeName.typeOid = INT8OID;
    }
    // We have to reject "serial[]" explicitly, because once we've set
    // typeid, LookupTypeName won't notice arrayBounds.  We don't need any
    // special coding for serial(typmod) though.
    if (is_serial && column.typeName.arrayBounds !== null) {
      throw ereport(21, $c, 646, 'transformColumnDefinition')(errcode(1088), errmsg("array of serial is not implemented"), parser_errposition(cxt.pstate, column.typeName.location));
    }
  }
  // Do necessary work on the column type declaration
  if (column.typeName) {
    transformColumnType(cxt, column);
  }
  // Special actions for SERIAL pseudo-types
  if (is_serial) {
    const snamespace = [null] as Arr<Ptr>;
    const sname = [null] as Arr<Ptr>;
    let qstring: Ptr = null;
    let snamenode: A_Const = null;
    let castnode: TypeCast = null;
    let funccallnode: FuncCall = null;
    let constraint: Constraint = null;
    generateSerialExtraStmts(cxt, column, column.typeName.typeOid, null, false, false, snamespace, sname);
    // Create appropriate constraints for SERIAL.  We do this in full,
    // rather than shortcutting, so that we will detect any conflicting
    // constraints the user wrote (like a different DEFAULT).
    //
    // Create an expression tree representing the function call
    // nextval('sequencename').  We cannot reduce the raw tree to cooked
    // form until after the sequence is created, but there's no need to do
    // so.
    qstring = quote_qualified_identifier(snamespace[0], sname[0]);
    snamenode = makeNode(A_Const, T_A_Const);
    snamenode.val.type = T_String;
    snamenode.val.sval = qstring;
    snamenode.location = -1;
    castnode = makeNode(TypeCast, T_TypeCast);
    castnode.typeName = SystemTypeName($("regclass"));
    castnode.arg = snamenode as any as Node;
    castnode.location = -1;
    funccallnode = makeFuncCall(SystemFuncName($("nextval")), list_make1_impl(T_List, list_make_ptr_cell(castnode)), COERCE_EXPLICIT_CALL, -1);
    constraint = makeNode(Constraint, T_Constraint);
    constraint.contype = CONSTR_DEFAULT;
    constraint.location = -1;
    constraint.raw_expr = funccallnode as any as Node;
    constraint.cooked_expr = null;
    column.constraints = lappend(column.constraints, constraint);
    // have a not-null constraint added later
    need_notnull = true;
    disallow_noinherit_notnull = true;
  }
  // Process column constraints, if any...
  transformConstraintAttrs(cxt.pstate, column.constraints);
  // First, scan the column's constraints to see if a not-null constraint
  // that we add must be prevented from being NO INHERIT.  This should be
  // enforced only for PRIMARY KEY, not IDENTITY or SERIAL.  However, if the
  // not-null constraint is specified as a table constraint rather than as a
  // column constraint, AddRelationNotNullConstraints would raise an error
  // if a NO INHERIT mismatch is found.  To avoid inconsistently disallowing
  // it in the table constraint case but not the column constraint case, we
  // disallow it here as well.  Maybe AddRelationNotNullConstraints can be
  // improved someday, so that it doesn't complain, and then we can remove
  // the restriction for SERIAL and IDENTITY here as well.
  if (!disallow_noinherit_notnull) {
    {
      let constraint: Constraint = null;
      let constraint__outerloop: Constraint = intPtr(1);
      for (; constraint__outerloop; constraint__outerloop = null) {
        for (let constraint__state = { l: column.constraints, i: 0 } as ForEachState; constraint__state.l !== null && constraint__state.i < constraint__state.l.length && (constraint = ListCell.at(constraint__state.l.elements, constraint__state.i).ptr_value, true); constraint__state.i++) {
          switch (constraint.contype) {
            case CONSTR_IDENTITY:
            case CONSTR_PRIMARY:
              disallow_noinherit_notnull = true;
              break;
            default:
              break;
          }
        }
      }
    }
  }
  // Now scan them again to do full processing
  saw_nullable = false;
  saw_default = false;
  saw_identity = false;
  saw_generated = false;
  {
    let constraint: Constraint = null;
    let constraint__outerloop: Constraint = intPtr(1);
    for (; constraint__outerloop; constraint__outerloop = null) {
      for (let constraint__state = { l: column.constraints, i: 0 } as ForEachState; constraint__state.l !== null && constraint__state.i < constraint__state.l.length && (constraint = ListCell.at(constraint__state.l.elements, constraint__state.i).ptr_value, true); constraint__state.i++) {
        switch (constraint.contype) {
          case CONSTR_NULL:
            if (saw_nullable && column.is_not_null || need_notnull) {
              throw ereport(21, $c, 751, 'transformColumnDefinition')(errcode(16801924), errmsg("conflicting NULL/NOT NULL declarations for column \"%s\" of table \"%s\"", column.colname, cxt.relation.relname), parser_errposition(cxt.pstate, constraint.location));
            }
            column.is_not_null = false;
            saw_nullable = true;
            break;
          case CONSTR_NOTNULL:
            if (cxt.ispartitioned && constraint.is_no_inherit) {
              throw ereport(21, $c, 763, 'transformColumnDefinition')(errcode(1088), errmsg("not-null constraints on partitioned tables cannot be NO INHERIT"));
            }
            // Disallow conflicting [NOT] NULL markings
            if (saw_nullable && !column.is_not_null) {
              throw ereport(21, $c, 769, 'transformColumnDefinition')(errcode(16801924), errmsg("conflicting NULL/NOT NULL declarations for column \"%s\" of table \"%s\"", column.colname, cxt.relation.relname), parser_errposition(cxt.pstate, constraint.location));
            }
            if (disallow_noinherit_notnull && constraint.is_no_inherit) {
              throw ereport(21, $c, 777, 'transformColumnDefinition')(errcode(16801924), errmsg("conflicting NO INHERIT declarations for not-null constraints on column \"%s\"", column.colname));
            }
            // If this is the first time we see this column being marked
            // not-null, add the constraint entry and keep track of it.
            // Also, remove previous markings that we need one.
            //
            // If this is a redundant not-null specification, just check
            // that it doesn't conflict with what was specified earlier.
            //
            // Any conflicts with table constraints will be further
            // checked in AddRelationNotNullConstraints().
            if (!column.is_not_null) {
              column.is_not_null = true;
              saw_nullable = true;
              need_notnull = false;
              constraint.keys = list_make1_impl(T_List, list_make_ptr_cell(makeString(column.colname)));
              notnull_constraint = constraint;
              cxt.nnconstraints = lappend(cxt.nnconstraints, constraint);
            } else if (notnull_constraint) {
              if (constraint.conname !== null && notnull_constraint.conname !== null && strcmp(notnull_constraint.conname, constraint.conname) !== 0) {
                throw elog(21, $c, 808, 'transformColumnDefinition')("conflicting not-null constraint names \"%s\" and \"%s\"", notnull_constraint.conname, constraint.conname);
              }
              if (notnull_constraint.is_no_inherit !== constraint.is_no_inherit) {
                throw ereport(21, $c, 812, 'transformColumnDefinition')(errcode(16801924), errmsg("conflicting NO INHERIT declarations for not-null constraints on column \"%s\"", column.colname));
              }
              if (notnull_constraint.conname === null && constraint.conname !== null) {
                notnull_constraint.conname = constraint.conname;
              }
            }
            break;
          case CONSTR_DEFAULT:
            if (saw_default) {
              throw ereport(21, $c, 825, 'transformColumnDefinition')(errcode(16801924), errmsg("multiple default values specified for column \"%s\" of table \"%s\"", column.colname, cxt.relation.relname), parser_errposition(cxt.pstate, constraint.location));
            }
            column.raw_default = constraint.raw_expr;
            saw_default = true;
            break;
          case CONSTR_IDENTITY:
            {
              let ctype: HeapTupleData = null;
              let typeOid: Oid = 0;
              if (cxt.ofType) {
                throw ereport(21, $c, 842, 'transformColumnDefinition')(errcode(1088), errmsg("identity columns are not supported on typed tables"));
              }
              if (cxt.partbound) {
                throw ereport(21, $c, 846, 'transformColumnDefinition')(errcode(1088), errmsg("identity columns are not supported on partitions"));
              }
              ctype = typenameType(cxt.pstate, column.typeName, null);
              typeOid = FormData_pg_type.of(GETSTRUCT(ctype)).oid;
              ReleaseSysCache(ctype);
              if (saw_identity) {
                throw ereport(21, $c, 855, 'transformColumnDefinition')(errcode(16801924), errmsg("multiple identity specifications for column \"%s\" of table \"%s\"", column.colname, cxt.relation.relname), parser_errposition(cxt.pstate, constraint.location));
              }
              generateSerialExtraStmts(cxt, column, typeOid, constraint.options, true, false, null, null);
              column.identity = constraint.generated_when;
              saw_identity = true;
              // Identity columns are always NOT NULL, but we may have a
              // constraint already.
              if (!saw_nullable) {
                need_notnull = true;
              } else if (!column.is_not_null) {
                throw ereport(21, $c, 877, 'transformColumnDefinition')(errcode(16801924), errmsg("conflicting NULL/NOT NULL declarations for column \"%s\" of table \"%s\"", column.colname, cxt.relation.relname), parser_errposition(cxt.pstate, constraint.location));
              }
              break;
            }
          case CONSTR_GENERATED:
            if (cxt.ofType) {
              throw ereport(21, $c, 888, 'transformColumnDefinition')(errcode(1088), errmsg("generated columns are not supported on typed tables"));
            }
            if (saw_generated) {
              throw ereport(21, $c, 892, 'transformColumnDefinition')(errcode(16801924), errmsg("multiple generation clauses specified for column \"%s\" of table \"%s\"", column.colname, cxt.relation.relname), parser_errposition(cxt.pstate, constraint.location));
            }
            column.generated = constraint.generated_kind;
            column.raw_default = constraint.raw_expr;
            saw_generated = true;
            break;
          case CONSTR_CHECK:
            cxt.ckconstraints = lappend(cxt.ckconstraints, constraint);
            break;
          case CONSTR_PRIMARY:
            if (saw_nullable && !column.is_not_null) {
              throw ereport(21, $c, 910, 'transformColumnDefinition')(errcode(16801924), errmsg("conflicting NULL/NOT NULL declarations for column \"%s\" of table \"%s\"", column.colname, cxt.relation.relname), parser_errposition(cxt.pstate, constraint.location));
            }
            need_notnull = true;
            if (cxt.isforeign) {
              throw ereport(21, $c, 919, 'transformColumnDefinition')(errcode(1088), errmsg("primary key constraints are not supported on foreign tables"), parser_errposition(cxt.pstate, constraint.location));
            }
          case CONSTR_UNIQUE:
            if (cxt.isforeign) {
              throw ereport(21, $c, 928, 'transformColumnDefinition')(errcode(1088), errmsg("unique constraints are not supported on foreign tables"), parser_errposition(cxt.pstate, constraint.location));
            }
            if (constraint.keys === null) {
              constraint.keys = list_make1_impl(T_List, list_make_ptr_cell(makeString(column.colname)));
            }
            cxt.ixconstraints = lappend(cxt.ixconstraints, constraint);
            break;
          case CONSTR_EXCLUSION:
            // grammar does not allow EXCLUDE as a column constraint
            throw elog(21, $c, 940, 'transformColumnDefinition')("column exclusion constraints are not supported");
            break;
          case CONSTR_FOREIGN:
            if (cxt.isforeign) {
              throw ereport(21, $c, 945, 'transformColumnDefinition')(errcode(1088), errmsg("foreign key constraints are not supported on foreign tables"), parser_errposition(cxt.pstate, constraint.location));
            }
            // Fill in the current attribute's name and throw it into the
            // list of FK constraints to be processed later.
            constraint.fk_attrs = list_make1_impl(T_List, list_make_ptr_cell(makeString(column.colname)));
            cxt.fkconstraints = lappend(cxt.fkconstraints, constraint);
            break;
          case CONSTR_ATTR_DEFERRABLE:
          case CONSTR_ATTR_NOT_DEFERRABLE:
          case CONSTR_ATTR_DEFERRED:
          case CONSTR_ATTR_IMMEDIATE:
          case CONSTR_ATTR_ENFORCED:
          case CONSTR_ATTR_NOT_ENFORCED:
            // transformConstraintAttrs took care of these
            break;
          default:
            throw elog(21, $c, 969, 'transformColumnDefinition')("unrecognized constraint type: %d", constraint.contype);
            break;
        }
        if (saw_default && saw_identity) {
          throw ereport(21, $c, 975, 'transformColumnDefinition')(errcode(16801924), errmsg("both default and identity specified for column \"%s\" of table \"%s\"", column.colname, cxt.relation.relname), parser_errposition(cxt.pstate, constraint.location));
        }
        if (saw_default && saw_generated) {
          throw ereport(21, $c, 983, 'transformColumnDefinition')(errcode(16801924), errmsg("both default and generation expression specified for column \"%s\" of table \"%s\"", column.colname, cxt.relation.relname), parser_errposition(cxt.pstate, constraint.location));
        }
        if (saw_identity && saw_generated) {
          throw ereport(21, $c, 991, 'transformColumnDefinition')(errcode(16801924), errmsg("both identity and generation expression specified for column \"%s\" of table \"%s\"", column.colname, cxt.relation.relname), parser_errposition(cxt.pstate, constraint.location));
        }
      }
    }
  }
  // If we need a not-null constraint for PRIMARY KEY, SERIAL or IDENTITY,
  // and one was not explicitly specified, add one now.
  if (need_notnull && !(saw_nullable && column.is_not_null)) {
    column.is_not_null = true;
    notnull_constraint = makeNotNullConstraint(makeString(column.colname));
    cxt.nnconstraints = lappend(cxt.nnconstraints, notnull_constraint);
  }
  // If needed, generate ALTER FOREIGN TABLE ALTER COLUMN statement to add
  // per-column foreign data wrapper options to this column after creation.
  if (column.fdwoptions !== null) {
    let stmt: AlterTableStmt = null;
    let cmd: AlterTableCmd = null;
    cmd = makeNode(AlterTableCmd, T_AlterTableCmd);
    cmd.subtype = AT_AlterColumnGenericOptions;
    cmd.name = column.colname;
    cmd.def = column.fdwoptions as any as Node;
    cmd.behavior = DROP_RESTRICT;
    cmd.missing_ok = false;
    stmt = makeNode(AlterTableStmt, T_AlterTableStmt);
    stmt.relation = cxt.relation;
    stmt.cmds = null;
    stmt.objtype = OBJECT_FOREIGN_TABLE;
    stmt.cmds = lappend(stmt.cmds, cmd);
    cxt.alist = lappend(cxt.alist, stmt);
  }
}

/**
 * transformTableConstraint
 *   transform a Constraint node within CREATE TABLE or ALTER TABLE
 */
export function transformTableConstraint(cxt: CreateStmtContext, constraint: Constraint): void {
  switch (constraint.contype) {
    case CONSTR_PRIMARY:
      if (cxt.isforeign) {
        throw ereport(21, $c, 1047, 'transformTableConstraint')(errcode(1088), errmsg("primary key constraints are not supported on foreign tables"), parser_errposition(cxt.pstate, constraint.location));
      }
      cxt.ixconstraints = lappend(cxt.ixconstraints, constraint);
      break;
    case CONSTR_UNIQUE:
      if (cxt.isforeign) {
        throw ereport(21, $c, 1057, 'transformTableConstraint')(errcode(1088), errmsg("unique constraints are not supported on foreign tables"), parser_errposition(cxt.pstate, constraint.location));
      }
      cxt.ixconstraints = lappend(cxt.ixconstraints, constraint);
      break;
    case CONSTR_EXCLUSION:
      if (cxt.isforeign) {
        throw ereport(21, $c, 1067, 'transformTableConstraint')(errcode(1088), errmsg("exclusion constraints are not supported on foreign tables"), parser_errposition(cxt.pstate, constraint.location));
      }
      cxt.ixconstraints = lappend(cxt.ixconstraints, constraint);
      break;
    case CONSTR_CHECK:
      cxt.ckconstraints = lappend(cxt.ckconstraints, constraint);
      break;
    case CONSTR_NOTNULL:
      if (cxt.ispartitioned && constraint.is_no_inherit) {
        throw ereport(21, $c, 1081, 'transformTableConstraint')(errcode(1088), errmsg("not-null constraints on partitioned tables cannot be NO INHERIT"));
      }
      cxt.nnconstraints = lappend(cxt.nnconstraints, constraint);
      break;
    case CONSTR_FOREIGN:
      if (cxt.isforeign) {
        throw ereport(21, $c, 1090, 'transformTableConstraint')(errcode(1088), errmsg("foreign key constraints are not supported on foreign tables"), parser_errposition(cxt.pstate, constraint.location));
      }
      cxt.fkconstraints = lappend(cxt.fkconstraints, constraint);
      break;
    case CONSTR_NULL:
    case CONSTR_DEFAULT:
    case CONSTR_ATTR_DEFERRABLE:
    case CONSTR_ATTR_NOT_DEFERRABLE:
    case CONSTR_ATTR_DEFERRED:
    case CONSTR_ATTR_IMMEDIATE:
    case CONSTR_ATTR_ENFORCED:
    case CONSTR_ATTR_NOT_ENFORCED:
      throw elog(21, $c, 1106, 'transformTableConstraint')("invalid context for constraint type %d", constraint.contype);
      break;
    default:
      throw elog(21, $c, 1111, 'transformTableConstraint')("unrecognized constraint type: %d", constraint.contype);
      break;
  }
}

/**
 * transformTableLikeClause
 *
 * Change the LIKE <srctable> portion of a CREATE TABLE statement into
 * column definitions that recreate the user defined column portions of
 * <srctable>.  Also, if there are any LIKE options that we can't fully
 * process at this point, add the TableLikeClause to cxt->likeclauses, which
 * will cause utility.c to call expandTableLikeClause() after the new
 * table has been created.
 *
 * Some options are ignored.  For example, as foreign tables have no storage,
 * these INCLUDING options have no effect: STORAGE, COMPRESSION, IDENTITY
 * and INDEXES.  Similarly, INCLUDING INDEXES is ignored from a view.
 */
export function transformTableLikeClause(cxt: CreateStmtContext, table_like_clause: TableLikeClause): void {
  let parent_attno: AttrNumber = 0;
  let relation: RelationData = null;
  let tupleDesc: TupleDescData = null;
  let aclresult: AclResult = 0;
  let comment: Ptr = null;
  const pcbstate = new ParseCallbackState();
  setup_parser_errposition_callback(pcbstate, cxt.pstate, table_like_clause.relation.location);
  // Open the relation referenced by the LIKE clause
  relation = relation_openrv(table_like_clause.relation, AccessShareLock);
  if (relation.rd_rel.relkind !== RELKIND_RELATION && relation.rd_rel.relkind !== RELKIND_VIEW && relation.rd_rel.relkind !== RELKIND_MATVIEW && relation.rd_rel.relkind !== RELKIND_COMPOSITE_TYPE && relation.rd_rel.relkind !== RELKIND_FOREIGN_TABLE && relation.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 1153, 'transformTableLikeClause')(errcode(151027844), errmsg("relation \"%s\" is invalid in LIKE clause", relation.rd_rel.relname.data), errdetail_relkind_not_supported(relation.rd_rel.relkind));
  }
  cancel_parser_errposition_callback(pcbstate);
  // Check for privileges
  if (relation.rd_rel.relkind === RELKIND_COMPOSITE_TYPE) {
    aclresult = object_aclcheck(TypeRelationId, relation.rd_rel.reltype, GetUserId(), 256n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_TYPE, relation.rd_rel.relname.data);
    }
  } else {
    aclresult = pg_class_aclcheck(relation.rd_id, GetUserId(), 2n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, get_relkind_objtype(relation.rd_rel.relkind), relation.rd_rel.relname.data);
    }
  }
  tupleDesc = relation.rd_att;
  // Insert the copied attributes into the cxt for the new table definition.
  // We must do this now so that they appear in the table in the relative
  // position where the LIKE clause is, as required by SQL99.
  for (parent_attno = 1; parent_attno <= tupleDesc.natts; parent_attno++) {
    const attribute: FormData_pg_attribute = TupleDescAttr(tupleDesc, parent_attno - 1);
    let def: ColumnDef = null;
    // Ignore dropped columns in the parent.
    if (attribute.attisdropped) {
      continue;
    }
    // Create a new column definition
    def = makeColumnDef(attribute.attname.data, attribute.atttypid, attribute.atttypmod, attribute.attcollation);
    // Add to column list
    cxt.columns = lappend(cxt.columns, def);
    // Although we don't transfer the column's default/generation
    // expression now, we need to mark it GENERATED if appropriate.
    if (attribute.atthasdef && attribute.attgenerated !== 0 && (table_like_clause.options & CREATE_TABLE_LIKE_GENERATED) !== 0) {
      def.generated = attribute.attgenerated;
    }
    // Copy identity if requested
    if (attribute.attidentity !== 0 && (table_like_clause.options & CREATE_TABLE_LIKE_IDENTITY) !== 0 && !cxt.isforeign) {
      let seq_relid: Oid = 0;
      let seq_options: List = null;
      // find sequence owned by old column; extract sequence parameters;
      // build new create sequence command
      seq_relid = getIdentitySequence(relation, attribute.attnum, false);
      seq_options = sequence_options(seq_relid);
      generateSerialExtraStmts(cxt, def, InvalidOid, seq_options, true, false, null, null);
      def.identity = attribute.attidentity;
    }
    // Likewise, copy storage if requested
    if ((table_like_clause.options & CREATE_TABLE_LIKE_STORAGE) !== 0 && !cxt.isforeign) {
      def.storage = attribute.attstorage;
    } else {
      def.storage = 0;
    }
    // Likewise, copy compression if requested
    if ((table_like_clause.options & CREATE_TABLE_LIKE_COMPRESSION) !== 0 && attribute.attcompression !== 0 /* \x0 */ && !cxt.isforeign) {
      def.compression = pstrdup(GetCompressionMethodName(attribute.attcompression));
    } else {
      def.compression = null;
    }
    // Likewise, copy comment if requested
    if ((table_like_clause.options & CREATE_TABLE_LIKE_COMMENTS) !== 0 && (comment = GetComment(attribute.attrelid, RelationRelationId, attribute.attnum)) !== null) {
      const stmt: CommentStmt = makeNode(CommentStmt, T_CommentStmt);
      stmt.objtype = OBJECT_COLUMN;
      stmt.object = list_make3_impl(T_List, list_make_ptr_cell(makeString(cxt.relation.schemaname)), list_make_ptr_cell(makeString(cxt.relation.relname)), list_make_ptr_cell(makeString(def.colname))) as any as Node;
      stmt.comment = comment;
      cxt.alist = lappend(cxt.alist, stmt);
    }
  }
  // Reproduce not-null constraints, if any, by copying them.  We do this
  // regardless of options given.
  if (tupleDesc.constr !== null && tupleDesc.constr.has_not_null) {
    let lst: List = null;
    lst = RelationGetNotNullConstraints(relation.rd_id, false, true);
    cxt.nnconstraints = list_concat(cxt.nnconstraints, lst);
    // Copy comments on not-null constraints
    if (table_like_clause.options & CREATE_TABLE_LIKE_COMMENTS) {
      {
        let nnconstr: Constraint = null;
        let nnconstr__outerloop: Constraint = intPtr(1);
        for (; nnconstr__outerloop; nnconstr__outerloop = null) {
          for (let nnconstr__state = { l: lst, i: 0 } as ForEachState; nnconstr__state.l !== null && nnconstr__state.i < nnconstr__state.l.length && (nnconstr = ListCell.at(nnconstr__state.l.elements, nnconstr__state.i).ptr_value, true); nnconstr__state.i++) {
            if ((comment = GetComment(get_relation_constraint_oid(relation.rd_id, nnconstr.conname, false), ConstraintRelationId, 0)) !== null) {
              const stmt: CommentStmt = makeNode(CommentStmt, T_CommentStmt);
              stmt.objtype = OBJECT_TABCONSTRAINT;
              stmt.object = list_make3_impl(T_List, list_make_ptr_cell(makeString(cxt.relation.schemaname)), list_make_ptr_cell(makeString(cxt.relation.relname)), list_make_ptr_cell(makeString(nnconstr.conname))) as any as Node;
              stmt.comment = comment;
              cxt.alist = lappend(cxt.alist, stmt);
            }
          }
        }
      }
    }
  }
  // We cannot yet deal with defaults, CHECK constraints, indexes, or
  // statistics, since we don't yet know what column numbers the copied
  // columns will have in the finished table.  If any of those options are
  // specified, add the LIKE clause to cxt->likeclauses so that
  // expandTableLikeClause will be called after we do know that.
  //
  // In order for this to work, we remember the relation OID so that
  // expandTableLikeClause is certain to open the same table.
  if (table_like_clause.options & (CREATE_TABLE_LIKE_DEFAULTS | CREATE_TABLE_LIKE_GENERATED | CREATE_TABLE_LIKE_CONSTRAINTS | CREATE_TABLE_LIKE_INDEXES | CREATE_TABLE_LIKE_STATISTICS)) {
    table_like_clause.relationOid = relation.rd_id;
    cxt.likeclauses = lappend(cxt.likeclauses, table_like_clause);
  }
  // Close the parent rel, but keep our AccessShareLock on it until xact
  // commit.  That will prevent someone else from deleting or ALTERing the
  // parent before we can run expandTableLikeClause.
  table_close(relation, NoLock);
}

/**
 * expandTableLikeClause
 *
 * Process LIKE options that require knowing the final column numbers
 * assigned to the new table's columns.  This executes after we have
 * run DefineRelation for the new table.  It returns a list of utility
 * commands that should be run to generate indexes etc.
 */
export function expandTableLikeClause(heapRel: RangeVar, table_like_clause: TableLikeClause): List {
  let result: List = null;
  let atsubcmds: List = null;
  let parent_attno: AttrNumber = 0;
  let relation: RelationData = null;
  let childrel: RelationData = null;
  let tupleDesc: TupleDescData = null;
  let constr: TupleConstr = null;
  let attmap: AttrMap = null;
  let comment: Ptr = null;
  // Open the relation referenced by the LIKE clause.  We should still have
  // the table lock obtained by transformTableLikeClause (and this'll throw
  // an assertion failure if not).  Hence, no need to recheck privileges
  // etc.  We must open the rel by OID not name, to be sure we get the same
  // table.
  if (table_like_clause.relationOid === 0) {
    throw elog(21, $c, 1370, 'expandTableLikeClause')("expandTableLikeClause called on untransformed LIKE clause");
  }
  relation = relation_open(table_like_clause.relationOid, NoLock);
  tupleDesc = relation.rd_att;
  constr = tupleDesc.constr;
  // Open the newly-created child relation; we have lock on that too.
  childrel = relation_openrv(heapRel, NoLock);
  // Construct a map from the LIKE relation's attnos to the child rel's.
  // This re-checks type match etc, although it shouldn't be possible to
  // have a failure since both tables are locked.
  attmap = build_attrmap_by_name(childrel.rd_att, tupleDesc, false);
  // Process defaults, if required.
  if ((table_like_clause.options & (CREATE_TABLE_LIKE_DEFAULTS | CREATE_TABLE_LIKE_GENERATED)) !== 0 && constr !== null) {
    for (parent_attno = 1; parent_attno <= tupleDesc.natts; parent_attno++) {
      const attribute: FormData_pg_attribute = TupleDescAttr(tupleDesc, parent_attno - 1);
      // Ignore dropped columns in the parent.
      if (attribute.attisdropped) {
        continue;
      }
      // Copy default, if present and it should be copied.  We have
      // separate options for plain default expressions and GENERATED
      // defaults.
      if (attribute.atthasdef && (attribute.attgenerated ? table_like_clause.options & CREATE_TABLE_LIKE_GENERATED : table_like_clause.options & CREATE_TABLE_LIKE_DEFAULTS) !== 0) {
        let this_default: Node = null;
        let atsubcmd: AlterTableCmd = null;
        const found_whole_row = [false];
        this_default = TupleDescGetDefault(tupleDesc, parent_attno);
        if (this_default === null) {
          throw elog(21, $c, 1426, 'expandTableLikeClause')("default expression not found for attribute %d of relation \"%s\"", parent_attno, relation.rd_rel.relname.data);
        }
        atsubcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
        atsubcmd.subtype = AT_CookedColumnDefault;
        atsubcmd.num = attmap.attnums[parent_attno - 1];
        atsubcmd.def = map_variable_attnos(this_default, 1, 0, attmap, InvalidOid, found_whole_row);
        // Prevent this for the same reason as for constraints below.
        // Note that defaults cannot contain any vars, so it's OK that
        // the error message refers to generated columns.
        if (found_whole_row[0]) {
          throw ereport(21, $c, 1444, 'expandTableLikeClause')(errcode(1088), errmsg("cannot convert whole-row table reference"), errdetail("Generation expression for column \"%s\" contains a whole-row reference to table \"%s\".", attribute.attname.data, relation.rd_rel.relname.data));
        }
        atsubcmds = lappend(atsubcmds, atsubcmd);
      }
    }
  }
  // Copy CHECK constraints if requested, being careful to adjust attribute
  // numbers so they match the child.
  if ((table_like_clause.options & CREATE_TABLE_LIKE_CONSTRAINTS) !== 0 && constr !== null) {
    let ccnum: number = 0;
    for (ccnum = 0; ccnum < constr.num_check; ccnum++) {
      const ccname: Ptr = ConstrCheck.at(constr.check, ccnum).ccname;
      const ccbin: Ptr = ConstrCheck.at(constr.check, ccnum).ccbin;
      const ccenforced: boolean = ConstrCheck.at(constr.check, ccnum).ccenforced;
      const ccnoinherit: boolean = ConstrCheck.at(constr.check, ccnum).ccnoinherit;
      let ccbin_node: Node = null;
      const found_whole_row = [false];
      let n: Constraint = null;
      let atsubcmd: AlterTableCmd = null;
      ccbin_node = map_variable_attnos(stringToNode(ccbin), 1, 0, attmap, InvalidOid, found_whole_row);
      // We reject whole-row variables because the whole point of LIKE
      // is that the new table's rowtype might later diverge from the
      // parent's.  So, while translation might be possible right now,
      // it wouldn't be possible to guarantee it would work in future.
      if (found_whole_row[0]) {
        throw ereport(21, $c, 1488, 'expandTableLikeClause')(errcode(1088), errmsg("cannot convert whole-row table reference"), errdetail("Constraint \"%s\" contains a whole-row reference to table \"%s\".", ccname, relation.rd_rel.relname.data));
      }
      // Copying a CHECK constraint adds new references.  Since the
      // constraint arrives pre-cooked, it bypasses the checks in
      // AddRelationNewConstraints(), so we must check for USAGE on
      // types here.
      CheckUsageOnTypesInSingleRelExpr(stringToNode(ccbin), relation.rd_id, GetUserId());
      n = makeNode(Constraint, T_Constraint);
      n.contype = CONSTR_CHECK;
      n.conname = pstrdup(ccname);
      n.location = -1;
      n.is_enforced = ccenforced;
      n.initially_valid = ccenforced; // sic
      n.is_no_inherit = ccnoinherit;
      n.raw_expr = null;
      n.cooked_expr = nodeToString(ccbin_node);
      // We can skip validation, since the new table should be empty.
      n.skip_validation = true;
      atsubcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
      atsubcmd.subtype = AT_AddConstraint;
      atsubcmd.def = n as any as Node;
      atsubcmds = lappend(atsubcmds, atsubcmd);
      // Copy comment on constraint
      if ((table_like_clause.options & CREATE_TABLE_LIKE_COMMENTS) !== 0 && (comment = GetComment(get_relation_constraint_oid(relation.rd_id, n.conname, false), ConstraintRelationId, 0)) !== null) {
        const stmt: CommentStmt = makeNode(CommentStmt, T_CommentStmt);
        stmt.objtype = OBJECT_TABCONSTRAINT;
        stmt.object = list_make3_impl(T_List, list_make_ptr_cell(makeString(heapRel.schemaname)), list_make_ptr_cell(makeString(heapRel.relname)), list_make_ptr_cell(makeString(n.conname))) as any as Node;
        stmt.comment = comment;
        result = lappend(result, stmt);
      }
    }
  }
  // If we generated any ALTER TABLE actions above, wrap them into a single
  // ALTER TABLE command.  Stick it at the front of the result, so it runs
  // before any CommentStmts we made above.
  if (atsubcmds) {
    const atcmd: AlterTableStmt = makeNode(AlterTableStmt, T_AlterTableStmt);
    atcmd.relation = copyObjectImpl(heapRel);
    atcmd.cmds = atsubcmds;
    atcmd.objtype = OBJECT_TABLE;
    atcmd.missing_ok = false;
    result = lcons(atcmd, result);
  }
  // Process indexes if required.
  if ((table_like_clause.options & CREATE_TABLE_LIKE_INDEXES) !== 0 && relation.rd_rel.relhasindex && childrel.rd_rel.relkind !== RELKIND_FOREIGN_TABLE) {
    let parent_indexes: List = null;
    let l: ListCell = null;
    parent_indexes = RelationGetIndexList(relation);
    for (let l__state = { l: parent_indexes, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const parent_index_oid: Oid = l.oid_value;
      let parent_index: RelationData = null;
      let index_stmt: IndexStmt = null;
      parent_index = index_open(parent_index_oid, AccessShareLock);
      // Build CREATE INDEX statement to recreate the parent_index
      index_stmt = generateClonedIndexStmt(heapRel, parent_index, attmap, null);
      // Copy comment on index, if requested
      if (table_like_clause.options & CREATE_TABLE_LIKE_COMMENTS) {
        comment = GetComment(parent_index_oid, RelationRelationId, 0);
        // We make use of IndexStmt's idxcomment option, so as not to
        // need to know now what name the index will have.
        index_stmt.idxcomment = comment;
      }
      result = lappend(result, index_stmt);
      index_close(parent_index, AccessShareLock);
    }
  }
  // Process extended statistics if required.
  if (table_like_clause.options & CREATE_TABLE_LIKE_STATISTICS) {
    let parent_extstats: List = null;
    let l: ListCell = null;
    parent_extstats = RelationGetStatExtList(relation);
    for (let l__state = { l: parent_extstats, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const parent_stat_oid: Oid = l.oid_value;
      let stats_stmt: CreateStatsStmt = null;
      stats_stmt = generateClonedExtStatsStmt(heapRel, childrel.rd_id, parent_stat_oid, attmap);
      // Copy comment on statistics object, if requested
      if (table_like_clause.options & CREATE_TABLE_LIKE_COMMENTS) {
        comment = GetComment(parent_stat_oid, StatisticExtRelationId, 0);
        // We make use of CreateStatsStmt's stxcomment option, so as
        // not to need to know now what name the statistics will have.
        stats_stmt.stxcomment = comment;
      }
      result = lappend(result, stats_stmt);
    }
    list_free(parent_extstats);
  }
  // Done with child rel
  table_close(childrel, NoLock);
  // Close the parent rel, but keep our AccessShareLock on it until xact
  // commit.  That will prevent someone else from deleting or ALTERing the
  // parent before the child is committed.
  table_close(relation, NoLock);
  return result;
}

export function transformOfType(cxt: CreateStmtContext, ofTypename: TypeName): void {
  let tuple: HeapTupleData = null;
  let tupdesc: TupleDescData = null;
  let i: number = 0;
  let ofTypeId: Oid = 0;
  tuple = typenameType(cxt.pstate, ofTypename, null);
  check_of_type(tuple);
  ofTypeId = FormData_pg_type.of(GETSTRUCT(tuple)).oid;
  ofTypename.typeOid = ofTypeId; // cached for later
  tupdesc = lookup_rowtype_tupdesc(ofTypeId, -1);
  for (i = 0; i < tupdesc.natts; i++) {
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    let n: ColumnDef = null;
    if (attr.attisdropped) {
      continue;
    }
    n = makeColumnDef(attr.attname.data, attr.atttypid, attr.atttypmod, attr.attcollation);
    n.is_from_type = true;
    cxt.columns = lappend(cxt.columns, n);
  }
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
  ReleaseSysCache(tuple);
}

/**
 * Generate an IndexStmt node using information from an already existing index
 * "source_idx".
 *
 * heapRel is stored into the IndexStmt's relation field, but we don't use it
 * otherwise; some callers pass NULL, if they don't need it to be valid.
 * (The target relation might not exist yet, so we mustn't try to access it.)
 *
 * Attribute numbers in expression Vars are adjusted according to attmap.
 *
 * If constraintOid isn't NULL, we store the OID of any constraint associated
 * with the index there.
 *
 * Unlike transformIndexConstraint, we don't make any effort to force primary
 * key columns to be not-null.  The larger cloning process this is part of
 * should have cloned their not-null status separately (and DefineIndex will
 * complain if that fails to happen).
 */
export function generateClonedIndexStmt(heapRel: RangeVar, source_idx: RelationData, attmap: AttrMap, constraintOid: Arr<Oid>): IndexStmt {
  const source_relid: Oid = source_idx.rd_id;
  let ht_idxrel: HeapTupleData = null;
  let ht_idx: HeapTupleData = null;
  let ht_am: HeapTupleData = null;
  let idxrelrec: FormData_pg_class = null;
  let idxrec: FormData_pg_index = null;
  let amrec: FormData_pg_am = null;
  let indcollation: oidvector = null;
  let indclass: oidvector = null;
  let index: IndexStmt = null;
  let indexprs: List = null;
  let indexpr_item: ListCell = null;
  let indrelid: Oid = 0;
  let keyno: number = 0;
  let keycoltype: Oid = 0;
  let datum: Datum = 0;
  const isnull = [false];
  if (constraintOid) {
    constraintOid[0] = InvalidOid;
  }
  // Fetch pg_class tuple of source index.  We can't use the copy in the
  // relcache entry because it doesn't include optional fields.
  ht_idxrel = SearchSysCache1(RELOID, ObjectIdGetDatum(source_relid));
  if (ht_idxrel === null) {
    throw elog(21, $c, 1739, 'generateClonedIndexStmt')("cache lookup failed for relation %u", source_relid);
  }
  idxrelrec = FormData_pg_class.of(GETSTRUCT(ht_idxrel));
  // Fetch pg_index tuple for source index from relcache entry
  ht_idx = source_idx.rd_indextuple;
  idxrec = FormData_pg_index.of(GETSTRUCT(ht_idx));
  indrelid = idxrec.indrelid;
  // Fetch the pg_am tuple of the index' access method
  ht_am = SearchSysCache1(AMOID, ObjectIdGetDatum(idxrelrec.relam));
  if (ht_am === null) {
    throw elog(21, $c, 1750, 'generateClonedIndexStmt')("cache lookup failed for access method %u", idxrelrec.relam);
  }
  amrec = FormData_pg_am.of(GETSTRUCT(ht_am));
  // Extract indcollation from the pg_index tuple
  datum = SysCacheGetAttrNotNull(INDEXRELID, ht_idx, Anum_pg_index_indcollation);
  indcollation = oidvector.of(DatumGetPointer(datum));
  // Extract indclass from the pg_index tuple
  datum = SysCacheGetAttrNotNull(INDEXRELID, ht_idx, Anum_pg_index_indclass);
  indclass = oidvector.of(DatumGetPointer(datum));
  // Begin building the IndexStmt
  index = makeNode(IndexStmt, T_IndexStmt);
  index.relation = heapRel;
  index.accessMethod = pstrdup(amrec.amname.data);
  if (idxrelrec.reltablespace !== 0) {
    index.tableSpace = get_tablespace_name(idxrelrec.reltablespace);
  } else {
    index.tableSpace = null;
  }
  index.excludeOpNames = null;
  index.idxcomment = null;
  index.indexOid = InvalidOid;
  index.oldNumber = InvalidRelFileNumber;
  index.oldCreateSubid = InvalidSubTransactionId;
  index.oldFirstRelfilelocatorSubid = InvalidSubTransactionId;
  index.unique = idxrec.indisunique;
  index.nulls_not_distinct = idxrec.indnullsnotdistinct;
  index.primary = idxrec.indisprimary;
  index.iswithoutoverlaps = (idxrec.indisprimary || idxrec.indisunique) && idxrec.indisexclusion;
  index.transformed = true; // don't need transformIndexStmt
  index.concurrent = false;
  index.if_not_exists = false;
  index.reset_default_tblspc = false;
  // We don't try to preserve the name of the source index; instead, just
  // let DefineIndex() choose a reasonable name.  (If we tried to preserve
  // the name, we'd get duplicate-relation-name failures unless the source
  // table was in a different schema.)
  index.idxname = null;
  // If the index is marked PRIMARY or has an exclusion condition, it's
  // certainly from a constraint; else, if it's not marked UNIQUE, it
  // certainly isn't.  If it is or might be from a constraint, we have to
  // fetch the pg_constraint record.
  if (index.primary || index.unique || idxrec.indisexclusion) {
    const constraintId: Oid = get_index_constraint(source_relid);
    if (constraintId !== 0) {
      let ht_constr: HeapTupleData = null;
      let conrec: FormData_pg_constraint = null;
      if (constraintOid) {
        constraintOid[0] = constraintId;
      }
      ht_constr = SearchSysCache1(CONSTROID, ObjectIdGetDatum(constraintId));
      if (ht_constr === null) {
        throw elog(21, $c, 1815, 'generateClonedIndexStmt')("cache lookup failed for constraint %u", constraintId);
      }
      conrec = FormData_pg_constraint.of(GETSTRUCT(ht_constr));
      index.isconstraint = true;
      index.deferrable = conrec.condeferrable;
      index.initdeferred = conrec.condeferred;
      // If it's an exclusion constraint, we need the operator names
      if (idxrec.indisexclusion) {
        const elems = [null] as Arr<Arr<Datum>>;
        const nElems = [0];
        let i: number = 0;
        // Extract operator OIDs from the pg_constraint tuple
        datum = SysCacheGetAttrNotNull(CONSTROID, ht_constr, Anum_pg_constraint_conexclop);
        deconstruct_array_builtin(ArrayType.of(pg_detoast_datum(DatumGetPointer(datum))), OIDOID, elems, null, nElems);
        for (i = 0; i < nElems[0]; i++) {
          const operid: Oid = DatumGetObjectId(elems[0][i]);
          let opertup: HeapTupleData = null;
          let operform: FormData_pg_operator = null;
          let oprname: Ptr = null;
          let nspname: Ptr = null;
          let namelist: List = null;
          opertup = SearchSysCache1(OPEROID, ObjectIdGetDatum(operid));
          if (opertup === null) {
            throw elog(21, $c, 1850, 'generateClonedIndexStmt')("cache lookup failed for operator %u", operid);
          }
          operform = FormData_pg_operator.of(GETSTRUCT(opertup));
          oprname = pstrdup(operform.oprname.data);
          // For simplicity we always schema-qualify the op name
          nspname = get_namespace_name(operform.oprnamespace);
          namelist = list_make2_impl(T_List, list_make_ptr_cell(makeString(nspname)), list_make_ptr_cell(makeString(oprname)));
          index.excludeOpNames = lappend(index.excludeOpNames, namelist);
          ReleaseSysCache(opertup);
        }
      }
      ReleaseSysCache(ht_constr);
    } else {
      index.isconstraint = false;
    }
  } else {
    index.isconstraint = false;
  }
  // Get the index expressions, if any
  datum = SysCacheGetAttr(INDEXRELID, ht_idx, Anum_pg_index_indexprs, isnull);
  if (!isnull[0]) {
    let exprsString: Ptr = null;
    exprsString = text_to_cstring(DatumGetPointer(datum));
    indexprs = stringToNode(exprsString);
  } else {
    indexprs = null;
  }
  // Build the list of IndexElem
  index.indexParams = null;
  index.indexIncludingParams = null;
  indexpr_item = list_head(indexprs);
  for (keyno = 0; keyno < idxrec.indnkeyatts; keyno++) {
    let iparam: IndexElem = null;
    const attnum: AttrNumber = idxrec.indkey.values$at(keyno);
    const attr: FormData_pg_attribute = TupleDescAttr(source_idx.rd_att, keyno);
    const opt: number = source_idx.rd_indoption[keyno];
    iparam = makeNode(IndexElem, T_IndexElem);
    if (attnum !== 0) {
      // Simple index column
      let attname: Ptr = null;
      attname = get_attname(indrelid, attnum, false);
      keycoltype = get_atttype(indrelid, attnum);
      iparam.name = attname;
      iparam.expr = null;
    } else {
      // Expressional index
      let indexkey: Node = null;
      const found_whole_row = [false];
      if (indexpr_item === null) {
        throw elog(21, $c, 1918, 'generateClonedIndexStmt')("too few entries in indexprs list");
      }
      indexkey = indexpr_item.ptr_value;
      indexpr_item = lnext(indexprs, indexpr_item);
      // Adjust Vars to match new table's column numbering
      indexkey = map_variable_attnos(indexkey, 1, 0, attmap, InvalidOid, found_whole_row);
      // As in expandTableLikeClause, reject whole-row variables
      if (found_whole_row[0]) {
        throw ereport(21, $c, 1930, 'generateClonedIndexStmt')(errcode(1088), errmsg("cannot convert whole-row table reference"), errdetail("Index \"%s\" contains a whole-row table reference.", source_idx.rd_rel.relname.data));
      }
      iparam.name = null;
      iparam.expr = indexkey;
      keycoltype = exprType(indexkey);
    }
    // Copy the original index column name
    iparam.indexcolname = pstrdup(attr.attname.data);
    // Add the collation name, if non-default
    iparam.collation = get_collation(indcollation.values$at(keyno), keycoltype);
    // Add the operator class name, if non-default
    iparam.opclass = get_opclass(indclass.values$at(keyno), keycoltype);
    iparam.opclassopts = untransformRelOptions(get_attoptions(source_relid, toInt16(keyno + 1)));
    iparam.ordering = SORTBY_DEFAULT;
    iparam.nulls_ordering = SORTBY_NULLS_DEFAULT;
    // Adjust options if necessary
    if (source_idx.rd_indam.amcanorder) {
      // If it supports sort ordering, copy DESC and NULLS opts. Don't
      // set non-default settings unnecessarily, though, so as to
      // improve the chance of recognizing equivalence to constraint
      // indexes.
      if (opt & INDOPTION_DESC) {
        iparam.ordering = SORTBY_DESC;
        if ((opt & INDOPTION_NULLS_FIRST) === 0) {
          iparam.nulls_ordering = SORTBY_NULLS_LAST;
        }
      } else {
        if (opt & INDOPTION_NULLS_FIRST) {
          iparam.nulls_ordering = SORTBY_NULLS_FIRST;
        }
      }
    }
    iparam.location = -1;
    index.indexParams = lappend(index.indexParams, iparam);
  }
  // Handle included columns separately
  for (keyno = idxrec.indnkeyatts; keyno < idxrec.indnatts; keyno++) {
    let iparam: IndexElem = null;
    const attnum: AttrNumber = idxrec.indkey.values$at(keyno);
    const attr: FormData_pg_attribute = TupleDescAttr(source_idx.rd_att, keyno);
    iparam = makeNode(IndexElem, T_IndexElem);
    if (attnum !== 0) {
      // Simple index column
      let attname: Ptr = null;
      attname = get_attname(indrelid, attnum, false);
      iparam.name = attname;
      iparam.expr = null;
    } else {
      throw ereport(21, $c, 2004, 'generateClonedIndexStmt')(errcode(1088), errmsg("expressions are not supported in included columns"));
    }
    // Copy the original index column name
    iparam.indexcolname = pstrdup(attr.attname.data);
    iparam.location = -1;
    index.indexIncludingParams = lappend(index.indexIncludingParams, iparam);
  }
  // Copy reloptions if any
  datum = SysCacheGetAttr(RELOID, ht_idxrel, Anum_pg_class_reloptions, isnull);
  if (!isnull[0]) {
    index.options = untransformRelOptions(datum);
  }
  // If it's a partial index, decompile and append the predicate
  datum = SysCacheGetAttr(INDEXRELID, ht_idx, Anum_pg_index_indpred, isnull);
  if (!isnull[0]) {
    let pred_str: Ptr = null;
    let pred_tree: Node = null;
    const found_whole_row = [false];
    // Convert text string to node tree
    pred_str = text_to_cstring(DatumGetPointer(datum));
    pred_tree = stringToNode(pred_str);
    // Adjust Vars to match new table's column numbering
    pred_tree = map_variable_attnos(pred_tree, 1, 0, attmap, InvalidOid, found_whole_row);
    // As in expandTableLikeClause, reject whole-row variables
    if (found_whole_row[0]) {
      throw ereport(21, $c, 2042, 'generateClonedIndexStmt')(errcode(1088), errmsg("cannot convert whole-row table reference"), errdetail("Index \"%s\" contains a whole-row table reference.", source_idx.rd_rel.relname.data));
    }
    index.whereClause = pred_tree;
  }
  // Clean up
  ReleaseSysCache(ht_idxrel);
  ReleaseSysCache(ht_am);
  return index;
}

/**
 * Generate a CreateStatsStmt node using information from an already existing
 * extended statistic "source_statsid", for the rel identified by heapRel and
 * heapRelid.
 *
 * stxkeys in the source statistic holds attribute numbers from the parent
 * relation.  Those attnums, along with the attribute numbers referenced by
 * Vars inside the expression tree, are remapped to the new relation's
 * numbering according to attmap.
 */
export function generateClonedExtStatsStmt(heapRel: RangeVar, heapRelid: Oid, source_statsid: Oid, attmap: AttrMap): CreateStatsStmt {
  let ht_stats: HeapTupleData = null;
  let statsrec: FormData_pg_statistic_ext = null;
  let stats: CreateStatsStmt = null;
  let stat_types: List = null;
  let def_names: List = null;
  const isnull = [false];
  let datum: Datum = 0;
  let arr: ArrayType = null;
  let enabled: Ptr = null;
  let i: number = 0;
  // Fetch pg_statistic_ext tuple of source statistics object.
  ht_stats = SearchSysCache1(STATEXTOID, ObjectIdGetDatum(source_statsid));
  if (ht_stats === null) {
    throw elog(21, $c, 2091, 'generateClonedExtStatsStmt')("cache lookup failed for statistics object %u", source_statsid);
  }
  statsrec = FormData_pg_statistic_ext.of(GETSTRUCT(ht_stats));
  // Determine which statistics types exist
  datum = SysCacheGetAttrNotNull(STATEXTOID, ht_stats, Anum_pg_statistic_ext_stxkind);
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(datum)));
  if (arr.ndim !== 1 || arr.dataoffset !== 0 || arr.elemtype !== CHAROID) {
    throw elog(21, $c, 2101, 'generateClonedExtStatsStmt')("stxkind is not a 1-D char array");
  }
  enabled = arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8));
  for (i = 0; i < readI32(arr.$add(ArrayType.$size)); i++) {
    if (enabled.$m.i8[enabled.$o + i] === STATS_EXT_NDISTINCT) {
      stat_types = lappend(stat_types, makeString($("ndistinct")));
    } else if (enabled.$m.i8[enabled.$o + i] === STATS_EXT_DEPENDENCIES) {
      stat_types = lappend(stat_types, makeString($("dependencies")));
    } else if (enabled.$m.i8[enabled.$o + i] === STATS_EXT_MCV) {
      stat_types = lappend(stat_types, makeString($("mcv")));
    } else if (enabled.$m.i8[enabled.$o + i] === STATS_EXT_EXPRESSIONS) {
      // expression stats are not exposed to users
      continue;
    } else {
      throw elog(21, $c, 2115, 'generateClonedExtStatsStmt')("unrecognized statistics kind %c", enabled.$m.i8[enabled.$o + i]);
    }
  }
  // Determine which columns the statistics are on
  for (i = 0; i < statsrec.$m.getI32(statsrec.$o + 96 /* stxkeys.dim1 */); i++) {
    const selem: StatsElem = makeNode(StatsElem, T_StatsElem);
    const attnum: AttrNumber = statsrec.stxkeys.values$at(i);
    selem.name = get_attname(heapRelid, attmap.attnums[attnum - 1], false);
    selem.expr = null;
    def_names = lappend(def_names, selem);
  }
  // Now handle expressions, if there are any. The order (with respect to
  // regular attributes) does not really matter for extended stats, so we
  // simply append them after simple column references.
  //
  // XXX Some places during build/estimation treat expressions as if they
  // are before attributes, but for the CREATE command that's entirely
  // irrelevant.
  datum = SysCacheGetAttr(STATEXTOID, ht_stats, Anum_pg_statistic_ext_stxexprs, isnull);
  if (!isnull[0]) {
    let lc: ListCell = null;
    let exprs: List = null;
    let exprsString: Ptr = null;
    exprsString = text_to_cstring(DatumGetPointer(datum));
    exprs = stringToNode(exprsString);
    for (let lc__state = { l: exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let expr: Node = lc.ptr_value;
      const selem: StatsElem = makeNode(StatsElem, T_StatsElem);
      const found_whole_row = [false];
      // Adjust Vars to match new table's column numbering
      expr = map_variable_attnos(expr, 1, 0, attmap, InvalidOid, found_whole_row);
      selem.name = null;
      selem.expr = expr;
      def_names = lappend(def_names, selem);
    }
    pfree(exprsString);
  }
  // finally, build the output node
  stats = makeNode(CreateStatsStmt, T_CreateStatsStmt);
  stats.defnames = null;
  stats.stat_types = stat_types;
  stats.exprs = def_names;
  stats.relations = list_make1_impl(T_List, list_make_ptr_cell(heapRel));
  stats.stxcomment = null;
  stats.transformed = true; // don't need transformStatsStmt again
  stats.if_not_exists = false;
  // Clean up
  ReleaseSysCache(ht_stats);
  return stats;
}

/**
 * get_collation    - fetch qualified name of a collation
 *
 * If collation is InvalidOid or is the default for the given actual_datatype,
 * then the return value is NIL.
 */
export function get_collation(collation: Oid, actual_datatype: Oid): List {
  let result: List = null;
  let ht_coll: HeapTupleData = null;
  let coll_rec: FormData_pg_collation = null;
  let nsp_name: Ptr = null;
  let coll_name: Ptr = null;
  if (collation === 0) {
    return null; // easy case
  }
  if (collation === get_typcollation(actual_datatype)) {
    return null; // just let it default
  }
  ht_coll = SearchSysCache1(COLLOID, ObjectIdGetDatum(collation));
  if (ht_coll === null) {
    throw elog(21, $c, 2212, 'get_collation')("cache lookup failed for collation %u", collation);
  }
  coll_rec = FormData_pg_collation.of(GETSTRUCT(ht_coll));
  // For simplicity, we always schema-qualify the name
  nsp_name = get_namespace_name(coll_rec.collnamespace);
  coll_name = pstrdup(coll_rec.collname.data);
  result = list_make2_impl(T_List, list_make_ptr_cell(makeString(nsp_name)), list_make_ptr_cell(makeString(coll_name)));
  ReleaseSysCache(ht_coll);
  return result;
}

/**
 * get_opclass      - fetch qualified name of an index operator class
 *
 * If the opclass is the default for the given actual_datatype, then
 * the return value is NIL.
 */
export function get_opclass(opclass: Oid, actual_datatype: Oid): List {
  let result: List = null;
  let ht_opc: HeapTupleData = null;
  let opc_rec: FormData_pg_opclass = null;
  ht_opc = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclass));
  if (ht_opc === null) {
    throw elog(21, $c, 2239, 'get_opclass')("cache lookup failed for opclass %u", opclass);
  }
  opc_rec = FormData_pg_opclass.of(GETSTRUCT(ht_opc));
  if (GetDefaultOpClass(actual_datatype, opc_rec.opcmethod) !== opclass) {
    // For simplicity, we always schema-qualify the name
    const nsp_name: Ptr = get_namespace_name(opc_rec.opcnamespace);
    const opc_name: Ptr = pstrdup(opc_rec.opcname.data);
    result = list_make2_impl(T_List, list_make_ptr_cell(makeString(nsp_name)), list_make_ptr_cell(makeString(opc_name)));
  }
  ReleaseSysCache(ht_opc);
  return result;
}

/**
 * transformIndexConstraints
 *   Handle UNIQUE, PRIMARY KEY, EXCLUDE constraints, which create indexes.
 *   We also merge in any index definitions arising from
 *   LIKE ... INCLUDING INDEXES.
 */
export function transformIndexConstraints(cxt: CreateStmtContext): void {
  let index: IndexStmt = null;
  let indexlist: List = null;
  let finalindexlist: List = null;
  let lc: ListCell = null;
  // Run through the constraints that need to generate an index, and do so.
  //
  // For PRIMARY KEY, this queues not-null constraints for each column, if
  // needed.
  for (let lc__state = { l: cxt.ixconstraints, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const constraint: Constraint = lc.ptr_value;
    index = transformIndexConstraint(constraint, cxt);
    indexlist = lappend(indexlist, index);
  }
  // Scan the index list and remove any redundant index specifications. This
  // can happen if, for instance, the user writes UNIQUE PRIMARY KEY. A
  // strict reading of SQL would suggest raising an error instead, but that
  // strikes me as too anal-retentive. - tgl 2001-02-14
  //
  // XXX in ALTER TABLE case, it'd be nice to look for duplicate
  // pre-existing indexes, too.
  if (cxt.pkey !== null) {
    // Make sure we keep the PKEY index in preference to others...
    finalindexlist = list_make1_impl(T_List, list_make_ptr_cell(cxt.pkey));
  }
  for (let lc__state = { l: indexlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let keep: boolean = true;
    let k: ListCell = null;
    index = lc.ptr_value;
    // if it's pkey, it's already in finalindexlist
    if (index === cxt.pkey) {
      continue;
    }
    for (let k__state = { l: finalindexlist, i: 0 } as ForEachState; k__state.l !== null && k__state.i < k__state.l.length ? (k = ListCell.at(k__state.l.elements, k__state.i), 1) : (k = null, 0); k__state.i++) {
      const priorindex: IndexStmt = k.ptr_value;
      if (equal(index.indexParams, priorindex.indexParams) && equal(index.indexIncludingParams, priorindex.indexIncludingParams) && equal(index.whereClause, priorindex.whereClause) && equal(index.excludeOpNames, priorindex.excludeOpNames) && strcmp(index.accessMethod, priorindex.accessMethod) === 0 && index.nulls_not_distinct === priorindex.nulls_not_distinct && index.deferrable === priorindex.deferrable && index.initdeferred === priorindex.initdeferred) {
        priorindex.unique = (+priorindex.unique | +index.unique) !== 0;
        // If the prior index is as yet unnamed, and this one is
        // named, then transfer the name to the prior index. This
        // ensures that if we have named and unnamed constraints,
        // we'll use (at least one of) the names for the index.
        if (priorindex.idxname === null) {
          priorindex.idxname = index.idxname;
        }
        keep = false;
        break;
      }
    }
    if (keep) {
      finalindexlist = lappend(finalindexlist, index);
    }
  }
  // Now append all the IndexStmts to cxt->alist.
  cxt.alist = list_concat(cxt.alist, finalindexlist);
}

/**
 * transformIndexConstraint
 *   Transform one UNIQUE, PRIMARY KEY, or EXCLUDE constraint for
 *   transformIndexConstraints. An IndexStmt is returned.
 *
 * For a PRIMARY KEY constraint, we additionally create not-null constraints
 * for columns that don't already have them.
 */
export function transformIndexConstraint(constraint: Constraint, cxt: CreateStmtContext): IndexStmt {
  let index: IndexStmt = null;
  let lc: ListCell = null;
  index = makeNode(IndexStmt, T_IndexStmt);
  index.unique = constraint.contype !== CONSTR_EXCLUSION;
  index.primary = constraint.contype === CONSTR_PRIMARY;
  if (index.primary) {
    if (cxt.pkey !== null) {
      throw ereport(21, $c, 2374, 'transformIndexConstraint')(errcode(101056644), errmsg("multiple primary keys for table \"%s\" are not allowed", cxt.relation.relname), parser_errposition(cxt.pstate, constraint.location));
    }
    cxt.pkey = index;
    // In ALTER TABLE case, a primary index might already exist, but
    // DefineIndex will check for it.
  }
  index.nulls_not_distinct = constraint.nulls_not_distinct;
  index.isconstraint = true;
  index.iswithoutoverlaps = constraint.without_overlaps;
  index.deferrable = constraint.deferrable;
  index.initdeferred = constraint.initdeferred;
  if (constraint.conname !== null) {
    index.idxname = pstrdup(constraint.conname);
  } else {
    index.idxname = null; // DefineIndex will choose name
  }
  index.relation = cxt.relation;
  index.accessMethod = constraint.access_method ? constraint.access_method : $("btree");
  index.options = constraint.options;
  index.tableSpace = constraint.indexspace;
  index.whereClause = constraint.where_clause;
  index.indexParams = null;
  index.indexIncludingParams = null;
  index.excludeOpNames = null;
  index.idxcomment = null;
  index.indexOid = InvalidOid;
  index.oldNumber = InvalidRelFileNumber;
  index.oldCreateSubid = InvalidSubTransactionId;
  index.oldFirstRelfilelocatorSubid = InvalidSubTransactionId;
  index.transformed = false;
  index.concurrent = false;
  index.if_not_exists = false;
  index.reset_default_tblspc = constraint.reset_default_tblspc;
  // If it's ALTER TABLE ADD CONSTRAINT USING INDEX, look up the index and
  // verify it's usable, then extract the implied column name list.  (We
  // will not actually need the column name list at runtime, but we need it
  // now to check for duplicate column entries below.)
  if (constraint.indexname !== null) {
    const index_name: Ptr = constraint.indexname;
    const heap_rel: RelationData = cxt.rel;
    let index_oid: Oid = 0;
    let index_rel: RelationData = null;
    let index_form: FormData_pg_index = null;
    let indclass: oidvector = null;
    let indclassDatum: Datum = 0;
    let i: number = 0;
    // Grammar should not allow this with explicit column list
    // Grammar should only allow PRIMARY and UNIQUE constraints
    // Must be ALTER, not CREATE, but grammar doesn't enforce that
    if (!cxt.isalter) {
      throw ereport(21, $c, 2441, 'transformIndexConstraint')(errcode(1088), errmsg("cannot use an existing index in CREATE TABLE"), parser_errposition(cxt.pstate, constraint.location));
    }
    // Look for the index in the same schema as the table
    index_oid = get_relname_relid(index_name, heap_rel.rd_rel.relnamespace);
    if (index_oid === 0) {
      throw ereport(21, $c, 2450, 'transformIndexConstraint')(errcode(67137668), errmsg("index \"%s\" does not exist", index_name), parser_errposition(cxt.pstate, constraint.location));
    }
    // Open the index (this will throw an error if it is not an index)
    index_rel = index_open(index_oid, AccessShareLock);
    index_form = index_rel.rd_index;
    // Check that it does not have an associated constraint already
    if (get_index_constraint(index_oid) !== 0) {
      throw ereport(21, $c, 2461, 'transformIndexConstraint')(errcode(325), errmsg("index \"%s\" is already associated with a constraint", index_name), parser_errposition(cxt.pstate, constraint.location));
    }
    // Perform validity checks on the index
    if (index_form.indrelid !== heap_rel.rd_id) {
      throw ereport(21, $c, 2469, 'transformIndexConstraint')(errcode(325), errmsg("index \"%s\" does not belong to table \"%s\"", index_name, heap_rel.rd_rel.relname.data), parser_errposition(cxt.pstate, constraint.location));
    }
    if (!index_form.indisvalid) {
      throw ereport(21, $c, 2476, 'transformIndexConstraint')(errcode(325), errmsg("index \"%s\" is not valid", index_name), parser_errposition(cxt.pstate, constraint.location));
    }
    // Today we forbid non-unique indexes, but we could permit GiST
    // indexes whose last entry is a range type and use that to create a
    // WITHOUT OVERLAPS constraint (i.e. a temporal constraint).
    if (!index_form.indisunique) {
      throw ereport(21, $c, 2487, 'transformIndexConstraint')(errcode(151027844), errmsg("\"%s\" is not a unique index", index_name), errdetail("Cannot create a primary key or unique constraint using such an index."), parser_errposition(cxt.pstate, constraint.location));
    }
    if (RelationGetIndexExpressions(index_rel) !== null) {
      throw ereport(21, $c, 2494, 'transformIndexConstraint')(errcode(151027844), errmsg("index \"%s\" contains expressions", index_name), errdetail("Cannot create a primary key or unique constraint using such an index."), parser_errposition(cxt.pstate, constraint.location));
    }
    if (RelationGetIndexPredicate(index_rel) !== null) {
      throw ereport(21, $c, 2501, 'transformIndexConstraint')(errcode(151027844), errmsg("\"%s\" is a partial index", index_name), errdetail("Cannot create a primary key or unique constraint using such an index."), parser_errposition(cxt.pstate, constraint.location));
    }
    // It's probably unsafe to change a deferred index to non-deferred. (A
    // non-constraint index couldn't be deferred anyway, so this case
    // should never occur; no need to sweat, but let's check it.)
    if (!index_form.indimmediate && !constraint.deferrable) {
      throw ereport(21, $c, 2513, 'transformIndexConstraint')(errcode(151027844), errmsg("\"%s\" is a deferrable index", index_name), errdetail("Cannot create a non-deferrable constraint using a deferrable index."), parser_errposition(cxt.pstate, constraint.location));
    }
    // Insist on it being a btree.  We must have an index that exactly
    // matches what you'd get from plain ADD CONSTRAINT syntax, else dump
    // and reload will produce a different index (breaking pg_upgrade in
    // particular).
    if (index_rel.rd_rel.relam !== get_index_am_oid($("btree"), false)) {
      throw ereport(21, $c, 2526, 'transformIndexConstraint')(errcode(151027844), errmsg("index \"%s\" is not a btree", index_name), parser_errposition(cxt.pstate, constraint.location));
    }
    // Must get indclass the hard way
    indclassDatum = SysCacheGetAttrNotNull(INDEXRELID, index_rel.rd_indextuple, Anum_pg_index_indclass);
    indclass = oidvector.of(DatumGetPointer(indclassDatum));
    for (i = 0; i < index_form.indnatts; i++) {
      const attnum: number = index_form.indkey.values$at(i);
      let attform: FormData_pg_attribute = null;
      let attname: Ptr = null;
      let defopclass: Oid = 0;
      // We shouldn't see attnum == 0 here, since we already rejected
      // expression indexes.  If we do, SystemAttributeDefinition will
      // throw an error.
      if (attnum > 0) {
        attform = TupleDescAttr(heap_rel.rd_att, attnum - 1);
      } else {
        attform = SystemAttributeDefinition(attnum);
      }
      attname = pstrdup(attform.attname.data);
      if (i < index_form.indnkeyatts) {
        // Insist on default opclass, collation, and sort options.
        // While the index would still work as a constraint with
        // non-default settings, it might not provide exactly the same
        // uniqueness semantics as you'd get from a normally-created
        // constraint; and there's also the dump/reload problem
        // mentioned above.
        const attoptions: Datum = get_attoptions(index_rel.rd_id, toInt16(i + 1));
        defopclass = GetDefaultOpClass(attform.atttypid, index_rel.rd_rel.relam);
        if (indclass.values$at(i) !== defopclass || attform.attcollation !== index_rel.rd_indcollation[i] || attoptions !== 0 || index_rel.rd_indoption[i] !== 0) {
          throw ereport(21, $c, 2577, 'transformIndexConstraint')(errcode(151027844), errmsg("index \"%s\" column number %d does not have default sorting behavior", index_name, i + 1), errdetail("Cannot create a primary key or unique constraint using such an index."), parser_errposition(cxt.pstate, constraint.location));
        }
        // If a PK, ensure the columns get not null constraints
        if (constraint.contype === CONSTR_PRIMARY) {
          cxt.nnconstraints = lappend(cxt.nnconstraints, makeNotNullConstraint(makeString(attname)));
        }
        constraint.keys = lappend(constraint.keys, makeString(attname));
      } else {
        constraint.including = lappend(constraint.including, makeString(attname));
      }
    }
    // Close the index relation but keep the lock
    index_close(index_rel, NoLock);
    index.indexOid = index_oid;
  }
  // If it's an EXCLUDE constraint, the grammar returns a list of pairs of
  // IndexElems and operator names.  We have to break that apart into
  // separate lists.
  if (constraint.contype === CONSTR_EXCLUSION) {
    for (let lc__state = { l: constraint.exclusions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const pair: List = lc.ptr_value;
      let elem: IndexElem = null;
      let opname: List = null;
      elem = list_nth_cell(pair, 0).ptr_value;
      opname = list_nth_cell(pair, 1).ptr_value;
      index.indexParams = lappend(index.indexParams, elem);
      index.excludeOpNames = lappend(index.excludeOpNames, opname);
    }
  } else {
    // For UNIQUE and PRIMARY KEY, we just have a list of column names.
    //
    // Make sure referenced keys exist.  If we are making a PRIMARY KEY index,
    // also make sure they are not-null.  For WITHOUT OVERLAPS constraints, we
    // make sure the last part is a range or multirange.
    for (let lc__state = { l: constraint.keys, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const key: Ptr = lc.ptr_value.sval;
      let found: boolean = false;
      let column: ColumnDef = null;
      let columns: ListCell = null;
      let iparam: IndexElem = null;
      let typid: Oid = InvalidOid;
      // Make sure referenced column exists.
      for (let columns__state = { l: cxt.columns, i: 0 } as ForEachState; columns__state.l !== null && columns__state.i < columns__state.l.length ? (columns = ListCell.at(columns__state.l.elements, columns__state.i), 1) : (columns = null, 0); columns__state.i++) {
        column = columns.ptr_value;
        if (strcmp(column.colname, key) === 0) {
          found = true;
          break;
        }
      }
      if (!found) {
        column = null;
      }
      if (found) {
        // column is defined in the new table.  For CREATE TABLE with
        // a PRIMARY KEY, we can apply the not-null constraint cheaply
        // here.  If the not-null constraint already exists, we can
        // (albeit not so cheaply) verify that it's not a NO INHERIT
        // constraint.
        //
        // Note that ALTER TABLE never needs either check, because
        // those constraints have already been added by
        // ATPrepAddPrimaryKey.
        if (constraint.contype === CONSTR_PRIMARY && !cxt.isalter) {
          if (column.is_not_null) {
            {
              let nn: Constraint = null;
              let nn__outerloop: Constraint = intPtr(1);
              for (; nn__outerloop; nn__outerloop = null) {
                for (let nn__state = { l: cxt.nnconstraints, i: 0 } as ForEachState; nn__state.l !== null && nn__state.i < nn__state.l.length && (nn = ListCell.at(nn__state.l.elements, nn__state.i).ptr_value, true); nn__state.i++) {
                  if (strcmp(list_nth_cell(nn.keys, 0).ptr_value.sval, key) === 0) {
                    if (nn.is_no_inherit) {
                      throw ereport(21, $c, 2677, 'transformIndexConstraint')(errcode(16801924), errmsg("conflicting NO INHERIT declaration for not-null constraint on column \"%s\"", key));
                    }
                    break;
                  }
                }
              }
            }
          } else {
            column.is_not_null = true;
            cxt.nnconstraints = lappend(cxt.nnconstraints, makeNotNullConstraint(makeString(key)));
          }
        } else if (constraint.contype === CONSTR_PRIMARY) {
        }
      } else if (SystemAttributeByName(key) !== null) {
        // column will be a system column in the new table, so accept
        // it. System columns can't ever be null, so no need to worry
        // about PRIMARY/NOT NULL constraint.
        found = true;
      } else if (cxt.inhRelations) {
        // try inherited tables
        let inher: ListCell = null;
        for (let inher__state = { l: cxt.inhRelations, i: 0 } as ForEachState; inher__state.l !== null && inher__state.i < inher__state.l.length ? (inher = ListCell.at(inher__state.l.elements, inher__state.i), 1) : (inher = null, 0); inher__state.i++) {
          const inh: RangeVar = inher.ptr_value;
          let rel: RelationData = null;
          let count: number = 0;
          rel = table_openrv(inh, AccessShareLock);
          // check user requested inheritance from valid relkind
          if (rel.rd_rel.relkind !== RELKIND_RELATION && rel.rd_rel.relkind !== RELKIND_FOREIGN_TABLE && rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
            throw ereport(21, $c, 2721, 'transformIndexConstraint')(errcode(151027844), errmsg("inherited relation \"%s\" is not a table or foreign table", inh.relname));
          }
          for (count = 0; count < rel.rd_att.natts; count++) {
            const inhattr: FormData_pg_attribute = TupleDescAttr(rel.rd_att, count);
            const inhname: Ptr = inhattr.attname.data;
            if (inhattr.attisdropped) {
              continue;
            }
            if (strcmp(key, inhname) === 0) {
              found = true;
              typid = inhattr.atttypid;
              if (constraint.contype === CONSTR_PRIMARY) {
                cxt.nnconstraints = lappend(cxt.nnconstraints, makeNotNullConstraint(makeString(pstrdup(inhname))));
              }
              break;
            }
          }
          table_close(rel, NoLock);
          if (found) {
            break;
          }
        }
      }
      // In the ALTER TABLE case, don't complain about index keys not
      // created in the command; they may well exist already.
      // DefineIndex will complain about them if not.
      if (!found && !cxt.isalter) {
        throw ereport(21, $c, 2757, 'transformIndexConstraint')(errcode(50360452), errmsg("column \"%s\" named in key does not exist", key), parser_errposition(cxt.pstate, constraint.location));
      }
      // Check for PRIMARY KEY(foo, foo)
      for (let columns__state = { l: index.indexParams, i: 0 } as ForEachState; columns__state.l !== null && columns__state.i < columns__state.l.length ? (columns = ListCell.at(columns__state.l.elements, columns__state.i), 1) : (columns = null, 0); columns__state.i++) {
        iparam = columns.ptr_value;
        if (iparam.name !== null && strcmp(key, iparam.name) === 0) {
          if (index.primary) {
            throw ereport(21, $c, 2769, 'transformIndexConstraint')(errcode(16806020), errmsg("column \"%s\" appears twice in primary key constraint", key), parser_errposition(cxt.pstate, constraint.location));
          } else {
            throw ereport(21, $c, 2775, 'transformIndexConstraint')(errcode(16806020), errmsg("column \"%s\" appears twice in unique constraint", key), parser_errposition(cxt.pstate, constraint.location));
          }
        }
      }
      // The WITHOUT OVERLAPS part (if any) must be a range or
      // multirange type, or a domain over such a type.
      if (constraint.without_overlaps && lc === list_last_cell(constraint.keys)) {
        if (!found && cxt.isalter) {
          // Look up the column type on existing table. If we can't
          // find it, let things fail in DefineIndex.
          const rel: RelationData = cxt.rel;
          for (let i: number = 0; i < rel.rd_att.natts; i++) {
            const attr: FormData_pg_attribute = TupleDescAttr(rel.rd_att, i);
            let attname: Ptr = null;
            if (attr.attisdropped) {
              continue;
            }
            attname = attr.attname.data;
            if (strcmp(attname, key) === 0) {
              found = true;
              typid = attr.atttypid;
              break;
            }
          }
        }
        if (found) {
          // Look up column type if we didn't already
          if (typid === 0 && column !== null) {
            typid = typenameTypeId(cxt.pstate, column.typeName);
          }
          // Look through any domain
          if (typid !== 0) {
            typid = getBaseType(typid);
          }
          // Complain if not range/multirange
          if (typid === 0 || !(type_is_range(typid) || type_is_multirange(typid))) {
            throw ereport(21, $c, 2825, 'transformIndexConstraint')(errcode(67141764), errmsg("column \"%s\" in WITHOUT OVERLAPS is not a range or multirange type", key), parser_errposition(cxt.pstate, constraint.location));
          }
        }
      }
      // OK, add it to the index definition
      iparam = makeNode(IndexElem, T_IndexElem);
      iparam.name = pstrdup(key);
      iparam.expr = null;
      iparam.indexcolname = null;
      iparam.collation = null;
      iparam.opclass = null;
      iparam.opclassopts = null;
      iparam.ordering = SORTBY_DEFAULT;
      iparam.nulls_ordering = SORTBY_NULLS_DEFAULT;
      iparam.location = -1;
      index.indexParams = lappend(index.indexParams, iparam);
    }
    if (constraint.without_overlaps) {
      // This enforces that there is at least one equality column
      // besides the WITHOUT OVERLAPS columns.  This is per SQL
      // standard.  XXX Do we need this?
      if (list_length(constraint.keys) < 2) {
        throw ereport(21, $c, 2854, 'transformIndexConstraint')(errcode(16801924), errmsg("constraint using WITHOUT OVERLAPS needs at least two columns"));
      }
      // WITHOUT OVERLAPS requires a GiST index
      index.accessMethod = $("gist");
    }
  }
  // Add included columns to index definition.  This is much like the
  // simple-column-name-list code above, except that we don't worry about
  // NOT NULL marking; included columns in a primary key should not be
  // forced NOT NULL.  We don't complain about duplicate columns, either,
  // though maybe we should?
  for (let lc__state = { l: constraint.including, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const key: Ptr = lc.ptr_value.sval;
    let found: boolean = false;
    let column: ColumnDef = null;
    let columns: ListCell = null;
    let iparam: IndexElem = null;
    for (let columns__state = { l: cxt.columns, i: 0 } as ForEachState; columns__state.l !== null && columns__state.i < columns__state.l.length ? (columns = ListCell.at(columns__state.l.elements, columns__state.i), 1) : (columns = null, 0); columns__state.i++) {
      column = columns.ptr_value;
      if (strcmp(column.colname, key) === 0) {
        found = true;
        break;
      }
    }
    if (!found) {
      if (SystemAttributeByName(key) !== null) {
        // column will be a system column in the new table, so accept
        // it.
        found = true;
      } else if (cxt.inhRelations) {
        // try inherited tables
        let inher: ListCell = null;
        for (let inher__state = { l: cxt.inhRelations, i: 0 } as ForEachState; inher__state.l !== null && inher__state.i < inher__state.l.length ? (inher = ListCell.at(inher__state.l.elements, inher__state.i), 1) : (inher = null, 0); inher__state.i++) {
          const inh: RangeVar = inher.ptr_value;
          let rel: RelationData = null;
          let count: number = 0;
          rel = table_openrv(inh, AccessShareLock);
          // check user requested inheritance from valid relkind
          if (rel.rd_rel.relkind !== RELKIND_RELATION && rel.rd_rel.relkind !== RELKIND_FOREIGN_TABLE && rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
            throw ereport(21, $c, 2915, 'transformIndexConstraint')(errcode(151027844), errmsg("inherited relation \"%s\" is not a table or foreign table", inh.relname));
          }
          for (count = 0; count < rel.rd_att.natts; count++) {
            const inhattr: FormData_pg_attribute = TupleDescAttr(rel.rd_att, count);
            const inhname: Ptr = inhattr.attname.data;
            if (inhattr.attisdropped) {
              continue;
            }
            if (strcmp(key, inhname) === 0) {
              found = true;
              break;
            }
          }
          table_close(rel, NoLock);
          if (found) {
            break;
          }
        }
      }
    }
    // In the ALTER TABLE case, don't complain about index keys not
    // created in the command; they may well exist already. DefineIndex
    // will complain about them if not.
    if (!found && !cxt.isalter) {
      throw ereport(21, $c, 2946, 'transformIndexConstraint')(errcode(50360452), errmsg("column \"%s\" named in key does not exist", key), parser_errposition(cxt.pstate, constraint.location));
    }
    // OK, add it to the index definition
    iparam = makeNode(IndexElem, T_IndexElem);
    iparam.name = pstrdup(key);
    iparam.expr = null;
    iparam.indexcolname = null;
    iparam.collation = null;
    iparam.opclass = null;
    iparam.opclassopts = null;
    iparam.location = -1;
    index.indexIncludingParams = lappend(index.indexIncludingParams, iparam);
  }
  return index;
}

/**
 * transformCheckConstraints
 *   handle CHECK constraints
 *
 * Right now, there's nothing to do here when called from ALTER TABLE,
 * but the other constraint-transformation functions are called in both
 * the CREATE TABLE and ALTER TABLE paths, so do the same here, and just
 * don't do anything if we're not authorized to skip validation.
 */
export function transformCheckConstraints(cxt: CreateStmtContext, skipValidation: boolean): void {
  let ckclist: ListCell = null;
  if (cxt.ckconstraints === null) {
    return;
  }
  // When creating a new table (but not a foreign table), we can safely skip
  // the validation of check constraints and mark them as valid based on the
  // constraint enforcement flag, since NOT ENFORCED constraints must always
  // be marked as NOT VALID. (This will override any user-supplied NOT VALID
  // flag.)
  if (skipValidation) {
    for (let ckclist__state = { l: cxt.ckconstraints, i: 0 } as ForEachState; ckclist__state.l !== null && ckclist__state.i < ckclist__state.l.length ? (ckclist = ListCell.at(ckclist__state.l.elements, ckclist__state.i), 1) : (ckclist = null, 0); ckclist__state.i++) {
      const constraint: Constraint = ckclist.ptr_value;
      constraint.skip_validation = true;
      constraint.initially_valid = constraint.is_enforced;
    }
  }
}

/**
 * transformFKConstraints
 *   handle FOREIGN KEY constraints
 */
export function transformFKConstraints(cxt: CreateStmtContext, skipValidation: boolean, isAddConstraint: boolean): void {
  let fkclist: ListCell = null;
  if (cxt.fkconstraints === null) {
    return;
  }
  // If CREATE TABLE or adding a column with NULL default, we can safely
  // skip validation of FK constraints, and mark them as valid based on the
  // constraint enforcement flag, since NOT ENFORCED constraints must always
  // be marked as NOT VALID. (This will override any user-supplied NOT VALID
  // flag.)
  if (skipValidation) {
    for (let fkclist__state = { l: cxt.fkconstraints, i: 0 } as ForEachState; fkclist__state.l !== null && fkclist__state.i < fkclist__state.l.length ? (fkclist = ListCell.at(fkclist__state.l.elements, fkclist__state.i), 1) : (fkclist = null, 0); fkclist__state.i++) {
      const constraint: Constraint = fkclist.ptr_value;
      constraint.skip_validation = true;
      constraint.initially_valid = constraint.is_enforced;
    }
  }
  // For CREATE TABLE or ALTER TABLE ADD COLUMN, gin up an ALTER TABLE ADD
  // CONSTRAINT command to execute after the basic command is complete. (If
  // called from ADD CONSTRAINT, that routine will add the FK constraints to
  // its own subcommand list.)
  //
  // Note: the ADD CONSTRAINT command must also execute after any index
  // creation commands.  Thus, this should run after
  // transformIndexConstraints, so that the CREATE INDEX commands are
  // already in cxt->alist.  See also the handling of cxt->likeclauses.
  if (!isAddConstraint) {
    const alterstmt: AlterTableStmt = makeNode(AlterTableStmt, T_AlterTableStmt);
    alterstmt.relation = cxt.relation;
    alterstmt.cmds = null;
    alterstmt.objtype = OBJECT_TABLE;
    for (let fkclist__state = { l: cxt.fkconstraints, i: 0 } as ForEachState; fkclist__state.l !== null && fkclist__state.i < fkclist__state.l.length ? (fkclist = ListCell.at(fkclist__state.l.elements, fkclist__state.i), 1) : (fkclist = null, 0); fkclist__state.i++) {
      const constraint: Constraint = fkclist.ptr_value;
      const altercmd: AlterTableCmd = makeNode(AlterTableCmd, T_AlterTableCmd);
      altercmd.subtype = AT_AddConstraint;
      altercmd.name = null;
      altercmd.def = constraint as any as Node;
      alterstmt.cmds = lappend(alterstmt.cmds, altercmd);
    }
    cxt.alist = lappend(cxt.alist, alterstmt);
  }
}

/**
 * transformIndexStmt - parse analysis for CREATE INDEX and ALTER TABLE
 *
 * Note: this is a no-op for an index not using either index expressions or
 * a predicate expression.  There are several code paths that create indexes
 * without bothering to call this, because they know they don't have any
 * such expressions to deal with.
 *
 * To avoid race conditions, it's important that this function rely only on
 * the passed-in relid (and not on stmt->relation) to determine the target
 * relation.
 */
export function transformIndexStmt(relid: Oid, stmt: IndexStmt, queryString: Ptr): IndexStmt {
  let pstate: ParseState = null;
  let nsitem: ParseNamespaceItem = null;
  let l: ListCell = null;
  let rel: RelationData = null;
  // Nothing to do if statement already transformed.
  if (stmt.transformed) {
    return stmt;
  }
  // Set up pstate
  pstate = make_parsestate(null);
  pstate.p_sourcetext = queryString;
  // Put the parent table into the rtable so that the expressions can refer
  // to its fields without qualification.  Caller is responsible for locking
  // relation, but we still need to open it.
  rel = relation_open(relid, NoLock);
  nsitem = addRangeTableEntryForRelation(pstate, rel, AccessShareLock, null, false, true);
  // no to join list, yes to namespaces
  addNSItemToQuery(pstate, nsitem, false, true, true);
  // take care of the where clause
  if (stmt.whereClause) {
    stmt.whereClause = transformWhereClause(pstate, stmt.whereClause, EXPR_KIND_INDEX_PREDICATE, $("WHERE"));
    // we have to fix its collations too
    assign_expr_collations(pstate, stmt.whereClause);
  }
  // take care of any index expressions
  for (let l__state = { l: stmt.indexParams, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const ielem: IndexElem = l.ptr_value;
    if (ielem.expr) {
      // Extract preliminary index col name before transforming expr
      if (ielem.indexcolname === null) {
        ielem.indexcolname = FigureIndexColname(ielem.expr);
      }
      // Now do parse transformation of the expression
      ielem.expr = transformExpr(pstate, ielem.expr, EXPR_KIND_INDEX_EXPRESSION);
      // We have to fix its collations too
      assign_expr_collations(pstate, ielem.expr);
      // transformExpr() should have already rejected subqueries,
      // aggregates, window functions, and SRFs, based on the EXPR_KIND_
      // for an index expression.
      //
      // DefineIndex() will make more checks.
    }
  }
  // Check that only the base rel is mentioned.  (This should be dead code
  // now that add_missing_from is history.)
  if (list_length(pstate.p_rtable) !== 1) {
    throw ereport(21, $c, 3152, 'transformIndexStmt')(errcode(393348), errmsg("index expressions and predicates can refer only to the table being indexed"));
  }
  free_parsestate(pstate);
  // Close relation
  table_close(rel, NoLock);
  // Mark statement as successfully transformed
  stmt.transformed = true;
  return stmt;
}

/**
 * transformStatsStmt - parse analysis for CREATE STATISTICS
 *
 * To avoid race conditions, it's important that this function relies only on
 * the passed-in relid (and not on stmt->relation) to determine the target
 * relation.
 */
export function transformStatsStmt(relid: Oid, stmt: CreateStatsStmt, queryString: Ptr): CreateStatsStmt {
  let pstate: ParseState = null;
  let nsitem: ParseNamespaceItem = null;
  let l: ListCell = null;
  let rel: RelationData = null;
  // Nothing to do if statement already transformed.
  if (stmt.transformed) {
    return stmt;
  }
  // Set up pstate
  pstate = make_parsestate(null);
  pstate.p_sourcetext = queryString;
  // Put the parent table into the rtable so that the expressions can refer
  // to its fields without qualification.  Caller is responsible for locking
  // relation, but we still need to open it.
  rel = relation_open(relid, NoLock);
  nsitem = addRangeTableEntryForRelation(pstate, rel, AccessShareLock, null, false, true);
  // no to join list, yes to namespaces
  addNSItemToQuery(pstate, nsitem, false, true, true);
  // take care of any expressions
  for (let l__state = { l: stmt.exprs, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const selem: StatsElem = l.ptr_value;
    if (selem.expr) {
      // Now do parse transformation of the expression
      selem.expr = transformExpr(pstate, selem.expr, EXPR_KIND_STATS_EXPRESSION);
      // We have to fix its collations too
      assign_expr_collations(pstate, selem.expr);
    }
  }
  // Check that only the base rel is mentioned.  (This should be dead code
  // now that add_missing_from is history.)
  if (list_length(pstate.p_rtable) !== 1) {
    throw ereport(21, $c, 3224, 'transformStatsStmt')(errcode(393348), errmsg("statistics expressions can refer only to the table being referenced"));
  }
  free_parsestate(pstate);
  // Close relation
  table_close(rel, NoLock);
  // Mark statement as successfully transformed
  stmt.transformed = true;
  return stmt;
}

/**
 * transformRuleStmt -
 *   transform a CREATE RULE Statement. The action is a list of parse
 *   trees which is transformed into a list of query trees, and we also
 *   transform the WHERE clause if any.
 *
 * actions and whereClause are output parameters that receive the
 * transformed results.
 */
export function transformRuleStmt(stmt: RuleStmt, queryString: Ptr, actions: Arr<List>, whereClause: Arr<Node>): void {
  let rel: RelationData = null;
  let pstate: ParseState = null;
  let oldnsitem: ParseNamespaceItem = null;
  let newnsitem: ParseNamespaceItem = null;
  // To avoid deadlock, make sure the first thing we do is grab
  // AccessExclusiveLock on the target relation.  This will be needed by
  // DefineQueryRewrite(), and we don't want to grab a lesser lock
  // beforehand.
  rel = table_openrv(stmt.relation, AccessExclusiveLock);
  if (rel.rd_rel.relkind === RELKIND_MATVIEW) {
    throw ereport(21, $c, 3267, 'transformRuleStmt')(errcode(1088), errmsg("rules on materialized views are not supported"));
  }
  // Set up pstate
  pstate = make_parsestate(null);
  pstate.p_sourcetext = queryString;
  // NOTE: 'OLD' must always have a varno equal to 1 and 'NEW' equal to 2.
  // Set up their ParseNamespaceItems in the main pstate for use in parsing
  // the rule qualification.
  oldnsitem = addRangeTableEntryForRelation(pstate, rel, AccessShareLock, makeAlias($("old"), null), false, false);
  newnsitem = addRangeTableEntryForRelation(pstate, rel, AccessShareLock, makeAlias($("new"), null), false, false);
  // They must be in the namespace too for lookup purposes, but only add the
  // one(s) that are relevant for the current kind of rule.  In an UPDATE
  // rule, quals must refer to OLD.field or NEW.field to be unambiguous, but
  // there's no need to be so picky for INSERT & DELETE.  We do not add them
  // to the joinlist.
  switch (stmt.event) {
    case CMD_SELECT:
      addNSItemToQuery(pstate, oldnsitem, false, true, true);
      break;
    case CMD_UPDATE:
      addNSItemToQuery(pstate, oldnsitem, false, true, true);
      addNSItemToQuery(pstate, newnsitem, false, true, true);
      break;
    case CMD_INSERT:
      addNSItemToQuery(pstate, newnsitem, false, true, true);
      break;
    case CMD_DELETE:
      addNSItemToQuery(pstate, oldnsitem, false, true, true);
      break;
    default:
      throw elog(21, $c, 3312, 'transformRuleStmt')("unrecognized event type: %d", stmt.event | 0);
      break;
  }
  // take care of the where clause
  whereClause[0] = transformWhereClause(pstate, stmt.whereClause, EXPR_KIND_WHERE, $("WHERE"));
  // we have to fix its collations too
  assign_expr_collations(pstate, whereClause[0]);
  // this is probably dead code without add_missing_from:
  if (list_length(pstate.p_rtable) !== 2) {
    // naughty, naughty...
    throw ereport(21, $c, 3327, 'transformRuleStmt')(errcode(117833860), errmsg("rule WHERE condition cannot contain references to other relations"));
  }
  // 'instead nothing' rules with a qualification need a query rangetable so
  // the rewrite handler can add the negated rule qualification to the
  // original query. We create a query with the new command type CMD_NOTHING
  // here that is treated specially by the rewrite system.
  if (stmt.actions === null) {
    const nothing_qry: Query = makeNode(Query, T_Query);
    nothing_qry.commandType = CMD_NOTHING;
    nothing_qry.rtable = pstate.p_rtable;
    nothing_qry.rteperminfos = pstate.p_rteperminfos;
    nothing_qry.jointree = makeFromExpr(null, null); // no join wanted
    actions[0] = list_make1_impl(T_List, list_make_ptr_cell(nothing_qry));
  } else {
    let l: ListCell = null;
    let newactions: List = null;
    // transform each statement, like parse_sub_analyze()
    for (let l__state = { l: stmt.actions, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const action: Node = l.ptr_value;
      const sub_pstate: ParseState = make_parsestate(null);
      let sub_qry: Query = null;
      let top_subqry: Query = null;
      let has_old: boolean = false;
      let has_new: boolean = false;
      // Since outer ParseState isn't parent of inner, have to pass down
      // the query text by hand.
      sub_pstate.p_sourcetext = queryString;
      // Set up OLD/NEW in the rtable for this statement.  The entries
      // are added only to relnamespace, not varnamespace, because we
      // don't want them to be referred to by unqualified field names
      // nor "*" in the rule actions.  We decide later whether to put
      // them in the joinlist.
      oldnsitem = addRangeTableEntryForRelation(sub_pstate, rel, AccessShareLock, makeAlias($("old"), null), false, false);
      newnsitem = addRangeTableEntryForRelation(sub_pstate, rel, AccessShareLock, makeAlias($("new"), null), false, false);
      addNSItemToQuery(sub_pstate, oldnsitem, false, true, false);
      addNSItemToQuery(sub_pstate, newnsitem, false, true, false);
      // Transform the rule action statement
      top_subqry = transformStmt(sub_pstate, action);
      // We cannot support utility-statement actions (eg NOTIFY) with
      // nonempty rule WHERE conditions, because there's no way to make
      // the utility action execute conditionally.
      if (top_subqry.commandType === CMD_UTILITY && whereClause[0] !== null) {
        throw ereport(21, $c, 3399, 'transformRuleStmt')(errcode(117833860), errmsg("rules with WHERE conditions can only have SELECT, INSERT, UPDATE, or DELETE actions"));
      }
      // If the action is INSERT...SELECT, OLD/NEW have been pushed down
      // into the SELECT, and that's what we need to look at. (Ugly
      // kluge ... try to fix this when we redesign querytrees.)
      sub_qry = getInsertSelectQuery(top_subqry, null);
      // If the sub_qry is a setop, we cannot attach any qualifications
      // to it, because the planner won't notice them.  This could
      // perhaps be relaxed someday, but for now, we may as well reject
      // such a rule immediately.
      if (sub_qry.setOperations !== null && whereClause[0] !== null) {
        throw ereport(21, $c, 3417, 'transformRuleStmt')(errcode(1088), errmsg("conditional UNION/INTERSECT/EXCEPT statements are not implemented"));
      }
      // Validate action's use of OLD/NEW, qual too
      has_old = rangeTableEntry_used(sub_qry as any as Node, PRS2_OLD_VARNO, 0) || rangeTableEntry_used(whereClause[0], PRS2_OLD_VARNO, 0);
      has_new = rangeTableEntry_used(sub_qry as any as Node, PRS2_NEW_VARNO, 0) || rangeTableEntry_used(whereClause[0], PRS2_NEW_VARNO, 0);
      switch (stmt.event) {
        case CMD_SELECT:
          if (has_old) {
            throw ereport(21, $c, 3435, 'transformRuleStmt')(errcode(117833860), errmsg("ON SELECT rule cannot use OLD"));
          }
          if (has_new) {
            throw ereport(21, $c, 3439, 'transformRuleStmt')(errcode(117833860), errmsg("ON SELECT rule cannot use NEW"));
          }
          break;
        case CMD_UPDATE:
          // both are OK
          break;
        case CMD_INSERT:
          if (has_old) {
            throw ereport(21, $c, 3448, 'transformRuleStmt')(errcode(117833860), errmsg("ON INSERT rule cannot use OLD"));
          }
          break;
        case CMD_DELETE:
          if (has_new) {
            throw ereport(21, $c, 3454, 'transformRuleStmt')(errcode(117833860), errmsg("ON DELETE rule cannot use NEW"));
          }
          break;
        default:
          throw elog(21, $c, 3459, 'transformRuleStmt')("unrecognized event type: %d", stmt.event | 0);
          break;
      }
      // OLD/NEW are not allowed in WITH queries, because they would
      // amount to outer references for the WITH, which we disallow.
      // However, they were already in the outer rangetable when we
      // analyzed the query, so we have to check.
      //
      // Note that in the INSERT...SELECT case, we need to examine the
      // CTE lists of both top_subqry and sub_qry.
      //
      // Note that we aren't digging into the body of the query looking
      // for WITHs in nested sub-SELECTs.  A WITH down there can
      // legitimately refer to OLD/NEW, because it'd be an
      // indirect-correlated outer reference.
      if (rangeTableEntry_used(top_subqry.cteList as any as Node, PRS2_OLD_VARNO, 0) || rangeTableEntry_used(sub_qry.cteList as any as Node, PRS2_OLD_VARNO, 0)) {
        throw ereport(21, $c, 3482, 'transformRuleStmt')(errcode(1088), errmsg("cannot refer to OLD within WITH query"));
      }
      if (rangeTableEntry_used(top_subqry.cteList as any as Node, PRS2_NEW_VARNO, 0) || rangeTableEntry_used(sub_qry.cteList as any as Node, PRS2_NEW_VARNO, 0)) {
        throw ereport(21, $c, 3489, 'transformRuleStmt')(errcode(1088), errmsg("cannot refer to NEW within WITH query"));
      }
      // For efficiency's sake, add OLD to the rule action's jointree
      // only if it was actually referenced in the statement or qual.
      //
      // For INSERT, NEW is not really a relation (only a reference to
      // the to-be-inserted tuple) and should never be added to the
      // jointree.
      //
      // For UPDATE, we treat NEW as being another kind of reference to
      // OLD, because it represents references to *transformed* tuples
      // of the existing relation.  It would be wrong to enter NEW
      // separately in the jointree, since that would cause a double
      // join of the updated relation.  It's also wrong to fail to make
      // a jointree entry if only NEW and not OLD is mentioned.
      if (has_old || has_new && stmt.event === CMD_UPDATE) {
        let rtr: RangeTblRef = null;
        // If sub_qry is a setop, manipulating its jointree will do no
        // good at all, because the jointree is dummy. (This should be
        // a can't-happen case because of prior tests.)
        if (sub_qry.setOperations !== null) {
          throw ereport(21, $c, 3518, 'transformRuleStmt')(errcode(1088), errmsg("conditional UNION/INTERSECT/EXCEPT statements are not implemented"));
        }
        // hackishly add OLD to the already-built FROM clause
        rtr = makeNode(RangeTblRef, T_RangeTblRef);
        rtr.rtindex = oldnsitem.p_rtindex;
        sub_qry.jointree.fromlist = lappend(sub_qry.jointree.fromlist, rtr);
      }
      newactions = lappend(newactions, top_subqry);
      free_parsestate(sub_pstate);
    }
    actions[0] = newactions;
  }
  free_parsestate(pstate);
  // Close relation, but keep the exclusive lock
  table_close(rel, NoLock);
}

/**
 * transformAlterTableStmt -
 *   parse analysis for ALTER TABLE
 *
 * Returns the transformed AlterTableStmt.  There may be additional actions
 * to be done before and after the transformed statement, which are returned
 * in *beforeStmts and *afterStmts as lists of utility command parsetrees.
 *
 * To avoid race conditions, it's important that this function rely only on
 * the passed-in relid (and not on stmt->relation) to determine the target
 * relation.
 */
export function transformAlterTableStmt(relid: Oid, stmt: AlterTableStmt, queryString: Ptr, beforeStmts: Arr<List>, afterStmts: Arr<List>): AlterTableStmt {
  let rel: RelationData = null;
  let tupdesc: TupleDescData = null;
  let pstate: ParseState = null;
  let save_alist: List = null;
  let lcmd: ListCell = null;
  let l: ListCell = null;
  let newcmds: List = null;
  let skipValidation: boolean = true;
  let newcmd: AlterTableCmd = null;
  let nsitem: ParseNamespaceItem = null;
  // Caller is responsible for locking the relation
  rel = relation_open(relid, NoLock);
  tupdesc = rel.rd_att;
  // Set up pstate
  pstate = make_parsestate(null);
  pstate.p_sourcetext = queryString;
  nsitem = addRangeTableEntryForRelation(pstate, rel, AccessShareLock, null, false, true);
  addNSItemToQuery(pstate, nsitem, false, true, true);
  const cxt = new CreateStmtContext();
  // Set up CreateStmtContext
  cxt.pstate = pstate;
  if (rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
    cxt.stmtType = $("ALTER FOREIGN TABLE");
    cxt.isforeign = true;
  } else {
    cxt.stmtType = $("ALTER TABLE");
    cxt.isforeign = false;
  }
  cxt.relation = stmt.relation;
  cxt.rel = rel;
  cxt.inhRelations = null;
  cxt.isalter = true;
  cxt.columns = null;
  cxt.ckconstraints = null;
  cxt.nnconstraints = null;
  cxt.fkconstraints = null;
  cxt.ixconstraints = null;
  cxt.likeclauses = null;
  cxt.blist = null;
  cxt.alist = null;
  cxt.pkey = null;
  cxt.ispartitioned = rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE;
  cxt.partbound = null;
  cxt.ofType = false;
  // Transform ALTER subcommands that need it (most don't).  These largely
  // re-use code from CREATE TABLE.
  for (let lcmd__state = { l: stmt.cmds, i: 0 } as ForEachState; lcmd__state.l !== null && lcmd__state.i < lcmd__state.l.length ? (lcmd = ListCell.at(lcmd__state.l.elements, lcmd__state.i), 1) : (lcmd = null, 0); lcmd__state.i++) {
    const cmd: AlterTableCmd = lcmd.ptr_value;
    switch (cmd.subtype) {
      case AT_AddColumn:
        {
          const def: ColumnDef = cmd.def as any as ColumnDef;
          transformColumnDefinition(cxt, def);
          // If the column has a non-null default, we can't skip
          // validation of foreign keys.
          if (def.raw_default !== null) {
            skipValidation = false;
          }
          // All constraints are processed in other ways. Remove the
          // original list
          def.constraints = null;
          newcmds = lappend(newcmds, cmd);
          break;
        }
      case AT_AddConstraint:
        // The original AddConstraint cmd node doesn't go to newcmds
        if (cmd.def.type === T_Constraint) {
          transformTableConstraint(cxt, cmd.def as any as Constraint);
          if ((cmd.def as any as Constraint).contype === CONSTR_FOREIGN) {
            skipValidation = false;
          }
        } else {
          throw elog(21, $c, 3661, 'transformAlterTableStmt')("unrecognized node type: %d", cmd.def.type | 0);
        }
        break;
      case AT_AlterColumnType:
        {
          const def: ColumnDef = cmd.def as any as ColumnDef;
          let attnum: AttrNumber = 0;
          // For ALTER COLUMN TYPE, transform the USING clause if
          // one was specified.
          if (def.raw_default) {
            def.cooked_default = transformExpr(pstate, def.raw_default, EXPR_KIND_ALTER_COL_TRANSFORM);
          }
          // For identity column, create ALTER SEQUENCE command to
          // change the data type of the sequence. Identity sequence
          // is associated with the top level partitioned table.
          // Hence ignore partitions.
          if (!rel.rd_rel.relispartition) {
            attnum = get_attnum(relid, cmd.name);
            if (attnum === InvalidAttrNumber) {
              throw ereport(21, $c, 3691, 'transformAlterTableStmt')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", cmd.name, rel.rd_rel.relname.data));
            }
            if (attnum > 0 && TupleDescAttr(tupdesc, attnum - 1).attidentity !== 0) {
              const seq_relid: Oid = getIdentitySequence(rel, attnum, false);
              const typeOid: Oid = typenameTypeId(pstate, def.typeName);
              const altseqstmt: AlterSeqStmt = makeNode(AlterSeqStmt, T_AlterSeqStmt);
              altseqstmt.sequence = makeRangeVar(get_namespace_name(get_rel_namespace(seq_relid)), get_rel_name(seq_relid), -1);
              altseqstmt.options = list_make1_impl(T_List, list_make_ptr_cell(makeDefElem($("as"), makeTypeNameFromOid(typeOid, -1) as any as Node, -1)));
              altseqstmt.for_identity = true;
              cxt.blist = lappend(cxt.blist, altseqstmt);
            }
          }
          newcmds = lappend(newcmds, cmd);
          break;
        }
      case AT_AddIdentity:
        {
          const def: Constraint = cmd.def as any as Constraint;
          const newdef: ColumnDef = makeNode(ColumnDef, T_ColumnDef);
          let attnum: AttrNumber = 0;
          newdef.colname = cmd.name;
          newdef.identity = def.generated_when;
          cmd.def = newdef as any as Node;
          attnum = get_attnum(relid, cmd.name);
          if (attnum === InvalidAttrNumber) {
            throw ereport(21, $c, 3731, 'transformAlterTableStmt')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", cmd.name, rel.rd_rel.relname.data));
          }
          generateSerialExtraStmts(cxt, newdef, get_atttype(relid, attnum), def.options, true, true, null, null);
          newcmds = lappend(newcmds, cmd);
          break;
        }
      case AT_SetIdentity:
        {
          // Create an ALTER SEQUENCE statement for the internal
          // sequence of the identity column.
          let lc: ListCell = null;
          let newseqopts: List = null;
          let newdef: List = null;
          let attnum: AttrNumber = 0;
          let seq_relid: Oid = 0;
          // Split options into those handled by ALTER SEQUENCE and
          // those for ALTER TABLE proper.
          for (let lc__state = { l: cmd.def as any as List, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
            const def: DefElem = lc.ptr_value;
            if (strcmp(def.defname, $("generated")) === 0) {
              newdef = lappend(newdef, def);
            } else {
              newseqopts = lappend(newseqopts, def);
            }
          }
          attnum = get_attnum(relid, cmd.name);
          if (attnum === InvalidAttrNumber) {
            throw ereport(21, $c, 3773, 'transformAlterTableStmt')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", cmd.name, rel.rd_rel.relname.data));
          }
          seq_relid = getIdentitySequence(rel, attnum, true);
          if (seq_relid) {
            let seqstmt: AlterSeqStmt = null;
            seqstmt = makeNode(AlterSeqStmt, T_AlterSeqStmt);
            seqstmt.sequence = makeRangeVar(get_namespace_name(get_rel_namespace(seq_relid)), get_rel_name(seq_relid), -1);
            seqstmt.options = newseqopts;
            seqstmt.for_identity = true;
            seqstmt.missing_ok = false;
            cxt.blist = lappend(cxt.blist, seqstmt);
          }
          // If column was not an identity column, we just let the
          // ALTER TABLE command error out later.  (There are cases
          // this fails to cover, but we'll need to restructure
          // where creation of the sequence dependency linkage
          // happens before we can fix it.)
          cmd.def = newdef as any as Node;
          newcmds = lappend(newcmds, cmd);
          break;
        }
      case AT_AttachPartition:
      case AT_DetachPartition:
        {
          const partcmd: PartitionCmd = cmd.def as any as PartitionCmd;
          transformPartitionCmd(cxt, partcmd);
          // assign transformed value of the partition bound
          partcmd.bound = cxt.partbound;
        }
        newcmds = lappend(newcmds, cmd);
        break;
      default:
        // Currently, we shouldn't actually get here for subcommand
        // types that don't require transformation; but if we do, just
        // emit them unchanged.
        newcmds = lappend(newcmds, cmd);
        break;
    }
  }
  // Transfer anything we already have in cxt.alist into save_alist, to keep
  // it separate from the output of transformIndexConstraints.
  save_alist = cxt.alist;
  cxt.alist = null;
  // Postprocess constraints
  transformIndexConstraints(cxt);
  transformFKConstraints(cxt, skipValidation, true);
  transformCheckConstraints(cxt, false);
  // Push any index-creation commands into the ALTER, so that they can be
  // scheduled nicely by tablecmds.c.  Note that tablecmds.c assumes that
  // the IndexStmt attached to an AT_AddIndex or AT_AddIndexConstraint
  // subcommand has already been through transformIndexStmt.
  for (let l__state = { l: cxt.alist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const istmt: Node = l.ptr_value;
    // We assume here that cxt.alist contains only IndexStmts generated
    // from primary key constraints.
    if (istmt.type === T_IndexStmt) {
      let idxstmt: IndexStmt = istmt as any as IndexStmt;
      idxstmt = transformIndexStmt(relid, idxstmt, queryString);
      newcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
      newcmd.subtype = (idxstmt.indexOid !== 0 ? AT_AddIndexConstraint : AT_AddIndex) >>> 0;
      newcmd.def = idxstmt as any as Node;
      newcmds = lappend(newcmds, newcmd);
    } else {
      throw elog(21, $c, 3869, 'transformAlterTableStmt')("unexpected stmt type %d", istmt.type | 0);
    }
  }
  cxt.alist = null;
  // Append any CHECK, NOT NULL or FK constraints to the commands list
  {
    let def: Constraint = null;
    let def__outerloop: Constraint = intPtr(1);
    for (; def__outerloop; def__outerloop = null) {
      for (let def__state = { l: cxt.ckconstraints, i: 0 } as ForEachState; def__state.l !== null && def__state.i < def__state.l.length && (def = ListCell.at(def__state.l.elements, def__state.i).ptr_value, true); def__state.i++) {
        newcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
        newcmd.subtype = AT_AddConstraint;
        newcmd.def = def as any as Node;
        newcmds = lappend(newcmds, newcmd);
      }
    }
  }
  {
    let def: Constraint = null;
    let def__outerloop: Constraint = intPtr(1);
    for (; def__outerloop; def__outerloop = null) {
      for (let def__state = { l: cxt.nnconstraints, i: 0 } as ForEachState; def__state.l !== null && def__state.i < def__state.l.length && (def = ListCell.at(def__state.l.elements, def__state.i).ptr_value, true); def__state.i++) {
        newcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
        newcmd.subtype = AT_AddConstraint;
        newcmd.def = def as any as Node;
        newcmds = lappend(newcmds, newcmd);
      }
    }
  }
  {
    let def: Constraint = null;
    let def__outerloop: Constraint = intPtr(1);
    for (; def__outerloop; def__outerloop = null) {
      for (let def__state = { l: cxt.fkconstraints, i: 0 } as ForEachState; def__state.l !== null && def__state.i < def__state.l.length && (def = ListCell.at(def__state.l.elements, def__state.i).ptr_value, true); def__state.i++) {
        newcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
        newcmd.subtype = AT_AddConstraint;
        newcmd.def = def as any as Node;
        newcmds = lappend(newcmds, newcmd);
      }
    }
  }
  // Close rel
  relation_close(rel, NoLock);
  // Output results.
  stmt.cmds = newcmds;
  beforeStmts[0] = cxt.blist;
  afterStmts[0] = list_concat(cxt.alist, save_alist);
  return stmt;
}

/**
 * Preprocess a list of column constraint clauses
 * to attach constraint attributes to their primary constraint nodes
 * and detect inconsistent/misplaced constraint attributes.
 *
 * NOTE: currently, attributes are only supported for FOREIGN KEY, UNIQUE,
 * EXCLUSION, and PRIMARY KEY constraints, but someday they ought to be
 * supported for other constraint types.
 *
 * NOTE: this must be idempotent in non-error cases; see
 * transformCreateSchemaCreateTable.
 */
export function transformConstraintAttrs(pstate: ParseState, constraintList: List): void {
  let lastprimarycon: Constraint = null;
  let saw_deferrability: boolean = false;
  let saw_initially: boolean = false;
  let saw_enforced: boolean = false;
  let clist: ListCell = null;
  for (let clist__state = { l: constraintList, i: 0 } as ForEachState; clist__state.l !== null && clist__state.i < clist__state.l.length ? (clist = ListCell.at(clist__state.l.elements, clist__state.i), 1) : (clist = null, 0); clist__state.i++) {
    const con: Constraint = clist.ptr_value;
    if ((con as any as Node).type !== T_Constraint) {
      throw elog(21, $c, 3944, 'transformConstraintAttrs')("unrecognized node type: %d", (con as any as Node).type | 0);
    }
    switch (con.contype) {
      case CONSTR_ATTR_DEFERRABLE:
        if (!(lastprimarycon !== null && (lastprimarycon.contype === CONSTR_PRIMARY || lastprimarycon.contype === CONSTR_UNIQUE || lastprimarycon.contype === CONSTR_EXCLUSION || lastprimarycon.contype === CONSTR_FOREIGN))) {
          throw ereport(21, $c, 3950, 'transformConstraintAttrs')(errcode(16801924), errmsg("misplaced DEFERRABLE clause"), parser_errposition(pstate, con.location));
        }
        if (saw_deferrability) {
          throw ereport(21, $c, 3955, 'transformConstraintAttrs')(errcode(16801924), errmsg("multiple DEFERRABLE/NOT DEFERRABLE clauses not allowed"), parser_errposition(pstate, con.location));
        }
        saw_deferrability = true;
        lastprimarycon.deferrable = true;
        break;
      case CONSTR_ATTR_NOT_DEFERRABLE:
        if (!(lastprimarycon !== null && (lastprimarycon.contype === CONSTR_PRIMARY || lastprimarycon.contype === CONSTR_UNIQUE || lastprimarycon.contype === CONSTR_EXCLUSION || lastprimarycon.contype === CONSTR_FOREIGN))) {
          throw ereport(21, $c, 3965, 'transformConstraintAttrs')(errcode(16801924), errmsg("misplaced NOT DEFERRABLE clause"), parser_errposition(pstate, con.location));
        }
        if (saw_deferrability) {
          throw ereport(21, $c, 3970, 'transformConstraintAttrs')(errcode(16801924), errmsg("multiple DEFERRABLE/NOT DEFERRABLE clauses not allowed"), parser_errposition(pstate, con.location));
        }
        saw_deferrability = true;
        lastprimarycon.deferrable = false;
        if (saw_initially && lastprimarycon.initdeferred) {
          throw ereport(21, $c, 3978, 'transformConstraintAttrs')(errcode(16801924), errmsg("constraint declared INITIALLY DEFERRED must be DEFERRABLE"), parser_errposition(pstate, con.location));
        }
        break;
      case CONSTR_ATTR_DEFERRED:
        if (!(lastprimarycon !== null && (lastprimarycon.contype === CONSTR_PRIMARY || lastprimarycon.contype === CONSTR_UNIQUE || lastprimarycon.contype === CONSTR_EXCLUSION || lastprimarycon.contype === CONSTR_FOREIGN))) {
          throw ereport(21, $c, 3986, 'transformConstraintAttrs')(errcode(16801924), errmsg("misplaced INITIALLY DEFERRED clause"), parser_errposition(pstate, con.location));
        }
        if (saw_initially) {
          throw ereport(21, $c, 3991, 'transformConstraintAttrs')(errcode(16801924), errmsg("multiple INITIALLY IMMEDIATE/DEFERRED clauses not allowed"), parser_errposition(pstate, con.location));
        }
        saw_initially = true;
        lastprimarycon.initdeferred = true;
        // If only INITIALLY DEFERRED appears, assume DEFERRABLE
        if (!saw_deferrability) {
          lastprimarycon.deferrable = true;
        } else if (!lastprimarycon.deferrable) {
          throw ereport(21, $c, 4004, 'transformConstraintAttrs')(errcode(16801924), errmsg("constraint declared INITIALLY DEFERRED must be DEFERRABLE"), parser_errposition(pstate, con.location));
        }
        break;
      case CONSTR_ATTR_IMMEDIATE:
        if (!(lastprimarycon !== null && (lastprimarycon.contype === CONSTR_PRIMARY || lastprimarycon.contype === CONSTR_UNIQUE || lastprimarycon.contype === CONSTR_EXCLUSION || lastprimarycon.contype === CONSTR_FOREIGN))) {
          throw ereport(21, $c, 4012, 'transformConstraintAttrs')(errcode(16801924), errmsg("misplaced INITIALLY IMMEDIATE clause"), parser_errposition(pstate, con.location));
        }
        if (saw_initially) {
          throw ereport(21, $c, 4017, 'transformConstraintAttrs')(errcode(16801924), errmsg("multiple INITIALLY IMMEDIATE/DEFERRED clauses not allowed"), parser_errposition(pstate, con.location));
        }
        saw_initially = true;
        lastprimarycon.initdeferred = false;
        break;
      case CONSTR_ATTR_ENFORCED:
        if (lastprimarycon === null || lastprimarycon.contype !== CONSTR_CHECK && lastprimarycon.contype !== CONSTR_FOREIGN) {
          throw ereport(21, $c, 4029, 'transformConstraintAttrs')(errcode(16801924), errmsg("misplaced ENFORCED clause"), parser_errposition(pstate, con.location));
        }
        if (saw_enforced) {
          throw ereport(21, $c, 4034, 'transformConstraintAttrs')(errcode(16801924), errmsg("multiple ENFORCED/NOT ENFORCED clauses not allowed"), parser_errposition(pstate, con.location));
        }
        saw_enforced = true;
        lastprimarycon.is_enforced = true;
        break;
      case CONSTR_ATTR_NOT_ENFORCED:
        if (lastprimarycon === null || lastprimarycon.contype !== CONSTR_CHECK && lastprimarycon.contype !== CONSTR_FOREIGN) {
          throw ereport(21, $c, 4046, 'transformConstraintAttrs')(errcode(16801924), errmsg("misplaced NOT ENFORCED clause"), parser_errposition(pstate, con.location));
        }
        if (saw_enforced) {
          throw ereport(21, $c, 4051, 'transformConstraintAttrs')(errcode(16801924), errmsg("multiple ENFORCED/NOT ENFORCED clauses not allowed"), parser_errposition(pstate, con.location));
        }
        saw_enforced = true;
        lastprimarycon.is_enforced = false;
        // A NOT ENFORCED constraint must be marked as invalid.
        lastprimarycon.skip_validation = true;
        lastprimarycon.initially_valid = false;
        break;
      default:
        // Otherwise it's not an attribute
        lastprimarycon = con;
        // reset flags for new primary node
        saw_deferrability = false;
        saw_initially = false;
        saw_enforced = false;
        break;
    }
  }
}

/** Special handling of type definition for a column */
export function transformColumnType(cxt: CreateStmtContext, column: ColumnDef): void {
  // All we really need to do here is verify that the type is valid,
  // including any collation spec that might be present.
  const ctype: HeapTupleData = typenameType(cxt.pstate, column.typeName, null);
  if (column.collClause) {
    const typtup: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(ctype));
    LookupCollation(cxt.pstate, column.collClause.collname, column.collClause.location);
    // Complain if COLLATE is applied to an uncollatable type
    if (typtup.typcollation === 0) {
      throw ereport(21, $c, 4096, 'transformColumnType')(errcode(67141764), errmsg("collations are not supported by type %s", format_type_be(typtup.oid)), parser_errposition(cxt.pstate, column.collClause.location));
    }
  }
  ReleaseSysCache(ctype);
}

/**
 * transformCreateSchemaStmtElements -
 *   analyzes the elements of a CREATE SCHEMA statement
 *
 * This presently has two responsibilities.  We ensure that no subcommands
 * are trying to create objects outside the new schema.  We also attempt to
 * re-order the subcommands such that there are no forward references
 * (e.g. GRANT to a table created later in the list).  Note that the logic
 * we use for determining forward references is presently quite incomplete,
 * and it's unlikely that we can do significantly better while working with
 * non-parse-analyzed commands.  The only case that the SQL standard calls
 * out as required is to support forward references in foreign-key constraint
 * clauses in CREATE TABLE subcommands.  We do handle that, by pulling out
 * such clauses and converting them to ALTER TABLE ADD CONSTRAINT commands
 * appended to the list.
 *
 * "schemaName" is the name of the schema that will be used for the creation
 * of the objects listed.  It may be obtained from the schema name defined
 * in the statement or a role specification.
 *
 * The result is a list of parse nodes that still need to be analyzed ---
 * but we can't analyze the later commands until we've executed the earlier
 * ones, because of possible inter-object references.
 *
 * Note it's important that we not modify the input data structure.  We create
 * a new result List, and we copy any CREATE TABLE subcommands that we might
 * modify.
 */
export function transformCreateSchemaStmtElements(pstate: ParseState, schemaElts: List, schemaName: Ptr): List {
  let result: List = null;
  let elements: ListCell = null;
  // We fill in schema names below, so work on a copy
  schemaElts = copyObjectImpl(schemaElts);
  const cxt = new CreateSchemaStmtContext();
  cxt.pstate = pstate;
  cxt.schemaname = schemaName;
  cxt.sequences = null;
  cxt.tables = null;
  cxt.views = null;
  cxt.indexes = null;
  cxt.triggers = null;
  cxt.grants = null;
  cxt.foreign_keys = null;
  // Run through each schema element in the schema element list.  Set target
  // schema names, separate statements by type, and do preliminary analysis.
  for (let elements__state = { l: schemaElts, i: 0 } as ForEachState; elements__state.l !== null && elements__state.i < elements__state.l.length ? (elements = ListCell.at(elements__state.l.elements, elements__state.i), 1) : (elements = null, 0); elements__state.i++) {
    const element: Node = elements.ptr_value;
    switch (element.type) {
      case T_CreateSeqStmt:
        {
          const elp: CreateSeqStmt = element as any as CreateSeqStmt;
          setSchemaNameRV(cxt, elp.sequence);
          cxt.sequences = lappend(cxt.sequences, element);
        }
        break;
      case T_CreateStmt:
        {
          let elp: CreateStmt = element as any as CreateStmt;
          setSchemaNameRV(cxt, elp.relation);
          // Pull out any foreign key clauses, add to fk_elements
          elp = transformCreateSchemaCreateTable(pstate, elp, cxt.foreign_keys$);
          // XXX todo: deal with other constraints
          cxt.tables = lappend(cxt.tables, elp);
        }
        break;
      case T_ViewStmt:
        {
          const elp: ViewStmt = element as any as ViewStmt;
          setSchemaNameRV(cxt, elp.view);
          // XXX todo: deal with references between views
          cxt.views = lappend(cxt.views, element);
        }
        break;
      case T_IndexStmt:
        {
          const elp: IndexStmt = element as any as IndexStmt;
          setSchemaNameRV(cxt, elp.relation);
          cxt.indexes = lappend(cxt.indexes, element);
        }
        break;
      case T_CreateTrigStmt:
        {
          const elp: CreateTrigStmt = element as any as CreateTrigStmt;
          setSchemaNameRV(cxt, elp.relation);
          cxt.triggers = lappend(cxt.triggers, element);
        }
        break;
      case T_GrantStmt:
        cxt.grants = lappend(cxt.grants, element);
        break;
      default:
        throw elog(21, $c, 4229, 'transformCreateSchemaStmtElements')("unrecognized node type: %d", element.type | 0);
    }
  }
  result = null;
  result = list_concat(result, cxt.sequences);
  result = list_concat(result, cxt.tables);
  result = list_concat(result, cxt.views);
  result = list_concat(result, cxt.indexes);
  result = list_concat(result, cxt.triggers);
  result = list_concat(result, cxt.grants);
  result = list_concat(result, cxt.foreign_keys);
  return result;
}

/**
 * setSchemaNameRV
 *   Set or check schema name in an element of a CREATE SCHEMA command,
 *   where the element's name is given by a RangeVar
 *
 * If the command doesn't specify a target schema name, fill in the new
 * schema's name.  But if a target schema name is given, it had better match.
 * We also have to check that the command doesn't say CREATE TEMP, since
 * that would likewise put the object into the wrong schema.
 */
export function setSchemaNameRV(cxt: CreateSchemaStmtContext, relation: RangeVar): void {
  if (relation.schemaname === null) {
    relation.schemaname = pstrdup(cxt.schemaname);
  } else if (strcmp(cxt.schemaname, relation.schemaname) !== 0) {
    throw ereport(21, $c, 4262, 'setSchemaNameRV')(errcode(84279428), errmsg("CREATE specifies a schema (%s) different from the one being created (%s)", relation.schemaname, cxt.schemaname), parser_errposition(cxt.pstate, relation.location));
  }
  if (relation.relpersistence === RELPERSISTENCE_TEMP) {
    // spell this error the same as in RangeVarAdjustRelationPersistence
    throw ereport(21, $c, 4272, 'setSchemaNameRV')(errcode(101056644), errmsg("cannot create temporary relation in non-temporary schema"), parser_errposition(cxt.pstate, relation.location));
  }
}

/**
 * transformCreateSchemaCreateTable
 *   Process one CreateStmt for transformCreateSchemaStmtElements.
 *
 * We remove any foreign-key clauses in the statement and convert them into
 * ALTER TABLE commands, which we append to *fk_elements.
 */
export function transformCreateSchemaCreateTable(pstate: ParseState, stmt: CreateStmt, fk_elements: Arr<List>): CreateStmt {
  let newstmt: CreateStmt = null;
  let newElts: List = null;
  let lc: ListCell = null;
  // Flat-copy the CreateStmt node, allowing us to replace its tableElts
  // list without damaging the input data structure.  Most sub-nodes will be
  // shared with the input, though.
  newstmt = makeNode(CreateStmt, T_CreateStmt);
  newstmt.$set(stmt);
  // Scan for foreign-key constraints
  for (let lc__state = { l: stmt.tableElts, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const element: Node = lc.ptr_value;
    let alterstmt: AlterTableStmt = null;
    let altercmd: AlterTableCmd = null;
    if (element.type === T_Constraint) {
      const constr: Constraint = element as any as Constraint;
      if (constr.contype !== CONSTR_FOREIGN) {
        // Other constraint types pass through unchanged
        newElts = lappend(newElts, constr);
        continue;
      }
      // Make it into an ALTER TABLE ADD CONSTRAINT command
      altercmd = makeNode(AlterTableCmd, T_AlterTableCmd);
      altercmd.subtype = AT_AddConstraint;
      altercmd.name = null;
      altercmd.def = copyObjectImpl(constr);
      alterstmt = makeNode(AlterTableStmt, T_AlterTableStmt);
      alterstmt.relation = copyObjectImpl(stmt.relation);
      alterstmt.cmds = list_make1_impl(T_List, list_make_ptr_cell(altercmd));
      alterstmt.objtype = OBJECT_TABLE;
      fk_elements[0] = lappend(fk_elements[0], alterstmt);
    } else if (element.type === T_ColumnDef) {
      const entry: ColumnDef = element as any as ColumnDef;
      let newentry: ColumnDef = null;
      let entryconstraints: List = null;
      let afterFK: boolean = false;
      // We must preprocess the list of column constraints to attach
      // attributes such as DEFERRED to the appropriate constraint node.
      // Do this on a copy.  (But execution of the CreateStmt will run
      // transformConstraintAttrs on the copy, so we are nonetheless
      // relying on transformConstraintAttrs to be idempotent.)
      entryconstraints = copyObjectImpl(entry.constraints);
      transformConstraintAttrs(pstate, entryconstraints);
      // Scan the column constraints ...
      {
        let colconstr: Constraint = null;
        let colconstr__outerloop: Constraint = intPtr(1);
        for (; colconstr__outerloop; colconstr__outerloop = null) {
          for (let colconstr__state = { l: entryconstraints, i: 0 } as ForEachState; colconstr__state.l !== null && colconstr__state.i < colconstr__state.l.length && (colconstr = ListCell.at(colconstr__state.l.elements, colconstr__state.i).ptr_value, true); colconstr__state.i++) {
            switch (colconstr.contype) {
              case CONSTR_FOREIGN:
                // colconstr is already a copy, OK to modify
                colconstr.fk_attrs = list_make1_impl(T_List, list_make_ptr_cell(makeString(entry.colname)));
                // Make it into an ALTER TABLE ADD CONSTRAINT command
                altercmd = makeNode(AlterTableCmd, T_AlterTableCmd);
                altercmd.subtype = AT_AddConstraint;
                altercmd.name = null;
                altercmd.def = colconstr as any as Node;
                alterstmt = makeNode(AlterTableStmt, T_AlterTableStmt);
                alterstmt.relation = copyObjectImpl(stmt.relation);
                alterstmt.cmds = list_make1_impl(T_List, list_make_ptr_cell(altercmd));
                alterstmt.objtype = OBJECT_TABLE;
                fk_elements[0] = lappend(fk_elements[0], alterstmt);
                // Remove the Constraint node from entryconstraints
                entryconstraints = colconstr__state.l = list_delete_nth_cell(entryconstraints, colconstr__state.i--);
                // Immediately-following attribute constraints should
                // be dropped, too.
                afterFK = true;
                break;
              // Column constraint lists separate a Constraint node
              // from its attributes (e.g. NOT ENFORCED); so a
              // column-level foreign key constraint may be
              // represented by multiple Constraint nodes.  After
              // transformConstraintAttrs, the foreign key
              // Constraint node contains all required information,
              // making it okay to put into *fk_elements as a
              // stand-alone Constraint.  But since we removed the
              // foreign key Constraint node from entryconstraints,
              // we must remove any dependent attribute nodes too,
              // else the later re-execution of
              // transformConstraintAttrs will misbehave.
              case CONSTR_ATTR_DEFERRABLE:
              case CONSTR_ATTR_NOT_DEFERRABLE:
              case CONSTR_ATTR_DEFERRED:
              case CONSTR_ATTR_IMMEDIATE:
              case CONSTR_ATTR_ENFORCED:
              case CONSTR_ATTR_NOT_ENFORCED:
                if (afterFK) {
                  entryconstraints = colconstr__state.l = list_delete_nth_cell(entryconstraints, colconstr__state.i--);
                }
                break;
              default:
                // Any following constraint attributes are unrelated
                afterFK = false;
                break;
            }
          }
        }
      }
      // Now make a modified ColumnDef to put into newElts
      newentry = makeNode(ColumnDef, T_ColumnDef);
      newentry.$set(entry);
      newentry.constraints = entryconstraints;
      newElts = lappend(newElts, newentry);
    } else {
      // Other node types pass through unchanged
      newElts = lappend(newElts, element);
    }
  }
  newstmt.tableElts = newElts;
  return newstmt;
}

/**
 * transformPartitionCmd
 *   Analyze the ATTACH/DETACH PARTITION command
 *
 * In case of the ATTACH PARTITION command, cxt->partbound is set to the
 * transformed value of cmd->bound.
 */
export function transformPartitionCmd(cxt: CreateStmtContext, cmd: PartitionCmd): void {
  const parentRel: RelationData = cxt.rel;
  switch (parentRel.rd_rel.relkind) {
    case RELKIND_PARTITIONED_TABLE:
      // transform the partition bound, if any
      if (cmd.bound !== null) {
        cxt.partbound = transformPartitionBound(cxt.pstate, parentRel, cmd.bound);
      }
      break;
    case RELKIND_PARTITIONED_INDEX:
      // A partitioned index cannot have a partition bound set.  ALTER
      // INDEX prevents that with its grammar, but not ALTER TABLE.
      if (cmd.bound !== null) {
        throw ereport(21, $c, 4462, 'transformPartitionCmd')(errcode(117833860), errmsg("\"%s\" is not a partitioned table", parentRel.rd_rel.relname.data));
      }
      break;
    case RELKIND_RELATION:
      // the table must be partitioned
      throw ereport(21, $c, 4469, 'transformPartitionCmd')(errcode(117833860), errmsg("table \"%s\" is not partitioned", parentRel.rd_rel.relname.data));
      break;
    case RELKIND_INDEX:
      // the index must be partitioned
      throw ereport(21, $c, 4476, 'transformPartitionCmd')(errcode(117833860), errmsg("index \"%s\" is not partitioned", parentRel.rd_rel.relname.data));
      break;
    default:
      // parser shouldn't let this case through
      throw elog(21, $c, 4483, 'transformPartitionCmd')("\"%s\" is not a partitioned table or index", parentRel.rd_rel.relname.data);
      break;
  }
}

/**
 * transformPartitionBound
 *
 * Transform a partition bound specification
 */
export function transformPartitionBound(pstate: ParseState, parent: RelationData, spec: PartitionBoundSpec): PartitionBoundSpec {
  let result_spec: PartitionBoundSpec = null;
  const key: PartitionKeyData = RelationGetPartitionKey(parent);
  const strategy: number = toInt8(get_partition_strategy(key));
  const partnatts: number = get_partition_natts(key);
  const partexprs: List = get_partition_exprs(key);
  // Avoid scribbling on input
  result_spec = copyObjectImpl(spec);
  if (spec.is_default) {
    // Hash partitioning does not support a default partition; there's no
    // use case for it (since the set of partitions to create is perfectly
    // defined), and if users do get into it accidentally, it's hard to
    // back out from it afterwards.
    if (strategy === PARTITION_STRATEGY_HASH) {
      throw ereport(21, $c, 4516, 'transformPartitionBound')(errcode(101056644), errmsg("a hash-partitioned table may not have a default partition"));
    }
    // In case of the default partition, parser had no way to identify the
    // partition strategy. Assign the parent's strategy to the default
    // partition bound spec.
    result_spec.strategy = strategy;
    return result_spec;
  }
  if (strategy === PARTITION_STRATEGY_HASH) {
    if (spec.strategy !== PARTITION_STRATEGY_HASH) {
      throw ereport(21, $c, 4533, 'transformPartitionBound')(errcode(101056644), errmsg("invalid bound specification for a hash partition"), parser_errposition(pstate, exprLocation(spec as any as Node)));
    }
    if (spec.modulus <= 0) {
      throw ereport(21, $c, 4539, 'transformPartitionBound')(errcode(101056644), errmsg("modulus for hash partition must be an integer value greater than zero"));
    }
    if (spec.remainder >= spec.modulus) {
      throw ereport(21, $c, 4546, 'transformPartitionBound')(errcode(101056644), errmsg("remainder for hash partition must be less than modulus"));
    }
  } else if (strategy === PARTITION_STRATEGY_LIST) {
    let cell: ListCell = null;
    let colname: Ptr = null;
    let coltype: Oid = 0;
    let coltypmod: number = 0;
    let partcollation: Oid = 0;
    if (spec.strategy !== PARTITION_STRATEGY_LIST) {
      throw ereport(21, $c, 4559, 'transformPartitionBound')(errcode(101056644), errmsg("invalid bound specification for a list partition"), parser_errposition(pstate, exprLocation(spec as any as Node)));
    }
    // Get the only column's name in case we need to output an error
    if (key.partattrs[0] !== 0) {
      colname = get_attname(parent.rd_id, key.partattrs[0], false);
    } else {
      colname = deparse_expression(list_nth_cell(partexprs, 0).ptr_value, deparse_context_for(parent.rd_rel.relname.data, parent.rd_id), false, false);
    }
    // Need its type data too
    coltype = get_partition_col_typid(key, 0);
    coltypmod = get_partition_col_typmod(key, 0);
    partcollation = get_partition_col_collation(key, 0);
    result_spec.listdatums = null;
    for (let cell__state = { l: spec.listdatums, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const expr: Node = cell.ptr_value;
      let value: Const = null;
      let cell2: ListCell = null;
      let duplicate: boolean = false;
      value = transformPartitionBoundValue(pstate, expr, colname, coltype, coltypmod, partcollation);
      // Don't add to the result if the value is a duplicate
      duplicate = false;
      for (let cell2__state = { l: result_spec.listdatums, i: 0 } as ForEachState; cell2__state.l !== null && cell2__state.i < cell2__state.l.length ? (cell2 = ListCell.at(cell2__state.l.elements, cell2__state.i), 1) : (cell2 = null, 0); cell2__state.i++) {
        const value2: Const = cell2.ptr_value;
        if (equal(value, value2)) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) {
        continue;
      }
      result_spec.listdatums = lappend(result_spec.listdatums, value);
    }
  } else if (strategy === PARTITION_STRATEGY_RANGE) {
    if (spec.strategy !== PARTITION_STRATEGY_RANGE) {
      throw ereport(21, $c, 4612, 'transformPartitionBound')(errcode(101056644), errmsg("invalid bound specification for a range partition"), parser_errposition(pstate, exprLocation(spec as any as Node)));
    }
    if (list_length(spec.lowerdatums) !== partnatts) {
      throw ereport(21, $c, 4618, 'transformPartitionBound')(errcode(101056644), errmsg("FROM must specify exactly one value per partitioning column"));
    }
    if (list_length(spec.upperdatums) !== partnatts) {
      throw ereport(21, $c, 4622, 'transformPartitionBound')(errcode(101056644), errmsg("TO must specify exactly one value per partitioning column"));
    }
    // Convert raw parse nodes into PartitionRangeDatum nodes and perform
    // any necessary validation.
    result_spec.lowerdatums = transformPartitionRangeBounds(pstate, spec.lowerdatums, parent);
    result_spec.upperdatums = transformPartitionRangeBounds(pstate, spec.upperdatums, parent);
  } else {
    throw elog(21, $c, 4638, 'transformPartitionBound')("unexpected partition strategy: %d", strategy);
  }
  return result_spec;
}

/**
 * transformPartitionRangeBounds
 *   This converts the expressions for range partition bounds from the raw
 *   grammar representation to PartitionRangeDatum structs
 */
export function transformPartitionRangeBounds(pstate: ParseState, blist: List, parent: RelationData): List {
  let result: List = null;
  const key: PartitionKeyData = RelationGetPartitionKey(parent);
  const partexprs: List = get_partition_exprs(key);
  let lc: ListCell = null;
  let i: number = 0;
  let j: number = 0;
  j = 0;
  for (let lc__state = { l: blist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Node = lc.ptr_value;
    let prd: PartitionRangeDatum = null;
    i = lc__state.i;
    // Infinite range bounds -- "minvalue" and "maxvalue" -- get passed in
    // as ColumnRefs.
    if (expr.type === T_ColumnRef) {
      const cref: ColumnRef = expr as any as ColumnRef;
      let cname_: Ptr = null;
      // There should be a single field named either "minvalue" or
      // "maxvalue".
      if (list_length(cref.fields) === 1 && list_nth_cell(cref.fields, 0).ptr_value.type === T_String) {
        cname_ = list_nth_cell(cref.fields, 0).ptr_value.sval;
      }
      if (cname_ === null) {
        // ColumnRef is not in the desired single-field-name form. For
        // consistency between all partition strategies, let the
        // expression transformation report any errors rather than
        // doing it ourselves.
      } else if (strcmp($("minvalue"), cname_) === 0) {
        prd = makeNode(PartitionRangeDatum, T_PartitionRangeDatum);
        prd.kind = 4294967295;
        prd.value = null;
      } else if (strcmp($("maxvalue"), cname_) === 0) {
        prd = makeNode(PartitionRangeDatum, T_PartitionRangeDatum);
        prd.kind = PARTITION_RANGE_DATUM_MAXVALUE;
        prd.value = null;
      }
    }
    if (prd === null) {
      let colname: Ptr = null;
      let coltype: Oid = 0;
      let coltypmod: number = 0;
      let partcollation: Oid = 0;
      let value: Const = null;
      // Get the column's name in case we need to output an error
      if (key.partattrs[i] !== 0) {
        colname = get_attname(parent.rd_id, key.partattrs[i], false);
      } else {
        colname = deparse_expression(list_nth(partexprs, j), deparse_context_for(parent.rd_rel.relname.data, parent.rd_id), false, false);
        ++j;
      }
      // Need its type data too
      coltype = get_partition_col_typid(key, i);
      coltypmod = get_partition_col_typmod(key, i);
      partcollation = get_partition_col_collation(key, i);
      value = transformPartitionBoundValue(pstate, expr, colname, coltype, coltypmod, partcollation);
      if (value.constisnull) {
        throw ereport(21, $c, 4738, 'transformPartitionRangeBounds')(errcode(117833860), errmsg("cannot specify NULL in range bound"));
      }
      prd = makeNode(PartitionRangeDatum, T_PartitionRangeDatum);
      prd.kind = PARTITION_RANGE_DATUM_VALUE;
      prd.value = value as any as Node;
    }
    prd.location = exprLocation(expr);
    result = lappend(result, prd);
  }
  // Once we see MINVALUE or MAXVALUE for one column, the remaining columns
  // must be the same.
  validateInfiniteBounds(pstate, result);
  return result;
}

/**
 * validateInfiniteBounds
 *
 * Check that a MAXVALUE or MINVALUE specification in a partition bound is
 * followed only by more of the same.
 */
export function validateInfiniteBounds(pstate: ParseState, blist: List): void {
  let lc: ListCell = null;
  let kind: PartitionRangeDatumKind = PARTITION_RANGE_DATUM_VALUE;
  for (let lc__state = { l: blist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const prd: PartitionRangeDatum = lc.ptr_value;
    if ((kind | 0) === (prd.kind | 0)) {
      continue;
    }
    switch (kind | 0) {
      case PARTITION_RANGE_DATUM_VALUE:
        kind = prd.kind;
        break;
      case PARTITION_RANGE_DATUM_MAXVALUE:
        throw ereport(21, $c, 4786, 'validateInfiniteBounds')(errcode(67141764), errmsg("every bound following MAXVALUE must also be MAXVALUE"), parser_errposition(pstate, exprLocation(prd as any as Node)));
        break;
      case PARTITION_RANGE_DATUM_MINVALUE:
        throw ereport(21, $c, 4793, 'validateInfiniteBounds')(errcode(67141764), errmsg("every bound following MINVALUE must also be MINVALUE"), parser_errposition(pstate, exprLocation(prd as any as Node)));
        break;
    }
  }
}

/** Transform one entry in a partition bound spec, producing a constant. */
export function transformPartitionBoundValue(pstate: ParseState, val: Node, colName: Ptr, colType: Oid, colTypmod: number, partCollation: Oid): Const {
  let value: Node = null;
  // Transform raw parsetree
  value = transformExpr(pstate, val, EXPR_KIND_PARTITION_BOUND);
  // transformExpr() should have already rejected column references,
  // subqueries, aggregates, window functions, and SRFs, based on the
  // EXPR_KIND_ of a partition bound expression.
  // Coerce to the correct type.  This might cause an explicit coercion step
  // to be added on top of the expression, which must be evaluated before
  // returning the result to the caller.
  value = coerce_to_target_type(pstate, value, exprType(value), colType, colTypmod, COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1);
  if (value === null) {
    throw ereport(21, $c, 4836, 'transformPartitionBoundValue')(errcode(67141764), errmsg("specified value cannot be cast to type %s for column \"%s\"", format_type_be(colType), colName), parser_errposition(pstate, exprLocation(val)));
  }
  // Evaluate the expression, if needed, assigning the partition key's data
  // type and collation to the resulting Const node.
  if (value.type !== T_Const) {
    assign_expr_collations(pstate, value);
    value = expression_planner(value as any as Expr) as any as Node;
    value = evaluate_expr(value as any as Expr, colType, colTypmod, partCollation) as any as Node;
    if (value.type !== T_Const) {
      throw elog(21, $c, 4853, 'transformPartitionBoundValue')("could not evaluate partition bound expression");
    }
  } else {
    // If the expression is already a Const, as is often the case, we can
    // skip the rather expensive steps above.  But we still have to insert
    // the right collation, since coerce_to_target_type doesn't handle
    // that.
    (value as any as Const).constcollid = partCollation;
  }
  // Attach original expression's parse location to the Const, so that
  // that's what will be reported for any later errors related to this
  // partition bound.
  (value as any as Const).location = exprLocation(val);
  return value as any as Const;
}
