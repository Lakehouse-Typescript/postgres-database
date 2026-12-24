// setrefs.c
//   Post-processing of a completed plan tree: fix references to subplan
//   vars, compute regproc values for operators, etc
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/plan/setrefs.c
import { bms_add_member, bms_add_members, bms_equal, bms_intersect, bms_is_subset, bms_make_singleton, bms_next_member } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lappend_int, lappend_oid, list_concat, list_make1_impl } from '../../nodes/list.ts';
import { flatCopyTargetEntry, makeNullConst, makeTargetEntry, makeVar, makeVarFromTargetEntry } from '../../nodes/makefuncs.ts';
import { exprCollation, exprType, exprTypmod, expression_tree_mutator_impl, expression_tree_walker_impl, query_tree_walker_impl, set_opfuncid, set_sa_opfuncid } from '../../nodes/nodeFuncs.ts';
import { bmsToString } from '../../nodes/outfuncs.ts';
import { is_dummy_rel } from '../path/joinrels.ts';
import { mark_partial_aggref } from './planner.ts';
import { SS_compute_initplan_cost } from './subselect.ts';
import { fetch_upper_rel, find_base_rel } from '../util/relnode.ts';
import { apply_tlist_labeling, tlist_member } from '../util/tlist.ts';
import { addRTEPermissionInfo, getRTEPermissionInfo } from '../../parser/parse_relation.ts';
import { remove_nulling_relids } from '../../rewrite/rewriteManip.ts';
import { UtilityContainsQuery } from '../../tcop/utility.ts';
import { GetSysCacheHashValue } from '../../utils/cache/syscache.ts';
import { FirstUnpinnedObjectId } from '../../../include/access/transam.ts';
import { PROCOID, TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { AGGSPLIT_FINAL_DESERIAL, AGGSPLIT_INITIAL_SERIAL, CMD_UTILITY, JOIN_INNER, ONCONFLICT_SELECT, ONCONFLICT_UPDATE, T_Agg, T_Aggref, T_AlternativeSubPlan, T_Append, T_BitmapAnd, T_BitmapHeapScan, T_BitmapIndexScan, T_BitmapOr, T_CallStmt, T_Const, T_CteScan, T_CurrentOfExpr, T_CustomScan, T_DistinctExpr, T_ElidedNode, T_ForeignScan, T_FuncExpr, T_FunctionScan, T_Gather, T_GatherMerge, T_Group, T_GroupingFunc, T_Hash, T_HashJoin, T_IncrementalSort, T_IndexOnlyScan, T_IndexScan, T_Limit, T_List, T_LockRows, T_Material, T_Memoize, T_MergeAppend, T_MergeJoin, T_ModifyTable, T_NamedTuplestoreScan, T_NestLoop, T_NullIfExpr, T_OpExpr, T_Param, T_PlaceHolderVar, T_PlanInvalItem, T_PlannerGlobal, T_PlannerInfo, T_ProjectSet, T_Query, T_RangeTblEntry, T_RecursiveUnion, T_Result, T_SampleScan, T_ScalarArrayOpExpr, T_SeqScan, T_SetOp, T_Sort, T_SubPlanRTInfo, T_SubqueryScan, T_TableFuncScan, T_TidRangeScan, T_TidScan, T_Unique, T_ValuesScan, T_Var, T_WindowAgg, T_WindowFunc, T_WorkTableScan } from '../../../include/nodes/nodes.ts';
import { RTEPermissionInfo, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_SUBQUERY, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import { PlannerGlobal, PlannerInfo, UPPERREL_FINAL } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { ElidedNode, PlanInvalItem, PlanRowMark, SUBQUERY_SCAN_NONTRIVIAL, SUBQUERY_SCAN_TRIVIAL, SubPlanRTInfo } from '../../../include/nodes/plannodes.ts';
import { Aggref, INDEX_VAR, INNER_VAR, OUTER_VAR, PARAM_MULTIEXPR, ROWID_VAR, VAR_RETURNING_DEFAULT, Var } from '../../../include/nodes/primnodes.ts';
import { Arr, Layout, Struct, allocOf, elemAt, firstOf, indexOf, intPtr, makeNode, newArray, sizeof, typed } from '../../../runtime/c.ts';
import { DatumGetObjectId, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { Index } from '../../../include/c.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { Cost, Node, NodeTag } from '../../../include/nodes/nodes.ts';
import type { CallStmt, Query, TableSampleClause } from '../../../include/nodes/parsenodes.ts';
import type { AppendRelInfo, MinMaxAggInfo, PlaceHolderVar, RelOptInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForBothState, ForEachState, ForThreeState, List } from '../../../include/nodes/pg_list.ts';
import type { Agg, Append, BitmapAnd, BitmapHeapScan, BitmapIndexScan, BitmapOr, CteScan, CustomScan, ForeignScan, FunctionScan, Gather, GatherMerge, Hash, HashJoin, IndexOnlyScan, IndexScan, Join, Limit, LockRows, Memoize, MergeAppend, MergeJoin, ModifyTable, NamedTuplestoreScan, NestLoop, NestLoopParam, PartitionPruneInfo, PartitionedRelPruneInfo, Plan, Result, SampleScan, SeqScan, SubqueryScan, TableFuncScan, TidRangeScan, TidScan, ValuesScan, WindowAgg, WorkTableScan } from '../../../include/nodes/plannodes.ts';
import type { AlternativeSubPlan, Const, CurrentOfExpr, Expr, FuncExpr, GroupingFunc, MergeAction, OpExpr, Param, ScalarArrayOpExpr, SubPlan, TableFunc, TargetEntry, WindowFunc } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export const NRM_EQUAL: number = 0;
export const NRM_SUBSET: number = 1;
export const NRM_SUPERSET: number = 2;

export type NullingRelsMatch = number;

export class tlist_vinfo extends Struct {
  /** RT index of Var */
  varno: number = 0;
  /** attr number of Var */
  varattno: AttrNumber = 0;
  /** TLE position of Var */
  resno: AttrNumber = 0;
  /** Var's varnullingrels */
  varnullingrels: Bitmapset = null;
  $copy(s: any): void { this.varno = s.varno; this.varattno = s.varattno; this.resno = s.resno; this.varnullingrels = s.varnullingrels; }
  $clear(): void { this.varno = 0; this.varattno = 0; this.resno = 0; this.varnullingrels = null; }
  static at(p: tlist_vinfo, i: number): tlist_vinfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["varno", 0, "i32", 0], ["varattno", 4, "i16", 0], ["resno", 6, "i16", 0], ["varnullingrels", 8, "ptr", 0]];
}

export class indexed_tlist extends Struct {
  /** underlying target list */
  tlist: List = null;
  /** number of plain Var tlist entries */
  num_vars: number = 0;
  /** are there PlaceHolderVar entries? */
  has_ph_vars: boolean = false;
  /** are there other entries? */
  has_non_vars: boolean = false;
  /** has num_vars entries */
  vars: tlist_vinfo[] = null;
  $copy(s: any): void { this.tlist = s.tlist; this.num_vars = s.num_vars; this.has_ph_vars = s.has_ph_vars; this.has_non_vars = s.has_non_vars; }
  $clear(): void { this.tlist = null; this.num_vars = 0; this.has_ph_vars = false; this.has_non_vars = false; }
  static at(p: indexed_tlist, i: number): indexed_tlist { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["tlist", 0, "ptr", 0], ["num_vars", 8, "i32", 0], ["has_ph_vars", 12, "bool", 0], ["has_non_vars", 13, "bool", 0], ["vars", 16, "obj[]", -1, () => tlist_vinfo]];
}

export class fix_scan_expr_context extends Struct {
  root: PlannerInfo = null;
  rtoffset: number = 0;
  num_exec: number = 0;
  $copy(s: any): void { this.root = s.root; this.rtoffset = s.rtoffset; this.num_exec = s.num_exec; }
  $clear(): void { this.root = null; this.rtoffset = 0; this.num_exec = 0; }
  static at(p: fix_scan_expr_context, i: number): fix_scan_expr_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["root", 0, "ptr", 0], ["rtoffset", 8, "i32", 0], ["num_exec", 16, "f64", 0]];
}

export class fix_join_expr_context extends Struct {
  root: PlannerInfo = null;
  outer_itlist: indexed_tlist = null;
  inner_itlist: indexed_tlist = null;
  acceptable_rel: Index = 0;
  rtoffset: number = 0;
  nrm_match: number = 0;
  num_exec: number = 0;
  $copy(s: any): void { this.root = s.root; this.outer_itlist = s.outer_itlist; this.inner_itlist = s.inner_itlist; this.acceptable_rel = s.acceptable_rel; this.rtoffset = s.rtoffset; this.nrm_match = s.nrm_match; this.num_exec = s.num_exec; }
  $clear(): void { this.root = null; this.outer_itlist = null; this.inner_itlist = null; this.acceptable_rel = 0; this.rtoffset = 0; this.nrm_match = 0; this.num_exec = 0; }
  static at(p: fix_join_expr_context, i: number): fix_join_expr_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["root", 0, "ptr", 0], ["outer_itlist", 8, "ptr", 0], ["inner_itlist", 16, "ptr", 0], ["acceptable_rel", 24, "u32", 0], ["rtoffset", 28, "i32", 0], ["nrm_match", 32, "e32", 0], ["num_exec", 40, "f64", 0]];
}

export class fix_upper_expr_context extends Struct {
  root: PlannerInfo = null;
  subplan_itlist: indexed_tlist = null;
  newvarno: number = 0;
  rtoffset: number = 0;
  nrm_match: number = 0;
  num_exec: number = 0;
  $copy(s: any): void { this.root = s.root; this.subplan_itlist = s.subplan_itlist; this.newvarno = s.newvarno; this.rtoffset = s.rtoffset; this.nrm_match = s.nrm_match; this.num_exec = s.num_exec; }
  $clear(): void { this.root = null; this.subplan_itlist = null; this.newvarno = 0; this.rtoffset = 0; this.nrm_match = 0; this.num_exec = 0; }
  static at(p: fix_upper_expr_context, i: number): fix_upper_expr_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["root", 0, "ptr", 0], ["subplan_itlist", 8, "ptr", 0], ["newvarno", 16, "i32", 0], ["rtoffset", 20, "i32", 0], ["nrm_match", 24, "e32", 0], ["num_exec", 32, "f64", 0]];
}

export class fix_windowagg_cond_context extends Struct {
  root: PlannerInfo = null;
  subplan_itlist: indexed_tlist = null;
  newvarno: number = 0;
  $copy(s: any): void { this.root = s.root; this.subplan_itlist = s.subplan_itlist; this.newvarno = s.newvarno; }
  $clear(): void { this.root = null; this.subplan_itlist = null; this.newvarno = 0; }
  static at(p: fix_windowagg_cond_context, i: number): fix_windowagg_cond_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["root", 0, "ptr", 0], ["subplan_itlist", 8, "ptr", 0], ["newvarno", 16, "i32", 0]];
}

