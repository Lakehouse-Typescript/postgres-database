// like_support.c
//   Planner support functions for LIKE, regex, and related operators.
//
// These routines handle special optimization of operators that can be
// used with index scans even though they are not known to the executor's
// indexscan machinery.  The key idea is that these operators allow us
// to derive approximate indexscan qual clauses, such that any tuples
// that pass the operator clause itself must also satisfy the simpler
// indexscan condition(s).  Then we can use the indexscan machinery
// to avoid scanning as much of the table as we'd otherwise have to,
// while applying the original operator as a qpqual condition to ensure
// we deliver only the tuples we want.  (In essence, we're using a regular
// index as if it were a lossy index.)
//
// An example of what we're doing is
//     textfield LIKE 'abc%def'
// from which we can generate the indexscanable conditions
//     textfield >= 'abc' AND textfield < 'abd'
// which allow efficient scanning of an index on textfield.
// (In reality, character set and collation issues make the transformation
// from LIKE to indexscan limits rather harder than one might think ...
// but that's the basic idea.)
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/like_support.c
import { lappend, list_make1_impl } from '../../nodes/list.ts';
import { makeConst, make_opclause } from '../../nodes/makefuncs.ts';
import { exprType } from '../../nodes/nodeFuncs.ts';
import { byteain } from './bytea.ts';
import { datumCopy } from './datum.ts';
import { namein, nameout } from './name.ts';
import { pg_iswcased, pg_newlocale_from_collation } from './pg_locale.ts';
import { regexp_fixed_prefix } from './regexp.ts';
import { get_restriction_variable, histogram_selectivity, ineq_histogram_selectivity, mcv_selectivity, var_eq_const } from './selfuncs.ts';
import { cstring_to_text, text_to_cstring, varstr_cmp } from './varlena.ts';
import { get_collation_isdeterministic, get_negator, get_opcode, op_in_opfamily } from '../cache/lsyscache.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, FunctionCall2Coll, fmgr_info, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { pg_database_encoding_character_incrementer, pg_database_encoding_max_length, pg_mb2wchar_with_len, pg_mbcliplen, pg_wchar2mb_with_len } from '../mb/mbutils.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { C_COLLATION_OID, DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { BpcharEqualOperator, BpcharGreaterEqualOperator, BpcharLessOperator, BpcharPatternGreaterEqualOperator, BpcharPatternLessOperator, ByteaEqualOperator, ByteaGreaterEqualOperator, ByteaLessOperator, NameEqualTextOperator, NameGreaterEqualTextOperator, NameLessTextOperator, TextEqualOperator, TextGreaterEqualOperator, TextLessOperator, TextPatternGreaterEqualOperator, TextPatternLessOperator, TextPrefixOperator } from '../../../include/catalog/pg_operator_d.ts';
import { BPCHAR_PATTERN_BTREE_FAM_OID, TEXT_PATTERN_BTREE_FAM_OID, TEXT_SPGIST_FAM_OID } from '../../../include/catalog/pg_opfamily_d.ts';
import { FormData_pg_statistic } from '../../../include/catalog/pg_statistic.ts';
import { BOOLOID, BPCHAROID, BYTEAOID, NAMEOID, TEXTOID, VARCHAROID } from '../../../include/catalog/pg_type_d.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { is_funcclause, is_opclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { T_Const, T_List, T_SupportRequestIndexCondition, T_SupportRequestSelectivity } from '../../../include/nodes/nodes.ts';
import { list_make_ptr_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { DEFAULT_MATCH_SEL, VariableStatData } from '../../../include/utils/selfuncs.ts';
import { $, Arr, Datum, Ptr, memcpy, numbers, subArr, typed } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt32, DatumGetObjectId, DatumGetPointer, Float8GetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pow, strlen } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { mbcharacter_incrementer, pg_wchar } from '../../../include/mb/pg_wchar.ts';
import type { Node, Selectivity } from '../../../include/nodes/nodes.ts';
import type { PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Const, Expr, FuncExpr, OpExpr } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestIndexCondition, SupportRequestSelectivity } from '../../../include/nodes/supportnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { pg_locale_struct } from '../../../include/utils/pg_locale.ts';

export const FULL_WILDCARD_SEL = 5;
export const ANY_CHAR_SEL = 0.9;
export const FIXED_CHAR_SEL = 0.2;
export const CHAR_RANGE_SEL = 0.25;
export const PARTIAL_WILDCARD_SEL = 2;
export const Pattern_Type_Like: number = 0;
export const Pattern_Type_Like_IC: number = 1;
export const Pattern_Type_Regex: number = 2;
export const Pattern_Type_Regex_IC: number = 3;
export const Pattern_Type_Prefix: number = 4;
export const Pattern_Prefix_None: number = 0;
export const Pattern_Prefix_Partial: number = 1;
export const Pattern_Prefix_Exact: number = 2;

export type Pattern_Type = number;

export type Pattern_Prefix_Status = number;

/** For error reports. */
const $c = 'like_support.c';

// non-collatable comparisons, eg for bytea, are always deterministic

/** Planner support functions for LIKE, regex, and related operators */
export function textlike_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  return like_regex_support(rawreq, Pattern_Type_Like) ?? 0;
}

export function texticlike_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  return like_regex_support(rawreq, Pattern_Type_Like_IC) ?? 0;
}

export function textregexeq_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  return like_regex_support(rawreq, Pattern_Type_Regex) ?? 0;
}

export function texticregexeq_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  return like_regex_support(rawreq, Pattern_Type_Regex_IC) ?? 0;
}

export function text_starts_with_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  return like_regex_support(rawreq, Pattern_Type_Prefix) ?? 0;
}

/** Common code for the above */
export function like_regex_support(rawreq: Node, ptype: number): Node {
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestSelectivity) {
    // Make a selectivity estimate for a function call, just as we'd do if
    // the call was via the corresponding operator.
    const req: SupportRequestSelectivity = rawreq as any as SupportRequestSelectivity;
    let s1: Selectivity = 0;
    if (req.is_join) {
      // For the moment we just punt.  If patternjoinsel is ever
      // improved to do better, this should be made to call it.
      s1 = DEFAULT_MATCH_SEL;
    } else {
      // Share code with operator restriction selectivity functions
      s1 = patternsel_common(req.root, InvalidOid, req.funcid, req.args, req.varRelid, req.inputcollid, ptype, false);
    }
    req.selectivity = s1;
    ret = req as any as Node;
  } else if (rawreq.type === T_SupportRequestIndexCondition) {
    // Try to convert operator/function call to index conditions
    const req: SupportRequestIndexCondition = rawreq as any as SupportRequestIndexCondition;
    // Currently we have no "reverse" match operators with the pattern on
    // the left, so we only need consider cases with the indexkey on the
    // left.
    if (req.indexarg !== 0) {
      return null;
    }
    if (is_opclause(req.node)) {
      const clause: OpExpr = req.node as any as OpExpr;
      ret = match_pattern_prefix(list_nth_cell(clause.args, 0).ptr_value, list_nth_cell(clause.args, 1).ptr_value, ptype, clause.inputcollid, req.opfamily, req.indexcollation) as any as Node;
    } else if (is_funcclause(req.node)) {
      // be paranoid
      const clause: FuncExpr = req.node as any as FuncExpr;
      ret = match_pattern_prefix(list_nth_cell(clause.args, 0).ptr_value, list_nth_cell(clause.args, 1).ptr_value, ptype, clause.inputcollid, req.opfamily, req.indexcollation) as any as Node;
    }
  }
  return ret;
}

