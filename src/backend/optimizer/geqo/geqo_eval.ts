// geqo_eval.c
//   Routines to evaluate query trees
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/optimizer/geqo/geqo_eval.c
import { bms_equal } from '../../nodes/bitmapset.ts';
import { lappend, list_delete_nth_cell, list_insert_nth, list_truncate } from '../../nodes/list.ts';
import { generate_grouped_paths, generate_partitionwise_join_paths, generate_useful_gather_paths } from '../path/allpaths.ts';
import { have_join_order_restriction, make_join_rel } from '../path/joinrels.ts';
import { have_relevant_joinclause } from '../util/joininfo.ts';
import { set_cheapest } from '../util/pathnode.ts';
import { CurrentMemoryContext, MemoryContextDelete } from '../../utils/mmgr/mcxt.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { GetGeqoPrivateData } from '../../../include/optimizer/geqo.inline.ts';
import { Fitness } from '../../../include/optimizer/geqo_gene.ts';
import { DBL_MAX, INT_MAX } from '../../../include/system.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Struct, elemAt } from '../../../runtime/c.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Path, PlannerInfo, RelOptInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { GeqoPrivateData } from '../../../include/optimizer/geqo.ts';
import type { Gene } from '../../../include/optimizer/geqo_gene.ts';
import type { HTAB } from '../../../runtime/hash.ts';

/** A "clump" of already-joined relations within gimme_tree */
export class Clump extends Struct {
  /** joinrel for the set of relations */
  joinrel: RelOptInfo = null;
  /** number of input relations in clump */
  size: number = 0;
  $copy(s: any): void { this.joinrel = s.joinrel; this.size = s.size; }
  $clear(): void { this.joinrel = null; this.size = 0; }
  static at(p: Clump, i: number): Clump { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["joinrel", 0, "ptr", 0], ["size", 8, "i32", 0]];
}

// contributed by:
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=
// *  Martin Utesch         * Institute of Automatic Control     *
// =               = University of Mining and Technology =
// *  utesch@aut.tu-freiberg.de  * Freiberg, Germany           *
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=

// A "clump" of already-joined relations within gimme_tree

// joinrel for the set of relations

// number of input relations in clump

/**
 * geqo_eval
 *
 * Returns the fitness of a query tree as an individual of the population.
 *
 * If no legal join order can be extracted from the proposed tour, returns
 * the invalid fitness described in geqo_gene.h.
 */
export function geqo_eval(root: PlannerInfo, tour: Arr<Gene>, num_gene: number): Fitness {
  let mycontext: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  let joinrel: RelOptInfo = null;
  let savelength: number = 0;
  let savehash: HTAB = null;
  // Create a private memory context that will hold all temp storage
  // allocated inside gimme_tree().
  //
  // Since geqo_eval() will be called many times, we can't afford to let all
  // that memory go unreclaimed until end of statement.  Note we make the
  // temp context a child of the planner's normal context, so that it will
  // be freed even if we abort via ereport(ERROR).
  mycontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("GEQO"), 0, 8192, 8388608);
  oldcxt = MemoryContextSwitchTo(mycontext);
  // gimme_tree will add entries to root->join_rel_list, which may or may
  // not already contain some entries.  The newly added entries will be
  // recycled by the MemoryContextDelete below, so we must ensure that the
  // list is restored to its former state before exiting.  We can do this by
  // truncating the list to its original length.  NOTE this assumes that any
  // added entries are appended at the end!
  //
  // We also must take care not to mess up the outer join_rel_hash, if there
  // is one.  We can do this by just temporarily setting the link to NULL.
  // (If we are dealing with enough join rels, which we very likely are, a
  // new hash table will get built and used locally.)
  //
  // join_rel_level[] shouldn't be in use, so just Assert it isn't.
  savelength = list_length(root.join_rel_list);
  savehash = root.join_rel_hash;
  root.join_rel_hash = null;
  // construct the best path for the given combination of relations
  joinrel = gimme_tree(root, tour, num_gene);
  const fitness = new Fitness();
  // compute fitness, if we found a valid join
  //
  // XXX geqo does not currently support optimization for partial result
  // retrieval, nor do we take any cognizance of possible use of
  // parameterized paths --- how to fix?
  if (joinrel) {
    const best_path: Path = joinrel.cheapest_total_path;
    fitness.disabled_nodes = best_path.disabled_nodes;
    fitness.cost = best_path.total_cost;
  } else {
    fitness.disabled_nodes = INT_MAX;
    fitness.cost = DBL_MAX;
  }
  // Restore join_rel_list to its former state, and put back original
  // hashtable if any.
  root.join_rel_list = list_truncate(root.join_rel_list, savelength);
  root.join_rel_hash = savehash;
  // release all the memory acquired within gimme_tree
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(mycontext);
  return fitness;
}

