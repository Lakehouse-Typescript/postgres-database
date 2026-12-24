// nodeFuncs.c
//   Various general-purpose manipulations of Node trees
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/nodes/nodeFuncs.c
import { copyObjectImpl } from './copyfuncs.ts';
import { lappend, list_copy } from './list.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { getTypeInputInfo, getTypeOutputInfo, get_opcode, get_promoted_array_type } from '../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { C_COLLATION_OID, DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { BOOLOID, INT4OID, NAMEOID, RECORDOID, TEXTOID, XMLOID } from '../../include/catalog/pg_type_d.ts';
import { QTW_DONT_COPY_QUERY, QTW_EXAMINE_RTES_AFTER, QTW_EXAMINE_RTES_BEFORE, QTW_EXAMINE_SORTGROUP, QTW_IGNORE_CTE_SUBQUERIES, QTW_IGNORE_GROUPEXPRS, QTW_IGNORE_JOINALIASES, QTW_IGNORE_RANGE_TABLE, QTW_IGNORE_RT_SUBQUERIES } from '../../include/nodes/nodeFuncs.ts';
import { T_A_ArrayExpr, T_A_Const, T_A_Expr, T_A_Indices, T_A_Indirection, T_A_Star, T_Aggref, T_Alias, T_AlternativeSubPlan, T_Append, T_AppendRelInfo, T_ArrayCoerceExpr, T_ArrayExpr, T_BitString, T_BitmapAnd, T_BitmapOr, T_BoolExpr, T_Boolean, T_BooleanTest, T_CTECycleClause, T_CTESearchClause, T_CaseExpr, T_CaseTestExpr, T_CaseWhen, T_CoalesceExpr, T_CoerceToDomain, T_CoerceToDomainValue, T_CoerceViaIO, T_CollateClause, T_CollateExpr, T_ColumnDef, T_ColumnRef, T_CommonTableExpr, T_Const, T_Constraint, T_ConvertRowtypeExpr, T_CurrentOfExpr, T_CustomScan, T_DeleteStmt, T_DistinctExpr, T_FieldSelect, T_FieldStore, T_Float, T_FromExpr, T_FuncCall, T_FuncExpr, T_FunctionParameter, T_GroupingFunc, T_GroupingSet, T_IndexClause, T_IndexElem, T_InferClause, T_InferenceElem, T_InsertStmt, T_Integer, T_IntoClause, T_JoinExpr, T_JsonAggConstructor, T_JsonArgument, T_JsonArrayAgg, T_JsonArrayConstructor, T_JsonArrayQueryConstructor, T_JsonBehavior, T_JsonConstructorExpr, T_JsonExpr, T_JsonFormat, T_JsonFuncExpr, T_JsonIsPredicate, T_JsonKeyValue, T_JsonObjectAgg, T_JsonObjectConstructor, T_JsonOutput, T_JsonParseExpr, T_JsonReturning, T_JsonScalarExpr, T_JsonSerializeExpr, T_JsonTable, T_JsonTableColumn, T_JsonTablePathSpec, T_JsonValueExpr, T_List, T_LockingClause, T_MergeAction, T_MergeAppend, T_MergeStmt, T_MergeSupportFunc, T_MergeWhenClause, T_MinMaxExpr, T_MultiAssignRef, T_NamedArgExpr, T_NextValueExpr, T_NullIfExpr, T_NullTest, T_OnConflictClause, T_OnConflictExpr, T_OpExpr, T_PLAssignStmt, T_Param, T_ParamRef, T_PartitionBoundSpec, T_PartitionElem, T_PartitionPruneStepCombine, T_PartitionPruneStepOp, T_PartitionRangeDatum, T_PartitionSpec, T_PlaceHolderInfo, T_PlaceHolderVar, T_Query, T_RangeFunction, T_RangeSubselect, T_RangeTableFunc, T_RangeTableFuncCol, T_RangeTableSample, T_RangeTblFunction, T_RangeTblRef, T_RangeVar, T_RelabelType, T_ResTarget, T_ReturningClause, T_ReturningExpr, T_ReturningOption, T_RowCompareExpr, T_RowExpr, T_SQLValueFunction, T_ScalarArrayOpExpr, T_SelectStmt, T_SetOperationStmt, T_SetToDefault, T_SortBy, T_SortGroupClause, T_String, T_SubLink, T_SubPlan, T_SubqueryScan, T_SubscriptingRef, T_TableFunc, T_TableSampleClause, T_TargetEntry, T_TypeCast, T_TypeName, T_UpdateStmt, T_Var, T_WindowClause, T_WindowDef, T_WindowFunc, T_WindowFuncRunCondition, T_WithCheckOption, T_WithClause, T_XmlExpr, T_XmlSerialize } from '../../include/nodes/nodes.ts';
import { CTECycleClause, CommonTableExpr, PartitionBoundSpec, PartitionRangeDatum, Query, RTE_CTE, RTE_FUNCTION, RTE_GROUP, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES, RangeTblEntry, RangeTblFunction, SetOperationStmt, TableSampleClause, WindowClause, WithCheckOption } from '../../include/nodes/parsenodes.ts';
import { AppendRelInfo, IndexClause, PlaceHolderInfo, PlaceHolderVar } from '../../include/nodes/pathnodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { for_each_from_setup, list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { PartitionPruneStepOp } from '../../include/nodes/plannodes.ts';
import { ARRAY_SUBLINK, Aggref, AlternativeSubPlan, ArrayCoerceExpr, ArrayExpr, BoolExpr, BooleanTest, COERCE_EXPLICIT_CAST, COERCE_IMPLICIT_CAST, CaseExpr, CaseWhen, CoalesceExpr, CoerceToDomain, CoerceViaIO, CollateExpr, Const, ConvertRowtypeExpr, EXPR_SUBLINK, FieldSelect, FieldStore, FromExpr, FuncExpr, GroupingFunc, IS_DOCUMENT, IS_XMLSERIALIZE, InferenceElem, JoinExpr, JsonBehavior, JsonConstructorExpr, JsonExpr, JsonIsPredicate, JsonReturning, JsonValueExpr, MULTIEXPR_SUBLINK, MergeAction, MinMaxExpr, NamedArgExpr, NullTest, OnConflictExpr, OpExpr, RelabelType, ReturningExpr, RowCompareExpr, RowExpr, ScalarArrayOpExpr, SubLink, SubPlan, SubscriptingRef, TableFunc, TargetEntry, Var, WindowFunc, WindowFuncRunCondition, XmlExpr } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { Arr, makeNode, sizeof } from '../../runtime/c.ts';
import { DatumGetInt32 } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { AppendState, BitmapAndState, BitmapOrState, CustomScanState, MergeAppendState, PlanState, SubPlanState, SubqueryScanState } from '../../include/nodes/execnodes.ts';
import type { check_function_callback, planstate_tree_walker_callback, tree_mutator_callback, tree_walker_callback } from '../../include/nodes/nodeFuncs.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { A_ArrayExpr, A_Const, A_Expr, A_Indices, A_Indirection, CTESearchClause, CollateClause, ColumnDef, ColumnRef, Constraint, DeleteStmt, FuncCall, FunctionParameter, GroupingSet, IndexElem, InferClause, InsertStmt, JsonAggConstructor, JsonArgument, JsonArrayAgg, JsonArrayConstructor, JsonArrayQueryConstructor, JsonFuncExpr, JsonKeyValue, JsonObjectAgg, JsonObjectConstructor, JsonOutput, JsonParseExpr, JsonScalarExpr, JsonSerializeExpr, JsonTable, JsonTableColumn, JsonTablePathSpec, LockingClause, MergeStmt, MergeWhenClause, MultiAssignRef, OnConflictClause, PLAssignStmt, ParamRef, PartitionElem, PartitionSpec, RangeFunction, RangeSubselect, RangeTableFunc, RangeTableFuncCol, RangeTableSample, ResTarget, ReturningClause, SelectStmt, SortBy, TypeCast, TypeName, UpdateStmt, WindowDef, WithClause, XmlSerialize } from '../../include/nodes/parsenodes.ts';
import type { RestrictInfo } from '../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Plan } from '../../include/nodes/plannodes.ts';
import type { CaseTestExpr, CoerceToDomainValue, CoercionForm, Expr, IntoClause, JsonFormat, MergeSupportFunc, NextValueExpr, Param, RangeVar, SQLValueFunction, SetToDefault } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'nodeFuncs.c';

/**
 * exprType -
 *   returns the Oid of the type of the expression's result.
 */
export function exprType(expr: Node): Oid {
  let type: Oid = 0;
  if (expr === null) {
    return InvalidOid;
  }
  switch (expr.type) {
    case T_Var:
      type = (expr as any as Var).vartype;
      break;
    case T_Const:
      type = (expr as any as Const).consttype;
      break;
    case T_Param:
      type = (expr as any as Param).paramtype;
      break;
    case T_Aggref:
      type = (expr as any as Aggref).aggtype;
      break;
    case T_GroupingFunc:
      type = INT4OID;
      break;
    case T_WindowFunc:
      type = (expr as any as WindowFunc).wintype;
      break;
    case T_MergeSupportFunc:
      type = (expr as any as MergeSupportFunc).msftype;
      break;
    case T_SubscriptingRef:
      type = (expr as any as SubscriptingRef).refrestype;
      break;
    case T_FuncExpr:
      type = (expr as any as FuncExpr).funcresulttype;
      break;
    case T_NamedArgExpr:
      type = exprType((expr as any as NamedArgExpr).arg as any as Node);
      break;
    case T_OpExpr:
      type = (expr as any as OpExpr).opresulttype;
      break;
    case T_DistinctExpr:
      type = (expr as any as OpExpr).opresulttype;
      break;
    case T_NullIfExpr:
      type = (expr as any as OpExpr).opresulttype;
      break;
    case T_ScalarArrayOpExpr:
      type = BOOLOID;
      break;
    case T_BoolExpr:
      type = BOOLOID;
      break;
    case T_SubLink:
      {
        const sublink: SubLink = expr as any as SubLink;
        if (sublink.subLinkType === EXPR_SUBLINK || sublink.subLinkType === ARRAY_SUBLINK) {
          // get the type of the subselect's first target column
          const qtree: Query = sublink.subselect as any as Query;
          let tent: TargetEntry = null;
          if (qtree === null || (qtree as any as Node).type !== T_Query) {
            throw elog(21, $c, 108, 'exprType')("cannot get type for untransformed sublink");
          }
          tent = list_nth_cell(qtree.targetList, 0).ptr_value;
          type = exprType(tent.expr as any as Node);
          if (sublink.subLinkType === ARRAY_SUBLINK) {
            type = get_promoted_array_type(type);
            if (type === 0) {
              throw ereport(21, $c, 116, 'exprType')(errcode(67137668), errmsg("could not find array type for data type %s", format_type_be(exprType(tent.expr as any as Node))));
            }
          }
        } else if (sublink.subLinkType === MULTIEXPR_SUBLINK) {
          // MULTIEXPR is always considered to return RECORD
          type = RECORDOID;
        } else {
          // for all other sublink types, result is boolean
          type = BOOLOID;
        }
      }
      break;
    case T_SubPlan:
      {
        const subplan: SubPlan = expr as any as SubPlan;
        if (subplan.subLinkType === EXPR_SUBLINK || subplan.subLinkType === ARRAY_SUBLINK) {
          // get the type of the subselect's first target column
          type = subplan.firstColType;
          if (subplan.subLinkType === ARRAY_SUBLINK) {
            type = get_promoted_array_type(type);
            if (type === 0) {
              throw ereport(21, $c, 147, 'exprType')(errcode(67137668), errmsg("could not find array type for data type %s", format_type_be(subplan.firstColType)));
            }
          }
        } else if (subplan.subLinkType === MULTIEXPR_SUBLINK) {
          // MULTIEXPR is always considered to return RECORD
          type = RECORDOID;
        } else {
          // for all other subplan types, result is boolean
          type = BOOLOID;
        }
      }
      break;
    case T_AlternativeSubPlan:
      {
        const asplan: AlternativeSubPlan = expr as any as AlternativeSubPlan;
        // subplans should all return the same thing
        type = exprType(list_nth_cell(asplan.subplans, 0).ptr_value);
      }
      break;
    case T_FieldSelect:
      type = (expr as any as FieldSelect).resulttype;
      break;
    case T_FieldStore:
      type = (expr as any as FieldStore).resulttype;
      break;
    case T_RelabelType:
      type = (expr as any as RelabelType).resulttype;
      break;
    case T_CoerceViaIO:
      type = (expr as any as CoerceViaIO).resulttype;
      break;
    case T_ArrayCoerceExpr:
      type = (expr as any as ArrayCoerceExpr).resulttype;
      break;
    case T_ConvertRowtypeExpr:
      type = (expr as any as ConvertRowtypeExpr).resulttype;
      break;
    case T_CollateExpr:
      type = exprType((expr as any as CollateExpr).arg as any as Node);
      break;
    case T_CaseExpr:
      type = (expr as any as CaseExpr).casetype;
      break;
    case T_CaseTestExpr:
      type = (expr as any as CaseTestExpr).typeId;
      break;
    case T_ArrayExpr:
      type = (expr as any as ArrayExpr).array_typeid;
      break;
    case T_RowExpr:
      type = (expr as any as RowExpr).row_typeid;
      break;
    case T_RowCompareExpr:
      type = BOOLOID;
      break;
    case T_CoalesceExpr:
      type = (expr as any as CoalesceExpr).coalescetype;
      break;
    case T_MinMaxExpr:
      type = (expr as any as MinMaxExpr).minmaxtype;
      break;
    case T_SQLValueFunction:
      type = (expr as any as SQLValueFunction).type_;
      break;
    case T_XmlExpr:
      if ((expr as any as XmlExpr).op === IS_DOCUMENT) {
        type = BOOLOID;
      } else if ((expr as any as XmlExpr).op === IS_XMLSERIALIZE) {
        type = TEXTOID;
      } else {
        type = XMLOID;
      }
      break;
    case T_JsonValueExpr:
      {
        const jve: JsonValueExpr = expr as any as JsonValueExpr;
        type = exprType(jve.formatted_expr as any as Node);
      }
      break;
    case T_JsonConstructorExpr:
      type = (expr as any as JsonConstructorExpr).returning.typid;
      break;
    case T_JsonIsPredicate:
      type = BOOLOID;
      break;
    case T_JsonExpr:
      {
        const jexpr: JsonExpr = expr as any as JsonExpr;
        type = jexpr.returning.typid;
        break;
      }
    case T_JsonBehavior:
      {
        const behavior: JsonBehavior = expr as any as JsonBehavior;
        type = exprType(behavior.expr);
        break;
      }
    case T_NullTest:
      type = BOOLOID;
      break;
    case T_BooleanTest:
      type = BOOLOID;
      break;
    case T_CoerceToDomain:
      type = (expr as any as CoerceToDomain).resulttype;
      break;
    case T_CoerceToDomainValue:
      type = (expr as any as CoerceToDomainValue).typeId;
      break;
    case T_SetToDefault:
      type = (expr as any as SetToDefault).typeId;
      break;
    case T_CurrentOfExpr:
      type = BOOLOID;
      break;
    case T_NextValueExpr:
      type = (expr as any as NextValueExpr).typeId;
      break;
    case T_InferenceElem:
      {
        const n: InferenceElem = expr as any as InferenceElem;
        type = exprType(n.expr);
      }
      break;
    case T_ReturningExpr:
      type = exprType((expr as any as ReturningExpr).retexpr as any as Node);
      break;
    case T_PlaceHolderVar:
      type = exprType((expr as any as PlaceHolderVar).phexpr as any as Node);
      break;
    default:
      throw elog(21, $c, 288, 'exprType')("unrecognized node type: %d", expr.type | 0);
      type = InvalidOid; // keep compiler quiet
      break;
  }
  return type;
}

/**
 * exprTypmod -
 *   returns the type-specific modifier of the expression's result type,
 *   if it can be determined.  In many cases, it can't and we return -1.
 */
export function exprTypmod(expr: Node): number {
  if (expr === null) {
    return -1;
  }
  switch (expr.type) {
    case T_Var:
      return (expr as any as Var).vartypmod;
    case T_Const:
      return (expr as any as Const).consttypmod;
    case T_Param:
      return (expr as any as Param).paramtypmod;
    case T_SubscriptingRef:
      return (expr as any as SubscriptingRef).reftypmod;
    case T_FuncExpr:
      {
        const coercedTypmod = [0];
        // Be smart about length-coercion functions...
        if (exprIsLengthCoercion(expr, coercedTypmod)) {
          return coercedTypmod[0];
        }
      }
      break;
    case T_NamedArgExpr:
      return exprTypmod((expr as any as NamedArgExpr).arg as any as Node);
    case T_NullIfExpr:
      {
        // Result is either first argument or NULL, so we can report
        // first argument's typmod if known.
        const nexpr: OpExpr = expr as any as OpExpr;
        return exprTypmod(list_nth_cell(nexpr.args, 0).ptr_value);
      }
      break;
    case T_SubLink:
      {
        const sublink: SubLink = expr as any as SubLink;
        if (sublink.subLinkType === EXPR_SUBLINK || sublink.subLinkType === ARRAY_SUBLINK) {
          // get the typmod of the subselect's first target column
          const qtree: Query = sublink.subselect as any as Query;
          let tent: TargetEntry = null;
          if (qtree === null || (qtree as any as Node).type !== T_Query) {
            throw elog(21, $c, 350, 'exprTypmod')("cannot get type for untransformed sublink");
          }
          tent = list_nth_cell(qtree.targetList, 0).ptr_value;
          return exprTypmod(tent.expr as any as Node);
          // note we don't need to care if it's an array
        }
        // otherwise, result is RECORD or BOOLEAN, typmod is -1
      }
      break;
    case T_SubPlan:
      {
        const subplan: SubPlan = expr as any as SubPlan;
        if (subplan.subLinkType === EXPR_SUBLINK || subplan.subLinkType === ARRAY_SUBLINK) {
          // get the typmod of the subselect's first target column
          // note we don't need to care if it's an array
          return subplan.firstColTypmod;
        }
        // otherwise, result is RECORD or BOOLEAN, typmod is -1
      }
      break;
    case T_AlternativeSubPlan:
      {
        const asplan: AlternativeSubPlan = expr as any as AlternativeSubPlan;
        // subplans should all return the same thing
        return exprTypmod(list_nth_cell(asplan.subplans, 0).ptr_value);
      }
      break;
    case T_FieldSelect:
      return (expr as any as FieldSelect).resulttypmod;
    case T_RelabelType:
      return (expr as any as RelabelType).resulttypmod;
    case T_ArrayCoerceExpr:
      return (expr as any as ArrayCoerceExpr).resulttypmod;
    case T_CollateExpr:
      return exprTypmod((expr as any as CollateExpr).arg as any as Node);
    case T_CaseExpr:
      {
        // If all the alternatives agree on type/typmod, return that
        // typmod, else use -1
        const cexpr: CaseExpr = expr as any as CaseExpr;
        const casetype: Oid = cexpr.casetype;
        let typmod: number = 0;
        let arg: ListCell = null;
        if (cexpr.defresult === null) {
          return -1;
        }
        if (exprType(cexpr.defresult as any as Node) !== casetype) {
          return -1;
        }
        typmod = exprTypmod(cexpr.defresult as any as Node);
        if (typmod < 0) {
          return -1; // no point in trying harder
        }
        for (let arg__state = { l: cexpr.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
          const w: CaseWhen = arg.ptr_value;
          if (exprType(w.result as any as Node) !== casetype) {
            return -1;
          }
          if (exprTypmod(w.result as any as Node) !== typmod) {
            return -1;
          }
        }
        return typmod;
      }
      break;
    case T_CaseTestExpr:
      return (expr as any as CaseTestExpr).typeMod;
    case T_ArrayExpr:
      {
        // If all the elements agree on type/typmod, return that
        // typmod, else use -1
        const arrayexpr: ArrayExpr = expr as any as ArrayExpr;
        let commontype: Oid = 0;
        let typmod: number = 0;
        let elem: ListCell = null;
        if (arrayexpr.elements === null) {
          return -1;
        }
        typmod = exprTypmod(list_nth_cell(arrayexpr.elements, 0).ptr_value);
        if (typmod < 0) {
          return -1; // no point in trying harder
        }
        if (arrayexpr.multidims) {
          commontype = arrayexpr.array_typeid;
        } else {
          commontype = arrayexpr.element_typeid;
        }
        for (let elem__state = { l: arrayexpr.elements, i: 0 } as ForEachState; elem__state.l !== null && elem__state.i < elem__state.l.length ? (elem = ListCell.at(elem__state.l.elements, elem__state.i), 1) : (elem = null, 0); elem__state.i++) {
          const e: Node = elem.ptr_value;
          if (exprType(e) !== commontype) {
            return -1;
          }
          if (exprTypmod(e) !== typmod) {
            return -1;
          }
        }
        return typmod;
      }
      break;
    case T_CoalesceExpr:
      {
        // If all the alternatives agree on type/typmod, return that
        // typmod, else use -1
        const cexpr: CoalesceExpr = expr as any as CoalesceExpr;
        const coalescetype: Oid = cexpr.coalescetype;
        let typmod: number = 0;
        let arg: ListCell = null;
        if (exprType(list_nth_cell(cexpr.args, 0).ptr_value) !== coalescetype) {
          return -1;
        }
        typmod = exprTypmod(list_nth_cell(cexpr.args, 0).ptr_value);
        if (typmod < 0) {
          return -1; // no point in trying harder
        }
        for (let arg__state = for_each_from_setup(cexpr.args, 1); arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
          const e: Node = arg.ptr_value;
          if (exprType(e) !== coalescetype) {
            return -1;
          }
          if (exprTypmod(e) !== typmod) {
            return -1;
          }
        }
        return typmod;
      }
      break;
    case T_MinMaxExpr:
      {
        // If all the alternatives agree on type/typmod, return that
        // typmod, else use -1
        const mexpr: MinMaxExpr = expr as any as MinMaxExpr;
        const minmaxtype: Oid = mexpr.minmaxtype;
        let typmod: number = 0;
        let arg: ListCell = null;
        if (exprType(list_nth_cell(mexpr.args, 0).ptr_value) !== minmaxtype) {
          return -1;
        }
        typmod = exprTypmod(list_nth_cell(mexpr.args, 0).ptr_value);
        if (typmod < 0) {
          return -1; // no point in trying harder
        }
        for (let arg__state = for_each_from_setup(mexpr.args, 1); arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
          const e: Node = arg.ptr_value;
          if (exprType(e) !== minmaxtype) {
            return -1;
          }
          if (exprTypmod(e) !== typmod) {
            return -1;
          }
        }
        return typmod;
      }
      break;
    case T_SQLValueFunction:
      return (expr as any as SQLValueFunction).typmod;
    case T_JsonValueExpr:
      return exprTypmod((expr as any as JsonValueExpr).formatted_expr as any as Node);
    case T_JsonConstructorExpr:
      return (expr as any as JsonConstructorExpr).returning.typmod;
    case T_JsonExpr:
      {
        const jexpr: JsonExpr = expr as any as JsonExpr;
        return jexpr.returning.typmod;
      }
      break;
    case T_JsonBehavior:
      {
        const behavior: JsonBehavior = expr as any as JsonBehavior;
        return exprTypmod(behavior.expr);
      }
      break;
    case T_CoerceToDomain:
      return (expr as any as CoerceToDomain).resulttypmod;
    case T_CoerceToDomainValue:
      return (expr as any as CoerceToDomainValue).typeMod;
    case T_SetToDefault:
      return (expr as any as SetToDefault).typeMod;
    case T_ReturningExpr:
      return exprTypmod((expr as any as ReturningExpr).retexpr as any as Node);
    case T_PlaceHolderVar:
      return exprTypmod((expr as any as PlaceHolderVar).phexpr as any as Node);
    default:
      break;
  }
  return -1;
}

/**
 * exprIsLengthCoercion
 *   Detect whether an expression tree is an application of a datatype's
 *   typmod-coercion function.  Optionally extract the result's typmod.
 *
 * If coercedTypmod is not NULL, the typmod is stored there if the expression
 * is a length-coercion function, else -1 is stored there.
 *
 * Note that a combined type-and-length coercion will be treated as a
 * length coercion by this routine.
 */
export function exprIsLengthCoercion(expr: Node, coercedTypmod: Arr<number>): boolean {
  if (coercedTypmod !== null) {
    coercedTypmod[0] = -1; // default result on failure
  }
  // Scalar-type length coercions are FuncExprs, array-type length coercions
  // are ArrayCoerceExprs
  if (expr !== null && expr.type === T_FuncExpr) {
    const func: FuncExpr = expr as any as FuncExpr;
    let nargs: number = 0;
    let second_arg: Const = null;
    // If it didn't come from a coercion context, reject.
    if (func.funcformat !== COERCE_EXPLICIT_CAST && func.funcformat !== COERCE_IMPLICIT_CAST) {
      return false;
    }
    // If it's not a two-argument or three-argument function with the
    // second argument being an int4 constant, it can't have been created
    // from a length coercion (it must be a type coercion, instead).
    nargs = list_length(func.args);
    if (nargs < 2 || nargs > 3) {
      return false;
    }
    second_arg = list_nth_cell(func.args, 1).ptr_value;
    if ((second_arg as any as Node).type !== T_Const || second_arg.consttype !== INT4OID || second_arg.constisnull) {
      return false;
    }
    // OK, it is indeed a length-coercion function.
    if (coercedTypmod !== null) {
      coercedTypmod[0] = DatumGetInt32(second_arg.constvalue);
    }
    return true;
  }
  if (expr !== null && expr.type === T_ArrayCoerceExpr) {
    const acoerce: ArrayCoerceExpr = expr as any as ArrayCoerceExpr;
    // It's not a length coercion unless there's a nondefault typmod
    if (acoerce.resulttypmod < 0) {
      return false;
    }
    // OK, it is indeed a length-coercion expression.
    if (coercedTypmod !== null) {
      coercedTypmod[0] = acoerce.resulttypmod;
    }
    return true;
  }
  return false;
}

/**
 * applyRelabelType
 *   Add a RelabelType node if needed to make the expression expose
 *   the specified type, typmod, and collation.
 *
 * This is primarily intended to be used during planning.  Therefore, it must
 * maintain the post-eval_const_expressions invariants that there are not
 * adjacent RelabelTypes, and that the tree is fully const-folded (hence,
 * we mustn't return a RelabelType atop a Const).  If we do find a Const,
 * we'll modify it in-place if "overwrite_ok" is true; that should only be
 * passed as true if caller knows the Const is newly generated.
 */
export function applyRelabelType(arg: Node, rtype: Oid, rtypmod: number, rcollid: Oid, rformat: CoercionForm, rlocation: number, overwrite_ok: boolean): Node {
  // If we find stacked RelabelTypes (eg, from foo::int::oid) we can discard
  // all but the top one, and must do so to ensure that semantically
  // equivalent expressions are equal().
  while (arg !== null && arg.type === T_RelabelType) {
    arg = (arg as any as RelabelType).arg as any as Node;
  }
  if (arg !== null && arg.type === T_Const) {
    // Modify the Const directly to preserve const-flatness.
    let con: Const = arg as any as Const;
    if (!overwrite_ok) {
      con = copyObjectImpl(con);
    }
    con.consttype = rtype;
    con.consttypmod = rtypmod;
    con.constcollid = rcollid;
    // We keep the Const's original location.
    return con as any as Node;
  } else if (exprType(arg) === rtype && exprTypmod(arg) === rtypmod && exprCollation(arg) === rcollid) {
    // Sometimes we find a nest of relabels that net out to nothing.
    return arg;
  } else {
    // Nope, gotta have a RelabelType.
    const newrelabel: RelabelType = makeNode(RelabelType, T_RelabelType);
    newrelabel.arg = arg as any as Expr;
    newrelabel.resulttype = rtype;
    newrelabel.resulttypmod = rtypmod;
    newrelabel.resultcollid = rcollid;
    newrelabel.relabelformat = rformat;
    newrelabel.location = rlocation;
    return newrelabel as any as Node;
  }
}

/**
 * relabel_to_typmod
 *   Add a RelabelType node that changes just the typmod of the expression.
 *
 * Convenience function for a common usage of applyRelabelType.
 */
export function relabel_to_typmod(expr: Node, typmod: number): Node {
  return applyRelabelType(expr, exprType(expr), typmod, exprCollation(expr), COERCE_EXPLICIT_CAST, -1, false);
}

/**
 * strip_implicit_coercions: remove implicit coercions at top level of tree
 *
 * This doesn't modify or copy the input expression tree, just return a
 * pointer to a suitable place within it.
 *
 * Note: there isn't any useful thing we can do with a RowExpr here, so
 * just return it unchanged, even if it's marked as an implicit coercion.
 */
export function strip_implicit_coercions(node: Node): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_FuncExpr) {
    const f: FuncExpr = node as any as FuncExpr;
    if (f.funcformat === COERCE_IMPLICIT_CAST) {
      return strip_implicit_coercions(list_nth_cell(f.args, 0).ptr_value);
    }
  } else if (node.type === T_RelabelType) {
    const r: RelabelType = node as any as RelabelType;
    if (r.relabelformat === COERCE_IMPLICIT_CAST) {
      return strip_implicit_coercions(r.arg as any as Node);
    }
  } else if (node.type === T_CoerceViaIO) {
    const c: CoerceViaIO = node as any as CoerceViaIO;
    if (c.coerceformat === COERCE_IMPLICIT_CAST) {
      return strip_implicit_coercions(c.arg as any as Node);
    }
  } else if (node.type === T_ArrayCoerceExpr) {
    const c: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
    if (c.coerceformat === COERCE_IMPLICIT_CAST) {
      return strip_implicit_coercions(c.arg as any as Node);
    }
  } else if (node.type === T_ConvertRowtypeExpr) {
    const c: ConvertRowtypeExpr = node as any as ConvertRowtypeExpr;
    if (c.convertformat === COERCE_IMPLICIT_CAST) {
      return strip_implicit_coercions(c.arg as any as Node);
    }
  } else if (node.type === T_CoerceToDomain) {
    const c: CoerceToDomain = node as any as CoerceToDomain;
    if (c.coercionformat === COERCE_IMPLICIT_CAST) {
      return strip_implicit_coercions(c.arg as any as Node);
    }
  }
  return node;
}

