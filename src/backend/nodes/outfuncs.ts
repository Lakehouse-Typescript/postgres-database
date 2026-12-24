// outfuncs.c
//   Output functions for Postgres tree nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/nodes/outfuncs.c
import { bms_next_member } from './bitmapset.ts';
import { GetExtensibleNodeMethods } from './extensible.ts';
import { datumGetSize } from '../utils/adt/datum.ts';
import { double_to_shortest_decimal_buf } from '../../common/d2s.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { T_ATAlterConstraint, T_A_ArrayExpr, T_A_Const, T_A_Expr, T_A_Indices, T_A_Indirection, T_A_Star, T_AccessPriv, T_Agg, T_AggClauseInfo, T_AggInfo, T_AggPath, T_AggTransInfo, T_Aggref, T_Alias, T_AlterCollationStmt, T_AlterDatabaseRefreshCollStmt, T_AlterDatabaseSetStmt, T_AlterDatabaseStmt, T_AlterDefaultPrivilegesStmt, T_AlterDomainStmt, T_AlterEnumStmt, T_AlterEventTrigStmt, T_AlterExtensionContentsStmt, T_AlterExtensionStmt, T_AlterFdwStmt, T_AlterForeignServerStmt, T_AlterFunctionStmt, T_AlterObjectDependsStmt, T_AlterObjectSchemaStmt, T_AlterOpFamilyStmt, T_AlterOperatorStmt, T_AlterOwnerStmt, T_AlterPolicyStmt, T_AlterPublicationStmt, T_AlterRoleSetStmt, T_AlterRoleStmt, T_AlterSeqStmt, T_AlterStatsStmt, T_AlterSubscriptionStmt, T_AlterSystemStmt, T_AlterTSConfigurationStmt, T_AlterTSDictionaryStmt, T_AlterTableCmd, T_AlterTableMoveAllStmt, T_AlterTableSpaceOptionsStmt, T_AlterTableStmt, T_AlterTypeStmt, T_AlterUserMappingStmt, T_AlternativeSubPlan, T_Append, T_AppendPath, T_AppendRelInfo, T_ArrayCoerceExpr, T_ArrayExpr, T_BitString, T_BitmapAnd, T_BitmapAndPath, T_BitmapHeapPath, T_BitmapHeapScan, T_BitmapIndexScan, T_BitmapOr, T_BitmapOrPath, T_Bitmapset, T_BoolExpr, T_Boolean, T_BooleanTest, T_CTECycleClause, T_CTESearchClause, T_CallStmt, T_CaseExpr, T_CaseTestExpr, T_CaseWhen, T_CheckPointStmt, T_ClosePortalStmt, T_CoalesceExpr, T_CoerceToDomain, T_CoerceToDomainValue, T_CoerceViaIO, T_CollateClause, T_CollateExpr, T_ColumnDef, T_ColumnRef, T_CommentStmt, T_CommonTableExpr, T_CompositeTypeStmt, T_Const, T_Constraint, T_ConstraintsSetStmt, T_ConvertRowtypeExpr, T_CopyStmt, T_CreateAmStmt, T_CreateCastStmt, T_CreateConversionStmt, T_CreateDomainStmt, T_CreateEnumStmt, T_CreateEventTrigStmt, T_CreateExtensionStmt, T_CreateFdwStmt, T_CreateForeignServerStmt, T_CreateForeignTableStmt, T_CreateFunctionStmt, T_CreateOpClassItem, T_CreateOpClassStmt, T_CreateOpFamilyStmt, T_CreatePLangStmt, T_CreatePolicyStmt, T_CreatePublicationStmt, T_CreateRangeStmt, T_CreateRoleStmt, T_CreateSchemaStmt, T_CreateSeqStmt, T_CreateStatsStmt, T_CreateStmt, T_CreateSubscriptionStmt, T_CreateTableAsStmt, T_CreateTableSpaceStmt, T_CreateTransformStmt, T_CreateTrigStmt, T_CreateUserMappingStmt, T_CreatedbStmt, T_CteScan, T_CurrentOfExpr, T_CustomPath, T_CustomScan, T_DeallocateStmt, T_DeclareCursorStmt, T_DefElem, T_DefineStmt, T_DeleteStmt, T_DiscardStmt, T_DistinctExpr, T_DoStmt, T_DropOwnedStmt, T_DropRoleStmt, T_DropStmt, T_DropSubscriptionStmt, T_DropTableSpaceStmt, T_DropUserMappingStmt, T_DropdbStmt, T_ElidedNode, T_EquivalenceClass, T_EquivalenceMember, T_ExecuteStmt, T_ExplainStmt, T_ExtensibleNode, T_FetchStmt, T_FieldSelect, T_FieldStore, T_Float, T_ForeignKeyCacheInfo, T_ForeignKeyOptInfo, T_ForeignPath, T_ForeignScan, T_FromExpr, T_FuncCall, T_FuncExpr, T_FunctionParameter, T_FunctionScan, T_Gather, T_GatherMerge, T_GatherMergePath, T_GatherPath, T_GrantRoleStmt, T_GrantStmt, T_Group, T_GroupByOrdering, T_GroupPath, T_GroupResultPath, T_GroupingExprInfo, T_GroupingFunc, T_GroupingSet, T_GroupingSetData, T_GroupingSetsPath, T_Hash, T_HashJoin, T_HashPath, T_ImportForeignSchemaStmt, T_IncrementalSort, T_IncrementalSortPath, T_IndexClause, T_IndexElem, T_IndexOnlyScan, T_IndexOptInfo, T_IndexPath, T_IndexScan, T_IndexStmt, T_InferClause, T_InferenceElem, T_InsertStmt, T_IntList, T_Integer, T_IntoClause, T_JoinDomain, T_JoinExpr, T_JsonAggConstructor, T_JsonArgument, T_JsonArrayAgg, T_JsonArrayConstructor, T_JsonArrayQueryConstructor, T_JsonBehavior, T_JsonConstructorExpr, T_JsonExpr, T_JsonFormat, T_JsonFuncExpr, T_JsonIsPredicate, T_JsonKeyValue, T_JsonObjectAgg, T_JsonObjectConstructor, T_JsonOutput, T_JsonParseExpr, T_JsonReturning, T_JsonScalarExpr, T_JsonSerializeExpr, T_JsonTable, T_JsonTableColumn, T_JsonTablePath, T_JsonTablePathScan, T_JsonTablePathSpec, T_JsonTableSiblingJoin, T_JsonValueExpr, T_Limit, T_LimitPath, T_List, T_ListenStmt, T_LoadStmt, T_LockRows, T_LockRowsPath, T_LockStmt, T_LockingClause, T_Material, T_MaterialPath, T_Memoize, T_MemoizePath, T_MergeAction, T_MergeAppend, T_MergeAppendPath, T_MergeJoin, T_MergePath, T_MergeStmt, T_MergeSupportFunc, T_MergeWhenClause, T_MinMaxAggInfo, T_MinMaxAggPath, T_MinMaxExpr, T_ModifyTable, T_ModifyTablePath, T_MultiAssignRef, T_NamedArgExpr, T_NamedTuplestoreScan, T_NestLoop, T_NestLoopParam, T_NestPath, T_NextValueExpr, T_NotifyStmt, T_NullIfExpr, T_NullTest, T_ObjectWithArgs, T_OidList, T_OnConflictClause, T_OnConflictExpr, T_OpExpr, T_OuterJoinClauseInfo, T_PLAssignStmt, T_Param, T_ParamPathInfo, T_ParamRef, T_PartitionBoundSpec, T_PartitionCmd, T_PartitionElem, T_PartitionPruneInfo, T_PartitionPruneStepCombine, T_PartitionPruneStepOp, T_PartitionRangeDatum, T_PartitionSpec, T_PartitionedRelPruneInfo, T_Path, T_PathKey, T_PathTarget, T_PlaceHolderInfo, T_PlaceHolderVar, T_PlanInvalItem, T_PlanRowMark, T_PlannedStmt, T_PlannerGlobal, T_PlannerInfo, T_PlannerParamItem, T_PrepareStmt, T_ProjectSet, T_ProjectSetPath, T_ProjectionPath, T_PublicationAllObjSpec, T_PublicationObjSpec, T_PublicationTable, T_Query, T_RTEPermissionInfo, T_RangeFunction, T_RangeSubselect, T_RangeTableFunc, T_RangeTableFuncCol, T_RangeTableSample, T_RangeTblEntry, T_RangeTblFunction, T_RangeTblRef, T_RangeVar, T_RawStmt, T_ReassignOwnedStmt, T_RecursiveUnion, T_RecursiveUnionPath, T_RefreshMatViewStmt, T_ReindexStmt, T_RelAggInfo, T_RelOptInfo, T_RelabelType, T_RenameStmt, T_RepackStmt, T_ReplicaIdentityStmt, T_ResTarget, T_RestrictInfo, T_Result, T_ReturnStmt, T_ReturningClause, T_ReturningExpr, T_ReturningOption, T_RoleSpec, T_RollupData, T_RowCompareExpr, T_RowExpr, T_RowIdentityVarInfo, T_RowMarkClause, T_RuleStmt, T_SQLValueFunction, T_SampleScan, T_ScalarArrayOpExpr, T_SecLabelStmt, T_SelectStmt, T_SeqScan, T_SetOp, T_SetOpPath, T_SetOperationStmt, T_SetToDefault, T_Sort, T_SortBy, T_SortGroupClause, T_SortPath, T_SpecialJoinInfo, T_StatisticExtInfo, T_StatsElem, T_String, T_SubLink, T_SubPlan, T_SubPlanRTInfo, T_SubqueryScan, T_SubqueryScanPath, T_SubscriptingRef, T_TableFunc, T_TableFuncScan, T_TableLikeClause, T_TableSampleClause, T_TargetEntry, T_TidPath, T_TidRangePath, T_TidRangeScan, T_TidScan, T_TransactionStmt, T_TriggerTransition, T_TruncateStmt, T_TypeCast, T_TypeName, T_Unique, T_UniquePath, T_UniqueRelInfo, T_UnlistenStmt, T_UpdateStmt, T_VacuumRelation, T_VacuumStmt, T_ValuesScan, T_Var, T_VariableSetStmt, T_VariableShowStmt, T_ViewStmt, T_WaitStmt, T_WindowAgg, T_WindowAggPath, T_WindowClause, T_WindowDef, T_WindowFunc, T_WindowFuncRunCondition, T_WithCheckOption, T_WithClause, T_WorkTableScan, T_XidList, T_XmlExpr, T_XmlSerialize } from '../../include/nodes/nodes.ts';
import { AEXPR_BETWEEN, AEXPR_BETWEEN_SYM, AEXPR_DISTINCT, AEXPR_ILIKE, AEXPR_IN, AEXPR_LIKE, AEXPR_NOT_BETWEEN, AEXPR_NOT_BETWEEN_SYM, AEXPR_NOT_DISTINCT, AEXPR_NULLIF, AEXPR_OP, AEXPR_OP_ALL, AEXPR_OP_ANY, AEXPR_SIMILAR, RTE_CTE, RTE_FUNCTION, RTE_GROUP, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, lnext } from '../../include/nodes/pg_list.inline.ts';
import { AND_EXPR, NOT_EXPR, OR_EXPR } from '../../include/nodes/primnodes.ts';
import { _ISdigit } from '../../include/system.ts';
import { $, Arr, Datum, Ptr, bytesOf, memOf, newBytes, offOf } from '../../runtime/c.ts';
import { DatumGetPointer, datumBytes } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { __ctype_b_loc } from '../../runtime/libc.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { Index } from '../../include/c.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { ExtensibleNode, ExtensibleNodeMethods } from '../../include/nodes/extensible.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ATAlterConstraint, A_ArrayExpr, A_Const, A_Expr, A_Indices, A_Indirection, A_Star, AccessPriv, AlterCollationStmt, AlterDatabaseRefreshCollStmt, AlterDatabaseSetStmt, AlterDatabaseStmt, AlterDefaultPrivilegesStmt, AlterDomainStmt, AlterEnumStmt, AlterEventTrigStmt, AlterExtensionContentsStmt, AlterExtensionStmt, AlterFdwStmt, AlterForeignServerStmt, AlterFunctionStmt, AlterObjectDependsStmt, AlterObjectSchemaStmt, AlterOpFamilyStmt, AlterOperatorStmt, AlterOwnerStmt, AlterPolicyStmt, AlterPublicationStmt, AlterRoleSetStmt, AlterRoleStmt, AlterSeqStmt, AlterStatsStmt, AlterSubscriptionStmt, AlterSystemStmt, AlterTSConfigurationStmt, AlterTSDictionaryStmt, AlterTableCmd, AlterTableMoveAllStmt, AlterTableSpaceOptionsStmt, AlterTableStmt, AlterTypeStmt, AlterUserMappingStmt, CTECycleClause, CTESearchClause, CallStmt, CheckPointStmt, ClosePortalStmt, CollateClause, ColumnDef, ColumnRef, CommentStmt, CommonTableExpr, CompositeTypeStmt, Constraint, ConstraintsSetStmt, CopyStmt, CreateAmStmt, CreateCastStmt, CreateConversionStmt, CreateDomainStmt, CreateEnumStmt, CreateEventTrigStmt, CreateExtensionStmt, CreateFdwStmt, CreateForeignServerStmt, CreateForeignTableStmt, CreateFunctionStmt, CreateOpClassItem, CreateOpClassStmt, CreateOpFamilyStmt, CreatePLangStmt, CreatePolicyStmt, CreatePublicationStmt, CreateRangeStmt, CreateRoleStmt, CreateSchemaStmt, CreateSeqStmt, CreateStatsStmt, CreateStmt, CreateSubscriptionStmt, CreateTableAsStmt, CreateTableSpaceStmt, CreateTransformStmt, CreateTrigStmt, CreateUserMappingStmt, CreatedbStmt, DeallocateStmt, DeclareCursorStmt, DefElem, DefineStmt, DeleteStmt, DiscardStmt, DoStmt, DropOwnedStmt, DropRoleStmt, DropStmt, DropSubscriptionStmt, DropTableSpaceStmt, DropUserMappingStmt, DropdbStmt, ExecuteStmt, ExplainStmt, FetchStmt, FuncCall, FunctionParameter, GrantRoleStmt, GrantStmt, GroupingSet, ImportForeignSchemaStmt, IndexElem, IndexStmt, InferClause, InsertStmt, JsonAggConstructor, JsonArgument, JsonArrayAgg, JsonArrayConstructor, JsonArrayQueryConstructor, JsonFuncExpr, JsonKeyValue, JsonObjectAgg, JsonObjectConstructor, JsonOutput, JsonParseExpr, JsonScalarExpr, JsonSerializeExpr, JsonTable, JsonTableColumn, JsonTablePathSpec, ListenStmt, LoadStmt, LockStmt, LockingClause, MergeStmt, MergeWhenClause, MultiAssignRef, NotifyStmt, ObjectWithArgs, OnConflictClause, PLAssignStmt, ParamRef, PartitionBoundSpec, PartitionCmd, PartitionElem, PartitionRangeDatum, PartitionSpec, PrepareStmt, PublicationAllObjSpec, PublicationObjSpec, PublicationTable, Query, RTEPermissionInfo, RangeFunction, RangeSubselect, RangeTableFunc, RangeTableFuncCol, RangeTableSample, RangeTblEntry, RangeTblFunction, RawStmt, ReassignOwnedStmt, RefreshMatViewStmt, ReindexStmt, RenameStmt, RepackStmt, ReplicaIdentityStmt, ResTarget, ReturnStmt, ReturningClause, ReturningOption, RoleSpec, RowMarkClause, RuleStmt, SecLabelStmt, SelectStmt, SetOperationStmt, SortBy, SortGroupClause, StatsElem, TableLikeClause, TableSampleClause, TransactionStmt, TriggerTransition, TruncateStmt, TypeCast, TypeName, UnlistenStmt, UpdateStmt, VacuumRelation, VacuumStmt, VariableSetStmt, VariableShowStmt, ViewStmt, WaitStmt, WindowClause, WindowDef, WithCheckOption, WithClause, XmlSerialize } from '../../include/nodes/parsenodes.ts';
import type { AggClauseInfo, AggInfo, AggPath, AggTransInfo, AppendPath, AppendRelInfo, BitmapAndPath, BitmapHeapPath, BitmapOrPath, CustomPath, EquivalenceClass, EquivalenceMember, ForeignKeyOptInfo, ForeignPath, GatherMergePath, GatherPath, GroupByOrdering, GroupPath, GroupResultPath, GroupingExprInfo, GroupingSetData, GroupingSetsPath, HashPath, IncrementalSortPath, IndexClause, IndexOptInfo, IndexPath, JoinDomain, LimitPath, LockRowsPath, MaterialPath, MemoizePath, MergeAppendPath, MergePath, MinMaxAggInfo, MinMaxAggPath, ModifyTablePath, NestPath, OuterJoinClauseInfo, ParamPathInfo, Path, PathKey, PathTarget, PlaceHolderInfo, PlaceHolderVar, PlannerGlobal, PlannerInfo, PlannerParamItem, ProjectSetPath, ProjectionPath, RecursiveUnionPath, RelAggInfo, RelOptInfo, RestrictInfo, RollupData, RowIdentityVarInfo, SetOpPath, SortPath, SpecialJoinInfo, StatisticExtInfo, SubqueryScanPath, TidPath, TidRangePath, UniquePath, UniqueRelInfo, WindowAggPath } from '../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Agg, Append, BitmapAnd, BitmapHeapScan, BitmapIndexScan, BitmapOr, CteScan, CustomScan, ElidedNode, ForeignScan, FunctionScan, Gather, GatherMerge, Group, Hash, HashJoin, IncrementalSort, IndexOnlyScan, IndexScan, Limit, LockRows, Material, Memoize, MergeAppend, MergeJoin, ModifyTable, NamedTuplestoreScan, NestLoop, NestLoopParam, PartitionPruneInfo, PartitionPruneStepCombine, PartitionPruneStepOp, PartitionedRelPruneInfo, PlanInvalItem, PlanRowMark, PlannedStmt, ProjectSet, RecursiveUnion, Result, SampleScan, SeqScan, SetOp, Sort, SubPlanRTInfo, SubqueryScan, TableFuncScan, TidRangeScan, TidScan, Unique, ValuesScan, WindowAgg, WorkTableScan } from '../../include/nodes/plannodes.ts';
import type { Aggref, Alias, AlternativeSubPlan, ArrayCoerceExpr, ArrayExpr, BoolExpr, BooleanTest, CaseExpr, CaseTestExpr, CaseWhen, CoalesceExpr, CoerceToDomain, CoerceToDomainValue, CoerceViaIO, CollateExpr, Const, ConvertRowtypeExpr, CurrentOfExpr, FieldSelect, FieldStore, FromExpr, FuncExpr, GroupingFunc, InferenceElem, IntoClause, JoinExpr, JsonBehavior, JsonConstructorExpr, JsonExpr, JsonFormat, JsonIsPredicate, JsonReturning, JsonTablePath, JsonTablePathScan, JsonTableSiblingJoin, JsonValueExpr, MergeAction, MergeSupportFunc, MinMaxExpr, NamedArgExpr, NextValueExpr, NullTest, OnConflictExpr, OpExpr, Param, RangeTblRef, RangeVar, RelabelType, ReturningExpr, RowCompareExpr, RowExpr, SQLValueFunction, ScalarArrayOpExpr, SetToDefault, SubLink, SubPlan, SubscriptingRef, TableFunc, TargetEntry, Var, WindowFunc, WindowFuncRunCondition, XmlExpr } from '../../include/nodes/primnodes.ts';
import type { BitString, Boolean, Float, Integer, String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ForeignKeyCacheInfo } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'outfuncs.c';

export function _outAlias(str: StringInfoData, node: Alias): void {
  appendStringInfoString(str, $("ALIAS"));
  appendStringInfoString(str, $(" :aliasname ")), outToken(str, node.aliasname);
  appendStringInfoString(str, $(" :colnames ")), outNode(str, node.colnames);
}

