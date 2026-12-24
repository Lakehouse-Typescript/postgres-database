// parse_oper.c
//   handle operator things for parser
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_oper.c
import { DeconstructQualifiedName, LookupExplicitNamespace, NameListToString, OpernameGetCandidates, OpernameGetOprid, fetch_search_path_array } from '../catalog/namespace.ts';
import { list_make1_impl, list_make2_impl } from '../nodes/list.ts';
import { exprType } from '../nodes/nodeFuncs.ts';
import { IsBinaryCoercible, enforce_generic_type_consistency } from './parse_coerce.ts';
import { check_srf_call_placement, func_match_argtypes, func_select_candidate, make_fn_arguments } from './parse_func.ts';
import { cancel_parser_errposition_callback, parser_errposition, setup_parser_errposition_callback } from './parse_node.ts';
import { LookupTypeNameOid } from './parse_type.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { CacheRegisterSyscacheCallback } from '../utils/cache/inval.ts';
import { getBaseType, get_array_type, get_base_element_type, get_func_retset } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { lookup_type_cache } from '../utils/cache/typcache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FGC_NAME_EXISTS, FGC_NAME_VISIBLE, FGC_SCHEMA_GIVEN } from '../../include/catalog/namespace.ts';
import { FormData_pg_operator } from '../../include/catalog/pg_operator.ts';
import { BOOLOID, INTERNALOID, UNKNOWNOID } from '../../include/catalog/pg_type_d.ts';
import { CASTSOURCETARGET, OPERNAMENSP, OPEROID } from '../../include/catalog/syscache_ids.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { T_List, T_OpExpr, T_ScalarArrayOpExpr } from '../../include/nodes/nodes.ts';
import { list_make_ptr_cell, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { OpExpr, ScalarArrayOpExpr } from '../../include/nodes/primnodes.ts';
import { FUNCDETAIL_MULTIPLE, FUNCDETAIL_NORMAL, FUNCDETAIL_NOTFOUND } from '../../include/parser/parse_func.ts';
import { ParseCallbackState } from '../../include/parser/parse_node.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../include/utils/hsearch.ts';
import { TYPECACHE_EQ_OPR, TYPECACHE_GT_OPR, TYPECACHE_HASH_PROC, TYPECACHE_LT_OPR } from '../../include/utils/typcache.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, bare, elemAt, makeNode, newBytes, setArr, sizeof, zeroArr } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search } from '../../runtime/hash.ts';
import { strlcpy } from '../../runtime/libc.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { _FuncCandidateList } from '../../include/catalog/namespace.ts';
import type { SysCacheIdentifier } from '../../include/catalog/syscache_ids.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ObjectWithArgs, TypeName } from '../../include/nodes/parsenodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Expr } from '../../include/nodes/primnodes.ts';
import type { FuncDetailCode } from '../../include/parser/parse_func.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';
import type { HTAB } from '../../runtime/hash.ts';

export const MAX_CACHED_PATH_LEN = 16;

export class OprCacheKey extends Struct {
  oprname: Ptr = newBytes(64);
  /** Left input OID, or 0 if prefix op */
  left_arg: Oid = 0;
  /** Right input OID */
  right_arg: Oid = 0;
  search_path: Arr<Oid> = new Uint32Array(16);
  $copy(s: any): void { setArr(this.oprname, s.oprname, 64); this.left_arg = s.left_arg; this.right_arg = s.right_arg; setArr(this.search_path, s.search_path, 16); }
  $clear(): void { zeroArr(this.oprname, "mem", 64, null); this.left_arg = 0; this.right_arg = 0; zeroArr(this.search_path, "u32", 16, null); }
  static at(p: OprCacheKey, i: number): OprCacheKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["oprname", 0, "mem[]", 64], ["left_arg", 64, "u32", 0], ["right_arg", 68, "u32", 0], ["search_path", 72, "u32[]", 16]];
}

export class OprCacheEntry extends bare(OprCacheKey) {
  /** OID of the resolved operator */
  opr_oid: Oid = 0;
  constructor() { super(); this.oprname = newBytes(64); this.left_arg = 0; this.right_arg = 0; this.search_path = new Uint32Array(16); }
  $copy(s: any): void { super.$copy(s); this.opr_oid = s.opr_oid; }
  $clear(): void { super.$clear(); this.opr_oid = 0; }
  static at(p: OprCacheEntry, i: number): OprCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 140;
  static $layout: Layout = [["opr_oid", 136, "u32", 0]];
}

/** For error reports. */
const $c = 'parse_oper.c';

// The lookup key for the operator lookaside hash table.  Unused bits must be
// zeroes to ensure hashing works consistently --- in particular, oprname
// must be zero-padded and any unused entries in search_path must be zero.
//
// search_path contains the actual search_path with which the entry was
// derived (minus temp namespace if any), or else the single specified
// schema OID if we are looking up an explicitly-qualified operator name.
//
// search_path has to be fixed-length since the hashtable code insists on
// fixed-size keys.  If your search path is longer than that, we just punt
// and don't cache anything.