/**
 * match_pattern_prefix
 *   Try to generate an indexqual for a LIKE or regex operator.
 */
export function match_pattern_prefix(leftop: Node, rightop: Node, ptype: number, expr_coll: Oid, opfamily: Oid, indexcollation: Oid): List {
  let result: List = null;
  let patt: Const = null;
  const prefix = [null] as Arr<Const>;
  let pstatus: number = 0;
  let ldatatype: Oid = 0;
  let rdatatype: Oid = 0;
  let eqopr: Oid = 0;
  let ltopr: Oid = 0;
  let geopr: Oid = 0;
  let preopr: Oid = InvalidOid;
  let collation_aware: boolean = false;
  let expr: Expr = null;
  let greaterstr: Const = null;
  // Can't do anything with a non-constant or NULL pattern argument.
  //
  // Note that since we restrict ourselves to cases with a hard constant on
  // the RHS, it's a-fortiori a pseudoconstant, and we don't need to worry
  // about verifying that.
  if (rightop.type !== T_Const || (rightop as any as Const).constisnull) {
    return null;
  }
  patt = rightop as any as Const;
  // Try to extract a fixed prefix from the pattern.
  pstatus = pattern_fixed_prefix(patt, ptype, expr_coll, prefix, null);
  // fail if no fixed prefix
  if (pstatus === Pattern_Prefix_None) {
    return null;
  }
  // Identify the operators we want to use, based on the type of the
  // left-hand argument.  Usually these are just the type's regular
  // comparison operators, but if we are considering one of the semi-legacy
  // "pattern" opclasses, use the "pattern" operators instead.  Those are
  // not collation-sensitive but always use C collation, as we want.  The
  // selected operators also determine the needed type of the prefix
  // constant.
  ldatatype = exprType(leftop);
  switch (ldatatype) {
    case TEXTOID:
      if (opfamily === TEXT_PATTERN_BTREE_FAM_OID) {
        eqopr = TextEqualOperator;
        ltopr = TextPatternLessOperator;
        geopr = TextPatternGreaterEqualOperator;
        collation_aware = false;
      } else if (opfamily === TEXT_SPGIST_FAM_OID) {
        eqopr = TextEqualOperator;
        ltopr = TextPatternLessOperator;
        geopr = TextPatternGreaterEqualOperator;
        // This opfamily has direct support for prefixing
        preopr = TextPrefixOperator;
        collation_aware = false;
      } else {
        eqopr = TextEqualOperator;
        ltopr = TextLessOperator;
        geopr = TextGreaterEqualOperator;
        collation_aware = true;
      }
      rdatatype = TEXTOID;
      break;
    case NAMEOID:
      // Note that here, we need the RHS type to be text, so that the
      // comparison value isn't improperly truncated to NAMEDATALEN.
      eqopr = NameEqualTextOperator;
      ltopr = NameLessTextOperator;
      geopr = NameGreaterEqualTextOperator;
      collation_aware = true;
      rdatatype = TEXTOID;
      break;
    case BPCHAROID:
      if (opfamily === BPCHAR_PATTERN_BTREE_FAM_OID) {
        eqopr = BpcharEqualOperator;
        ltopr = BpcharPatternLessOperator;
        geopr = BpcharPatternGreaterEqualOperator;
        collation_aware = false;
      } else {
        eqopr = BpcharEqualOperator;
        ltopr = BpcharLessOperator;
        geopr = BpcharGreaterEqualOperator;
        collation_aware = true;
      }
      rdatatype = BPCHAROID;
      break;
    case BYTEAOID:
      eqopr = ByteaEqualOperator;
      ltopr = ByteaLessOperator;
      geopr = ByteaGreaterEqualOperator;
      collation_aware = false;
      rdatatype = BYTEAOID;
      break;
    default:
      // Can't get here unless we're attached to the wrong operator
      return null;
  }
  // If necessary, coerce the prefix constant to the right type.  The given
  // prefix constant is either text or bytea type, therefore the only case
  // where we need to do anything is when converting text to bpchar.  Those
  // two types are binary-compatible, so relabeling the Const node is
  // sufficient.
  if (prefix[0].consttype !== rdatatype) {
    prefix[0].consttype = rdatatype;
  }
  // If we found an exact-match pattern, generate an "=" indexqual.
  //
  // Here and below, check to see whether the desired operator is actually
  // supported by the index opclass, and fail quietly if not.  This allows
  // us to not be concerned with specific opclasses (except for the legacy
  // "pattern" cases); any index that correctly implements the operators
  // will work.
  //
  // This case will work for LIKE/regex expressions with nondeterministic
  // collation, so long as the index's collation is the same.  If the
  // expression's collation is deterministic, we can even use an index whose
  // collation differs from the expression's.  All deterministic collations
  // agree on equality (it's bitwise), while we assume that an index with
  // nondeterministic collation will return a superset of the bitwise-equal
  // entries.  Since the "=" indexqual is marked as lossy by default, we'll
  // apply the LIKE/regex operator as a recheck, and that will filter out
  // any non-matching entries.
  if (pstatus === Pattern_Prefix_Exact) {
    if (!op_in_opfamily(eqopr, opfamily)) {
      return null;
    }
    if (indexcollation !== expr_coll && (expr_coll !== 0 && !get_collation_isdeterministic(expr_coll))) {
      return null;
    }
    expr = make_opclause(eqopr, BOOLOID, false, leftop as any as Expr, prefix[0], InvalidOid, indexcollation);
    result = list_make1_impl(T_List, list_make_ptr_cell(expr));
    return result;
  }
  // Anything other than Pattern_Prefix_Exact is not supported if the
  // expression collation is nondeterministic.  The optimized equality or
  // prefix tests use bytewise comparisons, which is not consistent with
  // nondeterministic collations.
  if (expr_coll !== 0 && !get_collation_isdeterministic(expr_coll)) {
    return null;
  }
  // Otherwise, we have a nonempty required prefix of the values.  Some
  // opclasses support prefix checks directly, otherwise we'll try to
  // generate a range constraint.
  if (preopr !== 0 && op_in_opfamily(preopr, opfamily)) {
    expr = make_opclause(preopr, BOOLOID, false, leftop as any as Expr, prefix[0], InvalidOid, indexcollation);
    result = list_make1_impl(T_List, list_make_ptr_cell(expr));
    return result;
  }
  // Since we need a range constraint, it's only going to work reliably if
  // the index is collation-insensitive or has "C" collation.  Note that
  // here we are looking at the index's collation, not the expression's
  // collation -- this test is *not* dependent on the LIKE/regex operator's
  // collation.
  if (collation_aware && !pg_newlocale_from_collation(indexcollation).collate_is_c) {
    return null;
  }
  // We can always say "x >= prefix".
  if (!op_in_opfamily(geopr, opfamily)) {
    return null;
  }
  expr = make_opclause(geopr, BOOLOID, false, leftop as any as Expr, prefix[0], InvalidOid, indexcollation);
  result = list_make1_impl(T_List, list_make_ptr_cell(expr));
  // If we can create a string larger than the prefix, we can say
  // "x < greaterstr".  NB: we rely on make_greater_string() to generate
  // a guaranteed-greater string, not just a probably-greater string.
  // In general this is only guaranteed in C locale, so we'd better be
  // using a C-locale index collation.
  if (!op_in_opfamily(ltopr, opfamily)) {
    return result;
  }
  const ltproc = new FmgrInfo();
  fmgr_info(get_opcode(ltopr), ltproc);
  greaterstr = make_greater_string(prefix[0], ltproc, indexcollation);
  if (greaterstr) {
    expr = make_opclause(ltopr, BOOLOID, false, leftop as any as Expr, greaterstr, InvalidOid, indexcollation);
    result = lappend(result, expr);
  }
  return result;
}