/** Context info for flatten_rtes_walker() */
export class flatten_rtes_walker_context extends Struct {
  glob: PlannerGlobal = null;
  query: Query = null;
  $copy(s: any): void { this.glob = s.glob; this.query = s.query; }
  $clear(): void { this.glob = null; this.query = null; }
  static at(p: flatten_rtes_walker_context, i: number): flatten_rtes_walker_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["glob", 0, "ptr", 0], ["query", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'setrefs.c';

// expect exact match of nullingrels

// actual Var may have a subset of input

// actual Var may have a superset of input

// RT index of Var

// attr number of Var

// TLE position of Var

// Var's varnullingrels

// underlying target list

// number of plain Var tlist entries

// are there PlaceHolderVar entries?

// are there other entries?

// has num_vars entries

// Context info for flatten_rtes_walker()

// Selecting the best alternative in an AlternativeSubPlan expression requires
// estimating how many times that expression will be evaluated.  For an
// expression in a plan node's targetlist, the plan's estimated number of
// output rows is clearly what to use, but for an expression in a qual it's
// far less clear.  Since AlternativeSubPlans aren't heavily used, we don't
// want to expend a lot of cycles making such estimates.  What we use is twice
// the number of output rows.  That's not entirely unfounded: we know that
// clause_selectivity() would fall back to a default selectivity estimate
// of 0.5 for any SubPlan, so if the qual containing the SubPlan is the last
// to be applied (which it likely would be, thanks to order_qual_clauses()),
// this matches what we could have estimated in a far more laborious fashion.
// Obviously there are many other scenarios, but it's probably not worth the
// trouble to try to improve on this estimate, especially not when we don't
// have a better estimate for the selectivity of the SubPlan qual itself.

// Check if a Const node is a regclass value.  We accept plain OID too,
// since a regclass Const will get folded to that type if it's an argument
// to oideq or similar operators.  (This might result in some extraneous
// values in a plan's list of relation dependencies, but the worst result
// would be occasional useless replans.)

// SUBPLAN REFERENCES

/**
 * set_plan_references
 *
 * This is the final processing pass of the planner/optimizer.  The plan
 * tree is complete; we just have to adjust some representational details
 * for the convenience of the executor:
 *
 * 1. We flatten the various subquery rangetables into a single list, and
 * zero out RangeTblEntry fields that are not useful to the executor.
 *
 * 2. We adjust Vars in scan nodes to be consistent with the flat rangetable.
 *
 * 3. We adjust Vars in upper plan nodes to refer to the outputs of their
 * subplans.
 *
 * 4. Aggrefs in Agg plan nodes need to be adjusted in some cases involving
 * partial aggregation or minmax aggregate optimization.
 *
 * 5. PARAM_MULTIEXPR Params are replaced by regular PARAM_EXEC Params,
 * now that we have finished planning all MULTIEXPR subplans.
 *
 * 6. AlternativeSubPlan expressions are replaced by just one of their
 * alternatives, using an estimate of how many times they'll be executed.
 *
 * 7. We compute regproc OIDs for operators (ie, we look up the function
 * that implements each op).
 *
 * 8. We create lists of specific objects that the plan depends on.
 * This will be used by plancache.c to drive invalidation of cached plans.
 * Relation dependencies are represented by OIDs, and everything else by
 * PlanInvalItems (this distinction is motivated by the shared-inval APIs).
 * Currently, relations, user-defined functions, and domains are the only
 * types of objects that are explicitly tracked this way.
 *
 * 9. We assign every plan node in the tree a unique ID.
 *
 * We also perform one final optimization step, which is to delete
 * SubqueryScan, Append, and MergeAppend plan nodes that aren't doing
 * anything useful.  The reason for doing this last is that
 * it can't readily be done before set_plan_references, because it would
 * break set_upper_references: the Vars in the child plan's top tlist
 * wouldn't match up with the Vars in the outer plan tree.  A SubqueryScan
 * serves a necessary function as a buffer between outer query and subquery
 * variable numbering ... but after we've flattened the rangetable this is
 * no longer a problem, since then there's only one rtindex namespace.
 * Likewise, Append and MergeAppend buffer between the parent and child vars
 * of an appendrel, but we don't need to worry about that once we've done
 * set_plan_references.
 *
 * set_plan_references recursively traverses the whole plan tree.
 *
 * The return value is normally the same Plan node passed in, but can be
 * different when the passed-in Plan is a node we decide isn't needed.
 *
 * The flattened rangetable entries are appended to root->glob->finalrtable.
 * Also, rowmarks entries are appended to root->glob->finalrowmarks, and the
 * RT indexes of ModifyTable result relations to root->glob->resultRelations,
 * and flattened AppendRelInfos are appended to root->glob->appendRelations.
 * Plan dependencies are appended to root->glob->relationOids (for relations)
 * and root->glob->invalItems (for everything else).
 *
 * Notice that we modify Plan nodes in-place, but use expression_tree_mutator
 * to process targetlist and qual expressions.  We can assume that the Plan
 * nodes were just built by the planner and are not multiply referenced, but
 * it's not so safe to assume that for expression tree nodes.
 */
export function set_plan_references(root: PlannerInfo, plan: Plan): Plan {
  let result: Plan = null;
  const glob: PlannerGlobal = root.glob;
  const rtoffset: number = list_length(glob.finalrtable);
  let lc: ListCell = null;
  // Add all the query's RTEs to the flattened rangetable.  The live ones
  // will have their rangetable indexes increased by rtoffset.  (Additional
  // RTEs, not referenced by the Plan tree, might get added after those.)
  add_rtes_to_flat_rtable(root, false);
  // Adjust RT indexes of PlanRowMarks and add to final rowmarks list
  for (let lc__state = { l: root.rowMarks, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rc: PlanRowMark = lc.ptr_value;
    let newrc: PlanRowMark = null;
    // sanity check on existing row marks
    // flat copy is enough since all fields are scalars
    newrc = new PlanRowMark();
    newrc.$set(rc);
    // adjust indexes ... but *not* the rowmarkId
    newrc.rti = (newrc.rti + (rtoffset >>> 0)) >>> 0;
    newrc.prti = (newrc.prti + (rtoffset >>> 0)) >>> 0;
    glob.finalrowmarks = lappend(glob.finalrowmarks, newrc);
  }
  // Adjust RT indexes of AppendRelInfos and add to final appendrels list.
  // We assume the AppendRelInfos were built during planning and don't need
  // to be copied.
  for (let lc__state = { l: root.append_rel_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const appinfo: AppendRelInfo = lc.ptr_value;
    // adjust RT indexes
    appinfo.parent_relid = (appinfo.parent_relid + (rtoffset >>> 0)) >>> 0;
    appinfo.child_relid = (appinfo.child_relid + (rtoffset >>> 0)) >>> 0;
    // Rather than adjust the translated_vars entries, just drop 'em.
    // Neither the executor nor EXPLAIN currently need that data.
    appinfo.translated_vars = null;
    glob.appendRelations = lappend(glob.appendRelations, appinfo);
  }
  // If needed, create workspace for processing AlternativeSubPlans
  if (root.hasAlternativeSubPlans) {
    root.isAltSubplan = newArray(list_length(glob.subplans), false);
    root.isUsedSubplan = newArray(list_length(glob.subplans), false);
  }
  // Now fix the Plan tree
  result = set_plan_refs(root, plan, rtoffset);
  // If we have AlternativeSubPlans, it is likely that we now have some
  // unreferenced subplans in glob->subplans.  To avoid expending cycles on
  // those subplans later, get rid of them by setting those list entries to
  // NULL.  (Note: we can't do this immediately upon processing an
  // AlternativeSubPlan, because there may be multiple copies of the
  // AlternativeSubPlan, and they can get resolved differently.)
  if (root.hasAlternativeSubPlans) {
    for (let lc__state = { l: glob.subplans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const ndx: number = lc__state.i;
      // If it was used by some AlternativeSubPlan in this query level,
      // but wasn't selected as best by any AlternativeSubPlan, then we
      // don't need it.  Do not touch subplans that aren't parts of
      // AlternativeSubPlans.
      if (root.isAltSubplan[ndx] && !root.isUsedSubplan[ndx]) {
        lc.ptr_value = null;
      }
    }
  }
  return result;
}

/**
 * Extract RangeTblEntries from the plan's rangetable, and add to flat rtable
 *
 * This can recurse into subquery plans; "recursing" is true if so.
 *
 * This also seems like a good place to add the query's RTEPermissionInfos to
 * the flat rteperminfos.
 */
export function add_rtes_to_flat_rtable(root: PlannerInfo, recursing: boolean): void {
  const glob: PlannerGlobal = root.glob;
  let rti: Index = 0;
  let lc: ListCell = null;
  // Record enough information to make it possible for code that looks at
  // the final range table to understand how it was constructed. (If
  // finalrtable is still NIL, then this is the very topmost PlannerInfo,
  // which will always have plan_name == NULL and rtoffset == 0; we omit the
  // degenerate list entry.)
  if (root.glob.finalrtable !== null) {
    const rtinfo: SubPlanRTInfo = makeNode(SubPlanRTInfo, T_SubPlanRTInfo);
    rtinfo.plan_name = root.plan_name;
    rtinfo.rtoffset = list_length(root.glob.finalrtable) >>> 0;
    // When recursing = true, it's an unplanned or dummy subquery.
    rtinfo.dummy = recursing;
    root.glob.subrtinfos = lappend(root.glob.subrtinfos, rtinfo);
  }
  // Add the query's own RTEs to the flattened rangetable.
  //
  // At top level, we must add all RTEs so that their indexes in the
  // flattened rangetable match up with their original indexes.  When
  // recursing, we only care about extracting relation RTEs (and subquery
  // RTEs that were once relation RTEs).
  for (let lc__state = { l: root.parse.rtable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rte: RangeTblEntry = lc.ptr_value;
    if (!recursing || rte.rtekind === RTE_RELATION || rte.rtekind === RTE_SUBQUERY && rte.relid !== 0) {
      add_rte_to_flat_rtable(glob, root.parse.rteperminfos, rte);
    }
  }
  // If there are any dead subqueries, they are not referenced in the Plan
  // tree, so we must add RTEs contained in them to the flattened rtable
  // separately.  (If we failed to do this, the executor would not perform
  // expected permission checks for tables mentioned in such subqueries.)
  //
  // Note: this pass over the rangetable can't be combined with the previous
  // one, because that would mess up the numbering of the live RTEs in the
  // flattened rangetable.
  rti = 1;
  for (let lc__state = { l: root.parse.rtable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rte: RangeTblEntry = lc.ptr_value;
    // We should ignore inheritance-parent RTEs: their contents have been
    // pulled up into our rangetable already.  Also ignore any subquery
    // RTEs without matching RelOptInfos, as they likewise have been
    // pulled up.
    if (rte.rtekind === RTE_SUBQUERY && !rte.inh && rti < root.simple_rel_array_size >>> 0) {
      const rel: RelOptInfo = root.simple_rel_array[rti];
      if (rel !== null) { // sanity check on array
        // The subquery might never have been planned at all, if it
        // was excluded on the basis of self-contradictory constraints
        // in our query level.  In this case apply
        // flatten_unplanned_rtes.
        //
        // If it was planned but the result rel is dummy, we assume
        // that it has been omitted from our plan tree (see
        // set_subquery_pathlist), and recurse to pull up its RTEs.
        //
        // Otherwise, it should be represented by a SubqueryScan node
        // somewhere in our plan tree, and we'll pull up its RTEs when
        // we process that plan node.
        //
        // However, if we're recursing, then we should pull up RTEs
        // whether the subquery is dummy or not, because we've found
        // that some upper query level is treating this one as dummy,
        // and so we won't scan this level's plan tree at all.
        if (rel.subroot === null) {
          flatten_unplanned_rtes(glob, rte);
        } else if (recursing || is_dummy_rel(fetch_upper_rel(rel.subroot, UPPERREL_FINAL, null))) {
          add_rtes_to_flat_rtable(rel.subroot, true);
        }
      }
    }
    rti = (rti + 1) >>> 0;
  }
}

/** Extract RangeTblEntries from a subquery that was never planned at all */
export function flatten_unplanned_rtes(glob: PlannerGlobal, rte: RangeTblEntry): void {
  const cxt = new flatten_rtes_walker_context();
  cxt.glob = glob;
  cxt.query = rte.subquery;
  // Use query_tree_walker to find all RTEs in the parse tree
  query_tree_walker_impl(rte.subquery, flatten_rtes_walker as any, cxt, 0x10);
}

export function flatten_rtes_walker(node: Node, cxt: flatten_rtes_walker_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_RangeTblEntry) {
    const rte: RangeTblEntry = node as any as RangeTblEntry;
    // As above, we need only save relation RTEs and former relations
    if (rte.rtekind === RTE_RELATION || rte.rtekind === RTE_SUBQUERY && rte.relid !== 0) {
      add_rte_to_flat_rtable(cxt.glob, cxt.query.rteperminfos, rte);
    }
    return false;
  }
  if (node.type === T_Query) {
    // Recurse into subselects.  Must update cxt->query to this query so
    // that the rtable and rteperminfos correspond with each other.
    const save_query: Query = cxt.query;
    let result: boolean = false;
    cxt.query = node as any as Query;
    result = query_tree_walker_impl(node as any as Query, flatten_rtes_walker as any, cxt, 0x10);
    cxt.query = save_query;
    return result;
  }
  return expression_tree_walker_impl(node, flatten_rtes_walker as any, cxt);
}

/**
 * Add (a copy of) the given RTE to the final rangetable and also the
 * corresponding RTEPermissionInfo, if any, to final rteperminfos.
 *
 * In the flat rangetable, we zero out substructure pointers that are not
 * needed by the executor; this reduces the storage space and copying cost
 * for cached plans.  We keep only the ctename, alias, eref Alias fields,
 * which are needed by EXPLAIN, and perminfoindex which is needed by the
 * executor to fetch the RTE's RTEPermissionInfo.
 */
export function add_rte_to_flat_rtable(glob: PlannerGlobal, rteperminfos: List, rte: RangeTblEntry): void {
  let newrte: RangeTblEntry = null;
  // flat copy to duplicate all the scalar fields
  newrte = new RangeTblEntry();
  newrte.$set(rte);
  // zap unneeded sub-structure
  newrte.tablesample = null;
  newrte.subquery = null;
  newrte.joinaliasvars = null;
  newrte.joinleftcols = null;
  newrte.joinrightcols = null;
  newrte.join_using_alias = null;
  newrte.functions = null;
  newrte.tablefunc = null;
  newrte.values_lists = null;
  newrte.coltypes = null;
  newrte.coltypmods = null;
  newrte.colcollations = null;
  newrte.groupexprs = null;
  newrte.securityQuals = null;
  glob.finalrtable = lappend(glob.finalrtable, newrte);
  // If it's a plain relation RTE (or a subquery that was once a view
  // reference), add the relation OID to relationOids.  Also add its new RT
  // index to the set of relations to be potentially accessed during
  // execution.
  //
  // We do this even though the RTE might be unreferenced in the plan tree;
  // this would correspond to cases such as views that were expanded, child
  // tables that were eliminated by constraint exclusion, etc. Schema
  // invalidation on such a rel must still force rebuilding of the plan.
  //
  // Note we don't bother to avoid making duplicate list entries.  We could,
  // but it would probably cost more cycles than it would save.
  if (newrte.rtekind === RTE_RELATION || newrte.rtekind === RTE_SUBQUERY && newrte.relid !== 0) {
    glob.relationOids = lappend_oid(glob.relationOids, newrte.relid);
    glob.allRelids = bms_add_member(glob.allRelids, list_length(glob.finalrtable));
  }
  // Add a copy of the RTEPermissionInfo, if any, corresponding to this RTE
  // to the flattened global list.
  if (rte.perminfoindex > 0) {
    let perminfo: RTEPermissionInfo = null;
    let newperminfo: RTEPermissionInfo = null;
    // Get the existing one from this query's rteperminfos.
    perminfo = getRTEPermissionInfo(rteperminfos, newrte);
    // Add a new one to finalrteperminfos and copy the contents of the
    // existing one into it.  Note that addRTEPermissionInfo() also
    // updates newrte->perminfoindex to point to newperminfo in
    // finalrteperminfos.
    newrte.perminfoindex = 0; // expected by addRTEPermissionInfo()
    newperminfo = addRTEPermissionInfo(glob.finalrteperminfos$, newrte);
    newperminfo.$set(perminfo);
  }
}

/** set_plan_refs: recurse through the Plan nodes of a single subquery level */
export function set_plan_refs(root: PlannerInfo, plan: Plan, rtoffset: number): Plan {
  let l: ListCell = null;
  if (plan === null) {
    return null;
  }
  // Assign this node a unique ID.
  plan.plan_node_id = root.glob.lastPlanNodeId++;
  // Plan-type-specific fixes
  switch ((plan as any as Node).type) {
    case T_SeqScan:
      {
        const splan: SeqScan = plan as any as SeqScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
      }
      break;
    case T_SampleScan:
      {
        const splan: SampleScan = plan as any as SampleScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
        splan.tablesample = fix_scan_expr(root, splan.tablesample as any as Node, rtoffset, 1) as any as TableSampleClause;
      }
      break;
    case T_IndexScan:
      {
        const splan: IndexScan = plan as any as IndexScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
        splan.indexqual = fix_scan_expr(root, splan.indexqual as any as Node, rtoffset, 1) as any as List;
        splan.indexqualorig = fix_scan_expr(root, splan.indexqualorig as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
        splan.indexorderby = fix_scan_expr(root, splan.indexorderby as any as Node, rtoffset, 1) as any as List;
        splan.indexorderbyorig = fix_scan_expr(root, splan.indexorderbyorig as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
      }
      break;
    case T_IndexOnlyScan:
      {
        const splan: IndexOnlyScan = plan as any as IndexOnlyScan;
        return set_indexonlyscan_references(root, splan, rtoffset);
      }
      break;
    case T_BitmapIndexScan:
      {
        const splan: BitmapIndexScan = plan as any as BitmapIndexScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        // no need to fix targetlist and qual
        splan.indexqual = fix_scan_expr(root, splan.indexqual as any as Node, rtoffset, 1) as any as List;
        splan.indexqualorig = fix_scan_expr(root, splan.indexqualorig as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
      }
      break;
    case T_BitmapHeapScan:
      {
        const splan: BitmapHeapScan = plan as any as BitmapHeapScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
        splan.bitmapqualorig = fix_scan_expr(root, splan.bitmapqualorig as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
      }
      break;
    case T_TidScan:
      {
        const splan: TidScan = plan as any as TidScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
        splan.tidquals = fix_scan_expr(root, splan.tidquals as any as Node, rtoffset, 1) as any as List;
      }
      break;
    case T_TidRangeScan:
      {
        const splan: TidRangeScan = plan as any as TidRangeScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
        splan.tidrangequals = fix_scan_expr(root, splan.tidrangequals as any as Node, rtoffset, 1) as any as List;
      }
      break;
    case T_SubqueryScan:
      // Needs special treatment, see comments below
      return set_subqueryscan_references(root, plan as any as SubqueryScan, rtoffset);
    case T_FunctionScan:
      {
        const splan: FunctionScan = plan as any as FunctionScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
        splan.functions = fix_scan_expr(root, splan.functions as any as Node, rtoffset, 1) as any as List;
      }
      break;
    case T_TableFuncScan:
      {
        const splan: TableFuncScan = plan as any as TableFuncScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
        splan.tablefunc = fix_scan_expr(root, splan.tablefunc as any as Node, rtoffset, 1) as any as TableFunc;
      }
      break;
    case T_ValuesScan:
      {
        const splan: ValuesScan = plan as any as ValuesScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
        splan.values_lists = fix_scan_expr(root, splan.values_lists as any as Node, rtoffset, 1) as any as List;
      }
      break;
    case T_CteScan:
      {
        const splan: CteScan = plan as any as CteScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
      }
      break;
    case T_NamedTuplestoreScan:
      {
        const splan: NamedTuplestoreScan = plan as any as NamedTuplestoreScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
      }
      break;
    case T_WorkTableScan:
      {
        const splan: WorkTableScan = plan as any as WorkTableScan;
        splan.scanrelid = (splan.scanrelid + (rtoffset >>> 0)) >>> 0;
        splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
        splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
      }
      break;
    case T_ForeignScan:
      set_foreignscan_references(root, plan as any as ForeignScan, rtoffset);
      break;
    case T_CustomScan:
      set_customscan_references(root, plan as any as CustomScan, rtoffset);
      break;
    case T_NestLoop:
    case T_MergeJoin:
    case T_HashJoin:
      set_join_references(root, plan as any as Join, rtoffset);
      break;
    case T_Gather:
    case T_GatherMerge:
      {
        set_upper_references(root, plan, rtoffset);
        set_param_references(root, plan);
      }
      break;
    case T_Hash:
      set_hash_references(root, plan, rtoffset);
      break;
    case T_Memoize:
      {
        const mplan: Memoize = plan as any as Memoize;
        // Memoize does not evaluate its targetlist.  It just uses the
        // same targetlist from its outer subnode.
        set_dummy_tlist_references(plan, rtoffset);
        mplan.param_exprs = fix_scan_expr(root, mplan.param_exprs as any as Node, rtoffset, plan.plan_rows) as any as List;
        break;
      }
    case T_Material:
    case T_Sort:
    case T_IncrementalSort:
    case T_Unique:
    case T_SetOp:
      // These plan types don't actually bother to evaluate their
      // targetlists, because they just return their unmodified input
      // tuples.  Even though the targetlist won't be used by the
      // executor, we fix it up for possible use by EXPLAIN (not to
      // mention ease of debugging --- wrong varnos are very confusing).
      set_dummy_tlist_references(plan, rtoffset);
      // Since these plan types don't check quals either, we should not
      // find any qual expression attached to them.
      break;
    case T_LockRows:
      {
        const splan: LockRows = plan as any as LockRows;
        // Like the plan types above, LockRows doesn't evaluate its
        // tlist or quals.  But we have to fix up the RT indexes in
        // its rowmarks.
        set_dummy_tlist_references(plan, rtoffset);
        for (let l__state = { l: splan.rowMarks, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const rc: PlanRowMark = l.ptr_value;
          rc.rti = (rc.rti + (rtoffset >>> 0)) >>> 0;
          rc.prti = (rc.prti + (rtoffset >>> 0)) >>> 0;
        }
      }
      break;
    case T_Limit:
      {
        const splan: Limit = plan as any as Limit;
        // Like the plan types above, Limit doesn't evaluate its tlist
        // or quals.  It does have live expressions for limit/offset,
        // however; and those cannot contain subplan variable refs, so
        // fix_scan_expr works for them.
        set_dummy_tlist_references(plan, rtoffset);
        splan.limitOffset = fix_scan_expr(root, splan.limitOffset, rtoffset, 1);
        splan.limitCount = fix_scan_expr(root, splan.limitCount, rtoffset, 1);
      }
      break;
    case T_Agg:
      {
        const agg: Agg = plan as any as Agg;
        // If this node is combining partial-aggregation results, we
        // must convert its Aggrefs to contain references to the
        // partial-aggregate subexpressions that will be available
        // from the child plan node.
        if ((agg.aggsplit & 0x1) !== 0) {
          plan.targetlist = convert_combining_aggrefs(plan.targetlist as any as Node, null) as any as List;
          plan.qual = convert_combining_aggrefs(plan.qual as any as Node, null) as any as List;
        }
        set_upper_references(root, plan, rtoffset);
      }
      break;
    case T_Group:
      set_upper_references(root, plan, rtoffset);
      break;
    case T_WindowAgg:
      {
        const wplan: WindowAgg = plan as any as WindowAgg;
        // Adjust the WindowAgg's run conditions by swapping the
        // WindowFuncs references out to instead reference the Var in
        // the scan slot so that when the executor evaluates the
        // runCondition, it receives the WindowFunc's value from the
        // slot that the result has just been stored into rather than
        // evaluating the WindowFunc all over again.
        wplan.runCondition = set_windowagg_runcondition_references(root, wplan.runCondition, wplan);
        set_upper_references(root, plan, rtoffset);
        // Like Limit node limit/offset expressions, WindowAgg has
        // frame offset expressions, which cannot contain subplan
        // variable refs, so fix_scan_expr works for them.
        wplan.startOffset = fix_scan_expr(root, wplan.startOffset, rtoffset, 1);
        wplan.endOffset = fix_scan_expr(root, wplan.endOffset, rtoffset, 1);
        wplan.runCondition = fix_scan_expr(root, wplan.runCondition as any as Node, rtoffset, plan.plan_rows) as any as List;
        wplan.runConditionOrig = fix_scan_expr(root, wplan.runConditionOrig as any as Node, rtoffset, plan.plan_rows) as any as List;
      }
      break;
    case T_Result:
      {
        const splan: Result = plan as any as Result;
        // Result may or may not have a subplan; if not, it's more
        // like a scan node than an upper node.
        if (splan.lefttree !== null) {
          set_upper_references(root, plan, rtoffset);
        } else {
          const first_child_relid = [0];
          // The tlist of a childless Result could contain
          // unresolved ROWID_VAR Vars, in case it's representing a
          // target relation which is completely empty because of
          // constraint exclusion.  Replace any such Vars by null
          // constants, as though they'd been resolved for a leaf
          // scan node that doesn't support them.  We could have
          // fix_scan_expr do this, but since the case is only
          // expected to occur here, it seems safer to special-case
          // it here and keep the assertions that ROWID_VARs
          // shouldn't be seen by fix_scan_expr.
          //
          // We also must handle the case where set operations have
          // been proven empty, resulting in a dummy Result node.
          // Because prepunion.c uses varno 0 for setop targetlists,
          // that's what we'll find here.  Replace such Vars with
          // Vars pointing at the Result's lowest-numbered replaced
          // rel, which will be its leftmost set-op child.  While we
          // can assume that ROWID_VARs are at top level, varno 0
          // Vars might be buried in coercion expressions, so that
          // needs a recursive traversal.  Without this, EXPLAIN
          // will have trouble displaying targetlists of dummy set
          // operations.
          //
          // Note that some Results have empty relids, leading to
          // first_child_relid being negative.  We assume such
          // Results can't contain any varno 0 Vars.
          first_child_relid[0] = bms_next_member(splan.relids, -1);
          for (let l__state = { l: splan.targetlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
            const tle: TargetEntry = l.ptr_value;
            const var_: Var = tle.expr as any as Var;
            if (var_ !== null && (var_ as any as Node).type === T_Var && var_.varno === ROWID_VAR) {
              tle.expr = makeNullConst(var_.vartype, var_.vartypmod, var_.varcollid);
            } else if (first_child_relid[0] > 0) {
              tle.expr = fix_dummy_setop_vars_mutator(tle.expr as any as Node, first_child_relid) as any as Expr;
            }
          }
          splan.targetlist = fix_scan_expr(root, splan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
          splan.qual = fix_scan_expr(root, splan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
        }
        // resconstantqual can't contain any subplan variable refs
        splan.resconstantqual = fix_scan_expr(root, splan.resconstantqual, rtoffset, 1);
        // adjust the relids set
        splan.relids = offset_relid_set(splan.relids, rtoffset);
      }
      break;
    case T_ProjectSet:
      set_upper_references(root, plan, rtoffset);
      break;
    case T_ModifyTable:
      {
        const splan: ModifyTable = plan as any as ModifyTable;
        const subplan: Plan = splan.lefttree;
        splan.withCheckOptionLists = fix_scan_expr(root, splan.withCheckOptionLists as any as Node, rtoffset, 1) as any as List;
        if (splan.returningLists) {
          let newRL: List = null;
          let lcrl: ListCell = null;
          let lcrr: ListCell = null;
          // Pass each per-resultrel returningList through
          // set_returning_clause_references().
          for (let lcrl__state = { l1: splan.returningLists, l2: splan.resultRelations, i: 0 } as ForBothState; (lcrl = lcrl__state.l1 !== null && lcrl__state.i < lcrl__state.l1.length ? ListCell.at(lcrl__state.l1.elements, lcrl__state.i) : null, lcrr = lcrl__state.l2 !== null && lcrl__state.i < lcrl__state.l2.length ? ListCell.at(lcrl__state.l2.elements, lcrl__state.i) : null, lcrl !== null && lcrr !== null); lcrl__state.i++) {
            let rlist: List = lcrl.ptr_value;
            const resultrel: Index = lcrr.int_value >>> 0;
            rlist = set_returning_clause_references(root, rlist, subplan, resultrel, rtoffset);
            newRL = lappend(newRL, rlist);
          }
          splan.returningLists = newRL;
          // Set up the visible plan targetlist as being the same as
          // the first RETURNING list.  This is mostly for the use
          // of EXPLAIN; the executor won't execute that targetlist,
          // although it does use it to prepare the node's result
          // tuple slot.  We postpone this step until here so that
          // we don't have to do set_returning_clause_references()
          // twice on identical targetlists.
          splan.targetlist = copyObjectImpl(list_nth_cell(newRL, 0).ptr_value);
        }
        // We treat ModifyTable with ON CONFLICT as a form of 'pseudo
        // join', where the inner side is the EXCLUDED tuple.
        // Therefore use fix_join_expr to setup the relevant variables
        // to INNER_VAR. We explicitly don't create any OUTER_VARs as
        // those are already used by RETURNING and it seems better to
        // be non-conflicting.
        if (splan.onConflictAction === ONCONFLICT_UPDATE || splan.onConflictAction === ONCONFLICT_SELECT) {
          let itlist: indexed_tlist = null;
          itlist = build_tlist_index(splan.exclRelTlist);
          splan.onConflictSet = fix_join_expr(root, splan.onConflictSet, null, itlist, list_nth_cell(splan.resultRelations, 0).int_value >>> 0, rtoffset, NRM_EQUAL, plan.plan_rows * 2);
          splan.onConflictWhere = fix_join_expr(root, splan.onConflictWhere as any as List, null, itlist, list_nth_cell(splan.resultRelations, 0).int_value >>> 0, rtoffset, NRM_EQUAL, plan.plan_rows * 2) as any as Node;
          pfree(itlist);
          splan.exclRelTlist = fix_scan_expr(root, splan.exclRelTlist as any as Node, rtoffset, 1) as any as List;
        }
        // The MERGE statement produces the target rows by performing
        // a right join between the target relation and the source
        // relation (which could be a plain relation or a subquery).
        // The INSERT and UPDATE actions of the MERGE statement
        // require access to the columns from the source relation. We
        // arrange things so that the source relation attributes are
        // available as INNER_VAR and the target relation attributes
        // are available from the scan tuple.
        if (splan.mergeActionLists !== null) {
          let newMJC: List = null;
          let lca: ListCell = null;
          let lcj: ListCell = null;
          let lcr: ListCell = null;
          // Fix the targetList of individual action nodes so that
          // the so-called "source relation" Vars are referenced as
          // INNER_VAR.  Note that for this to work correctly during
          // execution, the ecxt_innertuple must be set to the tuple
          // obtained by executing the subplan, which is what
          // constitutes the "source relation".
          //
          // We leave the Vars from the result relation (i.e. the
          // target relation) unchanged i.e. those Vars would be
          // picked from the scan slot. So during execution, we must
          // ensure that ecxt_scantuple is setup correctly to refer
          // to the tuple from the target relation.
          let itlist: indexed_tlist = null;
          itlist = build_tlist_index(subplan.targetlist);
          for (let lca__state = { l1: splan.mergeActionLists, l2: splan.mergeJoinConditions, l3: splan.resultRelations, i: 0 } as ForThreeState; (lca = lca__state.l1 !== null && lca__state.i < lca__state.l1.length ? ListCell.at(lca__state.l1.elements, lca__state.i) : null, lcj = lca__state.l2 !== null && lca__state.i < lca__state.l2.length ? ListCell.at(lca__state.l2.elements, lca__state.i) : null, lcr = lca__state.l3 !== null && lca__state.i < lca__state.l3.length ? ListCell.at(lca__state.l3.elements, lca__state.i) : null, lca !== null && lcj !== null && lcr !== null); lca__state.i++) {
            const mergeActionList: List = lca.ptr_value;
            let mergeJoinCondition: Node = lcj.ptr_value;
            const resultrel: Index = lcr.int_value >>> 0;
            for (let l__state = { l: mergeActionList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
              const action: MergeAction = l.ptr_value;
              // Fix targetList of each action.
              action.targetList = fix_join_expr(root, action.targetList, null, itlist, resultrel, rtoffset, NRM_EQUAL, plan.plan_rows);
              // Fix quals too.
              action.qual = fix_join_expr(root, action.qual as any as List, null, itlist, resultrel, rtoffset, NRM_EQUAL, plan.plan_rows * 2) as any as Node;
            }
            // Fix join condition too.
            mergeJoinCondition = fix_join_expr(root, mergeJoinCondition as any as List, null, itlist, resultrel, rtoffset, NRM_EQUAL, plan.plan_rows * 2) as any as Node;
            newMJC = lappend(newMJC, mergeJoinCondition);
          }
          splan.mergeJoinConditions = newMJC;
        }
        splan.nominalRelation = (splan.nominalRelation + (rtoffset >>> 0)) >>> 0;
        if (splan.rootRelation) {
          splan.rootRelation = (splan.rootRelation + (rtoffset >>> 0)) >>> 0;
        }
        splan.exclRelRTI = (splan.exclRelRTI + (rtoffset >>> 0)) >>> 0;
        for (let l__state = { l: splan.resultRelations, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          l.int_value += rtoffset;
        }
        for (let l__state = { l: splan.rowMarks, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const rc: PlanRowMark = l.ptr_value;
          rc.rti = (rc.rti + (rtoffset >>> 0)) >>> 0;
          rc.prti = (rc.prti + (rtoffset >>> 0)) >>> 0;
        }
        // Append this ModifyTable node's final result relation RT
        // index(es) to the global list for the plan.
        root.glob.resultRelations = list_concat(root.glob.resultRelations, splan.resultRelations);
        if (splan.rootRelation) {
          root.glob.resultRelations = lappend_int(root.glob.resultRelations, splan.rootRelation | 0);
        }
      }
      break;
    case T_Append:
      // Needs special treatment, see comments below
      return set_append_references(root, plan as any as Append, rtoffset);
    case T_MergeAppend:
      // Needs special treatment, see comments below
      return set_mergeappend_references(root, plan as any as MergeAppend, rtoffset);
    case T_RecursiveUnion:
      // This doesn't evaluate targetlist or check quals either
      set_dummy_tlist_references(plan, rtoffset);
      break;
    case T_BitmapAnd:
      {
        const splan: BitmapAnd = plan as any as BitmapAnd;
        // BitmapAnd works like Append, but has no tlist
        for (let l__state = { l: splan.bitmapplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          l.ptr_value = set_plan_refs(root, l.ptr_value, rtoffset);
        }
      }
      break;
    case T_BitmapOr:
      {
        const splan: BitmapOr = plan as any as BitmapOr;
        // BitmapOr works like Append, but has no tlist
        for (let l__state = { l: splan.bitmapplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          l.ptr_value = set_plan_refs(root, l.ptr_value, rtoffset);
        }
      }
      break;
    default:
      throw elog(21, $c, 1356, 'set_plan_refs')("unrecognized node type: %d", (plan as any as Node).type | 0);
      break;
  }
  // Now recurse into child plans, if any
  //
  // NOTE: it is essential that we recurse into child plans AFTER we set
  // subplan references in this plan's tlist and quals.  If we did the
  // reference-adjustments bottom-up, then we would fail to match this
  // plan's var nodes against the already-modified nodes of the children.
  plan.lefttree = set_plan_refs(root, plan.lefttree, rtoffset);
  plan.righttree = set_plan_refs(root, plan.righttree, rtoffset);
  return plan;
}

/**
 * set_indexonlyscan_references
 *   Do set_plan_references processing on an IndexOnlyScan
 *
 * This is unlike the handling of a plain IndexScan because we have to
 * convert Vars referencing the heap into Vars referencing the index.
 * We can use the fix_upper_expr machinery for that, by working from a
 * targetlist describing the index columns.
 */
export function set_indexonlyscan_references(root: PlannerInfo, plan: IndexOnlyScan, rtoffset: number): Plan {
  let index_itlist: indexed_tlist = null;
  let stripped_indextlist: List = null;
  let lc: ListCell = null;
  // Vars in the plan node's targetlist, qual, and recheckqual must only
  // reference columns that the index AM can actually return.  To ensure
  // this, remove non-returnable columns (which are marked as resjunk) from
  // the indexed tlist.  We can just drop them because the indexed_tlist
  // machinery pays attention to TLE resnos, not physical list position.
  stripped_indextlist = null;
  for (let lc__state = { l: plan.indextlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const indextle: TargetEntry = lc.ptr_value;
    if (!indextle.resjunk) {
      stripped_indextlist = lappend(stripped_indextlist, indextle);
    }
  }
  index_itlist = build_tlist_index(stripped_indextlist);
  plan.scanrelid = (plan.scanrelid + (rtoffset >>> 0)) >>> 0;
  plan.targetlist = fix_upper_expr(root, plan.targetlist as any as Node, index_itlist, INDEX_VAR, rtoffset, NRM_EQUAL, plan.plan_rows) as any as List;
  plan.qual = fix_upper_expr(root, plan.qual as any as Node, index_itlist, INDEX_VAR, rtoffset, NRM_EQUAL, plan.plan_rows * 2) as any as List;
  plan.recheckqual = fix_upper_expr(root, plan.recheckqual as any as Node, index_itlist, INDEX_VAR, rtoffset, NRM_EQUAL, plan.plan_rows * 2) as any as List;
  // indexqual is already transformed to reference index columns
  plan.indexqual = fix_scan_expr(root, plan.indexqual as any as Node, rtoffset, 1) as any as List;
  // indexorderby is already transformed to reference index columns
  plan.indexorderby = fix_scan_expr(root, plan.indexorderby as any as Node, rtoffset, 1) as any as List;
  // indextlist must NOT be transformed to reference index columns
  plan.indextlist = fix_scan_expr(root, plan.indextlist as any as Node, rtoffset, plan.plan_rows) as any as List;
  pfree(index_itlist);
  return plan;
}

/**
 * set_subqueryscan_references
 *   Do set_plan_references processing on a SubqueryScan
 *
 * We try to strip out the SubqueryScan entirely; if we can't, we have
 * to do the normal processing on it.
 */
export function set_subqueryscan_references(root: PlannerInfo, plan: SubqueryScan, rtoffset: number): Plan {
  let rel: RelOptInfo = null;
  let result: Plan = null;
  // Need to look up the subquery's RelOptInfo, since we need its subroot
  rel = find_base_rel(root, plan.scanrelid | 0);
  // Recursively process the subplan
  plan.subplan = set_plan_references(rel.subroot, plan.subplan);
  if (trivial_subqueryscan(plan)) {
    let scanrelid: Index = 0;
    // We can omit the SubqueryScan node and just pull up the subplan.
    result = clean_up_removed_plan_level(plan, plan.subplan);
    // Remember that we removed a SubqueryScan
    scanrelid = (plan.scanrelid + (rtoffset >>> 0)) >>> 0;
    record_elided_node(root.glob, plan.subplan.plan_node_id, T_SubqueryScan, bms_make_singleton(scanrelid | 0), null);
  } else {
    // Keep the SubqueryScan node.  We have to do the processing that
    // set_plan_references would otherwise have done on it.  Notice we do
    // not do set_upper_references() here, because a SubqueryScan will
    // always have been created with correct references to its subplan's
    // outputs to begin with.
    plan.scanrelid = (plan.scanrelid + (rtoffset >>> 0)) >>> 0;
    plan.targetlist = fix_scan_expr(root, plan.targetlist as any as Node, rtoffset, plan.plan_rows) as any as List;
    plan.qual = fix_scan_expr(root, plan.qual as any as Node, rtoffset, plan.plan_rows * 2) as any as List;
    result = plan;
  }
  return result;
}

/**
 * trivial_subqueryscan
 *   Detect whether a SubqueryScan can be deleted from the plan tree.
 *
 * We can delete it if it has no qual to check and the targetlist just
 * regurgitates the output of the child plan.
 *
 * This can be called from mark_async_capable_plan(), a helper function for
 * create_append_plan(), before set_subqueryscan_references(), to determine
 * triviality of a SubqueryScan that is a child of an Append node.  So we
 * cache the result in the SubqueryScan node to avoid repeated computation.
 *
 * Note: when called from mark_async_capable_plan(), we determine the result
 * before running finalize_plan() on the SubqueryScan node (if needed) and
 * set_plan_references() on the subplan tree, but this would be safe, because
 * 1) finalize_plan() doesn't modify the tlist or quals for the SubqueryScan
 *   node (or that for any plan node in the subplan tree), and
 * 2) set_plan_references() modifies the tlist for every plan node in the
 *   subplan tree, but keeps const/resjunk columns as const/resjunk ones and
 *   preserves the length and order of the tlist, and
 * 3) set_plan_references() might delete the topmost plan node like an Append
 *   or MergeAppend from the subplan tree and pull up the child plan node,
 *   but in that case, the tlist for the child plan node exactly matches the
 *   parent.
 */
export function trivial_subqueryscan(plan: SubqueryScan): boolean {
  let attrno: number = 0;
  let lp: ListCell = null;
  let lc: ListCell = null;
  // We might have detected this already; in which case reuse the result
  if (plan.scanstatus === SUBQUERY_SCAN_TRIVIAL) {
    return true;
  }
  if (plan.scanstatus === SUBQUERY_SCAN_NONTRIVIAL) {
    return false;
  }
  // Initially, mark the SubqueryScan as non-deletable from the plan tree
  plan.scanstatus = SUBQUERY_SCAN_NONTRIVIAL;
  if (plan.qual !== null) {
    return false;
  }
  if (list_length(plan.targetlist) !== list_length(plan.subplan.targetlist)) {
    return false; // tlists not same length
  }
  attrno = 1;
  for (let lp__state = { l1: plan.targetlist, l2: plan.subplan.targetlist, i: 0 } as ForBothState; (lp = lp__state.l1 !== null && lp__state.i < lp__state.l1.length ? ListCell.at(lp__state.l1.elements, lp__state.i) : null, lc = lp__state.l2 !== null && lp__state.i < lp__state.l2.length ? ListCell.at(lp__state.l2.elements, lp__state.i) : null, lp !== null && lc !== null); lp__state.i++) {
    const ptle: TargetEntry = lp.ptr_value;
    const ctle: TargetEntry = lc.ptr_value;
    if (ptle.resjunk !== ctle.resjunk) {
      return false; // tlist doesn't match junk status
    }
    // We accept either a Var referencing the corresponding element of the
    // subplan tlist, or a Const equaling the subplan element. See
    // generate_setop_tlist() for motivation.
    if (ptle.expr !== null && (ptle.expr as any as Node).type === T_Var) {
      const var_: Var = ptle.expr as any as Var;
      if (var_.varattno !== attrno) {
        return false; // out of order
      }
    } else if (ptle.expr !== null && (ptle.expr as any as Node).type === T_Const) {
      if (!equal(ptle.expr, ctle.expr)) {
        return false;
      }
    } else {
      return false;
    }
    attrno++;
  }
  // Re-mark the SubqueryScan as deletable from the plan tree
  plan.scanstatus = SUBQUERY_SCAN_TRIVIAL;
  return true;
}

/**
 * clean_up_removed_plan_level
 *   Do necessary cleanup when we strip out a SubqueryScan, Append, etc
 *
 * We are dropping the "parent" plan in favor of returning just its "child".
 * A few small tweaks are needed.
 */
export function clean_up_removed_plan_level(parent: Plan, child: Plan): Plan {
  // We have to be sure we don't lose any initplans, so move any that were
  // attached to the parent plan to the child.  If any are parallel-unsafe,
  // the child is no longer parallel-safe.  As a cosmetic matter, also add
  // the initplans' run costs to the child's costs.
  if (parent.initPlan) {
    const initplan_cost = [0];
    const unsafe_initplans = [false];
    SS_compute_initplan_cost(parent.initPlan, initplan_cost, unsafe_initplans);
    child.startup_cost += initplan_cost[0];
    child.total_cost += initplan_cost[0];
    if (unsafe_initplans[0]) {
      child.parallel_safe = false;
    }
    // Attach plans this way so that parent's initplans are processed
    // before any pre-existing initplans of the child.  Probably doesn't
    // matter, but let's preserve the ordering just in case.
    child.initPlan = list_concat(parent.initPlan, child.initPlan);
    // The child must also take over the Params that the initplans depend
    // on, else a change in them would not cause the initplans to be
    // re-evaluated at rescan.
    child.extParam = bms_add_members(child.extParam, parent.extParam);
    child.allParam = bms_add_members(child.allParam, parent.allParam);
  }
  // We also have to transfer the parent's column labeling info into the
  // child, else columns sent to client will be improperly labeled if this
  // is the topmost plan level.  resjunk and so on may be important too.
  apply_tlist_labeling(child.targetlist, parent.targetlist);
  return child;
}

/**
 * set_foreignscan_references
 *    Do set_plan_references processing on a ForeignScan
 */
export function set_foreignscan_references(root: PlannerInfo, fscan: ForeignScan, rtoffset: number): void {
  // Adjust scanrelid if it's valid
  if (fscan.scanrelid > 0) {
    fscan.scanrelid = (fscan.scanrelid + (rtoffset >>> 0)) >>> 0;
  }
  if (fscan.fdw_scan_tlist !== null || fscan.scanrelid === 0) {
    // Adjust tlist, qual, fdw_exprs, fdw_recheck_quals to reference
    // foreign scan tuple
    const itlist: indexed_tlist = build_tlist_index(fscan.fdw_scan_tlist);
    fscan.targetlist = fix_upper_expr(root, fscan.targetlist as any as Node, itlist, INDEX_VAR, rtoffset, NRM_EQUAL, fscan.plan_rows) as any as List;
    fscan.qual = fix_upper_expr(root, fscan.qual as any as Node, itlist, INDEX_VAR, rtoffset, NRM_EQUAL, fscan.plan_rows * 2) as any as List;
    fscan.fdw_exprs = fix_upper_expr(root, fscan.fdw_exprs as any as Node, itlist, INDEX_VAR, rtoffset, NRM_EQUAL, fscan.plan_rows * 2) as any as List;
    fscan.fdw_recheck_quals = fix_upper_expr(root, fscan.fdw_recheck_quals as any as Node, itlist, INDEX_VAR, rtoffset, NRM_EQUAL, fscan.plan_rows * 2) as any as List;
    pfree(itlist);
    // fdw_scan_tlist itself just needs fix_scan_list() adjustments
    fscan.fdw_scan_tlist = fix_scan_expr(root, fscan.fdw_scan_tlist as any as Node, rtoffset, fscan.plan_rows) as any as List;
  } else {
    // Adjust tlist, qual, fdw_exprs, fdw_recheck_quals in the standard
    // way
    fscan.targetlist = fix_scan_expr(root, fscan.targetlist as any as Node, rtoffset, fscan.plan_rows) as any as List;
    fscan.qual = fix_scan_expr(root, fscan.qual as any as Node, rtoffset, fscan.plan_rows * 2) as any as List;
    fscan.fdw_exprs = fix_scan_expr(root, fscan.fdw_exprs as any as Node, rtoffset, fscan.plan_rows * 2) as any as List;
    fscan.fdw_recheck_quals = fix_scan_expr(root, fscan.fdw_recheck_quals as any as Node, rtoffset, fscan.plan_rows * 2) as any as List;
  }
  fscan.fs_relids = offset_relid_set(fscan.fs_relids, rtoffset);
  fscan.fs_base_relids = offset_relid_set(fscan.fs_base_relids, rtoffset);
  // Adjust resultRelation if it's valid
  if (fscan.resultRelation > 0) {
    fscan.resultRelation = (fscan.resultRelation + (rtoffset >>> 0)) >>> 0;
  }
}

/**
 * set_customscan_references
 *    Do set_plan_references processing on a CustomScan
 */
export function set_customscan_references(root: PlannerInfo, cscan: CustomScan, rtoffset: number): void {
  let lc: ListCell = null;
  // Adjust scanrelid if it's valid
  if (cscan.scanrelid > 0) {
    cscan.scanrelid = (cscan.scanrelid + (rtoffset >>> 0)) >>> 0;
  }
  if (cscan.custom_scan_tlist !== null || cscan.scanrelid === 0) {
    // Adjust tlist, qual, custom_exprs to reference custom scan tuple
    const itlist: indexed_tlist = build_tlist_index(cscan.custom_scan_tlist);
    cscan.targetlist = fix_upper_expr(root, cscan.targetlist as any as Node, itlist, INDEX_VAR, rtoffset, NRM_EQUAL, cscan.plan_rows) as any as List;
    cscan.qual = fix_upper_expr(root, cscan.qual as any as Node, itlist, INDEX_VAR, rtoffset, NRM_EQUAL, cscan.plan_rows * 2) as any as List;
    cscan.custom_exprs = fix_upper_expr(root, cscan.custom_exprs as any as Node, itlist, INDEX_VAR, rtoffset, NRM_EQUAL, cscan.plan_rows * 2) as any as List;
    pfree(itlist);
    // custom_scan_tlist itself just needs fix_scan_list() adjustments
    cscan.custom_scan_tlist = fix_scan_expr(root, cscan.custom_scan_tlist as any as Node, rtoffset, cscan.plan_rows) as any as List;
  } else {
    // Adjust tlist, qual, custom_exprs in the standard way
    cscan.targetlist = fix_scan_expr(root, cscan.targetlist as any as Node, rtoffset, cscan.plan_rows) as any as List;
    cscan.qual = fix_scan_expr(root, cscan.qual as any as Node, rtoffset, cscan.plan_rows * 2) as any as List;
    cscan.custom_exprs = fix_scan_expr(root, cscan.custom_exprs as any as Node, rtoffset, cscan.plan_rows * 2) as any as List;
  }
  // Adjust child plan-nodes recursively, if needed
  for (let lc__state = { l: cscan.custom_plans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    lc.ptr_value = set_plan_refs(root, lc.ptr_value, rtoffset);
  }
  cscan.custom_relids = offset_relid_set(cscan.custom_relids, rtoffset);
}

/**
 * register_partpruneinfo
 *   Subroutine for set_append_references and set_mergeappend_references
 *
 * Add the PartitionPruneInfo from root->partPruneInfos at the given index
 * into PlannerGlobal->partPruneInfos and return its index there.
 *
 * Also update the RT indexes present in PartitionedRelPruneInfos to add the
 * offset.
 *
 * Finally, if there are initial pruning steps, add the RT indexes of the
 * leaf partitions to the set of relations that are prunable at execution
 * startup time.
 */
export function register_partpruneinfo(root: PlannerInfo, part_prune_index: number, rtoffset: number): number {
  const glob: PlannerGlobal = root.glob;
  let pinfo: PartitionPruneInfo = null;
  let l: ListCell = null;
  pinfo = list_nth(root.partPruneInfos, part_prune_index);
  pinfo.relids = offset_relid_set(pinfo.relids, rtoffset);
  for (let l__state = { l: pinfo.prune_infos, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const prune_infos: List = l.ptr_value;
    let l2: ListCell = null;
    for (let l2__state = { l: prune_infos, i: 0 } as ForEachState; l2__state.l !== null && l2__state.i < l2__state.l.length ? (l2 = ListCell.at(l2__state.l.elements, l2__state.i), 1) : (l2 = null, 0); l2__state.i++) {
      const prelinfo: PartitionedRelPruneInfo = l2.ptr_value;
      let i: number = 0;
      prelinfo.rtindex = (prelinfo.rtindex + (rtoffset >>> 0)) >>> 0;
      prelinfo.initial_pruning_steps = fix_scan_expr(root, prelinfo.initial_pruning_steps as any as Node, rtoffset, 1) as any as List;
      prelinfo.exec_pruning_steps = fix_scan_expr(root, prelinfo.exec_pruning_steps as any as Node, rtoffset, 1) as any as List;
      for (i = 0; i < prelinfo.nparts; i++) {
        // Non-leaf partitions and partitions that do not have a
        // subplan are not included in this map as mentioned in
        // make_partitionedrel_pruneinfo().
        if (prelinfo.leafpart_rti_map[i]) {
          prelinfo.leafpart_rti_map[i] += rtoffset;
          if (prelinfo.initial_pruning_steps) {
            glob.prunableRelids = bms_add_member(glob.prunableRelids, prelinfo.leafpart_rti_map[i]);
          }
        }
      }
    }
  }
  glob.partPruneInfos = lappend(glob.partPruneInfos, pinfo);
  return list_length(glob.partPruneInfos) - 1;
}

/**
 * set_append_references
 *   Do set_plan_references processing on an Append
 *
 * We try to strip out the Append entirely; if we can't, we have
 * to do the normal processing on it.
 */
export function set_append_references(root: PlannerInfo, aplan: Append, rtoffset: number): Plan {
  let l: ListCell = null;
  // Append, like Sort et al, doesn't actually evaluate its targetlist or
  // check quals.  If it's got exactly one child plan, then it's not doing
  // anything useful at all, and we can strip it out.
  // First, we gotta recurse on the children
  for (let l__state = { l: aplan.appendplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    l.ptr_value = set_plan_refs(root, l.ptr_value, rtoffset);
  }
  // See if it's safe to get rid of the Append entirely.  For this to be
  // safe, there must be only one child plan and that child plan's parallel
  // awareness must match the Append's.  The reason for the latter is that
  // if the Append is parallel aware and the child is not, then the calling
  // plan may execute the non-parallel aware child multiple times.  (If you
  // change these rules, update create_append_path to match.)
  if (list_length(aplan.appendplans) === 1) {
    const p: Plan = list_nth_cell(aplan.appendplans, 0).ptr_value;
    if (p.parallel_aware === aplan.parallel_aware) {
      let result: Plan = null;
      result = clean_up_removed_plan_level(aplan, p);
      // Remember that we removed an Append
      record_elided_node(root.glob, p.plan_node_id, T_Append, offset_relid_set(aplan.apprelids, rtoffset), offset_relid_set_list(aplan.child_append_relid_sets, rtoffset));
      return result;
    }
  }
  // Otherwise, clean up the Append as needed.  It's okay to do this after
  // recursing to the children, because set_dummy_tlist_references doesn't
  // look at those.
  set_dummy_tlist_references(aplan, rtoffset);
  aplan.apprelids = offset_relid_set(aplan.apprelids, rtoffset);
  aplan.child_append_relid_sets = offset_relid_set_list(aplan.child_append_relid_sets, rtoffset);
  // Add PartitionPruneInfo, if any, to PlannerGlobal and update the index.
  // Also update the RT indexes present in it to add the offset.
  if (aplan.part_prune_index >= 0) {
    aplan.part_prune_index = register_partpruneinfo(root, aplan.part_prune_index, rtoffset);
  }
  // We don't need to recurse to lefttree or righttree ...
  return aplan;
}

/**
 * set_mergeappend_references
 *   Do set_plan_references processing on a MergeAppend
 *
 * We try to strip out the MergeAppend entirely; if we can't, we have
 * to do the normal processing on it.
 */
export function set_mergeappend_references(root: PlannerInfo, mplan: MergeAppend, rtoffset: number): Plan {
  let l: ListCell = null;
  // MergeAppend, like Sort et al, doesn't actually evaluate its targetlist
  // or check quals.  If it's got exactly one child plan, then it's not
  // doing anything useful at all, and we can strip it out.
  // First, we gotta recurse on the children
  for (let l__state = { l: mplan.mergeplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    l.ptr_value = set_plan_refs(root, l.ptr_value, rtoffset);
  }
  // See if it's safe to get rid of the MergeAppend entirely.  For this to
  // be safe, there must be only one child plan and that child plan's
  // parallel awareness must match the MergeAppend's.  The reason for the
  // latter is that if the MergeAppend is parallel aware and the child is
  // not, then the calling plan may execute the non-parallel aware child
  // multiple times.  (If you change these rules, update
  // create_merge_append_path to match.)
  if (list_length(mplan.mergeplans) === 1) {
    const p: Plan = list_nth_cell(mplan.mergeplans, 0).ptr_value;
    if (p.parallel_aware === mplan.parallel_aware) {
      let result: Plan = null;
      result = clean_up_removed_plan_level(mplan, p);
      // Remember that we removed a MergeAppend
      record_elided_node(root.glob, p.plan_node_id, T_MergeAppend, offset_relid_set(mplan.apprelids, rtoffset), offset_relid_set_list(mplan.child_append_relid_sets, rtoffset));
      return result;
    }
  }
  // Otherwise, clean up the MergeAppend as needed.  It's okay to do this
  // after recursing to the children, because set_dummy_tlist_references
  // doesn't look at those.
  set_dummy_tlist_references(mplan, rtoffset);
  mplan.apprelids = offset_relid_set(mplan.apprelids, rtoffset);
  mplan.child_append_relid_sets = offset_relid_set_list(mplan.child_append_relid_sets, rtoffset);
  // Add PartitionPruneInfo, if any, to PlannerGlobal and update the index.
  // Also update the RT indexes present in it to add the offset.
  if (mplan.part_prune_index >= 0) {
    mplan.part_prune_index = register_partpruneinfo(root, mplan.part_prune_index, rtoffset);
  }
  // We don't need to recurse to lefttree or righttree ...
  return mplan;
}

/**
 * set_hash_references
 *    Do set_plan_references processing on a Hash node
 */
export function set_hash_references(root: PlannerInfo, plan: Plan, rtoffset: number): void {
  const hplan: Hash = plan as any as Hash;
  const outer_plan: Plan = plan.lefttree;
  let outer_itlist: indexed_tlist = null;
  // Hash's hashkeys are used when feeding tuples into the hashtable,
  // therefore have them reference Hash's outer plan (which itself is the
  // inner plan of the HashJoin).
  outer_itlist = build_tlist_index(outer_plan.targetlist);
  hplan.hashkeys = fix_upper_expr(root, hplan.hashkeys as any as Node, outer_itlist, OUTER_VAR, rtoffset, NRM_EQUAL, plan.plan_rows * 2) as any as List;
  // Hash doesn't project
  set_dummy_tlist_references(plan, rtoffset);
  // Hash nodes don't have their own quals
}

/**
 * offset_relid_set
 *   Apply rtoffset to the members of a Relids set.
 */
export function offset_relid_set(relids: Bitmapset, rtoffset: number): Bitmapset {
  let result: Bitmapset = null;
  let rtindex: number = 0;
  // If there's no offset to apply, we needn't recompute the value
  if (rtoffset === 0) {
    return relids;
  }
  rtindex = -1;
  while ((rtindex = bms_next_member(relids, rtindex)) >= 0) {
    result = bms_add_member(result, rtindex + rtoffset);
  }
  return result;
}

/**
 * offset_relid_set_list
 *   Apply rtoffset to the members of each Relid set in a List.
 */
export function offset_relid_set_list(relid_sets: List, rtoffset: number): List {
  let result: List = null;
  if (rtoffset === 0) {
    return relid_sets;
  }
  {
    let relids: Bitmapset = null;
    let relids__outerloop: Bitmapset = intPtr(1);
    for (; relids__outerloop; relids__outerloop = null) {
      for (let relids__state = { l: relid_sets, i: 0 } as ForEachState; relids__state.l !== null && relids__state.i < relids__state.l.length && (relids = ListCell.at(relids__state.l.elements, relids__state.i).ptr_value, true); relids__state.i++) {
        result = lappend(result, offset_relid_set(relids, rtoffset));
      }
    }
  }
  return result;
}

/**
 * copyVar
 *   Copy a Var node.
 *
 * fix_scan_expr and friends do this enough times that it's worth having
 * a bespoke routine instead of using the generic copyObject() function.
 */
export function copyVar(var_: Var): Var {
  const newvar: Var = new Var();
  newvar.$set(var_);
  return newvar;
}

/**
 * fix_expr_common
 *   Do generic set_plan_references processing on an expression node
 *
 * This is code that is common to all variants of expression-fixing.
 * We must look up operator opcode info for OpExpr and related nodes,
 * add OIDs from regclass Const nodes into root->glob->relationOids, and
 * add PlanInvalItems for user-defined functions into root->glob->invalItems.
 * We also fill in column index lists for GROUPING() expressions.
 *
 * We assume it's okay to update opcode info in-place.  So this could possibly
 * scribble on the planner's input data structures, but it's OK.
 */
export function fix_expr_common(root: PlannerInfo, node: Node): void {
  // We assume callers won't call us on a NULL pointer
  if (node.type === T_Aggref) {
    record_plan_function_dependency(root, (node as any as Aggref).aggfnoid);
  } else if (node.type === T_WindowFunc) {
    record_plan_function_dependency(root, (node as any as WindowFunc).winfnoid);
  } else if (node.type === T_FuncExpr) {
    record_plan_function_dependency(root, (node as any as FuncExpr).funcid);
  } else if (node.type === T_OpExpr) {
    set_opfuncid(node as any as OpExpr);
    record_plan_function_dependency(root, (node as any as OpExpr).opfuncid);
  } else if (node.type === T_DistinctExpr) {
    set_opfuncid(node as any as OpExpr); // rely on struct equivalence
    record_plan_function_dependency(root, (node as any as OpExpr).opfuncid);
  } else if (node.type === T_NullIfExpr) {
    set_opfuncid(node as any as OpExpr); // rely on struct equivalence
    record_plan_function_dependency(root, (node as any as OpExpr).opfuncid);
  } else if (node.type === T_ScalarArrayOpExpr) {
    const saop: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
    set_sa_opfuncid(saop);
    record_plan_function_dependency(root, saop.opfuncid);
    if (saop.hashfuncid !== 0) {
      record_plan_function_dependency(root, saop.hashfuncid);
    }
    if (saop.negfuncid !== 0) {
      record_plan_function_dependency(root, saop.negfuncid);
    }
  } else if (node.type === T_Const) {
    const con: Const = node as any as Const;
    // Check for regclass reference
    if ((con.consttype === 2205 || con.consttype === 26) && !con.constisnull) {
      root.glob.relationOids = lappend_oid(root.glob.relationOids, DatumGetObjectId(con.constvalue));
    }
  } else if (node.type === T_GroupingFunc) {
    const g: GroupingFunc = node as any as GroupingFunc;
    const grouping_map: Arr<AttrNumber> = root.grouping_map;
    // If there are no grouping sets, we don't need this.
    if (grouping_map) {
      let lc: ListCell = null;
      let cols: List = null;
      for (let lc__state = { l: g.refs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        cols = lappend_int(cols, grouping_map[lc.int_value]);
      }
      if (g.cols === null) {
        g.cols = cols;
      }
    }
  }
}

/**
 * fix_param_node
 *   Do set_plan_references processing on a Param
 *
 * If it's a PARAM_MULTIEXPR, replace it with the appropriate Param from
 * root->multiexpr_params; otherwise no change is needed.
 * Just for paranoia's sake, we make a copy of the node in either case.
 */
export function fix_param_node(root: PlannerInfo, p: Param): Node {
  if (p.paramkind === PARAM_MULTIEXPR) {
    const subqueryid: number = p.paramid >> 16;
    const colno: number = p.paramid & 0xffff;
    let params: List = null;
    if (subqueryid <= 0 || subqueryid > list_length(root.multiexpr_params)) {
      throw elog(21, $c, 2249, 'fix_param_node')("unexpected PARAM_MULTIEXPR ID: %d", p.paramid);
    }
    params = list_nth(root.multiexpr_params, subqueryid - 1);
    if (colno <= 0 || colno > list_length(params)) {
      throw elog(21, $c, 2252, 'fix_param_node')("unexpected PARAM_MULTIEXPR ID: %d", p.paramid);
    }
    return copyObjectImpl(list_nth(params, colno - 1));
  }
  return copyObjectImpl(p);
}

/**
 * fix_alternative_subplan
 *   Do set_plan_references processing on an AlternativeSubPlan
 *
 * Choose one of the alternative implementations and return just that one,
 * discarding the rest of the AlternativeSubPlan structure.
 * Note: caller must still recurse into the result!
 *
 * We don't make any attempt to fix up cost estimates in the parent plan
 * node or higher-level nodes.
 */
export function fix_alternative_subplan(root: PlannerInfo, asplan: AlternativeSubPlan, num_exec: number): Node {
  let bestplan: SubPlan = null;
  let bestcost: Cost = 0;
  let lc: ListCell = null;
  // Compute the estimated cost of each subplan assuming num_exec
  // executions, and keep the cheapest one.  If one subplan has more
  // disabled nodes than another, choose the one with fewer disabled nodes
  // regardless of cost; this parallels compare_path_costs.  In event of
  // exact equality of estimates, we prefer the later plan; this is a bit
  // arbitrary, but in current usage it biases us to break ties against
  // fast-start subplans.
  for (let lc__state = { l: asplan.subplans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const curplan: SubPlan = lc.ptr_value;
    let curcost: Cost = 0;
    curcost = curplan.startup_cost + num_exec * curplan.per_call_cost;
    if (bestplan === null || curplan.disabled_nodes < bestplan.disabled_nodes || curplan.disabled_nodes === bestplan.disabled_nodes && curcost <= bestcost) {
      bestplan = curplan;
      bestcost = curcost;
    }
    // Also mark all subplans that are in AlternativeSubPlans
    root.isAltSubplan[curplan.plan_id - 1] = true;
  }
  // Mark the subplan we selected
  root.isUsedSubplan[bestplan.plan_id - 1] = true;
  return bestplan as any as Node;
}

/**
 * fix_dummy_setop_vars_mutator
 *   Change the varno 0 Vars made by prepunion.c to varno *first_child_relid.
 */
export function fix_dummy_setop_vars_mutator(node: Node, first_child_relid: Arr<number>): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varno === 0) {
      return makeVar(first_child_relid[0], var_.varattno, var_.vartype, var_.vartypmod, var_.varcollid, var_.varlevelsup) as any as Node;
    }
    return node;
  }
  return expression_tree_mutator_impl(node, fix_dummy_setop_vars_mutator as any, typed(first_child_relid, "i32"));
}

/**
 * fix_scan_expr
 *   Do set_plan_references processing on a scan-level expression
 *
 * This consists of incrementing all Vars' varnos by rtoffset,
 * replacing PARAM_MULTIEXPR Params, expanding PlaceHolderVars,
 * replacing Aggref nodes that should be replaced by initplan output Params,
 * choosing the best implementation for AlternativeSubPlans,
 * looking up operator opcode info for OpExpr and related nodes,
 * and adding OIDs from regclass Const nodes into root->glob->relationOids.
 *
 * 'node': the expression to be modified
 * 'rtoffset': how much to increment varnos by
 * 'num_exec': estimated number of executions of expression
 *
 * The expression tree is either copied-and-modified, or modified in-place
 * if that seems safe.
 */
export function fix_scan_expr(root: PlannerInfo, node: Node, rtoffset: number, num_exec: number): Node {
  const context = new fix_scan_expr_context();
  context.root = root;
  context.rtoffset = rtoffset;
  context.num_exec = num_exec;
  if (rtoffset !== 0 || root.multiexpr_params !== null || root.glob.lastPHId !== 0 || root.minmax_aggs !== null || root.hasAlternativeSubPlans) {
    return fix_scan_expr_mutator(node, context);
  } else {
    // If rtoffset == 0, we don't need to change any Vars, and if there
    // are no MULTIEXPR subqueries then we don't need to replace
    // PARAM_MULTIEXPR Params, and if there are no placeholders anywhere
    // we won't need to remove them, and if there are no minmax Aggrefs we
    // won't need to replace them, and if there are no AlternativeSubPlans
    // we won't need to remove them.  Then it's OK to just scribble on the
    // input node tree instead of copying (since the only change, filling
    // in any unset opfuncid fields, is harmless).  This saves just enough
    // cycles to be noticeable on trivial queries.
    fix_scan_expr_walker(node, context);
    return node;
  }
}

export function fix_scan_expr_mutator(node: Node, context: fix_scan_expr_context): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    const var_: Var = copyVar(node as any as Var);
    // We should not see Vars marked INNER_VAR, OUTER_VAR, or ROWID_VAR.
    // But an indexqual expression could contain INDEX_VAR Vars.
    if (!(var_.varno < 0)) {
      var_.varno += context.rtoffset;
    }
    if (var_.varnosyn > 0) {
      var_.varnosyn = (var_.varnosyn + (context.rtoffset >>> 0)) >>> 0;
    }
    return var_ as any as Node;
  }
  if (node.type === T_Param) {
    return fix_param_node(context.root, node as any as Param);
  }
  if (node.type === T_Aggref) {
    const aggref: Aggref = node as any as Aggref;
    let aggparam: Param = null;
    // See if the Aggref should be replaced by a Param
    aggparam = find_minmax_agg_replacement_param(context.root, aggref);
    if (aggparam !== null) {
      // Make a copy of the Param for paranoia's sake
      return copyObjectImpl(aggparam);
    }
    // If no match, just fall through to process it normally
  }
  if (node.type === T_CurrentOfExpr) {
    const cexpr: CurrentOfExpr = copyObjectImpl(node);
    cexpr.cvarno = (cexpr.cvarno + (context.rtoffset >>> 0)) >>> 0;
    return cexpr as any as Node;
  }
  if (node.type === T_PlaceHolderVar) {
    // At scan level, we should always just evaluate the contained expr
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    // XXX can we assert something about phnullingrels?
    return fix_scan_expr_mutator(phv.phexpr as any as Node, context);
  }
  if (node.type === T_AlternativeSubPlan) {
    return fix_scan_expr_mutator(fix_alternative_subplan(context.root, node as any as AlternativeSubPlan, context.num_exec), context);
  }
  fix_expr_common(context.root, node);
  return expression_tree_mutator_impl(node, fix_scan_expr_mutator as any, context);
}

export function fix_scan_expr_walker(node: Node, context: fix_scan_expr_context): boolean {
  if (node === null) {
    return false;
  }
  fix_expr_common(context.root, node);
  return expression_tree_walker_impl(node, fix_scan_expr_walker as any, context);
}

/**
 * set_join_references
 *   Modify the target list and quals of a join node to reference its
 *   subplans, by setting the varnos to OUTER_VAR or INNER_VAR and setting
 *   attno values to the result domain number of either the corresponding
 *   outer or inner join tuple item.  Also perform opcode lookup for these
 *   expressions, and add regclass OIDs to root->glob->relationOids.
 */
export function set_join_references(root: PlannerInfo, join: Join, rtoffset: number): void {
  const outer_plan: Plan = join.lefttree;
  const inner_plan: Plan = join.righttree;
  let outer_itlist: indexed_tlist = null;
  let inner_itlist: indexed_tlist = null;
  outer_itlist = build_tlist_index(outer_plan.targetlist);
  inner_itlist = build_tlist_index(inner_plan.targetlist);
  // First process the joinquals (including merge or hash clauses).  These
  // are logically below the join so they can always use all values
  // available from the input tlists.  It's okay to also handle
  // NestLoopParams now, because those couldn't refer to nullable
  // subexpressions.
  join.joinqual = fix_join_expr(root, join.joinqual, outer_itlist, inner_itlist, 0, rtoffset, NRM_EQUAL, join.plan_rows * 2);
  // Now do join-type-specific stuff
  if ((join as any as Node).type === T_NestLoop) {
    const nl: NestLoop = join as any as NestLoop;
    let lc: ListCell = null;
    for (let lc__state = { l: nl.nestParams, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const nlp: NestLoopParam = lc.ptr_value;
      // Because we don't reparameterize parameterized paths to match
      // the outer-join level at which they are used, Vars seen in the
      // NestLoopParam expression may have nullingrels that are just a
      // subset of those in the Vars actually available from the outer
      // side.  (Lateral references can also cause this, as explained in
      // the comments for identify_current_nestloop_params.)  Not
      // checking this exactly is a bit grotty, but the work needed to
      // make things match up perfectly seems well out of proportion to
      // the value.
      nlp.paramval = fix_upper_expr(root, nlp.paramval as any as Node, outer_itlist, OUTER_VAR, rtoffset, NRM_SUBSET, outer_plan.plan_rows) as any as Var;
      // Check we replaced any PlaceHolderVar with simple Var
      if (!((nlp.paramval as any as Node).type === T_Var && nlp.paramval.varno === OUTER_VAR)) {
        throw elog(21, $c, 2535, 'set_join_references')("NestLoopParam was not reduced to a simple Var");
      }
    }
  } else if ((join as any as Node).type === T_MergeJoin) {
    const mj: MergeJoin = join as any as MergeJoin;
    mj.mergeclauses = fix_join_expr(root, mj.mergeclauses, outer_itlist, inner_itlist, 0, rtoffset, NRM_EQUAL, join.plan_rows * 2);
  } else if ((join as any as Node).type === T_HashJoin) {
    const hj: HashJoin = join as any as HashJoin;
    hj.hashclauses = fix_join_expr(root, hj.hashclauses, outer_itlist, inner_itlist, 0, rtoffset, NRM_EQUAL, join.plan_rows * 2);
    // HashJoin's hashkeys are used to look for matching tuples from its
    // outer plan (not the Hash node!) in the hashtable.
    hj.hashkeys = fix_upper_expr(root, hj.hashkeys as any as Node, outer_itlist, OUTER_VAR, rtoffset, NRM_EQUAL, join.plan_rows * 2) as any as List;
  }
  // Now we need to fix up the targetlist and qpqual, which are logically
  // above the join.  This means that, if it's not an inner join, any Vars
  // and PHVs appearing here should have nullingrels that include the
  // effects of the outer join, ie they will have nullingrels equal to the
  // input Vars' nullingrels plus the bit added by the outer join.  We don't
  // currently have enough info available here to identify what that should
  // be, so we just tell fix_join_expr to accept superset nullingrels
  // matches instead of exact ones.
  join.targetlist = fix_join_expr(root, join.targetlist, outer_itlist, inner_itlist, 0, rtoffset, (join.jointype === JOIN_INNER ? NRM_EQUAL : NRM_SUPERSET) >>> 0, join.plan_rows);
  join.qual = fix_join_expr(root, join.qual, outer_itlist, inner_itlist, 0, rtoffset, (join.jointype === JOIN_INNER ? NRM_EQUAL : NRM_SUPERSET) >>> 0, join.plan_rows * 2);
  pfree(outer_itlist);
  pfree(inner_itlist);
}

/**
 * set_upper_references
 *   Update the targetlist and quals of an upper-level plan node
 *   to refer to the tuples returned by its lefttree subplan.
 *   Also perform opcode lookup for these expressions, and
 *   add regclass OIDs to root->glob->relationOids.
 *
 * This is used for single-input plan types like Agg, Group, Result.
 *
 * In most cases, we have to match up individual Vars in the tlist and
 * qual expressions with elements of the subplan's tlist (which was
 * generated by flattening these selfsame expressions, so it should have all
 * the required variables).  There is an important exception, however:
 * depending on where we are in the plan tree, sort/group columns may have
 * been pushed into the subplan tlist unflattened.  If these values are also
 * needed in the output then we want to reference the subplan tlist element
 * rather than recomputing the expression.
 */
export function set_upper_references(root: PlannerInfo, plan: Plan, rtoffset: number): void {
  const subplan: Plan = plan.lefttree;
  let subplan_itlist: indexed_tlist = null;
  let output_targetlist: List = null;
  let l: ListCell = null;
  subplan_itlist = build_tlist_index(subplan.targetlist);
  // If it's a grouping node with grouping sets, any Vars and PHVs appearing
  // in the targetlist and quals should have nullingrels that include the
  // effects of the grouping step, ie they will have nullingrels equal to
  // the input Vars/PHVs' nullingrels plus the RT index of the grouping
  // step.  In order to perform exact nullingrels matches, we remove the RT
  // index of the grouping step first.
  if ((plan as any as Node).type === T_Agg && root.group_rtindex > 0 && (plan as any as Agg).groupingSets !== null) {
    plan.targetlist = remove_nulling_relids(plan.targetlist as any as Node, bms_make_singleton(root.group_rtindex), null) as any as List;
    plan.qual = remove_nulling_relids(plan.qual as any as Node, bms_make_singleton(root.group_rtindex), null) as any as List;
  }
  output_targetlist = null;
  for (let l__state = { l: plan.targetlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    let tle: TargetEntry = l.ptr_value;
    let newexpr: Node = null;
    // If it's a sort/group item, first try to match by sortref
    if (tle.ressortgroupref !== 0) {
      newexpr = search_indexed_tlist_for_sortgroupref(tle.expr, tle.ressortgroupref, subplan_itlist, OUTER_VAR) as any as Node;
      if (newexpr === null) {
        newexpr = fix_upper_expr(root, tle.expr as any as Node, subplan_itlist, OUTER_VAR, rtoffset, NRM_EQUAL, plan.plan_rows);
      }
    } else {
      newexpr = fix_upper_expr(root, tle.expr as any as Node, subplan_itlist, OUTER_VAR, rtoffset, NRM_EQUAL, plan.plan_rows);
    }
    tle = flatCopyTargetEntry(tle);
    tle.expr = newexpr as any as Expr;
    output_targetlist = lappend(output_targetlist, tle);
  }
  plan.targetlist = output_targetlist;
  plan.qual = fix_upper_expr(root, plan.qual as any as Node, subplan_itlist, OUTER_VAR, rtoffset, NRM_EQUAL, plan.plan_rows * 2) as any as List;
  pfree(subplan_itlist);
}

/**
 * set_param_references
 *   Initialize the initParam list in Gather or Gather merge node such that
 *   it contains reference of all the params that needs to be evaluated
 *   before execution of the node.  It contains the initplan params that are
 *   being passed to the plan nodes below it.
 */
export function set_param_references(root: PlannerInfo, plan: Plan): void {
  if (plan.lefttree.extParam) {
    let proot: PlannerInfo = null;
    let initSetParam: Bitmapset = null;
    let l: ListCell = null;
    for (proot = root; proot !== null; proot = proot.parent_root) {
      for (let l__state = { l: proot.init_plans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const initsubplan: SubPlan = l.ptr_value;
        let l2: ListCell = null;
        for (let l2__state = { l: initsubplan.setParam, i: 0 } as ForEachState; l2__state.l !== null && l2__state.i < l2__state.l.length ? (l2 = ListCell.at(l2__state.l.elements, l2__state.i), 1) : (l2 = null, 0); l2__state.i++) {
          initSetParam = bms_add_member(initSetParam, l2.int_value);
        }
      }
    }
    // Remember the list of all external initplan params that are used by
    // the children of Gather or Gather merge node.
    if ((plan as any as Node).type === T_Gather) {
      (plan as any as Gather).initParam = bms_intersect(plan.lefttree.extParam, initSetParam);
    } else {
      (plan as any as GatherMerge).initParam = bms_intersect(plan.lefttree.extParam, initSetParam);
    }
  }
}

/**
 * Recursively scan an expression tree and convert Aggrefs to the proper
 * intermediate form for combining aggregates.  This means (1) replacing each
 * one's argument list with a single argument that is the original Aggref
 * modified to show partial aggregation and (2) changing the upper Aggref to
 * show combining aggregation.
 *
 * After this step, set_upper_references will replace the partial Aggrefs
 * with Vars referencing the lower Agg plan node's outputs, so that the final
 * form seen by the executor is a combining Aggref with a Var as input.
 *
 * It's rather messy to postpone this step until setrefs.c; ideally it'd be
 * done in createplan.c.  The difficulty is that once we modify the Aggref
 * expressions, they will no longer be equal() to their original form and
 * so cross-plan-node-level matches will fail.  So this has to happen after
 * the plan node above the Agg has resolved its subplan references.
 */
export function convert_combining_aggrefs(node: Node, context: any): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Aggref) {
    const orig_agg: Aggref = node as any as Aggref;
    let child_agg: Aggref = null;
    let parent_agg: Aggref = null;
    // Assert we've not chosen to partial-ize any unsupported cases
    // Since aggregate calls can't be nested, we needn't recurse into the
    // arguments.  But for safety, flat-copy the Aggref node itself rather
    // than modifying it in-place.
    child_agg = makeNode(Aggref, T_Aggref);
    child_agg.$set(orig_agg);
    // For the parent Aggref, we want to copy all the fields of the
    // original aggregate *except* the args list, which we'll replace
    // below, and the aggfilter expression, which should be applied only
    // by the child not the parent.  Rather than explicitly knowing about
    // all the other fields here, we can momentarily modify child_agg to
    // provide a suitable source for copyObject.
    child_agg.args = null;
    child_agg.aggfilter = null;
    parent_agg = copyObjectImpl(child_agg);
    child_agg.args = orig_agg.args;
    child_agg.aggfilter = orig_agg.aggfilter;
    // Now, set up child_agg to represent the first phase of partial
    // aggregation.  For now, assume serialization is required.
    mark_partial_aggref(child_agg, AGGSPLIT_INITIAL_SERIAL);
    // And set up parent_agg to represent the second phase.
    parent_agg.args = list_make1_impl(T_List, list_make_ptr_cell(makeTargetEntry(child_agg, 1, null, false)));
    mark_partial_aggref(parent_agg, AGGSPLIT_FINAL_DESERIAL);
    return parent_agg as any as Node;
  }
  return expression_tree_mutator_impl(node, convert_combining_aggrefs, context);
}

/**
 * set_dummy_tlist_references
 *   Replace the targetlist of an upper-level plan node with a simple
 *   list of OUTER_VAR references to its child.
 *
 * This is used for plan types like Sort and Append that don't evaluate
 * their targetlists.  Although the executor doesn't care at all what's in
 * the tlist, EXPLAIN needs it to be realistic.
 *
 * Note: we could almost use set_upper_references() here, but it fails for
 * Append for lack of a lefttree subplan.  Single-purpose code is faster
 * anyway.
 */
export function set_dummy_tlist_references(plan: Plan, rtoffset: number): void {
  let output_targetlist: List = null;
  let l: ListCell = null;
  output_targetlist = null;
  for (let l__state = { l: plan.targetlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    let tle: TargetEntry = l.ptr_value;
    const oldvar: Var = tle.expr as any as Var;
    let newvar: Var = null;
    // As in search_indexed_tlist_for_non_var(), we prefer to keep Consts
    // as Consts, not Vars referencing Consts.  Here, there's no speed
    // advantage to be had, but it makes EXPLAIN output look cleaner, and
    // again it avoids confusing the executor.
    if ((oldvar as any as Node).type === T_Const) {
      // just reuse the existing TLE node
      output_targetlist = lappend(output_targetlist, tle);
      continue;
    }
    newvar = makeVar(OUTER_VAR, tle.resno, exprType(oldvar as any as Node), exprTypmod(oldvar as any as Node), exprCollation(oldvar as any as Node), 0);
    if ((oldvar as any as Node).type === T_Var && oldvar.varnosyn > 0) {
      newvar.varnosyn = (oldvar.varnosyn + (rtoffset >>> 0)) >>> 0;
      newvar.varattnosyn = oldvar.varattnosyn;
    } else {
      newvar.varnosyn = 0; // wasn't ever a plain Var
      newvar.varattnosyn = 0;
    }
    tle = flatCopyTargetEntry(tle);
    tle.expr = newvar;
    output_targetlist = lappend(output_targetlist, tle);
  }
  plan.targetlist = output_targetlist;
  // We don't touch plan->qual here
}

/**
 * build_tlist_index --- build an index data structure for a child tlist
 *
 * In most cases, subplan tlists will be "flat" tlists with only Vars,
 * so we try to optimize that case by extracting information about Vars
 * in advance.  Matching a parent tlist to a child is still an O(N^2)
 * operation, but at least with a much smaller constant factor than plain
 * tlist_member() searches.
 *
 * The result of this function is an indexed_tlist struct to pass to
 * search_indexed_tlist_for_var() and siblings.
 * When done, the indexed_tlist may be freed with a single pfree().
 */
export function build_tlist_index(tlist: List): indexed_tlist {
  let itlist: indexed_tlist = null;
  let vinfo: tlist_vinfo = null;
  let l: ListCell = null;
  // Create data structure with enough slots for all tlist entries
  itlist = allocOf(indexed_tlist, 16 /* vars */ + list_length(tlist) * tlist_vinfo.$size);
  itlist.tlist = tlist;
  itlist.has_ph_vars = false;
  itlist.has_non_vars = false;
  // Find the Vars and fill in the index array
  vinfo = firstOf(itlist.vars);
  for (let l__state = { l: tlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (tle.expr !== null && (tle.expr as any as Node).type === T_Var) {
      const var_: Var = tle.expr as any as Var;
      vinfo.varno = var_.varno;
      vinfo.varattno = var_.varattno;
      vinfo.resno = tle.resno;
      vinfo.varnullingrels = var_.varnullingrels;
      vinfo = tlist_vinfo.at(vinfo, 1);
    } else if (tle.expr !== null && (tle.expr as any as Node).type === T_PlaceHolderVar) {
      itlist.has_ph_vars = true;
    } else {
      itlist.has_non_vars = true;
    }
  }
  itlist.num_vars = indexOf(vinfo) - indexOf(firstOf(itlist.vars)) | 0;
  return itlist;
}

/**
 * build_tlist_index_other_vars --- build a restricted tlist index
 *
 * This is like build_tlist_index, but we only index tlist entries that
 * are Vars belonging to some rel other than the one specified.  We will set
 * has_ph_vars (allowing PlaceHolderVars to be matched), but not has_non_vars
 * (so nothing other than Vars and PlaceHolderVars can be matched).
 */
export function build_tlist_index_other_vars(tlist: List, ignore_rel: number): indexed_tlist {
  let itlist: indexed_tlist = null;
  let vinfo: tlist_vinfo = null;
  let l: ListCell = null;
  // Create data structure with enough slots for all tlist entries
  itlist = allocOf(indexed_tlist, 16 /* vars */ + list_length(tlist) * tlist_vinfo.$size);
  itlist.tlist = tlist;
  itlist.has_ph_vars = false;
  itlist.has_non_vars = false;
  // Find the desired Vars and fill in the index array
  vinfo = firstOf(itlist.vars);
  for (let l__state = { l: tlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (tle.expr !== null && (tle.expr as any as Node).type === T_Var) {
      const var_: Var = tle.expr as any as Var;
      if (var_.varno !== ignore_rel) {
        vinfo.varno = var_.varno;
        vinfo.varattno = var_.varattno;
        vinfo.resno = tle.resno;
        vinfo.varnullingrels = var_.varnullingrels;
        vinfo = tlist_vinfo.at(vinfo, 1);
      }
    } else if (tle.expr !== null && (tle.expr as any as Node).type === T_PlaceHolderVar) {
      itlist.has_ph_vars = true;
    }
  }
  itlist.num_vars = indexOf(vinfo) - indexOf(firstOf(itlist.vars)) | 0;
  return itlist;
}

/**
 * search_indexed_tlist_for_var --- find a Var in an indexed tlist
 *
 * If a match is found, return a copy of the given Var with suitably
 * modified varno/varattno (to wit, newvarno and the resno of the TLE entry).
 * Also ensure that varnosyn is incremented by rtoffset.
 * If no match, return NULL.
 *
 * We cross-check the varnullingrels of the subplan output Var based on
 * nrm_match.  Most call sites should pass NRM_EQUAL indicating we expect
 * an exact match.  However, there are places where we haven't cleaned
 * things up completely, and we have to settle for allowing subset or
 * superset matches.
 */
export function search_indexed_tlist_for_var(var_: Var, itlist: indexed_tlist, newvarno: number, rtoffset: number, nrm_match: number): Var {
  const varno: number = var_.varno;
  const varattno: AttrNumber = var_.varattno;
  let vinfo: tlist_vinfo = null;
  let i: number = 0;
  vinfo = firstOf(itlist.vars);
  i = itlist.num_vars;
  while (i-- > 0) {
    if (vinfo.varno === varno && vinfo.varattno === varattno) {
      // Found a match
      const newvar: Var = copyVar(var_);
      // Verify that we kept all the nullingrels machinations straight.
      //
      // XXX we skip the check for system columns and whole-row Vars.
      // That's because such Vars might be row identity Vars, which are
      // generated without any varnullingrels.  It'd be hard to do
      // otherwise, since they're normally made very early in planning,
      // when we haven't looked at the jointree yet and don't know which
      // joins might null such Vars.  Doesn't seem worth the expense to
      // make them fully valid.  (While it's slightly annoying that we
      // thereby lose checking for user-written references to such
      // columns, it seems unlikely that a bug in nullingrels logic
      // would affect only system columns.)
      if (!(varattno <= 0 || (nrm_match === NRM_SUBSET ? bms_is_subset(var_.varnullingrels, vinfo.varnullingrels) : nrm_match === NRM_SUPERSET ? bms_is_subset(vinfo.varnullingrels, var_.varnullingrels) : bms_equal(vinfo.varnullingrels, var_.varnullingrels)))) {
        throw elog(21, $c, 3052, 'search_indexed_tlist_for_var')("wrong varnullingrels %s (expected %s) for Var %d/%d", bmsToString(var_.varnullingrels), bmsToString(vinfo.varnullingrels), varno, varattno);
      }
      newvar.varno = newvarno;
      newvar.varattno = vinfo.resno;
      if (newvar.varnosyn > 0) {
        newvar.varnosyn = (newvar.varnosyn + (rtoffset >>> 0)) >>> 0;
      }
      return newvar;
    }
    vinfo = tlist_vinfo.at(vinfo, 1);
  }
  return null; // no match
}

/**
 * search_indexed_tlist_for_phv --- find a PlaceHolderVar in an indexed tlist
 *
 * If a match is found, return a Var constructed to reference the tlist item.
 * If no match, return NULL.
 *
 * Cross-check phnullingrels as in search_indexed_tlist_for_var.
 *
 * NOTE: it is a waste of time to call this unless itlist->has_ph_vars.
 */
export function search_indexed_tlist_for_phv(phv: PlaceHolderVar, itlist: indexed_tlist, newvarno: number, nrm_match: number): Var {
  let lc: ListCell = null;
  for (let lc__state = { l: itlist.tlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    if (tle.expr !== null && (tle.expr as any as Node).type === T_PlaceHolderVar) {
      const subphv: PlaceHolderVar = tle.expr as any as PlaceHolderVar;
      let newvar: Var = null;
      // Analogously to search_indexed_tlist_for_var, we match on phid
      // only.  We don't use equal(), partially for speed but mostly
      // because phnullingrels might not be exactly equal.
      if (phv.phid !== subphv.phid) {
        continue;
      }
      // Verify that we kept all the nullingrels machinations straight
      if (!(nrm_match === NRM_SUBSET ? bms_is_subset(phv.phnullingrels, subphv.phnullingrels) : nrm_match === NRM_SUPERSET ? bms_is_subset(subphv.phnullingrels, phv.phnullingrels) : bms_equal(subphv.phnullingrels, phv.phnullingrels))) {
        throw elog(21, $c, 3108, 'search_indexed_tlist_for_phv')("wrong phnullingrels %s (expected %s) for PlaceHolderVar %d", bmsToString(phv.phnullingrels), bmsToString(subphv.phnullingrels), phv.phid);
      }
      // Found a matching subplan output expression
      newvar = makeVarFromTargetEntry(newvarno, tle);
      newvar.varnosyn = 0; // wasn't ever a plain Var
      newvar.varattnosyn = 0;
      return newvar;
    }
  }
  return null; // no match
}

/**
 * search_indexed_tlist_for_non_var --- find a non-Var/PHV in an indexed tlist
 *
 * If a match is found, return a Var constructed to reference the tlist item.
 * If no match, return NULL.
 *
 * NOTE: it is a waste of time to call this unless itlist->has_non_vars.
 */
export function search_indexed_tlist_for_non_var(node: Expr, itlist: indexed_tlist, newvarno: number): Var {
  let tle: TargetEntry = null;
  // If it's a simple Const, replacing it with a Var is silly, even if there
  // happens to be an identical Const below; a Var is more expensive to
  // execute than a Const.  What's more, replacing it could confuse some
  // places in the executor that expect to see simple Consts for, eg,
  // dropped columns.
  if ((node as any as Node).type === T_Const) {
    return null;
  }
  tle = tlist_member(node, itlist.tlist);
  if (tle) {
    // Found a matching subplan output expression
    let newvar: Var = null;
    newvar = makeVarFromTargetEntry(newvarno, tle);
    newvar.varnosyn = 0; // wasn't ever a plain Var
    newvar.varattnosyn = 0;
    return newvar;
  }
  return null; // no match
}

/**
 * search_indexed_tlist_for_sortgroupref --- find a sort/group expression
 *
 * If a match is found, return a Var constructed to reference the tlist item.
 * If no match, return NULL.
 *
 * This is needed to ensure that we select the right subplan TLE in cases
 * where there are multiple textually-equal()-but-volatile sort expressions.
 * And it's also faster than search_indexed_tlist_for_non_var.
 */
export function search_indexed_tlist_for_sortgroupref(node: Expr, sortgroupref: Index, itlist: indexed_tlist, newvarno: number): Var {
  let lc: ListCell = null;
  for (let lc__state = { l: itlist.tlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    // Usually the equal() check is redundant, but in setop plans it may
    // not be, since prepunion.c assigns ressortgroupref equal to the
    // column resno without regard to whether that matches the topmost
    // level's sortgrouprefs and without regard to whether any implicit
    // coercions are added in the setop tree.  We might have to clean that
    // up someday; but for now, just ignore any false matches.
    if (tle.ressortgroupref === sortgroupref && equal(node, tle.expr)) {
      // Found a matching subplan output expression
      let newvar: Var = null;
      newvar = makeVarFromTargetEntry(newvarno, tle);
      newvar.varnosyn = 0; // wasn't ever a plain Var
      newvar.varattnosyn = 0;
      return newvar;
    }
  }
  return null; // no match
}

/**
 * fix_join_expr
 *    Create a new set of targetlist entries or join qual clauses by
 *    changing the varno/varattno values of variables in the clauses
 *    to reference target list values from the outer and inner join
 *    relation target lists.  Also perform opcode lookup and add
 *    regclass OIDs to root->glob->relationOids.
 *
 * This is used in four different scenarios:
 * 1) a normal join clause, where all the Vars in the clause *must* be
 *   replaced by OUTER_VAR or INNER_VAR references.  In this case
 *   acceptable_rel should be zero so that any failure to match a Var will be
 *   reported as an error.
 * 2) RETURNING clauses, which may contain both Vars of the target relation
 *   and Vars of other relations. In this case we want to replace the
 *   other-relation Vars by OUTER_VAR references, while leaving target Vars
 *   alone. Thus inner_itlist = NULL and acceptable_rel = the ID of the
 *   target relation should be passed.
 * 3) ON CONFLICT SET and WHERE clauses.  Here references to EXCLUDED are
 *   to be replaced with INNER_VAR references, while leaving target Vars (the
 *   to-be-updated relation) alone. Correspondingly inner_itlist is to be
 *   EXCLUDED elements, outer_itlist = NULL and acceptable_rel the target
 *   relation.
 * 4) MERGE.  In this case, references to the source relation are to be
 *    replaced with INNER_VAR references, leaving Vars of the target
 *    relation (the to-be-modified relation) alone.  So inner_itlist is to be
 *    the source relation elements, outer_itlist = NULL and acceptable_rel
 *    the target relation.
 *
 * 'clauses' is the targetlist or list of join clauses
 * 'outer_itlist' is the indexed target list of the outer join relation,
 *   or NULL
 * 'inner_itlist' is the indexed target list of the inner join relation,
 *   or NULL
 * 'acceptable_rel' is either zero or the rangetable index of a relation
 *   whose Vars may appear in the clause without provoking an error
 * 'rtoffset': how much to increment varnos by
 * 'nrm_match': as for search_indexed_tlist_for_var()
 * 'num_exec': estimated number of executions of expression
 *
 * Returns the new expression tree.  The original clause structure is
 * not modified.
 */
export function fix_join_expr(root: PlannerInfo, clauses: List, outer_itlist: indexed_tlist, inner_itlist: indexed_tlist, acceptable_rel: Index, rtoffset: number, nrm_match: number, num_exec: number): List {
  const context = new fix_join_expr_context();
  context.root = root;
  context.outer_itlist = outer_itlist;
  context.inner_itlist = inner_itlist;
  context.acceptable_rel = acceptable_rel;
  context.rtoffset = rtoffset;
  context.nrm_match = nrm_match;
  context.num_exec = num_exec;
  return fix_join_expr_mutator(clauses as any as Node, context) as any as List;
}

export function fix_join_expr_mutator(node: Node, context: fix_join_expr_context): Node {
  let newvar: Var = null;
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    let var_: Var = node as any as Var;
    // Verify that Vars with non-default varreturningtype only appear in
    // the RETURNING list, and refer to the target relation.
    if (var_.varreturningtype !== VAR_RETURNING_DEFAULT) {
      if (context.inner_itlist !== null || context.outer_itlist === null || context.acceptable_rel === 0) {
        throw elog(21, $c, 3291, 'fix_join_expr_mutator')("variable returning old/new found outside RETURNING list");
      }
      if (var_.varno >>> 0 !== context.acceptable_rel) {
        throw elog(21, $c, 3293, 'fix_join_expr_mutator')("wrong varno %d (expected %d) for variable returning old/new", var_.varno, context.acceptable_rel);
      }
    }
    // Look for the var in the input tlists, first in the outer
    if (context.outer_itlist) {
      newvar = search_indexed_tlist_for_var(var_, context.outer_itlist, OUTER_VAR, context.rtoffset, context.nrm_match);
      if (newvar) {
        return newvar as any as Node;
      }
    }
    // then in the inner.
    if (context.inner_itlist) {
      newvar = search_indexed_tlist_for_var(var_, context.inner_itlist, INNER_VAR, context.rtoffset, context.nrm_match);
      if (newvar) {
        return newvar as any as Node;
      }
    }
    // If it's for acceptable_rel, adjust and return it
    if (var_.varno >>> 0 === context.acceptable_rel) {
      var_ = copyVar(var_);
      var_.varno += context.rtoffset;
      if (var_.varnosyn > 0) {
        var_.varnosyn = (var_.varnosyn + (context.rtoffset >>> 0)) >>> 0;
      }
      return var_ as any as Node;
    }
    // No referent found for Var
    throw elog(21, $c, 3332, 'fix_join_expr_mutator')("variable not found in subplan target lists");
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    // See if the PlaceHolderVar has bubbled up from a lower plan node
    if (context.outer_itlist !== null && context.outer_itlist.has_ph_vars) {
      newvar = search_indexed_tlist_for_phv(phv, context.outer_itlist, OUTER_VAR, context.nrm_match);
      if (newvar) {
        return newvar as any as Node;
      }
    }
    if (context.inner_itlist !== null && context.inner_itlist.has_ph_vars) {
      newvar = search_indexed_tlist_for_phv(phv, context.inner_itlist, INNER_VAR, context.nrm_match);
      if (newvar) {
        return newvar as any as Node;
      }
    }
    // If not supplied by input plans, evaluate the contained expr
    // XXX can we assert something about phnullingrels?
    return fix_join_expr_mutator(phv.phexpr as any as Node, context);
  }
  // Try matching more complex expressions too, if tlists have any
  if (context.outer_itlist !== null && context.outer_itlist.has_non_vars) {
    newvar = search_indexed_tlist_for_non_var(node as any as Expr, context.outer_itlist, OUTER_VAR);
    if (newvar) {
      return newvar as any as Node;
    }
  }
  if (context.inner_itlist !== null && context.inner_itlist.has_non_vars) {
    newvar = search_indexed_tlist_for_non_var(node as any as Expr, context.inner_itlist, INNER_VAR);
    if (newvar) {
      return newvar as any as Node;
    }
  }
  // Special cases (apply only AFTER failing to match to lower tlist)
  if (node.type === T_Param) {
    return fix_param_node(context.root, node as any as Param);
  }
  if (node.type === T_AlternativeSubPlan) {
    return fix_join_expr_mutator(fix_alternative_subplan(context.root, node as any as AlternativeSubPlan, context.num_exec), context);
  }
  fix_expr_common(context.root, node);
  return expression_tree_mutator_impl(node, fix_join_expr_mutator as any, context);
}

/**
 * fix_upper_expr
 *   Modifies an expression tree so that all Var nodes reference outputs
 *   of a subplan.  Also looks for Aggref nodes that should be replaced
 *   by initplan output Params.  Also performs opcode lookup, and adds
 *   regclass OIDs to root->glob->relationOids.
 *
 * This is used to fix up target and qual expressions of non-join upper-level
 * plan nodes, as well as index-only scan nodes.
 *
 * An error is raised if no matching var can be found in the subplan tlist
 * --- so this routine should only be applied to nodes whose subplans'
 * targetlists were generated by flattening the expressions used in the
 * parent node.
 *
 * If itlist->has_non_vars is true, then we try to match whole subexpressions
 * against elements of the subplan tlist, so that we can avoid recomputing
 * expressions that were already computed by the subplan.  (This is relatively
 * expensive, so we don't want to try it in the common case where the
 * subplan tlist is just a flattened list of Vars.)
 *
 * 'node': the tree to be fixed (a target item or qual)
 * 'subplan_itlist': indexed target list for subplan (or index)
 * 'newvarno': varno to use for Vars referencing tlist elements
 * 'rtoffset': how much to increment varnos by
 * 'nrm_match': as for search_indexed_tlist_for_var()
 * 'num_exec': estimated number of executions of expression
 *
 * The resulting tree is a copy of the original in which all Var nodes have
 * varno = newvarno, varattno = resno of corresponding targetlist element.
 * The original tree is not modified.
 */
export function fix_upper_expr(root: PlannerInfo, node: Node, subplan_itlist: indexed_tlist, newvarno: number, rtoffset: number, nrm_match: number, num_exec: number): Node {
  const context = new fix_upper_expr_context();
  context.root = root;
  context.subplan_itlist = subplan_itlist;
  context.newvarno = newvarno;
  context.rtoffset = rtoffset;
  context.nrm_match = nrm_match;
  context.num_exec = num_exec;
  return fix_upper_expr_mutator(node, context);
}

export function fix_upper_expr_mutator(node: Node, context: fix_upper_expr_context): Node {
  let newvar: Var = null;
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    newvar = search_indexed_tlist_for_var(var_, context.subplan_itlist, context.newvarno, context.rtoffset, context.nrm_match);
    if (newvar === null) {
      throw elog(21, $c, 3460, 'fix_upper_expr_mutator')("variable not found in subplan target list");
    }
    return newvar as any as Node;
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    // See if the PlaceHolderVar has bubbled up from a lower plan node
    if (context.subplan_itlist.has_ph_vars) {
      newvar = search_indexed_tlist_for_phv(phv, context.subplan_itlist, context.newvarno, context.nrm_match);
      if (newvar) {
        return newvar as any as Node;
      }
    }
    // If not supplied by input plan, evaluate the contained expr
    // XXX can we assert something about phnullingrels?
    return fix_upper_expr_mutator(phv.phexpr as any as Node, context);
  }
  // Try matching more complex expressions too, if tlist has any
  if (context.subplan_itlist.has_non_vars) {
    newvar = search_indexed_tlist_for_non_var(node as any as Expr, context.subplan_itlist, context.newvarno);
    if (newvar) {
      return newvar as any as Node;
    }
  }
  // Special cases (apply only AFTER failing to match to lower tlist)
  if (node.type === T_Param) {
    return fix_param_node(context.root, node as any as Param);
  }
  if (node.type === T_Aggref) {
    const aggref: Aggref = node as any as Aggref;
    let aggparam: Param = null;
    // See if the Aggref should be replaced by a Param
    aggparam = find_minmax_agg_replacement_param(context.root, aggref);
    if (aggparam !== null) {
      // Make a copy of the Param for paranoia's sake
      return copyObjectImpl(aggparam);
    }
    // If no match, just fall through to process it normally
  }
  if (node.type === T_AlternativeSubPlan) {
    return fix_upper_expr_mutator(fix_alternative_subplan(context.root, node as any as AlternativeSubPlan, context.num_exec), context);
  }
  fix_expr_common(context.root, node);
  return expression_tree_mutator_impl(node, fix_upper_expr_mutator as any, context);
}

/**
 * set_returning_clause_references
 *   Perform setrefs.c's work on a RETURNING targetlist
 *
 * If the query involves more than just the result table, we have to
 * adjust any Vars that refer to other tables to reference junk tlist
 * entries in the top subplan's targetlist.  Vars referencing the result
 * table should be left alone, however (the executor will evaluate them
 * using the actual heap tuple, after firing triggers if any).  In the
 * adjusted RETURNING list, result-table Vars will have their original
 * varno (plus rtoffset), but Vars for other rels will have varno OUTER_VAR.
 *
 * We also must perform opcode lookup and add regclass OIDs to
 * root->glob->relationOids.
 *
 * 'rlist': the RETURNING targetlist to be fixed
 * 'topplan': the top subplan node that will be just below the ModifyTable
 *   node (note it's not yet passed through set_plan_refs)
 * 'resultRelation': RT index of the associated result relation
 * 'rtoffset': how much to increment varnos by
 *
 * Note: the given 'root' is for the parent query level, not the 'topplan'.
 * This does not matter currently since we only access the dependency-item
 * lists in root->glob, but it would need some hacking if we wanted a root
 * that actually matches the subplan.
 *
 * Note: resultRelation is not yet adjusted by rtoffset.
 */
export function set_returning_clause_references(root: PlannerInfo, rlist: List, topplan: Plan, resultRelation: Index, rtoffset: number): List {
  let itlist: indexed_tlist = null;
  // We can perform the desired Var fixup by abusing the fix_join_expr
  // machinery that formerly handled inner indexscan fixup.  We search the
  // top plan's targetlist for Vars of non-result relations, and use
  // fix_join_expr to convert RETURNING Vars into references to those tlist
  // entries, while leaving result-rel Vars as-is.
  //
  // PlaceHolderVars will also be sought in the targetlist, but no
  // more-complex expressions will be.  Note that it is not possible for a
  // PlaceHolderVar to refer to the result relation, since the result is
  // never below an outer join.  If that case could happen, we'd have to be
  // prepared to pick apart the PlaceHolderVar and evaluate its contained
  // expression instead.
  itlist = build_tlist_index_other_vars(topplan.targetlist, resultRelation | 0);
  rlist = fix_join_expr(root, rlist, itlist, null, resultRelation, rtoffset, NRM_EQUAL, topplan.plan_rows);
  pfree(itlist);
  return rlist;
}

/**
 * fix_windowagg_condition_expr_mutator
 *   Mutator function for replacing WindowFuncs with the corresponding Var
 *   in the targetlist which references that WindowFunc.
 */
export function fix_windowagg_condition_expr_mutator(node: Node, context: fix_windowagg_cond_context): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_WindowFunc) {
    let newvar: Var = null;
    newvar = search_indexed_tlist_for_non_var(node as any as Expr, context.subplan_itlist, context.newvarno);
    if (newvar) {
      return newvar as any as Node;
    }
    throw elog(21, $c, 3604, 'fix_windowagg_condition_expr_mutator')("WindowFunc not found in subplan target lists");
  }
  return expression_tree_mutator_impl(node, fix_windowagg_condition_expr_mutator as any, context);
}

/**
 * fix_windowagg_condition_expr
 *   Converts references in 'runcondition' so that any WindowFunc
 *   references are swapped out for a Var which references the matching
 *   WindowFunc in 'subplan_itlist'.
 */
export function fix_windowagg_condition_expr(root: PlannerInfo, runcondition: List, subplan_itlist: indexed_tlist): List {
  const context = new fix_windowagg_cond_context();
  context.root = root;
  context.subplan_itlist = subplan_itlist;
  context.newvarno = 0;
  return fix_windowagg_condition_expr_mutator(runcondition as any as Node, context) as any as List;
}

/**
 * set_windowagg_runcondition_references
 *   Converts references in 'runcondition' so that any WindowFunc
 *   references are swapped out for a Var which references the matching
 *   WindowFunc in 'plan' targetlist.
 */
export function set_windowagg_runcondition_references(root: PlannerInfo, runcondition: List, plan: Plan): List {
  let newlist: List = null;
  let itlist: indexed_tlist = null;
  itlist = build_tlist_index(plan.targetlist);
  newlist = fix_windowagg_condition_expr(root, runcondition, itlist);
  pfree(itlist);
  return newlist;
}

/**
 * find_minmax_agg_replacement_param
 *   If the given Aggref is one that we are optimizing into a subquery
 *   (cf. planagg.c), then return the Param that should replace it.
 *   Else return NULL.
 *
 * This is exported so that SS_finalize_plan can use it before setrefs.c runs.
 * Note that it will not find anything until we have built a Plan from a
 * MinMaxAggPath, as root->minmax_aggs will never be filled otherwise.
 */
export function find_minmax_agg_replacement_param(root: PlannerInfo, aggref: Aggref): Param {
  if (root.minmax_aggs !== null && list_length(aggref.args) === 1) {
    const curTarget: TargetEntry = list_nth_cell(aggref.args, 0).ptr_value;
    let lc: ListCell = null;
    for (let lc__state = { l: root.minmax_aggs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const mminfo: MinMaxAggInfo = lc.ptr_value;
      if (mminfo.aggfnoid === aggref.aggfnoid && equal(mminfo.target, curTarget.expr)) {
        return mminfo.param;
      }
    }
  }
  return null;
}

// QUERY DEPENDENCY MANAGEMENT

/**
 * record_plan_function_dependency
 *   Mark the current plan as depending on a particular function.
 *
 * This is exported so that the function-inlining code can record a
 * dependency on a function that it's removed from the plan tree.
 */
export function record_plan_function_dependency(root: PlannerInfo, funcid: Oid): void {
  // For performance reasons, we don't bother to track built-in functions;
  // we just assume they'll never change (or at least not in ways that'd
  // invalidate plans using them).  For this purpose we can consider a
  // built-in function to be one with OID less than FirstUnpinnedObjectId.
  // Note that the OID generator guarantees never to generate such an OID
  // after startup, even at OID wraparound.
  if (funcid >= FirstUnpinnedObjectId) {
    const inval_item: PlanInvalItem = makeNode(PlanInvalItem, T_PlanInvalItem);
    // It would work to use any syscache on pg_proc, but the easiest is
    // PROCOID since we already have the function's OID at hand.  Note
    // that plancache.c knows we use PROCOID.
    inval_item.cacheId = PROCOID;
    inval_item.hashValue = GetSysCacheHashValue(PROCOID, ObjectIdGetDatum(funcid), 0, 0, 0);
    root.glob.invalItems = lappend(root.glob.invalItems, inval_item);
  }
}

/**
 * record_plan_type_dependency
 *   Mark the current plan as depending on a particular type.
 *
 * This is exported so that eval_const_expressions can record a
 * dependency on a domain that it's removed a CoerceToDomain node for.
 *
 * We don't currently need to record dependencies on domains that the
 * plan contains CoerceToDomain nodes for, though that might change in
 * future.  Hence, this isn't actually called in this module, though
 * someday fix_expr_common might call it.
 */
export function record_plan_type_dependency(root: PlannerInfo, typid: Oid): void {
  // As in record_plan_function_dependency, ignore the possibility that
  // someone would change a built-in domain.
  if (typid >= FirstUnpinnedObjectId) {
    const inval_item: PlanInvalItem = makeNode(PlanInvalItem, T_PlanInvalItem);
    // It would work to use any syscache on pg_type, but the easiest is
    // TYPEOID since we already have the type's OID at hand.  Note that
    // plancache.c knows we use TYPEOID.
    inval_item.cacheId = TYPEOID;
    inval_item.hashValue = GetSysCacheHashValue(TYPEOID, ObjectIdGetDatum(typid), 0, 0, 0);
    root.glob.invalItems = lappend(root.glob.invalItems, inval_item);
  }
}

/**
 * extract_query_dependencies
 *   Given a rewritten, but not yet planned, query or queries
 *   (i.e. a Query node or list of Query nodes), extract dependencies
 *   just as set_plan_references would do.  Also detect whether any
 *   rewrite steps were affected by RLS.
 *
 * This is needed by plancache.c to handle invalidation of cached unplanned
 * queries.
 *
 * Note: this does not go through eval_const_expressions, and hence doesn't
 * reflect its additions of inlined functions and elided CoerceToDomain nodes
 * to the invalItems list.  This is obviously OK for functions, since we'll
 * see them in the original query tree anyway.  For domains, it's OK because
 * we don't care about domains unless they get elided.  That is, a plan might
 * have domain dependencies that the query tree doesn't.
 */
export function extract_query_dependencies(query: Node, relationOids: Arr<List>, invalItems: Arr<List>, hasRowSecurity: Arr<boolean>): void {
  const glob = new PlannerGlobal();
  // Make up dummy planner state so we can use this module's machinery
  glob.type = T_PlannerGlobal;
  glob.relationOids = null;
  glob.invalItems = null;
  // Hack: we use glob.dependsOnRole to collect hasRowSecurity flags
  glob.dependsOnRole = false;
  const root = new PlannerInfo();
  root.type = T_PlannerInfo;
  root.glob = glob;
  extract_query_dependencies_walker(query, root);
  relationOids[0] = glob.relationOids;
  invalItems[0] = glob.invalItems;
  hasRowSecurity[0] = glob.dependsOnRole;
}

/**
 * Tree walker for extract_query_dependencies.
 *
 * This is exported so that expression_planner_with_deps can call it on
 * simple expressions (post-planning, not before planning, in that case).
 * In that usage, glob.dependsOnRole isn't meaningful, but the relationOids
 * and invalItems lists are added to as needed.
 */
export function extract_query_dependencies_walker(node: Node, context: PlannerInfo): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Query) {
    let query: Query = node as any as Query;
    let lc: ListCell = null;
    if (query.commandType === CMD_UTILITY) {
      // This logic must handle any utility command for which parse
      // analysis was nontrivial (cf. stmt_requires_parse_analysis).
      //
      // Notably, CALL requires its own processing.
      if (query.utilityStmt.type === T_CallStmt) {
        const callstmt: CallStmt = query.utilityStmt as any as CallStmt;
        // We need not examine funccall, just the transformed exprs
        extract_query_dependencies_walker(callstmt.funcexpr as any as Node, context);
        extract_query_dependencies_walker(callstmt.outargs as any as Node, context);
        return false;
      }
      // Ignore other utility statements, except those (such as EXPLAIN)
      // that contain a parsed-but-not-planned query.  For those, we
      // just need to transfer our attention to the contained query.
      query = UtilityContainsQuery(query.utilityStmt);
      if (query === null) {
        return false;
      }
    }
    // Remember if any Query has RLS quals applied by rewriter
    if (query.hasRowSecurity) {
      context.glob.dependsOnRole = true;
    }
    // Collect relation OIDs in this Query's rtable
    for (let lc__state = { l: query.rtable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rte: RangeTblEntry = lc.ptr_value;
      if (rte.rtekind === RTE_RELATION || rte.rtekind === RTE_SUBQUERY && rte.relid !== 0 || rte.rtekind === RTE_NAMEDTUPLESTORE && rte.relid !== 0) {
        context.glob.relationOids = lappend_oid(context.glob.relationOids, rte.relid);
      }
    }
    // And recurse into the query's subexpressions
    return query_tree_walker_impl(query, extract_query_dependencies_walker as any, context, 0);
  }
  // Extract function dependencies and check for regclass Consts
  fix_expr_common(context, node);
  return expression_tree_walker_impl(node, extract_query_dependencies_walker as any, context);
}

/**
 * Record some details about a node removed from the plan during setrefs
 * processing, for the benefit of code trying to reconstruct planner decisions
 * from examination of the final plan tree.
 */
export function record_elided_node(glob: PlannerGlobal, plan_node_id: number, elided_type: NodeTag, relids: Bitmapset, child_append_relid_sets: List): void {
  const n: ElidedNode = makeNode(ElidedNode, T_ElidedNode);
  n.plan_node_id = plan_node_id;
  n.elided_type = elided_type;
  n.relids = relids;
  n.child_append_relid_sets = child_append_relid_sets;
  glob.elidedNodes = lappend(glob.elidedNodes, n);
}