// If your search_path is longer than this, sucks to be you ...

// Left input OID, or 0 if prefix op

// Right input OID

// the hash lookup key MUST BE FIRST

// OID of the resolved operator

/**
 * LookupOperName
 *   Given a possibly-qualified operator name and exact input datatypes,
 *   look up the operator.
 *
 * Pass oprleft = InvalidOid for a prefix op.
 *
 * If the operator name is not schema-qualified, it is sought in the current
 * namespace search path.
 *
 * If the operator is not found, we return InvalidOid if noError is true,
 * else raise an error.  pstate and location are used only to report the
 * error position; pass NULL/-1 if not available.
 */
export function LookupOperName(pstate: ParseState, opername: List, oprleft: Oid, oprright: Oid, noError: boolean, location: number): Oid {
  let result: Oid = 0;
  result = OpernameGetOprid(opername, oprleft, oprright);
  if (result !== 0) {
    return result;
  }
  // we don't use op_error here because only an exact match is wanted
  if (!noError) {
    if (oprright === 0) {
      throw ereport(21, $c, 115, 'LookupOperName')(errcode(16801924), errmsg("postfix operators are not supported"), parser_errposition(pstate, location));
    }
    throw ereport(21, $c, 120, 'LookupOperName')(errcode(52461700), errmsg("operator does not exist: %s", op_signature_string(opername, oprleft, oprright)), parser_errposition(pstate, location));
  }
  return InvalidOid;
}

/**
 * LookupOperWithArgs
 *   Like LookupOperName, but the argument types are specified by
 *   a ObjectWithArgs node.
 */
export function LookupOperWithArgs(oper: ObjectWithArgs, noError: boolean): Oid {
  let oprleft: TypeName = null;
  let oprright: TypeName = null;
  let leftoid: Oid = 0;
  let rightoid: Oid = 0;
  oprleft = list_nth_cell(oper.objargs, 0).ptr_value;
  oprright = list_nth_cell(oper.objargs, 1).ptr_value;
  if (oprleft === null) {
    leftoid = InvalidOid;
  } else {
    leftoid = LookupTypeNameOid(null, oprleft, noError);
  }
  if (oprright === null) {
    rightoid = InvalidOid;
  } else {
    rightoid = LookupTypeNameOid(null, oprright, noError);
  }
  return LookupOperName(null, oper.objname, leftoid, rightoid, noError, -1);
}

/**
 * get_sort_group_operators - get default sorting/grouping operators for type
 *
 * We fetch the "<", "=", and ">" operators all at once to reduce lookup
 * overhead (knowing that most callers will be interested in at least two).
 * However, a given datatype might have only an "=" operator, if it is
 * hashable but not sortable.  (Other combinations of present and missing
 * operators shouldn't happen, unless the system catalogs are messed up.)
 *
 * If an operator is missing and the corresponding needXX flag is true,
 * throw a standard error message, else return InvalidOid.
 *
 * In addition to the operator OIDs themselves, this function can identify
 * whether the "=" operator is hashable.
 *
 * Callers can pass NULL pointers for any results they don't care to get.
 *
 * Note: the results are guaranteed to be exact or binary-compatible matches,
 * since most callers are not prepared to cope with adding any run-time type
 * coercion steps.
 */
export function get_sort_group_operators(argtype: Oid, needLT: boolean, needEQ: boolean, needGT: boolean, ltOpr: Arr<Oid>, eqOpr: Arr<Oid>, gtOpr: Arr<Oid>, isHashable: Arr<boolean>): void {
  let typentry: TypeCacheEntry = null;
  let cache_flags: number = 0;
  let lt_opr: Oid = 0;
  let eq_opr: Oid = 0;
  let gt_opr: Oid = 0;
  let hashable: boolean = false;
  // Look up the operators using the type cache.
  //
  // Note: the search algorithm used by typcache.c ensures that the results
  // are consistent, ie all from matching opclasses.
  if (isHashable !== null) {
    cache_flags = TYPECACHE_LT_OPR | TYPECACHE_EQ_OPR | TYPECACHE_GT_OPR | TYPECACHE_HASH_PROC;
  } else {
    cache_flags = TYPECACHE_LT_OPR | TYPECACHE_EQ_OPR | TYPECACHE_GT_OPR;
  }
  typentry = lookup_type_cache(argtype, cache_flags);
  lt_opr = typentry.lt_opr;
  eq_opr = typentry.eq_opr;
  gt_opr = typentry.gt_opr;
  hashable = typentry.hash_proc !== 0;
  // Report errors if needed
  if (needLT && lt_opr === 0 || needGT && gt_opr === 0) {
    throw ereport(21, $c, 216, 'get_sort_group_operators')(errcode(52461700), errmsg("could not identify an ordering operator for type %s", format_type_be(argtype)), errhint("Use an explicit ordering operator or modify the query."));
  }
  if (needEQ && eq_opr === 0) {
    throw ereport(21, $c, 222, 'get_sort_group_operators')(errcode(52461700), errmsg("could not identify an equality operator for type %s", format_type_be(argtype)));
  }
  // Return results as needed
  if (ltOpr) {
    ltOpr[0] = lt_opr;
  }
  if (eqOpr) {
    eqOpr[0] = eq_opr;
  }
  if (gtOpr) {
    gtOpr[0] = gt_opr;
  }
  if (isHashable) {
    isHashable[0] = hashable;
  }
}

