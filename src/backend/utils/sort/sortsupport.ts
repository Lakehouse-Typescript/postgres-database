// sortsupport.c
//   Support routines for accelerated sorting.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/sort/sortsupport.c
import { get_opfamily_proc, get_ordering_op_properties } from '../cache/lsyscache.ts';
import { OidFunctionCall1Coll, fmgr_info_cxt } from '../fmgr/fmgr.ts';
import { COMPARE_GT } from '../../../include/access/cmptype.ts';
import { GIST_SORTSUPPORT_PROC } from '../../../include/access/gist.ts';
import { BTORDER_PROC, BTSORTSUPPORT_PROC } from '../../../include/access/nbtree.ts';
import { GIST_AM_OID } from '../../../include/catalog/pg_am_d.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import { NullableDatum } from '../../../include/postgres.ts';
import { Datum, Layout, allocOf, bare, elemAt } from '../../../runtime/c.ts';
import { DatumGetInt32 } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import type { CompareType } from '../../../include/access/cmptype.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

/** Info needed to use an old-style comparison function as a sort comparator */
export class SortShimExtra extends bare(FmgrInfo) {
  /** reusable callinfo structure */
  fcinfo: FunctionCallInfoBaseData = new FunctionCallInfoBaseData();
  constructor() { super(); this.fn_addr = null; this.fn_oid = 0; this.fn_nargs = 0; this.fn_strict = false; this.fn_retset = false; this.fn_stats = 0; this.fn_extra$v = null; this.fn_extra$p = null; this.fn_mcxt = null; this.fn_expr = null; }
  $copy(s: any): void { super.$copy(s); this.fcinfo.$set(s.fcinfo); }
  $clear(): void { super.$clear(); this.fcinfo.$zero(); }
  static at(p: SortShimExtra, i: number): SortShimExtra { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["fcinfo", 48, "obj", 0, () => FunctionCallInfoBaseData]];
}

/** For error reports. */
const $c = 'sortsupport.c';

// Info needed to use an old-style comparison function as a sort comparator

// lookup data for comparison function

// reusable callinfo structure

/**
 * Shim function for calling an old-style comparator
 *
 * This is essentially an inlined version of FunctionCall2Coll(), except
 * we assume that the FunctionCallInfoBaseData was already mostly set up by
 * PrepareSortSupportComparisonShim.
 */
export function comparison_shim(x: Datum, y: Datum, ssup: SortSupportData): number {
  const extra: SortShimExtra = ssup.ssup_extra;
  let result: Datum = 0;
  extra.fcinfo.args[0].value = x;
  extra.fcinfo.args[1].value = y;
  // just for paranoia's sake, we reset isnull each time
  extra.fcinfo.isnull = false;
  result = extra.fcinfo.flinfo.fn_addr(extra.fcinfo);
  // Check for null result, since caller is clearly not expecting one
  if (extra.fcinfo.isnull) {
    throw elog(21, $c, 58, 'comparison_shim')("function %u returned NULL", extra.fn_oid);
  }
  return DatumGetInt32(result);
}

/**
 * Set up a shim function to allow use of an old-style btree comparison
 * function as if it were a sort support comparator.
 */
export function PrepareSortSupportComparisonShim(cmpFunc: Oid, ssup: SortSupportData): void {
  let extra: SortShimExtra = null;
  extra = allocOf(SortShimExtra, 112);
  // Lookup the comparison function
  fmgr_info_cxt(cmpFunc, extra, ssup.ssup_cxt);
  // We can initialize the callinfo just once and re-use it
  extra.fcinfo.flinfo = extra;
  extra.fcinfo.context = null;
  extra.fcinfo.resultinfo = null;
  extra.fcinfo.fncollation = ssup.ssup_collation;
  extra.fcinfo.isnull = false;
  extra.fcinfo.nargs = 2;
  extra.fcinfo.args[0].isnull = false;
  extra.fcinfo.args[1].isnull = false;
  ssup.ssup_extra = extra;
  ssup.comparator = comparison_shim;
}

/**
 * Look up and call sortsupport function to setup SortSupport comparator;
 * or if no such function exists or it declines to set up the appropriate
 * state, prepare a suitable shim.
 */