/**
 * gimme_tree
 *   Form planner estimates for a join tree constructed in the specified
 *   order.
 *
 *  'tour' is the proposed join order, of length 'num_gene'
 *
 * Returns a new join relation whose cheapest path is the best plan for
 * this join order.  NB: will return NULL if join order is invalid and
 * we can't modify it into a valid order.
 *
 * The original implementation of this routine always joined in the specified
 * order, and so could only build left-sided plans (and right-sided and
 * mixtures, as a byproduct of the fact that make_join_rel() is symmetric).
 * It could never produce a "bushy" plan.  This had a couple of big problems,
 * of which the worst was that there are situations involving join order
 * restrictions where the only valid plans are bushy.
 *
 * The present implementation takes the given tour as a guideline, but
 * postpones joins that are illegal or seem unsuitable according to some
 * heuristic rules.  This allows correct bushy plans to be generated at need,
 * and as a nice side-effect it seems to materially improve the quality of the
 * generated plans.  Note however that since it's just a heuristic, it can
 * still fail in some cases.  (In particular, we might clump together
 * relations that actually mustn't be joined yet due to LATERAL restrictions;
 * since there's no provision for un-clumping, this must lead to failure.)
 */
export function gimme_tree(root: PlannerInfo, tour: Arr<Gene>, num_gene: number): RelOptInfo {
  const private_: GeqoPrivateData = GetGeqoPrivateData(root);
  let clumps: List = null;
  let rel_count: number = 0;
  // Sometimes, a relation can't yet be joined to others due to heuristics
  // or actual semantic restrictions.  We maintain a list of "clumps" of
  // successfully joined relations, with larger clumps at the front. Each
  // new relation from the tour is added to the first clump it can be joined
  // to; if there is none then it becomes a new clump of its own. When we
  // enlarge an existing clump we check to see if it can now be merged with
  // any other clumps.  After the tour is all scanned, we forget about the
  // heuristics and try to forcibly join any remaining clumps.  If we are
  // unable to merge all the clumps into one, fail.
  clumps = null;
  for (rel_count = 0; rel_count < num_gene; rel_count++) {
    let cur_rel_index: number = 0;
    let cur_rel: RelOptInfo = null;
    let cur_clump: Clump = null;
    // Get the next input relation
    cur_rel_index = tour[rel_count];
    cur_rel = list_nth(private_.initial_rels, cur_rel_index - 1);
    // Make it into a single-rel clump
    cur_clump = new Clump();
    cur_clump.joinrel = cur_rel;
    cur_clump.size = 1;
    // Merge it into the clumps list, using only desirable joins
    clumps = merge_clump(root, clumps, cur_clump, num_gene, false);
  }
  if (list_length(clumps) > 1) {
    // Force-join the remaining clumps in some legal order
    let fclumps: List = null;
    let lc: ListCell = null;
    fclumps = null;
    for (let lc__state = { l: clumps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const clump: Clump = lc.ptr_value;
      fclumps = merge_clump(root, fclumps, clump, num_gene, true);
    }
    clumps = fclumps;
  }
  // Did we succeed in forming a single join relation?
  if (list_length(clumps) !== 1) {
    return null;
  }
  return list_nth_cell(clumps, 0).ptr_value.joinrel;
}

/**
 * Merge a "clump" into the list of existing clumps for gimme_tree.
 *
 * We try to merge the clump into some existing clump, and repeat if
 * successful.  When no more merging is possible, insert the clump
 * into the list, preserving the list ordering rule (namely, that
 * clumps of larger size appear earlier).
 *
 * If force is true, merge anywhere a join is legal, even if it causes
 * a cartesian join to be performed.  When force is false, do only
 * "desirable" joins.
 */
export function merge_clump(root: PlannerInfo, clumps: List, new_clump: Clump, num_gene: number, force: boolean): List {
  let lc: ListCell = null;
  let pos: number = 0;
  // Look for a clump that new_clump can join to
  for (let lc__state = { l: clumps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const old_clump: Clump = lc.ptr_value;
    if (force || desirable_join(root, old_clump.joinrel, new_clump.joinrel)) {
      let joinrel: RelOptInfo = null;
      // Construct a RelOptInfo representing the join of these two input
      // relations.  Note that we expect the joinrel not to exist in
      // root->join_rel_list yet, and so the paths constructed for it
      // will only include the ones we want.
      joinrel = make_join_rel(root, old_clump.joinrel, new_clump.joinrel);
      // Keep searching if join order is not valid
      if (joinrel) {
        const is_top_rel: boolean = bms_equal(joinrel.relids, root.all_query_rels);
        // Create paths for partitionwise joins.
        generate_partitionwise_join_paths(root, joinrel);
        // Except for the topmost scan/join rel, consider gathering
        // partial paths.  We'll do the same for the topmost scan/join
        // rel once we know the final targetlist (see
        // grouping_planner).
        if (!is_top_rel) {
          generate_useful_gather_paths(root, joinrel, false);
        }
        // Find and save the cheapest paths for this joinrel
        set_cheapest(joinrel);
        // Except for the topmost scan/join rel, consider generating
        // partial aggregation paths for the grouped relation on top
        // of the paths of this rel.  After that, we're done creating
        // paths for the grouped relation, so run set_cheapest().
        if (joinrel.grouped_rel !== null && !is_top_rel) {
          const grouped_rel: RelOptInfo = joinrel.grouped_rel;
          generate_grouped_paths(root, grouped_rel, joinrel);
          set_cheapest(grouped_rel);
        }
        // Absorb new clump into old
        old_clump.joinrel = joinrel;
        old_clump.size += new_clump.size;
        pfree(new_clump);
        // Remove old_clump from list
        clumps = lc__state.l = list_delete_nth_cell(clumps, lc__state.i--);
        // Recursively try to merge the enlarged old_clump with
        // others.  When no further merge is possible, we'll reinsert
        // it into the list.
        return merge_clump(root, clumps, old_clump, num_gene, force);
      }
    }
  }
  // No merging is possible, so add new_clump as an independent clump, in
  // proper order according to size.  We can be fast for the common case
  // where it has size 1 --- it should always go at the end.
  if (clumps === null || new_clump.size === 1) {
    return lappend(clumps, new_clump);
  }
  // Else search for the place to insert it
  for (pos = 0; pos < list_length(clumps); pos++) {
    const old_clump: Clump = list_nth(clumps, pos);
    if (new_clump.size > old_clump.size) {
      break;
    }
    // new_clump belongs before old_clump
  }
  clumps = list_insert_nth(clumps, pos, new_clump);
  return clumps;
}

/** Heuristics for gimme_tree: do we want to join these two relations? */
export function desirable_join(root: PlannerInfo, outer_rel: RelOptInfo, inner_rel: RelOptInfo): boolean {
  // Join if there is an applicable join clause, or if there is a join order
  // restriction forcing these rels to be joined.
  if (have_relevant_joinclause(root, outer_rel, inner_rel) || have_join_order_restriction(root, outer_rel, inner_rel)) {
    return true;
  }
  // Otherwise postpone the join till later.
  return false;
}
