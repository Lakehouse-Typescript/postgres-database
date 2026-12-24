// paramassign.c
//   Functions for assigning PARAM_EXEC slots during planning.
//
// This module is responsible for managing three planner data structures:
//
// root->glob->paramExecTypes: records actual assignments of PARAM_EXEC slots.
// The i'th list element holds the data type OID of the i'th parameter slot.
// (Elements can be InvalidOid if they represent slots that are needed for
// chgParam signaling, but will never hold a value at runtime.)  This list is
// global to the whole plan since the executor has only one PARAM_EXEC array.
// Assignments are permanent for the plan: we never remove entries once added.
//
// root->plan_params: a list of PlannerParamItem nodes, recording Vars and
// PlaceHolderVars that the root's query level needs to supply to lower-level
// subqueries, along with the PARAM_EXEC number to use for each such value.
// Elements are added to this list while planning a subquery, and the list
// is reset to empty after completion of each subquery.
//
// root->curOuterParams: a list of NestLoopParam nodes, recording Vars and
// PlaceHolderVars that some outer level of nestloop needs to pass down to
// a lower-level plan node in its righthand side.  Elements are added to this
// list as createplan.c creates lower Plan nodes that need such Params, and
// are removed when it creates a NestLoop Plan node that will supply those
// values.
//
// The latter two data structures are used to prevent creating multiple
// PARAM_EXEC slots (each requiring work to fill) when the same upper
// SubPlan or NestLoop supplies a value that is referenced in more than
// one place in its child plan nodes.  However, when the same Var has to
// be supplied to different subplan trees by different SubPlan or NestLoop
// parent nodes, we don't recognize any commonality; a fresh plan_params or
// curOuterParams entry will be made (since the old one has been removed
// when we finished processing the earlier SubPlan or NestLoop) and a fresh
// PARAM_EXEC number will be assigned.  At one time we tried to avoid
// allocating duplicate PARAM_EXEC numbers in such cases, but it's harder
// than it seems to avoid bugs due to overlapping Param lifetimes, so we
// don't risk that anymore.  Minimizing the number of PARAM_EXEC slots
// doesn't really save much executor work anyway.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/optimizer/util/paramassign.c
import { bms_equal, bms_intersect, bms_is_member, bms_is_subset, bms_overlap, bms_union } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lappend_oid, list_delete_nth_cell } from '../../nodes/list.ts';
import { exprCollation, exprLocation, exprType, exprTypmod } from '../../nodes/nodeFuncs.ts';
import { find_placeholder_info, get_placeholder_nulling_relids } from './placeholder.ts';
import { IncrementVarSublevelsUp } from '../../rewrite/rewriteManip.ts';
import { CMD_MERGE, T_NestLoopParam, T_Param, T_PlaceHolderVar, T_PlannerParamItem, T_Var } from '../../../include/nodes/nodes.ts';
import { PlannerParamItem } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
import { NestLoopParam } from '../../../include/nodes/plannodes.ts';
import { PARAM_EXEC, Param } from '../../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { makeNode } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { Index } from '../../../include/c.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { PlaceHolderInfo, PlaceHolderVar, PlannerInfo, RelOptInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Aggref, GroupingFunc, MergeSupportFunc, ReturningExpr, Var } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'paramassign.c';

/**
 * Select a PARAM_EXEC number to identify the given Var as a parameter for
 * the current subquery.  (It might already have one.)
 * Record the need for the Var in the proper upper-level root->plan_params.
 */
