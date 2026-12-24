// prepjointree.c
//   Planner preprocessing for subqueries and join tree manipulation.
//
// NOTE: the intended sequence for invoking these operations is
//   preprocess_relation_rtes
//   replace_empty_jointree
//   pull_up_sublinks
//   preprocess_function_rtes
//   pull_up_subqueries
//   flatten_simple_union_all
//   do expression preprocessing (including flattening JOIN alias vars)
//   reduce_outer_joins
//   remove_useless_result_rtes
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/prep/prepjointree.c
import { table_close, table_open } from '../../access/table/table.ts';
import { bms_add_member, bms_add_members, bms_copy, bms_del_member, bms_del_members, bms_equal, bms_free, bms_intersect, bms_is_member, bms_is_subset, bms_join, bms_make_singleton, bms_next_member, bms_overlap, bms_singleton_member, bms_union } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { lappend, list_concat, list_delete_nth_cell, list_make1_impl, list_make2_impl } from '../../nodes/list.ts';
import { makeAlias, makeFromExpr, makeTargetEntry, makeVar, makeVarFromTargetEntry, makeWholeRowVar, make_and_qual, make_andclause } from '../../nodes/makefuncs.ts';
import { mbms_add_members, mbms_overlap_sets } from '../../nodes/multibitmapset.ts';
import { expression_returns_set, expression_tree_walker_impl, query_or_expression_tree_walker_impl, query_tree_walker_impl, range_table_entry_walker_impl } from '../../nodes/nodeFuncs.ts';
import { convert_ANY_sublink_to_join, convert_EXISTS_sublink_to_join, convert_VALUES_to_ANY } from '../plan/subselect.ts';
import { contain_nonstrict_functions, contain_volatile_functions, eval_const_expressions, find_forced_null_var, find_forced_null_vars, find_nonnullable_rels, find_nonnullable_vars, inline_function_in_from } from '../util/clauses.ts';
import { make_placeholder_expr } from '../util/placeholder.ts';
import { find_relation_notnullatts, get_relation_notnullatts } from '../util/plancat.ts';
import { tlist_same_datatypes } from '../util/tlist.ts';
import { contain_vars_of_level, flatten_join_alias_vars, pull_varnos, pull_varnos_of_level } from '../util/var.ts';
import { build_generation_expression } from '../../rewrite/rewriteHandler.ts';
import { ChangeVarNodes, CombineRangeTables, IncrementVarSublevelsUp, IncrementVarSublevelsUp_rtable, OffsetVarNodes, ReplaceVarFromTargetList, add_nulling_relids, remove_nulling_relids, replace_rte_variables } from '../../rewrite/rewriteManip.ts';
import { get_expr_result_type } from '../../utils/fmgr/funcapi.ts';
import { CurrentMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { ATTRIBUTE_GENERATED_VIRTUAL } from '../../../include/catalog/pg_attribute_d.ts';
import { RELKIND_PARTITIONED_TABLE } from '../../../include/catalog/pg_class_d.ts';
import { TYPEFUNC_SCALAR } from '../../../include/funcapi.ts';
import { get_notclausearg, is_andclause, is_notclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { CMD_MERGE, CMD_NOTHING, CMD_SELECT, JOIN_ANTI, JOIN_FULL, JOIN_INNER, JOIN_LEFT, JOIN_RIGHT, JOIN_SEMI, T_AppendRelInfo, T_Const, T_FromExpr, T_JoinExpr, T_List, T_NullTest, T_PlaceHolderVar, T_PlannerInfo, T_Query, T_RangeTblEntry, T_RangeTblRef, T_SetOperationStmt, T_SubLink, T_Var } from '../../../include/nodes/nodes.ts';
import { RTE_CTE, RTE_FUNCTION, RTE_GROUP, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES, RangeTblEntry, SETOP_UNION } from '../../../include/nodes/parsenodes.ts';
import { AppendRelInfo, PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { ANY_SUBLINK, EXISTS_SUBLINK, IS_NOT_NULL, JoinExpr, MERGE_WHEN_MATCHED, MERGE_WHEN_NOT_MATCHED_BY_SOURCE, MERGE_WHEN_NOT_MATCHED_BY_TARGET, NullTest, RangeTblRef } from '../../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { REPLACEVARS_REPORT_ERROR } from '../../../include/rewrite/rewriteManip.ts';
import { NoLock } from '../../../include/storage/lockdefs.ts';
import { $, Arr, Layout, Struct, copyAs, elemAt, fillAs, intPtr, makeNode, newArray, numbers, toInt16 } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { Index } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { TypeFuncClass } from '../../../include/funcapi.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { JoinType, Node } from '../../../include/nodes/nodes.ts';
import type { Query, RangeTblFunction, SetOperationStmt, TableSampleClause } from '../../../include/nodes/parsenodes.ts';
import type { PlaceHolderVar } from '../../../include/nodes/pathnodes.ts';
import type { ForBothState, ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { PlanRowMark } from '../../../include/nodes/plannodes.ts';
import type { BoolExpr, Expr, FromExpr, MergeAction, ScalarArrayOpExpr, SubLink, TableFunc, TargetEntry, Var } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { replace_rte_variables_context } from '../../../include/rewrite/rewriteManip.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** Options for wrapping an expression for identification purposes */

export const REPLACE_WRAP_NONE: number = 0;
export const REPLACE_WRAP_ALL: number = 1;
export const REPLACE_WRAP_VARFREE: number = 2;

export type ReplaceWrapOption = number;

export class nullingrel_info extends Struct {
  nullingrels: Arr<Bitmapset> = null;
  /** used only for assertion checks */
  rtlength: number = 0;
  $copy(s: any): void { this.nullingrels = s.nullingrels; this.rtlength = s.rtlength; }
  $clear(): void { this.nullingrels = null; this.rtlength = 0; }
  static at(p: nullingrel_info, i: number): nullingrel_info { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["nullingrels", 0, "ptr", 0], ["rtlength", 8, "i32", 0]];
}

export class pullup_replace_vars_context extends Struct {
  root: PlannerInfo = null;
  /** tlist of subquery being pulled up */
  targetlist: List = null;
  /** RTE of subquery */
  target_rte: RangeTblEntry = null;
  result_relation: number = 0;
  relids: Bitmapset = null;
  nullinfo: nullingrel_info = null;
  /** -> outer query's hasSubLinks */
  outer_hasSubLinks: Arr<boolean> = null;
  /** varno of subquery */
  varno: number = 0;
  /** do we need certain outputs to be PHVs? */
  wrap_option: number = 0;
  /** cache for results with PHVs */
  rv_cache: Arr<Node> = null;
  $copy(s: any): void { this.root = s.root; this.targetlist = s.targetlist; this.target_rte = s.target_rte; this.result_relation = s.result_relation; this.relids = s.relids; this.nullinfo = s.nullinfo; this.outer_hasSubLinks = s.outer_hasSubLinks; this.varno = s.varno; this.wrap_option = s.wrap_option; this.rv_cache = s.rv_cache; }
  $clear(): void { this.root = null; this.targetlist = null; this.target_rte = null; this.result_relation = 0; this.relids = null; this.nullinfo = null; this.outer_hasSubLinks = null; this.varno = 0; this.wrap_option = 0; this.rv_cache = null; }
  static at(p: pullup_replace_vars_context, i: number): pullup_replace_vars_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["root", 0, "ptr", 0], ["targetlist", 8, "ptr", 0], ["target_rte", 16, "ptr", 0], ["result_relation", 24, "i32", 0], ["relids", 32, "ptr", 0], ["nullinfo", 40, "ptr", 0], ["outer_hasSubLinks", 48, "ptr", 0], ["varno", 56, "i32", 0], ["wrap_option", 60, "e32", 0], ["rv_cache", 64, "ptr", 0]];
}

export class reduce_outer_joins_pass1_state extends Struct {
  /** base relids within this subtree */
  relids: Bitmapset = null;
  /** does subtree contain outer join(s)? */
  contains_outer: boolean = false;
  nullable_rels: Bitmapset = null;
  /** List of states for subtree components */
  sub_states: List = null;
  $copy(s: any): void { this.relids = s.relids; this.contains_outer = s.contains_outer; this.nullable_rels = s.nullable_rels; this.sub_states = s.sub_states; }
  $clear(): void { this.relids = null; this.contains_outer = false; this.nullable_rels = null; this.sub_states = null; }
  static at(p: reduce_outer_joins_pass1_state, i: number): reduce_outer_joins_pass1_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["relids", 0, "ptr", 0], ["contains_outer", 8, "bool", 0], ["nullable_rels", 16, "ptr", 0], ["sub_states", 24, "ptr", 0]];
}

export class reduce_outer_joins_pass2_state extends Struct {
  /** OJ relids reduced to plain inner joins */
  inner_reduced: Bitmapset = null;
  /** List of partially reduced FULL joins */
  partial_reduced: List = null;
  /** OJ relids reduced to antijoins */
  anti_reduced: Bitmapset = null;
  $copy(s: any): void { this.inner_reduced = s.inner_reduced; this.partial_reduced = s.partial_reduced; this.anti_reduced = s.anti_reduced; }
  $clear(): void { this.inner_reduced = null; this.partial_reduced = null; this.anti_reduced = null; }
  static at(p: reduce_outer_joins_pass2_state, i: number): reduce_outer_joins_pass2_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["inner_reduced", 0, "ptr", 0], ["partial_reduced", 8, "ptr", 0], ["anti_reduced", 16, "ptr", 0]];
}

export class reduce_outer_joins_partial_state extends Struct {
  /** RT index of a formerly-FULL join */
  full_join_rti: number = 0;
  /** relids in its still-nullable side */
  unreduced_side: Bitmapset = null;
  $copy(s: any): void { this.full_join_rti = s.full_join_rti; this.unreduced_side = s.unreduced_side; }
  $clear(): void { this.full_join_rti = 0; this.unreduced_side = null; }
  static at(p: reduce_outer_joins_partial_state, i: number): reduce_outer_joins_partial_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["full_join_rti", 0, "i32", 0], ["unreduced_side", 8, "ptr", 0]];
}

export class find_dependent_phvs_context extends Struct {
  /** target relid, represented as a relid set */
  relids: Bitmapset = null;
  /** base RT indexes in query, NULL if no PHVs */
  baserels: Bitmapset = null;
  /** base RT indexes of target's sibling rels */
  siblingrels: Bitmapset = null;
  /** current nesting level */
  sublevels_up: number = 0;
  $copy(s: any): void { this.relids = s.relids; this.baserels = s.baserels; this.siblingrels = s.siblingrels; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.relids = null; this.baserels = null; this.siblingrels = null; this.sublevels_up = 0; }
  static at(p: find_dependent_phvs_context, i: number): find_dependent_phvs_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["relids", 0, "ptr", 0], ["baserels", 8, "ptr", 0], ["siblingrels", 16, "ptr", 0], ["sublevels_up", 24, "i32", 0]];
}