/**
 * patternsel_common - generic code for pattern-match restriction selectivity.
 *
 * To support using this from either the operator or function paths, caller
 * may pass either operator OID or underlying function OID; we look up the
 * latter from the former if needed.  (We could just have patternsel() call
 * get_opcode(), but the work would be wasted if we don't have a need to
 * compare a fixed prefix to the pg_statistic data.)
 *
 * Note that oprid and/or opfuncid should be for the positive-match operator
 * even when negate is true.
 */
export function patternsel_common(root: PlannerInfo, oprid: Oid, opfuncid: Oid, args: List, varRelid: number, collation: Oid, ptype: number, negate: boolean): number {
  const other = [null] as Arr<Node>;
  const varonleft = [false];
  let constval: Datum = 0;
  let consttype: Oid = 0;
  let vartype: Oid = 0;
  let rdatatype: Oid = 0;
  let eqopr: Oid = 0;
  let ltopr: Oid = 0;
  let geopr: Oid = 0;
  let pstatus: number = 0;
  let patt: Const = null;
  const prefix = [null] as Arr<Const>;
  const rest_selec = [0];
  let nullfrac: number = 0;
  let result: number = 0;
  // Initialize result to the appropriate default estimate depending on
  // whether it's a match or not-match operator.
  if (negate) {
    result = 1 - DEFAULT_MATCH_SEL;
  } else {
    result = DEFAULT_MATCH_SEL;
  }
  const vardata = new VariableStatData();
  // If expression is not variable op constant, then punt and return the
  // default estimate.
  if (!get_restriction_variable(root, args, varRelid, vardata, other, varonleft)) {
    return result;
  }
  if (!varonleft[0] || other[0].type !== T_Const) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return result;
  }
  // If the constant is NULL, assume operator is strict and return zero, ie,
  // operator will never return TRUE.  (It's zero even for a negator op.)
  if ((other[0] as any as Const).constisnull) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return 0;
  }
  constval = (other[0] as any as Const).constvalue;
  consttype = (other[0] as any as Const).consttype;
  // The right-hand const is type text or bytea for all supported operators.
  // We do not expect to see binary-compatible types here, since
  // const-folding should have relabeled the const to exactly match the
  // operator's declared type.
  if (consttype !== TEXTOID && consttype !== BYTEAOID) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return result;
  }
  // Similarly, the exposed type of the left-hand side should be one of
  // those we know.  (Do not look at vardata.atttype, which might be
  // something binary-compatible but different.)  We can use it to identify
  // the comparison operators and the required type of the comparison
  // constant, much as in match_pattern_prefix().
  vartype = vardata.vartype;
  switch (vartype) {
    case TEXTOID:
      eqopr = TextEqualOperator;
      ltopr = TextLessOperator;
      geopr = TextGreaterEqualOperator;
      rdatatype = TEXTOID;
      break;
    case NAMEOID:
      // Note that here, we need the RHS type to be text, so that the
      // comparison value isn't improperly truncated to NAMEDATALEN.
      eqopr = NameEqualTextOperator;
      ltopr = NameLessTextOperator;
      geopr = NameGreaterEqualTextOperator;
      rdatatype = TEXTOID;
      break;
    case BPCHAROID:
      eqopr = BpcharEqualOperator;
      ltopr = BpcharLessOperator;
      geopr = BpcharGreaterEqualOperator;
      rdatatype = BPCHAROID;
      break;
    case BYTEAOID:
      eqopr = ByteaEqualOperator;
      ltopr = ByteaLessOperator;
      geopr = ByteaGreaterEqualOperator;
      rdatatype = BYTEAOID;
      break;
    default:
      // Can't get here unless we're attached to the wrong operator
      if (vardata.statsTuple !== null) {
        vardata.freefunc(vardata.statsTuple);
      }
      return result;
  }
  // Grab the nullfrac for use below.
  if (vardata.statsTuple !== null) {
    let stats: FormData_pg_statistic = null;
    stats = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple));
    nullfrac = stats.stanullfrac;
  }
  // Pull out any fixed prefix implied by the pattern, and estimate the
  // fractional selectivity of the remainder of the pattern.  Unlike many
  // other selectivity estimators, we use the pattern operator's actual
  // collation for this step.  This is not because we expect the collation
  // to make a big difference in the selectivity estimate (it seldom would),
  // but because we want to be sure we cache compiled regexps under the
  // right cache key, so that they can be re-used at runtime.
  patt = other[0] as any as Const;
  pstatus = pattern_fixed_prefix(patt, ptype, collation, prefix, rest_selec);
  // If necessary, coerce the prefix constant to the right type.  The only
  // case where we need to do anything is when converting text to bpchar.
  // Those two types are binary-compatible, so relabeling the Const node is
  // sufficient.
  if (prefix[0] !== null && prefix[0].consttype !== rdatatype) {
    prefix[0].consttype = rdatatype;
  }
  if (pstatus === Pattern_Prefix_Exact) {
    // Pattern specifies an exact match, so estimate as for '='
    result = var_eq_const(vardata, eqopr, collation, prefix[0].constvalue, false, true, false);
  } else {
    // Not exact-match pattern.  If we have a sufficiently large
    // histogram, estimate selectivity for the histogram part of the
    // population by counting matches in the histogram.  If not, estimate
    // selectivity of the fixed prefix and remainder of pattern
    // separately, then combine the two to get an estimate of the
    // selectivity for the part of the column population represented by
    // the histogram.  (For small histograms, we combine these
    // approaches.)
    //
    // We then add up data for any most-common-values values; these are
    // not in the histogram population, and we can get exact answers for
    // them by applying the pattern operator, so there's no reason to
    // approximate.  (If the MCVs cover a significant part of the total
    // population, this gives us a big leg up in accuracy.)
    let selec: Selectivity = 0;
    const hist_size = [0];
    let mcv_selec: number = 0;
    const sumcommon = [0];
    // Try to use the histogram entries to get selectivity
    if (opfuncid === 0) {
      opfuncid = get_opcode(oprid);
    }
    const opproc = new FmgrInfo();
    fmgr_info(opfuncid, opproc);
    selec = histogram_selectivity(vardata, opproc, collation, constval, true, 10, 1, hist_size);
    // If not at least 100 entries, use the heuristic method
    if (hist_size[0] < 100) {
      let heursel: Selectivity = 0;
      let prefixsel: Selectivity = 0;
      if (pstatus === Pattern_Prefix_Partial) {
        prefixsel = prefix_selectivity(root, vardata, eqopr, ltopr, geopr, collation, prefix[0]);
      } else {
        prefixsel = 1;
      }
      heursel = prefixsel * rest_selec[0];
      if (selec < 0) {
        // fewer than 10 histogram entries?
        selec = heursel;
      } else {
        // For histogram sizes from 10 to 100, we combine the
        // histogram and heuristic selectivities, putting increasingly
        // more trust in the histogram for larger sizes.
        const hist_weight: number = hist_size[0] / 100;
        selec = selec * hist_weight + heursel * (1 - hist_weight);
      }
    }
    // In any case, don't believe extremely small or large estimates.
    if (selec < 0.0001) {
      selec = 0.0001;
    } else if (selec > 0.9999) {
      selec = 0.9999;
    }
    // If we have most-common-values info, add up the fractions of the MCV
    // entries that satisfy MCV OP PATTERN.  These fractions contribute
    // directly to the result selectivity.  Also add up the total fraction
    // represented by MCV entries.
    mcv_selec = mcv_selectivity(vardata, opproc, collation, constval, true, sumcommon);
    // Now merge the results from the MCV and histogram calculations,
    // realizing that the histogram covers only the non-null values that
    // are not listed in MCV.
    selec *= 1 - nullfrac - sumcommon[0];
    selec += mcv_selec;
    result = selec;
  }
  // now adjust if we wanted not-match rather than match
  if (negate) {
    result = 1 - result - nullfrac;
  }
  // result should be in range, but make sure...
  if (result < 0) {
    result = 0;
  } else if (result > 1) {
    result = 1;
  }
  if (prefix[0]) {
    pfree(DatumGetPointer(prefix[0].constvalue));
    pfree(prefix[0]);
  }
  if (vardata.statsTuple !== null) {
    vardata.freefunc(vardata.statsTuple);
  }
  return result;
}

