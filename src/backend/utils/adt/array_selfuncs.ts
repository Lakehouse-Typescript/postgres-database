// array_selfuncs.c
//   Functions for selectivity estimation of array operators
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/array_selfuncs.c
import { deconstruct_array } from './arrayfuncs.ts';
import { examine_variable, get_restriction_variable, statistic_proc_security_check } from './selfuncs.ts';
import { free_attstatsslot, get_attstatsslot, get_base_element_type } from '../cache/lsyscache.ts';
import { lookup_type_cache } from '../cache/typcache.ts';
import { FunctionCall2Coll, pg_detoast_datum } from '../fmgr/fmgr.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { OID_ARRAY_CONTAINED_OP, OID_ARRAY_CONTAINS_OP, OID_ARRAY_OVERLAP_OP } from '../../../include/catalog/pg_operator_d.ts';
import { FormData_pg_statistic } from '../../../include/catalog/pg_statistic.ts';
import { STATISTIC_KIND_DECHIST, STATISTIC_KIND_MCELEM } from '../../../include/catalog/pg_statistic_d.ts';
import { T_Const } from '../../../include/nodes/nodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { ATTSTATSSLOT_NUMBERS, ATTSTATSSLOT_VALUES, AttStatsSlot } from '../../../include/utils/lsyscache.ts';
import { VariableStatData } from '../../../include/utils/selfuncs.ts';
import { TYPECACHE_CMP_PROC_FINFO } from '../../../include/utils/typcache.ts';
import { Arr, Datum, asArr, numbers, subArr, typed } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetObjectId, DatumGetPointer, Float8GetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { exp, sqrt } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort, qsort_arg } from '../../../runtime/sort.ts';
import type { FmgrInfo, FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node, Selectivity } from '../../../include/nodes/nodes.ts';
import type { PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Const } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

export const DEFAULT_CONTAIN_SEL = 0.005;
export const EFFORT = 100;

/** For error reports. */
const $c = 'array_selfuncs.c';

// Default selectivity constant for "@>" and "<@" operators

// Default selectivity constant for "&&" operator

// Default selectivity for given operator

/**
 * scalararraysel_containment
 *   Estimate selectivity of ScalarArrayOpExpr via array containment.
 *
 * If we have const =/<> ANY/ALL (array_var) then we can estimate the
 * selectivity as though this were an array containment operator,
 * array_var op ARRAY[const].
 *
 * scalararraysel() has already verified that the ScalarArrayOpExpr's operator
 * is the array element type's default equality or inequality operator, and
 * has aggressively simplified both inputs to constants.
 *
 * Returns selectivity (0..1), or -1 if we fail to estimate selectivity.
 */
