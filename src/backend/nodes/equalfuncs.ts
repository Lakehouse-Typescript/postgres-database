// equalfuncs.c
//   Equality functions to compare node trees.
//
// NOTE: it is intentional that parse location fields (in nodes that have
// one) are not compared.  This is because we want, for example, a variable
// "x" to be considered equal() to another reference to "x" in the query.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/nodes/equalfuncs.c
import { bms_equal } from './bitmapset.ts';
import { GetExtensibleNodeMethods } from './extensible.ts';
import { datumIsEqual } from '../utils/adt/datum.ts';
import { T_ATAlterConstraint, T_A_ArrayExpr, T_A_Const, T_A_Expr, T_A_Indices, T_A_Indirection, T_A_Star, T_AccessPriv, T_AggClauseInfo, T_Aggref, T_Alias, T_AlterCollationStmt, T_AlterDatabaseRefreshCollStmt, T_AlterDatabaseSetStmt, T_AlterDatabaseStmt, T_AlterDefaultPrivilegesStmt, T_AlterDomainStmt, T_AlterEnumStmt, T_AlterEventTrigStmt, T_AlterExtensionContentsStmt, T_AlterExtensionStmt, T_AlterFdwStmt, T_AlterForeignServerStmt, T_AlterFunctionStmt, T_AlterObjectDependsStmt, T_AlterObjectSchemaStmt, T_AlterOpFamilyStmt, T_AlterOperatorStmt, T_AlterOwnerStmt, T_AlterPolicyStmt, T_AlterPublicationStmt, T_AlterRoleSetStmt, T_AlterRoleStmt, T_AlterSeqStmt, T_AlterStatsStmt, T_AlterSubscriptionStmt, T_AlterSystemStmt, T_AlterTSConfigurationStmt, T_AlterTSDictionaryStmt, T_AlterTableCmd, T_AlterTableMoveAllStmt, T_AlterTableSpaceOptionsStmt, T_AlterTableStmt, T_AlterTypeStmt, T_AlterUserMappingStmt, T_AlternativeSubPlan, T_AppendRelInfo, T_ArrayCoerceExpr, T_ArrayExpr, T_BitString, T_Bitmapset, T_BoolExpr, T_Boolean, T_BooleanTest, T_CTECycleClause, T_CTESearchClause, T_CallStmt, T_CaseExpr, T_CaseTestExpr, T_CaseWhen, T_CheckPointStmt, T_ClosePortalStmt, T_CoalesceExpr, T_CoerceToDomain, T_CoerceToDomainValue, T_CoerceViaIO, T_CollateClause, T_CollateExpr, T_ColumnDef, T_ColumnRef, T_CommentStmt, T_CommonTableExpr, T_CompositeTypeStmt, T_Const, T_Constraint, T_ConstraintsSetStmt, T_ConvertRowtypeExpr, T_CopyStmt, T_CreateAmStmt, T_CreateCastStmt, T_CreateConversionStmt, T_CreateDomainStmt, T_CreateEnumStmt, T_CreateEventTrigStmt, T_CreateExtensionStmt, T_CreateFdwStmt, T_CreateForeignServerStmt, T_CreateForeignTableStmt, T_CreateFunctionStmt, T_CreateOpClassItem, T_CreateOpClassStmt, T_CreateOpFamilyStmt, T_CreatePLangStmt, T_CreatePolicyStmt, T_CreatePublicationStmt, T_CreateRangeStmt, T_CreateRoleStmt, T_CreateSchemaStmt, T_CreateSeqStmt, T_CreateStatsStmt, T_CreateStmt, T_CreateSubscriptionStmt, T_CreateTableAsStmt, T_CreateTableSpaceStmt, T_CreateTransformStmt, T_CreateTrigStmt, T_CreateUserMappingStmt, T_CreatedbStmt, T_CurrentOfExpr, T_DeallocateStmt, T_DeclareCursorStmt, T_DefElem, T_DefineStmt, T_DeleteStmt, T_DiscardStmt, T_DistinctExpr, T_DoStmt, T_DropOwnedStmt, T_DropRoleStmt, T_DropStmt, T_DropSubscriptionStmt, T_DropTableSpaceStmt, T_DropUserMappingStmt, T_DropdbStmt, T_ElidedNode, T_ExecuteStmt, T_ExplainStmt, T_ExtensibleNode, T_FetchStmt, T_FieldSelect, T_FieldStore, T_Float, T_FromExpr, T_FuncCall, T_FuncExpr, T_FunctionParameter, T_GrantRoleStmt, T_GrantStmt, T_GroupByOrdering, T_GroupingExprInfo, T_GroupingFunc, T_GroupingSet, T_ImportForeignSchemaStmt, T_IndexElem, T_IndexStmt, T_InferClause, T_InferenceElem, T_InsertStmt, T_IntList, T_Integer, T_IntoClause, T_JoinExpr, T_JsonAggConstructor, T_JsonArgument, T_JsonArrayAgg, T_JsonArrayConstructor, T_JsonArrayQueryConstructor, T_JsonBehavior, T_JsonConstructorExpr, T_JsonExpr, T_JsonFormat, T_JsonFuncExpr, T_JsonIsPredicate, T_JsonKeyValue, T_JsonObjectAgg, T_JsonObjectConstructor, T_JsonOutput, T_JsonParseExpr, T_JsonReturning, T_JsonScalarExpr, T_JsonSerializeExpr, T_JsonTable, T_JsonTableColumn, T_JsonTablePath, T_JsonTablePathScan, T_JsonTablePathSpec, T_JsonTableSiblingJoin, T_JsonValueExpr, T_List, T_ListenStmt, T_LoadStmt, T_LockStmt, T_LockingClause, T_MergeAction, T_MergeStmt, T_MergeSupportFunc, T_MergeWhenClause, T_MinMaxExpr, T_MultiAssignRef, T_NamedArgExpr, T_NextValueExpr, T_NotifyStmt, T_NullIfExpr, T_NullTest, T_ObjectWithArgs, T_OidList, T_OnConflictClause, T_OnConflictExpr, T_OpExpr, T_PLAssignStmt, T_Param, T_ParamRef, T_PartitionBoundSpec, T_PartitionCmd, T_PartitionElem, T_PartitionRangeDatum, T_PartitionSpec, T_PathKey, T_PlaceHolderInfo, T_PlaceHolderVar, T_PrepareStmt, T_PublicationAllObjSpec, T_PublicationObjSpec, T_PublicationTable, T_Query, T_RTEPermissionInfo, T_RangeFunction, T_RangeSubselect, T_RangeTableFunc, T_RangeTableFuncCol, T_RangeTableSample, T_RangeTblEntry, T_RangeTblFunction, T_RangeTblRef, T_RangeVar, T_RawStmt, T_ReassignOwnedStmt, T_RefreshMatViewStmt, T_ReindexStmt, T_RelabelType, T_RenameStmt, T_RepackStmt, T_ReplicaIdentityStmt, T_ResTarget, T_RestrictInfo, T_ReturnStmt, T_ReturningClause, T_ReturningExpr, T_ReturningOption, T_RoleSpec, T_RowCompareExpr, T_RowExpr, T_RowMarkClause, T_RuleStmt, T_SQLValueFunction, T_ScalarArrayOpExpr, T_SecLabelStmt, T_SelectStmt, T_SetOperationStmt, T_SetToDefault, T_SortBy, T_SortGroupClause, T_SpecialJoinInfo, T_StatsElem, T_String, T_SubLink, T_SubPlan, T_SubPlanRTInfo, T_SubscriptingRef, T_TableFunc, T_TableLikeClause, T_TableSampleClause, T_TargetEntry, T_TransactionStmt, T_TriggerTransition, T_TruncateStmt, T_TypeCast, T_TypeName, T_UnlistenStmt, T_UpdateStmt, T_VacuumRelation, T_VacuumStmt, T_Var, T_VariableSetStmt, T_VariableShowStmt, T_ViewStmt, T_WaitStmt, T_WindowClause, T_WindowDef, T_WindowFunc, T_WindowFuncRunCondition, T_WithCheckOption, T_WithClause, T_XidList, T_XmlExpr, T_XmlSerialize } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { compareAs, samePtr } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { ExtensibleNode, ExtensibleNodeMethods } from '../../include/nodes/extensible.ts';
import type { ATAlterConstraint, A_ArrayExpr, A_Const, A_Expr, A_Indices, A_Indirection, A_Star, AccessPriv, AlterCollationStmt, AlterDatabaseRefreshCollStmt, AlterDatabaseSetStmt, AlterDatabaseStmt, AlterDefaultPrivilegesStmt, AlterDomainStmt, AlterEnumStmt, AlterEventTrigStmt, AlterExtensionContentsStmt, AlterExtensionStmt, AlterFdwStmt, AlterForeignServerStmt, AlterFunctionStmt, AlterObjectDependsStmt, AlterObjectSchemaStmt, AlterOpFamilyStmt, AlterOperatorStmt, AlterOwnerStmt, AlterPolicyStmt, AlterPublicationStmt, AlterRoleSetStmt, AlterRoleStmt, AlterSeqStmt, AlterStatsStmt, AlterSubscriptionStmt, AlterSystemStmt, AlterTSConfigurationStmt, AlterTSDictionaryStmt, AlterTableCmd, AlterTableMoveAllStmt, AlterTableSpaceOptionsStmt, AlterTableStmt, AlterTypeStmt, AlterUserMappingStmt, CTECycleClause, CTESearchClause, CallStmt, CheckPointStmt, ClosePortalStmt, CollateClause, ColumnDef, ColumnRef, CommentStmt, CommonTableExpr, CompositeTypeStmt, Constraint, ConstraintsSetStmt, CopyStmt, CreateAmStmt, CreateCastStmt, CreateConversionStmt, CreateDomainStmt, CreateEnumStmt, CreateEventTrigStmt, CreateExtensionStmt, CreateFdwStmt, CreateForeignServerStmt, CreateForeignTableStmt, CreateFunctionStmt, CreateOpClassItem, CreateOpClassStmt, CreateOpFamilyStmt, CreatePLangStmt, CreatePolicyStmt, CreatePublicationStmt, CreateRangeStmt, CreateRoleStmt, CreateSchemaStmt, CreateSeqStmt, CreateStatsStmt, CreateStmt, CreateSubscriptionStmt, CreateTableAsStmt, CreateTableSpaceStmt, CreateTransformStmt, CreateTrigStmt, CreateUserMappingStmt, CreatedbStmt, DeallocateStmt, DeclareCursorStmt, DefElem, DefineStmt, DeleteStmt, DiscardStmt, DoStmt, DropOwnedStmt, DropRoleStmt, DropStmt, DropSubscriptionStmt, DropTableSpaceStmt, DropUserMappingStmt, DropdbStmt, ExecuteStmt, ExplainStmt, FetchStmt, FuncCall, FunctionParameter, GrantRoleStmt, GrantStmt, GroupingSet, ImportForeignSchemaStmt, IndexElem, IndexStmt, InferClause, InsertStmt, JsonAggConstructor, JsonArgument, JsonArrayAgg, JsonArrayConstructor, JsonArrayQueryConstructor, JsonFuncExpr, JsonKeyValue, JsonObjectAgg, JsonObjectConstructor, JsonOutput, JsonParseExpr, JsonScalarExpr, JsonSerializeExpr, JsonTable, JsonTableColumn, JsonTablePathSpec, ListenStmt, LoadStmt, LockStmt, LockingClause, MergeStmt, MergeWhenClause, MultiAssignRef, NotifyStmt, ObjectWithArgs, OnConflictClause, PLAssignStmt, ParamRef, PartitionBoundSpec, PartitionCmd, PartitionElem, PartitionRangeDatum, PartitionSpec, PrepareStmt, PublicationAllObjSpec, PublicationObjSpec, PublicationTable, Query, RTEPermissionInfo, RangeFunction, RangeSubselect, RangeTableFunc, RangeTableFuncCol, RangeTableSample, RangeTblEntry, RangeTblFunction, RawStmt, ReassignOwnedStmt, RefreshMatViewStmt, ReindexStmt, RenameStmt, RepackStmt, ReplicaIdentityStmt, ResTarget, ReturnStmt, ReturningClause, ReturningOption, RoleSpec, RowMarkClause, RuleStmt, SecLabelStmt, SelectStmt, SetOperationStmt, SortBy, SortGroupClause, StatsElem, TableLikeClause, TableSampleClause, TransactionStmt, TriggerTransition, TruncateStmt, TypeCast, TypeName, UnlistenStmt, UpdateStmt, VacuumRelation, VacuumStmt, VariableSetStmt, VariableShowStmt, ViewStmt, WaitStmt, WindowClause, WindowDef, WithCheckOption, WithClause, XmlSerialize } from '../../include/nodes/parsenodes.ts';
import type { AggClauseInfo, AppendRelInfo, GroupByOrdering, GroupingExprInfo, PathKey, PlaceHolderInfo, PlaceHolderVar, RestrictInfo, SpecialJoinInfo } from '../../include/nodes/pathnodes.ts';
import type { ForBothState, List } from '../../include/nodes/pg_list.ts';
import type { ElidedNode, SubPlanRTInfo } from '../../include/nodes/plannodes.ts';
import type { Aggref, Alias, AlternativeSubPlan, ArrayCoerceExpr, ArrayExpr, BoolExpr, BooleanTest, CaseExpr, CaseTestExpr, CaseWhen, CoalesceExpr, CoerceToDomain, CoerceToDomainValue, CoerceViaIO, CollateExpr, Const, ConvertRowtypeExpr, CurrentOfExpr, FieldSelect, FieldStore, FromExpr, FuncExpr, GroupingFunc, InferenceElem, IntoClause, JoinExpr, JsonBehavior, JsonConstructorExpr, JsonExpr, JsonFormat, JsonIsPredicate, JsonReturning, JsonTablePath, JsonTablePathScan, JsonTableSiblingJoin, JsonValueExpr, MergeAction, MergeSupportFunc, MinMaxExpr, NamedArgExpr, NextValueExpr, NullTest, OnConflictExpr, OpExpr, Param, RangeTblRef, RangeVar, RelabelType, ReturningExpr, RowCompareExpr, RowExpr, SQLValueFunction, ScalarArrayOpExpr, SetToDefault, SubLink, SubPlan, SubscriptingRef, TableFunc, TargetEntry, Var, WindowFunc, WindowFuncRunCondition, XmlExpr } from '../../include/nodes/primnodes.ts';
import type { BitString, Boolean, Float, Integer, String } from '../../include/nodes/value.ts';

/** For error reports. */
const $c = 'equalfuncs.c';

export function _equalAlias(a: Alias, b: Alias): boolean {
  if (!(a.aliasname !== null && b.aliasname !== null ? strcmp(a.aliasname, b.aliasname) === 0 : samePtr(a.aliasname, b.aliasname))) {
    return false;
  }
  if (!equal(a.colnames, b.colnames)) {
    return false;
  }
  return true;
}

export function _equalRangeVar(a: RangeVar, b: RangeVar): boolean {
  if (!(a.catalogname !== null && b.catalogname !== null ? strcmp(a.catalogname, b.catalogname) === 0 : samePtr(a.catalogname, b.catalogname))) {
    return false;
  }
  if (!(a.schemaname !== null && b.schemaname !== null ? strcmp(a.schemaname, b.schemaname) === 0 : samePtr(a.schemaname, b.schemaname))) {
    return false;
  }
  if (!(a.relname !== null && b.relname !== null ? strcmp(a.relname, b.relname) === 0 : samePtr(a.relname, b.relname))) {
    return false;
  }
  if (a.inh !== b.inh) {
    return false;
  }
  if (a.relpersistence !== b.relpersistence) {
    return false;
  }
  if (!equal(a.alias, b.alias)) {
    return false;
  }
  return true;
}

export function _equalTableFunc(a: TableFunc, b: TableFunc): boolean {
  if (a.functype !== b.functype) {
    return false;
  }
  if (!equal(a.ns_uris, b.ns_uris)) {
    return false;
  }
  if (!equal(a.ns_names, b.ns_names)) {
    return false;
  }
  if (!equal(a.docexpr, b.docexpr)) {
    return false;
  }
  if (!equal(a.rowexpr, b.rowexpr)) {
    return false;
  }
  if (!equal(a.colnames, b.colnames)) {
    return false;
  }
  if (!equal(a.coltypes, b.coltypes)) {
    return false;
  }
  if (!equal(a.coltypmods, b.coltypmods)) {
    return false;
  }
  if (!equal(a.colcollations, b.colcollations)) {
    return false;
  }
  if (!equal(a.colexprs, b.colexprs)) {
    return false;
  }
  if (!equal(a.coldefexprs, b.coldefexprs)) {
    return false;
  }
  if (!equal(a.colvalexprs, b.colvalexprs)) {
    return false;
  }
  if (!equal(a.passingvalexprs, b.passingvalexprs)) {
    return false;
  }
  if (!bms_equal(a.notnulls, b.notnulls)) {
    return false;
  }
  if (!equal(a.plan, b.plan)) {
    return false;
  }
  if (a.ordinalitycol !== b.ordinalitycol) {
    return false;
  }
  return true;
}

export function _equalIntoClause(a: IntoClause, b: IntoClause): boolean {
  if (!equal(a.rel, b.rel)) {
    return false;
  }
  if (!equal(a.colNames, b.colNames)) {
    return false;
  }
  if (!(a.accessMethod !== null && b.accessMethod !== null ? strcmp(a.accessMethod, b.accessMethod) === 0 : samePtr(a.accessMethod, b.accessMethod))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (a.onCommit !== b.onCommit) {
    return false;
  }
  if (!(a.tableSpaceName !== null && b.tableSpaceName !== null ? strcmp(a.tableSpaceName, b.tableSpaceName) === 0 : samePtr(a.tableSpaceName, b.tableSpaceName))) {
    return false;
  }
  if (!equal(a.viewQuery, b.viewQuery)) {
    return false;
  }
  if (a.skipData !== b.skipData) {
    return false;
  }
  return true;
}

export function _equalVar(a: Var, b: Var): boolean {
  if (a.varno !== b.varno) {
    return false;
  }
  if (a.varattno !== b.varattno) {
    return false;
  }
  if (a.vartype !== b.vartype) {
    return false;
  }
  if (a.vartypmod !== b.vartypmod) {
    return false;
  }
  if (a.varcollid !== b.varcollid) {
    return false;
  }
  if (!bms_equal(a.varnullingrels, b.varnullingrels)) {
    return false;
  }
  if (a.varlevelsup !== b.varlevelsup) {
    return false;
  }
  if (a.varreturningtype !== b.varreturningtype) {
    return false;
  }
  return true;
}

export function _equalParam(a: Param, b: Param): boolean {
  if (a.paramkind !== b.paramkind) {
    return false;
  }
  if (a.paramid !== b.paramid) {
    return false;
  }
  if (a.paramtype !== b.paramtype) {
    return false;
  }
  if (a.paramtypmod !== b.paramtypmod) {
    return false;
  }
  if (a.paramcollid !== b.paramcollid) {
    return false;
  }
  return true;
}

export function _equalAggref(a: Aggref, b: Aggref): boolean {
  if (a.aggfnoid !== b.aggfnoid) {
    return false;
  }
  if (a.aggtype !== b.aggtype) {
    return false;
  }
  if (a.aggcollid !== b.aggcollid) {
    return false;
  }
  if (a.inputcollid !== b.inputcollid) {
    return false;
  }
  if (!equal(a.aggargtypes, b.aggargtypes)) {
    return false;
  }
  if (!equal(a.aggdirectargs, b.aggdirectargs)) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (!equal(a.aggorder, b.aggorder)) {
    return false;
  }
  if (!equal(a.aggdistinct, b.aggdistinct)) {
    return false;
  }
  if (!equal(a.aggfilter, b.aggfilter)) {
    return false;
  }
  if (a.aggstar !== b.aggstar) {
    return false;
  }
  if (a.aggvariadic !== b.aggvariadic) {
    return false;
  }
  if (a.aggkind !== b.aggkind) {
    return false;
  }
  if (a.agglevelsup !== b.agglevelsup) {
    return false;
  }
  if (a.aggsplit !== b.aggsplit) {
    return false;
  }
  if (a.aggno !== b.aggno) {
    return false;
  }
  if (a.aggtransno !== b.aggtransno) {
    return false;
  }
  return true;
}

export function _equalGroupingFunc(a: GroupingFunc, b: GroupingFunc): boolean {
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (a.agglevelsup !== b.agglevelsup) {
    return false;
  }
  return true;
}

export function _equalWindowFunc(a: WindowFunc, b: WindowFunc): boolean {
  if (a.winfnoid !== b.winfnoid) {
    return false;
  }
  if (a.wintype !== b.wintype) {
    return false;
  }
  if (a.wincollid !== b.wincollid) {
    return false;
  }
  if (a.inputcollid !== b.inputcollid) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (!equal(a.aggfilter, b.aggfilter)) {
    return false;
  }
  if (!equal(a.runCondition, b.runCondition)) {
    return false;
  }
  if (a.winref !== b.winref) {
    return false;
  }
  if (a.winstar !== b.winstar) {
    return false;
  }
  if (a.winagg !== b.winagg) {
    return false;
  }
  if (a.ignore_nulls !== b.ignore_nulls) {
    return false;
  }
  return true;
}

export function _equalWindowFuncRunCondition(a: WindowFuncRunCondition, b: WindowFuncRunCondition): boolean {
  if (a.opno !== b.opno) {
    return false;
  }
  if (a.inputcollid !== b.inputcollid) {
    return false;
  }
  if (a.wfunc_left !== b.wfunc_left) {
    return false;
  }
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  return true;
}

export function _equalMergeSupportFunc(a: MergeSupportFunc, b: MergeSupportFunc): boolean {
  if (a.msftype !== b.msftype) {
    return false;
  }
  if (a.msfcollid !== b.msfcollid) {
    return false;
  }
  return true;
}

export function _equalSubscriptingRef(a: SubscriptingRef, b: SubscriptingRef): boolean {
  if (a.refcontainertype !== b.refcontainertype) {
    return false;
  }
  if (a.refelemtype !== b.refelemtype) {
    return false;
  }
  if (a.refrestype !== b.refrestype) {
    return false;
  }
  if (a.reftypmod !== b.reftypmod) {
    return false;
  }
  if (a.refcollid !== b.refcollid) {
    return false;
  }
  if (!equal(a.refupperindexpr, b.refupperindexpr)) {
    return false;
  }
  if (!equal(a.reflowerindexpr, b.reflowerindexpr)) {
    return false;
  }
  if (!equal(a.refexpr, b.refexpr)) {
    return false;
  }
  if (!equal(a.refassgnexpr, b.refassgnexpr)) {
    return false;
  }
  return true;
}

export function _equalFuncExpr(a: FuncExpr, b: FuncExpr): boolean {
  if (a.funcid !== b.funcid) {
    return false;
  }
  if (a.funcresulttype !== b.funcresulttype) {
    return false;
  }
  if (a.funcretset !== b.funcretset) {
    return false;
  }
  if (a.funcvariadic !== b.funcvariadic) {
    return false;
  }
  if (a.funccollid !== b.funccollid) {
    return false;
  }
  if (a.inputcollid !== b.inputcollid) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  return true;
}

export function _equalNamedArgExpr(a: NamedArgExpr, b: NamedArgExpr): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (a.argnumber !== b.argnumber) {
    return false;
  }
  return true;
}