/** given operator tuple, return the operator OID */
export function oprid(op: HeapTupleData): Oid {
  return FormData_pg_operator.of(GETSTRUCT(op)).oid;
}

/** given operator tuple, return the underlying function's OID */
export function oprfuncid(op: HeapTupleData): Oid {
  const pgopform: FormData_pg_operator = FormData_pg_operator.of(GETSTRUCT(op));
  return pgopform.oprcode;
}

/**
 * binary_oper_exact()
 * Check for an "exact" match to the specified operand types.
 *
 * If one operand is an unknown literal, assume it should be taken to be
 * the same type as the other operand for this purpose.  Also, consider
 * the possibility that the other operand is a domain type that needs to
 * be reduced to its base type to find an "exact" match.
 */
export function binary_oper_exact(opname: List, arg1: Oid, arg2: Oid): Oid {
  let result: Oid = 0;
  let was_unknown: boolean = false;
  // Unspecified type for one of the arguments? then use the other
  if (arg1 === UNKNOWNOID && arg2 !== InvalidOid) {
    arg1 = arg2;
    was_unknown = true;
  } else if (arg2 === UNKNOWNOID && arg1 !== InvalidOid) {
    arg2 = arg1;
    was_unknown = true;
  }
  result = OpernameGetOprid(opname, arg1, arg2);
  if (result !== 0) {
    return result;
  }
  if (was_unknown) {
    // arg1 and arg2 are the same here, need only look at arg1
    const basetype: Oid = getBaseType(arg1);
    if (basetype !== arg1) {
      result = OpernameGetOprid(opname, basetype, basetype);
      if (result !== 0) {
        return result;
      }
    }
  }
  return InvalidOid;
}

/**
 * oper_select_candidate()
 *   Given the input argtype array and one or more candidates
 *   for the operator, attempt to resolve the conflict.
 *
 * Returns FUNCDETAIL_NOTFOUND, FUNCDETAIL_MULTIPLE, or FUNCDETAIL_NORMAL.
 * In the success case the Oid of the best candidate is stored in *operOid.
 *
 * Note that the caller has already determined that there is no candidate
 * exactly matching the input argtype(s).  Incompatible candidates are not yet
 * pruned away, however.
 */
export function oper_select_candidate(nargs: number, input_typeids: Arr<Oid>, candidates_in: _FuncCandidateList, operOid: Arr<Oid>): FuncDetailCode {
  const candidates = [candidates_in];
  let ncandidates: number = 0;
  // Delete any candidates that cannot actually accept the given input
  // types, whether directly or by coercion.
  ncandidates = func_match_argtypes(nargs, input_typeids, candidates[0], candidates);
  // Done if no candidate or only one candidate survives
  if (ncandidates === 0) {
    operOid[0] = InvalidOid;
    return FUNCDETAIL_NOTFOUND;
  }
  if (ncandidates === 1) {
    operOid[0] = candidates[0].oid;
    return FUNCDETAIL_NORMAL;
  }
  // Use the same heuristics as for ambiguous functions to resolve the
  // conflict.
  candidates[0] = func_select_candidate(nargs, input_typeids, candidates[0]);
  if (candidates[0]) {
    operOid[0] = candidates[0].oid;
    return FUNCDETAIL_NORMAL;
  }
  operOid[0] = InvalidOid;
  return FUNCDETAIL_MULTIPLE; // failed to select a best candidate
}

/**
 * oper() -- search for a binary operator
 * Given operator name, types of arg1 and arg2, return oper struct.
 *
 * IMPORTANT: the returned operator (if any) is only promised to be
 * coercion-compatible with the input datatypes.  Do not use this if
 * you need an exact- or binary-compatible match; see compatible_oper.
 *
 * If no matching operator found, return NULL if noError is true,
 * raise an error if it is false.  pstate and location are used only to report
 * the error position; pass NULL/-1 if not available.
 *
 * NOTE: on success, the returned object is a syscache entry.  The caller
 * must ReleaseSysCache() the entry when done with it.
 */
