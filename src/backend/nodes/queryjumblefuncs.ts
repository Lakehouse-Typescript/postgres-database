// queryjumblefuncs.c
//  Query normalization and fingerprinting.
//
// Normalization is a process whereby similar queries, typically differing only
// in their constants (though the exact rules are somewhat more subtle than
// that) are recognized as equivalent, and are tracked as a single entry.  This
// is particularly useful for non-prepared queries.
//
// Normalization is implemented by fingerprinting queries, selectively
// serializing those fields of each query tree's nodes that are judged to be
// essential to the query.  This is referred to as a query jumble.  This is
// distinct from a regular serialization in that various extraneous
// information is ignored as irrelevant or not essential to the query, such
// as the collations of Vars and, most notably, the values of constants.
//
// This jumble is acquired at the end of parse analysis of each query, and
// a 64-bit hash of it is stored into the query's Query.queryId field.
// The server then copies this value around, making it available in plan
// tree(s) generated from the query.  The executor can then use this value
// to blame query costs on the proper queryId.
//
// Arrays of two or more constants and PARAM_EXTERN parameters are "squashed"
// and contribute only once to the jumble.  This has the effect that queries
// that differ only on the length of such lists have the same queryId.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/nodes/queryjumblefuncs.c
import { ScanKeywordTokens, core_yylex, scanner_finish, scanner_init } from '../parser/scan.ts';
import { scanner_isspace } from '../parser/scansup.ts';
import { ScanKeywords } from '../../common/kwlist_d.inline.ts';
import { FirstGenbkiObjectId } from '../../include/access/transam.ts';
import { hash_any_extended } from '../../include/common/hashfn.inline.ts';
import { pg_cmp_s32 } from '../../include/common/int.inline.ts';
import { T_ATAlterConstraint, T_A_ArrayExpr, T_A_Const, T_A_Expr, T_A_Indices, T_A_Indirection, T_A_Star, T_AccessPriv, T_Aggref, T_Alias, T_AlterCollationStmt, T_AlterDatabaseRefreshCollStmt, T_AlterDatabaseSetStmt, T_AlterDatabaseStmt, T_AlterDefaultPrivilegesStmt, T_AlterDomainStmt, T_AlterEnumStmt, T_AlterEventTrigStmt, T_AlterExtensionContentsStmt, T_AlterExtensionStmt, T_AlterFdwStmt, T_AlterForeignServerStmt, T_AlterFunctionStmt, T_AlterObjectDependsStmt, T_AlterObjectSchemaStmt, T_AlterOpFamilyStmt, T_AlterOperatorStmt, T_AlterOwnerStmt, T_AlterPolicyStmt, T_AlterPublicationStmt, T_AlterRoleSetStmt, T_AlterRoleStmt, T_AlterSeqStmt, T_AlterStatsStmt, T_AlterSubscriptionStmt, T_AlterSystemStmt, T_AlterTSConfigurationStmt, T_AlterTSDictionaryStmt, T_AlterTableCmd, T_AlterTableMoveAllStmt, T_AlterTableSpaceOptionsStmt, T_AlterTableStmt, T_AlterTypeStmt, T_AlterUserMappingStmt, T_ArrayCoerceExpr, T_ArrayExpr, T_BitString, T_BoolExpr, T_Boolean, T_BooleanTest, T_CTECycleClause, T_CTESearchClause, T_CallStmt, T_CaseExpr, T_CaseTestExpr, T_CaseWhen, T_CheckPointStmt, T_ClosePortalStmt, T_CoalesceExpr, T_CoerceToDomain, T_CoerceToDomainValue, T_CoerceViaIO, T_CollateClause, T_CollateExpr, T_ColumnDef, T_ColumnRef, T_CommentStmt, T_CommonTableExpr, T_CompositeTypeStmt, T_Const, T_Constraint, T_ConstraintsSetStmt, T_ConvertRowtypeExpr, T_CopyStmt, T_CreateAmStmt, T_CreateCastStmt, T_CreateConversionStmt, T_CreateDomainStmt, T_CreateEnumStmt, T_CreateEventTrigStmt, T_CreateExtensionStmt, T_CreateFdwStmt, T_CreateForeignServerStmt, T_CreateForeignTableStmt, T_CreateFunctionStmt, T_CreateOpClassItem, T_CreateOpClassStmt, T_CreateOpFamilyStmt, T_CreatePLangStmt, T_CreatePolicyStmt, T_CreatePublicationStmt, T_CreateRangeStmt, T_CreateRoleStmt, T_CreateSchemaStmt, T_CreateSeqStmt, T_CreateStatsStmt, T_CreateStmt, T_CreateSubscriptionStmt, T_CreateTableAsStmt, T_CreateTableSpaceStmt, T_CreateTransformStmt, T_CreateTrigStmt, T_CreateUserMappingStmt, T_CreatedbStmt, T_CurrentOfExpr, T_DeallocateStmt, T_DeclareCursorStmt, T_DefElem, T_DefineStmt, T_DeleteStmt, T_DiscardStmt, T_DistinctExpr, T_DoStmt, T_DropOwnedStmt, T_DropRoleStmt, T_DropStmt, T_DropSubscriptionStmt, T_DropTableSpaceStmt, T_DropUserMappingStmt, T_DropdbStmt, T_ElidedNode, T_ExecuteStmt, T_ExplainStmt, T_ExtensibleNode, T_FetchStmt, T_FieldSelect, T_FieldStore, T_Float, T_FromExpr, T_FuncCall, T_FuncExpr, T_FunctionParameter, T_GrantRoleStmt, T_GrantStmt, T_GroupByOrdering, T_GroupingFunc, T_GroupingSet, T_ImportForeignSchemaStmt, T_IndexElem, T_IndexStmt, T_InferClause, T_InferenceElem, T_InsertStmt, T_IntList, T_Integer, T_IntoClause, T_JoinExpr, T_JsonAggConstructor, T_JsonArgument, T_JsonArrayAgg, T_JsonArrayConstructor, T_JsonArrayQueryConstructor, T_JsonBehavior, T_JsonConstructorExpr, T_JsonExpr, T_JsonFormat, T_JsonFuncExpr, T_JsonIsPredicate, T_JsonKeyValue, T_JsonObjectAgg, T_JsonObjectConstructor, T_JsonOutput, T_JsonParseExpr, T_JsonReturning, T_JsonScalarExpr, T_JsonSerializeExpr, T_JsonTable, T_JsonTableColumn, T_JsonTablePath, T_JsonTablePathScan, T_JsonTablePathSpec, T_JsonTableSiblingJoin, T_JsonValueExpr, T_List, T_ListenStmt, T_LoadStmt, T_LockStmt, T_LockingClause, T_MergeAction, T_MergeStmt, T_MergeSupportFunc, T_MergeWhenClause, T_MinMaxExpr, T_MultiAssignRef, T_NamedArgExpr, T_NextValueExpr, T_NotifyStmt, T_NullIfExpr, T_NullTest, T_ObjectWithArgs, T_OidList, T_OnConflictClause, T_OnConflictExpr, T_OpExpr, T_PLAssignStmt, T_Param, T_ParamRef, T_PartitionBoundSpec, T_PartitionCmd, T_PartitionElem, T_PartitionRangeDatum, T_PartitionSpec, T_PrepareStmt, T_PublicationAllObjSpec, T_PublicationObjSpec, T_PublicationTable, T_Query, T_RTEPermissionInfo, T_RangeFunction, T_RangeSubselect, T_RangeTableFunc, T_RangeTableFuncCol, T_RangeTableSample, T_RangeTblEntry, T_RangeTblFunction, T_RangeTblRef, T_RangeVar, T_ReassignOwnedStmt, T_RefreshMatViewStmt, T_ReindexStmt, T_RelabelType, T_RenameStmt, T_RepackStmt, T_ReplicaIdentityStmt, T_ResTarget, T_ReturnStmt, T_ReturningClause, T_ReturningExpr, T_ReturningOption, T_RoleSpec, T_RowCompareExpr, T_RowExpr, T_RowMarkClause, T_RuleStmt, T_SQLValueFunction, T_ScalarArrayOpExpr, T_SecLabelStmt, T_SelectStmt, T_SetOperationStmt, T_SetToDefault, T_SortBy, T_SortGroupClause, T_StatsElem, T_String, T_SubLink, T_SubPlanRTInfo, T_SubscriptingRef, T_TableFunc, T_TableLikeClause, T_TableSampleClause, T_TargetEntry, T_TransactionStmt, T_TriggerTransition, T_TruncateStmt, T_TypeCast, T_TypeName, T_UnlistenStmt, T_UpdateStmt, T_VacuumRelation, T_VacuumStmt, T_Var, T_VariableSetStmt, T_VariableShowStmt, T_ViewStmt, T_WaitStmt, T_WindowClause, T_WindowDef, T_WindowFunc, T_WindowFuncRunCondition, T_WithCheckOption, T_WithClause, T_XidList, T_XmlExpr, T_XmlSerialize } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { COERCE_EXPLICIT_CAST, COERCE_IMPLICIT_CAST, PARAM_EXTERN } from '../../include/nodes/primnodes.ts';
import { COMPUTE_QUERY_ID_AUTO, COMPUTE_QUERY_ID_OFF, JumbleState, LocationLen } from '../../include/nodes/queryjumble.ts';
import { core_YYSTYPE, core_yy_extra_type } from '../../include/parser/scanner.ts';
import { Arr, FieldRef, Ptr, allocObjs, bare, bytesOf, copyAs, fieldRef, memOf, memcpy, offOf, poke, ptrTo, reallocOf, scalarBox } from '../../runtime/c.ts';
import { DatumGetInt64 } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { palloc } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { check_stack_depth, stack_is_too_deep } from '../../runtime/sys.ts';
import type { ExtensibleNode } from '../../include/nodes/extensible.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ATAlterConstraint, A_ArrayExpr, A_Const, A_Expr, A_Indices, A_Indirection, A_Star, AccessPriv, AlterCollationStmt, AlterDatabaseRefreshCollStmt, AlterDatabaseSetStmt, AlterDatabaseStmt, AlterDefaultPrivilegesStmt, AlterDomainStmt, AlterEnumStmt, AlterEventTrigStmt, AlterExtensionContentsStmt, AlterExtensionStmt, AlterFdwStmt, AlterForeignServerStmt, AlterFunctionStmt, AlterObjectDependsStmt, AlterObjectSchemaStmt, AlterOpFamilyStmt, AlterOperatorStmt, AlterOwnerStmt, AlterPolicyStmt, AlterPublicationStmt, AlterRoleSetStmt, AlterRoleStmt, AlterSeqStmt, AlterStatsStmt, AlterSubscriptionStmt, AlterSystemStmt, AlterTSConfigurationStmt, AlterTSDictionaryStmt, AlterTableCmd, AlterTableMoveAllStmt, AlterTableSpaceOptionsStmt, AlterTableStmt, AlterTypeStmt, AlterUserMappingStmt, CTECycleClause, CTESearchClause, CallStmt, CheckPointStmt, ClosePortalStmt, CollateClause, ColumnDef, ColumnRef, CommentStmt, CommonTableExpr, CompositeTypeStmt, Constraint, ConstraintsSetStmt, CopyStmt, CreateAmStmt, CreateCastStmt, CreateConversionStmt, CreateDomainStmt, CreateEnumStmt, CreateEventTrigStmt, CreateExtensionStmt, CreateFdwStmt, CreateForeignServerStmt, CreateForeignTableStmt, CreateFunctionStmt, CreateOpClassItem, CreateOpClassStmt, CreateOpFamilyStmt, CreatePLangStmt, CreatePolicyStmt, CreatePublicationStmt, CreateRangeStmt, CreateRoleStmt, CreateSchemaStmt, CreateSeqStmt, CreateStatsStmt, CreateStmt, CreateSubscriptionStmt, CreateTableAsStmt, CreateTableSpaceStmt, CreateTransformStmt, CreateTrigStmt, CreateUserMappingStmt, CreatedbStmt, DeallocateStmt, DeclareCursorStmt, DefElem, DefineStmt, DeleteStmt, DiscardStmt, DoStmt, DropOwnedStmt, DropRoleStmt, DropStmt, DropSubscriptionStmt, DropTableSpaceStmt, DropUserMappingStmt, DropdbStmt, ExecuteStmt, ExplainStmt, FetchStmt, FuncCall, FunctionParameter, GrantRoleStmt, GrantStmt, GroupingSet, ImportForeignSchemaStmt, IndexElem, IndexStmt, InferClause, InsertStmt, JsonAggConstructor, JsonArgument, JsonArrayAgg, JsonArrayConstructor, JsonArrayQueryConstructor, JsonFuncExpr, JsonKeyValue, JsonObjectAgg, JsonObjectConstructor, JsonOutput, JsonParseExpr, JsonScalarExpr, JsonSerializeExpr, JsonTable, JsonTableColumn, JsonTablePathSpec, ListenStmt, LoadStmt, LockStmt, LockingClause, MergeStmt, MergeWhenClause, MultiAssignRef, NotifyStmt, ObjectWithArgs, OnConflictClause, PLAssignStmt, ParamRef, PartitionBoundSpec, PartitionCmd, PartitionElem, PartitionRangeDatum, PartitionSpec, PrepareStmt, PublicationAllObjSpec, PublicationObjSpec, PublicationTable, Query, RTEPermissionInfo, RangeFunction, RangeSubselect, RangeTableFunc, RangeTableFuncCol, RangeTableSample, RangeTblEntry, RangeTblFunction, ReassignOwnedStmt, RefreshMatViewStmt, ReindexStmt, RenameStmt, RepackStmt, ReplicaIdentityStmt, ResTarget, ReturnStmt, ReturningClause, ReturningOption, RoleSpec, RowMarkClause, RuleStmt, SecLabelStmt, SelectStmt, SetOperationStmt, SortBy, SortGroupClause, StatsElem, TableLikeClause, TableSampleClause, TransactionStmt, TriggerTransition, TruncateStmt, TypeCast, TypeName, UnlistenStmt, UpdateStmt, VacuumRelation, VacuumStmt, VariableSetStmt, VariableShowStmt, ViewStmt, WaitStmt, WindowClause, WindowDef, WithCheckOption, WithClause, XmlSerialize } from '../../include/nodes/parsenodes.ts';
import type { GroupByOrdering } from '../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { ElidedNode, SubPlanRTInfo } from '../../include/nodes/plannodes.ts';
import type { Aggref, Alias, ArrayCoerceExpr, ArrayExpr, BoolExpr, BooleanTest, CaseExpr, CaseTestExpr, CaseWhen, CoalesceExpr, CoerceToDomain, CoerceToDomainValue, CoerceViaIO, CollateExpr, Const, ConvertRowtypeExpr, CurrentOfExpr, FieldSelect, FieldStore, FromExpr, FuncExpr, GroupingFunc, InferenceElem, IntoClause, JoinExpr, JsonBehavior, JsonConstructorExpr, JsonExpr, JsonFormat, JsonIsPredicate, JsonReturning, JsonTablePath, JsonTablePathScan, JsonTableSiblingJoin, JsonValueExpr, MergeAction, MergeSupportFunc, MinMaxExpr, NamedArgExpr, NextValueExpr, NullTest, OnConflictExpr, OpExpr, Param, RangeTblRef, RangeVar, RelabelType, ReturningExpr, RowCompareExpr, RowExpr, SQLValueFunction, ScalarArrayOpExpr, SetToDefault, SubLink, SubscriptingRef, TableFunc, TargetEntry, Var, WindowFunc, WindowFuncRunCondition, XmlExpr } from '../../include/nodes/primnodes.ts';
import type { BitString, Boolean, Float, Integer, String } from '../../include/nodes/value.ts';

/** Pointers to fields. */
class type$ref extends bare(FieldRef) { constructor(s: any) { super(); this.$s = s; } get $code(): string { return 'e32'; } get 0(): any { return this.$s.type; } set 0(v: any) { this.$s.type = v; } }

export const JUMBLE_SIZE = 1024;

/** For error reports. */
const $c = 'queryjumblefuncs.c';