/**
 * expression_returns_set
 *   Test whether an expression returns a set result.
 *
 * Because we use expression_tree_walker(), this can also be applied to
 * whole targetlists; it'll produce true if any one of the tlist items
 * returns a set.
 */
export function expression_returns_set(clause: Node): boolean {
  return expression_returns_set_walker(clause, null);
}

export function expression_returns_set_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_FuncExpr) {
    const expr: FuncExpr = node as any as FuncExpr;
    if (expr.funcretset) {
      return true;
    }
    // else fall through to check args
  }
  if (node.type === T_OpExpr) {
    const expr: OpExpr = node as any as OpExpr;
    if (expr.opretset) {
      return true;
    }
    // else fall through to check args
  }
  // If you add any more cases that return sets, also fix
  // expression_returns_set_rows() in clauses.c and IS_SRF_CALL() in
  // tlist.c.
  // Avoid recursion for some cases that parser checks not to return a set
  if (node.type === T_Aggref) {
    return false;
  }
  if (node.type === T_GroupingFunc) {
    return false;
  }
  if (node.type === T_WindowFunc) {
    return false;
  }
  return expression_tree_walker_impl(node, expression_returns_set_walker, context);
}

/**
 * exprCollation -
 *   returns the Oid of the collation of the expression's result.
 *
 * Note: expression nodes that can invoke functions generally have an
 * "inputcollid" field, which is what the function should use as collation.
 * That is the resolved common collation of the node's inputs.  It is often
 * but not always the same as the result collation; in particular, if the
 * function produces a non-collatable result type from collatable inputs
 * or vice versa, the two are different.
 */
export function exprCollation(expr: Node): Oid {
  let coll: Oid = 0;
  if (expr === null) {
    return InvalidOid;
  }
  switch (expr.type) {
    case T_Var:
      coll = (expr as any as Var).varcollid;
      break;
    case T_Const:
      coll = (expr as any as Const).constcollid;
      break;
    case T_Param:
      coll = (expr as any as Param).paramcollid;
      break;
    case T_Aggref:
      coll = (expr as any as Aggref).aggcollid;
      break;
    case T_GroupingFunc:
      coll = InvalidOid;
      break;
    case T_WindowFunc:
      coll = (expr as any as WindowFunc).wincollid;
      break;
    case T_MergeSupportFunc:
      coll = (expr as any as MergeSupportFunc).msfcollid;
      break;
    case T_SubscriptingRef:
      coll = (expr as any as SubscriptingRef).refcollid;
      break;
    case T_FuncExpr:
      coll = (expr as any as FuncExpr).funccollid;
      break;
    case T_NamedArgExpr:
      coll = exprCollation((expr as any as NamedArgExpr).arg as any as Node);
      break;
    case T_OpExpr:
      coll = (expr as any as OpExpr).opcollid;
      break;
    case T_DistinctExpr:
      coll = (expr as any as OpExpr).opcollid;
      break;
    case T_NullIfExpr:
      coll = (expr as any as OpExpr).opcollid;
      break;
    case T_ScalarArrayOpExpr:
      // ScalarArrayOpExpr's result is boolean ...
      coll = InvalidOid; // ... so it has no collation
      break;
    case T_BoolExpr:
      // BoolExpr's result is boolean ...
      coll = InvalidOid; // ... so it has no collation
      break;
    case T_SubLink:
      {
        const sublink: SubLink = expr as any as SubLink;
        if (sublink.subLinkType === EXPR_SUBLINK || sublink.subLinkType === ARRAY_SUBLINK) {
          // get the collation of subselect's first target column
          const qtree: Query = sublink.subselect as any as Query;
          let tent: TargetEntry = null;
          if (qtree === null || (qtree as any as Node).type !== T_Query) {
            throw elog(21, $c, 889, 'exprCollation')("cannot get collation for untransformed sublink");
          }
          tent = list_nth_cell(qtree.targetList, 0).ptr_value;
          coll = exprCollation(tent.expr as any as Node);
          // collation doesn't change if it's converted to array
        } else {
          // otherwise, SubLink's result is RECORD or BOOLEAN
          coll = InvalidOid; // ... so it has no collation
        }
      }
      break;
    case T_SubPlan:
      {
        const subplan: SubPlan = expr as any as SubPlan;
        if (subplan.subLinkType === EXPR_SUBLINK || subplan.subLinkType === ARRAY_SUBLINK) {
          // get the collation of subselect's first target column
          coll = subplan.firstColCollation;
          // collation doesn't change if it's converted to array
        } else {
          // otherwise, SubPlan's result is RECORD or BOOLEAN
          coll = InvalidOid; // ... so it has no collation
        }
      }
      break;
    case T_AlternativeSubPlan:
      {
        const asplan: AlternativeSubPlan = expr as any as AlternativeSubPlan;
        // subplans should all return the same thing
        coll = exprCollation(list_nth_cell(asplan.subplans, 0).ptr_value);
      }
      break;
    case T_FieldSelect:
      coll = (expr as any as FieldSelect).resultcollid;
      break;
    case T_FieldStore:
      // FieldStore's result is composite ...
      coll = InvalidOid; // ... so it has no collation
      break;
    case T_RelabelType:
      coll = (expr as any as RelabelType).resultcollid;
      break;
    case T_CoerceViaIO:
      coll = (expr as any as CoerceViaIO).resultcollid;
      break;
    case T_ArrayCoerceExpr:
      coll = (expr as any as ArrayCoerceExpr).resultcollid;
      break;
    case T_ConvertRowtypeExpr:
      // ConvertRowtypeExpr's result is composite ...
      coll = InvalidOid; // ... so it has no collation
      break;
    case T_CollateExpr:
      coll = (expr as any as CollateExpr).collOid;
      break;
    case T_CaseExpr:
      coll = (expr as any as CaseExpr).casecollid;
      break;
    case T_CaseTestExpr:
      coll = (expr as any as CaseTestExpr).collation;
      break;
    case T_ArrayExpr:
      coll = (expr as any as ArrayExpr).array_collid;
      break;
    case T_RowExpr:
      // RowExpr's result is composite ...
      coll = InvalidOid; // ... so it has no collation
      break;
    case T_RowCompareExpr:
      // RowCompareExpr's result is boolean ...
      coll = InvalidOid; // ... so it has no collation
      break;
    case T_CoalesceExpr:
      coll = (expr as any as CoalesceExpr).coalescecollid;
      break;
    case T_MinMaxExpr:
      coll = (expr as any as MinMaxExpr).minmaxcollid;
      break;
    case T_SQLValueFunction:
      // Returns either NAME or a non-collatable type
      if ((expr as any as SQLValueFunction).type_ === NAMEOID) {
        coll = C_COLLATION_OID;
      } else {
        coll = InvalidOid;
      }
      break;
    case T_XmlExpr:
      // XMLSERIALIZE returns text from non-collatable inputs, so its
      // collation is always default.  The other cases return boolean or
      // XML, which are non-collatable.
      if ((expr as any as XmlExpr).op === IS_XMLSERIALIZE) {
        coll = DEFAULT_COLLATION_OID;
      } else {
        coll = InvalidOid;
      }
      break;
    case T_JsonValueExpr:
      coll = exprCollation((expr as any as JsonValueExpr).formatted_expr as any as Node);
      break;
    case T_JsonConstructorExpr:
      {
        const ctor: JsonConstructorExpr = expr as any as JsonConstructorExpr;
        // Collation comes from coercion if present, otherwise from
        // func.  The func fallback is needed in cases where func
        // already produces the final output type and no coercion is
        // needed (cf. the JSCTOR_JSON_ARRAY_QUERY case).
        if (ctor.coercion) {
          coll = exprCollation(ctor.coercion as any as Node);
        } else if (ctor.func) {
          coll = exprCollation(ctor.func as any as Node);
        } else {
          coll = InvalidOid;
        }
      }
      break;
    case T_JsonIsPredicate:
      // IS JSON's result is boolean ...
      coll = InvalidOid; // ... so it has no collation
      break;
    case T_JsonExpr:
      {
        const jsexpr: JsonExpr = expr as any as JsonExpr;
        coll = jsexpr.collation;
      }
      break;
    case T_JsonBehavior:
      {
        const behavior: JsonBehavior = expr as any as JsonBehavior;
        if (behavior.expr) {
          coll = exprCollation(behavior.expr);
        } else {
          coll = InvalidOid;
        }
      }
      break;
    case T_NullTest:
      // NullTest's result is boolean ...
      coll = InvalidOid; // ... so it has no collation
      break;
    case T_BooleanTest:
      // BooleanTest's result is boolean ...
      coll = InvalidOid; // ... so it has no collation
      break;
    case T_CoerceToDomain:
      coll = (expr as any as CoerceToDomain).resultcollid;
      break;
    case T_CoerceToDomainValue:
      coll = (expr as any as CoerceToDomainValue).collation;
      break;
    case T_SetToDefault:
      coll = (expr as any as SetToDefault).collation;
      break;
    case T_CurrentOfExpr:
      // CurrentOfExpr's result is boolean ...
      coll = InvalidOid; // ... so it has no collation
      break;
    case T_NextValueExpr:
      // NextValueExpr's result is an integer type ...
      coll = InvalidOid; // ... so it has no collation
      break;
    case T_InferenceElem:
      coll = exprCollation((expr as any as InferenceElem).expr);
      break;
    case T_ReturningExpr:
      coll = exprCollation((expr as any as ReturningExpr).retexpr as any as Node);
      break;
    case T_PlaceHolderVar:
      coll = exprCollation((expr as any as PlaceHolderVar).phexpr as any as Node);
      break;
    default:
      throw elog(21, $c, 1070, 'exprCollation')("unrecognized node type: %d", expr.type | 0);
      coll = InvalidOid; // keep compiler quiet
      break;
  }
  return coll;
}