export function _equalOpExpr(a: OpExpr, b: OpExpr): boolean {
  if (a.opno !== b.opno) {
    return false;
  }
  if (a.opfuncid !== b.opfuncid && a.opfuncid !== 0 && b.opfuncid !== 0) {
    return false;
  }
  if (a.opresulttype !== b.opresulttype) {
    return false;
  }
  if (a.opretset !== b.opretset) {
    return false;
  }
  if (a.opcollid !== b.opcollid) {
    return false;
  }
  if (a.inputcollid !== b.inputcollid) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  return true;
}

export function _equalDistinctExpr(a: OpExpr, b: OpExpr): boolean {
  if (a.opno !== b.opno) {
    return false;
  }
  if (a.opfuncid !== b.opfuncid && a.opfuncid !== 0 && b.opfuncid !== 0) {
    return false;
  }
  if (a.opresulttype !== b.opresulttype) {
    return false;
  }
  if (a.opretset !== b.opretset) {
    return false;
  }
  if (a.opcollid !== b.opcollid) {
    return false;
  }
  if (a.inputcollid !== b.inputcollid) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  return true;
}

export function _equalNullIfExpr(a: OpExpr, b: OpExpr): boolean {
  if (a.opno !== b.opno) {
    return false;
  }
  if (a.opfuncid !== b.opfuncid && a.opfuncid !== 0 && b.opfuncid !== 0) {
    return false;
  }
  if (a.opresulttype !== b.opresulttype) {
    return false;
  }
  if (a.opretset !== b.opretset) {
    return false;
  }
  if (a.opcollid !== b.opcollid) {
    return false;
  }
  if (a.inputcollid !== b.inputcollid) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  return true;
}

export function _equalScalarArrayOpExpr(a: ScalarArrayOpExpr, b: ScalarArrayOpExpr): boolean {
  if (a.opno !== b.opno) {
    return false;
  }
  if (a.opfuncid !== b.opfuncid && a.opfuncid !== 0 && b.opfuncid !== 0) {
    return false;
  }
  if (a.hashfuncid !== b.hashfuncid && a.hashfuncid !== 0 && b.hashfuncid !== 0) {
    return false;
  }
  if (a.negfuncid !== b.negfuncid && a.negfuncid !== 0 && b.negfuncid !== 0) {
    return false;
  }
  if (a.useOr !== b.useOr) {
    return false;
  }
  if (a.inputcollid !== b.inputcollid) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  return true;
}

export function _equalBoolExpr(a: BoolExpr, b: BoolExpr): boolean {
  if (a.boolop !== b.boolop) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  return true;
}

export function _equalSubLink(a: SubLink, b: SubLink): boolean {
  if (a.subLinkType !== b.subLinkType) {
    return false;
  }
  if (a.subLinkId !== b.subLinkId) {
    return false;
  }
  if (!equal(a.testexpr, b.testexpr)) {
    return false;
  }
  if (!equal(a.operName, b.operName)) {
    return false;
  }
  if (!equal(a.subselect, b.subselect)) {
    return false;
  }
  return true;
}

export function _equalSubPlan(a: SubPlan, b: SubPlan): boolean {
  if (a.subLinkType !== b.subLinkType) {
    return false;
  }
  if (!equal(a.testexpr, b.testexpr)) {
    return false;
  }
  if (!equal(a.paramIds, b.paramIds)) {
    return false;
  }
  if (a.plan_id !== b.plan_id) {
    return false;
  }
  if (!(a.plan_name !== null && b.plan_name !== null ? strcmp(a.plan_name, b.plan_name) === 0 : samePtr(a.plan_name, b.plan_name))) {
    return false;
  }
  if (a.firstColType !== b.firstColType) {
    return false;
  }
  if (a.firstColTypmod !== b.firstColTypmod) {
    return false;
  }
  if (a.firstColCollation !== b.firstColCollation) {
    return false;
  }
  if (a.isInitPlan !== b.isInitPlan) {
    return false;
  }
  if (a.useHashTable !== b.useHashTable) {
    return false;
  }
  if (a.unknownEqFalse !== b.unknownEqFalse) {
    return false;
  }
  if (a.parallel_safe !== b.parallel_safe) {
    return false;
  }
  if (!equal(a.setParam, b.setParam)) {
    return false;
  }
  if (!equal(a.parParam, b.parParam)) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (a.disabled_nodes !== b.disabled_nodes) {
    return false;
  }
  if (a.startup_cost !== b.startup_cost) {
    return false;
  }
  if (a.per_call_cost !== b.per_call_cost) {
    return false;
  }
  return true;
}

export function _equalAlternativeSubPlan(a: AlternativeSubPlan, b: AlternativeSubPlan): boolean {
  if (!equal(a.subplans, b.subplans)) {
    return false;
  }
  return true;
}

export function _equalFieldSelect(a: FieldSelect, b: FieldSelect): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (a.fieldnum !== b.fieldnum) {
    return false;
  }
  if (a.resulttype !== b.resulttype) {
    return false;
  }
  if (a.resulttypmod !== b.resulttypmod) {
    return false;
  }
  if (a.resultcollid !== b.resultcollid) {
    return false;
  }
  return true;
}

export function _equalFieldStore(a: FieldStore, b: FieldStore): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (!equal(a.newvals, b.newvals)) {
    return false;
  }
  if (!equal(a.fieldnums, b.fieldnums)) {
    return false;
  }
  if (a.resulttype !== b.resulttype) {
    return false;
  }
  return true;
}

export function _equalRelabelType(a: RelabelType, b: RelabelType): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (a.resulttype !== b.resulttype) {
    return false;
  }
  if (a.resulttypmod !== b.resulttypmod) {
    return false;
  }
  if (a.resultcollid !== b.resultcollid) {
    return false;
  }
  return true;
}

export function _equalCoerceViaIO(a: CoerceViaIO, b: CoerceViaIO): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (a.resulttype !== b.resulttype) {
    return false;
  }
  if (a.resultcollid !== b.resultcollid) {
    return false;
  }
  return true;
}

export function _equalArrayCoerceExpr(a: ArrayCoerceExpr, b: ArrayCoerceExpr): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (!equal(a.elemexpr, b.elemexpr)) {
    return false;
  }
  if (a.resulttype !== b.resulttype) {
    return false;
  }
  if (a.resulttypmod !== b.resulttypmod) {
    return false;
  }
  if (a.resultcollid !== b.resultcollid) {
    return false;
  }
  return true;
}

export function _equalConvertRowtypeExpr(a: ConvertRowtypeExpr, b: ConvertRowtypeExpr): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (a.resulttype !== b.resulttype) {
    return false;
  }
  return true;
}

export function _equalCollateExpr(a: CollateExpr, b: CollateExpr): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (a.collOid !== b.collOid) {
    return false;
  }
  return true;
}

export function _equalCaseExpr(a: CaseExpr, b: CaseExpr): boolean {
  if (a.casetype !== b.casetype) {
    return false;
  }
  if (a.casecollid !== b.casecollid) {
    return false;
  }
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (!equal(a.defresult, b.defresult)) {
    return false;
  }
  return true;
}

export function _equalCaseWhen(a: CaseWhen, b: CaseWhen): boolean {
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (!equal(a.result, b.result)) {
    return false;
  }
  return true;
}

export function _equalCaseTestExpr(a: CaseTestExpr, b: CaseTestExpr): boolean {
  if (a.typeId !== b.typeId) {
    return false;
  }
  if (a.typeMod !== b.typeMod) {
    return false;
  }
  if (a.collation !== b.collation) {
    return false;
  }
  return true;
}

export function _equalArrayExpr(a: ArrayExpr, b: ArrayExpr): boolean {
  if (a.array_typeid !== b.array_typeid) {
    return false;
  }
  if (a.array_collid !== b.array_collid) {
    return false;
  }
  if (a.element_typeid !== b.element_typeid) {
    return false;
  }
  if (!equal(a.elements, b.elements)) {
    return false;
  }
  if (a.multidims !== b.multidims) {
    return false;
  }
  return true;
}

export function _equalRowExpr(a: RowExpr, b: RowExpr): boolean {
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (a.row_typeid !== b.row_typeid) {
    return false;
  }
  if (!equal(a.colnames, b.colnames)) {
    return false;
  }
  return true;
}

export function _equalRowCompareExpr(a: RowCompareExpr, b: RowCompareExpr): boolean {
  if (a.cmptype !== b.cmptype) {
    return false;
  }
  if (!equal(a.opnos, b.opnos)) {
    return false;
  }
  if (!equal(a.opfamilies, b.opfamilies)) {
    return false;
  }
  if (!equal(a.inputcollids, b.inputcollids)) {
    return false;
  }
  if (!equal(a.largs, b.largs)) {
    return false;
  }
  if (!equal(a.rargs, b.rargs)) {
    return false;
  }
  return true;
}

export function _equalCoalesceExpr(a: CoalesceExpr, b: CoalesceExpr): boolean {
  if (a.coalescetype !== b.coalescetype) {
    return false;
  }
  if (a.coalescecollid !== b.coalescecollid) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  return true;
}

export function _equalMinMaxExpr(a: MinMaxExpr, b: MinMaxExpr): boolean {
  if (a.minmaxtype !== b.minmaxtype) {
    return false;
  }
  if (a.minmaxcollid !== b.minmaxcollid) {
    return false;
  }
  if (a.inputcollid !== b.inputcollid) {
    return false;
  }
  if (a.op !== b.op) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  return true;
}

export function _equalSQLValueFunction(a: SQLValueFunction, b: SQLValueFunction): boolean {
  if (a.op !== b.op) {
    return false;
  }
  if (a.type_ !== b.type_) {
    return false;
  }
  if (a.typmod !== b.typmod) {
    return false;
  }
  return true;
}

export function _equalXmlExpr(a: XmlExpr, b: XmlExpr): boolean {
  if (a.op !== b.op) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.named_args, b.named_args)) {
    return false;
  }
  if (!equal(a.arg_names, b.arg_names)) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (a.xmloption !== b.xmloption) {
    return false;
  }
  if (a.indent !== b.indent) {
    return false;
  }
  if (a.type_ !== b.type_) {
    return false;
  }
  if (a.typmod !== b.typmod) {
    return false;
  }
  return true;
}

export function _equalJsonFormat(a: JsonFormat, b: JsonFormat): boolean {
  if (a.format_type !== b.format_type) {
    return false;
  }
  if (a.encoding !== b.encoding) {
    return false;
  }
  return true;
}

export function _equalJsonReturning(a: JsonReturning, b: JsonReturning): boolean {
  if (!equal(a.format, b.format)) {
    return false;
  }
  if (a.typid !== b.typid) {
    return false;
  }
  if (a.typmod !== b.typmod) {
    return false;
  }
  return true;
}

export function _equalJsonValueExpr(a: JsonValueExpr, b: JsonValueExpr): boolean {
  if (!equal(a.raw_expr, b.raw_expr)) {
    return false;
  }
  if (!equal(a.formatted_expr, b.formatted_expr)) {
    return false;
  }
  if (!equal(a.format, b.format)) {
    return false;
  }
  return true;
}

export function _equalJsonConstructorExpr(a: JsonConstructorExpr, b: JsonConstructorExpr): boolean {
  if (a.type_ !== b.type_) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (!equal(a.func, b.func)) {
    return false;
  }
  if (!equal(a.coercion, b.coercion)) {
    return false;
  }
  if (!equal(a.returning, b.returning)) {
    return false;
  }
  if (!equal(a.orig_query, b.orig_query)) {
    return false;
  }
  if (!equal(a.format, b.format)) {
    return false;
  }
  if (a.absent_on_null !== b.absent_on_null) {
    return false;
  }
  if (a.unique !== b.unique) {
    return false;
  }
  return true;
}

export function _equalJsonIsPredicate(a: JsonIsPredicate, b: JsonIsPredicate): boolean {
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (!equal(a.format, b.format)) {
    return false;
  }
  if (a.item_type !== b.item_type) {
    return false;
  }
  if (a.unique_keys !== b.unique_keys) {
    return false;
  }
  if (a.exprBaseType !== b.exprBaseType) {
    return false;
  }
  return true;
}

export function _equalJsonBehavior(a: JsonBehavior, b: JsonBehavior): boolean {
  if (a.btype !== b.btype) {
    return false;
  }
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (a.coerce !== b.coerce) {
    return false;
  }
  return true;
}

export function _equalJsonExpr(a: JsonExpr, b: JsonExpr): boolean {
  if (a.op !== b.op) {
    return false;
  }
  if (!(a.column_name !== null && b.column_name !== null ? strcmp(a.column_name, b.column_name) === 0 : samePtr(a.column_name, b.column_name))) {
    return false;
  }
  if (!equal(a.formatted_expr, b.formatted_expr)) {
    return false;
  }
  if (!equal(a.format, b.format)) {
    return false;
  }
  if (!equal(a.path_spec, b.path_spec)) {
    return false;
  }
  if (!equal(a.returning, b.returning)) {
    return false;
  }
  if (!equal(a.passing_names, b.passing_names)) {
    return false;
  }
  if (!equal(a.passing_values, b.passing_values)) {
    return false;
  }
  if (!equal(a.on_empty, b.on_empty)) {
    return false;
  }
  if (!equal(a.on_error, b.on_error)) {
    return false;
  }
  if (a.use_io_coercion !== b.use_io_coercion) {
    return false;
  }
  if (a.use_json_coercion !== b.use_json_coercion) {
    return false;
  }
  if (a.wrapper !== b.wrapper) {
    return false;
  }
  if (a.omit_quotes !== b.omit_quotes) {
    return false;
  }
  if (a.collation !== b.collation) {
    return false;
  }
  return true;
}

export function _equalJsonTablePath(a: JsonTablePath, b: JsonTablePath): boolean {
  if (!equal(a.value, b.value)) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  return true;
}

export function _equalJsonTablePathScan(a: JsonTablePathScan, b: JsonTablePathScan): boolean {
  if (!equal(a.path, b.path)) {
    return false;
  }
  if (a.errorOnError !== b.errorOnError) {
    return false;
  }
  if (!equal(a.child, b.child)) {
    return false;
  }
  if (a.colMin !== b.colMin) {
    return false;
  }
  if (a.colMax !== b.colMax) {
    return false;
  }
  return true;
}

export function _equalJsonTableSiblingJoin(a: JsonTableSiblingJoin, b: JsonTableSiblingJoin): boolean {
  if (!equal(a.lplan, b.lplan)) {
    return false;
  }
  if (!equal(a.rplan, b.rplan)) {
    return false;
  }
  return true;
}

export function _equalNullTest(a: NullTest, b: NullTest): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (a.nulltesttype !== b.nulltesttype) {
    return false;
  }
  if (a.argisrow !== b.argisrow) {
    return false;
  }
  return true;
}

export function _equalBooleanTest(a: BooleanTest, b: BooleanTest): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (a.booltesttype !== b.booltesttype) {
    return false;
  }
  return true;
}

export function _equalMergeAction(a: MergeAction, b: MergeAction): boolean {
  if (a.matchKind !== b.matchKind) {
    return false;
  }
  if (a.commandType !== b.commandType) {
    return false;
  }
  if (a.override !== b.override) {
    return false;
  }
  if (!equal(a.qual, b.qual)) {
    return false;
  }
  if (!equal(a.targetList, b.targetList)) {
    return false;
  }
  if (!equal(a.updateColnos, b.updateColnos)) {
    return false;
  }
  return true;
}

export function _equalCoerceToDomain(a: CoerceToDomain, b: CoerceToDomain): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (a.resulttype !== b.resulttype) {
    return false;
  }
  if (a.resulttypmod !== b.resulttypmod) {
    return false;
  }
  if (a.resultcollid !== b.resultcollid) {
    return false;
  }
  return true;
}

export function _equalCoerceToDomainValue(a: CoerceToDomainValue, b: CoerceToDomainValue): boolean {
  if (a.typeId !== b.typeId) {
    return false;
  }
  if (a.typeMod !== b.typeMod) {
    return false;
  }
  if (a.collation !== b.collation) {
    return false;
  }
  return true;
}

export function _equalSetToDefault(a: SetToDefault, b: SetToDefault): boolean {
  if (a.typeId !== b.typeId) {
    return false;
  }
  if (a.typeMod !== b.typeMod) {
    return false;
  }
  if (a.collation !== b.collation) {
    return false;
  }
  return true;
}

export function _equalCurrentOfExpr(a: CurrentOfExpr, b: CurrentOfExpr): boolean {
  if (a.cvarno !== b.cvarno) {
    return false;
  }
  if (!(a.cursor_name !== null && b.cursor_name !== null ? strcmp(a.cursor_name, b.cursor_name) === 0 : samePtr(a.cursor_name, b.cursor_name))) {
    return false;
  }
  if (a.cursor_param !== b.cursor_param) {
    return false;
  }
  return true;
}

export function _equalNextValueExpr(a: NextValueExpr, b: NextValueExpr): boolean {
  if (a.seqid !== b.seqid) {
    return false;
  }
  if (a.typeId !== b.typeId) {
    return false;
  }
  return true;
}

export function _equalInferenceElem(a: InferenceElem, b: InferenceElem): boolean {
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (a.infercollid !== b.infercollid) {
    return false;
  }
  if (a.inferopclass !== b.inferopclass) {
    return false;
  }
  return true;
}

export function _equalReturningExpr(a: ReturningExpr, b: ReturningExpr): boolean {
  if (a.retlevelsup !== b.retlevelsup) {
    return false;
  }
  if (a.retold !== b.retold) {
    return false;
  }
  if (!equal(a.retexpr, b.retexpr)) {
    return false;
  }
  return true;
}

export function _equalTargetEntry(a: TargetEntry, b: TargetEntry): boolean {
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (a.resno !== b.resno) {
    return false;
  }
  if (!(a.resname !== null && b.resname !== null ? strcmp(a.resname, b.resname) === 0 : samePtr(a.resname, b.resname))) {
    return false;
  }
  if (a.ressortgroupref !== b.ressortgroupref) {
    return false;
  }
  if (a.resorigtbl !== b.resorigtbl) {
    return false;
  }
  if (a.resorigcol !== b.resorigcol) {
    return false;
  }
  if (a.resjunk !== b.resjunk) {
    return false;
  }
  return true;
}

export function _equalRangeTblRef(a: RangeTblRef, b: RangeTblRef): boolean {
  if (a.rtindex !== b.rtindex) {
    return false;
  }
  return true;
}

export function _equalJoinExpr(a: JoinExpr, b: JoinExpr): boolean {
  if (a.jointype !== b.jointype) {
    return false;
  }
  if (a.isNatural !== b.isNatural) {
    return false;
  }
  if (!equal(a.larg, b.larg)) {
    return false;
  }
  if (!equal(a.rarg, b.rarg)) {
    return false;
  }
  if (!equal(a.usingClause, b.usingClause)) {
    return false;
  }
  if (!equal(a.join_using_alias, b.join_using_alias)) {
    return false;
  }
  if (!equal(a.quals, b.quals)) {
    return false;
  }
  if (!equal(a.alias, b.alias)) {
    return false;
  }
  if (a.rtindex !== b.rtindex) {
    return false;
  }
  return true;
}

export function _equalFromExpr(a: FromExpr, b: FromExpr): boolean {
  if (!equal(a.fromlist, b.fromlist)) {
    return false;
  }
  if (!equal(a.quals, b.quals)) {
    return false;
  }
  return true;
}

export function _equalOnConflictExpr(a: OnConflictExpr, b: OnConflictExpr): boolean {
  if (a.action !== b.action) {
    return false;
  }
  if (!equal(a.arbiterElems, b.arbiterElems)) {
    return false;
  }
  if (!equal(a.arbiterWhere, b.arbiterWhere)) {
    return false;
  }
  if (a.constraint !== b.constraint) {
    return false;
  }
  if (a.lockStrength !== b.lockStrength) {
    return false;
  }
  if (!equal(a.onConflictSet, b.onConflictSet)) {
    return false;
  }
  if (!equal(a.onConflictWhere, b.onConflictWhere)) {
    return false;
  }
  if (a.exclRelIndex !== b.exclRelIndex) {
    return false;
  }
  if (!equal(a.exclRelTlist, b.exclRelTlist)) {
    return false;
  }
  return true;
}