export class substitute_phv_relids_context extends Struct {
  varno: number = 0;
  sublevels_up: number = 0;
  subrelids: Bitmapset = null;
  $copy(s: any): void { this.varno = s.varno; this.sublevels_up = s.sublevels_up; this.subrelids = s.subrelids; }
  $clear(): void { this.varno = 0; this.sublevels_up = 0; this.subrelids = null; }
  static at(p: substitute_phv_relids_context, i: number): substitute_phv_relids_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["varno", 0, "i32", 0], ["sublevels_up", 4, "i32", 0], ["subrelids", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'prepjointree.c';

// For each leaf RTE, nullingrels[rti] is the set of relids of outer joins
// that potentially null that RTE.

// Length of range table (maximum index in nullingrels[])

// used only for assertion checks

// Options for wrapping an expression for identification purposes

// no expressions need to be wrapped

// all expressions need to be wrapped

// variable-free expressions need to be
// wrapped

// tlist of subquery being pulled up

// RTE of subquery

// the index of the result relation in the
// rewritten query

// relids within subquery, as numbered after
// pullup (set only if target_rte->lateral)

// per-RTE nullingrel info (set only if
// target_rte->lateral)

// -> outer query's hasSubLinks

// varno of subquery

// do we need certain outputs to be PHVs?

// cache for results with PHVs

// base relids within this subtree

// does subtree contain outer join(s)?

// base relids that are nullable within this
// subtree

// List of states for subtree components

// OJ relids reduced to plain inner joins

// List of partially reduced FULL joins

// OJ relids reduced to antijoins

// RT index of a formerly-FULL join

// relids in its still-nullable side

/**
 * transform_MERGE_to_join
 *   Replace a MERGE's jointree to also include the target relation.
 */
export function transform_MERGE_to_join(parse: Query): void {
  let joinrte: RangeTblEntry = null;
  let joinexpr: JoinExpr = null;
  let jointype: JoinType = 0;
  let joinrti: number = 0;
  let vars_: List = null;
  let rtr: RangeTblRef = null;
  let target: FromExpr = null;
  let source: Node = null;
  let sourcerti: number = 0;
  if (parse.commandType !== CMD_MERGE) {
    return;
  }
  // XXX probably bogus
  vars_ = null;
  const have_action = newArray(3, false);
  // Work out what kind of join is required.  If there any WHEN NOT MATCHED
  // BY SOURCE/TARGET actions, an outer join is required so that we process
  // all unmatched tuples from the source and/or target relations.
  // Otherwise, we can use an inner join.
  have_action[MERGE_WHEN_MATCHED] = false;
  have_action[MERGE_WHEN_NOT_MATCHED_BY_SOURCE] = false;
  have_action[MERGE_WHEN_NOT_MATCHED_BY_TARGET] = false;
  {
    let action: MergeAction = null;
    let action__outerloop: MergeAction = intPtr(1);
    for (; action__outerloop; action__outerloop = null) {
      for (let action__state = { l: parse.mergeActionList, i: 0 } as ForEachState; action__state.l !== null && action__state.i < action__state.l.length && (action = ListCell.at(action__state.l.elements, action__state.i).ptr_value, true); action__state.i++) {
        if (action.commandType !== CMD_NOTHING) {
          have_action[action.matchKind] = true;
        }
      }
    }
  }
  if (have_action[MERGE_WHEN_NOT_MATCHED_BY_SOURCE] && have_action[MERGE_WHEN_NOT_MATCHED_BY_TARGET]) {
    jointype = JOIN_FULL;
  } else if (have_action[MERGE_WHEN_NOT_MATCHED_BY_SOURCE]) {
    jointype = JOIN_LEFT;
  } else if (have_action[MERGE_WHEN_NOT_MATCHED_BY_TARGET]) {
    jointype = JOIN_RIGHT;
  } else {
    jointype = JOIN_INNER;
  }
  // Manufacture a join RTE to use.
  joinrte = makeNode(RangeTblEntry, T_RangeTblEntry);
  joinrte.rtekind = RTE_JOIN;
  joinrte.jointype = jointype;
  joinrte.joinmergedcols = 0;
  joinrte.joinaliasvars = vars_;
  joinrte.joinleftcols = null; // MERGE does not allow JOIN USING
  joinrte.joinrightcols = null; // ditto
  joinrte.join_using_alias = null;
  joinrte.alias = null;
  joinrte.eref = makeAlias($("*MERGE*"), null);
  joinrte.lateral = false;
  joinrte.inh = false;
  joinrte.inFromCl = true;
  // Add completed RTE to pstate's range table list, so that we know its
  // index.
  parse.rtable = lappend(parse.rtable, joinrte);
  joinrti = list_length(parse.rtable);
  // Create a JOIN between the target and the source relation.
  //
  // Here the target is identified by parse->mergeTargetRelation.  For a
  // regular table, this will equal parse->resultRelation, but for a
  // trigger-updatable view, it will be the expanded view subquery that we
  // need to pull data from.
  //
  // The source relation is in parse->jointree->fromlist, but any quals in
  // parse->jointree->quals are restrictions on the target relation (if the
  // target relation is an auto-updatable view).
  // target rel, with any quals
  rtr = makeNode(RangeTblRef, T_RangeTblRef);
  rtr.rtindex = parse.mergeTargetRelation;
  target = makeFromExpr(list_make1_impl(T_List, list_make_ptr_cell(rtr)), parse.jointree.quals);
  // source rel (expect exactly one -- see transformMergeStmt())
  source = list_nth_cell(parse.jointree.fromlist, 0).ptr_value;
  // index of source rel (expect either a RangeTblRef or a JoinExpr -- see
  // transformFromClauseItem()).
  if (source.type === T_RangeTblRef) {
    sourcerti = (source as any as RangeTblRef).rtindex;
  } else if (source.type === T_JoinExpr) {
    sourcerti = (source as any as JoinExpr).rtindex;
  } else {
    throw elog(21, $c, 298, 'transform_MERGE_to_join')("unrecognized source node type: %d", source.type | 0);
    sourcerti = 0; // keep compiler quiet
  }
  // Join the source and target
  joinexpr = makeNode(JoinExpr, T_JoinExpr);
  joinexpr.jointype = jointype;
  joinexpr.isNatural = false;
  joinexpr.larg = target as any as Node;
  joinexpr.rarg = source;
  joinexpr.usingClause = null;
  joinexpr.join_using_alias = null;
  joinexpr.quals = parse.mergeJoinCondition;
  joinexpr.alias = null;
  joinexpr.rtindex = joinrti;
  // Make the new join be the sole entry in the query's jointree
  parse.jointree.fromlist = list_make1_impl(T_List, list_make_ptr_cell(joinexpr));
  parse.jointree.quals = null;
  // If necessary, mark parse->targetlist entries that refer to the target
  // as nullable by the join.  Normally the targetlist will be empty for a
  // MERGE, but if the target is a trigger-updatable view, it will contain a
  // whole-row Var referring to the expanded view query.
  if (parse.targetList !== null && (jointype === JOIN_RIGHT || jointype === JOIN_FULL)) {
    parse.targetList = add_nulling_relids(parse.targetList as any as Node, bms_make_singleton(parse.mergeTargetRelation), bms_make_singleton(joinrti)) as any as List;
  }
  // If the source relation is on the outer side of the join, mark any
  // source relation Vars in the join condition, actions, and RETURNING list
  // as nullable by the join.  These Vars will be added to the targetlist by
  // preprocess_targetlist(), so it's important to mark them correctly here.
  //
  // It might seem that this is not necessary for Vars in the join
  // condition, since it is inside the join, but it is also needed above the
  // join (in the ModifyTable node) to distinguish between the MATCHED and
  // NOT MATCHED BY SOURCE cases -- see ExecMergeMatched().  Note that this
  // creates a modified copy of the join condition, for use above the join,
  // without modifying the original join condition, inside the join.
  if (jointype === JOIN_LEFT || jointype === JOIN_FULL) {
    let sourcerelids: Bitmapset = null;
    // If the source relation is a join, we must mark any Vars referring
    // to relations under the join as well as the join relation itself.
    sourcerelids = get_relids_in_jointree(source, true, true);
    parse.mergeJoinCondition = add_nulling_relids(parse.mergeJoinCondition, sourcerelids, bms_make_singleton(joinrti));
    {
      let action: MergeAction = null;
      let action__outerloop: MergeAction = intPtr(1);
      for (; action__outerloop; action__outerloop = null) {
        for (let action__state = { l: parse.mergeActionList, i: 0 } as ForEachState; action__state.l !== null && action__state.i < action__state.l.length && (action = ListCell.at(action__state.l.elements, action__state.i).ptr_value, true); action__state.i++) {
          action.qual = add_nulling_relids(action.qual, sourcerelids, bms_make_singleton(joinrti));
          action.targetList = add_nulling_relids(action.targetList as any as Node, sourcerelids, bms_make_singleton(joinrti)) as any as List;
        }
      }
    }
    parse.returningList = add_nulling_relids(parse.returningList as any as Node, sourcerelids, bms_make_singleton(joinrti)) as any as List;
  }
  // If there are any WHEN NOT MATCHED BY SOURCE actions, the executor will
  // use the join condition to distinguish between MATCHED and NOT MATCHED
  // BY SOURCE cases.  Otherwise, it's no longer needed, and we set it to
  // NULL, saving cycles during planning and execution.
  //
  // We need to be careful though: the executor evaluates this condition
  // using the output of the join subplan node, which nulls the output from
  // the source relation when the join condition doesn't match.  That risks
  // producing incorrect results when rechecking using a "non-strict" join
  // condition, such as "src.col IS NOT DISTINCT FROM tgt.col".  To guard
  // against that, we add an additional "src IS NOT NULL" check to the join
  // condition, so that it does the right thing when performing a recheck
  // based on the output of the join subplan.
  if (have_action[MERGE_WHEN_NOT_MATCHED_BY_SOURCE]) {
    let var_: Var = null;
    let ntest: NullTest = null;
    // source wholerow Var (nullable by the new join)
    var_ = makeWholeRowVar(list_nth(parse.rtable, sourcerti - 1), sourcerti, 0, false);
    var_.varnullingrels = bms_make_singleton(joinrti);
    // "src IS NOT NULL" check
    ntest = makeNode(NullTest, T_NullTest);
    ntest.arg = var_;
    ntest.nulltesttype = IS_NOT_NULL;
    ntest.argisrow = false;
    ntest.location = -1;
    // combine it with the original join condition
    parse.mergeJoinCondition = make_and_qual(ntest as any as Node, parse.mergeJoinCondition);
  } else {
    parse.mergeJoinCondition = null; // join condition not needed
  }
}

/**
 * preprocess_relation_rtes
 *   Do the preprocessing work for any relation RTEs in the FROM clause.
 *
 * This scans the rangetable for relation RTEs and retrieves the necessary
 * catalog information for each relation.  Using this information, it clears
 * the inh flag for any relation that has no children, collects not-null
 * attribute numbers for any relation that has column not-null constraints, and
 * expands virtual generated columns for any relation that contains them.
 *
 * Note that expanding virtual generated columns may cause the query tree to
 * have new copies of rangetable entries.  Therefore, we have to use list_nth
 * instead of foreach when iterating over the query's rangetable.
 *
 * Returns a modified copy of the query tree, if any relations with virtual
 * generated columns are present.
 */
export function preprocess_relation_rtes(root: PlannerInfo): Query {
  let parse: Query = root.parse;
  let rtable_size: number = 0;
  let rt_index: number = 0;
  rtable_size = list_length(parse.rtable);
  for (rt_index = 0; rt_index < rtable_size; rt_index++) {
    const rte: RangeTblEntry = list_nth(parse.rtable, rt_index + 1 - 1);
    let relation: RelationData = null;
    // We only care about relation RTEs.
    if (rte.rtekind !== RTE_RELATION) {
      continue;
    }
    // We need not lock the relation since it was already locked by the
    // rewriter.
    relation = table_open(rte.relid, NoLock);
    // Check to see if the relation actually has any children; if not,
    // clear the inh flag so we can treat it as a plain base relation.
    //
    // Note: this could give a false-positive result, if the rel once had
    // children but no longer does.  We used to be able to clear rte->inh
    // later on when we discovered that, but no more; we have to handle
    // such cases as full-fledged inheritance.
    if (rte.inh) {
      rte.inh = relation.rd_rel.relhassubclass;
    }
    // Check to see if the relation has any column not-null constraints;
    // if so, retrieve the constraint information and store it in a
    // relation OID based hash table.
    get_relation_notnullatts(root, relation);
    // Check to see if the relation has any virtual generated columns; if
    // so, replace all Var nodes in the query that reference these columns
    // with the generation expressions.
    parse = expand_virtual_generated_columns(root, parse, rte, rt_index + 1, relation);
    table_close(relation, NoLock);
  }
  return parse;
}

/**
 * expand_virtual_generated_columns
 *   Expand virtual generated columns for the given relation.
 *
 * This checks whether the given relation has any virtual generated columns,
 * and if so, replaces all Var nodes in the query that reference those columns
 * with their generation expressions.
 *
 * Returns a modified copy of the query tree if the relation contains virtual
 * generated columns.
 */
export function expand_virtual_generated_columns(root: PlannerInfo, parse: Query, rte: RangeTblEntry, rt_index: number, relation: RelationData): Query {
  let tupdesc: TupleDescData = null;
  // Only normal relations can have virtual generated columns
  tupdesc = relation.rd_att;
  if (tupdesc.constr !== null && tupdesc.constr.has_generated_virtual) {
    let tlist: List = null;
    let save_exclRelTlist: List = null;
    for (let i: number = 0; i < tupdesc.natts; i++) {
      const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
      let tle: TargetEntry = null;
      if (attr.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
        let defexpr: Node = null;
        defexpr = build_generation_expression(relation, i + 1);
        ChangeVarNodes(defexpr, 1, rt_index, 0);
        tle = makeTargetEntry(defexpr as any as Expr, toInt16(i + 1), null, false);
        tlist = lappend(tlist, tle);
      } else {
        let var_: Var = null;
        var_ = makeVar(rt_index, toInt16(i + 1), attr.atttypid, attr.atttypmod, attr.attcollation, 0);
        tle = makeTargetEntry(var_, toInt16(i + 1), null, false);
        tlist = lappend(tlist, tle);
      }
    }
    const rvcontext = new pullup_replace_vars_context();
    // The relation's targetlist items are now in the appropriate form to
    // insert into the query, except that we may need to wrap them in
    // PlaceHolderVars.  Set up required context data for
    // pullup_replace_vars.
    rvcontext.root = root;
    rvcontext.targetlist = tlist;
    rvcontext.target_rte = rte;
    rvcontext.result_relation = parse.resultRelation;
    // won't need these values
    rvcontext.relids = null;
    rvcontext.nullinfo = null;
    // pass NULL for outer_hasSubLinks
    rvcontext.outer_hasSubLinks = null;
    rvcontext.varno = rt_index;
    // this flag will be set below, if needed
    rvcontext.wrap_option = REPLACE_WRAP_NONE;
    // initialize cache array with indexes 0 .. length(tlist)
    rvcontext.rv_cache = newArray(list_length(tlist) + 1, null);
    // If the query uses grouping sets, we need a PlaceHolderVar for each
    // expression of the relation's targetlist items.  (See comments in
    // pull_up_simple_subquery().)
    if (parse.groupingSets) {
      rvcontext.wrap_option = REPLACE_WRAP_ALL;
    }
    // Apply pullup variable replacement throughout the query tree.
    //
    // We intentionally do not touch the EXCLUDED pseudo-relation's
    // targetlist here.  Various places in the planner assume that it
    // contains only Vars, and we want that to remain the case.  More
    // importantly, we don't want setrefs.c to turn any expanded
    // EXCLUDED.virtual_column expressions in other parts of the query
    // back into Vars referencing the original virtual column, which
    // set_plan_refs() would do if exclRelTlist contained matching
    // expressions.
    if (parse.onConflict) {
      save_exclRelTlist = parse.onConflict.exclRelTlist;
      parse.onConflict.exclRelTlist = null;
    }
    parse = pullup_replace_vars(parse as any as Node, rvcontext) as any as Query;
    if (parse.onConflict) {
      parse.onConflict.exclRelTlist = save_exclRelTlist;
    }
  }
  return parse;
}

/**
 * replace_empty_jointree
 *   If the Query's jointree is empty, replace it with a dummy RTE_RESULT
 *   relation.
 *
 * By doing this, we can avoid a bunch of corner cases that formerly existed
 * for SELECTs with omitted FROM clauses.  An example is that a subquery
 * with empty jointree previously could not be pulled up, because that would
 * have resulted in an empty relid set, making the subquery not uniquely
 * identifiable for join or PlaceHolderVar processing.
 *
 * Unlike most other functions in this file, this function doesn't recurse;
 * we rely on other processing to invoke it on sub-queries at suitable times.
 */
export function replace_empty_jointree(parse: Query): void {
  let rte: RangeTblEntry = null;
  let rti: Index = 0;
  let rtr: RangeTblRef = null;
  // Nothing to do if jointree is already nonempty
  if (parse.jointree.fromlist !== null) {
    return;
  }
  // We mustn't change it in the top level of a setop tree, either
  if (parse.setOperations) {
    return;
  }
  // Create suitable RTE
  rte = makeNode(RangeTblEntry, T_RangeTblEntry);
  rte.rtekind = RTE_RESULT;
  rte.eref = makeAlias($("*RESULT*"), null);
  // Add it to rangetable
  parse.rtable = lappend(parse.rtable, rte);
  rti = list_length(parse.rtable) >>> 0;
  // And jam a reference into the jointree
  rtr = makeNode(RangeTblRef, T_RangeTblRef);
  rtr.rtindex = rti | 0;
  parse.jointree.fromlist = list_make1_impl(T_List, list_make_ptr_cell(rtr));
}

/**
 * pull_up_sublinks
 *   Attempt to pull up ANY and EXISTS SubLinks to be treated as
 *   semijoins or anti-semijoins.
 *
 * A clause "foo op ANY (sub-SELECT)" can be processed by pulling the
 * sub-SELECT up to become a rangetable entry and treating the implied
 * comparisons as quals of a semijoin.  However, this optimization *only*
 * works at the top level of WHERE or a JOIN/ON clause, because we cannot
 * distinguish whether the ANY ought to return FALSE or NULL in cases
 * involving NULL inputs.  Also, in an outer join's ON clause we can only
 * do this if the sublink is degenerate (ie, references only the nullable
 * side of the join).  In that case it is legal to push the semijoin
 * down into the nullable side of the join.  If the sublink references any
 * nonnullable-side variables then it would have to be evaluated as part
 * of the outer join, which makes things way too complicated.
 *
 * Under similar conditions, EXISTS and NOT EXISTS clauses can be handled
 * by pulling up the sub-SELECT and creating a semijoin or anti-semijoin.
 *
 * This routine searches for such clauses and does the necessary parsetree
 * transformations if any are found.
 *
 * This routine has to run before preprocess_expression(), so the quals
 * clauses are not yet reduced to implicit-AND format, and are not guaranteed
 * to be AND/OR-flat either.  That means we need to recursively search through
 * explicit AND clauses.  We stop as soon as we hit a non-AND item.
 */
export function pull_up_sublinks(root: PlannerInfo): void {
  let jtnode: Node = null;
  const relids = [null] as Arr<Bitmapset>;
  // Begin recursion through the jointree
  jtnode = pull_up_sublinks_jointree_recurse(root, root.parse.jointree as any as Node, relids);
  // root->parse->jointree must always be a FromExpr, so insert a dummy one
  // if we got a bare RangeTblRef or JoinExpr out of the recursion.
  if (jtnode.type === T_FromExpr) {
    root.parse.jointree = jtnode as any as FromExpr;
  } else {
    root.parse.jointree = makeFromExpr(list_make1_impl(T_List, list_make_ptr_cell(jtnode)), null);
  }
}

/**
 * Recurse through jointree nodes for pull_up_sublinks()
 *
 * In addition to returning the possibly-modified jointree node, we return
 * a relids set of the contained rels into *relids.
 */
export function pull_up_sublinks_jointree_recurse(root: PlannerInfo, jtnode: Node, relids: Arr<Bitmapset>): Node {
  // Since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (jtnode === null) {
    relids[0] = null;
  } else if (jtnode.type === T_RangeTblRef) {
    const varno: number = (jtnode as any as RangeTblRef).rtindex;
    relids[0] = bms_make_singleton(varno);
    // jtnode is returned unmodified
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let newfromlist: List = null;
    let frelids: Bitmapset = null;
    let newf: FromExpr = null;
    const jtlink = [null] as Arr<Node>;
    let l: ListCell = null;
    // First, recurse to process children and collect their relids
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      let newchild: Node = null;
      const childrelids = [null] as Arr<Bitmapset>;
      newchild = pull_up_sublinks_jointree_recurse(root, l.ptr_value, childrelids);
      newfromlist = lappend(newfromlist, newchild);
      frelids = bms_join(frelids, childrelids[0]);
    }
    // Build the replacement FromExpr; no quals yet
    newf = makeFromExpr(newfromlist, null);
    // Set up a link representing the rebuilt jointree
    jtlink[0] = newf as any as Node;
    // Now process qual --- all children are available for use
    newf.quals = pull_up_sublinks_qual_recurse(root, f.quals, jtlink, frelids, null, null);
    // Note that the result will be either newf, or a stack of JoinExprs
    // with newf at the base.  We rely on subsequent optimization steps to
    // flatten this and rearrange the joins as needed.
    //
    // Although we could include the pulled-up subqueries in the returned
    // relids, there's no need since upper quals couldn't refer to their
    // outputs anyway.
    relids[0] = frelids;
    jtnode = jtlink[0];
  } else if (jtnode.type === T_JoinExpr) {
    let j: JoinExpr = null;
    const leftrelids = [null] as Arr<Bitmapset>;
    const rightrelids = [null] as Arr<Bitmapset>;
    const jtlink = [null] as Arr<Node>;
    // Make a modifiable copy of join node, but don't bother copying its
    // subnodes (yet).
    j = new JoinExpr();
    copyAs(j, "obj", jtnode, "obj", JoinExpr.$size);
    jtlink[0] = j as any as Node;
    // Recurse to process children and collect their relids
    j.larg = pull_up_sublinks_jointree_recurse(root, j.larg, leftrelids);
    j.rarg = pull_up_sublinks_jointree_recurse(root, j.rarg, rightrelids);
    // Now process qual, showing appropriate child relids as available,
    // and attach any pulled-up jointree items at the right place. In the
    // inner-join case we put new JoinExprs above the existing one (much
    // as for a FromExpr-style join).  In outer-join cases the new
    // JoinExprs must go into the nullable side of the outer join. The
    // point of the available_rels machinations is to ensure that we only
    // pull up quals for which that's okay.
    //
    // We don't expect to see any pre-existing JOIN_SEMI, JOIN_ANTI,
    // JOIN_RIGHT_SEMI, or JOIN_RIGHT_ANTI jointypes here.
    switch (j.jointype) {
      case JOIN_INNER:
        j.quals = pull_up_sublinks_qual_recurse(root, j.quals, jtlink, bms_union(leftrelids[0], rightrelids[0]), null, null);
        break;
      case JOIN_LEFT:
        j.quals = pull_up_sublinks_qual_recurse(root, j.quals, j.rarg$, rightrelids[0], null, null);
        break;
      case JOIN_FULL:
        // can't do anything with full-join quals
        break;
      case JOIN_RIGHT:
        j.quals = pull_up_sublinks_qual_recurse(root, j.quals, j.larg$, leftrelids[0], null, null);
        break;
      default:
        throw elog(21, $c, 830, 'pull_up_sublinks_jointree_recurse')("unrecognized join type: %d", j.jointype | 0);
        break;
    }
    // Although we could include the pulled-up subqueries in the returned
    // relids, there's no need since upper quals couldn't refer to their
    // outputs anyway.  But we *do* need to include the join's own rtindex
    // because we haven't yet collapsed join alias variables, so upper
    // levels would mistakenly think they couldn't use references to this
    // join.
    relids[0] = bms_join(leftrelids[0], rightrelids[0]);
    if (j.rtindex) {
      relids[0] = bms_add_member(relids[0], j.rtindex);
    }
    jtnode = jtlink[0];
  } else {
    throw elog(21, $c, 849, 'pull_up_sublinks_jointree_recurse')("unrecognized node type: %d", jtnode.type | 0);
  }
  return jtnode;
}

/**
 * Recurse through top-level qual nodes for pull_up_sublinks()
 *
 * jtlink1 points to the link in the jointree where any new JoinExprs should
 * be inserted if they reference available_rels1 (i.e., available_rels1
 * denotes the relations present underneath jtlink1).  Optionally, jtlink2 can
 * point to a second link where new JoinExprs should be inserted if they
 * reference available_rels2 (pass NULL for both those arguments if not used).
 * Note that SubLinks referencing both sets of variables cannot be optimized.
 * If we find multiple pull-up-able SubLinks, they'll get stacked onto jtlink1
 * and/or jtlink2 in the order we encounter them.  We rely on subsequent
 * optimization to rearrange the stack if appropriate.
 *
 * Returns the replacement qual node, or NULL if the qual should be removed.
 */
export function pull_up_sublinks_qual_recurse(root: PlannerInfo, node: Node, jtlink1: Arr<Node>, available_rels1: Bitmapset, jtlink2: Arr<Node>, available_rels2: Bitmapset): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_SubLink) {
    const sublink: SubLink = node as any as SubLink;
    let j: JoinExpr = null;
    const child_rels = [null] as Arr<Bitmapset>;
    // Is it a convertible ANY or EXISTS clause?
    if (sublink.subLinkType === ANY_SUBLINK) {
      let saop: ScalarArrayOpExpr = null;
      if ((saop = convert_VALUES_to_ANY(root, sublink.testexpr, sublink.subselect as any as Query)) !== null) {
        // The VALUES sequence was simplified.  Nothing more to do
        // here.
        return saop as any as Node;
      }
      if ((j = convert_ANY_sublink_to_join(root, sublink, false, available_rels1)) !== null) {
        // Yes; insert the new join node into the join tree
        j.larg = jtlink1[0];
        jtlink1[0] = j as any as Node;
        // Recursively process pulled-up jointree nodes
        j.rarg = pull_up_sublinks_jointree_recurse(root, j.rarg, child_rels);
        // Now recursively process the pulled-up quals.  Any inserted
        // joins can get stacked onto either j->larg or j->rarg,
        // depending on which rels they reference.
        j.quals = pull_up_sublinks_qual_recurse(root, j.quals, j.larg$, available_rels1, j.rarg$, child_rels[0]);
        // Return NULL representing constant TRUE
        return null;
      }
      if (available_rels2 !== null && (j = convert_ANY_sublink_to_join(root, sublink, false, available_rels2)) !== null) {
        // Yes; insert the new join node into the join tree
        j.larg = jtlink2[0];
        jtlink2[0] = j as any as Node;
        // Recursively process pulled-up jointree nodes
        j.rarg = pull_up_sublinks_jointree_recurse(root, j.rarg, child_rels);
        // Now recursively process the pulled-up quals.  Any inserted
        // joins can get stacked onto either j->larg or j->rarg,
        // depending on which rels they reference.
        j.quals = pull_up_sublinks_qual_recurse(root, j.quals, j.larg$, available_rels2, j.rarg$, child_rels[0]);
        // Return NULL representing constant TRUE
        return null;
      }
    } else if (sublink.subLinkType === EXISTS_SUBLINK) {
      if ((j = convert_EXISTS_sublink_to_join(root, sublink, false, available_rels1)) !== null) {
        // Yes; insert the new join node into the join tree
        j.larg = jtlink1[0];
        jtlink1[0] = j as any as Node;
        // Recursively process pulled-up jointree nodes
        j.rarg = pull_up_sublinks_jointree_recurse(root, j.rarg, child_rels);
        // Now recursively process the pulled-up quals.  Any inserted
        // joins can get stacked onto either j->larg or j->rarg,
        // depending on which rels they reference.
        j.quals = pull_up_sublinks_qual_recurse(root, j.quals, j.larg$, available_rels1, j.rarg$, child_rels[0]);
        // Return NULL representing constant TRUE
        return null;
      }
      if (available_rels2 !== null && (j = convert_EXISTS_sublink_to_join(root, sublink, false, available_rels2)) !== null) {
        // Yes; insert the new join node into the join tree
        j.larg = jtlink2[0];
        jtlink2[0] = j as any as Node;
        // Recursively process pulled-up jointree nodes
        j.rarg = pull_up_sublinks_jointree_recurse(root, j.rarg, child_rels);
        // Now recursively process the pulled-up quals.  Any inserted
        // joins can get stacked onto either j->larg or j->rarg,
        // depending on which rels they reference.
        j.quals = pull_up_sublinks_qual_recurse(root, j.quals, j.larg$, available_rels2, j.rarg$, child_rels[0]);
        // Return NULL representing constant TRUE
        return null;
      }
    }
    // Else return it unmodified
    return node;
  }
  if (is_notclause(node)) {
    // If the immediate argument of NOT is ANY or EXISTS, try to convert
    const sublink: SubLink = get_notclausearg(node as any as Expr) as any as SubLink;
    let j: JoinExpr = null;
    const child_rels = [null] as Arr<Bitmapset>;
    if (sublink !== null && (sublink as any as Node).type === T_SubLink) {
      if (sublink.subLinkType === ANY_SUBLINK) {
        if ((j = convert_ANY_sublink_to_join(root, sublink, true, available_rels1)) !== null) {
          // Yes; insert the new join node into the join tree
          j.larg = jtlink1[0];
          jtlink1[0] = j as any as Node;
          // Recursively process pulled-up jointree nodes
          j.rarg = pull_up_sublinks_jointree_recurse(root, j.rarg, child_rels);
          // Now recursively process the pulled-up quals.  Because
          // we are underneath a NOT, we can't pull up sublinks that
          // reference the left-hand stuff, but it's still okay to
          // pull up sublinks referencing j->rarg.
          j.quals = pull_up_sublinks_qual_recurse(root, j.quals, j.rarg$, child_rels[0], null, null);
          // Return NULL representing constant TRUE
          return null;
        }
        if (available_rels2 !== null && (j = convert_ANY_sublink_to_join(root, sublink, true, available_rels2)) !== null) {
          // Yes; insert the new join node into the join tree
          j.larg = jtlink2[0];
          jtlink2[0] = j as any as Node;
          // Recursively process pulled-up jointree nodes
          j.rarg = pull_up_sublinks_jointree_recurse(root, j.rarg, child_rels);
          // Now recursively process the pulled-up quals.  Because
          // we are underneath a NOT, we can't pull up sublinks that
          // reference the left-hand stuff, but it's still okay to
          // pull up sublinks referencing j->rarg.
          j.quals = pull_up_sublinks_qual_recurse(root, j.quals, j.rarg$, child_rels[0], null, null);
          // Return NULL representing constant TRUE
          return null;
        }
      } else if (sublink.subLinkType === EXISTS_SUBLINK) {
        if ((j = convert_EXISTS_sublink_to_join(root, sublink, true, available_rels1)) !== null) {
          // Yes; insert the new join node into the join tree
          j.larg = jtlink1[0];
          jtlink1[0] = j as any as Node;
          // Recursively process pulled-up jointree nodes
          j.rarg = pull_up_sublinks_jointree_recurse(root, j.rarg, child_rels);
          // Now recursively process the pulled-up quals.  Because
          // we are underneath a NOT, we can't pull up sublinks that
          // reference the left-hand stuff, but it's still okay to
          // pull up sublinks referencing j->rarg.
          j.quals = pull_up_sublinks_qual_recurse(root, j.quals, j.rarg$, child_rels[0], null, null);
          // Return NULL representing constant TRUE
          return null;
        }
        if (available_rels2 !== null && (j = convert_EXISTS_sublink_to_join(root, sublink, true, available_rels2)) !== null) {
          // Yes; insert the new join node into the join tree
          j.larg = jtlink2[0];
          jtlink2[0] = j as any as Node;
          // Recursively process pulled-up jointree nodes
          j.rarg = pull_up_sublinks_jointree_recurse(root, j.rarg, child_rels);
          // Now recursively process the pulled-up quals.  Because
          // we are underneath a NOT, we can't pull up sublinks that
          // reference the left-hand stuff, but it's still okay to
          // pull up sublinks referencing j->rarg.
          j.quals = pull_up_sublinks_qual_recurse(root, j.quals, j.rarg$, child_rels[0], null, null);
          // Return NULL representing constant TRUE
          return null;
        }
      }
    }
    // Else return it unmodified
    return node;
  }
  if (is_andclause(node)) {
    // Recurse into AND clause
    let newclauses: List = null;
    let l: ListCell = null;
    for (let l__state = { l: (node as any as BoolExpr).args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const oldclause: Node = l.ptr_value;
      let newclause: Node = null;
      newclause = pull_up_sublinks_qual_recurse(root, oldclause, jtlink1, available_rels1, jtlink2, available_rels2);
      if (newclause) {
        newclauses = lappend(newclauses, newclause);
      }
    }
    // We might have got back fewer clauses than we started with
    if (newclauses === null) {
      return null;
    } else if (list_length(newclauses) === 1) {
      return list_nth_cell(newclauses, 0).ptr_value;
    } else {
      return make_andclause(newclauses) as any as Node;
    }
  }
  // Stop if not an AND
  return node;
}

