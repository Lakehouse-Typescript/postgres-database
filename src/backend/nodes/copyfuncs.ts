// copyfuncs.c
//   Copy functions for Postgres tree nodes.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/nodes/copyfuncs.c
import { bms_copy } from './bitmapset.ts';
import { GetExtensibleNodeMethods } from './extensible.ts';
import { list_copy, list_copy_deep } from './list.ts';
import { datumCopy } from '../utils/adt/datum.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { T_ATAlterConstraint, T_A_ArrayExpr, T_A_Const, T_A_Expr, T_A_Indices, T_A_Indirection, T_A_Star, T_AccessPriv, T_Agg, T_AggClauseInfo, T_Aggref, T_Alias, T_AlterCollationStmt, T_AlterDatabaseRefreshCollStmt, T_AlterDatabaseSetStmt, T_AlterDatabaseStmt, T_AlterDefaultPrivilegesStmt, T_AlterDomainStmt, T_AlterEnumStmt, T_AlterEventTrigStmt, T_AlterExtensionContentsStmt, T_AlterExtensionStmt, T_AlterFdwStmt, T_AlterForeignServerStmt, T_AlterFunctionStmt, T_AlterObjectDependsStmt, T_AlterObjectSchemaStmt, T_AlterOpFamilyStmt, T_AlterOperatorStmt, T_AlterOwnerStmt, T_AlterPolicyStmt, T_AlterPublicationStmt, T_AlterRoleSetStmt, T_AlterRoleStmt, T_AlterSeqStmt, T_AlterStatsStmt, T_AlterSubscriptionStmt, T_AlterSystemStmt, T_AlterTSConfigurationStmt, T_AlterTSDictionaryStmt, T_AlterTableCmd, T_AlterTableMoveAllStmt, T_AlterTableSpaceOptionsStmt, T_AlterTableStmt, T_AlterTypeStmt, T_AlterUserMappingStmt, T_AlternativeSubPlan, T_Append, T_AppendRelInfo, T_ArrayCoerceExpr, T_ArrayExpr, T_BitString, T_BitmapAnd, T_BitmapHeapScan, T_BitmapIndexScan, T_BitmapOr, T_Bitmapset, T_BoolExpr, T_Boolean, T_BooleanTest, T_CTECycleClause, T_CTESearchClause, T_CallStmt, T_CaseExpr, T_CaseTestExpr, T_CaseWhen, T_CheckPointStmt, T_ClosePortalStmt, T_CoalesceExpr, T_CoerceToDomain, T_CoerceToDomainValue, T_CoerceViaIO, T_CollateClause, T_CollateExpr, T_ColumnDef, T_ColumnRef, T_CommentStmt, T_CommonTableExpr, T_CompositeTypeStmt, T_Const, T_Constraint, T_ConstraintsSetStmt, T_ConvertRowtypeExpr, T_CopyStmt, T_CreateAmStmt, T_CreateCastStmt, T_CreateConversionStmt, T_CreateDomainStmt, T_CreateEnumStmt, T_CreateEventTrigStmt, T_CreateExtensionStmt, T_CreateFdwStmt, T_CreateForeignServerStmt, T_CreateForeignTableStmt, T_CreateFunctionStmt, T_CreateOpClassItem, T_CreateOpClassStmt, T_CreateOpFamilyStmt, T_CreatePLangStmt, T_CreatePolicyStmt, T_CreatePublicationStmt, T_CreateRangeStmt, T_CreateRoleStmt, T_CreateSchemaStmt, T_CreateSeqStmt, T_CreateStatsStmt, T_CreateStmt, T_CreateSubscriptionStmt, T_CreateTableAsStmt, T_CreateTableSpaceStmt, T_CreateTransformStmt, T_CreateTrigStmt, T_CreateUserMappingStmt, T_CreatedbStmt, T_CteScan, T_CurrentOfExpr, T_CustomScan, T_DeallocateStmt, T_DeclareCursorStmt, T_DefElem, T_DefineStmt, T_DeleteStmt, T_DiscardStmt, T_DistinctExpr, T_DoStmt, T_DropOwnedStmt, T_DropRoleStmt, T_DropStmt, T_DropSubscriptionStmt, T_DropTableSpaceStmt, T_DropUserMappingStmt, T_DropdbStmt, T_ElidedNode, T_ExecuteStmt, T_ExplainStmt, T_ExtensibleNode, T_FetchStmt, T_FieldSelect, T_FieldStore, T_Float, T_ForeignKeyCacheInfo, T_ForeignScan, T_FromExpr, T_FuncCall, T_FuncExpr, T_FunctionParameter, T_FunctionScan, T_Gather, T_GatherMerge, T_GrantRoleStmt, T_GrantStmt, T_Group, T_GroupByOrdering, T_GroupingExprInfo, T_GroupingFunc, T_GroupingSet, T_Hash, T_HashJoin, T_ImportForeignSchemaStmt, T_IncrementalSort, T_IndexElem, T_IndexOnlyScan, T_IndexScan, T_IndexStmt, T_InferClause, T_InferenceElem, T_InsertStmt, T_IntList, T_Integer, T_IntoClause, T_JoinExpr, T_JsonAggConstructor, T_JsonArgument, T_JsonArrayAgg, T_JsonArrayConstructor, T_JsonArrayQueryConstructor, T_JsonBehavior, T_JsonConstructorExpr, T_JsonExpr, T_JsonFormat, T_JsonFuncExpr, T_JsonIsPredicate, T_JsonKeyValue, T_JsonObjectAgg, T_JsonObjectConstructor, T_JsonOutput, T_JsonParseExpr, T_JsonReturning, T_JsonScalarExpr, T_JsonSerializeExpr, T_JsonTable, T_JsonTableColumn, T_JsonTablePath, T_JsonTablePathScan, T_JsonTablePathSpec, T_JsonTableSiblingJoin, T_JsonValueExpr, T_Limit, T_List, T_ListenStmt, T_LoadStmt, T_LockRows, T_LockStmt, T_LockingClause, T_Material, T_Memoize, T_MergeAction, T_MergeAppend, T_MergeJoin, T_MergeStmt, T_MergeSupportFunc, T_MergeWhenClause, T_MinMaxExpr, T_ModifyTable, T_MultiAssignRef, T_NamedArgExpr, T_NamedTuplestoreScan, T_NestLoop, T_NestLoopParam, T_NextValueExpr, T_NotifyStmt, T_NullIfExpr, T_NullTest, T_ObjectWithArgs, T_OidList, T_OnConflictClause, T_OnConflictExpr, T_OpExpr, T_PLAssignStmt, T_Param, T_ParamRef, T_PartitionBoundSpec, T_PartitionCmd, T_PartitionElem, T_PartitionPruneInfo, T_PartitionPruneStepCombine, T_PartitionPruneStepOp, T_PartitionRangeDatum, T_PartitionSpec, T_PartitionedRelPruneInfo, T_PathKey, T_PlaceHolderInfo, T_PlaceHolderVar, T_PlanInvalItem, T_PlanRowMark, T_PlannedStmt, T_PrepareStmt, T_ProjectSet, T_PublicationAllObjSpec, T_PublicationObjSpec, T_PublicationTable, T_Query, T_RTEPermissionInfo, T_RangeFunction, T_RangeSubselect, T_RangeTableFunc, T_RangeTableFuncCol, T_RangeTableSample, T_RangeTblEntry, T_RangeTblFunction, T_RangeTblRef, T_RangeVar, T_RawStmt, T_ReassignOwnedStmt, T_RecursiveUnion, T_RefreshMatViewStmt, T_ReindexStmt, T_RelabelType, T_RenameStmt, T_RepackStmt, T_ReplicaIdentityStmt, T_ResTarget, T_RestrictInfo, T_Result, T_ReturnStmt, T_ReturningClause, T_ReturningExpr, T_ReturningOption, T_RoleSpec, T_RowCompareExpr, T_RowExpr, T_RowMarkClause, T_RuleStmt, T_SQLValueFunction, T_SampleScan, T_ScalarArrayOpExpr, T_SecLabelStmt, T_SelectStmt, T_SeqScan, T_SetOp, T_SetOperationStmt, T_SetToDefault, T_Sort, T_SortBy, T_SortGroupClause, T_SpecialJoinInfo, T_StatsElem, T_String, T_SubLink, T_SubPlan, T_SubPlanRTInfo, T_SubqueryScan, T_SubscriptingRef, T_TableFunc, T_TableFuncScan, T_TableLikeClause, T_TableSampleClause, T_TargetEntry, T_TidRangeScan, T_TidScan, T_TransactionStmt, T_TriggerTransition, T_TruncateStmt, T_TypeCast, T_TypeName, T_Unique, T_UnlistenStmt, T_UpdateStmt, T_VacuumRelation, T_VacuumStmt, T_ValuesScan, T_Var, T_VariableSetStmt, T_VariableShowStmt, T_ViewStmt, T_WaitStmt, T_WindowAgg, T_WindowClause, T_WindowDef, T_WindowFunc, T_WindowFuncRunCondition, T_WithCheckOption, T_WithClause, T_WorkTableScan, T_XidList, T_XmlExpr, T_XmlSerialize } from '../../include/nodes/nodes.ts';
import { newNode } from '../../include/nodes/nodes.inline.ts';
import { ATAlterConstraint, A_ArrayExpr, A_Const, A_Expr, A_Indices, A_Indirection, A_Star, AccessPriv, AlterCollationStmt, AlterDatabaseRefreshCollStmt, AlterDatabaseSetStmt, AlterDatabaseStmt, AlterDefaultPrivilegesStmt, AlterDomainStmt, AlterEnumStmt, AlterEventTrigStmt, AlterExtensionContentsStmt, AlterExtensionStmt, AlterFdwStmt, AlterForeignServerStmt, AlterFunctionStmt, AlterObjectDependsStmt, AlterObjectSchemaStmt, AlterOpFamilyStmt, AlterOperatorStmt, AlterOwnerStmt, AlterPolicyStmt, AlterPublicationStmt, AlterRoleSetStmt, AlterRoleStmt, AlterSeqStmt, AlterStatsStmt, AlterSubscriptionStmt, AlterSystemStmt, AlterTSConfigurationStmt, AlterTSDictionaryStmt, AlterTableCmd, AlterTableMoveAllStmt, AlterTableSpaceOptionsStmt, AlterTableStmt, AlterTypeStmt, AlterUserMappingStmt, CTECycleClause, CTESearchClause, CallStmt, CheckPointStmt, ClosePortalStmt, CollateClause, ColumnDef, ColumnRef, CommentStmt, CommonTableExpr, CompositeTypeStmt, Constraint, ConstraintsSetStmt, CopyStmt, CreateAmStmt, CreateCastStmt, CreateConversionStmt, CreateDomainStmt, CreateEnumStmt, CreateEventTrigStmt, CreateExtensionStmt, CreateFdwStmt, CreateForeignServerStmt, CreateForeignTableStmt, CreateFunctionStmt, CreateOpClassItem, CreateOpClassStmt, CreateOpFamilyStmt, CreatePLangStmt, CreatePolicyStmt, CreatePublicationStmt, CreateRangeStmt, CreateRoleStmt, CreateSchemaStmt, CreateSeqStmt, CreateStatsStmt, CreateStmt, CreateSubscriptionStmt, CreateTableAsStmt, CreateTableSpaceStmt, CreateTransformStmt, CreateTrigStmt, CreateUserMappingStmt, CreatedbStmt, DeallocateStmt, DeclareCursorStmt, DefElem, DefineStmt, DeleteStmt, DiscardStmt, DoStmt, DropOwnedStmt, DropRoleStmt, DropStmt, DropSubscriptionStmt, DropTableSpaceStmt, DropUserMappingStmt, DropdbStmt, ExecuteStmt, ExplainStmt, FetchStmt, FuncCall, FunctionParameter, GrantRoleStmt, GrantStmt, GroupingSet, ImportForeignSchemaStmt, IndexElem, IndexStmt, InferClause, InsertStmt, JsonAggConstructor, JsonArgument, JsonArrayAgg, JsonArrayConstructor, JsonArrayQueryConstructor, JsonFuncExpr, JsonKeyValue, JsonObjectAgg, JsonObjectConstructor, JsonOutput, JsonParseExpr, JsonScalarExpr, JsonSerializeExpr, JsonTable, JsonTableColumn, JsonTablePathSpec, ListenStmt, LoadStmt, LockStmt, LockingClause, MergeStmt, MergeWhenClause, MultiAssignRef, NotifyStmt, ObjectWithArgs, OnConflictClause, PLAssignStmt, ParamRef, PartitionBoundSpec, PartitionCmd, PartitionElem, PartitionRangeDatum, PartitionSpec, PrepareStmt, PublicationAllObjSpec, PublicationObjSpec, PublicationTable, Query, RTEPermissionInfo, RangeFunction, RangeSubselect, RangeTableFunc, RangeTableFuncCol, RangeTableSample, RangeTblEntry, RangeTblFunction, RawStmt, ReassignOwnedStmt, RefreshMatViewStmt, ReindexStmt, RenameStmt, RepackStmt, ReplicaIdentityStmt, ResTarget, ReturnStmt, ReturningClause, ReturningOption, RoleSpec, RowMarkClause, RuleStmt, SecLabelStmt, SelectStmt, SetOperationStmt, SortBy, SortGroupClause, StatsElem, TableLikeClause, TableSampleClause, TransactionStmt, TriggerTransition, TruncateStmt, TypeCast, TypeName, UnlistenStmt, UpdateStmt, VacuumRelation, VacuumStmt, VariableSetStmt, VariableShowStmt, ViewStmt, WaitStmt, WindowClause, WindowDef, WithCheckOption, WithClause, XmlSerialize } from '../../include/nodes/parsenodes.ts';
import { AggClauseInfo, AppendRelInfo, GroupByOrdering, GroupingExprInfo, PathKey, PlaceHolderInfo, PlaceHolderVar, QualCost, RestrictInfo, SpecialJoinInfo } from '../../include/nodes/pathnodes.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { Agg, Append, BitmapAnd, BitmapHeapScan, BitmapIndexScan, BitmapOr, CteScan, CustomScan, ElidedNode, ForeignScan, FunctionScan, Gather, GatherMerge, Group, Hash, HashJoin, IncrementalSort, IndexOnlyScan, IndexScan, Limit, LockRows, Material, Memoize, MergeAppend, MergeJoin, ModifyTable, NamedTuplestoreScan, NestLoop, NestLoopParam, PartitionPruneInfo, PartitionPruneStepCombine, PartitionPruneStepOp, PartitionedRelPruneInfo, PlanInvalItem, PlanRowMark, PlannedStmt, ProjectSet, RecursiveUnion, Result, SampleScan, SeqScan, SetOp, Sort, SubPlanRTInfo, SubqueryScan, TableFuncScan, TidRangeScan, TidScan, Unique, ValuesScan, WindowAgg, WorkTableScan } from '../../include/nodes/plannodes.ts';
import { Aggref, Alias, AlternativeSubPlan, ArrayCoerceExpr, ArrayExpr, BoolExpr, BooleanTest, CaseExpr, CaseTestExpr, CaseWhen, CoalesceExpr, CoerceToDomain, CoerceToDomainValue, CoerceViaIO, CollateExpr, Const, ConvertRowtypeExpr, CurrentOfExpr, FieldSelect, FieldStore, FromExpr, FuncExpr, GroupingFunc, InferenceElem, IntoClause, JoinExpr, JsonBehavior, JsonConstructorExpr, JsonExpr, JsonFormat, JsonIsPredicate, JsonReturning, JsonTablePath, JsonTablePathScan, JsonTableSiblingJoin, JsonValueExpr, MergeAction, MergeSupportFunc, MinMaxExpr, NamedArgExpr, NextValueExpr, NullTest, OnConflictExpr, OpExpr, Param, RangeTblRef, RangeVar, RelabelType, ReturningExpr, RowCompareExpr, RowExpr, SQLValueFunction, ScalarArrayOpExpr, SetToDefault, SubLink, SubPlan, SubscriptingRef, TableFunc, TargetEntry, Var, WindowFunc, WindowFuncRunCondition, XmlExpr } from '../../include/nodes/primnodes.ts';
import { BitString, Boolean, Float, Integer, String } from '../../include/nodes/value.ts';
import { ForeignKeyCacheInfo } from '../../include/utils/rel.ts';
import { allocArr, assignAs, copyAs, copyNumbers, makeNode } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { ExtensibleNode, ExtensibleNodeMethods } from '../../include/nodes/extensible.ts';
import type { Node } from '../../include/nodes/nodes.ts';

/** For error reports. */
const $c = 'copyfuncs.c';

export function _copyAlias(from: Alias): Alias {
  const newnode: Alias = makeNode(Alias, T_Alias);
  newnode.aliasname = from.aliasname ? pstrdup(from.aliasname) : null;
  newnode.colnames = copyObjectImpl(from.colnames);
  return newnode;
}

export function _copyRangeVar(from: RangeVar): RangeVar {
  const newnode: RangeVar = makeNode(RangeVar, T_RangeVar);
  newnode.catalogname = from.catalogname ? pstrdup(from.catalogname) : null;
  newnode.schemaname = from.schemaname ? pstrdup(from.schemaname) : null;
  newnode.relname = from.relname ? pstrdup(from.relname) : null;
  newnode.inh = from.inh;
  newnode.relpersistence = from.relpersistence;
  newnode.alias = copyObjectImpl(from.alias);
  newnode.location = from.location;
  return newnode;
}

export function _copyTableFunc(from: TableFunc): TableFunc {
  const newnode: TableFunc = makeNode(TableFunc, T_TableFunc);
  newnode.functype = from.functype;
  newnode.ns_uris = copyObjectImpl(from.ns_uris);
  newnode.ns_names = copyObjectImpl(from.ns_names);
  newnode.docexpr = copyObjectImpl(from.docexpr);
  newnode.rowexpr = copyObjectImpl(from.rowexpr);
  newnode.colnames = copyObjectImpl(from.colnames);
  newnode.coltypes = copyObjectImpl(from.coltypes);
  newnode.coltypmods = copyObjectImpl(from.coltypmods);
  newnode.colcollations = copyObjectImpl(from.colcollations);
  newnode.colexprs = copyObjectImpl(from.colexprs);
  newnode.coldefexprs = copyObjectImpl(from.coldefexprs);
  newnode.colvalexprs = copyObjectImpl(from.colvalexprs);
  newnode.passingvalexprs = copyObjectImpl(from.passingvalexprs);
  newnode.notnulls = bms_copy(from.notnulls);
  newnode.plan = copyObjectImpl(from.plan);
  newnode.ordinalitycol = from.ordinalitycol;
  newnode.location = from.location;
  return newnode;
}

export function _copyIntoClause(from: IntoClause): IntoClause {
  const newnode: IntoClause = makeNode(IntoClause, T_IntoClause);
  newnode.rel = copyObjectImpl(from.rel);
  newnode.colNames = copyObjectImpl(from.colNames);
  newnode.accessMethod = from.accessMethod ? pstrdup(from.accessMethod) : null;
  newnode.options = copyObjectImpl(from.options);
  newnode.onCommit = from.onCommit;
  newnode.tableSpaceName = from.tableSpaceName ? pstrdup(from.tableSpaceName) : null;
  newnode.viewQuery = copyObjectImpl(from.viewQuery);
  newnode.skipData = from.skipData;
  return newnode;
}

export function _copyVar(from: Var): Var {
  const newnode: Var = makeNode(Var, T_Var);
  newnode.varno = from.varno;
  newnode.varattno = from.varattno;
  newnode.vartype = from.vartype;
  newnode.vartypmod = from.vartypmod;
  newnode.varcollid = from.varcollid;
  newnode.varnullingrels = bms_copy(from.varnullingrels);
  newnode.varlevelsup = from.varlevelsup;
  newnode.varreturningtype = from.varreturningtype;
  newnode.varnosyn = from.varnosyn;
  newnode.varattnosyn = from.varattnosyn;
  newnode.location = from.location;
  return newnode;
}

export function _copyParam(from: Param): Param {
  const newnode: Param = makeNode(Param, T_Param);
  newnode.paramkind = from.paramkind;
  newnode.paramid = from.paramid;
  newnode.paramtype = from.paramtype;
  newnode.paramtypmod = from.paramtypmod;
  newnode.paramcollid = from.paramcollid;
  newnode.location = from.location;
  return newnode;
}

export function _copyAggref(from: Aggref): Aggref {
  const newnode: Aggref = makeNode(Aggref, T_Aggref);
  newnode.aggfnoid = from.aggfnoid;
  newnode.aggtype = from.aggtype;
  newnode.aggcollid = from.aggcollid;
  newnode.inputcollid = from.inputcollid;
  newnode.aggtranstype = from.aggtranstype;
  newnode.aggargtypes = copyObjectImpl(from.aggargtypes);
  newnode.aggdirectargs = copyObjectImpl(from.aggdirectargs);
  newnode.args = copyObjectImpl(from.args);
  newnode.aggorder = copyObjectImpl(from.aggorder);
  newnode.aggdistinct = copyObjectImpl(from.aggdistinct);
  newnode.aggfilter = copyObjectImpl(from.aggfilter);
  newnode.aggstar = from.aggstar;
  newnode.aggvariadic = from.aggvariadic;
  newnode.aggkind = from.aggkind;
  newnode.aggpresorted = from.aggpresorted;
  newnode.agglevelsup = from.agglevelsup;
  newnode.aggsplit = from.aggsplit;
  newnode.aggno = from.aggno;
  newnode.aggtransno = from.aggtransno;
  newnode.location = from.location;
  return newnode;
}

export function _copyGroupingFunc(from: GroupingFunc): GroupingFunc {
  const newnode: GroupingFunc = makeNode(GroupingFunc, T_GroupingFunc);
  newnode.args = copyObjectImpl(from.args);
  newnode.refs = copyObjectImpl(from.refs);
  newnode.cols = copyObjectImpl(from.cols);
  newnode.agglevelsup = from.agglevelsup;
  newnode.location = from.location;
  return newnode;
}

export function _copyWindowFunc(from: WindowFunc): WindowFunc {
  const newnode: WindowFunc = makeNode(WindowFunc, T_WindowFunc);
  newnode.winfnoid = from.winfnoid;
  newnode.wintype = from.wintype;
  newnode.wincollid = from.wincollid;
  newnode.inputcollid = from.inputcollid;
  newnode.args = copyObjectImpl(from.args);
  newnode.aggfilter = copyObjectImpl(from.aggfilter);
  newnode.runCondition = copyObjectImpl(from.runCondition);
  newnode.winref = from.winref;
  newnode.winstar = from.winstar;
  newnode.winagg = from.winagg;
  newnode.ignore_nulls = from.ignore_nulls;
  newnode.location = from.location;
  return newnode;
}

export function _copyWindowFuncRunCondition(from: WindowFuncRunCondition): WindowFuncRunCondition {
  const newnode: WindowFuncRunCondition = makeNode(WindowFuncRunCondition, T_WindowFuncRunCondition);
  newnode.opno = from.opno;
  newnode.inputcollid = from.inputcollid;
  newnode.wfunc_left = from.wfunc_left;
  newnode.arg = copyObjectImpl(from.arg);
  return newnode;
}

export function _copyMergeSupportFunc(from: MergeSupportFunc): MergeSupportFunc {
  const newnode: MergeSupportFunc = makeNode(MergeSupportFunc, T_MergeSupportFunc);
  newnode.msftype = from.msftype;
  newnode.msfcollid = from.msfcollid;
  newnode.location = from.location;
  return newnode;
}

export function _copySubscriptingRef(from: SubscriptingRef): SubscriptingRef {
  const newnode: SubscriptingRef = makeNode(SubscriptingRef, T_SubscriptingRef);
  newnode.refcontainertype = from.refcontainertype;
  newnode.refelemtype = from.refelemtype;
  newnode.refrestype = from.refrestype;
  newnode.reftypmod = from.reftypmod;
  newnode.refcollid = from.refcollid;
  newnode.refupperindexpr = copyObjectImpl(from.refupperindexpr);
  newnode.reflowerindexpr = copyObjectImpl(from.reflowerindexpr);
  newnode.refexpr = copyObjectImpl(from.refexpr);
  newnode.refassgnexpr = copyObjectImpl(from.refassgnexpr);
  return newnode;
}

export function _copyFuncExpr(from: FuncExpr): FuncExpr {
  const newnode: FuncExpr = makeNode(FuncExpr, T_FuncExpr);
  newnode.funcid = from.funcid;
  newnode.funcresulttype = from.funcresulttype;
  newnode.funcretset = from.funcretset;
  newnode.funcvariadic = from.funcvariadic;
  newnode.funcformat = from.funcformat;
  newnode.funccollid = from.funccollid;
  newnode.inputcollid = from.inputcollid;
  newnode.args = copyObjectImpl(from.args);
  newnode.location = from.location;
  return newnode;
}

export function _copyNamedArgExpr(from: NamedArgExpr): NamedArgExpr {
  const newnode: NamedArgExpr = makeNode(NamedArgExpr, T_NamedArgExpr);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.argnumber = from.argnumber;
  newnode.location = from.location;
  return newnode;
}

export function _copyOpExpr(from: OpExpr): OpExpr {
  const newnode: OpExpr = makeNode(OpExpr, T_OpExpr);
  newnode.opno = from.opno;
  newnode.opfuncid = from.opfuncid;
  newnode.opresulttype = from.opresulttype;
  newnode.opretset = from.opretset;
  newnode.opcollid = from.opcollid;
  newnode.inputcollid = from.inputcollid;
  newnode.args = copyObjectImpl(from.args);
  newnode.location = from.location;
  return newnode;
}

export function _copyDistinctExpr(from: OpExpr): OpExpr {
  const newnode: OpExpr = makeNode(OpExpr, T_DistinctExpr);
  newnode.opno = from.opno;
  newnode.opfuncid = from.opfuncid;
  newnode.opresulttype = from.opresulttype;
  newnode.opretset = from.opretset;
  newnode.opcollid = from.opcollid;
  newnode.inputcollid = from.inputcollid;
  newnode.args = copyObjectImpl(from.args);
  newnode.location = from.location;
  return newnode;
}

export function _copyNullIfExpr(from: OpExpr): OpExpr {
  const newnode: OpExpr = makeNode(OpExpr, T_NullIfExpr);
  newnode.opno = from.opno;
  newnode.opfuncid = from.opfuncid;
  newnode.opresulttype = from.opresulttype;
  newnode.opretset = from.opretset;
  newnode.opcollid = from.opcollid;
  newnode.inputcollid = from.inputcollid;
  newnode.args = copyObjectImpl(from.args);
  newnode.location = from.location;
  return newnode;
}