export function scalararraysel_containment(root: PlannerInfo, leftop: Node, rightop: Node, elemtype: Oid, isEquality: boolean, useOr: boolean, varRelid: number): Selectivity {
  let selec: Selectivity = 0;
  const constval: Datum[] = [0];
  let typentry: TypeCacheEntry = null;
  let cmpfunc: FmgrInfo = null;
  const vardata = new VariableStatData();
  // rightop must be a variable, else punt.
  examine_variable(root, rightop, varRelid, vardata);
  if (vardata.rel === null) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return -1;
  }
  // leftop must be a constant, else punt.
  if (leftop.type !== T_Const) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return -1;
  }
  if ((leftop as any as Const).constisnull) {
    // qual can't succeed if null on left
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return 0;
  }
  constval[0] = (leftop as any as Const).constvalue;
  // Get element type's default comparison function
  typentry = lookup_type_cache(elemtype, TYPECACHE_CMP_PROC_FINFO);
  if (typentry.cmp_proc_finfo.fn_oid === 0) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return -1;
  }
  cmpfunc = typentry.cmp_proc_finfo;
  // If the operator is <>, swap ANY/ALL, then invert the result later.
  if (!isEquality) {
    useOr = !useOr;
  }
  // Get array element stats for var, if available
  if (vardata.statsTuple !== null && statistic_proc_security_check(vardata, cmpfunc.fn_oid)) {
    let stats: FormData_pg_statistic = null;
    stats = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple));
    const sslot = new AttStatsSlot();
    // MCELEM will be an array of same type as element
    if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_MCELEM, InvalidOid, ATTSTATSSLOT_VALUES | ATTSTATSSLOT_NUMBERS)) {
      const hslot = new AttStatsSlot();
      // For ALL case, also get histogram of distinct-element counts
      if (useOr || !get_attstatsslot(hslot, vardata.statsTuple, STATISTIC_KIND_DECHIST, InvalidOid, ATTSTATSSLOT_NUMBERS)) {
        hslot.$zero();
      }
      // For = ANY, estimate as var @> ARRAY[const].
      //
      // For = ALL, estimate as var <@ ARRAY[const].
      if (useOr) {
        selec = mcelem_array_contain_overlap_selec(sslot.values, sslot.nvalues, sslot.numbers, sslot.nnumbers, constval, 1, OID_ARRAY_CONTAINS_OP, typentry);
      } else {
        selec = mcelem_array_contained_selec(sslot.values, sslot.nvalues, sslot.numbers, sslot.nnumbers, constval, 1, hslot.numbers, hslot.nnumbers, OID_ARRAY_CONTAINED_OP, typentry);
      }
      free_attstatsslot(hslot);
      free_attstatsslot(sslot);
    } else {
      // No most-common-elements info, so do without
      if (useOr) {
        selec = mcelem_array_contain_overlap_selec(null, 0, null, 0, constval, 1, OID_ARRAY_CONTAINS_OP, typentry);
      } else {
        selec = mcelem_array_contained_selec(null, 0, null, 0, constval, 1, null, 0, OID_ARRAY_CONTAINED_OP, typentry);
      }
    }
    // MCE stats count only non-null rows, so adjust for null rows.
    selec *= 1 - stats.stanullfrac;
  } else {
    // No stats at all, so do without
    if (useOr) {
      selec = mcelem_array_contain_overlap_selec(null, 0, null, 0, constval, 1, OID_ARRAY_CONTAINS_OP, typentry);
    } else {
      selec = mcelem_array_contained_selec(null, 0, null, 0, constval, 1, null, 0, OID_ARRAY_CONTAINED_OP, typentry);
    }
    // we assume no nulls here, so no stanullfrac correction
  }
  if (vardata.statsTuple !== null) {
    vardata.freefunc(vardata.statsTuple);
  }
  // If the operator is <>, invert the results.
  if (!isEquality) {
    selec = 1 - selec;
  }
  if (selec < 0) {
    selec = 0;
  } else if (selec > 1) {
    selec = 1;
  }
  return selec;
}

/** arraycontsel -- restriction selectivity for array @>, &&, <@ operators */
export function arraycontsel(fcinfo: FunctionCallInfoBaseData): Datum {
  const root: PlannerInfo = DatumGetPointer(fcinfo.args[0].value);
  let operator: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const args: List = DatumGetPointer(fcinfo.args[2].value);
  const varRelid: number = DatumGetInt32(fcinfo.args[3].value);
  const other = [null] as Arr<Node>;
  const varonleft = [false];
  let selec: Selectivity = 0;
  let element_typeid: Oid = 0;
  const vardata = new VariableStatData();
  // If expression is not (variable op something) or (something op
  // variable), then punt and return a default estimate.
  if (!get_restriction_variable(root, args, varRelid, vardata, other, varonleft)) {
    return Float8GetDatum(operator === 2750 ? 0.01 : 0.005);
  }
  // Can't do anything useful if the something is not a constant, either.
  if (other[0].type !== T_Const) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return Float8GetDatum(operator === 2750 ? 0.01 : 0.005);
  }
  // The "&&", "@>" and "<@" operators are strict, so we can cope with a
  // NULL constant right away.
  if ((other[0] as any as Const).constisnull) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return Float8GetDatum(0);
  }
  // If var is on the right, commute the operator, so that we can assume the
  // var is on the left in what follows.
  if (!varonleft[0]) {
    if (operator === OID_ARRAY_CONTAINS_OP) {
      operator = OID_ARRAY_CONTAINED_OP;
    } else if (operator === OID_ARRAY_CONTAINED_OP) {
      operator = OID_ARRAY_CONTAINS_OP;
    }
  }
  // OK, there's a Var and a Const we're dealing with here.  We need the
  // Const to be an array with same element type as column, else we can't do
  // anything useful.  (Such cases will likely fail at runtime, but here
  // we'd rather just return a default estimate.)
  element_typeid = get_base_element_type((other[0] as any as Const).consttype);
  if (element_typeid !== InvalidOid && element_typeid === get_base_element_type(vardata.vartype)) {
    selec = calc_arraycontsel(vardata, (other[0] as any as Const).constvalue, element_typeid, operator);
  } else {
    selec = operator === 2750 ? 0.01 : 0.005;
  }
  if (vardata.statsTuple !== null) {
    vardata.freefunc(vardata.statsTuple);
  }
  if (selec < 0) {
    selec = 0;
  } else if (selec > 1) {
    selec = 1;
  }
  return Float8GetDatum(selec);
}