/**
 * preprocess_function_rtes
 *   Constant-simplify any FUNCTION RTEs in the FROM clause, and then
 *   attempt to "inline" any that can be converted to simple subqueries.
 *
 * If an RTE_FUNCTION rtable entry invokes a set-returning SQL function that
 * contains just a simple SELECT, we can convert the rtable entry to an
 * RTE_SUBQUERY entry exposing the SELECT directly.  Other sorts of functions
 * are also inline-able if they have a support function that can generate
 * the replacement sub-Query.  This is especially useful if the subquery can
 * then be "pulled up" for further optimization, but we do it even if not,
 * to reduce executor overhead.
 *
 * This has to be done before we have started to do any optimization of
 * subqueries, else any such steps wouldn't get applied to subqueries
 * obtained via inlining.  However, we do it after pull_up_sublinks
 * so that we can inline any functions used in SubLink subselects.
 *
 * The reason for applying const-simplification at this stage is that
 * (a) we'd need to do it anyway to inline a SRF, and (b) by doing it now,
 * we can be sure that pull_up_constant_function() will see constants
 * if there are constants to be seen.  This approach also guarantees
 * that every FUNCTION RTE has been const-simplified, allowing planner.c's
 * preprocess_expression() to skip doing it again.
 *
 * Like most of the planner, this feels free to scribble on its input data
 * structure.
 */
export function preprocess_function_rtes(root: PlannerInfo): void {
  let rt: ListCell = null;
  for (let rt__state = { l: root.parse.rtable, i: 0 } as ForEachState; rt__state.l !== null && rt__state.i < rt__state.l.length ? (rt = ListCell.at(rt__state.l.elements, rt__state.i), 1) : (rt = null, 0); rt__state.i++) {
    const rte: RangeTblEntry = rt.ptr_value;
    if (rte.rtekind === RTE_FUNCTION) {
      let funcquery: Query = null;
      // Apply const-simplification
      rte.functions = eval_const_expressions(root, rte.functions as any as Node) as any as List;
      // Check safety of expansion, and expand if possible
      funcquery = inline_function_in_from(root, rte);
      if (funcquery) {
        // Successful expansion, convert the RTE to a subquery
        rte.rtekind = RTE_SUBQUERY;
        rte.subquery = funcquery;
        rte.security_barrier = false;
        // Clear fields that should not be set in a subquery RTE.
        // However, we leave rte->functions filled in for the moment,
        // in case makeWholeRowVar needs to consult it.  We'll clear
        // it in setrefs.c (see add_rte_to_flat_rtable) so that this
        // abuse of the data structure doesn't escape the planner.
        rte.funcordinality = false;
      }
    }
  }
}

/**
 * pull_up_subqueries
 *   Look for subqueries in the rangetable that can be pulled up into
 *   the parent query.  If the subquery has no special features like
 *   grouping/aggregation then we can merge it into the parent's jointree.
 *   Also, subqueries that are simple UNION ALL structures can be
 *   converted into "append relations".
 */
export function pull_up_subqueries(root: PlannerInfo): void {
  // Top level of jointree must always be a FromExpr
  // Recursion starts with no containing join nor appendrel
  root.parse.jointree = pull_up_subqueries_recurse(root, root.parse.jointree as any as Node, null, null) as any as FromExpr;
  // We should still have a FromExpr
}

/**
 * pull_up_subqueries_recurse
 *   Recursive guts of pull_up_subqueries.
 *
 * This recursively processes the jointree and returns a modified jointree.
 *
 * If this jointree node is within either side of an outer join, then
 * lowest_outer_join references the lowest such JoinExpr node; otherwise
 * it is NULL.  We use this to constrain the effects of LATERAL subqueries.
 *
 * If we are looking at a member subquery of an append relation,
 * containing_appendrel describes that relation; else it is NULL.
 * This forces use of the PlaceHolderVar mechanism for all non-Var targetlist
 * items, and puts some additional restrictions on what can be pulled up.
 *
 * A tricky aspect of this code is that if we pull up a subquery we have
 * to replace Vars that reference the subquery's outputs throughout the
 * parent query, including quals attached to jointree nodes above the one
 * we are currently processing!  We handle this by being careful to maintain
 * validity of the jointree structure while recursing, in the following sense:
 * whenever we recurse, all qual expressions in the tree must be reachable
 * from the top level, in case the recursive call needs to modify them.
 *
 * Notice also that we can't turn pullup_replace_vars loose on the whole
 * jointree, because it'd return a mutated copy of the tree; we have to
 * invoke it just on the quals, instead.  This behavior is what makes it
 * reasonable to pass lowest_outer_join as a pointer rather than some
 * more-indirect way of identifying the lowest OJ.  Likewise, we don't
 * replace append_rel_list members but only their substructure, so the
 * containing_appendrel reference is safe to use.
 */
export function pull_up_subqueries_recurse(root: PlannerInfo, jtnode: Node, lowest_outer_join: JoinExpr, containing_appendrel: AppendRelInfo): Node {
  // Since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  // Also, since it's a bit expensive, let's check for query cancel.
  CHECK_FOR_INTERRUPTS();
  if (jtnode.type === T_RangeTblRef) {
    const varno: number = (jtnode as any as RangeTblRef).rtindex;
    const rte: RangeTblEntry = list_nth(root.parse.rtable, varno - 1);
    // Is this a subquery RTE, and if so, is the subquery simple enough to
    // pull up?
    //
    // If we are looking at an append-relation member, we can't pull it up
    // unless is_safe_append_member says so.
    if (rte.rtekind === RTE_SUBQUERY && is_simple_subquery(root, rte.subquery, rte, lowest_outer_join) && (containing_appendrel === null || is_safe_append_member(rte.subquery))) {
      return pull_up_simple_subquery(root, jtnode, rte, lowest_outer_join, containing_appendrel);
    }
    // Alternatively, is it a simple UNION ALL subquery?  If so, flatten
    // into an "append relation".
    //
    // It's safe to do this regardless of whether this query is itself an
    // appendrel member.  (If you're thinking we should try to flatten the
    // two levels of appendrel together, you're right; but we handle that
    // in set_append_rel_pathlist, not here.)
    if (rte.rtekind === RTE_SUBQUERY && is_simple_union_all(rte.subquery)) {
      return pull_up_simple_union_all(root, jtnode, rte);
    }
    // Or perhaps it's a simple VALUES RTE?
    //
    // We don't allow VALUES pullup below an outer join nor into an
    // appendrel (such cases are impossible anyway at the moment).
    if (rte.rtekind === RTE_VALUES && lowest_outer_join === null && containing_appendrel === null && is_simple_values(root, rte)) {
      return pull_up_simple_values(root, jtnode, rte);
    }
    // Or perhaps it's a FUNCTION RTE that we could inline?
    if (rte.rtekind === RTE_FUNCTION) {
      return pull_up_constant_function(root, jtnode, rte, containing_appendrel);
    }
    // Otherwise, do nothing at this node.
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    // Recursively transform all the child nodes
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      l.ptr_value = pull_up_subqueries_recurse(root, l.ptr_value, lowest_outer_join, null);
    }
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    // Recurse, being careful to tell myself when inside outer join
    switch (j.jointype) {
      case JOIN_INNER:
        j.larg = pull_up_subqueries_recurse(root, j.larg, lowest_outer_join, null);
        j.rarg = pull_up_subqueries_recurse(root, j.rarg, lowest_outer_join, null);
        break;
      case JOIN_LEFT:
      case JOIN_SEMI:
      case JOIN_ANTI:
        j.larg = pull_up_subqueries_recurse(root, j.larg, j, null);
        j.rarg = pull_up_subqueries_recurse(root, j.rarg, j, null);
        break;
      case JOIN_FULL:
        j.larg = pull_up_subqueries_recurse(root, j.larg, j, null);
        j.rarg = pull_up_subqueries_recurse(root, j.rarg, j, null);
        break;
      case JOIN_RIGHT:
        j.larg = pull_up_subqueries_recurse(root, j.larg, j, null);
        j.rarg = pull_up_subqueries_recurse(root, j.rarg, j, null);
        break;
      default:
        throw elog(21, $c, 1401, 'pull_up_subqueries_recurse')("unrecognized join type: %d", j.jointype | 0);
        break;
    }
  } else {
    throw elog(21, $c, 1407, 'pull_up_subqueries_recurse')("unrecognized node type: %d", jtnode.type | 0);
  }
  return jtnode;
}

/**
 * pull_up_simple_subquery
 *   Attempt to pull up a single simple subquery.
 *
 * jtnode is a RangeTblRef that has been tentatively identified as a simple
 * subquery by pull_up_subqueries.  We return the replacement jointree node,
 * or jtnode itself if we determine that the subquery can't be pulled up
 * after all.
 *
 * rte is the RangeTblEntry referenced by jtnode.  Remaining parameters are
 * as for pull_up_subqueries_recurse.
 */