export function assign_param_for_var(root: PlannerInfo, var_: Var): number {
  let ppl: ListCell = null;
  let pitem: PlannerParamItem = null;
  let levelsup: Index = 0;
  // Find the query level the Var belongs to
  for (levelsup = var_.varlevelsup; levelsup > 0; levelsup = (levelsup - 1) >>> 0) {
    root = root.parent_root;
  }
  // If there's already a matching PlannerParamItem there, just use it
  for (let ppl__state = { l: root.plan_params, i: 0 } as ForEachState; ppl__state.l !== null && ppl__state.i < ppl__state.l.length ? (ppl = ListCell.at(ppl__state.l.elements, ppl__state.i), 1) : (ppl = null, 0); ppl__state.i++) {
    pitem = ppl.ptr_value;
    if (pitem.item.type === T_Var) {
      const pvar: Var = pitem.item as any as Var;
      // This comparison must match _equalVar(), except for ignoring
      // varlevelsup.  Note that _equalVar() ignores varnosyn,
      // varattnosyn, and location, so this does too.
      if (pvar.varno === var_.varno && pvar.varattno === var_.varattno && pvar.vartype === var_.vartype && pvar.vartypmod === var_.vartypmod && pvar.varcollid === var_.varcollid && pvar.varreturningtype === var_.varreturningtype && bms_equal(pvar.varnullingrels, var_.varnullingrels)) {
        return pitem.paramId;
      }
    }
  }
  // Nope, so make a new one
  var_ = copyObjectImpl(var_);
  var_.varlevelsup = 0;
  pitem = makeNode(PlannerParamItem, T_PlannerParamItem);
  pitem.item = var_ as any as Node;
  pitem.paramId = list_length(root.glob.paramExecTypes);
  root.glob.paramExecTypes = lappend_oid(root.glob.paramExecTypes, var_.vartype);
  root.plan_params = lappend(root.plan_params, pitem);
  return pitem.paramId;
}

/**
 * Generate a Param node to replace the given Var,
 * which is expected to have varlevelsup > 0 (ie, it is not local).
 * Record the need for the Var in the proper upper-level root->plan_params.
 */
export function replace_outer_var(root: PlannerInfo, var_: Var): Param {
  let retval: Param = null;
  let i: number = 0;
  // Find the Var in the appropriate plan_params, or add it if not present
  i = assign_param_for_var(root, var_);
  retval = makeNode(Param, T_Param);
  retval.paramkind = PARAM_EXEC;
  retval.paramid = i;
  retval.paramtype = var_.vartype;
  retval.paramtypmod = var_.vartypmod;
  retval.paramcollid = var_.varcollid;
  retval.location = var_.location;
  return retval;
}

/**
 * Select a PARAM_EXEC number to identify the given PlaceHolderVar as a
 * parameter for the current subquery.  (It might already have one.)
 * Record the need for the PHV in the proper upper-level root->plan_params.
 *
 * This is just like assign_param_for_var, except for PlaceHolderVars.
 */
export function assign_param_for_placeholdervar(root: PlannerInfo, phv: PlaceHolderVar): number {
  let ppl: ListCell = null;
  let pitem: PlannerParamItem = null;
  let levelsup: Index = 0;
  // Find the query level the PHV belongs to
  for (levelsup = phv.phlevelsup; levelsup > 0; levelsup = (levelsup - 1) >>> 0) {
    root = root.parent_root;
  }
  // If there's already a matching PlannerParamItem there, just use it
  for (let ppl__state = { l: root.plan_params, i: 0 } as ForEachState; ppl__state.l !== null && ppl__state.i < ppl__state.l.length ? (ppl = ListCell.at(ppl__state.l.elements, ppl__state.i), 1) : (ppl = null, 0); ppl__state.i++) {
    pitem = ppl.ptr_value;
    if (pitem.item.type === T_PlaceHolderVar) {
      const pphv: PlaceHolderVar = pitem.item as any as PlaceHolderVar;
      // We assume comparing the PHIDs is sufficient
      if (pphv.phid === phv.phid) {
        return pitem.paramId;
      }
    }
  }
  // Nope, so make a new one
  phv = copyObjectImpl(phv);
  IncrementVarSublevelsUp(phv as any as Node, -(phv.phlevelsup | 0), 0);
  pitem = makeNode(PlannerParamItem, T_PlannerParamItem);
  pitem.item = phv as any as Node;
  pitem.paramId = list_length(root.glob.paramExecTypes);
  root.glob.paramExecTypes = lappend_oid(root.glob.paramExecTypes, exprType(phv.phexpr as any as Node));
  root.plan_params = lappend(root.plan_params, pitem);
  return pitem.paramId;
}