/** arraycontjoinsel -- join selectivity for array @>, &&, <@ operators */
export function arraycontjoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  // For the moment this is just a stub
  const operator: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return Float8GetDatum(operator === 2750 ? 0.01 : 0.005);
}

/**
 * Calculate selectivity for "arraycolumn @> const", "arraycolumn && const"
 * or "arraycolumn <@ const" based on the statistics
 *
 * This function is mainly responsible for extracting the pg_statistic data
 * to be used; we then pass the problem on to mcelem_array_selec().
 */
export function calc_arraycontsel(vardata: VariableStatData, constval: Datum, elemtype: Oid, operator: Oid): Selectivity {
  let selec: Selectivity = 0;
  let typentry: TypeCacheEntry = null;
  let cmpfunc: FmgrInfo = null;
  let array: ArrayType = null;
  // Get element type's default comparison function
  typentry = lookup_type_cache(elemtype, TYPECACHE_CMP_PROC_FINFO);
  if (typentry.cmp_proc_finfo.fn_oid === 0) {
    return operator === 2750 ? 0.01 : 0.005;
  }
  cmpfunc = typentry.cmp_proc_finfo;
  // The caller made sure the const is an array with same element type, so
  // get it now
  array = ArrayType.of(pg_detoast_datum(DatumGetPointer(constval)));
  if (vardata.statsTuple !== null && statistic_proc_security_check(vardata, cmpfunc.fn_oid)) {
    let stats: FormData_pg_statistic = null;
    stats = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple));
    const sslot = new AttStatsSlot();
    // MCELEM will be an array of same type as column
    if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_MCELEM, InvalidOid, ATTSTATSSLOT_VALUES | ATTSTATSSLOT_NUMBERS)) {
      const hslot = new AttStatsSlot();
      // For "array <@ const" case we also need histogram of distinct
      // element counts.
      if (operator !== OID_ARRAY_CONTAINED_OP || !get_attstatsslot(hslot, vardata.statsTuple, STATISTIC_KIND_DECHIST, InvalidOid, ATTSTATSSLOT_NUMBERS)) {
        hslot.$zero();
      }
      // Use the most-common-elements slot for the array Var.
      selec = mcelem_array_selec(array, typentry, sslot.values, sslot.nvalues, sslot.numbers, sslot.nnumbers, hslot.numbers, hslot.nnumbers, operator);
      free_attstatsslot(hslot);
      free_attstatsslot(sslot);
    } else {
      // No most-common-elements info, so do without
      selec = mcelem_array_selec(array, typentry, null, 0, null, 0, null, 0, operator);
    }
    // MCE stats count only non-null rows, so adjust for null rows.
    selec *= 1 - stats.stanullfrac;
  } else {
    // No stats at all, so do without
    selec = mcelem_array_selec(array, typentry, null, 0, null, 0, null, 0, operator);
    // we assume no nulls here, so no stanullfrac correction
  }
  // If constant was toasted, release the copy we made
  if ((array ?? 0) !== constval) {
    pfree(array);
  }
  return selec;
}

/**
 * Array selectivity estimation based on most common elements statistics
 *
 * This function just deconstructs and sorts the array constant's contents,
 * and then passes the problem on to mcelem_array_contain_overlap_selec or
 * mcelem_array_contained_selec depending on the operator.
 */
export function mcelem_array_selec(array: ArrayType, typentry: TypeCacheEntry, mcelem: Arr<Datum>, nmcelem: number, numbers_: Arr<number>, nnumbers: number, hist: Arr<number>, nhist: number, operator: Oid): Selectivity {
  let selec: Selectivity = 0;
  const num_elems = [0];
  const elem_values = [null] as Arr<Arr<Datum>>;
  const elem_nulls = [null] as Arr<Arr<boolean>>;
  let null_present: boolean = false;
  let nonnull_nitems: number = 0;
  let i: number = 0;
  // Prepare constant array data for sorting.  Sorting lets us find unique
  // elements and efficiently merge with the MCELEM array.
  deconstruct_array(array, typentry.type_id, typentry.typlen, typentry.typbyval, typentry.typalign, elem_values, elem_nulls, num_elems);
  // Collapse out any null elements
  nonnull_nitems = 0;
  null_present = false;
  for (i = 0; i < num_elems[0]; i++) {
    if (elem_nulls[0][i]) {
      null_present = true;
    } else {
      elem_values[0][nonnull_nitems++] = elem_values[0][i];
    }
  }
  // Query "column @> '{anything, null}'" matches nothing.  For the other
  // two operators, presence of a null in the constant can be ignored.
  if (null_present && operator === OID_ARRAY_CONTAINS_OP) {
    pfree(elem_values[0]);
    pfree(elem_nulls[0]);
    return 0;
  }
  // Sort extracted elements using their default comparison function.
  qsort_arg(elem_values[0], nonnull_nitems, 8, element_compare, typentry);
  // Separate cases according to operator
  if (operator === OID_ARRAY_CONTAINS_OP || operator === OID_ARRAY_OVERLAP_OP) {
    selec = mcelem_array_contain_overlap_selec(mcelem, nmcelem, numbers_, nnumbers, elem_values[0], nonnull_nitems, operator, typentry);
  } else if (operator === OID_ARRAY_CONTAINED_OP) {
    selec = mcelem_array_contained_selec(mcelem, nmcelem, numbers_, nnumbers, elem_values[0], nonnull_nitems, hist, nhist, operator, typentry);
  } else {
    throw elog(21, $c, 493, 'mcelem_array_selec')("arraycontsel called for unrecognized operator %u", operator);
    selec = 0; // keep compiler quiet
  }
  pfree(elem_values[0]);
  pfree(elem_nulls[0]);
  return selec;
}