export function pull_up_simple_subquery(root: PlannerInfo, jtnode: Node, rte: RangeTblEntry, lowest_outer_join: JoinExpr, containing_appendrel: AppendRelInfo): Node {
  const parse: Query = root.parse;
  const varno: number = (jtnode as any as RangeTblRef).rtindex;
  let subquery: Query = null;
  let subroot: PlannerInfo = null;
  let rtoffset: number = 0;
  let lc: ListCell = null;
  // Make a modifiable copy of the subquery to hack on, so that the RTE will
  // be left unchanged in case we decide below that we can't pull it up
  // after all.
  subquery = copyObjectImpl(rte.subquery);
  // Create a PlannerInfo data structure for this subquery.
  //
  // NOTE: the next few steps should match the first processing in
  // subquery_planner().  Can we refactor to avoid code duplication, or
  // would that just make things uglier?
  subroot = makeNode(PlannerInfo, T_PlannerInfo);
  subroot.parse = subquery;
  subroot.glob = root.glob;
  subroot.query_level = root.query_level;
  subroot.plan_name = root.plan_name;
  subroot.alternative_plan_name = root.alternative_plan_name;
  subroot.parent_root = root.parent_root;
  subroot.plan_params = null;
  subroot.outer_params = null;
  subroot.planner_cxt = CurrentMemoryContext;
  subroot.init_plans = null;
  subroot.cte_plan_ids = null;
  subroot.multiexpr_params = null;
  subroot.join_domains = null;
  subroot.eq_classes = null;
  subroot.ec_merging_done = false;
  subroot.last_rinfo_serial = 0;
  subroot.all_result_relids = null;
  subroot.leaf_result_relids = null;
  subroot.append_rel_list = null;
  subroot.row_identity_vars = null;
  subroot.rowMarks = null;
  subroot.join_alias_phvs = null;
  fillAs(subroot.upper_rels, "ptr", 0, 64);
  fillAs(subroot.upper_targets, "ptr", 0, 64);
  subroot.processed_groupClause = null;
  subroot.processed_distinctClause = null;
  subroot.processed_tlist = null;
  subroot.update_colnos = null;
  subroot.grouping_map = null;
  subroot.minmax_aggs = null;
  subroot.qual_security_level = 0;
  subroot.placeholdersFrozen = false;
  subroot.hasRecursion = false;
  subroot.assumeReplanning = false;
  subroot.wt_param_id = -1;
  subroot.non_recursive_path = null;
  // We don't currently need a top JoinDomain for the subroot
  // No CTEs to worry about
  // Scan the rangetable for relation RTEs and retrieve the necessary
  // catalog information for each relation.  Using this information, clear
  // the inh flag for any relation that has no children, collect not-null
  // attribute numbers for any relation that has column not-null
  // constraints, and expand virtual generated columns for any relation that
  // contains them.
  subquery = subroot.parse = preprocess_relation_rtes(subroot);
  // If the FROM clause is empty, replace it with a dummy RTE_RESULT RTE, so
  // that we don't need so many special cases to deal with that situation.
  replace_empty_jointree(subquery);
  // Pull up any SubLinks within the subquery's quals, so that we don't
  // leave unoptimized SubLinks behind.
  if (subquery.hasSubLinks) {
    pull_up_sublinks(subroot);
  }
  // Similarly, preprocess its function RTEs to inline any set-returning
  // functions in its rangetable.
  preprocess_function_rtes(subroot);
  // Recursively pull up the subquery's subqueries, so that
  // pull_up_subqueries' processing is complete for its jointree and
  // rangetable.
  //
  // Note: it's okay that the subquery's recursion starts with NULL for
  // containing-join info, even if we are within an outer join in the upper
  // query; the lower query starts with a clean slate for outer-join
  // semantics.  Likewise, we needn't pass down appendrel state.
  pull_up_subqueries(subroot);
  // We must flatten any join alias Vars in the subquery's targetlist,
  // because pulling up the subquery's subqueries might have changed their
  // expansions into arbitrary expressions.  That could affect
  // pullup_replace_vars' decisions about whether PlaceHolderVar wrappers
  // are needed for tlist entries, and if the subquery is LATERAL, the
  // expansions might contain lateral references that the is_simple_subquery
  // recheck below has to see.  The latter also requires flattening join
  // alias Vars in the jointree quals of a LATERAL subquery.  (Likely it'd
  // be better to do flatten_join_alias_vars on the whole query tree at some
  // earlier stage, maybe even in the rewriter; but for now let's just fix
  // these cases here.)
  subquery.targetList = flatten_join_alias_vars(subroot, subroot.parse, subquery.targetList as any as Node) as any as List;
  if (rte.lateral) {
    flatten_join_alias_vars_in_jointree(subroot, subquery.jointree as any as Node);
  }
  // Now we must recheck whether the subquery is still simple enough to pull
  // up.  If not, abandon processing it.
  //
  // We don't really need to recheck all the conditions involved, but it's
  // easier just to keep this "if" looking the same as the one in
  // pull_up_subqueries_recurse.
  if (is_simple_subquery(root, subquery, rte, lowest_outer_join) && (containing_appendrel === null || is_safe_append_member(subquery))) {
    // good to go
  } else {
    // Give up, return unmodified RangeTblRef.
    //
    // Note: The work we just did will be redone when the subquery gets
    // planned on its own.  Perhaps we could avoid that by storing the
    // modified subquery back into the rangetable, but I'm not gonna risk
    // it now.
    return jtnode;
  }
  // Adjust level-0 varnos in subquery so that we can append its rangetable
  // to upper query's.  We have to fix the subquery's append_rel_list and
  // join_alias_phvs as well.
  rtoffset = list_length(parse.rtable);
  OffsetVarNodes(subquery as any as Node, rtoffset, 0);
  OffsetVarNodes(subroot.append_rel_list as any as Node, rtoffset, 0);
  OffsetVarNodes(subroot.join_alias_phvs as any as Node, rtoffset, 0);
  // Upper-level vars in subquery are now one level closer to their parent
  // than before.
  IncrementVarSublevelsUp(subquery as any as Node, -1, 1);
  IncrementVarSublevelsUp(subroot.append_rel_list as any as Node, -1, 1);
  IncrementVarSublevelsUp(subroot.join_alias_phvs as any as Node, -1, 1);
  const rvcontext = new pullup_replace_vars_context();
  // The subquery's targetlist items are now in the appropriate form to
  // insert into the top query, except that we may need to wrap them in
  // PlaceHolderVars.  Set up required context data for pullup_replace_vars.
  // (Note that we should include the subquery's inner joins in relids,
  // since it may include join alias vars referencing them.)
  rvcontext.root = root;
  rvcontext.targetlist = subquery.targetList;
  rvcontext.target_rte = rte;
  rvcontext.result_relation = 0;
  if (rte.lateral) {
    rvcontext.relids = get_relids_in_jointree(subquery.jointree as any as Node, true, true);
    rvcontext.nullinfo = get_nullingrels(parse);
  } else {
    // won't need these values
    rvcontext.relids = null;
    rvcontext.nullinfo = null;
  }
  rvcontext.outer_hasSubLinks = parse.hasSubLinks$;
  rvcontext.varno = varno;
  // this flag will be set below, if needed
  rvcontext.wrap_option = REPLACE_WRAP_NONE;
  // initialize cache array with indexes 0 .. length(tlist)
  rvcontext.rv_cache = newArray(list_length(subquery.targetList) + 1, null);
  // If the parent query uses grouping sets, we need a PlaceHolderVar for
  // each expression of the subquery's targetlist items.  This ensures that
  // expressions retain their separate identity so that they will match
  // grouping set columns when appropriate.  (It'd be sufficient to wrap
  // values used in grouping set columns, and do so only in non-aggregated
  // portions of the tlist and havingQual, but that would require a lot of
  // infrastructure that pullup_replace_vars hasn't currently got.)
  if (parse.groupingSets) {
    rvcontext.wrap_option = REPLACE_WRAP_ALL;
  }
  // Replace all of the top query's references to the subquery's outputs
  // with copies of the adjusted subtlist items, being careful not to
  // replace any of the jointree structure.
  perform_pullup_replace_vars(root, rvcontext, containing_appendrel);
  // If the subquery had a LATERAL marker, propagate that to any of its
  // child RTEs that could possibly now contain lateral cross-references.
  // The children might or might not contain any actual lateral
  // cross-references, but we have to mark the pulled-up child RTEs so that
  // later planner stages will check for such.
  if (rte.lateral) {
    for (let lc__state = { l: subquery.rtable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const child_rte: RangeTblEntry = lc.ptr_value;
      switch (child_rte.rtekind) {
        case RTE_RELATION:
          if (child_rte.tablesample) {
            child_rte.lateral = true;
          }
          break;
        case RTE_SUBQUERY:
        case RTE_FUNCTION:
        case RTE_VALUES:
        case RTE_TABLEFUNC:
          child_rte.lateral = true;
          break;
        case RTE_JOIN:
        case RTE_CTE:
        case RTE_NAMEDTUPLESTORE:
        case RTE_RESULT:
        case RTE_GROUP:
          // these can't contain any lateral references
          break;
      }
    }
  }
  // Now append the adjusted rtable entries and their perminfos to upper
  // query. (We hold off until after fixing the upper rtable entries; no
  // point in running that code on the subquery ones too.)
  CombineRangeTables(parse.rtable$, parse.rteperminfos$, subquery.rtable, subquery.rteperminfos);
  // Pull up any FOR UPDATE/SHARE markers, too.  (OffsetVarNodes already
  // adjusted the marker rtindexes, so just concat the lists.)
  parse.rowMarks = list_concat(parse.rowMarks, subquery.rowMarks);
  // We also have to fix the relid sets of any PlaceHolderVar nodes in the
  // parent query.  (This could perhaps be done by pullup_replace_vars(),
  // but it seems cleaner to use two passes.)  Note in particular that any
  // PlaceHolderVar nodes just created by pullup_replace_vars() will be
  // adjusted, so having created them with the subquery's varno is correct.
  //
  // Likewise, relids appearing in AppendRelInfo nodes have to be fixed. We
  // already checked that this won't require introducing multiple subrelids
  // into the single-slot AppendRelInfo structs.
  if (root.glob.lastPHId !== 0 || root.append_rel_list !== null) {
    let subrelids: Bitmapset = null;
    subrelids = get_relids_in_jointree(subquery.jointree as any as Node, true, false);
    if (root.glob.lastPHId !== 0) {
      substitute_phv_relids(parse as any as Node, varno, subrelids);
    }
    fix_append_rel_relids(root, varno, subrelids);
  }
  // And now add subquery's AppendRelInfos to our list.
  root.append_rel_list = list_concat(root.append_rel_list, subroot.append_rel_list);
  // Also add the PHVs made while flattening the subquery's join alias Vars,
  // so that the parent's flattening of the rest of the subquery reuses them
  // rather than making new PHVs with different phids.
  root.join_alias_phvs = list_concat(root.join_alias_phvs, subroot.join_alias_phvs);
  // We don't have to do the equivalent bookkeeping for outer-join info,
  // because that hasn't been set up yet.  placeholder_list likewise.
  // We no longer need the RTE's copy of the subquery's query tree.  Getting
  // rid of it saves nothing in particular so far as this level of query is
  // concerned; but if this query level is in turn pulled up into a parent,
  // we'd waste cycles copying the now-unused query tree.
  rte.subquery = null;
  // Miscellaneous housekeeping.
  //
  // Although replace_rte_variables() faithfully updated parse->hasSubLinks
  // if it copied any SubLinks out of the subquery's targetlist, we still
  // could have SubLinks added to the query in the expressions of FUNCTION
  // and VALUES RTEs copied up from the subquery.  So it's necessary to copy
  // subquery->hasSubLinks anyway.  Perhaps this can be improved someday.
  parse.hasSubLinks = (+parse.hasSubLinks | +subquery.hasSubLinks) !== 0;
  // If subquery had any RLS conditions, now main query does too
  parse.hasRowSecurity = (+parse.hasRowSecurity | +subquery.hasRowSecurity) !== 0;
  // subquery won't be pulled up if it hasAggs, hasWindowFuncs, or
  // hasTargetSRFs, so no work needed on those flags
  // Return the adjusted subquery jointree to replace the RangeTblRef entry
  // in parent's jointree; or, if the FromExpr is degenerate, just return
  // its single member.
  if (subquery.jointree.quals === null && list_length(subquery.jointree.fromlist) === 1) {
    return list_nth_cell(subquery.jointree.fromlist, 0).ptr_value;
  }
  return subquery.jointree as any as Node;
}

/**
 * pull_up_simple_union_all
 *   Pull up a single simple UNION ALL subquery.
 *
 * jtnode is a RangeTblRef that has been identified as a simple UNION ALL
 * subquery by pull_up_subqueries.  We pull up the leaf subqueries and
 * build an "append relation" for the union set.  The result value is just
 * jtnode, since we don't actually need to change the query jointree.
 */
export function pull_up_simple_union_all(root: PlannerInfo, jtnode: Node, rte: RangeTblEntry): Node {
  const varno: number = (jtnode as any as RangeTblRef).rtindex;
  const subquery: Query = rte.subquery;
  const rtoffset: number = list_length(root.parse.rtable);
  let rtable: List = null;
  // Make a modifiable copy of the subquery's rtable, so we can adjust
  // upper-level Vars in it.  There are no such Vars in the setOperations
  // tree proper, so fixing the rtable should be sufficient.
  rtable = copyObjectImpl(subquery.rtable);
  // Upper-level vars in subquery are now one level closer to their parent
  // than before.  We don't have to worry about offsetting varnos, though,
  // because the UNION leaf queries can't cross-reference each other.
  IncrementVarSublevelsUp_rtable(rtable, -1, 1);
  // If the UNION ALL subquery had a LATERAL marker, propagate that to all
  // its children.  The individual children might or might not contain any
  // actual lateral cross-references, but we have to mark the pulled-up
  // child RTEs so that later planner stages will check for such.
  if (rte.lateral) {
    let rt: ListCell = null;
    for (let rt__state = { l: rtable, i: 0 } as ForEachState; rt__state.l !== null && rt__state.i < rt__state.l.length ? (rt = ListCell.at(rt__state.l.elements, rt__state.i), 1) : (rt = null, 0); rt__state.i++) {
      const child_rte: RangeTblEntry = rt.ptr_value;
      child_rte.lateral = true;
    }
  }
  // Append child RTEs (and their perminfos) to parent rtable.
  CombineRangeTables(root.parse.rtable$, root.parse.rteperminfos$, rtable, subquery.rteperminfos);
  // Recursively scan the subquery's setOperations tree and add
  // AppendRelInfo nodes for leaf subqueries to the parent's
  // append_rel_list.  Also apply pull_up_subqueries to the leaf subqueries.
  pull_up_union_leaf_queries(subquery.setOperations, root, varno, subquery, rtoffset);
  // Mark the parent as an append relation.
  rte.inh = true;
  return jtnode;
}

/**
 * pull_up_union_leaf_queries -- recursive guts of pull_up_simple_union_all
 *
 * Build an AppendRelInfo for each leaf query in the setop tree, and then
 * apply pull_up_subqueries to the leaf query.
 *
 * Note that setOpQuery is the Query containing the setOp node, whose tlist
 * contains references to all the setop output columns.  When called from
 * pull_up_simple_union_all, this is *not* the same as root->parse, which is
 * the parent Query we are pulling up into.
 *
 * parentRTindex is the appendrel parent's index in root->parse->rtable.
 *
 * The child RTEs have already been copied to the parent.  childRToffset
 * tells us where in the parent's range table they were copied.  When called
 * from flatten_simple_union_all, childRToffset is 0 since the child RTEs
 * were already in root->parse->rtable and no RT index adjustment is needed.
 */
export function pull_up_union_leaf_queries(setOp: Node, root: PlannerInfo, parentRTindex: number, setOpQuery: Query, childRToffset: number): void {
  if (setOp.type === T_RangeTblRef) {
    let rtr: RangeTblRef = setOp as any as RangeTblRef;
    let childRTindex: number = 0;
    let appinfo: AppendRelInfo = null;
    // Calculate the index in the parent's range table
    childRTindex = childRToffset + rtr.rtindex;
    // Build a suitable AppendRelInfo, and attach to parent's list.
    appinfo = makeNode(AppendRelInfo, T_AppendRelInfo);
    appinfo.parent_relid = parentRTindex >>> 0;
    appinfo.child_relid = childRTindex >>> 0;
    appinfo.parent_reltype = InvalidOid;
    appinfo.child_reltype = InvalidOid;
    make_setop_translation_list(setOpQuery, childRTindex, appinfo);
    appinfo.parent_reloid = InvalidOid;
    root.append_rel_list = lappend(root.append_rel_list, appinfo);
    // Recursively apply pull_up_subqueries to the new child RTE.  (We
    // must build the AppendRelInfo first, because this will modify it;
    // indeed, that's the only part of the upper query where Vars
    // referencing childRTindex can exist at this point.)
    //
    // Note that we can pass NULL for containing-join info even if we're
    // actually under an outer join, because the child's expressions
    // aren't going to propagate up to the join.  Also, we ignore the
    // possibility that pull_up_subqueries_recurse() returns a different
    // jointree node than what we pass it; if it does, the important thing
    // is that it replaced the child relid in the AppendRelInfo node.
    rtr = makeNode(RangeTblRef, T_RangeTblRef);
    rtr.rtindex = childRTindex;
    pull_up_subqueries_recurse(root, rtr as any as Node, null, appinfo);
  } else if (setOp.type === T_SetOperationStmt) {
    const op: SetOperationStmt = setOp as any as SetOperationStmt;
    // Recurse to reach leaf queries
    pull_up_union_leaf_queries(op.larg, root, parentRTindex, setOpQuery, childRToffset);
    pull_up_union_leaf_queries(op.rarg, root, parentRTindex, setOpQuery, childRToffset);
  } else {
    throw elog(21, $c, 1932, 'pull_up_union_leaf_queries')("unrecognized node type: %d", setOp.type | 0);
  }
}

/**
 * make_setop_translation_list
 *   Build the list of translations from parent Vars to child Vars for
 *   a UNION ALL member.  (At this point it's just a simple list of
 *   referencing Vars, but if we succeed in pulling up the member
 *   subquery, the Vars will get replaced by pulled-up expressions.)
 *   Also create the rather trivial reverse-translation array.
 */
export function make_setop_translation_list(query: Query, newvarno: number, appinfo: AppendRelInfo): void {
  let vars_: List = null;
  let pcolnos: Arr<AttrNumber> = null;
  let l: ListCell = null;
  // Initialize reverse-translation array with all entries zero
  // (entries for resjunk columns will stay that way)
  appinfo.num_child_cols = list_length(query.targetList);
  appinfo.parent_colnos = pcolnos = numbers(Int16Array, appinfo.num_child_cols);
  for (let l__state = { l: query.targetList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (tle.resjunk) {
      continue;
    }
    vars_ = lappend(vars_, makeVarFromTargetEntry(newvarno, tle));
    pcolnos[tle.resno - 1] = tle.resno;
  }
  appinfo.translated_vars = vars_;
}

/**
 * is_simple_subquery
 *   Check a subquery in the range table to see if it's simple enough
 *   to pull up into the parent query.
 *
 * rte is the RTE_SUBQUERY RangeTblEntry that contained the subquery.
 * (Note subquery is not necessarily equal to rte->subquery; it could be a
 * processed copy of that.)
 * lowest_outer_join is the lowest outer join above the subquery, or NULL.
 */
export function is_simple_subquery(root: PlannerInfo, subquery: Query, rte: RangeTblEntry, lowest_outer_join: JoinExpr): boolean {
  // Let's just make sure it's a valid subselect ...
  if ((subquery as any as Node).type !== T_Query || subquery.commandType !== CMD_SELECT) {
    throw elog(21, $c, 1992, 'is_simple_subquery')("subquery is bogus");
  }
  // Can't currently pull up a query with setops (unless it's simple UNION
  // ALL, which is handled by a different code path). Maybe after querytree
  // redesign...
  if (subquery.setOperations) {
    return false;
  }
  // Can't pull up a subquery involving grouping, aggregation, SRFs,
  // sorting, limiting, or WITH.  (XXX WITH could possibly be allowed later)
  //
  // We also don't pull up a subquery that has explicit FOR UPDATE/SHARE
  // clauses, because pullup would cause the locking to occur semantically
  // higher than it should.  Implicit FOR UPDATE/SHARE is okay because in
  // that case the locking was originally declared in the upper query
  // anyway.
  if (subquery.hasAggs || subquery.hasWindowFuncs || subquery.hasTargetSRFs || subquery.groupClause !== null || subquery.groupingSets !== null || subquery.havingQual !== null || subquery.sortClause !== null || subquery.distinctClause !== null || subquery.limitOffset !== null || subquery.limitCount !== null || subquery.hasForUpdate || subquery.cteList !== null) {
    return false;
  }
  // Don't pull up if the RTE represents a security-barrier view; we
  // couldn't prevent information leakage once the RTE's Vars are scattered
  // about in the upper query.
  if (rte.security_barrier) {
    return false;
  }
  // If the subquery is LATERAL, check for pullup restrictions from that.
  if (rte.lateral) {
    let restricted: boolean = false;
    let safe_upper_varnos: Bitmapset = null;
    // The subquery's WHERE and JOIN/ON quals mustn't contain any lateral
    // references to rels outside a higher outer join (including the case
    // where the outer join is within the subquery itself).  In such a
    // case, pulling up would result in a situation where we need to
    // postpone quals from below an outer join to above it, which is
    // probably completely wrong and in any case is a complication that
    // doesn't seem worth addressing at the moment.
    if (lowest_outer_join !== null) {
      restricted = true;
      safe_upper_varnos = get_relids_in_jointree(lowest_outer_join as any as Node, true, true);
    } else {
      restricted = false;
      safe_upper_varnos = null; // doesn't matter
    }
    if (jointree_contains_lateral_outer_refs(root, subquery.jointree as any as Node, restricted, safe_upper_varnos)) {
      return false;
    }
    // If there's an outer join above the LATERAL subquery, also disallow
    // pullup if the subquery's targetlist has any references to rels
    // outside the outer join, since these might get pulled into quals
    // above the subquery (but in or below the outer join) and then lead
    // to qual-postponement issues similar to the case checked for above.
    // (We wouldn't need to prevent pullup if no such references appear in
    // outer-query quals, but we don't have enough info here to check
    // that.  Also, maybe this restriction could be removed if we forced
    // such refs to be wrapped in PlaceHolderVars, even when they're below
    // the nearest outer join?  But it's a pretty hokey usage, so not
    // clear this is worth sweating over.)
    //
    // If you change this, see also the comments about lateral references
    // in pullup_replace_vars_callback().
    if (lowest_outer_join !== null) {
      const lvarnos: Bitmapset = pull_varnos_of_level(root, subquery.targetList as any as Node, 1);
      if (!bms_is_subset(lvarnos, safe_upper_varnos)) {
        return false;
      }
    }
  }
  // Don't pull up a subquery that has any volatile functions in its
  // targetlist.  Otherwise we might introduce multiple evaluations of these
  // functions, if they get copied to multiple places in the upper query,
  // leading to surprising results.  (Note: the PlaceHolderVar mechanism
  // doesn't quite guarantee single evaluation; else we could pull up anyway
  // and just wrap such items in PlaceHolderVars ...)
  if (contain_volatile_functions(subquery.targetList as any as Node)) {
    return false;
  }
  return true;
}

/**
 * pull_up_simple_values
 *   Pull up a single simple VALUES RTE.
 *
 * jtnode is a RangeTblRef that has been identified as a simple VALUES RTE
 * by pull_up_subqueries.  We always return a RangeTblRef representing a
 * RESULT RTE to replace it (all failure cases should have been detected by
 * is_simple_values()).  Actually, what we return is just jtnode, because
 * we replace the VALUES RTE in the rangetable with the RESULT RTE.
 *
 * rte is the RangeTblEntry referenced by jtnode.  Because of the limited
 * possible usage of VALUES RTEs, we do not need the remaining parameters
 * of pull_up_subqueries_recurse.
 */
export function pull_up_simple_values(root: PlannerInfo, jtnode: Node, rte: RangeTblEntry): Node {
  const parse: Query = root.parse;
  const varno: number = (jtnode as any as RangeTblRef).rtindex;
  let values_list: List = null;
  let tlist: List = null;
  let attrno: AttrNumber = 0;
  let lc: ListCell = null;
  // Need a modifiable copy of the VALUES list to hack on, just in case it's
  // multiply referenced.
  values_list = copyObjectImpl(list_nth_cell(rte.values_lists, 0).ptr_value);
  // The VALUES RTE can't contain any Vars of level zero, let alone any that
  // are join aliases, so no need to flatten join alias Vars.
  // Set up required context data for pullup_replace_vars.  In particular,
  // we have to make the VALUES list look like a subquery targetlist.
  tlist = null;
  attrno = 1;
  for (let lc__state = { l: values_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    tlist = lappend(tlist, makeTargetEntry(lc.ptr_value, attrno, null, false));
    attrno++;
  }
  const rvcontext = new pullup_replace_vars_context();
  rvcontext.root = root;
  rvcontext.targetlist = tlist;
  rvcontext.target_rte = rte;
  rvcontext.result_relation = 0;
  rvcontext.relids = null; // can't be any lateral references here
  rvcontext.nullinfo = null;
  rvcontext.outer_hasSubLinks = parse.hasSubLinks$;
  rvcontext.varno = varno;
  rvcontext.wrap_option = REPLACE_WRAP_NONE;
  // initialize cache array with indexes 0 .. length(tlist)
  rvcontext.rv_cache = newArray(list_length(tlist) + 1, null);
  // Replace all of the top query's references to the RTE's outputs with
  // copies of the adjusted VALUES expressions, being careful not to replace
  // any of the jointree structure.  We can assume there's no outer joins or
  // appendrels in the dummy Query that surrounds a VALUES RTE.
  perform_pullup_replace_vars(root, rvcontext, null);
  // There should be no appendrels to fix, nor any outer joins and hence no
  // PlaceHolderVars.
  // Replace the VALUES RTE with a RESULT RTE.  The VALUES RTE is the only
  // rtable entry in the current query level, so this is easy.
  // Create suitable RTE
  rte = makeNode(RangeTblEntry, T_RangeTblEntry);
  rte.rtekind = RTE_RESULT;
  rte.eref = makeAlias($("*RESULT*"), null);
  // Replace rangetable
  parse.rtable = list_make1_impl(T_List, list_make_ptr_cell(rte));
  // We could manufacture a new RangeTblRef, but the one we have is fine
  return jtnode;
}

/**
 * is_simple_values
 *   Check a VALUES RTE in the range table to see if it's simple enough
 *   to pull up into the parent query.
 *
 * rte is the RTE_VALUES RangeTblEntry to check.
 */
export function is_simple_values(root: PlannerInfo, rte: RangeTblEntry): boolean {
  // There must be exactly one VALUES list, else it's not semantically
  // correct to replace the VALUES RTE with a RESULT RTE, nor would we have
  // a unique set of expressions to substitute into the parent query.
  if (list_length(rte.values_lists) !== 1) {
    return false;
  }
  // Because VALUES can't appear under an outer join (or at least, we won't
  // try to pull it up if it does), we need not worry about LATERAL, nor
  // about validity of PHVs for the VALUES' outputs.
  // Don't pull up a VALUES that contains any set-returning or volatile
  // functions.  The considerations here are basically identical to the
  // restrictions on a pull-able subquery's targetlist.
  if (expression_returns_set(rte.values_lists as any as Node) || contain_volatile_functions(rte.values_lists as any as Node)) {
    return false;
  }
  // Do not pull up a VALUES that's not the only RTE in its parent query.
  // This is actually the only case that the parser will generate at the
  // moment, and assuming this is true greatly simplifies
  // pull_up_simple_values().
  if (list_length(root.parse.rtable) !== 1 || rte !== list_nth_cell(root.parse.rtable, 0).ptr_value) {
    return false;
  }
  return true;
}

/**
 * pull_up_constant_function
 *   Pull up an RTE_FUNCTION expression that was simplified to a constant.
 *
 * jtnode is a RangeTblRef that has been identified as a FUNCTION RTE by
 * pull_up_subqueries.  If its expression is just a Const, hoist that value
 * up into the parent query, and replace the RTE_FUNCTION with RTE_RESULT.
 *
 * In principle we could pull up any immutable expression, but we don't.
 * That might result in multiple evaluations of the expression, which could
 * be costly if it's not just a Const.  Also, the main value of this is
 * to let the constant participate in further const-folding, and of course
 * that won't happen for a non-Const.
 *
 * The pulled-up value might need to be wrapped in a PlaceHolderVar if the
 * RTE is below an outer join or is part of an appendrel; the extra
 * parameters show whether that's needed.
 */
export function pull_up_constant_function(root: PlannerInfo, jtnode: Node, rte: RangeTblEntry, containing_appendrel: AppendRelInfo): Node {
  const parse: Query = root.parse;
  let rtf: RangeTblFunction = null;
  let functypclass: TypeFuncClass = 0;
  const funcrettype = [0];
  const tupdesc = [null] as Arr<TupleDescData>;
  // Fail if the RTE has ORDINALITY - we don't implement that here.
  if (rte.funcordinality) {
    return jtnode;
  }
  // Fail if RTE isn't a single, simple Const expr
  if (list_length(rte.functions) !== 1) {
    return jtnode;
  }
  rtf = list_nth_cell(rte.functions, 0).ptr_value;
  if (rtf.funcexpr.type !== T_Const) {
    return jtnode;
  }
  // If the function's result is not a scalar, we punt.  In principle we
  // could break the composite constant value apart into per-column
  // constants, but for now it seems not worth the work.
  if (rtf.funccolcount !== 1) {
    return jtnode; // definitely composite
  }
  // If it has a coldeflist, it certainly returns RECORD
  if (rtf.funccolnames !== null) {
    return jtnode; // must be a one-column RECORD type
  }
  functypclass = get_expr_result_type(rtf.funcexpr, funcrettype, tupdesc);
  if (functypclass !== TYPEFUNC_SCALAR) {
    return jtnode; // must be a one-column composite type
  }
  const rvcontext = new pullup_replace_vars_context();
  // Create context for applying pullup_replace_vars
  rvcontext.root = root;
  rvcontext.targetlist = list_make1_impl(T_List, list_make_ptr_cell(makeTargetEntry(rtf.funcexpr as any as Expr, 1, null, false)));
  // resno
  // resname
  // resjunk
  rvcontext.target_rte = rte;
  rvcontext.result_relation = 0;
  // Since this function was reduced to a Const, it doesn't contain any
  // lateral references, even if it's marked as LATERAL.  This means we
  // don't need to fill relids or nullinfo.
  rvcontext.relids = null;
  rvcontext.nullinfo = null;
  rvcontext.outer_hasSubLinks = parse.hasSubLinks$;
  rvcontext.varno = (jtnode as any as RangeTblRef).rtindex;
  // this flag will be set below, if needed
  rvcontext.wrap_option = REPLACE_WRAP_NONE;
  // initialize cache array with indexes 0 .. length(tlist)
  rvcontext.rv_cache = newArray(list_length(rvcontext.targetlist) + 1, null);
  // If the parent query uses grouping sets, we need a PlaceHolderVar for
  // each expression of the subquery's targetlist items.  (See comments in
  // pull_up_simple_subquery().)
  if (parse.groupingSets) {
    rvcontext.wrap_option = REPLACE_WRAP_ALL;
  }
  // Replace all of the top query's references to the RTE's output with
  // copies of the funcexpr, being careful not to replace any of the
  // jointree structure.
  perform_pullup_replace_vars(root, rvcontext, containing_appendrel);
  // We don't need to bother with changing PlaceHolderVars in the parent
  // query.  Their references to the RT index are still good for now, and
  // will get removed later if we're able to drop the RTE_RESULT.
  // Convert the RTE to be RTE_RESULT type, signifying that we don't need to
  // scan it anymore, and zero out RTE_FUNCTION-specific fields.  Also make
  // sure the RTE is not marked LATERAL, since elsewhere we don't expect
  // RTE_RESULTs to be LATERAL.
  rte.rtekind = RTE_RESULT;
  rte.functions = null;
  rte.lateral = false;
  // We can reuse the RangeTblRef node.
  return jtnode;
}

/**
 * is_simple_union_all
 *   Check a subquery to see if it's a simple UNION ALL.
 *
 * We require all the setops to be UNION ALL (no mixing) and there can't be
 * any datatype coercions involved, ie, all the leaf queries must emit the
 * same datatypes.
 */
export function is_simple_union_all(subquery: Query): boolean {
  let topop: SetOperationStmt = null;
  // Let's just make sure it's a valid subselect ...
  if ((subquery as any as Node).type !== T_Query || subquery.commandType !== CMD_SELECT) {
    throw elog(21, $c, 2399, 'is_simple_union_all')("subquery is bogus");
  }
  // Is it a set-operation query at all?
  topop = subquery.setOperations as any as SetOperationStmt;
  if (topop === null) {
    return false;
  }
  // Can't handle ORDER BY, LIMIT/OFFSET, locking, or WITH
  if (subquery.sortClause !== null || subquery.limitOffset !== null || subquery.limitCount !== null || subquery.rowMarks !== null || subquery.cteList !== null) {
    return false;
  }
  // Recursively check the tree of set operations
  return is_simple_union_all_recurse(topop as any as Node, subquery, topop.colTypes);
}

export function is_simple_union_all_recurse(setOp: Node, setOpQuery: Query, colTypes: List): boolean {
  // Since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (setOp.type === T_RangeTblRef) {
    const rtr: RangeTblRef = setOp as any as RangeTblRef;
    const rte: RangeTblEntry = list_nth(setOpQuery.rtable, rtr.rtindex - 1);
    const subquery: Query = rte.subquery;
    // Leaf nodes are OK if they match the toplevel column types
    // We don't have to compare typmods or collations here
    return tlist_same_datatypes(subquery.targetList, colTypes, true);
  } else if (setOp.type === T_SetOperationStmt) {
    const op: SetOperationStmt = setOp as any as SetOperationStmt;
    // Must be UNION ALL
    if (op.op !== SETOP_UNION || !op.all) {
      return false;
    }
    // Recurse to check inputs
    return is_simple_union_all_recurse(op.larg, setOpQuery, colTypes) && is_simple_union_all_recurse(op.rarg, setOpQuery, colTypes);
  } else {
    throw elog(21, $c, 2451, 'is_simple_union_all_recurse')("unrecognized node type: %d", setOp.type | 0);
    return false; // keep compiler quiet
  }
}

/**
 * is_safe_append_member
 *   Check a subquery that is a leaf of a UNION ALL appendrel to see if it's
 *   safe to pull up.
 */
export function is_safe_append_member(subquery: Query): boolean {
  let jtnode: FromExpr = null;
  // It's only safe to pull up the child if its jointree contains exactly
  // one RTE, else the AppendRelInfo data structure breaks. The one base RTE
  // could be buried in several levels of FromExpr, however.  Also, if the
  // child's jointree is completely empty, we can pull up because
  // pull_up_simple_subquery will insert a single RTE_RESULT RTE instead.
  //
  // Also, the child can't have any WHERE quals because there's no place to
  // put them in an appendrel.  (This is a bit annoying...) If we didn't
  // need to check this, we'd just test whether get_relids_in_jointree()
  // yields a singleton set, to be more consistent with the coding of
  // fix_append_rel_relids().
  jtnode = subquery.jointree;
  // Check the completely-empty case
  if (jtnode.fromlist === null && jtnode.quals === null) {
    return true;
  }
  // Check the more general case
  while ((jtnode as any as Node).type === T_FromExpr) {
    if (jtnode.quals !== null) {
      return false;
    }
    if (list_length(jtnode.fromlist) !== 1) {
      return false;
    }
    jtnode = list_nth_cell(jtnode.fromlist, 0).ptr_value;
  }
  if ((jtnode as any as Node).type !== T_RangeTblRef) {
    return false;
  }
  return true;
}

/**
 * jointree_contains_lateral_outer_refs
 *   Check for disallowed lateral references in a jointree's quals
 *
 * If restricted is false, all level-1 Vars are allowed (but we still must
 * search the jointree, since it might contain outer joins below which there
 * will be restrictions).  If restricted is true, return true when any qual
 * in the jointree contains level-1 Vars coming from outside the rels listed
 * in safe_upper_varnos.
 */
export function jointree_contains_lateral_outer_refs(root: PlannerInfo, jtnode: Node, restricted: boolean, safe_upper_varnos: Bitmapset): boolean {
  if (jtnode === null) {
    return false;
  }
  if (jtnode.type === T_RangeTblRef) {
    return false;
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    // First, recurse to check child joins
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      if (jointree_contains_lateral_outer_refs(root, l.ptr_value, restricted, safe_upper_varnos)) {
        return true;
      }
    }
    // Then check the top-level quals
    if (restricted && !bms_is_subset(pull_varnos_of_level(root, f.quals, 1), safe_upper_varnos)) {
      return true;
    }
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    // If this is an outer join, we mustn't allow any upper lateral
    // references in or below it.
    if (j.jointype !== JOIN_INNER) {
      restricted = true;
      safe_upper_varnos = null;
    }
    // Check the child joins
    if (jointree_contains_lateral_outer_refs(root, j.larg, restricted, safe_upper_varnos)) {
      return true;
    }
    if (jointree_contains_lateral_outer_refs(root, j.rarg, restricted, safe_upper_varnos)) {
      return true;
    }
    // Check the JOIN's qual clauses
    if (restricted && !bms_is_subset(pull_varnos_of_level(root, j.quals, 1), safe_upper_varnos)) {
      return true;
    }
  } else {
    throw elog(21, $c, 2573, 'jointree_contains_lateral_outer_refs')("unrecognized node type: %d", jtnode.type | 0);
  }
  return false;
}

/**
 * flatten_join_alias_vars_in_jointree
 *   Apply flatten_join_alias_vars to all quals in the given jointree,
 *   replacing them in place.  The jointree must belong to root->parse.
 */
export function flatten_join_alias_vars_in_jointree(root: PlannerInfo, jtnode: Node): void {
  if (jtnode === null) {
    return;
  }
  if (jtnode.type === T_RangeTblRef) {
    return;
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      flatten_join_alias_vars_in_jointree(root, l.ptr_value);
    }
    f.quals = flatten_join_alias_vars(root, root.parse, f.quals);
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    flatten_join_alias_vars_in_jointree(root, j.larg);
    flatten_join_alias_vars_in_jointree(root, j.rarg);
    j.quals = flatten_join_alias_vars(root, root.parse, j.quals);
  } else {
    throw elog(21, $c, 2608, 'flatten_join_alias_vars_in_jointree')("unrecognized node type: %d", jtnode.type | 0);
  }
}