/**
 * exprInputCollation -
 *   returns the Oid of the collation a function should use, if available.
 *
 * Result is InvalidOid if the node type doesn't store this information.
 */
export function exprInputCollation(expr: Node): Oid {
  let coll: Oid = 0;
  if (expr === null) {
    return InvalidOid;
  }
  switch (expr.type) {
    case T_Aggref:
      coll = (expr as any as Aggref).inputcollid;
      break;
    case T_WindowFunc:
      coll = (expr as any as WindowFunc).inputcollid;
      break;
    case T_FuncExpr:
      coll = (expr as any as FuncExpr).inputcollid;
      break;
    case T_OpExpr:
      coll = (expr as any as OpExpr).inputcollid;
      break;
    case T_DistinctExpr:
      coll = (expr as any as OpExpr).inputcollid;
      break;
    case T_NullIfExpr:
      coll = (expr as any as OpExpr).inputcollid;
      break;
    case T_ScalarArrayOpExpr:
      coll = (expr as any as ScalarArrayOpExpr).inputcollid;
      break;
    case T_MinMaxExpr:
      coll = (expr as any as MinMaxExpr).inputcollid;
      break;
    default:
      coll = InvalidOid;
      break;
  }
  return coll;
}

/**
 * exprSetCollation -
 *   Assign collation information to an expression tree node.
 *
 * Note: since this is only used during parse analysis, we don't need to
 * worry about subplans, PlaceHolderVars, or ReturningExprs.
 */
export function exprSetCollation(expr: Node, collation: Oid): void {
  switch (expr.type) {
    case T_Var:
      (expr as any as Var).varcollid = collation;
      break;
    case T_Const:
      (expr as any as Const).constcollid = collation;
      break;
    case T_Param:
      (expr as any as Param).paramcollid = collation;
      break;
    case T_Aggref:
      (expr as any as Aggref).aggcollid = collation;
      break;
    case T_GroupingFunc:
      break;
    case T_WindowFunc:
      (expr as any as WindowFunc).wincollid = collation;
      break;
    case T_MergeSupportFunc:
      (expr as any as MergeSupportFunc).msfcollid = collation;
      break;
    case T_SubscriptingRef:
      (expr as any as SubscriptingRef).refcollid = collation;
      break;
    case T_FuncExpr:
      (expr as any as FuncExpr).funccollid = collation;
      break;
    case T_NamedArgExpr:
      break;
    case T_OpExpr:
      (expr as any as OpExpr).opcollid = collation;
      break;
    case T_DistinctExpr:
      (expr as any as OpExpr).opcollid = collation;
      break;
    case T_NullIfExpr:
      (expr as any as OpExpr).opcollid = collation;
      break;
    case T_ScalarArrayOpExpr:
      // ScalarArrayOpExpr's result is boolean ... // ... so never set a collation
      break;
    case T_BoolExpr:
      // BoolExpr's result is boolean ... // ... so never set a collation
      break;
    case T_SubLink:
      // USE_ASSERT_CHECKING
      break;
    case T_FieldSelect:
      (expr as any as FieldSelect).resultcollid = collation;
      break;
    case T_FieldStore:
      // FieldStore's result is composite ... // ... so never set a collation
      break;
    case T_RelabelType:
      (expr as any as RelabelType).resultcollid = collation;
      break;
    case T_CoerceViaIO:
      (expr as any as CoerceViaIO).resultcollid = collation;
      break;
    case T_ArrayCoerceExpr:
      (expr as any as ArrayCoerceExpr).resultcollid = collation;
      break;
    case T_ConvertRowtypeExpr:
      // ConvertRowtypeExpr's result is composite ... // ... so never set a collation
      break;
    case T_CaseExpr:
      (expr as any as CaseExpr).casecollid = collation;
      break;
    case T_ArrayExpr:
      (expr as any as ArrayExpr).array_collid = collation;
      break;
    case T_RowExpr:
      // RowExpr's result is composite ... // ... so never set a collation
      break;
    case T_RowCompareExpr:
      // RowCompareExpr's result is boolean ... // ... so never set a collation
      break;
    case T_CoalesceExpr:
      (expr as any as CoalesceExpr).coalescecollid = collation;
      break;
    case T_MinMaxExpr:
      (expr as any as MinMaxExpr).minmaxcollid = collation;
      break;
    case T_SQLValueFunction:
      break;
    case T_XmlExpr:
      break;
    case T_JsonValueExpr:
      exprSetCollation((expr as any as JsonValueExpr).formatted_expr as any as Node, collation);
      break;
    case T_JsonConstructorExpr:
      {
        const ctor: JsonConstructorExpr = expr as any as JsonConstructorExpr;
        // See comment in exprCollation()
        if (ctor.coercion) {
          exprSetCollation(ctor.coercion as any as Node, collation);
        } else if (ctor.func) {
          exprSetCollation(ctor.func as any as Node, collation);
        } else {
        }
        // result is always a
        // json[b] type
      }
      break;
    case T_JsonIsPredicate: // result is always boolean
      break;
    case T_JsonExpr:
      {
        const jexpr: JsonExpr = expr as any as JsonExpr;
        jexpr.collation = collation;
      }
      break;
    case T_JsonBehavior:
      break;
    case T_NullTest:
      // NullTest's result is boolean ... // ... so never set a collation
      break;
    case T_BooleanTest:
      // BooleanTest's result is boolean ... // ... so never set a collation
      break;
    case T_CoerceToDomain:
      (expr as any as CoerceToDomain).resultcollid = collation;
      break;
    case T_CoerceToDomainValue:
      (expr as any as CoerceToDomainValue).collation = collation;
      break;
    case T_SetToDefault:
      (expr as any as SetToDefault).collation = collation;
      break;
    case T_CurrentOfExpr:
      // CurrentOfExpr's result is boolean ... // ... so never set a collation
      break;
    case T_NextValueExpr:
      // NextValueExpr's result is an integer type ... // ... so never set a collation
      break;
    default:
      throw elog(21, $c, 1317, 'exprSetCollation')("unrecognized node type: %d", expr.type | 0);
      break;
  }
}

/**
 * exprSetInputCollation -
 *   Assign input-collation information to an expression tree node.
 *
 * This is a no-op for node types that don't store their input collation.
 * Note we omit RowCompareExpr, which needs special treatment since it
 * contains multiple input collation OIDs.
 */
export function exprSetInputCollation(expr: Node, inputcollation: Oid): void {
  switch (expr.type) {
    case T_Aggref:
      (expr as any as Aggref).inputcollid = inputcollation;
      break;
    case T_WindowFunc:
      (expr as any as WindowFunc).inputcollid = inputcollation;
      break;
    case T_FuncExpr:
      (expr as any as FuncExpr).inputcollid = inputcollation;
      break;
    case T_OpExpr:
      (expr as any as OpExpr).inputcollid = inputcollation;
      break;
    case T_DistinctExpr:
      (expr as any as OpExpr).inputcollid = inputcollation;
      break;
    case T_NullIfExpr:
      (expr as any as OpExpr).inputcollid = inputcollation;
      break;
    case T_ScalarArrayOpExpr:
      (expr as any as ScalarArrayOpExpr).inputcollid = inputcollation;
      break;
    case T_MinMaxExpr:
      (expr as any as MinMaxExpr).inputcollid = inputcollation;
      break;
    default:
      break;
  }
}

/**
 * exprLocation -
 *   returns the parse location of an expression tree, for error reports
 *
 * -1 is returned if the location can't be determined.
 *
 * For expressions larger than a single token, the intent here is to
 * return the location of the expression's leftmost token, not necessarily
 * the topmost Node's location field.  For example, an OpExpr's location
 * field will point at the operator name, but if it is not a prefix operator
 * then we should return the location of the left-hand operand instead.
 * The reason is that we want to reference the entire expression not just
 * that operator, and pointing to its start seems to be the most natural way.
 *
 * The location is not perfect --- for example, since the grammar doesn't
 * explicitly represent parentheses in the parsetree, given something that
 * had been written "(a + b) * c" we are going to point at "a" not "(".
 * But it should be plenty good enough for error reporting purposes.
 *
 * You might think that this code is overly general, for instance why check
 * the operands of a FuncExpr node, when the function name can be expected
 * to be to the left of them?  There are a couple of reasons.  The grammar
 * sometimes builds expressions that aren't quite what the user wrote;
 * for instance x IS NOT BETWEEN ... becomes a NOT-expression whose keyword
 * pointer is to the right of its leftmost argument.  Also, nodes that were
 * inserted implicitly by parse analysis (such as FuncExprs for implicit
 * coercions) will have location -1, and so we can have odd combinations of
 * known and unknown locations in a tree.
 */
export function exprLocation(expr: Node): number {
  let loc: number = 0;
  if (expr === null) {
    return -1;
  }
  switch (expr.type) {
    case T_RangeVar:
      loc = (expr as any as RangeVar).location;
      break;
    case T_TableFunc:
      loc = (expr as any as TableFunc).location;
      break;
    case T_Var:
      loc = (expr as any as Var).location;
      break;
    case T_Const:
      loc = (expr as any as Const).location;
      break;
    case T_Param:
      loc = (expr as any as Param).location;
      break;
    case T_Aggref:
      // function name should always be the first thing
      loc = (expr as any as Aggref).location;
      break;
    case T_GroupingFunc:
      loc = (expr as any as GroupingFunc).location;
      break;
    case T_WindowFunc:
      // function name should always be the first thing
      loc = (expr as any as WindowFunc).location;
      break;
    case T_MergeSupportFunc:
      loc = (expr as any as MergeSupportFunc).location;
      break;
    case T_SubscriptingRef:
      // just use container argument's location
      loc = exprLocation((expr as any as SubscriptingRef).refexpr as any as Node);
      break;
    case T_FuncExpr:
      {
        const fexpr: FuncExpr = expr as any as FuncExpr;
        // consider both function name and leftmost arg
        loc = leftmostLoc(fexpr.location, exprLocation(fexpr.args as any as Node));
      }
      break;
    case T_NamedArgExpr:
      {
        const na: NamedArgExpr = expr as any as NamedArgExpr;
        // consider both argument name and value
        loc = leftmostLoc(na.location, exprLocation(na.arg as any as Node));
      }
      break;
    case T_OpExpr:
    case T_DistinctExpr: // struct-equivalent to OpExpr
    case T_NullIfExpr: // struct-equivalent to OpExpr
      {
        const opexpr: OpExpr = expr as any as OpExpr;
        // consider both operator name and leftmost arg
        loc = leftmostLoc(opexpr.location, exprLocation(opexpr.args as any as Node));
      }
      break;
    case T_ScalarArrayOpExpr:
      {
        const saopexpr: ScalarArrayOpExpr = expr as any as ScalarArrayOpExpr;
        // consider both operator name and leftmost arg
        loc = leftmostLoc(saopexpr.location, exprLocation(saopexpr.args as any as Node));
      }
      break;
    case T_BoolExpr:
      {
        const bexpr: BoolExpr = expr as any as BoolExpr;
        // Same as above, to handle either NOT or AND/OR.  We can't
        // special-case NOT because of the way that it's used for
        // things like IS NOT BETWEEN.
        loc = leftmostLoc(bexpr.location, exprLocation(bexpr.args as any as Node));
      }
      break;
    case T_SubLink:
      {
        const sublink: SubLink = expr as any as SubLink;
        // check the testexpr, if any, and the operator/keyword
        loc = leftmostLoc(exprLocation(sublink.testexpr), sublink.location);
      }
      break;
    case T_FieldSelect:
      // just use argument's location
      loc = exprLocation((expr as any as FieldSelect).arg as any as Node);
      break;
    case T_FieldStore:
      // just use argument's location
      loc = exprLocation((expr as any as FieldStore).arg as any as Node);
      break;
    case T_RelabelType:
      {
        const rexpr: RelabelType = expr as any as RelabelType;
        // Much as above
        loc = leftmostLoc(rexpr.location, exprLocation(rexpr.arg as any as Node));
      }
      break;
    case T_CoerceViaIO:
      {
        const cexpr: CoerceViaIO = expr as any as CoerceViaIO;
        // Much as above
        loc = leftmostLoc(cexpr.location, exprLocation(cexpr.arg as any as Node));
      }
      break;
    case T_ArrayCoerceExpr:
      {
        const cexpr: ArrayCoerceExpr = expr as any as ArrayCoerceExpr;
        // Much as above
        loc = leftmostLoc(cexpr.location, exprLocation(cexpr.arg as any as Node));
      }
      break;
    case T_ConvertRowtypeExpr:
      {
        const cexpr: ConvertRowtypeExpr = expr as any as ConvertRowtypeExpr;
        // Much as above
        loc = leftmostLoc(cexpr.location, exprLocation(cexpr.arg as any as Node));
      }
      break;
    case T_CollateExpr:
      // just use argument's location
      loc = exprLocation((expr as any as CollateExpr).arg as any as Node);
      break;
    case T_CaseExpr:
      // CASE keyword should always be the first thing
      loc = (expr as any as CaseExpr).location;
      break;
    case T_CaseWhen:
      // WHEN keyword should always be the first thing
      loc = (expr as any as CaseWhen).location;
      break;
    case T_ArrayExpr:
      // the location points at ARRAY or [, which must be leftmost
      loc = (expr as any as ArrayExpr).location;
      break;
    case T_RowExpr:
      // the location points at ROW or (, which must be leftmost
      loc = (expr as any as RowExpr).location;
      break;
    case T_RowCompareExpr:
      // just use leftmost argument's location
      loc = exprLocation((expr as any as RowCompareExpr).largs as any as Node);
      break;
    case T_CoalesceExpr:
      // COALESCE keyword should always be the first thing
      loc = (expr as any as CoalesceExpr).location;
      break;
    case T_MinMaxExpr:
      // GREATEST/LEAST keyword should always be the first thing
      loc = (expr as any as MinMaxExpr).location;
      break;
    case T_SQLValueFunction:
      // function keyword should always be the first thing
      loc = (expr as any as SQLValueFunction).location;
      break;
    case T_XmlExpr:
      {
        const xexpr: XmlExpr = expr as any as XmlExpr;
        // consider both function name and leftmost arg
        loc = leftmostLoc(xexpr.location, exprLocation(xexpr.args as any as Node));
      }
      break;
    case T_JsonFormat:
      loc = (expr as any as JsonFormat).location;
      break;
    case T_JsonValueExpr:
      loc = exprLocation((expr as any as JsonValueExpr).raw_expr as any as Node);
      break;
    case T_JsonConstructorExpr:
      loc = (expr as any as JsonConstructorExpr).location;
      break;
    case T_JsonIsPredicate:
      loc = (expr as any as JsonIsPredicate).location;
      break;
    case T_JsonExpr:
      {
        const jsexpr: JsonExpr = expr as any as JsonExpr;
        // consider both function name and leftmost arg
        loc = leftmostLoc(jsexpr.location, exprLocation(jsexpr.formatted_expr));
      }
      break;
    case T_JsonBehavior:
      loc = exprLocation((expr as any as JsonBehavior).expr);
      break;
    case T_NullTest:
      {
        const nexpr: NullTest = expr as any as NullTest;
        // Much as above
        loc = leftmostLoc(nexpr.location, exprLocation(nexpr.arg as any as Node));
      }
      break;
    case T_BooleanTest:
      {
        const bexpr: BooleanTest = expr as any as BooleanTest;
        // Much as above
        loc = leftmostLoc(bexpr.location, exprLocation(bexpr.arg as any as Node));
      }
      break;
    case T_CoerceToDomain:
      {
        const cexpr: CoerceToDomain = expr as any as CoerceToDomain;
        // Much as above
        loc = leftmostLoc(cexpr.location, exprLocation(cexpr.arg as any as Node));
      }
      break;
    case T_CoerceToDomainValue:
      loc = (expr as any as CoerceToDomainValue).location;
      break;
    case T_SetToDefault:
      loc = (expr as any as SetToDefault).location;
      break;
    case T_ReturningExpr:
      loc = exprLocation((expr as any as ReturningExpr).retexpr as any as Node);
      break;
    case T_TargetEntry:
      // just use argument's location
      loc = exprLocation((expr as any as TargetEntry).expr as any as Node);
      break;
    case T_IntoClause:
      // use the contained RangeVar's location --- close enough
      loc = exprLocation((expr as any as IntoClause).rel as any as Node);
      break;
    case T_List:
      {
        // report location of first list member that has a location
        let lc: ListCell = null;
        loc = -1; // just to suppress compiler warning
        for (let lc__state = { l: expr as any as List, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          loc = exprLocation(lc.ptr_value);
          if (loc >= 0) {
            break;
          }
        }
      }
      break;
    case T_A_Expr:
      {
        const aexpr: A_Expr = expr as any as A_Expr;
        // use leftmost of operator or left operand (if any)
        // we assume right operand can't be to left of operator
        loc = leftmostLoc(aexpr.location, exprLocation(aexpr.lexpr));
      }
      break;
    case T_ColumnRef:
      loc = (expr as any as ColumnRef).location;
      break;
    case T_ParamRef:
      loc = (expr as any as ParamRef).location;
      break;
    case T_A_Const:
      loc = (expr as any as A_Const).location;
      break;
    case T_FuncCall:
      {
        const fc: FuncCall = expr as any as FuncCall;
        // consider both function name and leftmost arg
        // (we assume any ORDER BY nodes must be to right of name)
        loc = leftmostLoc(fc.location, exprLocation(fc.args as any as Node));
      }
      break;
    case T_A_ArrayExpr:
      // the location points at ARRAY or [, which must be leftmost
      loc = (expr as any as A_ArrayExpr).location;
      break;
    case T_ResTarget:
      // we need not examine the contained expression (if any)
      loc = (expr as any as ResTarget).location;
      break;
    case T_MultiAssignRef:
      loc = exprLocation((expr as any as MultiAssignRef).source);
      break;
    case T_TypeCast:
      {
        const tc: TypeCast = expr as any as TypeCast;
        // This could represent CAST(), ::, or TypeName 'literal', so
        // any of the components might be leftmost.
        loc = exprLocation(tc.arg);
        loc = leftmostLoc(loc, tc.typeName.location);
        loc = leftmostLoc(loc, tc.location);
      }
      break;
    case T_CollateClause:
      // just use argument's location
      loc = exprLocation((expr as any as CollateClause).arg);
      break;
    case T_SortBy:
      // just use argument's location (ignore operator, if any)
      loc = exprLocation((expr as any as SortBy).node);
      break;
    case T_WindowDef:
      loc = (expr as any as WindowDef).location;
      break;
    case T_RangeTableSample:
      loc = (expr as any as RangeTableSample).location;
      break;
    case T_TypeName:
      loc = (expr as any as TypeName).location;
      break;
    case T_ColumnDef:
      loc = (expr as any as ColumnDef).location;
      break;
    case T_IndexElem:
      loc = (expr as any as IndexElem).location;
      break;
    case T_Constraint:
      loc = (expr as any as Constraint).location;
      break;
    case T_FunctionParameter:
      loc = (expr as any as FunctionParameter).location;
      break;
    case T_XmlSerialize:
      // XMLSERIALIZE keyword should always be the first thing
      loc = (expr as any as XmlSerialize).location;
      break;
    case T_GroupingSet:
      loc = (expr as any as GroupingSet).location;
      break;
    case T_WithClause:
      loc = (expr as any as WithClause).location;
      break;
    case T_InferClause:
      loc = (expr as any as InferClause).location;
      break;
    case T_OnConflictClause:
      loc = (expr as any as OnConflictClause).location;
      break;
    case T_CTESearchClause:
      loc = (expr as any as CTESearchClause).location;
      break;
    case T_CTECycleClause:
      loc = (expr as any as CTECycleClause).location;
      break;
    case T_CommonTableExpr:
      loc = (expr as any as CommonTableExpr).location;
      break;
    case T_JsonKeyValue:
      // just use the key's location
      loc = exprLocation((expr as any as JsonKeyValue).key as any as Node);
      break;
    case T_JsonObjectConstructor:
      loc = (expr as any as JsonObjectConstructor).location;
      break;
    case T_JsonArrayConstructor:
      loc = (expr as any as JsonArrayConstructor).location;
      break;
    case T_JsonArrayQueryConstructor:
      loc = (expr as any as JsonArrayQueryConstructor).location;
      break;
    case T_JsonAggConstructor:
      loc = (expr as any as JsonAggConstructor).location;
      break;
    case T_JsonObjectAgg:
      loc = exprLocation((expr as any as JsonObjectAgg).constructor_ as any as Node);
      break;
    case T_JsonArrayAgg:
      loc = exprLocation((expr as any as JsonArrayAgg).constructor_ as any as Node);
      break;
    case T_PlaceHolderVar:
      // just use argument's location
      loc = exprLocation((expr as any as PlaceHolderVar).phexpr as any as Node);
      break;
    case T_InferenceElem:
      // just use nested expr's location
      loc = exprLocation((expr as any as InferenceElem).expr);
      break;
    case T_PartitionElem:
      loc = (expr as any as PartitionElem).location;
      break;
    case T_PartitionSpec:
      loc = (expr as any as PartitionSpec).location;
      break;
    case T_PartitionBoundSpec:
      loc = (expr as any as PartitionBoundSpec).location;
      break;
    case T_PartitionRangeDatum:
      loc = (expr as any as PartitionRangeDatum).location;
      break;
    default:
      // for any other node type it's just unknown...
      loc = -1;
      break;
  }
  return loc;
}

/**
 * leftmostLoc - support for exprLocation
 *
 * Take the minimum of two parse location values, but ignore unknowns
 */
export function leftmostLoc(loc1: number, loc2: number): number {
  if (loc1 < 0) {
    return loc2;
  } else if (loc2 < 0) {
    return loc1;
  } else {
    return loc1 < loc2 ? loc1 : loc2;
  }
}

/**
 * fix_opfuncids
 *   Calculate opfuncid field from opno for each OpExpr node in given tree.
 *   The given tree can be anything expression_tree_walker handles.
 *
 * The argument is modified in-place.  (This is OK since we'd want the
 * same change for any node, even if it gets visited more than once due to
 * shared structure.)
 */
export function fix_opfuncids(node: Node): void {
  // This tree walk requires no special setup, so away we go...
  fix_opfuncids_walker(node, null);
}

export function fix_opfuncids_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_OpExpr) {
    set_opfuncid(node as any as OpExpr);
  } else if (node.type === T_DistinctExpr) {
    set_opfuncid(node as any as OpExpr); // rely on struct equivalence
  } else if (node.type === T_NullIfExpr) {
    set_opfuncid(node as any as OpExpr); // rely on struct equivalence
  } else if (node.type === T_ScalarArrayOpExpr) {
    set_sa_opfuncid(node as any as ScalarArrayOpExpr);
  }
  return expression_tree_walker_impl(node, fix_opfuncids_walker, context);
}

