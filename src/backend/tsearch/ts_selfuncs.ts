// ts_selfuncs.c
//   Selectivity estimation functions for text search operators.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/ts_selfuncs.c
import { get_restriction_variable } from '../utils/adt/selfuncs.ts';
import { free_attstatsslot, get_attstatsslot } from '../utils/cache/lsyscache.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FormData_pg_statistic } from '../../include/catalog/pg_statistic.ts';
import { STATISTIC_KIND_MCELEM } from '../../include/catalog/pg_statistic_d.ts';
import { TSQUERYOID, TSVECTOROID } from '../../include/catalog/pg_type_d.ts';
import { T_Const } from '../../include/nodes/nodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { OP_AND, OP_NOT, OP_OR, OP_PHRASE, QI_VAL, QueryItem, QueryOperand } from '../../include/tsearch/ts_type.ts';
import { DatumGetTSQuery } from '../../include/tsearch/ts_type.inline.ts';
import { ATTSTATSSLOT_NUMBERS, ATTSTATSSLOT_VALUES, AttStatsSlot } from '../../include/utils/lsyscache.ts';
import { VariableStatData } from '../../include/utils/selfuncs.ts';
import { Arr, Datum, Layout, Ptr, Struct, allocObjs, elemAt } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, Float8GetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { bsearch, strncmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { Node, Selectivity } from '../../include/nodes/nodes.ts';
import type { PlannerInfo } from '../../include/nodes/pathnodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Const } from '../../include/nodes/primnodes.ts';
import type { TSQueryData } from '../../include/tsearch/ts_type.ts';

export const DEFAULT_TS_MATCH_SEL = 0.005;

/** lookup table type for binary searching through MCELEMs */
export class TextFreq extends Struct {
  element: Ptr = null;
  frequency: number = 0;
  $copy(s: any): void { this.element = s.element; this.frequency = s.frequency; }
  $clear(): void { this.element = null; this.frequency = 0; }
  static at(p: TextFreq, i: number): TextFreq { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["element", 0, "ptr", 0], ["frequency", 8, "f32", 0]];
}

/** type of keys for bsearch'ing through an array of TextFreqs */
export class LexemeKey extends Struct {
  lexeme: Ptr = null;
  length: number = 0;
  $copy(s: any): void { this.lexeme = s.lexeme; this.length = s.length; }
  $clear(): void { this.lexeme = null; this.length = 0; }
  static at(p: LexemeKey, i: number): LexemeKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["lexeme", 0, "ptr", 0], ["length", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'ts_selfuncs.c';

// The default text search selectivity is chosen to be small enough to
// encourage indexscans for typical table densities.  See selfuncs.h and
// DEFAULT_EQ_SEL for details.

// lookup table type for binary searching through MCELEMs

// type of keys for bsearch'ing through an array of TextFreqs

/**
 * tsmatchsel -- Selectivity of "@@"
 *
 * restriction selectivity function for tsvector @@ tsquery and
 * tsquery @@ tsvector
 */
export function tsmatchsel(fcinfo: FunctionCallInfoBaseData): Datum {
  const root: PlannerInfo = DatumGetPointer(fcinfo.args[0].value);
  const args: List = DatumGetPointer(fcinfo.args[2].value);
  const varRelid: number = DatumGetInt32(fcinfo.args[3].value);
  const other = [null] as Arr<Node>;
  const varonleft = [false];
  let selec: Selectivity = 0;
  const vardata = new VariableStatData();
  // If expression is not variable = something or something = variable, then
  // punt and return a default estimate.
  if (!get_restriction_variable(root, args, varRelid, vardata, other, varonleft)) {
    return Float8GetDatum(0.005);
  }
  // Can't do anything useful if the something is not a constant, either.
  if (other[0].type !== T_Const) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return Float8GetDatum(0.005);
  }
  // The "@@" operator is strict, so we can cope with NULL right away
  if ((other[0] as any as Const).constisnull) {
    if (vardata.statsTuple !== null) {
      vardata.freefunc(vardata.statsTuple);
    }
    return Float8GetDatum(0);
  }
  // OK, there's a Var and a Const we're dealing with here.  We need the
  // Const to be a TSQuery, else we can't do anything useful.  We have to
  // check this because the Var might be the TSQuery not the TSVector.
  //
  // Also check that the Var really is a TSVector, in case this estimator is
  // mistakenly attached to some other operator.
  if ((other[0] as any as Const).consttype === TSQUERYOID && vardata.vartype === TSVECTOROID) {
    // tsvector @@ tsquery or the other way around
    selec = tsquerysel(vardata, (other[0] as any as Const).constvalue);
  } else {
    // If we can't see the query structure, must punt
    selec = DEFAULT_TS_MATCH_SEL;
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

/**
 * tsmatchjoinsel -- join selectivity of "@@"
 *
 * join selectivity function for tsvector @@ tsquery and tsquery @@ tsvector
 */
export function tsmatchjoinsel(fcinfo: FunctionCallInfoBaseData): Datum {
  // for the moment we just punt
  return Float8GetDatum(0.005);
}

/** @@ selectivity for tsvector var vs tsquery constant */
export function tsquerysel(vardata: VariableStatData, constval: Datum): Selectivity {
  let selec: Selectivity = 0;
  let query: TSQueryData = null;
  // The caller made sure the const is a TSQuery, so get it now
  query = DatumGetTSQuery(constval);
  // Empty query matches nothing
  if (query.size === 0) {
    return 0;
  }
  if (vardata.statsTuple !== null) {
    let stats: FormData_pg_statistic = null;
    stats = FormData_pg_statistic.of(GETSTRUCT(vardata.statsTuple));
    const sslot = new AttStatsSlot();
    // MCELEM will be an array of TEXT elements for a tsvector column
    if (get_attstatsslot(sslot, vardata.statsTuple, STATISTIC_KIND_MCELEM, InvalidOid, ATTSTATSSLOT_VALUES | ATTSTATSSLOT_NUMBERS)) {
      // There is a most-common-elements slot for the tsvector Var, so
      // use that.
      selec = mcelem_tsquery_selec(query, sslot.values, sslot.nvalues, sslot.numbers, sslot.nnumbers);
      free_attstatsslot(sslot);
    } else {
      // No most-common-elements info, so do without
      selec = tsquery_opr_selec(QueryItem.from(query, 8), QueryItem.from(query, 8).$add(query.size * QueryItem.$size), null, 0, Math.fround(0));
    }
    // MCE stats count only non-null rows, so adjust for null rows.
    selec *= 1 - stats.stanullfrac;
  } else {
    // No stats at all, so do without
    selec = tsquery_opr_selec(QueryItem.from(query, 8), QueryItem.from(query, 8).$add(query.size * QueryItem.$size), null, 0, Math.fround(0));
    // we assume no nulls here, so no stanullfrac correction
  }
  return selec;
}

/** Extract data from the pg_statistic arrays into useful format. */
export function mcelem_tsquery_selec(query: TSQueryData, mcelem: Arr<Datum>, nmcelem: number, numbers_: Arr<number>, nnumbers: number): Selectivity {
  let minfreq: number = 0;
  let lookup: TextFreq = null;
  let selec: Selectivity = 0;
  let i: number = 0;
  // There should be two more Numbers than Values, because the last two
  // cells are taken for minimal and maximal frequency.  Punt if not.
  //
  // (Note: the MCELEM statistics slot definition allows for a third extra
  // number containing the frequency of nulls, but we're not expecting that
  // to appear for a tsvector column.)
  if (nnumbers !== nmcelem + 2) {
    return tsquery_opr_selec(QueryItem.from(query, 8), QueryItem.from(query, 8).$add(query.size * QueryItem.$size), null, 0, Math.fround(0));
  }
  // Transpose the data into a single array so we can use bsearch().
  lookup = allocObjs(TextFreq, nmcelem);
  for (i = 0; i < nmcelem; i++) {
    // The text Datums came from an array, so it cannot be compressed or
    // stored out-of-line -- it's safe to use VARSIZE_ANY*.
    TextFreq.at(lookup, i).element = DatumGetPointer(mcelem[i]);
    TextFreq.at(lookup, i).frequency = numbers_[i];
  }
  // Grab the lowest MCE frequency. compute_tsvector_stats() stored it for
  // us in the one before the last cell of the Numbers array.
  minfreq = numbers_[nnumbers - 2];
  selec = tsquery_opr_selec(QueryItem.from(query, 8), QueryItem.from(query, 8).$add(query.size * QueryItem.$size), lookup, nmcelem, minfreq);
  pfree(lookup);
  return selec;
}

/**
 * Traverse the tsquery in preorder, calculating selectivity as:
 *
 *  selec(left_oper) * selec(right_oper) in AND & PHRASE nodes,
 *
 *  selec(left_oper) + selec(right_oper) -
 *   selec(left_oper) * selec(right_oper) in OR nodes,
 *
 *  1 - select(oper) in NOT nodes
 *
 *  histogram-based estimation in prefix VAL nodes
 *
 *  freq[val] in exact VAL nodes, if the value is in MCELEM
 *  min(freq[MCELEM]) / 2 in VAL nodes, if it is not
 *
 * The MCELEM array is already sorted (see ts_typanalyze.c), so we can use
 * binary search for determining freq[MCELEM].
 *
 * If we don't have stats for the tsvector, we still use this logic,
 * except we use default estimates for VAL nodes.  This case is signaled
 * by lookup == NULL.
 */
export function tsquery_opr_selec(item: QueryItem, operand: Ptr, lookup: TextFreq, length: number, minfreq: number): Selectivity {
  let selec: Selectivity = 0;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  if (item.type === QI_VAL) {
    const oper: QueryOperand = QueryOperand.of(item);
    const key = new LexemeKey();
    // Prepare the key for bsearch().
    key.lexeme = operand.$add(oper.distance | 0);
    key.length = oper.length | 0;
    if (oper.prefix) {
      // Prefix match, ie the query item is lexeme:*
      let matched: Selectivity = 0;
      let allmces: Selectivity = 0;
      let i: number = 0;
      let n_matched: number = 0;
      // Our strategy is to scan through the MCELEM list and combine the
      // frequencies of the ones that match the prefix.  We then
      // extrapolate the fraction of matching MCELEMs to the remaining
      // rows, assuming that the MCELEMs are representative of the whole
      // lexeme population in this respect.  (Compare
      // histogram_selectivity().)  Note that these are most common
      // elements not most common values, so they're not mutually
      // exclusive.  We treat occurrences as independent events.
      //
      // This is only a good plan if we have a pretty fair number of
      // MCELEMs available; we set the threshold at 100.  If no stats or
      // insufficient stats, arbitrarily use DEFAULT_TS_MATCH_SEL*4.
      if (lookup === null || length < 100) {
        return DEFAULT_TS_MATCH_SEL * 4;
      }
      matched = allmces = 0;
      n_matched = 0;
      for (i = 0; i < length; i++) {
        const t: TextFreq = TextFreq.at(lookup, i);
        const tlen: number = VARSIZE_ANY_EXHDR(t.element) | 0;
        if (tlen >= key.length && strncmp(key.lexeme, VARDATA_ANY(t.element), key.length) === 0) {
          matched += t.frequency - matched * t.frequency;
          n_matched++;
        }
        allmces += t.frequency - allmces * t.frequency;
      }
      // Clamp to ensure sanity in the face of roundoff error
      if (matched < 0) {
        matched = 0;
      } else if (matched > 1) {
        matched = 1;
      }
      if (allmces < 0) {
        allmces = 0;
      } else if (allmces > 1) {
        allmces = 1;
      }
      selec = matched + (1 - allmces) * (n_matched / length);
      // In any case, never believe that a prefix match has selectivity
      // less than we would assign for a non-MCELEM lexeme.  This
      // preserves the property that "word:*" should be estimated to
      // match at least as many rows as "word" would be.
      selec = (0.005 < Math.fround(minfreq / Math.fround(2)) ? 0.005 : Math.fround(minfreq / Math.fround(2))) > selec ? 0.005 < Math.fround(minfreq / Math.fround(2)) ? 0.005 : Math.fround(minfreq / Math.fround(2)) : selec;
    } else {
      // Regular exact lexeme match
      let searchres: TextFreq = null;
      // If no stats for the variable, use DEFAULT_TS_MATCH_SEL
      if (lookup === null) {
        return DEFAULT_TS_MATCH_SEL;
      }
      searchres = bsearch(key, lookup, length, TextFreq.$size, compare_lexeme_textfreq);
      if (searchres) {
        // The element is in MCELEM.  Return precise selectivity (or
        // at least as precise as ANALYZE could find out).
        selec = searchres.frequency;
      } else {
        // The element is not in MCELEM.  Estimate its frequency as
        // half that of the least-frequent MCE.  (We know it cannot be
        // more than minfreq, and it could be a great deal less.  Half
        // seems like a good compromise.)  For probably-historical
        // reasons, clamp to not more than DEFAULT_TS_MATCH_SEL.
        selec = 0.005 < Math.fround(minfreq / Math.fround(2)) ? 0.005 : Math.fround(minfreq / Math.fround(2));
      }
    }
  } else {
    // Current TSQuery node is an operator
    let s1: Selectivity = 0;
    let s2: Selectivity = 0;
    switch (item.$m.getI8(item.$o + 1 /* qoperator.oper */)) {
      case OP_NOT:
        selec = 1 - tsquery_opr_selec(QueryItem.at(item, 1), operand, lookup, length, minfreq);
        break;
      case OP_PHRASE:
      case OP_AND:
        s1 = tsquery_opr_selec(QueryItem.at(item, 1), operand, lookup, length, minfreq);
        s2 = tsquery_opr_selec(QueryItem.at(item, item.$m.getU32(item.$o + 4 /* qoperator.left */)), operand, lookup, length, minfreq);
        selec = s1 * s2;
        break;
      case OP_OR:
        s1 = tsquery_opr_selec(QueryItem.at(item, 1), operand, lookup, length, minfreq);
        s2 = tsquery_opr_selec(QueryItem.at(item, item.$m.getU32(item.$o + 4 /* qoperator.left */)), operand, lookup, length, minfreq);
        selec = s1 + s2 - s1 * s2;
        break;
      default:
        throw elog(21, $c, 420, 'tsquery_opr_selec')("unrecognized operator: %d", item.$m.getI8(item.$o + 1 /* qoperator.oper */));
        selec = 0; // keep compiler quiet
        break;
    }
  }
  // Clamp intermediate results to stay sane despite roundoff error
  if (selec < 0) {
    selec = 0;
  } else if (selec > 1) {
    selec = 1;
  }
  return selec;
}

/**
 * bsearch() comparator for a lexeme (non-NULL terminated string with length)
 * and a TextFreq. Use length, then byte-for-byte comparison, because that's
 * how ANALYZE code sorted data before storing it in a statistic tuple.
 * See ts_typanalyze.c for details.
 */
export function compare_lexeme_textfreq(e1: any, e2: any): number {
  const key: LexemeKey = e1;
  const t: TextFreq = e2;
  let len1: number = 0;
  let len2: number = 0;
  len1 = key.length;
  len2 = VARSIZE_ANY_EXHDR(t.element) | 0;
  // Compare lengths first, possibly avoiding a strncmp call
  if (len1 > len2) {
    return 1;
  } else if (len1 < len2) {
    return -1;
  }
  // Fall back on byte-for-byte comparison
  return strncmp(key.lexeme, VARDATA_ANY(t.element), len1);
}
