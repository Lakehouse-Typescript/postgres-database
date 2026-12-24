// tidpath.c
//   Routines to determine which TID conditions are usable for scanning
//   a given relation, and create TidPaths and TidRangePaths accordingly.
//
// For TidPaths, we look for WHERE conditions of the form
// "CTID = pseudoconstant", which can be implemented by just fetching
// the tuple directly via heap_fetch().  We can also handle OR'd conditions
// such as (CTID = const1) OR (CTID = const2), as well as ScalarArrayOpExpr
// conditions of the form CTID = ANY(pseudoconstant_array).  In particular
// this allows
//   WHERE ctid IN (tid1, tid2, ...)
//
// As with indexscans, our definition of "pseudoconstant" is pretty liberal:
// we allow anything that doesn't involve a volatile function or a Var of
// the relation under consideration.  Vars belonging to other relations of
// the query are allowed, giving rise to parameterized TID scans.
//
// We also support "WHERE CURRENT OF cursor" conditions (CurrentOfExpr),
// which amount to "CTID = run-time-determined-TID".  These could in
// theory be translated to a simple comparison of CTID to the result of
// a function, but in practice it works better to keep the special node
// representation all the way through to execution.
//
// Additionally, TidRangePaths may be created for conditions of the form
// "CTID relop pseudoconstant", where relop is one of >,>=,<,<=, and
// AND-clauses composed of such conditions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/path/tidpath.c
import { bms_del_member, bms_is_member, bms_union } from '../../nodes/bitmapset.ts';
import { lappend, list_concat, list_make1_impl } from '../../nodes/list.ts';
import { compute_parallel_worker } from './allpaths.ts';
import { max_parallel_workers_per_gather } from './costsize.ts';
import { generate_implied_equalities_for_column } from './equivclass.ts';
import { contain_volatile_functions } from '../util/clauses.ts';
import { add_partial_path, add_path, create_tidrangescan_path, create_tidscan_path } from '../util/pathnode.ts';
import { join_clause_is_movable_to, restriction_is_or_clause, restriction_is_securely_promotable } from '../util/restrictinfo.ts';
import { pull_varnos } from '../util/var.ts';
import { SelfItemPointerAttributeNumber } from '../../../include/access/sysattr.ts';
import { TIDEqualOperator, TIDGreaterEqOperator, TIDGreaterOperator, TIDLessEqOperator, TIDLessOperator } from '../../../include/catalog/pg_operator_d.ts';
import { TIDOID } from '../../../include/catalog/pg_type_d.ts';
import { is_andclause, is_opclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { T_CurrentOfExpr, T_List, T_ScalarArrayOpExpr, T_Var } from '../../../include/nodes/nodes.ts';
import { AMFLAG_HAS_TID_RANGE, PGS_TIDSCAN } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { Arr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { EquivalenceClass, EquivalenceMember, PlannerInfo, RelOptInfo, RestrictInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { BoolExpr, CurrentOfExpr, OpExpr, ScalarArrayOpExpr, Var } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'tidpath.c';

/** Does this Var represent the CTID column of the specified baserel? */
export function IsCTIDVar(var_: Var, rel: RelOptInfo): boolean {
  // The vartype check is strictly paranoia
  if (var_.varattno === SelfItemPointerAttributeNumber && var_.vartype === TIDOID && var_.varno >>> 0 === rel.relid && var_.varnullingrels === null && var_.varlevelsup === 0) {
    return true;
  }
  return false;
}

/**
 * Check to see if a RestrictInfo is of the form
 *   CTID OP pseudoconstant
 * or
 *   pseudoconstant OP CTID
 * where OP is a binary operation, the CTID Var belongs to relation "rel",
 * and nothing on the other side of the clause does.
 */
export function IsBinaryTidClause(rinfo: RestrictInfo, rel: RelOptInfo): boolean {
  let node: OpExpr = null;
  let arg1: Node = null;
  let arg2: Node = null;
  let other: Node = null;
  let other_relids: Bitmapset = null;
  // Must be an OpExpr
  if (!is_opclause(rinfo.clause)) {
    return false;
  }
  node = rinfo.clause as any as OpExpr;
  // OpExpr must have two arguments
  if (list_length(node.args) !== 2) {
    return false;
  }
  arg1 = list_nth_cell(node.args, 0).ptr_value;
  arg2 = list_nth_cell(node.args, 1).ptr_value;
  // Look for CTID as either argument
  other = null;
  other_relids = null;
  if (arg1 !== null && arg1.type === T_Var && IsCTIDVar(arg1 as any as Var, rel)) {
    other = arg2;
    other_relids = rinfo.right_relids;
  }
  if (other === null && arg2 !== null && arg2.type === T_Var && IsCTIDVar(arg2 as any as Var, rel)) {
    other = arg1;
    other_relids = rinfo.left_relids;
  }
  if (other === null) {
    return false;
  }
  // The other argument must be a pseudoconstant
  if (bms_is_member(rel.relid | 0, other_relids) || contain_volatile_functions(other)) {
    return false;
  }
  return true; // success
}

/**
 * Check to see if a RestrictInfo is of the form
 *   CTID = pseudoconstant
 * or
 *   pseudoconstant = CTID
 * where the CTID Var belongs to relation "rel", and nothing on the
 * other side of the clause does.
 */
export function IsTidEqualClause(rinfo: RestrictInfo, rel: RelOptInfo): boolean {
  if (!IsBinaryTidClause(rinfo, rel)) {
    return false;
  }
  if ((rinfo.clause as any as OpExpr).opno === TIDEqualOperator) {
    return true;
  }
  return false;
}

/**
 * Check to see if a RestrictInfo is of the form
 *   CTID OP pseudoconstant
 * or
 *   pseudoconstant OP CTID
 * where OP is a range operator such as <, <=, >, or >=, the CTID Var belongs
 * to relation "rel", and nothing on the other side of the clause does.
 */
export function IsTidRangeClause(rinfo: RestrictInfo, rel: RelOptInfo): boolean {
  let opno: Oid = 0;
  if (!IsBinaryTidClause(rinfo, rel)) {
    return false;
  }
  opno = (rinfo.clause as any as OpExpr).opno;
  if (opno === TIDLessOperator || opno === TIDLessEqOperator || opno === TIDGreaterOperator || opno === TIDGreaterEqOperator) {
    return true;
  }
  return false;
}

/**
 * Check to see if a RestrictInfo is of the form
 *   CTID = ANY (pseudoconstant_array)
 * where the CTID Var belongs to relation "rel", and nothing on the
 * other side of the clause does.
 */
export function IsTidEqualAnyClause(root: PlannerInfo, rinfo: RestrictInfo, rel: RelOptInfo): boolean {
  let node: ScalarArrayOpExpr = null;
  let arg1: Node = null;
  let arg2: Node = null;
  // Must be a ScalarArrayOpExpr
  if (!(rinfo.clause !== null && (rinfo.clause as any as Node).type === T_ScalarArrayOpExpr)) {
    return false;
  }
  node = rinfo.clause as any as ScalarArrayOpExpr;
  // Operator must be tideq
  if (node.opno !== TIDEqualOperator) {
    return false;
  }
  if (!node.useOr) {
    return false;
  }
  arg1 = list_nth_cell(node.args, 0).ptr_value;
  arg2 = list_nth_cell(node.args, 1).ptr_value;
  // CTID must be first argument
  if (arg1 !== null && arg1.type === T_Var && IsCTIDVar(arg1 as any as Var, rel)) {
    // The other argument must be a pseudoconstant
    if (bms_is_member(rel.relid | 0, pull_varnos(root, arg2)) || contain_volatile_functions(arg2)) {
      return false;
    }
    return true; // success
  }
  return false;
}

/** Check to see if a RestrictInfo is a CurrentOfExpr referencing "rel". */
export function IsCurrentOfClause(rinfo: RestrictInfo, rel: RelOptInfo): boolean {
  let node: CurrentOfExpr = null;
  // Must be a CurrentOfExpr
  if (!(rinfo.clause !== null && (rinfo.clause as any as Node).type === T_CurrentOfExpr)) {
    return false;
  }
  node = rinfo.clause as any as CurrentOfExpr;
  // If it references this rel, we're good
  if (node.cvarno === rel.relid) {
    return true;
  }
  return false;
}

/**
 * Is the RestrictInfo usable as a CTID qual for the specified rel?
 *
 * This function considers only base cases; AND/OR combination is handled
 * below.
 */
export function RestrictInfoIsTidQual(root: PlannerInfo, rinfo: RestrictInfo, rel: RelOptInfo): boolean {
  // We may ignore pseudoconstant clauses (they can't contain Vars, so could
  // not match anyway).
  if (rinfo.pseudoconstant) {
    return false;
  }
  // If clause must wait till after some lower-security-level restriction
  // clause, reject it.
  if (!restriction_is_securely_promotable(rinfo, rel)) {
    return false;
  }
  // Check all base cases.
  if (IsTidEqualClause(rinfo, rel) || IsTidEqualAnyClause(root, rinfo, rel) || IsCurrentOfClause(rinfo, rel)) {
    return true;
  }
  return false;
}

/**
 * Extract a set of CTID conditions from implicit-AND List of RestrictInfos
 *
 * Returns a List of CTID qual RestrictInfos for the specified rel (with
 * implicit OR semantics across the list), or NIL if there are no usable
 * equality conditions.
 *
 * This function is mainly concerned with handling AND/OR recursion.
 * However, we do have a special rule to enforce: if there is a CurrentOfExpr
 * qual, we *must* return that and only that, else the executor may fail.
 * Ordinarily a CurrentOfExpr would be all alone anyway because of grammar
 * restrictions, but it is possible for RLS quals to appear AND'ed with it.
 * It's even possible (if fairly useless) for the RLS quals to be CTID quals.
 * So we must scan the whole rlist to see if there's a CurrentOfExpr.  Since
 * we have to do that, we also apply some very-trivial preference rules about
 * which of the other possibilities should be chosen, in the unlikely event
 * that there's more than one choice.
 */
export function TidQualFromRestrictInfoList(root: PlannerInfo, rlist: List, rel: RelOptInfo, isCurrentOf: Arr<boolean>): List {
  let tidclause: RestrictInfo = null; // best simple CTID qual so far
  let orlist: List = null; // best OR'ed CTID qual so far
  let l: ListCell = null;
  isCurrentOf[0] = false;
  for (let l__state = { l: rlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rinfo: RestrictInfo = l.ptr_value;
    if (restriction_is_or_clause(rinfo)) {
      let rlst: List = null;
      let j: ListCell = null;
      // We must be able to extract a CTID condition from every
      // sub-clause of an OR, or we can't use it.
      for (let j__state = { l: (rinfo.orclause as any as BoolExpr).args, i: 0 } as ForEachState; j__state.l !== null && j__state.i < j__state.l.length ? (j = ListCell.at(j__state.l.elements, j__state.i), 1) : (j = null, 0); j__state.i++) {
        const orarg: Node = j.ptr_value;
        let sublist: List = null;
        // OR arguments should be ANDs or sub-RestrictInfos
        if (is_andclause(orarg)) {
          const andargs: List = (orarg as any as BoolExpr).args;
          const sublistIsCurrentOf = [false];
          // Recurse in case there are sub-ORs
          sublist = TidQualFromRestrictInfoList(root, andargs, rel, sublistIsCurrentOf);
          if (sublistIsCurrentOf[0]) {
            throw elog(21, $c, 318, 'TidQualFromRestrictInfoList')("IS CURRENT OF within OR clause");
          }
        } else {
          const ri: RestrictInfo = orarg as any as RestrictInfo;
          if (RestrictInfoIsTidQual(root, ri, rel)) {
            sublist = list_make1_impl(T_List, list_make_ptr_cell(ri));
          } else {
            sublist = null;
          }
        }
        // If nothing found in this arm, we can't do anything with
        // this OR clause.
        if (sublist === null) {
          rlst = null; // forget anything we had
          break;
          // out of loop over OR args
        }
        // OK, continue constructing implicitly-OR'ed result list.
        rlst = list_concat(rlst, sublist);
      }
      if (rlst) {
        // Accept the OR'ed list if it's the first one, or if it's
        // shorter than the previous one.
        if (orlist === null || list_length(rlst) < list_length(orlist)) {
          orlist = rlst;
        }
      }
    } else {
      // Not an OR clause, so handle base cases
      if (RestrictInfoIsTidQual(root, rinfo, rel)) {
        // We can stop immediately if it's a CurrentOfExpr
        if (IsCurrentOfClause(rinfo, rel)) {
          isCurrentOf[0] = true;
          return list_make1_impl(T_List, list_make_ptr_cell(rinfo));
        }
        // Otherwise, remember the first non-OR CTID qual.  We could
        // try to apply some preference order if there's more than
        // one, but such usage seems very unlikely, so don't bother.
        if (tidclause === null) {
          tidclause = rinfo;
        }
      }
    }
  }
  // Prefer any singleton CTID qual to an OR'ed list.  Again, it seems
  // unlikely to be worth thinking harder than that.
  if (tidclause) {
    return list_make1_impl(T_List, list_make_ptr_cell(tidclause));
  }
  return orlist;
}

/**
 * Extract a set of CTID range conditions from implicit-AND List of RestrictInfos
 *
 * Returns a List of CTID range qual RestrictInfos for the specified rel
 * (with implicit AND semantics across the list), or NIL if there are no
 * usable range conditions or if the rel's table AM does not support TID range
 * scans.
 */
export function TidRangeQualFromRestrictInfoList(rlist: List, rel: RelOptInfo): List {
  let rlst: List = null;
  let l: ListCell = null;
  if ((rel.amflags & AMFLAG_HAS_TID_RANGE) === 0) {
    return null;
  }
  for (let l__state = { l: rlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rinfo: RestrictInfo = l.ptr_value;
    if (IsTidRangeClause(rinfo, rel)) {
      rlst = lappend(rlst, rinfo);
    }
  }
  return rlst;
}

/**
 * Given a list of join clauses involving our rel, create a parameterized
 * TidPath for each one that is a suitable TidEqual clause.
 *
 * In principle we could combine clauses that reference the same outer rels,
 * but it doesn't seem like such cases would arise often enough to be worth
 * troubling over.
 */
export function BuildParameterizedTidPaths(root: PlannerInfo, rel: RelOptInfo, clauses: List): void {
  let l: ListCell = null;
  for (let l__state = { l: clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rinfo: RestrictInfo = l.ptr_value;
    let tidquals: List = null;
    let required_outer: Bitmapset = null;
    // Validate whether each clause is actually usable; we must check this
    // even when examining clauses generated from an EquivalenceClass,
    // since they might not satisfy the restriction on not having Vars of
    // our rel on the other side, or somebody might've built an operator
    // class that accepts type "tid" but has other operators in it.
    //
    // We currently consider only TidEqual join clauses.  In principle we
    // might find a suitable ScalarArrayOpExpr in the rel's joininfo list,
    // but it seems unlikely to be worth expending the cycles to check.
    // And we definitely won't find a CurrentOfExpr here.  Hence, we don't
    // use RestrictInfoIsTidQual; but this must match that function
    // otherwise.
    if (rinfo.pseudoconstant || !restriction_is_securely_promotable(rinfo, rel) || !IsTidEqualClause(rinfo, rel)) {
      continue;
    }
    // Check if clause can be moved to this rel; this is probably
    // redundant when considering EC-derived clauses, but we must check it
    // for "loose" join clauses.
    if (!join_clause_is_movable_to(rinfo, rel)) {
      continue;
    }
    // OK, make list of clauses for this path
    tidquals = list_make1_impl(T_List, list_make_ptr_cell(rinfo));
    // Compute required outer rels for this path
    required_outer = bms_union(rinfo.required_relids, rel.lateral_relids);
    required_outer = bms_del_member(required_outer, rel.relid | 0);
    add_path(rel, create_tidscan_path(root, rel, tidquals, required_outer));
  }
}

/**
 * Test whether an EquivalenceClass member matches our rel's CTID Var.
 *
 * This is a callback for use by generate_implied_equalities_for_column.
 */
export function ec_member_matches_ctid(root: PlannerInfo, rel: RelOptInfo, ec: EquivalenceClass, em: EquivalenceMember, arg: any): boolean {
  if (em.em_expr !== null && (em.em_expr as any as Node).type === T_Var && IsCTIDVar(em.em_expr as any as Var, rel)) {
    return true;
  }
  return false;
}

/**
 * create_tidscan_paths
 *   Create paths corresponding to direct TID scans of the given rel and add
 *   them to the corresponding path list via add_path or add_partial_path.
 */
export function create_tidscan_paths(root: PlannerInfo, rel: RelOptInfo): boolean {
  let tidquals: List = null;
  let tidrangequals: List = null;
  const isCurrentOf = [false];
  const enabled: boolean = (rel.pgs_mask & 16n) !== 0n;
  // If any suitable quals exist in the rel's baserestrict list, generate a
  // plain (unparameterized) TidPath with them.
  //
  // We skip this when TID scans are disabled, except when the qual is
  // CurrentOfExpr. In that case, a TID scan is the only correct path.
  tidquals = TidQualFromRestrictInfoList(root, rel.baserestrictinfo, rel, isCurrentOf);
  if (tidquals !== null && (enabled || isCurrentOf[0])) {
    // This path uses no join clauses, but it could still have required
    // parameterization due to LATERAL refs in its tlist.
    const required_outer: Bitmapset = rel.lateral_relids;
    add_path(rel, create_tidscan_path(root, rel, tidquals, required_outer));
    // When the qual is CurrentOfExpr, the path that we just added is the
    // only one the executor can handle, so we should return before adding
    // any others. Returning true lets the caller know not to add any
    // others, either.
    if (isCurrentOf[0]) {
      return true;
    }
  }
  // Skip the rest if TID scans are disabled.
  if (!enabled) {
    return false;
  }
  // If there are range quals in the baserestrict list, generate a
  // TidRangePath.
  tidrangequals = TidRangeQualFromRestrictInfoList(rel.baserestrictinfo, rel);
  if (tidrangequals !== null) {
    // This path uses no join clauses, but it could still have required
    // parameterization due to LATERAL refs in its tlist.
    const required_outer: Bitmapset = rel.lateral_relids;
    add_path(rel, create_tidrangescan_path(root, rel, tidrangequals, required_outer, 0));
    // If appropriate, consider parallel tid range scan.
    if (rel.consider_parallel && required_outer === null) {
      let parallel_workers: number = 0;
      parallel_workers = compute_parallel_worker(rel, rel.pages, -1, max_parallel_workers_per_gather);
      if (parallel_workers > 0) {
        add_partial_path(rel, create_tidrangescan_path(root, rel, tidrangequals, required_outer, parallel_workers));
      }
    }
  }
  // Try to generate parameterized TidPaths using equality clauses extracted
  // from EquivalenceClasses.  (This is important since simple "t1.ctid =
  // t2.ctid" clauses will turn into ECs.)
  if (rel.has_eclass_joins) {
    let clauses: List = null;
    // Generate clauses, skipping any that join to lateral_referencers
    clauses = generate_implied_equalities_for_column(root, rel, ec_member_matches_ctid, null, rel.lateral_referencers);
    // Generate a path for each usable join clause
    BuildParameterizedTidPaths(root, rel, clauses);
  }
  // Also consider parameterized TidPaths using "loose" join quals.  Quals
  // of the form "t1.ctid = t2.ctid" would turn into these if they are outer
  // join quals, for example.
  BuildParameterizedTidPaths(root, rel, rel.joininfo);
  return false;
}