/**
 * Perform pullup_replace_vars everyplace it's needed in the query tree.
 *
 * Caller has already filled *rvcontext with data describing what to
 * substitute for Vars referencing the target subquery.  In addition
 * we need the identity of the containing appendrel if any.
 */
export function perform_pullup_replace_vars(root: PlannerInfo, rvcontext: pullup_replace_vars_context, containing_appendrel: AppendRelInfo): void {
  const parse: Query = root.parse;
  let lc: ListCell = null;
  // If we are considering an appendrel child subquery (that is, a UNION ALL
  // member query that we're pulling up), then the only part of the upper
  // query that could reference the child yet is the translated_vars list of
  // the associated AppendRelInfo.  Furthermore, we do not want to force use
  // of PHVs in the AppendRelInfo --- there isn't any outer join between.
  if (containing_appendrel) {
    const save_wrap_option: number = rvcontext.wrap_option;
    rvcontext.wrap_option = REPLACE_WRAP_NONE;
    containing_appendrel.translated_vars = pullup_replace_vars(containing_appendrel.translated_vars as any as Node, rvcontext) as any as List;
    rvcontext.wrap_option = save_wrap_option;
    return;
  }
  // Replace all of the top query's references to the subquery's outputs
  // with copies of the adjusted subtlist items, being careful not to
  // replace any of the jointree structure.  (This'd be a lot cleaner if we
  // could use query_tree_mutator.)  We have to use PHVs in the targetList,
  // returningList, and havingQual, since those are certainly above any
  // outer join.  replace_vars_in_jointree tracks its location in the
  // jointree and uses PHVs or not appropriately.
  parse.targetList = pullup_replace_vars(parse.targetList as any as Node, rvcontext) as any as List;
  parse.returningList = pullup_replace_vars(parse.returningList as any as Node, rvcontext) as any as List;
  if (parse.onConflict) {
    parse.onConflict.onConflictSet = pullup_replace_vars(parse.onConflict.onConflictSet as any as Node, rvcontext) as any as List;
    parse.onConflict.onConflictWhere = pullup_replace_vars(parse.onConflict.onConflictWhere, rvcontext);
    // We assume ON CONFLICT's arbiterElems, arbiterWhere, exclRelTlist
    // can't contain any references to a subquery.
  }
  if (parse.mergeActionList) {
    for (let lc__state = { l: parse.mergeActionList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const action: MergeAction = lc.ptr_value;
      action.qual = pullup_replace_vars(action.qual, rvcontext);
      action.targetList = pullup_replace_vars(action.targetList as any as Node, rvcontext) as any as List;
    }
  }
  parse.mergeJoinCondition = pullup_replace_vars(parse.mergeJoinCondition, rvcontext);
  replace_vars_in_jointree(parse.jointree as any as Node, rvcontext);
  parse.havingQual = pullup_replace_vars(parse.havingQual, rvcontext);
  // Replace references in the translated_vars lists of appendrels.
  for (let lc__state = { l: root.append_rel_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const appinfo: AppendRelInfo = lc.ptr_value;
    appinfo.translated_vars = pullup_replace_vars(appinfo.translated_vars as any as Node, rvcontext) as any as List;
  }
  // Replace references in the joinaliasvars lists of join RTEs and the
  // groupexprs list of group RTE.
  for (let lc__state = { l: parse.rtable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const otherrte: RangeTblEntry = lc.ptr_value;
    if (otherrte.rtekind === RTE_JOIN) {
      otherrte.joinaliasvars = pullup_replace_vars(otherrte.joinaliasvars as any as Node, rvcontext) as any as List;
    } else if (otherrte.rtekind === RTE_GROUP) {
      otherrte.groupexprs = pullup_replace_vars(otherrte.groupexprs as any as Node, rvcontext) as any as List;
    }
  }
}

/**
 * Helper routine for perform_pullup_replace_vars: do pullup_replace_vars on
 * every expression in the jointree, without changing the jointree structure
 * itself.  Ugly, but there's no other way...
 */
export function replace_vars_in_jointree(jtnode: Node, context: pullup_replace_vars_context): void {
  if (jtnode === null) {
    return;
  }
  if (jtnode.type === T_RangeTblRef) {
    // If the RangeTblRef refers to a LATERAL subquery (that isn't the
    // same subquery we're pulling up), it might contain references to the
    // target subquery, which we must replace.  We drive this from the
    // jointree scan, rather than a scan of the rtable, so that we can
    // avoid processing no-longer-referenced RTEs.
    const varno: number = (jtnode as any as RangeTblRef).rtindex;
    if (varno !== context.varno) {
      // ignore target subquery itself
      const rte: RangeTblEntry = list_nth(context.root.parse.rtable, varno - 1);
      if (rte.lateral) {
        switch (rte.rtekind) {
          case RTE_RELATION:
            // shouldn't be marked LATERAL unless tablesample
            rte.tablesample = pullup_replace_vars(rte.tablesample as any as Node, context) as any as TableSampleClause;
            break;
          case RTE_SUBQUERY:
            rte.subquery = pullup_replace_vars_subquery(rte.subquery, context);
            break;
          case RTE_FUNCTION:
            rte.functions = pullup_replace_vars(rte.functions as any as Node, context) as any as List;
            break;
          case RTE_TABLEFUNC:
            rte.tablefunc = pullup_replace_vars(rte.tablefunc as any as Node, context) as any as TableFunc;
            break;
          case RTE_VALUES:
            rte.values_lists = pullup_replace_vars(rte.values_lists as any as Node, context) as any as List;
            break;
          case RTE_JOIN:
          case RTE_CTE:
          case RTE_NAMEDTUPLESTORE:
          case RTE_RESULT:
          case RTE_GROUP:
            // these shouldn't be marked LATERAL
            break;
        }
      }
    }
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      replace_vars_in_jointree(l.ptr_value, context);
    }
    f.quals = pullup_replace_vars(f.quals, context);
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    const save_wrap_option: number = context.wrap_option;
    replace_vars_in_jointree(j.larg, context);
    replace_vars_in_jointree(j.rarg, context);
    // Use PHVs within the join quals of a full join for variable-free
    // expressions.  Otherwise, we cannot identify which side of the join
    // a pulled-up variable-free expression came from, which can lead to
    // failure to make a plan at all because none of the quals appear to
    // be mergeable or hashable conditions.
    if (j.jointype === JOIN_FULL) {
      context.wrap_option = REPLACE_WRAP_VARFREE;
    }
    j.quals = pullup_replace_vars(j.quals, context);
    context.wrap_option = save_wrap_option;
  } else {
    throw elog(21, $c, 2823, 'replace_vars_in_jointree')("unrecognized node type: %d", jtnode.type | 0);
  }
}

/**
 * Apply pullup variable replacement throughout an expression tree
 *
 * Returns a modified copy of the tree, so this can't be used where we
 * need to do in-place replacement.
 */
export function pullup_replace_vars(expr: Node, context: pullup_replace_vars_context): Node {
  return replace_rte_variables(expr, context.varno, 0, pullup_replace_vars_callback, context, context.outer_hasSubLinks);
}

export function pullup_replace_vars_callback(var_: Var, context: replace_rte_variables_context): Node {
  const rcon: pullup_replace_vars_context = context.callback_arg;
  const varattno: number = var_.varattno;
  let need_phv: boolean = false;
  let newnode: Node = null;
  // System columns are not replaced.
  if (varattno < InvalidAttrNumber) {
    return copyObjectImpl(var_);
  }
  // We need a PlaceHolderVar if the Var-to-be-replaced has nonempty
  // varnullingrels (unless we find below that the replacement expression is
  // a Var or PlaceHolderVar that we can just add the nullingrels to).  We
  // also need one if the caller has instructed us that certain expression
  // replacements need to be wrapped for identification purposes.
  need_phv = var_.varnullingrels !== null || rcon.wrap_option !== REPLACE_WRAP_NONE;
  // If PlaceHolderVars are needed, we cache the modified expressions in
  // rcon->rv_cache[].  This is not in hopes of any material speed gain
  // within this function, but to avoid generating identical PHVs with
  // different IDs.  That would result in duplicate evaluations at runtime,
  // and possibly prevent optimizations that rely on recognizing different
  // references to the same subquery output as being equal().  So it's worth
  // a bit of extra effort to avoid it.
  //
  // The cached items have phlevelsup = 0 and phnullingrels = NULL; we'll
  // copy them and adjust those values for this reference site below.
  if (need_phv && varattno >= InvalidAttrNumber && varattno <= list_length(rcon.targetlist) && rcon.rv_cache[varattno] !== null) {
    // Just copy the entry and fall through to adjust phlevelsup etc
    newnode = copyObjectImpl(rcon.rv_cache[varattno]);
  } else {
    // Generate the replacement expression.  This takes care of expanding
    // wholerow references and dealing with non-default varreturningtype.
    newnode = ReplaceVarFromTargetList(var_, rcon.target_rte, rcon.targetlist, rcon.result_relation, REPLACEVARS_REPORT_ERROR, 0);
    // Insert PlaceHolderVar if needed
    if (need_phv) {
      let wrap: boolean = false;
      if (rcon.wrap_option === REPLACE_WRAP_ALL) {
        // Caller told us to wrap all expressions in a PlaceHolderVar
        wrap = true;
      } else if (varattno === InvalidAttrNumber) {
        // Insert PlaceHolderVar for whole-tuple reference.  Notice
        // that we are wrapping one PlaceHolderVar around the whole
        // RowExpr, rather than putting one around each element of the
        // row.  This is because we need the expression to yield NULL,
        // not ROW(NULL,NULL,...) when it is forced to null by an
        // outer join.
        wrap = true;
      } else if (newnode !== null && newnode.type === T_Var && (newnode as any as Var).varlevelsup === 0) {
        // Simple Vars always escape being wrapped, unless they are
        // lateral references to something outside the subquery being
        // pulled up and the referenced rel is not under the same
        // lowest nulling outer join.
        wrap = false;
        if (rcon.target_rte.lateral && !bms_is_member((newnode as any as Var).varno, rcon.relids)) {
          const nullinfo: nullingrel_info = rcon.nullinfo;
          const lvarno: number = (newnode as any as Var).varno;
          if (!bms_is_subset(nullinfo.nullingrels[rcon.varno], nullinfo.nullingrels[lvarno])) {
            wrap = true;
          }
        }
      } else if (newnode !== null && newnode.type === T_PlaceHolderVar && (newnode as any as PlaceHolderVar).phlevelsup === 0) {
        // The same rules apply for a PlaceHolderVar
        wrap = false;
        if (rcon.target_rte.lateral && !bms_is_subset((newnode as any as PlaceHolderVar).phrels, rcon.relids)) {
          const nullinfo: nullingrel_info = rcon.nullinfo;
          const lvarnos: Bitmapset = (newnode as any as PlaceHolderVar).phrels;
          let lvarno: number = 0;
          lvarno = -1;
          while ((lvarno = bms_next_member(lvarnos, lvarno)) >= 0) {
            if (!bms_is_subset(nullinfo.nullingrels[rcon.varno], nullinfo.nullingrels[lvarno])) {
              wrap = true;
              break;
            }
          }
        }
      } else {
        // If the node contains Var(s) or PlaceHolderVar(s) of the
        // subquery being pulled up, or of rels that are under the
        // same lowest nulling outer join as the subquery, and does
        // not contain any non-strict constructs, then instead of
        // adding a PHV on top we can add the required nullingrels to
        // those Vars/PHVs.  (This is fundamentally a generalization
        // of the above cases for bare Vars and PHVs.)
        //
        // This test is somewhat expensive, but it avoids pessimizing
        // the plan in cases where the nullingrels get removed again
        // later by outer join reduction.
        //
        // Note that we don't force wrapping of expressions containing
        // lateral references, so long as they also contain Vars/PHVs
        // of the subquery, or of rels that are under the same lowest
        // nulling outer join as the subquery.  This is okay because
        // of the restriction to strict constructs: if those Vars/PHVs
        // have been forced to NULL by an outer join then the end
        // result of the expression will be NULL too, regardless of
        // the lateral references.  So it's not necessary to force the
        // expression to be evaluated below the outer join.  This can
        // be a very valuable optimization, because it may allow us to
        // avoid using a nested loop to pass the lateral reference
        // down.
        //
        // This analysis could be tighter: in particular, a non-strict
        // construct hidden within a lower-level PlaceHolderVar is not
        // reason to add another PHV.  But for now it doesn't seem
        // worth the code to be more exact.  This is also why it's
        // preferable to handle bare PHVs in the above branch, rather
        // than this branch.  We also prefer to handle bare Vars in a
        // separate branch, as it's cheaper this way and parallels the
        // handling of PHVs.
        //
        // For a LATERAL subquery, we have to check the actual var
        // membership of the node, but if it's non-lateral then any
        // level-zero var must belong to the subquery.
        let contain_nullable_vars: boolean = false;
        if (!rcon.target_rte.lateral) {
          if (contain_vars_of_level(newnode, 0)) {
            contain_nullable_vars = true;
          }
        } else {
          let all_varnos: Bitmapset = null;
          all_varnos = pull_varnos(rcon.root, newnode);
          if (bms_overlap(all_varnos, rcon.relids)) {
            contain_nullable_vars = true;
          } else {
            const nullinfo: nullingrel_info = rcon.nullinfo;
            let varno: number = 0;
            varno = -1;
            while ((varno = bms_next_member(all_varnos, varno)) >= 0) {
              if (bms_is_subset(nullinfo.nullingrels[rcon.varno], nullinfo.nullingrels[varno])) {
                contain_nullable_vars = true;
                break;
              }
            }
          }
        }
        if (contain_nullable_vars && !contain_nonstrict_functions(newnode)) {
          // No wrap needed
          wrap = false;
        } else {
          // Else wrap it in a PlaceHolderVar
          wrap = true;
        }
      }
      if (wrap) {
        newnode = make_placeholder_expr(rcon.root, newnode as any as Expr, bms_make_singleton(rcon.varno)) as any as Node;
        // Cache it if possible (ie, if the attno is in range, which
        // it probably always should be).
        if (varattno >= InvalidAttrNumber && varattno <= list_length(rcon.targetlist)) {
          rcon.rv_cache[varattno] = copyObjectImpl(newnode);
        }
      }
    }
  }
  // Propagate any varnullingrels into the replacement expression
  if (var_.varnullingrels !== null) {
    if (newnode.type === T_Var) {
      const newvar: Var = newnode as any as Var;
      newvar.varnullingrels = bms_add_members(newvar.varnullingrels, var_.varnullingrels);
    } else if (newnode.type === T_PlaceHolderVar) {
      const newphv: PlaceHolderVar = newnode as any as PlaceHolderVar;
      newphv.phnullingrels = bms_add_members(newphv.phnullingrels, var_.varnullingrels);
    } else {
      // There should be Vars/PHVs within the expression that we can
      // modify.  Vars/PHVs of the subquery should have the full
      // var->varnullingrels added to them, but if there are lateral
      // references within the expression, those must be marked with
      // only the nullingrels that potentially apply to them.  (This
      // corresponds to the fact that the expression will now be
      // evaluated at the join level of the Var that we are replacing:
      // the lateral references may have bubbled up through fewer outer
      // joins than the subquery's Vars have.  Per the discussion above,
      // we'll still get the right answers.)  That relid set could be
      // different for different lateral relations, so we have to do
      // this work for each one.
      //
      // (Currently, the restrictions in is_simple_subquery() mean that
      // at most we have to remove the lowest outer join's relid from
      // the nullingrels of a lateral reference.  However, we might
      // relax those restrictions someday, so let's do this right.)
      if (rcon.target_rte.lateral) {
        const nullinfo: nullingrel_info = rcon.nullinfo;
        let lvarnos: Bitmapset = null;
        let lvarno: number = 0;
        // Identify lateral varnos used within newnode.  We must do
        // this before injecting var->varnullingrels into the tree.
        lvarnos = pull_varnos(rcon.root, newnode);
        lvarnos = bms_del_members(lvarnos, rcon.relids);
        // For each one, add relevant nullingrels if any
        lvarno = -1;
        while ((lvarno = bms_next_member(lvarnos, lvarno)) >= 0) {
          let lnullingrels: Bitmapset = null;
          lnullingrels = bms_intersect(var_.varnullingrels, nullinfo.nullingrels[lvarno]);
          if (lnullingrels !== null) {
            newnode = add_nulling_relids(newnode, bms_make_singleton(lvarno), lnullingrels);
          }
        }
      }
      // Finally, deal with Vars/PHVs of the subquery itself
      newnode = add_nulling_relids(newnode, rcon.relids, var_.varnullingrels);
      // Assert we did put the varnullingrels into the expression
    }
  }
  // Must adjust varlevelsup if replaced Var is within a subquery
  if (var_.varlevelsup > 0) {
    IncrementVarSublevelsUp(newnode, var_.varlevelsup | 0, 0);
  }
  return newnode;
}

/**
 * Apply pullup variable replacement to a subquery
 *
 * This needs to be different from pullup_replace_vars() because
 * replace_rte_variables will think that it shouldn't increment sublevels_up
 * before entering the Query; so we need to call it with sublevels_up == 1.
 */
export function pullup_replace_vars_subquery(query: Query, context: pullup_replace_vars_context): Query {
  return replace_rte_variables(query as any as Node, context.varno, 1, pullup_replace_vars_callback, context, null) as any as Query;
}

/**
 * flatten_simple_union_all
 *   Try to optimize top-level UNION ALL structure into an appendrel
 *
 * If a query's setOperations tree consists entirely of simple UNION ALL
 * operations, flatten it into an append relation, which we can process more
 * intelligently than the general setops case.  Otherwise, do nothing.
 *
 * In most cases, this can succeed only for a top-level query, because for a
 * subquery in FROM, the parent query's invocation of pull_up_subqueries would
 * already have flattened the UNION via pull_up_simple_union_all.  But there
 * are a few cases we can support here but not in that code path, for example
 * when the subquery also contains ORDER BY.
 */
export function flatten_simple_union_all(root: PlannerInfo): void {
  const parse: Query = root.parse;
  let topop: SetOperationStmt = null;
  let leftmostjtnode: Node = null;
  let leftmostRTI: number = 0;
  let leftmostRTE: RangeTblEntry = null;
  let childRTI: number = 0;
  let childRTE: RangeTblEntry = null;
  let rtr: RangeTblRef = null;
  // Shouldn't be called unless query has setops
  topop = parse.setOperations as any as SetOperationStmt;
  // Can't optimize away a recursive UNION
  if (root.hasRecursion) {
    return;
  }
  // Recursively check the tree of set operations.  If not all UNION ALL
  // with identical column types, punt.
  if (!is_simple_union_all_recurse(topop as any as Node, parse, topop.colTypes)) {
    return;
  }
  // Locate the leftmost leaf query in the setops tree.  The upper query's
  // Vars all refer to this RTE (see transformSetOperationStmt).
  leftmostjtnode = topop.larg;
  while (leftmostjtnode !== null && leftmostjtnode.type === T_SetOperationStmt) {
    leftmostjtnode = (leftmostjtnode as any as SetOperationStmt).larg;
  }
  leftmostRTI = (leftmostjtnode as any as RangeTblRef).rtindex;
  leftmostRTE = list_nth(parse.rtable, leftmostRTI - 1);
  // Make a copy of the leftmost RTE and add it to the rtable.  This copy
  // will represent the leftmost leaf query in its capacity as a member of
  // the appendrel.  The original will represent the appendrel as a whole.
  // (We must do things this way because the upper query's Vars have to be
  // seen as referring to the whole appendrel.)
  childRTE = copyObjectImpl(leftmostRTE);
  parse.rtable = lappend(parse.rtable, childRTE);
  childRTI = list_length(parse.rtable);
  // Modify the setops tree to reference the child copy
  (leftmostjtnode as any as RangeTblRef).rtindex = childRTI;
  // Modify the formerly-leftmost RTE to mark it as an appendrel parent
  leftmostRTE.inh = true;
  // Form a RangeTblRef for the appendrel, and insert it into FROM.  The top
  // Query of a setops tree should have had an empty FromClause initially.
  rtr = makeNode(RangeTblRef, T_RangeTblRef);
  rtr.rtindex = leftmostRTI;
  parse.jointree.fromlist = list_make1_impl(T_List, list_make_ptr_cell(rtr));
  // Now pretend the query has no setops.  We must do this before trying to
  // do subquery pullup, because of Assert in pull_up_simple_subquery.
  parse.setOperations = null;
  // Build AppendRelInfo information, and apply pull_up_subqueries to the
  // leaf queries of the UNION ALL.  (We must do that now because they
  // weren't previously referenced by the jointree, and so were missed by
  // the main invocation of pull_up_subqueries.)
  pull_up_union_leaf_queries(topop as any as Node, root, leftmostRTI, parse, 0);
}

/**
 * reduce_outer_joins
 *   Attempt to reduce outer joins to plain inner joins.
 *
 * The idea here is that given a query like
 *   SELECT ... FROM a LEFT JOIN b ON (...) WHERE b.y = 42;
 * we can reduce the LEFT JOIN to a plain JOIN if the "=" operator in WHERE
 * is strict.  The strict operator will always return NULL, causing the outer
 * WHERE to fail, on any row where the LEFT JOIN filled in NULLs for b's
 * columns.  Therefore, there's no need for the join to produce null-extended
 * rows in the first place --- which makes it a plain join not an outer join.
 * (This scenario may not be very likely in a query written out by hand, but
 * it's reasonably likely when pushing quals down into complex views.)
 *
 * More generally, an outer join can be reduced in strength if there is a
 * strict qual above it in the qual tree that constrains a Var from the
 * nullable side of the join to be non-null.  (For FULL joins this applies
 * to each side separately.)
 *
 * Another transformation we apply here is to recognize cases like
 *   SELECT ... FROM a LEFT JOIN b ON (a.x = b.y) WHERE b.z IS NULL;
 * If we can prove that b.z must be non-null for any matching row, either
 * because the join clause is strict for b.z and b.z happens to be the join
 * key b.y, or because b.z is defined NOT NULL by table constraints and is
 * not nullable due to lower-level outer joins, then only null-extended rows
 * could pass the upper WHERE, and we can conclude that what the query is
 * really specifying is an anti-semijoin.  We change the join type from
 * JOIN_LEFT to JOIN_ANTI.  The IS NULL clause then becomes redundant, and
 * is removed at the end of this phase; see remove_redundant_nullability_quals.
 *
 * Also, we get rid of JOIN_RIGHT cases by flipping them around to become
 * JOIN_LEFT.  This saves some code here and in some later planner routines;
 * the main benefit is to reduce the number of jointypes that can appear in
 * SpecialJoinInfo nodes.  Note that we can still generate Paths and Plans
 * that use JOIN_RIGHT (or JOIN_RIGHT_ANTI) by switching the inputs again.
 *
 * To ease recognition of strict qual clauses, we require this routine to be
 * run after expression preprocessing (i.e., qual canonicalization and JOIN
 * alias-var expansion).
 */
export function reduce_outer_joins(root: PlannerInfo): void {
  let state1: reduce_outer_joins_pass1_state = null;
  let lc: ListCell = null;
  // To avoid doing strictness checks on more quals than necessary, we want
  // to stop descending the jointree as soon as there are no outer joins
  // below our current point.  This consideration forces a two-pass process.
  // The first pass gathers information about which base rels appear below
  // each side of each join clause, about whether there are outer join(s)
  // below each side of each join clause, and about which base rels are from
  // the nullable side of those outer join(s).  The second pass examines
  // qual clauses and changes join types as it descends the tree.
  state1 = reduce_outer_joins_pass1(root.parse.jointree as any as Node);
  // planner.c shouldn't have called me if no outer joins
  if (state1 === null || !state1.contains_outer) {
    throw elog(21, $c, 3335, 'reduce_outer_joins')("so where are the outer joins?");
  }
  const state2 = new reduce_outer_joins_pass2_state();
  state2.inner_reduced = null;
  state2.partial_reduced = null;
  state2.anti_reduced = null;
  reduce_outer_joins_pass2(root.parse.jointree as any as Node, state1, state2, root, null, null);
  // If we successfully reduced the strength of any outer joins, we must
  // remove references to those joins as nulling rels.  This is handled as
  // an additional pass, for simplicity and because we can handle all
  // fully-reduced joins in a single pass over the parse tree.
  if (state2.inner_reduced !== null) {
    root.parse = remove_nulling_relids(root.parse as any as Node, state2.inner_reduced, null) as any as Query;
    // There could be references in the append_rel_list, too
    root.append_rel_list = remove_nulling_relids(root.append_rel_list as any as Node, state2.inner_reduced, null) as any as List;
  }
  // Partially-reduced full joins have to be done one at a time, since
  // they'll each need a different setting of except_relids.
  for (let lc__state = { l: state2.partial_reduced, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const statep: reduce_outer_joins_partial_state = lc.ptr_value;
    const full_join_relids: Bitmapset = bms_make_singleton(statep.full_join_rti);
    root.parse = remove_nulling_relids(root.parse as any as Node, full_join_relids, statep.unreduced_side) as any as Query;
    root.append_rel_list = remove_nulling_relids(root.append_rel_list as any as Node, full_join_relids, statep.unreduced_side) as any as List;
  }
  // Finally, remove any quals made redundant by reducing outer joins to
  // antijoins.
  if (state2.anti_reduced !== null) {
    remove_redundant_nullability_quals(root.parse.jointree as any as Node, state2.anti_reduced);
  }
}

/**
 * remove_redundant_nullability_quals
 *   Remove quals made redundant by reducing outer joins to antijoins.
 *
 * An IS NULL qual on a Var from the nullable side of a lower antijoin is
 * necessarily true.  Keeping such a qual would not be wrong, but it would
 * generate bogus selectivity estimates, and it could prevent join removal
 * from later removing the rel(s) it references.
 */
export function remove_redundant_nullability_quals(jtnode: Node, antijoins: Bitmapset): void {
  if (jtnode === null) {
    return;
  }
  if (jtnode.type === T_RangeTblRef) {
    // nothing to do here
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      remove_redundant_nullability_quals(l.ptr_value, antijoins);
    }
    f.quals = strip_redundant_nullability_quals(f.quals, antijoins);
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    remove_redundant_nullability_quals(j.larg, antijoins);
    remove_redundant_nullability_quals(j.rarg, antijoins);
    j.quals = strip_redundant_nullability_quals(j.quals, antijoins);
  } else {
    throw elog(21, $c, 3428, 'remove_redundant_nullability_quals')("unrecognized jointree node type: %d", jtnode.type | 0);
  }
}

/**
 * strip_redundant_nullability_quals
 *   Strip redundant IS NULL quals from one implicit-AND qual list.
 */
export function strip_redundant_nullability_quals(quals: Node, antijoins: Bitmapset): Node {
  let newquals: List = null;
  {
    let clause: Node = null;
    let clause__outerloop: Node = intPtr(1);
    for (; clause__outerloop; clause__outerloop = null) {
      for (let clause__state = { l: quals as any as List, i: 0 } as ForEachState; clause__state.l !== null && clause__state.i < clause__state.l.length && (clause = ListCell.at(clause__state.l.elements, clause__state.i).ptr_value, true); clause__state.i++) {
        const var_: Var = find_forced_null_var(clause);
        if (var_ !== null && bms_overlap(var_.varnullingrels, antijoins)) {
          continue;
        }
        newquals = lappend(newquals, clause);
      }
    }
  }
  return newquals as any as Node;
}

/**
 * reduce_outer_joins_pass1 - phase 1 data collection
 *
 * Returns a state node describing the given jointree node.
 */
export function reduce_outer_joins_pass1(jtnode: Node): reduce_outer_joins_pass1_state {
  let result: reduce_outer_joins_pass1_state = null;
  result = new reduce_outer_joins_pass1_state();
  result.relids = null;
  result.contains_outer = false;
  result.nullable_rels = null;
  result.sub_states = null;
  if (jtnode === null) {
    return result;
  }
  if (jtnode.type === T_RangeTblRef) {
    const varno: number = (jtnode as any as RangeTblRef).rtindex;
    result.relids = bms_make_singleton(varno);
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      let sub_state: reduce_outer_joins_pass1_state = null;
      sub_state = reduce_outer_joins_pass1(l.ptr_value);
      result.relids = bms_add_members(result.relids, sub_state.relids);
      result.contains_outer = (+result.contains_outer | +sub_state.contains_outer) !== 0;
      result.nullable_rels = bms_add_members(result.nullable_rels, sub_state.nullable_rels);
      result.sub_states = lappend(result.sub_states, sub_state);
    }
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    let left_state: reduce_outer_joins_pass1_state = null;
    let right_state: reduce_outer_joins_pass1_state = null;
    // Recurse to children
    left_state = reduce_outer_joins_pass1(j.larg);
    right_state = reduce_outer_joins_pass1(j.rarg);
    // join's own RT index is not wanted in result->relids
    result.relids = bms_union(left_state.relids, right_state.relids);
    // Store children's states for pass 2
    result.sub_states = list_make2_impl(T_List, list_make_ptr_cell(left_state), list_make_ptr_cell(right_state));
    // Collect outer join information
    switch (j.jointype) {
      case JOIN_INNER:
      case JOIN_SEMI:
        // No new nullability; propagate state from children
        result.contains_outer = left_state.contains_outer || right_state.contains_outer;
        result.nullable_rels = bms_union(left_state.nullable_rels, right_state.nullable_rels);
        break;
      case JOIN_LEFT:
      case JOIN_ANTI:
        // RHS is nullable; LHS keeps existing status
        result.contains_outer = true;
        result.nullable_rels = bms_union(left_state.nullable_rels, right_state.relids);
        break;
      case JOIN_RIGHT:
        // LHS is nullable; RHS keeps existing status
        result.contains_outer = true;
        result.nullable_rels = bms_union(left_state.relids, right_state.nullable_rels);
        break;
      case JOIN_FULL:
        // Both sides are nullable
        result.contains_outer = true;
        result.nullable_rels = bms_union(left_state.relids, right_state.relids);
        break;
      default:
        throw elog(21, $c, 3541, 'reduce_outer_joins_pass1')("unrecognized join type: %d", j.jointype | 0);
        break;
    }
  } else {
    throw elog(21, $c, 3547, 'reduce_outer_joins_pass1')("unrecognized node type: %d", jtnode.type | 0);
  }
  return result;
}

/**
 * reduce_outer_joins_pass2 - phase 2 processing
 *
 * jtnode: current jointree node
 * state1: state data collected by phase 1 for this node
 * state2: where to accumulate info about successfully-reduced joins
 * root: toplevel planner state
 * nonnullable_rels: set of base relids forced non-null by upper quals
 * forced_null_vars: multibitmapset of Vars forced null by upper quals
 *
 * Returns info in state2 about outer joins that were successfully simplified.
 * Joins that were fully reduced to inner joins are all added to
 * state2->inner_reduced, and joins that became antijoins are all added to
 * state2->anti_reduced.  If a full join is reduced to a left join, it also
 * needs its own entry in state2->partial_reduced, since that will require
 * custom processing to remove only the correct nullingrel markers.
 */
export function reduce_outer_joins_pass2(jtnode: Node, state1: reduce_outer_joins_pass1_state, state2: reduce_outer_joins_pass2_state, root: PlannerInfo, nonnullable_rels: Bitmapset, forced_null_vars: List): void {
  // pass 2 should never descend as far as an empty subnode or base rel,
  // because it's only called on subtrees marked as contains_outer.
  if (jtnode === null) {
    throw elog(21, $c, 3582, 'reduce_outer_joins_pass2')("reached empty jointree");
  }
  if (jtnode.type === T_RangeTblRef) {
    throw elog(21, $c, 3584, 'reduce_outer_joins_pass2')("reached base rel");
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    let s: ListCell = null;
    let pass_nonnullable_rels: Bitmapset = null;
    let pass_forced_null_vars: List = null;
    // Scan quals to see if we can add any constraints
    pass_nonnullable_rels = find_nonnullable_rels(f.quals);
    pass_nonnullable_rels = bms_add_members(pass_nonnullable_rels, nonnullable_rels);
    pass_forced_null_vars = find_forced_null_vars(f.quals);
    pass_forced_null_vars = mbms_add_members(pass_forced_null_vars, forced_null_vars);
    // And recurse --- but only into interesting subtrees
    for (let l__state = { l1: f.fromlist, l2: state1.sub_states, i: 0 } as ForBothState; (l = l__state.l1 !== null && l__state.i < l__state.l1.length ? ListCell.at(l__state.l1.elements, l__state.i) : null, s = l__state.l2 !== null && l__state.i < l__state.l2.length ? ListCell.at(l__state.l2.elements, l__state.i) : null, l !== null && s !== null); l__state.i++) {
      const sub_state: reduce_outer_joins_pass1_state = s.ptr_value;
      if (sub_state.contains_outer) {
        reduce_outer_joins_pass2(l.ptr_value, sub_state, state2, root, pass_nonnullable_rels, pass_forced_null_vars);
      }
    }
    bms_free(pass_nonnullable_rels);
    // can't so easily clean up var lists, unfortunately
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    const rtindex: number = j.rtindex;
    let jointype: JoinType = j.jointype;
    let left_state: reduce_outer_joins_pass1_state = list_nth_cell(state1.sub_states, 0).ptr_value;
    let right_state: reduce_outer_joins_pass1_state = list_nth_cell(state1.sub_states, 1).ptr_value;
    // Can we simplify this join?
    switch (jointype) {
      case JOIN_INNER:
        break;
      case JOIN_LEFT:
        if (bms_overlap(nonnullable_rels, right_state.relids)) {
          jointype = JOIN_INNER;
        }
        break;
      case JOIN_RIGHT:
        if (bms_overlap(nonnullable_rels, left_state.relids)) {
          jointype = JOIN_INNER;
        }
        break;
      case JOIN_FULL:
        if (bms_overlap(nonnullable_rels, left_state.relids)) {
          if (bms_overlap(nonnullable_rels, right_state.relids)) {
            jointype = JOIN_INNER;
          } else {
            jointype = JOIN_LEFT;
            // Also report partial reduction in state2
            report_reduced_full_join(state2, rtindex, right_state.relids);
          }
        } else {
          if (bms_overlap(nonnullable_rels, right_state.relids)) {
            jointype = JOIN_RIGHT;
            // Also report partial reduction in state2
            report_reduced_full_join(state2, rtindex, left_state.relids);
          }
        }
        break;
      case JOIN_SEMI:
      case JOIN_ANTI:
        // These could only have been introduced by pull_up_sublinks,
        // so there's no way that upper quals could refer to their
        // righthand sides, and no point in checking.  We don't expect
        // to see JOIN_RIGHT_SEMI or JOIN_RIGHT_ANTI yet.
        break;
      default:
        throw elog(21, $c, 3671, 'reduce_outer_joins_pass2')("unrecognized join type: %d", jointype | 0);
        break;
    }
    // Convert JOIN_RIGHT to JOIN_LEFT.  Note that in the case where we
    // reduced JOIN_FULL to JOIN_RIGHT, this will mean the JoinExpr no
    // longer matches the internal ordering of any CoalesceExpr's built to
    // represent merged join variables.  We don't care about that at
    // present, but be wary of it ...
    if (jointype === JOIN_RIGHT) {
      let tmparg: Node = null;
      tmparg = j.larg;
      j.larg = j.rarg;
      j.rarg = tmparg;
      jointype = JOIN_LEFT;
      right_state = list_nth_cell(state1.sub_states, 0).ptr_value;
      left_state = list_nth_cell(state1.sub_states, 1).ptr_value;
    }
    // See if we can reduce JOIN_LEFT to JOIN_ANTI.  This is the case if
    // any var from the RHS was forced null by higher qual levels, but is
    // known to be non-nullable.  We detect this either by seeing if the
    // join's own quals are strict for the var, or by checking if the var
    // is defined NOT NULL by table constraints (being careful to exclude
    // vars that are nullable due to lower-level outer joins).  In either
    // case, the only way the higher qual clause's requirement for NULL
    // can be met is if the join fails to match, producing a null-extended
    // row.  Thus, we can treat this as an anti-join.
    if (jointype === JOIN_LEFT && forced_null_vars !== null) {
      let nonnullable_vars: List = null;
      let overlap: Bitmapset = null;
      // Find Vars in j->quals that must be non-null in joined rows
      nonnullable_vars = find_nonnullable_vars(j.quals);
      // It's not sufficient to check whether nonnullable_vars and
      // forced_null_vars overlap: we need to know if the overlap
      // includes any RHS variables.
      //
      // Also check if any forced-null var is defined NOT NULL by table
      // constraints.
      overlap = mbms_overlap_sets(nonnullable_vars, forced_null_vars);
      if (bms_overlap(overlap, right_state.relids) || has_notnull_forced_var(root, forced_null_vars, right_state)) {
        jointype = JOIN_ANTI;
      }
    }
    // Apply the jointype change, if any, to both jointree node and RTE.
    // Also, if we changed an RTE to INNER, add its RTI to inner_reduced;
    // if we changed it to ANTI, add its RTI to anti_reduced.
    if (rtindex !== 0 && jointype !== j.jointype) {
      const rte: RangeTblEntry = list_nth(root.parse.rtable, rtindex - 1);
      rte.jointype = jointype;
      if (jointype === JOIN_INNER) {
        state2.inner_reduced = bms_add_member(state2.inner_reduced, rtindex);
      } else if (jointype === JOIN_ANTI) {
        state2.anti_reduced = bms_add_member(state2.anti_reduced, rtindex);
      }
    }
    j.jointype = jointype;
    // Only recurse if there's more to do below here
    if (left_state.contains_outer || right_state.contains_outer) {
      let local_nonnullable_rels: Bitmapset = null;
      let local_forced_null_vars: List = null;
      let pass_nonnullable_rels: Bitmapset = null;
      let pass_forced_null_vars: List = null;
      // If this join is (now) inner, we can add any constraints its
      // quals provide to those we got from above.  But if it is outer,
      // we can pass down the local constraints only into the nullable
      // side, because an outer join never eliminates any rows from its
      // non-nullable side.  Also, there is no point in passing upper
      // constraints into the nullable side, since if there were any
      // we'd have been able to reduce the join.  (In the case of upper
      // forced-null constraints, we *must not* pass them into the
      // nullable side --- they either applied here, or not.) The upshot
      // is that we pass either the local or the upper constraints,
      // never both, to the children of an outer join.
      //
      // Note that a SEMI join works like an inner join here: it's okay
      // to pass down both local and upper constraints.  (There can't be
      // any upper constraints affecting its inner side, but it's not
      // worth having a separate code path to avoid passing them.)
      //
      // At a FULL join we just punt and pass nothing down --- is it
      // possible to be smarter?
      if (jointype !== JOIN_FULL) {
        local_nonnullable_rels = find_nonnullable_rels(j.quals);
        local_forced_null_vars = find_forced_null_vars(j.quals);
        if (jointype === JOIN_INNER || jointype === JOIN_SEMI) {
          // OK to merge upper and local constraints
          local_nonnullable_rels = bms_add_members(local_nonnullable_rels, nonnullable_rels);
          local_forced_null_vars = mbms_add_members(local_forced_null_vars, forced_null_vars);
        }
      } else {
        // no use in calculating these
        local_nonnullable_rels = null;
        local_forced_null_vars = null;
      }
      if (left_state.contains_outer) {
        if (jointype === JOIN_INNER || jointype === JOIN_SEMI) {
          // pass union of local and upper constraints
          pass_nonnullable_rels = local_nonnullable_rels;
          pass_forced_null_vars = local_forced_null_vars;
        } else if (jointype !== JOIN_FULL) {
          // ie, LEFT or ANTI
          // can't pass local constraints to non-nullable side
          pass_nonnullable_rels = nonnullable_rels;
          pass_forced_null_vars = forced_null_vars;
        } else {
          // no constraints pass through JOIN_FULL
          pass_nonnullable_rels = null;
          pass_forced_null_vars = null;
        }
        reduce_outer_joins_pass2(j.larg, left_state, state2, root, pass_nonnullable_rels, pass_forced_null_vars);
      }
      if (right_state.contains_outer) {
        if (jointype !== JOIN_FULL) {
          // ie, INNER/LEFT/SEMI/ANTI
          // pass appropriate constraints, per comment above
          pass_nonnullable_rels = local_nonnullable_rels;
          pass_forced_null_vars = local_forced_null_vars;
        } else {
          // no constraints pass through JOIN_FULL
          pass_nonnullable_rels = null;
          pass_forced_null_vars = null;
        }
        reduce_outer_joins_pass2(j.rarg, right_state, state2, root, pass_nonnullable_rels, pass_forced_null_vars);
      }
      bms_free(local_nonnullable_rels);
    }
  } else {
    throw elog(21, $c, 3847, 'reduce_outer_joins_pass2')("unrecognized node type: %d", jtnode.type | 0);
  }
}

/** Helper for reduce_outer_joins_pass2 */
export function report_reduced_full_join(state2: reduce_outer_joins_pass2_state, rtindex: number, relids: Bitmapset): void {
  let statep: reduce_outer_joins_partial_state = null;
  statep = new reduce_outer_joins_partial_state();
  statep.full_join_rti = rtindex;
  statep.unreduced_side = relids;
  state2.partial_reduced = lappend(state2.partial_reduced, statep);
}

/**
 * has_notnull_forced_var
 *   Check if "forced_null_vars" contains any Vars belonging to the subtree
 *   indicated by "right_state" that are known to be non-nullable due to
 *   table constraints.
 *
 * Note that we must also consider the situation where a NOT NULL Var can be
 * nulled by lower-level outer joins.
 *
 * Helper for reduce_outer_joins_pass2.
 */
export function has_notnull_forced_var(root: PlannerInfo, forced_null_vars: List, right_state: reduce_outer_joins_pass1_state): boolean {
  let varno: number = -1;
  {
    let attrs: Bitmapset = null;
    let attrs__outerloop: Bitmapset = intPtr(1);
    for (; attrs__outerloop; attrs__outerloop = null) {
      for (let attrs__state = { l: forced_null_vars, i: 0 } as ForEachState; attrs__state.l !== null && attrs__state.i < attrs__state.l.length && (attrs = ListCell.at(attrs__state.l.elements, attrs__state.i).ptr_value, true); attrs__state.i++) {
        let rte: RangeTblEntry = null;
        let notnullattnums: Bitmapset = null;
        let forcednullattnums: Bitmapset = null;
        let attno: number = 0;
        varno++;
        // Skip empty bitmaps
        if (attrs === null) {
          continue;
        }
        // Skip Vars that do not belong to the target relations
        if (!bms_is_member(varno, right_state.relids)) {
          continue;
        }
        // Skip Vars that can be nulled by lower-level outer joins within the
        // given subtree.  These Vars might be NULL even if the schema defines
        // them as NOT NULL.
        if (bms_is_member(varno, right_state.nullable_rels)) {
          continue;
        }
        // Iterate over attributes and adjust the bitmap indexes by
        // FirstLowInvalidHeapAttributeNumber to get the actual attribute
        // numbers.
        attno = -1;
        while ((attno = bms_next_member(attrs, attno)) >= 0) {
          const real_attno: AttrNumber = toInt16(attno + FirstLowInvalidHeapAttributeNumber);
          // system columns cannot be NULL
          if (real_attno < 0) {
            return true;
          }
          forcednullattnums = bms_add_member(forcednullattnums, real_attno);
        }
        rte = list_nth(root.parse.rtable, varno - 1);
        // We can only reason about ordinary relations
        if (rte.rtekind !== RTE_RELATION) {
          bms_free(forcednullattnums);
          continue;
        }
        // We must skip inheritance parent tables, as some child tables may
        // have a NOT NULL constraint for a column while others may not.  This
        // cannot happen with partitioned tables, though.
        if (rte.inh && rte.relkind !== RELKIND_PARTITIONED_TABLE) {
          bms_free(forcednullattnums);
          continue;
        }
        // Get the column not-null constraint information for this relation
        notnullattnums = find_relation_notnullatts(root, rte.relid);
        // Check if any forced-null attributes are defined as NOT NULL by
        // table constraints.
        if (bms_overlap(notnullattnums, forcednullattnums)) {
          bms_free(forcednullattnums);
          return true;
        }
        bms_free(forcednullattnums);
      }
    }
  }
  return false;
}

/**
 * remove_useless_result_rtes
 *   Attempt to remove RTE_RESULT RTEs from the join tree.
 *   Also, elide single-child FromExprs where possible.
 *
 * We can remove RTE_RESULT entries from the join tree using the knowledge
 * that RTE_RESULT returns exactly one row and has no output columns.  Hence,
 * if one is inner-joined to anything else, we can delete it.  Optimizations
 * are also possible for some outer-join cases, as detailed below.
 *
 * This pass also replaces single-child FromExprs with their child node
 * where possible.  It's appropriate to do that here and not earlier because
 * RTE_RESULT removal might reduce a multiple-child FromExpr to have only one
 * child.  We can remove such a FromExpr if its quals are empty, or if it's
 * semantically valid to merge the quals into those of the parent node.
 * While removing unnecessary join tree nodes has some micro-efficiency value,
 * the real reason to do this is to eliminate cases where the nullable side of
 * an outer join node is a FromExpr whose single child is another outer join.
 * To correctly determine whether the two outer joins can commute,
 * deconstruct_jointree() must treat any quals of such a FromExpr as being
 * degenerate quals of the upper outer join.  The best way to do that is to
 * make them actually *be* quals of the upper join, by dropping the FromExpr
 * and hoisting the quals up into the upper join's quals.  (Note that there is
 * no hazard when the intermediate FromExpr has multiple children, since then
 * it represents an inner join that cannot commute with the upper outer join.)
 * As long as we have to do that, we might as well elide such FromExprs
 * everywhere.
 *
 * Some of these optimizations depend on recognizing empty (constant-true)
 * quals for FromExprs and JoinExprs.  That makes it useful to apply this
 * optimization pass after expression preprocessing, since that will have
 * eliminated constant-true quals, allowing more cases to be recognized as
 * optimizable.  What's more, the usual reason for an RTE_RESULT to be present
 * is that we pulled up a subquery or VALUES clause, thus very possibly
 * replacing Vars with constants, making it more likely that a qual can be
 * reduced to constant true.  Also, because some optimizations depend on
 * the outer-join type, it's best to have done reduce_outer_joins() first.
 *
 * A PlaceHolderVar referencing an RTE_RESULT RTE poses an obstacle to this
 * process: we must remove the RTE_RESULT's relid from the PHV's phrels, but
 * we must not reduce the phrels set to empty.  If that would happen, and
 * the RTE_RESULT is an immediate child of an outer join, we have to give up
 * and not remove the RTE_RESULT: there is noplace else to evaluate the
 * PlaceHolderVar.  (That is, in such cases the RTE_RESULT *does* have output
 * columns.)  But if the RTE_RESULT is an immediate child of an inner join,
 * we can usually change the PlaceHolderVar's phrels so as to evaluate it at
 * the inner join instead.  This is OK because we really only care that PHVs
 * are evaluated above or below the correct outer joins.  We can't, however,
 * postpone the evaluation of a PHV to above where it is used; so there are
 * some checks below on whether output PHVs are laterally referenced in the
 * other join input rel(s).
 *
 * We used to try to do this work as part of pull_up_subqueries() where the
 * potentially-optimizable cases get introduced; but it's way simpler, and
 * more effective, to do it separately.
 */
export function remove_useless_result_rtes(root: PlannerInfo): void {
  let baserels: Bitmapset = null;
  const dropped_outer_joins = [null] as Arr<Bitmapset>;
  let cell: ListCell = null;
  // We'll need the set of baserels in the jointree to perform
  // find_dependent_phvs() checks.  But if there are no PHVs anywhere in the
  // query, those checks are no-ops, so we can skip the work.
  if (root.glob.lastPHId !== 0) {
    baserels = get_relids_in_jointree(root.parse.jointree as any as Node, false, false);
  }
  // Top level of jointree must always be a FromExpr
  // Recurse ...
  root.parse.jointree = remove_useless_results_recurse(root, root.parse.jointree as any as Node, baserels, null, dropped_outer_joins) as any as FromExpr;
  // We should still have a FromExpr
  // If we removed any outer-join nodes from the jointree, run around and
  // remove references to those joins as nulling rels.  (There could be such
  // references in PHVs that we pulled up out of the original subquery that
  // the RESULT rel replaced.  This is kosher on the grounds that we now
  // know that such an outer join wouldn't really have nulled anything.)  We
  // don't do this during the main recursion, for simplicity and because we
  // can handle all such joins in a single pass over the parse tree.
  if (dropped_outer_joins[0] !== null) {
    root.parse = remove_nulling_relids(root.parse as any as Node, dropped_outer_joins[0], null) as any as Query;
    // There could be references in the append_rel_list, too
    root.append_rel_list = remove_nulling_relids(root.append_rel_list as any as Node, dropped_outer_joins[0], null) as any as List;
  }
  // Remove any PlanRowMark referencing an RTE_RESULT RTE.  We obviously
  // must do that for any RTE_RESULT that we just removed.  But one for a
  // RTE that we did not remove can be dropped anyway: since the RTE has
  // only one possible output row, there is no need for EPQ to mark and
  // restore that row.
  //
  // It's necessary, not optional, to remove the PlanRowMark for a surviving
  // RTE_RESULT RTE; otherwise we'll generate a whole-row Var for the
  // RTE_RESULT, which the executor has no support for.
  for (let cell__state = { l: root.rowMarks, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const rc: PlanRowMark = cell.ptr_value;
    if (list_nth(root.parse.rtable, (rc.rti - 1) >>> 0 | 0).rtekind === RTE_RESULT) {
      root.rowMarks = cell__state.l = list_delete_nth_cell(root.rowMarks, cell__state.i--);
    }
  }
}

/**
 * remove_useless_results_recurse
 *   Recursive guts of remove_useless_result_rtes.
 *
 * This recursively processes the jointree and returns a modified jointree.
 * In addition, the RT indexes of any removed outer-join nodes are added to
 * *dropped_outer_joins.
 *
 * jtnode is the current jointree node.  If it could be valid to merge
 * its quals into those of the parent node, parent_quals should point to
 * the parent's quals list; otherwise, pass NULL for parent_quals.
 * (Note that in some cases, parent_quals points to the quals of a parent
 * more than one level up in the tree.)
 *
 * baserels is the set of base (non-join) RT indexes in the whole jointree;
 * it can be NULL if the query contains no PHVs.
 */
export function remove_useless_results_recurse(root: PlannerInfo, jtnode: Node, baserels: Bitmapset, parent_quals: Arr<Node>, dropped_outer_joins: Arr<Bitmapset>): Node {
  if (jtnode.type === T_RangeTblRef) {
    // Can't immediately do anything with a RangeTblRef
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let result_relids: Bitmapset = null;
    let cell: ListCell = null;
    // We can drop RTE_RESULT rels from the fromlist so long as at least
    // one child remains, since joining to a one-row table changes
    // nothing.  (But we can't drop a RTE_RESULT that computes PHV(s) that
    // are needed by some sibling.  The cleanup transformation below would
    // reassign the PHVs to be computed at the join, which is too late for
    // the sibling's use.)  The easiest way to mechanize this rule is to
    // modify the list in-place.
    for (let cell__state = { l: f.fromlist, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      let child: Node = cell.ptr_value;
      let varno: number = 0;
      // Recursively transform child, allowing it to push up quals ...
      child = remove_useless_results_recurse(root, child, baserels, f.quals$, dropped_outer_joins);
      // ... and stick it back into the tree
      cell.ptr_value = child;
      // If it's an RTE_RESULT with at least one sibling, and no sibling
      // references dependent PHVs, we can drop it.  We don't yet know
      // what the inner join's final relid set will be, so postpone
      // cleanup of PHVs etc till after this loop.
      if (list_length(f.fromlist) > 1 && (varno = get_result_relid(root, child)) !== 0 && !find_dependent_phvs_in_jointree(root, f as any as Node, varno, baserels)) {
        f.fromlist = cell__state.l = list_delete_nth_cell(f.fromlist, cell__state.i--);
        result_relids = bms_add_member(result_relids, varno);
      }
    }
    // Clean up if we dropped any RTE_RESULT RTEs.  This is a bit
    // inefficient if there's more than one, but it seems better to
    // optimize the support code for the single-relid case.
    if (result_relids) {
      let varno: number = -1;
      while ((varno = bms_next_member(result_relids, varno)) >= 0) {
        remove_result_refs(root, varno, f as any as Node);
      }
    }
    // If the FromExpr now has only one child, see if we can elide it.
    // This is always valid if there are no quals, except at the top of
    // the jointree (since Query.jointree is required to point to a
    // FromExpr).  Otherwise, we can do it if we can push the quals up to
    // the parent node.
    //
    // Note: while it would not be terribly hard to generalize this
    // transformation to merge multi-child FromExprs into their parent
    // FromExpr, that risks making the parent join too expensive to plan.
    // We leave it to later processing to decide heuristically whether
    // that's a good idea.  Pulling up a single child is always OK,
    // however.
    if (list_length(f.fromlist) === 1 && f !== root.parse.jointree && (f.quals === null || parent_quals !== null)) {
      // Merge any quals up to parent.  They should be in implicit-AND
      // format by now, so we just need to concatenate lists.  Put the
      // child quals at the front, on the grounds that they should
      // nominally be evaluated earlier.
      if (f.quals !== null) {
        parent_quals[0] = list_concat(f.quals as any as List, parent_quals[0] as any as List) as any as Node;
      }
      return list_nth_cell(f.fromlist, 0).ptr_value;
    }
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    let varno: number = 0;
    // First, recurse.  We can absorb pushed-up FromExpr quals from either
    // child into this node if the jointype is INNER, since then this is
    // equivalent to a FromExpr.  When the jointype is LEFT, we can absorb
    // quals from the RHS child into the current node, as they're
    // essentially degenerate quals of the outer join.  Moreover, if we've
    // been passed down a parent_quals pointer then we can allow quals of
    // the LHS child to be absorbed into the parent.  (This is important
    // to ensure we remove single-child FromExprs immediately below
    // commutable left joins.)  For other jointypes, we can't move child
    // quals up, or at least there's no particular reason to.
    j.larg = remove_useless_results_recurse(root, j.larg, baserels, j.jointype === JOIN_INNER ? j.quals$ : j.jointype === JOIN_LEFT ? parent_quals : null, dropped_outer_joins);
    j.rarg = remove_useless_results_recurse(root, j.rarg, baserels, j.jointype === JOIN_INNER || j.jointype === JOIN_LEFT ? j.quals$ : null, dropped_outer_joins);
    // Apply join-type-specific optimization rules
    switch (j.jointype) {
      case JOIN_INNER:
        // An inner join is equivalent to a FromExpr, so if either
        // side was simplified to an RTE_RESULT rel, we can replace
        // the join with a FromExpr with just the other side.
        // Furthermore, we can elide that FromExpr according to the
        // same rules as above.
        //
        // Just as in the FromExpr case, we can't simplify if the
        // other input rel references any PHVs that are marked as to
        // be evaluated at the RTE_RESULT rel, because we can't
        // postpone their evaluation in that case.  But we only have
        // to check this in cases where it's syntactically legal for
        // the other input to have a LATERAL reference to the
        // RTE_RESULT rel.  Only RHSes of inner and left joins are
        // allowed to have such refs.
        if ((varno = get_result_relid(root, j.larg)) !== 0 && !find_dependent_phvs_in_jointree(root, j.rarg, varno, baserels)) {
          remove_result_refs(root, varno, j.rarg);
          if (j.quals !== null && parent_quals === null) {
            jtnode = makeFromExpr(list_make1_impl(T_List, list_make_ptr_cell(j.rarg)), j.quals) as any as Node;
          } else {
            // Merge any quals up to parent
            if (j.quals !== null) {
              parent_quals[0] = list_concat(j.quals as any as List, parent_quals[0] as any as List) as any as Node;
            }
            jtnode = j.rarg;
          }
        } else if ((varno = get_result_relid(root, j.rarg)) !== 0) {
          remove_result_refs(root, varno, j.larg);
          if (j.quals !== null && parent_quals === null) {
            jtnode = makeFromExpr(list_make1_impl(T_List, list_make_ptr_cell(j.larg)), j.quals) as any as Node;
          } else {
            // Merge any quals up to parent
            if (j.quals !== null) {
              parent_quals[0] = list_concat(j.quals as any as List, parent_quals[0] as any as List) as any as Node;
            }
            jtnode = j.larg;
          }
        }
        break;
      case JOIN_LEFT:
        // We can simplify this case if the RHS is an RTE_RESULT, with
        // two different possibilities:
        //
        // If the qual is empty (JOIN ON TRUE), then the join can be
        // strength-reduced to a plain inner join, since each LHS row
        // necessarily has exactly one join partner.  So we can always
        // discard the RHS, much as in the JOIN_INNER case above.
        // (Again, the LHS could not contain a lateral reference to
        // the RHS.)
        //
        // Otherwise, it's still true that each LHS row should be
        // returned exactly once, and since the RHS returns no columns
        // (unless there are PHVs that have to be evaluated there), we
        // don't much care if it's null-extended or not.  So in this
        // case also, we can just ignore the qual and discard the left
        // join.
        if ((varno = get_result_relid(root, j.rarg)) !== 0 && (j.quals === null || !find_dependent_phvs(root, varno, baserels))) {
          remove_result_refs(root, varno, j.larg);
          dropped_outer_joins[0] = bms_add_member(dropped_outer_joins[0], j.rtindex);
          jtnode = j.larg;
        }
        break;
      case JOIN_SEMI:
        // We may simplify this case if the RHS is an RTE_RESULT; the
        // join qual becomes effectively just a filter qual for the
        // LHS, since we should either return the LHS row or not.  The
        // filter clause must go into a new FromExpr if we can't push
        // it up to the parent.
        //
        // There is a fine point about PHVs that are supposed to be
        // evaluated at the RHS.  Such PHVs could only appear in the
        // semijoin's qual, since the rest of the query cannot
        // reference any outputs of the semijoin's RHS.  Therefore,
        // they can't actually go to null before being examined, and
        // it'd be OK to just remove the PHV wrapping.  We don't have
        // infrastructure for that, but remove_result_refs() will
        // relabel them as to be evaluated at the LHS, which is fine.
        //
        // Also, we don't need to worry about removing traces of the
        // join's rtindex, since it hasn't got one.
        if ((varno = get_result_relid(root, j.rarg)) !== 0) {
          remove_result_refs(root, varno, j.larg);
          if (j.quals !== null && parent_quals === null) {
            jtnode = makeFromExpr(list_make1_impl(T_List, list_make_ptr_cell(j.larg)), j.quals) as any as Node;
          } else {
            // Merge any quals up to parent
            if (j.quals !== null) {
              parent_quals[0] = list_concat(j.quals as any as List, parent_quals[0] as any as List) as any as Node;
            }
            jtnode = j.larg;
          }
        }
        break;
      case JOIN_FULL:
      case JOIN_ANTI:
        // We have no special smarts for these cases
        break;
      default:
        // Note: JOIN_RIGHT should be gone at this point
        throw elog(21, $c, 4367, 'remove_useless_results_recurse')("unrecognized join type: %d", j.jointype | 0);
        break;
    }
  } else {
    throw elog(21, $c, 4373, 'remove_useless_results_recurse')("unrecognized node type: %d", jtnode.type | 0);
  }
  return jtnode;
}

/**
 * get_result_relid
 *   If jtnode is a RangeTblRef for an RTE_RESULT RTE, return its relid;
 *   otherwise return 0.
 */
export function get_result_relid(root: PlannerInfo, jtnode: Node): number {
  let varno: number = 0;
  if (jtnode.type !== T_RangeTblRef) {
    return 0;
  }
  varno = (jtnode as any as RangeTblRef).rtindex;
  if (list_nth(root.parse.rtable, varno - 1).rtekind !== RTE_RESULT) {
    return 0;
  }
  return varno;
}

/**
 * remove_result_refs
 *   Helper routine for dropping an unneeded RTE_RESULT RTE.
 *
 * This doesn't physically remove the RTE from the jointree, because that's
 * more easily handled in remove_useless_results_recurse.  What it does do
 * is the necessary cleanup in the rest of the tree: we must adjust any PHVs
 * that may reference the RTE.  Be sure to call this at a point where the
 * jointree is valid (no disconnected nodes).
 *
 * Note that we don't need to process the append_rel_list, since RTEs
 * referenced directly in the jointree won't be appendrel members.
 *
 * varno is the RTE_RESULT's relid.
 * newjtloc is the jointree location at which any PHVs referencing the
 * RTE_RESULT should be evaluated instead.
 */
export function remove_result_refs(root: PlannerInfo, varno: number, newjtloc: Node): void {
  // Fix up PlaceHolderVars as needed
  // If there are no PHVs anywhere, we can skip this bit
  if (root.glob.lastPHId !== 0) {
    let subrelids: Bitmapset = null;
    subrelids = get_relids_in_jointree(newjtloc, true, false);
    substitute_phv_relids(root.parse as any as Node, varno, subrelids);
    fix_append_rel_relids(root, varno, subrelids);
  }
  // We also need to remove any PlanRowMark referencing the RTE, but we
  // postpone that work until we return to remove_useless_result_rtes.
}

// find_dependent_phvs - are there any PlaceHolderVars whose base relids are
// exactly the given varno?
//
// We ignore outer-join relids present in a PHV's phrels, by intersecting
// with the caller-supplied "baserels" set.  This is necessary in part
// because some of the OJ relids may be stale, that is we may have
// already decided to remove those joins in remove_useless_result_rtes
// and not yet have cleaned their relid bits out of upper PHVs.
// But in general, it's the set of baserels that identify possible places
// to evaluate a PHV, and we mustn't let that go to empty.  (The caller is
// allowed to pass baserels as NULL if the query contains no PHVs at all,
// since then there is no work to do anyway.)
//
// find_dependent_phvs should be used when we want to see if there are
// any such PHVs anywhere in the Query.  Another use-case is to see if
// a subtree of the join tree needs such PHVs; but for that, we have
// to look not only at the join tree nodes themselves but at the
// referenced RTEs, and also inside any PHVs elsewhere in the Query that
// are evaluated within the subtree.  For that, use
// find_dependent_phvs_in_jointree.

// target relid, represented as a relid set

// base RT indexes in query, NULL if no PHVs

// base RT indexes of target's sibling rels

/** current nesting level */
export function find_dependent_phvs_walker(node: Node, context: find_dependent_phvs_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    if (phv.phlevelsup === context.sublevels_up >>> 0) {
      const phbaserels: Bitmapset = bms_intersect(phv.phrels, context.baserels);
      const match: boolean = bms_equal(context.relids, phbaserels);
      bms_free(phbaserels);
      if (match) {
        return true;
      }
    }
    // fall through to examine children
  }
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, find_dependent_phvs_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  // Shouldn't need to handle most planner auxiliary nodes here
  return expression_tree_walker_impl(node, find_dependent_phvs_walker as any, context);
}

/**
 * Look for PlaceHolderVars that are to be evaluated at some but not all of
 * context->siblingrels and contain a dependent PHV in their expressions.
 */
export function find_nested_dependent_phvs_walker(node: Node, context: find_dependent_phvs_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    if (phv.phlevelsup === context.sublevels_up >>> 0) {
      const phbaserels: Bitmapset = bms_intersect(phv.phrels, context.baserels);
      let match: boolean = false;
      match = !bms_is_subset(context.relids, phbaserels) && bms_overlap(phbaserels, context.siblingrels) && !bms_is_subset(context.siblingrels, phbaserels);
      bms_free(phbaserels);
      if (match && find_dependent_phvs_walker(phv.phexpr as any as Node, context)) {
        return true;
      }
    }
    // fall through to examine children
  }
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, find_nested_dependent_phvs_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, find_nested_dependent_phvs_walker as any, context);
}