export function _jumbleAlias(jstate: JumbleState, node: Node): void {
  const expr: Alias = node as any as Alias;
  if (expr.aliasname) {
    AppendJumble(jstate, expr.aliasname, strlen(expr.aliasname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.colnames as any as Node);
}

export function _jumbleRangeVar(jstate: JumbleState, node: Node): void {
  const expr: RangeVar = node as any as RangeVar;
  if (expr.catalogname) {
    AppendJumble(jstate, expr.catalogname, strlen(expr.catalogname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.schemaname) {
    AppendJumble(jstate, expr.schemaname, strlen(expr.schemaname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.relname) {
    AppendJumble(jstate, expr.relname, strlen(expr.relname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.inh$, "bool"));
  AppendJumble8(jstate, fieldRef(expr, "relpersistence", "i8"));
  _jumbleNode(jstate, expr.alias as any as Node);
}

export function _jumbleTableFunc(jstate: JumbleState, node: Node): void {
  const expr: TableFunc = node as any as TableFunc;
  AppendJumble32(jstate, bytesOf(expr.functype$, "e32"));
  _jumbleNode(jstate, expr.docexpr);
  _jumbleNode(jstate, expr.rowexpr);
  _jumbleNode(jstate, expr.colexprs as any as Node);
}

export function _jumbleIntoClause(jstate: JumbleState, node: Node): void {
  const expr: IntoClause = node as any as IntoClause;
  _jumbleNode(jstate, expr.rel as any as Node);
  _jumbleNode(jstate, expr.colNames as any as Node);
  if (expr.accessMethod) {
    AppendJumble(jstate, expr.accessMethod, strlen(expr.accessMethod) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
  AppendJumble32(jstate, bytesOf(expr.onCommit$, "e32"));
  if (expr.tableSpaceName) {
    AppendJumble(jstate, expr.tableSpaceName, strlen(expr.tableSpaceName) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.skipData$, "bool"));
}

export function _jumbleVar(jstate: JumbleState, node: Node): void {
  const expr: Var = node as any as Var;
  AppendJumble32(jstate, bytesOf(expr.varno$, "i32"));
  AppendJumble16(jstate, bytesOf(expr.varattno$, "i16"));
  AppendJumble32(jstate, bytesOf(expr.varlevelsup$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.varreturningtype$, "e32"));
}

export function _jumbleConst(jstate: JumbleState, node: Node): void {
  const expr: Const = node as any as Const;
  AppendJumble32(jstate, bytesOf(expr.consttype$, "u32"));
  RecordConstLocation(jstate, false, expr.location, -1);
}

export function _jumbleAggref(jstate: JumbleState, node: Node): void {
  const expr: Aggref = node as any as Aggref;
  AppendJumble32(jstate, bytesOf(expr.aggfnoid$, "u32"));
  _jumbleNode(jstate, expr.aggdirectargs as any as Node);
  _jumbleNode(jstate, expr.args as any as Node);
  _jumbleNode(jstate, expr.aggorder as any as Node);
  _jumbleNode(jstate, expr.aggdistinct as any as Node);
  _jumbleNode(jstate, expr.aggfilter as any as Node);
}

export function _jumbleGroupingFunc(jstate: JumbleState, node: Node): void {
  const expr: GroupingFunc = node as any as GroupingFunc;
  _jumbleNode(jstate, expr.refs as any as Node);
  AppendJumble32(jstate, bytesOf(expr.agglevelsup$, "u32"));
}

export function _jumbleWindowFunc(jstate: JumbleState, node: Node): void {
  const expr: WindowFunc = node as any as WindowFunc;
  AppendJumble32(jstate, bytesOf(expr.winfnoid$, "u32"));
  _jumbleNode(jstate, expr.args as any as Node);
  _jumbleNode(jstate, expr.aggfilter as any as Node);
  AppendJumble32(jstate, bytesOf(expr.winref$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.ignore_nulls$, "i32"));
}

export function _jumbleWindowFuncRunCondition(jstate: JumbleState, node: Node): void {
  const expr: WindowFuncRunCondition = node as any as WindowFuncRunCondition;
  AppendJumble32(jstate, bytesOf(expr.opno$, "u32"));
  AppendJumble8(jstate, bytesOf(expr.wfunc_left$, "bool"));
  _jumbleNode(jstate, expr.arg as any as Node);
}

export function _jumbleMergeSupportFunc(jstate: JumbleState, node: Node): void {
  const expr: MergeSupportFunc = node as any as MergeSupportFunc;
  AppendJumble32(jstate, bytesOf(expr.msftype$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.msfcollid$, "u32"));
}

export function _jumbleSubscriptingRef(jstate: JumbleState, node: Node): void {
  const expr: SubscriptingRef = node as any as SubscriptingRef;
  _jumbleNode(jstate, expr.refupperindexpr as any as Node);
  _jumbleNode(jstate, expr.reflowerindexpr as any as Node);
  _jumbleNode(jstate, expr.refexpr as any as Node);
  _jumbleNode(jstate, expr.refassgnexpr as any as Node);
}

export function _jumbleFuncExpr(jstate: JumbleState, node: Node): void {
  const expr: FuncExpr = node as any as FuncExpr;
  AppendJumble32(jstate, bytesOf(expr.funcid$, "u32"));
  _jumbleNode(jstate, expr.args as any as Node);
}

export function _jumbleNamedArgExpr(jstate: JumbleState, node: Node): void {
  const expr: NamedArgExpr = node as any as NamedArgExpr;
  _jumbleNode(jstate, expr.arg as any as Node);
  AppendJumble32(jstate, bytesOf(expr.argnumber$, "i32"));
}

export function _jumbleOpExpr(jstate: JumbleState, node: Node): void {
  const expr: OpExpr = node as any as OpExpr;
  AppendJumble32(jstate, bytesOf(expr.opno$, "u32"));
  _jumbleNode(jstate, expr.args as any as Node);
}

export function _jumbleDistinctExpr(jstate: JumbleState, node: Node): void {
  const expr: OpExpr = node as any as OpExpr;
  AppendJumble32(jstate, bytesOf(expr.opno$, "u32"));
  _jumbleNode(jstate, expr.args as any as Node);
}

export function _jumbleNullIfExpr(jstate: JumbleState, node: Node): void {
  const expr: OpExpr = node as any as OpExpr;
  AppendJumble32(jstate, bytesOf(expr.opno$, "u32"));
  _jumbleNode(jstate, expr.args as any as Node);
}

export function _jumbleScalarArrayOpExpr(jstate: JumbleState, node: Node): void {
  const expr: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
  AppendJumble32(jstate, bytesOf(expr.opno$, "u32"));
  AppendJumble8(jstate, bytesOf(expr.useOr$, "bool"));
  _jumbleNode(jstate, expr.args as any as Node);
}

export function _jumbleBoolExpr(jstate: JumbleState, node: Node): void {
  const expr: BoolExpr = node as any as BoolExpr;
  AppendJumble32(jstate, bytesOf(expr.boolop$, "e32"));
  _jumbleNode(jstate, expr.args as any as Node);
}

export function _jumbleSubLink(jstate: JumbleState, node: Node): void {
  const expr: SubLink = node as any as SubLink;
  AppendJumble32(jstate, bytesOf(expr.subLinkType$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.subLinkId$, "i32"));
  _jumbleNode(jstate, expr.testexpr);
  _jumbleNode(jstate, expr.subselect);
}

export function _jumbleFieldSelect(jstate: JumbleState, node: Node): void {
  const expr: FieldSelect = node as any as FieldSelect;
  _jumbleNode(jstate, expr.arg as any as Node);
  AppendJumble16(jstate, bytesOf(expr.fieldnum$, "i16"));
}

export function _jumbleFieldStore(jstate: JumbleState, node: Node): void {
  const expr: FieldStore = node as any as FieldStore;
  _jumbleNode(jstate, expr.arg as any as Node);
  _jumbleNode(jstate, expr.newvals as any as Node);
}

export function _jumbleRelabelType(jstate: JumbleState, node: Node): void {
  const expr: RelabelType = node as any as RelabelType;
  _jumbleNode(jstate, expr.arg as any as Node);
  AppendJumble32(jstate, bytesOf(expr.resulttype$, "u32"));
}

export function _jumbleCoerceViaIO(jstate: JumbleState, node: Node): void {
  const expr: CoerceViaIO = node as any as CoerceViaIO;
  _jumbleNode(jstate, expr.arg as any as Node);
  AppendJumble32(jstate, bytesOf(expr.resulttype$, "u32"));
}

export function _jumbleArrayCoerceExpr(jstate: JumbleState, node: Node): void {
  const expr: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
  _jumbleNode(jstate, expr.arg as any as Node);
  _jumbleNode(jstate, expr.elemexpr as any as Node);
  AppendJumble32(jstate, bytesOf(expr.resulttype$, "u32"));
}

export function _jumbleConvertRowtypeExpr(jstate: JumbleState, node: Node): void {
  const expr: ConvertRowtypeExpr = node as any as ConvertRowtypeExpr;
  _jumbleNode(jstate, expr.arg as any as Node);
  AppendJumble32(jstate, bytesOf(expr.resulttype$, "u32"));
}

export function _jumbleCollateExpr(jstate: JumbleState, node: Node): void {
  const expr: CollateExpr = node as any as CollateExpr;
  _jumbleNode(jstate, expr.arg as any as Node);
  AppendJumble32(jstate, bytesOf(expr.collOid$, "u32"));
}

export function _jumbleCaseExpr(jstate: JumbleState, node: Node): void {
  const expr: CaseExpr = node as any as CaseExpr;
  _jumbleNode(jstate, expr.arg as any as Node);
  _jumbleNode(jstate, expr.args as any as Node);
  _jumbleNode(jstate, expr.defresult as any as Node);
}

export function _jumbleCaseWhen(jstate: JumbleState, node: Node): void {
  const expr: CaseWhen = node as any as CaseWhen;
  _jumbleNode(jstate, expr.expr as any as Node);
  _jumbleNode(jstate, expr.result as any as Node);
}

export function _jumbleCaseTestExpr(jstate: JumbleState, node: Node): void {
  const expr: CaseTestExpr = node as any as CaseTestExpr;
  AppendJumble32(jstate, bytesOf(expr.typeId$, "u32"));
}

export function _jumbleArrayExpr(jstate: JumbleState, node: Node): void {
  const expr: ArrayExpr = node as any as ArrayExpr;
  _jumbleElements(jstate, expr.elements, node);
}

export function _jumbleRowExpr(jstate: JumbleState, node: Node): void {
  const expr: RowExpr = node as any as RowExpr;
  _jumbleNode(jstate, expr.args as any as Node);
}

export function _jumbleRowCompareExpr(jstate: JumbleState, node: Node): void {
  const expr: RowCompareExpr = node as any as RowCompareExpr;
  AppendJumble32(jstate, bytesOf(expr.cmptype$, "e32"));
  _jumbleNode(jstate, expr.largs as any as Node);
  _jumbleNode(jstate, expr.rargs as any as Node);
}

export function _jumbleCoalesceExpr(jstate: JumbleState, node: Node): void {
  const expr: CoalesceExpr = node as any as CoalesceExpr;
  _jumbleNode(jstate, expr.args as any as Node);
}

export function _jumbleMinMaxExpr(jstate: JumbleState, node: Node): void {
  const expr: MinMaxExpr = node as any as MinMaxExpr;
  AppendJumble32(jstate, bytesOf(expr.op$, "e32"));
  _jumbleNode(jstate, expr.args as any as Node);
}

export function _jumbleSQLValueFunction(jstate: JumbleState, node: Node): void {
  const expr: SQLValueFunction = node as any as SQLValueFunction;
  AppendJumble32(jstate, bytesOf(expr.op$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.typmod$, "i32"));
}

export function _jumbleXmlExpr(jstate: JumbleState, node: Node): void {
  const expr: XmlExpr = node as any as XmlExpr;
  AppendJumble32(jstate, bytesOf(expr.op$, "e32"));
  _jumbleNode(jstate, expr.named_args as any as Node);
  _jumbleNode(jstate, expr.args as any as Node);
  AppendJumble8(jstate, bytesOf(expr.indent$, "bool"));
}

export function _jumbleJsonFormat(jstate: JumbleState, node: Node): void {
  const expr: JsonFormat = node as any as JsonFormat;
  AppendJumble32(jstate, bytesOf(expr.format_type$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.encoding$, "e32"));
}

export function _jumbleJsonReturning(jstate: JumbleState, node: Node): void {
  const expr: JsonReturning = node as any as JsonReturning;
  _jumbleNode(jstate, expr.format as any as Node);
  AppendJumble32(jstate, bytesOf(expr.typid$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.typmod$, "i32"));
}

export function _jumbleJsonValueExpr(jstate: JumbleState, node: Node): void {
  const expr: JsonValueExpr = node as any as JsonValueExpr;
  _jumbleNode(jstate, expr.raw_expr as any as Node);
  _jumbleNode(jstate, expr.formatted_expr as any as Node);
  _jumbleNode(jstate, expr.format as any as Node);
}

export function _jumbleJsonConstructorExpr(jstate: JumbleState, node: Node): void {
  const expr: JsonConstructorExpr = node as any as JsonConstructorExpr;
  AppendJumble32(jstate, bytesOf(expr.type_$, "e32"));
  _jumbleNode(jstate, expr.args as any as Node);
  _jumbleNode(jstate, expr.func as any as Node);
  _jumbleNode(jstate, expr.coercion as any as Node);
  _jumbleNode(jstate, expr.returning as any as Node);
  _jumbleNode(jstate, expr.orig_query);
  _jumbleNode(jstate, expr.format as any as Node);
  AppendJumble8(jstate, bytesOf(expr.absent_on_null$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.unique$, "bool"));
}

export function _jumbleJsonIsPredicate(jstate: JumbleState, node: Node): void {
  const expr: JsonIsPredicate = node as any as JsonIsPredicate;
  _jumbleNode(jstate, expr.expr);
  _jumbleNode(jstate, expr.format as any as Node);
  AppendJumble32(jstate, bytesOf(expr.item_type$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.unique_keys$, "bool"));
  AppendJumble32(jstate, bytesOf(expr.exprBaseType$, "u32"));
}

export function _jumbleJsonBehavior(jstate: JumbleState, node: Node): void {
  const expr: JsonBehavior = node as any as JsonBehavior;
  AppendJumble32(jstate, bytesOf(expr.btype$, "e32"));
  _jumbleNode(jstate, expr.expr);
  AppendJumble8(jstate, bytesOf(expr.coerce$, "bool"));
}

export function _jumbleJsonExpr(jstate: JumbleState, node: Node): void {
  const expr: JsonExpr = node as any as JsonExpr;
  AppendJumble32(jstate, bytesOf(expr.op$, "e32"));
  if (expr.column_name) {
    AppendJumble(jstate, expr.column_name, strlen(expr.column_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.formatted_expr);
  _jumbleNode(jstate, expr.format as any as Node);
  _jumbleNode(jstate, expr.path_spec);
  _jumbleNode(jstate, expr.returning as any as Node);
  _jumbleNode(jstate, expr.passing_names as any as Node);
  _jumbleNode(jstate, expr.passing_values as any as Node);
  _jumbleNode(jstate, expr.on_empty as any as Node);
  _jumbleNode(jstate, expr.on_error as any as Node);
  AppendJumble8(jstate, bytesOf(expr.use_io_coercion$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.use_json_coercion$, "bool"));
  AppendJumble32(jstate, bytesOf(expr.wrapper$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.omit_quotes$, "bool"));
  AppendJumble32(jstate, bytesOf(expr.collation$, "u32"));
}

export function _jumbleJsonTablePath(jstate: JumbleState, node: Node): void {
  const expr: JsonTablePath = node as any as JsonTablePath;
  _jumbleNode(jstate, expr.value as any as Node);
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleJsonTablePathScan(jstate: JumbleState, node: Node): void {
  const expr: JsonTablePathScan = node as any as JsonTablePathScan;
  _jumbleNode(jstate, expr.path as any as Node);
  AppendJumble8(jstate, bytesOf(expr.errorOnError$, "bool"));
  _jumbleNode(jstate, expr.child as any as Node);
  AppendJumble32(jstate, bytesOf(expr.colMin$, "i32"));
  AppendJumble32(jstate, bytesOf(expr.colMax$, "i32"));
}

export function _jumbleJsonTableSiblingJoin(jstate: JumbleState, node: Node): void {
  const expr: JsonTableSiblingJoin = node as any as JsonTableSiblingJoin;
  _jumbleNode(jstate, expr.lplan as any as Node);
  _jumbleNode(jstate, expr.rplan as any as Node);
}

export function _jumbleNullTest(jstate: JumbleState, node: Node): void {
  const expr: NullTest = node as any as NullTest;
  _jumbleNode(jstate, expr.arg as any as Node);
  AppendJumble32(jstate, bytesOf(expr.nulltesttype$, "e32"));
}

export function _jumbleBooleanTest(jstate: JumbleState, node: Node): void {
  const expr: BooleanTest = node as any as BooleanTest;
  _jumbleNode(jstate, expr.arg as any as Node);
  AppendJumble32(jstate, bytesOf(expr.booltesttype$, "e32"));
}

export function _jumbleMergeAction(jstate: JumbleState, node: Node): void {
  const expr: MergeAction = node as any as MergeAction;
  AppendJumble32(jstate, bytesOf(expr.matchKind$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.commandType$, "e32"));
  _jumbleNode(jstate, expr.qual);
  _jumbleNode(jstate, expr.targetList as any as Node);
}

export function _jumbleCoerceToDomain(jstate: JumbleState, node: Node): void {
  const expr: CoerceToDomain = node as any as CoerceToDomain;
  _jumbleNode(jstate, expr.arg as any as Node);
  AppendJumble32(jstate, bytesOf(expr.resulttype$, "u32"));
}

export function _jumbleCoerceToDomainValue(jstate: JumbleState, node: Node): void {
  const expr: CoerceToDomainValue = node as any as CoerceToDomainValue;
  AppendJumble32(jstate, bytesOf(expr.typeId$, "u32"));
}

export function _jumbleSetToDefault(jstate: JumbleState, node: Node): void {
  const expr: SetToDefault = node as any as SetToDefault;
  AppendJumble32(jstate, bytesOf(expr.typeId$, "u32"));
}

export function _jumbleCurrentOfExpr(jstate: JumbleState, node: Node): void {
  const expr: CurrentOfExpr = node as any as CurrentOfExpr;
  AppendJumble32(jstate, bytesOf(expr.cvarno$, "u32"));
  if (expr.cursor_name) {
    AppendJumble(jstate, expr.cursor_name, strlen(expr.cursor_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble32(jstate, bytesOf(expr.cursor_param$, "i32"));
}

export function _jumbleNextValueExpr(jstate: JumbleState, node: Node): void {
  const expr: NextValueExpr = node as any as NextValueExpr;
  AppendJumble32(jstate, bytesOf(expr.seqid$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.typeId$, "u32"));
}

export function _jumbleInferenceElem(jstate: JumbleState, node: Node): void {
  const expr: InferenceElem = node as any as InferenceElem;
  _jumbleNode(jstate, expr.expr);
  AppendJumble32(jstate, bytesOf(expr.infercollid$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.inferopclass$, "u32"));
}

export function _jumbleReturningExpr(jstate: JumbleState, node: Node): void {
  const expr: ReturningExpr = node as any as ReturningExpr;
  AppendJumble32(jstate, bytesOf(expr.retlevelsup$, "i32"));
  AppendJumble8(jstate, bytesOf(expr.retold$, "bool"));
  _jumbleNode(jstate, expr.retexpr as any as Node);
}

export function _jumbleTargetEntry(jstate: JumbleState, node: Node): void {
  const expr: TargetEntry = node as any as TargetEntry;
  _jumbleNode(jstate, expr.expr as any as Node);
  AppendJumble16(jstate, bytesOf(expr.resno$, "i16"));
  AppendJumble32(jstate, bytesOf(expr.ressortgroupref$, "u32"));
}

export function _jumbleRangeTblRef(jstate: JumbleState, node: Node): void {
  const expr: RangeTblRef = node as any as RangeTblRef;
  AppendJumble32(jstate, bytesOf(expr.rtindex$, "i32"));
}

export function _jumbleJoinExpr(jstate: JumbleState, node: Node): void {
  const expr: JoinExpr = node as any as JoinExpr;
  AppendJumble32(jstate, bytesOf(expr.jointype$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.isNatural$, "bool"));
  _jumbleNode(jstate, expr.larg);
  _jumbleNode(jstate, expr.rarg);
  _jumbleNode(jstate, expr.quals);
  AppendJumble32(jstate, bytesOf(expr.rtindex$, "i32"));
}

export function _jumbleFromExpr(jstate: JumbleState, node: Node): void {
  const expr: FromExpr = node as any as FromExpr;
  _jumbleNode(jstate, expr.fromlist as any as Node);
  _jumbleNode(jstate, expr.quals);
}

export function _jumbleOnConflictExpr(jstate: JumbleState, node: Node): void {
  const expr: OnConflictExpr = node as any as OnConflictExpr;
  AppendJumble32(jstate, bytesOf(expr.action$, "e32"));
  _jumbleNode(jstate, expr.arbiterElems as any as Node);
  _jumbleNode(jstate, expr.arbiterWhere);
  AppendJumble32(jstate, bytesOf(expr.constraint$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.lockStrength$, "e32"));
  _jumbleNode(jstate, expr.onConflictSet as any as Node);
  _jumbleNode(jstate, expr.onConflictWhere);
  AppendJumble32(jstate, bytesOf(expr.exclRelIndex$, "i32"));
  _jumbleNode(jstate, expr.exclRelTlist as any as Node);
}

export function _jumbleQuery(jstate: JumbleState, node: Node): void {
  const expr: Query = node as any as Query;
  AppendJumble32(jstate, bytesOf(expr.commandType$, "e32"));
  _jumbleNode(jstate, expr.utilityStmt);
  _jumbleNode(jstate, expr.cteList as any as Node);
  _jumbleNode(jstate, expr.rtable as any as Node);
  _jumbleNode(jstate, expr.jointree as any as Node);
  _jumbleNode(jstate, expr.mergeActionList as any as Node);
  _jumbleNode(jstate, expr.mergeJoinCondition);
  _jumbleNode(jstate, expr.targetList as any as Node);
  _jumbleNode(jstate, expr.onConflict as any as Node);
  _jumbleNode(jstate, expr.returningList as any as Node);
  _jumbleNode(jstate, expr.groupClause as any as Node);
  AppendJumble8(jstate, bytesOf(expr.groupDistinct$, "bool"));
  _jumbleNode(jstate, expr.groupingSets as any as Node);
  _jumbleNode(jstate, expr.havingQual);
  _jumbleNode(jstate, expr.windowClause as any as Node);
  _jumbleNode(jstate, expr.distinctClause as any as Node);
  _jumbleNode(jstate, expr.sortClause as any as Node);
  _jumbleNode(jstate, expr.limitOffset);
  _jumbleNode(jstate, expr.limitCount);
  AppendJumble32(jstate, bytesOf(expr.limitOption$, "e32"));
  _jumbleNode(jstate, expr.rowMarks as any as Node);
  _jumbleNode(jstate, expr.setOperations);
}

export function _jumbleTypeName(jstate: JumbleState, node: Node): void {
  const expr: TypeName = node as any as TypeName;
  _jumbleNode(jstate, expr.names as any as Node);
  AppendJumble32(jstate, bytesOf(expr.typeOid$, "u32"));
  AppendJumble8(jstate, bytesOf(expr.setof$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.pct_type$, "bool"));
  _jumbleNode(jstate, expr.typmods as any as Node);
  AppendJumble32(jstate, bytesOf(expr.typemod$, "i32"));
  _jumbleNode(jstate, expr.arrayBounds as any as Node);
}

export function _jumbleColumnRef(jstate: JumbleState, node: Node): void {
  const expr: ColumnRef = node as any as ColumnRef;
  _jumbleNode(jstate, expr.fields as any as Node);
}

export function _jumbleParamRef(jstate: JumbleState, node: Node): void {
  const expr: ParamRef = node as any as ParamRef;
  AppendJumble32(jstate, bytesOf(expr.number$, "i32"));
}

export function _jumbleA_Expr(jstate: JumbleState, node: Node): void {
  const expr: A_Expr = node as any as A_Expr;
  AppendJumble32(jstate, bytesOf(expr.kind$, "e32"));
  _jumbleNode(jstate, expr.name as any as Node);
  _jumbleNode(jstate, expr.lexpr);
  _jumbleNode(jstate, expr.rexpr);
}

export function _jumbleTypeCast(jstate: JumbleState, node: Node): void {
  const expr: TypeCast = node as any as TypeCast;
  _jumbleNode(jstate, expr.arg);
  _jumbleNode(jstate, expr.typeName as any as Node);
}

export function _jumbleCollateClause(jstate: JumbleState, node: Node): void {
  const expr: CollateClause = node as any as CollateClause;
  _jumbleNode(jstate, expr.arg);
  _jumbleNode(jstate, expr.collname as any as Node);
}

export function _jumbleRoleSpec(jstate: JumbleState, node: Node): void {
  const expr: RoleSpec = node as any as RoleSpec;
  AppendJumble32(jstate, bytesOf(expr.roletype$, "e32"));
  if (expr.rolename) {
    AppendJumble(jstate, expr.rolename, strlen(expr.rolename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleFuncCall(jstate: JumbleState, node: Node): void {
  const expr: FuncCall = node as any as FuncCall;
  _jumbleNode(jstate, expr.funcname as any as Node);
  _jumbleNode(jstate, expr.args as any as Node);
  _jumbleNode(jstate, expr.agg_order as any as Node);
  _jumbleNode(jstate, expr.agg_filter);
  _jumbleNode(jstate, expr.over as any as Node);
  AppendJumble32(jstate, bytesOf(expr.ignore_nulls$, "i32"));
  AppendJumble8(jstate, bytesOf(expr.agg_within_group$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.agg_star$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.agg_distinct$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.func_variadic$, "bool"));
  AppendJumble32(jstate, bytesOf(expr.funcformat$, "e32"));
}

export function _jumbleA_Star(jstate: JumbleState, node: Node): void {
  const expr: A_Star = node as any as A_Star;
}

export function _jumbleA_Indices(jstate: JumbleState, node: Node): void {
  const expr: A_Indices = node as any as A_Indices;
  AppendJumble8(jstate, bytesOf(expr.is_slice$, "bool"));
  _jumbleNode(jstate, expr.lidx);
  _jumbleNode(jstate, expr.uidx);
}

export function _jumbleA_Indirection(jstate: JumbleState, node: Node): void {
  const expr: A_Indirection = node as any as A_Indirection;
  _jumbleNode(jstate, expr.arg);
  _jumbleNode(jstate, expr.indirection as any as Node);
}

export function _jumbleA_ArrayExpr(jstate: JumbleState, node: Node): void {
  const expr: A_ArrayExpr = node as any as A_ArrayExpr;
  _jumbleNode(jstate, expr.elements as any as Node);
}

export function _jumbleResTarget(jstate: JumbleState, node: Node): void {
  const expr: ResTarget = node as any as ResTarget;
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.indirection as any as Node);
  _jumbleNode(jstate, expr.val);
}

export function _jumbleMultiAssignRef(jstate: JumbleState, node: Node): void {
  const expr: MultiAssignRef = node as any as MultiAssignRef;
  _jumbleNode(jstate, expr.source);
  AppendJumble32(jstate, bytesOf(expr.colno$, "i32"));
  AppendJumble32(jstate, bytesOf(expr.ncolumns$, "i32"));
}

export function _jumbleSortBy(jstate: JumbleState, node: Node): void {
  const expr: SortBy = node as any as SortBy;
  _jumbleNode(jstate, expr.node);
  AppendJumble32(jstate, bytesOf(expr.sortby_dir$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.sortby_nulls$, "e32"));
  _jumbleNode(jstate, expr.useOp as any as Node);
}

export function _jumbleWindowDef(jstate: JumbleState, node: Node): void {
  const expr: WindowDef = node as any as WindowDef;
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.refname) {
    AppendJumble(jstate, expr.refname, strlen(expr.refname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.partitionClause as any as Node);
  _jumbleNode(jstate, expr.orderClause as any as Node);
  AppendJumble32(jstate, bytesOf(expr.frameOptions$, "i32"));
  _jumbleNode(jstate, expr.startOffset);
  _jumbleNode(jstate, expr.endOffset);
}

export function _jumbleRangeSubselect(jstate: JumbleState, node: Node): void {
  const expr: RangeSubselect = node as any as RangeSubselect;
  AppendJumble8(jstate, bytesOf(expr.lateral$, "bool"));
  _jumbleNode(jstate, expr.subquery);
  _jumbleNode(jstate, expr.alias as any as Node);
}

export function _jumbleRangeFunction(jstate: JumbleState, node: Node): void {
  const expr: RangeFunction = node as any as RangeFunction;
  AppendJumble8(jstate, bytesOf(expr.lateral$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.ordinality$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.is_rowsfrom$, "bool"));
  _jumbleNode(jstate, expr.functions as any as Node);
  _jumbleNode(jstate, expr.alias as any as Node);
  _jumbleNode(jstate, expr.coldeflist as any as Node);
}

export function _jumbleRangeTableFunc(jstate: JumbleState, node: Node): void {
  const expr: RangeTableFunc = node as any as RangeTableFunc;
  AppendJumble8(jstate, bytesOf(expr.lateral$, "bool"));
  _jumbleNode(jstate, expr.docexpr);
  _jumbleNode(jstate, expr.rowexpr);
  _jumbleNode(jstate, expr.namespaces as any as Node);
  _jumbleNode(jstate, expr.columns as any as Node);
  _jumbleNode(jstate, expr.alias as any as Node);
}

export function _jumbleRangeTableFuncCol(jstate: JumbleState, node: Node): void {
  const expr: RangeTableFuncCol = node as any as RangeTableFuncCol;
  if (expr.colname) {
    AppendJumble(jstate, expr.colname, strlen(expr.colname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.typeName as any as Node);
  AppendJumble8(jstate, bytesOf(expr.for_ordinality$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.is_not_null$, "bool"));
  _jumbleNode(jstate, expr.colexpr);
  _jumbleNode(jstate, expr.coldefexpr);
}

export function _jumbleRangeTableSample(jstate: JumbleState, node: Node): void {
  const expr: RangeTableSample = node as any as RangeTableSample;
  _jumbleNode(jstate, expr.relation);
  _jumbleNode(jstate, expr.method as any as Node);
  _jumbleNode(jstate, expr.args as any as Node);
  _jumbleNode(jstate, expr.repeatable);
}

export function _jumbleColumnDef(jstate: JumbleState, node: Node): void {
  const expr: ColumnDef = node as any as ColumnDef;
  if (expr.colname) {
    AppendJumble(jstate, expr.colname, strlen(expr.colname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.typeName as any as Node);
  if (expr.compression) {
    AppendJumble(jstate, expr.compression, strlen(expr.compression) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble16(jstate, bytesOf(expr.inhcount$, "i16"));
  AppendJumble8(jstate, bytesOf(expr.is_local$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.is_not_null$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.is_from_type$, "bool"));
  AppendJumble8(jstate, fieldRef(expr, "storage", "i8"));
  if (expr.storage_name) {
    AppendJumble(jstate, expr.storage_name, strlen(expr.storage_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.raw_default);
  _jumbleNode(jstate, expr.cooked_default);
  AppendJumble8(jstate, fieldRef(expr, "identity", "i8"));
  _jumbleNode(jstate, expr.identitySequence as any as Node);
  AppendJumble8(jstate, fieldRef(expr, "generated", "i8"));
  _jumbleNode(jstate, expr.collClause as any as Node);
  AppendJumble32(jstate, bytesOf(expr.collOid$, "u32"));
  _jumbleNode(jstate, expr.constraints as any as Node);
  _jumbleNode(jstate, expr.fdwoptions as any as Node);
}

export function _jumbleTableLikeClause(jstate: JumbleState, node: Node): void {
  const expr: TableLikeClause = node as any as TableLikeClause;
  _jumbleNode(jstate, expr.relation as any as Node);
  AppendJumble32(jstate, bytesOf(expr.options$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.relationOid$, "u32"));
}

export function _jumbleIndexElem(jstate: JumbleState, node: Node): void {
  const expr: IndexElem = node as any as IndexElem;
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.expr);
  if (expr.indexcolname) {
    AppendJumble(jstate, expr.indexcolname, strlen(expr.indexcolname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.collation as any as Node);
  _jumbleNode(jstate, expr.opclass as any as Node);
  _jumbleNode(jstate, expr.opclassopts as any as Node);
  AppendJumble32(jstate, bytesOf(expr.ordering$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.nulls_ordering$, "e32"));
}

export function _jumbleDefElem(jstate: JumbleState, node: Node): void {
  const expr: DefElem = node as any as DefElem;
  if (expr.defnamespace) {
    AppendJumble(jstate, expr.defnamespace, strlen(expr.defnamespace) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.defname) {
    AppendJumble(jstate, expr.defname, strlen(expr.defname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.arg);
  AppendJumble32(jstate, bytesOf(expr.defaction$, "e32"));
}

export function _jumbleLockingClause(jstate: JumbleState, node: Node): void {
  const expr: LockingClause = node as any as LockingClause;
  _jumbleNode(jstate, expr.lockedRels as any as Node);
  AppendJumble32(jstate, bytesOf(expr.strength$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.waitPolicy$, "e32"));
}

export function _jumbleXmlSerialize(jstate: JumbleState, node: Node): void {
  const expr: XmlSerialize = node as any as XmlSerialize;
  AppendJumble32(jstate, bytesOf(expr.xmloption$, "e32"));
  _jumbleNode(jstate, expr.expr);
  _jumbleNode(jstate, expr.typeName as any as Node);
  AppendJumble8(jstate, bytesOf(expr.indent$, "bool"));
}

export function _jumblePartitionElem(jstate: JumbleState, node: Node): void {
  const expr: PartitionElem = node as any as PartitionElem;
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.expr);
  _jumbleNode(jstate, expr.collation as any as Node);
  _jumbleNode(jstate, expr.opclass as any as Node);
}

export function _jumblePartitionSpec(jstate: JumbleState, node: Node): void {
  const expr: PartitionSpec = node as any as PartitionSpec;
  AppendJumble32(jstate, bytesOf(expr.strategy$, "e32"));
  _jumbleNode(jstate, expr.partParams as any as Node);
}

export function _jumblePartitionBoundSpec(jstate: JumbleState, node: Node): void {
  const expr: PartitionBoundSpec = node as any as PartitionBoundSpec;
  AppendJumble8(jstate, fieldRef(expr, "strategy", "i8"));
  AppendJumble8(jstate, bytesOf(expr.is_default$, "bool"));
  AppendJumble32(jstate, bytesOf(expr.modulus$, "i32"));
  AppendJumble32(jstate, bytesOf(expr.remainder$, "i32"));
  _jumbleNode(jstate, expr.listdatums as any as Node);
  _jumbleNode(jstate, expr.lowerdatums as any as Node);
  _jumbleNode(jstate, expr.upperdatums as any as Node);
}

export function _jumblePartitionRangeDatum(jstate: JumbleState, node: Node): void {
  const expr: PartitionRangeDatum = node as any as PartitionRangeDatum;
  AppendJumble32(jstate, bytesOf(expr.kind$, "e32"));
  _jumbleNode(jstate, expr.value);
}

export function _jumblePartitionCmd(jstate: JumbleState, node: Node): void {
  const expr: PartitionCmd = node as any as PartitionCmd;
  _jumbleNode(jstate, expr.name as any as Node);
  _jumbleNode(jstate, expr.bound as any as Node);
  AppendJumble8(jstate, bytesOf(expr.concurrent$, "bool"));
}

export function _jumbleRangeTblEntry(jstate: JumbleState, node: Node): void {
  const expr: RangeTblEntry = node as any as RangeTblEntry;
  _jumbleRangeTblEntry_eref(jstate, expr, expr.eref);
  AppendJumble32(jstate, bytesOf(expr.rtekind$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.inh$, "bool"));
  _jumbleNode(jstate, expr.tablesample as any as Node);
  _jumbleNode(jstate, expr.subquery as any as Node);
  AppendJumble32(jstate, bytesOf(expr.jointype$, "e32"));
  _jumbleNode(jstate, expr.functions as any as Node);
  AppendJumble8(jstate, bytesOf(expr.funcordinality$, "bool"));
  _jumbleNode(jstate, expr.tablefunc as any as Node);
  _jumbleNode(jstate, expr.values_lists as any as Node);
  if (expr.ctename) {
    AppendJumble(jstate, expr.ctename, strlen(expr.ctename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble32(jstate, bytesOf(expr.ctelevelsup$, "u32"));
  if (expr.enrname) {
    AppendJumble(jstate, expr.enrname, strlen(expr.enrname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.groupexprs as any as Node);
}

export function _jumbleRTEPermissionInfo(jstate: JumbleState, node: Node): void {
  const expr: RTEPermissionInfo = node as any as RTEPermissionInfo;
  AppendJumble32(jstate, bytesOf(expr.relid$, "u32"));
  AppendJumble8(jstate, bytesOf(expr.inh$, "bool"));
  AppendJumble64(jstate, bytesOf(expr.requiredPerms$, "u64"));
  AppendJumble32(jstate, bytesOf(expr.checkAsUser$, "u32"));
  _jumbleNode(jstate, expr.selectedCols as any as Node);
  _jumbleNode(jstate, expr.insertedCols as any as Node);
  _jumbleNode(jstate, expr.updatedCols as any as Node);
}

export function _jumbleRangeTblFunction(jstate: JumbleState, node: Node): void {
  const expr: RangeTblFunction = node as any as RangeTblFunction;
  _jumbleNode(jstate, expr.funcexpr);
}

export function _jumbleTableSampleClause(jstate: JumbleState, node: Node): void {
  const expr: TableSampleClause = node as any as TableSampleClause;
  AppendJumble32(jstate, bytesOf(expr.tsmhandler$, "u32"));
  _jumbleNode(jstate, expr.args as any as Node);
  _jumbleNode(jstate, expr.repeatable as any as Node);
}

export function _jumbleWithCheckOption(jstate: JumbleState, node: Node): void {
  const expr: WithCheckOption = node as any as WithCheckOption;
  AppendJumble32(jstate, bytesOf(expr.kind$, "e32"));
  if (expr.relname) {
    AppendJumble(jstate, expr.relname, strlen(expr.relname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.polname) {
    AppendJumble(jstate, expr.polname, strlen(expr.polname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.qual);
  AppendJumble8(jstate, bytesOf(expr.cascaded$, "bool"));
}

export function _jumbleSortGroupClause(jstate: JumbleState, node: Node): void {
  const expr: SortGroupClause = node as any as SortGroupClause;
  AppendJumble32(jstate, bytesOf(expr.tleSortGroupRef$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.eqop$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.sortop$, "u32"));
  AppendJumble8(jstate, bytesOf(expr.reverse_sort$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.nulls_first$, "bool"));
}

export function _jumbleGroupingSet(jstate: JumbleState, node: Node): void {
  const expr: GroupingSet = node as any as GroupingSet;
  _jumbleNode(jstate, expr.content as any as Node);
}

export function _jumbleWindowClause(jstate: JumbleState, node: Node): void {
  const expr: WindowClause = node as any as WindowClause;
  _jumbleNode(jstate, expr.partitionClause as any as Node);
  _jumbleNode(jstate, expr.orderClause as any as Node);
  AppendJumble32(jstate, bytesOf(expr.frameOptions$, "i32"));
  _jumbleNode(jstate, expr.startOffset);
  _jumbleNode(jstate, expr.endOffset);
  AppendJumble32(jstate, bytesOf(expr.winref$, "u32"));
}

export function _jumbleRowMarkClause(jstate: JumbleState, node: Node): void {
  const expr: RowMarkClause = node as any as RowMarkClause;
  AppendJumble32(jstate, bytesOf(expr.rti$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.strength$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.waitPolicy$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.pushedDown$, "bool"));
}

export function _jumbleWithClause(jstate: JumbleState, node: Node): void {
  const expr: WithClause = node as any as WithClause;
  _jumbleNode(jstate, expr.ctes as any as Node);
  AppendJumble8(jstate, bytesOf(expr.recursive$, "bool"));
}

export function _jumbleInferClause(jstate: JumbleState, node: Node): void {
  const expr: InferClause = node as any as InferClause;
  _jumbleNode(jstate, expr.indexElems as any as Node);
  _jumbleNode(jstate, expr.whereClause);
  if (expr.conname) {
    AppendJumble(jstate, expr.conname, strlen(expr.conname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleOnConflictClause(jstate: JumbleState, node: Node): void {
  const expr: OnConflictClause = node as any as OnConflictClause;
  AppendJumble32(jstate, bytesOf(expr.action$, "e32"));
  _jumbleNode(jstate, expr.infer as any as Node);
  AppendJumble32(jstate, bytesOf(expr.lockStrength$, "e32"));
  _jumbleNode(jstate, expr.targetList as any as Node);
  _jumbleNode(jstate, expr.whereClause);
}

export function _jumbleCTESearchClause(jstate: JumbleState, node: Node): void {
  const expr: CTESearchClause = node as any as CTESearchClause;
  _jumbleNode(jstate, expr.search_col_list as any as Node);
  AppendJumble8(jstate, bytesOf(expr.search_breadth_first$, "bool"));
  if (expr.search_seq_column) {
    AppendJumble(jstate, expr.search_seq_column, strlen(expr.search_seq_column) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleCTECycleClause(jstate: JumbleState, node: Node): void {
  const expr: CTECycleClause = node as any as CTECycleClause;
  _jumbleNode(jstate, expr.cycle_col_list as any as Node);
  if (expr.cycle_mark_column) {
    AppendJumble(jstate, expr.cycle_mark_column, strlen(expr.cycle_mark_column) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.cycle_mark_value);
  _jumbleNode(jstate, expr.cycle_mark_default);
  if (expr.cycle_path_column) {
    AppendJumble(jstate, expr.cycle_path_column, strlen(expr.cycle_path_column) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble32(jstate, bytesOf(expr.cycle_mark_type$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.cycle_mark_typmod$, "i32"));
  AppendJumble32(jstate, bytesOf(expr.cycle_mark_collation$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.cycle_mark_neop$, "u32"));
}

export function _jumbleCommonTableExpr(jstate: JumbleState, node: Node): void {
  const expr: CommonTableExpr = node as any as CommonTableExpr;
  if (expr.ctename) {
    AppendJumble(jstate, expr.ctename, strlen(expr.ctename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble32(jstate, bytesOf(expr.ctematerialized$, "e32"));
  _jumbleNode(jstate, expr.ctequery);
}

export function _jumbleMergeWhenClause(jstate: JumbleState, node: Node): void {
  const expr: MergeWhenClause = node as any as MergeWhenClause;
  AppendJumble32(jstate, bytesOf(expr.matchKind$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.commandType$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.override$, "e32"));
  _jumbleNode(jstate, expr.condition);
  _jumbleNode(jstate, expr.targetList as any as Node);
  _jumbleNode(jstate, expr.values as any as Node);
}

export function _jumbleReturningOption(jstate: JumbleState, node: Node): void {
  const expr: ReturningOption = node as any as ReturningOption;
  AppendJumble32(jstate, bytesOf(expr.option$, "e32"));
  if (expr.value) {
    AppendJumble(jstate, expr.value, strlen(expr.value) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleReturningClause(jstate: JumbleState, node: Node): void {
  const expr: ReturningClause = node as any as ReturningClause;
  _jumbleNode(jstate, expr.options as any as Node);
  _jumbleNode(jstate, expr.exprs as any as Node);
}

export function _jumbleTriggerTransition(jstate: JumbleState, node: Node): void {
  const expr: TriggerTransition = node as any as TriggerTransition;
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.isNew$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.isTable$, "bool"));
}

export function _jumbleJsonOutput(jstate: JumbleState, node: Node): void {
  const expr: JsonOutput = node as any as JsonOutput;
  _jumbleNode(jstate, expr.typeName as any as Node);
  _jumbleNode(jstate, expr.returning as any as Node);
}

export function _jumbleJsonArgument(jstate: JumbleState, node: Node): void {
  const expr: JsonArgument = node as any as JsonArgument;
  _jumbleNode(jstate, expr.val as any as Node);
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleJsonFuncExpr(jstate: JumbleState, node: Node): void {
  const expr: JsonFuncExpr = node as any as JsonFuncExpr;
  AppendJumble32(jstate, bytesOf(expr.op$, "e32"));
  if (expr.column_name) {
    AppendJumble(jstate, expr.column_name, strlen(expr.column_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.context_item as any as Node);
  _jumbleNode(jstate, expr.pathspec);
  _jumbleNode(jstate, expr.passing as any as Node);
  _jumbleNode(jstate, expr.output as any as Node);
  _jumbleNode(jstate, expr.on_empty as any as Node);
  _jumbleNode(jstate, expr.on_error as any as Node);
  AppendJumble32(jstate, bytesOf(expr.wrapper$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.quotes$, "e32"));
}

export function _jumbleJsonTablePathSpec(jstate: JumbleState, node: Node): void {
  const expr: JsonTablePathSpec = node as any as JsonTablePathSpec;
  _jumbleNode(jstate, expr.string);
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleJsonTable(jstate: JumbleState, node: Node): void {
  const expr: JsonTable = node as any as JsonTable;
  _jumbleNode(jstate, expr.context_item as any as Node);
  _jumbleNode(jstate, expr.pathspec as any as Node);
  _jumbleNode(jstate, expr.passing as any as Node);
  _jumbleNode(jstate, expr.columns as any as Node);
  _jumbleNode(jstate, expr.on_error as any as Node);
  _jumbleNode(jstate, expr.alias as any as Node);
  AppendJumble8(jstate, bytesOf(expr.lateral$, "bool"));
}

export function _jumbleJsonTableColumn(jstate: JumbleState, node: Node): void {
  const expr: JsonTableColumn = node as any as JsonTableColumn;
  AppendJumble32(jstate, bytesOf(expr.coltype$, "e32"));
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.typeName as any as Node);
  _jumbleNode(jstate, expr.pathspec as any as Node);
  _jumbleNode(jstate, expr.format as any as Node);
  AppendJumble32(jstate, bytesOf(expr.wrapper$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.quotes$, "e32"));
  _jumbleNode(jstate, expr.columns as any as Node);
  _jumbleNode(jstate, expr.on_empty as any as Node);
  _jumbleNode(jstate, expr.on_error as any as Node);
}

export function _jumbleJsonKeyValue(jstate: JumbleState, node: Node): void {
  const expr: JsonKeyValue = node as any as JsonKeyValue;
  _jumbleNode(jstate, expr.key as any as Node);
  _jumbleNode(jstate, expr.value as any as Node);
}

export function _jumbleJsonParseExpr(jstate: JumbleState, node: Node): void {
  const expr: JsonParseExpr = node as any as JsonParseExpr;
  _jumbleNode(jstate, expr.expr as any as Node);
  _jumbleNode(jstate, expr.output as any as Node);
  AppendJumble8(jstate, bytesOf(expr.unique_keys$, "bool"));
}

export function _jumbleJsonScalarExpr(jstate: JumbleState, node: Node): void {
  const expr: JsonScalarExpr = node as any as JsonScalarExpr;
  _jumbleNode(jstate, expr.expr as any as Node);
  _jumbleNode(jstate, expr.output as any as Node);
}

export function _jumbleJsonSerializeExpr(jstate: JumbleState, node: Node): void {
  const expr: JsonSerializeExpr = node as any as JsonSerializeExpr;
  _jumbleNode(jstate, expr.expr as any as Node);
  _jumbleNode(jstate, expr.output as any as Node);
}

export function _jumbleJsonObjectConstructor(jstate: JumbleState, node: Node): void {
  const expr: JsonObjectConstructor = node as any as JsonObjectConstructor;
  _jumbleNode(jstate, expr.exprs as any as Node);
  _jumbleNode(jstate, expr.output as any as Node);
  AppendJumble8(jstate, bytesOf(expr.absent_on_null$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.unique$, "bool"));
}

export function _jumbleJsonArrayConstructor(jstate: JumbleState, node: Node): void {
  const expr: JsonArrayConstructor = node as any as JsonArrayConstructor;
  _jumbleNode(jstate, expr.exprs as any as Node);
  _jumbleNode(jstate, expr.output as any as Node);
  AppendJumble8(jstate, bytesOf(expr.absent_on_null$, "bool"));
}

export function _jumbleJsonArrayQueryConstructor(jstate: JumbleState, node: Node): void {
  const expr: JsonArrayQueryConstructor = node as any as JsonArrayQueryConstructor;
  _jumbleNode(jstate, expr.query);
  _jumbleNode(jstate, expr.output as any as Node);
  _jumbleNode(jstate, expr.format as any as Node);
  AppendJumble8(jstate, bytesOf(expr.absent_on_null$, "bool"));
}

export function _jumbleJsonAggConstructor(jstate: JumbleState, node: Node): void {
  const expr: JsonAggConstructor = node as any as JsonAggConstructor;
  _jumbleNode(jstate, expr.output as any as Node);
  _jumbleNode(jstate, expr.agg_filter);
  _jumbleNode(jstate, expr.agg_order as any as Node);
  _jumbleNode(jstate, expr.over as any as Node);
}

export function _jumbleJsonObjectAgg(jstate: JumbleState, node: Node): void {
  const expr: JsonObjectAgg = node as any as JsonObjectAgg;
  _jumbleNode(jstate, expr.constructor_ as any as Node);
  _jumbleNode(jstate, expr.arg as any as Node);
  AppendJumble8(jstate, bytesOf(expr.absent_on_null$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.unique$, "bool"));
}

export function _jumbleJsonArrayAgg(jstate: JumbleState, node: Node): void {
  const expr: JsonArrayAgg = node as any as JsonArrayAgg;
  _jumbleNode(jstate, expr.constructor_ as any as Node);
  _jumbleNode(jstate, expr.arg as any as Node);
  AppendJumble8(jstate, bytesOf(expr.absent_on_null$, "bool"));
}

export function _jumbleInsertStmt(jstate: JumbleState, node: Node): void {
  const expr: InsertStmt = node as any as InsertStmt;
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.cols as any as Node);
  _jumbleNode(jstate, expr.selectStmt);
  _jumbleNode(jstate, expr.onConflictClause as any as Node);
  _jumbleNode(jstate, expr.returningClause as any as Node);
  _jumbleNode(jstate, expr.withClause as any as Node);
  AppendJumble32(jstate, bytesOf(expr.override$, "e32"));
}

export function _jumbleDeleteStmt(jstate: JumbleState, node: Node): void {
  const expr: DeleteStmt = node as any as DeleteStmt;
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.usingClause as any as Node);
  _jumbleNode(jstate, expr.whereClause);
  _jumbleNode(jstate, expr.returningClause as any as Node);
  _jumbleNode(jstate, expr.withClause as any as Node);
}

export function _jumbleUpdateStmt(jstate: JumbleState, node: Node): void {
  const expr: UpdateStmt = node as any as UpdateStmt;
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.targetList as any as Node);
  _jumbleNode(jstate, expr.whereClause);
  _jumbleNode(jstate, expr.fromClause as any as Node);
  _jumbleNode(jstate, expr.returningClause as any as Node);
  _jumbleNode(jstate, expr.withClause as any as Node);
}

export function _jumbleMergeStmt(jstate: JumbleState, node: Node): void {
  const expr: MergeStmt = node as any as MergeStmt;
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.sourceRelation);
  _jumbleNode(jstate, expr.joinCondition);
  _jumbleNode(jstate, expr.mergeWhenClauses as any as Node);
  _jumbleNode(jstate, expr.returningClause as any as Node);
  _jumbleNode(jstate, expr.withClause as any as Node);
}

export function _jumbleSelectStmt(jstate: JumbleState, node: Node): void {
  const expr: SelectStmt = node as any as SelectStmt;
  _jumbleNode(jstate, expr.distinctClause as any as Node);
  _jumbleNode(jstate, expr.intoClause as any as Node);
  _jumbleNode(jstate, expr.targetList as any as Node);
  _jumbleNode(jstate, expr.fromClause as any as Node);
  _jumbleNode(jstate, expr.whereClause);
  _jumbleNode(jstate, expr.groupClause as any as Node);
  AppendJumble8(jstate, bytesOf(expr.groupDistinct$, "bool"));
  _jumbleNode(jstate, expr.havingClause);
  _jumbleNode(jstate, expr.windowClause as any as Node);
  _jumbleNode(jstate, expr.valuesLists as any as Node);
  _jumbleNode(jstate, expr.sortClause as any as Node);
  _jumbleNode(jstate, expr.limitOffset);
  _jumbleNode(jstate, expr.limitCount);
  AppendJumble32(jstate, bytesOf(expr.limitOption$, "e32"));
  _jumbleNode(jstate, expr.lockingClause as any as Node);
  _jumbleNode(jstate, expr.withClause as any as Node);
  AppendJumble32(jstate, bytesOf(expr.op$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.all$, "bool"));
  _jumbleNode(jstate, expr.larg as any as Node);
  _jumbleNode(jstate, expr.rarg as any as Node);
}

export function _jumbleSetOperationStmt(jstate: JumbleState, node: Node): void {
  const expr: SetOperationStmt = node as any as SetOperationStmt;
  AppendJumble32(jstate, bytesOf(expr.op$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.all$, "bool"));
  _jumbleNode(jstate, expr.larg);
  _jumbleNode(jstate, expr.rarg);
}

export function _jumbleReturnStmt(jstate: JumbleState, node: Node): void {
  const expr: ReturnStmt = node as any as ReturnStmt;
  _jumbleNode(jstate, expr.returnval);
}

export function _jumblePLAssignStmt(jstate: JumbleState, node: Node): void {
  const expr: PLAssignStmt = node as any as PLAssignStmt;
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.indirection as any as Node);
  AppendJumble32(jstate, bytesOf(expr.nnames$, "i32"));
  _jumbleNode(jstate, expr.val as any as Node);
}

export function _jumbleCreateSchemaStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateSchemaStmt = node as any as CreateSchemaStmt;
  if (expr.schemaname) {
    AppendJumble(jstate, expr.schemaname, strlen(expr.schemaname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.authrole as any as Node);
  _jumbleNode(jstate, expr.schemaElts as any as Node);
  AppendJumble8(jstate, bytesOf(expr.if_not_exists$, "bool"));
}

export function _jumbleAlterTableStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterTableStmt = node as any as AlterTableStmt;
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.cmds as any as Node);
  AppendJumble32(jstate, bytesOf(expr.objtype$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
}

export function _jumbleAlterTableCmd(jstate: JumbleState, node: Node): void {
  const expr: AlterTableCmd = node as any as AlterTableCmd;
  AppendJumble32(jstate, bytesOf(expr.subtype$, "e32"));
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble16(jstate, bytesOf(expr.num$, "i16"));
  _jumbleNode(jstate, expr.newowner as any as Node);
  _jumbleNode(jstate, expr.def);
  AppendJumble32(jstate, bytesOf(expr.behavior$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.recurse$, "bool"));
}

export function _jumbleATAlterConstraint(jstate: JumbleState, node: Node): void {
  const expr: ATAlterConstraint = node as any as ATAlterConstraint;
  if (expr.conname) {
    AppendJumble(jstate, expr.conname, strlen(expr.conname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.alterEnforceability$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.is_enforced$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.alterDeferrability$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.deferrable$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.initdeferred$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.alterInheritability$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.noinherit$, "bool"));
}

export function _jumbleReplicaIdentityStmt(jstate: JumbleState, node: Node): void {
  const expr: ReplicaIdentityStmt = node as any as ReplicaIdentityStmt;
  AppendJumble8(jstate, fieldRef(expr, "identity_type", "i8"));
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleAlterCollationStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterCollationStmt = node as any as AlterCollationStmt;
  _jumbleNode(jstate, expr.collname as any as Node);
}

export function _jumbleAlterDomainStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterDomainStmt = node as any as AlterDomainStmt;
  AppendJumble32(jstate, bytesOf(expr.subtype$, "e32"));
  _jumbleNode(jstate, expr.typeName as any as Node);
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.def);
  AppendJumble32(jstate, bytesOf(expr.behavior$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
}

export function _jumbleGrantStmt(jstate: JumbleState, node: Node): void {
  const expr: GrantStmt = node as any as GrantStmt;
  AppendJumble8(jstate, bytesOf(expr.is_grant$, "bool"));
  AppendJumble32(jstate, bytesOf(expr.targtype$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.objtype$, "e32"));
  _jumbleNode(jstate, expr.objects as any as Node);
  _jumbleNode(jstate, expr.privileges as any as Node);
  _jumbleNode(jstate, expr.grantees as any as Node);
  AppendJumble8(jstate, bytesOf(expr.grant_option$, "bool"));
  _jumbleNode(jstate, expr.grantor as any as Node);
  AppendJumble32(jstate, bytesOf(expr.behavior$, "e32"));
}

export function _jumbleObjectWithArgs(jstate: JumbleState, node: Node): void {
  const expr: ObjectWithArgs = node as any as ObjectWithArgs;
  _jumbleNode(jstate, expr.objname as any as Node);
  _jumbleNode(jstate, expr.objargs as any as Node);
  _jumbleNode(jstate, expr.objfuncargs as any as Node);
  AppendJumble8(jstate, bytesOf(expr.args_unspecified$, "bool"));
}

export function _jumbleAccessPriv(jstate: JumbleState, node: Node): void {
  const expr: AccessPriv = node as any as AccessPriv;
  if (expr.priv_name) {
    AppendJumble(jstate, expr.priv_name, strlen(expr.priv_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.cols as any as Node);
}

export function _jumbleGrantRoleStmt(jstate: JumbleState, node: Node): void {
  const expr: GrantRoleStmt = node as any as GrantRoleStmt;
  _jumbleNode(jstate, expr.granted_roles as any as Node);
  _jumbleNode(jstate, expr.grantee_roles as any as Node);
  AppendJumble8(jstate, bytesOf(expr.is_grant$, "bool"));
  _jumbleNode(jstate, expr.opt as any as Node);
  _jumbleNode(jstate, expr.grantor as any as Node);
  AppendJumble32(jstate, bytesOf(expr.behavior$, "e32"));
}

export function _jumbleAlterDefaultPrivilegesStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterDefaultPrivilegesStmt = node as any as AlterDefaultPrivilegesStmt;
  _jumbleNode(jstate, expr.options as any as Node);
  _jumbleNode(jstate, expr.action as any as Node);
}

export function _jumbleCopyStmt(jstate: JumbleState, node: Node): void {
  const expr: CopyStmt = node as any as CopyStmt;
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.query);
  _jumbleNode(jstate, expr.attlist as any as Node);
  AppendJumble8(jstate, bytesOf(expr.is_from$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.is_program$, "bool"));
  if (expr.filename) {
    AppendJumble(jstate, expr.filename, strlen(expr.filename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
  _jumbleNode(jstate, expr.whereClause);
}

export function _jumbleVariableShowStmt(jstate: JumbleState, node: Node): void {
  const expr: VariableShowStmt = node as any as VariableShowStmt;
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleCreateStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateStmt = node as any as CreateStmt;
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.tableElts as any as Node);
  _jumbleNode(jstate, expr.inhRelations as any as Node);
  _jumbleNode(jstate, expr.partbound as any as Node);
  _jumbleNode(jstate, expr.partspec as any as Node);
  _jumbleNode(jstate, expr.ofTypename as any as Node);
  _jumbleNode(jstate, expr.constraints as any as Node);
  _jumbleNode(jstate, expr.nnconstraints as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
  AppendJumble32(jstate, bytesOf(expr.oncommit$, "e32"));
  if (expr.tablespacename) {
    AppendJumble(jstate, expr.tablespacename, strlen(expr.tablespacename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.accessMethod) {
    AppendJumble(jstate, expr.accessMethod, strlen(expr.accessMethod) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.if_not_exists$, "bool"));
}

export function _jumbleConstraint(jstate: JumbleState, node: Node): void {
  const expr: Constraint = node as any as Constraint;
  AppendJumble32(jstate, bytesOf(expr.contype$, "e32"));
  if (expr.conname) {
    AppendJumble(jstate, expr.conname, strlen(expr.conname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.deferrable$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.initdeferred$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.is_enforced$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.skip_validation$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.initially_valid$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.is_no_inherit$, "bool"));
  _jumbleNode(jstate, expr.raw_expr);
  if (expr.cooked_expr) {
    AppendJumble(jstate, expr.cooked_expr, strlen(expr.cooked_expr) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, fieldRef(expr, "generated_when", "i8"));
  AppendJumble8(jstate, fieldRef(expr, "generated_kind", "i8"));
  AppendJumble8(jstate, bytesOf(expr.nulls_not_distinct$, "bool"));
  _jumbleNode(jstate, expr.keys as any as Node);
  AppendJumble8(jstate, bytesOf(expr.without_overlaps$, "bool"));
  _jumbleNode(jstate, expr.including as any as Node);
  _jumbleNode(jstate, expr.exclusions as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
  if (expr.indexname) {
    AppendJumble(jstate, expr.indexname, strlen(expr.indexname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.indexspace) {
    AppendJumble(jstate, expr.indexspace, strlen(expr.indexspace) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.reset_default_tblspc$, "bool"));
  if (expr.access_method) {
    AppendJumble(jstate, expr.access_method, strlen(expr.access_method) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.where_clause);
  _jumbleNode(jstate, expr.pktable as any as Node);
  _jumbleNode(jstate, expr.fk_attrs as any as Node);
  _jumbleNode(jstate, expr.pk_attrs as any as Node);
  AppendJumble8(jstate, bytesOf(expr.fk_with_period$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.pk_with_period$, "bool"));
  AppendJumble8(jstate, fieldRef(expr, "fk_matchtype", "i8"));
  AppendJumble8(jstate, fieldRef(expr, "fk_upd_action", "i8"));
  AppendJumble8(jstate, fieldRef(expr, "fk_del_action", "i8"));
  _jumbleNode(jstate, expr.fk_del_set_cols as any as Node);
  _jumbleNode(jstate, expr.old_conpfeqop as any as Node);
  AppendJumble32(jstate, bytesOf(expr.old_pktable_oid$, "u32"));
}

export function _jumbleCreateTableSpaceStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateTableSpaceStmt = node as any as CreateTableSpaceStmt;
  if (expr.tablespacename) {
    AppendJumble(jstate, expr.tablespacename, strlen(expr.tablespacename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.owner as any as Node);
  if (expr.location) {
    AppendJumble(jstate, expr.location, strlen(expr.location) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleDropTableSpaceStmt(jstate: JumbleState, node: Node): void {
  const expr: DropTableSpaceStmt = node as any as DropTableSpaceStmt;
  if (expr.tablespacename) {
    AppendJumble(jstate, expr.tablespacename, strlen(expr.tablespacename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
}

export function _jumbleAlterTableSpaceOptionsStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterTableSpaceOptionsStmt = node as any as AlterTableSpaceOptionsStmt;
  if (expr.tablespacename) {
    AppendJumble(jstate, expr.tablespacename, strlen(expr.tablespacename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
  AppendJumble8(jstate, bytesOf(expr.isReset$, "bool"));
}

export function _jumbleAlterTableMoveAllStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterTableMoveAllStmt = node as any as AlterTableMoveAllStmt;
  if (expr.orig_tablespacename) {
    AppendJumble(jstate, expr.orig_tablespacename, strlen(expr.orig_tablespacename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble32(jstate, bytesOf(expr.objtype$, "e32"));
  _jumbleNode(jstate, expr.roles as any as Node);
  if (expr.new_tablespacename) {
    AppendJumble(jstate, expr.new_tablespacename, strlen(expr.new_tablespacename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.nowait$, "bool"));
}

export function _jumbleCreateExtensionStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateExtensionStmt = node as any as CreateExtensionStmt;
  if (expr.extname) {
    AppendJumble(jstate, expr.extname, strlen(expr.extname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.if_not_exists$, "bool"));
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterExtensionStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterExtensionStmt = node as any as AlterExtensionStmt;
  if (expr.extname) {
    AppendJumble(jstate, expr.extname, strlen(expr.extname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterExtensionContentsStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterExtensionContentsStmt = node as any as AlterExtensionContentsStmt;
  if (expr.extname) {
    AppendJumble(jstate, expr.extname, strlen(expr.extname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble32(jstate, bytesOf(expr.action$, "i32"));
  AppendJumble32(jstate, bytesOf(expr.objtype$, "e32"));
  _jumbleNode(jstate, expr.object);
}

export function _jumbleCreateFdwStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateFdwStmt = node as any as CreateFdwStmt;
  if (expr.fdwname) {
    AppendJumble(jstate, expr.fdwname, strlen(expr.fdwname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.func_options as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterFdwStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterFdwStmt = node as any as AlterFdwStmt;
  if (expr.fdwname) {
    AppendJumble(jstate, expr.fdwname, strlen(expr.fdwname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.func_options as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleCreateForeignServerStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateForeignServerStmt = node as any as CreateForeignServerStmt;
  if (expr.servername) {
    AppendJumble(jstate, expr.servername, strlen(expr.servername) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.servertype) {
    AppendJumble(jstate, expr.servertype, strlen(expr.servertype) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.version) {
    AppendJumble(jstate, expr.version, strlen(expr.version) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.fdwname) {
    AppendJumble(jstate, expr.fdwname, strlen(expr.fdwname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.if_not_exists$, "bool"));
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterForeignServerStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterForeignServerStmt = node as any as AlterForeignServerStmt;
  if (expr.servername) {
    AppendJumble(jstate, expr.servername, strlen(expr.servername) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.version) {
    AppendJumble(jstate, expr.version, strlen(expr.version) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
  AppendJumble8(jstate, bytesOf(expr.has_version$, "bool"));
}

export function _jumbleCreateForeignTableStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateForeignTableStmt = node as any as CreateForeignTableStmt;
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.tableElts as any as Node);
  _jumbleNode(jstate, expr.inhRelations as any as Node);
  _jumbleNode(jstate, expr.partbound as any as Node);
  _jumbleNode(jstate, expr.partspec as any as Node);
  _jumbleNode(jstate, expr.ofTypename as any as Node);
  _jumbleNode(jstate, expr.constraints as any as Node);
  _jumbleNode(jstate, expr.nnconstraints as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
  AppendJumble32(jstate, bytesOf(expr.oncommit$, "e32"));
  if (expr.tablespacename) {
    AppendJumble(jstate, expr.tablespacename, strlen(expr.tablespacename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.accessMethod) {
    AppendJumble(jstate, expr.accessMethod, strlen(expr.accessMethod) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.if_not_exists$, "bool"));
  if (expr.servername) {
    AppendJumble(jstate, expr.servername, strlen(expr.servername) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options_ as any as Node);
}

export function _jumbleCreateUserMappingStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateUserMappingStmt = node as any as CreateUserMappingStmt;
  _jumbleNode(jstate, expr.user as any as Node);
  if (expr.servername) {
    AppendJumble(jstate, expr.servername, strlen(expr.servername) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.if_not_exists$, "bool"));
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterUserMappingStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterUserMappingStmt = node as any as AlterUserMappingStmt;
  _jumbleNode(jstate, expr.user as any as Node);
  if (expr.servername) {
    AppendJumble(jstate, expr.servername, strlen(expr.servername) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleDropUserMappingStmt(jstate: JumbleState, node: Node): void {
  const expr: DropUserMappingStmt = node as any as DropUserMappingStmt;
  _jumbleNode(jstate, expr.user as any as Node);
  if (expr.servername) {
    AppendJumble(jstate, expr.servername, strlen(expr.servername) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
}

export function _jumbleImportForeignSchemaStmt(jstate: JumbleState, node: Node): void {
  const expr: ImportForeignSchemaStmt = node as any as ImportForeignSchemaStmt;
  if (expr.server_name) {
    AppendJumble(jstate, expr.server_name, strlen(expr.server_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.remote_schema) {
    AppendJumble(jstate, expr.remote_schema, strlen(expr.remote_schema) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.local_schema) {
    AppendJumble(jstate, expr.local_schema, strlen(expr.local_schema) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble32(jstate, bytesOf(expr.list_type$, "e32"));
  _jumbleNode(jstate, expr.table_list as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleCreatePolicyStmt(jstate: JumbleState, node: Node): void {
  const expr: CreatePolicyStmt = node as any as CreatePolicyStmt;
  if (expr.policy_name) {
    AppendJumble(jstate, expr.policy_name, strlen(expr.policy_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.table as any as Node);
  if (expr.cmd_name) {
    AppendJumble(jstate, expr.cmd_name, strlen(expr.cmd_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.permissive$, "bool"));
  _jumbleNode(jstate, expr.roles as any as Node);
  _jumbleNode(jstate, expr.qual);
  _jumbleNode(jstate, expr.with_check);
}

export function _jumbleAlterPolicyStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterPolicyStmt = node as any as AlterPolicyStmt;
  if (expr.policy_name) {
    AppendJumble(jstate, expr.policy_name, strlen(expr.policy_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.table as any as Node);
  _jumbleNode(jstate, expr.roles as any as Node);
  _jumbleNode(jstate, expr.qual);
  _jumbleNode(jstate, expr.with_check);
}

export function _jumbleCreateAmStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateAmStmt = node as any as CreateAmStmt;
  if (expr.amname) {
    AppendJumble(jstate, expr.amname, strlen(expr.amname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.handler_name as any as Node);
  AppendJumble8(jstate, fieldRef(expr, "amtype", "i8"));
}

export function _jumbleCreateTrigStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateTrigStmt = node as any as CreateTrigStmt;
  AppendJumble8(jstate, bytesOf(expr.replace$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.isconstraint$, "bool"));
  if (expr.trigname) {
    AppendJumble(jstate, expr.trigname, strlen(expr.trigname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.funcname as any as Node);
  _jumbleNode(jstate, expr.args as any as Node);
  AppendJumble8(jstate, bytesOf(expr.row$, "bool"));
  AppendJumble16(jstate, bytesOf(expr.timing$, "i16"));
  AppendJumble16(jstate, bytesOf(expr.events$, "i16"));
  _jumbleNode(jstate, expr.columns as any as Node);
  _jumbleNode(jstate, expr.whenClause);
  _jumbleNode(jstate, expr.transitionRels as any as Node);
  AppendJumble8(jstate, bytesOf(expr.deferrable$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.initdeferred$, "bool"));
  _jumbleNode(jstate, expr.constrrel as any as Node);
}

export function _jumbleCreateEventTrigStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateEventTrigStmt = node as any as CreateEventTrigStmt;
  if (expr.trigname) {
    AppendJumble(jstate, expr.trigname, strlen(expr.trigname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.eventname) {
    AppendJumble(jstate, expr.eventname, strlen(expr.eventname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.whenclause as any as Node);
  _jumbleNode(jstate, expr.funcname as any as Node);
}

export function _jumbleAlterEventTrigStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterEventTrigStmt = node as any as AlterEventTrigStmt;
  if (expr.trigname) {
    AppendJumble(jstate, expr.trigname, strlen(expr.trigname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, fieldRef(expr, "tgenabled", "i8"));
}

export function _jumbleCreatePLangStmt(jstate: JumbleState, node: Node): void {
  const expr: CreatePLangStmt = node as any as CreatePLangStmt;
  AppendJumble8(jstate, bytesOf(expr.replace$, "bool"));
  if (expr.plname) {
    AppendJumble(jstate, expr.plname, strlen(expr.plname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.plhandler as any as Node);
  _jumbleNode(jstate, expr.plinline as any as Node);
  _jumbleNode(jstate, expr.plvalidator as any as Node);
  AppendJumble8(jstate, bytesOf(expr.pltrusted$, "bool"));
}

export function _jumbleCreateRoleStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateRoleStmt = node as any as CreateRoleStmt;
  AppendJumble32(jstate, bytesOf(expr.stmt_type$, "e32"));
  if (expr.role) {
    AppendJumble(jstate, expr.role, strlen(expr.role) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterRoleStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterRoleStmt = node as any as AlterRoleStmt;
  _jumbleNode(jstate, expr.role as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
  AppendJumble32(jstate, bytesOf(expr.action$, "i32"));
}

export function _jumbleAlterRoleSetStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterRoleSetStmt = node as any as AlterRoleSetStmt;
  _jumbleNode(jstate, expr.role as any as Node);
  if (expr.database) {
    AppendJumble(jstate, expr.database, strlen(expr.database) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.setstmt as any as Node);
}

export function _jumbleDropRoleStmt(jstate: JumbleState, node: Node): void {
  const expr: DropRoleStmt = node as any as DropRoleStmt;
  _jumbleNode(jstate, expr.roles as any as Node);
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
}

export function _jumbleCreateSeqStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateSeqStmt = node as any as CreateSeqStmt;
  _jumbleNode(jstate, expr.sequence as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
  AppendJumble32(jstate, bytesOf(expr.ownerId$, "u32"));
  AppendJumble8(jstate, bytesOf(expr.for_identity$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.if_not_exists$, "bool"));
}

export function _jumbleAlterSeqStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterSeqStmt = node as any as AlterSeqStmt;
  _jumbleNode(jstate, expr.sequence as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
  AppendJumble8(jstate, bytesOf(expr.for_identity$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
}

export function _jumbleDefineStmt(jstate: JumbleState, node: Node): void {
  const expr: DefineStmt = node as any as DefineStmt;
  AppendJumble32(jstate, bytesOf(expr.kind$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.oldstyle$, "bool"));
  _jumbleNode(jstate, expr.defnames as any as Node);
  _jumbleNode(jstate, expr.args as any as Node);
  _jumbleNode(jstate, expr.definition as any as Node);
  AppendJumble8(jstate, bytesOf(expr.if_not_exists$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.replace$, "bool"));
}

export function _jumbleCreateDomainStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateDomainStmt = node as any as CreateDomainStmt;
  _jumbleNode(jstate, expr.domainname as any as Node);
  _jumbleNode(jstate, expr.typeName as any as Node);
  _jumbleNode(jstate, expr.collClause as any as Node);
  _jumbleNode(jstate, expr.constraints as any as Node);
}

export function _jumbleCreateOpClassStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateOpClassStmt = node as any as CreateOpClassStmt;
  _jumbleNode(jstate, expr.opclassname as any as Node);
  _jumbleNode(jstate, expr.opfamilyname as any as Node);
  if (expr.amname) {
    AppendJumble(jstate, expr.amname, strlen(expr.amname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.datatype as any as Node);
  _jumbleNode(jstate, expr.items as any as Node);
  AppendJumble8(jstate, bytesOf(expr.isDefault$, "bool"));
}

export function _jumbleCreateOpClassItem(jstate: JumbleState, node: Node): void {
  const expr: CreateOpClassItem = node as any as CreateOpClassItem;
  AppendJumble32(jstate, bytesOf(expr.itemtype$, "i32"));
  _jumbleNode(jstate, expr.name as any as Node);
  AppendJumble32(jstate, bytesOf(expr.number$, "i32"));
  _jumbleNode(jstate, expr.order_family as any as Node);
  _jumbleNode(jstate, expr.class_args as any as Node);
  _jumbleNode(jstate, expr.storedtype as any as Node);
}

export function _jumbleCreateOpFamilyStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateOpFamilyStmt = node as any as CreateOpFamilyStmt;
  _jumbleNode(jstate, expr.opfamilyname as any as Node);
  if (expr.amname) {
    AppendJumble(jstate, expr.amname, strlen(expr.amname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleAlterOpFamilyStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterOpFamilyStmt = node as any as AlterOpFamilyStmt;
  _jumbleNode(jstate, expr.opfamilyname as any as Node);
  if (expr.amname) {
    AppendJumble(jstate, expr.amname, strlen(expr.amname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.isDrop$, "bool"));
  _jumbleNode(jstate, expr.items as any as Node);
}

export function _jumbleDropStmt(jstate: JumbleState, node: Node): void {
  const expr: DropStmt = node as any as DropStmt;
  _jumbleNode(jstate, expr.objects as any as Node);
  AppendJumble32(jstate, bytesOf(expr.removeType$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.behavior$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.concurrent$, "bool"));
}

export function _jumbleTruncateStmt(jstate: JumbleState, node: Node): void {
  const expr: TruncateStmt = node as any as TruncateStmt;
  _jumbleNode(jstate, expr.relations as any as Node);
  AppendJumble8(jstate, bytesOf(expr.restart_seqs$, "bool"));
  AppendJumble32(jstate, bytesOf(expr.behavior$, "e32"));
}

export function _jumbleCommentStmt(jstate: JumbleState, node: Node): void {
  const expr: CommentStmt = node as any as CommentStmt;
  AppendJumble32(jstate, bytesOf(expr.objtype$, "e32"));
  _jumbleNode(jstate, expr.object);
  if (expr.comment) {
    AppendJumble(jstate, expr.comment, strlen(expr.comment) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleSecLabelStmt(jstate: JumbleState, node: Node): void {
  const expr: SecLabelStmt = node as any as SecLabelStmt;
  AppendJumble32(jstate, bytesOf(expr.objtype$, "e32"));
  _jumbleNode(jstate, expr.object);
  if (expr.provider) {
    AppendJumble(jstate, expr.provider, strlen(expr.provider) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.label) {
    AppendJumble(jstate, expr.label, strlen(expr.label) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleDeclareCursorStmt(jstate: JumbleState, node: Node): void {
  const expr: DeclareCursorStmt = node as any as DeclareCursorStmt;
  if (expr.portalname) {
    AppendJumble(jstate, expr.portalname, strlen(expr.portalname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble32(jstate, bytesOf(expr.options$, "i32"));
  _jumbleNode(jstate, expr.query);
}

export function _jumbleClosePortalStmt(jstate: JumbleState, node: Node): void {
  const expr: ClosePortalStmt = node as any as ClosePortalStmt;
  if (expr.portalname) {
    AppendJumble(jstate, expr.portalname, strlen(expr.portalname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleFetchStmt(jstate: JumbleState, node: Node): void {
  const expr: FetchStmt = node as any as FetchStmt;
  AppendJumble32(jstate, bytesOf(expr.direction$, "e32"));
  if (expr.portalname) {
    AppendJumble(jstate, expr.portalname, strlen(expr.portalname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.ismove$, "bool"));
  AppendJumble32(jstate, bytesOf(expr.direction_keyword$, "e32"));
  RecordConstLocation(jstate, false, expr.location, -1);
}

export function _jumbleIndexStmt(jstate: JumbleState, node: Node): void {
  const expr: IndexStmt = node as any as IndexStmt;
  if (expr.idxname) {
    AppendJumble(jstate, expr.idxname, strlen(expr.idxname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.relation as any as Node);
  if (expr.accessMethod) {
    AppendJumble(jstate, expr.accessMethod, strlen(expr.accessMethod) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.tableSpace) {
    AppendJumble(jstate, expr.tableSpace, strlen(expr.tableSpace) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.indexParams as any as Node);
  _jumbleNode(jstate, expr.indexIncludingParams as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
  _jumbleNode(jstate, expr.whereClause);
  _jumbleNode(jstate, expr.excludeOpNames as any as Node);
  if (expr.idxcomment) {
    AppendJumble(jstate, expr.idxcomment, strlen(expr.idxcomment) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble32(jstate, bytesOf(expr.indexOid$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.oldNumber$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.oldCreateSubid$, "u32"));
  AppendJumble32(jstate, bytesOf(expr.oldFirstRelfilelocatorSubid$, "u32"));
  AppendJumble8(jstate, bytesOf(expr.unique$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.nulls_not_distinct$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.primary$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.isconstraint$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.iswithoutoverlaps$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.deferrable$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.initdeferred$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.transformed$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.concurrent$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.if_not_exists$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.reset_default_tblspc$, "bool"));
}

export function _jumbleCreateStatsStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateStatsStmt = node as any as CreateStatsStmt;
  _jumbleNode(jstate, expr.defnames as any as Node);
  _jumbleNode(jstate, expr.stat_types as any as Node);
  _jumbleNode(jstate, expr.exprs as any as Node);
  _jumbleNode(jstate, expr.relations as any as Node);
  if (expr.stxcomment) {
    AppendJumble(jstate, expr.stxcomment, strlen(expr.stxcomment) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.transformed$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.if_not_exists$, "bool"));
  AppendJumble32(jstate, bytesOf(expr.owner$, "u32"));
}

export function _jumbleStatsElem(jstate: JumbleState, node: Node): void {
  const expr: StatsElem = node as any as StatsElem;
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.expr);
}

export function _jumbleAlterStatsStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterStatsStmt = node as any as AlterStatsStmt;
  _jumbleNode(jstate, expr.defnames as any as Node);
  _jumbleNode(jstate, expr.stxstattarget);
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
}

export function _jumbleCreateFunctionStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateFunctionStmt = node as any as CreateFunctionStmt;
  AppendJumble8(jstate, bytesOf(expr.is_procedure$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.replace$, "bool"));
  _jumbleNode(jstate, expr.funcname as any as Node);
  _jumbleNode(jstate, expr.parameters as any as Node);
  _jumbleNode(jstate, expr.returnType as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
  _jumbleNode(jstate, expr.sql_body);
}

export function _jumbleFunctionParameter(jstate: JumbleState, node: Node): void {
  const expr: FunctionParameter = node as any as FunctionParameter;
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.argType as any as Node);
  AppendJumble32(jstate, bytesOf(expr.mode$, "e32"));
  _jumbleNode(jstate, expr.defexpr);
}

export function _jumbleAlterFunctionStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterFunctionStmt = node as any as AlterFunctionStmt;
  AppendJumble32(jstate, bytesOf(expr.objtype$, "e32"));
  _jumbleNode(jstate, expr.func as any as Node);
  _jumbleNode(jstate, expr.actions as any as Node);
}

export function _jumbleDoStmt(jstate: JumbleState, node: Node): void {
  const expr: DoStmt = node as any as DoStmt;
  _jumbleNode(jstate, expr.args as any as Node);
}

export function _jumbleCallStmt(jstate: JumbleState, node: Node): void {
  const expr: CallStmt = node as any as CallStmt;
  _jumbleNode(jstate, expr.funcexpr as any as Node);
  _jumbleNode(jstate, expr.outargs as any as Node);
}

export function _jumbleRenameStmt(jstate: JumbleState, node: Node): void {
  const expr: RenameStmt = node as any as RenameStmt;
  AppendJumble32(jstate, bytesOf(expr.renameType$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.relationType$, "e32"));
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.object);
  if (expr.subname) {
    AppendJumble(jstate, expr.subname, strlen(expr.subname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.newname) {
    AppendJumble(jstate, expr.newname, strlen(expr.newname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble32(jstate, bytesOf(expr.behavior$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
}

export function _jumbleAlterObjectDependsStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterObjectDependsStmt = node as any as AlterObjectDependsStmt;
  AppendJumble32(jstate, bytesOf(expr.objectType$, "e32"));
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.object);
  _jumbleNode(jstate, expr.extname as any as Node);
  AppendJumble8(jstate, bytesOf(expr.remove$, "bool"));
}

export function _jumbleAlterObjectSchemaStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterObjectSchemaStmt = node as any as AlterObjectSchemaStmt;
  AppendJumble32(jstate, bytesOf(expr.objectType$, "e32"));
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.object);
  if (expr.newschema) {
    AppendJumble(jstate, expr.newschema, strlen(expr.newschema) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
}

export function _jumbleAlterOwnerStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterOwnerStmt = node as any as AlterOwnerStmt;
  AppendJumble32(jstate, bytesOf(expr.objectType$, "e32"));
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.object);
  _jumbleNode(jstate, expr.newowner as any as Node);
}

export function _jumbleAlterOperatorStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterOperatorStmt = node as any as AlterOperatorStmt;
  _jumbleNode(jstate, expr.opername as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterTypeStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterTypeStmt = node as any as AlterTypeStmt;
  _jumbleNode(jstate, expr.typeName as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleRuleStmt(jstate: JumbleState, node: Node): void {
  const expr: RuleStmt = node as any as RuleStmt;
  _jumbleNode(jstate, expr.relation as any as Node);
  if (expr.rulename) {
    AppendJumble(jstate, expr.rulename, strlen(expr.rulename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.whereClause);
  AppendJumble32(jstate, bytesOf(expr.event$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.instead$, "bool"));
  _jumbleNode(jstate, expr.actions as any as Node);
  AppendJumble8(jstate, bytesOf(expr.replace$, "bool"));
}

export function _jumbleNotifyStmt(jstate: JumbleState, node: Node): void {
  const expr: NotifyStmt = node as any as NotifyStmt;
  if (expr.conditionname) {
    AppendJumble(jstate, expr.conditionname, strlen(expr.conditionname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.payload) {
    AppendJumble(jstate, expr.payload, strlen(expr.payload) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleListenStmt(jstate: JumbleState, node: Node): void {
  const expr: ListenStmt = node as any as ListenStmt;
  if (expr.conditionname) {
    AppendJumble(jstate, expr.conditionname, strlen(expr.conditionname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleUnlistenStmt(jstate: JumbleState, node: Node): void {
  const expr: UnlistenStmt = node as any as UnlistenStmt;
  if (expr.conditionname) {
    AppendJumble(jstate, expr.conditionname, strlen(expr.conditionname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleTransactionStmt(jstate: JumbleState, node: Node): void {
  const expr: TransactionStmt = node as any as TransactionStmt;
  AppendJumble32(jstate, bytesOf(expr.kind$, "e32"));
  _jumbleNode(jstate, expr.options as any as Node);
  AppendJumble8(jstate, bytesOf(expr.chain$, "bool"));
  RecordConstLocation(jstate, false, expr.location, -1);
}

export function _jumbleCompositeTypeStmt(jstate: JumbleState, node: Node): void {
  const expr: CompositeTypeStmt = node as any as CompositeTypeStmt;
  _jumbleNode(jstate, expr.typevar as any as Node);
  _jumbleNode(jstate, expr.coldeflist as any as Node);
}

export function _jumbleCreateEnumStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateEnumStmt = node as any as CreateEnumStmt;
  _jumbleNode(jstate, expr.typeName as any as Node);
  _jumbleNode(jstate, expr.vals as any as Node);
}

export function _jumbleCreateRangeStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateRangeStmt = node as any as CreateRangeStmt;
  _jumbleNode(jstate, expr.typeName as any as Node);
  _jumbleNode(jstate, expr.params as any as Node);
}

export function _jumbleAlterEnumStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterEnumStmt = node as any as AlterEnumStmt;
  _jumbleNode(jstate, expr.typeName as any as Node);
  if (expr.oldVal) {
    AppendJumble(jstate, expr.oldVal, strlen(expr.oldVal) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.newVal) {
    AppendJumble(jstate, expr.newVal, strlen(expr.newVal) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.newValNeighbor) {
    AppendJumble(jstate, expr.newValNeighbor, strlen(expr.newValNeighbor) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.newValIsAfter$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.skipIfNewValExists$, "bool"));
}

export function _jumbleViewStmt(jstate: JumbleState, node: Node): void {
  const expr: ViewStmt = node as any as ViewStmt;
  _jumbleNode(jstate, expr.view as any as Node);
  _jumbleNode(jstate, expr.aliases as any as Node);
  _jumbleNode(jstate, expr.query);
  AppendJumble8(jstate, bytesOf(expr.replace$, "bool"));
  _jumbleNode(jstate, expr.options as any as Node);
  AppendJumble32(jstate, bytesOf(expr.withCheckOption$, "e32"));
}

export function _jumbleLoadStmt(jstate: JumbleState, node: Node): void {
  const expr: LoadStmt = node as any as LoadStmt;
  if (expr.filename) {
    AppendJumble(jstate, expr.filename, strlen(expr.filename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleCreatedbStmt(jstate: JumbleState, node: Node): void {
  const expr: CreatedbStmt = node as any as CreatedbStmt;
  if (expr.dbname) {
    AppendJumble(jstate, expr.dbname, strlen(expr.dbname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterDatabaseStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterDatabaseStmt = node as any as AlterDatabaseStmt;
  if (expr.dbname) {
    AppendJumble(jstate, expr.dbname, strlen(expr.dbname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterDatabaseRefreshCollStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterDatabaseRefreshCollStmt = node as any as AlterDatabaseRefreshCollStmt;
  if (expr.dbname) {
    AppendJumble(jstate, expr.dbname, strlen(expr.dbname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleAlterDatabaseSetStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterDatabaseSetStmt = node as any as AlterDatabaseSetStmt;
  if (expr.dbname) {
    AppendJumble(jstate, expr.dbname, strlen(expr.dbname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.setstmt as any as Node);
}

export function _jumbleDropdbStmt(jstate: JumbleState, node: Node): void {
  const expr: DropdbStmt = node as any as DropdbStmt;
  if (expr.dbname) {
    AppendJumble(jstate, expr.dbname, strlen(expr.dbname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterSystemStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterSystemStmt = node as any as AlterSystemStmt;
  _jumbleNode(jstate, expr.setstmt as any as Node);
}

export function _jumbleVacuumStmt(jstate: JumbleState, node: Node): void {
  const expr: VacuumStmt = node as any as VacuumStmt;
  _jumbleNode(jstate, expr.options as any as Node);
  _jumbleNode(jstate, expr.rels as any as Node);
  AppendJumble8(jstate, bytesOf(expr.is_vacuumcmd$, "bool"));
}

export function _jumbleVacuumRelation(jstate: JumbleState, node: Node): void {
  const expr: VacuumRelation = node as any as VacuumRelation;
  _jumbleNode(jstate, expr.relation as any as Node);
  AppendJumble32(jstate, bytesOf(expr.oid$, "u32"));
  _jumbleNode(jstate, expr.va_cols as any as Node);
}

export function _jumbleRepackStmt(jstate: JumbleState, node: Node): void {
  const expr: RepackStmt = node as any as RepackStmt;
  AppendJumble32(jstate, bytesOf(expr.command$, "e32"));
  _jumbleNode(jstate, expr.relation as any as Node);
  if (expr.indexname) {
    AppendJumble(jstate, expr.indexname, strlen(expr.indexname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.usingindex$, "bool"));
  _jumbleNode(jstate, expr.params as any as Node);
}

export function _jumbleExplainStmt(jstate: JumbleState, node: Node): void {
  const expr: ExplainStmt = node as any as ExplainStmt;
  _jumbleNode(jstate, expr.query);
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleCreateTableAsStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateTableAsStmt = node as any as CreateTableAsStmt;
  _jumbleNode(jstate, expr.query);
  _jumbleNode(jstate, expr.into as any as Node);
  AppendJumble32(jstate, bytesOf(expr.objtype$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.is_select_into$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.if_not_exists$, "bool"));
}

export function _jumbleRefreshMatViewStmt(jstate: JumbleState, node: Node): void {
  const expr: RefreshMatViewStmt = node as any as RefreshMatViewStmt;
  AppendJumble8(jstate, bytesOf(expr.concurrent$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.skipData$, "bool"));
  _jumbleNode(jstate, expr.relation as any as Node);
}

export function _jumbleCheckPointStmt(jstate: JumbleState, node: Node): void {
  const expr: CheckPointStmt = node as any as CheckPointStmt;
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleDiscardStmt(jstate: JumbleState, node: Node): void {
  const expr: DiscardStmt = node as any as DiscardStmt;
  AppendJumble32(jstate, bytesOf(expr.target$, "e32"));
}

export function _jumbleLockStmt(jstate: JumbleState, node: Node): void {
  const expr: LockStmt = node as any as LockStmt;
  _jumbleNode(jstate, expr.relations as any as Node);
  AppendJumble32(jstate, bytesOf(expr.mode$, "i32"));
  AppendJumble8(jstate, bytesOf(expr.nowait$, "bool"));
}

export function _jumbleConstraintsSetStmt(jstate: JumbleState, node: Node): void {
  const expr: ConstraintsSetStmt = node as any as ConstraintsSetStmt;
  _jumbleNode(jstate, expr.constraints as any as Node);
  AppendJumble8(jstate, bytesOf(expr.deferred$, "bool"));
}

export function _jumbleReindexStmt(jstate: JumbleState, node: Node): void {
  const expr: ReindexStmt = node as any as ReindexStmt;
  AppendJumble32(jstate, bytesOf(expr.kind$, "e32"));
  _jumbleNode(jstate, expr.relation as any as Node);
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.params as any as Node);
}

export function _jumbleCreateConversionStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateConversionStmt = node as any as CreateConversionStmt;
  _jumbleNode(jstate, expr.conversion_name as any as Node);
  if (expr.for_encoding_name) {
    AppendJumble(jstate, expr.for_encoding_name, strlen(expr.for_encoding_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.to_encoding_name) {
    AppendJumble(jstate, expr.to_encoding_name, strlen(expr.to_encoding_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.func_name as any as Node);
  AppendJumble8(jstate, bytesOf(expr.def$, "bool"));
}

export function _jumbleCreateCastStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateCastStmt = node as any as CreateCastStmt;
  _jumbleNode(jstate, expr.sourcetype as any as Node);
  _jumbleNode(jstate, expr.targettype as any as Node);
  _jumbleNode(jstate, expr.func as any as Node);
  AppendJumble32(jstate, bytesOf(expr.context$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.inout$, "bool"));
}

export function _jumbleCreateTransformStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateTransformStmt = node as any as CreateTransformStmt;
  AppendJumble8(jstate, bytesOf(expr.replace$, "bool"));
  _jumbleNode(jstate, expr.type_name as any as Node);
  if (expr.lang) {
    AppendJumble(jstate, expr.lang, strlen(expr.lang) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.fromsql as any as Node);
  _jumbleNode(jstate, expr.tosql as any as Node);
}

export function _jumblePrepareStmt(jstate: JumbleState, node: Node): void {
  const expr: PrepareStmt = node as any as PrepareStmt;
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.argtypes as any as Node);
  _jumbleNode(jstate, expr.query);
}

export function _jumbleExecuteStmt(jstate: JumbleState, node: Node): void {
  const expr: ExecuteStmt = node as any as ExecuteStmt;
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.params as any as Node);
}

export function _jumbleDeallocateStmt(jstate: JumbleState, node: Node): void {
  const expr: DeallocateStmt = node as any as DeallocateStmt;
  AppendJumble8(jstate, bytesOf(expr.isall$, "bool"));
  RecordConstLocation(jstate, false, expr.location, -1);
}

export function _jumbleDropOwnedStmt(jstate: JumbleState, node: Node): void {
  const expr: DropOwnedStmt = node as any as DropOwnedStmt;
  _jumbleNode(jstate, expr.roles as any as Node);
  AppendJumble32(jstate, bytesOf(expr.behavior$, "e32"));
}

export function _jumbleReassignOwnedStmt(jstate: JumbleState, node: Node): void {
  const expr: ReassignOwnedStmt = node as any as ReassignOwnedStmt;
  _jumbleNode(jstate, expr.roles as any as Node);
  _jumbleNode(jstate, expr.newrole as any as Node);
}

export function _jumbleAlterTSDictionaryStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterTSDictionaryStmt = node as any as AlterTSDictionaryStmt;
  _jumbleNode(jstate, expr.dictname as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterTSConfigurationStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterTSConfigurationStmt = node as any as AlterTSConfigurationStmt;
  AppendJumble32(jstate, bytesOf(expr.kind$, "e32"));
  _jumbleNode(jstate, expr.cfgname as any as Node);
  _jumbleNode(jstate, expr.tokentype as any as Node);
  _jumbleNode(jstate, expr.dicts as any as Node);
  AppendJumble8(jstate, bytesOf(expr.override$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.replace$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
}

export function _jumblePublicationTable(jstate: JumbleState, node: Node): void {
  const expr: PublicationTable = node as any as PublicationTable;
  _jumbleNode(jstate, expr.relation as any as Node);
  _jumbleNode(jstate, expr.whereClause);
  _jumbleNode(jstate, expr.columns as any as Node);
  AppendJumble8(jstate, bytesOf(expr.except$, "bool"));
}

export function _jumblePublicationObjSpec(jstate: JumbleState, node: Node): void {
  const expr: PublicationObjSpec = node as any as PublicationObjSpec;
  AppendJumble32(jstate, bytesOf(expr.pubobjtype$, "e32"));
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.pubtable as any as Node);
}

export function _jumblePublicationAllObjSpec(jstate: JumbleState, node: Node): void {
  const expr: PublicationAllObjSpec = node as any as PublicationAllObjSpec;
  AppendJumble32(jstate, bytesOf(expr.pubobjtype$, "e32"));
  _jumbleNode(jstate, expr.except_tables as any as Node);
}

export function _jumbleCreatePublicationStmt(jstate: JumbleState, node: Node): void {
  const expr: CreatePublicationStmt = node as any as CreatePublicationStmt;
  if (expr.pubname) {
    AppendJumble(jstate, expr.pubname, strlen(expr.pubname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
  _jumbleNode(jstate, expr.pubobjects as any as Node);
  AppendJumble8(jstate, bytesOf(expr.for_all_tables$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.for_all_sequences$, "bool"));
}

export function _jumbleAlterPublicationStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterPublicationStmt = node as any as AlterPublicationStmt;
  if (expr.pubname) {
    AppendJumble(jstate, expr.pubname, strlen(expr.pubname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.options as any as Node);
  _jumbleNode(jstate, expr.pubobjects as any as Node);
  AppendJumble32(jstate, bytesOf(expr.action$, "e32"));
  AppendJumble8(jstate, bytesOf(expr.for_all_tables$, "bool"));
  AppendJumble8(jstate, bytesOf(expr.for_all_sequences$, "bool"));
}

export function _jumbleCreateSubscriptionStmt(jstate: JumbleState, node: Node): void {
  const expr: CreateSubscriptionStmt = node as any as CreateSubscriptionStmt;
  if (expr.subname) {
    AppendJumble(jstate, expr.subname, strlen(expr.subname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.servername) {
    AppendJumble(jstate, expr.servername, strlen(expr.servername) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.conninfo) {
    AppendJumble(jstate, expr.conninfo, strlen(expr.conninfo) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.publication as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleAlterSubscriptionStmt(jstate: JumbleState, node: Node): void {
  const expr: AlterSubscriptionStmt = node as any as AlterSubscriptionStmt;
  AppendJumble32(jstate, bytesOf(expr.kind$, "e32"));
  if (expr.subname) {
    AppendJumble(jstate, expr.subname, strlen(expr.subname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.servername) {
    AppendJumble(jstate, expr.servername, strlen(expr.servername) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.conninfo) {
    AppendJumble(jstate, expr.conninfo, strlen(expr.conninfo) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  _jumbleNode(jstate, expr.publication as any as Node);
  _jumbleNode(jstate, expr.options as any as Node);
}

export function _jumbleDropSubscriptionStmt(jstate: JumbleState, node: Node): void {
  const expr: DropSubscriptionStmt = node as any as DropSubscriptionStmt;
  if (expr.subname) {
    AppendJumble(jstate, expr.subname, strlen(expr.subname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble8(jstate, bytesOf(expr.missing_ok$, "bool"));
  AppendJumble32(jstate, bytesOf(expr.behavior$, "e32"));
}

export function _jumbleWaitStmt(jstate: JumbleState, node: Node): void {
  const expr: WaitStmt = node as any as WaitStmt;
  _jumbleNode(jstate, expr.options as any as Node);
  RecordConstLocation(jstate, false, expr.lsn_location, -1);
}

export function _jumbleGroupByOrdering(jstate: JumbleState, node: Node): void {
  const expr: GroupByOrdering = node as any as GroupByOrdering;
  _jumbleNode(jstate, expr.pathkeys as any as Node);
  _jumbleNode(jstate, expr.clauses as any as Node);
}

export function _jumbleSubPlanRTInfo(jstate: JumbleState, node: Node): void {
  const expr: SubPlanRTInfo = node as any as SubPlanRTInfo;
  if (expr.plan_name) {
    AppendJumble(jstate, expr.plan_name, strlen(expr.plan_name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  AppendJumble32(jstate, bytesOf(expr.rtoffset$, "u32"));
  AppendJumble8(jstate, bytesOf(expr.dummy$, "bool"));
}

export function _jumbleElidedNode(jstate: JumbleState, node: Node): void {
  const expr: ElidedNode = node as any as ElidedNode;
  AppendJumble32(jstate, bytesOf(expr.plan_node_id$, "i32"));
  AppendJumble32(jstate, bytesOf(expr.elided_type$, "e32"));
  _jumbleNode(jstate, expr.relids as any as Node);
  _jumbleNode(jstate, expr.child_append_relid_sets as any as Node);
}

export function _jumbleExtensibleNode(jstate: JumbleState, node: Node): void {
  const expr: ExtensibleNode = node as any as ExtensibleNode;
  if (expr.extnodename) {
    AppendJumble(jstate, expr.extnodename, strlen(expr.extnodename) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleInteger(jstate: JumbleState, node: Node): void {
  const expr: Integer = node as any as Integer;
  AppendJumble32(jstate, bytesOf(expr.ival$, "i32"));
}

export function _jumbleFloat(jstate: JumbleState, node: Node): void {
  const expr: Float = node as any as Float;
  if (expr.fval) {
    AppendJumble(jstate, expr.fval, strlen(expr.fval) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleBoolean(jstate: JumbleState, node: Node): void {
  const expr: Boolean = node as any as Boolean;
  AppendJumble8(jstate, bytesOf(expr.boolval$, "bool"));
}

export function _jumbleString(jstate: JumbleState, node: Node): void {
  const expr: String = node as any as String;
  if (expr.sval) {
    AppendJumble(jstate, expr.sval, strlen(expr.sval) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function _jumbleBitString(jstate: JumbleState, node: Node): void {
  const expr: BitString = node as any as BitString;
  if (expr.bsval) {
    AppendJumble(jstate, expr.bsval, strlen(expr.bsval) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

// query serialization buffer size
// GUC parameters
export let compute_query_id: number = COMPUTE_QUERY_ID_AUTO;
export function set_compute_query_id(v: number): number { return (compute_query_id = v); }

// True when compute_query_id is ON or AUTO, and a module requests them.
//
// Note that IsQueryIdEnabled() should be used instead of checking
// query_id_enabled or compute_query_id directly when we want to know
// whether query identifiers are computed in the core or not.
export let query_id_enabled: boolean = false;
export function set_query_id_enabled(v: boolean): boolean { return (query_id_enabled = v); }

/**
 * Given a possibly multi-statement source string, confine our attention to the
 * relevant part of the string.
 */
export function CleanQuerytext(query_in: Ptr, location: Arr<number>, len: Arr<number>): Ptr {
  let query$ = memOf(query_in), query = offOf(query_in);
  let query_location: number = location[0];
  let query_len: number = len[0];
  // First apply starting offset, unless it's -1 (unknown).
  if (query_location >= 0) {
    query += query_location;
    // Length of 0 (or -1) means "rest of string"
    if (query_len <= 0) {
      query_len = strlen(ptrTo(query$, query)) | 0;
    } else {
    }
  } else {
    // If query location is unknown, distrust query_len as well
    query_location = 0;
    query_len = strlen(ptrTo(query$, query)) | 0;
  }
  // Discard leading and trailing whitespace, too.  Use scanner_isspace()
  // not libc's isspace(), because we want to match the lexer's behavior.
  //
  // Note: the parser now strips leading comments and whitespace from the
  // reported stmt_location, so this first loop will only iterate in the
  // unusual case that the location didn't propagate to here.  But the
  // statement length will extend to the end-of-string or terminating
  // semicolon, so the second loop often does something useful.
  while (query_len > 0 && scanner_isspace(query$.i8[query])) {
    query++, query_location++, query_len--;
  }
  while (query_len > 0 && scanner_isspace(query$.i8[query + (query_len - 1)])) {
    query_len--;
  }
  location[0] = query_location;
  len[0] = query_len;
  return ptrTo(query$, query);
}

/**
 * JumbleQuery
 *   Recursively process the given Query producing a 64-bit hash value by
 *   hashing the relevant fields and record that value in the Query's queryId
 *   field.  Return the JumbleState object used for jumbling the query.
 */
export function JumbleQuery(query: Query): JumbleState {
  let jstate: JumbleState = null;
  jstate = InitJumble();
  query.queryId = DoJumble(jstate, query as any as Node);
  // If we are unlucky enough to get a hash of zero, use 1 instead for
  // normal statements and 2 for utility queries.
  if (query.queryId === 0n) {
    if (query.utilityStmt) {
      query.queryId = 2n;
    } else {
      query.queryId = 1n;
    }
  }
  return jstate;
}

/**
 * Enables query identifier computation.
 *
 * Third-party plugins can use this function to inform core that they require
 * a query identifier to be computed.
 */
export function EnableQueryId(): void {
  if (compute_query_id !== COMPUTE_QUERY_ID_OFF) {
    query_id_enabled = true;
  }
}

/**
 * InitJumble
 *   Allocate a JumbleState object and make it ready to jumble.
 */
export function InitJumble(): JumbleState {
  let jstate: JumbleState = null;
  jstate = new JumbleState();
  // Set up workspace for query jumbling
  jstate.jumble = palloc(JUMBLE_SIZE);
  jstate.jumble_len = 0;
  jstate.clocations_buf_size = 32;
  jstate.clocations = allocObjs(LocationLen, jstate.clocations_buf_size);
  jstate.clocations_count = 0;
  jstate.highest_extern_param_id = 0;
  jstate.pending_nulls = 0;
  jstate.has_squashed_lists = false;
  return jstate;
}

/**
 * DoJumble
 *   Jumble the given Node using the given JumbleState and return the resulting
 *   jumble hash.
 */
export function DoJumble(jstate: JumbleState, node: Node): bigint {
  // Jumble the given node
  _jumbleNode(jstate, node);
  // Flush any pending NULLs before doing the final hash
  if (jstate.pending_nulls > 0) {
    FlushPendingNulls(jstate);
  }
  // Squashed list found, reset highest_extern_param_id
  if (jstate.has_squashed_lists) {
    jstate.highest_extern_param_id = 0;
  }
  // Process the jumble buffer and produce the hash value
  return DatumGetInt64(hash_any_extended(jstate.jumble, jstate.jumble_len | 0, 0n));
}

/**
 * AppendJumbleInternal: Internal function for appending to the jumble buffer
 *
 * Note: Callers must ensure that size > 0.
 */
export function AppendJumbleInternal(jstate: JumbleState, item_in: Ptr, size: number): void {
  let item$ = memOf(item_in), item = offOf(item_in);
  const jumble: Ptr = jstate.jumble;
  let jumble_len: number = jstate.jumble_len;
  // Ensure the caller didn't mess up
  // Fast path for when there's enough space left in the buffer.  This is
  // worthwhile as means the memcpy can be inlined into very efficient code
  // when 'size' is a compile-time constant.
  if (size <= 1024 - jumble_len) {
    memcpy(jumble.$add(jumble_len), ptrTo(item$, item), size);
    jstate.jumble_len += size;
    return;
  }
  // Whenever the jumble buffer is full, we hash the current contents and
  // reset the buffer to contain just that hash value, thus relying on the
  // hash to summarize everything so far.
  do {
    let part_size: number = 0;
    if (jumble_len >= 1024) {
      const start_hash = scalarBox("i64", 0n);
      start_hash[0] = DatumGetInt64(hash_any_extended(jumble, JUMBLE_SIZE, 0n));
      poke(jumble, "i64", start_hash[0]);
      jumble_len = 8;
    }
    part_size = size < 1024 - jumble_len ? size : 1024 - jumble_len;
    memcpy(jumble.$add(jumble_len), ptrTo(item$, item), part_size);
    jumble_len += part_size;
    item += part_size;
    size -= part_size;
  } while (size > 0);
  jstate.jumble_len = jumble_len;
}

/**
 * AppendJumble
 *   Add 'size' bytes of the given jumble 'value' to the jumble state
 */
export function AppendJumble(jstate: JumbleState, value: Ptr, size: number): void {
  if (jstate.pending_nulls > 0) {
    FlushPendingNulls(jstate);
  }
  AppendJumbleInternal(jstate, value, size);
}

/**
 * AppendJumbleNull
 *   For jumbling NULL pointers
 */
export function AppendJumbleNull(jstate: JumbleState): void {
  jstate.pending_nulls = (jstate.pending_nulls + 1) >>> 0;
}

/**
 * AppendJumble8
 *   Add the first byte from the given 'value' pointer to the jumble state
 */
export function AppendJumble8(jstate: JumbleState, value: Ptr): void {
  if (jstate.pending_nulls > 0) {
    FlushPendingNulls(jstate);
  }
  AppendJumbleInternal(jstate, value, 1);
}

/**
 * AppendJumble16
 *   Add the first 2 bytes from the given 'value' pointer to the jumble
 *   state.
 */
export function AppendJumble16(jstate: JumbleState, value: Ptr): void {
  if (jstate.pending_nulls > 0) {
    FlushPendingNulls(jstate);
  }
  AppendJumbleInternal(jstate, value, 2);
}

/**
 * AppendJumble32
 *   Add the first 4 bytes from the given 'value' pointer to the jumble
 *   state.
 */
export function AppendJumble32(jstate: JumbleState, value: Ptr): void {
  if (jstate.pending_nulls > 0) {
    FlushPendingNulls(jstate);
  }
  AppendJumbleInternal(jstate, value, 4);
}

/**
 * AppendJumble64
 *   Add the first 8 bytes from the given 'value' pointer to the jumble
 *   state.
 */
export function AppendJumble64(jstate: JumbleState, value: Ptr): void {
  if (jstate.pending_nulls > 0) {
    FlushPendingNulls(jstate);
  }
  AppendJumbleInternal(jstate, value, 8);
}

/**
 * FlushPendingNulls
 *   Incorporate the pending_nulls value into the jumble buffer.
 *
 * Note: Callers must ensure that there's at least 1 pending NULL.
 */
export function FlushPendingNulls(jstate: JumbleState): void {
  AppendJumbleInternal(jstate, bytesOf(jstate.pending_nulls$, "u32"), 4);
  jstate.pending_nulls = 0;
}

/**
 * Record the location of some kind of constant within a query string.
 * These are not only bare constants but also expressions that ultimately
 * constitute a constant, such as those inside casts and simple function
 * calls; if extern_param, then it corresponds to a PARAM_EXTERN Param.
 *
 * If length is -1, it indicates a single such constant element.  If
 * it's a positive integer, it indicates the length of a squashable
 * list of them.
 */
export function RecordConstLocation(jstate: JumbleState, extern_param: boolean, location: number, len: number): void {
  // -1 indicates unknown or undefined location
  if (location >= 0) {
    // enlarge array if needed
    if (jstate.clocations_count >= jstate.clocations_buf_size) {
      jstate.clocations_buf_size = jstate.clocations_buf_size * 2;
      jstate.clocations = reallocOf(jstate.clocations, LocationLen, jstate.clocations_buf_size * LocationLen.$size);
    }
    LocationLen.at(jstate.clocations, jstate.clocations_count).location = location;
    // Lengths are either positive integers (indicating a squashable
    // list), or -1.
    LocationLen.at(jstate.clocations, jstate.clocations_count).length = len;
    LocationLen.at(jstate.clocations, jstate.clocations_count).squashed = len > -1;
    LocationLen.at(jstate.clocations, jstate.clocations_count).extern_param = extern_param;
    jstate.clocations_count++;
  }
}

/**
 * Subroutine for _jumbleElements: Verify a few simple cases where we can
 * deduce that the expression is a constant:
 *
 * - See through any wrapping RelabelType and CoerceViaIO layers.
 * - If it's a FuncExpr, check that the function is a builtin
 *   cast and its arguments are Const.
 * - Otherwise test if the expression is a simple Const or a
 *   PARAM_EXTERN param.
 */
export function IsSquashableConstant(element: Node): boolean {
  restart$again: for (;;) {
    switch (element.type) {
      case T_RelabelType:
        // Unwrap RelabelType
        element = (element as any as RelabelType).arg as any as Node;
        continue restart$again;
      case T_CoerceViaIO:
        // Unwrap CoerceViaIO
        element = (element as any as CoerceViaIO).arg as any as Node;
        continue restart$again;
      case T_Const:
        return true;
      case T_Param:
        return (element as any as Param).paramkind === PARAM_EXTERN;
      case T_FuncExpr:
        {
          const func: FuncExpr = element as any as FuncExpr;
          let temp: ListCell = null;
          if (func.funcformat !== COERCE_IMPLICIT_CAST && func.funcformat !== COERCE_EXPLICIT_CAST) {
            return false;
          }
          if (func.funcid > FirstGenbkiObjectId) {
            return false;
          }
          // We can check function arguments recursively, being careful
          // about recursing too deep.  At each recursion level it's
          // enough to test the stack on the first element.  (Note that
          // I wasn't able to hit this without bloating the stack
          // artificially in this function: the parser errors out before
          // stack size becomes a problem here.)
          for (let temp__state = { l: func.args, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
            const arg: Node = temp.ptr_value;
            if (arg.type !== T_Const) {
              if (temp__state.i === 0 && stack_is_too_deep()) {
                return false;
              } else if (!IsSquashableConstant(arg)) {
                return false;
              }
            }
          }
          return true;
        }
      default:
        return false;
    }
    break;
  }
}

/**
 * Subroutine for _jumbleElements: Verify whether the provided list
 * can be squashed, meaning it contains only constant expressions.
 *
 * Return value indicates if squashing is possible.
 *
 * Note that this function searches only for explicit Const nodes with
 * possibly very simple decorations on top and PARAM_EXTERN parameters,
 * and does not try to simplify expressions.
 */
export function IsSquashableConstantList(elements: List): boolean {
  let temp: ListCell = null;
  // If the list is too short, we don't try to squash it.
  if (list_length(elements) < 2) {
    return false;
  }
  for (let temp__state = { l: elements, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
    if (!IsSquashableConstant(temp.ptr_value)) {
      return false;
    }
  }
  return true;
}

/** Function name used for the node field attribute custom_query_jumble. */
export function _jumbleNode(jstate: JumbleState, node: Node): void {
  const expr: Node = node;
  if (expr === null) {
    AppendJumbleNull(jstate);
    return;
  }
  // Guard against stack overflow due to overly complex expressions
  check_stack_depth();
  // We always emit the node's NodeTag, then any additional fields that are
  // considered significant, and then we recurse to any child nodes.
  AppendJumble32(jstate, bytesOf(new type$ref(expr), "e32"));
  switch (expr.type) {
    case T_Alias:
      _jumbleAlias(jstate, expr);
      break;
    case T_RangeVar:
      _jumbleRangeVar(jstate, expr);
      break;
    case T_TableFunc:
      _jumbleTableFunc(jstate, expr);
      break;
    case T_IntoClause:
      _jumbleIntoClause(jstate, expr);
      break;
    case T_Var:
      _jumbleVar(jstate, expr);
      break;
    case T_Const:
      _jumbleConst(jstate, expr);
      break;
    case T_Param:
      _jumbleParam(jstate, expr);
      break;
    case T_Aggref:
      _jumbleAggref(jstate, expr);
      break;
    case T_GroupingFunc:
      _jumbleGroupingFunc(jstate, expr);
      break;
    case T_WindowFunc:
      _jumbleWindowFunc(jstate, expr);
      break;
    case T_WindowFuncRunCondition:
      _jumbleWindowFuncRunCondition(jstate, expr);
      break;
    case T_MergeSupportFunc:
      _jumbleMergeSupportFunc(jstate, expr);
      break;
    case T_SubscriptingRef:
      _jumbleSubscriptingRef(jstate, expr);
      break;
    case T_FuncExpr:
      _jumbleFuncExpr(jstate, expr);
      break;
    case T_NamedArgExpr:
      _jumbleNamedArgExpr(jstate, expr);
      break;
    case T_OpExpr:
      _jumbleOpExpr(jstate, expr);
      break;
    case T_DistinctExpr:
      _jumbleDistinctExpr(jstate, expr);
      break;
    case T_NullIfExpr:
      _jumbleNullIfExpr(jstate, expr);
      break;
    case T_ScalarArrayOpExpr:
      _jumbleScalarArrayOpExpr(jstate, expr);
      break;
    case T_BoolExpr:
      _jumbleBoolExpr(jstate, expr);
      break;
    case T_SubLink:
      _jumbleSubLink(jstate, expr);
      break;
    case T_FieldSelect:
      _jumbleFieldSelect(jstate, expr);
      break;
    case T_FieldStore:
      _jumbleFieldStore(jstate, expr);
      break;
    case T_RelabelType:
      _jumbleRelabelType(jstate, expr);
      break;
    case T_CoerceViaIO:
      _jumbleCoerceViaIO(jstate, expr);
      break;
    case T_ArrayCoerceExpr:
      _jumbleArrayCoerceExpr(jstate, expr);
      break;
    case T_ConvertRowtypeExpr:
      _jumbleConvertRowtypeExpr(jstate, expr);
      break;
    case T_CollateExpr:
      _jumbleCollateExpr(jstate, expr);
      break;
    case T_CaseExpr:
      _jumbleCaseExpr(jstate, expr);
      break;
    case T_CaseWhen:
      _jumbleCaseWhen(jstate, expr);
      break;
    case T_CaseTestExpr:
      _jumbleCaseTestExpr(jstate, expr);
      break;
    case T_ArrayExpr:
      _jumbleArrayExpr(jstate, expr);
      break;
    case T_RowExpr:
      _jumbleRowExpr(jstate, expr);
      break;
    case T_RowCompareExpr:
      _jumbleRowCompareExpr(jstate, expr);
      break;
    case T_CoalesceExpr:
      _jumbleCoalesceExpr(jstate, expr);
      break;
    case T_MinMaxExpr:
      _jumbleMinMaxExpr(jstate, expr);
      break;
    case T_SQLValueFunction:
      _jumbleSQLValueFunction(jstate, expr);
      break;
    case T_XmlExpr:
      _jumbleXmlExpr(jstate, expr);
      break;
    case T_JsonFormat:
      _jumbleJsonFormat(jstate, expr);
      break;
    case T_JsonReturning:
      _jumbleJsonReturning(jstate, expr);
      break;
    case T_JsonValueExpr:
      _jumbleJsonValueExpr(jstate, expr);
      break;
    case T_JsonConstructorExpr:
      _jumbleJsonConstructorExpr(jstate, expr);
      break;
    case T_JsonIsPredicate:
      _jumbleJsonIsPredicate(jstate, expr);
      break;
    case T_JsonBehavior:
      _jumbleJsonBehavior(jstate, expr);
      break;
    case T_JsonExpr:
      _jumbleJsonExpr(jstate, expr);
      break;
    case T_JsonTablePath:
      _jumbleJsonTablePath(jstate, expr);
      break;
    case T_JsonTablePathScan:
      _jumbleJsonTablePathScan(jstate, expr);
      break;
    case T_JsonTableSiblingJoin:
      _jumbleJsonTableSiblingJoin(jstate, expr);
      break;
    case T_NullTest:
      _jumbleNullTest(jstate, expr);
      break;
    case T_BooleanTest:
      _jumbleBooleanTest(jstate, expr);
      break;
    case T_MergeAction:
      _jumbleMergeAction(jstate, expr);
      break;
    case T_CoerceToDomain:
      _jumbleCoerceToDomain(jstate, expr);
      break;
    case T_CoerceToDomainValue:
      _jumbleCoerceToDomainValue(jstate, expr);
      break;
    case T_SetToDefault:
      _jumbleSetToDefault(jstate, expr);
      break;
    case T_CurrentOfExpr:
      _jumbleCurrentOfExpr(jstate, expr);
      break;
    case T_NextValueExpr:
      _jumbleNextValueExpr(jstate, expr);
      break;
    case T_InferenceElem:
      _jumbleInferenceElem(jstate, expr);
      break;
    case T_ReturningExpr:
      _jumbleReturningExpr(jstate, expr);
      break;
    case T_TargetEntry:
      _jumbleTargetEntry(jstate, expr);
      break;
    case T_RangeTblRef:
      _jumbleRangeTblRef(jstate, expr);
      break;
    case T_JoinExpr:
      _jumbleJoinExpr(jstate, expr);
      break;
    case T_FromExpr:
      _jumbleFromExpr(jstate, expr);
      break;
    case T_OnConflictExpr:
      _jumbleOnConflictExpr(jstate, expr);
      break;
    case T_Query:
      _jumbleQuery(jstate, expr);
      break;
    case T_TypeName:
      _jumbleTypeName(jstate, expr);
      break;
    case T_ColumnRef:
      _jumbleColumnRef(jstate, expr);
      break;
    case T_ParamRef:
      _jumbleParamRef(jstate, expr);
      break;
    case T_A_Expr:
      _jumbleA_Expr(jstate, expr);
      break;
    case T_A_Const:
      _jumbleA_Const(jstate, expr);
      break;
    case T_TypeCast:
      _jumbleTypeCast(jstate, expr);
      break;
    case T_CollateClause:
      _jumbleCollateClause(jstate, expr);
      break;
    case T_RoleSpec:
      _jumbleRoleSpec(jstate, expr);
      break;
    case T_FuncCall:
      _jumbleFuncCall(jstate, expr);
      break;
    case T_A_Star:
      _jumbleA_Star(jstate, expr);
      break;
    case T_A_Indices:
      _jumbleA_Indices(jstate, expr);
      break;
    case T_A_Indirection:
      _jumbleA_Indirection(jstate, expr);
      break;
    case T_A_ArrayExpr:
      _jumbleA_ArrayExpr(jstate, expr);
      break;
    case T_ResTarget:
      _jumbleResTarget(jstate, expr);
      break;
    case T_MultiAssignRef:
      _jumbleMultiAssignRef(jstate, expr);
      break;
    case T_SortBy:
      _jumbleSortBy(jstate, expr);
      break;
    case T_WindowDef:
      _jumbleWindowDef(jstate, expr);
      break;
    case T_RangeSubselect:
      _jumbleRangeSubselect(jstate, expr);
      break;
    case T_RangeFunction:
      _jumbleRangeFunction(jstate, expr);
      break;
    case T_RangeTableFunc:
      _jumbleRangeTableFunc(jstate, expr);
      break;
    case T_RangeTableFuncCol:
      _jumbleRangeTableFuncCol(jstate, expr);
      break;
    case T_RangeTableSample:
      _jumbleRangeTableSample(jstate, expr);
      break;
    case T_ColumnDef:
      _jumbleColumnDef(jstate, expr);
      break;
    case T_TableLikeClause:
      _jumbleTableLikeClause(jstate, expr);
      break;
    case T_IndexElem:
      _jumbleIndexElem(jstate, expr);
      break;
    case T_DefElem:
      _jumbleDefElem(jstate, expr);
      break;
    case T_LockingClause:
      _jumbleLockingClause(jstate, expr);
      break;
    case T_XmlSerialize:
      _jumbleXmlSerialize(jstate, expr);
      break;
    case T_PartitionElem:
      _jumblePartitionElem(jstate, expr);
      break;
    case T_PartitionSpec:
      _jumblePartitionSpec(jstate, expr);
      break;
    case T_PartitionBoundSpec:
      _jumblePartitionBoundSpec(jstate, expr);
      break;
    case T_PartitionRangeDatum:
      _jumblePartitionRangeDatum(jstate, expr);
      break;
    case T_PartitionCmd:
      _jumblePartitionCmd(jstate, expr);
      break;
    case T_RangeTblEntry:
      _jumbleRangeTblEntry(jstate, expr);
      break;
    case T_RTEPermissionInfo:
      _jumbleRTEPermissionInfo(jstate, expr);
      break;
    case T_RangeTblFunction:
      _jumbleRangeTblFunction(jstate, expr);
      break;
    case T_TableSampleClause:
      _jumbleTableSampleClause(jstate, expr);
      break;
    case T_WithCheckOption:
      _jumbleWithCheckOption(jstate, expr);
      break;
    case T_SortGroupClause:
      _jumbleSortGroupClause(jstate, expr);
      break;
    case T_GroupingSet:
      _jumbleGroupingSet(jstate, expr);
      break;
    case T_WindowClause:
      _jumbleWindowClause(jstate, expr);
      break;
    case T_RowMarkClause:
      _jumbleRowMarkClause(jstate, expr);
      break;
    case T_WithClause:
      _jumbleWithClause(jstate, expr);
      break;
    case T_InferClause:
      _jumbleInferClause(jstate, expr);
      break;
    case T_OnConflictClause:
      _jumbleOnConflictClause(jstate, expr);
      break;
    case T_CTESearchClause:
      _jumbleCTESearchClause(jstate, expr);
      break;
    case T_CTECycleClause:
      _jumbleCTECycleClause(jstate, expr);
      break;
    case T_CommonTableExpr:
      _jumbleCommonTableExpr(jstate, expr);
      break;
    case T_MergeWhenClause:
      _jumbleMergeWhenClause(jstate, expr);
      break;
    case T_ReturningOption:
      _jumbleReturningOption(jstate, expr);
      break;
    case T_ReturningClause:
      _jumbleReturningClause(jstate, expr);
      break;
    case T_TriggerTransition:
      _jumbleTriggerTransition(jstate, expr);
      break;
    case T_JsonOutput:
      _jumbleJsonOutput(jstate, expr);
      break;
    case T_JsonArgument:
      _jumbleJsonArgument(jstate, expr);
      break;
    case T_JsonFuncExpr:
      _jumbleJsonFuncExpr(jstate, expr);
      break;
    case T_JsonTablePathSpec:
      _jumbleJsonTablePathSpec(jstate, expr);
      break;
    case T_JsonTable:
      _jumbleJsonTable(jstate, expr);
      break;
    case T_JsonTableColumn:
      _jumbleJsonTableColumn(jstate, expr);
      break;
    case T_JsonKeyValue:
      _jumbleJsonKeyValue(jstate, expr);
      break;
    case T_JsonParseExpr:
      _jumbleJsonParseExpr(jstate, expr);
      break;
    case T_JsonScalarExpr:
      _jumbleJsonScalarExpr(jstate, expr);
      break;
    case T_JsonSerializeExpr:
      _jumbleJsonSerializeExpr(jstate, expr);
      break;
    case T_JsonObjectConstructor:
      _jumbleJsonObjectConstructor(jstate, expr);
      break;
    case T_JsonArrayConstructor:
      _jumbleJsonArrayConstructor(jstate, expr);
      break;
    case T_JsonArrayQueryConstructor:
      _jumbleJsonArrayQueryConstructor(jstate, expr);
      break;
    case T_JsonAggConstructor:
      _jumbleJsonAggConstructor(jstate, expr);
      break;
    case T_JsonObjectAgg:
      _jumbleJsonObjectAgg(jstate, expr);
      break;
    case T_JsonArrayAgg:
      _jumbleJsonArrayAgg(jstate, expr);
      break;
    case T_InsertStmt:
      _jumbleInsertStmt(jstate, expr);
      break;
    case T_DeleteStmt:
      _jumbleDeleteStmt(jstate, expr);
      break;
    case T_UpdateStmt:
      _jumbleUpdateStmt(jstate, expr);
      break;
    case T_MergeStmt:
      _jumbleMergeStmt(jstate, expr);
      break;
    case T_SelectStmt:
      _jumbleSelectStmt(jstate, expr);
      break;
    case T_SetOperationStmt:
      _jumbleSetOperationStmt(jstate, expr);
      break;
    case T_ReturnStmt:
      _jumbleReturnStmt(jstate, expr);
      break;
    case T_PLAssignStmt:
      _jumblePLAssignStmt(jstate, expr);
      break;
    case T_CreateSchemaStmt:
      _jumbleCreateSchemaStmt(jstate, expr);
      break;
    case T_AlterTableStmt:
      _jumbleAlterTableStmt(jstate, expr);
      break;
    case T_AlterTableCmd:
      _jumbleAlterTableCmd(jstate, expr);
      break;
    case T_ATAlterConstraint:
      _jumbleATAlterConstraint(jstate, expr);
      break;
    case T_ReplicaIdentityStmt:
      _jumbleReplicaIdentityStmt(jstate, expr);
      break;
    case T_AlterCollationStmt:
      _jumbleAlterCollationStmt(jstate, expr);
      break;
    case T_AlterDomainStmt:
      _jumbleAlterDomainStmt(jstate, expr);
      break;
    case T_GrantStmt:
      _jumbleGrantStmt(jstate, expr);
      break;
    case T_ObjectWithArgs:
      _jumbleObjectWithArgs(jstate, expr);
      break;
    case T_AccessPriv:
      _jumbleAccessPriv(jstate, expr);
      break;
    case T_GrantRoleStmt:
      _jumbleGrantRoleStmt(jstate, expr);
      break;
    case T_AlterDefaultPrivilegesStmt:
      _jumbleAlterDefaultPrivilegesStmt(jstate, expr);
      break;
    case T_CopyStmt:
      _jumbleCopyStmt(jstate, expr);
      break;
    case T_VariableSetStmt:
      _jumbleVariableSetStmt(jstate, expr);
      break;
    case T_VariableShowStmt:
      _jumbleVariableShowStmt(jstate, expr);
      break;
    case T_CreateStmt:
      _jumbleCreateStmt(jstate, expr);
      break;
    case T_Constraint:
      _jumbleConstraint(jstate, expr);
      break;
    case T_CreateTableSpaceStmt:
      _jumbleCreateTableSpaceStmt(jstate, expr);
      break;
    case T_DropTableSpaceStmt:
      _jumbleDropTableSpaceStmt(jstate, expr);
      break;
    case T_AlterTableSpaceOptionsStmt:
      _jumbleAlterTableSpaceOptionsStmt(jstate, expr);
      break;
    case T_AlterTableMoveAllStmt:
      _jumbleAlterTableMoveAllStmt(jstate, expr);
      break;
    case T_CreateExtensionStmt:
      _jumbleCreateExtensionStmt(jstate, expr);
      break;
    case T_AlterExtensionStmt:
      _jumbleAlterExtensionStmt(jstate, expr);
      break;
    case T_AlterExtensionContentsStmt:
      _jumbleAlterExtensionContentsStmt(jstate, expr);
      break;
    case T_CreateFdwStmt:
      _jumbleCreateFdwStmt(jstate, expr);
      break;
    case T_AlterFdwStmt:
      _jumbleAlterFdwStmt(jstate, expr);
      break;
    case T_CreateForeignServerStmt:
      _jumbleCreateForeignServerStmt(jstate, expr);
      break;
    case T_AlterForeignServerStmt:
      _jumbleAlterForeignServerStmt(jstate, expr);
      break;
    case T_CreateForeignTableStmt:
      _jumbleCreateForeignTableStmt(jstate, expr);
      break;
    case T_CreateUserMappingStmt:
      _jumbleCreateUserMappingStmt(jstate, expr);
      break;
    case T_AlterUserMappingStmt:
      _jumbleAlterUserMappingStmt(jstate, expr);
      break;
    case T_DropUserMappingStmt:
      _jumbleDropUserMappingStmt(jstate, expr);
      break;
    case T_ImportForeignSchemaStmt:
      _jumbleImportForeignSchemaStmt(jstate, expr);
      break;
    case T_CreatePolicyStmt:
      _jumbleCreatePolicyStmt(jstate, expr);
      break;
    case T_AlterPolicyStmt:
      _jumbleAlterPolicyStmt(jstate, expr);
      break;
    case T_CreateAmStmt:
      _jumbleCreateAmStmt(jstate, expr);
      break;
    case T_CreateTrigStmt:
      _jumbleCreateTrigStmt(jstate, expr);
      break;
    case T_CreateEventTrigStmt:
      _jumbleCreateEventTrigStmt(jstate, expr);
      break;
    case T_AlterEventTrigStmt:
      _jumbleAlterEventTrigStmt(jstate, expr);
      break;
    case T_CreatePLangStmt:
      _jumbleCreatePLangStmt(jstate, expr);
      break;
    case T_CreateRoleStmt:
      _jumbleCreateRoleStmt(jstate, expr);
      break;
    case T_AlterRoleStmt:
      _jumbleAlterRoleStmt(jstate, expr);
      break;
    case T_AlterRoleSetStmt:
      _jumbleAlterRoleSetStmt(jstate, expr);
      break;
    case T_DropRoleStmt:
      _jumbleDropRoleStmt(jstate, expr);
      break;
    case T_CreateSeqStmt:
      _jumbleCreateSeqStmt(jstate, expr);
      break;
    case T_AlterSeqStmt:
      _jumbleAlterSeqStmt(jstate, expr);
      break;
    case T_DefineStmt:
      _jumbleDefineStmt(jstate, expr);
      break;
    case T_CreateDomainStmt:
      _jumbleCreateDomainStmt(jstate, expr);
      break;
    case T_CreateOpClassStmt:
      _jumbleCreateOpClassStmt(jstate, expr);
      break;
    case T_CreateOpClassItem:
      _jumbleCreateOpClassItem(jstate, expr);
      break;
    case T_CreateOpFamilyStmt:
      _jumbleCreateOpFamilyStmt(jstate, expr);
      break;
    case T_AlterOpFamilyStmt:
      _jumbleAlterOpFamilyStmt(jstate, expr);
      break;
    case T_DropStmt:
      _jumbleDropStmt(jstate, expr);
      break;
    case T_TruncateStmt: // Only a warning, since we can stumble along anyway
      _jumbleTruncateStmt(jstate, expr);
      break;
    case T_CommentStmt:
      _jumbleCommentStmt(jstate, expr);
      break;
    case T_SecLabelStmt: // Ensure we added something to the jumble buffer
      _jumbleSecLabelStmt(jstate, expr);
      break;
    case T_DeclareCursorStmt:
      _jumbleDeclareCursorStmt(jstate, expr);
      break;
    case T_ClosePortalStmt:
      _jumbleClosePortalStmt(jstate, expr);
      break;
    case T_FetchStmt:
      _jumbleFetchStmt(jstate, expr);
      break;
    case T_IndexStmt:
      _jumbleIndexStmt(jstate, expr);
      break;
    case T_CreateStatsStmt:
      _jumbleCreateStatsStmt(jstate, expr);
      break;
    case T_StatsElem:
      _jumbleStatsElem(jstate, expr);
      break;
    case T_AlterStatsStmt:
      _jumbleAlterStatsStmt(jstate, expr);
      break;
    case T_CreateFunctionStmt:
      _jumbleCreateFunctionStmt(jstate, expr);
      break;
    case T_FunctionParameter:
      _jumbleFunctionParameter(jstate, expr);
      break;
    case T_AlterFunctionStmt:
      _jumbleAlterFunctionStmt(jstate, expr);
      break;
    case T_DoStmt:
      _jumbleDoStmt(jstate, expr);
      break;
    // We try to jumble lists of expressions as one individual item regardless
    // of how many elements are in the list. This is know as squashing, which
    // results in different queries jumbling to the same query_id, if the only
    // difference is the number of elements in the list.
    //
    // We allow constants and PARAM_EXTERN parameters to be squashed. To normalize
    // such queries, we use the start and end locations of the list of elements in
    // a list.
    case T_CallStmt:
      _jumbleCallStmt(jstate, expr);
      break;
    case T_RenameStmt:
      _jumbleRenameStmt(jstate, expr);
      break;
    case T_AlterObjectDependsStmt:
      _jumbleAlterObjectDependsStmt(jstate, expr);
      break;
    case T_AlterObjectSchemaStmt:
      _jumbleAlterObjectSchemaStmt(jstate, expr);
      break;
    case T_AlterOwnerStmt:
      _jumbleAlterOwnerStmt(jstate, expr);
      break;
    case T_AlterOperatorStmt:
      _jumbleAlterOperatorStmt(jstate, expr);
      break;
    case T_AlterTypeStmt:
      _jumbleAlterTypeStmt(jstate, expr);
      break;
    case T_RuleStmt:
      _jumbleRuleStmt(jstate, expr);
      break;
    case T_NotifyStmt:
      _jumbleNotifyStmt(jstate, expr);
      break;
    case T_ListenStmt:
      _jumbleListenStmt(jstate, expr);
      break;
    case T_UnlistenStmt:
      _jumbleUnlistenStmt(jstate, expr);
      break;
    case T_TransactionStmt:
      _jumbleTransactionStmt(jstate, expr);
      break;
    case T_CompositeTypeStmt:
      _jumbleCompositeTypeStmt(jstate, expr);
      break;
    // We store the highest param ID of extern params.  This can later be used
    // to start the numbering of the placeholder for squashed lists.
    case T_CreateEnumStmt:
      _jumbleCreateEnumStmt(jstate, expr);
      break;
    case T_CreateRangeStmt:
      _jumbleCreateRangeStmt(jstate, expr);
      break;
    case T_AlterEnumStmt:
      _jumbleAlterEnumStmt(jstate, expr);
      break;
    case T_ViewStmt:
      _jumbleViewStmt(jstate, expr);
      break;
    // paramtypmod and paramcollid are ignored
    case T_LoadStmt:
      _jumbleLoadStmt(jstate, expr);
      break;
    case T_CreatedbStmt:
      // At this point, only external parameter locations outside of
      // squashable lists will be recorded.
      _jumbleCreatedbStmt(jstate, expr);
      break;
    case T_AlterDatabaseStmt:
      _jumbleAlterDatabaseStmt(jstate, expr);
      break;
    case T_AlterDatabaseRefreshCollStmt:
      // Update the highest Param id seen, in order to start normalization
      // correctly.
      //
      // Note: This value is reset at the end of jumbling if there exists a
      // squashable list. See the comment in the definition of JumbleState.
      _jumbleAlterDatabaseRefreshCollStmt(jstate, expr);
      break;
    case T_AlterDatabaseSetStmt:
      _jumbleAlterDatabaseSetStmt(jstate, expr);
      break;
    case T_DropdbStmt:
      _jumbleDropdbStmt(jstate, expr);
      break;
    case T_AlterSystemStmt:
      _jumbleAlterSystemStmt(jstate, expr);
      break;
    case T_VacuumStmt:
      _jumbleVacuumStmt(jstate, expr);
      break;
    case T_VacuumRelation:
      _jumbleVacuumRelation(jstate, expr);
      break;
    case T_RepackStmt:
      _jumbleRepackStmt(jstate, expr);
      break;
    case T_ExplainStmt:
      _jumbleExplainStmt(jstate, expr);
      break;
    case T_CreateTableAsStmt:
      _jumbleCreateTableAsStmt(jstate, expr);
      break;
    case T_RefreshMatViewStmt:
      _jumbleRefreshMatViewStmt(jstate, expr);
      break;
    case T_CheckPointStmt:
      _jumbleCheckPointStmt(jstate, expr);
      break;
    case T_DiscardStmt:
      _jumbleDiscardStmt(jstate, expr);
      break;
    case T_LockStmt:
      _jumbleLockStmt(jstate, expr);
      break;
    case T_ConstraintsSetStmt:
      _jumbleConstraintsSetStmt(jstate, expr);
      break;
    case T_ReindexStmt:
      _jumbleReindexStmt(jstate, expr);
      break;
    case T_CreateConversionStmt:
      _jumbleCreateConversionStmt(jstate, expr);
      break;
    case T_CreateCastStmt:
      _jumbleCreateCastStmt(jstate, expr);
      break;
    case T_CreateTransformStmt:
      _jumbleCreateTransformStmt(jstate, expr);
      break;
    case T_PrepareStmt:
      // Account for the list of arguments in query jumbling only if told by the
      // parser.
      _jumblePrepareStmt(jstate, expr);
      break;
    case T_ExecuteStmt:
      _jumbleExecuteStmt(jstate, expr);
      break;
    case T_DeallocateStmt:
      _jumbleDeallocateStmt(jstate, expr);
      break;
    case T_DropOwnedStmt:
      _jumbleDropOwnedStmt(jstate, expr);
      // Custom query jumble function for RangeTblEntry.eref.
      break;
    case T_ReassignOwnedStmt:
      _jumbleReassignOwnedStmt(jstate, expr);
      break;
    case T_AlterTSDictionaryStmt:
      _jumbleAlterTSDictionaryStmt(jstate, expr);
      break;
    case T_AlterTSConfigurationStmt:
      _jumbleAlterTSConfigurationStmt(jstate, expr);
      break;
    // This includes only the table name, the list of column names is ignored.
    case T_PublicationTable:
      _jumblePublicationTable(jstate, expr);
      break;
    case T_PublicationObjSpec:
      _jumblePublicationObjSpec(jstate, expr);
      break;
    // CompLocation: comparator for qsorting LocationLen structs by location
    case T_PublicationAllObjSpec:
      _jumblePublicationAllObjSpec(jstate, expr);
      break;
    case T_CreatePublicationStmt:
      _jumbleCreatePublicationStmt(jstate, expr);
      break;
    case T_AlterPublicationStmt:
      _jumbleAlterPublicationStmt(jstate, expr);
      break;
    case T_CreateSubscriptionStmt:
      _jumbleCreateSubscriptionStmt(jstate, expr);
      break;
    // Given a valid SQL string and an array of constant-location records, return
    // the textual lengths of those constants in a newly allocated LocationLen
    // array, or NULL if there are no constants.
    //
    // The constants may use any allowed constant syntax, such as float literals,
    // bit-strings, single-quoted strings and dollar-quoted strings.  This is
    // accomplished by using the public API for the core scanner.
    //
    // It is the caller's job to ensure that the string is a valid SQL statement
    // with constants at the indicated locations.  Since in practice the string
    // has already been parsed, and the locations that the caller provides will
    // have originated from within the authoritative parser, this should not be
    // a problem.
    //
    // Multiple constants can have the same location.  We reset lengths of those
    // past the first to -1 so that they can later be ignored.
    //
    // If query_loc > 0, then "query" has been advanced by that much compared to
    // the original string start, as is the case with multi-statement strings, so
    // we need to translate the provided locations to compensate.  (This lets us
    // avoid re-scanning statements before the one of interest, so it's worth
    // doing.)
    //
    // N.B. There is an assumption that a '-' character at a Const location begins
    // a negative numeric constant.  This precludes there ever being another
    // reason for a constant to start with a '-'.
    //
    // It is the caller's responsibility to free the result, if necessary.
    case T_AlterSubscriptionStmt:
      _jumbleAlterSubscriptionStmt(jstate, expr);
      break;
    case T_DropSubscriptionStmt:
      _jumbleDropSubscriptionStmt(jstate, expr);
      break;
    case T_WaitStmt:
      _jumbleWaitStmt(jstate, expr);
      break;
    case T_GroupByOrdering:
      _jumbleGroupByOrdering(jstate, expr);
      break;
    case T_SubPlanRTInfo:
      _jumbleSubPlanRTInfo(jstate, expr);
      break;
    case T_ElidedNode:
      _jumbleElidedNode(jstate, expr);
      break;
    case T_ExtensibleNode:
      _jumbleExtensibleNode(jstate, expr);
      break;
    case T_Integer:
      _jumbleInteger(jstate, expr);
      break;
    case T_Float:
      _jumbleFloat(jstate, expr);
      break;
    case T_Boolean:
      _jumbleBoolean(jstate, expr);
      break;
    case T_String:
      _jumbleString(jstate, expr);
      break;
    case T_BitString:
      _jumbleBitString(jstate, expr);
      break;
    case T_List:
    case T_IntList:
    case T_OidList:
    case T_XidList:
      _jumbleList(jstate, expr);
      break;
    default:
      elog(19, $c, 598, '_jumbleNode')?.("unrecognized node type: %d", expr.type | 0);
      break;
  }
}

export function _jumbleList(jstate: JumbleState, node: Node): void {
  const expr: List = node as any as List;
  let l: ListCell = null;
  switch (expr.type) {
    case T_List:
      for (let l__state = { l: expr, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        _jumbleNode(jstate, l.ptr_value);
      }
      break;
    case T_IntList:
      for (let l__state = { l: expr, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        AppendJumble32(jstate, bytesOf(l.int_value$, "i32"));
      }
      break;
    case T_OidList:
      for (let l__state = { l: expr, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        AppendJumble32(jstate, bytesOf(l.oid_value$, "u32"));
      }
      break;
    case T_XidList:
      for (let l__state = { l: expr, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        AppendJumble32(jstate, bytesOf(l.xid_value$, "u32"));
      }
      break;
    default:
      throw elog(21, $c, 632, '_jumbleList')("unrecognized list node type: %d", expr.type | 0);
      return;
  }
}

export function _jumbleElements(jstate: JumbleState, elements: List, node: Node): void {
  let normalize_list: boolean = false;
  if (IsSquashableConstantList(elements)) {
    if (node.type === T_ArrayExpr) {
      const aexpr: ArrayExpr = node as any as ArrayExpr;
      if (aexpr.list_start > 0 && aexpr.list_end > 0) {
        RecordConstLocation(jstate, false, aexpr.list_start + 1, aexpr.list_end - aexpr.list_start - 1);
        normalize_list = true;
        jstate.has_squashed_lists = true;
      }
    }
  }
  if (!normalize_list) {
    _jumbleNode(jstate, elements as any as Node);
  }
}

export function _jumbleParam(jstate: JumbleState, node: Node): void {
  const expr: Param = node as any as Param;
  AppendJumble32(jstate, bytesOf(expr.paramkind$, "e32"));
  AppendJumble32(jstate, bytesOf(expr.paramid$, "i32"));
  AppendJumble32(jstate, bytesOf(expr.paramtype$, "u32"));
  if (expr.paramkind === PARAM_EXTERN) {
    RecordConstLocation(jstate, true, expr.location, -1);
    if (expr.paramid > jstate.highest_extern_param_id) {
      jstate.highest_extern_param_id = expr.paramid;
    }
  }
}

export function _jumbleA_Const(jstate: JumbleState, node: Node): void {
  const expr: A_Const = node as any as A_Const;
  AppendJumble8(jstate, bytesOf(expr.isnull$, "bool"));
  if (!expr.isnull) {
    AppendJumble32(jstate, bytesOf(new type$ref(expr.val), "e32"));
    switch ((expr.val as any as Node).type) {
      case T_Integer:
        AppendJumble32(jstate, bytesOf(expr.val.ival$, "i32"));
        break;
      case T_Float:
        if (expr.val.fval) {
          AppendJumble(jstate, expr.val.fval, strlen(expr.val.fval) + 1);
        } else {
          AppendJumbleNull(jstate);
        }
        break;
      case T_Boolean:
        AppendJumble8(jstate, bytesOf(expr.val.boolval$, "bool"));
        break;
      case T_String:
        if (expr.val.sval) {
          AppendJumble(jstate, expr.val.sval, strlen(expr.val.sval) + 1);
        } else {
          AppendJumbleNull(jstate);
        }
        break;
      case T_BitString:
        if (expr.val.bsval) {
          AppendJumble(jstate, expr.val.bsval, strlen(expr.val.bsval) + 1);
        } else {
          AppendJumbleNull(jstate);
        }
        break;
      default:
        throw elog(21, $c, 738, '_jumbleA_Const')("unrecognized node type: %d", (expr.val as any as Node).type | 0);
        break;
    }
  }
}

export function _jumbleVariableSetStmt(jstate: JumbleState, node: Node): void {
  const expr: VariableSetStmt = node as any as VariableSetStmt;
  AppendJumble32(jstate, bytesOf(expr.kind$, "e32"));
  if (expr.name) {
    AppendJumble(jstate, expr.name, strlen(expr.name) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
  if (expr.jumble_args) {
    _jumbleNode(jstate, expr.args as any as Node);
  }
  AppendJumble8(jstate, bytesOf(expr.is_local$, "bool"));
  RecordConstLocation(jstate, false, expr.location, -1);
}

export function _jumbleRangeTblEntry_eref(jstate: JumbleState, rte: RangeTblEntry, expr: Alias): void {
  AppendJumble32(jstate, bytesOf(expr.type$, "e32"));
  if (expr.aliasname) {
    AppendJumble(jstate, expr.aliasname, strlen(expr.aliasname) + 1);
  } else {
    AppendJumbleNull(jstate);
  }
}

export function CompLocation(a: any, b: any): number {
  const l: number = a.location;
  const r: number = b.location;
  return pg_cmp_s32(l, r);
}

export function ComputeConstantLengths(jstate: JumbleState, query: Ptr, query_loc: number): LocationLen {
  let locs: LocationLen = null;
  let yyscanner: any = null;
  const yylloc = [0];
  if (jstate.clocations_count === 0) {
    return null;
  }
  // Copy constant locations to avoid modifying jstate
  locs = allocObjs(LocationLen, jstate.clocations_count);
  copyAs(locs, "obj", jstate.clocations, "obj", jstate.clocations_count * LocationLen.$size);
  // Sort the records by location so that we can process them in order while
  // scanning the query text.
  if (jstate.clocations_count > 1) {
    pg_qsort(locs, jstate.clocations_count, LocationLen.$size, CompLocation);
  }
  const yyextra = new core_yy_extra_type();
  // initialize the flex scanner --- should match raw_parser()
  yyscanner = scanner_init(query, yyextra, ScanKeywords, ScanKeywordTokens);
  const yylval = new core_YYSTYPE();
  // Search for each constant, in sequence
  for (let i: number = 0; i < jstate.clocations_count; i++) {
    let loc: number = 0;
    let tok: number = 0;
    // Ignore constants after the first one in the same location
    if (i > 0 && LocationLen.at(locs, i).location === LocationLen.at(locs, i - 1).location) {
      LocationLen.at(locs, i).length = -1;
      continue;
    }
    if (LocationLen.at(locs, i).squashed) {
      continue;
    }
    // squashable list, ignore
    // Adjust the constant's location using the provided starting location
    // of the current statement.  This allows us to avoid scanning a
    // multi-statement string from the beginning.
    loc = LocationLen.at(locs, i).location - query_loc;
    // We have a valid location for a constant that's not a dupe. Lex
    // tokens until we find the desired constant.
    for (;;) {
      tok = core_yylex(yylval, yylloc, yyscanner);
      // We should not hit end-of-string, but if we do, behave sanely
      if (tok === 0) {
        break;
      }
      // out of inner for-loop
      // We should find the token position exactly, but if we somehow
      // run past it, work with that.
      if (yylloc[0] >= loc) {
        if (query.$m.i8[query.$o + loc] === 45 /* '-' */) {
          // It's a negative value - this is the one and only case
          // where we replace more than a single token.
          //
          // Do not compensate for the special-case adjustment of
          // location to that of the leading '-' operator in the
          // event of a negative constant (see doNegate() in
          // gram.y).  It is also useful for our purposes to start
          // from the minus symbol.  In this way, queries like
          // "select * from foo where bar = 1" and "select * from
          // foo where bar = -2" can be treated similarly.
          tok = core_yylex(yylval, yylloc, yyscanner);
          if (tok === 0) {
            break;
          }
          // out of inner for-loop
        }
        // We now rely on the assumption that flex has placed a zero
        // byte after the text of the current token in scanbuf.
        LocationLen.at(locs, i).length = strlen(yyextra.scanbuf.$add(loc)) | 0;
        break;
        // out of inner for-loop
      }
    }
    // If we hit end-of-string, give up, leaving remaining lengths -1
    if (tok === 0) {
      break;
    }
  }
  scanner_finish(yyscanner);
  return locs;
}