export function oper(pstate: ParseState, opname: List, ltypeId: Oid, rtypeId: Oid, noError: boolean, location: number): HeapTupleData {
  const operOid = [0];
  let key_ok: boolean = false;
  const fgc_flags = [0];
  let fdresult: FuncDetailCode = FUNCDETAIL_NOTFOUND;
  let tup: HeapTupleData = null;
  const key = new OprCacheKey();
  // Try to find the mapping in the lookaside cache.
  key_ok = make_oper_cache_key(pstate, key, opname, ltypeId, rtypeId, location);
  if (key_ok) {
    operOid[0] = find_oper_cache_entry(key);
    if (operOid[0] !== 0) {
      tup = SearchSysCache1(OPEROID, ObjectIdGetDatum(operOid[0]));
      if (tup !== null) {
        return tup;
      }
    }
  }
  // First try for an "exact" match.
  operOid[0] = binary_oper_exact(opname, ltypeId, rtypeId);
  if (operOid[0] === 0) {
    // Otherwise, search for the most suitable candidate.
    let clist: _FuncCandidateList = null;
    // Get binary operators of given name
    clist = OpernameGetCandidates(opname, 98 /* 'b' */, false, fgc_flags);
    // No operators found? Then fail...
    if (clist !== null) {
      // Unspecified type for one of the arguments? then use the other
      // (XXX this is probably dead code?)
      if (rtypeId === InvalidOid) {
        rtypeId = ltypeId;
      } else if (ltypeId === InvalidOid) {
        ltypeId = rtypeId;
      }
      const inputOids = new Uint32Array(2);
      inputOids[0] = ltypeId;
      inputOids[1] = rtypeId;
      fdresult = oper_select_candidate(2, inputOids, clist, operOid);
    }
  }
  if (operOid[0] !== 0) {
    tup = SearchSysCache1(OPEROID, ObjectIdGetDatum(operOid[0]));
  }
  if (tup !== null) {
    if (key_ok) {
      make_oper_cache_entry(key, operOid[0]);
    }
  } else if (!noError) {
    op_error(pstate, opname, ltypeId, rtypeId, fdresult, fgc_flags[0], location);
  }
  return tup;
}

/**
 * compatible_oper()
 * given an opname and input datatypes, find a compatible binary operator
 *
 * This is tighter than oper() because it will not return an operator that
 * requires coercion of the input datatypes (but binary-compatible operators
 * are accepted).  Otherwise, the semantics are the same.
 */
export function compatible_oper(pstate: ParseState, op: List, arg1: Oid, arg2: Oid, noError: boolean, location: number): HeapTupleData {
  let optup: HeapTupleData = null;
  let opform: FormData_pg_operator = null;
  // oper() will find the best available match
  optup = oper(pstate, op, arg1, arg2, noError, location);
  if (optup === null) {
    return null; // must be noError case
  }
  // but is it good enough?
  opform = FormData_pg_operator.of(GETSTRUCT(optup));
  if (IsBinaryCoercible(arg1, opform.oprleft) && IsBinaryCoercible(arg2, opform.oprright)) {
    return optup;
  }
  // nope...
  ReleaseSysCache(optup);
  if (!noError) {
    throw ereport(21, $c, 480, 'compatible_oper')(errcode(52461700), errmsg("operator requires run-time type coercion: %s", op_signature_string(op, arg1, arg2)), parser_errposition(pstate, location));
  }
  return null;
}

/**
 * compatible_oper_opid() -- get OID of a binary operator
 *
 * This is a convenience routine that extracts only the operator OID
 * from the result of compatible_oper().  InvalidOid is returned if the
 * lookup fails and noError is true.
 */
export function compatible_oper_opid(op: List, arg1: Oid, arg2: Oid, noError: boolean): Oid {
  let optup: HeapTupleData = null;
  let result: Oid = 0;
  optup = compatible_oper(null, op, arg1, arg2, noError, -1);
  if (optup !== null) {
    result = oprid(optup);
    ReleaseSysCache(optup);
    return result;
  }
  return InvalidOid;
}

/**
 * left_oper() -- search for a unary left operator (prefix operator)
 * Given operator name and type of arg, return oper struct.
 *
 * IMPORTANT: the returned operator (if any) is only promised to be
 * coercion-compatible with the input datatype.  Do not use this if
 * you need an exact- or binary-compatible match.
 *
 * If no matching operator found, return NULL if noError is true,
 * raise an error if it is false.  pstate and location are used only to report
 * the error position; pass NULL/-1 if not available.
 *
 * NOTE: on success, the returned object is a syscache entry.  The caller
 * must ReleaseSysCache() the entry when done with it.
 */