export function _outRangeVar(str: StringInfoData, node: RangeVar): void {
  appendStringInfoString(str, $("RANGEVAR"));
  appendStringInfoString(str, $(" :catalogname ")), outToken(str, node.catalogname);
  appendStringInfoString(str, $(" :schemaname ")), outToken(str, node.schemaname);
  appendStringInfoString(str, $(" :relname ")), outToken(str, node.relname);
  appendStringInfo(str, " :inh %s", node.inh ? $("true") : $("false"));
  appendStringInfo(str, " :relpersistence "), outChar(str, node.relpersistence);
  appendStringInfoString(str, $(" :alias ")), outNode(str, node.alias);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outTableFunc(str: StringInfoData, node: TableFunc): void {
  appendStringInfoString(str, $("TABLEFUNC"));
  appendStringInfo(str, " :functype %d", node.functype | 0);
  appendStringInfoString(str, $(" :ns_uris ")), outNode(str, node.ns_uris);
  appendStringInfoString(str, $(" :ns_names ")), outNode(str, node.ns_names);
  appendStringInfoString(str, $(" :docexpr ")), outNode(str, node.docexpr);
  appendStringInfoString(str, $(" :rowexpr ")), outNode(str, node.rowexpr);
  appendStringInfoString(str, $(" :colnames ")), outNode(str, node.colnames);
  appendStringInfoString(str, $(" :coltypes ")), outNode(str, node.coltypes);
  appendStringInfoString(str, $(" :coltypmods ")), outNode(str, node.coltypmods);
  appendStringInfoString(str, $(" :colcollations ")), outNode(str, node.colcollations);
  appendStringInfoString(str, $(" :colexprs ")), outNode(str, node.colexprs);
  appendStringInfoString(str, $(" :coldefexprs ")), outNode(str, node.coldefexprs);
  appendStringInfoString(str, $(" :colvalexprs ")), outNode(str, node.colvalexprs);
  appendStringInfoString(str, $(" :passingvalexprs ")), outNode(str, node.passingvalexprs);
  appendStringInfoString(str, $(" :notnulls ")), outBitmapset(str, node.notnulls);
  appendStringInfoString(str, $(" :plan ")), outNode(str, node.plan);
  appendStringInfo(str, " :ordinalitycol %d", node.ordinalitycol);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outIntoClause(str: StringInfoData, node: IntoClause): void {
  appendStringInfoString(str, $("INTOCLAUSE"));
  appendStringInfoString(str, $(" :rel ")), outNode(str, node.rel);
  appendStringInfoString(str, $(" :colNames ")), outNode(str, node.colNames);
  appendStringInfoString(str, $(" :accessMethod ")), outToken(str, node.accessMethod);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfo(str, " :onCommit %d", node.onCommit | 0);
  appendStringInfoString(str, $(" :tableSpaceName ")), outToken(str, node.tableSpaceName);
  appendStringInfoString(str, $(" :viewQuery ")), outNode(str, node.viewQuery);
  appendStringInfo(str, " :skipData %s", node.skipData ? $("true") : $("false"));
}

export function _outVar(str: StringInfoData, node: Var): void {
  appendStringInfoString(str, $("VAR"));
  appendStringInfo(str, " :varno %d", node.varno);
  appendStringInfo(str, " :varattno %d", node.varattno);
  appendStringInfo(str, " :vartype %u", node.vartype);
  appendStringInfo(str, " :vartypmod %d", node.vartypmod);
  appendStringInfo(str, " :varcollid %u", node.varcollid);
  appendStringInfoString(str, $(" :varnullingrels ")), outBitmapset(str, node.varnullingrels);
  appendStringInfo(str, " :varlevelsup %u", node.varlevelsup);
  appendStringInfo(str, " :varreturningtype %d", node.varreturningtype | 0);
  appendStringInfo(str, " :varnosyn %u", node.varnosyn);
  appendStringInfo(str, " :varattnosyn %d", node.varattnosyn);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outParam(str: StringInfoData, node: Param): void {
  appendStringInfoString(str, $("PARAM"));
  appendStringInfo(str, " :paramkind %d", node.paramkind | 0);
  appendStringInfo(str, " :paramid %d", node.paramid);
  appendStringInfo(str, " :paramtype %u", node.paramtype);
  appendStringInfo(str, " :paramtypmod %d", node.paramtypmod);
  appendStringInfo(str, " :paramcollid %u", node.paramcollid);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outAggref(str: StringInfoData, node: Aggref): void {
  appendStringInfoString(str, $("AGGREF"));
  appendStringInfo(str, " :aggfnoid %u", node.aggfnoid);
  appendStringInfo(str, " :aggtype %u", node.aggtype);
  appendStringInfo(str, " :aggcollid %u", node.aggcollid);
  appendStringInfo(str, " :inputcollid %u", node.inputcollid);
  appendStringInfo(str, " :aggtranstype %u", node.aggtranstype);
  appendStringInfoString(str, $(" :aggargtypes ")), outNode(str, node.aggargtypes);
  appendStringInfoString(str, $(" :aggdirectargs ")), outNode(str, node.aggdirectargs);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfoString(str, $(" :aggorder ")), outNode(str, node.aggorder);
  appendStringInfoString(str, $(" :aggdistinct ")), outNode(str, node.aggdistinct);
  appendStringInfoString(str, $(" :aggfilter ")), outNode(str, node.aggfilter);
  appendStringInfo(str, " :aggstar %s", node.aggstar ? $("true") : $("false"));
  appendStringInfo(str, " :aggvariadic %s", node.aggvariadic ? $("true") : $("false"));
  appendStringInfo(str, " :aggkind "), outChar(str, node.aggkind);
  appendStringInfo(str, " :aggpresorted %s", node.aggpresorted ? $("true") : $("false"));
  appendStringInfo(str, " :agglevelsup %u", node.agglevelsup);
  appendStringInfo(str, " :aggsplit %d", node.aggsplit | 0);
  appendStringInfo(str, " :aggno %d", node.aggno);
  appendStringInfo(str, " :aggtransno %d", node.aggtransno);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outGroupingFunc(str: StringInfoData, node: GroupingFunc): void {
  appendStringInfoString(str, $("GROUPINGFUNC"));
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfoString(str, $(" :refs ")), outNode(str, node.refs);
  appendStringInfoString(str, $(" :cols ")), outNode(str, node.cols);
  appendStringInfo(str, " :agglevelsup %u", node.agglevelsup);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outWindowFunc(str: StringInfoData, node: WindowFunc): void {
  appendStringInfoString(str, $("WINDOWFUNC"));
  appendStringInfo(str, " :winfnoid %u", node.winfnoid);
  appendStringInfo(str, " :wintype %u", node.wintype);
  appendStringInfo(str, " :wincollid %u", node.wincollid);
  appendStringInfo(str, " :inputcollid %u", node.inputcollid);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfoString(str, $(" :aggfilter ")), outNode(str, node.aggfilter);
  appendStringInfoString(str, $(" :runCondition ")), outNode(str, node.runCondition);
  appendStringInfo(str, " :winref %u", node.winref);
  appendStringInfo(str, " :winstar %s", node.winstar ? $("true") : $("false"));
  appendStringInfo(str, " :winagg %s", node.winagg ? $("true") : $("false"));
  appendStringInfo(str, " :ignore_nulls %d", node.ignore_nulls);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outWindowFuncRunCondition(str: StringInfoData, node: WindowFuncRunCondition): void {
  appendStringInfoString(str, $("WINDOWFUNCRUNCONDITION"));
  appendStringInfo(str, " :opno %u", node.opno);
  appendStringInfo(str, " :inputcollid %u", node.inputcollid);
  appendStringInfo(str, " :wfunc_left %s", node.wfunc_left ? $("true") : $("false"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
}

export function _outMergeSupportFunc(str: StringInfoData, node: MergeSupportFunc): void {
  appendStringInfoString(str, $("MERGESUPPORTFUNC"));
  appendStringInfo(str, " :msftype %u", node.msftype);
  appendStringInfo(str, " :msfcollid %u", node.msfcollid);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outSubscriptingRef(str: StringInfoData, node: SubscriptingRef): void {
  appendStringInfoString(str, $("SUBSCRIPTINGREF"));
  appendStringInfo(str, " :refcontainertype %u", node.refcontainertype);
  appendStringInfo(str, " :refelemtype %u", node.refelemtype);
  appendStringInfo(str, " :refrestype %u", node.refrestype);
  appendStringInfo(str, " :reftypmod %d", node.reftypmod);
  appendStringInfo(str, " :refcollid %u", node.refcollid);
  appendStringInfoString(str, $(" :refupperindexpr ")), outNode(str, node.refupperindexpr);
  appendStringInfoString(str, $(" :reflowerindexpr ")), outNode(str, node.reflowerindexpr);
  appendStringInfoString(str, $(" :refexpr ")), outNode(str, node.refexpr);
  appendStringInfoString(str, $(" :refassgnexpr ")), outNode(str, node.refassgnexpr);
}

export function _outFuncExpr(str: StringInfoData, node: FuncExpr): void {
  appendStringInfoString(str, $("FUNCEXPR"));
  appendStringInfo(str, " :funcid %u", node.funcid);
  appendStringInfo(str, " :funcresulttype %u", node.funcresulttype);
  appendStringInfo(str, " :funcretset %s", node.funcretset ? $("true") : $("false"));
  appendStringInfo(str, " :funcvariadic %s", node.funcvariadic ? $("true") : $("false"));
  appendStringInfo(str, " :funcformat %d", node.funcformat | 0);
  appendStringInfo(str, " :funccollid %u", node.funccollid);
  appendStringInfo(str, " :inputcollid %u", node.inputcollid);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outNamedArgExpr(str: StringInfoData, node: NamedArgExpr): void {
  appendStringInfoString(str, $("NAMEDARGEXPR"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfo(str, " :argnumber %d", node.argnumber);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outOpExpr(str: StringInfoData, node: OpExpr): void {
  appendStringInfoString(str, $("OPEXPR"));
  appendStringInfo(str, " :opno %u", node.opno);
  appendStringInfo(str, " :opfuncid %u", node.opfuncid);
  appendStringInfo(str, " :opresulttype %u", node.opresulttype);
  appendStringInfo(str, " :opretset %s", node.opretset ? $("true") : $("false"));
  appendStringInfo(str, " :opcollid %u", node.opcollid);
  appendStringInfo(str, " :inputcollid %u", node.inputcollid);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outDistinctExpr(str: StringInfoData, node: OpExpr): void {
  appendStringInfoString(str, $("DISTINCTEXPR"));
  appendStringInfo(str, " :opno %u", node.opno);
  appendStringInfo(str, " :opfuncid %u", node.opfuncid);
  appendStringInfo(str, " :opresulttype %u", node.opresulttype);
  appendStringInfo(str, " :opretset %s", node.opretset ? $("true") : $("false"));
  appendStringInfo(str, " :opcollid %u", node.opcollid);
  appendStringInfo(str, " :inputcollid %u", node.inputcollid);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outNullIfExpr(str: StringInfoData, node: OpExpr): void {
  appendStringInfoString(str, $("NULLIFEXPR"));
  appendStringInfo(str, " :opno %u", node.opno);
  appendStringInfo(str, " :opfuncid %u", node.opfuncid);
  appendStringInfo(str, " :opresulttype %u", node.opresulttype);
  appendStringInfo(str, " :opretset %s", node.opretset ? $("true") : $("false"));
  appendStringInfo(str, " :opcollid %u", node.opcollid);
  appendStringInfo(str, " :inputcollid %u", node.inputcollid);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outScalarArrayOpExpr(str: StringInfoData, node: ScalarArrayOpExpr): void {
  appendStringInfoString(str, $("SCALARARRAYOPEXPR"));
  appendStringInfo(str, " :opno %u", node.opno);
  appendStringInfo(str, " :opfuncid %u", node.opfuncid);
  appendStringInfo(str, " :hashfuncid %u", node.hashfuncid);
  appendStringInfo(str, " :negfuncid %u", node.negfuncid);
  appendStringInfo(str, " :useOr %s", node.useOr ? $("true") : $("false"));
  appendStringInfo(str, " :inputcollid %u", node.inputcollid);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outSubLink(str: StringInfoData, node: SubLink): void {
  appendStringInfoString(str, $("SUBLINK"));
  appendStringInfo(str, " :subLinkType %d", node.subLinkType | 0);
  appendStringInfo(str, " :subLinkId %d", node.subLinkId);
  appendStringInfoString(str, $(" :testexpr ")), outNode(str, node.testexpr);
  appendStringInfoString(str, $(" :operName ")), outNode(str, node.operName);
  appendStringInfoString(str, $(" :subselect ")), outNode(str, node.subselect);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outSubPlan(str: StringInfoData, node: SubPlan): void {
  appendStringInfoString(str, $("SUBPLAN"));
  appendStringInfo(str, " :subLinkType %d", node.subLinkType | 0);
  appendStringInfoString(str, $(" :testexpr ")), outNode(str, node.testexpr);
  appendStringInfoString(str, $(" :paramIds ")), outNode(str, node.paramIds);
  appendStringInfo(str, " :plan_id %d", node.plan_id);
  appendStringInfoString(str, $(" :plan_name ")), outToken(str, node.plan_name);
  appendStringInfo(str, " :firstColType %u", node.firstColType);
  appendStringInfo(str, " :firstColTypmod %d", node.firstColTypmod);
  appendStringInfo(str, " :firstColCollation %u", node.firstColCollation);
  appendStringInfo(str, " :isInitPlan %s", node.isInitPlan ? $("true") : $("false"));
  appendStringInfo(str, " :useHashTable %s", node.useHashTable ? $("true") : $("false"));
  appendStringInfo(str, " :unknownEqFalse %s", node.unknownEqFalse ? $("true") : $("false"));
  appendStringInfo(str, " :parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfoString(str, $(" :setParam ")), outNode(str, node.setParam);
  appendStringInfoString(str, $(" :parParam ")), outNode(str, node.parParam);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :per_call_cost "), outDouble(str, node.per_call_cost);
}

export function _outAlternativeSubPlan(str: StringInfoData, node: AlternativeSubPlan): void {
  appendStringInfoString(str, $("ALTERNATIVESUBPLAN"));
  appendStringInfoString(str, $(" :subplans ")), outNode(str, node.subplans);
}

export function _outFieldSelect(str: StringInfoData, node: FieldSelect): void {
  appendStringInfoString(str, $("FIELDSELECT"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfo(str, " :fieldnum %d", node.fieldnum);
  appendStringInfo(str, " :resulttype %u", node.resulttype);
  appendStringInfo(str, " :resulttypmod %d", node.resulttypmod);
  appendStringInfo(str, " :resultcollid %u", node.resultcollid);
}

export function _outFieldStore(str: StringInfoData, node: FieldStore): void {
  appendStringInfoString(str, $("FIELDSTORE"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfoString(str, $(" :newvals ")), outNode(str, node.newvals);
  appendStringInfoString(str, $(" :fieldnums ")), outNode(str, node.fieldnums);
  appendStringInfo(str, " :resulttype %u", node.resulttype);
}

export function _outRelabelType(str: StringInfoData, node: RelabelType): void {
  appendStringInfoString(str, $("RELABELTYPE"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfo(str, " :resulttype %u", node.resulttype);
  appendStringInfo(str, " :resulttypmod %d", node.resulttypmod);
  appendStringInfo(str, " :resultcollid %u", node.resultcollid);
  appendStringInfo(str, " :relabelformat %d", node.relabelformat | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCoerceViaIO(str: StringInfoData, node: CoerceViaIO): void {
  appendStringInfoString(str, $("COERCEVIAIO"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfo(str, " :resulttype %u", node.resulttype);
  appendStringInfo(str, " :resultcollid %u", node.resultcollid);
  appendStringInfo(str, " :coerceformat %d", node.coerceformat | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outArrayCoerceExpr(str: StringInfoData, node: ArrayCoerceExpr): void {
  appendStringInfoString(str, $("ARRAYCOERCEEXPR"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfoString(str, $(" :elemexpr ")), outNode(str, node.elemexpr);
  appendStringInfo(str, " :resulttype %u", node.resulttype);
  appendStringInfo(str, " :resulttypmod %d", node.resulttypmod);
  appendStringInfo(str, " :resultcollid %u", node.resultcollid);
  appendStringInfo(str, " :coerceformat %d", node.coerceformat | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outConvertRowtypeExpr(str: StringInfoData, node: ConvertRowtypeExpr): void {
  appendStringInfoString(str, $("CONVERTROWTYPEEXPR"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfo(str, " :resulttype %u", node.resulttype);
  appendStringInfo(str, " :convertformat %d", node.convertformat | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCollateExpr(str: StringInfoData, node: CollateExpr): void {
  appendStringInfoString(str, $("COLLATEEXPR"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfo(str, " :collOid %u", node.collOid);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCaseExpr(str: StringInfoData, node: CaseExpr): void {
  appendStringInfoString(str, $("CASEEXPR"));
  appendStringInfo(str, " :casetype %u", node.casetype);
  appendStringInfo(str, " :casecollid %u", node.casecollid);
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfoString(str, $(" :defresult ")), outNode(str, node.defresult);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCaseWhen(str: StringInfoData, node: CaseWhen): void {
  appendStringInfoString(str, $("CASEWHEN"));
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfoString(str, $(" :result ")), outNode(str, node.result);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCaseTestExpr(str: StringInfoData, node: CaseTestExpr): void {
  appendStringInfoString(str, $("CASETESTEXPR"));
  appendStringInfo(str, " :typeId %u", node.typeId);
  appendStringInfo(str, " :typeMod %d", node.typeMod);
  appendStringInfo(str, " :collation %u", node.collation);
}

export function _outArrayExpr(str: StringInfoData, node: ArrayExpr): void {
  appendStringInfoString(str, $("ARRAYEXPR"));
  appendStringInfo(str, " :array_typeid %u", node.array_typeid);
  appendStringInfo(str, " :array_collid %u", node.array_collid);
  appendStringInfo(str, " :element_typeid %u", node.element_typeid);
  appendStringInfoString(str, $(" :elements ")), outNode(str, node.elements);
  appendStringInfo(str, " :multidims %s", node.multidims ? $("true") : $("false"));
  appendStringInfo(str, " :list_start %d", write_location_fields ? node.list_start : -1);
  appendStringInfo(str, " :list_end %d", write_location_fields ? node.list_end : -1);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outRowExpr(str: StringInfoData, node: RowExpr): void {
  appendStringInfoString(str, $("ROWEXPR"));
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :row_typeid %u", node.row_typeid);
  appendStringInfo(str, " :row_format %d", node.row_format | 0);
  appendStringInfoString(str, $(" :colnames ")), outNode(str, node.colnames);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outRowCompareExpr(str: StringInfoData, node: RowCompareExpr): void {
  appendStringInfoString(str, $("ROWCOMPAREEXPR"));
  appendStringInfo(str, " :cmptype %d", node.cmptype | 0);
  appendStringInfoString(str, $(" :opnos ")), outNode(str, node.opnos);
  appendStringInfoString(str, $(" :opfamilies ")), outNode(str, node.opfamilies);
  appendStringInfoString(str, $(" :inputcollids ")), outNode(str, node.inputcollids);
  appendStringInfoString(str, $(" :largs ")), outNode(str, node.largs);
  appendStringInfoString(str, $(" :rargs ")), outNode(str, node.rargs);
}

export function _outCoalesceExpr(str: StringInfoData, node: CoalesceExpr): void {
  appendStringInfoString(str, $("COALESCEEXPR"));
  appendStringInfo(str, " :coalescetype %u", node.coalescetype);
  appendStringInfo(str, " :coalescecollid %u", node.coalescecollid);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outMinMaxExpr(str: StringInfoData, node: MinMaxExpr): void {
  appendStringInfoString(str, $("MINMAXEXPR"));
  appendStringInfo(str, " :minmaxtype %u", node.minmaxtype);
  appendStringInfo(str, " :minmaxcollid %u", node.minmaxcollid);
  appendStringInfo(str, " :inputcollid %u", node.inputcollid);
  appendStringInfo(str, " :op %d", node.op | 0);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outSQLValueFunction(str: StringInfoData, node: SQLValueFunction): void {
  appendStringInfoString(str, $("SQLVALUEFUNCTION"));
  appendStringInfo(str, " :op %d", node.op | 0);
  appendStringInfo(str, " :type %u", node.type_);
  appendStringInfo(str, " :typmod %d", node.typmod);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outXmlExpr(str: StringInfoData, node: XmlExpr): void {
  appendStringInfoString(str, $("XMLEXPR"));
  appendStringInfo(str, " :op %d", node.op | 0);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :named_args ")), outNode(str, node.named_args);
  appendStringInfoString(str, $(" :arg_names ")), outNode(str, node.arg_names);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :xmloption %d", node.xmloption | 0);
  appendStringInfo(str, " :indent %s", node.indent ? $("true") : $("false"));
  appendStringInfo(str, " :type %u", node.type_);
  appendStringInfo(str, " :typmod %d", node.typmod);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonFormat(str: StringInfoData, node: JsonFormat): void {
  appendStringInfoString(str, $("JSONFORMAT"));
  appendStringInfo(str, " :format_type %d", node.format_type | 0);
  appendStringInfo(str, " :encoding %d", node.encoding | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonReturning(str: StringInfoData, node: JsonReturning): void {
  appendStringInfoString(str, $("JSONRETURNING"));
  appendStringInfoString(str, $(" :format ")), outNode(str, node.format);
  appendStringInfo(str, " :typid %u", node.typid);
  appendStringInfo(str, " :typmod %d", node.typmod);
}

export function _outJsonValueExpr(str: StringInfoData, node: JsonValueExpr): void {
  appendStringInfoString(str, $("JSONVALUEEXPR"));
  appendStringInfoString(str, $(" :raw_expr ")), outNode(str, node.raw_expr);
  appendStringInfoString(str, $(" :formatted_expr ")), outNode(str, node.formatted_expr);
  appendStringInfoString(str, $(" :format ")), outNode(str, node.format);
}

export function _outJsonConstructorExpr(str: StringInfoData, node: JsonConstructorExpr): void {
  appendStringInfoString(str, $("JSONCONSTRUCTOREXPR"));
  appendStringInfo(str, " :type %d", node.type_ | 0);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfoString(str, $(" :func ")), outNode(str, node.func);
  appendStringInfoString(str, $(" :coercion ")), outNode(str, node.coercion);
  appendStringInfoString(str, $(" :returning ")), outNode(str, node.returning);
  appendStringInfoString(str, $(" :orig_query ")), outNode(str, node.orig_query);
  appendStringInfoString(str, $(" :format ")), outNode(str, node.format);
  appendStringInfo(str, " :absent_on_null %s", node.absent_on_null ? $("true") : $("false"));
  appendStringInfo(str, " :unique %s", node.unique ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonIsPredicate(str: StringInfoData, node: JsonIsPredicate): void {
  appendStringInfoString(str, $("JSONISPREDICATE"));
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfoString(str, $(" :format ")), outNode(str, node.format);
  appendStringInfo(str, " :item_type %d", node.item_type | 0);
  appendStringInfo(str, " :unique_keys %s", node.unique_keys ? $("true") : $("false"));
  appendStringInfo(str, " :exprBaseType %u", node.exprBaseType);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonBehavior(str: StringInfoData, node: JsonBehavior): void {
  appendStringInfoString(str, $("JSONBEHAVIOR"));
  appendStringInfo(str, " :btype %d", node.btype | 0);
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfo(str, " :coerce %s", node.coerce ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonExpr(str: StringInfoData, node: JsonExpr): void {
  appendStringInfoString(str, $("JSONEXPR"));
  appendStringInfo(str, " :op %d", node.op | 0);
  appendStringInfoString(str, $(" :column_name ")), outToken(str, node.column_name);
  appendStringInfoString(str, $(" :formatted_expr ")), outNode(str, node.formatted_expr);
  appendStringInfoString(str, $(" :format ")), outNode(str, node.format);
  appendStringInfoString(str, $(" :path_spec ")), outNode(str, node.path_spec);
  appendStringInfoString(str, $(" :returning ")), outNode(str, node.returning);
  appendStringInfoString(str, $(" :passing_names ")), outNode(str, node.passing_names);
  appendStringInfoString(str, $(" :passing_values ")), outNode(str, node.passing_values);
  appendStringInfoString(str, $(" :on_empty ")), outNode(str, node.on_empty);
  appendStringInfoString(str, $(" :on_error ")), outNode(str, node.on_error);
  appendStringInfo(str, " :use_io_coercion %s", node.use_io_coercion ? $("true") : $("false"));
  appendStringInfo(str, " :use_json_coercion %s", node.use_json_coercion ? $("true") : $("false"));
  appendStringInfo(str, " :wrapper %d", node.wrapper | 0);
  appendStringInfo(str, " :omit_quotes %s", node.omit_quotes ? $("true") : $("false"));
  appendStringInfo(str, " :collation %u", node.collation);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonTablePath(str: StringInfoData, node: JsonTablePath): void {
  appendStringInfoString(str, $("JSONTABLEPATH"));
  appendStringInfoString(str, $(" :value ")), outNode(str, node.value);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
}

export function _outJsonTablePathScan(str: StringInfoData, node: JsonTablePathScan): void {
  appendStringInfoString(str, $("JSONTABLEPATHSCAN"));
  appendStringInfoString(str, $(" :path ")), outNode(str, node.path);
  appendStringInfo(str, " :errorOnError %s", node.errorOnError ? $("true") : $("false"));
  appendStringInfoString(str, $(" :child ")), outNode(str, node.child);
  appendStringInfo(str, " :colMin %d", node.colMin);
  appendStringInfo(str, " :colMax %d", node.colMax);
}

export function _outJsonTableSiblingJoin(str: StringInfoData, node: JsonTableSiblingJoin): void {
  appendStringInfoString(str, $("JSONTABLESIBLINGJOIN"));
  appendStringInfoString(str, $(" :lplan ")), outNode(str, node.lplan);
  appendStringInfoString(str, $(" :rplan ")), outNode(str, node.rplan);
}

export function _outNullTest(str: StringInfoData, node: NullTest): void {
  appendStringInfoString(str, $("NULLTEST"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfo(str, " :nulltesttype %d", node.nulltesttype | 0);
  appendStringInfo(str, " :argisrow %s", node.argisrow ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outBooleanTest(str: StringInfoData, node: BooleanTest): void {
  appendStringInfoString(str, $("BOOLEANTEST"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfo(str, " :booltesttype %d", node.booltesttype | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outMergeAction(str: StringInfoData, node: MergeAction): void {
  appendStringInfoString(str, $("MERGEACTION"));
  appendStringInfo(str, " :matchKind %d", node.matchKind | 0);
  appendStringInfo(str, " :commandType %d", node.commandType | 0);
  appendStringInfo(str, " :override %d", node.override | 0);
  appendStringInfoString(str, $(" :qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :targetList ")), outNode(str, node.targetList);
  appendStringInfoString(str, $(" :updateColnos ")), outNode(str, node.updateColnos);
}

export function _outCoerceToDomain(str: StringInfoData, node: CoerceToDomain): void {
  appendStringInfoString(str, $("COERCETODOMAIN"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfo(str, " :resulttype %u", node.resulttype);
  appendStringInfo(str, " :resulttypmod %d", node.resulttypmod);
  appendStringInfo(str, " :resultcollid %u", node.resultcollid);
  appendStringInfo(str, " :coercionformat %d", node.coercionformat | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCoerceToDomainValue(str: StringInfoData, node: CoerceToDomainValue): void {
  appendStringInfoString(str, $("COERCETODOMAINVALUE"));
  appendStringInfo(str, " :typeId %u", node.typeId);
  appendStringInfo(str, " :typeMod %d", node.typeMod);
  appendStringInfo(str, " :collation %u", node.collation);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outSetToDefault(str: StringInfoData, node: SetToDefault): void {
  appendStringInfoString(str, $("SETTODEFAULT"));
  appendStringInfo(str, " :typeId %u", node.typeId);
  appendStringInfo(str, " :typeMod %d", node.typeMod);
  appendStringInfo(str, " :collation %u", node.collation);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCurrentOfExpr(str: StringInfoData, node: CurrentOfExpr): void {
  appendStringInfoString(str, $("CURRENTOFEXPR"));
  appendStringInfo(str, " :cvarno %u", node.cvarno);
  appendStringInfoString(str, $(" :cursor_name ")), outToken(str, node.cursor_name);
  appendStringInfo(str, " :cursor_param %d", node.cursor_param);
}

export function _outNextValueExpr(str: StringInfoData, node: NextValueExpr): void {
  appendStringInfoString(str, $("NEXTVALUEEXPR"));
  appendStringInfo(str, " :seqid %u", node.seqid);
  appendStringInfo(str, " :typeId %u", node.typeId);
}

export function _outInferenceElem(str: StringInfoData, node: InferenceElem): void {
  appendStringInfoString(str, $("INFERENCEELEM"));
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfo(str, " :infercollid %u", node.infercollid);
  appendStringInfo(str, " :inferopclass %u", node.inferopclass);
}

export function _outReturningExpr(str: StringInfoData, node: ReturningExpr): void {
  appendStringInfoString(str, $("RETURNINGEXPR"));
  appendStringInfo(str, " :retlevelsup %d", node.retlevelsup);
  appendStringInfo(str, " :retold %s", node.retold ? $("true") : $("false"));
  appendStringInfoString(str, $(" :retexpr ")), outNode(str, node.retexpr);
}

export function _outTargetEntry(str: StringInfoData, node: TargetEntry): void {
  appendStringInfoString(str, $("TARGETENTRY"));
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfo(str, " :resno %d", node.resno);
  appendStringInfoString(str, $(" :resname ")), outToken(str, node.resname);
  appendStringInfo(str, " :ressortgroupref %u", node.ressortgroupref);
  appendStringInfo(str, " :resorigtbl %u", node.resorigtbl);
  appendStringInfo(str, " :resorigcol %d", node.resorigcol);
  appendStringInfo(str, " :resjunk %s", node.resjunk ? $("true") : $("false"));
}

export function _outRangeTblRef(str: StringInfoData, node: RangeTblRef): void {
  appendStringInfoString(str, $("RANGETBLREF"));
  appendStringInfo(str, " :rtindex %d", node.rtindex);
}

export function _outJoinExpr(str: StringInfoData, node: JoinExpr): void {
  appendStringInfoString(str, $("JOINEXPR"));
  appendStringInfo(str, " :jointype %d", node.jointype | 0);
  appendStringInfo(str, " :isNatural %s", node.isNatural ? $("true") : $("false"));
  appendStringInfoString(str, $(" :larg ")), outNode(str, node.larg);
  appendStringInfoString(str, $(" :rarg ")), outNode(str, node.rarg);
  appendStringInfoString(str, $(" :usingClause ")), outNode(str, node.usingClause);
  appendStringInfoString(str, $(" :join_using_alias ")), outNode(str, node.join_using_alias);
  appendStringInfoString(str, $(" :quals ")), outNode(str, node.quals);
  appendStringInfoString(str, $(" :alias ")), outNode(str, node.alias);
  appendStringInfo(str, " :rtindex %d", node.rtindex);
}

export function _outFromExpr(str: StringInfoData, node: FromExpr): void {
  appendStringInfoString(str, $("FROMEXPR"));
  appendStringInfoString(str, $(" :fromlist ")), outNode(str, node.fromlist);
  appendStringInfoString(str, $(" :quals ")), outNode(str, node.quals);
}

export function _outOnConflictExpr(str: StringInfoData, node: OnConflictExpr): void {
  appendStringInfoString(str, $("ONCONFLICTEXPR"));
  appendStringInfo(str, " :action %d", node.action | 0);
  appendStringInfoString(str, $(" :arbiterElems ")), outNode(str, node.arbiterElems);
  appendStringInfoString(str, $(" :arbiterWhere ")), outNode(str, node.arbiterWhere);
  appendStringInfo(str, " :constraint %u", node.constraint);
  appendStringInfo(str, " :lockStrength %d", node.lockStrength | 0);
  appendStringInfoString(str, $(" :onConflictSet ")), outNode(str, node.onConflictSet);
  appendStringInfoString(str, $(" :onConflictWhere ")), outNode(str, node.onConflictWhere);
  appendStringInfo(str, " :exclRelIndex %d", node.exclRelIndex);
  appendStringInfoString(str, $(" :exclRelTlist ")), outNode(str, node.exclRelTlist);
}

export function _outQuery(str: StringInfoData, node: Query): void {
  appendStringInfoString(str, $("QUERY"));
  appendStringInfo(str, " :commandType %d", node.commandType | 0);
  appendStringInfo(str, " :querySource %d", node.querySource | 0);
  appendStringInfo(str, " :canSetTag %s", node.canSetTag ? $("true") : $("false"));
  appendStringInfoString(str, $(" :utilityStmt ")), outNode(str, node.utilityStmt);
  appendStringInfo(str, " :resultRelation %d", node.resultRelation);
  appendStringInfo(str, " :hasAggs %s", node.hasAggs ? $("true") : $("false"));
  appendStringInfo(str, " :hasWindowFuncs %s", node.hasWindowFuncs ? $("true") : $("false"));
  appendStringInfo(str, " :hasTargetSRFs %s", node.hasTargetSRFs ? $("true") : $("false"));
  appendStringInfo(str, " :hasSubLinks %s", node.hasSubLinks ? $("true") : $("false"));
  appendStringInfo(str, " :hasDistinctOn %s", node.hasDistinctOn ? $("true") : $("false"));
  appendStringInfo(str, " :hasRecursive %s", node.hasRecursive ? $("true") : $("false"));
  appendStringInfo(str, " :hasModifyingCTE %s", node.hasModifyingCTE ? $("true") : $("false"));
  appendStringInfo(str, " :hasForUpdate %s", node.hasForUpdate ? $("true") : $("false"));
  appendStringInfo(str, " :hasRowSecurity %s", node.hasRowSecurity ? $("true") : $("false"));
  appendStringInfo(str, " :hasGroupRTE %s", node.hasGroupRTE ? $("true") : $("false"));
  appendStringInfo(str, " :isReturn %s", node.isReturn ? $("true") : $("false"));
  appendStringInfoString(str, $(" :cteList ")), outNode(str, node.cteList);
  appendStringInfoString(str, $(" :rtable ")), outNode(str, node.rtable);
  appendStringInfoString(str, $(" :rteperminfos ")), outNode(str, node.rteperminfos);
  appendStringInfoString(str, $(" :jointree ")), outNode(str, node.jointree);
  appendStringInfoString(str, $(" :mergeActionList ")), outNode(str, node.mergeActionList);
  appendStringInfo(str, " :mergeTargetRelation %d", node.mergeTargetRelation);
  appendStringInfoString(str, $(" :mergeJoinCondition ")), outNode(str, node.mergeJoinCondition);
  appendStringInfoString(str, $(" :targetList ")), outNode(str, node.targetList);
  appendStringInfo(str, " :override %d", node.override | 0);
  appendStringInfoString(str, $(" :onConflict ")), outNode(str, node.onConflict);
  appendStringInfoString(str, $(" :returningOldAlias ")), outToken(str, node.returningOldAlias);
  appendStringInfoString(str, $(" :returningNewAlias ")), outToken(str, node.returningNewAlias);
  appendStringInfoString(str, $(" :returningList ")), outNode(str, node.returningList);
  appendStringInfoString(str, $(" :groupClause ")), outNode(str, node.groupClause);
  appendStringInfo(str, " :groupDistinct %s", node.groupDistinct ? $("true") : $("false"));
  appendStringInfoString(str, $(" :groupingSets ")), outNode(str, node.groupingSets);
  appendStringInfoString(str, $(" :havingQual ")), outNode(str, node.havingQual);
  appendStringInfoString(str, $(" :windowClause ")), outNode(str, node.windowClause);
  appendStringInfoString(str, $(" :distinctClause ")), outNode(str, node.distinctClause);
  appendStringInfoString(str, $(" :sortClause ")), outNode(str, node.sortClause);
  appendStringInfoString(str, $(" :limitOffset ")), outNode(str, node.limitOffset);
  appendStringInfoString(str, $(" :limitCount ")), outNode(str, node.limitCount);
  appendStringInfo(str, " :limitOption %d", node.limitOption | 0);
  appendStringInfoString(str, $(" :rowMarks ")), outNode(str, node.rowMarks);
  appendStringInfoString(str, $(" :setOperations ")), outNode(str, node.setOperations);
  appendStringInfoString(str, $(" :constraintDeps ")), outNode(str, node.constraintDeps);
  appendStringInfoString(str, $(" :withCheckOptions ")), outNode(str, node.withCheckOptions);
  appendStringInfo(str, " :stmt_location %d", write_location_fields ? node.stmt_location : -1);
  appendStringInfo(str, " :stmt_len %d", write_location_fields ? node.stmt_len : -1);
}

export function _outTypeName(str: StringInfoData, node: TypeName): void {
  appendStringInfoString(str, $("TYPENAME"));
  appendStringInfoString(str, $(" :names ")), outNode(str, node.names);
  appendStringInfo(str, " :typeOid %u", node.typeOid);
  appendStringInfo(str, " :setof %s", node.setof ? $("true") : $("false"));
  appendStringInfo(str, " :pct_type %s", node.pct_type ? $("true") : $("false"));
  appendStringInfoString(str, $(" :typmods ")), outNode(str, node.typmods);
  appendStringInfo(str, " :typemod %d", node.typemod);
  appendStringInfoString(str, $(" :arrayBounds ")), outNode(str, node.arrayBounds);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outColumnRef(str: StringInfoData, node: ColumnRef): void {
  appendStringInfoString(str, $("COLUMNREF"));
  appendStringInfoString(str, $(" :fields ")), outNode(str, node.fields);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outParamRef(str: StringInfoData, node: ParamRef): void {
  appendStringInfoString(str, $("PARAMREF"));
  appendStringInfo(str, " :number %d", node.number);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outTypeCast(str: StringInfoData, node: TypeCast): void {
  appendStringInfoString(str, $("TYPECAST"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCollateClause(str: StringInfoData, node: CollateClause): void {
  appendStringInfoString(str, $("COLLATECLAUSE"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfoString(str, $(" :collname ")), outNode(str, node.collname);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outRoleSpec(str: StringInfoData, node: RoleSpec): void {
  appendStringInfoString(str, $("ROLESPEC"));
  appendStringInfo(str, " :roletype %d", node.roletype | 0);
  appendStringInfoString(str, $(" :rolename ")), outToken(str, node.rolename);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outFuncCall(str: StringInfoData, node: FuncCall): void {
  appendStringInfoString(str, $("FUNCCALL"));
  appendStringInfoString(str, $(" :funcname ")), outNode(str, node.funcname);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfoString(str, $(" :agg_order ")), outNode(str, node.agg_order);
  appendStringInfoString(str, $(" :agg_filter ")), outNode(str, node.agg_filter);
  appendStringInfoString(str, $(" :over ")), outNode(str, node.over);
  appendStringInfo(str, " :ignore_nulls %d", node.ignore_nulls);
  appendStringInfo(str, " :agg_within_group %s", node.agg_within_group ? $("true") : $("false"));
  appendStringInfo(str, " :agg_star %s", node.agg_star ? $("true") : $("false"));
  appendStringInfo(str, " :agg_distinct %s", node.agg_distinct ? $("true") : $("false"));
  appendStringInfo(str, " :func_variadic %s", node.func_variadic ? $("true") : $("false"));
  appendStringInfo(str, " :funcformat %d", node.funcformat | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outA_Star(str: StringInfoData, node: A_Star): void {
  appendStringInfoString(str, $("A_STAR"));
}

export function _outA_Indices(str: StringInfoData, node: A_Indices): void {
  appendStringInfoString(str, $("A_INDICES"));
  appendStringInfo(str, " :is_slice %s", node.is_slice ? $("true") : $("false"));
  appendStringInfoString(str, $(" :lidx ")), outNode(str, node.lidx);
  appendStringInfoString(str, $(" :uidx ")), outNode(str, node.uidx);
}

export function _outA_Indirection(str: StringInfoData, node: A_Indirection): void {
  appendStringInfoString(str, $("A_INDIRECTION"));
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfoString(str, $(" :indirection ")), outNode(str, node.indirection);
}

export function _outA_ArrayExpr(str: StringInfoData, node: A_ArrayExpr): void {
  appendStringInfoString(str, $("A_ARRAYEXPR"));
  appendStringInfoString(str, $(" :elements ")), outNode(str, node.elements);
  appendStringInfo(str, " :list_start %d", write_location_fields ? node.list_start : -1);
  appendStringInfo(str, " :list_end %d", write_location_fields ? node.list_end : -1);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outResTarget(str: StringInfoData, node: ResTarget): void {
  appendStringInfoString(str, $("RESTARGET"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :indirection ")), outNode(str, node.indirection);
  appendStringInfoString(str, $(" :val ")), outNode(str, node.val);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outMultiAssignRef(str: StringInfoData, node: MultiAssignRef): void {
  appendStringInfoString(str, $("MULTIASSIGNREF"));
  appendStringInfoString(str, $(" :source ")), outNode(str, node.source);
  appendStringInfo(str, " :colno %d", node.colno);
  appendStringInfo(str, " :ncolumns %d", node.ncolumns);
}

export function _outSortBy(str: StringInfoData, node: SortBy): void {
  appendStringInfoString(str, $("SORTBY"));
  appendStringInfoString(str, $(" :node ")), outNode(str, node.node);
  appendStringInfo(str, " :sortby_dir %d", node.sortby_dir | 0);
  appendStringInfo(str, " :sortby_nulls %d", node.sortby_nulls | 0);
  appendStringInfoString(str, $(" :useOp ")), outNode(str, node.useOp);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outWindowDef(str: StringInfoData, node: WindowDef): void {
  appendStringInfoString(str, $("WINDOWDEF"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :refname ")), outToken(str, node.refname);
  appendStringInfoString(str, $(" :partitionClause ")), outNode(str, node.partitionClause);
  appendStringInfoString(str, $(" :orderClause ")), outNode(str, node.orderClause);
  appendStringInfo(str, " :frameOptions %d", node.frameOptions);
  appendStringInfoString(str, $(" :startOffset ")), outNode(str, node.startOffset);
  appendStringInfoString(str, $(" :endOffset ")), outNode(str, node.endOffset);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outRangeSubselect(str: StringInfoData, node: RangeSubselect): void {
  appendStringInfoString(str, $("RANGESUBSELECT"));
  appendStringInfo(str, " :lateral %s", node.lateral ? $("true") : $("false"));
  appendStringInfoString(str, $(" :subquery ")), outNode(str, node.subquery);
  appendStringInfoString(str, $(" :alias ")), outNode(str, node.alias);
}

export function _outRangeFunction(str: StringInfoData, node: RangeFunction): void {
  appendStringInfoString(str, $("RANGEFUNCTION"));
  appendStringInfo(str, " :lateral %s", node.lateral ? $("true") : $("false"));
  appendStringInfo(str, " :ordinality %s", node.ordinality ? $("true") : $("false"));
  appendStringInfo(str, " :is_rowsfrom %s", node.is_rowsfrom ? $("true") : $("false"));
  appendStringInfoString(str, $(" :functions ")), outNode(str, node.functions);
  appendStringInfoString(str, $(" :alias ")), outNode(str, node.alias);
  appendStringInfoString(str, $(" :coldeflist ")), outNode(str, node.coldeflist);
}

export function _outRangeTableFunc(str: StringInfoData, node: RangeTableFunc): void {
  appendStringInfoString(str, $("RANGETABLEFUNC"));
  appendStringInfo(str, " :lateral %s", node.lateral ? $("true") : $("false"));
  appendStringInfoString(str, $(" :docexpr ")), outNode(str, node.docexpr);
  appendStringInfoString(str, $(" :rowexpr ")), outNode(str, node.rowexpr);
  appendStringInfoString(str, $(" :namespaces ")), outNode(str, node.namespaces);
  appendStringInfoString(str, $(" :columns ")), outNode(str, node.columns);
  appendStringInfoString(str, $(" :alias ")), outNode(str, node.alias);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outRangeTableFuncCol(str: StringInfoData, node: RangeTableFuncCol): void {
  appendStringInfoString(str, $("RANGETABLEFUNCCOL"));
  appendStringInfoString(str, $(" :colname ")), outToken(str, node.colname);
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfo(str, " :for_ordinality %s", node.for_ordinality ? $("true") : $("false"));
  appendStringInfo(str, " :is_not_null %s", node.is_not_null ? $("true") : $("false"));
  appendStringInfoString(str, $(" :colexpr ")), outNode(str, node.colexpr);
  appendStringInfoString(str, $(" :coldefexpr ")), outNode(str, node.coldefexpr);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outRangeTableSample(str: StringInfoData, node: RangeTableSample): void {
  appendStringInfoString(str, $("RANGETABLESAMPLE"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :method ")), outNode(str, node.method);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfoString(str, $(" :repeatable ")), outNode(str, node.repeatable);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outColumnDef(str: StringInfoData, node: ColumnDef): void {
  appendStringInfoString(str, $("COLUMNDEF"));
  appendStringInfoString(str, $(" :colname ")), outToken(str, node.colname);
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfoString(str, $(" :compression ")), outToken(str, node.compression);
  appendStringInfo(str, " :inhcount %d", node.inhcount);
  appendStringInfo(str, " :is_local %s", node.is_local ? $("true") : $("false"));
  appendStringInfo(str, " :is_not_null %s", node.is_not_null ? $("true") : $("false"));
  appendStringInfo(str, " :is_from_type %s", node.is_from_type ? $("true") : $("false"));
  appendStringInfo(str, " :storage "), outChar(str, node.storage);
  appendStringInfoString(str, $(" :storage_name ")), outToken(str, node.storage_name);
  appendStringInfoString(str, $(" :raw_default ")), outNode(str, node.raw_default);
  appendStringInfoString(str, $(" :cooked_default ")), outNode(str, node.cooked_default);
  appendStringInfo(str, " :identity "), outChar(str, node.identity);
  appendStringInfoString(str, $(" :identitySequence ")), outNode(str, node.identitySequence);
  appendStringInfo(str, " :generated "), outChar(str, node.generated);
  appendStringInfoString(str, $(" :collClause ")), outNode(str, node.collClause);
  appendStringInfo(str, " :collOid %u", node.collOid);
  appendStringInfoString(str, $(" :constraints ")), outNode(str, node.constraints);
  appendStringInfoString(str, $(" :fdwoptions ")), outNode(str, node.fdwoptions);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outTableLikeClause(str: StringInfoData, node: TableLikeClause): void {
  appendStringInfoString(str, $("TABLELIKECLAUSE"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfo(str, " :options %u", node.options);
  appendStringInfo(str, " :relationOid %u", node.relationOid);
}

export function _outIndexElem(str: StringInfoData, node: IndexElem): void {
  appendStringInfoString(str, $("INDEXELEM"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfoString(str, $(" :indexcolname ")), outToken(str, node.indexcolname);
  appendStringInfoString(str, $(" :collation ")), outNode(str, node.collation);
  appendStringInfoString(str, $(" :opclass ")), outNode(str, node.opclass);
  appendStringInfoString(str, $(" :opclassopts ")), outNode(str, node.opclassopts);
  appendStringInfo(str, " :ordering %d", node.ordering | 0);
  appendStringInfo(str, " :nulls_ordering %d", node.nulls_ordering | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outDefElem(str: StringInfoData, node: DefElem): void {
  appendStringInfoString(str, $("DEFELEM"));
  appendStringInfoString(str, $(" :defnamespace ")), outToken(str, node.defnamespace);
  appendStringInfoString(str, $(" :defname ")), outToken(str, node.defname);
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfo(str, " :defaction %d", node.defaction | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outLockingClause(str: StringInfoData, node: LockingClause): void {
  appendStringInfoString(str, $("LOCKINGCLAUSE"));
  appendStringInfoString(str, $(" :lockedRels ")), outNode(str, node.lockedRels);
  appendStringInfo(str, " :strength %d", node.strength | 0);
  appendStringInfo(str, " :waitPolicy %d", node.waitPolicy | 0);
}

export function _outXmlSerialize(str: StringInfoData, node: XmlSerialize): void {
  appendStringInfoString(str, $("XMLSERIALIZE"));
  appendStringInfo(str, " :xmloption %d", node.xmloption | 0);
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfo(str, " :indent %s", node.indent ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outPartitionElem(str: StringInfoData, node: PartitionElem): void {
  appendStringInfoString(str, $("PARTITIONELEM"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfoString(str, $(" :collation ")), outNode(str, node.collation);
  appendStringInfoString(str, $(" :opclass ")), outNode(str, node.opclass);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outPartitionSpec(str: StringInfoData, node: PartitionSpec): void {
  appendStringInfoString(str, $("PARTITIONSPEC"));
  appendStringInfo(str, " :strategy %d", node.strategy | 0);
  appendStringInfoString(str, $(" :partParams ")), outNode(str, node.partParams);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outPartitionBoundSpec(str: StringInfoData, node: PartitionBoundSpec): void {
  appendStringInfoString(str, $("PARTITIONBOUNDSPEC"));
  appendStringInfo(str, " :strategy "), outChar(str, node.strategy);
  appendStringInfo(str, " :is_default %s", node.is_default ? $("true") : $("false"));
  appendStringInfo(str, " :modulus %d", node.modulus);
  appendStringInfo(str, " :remainder %d", node.remainder);
  appendStringInfoString(str, $(" :listdatums ")), outNode(str, node.listdatums);
  appendStringInfoString(str, $(" :lowerdatums ")), outNode(str, node.lowerdatums);
  appendStringInfoString(str, $(" :upperdatums ")), outNode(str, node.upperdatums);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outPartitionRangeDatum(str: StringInfoData, node: PartitionRangeDatum): void {
  appendStringInfoString(str, $("PARTITIONRANGEDATUM"));
  appendStringInfo(str, " :kind %d", node.kind | 0);
  appendStringInfoString(str, $(" :value ")), outNode(str, node.value);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outPartitionCmd(str: StringInfoData, node: PartitionCmd): void {
  appendStringInfoString(str, $("PARTITIONCMD"));
  appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
  appendStringInfoString(str, $(" :bound ")), outNode(str, node.bound);
  appendStringInfo(str, " :concurrent %s", node.concurrent ? $("true") : $("false"));
}

export function _outRTEPermissionInfo(str: StringInfoData, node: RTEPermissionInfo): void {
  appendStringInfoString(str, $("RTEPERMISSIONINFO"));
  appendStringInfo(str, " :relid %u", node.relid);
  appendStringInfo(str, " :inh %s", node.inh ? $("true") : $("false"));
  appendStringInfo(str, " :requiredPerms %lu", node.requiredPerms);
  appendStringInfo(str, " :checkAsUser %u", node.checkAsUser);
  appendStringInfoString(str, $(" :selectedCols ")), outBitmapset(str, node.selectedCols);
  appendStringInfoString(str, $(" :insertedCols ")), outBitmapset(str, node.insertedCols);
  appendStringInfoString(str, $(" :updatedCols ")), outBitmapset(str, node.updatedCols);
}

export function _outRangeTblFunction(str: StringInfoData, node: RangeTblFunction): void {
  appendStringInfoString(str, $("RANGETBLFUNCTION"));
  appendStringInfoString(str, $(" :funcexpr ")), outNode(str, node.funcexpr);
  appendStringInfo(str, " :funccolcount %d", node.funccolcount);
  appendStringInfoString(str, $(" :funccolnames ")), outNode(str, node.funccolnames);
  appendStringInfoString(str, $(" :funccoltypes ")), outNode(str, node.funccoltypes);
  appendStringInfoString(str, $(" :funccoltypmods ")), outNode(str, node.funccoltypmods);
  appendStringInfoString(str, $(" :funccolcollations ")), outNode(str, node.funccolcollations);
  appendStringInfoString(str, $(" :funcparams ")), outBitmapset(str, node.funcparams);
}

export function _outTableSampleClause(str: StringInfoData, node: TableSampleClause): void {
  appendStringInfoString(str, $("TABLESAMPLECLAUSE"));
  appendStringInfo(str, " :tsmhandler %u", node.tsmhandler);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfoString(str, $(" :repeatable ")), outNode(str, node.repeatable);
}

export function _outWithCheckOption(str: StringInfoData, node: WithCheckOption): void {
  appendStringInfoString(str, $("WITHCHECKOPTION"));
  appendStringInfo(str, " :kind %d", node.kind | 0);
  appendStringInfoString(str, $(" :relname ")), outToken(str, node.relname);
  appendStringInfoString(str, $(" :polname ")), outToken(str, node.polname);
  appendStringInfoString(str, $(" :qual ")), outNode(str, node.qual);
  appendStringInfo(str, " :cascaded %s", node.cascaded ? $("true") : $("false"));
}

export function _outSortGroupClause(str: StringInfoData, node: SortGroupClause): void {
  appendStringInfoString(str, $("SORTGROUPCLAUSE"));
  appendStringInfo(str, " :tleSortGroupRef %u", node.tleSortGroupRef);
  appendStringInfo(str, " :eqop %u", node.eqop);
  appendStringInfo(str, " :sortop %u", node.sortop);
  appendStringInfo(str, " :reverse_sort %s", node.reverse_sort ? $("true") : $("false"));
  appendStringInfo(str, " :nulls_first %s", node.nulls_first ? $("true") : $("false"));
  appendStringInfo(str, " :hashable %s", node.hashable ? $("true") : $("false"));
}

export function _outGroupingSet(str: StringInfoData, node: GroupingSet): void {
  appendStringInfoString(str, $("GROUPINGSET"));
  appendStringInfo(str, " :kind %d", node.kind | 0);
  appendStringInfoString(str, $(" :content ")), outNode(str, node.content);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outWindowClause(str: StringInfoData, node: WindowClause): void {
  appendStringInfoString(str, $("WINDOWCLAUSE"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :refname ")), outToken(str, node.refname);
  appendStringInfoString(str, $(" :partitionClause ")), outNode(str, node.partitionClause);
  appendStringInfoString(str, $(" :orderClause ")), outNode(str, node.orderClause);
  appendStringInfo(str, " :frameOptions %d", node.frameOptions);
  appendStringInfoString(str, $(" :startOffset ")), outNode(str, node.startOffset);
  appendStringInfoString(str, $(" :endOffset ")), outNode(str, node.endOffset);
  appendStringInfo(str, " :startInRangeFunc %u", node.startInRangeFunc);
  appendStringInfo(str, " :endInRangeFunc %u", node.endInRangeFunc);
  appendStringInfo(str, " :inRangeColl %u", node.inRangeColl);
  appendStringInfo(str, " :inRangeAsc %s", node.inRangeAsc ? $("true") : $("false"));
  appendStringInfo(str, " :inRangeNullsFirst %s", node.inRangeNullsFirst ? $("true") : $("false"));
  appendStringInfo(str, " :winref %u", node.winref);
  appendStringInfo(str, " :copiedOrder %s", node.copiedOrder ? $("true") : $("false"));
}

export function _outRowMarkClause(str: StringInfoData, node: RowMarkClause): void {
  appendStringInfoString(str, $("ROWMARKCLAUSE"));
  appendStringInfo(str, " :rti %u", node.rti);
  appendStringInfo(str, " :strength %d", node.strength | 0);
  appendStringInfo(str, " :waitPolicy %d", node.waitPolicy | 0);
  appendStringInfo(str, " :pushedDown %s", node.pushedDown ? $("true") : $("false"));
}

export function _outWithClause(str: StringInfoData, node: WithClause): void {
  appendStringInfoString(str, $("WITHCLAUSE"));
  appendStringInfoString(str, $(" :ctes ")), outNode(str, node.ctes);
  appendStringInfo(str, " :recursive %s", node.recursive ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outInferClause(str: StringInfoData, node: InferClause): void {
  appendStringInfoString(str, $("INFERCLAUSE"));
  appendStringInfoString(str, $(" :indexElems ")), outNode(str, node.indexElems);
  appendStringInfoString(str, $(" :whereClause ")), outNode(str, node.whereClause);
  appendStringInfoString(str, $(" :conname ")), outToken(str, node.conname);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outOnConflictClause(str: StringInfoData, node: OnConflictClause): void {
  appendStringInfoString(str, $("ONCONFLICTCLAUSE"));
  appendStringInfo(str, " :action %d", node.action | 0);
  appendStringInfoString(str, $(" :infer ")), outNode(str, node.infer);
  appendStringInfo(str, " :lockStrength %d", node.lockStrength | 0);
  appendStringInfoString(str, $(" :targetList ")), outNode(str, node.targetList);
  appendStringInfoString(str, $(" :whereClause ")), outNode(str, node.whereClause);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCTESearchClause(str: StringInfoData, node: CTESearchClause): void {
  appendStringInfoString(str, $("CTESEARCHCLAUSE"));
  appendStringInfoString(str, $(" :search_col_list ")), outNode(str, node.search_col_list);
  appendStringInfo(str, " :search_breadth_first %s", node.search_breadth_first ? $("true") : $("false"));
  appendStringInfoString(str, $(" :search_seq_column ")), outToken(str, node.search_seq_column);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCTECycleClause(str: StringInfoData, node: CTECycleClause): void {
  appendStringInfoString(str, $("CTECYCLECLAUSE"));
  appendStringInfoString(str, $(" :cycle_col_list ")), outNode(str, node.cycle_col_list);
  appendStringInfoString(str, $(" :cycle_mark_column ")), outToken(str, node.cycle_mark_column);
  appendStringInfoString(str, $(" :cycle_mark_value ")), outNode(str, node.cycle_mark_value);
  appendStringInfoString(str, $(" :cycle_mark_default ")), outNode(str, node.cycle_mark_default);
  appendStringInfoString(str, $(" :cycle_path_column ")), outToken(str, node.cycle_path_column);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
  appendStringInfo(str, " :cycle_mark_type %u", node.cycle_mark_type);
  appendStringInfo(str, " :cycle_mark_typmod %d", node.cycle_mark_typmod);
  appendStringInfo(str, " :cycle_mark_collation %u", node.cycle_mark_collation);
  appendStringInfo(str, " :cycle_mark_neop %u", node.cycle_mark_neop);
}

export function _outCommonTableExpr(str: StringInfoData, node: CommonTableExpr): void {
  appendStringInfoString(str, $("COMMONTABLEEXPR"));
  appendStringInfoString(str, $(" :ctename ")), outToken(str, node.ctename);
  appendStringInfoString(str, $(" :aliascolnames ")), outNode(str, node.aliascolnames);
  appendStringInfo(str, " :ctematerialized %d", node.ctematerialized | 0);
  appendStringInfoString(str, $(" :ctequery ")), outNode(str, node.ctequery);
  appendStringInfoString(str, $(" :search_clause ")), outNode(str, node.search_clause);
  appendStringInfoString(str, $(" :cycle_clause ")), outNode(str, node.cycle_clause);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
  appendStringInfo(str, " :cterecursive %s", node.cterecursive ? $("true") : $("false"));
  appendStringInfo(str, " :cterefcount %d", node.cterefcount);
  appendStringInfoString(str, $(" :ctecolnames ")), outNode(str, node.ctecolnames);
  appendStringInfoString(str, $(" :ctecoltypes ")), outNode(str, node.ctecoltypes);
  appendStringInfoString(str, $(" :ctecoltypmods ")), outNode(str, node.ctecoltypmods);
  appendStringInfoString(str, $(" :ctecolcollations ")), outNode(str, node.ctecolcollations);
}

export function _outMergeWhenClause(str: StringInfoData, node: MergeWhenClause): void {
  appendStringInfoString(str, $("MERGEWHENCLAUSE"));
  appendStringInfo(str, " :matchKind %d", node.matchKind | 0);
  appendStringInfo(str, " :commandType %d", node.commandType | 0);
  appendStringInfo(str, " :override %d", node.override | 0);
  appendStringInfoString(str, $(" :condition ")), outNode(str, node.condition);
  appendStringInfoString(str, $(" :targetList ")), outNode(str, node.targetList);
  appendStringInfoString(str, $(" :values ")), outNode(str, node.values);
}

export function _outReturningOption(str: StringInfoData, node: ReturningOption): void {
  appendStringInfoString(str, $("RETURNINGOPTION"));
  appendStringInfo(str, " :option %d", node.option | 0);
  appendStringInfoString(str, $(" :value ")), outToken(str, node.value);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outReturningClause(str: StringInfoData, node: ReturningClause): void {
  appendStringInfoString(str, $("RETURNINGCLAUSE"));
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfoString(str, $(" :exprs ")), outNode(str, node.exprs);
}

export function _outTriggerTransition(str: StringInfoData, node: TriggerTransition): void {
  appendStringInfoString(str, $("TRIGGERTRANSITION"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfo(str, " :isNew %s", node.isNew ? $("true") : $("false"));
  appendStringInfo(str, " :isTable %s", node.isTable ? $("true") : $("false"));
}

export function _outJsonOutput(str: StringInfoData, node: JsonOutput): void {
  appendStringInfoString(str, $("JSONOUTPUT"));
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfoString(str, $(" :returning ")), outNode(str, node.returning);
}

export function _outJsonArgument(str: StringInfoData, node: JsonArgument): void {
  appendStringInfoString(str, $("JSONARGUMENT"));
  appendStringInfoString(str, $(" :val ")), outNode(str, node.val);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
}

export function _outJsonFuncExpr(str: StringInfoData, node: JsonFuncExpr): void {
  appendStringInfoString(str, $("JSONFUNCEXPR"));
  appendStringInfo(str, " :op %d", node.op | 0);
  appendStringInfoString(str, $(" :column_name ")), outToken(str, node.column_name);
  appendStringInfoString(str, $(" :context_item ")), outNode(str, node.context_item);
  appendStringInfoString(str, $(" :pathspec ")), outNode(str, node.pathspec);
  appendStringInfoString(str, $(" :passing ")), outNode(str, node.passing);
  appendStringInfoString(str, $(" :output ")), outNode(str, node.output);
  appendStringInfoString(str, $(" :on_empty ")), outNode(str, node.on_empty);
  appendStringInfoString(str, $(" :on_error ")), outNode(str, node.on_error);
  appendStringInfo(str, " :wrapper %d", node.wrapper | 0);
  appendStringInfo(str, " :quotes %d", node.quotes | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonTablePathSpec(str: StringInfoData, node: JsonTablePathSpec): void {
  appendStringInfoString(str, $("JSONTABLEPATHSPEC"));
  appendStringInfoString(str, $(" :string ")), outNode(str, node.string);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfo(str, " :name_location %d", write_location_fields ? node.name_location : -1);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonTable(str: StringInfoData, node: JsonTable): void {
  appendStringInfoString(str, $("JSONTABLE"));
  appendStringInfoString(str, $(" :context_item ")), outNode(str, node.context_item);
  appendStringInfoString(str, $(" :pathspec ")), outNode(str, node.pathspec);
  appendStringInfoString(str, $(" :passing ")), outNode(str, node.passing);
  appendStringInfoString(str, $(" :columns ")), outNode(str, node.columns);
  appendStringInfoString(str, $(" :on_error ")), outNode(str, node.on_error);
  appendStringInfoString(str, $(" :alias ")), outNode(str, node.alias);
  appendStringInfo(str, " :lateral %s", node.lateral ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonTableColumn(str: StringInfoData, node: JsonTableColumn): void {
  appendStringInfoString(str, $("JSONTABLECOLUMN"));
  appendStringInfo(str, " :coltype %d", node.coltype | 0);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfoString(str, $(" :pathspec ")), outNode(str, node.pathspec);
  appendStringInfoString(str, $(" :format ")), outNode(str, node.format);
  appendStringInfo(str, " :wrapper %d", node.wrapper | 0);
  appendStringInfo(str, " :quotes %d", node.quotes | 0);
  appendStringInfoString(str, $(" :columns ")), outNode(str, node.columns);
  appendStringInfoString(str, $(" :on_empty ")), outNode(str, node.on_empty);
  appendStringInfoString(str, $(" :on_error ")), outNode(str, node.on_error);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonKeyValue(str: StringInfoData, node: JsonKeyValue): void {
  appendStringInfoString(str, $("JSONKEYVALUE"));
  appendStringInfoString(str, $(" :key ")), outNode(str, node.key);
  appendStringInfoString(str, $(" :value ")), outNode(str, node.value);
}

export function _outJsonParseExpr(str: StringInfoData, node: JsonParseExpr): void {
  appendStringInfoString(str, $("JSONPARSEEXPR"));
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfoString(str, $(" :output ")), outNode(str, node.output);
  appendStringInfo(str, " :unique_keys %s", node.unique_keys ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonScalarExpr(str: StringInfoData, node: JsonScalarExpr): void {
  appendStringInfoString(str, $("JSONSCALAREXPR"));
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfoString(str, $(" :output ")), outNode(str, node.output);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonSerializeExpr(str: StringInfoData, node: JsonSerializeExpr): void {
  appendStringInfoString(str, $("JSONSERIALIZEEXPR"));
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfoString(str, $(" :output ")), outNode(str, node.output);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonObjectConstructor(str: StringInfoData, node: JsonObjectConstructor): void {
  appendStringInfoString(str, $("JSONOBJECTCONSTRUCTOR"));
  appendStringInfoString(str, $(" :exprs ")), outNode(str, node.exprs);
  appendStringInfoString(str, $(" :output ")), outNode(str, node.output);
  appendStringInfo(str, " :absent_on_null %s", node.absent_on_null ? $("true") : $("false"));
  appendStringInfo(str, " :unique %s", node.unique ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonArrayConstructor(str: StringInfoData, node: JsonArrayConstructor): void {
  appendStringInfoString(str, $("JSONARRAYCONSTRUCTOR"));
  appendStringInfoString(str, $(" :exprs ")), outNode(str, node.exprs);
  appendStringInfoString(str, $(" :output ")), outNode(str, node.output);
  appendStringInfo(str, " :absent_on_null %s", node.absent_on_null ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonArrayQueryConstructor(str: StringInfoData, node: JsonArrayQueryConstructor): void {
  appendStringInfoString(str, $("JSONARRAYQUERYCONSTRUCTOR"));
  appendStringInfoString(str, $(" :query ")), outNode(str, node.query);
  appendStringInfoString(str, $(" :output ")), outNode(str, node.output);
  appendStringInfoString(str, $(" :format ")), outNode(str, node.format);
  appendStringInfo(str, " :absent_on_null %s", node.absent_on_null ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonAggConstructor(str: StringInfoData, node: JsonAggConstructor): void {
  appendStringInfoString(str, $("JSONAGGCONSTRUCTOR"));
  appendStringInfoString(str, $(" :output ")), outNode(str, node.output);
  appendStringInfoString(str, $(" :agg_filter ")), outNode(str, node.agg_filter);
  appendStringInfoString(str, $(" :agg_order ")), outNode(str, node.agg_order);
  appendStringInfoString(str, $(" :over ")), outNode(str, node.over);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outJsonObjectAgg(str: StringInfoData, node: JsonObjectAgg): void {
  appendStringInfoString(str, $("JSONOBJECTAGG"));
  appendStringInfoString(str, $(" :constructor ")), outNode(str, node.constructor_);
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfo(str, " :absent_on_null %s", node.absent_on_null ? $("true") : $("false"));
  appendStringInfo(str, " :unique %s", node.unique ? $("true") : $("false"));
}

export function _outJsonArrayAgg(str: StringInfoData, node: JsonArrayAgg): void {
  appendStringInfoString(str, $("JSONARRAYAGG"));
  appendStringInfoString(str, $(" :constructor ")), outNode(str, node.constructor_);
  appendStringInfoString(str, $(" :arg ")), outNode(str, node.arg);
  appendStringInfo(str, " :absent_on_null %s", node.absent_on_null ? $("true") : $("false"));
}

export function _outRawStmt(str: StringInfoData, node: RawStmt): void {
  appendStringInfoString(str, $("RAWSTMT"));
  appendStringInfoString(str, $(" :stmt ")), outNode(str, node.stmt);
  appendStringInfo(str, " :stmt_location %d", write_location_fields ? node.stmt_location : -1);
  appendStringInfo(str, " :stmt_len %d", write_location_fields ? node.stmt_len : -1);
}

export function _outInsertStmt(str: StringInfoData, node: InsertStmt): void {
  appendStringInfoString(str, $("INSERTSTMT"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :cols ")), outNode(str, node.cols);
  appendStringInfoString(str, $(" :selectStmt ")), outNode(str, node.selectStmt);
  appendStringInfoString(str, $(" :onConflictClause ")), outNode(str, node.onConflictClause);
  appendStringInfoString(str, $(" :returningClause ")), outNode(str, node.returningClause);
  appendStringInfoString(str, $(" :withClause ")), outNode(str, node.withClause);
  appendStringInfo(str, " :override %d", node.override | 0);
}

export function _outDeleteStmt(str: StringInfoData, node: DeleteStmt): void {
  appendStringInfoString(str, $("DELETESTMT"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :usingClause ")), outNode(str, node.usingClause);
  appendStringInfoString(str, $(" :whereClause ")), outNode(str, node.whereClause);
  appendStringInfoString(str, $(" :returningClause ")), outNode(str, node.returningClause);
  appendStringInfoString(str, $(" :withClause ")), outNode(str, node.withClause);
}

export function _outUpdateStmt(str: StringInfoData, node: UpdateStmt): void {
  appendStringInfoString(str, $("UPDATESTMT"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :targetList ")), outNode(str, node.targetList);
  appendStringInfoString(str, $(" :whereClause ")), outNode(str, node.whereClause);
  appendStringInfoString(str, $(" :fromClause ")), outNode(str, node.fromClause);
  appendStringInfoString(str, $(" :returningClause ")), outNode(str, node.returningClause);
  appendStringInfoString(str, $(" :withClause ")), outNode(str, node.withClause);
}

export function _outMergeStmt(str: StringInfoData, node: MergeStmt): void {
  appendStringInfoString(str, $("MERGESTMT"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :sourceRelation ")), outNode(str, node.sourceRelation);
  appendStringInfoString(str, $(" :joinCondition ")), outNode(str, node.joinCondition);
  appendStringInfoString(str, $(" :mergeWhenClauses ")), outNode(str, node.mergeWhenClauses);
  appendStringInfoString(str, $(" :returningClause ")), outNode(str, node.returningClause);
  appendStringInfoString(str, $(" :withClause ")), outNode(str, node.withClause);
}

export function _outSelectStmt(str: StringInfoData, node: SelectStmt): void {
  appendStringInfoString(str, $("SELECTSTMT"));
  appendStringInfoString(str, $(" :distinctClause ")), outNode(str, node.distinctClause);
  appendStringInfoString(str, $(" :intoClause ")), outNode(str, node.intoClause);
  appendStringInfoString(str, $(" :targetList ")), outNode(str, node.targetList);
  appendStringInfoString(str, $(" :fromClause ")), outNode(str, node.fromClause);
  appendStringInfoString(str, $(" :whereClause ")), outNode(str, node.whereClause);
  appendStringInfoString(str, $(" :groupClause ")), outNode(str, node.groupClause);
  appendStringInfo(str, " :groupDistinct %s", node.groupDistinct ? $("true") : $("false"));
  appendStringInfoString(str, $(" :havingClause ")), outNode(str, node.havingClause);
  appendStringInfoString(str, $(" :windowClause ")), outNode(str, node.windowClause);
  appendStringInfoString(str, $(" :valuesLists ")), outNode(str, node.valuesLists);
  appendStringInfoString(str, $(" :sortClause ")), outNode(str, node.sortClause);
  appendStringInfoString(str, $(" :limitOffset ")), outNode(str, node.limitOffset);
  appendStringInfoString(str, $(" :limitCount ")), outNode(str, node.limitCount);
  appendStringInfo(str, " :limitOption %d", node.limitOption | 0);
  appendStringInfoString(str, $(" :lockingClause ")), outNode(str, node.lockingClause);
  appendStringInfoString(str, $(" :withClause ")), outNode(str, node.withClause);
  appendStringInfo(str, " :op %d", node.op | 0);
  appendStringInfo(str, " :all %s", node.all ? $("true") : $("false"));
  appendStringInfoString(str, $(" :larg ")), outNode(str, node.larg);
  appendStringInfoString(str, $(" :rarg ")), outNode(str, node.rarg);
}

export function _outSetOperationStmt(str: StringInfoData, node: SetOperationStmt): void {
  appendStringInfoString(str, $("SETOPERATIONSTMT"));
  appendStringInfo(str, " :op %d", node.op | 0);
  appendStringInfo(str, " :all %s", node.all ? $("true") : $("false"));
  appendStringInfoString(str, $(" :larg ")), outNode(str, node.larg);
  appendStringInfoString(str, $(" :rarg ")), outNode(str, node.rarg);
  appendStringInfoString(str, $(" :colTypes ")), outNode(str, node.colTypes);
  appendStringInfoString(str, $(" :colTypmods ")), outNode(str, node.colTypmods);
  appendStringInfoString(str, $(" :colCollations ")), outNode(str, node.colCollations);
  appendStringInfoString(str, $(" :groupClauses ")), outNode(str, node.groupClauses);
}

export function _outReturnStmt(str: StringInfoData, node: ReturnStmt): void {
  appendStringInfoString(str, $("RETURNSTMT"));
  appendStringInfoString(str, $(" :returnval ")), outNode(str, node.returnval);
}

export function _outPLAssignStmt(str: StringInfoData, node: PLAssignStmt): void {
  appendStringInfoString(str, $("PLASSIGNSTMT"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :indirection ")), outNode(str, node.indirection);
  appendStringInfo(str, " :nnames %d", node.nnames);
  appendStringInfoString(str, $(" :val ")), outNode(str, node.val);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCreateSchemaStmt(str: StringInfoData, node: CreateSchemaStmt): void {
  appendStringInfoString(str, $("CREATESCHEMASTMT"));
  appendStringInfoString(str, $(" :schemaname ")), outToken(str, node.schemaname);
  appendStringInfoString(str, $(" :authrole ")), outNode(str, node.authrole);
  appendStringInfoString(str, $(" :schemaElts ")), outNode(str, node.schemaElts);
  appendStringInfo(str, " :if_not_exists %s", node.if_not_exists ? $("true") : $("false"));
}

export function _outAlterTableStmt(str: StringInfoData, node: AlterTableStmt): void {
  appendStringInfoString(str, $("ALTERTABLESTMT"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :cmds ")), outNode(str, node.cmds);
  appendStringInfo(str, " :objtype %d", node.objtype | 0);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
}

export function _outAlterTableCmd(str: StringInfoData, node: AlterTableCmd): void {
  appendStringInfoString(str, $("ALTERTABLECMD"));
  appendStringInfo(str, " :subtype %d", node.subtype | 0);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfo(str, " :num %d", node.num);
  appendStringInfoString(str, $(" :newowner ")), outNode(str, node.newowner);
  appendStringInfoString(str, $(" :def ")), outNode(str, node.def);
  appendStringInfo(str, " :behavior %d", node.behavior | 0);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
  appendStringInfo(str, " :recurse %s", node.recurse ? $("true") : $("false"));
}

export function _outATAlterConstraint(str: StringInfoData, node: ATAlterConstraint): void {
  appendStringInfoString(str, $("ATALTERCONSTRAINT"));
  appendStringInfoString(str, $(" :conname ")), outToken(str, node.conname);
  appendStringInfo(str, " :alterEnforceability %s", node.alterEnforceability ? $("true") : $("false"));
  appendStringInfo(str, " :is_enforced %s", node.is_enforced ? $("true") : $("false"));
  appendStringInfo(str, " :alterDeferrability %s", node.alterDeferrability ? $("true") : $("false"));
  appendStringInfo(str, " :deferrable %s", node.deferrable ? $("true") : $("false"));
  appendStringInfo(str, " :initdeferred %s", node.initdeferred ? $("true") : $("false"));
  appendStringInfo(str, " :alterInheritability %s", node.alterInheritability ? $("true") : $("false"));
  appendStringInfo(str, " :noinherit %s", node.noinherit ? $("true") : $("false"));
}

export function _outReplicaIdentityStmt(str: StringInfoData, node: ReplicaIdentityStmt): void {
  appendStringInfoString(str, $("REPLICAIDENTITYSTMT"));
  appendStringInfo(str, " :identity_type "), outChar(str, node.identity_type);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
}

export function _outAlterCollationStmt(str: StringInfoData, node: AlterCollationStmt): void {
  appendStringInfoString(str, $("ALTERCOLLATIONSTMT"));
  appendStringInfoString(str, $(" :collname ")), outNode(str, node.collname);
}

export function _outAlterDomainStmt(str: StringInfoData, node: AlterDomainStmt): void {
  appendStringInfoString(str, $("ALTERDOMAINSTMT"));
  appendStringInfo(str, " :subtype %d", node.subtype | 0);
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :def ")), outNode(str, node.def);
  appendStringInfo(str, " :behavior %d", node.behavior | 0);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
}

export function _outGrantStmt(str: StringInfoData, node: GrantStmt): void {
  appendStringInfoString(str, $("GRANTSTMT"));
  appendStringInfo(str, " :is_grant %s", node.is_grant ? $("true") : $("false"));
  appendStringInfo(str, " :targtype %d", node.targtype | 0);
  appendStringInfo(str, " :objtype %d", node.objtype | 0);
  appendStringInfoString(str, $(" :objects ")), outNode(str, node.objects);
  appendStringInfoString(str, $(" :privileges ")), outNode(str, node.privileges);
  appendStringInfoString(str, $(" :grantees ")), outNode(str, node.grantees);
  appendStringInfo(str, " :grant_option %s", node.grant_option ? $("true") : $("false"));
  appendStringInfoString(str, $(" :grantor ")), outNode(str, node.grantor);
  appendStringInfo(str, " :behavior %d", node.behavior | 0);
}

export function _outObjectWithArgs(str: StringInfoData, node: ObjectWithArgs): void {
  appendStringInfoString(str, $("OBJECTWITHARGS"));
  appendStringInfoString(str, $(" :objname ")), outNode(str, node.objname);
  appendStringInfoString(str, $(" :objargs ")), outNode(str, node.objargs);
  appendStringInfoString(str, $(" :objfuncargs ")), outNode(str, node.objfuncargs);
  appendStringInfo(str, " :args_unspecified %s", node.args_unspecified ? $("true") : $("false"));
}

export function _outAccessPriv(str: StringInfoData, node: AccessPriv): void {
  appendStringInfoString(str, $("ACCESSPRIV"));
  appendStringInfoString(str, $(" :priv_name ")), outToken(str, node.priv_name);
  appendStringInfoString(str, $(" :cols ")), outNode(str, node.cols);
}

export function _outGrantRoleStmt(str: StringInfoData, node: GrantRoleStmt): void {
  appendStringInfoString(str, $("GRANTROLESTMT"));
  appendStringInfoString(str, $(" :granted_roles ")), outNode(str, node.granted_roles);
  appendStringInfoString(str, $(" :grantee_roles ")), outNode(str, node.grantee_roles);
  appendStringInfo(str, " :is_grant %s", node.is_grant ? $("true") : $("false"));
  appendStringInfoString(str, $(" :opt ")), outNode(str, node.opt);
  appendStringInfoString(str, $(" :grantor ")), outNode(str, node.grantor);
  appendStringInfo(str, " :behavior %d", node.behavior | 0);
}

export function _outAlterDefaultPrivilegesStmt(str: StringInfoData, node: AlterDefaultPrivilegesStmt): void {
  appendStringInfoString(str, $("ALTERDEFAULTPRIVILEGESSTMT"));
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfoString(str, $(" :action ")), outNode(str, node.action);
}

export function _outCopyStmt(str: StringInfoData, node: CopyStmt): void {
  appendStringInfoString(str, $("COPYSTMT"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :query ")), outNode(str, node.query);
  appendStringInfoString(str, $(" :attlist ")), outNode(str, node.attlist);
  appendStringInfo(str, " :is_from %s", node.is_from ? $("true") : $("false"));
  appendStringInfo(str, " :is_program %s", node.is_program ? $("true") : $("false"));
  appendStringInfoString(str, $(" :filename ")), outToken(str, node.filename);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfoString(str, $(" :whereClause ")), outNode(str, node.whereClause);
}

export function _outVariableSetStmt(str: StringInfoData, node: VariableSetStmt): void {
  appendStringInfoString(str, $("VARIABLESETSTMT"));
  appendStringInfo(str, " :kind %d", node.kind | 0);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :jumble_args %s", node.jumble_args ? $("true") : $("false"));
  appendStringInfo(str, " :is_local %s", node.is_local ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outVariableShowStmt(str: StringInfoData, node: VariableShowStmt): void {
  appendStringInfoString(str, $("VARIABLESHOWSTMT"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
}

export function _outCreateStmt(str: StringInfoData, node: CreateStmt): void {
  appendStringInfoString(str, $("CREATESTMT"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :tableElts ")), outNode(str, node.tableElts);
  appendStringInfoString(str, $(" :inhRelations ")), outNode(str, node.inhRelations);
  appendStringInfoString(str, $(" :partbound ")), outNode(str, node.partbound);
  appendStringInfoString(str, $(" :partspec ")), outNode(str, node.partspec);
  appendStringInfoString(str, $(" :ofTypename ")), outNode(str, node.ofTypename);
  appendStringInfoString(str, $(" :constraints ")), outNode(str, node.constraints);
  appendStringInfoString(str, $(" :nnconstraints ")), outNode(str, node.nnconstraints);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfo(str, " :oncommit %d", node.oncommit | 0);
  appendStringInfoString(str, $(" :tablespacename ")), outToken(str, node.tablespacename);
  appendStringInfoString(str, $(" :accessMethod ")), outToken(str, node.accessMethod);
  appendStringInfo(str, " :if_not_exists %s", node.if_not_exists ? $("true") : $("false"));
}

export function _outConstraint(str: StringInfoData, node: Constraint): void {
  appendStringInfoString(str, $("CONSTRAINT"));
  appendStringInfo(str, " :contype %d", node.contype | 0);
  appendStringInfoString(str, $(" :conname ")), outToken(str, node.conname);
  appendStringInfo(str, " :deferrable %s", node.deferrable ? $("true") : $("false"));
  appendStringInfo(str, " :initdeferred %s", node.initdeferred ? $("true") : $("false"));
  appendStringInfo(str, " :is_enforced %s", node.is_enforced ? $("true") : $("false"));
  appendStringInfo(str, " :skip_validation %s", node.skip_validation ? $("true") : $("false"));
  appendStringInfo(str, " :initially_valid %s", node.initially_valid ? $("true") : $("false"));
  appendStringInfo(str, " :is_no_inherit %s", node.is_no_inherit ? $("true") : $("false"));
  appendStringInfoString(str, $(" :raw_expr ")), outNode(str, node.raw_expr);
  appendStringInfoString(str, $(" :cooked_expr ")), outToken(str, node.cooked_expr);
  appendStringInfo(str, " :generated_when "), outChar(str, node.generated_when);
  appendStringInfo(str, " :generated_kind "), outChar(str, node.generated_kind);
  appendStringInfo(str, " :nulls_not_distinct %s", node.nulls_not_distinct ? $("true") : $("false"));
  appendStringInfoString(str, $(" :keys ")), outNode(str, node.keys);
  appendStringInfo(str, " :without_overlaps %s", node.without_overlaps ? $("true") : $("false"));
  appendStringInfoString(str, $(" :including ")), outNode(str, node.including);
  appendStringInfoString(str, $(" :exclusions ")), outNode(str, node.exclusions);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfoString(str, $(" :indexname ")), outToken(str, node.indexname);
  appendStringInfoString(str, $(" :indexspace ")), outToken(str, node.indexspace);
  appendStringInfo(str, " :reset_default_tblspc %s", node.reset_default_tblspc ? $("true") : $("false"));
  appendStringInfoString(str, $(" :access_method ")), outToken(str, node.access_method);
  appendStringInfoString(str, $(" :where_clause ")), outNode(str, node.where_clause);
  appendStringInfoString(str, $(" :pktable ")), outNode(str, node.pktable);
  appendStringInfoString(str, $(" :fk_attrs ")), outNode(str, node.fk_attrs);
  appendStringInfoString(str, $(" :pk_attrs ")), outNode(str, node.pk_attrs);
  appendStringInfo(str, " :fk_with_period %s", node.fk_with_period ? $("true") : $("false"));
  appendStringInfo(str, " :pk_with_period %s", node.pk_with_period ? $("true") : $("false"));
  appendStringInfo(str, " :fk_matchtype "), outChar(str, node.fk_matchtype);
  appendStringInfo(str, " :fk_upd_action "), outChar(str, node.fk_upd_action);
  appendStringInfo(str, " :fk_del_action "), outChar(str, node.fk_del_action);
  appendStringInfoString(str, $(" :fk_del_set_cols ")), outNode(str, node.fk_del_set_cols);
  appendStringInfoString(str, $(" :old_conpfeqop ")), outNode(str, node.old_conpfeqop);
  appendStringInfo(str, " :old_pktable_oid %u", node.old_pktable_oid);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCreateTableSpaceStmt(str: StringInfoData, node: CreateTableSpaceStmt): void {
  appendStringInfoString(str, $("CREATETABLESPACESTMT"));
  appendStringInfoString(str, $(" :tablespacename ")), outToken(str, node.tablespacename);
  appendStringInfoString(str, $(" :owner ")), outNode(str, node.owner);
  appendStringInfoString(str, $(" :location ")), outToken(str, node.location);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outDropTableSpaceStmt(str: StringInfoData, node: DropTableSpaceStmt): void {
  appendStringInfoString(str, $("DROPTABLESPACESTMT"));
  appendStringInfoString(str, $(" :tablespacename ")), outToken(str, node.tablespacename);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
}

export function _outAlterTableSpaceOptionsStmt(str: StringInfoData, node: AlterTableSpaceOptionsStmt): void {
  appendStringInfoString(str, $("ALTERTABLESPACEOPTIONSSTMT"));
  appendStringInfoString(str, $(" :tablespacename ")), outToken(str, node.tablespacename);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfo(str, " :isReset %s", node.isReset ? $("true") : $("false"));
}

export function _outAlterTableMoveAllStmt(str: StringInfoData, node: AlterTableMoveAllStmt): void {
  appendStringInfoString(str, $("ALTERTABLEMOVEALLSTMT"));
  appendStringInfoString(str, $(" :orig_tablespacename ")), outToken(str, node.orig_tablespacename);
  appendStringInfo(str, " :objtype %d", node.objtype | 0);
  appendStringInfoString(str, $(" :roles ")), outNode(str, node.roles);
  appendStringInfoString(str, $(" :new_tablespacename ")), outToken(str, node.new_tablespacename);
  appendStringInfo(str, " :nowait %s", node.nowait ? $("true") : $("false"));
}

export function _outCreateExtensionStmt(str: StringInfoData, node: CreateExtensionStmt): void {
  appendStringInfoString(str, $("CREATEEXTENSIONSTMT"));
  appendStringInfoString(str, $(" :extname ")), outToken(str, node.extname);
  appendStringInfo(str, " :if_not_exists %s", node.if_not_exists ? $("true") : $("false"));
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterExtensionStmt(str: StringInfoData, node: AlterExtensionStmt): void {
  appendStringInfoString(str, $("ALTEREXTENSIONSTMT"));
  appendStringInfoString(str, $(" :extname ")), outToken(str, node.extname);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterExtensionContentsStmt(str: StringInfoData, node: AlterExtensionContentsStmt): void {
  appendStringInfoString(str, $("ALTEREXTENSIONCONTENTSSTMT"));
  appendStringInfoString(str, $(" :extname ")), outToken(str, node.extname);
  appendStringInfo(str, " :action %d", node.action);
  appendStringInfo(str, " :objtype %d", node.objtype | 0);
  appendStringInfoString(str, $(" :object ")), outNode(str, node.object);
}

export function _outCreateFdwStmt(str: StringInfoData, node: CreateFdwStmt): void {
  appendStringInfoString(str, $("CREATEFDWSTMT"));
  appendStringInfoString(str, $(" :fdwname ")), outToken(str, node.fdwname);
  appendStringInfoString(str, $(" :func_options ")), outNode(str, node.func_options);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterFdwStmt(str: StringInfoData, node: AlterFdwStmt): void {
  appendStringInfoString(str, $("ALTERFDWSTMT"));
  appendStringInfoString(str, $(" :fdwname ")), outToken(str, node.fdwname);
  appendStringInfoString(str, $(" :func_options ")), outNode(str, node.func_options);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outCreateForeignServerStmt(str: StringInfoData, node: CreateForeignServerStmt): void {
  appendStringInfoString(str, $("CREATEFOREIGNSERVERSTMT"));
  appendStringInfoString(str, $(" :servername ")), outToken(str, node.servername);
  appendStringInfoString(str, $(" :servertype ")), outToken(str, node.servertype);
  appendStringInfoString(str, $(" :version ")), outToken(str, node.version);
  appendStringInfoString(str, $(" :fdwname ")), outToken(str, node.fdwname);
  appendStringInfo(str, " :if_not_exists %s", node.if_not_exists ? $("true") : $("false"));
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterForeignServerStmt(str: StringInfoData, node: AlterForeignServerStmt): void {
  appendStringInfoString(str, $("ALTERFOREIGNSERVERSTMT"));
  appendStringInfoString(str, $(" :servername ")), outToken(str, node.servername);
  appendStringInfoString(str, $(" :version ")), outToken(str, node.version);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfo(str, " :has_version %s", node.has_version ? $("true") : $("false"));
}

export function _outCreateForeignTableStmt(str: StringInfoData, node: CreateForeignTableStmt): void {
  appendStringInfoString(str, $("CREATEFOREIGNTABLESTMT"));
  appendStringInfoString(str, $(" :base.relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :base.tableElts ")), outNode(str, node.tableElts);
  appendStringInfoString(str, $(" :base.inhRelations ")), outNode(str, node.inhRelations);
  appendStringInfoString(str, $(" :base.partbound ")), outNode(str, node.partbound);
  appendStringInfoString(str, $(" :base.partspec ")), outNode(str, node.partspec);
  appendStringInfoString(str, $(" :base.ofTypename ")), outNode(str, node.ofTypename);
  appendStringInfoString(str, $(" :base.constraints ")), outNode(str, node.constraints);
  appendStringInfoString(str, $(" :base.nnconstraints ")), outNode(str, node.nnconstraints);
  appendStringInfoString(str, $(" :base.options ")), outNode(str, node.options);
  appendStringInfo(str, " :base.oncommit %d", node.oncommit | 0);
  appendStringInfoString(str, $(" :base.tablespacename ")), outToken(str, node.tablespacename);
  appendStringInfoString(str, $(" :base.accessMethod ")), outToken(str, node.accessMethod);
  appendStringInfo(str, " :base.if_not_exists %s", node.if_not_exists ? $("true") : $("false"));
  appendStringInfoString(str, $(" :servername ")), outToken(str, node.servername);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options_);
}

export function _outCreateUserMappingStmt(str: StringInfoData, node: CreateUserMappingStmt): void {
  appendStringInfoString(str, $("CREATEUSERMAPPINGSTMT"));
  appendStringInfoString(str, $(" :user ")), outNode(str, node.user);
  appendStringInfoString(str, $(" :servername ")), outToken(str, node.servername);
  appendStringInfo(str, " :if_not_exists %s", node.if_not_exists ? $("true") : $("false"));
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterUserMappingStmt(str: StringInfoData, node: AlterUserMappingStmt): void {
  appendStringInfoString(str, $("ALTERUSERMAPPINGSTMT"));
  appendStringInfoString(str, $(" :user ")), outNode(str, node.user);
  appendStringInfoString(str, $(" :servername ")), outToken(str, node.servername);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outDropUserMappingStmt(str: StringInfoData, node: DropUserMappingStmt): void {
  appendStringInfoString(str, $("DROPUSERMAPPINGSTMT"));
  appendStringInfoString(str, $(" :user ")), outNode(str, node.user);
  appendStringInfoString(str, $(" :servername ")), outToken(str, node.servername);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
}

export function _outImportForeignSchemaStmt(str: StringInfoData, node: ImportForeignSchemaStmt): void {
  appendStringInfoString(str, $("IMPORTFOREIGNSCHEMASTMT"));
  appendStringInfoString(str, $(" :server_name ")), outToken(str, node.server_name);
  appendStringInfoString(str, $(" :remote_schema ")), outToken(str, node.remote_schema);
  appendStringInfoString(str, $(" :local_schema ")), outToken(str, node.local_schema);
  appendStringInfo(str, " :list_type %d", node.list_type | 0);
  appendStringInfoString(str, $(" :table_list ")), outNode(str, node.table_list);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outCreatePolicyStmt(str: StringInfoData, node: CreatePolicyStmt): void {
  appendStringInfoString(str, $("CREATEPOLICYSTMT"));
  appendStringInfoString(str, $(" :policy_name ")), outToken(str, node.policy_name);
  appendStringInfoString(str, $(" :table ")), outNode(str, node.table);
  appendStringInfoString(str, $(" :cmd_name ")), outToken(str, node.cmd_name);
  appendStringInfo(str, " :permissive %s", node.permissive ? $("true") : $("false"));
  appendStringInfoString(str, $(" :roles ")), outNode(str, node.roles);
  appendStringInfoString(str, $(" :qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :with_check ")), outNode(str, node.with_check);
}

export function _outAlterPolicyStmt(str: StringInfoData, node: AlterPolicyStmt): void {
  appendStringInfoString(str, $("ALTERPOLICYSTMT"));
  appendStringInfoString(str, $(" :policy_name ")), outToken(str, node.policy_name);
  appendStringInfoString(str, $(" :table ")), outNode(str, node.table);
  appendStringInfoString(str, $(" :roles ")), outNode(str, node.roles);
  appendStringInfoString(str, $(" :qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :with_check ")), outNode(str, node.with_check);
}

export function _outCreateAmStmt(str: StringInfoData, node: CreateAmStmt): void {
  appendStringInfoString(str, $("CREATEAMSTMT"));
  appendStringInfoString(str, $(" :amname ")), outToken(str, node.amname);
  appendStringInfoString(str, $(" :handler_name ")), outNode(str, node.handler_name);
  appendStringInfo(str, " :amtype "), outChar(str, node.amtype);
}

export function _outCreateTrigStmt(str: StringInfoData, node: CreateTrigStmt): void {
  appendStringInfoString(str, $("CREATETRIGSTMT"));
  appendStringInfo(str, " :replace %s", node.replace ? $("true") : $("false"));
  appendStringInfo(str, " :isconstraint %s", node.isconstraint ? $("true") : $("false"));
  appendStringInfoString(str, $(" :trigname ")), outToken(str, node.trigname);
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :funcname ")), outNode(str, node.funcname);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :row %s", node.row ? $("true") : $("false"));
  appendStringInfo(str, " :timing %d", node.timing);
  appendStringInfo(str, " :events %d", node.events);
  appendStringInfoString(str, $(" :columns ")), outNode(str, node.columns);
  appendStringInfoString(str, $(" :whenClause ")), outNode(str, node.whenClause);
  appendStringInfoString(str, $(" :transitionRels ")), outNode(str, node.transitionRels);
  appendStringInfo(str, " :deferrable %s", node.deferrable ? $("true") : $("false"));
  appendStringInfo(str, " :initdeferred %s", node.initdeferred ? $("true") : $("false"));
  appendStringInfoString(str, $(" :constrrel ")), outNode(str, node.constrrel);
}

export function _outCreateEventTrigStmt(str: StringInfoData, node: CreateEventTrigStmt): void {
  appendStringInfoString(str, $("CREATEEVENTTRIGSTMT"));
  appendStringInfoString(str, $(" :trigname ")), outToken(str, node.trigname);
  appendStringInfoString(str, $(" :eventname ")), outToken(str, node.eventname);
  appendStringInfoString(str, $(" :whenclause ")), outNode(str, node.whenclause);
  appendStringInfoString(str, $(" :funcname ")), outNode(str, node.funcname);
}

export function _outAlterEventTrigStmt(str: StringInfoData, node: AlterEventTrigStmt): void {
  appendStringInfoString(str, $("ALTEREVENTTRIGSTMT"));
  appendStringInfoString(str, $(" :trigname ")), outToken(str, node.trigname);
  appendStringInfo(str, " :tgenabled "), outChar(str, node.tgenabled);
}

export function _outCreatePLangStmt(str: StringInfoData, node: CreatePLangStmt): void {
  appendStringInfoString(str, $("CREATEPLANGSTMT"));
  appendStringInfo(str, " :replace %s", node.replace ? $("true") : $("false"));
  appendStringInfoString(str, $(" :plname ")), outToken(str, node.plname);
  appendStringInfoString(str, $(" :plhandler ")), outNode(str, node.plhandler);
  appendStringInfoString(str, $(" :plinline ")), outNode(str, node.plinline);
  appendStringInfoString(str, $(" :plvalidator ")), outNode(str, node.plvalidator);
  appendStringInfo(str, " :pltrusted %s", node.pltrusted ? $("true") : $("false"));
}

export function _outCreateRoleStmt(str: StringInfoData, node: CreateRoleStmt): void {
  appendStringInfoString(str, $("CREATEROLESTMT"));
  appendStringInfo(str, " :stmt_type %d", node.stmt_type | 0);
  appendStringInfoString(str, $(" :role ")), outToken(str, node.role);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterRoleStmt(str: StringInfoData, node: AlterRoleStmt): void {
  appendStringInfoString(str, $("ALTERROLESTMT"));
  appendStringInfoString(str, $(" :role ")), outNode(str, node.role);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfo(str, " :action %d", node.action);
}

export function _outAlterRoleSetStmt(str: StringInfoData, node: AlterRoleSetStmt): void {
  appendStringInfoString(str, $("ALTERROLESETSTMT"));
  appendStringInfoString(str, $(" :role ")), outNode(str, node.role);
  appendStringInfoString(str, $(" :database ")), outToken(str, node.database);
  appendStringInfoString(str, $(" :setstmt ")), outNode(str, node.setstmt);
}

export function _outDropRoleStmt(str: StringInfoData, node: DropRoleStmt): void {
  appendStringInfoString(str, $("DROPROLESTMT"));
  appendStringInfoString(str, $(" :roles ")), outNode(str, node.roles);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
}

export function _outCreateSeqStmt(str: StringInfoData, node: CreateSeqStmt): void {
  appendStringInfoString(str, $("CREATESEQSTMT"));
  appendStringInfoString(str, $(" :sequence ")), outNode(str, node.sequence);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfo(str, " :ownerId %u", node.ownerId);
  appendStringInfo(str, " :for_identity %s", node.for_identity ? $("true") : $("false"));
  appendStringInfo(str, " :if_not_exists %s", node.if_not_exists ? $("true") : $("false"));
}

export function _outAlterSeqStmt(str: StringInfoData, node: AlterSeqStmt): void {
  appendStringInfoString(str, $("ALTERSEQSTMT"));
  appendStringInfoString(str, $(" :sequence ")), outNode(str, node.sequence);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfo(str, " :for_identity %s", node.for_identity ? $("true") : $("false"));
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
}

export function _outDefineStmt(str: StringInfoData, node: DefineStmt): void {
  appendStringInfoString(str, $("DEFINESTMT"));
  appendStringInfo(str, " :kind %d", node.kind | 0);
  appendStringInfo(str, " :oldstyle %s", node.oldstyle ? $("true") : $("false"));
  appendStringInfoString(str, $(" :defnames ")), outNode(str, node.defnames);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfoString(str, $(" :definition ")), outNode(str, node.definition);
  appendStringInfo(str, " :if_not_exists %s", node.if_not_exists ? $("true") : $("false"));
  appendStringInfo(str, " :replace %s", node.replace ? $("true") : $("false"));
}

export function _outCreateDomainStmt(str: StringInfoData, node: CreateDomainStmt): void {
  appendStringInfoString(str, $("CREATEDOMAINSTMT"));
  appendStringInfoString(str, $(" :domainname ")), outNode(str, node.domainname);
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfoString(str, $(" :collClause ")), outNode(str, node.collClause);
  appendStringInfoString(str, $(" :constraints ")), outNode(str, node.constraints);
}

export function _outCreateOpClassStmt(str: StringInfoData, node: CreateOpClassStmt): void {
  appendStringInfoString(str, $("CREATEOPCLASSSTMT"));
  appendStringInfoString(str, $(" :opclassname ")), outNode(str, node.opclassname);
  appendStringInfoString(str, $(" :opfamilyname ")), outNode(str, node.opfamilyname);
  appendStringInfoString(str, $(" :amname ")), outToken(str, node.amname);
  appendStringInfoString(str, $(" :datatype ")), outNode(str, node.datatype);
  appendStringInfoString(str, $(" :items ")), outNode(str, node.items);
  appendStringInfo(str, " :isDefault %s", node.isDefault ? $("true") : $("false"));
}

export function _outCreateOpClassItem(str: StringInfoData, node: CreateOpClassItem): void {
  appendStringInfoString(str, $("CREATEOPCLASSITEM"));
  appendStringInfo(str, " :itemtype %d", node.itemtype);
  appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
  appendStringInfo(str, " :number %d", node.number);
  appendStringInfoString(str, $(" :order_family ")), outNode(str, node.order_family);
  appendStringInfoString(str, $(" :class_args ")), outNode(str, node.class_args);
  appendStringInfoString(str, $(" :storedtype ")), outNode(str, node.storedtype);
}

export function _outCreateOpFamilyStmt(str: StringInfoData, node: CreateOpFamilyStmt): void {
  appendStringInfoString(str, $("CREATEOPFAMILYSTMT"));
  appendStringInfoString(str, $(" :opfamilyname ")), outNode(str, node.opfamilyname);
  appendStringInfoString(str, $(" :amname ")), outToken(str, node.amname);
}

export function _outAlterOpFamilyStmt(str: StringInfoData, node: AlterOpFamilyStmt): void {
  appendStringInfoString(str, $("ALTEROPFAMILYSTMT"));
  appendStringInfoString(str, $(" :opfamilyname ")), outNode(str, node.opfamilyname);
  appendStringInfoString(str, $(" :amname ")), outToken(str, node.amname);
  appendStringInfo(str, " :isDrop %s", node.isDrop ? $("true") : $("false"));
  appendStringInfoString(str, $(" :items ")), outNode(str, node.items);
}

export function _outDropStmt(str: StringInfoData, node: DropStmt): void {
  appendStringInfoString(str, $("DROPSTMT"));
  appendStringInfoString(str, $(" :objects ")), outNode(str, node.objects);
  appendStringInfo(str, " :removeType %d", node.removeType | 0);
  appendStringInfo(str, " :behavior %d", node.behavior | 0);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
  appendStringInfo(str, " :concurrent %s", node.concurrent ? $("true") : $("false"));
}

export function _outTruncateStmt(str: StringInfoData, node: TruncateStmt): void {
  appendStringInfoString(str, $("TRUNCATESTMT"));
  appendStringInfoString(str, $(" :relations ")), outNode(str, node.relations);
  appendStringInfo(str, " :restart_seqs %s", node.restart_seqs ? $("true") : $("false"));
  appendStringInfo(str, " :behavior %d", node.behavior | 0);
}

export function _outCommentStmt(str: StringInfoData, node: CommentStmt): void {
  appendStringInfoString(str, $("COMMENTSTMT"));
  appendStringInfo(str, " :objtype %d", node.objtype | 0);
  appendStringInfoString(str, $(" :object ")), outNode(str, node.object);
  appendStringInfoString(str, $(" :comment ")), outToken(str, node.comment);
}

export function _outSecLabelStmt(str: StringInfoData, node: SecLabelStmt): void {
  appendStringInfoString(str, $("SECLABELSTMT"));
  appendStringInfo(str, " :objtype %d", node.objtype | 0);
  appendStringInfoString(str, $(" :object ")), outNode(str, node.object);
  appendStringInfoString(str, $(" :provider ")), outToken(str, node.provider);
  appendStringInfoString(str, $(" :label ")), outToken(str, node.label);
}

export function _outDeclareCursorStmt(str: StringInfoData, node: DeclareCursorStmt): void {
  appendStringInfoString(str, $("DECLARECURSORSTMT"));
  appendStringInfoString(str, $(" :portalname ")), outToken(str, node.portalname);
  appendStringInfo(str, " :options %d", node.options);
  appendStringInfoString(str, $(" :query ")), outNode(str, node.query);
}

export function _outClosePortalStmt(str: StringInfoData, node: ClosePortalStmt): void {
  appendStringInfoString(str, $("CLOSEPORTALSTMT"));
  appendStringInfoString(str, $(" :portalname ")), outToken(str, node.portalname);
}

export function _outFetchStmt(str: StringInfoData, node: FetchStmt): void {
  appendStringInfoString(str, $("FETCHSTMT"));
  appendStringInfo(str, " :direction %d", node.direction | 0);
  appendStringInfo(str, " :howMany %ld", node.howMany);
  appendStringInfoString(str, $(" :portalname ")), outToken(str, node.portalname);
  appendStringInfo(str, " :ismove %s", node.ismove ? $("true") : $("false"));
  appendStringInfo(str, " :direction_keyword %d", node.direction_keyword | 0);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outIndexStmt(str: StringInfoData, node: IndexStmt): void {
  appendStringInfoString(str, $("INDEXSTMT"));
  appendStringInfoString(str, $(" :idxname ")), outToken(str, node.idxname);
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :accessMethod ")), outToken(str, node.accessMethod);
  appendStringInfoString(str, $(" :tableSpace ")), outToken(str, node.tableSpace);
  appendStringInfoString(str, $(" :indexParams ")), outNode(str, node.indexParams);
  appendStringInfoString(str, $(" :indexIncludingParams ")), outNode(str, node.indexIncludingParams);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfoString(str, $(" :whereClause ")), outNode(str, node.whereClause);
  appendStringInfoString(str, $(" :excludeOpNames ")), outNode(str, node.excludeOpNames);
  appendStringInfoString(str, $(" :idxcomment ")), outToken(str, node.idxcomment);
  appendStringInfo(str, " :indexOid %u", node.indexOid);
  appendStringInfo(str, " :oldNumber %u", node.oldNumber);
  appendStringInfo(str, " :oldCreateSubid %u", node.oldCreateSubid);
  appendStringInfo(str, " :oldFirstRelfilelocatorSubid %u", node.oldFirstRelfilelocatorSubid);
  appendStringInfo(str, " :unique %s", node.unique ? $("true") : $("false"));
  appendStringInfo(str, " :nulls_not_distinct %s", node.nulls_not_distinct ? $("true") : $("false"));
  appendStringInfo(str, " :primary %s", node.primary ? $("true") : $("false"));
  appendStringInfo(str, " :isconstraint %s", node.isconstraint ? $("true") : $("false"));
  appendStringInfo(str, " :iswithoutoverlaps %s", node.iswithoutoverlaps ? $("true") : $("false"));
  appendStringInfo(str, " :deferrable %s", node.deferrable ? $("true") : $("false"));
  appendStringInfo(str, " :initdeferred %s", node.initdeferred ? $("true") : $("false"));
  appendStringInfo(str, " :transformed %s", node.transformed ? $("true") : $("false"));
  appendStringInfo(str, " :concurrent %s", node.concurrent ? $("true") : $("false"));
  appendStringInfo(str, " :if_not_exists %s", node.if_not_exists ? $("true") : $("false"));
  appendStringInfo(str, " :reset_default_tblspc %s", node.reset_default_tblspc ? $("true") : $("false"));
}

export function _outCreateStatsStmt(str: StringInfoData, node: CreateStatsStmt): void {
  appendStringInfoString(str, $("CREATESTATSSTMT"));
  appendStringInfoString(str, $(" :defnames ")), outNode(str, node.defnames);
  appendStringInfoString(str, $(" :stat_types ")), outNode(str, node.stat_types);
  appendStringInfoString(str, $(" :exprs ")), outNode(str, node.exprs);
  appendStringInfoString(str, $(" :relations ")), outNode(str, node.relations);
  appendStringInfoString(str, $(" :stxcomment ")), outToken(str, node.stxcomment);
  appendStringInfo(str, " :transformed %s", node.transformed ? $("true") : $("false"));
  appendStringInfo(str, " :if_not_exists %s", node.if_not_exists ? $("true") : $("false"));
  appendStringInfo(str, " :owner %u", node.owner);
}

export function _outStatsElem(str: StringInfoData, node: StatsElem): void {
  appendStringInfoString(str, $("STATSELEM"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
}

export function _outAlterStatsStmt(str: StringInfoData, node: AlterStatsStmt): void {
  appendStringInfoString(str, $("ALTERSTATSSTMT"));
  appendStringInfoString(str, $(" :defnames ")), outNode(str, node.defnames);
  appendStringInfoString(str, $(" :stxstattarget ")), outNode(str, node.stxstattarget);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
}

export function _outCreateFunctionStmt(str: StringInfoData, node: CreateFunctionStmt): void {
  appendStringInfoString(str, $("CREATEFUNCTIONSTMT"));
  appendStringInfo(str, " :is_procedure %s", node.is_procedure ? $("true") : $("false"));
  appendStringInfo(str, " :replace %s", node.replace ? $("true") : $("false"));
  appendStringInfoString(str, $(" :funcname ")), outNode(str, node.funcname);
  appendStringInfoString(str, $(" :parameters ")), outNode(str, node.parameters);
  appendStringInfoString(str, $(" :returnType ")), outNode(str, node.returnType);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfoString(str, $(" :sql_body ")), outNode(str, node.sql_body);
}

export function _outFunctionParameter(str: StringInfoData, node: FunctionParameter): void {
  appendStringInfoString(str, $("FUNCTIONPARAMETER"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :argType ")), outNode(str, node.argType);
  appendStringInfo(str, " :mode %d", node.mode | 0);
  appendStringInfoString(str, $(" :defexpr ")), outNode(str, node.defexpr);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outAlterFunctionStmt(str: StringInfoData, node: AlterFunctionStmt): void {
  appendStringInfoString(str, $("ALTERFUNCTIONSTMT"));
  appendStringInfo(str, " :objtype %d", node.objtype | 0);
  appendStringInfoString(str, $(" :func ")), outNode(str, node.func);
  appendStringInfoString(str, $(" :actions ")), outNode(str, node.actions);
}

export function _outDoStmt(str: StringInfoData, node: DoStmt): void {
  appendStringInfoString(str, $("DOSTMT"));
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
}

export function _outCallStmt(str: StringInfoData, node: CallStmt): void {
  appendStringInfoString(str, $("CALLSTMT"));
  appendStringInfoString(str, $(" :funccall ")), outNode(str, node.funccall);
  appendStringInfoString(str, $(" :funcexpr ")), outNode(str, node.funcexpr);
  appendStringInfoString(str, $(" :outargs ")), outNode(str, node.outargs);
}

export function _outRenameStmt(str: StringInfoData, node: RenameStmt): void {
  appendStringInfoString(str, $("RENAMESTMT"));
  appendStringInfo(str, " :renameType %d", node.renameType | 0);
  appendStringInfo(str, " :relationType %d", node.relationType | 0);
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :object ")), outNode(str, node.object);
  appendStringInfoString(str, $(" :subname ")), outToken(str, node.subname);
  appendStringInfoString(str, $(" :newname ")), outToken(str, node.newname);
  appendStringInfo(str, " :behavior %d", node.behavior | 0);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
}

export function _outAlterObjectDependsStmt(str: StringInfoData, node: AlterObjectDependsStmt): void {
  appendStringInfoString(str, $("ALTEROBJECTDEPENDSSTMT"));
  appendStringInfo(str, " :objectType %d", node.objectType | 0);
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :object ")), outNode(str, node.object);
  appendStringInfoString(str, $(" :extname ")), outNode(str, node.extname);
  appendStringInfo(str, " :remove %s", node.remove ? $("true") : $("false"));
}

export function _outAlterObjectSchemaStmt(str: StringInfoData, node: AlterObjectSchemaStmt): void {
  appendStringInfoString(str, $("ALTEROBJECTSCHEMASTMT"));
  appendStringInfo(str, " :objectType %d", node.objectType | 0);
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :object ")), outNode(str, node.object);
  appendStringInfoString(str, $(" :newschema ")), outToken(str, node.newschema);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
}

export function _outAlterOwnerStmt(str: StringInfoData, node: AlterOwnerStmt): void {
  appendStringInfoString(str, $("ALTEROWNERSTMT"));
  appendStringInfo(str, " :objectType %d", node.objectType | 0);
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :object ")), outNode(str, node.object);
  appendStringInfoString(str, $(" :newowner ")), outNode(str, node.newowner);
}

export function _outAlterOperatorStmt(str: StringInfoData, node: AlterOperatorStmt): void {
  appendStringInfoString(str, $("ALTEROPERATORSTMT"));
  appendStringInfoString(str, $(" :opername ")), outNode(str, node.opername);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterTypeStmt(str: StringInfoData, node: AlterTypeStmt): void {
  appendStringInfoString(str, $("ALTERTYPESTMT"));
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outRuleStmt(str: StringInfoData, node: RuleStmt): void {
  appendStringInfoString(str, $("RULESTMT"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :rulename ")), outToken(str, node.rulename);
  appendStringInfoString(str, $(" :whereClause ")), outNode(str, node.whereClause);
  appendStringInfo(str, " :event %d", node.event | 0);
  appendStringInfo(str, " :instead %s", node.instead ? $("true") : $("false"));
  appendStringInfoString(str, $(" :actions ")), outNode(str, node.actions);
  appendStringInfo(str, " :replace %s", node.replace ? $("true") : $("false"));
}

export function _outNotifyStmt(str: StringInfoData, node: NotifyStmt): void {
  appendStringInfoString(str, $("NOTIFYSTMT"));
  appendStringInfoString(str, $(" :conditionname ")), outToken(str, node.conditionname);
  appendStringInfoString(str, $(" :payload ")), outToken(str, node.payload);
}

export function _outListenStmt(str: StringInfoData, node: ListenStmt): void {
  appendStringInfoString(str, $("LISTENSTMT"));
  appendStringInfoString(str, $(" :conditionname ")), outToken(str, node.conditionname);
}

export function _outUnlistenStmt(str: StringInfoData, node: UnlistenStmt): void {
  appendStringInfoString(str, $("UNLISTENSTMT"));
  appendStringInfoString(str, $(" :conditionname ")), outToken(str, node.conditionname);
}

export function _outTransactionStmt(str: StringInfoData, node: TransactionStmt): void {
  appendStringInfoString(str, $("TRANSACTIONSTMT"));
  appendStringInfo(str, " :kind %d", node.kind | 0);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfoString(str, $(" :savepoint_name ")), outToken(str, node.savepoint_name);
  appendStringInfoString(str, $(" :gid ")), outToken(str, node.gid);
  appendStringInfo(str, " :chain %s", node.chain ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCompositeTypeStmt(str: StringInfoData, node: CompositeTypeStmt): void {
  appendStringInfoString(str, $("COMPOSITETYPESTMT"));
  appendStringInfoString(str, $(" :typevar ")), outNode(str, node.typevar);
  appendStringInfoString(str, $(" :coldeflist ")), outNode(str, node.coldeflist);
}

export function _outCreateEnumStmt(str: StringInfoData, node: CreateEnumStmt): void {
  appendStringInfoString(str, $("CREATEENUMSTMT"));
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfoString(str, $(" :vals ")), outNode(str, node.vals);
}

export function _outCreateRangeStmt(str: StringInfoData, node: CreateRangeStmt): void {
  appendStringInfoString(str, $("CREATERANGESTMT"));
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfoString(str, $(" :params ")), outNode(str, node.params);
}

export function _outAlterEnumStmt(str: StringInfoData, node: AlterEnumStmt): void {
  appendStringInfoString(str, $("ALTERENUMSTMT"));
  appendStringInfoString(str, $(" :typeName ")), outNode(str, node.typeName);
  appendStringInfoString(str, $(" :oldVal ")), outToken(str, node.oldVal);
  appendStringInfoString(str, $(" :newVal ")), outToken(str, node.newVal);
  appendStringInfoString(str, $(" :newValNeighbor ")), outToken(str, node.newValNeighbor);
  appendStringInfo(str, " :newValIsAfter %s", node.newValIsAfter ? $("true") : $("false"));
  appendStringInfo(str, " :skipIfNewValExists %s", node.skipIfNewValExists ? $("true") : $("false"));
}

export function _outViewStmt(str: StringInfoData, node: ViewStmt): void {
  appendStringInfoString(str, $("VIEWSTMT"));
  appendStringInfoString(str, $(" :view ")), outNode(str, node.view);
  appendStringInfoString(str, $(" :aliases ")), outNode(str, node.aliases);
  appendStringInfoString(str, $(" :query ")), outNode(str, node.query);
  appendStringInfo(str, " :replace %s", node.replace ? $("true") : $("false"));
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfo(str, " :withCheckOption %d", node.withCheckOption | 0);
}

export function _outLoadStmt(str: StringInfoData, node: LoadStmt): void {
  appendStringInfoString(str, $("LOADSTMT"));
  appendStringInfoString(str, $(" :filename ")), outToken(str, node.filename);
}

export function _outCreatedbStmt(str: StringInfoData, node: CreatedbStmt): void {
  appendStringInfoString(str, $("CREATEDBSTMT"));
  appendStringInfoString(str, $(" :dbname ")), outToken(str, node.dbname);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterDatabaseStmt(str: StringInfoData, node: AlterDatabaseStmt): void {
  appendStringInfoString(str, $("ALTERDATABASESTMT"));
  appendStringInfoString(str, $(" :dbname ")), outToken(str, node.dbname);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterDatabaseRefreshCollStmt(str: StringInfoData, node: AlterDatabaseRefreshCollStmt): void {
  appendStringInfoString(str, $("ALTERDATABASEREFRESHCOLLSTMT"));
  appendStringInfoString(str, $(" :dbname ")), outToken(str, node.dbname);
}

export function _outAlterDatabaseSetStmt(str: StringInfoData, node: AlterDatabaseSetStmt): void {
  appendStringInfoString(str, $("ALTERDATABASESETSTMT"));
  appendStringInfoString(str, $(" :dbname ")), outToken(str, node.dbname);
  appendStringInfoString(str, $(" :setstmt ")), outNode(str, node.setstmt);
}

export function _outDropdbStmt(str: StringInfoData, node: DropdbStmt): void {
  appendStringInfoString(str, $("DROPDBSTMT"));
  appendStringInfoString(str, $(" :dbname ")), outToken(str, node.dbname);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterSystemStmt(str: StringInfoData, node: AlterSystemStmt): void {
  appendStringInfoString(str, $("ALTERSYSTEMSTMT"));
  appendStringInfoString(str, $(" :setstmt ")), outNode(str, node.setstmt);
}

export function _outVacuumStmt(str: StringInfoData, node: VacuumStmt): void {
  appendStringInfoString(str, $("VACUUMSTMT"));
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfoString(str, $(" :rels ")), outNode(str, node.rels);
  appendStringInfo(str, " :is_vacuumcmd %s", node.is_vacuumcmd ? $("true") : $("false"));
}

export function _outVacuumRelation(str: StringInfoData, node: VacuumRelation): void {
  appendStringInfoString(str, $("VACUUMRELATION"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfo(str, " :oid %u", node.oid);
  appendStringInfoString(str, $(" :va_cols ")), outNode(str, node.va_cols);
}

export function _outRepackStmt(str: StringInfoData, node: RepackStmt): void {
  appendStringInfoString(str, $("REPACKSTMT"));
  appendStringInfo(str, " :command %d", node.command | 0);
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :indexname ")), outToken(str, node.indexname);
  appendStringInfo(str, " :usingindex %s", node.usingindex ? $("true") : $("false"));
  appendStringInfoString(str, $(" :params ")), outNode(str, node.params);
}

export function _outExplainStmt(str: StringInfoData, node: ExplainStmt): void {
  appendStringInfoString(str, $("EXPLAINSTMT"));
  appendStringInfoString(str, $(" :query ")), outNode(str, node.query);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outCreateTableAsStmt(str: StringInfoData, node: CreateTableAsStmt): void {
  appendStringInfoString(str, $("CREATETABLEASSTMT"));
  appendStringInfoString(str, $(" :query ")), outNode(str, node.query);
  appendStringInfoString(str, $(" :into ")), outNode(str, node.into);
  appendStringInfo(str, " :objtype %d", node.objtype | 0);
  appendStringInfo(str, " :is_select_into %s", node.is_select_into ? $("true") : $("false"));
  appendStringInfo(str, " :if_not_exists %s", node.if_not_exists ? $("true") : $("false"));
}

export function _outRefreshMatViewStmt(str: StringInfoData, node: RefreshMatViewStmt): void {
  appendStringInfoString(str, $("REFRESHMATVIEWSTMT"));
  appendStringInfo(str, " :concurrent %s", node.concurrent ? $("true") : $("false"));
  appendStringInfo(str, " :skipData %s", node.skipData ? $("true") : $("false"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
}

export function _outCheckPointStmt(str: StringInfoData, node: CheckPointStmt): void {
  appendStringInfoString(str, $("CHECKPOINTSTMT"));
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outDiscardStmt(str: StringInfoData, node: DiscardStmt): void {
  appendStringInfoString(str, $("DISCARDSTMT"));
  appendStringInfo(str, " :target %d", node.target | 0);
}

export function _outLockStmt(str: StringInfoData, node: LockStmt): void {
  appendStringInfoString(str, $("LOCKSTMT"));
  appendStringInfoString(str, $(" :relations ")), outNode(str, node.relations);
  appendStringInfo(str, " :mode %d", node.mode);
  appendStringInfo(str, " :nowait %s", node.nowait ? $("true") : $("false"));
}

export function _outConstraintsSetStmt(str: StringInfoData, node: ConstraintsSetStmt): void {
  appendStringInfoString(str, $("CONSTRAINTSSETSTMT"));
  appendStringInfoString(str, $(" :constraints ")), outNode(str, node.constraints);
  appendStringInfo(str, " :deferred %s", node.deferred ? $("true") : $("false"));
}

export function _outReindexStmt(str: StringInfoData, node: ReindexStmt): void {
  appendStringInfoString(str, $("REINDEXSTMT"));
  appendStringInfo(str, " :kind %d", node.kind | 0);
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :params ")), outNode(str, node.params);
}

export function _outCreateConversionStmt(str: StringInfoData, node: CreateConversionStmt): void {
  appendStringInfoString(str, $("CREATECONVERSIONSTMT"));
  appendStringInfoString(str, $(" :conversion_name ")), outNode(str, node.conversion_name);
  appendStringInfoString(str, $(" :for_encoding_name ")), outToken(str, node.for_encoding_name);
  appendStringInfoString(str, $(" :to_encoding_name ")), outToken(str, node.to_encoding_name);
  appendStringInfoString(str, $(" :func_name ")), outNode(str, node.func_name);
  appendStringInfo(str, " :def %s", node.def ? $("true") : $("false"));
}

export function _outCreateCastStmt(str: StringInfoData, node: CreateCastStmt): void {
  appendStringInfoString(str, $("CREATECASTSTMT"));
  appendStringInfoString(str, $(" :sourcetype ")), outNode(str, node.sourcetype);
  appendStringInfoString(str, $(" :targettype ")), outNode(str, node.targettype);
  appendStringInfoString(str, $(" :func ")), outNode(str, node.func);
  appendStringInfo(str, " :context %d", node.context | 0);
  appendStringInfo(str, " :inout %s", node.inout ? $("true") : $("false"));
}

export function _outCreateTransformStmt(str: StringInfoData, node: CreateTransformStmt): void {
  appendStringInfoString(str, $("CREATETRANSFORMSTMT"));
  appendStringInfo(str, " :replace %s", node.replace ? $("true") : $("false"));
  appendStringInfoString(str, $(" :type_name ")), outNode(str, node.type_name);
  appendStringInfoString(str, $(" :lang ")), outToken(str, node.lang);
  appendStringInfoString(str, $(" :fromsql ")), outNode(str, node.fromsql);
  appendStringInfoString(str, $(" :tosql ")), outNode(str, node.tosql);
}

export function _outPrepareStmt(str: StringInfoData, node: PrepareStmt): void {
  appendStringInfoString(str, $("PREPARESTMT"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :argtypes ")), outNode(str, node.argtypes);
  appendStringInfoString(str, $(" :query ")), outNode(str, node.query);
}

export function _outExecuteStmt(str: StringInfoData, node: ExecuteStmt): void {
  appendStringInfoString(str, $("EXECUTESTMT"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :params ")), outNode(str, node.params);
}

export function _outDeallocateStmt(str: StringInfoData, node: DeallocateStmt): void {
  appendStringInfoString(str, $("DEALLOCATESTMT"));
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfo(str, " :isall %s", node.isall ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outDropOwnedStmt(str: StringInfoData, node: DropOwnedStmt): void {
  appendStringInfoString(str, $("DROPOWNEDSTMT"));
  appendStringInfoString(str, $(" :roles ")), outNode(str, node.roles);
  appendStringInfo(str, " :behavior %d", node.behavior | 0);
}

export function _outReassignOwnedStmt(str: StringInfoData, node: ReassignOwnedStmt): void {
  appendStringInfoString(str, $("REASSIGNOWNEDSTMT"));
  appendStringInfoString(str, $(" :roles ")), outNode(str, node.roles);
  appendStringInfoString(str, $(" :newrole ")), outNode(str, node.newrole);
}

export function _outAlterTSDictionaryStmt(str: StringInfoData, node: AlterTSDictionaryStmt): void {
  appendStringInfoString(str, $("ALTERTSDICTIONARYSTMT"));
  appendStringInfoString(str, $(" :dictname ")), outNode(str, node.dictname);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterTSConfigurationStmt(str: StringInfoData, node: AlterTSConfigurationStmt): void {
  appendStringInfoString(str, $("ALTERTSCONFIGURATIONSTMT"));
  appendStringInfo(str, " :kind %d", node.kind | 0);
  appendStringInfoString(str, $(" :cfgname ")), outNode(str, node.cfgname);
  appendStringInfoString(str, $(" :tokentype ")), outNode(str, node.tokentype);
  appendStringInfoString(str, $(" :dicts ")), outNode(str, node.dicts);
  appendStringInfo(str, " :override %s", node.override ? $("true") : $("false"));
  appendStringInfo(str, " :replace %s", node.replace ? $("true") : $("false"));
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
}

export function _outPublicationTable(str: StringInfoData, node: PublicationTable): void {
  appendStringInfoString(str, $("PUBLICATIONTABLE"));
  appendStringInfoString(str, $(" :relation ")), outNode(str, node.relation);
  appendStringInfoString(str, $(" :whereClause ")), outNode(str, node.whereClause);
  appendStringInfoString(str, $(" :columns ")), outNode(str, node.columns);
  appendStringInfo(str, " :except %s", node.except ? $("true") : $("false"));
}

export function _outPublicationObjSpec(str: StringInfoData, node: PublicationObjSpec): void {
  appendStringInfoString(str, $("PUBLICATIONOBJSPEC"));
  appendStringInfo(str, " :pubobjtype %d", node.pubobjtype | 0);
  appendStringInfoString(str, $(" :name ")), outToken(str, node.name);
  appendStringInfoString(str, $(" :pubtable ")), outNode(str, node.pubtable);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outPublicationAllObjSpec(str: StringInfoData, node: PublicationAllObjSpec): void {
  appendStringInfoString(str, $("PUBLICATIONALLOBJSPEC"));
  appendStringInfo(str, " :pubobjtype %d", node.pubobjtype | 0);
  appendStringInfoString(str, $(" :except_tables ")), outNode(str, node.except_tables);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outCreatePublicationStmt(str: StringInfoData, node: CreatePublicationStmt): void {
  appendStringInfoString(str, $("CREATEPUBLICATIONSTMT"));
  appendStringInfoString(str, $(" :pubname ")), outToken(str, node.pubname);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfoString(str, $(" :pubobjects ")), outNode(str, node.pubobjects);
  appendStringInfo(str, " :for_all_tables %s", node.for_all_tables ? $("true") : $("false"));
  appendStringInfo(str, " :for_all_sequences %s", node.for_all_sequences ? $("true") : $("false"));
}

export function _outAlterPublicationStmt(str: StringInfoData, node: AlterPublicationStmt): void {
  appendStringInfoString(str, $("ALTERPUBLICATIONSTMT"));
  appendStringInfoString(str, $(" :pubname ")), outToken(str, node.pubname);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfoString(str, $(" :pubobjects ")), outNode(str, node.pubobjects);
  appendStringInfo(str, " :action %d", node.action | 0);
  appendStringInfo(str, " :for_all_tables %s", node.for_all_tables ? $("true") : $("false"));
  appendStringInfo(str, " :for_all_sequences %s", node.for_all_sequences ? $("true") : $("false"));
}

export function _outCreateSubscriptionStmt(str: StringInfoData, node: CreateSubscriptionStmt): void {
  appendStringInfoString(str, $("CREATESUBSCRIPTIONSTMT"));
  appendStringInfoString(str, $(" :subname ")), outToken(str, node.subname);
  appendStringInfoString(str, $(" :servername ")), outToken(str, node.servername);
  appendStringInfoString(str, $(" :conninfo ")), outToken(str, node.conninfo);
  appendStringInfoString(str, $(" :publication ")), outNode(str, node.publication);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outAlterSubscriptionStmt(str: StringInfoData, node: AlterSubscriptionStmt): void {
  appendStringInfoString(str, $("ALTERSUBSCRIPTIONSTMT"));
  appendStringInfo(str, " :kind %d", node.kind | 0);
  appendStringInfoString(str, $(" :subname ")), outToken(str, node.subname);
  appendStringInfoString(str, $(" :servername ")), outToken(str, node.servername);
  appendStringInfoString(str, $(" :conninfo ")), outToken(str, node.conninfo);
  appendStringInfoString(str, $(" :publication ")), outNode(str, node.publication);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
}

export function _outDropSubscriptionStmt(str: StringInfoData, node: DropSubscriptionStmt): void {
  appendStringInfoString(str, $("DROPSUBSCRIPTIONSTMT"));
  appendStringInfoString(str, $(" :subname ")), outToken(str, node.subname);
  appendStringInfo(str, " :missing_ok %s", node.missing_ok ? $("true") : $("false"));
  appendStringInfo(str, " :behavior %d", node.behavior | 0);
}

export function _outWaitStmt(str: StringInfoData, node: WaitStmt): void {
  appendStringInfoString(str, $("WAITSTMT"));
  appendStringInfoString(str, $(" :lsn_literal ")), outToken(str, node.lsn_literal);
  appendStringInfoString(str, $(" :options ")), outNode(str, node.options);
  appendStringInfo(str, " :lsn_location %d", write_location_fields ? node.lsn_location : -1);
}

export function _outPlannerGlobal(str: StringInfoData, node: PlannerGlobal): void {
  appendStringInfoString(str, $("PLANNERGLOBAL"));
  appendStringInfoString(str, $(" :subplans ")), outNode(str, node.subplans);
  appendStringInfoString(str, $(" :subpaths ")), outNode(str, node.subpaths);
  appendStringInfoString(str, $(" :rewindPlanIDs ")), outBitmapset(str, node.rewindPlanIDs);
  appendStringInfoString(str, $(" :finalrtable ")), outNode(str, node.finalrtable);
  appendStringInfoString(str, $(" :allRelids ")), outBitmapset(str, node.allRelids);
  appendStringInfoString(str, $(" :prunableRelids ")), outBitmapset(str, node.prunableRelids);
  appendStringInfoString(str, $(" :finalrteperminfos ")), outNode(str, node.finalrteperminfos);
  appendStringInfoString(str, $(" :subrtinfos ")), outNode(str, node.subrtinfos);
  appendStringInfoString(str, $(" :finalrowmarks ")), outNode(str, node.finalrowmarks);
  appendStringInfoString(str, $(" :resultRelations ")), outNode(str, node.resultRelations);
  appendStringInfoString(str, $(" :appendRelations ")), outNode(str, node.appendRelations);
  appendStringInfoString(str, $(" :partPruneInfos ")), outNode(str, node.partPruneInfos);
  appendStringInfoString(str, $(" :relationOids ")), outNode(str, node.relationOids);
  appendStringInfoString(str, $(" :invalItems ")), outNode(str, node.invalItems);
  appendStringInfoString(str, $(" :paramExecTypes ")), outNode(str, node.paramExecTypes);
  appendStringInfoString(str, $(" :elidedNodes ")), outNode(str, node.elidedNodes);
  appendStringInfo(str, " :lastPHId %u", node.lastPHId);
  appendStringInfo(str, " :lastRowMarkId %u", node.lastRowMarkId);
  appendStringInfo(str, " :lastPlanNodeId %d", node.lastPlanNodeId);
  appendStringInfo(str, " :transientPlan %s", node.transientPlan ? $("true") : $("false"));
  appendStringInfo(str, " :dependsOnRole %s", node.dependsOnRole ? $("true") : $("false"));
  appendStringInfo(str, " :parallelModeOK %s", node.parallelModeOK ? $("true") : $("false"));
  appendStringInfo(str, " :parallelModeNeeded %s", node.parallelModeNeeded ? $("true") : $("false"));
  appendStringInfo(str, " :maxParallelHazard "), outChar(str, node.maxParallelHazard);
  appendStringInfo(str, " :default_pgs_mask %lu", node.default_pgs_mask);
  appendStringInfo(str, " :extension_state_allocated %d", node.extension_state_allocated);
}

export function _outPlannerInfo(str: StringInfoData, node: PlannerInfo): void {
  appendStringInfoString(str, $("PLANNERINFO"));
  appendStringInfoString(str, $(" :parse ")), outNode(str, node.parse);
  appendStringInfoString(str, $(" :glob ")), outNode(str, node.glob);
  appendStringInfo(str, " :query_level %u", node.query_level);
  appendStringInfoString(str, $(" :plan_name ")), outToken(str, node.plan_name);
  appendStringInfoString(str, $(" :alternative_plan_name ")), outToken(str, node.alternative_plan_name);
  appendStringInfoString(str, $(" :plan_params ")), outNode(str, node.plan_params);
  appendStringInfoString(str, $(" :outer_params ")), outBitmapset(str, node.outer_params);
  appendStringInfoString(str, $(" :simple_rel_array ")), writeNodeArray(str, node.simple_rel_array, node.simple_rel_array_size);
  appendStringInfo(str, " :simple_rel_array_size %d", node.simple_rel_array_size);
  appendStringInfoString(str, $(" :all_baserels ")), outBitmapset(str, node.all_baserels);
  appendStringInfoString(str, $(" :outer_join_rels ")), outBitmapset(str, node.outer_join_rels);
  appendStringInfoString(str, $(" :all_query_rels ")), outBitmapset(str, node.all_query_rels);
  appendStringInfoString(str, $(" :join_rel_list ")), outNode(str, node.join_rel_list);
  appendStringInfo(str, " :join_cur_level %d", node.join_cur_level);
  appendStringInfoString(str, $(" :init_plans ")), outNode(str, node.init_plans);
  appendStringInfoString(str, $(" :cte_plan_ids ")), outNode(str, node.cte_plan_ids);
  appendStringInfoString(str, $(" :multiexpr_params ")), outNode(str, node.multiexpr_params);
  appendStringInfoString(str, $(" :join_domains ")), outNode(str, node.join_domains);
  appendStringInfoString(str, $(" :eq_classes ")), outNode(str, node.eq_classes);
  appendStringInfo(str, " :ec_merging_done %s", node.ec_merging_done ? $("true") : $("false"));
  appendStringInfoString(str, $(" :canon_pathkeys ")), outNode(str, node.canon_pathkeys);
  appendStringInfoString(str, $(" :left_join_clauses ")), outNode(str, node.left_join_clauses);
  appendStringInfoString(str, $(" :right_join_clauses ")), outNode(str, node.right_join_clauses);
  appendStringInfoString(str, $(" :full_join_clauses ")), outNode(str, node.full_join_clauses);
  appendStringInfoString(str, $(" :join_info_list ")), outNode(str, node.join_info_list);
  appendStringInfo(str, " :last_rinfo_serial %d", node.last_rinfo_serial);
  appendStringInfoString(str, $(" :all_result_relids ")), outBitmapset(str, node.all_result_relids);
  appendStringInfoString(str, $(" :leaf_result_relids ")), outBitmapset(str, node.leaf_result_relids);
  appendStringInfoString(str, $(" :append_rel_list ")), outNode(str, node.append_rel_list);
  appendStringInfoString(str, $(" :row_identity_vars ")), outNode(str, node.row_identity_vars);
  appendStringInfoString(str, $(" :rowMarks ")), outNode(str, node.rowMarks);
  appendStringInfoString(str, $(" :placeholder_list ")), outNode(str, node.placeholder_list);
  appendStringInfoString(str, $(" :join_alias_phvs ")), outNode(str, node.join_alias_phvs);
  appendStringInfoString(str, $(" :agg_clause_list ")), outNode(str, node.agg_clause_list);
  appendStringInfoString(str, $(" :group_expr_list ")), outNode(str, node.group_expr_list);
  appendStringInfoString(str, $(" :tlist_vars ")), outNode(str, node.tlist_vars);
  appendStringInfoString(str, $(" :fkey_list ")), outNode(str, node.fkey_list);
  appendStringInfoString(str, $(" :query_pathkeys ")), outNode(str, node.query_pathkeys);
  appendStringInfoString(str, $(" :group_pathkeys ")), outNode(str, node.group_pathkeys);
  appendStringInfo(str, " :num_groupby_pathkeys %d", node.num_groupby_pathkeys);
  appendStringInfoString(str, $(" :window_pathkeys ")), outNode(str, node.window_pathkeys);
  appendStringInfoString(str, $(" :distinct_pathkeys ")), outNode(str, node.distinct_pathkeys);
  appendStringInfoString(str, $(" :sort_pathkeys ")), outNode(str, node.sort_pathkeys);
  appendStringInfoString(str, $(" :setop_pathkeys ")), outNode(str, node.setop_pathkeys);
  appendStringInfoString(str, $(" :processed_groupClause ")), outNode(str, node.processed_groupClause);
  appendStringInfoString(str, $(" :processed_distinctClause ")), outNode(str, node.processed_distinctClause);
  appendStringInfoString(str, $(" :processed_tlist ")), outNode(str, node.processed_tlist);
  appendStringInfoString(str, $(" :update_colnos ")), outNode(str, node.update_colnos);
  appendStringInfoString(str, $(" :minmax_aggs ")), outNode(str, node.minmax_aggs);
  appendStringInfo(str, " :total_table_pages "), outDouble(str, node.total_table_pages);
  appendStringInfo(str, " :tuple_fraction "), outDouble(str, node.tuple_fraction);
  appendStringInfo(str, " :limit_tuples "), outDouble(str, node.limit_tuples);
  appendStringInfo(str, " :qual_security_level %u", node.qual_security_level);
  appendStringInfo(str, " :hasJoinRTEs %s", node.hasJoinRTEs ? $("true") : $("false"));
  appendStringInfo(str, " :hasLateralRTEs %s", node.hasLateralRTEs ? $("true") : $("false"));
  appendStringInfo(str, " :hasHavingQual %s", node.hasHavingQual ? $("true") : $("false"));
  appendStringInfo(str, " :hasPseudoConstantQuals %s", node.hasPseudoConstantQuals ? $("true") : $("false"));
  appendStringInfo(str, " :hasAlternativeSubPlans %s", node.hasAlternativeSubPlans ? $("true") : $("false"));
  appendStringInfo(str, " :placeholdersFrozen %s", node.placeholdersFrozen ? $("true") : $("false"));
  appendStringInfo(str, " :hasRecursion %s", node.hasRecursion ? $("true") : $("false"));
  appendStringInfo(str, " :assumeReplanning %s", node.assumeReplanning ? $("true") : $("false"));
  appendStringInfo(str, " :group_rtindex %d", node.group_rtindex);
  appendStringInfoString(str, $(" :agginfos ")), outNode(str, node.agginfos);
  appendStringInfoString(str, $(" :aggtransinfos ")), outNode(str, node.aggtransinfos);
  appendStringInfo(str, " :numOrderedAggs %d", node.numOrderedAggs);
  appendStringInfo(str, " :hasNonPartialAggs %s", node.hasNonPartialAggs ? $("true") : $("false"));
  appendStringInfo(str, " :hasNonSerialAggs %s", node.hasNonSerialAggs ? $("true") : $("false"));
  appendStringInfo(str, " :wt_param_id %d", node.wt_param_id);
  appendStringInfoString(str, $(" :non_recursive_path ")), outNode(str, node.non_recursive_path);
  appendStringInfoString(str, $(" :curOuterRels ")), outBitmapset(str, node.curOuterRels);
  appendStringInfoString(str, $(" :curOuterParams ")), outNode(str, node.curOuterParams);
  appendStringInfoString(str, $(" :partPruneInfos ")), outNode(str, node.partPruneInfos);
  appendStringInfo(str, " :extension_state_allocated %d", node.extension_state_allocated);
}

export function _outRelOptInfo(str: StringInfoData, node: RelOptInfo): void {
  appendStringInfoString(str, $("RELOPTINFO"));
  appendStringInfo(str, " :reloptkind %d", node.reloptkind | 0);
  appendStringInfoString(str, $(" :relids ")), outBitmapset(str, node.relids);
  appendStringInfo(str, " :rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :consider_startup %s", node.consider_startup ? $("true") : $("false"));
  appendStringInfo(str, " :consider_param_startup %s", node.consider_param_startup ? $("true") : $("false"));
  appendStringInfo(str, " :consider_parallel %s", node.consider_parallel ? $("true") : $("false"));
  appendStringInfo(str, " :pgs_mask %lu", node.pgs_mask);
  appendStringInfoString(str, $(" :reltarget ")), outNode(str, node.reltarget);
  appendStringInfoString(str, $(" :pathlist ")), outNode(str, node.pathlist);
  appendStringInfoString(str, $(" :ppilist ")), outNode(str, node.ppilist);
  appendStringInfoString(str, $(" :partial_pathlist ")), outNode(str, node.partial_pathlist);
  appendStringInfoString(str, $(" :cheapest_startup_path ")), outNode(str, node.cheapest_startup_path);
  appendStringInfoString(str, $(" :cheapest_total_path ")), outNode(str, node.cheapest_total_path);
  appendStringInfoString(str, $(" :cheapest_parameterized_paths ")), outNode(str, node.cheapest_parameterized_paths);
  appendStringInfoString(str, $(" :direct_lateral_relids ")), outBitmapset(str, node.direct_lateral_relids);
  appendStringInfoString(str, $(" :lateral_relids ")), outBitmapset(str, node.lateral_relids);
  appendStringInfo(str, " :relid %u", node.relid);
  appendStringInfo(str, " :reltablespace %u", node.reltablespace);
  appendStringInfo(str, " :rtekind %d", node.rtekind | 0);
  appendStringInfo(str, " :min_attr %d", node.min_attr);
  appendStringInfo(str, " :max_attr %d", node.max_attr);
  appendStringInfoString(str, $(" :notnullattnums ")), outBitmapset(str, node.notnullattnums);
  appendStringInfoString(str, $(" :nulling_relids ")), outBitmapset(str, node.nulling_relids);
  appendStringInfoString(str, $(" :lateral_vars ")), outNode(str, node.lateral_vars);
  appendStringInfoString(str, $(" :lateral_referencers ")), outBitmapset(str, node.lateral_referencers);
  appendStringInfoString(str, $(" :indexlist ")), outNode(str, node.indexlist);
  appendStringInfoString(str, $(" :statlist ")), outNode(str, node.statlist);
  appendStringInfo(str, " :pages %u", node.pages);
  appendStringInfo(str, " :tuples "), outDouble(str, node.tuples);
  appendStringInfo(str, " :allvisfrac "), outDouble(str, node.allvisfrac);
  appendStringInfoString(str, $(" :eclass_indexes ")), outBitmapset(str, node.eclass_indexes);
  appendStringInfoString(str, $(" :subroot ")), outNode(str, node.subroot);
  appendStringInfoString(str, $(" :subplan_params ")), outNode(str, node.subplan_params);
  appendStringInfo(str, " :rel_parallel_workers %d", node.rel_parallel_workers);
  appendStringInfo(str, " :amflags %u", node.amflags);
  appendStringInfo(str, " :serverid %u", node.serverid);
  appendStringInfo(str, " :userid %u", node.userid);
  appendStringInfo(str, " :useridiscurrent %s", node.useridiscurrent ? $("true") : $("false"));
  appendStringInfoString(str, $(" :unique_for_rels ")), outNode(str, node.unique_for_rels);
  appendStringInfoString(str, $(" :non_unique_for_rels ")), outNode(str, node.non_unique_for_rels);
  appendStringInfoString(str, $(" :unique_rel ")), outNode(str, node.unique_rel);
  appendStringInfoString(str, $(" :unique_pathkeys ")), outNode(str, node.unique_pathkeys);
  appendStringInfoString(str, $(" :unique_groupclause ")), outNode(str, node.unique_groupclause);
  appendStringInfoString(str, $(" :baserestrictinfo ")), outNode(str, node.baserestrictinfo);
  appendStringInfo(str, " :baserestrictcost.startup "), outDouble(str, node.baserestrictcost.startup);
  appendStringInfo(str, " :baserestrictcost.per_tuple "), outDouble(str, node.baserestrictcost.per_tuple);
  appendStringInfo(str, " :baserestrict_min_security %u", node.baserestrict_min_security);
  appendStringInfoString(str, $(" :joininfo ")), outNode(str, node.joininfo);
  appendStringInfo(str, " :has_eclass_joins %s", node.has_eclass_joins ? $("true") : $("false"));
  appendStringInfo(str, " :consider_partitionwise_join %s", node.consider_partitionwise_join ? $("true") : $("false"));
  appendStringInfoString(str, $(" :agg_info ")), outNode(str, node.agg_info);
  appendStringInfoString(str, $(" :grouped_rel ")), outNode(str, node.grouped_rel);
  appendStringInfoString(str, $(" :top_parent_relids ")), outBitmapset(str, node.top_parent_relids);
  appendStringInfo(str, " :nparts %d", node.nparts);
  appendStringInfo(str, " :partbounds_merged %s", node.partbounds_merged ? $("true") : $("false"));
  appendStringInfoString(str, $(" :partition_qual ")), outNode(str, node.partition_qual);
  appendStringInfoString(str, $(" :live_parts ")), outBitmapset(str, node.live_parts);
  appendStringInfoString(str, $(" :all_partrels ")), outBitmapset(str, node.all_partrels);
  appendStringInfo(str, " :extension_state_allocated %d", node.extension_state_allocated);
}

export function _outRelAggInfo(str: StringInfoData, node: RelAggInfo): void {
  appendStringInfoString(str, $("RELAGGINFO"));
  appendStringInfoString(str, $(" :target ")), outNode(str, node.target);
  appendStringInfoString(str, $(" :agg_input ")), outNode(str, node.agg_input);
  appendStringInfoString(str, $(" :group_clauses ")), outNode(str, node.group_clauses);
  appendStringInfoString(str, $(" :group_exprs ")), outNode(str, node.group_exprs);
  appendStringInfoString(str, $(" :apply_agg_at ")), outBitmapset(str, node.apply_agg_at);
  appendStringInfo(str, " :grouped_rows "), outDouble(str, node.grouped_rows);
  appendStringInfo(str, " :agg_useful %s", node.agg_useful ? $("true") : $("false"));
}

export function _outIndexOptInfo(str: StringInfoData, node: IndexOptInfo): void {
  appendStringInfoString(str, $("INDEXOPTINFO"));
  appendStringInfo(str, " :indexoid %u", node.indexoid);
  appendStringInfo(str, " :reltablespace %u", node.reltablespace);
  appendStringInfo(str, " :pages %u", node.pages);
  appendStringInfo(str, " :tuples "), outDouble(str, node.tuples);
  appendStringInfo(str, " :tree_height %d", node.tree_height);
  appendStringInfo(str, " :ncolumns %d", node.ncolumns);
  appendStringInfo(str, " :nkeycolumns %d", node.nkeycolumns);
  appendStringInfoString(str, $(" :indexkeys ")), writeIntCols(str, node.indexkeys, node.ncolumns);
  appendStringInfoString(str, $(" :indexcollations ")), writeOidCols(str, node.indexcollations, node.nkeycolumns);
  appendStringInfoString(str, $(" :opfamily ")), writeOidCols(str, node.opfamily, node.nkeycolumns);
  appendStringInfoString(str, $(" :opcintype ")), writeOidCols(str, node.opcintype, node.nkeycolumns);
  appendStringInfoString(str, $(" :sortopfamily ")), writeOidCols(str, node.sortopfamily, node.nkeycolumns);
  appendStringInfoString(str, $(" :reverse_sort ")), writeBoolCols(str, node.reverse_sort, node.nkeycolumns);
  appendStringInfoString(str, $(" :nulls_first ")), writeBoolCols(str, node.nulls_first, node.nkeycolumns);
  appendStringInfoString(str, $(" :canreturn ")), writeBoolCols(str, node.canreturn, node.ncolumns);
  appendStringInfo(str, " :relam %u", node.relam);
  appendStringInfoString(str, $(" :indpred ")), outNode(str, node.indpred);
  appendStringInfoString(str, $(" :indextlist ")), outNode(str, node.indextlist);
  appendStringInfoString(str, $(" :indrestrictinfo ")), outNode(str, node.indrestrictinfo);
  appendStringInfo(str, " :predOK %s", node.predOK ? $("true") : $("false"));
  appendStringInfo(str, " :unique %s", node.unique ? $("true") : $("false"));
  appendStringInfo(str, " :nullsnotdistinct %s", node.nullsnotdistinct ? $("true") : $("false"));
  appendStringInfo(str, " :immediate %s", node.immediate ? $("true") : $("false"));
  appendStringInfo(str, " :disabled %s", node.disabled ? $("true") : $("false"));
  appendStringInfo(str, " :hypothetical %s", node.hypothetical ? $("true") : $("false"));
  appendStringInfo(str, " :amcanorderbyop %s", node.amcanorderbyop ? $("true") : $("false"));
  appendStringInfo(str, " :amoptionalkey %s", node.amoptionalkey ? $("true") : $("false"));
  appendStringInfo(str, " :amsearcharray %s", node.amsearcharray ? $("true") : $("false"));
  appendStringInfo(str, " :amsearchnulls %s", node.amsearchnulls ? $("true") : $("false"));
  appendStringInfo(str, " :amhasgettuple %s", node.amhasgettuple ? $("true") : $("false"));
  appendStringInfo(str, " :amhasgetbitmap %s", node.amhasgetbitmap ? $("true") : $("false"));
  appendStringInfo(str, " :amcanparallel %s", node.amcanparallel ? $("true") : $("false"));
  appendStringInfo(str, " :amcanmarkpos %s", node.amcanmarkpos ? $("true") : $("false"));
}

export function _outStatisticExtInfo(str: StringInfoData, node: StatisticExtInfo): void {
  appendStringInfoString(str, $("STATISTICEXTINFO"));
  appendStringInfo(str, " :statOid %u", node.statOid);
  appendStringInfo(str, " :inherit %s", node.inherit ? $("true") : $("false"));
  appendStringInfo(str, " :kind "), outChar(str, node.kind);
  appendStringInfoString(str, $(" :keys ")), outBitmapset(str, node.keys);
  appendStringInfoString(str, $(" :exprs ")), outNode(str, node.exprs);
}

export function _outJoinDomain(str: StringInfoData, node: JoinDomain): void {
  appendStringInfoString(str, $("JOINDOMAIN"));
  appendStringInfoString(str, $(" :jd_relids ")), outBitmapset(str, node.jd_relids);
}

export function _outEquivalenceMember(str: StringInfoData, node: EquivalenceMember): void {
  appendStringInfoString(str, $("EQUIVALENCEMEMBER"));
  appendStringInfoString(str, $(" :em_expr ")), outNode(str, node.em_expr);
  appendStringInfoString(str, $(" :em_relids ")), outBitmapset(str, node.em_relids);
  appendStringInfo(str, " :em_is_const %s", node.em_is_const ? $("true") : $("false"));
  appendStringInfo(str, " :em_is_child %s", node.em_is_child ? $("true") : $("false"));
  appendStringInfo(str, " :em_datatype %u", node.em_datatype);
  appendStringInfoString(str, $(" :em_jdomain ")), outNode(str, node.em_jdomain);
}

export function _outPathKey(str: StringInfoData, node: PathKey): void {
  appendStringInfoString(str, $("PATHKEY"));
  appendStringInfoString(str, $(" :pk_eclass ")), outNode(str, node.pk_eclass);
  appendStringInfo(str, " :pk_opfamily %u", node.pk_opfamily);
  appendStringInfo(str, " :pk_cmptype %d", node.pk_cmptype | 0);
  appendStringInfo(str, " :pk_nulls_first %s", node.pk_nulls_first ? $("true") : $("false"));
}

export function _outGroupByOrdering(str: StringInfoData, node: GroupByOrdering): void {
  appendStringInfoString(str, $("GROUPBYORDERING"));
  appendStringInfoString(str, $(" :pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :clauses ")), outNode(str, node.clauses);
}

export function _outPathTarget(str: StringInfoData, node: PathTarget): void {
  appendStringInfoString(str, $("PATHTARGET"));
  appendStringInfoString(str, $(" :exprs ")), outNode(str, node.exprs);
  appendStringInfoString(str, $(" :sortgrouprefs ")), writeIndexCols(str, node.sortgrouprefs, list_length(node.exprs));
  appendStringInfo(str, " :cost.startup "), outDouble(str, node.cost.startup);
  appendStringInfo(str, " :cost.per_tuple "), outDouble(str, node.cost.per_tuple);
  appendStringInfo(str, " :width %d", node.width);
  appendStringInfo(str, " :has_volatile_expr %d", node.has_volatile_expr | 0);
}

export function _outParamPathInfo(str: StringInfoData, node: ParamPathInfo): void {
  appendStringInfoString(str, $("PARAMPATHINFO"));
  appendStringInfoString(str, $(" :ppi_req_outer ")), outBitmapset(str, node.ppi_req_outer);
  appendStringInfo(str, " :ppi_rows "), outDouble(str, node.ppi_rows);
  appendStringInfoString(str, $(" :ppi_clauses ")), outNode(str, node.ppi_clauses);
  appendStringInfoString(str, $(" :ppi_serials ")), outBitmapset(str, node.ppi_serials);
}

export function _outPath(str: StringInfoData, node: Path): void {
  appendStringInfoString(str, $("PATH"));
  appendStringInfo(str, " :pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :pathkeys ")), outNode(str, node.pathkeys);
}

export function _outIndexPath(str: StringInfoData, node: IndexPath): void {
  appendStringInfoString(str, $("INDEXPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :indexinfo ")), outNode(str, node.indexinfo);
  appendStringInfoString(str, $(" :indexclauses ")), outNode(str, node.indexclauses);
  appendStringInfoString(str, $(" :indexorderbys ")), outNode(str, node.indexorderbys);
  appendStringInfoString(str, $(" :indexorderbycols ")), outNode(str, node.indexorderbycols);
  appendStringInfo(str, " :indexscandir %d", node.indexscandir | 0);
  appendStringInfo(str, " :indextotalcost "), outDouble(str, node.indextotalcost);
  appendStringInfo(str, " :indexselectivity "), outDouble(str, node.indexselectivity);
}

export function _outIndexClause(str: StringInfoData, node: IndexClause): void {
  appendStringInfoString(str, $("INDEXCLAUSE"));
  appendStringInfoString(str, $(" :rinfo ")), outNode(str, node.rinfo);
  appendStringInfoString(str, $(" :indexquals ")), outNode(str, node.indexquals);
  appendStringInfo(str, " :lossy %s", node.lossy ? $("true") : $("false"));
  appendStringInfo(str, " :indexcol %d", node.indexcol);
  appendStringInfoString(str, $(" :indexcols ")), outNode(str, node.indexcols);
}

export function _outBitmapHeapPath(str: StringInfoData, node: BitmapHeapPath): void {
  appendStringInfoString(str, $("BITMAPHEAPPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :bitmapqual ")), outNode(str, node.bitmapqual);
}

export function _outBitmapAndPath(str: StringInfoData, node: BitmapAndPath): void {
  appendStringInfoString(str, $("BITMAPANDPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :bitmapquals ")), outNode(str, node.bitmapquals);
  appendStringInfo(str, " :bitmapselectivity "), outDouble(str, node.bitmapselectivity);
}

export function _outBitmapOrPath(str: StringInfoData, node: BitmapOrPath): void {
  appendStringInfoString(str, $("BITMAPORPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :bitmapquals ")), outNode(str, node.bitmapquals);
  appendStringInfo(str, " :bitmapselectivity "), outDouble(str, node.bitmapselectivity);
}

export function _outTidPath(str: StringInfoData, node: TidPath): void {
  appendStringInfoString(str, $("TIDPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :tidquals ")), outNode(str, node.tidquals);
}

export function _outTidRangePath(str: StringInfoData, node: TidRangePath): void {
  appendStringInfoString(str, $("TIDRANGEPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :tidrangequals ")), outNode(str, node.tidrangequals);
}

export function _outSubqueryScanPath(str: StringInfoData, node: SubqueryScanPath): void {
  appendStringInfoString(str, $("SUBQUERYSCANPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
}

export function _outForeignPath(str: StringInfoData, node: ForeignPath): void {
  appendStringInfoString(str, $("FOREIGNPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :fdw_outerpath ")), outNode(str, node.fdw_outerpath);
  appendStringInfoString(str, $(" :fdw_restrictinfo ")), outNode(str, node.fdw_restrictinfo);
  appendStringInfoString(str, $(" :fdw_private ")), outNode(str, node.fdw_private);
}

export function _outCustomPath(str: StringInfoData, node: CustomPath): void {
  appendStringInfoString(str, $("CUSTOMPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfo(str, " :flags %u", node.flags);
  appendStringInfoString(str, $(" :custom_paths ")), outNode(str, node.custom_paths);
  appendStringInfoString(str, $(" :custom_restrictinfo ")), outNode(str, node.custom_restrictinfo);
  appendStringInfoString(str, $(" :custom_private ")), outNode(str, node.custom_private);
  appendStringInfoString(str, $(" :methods "));
  outToken(str, node.methods.CustomName);
}

export function _outAppendPath(str: StringInfoData, node: AppendPath): void {
  appendStringInfoString(str, $("APPENDPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpaths ")), outNode(str, node.subpaths);
  appendStringInfo(str, " :first_partial_path %d", node.first_partial_path);
  appendStringInfo(str, " :limit_tuples "), outDouble(str, node.limit_tuples);
  appendStringInfoString(str, $(" :child_append_relid_sets ")), outNode(str, node.child_append_relid_sets);
}

export function _outMergeAppendPath(str: StringInfoData, node: MergeAppendPath): void {
  appendStringInfoString(str, $("MERGEAPPENDPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpaths ")), outNode(str, node.subpaths);
  appendStringInfo(str, " :limit_tuples "), outDouble(str, node.limit_tuples);
  appendStringInfoString(str, $(" :child_append_relid_sets ")), outNode(str, node.child_append_relid_sets);
}

export function _outGroupResultPath(str: StringInfoData, node: GroupResultPath): void {
  appendStringInfoString(str, $("GROUPRESULTPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :quals ")), outNode(str, node.quals);
}

export function _outMaterialPath(str: StringInfoData, node: MaterialPath): void {
  appendStringInfoString(str, $("MATERIALPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
}

export function _outMemoizePath(str: StringInfoData, node: MemoizePath): void {
  appendStringInfoString(str, $("MEMOIZEPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfoString(str, $(" :hash_operators ")), outNode(str, node.hash_operators);
  appendStringInfoString(str, $(" :param_exprs ")), outNode(str, node.param_exprs);
  appendStringInfo(str, " :singlerow %s", node.singlerow ? $("true") : $("false"));
  appendStringInfo(str, " :binary_mode %s", node.binary_mode ? $("true") : $("false"));
  appendStringInfo(str, " :est_entries %u", node.est_entries);
  appendStringInfo(str, " :est_calls "), outDouble(str, node.est_calls);
  appendStringInfo(str, " :est_unique_keys "), outDouble(str, node.est_unique_keys);
  appendStringInfo(str, " :est_hit_ratio "), outDouble(str, node.est_hit_ratio);
}

export function _outGatherPath(str: StringInfoData, node: GatherPath): void {
  appendStringInfoString(str, $("GATHERPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfo(str, " :single_copy %s", node.single_copy ? $("true") : $("false"));
  appendStringInfo(str, " :num_workers %d", node.num_workers);
}

export function _outGatherMergePath(str: StringInfoData, node: GatherMergePath): void {
  appendStringInfoString(str, $("GATHERMERGEPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfo(str, " :num_workers %d", node.num_workers);
}

export function _outNestPath(str: StringInfoData, node: NestPath): void {
  appendStringInfoString(str, $("NESTPATH"));
  appendStringInfo(str, " :jpath.path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :jpath.path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :jpath.path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :jpath.path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :jpath.path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :jpath.path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :jpath.path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :jpath.path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :jpath.path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :jpath.path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfo(str, " :jpath.jointype %d", node.jointype | 0);
  appendStringInfo(str, " :jpath.inner_unique %s", node.inner_unique ? $("true") : $("false"));
  appendStringInfoString(str, $(" :jpath.outerjoinpath ")), outNode(str, node.outerjoinpath);
  appendStringInfoString(str, $(" :jpath.innerjoinpath ")), outNode(str, node.innerjoinpath);
  appendStringInfoString(str, $(" :jpath.joinrestrictinfo ")), outNode(str, node.joinrestrictinfo);
}

export function _outMergePath(str: StringInfoData, node: MergePath): void {
  appendStringInfoString(str, $("MERGEPATH"));
  appendStringInfo(str, " :jpath.path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :jpath.path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :jpath.path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :jpath.path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :jpath.path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :jpath.path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :jpath.path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :jpath.path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :jpath.path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :jpath.path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfo(str, " :jpath.jointype %d", node.jointype | 0);
  appendStringInfo(str, " :jpath.inner_unique %s", node.inner_unique ? $("true") : $("false"));
  appendStringInfoString(str, $(" :jpath.outerjoinpath ")), outNode(str, node.outerjoinpath);
  appendStringInfoString(str, $(" :jpath.innerjoinpath ")), outNode(str, node.innerjoinpath);
  appendStringInfoString(str, $(" :jpath.joinrestrictinfo ")), outNode(str, node.joinrestrictinfo);
  appendStringInfoString(str, $(" :path_mergeclauses ")), outNode(str, node.path_mergeclauses);
  appendStringInfoString(str, $(" :outersortkeys ")), outNode(str, node.outersortkeys);
  appendStringInfoString(str, $(" :innersortkeys ")), outNode(str, node.innersortkeys);
  appendStringInfo(str, " :outer_presorted_keys %d", node.outer_presorted_keys);
  appendStringInfo(str, " :skip_mark_restore %s", node.skip_mark_restore ? $("true") : $("false"));
  appendStringInfo(str, " :materialize_inner %s", node.materialize_inner ? $("true") : $("false"));
}

export function _outHashPath(str: StringInfoData, node: HashPath): void {
  appendStringInfoString(str, $("HASHPATH"));
  appendStringInfo(str, " :jpath.path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :jpath.path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :jpath.path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :jpath.path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :jpath.path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :jpath.path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :jpath.path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :jpath.path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :jpath.path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :jpath.path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfo(str, " :jpath.jointype %d", node.jointype | 0);
  appendStringInfo(str, " :jpath.inner_unique %s", node.inner_unique ? $("true") : $("false"));
  appendStringInfoString(str, $(" :jpath.outerjoinpath ")), outNode(str, node.outerjoinpath);
  appendStringInfoString(str, $(" :jpath.innerjoinpath ")), outNode(str, node.innerjoinpath);
  appendStringInfoString(str, $(" :jpath.joinrestrictinfo ")), outNode(str, node.joinrestrictinfo);
  appendStringInfoString(str, $(" :path_hashclauses ")), outNode(str, node.path_hashclauses);
  appendStringInfo(str, " :num_batches %d", node.num_batches);
  appendStringInfo(str, " :inner_rows_total "), outDouble(str, node.inner_rows_total);
}

export function _outProjectionPath(str: StringInfoData, node: ProjectionPath): void {
  appendStringInfoString(str, $("PROJECTIONPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfo(str, " :dummypp %s", node.dummypp ? $("true") : $("false"));
}

export function _outProjectSetPath(str: StringInfoData, node: ProjectSetPath): void {
  appendStringInfoString(str, $("PROJECTSETPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
}

export function _outSortPath(str: StringInfoData, node: SortPath): void {
  appendStringInfoString(str, $("SORTPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
}

export function _outIncrementalSortPath(str: StringInfoData, node: IncrementalSortPath): void {
  appendStringInfoString(str, $("INCREMENTALSORTPATH"));
  appendStringInfo(str, " :spath.path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :spath.path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :spath.path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :spath.path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :spath.path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :spath.path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :spath.path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :spath.path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :spath.path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :spath.path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :spath.subpath ")), outNode(str, node.subpath);
  appendStringInfo(str, " :nPresortedCols %d", node.nPresortedCols);
}

export function _outGroupPath(str: StringInfoData, node: GroupPath): void {
  appendStringInfoString(str, $("GROUPPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfoString(str, $(" :groupClause ")), outNode(str, node.groupClause);
  appendStringInfoString(str, $(" :qual ")), outNode(str, node.qual);
}

export function _outUniquePath(str: StringInfoData, node: UniquePath): void {
  appendStringInfoString(str, $("UNIQUEPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfo(str, " :numkeys %d", node.numkeys);
}

export function _outAggPath(str: StringInfoData, node: AggPath): void {
  appendStringInfoString(str, $("AGGPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfo(str, " :aggstrategy %d", node.aggstrategy | 0);
  appendStringInfo(str, " :aggsplit %d", node.aggsplit | 0);
  appendStringInfo(str, " :numGroups "), outDouble(str, node.numGroups);
  appendStringInfo(str, " :transitionSpace %lu", node.transitionSpace);
  appendStringInfoString(str, $(" :groupClause ")), outNode(str, node.groupClause);
  appendStringInfoString(str, $(" :qual ")), outNode(str, node.qual);
}

export function _outGroupingSetData(str: StringInfoData, node: GroupingSetData): void {
  appendStringInfoString(str, $("GROUPINGSETDATA"));
  appendStringInfoString(str, $(" :set ")), outNode(str, node.set);
  appendStringInfo(str, " :numGroups "), outDouble(str, node.numGroups);
}

export function _outRollupData(str: StringInfoData, node: RollupData): void {
  appendStringInfoString(str, $("ROLLUPDATA"));
  appendStringInfoString(str, $(" :groupClause ")), outNode(str, node.groupClause);
  appendStringInfoString(str, $(" :gsets ")), outNode(str, node.gsets);
  appendStringInfoString(str, $(" :gsets_data ")), outNode(str, node.gsets_data);
  appendStringInfo(str, " :numGroups "), outDouble(str, node.numGroups);
  appendStringInfo(str, " :hashable %s", node.hashable ? $("true") : $("false"));
  appendStringInfo(str, " :is_hashed %s", node.is_hashed ? $("true") : $("false"));
}

export function _outGroupingSetsPath(str: StringInfoData, node: GroupingSetsPath): void {
  appendStringInfoString(str, $("GROUPINGSETSPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfo(str, " :aggstrategy %d", node.aggstrategy | 0);
  appendStringInfoString(str, $(" :rollups ")), outNode(str, node.rollups);
  appendStringInfoString(str, $(" :qual ")), outNode(str, node.qual);
  appendStringInfo(str, " :transitionSpace %lu", node.transitionSpace);
}

export function _outMinMaxAggPath(str: StringInfoData, node: MinMaxAggPath): void {
  appendStringInfoString(str, $("MINMAXAGGPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :mmaggregates ")), outNode(str, node.mmaggregates);
  appendStringInfoString(str, $(" :quals ")), outNode(str, node.quals);
}

export function _outWindowAggPath(str: StringInfoData, node: WindowAggPath): void {
  appendStringInfoString(str, $("WINDOWAGGPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfoString(str, $(" :winclause ")), outNode(str, node.winclause);
  appendStringInfoString(str, $(" :qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :runCondition ")), outNode(str, node.runCondition);
  appendStringInfo(str, " :topwindow %s", node.topwindow ? $("true") : $("false"));
}

export function _outSetOpPath(str: StringInfoData, node: SetOpPath): void {
  appendStringInfoString(str, $("SETOPPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :leftpath ")), outNode(str, node.leftpath);
  appendStringInfoString(str, $(" :rightpath ")), outNode(str, node.rightpath);
  appendStringInfo(str, " :cmd %d", node.cmd | 0);
  appendStringInfo(str, " :strategy %d", node.strategy | 0);
  appendStringInfoString(str, $(" :groupList ")), outNode(str, node.groupList);
  appendStringInfo(str, " :numGroups "), outDouble(str, node.numGroups);
}

export function _outRecursiveUnionPath(str: StringInfoData, node: RecursiveUnionPath): void {
  appendStringInfoString(str, $("RECURSIVEUNIONPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :leftpath ")), outNode(str, node.leftpath);
  appendStringInfoString(str, $(" :rightpath ")), outNode(str, node.rightpath);
  appendStringInfoString(str, $(" :distinctList ")), outNode(str, node.distinctList);
  appendStringInfo(str, " :wtParam %d", node.wtParam);
  appendStringInfo(str, " :numGroups "), outDouble(str, node.numGroups);
}

export function _outLockRowsPath(str: StringInfoData, node: LockRowsPath): void {
  appendStringInfoString(str, $("LOCKROWSPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfoString(str, $(" :rowMarks ")), outNode(str, node.rowMarks);
  appendStringInfo(str, " :epqParam %d", node.epqParam);
}

export function _outModifyTablePath(str: StringInfoData, node: ModifyTablePath): void {
  appendStringInfoString(str, $("MODIFYTABLEPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfo(str, " :operation %d", node.operation | 0);
  appendStringInfo(str, " :canSetTag %s", node.canSetTag ? $("true") : $("false"));
  appendStringInfo(str, " :nominalRelation %u", node.nominalRelation);
  appendStringInfo(str, " :rootRelation %u", node.rootRelation);
  appendStringInfoString(str, $(" :resultRelations ")), outNode(str, node.resultRelations);
  appendStringInfoString(str, $(" :updateColnosLists ")), outNode(str, node.updateColnosLists);
  appendStringInfoString(str, $(" :withCheckOptionLists ")), outNode(str, node.withCheckOptionLists);
  appendStringInfoString(str, $(" :returningLists ")), outNode(str, node.returningLists);
  appendStringInfoString(str, $(" :rowMarks ")), outNode(str, node.rowMarks);
  appendStringInfoString(str, $(" :onconflict ")), outNode(str, node.onconflict);
  appendStringInfo(str, " :epqParam %d", node.epqParam);
  appendStringInfoString(str, $(" :mergeActionLists ")), outNode(str, node.mergeActionLists);
  appendStringInfoString(str, $(" :mergeJoinConditions ")), outNode(str, node.mergeJoinConditions);
}

export function _outLimitPath(str: StringInfoData, node: LimitPath): void {
  appendStringInfoString(str, $("LIMITPATH"));
  appendStringInfo(str, " :path.pathtype %d", node.pathtype | 0);
  appendStringInfoString(str, $(" :parent_relids "));
  outBitmapset(str, node.parent.relids);
  if (node.pathtarget !== node.parent.reltarget) {
    appendStringInfoString(str, $(" :path.pathtarget ")), outNode(str, node.pathtarget);
  }
  appendStringInfoString(str, $(" :required_outer "));
  if (node.param_info) {
    outBitmapset(str, node.param_info.ppi_req_outer);
  } else {
    outBitmapset(str, null);
  }
  appendStringInfo(str, " :path.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :path.parallel_workers %d", node.parallel_workers);
  appendStringInfo(str, " :path.rows "), outDouble(str, node.rows);
  appendStringInfo(str, " :path.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :path.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :path.total_cost "), outDouble(str, node.total_cost);
  appendStringInfoString(str, $(" :path.pathkeys ")), outNode(str, node.pathkeys);
  appendStringInfoString(str, $(" :subpath ")), outNode(str, node.subpath);
  appendStringInfoString(str, $(" :limitOffset ")), outNode(str, node.limitOffset);
  appendStringInfoString(str, $(" :limitCount ")), outNode(str, node.limitCount);
  appendStringInfo(str, " :limitOption %d", node.limitOption | 0);
}

export function _outRestrictInfo(str: StringInfoData, node: RestrictInfo): void {
  appendStringInfoString(str, $("RESTRICTINFO"));
  appendStringInfoString(str, $(" :clause ")), outNode(str, node.clause);
  appendStringInfo(str, " :is_pushed_down %s", node.is_pushed_down ? $("true") : $("false"));
  appendStringInfo(str, " :can_join %s", node.can_join ? $("true") : $("false"));
  appendStringInfo(str, " :pseudoconstant %s", node.pseudoconstant ? $("true") : $("false"));
  appendStringInfo(str, " :has_clone %s", node.has_clone ? $("true") : $("false"));
  appendStringInfo(str, " :is_clone %s", node.is_clone ? $("true") : $("false"));
  appendStringInfo(str, " :leakproof %s", node.leakproof ? $("true") : $("false"));
  appendStringInfo(str, " :has_volatile %d", node.has_volatile | 0);
  appendStringInfo(str, " :security_level %u", node.security_level);
  appendStringInfo(str, " :num_base_rels %d", node.num_base_rels);
  appendStringInfoString(str, $(" :clause_relids ")), outBitmapset(str, node.clause_relids);
  appendStringInfoString(str, $(" :required_relids ")), outBitmapset(str, node.required_relids);
  appendStringInfoString(str, $(" :incompatible_relids ")), outBitmapset(str, node.incompatible_relids);
  appendStringInfoString(str, $(" :outer_relids ")), outBitmapset(str, node.outer_relids);
  appendStringInfoString(str, $(" :left_relids ")), outBitmapset(str, node.left_relids);
  appendStringInfoString(str, $(" :right_relids ")), outBitmapset(str, node.right_relids);
  appendStringInfoString(str, $(" :orclause ")), outNode(str, node.orclause);
  appendStringInfo(str, " :rinfo_serial %d", node.rinfo_serial);
  appendStringInfo(str, " :eval_cost.startup "), outDouble(str, node.eval_cost.startup);
  appendStringInfo(str, " :eval_cost.per_tuple "), outDouble(str, node.eval_cost.per_tuple);
  appendStringInfo(str, " :norm_selec "), outDouble(str, node.norm_selec);
  appendStringInfo(str, " :outer_selec "), outDouble(str, node.outer_selec);
  appendStringInfoString(str, $(" :mergeopfamilies ")), outNode(str, node.mergeopfamilies);
  appendStringInfoString(str, $(" :left_em ")), outNode(str, node.left_em);
  appendStringInfoString(str, $(" :right_em ")), outNode(str, node.right_em);
  appendStringInfo(str, " :outer_is_left %s", node.outer_is_left ? $("true") : $("false"));
  appendStringInfo(str, " :hashjoinoperator %u", node.hashjoinoperator);
  appendStringInfo(str, " :left_bucketsize "), outDouble(str, node.left_bucketsize);
  appendStringInfo(str, " :right_bucketsize "), outDouble(str, node.right_bucketsize);
  appendStringInfo(str, " :left_mcvfreq "), outDouble(str, node.left_mcvfreq);
  appendStringInfo(str, " :right_mcvfreq "), outDouble(str, node.right_mcvfreq);
  appendStringInfo(str, " :left_hasheqoperator %u", node.left_hasheqoperator);
  appendStringInfo(str, " :right_hasheqoperator %u", node.right_hasheqoperator);
}

export function _outPlaceHolderVar(str: StringInfoData, node: PlaceHolderVar): void {
  appendStringInfoString(str, $("PLACEHOLDERVAR"));
  appendStringInfoString(str, $(" :phexpr ")), outNode(str, node.phexpr);
  appendStringInfoString(str, $(" :phrels ")), outBitmapset(str, node.phrels);
  appendStringInfoString(str, $(" :phnullingrels ")), outBitmapset(str, node.phnullingrels);
  appendStringInfo(str, " :phid %u", node.phid);
  appendStringInfo(str, " :phlevelsup %u", node.phlevelsup);
}

export function _outSpecialJoinInfo(str: StringInfoData, node: SpecialJoinInfo): void {
  appendStringInfoString(str, $("SPECIALJOININFO"));
  appendStringInfoString(str, $(" :min_lefthand ")), outBitmapset(str, node.min_lefthand);
  appendStringInfoString(str, $(" :min_righthand ")), outBitmapset(str, node.min_righthand);
  appendStringInfoString(str, $(" :syn_lefthand ")), outBitmapset(str, node.syn_lefthand);
  appendStringInfoString(str, $(" :syn_righthand ")), outBitmapset(str, node.syn_righthand);
  appendStringInfo(str, " :jointype %d", node.jointype | 0);
  appendStringInfo(str, " :ojrelid %u", node.ojrelid);
  appendStringInfoString(str, $(" :commute_above_l ")), outBitmapset(str, node.commute_above_l);
  appendStringInfoString(str, $(" :commute_above_r ")), outBitmapset(str, node.commute_above_r);
  appendStringInfoString(str, $(" :commute_below_l ")), outBitmapset(str, node.commute_below_l);
  appendStringInfoString(str, $(" :commute_below_r ")), outBitmapset(str, node.commute_below_r);
  appendStringInfo(str, " :lhs_strict %s", node.lhs_strict ? $("true") : $("false"));
  appendStringInfo(str, " :semi_can_btree %s", node.semi_can_btree ? $("true") : $("false"));
  appendStringInfo(str, " :semi_can_hash %s", node.semi_can_hash ? $("true") : $("false"));
  appendStringInfoString(str, $(" :semi_operators ")), outNode(str, node.semi_operators);
  appendStringInfoString(str, $(" :semi_rhs_exprs ")), outNode(str, node.semi_rhs_exprs);
}

export function _outOuterJoinClauseInfo(str: StringInfoData, node: OuterJoinClauseInfo): void {
  appendStringInfoString(str, $("OUTERJOINCLAUSEINFO"));
  appendStringInfoString(str, $(" :rinfo ")), outNode(str, node.rinfo);
  appendStringInfoString(str, $(" :sjinfo ")), outNode(str, node.sjinfo);
}

export function _outAppendRelInfo(str: StringInfoData, node: AppendRelInfo): void {
  appendStringInfoString(str, $("APPENDRELINFO"));
  appendStringInfo(str, " :parent_relid %u", node.parent_relid);
  appendStringInfo(str, " :child_relid %u", node.child_relid);
  appendStringInfo(str, " :parent_reltype %u", node.parent_reltype);
  appendStringInfo(str, " :child_reltype %u", node.child_reltype);
  appendStringInfoString(str, $(" :translated_vars ")), outNode(str, node.translated_vars);
  appendStringInfo(str, " :num_child_cols %d", node.num_child_cols);
  appendStringInfoString(str, $(" :parent_colnos ")), writeAttrNumberCols(str, node.parent_colnos, node.num_child_cols);
  appendStringInfo(str, " :parent_reloid %u", node.parent_reloid);
}

export function _outRowIdentityVarInfo(str: StringInfoData, node: RowIdentityVarInfo): void {
  appendStringInfoString(str, $("ROWIDENTITYVARINFO"));
  appendStringInfoString(str, $(" :rowidvar ")), outNode(str, node.rowidvar);
  appendStringInfo(str, " :rowidwidth %d", node.rowidwidth);
  appendStringInfoString(str, $(" :rowidname ")), outToken(str, node.rowidname);
  appendStringInfoString(str, $(" :rowidrels ")), outBitmapset(str, node.rowidrels);
}

export function _outPlaceHolderInfo(str: StringInfoData, node: PlaceHolderInfo): void {
  appendStringInfoString(str, $("PLACEHOLDERINFO"));
  appendStringInfo(str, " :phid %u", node.phid);
  appendStringInfoString(str, $(" :ph_var ")), outNode(str, node.ph_var);
  appendStringInfoString(str, $(" :ph_eval_at ")), outBitmapset(str, node.ph_eval_at);
  appendStringInfoString(str, $(" :ph_lateral ")), outBitmapset(str, node.ph_lateral);
  appendStringInfoString(str, $(" :ph_needed ")), outBitmapset(str, node.ph_needed);
  appendStringInfo(str, " :ph_width %d", node.ph_width);
}

export function _outMinMaxAggInfo(str: StringInfoData, node: MinMaxAggInfo): void {
  appendStringInfoString(str, $("MINMAXAGGINFO"));
  appendStringInfo(str, " :aggfnoid %u", node.aggfnoid);
  appendStringInfo(str, " :aggsortop %u", node.aggsortop);
  appendStringInfoString(str, $(" :target ")), outNode(str, node.target);
  appendStringInfoString(str, $(" :path ")), outNode(str, node.path);
  appendStringInfo(str, " :pathcost "), outDouble(str, node.pathcost);
  appendStringInfoString(str, $(" :param ")), outNode(str, node.param);
}

export function _outAggClauseInfo(str: StringInfoData, node: AggClauseInfo): void {
  appendStringInfoString(str, $("AGGCLAUSEINFO"));
  appendStringInfoString(str, $(" :aggref ")), outNode(str, node.aggref);
  appendStringInfoString(str, $(" :agg_eval_at ")), outBitmapset(str, node.agg_eval_at);
}

export function _outGroupingExprInfo(str: StringInfoData, node: GroupingExprInfo): void {
  appendStringInfoString(str, $("GROUPINGEXPRINFO"));
  appendStringInfoString(str, $(" :expr ")), outNode(str, node.expr);
  appendStringInfo(str, " :sortgroupref %u", node.sortgroupref);
  appendStringInfoString(str, $(" :ec ")), outNode(str, node.ec);
}

export function _outPlannerParamItem(str: StringInfoData, node: PlannerParamItem): void {
  appendStringInfoString(str, $("PLANNERPARAMITEM"));
  appendStringInfoString(str, $(" :item ")), outNode(str, node.item);
  appendStringInfo(str, " :paramId %d", node.paramId);
}

export function _outAggInfo(str: StringInfoData, node: AggInfo): void {
  appendStringInfoString(str, $("AGGINFO"));
  appendStringInfoString(str, $(" :aggrefs ")), outNode(str, node.aggrefs);
  appendStringInfo(str, " :transno %d", node.transno);
  appendStringInfo(str, " :shareable %s", node.shareable ? $("true") : $("false"));
  appendStringInfo(str, " :finalfn_oid %u", node.finalfn_oid);
}

export function _outAggTransInfo(str: StringInfoData, node: AggTransInfo): void {
  appendStringInfoString(str, $("AGGTRANSINFO"));
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfoString(str, $(" :aggfilter ")), outNode(str, node.aggfilter);
  appendStringInfo(str, " :transfn_oid %u", node.transfn_oid);
  appendStringInfo(str, " :serialfn_oid %u", node.serialfn_oid);
  appendStringInfo(str, " :deserialfn_oid %u", node.deserialfn_oid);
  appendStringInfo(str, " :combinefn_oid %u", node.combinefn_oid);
  appendStringInfo(str, " :aggtranstype %u", node.aggtranstype);
  appendStringInfo(str, " :aggtranstypmod %d", node.aggtranstypmod);
  appendStringInfo(str, " :transtypeLen %d", node.transtypeLen);
  appendStringInfo(str, " :transtypeByVal %s", node.transtypeByVal ? $("true") : $("false"));
  appendStringInfo(str, " :aggtransspace %d", node.aggtransspace);
  appendStringInfo(str, " :initValueIsNull %s", node.initValueIsNull ? $("true") : $("false"));
}

export function _outUniqueRelInfo(str: StringInfoData, node: UniqueRelInfo): void {
  appendStringInfoString(str, $("UNIQUERELINFO"));
  appendStringInfoString(str, $(" :outerrelids ")), outBitmapset(str, node.outerrelids);
  appendStringInfo(str, " :self_join %s", node.self_join ? $("true") : $("false"));
  appendStringInfoString(str, $(" :extra_clauses ")), outNode(str, node.extra_clauses);
}

export function _outPlannedStmt(str: StringInfoData, node: PlannedStmt): void {
  appendStringInfoString(str, $("PLANNEDSTMT"));
  appendStringInfo(str, " :commandType %d", node.commandType | 0);
  appendStringInfo(str, " :queryId %ld", node.queryId);
  appendStringInfo(str, " :planId %ld", node.planId);
  appendStringInfo(str, " :planOrigin %d", node.planOrigin | 0);
  appendStringInfo(str, " :hasReturning %s", node.hasReturning ? $("true") : $("false"));
  appendStringInfo(str, " :hasModifyingCTE %s", node.hasModifyingCTE ? $("true") : $("false"));
  appendStringInfo(str, " :canSetTag %s", node.canSetTag ? $("true") : $("false"));
  appendStringInfo(str, " :transientPlan %s", node.transientPlan ? $("true") : $("false"));
  appendStringInfo(str, " :dependsOnRole %s", node.dependsOnRole ? $("true") : $("false"));
  appendStringInfo(str, " :parallelModeNeeded %s", node.parallelModeNeeded ? $("true") : $("false"));
  appendStringInfo(str, " :jitFlags %d", node.jitFlags);
  appendStringInfoString(str, $(" :planTree ")), outNode(str, node.planTree);
  appendStringInfoString(str, $(" :partPruneInfos ")), outNode(str, node.partPruneInfos);
  appendStringInfoString(str, $(" :rtable ")), outNode(str, node.rtable);
  appendStringInfoString(str, $(" :unprunableRelids ")), outBitmapset(str, node.unprunableRelids);
  appendStringInfoString(str, $(" :permInfos ")), outNode(str, node.permInfos);
  appendStringInfoString(str, $(" :resultRelationRelids ")), outBitmapset(str, node.resultRelationRelids);
  appendStringInfoString(str, $(" :appendRelations ")), outNode(str, node.appendRelations);
  appendStringInfoString(str, $(" :subplans ")), outNode(str, node.subplans);
  appendStringInfoString(str, $(" :subrtinfos ")), outNode(str, node.subrtinfos);
  appendStringInfoString(str, $(" :rewindPlanIDs ")), outBitmapset(str, node.rewindPlanIDs);
  appendStringInfoString(str, $(" :rowMarks ")), outNode(str, node.rowMarks);
  appendStringInfoString(str, $(" :rowMarkRelids ")), outBitmapset(str, node.rowMarkRelids);
  appendStringInfoString(str, $(" :relationOids ")), outNode(str, node.relationOids);
  appendStringInfoString(str, $(" :invalItems ")), outNode(str, node.invalItems);
  appendStringInfoString(str, $(" :paramExecTypes ")), outNode(str, node.paramExecTypes);
  appendStringInfoString(str, $(" :utilityStmt ")), outNode(str, node.utilityStmt);
  appendStringInfoString(str, $(" :elidedNodes ")), outNode(str, node.elidedNodes);
  appendStringInfoString(str, $(" :extension_state ")), outNode(str, node.extension_state);
  appendStringInfo(str, " :stmt_location %d", write_location_fields ? node.stmt_location : -1);
  appendStringInfo(str, " :stmt_len %d", write_location_fields ? node.stmt_len : -1);
}

export function _outResult(str: StringInfoData, node: Result): void {
  appendStringInfoString(str, $("RESULT"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :result_type %d", node.result_type | 0);
  appendStringInfoString(str, $(" :resconstantqual ")), outNode(str, node.resconstantqual);
  appendStringInfoString(str, $(" :relids ")), outBitmapset(str, node.relids);
}

export function _outProjectSet(str: StringInfoData, node: ProjectSet): void {
  appendStringInfoString(str, $("PROJECTSET"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
}

export function _outModifyTable(str: StringInfoData, node: ModifyTable): void {
  appendStringInfoString(str, $("MODIFYTABLE"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :operation %d", node.operation | 0);
  appendStringInfo(str, " :canSetTag %s", node.canSetTag ? $("true") : $("false"));
  appendStringInfo(str, " :nominalRelation %u", node.nominalRelation);
  appendStringInfo(str, " :rootRelation %u", node.rootRelation);
  appendStringInfoString(str, $(" :resultRelations ")), outNode(str, node.resultRelations);
  appendStringInfoString(str, $(" :updateColnosLists ")), outNode(str, node.updateColnosLists);
  appendStringInfoString(str, $(" :withCheckOptionLists ")), outNode(str, node.withCheckOptionLists);
  appendStringInfoString(str, $(" :returningOldAlias ")), outToken(str, node.returningOldAlias);
  appendStringInfoString(str, $(" :returningNewAlias ")), outToken(str, node.returningNewAlias);
  appendStringInfoString(str, $(" :returningLists ")), outNode(str, node.returningLists);
  appendStringInfoString(str, $(" :fdwPrivLists ")), outNode(str, node.fdwPrivLists);
  appendStringInfoString(str, $(" :fdwDirectModifyPlans ")), outBitmapset(str, node.fdwDirectModifyPlans);
  appendStringInfoString(str, $(" :rowMarks ")), outNode(str, node.rowMarks);
  appendStringInfo(str, " :epqParam %d", node.epqParam);
  appendStringInfo(str, " :onConflictAction %d", node.onConflictAction | 0);
  appendStringInfoString(str, $(" :arbiterIndexes ")), outNode(str, node.arbiterIndexes);
  appendStringInfo(str, " :onConflictLockStrength %d", node.onConflictLockStrength | 0);
  appendStringInfoString(str, $(" :onConflictSet ")), outNode(str, node.onConflictSet);
  appendStringInfoString(str, $(" :onConflictCols ")), outNode(str, node.onConflictCols);
  appendStringInfoString(str, $(" :onConflictWhere ")), outNode(str, node.onConflictWhere);
  appendStringInfo(str, " :exclRelRTI %u", node.exclRelRTI);
  appendStringInfoString(str, $(" :exclRelTlist ")), outNode(str, node.exclRelTlist);
  appendStringInfoString(str, $(" :mergeActionLists ")), outNode(str, node.mergeActionLists);
  appendStringInfoString(str, $(" :mergeJoinConditions ")), outNode(str, node.mergeJoinConditions);
}

export function _outAppend(str: StringInfoData, node: Append): void {
  appendStringInfoString(str, $("APPEND"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfoString(str, $(" :apprelids ")), outBitmapset(str, node.apprelids);
  appendStringInfoString(str, $(" :child_append_relid_sets ")), outNode(str, node.child_append_relid_sets);
  appendStringInfoString(str, $(" :appendplans ")), outNode(str, node.appendplans);
  appendStringInfo(str, " :nasyncplans %d", node.nasyncplans);
  appendStringInfo(str, " :first_partial_plan %d", node.first_partial_plan);
  appendStringInfo(str, " :part_prune_index %d", node.part_prune_index);
}

export function _outMergeAppend(str: StringInfoData, node: MergeAppend): void {
  appendStringInfoString(str, $("MERGEAPPEND"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfoString(str, $(" :apprelids ")), outBitmapset(str, node.apprelids);
  appendStringInfoString(str, $(" :child_append_relid_sets ")), outNode(str, node.child_append_relid_sets);
  appendStringInfoString(str, $(" :mergeplans ")), outNode(str, node.mergeplans);
  appendStringInfo(str, " :numCols %d", node.numCols);
  appendStringInfoString(str, $(" :sortColIdx ")), writeAttrNumberCols(str, node.sortColIdx, node.numCols);
  appendStringInfoString(str, $(" :sortOperators ")), writeOidCols(str, node.sortOperators, node.numCols);
  appendStringInfoString(str, $(" :collations ")), writeOidCols(str, node.collations, node.numCols);
  appendStringInfoString(str, $(" :nullsFirst ")), writeBoolCols(str, node.nullsFirst, node.numCols);
  appendStringInfo(str, " :part_prune_index %d", node.part_prune_index);
}

export function _outRecursiveUnion(str: StringInfoData, node: RecursiveUnion): void {
  appendStringInfoString(str, $("RECURSIVEUNION"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :wtParam %d", node.wtParam);
  appendStringInfo(str, " :numCols %d", node.numCols);
  appendStringInfoString(str, $(" :dupColIdx ")), writeAttrNumberCols(str, node.dupColIdx, node.numCols);
  appendStringInfoString(str, $(" :dupOperators ")), writeOidCols(str, node.dupOperators, node.numCols);
  appendStringInfoString(str, $(" :dupCollations ")), writeOidCols(str, node.dupCollations, node.numCols);
  appendStringInfo(str, " :numGroups "), outDouble(str, node.numGroups);
}

export function _outBitmapAnd(str: StringInfoData, node: BitmapAnd): void {
  appendStringInfoString(str, $("BITMAPAND"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfoString(str, $(" :bitmapplans ")), outNode(str, node.bitmapplans);
}

export function _outBitmapOr(str: StringInfoData, node: BitmapOr): void {
  appendStringInfoString(str, $("BITMAPOR"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :isshared %s", node.isshared ? $("true") : $("false"));
  appendStringInfoString(str, $(" :bitmapplans ")), outNode(str, node.bitmapplans);
}

export function _outSeqScan(str: StringInfoData, node: SeqScan): void {
  appendStringInfoString(str, $("SEQSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
}

export function _outSampleScan(str: StringInfoData, node: SampleScan): void {
  appendStringInfoString(str, $("SAMPLESCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfoString(str, $(" :tablesample ")), outNode(str, node.tablesample);
}

export function _outIndexScan(str: StringInfoData, node: IndexScan): void {
  appendStringInfoString(str, $("INDEXSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfo(str, " :indexid %u", node.indexid);
  appendStringInfoString(str, $(" :indexqual ")), outNode(str, node.indexqual);
  appendStringInfoString(str, $(" :indexqualorig ")), outNode(str, node.indexqualorig);
  appendStringInfoString(str, $(" :indexorderby ")), outNode(str, node.indexorderby);
  appendStringInfoString(str, $(" :indexorderbyorig ")), outNode(str, node.indexorderbyorig);
  appendStringInfoString(str, $(" :indexorderbyops ")), outNode(str, node.indexorderbyops);
  appendStringInfo(str, " :indexorderdir %d", node.indexorderdir | 0);
}

export function _outIndexOnlyScan(str: StringInfoData, node: IndexOnlyScan): void {
  appendStringInfoString(str, $("INDEXONLYSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfo(str, " :indexid %u", node.indexid);
  appendStringInfoString(str, $(" :indexqual ")), outNode(str, node.indexqual);
  appendStringInfoString(str, $(" :recheckqual ")), outNode(str, node.recheckqual);
  appendStringInfoString(str, $(" :indexorderby ")), outNode(str, node.indexorderby);
  appendStringInfoString(str, $(" :indextlist ")), outNode(str, node.indextlist);
  appendStringInfo(str, " :indexorderdir %d", node.indexorderdir | 0);
}

export function _outBitmapIndexScan(str: StringInfoData, node: BitmapIndexScan): void {
  appendStringInfoString(str, $("BITMAPINDEXSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfo(str, " :indexid %u", node.indexid);
  appendStringInfo(str, " :isshared %s", node.isshared ? $("true") : $("false"));
  appendStringInfoString(str, $(" :indexqual ")), outNode(str, node.indexqual);
  appendStringInfoString(str, $(" :indexqualorig ")), outNode(str, node.indexqualorig);
}

export function _outBitmapHeapScan(str: StringInfoData, node: BitmapHeapScan): void {
  appendStringInfoString(str, $("BITMAPHEAPSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfoString(str, $(" :bitmapqualorig ")), outNode(str, node.bitmapqualorig);
}

export function _outTidScan(str: StringInfoData, node: TidScan): void {
  appendStringInfoString(str, $("TIDSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfoString(str, $(" :tidquals ")), outNode(str, node.tidquals);
}

export function _outTidRangeScan(str: StringInfoData, node: TidRangeScan): void {
  appendStringInfoString(str, $("TIDRANGESCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfoString(str, $(" :tidrangequals ")), outNode(str, node.tidrangequals);
}

export function _outSubqueryScan(str: StringInfoData, node: SubqueryScan): void {
  appendStringInfoString(str, $("SUBQUERYSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfoString(str, $(" :subplan ")), outNode(str, node.subplan);
  appendStringInfo(str, " :scanstatus %d", node.scanstatus | 0);
}

export function _outFunctionScan(str: StringInfoData, node: FunctionScan): void {
  appendStringInfoString(str, $("FUNCTIONSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfoString(str, $(" :functions ")), outNode(str, node.functions);
  appendStringInfo(str, " :funcordinality %s", node.funcordinality ? $("true") : $("false"));
}

export function _outValuesScan(str: StringInfoData, node: ValuesScan): void {
  appendStringInfoString(str, $("VALUESSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfoString(str, $(" :values_lists ")), outNode(str, node.values_lists);
}

export function _outTableFuncScan(str: StringInfoData, node: TableFuncScan): void {
  appendStringInfoString(str, $("TABLEFUNCSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfoString(str, $(" :tablefunc ")), outNode(str, node.tablefunc);
}

export function _outCteScan(str: StringInfoData, node: CteScan): void {
  appendStringInfoString(str, $("CTESCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfo(str, " :ctePlanId %d", node.ctePlanId);
  appendStringInfo(str, " :cteParam %d", node.cteParam);
}

export function _outNamedTuplestoreScan(str: StringInfoData, node: NamedTuplestoreScan): void {
  appendStringInfoString(str, $("NAMEDTUPLESTORESCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfoString(str, $(" :enrname ")), outToken(str, node.enrname);
}

export function _outWorkTableScan(str: StringInfoData, node: WorkTableScan): void {
  appendStringInfoString(str, $("WORKTABLESCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfo(str, " :wtParam %d", node.wtParam);
}

export function _outForeignScan(str: StringInfoData, node: ForeignScan): void {
  appendStringInfoString(str, $("FOREIGNSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfo(str, " :operation %d", node.operation | 0);
  appendStringInfo(str, " :resultRelation %u", node.resultRelation);
  appendStringInfo(str, " :checkAsUser %u", node.checkAsUser);
  appendStringInfo(str, " :fs_server %u", node.fs_server);
  appendStringInfoString(str, $(" :fdw_exprs ")), outNode(str, node.fdw_exprs);
  appendStringInfoString(str, $(" :fdw_private ")), outNode(str, node.fdw_private);
  appendStringInfoString(str, $(" :fdw_scan_tlist ")), outNode(str, node.fdw_scan_tlist);
  appendStringInfoString(str, $(" :fdw_recheck_quals ")), outNode(str, node.fdw_recheck_quals);
  appendStringInfoString(str, $(" :fs_relids ")), outBitmapset(str, node.fs_relids);
  appendStringInfoString(str, $(" :fs_base_relids ")), outBitmapset(str, node.fs_base_relids);
  appendStringInfo(str, " :fsSystemCol %s", node.fsSystemCol ? $("true") : $("false"));
}

export function _outCustomScan(str: StringInfoData, node: CustomScan): void {
  appendStringInfoString(str, $("CUSTOMSCAN"));
  appendStringInfo(str, " :scan.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :scan.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :scan.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :scan.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :scan.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :scan.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :scan.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :scan.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :scan.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :scan.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :scan.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :scan.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :scan.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :scan.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :scan.scanrelid %u", node.scanrelid);
  appendStringInfo(str, " :flags %u", node.flags);
  appendStringInfoString(str, $(" :custom_plans ")), outNode(str, node.custom_plans);
  appendStringInfoString(str, $(" :custom_exprs ")), outNode(str, node.custom_exprs);
  appendStringInfoString(str, $(" :custom_private ")), outNode(str, node.custom_private);
  appendStringInfoString(str, $(" :custom_scan_tlist ")), outNode(str, node.custom_scan_tlist);
  appendStringInfoString(str, $(" :custom_relids ")), outBitmapset(str, node.custom_relids);
  appendStringInfoString(str, $(" :methods "));
  outToken(str, node.methods.CustomName);
}

export function _outNestLoop(str: StringInfoData, node: NestLoop): void {
  appendStringInfoString(str, $("NESTLOOP"));
  appendStringInfo(str, " :join.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :join.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :join.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :join.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :join.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :join.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :join.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :join.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :join.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :join.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :join.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :join.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :join.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :join.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :join.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :join.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :join.jointype %d", node.jointype | 0);
  appendStringInfo(str, " :join.inner_unique %s", node.inner_unique ? $("true") : $("false"));
  appendStringInfoString(str, $(" :join.joinqual ")), outNode(str, node.joinqual);
  appendStringInfoString(str, $(" :nestParams ")), outNode(str, node.nestParams);
}

export function _outNestLoopParam(str: StringInfoData, node: NestLoopParam): void {
  appendStringInfoString(str, $("NESTLOOPPARAM"));
  appendStringInfo(str, " :paramno %d", node.paramno);
  appendStringInfoString(str, $(" :paramval ")), outNode(str, node.paramval);
}

export function _outMergeJoin(str: StringInfoData, node: MergeJoin): void {
  appendStringInfoString(str, $("MERGEJOIN"));
  appendStringInfo(str, " :join.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :join.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :join.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :join.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :join.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :join.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :join.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :join.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :join.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :join.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :join.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :join.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :join.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :join.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :join.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :join.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :join.jointype %d", node.jointype | 0);
  appendStringInfo(str, " :join.inner_unique %s", node.inner_unique ? $("true") : $("false"));
  appendStringInfoString(str, $(" :join.joinqual ")), outNode(str, node.joinqual);
  appendStringInfo(str, " :skip_mark_restore %s", node.skip_mark_restore ? $("true") : $("false"));
  appendStringInfoString(str, $(" :mergeclauses ")), outNode(str, node.mergeclauses);
  appendStringInfoString(str, $(" :mergeFamilies ")), writeOidCols(str, node.mergeFamilies, list_length(node.mergeclauses));
  appendStringInfoString(str, $(" :mergeCollations ")), writeOidCols(str, node.mergeCollations, list_length(node.mergeclauses));
  appendStringInfoString(str, $(" :mergeReversals ")), writeBoolCols(str, node.mergeReversals, list_length(node.mergeclauses));
  appendStringInfoString(str, $(" :mergeNullsFirst ")), writeBoolCols(str, node.mergeNullsFirst, list_length(node.mergeclauses));
}

export function _outHashJoin(str: StringInfoData, node: HashJoin): void {
  appendStringInfoString(str, $("HASHJOIN"));
  appendStringInfo(str, " :join.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :join.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :join.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :join.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :join.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :join.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :join.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :join.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :join.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :join.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :join.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :join.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :join.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :join.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :join.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :join.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :join.jointype %d", node.jointype | 0);
  appendStringInfo(str, " :join.inner_unique %s", node.inner_unique ? $("true") : $("false"));
  appendStringInfoString(str, $(" :join.joinqual ")), outNode(str, node.joinqual);
  appendStringInfoString(str, $(" :hashclauses ")), outNode(str, node.hashclauses);
  appendStringInfoString(str, $(" :hashoperators ")), outNode(str, node.hashoperators);
  appendStringInfoString(str, $(" :hashcollations ")), outNode(str, node.hashcollations);
  appendStringInfoString(str, $(" :hashkeys ")), outNode(str, node.hashkeys);
}

export function _outMaterial(str: StringInfoData, node: Material): void {
  appendStringInfoString(str, $("MATERIAL"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
}

export function _outMemoize(str: StringInfoData, node: Memoize): void {
  appendStringInfoString(str, $("MEMOIZE"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :numKeys %d", node.numKeys);
  appendStringInfoString(str, $(" :hashOperators ")), writeOidCols(str, node.hashOperators, node.numKeys);
  appendStringInfoString(str, $(" :collations ")), writeOidCols(str, node.collations, node.numKeys);
  appendStringInfoString(str, $(" :param_exprs ")), outNode(str, node.param_exprs);
  appendStringInfo(str, " :singlerow %s", node.singlerow ? $("true") : $("false"));
  appendStringInfo(str, " :binary_mode %s", node.binary_mode ? $("true") : $("false"));
  appendStringInfo(str, " :est_entries %u", node.est_entries);
  appendStringInfoString(str, $(" :keyparamids ")), outBitmapset(str, node.keyparamids);
  appendStringInfo(str, " :est_calls "), outDouble(str, node.est_calls);
  appendStringInfo(str, " :est_unique_keys "), outDouble(str, node.est_unique_keys);
  appendStringInfo(str, " :est_hit_ratio "), outDouble(str, node.est_hit_ratio);
}

export function _outSort(str: StringInfoData, node: Sort): void {
  appendStringInfoString(str, $("SORT"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :numCols %d", node.numCols);
  appendStringInfoString(str, $(" :sortColIdx ")), writeAttrNumberCols(str, node.sortColIdx, node.numCols);
  appendStringInfoString(str, $(" :sortOperators ")), writeOidCols(str, node.sortOperators, node.numCols);
  appendStringInfoString(str, $(" :collations ")), writeOidCols(str, node.collations, node.numCols);
  appendStringInfoString(str, $(" :nullsFirst ")), writeBoolCols(str, node.nullsFirst, node.numCols);
}

export function _outIncrementalSort(str: StringInfoData, node: IncrementalSort): void {
  appendStringInfoString(str, $("INCREMENTALSORT"));
  appendStringInfo(str, " :sort.plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :sort.plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :sort.plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :sort.plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :sort.plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :sort.plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :sort.plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :sort.plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :sort.plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :sort.plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :sort.plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :sort.plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :sort.plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :sort.plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :sort.plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :sort.plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :sort.numCols %d", node.numCols);
  appendStringInfoString(str, $(" :sort.sortColIdx ")), writeAttrNumberCols(str, node.sortColIdx, node.numCols);
  appendStringInfoString(str, $(" :sort.sortOperators ")), writeOidCols(str, node.sortOperators, node.numCols);
  appendStringInfoString(str, $(" :sort.collations ")), writeOidCols(str, node.collations, node.numCols);
  appendStringInfoString(str, $(" :sort.nullsFirst ")), writeBoolCols(str, node.nullsFirst, node.numCols);
  appendStringInfo(str, " :nPresortedCols %d", node.nPresortedCols);
}

export function _outGroup(str: StringInfoData, node: Group): void {
  appendStringInfoString(str, $("GROUP"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :numCols %d", node.numCols);
  appendStringInfoString(str, $(" :grpColIdx ")), writeAttrNumberCols(str, node.grpColIdx, node.numCols);
  appendStringInfoString(str, $(" :grpOperators ")), writeOidCols(str, node.grpOperators, node.numCols);
  appendStringInfoString(str, $(" :grpCollations ")), writeOidCols(str, node.grpCollations, node.numCols);
}

export function _outAgg(str: StringInfoData, node: Agg): void {
  appendStringInfoString(str, $("AGG"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :aggstrategy %d", node.aggstrategy | 0);
  appendStringInfo(str, " :aggsplit %d", node.aggsplit | 0);
  appendStringInfo(str, " :numCols %d", node.numCols);
  appendStringInfoString(str, $(" :grpColIdx ")), writeAttrNumberCols(str, node.grpColIdx, node.numCols);
  appendStringInfoString(str, $(" :grpOperators ")), writeOidCols(str, node.grpOperators, node.numCols);
  appendStringInfoString(str, $(" :grpCollations ")), writeOidCols(str, node.grpCollations, node.numCols);
  appendStringInfo(str, " :numGroups "), outDouble(str, node.numGroups);
  appendStringInfo(str, " :transitionSpace %lu", node.transitionSpace);
  appendStringInfoString(str, $(" :aggParams ")), outBitmapset(str, node.aggParams);
  appendStringInfoString(str, $(" :groupingSets ")), outNode(str, node.groupingSets);
  appendStringInfoString(str, $(" :chain ")), outNode(str, node.chain);
}

export function _outWindowAgg(str: StringInfoData, node: WindowAgg): void {
  appendStringInfoString(str, $("WINDOWAGG"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfoString(str, $(" :winname ")), outToken(str, node.winname);
  appendStringInfo(str, " :winref %u", node.winref);
  appendStringInfo(str, " :partNumCols %d", node.partNumCols);
  appendStringInfoString(str, $(" :partColIdx ")), writeAttrNumberCols(str, node.partColIdx, node.partNumCols);
  appendStringInfoString(str, $(" :partOperators ")), writeOidCols(str, node.partOperators, node.partNumCols);
  appendStringInfoString(str, $(" :partCollations ")), writeOidCols(str, node.partCollations, node.partNumCols);
  appendStringInfo(str, " :ordNumCols %d", node.ordNumCols);
  appendStringInfoString(str, $(" :ordColIdx ")), writeAttrNumberCols(str, node.ordColIdx, node.ordNumCols);
  appendStringInfoString(str, $(" :ordOperators ")), writeOidCols(str, node.ordOperators, node.ordNumCols);
  appendStringInfoString(str, $(" :ordCollations ")), writeOidCols(str, node.ordCollations, node.ordNumCols);
  appendStringInfo(str, " :frameOptions %d", node.frameOptions);
  appendStringInfoString(str, $(" :startOffset ")), outNode(str, node.startOffset);
  appendStringInfoString(str, $(" :endOffset ")), outNode(str, node.endOffset);
  appendStringInfoString(str, $(" :runCondition ")), outNode(str, node.runCondition);
  appendStringInfoString(str, $(" :runConditionOrig ")), outNode(str, node.runConditionOrig);
  appendStringInfo(str, " :startInRangeFunc %u", node.startInRangeFunc);
  appendStringInfo(str, " :endInRangeFunc %u", node.endInRangeFunc);
  appendStringInfo(str, " :inRangeColl %u", node.inRangeColl);
  appendStringInfo(str, " :inRangeAsc %s", node.inRangeAsc ? $("true") : $("false"));
  appendStringInfo(str, " :inRangeNullsFirst %s", node.inRangeNullsFirst ? $("true") : $("false"));
  appendStringInfo(str, " :topWindow %s", node.topWindow ? $("true") : $("false"));
}

export function _outUnique(str: StringInfoData, node: Unique): void {
  appendStringInfoString(str, $("UNIQUE"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :numCols %d", node.numCols);
  appendStringInfoString(str, $(" :uniqColIdx ")), writeAttrNumberCols(str, node.uniqColIdx, node.numCols);
  appendStringInfoString(str, $(" :uniqOperators ")), writeOidCols(str, node.uniqOperators, node.numCols);
  appendStringInfoString(str, $(" :uniqCollations ")), writeOidCols(str, node.uniqCollations, node.numCols);
}

export function _outGather(str: StringInfoData, node: Gather): void {
  appendStringInfoString(str, $("GATHER"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :num_workers %d", node.num_workers);
  appendStringInfo(str, " :rescan_param %d", node.rescan_param);
  appendStringInfo(str, " :single_copy %s", node.single_copy ? $("true") : $("false"));
  appendStringInfo(str, " :invisible %s", node.invisible ? $("true") : $("false"));
  appendStringInfoString(str, $(" :initParam ")), outBitmapset(str, node.initParam);
}

export function _outGatherMerge(str: StringInfoData, node: GatherMerge): void {
  appendStringInfoString(str, $("GATHERMERGE"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :num_workers %d", node.num_workers);
  appendStringInfo(str, " :rescan_param %d", node.rescan_param);
  appendStringInfo(str, " :numCols %d", node.numCols);
  appendStringInfoString(str, $(" :sortColIdx ")), writeAttrNumberCols(str, node.sortColIdx, node.numCols);
  appendStringInfoString(str, $(" :sortOperators ")), writeOidCols(str, node.sortOperators, node.numCols);
  appendStringInfoString(str, $(" :collations ")), writeOidCols(str, node.collations, node.numCols);
  appendStringInfoString(str, $(" :nullsFirst ")), writeBoolCols(str, node.nullsFirst, node.numCols);
  appendStringInfoString(str, $(" :initParam ")), outBitmapset(str, node.initParam);
}

export function _outHash(str: StringInfoData, node: Hash): void {
  appendStringInfoString(str, $("HASH"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfoString(str, $(" :hashkeys ")), outNode(str, node.hashkeys);
  appendStringInfo(str, " :skewTable %u", node.skewTable);
  appendStringInfo(str, " :skewColumn %d", node.skewColumn);
  appendStringInfo(str, " :skewInherit %s", node.skewInherit ? $("true") : $("false"));
  appendStringInfo(str, " :rows_total "), outDouble(str, node.rows_total);
}

export function _outSetOp(str: StringInfoData, node: SetOp): void {
  appendStringInfoString(str, $("SETOP"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfo(str, " :cmd %d", node.cmd | 0);
  appendStringInfo(str, " :strategy %d", node.strategy | 0);
  appendStringInfo(str, " :numCols %d", node.numCols);
  appendStringInfoString(str, $(" :cmpColIdx ")), writeAttrNumberCols(str, node.cmpColIdx, node.numCols);
  appendStringInfoString(str, $(" :cmpOperators ")), writeOidCols(str, node.cmpOperators, node.numCols);
  appendStringInfoString(str, $(" :cmpCollations ")), writeOidCols(str, node.cmpCollations, node.numCols);
  appendStringInfoString(str, $(" :cmpNullsFirst ")), writeBoolCols(str, node.cmpNullsFirst, node.numCols);
  appendStringInfo(str, " :numGroups "), outDouble(str, node.numGroups);
}

export function _outLockRows(str: StringInfoData, node: LockRows): void {
  appendStringInfoString(str, $("LOCKROWS"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfoString(str, $(" :rowMarks ")), outNode(str, node.rowMarks);
  appendStringInfo(str, " :epqParam %d", node.epqParam);
}

export function _outLimit(str: StringInfoData, node: Limit): void {
  appendStringInfoString(str, $("LIMIT"));
  appendStringInfo(str, " :plan.disabled_nodes %d", node.disabled_nodes);
  appendStringInfo(str, " :plan.startup_cost "), outDouble(str, node.startup_cost);
  appendStringInfo(str, " :plan.total_cost "), outDouble(str, node.total_cost);
  appendStringInfo(str, " :plan.plan_rows "), outDouble(str, node.plan_rows);
  appendStringInfo(str, " :plan.plan_width %d", node.plan_width);
  appendStringInfo(str, " :plan.parallel_aware %s", node.parallel_aware ? $("true") : $("false"));
  appendStringInfo(str, " :plan.parallel_safe %s", node.parallel_safe ? $("true") : $("false"));
  appendStringInfo(str, " :plan.async_capable %s", node.async_capable ? $("true") : $("false"));
  appendStringInfo(str, " :plan.plan_node_id %d", node.plan_node_id);
  appendStringInfoString(str, $(" :plan.targetlist ")), outNode(str, node.targetlist);
  appendStringInfoString(str, $(" :plan.qual ")), outNode(str, node.qual);
  appendStringInfoString(str, $(" :plan.lefttree ")), outNode(str, node.lefttree);
  appendStringInfoString(str, $(" :plan.righttree ")), outNode(str, node.righttree);
  appendStringInfoString(str, $(" :plan.initPlan ")), outNode(str, node.initPlan);
  appendStringInfoString(str, $(" :plan.extParam ")), outBitmapset(str, node.extParam);
  appendStringInfoString(str, $(" :plan.allParam ")), outBitmapset(str, node.allParam);
  appendStringInfoString(str, $(" :limitOffset ")), outNode(str, node.limitOffset);
  appendStringInfoString(str, $(" :limitCount ")), outNode(str, node.limitCount);
  appendStringInfo(str, " :limitOption %d", node.limitOption | 0);
  appendStringInfo(str, " :uniqNumCols %d", node.uniqNumCols);
  appendStringInfoString(str, $(" :uniqColIdx ")), writeAttrNumberCols(str, node.uniqColIdx, node.uniqNumCols);
  appendStringInfoString(str, $(" :uniqOperators ")), writeOidCols(str, node.uniqOperators, node.uniqNumCols);
  appendStringInfoString(str, $(" :uniqCollations ")), writeOidCols(str, node.uniqCollations, node.uniqNumCols);
}

export function _outPlanRowMark(str: StringInfoData, node: PlanRowMark): void {
  appendStringInfoString(str, $("PLANROWMARK"));
  appendStringInfo(str, " :rti %u", node.rti);
  appendStringInfo(str, " :prti %u", node.prti);
  appendStringInfo(str, " :rowmarkId %u", node.rowmarkId);
  appendStringInfo(str, " :markType %d", node.markType | 0);
  appendStringInfo(str, " :allMarkTypes %d", node.allMarkTypes);
  appendStringInfo(str, " :strength %d", node.strength | 0);
  appendStringInfo(str, " :waitPolicy %d", node.waitPolicy | 0);
  appendStringInfo(str, " :isParent %s", node.isParent ? $("true") : $("false"));
}

export function _outPartitionPruneInfo(str: StringInfoData, node: PartitionPruneInfo): void {
  appendStringInfoString(str, $("PARTITIONPRUNEINFO"));
  appendStringInfoString(str, $(" :relids ")), outBitmapset(str, node.relids);
  appendStringInfoString(str, $(" :prune_infos ")), outNode(str, node.prune_infos);
  appendStringInfoString(str, $(" :other_subplans ")), outBitmapset(str, node.other_subplans);
}

export function _outPartitionedRelPruneInfo(str: StringInfoData, node: PartitionedRelPruneInfo): void {
  appendStringInfoString(str, $("PARTITIONEDRELPRUNEINFO"));
  appendStringInfo(str, " :rtindex %u", node.rtindex);
  appendStringInfoString(str, $(" :present_parts ")), outBitmapset(str, node.present_parts);
  appendStringInfo(str, " :nparts %d", node.nparts);
  appendStringInfoString(str, $(" :subplan_map ")), writeIntCols(str, node.subplan_map, node.nparts);
  appendStringInfoString(str, $(" :subpart_map ")), writeIntCols(str, node.subpart_map, node.nparts);
  appendStringInfoString(str, $(" :leafpart_rti_map ")), writeIntCols(str, node.leafpart_rti_map, node.nparts);
  appendStringInfoString(str, $(" :relid_map ")), writeOidCols(str, node.relid_map, node.nparts);
  appendStringInfoString(str, $(" :initial_pruning_steps ")), outNode(str, node.initial_pruning_steps);
  appendStringInfoString(str, $(" :exec_pruning_steps ")), outNode(str, node.exec_pruning_steps);
  appendStringInfoString(str, $(" :execparamids ")), outBitmapset(str, node.execparamids);
}

export function _outPartitionPruneStepOp(str: StringInfoData, node: PartitionPruneStepOp): void {
  appendStringInfoString(str, $("PARTITIONPRUNESTEPOP"));
  appendStringInfo(str, " :step.step_id %d", node.step_id);
  appendStringInfo(str, " :opstrategy %d", node.opstrategy);
  appendStringInfoString(str, $(" :exprs ")), outNode(str, node.exprs);
  appendStringInfoString(str, $(" :cmpfns ")), outNode(str, node.cmpfns);
  appendStringInfoString(str, $(" :nullkeys ")), outBitmapset(str, node.nullkeys);
}

export function _outPartitionPruneStepCombine(str: StringInfoData, node: PartitionPruneStepCombine): void {
  appendStringInfoString(str, $("PARTITIONPRUNESTEPCOMBINE"));
  appendStringInfo(str, " :step.step_id %d", node.step_id);
  appendStringInfo(str, " :combineOp %d", node.combineOp | 0);
  appendStringInfoString(str, $(" :source_stepids ")), outNode(str, node.source_stepids);
}

export function _outPlanInvalItem(str: StringInfoData, node: PlanInvalItem): void {
  appendStringInfoString(str, $("PLANINVALITEM"));
  appendStringInfo(str, " :cacheId %d", node.cacheId);
  appendStringInfo(str, " :hashValue %u", node.hashValue);
}

export function _outSubPlanRTInfo(str: StringInfoData, node: SubPlanRTInfo): void {
  appendStringInfoString(str, $("SUBPLANRTINFO"));
  appendStringInfoString(str, $(" :plan_name ")), outToken(str, node.plan_name);
  appendStringInfo(str, " :rtoffset %u", node.rtoffset);
  appendStringInfo(str, " :dummy %s", node.dummy ? $("true") : $("false"));
}

export function _outElidedNode(str: StringInfoData, node: ElidedNode): void {
  appendStringInfoString(str, $("ELIDEDNODE"));
  appendStringInfo(str, " :plan_node_id %d", node.plan_node_id);
  appendStringInfo(str, " :elided_type %d", node.elided_type | 0);
  appendStringInfoString(str, $(" :relids ")), outBitmapset(str, node.relids);
  appendStringInfoString(str, $(" :child_append_relid_sets ")), outNode(str, node.child_append_relid_sets);
}

export function _outForeignKeyCacheInfo(str: StringInfoData, node: ForeignKeyCacheInfo): void {
  appendStringInfoString(str, $("FOREIGNKEYCACHEINFO"));
  appendStringInfo(str, " :conoid %u", node.conoid);
  appendStringInfo(str, " :conrelid %u", node.conrelid);
  appendStringInfo(str, " :confrelid %u", node.confrelid);
  appendStringInfo(str, " :nkeys %d", node.nkeys);
  appendStringInfo(str, " :conenforced %s", node.conenforced ? $("true") : $("false"));
  appendStringInfoString(str, $(" :conkey ")), writeAttrNumberCols(str, node.conkey, node.nkeys);
  appendStringInfoString(str, $(" :confkey ")), writeAttrNumberCols(str, node.confkey, node.nkeys);
  appendStringInfoString(str, $(" :conpfeqop ")), writeOidCols(str, node.conpfeqop, node.nkeys);
}

// State flag that determines how nodeToStringInternal() should treat location fields
export let write_location_fields: boolean = false;
export function set_write_location_fields(v: boolean): boolean { return (write_location_fields = v); }

// Macros to simplify output of different kinds of fields.  Use these
// wherever possible to reduce the chance for silly typos.  Note that these
// hard-wire conventions about the names of the local variables in an Out
// routine.

// Write the label for the node type

// Write an integer field (anything written as ":fldname %d")

// Write an unsigned integer field (anything written as ":fldname %u")

// Write a signed integer field (anything written with INT64_FORMAT)

// Write an unsigned integer field (anything written with UINT64_FORMAT)

// Write an OID field (don't hard-wire assumption that OID is same as uint)

// Write a long-integer field

// Write a char field (ie, one ascii character)

// Write an enumerated-type field as an integer code

// Write a float field (actually, they're double)

// Write a boolean field

// Write a character-string (possibly NULL) field

// Write a parse location field (actually same as INT case)

// Write a Node field

// Write a bitmapset field

// Write a variable-length array (not a List) of Node pointers

// Write a variable-length array of AttrNumber

// Write a variable-length array of Oid

// Write a variable-length array of Index

// Write a variable-length array of int

// Write a variable-length array of bool

/**
 * outToken
 *   Convert an ordinary string (eg, an identifier) into a form that
 *   will be decoded back to a plain token by read.c's functions.
 *
 *   If a null string pointer is given, it is encoded as '<>'.
 *   An empty string is encoded as '""'.  To avoid ambiguity, input
 *   strings beginning with '<' or '"' receive a leading backslash.
 */
export function outToken(str: StringInfoData, s_in: Ptr): void {
  let s$ = memOf(s_in), s = offOf(s_in);
  if (s$ === null) {
    appendStringInfoString(str, $("<>"));
    return;
  }
  if (s$.i8[s] === 0 /* \x0 */) {
    appendStringInfoString(str, $("\"\""));
    return;
  }
  // Look for characters or patterns that are treated specially by read.c
  // (either in pg_strtok() or in nodeRead()), and therefore need a
  // protective backslash.
  // These characters only need to be quoted at the start of the string
  if (s$.i8[s] === 60 /* '<' */ || s$.i8[s] === 34 /* '"' */ || (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISdigit) !== 0 || (s$.i8[s] === 43 /* '+' */ || s$.i8[s] === 45 /* '-' */) && ((__ctype_b_loc()[0][s$.i8[s + 1] & 0xff] & _ISdigit) !== 0 || s$.i8[s + 1] === 46 /* '.' */)) {
    appendStringInfoChar(str, 92 /* '\' */);
  }
  while (s$.i8[s]) {
    // These chars must be backslashed anywhere in the string
    if (s$.i8[s] === 32 /* ' ' */ || s$.i8[s] === 10 /* \xa */ || s$.i8[s] === 9 /* \x9 */ || s$.i8[s] === 40 /* '(' */ || s$.i8[s] === 41 /* ')' */ || s$.i8[s] === 123 /* '{' */ || s$.i8[s] === 125 /* '}' */ || s$.i8[s] === 92 /* '\' */) {
      appendStringInfoChar(str, 92 /* '\' */);
    }
    appendStringInfoChar(str, s$.i8[s++]);
  }
}

/**
 * Convert one char.  Goes through outToken() so that special characters are
 * escaped.
 */
export function outChar(str: StringInfoData, c: number): void {
  // Traditionally, we've represented \0 as <>, so keep doing that
  if (c === 0 /* \x0 */) {
    appendStringInfoString(str, $("<>"));
    return;
  }
  const in_ = newBytes(2);
  in_.$m.i8[in_.$o] = c;
  in_.$m.i8[in_.$o + 1] = 0 /* \x0 */;
  outToken(str, in_);
}

/** Convert a double value, attempting to ensure the value is preserved exactly. */
export function outDouble(str: StringInfoData, d: number): void {
  const buf = newBytes(25);
  double_to_shortest_decimal_buf(d, buf);
  appendStringInfoString(str, buf);
}

/**
 * common implementation for scalar-array-writing functions
 *
 * The data format is either "<>" for a NULL pointer or "(item item item)".
 * fmtstr must include a leading space, and the rest of it must produce
 * something that will be seen as a single simple token by pg_strtok().
 * convfunc can be empty, or the name of a conversion macro or function.
 */
export function writeAttrNumberCols(str: StringInfoData, arr: Arr<AttrNumber>, len: number): void {
  if (arr !== null) {
    appendStringInfoChar(str, 40 /* '(' */);
    for (let i: number = 0; i < len; i++) {
      appendStringInfo(str, " %d", arr[i]);
    }
    appendStringInfoChar(str, 41 /* ')' */);
  } else {
    appendStringInfoString(str, $("<>"));
  }
}

export function writeOidCols(str: StringInfoData, arr: Arr<Oid>, len: number): void {
  if (arr !== null) {
    appendStringInfoChar(str, 40 /* '(' */);
    for (let i: number = 0; i < len; i++) {
      appendStringInfo(str, " %u", arr[i]);
    }
    appendStringInfoChar(str, 41 /* ')' */);
  } else {
    appendStringInfoString(str, $("<>"));
  }
}

export function writeIndexCols(str: StringInfoData, arr: Arr<Index>, len: number): void {
  if (arr !== null) {
    appendStringInfoChar(str, 40 /* '(' */);
    for (let i: number = 0; i < len; i++) {
      appendStringInfo(str, " %u", arr[i]);
    }
    appendStringInfoChar(str, 41 /* ')' */);
  } else {
    appendStringInfoString(str, $("<>"));
  }
}

export function writeIntCols(str: StringInfoData, arr: Arr<number>, len: number): void {
  if (arr !== null) {
    appendStringInfoChar(str, 40 /* '(' */);
    for (let i: number = 0; i < len; i++) {
      appendStringInfo(str, " %d", arr[i]);
    }
    appendStringInfoChar(str, 41 /* ')' */);
  } else {
    appendStringInfoString(str, $("<>"));
  }
}

export function writeBoolCols(str: StringInfoData, arr: Arr<boolean>, len: number): void {
  if (arr !== null) {
    appendStringInfoChar(str, 40 /* '(' */);
    for (let i: number = 0; i < len; i++) {
      appendStringInfo(str, " %s", arr[i] ? $("true") : $("false"));
    }
    appendStringInfoChar(str, 41 /* ')' */);
  } else {
    appendStringInfoString(str, $("<>"));
  }
}

/**
 * Print an array (not a List) of Node pointers.
 *
 * The decoration is identical to that of scalar arrays, but we can't
 * quite use appendStringInfo() in the loop.
 */
export function writeNodeArray(str: StringInfoData, arr: Arr<Node>, len: number): void {
  if (arr !== null) {
    appendStringInfoChar(str, 40 /* '(' */);
    for (let i: number = 0; i < len; i++) {
      appendStringInfoChar(str, 32 /* ' ' */);
      outNode(str, arr[i]);
    }
    appendStringInfoChar(str, 41 /* ')' */);
  } else {
    appendStringInfoString(str, $("<>"));
  }
}

/** Print a List. */
export function _outList(str: StringInfoData, node: List): void {
  let lc: ListCell = null;
  appendStringInfoChar(str, 40 /* '(' */);
  if ((node as any as Node).type === T_IntList) {
    appendStringInfoChar(str, 105 /* 'i' */);
  } else if ((node as any as Node).type === T_OidList) {
    appendStringInfoChar(str, 111 /* 'o' */);
  } else if ((node as any as Node).type === T_XidList) {
    appendStringInfoChar(str, 120 /* 'x' */);
  }
  for (let lc__state = { l: node, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    // For the sake of backward compatibility, we emit a slightly
    // different whitespace format for lists of nodes vs. other types of
    // lists. XXX: is this necessary?
    if ((node as any as Node).type === T_List) {
      outNode(str, lc.ptr_value);
      if (lnext(node, lc)) {
        appendStringInfoChar(str, 32 /* ' ' */);
      }
    } else if ((node as any as Node).type === T_IntList) {
      appendStringInfo(str, " %d", lc.int_value);
    } else if ((node as any as Node).type === T_OidList) {
      appendStringInfo(str, " %u", lc.oid_value);
    } else if ((node as any as Node).type === T_XidList) {
      appendStringInfo(str, " %u", lc.xid_value);
    } else {
      throw elog(21, $c, 314, '_outList')("unrecognized list node type: %d", node.type | 0);
    }
  }
  appendStringInfoChar(str, 41 /* ')' */);
}

/**
 * outBitmapset -
 *    converts a bitmap set of integers
 *
 * Note: the output format is "(b int int ...)", similar to an integer List.
 *
 * We export this function for use by extensions that define extensible nodes.
 * That's somewhat historical, though, because calling outNode() will work.
 */
export function outBitmapset(str: StringInfoData, bms: Bitmapset): void {
  let x: number = 0;
  appendStringInfoChar(str, 40 /* '(' */);
  appendStringInfoChar(str, 98 /* 'b' */);
  x = -1;
  while ((x = bms_next_member(bms, x)) >= 0) {
    appendStringInfo(str, " %d", x);
  }
  appendStringInfoChar(str, 41 /* ')' */);
}

/** Print the value of a Datum given its type. */
export function outDatum(str: StringInfoData, value_in: Datum, typlen: number, typbyval: boolean): void {
  const value = [value_in];
  let length: number = 0;
  let s: Ptr = null;
  length = datumGetSize(value[0], typbyval, typlen);
  if (typbyval) {
    s = datumBytes(value[0], typlen);
    appendStringInfo(str, "%zu [ ", length);
    for (let i: number = 0; i < 8; i++) {
      appendStringInfo(str, "%d ", s.$m.i8[s.$o + i]);
    }
    appendStringInfoChar(str, 93 /* ']' */);
  } else {
    s = DatumGetPointer(value[0]);
    if (s === null) {
      appendStringInfoString(str, $("0 [ ]"));
    } else {
      appendStringInfo(str, "%zu [ ", length);
      for (let i: number = 0; i < length; i++) {
        appendStringInfo(str, "%d ", s.$m.i8[s.$o + i]);
      }
      appendStringInfoChar(str, 93 /* ']' */);
    }
  }
}

/**
 * Support functions for nodes with custom_read_write attribute or
 * special_read_write attribute
 */
export function _outConst(str: StringInfoData, node: Const): void {
  appendStringInfoString(str, $("CONST"));
  appendStringInfo(str, " :consttype %u", node.consttype);
  appendStringInfo(str, " :consttypmod %d", node.consttypmod);
  appendStringInfo(str, " :constcollid %u", node.constcollid);
  appendStringInfo(str, " :constlen %d", node.constlen);
  appendStringInfo(str, " :constbyval %s", node.constbyval ? $("true") : $("false"));
  appendStringInfo(str, " :constisnull %s", node.constisnull ? $("true") : $("false"));
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
  appendStringInfoString(str, $(" :constvalue "));
  if (node.constisnull) {
    appendStringInfoString(str, $("<>"));
  } else {
    outDatum(str, node.constvalue, node.constlen, node.constbyval);
  }
}

export function _outBoolExpr(str: StringInfoData, node: BoolExpr): void {
  let opstr: Ptr = null;
  appendStringInfoString(str, $("BOOLEXPR"));
  // do-it-yourself enum representation
  switch (node.boolop) {
    case AND_EXPR:
      opstr = $("and");
      break;
    case OR_EXPR:
      opstr = $("or");
      break;
    case NOT_EXPR:
      opstr = $("not");
      break;
  }
  appendStringInfoString(str, $(" :boolop "));
  outToken(str, opstr);
  appendStringInfoString(str, $(" :args ")), outNode(str, node.args);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outForeignKeyOptInfo(str: StringInfoData, node: ForeignKeyOptInfo): void {
  appendStringInfoString(str, $("FOREIGNKEYOPTINFO"));
  appendStringInfo(str, " :con_relid %u", node.con_relid);
  appendStringInfo(str, " :ref_relid %u", node.ref_relid);
  appendStringInfo(str, " :nkeys %d", node.nkeys);
  appendStringInfoString(str, $(" :conkey ")), writeAttrNumberCols(str, node.conkey, node.nkeys);
  appendStringInfoString(str, $(" :confkey ")), writeAttrNumberCols(str, node.confkey, node.nkeys);
  appendStringInfoString(str, $(" :conpfeqop ")), writeOidCols(str, node.conpfeqop, node.nkeys);
  appendStringInfo(str, " :nmatched_ec %d", node.nmatched_ec);
  appendStringInfo(str, " :nconst_ec %d", node.nconst_ec);
  appendStringInfo(str, " :nmatched_rcols %d", node.nmatched_rcols);
  appendStringInfo(str, " :nmatched_ri %d", node.nmatched_ri);
  // for compactness, just print the number of matches per column:
  appendStringInfoString(str, $(" :eclass"));
  for (let i: number = 0; i < node.nkeys; i++) {
    appendStringInfo(str, " %d", node.eclass[i] !== null);
  }
  appendStringInfoString(str, $(" :rinfos"));
  for (let i: number = 0; i < node.nkeys; i++) {
    appendStringInfo(str, " %d", list_length(node.rinfos[i]));
  }
}

export function _outEquivalenceClass(str: StringInfoData, node: EquivalenceClass): void {
  // To simplify reading, we just chase up to the topmost merged EC and
  // print that, without bothering to show the merge-ees separately.
  while (node.ec_merged) {
    node = node.ec_merged;
  }
  appendStringInfoString(str, $("EQUIVALENCECLASS"));
  appendStringInfoString(str, $(" :ec_opfamilies ")), outNode(str, node.ec_opfamilies);
  appendStringInfo(str, " :ec_collation %u", node.ec_collation);
  appendStringInfo(str, " :ec_childmembers_size %d", node.ec_childmembers_size);
  appendStringInfoString(str, $(" :ec_members ")), outNode(str, node.ec_members);
  appendStringInfoString(str, $(" :ec_childmembers ")), writeNodeArray(str, node.ec_childmembers, node.ec_childmembers_size);
  appendStringInfoString(str, $(" :ec_sources ")), outNode(str, node.ec_sources);
  // Only ec_derives_list is written; hash is not serialized.
  appendStringInfoString(str, $(" :ec_derives_list ")), outNode(str, node.ec_derives_list);
  appendStringInfoString(str, $(" :ec_relids ")), outBitmapset(str, node.ec_relids);
  appendStringInfo(str, " :ec_has_const %s", node.ec_has_const ? $("true") : $("false"));
  appendStringInfo(str, " :ec_has_volatile %s", node.ec_has_volatile ? $("true") : $("false"));
  appendStringInfo(str, " :ec_broken %s", node.ec_broken ? $("true") : $("false"));
  appendStringInfo(str, " :ec_sortref %u", node.ec_sortref);
  appendStringInfo(str, " :ec_min_security %u", node.ec_min_security);
  appendStringInfo(str, " :ec_max_security %u", node.ec_max_security);
}

export function _outExtensibleNode(str: StringInfoData, node: ExtensibleNode): void {
  let methods: ExtensibleNodeMethods = null;
  methods = GetExtensibleNodeMethods(node.extnodename, false);
  appendStringInfoString(str, $("EXTENSIBLENODE"));
  appendStringInfoString(str, $(" :extnodename ")), outToken(str, node.extnodename);
  // serialize the private fields
  methods.nodeOut(str, node);
}

export function _outRangeTblEntry(str: StringInfoData, node: RangeTblEntry): void {
  appendStringInfoString(str, $("RANGETBLENTRY"));
  appendStringInfoString(str, $(" :alias ")), outNode(str, node.alias);
  appendStringInfoString(str, $(" :eref ")), outNode(str, node.eref);
  appendStringInfo(str, " :rtekind %d", node.rtekind | 0);
  switch (node.rtekind) {
    case RTE_RELATION:
      appendStringInfo(str, " :relid %u", node.relid);
      appendStringInfo(str, " :inh %s", node.inh ? $("true") : $("false"));
      appendStringInfo(str, " :relkind "), outChar(str, node.relkind);
      appendStringInfo(str, " :rellockmode %d", node.rellockmode);
      appendStringInfo(str, " :perminfoindex %u", node.perminfoindex);
      appendStringInfoString(str, $(" :tablesample ")), outNode(str, node.tablesample);
      break;
    case RTE_SUBQUERY:
      appendStringInfoString(str, $(" :subquery ")), outNode(str, node.subquery);
      appendStringInfo(str, " :security_barrier %s", node.security_barrier ? $("true") : $("false"));
      // we re-use these RELATION fields, too:
      appendStringInfo(str, " :relid %u", node.relid);
      appendStringInfo(str, " :inh %s", node.inh ? $("true") : $("false"));
      appendStringInfo(str, " :relkind "), outChar(str, node.relkind);
      appendStringInfo(str, " :rellockmode %d", node.rellockmode);
      appendStringInfo(str, " :perminfoindex %u", node.perminfoindex);
      break;
    case RTE_JOIN:
      appendStringInfo(str, " :jointype %d", node.jointype | 0);
      appendStringInfo(str, " :joinmergedcols %d", node.joinmergedcols);
      appendStringInfoString(str, $(" :joinaliasvars ")), outNode(str, node.joinaliasvars);
      appendStringInfoString(str, $(" :joinleftcols ")), outNode(str, node.joinleftcols);
      appendStringInfoString(str, $(" :joinrightcols ")), outNode(str, node.joinrightcols);
      appendStringInfoString(str, $(" :join_using_alias ")), outNode(str, node.join_using_alias);
      break;
    case RTE_FUNCTION:
      appendStringInfoString(str, $(" :functions ")), outNode(str, node.functions);
      appendStringInfo(str, " :funcordinality %s", node.funcordinality ? $("true") : $("false"));
      break;
    case RTE_TABLEFUNC:
      appendStringInfoString(str, $(" :tablefunc ")), outNode(str, node.tablefunc);
      break;
    case RTE_VALUES:
      appendStringInfoString(str, $(" :values_lists ")), outNode(str, node.values_lists);
      appendStringInfoString(str, $(" :coltypes ")), outNode(str, node.coltypes);
      appendStringInfoString(str, $(" :coltypmods ")), outNode(str, node.coltypmods);
      appendStringInfoString(str, $(" :colcollations ")), outNode(str, node.colcollations);
      break;
    case RTE_CTE:
      appendStringInfoString(str, $(" :ctename ")), outToken(str, node.ctename);
      appendStringInfo(str, " :ctelevelsup %u", node.ctelevelsup);
      appendStringInfo(str, " :self_reference %s", node.self_reference ? $("true") : $("false"));
      appendStringInfoString(str, $(" :coltypes ")), outNode(str, node.coltypes);
      appendStringInfoString(str, $(" :coltypmods ")), outNode(str, node.coltypmods);
      appendStringInfoString(str, $(" :colcollations ")), outNode(str, node.colcollations);
      break;
    case RTE_NAMEDTUPLESTORE:
      appendStringInfoString(str, $(" :enrname ")), outToken(str, node.enrname);
      appendStringInfo(str, " :enrtuples "), outDouble(str, node.enrtuples);
      appendStringInfoString(str, $(" :coltypes ")), outNode(str, node.coltypes);
      appendStringInfoString(str, $(" :coltypmods ")), outNode(str, node.coltypmods);
      appendStringInfoString(str, $(" :colcollations ")), outNode(str, node.colcollations);
      // we re-use these RELATION fields, too:
      appendStringInfo(str, " :relid %u", node.relid);
      break;
    case RTE_RESULT:
      // no extra fields
      break;
    case RTE_GROUP:
      appendStringInfoString(str, $(" :groupexprs ")), outNode(str, node.groupexprs);
      break;
    default:
      throw elog(21, $c, 575, '_outRangeTblEntry')("unrecognized RTE kind: %d", node.rtekind | 0);
      break;
  }
  appendStringInfo(str, " :lateral %s", node.lateral ? $("true") : $("false"));
  appendStringInfo(str, " :inFromCl %s", node.inFromCl ? $("true") : $("false"));
  appendStringInfoString(str, $(" :securityQuals ")), outNode(str, node.securityQuals);
}

export function _outA_Expr(str: StringInfoData, node: A_Expr): void {
  appendStringInfoString(str, $("A_EXPR"));
  switch (node.kind) {
    case AEXPR_OP:
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_OP_ANY:
      appendStringInfoString(str, $(" ANY"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_OP_ALL:
      appendStringInfoString(str, $(" ALL"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_DISTINCT:
      appendStringInfoString(str, $(" DISTINCT"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_NOT_DISTINCT:
      appendStringInfoString(str, $(" NOT_DISTINCT"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_NULLIF:
      appendStringInfoString(str, $(" NULLIF"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_IN:
      appendStringInfoString(str, $(" IN"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_LIKE:
      appendStringInfoString(str, $(" LIKE"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_ILIKE:
      appendStringInfoString(str, $(" ILIKE"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_SIMILAR:
      appendStringInfoString(str, $(" SIMILAR"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_BETWEEN:
      appendStringInfoString(str, $(" BETWEEN"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_NOT_BETWEEN:
      appendStringInfoString(str, $(" NOT_BETWEEN"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_BETWEEN_SYM:
      appendStringInfoString(str, $(" BETWEEN_SYM"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    case AEXPR_NOT_BETWEEN_SYM:
      appendStringInfoString(str, $(" NOT_BETWEEN_SYM"));
      appendStringInfoString(str, $(" :name ")), outNode(str, node.name);
      break;
    default:
      throw elog(21, $c, 647, '_outA_Expr')("unrecognized A_Expr_Kind: %d", node.kind | 0);
      break;
  }
  appendStringInfoString(str, $(" :lexpr ")), outNode(str, node.lexpr);
  appendStringInfoString(str, $(" :rexpr ")), outNode(str, node.rexpr);
  appendStringInfo(str, " :rexpr_list_start %d", write_location_fields ? node.rexpr_list_start : -1);
  appendStringInfo(str, " :rexpr_list_end %d", write_location_fields ? node.rexpr_list_end : -1);
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

export function _outInteger(str: StringInfoData, node: Integer): void {
  appendStringInfo(str, "%d", node.ival);
}

export function _outFloat(str: StringInfoData, node: Float): void {
  // We assume the value is a valid numeric literal and so does not need
  // quoting.
  appendStringInfoString(str, node.fval);
}

export function _outBoolean(str: StringInfoData, node: Boolean): void {
  appendStringInfoString(str, node.boolval ? $("true") : $("false"));
}

export function _outString(str: StringInfoData, node: String): void {
  // We use outToken to provide escaping of the string's content, but we
  // don't want it to convert an empty string to '""', because we're putting
  // double quotes around the string already.
  appendStringInfoChar(str, 34 /* '"' */);
  if (node.sval.$i8(0) !== 0 /* \x0 */) {
    outToken(str, node.sval);
  }
  appendStringInfoChar(str, 34 /* '"' */);
}

export function _outBitString(str: StringInfoData, node: BitString): void {
  // The lexer will always produce a string starting with 'b' or 'x'.  There
  // might be characters following that that need escaping, but outToken
  // won't escape the 'b' or 'x'.  This is relied on by nodeTokenType.
  outToken(str, node.bsval);
}

export function _outA_Const(str: StringInfoData, node: A_Const): void {
  appendStringInfoString(str, $("A_CONST"));
  if (node.isnull) {
    appendStringInfoString(str, $(" NULL"));
  } else {
    appendStringInfoString(str, $(" :val "));
    outNode(str, node.val);
  }
  appendStringInfo(str, " :location %d", write_location_fields ? node.location : -1);
}

/**
 * outNode -
 *   converts a Node into ascii string and append it to 'str'
 */
export function outNode(str: StringInfoData, obj: any): void {
  // Guard against stack overflow due to overly complex expressions
  check_stack_depth();
  if (obj === null) {
    appendStringInfoString(str, $("<>"));
  } else if (obj.type === T_List || obj.type === T_IntList || obj.type === T_OidList || obj.type === T_XidList) {
    _outList(str, obj);
  // nodeRead does not want to see { } around these!
  } else if (obj.type === T_Integer) {
    _outInteger(str, obj);
  } else if (obj.type === T_Float) {
    _outFloat(str, obj);
  } else if (obj.type === T_Boolean) {
    _outBoolean(str, obj);
  } else if (obj.type === T_String) {
    _outString(str, obj);
  } else if (obj.type === T_BitString) {
    _outBitString(str, obj);
  } else if (obj.type === T_Bitmapset) {
    outBitmapset(str, obj);
  } else {
    appendStringInfoChar(str, 123 /* '{' */);
    switch (obj.type) {
      case T_Alias:
        _outAlias(str, obj);
        break;
      case T_RangeVar:
        _outRangeVar(str, obj);
        break;
      case T_TableFunc:
        _outTableFunc(str, obj);
        break;
      case T_IntoClause:
        _outIntoClause(str, obj);
        break;
      case T_Var:
        _outVar(str, obj);
        break;
      case T_Const:
        _outConst(str, obj);
        break;
      case T_Param:
        _outParam(str, obj);
        break;
      case T_Aggref:
        _outAggref(str, obj);
        break;
      case T_GroupingFunc:
        _outGroupingFunc(str, obj);
        break;
      case T_WindowFunc:
        _outWindowFunc(str, obj);
        break;
      case T_WindowFuncRunCondition:
        _outWindowFuncRunCondition(str, obj);
        break;
      case T_MergeSupportFunc:
        _outMergeSupportFunc(str, obj);
        break;
      case T_SubscriptingRef:
        _outSubscriptingRef(str, obj);
        break;
      case T_FuncExpr:
        _outFuncExpr(str, obj);
        break;
      case T_NamedArgExpr:
        _outNamedArgExpr(str, obj);
        break;
      case T_OpExpr:
        _outOpExpr(str, obj);
        break;
      case T_DistinctExpr:
        _outDistinctExpr(str, obj);
        break;
      case T_NullIfExpr:
        _outNullIfExpr(str, obj);
        break;
      case T_ScalarArrayOpExpr:
        _outScalarArrayOpExpr(str, obj);
        break;
      case T_BoolExpr:
        _outBoolExpr(str, obj);
        break;
      case T_SubLink:
        _outSubLink(str, obj);
        break;
      case T_SubPlan:
        _outSubPlan(str, obj);
        break;
      case T_AlternativeSubPlan:
        _outAlternativeSubPlan(str, obj);
        break;
      case T_FieldSelect:
        _outFieldSelect(str, obj);
        break;
      case T_FieldStore:
        _outFieldStore(str, obj);
        break;
      case T_RelabelType:
        _outRelabelType(str, obj);
        break;
      case T_CoerceViaIO:
        _outCoerceViaIO(str, obj);
        break;
      case T_ArrayCoerceExpr:
        _outArrayCoerceExpr(str, obj);
        break;
      case T_ConvertRowtypeExpr:
        _outConvertRowtypeExpr(str, obj);
        break;
      case T_CollateExpr:
        _outCollateExpr(str, obj);
        break;
      case T_CaseExpr:
        _outCaseExpr(str, obj);
        break;
      case T_CaseWhen:
        _outCaseWhen(str, obj);
        break;
      case T_CaseTestExpr:
        _outCaseTestExpr(str, obj);
        break;
      case T_ArrayExpr:
        _outArrayExpr(str, obj);
        break;
      case T_RowExpr:
        _outRowExpr(str, obj);
        break;
      case T_RowCompareExpr:
        _outRowCompareExpr(str, obj);
        break;
      case T_CoalesceExpr:
        _outCoalesceExpr(str, obj);
        break;
      case T_MinMaxExpr:
        _outMinMaxExpr(str, obj);
        break;
      case T_SQLValueFunction:
        _outSQLValueFunction(str, obj);
        break;
      case T_XmlExpr:
        _outXmlExpr(str, obj);
        break;
      case T_JsonFormat:
        _outJsonFormat(str, obj);
        break;
      case T_JsonReturning:
        _outJsonReturning(str, obj);
        break;
      case T_JsonValueExpr:
        _outJsonValueExpr(str, obj);
        break;
      case T_JsonConstructorExpr:
        _outJsonConstructorExpr(str, obj);
        break;
      case T_JsonIsPredicate:
        _outJsonIsPredicate(str, obj);
        break;
      case T_JsonBehavior:
        _outJsonBehavior(str, obj);
        break;
      case T_JsonExpr:
        _outJsonExpr(str, obj);
        break;
      case T_JsonTablePath:
        _outJsonTablePath(str, obj);
        break;
      case T_JsonTablePathScan:
        _outJsonTablePathScan(str, obj);
        break;
      case T_JsonTableSiblingJoin:
        _outJsonTableSiblingJoin(str, obj);
        break;
      case T_NullTest:
        _outNullTest(str, obj);
        break;
      case T_BooleanTest:
        _outBooleanTest(str, obj);
        break;
      case T_MergeAction:
        _outMergeAction(str, obj);
        break;
      case T_CoerceToDomain:
        _outCoerceToDomain(str, obj);
        break;
      case T_CoerceToDomainValue:
        _outCoerceToDomainValue(str, obj);
        break;
      case T_SetToDefault:
        _outSetToDefault(str, obj);
        break;
      case T_CurrentOfExpr:
        _outCurrentOfExpr(str, obj);
        break;
      case T_NextValueExpr:
        _outNextValueExpr(str, obj);
        break;
      case T_InferenceElem:
        _outInferenceElem(str, obj);
        break;
      case T_ReturningExpr:
        _outReturningExpr(str, obj);
        break;
      case T_TargetEntry:
        _outTargetEntry(str, obj);
        break;
      case T_RangeTblRef:
        _outRangeTblRef(str, obj);
        break;
      case T_JoinExpr:
        _outJoinExpr(str, obj);
        break;
      case T_FromExpr:
        _outFromExpr(str, obj);
        break;
      case T_OnConflictExpr:
        _outOnConflictExpr(str, obj);
        break;
      case T_Query:
        _outQuery(str, obj);
        break;
      case T_TypeName:
        _outTypeName(str, obj);
        break;
      case T_ColumnRef:
        _outColumnRef(str, obj);
        break;
      case T_ParamRef:
        _outParamRef(str, obj);
        break;
      case T_A_Expr:
        _outA_Expr(str, obj);
        break;
      case T_A_Const:
        _outA_Const(str, obj);
        break;
      case T_TypeCast:
        _outTypeCast(str, obj);
        break;
      case T_CollateClause:
        _outCollateClause(str, obj);
        break;
      case T_RoleSpec:
        _outRoleSpec(str, obj);
        break;
      case T_FuncCall:
        _outFuncCall(str, obj);
        break;
      case T_A_Star:
        _outA_Star(str, obj);
        break;
      case T_A_Indices:
        _outA_Indices(str, obj);
        break;
      case T_A_Indirection:
        _outA_Indirection(str, obj);
        break;
      case T_A_ArrayExpr:
        _outA_ArrayExpr(str, obj);
        break;
      case T_ResTarget:
        _outResTarget(str, obj);
        break;
      case T_MultiAssignRef:
        _outMultiAssignRef(str, obj);
        break;
      case T_SortBy:
        _outSortBy(str, obj);
        break;
      case T_WindowDef:
        _outWindowDef(str, obj);
        break;
      case T_RangeSubselect:
        _outRangeSubselect(str, obj);
        break;
      case T_RangeFunction:
        _outRangeFunction(str, obj);
        break;
      case T_RangeTableFunc:
        _outRangeTableFunc(str, obj);
        break;
      case T_RangeTableFuncCol:
        _outRangeTableFuncCol(str, obj);
        break;
      case T_RangeTableSample:
        _outRangeTableSample(str, obj);
        break;
      case T_ColumnDef:
        _outColumnDef(str, obj);
        break;
      case T_TableLikeClause:
        _outTableLikeClause(str, obj);
        break;
      case T_IndexElem:
        _outIndexElem(str, obj);
        break;
      case T_DefElem:
        _outDefElem(str, obj);
        break;
      case T_LockingClause:
        _outLockingClause(str, obj);
        break;
      case T_XmlSerialize:
        _outXmlSerialize(str, obj);
        break;
      case T_PartitionElem:
        _outPartitionElem(str, obj);
        break;
      case T_PartitionSpec:
        _outPartitionSpec(str, obj);
        break;
      case T_PartitionBoundSpec:
        _outPartitionBoundSpec(str, obj);
        break;
      case T_PartitionRangeDatum:
        _outPartitionRangeDatum(str, obj);
        break;
      case T_PartitionCmd:
        _outPartitionCmd(str, obj);
        break;
      case T_RangeTblEntry:
        _outRangeTblEntry(str, obj);
        break;
      case T_RTEPermissionInfo:
        _outRTEPermissionInfo(str, obj);
        break;
      case T_RangeTblFunction:
        _outRangeTblFunction(str, obj);
        break;
      case T_TableSampleClause:
        _outTableSampleClause(str, obj);
        break;
      case T_WithCheckOption:
        _outWithCheckOption(str, obj);
        break;
      case T_SortGroupClause:
        _outSortGroupClause(str, obj);
        break;
      case T_GroupingSet:
        _outGroupingSet(str, obj);
        break;
      case T_WindowClause:
        _outWindowClause(str, obj);
        break;
      case T_RowMarkClause:
        _outRowMarkClause(str, obj);
        break;
      case T_WithClause:
        _outWithClause(str, obj);
        break;
      case T_InferClause:
        _outInferClause(str, obj);
        break;
      case T_OnConflictClause:
        _outOnConflictClause(str, obj);
        break;
      case T_CTESearchClause:
        _outCTESearchClause(str, obj);
        break;
      case T_CTECycleClause:
        _outCTECycleClause(str, obj);
        break;
      case T_CommonTableExpr:
        _outCommonTableExpr(str, obj);
        break;
      case T_MergeWhenClause:
        _outMergeWhenClause(str, obj);
        break;
      case T_ReturningOption:
        _outReturningOption(str, obj);
        break;
      case T_ReturningClause:
        _outReturningClause(str, obj);
        break;
      case T_TriggerTransition:
        _outTriggerTransition(str, obj);
        break;
      case T_JsonOutput:
        _outJsonOutput(str, obj);
        break;
      case T_JsonArgument:
        _outJsonArgument(str, obj);
        break;
      case T_JsonFuncExpr:
        _outJsonFuncExpr(str, obj);
        break;
      case T_JsonTablePathSpec:
        _outJsonTablePathSpec(str, obj);
        break;
      case T_JsonTable:
        _outJsonTable(str, obj);
        break;
      case T_JsonTableColumn:
        _outJsonTableColumn(str, obj);
        break;
      case T_JsonKeyValue:
        _outJsonKeyValue(str, obj);
        break;
      case T_JsonParseExpr:
        _outJsonParseExpr(str, obj);
        break;
      case T_JsonScalarExpr:
        _outJsonScalarExpr(str, obj);
        break;
      case T_JsonSerializeExpr:
        _outJsonSerializeExpr(str, obj);
        break;
      case T_JsonObjectConstructor:
        _outJsonObjectConstructor(str, obj);
        break;
      case T_JsonArrayConstructor:
        _outJsonArrayConstructor(str, obj);
        break;
      case T_JsonArrayQueryConstructor:
        _outJsonArrayQueryConstructor(str, obj);
        break;
      case T_JsonAggConstructor:
        _outJsonAggConstructor(str, obj);
        break;
      case T_JsonObjectAgg:
        _outJsonObjectAgg(str, obj);
        break;
      case T_JsonArrayAgg:
        _outJsonArrayAgg(str, obj);
        break;
      case T_RawStmt:
        _outRawStmt(str, obj);
        break;
      case T_InsertStmt:
        _outInsertStmt(str, obj);
        break;
      case T_DeleteStmt:
        _outDeleteStmt(str, obj);
        break;
      case T_UpdateStmt:
        _outUpdateStmt(str, obj);
        break;
      case T_MergeStmt:
        _outMergeStmt(str, obj);
        break;
      case T_SelectStmt:
        _outSelectStmt(str, obj);
        break;
      case T_SetOperationStmt:
        _outSetOperationStmt(str, obj);
        break;
      case T_ReturnStmt:
        _outReturnStmt(str, obj);
        break;
      case T_PLAssignStmt:
        _outPLAssignStmt(str, obj);
        break;
      case T_CreateSchemaStmt:
        _outCreateSchemaStmt(str, obj);
        break;
      case T_AlterTableStmt:
        _outAlterTableStmt(str, obj);
        break;
      case T_AlterTableCmd:
        _outAlterTableCmd(str, obj);
        break;
      case T_ATAlterConstraint:
        _outATAlterConstraint(str, obj);
        break;
      case T_ReplicaIdentityStmt:
        _outReplicaIdentityStmt(str, obj);
        break;
      case T_AlterCollationStmt:
        _outAlterCollationStmt(str, obj);
        break;
      case T_AlterDomainStmt:
        _outAlterDomainStmt(str, obj);
        break;
      case T_GrantStmt:
        _outGrantStmt(str, obj);
        break;
      case T_ObjectWithArgs:
        _outObjectWithArgs(str, obj);
        break;
      case T_AccessPriv:
        _outAccessPriv(str, obj);
        break;
      case T_GrantRoleStmt:
        _outGrantRoleStmt(str, obj);
        break;
      case T_AlterDefaultPrivilegesStmt:
        _outAlterDefaultPrivilegesStmt(str, obj);
        break;
      case T_CopyStmt:
        _outCopyStmt(str, obj);
        break;
      case T_VariableSetStmt:
        _outVariableSetStmt(str, obj);
        break;
      case T_VariableShowStmt:
        _outVariableShowStmt(str, obj);
        break;
      case T_CreateStmt:
        _outCreateStmt(str, obj);
        break;
      case T_Constraint:
        _outConstraint(str, obj);
        break;
      case T_CreateTableSpaceStmt:
        _outCreateTableSpaceStmt(str, obj);
        break;
      case T_DropTableSpaceStmt:
        _outDropTableSpaceStmt(str, obj);
        break;
      case T_AlterTableSpaceOptionsStmt:
        _outAlterTableSpaceOptionsStmt(str, obj);
        break;
      case T_AlterTableMoveAllStmt:
        _outAlterTableMoveAllStmt(str, obj);
        break;
      case T_CreateExtensionStmt:
        _outCreateExtensionStmt(str, obj);
        break;
      case T_AlterExtensionStmt:
        _outAlterExtensionStmt(str, obj);
        break;
      case T_AlterExtensionContentsStmt:
        _outAlterExtensionContentsStmt(str, obj);
        break;
      case T_CreateFdwStmt:
        _outCreateFdwStmt(str, obj);
        break;
      case T_AlterFdwStmt:
        _outAlterFdwStmt(str, obj);
        break;
      case T_CreateForeignServerStmt:
        _outCreateForeignServerStmt(str, obj);
        break;
      case T_AlterForeignServerStmt:
        _outAlterForeignServerStmt(str, obj);
        break;
      case T_CreateForeignTableStmt:
        _outCreateForeignTableStmt(str, obj);
        break;
      case T_CreateUserMappingStmt:
        _outCreateUserMappingStmt(str, obj);
        break;
      case T_AlterUserMappingStmt:
        _outAlterUserMappingStmt(str, obj);
        break;
      case T_DropUserMappingStmt:
        _outDropUserMappingStmt(str, obj);
        break;
      case T_ImportForeignSchemaStmt:
        _outImportForeignSchemaStmt(str, obj);
        break;
      case T_CreatePolicyStmt:
        _outCreatePolicyStmt(str, obj);
        break;
      case T_AlterPolicyStmt:
        _outAlterPolicyStmt(str, obj);
        break;
      case T_CreateAmStmt:
        _outCreateAmStmt(str, obj);
        break;
      case T_CreateTrigStmt:
        _outCreateTrigStmt(str, obj);
        break;
      case T_CreateEventTrigStmt:
        _outCreateEventTrigStmt(str, obj);
        break;
      case T_AlterEventTrigStmt:
        _outAlterEventTrigStmt(str, obj);
        break;
      case T_CreatePLangStmt:
        _outCreatePLangStmt(str, obj);
        break;
      case T_CreateRoleStmt:
        _outCreateRoleStmt(str, obj);
        break;
      case T_AlterRoleStmt:
        _outAlterRoleStmt(str, obj);
        break;
      case T_AlterRoleSetStmt:
        _outAlterRoleSetStmt(str, obj);
        break;
      case T_DropRoleStmt:
        _outDropRoleStmt(str, obj);
        break;
      case T_CreateSeqStmt:
        _outCreateSeqStmt(str, obj);
        break;
      case T_AlterSeqStmt:
        _outAlterSeqStmt(str, obj);
        break;
      case T_DefineStmt:
        _outDefineStmt(str, obj);
        break;
      case T_CreateDomainStmt:
        _outCreateDomainStmt(str, obj);
        break;
      case T_CreateOpClassStmt:
        _outCreateOpClassStmt(str, obj);
        break;
      case T_CreateOpClassItem:
        _outCreateOpClassItem(str, obj);
        break;
      case T_CreateOpFamilyStmt:
        _outCreateOpFamilyStmt(str, obj);
        break;
      case T_AlterOpFamilyStmt:
        _outAlterOpFamilyStmt(str, obj);
        break;
      case T_DropStmt:
        _outDropStmt(str, obj);
        break;
      case T_TruncateStmt:
        _outTruncateStmt(str, obj);
        break;
      case T_CommentStmt:
        _outCommentStmt(str, obj);
        break;
      case T_SecLabelStmt:
        _outSecLabelStmt(str, obj);
        break;
      case T_DeclareCursorStmt:
        _outDeclareCursorStmt(str, obj);
        break;
      case T_ClosePortalStmt:
        _outClosePortalStmt(str, obj);
        break;
      case T_FetchStmt:
        _outFetchStmt(str, obj);
        break;
      case T_IndexStmt:
        _outIndexStmt(str, obj);
        break;
      case T_CreateStatsStmt:
        _outCreateStatsStmt(str, obj);
        break;
      case T_StatsElem:
        _outStatsElem(str, obj);
        break;
      case T_AlterStatsStmt:
        _outAlterStatsStmt(str, obj);
        break;
      case T_CreateFunctionStmt:
        _outCreateFunctionStmt(str, obj);
        break;
      case T_FunctionParameter:
        _outFunctionParameter(str, obj);
        break;
      case T_AlterFunctionStmt:
        _outAlterFunctionStmt(str, obj);
        break;
      case T_DoStmt:
        _outDoStmt(str, obj);
        break;
      case T_CallStmt:
        _outCallStmt(str, obj);
        break;
      case T_RenameStmt:
        _outRenameStmt(str, obj);
        break;
      case T_AlterObjectDependsStmt:
        _outAlterObjectDependsStmt(str, obj);
        break;
      case T_AlterObjectSchemaStmt:
        _outAlterObjectSchemaStmt(str, obj);
        break;
      case T_AlterOwnerStmt:
        _outAlterOwnerStmt(str, obj);
        break;
      case T_AlterOperatorStmt:
        _outAlterOperatorStmt(str, obj);
        break;
      case T_AlterTypeStmt:
        _outAlterTypeStmt(str, obj);
        break;
      case T_RuleStmt:
        _outRuleStmt(str, obj);
        break;
      case T_NotifyStmt:
        _outNotifyStmt(str, obj);
        break;
      case T_ListenStmt:
        _outListenStmt(str, obj);
        break;
      case T_UnlistenStmt:
        _outUnlistenStmt(str, obj);
        break;
      case T_TransactionStmt:
        _outTransactionStmt(str, obj);
        break;
      case T_CompositeTypeStmt:
        _outCompositeTypeStmt(str, obj);
        break;
      case T_CreateEnumStmt:
        _outCreateEnumStmt(str, obj);
        break;
      case T_CreateRangeStmt:
        _outCreateRangeStmt(str, obj);
        break;
      case T_AlterEnumStmt:
        _outAlterEnumStmt(str, obj);
        break;
      case T_ViewStmt:
        _outViewStmt(str, obj);
        break;
      case T_LoadStmt:
        _outLoadStmt(str, obj);
        break;
      case T_CreatedbStmt:
        _outCreatedbStmt(str, obj);
        break;
      case T_AlterDatabaseStmt:
        _outAlterDatabaseStmt(str, obj);
        break;
      case T_AlterDatabaseRefreshCollStmt:
        _outAlterDatabaseRefreshCollStmt(str, obj);
        break;
      case T_AlterDatabaseSetStmt:
        _outAlterDatabaseSetStmt(str, obj);
        break;
      case T_DropdbStmt:
        _outDropdbStmt(str, obj);
        break;
      case T_AlterSystemStmt:
        _outAlterSystemStmt(str, obj);
        break;
      case T_VacuumStmt:
        _outVacuumStmt(str, obj);
        break;
      case T_VacuumRelation:
        _outVacuumRelation(str, obj);
        break;
      case T_RepackStmt:
        _outRepackStmt(str, obj);
        break;
      case T_ExplainStmt:
        _outExplainStmt(str, obj);
        break;
      case T_CreateTableAsStmt:
        _outCreateTableAsStmt(str, obj);
        break;
      case T_RefreshMatViewStmt:
        _outRefreshMatViewStmt(str, obj);
        break;
      case T_CheckPointStmt:
        _outCheckPointStmt(str, obj);
        break;
      case T_DiscardStmt:
        _outDiscardStmt(str, obj);
        break;
      case T_LockStmt:
        _outLockStmt(str, obj);
        break;
      case T_ConstraintsSetStmt:
        _outConstraintsSetStmt(str, obj);
        break;
      case T_ReindexStmt:
        _outReindexStmt(str, obj);
        break;
      case T_CreateConversionStmt:
        _outCreateConversionStmt(str, obj);
        break;
      case T_CreateCastStmt:
        _outCreateCastStmt(str, obj);
        break;
      case T_CreateTransformStmt:
        // This should be an ERROR, but it's too useful to be able to
        // dump structures that outNode only understands part of.
        _outCreateTransformStmt(str, obj);
        break;
      case T_PrepareStmt:
        _outPrepareStmt(str, obj);
        break;
      case T_ExecuteStmt:
        _outExecuteStmt(str, obj);
        break;
      case T_DeallocateStmt:
        _outDeallocateStmt(str, obj);
        break;
      case T_DropOwnedStmt:
        // nodeToString -
        //    returns the ascii representation of the Node as a palloc'd string
        //
        // write_loc_fields determines whether location fields are output with their
        // actual value rather than -1.  The actual value can be useful for debugging,
        // but for most uses, the actual value is not useful, since the original query
        // string is no longer available.
        _outDropOwnedStmt(str, obj);
        break;
      case T_ReassignOwnedStmt:
        _outReassignOwnedStmt(str, obj);
        break;
      case T_AlterTSDictionaryStmt:
        _outAlterTSDictionaryStmt(str, obj);
        break;
      case T_AlterTSConfigurationStmt:
        _outAlterTSConfigurationStmt(str, obj);
        break;
      case T_PublicationTable:
        _outPublicationTable(str, obj);
        break;
      case T_PublicationObjSpec:
        _outPublicationObjSpec(str, obj);
        break;
      case T_PublicationAllObjSpec: // see stringinfo.h for an explanation of this maneuver
        _outPublicationAllObjSpec(str, obj);
        break;
      case T_CreatePublicationStmt:
        _outCreatePublicationStmt(str, obj);
        break;
      case T_AlterPublicationStmt:
        _outAlterPublicationStmt(str, obj);
        break;
      case T_CreateSubscriptionStmt:
        // Externally visible entry points
        _outCreateSubscriptionStmt(str, obj);
        break;
      case T_AlterSubscriptionStmt:
        _outAlterSubscriptionStmt(str, obj);
        break;
      case T_DropSubscriptionStmt:
        _outDropSubscriptionStmt(str, obj);
        break;
      case T_WaitStmt:
        _outWaitStmt(str, obj);
        break;
      case T_PlannerGlobal:
        _outPlannerGlobal(str, obj);
        break;
      case T_PlannerInfo:
        _outPlannerInfo(str, obj);
        // bmsToString -
        //    returns the ascii representation of the Bitmapset as a palloc'd string
        break;
      case T_RelOptInfo:
        _outRelOptInfo(str, obj);
        break;
      case T_RelAggInfo:
        _outRelAggInfo(str, obj);
        break;
      case T_IndexOptInfo:
        _outIndexOptInfo(str, obj); // see stringinfo.h for an explanation of this maneuver
        break;
      case T_ForeignKeyOptInfo:
        _outForeignKeyOptInfo(str, obj);
        break;
      case T_StatisticExtInfo:
        _outStatisticExtInfo(str, obj);
        break;
      case T_JoinDomain:
        _outJoinDomain(str, obj);
        break;
      case T_EquivalenceClass:
        _outEquivalenceClass(str, obj);
        break;
      case T_EquivalenceMember:
        _outEquivalenceMember(str, obj);
        break;
      case T_PathKey:
        _outPathKey(str, obj);
        break;
      case T_GroupByOrdering:
        _outGroupByOrdering(str, obj);
        break;
      case T_PathTarget:
        _outPathTarget(str, obj);
        break;
      case T_ParamPathInfo:
        _outParamPathInfo(str, obj);
        break;
      case T_Path:
        _outPath(str, obj);
        break;
      case T_IndexPath:
        _outIndexPath(str, obj);
        break;
      case T_IndexClause:
        _outIndexClause(str, obj);
        break;
      case T_BitmapHeapPath:
        _outBitmapHeapPath(str, obj);
        break;
      case T_BitmapAndPath:
        _outBitmapAndPath(str, obj);
        break;
      case T_BitmapOrPath:
        _outBitmapOrPath(str, obj);
        break;
      case T_TidPath:
        _outTidPath(str, obj);
        break;
      case T_TidRangePath:
        _outTidRangePath(str, obj);
        break;
      case T_SubqueryScanPath:
        _outSubqueryScanPath(str, obj);
        break;
      case T_ForeignPath:
        _outForeignPath(str, obj);
        break;
      case T_CustomPath:
        _outCustomPath(str, obj);
        break;
      case T_AppendPath:
        _outAppendPath(str, obj);
        break;
      case T_MergeAppendPath:
        _outMergeAppendPath(str, obj);
        break;
      case T_GroupResultPath:
        _outGroupResultPath(str, obj);
        break;
      case T_MaterialPath:
        _outMaterialPath(str, obj);
        break;
      case T_MemoizePath:
        _outMemoizePath(str, obj);
        break;
      case T_GatherPath:
        _outGatherPath(str, obj);
        break;
      case T_GatherMergePath:
        _outGatherMergePath(str, obj);
        break;
      case T_NestPath:
        _outNestPath(str, obj);
        break;
      case T_MergePath:
        _outMergePath(str, obj);
        break;
      case T_HashPath:
        _outHashPath(str, obj);
        break;
      case T_ProjectionPath:
        _outProjectionPath(str, obj);
        break;
      case T_ProjectSetPath:
        _outProjectSetPath(str, obj);
        break;
      case T_SortPath:
        _outSortPath(str, obj);
        break;
      case T_IncrementalSortPath:
        _outIncrementalSortPath(str, obj);
        break;
      case T_GroupPath:
        _outGroupPath(str, obj);
        break;
      case T_UniquePath:
        _outUniquePath(str, obj);
        break;
      case T_AggPath:
        _outAggPath(str, obj);
        break;
      case T_GroupingSetData:
        _outGroupingSetData(str, obj);
        break;
      case T_RollupData:
        _outRollupData(str, obj);
        break;
      case T_GroupingSetsPath:
        _outGroupingSetsPath(str, obj);
        break;
      case T_MinMaxAggPath:
        _outMinMaxAggPath(str, obj);
        break;
      case T_WindowAggPath:
        _outWindowAggPath(str, obj);
        break;
      case T_SetOpPath:
        _outSetOpPath(str, obj);
        break;
      case T_RecursiveUnionPath:
        _outRecursiveUnionPath(str, obj);
        break;
      case T_LockRowsPath:
        _outLockRowsPath(str, obj);
        break;
      case T_ModifyTablePath:
        _outModifyTablePath(str, obj);
        break;
      case T_LimitPath:
        _outLimitPath(str, obj);
        break;
      case T_RestrictInfo:
        _outRestrictInfo(str, obj);
        break;
      case T_PlaceHolderVar:
        _outPlaceHolderVar(str, obj);
        break;
      case T_SpecialJoinInfo:
        _outSpecialJoinInfo(str, obj);
        break;
      case T_OuterJoinClauseInfo:
        _outOuterJoinClauseInfo(str, obj);
        break;
      case T_AppendRelInfo:
        _outAppendRelInfo(str, obj);
        break;
      case T_RowIdentityVarInfo:
        _outRowIdentityVarInfo(str, obj);
        break;
      case T_PlaceHolderInfo:
        _outPlaceHolderInfo(str, obj);
        break;
      case T_MinMaxAggInfo:
        _outMinMaxAggInfo(str, obj);
        break;
      case T_AggClauseInfo:
        _outAggClauseInfo(str, obj);
        break;
      case T_GroupingExprInfo:
        _outGroupingExprInfo(str, obj);
        break;
      case T_PlannerParamItem:
        _outPlannerParamItem(str, obj);
        break;
      case T_AggInfo:
        _outAggInfo(str, obj);
        break;
      case T_AggTransInfo:
        _outAggTransInfo(str, obj);
        break;
      case T_UniqueRelInfo:
        _outUniqueRelInfo(str, obj);
        break;
      case T_PlannedStmt:
        _outPlannedStmt(str, obj);
        break;
      case T_Result:
        _outResult(str, obj);
        break;
      case T_ProjectSet:
        _outProjectSet(str, obj);
        break;
      case T_ModifyTable:
        _outModifyTable(str, obj);
        break;
      case T_Append:
        _outAppend(str, obj);
        break;
      case T_MergeAppend:
        _outMergeAppend(str, obj);
        break;
      case T_RecursiveUnion:
        _outRecursiveUnion(str, obj);
        break;
      case T_BitmapAnd:
        _outBitmapAnd(str, obj);
        break;
      case T_BitmapOr:
        _outBitmapOr(str, obj);
        break;
      case T_SeqScan:
        _outSeqScan(str, obj);
        break;
      case T_SampleScan:
        _outSampleScan(str, obj);
        break;
      case T_IndexScan:
        _outIndexScan(str, obj);
        break;
      case T_IndexOnlyScan:
        _outIndexOnlyScan(str, obj);
        break;
      case T_BitmapIndexScan:
        _outBitmapIndexScan(str, obj);
        break;
      case T_BitmapHeapScan:
        _outBitmapHeapScan(str, obj);
        break;
      case T_TidScan:
        _outTidScan(str, obj);
        break;
      case T_TidRangeScan:
        _outTidRangeScan(str, obj);
        break;
      case T_SubqueryScan:
        _outSubqueryScan(str, obj);
        break;
      case T_FunctionScan:
        _outFunctionScan(str, obj);
        break;
      case T_ValuesScan:
        _outValuesScan(str, obj);
        break;
      case T_TableFuncScan:
        _outTableFuncScan(str, obj);
        break;
      case T_CteScan:
        _outCteScan(str, obj);
        break;
      case T_NamedTuplestoreScan:
        _outNamedTuplestoreScan(str, obj);
        break;
      case T_WorkTableScan:
        _outWorkTableScan(str, obj);
        break;
      case T_ForeignScan:
        _outForeignScan(str, obj);
        break;
      case T_CustomScan:
        _outCustomScan(str, obj);
        break;
      case T_NestLoop:
        _outNestLoop(str, obj);
        break;
      case T_NestLoopParam:
        _outNestLoopParam(str, obj);
        break;
      case T_MergeJoin:
        _outMergeJoin(str, obj);
        break;
      case T_HashJoin:
        _outHashJoin(str, obj);
        break;
      case T_Material:
        _outMaterial(str, obj);
        break;
      case T_Memoize:
        _outMemoize(str, obj);
        break;
      case T_Sort:
        _outSort(str, obj);
        break;
      case T_IncrementalSort:
        _outIncrementalSort(str, obj);
        break;
      case T_Group:
        _outGroup(str, obj);
        break;
      case T_Agg:
        _outAgg(str, obj);
        break;
      case T_WindowAgg:
        _outWindowAgg(str, obj);
        break;
      case T_Unique:
        _outUnique(str, obj);
        break;
      case T_Gather:
        _outGather(str, obj);
        break;
      case T_GatherMerge:
        _outGatherMerge(str, obj);
        break;
      case T_Hash:
        _outHash(str, obj);
        break;
      case T_SetOp:
        _outSetOp(str, obj);
        break;
      case T_LockRows:
        _outLockRows(str, obj);
        break;
      case T_Limit:
        _outLimit(str, obj);
        break;
      case T_PlanRowMark:
        _outPlanRowMark(str, obj);
        break;
      case T_PartitionPruneInfo:
        _outPartitionPruneInfo(str, obj);
        break;
      case T_PartitionedRelPruneInfo:
        _outPartitionedRelPruneInfo(str, obj);
        break;
      case T_PartitionPruneStepOp:
        _outPartitionPruneStepOp(str, obj);
        break;
      case T_PartitionPruneStepCombine:
        _outPartitionPruneStepCombine(str, obj);
        break;
      case T_PlanInvalItem:
        _outPlanInvalItem(str, obj);
        break;
      case T_SubPlanRTInfo:
        _outSubPlanRTInfo(str, obj);
        break;
      case T_ElidedNode:
        _outElidedNode(str, obj);
        break;
      case T_ExtensibleNode:
        _outExtensibleNode(str, obj);
        break;
      case T_ForeignKeyCacheInfo:
        _outForeignKeyCacheInfo(str, obj);
        break;
      default:
        elog(19, $c, 763, 'outNode')?.("could not dump unrecognized node type: %d", obj.type | 0);
        break;
    }
    appendStringInfoChar(str, 125 /* '}' */);
  }
}

export function nodeToStringInternal(obj: any, write_loc_fields: boolean): Ptr {
  let save_write_location_fields: boolean = false;
  save_write_location_fields = write_location_fields;
  write_location_fields = write_loc_fields;
  const str = new StringInfoData();
  initStringInfo(str);
  outNode(str, obj);
  write_location_fields = save_write_location_fields;
  return str.data;
}

export function nodeToString(obj: any): Ptr {
  return nodeToStringInternal(obj, false);
}

export function nodeToStringWithLocations(obj: any): Ptr {
  return nodeToStringInternal(obj, true);
}

export function bmsToString(bms: Bitmapset): Ptr {
  const str = new StringInfoData();
  initStringInfo(str);
  outBitmapset(str, bms);
  return str.data;
}
