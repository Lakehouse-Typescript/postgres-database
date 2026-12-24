// parse_func.c
//   handle function calls in parser
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_func.c
import { FuncnameGetCandidates, NameListToString } from '../catalog/namespace.ts';
import { bms_add_member, bms_free, bms_is_member } from '../nodes/bitmapset.ts';
import { lappend, list_copy_tail, list_delete_first_n, list_delete_nth_cell, list_make2_impl, list_truncate } from '../nodes/list.ts';
import { makeTypeNameFromNameList } from '../nodes/makefuncs.ts';
import { exprLocation, exprType } from '../nodes/nodeFuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { transformAggregateCall, transformWindowFuncCall } from './parse_agg.ts';
import { transformWhereClause } from './parse_clause.ts';
import { IsPreferredType, TypeCategory, can_coerce_type, coerce_type, enforce_generic_type_consistency, find_coercion_pathway, select_common_type, select_common_typmod } from './parse_coerce.ts';
import { ParseExprKindName } from './parse_expr.ts';
import { cancel_parser_errposition_callback, parser_errposition, setup_parser_errposition_callback } from './parse_node.ts';
import { GetNSItemByVar, scanNSItemForColumn } from './parse_relation.ts';
import { expandRecordVariable } from './parse_target.ts';
import { LookupTypeNameExtended, LookupTypeNameOid, typeOrDomainTypeRelid, typeTypeId, typeTypeRelid } from './parse_type.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { getBaseType, get_array_type, get_base_element_type, get_func_prokind, get_type_category_preferred } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errhint_plural, errmsg, errmsg_internal, errmsg_plural } from '../utils/error/elog.ts';
import { get_expr_result_tupdesc } from '../utils/fmgr/funcapi.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { FGC_ARGCOUNT_MATCH, FGC_ARGNAMES_ALL, FGC_ARGNAMES_MATCH, FGC_ARGNAMES_NONDUP, FGC_ARGNAMES_VALID, FGC_NAME_EXISTS, FGC_NAME_VISIBLE, FGC_SCHEMA_GIVEN, FGC_VARIADIC_FAIL } from '../../include/catalog/namespace.ts';
import { FormData_pg_aggregate } from '../../include/catalog/pg_aggregate.ts';
import { AGGKIND_HYPOTHETICAL } from '../../include/catalog/pg_aggregate_d.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_proargdefaults, PROKIND_AGGREGATE, PROKIND_FUNCTION, PROKIND_PROCEDURE, PROKIND_WINDOW } from '../../include/catalog/pg_proc_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { ANYOID, INTERNALOID, RECORDOID, TYPCATEGORY_INVALID, TYPCATEGORY_STRING, UNKNOWNOID, VOIDOID } from '../../include/catalog/pg_type_d.ts';
import { AGGFNOID, PROCOID } from '../../include/catalog/syscache_ids.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { AGGSPLIT_SIMPLE, T_Aggref, T_ArrayExpr, T_Const, T_FieldSelect, T_FuncExpr, T_List, T_NamedArgExpr, T_Param, T_Var, T_WindowFunc } from '../../include/nodes/nodes.ts';
import { FUNC_PARAM_DEFAULT, OBJECT_AGGREGATE, OBJECT_FUNCTION, OBJECT_PROCEDURE, OBJECT_ROUTINE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_last_cell, list_length, list_make_ptr_cell, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { Aggref, ArrayExpr, COERCE_EXPLICIT_CALL, COERCE_IMPLICIT_CAST, COERCION_EXPLICIT, COERCION_IMPLICIT, FieldSelect, FuncExpr, NO_NULLTREATMENT, WindowFunc } from '../../include/nodes/primnodes.ts';
import { COERCION_PATH_COERCEVIAIO, COERCION_PATH_RELABELTYPE } from '../../include/parser/parse_coerce.ts';
import { FUNCDETAIL_AGGREGATE, FUNCDETAIL_COERCION, FUNCDETAIL_MULTIPLE, FUNCDETAIL_NORMAL, FUNCDETAIL_NOTFOUND, FUNCDETAIL_PROCEDURE, FUNCDETAIL_WINDOWFUNC } from '../../include/parser/parse_func.ts';
import { EXPR_KIND_ALTER_COL_TRANSFORM, EXPR_KIND_CALL_ARGUMENT, EXPR_KIND_CHECK_CONSTRAINT, EXPR_KIND_COLUMN_DEFAULT, EXPR_KIND_COPY_WHERE, EXPR_KIND_CYCLE_MARK, EXPR_KIND_DISTINCT_ON, EXPR_KIND_DOMAIN_CHECK, EXPR_KIND_EXECUTE_PARAMETER, EXPR_KIND_FILTER, EXPR_KIND_FROM_FUNCTION, EXPR_KIND_FROM_SUBSELECT, EXPR_KIND_FUNCTION_DEFAULT, EXPR_KIND_GENERATED_COLUMN, EXPR_KIND_GROUP_BY, EXPR_KIND_HAVING, EXPR_KIND_INDEX_EXPRESSION, EXPR_KIND_INDEX_PREDICATE, EXPR_KIND_INSERT_TARGET, EXPR_KIND_JOIN_ON, EXPR_KIND_JOIN_USING, EXPR_KIND_LIMIT, EXPR_KIND_MERGE_RETURNING, EXPR_KIND_MERGE_WHEN, EXPR_KIND_NONE, EXPR_KIND_OFFSET, EXPR_KIND_ORDER_BY, EXPR_KIND_OTHER, EXPR_KIND_PARTITION_BOUND, EXPR_KIND_PARTITION_EXPRESSION, EXPR_KIND_POLICY, EXPR_KIND_RETURNING, EXPR_KIND_SELECT_TARGET, EXPR_KIND_STATS_EXPRESSION, EXPR_KIND_TRIGGER_WHEN, EXPR_KIND_UPDATE_SOURCE, EXPR_KIND_UPDATE_TARGET, EXPR_KIND_VALUES, EXPR_KIND_VALUES_SINGLE, EXPR_KIND_WHERE, EXPR_KIND_WINDOW_FRAME_GROUPS, EXPR_KIND_WINDOW_FRAME_RANGE, EXPR_KIND_WINDOW_FRAME_ROWS, EXPR_KIND_WINDOW_ORDER, EXPR_KIND_WINDOW_PARTITION, ParseCallbackState } from '../../include/parser/parse_node.ts';
import { FUNC_MAX_ARGS } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { $, Arr, Datum, Ptr, byteBox, compareAs, makeNode, newArray, newBytes, numbers, padArray, subArr, toInt16 } from '../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { _FuncCandidateList } from '../../include/catalog/namespace.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { FuncCall, FunctionParameter, ObjectType, ObjectWithArgs, TypeName, WindowDef } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { CoercionForm, Expr, NamedArgExpr, Var } from '../../include/nodes/primnodes.ts';
import type { CoercionPathType, TYPCATEGORY } from '../../include/parser/parse_coerce.ts';
import type { FuncDetailCode } from '../../include/parser/parse_func.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** Possible error codes from LookupFuncNameInternal */

export const FUNCLOOKUP_NOSUCHFUNC: number = 0;
export const FUNCLOOKUP_AMBIGUOUS: number = 1;

export type FuncLookupError = number;

/** For error reports. */
const $c = 'parse_func.c';

// Possible error codes from LookupFuncNameInternal

/**
 * Parse a function call
 *
 * For historical reasons, Postgres tries to treat the notations tab.col
 * and col(tab) as equivalent: if a single-argument function call has an
 * argument of complex type and the (unqualified) function name matches
 * any attribute of the type, we can interpret it as a column projection.
 * Conversely a function of a single complex-type argument can be written
 * like a column reference, allowing functions to act like computed columns.
 *
 * If both interpretations are possible, we prefer the one matching the
 * syntactic form, but otherwise the form does not matter.
 *
 * Hence, both cases come through here.  If fn is null, we're dealing with
 * column syntax not function syntax.  In the function-syntax case,
 * the FuncCall struct is needed to carry various decoration that applies
 * to aggregate and window functions.
 *
 * Also, when fn is null, we return NULL on failure rather than
 * reporting a no-such-function error.
 *
 * The argument expressions (in fargs) must have been transformed
 * already.  However, nothing in *fn has been transformed.
 *
 * last_srf should be a copy of pstate->p_last_srf from just before we
 * started transforming fargs.  If the caller knows that fargs couldn't
 * contain any SRF calls, last_srf can just be pstate->p_last_srf.
 *
 * proc_call is true if we are considering a CALL statement, so that the
 * name must resolve to a procedure name, not anything else.  This flag
 * also specifies that the argument list includes any OUT-mode arguments.
 */
export function ParseFuncOrColumn(pstate: ParseState, funcname: List, fargs: List, last_srf: Node, fn: FuncCall, proc_call: boolean, location: number): Node {
  const is_column: boolean = fn === null;
  const agg_order: List = fn ? fn.agg_order : null;
  let agg_filter: Expr = null;
  const over: WindowDef = fn ? fn.over : null;
  const agg_within_group: boolean = fn ? fn.agg_within_group : false;
  const agg_star: boolean = fn ? fn.agg_star : false;
  const agg_distinct: boolean = fn ? fn.agg_distinct : false;
  let func_variadic: boolean = fn ? fn.func_variadic : false;
  const ignore_nulls: number = fn ? fn.ignore_nulls : NO_NULLTREATMENT;
  const funcformat: CoercionForm = fn ? fn.funcformat : COERCE_EXPLICIT_CALL;
  let could_be_projection: boolean = false;
  const rettype = [0];
  const funcid = [0];
  let l: ListCell = null;
  let first_arg: Node = null;
  let nargs: number = 0;
  let nargsplusdefs: number = 0;
  const declared_arg_types = [null] as Arr<Arr<Oid>>;
  let argnames: List = null;
  const argdefaults = [null] as Arr<List>;
  let retval: Node = null;
  const retset = [false];
  const nvargs = [0];
  const vatype = [0];
  let fdresult: FuncDetailCode = 0;
  const fgc_flags = [0];
  let aggkind: number = 0;
  // If there's an aggregate filter, transform it using transformWhereClause
  if (fn !== null && fn.agg_filter !== null) {
    agg_filter = transformWhereClause(pstate, fn.agg_filter, EXPR_KIND_FILTER, $("FILTER")) as any as Expr;
  }
  // Most of the rest of the parser just assumes that functions do not have
  // more than FUNC_MAX_ARGS parameters.  We have to test here to protect
  // against array overruns, etc.  Of course, this may not be a function,
  // but the test doesn't hurt.
  if (list_length(fargs) > FUNC_MAX_ARGS) {
    throw ereport(21, $c, 140, 'ParseFuncOrColumn')(errcode(50856197), errmsg_plural($("cannot pass more than %d argument to a function"), $("cannot pass more than %d arguments to a function"), 100, 100), parser_errposition(pstate, location));
  }
  // Extract arg type info in preparation for function lookup.
  //
  // If any arguments are Param markers of type VOID, we discard them from
  // the parameter list. This is a hack to allow the JDBC driver to not have
  // to distinguish "input" and "output" parameter symbols while parsing
  // function-call constructs.  Don't do this if dealing with column syntax,
  // nor if we had WITHIN GROUP (because in that case it's critical to keep
  // the argument count unchanged).
  nargs = 0;
  const actual_arg_types = numbers(Uint32Array, 100);
  for (let l__state = { l: fargs, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const arg: Node = l.ptr_value;
    const argtype: Oid = exprType(arg);
    if (argtype === VOIDOID && arg.type === T_Param && !is_column && !agg_within_group) {
      fargs = l__state.l = list_delete_nth_cell(fargs, l__state.i--);
      continue;
    }
    actual_arg_types[nargs++] = argtype;
  }
  // Check for named arguments; if there are any, build a list of names.
  //
  // We allow mixed notation (some named and some not), but only with all
  // the named parameters after all the unnamed ones.  So the name list
  // corresponds to the last N actual parameters and we don't need any extra
  // bookkeeping to match things up.
  argnames = null;
  for (let l__state = { l: fargs, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const arg: Node = l.ptr_value;
    if (arg.type === T_NamedArgExpr) {
      const na: NamedArgExpr = arg as any as NamedArgExpr;
      let lc: ListCell = null;
      // Reject duplicate arg names
      for (let lc__state = { l: argnames, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        if (strcmp(na.name, lc.ptr_value) === 0) {
          throw ereport(21, $c, 196, 'ParseFuncOrColumn')(errcode(16801924), errmsg("argument name \"%s\" used more than once", na.name), parser_errposition(pstate, na.location));
        }
      }
      argnames = lappend(argnames, na.name);
    } else {
      if (argnames !== null) {
        throw ereport(21, $c, 207, 'ParseFuncOrColumn')(errcode(16801924), errmsg("positional argument cannot follow named argument"), parser_errposition(pstate, exprLocation(arg)));
      }
    }
  }
  if (fargs) {
    first_arg = list_nth_cell(fargs, 0).ptr_value;
  }
  // Decide whether it's legitimate to consider the construct to be a column
  // projection.  For that, there has to be a single argument of complex
  // type, the function name must not be qualified, and there cannot be any
  // syntactic decoration that'd require it to be a function (such as
  // aggregate or variadic decoration, or named arguments).
  could_be_projection = nargs === 1 && !proc_call && agg_order === null && agg_filter === null && !agg_star && !agg_distinct && over === null && !func_variadic && argnames === null && list_length(funcname) === 1 && (actual_arg_types[0] === RECORDOID || typeOrDomainTypeRelid(actual_arg_types[0]) !== 0);
  // If it's column syntax, check for column projection case first.
  if (could_be_projection && is_column) {
    retval = ParseComplexProjection(pstate, list_nth_cell(funcname, 0).ptr_value.sval, first_arg, location);
    if (retval) {
      return retval;
    }
    // If ParseComplexProjection doesn't recognize it as a projection,
    // just press on.
  }
  const pcbstate = new ParseCallbackState();
  // func_get_detail looks up the function in the catalogs, does
  // disambiguation for polymorphic functions, handles inheritance, and
  // returns the funcid and type and set or singleton status of the
  // function's return value.  It also returns the true argument types to
  // the function.
  //
  // Note: for a named-notation or variadic function call, the reported
  // "true" types aren't really what is in pg_proc: the types are reordered
  // to match the given argument order of named arguments, and a variadic
  // argument is replaced by a suitable number of copies of its element
  // type.  We'll fix up the variadic case below.  We may also have to deal
  // with default arguments.
  setup_parser_errposition_callback(pcbstate, pstate, location);
  fdresult = func_get_detail(funcname, fargs, argnames, nargs, actual_arg_types, !func_variadic, true, proc_call, fgc_flags, funcid, rettype, retset, nvargs, vatype, declared_arg_types, argdefaults);
  cancel_parser_errposition_callback(pcbstate);
  // Check for various wrong-kind-of-routine cases.
  // If this is a CALL, reject things that aren't procedures
  if (proc_call && (fdresult === FUNCDETAIL_NORMAL || fdresult === FUNCDETAIL_AGGREGATE || fdresult === FUNCDETAIL_WINDOWFUNC || fdresult === FUNCDETAIL_COERCION)) {
    throw ereport(21, $c, 290, 'ParseFuncOrColumn')(errcode(151027844), errmsg("%s is not a procedure", func_signature_string(funcname, nargs, argnames, actual_arg_types)), errhint("To call a function, use SELECT."), parser_errposition(pstate, location));
  }
  // Conversely, if not a CALL, reject procedures
  if (fdresult === FUNCDETAIL_PROCEDURE && !proc_call) {
    throw ereport(21, $c, 300, 'ParseFuncOrColumn')(errcode(151027844), errmsg("%s is a procedure", func_signature_string(funcname, nargs, argnames, actual_arg_types)), errhint("To call a procedure, use CALL."), parser_errposition(pstate, location));
  }
  if (fdresult === FUNCDETAIL_NORMAL || fdresult === FUNCDETAIL_PROCEDURE || fdresult === FUNCDETAIL_COERCION) {
    // In these cases, complain if there was anything indicating it must
    // be an aggregate or window function.
    if (agg_star) {
      throw ereport(21, $c, 318, 'ParseFuncOrColumn')(errcode(151027844), errmsg("%s(*) specified, but %s is not an aggregate function", NameListToString(funcname), NameListToString(funcname)), parser_errposition(pstate, location));
    }
    if (agg_distinct) {
      throw ereport(21, $c, 325, 'ParseFuncOrColumn')(errcode(151027844), errmsg("DISTINCT specified, but %s is not an aggregate function", NameListToString(funcname)), parser_errposition(pstate, location));
    }
    if (agg_within_group) {
      throw ereport(21, $c, 331, 'ParseFuncOrColumn')(errcode(151027844), errmsg("WITHIN GROUP specified, but %s is not an aggregate function", NameListToString(funcname)), parser_errposition(pstate, location));
    }
    if (agg_order !== null) {
      throw ereport(21, $c, 337, 'ParseFuncOrColumn')(errcode(151027844), errmsg("ORDER BY specified, but %s is not an aggregate function", NameListToString(funcname)), parser_errposition(pstate, location));
    }
    if (agg_filter) {
      throw ereport(21, $c, 343, 'ParseFuncOrColumn')(errcode(151027844), errmsg("FILTER specified, but %s is not an aggregate function", NameListToString(funcname)), parser_errposition(pstate, location));
    }
    if (over) {
      throw ereport(21, $c, 349, 'ParseFuncOrColumn')(errcode(151027844), errmsg("OVER specified, but %s is not a window function nor an aggregate function", NameListToString(funcname)), parser_errposition(pstate, location));
    }
    if (ignore_nulls !== NO_NULLTREATMENT) {
      throw ereport(21, $c, 355, 'ParseFuncOrColumn')(errcode(151027844), errmsg("%s specified, but %s is not a window function", "RESPECT/IGNORE NULLS", NameListToString(funcname)), parser_errposition(pstate, location));
    }
    // - translator: first %s is a null treatment option, eg IGNORE NULLS
  }
  // So far so good, so do some fdresult-type-specific processing.
  if (fdresult === FUNCDETAIL_NORMAL || fdresult === FUNCDETAIL_PROCEDURE) {
    // Nothing special to do for these cases.
  } else if (fdresult === FUNCDETAIL_AGGREGATE) {
    // It's an aggregate; fetch needed info from the pg_aggregate entry.
    let tup: HeapTupleData = null;
    let classForm: FormData_pg_aggregate = null;
    let catDirectArgs: number = 0;
    tup = SearchSysCache1(AGGFNOID, ObjectIdGetDatum(funcid[0]));
    if (tup === null) { // should not happen
      throw elog(21, $c, 381, 'ParseFuncOrColumn')("cache lookup failed for aggregate %u", funcid[0]);
    }
    classForm = FormData_pg_aggregate.of(GETSTRUCT(tup));
    aggkind = classForm.aggkind;
    catDirectArgs = classForm.aggnumdirectargs;
    ReleaseSysCache(tup);
    // Now check various disallowed cases.
    if (aggkind !== 110 /* 'n' */) {
      let numAggregatedArgs: number = 0;
      let numDirectArgs: number = 0;
      if (!agg_within_group) {
        throw ereport(21, $c, 394, 'ParseFuncOrColumn')(errcode(151027844), errmsg("WITHIN GROUP is required for ordered-set aggregate %s", NameListToString(funcname)), parser_errposition(pstate, location));
      }
      if (over) {
        throw ereport(21, $c, 400, 'ParseFuncOrColumn')(errcode(1088), errmsg("OVER is not supported for ordered-set aggregate %s", NameListToString(funcname)), parser_errposition(pstate, location));
      }
      // gram.y rejects DISTINCT + WITHIN GROUP
      // gram.y rejects VARIADIC + WITHIN GROUP
      // Since func_get_detail was working with an undifferentiated list
      // of arguments, it might have selected an aggregate that doesn't
      // really match because it requires a different division of direct
      // and aggregated arguments.  Check that the number of direct
      // arguments is actually OK; if not, throw an "undefined function"
      // error, similarly to the case where a misplaced ORDER BY is used
      // in a regular aggregate call.
      numAggregatedArgs = list_length(agg_order);
      numDirectArgs = nargs - numAggregatedArgs;
      if (vatype[0] === 0) {
        // Test is simple if aggregate isn't variadic
        if (numDirectArgs !== catDirectArgs) {
          throw ereport(21, $c, 427, 'ParseFuncOrColumn')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(funcname, nargs, argnames, actual_arg_types)), errhint_plural($("There is an ordered-set aggregate %s, but it requires %d direct argument, not %d."), $("There is an ordered-set aggregate %s, but it requires %d direct arguments, not %d."), catDirectArgs, NameListToString(funcname), catDirectArgs, numDirectArgs), parser_errposition(pstate, location));
        }
      } else {
        // If it's variadic, we have two cases depending on whether
        // the agg was "... ORDER BY VARIADIC" or "..., VARIADIC ORDER
        // BY VARIADIC".  It's the latter if catDirectArgs equals
        // pronargs; to save a catalog lookup, we reverse-engineer
        // pronargs from the info we got from func_get_detail.
        let pronargs: number = 0;
        pronargs = nargs;
        if (nvargs[0] > 1) {
          pronargs -= nvargs[0] - 1;
        }
        if (catDirectArgs < pronargs) {
          // VARIADIC isn't part of direct args, so still easy
          if (numDirectArgs !== catDirectArgs) {
            throw ereport(21, $c, 458, 'ParseFuncOrColumn')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(funcname, nargs, argnames, actual_arg_types)), errhint_plural($("There is an ordered-set aggregate %s, but it requires %d direct argument, not %d."), $("There is an ordered-set aggregate %s, but it requires %d direct arguments, not %d."), catDirectArgs, NameListToString(funcname), catDirectArgs, numDirectArgs), parser_errposition(pstate, location));
          }
        } else {
          // Both direct and aggregated args were declared variadic.
          // For a standard ordered-set aggregate, it's okay as long
          // as there aren't too few direct args.  For a
          // hypothetical-set aggregate, we assume that the
          // hypothetical arguments are those that matched the
          // variadic parameter; there must be just as many of them
          // as there are aggregated arguments.
          if (aggkind === AGGKIND_HYPOTHETICAL) {
            if (nvargs[0] !== 2 * numAggregatedArgs) {
              throw ereport(21, $c, 485, 'ParseFuncOrColumn')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(funcname, nargs, argnames, actual_arg_types)), errhint("To use the hypothetical-set aggregate %s, the number of hypothetical direct arguments (here %d) must match the number of ordering columns (here %d).", NameListToString(funcname), nvargs[0] - numAggregatedArgs, numAggregatedArgs), parser_errposition(pstate, location));
            }
          } else {
            if (nvargs[0] <= numAggregatedArgs) {
              throw ereport(21, $c, 499, 'ParseFuncOrColumn')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(funcname, nargs, argnames, actual_arg_types)), errhint_plural($("There is an ordered-set aggregate %s, but it requires at least %d direct argument."), $("There is an ordered-set aggregate %s, but it requires at least %d direct arguments."), catDirectArgs, NameListToString(funcname), catDirectArgs), parser_errposition(pstate, location));
            }
          }
        }
      }
      // Check type matching of hypothetical arguments
      if (aggkind === AGGKIND_HYPOTHETICAL) {
        unify_hypothetical_args(pstate, fargs, numAggregatedArgs, actual_arg_types, declared_arg_types[0]);
      }
    } else {
      // Normal aggregate, so it can't have WITHIN GROUP
      if (agg_within_group) {
        throw ereport(21, $c, 524, 'ParseFuncOrColumn')(errcode(151027844), errmsg("%s is not an ordered-set aggregate, so it cannot have WITHIN GROUP", NameListToString(funcname)), parser_errposition(pstate, location));
      }
    }
    if (ignore_nulls !== NO_NULLTREATMENT) {
      throw ereport(21, $c, 532, 'ParseFuncOrColumn')(errcode(151027844), errmsg("aggregate functions do not accept RESPECT/IGNORE NULLS"), parser_errposition(pstate, location));
    }
  } else if (fdresult === FUNCDETAIL_WINDOWFUNC) {
    // True window functions must be called with a window definition.
    if (over === null) {
      throw ereport(21, $c, 543, 'ParseFuncOrColumn')(errcode(151027844), errmsg("window function %s requires an OVER clause", NameListToString(funcname)), parser_errposition(pstate, location));
    }
    // And, per spec, WITHIN GROUP isn't allowed
    if (agg_within_group) {
      throw ereport(21, $c, 550, 'ParseFuncOrColumn')(errcode(151027844), errmsg("window function %s cannot have WITHIN GROUP", NameListToString(funcname)), parser_errposition(pstate, location));
    }
  } else if (fdresult === FUNCDETAIL_COERCION) {
    // We interpreted it as a type coercion. coerce_type can handle these
    // cases, so why duplicate code...
    return coerce_type(pstate, list_nth_cell(fargs, 0).ptr_value, actual_arg_types[0], rettype[0], -1, COERCION_EXPLICIT, COERCE_EXPLICIT_CALL, location);
  } else if (fdresult === FUNCDETAIL_MULTIPLE) {
    // We found multiple possible functional matches.  If we are dealing
    // with attribute notation, return failure, letting the caller report
    // "no such column" (we already determined there wasn't one).  If
    // dealing with function notation, report "ambiguous function",
    // regardless of whether there's also a column by this name.
    if (is_column) {
      return null;
    }
    if (proc_call) {
      throw ereport(21, $c, 579, 'ParseFuncOrColumn')(errcode(84439172), errmsg("procedure %s is not unique", func_signature_string(funcname, nargs, argnames, actual_arg_types)), errdetail("Could not choose a best candidate procedure."), errhint("You might need to add explicit type casts."), parser_errposition(pstate, location));
    } else {
      throw ereport(21, $c, 588, 'ParseFuncOrColumn')(errcode(84439172), errmsg("function %s is not unique", func_signature_string(funcname, nargs, argnames, actual_arg_types)), errdetail("Could not choose a best candidate function."), errhint("You might need to add explicit type casts."), parser_errposition(pstate, location));
    }
  } else {
    // Not found as a function.  If we are dealing with attribute
    // notation, return failure, letting the caller report "no such
    // column" (we already determined there wasn't one).
    if (is_column) {
      return null;
    }
    // Check for column projection interpretation, since we didn't before.
    if (could_be_projection) {
      retval = ParseComplexProjection(pstate, list_nth_cell(funcname, 0).ptr_value.sval, first_arg, location);
      if (retval) {
        return retval;
      }
    }
    // No function, and no column either.  Since we're dealing with
    // function notation, report "function/procedure does not exist".
    // Depending on what was returned in fgc_flags, we can add some color
    // to that with detail or hint messages.
    if (list_length(agg_order) > 1 && !agg_within_group) {
      // It's agg(x, ORDER BY y,z) ... perhaps misplaced ORDER BY
      throw ereport(21, $c, 629, 'ParseFuncOrColumn')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(funcname, nargs, argnames, actual_arg_types)), errdetail("No aggregate function matches the given name and argument types."), errhint("Perhaps you misplaced ORDER BY; ORDER BY must appear after all regular arguments of the aggregate."), parser_errposition(pstate, location));
    } else if (proc_call) {
      throw ereport(21, $c, 640, 'ParseFuncOrColumn')(errcode(52461700), errmsg("procedure %s does not exist", func_signature_string(funcname, nargs, argnames, actual_arg_types)), func_lookup_failure_details(fgc_flags[0], argnames, proc_call), parser_errposition(pstate, location));
    } else {
      throw ereport(21, $c, 649, 'ParseFuncOrColumn')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(funcname, nargs, argnames, actual_arg_types)), func_lookup_failure_details(fgc_flags[0], argnames, proc_call), parser_errposition(pstate, location));
    }
  }
  // If there are default arguments, we have to include their types in
  // actual_arg_types for the purpose of checking generic type consistency.
  // However, we do NOT put them into the generated parse node, because
  // their actual values might change before the query gets run.  The
  // planner has to insert the up-to-date values at plan time.
  nargsplusdefs = nargs;
  for (let l__state = { l: argdefaults[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const expr: Node = l.ptr_value;
    // probably shouldn't happen ...
    if (nargsplusdefs >= FUNC_MAX_ARGS) {
      throw ereport(21, $c, 673, 'ParseFuncOrColumn')(errcode(50856197), errmsg_plural($("cannot pass more than %d argument to a function"), $("cannot pass more than %d arguments to a function"), 100, 100), parser_errposition(pstate, location));
    }
    actual_arg_types[nargsplusdefs++] = exprType(expr);
  }
  // enforce consistency with polymorphic argument and return types,
  // possibly adjusting return type or declared_arg_types (which will be
  // used as the cast destination by make_fn_arguments)
  rettype[0] = enforce_generic_type_consistency(actual_arg_types, declared_arg_types[0], nargsplusdefs, rettype[0], false);
  // Reject any attempt to call a function that takes or returns type
  // internal from SQL.  (The FUNCDETAIL_COERCION case does not reach this
  // check because of the early return above, but that's okay because we
  // disallow coercions to or from type internal.)  Note that we are
  // checking the resolved argument and result types, so this will reject
  // calls to polymorphic functions that pass internal-type arguments.  The
  // casting rules should prevent that anyway, since we won't cast internal
  // to any polymorphic type, but no harm in being doubly sure.
  for (let i: number = 0; i < nargsplusdefs; i++) {
    if (declared_arg_types[0][i] === INTERNALOID) {
      throw ereport(21, $c, 708, 'ParseFuncOrColumn')(errcode(1088), errmsg("functions accepting type \"%s\" cannot be called explicitly", "internal"), parser_errposition(pstate, location));
    }
  }
  if (rettype[0] === INTERNALOID) {
    throw ereport(21, $c, 715, 'ParseFuncOrColumn')(errcode(1088), errmsg("functions returning type \"%s\" cannot be called explicitly", "internal"), parser_errposition(pstate, location));
  }
  // perform the necessary typecasting of arguments
  make_fn_arguments(pstate, fargs, actual_arg_types, declared_arg_types[0]);
  // If the function isn't actually variadic, forget any VARIADIC decoration
  // on the call.  (Perhaps we should throw an error instead, but
  // historically we've allowed people to write that.)
  if (vatype[0] === 0) {
    func_variadic = false;
  }
  // If it's a variadic function call, transform the last nvargs arguments
  // into an array --- unless it's an "any" variadic.
  if (nvargs[0] > 0 && vatype[0] !== ANYOID) {
    const newa: ArrayExpr = makeNode(ArrayExpr, T_ArrayExpr);
    const non_var_args: number = nargs - nvargs[0];
    let vargs: List = null;
    vargs = list_copy_tail(fargs, non_var_args);
    fargs = list_truncate(fargs, non_var_args);
    newa.elements = vargs;
    // assume all the variadic arguments were coerced to the same type
    newa.element_typeid = exprType(list_nth_cell(vargs, 0).ptr_value);
    newa.array_typeid = get_array_type(newa.element_typeid);
    if (newa.array_typeid === 0) {
      throw ereport(21, $c, 754, 'ParseFuncOrColumn')(errcode(67137668), errmsg("could not find array type for data type %s", format_type_be(newa.element_typeid)), parser_errposition(pstate, exprLocation(vargs as any as Node)));
    }
    // array_collid will be set by parse_collate.c
    newa.multidims = false;
    newa.location = exprLocation(vargs as any as Node);
    fargs = lappend(fargs, newa);
    // We could not have had VARIADIC marking before ...
    // ... but now, it's a VARIADIC call
    func_variadic = true;
  }
  // If an "any" variadic is called with explicit VARIADIC marking, insist
  // that the variadic parameter be of some array type.
  if (nargs > 0 && vatype[0] === ANYOID && func_variadic) {
    const va_arr_typid: Oid = actual_arg_types[nargs - 1];
    if (get_base_element_type(va_arr_typid) === 0) {
      throw ereport(21, $c, 780, 'ParseFuncOrColumn')(errcode(67141764), errmsg("VARIADIC argument must be an array"), parser_errposition(pstate, exprLocation(list_last_cell(fargs).ptr_value)));
    }
  }
  // if it returns a set, check that's OK
  if (retset[0]) {
    check_srf_call_placement(pstate, last_srf, location);
  }
  // build the appropriate output structure
  if (fdresult === FUNCDETAIL_NORMAL || fdresult === FUNCDETAIL_PROCEDURE) {
    const funcexpr: FuncExpr = makeNode(FuncExpr, T_FuncExpr);
    funcexpr.funcid = funcid[0];
    funcexpr.funcresulttype = rettype[0];
    funcexpr.funcretset = retset[0];
    funcexpr.funcvariadic = func_variadic;
    funcexpr.funcformat = funcformat;
    // funccollid and inputcollid will be set by parse_collate.c
    funcexpr.args = fargs;
    funcexpr.location = location;
    retval = funcexpr as any as Node;
  } else if (fdresult === FUNCDETAIL_AGGREGATE && over === null) {
    // aggregate function
    const aggref: Aggref = makeNode(Aggref, T_Aggref);
    aggref.aggfnoid = funcid[0];
    aggref.aggtype = rettype[0];
    // aggcollid and inputcollid will be set by parse_collate.c
    aggref.aggtranstype = InvalidOid; // will be set by planner
    // aggargtypes will be set by transformAggregateCall
    // aggdirectargs and args will be set by transformAggregateCall
    // aggorder and aggdistinct will be set by transformAggregateCall
    aggref.aggfilter = agg_filter;
    aggref.aggstar = agg_star;
    aggref.aggvariadic = func_variadic;
    aggref.aggkind = aggkind;
    aggref.aggpresorted = false;
    // agglevelsup will be set by transformAggregateCall
    aggref.aggsplit = AGGSPLIT_SIMPLE; // planner might change this
    aggref.aggno = -1; // planner will set aggno and aggtransno
    aggref.aggtransno = -1;
    aggref.location = location;
    // The argument-count limit for aggregates is one less than for other
    // kinds of functions (cf. AggregateCreate).  Now that we know it's an
    // aggregate, apply the stricter limit.  We need an explicit check
    // because hypothetical-set aggregates don't have a fixed number of
    // arguments, so having matched the pg_proc entry proves nothing.
    if (list_length(fargs) > FUNC_MAX_ARGS - 1) {
      throw ereport(21, $c, 838, 'ParseFuncOrColumn')(errcode(50856197), errmsg_plural($("aggregates cannot have more than %d argument"), $("aggregates cannot have more than %d arguments"), 99, 99), parser_errposition(pstate, location));
    }
    // Reject attempt to call a parameterless aggregate without (*)
    // syntax.  This is mere pedantry but some folks insisted ...
    if (fargs === null && !agg_star && !agg_within_group) {
      throw ereport(21, $c, 851, 'ParseFuncOrColumn')(errcode(151027844), errmsg("%s(*) must be used to call a parameterless aggregate function", NameListToString(funcname)), parser_errposition(pstate, location));
    }
    if (retset[0]) {
      throw ereport(21, $c, 858, 'ParseFuncOrColumn')(errcode(50724996), errmsg("aggregates cannot return sets"), parser_errposition(pstate, location));
    }
    // We might want to support named arguments later, but disallow it for
    // now.  We'd need to figure out the parsed representation (should the
    // NamedArgExprs go above or below the TargetEntry nodes?) and then
    // teach the planner to reorder the list properly.  Or maybe we could
    // make transformAggregateCall do that?  However, if you'd also like
    // to allow default arguments for aggregates, we'd need to do it in
    // planning to avoid semantic problems.
    if (argnames !== null) {
      throw ereport(21, $c, 873, 'ParseFuncOrColumn')(errcode(1088), errmsg("aggregates cannot use named arguments"), parser_errposition(pstate, location));
    }
    // parse_agg.c does additional aggregate-specific processing
    transformAggregateCall(pstate, aggref, fargs, agg_order, agg_distinct);
    retval = aggref as any as Node;
  } else {
    // window function
    const wfunc: WindowFunc = makeNode(WindowFunc, T_WindowFunc); // lack of this was checked above // also checked above
    wfunc.winfnoid = funcid[0];
    wfunc.wintype = rettype[0];
    // wincollid and inputcollid will be set by parse_collate.c
    wfunc.args = fargs;
    // winref will be set by transformWindowFuncCall
    wfunc.winstar = agg_star;
    wfunc.winagg = fdresult === FUNCDETAIL_AGGREGATE;
    wfunc.aggfilter = agg_filter;
    wfunc.ignore_nulls = ignore_nulls;
    wfunc.runCondition = null;
    wfunc.location = location;
    // agg_star is allowed for aggregate functions but distinct isn't
    if (agg_distinct) {
      throw ereport(21, $c, 907, 'ParseFuncOrColumn')(errcode(1088), errmsg("DISTINCT is not implemented for window functions"), parser_errposition(pstate, location));
    }
    // As above, enforce the correct argument-count limit if it's really
    // an aggregate.
    if (wfunc.winagg && list_length(fargs) > FUNC_MAX_ARGS - 1) {
      throw ereport(21, $c, 917, 'ParseFuncOrColumn')(errcode(50856197), errmsg_plural($("aggregates cannot have more than %d argument"), $("aggregates cannot have more than %d arguments"), 99, 99), parser_errposition(pstate, location));
    }
    // Reject attempt to call a parameterless aggregate without (*)
    // syntax.  This is mere pedantry but some folks insisted ...
    if (wfunc.winagg && fargs === null && !agg_star) {
      throw ereport(21, $c, 930, 'ParseFuncOrColumn')(errcode(151027844), errmsg("%s(*) must be used to call a parameterless aggregate function", NameListToString(funcname)), parser_errposition(pstate, location));
    }
    // ordered aggs not allowed in windows yet
    if (agg_order !== null) {
      throw ereport(21, $c, 940, 'ParseFuncOrColumn')(errcode(1088), errmsg("aggregate ORDER BY is not implemented for window functions"), parser_errposition(pstate, location));
    }
    // FILTER is not yet supported with true window functions
    if (!wfunc.winagg && agg_filter !== null) {
      throw ereport(21, $c, 949, 'ParseFuncOrColumn')(errcode(1088), errmsg("FILTER is not implemented for non-aggregate window functions"), parser_errposition(pstate, location));
    }
    // Window functions can't either take or return sets
    if (pstate.p_last_srf !== last_srf) {
      throw ereport(21, $c, 958, 'ParseFuncOrColumn')(errcode(1088), errmsg("window function calls cannot contain set-returning function calls"), errhint("You might be able to move the set-returning function into a LATERAL FROM item."), parser_errposition(pstate, exprLocation(pstate.p_last_srf)));
    }
    if (retset[0]) {
      throw ereport(21, $c, 966, 'ParseFuncOrColumn')(errcode(50724996), errmsg("window functions cannot return sets"), parser_errposition(pstate, location));
    }
    // parse_agg.c does additional window-func-specific processing
    transformWindowFuncCall(pstate, wfunc, over);
    retval = wfunc as any as Node;
  }
  // if it returns a set, remember it for error checks at higher levels
  if (retset[0]) {
    pstate.p_last_srf = retval;
  }
  return retval;
}

/**
 * Interpret the fgc_flags and issue a suitable detail or hint message.
 *
 * Helper function to reduce code duplication while throwing a
 * function-not-found error.
 */
export function func_lookup_failure_details(fgc_flags: number, argnames: List, proc_call: boolean): number {
  // If not FGC_NAME_VISIBLE, we shouldn't raise the question of whether the
  // arguments are wrong.  If the function name was not schema-qualified,
  // it's helpful to distinguish between doesn't-exist-anywhere and
  // not-in-search-path; but if it was, there's really nothing to add to the
  // basic "function/procedure %s does not exist" message.
  //
  // Note: we passed missing_ok = false to FuncnameGetCandidates, so there's
  // no need to consider FGC_SCHEMA_EXISTS here: we'd have already thrown an
  // error if an explicitly-given schema doesn't exist.
  if ((fgc_flags & FGC_NAME_VISIBLE) === 0) {
    if (fgc_flags & FGC_SCHEMA_GIVEN) {
      return 0; // schema-qualified name
    } else if ((fgc_flags & FGC_NAME_EXISTS) === 0) {
      if (proc_call) {
        return errdetail("There is no procedure of that name.");
      } else {
        return errdetail("There is no function of that name.");
      }
    } else {
      if (proc_call) {
        return errdetail("A procedure of that name exists, but it is not in the search_path.");
      } else {
        return errdetail("A function of that name exists, but it is not in the search_path.");
      }
    }
  }
  // Next, complain if nothing had the right number of arguments.  (This
  // takes precedence over wrong-argnames cases because we won't even look
  // at the argnames unless there's a workable number of arguments.)
  if ((fgc_flags & FGC_ARGCOUNT_MATCH) === 0) {
    if (proc_call) {
      return errdetail("No procedure of that name accepts the given number of arguments.");
    } else {
      return errdetail("No function of that name accepts the given number of arguments.");
    }
  }
  // If there are argnames, and we failed to match them, again we should
  // mention that and not bring up the argument types.
  if (argnames !== null && (fgc_flags & FGC_ARGNAMES_MATCH) === 0) {
    if (proc_call) {
      return errdetail("No procedure of that name accepts the given argument names.");
    } else {
      return errdetail("No function of that name accepts the given argument names.");
    }
  }
  // We could have matched all the given argnames and still not have had a
  // valid call, either because of improper use of mixed notation, or
  // because of missing arguments, or because the user misused VARIADIC. The
  // rules about named-argument matching are finicky enough that it's worth
  // trying to be specific about the problem.  (The messages here are chosen
  // with full knowledge of the steps that namespace.c uses while checking a
  // potential match.)
  if (argnames !== null && (fgc_flags & FGC_ARGNAMES_NONDUP) === 0) {
    return errdetail("In the closest available match, an argument was specified both positionally and by name.");
  }
  if (argnames !== null && (fgc_flags & FGC_ARGNAMES_ALL) === 0) {
    return errdetail("In the closest available match, not all required arguments were supplied.");
  }
  if (argnames !== null && (fgc_flags & FGC_ARGNAMES_VALID) === 0) {
    return errhint("This call would be correct if the variadic array were labeled VARIADIC and placed last.");
  }
  if (fgc_flags & FGC_VARIADIC_FAIL) {
    return errhint("The VARIADIC parameter must be placed last, even when using argument names.");
  }
  // Otherwise, the problem must be incorrect argument types.
  if (proc_call) {
    errdetail("No procedure of that name accepts the given argument types.");
  } else {
    errdetail("No function of that name accepts the given argument types.");
  }
  return errhint("You might need to add explicit type casts.");
}

/**
 * func_match_argtypes()
 *
 * Given a list of candidate functions (having the right name and number
 * of arguments) and an array of input datatype OIDs, produce a shortlist of
 * those candidates that actually accept the input datatypes (either exactly
 * or by coercion), and return the number of such candidates.
 *
 * Note that can_coerce_type will assume that UNKNOWN inputs are coercible to
 * anything, so candidates will not be eliminated on that basis.
 *
 * NB: okay to modify input list structure, as long as we find at least
 * one match.  If no match at all, the list must remain unmodified.
 */
export function func_match_argtypes(nargs: number, input_typeids: Arr<Oid>, raw_candidates: _FuncCandidateList, candidates: Arr<_FuncCandidateList>): number {
  let current_candidate: _FuncCandidateList = null;
  let next_candidate: _FuncCandidateList = null;
  let ncandidates: number = 0;
  candidates[0] = null;
  for (current_candidate = raw_candidates; current_candidate !== null; current_candidate = next_candidate) {
    next_candidate = current_candidate.next;
    if (can_coerce_type(nargs, input_typeids, current_candidate.args, COERCION_IMPLICIT)) {
      current_candidate.next = candidates[0];
      candidates[0] = current_candidate;
      ncandidates++;
    }
  }
  return ncandidates;
}

/**
 * func_select_candidate()
 *   Given the input argtype array and more than one candidate
 *   for the function, attempt to resolve the conflict.
 *
 * Returns the selected candidate if the conflict can be resolved,
 * otherwise returns NULL.
 *
 * Note that the caller has already determined that there is no candidate
 * exactly matching the input argtypes, and has pruned away any "candidates"
 * that aren't actually coercion-compatible with the input types.
 *
 * This is also used for resolving ambiguous operator references.  Formerly
 * parse_oper.c had its own, essentially duplicate code for the purpose.
 * The following comments (formerly in parse_oper.c) are kept to record some
 * of the history of these heuristics.
 *
 * OLD COMMENTS:
 *
 * This routine is new code, replacing binary_oper_select_candidate()
 * which dates from v4.2/v1.0.x days. It tries very hard to match up
 * operators with types, including allowing type coercions if necessary.
 * The important thing is that the code do as much as possible,
 * while _never_ doing the wrong thing, where "the wrong thing" would
 * be returning an operator when other better choices are available,
 * or returning an operator which is a non-intuitive possibility.
 * - thomas 1998-05-21
 *
 * The comments below came from binary_oper_select_candidate(), and
 * illustrate the issues and choices which are possible:
 * - thomas 1998-05-20
 *
 * current wisdom holds that the default operator should be one in which
 * both operands have the same type (there will only be one such
 * operator)
 *
 * 7.27.93 - I have decided not to do this; it's too hard to justify, and
 * it's easy enough to typecast explicitly - avi
 * [the rest of this routine was commented out since then - ay]
 *
 * 6/23/95 - I don't complete agree with avi. In particular, casting
 * floats is a pain for users. Whatever the rationale behind not doing
 * this is, I need the following special case to work.
 *
 * In the WHERE clause of a query, if a float is specified without
 * quotes, we treat it as float8. I added the float48* operators so
 * that we can operate on float4 and float8. But now we have more than
 * one matching operator if the right arg is unknown (eg. float
 * specified with quotes). This break some stuff in the regression
 * test where there are floats in quotes not properly casted. Below is
 * the solution. In addition to requiring the operator operates on the
 * same type for both operands [as in the code Avi originally
 * commented out], we also require that the operators be equivalent in
 * some sense. (see equivalentOpersAfterPromotion for details.)
 * - ay 6/95
 */
export function func_select_candidate(nargs: number, input_typeids: Arr<Oid>, candidates: _FuncCandidateList): _FuncCandidateList {
  let current_candidate: _FuncCandidateList = null;
  let first_candidate: _FuncCandidateList = null;
  let last_candidate: _FuncCandidateList = null;
  let current_typeids: Arr<Oid> = null;
  let current_type: Oid = 0;
  let i: number = 0;
  let ncandidates: number = 0;
  let nbestMatch: number = 0;
  let nmatch: number = 0;
  let nunknowns: number = 0;
  const current_category = byteBox(0);
  const current_is_preferred = [false];
  let resolved_unknowns: boolean = false;
  // protect local fixed-size arrays
  if (nargs > FUNC_MAX_ARGS) {
    throw ereport(21, $c, 1207, 'func_select_candidate')(errcode(50856197), errmsg_plural($("cannot pass more than %d argument to a function"), $("cannot pass more than %d arguments to a function"), 100, 100));
  }
  // If any input types are domains, reduce them to their base types. This
  // ensures that we will consider functions on the base type to be "exact
  // matches" in the exact-match heuristic; it also makes it possible to do
  // something useful with the type-category heuristics. Note that this
  // makes it difficult, but not impossible, to use functions declared to
  // take a domain as an input datatype.  Such a function will be selected
  // over the base-type function only if it is an exact match at all
  // argument positions, and so was already chosen by our caller.
  //
  // While we're at it, count the number of unknown-type arguments for use
  // later.
  nunknowns = 0;
  const input_base_typeids = numbers(Uint32Array, 100);
  for (i = 0; i < nargs; i++) {
    if (input_typeids[i] !== UNKNOWNOID) {
      input_base_typeids[i] = getBaseType(input_typeids[i]);
    } else {
      // no need to call getBaseType on UNKNOWNOID
      input_base_typeids[i] = UNKNOWNOID;
      nunknowns++;
    }
  }
  // Run through all candidates and keep those with the most matches on
  // exact types. Keep all candidates if none match.
  ncandidates = 0;
  nbestMatch = 0;
  last_candidate = null;
  for (current_candidate = candidates; current_candidate !== null; current_candidate = current_candidate.next) {
    current_typeids = current_candidate.args;
    nmatch = 0;
    for (i = 0; i < nargs; i++) {
      if (input_base_typeids[i] !== UNKNOWNOID && current_typeids[i] === input_base_typeids[i]) {
        nmatch++;
      }
    }
    // take this one as the best choice so far?
    if (nmatch > nbestMatch || last_candidate === null) {
      nbestMatch = nmatch;
      candidates = current_candidate;
      last_candidate = current_candidate;
      ncandidates = 1;
    // no worse than the last choice, so keep this one too?
    } else if (nmatch === nbestMatch) {
      last_candidate.next = current_candidate;
      last_candidate = current_candidate;
      ncandidates++;
    }
    // otherwise, don't bother keeping this one...
  }
  if (last_candidate) { // terminate rebuilt list
    last_candidate.next = null;
  }
  if (ncandidates === 1) {
    return candidates;
  }
  const slot_category = newBytes(100);
  // Still too many candidates? Now look for candidates which have either
  // exact matches or preferred types at the args that will require
  // coercion. (Restriction added in 7.4: preferred type must be of same
  // category as input type; give no preference to cross-category
  // conversions to preferred types.)  Keep all candidates if none match.
  for (i = 0; i < nargs; i++) {
    // avoid multiple lookups
    slot_category.$m.i8[slot_category.$o + i] = TypeCategory(input_base_typeids[i]);
  }
  ncandidates = 0;
  nbestMatch = 0;
  last_candidate = null;
  for (current_candidate = candidates; current_candidate !== null; current_candidate = current_candidate.next) {
    current_typeids = current_candidate.args;
    nmatch = 0;
    for (i = 0; i < nargs; i++) {
      if (input_base_typeids[i] !== UNKNOWNOID) {
        if (current_typeids[i] === input_base_typeids[i] || IsPreferredType(slot_category.$m.i8[slot_category.$o + i], current_typeids[i])) {
          nmatch++;
        }
      }
    }
    if (nmatch > nbestMatch || last_candidate === null) {
      nbestMatch = nmatch;
      candidates = current_candidate;
      last_candidate = current_candidate;
      ncandidates = 1;
    } else if (nmatch === nbestMatch) {
      last_candidate.next = current_candidate;
      last_candidate = current_candidate;
      ncandidates++;
    }
  }
  if (last_candidate) { // terminate rebuilt list
    last_candidate.next = null;
  }
  if (ncandidates === 1) {
    return candidates;
  }
  // Still too many candidates?  Try assigning types for the unknown inputs.
  //
  // If there are no unknown inputs, we have no more heuristics that apply,
  // and must fail.
  if (nunknowns === 0) {
    return null; // failed to select a best candidate
  }
  // The next step examines each unknown argument position to see if we can
  // determine a "type category" for it.  If any candidate has an input
  // datatype of STRING category, use STRING category (this bias towards
  // STRING is appropriate since unknown-type literals look like strings).
  // Otherwise, if all the candidates agree on the type category of this
  // argument position, use that category.  Otherwise, fail because we
  // cannot determine a category.
  //
  // If we are able to determine a type category, also notice whether any of
  // the candidates takes a preferred datatype within the category.
  //
  // Having completed this examination, remove candidates that accept the
  // wrong category at any unknown position.  Also, if at least one
  // candidate accepted a preferred type at a position, remove candidates
  // that accept non-preferred types.  If just one candidate remains, return
  // that one.  However, if this rule turns out to reject all candidates,
  // keep them all instead.
  resolved_unknowns = false;
  const slot_has_preferred_type = newArray(100, false);
  for (i = 0; i < nargs; i++) {
    let have_conflict: boolean = false;
    if (input_base_typeids[i] !== UNKNOWNOID) {
      continue;
    }
    resolved_unknowns = true; // assume we can do it
    slot_category.$m.i8[slot_category.$o + i] = TYPCATEGORY_INVALID;
    slot_has_preferred_type[i] = false;
    have_conflict = false;
    for (current_candidate = candidates; current_candidate !== null; current_candidate = current_candidate.next) {
      current_typeids = current_candidate.args;
      current_type = current_typeids[i];
      get_type_category_preferred(current_type, current_category, current_is_preferred);
      if (slot_category.$m.i8[slot_category.$o + i] === TYPCATEGORY_INVALID) {
        // first candidate
        slot_category.$m.i8[slot_category.$o + i] = current_category.$m.i8[current_category.$o];
        slot_has_preferred_type[i] = current_is_preferred[0];
      } else if (current_category.$m.i8[current_category.$o] === slot_category.$m.i8[slot_category.$o + i]) {
        // more candidates in same category
        slot_has_preferred_type[i] = (+slot_has_preferred_type[i] | +current_is_preferred[0]) !== 0;
      } else {
        // category conflict!
        if (current_category.$m.i8[current_category.$o] === TYPCATEGORY_STRING) {
          // STRING always wins if available
          slot_category.$m.i8[slot_category.$o + i] = current_category.$m.i8[current_category.$o];
          slot_has_preferred_type[i] = current_is_preferred[0];
        } else {
          // Remember conflict, but keep going (might find STRING)
          have_conflict = true;
        }
      }
    }
    if (have_conflict && slot_category.$m.i8[slot_category.$o + i] !== TYPCATEGORY_STRING) {
      // Failed to resolve category conflict at this position
      resolved_unknowns = false;
      break;
    }
  }
  if (resolved_unknowns) {
    // Strip non-matching candidates
    ncandidates = 0;
    first_candidate = candidates;
    last_candidate = null;
    for (current_candidate = candidates; current_candidate !== null; current_candidate = current_candidate.next) {
      let keepit: boolean = true;
      current_typeids = current_candidate.args;
      for (i = 0; i < nargs; i++) {
        if (input_base_typeids[i] !== UNKNOWNOID) {
          continue;
        }
        current_type = current_typeids[i];
        get_type_category_preferred(current_type, current_category, current_is_preferred);
        if (current_category.$m.i8[current_category.$o] !== slot_category.$m.i8[slot_category.$o + i]) {
          keepit = false;
          break;
        }
        if (slot_has_preferred_type[i] && !current_is_preferred[0]) {
          keepit = false;
          break;
        }
      }
      if (keepit) {
        // keep this candidate
        last_candidate = current_candidate;
        ncandidates++;
      } else {
        // forget this candidate
        if (last_candidate) {
          last_candidate.next = current_candidate.next;
        } else {
          first_candidate = current_candidate.next;
        }
      }
    }
    // if we found any matches, restrict our attention to those
    if (last_candidate) {
      candidates = first_candidate;
      // terminate rebuilt list
      last_candidate.next = null;
    }
    if (ncandidates === 1) {
      return candidates;
    }
  }
  // Last gasp: if there are both known- and unknown-type inputs, and all
  // the known types are the same, assume the unknown inputs are also that
  // type, and see if that gives us a unique match.  If so, use that match.
  //
  // NOTE: for a binary operator with one unknown and one non-unknown input,
  // we already tried this heuristic in binary_oper_exact().  However, that
  // code only finds exact matches, whereas here we will handle matches that
  // involve coercion, polymorphic type resolution, etc.
  if (nunknowns < nargs) {
    let known_type: Oid = UNKNOWNOID;
    for (i = 0; i < nargs; i++) {
      if (input_base_typeids[i] === UNKNOWNOID) {
        continue;
      }
      if (known_type === UNKNOWNOID) {
        // first known arg?
        known_type = input_base_typeids[i];
      } else if (known_type !== input_base_typeids[i]) {
        // oops, not all match
        known_type = UNKNOWNOID;
        break;
      }
    }
    if (known_type !== UNKNOWNOID) {
      // okay, just one known type, apply the heuristic
      for (i = 0; i < nargs; i++) {
        input_base_typeids[i] = known_type;
      }
      ncandidates = 0;
      last_candidate = null;
      for (current_candidate = candidates; current_candidate !== null; current_candidate = current_candidate.next) {
        current_typeids = current_candidate.args;
        if (can_coerce_type(nargs, input_base_typeids, current_typeids, COERCION_IMPLICIT)) {
          if (++ncandidates > 1) {
            break;
          }
          // not unique, give up
          last_candidate = current_candidate;
        }
      }
      if (ncandidates === 1) {
        // successfully identified a unique match
        last_candidate.next = null;
        return last_candidate;
      }
    }
  }
  return null; // failed to select a best candidate
}

/**
 * func_get_detail()
 *
 * Find the named function in the system catalogs.
 *
 * Attempt to find the named function in the system catalogs with
 * arguments exactly as specified, so that the normal case (exact match)
 * is as quick as possible.
 *
 * If an exact match isn't found:
 * 1) check for possible interpretation as a type coercion request
 * 2) apply the ambiguous-function resolution rules
 *
 * If there is no match at all, we return FUNCDETAIL_NOTFOUND, and *fgc_flags
 * is filled with some flags that may be useful for issuing an on-point error
 * message (see FuncnameGetCandidates).
 *
 * On success, return values *funcid through *true_typeids receive info about
 * the function.  If argdefaults isn't NULL, *argdefaults receives a list of
 * any default argument expressions that need to be added to the given
 * arguments.
 *
 * When processing a named- or mixed-notation call (ie, fargnames isn't NIL),
 * the returned true_typeids and argdefaults are ordered according to the
 * call's argument ordering: first any positional arguments, then the named
 * arguments, then defaulted arguments (if needed and allowed by
 * expand_defaults).  Some care is needed if this information is to be compared
 * to the function's pg_proc entry, but in practice the caller can usually
 * just work with the call's argument ordering.
 *
 * We rely primarily on fargnames/nargs/argtypes as the argument description.
 * The actual expression node list is passed in fargs so that we can check
 * for type coercion of a constant.  Some callers pass fargs == NIL indicating
 * they don't need that check made.  Note also that when fargnames isn't NIL,
 * the fargs list must be passed if the caller wants actual argument position
 * information to be returned into the NamedArgExpr nodes.
 */
export function func_get_detail(funcname: List, fargs: List, fargnames: List, nargs: number, argtypes: Arr<Oid>, expand_variadic: boolean, expand_defaults: boolean, include_out_arguments: boolean, fgc_flags: Arr<number>, funcid: Arr<Oid>, rettype: Arr<Oid>, retset: Arr<boolean>, nvargs: Arr<number>, vatype: Arr<Oid>, true_typeids: Arr<Arr<Oid>>, argdefaults: Arr<List>): FuncDetailCode {
  let raw_candidates: _FuncCandidateList = null;
  let best_candidate: _FuncCandidateList = null;
  // initialize output arguments to silence compiler warnings
  funcid[0] = InvalidOid;
  rettype[0] = InvalidOid;
  retset[0] = false;
  nvargs[0] = 0;
  vatype[0] = InvalidOid;
  true_typeids[0] = null;
  if (argdefaults) {
    argdefaults[0] = null;
  }
  // Get list of possible candidates from namespace search
  raw_candidates = FuncnameGetCandidates(funcname, nargs, fargnames, expand_variadic, expand_defaults, include_out_arguments, false, fgc_flags);
  // Quickly check if there is an exact match to the input datatypes (there
  // can be only one)
  for (best_candidate = raw_candidates; best_candidate !== null; best_candidate = best_candidate.next) {
    // if nargs==0, argtypes can be null; don't pass that to memcmp
    if (nargs === 0 || compareAs(argtypes, "u32", best_candidate.args, "u32", nargs * 4) === 0) {
      break;
    }
  }
  if (best_candidate === null) {
    // If we didn't find an exact match, next consider the possibility
    // that this is really a type-coercion request: a single-argument
    // function call where the function name is a type name.  If so, and
    // if the coercion path is RELABELTYPE or COERCEVIAIO, then go ahead
    // and treat the "function call" as a coercion.
    //
    // This interpretation needs to be given higher priority than
    // interpretations involving a type coercion followed by a function
    // call, otherwise we can produce surprising results. For example, we
    // want "text(varchar)" to be interpreted as a simple coercion, not as
    // "text(name(varchar))" which the code below this point is entirely
    // capable of selecting.
    //
    // We also treat a coercion of a previously-unknown-type literal
    // constant to a specific type this way.
    //
    // The reason we reject COERCION_PATH_FUNC here is that we expect the
    // cast implementation function to be named after the target type.
    // Thus the function will be found by normal lookup if appropriate.
    //
    // The reason we reject COERCION_PATH_ARRAYCOERCE is mainly that you
    // can't write "foo[] (something)" as a function call.  In theory
    // someone might want to invoke it as "_foo (something)" but we have
    // never supported that historically, so we can insist that people
    // write it as a normal cast instead.
    //
    // We also reject the specific case of COERCEVIAIO for a composite
    // source type and a string-category target type.  This is a case that
    // find_coercion_pathway() allows by default, but experience has shown
    // that it's too commonly invoked by mistake.  So, again, insist that
    // people use cast syntax if they want to do that.
    //
    // NB: it's important that this code does not exceed what coerce_type
    // can do, because the caller will try to apply coerce_type if we
    // return FUNCDETAIL_COERCION.  If we return that result for something
    // coerce_type can't handle, we'll cause infinite recursion between
    // this module and coerce_type!
    if (nargs === 1 && fargs !== null && fargnames === null) {
      const targetType: Oid = FuncNameAsType(funcname);
      if (targetType !== 0) {
        const sourceType: Oid = argtypes[0];
        const arg1: Node = list_nth_cell(fargs, 0).ptr_value;
        let iscoercion: boolean = false;
        if (sourceType === UNKNOWNOID && arg1.type === T_Const) {
          // always treat typename('literal') as coercion
          iscoercion = true;
        } else {
          let cpathtype: CoercionPathType = 0;
          const cfuncid = [0];
          cpathtype = find_coercion_pathway(targetType, sourceType, COERCION_EXPLICIT, cfuncid);
          switch (cpathtype) {
            case COERCION_PATH_RELABELTYPE:
              iscoercion = true;
              break;
            case COERCION_PATH_COERCEVIAIO:
              if ((sourceType === RECORDOID || typeOrDomainTypeRelid(sourceType) !== 0) && TypeCategory(targetType) === TYPCATEGORY_STRING) {
                iscoercion = false;
              } else {
                iscoercion = true;
              }
              break;
            default:
              iscoercion = false;
              break;
          }
        }
        if (iscoercion) {
          // Treat it as a type coercion
          funcid[0] = InvalidOid;
          rettype[0] = targetType;
          retset[0] = false;
          nvargs[0] = 0;
          vatype[0] = InvalidOid;
          true_typeids[0] = argtypes;
          return FUNCDETAIL_COERCION;
        }
      }
    }
    // didn't find an exact match, so now try to match up candidates...
    if (raw_candidates !== null) {
      const current_candidates = [null] as Arr<_FuncCandidateList>;
      let ncandidates: number = 0;
      ncandidates = func_match_argtypes(nargs, argtypes, raw_candidates, current_candidates);
      // one match only? then run with it...
      if (ncandidates === 1) {
        best_candidate = current_candidates[0];
      // multiple candidates? then better decide or throw an error...
      } else if (ncandidates > 1) {
        best_candidate = func_select_candidate(nargs, argtypes, current_candidates[0]);
        // If we were able to choose a best candidate, we're done.
        // Otherwise, ambiguous function call.
        if (best_candidate === null) {
          return FUNCDETAIL_MULTIPLE;
        }
      }
    }
  }
  if (best_candidate) {
    let ftup: HeapTupleData = null;
    let pform: FormData_pg_proc = null;
    let result: FuncDetailCode = 0;
    // If processing named args or expanding variadics or defaults, the
    // "best candidate" might represent multiple equivalently good
    // functions; treat this case as ambiguous.
    if (best_candidate.oid === 0) {
      return FUNCDETAIL_MULTIPLE;
    }
    // We disallow VARIADIC with named arguments unless the last argument
    // (the one with VARIADIC attached) actually matched the variadic
    // parameter.  This is mere pedantry, really, but some folks insisted.
    if (fargnames !== null && !expand_variadic && nargs > 0 && best_candidate.argnumbers[nargs - 1] !== nargs - 1) {
      fgc_flags[0] |= FGC_VARIADIC_FAIL;
      return FUNCDETAIL_NOTFOUND;
    }
    funcid[0] = best_candidate.oid;
    nvargs[0] = best_candidate.nvargs;
    true_typeids[0] = best_candidate.args;
    // If processing named args, return actual argument positions into
    // NamedArgExpr nodes in the fargs list.  This is a bit ugly but not
    // worth the extra notation needed to do it differently.
    if (best_candidate.argnumbers !== null) {
      let i: number = 0;
      let lc: ListCell = null;
      for (let lc__state = { l: fargs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const na: NamedArgExpr = lc.ptr_value;
        if ((na as any as Node).type === T_NamedArgExpr) {
          na.argnumber = best_candidate.argnumbers[i];
        }
        i++;
      }
    }
    ftup = SearchSysCache1(PROCOID, ObjectIdGetDatum(best_candidate.oid));
    if (ftup === null) { // should not happen
      throw elog(21, $c, 1813, 'func_get_detail')("cache lookup failed for function %u", best_candidate.oid);
    }
    pform = FormData_pg_proc.of(GETSTRUCT(ftup));
    rettype[0] = pform.prorettype;
    retset[0] = pform.proretset;
    vatype[0] = pform.provariadic;
    // fetch default args if caller wants 'em
    if (argdefaults !== null && best_candidate.ndargs > 0) {
      let proargdefaults: Datum = 0;
      let str: Ptr = null;
      let defaults: List = null;
      // shouldn't happen, FuncnameGetCandidates messed up
      if (best_candidate.ndargs > pform.pronargdefaults) {
        throw elog(21, $c, 1828, 'func_get_detail')("not enough default arguments");
      }
      proargdefaults = SysCacheGetAttrNotNull(PROCOID, ftup, Anum_pg_proc_proargdefaults);
      str = text_to_cstring(DatumGetPointer(proargdefaults));
      defaults = stringToNode(str);
      pfree(str);
      // Delete any unused defaults from the returned list
      if (best_candidate.argnumbers !== null) {
        // This is a bit tricky in named notation, since the supplied
        // arguments could replace any subset of the defaults.  We
        // work by making a bitmapset of the argnumbers of defaulted
        // arguments, then scanning the defaults list and selecting
        // the needed items.  (This assumes that defaulted arguments
        // should be supplied in their positional order.)
        let defargnumbers: Bitmapset = null;
        let firstdefarg: Arr<number> = null;
        let newdefaults: List = null;
        let lc: ListCell = null;
        let i: number = 0;
        defargnumbers = null;
        firstdefarg = subArr(best_candidate.argnumbers, best_candidate.nargs - best_candidate.ndargs);
        for (i = 0; i < best_candidate.ndargs; i++) {
          defargnumbers = bms_add_member(defargnumbers, firstdefarg[i]);
        }
        newdefaults = null;
        i = best_candidate.nominalnargs - pform.pronargdefaults;
        for (let lc__state = { l: defaults, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          if (bms_is_member(i, defargnumbers)) {
            newdefaults = lappend(newdefaults, lc.ptr_value);
          }
          i++;
        }
        bms_free(defargnumbers);
        argdefaults[0] = newdefaults;
      } else {
        // Defaults for positional notation are lots easier; just
        // remove any unwanted ones from the front.
        let ndelete: number = 0;
        ndelete = list_length(defaults) - best_candidate.ndargs;
        if (ndelete > 0) {
          defaults = list_delete_first_n(defaults, ndelete);
        }
        argdefaults[0] = defaults;
      }
    }
    switch (pform.prokind) {
      case PROKIND_AGGREGATE:
        result = FUNCDETAIL_AGGREGATE;
        break;
      case PROKIND_FUNCTION:
        result = FUNCDETAIL_NORMAL;
        break;
      case PROKIND_PROCEDURE:
        result = FUNCDETAIL_PROCEDURE;
        break;
      case PROKIND_WINDOW:
        result = FUNCDETAIL_WINDOWFUNC;
        break;
      default:
        throw elog(21, $c, 1900, 'func_get_detail')("unrecognized prokind: %c", pform.prokind);
        result = FUNCDETAIL_NORMAL; // keep compiler quiet
        break;
    }
    ReleaseSysCache(ftup);
    return result;
  }
  return FUNCDETAIL_NOTFOUND;
}

/**
 * unify_hypothetical_args()
 *
 * Ensure that each hypothetical direct argument of a hypothetical-set
 * aggregate has the same type as the corresponding aggregated argument.
 * Modify the expressions in the fargs list, if necessary, and update
 * actual_arg_types[].
 *
 * If the agg declared its args non-ANY (even ANYELEMENT), we need only a
 * sanity check that the declared types match; make_fn_arguments will coerce
 * the actual arguments to match the declared ones.  But if the declaration
 * is ANY, nothing will happen in make_fn_arguments, so we need to fix any
 * mismatch here.  We use the same type resolution logic as UNION etc.
 */
export function unify_hypothetical_args(pstate: ParseState, fargs: List, numAggregatedArgs: number, actual_arg_types: Arr<Oid>, declared_arg_types: Arr<Oid>): void {
  let numDirectArgs: number = 0;
  let numNonHypotheticalArgs: number = 0;
  let hargpos: number = 0;
  numDirectArgs = list_length(fargs) - numAggregatedArgs;
  numNonHypotheticalArgs = numDirectArgs - numAggregatedArgs;
  // safety check (should only trigger with a misdeclared agg)
  if (numNonHypotheticalArgs < 0) {
    throw elog(21, $c, 1942, 'unify_hypothetical_args')("incorrect number of arguments to hypothetical-set aggregate");
  }
  // Check each hypothetical arg and corresponding aggregated arg
  for (hargpos = numNonHypotheticalArgs; hargpos < numDirectArgs; hargpos++) {
    const aargpos: number = numDirectArgs + (hargpos - numNonHypotheticalArgs);
    const harg: ListCell = list_nth_cell(fargs, hargpos);
    const aarg: ListCell = list_nth_cell(fargs, aargpos);
    let commontype: Oid = 0;
    let commontypmod: number = 0;
    // A mismatch means AggregateCreate didn't check properly ...
    if (declared_arg_types[hargpos] !== declared_arg_types[aargpos]) {
      throw elog(21, $c, 1955, 'unify_hypothetical_args')("hypothetical-set aggregate has inconsistent declared argument types");
    }
    // No need to unify if make_fn_arguments will coerce
    if (declared_arg_types[hargpos] !== ANYOID) {
      continue;
    }
    // Select common type, giving preference to the aggregated argument's
    // type (we'd rather coerce the direct argument once than coerce all
    // the aggregated values).
    commontype = select_common_type(pstate, list_make2_impl(T_List, list_make_ptr_cell(aarg.ptr_value), list_make_ptr_cell(harg.ptr_value)), $("WITHIN GROUP"), null);
    commontypmod = select_common_typmod(pstate, list_make2_impl(T_List, list_make_ptr_cell(aarg.ptr_value), list_make_ptr_cell(harg.ptr_value)), commontype);
    // Perform the coercions.  We don't need to worry about NamedArgExprs
    // here because they aren't supported with aggregates.
    harg.ptr_value = coerce_type(pstate, harg.ptr_value, actual_arg_types[hargpos], commontype, commontypmod, COERCION_IMPLICIT, COERCE_IMPLICIT_CAST, -1);
    actual_arg_types[hargpos] = commontype;
    aarg.ptr_value = coerce_type(pstate, aarg.ptr_value, actual_arg_types[aargpos], commontype, commontypmod, COERCION_IMPLICIT, COERCE_IMPLICIT_CAST, -1);
    actual_arg_types[aargpos] = commontype;
  }
}

/**
 * make_fn_arguments()
 *
 * Given the actual argument expressions for a function, and the desired
 * input types for the function, add any necessary typecasting to the
 * expression tree.  Caller should already have verified that casting is
 * allowed.
 *
 * Caution: given argument list is modified in-place.
 *
 * As with coerce_type, pstate may be NULL if no special unknown-Param
 * processing is wanted.
 */
export function make_fn_arguments(pstate: ParseState, fargs: List, actual_arg_types: Arr<Oid>, declared_arg_types: Arr<Oid>): void {
  let current_fargs: ListCell = null;
  let i: number = 0;
  for (let current_fargs__state = { l: fargs, i: 0 } as ForEachState; current_fargs__state.l !== null && current_fargs__state.i < current_fargs__state.l.length ? (current_fargs = ListCell.at(current_fargs__state.l.elements, current_fargs__state.i), 1) : (current_fargs = null, 0); current_fargs__state.i++) {
    // types don't match? then force coercion using a function call...
    if (actual_arg_types[i] !== declared_arg_types[i]) {
      let node: Node = current_fargs.ptr_value;
      // If arg is a NamedArgExpr, coerce its input expr instead --- we
      // want the NamedArgExpr to stay at the top level of the list.
      if (node.type === T_NamedArgExpr) {
        const na: NamedArgExpr = node as any as NamedArgExpr;
        node = coerce_type(pstate, na.arg as any as Node, actual_arg_types[i], declared_arg_types[i], -1, COERCION_IMPLICIT, COERCE_IMPLICIT_CAST, -1);
        na.arg = node as any as Expr;
      } else {
        node = coerce_type(pstate, node, actual_arg_types[i], declared_arg_types[i], -1, COERCION_IMPLICIT, COERCE_IMPLICIT_CAST, -1);
        current_fargs.ptr_value = node;
      }
    }
    i++;
  }
}

/**
 * FuncNameAsType -
 *   convenience routine to see if a function name matches a type name
 *
 * Returns the OID of the matching type, or InvalidOid if none.  We ignore
 * shell types and complex types.
 */
export function FuncNameAsType(funcname: List): Oid {
  let result: Oid = 0;
  let typtup: HeapTupleData = null;
  // temp_ok=false protects the <refsect1 id="sql-createfunction-security">
  // contract for writing SECURITY DEFINER functions safely.
  typtup = LookupTypeNameExtended(null, makeTypeNameFromNameList(funcname), null, false, false);
  if (typtup === null) {
    return InvalidOid;
  }
  if (FormData_pg_type.of(GETSTRUCT(typtup)).typisdefined && typeTypeRelid(typtup) === 0) {
    result = typeTypeId(typtup);
  } else {
    result = InvalidOid;
  }
  ReleaseSysCache(typtup);
  return result;
}

/**
 * ParseComplexProjection -
 *   handles function calls with a single argument that is of complex type.
 *   If the function call is actually a column projection, return a suitably
 *   transformed expression tree.  If not, return NULL.
 */
export function ParseComplexProjection(pstate: ParseState, funcname: Ptr, first_arg: Node, location: number): Node {
  let tupdesc: TupleDescData = null;
  let i: number = 0;
  // Special case for whole-row Vars so that we can resolve (foo.*).bar even
  // when foo is a reference to a subselect, join, or RECORD function. A
  // bonus is that we avoid generating an unnecessary FieldSelect; our
  // result can omit the whole-row Var and just be a Var for the selected
  // field.
  //
  // This case could be handled by expandRecordVariable, but it's more
  // efficient to do it this way when possible.
  if (first_arg.type === T_Var && (first_arg as any as Var).varattno === InvalidAttrNumber) {
    let nsitem: ParseNamespaceItem = null;
    nsitem = GetNSItemByVar(pstate, first_arg as any as Var);
    // Return a Var if funcname matches a column, else NULL
    return scanNSItemForColumn(pstate, nsitem, (first_arg as any as Var).varlevelsup | 0, funcname, location);
  }
  // Else do it the hard way with get_expr_result_tupdesc().
  //
  // If it's a Var of type RECORD, we have to work even harder: we have to
  // find what the Var refers to, and pass that to get_expr_result_tupdesc.
  // That task is handled by expandRecordVariable().
  if (first_arg.type === T_Var && (first_arg as any as Var).vartype === RECORDOID) {
    tupdesc = expandRecordVariable(pstate, first_arg as any as Var, 0);
  } else {
    tupdesc = get_expr_result_tupdesc(first_arg, true);
  }
  if (tupdesc === null) {
    return null; // unresolvable RECORD type
  }
  for (i = 0; i < tupdesc.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    if (strcmp(funcname, att.attname.data) === 0 && !att.attisdropped) {
      // Success, so generate a FieldSelect expression
      const fselect: FieldSelect = makeNode(FieldSelect, T_FieldSelect);
      fselect.arg = first_arg as any as Expr;
      fselect.fieldnum = toInt16(i + 1);
      fselect.resulttype = att.atttypid;
      fselect.resulttypmod = att.atttypmod;
      // save attribute's collation for parse_collate.c
      fselect.resultcollid = att.attcollation;
      return fselect as any as Node;
    }
  }
  return null; // funcname does not match any column
}

/**
 * funcname_signature_string
 *   Build a string representing a function name, including arg types.
 *   The result is something like "foo(integer)".
 *
 * If argnames isn't NIL, it is a list of C strings representing the actual
 * arg names for the last N arguments.  This must be considered part of the
 * function signature too, when dealing with named-notation function calls.
 *
 * This is typically used in the construction of function-not-found error
 * messages.
 */
export function funcname_signature_string(funcname: Ptr, nargs: number, argnames: List, argtypes: Arr<Oid>): Ptr {
  let numposargs: number = 0;
  let lc: ListCell = null;
  let i: number = 0;
  const argbuf = new StringInfoData();
  initStringInfo(argbuf);
  appendStringInfo(argbuf, "%s(", funcname);
  numposargs = nargs - list_length(argnames);
  lc = list_head(argnames);
  for (i = 0; i < nargs; i++) {
    if (i) {
      appendStringInfoString(argbuf, $(", "));
    }
    if (i >= numposargs) {
      appendStringInfo(argbuf, "%s => ", lc.ptr_value);
      lc = lnext(argnames, lc);
    }
    appendStringInfoString(argbuf, format_type_be(argtypes[i]));
  }
  appendStringInfoChar(argbuf, 41 /* ')' */);
  return argbuf.data; // return palloc'd string buffer
}

/**
 * func_signature_string
 *   As above, but function name is passed as a qualified name list.
 */
export function func_signature_string(funcname: List, nargs: number, argnames: List, argtypes: Arr<Oid>): Ptr {
  return funcname_signature_string(NameListToString(funcname), nargs, argnames, argtypes);
}

/**
 * LookupFuncNameInternal
 *   Workhorse for LookupFuncName/LookupFuncWithArgs
 *
 * In an error situation, e.g. can't find the function, then we return
 * InvalidOid and set *lookupError to indicate what went wrong.
 *
 * Possible errors:
 * FUNCLOOKUP_NOSUCHFUNC: we can't find a function of this name.
 * FUNCLOOKUP_AMBIGUOUS: more than one function matches.
 */
export function LookupFuncNameInternal(objtype: ObjectType, funcname: List, nargs: number, argtypes: Arr<Oid>, include_out_arguments: boolean, missing_ok: boolean, lookupError: Arr<number>): Oid {
  let result: Oid = InvalidOid;
  let clist: _FuncCandidateList = null;
  const fgc_flags = [0];
  // NULL argtypes allowed for nullary functions only
  // Always set *lookupError, to forestall uninitialized-variable warnings
  lookupError[0] = FUNCLOOKUP_NOSUCHFUNC;
  // Get list of candidate objects
  clist = FuncnameGetCandidates(funcname, nargs, null, false, false, include_out_arguments, missing_ok, fgc_flags);
  // Scan list for a match to the arg types (if specified) and the objtype
  for (; clist !== null; clist = clist.next) {
    // Check arg type match, if specified
    if (nargs >= 0) {
      // if nargs==0, argtypes can be null; don't pass that to memcmp
      if (nargs > 0 && compareAs(argtypes, "u32", clist.args, "u32", nargs * 4) !== 0) {
        continue;
      }
    }
    // Check for duplicates reported by FuncnameGetCandidates
    if (clist.oid === 0) {
      lookupError[0] = FUNCLOOKUP_AMBIGUOUS;
      return InvalidOid;
    }
    // Check objtype match, if specified
    switch (objtype) {
      case OBJECT_FUNCTION:
      case OBJECT_AGGREGATE:
        // Ignore procedures
        if (get_func_prokind(clist.oid) === PROKIND_PROCEDURE) {
          continue;
        }
        break;
      case OBJECT_PROCEDURE:
        // Ignore non-procedures
        if (get_func_prokind(clist.oid) !== PROKIND_PROCEDURE) {
          continue;
        }
        break;
      case OBJECT_ROUTINE:
        // no restriction
        break;
      default:
    }
    // Check for multiple matches
    if (result !== 0) {
      lookupError[0] = FUNCLOOKUP_AMBIGUOUS;
      return InvalidOid;
    }
    // OK, we have a candidate
    result = clist.oid;
  }
  return result;
}

/**
 * LookupFuncName
 *
 * Given a possibly-qualified function name and optionally a set of argument
 * types, look up the function.  Pass nargs == -1 to indicate that the number
 * and types of the arguments are unspecified (this is NOT the same as
 * specifying that there are no arguments).
 *
 * If the function name is not schema-qualified, it is sought in the current
 * namespace search path.
 *
 * If the function is not found, we return InvalidOid if missing_ok is true,
 * else raise an error.
 *
 * If nargs == -1 and multiple functions are found matching this function name
 * we will raise an ambiguous-function error, regardless of what missing_ok is
 * set to.
 *
 * Only functions will be found; procedures will be ignored even if they
 * match the name and argument types.  (However, we don't trouble to reject
 * aggregates or window functions here.)
 */
export function LookupFuncName(funcname: List, nargs: number, argtypes: Arr<Oid>, missing_ok: boolean): Oid {
  let funcoid: Oid = 0;
  const lookupError = [0];
  funcoid = LookupFuncNameInternal(OBJECT_FUNCTION, funcname, nargs, argtypes, false, missing_ok, lookupError);
  if (funcoid !== 0) {
    return funcoid;
  }
  switch (lookupError[0]) {
    case FUNCLOOKUP_NOSUCHFUNC:
      // Let the caller deal with it when missing_ok is true
      if (missing_ok) {
        return InvalidOid;
      }
      if (nargs < 0) {
        throw ereport(21, $c, 2352, 'LookupFuncName')(errcode(52461700), errmsg("could not find a function named \"%s\"", NameListToString(funcname)));
      } else {
        throw ereport(21, $c, 2357, 'LookupFuncName')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(funcname, nargs, null, argtypes)));
      }
      break;
    case FUNCLOOKUP_AMBIGUOUS:
      // Raise an error regardless of missing_ok
      throw ereport(21, $c, 2366, 'LookupFuncName')(errcode(84439172), errmsg("function name \"%s\" is not unique", NameListToString(funcname)), errhint("Specify the argument list to select the function unambiguously."));
      break;
  }
  return InvalidOid; // Keep compiler quiet
}

/**
 * LookupFuncWithArgs
 *
 * Like LookupFuncName, but the argument types are specified by an
 * ObjectWithArgs node.  Also, this function can check whether the result is a
 * function, procedure, or aggregate, based on the objtype argument.  Pass
 * OBJECT_ROUTINE to accept any of them.
 *
 * For historical reasons, we also accept aggregates when looking for a
 * function.
 *
 * When missing_ok is true we don't generate any error for missing objects and
 * return InvalidOid.  Other types of errors can still be raised, regardless
 * of the value of missing_ok.
 */
export function LookupFuncWithArgs(objtype: ObjectType, func: ObjectWithArgs, missing_ok: boolean): Oid {
  let argcount: number = 0;
  let nargs: number = 0;
  let i: number = 0;
  let args_item: ListCell = null;
  let oid: Oid = 0;
  const lookupError = [0];
  argcount = list_length(func.objargs);
  if (argcount > FUNC_MAX_ARGS) {
    if (objtype === OBJECT_PROCEDURE) {
      throw ereport(21, $c, 2412, 'LookupFuncWithArgs')(errcode(50856197), errmsg_plural($("procedures cannot have more than %d argument"), $("procedures cannot have more than %d arguments"), 100, 100));
    } else {
      throw ereport(21, $c, 2419, 'LookupFuncWithArgs')(errcode(50856197), errmsg_plural($("functions cannot have more than %d argument"), $("functions cannot have more than %d arguments"), 100, 100));
    }
  }
  // First, perform a lookup considering only input arguments (traditional
  // Postgres rules).
  i = 0;
  const argoids = padArray(new Uint32Array(100), [0]);
  for (let args_item__state = { l: func.objargs, i: 0 } as ForEachState; args_item__state.l !== null && args_item__state.i < args_item__state.l.length ? (args_item = ListCell.at(args_item__state.l.elements, args_item__state.i), 1) : (args_item = null, 0); args_item__state.i++) {
    const t: TypeName = args_item.ptr_value;
    argoids[i] = LookupTypeNameOid(null, t, missing_ok);
    if (argoids[i] === 0) {
      return InvalidOid; // missing_ok must be true
    }
    i++;
  }
  // Set nargs for LookupFuncNameInternal. It expects -1 to mean no args
  // were specified.
  nargs = func.args_unspecified ? -1 : argcount;
  // In args_unspecified mode, also tell LookupFuncNameInternal to consider
  // the object type, since there seems no reason not to.  However, if we
  // have an argument list, disable the objtype check, because we'd rather
  // complain about "object is of wrong type" than "object doesn't exist".
  // (Note that with args, FuncnameGetCandidates will have ensured there's
  // only one argtype match, so we're not risking an ambiguity failure via
  // this choice.)
  oid = LookupFuncNameInternal(func.args_unspecified ? objtype : OBJECT_ROUTINE, func.objname, nargs, argoids, false, missing_ok, lookupError);
  // If PROCEDURE or ROUTINE was specified, and we have an argument list
  // that contains no parameter mode markers, and we didn't already discover
  // that there's ambiguity, perform a lookup considering all arguments.
  // (Note: for a zero-argument procedure, or in args_unspecified mode, the
  // normal lookup is sufficient; so it's OK to require non-NIL objfuncargs
  // to perform this lookup.)
  if ((objtype === OBJECT_PROCEDURE || objtype === OBJECT_ROUTINE) && func.objfuncargs !== null && lookupError[0] !== FUNCLOOKUP_AMBIGUOUS) {
    let have_param_mode: boolean = false;
    // Check for non-default parameter mode markers.  If there are any,
    // then the command does not conform to SQL-spec syntax, so we may
    // assume that the traditional Postgres lookup method of considering
    // only input parameters is sufficient.  (Note that because the spec
    // doesn't have OUT arguments for functions, we also don't need this
    // hack in FUNCTION or AGGREGATE mode.)
    for (let args_item__state = { l: func.objfuncargs, i: 0 } as ForEachState; args_item__state.l !== null && args_item__state.i < args_item__state.l.length ? (args_item = ListCell.at(args_item__state.l.elements, args_item__state.i), 1) : (args_item = null, 0); args_item__state.i++) {
      const fp: FunctionParameter = args_item.ptr_value;
      if (fp.mode !== FUNC_PARAM_DEFAULT) {
        have_param_mode = true;
        break;
      }
    }
    if (!have_param_mode) {
      let poid: Oid = 0;
      // Without mode marks, objargs surely includes all params
      // For objtype == OBJECT_PROCEDURE, we can ignore non-procedures
      poid = LookupFuncNameInternal(objtype, func.objname, argcount, argoids, true, missing_ok, lookupError);
      // Combine results, handling ambiguity
      if (poid !== 0) {
        if (oid !== 0 && oid !== poid) {
          // oops, we got hits both ways, on different objects
          oid = InvalidOid;
          lookupError[0] = FUNCLOOKUP_AMBIGUOUS;
        } else {
          oid = poid;
        }
      } else if (lookupError[0] === FUNCLOOKUP_AMBIGUOUS) {
        oid = InvalidOid;
      }
    }
  }
  if (oid !== 0) {
    // Even if we found the function, perform validation that the objtype
    // matches the prokind of the found function.  For historical reasons
    // we allow the objtype of FUNCTION to include aggregates and window
    // functions; but we draw the line if the object is a procedure.  That
    // is a new enough feature that this historical rule does not apply.
    //
    // (This check is partially redundant with the objtype check in
    // LookupFuncNameInternal; but not entirely, since we often don't tell
    // LookupFuncNameInternal to apply that check at all.)
    switch (objtype) {
      case OBJECT_FUNCTION:
        // Only complain if it's a procedure.
        if (get_func_prokind(oid) === PROKIND_PROCEDURE) {
          throw ereport(21, $c, 2543, 'LookupFuncWithArgs')(errcode(151027844), errmsg("%s is not a function", func_signature_string(func.objname, argcount, null, argoids)));
        }
        break;
      case OBJECT_PROCEDURE:
        // Reject if found object is not a procedure.
        if (get_func_prokind(oid) !== PROKIND_PROCEDURE) {
          throw ereport(21, $c, 2553, 'LookupFuncWithArgs')(errcode(151027844), errmsg("%s is not a procedure", func_signature_string(func.objname, argcount, null, argoids)));
        }
        break;
      case OBJECT_AGGREGATE:
        // Reject if found object is not an aggregate.
        if (get_func_prokind(oid) !== PROKIND_AGGREGATE) {
          throw ereport(21, $c, 2563, 'LookupFuncWithArgs')(errcode(151027844), errmsg("function %s is not an aggregate", func_signature_string(func.objname, argcount, null, argoids)));
        }
        break;
      default:
        // OBJECT_ROUTINE accepts anything.
        break;
    }
    return oid; // All good
  } else {
    // Deal with cases where the lookup failed
    switch (lookupError[0]) {
      case FUNCLOOKUP_NOSUCHFUNC:
        // Suppress no-such-func errors when missing_ok is true
        if (missing_ok) {
          break;
        }
        switch (objtype) {
          case OBJECT_PROCEDURE:
            if (func.args_unspecified) {
              throw ereport(21, $c, 2591, 'LookupFuncWithArgs')(errcode(52461700), errmsg("could not find a procedure named \"%s\"", NameListToString(func.objname)));
            } else {
              throw ereport(21, $c, 2596, 'LookupFuncWithArgs')(errcode(52461700), errmsg("procedure %s does not exist", func_signature_string(func.objname, argcount, null, argoids)));
            }
            break;
          case OBJECT_AGGREGATE:
            if (func.args_unspecified) {
              throw ereport(21, $c, 2605, 'LookupFuncWithArgs')(errcode(52461700), errmsg("could not find an aggregate named \"%s\"", NameListToString(func.objname)));
            } else if (argcount === 0) {
              throw ereport(21, $c, 2610, 'LookupFuncWithArgs')(errcode(52461700), errmsg("aggregate %s(*) does not exist", NameListToString(func.objname)));
            } else {
              throw ereport(21, $c, 2615, 'LookupFuncWithArgs')(errcode(52461700), errmsg("aggregate %s does not exist", func_signature_string(func.objname, argcount, null, argoids)));
            }
            break;
          default:
            // FUNCTION and ROUTINE
            if (func.args_unspecified) {
              throw ereport(21, $c, 2625, 'LookupFuncWithArgs')(errcode(52461700), errmsg("could not find a function named \"%s\"", NameListToString(func.objname)));
            } else {
              throw ereport(21, $c, 2630, 'LookupFuncWithArgs')(errcode(52461700), errmsg("function %s does not exist", func_signature_string(func.objname, argcount, null, argoids)));
            }
            break;
        }
        break;
      case FUNCLOOKUP_AMBIGUOUS:
        switch (objtype) {
          case OBJECT_FUNCTION:
            throw ereport(21, $c, 2643, 'LookupFuncWithArgs')(errcode(84439172), errmsg("function name \"%s\" is not unique", NameListToString(func.objname)), func.args_unspecified ? errhint("Specify the argument list to select the function unambiguously.") : 0);
            break;
          case OBJECT_PROCEDURE:
            throw ereport(21, $c, 2651, 'LookupFuncWithArgs')(errcode(84439172), errmsg("procedure name \"%s\" is not unique", NameListToString(func.objname)), func.args_unspecified ? errhint("Specify the argument list to select the procedure unambiguously.") : 0);
            break;
          case OBJECT_AGGREGATE:
            throw ereport(21, $c, 2659, 'LookupFuncWithArgs')(errcode(84439172), errmsg("aggregate name \"%s\" is not unique", NameListToString(func.objname)), func.args_unspecified ? errhint("Specify the argument list to select the aggregate unambiguously.") : 0);
            break;
          case OBJECT_ROUTINE:
            throw ereport(21, $c, 2667, 'LookupFuncWithArgs')(errcode(84439172), errmsg("routine name \"%s\" is not unique", NameListToString(func.objname)), func.args_unspecified ? errhint("Specify the argument list to select the routine unambiguously.") : 0);
            break;
          default: // Disallowed by Assert above
            break;
        }
        break;
    }
    return InvalidOid;
  }
}

/**
 * check_srf_call_placement
 *   Verify that a set-returning function is called in a valid place,
 *   and throw a nice error if not.
 *
 * A side-effect is to set pstate->p_hasTargetSRFs true if appropriate.
 *
 * last_srf should be a copy of pstate->p_last_srf from just before we
 * started transforming the function's arguments.  This allows detection
 * of whether the SRF's arguments contain any SRFs.
 */
export function check_srf_call_placement(pstate: ParseState, last_srf: Node, location: number): void {
  let err: Ptr = null;
  let errkind: boolean = false;
  // Check to see if the set-returning function is in an invalid place
  // within the query.  Basically, we don't allow SRFs anywhere except in
  // the targetlist (which includes GROUP BY/ORDER BY expressions), VALUES,
  // and functions in FROM.
  //
  // For brevity we support two schemes for reporting an error here: set
  // "err" to a custom message, or set "errkind" true if the error context
  // is sufficiently identified by what ParseExprKindName will return, *and*
  // what it will return is just a SQL keyword.  (Otherwise, use a custom
  // message to avoid creating translation problems.)
  err = null;
  errkind = false;
  switch (pstate.p_expr_kind) {
    case EXPR_KIND_NONE: // can't happen
      break;
    case EXPR_KIND_OTHER:
      // Accept SRF here; caller must throw error if wanted
      break;
    case EXPR_KIND_JOIN_ON:
    case EXPR_KIND_JOIN_USING:
      err = $("set-returning functions are not allowed in JOIN conditions");
      break;
    case EXPR_KIND_FROM_SUBSELECT:
      // can't get here, but just in case, throw an error
      errkind = true;
      break;
    case EXPR_KIND_FROM_FUNCTION:
      // okay, but we don't allow nested SRFs here
      // errmsg is chosen to match transformRangeFunction()
      // errposition should point to the inner SRF
      if (pstate.p_last_srf !== last_srf) {
        throw ereport(21, $c, 2738, 'check_srf_call_placement')(errcode(1088), errmsg("set-returning functions must appear at top level of FROM"), parser_errposition(pstate, exprLocation(pstate.p_last_srf)));
      }
      break;
    case EXPR_KIND_WHERE:
      errkind = true;
      break;
    case EXPR_KIND_POLICY:
      err = $("set-returning functions are not allowed in policy expressions");
      break;
    case EXPR_KIND_HAVING:
      errkind = true;
      break;
    case EXPR_KIND_FILTER:
      errkind = true;
      break;
    case EXPR_KIND_WINDOW_PARTITION:
    case EXPR_KIND_WINDOW_ORDER:
    case EXPR_KIND_WINDOW_FRAME_RANGE:
    case EXPR_KIND_WINDOW_FRAME_ROWS:
    case EXPR_KIND_WINDOW_FRAME_GROUPS:
      err = $("set-returning functions are not allowed in window definitions");
      break;
    case EXPR_KIND_SELECT_TARGET:
    case EXPR_KIND_INSERT_TARGET:
      // okay
      pstate.p_hasTargetSRFs = true;
      break;
    case EXPR_KIND_UPDATE_SOURCE:
    case EXPR_KIND_UPDATE_TARGET:
      // disallowed because it would be ambiguous what to do
      errkind = true;
      break;
    case EXPR_KIND_GROUP_BY:
    case EXPR_KIND_ORDER_BY:
      // okay
      pstate.p_hasTargetSRFs = true;
      break;
    case EXPR_KIND_DISTINCT_ON:
      // okay
      pstate.p_hasTargetSRFs = true;
      break;
    case EXPR_KIND_LIMIT:
    case EXPR_KIND_OFFSET:
      errkind = true;
      break;
    case EXPR_KIND_RETURNING:
    case EXPR_KIND_MERGE_RETURNING:
      errkind = true;
      break;
    case EXPR_KIND_VALUES:
      // SRFs are presently not supported by nodeValuesscan.c
      errkind = true;
      break;
    case EXPR_KIND_VALUES_SINGLE:
      // okay, since we process this like a SELECT tlist
      pstate.p_hasTargetSRFs = true;
      break;
    case EXPR_KIND_MERGE_WHEN:
      err = $("set-returning functions are not allowed in MERGE WHEN conditions");
      break;
    case EXPR_KIND_CHECK_CONSTRAINT:
    case EXPR_KIND_DOMAIN_CHECK:
      err = $("set-returning functions are not allowed in check constraints");
      break;
    case EXPR_KIND_COLUMN_DEFAULT:
    case EXPR_KIND_FUNCTION_DEFAULT:
      err = $("set-returning functions are not allowed in DEFAULT expressions");
      break;
    case EXPR_KIND_INDEX_EXPRESSION:
      err = $("set-returning functions are not allowed in index expressions");
      break;
    case EXPR_KIND_INDEX_PREDICATE:
      err = $("set-returning functions are not allowed in index predicates");
      break;
    case EXPR_KIND_STATS_EXPRESSION:
      err = $("set-returning functions are not allowed in statistics expressions");
      break;
    case EXPR_KIND_ALTER_COL_TRANSFORM:
      err = $("set-returning functions are not allowed in transform expressions");
      break;
    case EXPR_KIND_EXECUTE_PARAMETER:
      err = $("set-returning functions are not allowed in EXECUTE parameters");
      break;
    case EXPR_KIND_TRIGGER_WHEN:
      err = $("set-returning functions are not allowed in trigger WHEN conditions");
      break;
    case EXPR_KIND_PARTITION_BOUND:
      err = $("set-returning functions are not allowed in partition bound");
      break;
    case EXPR_KIND_PARTITION_EXPRESSION:
      err = $("set-returning functions are not allowed in partition key expressions");
      break;
    case EXPR_KIND_CALL_ARGUMENT:
      err = $("set-returning functions are not allowed in CALL arguments");
      break;
    case EXPR_KIND_COPY_WHERE:
      err = $("set-returning functions are not allowed in COPY FROM WHERE conditions");
      break;
    case EXPR_KIND_GENERATED_COLUMN:
      err = $("set-returning functions are not allowed in column generation expressions");
      break;
    case EXPR_KIND_CYCLE_MARK:
      errkind = true;
      break;
  }
  // There is intentionally no default: case here, so that the
  // compiler will warn if we add a new ParseExprKind without
  // extending this switch.  If we do see an unrecognized value at
  // runtime, the behavior will be the same as for EXPR_KIND_OTHER,
  // which is sane anyway.
  if (err) {
    throw ereport(21, $c, 2855, 'check_srf_call_placement')(errcode(1088), errmsg_internal("%s", err), parser_errposition(pstate, location));
  }
  if (errkind) {
    throw ereport(21, $c, 2860, 'check_srf_call_placement')(errcode(1088), errmsg("set-returning functions are not allowed in %s", ParseExprKindName(pstate.p_expr_kind)), parser_errposition(pstate, location));
  }
  // translator: %s is name of a SQL construct, eg GROUP BY
}
