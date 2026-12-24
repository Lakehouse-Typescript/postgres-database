// readfuncs.c
//   Reader functions for Postgres tree nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/nodes/readfuncs.c
//
// NOTES
//   Parse location fields are written out by outfuncs.c, but only for
//   debugging use.  When reading a location field, we normally discard
//   the stored value and set the location field to -1 (ie, "unknown").
//   This is because nodes coming from a stored rule should not be thought
//   to have a known location in the current query's text.
//
//   However, if restore_location_fields is true, we do restore location
//   fields from the string.  This is currently intended only for use by the
//   debug_write_read_parse_plan_trees test code, which doesn't want to cause
//   any change in the node contents.
import { bms_add_member } from './bitmapset.ts';
import { GetCustomScanMethods, GetExtensibleNodeMethods } from './extensible.ts';
import { debackslash, nodeRead, pg_strtok } from './read.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { T_ATAlterConstraint, T_A_ArrayExpr, T_A_Const, T_A_Expr, T_A_Indices, T_A_Indirection, T_A_Star, T_AccessPriv, T_Agg, T_Aggref, T_Alias, T_AlterCollationStmt, T_AlterDatabaseRefreshCollStmt, T_AlterDatabaseSetStmt, T_AlterDatabaseStmt, T_AlterDefaultPrivilegesStmt, T_AlterDomainStmt, T_AlterEnumStmt, T_AlterEventTrigStmt, T_AlterExtensionContentsStmt, T_AlterExtensionStmt, T_AlterFdwStmt, T_AlterForeignServerStmt, T_AlterFunctionStmt, T_AlterObjectDependsStmt, T_AlterObjectSchemaStmt, T_AlterOpFamilyStmt, T_AlterOperatorStmt, T_AlterOwnerStmt, T_AlterPolicyStmt, T_AlterPublicationStmt, T_AlterRoleSetStmt, T_AlterRoleStmt, T_AlterSeqStmt, T_AlterStatsStmt, T_AlterSubscriptionStmt, T_AlterSystemStmt, T_AlterTSConfigurationStmt, T_AlterTSDictionaryStmt, T_AlterTableCmd, T_AlterTableMoveAllStmt, T_AlterTableSpaceOptionsStmt, T_AlterTableStmt, T_AlterTypeStmt, T_AlterUserMappingStmt, T_AlternativeSubPlan, T_Append, T_AppendRelInfo, T_ArrayCoerceExpr, T_ArrayExpr, T_BitString, T_BitmapAnd, T_BitmapHeapScan, T_BitmapIndexScan, T_BitmapOr, T_BoolExpr, T_Boolean, T_BooleanTest, T_CTECycleClause, T_CTESearchClause, T_CallStmt, T_CaseExpr, T_CaseTestExpr, T_CaseWhen, T_CheckPointStmt, T_ClosePortalStmt, T_CoalesceExpr, T_CoerceToDomain, T_CoerceToDomainValue, T_CoerceViaIO, T_CollateClause, T_CollateExpr, T_ColumnDef, T_ColumnRef, T_CommentStmt, T_CommonTableExpr, T_CompositeTypeStmt, T_Const, T_Constraint, T_ConstraintsSetStmt, T_ConvertRowtypeExpr, T_CopyStmt, T_CreateAmStmt, T_CreateCastStmt, T_CreateConversionStmt, T_CreateDomainStmt, T_CreateEnumStmt, T_CreateEventTrigStmt, T_CreateExtensionStmt, T_CreateFdwStmt, T_CreateForeignServerStmt, T_CreateForeignTableStmt, T_CreateFunctionStmt, T_CreateOpClassItem, T_CreateOpClassStmt, T_CreateOpFamilyStmt, T_CreatePLangStmt, T_CreatePolicyStmt, T_CreatePublicationStmt, T_CreateRangeStmt, T_CreateRoleStmt, T_CreateSchemaStmt, T_CreateSeqStmt, T_CreateStatsStmt, T_CreateStmt, T_CreateSubscriptionStmt, T_CreateTableAsStmt, T_CreateTableSpaceStmt, T_CreateTransformStmt, T_CreateTrigStmt, T_CreateUserMappingStmt, T_CreatedbStmt, T_CteScan, T_CurrentOfExpr, T_CustomScan, T_DeallocateStmt, T_DeclareCursorStmt, T_DefElem, T_DefineStmt, T_DeleteStmt, T_DiscardStmt, T_DistinctExpr, T_DoStmt, T_DropOwnedStmt, T_DropRoleStmt, T_DropStmt, T_DropSubscriptionStmt, T_DropTableSpaceStmt, T_DropUserMappingStmt, T_DropdbStmt, T_ElidedNode, T_ExecuteStmt, T_ExplainStmt, T_ExtensibleNode, T_FetchStmt, T_FieldSelect, T_FieldStore, T_Float, T_ForeignScan, T_FromExpr, T_FuncCall, T_FuncExpr, T_FunctionParameter, T_FunctionScan, T_Gather, T_GatherMerge, T_GrantRoleStmt, T_GrantStmt, T_Group, T_GroupByOrdering, T_GroupingFunc, T_GroupingSet, T_Hash, T_HashJoin, T_ImportForeignSchemaStmt, T_IncrementalSort, T_IndexElem, T_IndexOnlyScan, T_IndexScan, T_IndexStmt, T_InferClause, T_InferenceElem, T_InsertStmt, T_Integer, T_IntoClause, T_JoinExpr, T_JsonAggConstructor, T_JsonArgument, T_JsonArrayAgg, T_JsonArrayConstructor, T_JsonArrayQueryConstructor, T_JsonBehavior, T_JsonConstructorExpr, T_JsonExpr, T_JsonFormat, T_JsonFuncExpr, T_JsonIsPredicate, T_JsonKeyValue, T_JsonObjectAgg, T_JsonObjectConstructor, T_JsonOutput, T_JsonParseExpr, T_JsonReturning, T_JsonScalarExpr, T_JsonSerializeExpr, T_JsonTable, T_JsonTableColumn, T_JsonTablePath, T_JsonTablePathScan, T_JsonTablePathSpec, T_JsonTableSiblingJoin, T_JsonValueExpr, T_Limit, T_ListenStmt, T_LoadStmt, T_LockRows, T_LockStmt, T_LockingClause, T_Material, T_Memoize, T_MergeAction, T_MergeAppend, T_MergeJoin, T_MergeStmt, T_MergeSupportFunc, T_MergeWhenClause, T_MinMaxExpr, T_ModifyTable, T_MultiAssignRef, T_NamedArgExpr, T_NamedTuplestoreScan, T_NestLoop, T_NestLoopParam, T_NextValueExpr, T_NotifyStmt, T_NullIfExpr, T_NullTest, T_ObjectWithArgs, T_OnConflictClause, T_OnConflictExpr, T_OpExpr, T_PLAssignStmt, T_Param, T_ParamRef, T_PartitionBoundSpec, T_PartitionCmd, T_PartitionElem, T_PartitionPruneInfo, T_PartitionPruneStepCombine, T_PartitionPruneStepOp, T_PartitionRangeDatum, T_PartitionSpec, T_PartitionedRelPruneInfo, T_PlaceHolderVar, T_PlanInvalItem, T_PlanRowMark, T_PlannedStmt, T_PrepareStmt, T_ProjectSet, T_PublicationAllObjSpec, T_PublicationObjSpec, T_PublicationTable, T_Query, T_RTEPermissionInfo, T_RangeFunction, T_RangeSubselect, T_RangeTableFunc, T_RangeTableFuncCol, T_RangeTableSample, T_RangeTblEntry, T_RangeTblFunction, T_RangeTblRef, T_RangeVar, T_RawStmt, T_ReassignOwnedStmt, T_RecursiveUnion, T_RefreshMatViewStmt, T_ReindexStmt, T_RelabelType, T_RenameStmt, T_RepackStmt, T_ReplicaIdentityStmt, T_ResTarget, T_Result, T_ReturnStmt, T_ReturningClause, T_ReturningExpr, T_ReturningOption, T_RoleSpec, T_RowCompareExpr, T_RowExpr, T_RowMarkClause, T_RuleStmt, T_SQLValueFunction, T_SampleScan, T_ScalarArrayOpExpr, T_SecLabelStmt, T_SelectStmt, T_SeqScan, T_SetOp, T_SetOperationStmt, T_SetToDefault, T_Sort, T_SortBy, T_SortGroupClause, T_StatsElem, T_String, T_SubLink, T_SubPlan, T_SubPlanRTInfo, T_SubqueryScan, T_SubscriptingRef, T_TableFunc, T_TableFuncScan, T_TableLikeClause, T_TableSampleClause, T_TargetEntry, T_TidRangeScan, T_TidScan, T_TransactionStmt, T_TriggerTransition, T_TruncateStmt, T_TypeCast, T_TypeName, T_Unique, T_UnlistenStmt, T_UpdateStmt, T_VacuumRelation, T_VacuumStmt, T_ValuesScan, T_Var, T_VariableSetStmt, T_VariableShowStmt, T_ViewStmt, T_WaitStmt, T_WindowAgg, T_WindowClause, T_WindowDef, T_WindowFunc, T_WindowFuncRunCondition, T_WithCheckOption, T_WithClause, T_WorkTableScan, T_XmlExpr, T_XmlSerialize } from '../../include/nodes/nodes.ts';
import { newNode } from '../../include/nodes/nodes.inline.ts';
import { AEXPR_BETWEEN, AEXPR_BETWEEN_SYM, AEXPR_DISTINCT, AEXPR_ILIKE, AEXPR_IN, AEXPR_LIKE, AEXPR_NOT_BETWEEN, AEXPR_NOT_BETWEEN_SYM, AEXPR_NOT_DISTINCT, AEXPR_NULLIF, AEXPR_OP, AEXPR_OP_ALL, AEXPR_OP_ANY, AEXPR_SIMILAR, ATAlterConstraint, A_ArrayExpr, A_Const, A_Expr, A_Indices, A_Indirection, A_Star, AccessPriv, AlterCollationStmt, AlterDatabaseRefreshCollStmt, AlterDatabaseSetStmt, AlterDatabaseStmt, AlterDefaultPrivilegesStmt, AlterDomainStmt, AlterEnumStmt, AlterEventTrigStmt, AlterExtensionContentsStmt, AlterExtensionStmt, AlterFdwStmt, AlterForeignServerStmt, AlterFunctionStmt, AlterObjectDependsStmt, AlterObjectSchemaStmt, AlterOpFamilyStmt, AlterOperatorStmt, AlterOwnerStmt, AlterPolicyStmt, AlterPublicationStmt, AlterRoleSetStmt, AlterRoleStmt, AlterSeqStmt, AlterStatsStmt, AlterSubscriptionStmt, AlterSystemStmt, AlterTSConfigurationStmt, AlterTSDictionaryStmt, AlterTableCmd, AlterTableMoveAllStmt, AlterTableSpaceOptionsStmt, AlterTableStmt, AlterTypeStmt, AlterUserMappingStmt, CTECycleClause, CTESearchClause, CallStmt, CheckPointStmt, ClosePortalStmt, CollateClause, ColumnDef, ColumnRef, CommentStmt, CommonTableExpr, CompositeTypeStmt, Constraint, ConstraintsSetStmt, CopyStmt, CreateAmStmt, CreateCastStmt, CreateConversionStmt, CreateDomainStmt, CreateEnumStmt, CreateEventTrigStmt, CreateExtensionStmt, CreateFdwStmt, CreateForeignServerStmt, CreateForeignTableStmt, CreateFunctionStmt, CreateOpClassItem, CreateOpClassStmt, CreateOpFamilyStmt, CreatePLangStmt, CreatePolicyStmt, CreatePublicationStmt, CreateRangeStmt, CreateRoleStmt, CreateSchemaStmt, CreateSeqStmt, CreateStatsStmt, CreateStmt, CreateSubscriptionStmt, CreateTableAsStmt, CreateTableSpaceStmt, CreateTransformStmt, CreateTrigStmt, CreateUserMappingStmt, CreatedbStmt, DeallocateStmt, DeclareCursorStmt, DefElem, DefineStmt, DeleteStmt, DiscardStmt, DoStmt, DropOwnedStmt, DropRoleStmt, DropStmt, DropSubscriptionStmt, DropTableSpaceStmt, DropUserMappingStmt, DropdbStmt, ExecuteStmt, ExplainStmt, FetchStmt, FuncCall, FunctionParameter, GrantRoleStmt, GrantStmt, GroupingSet, ImportForeignSchemaStmt, IndexElem, IndexStmt, InferClause, InsertStmt, JsonAggConstructor, JsonArgument, JsonArrayAgg, JsonArrayConstructor, JsonArrayQueryConstructor, JsonFuncExpr, JsonKeyValue, JsonObjectAgg, JsonObjectConstructor, JsonOutput, JsonParseExpr, JsonScalarExpr, JsonSerializeExpr, JsonTable, JsonTableColumn, JsonTablePathSpec, ListenStmt, LoadStmt, LockStmt, LockingClause, MergeStmt, MergeWhenClause, MultiAssignRef, NotifyStmt, ObjectWithArgs, OnConflictClause, PLAssignStmt, ParamRef, PartitionBoundSpec, PartitionCmd, PartitionElem, PartitionRangeDatum, PartitionSpec, PrepareStmt, PublicationAllObjSpec, PublicationObjSpec, PublicationTable, Query, RTEPermissionInfo, RTE_CTE, RTE_FUNCTION, RTE_GROUP, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES, RangeFunction, RangeSubselect, RangeTableFunc, RangeTableFuncCol, RangeTableSample, RangeTblEntry, RangeTblFunction, RawStmt, ReassignOwnedStmt, RefreshMatViewStmt, ReindexStmt, RenameStmt, RepackStmt, ReplicaIdentityStmt, ResTarget, ReturnStmt, ReturningClause, ReturningOption, RoleSpec, RowMarkClause, RuleStmt, SecLabelStmt, SelectStmt, SetOperationStmt, SortBy, SortGroupClause, StatsElem, TableLikeClause, TableSampleClause, TransactionStmt, TriggerTransition, TruncateStmt, TypeCast, TypeName, UnlistenStmt, UpdateStmt, VacuumRelation, VacuumStmt, VariableSetStmt, VariableShowStmt, ViewStmt, WaitStmt, WindowClause, WindowDef, WithCheckOption, WithClause, XmlSerialize } from '../../include/nodes/parsenodes.ts';
import { AppendRelInfo, GroupByOrdering, PlaceHolderVar } from '../../include/nodes/pathnodes.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { Agg, Append, BitmapAnd, BitmapHeapScan, BitmapIndexScan, BitmapOr, CteScan, CustomScan, ElidedNode, ForeignScan, FunctionScan, Gather, GatherMerge, Group, Hash, HashJoin, IncrementalSort, IndexOnlyScan, IndexScan, Limit, LockRows, Material, Memoize, MergeAppend, MergeJoin, ModifyTable, NamedTuplestoreScan, NestLoop, NestLoopParam, PartitionPruneInfo, PartitionPruneStepCombine, PartitionPruneStepOp, PartitionedRelPruneInfo, PlanInvalItem, PlanRowMark, PlannedStmt, ProjectSet, RecursiveUnion, Result, SampleScan, SeqScan, SetOp, Sort, SubPlanRTInfo, SubqueryScan, TableFuncScan, TidRangeScan, TidScan, Unique, ValuesScan, WindowAgg, WorkTableScan } from '../../include/nodes/plannodes.ts';
import { AND_EXPR, Aggref, Alias, AlternativeSubPlan, ArrayCoerceExpr, ArrayExpr, BoolExpr, BooleanTest, CaseExpr, CaseTestExpr, CaseWhen, CoalesceExpr, CoerceToDomain, CoerceToDomainValue, CoerceViaIO, CollateExpr, Const, ConvertRowtypeExpr, CurrentOfExpr, FieldSelect, FieldStore, FromExpr, FuncExpr, GroupingFunc, InferenceElem, IntoClause, JoinExpr, JsonBehavior, JsonConstructorExpr, JsonExpr, JsonFormat, JsonIsPredicate, JsonReturning, JsonTablePath, JsonTablePathScan, JsonTableSiblingJoin, JsonValueExpr, MergeAction, MergeSupportFunc, MinMaxExpr, NOT_EXPR, NamedArgExpr, NextValueExpr, NullTest, OR_EXPR, OnConflictExpr, OpExpr, Param, RangeTblRef, RangeVar, RelabelType, ReturningExpr, RowCompareExpr, RowExpr, SQLValueFunction, ScalarArrayOpExpr, SetToDefault, SubLink, SubPlan, SubscriptingRef, TableFunc, TargetEntry, Var, WindowFunc, WindowFuncRunCondition, XmlExpr } from '../../include/nodes/primnodes.ts';
import { BitString, Boolean, Float, Integer, String } from '../../include/nodes/value.ts';
import { $, Arr, Datum, Ptr, bytesOf, copyAs, makeNode, memcmp, newArray, numbers, samePtr, toInt16, toInt8 } from '../../runtime/c.ts';
import { getDatum8 } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { atof, atoi, atol, strncmp, strtol, strtoll, strtoul, strtoull } from '../../runtime/libc.ts';
import { palloc } from '../../runtime/memory.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { CustomScanMethods, ExtensibleNode, ExtensibleNodeMethods } from '../../include/nodes/extensible.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ValUnion } from '../../include/nodes/parsenodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'readfuncs.c';

export function _readAlias(): Alias {
  const local_node: Alias = makeNode(Alias, T_Alias);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aliasname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.colnames = nodeRead(null, 0);
  return local_node;
}

