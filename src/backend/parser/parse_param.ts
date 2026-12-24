// parse_param.c
//   handle parameters in parser
//
// This code covers two cases that are used within the core backend:
//   * a fixed list of parameters with known types
//   * an expandable list of parameters whose types can optionally
//     be determined from context
// In both cases, only explicit $n references (ParamRef nodes) are supported.
//
// Note that other approaches to parameters are possible using the parser
// hooks defined in ParseState.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_param.c
import { expression_tree_walker_impl, query_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { parser_errposition } from './parse_node.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { get_typcollation } from '../utils/cache/lsyscache.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { mul_size } from '../utils/mmgr/mcxt.ts';
import { UNKNOWNOID, VOIDOID } from '../../include/catalog/pg_type_d.ts';
import { T_Param, T_Query } from '../../include/nodes/nodes.ts';
import { PARAM_EXTERN, Param } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_CALL_ARGUMENT } from '../../include/parser/parse_node.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { MaxAllocSize } from '../../include/utils/memutils.ts';
import { Arr, Layout, Struct, elemAt, makeNode, numbers, reallocArr, subArr } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamRef, Query } from '../../include/nodes/parsenodes.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';

export class FixedParamState extends Struct {
  /** array of parameter type OIDs */
  paramTypes: Arr<Oid> = null;
  /** number of array entries */
  numParams: number = 0;
  $copy(s: any): void { this.paramTypes = s.paramTypes; this.numParams = s.numParams; }
  $clear(): void { this.paramTypes = null; this.numParams = 0; }
  static at(p: FixedParamState, i: number): FixedParamState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["paramTypes", 0, "ptr", 0], ["numParams", 8, "i32", 0]];
}

/**
 * In the varparams case, the caller-supplied OID array (if any) can be
 * re-palloc'd larger at need.  A zero array entry means that parameter number
 * hasn't been seen, while UNKNOWNOID means the parameter has been used but
 * its type is not yet known.
 */