/**
 * Estimate selectivity of "column @> const" and "column && const" based on
 * most common element statistics.  This estimation assumes element
 * occurrences are independent.
 *
 * mcelem (of length nmcelem) and numbers (of length nnumbers) are from
 * the array column's MCELEM statistics slot, or are NULL/0 if stats are
 * not available.  array_data (of length nitems) is the constant's elements.
 *
 * Both the mcelem and array_data arrays are assumed presorted according
 * to the element type's cmpfunc.  Null elements are not present.
 *
 * TODO: this estimate probably could be improved by using the distinct
 * elements count histogram.  For example, excepting the special case of
 * "column @> '{}'", we can multiply the calculated selectivity by the
 * fraction of nonempty arrays in the column.
 */
export function mcelem_array_contain_overlap_selec(mcelem: Arr<Datum>, nmcelem: number, numbers_: Arr<number>, nnumbers: number, array_data: Arr<Datum>, nitems: number, operator: Oid, typentry: TypeCacheEntry): Selectivity {
  let selec: Selectivity = 0;
  let elem_selec: Selectivity = 0;
  const mcelem_index = [0];
  let i: number = 0;
  let use_bsearch: boolean = false;
  let minfreq: number = 0;
  // There should be three more Numbers than Values, because the last three
  // cells should hold minimal and maximal frequency among the non-null
  // elements, and then the frequency of null elements.  Ignore the Numbers
  // if not right.
  if (nnumbers !== nmcelem + 3) {
    numbers_ = null;
    nnumbers = 0;
  }
  if (numbers_) {
    // Grab the minimal MCE frequency
    minfreq = numbers_[nmcelem];
  } else {
    // Without statistics, use DEFAULT_CONTAIN_SEL (the factor of 2 will
    // be removed again below).
    minfreq = Math.fround(Math.fround(2) * Math.fround(DEFAULT_CONTAIN_SEL));
  }
  // Decide whether it is faster to use binary search or not.
  if (nitems * floor_log2(nmcelem >>> 0) < nmcelem + nitems) {
    use_bsearch = true;
  } else {
    use_bsearch = false;
  }
  if (operator === OID_ARRAY_CONTAINS_OP) {
    // Initial selectivity for "column @> const" query is 1.0, and it will
    // be decreased with each element of constant array.
    selec = 1;
  } else {
    // Initial selectivity for "column && const" query is 0.0, and it will
    // be increased with each element of constant array.
    selec = 0;
  }
  // Scan mcelem and array in parallel.
  mcelem_index[0] = 0;
  for (i = 0; i < nitems; i++) {
    let match: boolean = false;
    // Ignore any duplicates in the array data.
    if (i > 0 && element_compare(subArr(array_data, i - 1), subArr(array_data, i), typentry) === 0) {
      continue;
    }
    // Find the smallest MCELEM >= this array item.
    if (use_bsearch) {
      match = find_next_mcelem(mcelem, nmcelem, array_data[i], mcelem_index, typentry);
    } else {
      while (mcelem_index[0] < nmcelem) {
        const cmp: number = element_compare(subArr(mcelem, mcelem_index[0]), subArr(array_data, i), typentry);
        if (cmp < 0) {
          mcelem_index[0]++;
        } else {
          if (cmp === 0) {
            match = true; // mcelem is found
          }
          break;
        }
      }
    }
    if (match && numbers_ !== null) {
      // MCELEM matches the array item; use its frequency.
      elem_selec = numbers_[mcelem_index[0]];
      mcelem_index[0]++;
    } else {
      // The element is not in MCELEM.  Estimate its frequency as half
      // that of the least-frequent MCE.  (We know it cannot be more
      // than minfreq, and it could be a great deal less.  Half seems
      // like a good compromise.)  For probably-historical reasons,
      // clamp to not more than DEFAULT_CONTAIN_SEL.
      elem_selec = 0.005 < Math.fround(minfreq / Math.fround(2)) ? 0.005 : Math.fround(minfreq / Math.fround(2));
    }
    // Update overall selectivity using the current element's selectivity
    // and an assumption of element occurrence independence.
    if (operator === OID_ARRAY_CONTAINS_OP) {
      selec *= elem_selec;
    } else {
      selec = selec + elem_selec - selec * elem_selec;
    }
    // Clamp intermediate results to stay sane despite roundoff error
    if (selec < 0) {
      selec = 0;
    } else if (selec > 1) {
      selec = 1;
    }
  }
  return selec;
}