export function _equalQuery(a: Query, b: Query): boolean {
  if (a.commandType !== b.commandType) {
    return false;
  }
  if (a.querySource !== b.querySource) {
    return false;
  }
  if (a.canSetTag !== b.canSetTag) {
    return false;
  }
  if (!equal(a.utilityStmt, b.utilityStmt)) {
    return false;
  }
  if (a.resultRelation !== b.resultRelation) {
    return false;
  }
  if (a.hasAggs !== b.hasAggs) {
    return false;
  }
  if (a.hasWindowFuncs !== b.hasWindowFuncs) {
    return false;
  }
  if (a.hasTargetSRFs !== b.hasTargetSRFs) {
    return false;
  }
  if (a.hasSubLinks !== b.hasSubLinks) {
    return false;
  }
  if (a.hasDistinctOn !== b.hasDistinctOn) {
    return false;
  }
  if (a.hasRecursive !== b.hasRecursive) {
    return false;
  }
  if (a.hasModifyingCTE !== b.hasModifyingCTE) {
    return false;
  }
  if (a.hasForUpdate !== b.hasForUpdate) {
    return false;
  }
  if (a.hasRowSecurity !== b.hasRowSecurity) {
    return false;
  }
  if (a.hasGroupRTE !== b.hasGroupRTE) {
    return false;
  }
  if (a.isReturn !== b.isReturn) {
    return false;
  }
  if (!equal(a.cteList, b.cteList)) {
    return false;
  }
  if (!equal(a.rtable, b.rtable)) {
    return false;
  }
  if (!equal(a.rteperminfos, b.rteperminfos)) {
    return false;
  }
  if (!equal(a.jointree, b.jointree)) {
    return false;
  }
  if (!equal(a.mergeActionList, b.mergeActionList)) {
    return false;
  }
  if (a.mergeTargetRelation !== b.mergeTargetRelation) {
    return false;
  }
  if (!equal(a.mergeJoinCondition, b.mergeJoinCondition)) {
    return false;
  }
  if (!equal(a.targetList, b.targetList)) {
    return false;
  }
  if (a.override !== b.override) {
    return false;
  }
  if (!equal(a.onConflict, b.onConflict)) {
    return false;
  }
  if (!(a.returningOldAlias !== null && b.returningOldAlias !== null ? strcmp(a.returningOldAlias, b.returningOldAlias) === 0 : samePtr(a.returningOldAlias, b.returningOldAlias))) {
    return false;
  }
  if (!(a.returningNewAlias !== null && b.returningNewAlias !== null ? strcmp(a.returningNewAlias, b.returningNewAlias) === 0 : samePtr(a.returningNewAlias, b.returningNewAlias))) {
    return false;
  }
  if (!equal(a.returningList, b.returningList)) {
    return false;
  }
  if (!equal(a.groupClause, b.groupClause)) {
    return false;
  }
  if (a.groupDistinct !== b.groupDistinct) {
    return false;
  }
  if (!equal(a.groupingSets, b.groupingSets)) {
    return false;
  }
  if (!equal(a.havingQual, b.havingQual)) {
    return false;
  }
  if (!equal(a.windowClause, b.windowClause)) {
    return false;
  }
  if (!equal(a.distinctClause, b.distinctClause)) {
    return false;
  }
  if (!equal(a.sortClause, b.sortClause)) {
    return false;
  }
  if (!equal(a.limitOffset, b.limitOffset)) {
    return false;
  }
  if (!equal(a.limitCount, b.limitCount)) {
    return false;
  }
  if (a.limitOption !== b.limitOption) {
    return false;
  }
  if (!equal(a.rowMarks, b.rowMarks)) {
    return false;
  }
  if (!equal(a.setOperations, b.setOperations)) {
    return false;
  }
  if (!equal(a.constraintDeps, b.constraintDeps)) {
    return false;
  }
  if (!equal(a.withCheckOptions, b.withCheckOptions)) {
    return false;
  }
  return true;
}

export function _equalTypeName(a: TypeName, b: TypeName): boolean {
  if (!equal(a.names, b.names)) {
    return false;
  }
  if (a.typeOid !== b.typeOid) {
    return false;
  }
  if (a.setof !== b.setof) {
    return false;
  }
  if (a.pct_type !== b.pct_type) {
    return false;
  }
  if (!equal(a.typmods, b.typmods)) {
    return false;
  }
  if (a.typemod !== b.typemod) {
    return false;
  }
  if (!equal(a.arrayBounds, b.arrayBounds)) {
    return false;
  }
  return true;
}

export function _equalColumnRef(a: ColumnRef, b: ColumnRef): boolean {
  if (!equal(a.fields, b.fields)) {
    return false;
  }
  return true;
}

export function _equalParamRef(a: ParamRef, b: ParamRef): boolean {
  if (a.number !== b.number) {
    return false;
  }
  return true;
}

export function _equalA_Expr(a: A_Expr, b: A_Expr): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (!equal(a.name, b.name)) {
    return false;
  }
  if (!equal(a.lexpr, b.lexpr)) {
    return false;
  }
  if (!equal(a.rexpr, b.rexpr)) {
    return false;
  }
  return true;
}

export function _equalTypeCast(a: TypeCast, b: TypeCast): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  return true;
}

export function _equalCollateClause(a: CollateClause, b: CollateClause): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (!equal(a.collname, b.collname)) {
    return false;
  }
  return true;
}

export function _equalRoleSpec(a: RoleSpec, b: RoleSpec): boolean {
  if (a.roletype !== b.roletype) {
    return false;
  }
  if (!(a.rolename !== null && b.rolename !== null ? strcmp(a.rolename, b.rolename) === 0 : samePtr(a.rolename, b.rolename))) {
    return false;
  }
  return true;
}

export function _equalFuncCall(a: FuncCall, b: FuncCall): boolean {
  if (!equal(a.funcname, b.funcname)) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (!equal(a.agg_order, b.agg_order)) {
    return false;
  }
  if (!equal(a.agg_filter, b.agg_filter)) {
    return false;
  }
  if (!equal(a.over, b.over)) {
    return false;
  }
  if (a.ignore_nulls !== b.ignore_nulls) {
    return false;
  }
  if (a.agg_within_group !== b.agg_within_group) {
    return false;
  }
  if (a.agg_star !== b.agg_star) {
    return false;
  }
  if (a.agg_distinct !== b.agg_distinct) {
    return false;
  }
  if (a.func_variadic !== b.func_variadic) {
    return false;
  }
  return true;
}

export function _equalA_Star(a: A_Star, b: A_Star): boolean {
  return true;
}

export function _equalA_Indices(a: A_Indices, b: A_Indices): boolean {
  if (a.is_slice !== b.is_slice) {
    return false;
  }
  if (!equal(a.lidx, b.lidx)) {
    return false;
  }
  if (!equal(a.uidx, b.uidx)) {
    return false;
  }
  return true;
}

export function _equalA_Indirection(a: A_Indirection, b: A_Indirection): boolean {
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (!equal(a.indirection, b.indirection)) {
    return false;
  }
  return true;
}

export function _equalA_ArrayExpr(a: A_ArrayExpr, b: A_ArrayExpr): boolean {
  if (!equal(a.elements, b.elements)) {
    return false;
  }
  return true;
}

export function _equalResTarget(a: ResTarget, b: ResTarget): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.indirection, b.indirection)) {
    return false;
  }
  if (!equal(a.val, b.val)) {
    return false;
  }
  return true;
}

export function _equalMultiAssignRef(a: MultiAssignRef, b: MultiAssignRef): boolean {
  if (!equal(a.source, b.source)) {
    return false;
  }
  if (a.colno !== b.colno) {
    return false;
  }
  if (a.ncolumns !== b.ncolumns) {
    return false;
  }
  return true;
}

export function _equalSortBy(a: SortBy, b: SortBy): boolean {
  if (!equal(a.node, b.node)) {
    return false;
  }
  if (a.sortby_dir !== b.sortby_dir) {
    return false;
  }
  if (a.sortby_nulls !== b.sortby_nulls) {
    return false;
  }
  if (!equal(a.useOp, b.useOp)) {
    return false;
  }
  return true;
}

export function _equalWindowDef(a: WindowDef, b: WindowDef): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!(a.refname !== null && b.refname !== null ? strcmp(a.refname, b.refname) === 0 : samePtr(a.refname, b.refname))) {
    return false;
  }
  if (!equal(a.partitionClause, b.partitionClause)) {
    return false;
  }
  if (!equal(a.orderClause, b.orderClause)) {
    return false;
  }
  if (a.frameOptions !== b.frameOptions) {
    return false;
  }
  if (!equal(a.startOffset, b.startOffset)) {
    return false;
  }
  if (!equal(a.endOffset, b.endOffset)) {
    return false;
  }
  return true;
}

export function _equalRangeSubselect(a: RangeSubselect, b: RangeSubselect): boolean {
  if (a.lateral !== b.lateral) {
    return false;
  }
  if (!equal(a.subquery, b.subquery)) {
    return false;
  }
  if (!equal(a.alias, b.alias)) {
    return false;
  }
  return true;
}

export function _equalRangeFunction(a: RangeFunction, b: RangeFunction): boolean {
  if (a.lateral !== b.lateral) {
    return false;
  }
  if (a.ordinality !== b.ordinality) {
    return false;
  }
  if (a.is_rowsfrom !== b.is_rowsfrom) {
    return false;
  }
  if (!equal(a.functions, b.functions)) {
    return false;
  }
  if (!equal(a.alias, b.alias)) {
    return false;
  }
  if (!equal(a.coldeflist, b.coldeflist)) {
    return false;
  }
  return true;
}

export function _equalRangeTableFunc(a: RangeTableFunc, b: RangeTableFunc): boolean {
  if (a.lateral !== b.lateral) {
    return false;
  }
  if (!equal(a.docexpr, b.docexpr)) {
    return false;
  }
  if (!equal(a.rowexpr, b.rowexpr)) {
    return false;
  }
  if (!equal(a.namespaces, b.namespaces)) {
    return false;
  }
  if (!equal(a.columns, b.columns)) {
    return false;
  }
  if (!equal(a.alias, b.alias)) {
    return false;
  }
  return true;
}

export function _equalRangeTableFuncCol(a: RangeTableFuncCol, b: RangeTableFuncCol): boolean {
  if (!(a.colname !== null && b.colname !== null ? strcmp(a.colname, b.colname) === 0 : samePtr(a.colname, b.colname))) {
    return false;
  }
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  if (a.for_ordinality !== b.for_ordinality) {
    return false;
  }
  if (a.is_not_null !== b.is_not_null) {
    return false;
  }
  if (!equal(a.colexpr, b.colexpr)) {
    return false;
  }
  if (!equal(a.coldefexpr, b.coldefexpr)) {
    return false;
  }
  return true;
}

export function _equalRangeTableSample(a: RangeTableSample, b: RangeTableSample): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.method, b.method)) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (!equal(a.repeatable, b.repeatable)) {
    return false;
  }
  return true;
}

export function _equalColumnDef(a: ColumnDef, b: ColumnDef): boolean {
  if (!(a.colname !== null && b.colname !== null ? strcmp(a.colname, b.colname) === 0 : samePtr(a.colname, b.colname))) {
    return false;
  }
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  if (!(a.compression !== null && b.compression !== null ? strcmp(a.compression, b.compression) === 0 : samePtr(a.compression, b.compression))) {
    return false;
  }
  if (a.inhcount !== b.inhcount) {
    return false;
  }
  if (a.is_local !== b.is_local) {
    return false;
  }
  if (a.is_not_null !== b.is_not_null) {
    return false;
  }
  if (a.is_from_type !== b.is_from_type) {
    return false;
  }
  if (a.storage !== b.storage) {
    return false;
  }
  if (!(a.storage_name !== null && b.storage_name !== null ? strcmp(a.storage_name, b.storage_name) === 0 : samePtr(a.storage_name, b.storage_name))) {
    return false;
  }
  if (!equal(a.raw_default, b.raw_default)) {
    return false;
  }
  if (!equal(a.cooked_default, b.cooked_default)) {
    return false;
  }
  if (a.identity !== b.identity) {
    return false;
  }
  if (!equal(a.identitySequence, b.identitySequence)) {
    return false;
  }
  if (a.generated !== b.generated) {
    return false;
  }
  if (!equal(a.collClause, b.collClause)) {
    return false;
  }
  if (a.collOid !== b.collOid) {
    return false;
  }
  if (!equal(a.constraints, b.constraints)) {
    return false;
  }
  if (!equal(a.fdwoptions, b.fdwoptions)) {
    return false;
  }
  return true;
}

export function _equalTableLikeClause(a: TableLikeClause, b: TableLikeClause): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (a.options !== b.options) {
    return false;
  }
  if (a.relationOid !== b.relationOid) {
    return false;
  }
  return true;
}

export function _equalIndexElem(a: IndexElem, b: IndexElem): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (!(a.indexcolname !== null && b.indexcolname !== null ? strcmp(a.indexcolname, b.indexcolname) === 0 : samePtr(a.indexcolname, b.indexcolname))) {
    return false;
  }
  if (!equal(a.collation, b.collation)) {
    return false;
  }
  if (!equal(a.opclass, b.opclass)) {
    return false;
  }
  if (!equal(a.opclassopts, b.opclassopts)) {
    return false;
  }
  if (a.ordering !== b.ordering) {
    return false;
  }
  if (a.nulls_ordering !== b.nulls_ordering) {
    return false;
  }
  return true;
}

export function _equalDefElem(a: DefElem, b: DefElem): boolean {
  if (!(a.defnamespace !== null && b.defnamespace !== null ? strcmp(a.defnamespace, b.defnamespace) === 0 : samePtr(a.defnamespace, b.defnamespace))) {
    return false;
  }
  if (!(a.defname !== null && b.defname !== null ? strcmp(a.defname, b.defname) === 0 : samePtr(a.defname, b.defname))) {
    return false;
  }
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (a.defaction !== b.defaction) {
    return false;
  }
  return true;
}

export function _equalLockingClause(a: LockingClause, b: LockingClause): boolean {
  if (!equal(a.lockedRels, b.lockedRels)) {
    return false;
  }
  if (a.strength !== b.strength) {
    return false;
  }
  if (a.waitPolicy !== b.waitPolicy) {
    return false;
  }
  return true;
}

export function _equalXmlSerialize(a: XmlSerialize, b: XmlSerialize): boolean {
  if (a.xmloption !== b.xmloption) {
    return false;
  }
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  if (a.indent !== b.indent) {
    return false;
  }
  return true;
}

export function _equalPartitionElem(a: PartitionElem, b: PartitionElem): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (!equal(a.collation, b.collation)) {
    return false;
  }
  if (!equal(a.opclass, b.opclass)) {
    return false;
  }
  return true;
}

export function _equalPartitionSpec(a: PartitionSpec, b: PartitionSpec): boolean {
  if (a.strategy !== b.strategy) {
    return false;
  }
  if (!equal(a.partParams, b.partParams)) {
    return false;
  }
  return true;
}

export function _equalPartitionBoundSpec(a: PartitionBoundSpec, b: PartitionBoundSpec): boolean {
  if (a.strategy !== b.strategy) {
    return false;
  }
  if (a.is_default !== b.is_default) {
    return false;
  }
  if (a.modulus !== b.modulus) {
    return false;
  }
  if (a.remainder !== b.remainder) {
    return false;
  }
  if (!equal(a.listdatums, b.listdatums)) {
    return false;
  }
  if (!equal(a.lowerdatums, b.lowerdatums)) {
    return false;
  }
  if (!equal(a.upperdatums, b.upperdatums)) {
    return false;
  }
  return true;
}

export function _equalPartitionRangeDatum(a: PartitionRangeDatum, b: PartitionRangeDatum): boolean {
  if ((a.kind | 0) !== (b.kind | 0)) {
    return false;
  }
  if (!equal(a.value, b.value)) {
    return false;
  }
  return true;
}

export function _equalPartitionCmd(a: PartitionCmd, b: PartitionCmd): boolean {
  if (!equal(a.name, b.name)) {
    return false;
  }
  if (!equal(a.bound, b.bound)) {
    return false;
  }
  if (a.concurrent !== b.concurrent) {
    return false;
  }
  return true;
}

export function _equalRangeTblEntry(a: RangeTblEntry, b: RangeTblEntry): boolean {
  if (!equal(a.alias, b.alias)) {
    return false;
  }
  if (!equal(a.eref, b.eref)) {
    return false;
  }
  if (a.rtekind !== b.rtekind) {
    return false;
  }
  if (a.relid !== b.relid) {
    return false;
  }
  if (a.inh !== b.inh) {
    return false;
  }
  if (a.relkind !== b.relkind) {
    return false;
  }
  if (a.rellockmode !== b.rellockmode) {
    return false;
  }
  if (a.perminfoindex !== b.perminfoindex) {
    return false;
  }
  if (!equal(a.tablesample, b.tablesample)) {
    return false;
  }
  if (!equal(a.subquery, b.subquery)) {
    return false;
  }
  if (a.security_barrier !== b.security_barrier) {
    return false;
  }
  if (a.jointype !== b.jointype) {
    return false;
  }
  if (a.joinmergedcols !== b.joinmergedcols) {
    return false;
  }
  if (!equal(a.joinaliasvars, b.joinaliasvars)) {
    return false;
  }
  if (!equal(a.joinleftcols, b.joinleftcols)) {
    return false;
  }
  if (!equal(a.joinrightcols, b.joinrightcols)) {
    return false;
  }
  if (!equal(a.join_using_alias, b.join_using_alias)) {
    return false;
  }
  if (!equal(a.functions, b.functions)) {
    return false;
  }
  if (a.funcordinality !== b.funcordinality) {
    return false;
  }
  if (!equal(a.tablefunc, b.tablefunc)) {
    return false;
  }
  if (!equal(a.values_lists, b.values_lists)) {
    return false;
  }
  if (!(a.ctename !== null && b.ctename !== null ? strcmp(a.ctename, b.ctename) === 0 : samePtr(a.ctename, b.ctename))) {
    return false;
  }
  if (a.ctelevelsup !== b.ctelevelsup) {
    return false;
  }
  if (a.self_reference !== b.self_reference) {
    return false;
  }
  if (!equal(a.coltypes, b.coltypes)) {
    return false;
  }
  if (!equal(a.coltypmods, b.coltypmods)) {
    return false;
  }
  if (!equal(a.colcollations, b.colcollations)) {
    return false;
  }
  if (!(a.enrname !== null && b.enrname !== null ? strcmp(a.enrname, b.enrname) === 0 : samePtr(a.enrname, b.enrname))) {
    return false;
  }
  if (a.enrtuples !== b.enrtuples) {
    return false;
  }
  if (!equal(a.groupexprs, b.groupexprs)) {
    return false;
  }
  if (a.lateral !== b.lateral) {
    return false;
  }
  if (a.inFromCl !== b.inFromCl) {
    return false;
  }
  if (!equal(a.securityQuals, b.securityQuals)) {
    return false;
  }
  return true;
}

export function _equalRTEPermissionInfo(a: RTEPermissionInfo, b: RTEPermissionInfo): boolean {
  if (a.relid !== b.relid) {
    return false;
  }
  if (a.inh !== b.inh) {
    return false;
  }
  if (a.requiredPerms !== b.requiredPerms) {
    return false;
  }
  if (a.checkAsUser !== b.checkAsUser) {
    return false;
  }
  if (!bms_equal(a.selectedCols, b.selectedCols)) {
    return false;
  }
  if (!bms_equal(a.insertedCols, b.insertedCols)) {
    return false;
  }
  if (!bms_equal(a.updatedCols, b.updatedCols)) {
    return false;
  }
  return true;
}

export function _equalRangeTblFunction(a: RangeTblFunction, b: RangeTblFunction): boolean {
  if (!equal(a.funcexpr, b.funcexpr)) {
    return false;
  }
  if (a.funccolcount !== b.funccolcount) {
    return false;
  }
  if (!equal(a.funccolnames, b.funccolnames)) {
    return false;
  }
  if (!equal(a.funccoltypes, b.funccoltypes)) {
    return false;
  }
  if (!equal(a.funccoltypmods, b.funccoltypmods)) {
    return false;
  }
  if (!equal(a.funccolcollations, b.funccolcollations)) {
    return false;
  }
  if (!bms_equal(a.funcparams, b.funcparams)) {
    return false;
  }
  return true;
}

export function _equalTableSampleClause(a: TableSampleClause, b: TableSampleClause): boolean {
  if (a.tsmhandler !== b.tsmhandler) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (!equal(a.repeatable, b.repeatable)) {
    return false;
  }
  return true;
}

export function _equalWithCheckOption(a: WithCheckOption, b: WithCheckOption): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (!(a.relname !== null && b.relname !== null ? strcmp(a.relname, b.relname) === 0 : samePtr(a.relname, b.relname))) {
    return false;
  }
  if (!(a.polname !== null && b.polname !== null ? strcmp(a.polname, b.polname) === 0 : samePtr(a.polname, b.polname))) {
    return false;
  }
  if (!equal(a.qual, b.qual)) {
    return false;
  }
  if (a.cascaded !== b.cascaded) {
    return false;
  }
  return true;
}

export function _equalSortGroupClause(a: SortGroupClause, b: SortGroupClause): boolean {
  if (a.tleSortGroupRef !== b.tleSortGroupRef) {
    return false;
  }
  if (a.eqop !== b.eqop) {
    return false;
  }
  if (a.sortop !== b.sortop) {
    return false;
  }
  if (a.reverse_sort !== b.reverse_sort) {
    return false;
  }
  if (a.nulls_first !== b.nulls_first) {
    return false;
  }
  if (a.hashable !== b.hashable) {
    return false;
  }
  return true;
}

export function _equalGroupingSet(a: GroupingSet, b: GroupingSet): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (!equal(a.content, b.content)) {
    return false;
  }
  return true;
}

export function _equalWindowClause(a: WindowClause, b: WindowClause): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!(a.refname !== null && b.refname !== null ? strcmp(a.refname, b.refname) === 0 : samePtr(a.refname, b.refname))) {
    return false;
  }
  if (!equal(a.partitionClause, b.partitionClause)) {
    return false;
  }
  if (!equal(a.orderClause, b.orderClause)) {
    return false;
  }
  if (a.frameOptions !== b.frameOptions) {
    return false;
  }
  if (!equal(a.startOffset, b.startOffset)) {
    return false;
  }
  if (!equal(a.endOffset, b.endOffset)) {
    return false;
  }
  if (a.startInRangeFunc !== b.startInRangeFunc) {
    return false;
  }
  if (a.endInRangeFunc !== b.endInRangeFunc) {
    return false;
  }
  if (a.inRangeColl !== b.inRangeColl) {
    return false;
  }
  if (a.inRangeAsc !== b.inRangeAsc) {
    return false;
  }
  if (a.inRangeNullsFirst !== b.inRangeNullsFirst) {
    return false;
  }
  if (a.winref !== b.winref) {
    return false;
  }
  if (a.copiedOrder !== b.copiedOrder) {
    return false;
  }
  return true;
}