export class VarParamState extends Struct {
  /** array of parameter type OIDs */
  paramTypes: Arr<Arr<Oid>> = null;
  /** number of array entries */
  numParams: Arr<number> = null;
  $copy(s: any): void { this.paramTypes = s.paramTypes; this.numParams = s.numParams; }
  $clear(): void { this.paramTypes = null; this.numParams = null; }
  static at(p: VarParamState, i: number): VarParamState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["paramTypes", 0, "ptr", 0], ["numParams", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'parse_param.c';

// array of parameter type OIDs

// number of array entries

// In the varparams case, the caller-supplied OID array (if any) can be
// re-palloc'd larger at need.  A zero array entry means that parameter number
// hasn't been seen, while UNKNOWNOID means the parameter has been used but
// its type is not yet known.

// array of parameter type OIDs

// number of array entries

/** Set up to process a query containing references to fixed parameters. */
export function setup_parse_fixed_parameters(pstate: ParseState, paramTypes: Arr<Oid>, numParams: number): void {
  const parstate: FixedParamState = new FixedParamState();
  parstate.paramTypes = paramTypes;
  parstate.numParams = numParams;
  pstate.p_ref_hook_state = parstate;
  pstate.p_paramref_hook = fixed_paramref_hook;
  // no need to use p_coerce_param_hook
}

/** Set up to process a query containing references to variable parameters. */
export function setup_parse_variable_parameters(pstate: ParseState, paramTypes: Arr<Arr<Oid>>, numParams: Arr<number>): void {
  const parstate: VarParamState = new VarParamState();
  parstate.paramTypes = paramTypes;
  parstate.numParams = numParams;
  pstate.p_ref_hook_state = parstate;
  pstate.p_paramref_hook = variable_paramref_hook;
  pstate.p_coerce_param_hook = variable_coerce_param_hook;
}

/** Transform a ParamRef using fixed parameter types. */
export function fixed_paramref_hook(pstate: ParseState, pref: ParamRef): Node {
  const parstate: FixedParamState = pstate.p_ref_hook_state;
  const paramno: number = pref.number;
  let param: Param = null;
  // Check parameter number is valid
  if (paramno <= 0 || paramno > parstate.numParams || parstate.paramTypes[paramno - 1] === 0) {
    throw ereport(21, $c, 109, 'fixed_paramref_hook')(errcode(33685636), errmsg("there is no parameter $%d", paramno), parser_errposition(pstate, pref.location));
  }
  param = makeNode(Param, T_Param);
  param.paramkind = PARAM_EXTERN;
  param.paramid = paramno;
  param.paramtype = parstate.paramTypes[paramno - 1];
  param.paramtypmod = -1;
  param.paramcollid = get_typcollation(param.paramtype);
  param.location = pref.location;
  return param as any as Node;
}

/**
 * Transform a ParamRef using variable parameter types.
 *
 * The only difference here is we must enlarge the parameter type array
 * as needed.
 */
export function variable_paramref_hook(pstate: ParseState, pref: ParamRef): Node {
  const parstate: VarParamState = pstate.p_ref_hook_state;
  const paramno: number = pref.number;
  let pptype: Arr<Oid> = null;
  let param: Param = null;
  // Check parameter number is in range
  if (paramno <= 0 || paramno > Math.trunc(MaxAllocSize / 4)) {
    throw ereport(21, $c, 141, 'variable_paramref_hook')(errcode(33685636), errmsg("there is no parameter $%d", paramno), parser_errposition(pstate, pref.location));
  }
  if (paramno > parstate.numParams[0]) {
    // Need to enlarge param array
    if (parstate.paramTypes[0]) {
      parstate.paramTypes[0] = reallocArr(parstate.paramTypes[0], "u32", mul_size(4, paramno));
    } else {
      parstate.paramTypes[0] = numbers(Uint32Array, paramno);
    }
    parstate.numParams[0] = paramno;
  }
  // Locate param's slot in array
  pptype = subArr(parstate.paramTypes[0], paramno - 1);
  // If not seen before, initialize to UNKNOWN type
  if (pptype[0] === InvalidOid) {
    pptype[0] = UNKNOWNOID;
  }
  // If the argument is of type void and it's procedure call, interpret it
  // as unknown.  This allows the JDBC driver to not have to distinguish
  // function and procedure calls.  See also another component of this hack
  // in ParseFuncOrColumn().
  if (pptype[0] === VOIDOID && pstate.p_expr_kind === EXPR_KIND_CALL_ARGUMENT) {
    pptype[0] = UNKNOWNOID;
  }
  param = makeNode(Param, T_Param);
  param.paramkind = PARAM_EXTERN;
  param.paramid = paramno;
  param.paramtype = pptype[0];
  param.paramtypmod = -1;
  param.paramcollid = get_typcollation(param.paramtype);
  param.location = pref.location;
  return param as any as Node;
}

/** Coerce a Param to a query-requested datatype, in the varparams case. */
export function variable_coerce_param_hook(pstate: ParseState, param: Param, targetTypeId: Oid, targetTypeMod: number, location: number): Node {
  if (param.paramkind === PARAM_EXTERN && param.paramtype === UNKNOWNOID) {
    // Input is a Param of previously undetermined type, and we want to
    // update our knowledge of the Param's type.
    const parstate: VarParamState = pstate.p_ref_hook_state;
    const paramTypes: Arr<Oid> = parstate.paramTypes[0];
    const paramno: number = param.paramid;
    if (paramno <= 0 || paramno > parstate.numParams[0]) {
      // shouldn't happen, but...
      throw ereport(21, $c, 203, 'variable_coerce_param_hook')(errcode(33685636), errmsg("there is no parameter $%d", paramno), parser_errposition(pstate, param.location));
    }
    if (paramTypes[paramno - 1] === UNKNOWNOID) {
      // We've successfully resolved the type
      paramTypes[paramno - 1] = targetTypeId;
    } else if (paramTypes[paramno - 1] === targetTypeId) {
      // We previously resolved the type, and it matches
    } else {
      // Oops
      throw ereport(21, $c, 220, 'variable_coerce_param_hook')(errcode(134348932), errmsg("inconsistent types deduced for parameter $%d", paramno), errdetail("%s versus %s", format_type_be(paramTypes[paramno - 1]), format_type_be(targetTypeId)), parser_errposition(pstate, param.location));
    }
    param.paramtype = targetTypeId;
    // Note: it is tempting here to set the Param's paramtypmod to
    // targetTypeMod, but that is probably unwise because we have no
    // infrastructure that enforces that the value delivered for a Param
    // will match any particular typmod.  Leaving it -1 ensures that a
    // run-time length check/coercion will occur if needed.
    param.paramtypmod = -1;
    // This module always sets a Param's collation to be the default for
    // its datatype.  If that's not what you want, you should be using the
    // more general parser substitution hooks.
    param.paramcollid = get_typcollation(param.paramtype);
    // Use the leftmost of the param's and coercion's locations
    if (location >= 0 && (param.location < 0 || location < param.location)) {
      param.location = location;
    }
    return param as any as Node;
  }
  // Else signal to proceed with normal coercion
  return null;
}

/**
 * Check for consistent assignment of variable parameters after completion
 * of parsing with parse_variable_parameters.
 *
 * Note: this code intentionally does not check that all parameter positions
 * were used, nor that all got non-UNKNOWN types assigned.  Caller of parser
 * should enforce that if it's important.
 */
export function check_variable_parameters(pstate: ParseState, query: Query): void {
  const parstate: VarParamState = pstate.p_ref_hook_state;
  // If numParams is zero then no Params were generated, so no work
  if (parstate.numParams[0] > 0) {
    query_tree_walker_impl(query, check_parameter_resolution_walker as any, pstate, 0);
  }
}

/**
 * Traverse a fully-analyzed tree to verify that parameter symbols
 * match their types.  We need this because some Params might still
 * be UNKNOWN, if there wasn't anything to force their coercion,
 * and yet other instances seen later might have gotten coerced.
 */
export function check_parameter_resolution_walker(node: Node, pstate: ParseState): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Param) {
    const param: Param = node as any as Param;
    if (param.paramkind === PARAM_EXTERN) {
      const parstate: VarParamState = pstate.p_ref_hook_state;
      const paramno: number = param.paramid;
      if (paramno <= 0 || paramno > parstate.numParams[0]) {
        // shouldn't happen, but...
        throw ereport(21, $c, 302, 'check_parameter_resolution_walker')(errcode(33685636), errmsg("there is no parameter $%d", paramno), parser_errposition(pstate, param.location));
      }
      if (param.paramtype !== parstate.paramTypes[0][paramno - 1]) {
        throw ereport(21, $c, 308, 'check_parameter_resolution_walker')(errcode(134348932), errmsg("could not determine data type of parameter $%d", paramno), parser_errposition(pstate, param.location));
      }
    }
    return false;
  }
  if (node.type === T_Query) {
    // Recurse into RTE subquery or not-yet-planned sublink subquery
    return query_tree_walker_impl(node as any as Query, check_parameter_resolution_walker as any, pstate, 0);
  }
  return expression_tree_walker_impl(node, check_parameter_resolution_walker as any, pstate);
}

/** Check to see if a fully-parsed query tree contains any PARAM_EXTERN Params. */
export function query_contains_extern_params(query: Query): boolean {
  return query_tree_walker_impl(query, query_contains_extern_params_walker, null, 0);
}

export function query_contains_extern_params_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Param) {
    const param: Param = node as any as Param;
    if (param.paramkind === PARAM_EXTERN) {
      return true;
    }
    return false;
  }
  if (node.type === T_Query) {
    // Recurse into RTE subquery or not-yet-planned sublink subquery
    return query_tree_walker_impl(node as any as Query, query_contains_extern_params_walker, context, 0);
  }
  return expression_tree_walker_impl(node, query_contains_extern_params_walker, context);
}