export function left_oper(pstate: ParseState, op: List, arg_in: Oid, noError: boolean, location: number): HeapTupleData {
  const arg = [arg_in];
  const operOid = [0];
  let key_ok: boolean = false;
  const fgc_flags = [0];
  let fdresult: FuncDetailCode = FUNCDETAIL_NOTFOUND;
  let tup: HeapTupleData = null;
  const key = new OprCacheKey();
  // Try to find the mapping in the lookaside cache.
  key_ok = make_oper_cache_key(pstate, key, op, InvalidOid, arg[0], location);
  if (key_ok) {
    operOid[0] = find_oper_cache_entry(key);
    if (operOid[0] !== 0) {
      tup = SearchSysCache1(OPEROID, ObjectIdGetDatum(operOid[0]));
      if (tup !== null) {
        return tup;
      }
    }
  }
  // First try for an "exact" match.
  operOid[0] = OpernameGetOprid(op, InvalidOid, arg[0]);
  if (operOid[0] === 0) {
    // Otherwise, search for the most suitable candidate.
    let clist: _FuncCandidateList = null;
    // Get prefix operators of given name
    clist = OpernameGetCandidates(op, 108 /* 'l' */, false, fgc_flags);
    // No operators found? Then fail...
    if (clist !== null) {
      // The returned list has args in the form (0, oprright). Move the
      // useful data into args[0] to keep oper_select_candidate simple.
      // XXX we are assuming here that we may scribble on the list!
      let clisti: _FuncCandidateList = null;
      for (clisti = clist; clisti !== null; clisti = clisti.next) {
        clisti.args[0] = clisti.args[1];
      }
      // We must run oper_select_candidate even if only one candidate,
      // otherwise we may falsely return a non-type-compatible operator.
      fdresult = oper_select_candidate(1, arg, clist, operOid);
    }
  }
  if (operOid[0] !== 0) {
    tup = SearchSysCache1(OPEROID, ObjectIdGetDatum(operOid[0]));
  }
  if (tup !== null) {
    if (key_ok) {
      make_oper_cache_entry(key, operOid[0]);
    }
  } else if (!noError) {
    op_error(pstate, op, InvalidOid, arg[0], fdresult, fgc_flags[0], location);
  }
  return tup;
}

/**
 * op_signature_string
 *   Build a string representing an operator name, including arg type(s).
 *   The result is something like "integer + integer".
 *
 * This is typically used in the construction of operator-not-found error
 * messages.
 */
export function op_signature_string(op: List, arg1: Oid, arg2: Oid): Ptr {
  const argbuf = new StringInfoData();
  initStringInfo(argbuf);
  if (arg1 !== 0) {
    appendStringInfo(argbuf, "%s ", format_type_be(arg1));
  }
  appendStringInfoString(argbuf, NameListToString(op));
  appendStringInfo(argbuf, " %s", format_type_be(arg2));
  return argbuf.data; // return palloc'd string buffer
}

/** op_error - utility routine to complain about an unresolvable operator */
export function op_error(pstate: ParseState, op: List, arg1: Oid, arg2: Oid, fdresult: FuncDetailCode, fgc_flags: number, location: number): void {
  if (fdresult === FUNCDETAIL_MULTIPLE) {
    throw ereport(21, $c, 640, 'op_error')(errcode(84439172), errmsg("operator is not unique: %s", op_signature_string(op, arg1, arg2)), errdetail("Could not choose a best candidate operator."), errhint("You might need to add explicit type casts."), parser_errposition(pstate, location));
  } else {
    throw ereport(21, $c, 648, 'op_error')(errcode(52461700), errmsg("operator does not exist: %s", op_signature_string(op, arg1, arg2)), oper_lookup_failure_details(fgc_flags, arg1 === 0 || arg2 === 0), parser_errposition(pstate, location));
  }
}

/** Interpret the fgc_flags and issue a suitable detail or hint message. */
export function oper_lookup_failure_details(fgc_flags: number, is_unary_op: boolean): number {
  // If not FGC_NAME_VISIBLE, we shouldn't raise the question of whether the
  // arguments are wrong.  If the operator name was not schema-qualified,
  // it's helpful to distinguish between doesn't-exist-anywhere and
  // not-in-search-path; but if it was, there's really nothing to add to the
  // basic "operator does not exist" message.
  //
  // Note: we passed missing_ok = false to OpernameGetCandidates, so there's
  // no need to consider FGC_SCHEMA_EXISTS here: we'd have already thrown an
  // error if an explicitly-given schema doesn't exist.
  if ((fgc_flags & FGC_NAME_VISIBLE) === 0) {
    if (fgc_flags & FGC_SCHEMA_GIVEN) {
      return 0; // schema-qualified name
    } else if ((fgc_flags & FGC_NAME_EXISTS) === 0) {
      return errdetail("There is no operator of that name.");
    } else {
      return errdetail("An operator of that name exists, but it is not in the search_path.");
    }
  }
  // Otherwise, the problem must be incorrect argument type(s).
  if (is_unary_op) {
    errdetail("No operator of that name accepts the given argument type.");
    return errhint("You might need to add an explicit type cast.");
  } else {
    errdetail("No operator of that name accepts the given argument types.");
    return errhint("You might need to add explicit type casts.");
  }
}