export function _readRangeVar(): RangeVar {
  const local_node: RangeVar = makeNode(RangeVar, T_RangeVar);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.catalogname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.schemaname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.relname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inh = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.relpersistence = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  local_node.alias = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readTableFunc(): TableFunc {
  const local_node: TableFunc = makeNode(TableFunc, T_TableFunc);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.functype = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.ns_uris = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.ns_names = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.docexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rowexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.colnames = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.coltypes = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.coltypmods = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.colcollations = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.colexprs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.coldefexprs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.colvalexprs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.passingvalexprs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.notnulls = _readBitmapset();
  token = pg_strtok(length);
  local_node.plan = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ordinalitycol = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readIntoClause(): IntoClause {
  const local_node: IntoClause = makeNode(IntoClause, T_IntoClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.rel = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.colNames = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.accessMethod = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.onCommit = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.tableSpaceName = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.viewQuery = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.skipData = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readVar(): Var {
  const local_node: Var = makeNode(Var, T_Var);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.varno = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.varattno = toInt16(atoi(token));
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.vartype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.vartypmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.varcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.varnullingrels = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.varlevelsup = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.varreturningtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.varnosyn = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.varattnosyn = toInt16(atoi(token));
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readParam(): Param {
  const local_node: Param = makeNode(Param, T_Param);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.paramkind = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.paramid = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.paramtype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.paramtypmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.paramcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readAggref(): Aggref {
  const local_node: Aggref = makeNode(Aggref, T_Aggref);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggfnoid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggtype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inputcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggtranstype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.aggargtypes = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.aggdirectargs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.aggorder = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.aggdistinct = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.aggfilter = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggstar = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggvariadic = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggkind = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggpresorted = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.agglevelsup = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggsplit = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggno = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggtransno = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readGroupingFunc(): GroupingFunc {
  const local_node: GroupingFunc = makeNode(GroupingFunc, T_GroupingFunc);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.refs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.cols = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.agglevelsup = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readWindowFunc(): WindowFunc {
  const local_node: WindowFunc = makeNode(WindowFunc, T_WindowFunc);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.winfnoid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.wintype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.wincollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inputcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.aggfilter = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.runCondition = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.winref = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.winstar = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.winagg = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ignore_nulls = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readWindowFuncRunCondition(): WindowFuncRunCondition {
  const local_node: WindowFuncRunCondition = makeNode(WindowFuncRunCondition, T_WindowFuncRunCondition);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opno = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inputcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.wfunc_left = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  return local_node;
}

export function _readMergeSupportFunc(): MergeSupportFunc {
  const local_node: MergeSupportFunc = makeNode(MergeSupportFunc, T_MergeSupportFunc);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.msftype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.msfcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readSubscriptingRef(): SubscriptingRef {
  const local_node: SubscriptingRef = makeNode(SubscriptingRef, T_SubscriptingRef);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.refcontainertype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.refelemtype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.refrestype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.reftypmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.refcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.refupperindexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.reflowerindexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.refexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.refassgnexpr = nodeRead(null, 0);
  return local_node;
}

export function _readFuncExpr(): FuncExpr {
  const local_node: FuncExpr = makeNode(FuncExpr, T_FuncExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.funcid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.funcresulttype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.funcretset = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.funcvariadic = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.funcformat = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.funccollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inputcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readNamedArgExpr(): NamedArgExpr {
  const local_node: NamedArgExpr = makeNode(NamedArgExpr, T_NamedArgExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.argnumber = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readOpExpr(): OpExpr {
  const local_node: OpExpr = makeNode(OpExpr, T_OpExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opno = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opfuncid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opresulttype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opretset = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inputcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readDistinctExpr(): OpExpr {
  const local_node: OpExpr = makeNode(OpExpr, T_DistinctExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opno = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opfuncid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opresulttype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opretset = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inputcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readNullIfExpr(): OpExpr {
  const local_node: OpExpr = makeNode(OpExpr, T_NullIfExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opno = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opfuncid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opresulttype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opretset = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inputcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readScalarArrayOpExpr(): ScalarArrayOpExpr {
  const local_node: ScalarArrayOpExpr = makeNode(ScalarArrayOpExpr, T_ScalarArrayOpExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opno = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opfuncid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hashfuncid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.negfuncid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.useOr = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inputcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readSubLink(): SubLink {
  const local_node: SubLink = makeNode(SubLink, T_SubLink);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.subLinkType = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.subLinkId = atoi(token);
  token = pg_strtok(length);
  local_node.testexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.operName = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.subselect = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readSubPlan(): SubPlan {
  const local_node: SubPlan = makeNode(SubPlan, T_SubPlan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.subLinkType = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.testexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.paramIds = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_id = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.firstColType = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.firstColTypmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.firstColCollation = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isInitPlan = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.useHashTable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.unknownEqFalse = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.setParam = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.parParam = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.per_call_cost = atof(token);
  return local_node;
}

export function _readAlternativeSubPlan(): AlternativeSubPlan {
  const local_node: AlternativeSubPlan = makeNode(AlternativeSubPlan, T_AlternativeSubPlan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.subplans = nodeRead(null, 0);
  return local_node;
}

export function _readFieldSelect(): FieldSelect {
  const local_node: FieldSelect = makeNode(FieldSelect, T_FieldSelect);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.fieldnum = toInt16(atoi(token));
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resulttype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resulttypmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resultcollid = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readFieldStore(): FieldStore {
  const local_node: FieldStore = makeNode(FieldStore, T_FieldStore);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.newvals = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.fieldnums = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resulttype = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readRelabelType(): RelabelType {
  const local_node: RelabelType = makeNode(RelabelType, T_RelabelType);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resulttype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resulttypmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resultcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.relabelformat = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCoerceViaIO(): CoerceViaIO {
  const local_node: CoerceViaIO = makeNode(CoerceViaIO, T_CoerceViaIO);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resulttype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resultcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.coerceformat = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readArrayCoerceExpr(): ArrayCoerceExpr {
  const local_node: ArrayCoerceExpr = makeNode(ArrayCoerceExpr, T_ArrayCoerceExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.elemexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resulttype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resulttypmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resultcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.coerceformat = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readConvertRowtypeExpr(): ConvertRowtypeExpr {
  const local_node: ConvertRowtypeExpr = makeNode(ConvertRowtypeExpr, T_ConvertRowtypeExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resulttype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.convertformat = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCollateExpr(): CollateExpr {
  const local_node: CollateExpr = makeNode(CollateExpr, T_CollateExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.collOid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCaseExpr(): CaseExpr {
  const local_node: CaseExpr = makeNode(CaseExpr, T_CaseExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.casetype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.casecollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.defresult = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCaseWhen(): CaseWhen {
  const local_node: CaseWhen = makeNode(CaseWhen, T_CaseWhen);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.result = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCaseTestExpr(): CaseTestExpr {
  const local_node: CaseTestExpr = makeNode(CaseTestExpr, T_CaseTestExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typeId = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typeMod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.collation = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readArrayExpr(): ArrayExpr {
  const local_node: ArrayExpr = makeNode(ArrayExpr, T_ArrayExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.array_typeid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.array_collid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.element_typeid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.elements = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.multidims = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.list_start = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.list_end = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readRowExpr(): RowExpr {
  const local_node: RowExpr = makeNode(RowExpr, T_RowExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.row_typeid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.row_format = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.colnames = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readRowCompareExpr(): RowCompareExpr {
  const local_node: RowCompareExpr = makeNode(RowCompareExpr, T_RowCompareExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cmptype = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.opnos = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.opfamilies = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.inputcollids = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.largs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rargs = nodeRead(null, 0);
  return local_node;
}

export function _readCoalesceExpr(): CoalesceExpr {
  const local_node: CoalesceExpr = makeNode(CoalesceExpr, T_CoalesceExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.coalescetype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.coalescecollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readMinMaxExpr(): MinMaxExpr {
  const local_node: MinMaxExpr = makeNode(MinMaxExpr, T_MinMaxExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.minmaxtype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.minmaxcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inputcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.op = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readSQLValueFunction(): SQLValueFunction {
  const local_node: SQLValueFunction = makeNode(SQLValueFunction, T_SQLValueFunction);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.op = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.type_ = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readXmlExpr(): XmlExpr {
  const local_node: XmlExpr = makeNode(XmlExpr, T_XmlExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.op = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.named_args = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.arg_names = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.xmloption = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indent = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.type_ = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonFormat(): JsonFormat {
  const local_node: JsonFormat = makeNode(JsonFormat, T_JsonFormat);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.format_type = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.encoding = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonReturning(): JsonReturning {
  const local_node: JsonReturning = makeNode(JsonReturning, T_JsonReturning);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.format = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typmod = atoi(token);
  return local_node;
}

export function _readJsonValueExpr(): JsonValueExpr {
  const local_node: JsonValueExpr = makeNode(JsonValueExpr, T_JsonValueExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.raw_expr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.formatted_expr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.format = nodeRead(null, 0);
  return local_node;
}

export function _readJsonConstructorExpr(): JsonConstructorExpr {
  const local_node: JsonConstructorExpr = makeNode(JsonConstructorExpr, T_JsonConstructorExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.type_ = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.func = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.coercion = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.returning = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.orig_query = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.format = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.absent_on_null = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.unique = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonIsPredicate(): JsonIsPredicate {
  const local_node: JsonIsPredicate = makeNode(JsonIsPredicate, T_JsonIsPredicate);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.format = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.item_type = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.unique_keys = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.exprBaseType = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonBehavior(): JsonBehavior {
  const local_node: JsonBehavior = makeNode(JsonBehavior, T_JsonBehavior);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.btype = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.coerce = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonExpr(): JsonExpr {
  const local_node: JsonExpr = makeNode(JsonExpr, T_JsonExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.op = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.column_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.formatted_expr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.format = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.path_spec = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.returning = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.passing_names = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.passing_values = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.on_empty = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.on_error = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.use_io_coercion = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.use_json_coercion = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.wrapper = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.omit_quotes = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.collation = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonTablePath(): JsonTablePath {
  const local_node: JsonTablePath = makeNode(JsonTablePath, T_JsonTablePath);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.value = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  return local_node;
}

export function _readJsonTablePathScan(): JsonTablePathScan {
  const local_node: JsonTablePathScan = makeNode(JsonTablePathScan, T_JsonTablePathScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.path = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.errorOnError = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.child = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.colMin = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.colMax = atoi(token);
  return local_node;
}

export function _readJsonTableSiblingJoin(): JsonTableSiblingJoin {
  const local_node: JsonTableSiblingJoin = makeNode(JsonTableSiblingJoin, T_JsonTableSiblingJoin);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.lplan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rplan = nodeRead(null, 0);
  return local_node;
}

export function _readNullTest(): NullTest {
  const local_node: NullTest = makeNode(NullTest, T_NullTest);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nulltesttype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.argisrow = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readBooleanTest(): BooleanTest {
  const local_node: BooleanTest = makeNode(BooleanTest, T_BooleanTest);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.booltesttype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readMergeAction(): MergeAction {
  const local_node: MergeAction = makeNode(MergeAction, T_MergeAction);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.matchKind = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.commandType = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.override = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.targetList = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.updateColnos = nodeRead(null, 0);
  return local_node;
}

export function _readCoerceToDomain(): CoerceToDomain {
  const local_node: CoerceToDomain = makeNode(CoerceToDomain, T_CoerceToDomain);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resulttype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resulttypmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resultcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.coercionformat = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCoerceToDomainValue(): CoerceToDomainValue {
  const local_node: CoerceToDomainValue = makeNode(CoerceToDomainValue, T_CoerceToDomainValue);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typeId = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typeMod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.collation = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readSetToDefault(): SetToDefault {
  const local_node: SetToDefault = makeNode(SetToDefault, T_SetToDefault);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typeId = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typeMod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.collation = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCurrentOfExpr(): CurrentOfExpr {
  const local_node: CurrentOfExpr = makeNode(CurrentOfExpr, T_CurrentOfExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cvarno = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cursor_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cursor_param = atoi(token);
  return local_node;
}

export function _readNextValueExpr(): NextValueExpr {
  const local_node: NextValueExpr = makeNode(NextValueExpr, T_NextValueExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.seqid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typeId = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readInferenceElem(): InferenceElem {
  const local_node: InferenceElem = makeNode(InferenceElem, T_InferenceElem);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.infercollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inferopclass = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readReturningExpr(): ReturningExpr {
  const local_node: ReturningExpr = makeNode(ReturningExpr, T_ReturningExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.retlevelsup = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.retold = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.retexpr = nodeRead(null, 0);
  return local_node;
}

export function _readTargetEntry(): TargetEntry {
  const local_node: TargetEntry = makeNode(TargetEntry, T_TargetEntry);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resno = toInt16(atoi(token));
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ressortgroupref = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resorigtbl = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resorigcol = toInt16(atoi(token));
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resjunk = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readRangeTblRef(): RangeTblRef {
  const local_node: RangeTblRef = makeNode(RangeTblRef, T_RangeTblRef);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rtindex = atoi(token);
  return local_node;
}

export function _readJoinExpr(): JoinExpr {
  const local_node: JoinExpr = makeNode(JoinExpr, T_JoinExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.jointype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isNatural = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.larg = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rarg = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.usingClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.join_using_alias = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.quals = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.alias = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rtindex = atoi(token);
  return local_node;
}

export function _readFromExpr(): FromExpr {
  const local_node: FromExpr = makeNode(FromExpr, T_FromExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.fromlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.quals = nodeRead(null, 0);
  return local_node;
}

export function _readOnConflictExpr(): OnConflictExpr {
  const local_node: OnConflictExpr = makeNode(OnConflictExpr, T_OnConflictExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.action = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.arbiterElems = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.arbiterWhere = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.constraint = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.lockStrength = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.onConflictSet = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.onConflictWhere = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.exclRelIndex = atoi(token);
  token = pg_strtok(length);
  local_node.exclRelTlist = nodeRead(null, 0);
  return local_node;
}

export function _readQuery(): Query {
  const local_node: Query = makeNode(Query, T_Query);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.commandType = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.querySource = atoi(token) >>> 0;
  local_node.queryId = 0n;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.canSetTag = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.utilityStmt = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resultRelation = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasAggs = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasWindowFuncs = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasTargetSRFs = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasSubLinks = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasDistinctOn = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasRecursive = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasModifyingCTE = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasForUpdate = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasRowSecurity = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasGroupRTE = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isReturn = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.cteList = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rtable = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rteperminfos = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.jointree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.mergeActionList = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.mergeTargetRelation = atoi(token);
  token = pg_strtok(length);
  local_node.mergeJoinCondition = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.targetList = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.override = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.onConflict = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.returningOldAlias = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.returningNewAlias = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.returningList = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.groupClause = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.groupDistinct = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.groupingSets = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.havingQual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.windowClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.distinctClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.sortClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.limitOffset = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.limitCount = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.limitOption = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.rowMarks = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.setOperations = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.constraintDeps = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.withCheckOptions = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.stmt_location = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.stmt_len = -1;
  return local_node;
}

export function _readTypeName(): TypeName {
  const local_node: TypeName = makeNode(TypeName, T_TypeName);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.names = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typeOid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.setof = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.pct_type = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.typmods = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.typemod = atoi(token);
  token = pg_strtok(length);
  local_node.arrayBounds = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readColumnRef(): ColumnRef {
  const local_node: ColumnRef = makeNode(ColumnRef, T_ColumnRef);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.fields = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readParamRef(): ParamRef {
  const local_node: ParamRef = makeNode(ParamRef, T_ParamRef);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.number = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readTypeCast(): TypeCast {
  const local_node: TypeCast = makeNode(TypeCast, T_TypeCast);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCollateClause(): CollateClause {
  const local_node: CollateClause = makeNode(CollateClause, T_CollateClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.collname = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readRoleSpec(): RoleSpec {
  const local_node: RoleSpec = makeNode(RoleSpec, T_RoleSpec);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.roletype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rolename = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readFuncCall(): FuncCall {
  const local_node: FuncCall = makeNode(FuncCall, T_FuncCall);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.funcname = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.agg_order = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.agg_filter = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.over = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ignore_nulls = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.agg_within_group = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.agg_star = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.agg_distinct = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.func_variadic = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.funcformat = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readA_Star(): A_Star {
  const local_node: A_Star = makeNode(A_Star, T_A_Star);
  return local_node;
}

export function _readA_Indices(): A_Indices {
  const local_node: A_Indices = makeNode(A_Indices, T_A_Indices);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_slice = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.lidx = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.uidx = nodeRead(null, 0);
  return local_node;
}

export function _readA_Indirection(): A_Indirection {
  const local_node: A_Indirection = makeNode(A_Indirection, T_A_Indirection);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.indirection = nodeRead(null, 0);
  return local_node;
}

export function _readA_ArrayExpr(): A_ArrayExpr {
  const local_node: A_ArrayExpr = makeNode(A_ArrayExpr, T_A_ArrayExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.elements = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.list_start = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.list_end = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readResTarget(): ResTarget {
  const local_node: ResTarget = makeNode(ResTarget, T_ResTarget);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.indirection = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.val = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readMultiAssignRef(): MultiAssignRef {
  const local_node: MultiAssignRef = makeNode(MultiAssignRef, T_MultiAssignRef);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.source = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.colno = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ncolumns = atoi(token);
  return local_node;
}

export function _readSortBy(): SortBy {
  const local_node: SortBy = makeNode(SortBy, T_SortBy);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.node = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.sortby_dir = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.sortby_nulls = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.useOp = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readWindowDef(): WindowDef {
  const local_node: WindowDef = makeNode(WindowDef, T_WindowDef);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.refname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.partitionClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.orderClause = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.frameOptions = atoi(token);
  token = pg_strtok(length);
  local_node.startOffset = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.endOffset = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readRangeSubselect(): RangeSubselect {
  const local_node: RangeSubselect = makeNode(RangeSubselect, T_RangeSubselect);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.lateral = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.subquery = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.alias = nodeRead(null, 0);
  return local_node;
}

export function _readRangeFunction(): RangeFunction {
  const local_node: RangeFunction = makeNode(RangeFunction, T_RangeFunction);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.lateral = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ordinality = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_rowsfrom = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.functions = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.alias = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.coldeflist = nodeRead(null, 0);
  return local_node;
}

export function _readRangeTableFunc(): RangeTableFunc {
  const local_node: RangeTableFunc = makeNode(RangeTableFunc, T_RangeTableFunc);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.lateral = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.docexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rowexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.namespaces = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.columns = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.alias = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readRangeTableFuncCol(): RangeTableFuncCol {
  const local_node: RangeTableFuncCol = makeNode(RangeTableFuncCol, T_RangeTableFuncCol);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.colname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.for_ordinality = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_not_null = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.colexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.coldefexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readRangeTableSample(): RangeTableSample {
  const local_node: RangeTableSample = makeNode(RangeTableSample, T_RangeTableSample);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.method = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.repeatable = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readColumnDef(): ColumnDef {
  const local_node: ColumnDef = makeNode(ColumnDef, T_ColumnDef);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.colname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.compression = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inhcount = toInt16(atoi(token));
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_local = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_not_null = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_from_type = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.storage = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.storage_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.raw_default = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.cooked_default = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.identity = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  local_node.identitySequence = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.generated = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  local_node.collClause = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.collOid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.constraints = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.fdwoptions = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readTableLikeClause(): TableLikeClause {
  const local_node: TableLikeClause = makeNode(TableLikeClause, T_TableLikeClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.options = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.relationOid = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readIndexElem(): IndexElem {
  const local_node: IndexElem = makeNode(IndexElem, T_IndexElem);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indexcolname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.collation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.opclass = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.opclassopts = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ordering = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nulls_ordering = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readDefElem(): DefElem {
  const local_node: DefElem = makeNode(DefElem, T_DefElem);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.defnamespace = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.defname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.defaction = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readLockingClause(): LockingClause {
  const local_node: LockingClause = makeNode(LockingClause, T_LockingClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.lockedRels = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.strength = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.waitPolicy = atoi(token) >>> 0;
  return local_node;
}

export function _readXmlSerialize(): XmlSerialize {
  const local_node: XmlSerialize = makeNode(XmlSerialize, T_XmlSerialize);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.xmloption = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indent = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readPartitionElem(): PartitionElem {
  const local_node: PartitionElem = makeNode(PartitionElem, T_PartitionElem);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.collation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.opclass = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readPartitionSpec(): PartitionSpec {
  const local_node: PartitionSpec = makeNode(PartitionSpec, T_PartitionSpec);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.strategy = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.partParams = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readPartitionBoundSpec(): PartitionBoundSpec {
  const local_node: PartitionBoundSpec = makeNode(PartitionBoundSpec, T_PartitionBoundSpec);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.strategy = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_default = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.modulus = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.remainder = atoi(token);
  token = pg_strtok(length);
  local_node.listdatums = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lowerdatums = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.upperdatums = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readPartitionRangeDatum(): PartitionRangeDatum {
  const local_node: PartitionRangeDatum = makeNode(PartitionRangeDatum, T_PartitionRangeDatum);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.kind = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.value = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readPartitionCmd(): PartitionCmd {
  const local_node: PartitionCmd = makeNode(PartitionCmd, T_PartitionCmd);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.name = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.bound = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.concurrent = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readRTEPermissionInfo(): RTEPermissionInfo {
  const local_node: RTEPermissionInfo = makeNode(RTEPermissionInfo, T_RTEPermissionInfo);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.relid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inh = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.requiredPerms = strtoull(token, null, 10);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.checkAsUser = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.selectedCols = _readBitmapset();
  token = pg_strtok(length);
  local_node.insertedCols = _readBitmapset();
  token = pg_strtok(length);
  local_node.updatedCols = _readBitmapset();
  return local_node;
}

export function _readRangeTblFunction(): RangeTblFunction {
  const local_node: RangeTblFunction = makeNode(RangeTblFunction, T_RangeTblFunction);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.funcexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.funccolcount = atoi(token);
  token = pg_strtok(length);
  local_node.funccolnames = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.funccoltypes = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.funccoltypmods = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.funccolcollations = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.funcparams = _readBitmapset();
  return local_node;
}

export function _readTableSampleClause(): TableSampleClause {
  const local_node: TableSampleClause = makeNode(TableSampleClause, T_TableSampleClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.tsmhandler = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.repeatable = nodeRead(null, 0);
  return local_node;
}

export function _readWithCheckOption(): WithCheckOption {
  const local_node: WithCheckOption = makeNode(WithCheckOption, T_WithCheckOption);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.kind = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.relname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.polname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cascaded = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readSortGroupClause(): SortGroupClause {
  const local_node: SortGroupClause = makeNode(SortGroupClause, T_SortGroupClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.tleSortGroupRef = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.eqop = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.sortop = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.reverse_sort = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nulls_first = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hashable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readGroupingSet(): GroupingSet {
  const local_node: GroupingSet = makeNode(GroupingSet, T_GroupingSet);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.kind = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.content = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readWindowClause(): WindowClause {
  const local_node: WindowClause = makeNode(WindowClause, T_WindowClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.refname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.partitionClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.orderClause = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.frameOptions = atoi(token);
  token = pg_strtok(length);
  local_node.startOffset = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.endOffset = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startInRangeFunc = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.endInRangeFunc = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inRangeColl = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inRangeAsc = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inRangeNullsFirst = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.winref = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.copiedOrder = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readRowMarkClause(): RowMarkClause {
  const local_node: RowMarkClause = makeNode(RowMarkClause, T_RowMarkClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rti = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.strength = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.waitPolicy = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.pushedDown = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readWithClause(): WithClause {
  const local_node: WithClause = makeNode(WithClause, T_WithClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.ctes = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.recursive = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readInferClause(): InferClause {
  const local_node: InferClause = makeNode(InferClause, T_InferClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.indexElems = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.whereClause = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.conname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readOnConflictClause(): OnConflictClause {
  const local_node: OnConflictClause = makeNode(OnConflictClause, T_OnConflictClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.action = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.infer = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.lockStrength = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.targetList = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.whereClause = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCTESearchClause(): CTESearchClause {
  const local_node: CTESearchClause = makeNode(CTESearchClause, T_CTESearchClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.search_col_list = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.search_breadth_first = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.search_seq_column = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCTECycleClause(): CTECycleClause {
  const local_node: CTECycleClause = makeNode(CTECycleClause, T_CTECycleClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.cycle_col_list = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cycle_mark_column = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.cycle_mark_value = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.cycle_mark_default = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cycle_path_column = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cycle_mark_type = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cycle_mark_typmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cycle_mark_collation = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cycle_mark_neop = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readCommonTableExpr(): CommonTableExpr {
  const local_node: CommonTableExpr = makeNode(CommonTableExpr, T_CommonTableExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ctename = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.aliascolnames = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ctematerialized = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.ctequery = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.search_clause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.cycle_clause = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cterecursive = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cterefcount = atoi(token);
  token = pg_strtok(length);
  local_node.ctecolnames = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.ctecoltypes = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.ctecoltypmods = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.ctecolcollations = nodeRead(null, 0);
  return local_node;
}

export function _readMergeWhenClause(): MergeWhenClause {
  const local_node: MergeWhenClause = makeNode(MergeWhenClause, T_MergeWhenClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.matchKind = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.commandType = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.override = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.condition = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.targetList = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.values = nodeRead(null, 0);
  return local_node;
}

export function _readReturningOption(): ReturningOption {
  const local_node: ReturningOption = makeNode(ReturningOption, T_ReturningOption);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.option = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.value = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readReturningClause(): ReturningClause {
  const local_node: ReturningClause = makeNode(ReturningClause, T_ReturningClause);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.exprs = nodeRead(null, 0);
  return local_node;
}

export function _readTriggerTransition(): TriggerTransition {
  const local_node: TriggerTransition = makeNode(TriggerTransition, T_TriggerTransition);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isNew = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isTable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readJsonOutput(): JsonOutput {
  const local_node: JsonOutput = makeNode(JsonOutput, T_JsonOutput);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.returning = nodeRead(null, 0);
  return local_node;
}

export function _readJsonArgument(): JsonArgument {
  const local_node: JsonArgument = makeNode(JsonArgument, T_JsonArgument);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.val = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  return local_node;
}

export function _readJsonFuncExpr(): JsonFuncExpr {
  const local_node: JsonFuncExpr = makeNode(JsonFuncExpr, T_JsonFuncExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.op = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.column_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.context_item = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.pathspec = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.passing = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.output = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.on_empty = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.on_error = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.wrapper = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.quotes = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonTablePathSpec(): JsonTablePathSpec {
  const local_node: JsonTablePathSpec = makeNode(JsonTablePathSpec, T_JsonTablePathSpec);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.string = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name_location = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonTable(): JsonTable {
  const local_node: JsonTable = makeNode(JsonTable, T_JsonTable);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.context_item = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.pathspec = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.passing = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.columns = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.on_error = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.alias = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.lateral = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonTableColumn(): JsonTableColumn {
  const local_node: JsonTableColumn = makeNode(JsonTableColumn, T_JsonTableColumn);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.coltype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.pathspec = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.format = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.wrapper = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.quotes = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.columns = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.on_empty = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.on_error = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonKeyValue(): JsonKeyValue {
  const local_node: JsonKeyValue = makeNode(JsonKeyValue, T_JsonKeyValue);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.key = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.value = nodeRead(null, 0);
  return local_node;
}

export function _readJsonParseExpr(): JsonParseExpr {
  const local_node: JsonParseExpr = makeNode(JsonParseExpr, T_JsonParseExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.output = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.unique_keys = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonScalarExpr(): JsonScalarExpr {
  const local_node: JsonScalarExpr = makeNode(JsonScalarExpr, T_JsonScalarExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.output = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonSerializeExpr(): JsonSerializeExpr {
  const local_node: JsonSerializeExpr = makeNode(JsonSerializeExpr, T_JsonSerializeExpr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.output = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonObjectConstructor(): JsonObjectConstructor {
  const local_node: JsonObjectConstructor = makeNode(JsonObjectConstructor, T_JsonObjectConstructor);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.exprs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.output = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.absent_on_null = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.unique = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonArrayConstructor(): JsonArrayConstructor {
  const local_node: JsonArrayConstructor = makeNode(JsonArrayConstructor, T_JsonArrayConstructor);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.exprs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.output = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.absent_on_null = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonArrayQueryConstructor(): JsonArrayQueryConstructor {
  const local_node: JsonArrayQueryConstructor = makeNode(JsonArrayQueryConstructor, T_JsonArrayQueryConstructor);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.query = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.output = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.format = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.absent_on_null = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonAggConstructor(): JsonAggConstructor {
  const local_node: JsonAggConstructor = makeNode(JsonAggConstructor, T_JsonAggConstructor);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.output = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.agg_filter = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.agg_order = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.over = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readJsonObjectAgg(): JsonObjectAgg {
  const local_node: JsonObjectAgg = makeNode(JsonObjectAgg, T_JsonObjectAgg);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.constructor_ = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.absent_on_null = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.unique = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readJsonArrayAgg(): JsonArrayAgg {
  const local_node: JsonArrayAgg = makeNode(JsonArrayAgg, T_JsonArrayAgg);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.constructor_ = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.arg = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.absent_on_null = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readRawStmt(): RawStmt {
  const local_node: RawStmt = makeNode(RawStmt, T_RawStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.stmt = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.stmt_location = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.stmt_len = -1;
  return local_node;
}

export function _readInsertStmt(): InsertStmt {
  const local_node: InsertStmt = makeNode(InsertStmt, T_InsertStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.cols = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.selectStmt = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.onConflictClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.returningClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.withClause = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.override = atoi(token) >>> 0;
  return local_node;
}

export function _readDeleteStmt(): DeleteStmt {
  const local_node: DeleteStmt = makeNode(DeleteStmt, T_DeleteStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.usingClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.whereClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.returningClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.withClause = nodeRead(null, 0);
  return local_node;
}

export function _readUpdateStmt(): UpdateStmt {
  const local_node: UpdateStmt = makeNode(UpdateStmt, T_UpdateStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.targetList = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.whereClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.fromClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.returningClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.withClause = nodeRead(null, 0);
  return local_node;
}

export function _readMergeStmt(): MergeStmt {
  const local_node: MergeStmt = makeNode(MergeStmt, T_MergeStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.sourceRelation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.joinCondition = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.mergeWhenClauses = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.returningClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.withClause = nodeRead(null, 0);
  return local_node;
}

export function _readSelectStmt(): SelectStmt {
  const local_node: SelectStmt = makeNode(SelectStmt, T_SelectStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.distinctClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.intoClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.targetList = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.fromClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.whereClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.groupClause = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.groupDistinct = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.havingClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.windowClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.valuesLists = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.sortClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.limitOffset = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.limitCount = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.limitOption = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.lockingClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.withClause = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.op = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.all = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.larg = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rarg = nodeRead(null, 0);
  return local_node;
}

export function _readSetOperationStmt(): SetOperationStmt {
  const local_node: SetOperationStmt = makeNode(SetOperationStmt, T_SetOperationStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.op = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.all = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.larg = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rarg = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.colTypes = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.colTypmods = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.colCollations = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.groupClauses = nodeRead(null, 0);
  return local_node;
}

export function _readReturnStmt(): ReturnStmt {
  const local_node: ReturnStmt = makeNode(ReturnStmt, T_ReturnStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.returnval = nodeRead(null, 0);
  return local_node;
}

export function _readPLAssignStmt(): PLAssignStmt {
  const local_node: PLAssignStmt = makeNode(PLAssignStmt, T_PLAssignStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.indirection = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nnames = atoi(token);
  token = pg_strtok(length);
  local_node.val = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCreateSchemaStmt(): CreateSchemaStmt {
  const local_node: CreateSchemaStmt = makeNode(CreateSchemaStmt, T_CreateSchemaStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.schemaname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.authrole = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.schemaElts = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.if_not_exists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readAlterTableStmt(): AlterTableStmt {
  const local_node: AlterTableStmt = makeNode(AlterTableStmt, T_AlterTableStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.cmds = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.objtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readAlterTableCmd(): AlterTableCmd {
  const local_node: AlterTableCmd = makeNode(AlterTableCmd, T_AlterTableCmd);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.subtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.num = toInt16(atoi(token));
  token = pg_strtok(length);
  local_node.newowner = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.def = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.behavior = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.recurse = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readATAlterConstraint(): ATAlterConstraint {
  const local_node: ATAlterConstraint = makeNode(ATAlterConstraint, T_ATAlterConstraint);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.conname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.alterEnforceability = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_enforced = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.alterDeferrability = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.deferrable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.initdeferred = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.alterInheritability = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.noinherit = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readReplicaIdentityStmt(): ReplicaIdentityStmt {
  const local_node: ReplicaIdentityStmt = makeNode(ReplicaIdentityStmt, T_ReplicaIdentityStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.identity_type = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  return local_node;
}

export function _readAlterCollationStmt(): AlterCollationStmt {
  const local_node: AlterCollationStmt = makeNode(AlterCollationStmt, T_AlterCollationStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.collname = nodeRead(null, 0);
  return local_node;
}

export function _readAlterDomainStmt(): AlterDomainStmt {
  const local_node: AlterDomainStmt = makeNode(AlterDomainStmt, T_AlterDomainStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.subtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.def = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.behavior = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readGrantStmt(): GrantStmt {
  const local_node: GrantStmt = makeNode(GrantStmt, T_GrantStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_grant = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.targtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.objtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.objects = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.privileges = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.grantees = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.grant_option = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.grantor = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.behavior = atoi(token) >>> 0;
  return local_node;
}

export function _readObjectWithArgs(): ObjectWithArgs {
  const local_node: ObjectWithArgs = makeNode(ObjectWithArgs, T_ObjectWithArgs);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.objname = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.objargs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.objfuncargs = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.args_unspecified = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readAccessPriv(): AccessPriv {
  const local_node: AccessPriv = makeNode(AccessPriv, T_AccessPriv);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.priv_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.cols = nodeRead(null, 0);
  return local_node;
}

export function _readGrantRoleStmt(): GrantRoleStmt {
  const local_node: GrantRoleStmt = makeNode(GrantRoleStmt, T_GrantRoleStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.granted_roles = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.grantee_roles = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_grant = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.opt = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.grantor = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.behavior = atoi(token) >>> 0;
  return local_node;
}

export function _readAlterDefaultPrivilegesStmt(): AlterDefaultPrivilegesStmt {
  const local_node: AlterDefaultPrivilegesStmt = makeNode(AlterDefaultPrivilegesStmt, T_AlterDefaultPrivilegesStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.action = nodeRead(null, 0);
  return local_node;
}

export function _readCopyStmt(): CopyStmt {
  const local_node: CopyStmt = makeNode(CopyStmt, T_CopyStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.query = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.attlist = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_from = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_program = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.filename = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.whereClause = nodeRead(null, 0);
  return local_node;
}

export function _readVariableSetStmt(): VariableSetStmt {
  const local_node: VariableSetStmt = makeNode(VariableSetStmt, T_VariableSetStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.kind = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.jumble_args = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_local = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readVariableShowStmt(): VariableShowStmt {
  const local_node: VariableShowStmt = makeNode(VariableShowStmt, T_VariableShowStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  return local_node;
}

export function _readCreateStmt(): CreateStmt {
  const local_node: CreateStmt = makeNode(CreateStmt, T_CreateStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.tableElts = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.inhRelations = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.partbound = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.partspec = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.ofTypename = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.constraints = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.nnconstraints = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.oncommit = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.tablespacename = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.accessMethod = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.if_not_exists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readConstraint(): Constraint {
  const local_node: Constraint = makeNode(Constraint, T_Constraint);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.contype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.conname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.deferrable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.initdeferred = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_enforced = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.skip_validation = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.initially_valid = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_no_inherit = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.raw_expr = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cooked_expr = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.generated_when = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.generated_kind = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nulls_not_distinct = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.keys = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.without_overlaps = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.including = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.exclusions = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indexname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indexspace = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.reset_default_tblspc = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.access_method = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.where_clause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.pktable = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.fk_attrs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.pk_attrs = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.fk_with_period = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.pk_with_period = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.fk_matchtype = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.fk_upd_action = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.fk_del_action = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  token = pg_strtok(length);
  local_node.fk_del_set_cols = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.old_conpfeqop = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.old_pktable_oid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCreateTableSpaceStmt(): CreateTableSpaceStmt {
  const local_node: CreateTableSpaceStmt = makeNode(CreateTableSpaceStmt, T_CreateTableSpaceStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.tablespacename = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.owner = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readDropTableSpaceStmt(): DropTableSpaceStmt {
  const local_node: DropTableSpaceStmt = makeNode(DropTableSpaceStmt, T_DropTableSpaceStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.tablespacename = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readAlterTableSpaceOptionsStmt(): AlterTableSpaceOptionsStmt {
  const local_node: AlterTableSpaceOptionsStmt = makeNode(AlterTableSpaceOptionsStmt, T_AlterTableSpaceOptionsStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.tablespacename = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isReset = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readAlterTableMoveAllStmt(): AlterTableMoveAllStmt {
  const local_node: AlterTableMoveAllStmt = makeNode(AlterTableMoveAllStmt, T_AlterTableMoveAllStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.orig_tablespacename = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.objtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.roles = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.new_tablespacename = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nowait = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCreateExtensionStmt(): CreateExtensionStmt {
  const local_node: CreateExtensionStmt = makeNode(CreateExtensionStmt, T_CreateExtensionStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.extname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.if_not_exists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterExtensionStmt(): AlterExtensionStmt {
  const local_node: AlterExtensionStmt = makeNode(AlterExtensionStmt, T_AlterExtensionStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.extname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterExtensionContentsStmt(): AlterExtensionContentsStmt {
  const local_node: AlterExtensionContentsStmt = makeNode(AlterExtensionContentsStmt, T_AlterExtensionContentsStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.extname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.action = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.objtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.object = nodeRead(null, 0);
  return local_node;
}

export function _readCreateFdwStmt(): CreateFdwStmt {
  const local_node: CreateFdwStmt = makeNode(CreateFdwStmt, T_CreateFdwStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.fdwname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.func_options = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterFdwStmt(): AlterFdwStmt {
  const local_node: AlterFdwStmt = makeNode(AlterFdwStmt, T_AlterFdwStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.fdwname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.func_options = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readCreateForeignServerStmt(): CreateForeignServerStmt {
  const local_node: CreateForeignServerStmt = makeNode(CreateForeignServerStmt, T_CreateForeignServerStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.servername = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.servertype = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.version = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.fdwname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.if_not_exists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterForeignServerStmt(): AlterForeignServerStmt {
  const local_node: AlterForeignServerStmt = makeNode(AlterForeignServerStmt, T_AlterForeignServerStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.servername = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.version = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.has_version = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCreateForeignTableStmt(): CreateForeignTableStmt {
  const local_node: CreateForeignTableStmt = makeNode(CreateForeignTableStmt, T_CreateForeignTableStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.tableElts = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.inhRelations = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.partbound = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.partspec = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.ofTypename = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.constraints = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.nnconstraints = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.oncommit = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.tablespacename = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.accessMethod = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.if_not_exists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.servername = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options_ = nodeRead(null, 0);
  return local_node;
}

export function _readCreateUserMappingStmt(): CreateUserMappingStmt {
  const local_node: CreateUserMappingStmt = makeNode(CreateUserMappingStmt, T_CreateUserMappingStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.user = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.servername = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.if_not_exists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterUserMappingStmt(): AlterUserMappingStmt {
  const local_node: AlterUserMappingStmt = makeNode(AlterUserMappingStmt, T_AlterUserMappingStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.user = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.servername = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readDropUserMappingStmt(): DropUserMappingStmt {
  const local_node: DropUserMappingStmt = makeNode(DropUserMappingStmt, T_DropUserMappingStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.user = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.servername = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readImportForeignSchemaStmt(): ImportForeignSchemaStmt {
  const local_node: ImportForeignSchemaStmt = makeNode(ImportForeignSchemaStmt, T_ImportForeignSchemaStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.server_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.remote_schema = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.local_schema = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.list_type = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.table_list = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readCreatePolicyStmt(): CreatePolicyStmt {
  const local_node: CreatePolicyStmt = makeNode(CreatePolicyStmt, T_CreatePolicyStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.policy_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.table = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cmd_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.permissive = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.roles = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.with_check = nodeRead(null, 0);
  return local_node;
}

export function _readAlterPolicyStmt(): AlterPolicyStmt {
  const local_node: AlterPolicyStmt = makeNode(AlterPolicyStmt, T_AlterPolicyStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.policy_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.table = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.roles = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.with_check = nodeRead(null, 0);
  return local_node;
}

export function _readCreateAmStmt(): CreateAmStmt {
  const local_node: CreateAmStmt = makeNode(CreateAmStmt, T_CreateAmStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.amname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.handler_name = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.amtype = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  return local_node;
}

export function _readCreateTrigStmt(): CreateTrigStmt {
  const local_node: CreateTrigStmt = makeNode(CreateTrigStmt, T_CreateTrigStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.replace = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isconstraint = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.trigname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.funcname = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.row = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.timing = toInt16(atoi(token));
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.events = toInt16(atoi(token));
  token = pg_strtok(length);
  local_node.columns = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.whenClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.transitionRels = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.deferrable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.initdeferred = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.constrrel = nodeRead(null, 0);
  return local_node;
}

export function _readCreateEventTrigStmt(): CreateEventTrigStmt {
  const local_node: CreateEventTrigStmt = makeNode(CreateEventTrigStmt, T_CreateEventTrigStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.trigname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.eventname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.whenclause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.funcname = nodeRead(null, 0);
  return local_node;
}

export function _readAlterEventTrigStmt(): AlterEventTrigStmt {
  const local_node: AlterEventTrigStmt = makeNode(AlterEventTrigStmt, T_AlterEventTrigStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.trigname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.tgenabled = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
  return local_node;
}

export function _readCreatePLangStmt(): CreatePLangStmt {
  const local_node: CreatePLangStmt = makeNode(CreatePLangStmt, T_CreatePLangStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.replace = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.plhandler = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.plinline = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.plvalidator = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.pltrusted = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCreateRoleStmt(): CreateRoleStmt {
  const local_node: CreateRoleStmt = makeNode(CreateRoleStmt, T_CreateRoleStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.stmt_type = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.role = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterRoleStmt(): AlterRoleStmt {
  const local_node: AlterRoleStmt = makeNode(AlterRoleStmt, T_AlterRoleStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.role = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.action = atoi(token);
  return local_node;
}

export function _readAlterRoleSetStmt(): AlterRoleSetStmt {
  const local_node: AlterRoleSetStmt = makeNode(AlterRoleSetStmt, T_AlterRoleSetStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.role = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.database = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.setstmt = nodeRead(null, 0);
  return local_node;
}

export function _readDropRoleStmt(): DropRoleStmt {
  const local_node: DropRoleStmt = makeNode(DropRoleStmt, T_DropRoleStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.roles = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCreateSeqStmt(): CreateSeqStmt {
  const local_node: CreateSeqStmt = makeNode(CreateSeqStmt, T_CreateSeqStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.sequence = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ownerId = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.for_identity = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.if_not_exists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readAlterSeqStmt(): AlterSeqStmt {
  const local_node: AlterSeqStmt = makeNode(AlterSeqStmt, T_AlterSeqStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.sequence = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.for_identity = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readDefineStmt(): DefineStmt {
  const local_node: DefineStmt = makeNode(DefineStmt, T_DefineStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.kind = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.oldstyle = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.defnames = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.definition = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.if_not_exists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.replace = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCreateDomainStmt(): CreateDomainStmt {
  const local_node: CreateDomainStmt = makeNode(CreateDomainStmt, T_CreateDomainStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.domainname = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.collClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.constraints = nodeRead(null, 0);
  return local_node;
}

export function _readCreateOpClassStmt(): CreateOpClassStmt {
  const local_node: CreateOpClassStmt = makeNode(CreateOpClassStmt, T_CreateOpClassStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.opclassname = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.opfamilyname = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.amname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.datatype = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.items = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isDefault = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCreateOpClassItem(): CreateOpClassItem {
  const local_node: CreateOpClassItem = makeNode(CreateOpClassItem, T_CreateOpClassItem);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.itemtype = atoi(token);
  token = pg_strtok(length);
  local_node.name = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.number = atoi(token);
  token = pg_strtok(length);
  local_node.order_family = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.class_args = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.storedtype = nodeRead(null, 0);
  return local_node;
}

export function _readCreateOpFamilyStmt(): CreateOpFamilyStmt {
  const local_node: CreateOpFamilyStmt = makeNode(CreateOpFamilyStmt, T_CreateOpFamilyStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.opfamilyname = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.amname = nullable_string(token, length[0]);
  return local_node;
}

export function _readAlterOpFamilyStmt(): AlterOpFamilyStmt {
  const local_node: AlterOpFamilyStmt = makeNode(AlterOpFamilyStmt, T_AlterOpFamilyStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.opfamilyname = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.amname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isDrop = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.items = nodeRead(null, 0);
  return local_node;
}

export function _readDropStmt(): DropStmt {
  const local_node: DropStmt = makeNode(DropStmt, T_DropStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.objects = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.removeType = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.behavior = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.concurrent = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readTruncateStmt(): TruncateStmt {
  const local_node: TruncateStmt = makeNode(TruncateStmt, T_TruncateStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relations = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.restart_seqs = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.behavior = atoi(token) >>> 0;
  return local_node;
}

export function _readCommentStmt(): CommentStmt {
  const local_node: CommentStmt = makeNode(CommentStmt, T_CommentStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.objtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.object = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.comment = nullable_string(token, length[0]);
  return local_node;
}

export function _readSecLabelStmt(): SecLabelStmt {
  const local_node: SecLabelStmt = makeNode(SecLabelStmt, T_SecLabelStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.objtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.object = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.provider = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.label = nullable_string(token, length[0]);
  return local_node;
}

export function _readDeclareCursorStmt(): DeclareCursorStmt {
  const local_node: DeclareCursorStmt = makeNode(DeclareCursorStmt, T_DeclareCursorStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.portalname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.options = atoi(token);
  token = pg_strtok(length);
  local_node.query = nodeRead(null, 0);
  return local_node;
}

export function _readClosePortalStmt(): ClosePortalStmt {
  const local_node: ClosePortalStmt = makeNode(ClosePortalStmt, T_ClosePortalStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.portalname = nullable_string(token, length[0]);
  return local_node;
}

export function _readFetchStmt(): FetchStmt {
  const local_node: FetchStmt = makeNode(FetchStmt, T_FetchStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.direction = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.howMany = atol(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.portalname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ismove = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.direction_keyword = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readIndexStmt(): IndexStmt {
  const local_node: IndexStmt = makeNode(IndexStmt, T_IndexStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.idxname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.accessMethod = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.tableSpace = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.indexParams = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.indexIncludingParams = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.whereClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.excludeOpNames = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.idxcomment = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indexOid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.oldNumber = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.oldCreateSubid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.oldFirstRelfilelocatorSubid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.unique = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nulls_not_distinct = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.primary = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isconstraint = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.iswithoutoverlaps = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.deferrable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.initdeferred = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.transformed = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.concurrent = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.if_not_exists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.reset_default_tblspc = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCreateStatsStmt(): CreateStatsStmt {
  const local_node: CreateStatsStmt = makeNode(CreateStatsStmt, T_CreateStatsStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.defnames = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.stat_types = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.exprs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.relations = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.stxcomment = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.transformed = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.if_not_exists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.owner = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readStatsElem(): StatsElem {
  const local_node: StatsElem = makeNode(StatsElem, T_StatsElem);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.expr = nodeRead(null, 0);
  return local_node;
}

export function _readAlterStatsStmt(): AlterStatsStmt {
  const local_node: AlterStatsStmt = makeNode(AlterStatsStmt, T_AlterStatsStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.defnames = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.stxstattarget = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCreateFunctionStmt(): CreateFunctionStmt {
  const local_node: CreateFunctionStmt = makeNode(CreateFunctionStmt, T_CreateFunctionStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_procedure = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.replace = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.funcname = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.parameters = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.returnType = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.sql_body = nodeRead(null, 0);
  return local_node;
}

export function _readFunctionParameter(): FunctionParameter {
  const local_node: FunctionParameter = makeNode(FunctionParameter, T_FunctionParameter);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.argType = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.mode = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.defexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readAlterFunctionStmt(): AlterFunctionStmt {
  const local_node: AlterFunctionStmt = makeNode(AlterFunctionStmt, T_AlterFunctionStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.objtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.func = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.actions = nodeRead(null, 0);
  return local_node;
}

export function _readDoStmt(): DoStmt {
  const local_node: DoStmt = makeNode(DoStmt, T_DoStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  return local_node;
}

export function _readCallStmt(): CallStmt {
  const local_node: CallStmt = makeNode(CallStmt, T_CallStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.funccall = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.funcexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.outargs = nodeRead(null, 0);
  return local_node;
}

export function _readRenameStmt(): RenameStmt {
  const local_node: RenameStmt = makeNode(RenameStmt, T_RenameStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.renameType = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.relationType = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.object = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.subname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.newname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.behavior = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readAlterObjectDependsStmt(): AlterObjectDependsStmt {
  const local_node: AlterObjectDependsStmt = makeNode(AlterObjectDependsStmt, T_AlterObjectDependsStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.objectType = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.object = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extname = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.remove = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readAlterObjectSchemaStmt(): AlterObjectSchemaStmt {
  const local_node: AlterObjectSchemaStmt = makeNode(AlterObjectSchemaStmt, T_AlterObjectSchemaStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.objectType = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.object = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.newschema = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readAlterOwnerStmt(): AlterOwnerStmt {
  const local_node: AlterOwnerStmt = makeNode(AlterOwnerStmt, T_AlterOwnerStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.objectType = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.object = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.newowner = nodeRead(null, 0);
  return local_node;
}

export function _readAlterOperatorStmt(): AlterOperatorStmt {
  const local_node: AlterOperatorStmt = makeNode(AlterOperatorStmt, T_AlterOperatorStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.opername = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterTypeStmt(): AlterTypeStmt {
  const local_node: AlterTypeStmt = makeNode(AlterTypeStmt, T_AlterTypeStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readRuleStmt(): RuleStmt {
  const local_node: RuleStmt = makeNode(RuleStmt, T_RuleStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rulename = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.whereClause = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.event = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.instead = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.actions = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.replace = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readNotifyStmt(): NotifyStmt {
  const local_node: NotifyStmt = makeNode(NotifyStmt, T_NotifyStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.conditionname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.payload = nullable_string(token, length[0]);
  return local_node;
}

export function _readListenStmt(): ListenStmt {
  const local_node: ListenStmt = makeNode(ListenStmt, T_ListenStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.conditionname = nullable_string(token, length[0]);
  return local_node;
}

export function _readUnlistenStmt(): UnlistenStmt {
  const local_node: UnlistenStmt = makeNode(UnlistenStmt, T_UnlistenStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.conditionname = nullable_string(token, length[0]);
  return local_node;
}

export function _readTransactionStmt(): TransactionStmt {
  const local_node: TransactionStmt = makeNode(TransactionStmt, T_TransactionStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.kind = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.savepoint_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.gid = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.chain = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCompositeTypeStmt(): CompositeTypeStmt {
  const local_node: CompositeTypeStmt = makeNode(CompositeTypeStmt, T_CompositeTypeStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.typevar = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.coldeflist = nodeRead(null, 0);
  return local_node;
}

export function _readCreateEnumStmt(): CreateEnumStmt {
  const local_node: CreateEnumStmt = makeNode(CreateEnumStmt, T_CreateEnumStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.vals = nodeRead(null, 0);
  return local_node;
}

export function _readCreateRangeStmt(): CreateRangeStmt {
  const local_node: CreateRangeStmt = makeNode(CreateRangeStmt, T_CreateRangeStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.params = nodeRead(null, 0);
  return local_node;
}

export function _readAlterEnumStmt(): AlterEnumStmt {
  const local_node: AlterEnumStmt = makeNode(AlterEnumStmt, T_AlterEnumStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.typeName = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.oldVal = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.newVal = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.newValNeighbor = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.newValIsAfter = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.skipIfNewValExists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readViewStmt(): ViewStmt {
  const local_node: ViewStmt = makeNode(ViewStmt, T_ViewStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.view = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.aliases = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.query = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.replace = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.withCheckOption = atoi(token) >>> 0;
  return local_node;
}

export function _readLoadStmt(): LoadStmt {
  const local_node: LoadStmt = makeNode(LoadStmt, T_LoadStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.filename = nullable_string(token, length[0]);
  return local_node;
}

export function _readCreatedbStmt(): CreatedbStmt {
  const local_node: CreatedbStmt = makeNode(CreatedbStmt, T_CreatedbStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.dbname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterDatabaseStmt(): AlterDatabaseStmt {
  const local_node: AlterDatabaseStmt = makeNode(AlterDatabaseStmt, T_AlterDatabaseStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.dbname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterDatabaseRefreshCollStmt(): AlterDatabaseRefreshCollStmt {
  const local_node: AlterDatabaseRefreshCollStmt = makeNode(AlterDatabaseRefreshCollStmt, T_AlterDatabaseRefreshCollStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.dbname = nullable_string(token, length[0]);
  return local_node;
}

export function _readAlterDatabaseSetStmt(): AlterDatabaseSetStmt {
  const local_node: AlterDatabaseSetStmt = makeNode(AlterDatabaseSetStmt, T_AlterDatabaseSetStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.dbname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.setstmt = nodeRead(null, 0);
  return local_node;
}

export function _readDropdbStmt(): DropdbStmt {
  const local_node: DropdbStmt = makeNode(DropdbStmt, T_DropdbStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.dbname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterSystemStmt(): AlterSystemStmt {
  const local_node: AlterSystemStmt = makeNode(AlterSystemStmt, T_AlterSystemStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.setstmt = nodeRead(null, 0);
  return local_node;
}

export function _readVacuumStmt(): VacuumStmt {
  const local_node: VacuumStmt = makeNode(VacuumStmt, T_VacuumStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rels = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_vacuumcmd = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readVacuumRelation(): VacuumRelation {
  const local_node: VacuumRelation = makeNode(VacuumRelation, T_VacuumRelation);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.oid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.va_cols = nodeRead(null, 0);
  return local_node;
}

export function _readRepackStmt(): RepackStmt {
  const local_node: RepackStmt = makeNode(RepackStmt, T_RepackStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.command = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indexname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.usingindex = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.params = nodeRead(null, 0);
  return local_node;
}

export function _readExplainStmt(): ExplainStmt {
  const local_node: ExplainStmt = makeNode(ExplainStmt, T_ExplainStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.query = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readCreateTableAsStmt(): CreateTableAsStmt {
  const local_node: CreateTableAsStmt = makeNode(CreateTableAsStmt, T_CreateTableAsStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.query = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.into = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.objtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.is_select_into = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.if_not_exists = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readRefreshMatViewStmt(): RefreshMatViewStmt {
  const local_node: RefreshMatViewStmt = makeNode(RefreshMatViewStmt, T_RefreshMatViewStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.concurrent = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.skipData = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  return local_node;
}

export function _readCheckPointStmt(): CheckPointStmt {
  const local_node: CheckPointStmt = makeNode(CheckPointStmt, T_CheckPointStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readDiscardStmt(): DiscardStmt {
  const local_node: DiscardStmt = makeNode(DiscardStmt, T_DiscardStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.target = atoi(token) >>> 0;
  return local_node;
}

export function _readLockStmt(): LockStmt {
  const local_node: LockStmt = makeNode(LockStmt, T_LockStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relations = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.mode = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nowait = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readConstraintsSetStmt(): ConstraintsSetStmt {
  const local_node: ConstraintsSetStmt = makeNode(ConstraintsSetStmt, T_ConstraintsSetStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.constraints = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.deferred = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readReindexStmt(): ReindexStmt {
  const local_node: ReindexStmt = makeNode(ReindexStmt, T_ReindexStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.kind = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.params = nodeRead(null, 0);
  return local_node;
}

export function _readCreateConversionStmt(): CreateConversionStmt {
  const local_node: CreateConversionStmt = makeNode(CreateConversionStmt, T_CreateConversionStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.conversion_name = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.for_encoding_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.to_encoding_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.func_name = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.def = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCreateCastStmt(): CreateCastStmt {
  const local_node: CreateCastStmt = makeNode(CreateCastStmt, T_CreateCastStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.sourcetype = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.targettype = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.func = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.context = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inout = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCreateTransformStmt(): CreateTransformStmt {
  const local_node: CreateTransformStmt = makeNode(CreateTransformStmt, T_CreateTransformStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.replace = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.type_name = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.lang = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.fromsql = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.tosql = nodeRead(null, 0);
  return local_node;
}

export function _readPrepareStmt(): PrepareStmt {
  const local_node: PrepareStmt = makeNode(PrepareStmt, T_PrepareStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.argtypes = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.query = nodeRead(null, 0);
  return local_node;
}

export function _readExecuteStmt(): ExecuteStmt {
  const local_node: ExecuteStmt = makeNode(ExecuteStmt, T_ExecuteStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.params = nodeRead(null, 0);
  return local_node;
}

export function _readDeallocateStmt(): DeallocateStmt {
  const local_node: DeallocateStmt = makeNode(DeallocateStmt, T_DeallocateStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isall = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readDropOwnedStmt(): DropOwnedStmt {
  const local_node: DropOwnedStmt = makeNode(DropOwnedStmt, T_DropOwnedStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.roles = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.behavior = atoi(token) >>> 0;
  return local_node;
}

export function _readReassignOwnedStmt(): ReassignOwnedStmt {
  const local_node: ReassignOwnedStmt = makeNode(ReassignOwnedStmt, T_ReassignOwnedStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.roles = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.newrole = nodeRead(null, 0);
  return local_node;
}

export function _readAlterTSDictionaryStmt(): AlterTSDictionaryStmt {
  const local_node: AlterTSDictionaryStmt = makeNode(AlterTSDictionaryStmt, T_AlterTSDictionaryStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.dictname = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterTSConfigurationStmt(): AlterTSConfigurationStmt {
  const local_node: AlterTSConfigurationStmt = makeNode(AlterTSConfigurationStmt, T_AlterTSConfigurationStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.kind = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.cfgname = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.tokentype = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.dicts = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.override = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.replace = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readPublicationTable(): PublicationTable {
  const local_node: PublicationTable = makeNode(PublicationTable, T_PublicationTable);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relation = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.whereClause = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.columns = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.except = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readPublicationObjSpec(): PublicationObjSpec {
  const local_node: PublicationObjSpec = makeNode(PublicationObjSpec, T_PublicationObjSpec);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.pubobjtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.pubtable = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readPublicationAllObjSpec(): PublicationAllObjSpec {
  const local_node: PublicationAllObjSpec = makeNode(PublicationAllObjSpec, T_PublicationAllObjSpec);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.pubobjtype = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.except_tables = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readCreatePublicationStmt(): CreatePublicationStmt {
  const local_node: CreatePublicationStmt = makeNode(CreatePublicationStmt, T_CreatePublicationStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.pubname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.pubobjects = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.for_all_tables = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.for_all_sequences = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readAlterPublicationStmt(): AlterPublicationStmt {
  const local_node: AlterPublicationStmt = makeNode(AlterPublicationStmt, T_AlterPublicationStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.pubname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.pubobjects = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.action = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.for_all_tables = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.for_all_sequences = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCreateSubscriptionStmt(): CreateSubscriptionStmt {
  const local_node: CreateSubscriptionStmt = makeNode(CreateSubscriptionStmt, T_CreateSubscriptionStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.subname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.servername = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.conninfo = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.publication = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readAlterSubscriptionStmt(): AlterSubscriptionStmt {
  const local_node: AlterSubscriptionStmt = makeNode(AlterSubscriptionStmt, T_AlterSubscriptionStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.kind = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.subname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.servername = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.conninfo = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.publication = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  return local_node;
}

export function _readDropSubscriptionStmt(): DropSubscriptionStmt {
  const local_node: DropSubscriptionStmt = makeNode(DropSubscriptionStmt, T_DropSubscriptionStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.subname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.missing_ok = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.behavior = atoi(token) >>> 0;
  return local_node;
}

export function _readWaitStmt(): WaitStmt {
  const local_node: WaitStmt = makeNode(WaitStmt, T_WaitStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.lsn_literal = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.options = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.lsn_location = -1;
  return local_node;
}

export function _readGroupByOrdering(): GroupByOrdering {
  const local_node: GroupByOrdering = makeNode(GroupByOrdering, T_GroupByOrdering);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.pathkeys = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.clauses = nodeRead(null, 0);
  return local_node;
}

export function _readPlaceHolderVar(): PlaceHolderVar {
  const local_node: PlaceHolderVar = makeNode(PlaceHolderVar, T_PlaceHolderVar);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.phexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.phrels = _readBitmapset();
  token = pg_strtok(length);
  local_node.phnullingrels = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.phid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.phlevelsup = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readAppendRelInfo(): AppendRelInfo {
  const local_node: AppendRelInfo = makeNode(AppendRelInfo, T_AppendRelInfo);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parent_relid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.child_relid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parent_reltype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.child_reltype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.translated_vars = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.num_child_cols = atoi(token);
  token = pg_strtok(length);
  local_node.parent_colnos = readAttrNumberCols(local_node.num_child_cols);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parent_reloid = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readPlannedStmt(): PlannedStmt {
  const local_node: PlannedStmt = makeNode(PlannedStmt, T_PlannedStmt);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.commandType = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.queryId = strtoll(token, null, 10);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.planId = strtoll(token, null, 10);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.planOrigin = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasReturning = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hasModifyingCTE = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.canSetTag = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.transientPlan = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.dependsOnRole = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallelModeNeeded = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.jitFlags = atoi(token);
  token = pg_strtok(length);
  local_node.planTree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.partPruneInfos = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rtable = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.unprunableRelids = _readBitmapset();
  token = pg_strtok(length);
  local_node.permInfos = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.resultRelationRelids = _readBitmapset();
  token = pg_strtok(length);
  local_node.appendRelations = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.subplans = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.subrtinfos = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rewindPlanIDs = _readBitmapset();
  token = pg_strtok(length);
  local_node.rowMarks = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rowMarkRelids = _readBitmapset();
  token = pg_strtok(length);
  local_node.relationOids = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.invalItems = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.paramExecTypes = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.utilityStmt = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.elidedNodes = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extension_state = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.stmt_location = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.stmt_len = -1;
  return local_node;
}

export function _readResult(): Result {
  const local_node: Result = makeNode(Result, T_Result);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.result_type = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.resconstantqual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.relids = _readBitmapset();
  return local_node;
}

export function _readProjectSet(): ProjectSet {
  const local_node: ProjectSet = makeNode(ProjectSet, T_ProjectSet);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  return local_node;
}

export function _readModifyTable(): ModifyTable {
  const local_node: ModifyTable = makeNode(ModifyTable, T_ModifyTable);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.operation = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.canSetTag = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nominalRelation = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rootRelation = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.resultRelations = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.updateColnosLists = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.withCheckOptionLists = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.returningOldAlias = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.returningNewAlias = nullable_string(token, length[0]);
  token = pg_strtok(length);
  local_node.returningLists = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.fdwPrivLists = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.fdwDirectModifyPlans = _readBitmapset();
  token = pg_strtok(length);
  local_node.rowMarks = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.epqParam = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.onConflictAction = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.arbiterIndexes = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.onConflictLockStrength = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.onConflictSet = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.onConflictCols = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.onConflictWhere = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.exclRelRTI = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.exclRelTlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.mergeActionLists = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.mergeJoinConditions = nodeRead(null, 0);
  return local_node;
}

export function _readAppend(): Append {
  const local_node: Append = makeNode(Append, T_Append);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.apprelids = _readBitmapset();
  token = pg_strtok(length);
  local_node.child_append_relid_sets = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.appendplans = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nasyncplans = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.first_partial_plan = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.part_prune_index = atoi(token);
  return local_node;
}

export function _readMergeAppend(): MergeAppend {
  const local_node: MergeAppend = makeNode(MergeAppend, T_MergeAppend);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.apprelids = _readBitmapset();
  token = pg_strtok(length);
  local_node.child_append_relid_sets = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.mergeplans = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numCols = atoi(token);
  token = pg_strtok(length);
  local_node.sortColIdx = readAttrNumberCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.sortOperators = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.collations = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.nullsFirst = readBoolCols(local_node.numCols);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.part_prune_index = atoi(token);
  return local_node;
}

export function _readRecursiveUnion(): RecursiveUnion {
  const local_node: RecursiveUnion = makeNode(RecursiveUnion, T_RecursiveUnion);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.wtParam = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numCols = atoi(token);
  token = pg_strtok(length);
  local_node.dupColIdx = readAttrNumberCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.dupOperators = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.dupCollations = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numGroups = atof(token);
  return local_node;
}

export function _readBitmapAnd(): BitmapAnd {
  const local_node: BitmapAnd = makeNode(BitmapAnd, T_BitmapAnd);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.bitmapplans = nodeRead(null, 0);
  return local_node;
}

export function _readBitmapOr(): BitmapOr {
  const local_node: BitmapOr = makeNode(BitmapOr, T_BitmapOr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isshared = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.bitmapplans = nodeRead(null, 0);
  return local_node;
}

export function _readSeqScan(): SeqScan {
  const local_node: SeqScan = makeNode(SeqScan, T_SeqScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readSampleScan(): SampleScan {
  const local_node: SampleScan = makeNode(SampleScan, T_SampleScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.tablesample = nodeRead(null, 0);
  return local_node;
}

export function _readIndexScan(): IndexScan {
  const local_node: IndexScan = makeNode(IndexScan, T_IndexScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indexid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.indexqual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.indexqualorig = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.indexorderby = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.indexorderbyorig = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.indexorderbyops = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indexorderdir = atoi(token) >>> 0;
  return local_node;
}

export function _readIndexOnlyScan(): IndexOnlyScan {
  const local_node: IndexOnlyScan = makeNode(IndexOnlyScan, T_IndexOnlyScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indexid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.indexqual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.recheckqual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.indexorderby = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.indextlist = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indexorderdir = atoi(token) >>> 0;
  return local_node;
}

export function _readBitmapIndexScan(): BitmapIndexScan {
  const local_node: BitmapIndexScan = makeNode(BitmapIndexScan, T_BitmapIndexScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.indexid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isshared = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.indexqual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.indexqualorig = nodeRead(null, 0);
  return local_node;
}

export function _readBitmapHeapScan(): BitmapHeapScan {
  const local_node: BitmapHeapScan = makeNode(BitmapHeapScan, T_BitmapHeapScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.bitmapqualorig = nodeRead(null, 0);
  return local_node;
}

export function _readTidScan(): TidScan {
  const local_node: TidScan = makeNode(TidScan, T_TidScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.tidquals = nodeRead(null, 0);
  return local_node;
}

export function _readTidRangeScan(): TidRangeScan {
  const local_node: TidRangeScan = makeNode(TidRangeScan, T_TidRangeScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.tidrangequals = nodeRead(null, 0);
  return local_node;
}

export function _readSubqueryScan(): SubqueryScan {
  const local_node: SubqueryScan = makeNode(SubqueryScan, T_SubqueryScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.subplan = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanstatus = atoi(token) >>> 0;
  return local_node;
}

export function _readFunctionScan(): FunctionScan {
  const local_node: FunctionScan = makeNode(FunctionScan, T_FunctionScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.functions = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.funcordinality = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readValuesScan(): ValuesScan {
  const local_node: ValuesScan = makeNode(ValuesScan, T_ValuesScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.values_lists = nodeRead(null, 0);
  return local_node;
}

export function _readTableFuncScan(): TableFuncScan {
  const local_node: TableFuncScan = makeNode(TableFuncScan, T_TableFuncScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.tablefunc = nodeRead(null, 0);
  return local_node;
}

export function _readCteScan(): CteScan {
  const local_node: CteScan = makeNode(CteScan, T_CteScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ctePlanId = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cteParam = atoi(token);
  return local_node;
}

export function _readNamedTuplestoreScan(): NamedTuplestoreScan {
  const local_node: NamedTuplestoreScan = makeNode(NamedTuplestoreScan, T_NamedTuplestoreScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.enrname = nullable_string(token, length[0]);
  return local_node;
}

export function _readWorkTableScan(): WorkTableScan {
  const local_node: WorkTableScan = makeNode(WorkTableScan, T_WorkTableScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.wtParam = atoi(token);
  return local_node;
}

export function _readForeignScan(): ForeignScan {
  const local_node: ForeignScan = makeNode(ForeignScan, T_ForeignScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.operation = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.resultRelation = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.checkAsUser = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.fs_server = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.fdw_exprs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.fdw_private = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.fdw_scan_tlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.fdw_recheck_quals = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.fs_relids = _readBitmapset();
  token = pg_strtok(length);
  local_node.fs_base_relids = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.fsSystemCol = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readCustomScan(): CustomScan {
  const local_node: CustomScan = makeNode(CustomScan, T_CustomScan);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.scanrelid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.flags = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.custom_plans = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.custom_exprs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.custom_private = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.custom_scan_tlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.custom_relids = _readBitmapset();
  {
    let custom_name: Ptr = null;
    let methods: CustomScanMethods = null;
    token = pg_strtok(length);
    token = pg_strtok(length);
    custom_name = nullable_string(token, length[0]);
    methods = GetCustomScanMethods(custom_name, false);
    local_node.methods = methods;
  }
  return local_node;
}

export function _readNestLoop(): NestLoop {
  const local_node: NestLoop = makeNode(NestLoop, T_NestLoop);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.jointype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inner_unique = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.joinqual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.nestParams = nodeRead(null, 0);
  return local_node;
}

export function _readNestLoopParam(): NestLoopParam {
  const local_node: NestLoopParam = makeNode(NestLoopParam, T_NestLoopParam);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.paramno = atoi(token);
  token = pg_strtok(length);
  local_node.paramval = nodeRead(null, 0);
  return local_node;
}

export function _readMergeJoin(): MergeJoin {
  const local_node: MergeJoin = makeNode(MergeJoin, T_MergeJoin);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.jointype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inner_unique = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.joinqual = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.skip_mark_restore = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.mergeclauses = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.mergeFamilies = readOidCols(list_length(local_node.mergeclauses));
  token = pg_strtok(length);
  local_node.mergeCollations = readOidCols(list_length(local_node.mergeclauses));
  token = pg_strtok(length);
  local_node.mergeReversals = readBoolCols(list_length(local_node.mergeclauses));
  token = pg_strtok(length);
  local_node.mergeNullsFirst = readBoolCols(list_length(local_node.mergeclauses));
  return local_node;
}

export function _readHashJoin(): HashJoin {
  const local_node: HashJoin = makeNode(HashJoin, T_HashJoin);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.jointype = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inner_unique = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.joinqual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.hashclauses = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.hashoperators = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.hashcollations = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.hashkeys = nodeRead(null, 0);
  return local_node;
}

export function _readMaterial(): Material {
  const local_node: Material = makeNode(Material, T_Material);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  return local_node;
}

export function _readMemoize(): Memoize {
  const local_node: Memoize = makeNode(Memoize, T_Memoize);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numKeys = atoi(token);
  token = pg_strtok(length);
  local_node.hashOperators = readOidCols(local_node.numKeys);
  token = pg_strtok(length);
  local_node.collations = readOidCols(local_node.numKeys);
  token = pg_strtok(length);
  local_node.param_exprs = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.singlerow = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.binary_mode = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.est_entries = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.keyparamids = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.est_calls = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.est_unique_keys = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.est_hit_ratio = atof(token);
  return local_node;
}

export function _readSort(): Sort {
  const local_node: Sort = makeNode(Sort, T_Sort);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numCols = atoi(token);
  token = pg_strtok(length);
  local_node.sortColIdx = readAttrNumberCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.sortOperators = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.collations = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.nullsFirst = readBoolCols(local_node.numCols);
  return local_node;
}

export function _readIncrementalSort(): IncrementalSort {
  const local_node: IncrementalSort = makeNode(IncrementalSort, T_IncrementalSort);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numCols = atoi(token);
  token = pg_strtok(length);
  local_node.sortColIdx = readAttrNumberCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.sortOperators = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.collations = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.nullsFirst = readBoolCols(local_node.numCols);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nPresortedCols = atoi(token);
  return local_node;
}

export function _readGroup(): Group {
  const local_node: Group = makeNode(Group, T_Group);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numCols = atoi(token);
  token = pg_strtok(length);
  local_node.grpColIdx = readAttrNumberCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.grpOperators = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.grpCollations = readOidCols(local_node.numCols);
  return local_node;
}

export function _readAgg(): Agg {
  const local_node: Agg = makeNode(Agg, T_Agg);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggstrategy = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.aggsplit = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numCols = atoi(token);
  token = pg_strtok(length);
  local_node.grpColIdx = readAttrNumberCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.grpOperators = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.grpCollations = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numGroups = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.transitionSpace = strtoull(token, null, 10);
  token = pg_strtok(length);
  local_node.aggParams = _readBitmapset();
  token = pg_strtok(length);
  local_node.groupingSets = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.chain = nodeRead(null, 0);
  return local_node;
}

export function _readWindowAgg(): WindowAgg {
  const local_node: WindowAgg = makeNode(WindowAgg, T_WindowAgg);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.winname = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.winref = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.partNumCols = atoi(token);
  token = pg_strtok(length);
  local_node.partColIdx = readAttrNumberCols(local_node.partNumCols);
  token = pg_strtok(length);
  local_node.partOperators = readOidCols(local_node.partNumCols);
  token = pg_strtok(length);
  local_node.partCollations = readOidCols(local_node.partNumCols);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.ordNumCols = atoi(token);
  token = pg_strtok(length);
  local_node.ordColIdx = readAttrNumberCols(local_node.ordNumCols);
  token = pg_strtok(length);
  local_node.ordOperators = readOidCols(local_node.ordNumCols);
  token = pg_strtok(length);
  local_node.ordCollations = readOidCols(local_node.ordNumCols);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.frameOptions = atoi(token);
  token = pg_strtok(length);
  local_node.startOffset = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.endOffset = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.runCondition = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.runConditionOrig = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startInRangeFunc = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.endInRangeFunc = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inRangeColl = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inRangeAsc = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inRangeNullsFirst = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.topWindow = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readUnique(): Unique {
  const local_node: Unique = makeNode(Unique, T_Unique);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numCols = atoi(token);
  token = pg_strtok(length);
  local_node.uniqColIdx = readAttrNumberCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.uniqOperators = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.uniqCollations = readOidCols(local_node.numCols);
  return local_node;
}

export function _readGather(): Gather {
  const local_node: Gather = makeNode(Gather, T_Gather);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.num_workers = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rescan_param = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.single_copy = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.invisible = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.initParam = _readBitmapset();
  return local_node;
}

export function _readGatherMerge(): GatherMerge {
  const local_node: GatherMerge = makeNode(GatherMerge, T_GatherMerge);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.num_workers = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rescan_param = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numCols = atoi(token);
  token = pg_strtok(length);
  local_node.sortColIdx = readAttrNumberCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.sortOperators = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.collations = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.nullsFirst = readBoolCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.initParam = _readBitmapset();
  return local_node;
}

export function _readHash(): Hash {
  const local_node: Hash = makeNode(Hash, T_Hash);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.hashkeys = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.skewTable = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.skewColumn = toInt16(atoi(token));
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.skewInherit = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rows_total = atof(token);
  return local_node;
}

export function _readSetOp(): SetOp {
  const local_node: SetOp = makeNode(SetOp, T_SetOp);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cmd = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.strategy = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numCols = atoi(token);
  token = pg_strtok(length);
  local_node.cmpColIdx = readAttrNumberCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.cmpOperators = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.cmpCollations = readOidCols(local_node.numCols);
  token = pg_strtok(length);
  local_node.cmpNullsFirst = readBoolCols(local_node.numCols);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.numGroups = atof(token);
  return local_node;
}

export function _readLockRows(): LockRows {
  const local_node: LockRows = makeNode(LockRows, T_LockRows);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.rowMarks = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.epqParam = atoi(token);
  return local_node;
}

export function _readLimit(): Limit {
  const local_node: Limit = makeNode(Limit, T_Limit);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.disabled_nodes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.startup_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.total_cost = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_rows = atof(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_width = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_aware = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.parallel_safe = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.async_capable = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  local_node.targetlist = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.qual = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.lefttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.righttree = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.initPlan = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.extParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.allParam = _readBitmapset();
  token = pg_strtok(length);
  local_node.limitOffset = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.limitCount = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.limitOption = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.uniqNumCols = atoi(token);
  token = pg_strtok(length);
  local_node.uniqColIdx = readAttrNumberCols(local_node.uniqNumCols);
  token = pg_strtok(length);
  local_node.uniqOperators = readOidCols(local_node.uniqNumCols);
  token = pg_strtok(length);
  local_node.uniqCollations = readOidCols(local_node.uniqNumCols);
  return local_node;
}

export function _readPlanRowMark(): PlanRowMark {
  const local_node: PlanRowMark = makeNode(PlanRowMark, T_PlanRowMark);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rti = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.prti = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rowmarkId = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.markType = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.allMarkTypes = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.strength = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.waitPolicy = atoi(token) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.isParent = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readPartitionPruneInfo(): PartitionPruneInfo {
  const local_node: PartitionPruneInfo = makeNode(PartitionPruneInfo, T_PartitionPruneInfo);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.relids = _readBitmapset();
  token = pg_strtok(length);
  local_node.prune_infos = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.other_subplans = _readBitmapset();
  return local_node;
}

export function _readPartitionedRelPruneInfo(): PartitionedRelPruneInfo {
  const local_node: PartitionedRelPruneInfo = makeNode(PartitionedRelPruneInfo, T_PartitionedRelPruneInfo);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rtindex = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  local_node.present_parts = _readBitmapset();
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.nparts = atoi(token);
  token = pg_strtok(length);
  local_node.subplan_map = readIntCols(local_node.nparts);
  token = pg_strtok(length);
  local_node.subpart_map = readIntCols(local_node.nparts);
  token = pg_strtok(length);
  local_node.leafpart_rti_map = readIntCols(local_node.nparts);
  token = pg_strtok(length);
  local_node.relid_map = readOidCols(local_node.nparts);
  token = pg_strtok(length);
  local_node.initial_pruning_steps = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.exec_pruning_steps = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.execparamids = _readBitmapset();
  return local_node;
}

export function _readPartitionPruneStepOp(): PartitionPruneStepOp {
  const local_node: PartitionPruneStepOp = makeNode(PartitionPruneStepOp, T_PartitionPruneStepOp);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.step_id = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.opstrategy = atoi(token) & 0xffff;
  token = pg_strtok(length);
  local_node.exprs = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.cmpfns = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.nullkeys = _readBitmapset();
  return local_node;
}

export function _readPartitionPruneStepCombine(): PartitionPruneStepCombine {
  const local_node: PartitionPruneStepCombine = makeNode(PartitionPruneStepCombine, T_PartitionPruneStepCombine);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.step_id = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.combineOp = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.source_stepids = nodeRead(null, 0);
  return local_node;
}

export function _readPlanInvalItem(): PlanInvalItem {
  const local_node: PlanInvalItem = makeNode(PlanInvalItem, T_PlanInvalItem);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.cacheId = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.hashValue = strtoul(token, null, 10) >>> 0;
  return local_node;
}

export function _readSubPlanRTInfo(): SubPlanRTInfo {
  const local_node: SubPlanRTInfo = makeNode(SubPlanRTInfo, T_SubPlanRTInfo);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_name = nullable_string(token, length[0]);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rtoffset = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.dummy = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  return local_node;
}

export function _readElidedNode(): ElidedNode {
  const local_node: ElidedNode = makeNode(ElidedNode, T_ElidedNode);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.plan_node_id = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.elided_type = atoi(token) >>> 0;
  token = pg_strtok(length);
  local_node.relids = _readBitmapset();
  token = pg_strtok(length);
  local_node.child_append_relid_sets = nodeRead(null, 0);
  return local_node;
}

// Macros to simplify reading of different kinds of fields.  Use these
// wherever possible to reduce the chance for silly typos.  Note that these
// hard-wire conventions about the names of the local variables in a Read
// routine.

// Macros for declaring appropriate local variables

// A few guys need only local_node

// And a few guys need only the pg_strtok support fields

// ... but most need both

// Read an integer field (anything written as ":fldname %d")

// skip :fldname

// get field value

// Read an unsigned integer field (anything written as ":fldname %u")

// skip :fldname

// get field value

// Read a signed integer field (anything written using INT64_FORMAT)

// skip :fldname

// get field value

// Read an unsigned integer field (anything written using UINT64_FORMAT)

// skip :fldname

// get field value

// Read a long integer field (anything written as ":fldname %ld")

// skip :fldname

// get field value

// Read an OID field (don't hard-wire assumption that OID is same as uint)

// skip :fldname

// get field value

// Read a char field (ie, one ascii character)

// skip :fldname

// get field value

// avoid overhead of calling debackslash() for one char

// Read an enumerated-type field that was written as an integer code

// skip :fldname

// get field value

// Read a float field

// skip :fldname

// get field value

// Read a boolean field

// skip :fldname

// get field value

// Read a character-string field

// skip :fldname

// get field value

// Read a parse location field (and possibly throw away the value)

// skip :fldname

// get field value

// in case not used elsewhere

// set field to "unknown"

// Read a Node field

// skip :fldname

// in case not used elsewhere

// Read a bitmapset field

// skip :fldname

// in case not used elsewhere

// Read an attribute number array

// skip :fldname

// Read an oid array

// skip :fldname

// Read an int array

// skip :fldname

// Read a bool array

// skip :fldname

// Routine exit

/**
 * NOTE: use atoi() to read values written with %d, or atoui() to read
 * values written with %u in outfuncs.c.  An exception is OID values,
 * for which use atooid().  (As of 7.1, outfuncs.c writes OIDs as %u,
 * but this will probably change in the future.)
 */
export function nullable_string(token: Ptr, length: number): Ptr {
  // outToken emits <> for NULL, and pg_strtok makes that an empty string
  if (length === 0) {
    return null;
  }
  // outToken emits "" for empty string
  if (length === 2 && token.$m.i8[token.$o] === 34 /* '"' */ && token.$m.i8[token.$o + 1] === 34 /* '"' */) {
    return pstrdup($(""));
  }
  // otherwise, we must remove protective backslashes added by outToken
  return debackslash(token, length);
}

/**
 * _readBitmapset
 *
 * Note: this code is used in contexts where we know that a Bitmapset
 * is expected.  There is equivalent code in nodeRead() that can read a
 * Bitmapset when we come across one in other contexts.
 */
export function _readBitmapset(): Bitmapset {
  let result: Bitmapset = null;
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  if (token === null) {
    throw elog(21, $c, 215, '_readBitmapset')("incomplete Bitmapset structure");
  }
  if (length[0] !== 1 || token.$m.i8[token.$o] !== 40 /* '(' */) {
    throw elog(21, $c, 217, '_readBitmapset')("unrecognized token: \"%.*s\"", length[0], token);
  }
  token = pg_strtok(length);
  if (token === null) {
    throw elog(21, $c, 221, '_readBitmapset')("incomplete Bitmapset structure");
  }
  if (length[0] !== 1 || token.$m.i8[token.$o] !== 98 /* 'b' */) {
    throw elog(21, $c, 223, '_readBitmapset')("unrecognized token: \"%.*s\"", length[0], token);
  }
  for (;;) {
    let val: number = 0;
    const endptr = [null] as Arr<Ptr>;
    token = pg_strtok(length);
    if (token === null) {
      throw elog(21, $c, 232, '_readBitmapset')("unterminated Bitmapset structure");
    }
    if (length[0] === 1 && token.$m.i8[token.$o] === 41 /* ')' */) {
      break;
    }
    val = strtol(token, endptr, 10) | 0;
    if (!samePtr(endptr[0], token.$add(length[0]))) {
      throw elog(21, $c, 237, '_readBitmapset')("unrecognized integer: \"%.*s\"", length[0], token);
    }
    result = bms_add_member(result, val);
  }
  return result;
}

/**
 * We export this function for use by extensions that define extensible nodes.
 * That's somewhat historical, though, because calling nodeRead() will work.
 */
export function readBitmapset(): Bitmapset {
  return _readBitmapset();
}

/**
 * Support functions for nodes with custom_read_write attribute or
 * special_read_write attribute
 */
export function _readConst(): Const {
  const local_node: Const = makeNode(Const, T_Const);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.consttype = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.consttypmod = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.constcollid = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.constlen = atoi(token);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.constbyval = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.constisnull = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  token = pg_strtok(length); // skip :constvalue
  if (local_node.constisnull) {
    token = pg_strtok(length); // skip "<>"
  } else {
    local_node.constvalue = readDatum(local_node.constbyval);
  }
  return local_node;
}

export function _readBoolExpr(): BoolExpr {
  const local_node: BoolExpr = makeNode(BoolExpr, T_BoolExpr);
  let token: Ptr = null;
  const length = [0];
  // do-it-yourself enum representation
  token = pg_strtok(length); // skip :boolop
  token = pg_strtok(length); // get field value
  if (length[0] === 3 && strncmp(token, $("and"), 3) === 0) {
    local_node.boolop = AND_EXPR;
  } else if (length[0] === 2 && strncmp(token, $("or"), 2) === 0) {
    local_node.boolop = OR_EXPR;
  } else if (length[0] === 3 && strncmp(token, $("not"), 3) === 0) {
    local_node.boolop = NOT_EXPR;
  } else {
    throw elog(21, $c, 299, '_readBoolExpr')("unrecognized boolop \"%.*s\"", length[0], token);
  }
  token = pg_strtok(length);
  local_node.args = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readA_Const(): A_Const {
  const local_node: A_Const = makeNode(A_Const, T_A_Const);
  let token: Ptr = null;
  const length = [0];
  // We expect either NULL or :val here
  token = pg_strtok(length);
  if (length[0] === 4 && strncmp(token, $("NULL"), 4) === 0) {
    local_node.isnull = true;
  } else {
    const tmp: ValUnion = nodeRead(null, 0);
    // To forestall valgrind complaints, copy only the valid data
    switch ((tmp as any as Node).type) {
      case T_Integer:
        copyAs(local_node.val, "obj", tmp, "obj", Integer.$size);
        break;
      case T_Float:
        local_node.val.$set(tmp);
        break;
      case T_Boolean:
        copyAs(local_node.val, "obj", tmp, "obj", Boolean.$size);
        break;
      case T_String:
        local_node.val.$set(tmp);
        break;
      case T_BitString:
        local_node.val.$set(tmp);
        break;
      default:
        throw elog(21, $c, 339, '_readA_Const')("unrecognized node type: %d", (tmp as any as Node).type | 0);
        break;
    }
  }
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readRangeTblEntry(): RangeTblEntry {
  const local_node: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  local_node.alias = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.eref = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rtekind = atoi(token) >>> 0;
  switch (local_node.rtekind) {
    case RTE_RELATION:
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.relid = strtoul(token, null, 10) >>> 0;
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.inh = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.relkind = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.rellockmode = atoi(token);
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.perminfoindex = strtoul(token, null, 10) >>> 0;
      token = pg_strtok(length);
      local_node.tablesample = nodeRead(null, 0);
      break;
    case RTE_SUBQUERY:
      token = pg_strtok(length);
      local_node.subquery = nodeRead(null, 0);
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.security_barrier = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
      // we re-use these RELATION fields, too:
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.relid = strtoul(token, null, 10) >>> 0;
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.inh = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.relkind = toInt8(length[0] === 0 ? 0 /* \x0 */ : token.$m.i8[token.$o] === 92 /* '\' */ ? token.$m.i8[token.$o + 1] : token.$m.i8[token.$o]);
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.rellockmode = atoi(token);
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.perminfoindex = strtoul(token, null, 10) >>> 0;
      break;
    case RTE_JOIN:
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.jointype = atoi(token) >>> 0;
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.joinmergedcols = atoi(token);
      token = pg_strtok(length);
      local_node.joinaliasvars = nodeRead(null, 0);
      token = pg_strtok(length);
      local_node.joinleftcols = nodeRead(null, 0);
      token = pg_strtok(length);
      local_node.joinrightcols = nodeRead(null, 0);
      token = pg_strtok(length);
      local_node.join_using_alias = nodeRead(null, 0);
      break;
    case RTE_FUNCTION:
      token = pg_strtok(length);
      local_node.functions = nodeRead(null, 0);
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.funcordinality = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
      break;
    case RTE_TABLEFUNC:
      token = pg_strtok(length);
      local_node.tablefunc = nodeRead(null, 0);
      // The RTE must have a copy of the column type info, if any
      if (local_node.tablefunc) {
        const tf: TableFunc = local_node.tablefunc;
        local_node.coltypes = tf.coltypes;
        local_node.coltypmods = tf.coltypmods;
        local_node.colcollations = tf.colcollations;
      }
      break;
    case RTE_VALUES:
      token = pg_strtok(length);
      local_node.values_lists = nodeRead(null, 0);
      token = pg_strtok(length);
      local_node.coltypes = nodeRead(null, 0);
      token = pg_strtok(length);
      local_node.coltypmods = nodeRead(null, 0);
      token = pg_strtok(length);
      local_node.colcollations = nodeRead(null, 0);
      break;
    case RTE_CTE:
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.ctename = nullable_string(token, length[0]);
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.ctelevelsup = strtoul(token, null, 10) >>> 0;
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.self_reference = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
      token = pg_strtok(length);
      local_node.coltypes = nodeRead(null, 0);
      token = pg_strtok(length);
      local_node.coltypmods = nodeRead(null, 0);
      token = pg_strtok(length);
      local_node.colcollations = nodeRead(null, 0);
      break;
    case RTE_NAMEDTUPLESTORE:
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.enrname = nullable_string(token, length[0]);
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.enrtuples = atof(token);
      token = pg_strtok(length);
      local_node.coltypes = nodeRead(null, 0);
      token = pg_strtok(length);
      local_node.coltypmods = nodeRead(null, 0);
      token = pg_strtok(length);
      local_node.colcollations = nodeRead(null, 0);
      // we re-use these RELATION fields, too:
      token = pg_strtok(length);
      token = pg_strtok(length);
      local_node.relid = strtoul(token, null, 10) >>> 0;
      break;
    case RTE_RESULT:
      // no extra fields
      break;
    case RTE_GROUP:
      token = pg_strtok(length);
      local_node.groupexprs = nodeRead(null, 0);
      break;
    default:
      throw elog(21, $c, 433, '_readRangeTblEntry')("unrecognized RTE kind: %d", local_node.rtekind | 0);
      break;
  }
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.lateral = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.inFromCl = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  token = pg_strtok(length);
  local_node.securityQuals = nodeRead(null, 0);
  return local_node;
}

export function _readA_Expr(): A_Expr {
  const local_node: A_Expr = makeNode(A_Expr, T_A_Expr);
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  if (length[0] === 3 && strncmp(token, $("ANY"), 3) === 0) {
    local_node.kind = AEXPR_OP_ANY;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 3 && strncmp(token, $("ALL"), 3) === 0) {
    local_node.kind = AEXPR_OP_ALL;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 8 && strncmp(token, $("DISTINCT"), 8) === 0) {
    local_node.kind = AEXPR_DISTINCT;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 12 && strncmp(token, $("NOT_DISTINCT"), 12) === 0) {
    local_node.kind = AEXPR_NOT_DISTINCT;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 6 && strncmp(token, $("NULLIF"), 6) === 0) {
    local_node.kind = AEXPR_NULLIF;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 2 && strncmp(token, $("IN"), 2) === 0) {
    local_node.kind = AEXPR_IN;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 4 && strncmp(token, $("LIKE"), 4) === 0) {
    local_node.kind = AEXPR_LIKE;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 5 && strncmp(token, $("ILIKE"), 5) === 0) {
    local_node.kind = AEXPR_ILIKE;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 7 && strncmp(token, $("SIMILAR"), 7) === 0) {
    local_node.kind = AEXPR_SIMILAR;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 7 && strncmp(token, $("BETWEEN"), 7) === 0) {
    local_node.kind = AEXPR_BETWEEN;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 11 && strncmp(token, $("NOT_BETWEEN"), 11) === 0) {
    local_node.kind = AEXPR_NOT_BETWEEN;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 11 && strncmp(token, $("BETWEEN_SYM"), 11) === 0) {
    local_node.kind = AEXPR_BETWEEN_SYM;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 15 && strncmp(token, $("NOT_BETWEEN_SYM"), 15) === 0) {
    local_node.kind = AEXPR_NOT_BETWEEN_SYM;
    token = pg_strtok(length);
    local_node.name = nodeRead(null, 0);
  } else if (length[0] === 5 && strncmp(token, $(":name"), 5) === 0) {
    local_node.kind = AEXPR_OP;
    local_node.name = nodeRead(null, 0);
  } else {
    throw elog(21, $c, 523, '_readA_Expr')("unrecognized A_Expr kind: \"%.*s\"", length[0], token);
  }
  token = pg_strtok(length);
  local_node.lexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  local_node.rexpr = nodeRead(null, 0);
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rexpr_list_start = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.rexpr_list_end = -1;
  token = pg_strtok(length);
  token = pg_strtok(length);
  local_node.location = -1;
  return local_node;
}

export function _readExtensibleNode(): ExtensibleNode {
  let methods: ExtensibleNodeMethods = null;
  let local_node: ExtensibleNode = null;
  let extnodename: Ptr = null;
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length); // skip :extnodename
  token = pg_strtok(length); // get extnodename
  extnodename = nullable_string(token, length[0]);
  if (extnodename === null) {
    throw elog(21, $c, 548, '_readExtensibleNode')("extnodename has to be supplied");
  }
  methods = GetExtensibleNodeMethods(extnodename, false);
  local_node = newNode(methods.node_size, T_ExtensibleNode) as any as ExtensibleNode;
  local_node.extnodename = extnodename;
  // deserialize the private fields
  methods.nodeRead(local_node);
  return local_node;
}

/**
 * parseNodeString
 *
 * Given a character string representing a node tree, parseNodeString creates
 * the internal node structure.
 *
 * The string to be read must already have been loaded into pg_strtok().
 */
export function parseNodeString(): Node {
  let token: Ptr = null;
  const length = [0];
  // Guard against stack overflow due to overly complex expressions
  check_stack_depth();
  token = pg_strtok(length);
  if (length[0] === 5 && memcmp(token, $("ALIAS"), 5) === 0) {
    return _readAlias() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("RANGEVAR"), 8) === 0) {
    return _readRangeVar() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("TABLEFUNC"), 9) === 0) {
    return _readTableFunc() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("INTOCLAUSE"), 10) === 0) {
    return _readIntoClause() as any as Node;
  }
  if (length[0] === 3 && memcmp(token, $("VAR"), 3) === 0) {
    return _readVar() as any as Node;
  }
  if (length[0] === 5 && memcmp(token, $("CONST"), 5) === 0) {
    return _readConst() as any as Node;
  }
  if (length[0] === 5 && memcmp(token, $("PARAM"), 5) === 0) {
    return _readParam() as any as Node;
  }
  if (length[0] === 6 && memcmp(token, $("AGGREF"), 6) === 0) {
    return _readAggref() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("GROUPINGFUNC"), 12) === 0) {
    return _readGroupingFunc() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("WINDOWFUNC"), 10) === 0) {
    return _readWindowFunc() as any as Node;
  }
  if (length[0] === 22 && memcmp(token, $("WINDOWFUNCRUNCONDITION"), 22) === 0) {
    return _readWindowFuncRunCondition() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("MERGESUPPORTFUNC"), 16) === 0) {
    return _readMergeSupportFunc() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("SUBSCRIPTINGREF"), 15) === 0) {
    return _readSubscriptingRef() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("FUNCEXPR"), 8) === 0) {
    return _readFuncExpr() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("NAMEDARGEXPR"), 12) === 0) {
    return _readNamedArgExpr() as any as Node;
  }
  if (length[0] === 6 && memcmp(token, $("OPEXPR"), 6) === 0) {
    return _readOpExpr() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("DISTINCTEXPR"), 12) === 0) {
    return _readDistinctExpr() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("NULLIFEXPR"), 10) === 0) {
    return _readNullIfExpr() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("SCALARARRAYOPEXPR"), 17) === 0) {
    return _readScalarArrayOpExpr() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("BOOLEXPR"), 8) === 0) {
    return _readBoolExpr() as any as Node;
  }
  if (length[0] === 7 && memcmp(token, $("SUBLINK"), 7) === 0) {
    return _readSubLink() as any as Node;
  }
  if (length[0] === 7 && memcmp(token, $("SUBPLAN"), 7) === 0) {
    return _readSubPlan() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("ALTERNATIVESUBPLAN"), 18) === 0) {
    return _readAlternativeSubPlan() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("FIELDSELECT"), 11) === 0) {
    return _readFieldSelect() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("FIELDSTORE"), 10) === 0) {
    return _readFieldStore() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("RELABELTYPE"), 11) === 0) {
    return _readRelabelType() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("COERCEVIAIO"), 11) === 0) {
    return _readCoerceViaIO() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("ARRAYCOERCEEXPR"), 15) === 0) {
    return _readArrayCoerceExpr() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("CONVERTROWTYPEEXPR"), 18) === 0) {
    return _readConvertRowtypeExpr() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("COLLATEEXPR"), 11) === 0) {
    return _readCollateExpr() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("CASEEXPR"), 8) === 0) {
    return _readCaseExpr() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("CASEWHEN"), 8) === 0) {
    return _readCaseWhen() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("CASETESTEXPR"), 12) === 0) {
    return _readCaseTestExpr() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("ARRAYEXPR"), 9) === 0) {
    return _readArrayExpr() as any as Node;
  }
  if (length[0] === 7 && memcmp(token, $("ROWEXPR"), 7) === 0) {
    return _readRowExpr() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("ROWCOMPAREEXPR"), 14) === 0) {
    return _readRowCompareExpr() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("COALESCEEXPR"), 12) === 0) {
    return _readCoalesceExpr() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("MINMAXEXPR"), 10) === 0) {
    return _readMinMaxExpr() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("SQLVALUEFUNCTION"), 16) === 0) {
    return _readSQLValueFunction() as any as Node;
  }
  if (length[0] === 7 && memcmp(token, $("XMLEXPR"), 7) === 0) {
    return _readXmlExpr() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("JSONFORMAT"), 10) === 0) {
    return _readJsonFormat() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("JSONRETURNING"), 13) === 0) {
    return _readJsonReturning() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("JSONVALUEEXPR"), 13) === 0) {
    return _readJsonValueExpr() as any as Node;
  }
  if (length[0] === 19 && memcmp(token, $("JSONCONSTRUCTOREXPR"), 19) === 0) {
    return _readJsonConstructorExpr() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("JSONISPREDICATE"), 15) === 0) {
    return _readJsonIsPredicate() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("JSONBEHAVIOR"), 12) === 0) {
    return _readJsonBehavior() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("JSONEXPR"), 8) === 0) {
    return _readJsonExpr() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("JSONTABLEPATH"), 13) === 0) {
    return _readJsonTablePath() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("JSONTABLEPATHSCAN"), 17) === 0) {
    return _readJsonTablePathScan() as any as Node;
  }
  if (length[0] === 20 && memcmp(token, $("JSONTABLESIBLINGJOIN"), 20) === 0) {
    return _readJsonTableSiblingJoin() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("NULLTEST"), 8) === 0) {
    return _readNullTest() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("BOOLEANTEST"), 11) === 0) {
    return _readBooleanTest() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("MERGEACTION"), 11) === 0) {
    return _readMergeAction() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("COERCETODOMAIN"), 14) === 0) {
    return _readCoerceToDomain() as any as Node;
  }
  if (length[0] === 19 && memcmp(token, $("COERCETODOMAINVALUE"), 19) === 0) {
    return _readCoerceToDomainValue() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("SETTODEFAULT"), 12) === 0) {
    return _readSetToDefault() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("CURRENTOFEXPR"), 13) === 0) {
    return _readCurrentOfExpr() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("NEXTVALUEEXPR"), 13) === 0) {
    return _readNextValueExpr() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("INFERENCEELEM"), 13) === 0) {
    return _readInferenceElem() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("RETURNINGEXPR"), 13) === 0) {
    return _readReturningExpr() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("TARGETENTRY"), 11) === 0) {
    return _readTargetEntry() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("RANGETBLREF"), 11) === 0) {
    return _readRangeTblRef() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("JOINEXPR"), 8) === 0) {
    return _readJoinExpr() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("FROMEXPR"), 8) === 0) {
    return _readFromExpr() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("ONCONFLICTEXPR"), 14) === 0) {
    return _readOnConflictExpr() as any as Node;
  }
  if (length[0] === 5 && memcmp(token, $("QUERY"), 5) === 0) {
    return _readQuery() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("TYPENAME"), 8) === 0) {
    return _readTypeName() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("COLUMNREF"), 9) === 0) {
    return _readColumnRef() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("PARAMREF"), 8) === 0) {
    return _readParamRef() as any as Node;
  }
  if (length[0] === 6 && memcmp(token, $("A_EXPR"), 6) === 0) {
    return _readA_Expr() as any as Node;
  }
  if (length[0] === 7 && memcmp(token, $("A_CONST"), 7) === 0) {
    return _readA_Const() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("TYPECAST"), 8) === 0) {
    return _readTypeCast() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("COLLATECLAUSE"), 13) === 0) {
    return _readCollateClause() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("ROLESPEC"), 8) === 0) {
    return _readRoleSpec() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("FUNCCALL"), 8) === 0) {
    return _readFuncCall() as any as Node;
  }
  if (length[0] === 6 && memcmp(token, $("A_STAR"), 6) === 0) {
    return _readA_Star() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("A_INDICES"), 9) === 0) {
    return _readA_Indices() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("A_INDIRECTION"), 13) === 0) {
    return _readA_Indirection() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("A_ARRAYEXPR"), 11) === 0) {
    return _readA_ArrayExpr() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("RESTARGET"), 9) === 0) {
    return _readResTarget() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("MULTIASSIGNREF"), 14) === 0) {
    return _readMultiAssignRef() as any as Node;
  }
  if (length[0] === 6 && memcmp(token, $("SORTBY"), 6) === 0) {
    return _readSortBy() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("WINDOWDEF"), 9) === 0) {
    return _readWindowDef() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("RANGESUBSELECT"), 14) === 0) {
    return _readRangeSubselect() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("RANGEFUNCTION"), 13) === 0) {
    return _readRangeFunction() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("RANGETABLEFUNC"), 14) === 0) {
    return _readRangeTableFunc() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("RANGETABLEFUNCCOL"), 17) === 0) {
    return _readRangeTableFuncCol() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("RANGETABLESAMPLE"), 16) === 0) {
    return _readRangeTableSample() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("COLUMNDEF"), 9) === 0) {
    return _readColumnDef() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("TABLELIKECLAUSE"), 15) === 0) {
    return _readTableLikeClause() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("INDEXELEM"), 9) === 0) {
    return _readIndexElem() as any as Node;
  }
  if (length[0] === 7 && memcmp(token, $("DEFELEM"), 7) === 0) {
    return _readDefElem() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("LOCKINGCLAUSE"), 13) === 0) {
    return _readLockingClause() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("XMLSERIALIZE"), 12) === 0) {
    return _readXmlSerialize() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("PARTITIONELEM"), 13) === 0) {
    return _readPartitionElem() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("PARTITIONSPEC"), 13) === 0) {
    return _readPartitionSpec() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("PARTITIONBOUNDSPEC"), 18) === 0) {
    return _readPartitionBoundSpec() as any as Node;
  }
  if (length[0] === 19 && memcmp(token, $("PARTITIONRANGEDATUM"), 19) === 0) {
    return _readPartitionRangeDatum() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("PARTITIONCMD"), 12) === 0) {
    return _readPartitionCmd() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("RANGETBLENTRY"), 13) === 0) {
    return _readRangeTblEntry() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("RTEPERMISSIONINFO"), 17) === 0) {
    return _readRTEPermissionInfo() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("RANGETBLFUNCTION"), 16) === 0) {
    return _readRangeTblFunction() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("TABLESAMPLECLAUSE"), 17) === 0) {
    return _readTableSampleClause() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("WITHCHECKOPTION"), 15) === 0) {
    return _readWithCheckOption() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("SORTGROUPCLAUSE"), 15) === 0) {
    return _readSortGroupClause() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("GROUPINGSET"), 11) === 0) {
    return _readGroupingSet() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("WINDOWCLAUSE"), 12) === 0) {
    return _readWindowClause() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("ROWMARKCLAUSE"), 13) === 0) {
    return _readRowMarkClause() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("WITHCLAUSE"), 10) === 0) {
    return _readWithClause() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("INFERCLAUSE"), 11) === 0) {
    return _readInferClause() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("ONCONFLICTCLAUSE"), 16) === 0) {
    return _readOnConflictClause() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("CTESEARCHCLAUSE"), 15) === 0) {
    return _readCTESearchClause() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("CTECYCLECLAUSE"), 14) === 0) {
    return _readCTECycleClause() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("COMMONTABLEEXPR"), 15) === 0) {
    return _readCommonTableExpr() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("MERGEWHENCLAUSE"), 15) === 0) {
    return _readMergeWhenClause() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("RETURNINGOPTION"), 15) === 0) {
    return _readReturningOption() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("RETURNINGCLAUSE"), 15) === 0) {
    return _readReturningClause() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("TRIGGERTRANSITION"), 17) === 0) {
    return _readTriggerTransition() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("JSONOUTPUT"), 10) === 0) {
    return _readJsonOutput() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("JSONARGUMENT"), 12) === 0) {
    return _readJsonArgument() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("JSONFUNCEXPR"), 12) === 0) {
    return _readJsonFuncExpr() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("JSONTABLEPATHSPEC"), 17) === 0) {
    return _readJsonTablePathSpec() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("JSONTABLE"), 9) === 0) {
    return _readJsonTable() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("JSONTABLECOLUMN"), 15) === 0) {
    return _readJsonTableColumn() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("JSONKEYVALUE"), 12) === 0) {
    return _readJsonKeyValue() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("JSONPARSEEXPR"), 13) === 0) {
    return _readJsonParseExpr() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("JSONSCALAREXPR"), 14) === 0) {
    return _readJsonScalarExpr() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("JSONSERIALIZEEXPR"), 17) === 0) {
    return _readJsonSerializeExpr() as any as Node;
  }
  if (length[0] === 21 && memcmp(token, $("JSONOBJECTCONSTRUCTOR"), 21) === 0) {
    return _readJsonObjectConstructor() as any as Node;
  }
  if (length[0] === 20 && memcmp(token, $("JSONARRAYCONSTRUCTOR"), 20) === 0) {
    return _readJsonArrayConstructor() as any as Node;
  }
  if (length[0] === 25 && memcmp(token, $("JSONARRAYQUERYCONSTRUCTOR"), 25) === 0) {
    return _readJsonArrayQueryConstructor() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("JSONAGGCONSTRUCTOR"), 18) === 0) {
    return _readJsonAggConstructor() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("JSONOBJECTAGG"), 13) === 0) {
    return _readJsonObjectAgg() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("JSONARRAYAGG"), 12) === 0) {
    return _readJsonArrayAgg() as any as Node;
  }
  if (length[0] === 7 && memcmp(token, $("RAWSTMT"), 7) === 0) {
    return _readRawStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("INSERTSTMT"), 10) === 0) {
    return _readInsertStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("DELETESTMT"), 10) === 0) {
    return _readDeleteStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("UPDATESTMT"), 10) === 0) {
    return _readUpdateStmt() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("MERGESTMT"), 9) === 0) {
    return _readMergeStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("SELECTSTMT"), 10) === 0) {
    return _readSelectStmt() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("SETOPERATIONSTMT"), 16) === 0) {
    return _readSetOperationStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("RETURNSTMT"), 10) === 0) {
    return _readReturnStmt() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("PLASSIGNSTMT"), 12) === 0) {
    return _readPLAssignStmt() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("CREATESCHEMASTMT"), 16) === 0) {
    return _readCreateSchemaStmt() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("ALTERTABLESTMT"), 14) === 0) {
    return _readAlterTableStmt() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("ALTERTABLECMD"), 13) === 0) {
    return _readAlterTableCmd() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("ATALTERCONSTRAINT"), 17) === 0) {
    return _readATAlterConstraint() as any as Node;
  }
  if (length[0] === 19 && memcmp(token, $("REPLICAIDENTITYSTMT"), 19) === 0) {
    return _readReplicaIdentityStmt() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("ALTERCOLLATIONSTMT"), 18) === 0) {
    return _readAlterCollationStmt() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("ALTERDOMAINSTMT"), 15) === 0) {
    return _readAlterDomainStmt() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("GRANTSTMT"), 9) === 0) {
    return _readGrantStmt() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("OBJECTWITHARGS"), 14) === 0) {
    return _readObjectWithArgs() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("ACCESSPRIV"), 10) === 0) {
    return _readAccessPriv() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("GRANTROLESTMT"), 13) === 0) {
    return _readGrantRoleStmt() as any as Node;
  }
  if (length[0] === 26 && memcmp(token, $("ALTERDEFAULTPRIVILEGESSTMT"), 26) === 0) {
    return _readAlterDefaultPrivilegesStmt() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("COPYSTMT"), 8) === 0) {
    return _readCopyStmt() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("VARIABLESETSTMT"), 15) === 0) {
    return _readVariableSetStmt() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("VARIABLESHOWSTMT"), 16) === 0) {
    return _readVariableShowStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("CREATESTMT"), 10) === 0) {
    return _readCreateStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("CONSTRAINT"), 10) === 0) {
    return _readConstraint() as any as Node;
  }
  if (length[0] === 20 && memcmp(token, $("CREATETABLESPACESTMT"), 20) === 0) {
    return _readCreateTableSpaceStmt() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("DROPTABLESPACESTMT"), 18) === 0) {
    return _readDropTableSpaceStmt() as any as Node;
  }
  if (length[0] === 26 && memcmp(token, $("ALTERTABLESPACEOPTIONSSTMT"), 26) === 0) {
    return _readAlterTableSpaceOptionsStmt() as any as Node;
  }
  if (length[0] === 21 && memcmp(token, $("ALTERTABLEMOVEALLSTMT"), 21) === 0) {
    return _readAlterTableMoveAllStmt() as any as Node;
  }
  if (length[0] === 19 && memcmp(token, $("CREATEEXTENSIONSTMT"), 19) === 0) {
    return _readCreateExtensionStmt() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("ALTEREXTENSIONSTMT"), 18) === 0) {
    return _readAlterExtensionStmt() as any as Node;
  }
  if (length[0] === 26 && memcmp(token, $("ALTEREXTENSIONCONTENTSSTMT"), 26) === 0) {
    return _readAlterExtensionContentsStmt() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("CREATEFDWSTMT"), 13) === 0) {
    return _readCreateFdwStmt() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("ALTERFDWSTMT"), 12) === 0) {
    return _readAlterFdwStmt() as any as Node;
  }
  if (length[0] === 23 && memcmp(token, $("CREATEFOREIGNSERVERSTMT"), 23) === 0) {
    return _readCreateForeignServerStmt() as any as Node;
  }
  if (length[0] === 22 && memcmp(token, $("ALTERFOREIGNSERVERSTMT"), 22) === 0) {
    return _readAlterForeignServerStmt() as any as Node;
  }
  if (length[0] === 22 && memcmp(token, $("CREATEFOREIGNTABLESTMT"), 22) === 0) {
    return _readCreateForeignTableStmt() as any as Node;
  }
  if (length[0] === 21 && memcmp(token, $("CREATEUSERMAPPINGSTMT"), 21) === 0) {
    return _readCreateUserMappingStmt() as any as Node;
  }
  if (length[0] === 20 && memcmp(token, $("ALTERUSERMAPPINGSTMT"), 20) === 0) {
    return _readAlterUserMappingStmt() as any as Node;
  }
  if (length[0] === 19 && memcmp(token, $("DROPUSERMAPPINGSTMT"), 19) === 0) {
    return _readDropUserMappingStmt() as any as Node;
  }
  if (length[0] === 23 && memcmp(token, $("IMPORTFOREIGNSCHEMASTMT"), 23) === 0) {
    return _readImportForeignSchemaStmt() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("CREATEPOLICYSTMT"), 16) === 0) {
    return _readCreatePolicyStmt() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("ALTERPOLICYSTMT"), 15) === 0) {
    return _readAlterPolicyStmt() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("CREATEAMSTMT"), 12) === 0) {
    return _readCreateAmStmt() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("CREATETRIGSTMT"), 14) === 0) {
    return _readCreateTrigStmt() as any as Node;
  }
  if (length[0] === 19 && memcmp(token, $("CREATEEVENTTRIGSTMT"), 19) === 0) {
    return _readCreateEventTrigStmt() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("ALTEREVENTTRIGSTMT"), 18) === 0) {
    return _readAlterEventTrigStmt() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("CREATEPLANGSTMT"), 15) === 0) {
    return _readCreatePLangStmt() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("CREATEROLESTMT"), 14) === 0) {
    return _readCreateRoleStmt() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("ALTERROLESTMT"), 13) === 0) {
    return _readAlterRoleStmt() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("ALTERROLESETSTMT"), 16) === 0) {
    return _readAlterRoleSetStmt() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("DROPROLESTMT"), 12) === 0) {
    return _readDropRoleStmt() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("CREATESEQSTMT"), 13) === 0) {
    return _readCreateSeqStmt() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("ALTERSEQSTMT"), 12) === 0) {
    return _readAlterSeqStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("DEFINESTMT"), 10) === 0) {
    return _readDefineStmt() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("CREATEDOMAINSTMT"), 16) === 0) {
    return _readCreateDomainStmt() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("CREATEOPCLASSSTMT"), 17) === 0) {
    return _readCreateOpClassStmt() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("CREATEOPCLASSITEM"), 17) === 0) {
    return _readCreateOpClassItem() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("CREATEOPFAMILYSTMT"), 18) === 0) {
    return _readCreateOpFamilyStmt() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("ALTEROPFAMILYSTMT"), 17) === 0) {
    return _readAlterOpFamilyStmt() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("DROPSTMT"), 8) === 0) {
    return _readDropStmt() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("TRUNCATESTMT"), 12) === 0) {
    return _readTruncateStmt() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("COMMENTSTMT"), 11) === 0) {
    return _readCommentStmt() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("SECLABELSTMT"), 12) === 0) {
    return _readSecLabelStmt() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("DECLARECURSORSTMT"), 17) === 0) {
    return _readDeclareCursorStmt() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("CLOSEPORTALSTMT"), 15) === 0) {
    return _readClosePortalStmt() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("FETCHSTMT"), 9) === 0) {
    return _readFetchStmt() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("INDEXSTMT"), 9) === 0) {
    return _readIndexStmt() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("CREATESTATSSTMT"), 15) === 0) {
    return _readCreateStatsStmt() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("STATSELEM"), 9) === 0) {
    return _readStatsElem() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("ALTERSTATSSTMT"), 14) === 0) {
    return _readAlterStatsStmt() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("CREATEFUNCTIONSTMT"), 18) === 0) {
    return _readCreateFunctionStmt() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("FUNCTIONPARAMETER"), 17) === 0) {
    return _readFunctionParameter() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("ALTERFUNCTIONSTMT"), 17) === 0) {
    return _readAlterFunctionStmt() as any as Node;
  }
  if (length[0] === 6 && memcmp(token, $("DOSTMT"), 6) === 0) {
    return _readDoStmt() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("CALLSTMT"), 8) === 0) {
    return _readCallStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("RENAMESTMT"), 10) === 0) {
    return _readRenameStmt() as any as Node;
  }
  if (length[0] === 22 && memcmp(token, $("ALTEROBJECTDEPENDSSTMT"), 22) === 0) {
    return _readAlterObjectDependsStmt() as any as Node;
  }
  if (length[0] === 21 && memcmp(token, $("ALTEROBJECTSCHEMASTMT"), 21) === 0) {
    return _readAlterObjectSchemaStmt() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("ALTEROWNERSTMT"), 14) === 0) {
    return _readAlterOwnerStmt() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("ALTEROPERATORSTMT"), 17) === 0) {
    return _readAlterOperatorStmt() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("ALTERTYPESTMT"), 13) === 0) {
    return _readAlterTypeStmt() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("RULESTMT"), 8) === 0) {
    return _readRuleStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("NOTIFYSTMT"), 10) === 0) {
    return _readNotifyStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("LISTENSTMT"), 10) === 0) {
    return _readListenStmt() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("UNLISTENSTMT"), 12) === 0) {
    return _readUnlistenStmt() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("TRANSACTIONSTMT"), 15) === 0) {
    return _readTransactionStmt() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("COMPOSITETYPESTMT"), 17) === 0) {
    return _readCompositeTypeStmt() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("CREATEENUMSTMT"), 14) === 0) {
    return _readCreateEnumStmt() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("CREATERANGESTMT"), 15) === 0) {
    return _readCreateRangeStmt() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("ALTERENUMSTMT"), 13) === 0) {
    return _readAlterEnumStmt() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("VIEWSTMT"), 8) === 0) {
    return _readViewStmt() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("LOADSTMT"), 8) === 0) {
    return _readLoadStmt() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("CREATEDBSTMT"), 12) === 0) {
    return _readCreatedbStmt() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("ALTERDATABASESTMT"), 17) === 0) {
    return _readAlterDatabaseStmt() as any as Node;
  }
  if (length[0] === 28 && memcmp(token, $("ALTERDATABASEREFRESHCOLLSTMT"), 28) === 0) {
    return _readAlterDatabaseRefreshCollStmt() as any as Node;
  }
  if (length[0] === 20 && memcmp(token, $("ALTERDATABASESETSTMT"), 20) === 0) {
    return _readAlterDatabaseSetStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("DROPDBSTMT"), 10) === 0) {
    return _readDropdbStmt() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("ALTERSYSTEMSTMT"), 15) === 0) {
    return _readAlterSystemStmt() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("VACUUMSTMT"), 10) === 0) {
    return _readVacuumStmt() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("VACUUMRELATION"), 14) === 0) {
    return _readVacuumRelation() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("REPACKSTMT"), 10) === 0) {
    return _readRepackStmt() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("EXPLAINSTMT"), 11) === 0) {
    return _readExplainStmt() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("CREATETABLEASSTMT"), 17) === 0) {
    return _readCreateTableAsStmt() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("REFRESHMATVIEWSTMT"), 18) === 0) {
    return _readRefreshMatViewStmt() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("CHECKPOINTSTMT"), 14) === 0) {
    return _readCheckPointStmt() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("DISCARDSTMT"), 11) === 0) {
    return _readDiscardStmt() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("LOCKSTMT"), 8) === 0) {
    return _readLockStmt() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("CONSTRAINTSSETSTMT"), 18) === 0) {
    return _readConstraintsSetStmt() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("REINDEXSTMT"), 11) === 0) {
    return _readReindexStmt() as any as Node;
  }
  if (length[0] === 20 && memcmp(token, $("CREATECONVERSIONSTMT"), 20) === 0) {
    return _readCreateConversionStmt() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("CREATECASTSTMT"), 14) === 0) {
    return _readCreateCastStmt() as any as Node;
  }
  if (length[0] === 19 && memcmp(token, $("CREATETRANSFORMSTMT"), 19) === 0) {
    return _readCreateTransformStmt() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("PREPARESTMT"), 11) === 0) {
    return _readPrepareStmt() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("EXECUTESTMT"), 11) === 0) {
    return _readExecuteStmt() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("DEALLOCATESTMT"), 14) === 0) {
    return _readDeallocateStmt() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("DROPOWNEDSTMT"), 13) === 0) {
    return _readDropOwnedStmt() as any as Node;
  }
  if (length[0] === 17 && memcmp(token, $("REASSIGNOWNEDSTMT"), 17) === 0) {
    return _readReassignOwnedStmt() as any as Node;
  }
  if (length[0] === 21 && memcmp(token, $("ALTERTSDICTIONARYSTMT"), 21) === 0) {
    return _readAlterTSDictionaryStmt() as any as Node;
  }
  if (length[0] === 24 && memcmp(token, $("ALTERTSCONFIGURATIONSTMT"), 24) === 0) {
    return _readAlterTSConfigurationStmt() as any as Node;
  }
  if (length[0] === 16 && memcmp(token, $("PUBLICATIONTABLE"), 16) === 0) {
    return _readPublicationTable() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("PUBLICATIONOBJSPEC"), 18) === 0) {
    return _readPublicationObjSpec() as any as Node;
  }
  if (length[0] === 21 && memcmp(token, $("PUBLICATIONALLOBJSPEC"), 21) === 0) {
    return _readPublicationAllObjSpec() as any as Node;
  }
  if (length[0] === 21 && memcmp(token, $("CREATEPUBLICATIONSTMT"), 21) === 0) {
    return _readCreatePublicationStmt() as any as Node;
  }
  if (length[0] === 20 && memcmp(token, $("ALTERPUBLICATIONSTMT"), 20) === 0) {
    return _readAlterPublicationStmt() as any as Node;
  }
  if (length[0] === 22 && memcmp(token, $("CREATESUBSCRIPTIONSTMT"), 22) === 0) {
    return _readCreateSubscriptionStmt() as any as Node;
  }
  if (length[0] === 21 && memcmp(token, $("ALTERSUBSCRIPTIONSTMT"), 21) === 0) {
    return _readAlterSubscriptionStmt() as any as Node;
  }
  if (length[0] === 20 && memcmp(token, $("DROPSUBSCRIPTIONSTMT"), 20) === 0) {
    return _readDropSubscriptionStmt() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("WAITSTMT"), 8) === 0) {
    return _readWaitStmt() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("GROUPBYORDERING"), 15) === 0) {
    return _readGroupByOrdering() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("PLACEHOLDERVAR"), 14) === 0) {
    return _readPlaceHolderVar() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("APPENDRELINFO"), 13) === 0) {
    return _readAppendRelInfo() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("PLANNEDSTMT"), 11) === 0) {
    return _readPlannedStmt() as any as Node;
  }
  if (length[0] === 6 && memcmp(token, $("RESULT"), 6) === 0) {
    return _readResult() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("PROJECTSET"), 10) === 0) {
    return _readProjectSet() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("MODIFYTABLE"), 11) === 0) {
    return _readModifyTable() as any as Node;
  }
  if (length[0] === 6 && memcmp(token, $("APPEND"), 6) === 0) {
    return _readAppend() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("MERGEAPPEND"), 11) === 0) {
    return _readMergeAppend() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("RECURSIVEUNION"), 14) === 0) {
    return _readRecursiveUnion() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("BITMAPAND"), 9) === 0) {
    return _readBitmapAnd() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("BITMAPOR"), 8) === 0) {
    return _readBitmapOr() as any as Node;
  }
  if (length[0] === 7 && memcmp(token, $("SEQSCAN"), 7) === 0) {
    return _readSeqScan() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("SAMPLESCAN"), 10) === 0) {
    return _readSampleScan() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("INDEXSCAN"), 9) === 0) {
    return _readIndexScan() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("INDEXONLYSCAN"), 13) === 0) {
    return _readIndexOnlyScan() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("BITMAPINDEXSCAN"), 15) === 0) {
    return _readBitmapIndexScan() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("BITMAPHEAPSCAN"), 14) === 0) {
    return _readBitmapHeapScan() as any as Node;
  }
  if (length[0] === 7 && memcmp(token, $("TIDSCAN"), 7) === 0) {
    return _readTidScan() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("TIDRANGESCAN"), 12) === 0) {
    return _readTidRangeScan() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("SUBQUERYSCAN"), 12) === 0) {
    // keep compiler quiet
    return _readSubqueryScan() as any as Node;
  }
  if (length[0] === 12 && memcmp(token, $("FUNCTIONSCAN"), 12) === 0) {
    return _readFunctionScan() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("VALUESSCAN"), 10) === 0) {
    // readDatum
    //
    // Given a string representation of a constant, recreate the appropriate
    // Datum.  The string representation embeds length info, but not byValue,
    // so we must be told that.
    return _readValuesScan() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("TABLEFUNCSCAN"), 13) === 0) {
    return _readTableFuncScan() as any as Node;
  }
  if (length[0] === 7 && memcmp(token, $("CTESCAN"), 7) === 0) {
    return _readCteScan() as any as Node;
  }
  if (length[0] === 19 && memcmp(token, $("NAMEDTUPLESTORESCAN"), 19) === 0) {
    return _readNamedTuplestoreScan() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("WORKTABLESCAN"), 13) === 0) {
    return _readWorkTableScan() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("FOREIGNSCAN"), 11) === 0) {
    return _readForeignScan() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("CUSTOMSCAN"), 10) === 0) {
    return _readCustomScan() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("NESTLOOP"), 8) === 0) {
    return _readNestLoop() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("NESTLOOPPARAM"), 13) === 0) {
    // read the actual length of the value
    return _readNestLoopParam() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("MERGEJOIN"), 9) === 0) {
    return _readMergeJoin() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("HASHJOIN"), 8) === 0) {
    return _readHashJoin() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("MATERIAL"), 8) === 0) {
    // read the '['
    return _readMaterial() as any as Node;
  }
  if (length[0] === 7 && memcmp(token, $("MEMOIZE"), 7) === 0) {
    return _readMemoize() as any as Node;
  }
  if (length[0] === 4 && memcmp(token, $("SORT"), 4) === 0) {
    return _readSort() as any as Node;
  }
  if (length[0] === 15 && memcmp(token, $("INCREMENTALSORT"), 15) === 0) {
    return _readIncrementalSort() as any as Node;
  }
  if (length[0] === 5 && memcmp(token, $("GROUP"), 5) === 0) {
    return _readGroup() as any as Node;
  }
  if (length[0] === 3 && memcmp(token, $("AGG"), 3) === 0) {
    return _readAgg() as any as Node;
  }
  if (length[0] === 9 && memcmp(token, $("WINDOWAGG"), 9) === 0) {
    return _readWindowAgg() as any as Node;
  }
  if (length[0] === 6 && memcmp(token, $("UNIQUE"), 6) === 0) {
    return _readUnique() as any as Node;
  }
  if (length[0] === 6 && memcmp(token, $("GATHER"), 6) === 0) {
    return _readGather() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("GATHERMERGE"), 11) === 0) {
    return _readGatherMerge() as any as Node;
  }
  if (length[0] === 4 && memcmp(token, $("HASH"), 4) === 0) {
    return _readHash() as any as Node;
  }
  if (length[0] === 5 && memcmp(token, $("SETOP"), 5) === 0) {
    return _readSetOp() as any as Node;
  }
  if (length[0] === 8 && memcmp(token, $("LOCKROWS"), 8) === 0) {
    return _readLockRows() as any as Node;
  }
  if (length[0] === 5 && memcmp(token, $("LIMIT"), 5) === 0) {
    return _readLimit() as any as Node;
  }
  if (length[0] === 11 && memcmp(token, $("PLANROWMARK"), 11) === 0) {
    return _readPlanRowMark() as any as Node;
  }
  if (length[0] === 18 && memcmp(token, $("PARTITIONPRUNEINFO"), 18) === 0) {
    // read the ']'
    return _readPartitionPruneInfo() as any as Node;
  }
  if (length[0] === 23 && memcmp(token, $("PARTITIONEDRELPRUNEINFO"), 23) === 0) {
    return _readPartitionedRelPruneInfo() as any as Node;
  }
  if (length[0] === 20 && memcmp(token, $("PARTITIONPRUNESTEPOP"), 20) === 0) {
    return _readPartitionPruneStepOp() as any as Node;
  }
  if (length[0] === 25 && memcmp(token, $("PARTITIONPRUNESTEPCOMBINE"), 25) === 0) {
    return _readPartitionPruneStepCombine() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("PLANINVALITEM"), 13) === 0) {
    // common implementation for scalar-array-reading functions
    //
    // The data format is either "<>" for a NULL pointer (in which case numCols
    // is ignored) or "(item item item)" where the number of items must equal
    // numCols.  The convfunc must be okay with stopping at whitespace or a
    // right parenthesis, since pg_strtok won't null-terminate the token.
    return _readPlanInvalItem() as any as Node;
  }
  if (length[0] === 13 && memcmp(token, $("SUBPLANRTINFO"), 13) === 0) {
    return _readSubPlanRTInfo() as any as Node;
  }
  if (length[0] === 10 && memcmp(token, $("ELIDEDNODE"), 10) === 0) {
    return _readElidedNode() as any as Node;
  }
  if (length[0] === 14 && memcmp(token, $("EXTENSIBLENODE"), 14) === 0) {
    return _readExtensibleNode() as any as Node;
  }
  throw elog(21, $c, 585, 'parseNodeString')("badly formatted node string \"%.32s\"...", token);
  return null;
}

export function readDatum(typbyval: boolean): Datum {
  let length: number = 0;
  const tokenLength = [0];
  let token: Ptr = null;
  const res: Datum[] = [0];
  let s: Ptr = null;
  token = pg_strtok(tokenLength);
  length = strtoul(token, null, 10) >>> 0;
  token = pg_strtok(tokenLength);
  if (token === null || token.$m.i8[token.$o] !== 91 /* '[' */) {
    throw elog(21, $c, 614, 'readDatum')("expected \"[\" to start datum, but got \"%s\"; length = %zu", token ? token : $("[NULL]"), length);
  }
  if (typbyval) {
    if (length > 8) {
      throw elog(21, $c, 620, 'readDatum')("byval datum but length = %zu", length);
    }
    res[0] = 0;
    s = palloc(8);
    for (let i: number = 0; i < 8; i++) {
      token = pg_strtok(tokenLength);
      s.$m.i8[s.$o + i] = toInt8(atoi(token));
    }
  } else if (length <= 0) {
    res[0] = 0;
  } else {
    s = palloc(length);
    for (let i: number = 0; i < length; i++) {
      token = pg_strtok(tokenLength);
      s.$m.i8[s.$o + i] = toInt8(atoi(token));
    }
    res[0] = s ?? 0;
  }
  token = pg_strtok(tokenLength);
  if (token === null || token.$m.i8[token.$o] !== 93 /* ']' */) {
    throw elog(21, $c, 644, 'readDatum')("expected \"]\" to end datum, but got \"%s\"; length = %zu", token ? token : $("[NULL]"), length);
  }
  return typbyval ? getDatum8(s, length) : res[0];
}

// it was "<>", so return NULL pointer

/**
 * Note: these functions are exported in nodes.h for possible use by
 * extensions, so don't mess too much with their names or API.
 */
export function readAttrNumberCols(numCols: number): Arr<number> {
  let vals: Arr<number> = null;
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  if (token === null) {
    throw elog(21, $c, 689, 'readAttrNumberCols')("incomplete scalar array");
  }
  if (length[0] === 0) {
    return null;
  }
  if (length[0] !== 1 || token.$m.i8[token.$o] !== 40 /* '(' */) {
    throw elog(21, $c, 689, 'readAttrNumberCols')("unrecognized token: \"%.*s\"", length[0], token);
  }
  vals = numbers(Int16Array, numCols);
  for (let i: number = 0; i < numCols; i++) {
    token = pg_strtok(length);
    if (token === null || token.$m.i8[token.$o] === 41 /* ')' */) {
      throw elog(21, $c, 689, 'readAttrNumberCols')("incomplete scalar array");
    }
    vals[i] = toInt16(atoi(token));
  }
  token = pg_strtok(length);
  if (token === null || length[0] !== 1 || token.$m.i8[token.$o] !== 41 /* ')' */) {
    throw elog(21, $c, 689, 'readAttrNumberCols')("incomplete scalar array");
  }
  return vals;
}

export function readOidCols(numCols: number): Arr<Oid> {
  let vals: Arr<Oid> = null;
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  if (token === null) {
    throw elog(21, $c, 690, 'readOidCols')("incomplete scalar array");
  }
  if (length[0] === 0) {
    return null;
  }
  if (length[0] !== 1 || token.$m.i8[token.$o] !== 40 /* '(' */) {
    throw elog(21, $c, 690, 'readOidCols')("unrecognized token: \"%.*s\"", length[0], token);
  }
  vals = numbers(Uint32Array, numCols);
  for (let i: number = 0; i < numCols; i++) {
    token = pg_strtok(length);
    if (token === null || token.$m.i8[token.$o] === 41 /* ')' */) {
      throw elog(21, $c, 690, 'readOidCols')("incomplete scalar array");
    }
    vals[i] = strtoul(token, null, 10) >>> 0;
  }
  token = pg_strtok(length);
  if (token === null || length[0] !== 1 || token.$m.i8[token.$o] !== 41 /* ')' */) {
    throw elog(21, $c, 690, 'readOidCols')("incomplete scalar array");
  }
  return vals;
}

// outfuncs.c has writeIndexCols, but we don't yet need that here

/** READ_SCALAR_ARRAY(readIndexCols, Index, atoui) */
export function readIntCols(numCols: number): Arr<number> {
  let vals: Arr<number> = null;
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  if (token === null) {
    throw elog(21, $c, 693, 'readIntCols')("incomplete scalar array");
  }
  if (length[0] === 0) {
    return null;
  }
  if (length[0] !== 1 || token.$m.i8[token.$o] !== 40 /* '(' */) {
    throw elog(21, $c, 693, 'readIntCols')("unrecognized token: \"%.*s\"", length[0], token);
  }
  vals = numbers(Int32Array, numCols);
  for (let i: number = 0; i < numCols; i++) {
    token = pg_strtok(length);
    if (token === null || token.$m.i8[token.$o] === 41 /* ')' */) {
      throw elog(21, $c, 693, 'readIntCols')("incomplete scalar array");
    }
    vals[i] = atoi(token);
  }
  token = pg_strtok(length);
  if (token === null || length[0] !== 1 || token.$m.i8[token.$o] !== 41 /* ')' */) {
    throw elog(21, $c, 693, 'readIntCols')("incomplete scalar array");
  }
  return vals;
}

export function readBoolCols(numCols: number): Arr<boolean> {
  let vals: Arr<boolean> = null;
  let token: Ptr = null;
  const length = [0];
  token = pg_strtok(length);
  if (token === null) {
    throw elog(21, $c, 694, 'readBoolCols')("incomplete scalar array");
  }
  if (length[0] === 0) {
    return null;
  }
  if (length[0] !== 1 || token.$m.i8[token.$o] !== 40 /* '(' */) {
    throw elog(21, $c, 694, 'readBoolCols')("unrecognized token: \"%.*s\"", length[0], token);
  }
  vals = newArray(numCols, false);
  for (let i: number = 0; i < numCols; i++) {
    token = pg_strtok(length);
    if (token === null || token.$m.i8[token.$o] === 41 /* ')' */) {
      throw elog(21, $c, 694, 'readBoolCols')("incomplete scalar array");
    }
    vals[i] = (token.$m.i8[token.$o] === 116 /* 't' */ ? 1 : 0) !== 0;
  }
  token = pg_strtok(length);
  if (token === null || length[0] !== 1 || token.$m.i8[token.$o] !== 41 /* ')' */) {
    throw elog(21, $c, 694, 'readBoolCols')("incomplete scalar array");
  }
  return vals;
}