export function find_dependent_phvs(root: PlannerInfo, varno: number, baserels: Bitmapset): boolean {
  // If there are no PHVs anywhere, we needn't work hard
  if (root.glob.lastPHId === 0) {
    return false;
  }
  const context = new find_dependent_phvs_context();
  context.relids = bms_make_singleton(varno);
  context.baserels = baserels;
  context.siblingrels = null;
  context.sublevels_up = 0;
  if (query_tree_walker_impl(root.parse, find_dependent_phvs_walker as any, context, 0)) {
    return true;
  }
  // The append_rel_list could be populated already, so check it too
  if (expression_tree_walker_impl(root.append_rel_list as any as Node, find_dependent_phvs_walker as any, context)) {
    return true;
  }
  return false;
}

export function find_dependent_phvs_in_jointree(root: PlannerInfo, node: Node, varno: number, baserels: Bitmapset): boolean {
  let subrelids: Bitmapset = null;
  let relid: number = 0;
  // If there are no PHVs anywhere, we needn't work hard
  if (root.glob.lastPHId === 0) {
    return false;
  }
  const context = new find_dependent_phvs_context();
  context.relids = bms_make_singleton(varno);
  context.baserels = baserels;
  context.siblingrels = null;
  context.sublevels_up = 0;
  // See if the jointree fragment itself contains references (in join quals)
  if (find_dependent_phvs_walker(node, context)) {
    return true;
  }
  // Otherwise, identify the set of referenced RTEs (we can ignore joins,
  // since they should be flattened already, so their join alias lists no
  // longer matter), and tediously check each RTE.  We can ignore RTEs that
  // are not marked LATERAL, though, since they couldn't possibly contain
  // any cross-references to other RTEs.
  subrelids = get_relids_in_jointree(node, false, false);
  relid = -1;
  while ((relid = bms_next_member(subrelids, relid)) >= 0) {
    const rte: RangeTblEntry = list_nth(root.parse.rtable, relid - 1);
    if (rte.lateral && range_table_entry_walker_impl(rte, find_dependent_phvs_walker as any, context, 0)) {
      return true;
    }
  }
  // Lastly, check for PHVs that are evaluated at some but not all of the
  // sibling rels and contain a dependent PHV.  Removing the RTE_RESULT
  // would move the dependent PHV up to the join of all the sibling rels, so
  // it would not yet be available where the outer PHV is evaluated.  The
  // outer PHV can appear anywhere in the query (e.g., in the targetlist),
  // so search the whole query.
  context.siblingrels = bms_del_member(subrelids, varno);
  if (query_tree_walker_impl(root.parse, find_nested_dependent_phvs_walker as any, context, 0)) {
    return true;
  }
  return false;
}