/**
 * set_opfuncid
 *   Set the opfuncid (procedure OID) in an OpExpr node,
 *   if it hasn't been set already.
 *
 * Because of struct equivalence, this can also be used for
 * DistinctExpr and NullIfExpr nodes.
 */
export function set_opfuncid(opexpr: OpExpr): void {
  if (opexpr.opfuncid === InvalidOid) {
    opexpr.opfuncid = get_opcode(opexpr.opno);
  }
}

/**
 * set_sa_opfuncid
 *   As above, for ScalarArrayOpExpr nodes.
 */
export function set_sa_opfuncid(opexpr: ScalarArrayOpExpr): void {
  if (opexpr.opfuncid === InvalidOid) {
    opexpr.opfuncid = get_opcode(opexpr.opno);
  }
}

/**
 * check_functions_in_node -
 *   apply checker() to each function OID contained in given expression node
 *
 * Returns true if the checker() function does; for nodes representing more
 * than one function call, returns true if the checker() function does so
 * for any of those functions.  Returns false if node does not invoke any
 * SQL-visible function.  Caller must not pass node == NULL.
 *
 * This function examines only the given node; it does not recurse into any
 * sub-expressions.  Callers typically prefer to keep control of the recursion
 * for themselves, in case additional checks should be made, or because they
 * have special rules about which parts of the tree need to be visited.
 *
 * Note: we ignore MinMaxExpr, SQLValueFunction, XmlExpr, CoerceToDomain,
 * and NextValueExpr nodes, because they do not contain SQL function OIDs.
 * However, they can invoke SQL-visible functions, so callers should take
 * thought about how to treat them.
 */
export function check_functions_in_node(node: Node, checker: check_function_callback, context: any): boolean {
  switch (node.type) {
    case T_Aggref:
      {
        const expr: Aggref = node as any as Aggref;
        if (checker(expr.aggfnoid, context)) {
          return true;
        }
      }
      break;
    case T_WindowFunc:
      {
        const expr: WindowFunc = node as any as WindowFunc;
        if (checker(expr.winfnoid, context)) {
          return true;
        }
      }
      break;
    case T_FuncExpr:
      {
        const expr: FuncExpr = node as any as FuncExpr;
        if (checker(expr.funcid, context)) {
          return true;
        }
      }
      break;
    case T_OpExpr:
    case T_DistinctExpr: // struct-equivalent to OpExpr
    case T_NullIfExpr: // struct-equivalent to OpExpr
      {
        const expr: OpExpr = node as any as OpExpr;
        // Set opfuncid if it wasn't set already
        set_opfuncid(expr);
        if (checker(expr.opfuncid, context)) {
          return true;
        }
      }
      break;
    case T_ScalarArrayOpExpr:
      {
        const expr: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
        set_sa_opfuncid(expr);
        if (checker(expr.opfuncid, context)) {
          return true;
        }
      }
      break;
    case T_CoerceViaIO:
      {
        const expr: CoerceViaIO = node as any as CoerceViaIO;
        const iofunc = [0];
        const typioparam = [0];
        const typisvarlena = [false];
        // check the result type's input function
        getTypeInputInfo(expr.resulttype, iofunc, typioparam);
        if (checker(iofunc[0], context)) {
          return true;
        }
        // check the input type's output function
        getTypeOutputInfo(exprType(expr.arg as any as Node), iofunc, typisvarlena);
        if (checker(iofunc[0], context)) {
          return true;
        }
      }
      break;
    case T_RowCompareExpr:
      {
        const rcexpr: RowCompareExpr = node as any as RowCompareExpr;
        let opid: ListCell = null;
        for (let opid__state = { l: rcexpr.opnos, i: 0 } as ForEachState; opid__state.l !== null && opid__state.i < opid__state.l.length ? (opid = ListCell.at(opid__state.l.elements, opid__state.i), 1) : (opid = null, 0); opid__state.i++) {
          const opfuncid: Oid = get_opcode(opid.oid_value);
          if (checker(opfuncid, context)) {
            return true;
          }
        }
      }
      break;
    default:
      break;
  }
  return false;
}

// Standard expression-tree walking support
//
// We used to have near-duplicate code in many different routines that
// understood how to recurse through an expression node tree.  That was
// a pain to maintain, and we frequently had bugs due to some particular
// routine neglecting to support a particular node type.  In most cases,
// these routines only actually care about certain node types, and don't
// care about other types except insofar as they have to recurse through
// non-primitive node types.  Therefore, we now provide generic tree-walking
// logic to consolidate the redundant "boilerplate" code.  There are
// two versions: expression_tree_walker() and expression_tree_mutator().

/**
 * expression_tree_walker() is designed to support routines that traverse
 * a tree in a read-only fashion (although it will also work for routines
 * that modify nodes in-place but never add/delete/replace nodes).
 * A walker routine should look like this:
 *
 * bool my_walker (Node *node, my_struct *context)
 * {
 *   if (node == NULL)
 *     return false;
 *   // check for nodes that special work is required for, eg:
 *   if (IsA(node, Var))
 *   {
 *     ... do special actions for Var nodes
 *   }
 *   else if (IsA(node, ...))
 *   {
 *     ... do special actions for other node types
 *   }
 *   // for any node type not specially processed, do:
 *   return expression_tree_walker(node, my_walker, context);
 * }
 *
 * The "context" argument points to a struct that holds whatever context
 * information the walker routine needs --- it can be used to return data
 * gathered by the walker, too.  This argument is not touched by
 * expression_tree_walker, but it is passed down to recursive sub-invocations
 * of my_walker.  The tree walk is started from a setup routine that
 * fills in the appropriate context struct, calls my_walker with the top-level
 * node of the tree, and then examines the results.
 *
 * The walker routine should return "false" to continue the tree walk, or
 * "true" to abort the walk and immediately return "true" to the top-level
 * caller.  This can be used to short-circuit the traversal if the walker
 * has found what it came for.  "false" is returned to the top-level caller
 * iff no invocation of the walker returned "true".
 *
 * The node types handled by expression_tree_walker include all those
 * normally found in target lists and qualifier clauses during the planning
 * stage.  In particular, it handles List nodes since a cnf-ified qual clause
 * will have List structure at the top level, and it handles TargetEntry nodes
 * so that a scan of a target list can be handled without additional code.
 * Also, RangeTblRef, FromExpr, JoinExpr, and SetOperationStmt nodes are
 * handled, so that query jointrees and setOperation trees can be processed
 * without additional code.
 *
 * expression_tree_walker will handle SubLink nodes by recursing normally
 * into the "testexpr" subtree (which is an expression belonging to the outer
 * plan).  It will also call the walker on the sub-Query node; however, when
 * expression_tree_walker itself is called on a Query node, it does nothing
 * and returns "false".  The net effect is that unless the walker does
 * something special at a Query node, sub-selects will not be visited during
 * an expression tree walk. This is exactly the behavior wanted in many cases
 * --- and for those walkers that do want to recurse into sub-selects, special
 * behavior is typically needed anyway at the entry to a sub-select (such as
 * incrementing a depth counter). A walker that wants to examine sub-selects
 * should include code along the lines of:
 *
 *   if (IsA(node, Query))
 *   {
 *     adjust context for subquery;
 *     result = query_tree_walker((Query *) node, my_walker, context,
 *                    0); // adjust flags as needed
 *     restore context if needed;
 *     return result;
 *   }
 *
 * query_tree_walker is a convenience routine (see below) that calls the
 * walker on all the expression subtrees of the given Query node.
 *
 * expression_tree_walker will handle SubPlan nodes by recursing normally
 * into the "testexpr" and the "args" list (which are expressions belonging to
 * the outer plan).  It will not touch the completed subplan, however.  Since
 * there is no link to the original Query, it is not possible to recurse into
 * subselects of an already-planned expression tree.  This is OK for current
 * uses, but may need to be revisited in future.
 */