/** Fix impedance mismatch between SQL-callable functions and patternsel_common */
export function patternsel(fcinfo: FunctionCallInfoBaseData, ptype: number, negate: boolean): number {
  const root: PlannerInfo = DatumGetPointer(fcinfo.args[0].value);
  let operator: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const args: List = DatumGetPointer(fcinfo.args[2].value);
  const varRelid: number = DatumGetInt32(fcinfo.args[3].value);
  const collation: Oid = fcinfo.fncollation;
  // If this is for a NOT LIKE or similar operator, get the corresponding
  // positive-match operator and work with that.
  if (negate) {
    operator = get_negator(operator);
    if (operator === 0) {
      throw elog(21, $c, 783, 'patternsel')("patternsel called for operator without a negator");
    }
  }
  return patternsel_common(root, operator, InvalidOid, args, varRelid, collation, ptype, negate);
}

/** regexeqsel    - Selectivity of regular-expression pattern match. */
export function regexeqsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternsel(fcinfo, Pattern_Type_Regex, false));
}

/** icregexeqsel  - Selectivity of case-insensitive regex match. */
export function icregexeqsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternsel(fcinfo, Pattern_Type_Regex_IC, false));
}

/** likesel      - Selectivity of LIKE pattern match. */
export function likesel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternsel(fcinfo, Pattern_Type_Like, false));
}

/** prefixsel      - selectivity of prefix operator */
export function prefixsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternsel(fcinfo, Pattern_Type_Prefix, false));
}

/** iclikesel      - Selectivity of ILIKE pattern match. */
export function iclikesel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternsel(fcinfo, Pattern_Type_Like_IC, false));
}

/** regexnesel    - Selectivity of regular-expression pattern non-match. */
export function regexnesel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternsel(fcinfo, Pattern_Type_Regex, true));
}

/** icregexnesel  - Selectivity of case-insensitive regex non-match. */
export function icregexnesel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternsel(fcinfo, Pattern_Type_Regex_IC, true));
}

/** nlikesel    - Selectivity of LIKE pattern non-match. */
export function nlikesel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternsel(fcinfo, Pattern_Type_Like, true));
}

/** icnlikesel    - Selectivity of ILIKE pattern non-match. */
export function icnlikesel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternsel(fcinfo, Pattern_Type_Like_IC, true));
}

/** patternjoinsel    - Generic code for pattern-match join selectivity. */
export function patternjoinsel(fcinfo: FunctionCallInfoBaseData, ptype: number, negate: boolean): number {
  // For the moment we just punt.
  return negate ? 1 - DEFAULT_MATCH_SEL : DEFAULT_MATCH_SEL;
}

/** regexeqjoinsel  - Join selectivity of regular-expression pattern match. */
export function regexeqjoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternjoinsel(fcinfo, Pattern_Type_Regex, false));
}

/** icregexeqjoinsel  - Join selectivity of case-insensitive regex match. */
export function icregexeqjoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternjoinsel(fcinfo, Pattern_Type_Regex_IC, false));
}

/** likejoinsel      - Join selectivity of LIKE pattern match. */
export function likejoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternjoinsel(fcinfo, Pattern_Type_Like, false));
}

/** prefixjoinsel      - Join selectivity of prefix operator */
export function prefixjoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternjoinsel(fcinfo, Pattern_Type_Prefix, false));
}

/** iclikejoinsel      - Join selectivity of ILIKE pattern match. */
export function iclikejoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternjoinsel(fcinfo, Pattern_Type_Like_IC, false));
}

/** regexnejoinsel  - Join selectivity of regex non-match. */
export function regexnejoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternjoinsel(fcinfo, Pattern_Type_Regex, true));
}

/** icregexnejoinsel  - Join selectivity of case-insensitive regex non-match. */
export function icregexnejoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternjoinsel(fcinfo, Pattern_Type_Regex_IC, true));
}

/** nlikejoinsel    - Join selectivity of LIKE pattern non-match. */
export function nlikejoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternjoinsel(fcinfo, Pattern_Type_Like, true));
}

/** icnlikejoinsel    - Join selectivity of ILIKE pattern non-match. */
export function icnlikejoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  return Float8GetDatum(patternjoinsel(fcinfo, Pattern_Type_Like_IC, true));
}

// Pattern analysis functions
//
// These routines support analysis of LIKE and regular-expression patterns
// by the planner/optimizer.  It's important that they agree with the
// regular-expression code in backend/regex/ and the LIKE code in
// backend/utils/adt/like.c.  Also, the computation of the fixed prefix
// must be conservative: if we report a string longer than the true fixed
// prefix, the query may produce actually wrong answers, rather than just
// getting a bad selectivity estimate!