/**
 * Estimate selectivity of "column <@ const" based on most common element
 * statistics.
 *
 * mcelem (of length nmcelem) and numbers (of length nnumbers) are from
 * the array column's MCELEM statistics slot, or are NULL/0 if stats are
 * not available.  array_data (of length nitems) is the constant's elements.
 * hist (of length nhist) is from the array column's DECHIST statistics slot,
 * or is NULL/0 if those stats are not available.
 *
 * Both the mcelem and array_data arrays are assumed presorted according
 * to the element type's cmpfunc.  Null elements are not present.
 *
 * Independent element occurrence would imply a particular distribution of
 * distinct element counts among matching rows.  Real data usually falsifies
 * that assumption.  For example, in a set of 11-element integer arrays having
 * elements in the range [0..10], element occurrences are typically not
 * independent.  If they were, a sufficiently-large set would include all
 * distinct element counts 0 through 11.  We correct for this using the
 * histogram of distinct element counts.
 *
 * In the "column @> const" and "column && const" cases, we usually have a
 * "const" with low number of elements (otherwise we have selectivity close
 * to 0 or 1 respectively).  That's why the effect of dependence related
 * to distinct element count distribution is negligible there.  In the
 * "column <@ const" case, number of elements is usually high (otherwise we
 * have selectivity close to 0).  That's why we should do a correction with
 * the array distinct element count distribution here.
 *
 * Using the histogram of distinct element counts produces a different
 * distribution law than independent occurrences of elements.  This
 * distribution law can be described as follows:
 *
 * P(o1, o2, ..., on) = f1^o1 * (1 - f1)^(1 - o1) * f2^o2 *
 *   (1 - f2)^(1 - o2) * ... * fn^on * (1 - fn)^(1 - on) * hist[m] / ind[m]
 *
 * where:
 * o1, o2, ..., on - occurrences of elements 1, 2, ..., n
 *   (1 - occurrence, 0 - no occurrence) in row
 * f1, f2, ..., fn - frequencies of elements 1, 2, ..., n
 *   (scalar values in [0..1]) according to collected statistics
 * m = o1 + o2 + ... + on = total number of distinct elements in row
 * hist[m] - histogram data for occurrence of m elements.
 * ind[m] - probability of m occurrences from n events assuming their
 *   probabilities to be equal to frequencies of array elements.
 *
 * ind[m] = sum(f1^o1 * (1 - f1)^(1 - o1) * f2^o2 * (1 - f2)^(1 - o2) *
 * ... * fn^on * (1 - fn)^(1 - on), o1, o2, ..., on) | o1 + o2 + .. on = m
 */