export function _equalRowMarkClause(a: RowMarkClause, b: RowMarkClause): boolean {
  if (a.rti !== b.rti) {
    return false;
  }
  if (a.strength !== b.strength) {
    return false;
  }
  if (a.waitPolicy !== b.waitPolicy) {
    return false;
  }
  if (a.pushedDown !== b.pushedDown) {
    return false;
  }
  return true;
}

export function _equalWithClause(a: WithClause, b: WithClause): boolean {
  if (!equal(a.ctes, b.ctes)) {
    return false;
  }
  if (a.recursive !== b.recursive) {
    return false;
  }
  return true;
}

export function _equalInferClause(a: InferClause, b: InferClause): boolean {
  if (!equal(a.indexElems, b.indexElems)) {
    return false;
  }
  if (!equal(a.whereClause, b.whereClause)) {
    return false;
  }
  if (!(a.conname !== null && b.conname !== null ? strcmp(a.conname, b.conname) === 0 : samePtr(a.conname, b.conname))) {
    return false;
  }
  return true;
}

export function _equalOnConflictClause(a: OnConflictClause, b: OnConflictClause): boolean {
  if (a.action !== b.action) {
    return false;
  }
  if (!equal(a.infer, b.infer)) {
    return false;
  }
  if (a.lockStrength !== b.lockStrength) {
    return false;
  }
  if (!equal(a.targetList, b.targetList)) {
    return false;
  }
  if (!equal(a.whereClause, b.whereClause)) {
    return false;
  }
  return true;
}

export function _equalCTESearchClause(a: CTESearchClause, b: CTESearchClause): boolean {
  if (!equal(a.search_col_list, b.search_col_list)) {
    return false;
  }
  if (a.search_breadth_first !== b.search_breadth_first) {
    return false;
  }
  if (!(a.search_seq_column !== null && b.search_seq_column !== null ? strcmp(a.search_seq_column, b.search_seq_column) === 0 : samePtr(a.search_seq_column, b.search_seq_column))) {
    return false;
  }
  return true;
}

export function _equalCTECycleClause(a: CTECycleClause, b: CTECycleClause): boolean {
  if (!equal(a.cycle_col_list, b.cycle_col_list)) {
    return false;
  }
  if (!(a.cycle_mark_column !== null && b.cycle_mark_column !== null ? strcmp(a.cycle_mark_column, b.cycle_mark_column) === 0 : samePtr(a.cycle_mark_column, b.cycle_mark_column))) {
    return false;
  }
  if (!equal(a.cycle_mark_value, b.cycle_mark_value)) {
    return false;
  }
  if (!equal(a.cycle_mark_default, b.cycle_mark_default)) {
    return false;
  }
  if (!(a.cycle_path_column !== null && b.cycle_path_column !== null ? strcmp(a.cycle_path_column, b.cycle_path_column) === 0 : samePtr(a.cycle_path_column, b.cycle_path_column))) {
    return false;
  }
  if (a.cycle_mark_type !== b.cycle_mark_type) {
    return false;
  }
  if (a.cycle_mark_typmod !== b.cycle_mark_typmod) {
    return false;
  }
  if (a.cycle_mark_collation !== b.cycle_mark_collation) {
    return false;
  }
  if (a.cycle_mark_neop !== b.cycle_mark_neop) {
    return false;
  }
  return true;
}

export function _equalCommonTableExpr(a: CommonTableExpr, b: CommonTableExpr): boolean {
  if (!(a.ctename !== null && b.ctename !== null ? strcmp(a.ctename, b.ctename) === 0 : samePtr(a.ctename, b.ctename))) {
    return false;
  }
  if (!equal(a.aliascolnames, b.aliascolnames)) {
    return false;
  }
  if (a.ctematerialized !== b.ctematerialized) {
    return false;
  }
  if (!equal(a.ctequery, b.ctequery)) {
    return false;
  }
  if (!equal(a.search_clause, b.search_clause)) {
    return false;
  }
  if (!equal(a.cycle_clause, b.cycle_clause)) {
    return false;
  }
  if (a.cterecursive !== b.cterecursive) {
    return false;
  }
  if (a.cterefcount !== b.cterefcount) {
    return false;
  }
  if (!equal(a.ctecolnames, b.ctecolnames)) {
    return false;
  }
  if (!equal(a.ctecoltypes, b.ctecoltypes)) {
    return false;
  }
  if (!equal(a.ctecoltypmods, b.ctecoltypmods)) {
    return false;
  }
  if (!equal(a.ctecolcollations, b.ctecolcollations)) {
    return false;
  }
  return true;
}

export function _equalMergeWhenClause(a: MergeWhenClause, b: MergeWhenClause): boolean {
  if (a.matchKind !== b.matchKind) {
    return false;
  }
  if (a.commandType !== b.commandType) {
    return false;
  }
  if (a.override !== b.override) {
    return false;
  }
  if (!equal(a.condition, b.condition)) {
    return false;
  }
  if (!equal(a.targetList, b.targetList)) {
    return false;
  }
  if (!equal(a.values, b.values)) {
    return false;
  }
  return true;
}

export function _equalReturningOption(a: ReturningOption, b: ReturningOption): boolean {
  if (a.option !== b.option) {
    return false;
  }
  if (!(a.value !== null && b.value !== null ? strcmp(a.value, b.value) === 0 : samePtr(a.value, b.value))) {
    return false;
  }
  return true;
}

export function _equalReturningClause(a: ReturningClause, b: ReturningClause): boolean {
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (!equal(a.exprs, b.exprs)) {
    return false;
  }
  return true;
}

export function _equalTriggerTransition(a: TriggerTransition, b: TriggerTransition): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (a.isNew !== b.isNew) {
    return false;
  }
  if (a.isTable !== b.isTable) {
    return false;
  }
  return true;
}

export function _equalJsonOutput(a: JsonOutput, b: JsonOutput): boolean {
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  if (!equal(a.returning, b.returning)) {
    return false;
  }
  return true;
}

export function _equalJsonArgument(a: JsonArgument, b: JsonArgument): boolean {
  if (!equal(a.val, b.val)) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  return true;
}

export function _equalJsonFuncExpr(a: JsonFuncExpr, b: JsonFuncExpr): boolean {
  if (a.op !== b.op) {
    return false;
  }
  if (!(a.column_name !== null && b.column_name !== null ? strcmp(a.column_name, b.column_name) === 0 : samePtr(a.column_name, b.column_name))) {
    return false;
  }
  if (!equal(a.context_item, b.context_item)) {
    return false;
  }
  if (!equal(a.pathspec, b.pathspec)) {
    return false;
  }
  if (!equal(a.passing, b.passing)) {
    return false;
  }
  if (!equal(a.output, b.output)) {
    return false;
  }
  if (!equal(a.on_empty, b.on_empty)) {
    return false;
  }
  if (!equal(a.on_error, b.on_error)) {
    return false;
  }
  if (a.wrapper !== b.wrapper) {
    return false;
  }
  if (a.quotes !== b.quotes) {
    return false;
  }
  return true;
}

export function _equalJsonTablePathSpec(a: JsonTablePathSpec, b: JsonTablePathSpec): boolean {
  if (!equal(a.string, b.string)) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  return true;
}

export function _equalJsonTable(a: JsonTable, b: JsonTable): boolean {
  if (!equal(a.context_item, b.context_item)) {
    return false;
  }
  if (!equal(a.pathspec, b.pathspec)) {
    return false;
  }
  if (!equal(a.passing, b.passing)) {
    return false;
  }
  if (!equal(a.columns, b.columns)) {
    return false;
  }
  if (!equal(a.on_error, b.on_error)) {
    return false;
  }
  if (!equal(a.alias, b.alias)) {
    return false;
  }
  if (a.lateral !== b.lateral) {
    return false;
  }
  return true;
}

export function _equalJsonTableColumn(a: JsonTableColumn, b: JsonTableColumn): boolean {
  if (a.coltype !== b.coltype) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  if (!equal(a.pathspec, b.pathspec)) {
    return false;
  }
  if (!equal(a.format, b.format)) {
    return false;
  }
  if (a.wrapper !== b.wrapper) {
    return false;
  }
  if (a.quotes !== b.quotes) {
    return false;
  }
  if (!equal(a.columns, b.columns)) {
    return false;
  }
  if (!equal(a.on_empty, b.on_empty)) {
    return false;
  }
  if (!equal(a.on_error, b.on_error)) {
    return false;
  }
  return true;
}

export function _equalJsonKeyValue(a: JsonKeyValue, b: JsonKeyValue): boolean {
  if (!equal(a.key, b.key)) {
    return false;
  }
  if (!equal(a.value, b.value)) {
    return false;
  }
  return true;
}

export function _equalJsonParseExpr(a: JsonParseExpr, b: JsonParseExpr): boolean {
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (!equal(a.output, b.output)) {
    return false;
  }
  if (a.unique_keys !== b.unique_keys) {
    return false;
  }
  return true;
}

export function _equalJsonScalarExpr(a: JsonScalarExpr, b: JsonScalarExpr): boolean {
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (!equal(a.output, b.output)) {
    return false;
  }
  return true;
}

export function _equalJsonSerializeExpr(a: JsonSerializeExpr, b: JsonSerializeExpr): boolean {
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (!equal(a.output, b.output)) {
    return false;
  }
  return true;
}

export function _equalJsonObjectConstructor(a: JsonObjectConstructor, b: JsonObjectConstructor): boolean {
  if (!equal(a.exprs, b.exprs)) {
    return false;
  }
  if (!equal(a.output, b.output)) {
    return false;
  }
  if (a.absent_on_null !== b.absent_on_null) {
    return false;
  }
  if (a.unique !== b.unique) {
    return false;
  }
  return true;
}

export function _equalJsonArrayConstructor(a: JsonArrayConstructor, b: JsonArrayConstructor): boolean {
  if (!equal(a.exprs, b.exprs)) {
    return false;
  }
  if (!equal(a.output, b.output)) {
    return false;
  }
  if (a.absent_on_null !== b.absent_on_null) {
    return false;
  }
  return true;
}

export function _equalJsonArrayQueryConstructor(a: JsonArrayQueryConstructor, b: JsonArrayQueryConstructor): boolean {
  if (!equal(a.query, b.query)) {
    return false;
  }
  if (!equal(a.output, b.output)) {
    return false;
  }
  if (!equal(a.format, b.format)) {
    return false;
  }
  if (a.absent_on_null !== b.absent_on_null) {
    return false;
  }
  return true;
}

export function _equalJsonAggConstructor(a: JsonAggConstructor, b: JsonAggConstructor): boolean {
  if (!equal(a.output, b.output)) {
    return false;
  }
  if (!equal(a.agg_filter, b.agg_filter)) {
    return false;
  }
  if (!equal(a.agg_order, b.agg_order)) {
    return false;
  }
  if (!equal(a.over, b.over)) {
    return false;
  }
  return true;
}

export function _equalJsonObjectAgg(a: JsonObjectAgg, b: JsonObjectAgg): boolean {
  if (!equal(a.constructor_, b.constructor_)) {
    return false;
  }
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (a.absent_on_null !== b.absent_on_null) {
    return false;
  }
  if (a.unique !== b.unique) {
    return false;
  }
  return true;
}

export function _equalJsonArrayAgg(a: JsonArrayAgg, b: JsonArrayAgg): boolean {
  if (!equal(a.constructor_, b.constructor_)) {
    return false;
  }
  if (!equal(a.arg, b.arg)) {
    return false;
  }
  if (a.absent_on_null !== b.absent_on_null) {
    return false;
  }
  return true;
}

export function _equalRawStmt(a: RawStmt, b: RawStmt): boolean {
  if (!equal(a.stmt, b.stmt)) {
    return false;
  }
  return true;
}

export function _equalInsertStmt(a: InsertStmt, b: InsertStmt): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.cols, b.cols)) {
    return false;
  }
  if (!equal(a.selectStmt, b.selectStmt)) {
    return false;
  }
  if (!equal(a.onConflictClause, b.onConflictClause)) {
    return false;
  }
  if (!equal(a.returningClause, b.returningClause)) {
    return false;
  }
  if (!equal(a.withClause, b.withClause)) {
    return false;
  }
  if (a.override !== b.override) {
    return false;
  }
  return true;
}

export function _equalDeleteStmt(a: DeleteStmt, b: DeleteStmt): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.usingClause, b.usingClause)) {
    return false;
  }
  if (!equal(a.whereClause, b.whereClause)) {
    return false;
  }
  if (!equal(a.returningClause, b.returningClause)) {
    return false;
  }
  if (!equal(a.withClause, b.withClause)) {
    return false;
  }
  return true;
}

export function _equalUpdateStmt(a: UpdateStmt, b: UpdateStmt): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.targetList, b.targetList)) {
    return false;
  }
  if (!equal(a.whereClause, b.whereClause)) {
    return false;
  }
  if (!equal(a.fromClause, b.fromClause)) {
    return false;
  }
  if (!equal(a.returningClause, b.returningClause)) {
    return false;
  }
  if (!equal(a.withClause, b.withClause)) {
    return false;
  }
  return true;
}

export function _equalMergeStmt(a: MergeStmt, b: MergeStmt): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.sourceRelation, b.sourceRelation)) {
    return false;
  }
  if (!equal(a.joinCondition, b.joinCondition)) {
    return false;
  }
  if (!equal(a.mergeWhenClauses, b.mergeWhenClauses)) {
    return false;
  }
  if (!equal(a.returningClause, b.returningClause)) {
    return false;
  }
  if (!equal(a.withClause, b.withClause)) {
    return false;
  }
  return true;
}

export function _equalSelectStmt(a: SelectStmt, b: SelectStmt): boolean {
  if (!equal(a.distinctClause, b.distinctClause)) {
    return false;
  }
  if (!equal(a.intoClause, b.intoClause)) {
    return false;
  }
  if (!equal(a.targetList, b.targetList)) {
    return false;
  }
  if (!equal(a.fromClause, b.fromClause)) {
    return false;
  }
  if (!equal(a.whereClause, b.whereClause)) {
    return false;
  }
  if (!equal(a.groupClause, b.groupClause)) {
    return false;
  }
  if (a.groupDistinct !== b.groupDistinct) {
    return false;
  }
  if (!equal(a.havingClause, b.havingClause)) {
    return false;
  }
  if (!equal(a.windowClause, b.windowClause)) {
    return false;
  }
  if (!equal(a.valuesLists, b.valuesLists)) {
    return false;
  }
  if (!equal(a.sortClause, b.sortClause)) {
    return false;
  }
  if (!equal(a.limitOffset, b.limitOffset)) {
    return false;
  }
  if (!equal(a.limitCount, b.limitCount)) {
    return false;
  }
  if (a.limitOption !== b.limitOption) {
    return false;
  }
  if (!equal(a.lockingClause, b.lockingClause)) {
    return false;
  }
  if (!equal(a.withClause, b.withClause)) {
    return false;
  }
  if (a.op !== b.op) {
    return false;
  }
  if (a.all !== b.all) {
    return false;
  }
  if (!equal(a.larg, b.larg)) {
    return false;
  }
  if (!equal(a.rarg, b.rarg)) {
    return false;
  }
  return true;
}

export function _equalSetOperationStmt(a: SetOperationStmt, b: SetOperationStmt): boolean {
  if (a.op !== b.op) {
    return false;
  }
  if (a.all !== b.all) {
    return false;
  }
  if (!equal(a.larg, b.larg)) {
    return false;
  }
  if (!equal(a.rarg, b.rarg)) {
    return false;
  }
  if (!equal(a.colTypes, b.colTypes)) {
    return false;
  }
  if (!equal(a.colTypmods, b.colTypmods)) {
    return false;
  }
  if (!equal(a.colCollations, b.colCollations)) {
    return false;
  }
  if (!equal(a.groupClauses, b.groupClauses)) {
    return false;
  }
  return true;
}

export function _equalReturnStmt(a: ReturnStmt, b: ReturnStmt): boolean {
  if (!equal(a.returnval, b.returnval)) {
    return false;
  }
  return true;
}

export function _equalPLAssignStmt(a: PLAssignStmt, b: PLAssignStmt): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.indirection, b.indirection)) {
    return false;
  }
  if (a.nnames !== b.nnames) {
    return false;
  }
  if (!equal(a.val, b.val)) {
    return false;
  }
  return true;
}

export function _equalCreateSchemaStmt(a: CreateSchemaStmt, b: CreateSchemaStmt): boolean {
  if (!(a.schemaname !== null && b.schemaname !== null ? strcmp(a.schemaname, b.schemaname) === 0 : samePtr(a.schemaname, b.schemaname))) {
    return false;
  }
  if (!equal(a.authrole, b.authrole)) {
    return false;
  }
  if (!equal(a.schemaElts, b.schemaElts)) {
    return false;
  }
  if (a.if_not_exists !== b.if_not_exists) {
    return false;
  }
  return true;
}

export function _equalAlterTableStmt(a: AlterTableStmt, b: AlterTableStmt): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.cmds, b.cmds)) {
    return false;
  }
  if (a.objtype !== b.objtype) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  return true;
}

export function _equalAlterTableCmd(a: AlterTableCmd, b: AlterTableCmd): boolean {
  if (a.subtype !== b.subtype) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (a.num !== b.num) {
    return false;
  }
  if (!equal(a.newowner, b.newowner)) {
    return false;
  }
  if (!equal(a.def, b.def)) {
    return false;
  }
  if (a.behavior !== b.behavior) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  if (a.recurse !== b.recurse) {
    return false;
  }
  return true;
}

export function _equalATAlterConstraint(a: ATAlterConstraint, b: ATAlterConstraint): boolean {
  if (!(a.conname !== null && b.conname !== null ? strcmp(a.conname, b.conname) === 0 : samePtr(a.conname, b.conname))) {
    return false;
  }
  if (a.alterEnforceability !== b.alterEnforceability) {
    return false;
  }
  if (a.is_enforced !== b.is_enforced) {
    return false;
  }
  if (a.alterDeferrability !== b.alterDeferrability) {
    return false;
  }
  if (a.deferrable !== b.deferrable) {
    return false;
  }
  if (a.initdeferred !== b.initdeferred) {
    return false;
  }
  if (a.alterInheritability !== b.alterInheritability) {
    return false;
  }
  if (a.noinherit !== b.noinherit) {
    return false;
  }
  return true;
}

export function _equalReplicaIdentityStmt(a: ReplicaIdentityStmt, b: ReplicaIdentityStmt): boolean {
  if (a.identity_type !== b.identity_type) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  return true;
}

export function _equalAlterCollationStmt(a: AlterCollationStmt, b: AlterCollationStmt): boolean {
  if (!equal(a.collname, b.collname)) {
    return false;
  }
  return true;
}

export function _equalAlterDomainStmt(a: AlterDomainStmt, b: AlterDomainStmt): boolean {
  if (a.subtype !== b.subtype) {
    return false;
  }
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.def, b.def)) {
    return false;
  }
  if (a.behavior !== b.behavior) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  return true;
}

export function _equalGrantStmt(a: GrantStmt, b: GrantStmt): boolean {
  if (a.is_grant !== b.is_grant) {
    return false;
  }
  if (a.targtype !== b.targtype) {
    return false;
  }
  if (a.objtype !== b.objtype) {
    return false;
  }
  if (!equal(a.objects, b.objects)) {
    return false;
  }
  if (!equal(a.privileges, b.privileges)) {
    return false;
  }
  if (!equal(a.grantees, b.grantees)) {
    return false;
  }
  if (a.grant_option !== b.grant_option) {
    return false;
  }
  if (!equal(a.grantor, b.grantor)) {
    return false;
  }
  if (a.behavior !== b.behavior) {
    return false;
  }
  return true;
}

export function _equalObjectWithArgs(a: ObjectWithArgs, b: ObjectWithArgs): boolean {
  if (!equal(a.objname, b.objname)) {
    return false;
  }
  if (!equal(a.objargs, b.objargs)) {
    return false;
  }
  if (!equal(a.objfuncargs, b.objfuncargs)) {
    return false;
  }
  if (a.args_unspecified !== b.args_unspecified) {
    return false;
  }
  return true;
}

export function _equalAccessPriv(a: AccessPriv, b: AccessPriv): boolean {
  if (!(a.priv_name !== null && b.priv_name !== null ? strcmp(a.priv_name, b.priv_name) === 0 : samePtr(a.priv_name, b.priv_name))) {
    return false;
  }
  if (!equal(a.cols, b.cols)) {
    return false;
  }
  return true;
}

export function _equalGrantRoleStmt(a: GrantRoleStmt, b: GrantRoleStmt): boolean {
  if (!equal(a.granted_roles, b.granted_roles)) {
    return false;
  }
  if (!equal(a.grantee_roles, b.grantee_roles)) {
    return false;
  }
  if (a.is_grant !== b.is_grant) {
    return false;
  }
  if (!equal(a.opt, b.opt)) {
    return false;
  }
  if (!equal(a.grantor, b.grantor)) {
    return false;
  }
  if (a.behavior !== b.behavior) {
    return false;
  }
  return true;
}

export function _equalAlterDefaultPrivilegesStmt(a: AlterDefaultPrivilegesStmt, b: AlterDefaultPrivilegesStmt): boolean {
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (!equal(a.action, b.action)) {
    return false;
  }
  return true;
}

export function _equalCopyStmt(a: CopyStmt, b: CopyStmt): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.query, b.query)) {
    return false;
  }
  if (!equal(a.attlist, b.attlist)) {
    return false;
  }
  if (a.is_from !== b.is_from) {
    return false;
  }
  if (a.is_program !== b.is_program) {
    return false;
  }
  if (!(a.filename !== null && b.filename !== null ? strcmp(a.filename, b.filename) === 0 : samePtr(a.filename, b.filename))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (!equal(a.whereClause, b.whereClause)) {
    return false;
  }
  return true;
}

export function _equalVariableSetStmt(a: VariableSetStmt, b: VariableSetStmt): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (a.jumble_args !== b.jumble_args) {
    return false;
  }
  if (a.is_local !== b.is_local) {
    return false;
  }
  return true;
}

export function _equalVariableShowStmt(a: VariableShowStmt, b: VariableShowStmt): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  return true;
}