/**
 * Extract the fixed prefix, if any, for a pattern.
 *
 * *prefix is set to a palloc'd prefix string (in the form of a Const node),
 * or to NULL if no fixed prefix exists for the pattern.
 * If rest_selec is not NULL, *rest_selec is set to an estimate of the
 * selectivity of the remainder of the pattern (without any fixed prefix).
 * The prefix Const has the same type (TEXT or BYTEA) as the input pattern.
 *
 * The return value distinguishes no fixed prefix, a partial prefix,
 * or an exact-match-only pattern.
 */
export function like_fixed_prefix(patt_const: Const, prefix_const: Arr<Const>, rest_selec: Arr<Selectivity>): number {
  let match: Ptr = null;
  let patt: Ptr = null;
  let pattlen: number = 0;
  const typeid: Oid = patt_const.consttype;
  let pos: number = 0;
  let match_pos: number = 0;
  // the right-hand const is type text or bytea
  if (typeid !== BYTEAOID) {
    patt = text_to_cstring(DatumGetPointer(patt_const.constvalue));
    pattlen = strlen(patt) | 0;
  } else {
    const bstr: Ptr = pg_detoast_datum_packed(DatumGetPointer(patt_const.constvalue));
    pattlen = VARSIZE_ANY_EXHDR(bstr) | 0;
    patt = palloc(pattlen);
    memcpy(patt, VARDATA_ANY(bstr), pattlen);
  }
  match = palloc(pattlen + 1);
  match_pos = 0;
  for (pos = 0; pos < pattlen; pos++) {
    // % and _ are wildcard characters in LIKE
    if (patt.$m.i8[patt.$o + pos] === 37 /* '%' */ || patt.$m.i8[patt.$o + pos] === 95 /* '_' */) {
      break;
    }
    // Backslash escapes the next character
    if (patt.$m.i8[patt.$o + pos] === 92 /* '\' */) {
      pos++;
      if (pos >= pattlen) {
        break;
      }
    }
    match.$m.i8[match.$o + match_pos++] = patt.$m.i8[patt.$o + pos];
  }
  match.$m.i8[match.$o + match_pos] = 0 /* \x0 */;
  if (typeid !== BYTEAOID) {
    prefix_const[0] = string_to_const(match, typeid);
  } else {
    prefix_const[0] = string_to_bytea_const(match, match_pos);
  }
  if (rest_selec !== null) {
    rest_selec[0] = like_selectivity(patt.$add(pos), pattlen - pos, false);
  }
  pfree(patt);
  pfree(match);
  // in LIKE, an empty pattern is an exact match!
  if (pos === pattlen) {
    return Pattern_Prefix_Exact; // reached end of pattern, so exact
  }
  if (match_pos > 0) {
    return Pattern_Prefix_Partial;
  }
  return Pattern_Prefix_None;
}

/**
 * Case-insensitive variant of like_fixed_prefix().  Multibyte and
 * locale-aware for detecting cased characters.
 */
export function like_fixed_prefix_ci(patt_const: Const, collation: Oid, prefix_const: Arr<Const>, rest_selec: Arr<Selectivity>): number {
  const val: Ptr = pg_detoast_datum_packed(DatumGetPointer(patt_const.constvalue));
  const typeid: Oid = patt_const.consttype;
  const nbytes: number = VARSIZE_ANY_EXHDR(val) | 0;
  let wpos: number = 0;
  let wpatt: Arr<pg_wchar> = null;
  let wpattlen: number = 0;
  let wmatch: Arr<pg_wchar> = null;
  let wmatch_pos: number = 0;
  let match: Ptr = null;
  let match_mblen: number = 0;
  let locale: pg_locale_struct = null;
  // the right-hand const is type text or bytea
  if (typeid === BYTEAOID) {
    throw ereport(21, $c, 1094, 'like_fixed_prefix_ci')(errcode(1088), errmsg("case insensitive matching not supported on type bytea"));
  }
  if (collation === 0) {
    // This typically means that the parser could not resolve a conflict
    // of implicit collations, so report it that way.
    throw ereport(21, $c, 1104, 'like_fixed_prefix_ci')(errcode(34209924), errmsg("could not determine which collation to use for ILIKE"), errhint("Use the COLLATE clause to set the collation explicitly."));
  }
  locale = pg_newlocale_from_collation(collation);
  wpatt = numbers(Uint32Array, nbytes + 1);
  wpattlen = pg_mb2wchar_with_len(VARDATA_ANY(val), wpatt, nbytes);
  wmatch = numbers(Uint32Array, nbytes + 1);
  for (wpos = 0; wpos < wpattlen; wpos++) {
    // % and _ are wildcard characters in LIKE
    if (wpatt[wpos] === 37 /* '%' */ || wpatt[wpos] === 95 /* '_' */) {
      break;
    }
    // Backslash escapes the next character
    if (wpatt[wpos] === 92 /* '\' */) {
      wpos++;
      if (wpos >= wpattlen) {
        break;
      }
    }
    // For ILIKE, stop if it's a case-varying character (it's sort of a
    // wildcard).
    if (pg_iswcased(wpatt[wpos], locale)) {
      break;
    }
    wmatch[wmatch_pos++] = wpatt[wpos];
  }
  wmatch[wmatch_pos] = 0 /* \x0 */;
  match = palloc(pg_database_encoding_max_length() * wmatch_pos + 1);
  match_mblen = pg_wchar2mb_with_len(wmatch, match, wmatch_pos);
  match.$m.i8[match.$o + match_mblen] = 0 /* \x0 */;
  pfree(typed(wmatch, "u32"));
  prefix_const[0] = string_to_const(match, TEXTOID);
  pfree(match);
  if (rest_selec !== null) {
    const wrestlen: number = wpattlen - wpos;
    let rest: Ptr = null;
    let rest_mblen: number = 0;
    rest = palloc(pg_database_encoding_max_length() * wrestlen + 1);
    rest_mblen = pg_wchar2mb_with_len(subArr(wpatt, wpos), rest, wrestlen);
    rest_selec[0] = like_selectivity(rest, rest_mblen, true);
    pfree(rest);
  }
  pfree(typed(wpatt, "u32"));
  // in LIKE, an empty pattern is an exact match!
  if (wpos === wpattlen) {
    return Pattern_Prefix_Exact; // reached end of pattern, so exact
  }
  if (wmatch_pos > 0) {
    return Pattern_Prefix_Partial;
  }
  return Pattern_Prefix_None;
}