/**
 * make_op()
 *   Operator expression construction.
 *
 * Transform operator expression ensuring type compatibility.
 * This is where some type conversion happens.
 *
 * last_srf should be a copy of pstate->p_last_srf from just before we
 * started transforming the operator's arguments; this is used for nested-SRF
 * detection.  If the caller will throw an error anyway for a set-returning
 * expression, it's okay to cheat and just pass pstate->p_last_srf.
 */
export function make_op(pstate: ParseState, opname: List, ltree: Node, rtree: Node, last_srf: Node, location: number): Expr {
  let ltypeId: Oid = 0;
  let rtypeId: Oid = 0;
  let tup: HeapTupleData = null;
  let opform: FormData_pg_operator = null;
  let nargs: number = 0;
  let args: List = null;
  let rettype: Oid = 0;
  let result: OpExpr = null;
  // Check it's not a postfix operator
  if (rtree === null) {
    throw ereport(21, $c, 727, 'make_op')(errcode(16801924), errmsg("postfix operators are not supported"));
  }
  // Select the operator
  if (ltree === null) {
    // prefix operator
    rtypeId = exprType(rtree);
    ltypeId = InvalidOid;
    tup = left_oper(pstate, opname, rtypeId, false, location);
  } else {
    // otherwise, binary operator
    ltypeId = exprType(ltree);
    rtypeId = exprType(rtree);
    tup = oper(pstate, opname, ltypeId, rtypeId, false, location);
  }
  opform = FormData_pg_operator.of(GETSTRUCT(tup));
  // Check it's not a shell
  if (opform.oprcode === 0) {
    throw ereport(21, $c, 751, 'make_op')(errcode(52461700), errmsg("operator is only a shell: %s", op_signature_string(opname, opform.oprleft, opform.oprright)), parser_errposition(pstate, location));
  }
  const declared_arg_types = new Uint32Array(2);
  const actual_arg_types = new Uint32Array(2);
  // Do typecasting and build the expression tree
  if (ltree === null) {
    // prefix operator
    args = list_make1_impl(T_List, list_make_ptr_cell(rtree));
    actual_arg_types[0] = rtypeId;
    declared_arg_types[0] = opform.oprright;
    nargs = 1;
  } else {
    // otherwise, binary operator
    args = list_make2_impl(T_List, list_make_ptr_cell(ltree), list_make_ptr_cell(rtree));
    actual_arg_types[0] = ltypeId;
    actual_arg_types[1] = rtypeId;
    declared_arg_types[0] = opform.oprleft;
    declared_arg_types[1] = opform.oprright;
    nargs = 2;
  }
  // enforce consistency with polymorphic argument and return types,
  // possibly adjusting return type or declared_arg_types (which will be
  // used as the cast destination by make_fn_arguments)
  rettype = enforce_generic_type_consistency(actual_arg_types, declared_arg_types, nargs, opform.oprresult, false);
  // Reject any attempt to call a function that takes or returns type
  // internal from SQL.  This is just like the check in ParseFuncOrColumn,
  // but for operator syntax.  (Despite that, we say "function" in the error
  // messages; doesn't seem worth having two sets of translatable strings.)
  for (let i: number = 0; i < nargs; i++) {
    if (declared_arg_types[i] === INTERNALOID) {
      throw ereport(21, $c, 799, 'make_op')(errcode(1088), errmsg("functions accepting type \"%s\" cannot be called explicitly", "internal"), parser_errposition(pstate, location));
    }
  }
  if (rettype === INTERNALOID) {
    throw ereport(21, $c, 806, 'make_op')(errcode(1088), errmsg("functions returning type \"%s\" cannot be called explicitly", "internal"), parser_errposition(pstate, location));
  }
  // perform the necessary typecasting of arguments
  make_fn_arguments(pstate, args, actual_arg_types, declared_arg_types);
  // and build the expression node
  result = makeNode(OpExpr, T_OpExpr);
  result.opno = oprid(tup);
  result.opfuncid = opform.oprcode;
  result.opresulttype = rettype;
  result.opretset = get_func_retset(opform.oprcode);
  // opcollid and inputcollid will be set by parse_collate.c
  result.args = args;
  result.location = location;
  // if it returns a set, check that's OK
  if (result.opretset) {
    check_srf_call_placement(pstate, last_srf, location);
    // ... and remember it for error checks at higher levels
    pstate.p_last_srf = result as any as Node;
  }
  ReleaseSysCache(tup);
  return result;
}