/**
 * Generate a Param node to replace the given PlaceHolderVar,
 * which is expected to have phlevelsup > 0 (ie, it is not local).
 * Record the need for the PHV in the proper upper-level root->plan_params.
 *
 * This is just like replace_outer_var, except for PlaceHolderVars.
 */
export function replace_outer_placeholdervar(root: PlannerInfo, phv: PlaceHolderVar): Param {
  let retval: Param = null;
  let i: number = 0;
  // Find the PHV in the appropriate plan_params, or add it if not present
  i = assign_param_for_placeholdervar(root, phv);
  retval = makeNode(Param, T_Param);
  retval.paramkind = PARAM_EXEC;
  retval.paramid = i;
  retval.paramtype = exprType(phv.phexpr as any as Node);
  retval.paramtypmod = exprTypmod(phv.phexpr as any as Node);
  retval.paramcollid = exprCollation(phv.phexpr as any as Node);
  retval.location = -1;
  return retval;
}

/**
 * Generate a Param node to replace the given Aggref
 * which is expected to have agglevelsup > 0 (ie, it is not local).
 * Record the need for the Aggref in the proper upper-level root->plan_params.
 */
export function replace_outer_agg(root: PlannerInfo, agg: Aggref): Param {
  let retval: Param = null;
  let pitem: PlannerParamItem = null;
  let levelsup: Index = 0;
  // Find the query level the Aggref belongs to
  for (levelsup = agg.agglevelsup; levelsup > 0; levelsup = (levelsup - 1) >>> 0) {
    root = root.parent_root;
  }
  // It does not seem worthwhile to try to de-duplicate references to outer
  // aggs.  Just make a new slot every time.
  agg = copyObjectImpl(agg);
  IncrementVarSublevelsUp(agg as any as Node, -(agg.agglevelsup | 0), 0);
  pitem = makeNode(PlannerParamItem, T_PlannerParamItem);
  pitem.item = agg as any as Node;
  pitem.paramId = list_length(root.glob.paramExecTypes);
  root.glob.paramExecTypes = lappend_oid(root.glob.paramExecTypes, agg.aggtype);
  root.plan_params = lappend(root.plan_params, pitem);
  retval = makeNode(Param, T_Param);
  retval.paramkind = PARAM_EXEC;
  retval.paramid = pitem.paramId;
  retval.paramtype = agg.aggtype;
  retval.paramtypmod = -1;
  retval.paramcollid = agg.aggcollid;
  retval.location = agg.location;
  return retval;
}

/**
 * Generate a Param node to replace the given GroupingFunc expression which is
 * expected to have agglevelsup > 0 (ie, it is not local).
 * Record the need for the GroupingFunc in the proper upper-level
 * root->plan_params.
 */
export function replace_outer_grouping(root: PlannerInfo, grp: GroupingFunc): Param {
  let retval: Param = null;
  let pitem: PlannerParamItem = null;
  let levelsup: Index = 0;
  const ptype: Oid = exprType(grp as any as Node);
  // Find the query level the GroupingFunc belongs to
  for (levelsup = grp.agglevelsup; levelsup > 0; levelsup = (levelsup - 1) >>> 0) {
    root = root.parent_root;
  }
  // It does not seem worthwhile to try to de-duplicate references to outer
  // aggs.  Just make a new slot every time.
  grp = copyObjectImpl(grp);
  IncrementVarSublevelsUp(grp as any as Node, -(grp.agglevelsup | 0), 0);
  pitem = makeNode(PlannerParamItem, T_PlannerParamItem);
  pitem.item = grp as any as Node;
  pitem.paramId = list_length(root.glob.paramExecTypes);
  root.glob.paramExecTypes = lappend_oid(root.glob.paramExecTypes, ptype);
  root.plan_params = lappend(root.plan_params, pitem);
  retval = makeNode(Param, T_Param);
  retval.paramkind = PARAM_EXEC;
  retval.paramid = pitem.paramId;
  retval.paramtype = ptype;
  retval.paramtypmod = -1;
  retval.paramcollid = InvalidOid;
  retval.location = grp.location;
  return retval;
}