export function _copyScalarArrayOpExpr(from: ScalarArrayOpExpr): ScalarArrayOpExpr {
  const newnode: ScalarArrayOpExpr = makeNode(ScalarArrayOpExpr, T_ScalarArrayOpExpr);
  newnode.opno = from.opno;
  newnode.opfuncid = from.opfuncid;
  newnode.hashfuncid = from.hashfuncid;
  newnode.negfuncid = from.negfuncid;
  newnode.useOr = from.useOr;
  newnode.inputcollid = from.inputcollid;
  newnode.args = copyObjectImpl(from.args);
  newnode.location = from.location;
  return newnode;
}

export function _copyBoolExpr(from: BoolExpr): BoolExpr {
  const newnode: BoolExpr = makeNode(BoolExpr, T_BoolExpr);
  newnode.boolop = from.boolop;
  newnode.args = copyObjectImpl(from.args);
  newnode.location = from.location;
  return newnode;
}

export function _copySubLink(from: SubLink): SubLink {
  const newnode: SubLink = makeNode(SubLink, T_SubLink);
  newnode.subLinkType = from.subLinkType;
  newnode.subLinkId = from.subLinkId;
  newnode.testexpr = copyObjectImpl(from.testexpr);
  newnode.operName = copyObjectImpl(from.operName);
  newnode.subselect = copyObjectImpl(from.subselect);
  newnode.location = from.location;
  return newnode;
}

export function _copySubPlan(from: SubPlan): SubPlan {
  const newnode: SubPlan = makeNode(SubPlan, T_SubPlan);
  newnode.subLinkType = from.subLinkType;
  newnode.testexpr = copyObjectImpl(from.testexpr);
  newnode.paramIds = copyObjectImpl(from.paramIds);
  newnode.plan_id = from.plan_id;
  newnode.plan_name = from.plan_name ? pstrdup(from.plan_name) : null;
  newnode.firstColType = from.firstColType;
  newnode.firstColTypmod = from.firstColTypmod;
  newnode.firstColCollation = from.firstColCollation;
  newnode.isInitPlan = from.isInitPlan;
  newnode.useHashTable = from.useHashTable;
  newnode.unknownEqFalse = from.unknownEqFalse;
  newnode.parallel_safe = from.parallel_safe;
  newnode.setParam = copyObjectImpl(from.setParam);
  newnode.parParam = copyObjectImpl(from.parParam);
  newnode.args = copyObjectImpl(from.args);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.per_call_cost = from.per_call_cost;
  return newnode;
}

export function _copyAlternativeSubPlan(from: AlternativeSubPlan): AlternativeSubPlan {
  const newnode: AlternativeSubPlan = makeNode(AlternativeSubPlan, T_AlternativeSubPlan);
  newnode.subplans = copyObjectImpl(from.subplans);
  return newnode;
}

export function _copyFieldSelect(from: FieldSelect): FieldSelect {
  const newnode: FieldSelect = makeNode(FieldSelect, T_FieldSelect);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.fieldnum = from.fieldnum;
  newnode.resulttype = from.resulttype;
  newnode.resulttypmod = from.resulttypmod;
  newnode.resultcollid = from.resultcollid;
  return newnode;
}

export function _copyFieldStore(from: FieldStore): FieldStore {
  const newnode: FieldStore = makeNode(FieldStore, T_FieldStore);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.newvals = copyObjectImpl(from.newvals);
  newnode.fieldnums = copyObjectImpl(from.fieldnums);
  newnode.resulttype = from.resulttype;
  return newnode;
}

export function _copyRelabelType(from: RelabelType): RelabelType {
  const newnode: RelabelType = makeNode(RelabelType, T_RelabelType);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.resulttype = from.resulttype;
  newnode.resulttypmod = from.resulttypmod;
  newnode.resultcollid = from.resultcollid;
  newnode.relabelformat = from.relabelformat;
  newnode.location = from.location;
  return newnode;
}

export function _copyCoerceViaIO(from: CoerceViaIO): CoerceViaIO {
  const newnode: CoerceViaIO = makeNode(CoerceViaIO, T_CoerceViaIO);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.resulttype = from.resulttype;
  newnode.resultcollid = from.resultcollid;
  newnode.coerceformat = from.coerceformat;
  newnode.location = from.location;
  return newnode;
}

export function _copyArrayCoerceExpr(from: ArrayCoerceExpr): ArrayCoerceExpr {
  const newnode: ArrayCoerceExpr = makeNode(ArrayCoerceExpr, T_ArrayCoerceExpr);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.elemexpr = copyObjectImpl(from.elemexpr);
  newnode.resulttype = from.resulttype;
  newnode.resulttypmod = from.resulttypmod;
  newnode.resultcollid = from.resultcollid;
  newnode.coerceformat = from.coerceformat;
  newnode.location = from.location;
  return newnode;
}

export function _copyConvertRowtypeExpr(from: ConvertRowtypeExpr): ConvertRowtypeExpr {
  const newnode: ConvertRowtypeExpr = makeNode(ConvertRowtypeExpr, T_ConvertRowtypeExpr);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.resulttype = from.resulttype;
  newnode.convertformat = from.convertformat;
  newnode.location = from.location;
  return newnode;
}

export function _copyCollateExpr(from: CollateExpr): CollateExpr {
  const newnode: CollateExpr = makeNode(CollateExpr, T_CollateExpr);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.collOid = from.collOid;
  newnode.location = from.location;
  return newnode;
}

export function _copyCaseExpr(from: CaseExpr): CaseExpr {
  const newnode: CaseExpr = makeNode(CaseExpr, T_CaseExpr);
  newnode.casetype = from.casetype;
  newnode.casecollid = from.casecollid;
  newnode.arg = copyObjectImpl(from.arg);
  newnode.args = copyObjectImpl(from.args);
  newnode.defresult = copyObjectImpl(from.defresult);
  newnode.location = from.location;
  return newnode;
}

export function _copyCaseWhen(from: CaseWhen): CaseWhen {
  const newnode: CaseWhen = makeNode(CaseWhen, T_CaseWhen);
  newnode.expr = copyObjectImpl(from.expr);
  newnode.result = copyObjectImpl(from.result);
  newnode.location = from.location;
  return newnode;
}

export function _copyCaseTestExpr(from: CaseTestExpr): CaseTestExpr {
  const newnode: CaseTestExpr = makeNode(CaseTestExpr, T_CaseTestExpr);
  newnode.typeId = from.typeId;
  newnode.typeMod = from.typeMod;
  newnode.collation = from.collation;
  return newnode;
}

export function _copyArrayExpr(from: ArrayExpr): ArrayExpr {
  const newnode: ArrayExpr = makeNode(ArrayExpr, T_ArrayExpr);
  newnode.array_typeid = from.array_typeid;
  newnode.array_collid = from.array_collid;
  newnode.element_typeid = from.element_typeid;
  newnode.elements = copyObjectImpl(from.elements);
  newnode.multidims = from.multidims;
  newnode.list_start = from.list_start;
  newnode.list_end = from.list_end;
  newnode.location = from.location;
  return newnode;
}

export function _copyRowExpr(from: RowExpr): RowExpr {
  const newnode: RowExpr = makeNode(RowExpr, T_RowExpr);
  newnode.args = copyObjectImpl(from.args);
  newnode.row_typeid = from.row_typeid;
  newnode.row_format = from.row_format;
  newnode.colnames = copyObjectImpl(from.colnames);
  newnode.location = from.location;
  return newnode;
}

export function _copyRowCompareExpr(from: RowCompareExpr): RowCompareExpr {
  const newnode: RowCompareExpr = makeNode(RowCompareExpr, T_RowCompareExpr);
  newnode.cmptype = from.cmptype;
  newnode.opnos = copyObjectImpl(from.opnos);
  newnode.opfamilies = copyObjectImpl(from.opfamilies);
  newnode.inputcollids = copyObjectImpl(from.inputcollids);
  newnode.largs = copyObjectImpl(from.largs);
  newnode.rargs = copyObjectImpl(from.rargs);
  return newnode;
}

export function _copyCoalesceExpr(from: CoalesceExpr): CoalesceExpr {
  const newnode: CoalesceExpr = makeNode(CoalesceExpr, T_CoalesceExpr);
  newnode.coalescetype = from.coalescetype;
  newnode.coalescecollid = from.coalescecollid;
  newnode.args = copyObjectImpl(from.args);
  newnode.location = from.location;
  return newnode;
}

export function _copyMinMaxExpr(from: MinMaxExpr): MinMaxExpr {
  const newnode: MinMaxExpr = makeNode(MinMaxExpr, T_MinMaxExpr);
  newnode.minmaxtype = from.minmaxtype;
  newnode.minmaxcollid = from.minmaxcollid;
  newnode.inputcollid = from.inputcollid;
  newnode.op = from.op;
  newnode.args = copyObjectImpl(from.args);
  newnode.location = from.location;
  return newnode;
}

export function _copySQLValueFunction(from: SQLValueFunction): SQLValueFunction {
  const newnode: SQLValueFunction = makeNode(SQLValueFunction, T_SQLValueFunction);
  newnode.op = from.op;
  newnode.type_ = from.type_;
  newnode.typmod = from.typmod;
  newnode.location = from.location;
  return newnode;
}