/**
 * make_scalar_array_op()
 *   Build expression tree for "scalar op ANY/ALL (array)" construct.
 */
export function make_scalar_array_op(pstate: ParseState, opname: List, useOr: boolean, ltree: Node, rtree: Node, location: number): Expr {
  let ltypeId: Oid = 0;
  let rtypeId: Oid = 0;
  let atypeId: Oid = 0;
  let res_atypeId: Oid = 0;
  let tup: HeapTupleData = null;
  let opform: FormData_pg_operator = null;
  let args: List = null;
  let rettype: Oid = 0;
  let result: ScalarArrayOpExpr = null;
  ltypeId = exprType(ltree);
  atypeId = exprType(rtree);
  // The right-hand input of the operator will be the element type of the
  // array.  However, if we currently have just an untyped literal on the
  // right, stay with that and hope we can resolve the operator.
  if (atypeId === UNKNOWNOID) {
    rtypeId = UNKNOWNOID;
  } else {
    rtypeId = get_base_element_type(atypeId);
    if (rtypeId === 0) {
      throw ereport(21, $c, 874, 'make_scalar_array_op')(errcode(151027844), errmsg("op ANY/ALL (array) requires array on right side"), parser_errposition(pstate, location));
    }
  }
  // Now resolve the operator
  tup = oper(pstate, opname, ltypeId, rtypeId, false, location);
  opform = FormData_pg_operator.of(GETSTRUCT(tup));
  // Check it's not a shell
  if (opform.oprcode === 0) {
    throw ereport(21, $c, 886, 'make_scalar_array_op')(errcode(52461700), errmsg("operator is only a shell: %s", op_signature_string(opname, opform.oprleft, opform.oprright)), parser_errposition(pstate, location));
  }
  args = list_make2_impl(T_List, list_make_ptr_cell(ltree), list_make_ptr_cell(rtree));
  const actual_arg_types = new Uint32Array(2);
  actual_arg_types[0] = ltypeId;
  actual_arg_types[1] = rtypeId;
  const declared_arg_types = new Uint32Array(2);
  declared_arg_types[0] = opform.oprleft;
  declared_arg_types[1] = opform.oprright;
  // enforce consistency with polymorphic argument and return types,
  // possibly adjusting return type or declared_arg_types (which will be
  // used as the cast destination by make_fn_arguments)
  rettype = enforce_generic_type_consistency(actual_arg_types, declared_arg_types, 2, opform.oprresult, false);
  // Check that operator result is boolean
  if (rettype !== BOOLOID) {
    throw ereport(21, $c, 915, 'make_scalar_array_op')(errcode(151027844), errmsg("op ANY/ALL (array) requires operator to yield boolean"), parser_errposition(pstate, location));
  }
  if (get_func_retset(opform.oprcode)) {
    throw ereport(21, $c, 920, 'make_scalar_array_op')(errcode(151027844), errmsg("op ANY/ALL (array) requires operator not to return a set"), parser_errposition(pstate, location));
  }
  // Now switch back to the array type on the right, arranging for any
  // needed cast to be applied.  Beware of polymorphic operators here;
  // enforce_generic_type_consistency may or may not have replaced a
  // polymorphic type with a real one.
  if (declared_arg_types[1] === 2283 || declared_arg_types[1] === 2277 || declared_arg_types[1] === 2776 || declared_arg_types[1] === 3500 || declared_arg_types[1] === 3831 || declared_arg_types[1] === 4537 || (declared_arg_types[1] === 5077 || declared_arg_types[1] === 5078 || declared_arg_types[1] === 5079 || declared_arg_types[1] === 5080 || declared_arg_types[1] === 4538)) {
    // assume the actual array type is OK
    res_atypeId = atypeId;
  } else {
    res_atypeId = get_array_type(declared_arg_types[1]);
    if (res_atypeId === 0) {
      throw ereport(21, $c, 940, 'make_scalar_array_op')(errcode(67137668), errmsg("could not find array type for data type %s", format_type_be(declared_arg_types[1])), parser_errposition(pstate, location));
    }
  }
  actual_arg_types[1] = atypeId;
  declared_arg_types[1] = res_atypeId;
  // perform the necessary typecasting of arguments
  make_fn_arguments(pstate, args, actual_arg_types, declared_arg_types);
  // and build the expression node
  result = makeNode(ScalarArrayOpExpr, T_ScalarArrayOpExpr);
  result.opno = oprid(tup);
  result.opfuncid = opform.oprcode;
  result.hashfuncid = InvalidOid;
  result.negfuncid = InvalidOid;
  result.useOr = useOr;
  // inputcollid will be set by parse_collate.c
  result.args = args;
  result.location = location;
  ReleaseSysCache(tup);
  return result;
}