export function FinishSortSupportFunction(opfamily: Oid, opcintype: Oid, ssup: SortSupportData): void {
  let sortSupportFunction: Oid = 0;
  // Look for a sort support function
  sortSupportFunction = get_opfamily_proc(opfamily, opcintype, opcintype, BTSORTSUPPORT_PROC);
  if (sortSupportFunction !== 0) {
    // The sort support function can provide a comparator, but it can also
    // choose not to so (e.g. based on the selected collation).
    OidFunctionCall1Coll(sortSupportFunction, 0, ssup ?? 0);
  }
  if (ssup.comparator === null) {
    let sortFunction: Oid = 0;
    sortFunction = get_opfamily_proc(opfamily, opcintype, opcintype, BTORDER_PROC);
    if (sortFunction === 0) {
      throw elog(21, $c, 118, 'FinishSortSupportFunction')("missing support function %d(%u,%u) in opfamily %u", 1, opcintype, opcintype, opfamily);
    }
    // We'll use a shim to call the old-style btree comparator
    PrepareSortSupportComparisonShim(sortFunction, ssup);
  }
}

/**
 * Fill in SortSupport given an ordering operator (btree "<" or ">" operator).
 *
 * Caller must previously have zeroed the SortSupportData structure and then
 * filled in ssup_cxt, ssup_collation, and ssup_nulls_first.  This will fill
 * in ssup_reverse as well as the comparator function pointer.
 */
export function PrepareSortSupportFromOrderingOp(orderingOp: Oid, ssup: SortSupportData): void {
  const opfamily = [0];
  const opcintype = [0];
  const cmptype = [0];
  // Find the operator in pg_amop
  if (!get_ordering_op_properties(orderingOp, opfamily, opcintype, cmptype)) {
    throw elog(21, $c, 145, 'PrepareSortSupportFromOrderingOp')("operator %u is not a valid ordering operator", orderingOp);
  }
  ssup.ssup_reverse = cmptype[0] === COMPARE_GT;
  FinishSortSupportFunction(opfamily[0], opcintype[0], ssup);
}

/**
 * Fill in SortSupport given an index relation and attribute.
 *
 * Caller must previously have zeroed the SortSupportData structure and then
 * filled in ssup_cxt, ssup_attno, ssup_collation, and ssup_nulls_first.  This
 * will fill in ssup_reverse (based on the supplied argument), as well as the
 * comparator function pointer.
 */
export function PrepareSortSupportFromIndexRel(indexRel: RelationData, reverse: boolean, ssup: SortSupportData): void {
  const opfamily: Oid = indexRel.rd_opfamily[ssup.ssup_attno - 1];
  const opcintype: Oid = indexRel.rd_opcintype[ssup.ssup_attno - 1];
  if (!indexRel.rd_indam.amcanorder) {
    throw elog(21, $c, 170, 'PrepareSortSupportFromIndexRel')("unexpected non-amcanorder AM: %u", indexRel.rd_rel.relam);
  }
  ssup.ssup_reverse = reverse;
  FinishSortSupportFunction(opfamily, opcintype, ssup);
}

/**
 * Fill in SortSupport given a GiST index relation
 *
 * Caller must previously have zeroed the SortSupportData structure and then
 * filled in ssup_cxt, ssup_attno, ssup_collation, and ssup_nulls_first.  This
 * will fill in ssup_reverse (always false for GiST index build), as well as
 * the comparator function pointer.
 */
export function PrepareSortSupportFromGistIndexRel(indexRel: RelationData, ssup: SortSupportData): void {
  const opfamily: Oid = indexRel.rd_opfamily[ssup.ssup_attno - 1];
  const opcintype: Oid = indexRel.rd_opcintype[ssup.ssup_attno - 1];
  let sortSupportFunction: Oid = 0;
  if (indexRel.rd_rel.relam !== GIST_AM_OID) {
    throw elog(21, $c, 194, 'PrepareSortSupportFromGistIndexRel')("unexpected non-gist AM: %u", indexRel.rd_rel.relam);
  }
  ssup.ssup_reverse = false;
  // Look up the sort support function. This is simpler than for B-tree
  // indexes because we don't support the old-style btree comparators.
  sortSupportFunction = get_opfamily_proc(opfamily, opcintype, opcintype, GIST_SORTSUPPORT_PROC);
  if (sortSupportFunction === 0) {
    throw elog(21, $c, 204, 'PrepareSortSupportFromGistIndexRel')("missing support function %d(%u,%u) in opfamily %u", 11, opcintype, opcintype, opfamily);
  }
  OidFunctionCall1Coll(sortSupportFunction, 0, ssup ?? 0);
}