export function regex_fixed_prefix(patt_const: Const, case_insensitive: boolean, collation: Oid, prefix_const: Arr<Const>, rest_selec: Arr<Selectivity>): number {
  const typeid: Oid = patt_const.consttype;
  let prefix: Ptr = null;
  const exact = [false];
  // Should be unnecessary, there are no bytea regex operators defined. As
  // such, it should be noted that the rest of this function has *not* been
  // made safe for binary (possibly NULL containing) strings.
  if (typeid === BYTEAOID) {
    throw ereport(21, $c, 1190, 'regex_fixed_prefix')(errcode(1088), errmsg("regular-expression matching not supported on type bytea"));
  }
  // Use the regexp machinery to extract the prefix, if any
  prefix = regexp_fixed_prefix(pg_detoast_datum_packed(DatumGetPointer(patt_const.constvalue)), case_insensitive, collation, exact);
  if (prefix === null) {
    prefix_const[0] = null;
    if (rest_selec !== null) {
      const patt: Ptr = text_to_cstring(DatumGetPointer(patt_const.constvalue));
      rest_selec[0] = regex_selectivity(patt, strlen(patt) | 0, case_insensitive, 0);
      pfree(patt);
    }
    return Pattern_Prefix_None;
  }
  prefix_const[0] = string_to_const(prefix, typeid);
  if (rest_selec !== null) {
    if (exact[0]) {
      // Exact match, so there's no additional selectivity
      rest_selec[0] = 1;
    } else {
      const patt: Ptr = text_to_cstring(DatumGetPointer(patt_const.constvalue));
      rest_selec[0] = regex_selectivity(patt, strlen(patt) | 0, case_insensitive, strlen(prefix) | 0);
      pfree(patt);
    }
  }
  pfree(prefix);
  if (exact[0]) {
    return Pattern_Prefix_Exact; // pattern specifies exact match
  } else {
    return Pattern_Prefix_Partial;
  }
}

export function pattern_fixed_prefix(patt: Const, ptype: number, collation: Oid, prefix: Arr<Const>, rest_selec: Arr<Selectivity>): number {
  let result: number = 0;
  switch (ptype) {
    case Pattern_Type_Like:
      result = like_fixed_prefix(patt, prefix, rest_selec);
      break;
    case Pattern_Type_Like_IC:
      result = like_fixed_prefix_ci(patt, collation, prefix, rest_selec);
      break;
    case Pattern_Type_Regex:
      result = regex_fixed_prefix(patt, false, collation, prefix, rest_selec);
      break;
    case Pattern_Type_Regex_IC:
      result = regex_fixed_prefix(patt, true, collation, prefix, rest_selec);
      break;
    case Pattern_Type_Prefix:
      // Prefix type work is trivial.
      result = Pattern_Prefix_Partial;
      prefix[0] = makeConst(patt.consttype, patt.consttypmod, patt.constcollid, patt.constlen, datumCopy(patt.constvalue, patt.constbyval, patt.constlen), patt.constisnull, patt.constbyval);
      if (rest_selec !== null) {
        rest_selec[0] = 1; // all
      }
      break;
    default:
      throw elog(21, $c, 1283, 'pattern_fixed_prefix')("unrecognized ptype: %d", ptype | 0);
      result = Pattern_Prefix_None; // keep compiler quiet
      break;
  }
  return result;
}

/**
 * Estimate the selectivity of a fixed prefix for a pattern match.
 *
 * A fixed prefix "foo" is estimated as the selectivity of the expression
 * "variable >= 'foo' AND variable < 'fop'".
 *
 * The selectivity estimate is with respect to the portion of the column
 * population represented by the histogram --- the caller must fold this
 * together with info about MCVs and NULLs.
 *
 * We use the given comparison operators and collation to do the estimation.
 * The given variable and Const must be of the associated datatype(s).
 *
 * XXX Note: we make use of the upper bound to estimate operator selectivity
 * even if the locale is such that we cannot rely on the upper-bound string.
 * The selectivity only needs to be approximately right anyway, so it seems
 * more useful to use the upper-bound code than not.
 */
export function prefix_selectivity(root: PlannerInfo, vardata: VariableStatData, eqopr: Oid, ltopr: Oid, geopr: Oid, collation: Oid, prefixcon: Const): Selectivity {
  let prefixsel: Selectivity = 0;
  let greaterstrcon: Const = null;
  let eq_sel: Selectivity = 0;
  const opproc = new FmgrInfo();
  // Estimate the selectivity of "x >= prefix"
  fmgr_info(get_opcode(geopr), opproc);
  prefixsel = ineq_histogram_selectivity(root, vardata, geopr, opproc, true, true, collation, prefixcon.constvalue, prefixcon.consttype);
  if (prefixsel < 0) {
    // No histogram is present ... return a suitable default estimate
    return DEFAULT_MATCH_SEL;
  }
  // If we can create a string larger than the prefix, say "x < greaterstr".
  fmgr_info(get_opcode(ltopr), opproc);
  greaterstrcon = make_greater_string(prefixcon, opproc, collation);
  if (greaterstrcon) {
    let topsel: Selectivity = 0;
    topsel = ineq_histogram_selectivity(root, vardata, ltopr, opproc, false, false, collation, greaterstrcon.constvalue, greaterstrcon.consttype);
    // ineq_histogram_selectivity worked before, it shouldn't fail now
    // Merge the two selectivities in the same way as for a range query
    // (see clauselist_selectivity()).  Note that we don't need to worry
    // about double-exclusion of nulls, since ineq_histogram_selectivity
    // doesn't count those anyway.
    prefixsel = topsel + prefixsel - 1;
  }
  // If the prefix is long then the two bounding values might be too close
  // together for the histogram to distinguish them usefully, resulting in a
  // zero estimate (plus or minus roundoff error). To avoid returning a
  // ridiculously small estimate, compute the estimated selectivity for
  // "variable = 'foo'", and clamp to that. (Obviously, the resultant
  // estimate should be at least that.)
  //
  // We apply this even if we couldn't make a greater string.  That case
  // suggests that the prefix is near the maximum possible, and thus
  // probably off the end of the histogram, and thus we probably got a very
  // small estimate from the >= condition; so we still need to clamp.
  eq_sel = var_eq_const(vardata, eqopr, collation, prefixcon.constvalue, false, true, false);
  prefixsel = prefixsel > eq_sel ? prefixsel : eq_sel;
  return prefixsel;
}

// Estimate the selectivity of a pattern of the specified type.
// Note that any fixed prefix of the pattern will have been removed already,
// so actually we may be looking at just a fragment of the pattern.
//
// For now, we use a very simplistic approach: fixed characters reduce the
// selectivity a good deal, character ranges reduce it a little,
// wildcards (such as % for LIKE or .* for regex) increase it.

// about 1/5

/** not 1, since it won't match end-of-string */
export function like_selectivity(patt: Ptr, pattlen: number, case_insensitive: boolean): Selectivity {
  let sel: Selectivity = 1;
  let pos: number = 0;
  // Skip any leading wildcard; it's already factored into initial sel
  for (pos = 0; pos < pattlen; pos++) {
    if (patt.$m.i8[patt.$o + pos] !== 37 /* '%' */ && patt.$m.i8[patt.$o + pos] !== 95 /* '_' */) {
      break;
    }
  }
  for (; pos < pattlen; pos++) {
    // % and _ are wildcard characters in LIKE
    if (patt.$m.i8[patt.$o + pos] === 37 /* '%' */) {
      sel *= FULL_WILDCARD_SEL;
    } else if (patt.$m.i8[patt.$o + pos] === 95 /* '_' */) {
      sel *= ANY_CHAR_SEL;
    } else if (patt.$m.i8[patt.$o + pos] === 92 /* '\' */) {
      // Backslash quotes the next character
      pos++;
      if (pos >= pattlen) {
        break;
      }
      sel *= FIXED_CHAR_SEL;
    } else {
      sel *= FIXED_CHAR_SEL;
    }
  }
  // Could get sel > 1 if multiple wildcards
  if (sel > 1) {
    sel = 1;
  }
  return sel;
}