/**
 * Generate a Param node to replace the given MergeSupportFunc expression
 * which is expected to be in the RETURNING list of an upper-level MERGE
 * query.  Record the need for the MergeSupportFunc in the proper upper-level
 * root->plan_params.
 */
export function replace_outer_merge_support(root: PlannerInfo, msf: MergeSupportFunc): Param {
  let retval: Param = null;
  let pitem: PlannerParamItem = null;
  const ptype: Oid = exprType(msf as any as Node);
  // The parser should have ensured that the MergeSupportFunc is in the
  // RETURNING list of an upper-level MERGE query, so find that query.
  do {
    root = root.parent_root;
    if (root === null) {
      throw elog(21, $c, 334, 'replace_outer_merge_support')("MergeSupportFunc found outside MERGE");
    }
  } while (root.parse.commandType !== CMD_MERGE);
  // It does not seem worthwhile to try to de-duplicate references to outer
  // MergeSupportFunc expressions.  Just make a new slot every time.
  msf = copyObjectImpl(msf);
  pitem = makeNode(PlannerParamItem, T_PlannerParamItem);
  pitem.item = msf as any as Node;
  pitem.paramId = list_length(root.glob.paramExecTypes);
  root.glob.paramExecTypes = lappend_oid(root.glob.paramExecTypes, ptype);
  root.plan_params = lappend(root.plan_params, pitem);
  retval = makeNode(Param, T_Param);
  retval.paramkind = PARAM_EXEC;
  retval.paramid = pitem.paramId;
  retval.paramtype = ptype;
  retval.paramtypmod = -1;
  retval.paramcollid = InvalidOid;
  retval.location = msf.location;
  return retval;
}

/**
 * Generate a Param node to replace the given ReturningExpr expression which
 * is expected to have retlevelsup > 0 (ie, it is not local).  Record the need
 * for the ReturningExpr in the proper upper-level root->plan_params.
 */
export function replace_outer_returning(root: PlannerInfo, rexpr: ReturningExpr): Param {
  let retval: Param = null;
  let pitem: PlannerParamItem = null;
  let levelsup: Index = 0;
  const ptype: Oid = exprType(rexpr.retexpr as any as Node);
  // Find the query level the ReturningExpr belongs to
  for (levelsup = rexpr.retlevelsup >>> 0; levelsup > 0; levelsup = (levelsup - 1) >>> 0) {
    root = root.parent_root;
  }
  // It does not seem worthwhile to try to de-duplicate references to outer
  // ReturningExprs.  Just make a new slot every time.
  rexpr = copyObjectImpl(rexpr);
  IncrementVarSublevelsUp(rexpr as any as Node, -rexpr.retlevelsup, 0);
  pitem = makeNode(PlannerParamItem, T_PlannerParamItem);
  pitem.item = rexpr as any as Node;
  pitem.paramId = list_length(root.glob.paramExecTypes);
  root.glob.paramExecTypes = lappend_oid(root.glob.paramExecTypes, ptype);
  root.plan_params = lappend(root.plan_params, pitem);
  retval = makeNode(Param, T_Param);
  retval.paramkind = PARAM_EXEC;
  retval.paramid = pitem.paramId;
  retval.paramtype = ptype;
  retval.paramtypmod = exprTypmod(rexpr.retexpr as any as Node);
  retval.paramcollid = exprCollation(rexpr.retexpr as any as Node);
  retval.location = exprLocation(rexpr.retexpr as any as Node);
  return retval;
}

/**
 * Generate a Param node to replace the given Var,
 * which is expected to come from some upper NestLoop plan node.
 * Record the need for the Var in root->curOuterParams.
 */