export function _copyXmlExpr(from: XmlExpr): XmlExpr {
  const newnode: XmlExpr = makeNode(XmlExpr, T_XmlExpr);
  newnode.op = from.op;
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.named_args = copyObjectImpl(from.named_args);
  newnode.arg_names = copyObjectImpl(from.arg_names);
  newnode.args = copyObjectImpl(from.args);
  newnode.xmloption = from.xmloption;
  newnode.indent = from.indent;
  newnode.type_ = from.type_;
  newnode.typmod = from.typmod;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonFormat(from: JsonFormat): JsonFormat {
  const newnode: JsonFormat = makeNode(JsonFormat, T_JsonFormat);
  newnode.format_type = from.format_type;
  newnode.encoding = from.encoding;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonReturning(from: JsonReturning): JsonReturning {
  const newnode: JsonReturning = makeNode(JsonReturning, T_JsonReturning);
  newnode.format = copyObjectImpl(from.format);
  newnode.typid = from.typid;
  newnode.typmod = from.typmod;
  return newnode;
}

export function _copyJsonValueExpr(from: JsonValueExpr): JsonValueExpr {
  const newnode: JsonValueExpr = makeNode(JsonValueExpr, T_JsonValueExpr);
  newnode.raw_expr = copyObjectImpl(from.raw_expr);
  newnode.formatted_expr = copyObjectImpl(from.formatted_expr);
  newnode.format = copyObjectImpl(from.format);
  return newnode;
}

export function _copyJsonConstructorExpr(from: JsonConstructorExpr): JsonConstructorExpr {
  const newnode: JsonConstructorExpr = makeNode(JsonConstructorExpr, T_JsonConstructorExpr);
  newnode.type_ = from.type_;
  newnode.args = copyObjectImpl(from.args);
  newnode.func = copyObjectImpl(from.func);
  newnode.coercion = copyObjectImpl(from.coercion);
  newnode.returning = copyObjectImpl(from.returning);
  newnode.orig_query = copyObjectImpl(from.orig_query);
  newnode.format = copyObjectImpl(from.format);
  newnode.absent_on_null = from.absent_on_null;
  newnode.unique = from.unique;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonIsPredicate(from: JsonIsPredicate): JsonIsPredicate {
  const newnode: JsonIsPredicate = makeNode(JsonIsPredicate, T_JsonIsPredicate);
  newnode.expr = copyObjectImpl(from.expr);
  newnode.format = copyObjectImpl(from.format);
  newnode.item_type = from.item_type;
  newnode.unique_keys = from.unique_keys;
  newnode.exprBaseType = from.exprBaseType;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonBehavior(from: JsonBehavior): JsonBehavior {
  const newnode: JsonBehavior = makeNode(JsonBehavior, T_JsonBehavior);
  newnode.btype = from.btype;
  newnode.expr = copyObjectImpl(from.expr);
  newnode.coerce = from.coerce;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonExpr(from: JsonExpr): JsonExpr {
  const newnode: JsonExpr = makeNode(JsonExpr, T_JsonExpr);
  newnode.op = from.op;
  newnode.column_name = from.column_name ? pstrdup(from.column_name) : null;
  newnode.formatted_expr = copyObjectImpl(from.formatted_expr);
  newnode.format = copyObjectImpl(from.format);
  newnode.path_spec = copyObjectImpl(from.path_spec);
  newnode.returning = copyObjectImpl(from.returning);
  newnode.passing_names = copyObjectImpl(from.passing_names);
  newnode.passing_values = copyObjectImpl(from.passing_values);
  newnode.on_empty = copyObjectImpl(from.on_empty);
  newnode.on_error = copyObjectImpl(from.on_error);
  newnode.use_io_coercion = from.use_io_coercion;
  newnode.use_json_coercion = from.use_json_coercion;
  newnode.wrapper = from.wrapper;
  newnode.omit_quotes = from.omit_quotes;
  newnode.collation = from.collation;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonTablePath(from: JsonTablePath): JsonTablePath {
  const newnode: JsonTablePath = makeNode(JsonTablePath, T_JsonTablePath);
  newnode.value = copyObjectImpl(from.value);
  newnode.name = from.name ? pstrdup(from.name) : null;
  return newnode;
}

export function _copyJsonTablePathScan(from: JsonTablePathScan): JsonTablePathScan {
  const newnode: JsonTablePathScan = makeNode(JsonTablePathScan, T_JsonTablePathScan);
  newnode.path = copyObjectImpl(from.path);
  newnode.errorOnError = from.errorOnError;
  newnode.child = copyObjectImpl(from.child);
  newnode.colMin = from.colMin;
  newnode.colMax = from.colMax;
  return newnode;
}

export function _copyJsonTableSiblingJoin(from: JsonTableSiblingJoin): JsonTableSiblingJoin {
  const newnode: JsonTableSiblingJoin = makeNode(JsonTableSiblingJoin, T_JsonTableSiblingJoin);
  newnode.lplan = copyObjectImpl(from.lplan);
  newnode.rplan = copyObjectImpl(from.rplan);
  return newnode;
}

export function _copyNullTest(from: NullTest): NullTest {
  const newnode: NullTest = makeNode(NullTest, T_NullTest);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.nulltesttype = from.nulltesttype;
  newnode.argisrow = from.argisrow;
  newnode.location = from.location;
  return newnode;
}

export function _copyBooleanTest(from: BooleanTest): BooleanTest {
  const newnode: BooleanTest = makeNode(BooleanTest, T_BooleanTest);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.booltesttype = from.booltesttype;
  newnode.location = from.location;
  return newnode;
}

export function _copyMergeAction(from: MergeAction): MergeAction {
  const newnode: MergeAction = makeNode(MergeAction, T_MergeAction);
  newnode.matchKind = from.matchKind;
  newnode.commandType = from.commandType;
  newnode.override = from.override;
  newnode.qual = copyObjectImpl(from.qual);
  newnode.targetList = copyObjectImpl(from.targetList);
  newnode.updateColnos = copyObjectImpl(from.updateColnos);
  return newnode;
}

export function _copyCoerceToDomain(from: CoerceToDomain): CoerceToDomain {
  const newnode: CoerceToDomain = makeNode(CoerceToDomain, T_CoerceToDomain);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.resulttype = from.resulttype;
  newnode.resulttypmod = from.resulttypmod;
  newnode.resultcollid = from.resultcollid;
  newnode.coercionformat = from.coercionformat;
  newnode.location = from.location;
  return newnode;
}

export function _copyCoerceToDomainValue(from: CoerceToDomainValue): CoerceToDomainValue {
  const newnode: CoerceToDomainValue = makeNode(CoerceToDomainValue, T_CoerceToDomainValue);
  newnode.typeId = from.typeId;
  newnode.typeMod = from.typeMod;
  newnode.collation = from.collation;
  newnode.location = from.location;
  return newnode;
}

export function _copySetToDefault(from: SetToDefault): SetToDefault {
  const newnode: SetToDefault = makeNode(SetToDefault, T_SetToDefault);
  newnode.typeId = from.typeId;
  newnode.typeMod = from.typeMod;
  newnode.collation = from.collation;
  newnode.location = from.location;
  return newnode;
}

export function _copyCurrentOfExpr(from: CurrentOfExpr): CurrentOfExpr {
  const newnode: CurrentOfExpr = makeNode(CurrentOfExpr, T_CurrentOfExpr);
  newnode.cvarno = from.cvarno;
  newnode.cursor_name = from.cursor_name ? pstrdup(from.cursor_name) : null;
  newnode.cursor_param = from.cursor_param;
  return newnode;
}

export function _copyNextValueExpr(from: NextValueExpr): NextValueExpr {
  const newnode: NextValueExpr = makeNode(NextValueExpr, T_NextValueExpr);
  newnode.seqid = from.seqid;
  newnode.typeId = from.typeId;
  return newnode;
}

export function _copyInferenceElem(from: InferenceElem): InferenceElem {
  const newnode: InferenceElem = makeNode(InferenceElem, T_InferenceElem);
  newnode.expr = copyObjectImpl(from.expr);
  newnode.infercollid = from.infercollid;
  newnode.inferopclass = from.inferopclass;
  return newnode;
}

export function _copyReturningExpr(from: ReturningExpr): ReturningExpr {
  const newnode: ReturningExpr = makeNode(ReturningExpr, T_ReturningExpr);
  newnode.retlevelsup = from.retlevelsup;
  newnode.retold = from.retold;
  newnode.retexpr = copyObjectImpl(from.retexpr);
  return newnode;
}

export function _copyTargetEntry(from: TargetEntry): TargetEntry {
  const newnode: TargetEntry = makeNode(TargetEntry, T_TargetEntry);
  newnode.expr = copyObjectImpl(from.expr);
  newnode.resno = from.resno;
  newnode.resname = from.resname ? pstrdup(from.resname) : null;
  newnode.ressortgroupref = from.ressortgroupref;
  newnode.resorigtbl = from.resorigtbl;
  newnode.resorigcol = from.resorigcol;
  newnode.resjunk = from.resjunk;
  return newnode;
}

export function _copyRangeTblRef(from: RangeTblRef): RangeTblRef {
  const newnode: RangeTblRef = makeNode(RangeTblRef, T_RangeTblRef);
  newnode.rtindex = from.rtindex;
  return newnode;
}

export function _copyJoinExpr(from: JoinExpr): JoinExpr {
  const newnode: JoinExpr = makeNode(JoinExpr, T_JoinExpr);
  newnode.jointype = from.jointype;
  newnode.isNatural = from.isNatural;
  newnode.larg = copyObjectImpl(from.larg);
  newnode.rarg = copyObjectImpl(from.rarg);
  newnode.usingClause = copyObjectImpl(from.usingClause);
  newnode.join_using_alias = copyObjectImpl(from.join_using_alias);
  newnode.quals = copyObjectImpl(from.quals);
  newnode.alias = copyObjectImpl(from.alias);
  newnode.rtindex = from.rtindex;
  return newnode;
}

export function _copyFromExpr(from: FromExpr): FromExpr {
  const newnode: FromExpr = makeNode(FromExpr, T_FromExpr);
  newnode.fromlist = copyObjectImpl(from.fromlist);
  newnode.quals = copyObjectImpl(from.quals);
  return newnode;
}

export function _copyOnConflictExpr(from: OnConflictExpr): OnConflictExpr {
  const newnode: OnConflictExpr = makeNode(OnConflictExpr, T_OnConflictExpr);
  newnode.action = from.action;
  newnode.arbiterElems = copyObjectImpl(from.arbiterElems);
  newnode.arbiterWhere = copyObjectImpl(from.arbiterWhere);
  newnode.constraint = from.constraint;
  newnode.lockStrength = from.lockStrength;
  newnode.onConflictSet = copyObjectImpl(from.onConflictSet);
  newnode.onConflictWhere = copyObjectImpl(from.onConflictWhere);
  newnode.exclRelIndex = from.exclRelIndex;
  newnode.exclRelTlist = copyObjectImpl(from.exclRelTlist);
  return newnode;
}

export function _copyQuery(from: Query): Query {
  const newnode: Query = makeNode(Query, T_Query);
  newnode.commandType = from.commandType;
  newnode.querySource = from.querySource;
  newnode.queryId = from.queryId;
  newnode.canSetTag = from.canSetTag;
  newnode.utilityStmt = copyObjectImpl(from.utilityStmt);
  newnode.resultRelation = from.resultRelation;
  newnode.hasAggs = from.hasAggs;
  newnode.hasWindowFuncs = from.hasWindowFuncs;
  newnode.hasTargetSRFs = from.hasTargetSRFs;
  newnode.hasSubLinks = from.hasSubLinks;
  newnode.hasDistinctOn = from.hasDistinctOn;
  newnode.hasRecursive = from.hasRecursive;
  newnode.hasModifyingCTE = from.hasModifyingCTE;
  newnode.hasForUpdate = from.hasForUpdate;
  newnode.hasRowSecurity = from.hasRowSecurity;
  newnode.hasGroupRTE = from.hasGroupRTE;
  newnode.isReturn = from.isReturn;
  newnode.cteList = copyObjectImpl(from.cteList);
  newnode.rtable = copyObjectImpl(from.rtable);
  newnode.rteperminfos = copyObjectImpl(from.rteperminfos);
  newnode.jointree = copyObjectImpl(from.jointree);
  newnode.mergeActionList = copyObjectImpl(from.mergeActionList);
  newnode.mergeTargetRelation = from.mergeTargetRelation;
  newnode.mergeJoinCondition = copyObjectImpl(from.mergeJoinCondition);
  newnode.targetList = copyObjectImpl(from.targetList);
  newnode.override = from.override;
  newnode.onConflict = copyObjectImpl(from.onConflict);
  newnode.returningOldAlias = from.returningOldAlias ? pstrdup(from.returningOldAlias) : null;
  newnode.returningNewAlias = from.returningNewAlias ? pstrdup(from.returningNewAlias) : null;
  newnode.returningList = copyObjectImpl(from.returningList);
  newnode.groupClause = copyObjectImpl(from.groupClause);
  newnode.groupDistinct = from.groupDistinct;
  newnode.groupingSets = copyObjectImpl(from.groupingSets);
  newnode.havingQual = copyObjectImpl(from.havingQual);
  newnode.windowClause = copyObjectImpl(from.windowClause);
  newnode.distinctClause = copyObjectImpl(from.distinctClause);
  newnode.sortClause = copyObjectImpl(from.sortClause);
  newnode.limitOffset = copyObjectImpl(from.limitOffset);
  newnode.limitCount = copyObjectImpl(from.limitCount);
  newnode.limitOption = from.limitOption;
  newnode.rowMarks = copyObjectImpl(from.rowMarks);
  newnode.setOperations = copyObjectImpl(from.setOperations);
  newnode.constraintDeps = copyObjectImpl(from.constraintDeps);
  newnode.withCheckOptions = copyObjectImpl(from.withCheckOptions);
  newnode.stmt_location = from.stmt_location;
  newnode.stmt_len = from.stmt_len;
  return newnode;
}

export function _copyTypeName(from: TypeName): TypeName {
  const newnode: TypeName = makeNode(TypeName, T_TypeName);
  newnode.names = copyObjectImpl(from.names);
  newnode.typeOid = from.typeOid;
  newnode.setof = from.setof;
  newnode.pct_type = from.pct_type;
  newnode.typmods = copyObjectImpl(from.typmods);
  newnode.typemod = from.typemod;
  newnode.arrayBounds = copyObjectImpl(from.arrayBounds);
  newnode.location = from.location;
  return newnode;
}

export function _copyColumnRef(from: ColumnRef): ColumnRef {
  const newnode: ColumnRef = makeNode(ColumnRef, T_ColumnRef);
  newnode.fields = copyObjectImpl(from.fields);
  newnode.location = from.location;
  return newnode;
}

export function _copyParamRef(from: ParamRef): ParamRef {
  const newnode: ParamRef = makeNode(ParamRef, T_ParamRef);
  newnode.number = from.number;
  newnode.location = from.location;
  return newnode;
}

export function _copyA_Expr(from: A_Expr): A_Expr {
  const newnode: A_Expr = makeNode(A_Expr, T_A_Expr);
  newnode.kind = from.kind;
  newnode.name = copyObjectImpl(from.name);
  newnode.lexpr = copyObjectImpl(from.lexpr);
  newnode.rexpr = copyObjectImpl(from.rexpr);
  newnode.rexpr_list_start = from.rexpr_list_start;
  newnode.rexpr_list_end = from.rexpr_list_end;
  newnode.location = from.location;
  return newnode;
}

export function _copyTypeCast(from: TypeCast): TypeCast {
  const newnode: TypeCast = makeNode(TypeCast, T_TypeCast);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.location = from.location;
  return newnode;
}

export function _copyCollateClause(from: CollateClause): CollateClause {
  const newnode: CollateClause = makeNode(CollateClause, T_CollateClause);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.collname = copyObjectImpl(from.collname);
  newnode.location = from.location;
  return newnode;
}

export function _copyRoleSpec(from: RoleSpec): RoleSpec {
  const newnode: RoleSpec = makeNode(RoleSpec, T_RoleSpec);
  newnode.roletype = from.roletype;
  newnode.rolename = from.rolename ? pstrdup(from.rolename) : null;
  newnode.location = from.location;
  return newnode;
}

export function _copyFuncCall(from: FuncCall): FuncCall {
  const newnode: FuncCall = makeNode(FuncCall, T_FuncCall);
  newnode.funcname = copyObjectImpl(from.funcname);
  newnode.args = copyObjectImpl(from.args);
  newnode.agg_order = copyObjectImpl(from.agg_order);
  newnode.agg_filter = copyObjectImpl(from.agg_filter);
  newnode.over = copyObjectImpl(from.over);
  newnode.ignore_nulls = from.ignore_nulls;
  newnode.agg_within_group = from.agg_within_group;
  newnode.agg_star = from.agg_star;
  newnode.agg_distinct = from.agg_distinct;
  newnode.func_variadic = from.func_variadic;
  newnode.funcformat = from.funcformat;
  newnode.location = from.location;
  return newnode;
}

export function _copyA_Star(from: A_Star): A_Star {
  const newnode: A_Star = makeNode(A_Star, T_A_Star);
  return newnode;
}

export function _copyA_Indices(from: A_Indices): A_Indices {
  const newnode: A_Indices = makeNode(A_Indices, T_A_Indices);
  newnode.is_slice = from.is_slice;
  newnode.lidx = copyObjectImpl(from.lidx);
  newnode.uidx = copyObjectImpl(from.uidx);
  return newnode;
}

export function _copyA_Indirection(from: A_Indirection): A_Indirection {
  const newnode: A_Indirection = makeNode(A_Indirection, T_A_Indirection);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.indirection = copyObjectImpl(from.indirection);
  return newnode;
}

export function _copyA_ArrayExpr(from: A_ArrayExpr): A_ArrayExpr {
  const newnode: A_ArrayExpr = makeNode(A_ArrayExpr, T_A_ArrayExpr);
  newnode.elements = copyObjectImpl(from.elements);
  newnode.list_start = from.list_start;
  newnode.list_end = from.list_end;
  newnode.location = from.location;
  return newnode;
}

export function _copyResTarget(from: ResTarget): ResTarget {
  const newnode: ResTarget = makeNode(ResTarget, T_ResTarget);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.indirection = copyObjectImpl(from.indirection);
  newnode.val = copyObjectImpl(from.val);
  newnode.location = from.location;
  return newnode;
}

export function _copyMultiAssignRef(from: MultiAssignRef): MultiAssignRef {
  const newnode: MultiAssignRef = makeNode(MultiAssignRef, T_MultiAssignRef);
  newnode.source = copyObjectImpl(from.source);
  newnode.colno = from.colno;
  newnode.ncolumns = from.ncolumns;
  return newnode;
}

export function _copySortBy(from: SortBy): SortBy {
  const newnode: SortBy = makeNode(SortBy, T_SortBy);
  newnode.node = copyObjectImpl(from.node);
  newnode.sortby_dir = from.sortby_dir;
  newnode.sortby_nulls = from.sortby_nulls;
  newnode.useOp = copyObjectImpl(from.useOp);
  newnode.location = from.location;
  return newnode;
}

export function _copyWindowDef(from: WindowDef): WindowDef {
  const newnode: WindowDef = makeNode(WindowDef, T_WindowDef);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.refname = from.refname ? pstrdup(from.refname) : null;
  newnode.partitionClause = copyObjectImpl(from.partitionClause);
  newnode.orderClause = copyObjectImpl(from.orderClause);
  newnode.frameOptions = from.frameOptions;
  newnode.startOffset = copyObjectImpl(from.startOffset);
  newnode.endOffset = copyObjectImpl(from.endOffset);
  newnode.location = from.location;
  return newnode;
}

export function _copyRangeSubselect(from: RangeSubselect): RangeSubselect {
  const newnode: RangeSubselect = makeNode(RangeSubselect, T_RangeSubselect);
  newnode.lateral = from.lateral;
  newnode.subquery = copyObjectImpl(from.subquery);
  newnode.alias = copyObjectImpl(from.alias);
  return newnode;
}

export function _copyRangeFunction(from: RangeFunction): RangeFunction {
  const newnode: RangeFunction = makeNode(RangeFunction, T_RangeFunction);
  newnode.lateral = from.lateral;
  newnode.ordinality = from.ordinality;
  newnode.is_rowsfrom = from.is_rowsfrom;
  newnode.functions = copyObjectImpl(from.functions);
  newnode.alias = copyObjectImpl(from.alias);
  newnode.coldeflist = copyObjectImpl(from.coldeflist);
  return newnode;
}

export function _copyRangeTableFunc(from: RangeTableFunc): RangeTableFunc {
  const newnode: RangeTableFunc = makeNode(RangeTableFunc, T_RangeTableFunc);
  newnode.lateral = from.lateral;
  newnode.docexpr = copyObjectImpl(from.docexpr);
  newnode.rowexpr = copyObjectImpl(from.rowexpr);
  newnode.namespaces = copyObjectImpl(from.namespaces);
  newnode.columns = copyObjectImpl(from.columns);
  newnode.alias = copyObjectImpl(from.alias);
  newnode.location = from.location;
  return newnode;
}

export function _copyRangeTableFuncCol(from: RangeTableFuncCol): RangeTableFuncCol {
  const newnode: RangeTableFuncCol = makeNode(RangeTableFuncCol, T_RangeTableFuncCol);
  newnode.colname = from.colname ? pstrdup(from.colname) : null;
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.for_ordinality = from.for_ordinality;
  newnode.is_not_null = from.is_not_null;
  newnode.colexpr = copyObjectImpl(from.colexpr);
  newnode.coldefexpr = copyObjectImpl(from.coldefexpr);
  newnode.location = from.location;
  return newnode;
}

export function _copyRangeTableSample(from: RangeTableSample): RangeTableSample {
  const newnode: RangeTableSample = makeNode(RangeTableSample, T_RangeTableSample);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.method = copyObjectImpl(from.method);
  newnode.args = copyObjectImpl(from.args);
  newnode.repeatable = copyObjectImpl(from.repeatable);
  newnode.location = from.location;
  return newnode;
}

export function _copyColumnDef(from: ColumnDef): ColumnDef {
  const newnode: ColumnDef = makeNode(ColumnDef, T_ColumnDef);
  newnode.colname = from.colname ? pstrdup(from.colname) : null;
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.compression = from.compression ? pstrdup(from.compression) : null;
  newnode.inhcount = from.inhcount;
  newnode.is_local = from.is_local;
  newnode.is_not_null = from.is_not_null;
  newnode.is_from_type = from.is_from_type;
  newnode.storage = from.storage;
  newnode.storage_name = from.storage_name ? pstrdup(from.storage_name) : null;
  newnode.raw_default = copyObjectImpl(from.raw_default);
  newnode.cooked_default = copyObjectImpl(from.cooked_default);
  newnode.identity = from.identity;
  newnode.identitySequence = copyObjectImpl(from.identitySequence);
  newnode.generated = from.generated;
  newnode.collClause = copyObjectImpl(from.collClause);
  newnode.collOid = from.collOid;
  newnode.constraints = copyObjectImpl(from.constraints);
  newnode.fdwoptions = copyObjectImpl(from.fdwoptions);
  newnode.location = from.location;
  return newnode;
}

export function _copyTableLikeClause(from: TableLikeClause): TableLikeClause {
  const newnode: TableLikeClause = makeNode(TableLikeClause, T_TableLikeClause);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.options = from.options;
  newnode.relationOid = from.relationOid;
  return newnode;
}

export function _copyIndexElem(from: IndexElem): IndexElem {
  const newnode: IndexElem = makeNode(IndexElem, T_IndexElem);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.expr = copyObjectImpl(from.expr);
  newnode.indexcolname = from.indexcolname ? pstrdup(from.indexcolname) : null;
  newnode.collation = copyObjectImpl(from.collation);
  newnode.opclass = copyObjectImpl(from.opclass);
  newnode.opclassopts = copyObjectImpl(from.opclassopts);
  newnode.ordering = from.ordering;
  newnode.nulls_ordering = from.nulls_ordering;
  newnode.location = from.location;
  return newnode;
}

export function _copyDefElem(from: DefElem): DefElem {
  const newnode: DefElem = makeNode(DefElem, T_DefElem);
  newnode.defnamespace = from.defnamespace ? pstrdup(from.defnamespace) : null;
  newnode.defname = from.defname ? pstrdup(from.defname) : null;
  newnode.arg = copyObjectImpl(from.arg);
  newnode.defaction = from.defaction;
  newnode.location = from.location;
  return newnode;
}

export function _copyLockingClause(from: LockingClause): LockingClause {
  const newnode: LockingClause = makeNode(LockingClause, T_LockingClause);
  newnode.lockedRels = copyObjectImpl(from.lockedRels);
  newnode.strength = from.strength;
  newnode.waitPolicy = from.waitPolicy;
  return newnode;
}

export function _copyXmlSerialize(from: XmlSerialize): XmlSerialize {
  const newnode: XmlSerialize = makeNode(XmlSerialize, T_XmlSerialize);
  newnode.xmloption = from.xmloption;
  newnode.expr = copyObjectImpl(from.expr);
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.indent = from.indent;
  newnode.location = from.location;
  return newnode;
}

export function _copyPartitionElem(from: PartitionElem): PartitionElem {
  const newnode: PartitionElem = makeNode(PartitionElem, T_PartitionElem);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.expr = copyObjectImpl(from.expr);
  newnode.collation = copyObjectImpl(from.collation);
  newnode.opclass = copyObjectImpl(from.opclass);
  newnode.location = from.location;
  return newnode;
}

export function _copyPartitionSpec(from: PartitionSpec): PartitionSpec {
  const newnode: PartitionSpec = makeNode(PartitionSpec, T_PartitionSpec);
  newnode.strategy = from.strategy;
  newnode.partParams = copyObjectImpl(from.partParams);
  newnode.location = from.location;
  return newnode;
}

export function _copyPartitionBoundSpec(from: PartitionBoundSpec): PartitionBoundSpec {
  const newnode: PartitionBoundSpec = makeNode(PartitionBoundSpec, T_PartitionBoundSpec);
  newnode.strategy = from.strategy;
  newnode.is_default = from.is_default;
  newnode.modulus = from.modulus;
  newnode.remainder = from.remainder;
  newnode.listdatums = copyObjectImpl(from.listdatums);
  newnode.lowerdatums = copyObjectImpl(from.lowerdatums);
  newnode.upperdatums = copyObjectImpl(from.upperdatums);
  newnode.location = from.location;
  return newnode;
}

export function _copyPartitionRangeDatum(from: PartitionRangeDatum): PartitionRangeDatum {
  const newnode: PartitionRangeDatum = makeNode(PartitionRangeDatum, T_PartitionRangeDatum);
  newnode.kind = from.kind;
  newnode.value = copyObjectImpl(from.value);
  newnode.location = from.location;
  return newnode;
}

export function _copyPartitionCmd(from: PartitionCmd): PartitionCmd {
  const newnode: PartitionCmd = makeNode(PartitionCmd, T_PartitionCmd);
  newnode.name = copyObjectImpl(from.name);
  newnode.bound = copyObjectImpl(from.bound);
  newnode.concurrent = from.concurrent;
  return newnode;
}

export function _copyRangeTblEntry(from: RangeTblEntry): RangeTblEntry {
  const newnode: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  newnode.alias = copyObjectImpl(from.alias);
  newnode.eref = copyObjectImpl(from.eref);
  newnode.rtekind = from.rtekind;
  newnode.relid = from.relid;
  newnode.inh = from.inh;
  newnode.relkind = from.relkind;
  newnode.rellockmode = from.rellockmode;
  newnode.perminfoindex = from.perminfoindex;
  newnode.tablesample = copyObjectImpl(from.tablesample);
  newnode.subquery = copyObjectImpl(from.subquery);
  newnode.security_barrier = from.security_barrier;
  newnode.jointype = from.jointype;
  newnode.joinmergedcols = from.joinmergedcols;
  newnode.joinaliasvars = copyObjectImpl(from.joinaliasvars);
  newnode.joinleftcols = copyObjectImpl(from.joinleftcols);
  newnode.joinrightcols = copyObjectImpl(from.joinrightcols);
  newnode.join_using_alias = copyObjectImpl(from.join_using_alias);
  newnode.functions = copyObjectImpl(from.functions);
  newnode.funcordinality = from.funcordinality;
  newnode.tablefunc = copyObjectImpl(from.tablefunc);
  newnode.values_lists = copyObjectImpl(from.values_lists);
  newnode.ctename = from.ctename ? pstrdup(from.ctename) : null;
  newnode.ctelevelsup = from.ctelevelsup;
  newnode.self_reference = from.self_reference;
  newnode.coltypes = copyObjectImpl(from.coltypes);
  newnode.coltypmods = copyObjectImpl(from.coltypmods);
  newnode.colcollations = copyObjectImpl(from.colcollations);
  newnode.enrname = from.enrname ? pstrdup(from.enrname) : null;
  newnode.enrtuples = from.enrtuples;
  newnode.groupexprs = copyObjectImpl(from.groupexprs);
  newnode.lateral = from.lateral;
  newnode.inFromCl = from.inFromCl;
  newnode.securityQuals = copyObjectImpl(from.securityQuals);
  return newnode;
}

export function _copyRTEPermissionInfo(from: RTEPermissionInfo): RTEPermissionInfo {
  const newnode: RTEPermissionInfo = makeNode(RTEPermissionInfo, T_RTEPermissionInfo);
  newnode.relid = from.relid;
  newnode.inh = from.inh;
  newnode.requiredPerms = from.requiredPerms;
  newnode.checkAsUser = from.checkAsUser;
  newnode.selectedCols = bms_copy(from.selectedCols);
  newnode.insertedCols = bms_copy(from.insertedCols);
  newnode.updatedCols = bms_copy(from.updatedCols);
  return newnode;
}

export function _copyRangeTblFunction(from: RangeTblFunction): RangeTblFunction {
  const newnode: RangeTblFunction = makeNode(RangeTblFunction, T_RangeTblFunction);
  newnode.funcexpr = copyObjectImpl(from.funcexpr);
  newnode.funccolcount = from.funccolcount;
  newnode.funccolnames = copyObjectImpl(from.funccolnames);
  newnode.funccoltypes = copyObjectImpl(from.funccoltypes);
  newnode.funccoltypmods = copyObjectImpl(from.funccoltypmods);
  newnode.funccolcollations = copyObjectImpl(from.funccolcollations);
  newnode.funcparams = bms_copy(from.funcparams);
  return newnode;
}

export function _copyTableSampleClause(from: TableSampleClause): TableSampleClause {
  const newnode: TableSampleClause = makeNode(TableSampleClause, T_TableSampleClause);
  newnode.tsmhandler = from.tsmhandler;
  newnode.args = copyObjectImpl(from.args);
  newnode.repeatable = copyObjectImpl(from.repeatable);
  return newnode;
}

export function _copyWithCheckOption(from: WithCheckOption): WithCheckOption {
  const newnode: WithCheckOption = makeNode(WithCheckOption, T_WithCheckOption);
  newnode.kind = from.kind;
  newnode.relname = from.relname ? pstrdup(from.relname) : null;
  newnode.polname = from.polname ? pstrdup(from.polname) : null;
  newnode.qual = copyObjectImpl(from.qual);
  newnode.cascaded = from.cascaded;
  return newnode;
}

export function _copySortGroupClause(from: SortGroupClause): SortGroupClause {
  const newnode: SortGroupClause = makeNode(SortGroupClause, T_SortGroupClause);
  newnode.tleSortGroupRef = from.tleSortGroupRef;
  newnode.eqop = from.eqop;
  newnode.sortop = from.sortop;
  newnode.reverse_sort = from.reverse_sort;
  newnode.nulls_first = from.nulls_first;
  newnode.hashable = from.hashable;
  return newnode;
}

export function _copyGroupingSet(from: GroupingSet): GroupingSet {
  const newnode: GroupingSet = makeNode(GroupingSet, T_GroupingSet);
  newnode.kind = from.kind;
  newnode.content = copyObjectImpl(from.content);
  newnode.location = from.location;
  return newnode;
}

export function _copyWindowClause(from: WindowClause): WindowClause {
  const newnode: WindowClause = makeNode(WindowClause, T_WindowClause);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.refname = from.refname ? pstrdup(from.refname) : null;
  newnode.partitionClause = copyObjectImpl(from.partitionClause);
  newnode.orderClause = copyObjectImpl(from.orderClause);
  newnode.frameOptions = from.frameOptions;
  newnode.startOffset = copyObjectImpl(from.startOffset);
  newnode.endOffset = copyObjectImpl(from.endOffset);
  newnode.startInRangeFunc = from.startInRangeFunc;
  newnode.endInRangeFunc = from.endInRangeFunc;
  newnode.inRangeColl = from.inRangeColl;
  newnode.inRangeAsc = from.inRangeAsc;
  newnode.inRangeNullsFirst = from.inRangeNullsFirst;
  newnode.winref = from.winref;
  newnode.copiedOrder = from.copiedOrder;
  return newnode;
}

export function _copyRowMarkClause(from: RowMarkClause): RowMarkClause {
  const newnode: RowMarkClause = makeNode(RowMarkClause, T_RowMarkClause);
  newnode.rti = from.rti;
  newnode.strength = from.strength;
  newnode.waitPolicy = from.waitPolicy;
  newnode.pushedDown = from.pushedDown;
  return newnode;
}

export function _copyWithClause(from: WithClause): WithClause {
  const newnode: WithClause = makeNode(WithClause, T_WithClause);
  newnode.ctes = copyObjectImpl(from.ctes);
  newnode.recursive = from.recursive;
  newnode.location = from.location;
  return newnode;
}

export function _copyInferClause(from: InferClause): InferClause {
  const newnode: InferClause = makeNode(InferClause, T_InferClause);
  newnode.indexElems = copyObjectImpl(from.indexElems);
  newnode.whereClause = copyObjectImpl(from.whereClause);
  newnode.conname = from.conname ? pstrdup(from.conname) : null;
  newnode.location = from.location;
  return newnode;
}

export function _copyOnConflictClause(from: OnConflictClause): OnConflictClause {
  const newnode: OnConflictClause = makeNode(OnConflictClause, T_OnConflictClause);
  newnode.action = from.action;
  newnode.infer = copyObjectImpl(from.infer);
  newnode.lockStrength = from.lockStrength;
  newnode.targetList = copyObjectImpl(from.targetList);
  newnode.whereClause = copyObjectImpl(from.whereClause);
  newnode.location = from.location;
  return newnode;
}

export function _copyCTESearchClause(from: CTESearchClause): CTESearchClause {
  const newnode: CTESearchClause = makeNode(CTESearchClause, T_CTESearchClause);
  newnode.search_col_list = copyObjectImpl(from.search_col_list);
  newnode.search_breadth_first = from.search_breadth_first;
  newnode.search_seq_column = from.search_seq_column ? pstrdup(from.search_seq_column) : null;
  newnode.location = from.location;
  return newnode;
}

export function _copyCTECycleClause(from: CTECycleClause): CTECycleClause {
  const newnode: CTECycleClause = makeNode(CTECycleClause, T_CTECycleClause);
  newnode.cycle_col_list = copyObjectImpl(from.cycle_col_list);
  newnode.cycle_mark_column = from.cycle_mark_column ? pstrdup(from.cycle_mark_column) : null;
  newnode.cycle_mark_value = copyObjectImpl(from.cycle_mark_value);
  newnode.cycle_mark_default = copyObjectImpl(from.cycle_mark_default);
  newnode.cycle_path_column = from.cycle_path_column ? pstrdup(from.cycle_path_column) : null;
  newnode.location = from.location;
  newnode.cycle_mark_type = from.cycle_mark_type;
  newnode.cycle_mark_typmod = from.cycle_mark_typmod;
  newnode.cycle_mark_collation = from.cycle_mark_collation;
  newnode.cycle_mark_neop = from.cycle_mark_neop;
  return newnode;
}

export function _copyCommonTableExpr(from: CommonTableExpr): CommonTableExpr {
  const newnode: CommonTableExpr = makeNode(CommonTableExpr, T_CommonTableExpr);
  newnode.ctename = from.ctename ? pstrdup(from.ctename) : null;
  newnode.aliascolnames = copyObjectImpl(from.aliascolnames);
  newnode.ctematerialized = from.ctematerialized;
  newnode.ctequery = copyObjectImpl(from.ctequery);
  newnode.search_clause = copyObjectImpl(from.search_clause);
  newnode.cycle_clause = copyObjectImpl(from.cycle_clause);
  newnode.location = from.location;
  newnode.cterecursive = from.cterecursive;
  newnode.cterefcount = from.cterefcount;
  newnode.ctecolnames = copyObjectImpl(from.ctecolnames);
  newnode.ctecoltypes = copyObjectImpl(from.ctecoltypes);
  newnode.ctecoltypmods = copyObjectImpl(from.ctecoltypmods);
  newnode.ctecolcollations = copyObjectImpl(from.ctecolcollations);
  return newnode;
}

export function _copyMergeWhenClause(from: MergeWhenClause): MergeWhenClause {
  const newnode: MergeWhenClause = makeNode(MergeWhenClause, T_MergeWhenClause);
  newnode.matchKind = from.matchKind;
  newnode.commandType = from.commandType;
  newnode.override = from.override;
  newnode.condition = copyObjectImpl(from.condition);
  newnode.targetList = copyObjectImpl(from.targetList);
  newnode.values = copyObjectImpl(from.values);
  return newnode;
}

export function _copyReturningOption(from: ReturningOption): ReturningOption {
  const newnode: ReturningOption = makeNode(ReturningOption, T_ReturningOption);
  newnode.option = from.option;
  newnode.value = from.value ? pstrdup(from.value) : null;
  newnode.location = from.location;
  return newnode;
}

export function _copyReturningClause(from: ReturningClause): ReturningClause {
  const newnode: ReturningClause = makeNode(ReturningClause, T_ReturningClause);
  newnode.options = copyObjectImpl(from.options);
  newnode.exprs = copyObjectImpl(from.exprs);
  return newnode;
}

export function _copyTriggerTransition(from: TriggerTransition): TriggerTransition {
  const newnode: TriggerTransition = makeNode(TriggerTransition, T_TriggerTransition);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.isNew = from.isNew;
  newnode.isTable = from.isTable;
  return newnode;
}

export function _copyJsonOutput(from: JsonOutput): JsonOutput {
  const newnode: JsonOutput = makeNode(JsonOutput, T_JsonOutput);
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.returning = copyObjectImpl(from.returning);
  return newnode;
}

export function _copyJsonArgument(from: JsonArgument): JsonArgument {
  const newnode: JsonArgument = makeNode(JsonArgument, T_JsonArgument);
  newnode.val = copyObjectImpl(from.val);
  newnode.name = from.name ? pstrdup(from.name) : null;
  return newnode;
}

export function _copyJsonFuncExpr(from: JsonFuncExpr): JsonFuncExpr {
  const newnode: JsonFuncExpr = makeNode(JsonFuncExpr, T_JsonFuncExpr);
  newnode.op = from.op;
  newnode.column_name = from.column_name ? pstrdup(from.column_name) : null;
  newnode.context_item = copyObjectImpl(from.context_item);
  newnode.pathspec = copyObjectImpl(from.pathspec);
  newnode.passing = copyObjectImpl(from.passing);
  newnode.output = copyObjectImpl(from.output);
  newnode.on_empty = copyObjectImpl(from.on_empty);
  newnode.on_error = copyObjectImpl(from.on_error);
  newnode.wrapper = from.wrapper;
  newnode.quotes = from.quotes;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonTablePathSpec(from: JsonTablePathSpec): JsonTablePathSpec {
  const newnode: JsonTablePathSpec = makeNode(JsonTablePathSpec, T_JsonTablePathSpec);
  newnode.string = copyObjectImpl(from.string);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.name_location = from.name_location;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonTable(from: JsonTable): JsonTable {
  const newnode: JsonTable = makeNode(JsonTable, T_JsonTable);
  newnode.context_item = copyObjectImpl(from.context_item);
  newnode.pathspec = copyObjectImpl(from.pathspec);
  newnode.passing = copyObjectImpl(from.passing);
  newnode.columns = copyObjectImpl(from.columns);
  newnode.on_error = copyObjectImpl(from.on_error);
  newnode.alias = copyObjectImpl(from.alias);
  newnode.lateral = from.lateral;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonTableColumn(from: JsonTableColumn): JsonTableColumn {
  const newnode: JsonTableColumn = makeNode(JsonTableColumn, T_JsonTableColumn);
  newnode.coltype = from.coltype;
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.pathspec = copyObjectImpl(from.pathspec);
  newnode.format = copyObjectImpl(from.format);
  newnode.wrapper = from.wrapper;
  newnode.quotes = from.quotes;
  newnode.columns = copyObjectImpl(from.columns);
  newnode.on_empty = copyObjectImpl(from.on_empty);
  newnode.on_error = copyObjectImpl(from.on_error);
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonKeyValue(from: JsonKeyValue): JsonKeyValue {
  const newnode: JsonKeyValue = makeNode(JsonKeyValue, T_JsonKeyValue);
  newnode.key = copyObjectImpl(from.key);
  newnode.value = copyObjectImpl(from.value);
  return newnode;
}

export function _copyJsonParseExpr(from: JsonParseExpr): JsonParseExpr {
  const newnode: JsonParseExpr = makeNode(JsonParseExpr, T_JsonParseExpr);
  newnode.expr = copyObjectImpl(from.expr);
  newnode.output = copyObjectImpl(from.output);
  newnode.unique_keys = from.unique_keys;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonScalarExpr(from: JsonScalarExpr): JsonScalarExpr {
  const newnode: JsonScalarExpr = makeNode(JsonScalarExpr, T_JsonScalarExpr);
  newnode.expr = copyObjectImpl(from.expr);
  newnode.output = copyObjectImpl(from.output);
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonSerializeExpr(from: JsonSerializeExpr): JsonSerializeExpr {
  const newnode: JsonSerializeExpr = makeNode(JsonSerializeExpr, T_JsonSerializeExpr);
  newnode.expr = copyObjectImpl(from.expr);
  newnode.output = copyObjectImpl(from.output);
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonObjectConstructor(from: JsonObjectConstructor): JsonObjectConstructor {
  const newnode: JsonObjectConstructor = makeNode(JsonObjectConstructor, T_JsonObjectConstructor);
  newnode.exprs = copyObjectImpl(from.exprs);
  newnode.output = copyObjectImpl(from.output);
  newnode.absent_on_null = from.absent_on_null;
  newnode.unique = from.unique;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonArrayConstructor(from: JsonArrayConstructor): JsonArrayConstructor {
  const newnode: JsonArrayConstructor = makeNode(JsonArrayConstructor, T_JsonArrayConstructor);
  newnode.exprs = copyObjectImpl(from.exprs);
  newnode.output = copyObjectImpl(from.output);
  newnode.absent_on_null = from.absent_on_null;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonArrayQueryConstructor(from: JsonArrayQueryConstructor): JsonArrayQueryConstructor {
  const newnode: JsonArrayQueryConstructor = makeNode(JsonArrayQueryConstructor, T_JsonArrayQueryConstructor);
  newnode.query = copyObjectImpl(from.query);
  newnode.output = copyObjectImpl(from.output);
  newnode.format = copyObjectImpl(from.format);
  newnode.absent_on_null = from.absent_on_null;
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonAggConstructor(from: JsonAggConstructor): JsonAggConstructor {
  const newnode: JsonAggConstructor = makeNode(JsonAggConstructor, T_JsonAggConstructor);
  newnode.output = copyObjectImpl(from.output);
  newnode.agg_filter = copyObjectImpl(from.agg_filter);
  newnode.agg_order = copyObjectImpl(from.agg_order);
  newnode.over = copyObjectImpl(from.over);
  newnode.location = from.location;
  return newnode;
}

export function _copyJsonObjectAgg(from: JsonObjectAgg): JsonObjectAgg {
  const newnode: JsonObjectAgg = makeNode(JsonObjectAgg, T_JsonObjectAgg);
  newnode.constructor_ = copyObjectImpl(from.constructor_);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.absent_on_null = from.absent_on_null;
  newnode.unique = from.unique;
  return newnode;
}

export function _copyJsonArrayAgg(from: JsonArrayAgg): JsonArrayAgg {
  const newnode: JsonArrayAgg = makeNode(JsonArrayAgg, T_JsonArrayAgg);
  newnode.constructor_ = copyObjectImpl(from.constructor_);
  newnode.arg = copyObjectImpl(from.arg);
  newnode.absent_on_null = from.absent_on_null;
  return newnode;
}

export function _copyRawStmt(from: RawStmt): RawStmt {
  const newnode: RawStmt = makeNode(RawStmt, T_RawStmt);
  newnode.stmt = copyObjectImpl(from.stmt);
  newnode.stmt_location = from.stmt_location;
  newnode.stmt_len = from.stmt_len;
  return newnode;
}

export function _copyInsertStmt(from: InsertStmt): InsertStmt {
  const newnode: InsertStmt = makeNode(InsertStmt, T_InsertStmt);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.cols = copyObjectImpl(from.cols);
  newnode.selectStmt = copyObjectImpl(from.selectStmt);
  newnode.onConflictClause = copyObjectImpl(from.onConflictClause);
  newnode.returningClause = copyObjectImpl(from.returningClause);
  newnode.withClause = copyObjectImpl(from.withClause);
  newnode.override = from.override;
  return newnode;
}

export function _copyDeleteStmt(from: DeleteStmt): DeleteStmt {
  const newnode: DeleteStmt = makeNode(DeleteStmt, T_DeleteStmt);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.usingClause = copyObjectImpl(from.usingClause);
  newnode.whereClause = copyObjectImpl(from.whereClause);
  newnode.returningClause = copyObjectImpl(from.returningClause);
  newnode.withClause = copyObjectImpl(from.withClause);
  return newnode;
}

export function _copyUpdateStmt(from: UpdateStmt): UpdateStmt {
  const newnode: UpdateStmt = makeNode(UpdateStmt, T_UpdateStmt);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.targetList = copyObjectImpl(from.targetList);
  newnode.whereClause = copyObjectImpl(from.whereClause);
  newnode.fromClause = copyObjectImpl(from.fromClause);
  newnode.returningClause = copyObjectImpl(from.returningClause);
  newnode.withClause = copyObjectImpl(from.withClause);
  return newnode;
}

export function _copyMergeStmt(from: MergeStmt): MergeStmt {
  const newnode: MergeStmt = makeNode(MergeStmt, T_MergeStmt);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.sourceRelation = copyObjectImpl(from.sourceRelation);
  newnode.joinCondition = copyObjectImpl(from.joinCondition);
  newnode.mergeWhenClauses = copyObjectImpl(from.mergeWhenClauses);
  newnode.returningClause = copyObjectImpl(from.returningClause);
  newnode.withClause = copyObjectImpl(from.withClause);
  return newnode;
}

export function _copySelectStmt(from: SelectStmt): SelectStmt {
  const newnode: SelectStmt = makeNode(SelectStmt, T_SelectStmt);
  newnode.distinctClause = copyObjectImpl(from.distinctClause);
  newnode.intoClause = copyObjectImpl(from.intoClause);
  newnode.targetList = copyObjectImpl(from.targetList);
  newnode.fromClause = copyObjectImpl(from.fromClause);
  newnode.whereClause = copyObjectImpl(from.whereClause);
  newnode.groupClause = copyObjectImpl(from.groupClause);
  newnode.groupDistinct = from.groupDistinct;
  newnode.havingClause = copyObjectImpl(from.havingClause);
  newnode.windowClause = copyObjectImpl(from.windowClause);
  newnode.valuesLists = copyObjectImpl(from.valuesLists);
  newnode.sortClause = copyObjectImpl(from.sortClause);
  newnode.limitOffset = copyObjectImpl(from.limitOffset);
  newnode.limitCount = copyObjectImpl(from.limitCount);
  newnode.limitOption = from.limitOption;
  newnode.lockingClause = copyObjectImpl(from.lockingClause);
  newnode.withClause = copyObjectImpl(from.withClause);
  newnode.op = from.op;
  newnode.all = from.all;
  newnode.larg = copyObjectImpl(from.larg);
  newnode.rarg = copyObjectImpl(from.rarg);
  return newnode;
}

export function _copySetOperationStmt(from: SetOperationStmt): SetOperationStmt {
  const newnode: SetOperationStmt = makeNode(SetOperationStmt, T_SetOperationStmt);
  newnode.op = from.op;
  newnode.all = from.all;
  newnode.larg = copyObjectImpl(from.larg);
  newnode.rarg = copyObjectImpl(from.rarg);
  newnode.colTypes = copyObjectImpl(from.colTypes);
  newnode.colTypmods = copyObjectImpl(from.colTypmods);
  newnode.colCollations = copyObjectImpl(from.colCollations);
  newnode.groupClauses = copyObjectImpl(from.groupClauses);
  return newnode;
}

export function _copyReturnStmt(from: ReturnStmt): ReturnStmt {
  const newnode: ReturnStmt = makeNode(ReturnStmt, T_ReturnStmt);
  newnode.returnval = copyObjectImpl(from.returnval);
  return newnode;
}

export function _copyPLAssignStmt(from: PLAssignStmt): PLAssignStmt {
  const newnode: PLAssignStmt = makeNode(PLAssignStmt, T_PLAssignStmt);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.indirection = copyObjectImpl(from.indirection);
  newnode.nnames = from.nnames;
  newnode.val = copyObjectImpl(from.val);
  newnode.location = from.location;
  return newnode;
}

export function _copyCreateSchemaStmt(from: CreateSchemaStmt): CreateSchemaStmt {
  const newnode: CreateSchemaStmt = makeNode(CreateSchemaStmt, T_CreateSchemaStmt);
  newnode.schemaname = from.schemaname ? pstrdup(from.schemaname) : null;
  newnode.authrole = copyObjectImpl(from.authrole);
  newnode.schemaElts = copyObjectImpl(from.schemaElts);
  newnode.if_not_exists = from.if_not_exists;
  return newnode;
}

export function _copyAlterTableStmt(from: AlterTableStmt): AlterTableStmt {
  const newnode: AlterTableStmt = makeNode(AlterTableStmt, T_AlterTableStmt);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.cmds = copyObjectImpl(from.cmds);
  newnode.objtype = from.objtype;
  newnode.missing_ok = from.missing_ok;
  return newnode;
}

export function _copyAlterTableCmd(from: AlterTableCmd): AlterTableCmd {
  const newnode: AlterTableCmd = makeNode(AlterTableCmd, T_AlterTableCmd);
  newnode.subtype = from.subtype;
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.num = from.num;
  newnode.newowner = copyObjectImpl(from.newowner);
  newnode.def = copyObjectImpl(from.def);
  newnode.behavior = from.behavior;
  newnode.missing_ok = from.missing_ok;
  newnode.recurse = from.recurse;
  return newnode;
}

export function _copyATAlterConstraint(from: ATAlterConstraint): ATAlterConstraint {
  const newnode: ATAlterConstraint = makeNode(ATAlterConstraint, T_ATAlterConstraint);
  newnode.conname = from.conname ? pstrdup(from.conname) : null;
  newnode.alterEnforceability = from.alterEnforceability;
  newnode.is_enforced = from.is_enforced;
  newnode.alterDeferrability = from.alterDeferrability;
  newnode.deferrable = from.deferrable;
  newnode.initdeferred = from.initdeferred;
  newnode.alterInheritability = from.alterInheritability;
  newnode.noinherit = from.noinherit;
  return newnode;
}

export function _copyReplicaIdentityStmt(from: ReplicaIdentityStmt): ReplicaIdentityStmt {
  const newnode: ReplicaIdentityStmt = makeNode(ReplicaIdentityStmt, T_ReplicaIdentityStmt);
  newnode.identity_type = from.identity_type;
  newnode.name = from.name ? pstrdup(from.name) : null;
  return newnode;
}

export function _copyAlterCollationStmt(from: AlterCollationStmt): AlterCollationStmt {
  const newnode: AlterCollationStmt = makeNode(AlterCollationStmt, T_AlterCollationStmt);
  newnode.collname = copyObjectImpl(from.collname);
  return newnode;
}

export function _copyAlterDomainStmt(from: AlterDomainStmt): AlterDomainStmt {
  const newnode: AlterDomainStmt = makeNode(AlterDomainStmt, T_AlterDomainStmt);
  newnode.subtype = from.subtype;
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.def = copyObjectImpl(from.def);
  newnode.behavior = from.behavior;
  newnode.missing_ok = from.missing_ok;
  return newnode;
}

export function _copyGrantStmt(from: GrantStmt): GrantStmt {
  const newnode: GrantStmt = makeNode(GrantStmt, T_GrantStmt);
  newnode.is_grant = from.is_grant;
  newnode.targtype = from.targtype;
  newnode.objtype = from.objtype;
  newnode.objects = copyObjectImpl(from.objects);
  newnode.privileges = copyObjectImpl(from.privileges);
  newnode.grantees = copyObjectImpl(from.grantees);
  newnode.grant_option = from.grant_option;
  newnode.grantor = copyObjectImpl(from.grantor);
  newnode.behavior = from.behavior;
  return newnode;
}

export function _copyObjectWithArgs(from: ObjectWithArgs): ObjectWithArgs {
  const newnode: ObjectWithArgs = makeNode(ObjectWithArgs, T_ObjectWithArgs);
  newnode.objname = copyObjectImpl(from.objname);
  newnode.objargs = copyObjectImpl(from.objargs);
  newnode.objfuncargs = copyObjectImpl(from.objfuncargs);
  newnode.args_unspecified = from.args_unspecified;
  return newnode;
}

export function _copyAccessPriv(from: AccessPriv): AccessPriv {
  const newnode: AccessPriv = makeNode(AccessPriv, T_AccessPriv);
  newnode.priv_name = from.priv_name ? pstrdup(from.priv_name) : null;
  newnode.cols = copyObjectImpl(from.cols);
  return newnode;
}

export function _copyGrantRoleStmt(from: GrantRoleStmt): GrantRoleStmt {
  const newnode: GrantRoleStmt = makeNode(GrantRoleStmt, T_GrantRoleStmt);
  newnode.granted_roles = copyObjectImpl(from.granted_roles);
  newnode.grantee_roles = copyObjectImpl(from.grantee_roles);
  newnode.is_grant = from.is_grant;
  newnode.opt = copyObjectImpl(from.opt);
  newnode.grantor = copyObjectImpl(from.grantor);
  newnode.behavior = from.behavior;
  return newnode;
}

export function _copyAlterDefaultPrivilegesStmt(from: AlterDefaultPrivilegesStmt): AlterDefaultPrivilegesStmt {
  const newnode: AlterDefaultPrivilegesStmt = makeNode(AlterDefaultPrivilegesStmt, T_AlterDefaultPrivilegesStmt);
  newnode.options = copyObjectImpl(from.options);
  newnode.action = copyObjectImpl(from.action);
  return newnode;
}

export function _copyCopyStmt(from: CopyStmt): CopyStmt {
  const newnode: CopyStmt = makeNode(CopyStmt, T_CopyStmt);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.query = copyObjectImpl(from.query);
  newnode.attlist = copyObjectImpl(from.attlist);
  newnode.is_from = from.is_from;
  newnode.is_program = from.is_program;
  newnode.filename = from.filename ? pstrdup(from.filename) : null;
  newnode.options = copyObjectImpl(from.options);
  newnode.whereClause = copyObjectImpl(from.whereClause);
  return newnode;
}

export function _copyVariableSetStmt(from: VariableSetStmt): VariableSetStmt {
  const newnode: VariableSetStmt = makeNode(VariableSetStmt, T_VariableSetStmt);
  newnode.kind = from.kind;
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.args = copyObjectImpl(from.args);
  newnode.jumble_args = from.jumble_args;
  newnode.is_local = from.is_local;
  newnode.location = from.location;
  return newnode;
}

export function _copyVariableShowStmt(from: VariableShowStmt): VariableShowStmt {
  const newnode: VariableShowStmt = makeNode(VariableShowStmt, T_VariableShowStmt);
  newnode.name = from.name ? pstrdup(from.name) : null;
  return newnode;
}

export function _copyCreateStmt(from: CreateStmt): CreateStmt {
  const newnode: CreateStmt = makeNode(CreateStmt, T_CreateStmt);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.tableElts = copyObjectImpl(from.tableElts);
  newnode.inhRelations = copyObjectImpl(from.inhRelations);
  newnode.partbound = copyObjectImpl(from.partbound);
  newnode.partspec = copyObjectImpl(from.partspec);
  newnode.ofTypename = copyObjectImpl(from.ofTypename);
  newnode.constraints = copyObjectImpl(from.constraints);
  newnode.nnconstraints = copyObjectImpl(from.nnconstraints);
  newnode.options = copyObjectImpl(from.options);
  newnode.oncommit = from.oncommit;
  newnode.tablespacename = from.tablespacename ? pstrdup(from.tablespacename) : null;
  newnode.accessMethod = from.accessMethod ? pstrdup(from.accessMethod) : null;
  newnode.if_not_exists = from.if_not_exists;
  return newnode;
}

export function _copyConstraint(from: Constraint): Constraint {
  const newnode: Constraint = makeNode(Constraint, T_Constraint);
  newnode.contype = from.contype;
  newnode.conname = from.conname ? pstrdup(from.conname) : null;
  newnode.deferrable = from.deferrable;
  newnode.initdeferred = from.initdeferred;
  newnode.is_enforced = from.is_enforced;
  newnode.skip_validation = from.skip_validation;
  newnode.initially_valid = from.initially_valid;
  newnode.is_no_inherit = from.is_no_inherit;
  newnode.raw_expr = copyObjectImpl(from.raw_expr);
  newnode.cooked_expr = from.cooked_expr ? pstrdup(from.cooked_expr) : null;
  newnode.generated_when = from.generated_when;
  newnode.generated_kind = from.generated_kind;
  newnode.nulls_not_distinct = from.nulls_not_distinct;
  newnode.keys = copyObjectImpl(from.keys);
  newnode.without_overlaps = from.without_overlaps;
  newnode.including = copyObjectImpl(from.including);
  newnode.exclusions = copyObjectImpl(from.exclusions);
  newnode.options = copyObjectImpl(from.options);
  newnode.indexname = from.indexname ? pstrdup(from.indexname) : null;
  newnode.indexspace = from.indexspace ? pstrdup(from.indexspace) : null;
  newnode.reset_default_tblspc = from.reset_default_tblspc;
  newnode.access_method = from.access_method ? pstrdup(from.access_method) : null;
  newnode.where_clause = copyObjectImpl(from.where_clause);
  newnode.pktable = copyObjectImpl(from.pktable);
  newnode.fk_attrs = copyObjectImpl(from.fk_attrs);
  newnode.pk_attrs = copyObjectImpl(from.pk_attrs);
  newnode.fk_with_period = from.fk_with_period;
  newnode.pk_with_period = from.pk_with_period;
  newnode.fk_matchtype = from.fk_matchtype;
  newnode.fk_upd_action = from.fk_upd_action;
  newnode.fk_del_action = from.fk_del_action;
  newnode.fk_del_set_cols = copyObjectImpl(from.fk_del_set_cols);
  newnode.old_conpfeqop = copyObjectImpl(from.old_conpfeqop);
  newnode.old_pktable_oid = from.old_pktable_oid;
  newnode.location = from.location;
  return newnode;
}

export function _copyCreateTableSpaceStmt(from: CreateTableSpaceStmt): CreateTableSpaceStmt {
  const newnode: CreateTableSpaceStmt = makeNode(CreateTableSpaceStmt, T_CreateTableSpaceStmt);
  newnode.tablespacename = from.tablespacename ? pstrdup(from.tablespacename) : null;
  newnode.owner = copyObjectImpl(from.owner);
  newnode.location = from.location ? pstrdup(from.location) : null;
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyDropTableSpaceStmt(from: DropTableSpaceStmt): DropTableSpaceStmt {
  const newnode: DropTableSpaceStmt = makeNode(DropTableSpaceStmt, T_DropTableSpaceStmt);
  newnode.tablespacename = from.tablespacename ? pstrdup(from.tablespacename) : null;
  newnode.missing_ok = from.missing_ok;
  return newnode;
}

export function _copyAlterTableSpaceOptionsStmt(from: AlterTableSpaceOptionsStmt): AlterTableSpaceOptionsStmt {
  const newnode: AlterTableSpaceOptionsStmt = makeNode(AlterTableSpaceOptionsStmt, T_AlterTableSpaceOptionsStmt);
  newnode.tablespacename = from.tablespacename ? pstrdup(from.tablespacename) : null;
  newnode.options = copyObjectImpl(from.options);
  newnode.isReset = from.isReset;
  return newnode;
}

export function _copyAlterTableMoveAllStmt(from: AlterTableMoveAllStmt): AlterTableMoveAllStmt {
  const newnode: AlterTableMoveAllStmt = makeNode(AlterTableMoveAllStmt, T_AlterTableMoveAllStmt);
  newnode.orig_tablespacename = from.orig_tablespacename ? pstrdup(from.orig_tablespacename) : null;
  newnode.objtype = from.objtype;
  newnode.roles = copyObjectImpl(from.roles);
  newnode.new_tablespacename = from.new_tablespacename ? pstrdup(from.new_tablespacename) : null;
  newnode.nowait = from.nowait;
  return newnode;
}

export function _copyCreateExtensionStmt(from: CreateExtensionStmt): CreateExtensionStmt {
  const newnode: CreateExtensionStmt = makeNode(CreateExtensionStmt, T_CreateExtensionStmt);
  newnode.extname = from.extname ? pstrdup(from.extname) : null;
  newnode.if_not_exists = from.if_not_exists;
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterExtensionStmt(from: AlterExtensionStmt): AlterExtensionStmt {
  const newnode: AlterExtensionStmt = makeNode(AlterExtensionStmt, T_AlterExtensionStmt);
  newnode.extname = from.extname ? pstrdup(from.extname) : null;
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterExtensionContentsStmt(from: AlterExtensionContentsStmt): AlterExtensionContentsStmt {
  const newnode: AlterExtensionContentsStmt = makeNode(AlterExtensionContentsStmt, T_AlterExtensionContentsStmt);
  newnode.extname = from.extname ? pstrdup(from.extname) : null;
  newnode.action = from.action;
  newnode.objtype = from.objtype;
  newnode.object = copyObjectImpl(from.object);
  return newnode;
}

export function _copyCreateFdwStmt(from: CreateFdwStmt): CreateFdwStmt {
  const newnode: CreateFdwStmt = makeNode(CreateFdwStmt, T_CreateFdwStmt);
  newnode.fdwname = from.fdwname ? pstrdup(from.fdwname) : null;
  newnode.func_options = copyObjectImpl(from.func_options);
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterFdwStmt(from: AlterFdwStmt): AlterFdwStmt {
  const newnode: AlterFdwStmt = makeNode(AlterFdwStmt, T_AlterFdwStmt);
  newnode.fdwname = from.fdwname ? pstrdup(from.fdwname) : null;
  newnode.func_options = copyObjectImpl(from.func_options);
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyCreateForeignServerStmt(from: CreateForeignServerStmt): CreateForeignServerStmt {
  const newnode: CreateForeignServerStmt = makeNode(CreateForeignServerStmt, T_CreateForeignServerStmt);
  newnode.servername = from.servername ? pstrdup(from.servername) : null;
  newnode.servertype = from.servertype ? pstrdup(from.servertype) : null;
  newnode.version = from.version ? pstrdup(from.version) : null;
  newnode.fdwname = from.fdwname ? pstrdup(from.fdwname) : null;
  newnode.if_not_exists = from.if_not_exists;
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterForeignServerStmt(from: AlterForeignServerStmt): AlterForeignServerStmt {
  const newnode: AlterForeignServerStmt = makeNode(AlterForeignServerStmt, T_AlterForeignServerStmt);
  newnode.servername = from.servername ? pstrdup(from.servername) : null;
  newnode.version = from.version ? pstrdup(from.version) : null;
  newnode.options = copyObjectImpl(from.options);
  newnode.has_version = from.has_version;
  return newnode;
}

export function _copyCreateForeignTableStmt(from: CreateForeignTableStmt): CreateForeignTableStmt {
  const newnode: CreateForeignTableStmt = makeNode(CreateForeignTableStmt, T_CreateForeignTableStmt);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.tableElts = copyObjectImpl(from.tableElts);
  newnode.inhRelations = copyObjectImpl(from.inhRelations);
  newnode.partbound = copyObjectImpl(from.partbound);
  newnode.partspec = copyObjectImpl(from.partspec);
  newnode.ofTypename = copyObjectImpl(from.ofTypename);
  newnode.constraints = copyObjectImpl(from.constraints);
  newnode.nnconstraints = copyObjectImpl(from.nnconstraints);
  newnode.options = copyObjectImpl(from.options);
  newnode.oncommit = from.oncommit;
  newnode.tablespacename = from.tablespacename ? pstrdup(from.tablespacename) : null;
  newnode.accessMethod = from.accessMethod ? pstrdup(from.accessMethod) : null;
  newnode.if_not_exists = from.if_not_exists;
  newnode.servername = from.servername ? pstrdup(from.servername) : null;
  newnode.options_ = copyObjectImpl(from.options_);
  return newnode;
}

export function _copyCreateUserMappingStmt(from: CreateUserMappingStmt): CreateUserMappingStmt {
  const newnode: CreateUserMappingStmt = makeNode(CreateUserMappingStmt, T_CreateUserMappingStmt);
  newnode.user = copyObjectImpl(from.user);
  newnode.servername = from.servername ? pstrdup(from.servername) : null;
  newnode.if_not_exists = from.if_not_exists;
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterUserMappingStmt(from: AlterUserMappingStmt): AlterUserMappingStmt {
  const newnode: AlterUserMappingStmt = makeNode(AlterUserMappingStmt, T_AlterUserMappingStmt);
  newnode.user = copyObjectImpl(from.user);
  newnode.servername = from.servername ? pstrdup(from.servername) : null;
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyDropUserMappingStmt(from: DropUserMappingStmt): DropUserMappingStmt {
  const newnode: DropUserMappingStmt = makeNode(DropUserMappingStmt, T_DropUserMappingStmt);
  newnode.user = copyObjectImpl(from.user);
  newnode.servername = from.servername ? pstrdup(from.servername) : null;
  newnode.missing_ok = from.missing_ok;
  return newnode;
}

export function _copyImportForeignSchemaStmt(from: ImportForeignSchemaStmt): ImportForeignSchemaStmt {
  const newnode: ImportForeignSchemaStmt = makeNode(ImportForeignSchemaStmt, T_ImportForeignSchemaStmt);
  newnode.server_name = from.server_name ? pstrdup(from.server_name) : null;
  newnode.remote_schema = from.remote_schema ? pstrdup(from.remote_schema) : null;
  newnode.local_schema = from.local_schema ? pstrdup(from.local_schema) : null;
  newnode.list_type = from.list_type;
  newnode.table_list = copyObjectImpl(from.table_list);
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyCreatePolicyStmt(from: CreatePolicyStmt): CreatePolicyStmt {
  const newnode: CreatePolicyStmt = makeNode(CreatePolicyStmt, T_CreatePolicyStmt);
  newnode.policy_name = from.policy_name ? pstrdup(from.policy_name) : null;
  newnode.table = copyObjectImpl(from.table);
  newnode.cmd_name = from.cmd_name ? pstrdup(from.cmd_name) : null;
  newnode.permissive = from.permissive;
  newnode.roles = copyObjectImpl(from.roles);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.with_check = copyObjectImpl(from.with_check);
  return newnode;
}

export function _copyAlterPolicyStmt(from: AlterPolicyStmt): AlterPolicyStmt {
  const newnode: AlterPolicyStmt = makeNode(AlterPolicyStmt, T_AlterPolicyStmt);
  newnode.policy_name = from.policy_name ? pstrdup(from.policy_name) : null;
  newnode.table = copyObjectImpl(from.table);
  newnode.roles = copyObjectImpl(from.roles);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.with_check = copyObjectImpl(from.with_check);
  return newnode;
}

export function _copyCreateAmStmt(from: CreateAmStmt): CreateAmStmt {
  const newnode: CreateAmStmt = makeNode(CreateAmStmt, T_CreateAmStmt);
  newnode.amname = from.amname ? pstrdup(from.amname) : null;
  newnode.handler_name = copyObjectImpl(from.handler_name);
  newnode.amtype = from.amtype;
  return newnode;
}

export function _copyCreateTrigStmt(from: CreateTrigStmt): CreateTrigStmt {
  const newnode: CreateTrigStmt = makeNode(CreateTrigStmt, T_CreateTrigStmt);
  newnode.replace = from.replace;
  newnode.isconstraint = from.isconstraint;
  newnode.trigname = from.trigname ? pstrdup(from.trigname) : null;
  newnode.relation = copyObjectImpl(from.relation);
  newnode.funcname = copyObjectImpl(from.funcname);
  newnode.args = copyObjectImpl(from.args);
  newnode.row = from.row;
  newnode.timing = from.timing;
  newnode.events = from.events;
  newnode.columns = copyObjectImpl(from.columns);
  newnode.whenClause = copyObjectImpl(from.whenClause);
  newnode.transitionRels = copyObjectImpl(from.transitionRels);
  newnode.deferrable = from.deferrable;
  newnode.initdeferred = from.initdeferred;
  newnode.constrrel = copyObjectImpl(from.constrrel);
  return newnode;
}

export function _copyCreateEventTrigStmt(from: CreateEventTrigStmt): CreateEventTrigStmt {
  const newnode: CreateEventTrigStmt = makeNode(CreateEventTrigStmt, T_CreateEventTrigStmt);
  newnode.trigname = from.trigname ? pstrdup(from.trigname) : null;
  newnode.eventname = from.eventname ? pstrdup(from.eventname) : null;
  newnode.whenclause = copyObjectImpl(from.whenclause);
  newnode.funcname = copyObjectImpl(from.funcname);
  return newnode;
}

export function _copyAlterEventTrigStmt(from: AlterEventTrigStmt): AlterEventTrigStmt {
  const newnode: AlterEventTrigStmt = makeNode(AlterEventTrigStmt, T_AlterEventTrigStmt);
  newnode.trigname = from.trigname ? pstrdup(from.trigname) : null;
  newnode.tgenabled = from.tgenabled;
  return newnode;
}

export function _copyCreatePLangStmt(from: CreatePLangStmt): CreatePLangStmt {
  const newnode: CreatePLangStmt = makeNode(CreatePLangStmt, T_CreatePLangStmt);
  newnode.replace = from.replace;
  newnode.plname = from.plname ? pstrdup(from.plname) : null;
  newnode.plhandler = copyObjectImpl(from.plhandler);
  newnode.plinline = copyObjectImpl(from.plinline);
  newnode.plvalidator = copyObjectImpl(from.plvalidator);
  newnode.pltrusted = from.pltrusted;
  return newnode;
}

export function _copyCreateRoleStmt(from: CreateRoleStmt): CreateRoleStmt {
  const newnode: CreateRoleStmt = makeNode(CreateRoleStmt, T_CreateRoleStmt);
  newnode.stmt_type = from.stmt_type;
  newnode.role = from.role ? pstrdup(from.role) : null;
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterRoleStmt(from: AlterRoleStmt): AlterRoleStmt {
  const newnode: AlterRoleStmt = makeNode(AlterRoleStmt, T_AlterRoleStmt);
  newnode.role = copyObjectImpl(from.role);
  newnode.options = copyObjectImpl(from.options);
  newnode.action = from.action;
  return newnode;
}

export function _copyAlterRoleSetStmt(from: AlterRoleSetStmt): AlterRoleSetStmt {
  const newnode: AlterRoleSetStmt = makeNode(AlterRoleSetStmt, T_AlterRoleSetStmt);
  newnode.role = copyObjectImpl(from.role);
  newnode.database = from.database ? pstrdup(from.database) : null;
  newnode.setstmt = copyObjectImpl(from.setstmt);
  return newnode;
}

export function _copyDropRoleStmt(from: DropRoleStmt): DropRoleStmt {
  const newnode: DropRoleStmt = makeNode(DropRoleStmt, T_DropRoleStmt);
  newnode.roles = copyObjectImpl(from.roles);
  newnode.missing_ok = from.missing_ok;
  return newnode;
}

export function _copyCreateSeqStmt(from: CreateSeqStmt): CreateSeqStmt {
  const newnode: CreateSeqStmt = makeNode(CreateSeqStmt, T_CreateSeqStmt);
  newnode.sequence = copyObjectImpl(from.sequence);
  newnode.options = copyObjectImpl(from.options);
  newnode.ownerId = from.ownerId;
  newnode.for_identity = from.for_identity;
  newnode.if_not_exists = from.if_not_exists;
  return newnode;
}

export function _copyAlterSeqStmt(from: AlterSeqStmt): AlterSeqStmt {
  const newnode: AlterSeqStmt = makeNode(AlterSeqStmt, T_AlterSeqStmt);
  newnode.sequence = copyObjectImpl(from.sequence);
  newnode.options = copyObjectImpl(from.options);
  newnode.for_identity = from.for_identity;
  newnode.missing_ok = from.missing_ok;
  return newnode;
}

export function _copyDefineStmt(from: DefineStmt): DefineStmt {
  const newnode: DefineStmt = makeNode(DefineStmt, T_DefineStmt);
  newnode.kind = from.kind;
  newnode.oldstyle = from.oldstyle;
  newnode.defnames = copyObjectImpl(from.defnames);
  newnode.args = copyObjectImpl(from.args);
  newnode.definition = copyObjectImpl(from.definition);
  newnode.if_not_exists = from.if_not_exists;
  newnode.replace = from.replace;
  return newnode;
}

export function _copyCreateDomainStmt(from: CreateDomainStmt): CreateDomainStmt {
  const newnode: CreateDomainStmt = makeNode(CreateDomainStmt, T_CreateDomainStmt);
  newnode.domainname = copyObjectImpl(from.domainname);
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.collClause = copyObjectImpl(from.collClause);
  newnode.constraints = copyObjectImpl(from.constraints);
  return newnode;
}

export function _copyCreateOpClassStmt(from: CreateOpClassStmt): CreateOpClassStmt {
  const newnode: CreateOpClassStmt = makeNode(CreateOpClassStmt, T_CreateOpClassStmt);
  newnode.opclassname = copyObjectImpl(from.opclassname);
  newnode.opfamilyname = copyObjectImpl(from.opfamilyname);
  newnode.amname = from.amname ? pstrdup(from.amname) : null;
  newnode.datatype = copyObjectImpl(from.datatype);
  newnode.items = copyObjectImpl(from.items);
  newnode.isDefault = from.isDefault;
  return newnode;
}

export function _copyCreateOpClassItem(from: CreateOpClassItem): CreateOpClassItem {
  const newnode: CreateOpClassItem = makeNode(CreateOpClassItem, T_CreateOpClassItem);
  newnode.itemtype = from.itemtype;
  newnode.name = copyObjectImpl(from.name);
  newnode.number = from.number;
  newnode.order_family = copyObjectImpl(from.order_family);
  newnode.class_args = copyObjectImpl(from.class_args);
  newnode.storedtype = copyObjectImpl(from.storedtype);
  return newnode;
}

export function _copyCreateOpFamilyStmt(from: CreateOpFamilyStmt): CreateOpFamilyStmt {
  const newnode: CreateOpFamilyStmt = makeNode(CreateOpFamilyStmt, T_CreateOpFamilyStmt);
  newnode.opfamilyname = copyObjectImpl(from.opfamilyname);
  newnode.amname = from.amname ? pstrdup(from.amname) : null;
  return newnode;
}

export function _copyAlterOpFamilyStmt(from: AlterOpFamilyStmt): AlterOpFamilyStmt {
  const newnode: AlterOpFamilyStmt = makeNode(AlterOpFamilyStmt, T_AlterOpFamilyStmt);
  newnode.opfamilyname = copyObjectImpl(from.opfamilyname);
  newnode.amname = from.amname ? pstrdup(from.amname) : null;
  newnode.isDrop = from.isDrop;
  newnode.items = copyObjectImpl(from.items);
  return newnode;
}

export function _copyDropStmt(from: DropStmt): DropStmt {
  const newnode: DropStmt = makeNode(DropStmt, T_DropStmt);
  newnode.objects = copyObjectImpl(from.objects);
  newnode.removeType = from.removeType;
  newnode.behavior = from.behavior;
  newnode.missing_ok = from.missing_ok;
  newnode.concurrent = from.concurrent;
  return newnode;
}

export function _copyTruncateStmt(from: TruncateStmt): TruncateStmt {
  const newnode: TruncateStmt = makeNode(TruncateStmt, T_TruncateStmt);
  newnode.relations = copyObjectImpl(from.relations);
  newnode.restart_seqs = from.restart_seqs;
  newnode.behavior = from.behavior;
  return newnode;
}

export function _copyCommentStmt(from: CommentStmt): CommentStmt {
  const newnode: CommentStmt = makeNode(CommentStmt, T_CommentStmt);
  newnode.objtype = from.objtype;
  newnode.object = copyObjectImpl(from.object);
  newnode.comment = from.comment ? pstrdup(from.comment) : null;
  return newnode;
}

export function _copySecLabelStmt(from: SecLabelStmt): SecLabelStmt {
  const newnode: SecLabelStmt = makeNode(SecLabelStmt, T_SecLabelStmt);
  newnode.objtype = from.objtype;
  newnode.object = copyObjectImpl(from.object);
  newnode.provider = from.provider ? pstrdup(from.provider) : null;
  newnode.label = from.label ? pstrdup(from.label) : null;
  return newnode;
}

export function _copyDeclareCursorStmt(from: DeclareCursorStmt): DeclareCursorStmt {
  const newnode: DeclareCursorStmt = makeNode(DeclareCursorStmt, T_DeclareCursorStmt);
  newnode.portalname = from.portalname ? pstrdup(from.portalname) : null;
  newnode.options = from.options;
  newnode.query = copyObjectImpl(from.query);
  return newnode;
}

export function _copyClosePortalStmt(from: ClosePortalStmt): ClosePortalStmt {
  const newnode: ClosePortalStmt = makeNode(ClosePortalStmt, T_ClosePortalStmt);
  newnode.portalname = from.portalname ? pstrdup(from.portalname) : null;
  return newnode;
}

export function _copyFetchStmt(from: FetchStmt): FetchStmt {
  const newnode: FetchStmt = makeNode(FetchStmt, T_FetchStmt);
  newnode.direction = from.direction;
  newnode.howMany = from.howMany;
  newnode.portalname = from.portalname ? pstrdup(from.portalname) : null;
  newnode.ismove = from.ismove;
  newnode.direction_keyword = from.direction_keyword;
  newnode.location = from.location;
  return newnode;
}

export function _copyIndexStmt(from: IndexStmt): IndexStmt {
  const newnode: IndexStmt = makeNode(IndexStmt, T_IndexStmt);
  newnode.idxname = from.idxname ? pstrdup(from.idxname) : null;
  newnode.relation = copyObjectImpl(from.relation);
  newnode.accessMethod = from.accessMethod ? pstrdup(from.accessMethod) : null;
  newnode.tableSpace = from.tableSpace ? pstrdup(from.tableSpace) : null;
  newnode.indexParams = copyObjectImpl(from.indexParams);
  newnode.indexIncludingParams = copyObjectImpl(from.indexIncludingParams);
  newnode.options = copyObjectImpl(from.options);
  newnode.whereClause = copyObjectImpl(from.whereClause);
  newnode.excludeOpNames = copyObjectImpl(from.excludeOpNames);
  newnode.idxcomment = from.idxcomment ? pstrdup(from.idxcomment) : null;
  newnode.indexOid = from.indexOid;
  newnode.oldNumber = from.oldNumber;
  newnode.oldCreateSubid = from.oldCreateSubid;
  newnode.oldFirstRelfilelocatorSubid = from.oldFirstRelfilelocatorSubid;
  newnode.unique = from.unique;
  newnode.nulls_not_distinct = from.nulls_not_distinct;
  newnode.primary = from.primary;
  newnode.isconstraint = from.isconstraint;
  newnode.iswithoutoverlaps = from.iswithoutoverlaps;
  newnode.deferrable = from.deferrable;
  newnode.initdeferred = from.initdeferred;
  newnode.transformed = from.transformed;
  newnode.concurrent = from.concurrent;
  newnode.if_not_exists = from.if_not_exists;
  newnode.reset_default_tblspc = from.reset_default_tblspc;
  return newnode;
}

export function _copyCreateStatsStmt(from: CreateStatsStmt): CreateStatsStmt {
  const newnode: CreateStatsStmt = makeNode(CreateStatsStmt, T_CreateStatsStmt);
  newnode.defnames = copyObjectImpl(from.defnames);
  newnode.stat_types = copyObjectImpl(from.stat_types);
  newnode.exprs = copyObjectImpl(from.exprs);
  newnode.relations = copyObjectImpl(from.relations);
  newnode.stxcomment = from.stxcomment ? pstrdup(from.stxcomment) : null;
  newnode.transformed = from.transformed;
  newnode.if_not_exists = from.if_not_exists;
  newnode.owner = from.owner;
  return newnode;
}

export function _copyStatsElem(from: StatsElem): StatsElem {
  const newnode: StatsElem = makeNode(StatsElem, T_StatsElem);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.expr = copyObjectImpl(from.expr);
  return newnode;
}

export function _copyAlterStatsStmt(from: AlterStatsStmt): AlterStatsStmt {
  const newnode: AlterStatsStmt = makeNode(AlterStatsStmt, T_AlterStatsStmt);
  newnode.defnames = copyObjectImpl(from.defnames);
  newnode.stxstattarget = copyObjectImpl(from.stxstattarget);
  newnode.missing_ok = from.missing_ok;
  return newnode;
}

export function _copyCreateFunctionStmt(from: CreateFunctionStmt): CreateFunctionStmt {
  const newnode: CreateFunctionStmt = makeNode(CreateFunctionStmt, T_CreateFunctionStmt);
  newnode.is_procedure = from.is_procedure;
  newnode.replace = from.replace;
  newnode.funcname = copyObjectImpl(from.funcname);
  newnode.parameters = copyObjectImpl(from.parameters);
  newnode.returnType = copyObjectImpl(from.returnType);
  newnode.options = copyObjectImpl(from.options);
  newnode.sql_body = copyObjectImpl(from.sql_body);
  return newnode;
}

export function _copyFunctionParameter(from: FunctionParameter): FunctionParameter {
  const newnode: FunctionParameter = makeNode(FunctionParameter, T_FunctionParameter);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.argType = copyObjectImpl(from.argType);
  newnode.mode = from.mode;
  newnode.defexpr = copyObjectImpl(from.defexpr);
  newnode.location = from.location;
  return newnode;
}

export function _copyAlterFunctionStmt(from: AlterFunctionStmt): AlterFunctionStmt {
  const newnode: AlterFunctionStmt = makeNode(AlterFunctionStmt, T_AlterFunctionStmt);
  newnode.objtype = from.objtype;
  newnode.func = copyObjectImpl(from.func);
  newnode.actions = copyObjectImpl(from.actions);
  return newnode;
}

export function _copyDoStmt(from: DoStmt): DoStmt {
  const newnode: DoStmt = makeNode(DoStmt, T_DoStmt);
  newnode.args = copyObjectImpl(from.args);
  return newnode;
}

export function _copyCallStmt(from: CallStmt): CallStmt {
  const newnode: CallStmt = makeNode(CallStmt, T_CallStmt);
  newnode.funccall = copyObjectImpl(from.funccall);
  newnode.funcexpr = copyObjectImpl(from.funcexpr);
  newnode.outargs = copyObjectImpl(from.outargs);
  return newnode;
}

export function _copyRenameStmt(from: RenameStmt): RenameStmt {
  const newnode: RenameStmt = makeNode(RenameStmt, T_RenameStmt);
  newnode.renameType = from.renameType;
  newnode.relationType = from.relationType;
  newnode.relation = copyObjectImpl(from.relation);
  newnode.object = copyObjectImpl(from.object);
  newnode.subname = from.subname ? pstrdup(from.subname) : null;
  newnode.newname = from.newname ? pstrdup(from.newname) : null;
  newnode.behavior = from.behavior;
  newnode.missing_ok = from.missing_ok;
  return newnode;
}

export function _copyAlterObjectDependsStmt(from: AlterObjectDependsStmt): AlterObjectDependsStmt {
  const newnode: AlterObjectDependsStmt = makeNode(AlterObjectDependsStmt, T_AlterObjectDependsStmt);
  newnode.objectType = from.objectType;
  newnode.relation = copyObjectImpl(from.relation);
  newnode.object = copyObjectImpl(from.object);
  newnode.extname = copyObjectImpl(from.extname);
  newnode.remove = from.remove;
  return newnode;
}

export function _copyAlterObjectSchemaStmt(from: AlterObjectSchemaStmt): AlterObjectSchemaStmt {
  const newnode: AlterObjectSchemaStmt = makeNode(AlterObjectSchemaStmt, T_AlterObjectSchemaStmt);
  newnode.objectType = from.objectType;
  newnode.relation = copyObjectImpl(from.relation);
  newnode.object = copyObjectImpl(from.object);
  newnode.newschema = from.newschema ? pstrdup(from.newschema) : null;
  newnode.missing_ok = from.missing_ok;
  return newnode;
}

export function _copyAlterOwnerStmt(from: AlterOwnerStmt): AlterOwnerStmt {
  const newnode: AlterOwnerStmt = makeNode(AlterOwnerStmt, T_AlterOwnerStmt);
  newnode.objectType = from.objectType;
  newnode.relation = copyObjectImpl(from.relation);
  newnode.object = copyObjectImpl(from.object);
  newnode.newowner = copyObjectImpl(from.newowner);
  return newnode;
}

export function _copyAlterOperatorStmt(from: AlterOperatorStmt): AlterOperatorStmt {
  const newnode: AlterOperatorStmt = makeNode(AlterOperatorStmt, T_AlterOperatorStmt);
  newnode.opername = copyObjectImpl(from.opername);
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterTypeStmt(from: AlterTypeStmt): AlterTypeStmt {
  const newnode: AlterTypeStmt = makeNode(AlterTypeStmt, T_AlterTypeStmt);
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyRuleStmt(from: RuleStmt): RuleStmt {
  const newnode: RuleStmt = makeNode(RuleStmt, T_RuleStmt);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.rulename = from.rulename ? pstrdup(from.rulename) : null;
  newnode.whereClause = copyObjectImpl(from.whereClause);
  newnode.event = from.event;
  newnode.instead = from.instead;
  newnode.actions = copyObjectImpl(from.actions);
  newnode.replace = from.replace;
  return newnode;
}

export function _copyNotifyStmt(from: NotifyStmt): NotifyStmt {
  const newnode: NotifyStmt = makeNode(NotifyStmt, T_NotifyStmt);
  newnode.conditionname = from.conditionname ? pstrdup(from.conditionname) : null;
  newnode.payload = from.payload ? pstrdup(from.payload) : null;
  return newnode;
}

export function _copyListenStmt(from: ListenStmt): ListenStmt {
  const newnode: ListenStmt = makeNode(ListenStmt, T_ListenStmt);
  newnode.conditionname = from.conditionname ? pstrdup(from.conditionname) : null;
  return newnode;
}

export function _copyUnlistenStmt(from: UnlistenStmt): UnlistenStmt {
  const newnode: UnlistenStmt = makeNode(UnlistenStmt, T_UnlistenStmt);
  newnode.conditionname = from.conditionname ? pstrdup(from.conditionname) : null;
  return newnode;
}

export function _copyTransactionStmt(from: TransactionStmt): TransactionStmt {
  const newnode: TransactionStmt = makeNode(TransactionStmt, T_TransactionStmt);
  newnode.kind = from.kind;
  newnode.options = copyObjectImpl(from.options);
  newnode.savepoint_name = from.savepoint_name ? pstrdup(from.savepoint_name) : null;
  newnode.gid = from.gid ? pstrdup(from.gid) : null;
  newnode.chain = from.chain;
  newnode.location = from.location;
  return newnode;
}

export function _copyCompositeTypeStmt(from: CompositeTypeStmt): CompositeTypeStmt {
  const newnode: CompositeTypeStmt = makeNode(CompositeTypeStmt, T_CompositeTypeStmt);
  newnode.typevar = copyObjectImpl(from.typevar);
  newnode.coldeflist = copyObjectImpl(from.coldeflist);
  return newnode;
}

export function _copyCreateEnumStmt(from: CreateEnumStmt): CreateEnumStmt {
  const newnode: CreateEnumStmt = makeNode(CreateEnumStmt, T_CreateEnumStmt);
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.vals = copyObjectImpl(from.vals);
  return newnode;
}

export function _copyCreateRangeStmt(from: CreateRangeStmt): CreateRangeStmt {
  const newnode: CreateRangeStmt = makeNode(CreateRangeStmt, T_CreateRangeStmt);
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.params = copyObjectImpl(from.params);
  return newnode;
}

export function _copyAlterEnumStmt(from: AlterEnumStmt): AlterEnumStmt {
  const newnode: AlterEnumStmt = makeNode(AlterEnumStmt, T_AlterEnumStmt);
  newnode.typeName = copyObjectImpl(from.typeName);
  newnode.oldVal = from.oldVal ? pstrdup(from.oldVal) : null;
  newnode.newVal = from.newVal ? pstrdup(from.newVal) : null;
  newnode.newValNeighbor = from.newValNeighbor ? pstrdup(from.newValNeighbor) : null;
  newnode.newValIsAfter = from.newValIsAfter;
  newnode.skipIfNewValExists = from.skipIfNewValExists;
  return newnode;
}

export function _copyViewStmt(from: ViewStmt): ViewStmt {
  const newnode: ViewStmt = makeNode(ViewStmt, T_ViewStmt);
  newnode.view = copyObjectImpl(from.view);
  newnode.aliases = copyObjectImpl(from.aliases);
  newnode.query = copyObjectImpl(from.query);
  newnode.replace = from.replace;
  newnode.options = copyObjectImpl(from.options);
  newnode.withCheckOption = from.withCheckOption;
  return newnode;
}

export function _copyLoadStmt(from: LoadStmt): LoadStmt {
  const newnode: LoadStmt = makeNode(LoadStmt, T_LoadStmt);
  newnode.filename = from.filename ? pstrdup(from.filename) : null;
  return newnode;
}

export function _copyCreatedbStmt(from: CreatedbStmt): CreatedbStmt {
  const newnode: CreatedbStmt = makeNode(CreatedbStmt, T_CreatedbStmt);
  newnode.dbname = from.dbname ? pstrdup(from.dbname) : null;
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterDatabaseStmt(from: AlterDatabaseStmt): AlterDatabaseStmt {
  const newnode: AlterDatabaseStmt = makeNode(AlterDatabaseStmt, T_AlterDatabaseStmt);
  newnode.dbname = from.dbname ? pstrdup(from.dbname) : null;
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterDatabaseRefreshCollStmt(from: AlterDatabaseRefreshCollStmt): AlterDatabaseRefreshCollStmt {
  const newnode: AlterDatabaseRefreshCollStmt = makeNode(AlterDatabaseRefreshCollStmt, T_AlterDatabaseRefreshCollStmt);
  newnode.dbname = from.dbname ? pstrdup(from.dbname) : null;
  return newnode;
}

export function _copyAlterDatabaseSetStmt(from: AlterDatabaseSetStmt): AlterDatabaseSetStmt {
  const newnode: AlterDatabaseSetStmt = makeNode(AlterDatabaseSetStmt, T_AlterDatabaseSetStmt);
  newnode.dbname = from.dbname ? pstrdup(from.dbname) : null;
  newnode.setstmt = copyObjectImpl(from.setstmt);
  return newnode;
}

export function _copyDropdbStmt(from: DropdbStmt): DropdbStmt {
  const newnode: DropdbStmt = makeNode(DropdbStmt, T_DropdbStmt);
  newnode.dbname = from.dbname ? pstrdup(from.dbname) : null;
  newnode.missing_ok = from.missing_ok;
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterSystemStmt(from: AlterSystemStmt): AlterSystemStmt {
  const newnode: AlterSystemStmt = makeNode(AlterSystemStmt, T_AlterSystemStmt);
  newnode.setstmt = copyObjectImpl(from.setstmt);
  return newnode;
}

export function _copyVacuumStmt(from: VacuumStmt): VacuumStmt {
  const newnode: VacuumStmt = makeNode(VacuumStmt, T_VacuumStmt);
  newnode.options = copyObjectImpl(from.options);
  newnode.rels = copyObjectImpl(from.rels);
  newnode.is_vacuumcmd = from.is_vacuumcmd;
  return newnode;
}

export function _copyVacuumRelation(from: VacuumRelation): VacuumRelation {
  const newnode: VacuumRelation = makeNode(VacuumRelation, T_VacuumRelation);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.oid = from.oid;
  newnode.va_cols = copyObjectImpl(from.va_cols);
  return newnode;
}

export function _copyRepackStmt(from: RepackStmt): RepackStmt {
  const newnode: RepackStmt = makeNode(RepackStmt, T_RepackStmt);
  newnode.command = from.command;
  newnode.relation = copyObjectImpl(from.relation);
  newnode.indexname = from.indexname ? pstrdup(from.indexname) : null;
  newnode.usingindex = from.usingindex;
  newnode.params = copyObjectImpl(from.params);
  return newnode;
}

export function _copyExplainStmt(from: ExplainStmt): ExplainStmt {
  const newnode: ExplainStmt = makeNode(ExplainStmt, T_ExplainStmt);
  newnode.query = copyObjectImpl(from.query);
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyCreateTableAsStmt(from: CreateTableAsStmt): CreateTableAsStmt {
  const newnode: CreateTableAsStmt = makeNode(CreateTableAsStmt, T_CreateTableAsStmt);
  newnode.query = copyObjectImpl(from.query);
  newnode.into = copyObjectImpl(from.into);
  newnode.objtype = from.objtype;
  newnode.is_select_into = from.is_select_into;
  newnode.if_not_exists = from.if_not_exists;
  return newnode;
}

export function _copyRefreshMatViewStmt(from: RefreshMatViewStmt): RefreshMatViewStmt {
  const newnode: RefreshMatViewStmt = makeNode(RefreshMatViewStmt, T_RefreshMatViewStmt);
  newnode.concurrent = from.concurrent;
  newnode.skipData = from.skipData;
  newnode.relation = copyObjectImpl(from.relation);
  return newnode;
}

export function _copyCheckPointStmt(from: CheckPointStmt): CheckPointStmt {
  const newnode: CheckPointStmt = makeNode(CheckPointStmt, T_CheckPointStmt);
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyDiscardStmt(from: DiscardStmt): DiscardStmt {
  const newnode: DiscardStmt = makeNode(DiscardStmt, T_DiscardStmt);
  newnode.target = from.target;
  return newnode;
}

export function _copyLockStmt(from: LockStmt): LockStmt {
  const newnode: LockStmt = makeNode(LockStmt, T_LockStmt);
  newnode.relations = copyObjectImpl(from.relations);
  newnode.mode = from.mode;
  newnode.nowait = from.nowait;
  return newnode;
}

export function _copyConstraintsSetStmt(from: ConstraintsSetStmt): ConstraintsSetStmt {
  const newnode: ConstraintsSetStmt = makeNode(ConstraintsSetStmt, T_ConstraintsSetStmt);
  newnode.constraints = copyObjectImpl(from.constraints);
  newnode.deferred = from.deferred;
  return newnode;
}

export function _copyReindexStmt(from: ReindexStmt): ReindexStmt {
  const newnode: ReindexStmt = makeNode(ReindexStmt, T_ReindexStmt);
  newnode.kind = from.kind;
  newnode.relation = copyObjectImpl(from.relation);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.params = copyObjectImpl(from.params);
  return newnode;
}

export function _copyCreateConversionStmt(from: CreateConversionStmt): CreateConversionStmt {
  const newnode: CreateConversionStmt = makeNode(CreateConversionStmt, T_CreateConversionStmt);
  newnode.conversion_name = copyObjectImpl(from.conversion_name);
  newnode.for_encoding_name = from.for_encoding_name ? pstrdup(from.for_encoding_name) : null;
  newnode.to_encoding_name = from.to_encoding_name ? pstrdup(from.to_encoding_name) : null;
  newnode.func_name = copyObjectImpl(from.func_name);
  newnode.def = from.def;
  return newnode;
}

export function _copyCreateCastStmt(from: CreateCastStmt): CreateCastStmt {
  const newnode: CreateCastStmt = makeNode(CreateCastStmt, T_CreateCastStmt);
  newnode.sourcetype = copyObjectImpl(from.sourcetype);
  newnode.targettype = copyObjectImpl(from.targettype);
  newnode.func = copyObjectImpl(from.func);
  newnode.context = from.context;
  newnode.inout = from.inout;
  return newnode;
}

export function _copyCreateTransformStmt(from: CreateTransformStmt): CreateTransformStmt {
  const newnode: CreateTransformStmt = makeNode(CreateTransformStmt, T_CreateTransformStmt);
  newnode.replace = from.replace;
  newnode.type_name = copyObjectImpl(from.type_name);
  newnode.lang = from.lang ? pstrdup(from.lang) : null;
  newnode.fromsql = copyObjectImpl(from.fromsql);
  newnode.tosql = copyObjectImpl(from.tosql);
  return newnode;
}

export function _copyPrepareStmt(from: PrepareStmt): PrepareStmt {
  const newnode: PrepareStmt = makeNode(PrepareStmt, T_PrepareStmt);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.argtypes = copyObjectImpl(from.argtypes);
  newnode.query = copyObjectImpl(from.query);
  return newnode;
}

export function _copyExecuteStmt(from: ExecuteStmt): ExecuteStmt {
  const newnode: ExecuteStmt = makeNode(ExecuteStmt, T_ExecuteStmt);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.params = copyObjectImpl(from.params);
  return newnode;
}

export function _copyDeallocateStmt(from: DeallocateStmt): DeallocateStmt {
  const newnode: DeallocateStmt = makeNode(DeallocateStmt, T_DeallocateStmt);
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.isall = from.isall;
  newnode.location = from.location;
  return newnode;
}

export function _copyDropOwnedStmt(from: DropOwnedStmt): DropOwnedStmt {
  const newnode: DropOwnedStmt = makeNode(DropOwnedStmt, T_DropOwnedStmt);
  newnode.roles = copyObjectImpl(from.roles);
  newnode.behavior = from.behavior;
  return newnode;
}

export function _copyReassignOwnedStmt(from: ReassignOwnedStmt): ReassignOwnedStmt {
  const newnode: ReassignOwnedStmt = makeNode(ReassignOwnedStmt, T_ReassignOwnedStmt);
  newnode.roles = copyObjectImpl(from.roles);
  newnode.newrole = copyObjectImpl(from.newrole);
  return newnode;
}

export function _copyAlterTSDictionaryStmt(from: AlterTSDictionaryStmt): AlterTSDictionaryStmt {
  const newnode: AlterTSDictionaryStmt = makeNode(AlterTSDictionaryStmt, T_AlterTSDictionaryStmt);
  newnode.dictname = copyObjectImpl(from.dictname);
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterTSConfigurationStmt(from: AlterTSConfigurationStmt): AlterTSConfigurationStmt {
  const newnode: AlterTSConfigurationStmt = makeNode(AlterTSConfigurationStmt, T_AlterTSConfigurationStmt);
  newnode.kind = from.kind;
  newnode.cfgname = copyObjectImpl(from.cfgname);
  newnode.tokentype = copyObjectImpl(from.tokentype);
  newnode.dicts = copyObjectImpl(from.dicts);
  newnode.override = from.override;
  newnode.replace = from.replace;
  newnode.missing_ok = from.missing_ok;
  return newnode;
}

export function _copyPublicationTable(from: PublicationTable): PublicationTable {
  const newnode: PublicationTable = makeNode(PublicationTable, T_PublicationTable);
  newnode.relation = copyObjectImpl(from.relation);
  newnode.whereClause = copyObjectImpl(from.whereClause);
  newnode.columns = copyObjectImpl(from.columns);
  newnode.except = from.except;
  return newnode;
}

export function _copyPublicationObjSpec(from: PublicationObjSpec): PublicationObjSpec {
  const newnode: PublicationObjSpec = makeNode(PublicationObjSpec, T_PublicationObjSpec);
  newnode.pubobjtype = from.pubobjtype;
  newnode.name = from.name ? pstrdup(from.name) : null;
  newnode.pubtable = copyObjectImpl(from.pubtable);
  newnode.location = from.location;
  return newnode;
}

export function _copyPublicationAllObjSpec(from: PublicationAllObjSpec): PublicationAllObjSpec {
  const newnode: PublicationAllObjSpec = makeNode(PublicationAllObjSpec, T_PublicationAllObjSpec);
  newnode.pubobjtype = from.pubobjtype;
  newnode.except_tables = copyObjectImpl(from.except_tables);
  newnode.location = from.location;
  return newnode;
}

export function _copyCreatePublicationStmt(from: CreatePublicationStmt): CreatePublicationStmt {
  const newnode: CreatePublicationStmt = makeNode(CreatePublicationStmt, T_CreatePublicationStmt);
  newnode.pubname = from.pubname ? pstrdup(from.pubname) : null;
  newnode.options = copyObjectImpl(from.options);
  newnode.pubobjects = copyObjectImpl(from.pubobjects);
  newnode.for_all_tables = from.for_all_tables;
  newnode.for_all_sequences = from.for_all_sequences;
  return newnode;
}

export function _copyAlterPublicationStmt(from: AlterPublicationStmt): AlterPublicationStmt {
  const newnode: AlterPublicationStmt = makeNode(AlterPublicationStmt, T_AlterPublicationStmt);
  newnode.pubname = from.pubname ? pstrdup(from.pubname) : null;
  newnode.options = copyObjectImpl(from.options);
  newnode.pubobjects = copyObjectImpl(from.pubobjects);
  newnode.action = from.action;
  newnode.for_all_tables = from.for_all_tables;
  newnode.for_all_sequences = from.for_all_sequences;
  return newnode;
}

export function _copyCreateSubscriptionStmt(from: CreateSubscriptionStmt): CreateSubscriptionStmt {
  const newnode: CreateSubscriptionStmt = makeNode(CreateSubscriptionStmt, T_CreateSubscriptionStmt);
  newnode.subname = from.subname ? pstrdup(from.subname) : null;
  newnode.servername = from.servername ? pstrdup(from.servername) : null;
  newnode.conninfo = from.conninfo ? pstrdup(from.conninfo) : null;
  newnode.publication = copyObjectImpl(from.publication);
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyAlterSubscriptionStmt(from: AlterSubscriptionStmt): AlterSubscriptionStmt {
  const newnode: AlterSubscriptionStmt = makeNode(AlterSubscriptionStmt, T_AlterSubscriptionStmt);
  newnode.kind = from.kind;
  newnode.subname = from.subname ? pstrdup(from.subname) : null;
  newnode.servername = from.servername ? pstrdup(from.servername) : null;
  newnode.conninfo = from.conninfo ? pstrdup(from.conninfo) : null;
  newnode.publication = copyObjectImpl(from.publication);
  newnode.options = copyObjectImpl(from.options);
  return newnode;
}

export function _copyDropSubscriptionStmt(from: DropSubscriptionStmt): DropSubscriptionStmt {
  const newnode: DropSubscriptionStmt = makeNode(DropSubscriptionStmt, T_DropSubscriptionStmt);
  newnode.subname = from.subname ? pstrdup(from.subname) : null;
  newnode.missing_ok = from.missing_ok;
  newnode.behavior = from.behavior;
  return newnode;
}

export function _copyWaitStmt(from: WaitStmt): WaitStmt {
  const newnode: WaitStmt = makeNode(WaitStmt, T_WaitStmt);
  newnode.lsn_literal = from.lsn_literal ? pstrdup(from.lsn_literal) : null;
  newnode.options = copyObjectImpl(from.options);
  newnode.lsn_location = from.lsn_location;
  return newnode;
}

export function _copyPathKey(from: PathKey): PathKey {
  const newnode: PathKey = makeNode(PathKey, T_PathKey);
  newnode.pk_eclass = from.pk_eclass;
  newnode.pk_opfamily = from.pk_opfamily;
  newnode.pk_cmptype = from.pk_cmptype;
  newnode.pk_nulls_first = from.pk_nulls_first;
  return newnode;
}

export function _copyGroupByOrdering(from: GroupByOrdering): GroupByOrdering {
  const newnode: GroupByOrdering = makeNode(GroupByOrdering, T_GroupByOrdering);
  newnode.pathkeys = copyObjectImpl(from.pathkeys);
  newnode.clauses = copyObjectImpl(from.clauses);
  return newnode;
}

export function _copyRestrictInfo(from: RestrictInfo): RestrictInfo {
  const newnode: RestrictInfo = makeNode(RestrictInfo, T_RestrictInfo);
  newnode.clause = copyObjectImpl(from.clause);
  newnode.is_pushed_down = from.is_pushed_down;
  newnode.can_join = from.can_join;
  newnode.pseudoconstant = from.pseudoconstant;
  newnode.has_clone = from.has_clone;
  newnode.is_clone = from.is_clone;
  newnode.leakproof = from.leakproof;
  newnode.has_volatile = from.has_volatile;
  newnode.security_level = from.security_level;
  newnode.num_base_rels = from.num_base_rels;
  newnode.clause_relids = bms_copy(from.clause_relids);
  newnode.required_relids = bms_copy(from.required_relids);
  newnode.incompatible_relids = bms_copy(from.incompatible_relids);
  newnode.outer_relids = bms_copy(from.outer_relids);
  newnode.left_relids = bms_copy(from.left_relids);
  newnode.right_relids = bms_copy(from.right_relids);
  newnode.orclause = copyObjectImpl(from.orclause);
  newnode.rinfo_serial = from.rinfo_serial;
  newnode.parent_ec = from.parent_ec;
  assignAs(QualCost, newnode.eval_cost, from.eval_cost);
  newnode.norm_selec = from.norm_selec;
  newnode.outer_selec = from.outer_selec;
  newnode.mergeopfamilies = copyObjectImpl(from.mergeopfamilies);
  newnode.left_ec = from.left_ec;
  newnode.right_ec = from.right_ec;
  newnode.left_em = from.left_em;
  newnode.right_em = from.right_em;
  newnode.scansel_cache = null;
  newnode.outer_is_left = from.outer_is_left;
  newnode.hashjoinoperator = from.hashjoinoperator;
  newnode.left_bucketsize = from.left_bucketsize;
  newnode.right_bucketsize = from.right_bucketsize;
  newnode.left_mcvfreq = from.left_mcvfreq;
  newnode.right_mcvfreq = from.right_mcvfreq;
  newnode.left_hasheqoperator = from.left_hasheqoperator;
  newnode.right_hasheqoperator = from.right_hasheqoperator;
  return newnode;
}

export function _copyPlaceHolderVar(from: PlaceHolderVar): PlaceHolderVar {
  const newnode: PlaceHolderVar = makeNode(PlaceHolderVar, T_PlaceHolderVar);
  newnode.phexpr = copyObjectImpl(from.phexpr);
  newnode.phrels = bms_copy(from.phrels);
  newnode.phnullingrels = bms_copy(from.phnullingrels);
  newnode.phid = from.phid;
  newnode.phlevelsup = from.phlevelsup;
  return newnode;
}

export function _copySpecialJoinInfo(from: SpecialJoinInfo): SpecialJoinInfo {
  const newnode: SpecialJoinInfo = makeNode(SpecialJoinInfo, T_SpecialJoinInfo);
  newnode.min_lefthand = bms_copy(from.min_lefthand);
  newnode.min_righthand = bms_copy(from.min_righthand);
  newnode.syn_lefthand = bms_copy(from.syn_lefthand);
  newnode.syn_righthand = bms_copy(from.syn_righthand);
  newnode.jointype = from.jointype;
  newnode.ojrelid = from.ojrelid;
  newnode.commute_above_l = bms_copy(from.commute_above_l);
  newnode.commute_above_r = bms_copy(from.commute_above_r);
  newnode.commute_below_l = bms_copy(from.commute_below_l);
  newnode.commute_below_r = bms_copy(from.commute_below_r);
  newnode.lhs_strict = from.lhs_strict;
  newnode.semi_can_btree = from.semi_can_btree;
  newnode.semi_can_hash = from.semi_can_hash;
  newnode.semi_operators = copyObjectImpl(from.semi_operators);
  newnode.semi_rhs_exprs = copyObjectImpl(from.semi_rhs_exprs);
  return newnode;
}

export function _copyAppendRelInfo(from: AppendRelInfo): AppendRelInfo {
  const newnode: AppendRelInfo = makeNode(AppendRelInfo, T_AppendRelInfo);
  newnode.parent_relid = from.parent_relid;
  newnode.child_relid = from.child_relid;
  newnode.parent_reltype = from.parent_reltype;
  newnode.child_reltype = from.child_reltype;
  newnode.translated_vars = copyObjectImpl(from.translated_vars);
  newnode.num_child_cols = from.num_child_cols;
  {
    const _size: number = from.num_child_cols * 2;
    if (_size > 0) {
      newnode.parent_colnos = allocArr("i16", _size);
      copyNumbers(newnode.parent_colnos, 0, from.parent_colnos, 0, "i16", _size);
    }
  }
  newnode.parent_reloid = from.parent_reloid;
  return newnode;
}

export function _copyPlaceHolderInfo(from: PlaceHolderInfo): PlaceHolderInfo {
  const newnode: PlaceHolderInfo = makeNode(PlaceHolderInfo, T_PlaceHolderInfo);
  newnode.phid = from.phid;
  newnode.ph_var = copyObjectImpl(from.ph_var);
  newnode.ph_eval_at = bms_copy(from.ph_eval_at);
  newnode.ph_lateral = bms_copy(from.ph_lateral);
  newnode.ph_needed = bms_copy(from.ph_needed);
  newnode.ph_width = from.ph_width;
  return newnode;
}

export function _copyAggClauseInfo(from: AggClauseInfo): AggClauseInfo {
  const newnode: AggClauseInfo = makeNode(AggClauseInfo, T_AggClauseInfo);
  newnode.aggref = copyObjectImpl(from.aggref);
  newnode.agg_eval_at = bms_copy(from.agg_eval_at);
  return newnode;
}

export function _copyGroupingExprInfo(from: GroupingExprInfo): GroupingExprInfo {
  const newnode: GroupingExprInfo = makeNode(GroupingExprInfo, T_GroupingExprInfo);
  newnode.expr = copyObjectImpl(from.expr);
  newnode.sortgroupref = from.sortgroupref;
  newnode.ec = from.ec;
  return newnode;
}

export function _copyPlannedStmt(from: PlannedStmt): PlannedStmt {
  const newnode: PlannedStmt = makeNode(PlannedStmt, T_PlannedStmt);
  newnode.commandType = from.commandType;
  newnode.queryId = from.queryId;
  newnode.planId = from.planId;
  newnode.planOrigin = from.planOrigin;
  newnode.hasReturning = from.hasReturning;
  newnode.hasModifyingCTE = from.hasModifyingCTE;
  newnode.canSetTag = from.canSetTag;
  newnode.transientPlan = from.transientPlan;
  newnode.dependsOnRole = from.dependsOnRole;
  newnode.parallelModeNeeded = from.parallelModeNeeded;
  newnode.jitFlags = from.jitFlags;
  newnode.planTree = copyObjectImpl(from.planTree);
  newnode.partPruneInfos = copyObjectImpl(from.partPruneInfos);
  newnode.rtable = copyObjectImpl(from.rtable);
  newnode.unprunableRelids = bms_copy(from.unprunableRelids);
  newnode.permInfos = copyObjectImpl(from.permInfos);
  newnode.resultRelationRelids = bms_copy(from.resultRelationRelids);
  newnode.appendRelations = copyObjectImpl(from.appendRelations);
  newnode.subplans = copyObjectImpl(from.subplans);
  newnode.subrtinfos = copyObjectImpl(from.subrtinfos);
  newnode.rewindPlanIDs = bms_copy(from.rewindPlanIDs);
  newnode.rowMarks = copyObjectImpl(from.rowMarks);
  newnode.rowMarkRelids = bms_copy(from.rowMarkRelids);
  newnode.relationOids = copyObjectImpl(from.relationOids);
  newnode.invalItems = copyObjectImpl(from.invalItems);
  newnode.paramExecTypes = copyObjectImpl(from.paramExecTypes);
  newnode.utilityStmt = copyObjectImpl(from.utilityStmt);
  newnode.elidedNodes = copyObjectImpl(from.elidedNodes);
  newnode.extension_state = copyObjectImpl(from.extension_state);
  newnode.stmt_location = from.stmt_location;
  newnode.stmt_len = from.stmt_len;
  return newnode;
}

export function _copyResult(from: Result): Result {
  const newnode: Result = makeNode(Result, T_Result);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.result_type = from.result_type;
  newnode.resconstantqual = copyObjectImpl(from.resconstantqual);
  newnode.relids = bms_copy(from.relids);
  return newnode;
}

export function _copyProjectSet(from: ProjectSet): ProjectSet {
  const newnode: ProjectSet = makeNode(ProjectSet, T_ProjectSet);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  return newnode;
}

export function _copyModifyTable(from: ModifyTable): ModifyTable {
  const newnode: ModifyTable = makeNode(ModifyTable, T_ModifyTable);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.operation = from.operation;
  newnode.canSetTag = from.canSetTag;
  newnode.nominalRelation = from.nominalRelation;
  newnode.rootRelation = from.rootRelation;
  newnode.resultRelations = copyObjectImpl(from.resultRelations);
  newnode.updateColnosLists = copyObjectImpl(from.updateColnosLists);
  newnode.withCheckOptionLists = copyObjectImpl(from.withCheckOptionLists);
  newnode.returningOldAlias = from.returningOldAlias ? pstrdup(from.returningOldAlias) : null;
  newnode.returningNewAlias = from.returningNewAlias ? pstrdup(from.returningNewAlias) : null;
  newnode.returningLists = copyObjectImpl(from.returningLists);
  newnode.fdwPrivLists = copyObjectImpl(from.fdwPrivLists);
  newnode.fdwDirectModifyPlans = bms_copy(from.fdwDirectModifyPlans);
  newnode.rowMarks = copyObjectImpl(from.rowMarks);
  newnode.epqParam = from.epqParam;
  newnode.onConflictAction = from.onConflictAction;
  newnode.arbiterIndexes = copyObjectImpl(from.arbiterIndexes);
  newnode.onConflictLockStrength = from.onConflictLockStrength;
  newnode.onConflictSet = copyObjectImpl(from.onConflictSet);
  newnode.onConflictCols = copyObjectImpl(from.onConflictCols);
  newnode.onConflictWhere = copyObjectImpl(from.onConflictWhere);
  newnode.exclRelRTI = from.exclRelRTI;
  newnode.exclRelTlist = copyObjectImpl(from.exclRelTlist);
  newnode.mergeActionLists = copyObjectImpl(from.mergeActionLists);
  newnode.mergeJoinConditions = copyObjectImpl(from.mergeJoinConditions);
  return newnode;
}

export function _copyAppend(from: Append): Append {
  const newnode: Append = makeNode(Append, T_Append);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.apprelids = bms_copy(from.apprelids);
  newnode.child_append_relid_sets = copyObjectImpl(from.child_append_relid_sets);
  newnode.appendplans = copyObjectImpl(from.appendplans);
  newnode.nasyncplans = from.nasyncplans;
  newnode.first_partial_plan = from.first_partial_plan;
  newnode.part_prune_index = from.part_prune_index;
  return newnode;
}

export function _copyMergeAppend(from: MergeAppend): MergeAppend {
  const newnode: MergeAppend = makeNode(MergeAppend, T_MergeAppend);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.apprelids = bms_copy(from.apprelids);
  newnode.child_append_relid_sets = copyObjectImpl(from.child_append_relid_sets);
  newnode.mergeplans = copyObjectImpl(from.mergeplans);
  newnode.numCols = from.numCols;
  {
    const _size: number = from.numCols * 2;
    if (_size > 0) {
      newnode.sortColIdx = allocArr("i16", _size);
      copyNumbers(newnode.sortColIdx, 0, from.sortColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.sortOperators = allocArr("u32", _size);
      copyNumbers(newnode.sortOperators, 0, from.sortOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.collations = allocArr("u32", _size);
      copyNumbers(newnode.collations, 0, from.collations, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 1;
    if (_size > 0) {
      newnode.nullsFirst = allocArr("bool", _size);
      copyAs(newnode.nullsFirst, "bool", from.nullsFirst, "bool", _size);
    }
  }
  newnode.part_prune_index = from.part_prune_index;
  return newnode;
}

export function _copyRecursiveUnion(from: RecursiveUnion): RecursiveUnion {
  const newnode: RecursiveUnion = makeNode(RecursiveUnion, T_RecursiveUnion);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.wtParam = from.wtParam;
  newnode.numCols = from.numCols;
  {
    const _size: number = from.numCols * 2;
    if (_size > 0) {
      newnode.dupColIdx = allocArr("i16", _size);
      copyNumbers(newnode.dupColIdx, 0, from.dupColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.dupOperators = allocArr("u32", _size);
      copyNumbers(newnode.dupOperators, 0, from.dupOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.dupCollations = allocArr("u32", _size);
      copyNumbers(newnode.dupCollations, 0, from.dupCollations, 0, "u32", _size);
    }
  }
  newnode.numGroups = from.numGroups;
  return newnode;
}

export function _copyBitmapAnd(from: BitmapAnd): BitmapAnd {
  const newnode: BitmapAnd = makeNode(BitmapAnd, T_BitmapAnd);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.bitmapplans = copyObjectImpl(from.bitmapplans);
  return newnode;
}

export function _copyBitmapOr(from: BitmapOr): BitmapOr {
  const newnode: BitmapOr = makeNode(BitmapOr, T_BitmapOr);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.isshared = from.isshared;
  newnode.bitmapplans = copyObjectImpl(from.bitmapplans);
  return newnode;
}

export function _copySeqScan(from: SeqScan): SeqScan {
  const newnode: SeqScan = makeNode(SeqScan, T_SeqScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  return newnode;
}

export function _copySampleScan(from: SampleScan): SampleScan {
  const newnode: SampleScan = makeNode(SampleScan, T_SampleScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.tablesample = copyObjectImpl(from.tablesample);
  return newnode;
}

export function _copyIndexScan(from: IndexScan): IndexScan {
  const newnode: IndexScan = makeNode(IndexScan, T_IndexScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.indexid = from.indexid;
  newnode.indexqual = copyObjectImpl(from.indexqual);
  newnode.indexqualorig = copyObjectImpl(from.indexqualorig);
  newnode.indexorderby = copyObjectImpl(from.indexorderby);
  newnode.indexorderbyorig = copyObjectImpl(from.indexorderbyorig);
  newnode.indexorderbyops = copyObjectImpl(from.indexorderbyops);
  newnode.indexorderdir = from.indexorderdir;
  return newnode;
}

export function _copyIndexOnlyScan(from: IndexOnlyScan): IndexOnlyScan {
  const newnode: IndexOnlyScan = makeNode(IndexOnlyScan, T_IndexOnlyScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.indexid = from.indexid;
  newnode.indexqual = copyObjectImpl(from.indexqual);
  newnode.recheckqual = copyObjectImpl(from.recheckqual);
  newnode.indexorderby = copyObjectImpl(from.indexorderby);
  newnode.indextlist = copyObjectImpl(from.indextlist);
  newnode.indexorderdir = from.indexorderdir;
  return newnode;
}

export function _copyBitmapIndexScan(from: BitmapIndexScan): BitmapIndexScan {
  const newnode: BitmapIndexScan = makeNode(BitmapIndexScan, T_BitmapIndexScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.indexid = from.indexid;
  newnode.isshared = from.isshared;
  newnode.indexqual = copyObjectImpl(from.indexqual);
  newnode.indexqualorig = copyObjectImpl(from.indexqualorig);
  return newnode;
}

export function _copyBitmapHeapScan(from: BitmapHeapScan): BitmapHeapScan {
  const newnode: BitmapHeapScan = makeNode(BitmapHeapScan, T_BitmapHeapScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.bitmapqualorig = copyObjectImpl(from.bitmapqualorig);
  return newnode;
}

export function _copyTidScan(from: TidScan): TidScan {
  const newnode: TidScan = makeNode(TidScan, T_TidScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.tidquals = copyObjectImpl(from.tidquals);
  return newnode;
}

export function _copyTidRangeScan(from: TidRangeScan): TidRangeScan {
  const newnode: TidRangeScan = makeNode(TidRangeScan, T_TidRangeScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.tidrangequals = copyObjectImpl(from.tidrangequals);
  return newnode;
}

export function _copySubqueryScan(from: SubqueryScan): SubqueryScan {
  const newnode: SubqueryScan = makeNode(SubqueryScan, T_SubqueryScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.subplan = copyObjectImpl(from.subplan);
  newnode.scanstatus = from.scanstatus;
  return newnode;
}

export function _copyFunctionScan(from: FunctionScan): FunctionScan {
  const newnode: FunctionScan = makeNode(FunctionScan, T_FunctionScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.functions = copyObjectImpl(from.functions);
  newnode.funcordinality = from.funcordinality;
  return newnode;
}

export function _copyValuesScan(from: ValuesScan): ValuesScan {
  const newnode: ValuesScan = makeNode(ValuesScan, T_ValuesScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.values_lists = copyObjectImpl(from.values_lists);
  return newnode;
}

export function _copyTableFuncScan(from: TableFuncScan): TableFuncScan {
  const newnode: TableFuncScan = makeNode(TableFuncScan, T_TableFuncScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.tablefunc = copyObjectImpl(from.tablefunc);
  return newnode;
}

export function _copyCteScan(from: CteScan): CteScan {
  const newnode: CteScan = makeNode(CteScan, T_CteScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.ctePlanId = from.ctePlanId;
  newnode.cteParam = from.cteParam;
  return newnode;
}

export function _copyNamedTuplestoreScan(from: NamedTuplestoreScan): NamedTuplestoreScan {
  const newnode: NamedTuplestoreScan = makeNode(NamedTuplestoreScan, T_NamedTuplestoreScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.enrname = from.enrname ? pstrdup(from.enrname) : null;
  return newnode;
}

export function _copyWorkTableScan(from: WorkTableScan): WorkTableScan {
  const newnode: WorkTableScan = makeNode(WorkTableScan, T_WorkTableScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.wtParam = from.wtParam;
  return newnode;
}

export function _copyForeignScan(from: ForeignScan): ForeignScan {
  const newnode: ForeignScan = makeNode(ForeignScan, T_ForeignScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.operation = from.operation;
  newnode.resultRelation = from.resultRelation;
  newnode.checkAsUser = from.checkAsUser;
  newnode.fs_server = from.fs_server;
  newnode.fdw_exprs = copyObjectImpl(from.fdw_exprs);
  newnode.fdw_private = copyObjectImpl(from.fdw_private);
  newnode.fdw_scan_tlist = copyObjectImpl(from.fdw_scan_tlist);
  newnode.fdw_recheck_quals = copyObjectImpl(from.fdw_recheck_quals);
  newnode.fs_relids = bms_copy(from.fs_relids);
  newnode.fs_base_relids = bms_copy(from.fs_base_relids);
  newnode.fsSystemCol = from.fsSystemCol;
  return newnode;
}

export function _copyCustomScan(from: CustomScan): CustomScan {
  const newnode: CustomScan = makeNode(CustomScan, T_CustomScan);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.scanrelid = from.scanrelid;
  newnode.flags = from.flags;
  newnode.custom_plans = copyObjectImpl(from.custom_plans);
  newnode.custom_exprs = copyObjectImpl(from.custom_exprs);
  newnode.custom_private = copyObjectImpl(from.custom_private);
  newnode.custom_scan_tlist = copyObjectImpl(from.custom_scan_tlist);
  newnode.custom_relids = bms_copy(from.custom_relids);
  newnode.methods = from.methods;
  return newnode;
}

export function _copyNestLoop(from: NestLoop): NestLoop {
  const newnode: NestLoop = makeNode(NestLoop, T_NestLoop);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.jointype = from.jointype;
  newnode.inner_unique = from.inner_unique;
  newnode.joinqual = copyObjectImpl(from.joinqual);
  newnode.nestParams = copyObjectImpl(from.nestParams);
  return newnode;
}

export function _copyNestLoopParam(from: NestLoopParam): NestLoopParam {
  const newnode: NestLoopParam = makeNode(NestLoopParam, T_NestLoopParam);
  newnode.paramno = from.paramno;
  newnode.paramval = copyObjectImpl(from.paramval);
  return newnode;
}

export function _copyMergeJoin(from: MergeJoin): MergeJoin {
  const newnode: MergeJoin = makeNode(MergeJoin, T_MergeJoin);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.jointype = from.jointype;
  newnode.inner_unique = from.inner_unique;
  newnode.joinqual = copyObjectImpl(from.joinqual);
  newnode.skip_mark_restore = from.skip_mark_restore;
  newnode.mergeclauses = copyObjectImpl(from.mergeclauses);
  {
    const _size: number = list_length(from.mergeclauses) * 4;
    if (_size > 0) {
      newnode.mergeFamilies = allocArr("u32", _size);
      copyNumbers(newnode.mergeFamilies, 0, from.mergeFamilies, 0, "u32", _size);
    }
  }
  {
    const _size: number = list_length(from.mergeclauses) * 4;
    if (_size > 0) {
      newnode.mergeCollations = allocArr("u32", _size);
      copyNumbers(newnode.mergeCollations, 0, from.mergeCollations, 0, "u32", _size);
    }
  }
  {
    const _size: number = list_length(from.mergeclauses) * 1;
    if (_size > 0) {
      newnode.mergeReversals = allocArr("bool", _size);
      copyAs(newnode.mergeReversals, "bool", from.mergeReversals, "bool", _size);
    }
  }
  {
    const _size: number = list_length(from.mergeclauses) * 1;
    if (_size > 0) {
      newnode.mergeNullsFirst = allocArr("bool", _size);
      copyAs(newnode.mergeNullsFirst, "bool", from.mergeNullsFirst, "bool", _size);
    }
  }
  return newnode;
}

export function _copyHashJoin(from: HashJoin): HashJoin {
  const newnode: HashJoin = makeNode(HashJoin, T_HashJoin);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.jointype = from.jointype;
  newnode.inner_unique = from.inner_unique;
  newnode.joinqual = copyObjectImpl(from.joinqual);
  newnode.hashclauses = copyObjectImpl(from.hashclauses);
  newnode.hashoperators = copyObjectImpl(from.hashoperators);
  newnode.hashcollations = copyObjectImpl(from.hashcollations);
  newnode.hashkeys = copyObjectImpl(from.hashkeys);
  return newnode;
}

export function _copyMaterial(from: Material): Material {
  const newnode: Material = makeNode(Material, T_Material);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  return newnode;
}

export function _copyMemoize(from: Memoize): Memoize {
  const newnode: Memoize = makeNode(Memoize, T_Memoize);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.numKeys = from.numKeys;
  {
    const _size: number = from.numKeys * 4;
    if (_size > 0) {
      newnode.hashOperators = allocArr("u32", _size);
      copyNumbers(newnode.hashOperators, 0, from.hashOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numKeys * 4;
    if (_size > 0) {
      newnode.collations = allocArr("u32", _size);
      copyNumbers(newnode.collations, 0, from.collations, 0, "u32", _size);
    }
  }
  newnode.param_exprs = copyObjectImpl(from.param_exprs);
  newnode.singlerow = from.singlerow;
  newnode.binary_mode = from.binary_mode;
  newnode.est_entries = from.est_entries;
  newnode.keyparamids = bms_copy(from.keyparamids);
  newnode.est_calls = from.est_calls;
  newnode.est_unique_keys = from.est_unique_keys;
  newnode.est_hit_ratio = from.est_hit_ratio;
  return newnode;
}

export function _copySort(from: Sort): Sort {
  const newnode: Sort = makeNode(Sort, T_Sort);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.numCols = from.numCols;
  {
    const _size: number = from.numCols * 2;
    if (_size > 0) {
      newnode.sortColIdx = allocArr("i16", _size);
      copyNumbers(newnode.sortColIdx, 0, from.sortColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.sortOperators = allocArr("u32", _size);
      copyNumbers(newnode.sortOperators, 0, from.sortOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.collations = allocArr("u32", _size);
      copyNumbers(newnode.collations, 0, from.collations, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 1;
    if (_size > 0) {
      newnode.nullsFirst = allocArr("bool", _size);
      copyAs(newnode.nullsFirst, "bool", from.nullsFirst, "bool", _size);
    }
  }
  return newnode;
}

export function _copyIncrementalSort(from: IncrementalSort): IncrementalSort {
  const newnode: IncrementalSort = makeNode(IncrementalSort, T_IncrementalSort);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.numCols = from.numCols;
  {
    const _size: number = from.numCols * 2;
    if (_size > 0) {
      newnode.sortColIdx = allocArr("i16", _size);
      copyNumbers(newnode.sortColIdx, 0, from.sortColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.sortOperators = allocArr("u32", _size);
      copyNumbers(newnode.sortOperators, 0, from.sortOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.collations = allocArr("u32", _size);
      copyNumbers(newnode.collations, 0, from.collations, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 1;
    if (_size > 0) {
      newnode.nullsFirst = allocArr("bool", _size);
      copyAs(newnode.nullsFirst, "bool", from.nullsFirst, "bool", _size);
    }
  }
  newnode.nPresortedCols = from.nPresortedCols;
  return newnode;
}

export function _copyGroup(from: Group): Group {
  const newnode: Group = makeNode(Group, T_Group);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.numCols = from.numCols;
  {
    const _size: number = from.numCols * 2;
    if (_size > 0) {
      newnode.grpColIdx = allocArr("i16", _size);
      copyNumbers(newnode.grpColIdx, 0, from.grpColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.grpOperators = allocArr("u32", _size);
      copyNumbers(newnode.grpOperators, 0, from.grpOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.grpCollations = allocArr("u32", _size);
      copyNumbers(newnode.grpCollations, 0, from.grpCollations, 0, "u32", _size);
    }
  }
  return newnode;
}

export function _copyAgg(from: Agg): Agg {
  const newnode: Agg = makeNode(Agg, T_Agg);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.aggstrategy = from.aggstrategy;
  newnode.aggsplit = from.aggsplit;
  newnode.numCols = from.numCols;
  {
    const _size: number = from.numCols * 2;
    if (_size > 0) {
      newnode.grpColIdx = allocArr("i16", _size);
      copyNumbers(newnode.grpColIdx, 0, from.grpColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.grpOperators = allocArr("u32", _size);
      copyNumbers(newnode.grpOperators, 0, from.grpOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.grpCollations = allocArr("u32", _size);
      copyNumbers(newnode.grpCollations, 0, from.grpCollations, 0, "u32", _size);
    }
  }
  newnode.numGroups = from.numGroups;
  newnode.transitionSpace = from.transitionSpace;
  newnode.aggParams = bms_copy(from.aggParams);
  newnode.groupingSets = copyObjectImpl(from.groupingSets);
  newnode.chain = copyObjectImpl(from.chain);
  return newnode;
}

export function _copyWindowAgg(from: WindowAgg): WindowAgg {
  const newnode: WindowAgg = makeNode(WindowAgg, T_WindowAgg);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.winname = from.winname ? pstrdup(from.winname) : null;
  newnode.winref = from.winref;
  newnode.partNumCols = from.partNumCols;
  {
    const _size: number = from.partNumCols * 2;
    if (_size > 0) {
      newnode.partColIdx = allocArr("i16", _size);
      copyNumbers(newnode.partColIdx, 0, from.partColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.partNumCols * 4;
    if (_size > 0) {
      newnode.partOperators = allocArr("u32", _size);
      copyNumbers(newnode.partOperators, 0, from.partOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.partNumCols * 4;
    if (_size > 0) {
      newnode.partCollations = allocArr("u32", _size);
      copyNumbers(newnode.partCollations, 0, from.partCollations, 0, "u32", _size);
    }
  }
  newnode.ordNumCols = from.ordNumCols;
  {
    const _size: number = from.ordNumCols * 2;
    if (_size > 0) {
      newnode.ordColIdx = allocArr("i16", _size);
      copyNumbers(newnode.ordColIdx, 0, from.ordColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.ordNumCols * 4;
    if (_size > 0) {
      newnode.ordOperators = allocArr("u32", _size);
      copyNumbers(newnode.ordOperators, 0, from.ordOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.ordNumCols * 4;
    if (_size > 0) {
      newnode.ordCollations = allocArr("u32", _size);
      copyNumbers(newnode.ordCollations, 0, from.ordCollations, 0, "u32", _size);
    }
  }
  newnode.frameOptions = from.frameOptions;
  newnode.startOffset = copyObjectImpl(from.startOffset);
  newnode.endOffset = copyObjectImpl(from.endOffset);
  newnode.runCondition = copyObjectImpl(from.runCondition);
  newnode.runConditionOrig = copyObjectImpl(from.runConditionOrig);
  newnode.startInRangeFunc = from.startInRangeFunc;
  newnode.endInRangeFunc = from.endInRangeFunc;
  newnode.inRangeColl = from.inRangeColl;
  newnode.inRangeAsc = from.inRangeAsc;
  newnode.inRangeNullsFirst = from.inRangeNullsFirst;
  newnode.topWindow = from.topWindow;
  return newnode;
}

export function _copyUnique(from: Unique): Unique {
  const newnode: Unique = makeNode(Unique, T_Unique);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.numCols = from.numCols;
  {
    const _size: number = from.numCols * 2;
    if (_size > 0) {
      newnode.uniqColIdx = allocArr("i16", _size);
      copyNumbers(newnode.uniqColIdx, 0, from.uniqColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.uniqOperators = allocArr("u32", _size);
      copyNumbers(newnode.uniqOperators, 0, from.uniqOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.uniqCollations = allocArr("u32", _size);
      copyNumbers(newnode.uniqCollations, 0, from.uniqCollations, 0, "u32", _size);
    }
  }
  return newnode;
}

export function _copyGather(from: Gather): Gather {
  const newnode: Gather = makeNode(Gather, T_Gather);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.num_workers = from.num_workers;
  newnode.rescan_param = from.rescan_param;
  newnode.single_copy = from.single_copy;
  newnode.invisible = from.invisible;
  newnode.initParam = bms_copy(from.initParam);
  return newnode;
}

export function _copyGatherMerge(from: GatherMerge): GatherMerge {
  const newnode: GatherMerge = makeNode(GatherMerge, T_GatherMerge);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.num_workers = from.num_workers;
  newnode.rescan_param = from.rescan_param;
  newnode.numCols = from.numCols;
  {
    const _size: number = from.numCols * 2;
    if (_size > 0) {
      newnode.sortColIdx = allocArr("i16", _size);
      copyNumbers(newnode.sortColIdx, 0, from.sortColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.sortOperators = allocArr("u32", _size);
      copyNumbers(newnode.sortOperators, 0, from.sortOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.collations = allocArr("u32", _size);
      copyNumbers(newnode.collations, 0, from.collations, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 1;
    if (_size > 0) {
      newnode.nullsFirst = allocArr("bool", _size);
      copyAs(newnode.nullsFirst, "bool", from.nullsFirst, "bool", _size);
    }
  }
  newnode.initParam = bms_copy(from.initParam);
  return newnode;
}

export function _copyHash(from: Hash): Hash {
  const newnode: Hash = makeNode(Hash, T_Hash);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.hashkeys = copyObjectImpl(from.hashkeys);
  newnode.skewTable = from.skewTable;
  newnode.skewColumn = from.skewColumn;
  newnode.skewInherit = from.skewInherit;
  newnode.rows_total = from.rows_total;
  return newnode;
}

export function _copySetOp(from: SetOp): SetOp {
  const newnode: SetOp = makeNode(SetOp, T_SetOp);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.cmd = from.cmd;
  newnode.strategy = from.strategy;
  newnode.numCols = from.numCols;
  {
    const _size: number = from.numCols * 2;
    if (_size > 0) {
      newnode.cmpColIdx = allocArr("i16", _size);
      copyNumbers(newnode.cmpColIdx, 0, from.cmpColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.cmpOperators = allocArr("u32", _size);
      copyNumbers(newnode.cmpOperators, 0, from.cmpOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 4;
    if (_size > 0) {
      newnode.cmpCollations = allocArr("u32", _size);
      copyNumbers(newnode.cmpCollations, 0, from.cmpCollations, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.numCols * 1;
    if (_size > 0) {
      newnode.cmpNullsFirst = allocArr("bool", _size);
      copyAs(newnode.cmpNullsFirst, "bool", from.cmpNullsFirst, "bool", _size);
    }
  }
  newnode.numGroups = from.numGroups;
  return newnode;
}

export function _copyLockRows(from: LockRows): LockRows {
  const newnode: LockRows = makeNode(LockRows, T_LockRows);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.rowMarks = copyObjectImpl(from.rowMarks);
  newnode.epqParam = from.epqParam;
  return newnode;
}

export function _copyLimit(from: Limit): Limit {
  const newnode: Limit = makeNode(Limit, T_Limit);
  newnode.disabled_nodes = from.disabled_nodes;
  newnode.startup_cost = from.startup_cost;
  newnode.total_cost = from.total_cost;
  newnode.plan_rows = from.plan_rows;
  newnode.plan_width = from.plan_width;
  newnode.parallel_aware = from.parallel_aware;
  newnode.parallel_safe = from.parallel_safe;
  newnode.async_capable = from.async_capable;
  newnode.plan_node_id = from.plan_node_id;
  newnode.targetlist = copyObjectImpl(from.targetlist);
  newnode.qual = copyObjectImpl(from.qual);
  newnode.lefttree = copyObjectImpl(from.lefttree);
  newnode.righttree = copyObjectImpl(from.righttree);
  newnode.initPlan = copyObjectImpl(from.initPlan);
  newnode.extParam = bms_copy(from.extParam);
  newnode.allParam = bms_copy(from.allParam);
  newnode.limitOffset = copyObjectImpl(from.limitOffset);
  newnode.limitCount = copyObjectImpl(from.limitCount);
  newnode.limitOption = from.limitOption;
  newnode.uniqNumCols = from.uniqNumCols;
  {
    const _size: number = from.uniqNumCols * 2;
    if (_size > 0) {
      newnode.uniqColIdx = allocArr("i16", _size);
      copyNumbers(newnode.uniqColIdx, 0, from.uniqColIdx, 0, "i16", _size);
    }
  }
  {
    const _size: number = from.uniqNumCols * 4;
    if (_size > 0) {
      newnode.uniqOperators = allocArr("u32", _size);
      copyNumbers(newnode.uniqOperators, 0, from.uniqOperators, 0, "u32", _size);
    }
  }
  {
    const _size: number = from.uniqNumCols * 4;
    if (_size > 0) {
      newnode.uniqCollations = allocArr("u32", _size);
      copyNumbers(newnode.uniqCollations, 0, from.uniqCollations, 0, "u32", _size);
    }
  }
  return newnode;
}

export function _copyPlanRowMark(from: PlanRowMark): PlanRowMark {
  const newnode: PlanRowMark = makeNode(PlanRowMark, T_PlanRowMark);
  newnode.rti = from.rti;
  newnode.prti = from.prti;
  newnode.rowmarkId = from.rowmarkId;
  newnode.markType = from.markType;
  newnode.allMarkTypes = from.allMarkTypes;
  newnode.strength = from.strength;
  newnode.waitPolicy = from.waitPolicy;
  newnode.isParent = from.isParent;
  return newnode;
}

export function _copyPartitionPruneInfo(from: PartitionPruneInfo): PartitionPruneInfo {
  const newnode: PartitionPruneInfo = makeNode(PartitionPruneInfo, T_PartitionPruneInfo);
  newnode.relids = bms_copy(from.relids);
  newnode.prune_infos = copyObjectImpl(from.prune_infos);
  newnode.other_subplans = bms_copy(from.other_subplans);
  return newnode;
}

export function _copyPartitionedRelPruneInfo(from: PartitionedRelPruneInfo): PartitionedRelPruneInfo {
  const newnode: PartitionedRelPruneInfo = makeNode(PartitionedRelPruneInfo, T_PartitionedRelPruneInfo);
  newnode.rtindex = from.rtindex;
  newnode.present_parts = bms_copy(from.present_parts);
  newnode.nparts = from.nparts;
  {
    const _size: number = from.nparts * 4;
    if (_size > 0) {
      newnode.subplan_map = allocArr("i32", _size);
      copyNumbers(newnode.subplan_map, 0, from.subplan_map, 0, "i32", _size);
    }
  }
  {
    const _size: number = from.nparts * 4;
    if (_size > 0) {
      newnode.subpart_map = allocArr("i32", _size);
      copyNumbers(newnode.subpart_map, 0, from.subpart_map, 0, "i32", _size);
    }
  }
  {
    const _size: number = from.nparts * 4;
    if (_size > 0) {
      newnode.leafpart_rti_map = allocArr("i32", _size);
      copyNumbers(newnode.leafpart_rti_map, 0, from.leafpart_rti_map, 0, "i32", _size);
    }
  }
  {
    const _size: number = from.nparts * 4;
    if (_size > 0) {
      newnode.relid_map = allocArr("u32", _size);
      copyNumbers(newnode.relid_map, 0, from.relid_map, 0, "u32", _size);
    }
  }
  newnode.initial_pruning_steps = copyObjectImpl(from.initial_pruning_steps);
  newnode.exec_pruning_steps = copyObjectImpl(from.exec_pruning_steps);
  newnode.execparamids = bms_copy(from.execparamids);
  return newnode;
}

export function _copyPartitionPruneStepOp(from: PartitionPruneStepOp): PartitionPruneStepOp {
  const newnode: PartitionPruneStepOp = makeNode(PartitionPruneStepOp, T_PartitionPruneStepOp);
  newnode.step_id = from.step_id;
  newnode.opstrategy = from.opstrategy;
  newnode.exprs = copyObjectImpl(from.exprs);
  newnode.cmpfns = copyObjectImpl(from.cmpfns);
  newnode.nullkeys = bms_copy(from.nullkeys);
  return newnode;
}

export function _copyPartitionPruneStepCombine(from: PartitionPruneStepCombine): PartitionPruneStepCombine {
  const newnode: PartitionPruneStepCombine = makeNode(PartitionPruneStepCombine, T_PartitionPruneStepCombine);
  newnode.step_id = from.step_id;
  newnode.combineOp = from.combineOp;
  newnode.source_stepids = copyObjectImpl(from.source_stepids);
  return newnode;
}

export function _copyPlanInvalItem(from: PlanInvalItem): PlanInvalItem {
  const newnode: PlanInvalItem = makeNode(PlanInvalItem, T_PlanInvalItem);
  newnode.cacheId = from.cacheId;
  newnode.hashValue = from.hashValue;
  return newnode;
}

export function _copySubPlanRTInfo(from: SubPlanRTInfo): SubPlanRTInfo {
  const newnode: SubPlanRTInfo = makeNode(SubPlanRTInfo, T_SubPlanRTInfo);
  newnode.plan_name = from.plan_name ? pstrdup(from.plan_name) : null;
  newnode.rtoffset = from.rtoffset;
  newnode.dummy = from.dummy;
  return newnode;
}

export function _copyElidedNode(from: ElidedNode): ElidedNode {
  const newnode: ElidedNode = makeNode(ElidedNode, T_ElidedNode);
  newnode.plan_node_id = from.plan_node_id;
  newnode.elided_type = from.elided_type;
  newnode.relids = bms_copy(from.relids);
  newnode.child_append_relid_sets = copyObjectImpl(from.child_append_relid_sets);
  return newnode;
}

export function _copyInteger(from: Integer): Integer {
  const newnode: Integer = makeNode(Integer, T_Integer);
  newnode.ival = from.ival;
  return newnode;
}

export function _copyFloat(from: Float): Float {
  const newnode: Float = makeNode(Float, T_Float);
  newnode.fval = from.fval ? pstrdup(from.fval) : null;
  return newnode;
}

export function _copyBoolean(from: Boolean): Boolean {
  const newnode: Boolean = makeNode(Boolean, T_Boolean);
  newnode.boolval = from.boolval;
  return newnode;
}

export function _copyString(from: String): String {
  const newnode: String = makeNode(String, T_String);
  newnode.sval = from.sval ? pstrdup(from.sval) : null;
  return newnode;
}

export function _copyBitString(from: BitString): BitString {
  const newnode: BitString = makeNode(BitString, T_BitString);
  newnode.bsval = from.bsval ? pstrdup(from.bsval) : null;
  return newnode;
}

export function _copyForeignKeyCacheInfo(from: ForeignKeyCacheInfo): ForeignKeyCacheInfo {
  const newnode: ForeignKeyCacheInfo = makeNode(ForeignKeyCacheInfo, T_ForeignKeyCacheInfo);
  newnode.conoid = from.conoid;
  newnode.conrelid = from.conrelid;
  newnode.confrelid = from.confrelid;
  newnode.nkeys = from.nkeys;
  newnode.conenforced = from.conenforced;
  copyNumbers(newnode.conkey, 0, from.conkey, 0, "i16", 64);
  copyNumbers(newnode.confkey, 0, from.confkey, 0, "i16", 64);
  copyNumbers(newnode.conpfeqop, 0, from.conpfeqop, 0, "u32", 128);
  return newnode;
}

// Macros to simplify copying of different kinds of fields.  Use these
// wherever possible to reduce the chance for silly typos.  Note that these
// hard-wire the convention that the local variables in a Copy routine are
// named 'newnode' and 'from'.

// Copy a simple scalar field (int, float, bool, enum, etc)

// Copy a field that is a pointer to some kind of Node or Node tree

// Copy a field that is a pointer to a Bitmapset

// Copy a field that is a pointer to a C string, or perhaps NULL

// Copy a field that is an inline array

// Copy a field that is a pointer to a simple palloc'd object of size sz

// Copy a parse location field (for Copy, this is same as scalar case)

/** Support functions for nodes with custom_copy_equal attribute */
export function _copyConst(from: Const): Const {
  const newnode: Const = makeNode(Const, T_Const);
  newnode.consttype = from.consttype;
  newnode.consttypmod = from.consttypmod;
  newnode.constcollid = from.constcollid;
  newnode.constlen = from.constlen;
  if (from.constbyval || from.constisnull) {
    // passed by value so just copy the datum. Also, don't try to copy
    // struct when value is null!
    newnode.constvalue = from.constvalue;
  } else {
    // passed by reference.  We need a palloc'd copy.
    newnode.constvalue = datumCopy(from.constvalue, from.constbyval, from.constlen);
  }
  newnode.constisnull = from.constisnull;
  newnode.constbyval = from.constbyval;
  newnode.location = from.location;
  return newnode;
}

export function _copyA_Const(from: A_Const): A_Const {
  const newnode: A_Const = makeNode(A_Const, T_A_Const);
  newnode.isnull = from.isnull;
  if (!from.isnull) {
    // This part must duplicate other _copy*() functions.
    newnode.val.type = from.val.type;
    switch ((from.val as any as Node).type) {
      case T_Integer:
        newnode.val.ival = from.val.ival;
        break;
      case T_Float:
        newnode.val.fval = from.val.fval ? pstrdup(from.val.fval) : null;
        break;
      case T_Boolean:
        newnode.val.boolval = from.val.boolval;
        break;
      case T_String:
        newnode.val.sval = from.val.sval ? pstrdup(from.val.sval) : null;
        break;
      case T_BitString:
        newnode.val.bsval = from.val.bsval ? pstrdup(from.val.bsval) : null;
        break;
      default:
        throw elog(21, $c, 135, '_copyA_Const')("unrecognized node type: %d", (from.val as any as Node).type | 0);
        break;
    }
  }
  newnode.location = from.location;
  return newnode;
}

export function _copyExtensibleNode(from: ExtensibleNode): ExtensibleNode {
  let newnode: ExtensibleNode = null;
  let methods: ExtensibleNodeMethods = null;
  methods = GetExtensibleNodeMethods(from.extnodename, false);
  newnode = newNode(methods.node_size, T_ExtensibleNode) as any as ExtensibleNode;
  newnode.extnodename = from.extnodename ? pstrdup(from.extnodename) : null;
  // copy the private fields
  methods.nodeCopy(newnode, from);
  return newnode;
}

export function _copyBitmapset(from: Bitmapset): Bitmapset {
  return bms_copy(from);
}

/**
 * copyObjectImpl -- implementation of copyObject(); see nodes/nodes.h
 *
 * Create a copy of a Node tree or list.  This is a "deep" copy: all
 * substructure is copied too, recursively.
 */
export function copyObjectImpl(from: any): any {
  let retval: any = null;
  if (from === null) {
    return null;
  }
  // Guard against stack overflow due to overly complex expressions
  check_stack_depth();
  switch (from.type) {
    case T_Alias:
      retval = _copyAlias(from);
      break;
    case T_RangeVar:
      retval = _copyRangeVar(from);
      break;
    case T_TableFunc:
      retval = _copyTableFunc(from);
      break;
    case T_IntoClause:
      retval = _copyIntoClause(from);
      break;
    case T_Var:
      retval = _copyVar(from);
      break;
    case T_Const:
      retval = _copyConst(from);
      break;
    case T_Param:
      retval = _copyParam(from);
      break;
    case T_Aggref:
      retval = _copyAggref(from);
      break;
    case T_GroupingFunc:
      retval = _copyGroupingFunc(from);
      break;
    case T_WindowFunc:
      retval = _copyWindowFunc(from);
      break;
    case T_WindowFuncRunCondition:
      retval = _copyWindowFuncRunCondition(from);
      break;
    case T_MergeSupportFunc:
      retval = _copyMergeSupportFunc(from);
      break;
    case T_SubscriptingRef:
      retval = _copySubscriptingRef(from);
      break;
    case T_FuncExpr:
      retval = _copyFuncExpr(from);
      break;
    case T_NamedArgExpr:
      retval = _copyNamedArgExpr(from);
      break;
    case T_OpExpr:
      retval = _copyOpExpr(from);
      break;
    case T_DistinctExpr:
      retval = _copyDistinctExpr(from);
      break;
    case T_NullIfExpr:
      retval = _copyNullIfExpr(from);
      break;
    case T_ScalarArrayOpExpr:
      retval = _copyScalarArrayOpExpr(from);
      break;
    case T_BoolExpr:
      retval = _copyBoolExpr(from);
      break;
    case T_SubLink:
      retval = _copySubLink(from);
      break;
    case T_SubPlan:
      retval = _copySubPlan(from);
      break;
    case T_AlternativeSubPlan:
      retval = _copyAlternativeSubPlan(from);
      break;
    case T_FieldSelect:
      retval = _copyFieldSelect(from);
      break;
    case T_FieldStore:
      retval = _copyFieldStore(from);
      break;
    case T_RelabelType:
      retval = _copyRelabelType(from);
      break;
    case T_CoerceViaIO:
      retval = _copyCoerceViaIO(from);
      break;
    case T_ArrayCoerceExpr:
      retval = _copyArrayCoerceExpr(from);
      break;
    case T_ConvertRowtypeExpr:
      retval = _copyConvertRowtypeExpr(from);
      break;
    case T_CollateExpr:
      retval = _copyCollateExpr(from);
      break;
    case T_CaseExpr:
      retval = _copyCaseExpr(from);
      break;
    case T_CaseWhen:
      retval = _copyCaseWhen(from);
      break;
    case T_CaseTestExpr:
      retval = _copyCaseTestExpr(from);
      break;
    case T_ArrayExpr:
      retval = _copyArrayExpr(from);
      break;
    case T_RowExpr:
      retval = _copyRowExpr(from);
      break;
    case T_RowCompareExpr:
      retval = _copyRowCompareExpr(from);
      break;
    case T_CoalesceExpr:
      retval = _copyCoalesceExpr(from);
      break;
    case T_MinMaxExpr:
      retval = _copyMinMaxExpr(from);
      break;
    case T_SQLValueFunction:
      retval = _copySQLValueFunction(from);
      break;
    case T_XmlExpr:
      retval = _copyXmlExpr(from);
      break;
    case T_JsonFormat:
      retval = _copyJsonFormat(from);
      break;
    case T_JsonReturning:
      retval = _copyJsonReturning(from);
      break;
    case T_JsonValueExpr:
      retval = _copyJsonValueExpr(from);
      break;
    case T_JsonConstructorExpr:
      retval = _copyJsonConstructorExpr(from);
      break;
    case T_JsonIsPredicate:
      retval = _copyJsonIsPredicate(from);
      break;
    case T_JsonBehavior:
      retval = _copyJsonBehavior(from);
      break;
    case T_JsonExpr:
      retval = _copyJsonExpr(from);
      break;
    case T_JsonTablePath:
      retval = _copyJsonTablePath(from);
      break;
    case T_JsonTablePathScan:
      retval = _copyJsonTablePathScan(from);
      break;
    case T_JsonTableSiblingJoin:
      retval = _copyJsonTableSiblingJoin(from);
      break;
    case T_NullTest:
      retval = _copyNullTest(from);
      break;
    case T_BooleanTest:
      retval = _copyBooleanTest(from);
      break;
    case T_MergeAction:
      retval = _copyMergeAction(from);
      break;
    case T_CoerceToDomain:
      retval = _copyCoerceToDomain(from);
      break;
    case T_CoerceToDomainValue:
      retval = _copyCoerceToDomainValue(from);
      break;
    case T_SetToDefault:
      retval = _copySetToDefault(from);
      break;
    case T_CurrentOfExpr:
      retval = _copyCurrentOfExpr(from);
      break;
    case T_NextValueExpr:
      retval = _copyNextValueExpr(from);
      break;
    case T_InferenceElem:
      retval = _copyInferenceElem(from);
      break;
    case T_ReturningExpr:
      // Lists of integers, OIDs and XIDs don't need to be deep-copied,
      // so we perform a shallow copy via list_copy()
      retval = _copyReturningExpr(from);
      break;
    case T_TargetEntry:
      retval = _copyTargetEntry(from);
      break;
    case T_RangeTblRef:
      retval = _copyRangeTblRef(from);
      break;
    case T_JoinExpr:
      retval = _copyJoinExpr(from);
      break;
    case T_FromExpr: // keep compiler quiet
      retval = _copyFromExpr(from);
      break;
    case T_OnConflictExpr:
      retval = _copyOnConflictExpr(from);
      break;
    case T_Query:
      retval = _copyQuery(from);
      break;
    case T_TypeName:
      retval = _copyTypeName(from);
      break;
    case T_ColumnRef:
      retval = _copyColumnRef(from);
      break;
    case T_ParamRef:
      retval = _copyParamRef(from);
      break;
    case T_A_Expr:
      retval = _copyA_Expr(from);
      break;
    case T_A_Const:
      retval = _copyA_Const(from);
      break;
    case T_TypeCast:
      retval = _copyTypeCast(from);
      break;
    case T_CollateClause:
      retval = _copyCollateClause(from);
      break;
    case T_RoleSpec:
      retval = _copyRoleSpec(from);
      break;
    case T_FuncCall:
      retval = _copyFuncCall(from);
      break;
    case T_A_Star:
      retval = _copyA_Star(from);
      break;
    case T_A_Indices:
      retval = _copyA_Indices(from);
      break;
    case T_A_Indirection:
      retval = _copyA_Indirection(from);
      break;
    case T_A_ArrayExpr:
      retval = _copyA_ArrayExpr(from);
      break;
    case T_ResTarget:
      retval = _copyResTarget(from);
      break;
    case T_MultiAssignRef:
      retval = _copyMultiAssignRef(from);
      break;
    case T_SortBy:
      retval = _copySortBy(from);
      break;
    case T_WindowDef:
      retval = _copyWindowDef(from);
      break;
    case T_RangeSubselect:
      retval = _copyRangeSubselect(from);
      break;
    case T_RangeFunction:
      retval = _copyRangeFunction(from);
      break;
    case T_RangeTableFunc:
      retval = _copyRangeTableFunc(from);
      break;
    case T_RangeTableFuncCol:
      retval = _copyRangeTableFuncCol(from);
      break;
    case T_RangeTableSample:
      retval = _copyRangeTableSample(from);
      break;
    case T_ColumnDef:
      retval = _copyColumnDef(from);
      break;
    case T_TableLikeClause:
      retval = _copyTableLikeClause(from);
      break;
    case T_IndexElem:
      retval = _copyIndexElem(from);
      break;
    case T_DefElem:
      retval = _copyDefElem(from);
      break;
    case T_LockingClause:
      retval = _copyLockingClause(from);
      break;
    case T_XmlSerialize:
      retval = _copyXmlSerialize(from);
      break;
    case T_PartitionElem:
      retval = _copyPartitionElem(from);
      break;
    case T_PartitionSpec:
      retval = _copyPartitionSpec(from);
      break;
    case T_PartitionBoundSpec:
      retval = _copyPartitionBoundSpec(from);
      break;
    case T_PartitionRangeDatum:
      retval = _copyPartitionRangeDatum(from);
      break;
    case T_PartitionCmd:
      retval = _copyPartitionCmd(from);
      break;
    case T_RangeTblEntry:
      retval = _copyRangeTblEntry(from);
      break;
    case T_RTEPermissionInfo:
      retval = _copyRTEPermissionInfo(from);
      break;
    case T_RangeTblFunction:
      retval = _copyRangeTblFunction(from);
      break;
    case T_TableSampleClause:
      retval = _copyTableSampleClause(from);
      break;
    case T_WithCheckOption:
      retval = _copyWithCheckOption(from);
      break;
    case T_SortGroupClause:
      retval = _copySortGroupClause(from);
      break;
    case T_GroupingSet:
      retval = _copyGroupingSet(from);
      break;
    case T_WindowClause:
      retval = _copyWindowClause(from);
      break;
    case T_RowMarkClause:
      retval = _copyRowMarkClause(from);
      break;
    case T_WithClause:
      retval = _copyWithClause(from);
      break;
    case T_InferClause:
      retval = _copyInferClause(from);
      break;
    case T_OnConflictClause:
      retval = _copyOnConflictClause(from);
      break;
    case T_CTESearchClause:
      retval = _copyCTESearchClause(from);
      break;
    case T_CTECycleClause:
      retval = _copyCTECycleClause(from);
      break;
    case T_CommonTableExpr:
      retval = _copyCommonTableExpr(from);
      break;
    case T_MergeWhenClause:
      retval = _copyMergeWhenClause(from);
      break;
    case T_ReturningOption:
      retval = _copyReturningOption(from);
      break;
    case T_ReturningClause:
      retval = _copyReturningClause(from);
      break;
    case T_TriggerTransition:
      retval = _copyTriggerTransition(from);
      break;
    case T_JsonOutput:
      retval = _copyJsonOutput(from);
      break;
    case T_JsonArgument:
      retval = _copyJsonArgument(from);
      break;
    case T_JsonFuncExpr:
      retval = _copyJsonFuncExpr(from);
      break;
    case T_JsonTablePathSpec:
      retval = _copyJsonTablePathSpec(from);
      break;
    case T_JsonTable:
      retval = _copyJsonTable(from);
      break;
    case T_JsonTableColumn:
      retval = _copyJsonTableColumn(from);
      break;
    case T_JsonKeyValue:
      retval = _copyJsonKeyValue(from);
      break;
    case T_JsonParseExpr:
      retval = _copyJsonParseExpr(from);
      break;
    case T_JsonScalarExpr:
      retval = _copyJsonScalarExpr(from);
      break;
    case T_JsonSerializeExpr:
      retval = _copyJsonSerializeExpr(from);
      break;
    case T_JsonObjectConstructor:
      retval = _copyJsonObjectConstructor(from);
      break;
    case T_JsonArrayConstructor:
      retval = _copyJsonArrayConstructor(from);
      break;
    case T_JsonArrayQueryConstructor:
      retval = _copyJsonArrayQueryConstructor(from);
      break;
    case T_JsonAggConstructor:
      retval = _copyJsonAggConstructor(from);
      break;
    case T_JsonObjectAgg:
      retval = _copyJsonObjectAgg(from);
      break;
    case T_JsonArrayAgg:
      retval = _copyJsonArrayAgg(from);
      break;
    case T_RawStmt:
      retval = _copyRawStmt(from);
      break;
    case T_InsertStmt:
      retval = _copyInsertStmt(from);
      break;
    case T_DeleteStmt:
      retval = _copyDeleteStmt(from);
      break;
    case T_UpdateStmt:
      retval = _copyUpdateStmt(from);
      break;
    case T_MergeStmt:
      retval = _copyMergeStmt(from);
      break;
    case T_SelectStmt:
      retval = _copySelectStmt(from);
      break;
    case T_SetOperationStmt:
      retval = _copySetOperationStmt(from);
      break;
    case T_ReturnStmt:
      retval = _copyReturnStmt(from);
      break;
    case T_PLAssignStmt:
      retval = _copyPLAssignStmt(from);
      break;
    case T_CreateSchemaStmt:
      retval = _copyCreateSchemaStmt(from);
      break;
    case T_AlterTableStmt:
      retval = _copyAlterTableStmt(from);
      break;
    case T_AlterTableCmd:
      retval = _copyAlterTableCmd(from);
      break;
    case T_ATAlterConstraint:
      retval = _copyATAlterConstraint(from);
      break;
    case T_ReplicaIdentityStmt:
      retval = _copyReplicaIdentityStmt(from);
      break;
    case T_AlterCollationStmt:
      retval = _copyAlterCollationStmt(from);
      break;
    case T_AlterDomainStmt:
      retval = _copyAlterDomainStmt(from);
      break;
    case T_GrantStmt:
      retval = _copyGrantStmt(from);
      break;
    case T_ObjectWithArgs:
      retval = _copyObjectWithArgs(from);
      break;
    case T_AccessPriv:
      retval = _copyAccessPriv(from);
      break;
    case T_GrantRoleStmt:
      retval = _copyGrantRoleStmt(from);
      break;
    case T_AlterDefaultPrivilegesStmt:
      retval = _copyAlterDefaultPrivilegesStmt(from);
      break;
    case T_CopyStmt:
      retval = _copyCopyStmt(from);
      break;
    case T_VariableSetStmt:
      retval = _copyVariableSetStmt(from);
      break;
    case T_VariableShowStmt:
      retval = _copyVariableShowStmt(from);
      break;
    case T_CreateStmt:
      retval = _copyCreateStmt(from);
      break;
    case T_Constraint:
      retval = _copyConstraint(from);
      break;
    case T_CreateTableSpaceStmt:
      retval = _copyCreateTableSpaceStmt(from);
      break;
    case T_DropTableSpaceStmt:
      retval = _copyDropTableSpaceStmt(from);
      break;
    case T_AlterTableSpaceOptionsStmt:
      retval = _copyAlterTableSpaceOptionsStmt(from);
      break;
    case T_AlterTableMoveAllStmt:
      retval = _copyAlterTableMoveAllStmt(from);
      break;
    case T_CreateExtensionStmt:
      retval = _copyCreateExtensionStmt(from);
      break;
    case T_AlterExtensionStmt:
      retval = _copyAlterExtensionStmt(from);
      break;
    case T_AlterExtensionContentsStmt:
      retval = _copyAlterExtensionContentsStmt(from);
      break;
    case T_CreateFdwStmt:
      retval = _copyCreateFdwStmt(from);
      break;
    case T_AlterFdwStmt:
      retval = _copyAlterFdwStmt(from);
      break;
    case T_CreateForeignServerStmt:
      retval = _copyCreateForeignServerStmt(from);
      break;
    case T_AlterForeignServerStmt:
      retval = _copyAlterForeignServerStmt(from);
      break;
    case T_CreateForeignTableStmt:
      retval = _copyCreateForeignTableStmt(from);
      break;
    case T_CreateUserMappingStmt:
      retval = _copyCreateUserMappingStmt(from);
      break;
    case T_AlterUserMappingStmt:
      retval = _copyAlterUserMappingStmt(from);
      break;
    case T_DropUserMappingStmt:
      retval = _copyDropUserMappingStmt(from);
      break;
    case T_ImportForeignSchemaStmt:
      retval = _copyImportForeignSchemaStmt(from);
      break;
    case T_CreatePolicyStmt:
      retval = _copyCreatePolicyStmt(from);
      break;
    case T_AlterPolicyStmt:
      retval = _copyAlterPolicyStmt(from);
      break;
    case T_CreateAmStmt:
      retval = _copyCreateAmStmt(from);
      break;
    case T_CreateTrigStmt:
      retval = _copyCreateTrigStmt(from);
      break;
    case T_CreateEventTrigStmt:
      retval = _copyCreateEventTrigStmt(from);
      break;
    case T_AlterEventTrigStmt:
      retval = _copyAlterEventTrigStmt(from);
      break;
    case T_CreatePLangStmt:
      retval = _copyCreatePLangStmt(from);
      break;
    case T_CreateRoleStmt:
      retval = _copyCreateRoleStmt(from);
      break;
    case T_AlterRoleStmt:
      retval = _copyAlterRoleStmt(from);
      break;
    case T_AlterRoleSetStmt:
      retval = _copyAlterRoleSetStmt(from);
      break;
    case T_DropRoleStmt:
      retval = _copyDropRoleStmt(from);
      break;
    case T_CreateSeqStmt:
      retval = _copyCreateSeqStmt(from);
      break;
    case T_AlterSeqStmt:
      retval = _copyAlterSeqStmt(from);
      break;
    case T_DefineStmt:
      retval = _copyDefineStmt(from);
      break;
    case T_CreateDomainStmt:
      retval = _copyCreateDomainStmt(from);
      break;
    case T_CreateOpClassStmt:
      retval = _copyCreateOpClassStmt(from);
      break;
    case T_CreateOpClassItem:
      retval = _copyCreateOpClassItem(from);
      break;
    case T_CreateOpFamilyStmt:
      retval = _copyCreateOpFamilyStmt(from);
      break;
    case T_AlterOpFamilyStmt:
      retval = _copyAlterOpFamilyStmt(from);
      break;
    case T_DropStmt:
      retval = _copyDropStmt(from);
      break;
    case T_TruncateStmt:
      retval = _copyTruncateStmt(from);
      break;
    case T_CommentStmt:
      retval = _copyCommentStmt(from);
      break;
    case T_SecLabelStmt:
      retval = _copySecLabelStmt(from);
      break;
    case T_DeclareCursorStmt:
      retval = _copyDeclareCursorStmt(from);
      break;
    case T_ClosePortalStmt:
      retval = _copyClosePortalStmt(from);
      break;
    case T_FetchStmt:
      retval = _copyFetchStmt(from);
      break;
    case T_IndexStmt:
      retval = _copyIndexStmt(from);
      break;
    case T_CreateStatsStmt:
      retval = _copyCreateStatsStmt(from);
      break;
    case T_StatsElem:
      retval = _copyStatsElem(from);
      break;
    case T_AlterStatsStmt:
      retval = _copyAlterStatsStmt(from);
      break;
    case T_CreateFunctionStmt:
      retval = _copyCreateFunctionStmt(from);
      break;
    case T_FunctionParameter:
      retval = _copyFunctionParameter(from);
      break;
    case T_AlterFunctionStmt:
      retval = _copyAlterFunctionStmt(from);
      break;
    case T_DoStmt:
      retval = _copyDoStmt(from);
      break;
    case T_CallStmt:
      retval = _copyCallStmt(from);
      break;
    case T_RenameStmt:
      retval = _copyRenameStmt(from);
      break;
    case T_AlterObjectDependsStmt:
      retval = _copyAlterObjectDependsStmt(from);
      break;
    case T_AlterObjectSchemaStmt:
      retval = _copyAlterObjectSchemaStmt(from);
      break;
    case T_AlterOwnerStmt:
      retval = _copyAlterOwnerStmt(from);
      break;
    case T_AlterOperatorStmt:
      retval = _copyAlterOperatorStmt(from);
      break;
    case T_AlterTypeStmt:
      retval = _copyAlterTypeStmt(from);
      break;
    case T_RuleStmt:
      retval = _copyRuleStmt(from);
      break;
    case T_NotifyStmt:
      retval = _copyNotifyStmt(from);
      break;
    case T_ListenStmt:
      retval = _copyListenStmt(from);
      break;
    case T_UnlistenStmt:
      retval = _copyUnlistenStmt(from);
      break;
    case T_TransactionStmt:
      retval = _copyTransactionStmt(from);
      break;
    case T_CompositeTypeStmt:
      retval = _copyCompositeTypeStmt(from);
      break;
    case T_CreateEnumStmt:
      retval = _copyCreateEnumStmt(from);
      break;
    case T_CreateRangeStmt:
      retval = _copyCreateRangeStmt(from);
      break;
    case T_AlterEnumStmt:
      retval = _copyAlterEnumStmt(from);
      break;
    case T_ViewStmt:
      retval = _copyViewStmt(from);
      break;
    case T_LoadStmt:
      retval = _copyLoadStmt(from);
      break;
    case T_CreatedbStmt:
      retval = _copyCreatedbStmt(from);
      break;
    case T_AlterDatabaseStmt:
      retval = _copyAlterDatabaseStmt(from);
      break;
    case T_AlterDatabaseRefreshCollStmt:
      retval = _copyAlterDatabaseRefreshCollStmt(from);
      break;
    case T_AlterDatabaseSetStmt:
      retval = _copyAlterDatabaseSetStmt(from);
      break;
    case T_DropdbStmt:
      retval = _copyDropdbStmt(from);
      break;
    case T_AlterSystemStmt:
      retval = _copyAlterSystemStmt(from);
      break;
    case T_VacuumStmt:
      retval = _copyVacuumStmt(from);
      break;
    case T_VacuumRelation:
      retval = _copyVacuumRelation(from);
      break;
    case T_RepackStmt:
      retval = _copyRepackStmt(from);
      break;
    case T_ExplainStmt:
      retval = _copyExplainStmt(from);
      break;
    case T_CreateTableAsStmt:
      retval = _copyCreateTableAsStmt(from);
      break;
    case T_RefreshMatViewStmt:
      retval = _copyRefreshMatViewStmt(from);
      break;
    case T_CheckPointStmt:
      retval = _copyCheckPointStmt(from);
      break;
    case T_DiscardStmt:
      retval = _copyDiscardStmt(from);
      break;
    case T_LockStmt:
      retval = _copyLockStmt(from);
      break;
    case T_ConstraintsSetStmt:
      retval = _copyConstraintsSetStmt(from);
      break;
    case T_ReindexStmt:
      retval = _copyReindexStmt(from);
      break;
    case T_CreateConversionStmt:
      retval = _copyCreateConversionStmt(from);
      break;
    case T_CreateCastStmt:
      retval = _copyCreateCastStmt(from);
      break;
    case T_CreateTransformStmt:
      retval = _copyCreateTransformStmt(from);
      break;
    case T_PrepareStmt:
      retval = _copyPrepareStmt(from);
      break;
    case T_ExecuteStmt:
      retval = _copyExecuteStmt(from);
      break;
    case T_DeallocateStmt:
      retval = _copyDeallocateStmt(from);
      break;
    case T_DropOwnedStmt:
      retval = _copyDropOwnedStmt(from);
      break;
    case T_ReassignOwnedStmt:
      retval = _copyReassignOwnedStmt(from);
      break;
    case T_AlterTSDictionaryStmt:
      retval = _copyAlterTSDictionaryStmt(from);
      break;
    case T_AlterTSConfigurationStmt:
      retval = _copyAlterTSConfigurationStmt(from);
      break;
    case T_PublicationTable:
      retval = _copyPublicationTable(from);
      break;
    case T_PublicationObjSpec:
      retval = _copyPublicationObjSpec(from);
      break;
    case T_PublicationAllObjSpec:
      retval = _copyPublicationAllObjSpec(from);
      break;
    case T_CreatePublicationStmt:
      retval = _copyCreatePublicationStmt(from);
      break;
    case T_AlterPublicationStmt:
      retval = _copyAlterPublicationStmt(from);
      break;
    case T_CreateSubscriptionStmt:
      retval = _copyCreateSubscriptionStmt(from);
      break;
    case T_AlterSubscriptionStmt:
      retval = _copyAlterSubscriptionStmt(from);
      break;
    case T_DropSubscriptionStmt:
      retval = _copyDropSubscriptionStmt(from);
      break;
    case T_WaitStmt:
      retval = _copyWaitStmt(from);
      break;
    case T_PathKey:
      retval = _copyPathKey(from);
      break;
    case T_GroupByOrdering:
      retval = _copyGroupByOrdering(from);
      break;
    case T_RestrictInfo:
      retval = _copyRestrictInfo(from);
      break;
    case T_PlaceHolderVar:
      retval = _copyPlaceHolderVar(from);
      break;
    case T_SpecialJoinInfo:
      retval = _copySpecialJoinInfo(from);
      break;
    case T_AppendRelInfo:
      retval = _copyAppendRelInfo(from);
      break;
    case T_PlaceHolderInfo:
      retval = _copyPlaceHolderInfo(from);
      break;
    case T_AggClauseInfo:
      retval = _copyAggClauseInfo(from);
      break;
    case T_GroupingExprInfo:
      retval = _copyGroupingExprInfo(from);
      break;
    case T_PlannedStmt:
      retval = _copyPlannedStmt(from);
      break;
    case T_Result:
      retval = _copyResult(from);
      break;
    case T_ProjectSet:
      retval = _copyProjectSet(from);
      break;
    case T_ModifyTable:
      retval = _copyModifyTable(from);
      break;
    case T_Append:
      retval = _copyAppend(from);
      break;
    case T_MergeAppend:
      retval = _copyMergeAppend(from);
      break;
    case T_RecursiveUnion:
      retval = _copyRecursiveUnion(from);
      break;
    case T_BitmapAnd:
      retval = _copyBitmapAnd(from);
      break;
    case T_BitmapOr:
      retval = _copyBitmapOr(from);
      break;
    case T_SeqScan:
      retval = _copySeqScan(from);
      break;
    case T_SampleScan:
      retval = _copySampleScan(from);
      break;
    case T_IndexScan:
      retval = _copyIndexScan(from);
      break;
    case T_IndexOnlyScan:
      retval = _copyIndexOnlyScan(from);
      break;
    case T_BitmapIndexScan:
      retval = _copyBitmapIndexScan(from);
      break;
    case T_BitmapHeapScan:
      retval = _copyBitmapHeapScan(from);
      break;
    case T_TidScan:
      retval = _copyTidScan(from);
      break;
    case T_TidRangeScan:
      retval = _copyTidRangeScan(from);
      break;
    case T_SubqueryScan:
      retval = _copySubqueryScan(from);
      break;
    case T_FunctionScan:
      retval = _copyFunctionScan(from);
      break;
    case T_ValuesScan:
      retval = _copyValuesScan(from);
      break;
    case T_TableFuncScan:
      retval = _copyTableFuncScan(from);
      break;
    case T_CteScan:
      retval = _copyCteScan(from);
      break;
    case T_NamedTuplestoreScan:
      retval = _copyNamedTuplestoreScan(from);
      break;
    case T_WorkTableScan:
      retval = _copyWorkTableScan(from);
      break;
    case T_ForeignScan:
      retval = _copyForeignScan(from);
      break;
    case T_CustomScan:
      retval = _copyCustomScan(from);
      break;
    case T_NestLoop:
      retval = _copyNestLoop(from);
      break;
    case T_NestLoopParam:
      retval = _copyNestLoopParam(from);
      break;
    case T_MergeJoin:
      retval = _copyMergeJoin(from);
      break;
    case T_HashJoin:
      retval = _copyHashJoin(from);
      break;
    case T_Material:
      retval = _copyMaterial(from);
      break;
    case T_Memoize:
      retval = _copyMemoize(from);
      break;
    case T_Sort:
      retval = _copySort(from);
      break;
    case T_IncrementalSort:
      retval = _copyIncrementalSort(from);
      break;
    case T_Group:
      retval = _copyGroup(from);
      break;
    case T_Agg:
      retval = _copyAgg(from);
      break;
    case T_WindowAgg:
      retval = _copyWindowAgg(from);
      break;
    case T_Unique:
      retval = _copyUnique(from);
      break;
    case T_Gather:
      retval = _copyGather(from);
      break;
    case T_GatherMerge:
      retval = _copyGatherMerge(from);
      break;
    case T_Hash:
      retval = _copyHash(from);
      break;
    case T_SetOp:
      retval = _copySetOp(from);
      break;
    case T_LockRows:
      retval = _copyLockRows(from);
      break;
    case T_Limit:
      retval = _copyLimit(from);
      break;
    case T_PlanRowMark:
      retval = _copyPlanRowMark(from);
      break;
    case T_PartitionPruneInfo:
      retval = _copyPartitionPruneInfo(from);
      break;
    case T_PartitionedRelPruneInfo:
      retval = _copyPartitionedRelPruneInfo(from);
      break;
    case T_PartitionPruneStepOp:
      retval = _copyPartitionPruneStepOp(from);
      break;
    case T_PartitionPruneStepCombine:
      retval = _copyPartitionPruneStepCombine(from);
      break;
    case T_PlanInvalItem:
      retval = _copyPlanInvalItem(from);
      break;
    case T_SubPlanRTInfo:
      retval = _copySubPlanRTInfo(from);
      break;
    case T_ElidedNode:
      retval = _copyElidedNode(from);
      break;
    case T_Bitmapset:
      retval = _copyBitmapset(from);
      break;
    case T_ExtensibleNode:
      retval = _copyExtensibleNode(from);
      break;
    case T_Integer:
      retval = _copyInteger(from);
      break;
    case T_Float:
      retval = _copyFloat(from);
      break;
    case T_Boolean:
      retval = _copyBoolean(from);
      break;
    case T_String:
      retval = _copyString(from);
      break;
    case T_BitString:
      retval = _copyBitString(from);
      break;
    case T_ForeignKeyCacheInfo:
      retval = _copyForeignKeyCacheInfo(from);
      break;
    case T_List:
      retval = list_copy_deep(from);
      break;
    case T_IntList:
    case T_OidList:
    case T_XidList:
      retval = list_copy(from);
      break;
    default:
      throw elog(21, $c, 206, 'copyObjectImpl')("unrecognized node type: %d", from.type | 0);
      retval = null;
      break;
  }
  return retval;
}