export function regex_selectivity_sub(patt: Ptr, pattlen: number, case_insensitive: boolean): Selectivity {
  let sel: Selectivity = 1;
  let paren_depth: number = 0;
  let paren_pos: number = 0; // dummy init to keep compiler quiet
  let pos: number = 0;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  for (pos = 0; pos < pattlen; pos++) {
    if (patt.$m.i8[patt.$o + pos] === 40 /* '(' */) {
      if (paren_depth === 0) {
        paren_pos = pos; // remember start of parenthesized item
      }
      paren_depth++;
    } else if (patt.$m.i8[patt.$o + pos] === 41 /* ')' */ && paren_depth > 0) {
      paren_depth--;
      if (paren_depth === 0) {
        sel *= regex_selectivity_sub(patt.$add(paren_pos + 1), pos - (paren_pos + 1), case_insensitive);
      }
    } else if (patt.$m.i8[patt.$o + pos] === 124 /* '|' */ && paren_depth === 0) {
      // If unquoted | is present at paren level 0 in pattern, we have
      // multiple alternatives; sum their probabilities.
      sel += regex_selectivity_sub(patt.$add(pos + 1), pattlen - (pos + 1), case_insensitive);
      break;
      // rest of pattern is now processed
    } else if (patt.$m.i8[patt.$o + pos] === 91 /* '[' */) {
      let negclass: boolean = false;
      if (patt.$m.i8[patt.$o + ++pos] === 94 /* '^' */) {
        negclass = true;
        pos++;
      }
      if (patt.$m.i8[patt.$o + pos] === 93 /* ']' */) {
        // ']' at start of class is not special
        pos++;
      }
      while (pos < pattlen && patt.$m.i8[patt.$o + pos] !== 93 /* ']' */) {
        pos++;
      }
      if (paren_depth === 0) {
        sel *= negclass ? 1 - CHAR_RANGE_SEL : CHAR_RANGE_SEL;
      }
    } else if (patt.$m.i8[patt.$o + pos] === 46 /* '.' */) {
      if (paren_depth === 0) {
        sel *= ANY_CHAR_SEL;
      }
    } else if (patt.$m.i8[patt.$o + pos] === 42 /* \x2a */ || patt.$m.i8[patt.$o + pos] === 63 /* '?' */ || patt.$m.i8[patt.$o + pos] === 43 /* '+' */) {
      // Ought to be smarter about quantifiers...
      if (paren_depth === 0) {
        sel *= PARTIAL_WILDCARD_SEL;
      }
    } else if (patt.$m.i8[patt.$o + pos] === 123 /* '{' */) {
      while (pos < pattlen && patt.$m.i8[patt.$o + pos] !== 125 /* '}' */) {
        pos++;
      }
      if (paren_depth === 0) {
        sel *= PARTIAL_WILDCARD_SEL;
      }
    } else if (patt.$m.i8[patt.$o + pos] === 92 /* '\' */) {
      // backslash quotes the next character
      pos++;
      if (pos >= pattlen) {
        break;
      }
      if (paren_depth === 0) {
        sel *= FIXED_CHAR_SEL;
      }
    } else {
      if (paren_depth === 0) {
        sel *= FIXED_CHAR_SEL;
      }
    }
  }
  // Could get sel > 1 if multiple wildcards
  if (sel > 1) {
    sel = 1;
  }
  return sel;
}

export function regex_selectivity(patt: Ptr, pattlen: number, case_insensitive: boolean, fixed_prefix_len: number): Selectivity {
  let sel: Selectivity = 0;
  // If patt doesn't end with $, consider it to have a trailing wildcard
  if (pattlen > 0 && patt.$m.i8[patt.$o + (pattlen - 1)] === 36 /* '$' */ && (pattlen === 1 || patt.$m.i8[patt.$o + (pattlen - 2)] !== 92 /* '\' */)) {
    // has trailing $
    sel = regex_selectivity_sub(patt, pattlen - 1, case_insensitive);
  } else {
    // no trailing $
    sel = regex_selectivity_sub(patt, pattlen, case_insensitive);
    sel *= FULL_WILDCARD_SEL;
  }
  // If there's a fixed prefix, discount its selectivity.  We have to be
  // careful here since a very long prefix could result in pow's result
  // underflowing to zero (in which case "sel" probably has as well).
  if (fixed_prefix_len > 0) {
    const prefixsel: number = pow(FIXED_CHAR_SEL, fixed_prefix_len);
    if (prefixsel > 0) {
      sel /= prefixsel;
    }
  }
  // Make sure result stays in range
  if (sel < 0) {
    sel = 0;
  } else if (sel > 1) {
    sel = 1;
  }
  return sel;
}

/**
 * For bytea, the increment function need only increment the current byte
 * (there are no multibyte characters to worry about).
 */
export function byte_increment(ptr: Ptr, len: number): boolean {
  if (ptr.$m.u8[ptr.$o] >= 255) {
    return false;
  }
  ptr.$m.u8[ptr.$o] = ptr.$m.u8[ptr.$o] + 1;
  return true;
}

/**
 * Try to generate a string greater than the given string or any
 * string it is a prefix of.  If successful, return a palloc'd string
 * in the form of a Const node; else return NULL.
 *
 * The caller must provide the appropriate "less than" comparison function
 * for testing the strings, along with the collation to use.
 *
 * The key requirement here is that given a prefix string, say "foo",
 * we must be able to generate another string "fop" that is greater than
 * all strings "foobar" starting with "foo".  We can test that we have
 * generated a string greater than the prefix string, but in non-C collations
 * that is not a bulletproof guarantee that an extension of the string might
 * not sort after it; an example is that "foo " is less than "foo!", but it
 * is not clear that a "dictionary" sort ordering will consider "foo!" less
 * than "foo bar".  CAUTION: Therefore, this function should be used only for
 * estimation purposes when working in a non-C collation.
 *
 * To try to catch most cases where an extended string might otherwise sort
 * before the result value, we determine which of the strings "Z", "z", "y",
 * and "9" is seen as largest by the collation, and append that to the given
 * prefix before trying to find a string that compares as larger.
 *
 * To search for a greater string, we repeatedly "increment" the rightmost
 * character, using an encoding-specific character incrementer function.
 * When it's no longer possible to increment the last character, we truncate
 * off that character and start incrementing the next-to-rightmost.
 * For example, if "z" were the last character in the sort order, then we
 * could produce "foo" as a string greater than "fonz".
 *
 * This could be rather slow in the worst case, but in most cases we
 * won't have to try more than one or two strings before succeeding.
 *
 * Note that it's important for the character incrementer not to be too anal
 * about producing every possible character code, since in some cases the only
 * way to get a larger string is to increment a previous character position.
 * So we don't want to spend too much time trying every possible character
 * code at the last position.  A good rule of thumb is to be sure that we
 * don't try more than 256*K values for a K-byte character (and definitely
 * not 256^K, which is what an exhaustive search would approach).
 */