/**
 * substitute_phv_relids - adjust PlaceHolderVar relid sets after pulling up
 * a subquery or removing an RTE_RESULT jointree item
 *
 * Find any PlaceHolderVar nodes in the given tree that reference the
 * pulled-up relid, and change them to reference the replacement relid(s).
 *
 * NOTE: although this has the form of a walker, we cheat and modify the
 * nodes in-place.  This should be OK since the tree was copied by
 * pullup_replace_vars earlier.  Avoid scribbling on the original values of
 * the bitmapsets, though, because expression_tree_mutator doesn't copy those.
 */
export function substitute_phv_relids_walker(node: Node, context: substitute_phv_relids_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    if (phv.phlevelsup === context.sublevels_up >>> 0 && bms_is_member(context.varno, phv.phrels)) {
      phv.phrels = bms_union(phv.phrels, context.subrelids);
      phv.phrels = bms_del_member(phv.phrels, context.varno);
      // Assert we haven't broken the PHV
    }
    // fall through to examine children
  }
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, substitute_phv_relids_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  // Shouldn't need to handle planner auxiliary nodes here
  return expression_tree_walker_impl(node, substitute_phv_relids_walker as any, context);
}

export function substitute_phv_relids(node: Node, varno: number, subrelids: Bitmapset): void {
  const context = new substitute_phv_relids_context();
  context.varno = varno;
  context.sublevels_up = 0;
  context.subrelids = subrelids;
  // Must be prepared to start with a Query or a bare expression tree.
  query_or_expression_tree_walker_impl(node, substitute_phv_relids_walker as any, context, 0);
}