export function mcelem_array_contained_selec(mcelem: Arr<Datum>, nmcelem: number, numbers_: Arr<number>, nnumbers: number, array_data: Arr<Datum>, nitems: number, hist: Arr<number>, nhist: number, operator: Oid, typentry: TypeCacheEntry): Selectivity {
  let mcelem_index: number = 0;
  let i: number = 0;
  let unique_nitems: number = 0;
  let selec: number = 0;
  let minfreq: number = 0;
  let nullelem_freq: number = 0;
  let dist: Arr<number> = null;
  let mcelem_dist: Arr<number> = null;
  let hist_part: Arr<number> = null;
  let avg_count: number = 0;
  let mult: number = 0;
  let rest: number = 0;
  let elem_selec: Arr<number> = null;
  // There should be three more Numbers than Values in the MCELEM slot,
  // because the last three cells should hold minimal and maximal frequency
  // among the non-null elements, and then the frequency of null elements.
  // Punt if not right, because we can't do much without the element freqs.
  if (numbers_ === null || nnumbers !== nmcelem + 3) {
    return DEFAULT_CONTAIN_SEL;
  }
  // Can't do much without a count histogram, either
  if (hist === null || nhist < 3) {
    return DEFAULT_CONTAIN_SEL;
  }
  // Grab some of the summary statistics that compute_array_stats() stores:
  // lowest MCE frequency, frequency of null elements, and average distinct
  // element count.
  minfreq = numbers_[nmcelem];
  nullelem_freq = numbers_[nmcelem + 2];
  avg_count = hist[nhist - 1];
  // "rest" will be the sum of the frequencies of all elements not
  // represented in MCELEM.  The average distinct element count is the sum
  // of the frequencies of *all* elements.  Begin with that; we will proceed
  // to subtract the MCELEM frequencies.
  rest = avg_count;
  // mult is a multiplier representing estimate of probability that each
  // mcelem that is not present in constant doesn't occur.
  mult = 1;
  // elem_selec is array of estimated frequencies for elements in the
  // constant.
  elem_selec = numbers(Float32Array, nitems);
  // Scan mcelem and array in parallel.
  mcelem_index = 0;
  for (i = 0; i < nitems; i++) {
    let match: boolean = false;
    // Ignore any duplicates in the array data.
    if (i > 0 && element_compare(subArr(array_data, i - 1), subArr(array_data, i), typentry) === 0) {
      continue;
    }
    // Iterate over MCELEM until we find an entry greater than or equal to
    // this element of the constant.  Update "rest" and "mult" for mcelem
    // entries skipped over.
    while (mcelem_index < nmcelem) {
      const cmp: number = element_compare(subArr(mcelem, mcelem_index), subArr(array_data, i), typentry);
      if (cmp < 0) {
        mult = Math.fround(mult * Math.fround(1 - numbers_[mcelem_index]));
        rest = Math.fround(rest - numbers_[mcelem_index]);
        mcelem_index++;
      } else {
        if (cmp === 0) {
          match = true; // mcelem is found
        }
        break;
      }
    }
    if (match) {
      // MCELEM matches the array item.
      elem_selec[unique_nitems] = numbers_[mcelem_index];
      // "rest" is decremented for all mcelems, matched or not
      rest = Math.fround(rest - numbers_[mcelem_index]);
      mcelem_index++;
    } else {
      // The element is not in MCELEM.  Estimate its frequency as half
      // that of the least-frequent MCE.  (We know it cannot be more
      // than minfreq, and it could be a great deal less.  Half seems
      // like a good compromise.)  For probably-historical reasons,
      // clamp to not more than DEFAULT_CONTAIN_SEL.
      elem_selec[unique_nitems] = Math.fround(0.005 < Math.fround(minfreq / Math.fround(2)) ? 0.005 : Math.fround(minfreq / Math.fround(2)));
    }
    unique_nitems++;
  }
  // If we handled all constant elements without exhausting the MCELEM
  // array, finish walking it to complete calculation of "rest" and "mult".
  while (mcelem_index < nmcelem) {
    mult = Math.fround(mult * Math.fround(1 - numbers_[mcelem_index]));
    rest = Math.fround(rest - numbers_[mcelem_index]);
    mcelem_index++;
  }
  // The presence of many distinct rare elements materially decreases
  // selectivity.  Use the Poisson distribution to estimate the probability
  // of a column value having zero occurrences of such elements.  See above
  // for the definition of "rest".
  mult = Math.fround(mult * exp(-rest));
  // Using the distinct element count histogram requires
  //   O(unique_nitems * (nmcelem + unique_nitems))
  // operations.  Beyond a certain computational cost threshold, it's
  // reasonable to sacrifice accuracy for decreased planning time.  We limit
  // the number of operations to EFFORT * nmcelem; since nmcelem is limited
  // by the column's statistics target, the work done is user-controllable.
  //
  // If the number of operations would be too large, we can reduce it
  // without losing all accuracy by reducing unique_nitems and considering
  // only the most-common elements of the constant array.  To make the
  // results exactly match what we would have gotten with only those
  // elements to start with, we'd have to remove any discarded elements'
  // frequencies from "mult", but since this is only an approximation
  // anyway, we don't bother with that.  Therefore it's sufficient to qsort
  // elem_selec[] and take the largest elements.  (They will no longer match
  // up with the elements of array_data[], but we don't care.)
  if (nmcelem + unique_nitems > 0 && unique_nitems > Math.trunc(EFFORT * nmcelem / (nmcelem + unique_nitems))) {
    // Use the quadratic formula to solve for largest allowable N.  We
    // have A = 1, B = nmcelem, C = - EFFORT * nmcelem.
    const b: number = nmcelem;
    let n: number = 0;
    n = Math.trunc((sqrt(b * b + 4 * EFFORT * b) - b) / 2);
    // Sort, then take just the first n elements
    pg_qsort(typed(elem_selec, "f32"), unique_nitems, 4, float_compare_desc);
    unique_nitems = n;
  }
  // Calculate probabilities of each distinct element count for both mcelems
  // and constant elements.  At this point, assume independent element
  // occurrence.
  dist = calc_distr(elem_selec, unique_nitems, unique_nitems, 0);
  mcelem_dist = calc_distr(numbers_, nmcelem, unique_nitems, rest);
  // ignore hist[nhist-1], which is the average not a histogram member
  hist_part = calc_hist(hist, nhist - 1, unique_nitems);
  selec = 0;
  for (i = 0; i <= unique_nitems; i++) {
    // mult * dist[i] / mcelem_dist[i] gives us probability of qual
    // matching from assumption of independent element occurrence with the
    // condition that distinct element count = i.
    if (mcelem_dist[i] > Math.fround(0)) {
      selec = Math.fround(selec + Math.fround(Math.fround(Math.fround(hist_part[i] * mult) * dist[i]) / mcelem_dist[i]));
    }
  }
  pfree(typed(dist, "f32"));
  pfree(typed(mcelem_dist, "f32"));
  pfree(typed(hist_part, "f32"));
  pfree(typed(elem_selec, "f32"));
  // Take into account occurrence of NULL element.
  selec = Math.fround(selec * Math.fround(1 - nullelem_freq));
  if (selec < 0) {
    selec = Math.fround(0);
  } else if (selec > 1) {
    selec = Math.fround(1);
  }
  return selec;
}