export function replace_nestloop_param_var(root: PlannerInfo, var_: Var): Param {
  let param: Param = null;
  let nlp: NestLoopParam = null;
  let lc: ListCell = null;
  // Is this Var already listed in root->curOuterParams?
  for (let lc__state = { l: root.curOuterParams, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    nlp = lc.ptr_value;
    if (equal(var_, nlp.paramval)) {
      // Yes, so just make a Param referencing this NLP's slot
      param = makeNode(Param, T_Param);
      param.paramkind = PARAM_EXEC;
      param.paramid = nlp.paramno;
      param.paramtype = var_.vartype;
      param.paramtypmod = var_.vartypmod;
      param.paramcollid = var_.varcollid;
      param.location = var_.location;
      return param;
    }
  }
  // No, so assign a PARAM_EXEC slot for a new NLP
  param = generate_new_exec_param(root, var_.vartype, var_.vartypmod, var_.varcollid);
  param.location = var_.location;
  // Add it to the list of required NLPs
  nlp = makeNode(NestLoopParam, T_NestLoopParam);
  nlp.paramno = param.paramid;
  nlp.paramval = copyObjectImpl(var_);
  root.curOuterParams = lappend(root.curOuterParams, nlp);
  // And return the replacement Param
  return param;
}

/**
 * Generate a Param node to replace the given PlaceHolderVar,
 * which is expected to come from some upper NestLoop plan node.
 * Record the need for the PHV in root->curOuterParams.
 *
 * This is just like replace_nestloop_param_var, except for PlaceHolderVars.
 */
export function replace_nestloop_param_placeholdervar(root: PlannerInfo, phv: PlaceHolderVar): Param {
  let param: Param = null;
  let nlp: NestLoopParam = null;
  let lc: ListCell = null;
  // Is this PHV already listed in root->curOuterParams?
  for (let lc__state = { l: root.curOuterParams, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    nlp = lc.ptr_value;
    if (equal(phv, nlp.paramval)) {
      // Yes, so just make a Param referencing this NLP's slot
      param = makeNode(Param, T_Param);
      param.paramkind = PARAM_EXEC;
      param.paramid = nlp.paramno;
      param.paramtype = exprType(phv.phexpr as any as Node);
      param.paramtypmod = exprTypmod(phv.phexpr as any as Node);
      param.paramcollid = exprCollation(phv.phexpr as any as Node);
      param.location = -1;
      return param;
    }
  }
  // No, so assign a PARAM_EXEC slot for a new NLP
  param = generate_new_exec_param(root, exprType(phv.phexpr as any as Node), exprTypmod(phv.phexpr as any as Node), exprCollation(phv.phexpr as any as Node));
  // Add it to the list of required NLPs
  nlp = makeNode(NestLoopParam, T_NestLoopParam);
  nlp.paramno = param.paramid;
  nlp.paramval = copyObjectImpl(phv);
  root.curOuterParams = lappend(root.curOuterParams, nlp);
  // And return the replacement Param
  return param;
}

/**
 * process_subquery_nestloop_params
 *   Handle params of a parameterized subquery that need to be fed
 *   from an outer nestloop.
 *
 * Currently, that would be *all* params that a subquery in FROM has demanded
 * from the current query level, since they must be LATERAL references.
 *
 * subplan_params is a list of PlannerParamItems that we intend to pass to
 * a subquery-in-FROM.  (This was constructed in root->plan_params while
 * planning the subquery, but isn't there anymore when this is called.)
 *
 * The subplan's references to the outer variables are already represented
 * as PARAM_EXEC Params, since that conversion was done by the routines above
 * while planning the subquery.  So we need not modify the subplan or the
 * PlannerParamItems here.  What we do need to do is add entries to
 * root->curOuterParams to signal the parent nestloop plan node that it must
 * provide these values.  This differs from replace_nestloop_param_var in
 * that the PARAM_EXEC slots to use have already been determined.
 *
 * Note that we also use root->curOuterRels as an implicit parameter for
 * sanity checks.
 */
export function process_subquery_nestloop_params(root: PlannerInfo, subplan_params: List): void {
  let lc: ListCell = null;
  for (let lc__state = { l: subplan_params, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pitem: PlannerParamItem = lc.ptr_value;
    if (pitem.item.type === T_Var) {
      const var_: Var = pitem.item as any as Var;
      let nlp: NestLoopParam = null;
      let lc2: ListCell = null;
      // If not from a nestloop outer rel, complain
      if (!bms_is_member(var_.varno, root.curOuterRels)) {
        throw elog(21, $c, 543, 'process_subquery_nestloop_params')("non-LATERAL parameter required by subquery");
      }
      // Is this param already listed in root->curOuterParams?
      for (let lc2__state = { l: root.curOuterParams, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        nlp = lc2.ptr_value;
        if (nlp.paramno === pitem.paramId) {
          // Present, so nothing to do
          break;
        }
      }
      if (lc2 === null) {
        // No, so add it
        nlp = makeNode(NestLoopParam, T_NestLoopParam);
        nlp.paramno = pitem.paramId;
        nlp.paramval = copyObjectImpl(var_);
        root.curOuterParams = lappend(root.curOuterParams, nlp);
      }
    } else if (pitem.item.type === T_PlaceHolderVar) {
      const phv: PlaceHolderVar = pitem.item as any as PlaceHolderVar;
      let nlp: NestLoopParam = null;
      let lc2: ListCell = null;
      // If not from a nestloop outer rel, complain
      if (!bms_is_subset(find_placeholder_info(root, phv).ph_eval_at, root.curOuterRels)) {
        throw elog(21, $c, 574, 'process_subquery_nestloop_params')("non-LATERAL parameter required by subquery");
      }
      // Is this param already listed in root->curOuterParams?
      for (let lc2__state = { l: root.curOuterParams, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        nlp = lc2.ptr_value;
        if (nlp.paramno === pitem.paramId) {
          // Present, so nothing to do
          break;
        }
      }
      if (lc2 === null) {
        // No, so add it
        nlp = makeNode(NestLoopParam, T_NestLoopParam);
        nlp.paramno = pitem.paramId;
        nlp.paramval = copyObjectImpl(phv);
        root.curOuterParams = lappend(root.curOuterParams, nlp);
      }
    } else {
      throw elog(21, $c, 597, 'process_subquery_nestloop_params')("unexpected type of subquery parameter");
    }
  }
}

/**
 * Identify any NestLoopParams that should be supplied by a NestLoop
 * plan node with the specified lefthand rels and required-outer rels.
 * Remove them from the active root->curOuterParams list and return
 * them as the result list.
 *
 * Vars and PHVs appearing in the result list must have nullingrel sets
 * that could validly appear in the lefthand rel's output.  Ordinarily that
 * would be true already, but if we have applied outer join identity 3,
 * there could be more or fewer nullingrel bits in the nodes appearing in
 * curOuterParams than are in the nominal leftrelids.  We deal with that by
 * forcing their nullingrel sets to include exactly the outer-join relids
 * that appear in leftrelids and can null the respective Var or PHV.
 * This fix is a bit ad-hoc and intellectually unsatisfactory, because it's
 * essentially jumping to the conclusion that we've placed evaluation of
 * the nestloop parameters correctly, and thus it defeats the intent of the
 * subsequent nullingrel cross-checks in setrefs.c.  But the alternative
 * seems to be to generate multiple versions of each laterally-parameterized
 * subquery, which'd be unduly expensive.
 */
export function identify_current_nestloop_params(root: PlannerInfo, leftrelids: Bitmapset, outerrelids: Bitmapset): List {
  let result: List = null;
  let allleftrelids: Bitmapset = null;
  let cell: ListCell = null;
  // We'll be able to evaluate a PHV in the lefthand path if it uses the
  // lefthand rels plus any available required-outer rels.  But don't do so
  // if it uses *only* required-outer rels; in that case it should be
  // evaluated higher in the tree.  For Vars, no such hair-splitting is
  // necessary since they depend on only one relid.
  if (outerrelids) {
    allleftrelids = bms_union(leftrelids, outerrelids);
  } else {
    allleftrelids = leftrelids;
  }
  result = null;
  for (let cell__state = { l: root.curOuterParams, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const nlp: NestLoopParam = cell.ptr_value;
    // We are looking for Vars and PHVs that can be supplied by the
    // lefthand rels.  When we find one, it's okay to modify it in-place
    // because all the routines above make a fresh copy to put into
    // curOuterParams.
    if ((nlp.paramval as any as Node).type === T_Var && bms_is_member(nlp.paramval.varno, leftrelids)) {
      const var_: Var = nlp.paramval;
      const rel: RelOptInfo = root.simple_rel_array[var_.varno];
      root.curOuterParams = cell__state.l = list_delete_nth_cell(root.curOuterParams, cell__state.i--);
      var_.varnullingrels = bms_intersect(rel.nulling_relids, leftrelids);
      result = lappend(result, nlp);
    } else if ((nlp.paramval as any as Node).type === T_PlaceHolderVar) {
      let phv: PlaceHolderVar = nlp.paramval as any as PlaceHolderVar;
      const phinfo: PlaceHolderInfo = find_placeholder_info(root, phv);
      const eval_at: Bitmapset = phinfo.ph_eval_at;
      if (bms_is_subset(eval_at, allleftrelids) && bms_overlap(eval_at, leftrelids)) {
        root.curOuterParams = cell__state.l = list_delete_nth_cell(root.curOuterParams, cell__state.i--);
        // Deal with an edge case: if the PHV was pulled up out of a
        // subquery and it contains a subquery that was originally
        // pushed down from this query level, then the copy of the PHV
        // we got from the subquery has its own SubPlan for that,
        // distinct from the one in the current query level's
        // placeholder_list.  We'd rather use the placeholder_list's
        // version of the PHV, so that we don't end up evaluating
        // duplicate SubPlans.
        //
        // Note that the subquery's copy cannot contain any SubLinks:
        // subquery_planner preprocessed the PHVs of this query level
        // within the subquery before the subquery was planned.
        if (root.parse.hasSubLinks) {
          phv = copyObjectImpl(phinfo.ph_var);
          // The ph_var will have empty nullingrels, but that
          // doesn't matter since we're about to overwrite
          // phv->phnullingrels.  Other fields should be OK already.
          nlp.paramval = phv as any as Var;
        }
        phv.phnullingrels = bms_intersect(get_placeholder_nulling_relids(root, phinfo), leftrelids);
        result = lappend(result, nlp);
      }
    }
  }
  return result;
}

/**
 * Generate a new Param node that will not conflict with any other.
 *
 * This is used to create Params representing subplan outputs or
 * NestLoop parameters.
 *
 * We don't need to build a PlannerParamItem for such a Param, but we do
 * need to make sure we record the type in paramExecTypes (otherwise,
 * there won't be a slot allocated for it).
 */
export function generate_new_exec_param(root: PlannerInfo, paramtype: Oid, paramtypmod: number, paramcollation: Oid): Param {
  let retval: Param = null;
  retval = makeNode(Param, T_Param);
  retval.paramkind = PARAM_EXEC;
  retval.paramid = list_length(root.glob.paramExecTypes);
  root.glob.paramExecTypes = lappend_oid(root.glob.paramExecTypes, paramtype);
  retval.paramtype = paramtype;
  retval.paramtypmod = paramtypmod;
  retval.paramcollid = paramcollation;
  retval.location = -1;
  return retval;
}

/**
 * Assign a (nonnegative) PARAM_EXEC ID for a special parameter (one that
 * is not actually used to carry a value at runtime).  Such parameters are
 * used for special runtime signaling purposes, such as connecting a
 * recursive union node to its worktable scan node or forcing plan
 * re-evaluation within the EvalPlanQual mechanism.  No actual Param node
 * exists with this ID, however.
 */
export function assign_special_exec_param(root: PlannerInfo): number {
  const paramId: number = list_length(root.glob.paramExecTypes);
  root.glob.paramExecTypes = lappend_oid(root.glob.paramExecTypes, InvalidOid);
  return paramId;
}