/**
 * fix_append_rel_relids: update RT-index fields of AppendRelInfo nodes
 *
 * When we pull up a subquery, any AppendRelInfo references to the subquery's
 * RT index have to be replaced by the substituted relid (and there had better
 * be only one).  We also need to apply substitute_phv_relids to their
 * translated_vars lists, since those might contain PlaceHolderVars.
 *
 * We assume we may modify the AppendRelInfo nodes in-place.
 */
export function fix_append_rel_relids(root: PlannerInfo, varno: number, subrelids: Bitmapset): void {
  let l: ListCell = null;
  let subvarno: number = -1;
  // We only want to extract the member relid once, but we mustn't fail
  // immediately if there are multiple members; it could be that none of the
  // AppendRelInfo nodes refer to it.  So compute it on first use. Note that
  // bms_singleton_member will complain if set is not singleton.
  for (let l__state = { l: root.append_rel_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const appinfo: AppendRelInfo = l.ptr_value;
    // The parent_relid shouldn't ever be a pullup target
    if (appinfo.child_relid === varno >>> 0) {
      if (subvarno < 0) {
        subvarno = bms_singleton_member(subrelids);
      }
      appinfo.child_relid = subvarno >>> 0;
    }
    // Also fix up any PHVs in its translated vars
    if (root.glob.lastPHId !== 0) {
      substitute_phv_relids(appinfo.translated_vars as any as Node, varno, subrelids);
    }
  }
}

/**
 * get_relids_in_jointree: get set of RT indexes present in a jointree
 *
 * Base-relation relids are always included in the result.
 * If include_outer_joins is true, outer-join RT indexes are included.
 * If include_inner_joins is true, inner-join RT indexes are included.
 *
 * Note that for most purposes in the planner, outer joins are included
 * in standard relid sets.  Setting include_inner_joins true is only
 * appropriate for special purposes during subquery flattening.
 */
export function get_relids_in_jointree(jtnode: Node, include_outer_joins: boolean, include_inner_joins: boolean): Bitmapset {
  let result: Bitmapset = null;
  if (jtnode === null) {
    return result;
  }
  if (jtnode.type === T_RangeTblRef) {
    const varno: number = (jtnode as any as RangeTblRef).rtindex;
    result = bms_make_singleton(varno);
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      result = bms_join(result, get_relids_in_jointree(l.ptr_value, include_outer_joins, include_inner_joins));
    }
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    result = get_relids_in_jointree(j.larg, include_outer_joins, include_inner_joins);
    result = bms_join(result, get_relids_in_jointree(j.rarg, include_outer_joins, include_inner_joins));
    if (j.rtindex) {
      if (j.jointype === JOIN_INNER) {
        if (include_inner_joins) {
          result = bms_add_member(result, j.rtindex);
        }
      } else {
        if (include_outer_joins) {
          result = bms_add_member(result, j.rtindex);
        }
      }
    }
  } else {
    throw elog(21, $c, 4824, 'get_relids_in_jointree')("unrecognized node type: %d", jtnode.type | 0);
  }
  return result;
}

/** get_relids_for_join: get set of base+OJ RT indexes making up a join */
export function get_relids_for_join(query: Query, joinrelid: number): Bitmapset {
  let jtnode: Node = null;
  jtnode = find_jointree_node_for_rel(query.jointree as any as Node, joinrelid);
  if (jtnode === null) {
    throw elog(21, $c, 4840, 'get_relids_for_join')("could not find join node %d", joinrelid);
  }
  return get_relids_in_jointree(jtnode, true, false);
}

/**
 * find_jointree_node_for_rel: locate jointree node for a base or join RT index
 *
 * Returns NULL if not found
 */
export function find_jointree_node_for_rel(jtnode: Node, relid: number): Node {
  if (jtnode === null) {
    return null;
  }
  if (jtnode.type === T_RangeTblRef) {
    const varno: number = (jtnode as any as RangeTblRef).rtindex;
    if (relid === varno) {
      return jtnode;
    }
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      jtnode = find_jointree_node_for_rel(l.ptr_value, relid);
      if (jtnode) {
        return jtnode;
      }
    }
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    if (relid === j.rtindex) {
      return jtnode;
    }
    jtnode = find_jointree_node_for_rel(j.larg, relid);
    if (jtnode) {
      return jtnode;
    }
    jtnode = find_jointree_node_for_rel(j.rarg, relid);
    if (jtnode) {
      return jtnode;
    }
  } else {
    throw elog(21, $c, 4887, 'find_jointree_node_for_rel')("unrecognized node type: %d", jtnode.type | 0);
  }
  return null;
}

/**
 * get_nullingrels: collect info about which outer joins null which relations
 *
 * The result struct contains, for each leaf relation used in the query,
 * the set of relids of outer joins that potentially null that rel.
 */
export function get_nullingrels(parse: Query): nullingrel_info {
  const result: nullingrel_info = new nullingrel_info();
  result.rtlength = list_length(parse.rtable);
  result.nullingrels = newArray(result.rtlength + 1, null);
  get_nullingrels_recurse(parse.jointree as any as Node, null, result);
  return result;
}

/**
 * Recursive guts of get_nullingrels().
 *
 * Note: at any recursion level, the passed-down upper_nullingrels must be
 * treated as a constant, but it can be stored directly into *info
 * if we're at leaf level.  Upper recursion levels do not free their mutated
 * copies of the nullingrels, because those are probably referenced by
 * at least one leaf rel.
 */
export function get_nullingrels_recurse(jtnode: Node, upper_nullingrels: Bitmapset, info: nullingrel_info): void {
  if (jtnode === null) {
    return;
  }
  if (jtnode.type === T_RangeTblRef) {
    const varno: number = (jtnode as any as RangeTblRef).rtindex;
    info.nullingrels[varno] = upper_nullingrels;
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      get_nullingrels_recurse(l.ptr_value, upper_nullingrels, info);
    }
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    let local_nullingrels: Bitmapset = null;
    switch (j.jointype) {
      case JOIN_INNER:
        get_nullingrels_recurse(j.larg, upper_nullingrels, info);
        get_nullingrels_recurse(j.rarg, upper_nullingrels, info);
        break;
      case JOIN_LEFT:
      case JOIN_SEMI:
      case JOIN_ANTI:
        local_nullingrels = bms_add_member(bms_copy(upper_nullingrels), j.rtindex);
        get_nullingrels_recurse(j.larg, upper_nullingrels, info);
        get_nullingrels_recurse(j.rarg, local_nullingrels, info);
        break;
      case JOIN_FULL:
        local_nullingrels = bms_add_member(bms_copy(upper_nullingrels), j.rtindex);
        get_nullingrels_recurse(j.larg, local_nullingrels, info);
        get_nullingrels_recurse(j.rarg, local_nullingrels, info);
        break;
      case JOIN_RIGHT:
        local_nullingrels = bms_add_member(bms_copy(upper_nullingrels), j.rtindex);
        get_nullingrels_recurse(j.larg, local_nullingrels, info);
        get_nullingrels_recurse(j.rarg, upper_nullingrels, info);
        break;
      default:
        throw elog(21, $c, 4973, 'get_nullingrels_recurse')("unrecognized join type: %d", j.jointype | 0);
        break;
    }
  } else {
    throw elog(21, $c, 4979, 'get_nullingrels_recurse')("unrecognized node type: %d", jtnode.type | 0);
  }
}