export function _equalCreateStmt(a: CreateStmt, b: CreateStmt): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.tableElts, b.tableElts)) {
    return false;
  }
  if (!equal(a.inhRelations, b.inhRelations)) {
    return false;
  }
  if (!equal(a.partbound, b.partbound)) {
    return false;
  }
  if (!equal(a.partspec, b.partspec)) {
    return false;
  }
  if (!equal(a.ofTypename, b.ofTypename)) {
    return false;
  }
  if (!equal(a.constraints, b.constraints)) {
    return false;
  }
  if (!equal(a.nnconstraints, b.nnconstraints)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (a.oncommit !== b.oncommit) {
    return false;
  }
  if (!(a.tablespacename !== null && b.tablespacename !== null ? strcmp(a.tablespacename, b.tablespacename) === 0 : samePtr(a.tablespacename, b.tablespacename))) {
    return false;
  }
  if (!(a.accessMethod !== null && b.accessMethod !== null ? strcmp(a.accessMethod, b.accessMethod) === 0 : samePtr(a.accessMethod, b.accessMethod))) {
    return false;
  }
  if (a.if_not_exists !== b.if_not_exists) {
    return false;
  }
  return true;
}

export function _equalConstraint(a: Constraint, b: Constraint): boolean {
  if (a.contype !== b.contype) {
    return false;
  }
  if (!(a.conname !== null && b.conname !== null ? strcmp(a.conname, b.conname) === 0 : samePtr(a.conname, b.conname))) {
    return false;
  }
  if (a.deferrable !== b.deferrable) {
    return false;
  }
  if (a.initdeferred !== b.initdeferred) {
    return false;
  }
  if (a.is_enforced !== b.is_enforced) {
    return false;
  }
  if (a.skip_validation !== b.skip_validation) {
    return false;
  }
  if (a.initially_valid !== b.initially_valid) {
    return false;
  }
  if (a.is_no_inherit !== b.is_no_inherit) {
    return false;
  }
  if (!equal(a.raw_expr, b.raw_expr)) {
    return false;
  }
  if (!(a.cooked_expr !== null && b.cooked_expr !== null ? strcmp(a.cooked_expr, b.cooked_expr) === 0 : samePtr(a.cooked_expr, b.cooked_expr))) {
    return false;
  }
  if (a.generated_when !== b.generated_when) {
    return false;
  }
  if (a.generated_kind !== b.generated_kind) {
    return false;
  }
  if (a.nulls_not_distinct !== b.nulls_not_distinct) {
    return false;
  }
  if (!equal(a.keys, b.keys)) {
    return false;
  }
  if (a.without_overlaps !== b.without_overlaps) {
    return false;
  }
  if (!equal(a.including, b.including)) {
    return false;
  }
  if (!equal(a.exclusions, b.exclusions)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (!(a.indexname !== null && b.indexname !== null ? strcmp(a.indexname, b.indexname) === 0 : samePtr(a.indexname, b.indexname))) {
    return false;
  }
  if (!(a.indexspace !== null && b.indexspace !== null ? strcmp(a.indexspace, b.indexspace) === 0 : samePtr(a.indexspace, b.indexspace))) {
    return false;
  }
  if (a.reset_default_tblspc !== b.reset_default_tblspc) {
    return false;
  }
  if (!(a.access_method !== null && b.access_method !== null ? strcmp(a.access_method, b.access_method) === 0 : samePtr(a.access_method, b.access_method))) {
    return false;
  }
  if (!equal(a.where_clause, b.where_clause)) {
    return false;
  }
  if (!equal(a.pktable, b.pktable)) {
    return false;
  }
  if (!equal(a.fk_attrs, b.fk_attrs)) {
    return false;
  }
  if (!equal(a.pk_attrs, b.pk_attrs)) {
    return false;
  }
  if (a.fk_with_period !== b.fk_with_period) {
    return false;
  }
  if (a.pk_with_period !== b.pk_with_period) {
    return false;
  }
  if (a.fk_matchtype !== b.fk_matchtype) {
    return false;
  }
  if (a.fk_upd_action !== b.fk_upd_action) {
    return false;
  }
  if (a.fk_del_action !== b.fk_del_action) {
    return false;
  }
  if (!equal(a.fk_del_set_cols, b.fk_del_set_cols)) {
    return false;
  }
  if (!equal(a.old_conpfeqop, b.old_conpfeqop)) {
    return false;
  }
  if (a.old_pktable_oid !== b.old_pktable_oid) {
    return false;
  }
  return true;
}

export function _equalCreateTableSpaceStmt(a: CreateTableSpaceStmt, b: CreateTableSpaceStmt): boolean {
  if (!(a.tablespacename !== null && b.tablespacename !== null ? strcmp(a.tablespacename, b.tablespacename) === 0 : samePtr(a.tablespacename, b.tablespacename))) {
    return false;
  }
  if (!equal(a.owner, b.owner)) {
    return false;
  }
  if (!(a.location !== null && b.location !== null ? strcmp(a.location, b.location) === 0 : samePtr(a.location, b.location))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalDropTableSpaceStmt(a: DropTableSpaceStmt, b: DropTableSpaceStmt): boolean {
  if (!(a.tablespacename !== null && b.tablespacename !== null ? strcmp(a.tablespacename, b.tablespacename) === 0 : samePtr(a.tablespacename, b.tablespacename))) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  return true;
}

export function _equalAlterTableSpaceOptionsStmt(a: AlterTableSpaceOptionsStmt, b: AlterTableSpaceOptionsStmt): boolean {
  if (!(a.tablespacename !== null && b.tablespacename !== null ? strcmp(a.tablespacename, b.tablespacename) === 0 : samePtr(a.tablespacename, b.tablespacename))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (a.isReset !== b.isReset) {
    return false;
  }
  return true;
}

export function _equalAlterTableMoveAllStmt(a: AlterTableMoveAllStmt, b: AlterTableMoveAllStmt): boolean {
  if (!(a.orig_tablespacename !== null && b.orig_tablespacename !== null ? strcmp(a.orig_tablespacename, b.orig_tablespacename) === 0 : samePtr(a.orig_tablespacename, b.orig_tablespacename))) {
    return false;
  }
  if (a.objtype !== b.objtype) {
    return false;
  }
  if (!equal(a.roles, b.roles)) {
    return false;
  }
  if (!(a.new_tablespacename !== null && b.new_tablespacename !== null ? strcmp(a.new_tablespacename, b.new_tablespacename) === 0 : samePtr(a.new_tablespacename, b.new_tablespacename))) {
    return false;
  }
  if (a.nowait !== b.nowait) {
    return false;
  }
  return true;
}

export function _equalCreateExtensionStmt(a: CreateExtensionStmt, b: CreateExtensionStmt): boolean {
  if (!(a.extname !== null && b.extname !== null ? strcmp(a.extname, b.extname) === 0 : samePtr(a.extname, b.extname))) {
    return false;
  }
  if (a.if_not_exists !== b.if_not_exists) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterExtensionStmt(a: AlterExtensionStmt, b: AlterExtensionStmt): boolean {
  if (!(a.extname !== null && b.extname !== null ? strcmp(a.extname, b.extname) === 0 : samePtr(a.extname, b.extname))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterExtensionContentsStmt(a: AlterExtensionContentsStmt, b: AlterExtensionContentsStmt): boolean {
  if (!(a.extname !== null && b.extname !== null ? strcmp(a.extname, b.extname) === 0 : samePtr(a.extname, b.extname))) {
    return false;
  }
  if (a.action !== b.action) {
    return false;
  }
  if (a.objtype !== b.objtype) {
    return false;
  }
  if (!equal(a.object, b.object)) {
    return false;
  }
  return true;
}

export function _equalCreateFdwStmt(a: CreateFdwStmt, b: CreateFdwStmt): boolean {
  if (!(a.fdwname !== null && b.fdwname !== null ? strcmp(a.fdwname, b.fdwname) === 0 : samePtr(a.fdwname, b.fdwname))) {
    return false;
  }
  if (!equal(a.func_options, b.func_options)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterFdwStmt(a: AlterFdwStmt, b: AlterFdwStmt): boolean {
  if (!(a.fdwname !== null && b.fdwname !== null ? strcmp(a.fdwname, b.fdwname) === 0 : samePtr(a.fdwname, b.fdwname))) {
    return false;
  }
  if (!equal(a.func_options, b.func_options)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalCreateForeignServerStmt(a: CreateForeignServerStmt, b: CreateForeignServerStmt): boolean {
  if (!(a.servername !== null && b.servername !== null ? strcmp(a.servername, b.servername) === 0 : samePtr(a.servername, b.servername))) {
    return false;
  }
  if (!(a.servertype !== null && b.servertype !== null ? strcmp(a.servertype, b.servertype) === 0 : samePtr(a.servertype, b.servertype))) {
    return false;
  }
  if (!(a.version !== null && b.version !== null ? strcmp(a.version, b.version) === 0 : samePtr(a.version, b.version))) {
    return false;
  }
  if (!(a.fdwname !== null && b.fdwname !== null ? strcmp(a.fdwname, b.fdwname) === 0 : samePtr(a.fdwname, b.fdwname))) {
    return false;
  }
  if (a.if_not_exists !== b.if_not_exists) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterForeignServerStmt(a: AlterForeignServerStmt, b: AlterForeignServerStmt): boolean {
  if (!(a.servername !== null && b.servername !== null ? strcmp(a.servername, b.servername) === 0 : samePtr(a.servername, b.servername))) {
    return false;
  }
  if (!(a.version !== null && b.version !== null ? strcmp(a.version, b.version) === 0 : samePtr(a.version, b.version))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (a.has_version !== b.has_version) {
    return false;
  }
  return true;
}

export function _equalCreateForeignTableStmt(a: CreateForeignTableStmt, b: CreateForeignTableStmt): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.tableElts, b.tableElts)) {
    return false;
  }
  if (!equal(a.inhRelations, b.inhRelations)) {
    return false;
  }
  if (!equal(a.partbound, b.partbound)) {
    return false;
  }
  if (!equal(a.partspec, b.partspec)) {
    return false;
  }
  if (!equal(a.ofTypename, b.ofTypename)) {
    return false;
  }
  if (!equal(a.constraints, b.constraints)) {
    return false;
  }
  if (!equal(a.nnconstraints, b.nnconstraints)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (a.oncommit !== b.oncommit) {
    return false;
  }
  if (!(a.tablespacename !== null && b.tablespacename !== null ? strcmp(a.tablespacename, b.tablespacename) === 0 : samePtr(a.tablespacename, b.tablespacename))) {
    return false;
  }
  if (!(a.accessMethod !== null && b.accessMethod !== null ? strcmp(a.accessMethod, b.accessMethod) === 0 : samePtr(a.accessMethod, b.accessMethod))) {
    return false;
  }
  if (a.if_not_exists !== b.if_not_exists) {
    return false;
  }
  if (!(a.servername !== null && b.servername !== null ? strcmp(a.servername, b.servername) === 0 : samePtr(a.servername, b.servername))) {
    return false;
  }
  if (!equal(a.options_, b.options_)) {
    return false;
  }
  return true;
}

export function _equalCreateUserMappingStmt(a: CreateUserMappingStmt, b: CreateUserMappingStmt): boolean {
  if (!equal(a.user, b.user)) {
    return false;
  }
  if (!(a.servername !== null && b.servername !== null ? strcmp(a.servername, b.servername) === 0 : samePtr(a.servername, b.servername))) {
    return false;
  }
  if (a.if_not_exists !== b.if_not_exists) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterUserMappingStmt(a: AlterUserMappingStmt, b: AlterUserMappingStmt): boolean {
  if (!equal(a.user, b.user)) {
    return false;
  }
  if (!(a.servername !== null && b.servername !== null ? strcmp(a.servername, b.servername) === 0 : samePtr(a.servername, b.servername))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalDropUserMappingStmt(a: DropUserMappingStmt, b: DropUserMappingStmt): boolean {
  if (!equal(a.user, b.user)) {
    return false;
  }
  if (!(a.servername !== null && b.servername !== null ? strcmp(a.servername, b.servername) === 0 : samePtr(a.servername, b.servername))) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  return true;
}

export function _equalImportForeignSchemaStmt(a: ImportForeignSchemaStmt, b: ImportForeignSchemaStmt): boolean {
  if (!(a.server_name !== null && b.server_name !== null ? strcmp(a.server_name, b.server_name) === 0 : samePtr(a.server_name, b.server_name))) {
    return false;
  }
  if (!(a.remote_schema !== null && b.remote_schema !== null ? strcmp(a.remote_schema, b.remote_schema) === 0 : samePtr(a.remote_schema, b.remote_schema))) {
    return false;
  }
  if (!(a.local_schema !== null && b.local_schema !== null ? strcmp(a.local_schema, b.local_schema) === 0 : samePtr(a.local_schema, b.local_schema))) {
    return false;
  }
  if (a.list_type !== b.list_type) {
    return false;
  }
  if (!equal(a.table_list, b.table_list)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalCreatePolicyStmt(a: CreatePolicyStmt, b: CreatePolicyStmt): boolean {
  if (!(a.policy_name !== null && b.policy_name !== null ? strcmp(a.policy_name, b.policy_name) === 0 : samePtr(a.policy_name, b.policy_name))) {
    return false;
  }
  if (!equal(a.table, b.table)) {
    return false;
  }
  if (!(a.cmd_name !== null && b.cmd_name !== null ? strcmp(a.cmd_name, b.cmd_name) === 0 : samePtr(a.cmd_name, b.cmd_name))) {
    return false;
  }
  if (a.permissive !== b.permissive) {
    return false;
  }
  if (!equal(a.roles, b.roles)) {
    return false;
  }
  if (!equal(a.qual, b.qual)) {
    return false;
  }
  if (!equal(a.with_check, b.with_check)) {
    return false;
  }
  return true;
}

export function _equalAlterPolicyStmt(a: AlterPolicyStmt, b: AlterPolicyStmt): boolean {
  if (!(a.policy_name !== null && b.policy_name !== null ? strcmp(a.policy_name, b.policy_name) === 0 : samePtr(a.policy_name, b.policy_name))) {
    return false;
  }
  if (!equal(a.table, b.table)) {
    return false;
  }
  if (!equal(a.roles, b.roles)) {
    return false;
  }
  if (!equal(a.qual, b.qual)) {
    return false;
  }
  if (!equal(a.with_check, b.with_check)) {
    return false;
  }
  return true;
}

export function _equalCreateAmStmt(a: CreateAmStmt, b: CreateAmStmt): boolean {
  if (!(a.amname !== null && b.amname !== null ? strcmp(a.amname, b.amname) === 0 : samePtr(a.amname, b.amname))) {
    return false;
  }
  if (!equal(a.handler_name, b.handler_name)) {
    return false;
  }
  if (a.amtype !== b.amtype) {
    return false;
  }
  return true;
}

export function _equalCreateTrigStmt(a: CreateTrigStmt, b: CreateTrigStmt): boolean {
  if (a.replace !== b.replace) {
    return false;
  }
  if (a.isconstraint !== b.isconstraint) {
    return false;
  }
  if (!(a.trigname !== null && b.trigname !== null ? strcmp(a.trigname, b.trigname) === 0 : samePtr(a.trigname, b.trigname))) {
    return false;
  }
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.funcname, b.funcname)) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (a.row !== b.row) {
    return false;
  }
  if (a.timing !== b.timing) {
    return false;
  }
  if (a.events !== b.events) {
    return false;
  }
  if (!equal(a.columns, b.columns)) {
    return false;
  }
  if (!equal(a.whenClause, b.whenClause)) {
    return false;
  }
  if (!equal(a.transitionRels, b.transitionRels)) {
    return false;
  }
  if (a.deferrable !== b.deferrable) {
    return false;
  }
  if (a.initdeferred !== b.initdeferred) {
    return false;
  }
  if (!equal(a.constrrel, b.constrrel)) {
    return false;
  }
  return true;
}

export function _equalCreateEventTrigStmt(a: CreateEventTrigStmt, b: CreateEventTrigStmt): boolean {
  if (!(a.trigname !== null && b.trigname !== null ? strcmp(a.trigname, b.trigname) === 0 : samePtr(a.trigname, b.trigname))) {
    return false;
  }
  if (!(a.eventname !== null && b.eventname !== null ? strcmp(a.eventname, b.eventname) === 0 : samePtr(a.eventname, b.eventname))) {
    return false;
  }
  if (!equal(a.whenclause, b.whenclause)) {
    return false;
  }
  if (!equal(a.funcname, b.funcname)) {
    return false;
  }
  return true;
}

export function _equalAlterEventTrigStmt(a: AlterEventTrigStmt, b: AlterEventTrigStmt): boolean {
  if (!(a.trigname !== null && b.trigname !== null ? strcmp(a.trigname, b.trigname) === 0 : samePtr(a.trigname, b.trigname))) {
    return false;
  }
  if (a.tgenabled !== b.tgenabled) {
    return false;
  }
  return true;
}

export function _equalCreatePLangStmt(a: CreatePLangStmt, b: CreatePLangStmt): boolean {
  if (a.replace !== b.replace) {
    return false;
  }
  if (!(a.plname !== null && b.plname !== null ? strcmp(a.plname, b.plname) === 0 : samePtr(a.plname, b.plname))) {
    return false;
  }
  if (!equal(a.plhandler, b.plhandler)) {
    return false;
  }
  if (!equal(a.plinline, b.plinline)) {
    return false;
  }
  if (!equal(a.plvalidator, b.plvalidator)) {
    return false;
  }
  if (a.pltrusted !== b.pltrusted) {
    return false;
  }
  return true;
}

export function _equalCreateRoleStmt(a: CreateRoleStmt, b: CreateRoleStmt): boolean {
  if (a.stmt_type !== b.stmt_type) {
    return false;
  }
  if (!(a.role !== null && b.role !== null ? strcmp(a.role, b.role) === 0 : samePtr(a.role, b.role))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterRoleStmt(a: AlterRoleStmt, b: AlterRoleStmt): boolean {
  if (!equal(a.role, b.role)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (a.action !== b.action) {
    return false;
  }
  return true;
}

export function _equalAlterRoleSetStmt(a: AlterRoleSetStmt, b: AlterRoleSetStmt): boolean {
  if (!equal(a.role, b.role)) {
    return false;
  }
  if (!(a.database !== null && b.database !== null ? strcmp(a.database, b.database) === 0 : samePtr(a.database, b.database))) {
    return false;
  }
  if (!equal(a.setstmt, b.setstmt)) {
    return false;
  }
  return true;
}

export function _equalDropRoleStmt(a: DropRoleStmt, b: DropRoleStmt): boolean {
  if (!equal(a.roles, b.roles)) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  return true;
}

export function _equalCreateSeqStmt(a: CreateSeqStmt, b: CreateSeqStmt): boolean {
  if (!equal(a.sequence, b.sequence)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (a.ownerId !== b.ownerId) {
    return false;
  }
  if (a.for_identity !== b.for_identity) {
    return false;
  }
  if (a.if_not_exists !== b.if_not_exists) {
    return false;
  }
  return true;
}

export function _equalAlterSeqStmt(a: AlterSeqStmt, b: AlterSeqStmt): boolean {
  if (!equal(a.sequence, b.sequence)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (a.for_identity !== b.for_identity) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  return true;
}

export function _equalDefineStmt(a: DefineStmt, b: DefineStmt): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.oldstyle !== b.oldstyle) {
    return false;
  }
  if (!equal(a.defnames, b.defnames)) {
    return false;
  }
  if (!equal(a.args, b.args)) {
    return false;
  }
  if (!equal(a.definition, b.definition)) {
    return false;
  }
  if (a.if_not_exists !== b.if_not_exists) {
    return false;
  }
  if (a.replace !== b.replace) {
    return false;
  }
  return true;
}

export function _equalCreateDomainStmt(a: CreateDomainStmt, b: CreateDomainStmt): boolean {
  if (!equal(a.domainname, b.domainname)) {
    return false;
  }
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  if (!equal(a.collClause, b.collClause)) {
    return false;
  }
  if (!equal(a.constraints, b.constraints)) {
    return false;
  }
  return true;
}

export function _equalCreateOpClassStmt(a: CreateOpClassStmt, b: CreateOpClassStmt): boolean {
  if (!equal(a.opclassname, b.opclassname)) {
    return false;
  }
  if (!equal(a.opfamilyname, b.opfamilyname)) {
    return false;
  }
  if (!(a.amname !== null && b.amname !== null ? strcmp(a.amname, b.amname) === 0 : samePtr(a.amname, b.amname))) {
    return false;
  }
  if (!equal(a.datatype, b.datatype)) {
    return false;
  }
  if (!equal(a.items, b.items)) {
    return false;
  }
  if (a.isDefault !== b.isDefault) {
    return false;
  }
  return true;
}

export function _equalCreateOpClassItem(a: CreateOpClassItem, b: CreateOpClassItem): boolean {
  if (a.itemtype !== b.itemtype) {
    return false;
  }
  if (!equal(a.name, b.name)) {
    return false;
  }
  if (a.number !== b.number) {
    return false;
  }
  if (!equal(a.order_family, b.order_family)) {
    return false;
  }
  if (!equal(a.class_args, b.class_args)) {
    return false;
  }
  if (!equal(a.storedtype, b.storedtype)) {
    return false;
  }
  return true;
}

export function _equalCreateOpFamilyStmt(a: CreateOpFamilyStmt, b: CreateOpFamilyStmt): boolean {
  if (!equal(a.opfamilyname, b.opfamilyname)) {
    return false;
  }
  if (!(a.amname !== null && b.amname !== null ? strcmp(a.amname, b.amname) === 0 : samePtr(a.amname, b.amname))) {
    return false;
  }
  return true;
}

export function _equalAlterOpFamilyStmt(a: AlterOpFamilyStmt, b: AlterOpFamilyStmt): boolean {
  if (!equal(a.opfamilyname, b.opfamilyname)) {
    return false;
  }
  if (!(a.amname !== null && b.amname !== null ? strcmp(a.amname, b.amname) === 0 : samePtr(a.amname, b.amname))) {
    return false;
  }
  if (a.isDrop !== b.isDrop) {
    return false;
  }
  if (!equal(a.items, b.items)) {
    return false;
  }
  return true;
}

export function _equalDropStmt(a: DropStmt, b: DropStmt): boolean {
  if (!equal(a.objects, b.objects)) {
    return false;
  }
  if (a.removeType !== b.removeType) {
    return false;
  }
  if (a.behavior !== b.behavior) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  if (a.concurrent !== b.concurrent) {
    return false;
  }
  return true;
}

export function _equalTruncateStmt(a: TruncateStmt, b: TruncateStmt): boolean {
  if (!equal(a.relations, b.relations)) {
    return false;
  }
  if (a.restart_seqs !== b.restart_seqs) {
    return false;
  }
  if (a.behavior !== b.behavior) {
    return false;
  }
  return true;
}

export function _equalCommentStmt(a: CommentStmt, b: CommentStmt): boolean {
  if (a.objtype !== b.objtype) {
    return false;
  }
  if (!equal(a.object, b.object)) {
    return false;
  }
  if (!(a.comment !== null && b.comment !== null ? strcmp(a.comment, b.comment) === 0 : samePtr(a.comment, b.comment))) {
    return false;
  }
  return true;
}

export function _equalSecLabelStmt(a: SecLabelStmt, b: SecLabelStmt): boolean {
  if (a.objtype !== b.objtype) {
    return false;
  }
  if (!equal(a.object, b.object)) {
    return false;
  }
  if (!(a.provider !== null && b.provider !== null ? strcmp(a.provider, b.provider) === 0 : samePtr(a.provider, b.provider))) {
    return false;
  }
  if (!(a.label !== null && b.label !== null ? strcmp(a.label, b.label) === 0 : samePtr(a.label, b.label))) {
    return false;
  }
  return true;
}

export function _equalDeclareCursorStmt(a: DeclareCursorStmt, b: DeclareCursorStmt): boolean {
  if (!(a.portalname !== null && b.portalname !== null ? strcmp(a.portalname, b.portalname) === 0 : samePtr(a.portalname, b.portalname))) {
    return false;
  }
  if (a.options !== b.options) {
    return false;
  }
  if (!equal(a.query, b.query)) {
    return false;
  }
  return true;
}

export function _equalClosePortalStmt(a: ClosePortalStmt, b: ClosePortalStmt): boolean {
  if (!(a.portalname !== null && b.portalname !== null ? strcmp(a.portalname, b.portalname) === 0 : samePtr(a.portalname, b.portalname))) {
    return false;
  }
  return true;
}

export function _equalFetchStmt(a: FetchStmt, b: FetchStmt): boolean {
  if (a.direction !== b.direction) {
    return false;
  }
  if (a.howMany !== b.howMany) {
    return false;
  }
  if (!(a.portalname !== null && b.portalname !== null ? strcmp(a.portalname, b.portalname) === 0 : samePtr(a.portalname, b.portalname))) {
    return false;
  }
  if (a.ismove !== b.ismove) {
    return false;
  }
  if (a.direction_keyword !== b.direction_keyword) {
    return false;
  }
  return true;
}

export function _equalIndexStmt(a: IndexStmt, b: IndexStmt): boolean {
  if (!(a.idxname !== null && b.idxname !== null ? strcmp(a.idxname, b.idxname) === 0 : samePtr(a.idxname, b.idxname))) {
    return false;
  }
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!(a.accessMethod !== null && b.accessMethod !== null ? strcmp(a.accessMethod, b.accessMethod) === 0 : samePtr(a.accessMethod, b.accessMethod))) {
    return false;
  }
  if (!(a.tableSpace !== null && b.tableSpace !== null ? strcmp(a.tableSpace, b.tableSpace) === 0 : samePtr(a.tableSpace, b.tableSpace))) {
    return false;
  }
  if (!equal(a.indexParams, b.indexParams)) {
    return false;
  }
  if (!equal(a.indexIncludingParams, b.indexIncludingParams)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (!equal(a.whereClause, b.whereClause)) {
    return false;
  }
  if (!equal(a.excludeOpNames, b.excludeOpNames)) {
    return false;
  }
  if (!(a.idxcomment !== null && b.idxcomment !== null ? strcmp(a.idxcomment, b.idxcomment) === 0 : samePtr(a.idxcomment, b.idxcomment))) {
    return false;
  }
  if (a.indexOid !== b.indexOid) {
    return false;
  }
  if (a.oldNumber !== b.oldNumber) {
    return false;
  }
  if (a.oldCreateSubid !== b.oldCreateSubid) {
    return false;
  }
  if (a.oldFirstRelfilelocatorSubid !== b.oldFirstRelfilelocatorSubid) {
    return false;
  }
  if (a.unique !== b.unique) {
    return false;
  }
  if (a.nulls_not_distinct !== b.nulls_not_distinct) {
    return false;
  }
  if (a.primary !== b.primary) {
    return false;
  }
  if (a.isconstraint !== b.isconstraint) {
    return false;
  }
  if (a.iswithoutoverlaps !== b.iswithoutoverlaps) {
    return false;
  }
  if (a.deferrable !== b.deferrable) {
    return false;
  }
  if (a.initdeferred !== b.initdeferred) {
    return false;
  }
  if (a.transformed !== b.transformed) {
    return false;
  }
  if (a.concurrent !== b.concurrent) {
    return false;
  }
  if (a.if_not_exists !== b.if_not_exists) {
    return false;
  }
  if (a.reset_default_tblspc !== b.reset_default_tblspc) {
    return false;
  }
  return true;
}

export function _equalCreateStatsStmt(a: CreateStatsStmt, b: CreateStatsStmt): boolean {
  if (!equal(a.defnames, b.defnames)) {
    return false;
  }
  if (!equal(a.stat_types, b.stat_types)) {
    return false;
  }
  if (!equal(a.exprs, b.exprs)) {
    return false;
  }
  if (!equal(a.relations, b.relations)) {
    return false;
  }
  if (!(a.stxcomment !== null && b.stxcomment !== null ? strcmp(a.stxcomment, b.stxcomment) === 0 : samePtr(a.stxcomment, b.stxcomment))) {
    return false;
  }
  if (a.transformed !== b.transformed) {
    return false;
  }
  if (a.if_not_exists !== b.if_not_exists) {
    return false;
  }
  if (a.owner !== b.owner) {
    return false;
  }
  return true;
}

export function _equalStatsElem(a: StatsElem, b: StatsElem): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  return true;
}

export function _equalAlterStatsStmt(a: AlterStatsStmt, b: AlterStatsStmt): boolean {
  if (!equal(a.defnames, b.defnames)) {
    return false;
  }
  if (!equal(a.stxstattarget, b.stxstattarget)) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  return true;
}

export function _equalCreateFunctionStmt(a: CreateFunctionStmt, b: CreateFunctionStmt): boolean {
  if (a.is_procedure !== b.is_procedure) {
    return false;
  }
  if (a.replace !== b.replace) {
    return false;
  }
  if (!equal(a.funcname, b.funcname)) {
    return false;
  }
  if (!equal(a.parameters, b.parameters)) {
    return false;
  }
  if (!equal(a.returnType, b.returnType)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (!equal(a.sql_body, b.sql_body)) {
    return false;
  }
  return true;
}

export function _equalFunctionParameter(a: FunctionParameter, b: FunctionParameter): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.argType, b.argType)) {
    return false;
  }
  if (a.mode !== b.mode) {
    return false;
  }
  if (!equal(a.defexpr, b.defexpr)) {
    return false;
  }
  return true;
}

export function _equalAlterFunctionStmt(a: AlterFunctionStmt, b: AlterFunctionStmt): boolean {
  if (a.objtype !== b.objtype) {
    return false;
  }
  if (!equal(a.func, b.func)) {
    return false;
  }
  if (!equal(a.actions, b.actions)) {
    return false;
  }
  return true;
}

export function _equalDoStmt(a: DoStmt, b: DoStmt): boolean {
  if (!equal(a.args, b.args)) {
    return false;
  }
  return true;
}

export function _equalCallStmt(a: CallStmt, b: CallStmt): boolean {
  if (!equal(a.funccall, b.funccall)) {
    return false;
  }
  if (!equal(a.funcexpr, b.funcexpr)) {
    return false;
  }
  if (!equal(a.outargs, b.outargs)) {
    return false;
  }
  return true;
}

export function _equalRenameStmt(a: RenameStmt, b: RenameStmt): boolean {
  if (a.renameType !== b.renameType) {
    return false;
  }
  if (a.relationType !== b.relationType) {
    return false;
  }
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.object, b.object)) {
    return false;
  }
  if (!(a.subname !== null && b.subname !== null ? strcmp(a.subname, b.subname) === 0 : samePtr(a.subname, b.subname))) {
    return false;
  }
  if (!(a.newname !== null && b.newname !== null ? strcmp(a.newname, b.newname) === 0 : samePtr(a.newname, b.newname))) {
    return false;
  }
  if (a.behavior !== b.behavior) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  return true;
}

export function _equalAlterObjectDependsStmt(a: AlterObjectDependsStmt, b: AlterObjectDependsStmt): boolean {
  if (a.objectType !== b.objectType) {
    return false;
  }
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.object, b.object)) {
    return false;
  }
  if (!equal(a.extname, b.extname)) {
    return false;
  }
  if (a.remove !== b.remove) {
    return false;
  }
  return true;
}

export function _equalAlterObjectSchemaStmt(a: AlterObjectSchemaStmt, b: AlterObjectSchemaStmt): boolean {
  if (a.objectType !== b.objectType) {
    return false;
  }
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.object, b.object)) {
    return false;
  }
  if (!(a.newschema !== null && b.newschema !== null ? strcmp(a.newschema, b.newschema) === 0 : samePtr(a.newschema, b.newschema))) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  return true;
}

export function _equalAlterOwnerStmt(a: AlterOwnerStmt, b: AlterOwnerStmt): boolean {
  if (a.objectType !== b.objectType) {
    return false;
  }
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.object, b.object)) {
    return false;
  }
  if (!equal(a.newowner, b.newowner)) {
    return false;
  }
  return true;
}

export function _equalAlterOperatorStmt(a: AlterOperatorStmt, b: AlterOperatorStmt): boolean {
  if (!equal(a.opername, b.opername)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterTypeStmt(a: AlterTypeStmt, b: AlterTypeStmt): boolean {
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalRuleStmt(a: RuleStmt, b: RuleStmt): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!(a.rulename !== null && b.rulename !== null ? strcmp(a.rulename, b.rulename) === 0 : samePtr(a.rulename, b.rulename))) {
    return false;
  }
  if (!equal(a.whereClause, b.whereClause)) {
    return false;
  }
  if (a.event !== b.event) {
    return false;
  }
  if (a.instead !== b.instead) {
    return false;
  }
  if (!equal(a.actions, b.actions)) {
    return false;
  }
  if (a.replace !== b.replace) {
    return false;
  }
  return true;
}

export function _equalNotifyStmt(a: NotifyStmt, b: NotifyStmt): boolean {
  if (!(a.conditionname !== null && b.conditionname !== null ? strcmp(a.conditionname, b.conditionname) === 0 : samePtr(a.conditionname, b.conditionname))) {
    return false;
  }
  if (!(a.payload !== null && b.payload !== null ? strcmp(a.payload, b.payload) === 0 : samePtr(a.payload, b.payload))) {
    return false;
  }
  return true;
}

export function _equalListenStmt(a: ListenStmt, b: ListenStmt): boolean {
  if (!(a.conditionname !== null && b.conditionname !== null ? strcmp(a.conditionname, b.conditionname) === 0 : samePtr(a.conditionname, b.conditionname))) {
    return false;
  }
  return true;
}

export function _equalUnlistenStmt(a: UnlistenStmt, b: UnlistenStmt): boolean {
  if (!(a.conditionname !== null && b.conditionname !== null ? strcmp(a.conditionname, b.conditionname) === 0 : samePtr(a.conditionname, b.conditionname))) {
    return false;
  }
  return true;
}

export function _equalTransactionStmt(a: TransactionStmt, b: TransactionStmt): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (!(a.savepoint_name !== null && b.savepoint_name !== null ? strcmp(a.savepoint_name, b.savepoint_name) === 0 : samePtr(a.savepoint_name, b.savepoint_name))) {
    return false;
  }
  if (!(a.gid !== null && b.gid !== null ? strcmp(a.gid, b.gid) === 0 : samePtr(a.gid, b.gid))) {
    return false;
  }
  if (a.chain !== b.chain) {
    return false;
  }
  return true;
}

export function _equalCompositeTypeStmt(a: CompositeTypeStmt, b: CompositeTypeStmt): boolean {
  if (!equal(a.typevar, b.typevar)) {
    return false;
  }
  if (!equal(a.coldeflist, b.coldeflist)) {
    return false;
  }
  return true;
}

export function _equalCreateEnumStmt(a: CreateEnumStmt, b: CreateEnumStmt): boolean {
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  if (!equal(a.vals, b.vals)) {
    return false;
  }
  return true;
}

export function _equalCreateRangeStmt(a: CreateRangeStmt, b: CreateRangeStmt): boolean {
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  if (!equal(a.params, b.params)) {
    return false;
  }
  return true;
}

export function _equalAlterEnumStmt(a: AlterEnumStmt, b: AlterEnumStmt): boolean {
  if (!equal(a.typeName, b.typeName)) {
    return false;
  }
  if (!(a.oldVal !== null && b.oldVal !== null ? strcmp(a.oldVal, b.oldVal) === 0 : samePtr(a.oldVal, b.oldVal))) {
    return false;
  }
  if (!(a.newVal !== null && b.newVal !== null ? strcmp(a.newVal, b.newVal) === 0 : samePtr(a.newVal, b.newVal))) {
    return false;
  }
  if (!(a.newValNeighbor !== null && b.newValNeighbor !== null ? strcmp(a.newValNeighbor, b.newValNeighbor) === 0 : samePtr(a.newValNeighbor, b.newValNeighbor))) {
    return false;
  }
  if (a.newValIsAfter !== b.newValIsAfter) {
    return false;
  }
  if (a.skipIfNewValExists !== b.skipIfNewValExists) {
    return false;
  }
  return true;
}

export function _equalViewStmt(a: ViewStmt, b: ViewStmt): boolean {
  if (!equal(a.view, b.view)) {
    return false;
  }
  if (!equal(a.aliases, b.aliases)) {
    return false;
  }
  if (!equal(a.query, b.query)) {
    return false;
  }
  if (a.replace !== b.replace) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (a.withCheckOption !== b.withCheckOption) {
    return false;
  }
  return true;
}

export function _equalLoadStmt(a: LoadStmt, b: LoadStmt): boolean {
  if (!(a.filename !== null && b.filename !== null ? strcmp(a.filename, b.filename) === 0 : samePtr(a.filename, b.filename))) {
    return false;
  }
  return true;
}

export function _equalCreatedbStmt(a: CreatedbStmt, b: CreatedbStmt): boolean {
  if (!(a.dbname !== null && b.dbname !== null ? strcmp(a.dbname, b.dbname) === 0 : samePtr(a.dbname, b.dbname))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterDatabaseStmt(a: AlterDatabaseStmt, b: AlterDatabaseStmt): boolean {
  if (!(a.dbname !== null && b.dbname !== null ? strcmp(a.dbname, b.dbname) === 0 : samePtr(a.dbname, b.dbname))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterDatabaseRefreshCollStmt(a: AlterDatabaseRefreshCollStmt, b: AlterDatabaseRefreshCollStmt): boolean {
  if (!(a.dbname !== null && b.dbname !== null ? strcmp(a.dbname, b.dbname) === 0 : samePtr(a.dbname, b.dbname))) {
    return false;
  }
  return true;
}

export function _equalAlterDatabaseSetStmt(a: AlterDatabaseSetStmt, b: AlterDatabaseSetStmt): boolean {
  if (!(a.dbname !== null && b.dbname !== null ? strcmp(a.dbname, b.dbname) === 0 : samePtr(a.dbname, b.dbname))) {
    return false;
  }
  if (!equal(a.setstmt, b.setstmt)) {
    return false;
  }
  return true;
}

export function _equalDropdbStmt(a: DropdbStmt, b: DropdbStmt): boolean {
  if (!(a.dbname !== null && b.dbname !== null ? strcmp(a.dbname, b.dbname) === 0 : samePtr(a.dbname, b.dbname))) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterSystemStmt(a: AlterSystemStmt, b: AlterSystemStmt): boolean {
  if (!equal(a.setstmt, b.setstmt)) {
    return false;
  }
  return true;
}

export function _equalVacuumStmt(a: VacuumStmt, b: VacuumStmt): boolean {
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (!equal(a.rels, b.rels)) {
    return false;
  }
  if (a.is_vacuumcmd !== b.is_vacuumcmd) {
    return false;
  }
  return true;
}

export function _equalVacuumRelation(a: VacuumRelation, b: VacuumRelation): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (a.oid !== b.oid) {
    return false;
  }
  if (!equal(a.va_cols, b.va_cols)) {
    return false;
  }
  return true;
}

export function _equalRepackStmt(a: RepackStmt, b: RepackStmt): boolean {
  if (a.command !== b.command) {
    return false;
  }
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!(a.indexname !== null && b.indexname !== null ? strcmp(a.indexname, b.indexname) === 0 : samePtr(a.indexname, b.indexname))) {
    return false;
  }
  if (a.usingindex !== b.usingindex) {
    return false;
  }
  if (!equal(a.params, b.params)) {
    return false;
  }
  return true;
}

export function _equalExplainStmt(a: ExplainStmt, b: ExplainStmt): boolean {
  if (!equal(a.query, b.query)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalCreateTableAsStmt(a: CreateTableAsStmt, b: CreateTableAsStmt): boolean {
  if (!equal(a.query, b.query)) {
    return false;
  }
  if (!equal(a.into, b.into)) {
    return false;
  }
  if (a.objtype !== b.objtype) {
    return false;
  }
  if (a.is_select_into !== b.is_select_into) {
    return false;
  }
  if (a.if_not_exists !== b.if_not_exists) {
    return false;
  }
  return true;
}

export function _equalRefreshMatViewStmt(a: RefreshMatViewStmt, b: RefreshMatViewStmt): boolean {
  if (a.concurrent !== b.concurrent) {
    return false;
  }
  if (a.skipData !== b.skipData) {
    return false;
  }
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  return true;
}

export function _equalCheckPointStmt(a: CheckPointStmt, b: CheckPointStmt): boolean {
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalDiscardStmt(a: DiscardStmt, b: DiscardStmt): boolean {
  if (a.target !== b.target) {
    return false;
  }
  return true;
}

export function _equalLockStmt(a: LockStmt, b: LockStmt): boolean {
  if (!equal(a.relations, b.relations)) {
    return false;
  }
  if (a.mode !== b.mode) {
    return false;
  }
  if (a.nowait !== b.nowait) {
    return false;
  }
  return true;
}

export function _equalConstraintsSetStmt(a: ConstraintsSetStmt, b: ConstraintsSetStmt): boolean {
  if (!equal(a.constraints, b.constraints)) {
    return false;
  }
  if (a.deferred !== b.deferred) {
    return false;
  }
  return true;
}

export function _equalReindexStmt(a: ReindexStmt, b: ReindexStmt): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.params, b.params)) {
    return false;
  }
  return true;
}

export function _equalCreateConversionStmt(a: CreateConversionStmt, b: CreateConversionStmt): boolean {
  if (!equal(a.conversion_name, b.conversion_name)) {
    return false;
  }
  if (!(a.for_encoding_name !== null && b.for_encoding_name !== null ? strcmp(a.for_encoding_name, b.for_encoding_name) === 0 : samePtr(a.for_encoding_name, b.for_encoding_name))) {
    return false;
  }
  if (!(a.to_encoding_name !== null && b.to_encoding_name !== null ? strcmp(a.to_encoding_name, b.to_encoding_name) === 0 : samePtr(a.to_encoding_name, b.to_encoding_name))) {
    return false;
  }
  if (!equal(a.func_name, b.func_name)) {
    return false;
  }
  if (a.def !== b.def) {
    return false;
  }
  return true;
}

export function _equalCreateCastStmt(a: CreateCastStmt, b: CreateCastStmt): boolean {
  if (!equal(a.sourcetype, b.sourcetype)) {
    return false;
  }
  if (!equal(a.targettype, b.targettype)) {
    return false;
  }
  if (!equal(a.func, b.func)) {
    return false;
  }
  if (a.context !== b.context) {
    return false;
  }
  if (a.inout !== b.inout) {
    return false;
  }
  return true;
}

export function _equalCreateTransformStmt(a: CreateTransformStmt, b: CreateTransformStmt): boolean {
  if (a.replace !== b.replace) {
    return false;
  }
  if (!equal(a.type_name, b.type_name)) {
    return false;
  }
  if (!(a.lang !== null && b.lang !== null ? strcmp(a.lang, b.lang) === 0 : samePtr(a.lang, b.lang))) {
    return false;
  }
  if (!equal(a.fromsql, b.fromsql)) {
    return false;
  }
  if (!equal(a.tosql, b.tosql)) {
    return false;
  }
  return true;
}

export function _equalPrepareStmt(a: PrepareStmt, b: PrepareStmt): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.argtypes, b.argtypes)) {
    return false;
  }
  if (!equal(a.query, b.query)) {
    return false;
  }
  return true;
}

export function _equalExecuteStmt(a: ExecuteStmt, b: ExecuteStmt): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.params, b.params)) {
    return false;
  }
  return true;
}

export function _equalDeallocateStmt(a: DeallocateStmt, b: DeallocateStmt): boolean {
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (a.isall !== b.isall) {
    return false;
  }
  return true;
}

export function _equalDropOwnedStmt(a: DropOwnedStmt, b: DropOwnedStmt): boolean {
  if (!equal(a.roles, b.roles)) {
    return false;
  }
  if (a.behavior !== b.behavior) {
    return false;
  }
  return true;
}

export function _equalReassignOwnedStmt(a: ReassignOwnedStmt, b: ReassignOwnedStmt): boolean {
  if (!equal(a.roles, b.roles)) {
    return false;
  }
  if (!equal(a.newrole, b.newrole)) {
    return false;
  }
  return true;
}

export function _equalAlterTSDictionaryStmt(a: AlterTSDictionaryStmt, b: AlterTSDictionaryStmt): boolean {
  if (!equal(a.dictname, b.dictname)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterTSConfigurationStmt(a: AlterTSConfigurationStmt, b: AlterTSConfigurationStmt): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (!equal(a.cfgname, b.cfgname)) {
    return false;
  }
  if (!equal(a.tokentype, b.tokentype)) {
    return false;
  }
  if (!equal(a.dicts, b.dicts)) {
    return false;
  }
  if (a.override !== b.override) {
    return false;
  }
  if (a.replace !== b.replace) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  return true;
}

export function _equalPublicationTable(a: PublicationTable, b: PublicationTable): boolean {
  if (!equal(a.relation, b.relation)) {
    return false;
  }
  if (!equal(a.whereClause, b.whereClause)) {
    return false;
  }
  if (!equal(a.columns, b.columns)) {
    return false;
  }
  if (a.except !== b.except) {
    return false;
  }
  return true;
}

export function _equalPublicationObjSpec(a: PublicationObjSpec, b: PublicationObjSpec): boolean {
  if (a.pubobjtype !== b.pubobjtype) {
    return false;
  }
  if (!(a.name !== null && b.name !== null ? strcmp(a.name, b.name) === 0 : samePtr(a.name, b.name))) {
    return false;
  }
  if (!equal(a.pubtable, b.pubtable)) {
    return false;
  }
  return true;
}

export function _equalPublicationAllObjSpec(a: PublicationAllObjSpec, b: PublicationAllObjSpec): boolean {
  if (a.pubobjtype !== b.pubobjtype) {
    return false;
  }
  if (!equal(a.except_tables, b.except_tables)) {
    return false;
  }
  return true;
}

export function _equalCreatePublicationStmt(a: CreatePublicationStmt, b: CreatePublicationStmt): boolean {
  if (!(a.pubname !== null && b.pubname !== null ? strcmp(a.pubname, b.pubname) === 0 : samePtr(a.pubname, b.pubname))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (!equal(a.pubobjects, b.pubobjects)) {
    return false;
  }
  if (a.for_all_tables !== b.for_all_tables) {
    return false;
  }
  if (a.for_all_sequences !== b.for_all_sequences) {
    return false;
  }
  return true;
}

export function _equalAlterPublicationStmt(a: AlterPublicationStmt, b: AlterPublicationStmt): boolean {
  if (!(a.pubname !== null && b.pubname !== null ? strcmp(a.pubname, b.pubname) === 0 : samePtr(a.pubname, b.pubname))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  if (!equal(a.pubobjects, b.pubobjects)) {
    return false;
  }
  if (a.action !== b.action) {
    return false;
  }
  if (a.for_all_tables !== b.for_all_tables) {
    return false;
  }
  if (a.for_all_sequences !== b.for_all_sequences) {
    return false;
  }
  return true;
}

export function _equalCreateSubscriptionStmt(a: CreateSubscriptionStmt, b: CreateSubscriptionStmt): boolean {
  if (!(a.subname !== null && b.subname !== null ? strcmp(a.subname, b.subname) === 0 : samePtr(a.subname, b.subname))) {
    return false;
  }
  if (!(a.servername !== null && b.servername !== null ? strcmp(a.servername, b.servername) === 0 : samePtr(a.servername, b.servername))) {
    return false;
  }
  if (!(a.conninfo !== null && b.conninfo !== null ? strcmp(a.conninfo, b.conninfo) === 0 : samePtr(a.conninfo, b.conninfo))) {
    return false;
  }
  if (!equal(a.publication, b.publication)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalAlterSubscriptionStmt(a: AlterSubscriptionStmt, b: AlterSubscriptionStmt): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (!(a.subname !== null && b.subname !== null ? strcmp(a.subname, b.subname) === 0 : samePtr(a.subname, b.subname))) {
    return false;
  }
  if (!(a.servername !== null && b.servername !== null ? strcmp(a.servername, b.servername) === 0 : samePtr(a.servername, b.servername))) {
    return false;
  }
  if (!(a.conninfo !== null && b.conninfo !== null ? strcmp(a.conninfo, b.conninfo) === 0 : samePtr(a.conninfo, b.conninfo))) {
    return false;
  }
  if (!equal(a.publication, b.publication)) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalDropSubscriptionStmt(a: DropSubscriptionStmt, b: DropSubscriptionStmt): boolean {
  if (!(a.subname !== null && b.subname !== null ? strcmp(a.subname, b.subname) === 0 : samePtr(a.subname, b.subname))) {
    return false;
  }
  if (a.missing_ok !== b.missing_ok) {
    return false;
  }
  if (a.behavior !== b.behavior) {
    return false;
  }
  return true;
}

export function _equalWaitStmt(a: WaitStmt, b: WaitStmt): boolean {
  if (!(a.lsn_literal !== null && b.lsn_literal !== null ? strcmp(a.lsn_literal, b.lsn_literal) === 0 : samePtr(a.lsn_literal, b.lsn_literal))) {
    return false;
  }
  if (!equal(a.options, b.options)) {
    return false;
  }
  return true;
}

export function _equalPathKey(a: PathKey, b: PathKey): boolean {
  if (a.pk_eclass !== b.pk_eclass) {
    return false;
  }
  if (a.pk_opfamily !== b.pk_opfamily) {
    return false;
  }
  if (a.pk_cmptype !== b.pk_cmptype) {
    return false;
  }
  if (a.pk_nulls_first !== b.pk_nulls_first) {
    return false;
  }
  return true;
}

export function _equalGroupByOrdering(a: GroupByOrdering, b: GroupByOrdering): boolean {
  if (!equal(a.pathkeys, b.pathkeys)) {
    return false;
  }
  if (!equal(a.clauses, b.clauses)) {
    return false;
  }
  return true;
}

export function _equalRestrictInfo(a: RestrictInfo, b: RestrictInfo): boolean {
  if (!equal(a.clause, b.clause)) {
    return false;
  }
  if (a.is_pushed_down !== b.is_pushed_down) {
    return false;
  }
  if (a.has_clone !== b.has_clone) {
    return false;
  }
  if (a.is_clone !== b.is_clone) {
    return false;
  }
  if (a.security_level !== b.security_level) {
    return false;
  }
  if (!bms_equal(a.required_relids, b.required_relids)) {
    return false;
  }
  if (!bms_equal(a.incompatible_relids, b.incompatible_relids)) {
    return false;
  }
  if (!bms_equal(a.outer_relids, b.outer_relids)) {
    return false;
  }
  if (a.rinfo_serial !== b.rinfo_serial) {
    return false;
  }
  return true;
}

export function _equalPlaceHolderVar(a: PlaceHolderVar, b: PlaceHolderVar): boolean {
  if (!bms_equal(a.phnullingrels, b.phnullingrels)) {
    return false;
  }
  if (a.phid !== b.phid) {
    return false;
  }
  if (a.phlevelsup !== b.phlevelsup) {
    return false;
  }
  return true;
}

export function _equalSpecialJoinInfo(a: SpecialJoinInfo, b: SpecialJoinInfo): boolean {
  if (!bms_equal(a.min_lefthand, b.min_lefthand)) {
    return false;
  }
  if (!bms_equal(a.min_righthand, b.min_righthand)) {
    return false;
  }
  if (!bms_equal(a.syn_lefthand, b.syn_lefthand)) {
    return false;
  }
  if (!bms_equal(a.syn_righthand, b.syn_righthand)) {
    return false;
  }
  if (a.jointype !== b.jointype) {
    return false;
  }
  if (a.ojrelid !== b.ojrelid) {
    return false;
  }
  if (!bms_equal(a.commute_above_l, b.commute_above_l)) {
    return false;
  }
  if (!bms_equal(a.commute_above_r, b.commute_above_r)) {
    return false;
  }
  if (!bms_equal(a.commute_below_l, b.commute_below_l)) {
    return false;
  }
  if (!bms_equal(a.commute_below_r, b.commute_below_r)) {
    return false;
  }
  if (a.lhs_strict !== b.lhs_strict) {
    return false;
  }
  if (a.semi_can_btree !== b.semi_can_btree) {
    return false;
  }
  if (a.semi_can_hash !== b.semi_can_hash) {
    return false;
  }
  if (!equal(a.semi_operators, b.semi_operators)) {
    return false;
  }
  if (!equal(a.semi_rhs_exprs, b.semi_rhs_exprs)) {
    return false;
  }
  return true;
}

export function _equalAppendRelInfo(a: AppendRelInfo, b: AppendRelInfo): boolean {
  if (a.parent_relid !== b.parent_relid) {
    return false;
  }
  if (a.child_relid !== b.child_relid) {
    return false;
  }
  if (a.parent_reltype !== b.parent_reltype) {
    return false;
  }
  if (a.child_reltype !== b.child_reltype) {
    return false;
  }
  if (!equal(a.translated_vars, b.translated_vars)) {
    return false;
  }
  if (a.num_child_cols !== b.num_child_cols) {
    return false;
  }
  if (compareAs(a.parent_colnos, "i16", b.parent_colnos, "i16", a.num_child_cols * 2) !== 0) {
    return false;
  }
  if (a.parent_reloid !== b.parent_reloid) {
    return false;
  }
  return true;
}

export function _equalPlaceHolderInfo(a: PlaceHolderInfo, b: PlaceHolderInfo): boolean {
  if (a.phid !== b.phid) {
    return false;
  }
  if (!equal(a.ph_var, b.ph_var)) {
    return false;
  }
  if (!bms_equal(a.ph_eval_at, b.ph_eval_at)) {
    return false;
  }
  if (!bms_equal(a.ph_lateral, b.ph_lateral)) {
    return false;
  }
  if (!bms_equal(a.ph_needed, b.ph_needed)) {
    return false;
  }
  if (a.ph_width !== b.ph_width) {
    return false;
  }
  return true;
}

export function _equalAggClauseInfo(a: AggClauseInfo, b: AggClauseInfo): boolean {
  if (!equal(a.aggref, b.aggref)) {
    return false;
  }
  if (!bms_equal(a.agg_eval_at, b.agg_eval_at)) {
    return false;
  }
  return true;
}

export function _equalGroupingExprInfo(a: GroupingExprInfo, b: GroupingExprInfo): boolean {
  if (!equal(a.expr, b.expr)) {
    return false;
  }
  if (a.sortgroupref !== b.sortgroupref) {
    return false;
  }
  if (a.ec !== b.ec) {
    return false;
  }
  return true;
}

export function _equalSubPlanRTInfo(a: SubPlanRTInfo, b: SubPlanRTInfo): boolean {
  if (!(a.plan_name !== null && b.plan_name !== null ? strcmp(a.plan_name, b.plan_name) === 0 : samePtr(a.plan_name, b.plan_name))) {
    return false;
  }
  if (a.rtoffset !== b.rtoffset) {
    return false;
  }
  if (a.dummy !== b.dummy) {
    return false;
  }
  return true;
}

export function _equalElidedNode(a: ElidedNode, b: ElidedNode): boolean {
  if (a.plan_node_id !== b.plan_node_id) {
    return false;
  }
  if (a.elided_type !== b.elided_type) {
    return false;
  }
  if (!bms_equal(a.relids, b.relids)) {
    return false;
  }
  if (!equal(a.child_append_relid_sets, b.child_append_relid_sets)) {
    return false;
  }
  return true;
}

export function _equalInteger(a: Integer, b: Integer): boolean {
  if (a.ival !== b.ival) {
    return false;
  }
  return true;
}

export function _equalFloat(a: Float, b: Float): boolean {
  if (!(a.fval !== null && b.fval !== null ? strcmp(a.fval, b.fval) === 0 : samePtr(a.fval, b.fval))) {
    return false;
  }
  return true;
}

export function _equalBoolean(a: Boolean, b: Boolean): boolean {
  if (a.boolval !== b.boolval) {
    return false;
  }
  return true;
}

export function _equalString(a: String, b: String): boolean {
  if (!(a.sval !== null && b.sval !== null ? strcmp(a.sval, b.sval) === 0 : samePtr(a.sval, b.sval))) {
    return false;
  }
  return true;
}

export function _equalBitString(a: BitString, b: BitString): boolean {
  if (!(a.bsval !== null && b.bsval !== null ? strcmp(a.bsval, b.bsval) === 0 : samePtr(a.bsval, b.bsval))) {
    return false;
  }
  return true;
}

// Macros to simplify comparison of different kinds of fields.  Use these
// wherever possible to reduce the chance for silly typos.  Note that these
// hard-wire the convention that the local variables in an Equal routine are
// named 'a' and 'b'.

// Compare a simple scalar field (int, float, bool, enum, etc)

// Compare a field that is a pointer to some kind of Node or Node tree

// Compare a field that is a pointer to a Bitmapset

// Compare a field that is a pointer to a C string, or perhaps NULL

// Macro for comparing string fields that might be NULL

// Compare a field that is an inline array

// Compare a field that is a pointer to a simple palloc'd object of size sz

// Compare a parse location field (this is a no-op, per note above)

// Compare a CoercionForm field (also a no-op, per comment in primnodes.h)

/** Support functions for nodes with custom_copy_equal attribute */
export function _equalConst(a: Const, b: Const): boolean {
  if (a.consttype !== b.consttype) {
    return false;
  }
  if (a.consttypmod !== b.consttypmod) {
    return false;
  }
  if (a.constcollid !== b.constcollid) {
    return false;
  }
  if (a.constlen !== b.constlen) {
    return false;
  }
  if (a.constisnull !== b.constisnull) {
    return false;
  }
  if (a.constbyval !== b.constbyval) {
    return false;
  }
  // We treat all NULL constants of the same type as equal. Someday this
  // might need to change?  But datumIsEqual doesn't work on nulls, so...
  if (a.constisnull) {
    return true;
  }
  return datumIsEqual(a.constvalue, b.constvalue, a.constbyval, a.constlen);
}

export function _equalExtensibleNode(a: ExtensibleNode, b: ExtensibleNode): boolean {
  let methods: ExtensibleNodeMethods = null;
  if (!(a.extnodename !== null && b.extnodename !== null ? strcmp(a.extnodename, b.extnodename) === 0 : samePtr(a.extnodename, b.extnodename))) {
    return false;
  }
  // At this point, we know extnodename is the same for both nodes.
  methods = GetExtensibleNodeMethods(a.extnodename, false);
  // compare the private fields
  if (!methods.nodeEqual(a, b)) {
    return false;
  }
  return true;
}

export function _equalA_Const(a: A_Const, b: A_Const): boolean {
  if (a.isnull !== b.isnull) {
    return false;
  }
  // Hack for in-line val field.  Also val is not valid if isnull is true
  if (!a.isnull && !equal(a.val, b.val)) {
    return false;
  }
  return true;
}

export function _equalBitmapset(a: Bitmapset, b: Bitmapset): boolean {
  return bms_equal(a, b);
}

/** Lists are handled specially */
export function _equalList(a: List, b: List): boolean {
  let item_a: ListCell = null;
  let item_b: ListCell = null;
  // Try to reject by simple scalar checks before grovelling through all the
  // list elements...
  if (a.type !== b.type) {
    return false;
  }
  if (a.length !== b.length) {
    return false;
  }
  // We place the switch outside the loop for the sake of efficiency; this
  // may not be worth doing...
  switch (a.type) {
    case T_List:
      for (let item_a__state = { l1: a, l2: b, i: 0 } as ForBothState; (item_a = item_a__state.l1 !== null && item_a__state.i < item_a__state.l1.length ? ListCell.at(item_a__state.l1.elements, item_a__state.i) : null, item_b = item_a__state.l2 !== null && item_a__state.i < item_a__state.l2.length ? ListCell.at(item_a__state.l2.elements, item_a__state.i) : null, item_a !== null && item_b !== null); item_a__state.i++) {
        if (!equal(item_a.ptr_value, item_b.ptr_value)) {
          return false;
        }
      }
      break;
    case T_IntList:
      for (let item_a__state = { l1: a, l2: b, i: 0 } as ForBothState; (item_a = item_a__state.l1 !== null && item_a__state.i < item_a__state.l1.length ? ListCell.at(item_a__state.l1.elements, item_a__state.i) : null, item_b = item_a__state.l2 !== null && item_a__state.i < item_a__state.l2.length ? ListCell.at(item_a__state.l2.elements, item_a__state.i) : null, item_a !== null && item_b !== null); item_a__state.i++) {
        if (item_a.int_value !== item_b.int_value) {
          return false;
        }
      }
      break;
    case T_OidList:
      for (let item_a__state = { l1: a, l2: b, i: 0 } as ForBothState; (item_a = item_a__state.l1 !== null && item_a__state.i < item_a__state.l1.length ? ListCell.at(item_a__state.l1.elements, item_a__state.i) : null, item_b = item_a__state.l2 !== null && item_a__state.i < item_a__state.l2.length ? ListCell.at(item_a__state.l2.elements, item_a__state.i) : null, item_a !== null && item_b !== null); item_a__state.i++) {
        if (item_a.oid_value !== item_b.oid_value) {
          return false;
        }
      }
      break;
    case T_XidList:
      for (let item_a__state = { l1: a, l2: b, i: 0 } as ForBothState; (item_a = item_a__state.l1 !== null && item_a__state.i < item_a__state.l1.length ? ListCell.at(item_a__state.l1.elements, item_a__state.i) : null, item_b = item_a__state.l2 !== null && item_a__state.i < item_a__state.l2.length ? ListCell.at(item_a__state.l2.elements, item_a__state.i) : null, item_a !== null && item_b !== null); item_a__state.i++) {
        if (item_a.xid_value !== item_b.xid_value) {
          return false;
        }
      }
      break;
    default:
      throw elog(21, $c, 203, '_equalList')("unrecognized list node type: %d", a.type | 0);
      return false; // keep compiler quiet
  }
  // If we got here, we should have run out of elements of both lists
  return true;
}

/**
 * equal
 *   returns whether two nodes are equal
 */
export function equal(a: any, b: any): boolean {
  let retval: boolean = false;
  if (samePtr(a, b)) {
    return true;
  }
  // note that a!=b, so only one of them can be NULL
  if (a === null || b === null) {
    return false;
  }
  // are they the same type of nodes?
  if (a.type !== b.type) {
    return false;
  }
  // Guard against stack overflow due to overly complex expressions
  check_stack_depth();
  switch (a.type) {
    case T_Alias:
      retval = _equalAlias(a, b);
      break;
    case T_RangeVar:
      retval = _equalRangeVar(a, b);
      break;
    case T_TableFunc:
      retval = _equalTableFunc(a, b);
      break;
    case T_IntoClause:
      retval = _equalIntoClause(a, b);
      break;
    case T_Var:
      retval = _equalVar(a, b);
      break;
    case T_Const:
      retval = _equalConst(a, b);
      break;
    case T_Param:
      retval = _equalParam(a, b);
      break;
    case T_Aggref:
      retval = _equalAggref(a, b);
      break;
    case T_GroupingFunc:
      retval = _equalGroupingFunc(a, b);
      break;
    case T_WindowFunc:
      retval = _equalWindowFunc(a, b);
      break;
    case T_WindowFuncRunCondition:
      retval = _equalWindowFuncRunCondition(a, b);
      break;
    case T_MergeSupportFunc:
      retval = _equalMergeSupportFunc(a, b);
      break;
    case T_SubscriptingRef:
      retval = _equalSubscriptingRef(a, b);
      break;
    case T_FuncExpr:
      retval = _equalFuncExpr(a, b);
      break;
    case T_NamedArgExpr:
      retval = _equalNamedArgExpr(a, b);
      break;
    case T_OpExpr:
      retval = _equalOpExpr(a, b);
      break;
    case T_DistinctExpr:
      retval = _equalDistinctExpr(a, b);
      break;
    case T_NullIfExpr:
      retval = _equalNullIfExpr(a, b);
      break;
    case T_ScalarArrayOpExpr:
      retval = _equalScalarArrayOpExpr(a, b);
      break;
    case T_BoolExpr:
      retval = _equalBoolExpr(a, b);
      break;
    case T_SubLink:
      retval = _equalSubLink(a, b);
      break;
    case T_SubPlan:
      retval = _equalSubPlan(a, b);
      break;
    case T_AlternativeSubPlan:
      retval = _equalAlternativeSubPlan(a, b);
      break;
    case T_FieldSelect:
      retval = _equalFieldSelect(a, b);
      break;
    case T_FieldStore:
      retval = _equalFieldStore(a, b);
      break;
    case T_RelabelType:
      retval = _equalRelabelType(a, b);
      break;
    case T_CoerceViaIO:
      retval = _equalCoerceViaIO(a, b);
      break;
    case T_ArrayCoerceExpr:
      retval = _equalArrayCoerceExpr(a, b);
      break;
    case T_ConvertRowtypeExpr:
      retval = _equalConvertRowtypeExpr(a, b);
      break;
    case T_CollateExpr:
      retval = _equalCollateExpr(a, b);
      break;
    case T_CaseExpr:
      retval = _equalCaseExpr(a, b);
      break;
    case T_CaseWhen:
      retval = _equalCaseWhen(a, b);
      break;
    case T_CaseTestExpr:
      retval = _equalCaseTestExpr(a, b);
      break;
    case T_ArrayExpr:
      retval = _equalArrayExpr(a, b);
      break;
    case T_RowExpr:
      retval = _equalRowExpr(a, b);
      break;
    case T_RowCompareExpr:
      retval = _equalRowCompareExpr(a, b);
      break;
    case T_CoalesceExpr:
      retval = _equalCoalesceExpr(a, b);
      break;
    case T_MinMaxExpr:
      retval = _equalMinMaxExpr(a, b);
      break;
    case T_SQLValueFunction:
      retval = _equalSQLValueFunction(a, b);
      break;
    case T_XmlExpr:
      retval = _equalXmlExpr(a, b);
      break;
    case T_JsonFormat:
      retval = _equalJsonFormat(a, b);
      break;
    case T_JsonReturning:
      retval = _equalJsonReturning(a, b);
      break;
    case T_JsonValueExpr:
      retval = _equalJsonValueExpr(a, b);
      break;
    case T_JsonConstructorExpr:
      retval = _equalJsonConstructorExpr(a, b);
      break;
    case T_JsonIsPredicate:
      retval = _equalJsonIsPredicate(a, b);
      break;
    case T_JsonBehavior:
      retval = _equalJsonBehavior(a, b);
      break;
    case T_JsonExpr:
      retval = _equalJsonExpr(a, b);
      break;
    case T_JsonTablePath:
      retval = _equalJsonTablePath(a, b);
      break;
    case T_JsonTablePathScan:
      retval = _equalJsonTablePathScan(a, b);
      break;
    case T_JsonTableSiblingJoin:
      retval = _equalJsonTableSiblingJoin(a, b);
      break;
    case T_NullTest:
      retval = _equalNullTest(a, b);
      break;
    case T_BooleanTest:
      retval = _equalBooleanTest(a, b);
      break;
    case T_MergeAction:
      retval = _equalMergeAction(a, b);
      break;
    case T_CoerceToDomain:
      retval = _equalCoerceToDomain(a, b);
      break;
    case T_CoerceToDomainValue:
      retval = _equalCoerceToDomainValue(a, b);
      break;
    case T_SetToDefault:
      retval = _equalSetToDefault(a, b);
      break;
    case T_CurrentOfExpr:
      retval = _equalCurrentOfExpr(a, b);
      break;
    case T_NextValueExpr:
      retval = _equalNextValueExpr(a, b);
      break;
    case T_InferenceElem:
      retval = _equalInferenceElem(a, b);
      break;
    case T_ReturningExpr:
      retval = _equalReturningExpr(a, b);
      break;
    case T_TargetEntry:
      retval = _equalTargetEntry(a, b);
      break;
    case T_RangeTblRef:
      retval = _equalRangeTblRef(a, b);
      break;
    case T_JoinExpr:
      retval = _equalJoinExpr(a, b);
      break;
    case T_FromExpr:
      retval = _equalFromExpr(a, b);
      break;
    case T_OnConflictExpr:
      retval = _equalOnConflictExpr(a, b);
      break;
    case T_Query:
      retval = _equalQuery(a, b);
      break;
    case T_TypeName:
      retval = _equalTypeName(a, b);
      break;
    case T_ColumnRef:
      retval = _equalColumnRef(a, b);
      break;
    case T_ParamRef:
      retval = _equalParamRef(a, b);
      break;
    case T_A_Expr:
      retval = _equalA_Expr(a, b);
      break;
    case T_A_Const:
      retval = _equalA_Const(a, b);
      break;
    case T_TypeCast:
      retval = _equalTypeCast(a, b);
      break;
    case T_CollateClause:
      retval = _equalCollateClause(a, b);
      break;
    case T_RoleSpec:
      retval = _equalRoleSpec(a, b);
      break;
    case T_FuncCall:
      retval = _equalFuncCall(a, b);
      break;
    case T_A_Star:
      retval = _equalA_Star(a, b);
      break;
    case T_A_Indices:
      retval = _equalA_Indices(a, b);
      break;
    case T_A_Indirection:
      retval = _equalA_Indirection(a, b);
      break;
    case T_A_ArrayExpr:
      retval = _equalA_ArrayExpr(a, b);
      break;
    case T_ResTarget:
      retval = _equalResTarget(a, b);
      break;
    case T_MultiAssignRef:
      retval = _equalMultiAssignRef(a, b); // keep compiler quiet
      break;
    case T_SortBy:
      retval = _equalSortBy(a, b);
      break;
    case T_WindowDef:
      retval = _equalWindowDef(a, b);
      break;
    case T_RangeSubselect:
      retval = _equalRangeSubselect(a, b);
      break;
    case T_RangeFunction:
      retval = _equalRangeFunction(a, b);
      break;
    case T_RangeTableFunc:
      retval = _equalRangeTableFunc(a, b);
      break;
    case T_RangeTableFuncCol:
      retval = _equalRangeTableFuncCol(a, b);
      break;
    case T_RangeTableSample:
      retval = _equalRangeTableSample(a, b);
      break;
    case T_ColumnDef:
      retval = _equalColumnDef(a, b);
      break;
    case T_TableLikeClause:
      retval = _equalTableLikeClause(a, b);
      break;
    case T_IndexElem:
      retval = _equalIndexElem(a, b);
      break;
    case T_DefElem:
      retval = _equalDefElem(a, b);
      break;
    case T_LockingClause:
      retval = _equalLockingClause(a, b);
      break;
    case T_XmlSerialize:
      retval = _equalXmlSerialize(a, b);
      break;
    case T_PartitionElem:
      retval = _equalPartitionElem(a, b);
      break;
    case T_PartitionSpec:
      retval = _equalPartitionSpec(a, b);
      break;
    case T_PartitionBoundSpec:
      retval = _equalPartitionBoundSpec(a, b);
      break;
    case T_PartitionRangeDatum:
      retval = _equalPartitionRangeDatum(a, b);
      break;
    case T_PartitionCmd:
      retval = _equalPartitionCmd(a, b);
      break;
    case T_RangeTblEntry:
      retval = _equalRangeTblEntry(a, b);
      break;
    case T_RTEPermissionInfo:
      retval = _equalRTEPermissionInfo(a, b);
      break;
    case T_RangeTblFunction:
      retval = _equalRangeTblFunction(a, b);
      break;
    case T_TableSampleClause:
      retval = _equalTableSampleClause(a, b);
      break;
    case T_WithCheckOption:
      retval = _equalWithCheckOption(a, b);
      break;
    case T_SortGroupClause:
      retval = _equalSortGroupClause(a, b);
      break;
    case T_GroupingSet:
      retval = _equalGroupingSet(a, b);
      break;
    case T_WindowClause:
      retval = _equalWindowClause(a, b);
      break;
    case T_RowMarkClause:
      retval = _equalRowMarkClause(a, b);
      break;
    case T_WithClause:
      retval = _equalWithClause(a, b);
      break;
    case T_InferClause:
      retval = _equalInferClause(a, b);
      break;
    case T_OnConflictClause:
      retval = _equalOnConflictClause(a, b);
      break;
    case T_CTESearchClause:
      retval = _equalCTESearchClause(a, b);
      break;
    case T_CTECycleClause:
      retval = _equalCTECycleClause(a, b);
      break;
    case T_CommonTableExpr:
      retval = _equalCommonTableExpr(a, b);
      break;
    case T_MergeWhenClause:
      retval = _equalMergeWhenClause(a, b);
      break;
    case T_ReturningOption:
      retval = _equalReturningOption(a, b);
      break;
    case T_ReturningClause:
      retval = _equalReturningClause(a, b);
      break;
    case T_TriggerTransition:
      retval = _equalTriggerTransition(a, b);
      break;
    case T_JsonOutput:
      retval = _equalJsonOutput(a, b);
      break;
    case T_JsonArgument:
      retval = _equalJsonArgument(a, b);
      break;
    case T_JsonFuncExpr:
      retval = _equalJsonFuncExpr(a, b);
      break;
    case T_JsonTablePathSpec:
      retval = _equalJsonTablePathSpec(a, b);
      break;
    case T_JsonTable:
      retval = _equalJsonTable(a, b);
      break;
    case T_JsonTableColumn:
      retval = _equalJsonTableColumn(a, b);
      break;
    case T_JsonKeyValue:
      retval = _equalJsonKeyValue(a, b);
      break;
    case T_JsonParseExpr:
      retval = _equalJsonParseExpr(a, b);
      break;
    case T_JsonScalarExpr:
      retval = _equalJsonScalarExpr(a, b);
      break;
    case T_JsonSerializeExpr:
      retval = _equalJsonSerializeExpr(a, b);
      break;
    case T_JsonObjectConstructor:
      retval = _equalJsonObjectConstructor(a, b);
      break;
    case T_JsonArrayConstructor:
      retval = _equalJsonArrayConstructor(a, b);
      break;
    case T_JsonArrayQueryConstructor:
      retval = _equalJsonArrayQueryConstructor(a, b);
      break;
    case T_JsonAggConstructor:
      retval = _equalJsonAggConstructor(a, b);
      break;
    case T_JsonObjectAgg:
      retval = _equalJsonObjectAgg(a, b);
      break;
    case T_JsonArrayAgg:
      retval = _equalJsonArrayAgg(a, b);
      break;
    case T_RawStmt:
      retval = _equalRawStmt(a, b);
      break;
    case T_InsertStmt:
      retval = _equalInsertStmt(a, b);
      break;
    case T_DeleteStmt:
      retval = _equalDeleteStmt(a, b);
      break;
    case T_UpdateStmt:
      retval = _equalUpdateStmt(a, b);
      break;
    case T_MergeStmt:
      retval = _equalMergeStmt(a, b);
      break;
    case T_SelectStmt:
      retval = _equalSelectStmt(a, b);
      break;
    case T_SetOperationStmt:
      retval = _equalSetOperationStmt(a, b);
      break;
    case T_ReturnStmt:
      retval = _equalReturnStmt(a, b);
      break;
    case T_PLAssignStmt:
      retval = _equalPLAssignStmt(a, b);
      break;
    case T_CreateSchemaStmt:
      retval = _equalCreateSchemaStmt(a, b);
      break;
    case T_AlterTableStmt:
      retval = _equalAlterTableStmt(a, b);
      break;
    case T_AlterTableCmd:
      retval = _equalAlterTableCmd(a, b);
      break;
    case T_ATAlterConstraint:
      retval = _equalATAlterConstraint(a, b);
      break;
    case T_ReplicaIdentityStmt:
      retval = _equalReplicaIdentityStmt(a, b);
      break;
    case T_AlterCollationStmt:
      retval = _equalAlterCollationStmt(a, b);
      break;
    case T_AlterDomainStmt:
      retval = _equalAlterDomainStmt(a, b);
      break;
    case T_GrantStmt:
      retval = _equalGrantStmt(a, b);
      break;
    case T_ObjectWithArgs:
      retval = _equalObjectWithArgs(a, b);
      break;
    case T_AccessPriv:
      retval = _equalAccessPriv(a, b);
      break;
    case T_GrantRoleStmt:
      retval = _equalGrantRoleStmt(a, b);
      break;
    case T_AlterDefaultPrivilegesStmt:
      retval = _equalAlterDefaultPrivilegesStmt(a, b);
      break;
    case T_CopyStmt:
      retval = _equalCopyStmt(a, b);
      break;
    case T_VariableSetStmt:
      retval = _equalVariableSetStmt(a, b);
      break;
    case T_VariableShowStmt:
      retval = _equalVariableShowStmt(a, b);
      break;
    case T_CreateStmt:
      retval = _equalCreateStmt(a, b);
      break;
    case T_Constraint:
      retval = _equalConstraint(a, b);
      break;
    case T_CreateTableSpaceStmt:
      retval = _equalCreateTableSpaceStmt(a, b);
      break;
    case T_DropTableSpaceStmt:
      retval = _equalDropTableSpaceStmt(a, b);
      break;
    case T_AlterTableSpaceOptionsStmt:
      retval = _equalAlterTableSpaceOptionsStmt(a, b);
      break;
    case T_AlterTableMoveAllStmt:
      retval = _equalAlterTableMoveAllStmt(a, b);
      break;
    case T_CreateExtensionStmt:
      retval = _equalCreateExtensionStmt(a, b);
      break;
    case T_AlterExtensionStmt:
      retval = _equalAlterExtensionStmt(a, b);
      break;
    case T_AlterExtensionContentsStmt:
      retval = _equalAlterExtensionContentsStmt(a, b);
      break;
    case T_CreateFdwStmt:
      retval = _equalCreateFdwStmt(a, b);
      break;
    case T_AlterFdwStmt:
      retval = _equalAlterFdwStmt(a, b);
      break;
    case T_CreateForeignServerStmt:
      retval = _equalCreateForeignServerStmt(a, b);
      break;
    case T_AlterForeignServerStmt:
      retval = _equalAlterForeignServerStmt(a, b);
      break;
    case T_CreateForeignTableStmt:
      retval = _equalCreateForeignTableStmt(a, b);
      break;
    case T_CreateUserMappingStmt:
      retval = _equalCreateUserMappingStmt(a, b);
      break;
    case T_AlterUserMappingStmt:
      retval = _equalAlterUserMappingStmt(a, b);
      break;
    case T_DropUserMappingStmt:
      retval = _equalDropUserMappingStmt(a, b);
      break;
    case T_ImportForeignSchemaStmt:
      retval = _equalImportForeignSchemaStmt(a, b);
      break;
    case T_CreatePolicyStmt:
      retval = _equalCreatePolicyStmt(a, b);
      break;
    case T_AlterPolicyStmt:
      retval = _equalAlterPolicyStmt(a, b);
      break;
    case T_CreateAmStmt:
      retval = _equalCreateAmStmt(a, b);
      break;
    case T_CreateTrigStmt:
      retval = _equalCreateTrigStmt(a, b);
      break;
    case T_CreateEventTrigStmt:
      retval = _equalCreateEventTrigStmt(a, b);
      break;
    case T_AlterEventTrigStmt:
      retval = _equalAlterEventTrigStmt(a, b);
      break;
    case T_CreatePLangStmt:
      retval = _equalCreatePLangStmt(a, b);
      break;
    case T_CreateRoleStmt:
      retval = _equalCreateRoleStmt(a, b);
      break;
    case T_AlterRoleStmt:
      retval = _equalAlterRoleStmt(a, b);
      break;
    case T_AlterRoleSetStmt:
      retval = _equalAlterRoleSetStmt(a, b);
      break;
    case T_DropRoleStmt:
      retval = _equalDropRoleStmt(a, b);
      break;
    case T_CreateSeqStmt:
      retval = _equalCreateSeqStmt(a, b);
      break;
    case T_AlterSeqStmt:
      retval = _equalAlterSeqStmt(a, b);
      break;
    case T_DefineStmt:
      retval = _equalDefineStmt(a, b);
      break;
    case T_CreateDomainStmt:
      retval = _equalCreateDomainStmt(a, b);
      break;
    case T_CreateOpClassStmt:
      retval = _equalCreateOpClassStmt(a, b);
      break;
    case T_CreateOpClassItem:
      retval = _equalCreateOpClassItem(a, b);
      break;
    case T_CreateOpFamilyStmt:
      retval = _equalCreateOpFamilyStmt(a, b);
      break;
    case T_AlterOpFamilyStmt:
      retval = _equalAlterOpFamilyStmt(a, b);
      break;
    case T_DropStmt:
      retval = _equalDropStmt(a, b);
      break;
    case T_TruncateStmt:
      retval = _equalTruncateStmt(a, b);
      break;
    case T_CommentStmt:
      retval = _equalCommentStmt(a, b);
      break;
    case T_SecLabelStmt:
      retval = _equalSecLabelStmt(a, b);
      break;
    case T_DeclareCursorStmt:
      retval = _equalDeclareCursorStmt(a, b);
      break;
    case T_ClosePortalStmt:
      retval = _equalClosePortalStmt(a, b);
      break;
    case T_FetchStmt:
      retval = _equalFetchStmt(a, b);
      break;
    case T_IndexStmt:
      retval = _equalIndexStmt(a, b);
      break;
    case T_CreateStatsStmt:
      retval = _equalCreateStatsStmt(a, b);
      break;
    case T_StatsElem:
      retval = _equalStatsElem(a, b);
      break;
    case T_AlterStatsStmt:
      retval = _equalAlterStatsStmt(a, b);
      break;
    case T_CreateFunctionStmt:
      retval = _equalCreateFunctionStmt(a, b);
      break;
    case T_FunctionParameter:
      retval = _equalFunctionParameter(a, b);
      break;
    case T_AlterFunctionStmt:
      retval = _equalAlterFunctionStmt(a, b);
      break;
    case T_DoStmt:
      retval = _equalDoStmt(a, b);
      break;
    case T_CallStmt:
      retval = _equalCallStmt(a, b);
      break;
    case T_RenameStmt:
      retval = _equalRenameStmt(a, b);
      break;
    case T_AlterObjectDependsStmt:
      retval = _equalAlterObjectDependsStmt(a, b);
      break;
    case T_AlterObjectSchemaStmt:
      retval = _equalAlterObjectSchemaStmt(a, b);
      break;
    case T_AlterOwnerStmt:
      retval = _equalAlterOwnerStmt(a, b);
      break;
    case T_AlterOperatorStmt:
      retval = _equalAlterOperatorStmt(a, b);
      break;
    case T_AlterTypeStmt:
      retval = _equalAlterTypeStmt(a, b);
      break;
    case T_RuleStmt:
      retval = _equalRuleStmt(a, b);
      break;
    case T_NotifyStmt:
      retval = _equalNotifyStmt(a, b);
      break;
    case T_ListenStmt:
      retval = _equalListenStmt(a, b);
      break;
    case T_UnlistenStmt:
      retval = _equalUnlistenStmt(a, b);
      break;
    case T_TransactionStmt:
      retval = _equalTransactionStmt(a, b);
      break;
    case T_CompositeTypeStmt:
      retval = _equalCompositeTypeStmt(a, b);
      break;
    case T_CreateEnumStmt:
      retval = _equalCreateEnumStmt(a, b);
      break;
    case T_CreateRangeStmt:
      retval = _equalCreateRangeStmt(a, b);
      break;
    case T_AlterEnumStmt:
      retval = _equalAlterEnumStmt(a, b);
      break;
    case T_ViewStmt:
      retval = _equalViewStmt(a, b);
      break;
    case T_LoadStmt:
      retval = _equalLoadStmt(a, b);
      break;
    case T_CreatedbStmt:
      retval = _equalCreatedbStmt(a, b);
      break;
    case T_AlterDatabaseStmt:
      retval = _equalAlterDatabaseStmt(a, b);
      break;
    case T_AlterDatabaseRefreshCollStmt:
      retval = _equalAlterDatabaseRefreshCollStmt(a, b);
      break;
    case T_AlterDatabaseSetStmt:
      retval = _equalAlterDatabaseSetStmt(a, b);
      break;
    case T_DropdbStmt:
      retval = _equalDropdbStmt(a, b);
      break;
    case T_AlterSystemStmt:
      retval = _equalAlterSystemStmt(a, b);
      break;
    case T_VacuumStmt:
      retval = _equalVacuumStmt(a, b);
      break;
    case T_VacuumRelation:
      retval = _equalVacuumRelation(a, b);
      break;
    case T_RepackStmt:
      retval = _equalRepackStmt(a, b);
      break;
    case T_ExplainStmt:
      retval = _equalExplainStmt(a, b);
      break;
    case T_CreateTableAsStmt:
      retval = _equalCreateTableAsStmt(a, b);
      break;
    case T_RefreshMatViewStmt:
      retval = _equalRefreshMatViewStmt(a, b);
      break;
    case T_CheckPointStmt:
      retval = _equalCheckPointStmt(a, b);
      break;
    case T_DiscardStmt:
      retval = _equalDiscardStmt(a, b);
      break;
    case T_LockStmt:
      retval = _equalLockStmt(a, b);
      break;
    case T_ConstraintsSetStmt:
      retval = _equalConstraintsSetStmt(a, b);
      break;
    case T_ReindexStmt:
      retval = _equalReindexStmt(a, b);
      break;
    case T_CreateConversionStmt:
      retval = _equalCreateConversionStmt(a, b);
      break;
    case T_CreateCastStmt:
      retval = _equalCreateCastStmt(a, b);
      break;
    case T_CreateTransformStmt:
      retval = _equalCreateTransformStmt(a, b);
      break;
    case T_PrepareStmt:
      retval = _equalPrepareStmt(a, b);
      break;
    case T_ExecuteStmt:
      retval = _equalExecuteStmt(a, b);
      break;
    case T_DeallocateStmt:
      retval = _equalDeallocateStmt(a, b);
      break;
    case T_DropOwnedStmt:
      retval = _equalDropOwnedStmt(a, b);
      break;
    case T_ReassignOwnedStmt:
      retval = _equalReassignOwnedStmt(a, b);
      break;
    case T_AlterTSDictionaryStmt:
      retval = _equalAlterTSDictionaryStmt(a, b);
      break;
    case T_AlterTSConfigurationStmt:
      retval = _equalAlterTSConfigurationStmt(a, b);
      break;
    case T_PublicationTable:
      retval = _equalPublicationTable(a, b);
      break;
    case T_PublicationObjSpec:
      retval = _equalPublicationObjSpec(a, b);
      break;
    case T_PublicationAllObjSpec:
      retval = _equalPublicationAllObjSpec(a, b);
      break;
    case T_CreatePublicationStmt:
      retval = _equalCreatePublicationStmt(a, b);
      break;
    case T_AlterPublicationStmt:
      retval = _equalAlterPublicationStmt(a, b);
      break;
    case T_CreateSubscriptionStmt:
      retval = _equalCreateSubscriptionStmt(a, b);
      break;
    case T_AlterSubscriptionStmt:
      retval = _equalAlterSubscriptionStmt(a, b);
      break;
    case T_DropSubscriptionStmt:
      retval = _equalDropSubscriptionStmt(a, b);
      break;
    case T_WaitStmt:
      retval = _equalWaitStmt(a, b);
      break;
    case T_PathKey:
      retval = _equalPathKey(a, b);
      break;
    case T_GroupByOrdering:
      retval = _equalGroupByOrdering(a, b);
      break;
    case T_RestrictInfo:
      retval = _equalRestrictInfo(a, b);
      break;
    case T_PlaceHolderVar:
      retval = _equalPlaceHolderVar(a, b);
      break;
    case T_SpecialJoinInfo:
      retval = _equalSpecialJoinInfo(a, b);
      break;
    case T_AppendRelInfo:
      retval = _equalAppendRelInfo(a, b);
      break;
    case T_PlaceHolderInfo:
      retval = _equalPlaceHolderInfo(a, b);
      break;
    case T_AggClauseInfo:
      retval = _equalAggClauseInfo(a, b);
      break;
    case T_GroupingExprInfo:
      retval = _equalGroupingExprInfo(a, b);
      break;
    case T_SubPlanRTInfo:
      retval = _equalSubPlanRTInfo(a, b);
      break;
    case T_ElidedNode:
      retval = _equalElidedNode(a, b);
      break;
    case T_Bitmapset:
      retval = _equalBitmapset(a, b);
      break;
    case T_ExtensibleNode:
      retval = _equalExtensibleNode(a, b);
      break;
    case T_Integer:
      retval = _equalInteger(a, b);
      break;
    case T_Float:
      retval = _equalFloat(a, b);
      break;
    case T_Boolean:
      retval = _equalBoolean(a, b);
      break;
    case T_String:
      retval = _equalString(a, b);
      break;
    case T_BitString:
      retval = _equalBitString(a, b);
      break;
    case T_List:
    case T_IntList:
    case T_OidList:
    case T_XidList:
      retval = _equalList(a, b);
      break;
    default:
      throw elog(21, $c, 257, 'equal')("unrecognized node type: %d", a.type | 0);
      retval = false;
      break;
  }
  return retval;
}
