// jsonbsubs.c
//   Subscripting support functions for jsonb.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/jsonbsubs.c
import { lappend } from '../../nodes/list.ts';
import { exprLocation, exprType } from '../../nodes/nodeFuncs.ts';
import { can_coerce_type, coerce_type } from '../../parser/parse_coerce.ts';
import { transformExpr } from '../../parser/parse_expr.ts';
import { parser_errposition } from '../../parser/parse_node.ts';
import { format_type_be } from './format_type.ts';
import { int4out } from './int.ts';
import { JsonbToJsonbValue, JsonbValueToJsonb } from './jsonb_util.ts';
import { jsonb_get_element, jsonb_set_element } from './jsonfuncs.ts';
import { cstring_to_text } from './varlena.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll } from '../fmgr/fmgr.ts';
import { INT4OID, JSONBOID, TEXTOID, UNKNOWNOID } from '../../../include/catalog/pg_type_d.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { COERCE_IMPLICIT_CAST, COERCION_IMPLICIT } from '../../../include/nodes/primnodes.ts';
import { SubscriptRoutines } from '../../../include/nodes/subscripting.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { JsonbValue, jbvArray, jbvNull, jbvObject } from '../../../include/utils/jsonb.ts';
import { DatumGetJsonbP } from '../../../include/utils/jsonb.inline.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, allocOf, arrAt, elemAt, memOf, offOf, ptrTo, rawOf, struct, subArr } from '../../../runtime/c.ts';
import { DatumGetCString } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import type { ExprEvalStep, SubscriptExecSteps, SubscriptingRefState } from '../../../include/executor/execExpr.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ExprContext, ExprState } from '../../../include/nodes/execnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { A_Indices } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { SubscriptingRef } from '../../../include/nodes/primnodes.ts';
import type { ParseState } from '../../../include/parser/parse_node.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { Jsonb } from '../../../include/utils/jsonb.ts';

