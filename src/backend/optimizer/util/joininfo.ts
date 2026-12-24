// joininfo.c
//   joininfo list manipulation routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/joininfo.c
import { bms_next_member, bms_overlap } from '../../nodes/bitmapset.ts';
import { lappend } from '../../nodes/list.ts';
import { makeBoolConst } from '../../nodes/makefuncs.ts';
import { have_relevant_eclass_joinclause } from '../path/equivclass.ts';
import { restriction_is_always_false, restriction_is_always_true } from '../plan/initsplan.ts';
import { find_base_rel_ignore_join } from './relnode.ts';
import { make_restrictinfo } from './restrictinfo.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { PlannerInfo, RelOptInfo, RestrictInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Expr } from '../../../include/nodes/primnodes.ts';

/**
 * have_relevant_joinclause
 *   Detect whether there is a joinclause that involves
 *   the two given relations.
 *
 * Note: the joinclause does not have to be evaluable with only these two
 * relations.  This is intentional.  For example consider
 *   SELECT * FROM a, b, c WHERE a.x = (b.y + c.z)
 * If a is much larger than the other tables, it may be worthwhile to
 * cross-join b and c and then use an inner indexscan on a.x.  Therefore
 * we should consider this joinclause as reason to join b to c, even though
 * it can't be applied at that join step.
 */
export function have_relevant_joinclause(root: PlannerInfo, rel1: RelOptInfo, rel2: RelOptInfo): boolean {
  let result: boolean = false;
  let joininfo: List = null;
  let other_relids: Bitmapset = null;
  let l: ListCell = null;
  // We could scan either relation's joininfo list; may as well use the
  // shorter one.
  if (list_length(rel1.joininfo) <= list_length(rel2.joininfo)) {
    joininfo = rel1.joininfo;
    other_relids = rel2.relids;
  } else {
    joininfo = rel2.joininfo;
    other_relids = rel1.relids;
  }
  for (let l__state = { l: joininfo, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rinfo: RestrictInfo = l.ptr_value;
    if (bms_overlap(other_relids, rinfo.required_relids)) {
      result = true;
      break;
    }
  }
  // We also need to check the EquivalenceClass data structure, which might
  // contain relationships not emitted into the joininfo lists.
  if (!result && rel1.has_eclass_joins && rel2.has_eclass_joins) {
    result = have_relevant_eclass_joinclause(root, rel1, rel2);
  }
  return result;
}

/**
 * add_join_clause_to_rels
 *   Add 'restrictinfo' to the joininfo list of each relation it requires.
 *
 * Note that the same copy of the restrictinfo node is linked to by all the
 * lists it is in.  This allows us to exploit caching of information about
 * the restriction clause (but we must be careful that the information does
 * not depend on context).
 *
 * 'restrictinfo' describes the join clause
 * 'join_relids' is the set of relations participating in the join clause
 *        (some of these could be outer joins)
 */
export function add_join_clause_to_rels(root: PlannerInfo, restrictinfo: RestrictInfo, join_relids: Bitmapset): void {
  let cur_relid: number = 0;
  // Don't add the clause if it is always true
  if (restriction_is_always_true(root, restrictinfo)) {
    return;
  }
  // Substitute the origin qual with constant-FALSE if it is provably always
  // false.
  //
  // Note that we need to keep the same rinfo_serial, since it is in
  // practice the same condition.  We also need to reset the
  // last_rinfo_serial counter, which is essential to ensure that the
  // RestrictInfos for the "same" qual condition get identical serial
  // numbers (see deconstruct_distribute_oj_quals).
  if (restriction_is_always_false(root, restrictinfo)) {
    const save_rinfo_serial: number = restrictinfo.rinfo_serial;
    const save_last_rinfo_serial: number = root.last_rinfo_serial;
    restrictinfo = make_restrictinfo(root, makeBoolConst(false, false) as any as Expr, restrictinfo.is_pushed_down, restrictinfo.has_clone, restrictinfo.is_clone, restrictinfo.pseudoconstant, 0, restrictinfo.required_relids, restrictinfo.incompatible_relids, restrictinfo.outer_relids);
    // security_level
    restrictinfo.rinfo_serial = save_rinfo_serial;
    root.last_rinfo_serial = save_last_rinfo_serial;
  }
  cur_relid = -1;
  while ((cur_relid = bms_next_member(join_relids, cur_relid)) >= 0) {
    const rel: RelOptInfo = find_base_rel_ignore_join(root, cur_relid);
    // We only need to add the clause to baserels
    if (rel === null) {
      continue;
    }
    rel.joininfo = lappend(rel.joininfo, restrictinfo);
  }
}