/**
 * Calculate the first n distinct element count probabilities from a
 * histogram of distinct element counts.
 *
 * Returns a palloc'd array of n+1 entries, with array[k] being the
 * probability of element count k, k in [0..n].
 *
 * We assume that a histogram box with bounds a and b gives 1 / ((b - a + 1) *
 * (nhist - 1)) probability to each value in (a,b) and an additional half of
 * that to a and b themselves.
 */
export function calc_hist(hist: Arr<number>, nhist: number, n: number): Arr<number> {
  let hist_part: Arr<number> = null;
  let k: number = 0;
  let i: number = 0;
  let prev_interval: number = Math.fround(0);
  let next_interval: number = 0;
  let frac: number = 0;
  hist_part = numbers(Float32Array, n + 1);
  // frac is a probability contribution for each interval between histogram
  // values.  We have nhist - 1 intervals, so contribution of each one will
  // be 1 / (nhist - 1).
  frac = Math.fround(1 / Math.fround(nhist - 1));
  for (k = 0; k <= n; k++) {
    let count: number = 0;
    // Count the histogram boundaries equal to k.  (Although the histogram
    // should theoretically contain only exact integers, entries are
    // floats so there could be roundoff error in large values.  Treat any
    // fractional value as equal to the next larger k.)
    while (i < nhist && hist[i] <= Math.fround(k)) {
      count++;
      i++;
    }
    if (count > 0) {
      // k is an exact bound for at least one histogram box.
      let val: number = 0;
      // Find length between current histogram value and the next one
      if (i < nhist) {
        next_interval = Math.fround(hist[i] - hist[i - 1]);
      } else {
        next_interval = Math.fround(0);
      }
      // count - 1 histogram boxes contain k exclusively.  They
      // contribute a total of (count - 1) * frac probability.  Also
      // factor in the partial histogram boxes on either side.
      val = Math.fround(count - 1);
      if (next_interval > Math.fround(0)) {
        val = Math.fround(val + Math.fround(0.5 / next_interval));
      }
      if (prev_interval > Math.fround(0)) {
        val = Math.fround(val + Math.fround(0.5 / prev_interval));
      }
      hist_part[k] = Math.fround(frac * val);
      prev_interval = next_interval;
    } else {
      // k does not appear as an exact histogram bound.
      if (prev_interval > Math.fround(0)) {
        hist_part[k] = Math.fround(frac / prev_interval);
      } else {
        hist_part[k] = 0;
      }
    }
  }
  return hist_part;
}

/**
 * Consider n independent events with probabilities p[].  This function
 * calculates probabilities of exact k of events occurrence for k in [0..m].
 * Returns a palloc'd array of size m+1.
 *
 * "rest" is the sum of the probabilities of all low-probability events not
 * included in p.
 *
 * Imagine matrix M of size (n + 1) x (m + 1).  Element M[i,j] denotes the
 * probability that exactly j of first i events occur.  Obviously M[0,0] = 1.
 * For any constant j, each increment of i increases the probability iff the
 * event occurs.  So, by the law of total probability:
 * M[i,j] = M[i - 1, j] * (1 - p[i]) + M[i - 1, j - 1] * p[i]
 *   for i > 0, j > 0.
 * M[i,0] = M[i - 1, 0] * (1 - p[i]) for i > 0.
 */