/** SubscriptingRefState.workspace for jsonb subscripting execution */
export class JsonbSubWorkspace extends Struct {
  /** jsonb root is expected to be an array */
  expectArray: boolean = false;
  indexOid: Arr<Oid> = null;
  /** Subscript values in Datum format */
  index: Arr<Datum> = null;
  $copy(s: any): void { this.expectArray = s.expectArray; this.indexOid = s.indexOid; this.index = s.index; }
  $clear(): void { this.expectArray = false; this.indexOid = null; this.index = null; }
  static at(p: JsonbSubWorkspace, i: number): JsonbSubWorkspace { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["expectArray", 0, "bool", 0], ["indexOid", 8, "ptr", 0], ["index", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'jsonbsubs.c';

// SubscriptingRefState.workspace for jsonb subscripting execution

// jsonb root is expected to be an array

// OID of coerced subscript expression, could
// be only integer or text

// Subscript values in Datum format

/**
 * Finish parse analysis of a SubscriptingRef expression for a jsonb.
 *
 * Transform the subscript expressions, coerce them to text,
 * and determine the result type of the SubscriptingRef node.
 */
export function jsonb_subscript_transform(sbsref: SubscriptingRef, indirection: List, pstate: ParseState, isSlice: boolean, isAssignment: boolean): void {
  let upperIndexpr: List = null;
  let idx: ListCell = null;
  // Transform and convert the subscript expressions. Jsonb subscripting
  // does not support slices, look only at the upper index.
  for (let idx__state = { l: indirection, i: 0 } as ForEachState; idx__state.l !== null && idx__state.i < idx__state.l.length ? (idx = ListCell.at(idx__state.l.elements, idx__state.i), 1) : (idx = null, 0); idx__state.i++) {
    const ai: A_Indices = idx.ptr_value;
    let subExpr: Node = null;
    if (isSlice) {
      const expr: Node = ai.uidx ? ai.uidx : ai.lidx;
      throw ereport(21, $c, 66, 'jsonb_subscript_transform')(errcode(67141764), errmsg("jsonb subscript does not support slices"), parser_errposition(pstate, exprLocation(expr)));
    }
    if (ai.uidx) {
      const subExprType = [InvalidOid];
      let targetType: Oid = UNKNOWNOID;
      subExpr = transformExpr(pstate, ai.uidx, pstate.p_expr_kind);
      subExprType[0] = exprType(subExpr);
      if (subExprType[0] !== UNKNOWNOID) {
        const targets = new Uint32Array([INT4OID, TEXTOID]);
        // Jsonb can handle multiple subscript types, but cases when a
        // subscript could be coerced to multiple target types must be
        // avoided, similar to overloaded functions. It could be
        // possibly extend with jsonpath in the future.
        for (let i: number = 0; i < 2; i++) {
          if (can_coerce_type(1, subExprType, subArr(targets, i), COERCION_IMPLICIT)) {
            // One type has already succeeded, it means there are
            // two coercion targets possible, failure.
            if (targetType !== UNKNOWNOID) {
              throw ereport(21, $c, 99, 'jsonb_subscript_transform')(errcode(67141764), errmsg("subscript type %s is not supported", format_type_be(subExprType[0])), errhint("jsonb subscript must be coercible to only one type, integer or text."), parser_errposition(pstate, exprLocation(subExpr)));
            }
            targetType = targets[i];
          }
        }
        // No suitable types were found, failure.
        if (targetType === UNKNOWNOID) {
          throw ereport(21, $c, 113, 'jsonb_subscript_transform')(errcode(67141764), errmsg("subscript type %s is not supported", format_type_be(subExprType[0])), errhint("jsonb subscript must be coercible to either integer or text."), parser_errposition(pstate, exprLocation(subExpr)));
        }
      } else {
        targetType = TEXTOID;
      }
      // We known from can_coerce_type that coercion will succeed, so
      // coerce_type could be used. Note the implicit coercion context,
      // which is required to handle subscripts of different types,
      // similar to overloaded functions.
      subExpr = coerce_type(pstate, subExpr, subExprType[0], targetType, -1, COERCION_IMPLICIT, COERCE_IMPLICIT_CAST, -1);
      if (subExpr === null) {
        throw ereport(21, $c, 135, 'jsonb_subscript_transform')(errcode(67141764), errmsg("jsonb subscript must have text type"), parser_errposition(pstate, exprLocation(subExpr)));
      }
    } else {
      // Slice with omitted upper bound. Should not happen as we already
      // errored out on slice earlier, but handle this just in case.
      throw ereport(21, $c, 147, 'jsonb_subscript_transform')(errcode(67141764), errmsg("jsonb subscript does not support slices"), parser_errposition(pstate, exprLocation(ai.uidx)));
    }
    upperIndexpr = lappend(upperIndexpr, subExpr);
  }
  // store the transformed lists into the SubscriptingRef node
  sbsref.refupperindexpr = upperIndexpr;
  sbsref.reflowerindexpr = null;
  // Determine the result type of the subscripting operation; always jsonb
  sbsref.refrestype = JSONBOID;
  sbsref.reftypmod = -1;
}

/**
 * During execution, process the subscripts in a SubscriptingRef expression.
 *
 * The subscript expressions are already evaluated in Datum form in the
 * SubscriptingRefState's arrays.  Check and convert them as necessary.
 *
 * If any subscript is NULL, we throw error in assignment cases, or in fetch
 * cases set result to NULL and return false (instructing caller to skip the
 * rest of the SubscriptingRef sequence).
 */
export function jsonb_subscript_check_subscripts(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): boolean {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref_subscript.state;
  const workspace: JsonbSubWorkspace = sbsrefstate.workspace;
  // In case if the first subscript is an integer, the source jsonb is
  // expected to be an array. This information is not used directly, all
  // such cases are handled within corresponding jsonb assign functions. But
  // if the source jsonb is NULL the expected type will be used to construct
  // an empty source.
  if (sbsrefstate.numupper > 0 && sbsrefstate.upperprovided[0] && !sbsrefstate.upperindexnull[0] && workspace.indexOid[0] === INT4OID) {
    workspace.expectArray = true;
  }
  // Process upper subscripts
  for (let i: number = 0; i < sbsrefstate.numupper; i++) {
    if (sbsrefstate.upperprovided[i]) {
      // If any index expr yields NULL, result is NULL or error
      if (sbsrefstate.upperindexnull[i]) {
        if (sbsrefstate.isassignment) {
          throw ereport(21, $c, 203, 'jsonb_subscript_check_subscripts')(errcode(67108994), errmsg("jsonb subscript in assignment must not be null"));
        }
        op.resnull[0] = true;
        return false;
      }
      // For jsonb fetch and assign functions we need to provide path in
      // text format. Convert if it's not already text.
      if (workspace.indexOid[i] === INT4OID) {
        const datum: Datum = sbsrefstate.upperindex[i];
        const cs: Ptr = DatumGetCString(DirectFunctionCall1Coll(int4out, 0, datum));
        workspace.index[i] = cstring_to_text(cs) ?? 0;
      } else {
        workspace.index[i] = sbsrefstate.upperindex[i];
      }
    }
  }
  return true;
}

/**
 * Evaluate SubscriptingRef fetch for a jsonb element.
 *
 * Source container is in step's result variable (it's known not NULL, since
 * we set fetch_strict to true).
 */
export function jsonb_subscript_fetch(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref.state;
  const workspace: JsonbSubWorkspace = sbsrefstate.workspace;
  let jsonbSource: Jsonb = null;
  // Should not get here if source jsonb (or any subscript) is null
  jsonbSource = DatumGetJsonbP(op.resvalue[0]);
  op.resvalue[0] = jsonb_get_element(jsonbSource, workspace.index, sbsrefstate.numupper, op.resnull, false);
}

/**
 * Evaluate SubscriptingRef assignment for a jsonb element assignment.
 *
 * Input container (possibly null) is in result area, replacement value is in
 * SubscriptingRefState's replacevalue/replacenull.
 */
export function jsonb_subscript_assign(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref.state;
  const workspace: JsonbSubWorkspace = sbsrefstate.workspace;
  let jsonbSource: Jsonb = null;
  const replacevalue = new JsonbValue();
  if (sbsrefstate.replacenull) {
    replacevalue.type = jbvNull;
  } else {
    JsonbToJsonbValue(DatumGetJsonbP(sbsrefstate.replacevalue), replacevalue);
  }
  // In case if the input container is null, set up an empty jsonb and
  // proceed with the assignment.
  if (op.resnull[0]) {
    const newSource = new JsonbValue();
    // To avoid any surprising results, set up an empty jsonb array in
    // case of an array is expected (i.e. the first subscript is integer),
    // otherwise jsonb object.
    if (workspace.expectArray) {
      newSource.type = jbvArray;
      newSource.val.array.nElems = 0;
      newSource.val.array.rawScalar = false;
    } else {
      newSource.type = jbvObject;
      newSource.val.object.nPairs = 0;
    }
    jsonbSource = JsonbValueToJsonb(newSource);
    op.resnull[0] = false;
  } else {
    jsonbSource = DatumGetJsonbP(op.resvalue[0]);
  }
  op.resvalue[0] = jsonb_set_element(jsonbSource, workspace.index, sbsrefstate.numupper, replacevalue);
  // The result is never NULL, so no need to change *op->resnull
}

/**
 * Compute old jsonb element value for a SubscriptingRef assignment
 * expression.  Will only be called if the new-value subexpression
 * contains SubscriptingRef or FieldStore.  This is the same as the
 * regular fetch case, except that we have to handle a null jsonb,
 * and the value should be stored into the SubscriptingRefState's
 * prevvalue/prevnull fields.
 */
export function jsonb_subscript_fetch_old(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref.state;
  if (op.resnull[0]) {
    // whole jsonb is null, so any element is too
    sbsrefstate.prevvalue = 0;
    sbsrefstate.prevnull = true;
  } else {
    const jsonbSource: Jsonb = DatumGetJsonbP(op.resvalue[0]);
    sbsrefstate.prevvalue = jsonb_get_element(jsonbSource, sbsrefstate.upperindex, sbsrefstate.numupper, sbsrefstate.prevnull$, false);
  }
}

/**
 * Set up execution state for a jsonb subscript operation. Opposite to the
 * arrays subscription, there is no limit for number of subscripts as jsonb
 * type itself doesn't have nesting limits.
 */
export function jsonb_exec_setup(sbsref: SubscriptingRef, sbsrefstate: SubscriptingRefState, methods: SubscriptExecSteps): void {
  let $tmp: Ptr;
  let workspace: JsonbSubWorkspace = null;
  let lc: ListCell = null;
  const nupper: number = sbsref.refupperindexpr.length;
  let ptr$: Mem = null, ptr = 0;
  // Allocate type-specific workspace with space for per-subscript data
  workspace = allocOf(JsonbSubWorkspace, 24 + nupper * 12);
  workspace.expectArray = false;
  ptr$ = memOf($tmp = rawOf(workspace).$add(24)), ptr = offOf($tmp);
  // This coding assumes sizeof(Datum) >= sizeof(Oid), else we might
  // misalign the indexOid pointer
  workspace.index = arrAt(ptrTo(ptr$, ptr), "datum");
  ptr += nupper * 8;
  workspace.indexOid = arrAt(ptrTo(ptr$, ptr), "u32");
  sbsrefstate.workspace = workspace;
  // Collect subscript data types necessary at execution time
  for (let lc__state = { l: sbsref.refupperindexpr, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Node = lc.ptr_value;
    const i: number = lc__state.i;
    workspace.indexOid[i] = exprType(expr);
  }
  // Pass back pointers to appropriate step execution functions.
  methods.sbs_check_subscripts = jsonb_subscript_check_subscripts;
  methods.sbs_fetch = jsonb_subscript_fetch;
  methods.sbs_assign = jsonb_subscript_assign;
  methods.sbs_fetch_old = jsonb_subscript_fetch_old;
}

/**
 * jsonb_subscript_handler
 *   Subscripting handler for jsonb.
 */
let jsonb_subscript_handler$sbsroutines: SubscriptRoutines = struct(SubscriptRoutines, { transform: jsonb_subscript_transform, exec_setup: jsonb_exec_setup, fetch_strict: true, fetch_leakproof: true, store_leakproof: false });

export function jsonb_subscript_handler(fcinfo: FunctionCallInfoBaseData): Datum {
  // fetch returns NULL for NULL inputs
  // fetch returns NULL for bad subscript
  // ... but assignment throws error
  return jsonb_subscript_handler$sbsroutines ?? 0;
}