// Lookaside cache to speed operator lookup.  Possibly this should be in
// a separate module under utils/cache/ ?
//
// The idea here is that the mapping from operator name and given argument
// types is constant for a given search path (or single specified schema OID)
// so long as the contents of pg_operator and pg_cast don't change.  And that
// mapping is pretty expensive to compute, especially for ambiguous operators;
// this is mainly because there are a *lot* of instances of popular operator
// names such as "=", and we have to check each one to see which is the
// best match.  So once we have identified the correct mapping, we save it
// in a cache that need only be flushed on pg_operator or pg_cast change.
// (pg_cast must be considered because changes in the set of implicit casts
// affect the set of applicable operators for any given input datatype.)
//
// XXX in principle, ALTER TABLE ... INHERIT could affect the mapping as
// well, but we disregard that since there's no convenient way to find out
// about it, and it seems a pretty far-fetched corner-case anyway.
//
// Note: at some point it might be worth doing a similar cache for function
// lookups.  However, the potential gain is a lot less since (a) function
// names are generally not overloaded as heavily as operator names, and
// (b) we'd have to flush on pg_proc updates, which are probably a good
// deal more common than pg_operator updates.
// The operator cache hashtable
export let OprCacheHash: HTAB = null;
export function set_OprCacheHash(v: HTAB): HTAB { return (OprCacheHash = v); }

/**
 * make_oper_cache_key
 *   Fill the lookup key struct given operator name and arg types.
 *
 * Returns true if successful, false if the search_path overflowed
 * (hence no caching is possible).
 *
 * pstate/location are used only to report the error position; pass NULL/-1
 * if not available.
 */
export function make_oper_cache_key(pstate: ParseState, key: OprCacheKey, opname: List, ltypeId: Oid, rtypeId: Oid, location: number): boolean {
  const schemaname = [null] as Arr<Ptr>;
  const opername = [null] as Arr<Ptr>;
  // deconstruct the name list
  DeconstructQualifiedName(opname, schemaname, opername);
  // ensure zero-fill for stable hashing
  key.$zero();
  // save operator name and input types into key
  strlcpy(key.oprname, opername[0], NAMEDATALEN);
  key.left_arg = ltypeId;
  key.right_arg = rtypeId;
  if (schemaname[0]) {
    const pcbstate = new ParseCallbackState();
    // search only in exact schema given
    setup_parser_errposition_callback(pcbstate, pstate, location);
    key.search_path[0] = LookupExplicitNamespace(schemaname[0], false);
    cancel_parser_errposition_callback(pcbstate);
  } else {
    // get the active search path
    if (fetch_search_path_array(key.search_path, MAX_CACHED_PATH_LEN) > MAX_CACHED_PATH_LEN) {
      return false; // oops, didn't fit
    }
  }
  return true;
}

/**
 * find_oper_cache_entry
 *
 * Look for a cache entry matching the given key.  If found, return the
 * contained operator OID, else return InvalidOid.
 */
export function find_oper_cache_entry(key: OprCacheKey): Oid {
  let oprentry: OprCacheEntry = null;
  if (OprCacheHash === null) {
    // First time through: initialize the hash table
    const ctl = new HASHCTL();
    ctl.keysize = OprCacheKey.$size;
    ctl.entrysize = sizeof(OprCacheEntry), ctl.$entry = OprCacheEntry;
    OprCacheHash = hash_create($("Operator lookup cache"), 256n, ctl, HASH_ELEM | HASH_BLOBS);
    // Arrange to flush cache on pg_operator and pg_cast changes
    CacheRegisterSyscacheCallback(OPERNAMENSP, InvalidateOprCacheCallBack, 0);
    CacheRegisterSyscacheCallback(CASTSOURCETARGET, InvalidateOprCacheCallBack, 0);
  }
  // Look for an existing entry
  oprentry = hash_search(OprCacheHash, key, HASH_FIND, null);
  if (oprentry === null) {
    return InvalidOid;
  }
  return oprentry.opr_oid;
}

/**
 * make_oper_cache_entry
 *
 * Insert a cache entry for the given key.
 */
export function make_oper_cache_entry(key: OprCacheKey, opr_oid: Oid): void {
  let oprentry: OprCacheEntry = null;
  oprentry = hash_search(OprCacheHash, key, HASH_ENTER, null);
  oprentry.opr_oid = opr_oid;
}

/** Callback for pg_operator and pg_cast inval events */
export function InvalidateOprCacheCallBack(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  let hentry: OprCacheEntry = null;
  const status = new HASH_SEQ_STATUS();
  // Currently we just flush all entries; hard to be smarter ...
  hash_seq_init(status, OprCacheHash);
  while ((hentry = hash_seq_search(status)) !== null) {
    if (hash_search(OprCacheHash, hentry, HASH_REMOVE, null) === null) {
      throw elog(21, $c, 1125, 'InvalidateOprCacheCallBack')("hash table corrupted");
    }
  }
}