export function calc_distr(p: Arr<number>, n: number, m: number, rest: number): Arr<number> {
  let row: Arr<number> = null;
  let prev_row: Arr<number> = null;
  let tmp: Arr<number> = null;
  let i: number = 0;
  let j: number = 0;
  // Since we return only the last row of the matrix and need only the
  // current and previous row for calculations, allocate two rows.
  row = numbers(Float32Array, m + 1);
  prev_row = numbers(Float32Array, m + 1);
  // M[0,0] = 1
  row[0] = 1;
  for (i = 1; i <= n; i++) {
    const t: number = p[i - 1];
    // Swap rows
    tmp = row;
    row = prev_row;
    prev_row = tmp;
    // Calculate next row
    for (j = 0; j <= i && j <= m; j++) {
      let val: number = 0;
      if (j < i) {
        val = Math.fround(val + Math.fround(prev_row[j] * Math.fround(1 - t)));
      }
      if (j > 0) {
        val = Math.fround(val + Math.fround(prev_row[j - 1] * t));
      }
      row[j] = val;
    }
  }
  // The presence of many distinct rare (not in "p") elements materially
  // decreases selectivity.  Model their collective occurrence with the
  // Poisson distribution.
  if (rest > DEFAULT_CONTAIN_SEL) {
    let t: number = 0;
    // Swap rows
    tmp = row;
    row = prev_row;
    prev_row = tmp;
    for (i = 0; i <= m; i++) {
      row[i] = 0;
    }
    // Value of Poisson distribution for 0 occurrences
    t = Math.fround(exp(-rest));
    // Calculate convolution of previously computed distribution and the
    // Poisson distribution.
    for (i = 0; i <= m; i++) {
      for (j = 0; j <= m - i; j++) {
        row[j + i] = Math.fround(row[j + i] + Math.fround(prev_row[j] * t));
      }
      // Get Poisson distribution value for (i + 1) occurrences
      t = Math.fround(t * Math.fround(rest / Math.fround(i + 1)));
    }
  }
  pfree(typed(prev_row, "f32"));
  return row;
}

/** Fast function for floor value of 2 based logarithm calculation. */
export function floor_log2(n: number): number {
  let logval: number = 0;
  if (n === 0) {
    return -1;
  }
  if (n >= 65536) {
    n = n >>> 16;
    logval += 16;
  }
  if (n >= 256) {
    n = n >>> 8;
    logval += 8;
  }
  if (n >= 16) {
    n = n >>> 4;
    logval += 4;
  }
  if (n >= 4) {
    n = n >>> 2;
    logval += 2;
  }
  if (n >= 2) {
    logval += 1;
  }
  return logval;
}

/**
 * find_next_mcelem binary-searches a most common elements array, starting
 * from *index, for the first member >= value.  It saves the position of the
 * match into *index and returns true if it's an exact match.  (Note: we
 * assume the mcelem elements are distinct so there can't be more than one
 * exact match.)
 */
export function find_next_mcelem(mcelem: Arr<Datum>, nmcelem: number, value_in: Datum, index: Arr<number>, typentry: TypeCacheEntry): boolean {
  const value = [value_in];
  let l: number = index[0];
  let r: number = nmcelem - 1;
  let i: number = 0;
  let res: number = 0;
  while (l <= r) {
    i = Math.trunc((l + r) / 2);
    res = element_compare(subArr(mcelem, i), value, typentry);
    if (res === 0) {
      index[0] = i;
      return true;
    } else if (res < 0) {
      l = i + 1;
    } else {
      r = i - 1;
    }
  }
  index[0] = l;
  return false;
}

/**
 * Comparison function for elements.
 *
 * We use the element type's default btree opclass, and its default collation
 * if the type is collation-sensitive.
 *
 * XXX consider using SortSupport infrastructure
 */
export function element_compare(key1: any, key2: any, arg: any): number {
  const d1: Datum = key1[0];
  const d2: Datum = key2[0];
  const typentry: TypeCacheEntry = arg;
  const cmpfunc: FmgrInfo = typentry.cmp_proc_finfo;
  let c: Datum = 0;
  c = FunctionCall2Coll(cmpfunc, typentry.typcollation, d1, d2);
  return DatumGetInt32(c);
}

/** Comparison function for sorting floats into descending order. */
export function float_compare_desc(key1: any, key2: any): number {
  const d1: number = asArr(key1, "f32")[0];
  const d2: number = asArr(key2, "f32")[0];
  if (d1 > d2) {
    return -1;
  } else if (d1 < d2) {
    return 1;
  } else {
    return 0;
  }
}