let make_greater_string$suffixchar: number = 0;
let make_greater_string$suffixcollation: Oid = 0;

export function make_greater_string(str_const: Const, ltproc: FmgrInfo, collation: Oid): Const {
  const datatype: Oid = str_const.consttype;
  let workstr: Ptr = null;
  let len: number = 0;
  let cmpstr: Datum = 0;
  let cmptxt: Ptr = null;
  let charinc: mbcharacter_incrementer = null;
  // Get a modifiable copy of the prefix string in C-string format, and set
  // up the string we will compare to as a Datum.  In C locale this can just
  // be the given prefix string, otherwise we need to add a suffix.  Type
  // BYTEA sorts bytewise so it never needs a suffix either.
  if (datatype === BYTEAOID) {
    const bstr: Ptr = pg_detoast_datum_packed(DatumGetPointer(str_const.constvalue));
    len = VARSIZE_ANY_EXHDR(bstr) | 0;
    workstr = palloc(len);
    memcpy(workstr, VARDATA_ANY(bstr), len);
    cmpstr = str_const.constvalue;
  } else {
    if (datatype === NAMEOID) {
      workstr = DatumGetCString(DirectFunctionCall1Coll(nameout, 0, str_const.constvalue));
    } else {
      workstr = text_to_cstring(DatumGetPointer(str_const.constvalue));
    }
    len = strlen(workstr) | 0;
    if (len === 0 || pg_newlocale_from_collation(collation).collate_is_c) {
      cmpstr = str_const.constvalue;
    } else {
      // If first time through, determine the suffix to use
      if (make_greater_string$suffixchar === 0 || make_greater_string$suffixcollation !== collation) {
        let best: Ptr = null;
        best = $("Z");
        if (varstr_cmp(best, 1, $("z"), 1, collation) < 0) {
          best = $("z");
        }
        if (varstr_cmp(best, 1, $("y"), 1, collation) < 0) {
          best = $("y");
        }
        if (varstr_cmp(best, 1, $("9"), 1, collation) < 0) {
          best = $("9");
        }
        make_greater_string$suffixchar = best.$m.i8[best.$o];
        make_greater_string$suffixcollation = collation;
      }
      // And build the string to compare to
      if (datatype === NAMEOID) {
        cmptxt = palloc(len + 2);
        memcpy(cmptxt, workstr, len);
        cmptxt.$m.i8[cmptxt.$o + len] = make_greater_string$suffixchar;
        cmptxt.$m.i8[cmptxt.$o + (len + 1)] = 0 /* \x0 */;
        cmpstr = cmptxt ?? 0;
      } else {
        cmptxt = palloc(VARHDRSZ + len + 1);
        SET_VARSIZE(cmptxt, VARHDRSZ + len + 1);
        memcpy(VARDATA(cmptxt), workstr, len);
        VARDATA(cmptxt).$add(len).$put(0, make_greater_string$suffixchar);
        cmpstr = cmptxt ?? 0;
      }
    }
  }
  // Select appropriate character-incrementer function
  if (datatype === BYTEAOID) {
    charinc = byte_increment;
  } else {
    charinc = pg_database_encoding_character_incrementer();
  }
  // And search ...
  while (len > 0) {
    let charlen: number = 0;
    let lastchar: Ptr = null;
    // Identify the last character --- for bytea, just the last byte
    if (datatype === BYTEAOID) {
      charlen = 1;
    } else {
      charlen = len - pg_mbcliplen(workstr, len, len - 1);
    }
    lastchar = workstr.$add(len + -charlen);
    // Try to generate a larger string by incrementing the last character
    // (for BYTEA, we treat each byte as a character).
    //
    // Note: the incrementer function is expected to return true if it's
    // generated a valid-per-the-encoding new character, otherwise false.
    // The contents of the character on false return are unspecified.
    while (charinc(lastchar, charlen)) {
      let workstr_const: Const = null;
      if (datatype === BYTEAOID) {
        workstr_const = string_to_bytea_const(workstr, len);
      } else {
        workstr_const = string_to_const(workstr, datatype);
      }
      if (DatumGetBool(FunctionCall2Coll(ltproc, collation, cmpstr, workstr_const.constvalue))) {
        // Successfully made a string larger than cmpstr
        if (cmptxt) {
          pfree(cmptxt);
        }
        pfree(workstr);
        return workstr_const;
      }
      // No good, release unusable value and try again
      pfree(DatumGetPointer(workstr_const.constvalue));
      pfree(workstr_const);
    }
    // No luck here, so truncate off the last character and try to
    // increment the next one.
    len -= charlen;
    workstr.$m.i8[workstr.$o + len] = 0 /* \x0 */;
  }
  // Failed...
  if (cmptxt) {
    pfree(cmptxt);
  }
  pfree(workstr);
  return null;
}

/**
 * Generate a Datum of the appropriate type from a C string.
 * Note that all of the supported types are pass-by-ref, so the
 * returned value should be pfree'd if no longer needed.
 */
export function string_to_datum(str: Ptr, datatype: Oid): Datum {
  // We cheat a little by assuming that CStringGetTextDatum() will do for
  // bpchar and varchar constants too...
  if (datatype === NAMEOID) {
    return DirectFunctionCall1Coll(namein, 0, CStringGetDatum(str));
  } else if (datatype === BYTEAOID) {
    return DirectFunctionCall1Coll(byteain, 0, CStringGetDatum(str));
  } else {
    return cstring_to_text(str) ?? 0;
  }
}

/** Generate a Const node of the appropriate type from a C string. */
export function string_to_const(str: Ptr, datatype: Oid): Const {
  const conval: Datum = string_to_datum(str, datatype);
  let collation: Oid = 0;
  let constlen: number = 0;
  // We only need to support a few datatypes here, so hard-wire properties
  // instead of incurring the expense of catalog lookups.
  switch (datatype) {
    case TEXTOID:
    case VARCHAROID:
    case BPCHAROID:
      collation = DEFAULT_COLLATION_OID;
      constlen = -1;
      break;
    case NAMEOID:
      collation = C_COLLATION_OID;
      constlen = NAMEDATALEN;
      break;
    case BYTEAOID:
      collation = InvalidOid;
      constlen = -1;
      break;
    default:
      throw elog(21, $c, 1826, 'string_to_const')("unexpected datatype in string_to_const: %u", datatype);
      return null;
  }
  return makeConst(datatype, -1, collation, constlen, conval, false, false);
}

/** Generate a Const node of bytea type from a binary C string and a length. */
export function string_to_bytea_const(str: Ptr, str_len: number): Const {
  const bstr: Ptr = palloc(VARHDRSZ + str_len);
  let conval: Datum = 0;
  memcpy(VARDATA(bstr), str, str_len);
  SET_VARSIZE(bstr, VARHDRSZ + str_len);
  conval = bstr ?? 0;
  return makeConst(BYTEAOID, -1, InvalidOid, -1, conval, false, false);
}
