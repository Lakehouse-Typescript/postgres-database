// arraysubs.c
//   Subscripting support functions for arrays.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/arraysubs.c
import { lappend } from '../../nodes/list.ts';
import { makeConst } from '../../nodes/makefuncs.ts';
import { exprLocation, exprType } from '../../nodes/nodeFuncs.ts';
import { coerce_to_target_type } from '../../parser/parse_coerce.ts';
import { transformExpr } from '../../parser/parse_expr.ts';
import { parser_errposition } from '../../parser/parse_node.ts';
import { array_get_element, array_get_slice, array_set_element, array_set_slice, construct_empty_array } from './arrayfuncs.ts';
import { get_typlen, get_typlenbyvalalign } from '../cache/lsyscache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { INT4OID } from '../../../include/catalog/pg_type_d.ts';
import { T_Param, T_SupportRequestModifyInPlace } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST, COERCION_ASSIGNMENT, PARAM_EXTERN } from '../../../include/nodes/primnodes.ts';
import { SubscriptRoutines } from '../../../include/nodes/subscripting.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { MAXDIM } from '../../../include/utils/array.ts';
import { Arr, Datum, Layout, Struct, elemAt, fieldBox, fieldRef, setArr, struct, zeroArr } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Int32GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import type { ExprEvalStep, SubscriptExecSteps, SubscriptingRefState } from '../../../include/executor/execExpr.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ExprContext, ExprState } from '../../../include/nodes/execnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { A_Indices } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Param, SubscriptingRef } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestModifyInPlace } from '../../../include/nodes/supportnodes.ts';
import type { ParseState } from '../../../include/parser/parse_node.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** SubscriptingRefState.workspace for array subscripting execution */
export class ArraySubWorkspace extends Struct {
  /** OID of the array element type */
  refelemtype: Oid = 0;
  /** typlen of array type */
  refattrlength: number = 0;
  /** typlen of the array element type */
  refelemlength$v: number = 0;
  refelemlength$p: Arr<number> = null;
  get refelemlength(): number { const p = this.refelemlength$p; return p === null ? this.refelemlength$v : p[0]; }
  set refelemlength(v: number) { const p = this.refelemlength$p; if (p === null) this.refelemlength$v = v; else p[0] = v; }
  get refelemlength$(): Arr<number> { return (this.refelemlength$p ??= fieldBox(this.refelemlength$v, "i16")); }
  /** is the element type pass-by-value? */
  refelembyval$v: boolean = false;
  refelembyval$p: Arr<boolean> = null;
  get refelembyval(): boolean { const p = this.refelembyval$p; return p === null ? this.refelembyval$v : p[0]; }
  set refelembyval(v: boolean) { const p = this.refelembyval$p; if (p === null) this.refelembyval$v = v; else p[0] = v; }
  get refelembyval$(): Arr<boolean> { return (this.refelembyval$p ??= fieldBox(this.refelembyval$v, "bool")); }
  /** typalign of the element type */
  refelemalign: number = 0;
  upperindex: Arr<number> = new Int32Array(6);
  lowerindex: Arr<number> = new Int32Array(6);
  $copy(s: any): void { this.refelemtype = s.refelemtype; this.refattrlength = s.refattrlength; this.refelemlength = s.refelemlength; this.refelembyval = s.refelembyval; this.refelemalign = s.refelemalign; setArr(this.upperindex, s.upperindex, 6); setArr(this.lowerindex, s.lowerindex, 6); }
  $clear(): void { this.refelemtype = 0; this.refattrlength = 0; this.refelemlength = 0; this.refelembyval = false; this.refelemalign = 0; zeroArr(this.upperindex, "i32", 6, null); zeroArr(this.lowerindex, "i32", 6, null); }
  static at(p: ArraySubWorkspace, i: number): ArraySubWorkspace { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 60;
  static $layout: Layout = [["refelemtype", 0, "u32", 0], ["refattrlength", 4, "i16", 0], ["refelemlength", 6, "i16", 0], ["refelembyval", 8, "bool", 0], ["refelemalign", 9, "i8", 0], ["upperindex", 12, "i32[]", 6], ["lowerindex", 36, "i32[]", 6]];
}

/** For error reports. */
const $c = 'arraysubs.c';

// SubscriptingRefState.workspace for array subscripting execution

// Values determined during expression compilation

// OID of the array element type

// typlen of array type

// typlen of the array element type

// is the element type pass-by-value?

// typalign of the element type

// Subscript values converted to integers.  Note that these arrays must be
// of length MAXDIM even when dealing with fewer subscripts, because
// array_get/set_slice may scribble on the extra entries.

/**
 * Finish parse analysis of a SubscriptingRef expression for an array.
 *
 * Transform the subscript expressions, coerce them to integers,
 * and determine the result type of the SubscriptingRef node.
 */
export function array_subscript_transform(sbsref: SubscriptingRef, indirection: List, pstate: ParseState, isSlice: boolean, isAssignment: boolean): void {
  let upperIndexpr: List = null;
  let lowerIndexpr: List = null;
  let idx: ListCell = null;
  // Transform the subscript expressions, and separate upper and lower
  // bounds into two lists.
  //
  // If we have a container slice expression, we convert any non-slice
  // indirection items to slices by treating the single subscript as the
  // upper bound and supplying an assumed lower bound of 1.
  for (let idx__state = { l: indirection, i: 0 } as ForEachState; idx__state.l !== null && idx__state.i < idx__state.l.length ? (idx = ListCell.at(idx__state.l.elements, idx__state.i), 1) : (idx = null, 0); idx__state.i++) {
    const ai: A_Indices = idx.ptr_value;
    let subexpr: Node = null;
    if (isSlice) {
      if (ai.lidx) {
        subexpr = transformExpr(pstate, ai.lidx, pstate.p_expr_kind);
        // If it's not int4 already, try to coerce
        subexpr = coerce_to_target_type(pstate, subexpr, exprType(subexpr), INT4OID, -1, COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1);
        if (subexpr === null) {
          throw ereport(21, $c, 93, 'array_subscript_transform')(errcode(67141764), errmsg("array subscript must have type integer"), parser_errposition(pstate, exprLocation(ai.lidx)));
        }
      } else if (!ai.is_slice) {
        // Make a constant 1
        subexpr = makeConst(INT4OID, -1, InvalidOid, 4, Int32GetDatum(1), false, true) as any as Node; // pass by value
      } else {
        // Slice with omitted lower bound, put NULL into the list
        subexpr = null;
      }
      lowerIndexpr = lappend(lowerIndexpr, subexpr);
    } else {
    }
    if (ai.uidx) {
      subexpr = transformExpr(pstate, ai.uidx, pstate.p_expr_kind);
      // If it's not int4 already, try to coerce
      subexpr = coerce_to_target_type(pstate, subexpr, exprType(subexpr), INT4OID, -1, COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1);
      if (subexpr === null) {
        throw ereport(21, $c, 130, 'array_subscript_transform')(errcode(67141764), errmsg("array subscript must have type integer"), parser_errposition(pstate, exprLocation(ai.uidx)));
      }
    } else {
      // Slice with omitted upper bound, put NULL into the list
      subexpr = null;
    }
    upperIndexpr = lappend(upperIndexpr, subexpr);
  }
  // ... and store the transformed lists into the SubscriptingRef node
  sbsref.refupperindexpr = upperIndexpr;
  sbsref.reflowerindexpr = lowerIndexpr;
  // Verify subscript list lengths are within implementation limit
  if (list_length(upperIndexpr) > MAXDIM) {
    throw ereport(21, $c, 150, 'array_subscript_transform')(errcode(261), errmsg("number of array dimensions (%d) exceeds the maximum allowed (%d)", list_length(upperIndexpr), 6));
  }
  // We need not check lowerIndexpr separately
  // Determine the result type of the subscripting operation.  It's the same
  // as the array type if we're slicing, else it's the element type.  In
  // either case, the typmod is the same as the array's, so we need not
  // change reftypmod.
  if (isSlice) {
    sbsref.refrestype = sbsref.refcontainertype;
  } else {
    sbsref.refrestype = sbsref.refelemtype;
  }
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
 *
 * We convert all the subscripts to plain integers and save them in the
 * sbsrefstate->workspace arrays.
 */
export function array_subscript_check_subscripts(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): boolean {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref_subscript.state;
  const workspace: ArraySubWorkspace = sbsrefstate.workspace;
  // Process upper subscripts
  for (let i: number = 0; i < sbsrefstate.numupper; i++) {
    if (sbsrefstate.upperprovided[i]) {
      // If any index expr yields NULL, result is NULL or error
      if (sbsrefstate.upperindexnull[i]) {
        if (sbsrefstate.isassignment) {
          throw ereport(21, $c, 198, 'array_subscript_check_subscripts')(errcode(67108994), errmsg("array subscript in assignment must not be null"));
        }
        op.resnull[0] = true;
        return false;
      }
      workspace.upperindex[i] = DatumGetInt32(sbsrefstate.upperindex[i]);
    }
  }
  // Likewise for lower subscripts
  for (let i: number = 0; i < sbsrefstate.numlower; i++) {
    if (sbsrefstate.lowerprovided[i]) {
      // If any index expr yields NULL, result is NULL or error
      if (sbsrefstate.lowerindexnull[i]) {
        if (sbsrefstate.isassignment) {
          throw ereport(21, $c, 217, 'array_subscript_check_subscripts')(errcode(67108994), errmsg("array subscript in assignment must not be null"));
        }
        op.resnull[0] = true;
        return false;
      }
      workspace.lowerindex[i] = DatumGetInt32(sbsrefstate.lowerindex[i]);
    }
  }
  return true;
}

/**
 * Evaluate SubscriptingRef fetch for an array element.
 *
 * Source container is in step's result variable (it's known not NULL, since
 * we set fetch_strict to true), and indexes have already been evaluated into
 * workspace array.
 */
export function array_subscript_fetch(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref.state;
  const workspace: ArraySubWorkspace = sbsrefstate.workspace;
  // Should not get here if source array (or any subscript) is null
  op.resvalue[0] = array_get_element(op.resvalue[0], sbsrefstate.numupper, workspace.upperindex, workspace.refattrlength, workspace.refelemlength, workspace.refelembyval, workspace.refelemalign, op.resnull);
}

/**
 * Evaluate SubscriptingRef fetch for an array slice.
 *
 * Source container is in step's result variable (it's known not NULL, since
 * we set fetch_strict to true), and indexes have already been evaluated into
 * workspace array.
 */
export function array_subscript_fetch_slice(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref.state;
  const workspace: ArraySubWorkspace = sbsrefstate.workspace;
  // Should not get here if source array (or any subscript) is null
  op.resvalue[0] = array_get_slice(op.resvalue[0], sbsrefstate.numupper, workspace.upperindex, workspace.lowerindex, sbsrefstate.upperprovided, sbsrefstate.lowerprovided, workspace.refattrlength, workspace.refelemlength, workspace.refelembyval, workspace.refelemalign);
  // The slice is never NULL, so no need to change *op->resnull
}

/**
 * Evaluate SubscriptingRef assignment for an array element assignment.
 *
 * Input container (possibly null) is in result area, replacement value is in
 * SubscriptingRefState's replacevalue/replacenull.
 */
export function array_subscript_assign(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref.state;
  const workspace: ArraySubWorkspace = sbsrefstate.workspace;
  let arraySource: Datum = op.resvalue[0];
  // For an assignment to a fixed-length array type, both the original array
  // and the value to be assigned into it must be non-NULL, else we punt and
  // return the original array.
  if (workspace.refattrlength > 0) {
    if (op.resnull[0] || sbsrefstate.replacenull) {
      return;
    }
  }
  // For assignment to varlena arrays, we handle a NULL original array by
  // substituting an empty (zero-dimensional) array; insertion of the new
  // element will result in a singleton array value.  It does not matter
  // whether the new element is NULL.
  if (op.resnull[0]) {
    arraySource = construct_empty_array(workspace.refelemtype) ?? 0;
    op.resnull[0] = false;
  }
  op.resvalue[0] = array_set_element(arraySource, sbsrefstate.numupper, workspace.upperindex, sbsrefstate.replacevalue, sbsrefstate.replacenull, workspace.refattrlength, workspace.refelemlength, workspace.refelembyval, workspace.refelemalign);
  // The result is never NULL, so no need to change *op->resnull
}

/**
 * Evaluate SubscriptingRef assignment for an array slice assignment.
 *
 * Input container (possibly null) is in result area, replacement value is in
 * SubscriptingRefState's replacevalue/replacenull.
 */
export function array_subscript_assign_slice(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref.state;
  const workspace: ArraySubWorkspace = sbsrefstate.workspace;
  let arraySource: Datum = op.resvalue[0];
  // For an assignment to a fixed-length array type, both the original array
  // and the value to be assigned into it must be non-NULL, else we punt and
  // return the original array.
  if (workspace.refattrlength > 0) {
    if (op.resnull[0] || sbsrefstate.replacenull) {
      return;
    }
  }
  // For assignment to varlena arrays, we handle a NULL original array by
  // substituting an empty (zero-dimensional) array; insertion of the new
  // element will result in a singleton array value.  It does not matter
  // whether the new element is NULL.
  if (op.resnull[0]) {
    arraySource = construct_empty_array(workspace.refelemtype) ?? 0;
    op.resnull[0] = false;
  }
  op.resvalue[0] = array_set_slice(arraySource, sbsrefstate.numupper, workspace.upperindex, workspace.lowerindex, sbsrefstate.upperprovided, sbsrefstate.lowerprovided, sbsrefstate.replacevalue, sbsrefstate.replacenull, workspace.refattrlength, workspace.refelemlength, workspace.refelembyval, workspace.refelemalign);
  // The result is never NULL, so no need to change *op->resnull
}

/**
 * Compute old array element value for a SubscriptingRef assignment
 * expression.  Will only be called if the new-value subexpression
 * contains SubscriptingRef or FieldStore.  This is the same as the
 * regular fetch case, except that we have to handle a null array,
 * and the value should be stored into the SubscriptingRefState's
 * prevvalue/prevnull fields.
 */
export function array_subscript_fetch_old(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref.state;
  const workspace: ArraySubWorkspace = sbsrefstate.workspace;
  if (op.resnull[0]) {
    // whole array is null, so any element is too
    sbsrefstate.prevvalue = 0;
    sbsrefstate.prevnull = true;
  } else {
    sbsrefstate.prevvalue = array_get_element(op.resvalue[0], sbsrefstate.numupper, workspace.upperindex, workspace.refattrlength, workspace.refelemlength, workspace.refelembyval, workspace.refelemalign, sbsrefstate.prevnull$);
  }
}

/**
 * Compute old array slice value for a SubscriptingRef assignment
 * expression.  Will only be called if the new-value subexpression
 * contains SubscriptingRef or FieldStore.  This is the same as the
 * regular fetch case, except that we have to handle a null array,
 * and the value should be stored into the SubscriptingRefState's
 * prevvalue/prevnull fields.
 *
 * Note: this is presently dead code, because the new value for a
 * slice would have to be an array, so it couldn't directly contain a
 * FieldStore; nor could it contain a SubscriptingRef assignment, since
 * we consider adjacent subscripts to index one multidimensional array
 * not nested array types.  Future generalizations might make this
 * reachable, however.
 */
export function array_subscript_fetch_old_slice(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref.state;
  const workspace: ArraySubWorkspace = sbsrefstate.workspace;
  if (op.resnull[0]) {
    // whole array is null, so any slice is too
    sbsrefstate.prevvalue = 0;
    sbsrefstate.prevnull = true;
  } else {
    sbsrefstate.prevvalue = array_get_slice(op.resvalue[0], sbsrefstate.numupper, workspace.upperindex, workspace.lowerindex, sbsrefstate.upperprovided, sbsrefstate.lowerprovided, workspace.refattrlength, workspace.refelemlength, workspace.refelembyval, workspace.refelemalign);
    // slices of non-null arrays are never null
    sbsrefstate.prevnull = false;
  }
}

/** Set up execution state for an array subscript operation. */
export function array_exec_setup(sbsref: SubscriptingRef, sbsrefstate: SubscriptingRefState, methods: SubscriptExecSteps): void {
  const is_slice: boolean = sbsrefstate.numlower !== 0;
  let workspace: ArraySubWorkspace = null;
  // Enforce the implementation limit on number of array subscripts.  This
  // check isn't entirely redundant with checking at parse time; conceivably
  // the expression was stored by a backend with a different MAXDIM value.
  if (sbsrefstate.numupper > MAXDIM) {
    throw ereport(21, $c, 488, 'array_exec_setup')(errcode(261), errmsg("number of array dimensions (%d) exceeds the maximum allowed (%d)", sbsrefstate.numupper, 6));
  }
  // Should be impossible if parser is sane, but check anyway:
  if (sbsrefstate.numlower !== 0 && sbsrefstate.numupper !== sbsrefstate.numlower) {
    throw elog(21, $c, 496, 'array_exec_setup')("upper and lower index lists are not same length");
  }
  // Allocate type-specific workspace.
  workspace = new ArraySubWorkspace();
  sbsrefstate.workspace = workspace;
  // Collect datatype details we'll need at execution.
  workspace.refelemtype = sbsref.refelemtype;
  workspace.refattrlength = get_typlen(sbsref.refcontainertype);
  get_typlenbyvalalign(sbsref.refelemtype, workspace.refelemlength$, workspace.refelembyval$, fieldRef(workspace, "refelemalign", "i8"));
  // Pass back pointers to appropriate step execution functions.
  methods.sbs_check_subscripts = array_subscript_check_subscripts;
  if (is_slice) {
    methods.sbs_fetch = array_subscript_fetch_slice;
    methods.sbs_assign = array_subscript_assign_slice;
    methods.sbs_fetch_old = array_subscript_fetch_old_slice;
  } else {
    methods.sbs_fetch = array_subscript_fetch;
    methods.sbs_assign = array_subscript_assign;
    methods.sbs_fetch_old = array_subscript_fetch_old;
  }
}

/**
 * array_subscript_handler
 *   Subscripting handler for standard varlena arrays.
 *
 * This should be used only for "true" array types, which have array headers
 * as understood by the varlena array routines, and are referenced by the
 * element type's pg_type.typarray field.
 */
let array_subscript_handler$sbsroutines: SubscriptRoutines = struct(SubscriptRoutines, { transform: array_subscript_transform, exec_setup: array_exec_setup, fetch_strict: true, fetch_leakproof: true, store_leakproof: false });

export function array_subscript_handler(fcinfo: FunctionCallInfoBaseData): Datum {
  // fetch returns NULL for NULL inputs
  // fetch returns NULL for bad subscript
  // ... but assignment throws error
  return array_subscript_handler$sbsroutines ?? 0;
}

/**
 * raw_array_subscript_handler
 *   Subscripting handler for "raw" arrays.
 *
 * A "raw" array just contains N independent instances of the element type.
 * Currently we require both the element type and the array type to be fixed
 * length, but it wouldn't be too hard to relax that for the array type.
 *
 * As of now, all the support code is shared with standard varlena arrays.
 * We may split those into separate code paths, but probably that would yield
 * only marginal speedups.  The main point of having a separate handler is
 * so that pg_type.typsubscript clearly indicates the type's semantics.
 */
let raw_array_subscript_handler$sbsroutines: SubscriptRoutines = struct(SubscriptRoutines, { transform: array_subscript_transform, exec_setup: array_exec_setup, fetch_strict: true, fetch_leakproof: true, store_leakproof: false });

export function raw_array_subscript_handler(fcinfo: FunctionCallInfoBaseData): Datum {
  // fetch returns NULL for NULL inputs
  // fetch returns NULL for bad subscript
  // ... but assignment throws error
  return raw_array_subscript_handler$sbsroutines ?? 0;
}

/**
 * array_subscript_handler_support()
 *
 * Planner support function for array_subscript_handler()
 */
export function array_subscript_handler_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestModifyInPlace) {
    // We can optimize in-place subscripted assignment if the refexpr is
    // the array being assigned to.  We don't need to worry about array
    // references within the refassgnexpr or the subscripts; however, if
    // there's no refassgnexpr then it's a fetch which there's no need to
    // optimize.
    const req: SupportRequestModifyInPlace = rawreq as any as SupportRequestModifyInPlace;
    const refexpr: Param = list_nth_cell(req.args, 0).ptr_value;
    if (refexpr !== null && (refexpr as any as Node).type === T_Param && refexpr.paramkind === PARAM_EXTERN && refexpr.paramid === req.paramid && list_nth_cell(req.args, 1).ptr_value !== null) {
      ret = refexpr as any as Node;
    }
  }
  return ret ?? 0;
}