export function expression_tree_walker_impl(node: Node, walker: tree_walker_callback, context: any): boolean {
  let temp: ListCell = null;
  // The walker has already visited the current node, and so we need only
  // recurse into any sub-nodes it has.
  //
  // We assume that the walker is not interested in List nodes per se, so
  // when we expect a List we just recurse directly to self without
  // bothering to call the walker.
  if (node === null) {
    return false;
  }
  // Guard against stack overflow due to overly complex expressions
  check_stack_depth();
  switch (node.type) {
    case T_Var:
    case T_Const:
    case T_Param:
    case T_CaseTestExpr:
    case T_SQLValueFunction:
    case T_CoerceToDomainValue:
    case T_SetToDefault:
    case T_CurrentOfExpr:
    case T_NextValueExpr:
    case T_RangeTblRef:
    case T_SortGroupClause:
    case T_CTESearchClause:
    case T_MergeSupportFunc:
      // primitive node types with no expression subnodes
      break;
    case T_WithCheckOption:
      return walker((node as any as WithCheckOption).qual, context);
    case T_Aggref:
      {
        const expr: Aggref = node as any as Aggref;
        // recurse directly on Lists
        if (expression_tree_walker_impl(expr.aggdirectargs as any as Node, walker, context)) {
          return true;
        }
        if (expression_tree_walker_impl(expr.args as any as Node, walker, context)) {
          return true;
        }
        if (expression_tree_walker_impl(expr.aggorder as any as Node, walker, context)) {
          return true;
        }
        if (expression_tree_walker_impl(expr.aggdistinct as any as Node, walker, context)) {
          return true;
        }
        if (walker(expr.aggfilter as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_GroupingFunc:
      {
        const grouping: GroupingFunc = node as any as GroupingFunc;
        if (expression_tree_walker_impl(grouping.args as any as Node, walker, context)) {
          return true;
        }
      }
      break;
    case T_WindowFunc:
      {
        const expr: WindowFunc = node as any as WindowFunc;
        // recurse directly on List
        if (expression_tree_walker_impl(expr.args as any as Node, walker, context)) {
          return true;
        }
        if (walker(expr.aggfilter as any as Node, context)) {
          return true;
        }
        if (walker(expr.runCondition as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_WindowFuncRunCondition:
      {
        const expr: WindowFuncRunCondition = node as any as WindowFuncRunCondition;
        if (walker(expr.arg as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_SubscriptingRef:
      {
        const sbsref: SubscriptingRef = node as any as SubscriptingRef;
        // recurse directly for upper/lower container index lists
        if (expression_tree_walker_impl(sbsref.refupperindexpr as any as Node, walker, context)) {
          return true;
        }
        if (expression_tree_walker_impl(sbsref.reflowerindexpr as any as Node, walker, context)) {
          return true;
        }
        // walker must see the refexpr and refassgnexpr, however
        if (walker(sbsref.refexpr as any as Node, context)) {
          return true;
        }
        if (walker(sbsref.refassgnexpr as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_FuncExpr:
      {
        const expr: FuncExpr = node as any as FuncExpr;
        if (expression_tree_walker_impl(expr.args as any as Node, walker, context)) {
          return true;
        }
      }
      break;
    case T_NamedArgExpr:
      return walker((node as any as NamedArgExpr).arg as any as Node, context);
    case T_OpExpr:
    case T_DistinctExpr: // struct-equivalent to OpExpr
    case T_NullIfExpr: // struct-equivalent to OpExpr
      {
        const expr: OpExpr = node as any as OpExpr;
        if (expression_tree_walker_impl(expr.args as any as Node, walker, context)) {
          return true;
        }
      }
      break;
    case T_ScalarArrayOpExpr:
      {
        const expr: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
        if (expression_tree_walker_impl(expr.args as any as Node, walker, context)) {
          return true;
        }
      }
      break;
    case T_BoolExpr:
      {
        const expr: BoolExpr = node as any as BoolExpr;
        if (expression_tree_walker_impl(expr.args as any as Node, walker, context)) {
          return true;
        }
      }
      break;
    case T_SubLink:
      {
        const sublink: SubLink = node as any as SubLink;
        if (walker(sublink.testexpr, context)) {
          return true;
        }
        // Also invoke the walker on the sublink's Query node, so it
        // can recurse into the sub-query if it wants to.
        return walker(sublink.subselect, context);
      }
      break;
    case T_SubPlan:
      {
        const subplan: SubPlan = node as any as SubPlan;
        // recurse into the testexpr, but not into the Plan
        if (walker(subplan.testexpr, context)) {
          return true;
        }
        // also examine args list
        if (expression_tree_walker_impl(subplan.args as any as Node, walker, context)) {
          return true;
        }
      }
      break;
    case T_AlternativeSubPlan:
      return expression_tree_walker_impl((node as any as AlternativeSubPlan).subplans as any as Node, walker, context);
    case T_FieldSelect:
      return walker((node as any as FieldSelect).arg as any as Node, context);
    case T_FieldStore:
      {
        const fstore: FieldStore = node as any as FieldStore;
        if (walker(fstore.arg as any as Node, context)) {
          return true;
        }
        if (walker(fstore.newvals as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_RelabelType:
      return walker((node as any as RelabelType).arg as any as Node, context);
    case T_CoerceViaIO:
      return walker((node as any as CoerceViaIO).arg as any as Node, context);
    case T_ArrayCoerceExpr:
      {
        const acoerce: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
        if (walker(acoerce.arg as any as Node, context)) {
          return true;
        }
        if (walker(acoerce.elemexpr as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_ConvertRowtypeExpr:
      return walker((node as any as ConvertRowtypeExpr).arg as any as Node, context);
    case T_CollateExpr:
      return walker((node as any as CollateExpr).arg as any as Node, context);
    case T_CaseExpr:
      {
        const caseexpr: CaseExpr = node as any as CaseExpr;
        if (walker(caseexpr.arg as any as Node, context)) {
          return true;
        }
        // we assume walker doesn't care about CaseWhens, either
        for (let temp__state = { l: caseexpr.args, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
          const when: CaseWhen = temp.ptr_value;
          if (walker(when.expr as any as Node, context)) {
            return true;
          }
          if (walker(when.result as any as Node, context)) {
            return true;
          }
        }
        if (walker(caseexpr.defresult as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_ArrayExpr:
      return walker((node as any as ArrayExpr).elements as any as Node, context);
    case T_RowExpr:
      // Assume colnames isn't interesting
      return walker((node as any as RowExpr).args as any as Node, context);
    case T_RowCompareExpr:
      {
        const rcexpr: RowCompareExpr = node as any as RowCompareExpr;
        if (walker(rcexpr.largs as any as Node, context)) {
          return true;
        }
        if (walker(rcexpr.rargs as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_CoalesceExpr:
      return walker((node as any as CoalesceExpr).args as any as Node, context);
    case T_MinMaxExpr:
      return walker((node as any as MinMaxExpr).args as any as Node, context);
    case T_XmlExpr:
      {
        const xexpr: XmlExpr = node as any as XmlExpr;
        if (walker(xexpr.named_args as any as Node, context)) {
          return true;
        }
        // we assume walker doesn't care about arg_names
        if (walker(xexpr.args as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonValueExpr:
      {
        const jve: JsonValueExpr = node as any as JsonValueExpr;
        if (walker(jve.raw_expr as any as Node, context)) {
          return true;
        }
        if (walker(jve.formatted_expr as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonConstructorExpr:
      {
        const ctor: JsonConstructorExpr = node as any as JsonConstructorExpr;
        if (walker(ctor.args as any as Node, context)) {
          return true;
        }
        if (walker(ctor.func as any as Node, context)) {
          return true;
        }
        if (walker(ctor.coercion as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonIsPredicate:
      return walker((node as any as JsonIsPredicate).expr, context);
    case T_JsonExpr:
      {
        const jexpr: JsonExpr = node as any as JsonExpr;
        if (walker(jexpr.formatted_expr, context)) {
          return true;
        }
        if (walker(jexpr.path_spec, context)) {
          return true;
        }
        if (walker(jexpr.passing_values as any as Node, context)) {
          return true;
        }
        // we assume walker doesn't care about passing_names
        if (walker(jexpr.on_empty as any as Node, context)) {
          return true;
        }
        if (walker(jexpr.on_error as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonBehavior:
      {
        const behavior: JsonBehavior = node as any as JsonBehavior;
        if (walker(behavior.expr, context)) {
          return true;
        }
      }
      break;
    case T_NullTest:
      return walker((node as any as NullTest).arg as any as Node, context);
    case T_BooleanTest:
      return walker((node as any as BooleanTest).arg as any as Node, context);
    case T_CoerceToDomain:
      return walker((node as any as CoerceToDomain).arg as any as Node, context);
    case T_TargetEntry:
      return walker((node as any as TargetEntry).expr as any as Node, context);
    case T_Query:
      // Do nothing with a sub-Query, per discussion above
      break;
    case T_WindowClause:
      {
        const wc: WindowClause = node as any as WindowClause;
        if (walker(wc.partitionClause as any as Node, context)) {
          return true;
        }
        if (walker(wc.orderClause as any as Node, context)) {
          return true;
        }
        if (walker(wc.startOffset, context)) {
          return true;
        }
        if (walker(wc.endOffset, context)) {
          return true;
        }
      }
      break;
    case T_CTECycleClause:
      {
        const cc: CTECycleClause = node as any as CTECycleClause;
        if (walker(cc.cycle_mark_value, context)) {
          return true;
        }
        if (walker(cc.cycle_mark_default, context)) {
          return true;
        }
      }
      break;
    case T_CommonTableExpr:
      {
        const cte: CommonTableExpr = node as any as CommonTableExpr;
        // Invoke the walker on the CTE's Query node, so it can
        // recurse into the sub-query if it wants to.
        if (walker(cte.ctequery, context)) {
          return true;
        }
        if (walker(cte.search_clause as any as Node, context)) {
          return true;
        }
        if (walker(cte.cycle_clause as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonKeyValue:
      {
        const kv: JsonKeyValue = node as any as JsonKeyValue;
        if (walker(kv.key as any as Node, context)) {
          return true;
        }
        if (walker(kv.value as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonObjectConstructor:
      {
        const ctor: JsonObjectConstructor = node as any as JsonObjectConstructor;
        if (expression_tree_walker_impl(ctor.exprs as any as Node, walker, context)) {
          return true;
        }
      }
      break;
    case T_JsonArrayConstructor:
      {
        const ctor: JsonArrayConstructor = node as any as JsonArrayConstructor;
        if (expression_tree_walker_impl(ctor.exprs as any as Node, walker, context)) {
          return true;
        }
      }
      break;
    case T_JsonArrayQueryConstructor:
      {
        const ctor: JsonArrayQueryConstructor = node as any as JsonArrayQueryConstructor;
        if (walker(ctor.query, context)) {
          return true;
        }
      }
      break;
    case T_JsonAggConstructor:
      {
        const ctor: JsonAggConstructor = node as any as JsonAggConstructor;
        if (walker(ctor.agg_filter, context)) {
          return true;
        }
        if (walker(ctor.agg_order as any as Node, context)) {
          return true;
        }
        if (walker(ctor.over as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonObjectAgg:
      {
        const ctor: JsonObjectAgg = node as any as JsonObjectAgg;
        if (walker(ctor.constructor_ as any as Node, context)) {
          return true;
        }
        if (walker(ctor.arg as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonArrayAgg:
      {
        const ctor: JsonArrayAgg = node as any as JsonArrayAgg;
        if (walker(ctor.constructor_ as any as Node, context)) {
          return true;
        }
        if (walker(ctor.arg as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_PartitionBoundSpec:
      {
        const pbs: PartitionBoundSpec = node as any as PartitionBoundSpec;
        if (walker(pbs.listdatums as any as Node, context)) {
          return true;
        }
        if (walker(pbs.lowerdatums as any as Node, context)) {
          return true;
        }
        if (walker(pbs.upperdatums as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_PartitionRangeDatum:
      {
        const prd: PartitionRangeDatum = node as any as PartitionRangeDatum;
        if (walker(prd.value, context)) {
          return true;
        }
      }
      break;
    case T_List:
      for (let temp__state = { l: node as any as List, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
        if (walker(temp.ptr_value, context)) {
          return true;
        }
      }
      break;
    case T_FromExpr:
      {
        const from: FromExpr = node as any as FromExpr;
        if (expression_tree_walker_impl(from.fromlist as any as Node, walker, context)) {
          return true;
        }
        if (walker(from.quals, context)) {
          return true;
        }
      }
      break;
    case T_OnConflictExpr:
      {
        const onconflict: OnConflictExpr = node as any as OnConflictExpr;
        if (walker(onconflict.arbiterElems as any as Node, context)) {
          return true;
        }
        if (walker(onconflict.arbiterWhere, context)) {
          return true;
        }
        if (walker(onconflict.onConflictSet as any as Node, context)) {
          return true;
        }
        if (walker(onconflict.onConflictWhere, context)) {
          return true;
        }
        if (walker(onconflict.exclRelTlist as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_MergeAction:
      {
        const action: MergeAction = node as any as MergeAction;
        if (walker(action.qual, context)) {
          return true;
        }
        if (walker(action.targetList as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_PartitionPruneStepOp:
      {
        const opstep: PartitionPruneStepOp = node as any as PartitionPruneStepOp;
        if (walker(opstep.exprs as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_PartitionPruneStepCombine:
      // no expression subnodes
      break;
    case T_JoinExpr:
      {
        const join: JoinExpr = node as any as JoinExpr;
        if (walker(join.larg, context)) {
          return true;
        }
        if (walker(join.rarg, context)) {
          return true;
        }
        if (walker(join.quals, context)) {
          return true;
        }
        // alias clause, using list are deemed uninteresting.
      }
      break;
    case T_SetOperationStmt:
      {
        const setop: SetOperationStmt = node as any as SetOperationStmt;
        if (walker(setop.larg, context)) {
          return true;
        }
        if (walker(setop.rarg, context)) {
          return true;
        }
        // groupClauses are deemed uninteresting
      }
      break;
    case T_IndexClause:
      {
        const iclause: IndexClause = node as any as IndexClause;
        if (walker(iclause.rinfo as any as Node, context)) {
          return true;
        }
        if (expression_tree_walker_impl(iclause.indexquals as any as Node, walker, context)) {
          return true;
        }
      }
      break;
    case T_PlaceHolderVar:
      return walker((node as any as PlaceHolderVar).phexpr as any as Node, context);
    case T_InferenceElem:
      return walker((node as any as InferenceElem).expr, context);
    case T_ReturningExpr:
      return walker((node as any as ReturningExpr).retexpr as any as Node, context);
    case T_AppendRelInfo:
      {
        const appinfo: AppendRelInfo = node as any as AppendRelInfo;
        if (expression_tree_walker_impl(appinfo.translated_vars as any as Node, walker, context)) {
          return true;
        }
      }
      break;
    case T_PlaceHolderInfo:
      return walker((node as any as PlaceHolderInfo).ph_var as any as Node, context);
    case T_RangeTblFunction:
      return walker((node as any as RangeTblFunction).funcexpr, context);
    case T_TableSampleClause:
      {
        const tsc: TableSampleClause = node as any as TableSampleClause;
        if (expression_tree_walker_impl(tsc.args as any as Node, walker, context)) {
          return true;
        }
        if (walker(tsc.repeatable as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_TableFunc:
      {
        const tf: TableFunc = node as any as TableFunc;
        if (walker(tf.ns_uris as any as Node, context)) {
          return true;
        }
        if (walker(tf.docexpr, context)) {
          return true;
        }
        if (walker(tf.rowexpr, context)) {
          return true;
        }
        if (walker(tf.colexprs as any as Node, context)) {
          return true;
        }
        if (walker(tf.coldefexprs as any as Node, context)) {
          return true;
        }
        if (walker(tf.colvalexprs as any as Node, context)) {
          return true;
        }
        if (walker(tf.passingvalexprs as any as Node, context)) {
          return true;
        }
      }
      break;
    default:
      throw elog(21, $c, 2682, 'expression_tree_walker_impl')("unrecognized node type: %d", node.type | 0);
      break;
  }
  return false;
  // The WALK() macro can be re-used below, but LIST_WALK() not so much
}

/**
 * query_tree_walker --- initiate a walk of a Query's expressions
 *
 * This routine exists just to reduce the number of places that need to know
 * where all the expression subtrees of a Query are.  Note it can be used
 * for starting a walk at top level of a Query regardless of whether the
 * walker intends to descend into subqueries.  It is also useful for
 * descending into subqueries within a walker.
 *
 * Some callers want to suppress visitation of certain items in the sub-Query,
 * typically because they need to process them specially, or don't actually
 * want to recurse into subqueries.  This is supported by the flags argument,
 * which is the bitwise OR of flag values to add or suppress visitation of
 * indicated items.  (More flag bits may be added as needed.)
 */
export function query_tree_walker_impl(query: Query, walker: tree_walker_callback, context: any, flags: number): boolean {
  // We don't walk any utilityStmt here. However, we can't easily assert
  // that it is absent, since there are at least two code paths by which
  // action statements from CREATE RULE end up here, and NOTIFY is allowed
  // in a rule action.
  if (walker(query.targetList as any as Node, context)) {
    return true;
  }
  if (walker(query.withCheckOptions as any as Node, context)) {
    return true;
  }
  if (walker(query.onConflict as any as Node, context)) {
    return true;
  }
  if (walker(query.mergeActionList as any as Node, context)) {
    return true;
  }
  if (walker(query.mergeJoinCondition, context)) {
    return true;
  }
  if (walker(query.returningList as any as Node, context)) {
    return true;
  }
  if (walker(query.jointree as any as Node, context)) {
    return true;
  }
  if (walker(query.setOperations, context)) {
    return true;
  }
  if (walker(query.havingQual, context)) {
    return true;
  }
  if (walker(query.limitOffset, context)) {
    return true;
  }
  if (walker(query.limitCount, context)) {
    return true;
  }
  // Most callers aren't interested in SortGroupClause nodes since those
  // don't contain actual expressions. However they do contain OIDs which
  // may be needed by dependency walkers etc.
  if (flags & QTW_EXAMINE_SORTGROUP) {
    if (walker(query.groupClause as any as Node, context)) {
      return true;
    }
    if (walker(query.windowClause as any as Node, context)) {
      return true;
    }
    if (walker(query.sortClause as any as Node, context)) {
      return true;
    }
    if (walker(query.distinctClause as any as Node, context)) {
      return true;
    }
  } else {
    // But we need to walk the expressions under WindowClause nodes even
    // if we're not interested in SortGroupClause nodes.
    let lc: ListCell = null;
    for (let lc__state = { l: query.windowClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const wc: WindowClause = lc.ptr_value;
      if (walker(wc.startOffset, context)) {
        return true;
      }
      if (walker(wc.endOffset, context)) {
        return true;
      }
    }
  }
  // groupingSets and rowMarks are not walked:
  //
  // groupingSets contain only ressortgrouprefs (integers) which are
  // meaningless without the corresponding groupClause or tlist.
  // Accordingly, any walker that needs to care about them needs to handle
  // them itself in its Query processing.
  //
  // rowMarks is not walked because it contains only rangetable indexes (and
  // flags etc.) and therefore should be handled at Query level similarly.
  if ((flags & QTW_IGNORE_CTE_SUBQUERIES) === 0) {
    if (walker(query.cteList as any as Node, context)) {
      return true;
    }
  }
  if ((flags & QTW_IGNORE_RANGE_TABLE) === 0) {
    if (range_table_walker_impl(query.rtable, walker, context, flags)) {
      return true;
    }
  }
  return false;
}

/**
 * range_table_walker is just the part of query_tree_walker that scans
 * a query's rangetable.  This is split out since it can be useful on
 * its own.
 */
export function range_table_walker_impl(rtable: List, walker: tree_walker_callback, context: any, flags: number): boolean {
  let rt: ListCell = null;
  for (let rt__state = { l: rtable, i: 0 } as ForEachState; rt__state.l !== null && rt__state.i < rt__state.l.length ? (rt = ListCell.at(rt__state.l.elements, rt__state.i), 1) : (rt = null, 0); rt__state.i++) {
    const rte: RangeTblEntry = rt.ptr_value;
    if (range_table_entry_walker_impl(rte, walker, context, flags)) {
      return true;
    }
  }
  return false;
}

/** Some callers even want to scan the expressions in individual RTEs. */
export function range_table_entry_walker_impl(rte: RangeTblEntry, walker: tree_walker_callback, context: any, flags: number): boolean {
  // Walkers might need to examine the RTE node itself either before or
  // after visiting its contents (or, conceivably, both).  Note that if you
  // specify neither flag, the walker won't be called on the RTE at all.
  if (flags & QTW_EXAMINE_RTES_BEFORE) {
    if (walker(rte as any as Node, context)) {
      return true;
    }
  }
  switch (rte.rtekind) {
    case RTE_RELATION:
      if (walker(rte.tablesample as any as Node, context)) {
        return true;
      }
      break;
    case RTE_SUBQUERY:
      if ((flags & QTW_IGNORE_RT_SUBQUERIES) === 0) {
        if (walker(rte.subquery as any as Node, context)) {
          return true;
        }
      }
      break;
    case RTE_JOIN:
      if ((flags & QTW_IGNORE_JOINALIASES) === 0) {
        if (walker(rte.joinaliasvars as any as Node, context)) {
          return true;
        }
      }
      break;
    case RTE_FUNCTION:
      if (walker(rte.functions as any as Node, context)) {
        return true;
      }
      break;
    case RTE_TABLEFUNC:
      if (walker(rte.tablefunc as any as Node, context)) {
        return true;
      }
      break;
    case RTE_VALUES:
      if (walker(rte.values_lists as any as Node, context)) {
        return true;
      }
      break;
    case RTE_CTE:
    case RTE_NAMEDTUPLESTORE:
    case RTE_RESULT:
      // nothing to do
      break;
    case RTE_GROUP:
      if ((flags & QTW_IGNORE_GROUPEXPRS) === 0) {
        if (walker(rte.groupexprs as any as Node, context)) {
          return true;
        }
      }
      break;
  }
  if (walker(rte.securityQuals as any as Node, context)) {
    return true;
  }
  if (flags & QTW_EXAMINE_RTES_AFTER) {
    if (walker(rte as any as Node, context)) {
      return true;
    }
  }
  return false;
}

/**
 * expression_tree_mutator() is designed to support routines that make a
 * modified copy of an expression tree, with some nodes being added,
 * removed, or replaced by new subtrees.  The original tree is (normally)
 * not changed.  Each recursion level is responsible for returning a copy of
 * (or appropriately modified substitute for) the subtree it is handed.
 * A mutator routine should look like this:
 *
 * Node * my_mutator (Node *node, my_struct *context)
 * {
 *   if (node == NULL)
 *     return NULL;
 *   // check for nodes that special work is required for, eg:
 *   if (IsA(node, Var))
 *   {
 *     ... create and return modified copy of Var node
 *   }
 *   else if (IsA(node, ...))
 *   {
 *     ... do special transformations of other node types
 *   }
 *   // for any node type not specially processed, do:
 *   return expression_tree_mutator(node, my_mutator, context);
 * }
 *
 * The "context" argument points to a struct that holds whatever context
 * information the mutator routine needs --- it can be used to return extra
 * data gathered by the mutator, too.  This argument is not touched by
 * expression_tree_mutator, but it is passed down to recursive sub-invocations
 * of my_mutator.  The tree walk is started from a setup routine that
 * fills in the appropriate context struct, calls my_mutator with the
 * top-level node of the tree, and does any required post-processing.
 *
 * Each level of recursion must return an appropriately modified Node.
 * If expression_tree_mutator() is called, it will make an exact copy
 * of the given Node, but invoke my_mutator() to copy the sub-node(s)
 * of that Node.  In this way, my_mutator() has full control over the
 * copying process but need not directly deal with expression trees
 * that it has no interest in.
 *
 * Just as for expression_tree_walker, the node types handled by
 * expression_tree_mutator include all those normally found in target lists
 * and qualifier clauses during the planning stage.
 *
 * expression_tree_mutator will handle SubLink nodes by recursing normally
 * into the "testexpr" subtree (which is an expression belonging to the outer
 * plan).  It will also call the mutator on the sub-Query node; however, when
 * expression_tree_mutator itself is called on a Query node, it does nothing
 * and returns the unmodified Query node.  The net effect is that unless the
 * mutator does something special at a Query node, sub-selects will not be
 * visited or modified; the original sub-select will be linked to by the new
 * SubLink node.  Mutators that want to descend into sub-selects will usually
 * do so by recognizing Query nodes and calling query_tree_mutator (below).
 *
 * expression_tree_mutator will handle a SubPlan node by recursing into the
 * "testexpr" and the "args" list (which belong to the outer plan), but it
 * will simply copy the link to the inner plan, since that's typically what
 * expression tree mutators want.  A mutator that wants to modify the subplan
 * can force appropriate behavior by recognizing SubPlan expression nodes
 * and doing the right thing.
 */
export function expression_tree_mutator_impl(node: Node, mutator: tree_mutator_callback, context: any): Node {
  // The mutator has already decided not to modify the current node, but we
  // must call the mutator for any sub-nodes.
  if (node === null) {
    return null;
  }
  // Guard against stack overflow due to overly complex expressions
  check_stack_depth();
  switch (node.type) {
    // Primitive node types with no expression subnodes.  Var and
    // Const are frequent enough to deserve special cases, the others
    // we just use copyObject for.
    case T_Var:
      {
        const var_: Var = node as any as Var;
        let newnode: Var = null;
        newnode = new Var(), newnode.$set(var_);
        // Assume we need not copy the varnullingrels bitmapset
        return newnode as any as Node;
      }
      break;
    case T_Const:
      {
        const oldnode: Const = node as any as Const;
        let newnode: Const = null;
        newnode = new Const(), newnode.$set(oldnode);
        // XXX we don't bother with datumCopy; should we?
        return newnode as any as Node;
      }
      break;
    case T_Param:
    case T_CaseTestExpr:
    case T_SQLValueFunction:
    case T_JsonFormat:
    case T_CoerceToDomainValue:
    case T_SetToDefault:
    case T_CurrentOfExpr:
    case T_NextValueExpr:
    case T_RangeTblRef:
    case T_SortGroupClause:
    case T_CTESearchClause:
    case T_MergeSupportFunc:
      return copyObjectImpl(node);
    case T_WithCheckOption:
      {
        const wco: WithCheckOption = node as any as WithCheckOption;
        let newnode: WithCheckOption = null;
        newnode = new WithCheckOption(), newnode.$set(wco);
        newnode.qual = mutator(wco.qual, context);
        return newnode as any as Node;
      }
    case T_Aggref:
      {
        const aggref: Aggref = node as any as Aggref;
        let newnode: Aggref = null;
        newnode = new Aggref(), newnode.$set(aggref);
        // assume mutation doesn't change types of arguments
        newnode.aggargtypes = list_copy(aggref.aggargtypes);
        newnode.aggdirectargs = mutator(aggref.aggdirectargs as any as Node, context) as any as List;
        newnode.args = mutator(aggref.args as any as Node, context) as any as List;
        newnode.aggorder = mutator(aggref.aggorder as any as Node, context) as any as List;
        newnode.aggdistinct = mutator(aggref.aggdistinct as any as Node, context) as any as List;
        newnode.aggfilter = mutator(aggref.aggfilter as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_GroupingFunc:
      {
        const grouping: GroupingFunc = node as any as GroupingFunc;
        let newnode: GroupingFunc = null;
        newnode = new GroupingFunc(), newnode.$set(grouping);
        newnode.args = mutator(grouping.args as any as Node, context) as any as List;
        // We assume here that mutating the arguments does not change
        // the semantics, i.e. that the arguments are not mutated in a
        // way that makes them semantically different from their
        // previously matching expressions in the GROUP BY clause.
        //
        // If a mutator somehow wanted to do this, it would have to
        // handle the refs and cols lists itself as appropriate.
        newnode.refs = list_copy(grouping.refs);
        newnode.cols = list_copy(grouping.cols);
        return newnode as any as Node;
      }
      break;
    case T_WindowFunc:
      {
        const wfunc: WindowFunc = node as any as WindowFunc;
        let newnode: WindowFunc = null;
        newnode = new WindowFunc(), newnode.$set(wfunc);
        newnode.args = mutator(wfunc.args as any as Node, context) as any as List;
        newnode.aggfilter = mutator(wfunc.aggfilter as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_WindowFuncRunCondition:
      {
        const wfuncrc: WindowFuncRunCondition = node as any as WindowFuncRunCondition;
        let newnode: WindowFuncRunCondition = null;
        newnode = new WindowFuncRunCondition(), newnode.$set(wfuncrc);
        newnode.arg = mutator(wfuncrc.arg as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_SubscriptingRef:
      {
        const sbsref: SubscriptingRef = node as any as SubscriptingRef;
        let newnode: SubscriptingRef = null;
        newnode = new SubscriptingRef(), newnode.$set(sbsref);
        newnode.refupperindexpr = mutator(sbsref.refupperindexpr as any as Node, context) as any as List;
        newnode.reflowerindexpr = mutator(sbsref.reflowerindexpr as any as Node, context) as any as List;
        newnode.refexpr = mutator(sbsref.refexpr as any as Node, context) as any as Expr;
        newnode.refassgnexpr = mutator(sbsref.refassgnexpr as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_FuncExpr:
      {
        const expr: FuncExpr = node as any as FuncExpr;
        let newnode: FuncExpr = null;
        newnode = new FuncExpr(), newnode.$set(expr);
        newnode.args = mutator(expr.args as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_NamedArgExpr:
      {
        const nexpr: NamedArgExpr = node as any as NamedArgExpr;
        let newnode: NamedArgExpr = null;
        newnode = new NamedArgExpr(), newnode.$set(nexpr);
        newnode.arg = mutator(nexpr.arg as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_OpExpr:
      {
        const expr: OpExpr = node as any as OpExpr;
        let newnode: OpExpr = null;
        newnode = new OpExpr(), newnode.$set(expr);
        newnode.args = mutator(expr.args as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_DistinctExpr:
      {
        const expr: OpExpr = node as any as OpExpr;
        let newnode: OpExpr = null;
        newnode = new OpExpr(), newnode.$set(expr);
        newnode.args = mutator(expr.args as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_NullIfExpr:
      {
        const expr: OpExpr = node as any as OpExpr;
        let newnode: OpExpr = null;
        newnode = new OpExpr(), newnode.$set(expr);
        newnode.args = mutator(expr.args as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_ScalarArrayOpExpr:
      {
        const expr: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
        let newnode: ScalarArrayOpExpr = null;
        newnode = new ScalarArrayOpExpr(), newnode.$set(expr);
        newnode.args = mutator(expr.args as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_BoolExpr:
      {
        const expr: BoolExpr = node as any as BoolExpr;
        let newnode: BoolExpr = null;
        newnode = new BoolExpr(), newnode.$set(expr);
        newnode.args = mutator(expr.args as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_SubLink:
      {
        const sublink: SubLink = node as any as SubLink;
        let newnode: SubLink = null;
        newnode = new SubLink(), newnode.$set(sublink);
        newnode.testexpr = mutator(sublink.testexpr, context);
        // Also invoke the mutator on the sublink's Query node, so it
        // can recurse into the sub-query if it wants to.
        newnode.subselect = mutator(sublink.subselect, context);
        return newnode as any as Node;
      }
      break;
    case T_SubPlan:
      {
        const subplan: SubPlan = node as any as SubPlan;
        let newnode: SubPlan = null;
        newnode = new SubPlan(), newnode.$set(subplan);
        // transform testexpr
        newnode.testexpr = mutator(subplan.testexpr, context);
        // transform args list (params to be passed to subplan)
        newnode.args = mutator(subplan.args as any as Node, context) as any as List;
        // but not the sub-Plan itself, which is referenced as-is
        return newnode as any as Node;
      }
      break;
    case T_AlternativeSubPlan:
      {
        const asplan: AlternativeSubPlan = node as any as AlternativeSubPlan;
        let newnode: AlternativeSubPlan = null;
        newnode = new AlternativeSubPlan(), newnode.$set(asplan);
        newnode.subplans = mutator(asplan.subplans as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_FieldSelect:
      {
        const fselect: FieldSelect = node as any as FieldSelect;
        let newnode: FieldSelect = null;
        newnode = new FieldSelect(), newnode.$set(fselect);
        newnode.arg = mutator(fselect.arg as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_FieldStore:
      {
        const fstore: FieldStore = node as any as FieldStore;
        let newnode: FieldStore = null;
        newnode = new FieldStore(), newnode.$set(fstore);
        newnode.arg = mutator(fstore.arg as any as Node, context) as any as Expr;
        newnode.newvals = mutator(fstore.newvals as any as Node, context) as any as List;
        newnode.fieldnums = list_copy(fstore.fieldnums);
        return newnode as any as Node;
      }
      break;
    case T_RelabelType:
      {
        const relabel: RelabelType = node as any as RelabelType;
        let newnode: RelabelType = null;
        newnode = new RelabelType(), newnode.$set(relabel);
        newnode.arg = mutator(relabel.arg as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_CoerceViaIO:
      {
        const iocoerce: CoerceViaIO = node as any as CoerceViaIO;
        let newnode: CoerceViaIO = null;
        newnode = new CoerceViaIO(), newnode.$set(iocoerce);
        newnode.arg = mutator(iocoerce.arg as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_ArrayCoerceExpr:
      {
        const acoerce: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
        let newnode: ArrayCoerceExpr = null;
        newnode = new ArrayCoerceExpr(), newnode.$set(acoerce);
        newnode.arg = mutator(acoerce.arg as any as Node, context) as any as Expr;
        newnode.elemexpr = mutator(acoerce.elemexpr as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_ConvertRowtypeExpr:
      {
        const convexpr: ConvertRowtypeExpr = node as any as ConvertRowtypeExpr;
        let newnode: ConvertRowtypeExpr = null;
        newnode = new ConvertRowtypeExpr(), newnode.$set(convexpr);
        newnode.arg = mutator(convexpr.arg as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_CollateExpr:
      {
        const collate: CollateExpr = node as any as CollateExpr;
        let newnode: CollateExpr = null;
        newnode = new CollateExpr(), newnode.$set(collate);
        newnode.arg = mutator(collate.arg as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_CaseExpr:
      {
        const caseexpr: CaseExpr = node as any as CaseExpr;
        let newnode: CaseExpr = null;
        newnode = new CaseExpr(), newnode.$set(caseexpr);
        newnode.arg = mutator(caseexpr.arg as any as Node, context) as any as Expr;
        newnode.args = mutator(caseexpr.args as any as Node, context) as any as List;
        newnode.defresult = mutator(caseexpr.defresult as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_CaseWhen:
      {
        const casewhen: CaseWhen = node as any as CaseWhen;
        let newnode: CaseWhen = null;
        newnode = new CaseWhen(), newnode.$set(casewhen);
        newnode.expr = mutator(casewhen.expr as any as Node, context) as any as Expr;
        newnode.result = mutator(casewhen.result as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_ArrayExpr:
      {
        const arrayexpr: ArrayExpr = node as any as ArrayExpr;
        let newnode: ArrayExpr = null;
        newnode = new ArrayExpr(), newnode.$set(arrayexpr);
        newnode.elements = mutator(arrayexpr.elements as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_RowExpr:
      {
        const rowexpr: RowExpr = node as any as RowExpr;
        let newnode: RowExpr = null;
        newnode = new RowExpr(), newnode.$set(rowexpr);
        newnode.args = mutator(rowexpr.args as any as Node, context) as any as List;
        // Assume colnames needn't be duplicated
        return newnode as any as Node;
      }
      break;
    case T_RowCompareExpr:
      {
        const rcexpr: RowCompareExpr = node as any as RowCompareExpr;
        let newnode: RowCompareExpr = null;
        newnode = new RowCompareExpr(), newnode.$set(rcexpr);
        newnode.largs = mutator(rcexpr.largs as any as Node, context) as any as List;
        newnode.rargs = mutator(rcexpr.rargs as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_CoalesceExpr:
      {
        const coalesceexpr: CoalesceExpr = node as any as CoalesceExpr;
        let newnode: CoalesceExpr = null;
        newnode = new CoalesceExpr(), newnode.$set(coalesceexpr);
        newnode.args = mutator(coalesceexpr.args as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_MinMaxExpr:
      {
        const minmaxexpr: MinMaxExpr = node as any as MinMaxExpr;
        let newnode: MinMaxExpr = null;
        newnode = new MinMaxExpr(), newnode.$set(minmaxexpr);
        newnode.args = mutator(minmaxexpr.args as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_XmlExpr:
      {
        const xexpr: XmlExpr = node as any as XmlExpr;
        let newnode: XmlExpr = null;
        newnode = new XmlExpr(), newnode.$set(xexpr);
        newnode.named_args = mutator(xexpr.named_args as any as Node, context) as any as List;
        // assume mutator does not care about arg_names
        newnode.args = mutator(xexpr.args as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_JsonReturning:
      {
        const jr: JsonReturning = node as any as JsonReturning;
        let newnode: JsonReturning = null;
        newnode = new JsonReturning(), newnode.$set(jr);
        newnode.format = mutator(jr.format as any as Node, context) as any as JsonFormat;
        return newnode as any as Node;
      }
    case T_JsonValueExpr:
      {
        const jve: JsonValueExpr = node as any as JsonValueExpr;
        let newnode: JsonValueExpr = null;
        newnode = new JsonValueExpr(), newnode.$set(jve);
        newnode.raw_expr = mutator(jve.raw_expr as any as Node, context) as any as Expr;
        newnode.formatted_expr = mutator(jve.formatted_expr as any as Node, context) as any as Expr;
        newnode.format = mutator(jve.format as any as Node, context) as any as JsonFormat;
        return newnode as any as Node;
      }
    case T_JsonConstructorExpr:
      {
        const jce: JsonConstructorExpr = node as any as JsonConstructorExpr;
        let newnode: JsonConstructorExpr = null;
        newnode = new JsonConstructorExpr(), newnode.$set(jce);
        newnode.args = mutator(jce.args as any as Node, context) as any as List;
        newnode.func = mutator(jce.func as any as Node, context) as any as Expr;
        newnode.coercion = mutator(jce.coercion as any as Node, context) as any as Expr;
        newnode.returning = mutator(jce.returning as any as Node, context) as any as JsonReturning;
        return newnode as any as Node;
      }
    case T_JsonIsPredicate:
      {
        const pred: JsonIsPredicate = node as any as JsonIsPredicate;
        let newnode: JsonIsPredicate = null;
        newnode = new JsonIsPredicate(), newnode.$set(pred);
        newnode.expr = mutator(pred.expr, context);
        newnode.format = mutator(pred.format as any as Node, context) as any as JsonFormat;
        return newnode as any as Node;
      }
    case T_JsonExpr:
      {
        const jexpr: JsonExpr = node as any as JsonExpr;
        let newnode: JsonExpr = null;
        newnode = new JsonExpr(), newnode.$set(jexpr);
        newnode.formatted_expr = mutator(jexpr.formatted_expr, context);
        newnode.path_spec = mutator(jexpr.path_spec, context);
        newnode.passing_values = mutator(jexpr.passing_values as any as Node, context) as any as List;
        // assume mutator does not care about passing_names
        newnode.on_empty = mutator(jexpr.on_empty as any as Node, context) as any as JsonBehavior;
        newnode.on_error = mutator(jexpr.on_error as any as Node, context) as any as JsonBehavior;
        return newnode as any as Node;
      }
      break;
    case T_JsonBehavior:
      {
        const behavior: JsonBehavior = node as any as JsonBehavior;
        let newnode: JsonBehavior = null;
        newnode = new JsonBehavior(), newnode.$set(behavior);
        newnode.expr = mutator(behavior.expr, context);
        return newnode as any as Node;
      }
      break;
    case T_NullTest:
      {
        const ntest: NullTest = node as any as NullTest;
        let newnode: NullTest = null;
        newnode = new NullTest(), newnode.$set(ntest);
        newnode.arg = mutator(ntest.arg as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_BooleanTest:
      {
        const btest: BooleanTest = node as any as BooleanTest;
        let newnode: BooleanTest = null;
        newnode = new BooleanTest(), newnode.$set(btest);
        newnode.arg = mutator(btest.arg as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_CoerceToDomain:
      {
        const ctest: CoerceToDomain = node as any as CoerceToDomain;
        let newnode: CoerceToDomain = null;
        newnode = new CoerceToDomain(), newnode.$set(ctest);
        newnode.arg = mutator(ctest.arg as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_ReturningExpr:
      {
        const rexpr: ReturningExpr = node as any as ReturningExpr;
        let newnode: ReturningExpr = null;
        newnode = new ReturningExpr(), newnode.$set(rexpr);
        newnode.retexpr = mutator(rexpr.retexpr as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_TargetEntry:
      {
        const targetentry: TargetEntry = node as any as TargetEntry;
        let newnode: TargetEntry = null;
        newnode = new TargetEntry(), newnode.$set(targetentry);
        newnode.expr = mutator(targetentry.expr as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_Query:
      // Do nothing with a sub-Query, per discussion above
      return node;
    case T_WindowClause:
      {
        const wc: WindowClause = node as any as WindowClause;
        let newnode: WindowClause = null;
        newnode = new WindowClause(), newnode.$set(wc);
        newnode.partitionClause = mutator(wc.partitionClause as any as Node, context) as any as List;
        newnode.orderClause = mutator(wc.orderClause as any as Node, context) as any as List;
        newnode.startOffset = mutator(wc.startOffset, context);
        newnode.endOffset = mutator(wc.endOffset, context);
        return newnode as any as Node;
      }
      break;
    case T_CTECycleClause:
      {
        const cc: CTECycleClause = node as any as CTECycleClause;
        let newnode: CTECycleClause = null;
        newnode = new CTECycleClause(), newnode.$set(cc);
        newnode.cycle_mark_value = mutator(cc.cycle_mark_value, context);
        newnode.cycle_mark_default = mutator(cc.cycle_mark_default, context);
        return newnode as any as Node;
      }
      break;
    case T_CommonTableExpr:
      {
        const cte: CommonTableExpr = node as any as CommonTableExpr;
        let newnode: CommonTableExpr = null;
        newnode = new CommonTableExpr(), newnode.$set(cte);
        // Also invoke the mutator on the CTE's Query node, so it can
        // recurse into the sub-query if it wants to.
        newnode.ctequery = mutator(cte.ctequery, context);
        newnode.search_clause = mutator(cte.search_clause as any as Node, context) as any as CTESearchClause;
        newnode.cycle_clause = mutator(cte.cycle_clause as any as Node, context) as any as CTECycleClause;
        return newnode as any as Node;
      }
      break;
    case T_PartitionBoundSpec:
      {
        const pbs: PartitionBoundSpec = node as any as PartitionBoundSpec;
        let newnode: PartitionBoundSpec = null;
        newnode = new PartitionBoundSpec(), newnode.$set(pbs);
        newnode.listdatums = mutator(pbs.listdatums as any as Node, context) as any as List;
        newnode.lowerdatums = mutator(pbs.lowerdatums as any as Node, context) as any as List;
        newnode.upperdatums = mutator(pbs.upperdatums as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_PartitionRangeDatum:
      {
        const prd: PartitionRangeDatum = node as any as PartitionRangeDatum;
        let newnode: PartitionRangeDatum = null;
        newnode = new PartitionRangeDatum(), newnode.$set(prd);
        newnode.value = mutator(prd.value, context);
        return newnode as any as Node;
      }
      break;
    case T_List:
      {
        // We assume the mutator isn't interested in the list nodes
        // per se, so just invoke it on each list element. NOTE: this
        // would fail badly on a list with integer elements!
        let resultlist: List = null;
        let temp: ListCell = null;
        resultlist = null;
        for (let temp__state = { l: node as any as List, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
          resultlist = lappend(resultlist, mutator(temp.ptr_value, context));
        }
        return resultlist as any as Node;
      }
      break;
    case T_FromExpr:
      {
        const from: FromExpr = node as any as FromExpr;
        let newnode: FromExpr = null;
        newnode = new FromExpr(), newnode.$set(from);
        newnode.fromlist = mutator(from.fromlist as any as Node, context) as any as List;
        newnode.quals = mutator(from.quals, context);
        return newnode as any as Node;
      }
      break;
    case T_OnConflictExpr:
      {
        const oc: OnConflictExpr = node as any as OnConflictExpr;
        let newnode: OnConflictExpr = null;
        newnode = new OnConflictExpr(), newnode.$set(oc);
        newnode.arbiterElems = mutator(oc.arbiterElems as any as Node, context) as any as List;
        newnode.arbiterWhere = mutator(oc.arbiterWhere, context);
        newnode.onConflictSet = mutator(oc.onConflictSet as any as Node, context) as any as List;
        newnode.onConflictWhere = mutator(oc.onConflictWhere, context);
        newnode.exclRelTlist = mutator(oc.exclRelTlist as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_MergeAction:
      {
        const action: MergeAction = node as any as MergeAction;
        let newnode: MergeAction = null;
        newnode = new MergeAction(), newnode.$set(action);
        newnode.qual = mutator(action.qual, context);
        newnode.targetList = mutator(action.targetList as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_PartitionPruneStepOp:
      {
        const opstep: PartitionPruneStepOp = node as any as PartitionPruneStepOp;
        let newnode: PartitionPruneStepOp = null;
        newnode = new PartitionPruneStepOp(), newnode.$set(opstep);
        newnode.exprs = mutator(opstep.exprs as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_PartitionPruneStepCombine:
      // no expression sub-nodes
      return copyObjectImpl(node);
    case T_JoinExpr:
      {
        const join: JoinExpr = node as any as JoinExpr;
        let newnode: JoinExpr = null;
        newnode = new JoinExpr(), newnode.$set(join);
        newnode.larg = mutator(join.larg, context);
        newnode.rarg = mutator(join.rarg, context);
        newnode.quals = mutator(join.quals, context);
        // We do not mutate alias or using by default
        return newnode as any as Node;
      }
      break;
    case T_SetOperationStmt:
      {
        const setop: SetOperationStmt = node as any as SetOperationStmt;
        let newnode: SetOperationStmt = null;
        newnode = new SetOperationStmt(), newnode.$set(setop);
        newnode.larg = mutator(setop.larg, context);
        newnode.rarg = mutator(setop.rarg, context);
        // We do not mutate groupClauses by default
        return newnode as any as Node;
      }
      break;
    case T_IndexClause:
      {
        const iclause: IndexClause = node as any as IndexClause;
        let newnode: IndexClause = null;
        newnode = new IndexClause(), newnode.$set(iclause);
        newnode.rinfo = mutator(iclause.rinfo as any as Node, context) as any as RestrictInfo;
        newnode.indexquals = mutator(iclause.indexquals as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    case T_PlaceHolderVar:
      {
        const phv: PlaceHolderVar = node as any as PlaceHolderVar;
        let newnode: PlaceHolderVar = null;
        newnode = new PlaceHolderVar(), newnode.$set(phv);
        newnode.phexpr = mutator(phv.phexpr as any as Node, context) as any as Expr;
        // Assume we need not copy the relids bitmapsets
        return newnode as any as Node;
      }
      break;
    case T_InferenceElem:
      {
        const inferenceelemdexpr: InferenceElem = node as any as InferenceElem;
        let newnode: InferenceElem = null;
        newnode = new InferenceElem(), newnode.$set(inferenceelemdexpr);
        newnode.expr = mutator(newnode.expr, context);
        return newnode as any as Node;
      }
      break;
    case T_AppendRelInfo:
      {
        const appinfo: AppendRelInfo = node as any as AppendRelInfo;
        let newnode: AppendRelInfo = null;
        newnode = new AppendRelInfo(), newnode.$set(appinfo);
        newnode.translated_vars = mutator(appinfo.translated_vars as any as Node, context) as any as List;
        // Assume nothing need be done with parent_colnos[]
        return newnode as any as Node;
      }
      break;
    case T_PlaceHolderInfo:
      {
        const phinfo: PlaceHolderInfo = node as any as PlaceHolderInfo;
        let newnode: PlaceHolderInfo = null;
        newnode = new PlaceHolderInfo(), newnode.$set(phinfo);
        newnode.ph_var = mutator(phinfo.ph_var as any as Node, context) as any as PlaceHolderVar;
        // Assume we need not copy the relids bitmapsets
        return newnode as any as Node;
      }
      break;
    case T_RangeTblFunction:
      {
        const rtfunc: RangeTblFunction = node as any as RangeTblFunction;
        let newnode: RangeTblFunction = null;
        newnode = new RangeTblFunction(), newnode.$set(rtfunc);
        newnode.funcexpr = mutator(rtfunc.funcexpr, context);
        // Assume we need not copy the coldef info lists
        return newnode as any as Node;
      }
      break;
    case T_TableSampleClause:
      {
        const tsc: TableSampleClause = node as any as TableSampleClause;
        let newnode: TableSampleClause = null;
        newnode = new TableSampleClause(), newnode.$set(tsc);
        newnode.args = mutator(tsc.args as any as Node, context) as any as List;
        newnode.repeatable = mutator(tsc.repeatable as any as Node, context) as any as Expr;
        return newnode as any as Node;
      }
      break;
    case T_TableFunc:
      {
        const tf: TableFunc = node as any as TableFunc;
        let newnode: TableFunc = null;
        newnode = new TableFunc(), newnode.$set(tf);
        newnode.ns_uris = mutator(tf.ns_uris as any as Node, context) as any as List;
        newnode.docexpr = mutator(tf.docexpr, context);
        newnode.rowexpr = mutator(tf.rowexpr, context);
        newnode.colexprs = mutator(tf.colexprs as any as Node, context) as any as List;
        newnode.coldefexprs = mutator(tf.coldefexprs as any as Node, context) as any as List;
        newnode.colvalexprs = mutator(tf.colvalexprs as any as Node, context) as any as List;
        newnode.passingvalexprs = mutator(tf.passingvalexprs as any as Node, context) as any as List;
        return newnode as any as Node;
      }
      break;
    default:
      throw elog(21, $c, 3758, 'expression_tree_mutator_impl')("unrecognized node type: %d", node.type | 0);
      break;
  }
  // can't get here, but keep compiler happy
  return null;
}

/**
 * query_tree_mutator --- initiate modification of a Query's expressions
 *
 * This routine exists just to reduce the number of places that need to know
 * where all the expression subtrees of a Query are.  Note it can be used
 * for starting a walk at top level of a Query regardless of whether the
 * mutator intends to descend into subqueries.  It is also useful for
 * descending into subqueries within a mutator.
 *
 * Some callers want to suppress mutating of certain items in the Query,
 * typically because they need to process them specially, or don't actually
 * want to recurse into subqueries.  This is supported by the flags argument,
 * which is the bitwise OR of flag values to suppress mutating of
 * indicated items.  (More flag bits may be added as needed.)
 *
 * Normally the top-level Query node itself is copied, but some callers want
 * it to be modified in-place; they must pass QTW_DONT_COPY_QUERY in flags.
 * All modified substructure is safely copied in any case.
 */
export function query_tree_mutator_impl(query: Query, mutator: tree_mutator_callback, context: any, flags: number): Query {
  if ((flags & QTW_DONT_COPY_QUERY) === 0) {
    let newquery: Query = null;
    newquery = new Query(), newquery.$set(query);
    query = newquery;
  }
  query.targetList = mutator(query.targetList as any as Node, context) as any as List;
  query.withCheckOptions = mutator(query.withCheckOptions as any as Node, context) as any as List;
  query.onConflict = mutator(query.onConflict as any as Node, context) as any as OnConflictExpr;
  query.mergeActionList = mutator(query.mergeActionList as any as Node, context) as any as List;
  query.mergeJoinCondition = mutator(query.mergeJoinCondition, context);
  query.returningList = mutator(query.returningList as any as Node, context) as any as List;
  query.jointree = mutator(query.jointree as any as Node, context) as any as FromExpr;
  query.setOperations = mutator(query.setOperations, context);
  query.havingQual = mutator(query.havingQual, context);
  query.limitOffset = mutator(query.limitOffset, context);
  query.limitCount = mutator(query.limitCount, context);
  // Most callers aren't interested in SortGroupClause nodes since those
  // don't contain actual expressions. However they do contain OIDs, which
  // may be of interest to some mutators.
  if (flags & QTW_EXAMINE_SORTGROUP) {
    query.groupClause = mutator(query.groupClause as any as Node, context) as any as List;
    query.windowClause = mutator(query.windowClause as any as Node, context) as any as List;
    query.sortClause = mutator(query.sortClause as any as Node, context) as any as List;
    query.distinctClause = mutator(query.distinctClause as any as Node, context) as any as List;
  } else {
    // But we need to mutate the expressions under WindowClause nodes even
    // if we're not interested in SortGroupClause nodes.
    let resultlist: List = null;
    let temp: ListCell = null;
    resultlist = null;
    for (let temp__state = { l: query.windowClause, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
      const wc: WindowClause = temp.ptr_value;
      let newnode: WindowClause = null;
      newnode = new WindowClause(), newnode.$set(wc);
      newnode.startOffset = mutator(wc.startOffset, context);
      newnode.endOffset = mutator(wc.endOffset, context);
      resultlist = lappend(resultlist, newnode as any as Node);
    }
    query.windowClause = resultlist;
  }
  // groupingSets and rowMarks are not mutated:
  //
  // groupingSets contain only ressortgroup refs (integers) which are
  // meaningless without the groupClause or tlist. Accordingly, any mutator
  // that needs to care about them needs to handle them itself in its Query
  // processing.
  //
  // rowMarks contains only rangetable indexes (and flags etc.) and
  // therefore should be handled at Query level similarly.
  if ((flags & QTW_IGNORE_CTE_SUBQUERIES) === 0) {
    query.cteList = mutator(query.cteList as any as Node, context) as any as List;
  } else {
    // else copy CTE list as-is
    query.cteList = copyObjectImpl(query.cteList);
  }
  query.rtable = range_table_mutator_impl(query.rtable, mutator, context, flags);
  return query;
}

/**
 * range_table_mutator is just the part of query_tree_mutator that processes
 * a query's rangetable.  This is split out since it can be useful on
 * its own.
 */
export function range_table_mutator_impl(rtable: List, mutator: tree_mutator_callback, context: any, flags: number): List {
  let newrt: List = null;
  let rt: ListCell = null;
  for (let rt__state = { l: rtable, i: 0 } as ForEachState; rt__state.l !== null && rt__state.i < rt__state.l.length ? (rt = ListCell.at(rt__state.l.elements, rt__state.i), 1) : (rt = null, 0); rt__state.i++) {
    const rte: RangeTblEntry = rt.ptr_value;
    let newrte: RangeTblEntry = null;
    newrte = new RangeTblEntry(), newrte.$set(rte);
    switch (rte.rtekind) {
      case RTE_RELATION:
        newrte.tablesample = mutator(rte.tablesample as any as Node, context) as any as TableSampleClause;
        // we don't bother to copy eref, aliases, etc; OK?
        break;
      case RTE_SUBQUERY:
        if ((flags & QTW_IGNORE_RT_SUBQUERIES) === 0) {
          newrte.subquery = mutator(rte.subquery as any as Node, context) as any as Query;
        } else {
          // else, copy RT subqueries as-is
          newrte.subquery = copyObjectImpl(rte.subquery);
        }
        break;
      case RTE_JOIN:
        if ((flags & QTW_IGNORE_JOINALIASES) === 0) {
          newrte.joinaliasvars = mutator(rte.joinaliasvars as any as Node, context) as any as List;
        } else {
          // else, copy join aliases as-is
          newrte.joinaliasvars = copyObjectImpl(rte.joinaliasvars);
        }
        break;
      case RTE_FUNCTION:
        newrte.functions = mutator(rte.functions as any as Node, context) as any as List;
        break;
      case RTE_TABLEFUNC:
        newrte.tablefunc = mutator(rte.tablefunc as any as Node, context) as any as TableFunc;
        break;
      case RTE_VALUES:
        newrte.values_lists = mutator(rte.values_lists as any as Node, context) as any as List;
        break;
      case RTE_CTE:
      case RTE_NAMEDTUPLESTORE:
      case RTE_RESULT:
        // nothing to do
        break;
      case RTE_GROUP:
        if ((flags & QTW_IGNORE_GROUPEXPRS) === 0) {
          newrte.groupexprs = mutator(rte.groupexprs as any as Node, context) as any as List;
        } else {
          // else, copy grouping exprs as-is
          newrte.groupexprs = copyObjectImpl(rte.groupexprs);
        }
        break;
    }
    newrte.securityQuals = mutator(rte.securityQuals as any as Node, context) as any as List;
    newrt = lappend(newrt, newrte);
  }
  return newrt;
}

/**
 * query_or_expression_tree_walker --- hybrid form
 *
 * This routine will invoke query_tree_walker if called on a Query node,
 * else will invoke the walker directly.  This is a useful way of starting
 * the recursion when the walker's normal change of state is not appropriate
 * for the outermost Query node.
 */
export function query_or_expression_tree_walker_impl(node: Node, walker: tree_walker_callback, context: any, flags: number): boolean {
  if (node !== null && node.type === T_Query) {
    return query_tree_walker_impl(node as any as Query, walker, context, flags);
  } else {
    return walker(node, context);
  }
}

/**
 * query_or_expression_tree_mutator --- hybrid form
 *
 * This routine will invoke query_tree_mutator if called on a Query node,
 * else will invoke the mutator directly.  This is a useful way of starting
 * the recursion when the mutator's normal change of state is not appropriate
 * for the outermost Query node.
 */
export function query_or_expression_tree_mutator_impl(node: Node, mutator: tree_mutator_callback, context: any, flags: number): Node {
  if (node !== null && node.type === T_Query) {
    return query_tree_mutator_impl(node as any as Query, mutator, context, flags) as any as Node;
  } else {
    return mutator(node, context);
  }
}

/**
 * raw_expression_tree_walker --- walk raw parse trees
 *
 * This has exactly the same API as expression_tree_walker, but instead of
 * walking post-analysis parse trees, it knows how to walk the node types
 * found in raw grammar output.  (There is not currently any need for a
 * combined walker, so we keep them separate in the name of efficiency.)
 * Unlike expression_tree_walker, there is no special rule about query
 * boundaries: we descend to everything that's possibly interesting.
 *
 * Currently, the node type coverage here extends only to DML statements
 * (SELECT/INSERT/UPDATE/DELETE/MERGE) and nodes that can appear in them,
 * because this is used mainly during analysis of CTEs, and only DML
 * statements can appear in CTEs.
 */
export function raw_expression_tree_walker_impl(node: Node, walker: tree_walker_callback, context: any): boolean {
  let temp: ListCell = null;
  // The walker has already visited the current node, and so we need only
  // recurse into any sub-nodes it has.
  if (node === null) {
    return false;
  }
  // Guard against stack overflow due to overly complex expressions
  check_stack_depth();
  switch (node.type) {
    case T_JsonFormat:
    case T_SetToDefault:
    case T_CurrentOfExpr:
    case T_SQLValueFunction:
    case T_Integer:
    case T_Float:
    case T_Boolean:
    case T_String:
    case T_BitString:
    case T_ParamRef:
    case T_A_Const:
    case T_A_Star:
    case T_MergeSupportFunc:
    case T_ReturningOption:
      // primitive node types with no subnodes
      break;
    case T_Alias:
      // we assume the colnames list isn't interesting
      break;
    case T_RangeVar:
      return walker((node as any as RangeVar).alias as any as Node, context);
    case T_GroupingFunc:
      return walker((node as any as GroupingFunc).args as any as Node, context);
    case T_SubLink:
      {
        const sublink: SubLink = node as any as SubLink;
        if (walker(sublink.testexpr, context)) {
          return true;
        }
        // we assume the operName is not interesting
        if (walker(sublink.subselect, context)) {
          return true;
        }
      }
      break;
    case T_CaseExpr:
      {
        const caseexpr: CaseExpr = node as any as CaseExpr;
        if (walker(caseexpr.arg as any as Node, context)) {
          return true;
        }
        // we assume walker doesn't care about CaseWhens, either
        for (let temp__state = { l: caseexpr.args, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
          const when: CaseWhen = temp.ptr_value;
          if (walker(when.expr as any as Node, context)) {
            return true;
          }
          if (walker(when.result as any as Node, context)) {
            return true;
          }
        }
        if (walker(caseexpr.defresult as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_RowExpr:
      // Assume colnames isn't interesting
      return walker((node as any as RowExpr).args as any as Node, context);
    case T_CoalesceExpr:
      return walker((node as any as CoalesceExpr).args as any as Node, context);
    case T_MinMaxExpr:
      return walker((node as any as MinMaxExpr).args as any as Node, context);
    case T_XmlExpr:
      {
        const xexpr: XmlExpr = node as any as XmlExpr;
        if (walker(xexpr.named_args as any as Node, context)) {
          return true;
        }
        // we assume walker doesn't care about arg_names
        if (walker(xexpr.args as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonReturning:
      return walker((node as any as JsonReturning).format as any as Node, context);
    case T_JsonValueExpr:
      {
        const jve: JsonValueExpr = node as any as JsonValueExpr;
        if (walker(jve.raw_expr as any as Node, context)) {
          return true;
        }
        if (walker(jve.formatted_expr as any as Node, context)) {
          return true;
        }
        if (walker(jve.format as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonParseExpr:
      {
        const jpe: JsonParseExpr = node as any as JsonParseExpr;
        if (walker(jpe.expr as any as Node, context)) {
          return true;
        }
        if (walker(jpe.output as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonScalarExpr:
      {
        const jse: JsonScalarExpr = node as any as JsonScalarExpr;
        if (walker(jse.expr as any as Node, context)) {
          return true;
        }
        if (walker(jse.output as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonSerializeExpr:
      {
        const jse: JsonSerializeExpr = node as any as JsonSerializeExpr;
        if (walker(jse.expr as any as Node, context)) {
          return true;
        }
        if (walker(jse.output as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonConstructorExpr:
      {
        const ctor: JsonConstructorExpr = node as any as JsonConstructorExpr;
        if (walker(ctor.args as any as Node, context)) {
          return true;
        }
        if (walker(ctor.func as any as Node, context)) {
          return true;
        }
        if (walker(ctor.coercion as any as Node, context)) {
          return true;
        }
        if (walker(ctor.returning as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonIsPredicate:
      return walker((node as any as JsonIsPredicate).expr, context);
    case T_JsonArgument:
      return walker((node as any as JsonArgument).val as any as Node, context);
    case T_JsonFuncExpr:
      {
        const jfe: JsonFuncExpr = node as any as JsonFuncExpr;
        if (walker(jfe.context_item as any as Node, context)) {
          return true;
        }
        if (walker(jfe.pathspec, context)) {
          return true;
        }
        if (walker(jfe.passing as any as Node, context)) {
          return true;
        }
        if (walker(jfe.output as any as Node, context)) {
          return true;
        }
        if (walker(jfe.on_empty as any as Node, context)) {
          return true;
        }
        if (walker(jfe.on_error as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonBehavior:
      {
        const jb: JsonBehavior = node as any as JsonBehavior;
        if (walker(jb.expr, context)) {
          return true;
        }
      }
      break;
    case T_JsonTable:
      {
        const jt: JsonTable = node as any as JsonTable;
        if (walker(jt.context_item as any as Node, context)) {
          return true;
        }
        if (walker(jt.pathspec as any as Node, context)) {
          return true;
        }
        if (walker(jt.passing as any as Node, context)) {
          return true;
        }
        if (walker(jt.columns as any as Node, context)) {
          return true;
        }
        if (walker(jt.on_error as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonTableColumn:
      {
        const jtc: JsonTableColumn = node as any as JsonTableColumn;
        if (walker(jtc.typeName as any as Node, context)) {
          return true;
        }
        if (walker(jtc.on_empty as any as Node, context)) {
          return true;
        }
        if (walker(jtc.on_error as any as Node, context)) {
          return true;
        }
        if (walker(jtc.columns as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonTablePathSpec:
      return walker((node as any as JsonTablePathSpec).string, context);
    case T_NullTest:
      return walker((node as any as NullTest).arg as any as Node, context);
    case T_BooleanTest:
      return walker((node as any as BooleanTest).arg as any as Node, context);
    case T_JoinExpr:
      {
        const join: JoinExpr = node as any as JoinExpr;
        if (walker(join.larg, context)) {
          return true;
        }
        if (walker(join.rarg, context)) {
          return true;
        }
        if (walker(join.quals, context)) {
          return true;
        }
        if (walker(join.alias as any as Node, context)) {
          return true;
        }
        // using list is deemed uninteresting
      }
      break;
    case T_IntoClause:
      {
        const into: IntoClause = node as any as IntoClause;
        if (walker(into.rel as any as Node, context)) {
          return true;
        }
        // colNames, options are deemed uninteresting
        // viewQuery should be null in raw parsetree, but check it
        if (walker(into.viewQuery as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_List:
      for (let temp__state = { l: node as any as List, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
        if (walker(temp.ptr_value, context)) {
          return true;
        }
      }
      break;
    case T_InsertStmt:
      {
        const stmt: InsertStmt = node as any as InsertStmt;
        if (walker(stmt.relation as any as Node, context)) {
          return true;
        }
        if (walker(stmt.cols as any as Node, context)) {
          return true;
        }
        if (walker(stmt.selectStmt, context)) {
          return true;
        }
        if (walker(stmt.onConflictClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.returningClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.withClause as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_DeleteStmt:
      {
        const stmt: DeleteStmt = node as any as DeleteStmt;
        if (walker(stmt.relation as any as Node, context)) {
          return true;
        }
        if (walker(stmt.usingClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.whereClause, context)) {
          return true;
        }
        if (walker(stmt.returningClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.withClause as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_UpdateStmt:
      {
        const stmt: UpdateStmt = node as any as UpdateStmt;
        if (walker(stmt.relation as any as Node, context)) {
          return true;
        }
        if (walker(stmt.targetList as any as Node, context)) {
          return true;
        }
        if (walker(stmt.whereClause, context)) {
          return true;
        }
        if (walker(stmt.fromClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.returningClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.withClause as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_MergeStmt:
      {
        const stmt: MergeStmt = node as any as MergeStmt;
        if (walker(stmt.relation as any as Node, context)) {
          return true;
        }
        if (walker(stmt.sourceRelation, context)) {
          return true;
        }
        if (walker(stmt.joinCondition, context)) {
          return true;
        }
        if (walker(stmt.mergeWhenClauses as any as Node, context)) {
          return true;
        }
        if (walker(stmt.returningClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.withClause as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_MergeWhenClause:
      {
        const mergeWhenClause: MergeWhenClause = node as any as MergeWhenClause;
        if (walker(mergeWhenClause.condition, context)) {
          return true;
        }
        if (walker(mergeWhenClause.targetList as any as Node, context)) {
          return true;
        }
        if (walker(mergeWhenClause.values as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_ReturningClause:
      {
        const returning: ReturningClause = node as any as ReturningClause;
        if (walker(returning.options as any as Node, context)) {
          return true;
        }
        if (walker(returning.exprs as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_SelectStmt:
      {
        const stmt: SelectStmt = node as any as SelectStmt;
        if (walker(stmt.distinctClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.intoClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.targetList as any as Node, context)) {
          return true;
        }
        if (walker(stmt.fromClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.whereClause, context)) {
          return true;
        }
        if (walker(stmt.groupClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.havingClause, context)) {
          return true;
        }
        if (walker(stmt.windowClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.valuesLists as any as Node, context)) {
          return true;
        }
        if (walker(stmt.sortClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.limitOffset, context)) {
          return true;
        }
        if (walker(stmt.limitCount, context)) {
          return true;
        }
        if (walker(stmt.lockingClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.withClause as any as Node, context)) {
          return true;
        }
        if (walker(stmt.larg as any as Node, context)) {
          return true;
        }
        if (walker(stmt.rarg as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_PLAssignStmt:
      {
        const stmt: PLAssignStmt = node as any as PLAssignStmt;
        if (walker(stmt.indirection as any as Node, context)) {
          return true;
        }
        if (walker(stmt.val as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_A_Expr:
      {
        const expr: A_Expr = node as any as A_Expr;
        if (walker(expr.lexpr, context)) {
          return true;
        }
        if (walker(expr.rexpr, context)) {
          return true;
        }
        // operator name is deemed uninteresting
      }
      break;
    case T_BoolExpr:
      {
        const expr: BoolExpr = node as any as BoolExpr;
        if (walker(expr.args as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_ColumnRef:
      // we assume the fields contain nothing interesting
      break;
    case T_FuncCall:
      {
        const fcall: FuncCall = node as any as FuncCall;
        if (walker(fcall.args as any as Node, context)) {
          return true;
        }
        if (walker(fcall.agg_order as any as Node, context)) {
          return true;
        }
        if (walker(fcall.agg_filter, context)) {
          return true;
        }
        if (walker(fcall.over as any as Node, context)) {
          return true;
        }
        // function name is deemed uninteresting
      }
      break;
    case T_NamedArgExpr:
      return walker((node as any as NamedArgExpr).arg as any as Node, context);
    case T_A_Indices:
      {
        const indices: A_Indices = node as any as A_Indices;
        if (walker(indices.lidx, context)) {
          return true;
        }
        if (walker(indices.uidx, context)) {
          return true;
        }
      }
      break;
    case T_A_Indirection:
      {
        const indir: A_Indirection = node as any as A_Indirection;
        if (walker(indir.arg, context)) {
          return true;
        }
        if (walker(indir.indirection as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_A_ArrayExpr:
      return walker((node as any as A_ArrayExpr).elements as any as Node, context);
    case T_ResTarget:
      {
        const rt: ResTarget = node as any as ResTarget;
        if (walker(rt.indirection as any as Node, context)) {
          return true;
        }
        if (walker(rt.val, context)) {
          return true;
        }
      }
      break;
    case T_MultiAssignRef:
      return walker((node as any as MultiAssignRef).source, context);
    case T_TypeCast:
      {
        const tc: TypeCast = node as any as TypeCast;
        if (walker(tc.arg, context)) {
          return true;
        }
        if (walker(tc.typeName as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_CollateClause:
      return walker((node as any as CollateClause).arg, context);
    case T_SortBy:
      return walker((node as any as SortBy).node, context);
    case T_WindowDef:
      {
        const wd: WindowDef = node as any as WindowDef;
        if (walker(wd.partitionClause as any as Node, context)) {
          return true;
        }
        if (walker(wd.orderClause as any as Node, context)) {
          return true;
        }
        if (walker(wd.startOffset, context)) {
          return true;
        }
        if (walker(wd.endOffset, context)) {
          return true;
        }
      }
      break;
    case T_RangeSubselect:
      {
        const rs: RangeSubselect = node as any as RangeSubselect;
        if (walker(rs.subquery, context)) {
          return true;
        }
        if (walker(rs.alias as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_RangeFunction:
      {
        const rf: RangeFunction = node as any as RangeFunction;
        if (walker(rf.functions as any as Node, context)) {
          return true;
        }
        if (walker(rf.alias as any as Node, context)) {
          return true;
        }
        if (walker(rf.coldeflist as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_RangeTableSample:
      {
        const rts: RangeTableSample = node as any as RangeTableSample;
        if (walker(rts.relation, context)) {
          return true;
        }
        // method name is deemed uninteresting
        if (walker(rts.args as any as Node, context)) {
          return true;
        }
        if (walker(rts.repeatable, context)) {
          return true;
        }
      }
      break;
    case T_RangeTableFunc:
      {
        const rtf: RangeTableFunc = node as any as RangeTableFunc;
        if (walker(rtf.docexpr, context)) {
          return true;
        }
        if (walker(rtf.rowexpr, context)) {
          return true;
        }
        if (walker(rtf.namespaces as any as Node, context)) {
          return true;
        }
        if (walker(rtf.columns as any as Node, context)) {
          return true;
        }
        if (walker(rtf.alias as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_RangeTableFuncCol:
      {
        const rtfc: RangeTableFuncCol = node as any as RangeTableFuncCol;
        if (walker(rtfc.colexpr, context)) {
          return true;
        }
        if (walker(rtfc.coldefexpr, context)) {
          return true;
        }
      }
      break;
    case T_TypeName:
      {
        const tn: TypeName = node as any as TypeName;
        if (walker(tn.typmods as any as Node, context)) {
          return true;
        }
        if (walker(tn.arrayBounds as any as Node, context)) {
          return true;
        }
        // type name itself is deemed uninteresting
      }
      break;
    case T_ColumnDef:
      {
        const coldef: ColumnDef = node as any as ColumnDef;
        if (walker(coldef.typeName as any as Node, context)) {
          return true;
        }
        if (walker(coldef.raw_default, context)) {
          return true;
        }
        if (walker(coldef.collClause as any as Node, context)) {
          return true;
        }
        // for now, constraints are ignored
      }
      break;
    case T_IndexElem:
      {
        const indelem: IndexElem = node as any as IndexElem;
        if (walker(indelem.expr, context)) {
          return true;
        }
        // collation and opclass names are deemed uninteresting
      }
      break;
    case T_GroupingSet:
      return walker((node as any as GroupingSet).content as any as Node, context);
    case T_LockingClause:
      return walker((node as any as LockingClause).lockedRels as any as Node, context);
    case T_XmlSerialize:
      {
        const xs: XmlSerialize = node as any as XmlSerialize;
        if (walker(xs.expr, context)) {
          return true;
        }
        if (walker(xs.typeName as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_WithClause:
      return walker((node as any as WithClause).ctes as any as Node, context);
    case T_InferClause:
      {
        const stmt: InferClause = node as any as InferClause;
        if (walker(stmt.indexElems as any as Node, context)) {
          return true;
        }
        if (walker(stmt.whereClause, context)) {
          return true;
        }
      }
      break;
    case T_OnConflictClause:
      {
        const stmt: OnConflictClause = node as any as OnConflictClause;
        if (walker(stmt.infer as any as Node, context)) {
          return true;
        }
        if (walker(stmt.targetList as any as Node, context)) {
          return true;
        }
        if (walker(stmt.whereClause, context)) {
          return true;
        }
      }
      break;
    case T_CommonTableExpr:
      // search_clause and cycle_clause are not interesting here
      return walker((node as any as CommonTableExpr).ctequery, context);
    case T_JsonOutput:
      {
        const out: JsonOutput = node as any as JsonOutput;
        if (walker(out.typeName as any as Node, context)) {
          return true;
        }
        if (walker(out.returning as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonKeyValue:
      {
        const jkv: JsonKeyValue = node as any as JsonKeyValue;
        if (walker(jkv.key as any as Node, context)) {
          return true;
        }
        if (walker(jkv.value as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonObjectConstructor:
      {
        const joc: JsonObjectConstructor = node as any as JsonObjectConstructor;
        if (walker(joc.output as any as Node, context)) {
          return true;
        }
        if (walker(joc.exprs as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonArrayConstructor:
      {
        const jac: JsonArrayConstructor = node as any as JsonArrayConstructor;
        if (walker(jac.output as any as Node, context)) {
          return true;
        }
        if (walker(jac.exprs as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonAggConstructor:
      {
        const ctor: JsonAggConstructor = node as any as JsonAggConstructor;
        if (walker(ctor.output as any as Node, context)) {
          return true;
        }
        if (walker(ctor.agg_order as any as Node, context)) {
          return true;
        }
        if (walker(ctor.agg_filter, context)) {
          return true;
        }
        if (walker(ctor.over as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonObjectAgg:
      {
        const joa: JsonObjectAgg = node as any as JsonObjectAgg;
        if (walker(joa.constructor_ as any as Node, context)) {
          return true;
        }
        if (walker(joa.arg as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonArrayAgg:
      {
        const jaa: JsonArrayAgg = node as any as JsonArrayAgg;
        if (walker(jaa.constructor_ as any as Node, context)) {
          return true;
        }
        if (walker(jaa.arg as any as Node, context)) {
          return true;
        }
      }
      break;
    case T_JsonArrayQueryConstructor:
      {
        const jaqc: JsonArrayQueryConstructor = node as any as JsonArrayQueryConstructor;
        if (walker(jaqc.output as any as Node, context)) {
          return true;
        }
        if (walker(jaqc.query, context)) {
          return true;
        }
      }
      break;
    default:
      throw elog(21, $c, 4719, 'raw_expression_tree_walker_impl')("unrecognized node type: %d", node.type | 0);
      break;
  }
  return false;
}

/**
 * planstate_tree_walker --- walk plan state trees
 *
 * The walker has already visited the current node, and so we need only
 * recurse into any sub-nodes it has.
 */
export function planstate_tree_walker_impl(planstate: PlanState, walker: planstate_tree_walker_callback, context: any): boolean {
  const plan: Plan = planstate.plan;
  let lc: ListCell = null;
  // We don't need implicit coercions to Node here
  // Guard against stack overflow due to overly complex plan trees
  check_stack_depth();
  // initPlan-s
  if (planstate_walk_subplans(planstate.initPlan, walker, context)) {
    return true;
  }
  // lefttree
  if (planstate.lefttree) {
    if (walker(planstate.lefttree, context)) {
      return true;
    }
  }
  // righttree
  if (planstate.righttree) {
    if (walker(planstate.righttree, context)) {
      return true;
    }
  }
  // special child plans
  switch ((plan as any as Node).type) {
    case T_Append:
      if (planstate_walk_members((planstate as any as AppendState).appendplans, (planstate as any as AppendState).as_nplans, walker, context)) {
        return true;
      }
      break;
    case T_MergeAppend:
      if (planstate_walk_members((planstate as any as MergeAppendState).mergeplans, (planstate as any as MergeAppendState).ms_nplans, walker, context)) {
        return true;
      }
      break;
    case T_BitmapAnd:
      if (planstate_walk_members((planstate as any as BitmapAndState).bitmapplans, (planstate as any as BitmapAndState).nplans, walker, context)) {
        return true;
      }
      break;
    case T_BitmapOr:
      if (planstate_walk_members((planstate as any as BitmapOrState).bitmapplans, (planstate as any as BitmapOrState).nplans, walker, context)) {
        return true;
      }
      break;
    case T_SubqueryScan:
      if (walker((planstate as any as SubqueryScanState).subplan, context)) {
        return true;
      }
      break;
    case T_CustomScan:
      for (let lc__state = { l: (planstate as any as CustomScanState).custom_ps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        if (walker(lc.ptr_value, context)) {
          return true;
        }
      }
      break;
    default:
      break;
  }
  // subPlan-s
  if (planstate_walk_subplans(planstate.subPlan, walker, context)) {
    return true;
  }
  return false;
}

/** Walk a list of SubPlans (or initPlans, which also use SubPlan nodes). */
export function planstate_walk_subplans(plans: List, walker: planstate_tree_walker_callback, context: any): boolean {
  let lc: ListCell = null;
  for (let lc__state = { l: plans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const sps: SubPlanState = lc.ptr_value;
    if (walker(sps.planstate, context)) {
      return true;
    }
  }
  return false;
}

/**
 * Walk the constituent plans of a ModifyTable, Append, MergeAppend,
 * BitmapAnd, or BitmapOr node.
 */
export function planstate_walk_members(planstates: Arr<PlanState>, nplans: number, walker: planstate_tree_walker_callback, context: any): boolean {
  for (let j: number = 0; j < nplans; j++) {
    if (walker(planstates[j], context)) {
      return true;
    }
  }
  return false;
}
