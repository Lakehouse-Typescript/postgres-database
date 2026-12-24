// equivclass.c
//   Routines for managing EquivalenceClasses
//
// See src/backend/optimizer/README for discussion of EquivalenceClasses.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/optimizer/path/equivclass.c
import { bms_add_member, bms_add_members, bms_add_range, bms_copy, bms_difference, bms_equal, bms_free, bms_get_singleton_member, bms_int_members, bms_intersect, bms_is_subset, bms_join, bms_make_singleton, bms_membership, bms_next_member, bms_num_members, bms_overlap, bms_union } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, list_concat, list_copy, list_delete_nth_cell, list_free, list_make1_impl, list_member, list_member_oid } from '../../nodes/list.ts';
import { makeBoolConst } from '../../nodes/makefuncs.ts';
import { applyRelabelType, exprCollation, exprType, exprTypmod, expression_returns_set, set_opfuncid } from '../../nodes/nodeFuncs.ts';
import { add_outer_joins_to_relids } from './joinrels.ts';
import { add_vars_to_targetlist, build_implied_join_equality, distribute_restrictinfo_to_rels, process_implied_equality } from '../plan/initsplan.ts';
import { adjust_appendrel_attrs, adjust_appendrel_attrs_multilevel, adjust_child_relids_multilevel } from '../util/appendinfo.ts';
import { contain_agg_clause, contain_volatile_functions, contain_window_function, is_parallel_safe } from '../util/clauses.ts';
import { find_childrel_parents } from '../util/relnode.ts';
import { make_restrictinfo } from '../util/restrictinfo.ts';
import { pull_var_clause, pull_varnos } from '../util/var.ts';
import { remove_nulling_relids } from '../../rewrite/rewriteManip.ts';
import { func_strict, get_func_leakproof, get_mergejoin_opfamilies, get_opcode, get_opfamily_member_for_cmptype, op_hashjoinable, op_input_types } from '../../utils/cache/lsyscache.ts';
import { mul_size } from '../../utils/mmgr/mcxt.ts';
import { COMPARE_EQ } from '../../../include/access/cmptype.ts';
import { RECORDOID } from '../../../include/catalog/pg_type_d.ts';
import { derives_hash } from '../../../include/lib/generated_types.ts';
import { BMS_MULTIPLE } from '../../../include/nodes/bitmapset.ts';
import { get_leftop, get_rightop } from '../../../include/nodes/nodeFuncs.inline.ts';
import { T_CoalesceExpr, T_Const, T_EquivalenceClass, T_EquivalenceMember, T_List, T_NullTest, T_RelabelType, T_Var } from '../../../include/nodes/nodes.ts';
import { EquivalenceClass, EquivalenceMember, EquivalenceMemberIterator, RELOPT_BASEREL, RELOPT_JOINREL, RELOPT_OTHER_JOINREL, RELOPT_OTHER_MEMBER_REL, RELOPT_OTHER_UPPER_REL } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_ptr_cell, list_nth, list_nth_cell, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST, IS_NOT_NULL, NullTest } from '../../../include/nodes/primnodes.ts';
import { PVC_INCLUDE_AGGREGATES, PVC_INCLUDE_PLACEHOLDERS, PVC_INCLUDE_WINDOWFUNCS, PVC_RECURSE_AGGREGATES, PVC_RECURSE_WINDOWFUNCS } from '../../../include/optimizer/optimizer.ts';
import { pg_nextpower2_64 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { UINT_MAX } from '../../../include/system.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Layout, Struct, allocObjs, elemAt, intPtr, makeNode, newArray, objBytes, ptrOrder, reallocArr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { MemoryContextAllocExtended, pfree } from '../../../runtime/memory.ts';
import { hash_bytes } from '../../../runtime/sums.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { Index } from '../../../include/c.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { AppendRelInfo, ForeignKeyOptInfo, IndexClause, JoinDomain, OuterJoinClauseInfo, PathKey, PathTarget, PlannerInfo, RelOptInfo, RestrictInfo, SpecialJoinInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { CoalesceExpr, Expr, OpExpr, RelabelType, TargetEntry, Var } from '../../../include/nodes/primnodes.ts';
import type { ec_matches_callback_type } from '../../../include/optimizer/paths.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export const EC_DERIVES_HASH_THRESHOLD = 32;
export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;
export const SH_STATUS_EMPTY = 0;
export const SH_STATUS_IN_USE = 1;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

/**
 * Hash key identifying a derived clause.
 *
 * This structure should not be filled manually. Use fill_ec_derives_key() to
 * set it up in canonical form.
 */
export class ECDerivesKey extends Struct {
  em1: EquivalenceMember = null;
  em2: EquivalenceMember = null;
  parent_ec: EquivalenceClass = null;
  $copy(s: any): void { this.em1 = s.em1; this.em2 = s.em2; this.parent_ec = s.parent_ec; }
  $clear(): void { this.em1 = null; this.em2 = null; this.parent_ec = null; }
  static at(p: ECDerivesKey, i: number): ECDerivesKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["em1", 0, "ptr", 0], ["em2", 8, "ptr", 0], ["parent_ec", 16, "ptr", 0]];
}

/** Hash table entry in ec_derives_hash. */
export class ECDerivesEntry extends Struct {
  status: number = 0;
  key: ECDerivesKey = new ECDerivesKey();
  rinfo: RestrictInfo = null;
  $copy(s: any): void { this.status = s.status; this.key.$set(s.key); this.rinfo = s.rinfo; }
  $clear(): void { this.status = 0; this.key.$zero(); this.rinfo = null; }
  static at(p: ECDerivesEntry, i: number): ECDerivesEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["status", 0, "u32", 0], ["key", 8, "obj", 0, () => ECDerivesKey], ["rinfo", 32, "ptr", 0]];
}

/** For error reports. */
const $c = 'equivclass.c';

export function derives_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 40n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'derives_compute_size')("hash table too large");
  }
  return size;
}

export function derives_update_parameters(tb: derives_hash, newsize: bigint): void {
  const size: bigint = derives_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function derives_initial_bucket(tb: derives_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function derives_next(tb: derives_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function derives_prev(tb: derives_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function derives_distance(tb: derives_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function derives_entry_hash(tb: derives_hash, entry: ECDerivesEntry): number {
  return hash_bytes(objBytes(entry.key, ECDerivesKey.$size), ECDerivesKey.$size);
}

export function derives_allocate(type: derives_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function derives_free(type: derives_hash, pointer: any): void {
  pfree(pointer);
}

export function derives_create(ctx: MemoryContextData, nelements: number, private_data: any): derives_hash {
  let tb: derives_hash = null;
  let size: bigint = 0n;
  tb = new derives_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = derives_compute_size(size);
  tb.data = allocObjs(ECDerivesEntry, Number(size));
  derives_update_parameters(tb, size);
  return tb;
}

export function derives_destroy(tb: derives_hash): void {
  derives_free(tb, tb.data);
  pfree(tb);
}

export function derives_grow(tb: derives_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: ECDerivesEntry = tb.data;
  let newdata: ECDerivesEntry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = derives_compute_size(newsize);
  tb.data = allocObjs(ECDerivesEntry, Number(newsize));
  derives_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: ECDerivesEntry = ECDerivesEntry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = derives_entry_hash(tb, oldentry);
    optimal = derives_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: ECDerivesEntry = ECDerivesEntry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: ECDerivesEntry = null;
      hash = derives_entry_hash(tb, oldentry);
      startelem2 = derives_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = ECDerivesEntry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = derives_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  derives_free(tb, olddata);
}

export function derives_insert_hash_internal(tb: derives_hash, key: ECDerivesKey, hash: number, found: Arr<boolean>): ECDerivesEntry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: ECDerivesEntry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'derives_insert_hash_internal')("hash table size exceeded");
      }
      derives_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = derives_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: ECDerivesEntry = ECDerivesEntry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        entry.key.$set(key);
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (entry.key.em1 === key.em1 && entry.key.em2 === key.em2 && entry.key.parent_ec === key.parent_ec) {
        found[0] = true;
        return entry;
      }
      curhash = derives_entry_hash(tb, entry);
      curoptimal = derives_initial_bucket(tb, curhash);
      curdist = derives_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: ECDerivesEntry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: ECDerivesEntry = null;
          emptyelem = derives_next(tb, emptyelem, startelem);
          emptyentry = ECDerivesEntry.at(data, emptyelem);
          if (emptyentry.status === SH_STATUS_EMPTY) {
            lastentry = emptyentry;
            break;
          }
          if (++emptydist > 150 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            continue restart$again;
          }
        }
        moveelem = emptyelem;
        while (moveelem !== curelem) {
          let moveentry: ECDerivesEntry = null;
          moveelem = derives_prev(tb, moveelem, startelem);
          moveentry = ECDerivesEntry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        entry.key.$set(key);
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = derives_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function derives_insert(tb: derives_hash, key: ECDerivesKey, found: Arr<boolean>): ECDerivesEntry {
  const hash: number = hash_bytes(objBytes(key, ECDerivesKey.$size), ECDerivesKey.$size);
  return derives_insert_hash_internal(tb, key.$clone(), hash, found);
}

export function derives_lookup_hash_internal(tb: derives_hash, key: ECDerivesKey, hash: number): ECDerivesEntry {
  const startelem: number = derives_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: ECDerivesEntry = ECDerivesEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return null;
    }
    if (entry.key.em1 === key.em1 && entry.key.em2 === key.em2 && entry.key.parent_ec === key.parent_ec) {
      return entry;
    }
    curelem = derives_next(tb, curelem, startelem);
  }
}

export function derives_lookup(tb: derives_hash, key: ECDerivesKey): ECDerivesEntry {
  const hash: number = hash_bytes(objBytes(key, ECDerivesKey.$size), ECDerivesKey.$size);
  return derives_lookup_hash_internal(tb, key.$clone(), hash);
}

// Hash key identifying a derived clause.
//
// This structure should not be filled manually. Use fill_ec_derives_key() to
// set it up in canonical form.

// Hash table entry in ec_derives_hash.

// Threshold for switching from list to hash table

/**
 * process_equivalence
 *   The given clause has a mergejoinable operator and is not an outer-join
 *   qualification, so its two sides can be considered equal
 *   anywhere they are both computable; moreover that equality can be
 *   extended transitively.  Record this knowledge in the EquivalenceClass
 *   data structure, if applicable.  Returns true if successful, false if not
 *   (in which case caller should treat the clause as ordinary, not an
 *   equivalence).
 *
 * In some cases, although we cannot convert a clause into EquivalenceClass
 * knowledge, we can still modify it to a more useful form than the original.
 * Then, *p_restrictinfo will be replaced by a new RestrictInfo, which is what
 * the caller should use for further processing.
 *
 * jdomain is the join domain within which the given clause was found.
 * This limits the applicability of deductions from the EquivalenceClass,
 * as described in optimizer/README.
 *
 * We reject proposed equivalence clauses if they contain leaky functions
 * and have security_level above zero.  The EC evaluation rules require us to
 * apply certain tests at certain joining levels, and we can't tolerate
 * delaying any test on security_level grounds.  By rejecting candidate clauses
 * that might require security delays, we ensure it's safe to apply an EC
 * clause as soon as it's supposed to be applied.
 *
 * On success return, we have also initialized the clause's left_ec/right_ec
 * fields to point to the EquivalenceClass representing it.  This saves lookup
 * effort later.
 *
 * Note: constructing merged EquivalenceClasses is a standard UNION-FIND
 * problem, for which there exist better data structures than simple lists.
 * If this code ever proves to be a bottleneck then it could be sped up ---
 * but for now, simple is beautiful.
 *
 * Note: this is only called during planner startup, not during GEQO
 * exploration, so we need not worry about whether we're in the right
 * memory context.
 */
export function process_equivalence(root: PlannerInfo, p_restrictinfo: Arr<RestrictInfo>, jdomain: JoinDomain): boolean {
  const restrictinfo: RestrictInfo = p_restrictinfo[0];
  const clause: Expr = restrictinfo.clause;
  let opno: Oid = 0;
  let collation: Oid = 0;
  const item1_type = [0];
  const item2_type = [0];
  let item1: Expr = null;
  let item2: Expr = null;
  let item1_relids: Bitmapset = null;
  let item2_relids: Bitmapset = null;
  let opfamilies: List = null;
  let ec1: EquivalenceClass = null;
  let ec2: EquivalenceClass = null;
  let em1: EquivalenceMember = null;
  let em2: EquivalenceMember = null;
  let lc1: ListCell = null;
  let ec2_idx: number = 0;
  // Should not already be marked as having generated an eclass
  // Reject if it is potentially postponable by security considerations
  if (restrictinfo.security_level > 0 && !restrictinfo.leakproof) {
    return false;
  }
  // Extract info from given clause
  opno = (clause as any as OpExpr).opno;
  collation = (clause as any as OpExpr).inputcollid;
  item1 = get_leftop(clause) as any as Expr;
  item2 = get_rightop(clause) as any as Expr;
  item1_relids = restrictinfo.left_relids;
  item2_relids = restrictinfo.right_relids;
  // Ensure both input expressions expose the desired collation (their types
  // should be OK already); see comments for canonicalize_ec_expression.
  item1 = canonicalize_ec_expression(item1, exprType(item1 as any as Node), collation);
  item2 = canonicalize_ec_expression(item2, exprType(item2 as any as Node), collation);
  // Clauses of the form X=X cannot be translated into EquivalenceClasses.
  // We'd either end up with a single-entry EC, losing the knowledge that
  // the clause was present at all, or else make an EC with duplicate
  // entries, causing other issues.
  if (equal(item1, item2)) {
    // If the operator is strict, then the clause can be treated as just
    // "X IS NOT NULL".  (Since we know we are considering a top-level
    // qual, we can ignore the difference between FALSE and NULL results.)
    // It's worth making the conversion because we'll typically get a much
    // better selectivity estimate than we would for X=X.
    //
    // If the operator is not strict, we can't be sure what it will do
    // with NULLs, so don't attempt to optimize it.
    set_opfuncid(clause as any as OpExpr);
    if (func_strict((clause as any as OpExpr).opfuncid)) {
      const ntest: NullTest = makeNode(NullTest, T_NullTest);
      ntest.arg = item1;
      ntest.nulltesttype = IS_NOT_NULL;
      ntest.argisrow = false; // correct even if composite arg
      ntest.location = -1;
      p_restrictinfo[0] = make_restrictinfo(root, ntest, restrictinfo.is_pushed_down, restrictinfo.has_clone, restrictinfo.is_clone, restrictinfo.pseudoconstant, restrictinfo.security_level, null, restrictinfo.incompatible_relids, restrictinfo.outer_relids);
    }
    return false;
  }
  // We use the declared input types of the operator, not exprType() of the
  // inputs, as the nominal datatypes for opfamily lookup.  This presumes
  // that btree operators are always registered with amoplefttype and
  // amoprighttype equal to their declared input types.  We will need this
  // info anyway to build EquivalenceMember nodes, and by extracting it now
  // we can use type comparisons to short-circuit some equal() tests.
  op_input_types(opno, item1_type, item2_type);
  opfamilies = restrictinfo.mergeopfamilies;
  // Sweep through the existing EquivalenceClasses looking for matches to
  // item1 and item2.  These are the possible outcomes:
  //
  // 1. We find both in the same EC.  The equivalence is already known, so
  // there's nothing to do.
  //
  // 2. We find both in different ECs.  Merge the two ECs together.
  //
  // 3. We find just one.  Add the other to its EC.
  //
  // 4. We find neither.  Make a new, two-entry EC.
  //
  // Note: since all ECs are built through this process or the similar
  // search in get_eclass_for_sort_expr(), it's impossible that we'd match
  // an item in more than one existing nonvolatile EC.  So it's okay to stop
  // at the first match.
  ec1 = ec2 = null;
  em1 = em2 = null;
  ec2_idx = -1;
  for (let lc1__state = { l: root.eq_classes, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    const cur_ec: EquivalenceClass = lc1.ptr_value;
    let lc2: ListCell = null;
    // Never match to a volatile EC
    if (cur_ec.ec_has_volatile) {
      continue;
    }
    // The collation has to match; check this first since it's cheaper
    // than the opfamily comparison.
    if (collation !== cur_ec.ec_collation) {
      continue;
    }
    // A "match" requires matching sets of btree opfamilies.  Use of
    // equal() for this test has implications discussed in the comments
    // for get_mergejoin_opfamilies().
    if (!equal(opfamilies, cur_ec.ec_opfamilies)) {
      continue;
    }
    // We don't expect any children yet
    for (let lc2__state = { l: cur_ec.ec_members, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const cur_em: EquivalenceMember = lc2.ptr_value;
      // Child members should not exist in ec_members
      // Match constants only within the same JoinDomain (see
      // optimizer/README).
      if (cur_em.em_is_const && cur_em.em_jdomain !== jdomain) {
        continue;
      }
      if (ec1 === null && item1_type[0] === cur_em.em_datatype && equal(item1, cur_em.em_expr)) {
        ec1 = cur_ec;
        em1 = cur_em;
        if (ec2) {
          break;
        }
      }
      if (ec2 === null && item2_type[0] === cur_em.em_datatype && equal(item2, cur_em.em_expr)) {
        ec2 = cur_ec;
        ec2_idx = lc1__state.i;
        em2 = cur_em;
        if (ec1) {
          break;
        }
      }
    }
    if (ec1 !== null && ec2 !== null) {
      break;
    }
  }
  // Sweep finished, what did we find?
  if (ec1 !== null && ec2 !== null) {
    // If case 1, nothing to do, except add to sources
    if (ec1 === ec2) {
      ec1.ec_sources = lappend(ec1.ec_sources, restrictinfo);
      ec1.ec_min_security = ec1.ec_min_security < restrictinfo.security_level ? ec1.ec_min_security : restrictinfo.security_level;
      ec1.ec_max_security = ec1.ec_max_security > restrictinfo.security_level ? ec1.ec_max_security : restrictinfo.security_level;
      // mark the RI as associated with this eclass
      restrictinfo.left_ec = ec1;
      restrictinfo.right_ec = ec1;
      // mark the RI as usable with this pair of EMs
      restrictinfo.left_em = em1;
      restrictinfo.right_em = em2;
      return true;
    }
    // Case 2: need to merge ec1 and ec2.  This should never happen after
    // the ECs have reached canonical state; otherwise, pathkeys could be
    // rendered non-canonical by the merge, and relation eclass indexes
    // would get broken by removal of an eq_classes list entry.
    if (root.ec_merging_done) {
      throw elog(21, $c, 401, 'process_equivalence')("too late to merge equivalence classes");
    }
    // We add ec2's items to ec1, then set ec2's ec_merged link to point
    // to ec1 and remove ec2 from the eq_classes list.  We cannot simply
    // delete ec2 because that could leave dangling pointers in existing
    // PathKeys.  We leave it behind with a link so that the merged EC can
    // be found.
    ec1.ec_members = list_concat(ec1.ec_members, ec2.ec_members);
    ec1.ec_sources = list_concat(ec1.ec_sources, ec2.ec_sources);
    // Appends ec2's derived clauses to ec1->ec_derives_list and adds them
    // to ec1->ec_derives_hash if present.
    ec_add_derived_clauses(ec1, ec2.ec_derives_list);
    ec1.ec_relids = bms_join(ec1.ec_relids, ec2.ec_relids);
    ec1.ec_has_const = (+ec1.ec_has_const | +ec2.ec_has_const) !== 0;
    // can't need to set has_volatile
    ec1.ec_min_security = ec1.ec_min_security < ec2.ec_min_security ? ec1.ec_min_security : ec2.ec_min_security;
    ec1.ec_max_security = ec1.ec_max_security > ec2.ec_max_security ? ec1.ec_max_security : ec2.ec_max_security;
    ec2.ec_merged = ec1;
    root.eq_classes = list_delete_nth_cell(root.eq_classes, ec2_idx);
    // just to avoid debugging confusion w/ dangling pointers:
    ec2.ec_members = null;
    ec2.ec_sources = null;
    ec_clear_derived_clauses(ec2);
    ec2.ec_relids = null;
    ec1.ec_sources = lappend(ec1.ec_sources, restrictinfo);
    ec1.ec_min_security = ec1.ec_min_security < restrictinfo.security_level ? ec1.ec_min_security : restrictinfo.security_level;
    ec1.ec_max_security = ec1.ec_max_security > restrictinfo.security_level ? ec1.ec_max_security : restrictinfo.security_level;
    // mark the RI as associated with this eclass
    restrictinfo.left_ec = ec1;
    restrictinfo.right_ec = ec1;
    // mark the RI as usable with this pair of EMs
    restrictinfo.left_em = em1;
    restrictinfo.right_em = em2;
  } else if (ec1) {
    // Case 3: add item2 to ec1
    em2 = add_eq_member(ec1, item2, item2_relids, jdomain, item2_type[0]);
    ec1.ec_sources = lappend(ec1.ec_sources, restrictinfo);
    ec1.ec_min_security = ec1.ec_min_security < restrictinfo.security_level ? ec1.ec_min_security : restrictinfo.security_level;
    ec1.ec_max_security = ec1.ec_max_security > restrictinfo.security_level ? ec1.ec_max_security : restrictinfo.security_level;
    // mark the RI as associated with this eclass
    restrictinfo.left_ec = ec1;
    restrictinfo.right_ec = ec1;
    // mark the RI as usable with this pair of EMs
    restrictinfo.left_em = em1;
    restrictinfo.right_em = em2;
  } else if (ec2) {
    // Case 3: add item1 to ec2
    em1 = add_eq_member(ec2, item1, item1_relids, jdomain, item1_type[0]);
    ec2.ec_sources = lappend(ec2.ec_sources, restrictinfo);
    ec2.ec_min_security = ec2.ec_min_security < restrictinfo.security_level ? ec2.ec_min_security : restrictinfo.security_level;
    ec2.ec_max_security = ec2.ec_max_security > restrictinfo.security_level ? ec2.ec_max_security : restrictinfo.security_level;
    // mark the RI as associated with this eclass
    restrictinfo.left_ec = ec2;
    restrictinfo.right_ec = ec2;
    // mark the RI as usable with this pair of EMs
    restrictinfo.left_em = em1;
    restrictinfo.right_em = em2;
  } else {
    // Case 4: make a new, two-entry EC
    const ec: EquivalenceClass = makeNode(EquivalenceClass, T_EquivalenceClass);
    ec.ec_opfamilies = opfamilies;
    ec.ec_collation = collation;
    ec.ec_childmembers_size = 0;
    ec.ec_members = null;
    ec.ec_childmembers = null;
    ec.ec_sources = list_make1_impl(T_List, list_make_ptr_cell(restrictinfo));
    ec.ec_derives_list = null;
    ec.ec_derives_hash = null;
    ec.ec_relids = null;
    ec.ec_has_const = false;
    ec.ec_has_volatile = false;
    ec.ec_broken = false;
    ec.ec_sortref = 0;
    ec.ec_min_security = restrictinfo.security_level;
    ec.ec_max_security = restrictinfo.security_level;
    ec.ec_merged = null;
    em1 = add_eq_member(ec, item1, item1_relids, jdomain, item1_type[0]);
    em2 = add_eq_member(ec, item2, item2_relids, jdomain, item2_type[0]);
    root.eq_classes = lappend(root.eq_classes, ec);
    // mark the RI as associated with this eclass
    restrictinfo.left_ec = ec;
    restrictinfo.right_ec = ec;
    // mark the RI as usable with this pair of EMs
    restrictinfo.left_em = em1;
    restrictinfo.right_em = em2;
  }
  return true;
}

/**
 * canonicalize_ec_expression
 *
 * This function ensures that the expression exposes the expected type and
 * collation, so that it will be equal() to other equivalence-class expressions
 * that it ought to be equal() to.
 *
 * The rule for datatypes is that the exposed type should match what it would
 * be for an input to an operator of the EC's opfamilies; which is usually
 * the declared input type of the operator, but in the case of polymorphic
 * operators no relabeling is wanted (compare the behavior of parse_coerce.c).
 * Expressions coming in from quals will generally have the right type
 * already, but expressions coming from indexkeys may not (because they are
 * represented without any explicit relabel in pg_index), and the same problem
 * occurs for sort expressions (because the parser is likewise cavalier about
 * putting relabels on them).  Such cases will be binary-compatible with the
 * real operators, so adding a RelabelType is sufficient.
 *
 * Also, the expression's exposed collation must match the EC's collation.
 * This is important because in comparisons like "foo < bar COLLATE baz",
 * only one of the expressions has the correct exposed collation as we receive
 * it from the parser.  Forcing both of them to have it ensures that all
 * variant spellings of such a construct behave the same.  Again, we can
 * stick on a RelabelType to force the right exposed collation.  (It might
 * work to not label the collation at all in EC members, but this is risky
 * since some parts of the system expect exprCollation() to deliver the
 * right answer for a sort key.)
 */
export function canonicalize_ec_expression(expr: Expr, req_type: Oid, req_collation: Oid): Expr {
  const expr_type: Oid = exprType(expr as any as Node);
  // For a polymorphic-input-type opclass, just keep the same exposed type.
  // RECORD opclasses work like polymorphic-type ones for this purpose.
  if (req_type === 2283 || req_type === 2277 || req_type === 2776 || req_type === 3500 || req_type === 3831 || req_type === 4537 || (req_type === 5077 || req_type === 5078 || req_type === 5079 || req_type === 5080 || req_type === 4538) || req_type === RECORDOID) {
    req_type = expr_type;
  }
  // No work if the expression exposes the right type/collation already.
  if (expr_type !== req_type || exprCollation(expr as any as Node) !== req_collation) {
    // If we have to change the type of the expression, set typmod to -1,
    // since the new type may not have the same typmod interpretation.
    // When we only have to change collation, preserve the exposed typmod.
    let req_typmod: number = 0;
    if (expr_type !== req_type) {
      req_typmod = -1;
    } else {
      req_typmod = exprTypmod(expr as any as Node);
    }
    // Use applyRelabelType so that we preserve const-flatness.  This is
    // important since eval_const_expressions has already been applied.
    expr = applyRelabelType(expr as any as Node, req_type, req_typmod, req_collation, COERCE_IMPLICIT_CAST, -1, false) as any as Expr;
  }
  return expr;
}

/**
 * make_eq_member
 *   Build a new EquivalenceMember without adding it to an EC.  If 'parent'
 *   is NULL, the result will be a parent member, otherwise a child member.
 */
export function make_eq_member(ec: EquivalenceClass, expr: Expr, relids: Bitmapset, jdomain: JoinDomain, parent: EquivalenceMember, datatype: Oid): EquivalenceMember {
  const em: EquivalenceMember = makeNode(EquivalenceMember, T_EquivalenceMember);
  em.em_expr = expr;
  em.em_relids = relids;
  em.em_is_const = false;
  em.em_is_child = parent !== null;
  em.em_datatype = datatype;
  em.em_jdomain = jdomain;
  em.em_parent = parent;
  if (relids === null) {
    // No Vars, assume it's a pseudoconstant.  This is correct for entries
    // generated from process_equivalence(), because a WHERE clause can't
    // contain aggregates or SRFs, and non-volatility was checked before
    // process_equivalence() ever got called.  But
    // get_eclass_for_sort_expr() has to work harder.  We put the tests
    // there not here to save cycles in the equivalence case.
    em.em_is_const = true;
    ec.ec_has_const = true;
    // it can't affect ec_relids
  }
  return em;
}

/** add_eq_member - build a new non-child EquivalenceMember and add it to 'ec'. */
export function add_eq_member(ec: EquivalenceClass, expr: Expr, relids: Bitmapset, jdomain: JoinDomain, datatype: Oid): EquivalenceMember {
  const em: EquivalenceMember = make_eq_member(ec, expr, relids, jdomain, null, datatype);
  // add to the members list
  ec.ec_members = lappend(ec.ec_members, em);
  // record the relids for parent members
  ec.ec_relids = bms_add_members(ec.ec_relids, relids);
  return em;
}

/**
 * add_child_eq_member
 *   Create an em_is_child=true EquivalenceMember and add it to 'ec'.
 *
 * 'root' is the PlannerInfo that 'ec' belongs to.
 * 'ec' is the EquivalenceClass to add the child member to.
 * 'ec_index' the index of 'ec' within root->eq_classes, or -1 if maintaining
 * the RelOptInfo.eclass_indexes isn't needed.
 * 'expr' is the em_expr for the new member.
 * 'relids' is the 'em_relids' for the new member.
 * 'jdomain' is the 'em_jdomain' for the new member.
 * 'parent_em' is the parent member of the child to create.
 * 'datatype' is the em_datatype of the new member.
 * 'child_relid' defines which element of ec_childmembers to add this member
 * to.  This is generally a RELOPT_OTHER_MEMBER_REL, but for set operations
 * can be a RELOPT_BASEREL representing the set-op children.
 */
export function add_child_eq_member(root: PlannerInfo, ec: EquivalenceClass, ec_index: number, expr: Expr, relids: Bitmapset, jdomain: JoinDomain, parent_em: EquivalenceMember, datatype: Oid, child_relid: Index): EquivalenceMember {
  let em: EquivalenceMember = null;
  // Allocate the array to store child members; an array of Lists indexed by
  // relid, or expand the existing one, if necessary.
  if (ec.ec_childmembers_size < root.simple_rel_array_size) {
    if (ec.ec_childmembers === null) {
      ec.ec_childmembers = newArray(root.simple_rel_array_size, null);
    } else {
      ec.ec_childmembers = reallocArr(ec.ec_childmembers, "ptr", mul_size(8, root.simple_rel_array_size));
    }
    ec.ec_childmembers_size = root.simple_rel_array_size;
  }
  em = make_eq_member(ec, expr, relids, jdomain, parent_em, datatype);
  // add member to the ec_childmembers List for the given child_relid
  ec.ec_childmembers[child_relid] = lappend(ec.ec_childmembers[child_relid], em);
  // Record this EC index for the child rel
  if (ec_index >= 0) {
    const child_rel: RelOptInfo = root.simple_rel_array[child_relid];
    child_rel.eclass_indexes = bms_add_member(child_rel.eclass_indexes, ec_index);
  }
  return em;
}

/**
 * get_eclass_for_sort_expr
 *   Given an expression and opfamily/collation info, find an existing
 *   equivalence class it is a member of; if none, optionally build a new
 *   single-member EquivalenceClass for it.
 *
 * sortref is the SortGroupRef of the originating SortGroupClause, if any,
 * or zero if not.  (It should never be zero if the expression is volatile!)
 *
 * If rel is not NULL, it identifies a specific relation we're considering
 * a path for, and indicates that child EC members for that relation can be
 * considered.  Otherwise child members are ignored.  (Note: since child EC
 * members aren't guaranteed unique, a non-NULL value means that there could
 * be more than one EC that matches the expression; if so it's order-dependent
 * which one you get.  This is annoying but it only happens in corner cases,
 * so for now we live with just reporting the first match.  See also
 * generate_implied_equalities_for_column and match_pathkeys_to_index.)
 *
 * If create_it is true, we'll build a new EquivalenceClass when there is no
 * match.  If create_it is false, we just return NULL when no match.
 *
 * This can be used safely both before and after EquivalenceClass merging;
 * since it never causes merging it does not invalidate any existing ECs
 * or PathKeys.  However, ECs added after path generation has begun are
 * of limited usefulness, so usually it's best to create them beforehand.
 *
 * Note: opfamilies must be chosen consistently with the way
 * process_equivalence() would do; that is, generated from a mergejoinable
 * equality operator.  Else we might fail to detect valid equivalences,
 * generating poor (but not incorrect) plans.
 */
export function get_eclass_for_sort_expr(root: PlannerInfo, expr: Expr, opfamilies: List, opcintype: Oid, collation: Oid, sortref: Index, rel: Bitmapset, create_it: boolean): EquivalenceClass {
  let jdomain: JoinDomain = null;
  let expr_relids: Bitmapset = null;
  let newec: EquivalenceClass = null;
  let newem: EquivalenceMember = null;
  let lc1: ListCell = null;
  let oldcontext: MemoryContextData = null;
  // Ensure the expression exposes the correct type and collation.
  expr = canonicalize_ec_expression(expr, opcintype, collation);
  // Since SortGroupClause nodes are top-level expressions (GROUP BY, ORDER
  // BY, etc), they can be presumed to belong to the top JoinDomain.
  jdomain = list_nth_cell(root.join_domains, 0).ptr_value;
  // Scan through the existing EquivalenceClasses for a match
  for (let lc1__state = { l: root.eq_classes, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    const cur_ec: EquivalenceClass = lc1.ptr_value;
    let cur_em: EquivalenceMember = null;
    // Never match to a volatile EC, except when we are looking at another
    // reference to the same volatile SortGroupClause.
    if (cur_ec.ec_has_volatile && (sortref === 0 || sortref !== cur_ec.ec_sortref)) {
      continue;
    }
    if (collation !== cur_ec.ec_collation) {
      continue;
    }
    if (!equal(opfamilies, cur_ec.ec_opfamilies)) {
      continue;
    }
    const it = new EquivalenceMemberIterator();
    setup_eclass_member_iterator(it, cur_ec, rel);
    while ((cur_em = eclass_member_iterator_next(it)) !== null) {
      // Ignore child members unless they match the request.
      if (cur_em.em_is_child && !bms_equal(cur_em.em_relids, rel)) {
        continue;
      }
      // Match constants only within the same JoinDomain (see
      // optimizer/README).
      if (cur_em.em_is_const && cur_em.em_jdomain !== jdomain) {
        continue;
      }
      if (opcintype === cur_em.em_datatype && equal(expr, cur_em.em_expr)) {
        return cur_ec; // Match!
      }
    }
  }
  // No match; does caller want a NULL result?
  if (!create_it) {
    return null;
  }
  // OK, build a new single-member EC
  //
  // Here, we must be sure that we construct the EC in the right context.
  oldcontext = MemoryContextSwitchTo(root.planner_cxt);
  newec = makeNode(EquivalenceClass, T_EquivalenceClass);
  newec.ec_opfamilies = list_copy(opfamilies);
  newec.ec_collation = collation;
  newec.ec_childmembers_size = 0;
  newec.ec_members = null;
  newec.ec_childmembers = null;
  newec.ec_sources = null;
  newec.ec_derives_list = null;
  newec.ec_derives_hash = null;
  newec.ec_relids = null;
  newec.ec_has_const = false;
  newec.ec_has_volatile = contain_volatile_functions(expr as any as Node);
  newec.ec_broken = false;
  newec.ec_sortref = sortref;
  newec.ec_min_security = UINT_MAX;
  newec.ec_max_security = 0;
  newec.ec_merged = null;
  if (newec.ec_has_volatile && sortref === 0) {
    // should not happen
    throw elog(21, $c, 839, 'get_eclass_for_sort_expr')("volatile EquivalenceClass has no sortref");
  }
  // Get the precise set of relids appearing in the expression.
  expr_relids = pull_varnos(root, expr as any as Node);
  newem = add_eq_member(newec, copyObjectImpl(expr), expr_relids, jdomain, opcintype);
  // add_eq_member doesn't check for volatile functions, set-returning
  // functions, aggregates, or window functions, but such could appear in
  // sort expressions; so we have to check whether its const-marking was
  // correct.
  if (newec.ec_has_const) {
    if (newec.ec_has_volatile || expression_returns_set(expr as any as Node) || contain_agg_clause(expr as any as Node) || contain_window_function(expr as any as Node)) {
      newec.ec_has_const = false;
      newem.em_is_const = false;
    }
  }
  root.eq_classes = lappend(root.eq_classes, newec);
  // If EC merging is already complete, we have to mop up by adding the new
  // EC to the eclass_indexes of the relation(s) mentioned in it.
  if (root.ec_merging_done) {
    const ec_index: number = list_length(root.eq_classes) - 1;
    let i: number = -1;
    while ((i = bms_next_member(newec.ec_relids, i)) > 0) {
      const rel: RelOptInfo = root.simple_rel_array[i];
      // ignore the RTE_GROUP RTE
      if (i === root.group_rtindex) {
        continue;
      }
      if (rel === null) {
        // must be an outer join
        continue;
      }
      rel.eclass_indexes = bms_add_member(rel.eclass_indexes, ec_index);
    }
  }
  MemoryContextSwitchTo(oldcontext);
  return newec;
}

/**
 * find_ec_member_matching_expr
 *   Locate an EquivalenceClass member matching the given expr, if any;
 *   return NULL if no match.
 *
 * "Matching" is defined as "equal after stripping RelabelTypes".
 * This is used for identifying sort expressions, and we need to allow
 * binary-compatible relabeling for some cases involving binary-compatible
 * sort operators.
 *
 * Child EC members are ignored unless they belong to given 'relids'.
 */
export function find_ec_member_matching_expr(ec: EquivalenceClass, expr: Expr, relids: Bitmapset): EquivalenceMember {
  let em: EquivalenceMember = null;
  // We ignore binary-compatible relabeling on both ends
  while (expr !== null && (expr as any as Node).type === T_RelabelType) {
    expr = (expr as any as RelabelType).arg;
  }
  const it = new EquivalenceMemberIterator();
  setup_eclass_member_iterator(it, ec, relids);
  while ((em = eclass_member_iterator_next(it)) !== null) {
    let emexpr: Expr = null;
    // We shouldn't be trying to sort by an equivalence class that
    // contains a constant, so no need to consider such cases any further.
    if (em.em_is_const) {
      continue;
    }
    // Ignore child members unless they belong to the requested rel.
    if (em.em_is_child && !bms_is_subset(em.em_relids, relids)) {
      continue;
    }
    // Match if same expression (after stripping relabel).
    emexpr = em.em_expr;
    while (emexpr !== null && (emexpr as any as Node).type === T_RelabelType) {
      emexpr = (emexpr as any as RelabelType).arg;
    }
    if (equal(emexpr, expr)) {
      return em;
    }
  }
  return null;
}

/**
 * find_computable_ec_member
 *   Locate an EquivalenceClass member that can be computed from the
 *   expressions appearing in "exprs"; return NULL if no match.
 *
 * "exprs" can be either a list of bare expression trees, or a list of
 * TargetEntry nodes.  Typically it will contain Vars and possibly Aggrefs
 * and WindowFuncs; however, when considering an appendrel member the list
 * could contain arbitrary expressions.  We consider an EC member to be
 * computable if all the Vars, PlaceHolderVars, Aggrefs, and WindowFuncs
 * it needs are present in "exprs".
 *
 * There is some subtlety in that definition: for example, if an EC member is
 * Var_A + 1 while what is in "exprs" is Var_A + 2, it's still computable.
 * This works because in the final plan tree, the EC member's expression will
 * be computed as part of the same plan node targetlist that is currently
 * represented by "exprs".  So if we have Var_A available for the existing
 * tlist member, it must be OK to use it in the EC expression too.
 *
 * Unlike find_ec_member_matching_expr, there's no special provision here
 * for binary-compatible relabeling.  This is intentional: if we have to
 * compute an expression in this way, setrefs.c is going to insist on exact
 * matches of Vars to the source tlist.
 *
 * If 'relids' is given, EC members are ignored unless they belong to it.  If
 * 'relids' is NULL, all child members are ignored.
 * Also, non-parallel-safe expressions are ignored if 'require_parallel_safe'.
 *
 * Note: some callers pass root == NULL for notational reasons.  This is OK
 * when require_parallel_safe is false.
 */
export function find_computable_ec_member(root: PlannerInfo, ec: EquivalenceClass, exprs: List, relids: Bitmapset, require_parallel_safe: boolean): EquivalenceMember {
  let exprvars: List = null;
  let em: EquivalenceMember = null;
  // Pull out the Vars and quasi-Vars present in "exprs".  In the typical
  // non-appendrel case, this is just another representation of the same
  // list.  However, it does remove the distinction between the case of a
  // list of plain expressions and a list of TargetEntrys.
  exprvars = pull_var_clause(exprs as any as Node, PVC_INCLUDE_AGGREGATES | PVC_INCLUDE_WINDOWFUNCS | PVC_INCLUDE_PLACEHOLDERS);
  const it = new EquivalenceMemberIterator();
  setup_eclass_member_iterator(it, ec, relids);
  while ((em = eclass_member_iterator_next(it)) !== null) {
    let emvars: List = null;
    let lc2: ListCell = null;
    // We shouldn't be trying to sort by an equivalence class that
    // contains a constant, so no need to consider such cases any further.
    if (em.em_is_const) {
      continue;
    }
    // Ignore child members unless they belong to the requested rel.  If
    // 'relids' is given, ignore parent members that don't belong to it
    // either: for a child rel, a parent member's PlaceHolderVars would
    // otherwise match the translated ones in "exprs", since equal()
    // ignores phexpr and phrels when comparing PlaceHolderVars.
    if ((em.em_is_child || relids !== null) && !bms_is_subset(em.em_relids, relids)) {
      continue;
    }
    // Match if all Vars and quasi-Vars are present in "exprs".
    emvars = pull_var_clause(em.em_expr as any as Node, PVC_INCLUDE_AGGREGATES | PVC_INCLUDE_WINDOWFUNCS | PVC_INCLUDE_PLACEHOLDERS);
    for (let lc2__state = { l: emvars, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      if (!list_member(exprvars, lc2.ptr_value)) {
        break;
      }
    }
    list_free(emvars);
    if (lc2) {
      continue;
    }
    // we hit a non-available Var
    // If requested, reject expressions that are not parallel-safe.  We
    // check this last because it's a rather expensive test.
    if (require_parallel_safe && !is_parallel_safe(root, em.em_expr as any as Node)) {
      continue;
    }
    return em; // found usable expression
  }
  return null;
}

/**
 * relation_can_be_sorted_early
 *   Can this relation be sorted on this EC before the final output step?
 *
 * To succeed, we must find an EC member that prepare_sort_from_pathkeys knows
 * how to sort on, given the rel's reltarget as input.  There are also a few
 * additional constraints based on the fact that the desired sort will be done
 * "early", within the scan/join part of the plan.  Also, non-parallel-safe
 * expressions are ignored if 'require_parallel_safe'.
 *
 * At some point we might want to return the identified EquivalenceMember,
 * but for now, callers only want to know if there is one.
 */
export function relation_can_be_sorted_early(root: PlannerInfo, rel: RelOptInfo, ec: EquivalenceClass, require_parallel_safe: boolean): boolean {
  const target: PathTarget = rel.reltarget;
  let em: EquivalenceMember = null;
  let lc: ListCell = null;
  // Reject volatile ECs immediately; such sorts must always be postponed.
  if (ec.ec_has_volatile) {
    return false;
  }
  // Try to find an EM directly matching some reltarget member.
  for (let lc__state = { l: target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const targetexpr: Expr = lc.ptr_value;
    em = find_ec_member_matching_expr(ec, targetexpr, rel.relids);
    if (em === null) {
      continue;
    }
    // Reject expressions involving set-returning functions, as those
    // can't be computed early either.  (Note: this test and the following
    // one are effectively checking properties of targetexpr, so there's
    // no point in asking whether some other EC member would be better.)
    if (expression_returns_set(em.em_expr as any as Node)) {
      continue;
    }
    // If requested, reject expressions that are not parallel-safe.  We
    // check this last because it's a rather expensive test.
    if (require_parallel_safe && !is_parallel_safe(root, em.em_expr as any as Node)) {
      continue;
    }
    return true;
  }
  // Try to find an expression computable from the reltarget.
  em = find_computable_ec_member(root, ec, target.exprs, rel.relids, require_parallel_safe);
  if (em === null) {
    return false;
  }
  // Reject expressions involving set-returning functions, as those can't be
  // computed early either.  (There's no point in looking for another EC
  // member in this case; since SRFs can't appear in WHERE, they cannot
  // belong to multi-member ECs.)
  if (expression_returns_set(em.em_expr as any as Node)) {
    return false;
  }
  return true;
}

/**
 * generate_base_implied_equalities
 *   Generate any restriction clauses that we can deduce from equivalence
 *   classes.
 *
 * When an EC contains pseudoconstants, our strategy is to generate
 * "member = const1" clauses where const1 is the first constant member, for
 * every other member (including other constants).  If we are able to do this
 * then we don't need any "var = var" comparisons because we've successfully
 * constrained all the vars at their points of creation.  If we fail to
 * generate any of these clauses due to lack of cross-type operators, we fall
 * back to the "ec_broken" strategy described below.  (XXX if there are
 * multiple constants of different types, it's possible that we might succeed
 * in forming all the required clauses if we started from a different const
 * member; but this seems a sufficiently hokey corner case to not be worth
 * spending lots of cycles on.)
 *
 * For ECs that contain no pseudoconstants, we generate derived clauses
 * "member1 = member2" for each pair of members belonging to the same base
 * relation (actually, if there are more than two for the same base relation,
 * we only need enough clauses to link each to each other).  This provides
 * the base case for the recursion: each row emitted by a base relation scan
 * will constrain all computable members of the EC to be equal.  As each
 * join path is formed, we'll add additional derived clauses on-the-fly
 * to maintain this invariant (see generate_join_implied_equalities).
 *
 * If the opfamilies used by the EC do not provide complete sets of cross-type
 * equality operators, it is possible that we will fail to generate a clause
 * that must be generated to maintain the invariant.  (An example: given
 * "WHERE a.x = b.y AND b.y = a.z", the scheme breaks down if we cannot
 * generate "a.x = a.z" as a restriction clause for A.)  In this case we mark
 * the EC "ec_broken" and fall back to regurgitating its original source
 * RestrictInfos at appropriate times.  We do not try to retract any derived
 * clauses already generated from the broken EC, so the resulting plan could
 * be poor due to bad selectivity estimates caused by redundant clauses.  But
 * the correct solution to that is to fix the opfamilies ...
 *
 * Equality clauses derived by this function are passed off to
 * process_implied_equality (in plan/initsplan.c) to be inserted into the
 * restrictinfo datastructures.  Note that this must be called after initial
 * scanning of the quals and before Path construction begins.
 *
 * We make no attempt to avoid generating duplicate RestrictInfos here: we
 * don't search existing source or derived clauses in the EC for matches.  It
 * doesn't really seem worth the trouble to do so.
 */
export function generate_base_implied_equalities(root: PlannerInfo): void {
  let ec_index: number = 0;
  let lc: ListCell = null;
  // At this point, we're done absorbing knowledge of equivalences in the
  // query, so no further EC merging should happen, and ECs remaining in the
  // eq_classes list can be considered canonical.  (But note that it's still
  // possible for new single-member ECs to be added through
  // get_eclass_for_sort_expr().)
  root.ec_merging_done = true;
  ec_index = 0;
  for (let lc__state = { l: root.eq_classes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ec: EquivalenceClass = lc.ptr_value;
    let can_generate_joinclause: boolean = false;
    let i: number = 0; // else shouldn't be in list // not yet anyway...
    // Generate implied equalities that are restriction clauses.
    // Single-member ECs won't generate any deductions, either here or at
    // the join level.
    if (list_length(ec.ec_members) > 1) {
      if (ec.ec_has_const) {
        generate_base_implied_equalities_const(root, ec);
      } else {
        generate_base_implied_equalities_no_const(root, ec);
      }
      // Recover if we failed to generate required derived clauses
      if (ec.ec_broken) {
        generate_base_implied_equalities_broken(root, ec);
      }
      // Detect whether this EC might generate join clauses
      can_generate_joinclause = bms_membership(ec.ec_relids) === BMS_MULTIPLE;
    }
    // Mark the base rels cited in each eclass (which should all exist by
    // now) with the eq_classes indexes of all eclasses mentioning them.
    // This will let us avoid searching in subsequent lookups.  While
    // we're at it, we can mark base rels that have pending eclass joins;
    // this is a cheap version of has_relevant_eclass_joinclause().
    i = -1;
    while ((i = bms_next_member(ec.ec_relids, i)) > 0) {
      const rel: RelOptInfo = root.simple_rel_array[i];
      // ignore the RTE_GROUP RTE
      if (i === root.group_rtindex) {
        continue;
      }
      if (rel === null) {
        // must be an outer join
        continue;
      }
      rel.eclass_indexes = bms_add_member(rel.eclass_indexes, ec_index);
      if (can_generate_joinclause) {
        rel.has_eclass_joins = true;
      }
    }
    ec_index++;
  }
}

/** generate_base_implied_equalities when EC contains pseudoconstant(s) */
export function generate_base_implied_equalities_const(root: PlannerInfo, ec: EquivalenceClass): void {
  let const_em: EquivalenceMember = null;
  let lc: ListCell = null;
  // In the trivial case where we just had one "var = const" clause, push
  // the original clause back into the main planner machinery.  There is
  // nothing to be gained by doing it differently, and we save the effort to
  // re-build and re-analyze an equality clause that will be exactly
  // equivalent to the old one.
  if (list_length(ec.ec_members) === 2 && list_length(ec.ec_sources) === 1) {
    const restrictinfo: RestrictInfo = list_nth_cell(ec.ec_sources, 0).ptr_value;
    distribute_restrictinfo_to_rels(root, restrictinfo);
    return;
  }
  // We don't expect any children yet
  // Find the constant member to use.  We prefer an actual constant to
  // pseudo-constants (such as Params), because the constraint exclusion
  // machinery might be able to exclude relations on the basis of generated
  // "var = const" equalities, but "var = param" won't work for that.
  for (let lc__state = { l: ec.ec_members, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cur_em: EquivalenceMember = lc.ptr_value;
    if (cur_em.em_is_const) {
      const_em = cur_em;
      if ((cur_em.em_expr as any as Node).type === T_Const) {
        break;
      }
    }
  }
  // Generate a derived equality against each other member
  for (let lc__state = { l: ec.ec_members, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cur_em: EquivalenceMember = lc.ptr_value;
    let eq_op: Oid = 0;
    let rinfo: RestrictInfo = null;
    // Child members should not exist in ec_members
    if (cur_em === const_em) {
      continue;
    }
    eq_op = select_equality_operator(ec, cur_em.em_datatype, const_em.em_datatype);
    if (eq_op === 0) {
      // failed...
      ec.ec_broken = true;
      break;
    }
    // We use the constant's em_jdomain as qualscope, so that if the
    // generated clause is variable-free (i.e, both EMs are consts) it
    // will be enforced at the join domain level.
    rinfo = process_implied_equality(root, eq_op, ec.ec_collation, cur_em.em_expr, const_em.em_expr, const_em.em_jdomain.jd_relids, ec.ec_min_security, cur_em.em_is_const);
    // If the clause didn't degenerate to a constant, fill in the correct
    // markings for a mergejoinable clause, and save it as a derived
    // clause. (We will not re-use such clauses directly, but selectivity
    // estimation may consult those later.  Note that this use of derived
    // clauses does not overlap with its use for join clauses, since we
    // never generate join clauses from an ec_has_const eclass.)
    if (rinfo !== null && rinfo.mergeopfamilies !== null) {
      // it's not redundant, so don't set parent_ec
      rinfo.left_ec = rinfo.right_ec = ec;
      rinfo.left_em = cur_em;
      rinfo.right_em = const_em;
      ec_add_derived_clause(ec, rinfo);
    }
  }
}

/** generate_base_implied_equalities when EC contains no pseudoconstants */
export function generate_base_implied_equalities_no_const(root: PlannerInfo, ec: EquivalenceClass): void {
  let prev_ems: Arr<EquivalenceMember> = null;
  let lc: ListCell = null;
  // We scan the EC members once and track the last-seen member for each
  // base relation.  When we see another member of the same base relation,
  // we generate "prev_em = cur_em".  This results in the minimum number of
  // derived clauses, but it's possible that it will fail when a different
  // ordering would succeed.  XXX FIXME: use a UNION-FIND algorithm similar
  // to the way we build merged ECs.  (Use a list-of-lists for each rel.)
  prev_ems = newArray(root.simple_rel_array_size, null);
  // We don't expect any children yet
  for (let lc__state = { l: ec.ec_members, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cur_em: EquivalenceMember = lc.ptr_value;
    const relid = [0];
    // Child members should not exist in ec_members
    if (!bms_get_singleton_member(cur_em.em_relids, relid)) {
      continue;
    }
    if (prev_ems[relid[0]] !== null) {
      const prev_em: EquivalenceMember = prev_ems[relid[0]];
      let eq_op: Oid = 0;
      let rinfo: RestrictInfo = null;
      eq_op = select_equality_operator(ec, prev_em.em_datatype, cur_em.em_datatype);
      if (eq_op === 0) {
        // failed...
        ec.ec_broken = true;
        break;
      }
      // The expressions aren't constants, so the passed qualscope will
      // never be used to place the generated clause.  We just need to
      // be sure it covers both expressions, which em_relids should do.
      rinfo = process_implied_equality(root, eq_op, ec.ec_collation, prev_em.em_expr, cur_em.em_expr, cur_em.em_relids, ec.ec_min_security, false);
      // If the clause didn't degenerate to a constant, fill in the
      // correct markings for a mergejoinable clause.  We don't record
      // it as a derived clause, since we don't currently need to
      // re-find such clauses, and don't want to clutter the
      // derived-clause set with non-join clauses.
      if (rinfo !== null && rinfo.mergeopfamilies !== null) {
        // it's not redundant, so don't set parent_ec
        rinfo.left_ec = rinfo.right_ec = ec;
        rinfo.left_em = prev_em;
        rinfo.right_em = cur_em;
      }
    }
    prev_ems[relid[0]] = cur_em;
  }
  pfree(prev_ems);
  // We also have to make sure that all the Vars used in the member clauses
  // will be available at any join node we might try to reference them at.
  // For the moment we force all the Vars to be available at all join nodes
  // for this eclass.  Perhaps this could be improved by doing some
  // pre-analysis of which members we prefer to join, but it's no worse than
  // what happened in the pre-8.3 code.
  for (let lc__state = { l: ec.ec_members, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cur_em: EquivalenceMember = lc.ptr_value;
    const vars_: List = pull_var_clause(cur_em.em_expr as any as Node, PVC_RECURSE_AGGREGATES | PVC_RECURSE_WINDOWFUNCS | PVC_INCLUDE_PLACEHOLDERS);
    add_vars_to_targetlist(root, vars_, ec.ec_relids);
    list_free(vars_);
  }
}

/**
 * generate_base_implied_equalities cleanup after failure
 *
 * What we must do here is push any zero- or one-relation source RestrictInfos
 * of the EC back into the main restrictinfo datastructures.  Multi-relation
 * clauses will be regurgitated later by generate_join_implied_equalities().
 * (We do it this way to maintain continuity with the case that ec_broken
 * becomes set only after we've gone up a join level or two.)  However, for
 * an EC that contains constants, we can adopt a simpler strategy and just
 * throw back all the source RestrictInfos immediately; that works because
 * we know that such an EC can't become broken later.  (This rule justifies
 * ignoring ec_has_const ECs in generate_join_implied_equalities, even when
 * they are broken.)
 */
export function generate_base_implied_equalities_broken(root: PlannerInfo, ec: EquivalenceClass): void {
  let lc: ListCell = null;
  for (let lc__state = { l: ec.ec_sources, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const restrictinfo: RestrictInfo = lc.ptr_value;
    if (ec.ec_has_const || bms_membership(restrictinfo.required_relids) !== BMS_MULTIPLE) {
      distribute_restrictinfo_to_rels(root, restrictinfo);
    }
  }
}

/**
 * generate_join_implied_equalities
 *   Generate any join clauses that we can deduce from equivalence classes.
 *
 * At a join node, we must enforce restriction clauses sufficient to ensure
 * that all equivalence-class members computable at that node are equal.
 * Since the set of clauses to enforce can vary depending on which subset
 * relations are the inputs, we have to compute this afresh for each join
 * relation pair.  Hence a fresh List of RestrictInfo nodes is built and
 * passed back on each call.
 *
 * In addition to its use at join nodes, this can be applied to generate
 * eclass-based join clauses for use in a parameterized scan of a base rel.
 * The reason for the asymmetry of specifying the inner rel as a RelOptInfo
 * and the outer rel by Relids is that this usage occurs before we have
 * built any join RelOptInfos.
 *
 * An annoying special case for parameterized scans is that the inner rel can
 * be an appendrel child (an "other rel").  In this case we must generate
 * appropriate clauses using child EC members.  add_child_rel_equivalences
 * must already have been done for the child rel.
 *
 * The results are sufficient for use in merge, hash, and plain nestloop join
 * methods.  We do not worry here about selecting clauses that are optimal
 * for use in a parameterized indexscan.  indxpath.c makes its own selections
 * of clauses to use, and if the ones we pick here are redundant with those,
 * the extras will be eliminated at createplan time, using the parent_ec
 * markers that we provide (see is_redundant_derived_clause()).
 *
 * Because the same join clauses are likely to be needed multiple times as
 * we consider different join paths, we avoid generating multiple copies:
 * whenever we select a particular pair of EquivalenceMembers to join,
 * we check to see if the pair matches any original clause (in ec_sources)
 * or previously-built derived clause.  This saves memory and allows
 * re-use of information cached in RestrictInfos.  We also avoid generating
 * commutative duplicates, i.e. if the algorithm selects "a.x = b.y" but
 * we already have "b.y = a.x", we return the existing clause.
 *
 * If we are considering an outer join, sjinfo is the associated OJ info,
 * otherwise it can be NULL.
 *
 * join_relids should always equal bms_union(outer_relids, inner_rel->relids)
 * plus whatever add_outer_joins_to_relids() would add.  We could simplify
 * this function's API by computing it internally, but most callers have the
 * value at hand anyway.
 */
export function generate_join_implied_equalities(root: PlannerInfo, join_relids: Bitmapset, outer_relids: Bitmapset, inner_rel: RelOptInfo, sjinfo: SpecialJoinInfo): List {
  let result: List = null;
  const inner_relids: Bitmapset = inner_rel.relids;
  let nominal_inner_relids: Bitmapset = null;
  let nominal_join_relids: Bitmapset = null;
  let matching_ecs: Bitmapset = null;
  let i: number = 0;
  // If inner rel is a child, extra setup work is needed
  if (inner_rel.reloptkind === RELOPT_OTHER_MEMBER_REL || inner_rel.reloptkind === RELOPT_OTHER_JOINREL || inner_rel.reloptkind === RELOPT_OTHER_UPPER_REL) {
    // Fetch relid set for the topmost parent rel
    nominal_inner_relids = inner_rel.top_parent_relids;
    // ECs will be marked with the parent's relid, not the child's
    nominal_join_relids = bms_union(outer_relids, nominal_inner_relids);
    nominal_join_relids = add_outer_joins_to_relids(root, nominal_join_relids, sjinfo, null);
  } else {
    nominal_inner_relids = inner_relids;
    nominal_join_relids = join_relids;
  }
  // Examine all potentially-relevant eclasses.
  //
  // If we are considering an outer join, we must include "join" clauses
  // that mention either input rel plus the outer join's relid; these
  // represent post-join filter clauses that have to be applied at this
  // join.  We don't have infrastructure that would let us identify such
  // eclasses cheaply, so just fall back to considering all eclasses
  // mentioning anything in nominal_join_relids.
  //
  // At inner joins, we can be smarter: only consider eclasses mentioning
  // both input rels.
  if (sjinfo !== null && sjinfo.ojrelid !== 0) {
    matching_ecs = get_eclass_indexes_for_relids(root, nominal_join_relids);
  } else {
    matching_ecs = get_common_eclass_indexes(root, nominal_inner_relids, outer_relids);
  }
  i = -1;
  while ((i = bms_next_member(matching_ecs, i)) >= 0) {
    const ec: EquivalenceClass = list_nth(root.eq_classes, i);
    let sublist: List = null;
    // ECs containing consts do not need any further enforcement
    if (ec.ec_has_const) {
      continue;
    }
    // Single-member ECs won't generate any deductions
    if (list_length(ec.ec_members) <= 1) {
      continue;
    }
    // Sanity check that this eclass overlaps the join
    if (!ec.ec_broken) {
      sublist = generate_join_implied_equalities_normal(root, ec, join_relids, outer_relids, inner_relids);
    }
    // Recover if we failed to generate required derived clauses
    if (ec.ec_broken) {
      sublist = generate_join_implied_equalities_broken(root, ec, nominal_join_relids, outer_relids, nominal_inner_relids, inner_rel);
    }
    result = list_concat(result, sublist);
  }
  return result;
}

/**
 * generate_join_implied_equalities_for_ecs
 *   As above, but consider only the listed ECs.
 *
 * For the sole current caller, we can assume sjinfo == NULL, that is we are
 * not interested in outer-join filter clauses.  This might need to change
 * in future.
 */
export function generate_join_implied_equalities_for_ecs(root: PlannerInfo, eclasses: List, join_relids: Bitmapset, outer_relids: Bitmapset, inner_rel: RelOptInfo): List {
  let result: List = null;
  const inner_relids: Bitmapset = inner_rel.relids;
  let nominal_inner_relids: Bitmapset = null;
  let nominal_join_relids: Bitmapset = null;
  let lc: ListCell = null;
  // If inner rel is a child, extra setup work is needed
  if (inner_rel.reloptkind === RELOPT_OTHER_MEMBER_REL || inner_rel.reloptkind === RELOPT_OTHER_JOINREL || inner_rel.reloptkind === RELOPT_OTHER_UPPER_REL) {
    // Fetch relid set for the topmost parent rel
    nominal_inner_relids = inner_rel.top_parent_relids;
    // ECs will be marked with the parent's relid, not the child's
    nominal_join_relids = bms_union(outer_relids, nominal_inner_relids);
  } else {
    nominal_inner_relids = inner_relids;
    nominal_join_relids = join_relids;
  }
  for (let lc__state = { l: eclasses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ec: EquivalenceClass = lc.ptr_value;
    let sublist: List = null;
    // ECs containing consts do not need any further enforcement
    if (ec.ec_has_const) {
      continue;
    }
    // Single-member ECs won't generate any deductions
    if (list_length(ec.ec_members) <= 1) {
      continue;
    }
    // We can quickly ignore any that don't overlap the join, too
    if (!bms_overlap(ec.ec_relids, nominal_join_relids)) {
      continue;
    }
    if (!ec.ec_broken) {
      sublist = generate_join_implied_equalities_normal(root, ec, join_relids, outer_relids, inner_relids);
    }
    // Recover if we failed to generate required derived clauses
    if (ec.ec_broken) {
      sublist = generate_join_implied_equalities_broken(root, ec, nominal_join_relids, outer_relids, nominal_inner_relids, inner_rel);
    }
    result = list_concat(result, sublist);
  }
  return result;
}

/** generate_join_implied_equalities for a still-valid EC */
export function generate_join_implied_equalities_normal(root: PlannerInfo, ec: EquivalenceClass, join_relids: Bitmapset, outer_relids: Bitmapset, inner_relids: Bitmapset): List {
  let result: List = null;
  let new_members: List = null;
  let outer_members: List = null;
  let inner_members: List = null;
  let cur_em: EquivalenceMember = null;
  const it = new EquivalenceMemberIterator();
  // First, scan the EC to identify member values that are computable at the
  // outer rel, at the inner rel, or at this relation but not in either
  // input rel.  The outer-rel members should already be enforced equal,
  // likewise for the inner-rel members.  We'll need to create clauses to
  // enforce that any newly computable members are all equal to each other
  // as well as to at least one input member, plus enforce at least one
  // outer-rel member equal to at least one inner-rel member.
  setup_eclass_member_iterator(it, ec, join_relids);
  while ((cur_em = eclass_member_iterator_next(it)) !== null) {
    // We don't need to check explicitly for child EC members.  This test
    // against join_relids will cause them to be ignored except when
    // considering a child inner rel, which is what we want.
    if (!bms_is_subset(cur_em.em_relids, join_relids)) {
      continue;
    }
    // not computable yet, or wrong child
    if (bms_is_subset(cur_em.em_relids, outer_relids)) {
      outer_members = lappend(outer_members, cur_em);
    } else if (bms_is_subset(cur_em.em_relids, inner_relids)) {
      inner_members = lappend(inner_members, cur_em);
    } else {
      new_members = lappend(new_members, cur_em);
    }
  }
  // First, select the joinclause if needed.  We can equate any one outer
  // member to any one inner member, but we have to find a datatype
  // combination for which an opfamily member operator exists.  If we have
  // choices, we prefer simple Var members (possibly with RelabelType) since
  // these are (a) cheapest to compute at runtime and (b) most likely to
  // have useful statistics. Also, prefer operators that are also
  // hashjoinable.
  if (outer_members !== null && inner_members !== null) {
    let best_outer_em: EquivalenceMember = null;
    let best_inner_em: EquivalenceMember = null;
    let best_eq_op: Oid = InvalidOid;
    let best_score: number = -1;
    let rinfo: RestrictInfo = null;
    let lc1: ListCell = null;
    for (let lc1__state = { l: outer_members, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
      const outer_em: EquivalenceMember = lc1.ptr_value;
      let lc2: ListCell = null;
      for (let lc2__state = { l: inner_members, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const inner_em: EquivalenceMember = lc2.ptr_value;
        let eq_op: Oid = 0;
        let score: number = 0;
        eq_op = select_equality_operator(ec, outer_em.em_datatype, inner_em.em_datatype);
        if (eq_op === 0) {
          continue;
        }
        score = 0;
        if ((outer_em.em_expr as any as Node).type === T_Var || (outer_em.em_expr as any as Node).type === T_RelabelType && ((outer_em.em_expr as any as RelabelType).arg as any as Node).type === T_Var) {
          score++;
        }
        if ((inner_em.em_expr as any as Node).type === T_Var || (inner_em.em_expr as any as Node).type === T_RelabelType && ((inner_em.em_expr as any as RelabelType).arg as any as Node).type === T_Var) {
          score++;
        }
        if (op_hashjoinable(eq_op, exprType(outer_em.em_expr as any as Node))) {
          score++;
        }
        if (score > best_score) {
          best_outer_em = outer_em;
          best_inner_em = inner_em;
          best_eq_op = eq_op;
          best_score = score;
          if (best_score === 3) {
            break;
          }
          // no need to look further
        }
      }
      if (best_score === 3) {
        break;
      }
      // no need to look further
    }
    if (best_score < 0) {
      // failed...
      ec.ec_broken = true;
      return null;
    }
    // Create clause, setting parent_ec to mark it as redundant with other
    // joinclauses
    rinfo = create_join_clause(root, ec, best_eq_op, best_outer_em, best_inner_em, ec);
    result = lappend(result, rinfo);
  }
  // Now deal with building restrictions for any expressions that involve
  // Vars from both sides of the join.  We have to equate all of these to
  // each other as well as to at least one old member (if any).
  //
  // XXX as in generate_base_implied_equalities_no_const, we could be a lot
  // smarter here to avoid unnecessary failures in cross-type situations.
  // For now, use the same left-to-right method used there.
  if (new_members) {
    const old_members: List = list_concat(outer_members, inner_members);
    let prev_em: EquivalenceMember = null;
    let rinfo: RestrictInfo = null;
    let lc1: ListCell = null;
    // For now, arbitrarily take the first old_member as the one to use
    if (old_members) {
      new_members = lappend(new_members, list_nth_cell(old_members, 0).ptr_value);
    }
    for (let lc1__state = { l: new_members, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
      cur_em = lc1.ptr_value;
      if (prev_em !== null) {
        let eq_op: Oid = 0;
        eq_op = select_equality_operator(ec, prev_em.em_datatype, cur_em.em_datatype);
        if (eq_op === 0) {
          // failed...
          ec.ec_broken = true;
          return null;
        }
        // do NOT set parent_ec, this qual is not redundant!
        rinfo = create_join_clause(root, ec, eq_op, prev_em, cur_em, null);
        result = lappend(result, rinfo);
      }
      prev_em = cur_em;
    }
  }
  return result;
}

/**
 * generate_join_implied_equalities cleanup after failure
 *
 * Return any original RestrictInfos that are enforceable at this join.
 *
 * In the case of a child inner relation, we have to translate the
 * original RestrictInfos from parent to child Vars.
 */
export function generate_join_implied_equalities_broken(root: PlannerInfo, ec: EquivalenceClass, nominal_join_relids: Bitmapset, outer_relids: Bitmapset, nominal_inner_relids: Bitmapset, inner_rel: RelOptInfo): List {
  let result: List = null;
  let lc: ListCell = null;
  for (let lc__state = { l: ec.ec_sources, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const restrictinfo: RestrictInfo = lc.ptr_value;
    const clause_relids: Bitmapset = restrictinfo.required_relids;
    if (bms_is_subset(clause_relids, nominal_join_relids) && !bms_is_subset(clause_relids, outer_relids) && !bms_is_subset(clause_relids, nominal_inner_relids)) {
      result = lappend(result, restrictinfo);
    }
  }
  // If we have to translate, just brute-force apply adjust_appendrel_attrs
  // to all the RestrictInfos at once.  This will result in returning
  // RestrictInfos that are not included in EC's derived clauses, but there
  // shouldn't be any duplication, and it's a sufficiently narrow corner
  // case that we shouldn't sweat too much over it anyway.
  //
  // Since inner_rel might be an indirect descendant of the baserel
  // mentioned in the ec_sources clauses, we have to be prepared to apply
  // multiple levels of Var translation.
  if ((inner_rel.reloptkind === RELOPT_OTHER_MEMBER_REL || inner_rel.reloptkind === RELOPT_OTHER_JOINREL || inner_rel.reloptkind === RELOPT_OTHER_UPPER_REL) && result !== null) {
    result = adjust_appendrel_attrs_multilevel(root, result as any as Node, inner_rel, inner_rel.top_parent) as any as List;
  }
  return result;
}

/**
 * select_equality_operator
 *   Select a suitable equality operator for comparing two EC members
 *
 * Returns InvalidOid if no operator can be found for this datatype combination
 */
export function select_equality_operator(ec: EquivalenceClass, lefttype: Oid, righttype: Oid): Oid {
  let lc: ListCell = null;
  for (let lc__state = { l: ec.ec_opfamilies, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const opfamily: Oid = lc.oid_value;
    let opno: Oid = 0;
    opno = get_opfamily_member_for_cmptype(opfamily, lefttype, righttype, COMPARE_EQ);
    if (opno === 0) {
      continue;
    }
    // If no barrier quals in query, don't worry about leaky operators
    if (ec.ec_max_security === 0) {
      return opno;
    }
    // Otherwise, insist that selected operators be leakproof
    if (get_func_leakproof(get_opcode(opno))) {
      return opno;
    }
  }
  return InvalidOid;
}

/**
 * create_join_clause
 *   Find or make a RestrictInfo comparing the two given EC members
 *   with the given operator (or, possibly, its commutator, because
 *   the ordering of the operands in the result is not guaranteed).
 *
 * parent_ec is either equal to ec (if the clause is a potentially-redundant
 * join clause) or NULL (if not).  We have to treat this as part of the
 * match requirements --- it's possible that a clause comparing the same two
 * EMs is a join clause in one join path and a restriction clause in another.
 */
export function create_join_clause(root: PlannerInfo, ec: EquivalenceClass, opno: Oid, leftem: EquivalenceMember, rightem: EquivalenceMember, parent_ec: EquivalenceClass): RestrictInfo {
  let rinfo: RestrictInfo = null;
  let parent_rinfo: RestrictInfo = null;
  let oldcontext: MemoryContextData = null;
  rinfo = ec_search_clause_for_ems(root, ec, leftem, rightem, parent_ec);
  if (rinfo) {
    return rinfo;
  }
  // Not there, so build it, in planner context so we can re-use it. (Not
  // important in normal planning, but definitely so in GEQO.)
  oldcontext = MemoryContextSwitchTo(root.planner_cxt);
  // If either EM is a child, recursively create the corresponding
  // parent-to-parent clause, so that we can duplicate its rinfo_serial.
  if (leftem.em_is_child || rightem.em_is_child) {
    const leftp: EquivalenceMember = leftem.em_parent ? leftem.em_parent : leftem;
    const rightp: EquivalenceMember = rightem.em_parent ? rightem.em_parent : rightem;
    parent_rinfo = create_join_clause(root, ec, opno, leftp, rightp, parent_ec);
  }
  rinfo = build_implied_join_equality(root, opno, ec.ec_collation, leftem.em_expr, rightem.em_expr, bms_union(leftem.em_relids, rightem.em_relids), ec.ec_min_security);
  // If either EM is a child, set the clause's clause_relids from the
  // members' em_relids rather than the relids found in the expressions.
  // These normally match, but not for UNION ALL sub-selects whose output
  // items are constants (mentioning no rels) or contain lateral references
  // (mentioning rels that the child's parameterization supplies).  We must
  // do this so that join_clause_is_movable_into() will think that the
  // clause should be evaluated at the correct place.
  if (leftem.em_is_child || rightem.em_is_child) {
    let baserels: Bitmapset = null;
    rinfo.clause_relids = bms_union(leftem.em_relids, rightem.em_relids);
    // keep num_base_rels in sync, as in make_restrictinfo()
    baserels = bms_difference(rinfo.clause_relids, root.outer_join_rels);
    rinfo.num_base_rels = bms_num_members(baserels);
    bms_free(baserels);
  }
  // If it's a child clause, copy the parent's rinfo_serial
  if (parent_rinfo) {
    rinfo.rinfo_serial = parent_rinfo.rinfo_serial;
  } else {
    let counterpart: RestrictInfo = null;
    // If a clause comparing the same two EMs already exists with the
    // opposite parent_ec marking, adopt its rinfo_serial: the two clauses
    // enforce the same condition, and they must share a serial number
    // lest we enforce that condition more than once in a plan.
    counterpart = ec_search_clause_for_ems(root, ec, leftem, rightem, parent_ec ? null : ec);
    if (counterpart) {
      rinfo.rinfo_serial = counterpart.rinfo_serial;
    }
  }
  // Mark the clause as redundant, or not
  rinfo.parent_ec = parent_ec;
  // We know the correct values for left_ec/right_ec, ie this particular EC,
  // so we can just set them directly instead of forcing another lookup.
  rinfo.left_ec = ec;
  rinfo.right_ec = ec;
  // Mark it as usable with these EMs
  rinfo.left_em = leftem;
  rinfo.right_em = rightem;
  // and save it for possible re-use
  ec_add_derived_clause(ec, rinfo);
  MemoryContextSwitchTo(oldcontext);
  return rinfo;
}

/**
 * reconsider_outer_join_clauses
 *   Re-examine any outer-join clauses that were set aside by
 *   distribute_qual_to_rels(), and see if we can derive any
 *   EquivalenceClasses from them.  Then, if they were not made
 *   redundant, push them out into the regular join-clause lists.
 *
 * When we have mergejoinable clauses A = B that are outer-join clauses,
 * we can't blindly combine them with other clauses A = C to deduce B = C,
 * since in fact the "equality" A = B won't necessarily hold above the
 * outer join (one of the variables might be NULL instead).  Nonetheless
 * there are cases where we can add qual clauses using transitivity.
 *
 * One case that we look for here is an outer-join clause OUTERVAR = INNERVAR
 * for which there is also an equivalence clause OUTERVAR = CONSTANT.
 * It is safe and useful to push a clause INNERVAR = CONSTANT into the
 * evaluation of the inner (nullable) relation, because any inner rows not
 * meeting this condition will not contribute to the outer-join result anyway.
 * (Any outer rows they could join to will be eliminated by the pushed-down
 * equivalence clause.)
 *
 * Note that the above rule does not work for full outer joins; nor is it
 * very interesting to consider cases where the generated equivalence clause
 * would involve relations outside the outer join, since such clauses couldn't
 * be pushed into the inner side's scan anyway.  So the restriction to
 * outervar = pseudoconstant is not really giving up anything.
 *
 * For full-join cases, we can only do something useful if it's a FULL JOIN
 * USING and a merged column has an equivalence MERGEDVAR = CONSTANT.
 * By the time it gets here, the merged column will look like
 *   COALESCE(LEFTVAR, RIGHTVAR)
 * and we will have a full-join clause LEFTVAR = RIGHTVAR that we can match
 * the COALESCE expression to. In this situation we can push LEFTVAR = CONSTANT
 * and RIGHTVAR = CONSTANT into the input relations, since any rows not
 * meeting these conditions cannot contribute to the join result.
 *
 * Again, there isn't any traction to be gained by trying to deal with
 * clauses comparing a mergedvar to a non-pseudoconstant.  So we can make
 * use of the EquivalenceClasses to search for matching variables that were
 * equivalenced to constants.  The interesting outer-join clauses were
 * accumulated for us by distribute_qual_to_rels.
 *
 * When we find one of these cases, we implement the changes we want by
 * generating a new equivalence clause INNERVAR = CONSTANT (or LEFTVAR, etc)
 * and pushing it into the EquivalenceClass structures.  This is because we
 * may already know that INNERVAR is equivalenced to some other var(s), and
 * we'd like the constant to propagate to them too.  Note that it would be
 * unsafe to merge any existing EC for INNERVAR with the OUTERVAR's EC ---
 * that could result in propagating constant restrictions from
 * INNERVAR to OUTERVAR, which would be very wrong.
 *
 * It's possible that the INNERVAR is also an OUTERVAR for some other
 * outer-join clause, in which case the process can be repeated.  So we repeat
 * looping over the lists of clauses until no further deductions can be made.
 * Whenever we do make a deduction, we remove the generating clause from the
 * lists, since we don't want to make the same deduction twice.
 *
 * If we don't find any match for a set-aside outer join clause, we must
 * throw it back into the regular joinclause processing by passing it to
 * distribute_restrictinfo_to_rels().  If we do generate a derived clause,
 * however, the outer-join clause is redundant.  We must still put some
 * clause into the regular processing, because otherwise the join will be
 * seen as a clauseless join and avoided during join order searching.
 * We handle this by generating a constant-TRUE clause that is marked with
 * the same required_relids etc as the removed outer-join clause, thus
 * making it a join clause between the correct relations.
 *
 * However, we can't do that for a clone clause, since it may be applied
 * above a commuted outer join that has already null-extended OUTERVAR but
 * whose relid has not yet been added to the joinrel.  The original strict
 * clause is needed there to reject the null-extended rows, so we throw
 * back a clone as-is, marked redundant for selectivity estimation.
 */
export function reconsider_outer_join_clauses(root: PlannerInfo): void {
  let found: boolean = false;
  let cell: ListCell = null;
  // Outer loop repeats until we find no more deductions
  do {
    found = false;
    // Process the LEFT JOIN clauses
    for (let cell__state = { l: root.left_join_clauses, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const ojcinfo: OuterJoinClauseInfo = cell.ptr_value;
      if (reconsider_outer_join_clause(root, ojcinfo, true)) {
        let rinfo: RestrictInfo = ojcinfo.rinfo;
        found = true;
        // remove it from the list
        root.left_join_clauses = cell__state.l = list_delete_nth_cell(root.left_join_clauses, cell__state.i--);
        // throw back a clone as-is (see notes above)
        if (rinfo.has_clone || rinfo.is_clone) {
          // but the thrown-back clause has no extra selectivity
          rinfo.norm_selec = 2;
          rinfo.outer_selec = 1;
          distribute_restrictinfo_to_rels(root, rinfo);
          continue;
        }
        // throw back a dummy replacement clause (see notes above)
        rinfo = make_restrictinfo(root, makeBoolConst(true, false) as any as Expr, rinfo.is_pushed_down, rinfo.has_clone, rinfo.is_clone, false, 0, rinfo.required_relids, rinfo.incompatible_relids, rinfo.outer_relids);
        // pseudoconstant
        // security_level
        distribute_restrictinfo_to_rels(root, rinfo);
      }
    }
    // Process the RIGHT JOIN clauses
    for (let cell__state = { l: root.right_join_clauses, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const ojcinfo: OuterJoinClauseInfo = cell.ptr_value;
      if (reconsider_outer_join_clause(root, ojcinfo, false)) {
        let rinfo: RestrictInfo = ojcinfo.rinfo;
        found = true;
        // remove it from the list
        root.right_join_clauses = cell__state.l = list_delete_nth_cell(root.right_join_clauses, cell__state.i--);
        // throw back a clone as-is (see notes above)
        if (rinfo.has_clone || rinfo.is_clone) {
          // but the thrown-back clause has no extra selectivity
          rinfo.norm_selec = 2;
          rinfo.outer_selec = 1;
          distribute_restrictinfo_to_rels(root, rinfo);
          continue;
        }
        // throw back a dummy replacement clause (see notes above)
        rinfo = make_restrictinfo(root, makeBoolConst(true, false) as any as Expr, rinfo.is_pushed_down, rinfo.has_clone, rinfo.is_clone, false, 0, rinfo.required_relids, rinfo.incompatible_relids, rinfo.outer_relids);
        // pseudoconstant
        // security_level
        distribute_restrictinfo_to_rels(root, rinfo);
      }
    }
    // Process the FULL JOIN clauses
    for (let cell__state = { l: root.full_join_clauses, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const ojcinfo: OuterJoinClauseInfo = cell.ptr_value;
      if (reconsider_full_join_clause(root, ojcinfo)) {
        let rinfo: RestrictInfo = ojcinfo.rinfo;
        found = true;
        // remove it from the list
        root.full_join_clauses = cell__state.l = list_delete_nth_cell(root.full_join_clauses, cell__state.i--);
        // throw back a dummy replacement clause (see notes above)
        rinfo = make_restrictinfo(root, makeBoolConst(true, false) as any as Expr, rinfo.is_pushed_down, rinfo.has_clone, rinfo.is_clone, false, 0, rinfo.required_relids, rinfo.incompatible_relids, rinfo.outer_relids);
        // pseudoconstant
        // security_level
        distribute_restrictinfo_to_rels(root, rinfo);
      }
    }
  } while (found);
  // Now, any remaining clauses have to be thrown back
  for (let cell__state = { l: root.left_join_clauses, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const ojcinfo: OuterJoinClauseInfo = cell.ptr_value;
    distribute_restrictinfo_to_rels(root, ojcinfo.rinfo);
  }
  for (let cell__state = { l: root.right_join_clauses, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const ojcinfo: OuterJoinClauseInfo = cell.ptr_value;
    distribute_restrictinfo_to_rels(root, ojcinfo.rinfo);
  }
  for (let cell__state = { l: root.full_join_clauses, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const ojcinfo: OuterJoinClauseInfo = cell.ptr_value;
    distribute_restrictinfo_to_rels(root, ojcinfo.rinfo);
  }
}

/**
 * reconsider_outer_join_clauses for a single LEFT/RIGHT JOIN clause
 *
 * Returns true if we were able to propagate a constant through the clause.
 */
export function reconsider_outer_join_clause(root: PlannerInfo, ojcinfo: OuterJoinClauseInfo, outer_on_left: boolean): boolean {
  const rinfo: RestrictInfo = ojcinfo.rinfo;
  const sjinfo: SpecialJoinInfo = ojcinfo.sjinfo;
  let outervar: Expr = null;
  let innervar: Expr = null;
  let opno: Oid = 0;
  let collation: Oid = 0;
  const left_type = [0];
  const right_type = [0];
  let inner_datatype: Oid = 0;
  let inner_relids: Bitmapset = null;
  let lc1: ListCell = null;
  opno = (rinfo.clause as any as OpExpr).opno;
  collation = (rinfo.clause as any as OpExpr).inputcollid;
  // Extract needed info from the clause
  op_input_types(opno, left_type, right_type);
  if (outer_on_left) {
    outervar = get_leftop(rinfo.clause) as any as Expr;
    innervar = get_rightop(rinfo.clause) as any as Expr;
    inner_datatype = right_type[0];
    inner_relids = rinfo.right_relids;
  } else {
    outervar = get_rightop(rinfo.clause) as any as Expr;
    innervar = get_leftop(rinfo.clause) as any as Expr;
    inner_datatype = left_type[0];
    inner_relids = rinfo.left_relids;
  }
  // Scan EquivalenceClasses for a match to outervar
  for (let lc1__state = { l: root.eq_classes, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    const cur_ec: EquivalenceClass = lc1.ptr_value;
    let match: boolean = false;
    let lc2: ListCell = null;
    // We don't expect any children yet
    // Ignore EC unless it contains pseudoconstants
    if (!cur_ec.ec_has_const) {
      continue;
    }
    // Never match to a volatile EC
    if (cur_ec.ec_has_volatile) {
      continue;
    }
    // It has to match the outer-join clause as to semantics, too
    if (collation !== cur_ec.ec_collation) {
      continue;
    }
    if (!equal(rinfo.mergeopfamilies, cur_ec.ec_opfamilies)) {
      continue;
    }
    // Does it contain a match to outervar?
    match = false;
    for (let lc2__state = { l: cur_ec.ec_members, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const cur_em: EquivalenceMember = lc2.ptr_value;
      // Child members should not exist in ec_members
      if (equal(outervar, cur_em.em_expr)) {
        match = true;
        break;
      }
    }
    if (!match) {
      continue;
    }
    // no match, so ignore this EC
    // Yes it does!  Try to generate a clause INNERVAR = CONSTANT for each
    // CONSTANT in the EC.  Note that we must succeed with at least one
    // constant before we can decide to throw away the outer-join clause.
    match = false;
    for (let lc2__state = { l: cur_ec.ec_members, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const cur_em: EquivalenceMember = lc2.ptr_value;
      let eq_op: Oid = 0;
      const newrinfo = [null] as Arr<RestrictInfo>;
      let jdomain: JoinDomain = null;
      if (!cur_em.em_is_const) {
        continue;
      }
      // ignore non-const members
      eq_op = select_equality_operator(cur_ec, inner_datatype, cur_em.em_datatype);
      if (eq_op === 0) {
        continue;
      }
      // can't generate equality
      newrinfo[0] = build_implied_join_equality(root, eq_op, cur_ec.ec_collation, innervar, cur_em.em_expr, bms_copy(inner_relids), cur_ec.ec_min_security);
      // This equality holds within the OJ's child JoinDomain
      jdomain = find_join_domain(root, sjinfo.syn_righthand);
      if (process_equivalence(root, newrinfo, jdomain)) {
        match = true;
      }
    }
    // If we were able to equate INNERVAR to any constant, report success.
    // Otherwise, fall out of the search loop, since we know the OUTERVAR
    // appears in at most one EC.
    if (match) {
      return true;
    } else {
      break;
    }
  }
  return false; // failed to make any deduction
}

/**
 * reconsider_outer_join_clauses for a single FULL JOIN clause
 *
 * Returns true if we were able to propagate a constant through the clause.
 */
export function reconsider_full_join_clause(root: PlannerInfo, ojcinfo: OuterJoinClauseInfo): boolean {
  const rinfo: RestrictInfo = ojcinfo.rinfo;
  const sjinfo: SpecialJoinInfo = ojcinfo.sjinfo;
  const fjrelids: Bitmapset = bms_make_singleton(sjinfo.ojrelid | 0);
  let leftvar: Expr = null;
  let rightvar: Expr = null;
  let opno: Oid = 0;
  let collation: Oid = 0;
  const left_type = [0];
  const right_type = [0];
  let left_relids: Bitmapset = null;
  let right_relids: Bitmapset = null;
  let left_jdomain: JoinDomain = null;
  let right_jdomain: JoinDomain = null;
  let lc1: ListCell = null;
  // Extract needed info from the clause
  opno = (rinfo.clause as any as OpExpr).opno;
  collation = (rinfo.clause as any as OpExpr).inputcollid;
  op_input_types(opno, left_type, right_type);
  leftvar = get_leftop(rinfo.clause) as any as Expr;
  rightvar = get_rightop(rinfo.clause) as any as Expr;
  left_relids = rinfo.left_relids;
  right_relids = rinfo.right_relids;
  // Identify the child JoinDomains within which LEFTVAR = CONSTANT and
  // RIGHTVAR = CONSTANT would hold.  We mustn't assume that LEFTVAR comes
  // from the join's lefthand input, since the clause might have been
  // written as, say, "a FULL JOIN b ON b.y = a.x".  If the clause doesn't
  // relate an expression of one input to an expression of the other, we
  // can't deduce anything from it.
  if (bms_is_subset(left_relids, sjinfo.syn_lefthand) && bms_is_subset(right_relids, sjinfo.syn_righthand)) {
    left_jdomain = find_join_domain(root, sjinfo.syn_lefthand);
    right_jdomain = find_join_domain(root, sjinfo.syn_righthand);
  } else if (bms_is_subset(left_relids, sjinfo.syn_righthand) && bms_is_subset(right_relids, sjinfo.syn_lefthand)) {
    left_jdomain = find_join_domain(root, sjinfo.syn_righthand);
    right_jdomain = find_join_domain(root, sjinfo.syn_lefthand);
  } else {
    return false;
  }
  for (let lc1__state = { l: root.eq_classes, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    const cur_ec: EquivalenceClass = lc1.ptr_value;
    let coal_em: EquivalenceMember = null;
    let match: boolean = false;
    let matchleft: boolean = false;
    let matchright: boolean = false;
    let lc2: ListCell = null;
    let coal_idx: number = -1;
    // We don't expect any children yet
    // Ignore EC unless it contains pseudoconstants
    if (!cur_ec.ec_has_const) {
      continue;
    }
    // Never match to a volatile EC
    if (cur_ec.ec_has_volatile) {
      continue;
    }
    // It has to match the outer-join clause as to semantics, too
    if (collation !== cur_ec.ec_collation) {
      continue;
    }
    if (!equal(rinfo.mergeopfamilies, cur_ec.ec_opfamilies)) {
      continue;
    }
    // Does it contain a COALESCE(leftvar, rightvar) construct?
    //
    // We can assume the COALESCE() inputs are in the same order as the
    // join clause, since both were automatically generated in the cases
    // we care about.
    //
    // XXX currently this may fail to match in cross-type cases because
    // the COALESCE will contain typecast operations while the join clause
    // may not (if there is a cross-type mergejoin operator available for
    // the two column types). Is it OK to strip implicit coercions from
    // the COALESCE arguments?
    match = false;
    for (let lc2__state = { l: cur_ec.ec_members, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      coal_em = lc2.ptr_value;
      // Child members should not exist in ec_members
      if ((coal_em.em_expr as any as Node).type === T_CoalesceExpr) {
        const cexpr: CoalesceExpr = coal_em.em_expr as any as CoalesceExpr;
        let cfirst: Node = null;
        let csecond: Node = null;
        if (list_length(cexpr.args) !== 2) {
          continue;
        }
        cfirst = list_nth_cell(cexpr.args, 0).ptr_value;
        csecond = list_nth_cell(cexpr.args, 1).ptr_value;
        // The COALESCE arguments will be marked as possibly nulled by
        // the full join, while we wish to generate clauses that apply
        // to the join's inputs.  So we must strip the join from the
        // nullingrels fields of cfirst/csecond before comparing them
        // to leftvar/rightvar.  (Perhaps with a less hokey
        // representation for FULL JOIN USING output columns, this
        // wouldn't be needed?)
        cfirst = remove_nulling_relids(cfirst, fjrelids, null);
        csecond = remove_nulling_relids(csecond, fjrelids, null);
        if (equal(leftvar, cfirst) && equal(rightvar, csecond)) {
          coal_idx = lc2__state.i;
          match = true;
          break;
        }
      }
    }
    if (!match) {
      continue;
    }
    // no match, so ignore this EC
    // Yes it does!  Try to generate clauses LEFTVAR = CONSTANT and
    // RIGHTVAR = CONSTANT for each CONSTANT in the EC.  Note that we must
    // succeed with at least one constant for each var before we can
    // decide to throw away the outer-join clause.
    matchleft = matchright = false;
    for (let lc2__state = { l: cur_ec.ec_members, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const cur_em: EquivalenceMember = lc2.ptr_value;
      let eq_op: Oid = 0;
      const newrinfo = [null] as Arr<RestrictInfo>;
      if (!cur_em.em_is_const) {
        continue;
      }
      // ignore non-const members
      eq_op = select_equality_operator(cur_ec, left_type[0], cur_em.em_datatype);
      if (eq_op !== 0) {
        newrinfo[0] = build_implied_join_equality(root, eq_op, cur_ec.ec_collation, leftvar, cur_em.em_expr, bms_copy(left_relids), cur_ec.ec_min_security);
        // This equality holds within LEFTVAR's child JoinDomain
        if (process_equivalence(root, newrinfo, left_jdomain)) {
          matchleft = true;
        }
      }
      eq_op = select_equality_operator(cur_ec, right_type[0], cur_em.em_datatype);
      if (eq_op !== 0) {
        newrinfo[0] = build_implied_join_equality(root, eq_op, cur_ec.ec_collation, rightvar, cur_em.em_expr, bms_copy(right_relids), cur_ec.ec_min_security);
        // This equality holds within RIGHTVAR's child JoinDomain
        if (process_equivalence(root, newrinfo, right_jdomain)) {
          matchright = true;
        }
      }
    }
    // If we were able to equate both vars to constants, we're done, and
    // we can throw away the full-join clause as redundant.  Moreover, we
    // can remove the COALESCE entry from the EC, since the added
    // restrictions ensure it will always have the expected value. (We
    // don't bother trying to update ec_relids or ec_sources.)
    if (matchleft && matchright) {
      cur_ec.ec_members = list_delete_nth_cell(cur_ec.ec_members, coal_idx);
      return true;
    }
    // Otherwise, fall out of the search loop, since we know the COALESCE
    // appears in at most one EC (XXX might stop being true if we allow
    // stripping of coercions above?)
    break;
  }
  return false; // failed to make any deduction
}

/**
 * find_join_domain
 *   Find the highest JoinDomain enclosed within the given relid set.
 *
 * (We could avoid this search at the cost of complicating APIs elsewhere,
 * which doesn't seem worth it.)
 */
export function find_join_domain(root: PlannerInfo, relids: Bitmapset): JoinDomain {
  let lc: ListCell = null;
  for (let lc__state = { l: root.join_domains, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const jdomain: JoinDomain = lc.ptr_value;
    if (bms_is_subset(jdomain.jd_relids, relids)) {
      return jdomain;
    }
  }
  throw elog(21, $c, 2656, 'find_join_domain')("failed to find appropriate JoinDomain");
  return null; // keep compiler quiet
}

/**
 * exprs_known_equal
 *   Detect whether two expressions are known equal due to equivalence
 *   relationships.
 *
 * If opfamily is given, the expressions must be known equal per the semantics
 * of that opfamily (note it has to be a btree opfamily, since those are the
 * only opfamilies equivclass.c deals with).  If opfamily is InvalidOid, we'll
 * return true if they're equal according to any opfamily, which is fuzzy but
 * OK for estimation purposes.
 *
 * Note: does not bother to check for "equal(item1, item2)"; caller must
 * check that case if it's possible to pass identical items.
 */
export function exprs_known_equal(root: PlannerInfo, item1: Node, item2: Node, opfamily: Oid): boolean {
  let lc1: ListCell = null;
  for (let lc1__state = { l: root.eq_classes, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    const ec: EquivalenceClass = lc1.ptr_value;
    let item1member: boolean = false;
    let item2member: boolean = false;
    let lc2: ListCell = null;
    // Never match to a volatile EC
    if (ec.ec_has_volatile) {
      continue;
    }
    // It's okay to consider ec_broken ECs here.  Brokenness just means we
    // couldn't derive all the implied clauses we'd have liked to; it does
    // not invalidate our knowledge that the members are equal.
    // Ignore if this EC doesn't use specified opfamily
    if (opfamily !== 0 && !list_member_oid(ec.ec_opfamilies, opfamily)) {
      continue;
    }
    // Ignore children here
    for (let lc2__state = { l: ec.ec_members, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const em: EquivalenceMember = lc2.ptr_value;
      // Child members should not exist in ec_members
      if (equal(item1, em.em_expr)) {
        item1member = true;
      } else if (equal(item2, em.em_expr)) {
        item2member = true;
      }
      // Exit as soon as equality is proven
      if (item1member && item2member) {
        return true;
      }
    }
  }
  return false;
}

/**
 * match_eclasses_to_foreign_key_col
 *   See whether a foreign key column match is proven by any eclass.
 *
 * If the referenced and referencing Vars of the fkey's colno'th column are
 * known equal due to any eclass, return that eclass; otherwise return NULL.
 * (In principle there might be more than one matching eclass if multiple
 * collations are involved, but since collation doesn't matter for equality,
 * we ignore that fine point here.)  This is much like exprs_known_equal,
 * except for the format of the input.
 *
 * On success, we also set fkinfo->eclass[colno] to the matching eclass,
 * and set fkinfo->fk_eclass_member[colno] to the eclass member for the
 * referencing Var.
 */
export function match_eclasses_to_foreign_key_col(root: PlannerInfo, fkinfo: ForeignKeyOptInfo, colno: number): EquivalenceClass {
  const var1varno: Index = fkinfo.con_relid;
  const var1attno: AttrNumber = fkinfo.conkey[colno];
  const var2varno: Index = fkinfo.ref_relid;
  const var2attno: AttrNumber = fkinfo.confkey[colno];
  const eqop: Oid = fkinfo.conpfeqop[colno];
  const rel1: RelOptInfo = root.simple_rel_array[var1varno];
  const rel2: RelOptInfo = root.simple_rel_array[var2varno];
  let opfamilies: List = null; // compute only if needed
  let matching_ecs: Bitmapset = null;
  let i: number = 0;
  // Consider only eclasses mentioning both relations
  matching_ecs = bms_intersect(rel1.eclass_indexes, rel2.eclass_indexes);
  i = -1;
  while ((i = bms_next_member(matching_ecs, i)) >= 0) {
    const ec: EquivalenceClass = list_nth(root.eq_classes, i);
    let item1_em: EquivalenceMember = null;
    let item2_em: EquivalenceMember = null;
    let lc2: ListCell = null;
    // Never match to a volatile EC
    if (ec.ec_has_volatile) {
      continue;
    }
    // It's okay to consider "broken" ECs here, see exprs_known_equal.
    // Ignore children here.
    for (let lc2__state = { l: ec.ec_members, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const em: EquivalenceMember = lc2.ptr_value;
      let var_: Var = null;
      // Child members should not exist in ec_members
      // EM must be a Var, possibly with RelabelType
      var_ = em.em_expr as any as Var;
      while (var_ !== null && (var_ as any as Node).type === T_RelabelType) {
        var_ = (var_ as any as RelabelType).arg as any as Var;
      }
      if (!(var_ !== null && (var_ as any as Node).type === T_Var)) {
        continue;
      }
      // Match?
      if (var_.varno >>> 0 === var1varno && var_.varattno === var1attno) {
        item1_em = em;
      } else if (var_.varno >>> 0 === var2varno && var_.varattno === var2attno) {
        item2_em = em;
      }
      // Have we found both PK and FK column in this EC?
      if (item1_em !== null && item2_em !== null) {
        // Succeed if eqop matches EC's opfamilies.  We could test
        // this before scanning the members, but it's probably cheaper
        // to test for member matches first.
        if (opfamilies === null) {
          // compute if we didn't already
          opfamilies = get_mergejoin_opfamilies(eqop);
        }
        if (equal(opfamilies, ec.ec_opfamilies)) {
          fkinfo.eclass[colno] = ec;
          fkinfo.fk_eclass_member[colno] = item2_em;
          return ec;
        }
        // Otherwise, done with this EC, move on to the next
        break;
      }
    }
  }
  return null;
}

/**
 * find_derived_clause_for_ec_member
 *   Search for a previously-derived clause mentioning the given EM.
 *
 * The eclass should be an ec_has_const EC, of which the EM is a non-const
 * member.  This should ensure there is just one derived clause mentioning
 * the EM (and equating it to a constant).
 * Returns NULL if no such clause can be found.
 */
export function find_derived_clause_for_ec_member(root: PlannerInfo, ec: EquivalenceClass, em: EquivalenceMember): RestrictInfo {
  return ec_search_derived_clause_for_ems(root, ec, em, null, null);
}

/**
 * add_child_rel_equivalences
 *   Search for EC members that reference the root parent of child_rel, and
 *   add transformed members referencing the child_rel.
 *
 * Note that this function won't be called at all unless we have at least some
 * reason to believe that the EC members it generates will be useful.
 *
 * parent_rel and child_rel could be derived from appinfo, but since the
 * caller has already computed them, we might as well just pass them in.
 *
 * The passed-in AppendRelInfo is not used when the parent_rel is not a
 * top-level baserel, since it shows the mapping from the parent_rel but
 * we need to translate EC expressions that refer to the top-level parent.
 * Using it is faster than using adjust_appendrel_attrs_multilevel(), though,
 * so we prefer it when we can.
 */
export function add_child_rel_equivalences(root: PlannerInfo, appinfo_in: AppendRelInfo, parent_rel: RelOptInfo, child_rel: RelOptInfo): void {
  const appinfo = [appinfo_in];
  const top_parent_relids: Bitmapset = child_rel.top_parent_relids;
  const child_relids: Bitmapset = child_rel.relids;
  let i: number = 0;
  // EC merging should be complete already, so we can use the parent rel's
  // eclass_indexes to avoid searching all of root->eq_classes.
  i = -1;
  while ((i = bms_next_member(parent_rel.eclass_indexes, i)) >= 0) {
    const cur_ec: EquivalenceClass = list_nth(root.eq_classes, i);
    // If this EC contains a volatile expression, then generating child
    // EMs would be downright dangerous, so skip it.  We rely on a
    // volatile EC having only one EM.
    if (cur_ec.ec_has_volatile) {
      continue;
    }
    // Sanity check eclass_indexes only contain ECs for parent_rel
    {
      let cur_em: EquivalenceMember = null;
      let cur_em__outerloop: EquivalenceMember = intPtr(1);
      for (; cur_em__outerloop; cur_em__outerloop = null) {
        for (let cur_em__state = { l: cur_ec.ec_members, i: 0 } as ForEachState; cur_em__state.l !== null && cur_em__state.i < cur_em__state.l.length && (cur_em = ListCell.at(cur_em__state.l.elements, cur_em__state.i).ptr_value, true); cur_em__state.i++) {
          if (cur_em.em_is_const) {
            continue;
          }
          // ignore consts here
          // Child members should not exist in ec_members
          // Consider only members that reference and can be computed at
          // child's topmost parent rel.  In particular we want to exclude
          // parent-rel Vars that have nonempty varnullingrels.  Translating
          // those might fail, if the transformed expression wouldn't be a
          // simple Var; and in any case it wouldn't produce a member that
          // has any use in creating plans for the child rel.
          if (bms_is_subset(cur_em.em_relids, top_parent_relids) && cur_em.em_relids !== null) {
            // OK, generate transformed child version
            let child_expr: Expr = null;
            if (parent_rel.reloptkind === RELOPT_BASEREL) {
              // Simple single-level transformation
              child_expr = adjust_appendrel_attrs(root, cur_em.em_expr as any as Node, 1, appinfo) as any as Expr;
            } else {
              // Must do multi-level transformation
              child_expr = adjust_appendrel_attrs_multilevel(root, cur_em.em_expr as any as Node, child_rel, child_rel.top_parent) as any as Expr;
            }
            // The member's relids are all within the parent, so the child
            // version's relids are just the child's.  Note we do *not* do
            // pull_varnos(child_expr) here, as for example the
            // transformation might have substituted a constant, but we
            // don't want the child member to be marked as constant.
            add_child_eq_member(root, cur_ec, i, child_expr, bms_copy(child_relids), cur_em.em_jdomain, cur_em, cur_em.em_datatype, child_rel.relid);
          }
        }
      }
    }
  }
}

/**
 * add_child_join_rel_equivalences
 *   Like add_child_rel_equivalences(), but for joinrels
 *
 * Here we find the ECs relevant to the top parent joinrel and add transformed
 * member expressions that refer to this child joinrel.
 *
 * Note that this function won't be called at all unless we have at least some
 * reason to believe that the EC members it generates will be useful.
 */
export function add_child_join_rel_equivalences(root: PlannerInfo, nappinfos: number, appinfos: Arr<AppendRelInfo>, parent_joinrel: RelOptInfo, child_joinrel: RelOptInfo): void {
  const top_parent_relids: Bitmapset = child_joinrel.top_parent_relids;
  const child_relids: Bitmapset = child_joinrel.relids;
  let matching_ecs: Bitmapset = null;
  let oldcontext: MemoryContextData = null;
  let i: number = 0;
  // We need consider only ECs that mention the parent joinrel
  matching_ecs = get_eclass_indexes_for_relids(root, top_parent_relids);
  // If we're being called during GEQO join planning, we still have to
  // create any new EC members in the main planner context, to avoid having
  // a corrupt EC data structure after the GEQO context is reset.  This is
  // problematic since we'll leak memory across repeated GEQO cycles.  For
  // now, though, bloat is better than crash.  If it becomes a real issue
  // we'll have to do something to avoid generating duplicate EC members.
  oldcontext = MemoryContextSwitchTo(root.planner_cxt);
  i = -1;
  while ((i = bms_next_member(matching_ecs, i)) >= 0) {
    const cur_ec: EquivalenceClass = list_nth(root.eq_classes, i);
    // If this EC contains a volatile expression, then generating child
    // EMs would be downright dangerous, so skip it.  We rely on a
    // volatile EC having only one EM.
    if (cur_ec.ec_has_volatile) {
      continue;
    }
    // Sanity check on get_eclass_indexes_for_relids result
    {
      let cur_em: EquivalenceMember = null;
      let cur_em__outerloop: EquivalenceMember = intPtr(1);
      for (; cur_em__outerloop; cur_em__outerloop = null) {
        for (let cur_em__state = { l: cur_ec.ec_members, i: 0 } as ForEachState; cur_em__state.l !== null && cur_em__state.i < cur_em__state.l.length && (cur_em = ListCell.at(cur_em__state.l.elements, cur_em__state.i).ptr_value, true); cur_em__state.i++) {
          if (cur_em.em_is_const) {
            continue;
          }
          // ignore consts here
          // Child members should not exist in ec_members
          // We may ignore expressions that reference a single baserel,
          // because add_child_rel_equivalences should have handled them.
          if (bms_membership(cur_em.em_relids) !== BMS_MULTIPLE) {
            continue;
          }
          // Consider only members that can be computed at child's topmost
          // parent joinrel, as in add_child_rel_equivalences.
          if (bms_is_subset(cur_em.em_relids, top_parent_relids)) {
            // OK, generate transformed child version
            let child_expr: Expr = null;
            if (parent_joinrel.reloptkind === RELOPT_JOINREL) {
              // Simple single-level transformation
              child_expr = adjust_appendrel_attrs(root, cur_em.em_expr as any as Node, nappinfos, appinfos) as any as Expr;
            } else {
              // Must do multi-level transformation
              child_expr = adjust_appendrel_attrs_multilevel(root, cur_em.em_expr as any as Node, child_joinrel, child_joinrel.top_parent) as any as Expr;
            }
            // Add new child member to the EquivalenceClass.  Because this
            // is a RELOPT_OTHER_JOINREL which has multiple component
            // relids, there is no ideal place to store these members in
            // the class.  Ordinarily, child members are stored in the
            // ec_childmembers[] array element corresponding to their
            // relid, however, here we have multiple component relids, so
            // there's no single ec_childmembers[] array element to store
            // this member.  So that we still correctly find this member
            // in loops iterating over an EquivalenceMemberIterator, we
            // opt to store the member in the ec_childmembers array in
            // only the first component relid slot of the array.  This
            // allows the member to be found, providing callers of
            // setup_eclass_member_iterator() specify all the component
            // relids for the RELOPT_OTHER_JOINREL, which they do.  If we
            // opted to store the member in each ec_childmembers[] element
            // for all the component relids, then that would just result
            // in eclass_member_iterator_next() finding the member
            // multiple times, which is a waste of effort.
            //
            // As in add_child_rel_equivalences, the child member's relids
            // are just the child's.
            add_child_eq_member(root, cur_ec, -1, child_expr, bms_copy(child_relids), cur_em.em_jdomain, cur_em, cur_em.em_datatype, bms_next_member(child_joinrel.relids, -1) >>> 0);
          }
        }
      }
    }
  }
  MemoryContextSwitchTo(oldcontext);
}

/**
 * add_child_rel_pathkey_equivalences
 *   Make sure the ECs of the given pathkeys have members for child_rel.
 *
 * An EC created after its relations' children were processed has no child
 * members, so child_rel could not be sorted by it.  Add them here.
 */
export function add_child_rel_pathkey_equivalences(root: PlannerInfo, child_rel: RelOptInfo, pathkeys: List): void {
  const top_parent_relids: Bitmapset = child_rel.top_parent_relids;
  let oldcontext: MemoryContextData = null;
  let lc: ListCell = null;
  // As in add_child_join_rel_equivalences, new members must survive GEQO
  oldcontext = MemoryContextSwitchTo(root.planner_cxt);
  for (let lc__state = { l: pathkeys, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ec: EquivalenceClass = lc.ptr_value.pk_eclass;
    if (ec.ec_has_volatile) {
      continue;
    }
    {
      let cur_em: EquivalenceMember = null;
      let cur_em__outerloop: EquivalenceMember = intPtr(1);
      for (; cur_em__outerloop; cur_em__outerloop = null) {
        for (let cur_em__state = { l: ec.ec_members, i: 0 } as ForEachState; cur_em__state.l !== null && cur_em__state.i < cur_em__state.l.length && (cur_em = ListCell.at(cur_em__state.l.elements, cur_em__state.i).ptr_value, true); cur_em__state.i++) {
          let em: EquivalenceMember = null;
          let child_expr: Expr = null;
          let new_relids: Bitmapset = null;
          let child_relid: number = 0;
          // Consider only members computable at the topmost parent
          if (cur_em.em_is_const || !bms_is_subset(cur_em.em_relids, top_parent_relids)) {
            continue;
          }
          const it = new EquivalenceMemberIterator();
          // Skip members that already have a child version for this rel
          setup_eclass_member_iterator(it, ec, child_rel.relids);
          while ((em = eclass_member_iterator_next(it)) !== null) {
            if (em.em_parent === cur_em && bms_is_subset(em.em_relids, child_rel.relids)) {
              break;
            }
          }
          if (em !== null) {
            continue;
          }
          new_relids = adjust_child_relids_multilevel(root, cur_em.em_relids, child_rel, child_rel.top_parent);
          // Store the member under one of its child relations
          child_relid = bms_next_member(bms_difference(new_relids, top_parent_relids), -1);
          if (child_relid < 0) {
            continue;
          }
          child_expr = adjust_appendrel_attrs_multilevel(root, cur_em.em_expr as any as Node, child_rel, child_rel.top_parent) as any as Expr;
          add_child_eq_member(root, ec, -1, child_expr, new_relids, cur_em.em_jdomain, cur_em, cur_em.em_datatype, child_relid >>> 0);
        }
      }
    }
  }
  MemoryContextSwitchTo(oldcontext);
}

/**
 * add_setop_child_rel_equivalences
 *   Add equivalence members for each non-resjunk target in 'child_tlist'
 *   to the EquivalenceClass in the corresponding setop_pathkey's pk_eclass.
 *
 * 'root' is the PlannerInfo belonging to the top-level set operation.
 * 'child_rel' is the RelOptInfo of the child relation we're adding
 * EquivalenceMembers for.
 * 'child_tlist' is the target list for the setop child relation.  The target
 * list expressions are what we add as EquivalenceMembers.
 * 'setop_pathkeys' is a list of PathKeys which must contain an entry for each
 * non-resjunk target in 'child_tlist'.
 */
export function add_setop_child_rel_equivalences(root: PlannerInfo, child_rel: RelOptInfo, child_tlist: List, setop_pathkeys: List): void {
  let lc: ListCell = null;
  let lc2: ListCell = list_head(setop_pathkeys);
  for (let lc__state = { l: child_tlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    let parent_em: EquivalenceMember = null;
    let pk: PathKey = null;
    if (tle.resjunk) {
      continue;
    }
    if (lc2 === null) {
      throw elog(21, $c, 3197, 'add_setop_child_rel_equivalences')("too few pathkeys for set operation");
    }
    pk = lc2.ptr_value;
    parent_em = list_nth_cell(pk.pk_eclass.ec_members, 0).ptr_value;
    // We can safely pass the parent member as the first member in the
    // ec_members list as this is added first in generate_union_paths,
    // likewise, the JoinDomain can be that of the initial member of the
    // Pathkey's EquivalenceClass.  We pass -1 for ec_index since we
    // maintain the eclass_indexes for the child_rel after the loop.
    add_child_eq_member(root, pk.pk_eclass, -1, tle.expr, child_rel.relids, parent_em.em_jdomain, parent_em, exprType(tle.expr as any as Node), child_rel.relid);
    lc2 = lnext(setop_pathkeys, lc2);
  }
  // transformSetOperationStmt() ensures that the targetlist never contains
  // any resjunk columns, so all eclasses that exist in 'root' must have
  // received a new member in the loop above.  Add them to the child_rel's
  // eclass_indexes.
  child_rel.eclass_indexes = bms_add_range(child_rel.eclass_indexes, 0, list_length(root.eq_classes) - 1);
}

/**
 * setup_eclass_member_iterator
 *   Setup an EquivalenceMemberIterator 'it' to iterate over all parent
 *   EquivalenceMembers and child members belonging to the given 'ec'.
 *
 * This iterator returns:
 * - All parent members stored directly in ec_members for 'ec', and;
 * - Any child member added to the given ec by add_child_eq_member() where
 *   the child_relid specified in the add_child_eq_member() call is a member
 *   of the 'child_relids' parameter.
 *
 * Note:
 * The given 'child_relids' must remain allocated and not be changed for the
 * lifetime of the iterator.
 *
 * Parameters:
 * 'it' is a pointer to the iterator to set up.  Normally stack allocated.
 * 'ec' is the EquivalenceClass from which to iterate members for.
 * 'child_relids' is the relids to return child members for.
 */
export function setup_eclass_member_iterator(it: EquivalenceMemberIterator, ec: EquivalenceClass, child_relids: Bitmapset): void {
  it.ec = ec;
  // no need to set this if the class has no child members array set
  it.child_relids = ec.ec_childmembers !== null ? child_relids : null;
  it.current_relid = -1;
  it.current_list = ec.ec_members;
  it.current_cell = list_head(it.current_list);
}

/**
 * eclass_member_iterator_next
 *   Get the next EquivalenceMember from the EquivalenceMemberIterator 'it',
 *   as setup by setup_eclass_member_iterator().  NULL is returned if there
 *   are no members left, after which callers must not call
 *   eclass_member_iterator_next() again for the given iterator.
 */
export function eclass_member_iterator_next(it: EquivalenceMemberIterator): EquivalenceMember {
  while (it.current_list !== null) {
    while (it.current_cell !== null) {
      let em: EquivalenceMember = null;
      em = it.current_cell.ptr_value;
      it.current_cell = lnext(it.current_list, it.current_cell);
      return em;
    }
    // Search for the next list to return members from
    while ((it.current_relid = bms_next_member(it.child_relids, it.current_relid)) > 0) {
      // Be paranoid in case we're given relids above what we've sized
      // the ec_childmembers array to.
      if (it.current_relid >= it.ec.ec_childmembers_size) {
        return null;
      }
      it.current_list = it.ec.ec_childmembers[it.current_relid];
      // If there are members in this list, use it.
      if (it.current_list !== null) {
        // point current_cell to the head of this list
        it.current_cell = list_head(it.current_list);
        break;
      }
    }
    if (it.current_cell === null) {
      return null;
    }
  }
  return null;
}

/**
 * generate_implied_equalities_for_column
 *   Create EC-derived joinclauses usable with a specific column.
 *
 * This is used by indxpath.c to extract potentially indexable joinclauses
 * from ECs, and can be used by foreign data wrappers for similar purposes.
 * We assume that only expressions in Vars of a single table are of interest,
 * but the caller provides a callback function to identify exactly which
 * such expressions it would like to know about.
 *
 * We assume that any given table/index column could appear in only one EC.
 * (This should be true in all but the most pathological cases, and if it
 * isn't, we stop on the first match anyway.)  Therefore, what we return
 * is a redundant list of clauses equating the table/index column to each of
 * the other-relation values it is known to be equal to.  Any one of
 * these clauses can be used to create a parameterized path, and there
 * is no value in using more than one.  (But it *is* worthwhile to create
 * a separate parameterized path for each one, since that leads to different
 * join orders.)
 *
 * The caller can pass a Relids set of rels we aren't interested in joining
 * to, so as to save the work of creating useless clauses.
 */
export function generate_implied_equalities_for_column(root: PlannerInfo, rel: RelOptInfo, callback: ec_matches_callback_type, callback_arg: any, prohibited_rels: Bitmapset): List {
  let result: List = null;
  const is_child_rel: boolean = rel.reloptkind === RELOPT_OTHER_MEMBER_REL;
  let parent_relids: Bitmapset = null;
  let i: number = 0;
  // Should be OK to rely on eclass_indexes
  // Indexes are available only on base or "other" member relations.
  // If it's a child rel, we'll need to know what its parent(s) are
  if (is_child_rel) {
    parent_relids = find_childrel_parents(root, rel);
  } else {
    parent_relids = null; // not used, but keep compiler quiet
  }
  i = -1;
  while ((i = bms_next_member(rel.eclass_indexes, i)) >= 0) {
    const cur_ec: EquivalenceClass = list_nth(root.eq_classes, i);
    let cur_em: EquivalenceMember = null;
    let lc2: ListCell = null;
    // Sanity check eclass_indexes only contain ECs for rel
    // Won't generate joinclauses if const or single-member (the latter
    // test covers the volatile case too)
    if (cur_ec.ec_has_const || list_length(cur_ec.ec_members) <= 1) {
      continue;
    }
    const it = new EquivalenceMemberIterator();
    // Scan members, looking for a match to the target column.  Note that
    // child EC members are considered, but only when they belong to the
    // target relation.  (Unlike regular members, the same expression
    // could be a child member of more than one EC.  Therefore, it's
    // potentially order-dependent which EC a child relation's target
    // column gets matched to.  This is annoying but it only happens in
    // corner cases, so for now we live with just reporting the first
    // match.  See also get_eclass_for_sort_expr.)
    setup_eclass_member_iterator(it, cur_ec, rel.relids);
    while ((cur_em = eclass_member_iterator_next(it)) !== null) {
      if (bms_equal(cur_em.em_relids, rel.relids) && callback(root, rel, cur_ec, cur_em, callback_arg)) {
        break;
      }
    }
    if (cur_em === null) {
      continue;
    }
    // Found our match.  Scan the other EC members and attempt to generate
    // joinclauses.  Ignore children here.
    for (let lc2__state = { l: cur_ec.ec_members, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const other_em: EquivalenceMember = lc2.ptr_value;
      let eq_op: Oid = 0;
      let rinfo: RestrictInfo = null;
      // Child members should not exist in ec_members
      // Make sure it'll be a join to a different rel
      if (other_em === cur_em || bms_overlap(other_em.em_relids, rel.relids)) {
        continue;
      }
      // Forget it if caller doesn't want joins to this rel
      if (bms_overlap(other_em.em_relids, prohibited_rels)) {
        continue;
      }
      // Also, if this is a child rel, avoid generating a useless join
      // to its parent rel(s).
      if (is_child_rel && bms_overlap(parent_relids, other_em.em_relids)) {
        continue;
      }
      eq_op = select_equality_operator(cur_ec, cur_em.em_datatype, other_em.em_datatype);
      if (eq_op === 0) {
        continue;
      }
      // set parent_ec to mark as redundant with other joinclauses
      rinfo = create_join_clause(root, cur_ec, eq_op, cur_em, other_em, cur_ec);
      result = lappend(result, rinfo);
    }
    // If somehow we failed to create any join clauses, we might as well
    // keep scanning the ECs for another match.  But if we did make any,
    // we're done, because we don't want to return non-redundant clauses.
    if (result) {
      break;
    }
  }
  return result;
}

/**
 * have_relevant_eclass_joinclause
 *   Detect whether there is an EquivalenceClass that could produce
 *   a joinclause involving the two given relations.
 *
 * This is essentially a very cut-down version of
 * generate_join_implied_equalities().  Note it's OK to occasionally say "yes"
 * incorrectly.  Hence we don't bother with details like whether the lack of a
 * cross-type operator might prevent the clause from actually being generated.
 * False negatives are not always fatal either: they will discourage, but not
 * completely prevent, investigation of particular join pathways.
 */
export function have_relevant_eclass_joinclause(root: PlannerInfo, rel1: RelOptInfo, rel2: RelOptInfo): boolean {
  let matching_ecs: Bitmapset = null;
  let i: number = 0;
  // Examine only eclasses mentioning both rel1 and rel2.
  //
  // Note that we do not consider the possibility of an eclass generating
  // "join" clauses that mention just one of the rels plus an outer join
  // that could be formed from them.  Although such clauses must be
  // correctly enforced when we form the outer join, they don't seem like
  // sufficient reason to prioritize this join over other ones.  The join
  // ordering rules will force the join to be made when necessary.
  matching_ecs = get_common_eclass_indexes(root, rel1.relids, rel2.relids);
  i = -1;
  while ((i = bms_next_member(matching_ecs, i)) >= 0) {
    const ec: EquivalenceClass = list_nth(root.eq_classes, i);
    // Sanity check that get_common_eclass_indexes gave only ECs
    // containing both rels.
    // Won't generate joinclauses if single-member (this test covers the
    // volatile case too)
    if (list_length(ec.ec_members) <= 1) {
      continue;
    }
    // We do not need to examine the individual members of the EC, because
    // all that we care about is whether each rel overlaps the relids of
    // at least one member, and get_common_eclass_indexes() and the single
    // member check above are sufficient to prove that.  (As with
    // have_relevant_joinclause(), it is not necessary that the EC be able
    // to form a joinclause relating exactly the two given rels, only that
    // it be able to form a joinclause mentioning both, and this will
    // surely be true if both of them overlap ec_relids.)
    //
    // Note we don't test ec_broken; if we did, we'd need a separate code
    // path to look through ec_sources.  Checking the membership anyway is
    // OK as a possibly-overoptimistic heuristic.
    //
    // We don't test ec_has_const either, even though a const eclass won't
    // generate real join clauses.  This is because if we had "WHERE a.x =
    // b.y and a.x = 42", it is worth considering a join between a and b,
    // since the join result is likely to be small even though it'll end
    // up being an unqualified nestloop.
    return true;
  }
  return false;
}

/**
 * has_relevant_eclass_joinclause
 *   Detect whether there is an EquivalenceClass that could produce
 *   a joinclause involving the given relation and anything else.
 *
 * This is the same as have_relevant_eclass_joinclause with the other rel
 * implicitly defined as "everything else in the query".
 */
export function has_relevant_eclass_joinclause(root: PlannerInfo, rel1: RelOptInfo): boolean {
  let matched_ecs: Bitmapset = null;
  let i: number = 0;
  // Examine only eclasses mentioning rel1
  matched_ecs = get_eclass_indexes_for_relids(root, rel1.relids);
  i = -1;
  while ((i = bms_next_member(matched_ecs, i)) >= 0) {
    const ec: EquivalenceClass = list_nth(root.eq_classes, i);
    // Won't generate joinclauses if single-member (this test covers the
    // volatile case too)
    if (list_length(ec.ec_members) <= 1) {
      continue;
    }
    // Per the comment in have_relevant_eclass_joinclause, it's sufficient
    // to find an EC that mentions both this rel and some other rel.
    if (!bms_is_subset(ec.ec_relids, rel1.relids)) {
      return true;
    }
  }
  return false;
}

/**
 * eclass_useful_for_merging
 *   Detect whether the EC could produce any mergejoinable join clauses
 *   against the specified relation.
 *
 * This is just a heuristic test and doesn't have to be exact; it's better
 * to say "yes" incorrectly than "no".  Hence we don't bother with details
 * like whether the lack of a cross-type operator might prevent the clause
 * from actually being generated.
 */
export function eclass_useful_for_merging(root: PlannerInfo, eclass: EquivalenceClass, rel: RelOptInfo): boolean {
  let relids: Bitmapset = null;
  let lc: ListCell = null;
  // Won't generate joinclauses if const or single-member (the latter test
  // covers the volatile case too)
  if (eclass.ec_has_const || list_length(eclass.ec_members) <= 1) {
    return false;
  }
  // Note we don't test ec_broken; if we did, we'd need a separate code path
  // to look through ec_sources.  Checking the members anyway is OK as a
  // possibly-overoptimistic heuristic.
  // If specified rel is a child, we must consider the topmost parent rel
  if (rel.reloptkind === RELOPT_OTHER_MEMBER_REL || rel.reloptkind === RELOPT_OTHER_JOINREL || rel.reloptkind === RELOPT_OTHER_UPPER_REL) {
    relids = rel.top_parent_relids;
  } else {
    relids = rel.relids;
  }
  // If rel already includes all members of eclass, no point in searching
  if (bms_is_subset(eclass.ec_relids, relids)) {
    return false;
  }
  // To join, we need a member not in the given rel.  Ignore children here.
  for (let lc__state = { l: eclass.ec_members, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cur_em: EquivalenceMember = lc.ptr_value;
    // Child members should not exist in ec_members
    if (!bms_overlap(cur_em.em_relids, relids)) {
      return true;
    }
  }
  return false;
}

/**
 * is_redundant_derived_clause
 *   Test whether rinfo is derived from same EC as any clause in clauselist;
 *   if so, it can be presumed to represent a condition that's redundant
 *   with that member of the list.
 */
export function is_redundant_derived_clause(rinfo: RestrictInfo, clauselist: List): boolean {
  const parent_ec: EquivalenceClass = rinfo.parent_ec;
  let lc: ListCell = null;
  // Fail if it's not a potentially-redundant clause from some EC
  if (parent_ec === null) {
    return false;
  }
  for (let lc__state = { l: clauselist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const otherrinfo: RestrictInfo = lc.ptr_value;
    if (otherrinfo.parent_ec === parent_ec) {
      return true;
    }
  }
  return false;
}

/**
 * is_redundant_with_indexclauses
 *   Test whether rinfo is redundant with any clause in the IndexClause
 *   list.  Here, for convenience, we test both simple identity and
 *   whether it is derived from the same EC as any member of the list.
 */
export function is_redundant_with_indexclauses(rinfo: RestrictInfo, indexclauses: List): boolean {
  const parent_ec: EquivalenceClass = rinfo.parent_ec;
  let lc: ListCell = null;
  for (let lc__state = { l: indexclauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const iclause: IndexClause = lc.ptr_value;
    const otherrinfo: RestrictInfo = iclause.rinfo;
    // If indexclause is lossy, it won't enforce the condition exactly
    if (iclause.lossy) {
      continue;
    }
    // Match if it's same clause (pointer equality should be enough)
    if (rinfo === otherrinfo) {
      return true;
    }
    // Match if derived from same EC
    if (parent_ec !== null && otherrinfo.parent_ec === parent_ec) {
      return true;
    }
    // No need to look at the derived clauses in iclause->indexquals; they
    // couldn't match if the parent clause didn't.
  }
  return false;
}

/**
 * get_eclass_indexes_for_relids
 *   Build and return a Bitmapset containing the indexes into root's
 *   eq_classes list for all eclasses that mention any of these relids
 */
export function get_eclass_indexes_for_relids(root: PlannerInfo, relids: Bitmapset): Bitmapset {
  let ec_indexes: Bitmapset = null;
  let i: number = -1;
  // Should be OK to rely on eclass_indexes
  while ((i = bms_next_member(relids, i)) > 0) {
    const rel: RelOptInfo = root.simple_rel_array[i];
    // ignore the RTE_GROUP RTE
    if (i === root.group_rtindex) {
      continue;
    }
    if (rel === null) {
      // must be an outer join
      continue;
    }
    ec_indexes = bms_add_members(ec_indexes, rel.eclass_indexes);
  }
  return ec_indexes;
}

/**
 * get_common_eclass_indexes
 *   Build and return a Bitmapset containing the indexes into root's
 *   eq_classes list for all eclasses that mention rels in both
 *   relids1 and relids2.
 */
export function get_common_eclass_indexes(root: PlannerInfo, relids1: Bitmapset, relids2: Bitmapset): Bitmapset {
  let rel1ecs: Bitmapset = null;
  let rel2ecs: Bitmapset = null;
  const relid = [0];
  rel1ecs = get_eclass_indexes_for_relids(root, relids1);
  // We can get away with just using the relation's eclass_indexes directly
  // when relids2 is a singleton set.
  if (bms_get_singleton_member(relids2, relid)) {
    rel2ecs = root.simple_rel_array[relid[0]].eclass_indexes;
  } else {
    rel2ecs = get_eclass_indexes_for_relids(root, relids2);
  }
  // Calculate and return the common EC indexes, recycling the left input.
  return bms_int_members(rel1ecs, rel2ecs);
}

/**
 * ec_build_derives_hash
 *   Construct the auxiliary hash table for derived clause lookups.
 */
export function ec_build_derives_hash(root: PlannerInfo, ec: EquivalenceClass): void {
  // Create the hash table.
  //
  // We pass list_length(ec->ec_derives_list) as the initial size.
  // Simplehash will divide this by the fillfactor (typically 0.9) and round
  // up to the next power of two, so this will usually give us at least 64
  // buckets around the threshold. That avoids immediate resizing without
  // hardcoding a specific size.
  ec.ec_derives_hash = derives_create(root.planner_cxt, list_length(ec.ec_derives_list) >>> 0, null);
  {
    let rinfo: RestrictInfo = null;
    let rinfo__outerloop: RestrictInfo = intPtr(1);
    for (; rinfo__outerloop; rinfo__outerloop = null) {
      for (let rinfo__state = { l: ec.ec_derives_list, i: 0 } as ForEachState; rinfo__state.l !== null && rinfo__state.i < rinfo__state.l.length && (rinfo = ListCell.at(rinfo__state.l.elements, rinfo__state.i).ptr_value, true); rinfo__state.i++) {
        ec_add_clause_to_derives_hash(ec, rinfo);
      }
    }
  }
}

/**
 * ec_add_derived_clause
 *   Add a clause to the set of derived clauses for the given
 *   EquivalenceClass. Always appends to ec_derives_list; also adds
 *   to ec_derives_hash if it exists.
 *
 * Also asserts expected invariants of derived clauses.
 */
export function ec_add_derived_clause(ec: EquivalenceClass, clause: RestrictInfo): void {
  // Constant, if present, is always placed on the RHS; see
  // generate_base_implied_equalities_const(). LHS is never a constant.
  // Clauses containing a constant are never considered redundant, so
  // parent_ec is not set.
  ec.ec_derives_list = lappend(ec.ec_derives_list, clause);
  if (ec.ec_derives_hash) {
    ec_add_clause_to_derives_hash(ec, clause);
  }
}

/**
 * ec_add_derived_clauses
 *   Add a list of clauses to the set of clauses derived from the given
 *   EquivalenceClass; adding to the list and hash table if needed.
 *
 * This function is similar to ec_add_derived_clause() but optimized for adding
 * multiple clauses at a time to the ec_derives_list.  The assertions from
 * ec_add_derived_clause() are not repeated here, as the input clauses are
 * assumed to have already been validated.
 */
export function ec_add_derived_clauses(ec: EquivalenceClass, clauses: List): void {
  ec.ec_derives_list = list_concat(ec.ec_derives_list, clauses);
  if (ec.ec_derives_hash) {
    {
      let rinfo: RestrictInfo = null;
      let rinfo__outerloop: RestrictInfo = intPtr(1);
      for (; rinfo__outerloop; rinfo__outerloop = null) {
        for (let rinfo__state = { l: clauses, i: 0 } as ForEachState; rinfo__state.l !== null && rinfo__state.i < rinfo__state.l.length && (rinfo = ListCell.at(rinfo__state.l.elements, rinfo__state.i).ptr_value, true); rinfo__state.i++) {
          ec_add_clause_to_derives_hash(ec, rinfo);
        }
      }
    }
  }
}

/**
 * fill_ec_derives_key
 *   Compute a canonical key for ec_derives_hash lookup or insertion.
 *
 * Derived clauses are looked up using a pair of EquivalenceMembers and a
 * parent EquivalenceClass. To avoid storing or searching for both EM orderings,
 * we canonicalize the key:
 *
 * - For clauses involving two non-constant EMs, em1 is set to the EM with lower
 *   memory address and em2 is set to the other one.
 * - For clauses involving a constant EM, the caller must pass the non-constant
 *   EM as leftem and NULL as rightem; we then set em1 = NULL and em2 = leftem.
 */
export function fill_ec_derives_key(key: ECDerivesKey, leftem: EquivalenceMember, rightem: EquivalenceMember, parent_ec: EquivalenceClass): void {
  // Always required for lookup or insertion
  if (rightem === null) {
    key.em1 = null;
    key.em2 = leftem;
  } else if (ptrOrder(leftem, rightem) < 0) {
    key.em1 = leftem;
    key.em2 = rightem;
  } else {
    key.em1 = rightem;
    key.em2 = leftem;
  }
  key.parent_ec = parent_ec;
}

/**
 * ec_add_clause_to_derives_hash
 *   Add a derived clause to ec_derives_hash in the given EquivalenceClass.
 *
 * Each clause is associated with a canonicalized key. For constant-containing
 * clauses, only the non-constant EM is used for lookup; see comments in
 * fill_ec_derives_key().
 */
export function ec_add_clause_to_derives_hash(ec: EquivalenceClass, rinfo: RestrictInfo): void {
  let entry: ECDerivesEntry = null;
  const found = [false];
  // Constants are always placed on the RHS; see
  // generate_base_implied_equalities_const().
  // Clauses containing a constant are never considered redundant, so
  // parent_ec is not set.
  const key = new ECDerivesKey();
  // See fill_ec_derives_key() for details: we use a canonicalized key to
  // avoid storing both EM orderings. For constant EMs, only the
  // non-constant EM is included in the key.
  fill_ec_derives_key(key, rinfo.left_em, rinfo.right_em.em_is_const ? null : rinfo.right_em, rinfo.parent_ec);
  entry = derives_insert(ec.ec_derives_hash, key.$clone(), found);
  entry.rinfo = rinfo;
}

/**
 * ec_clear_derived_clauses
 *      Reset ec_derives_list and ec_derives_hash.
 *
 * We destroy the hash table explicitly, since it may consume significant
 * space. The list holds the same set of entries and can become equally large
 * when thousands of partitions are involved, so we free it as well -- even
 * though we do not typically free lists.
 */
export function ec_clear_derived_clauses(ec: EquivalenceClass): void {
  list_free(ec.ec_derives_list);
  ec.ec_derives_list = null;
  if (ec.ec_derives_hash) {
    derives_destroy(ec.ec_derives_hash);
    ec.ec_derives_hash = null;
  }
}

/**
 * ec_search_clause_for_ems
 *   Search for an existing RestrictInfo that equates the given pair
 *   of EquivalenceMembers, either from ec_sources or ec_derives.
 *
 * Returns a clause with matching operands in either given order or commuted
 * order. We used to require matching operator OIDs, but dropped that since any
 * semantically different operator here would indicate a broken operator family.
 *
 * Returns NULL if no matching clause is found.
 */
export function ec_search_clause_for_ems(root: PlannerInfo, ec: EquivalenceClass, leftem: EquivalenceMember, rightem: EquivalenceMember, parent_ec: EquivalenceClass): RestrictInfo {
  // Check original source clauses
  {
    let rinfo: RestrictInfo = null;
    let rinfo__outerloop: RestrictInfo = intPtr(1);
    for (; rinfo__outerloop; rinfo__outerloop = null) {
      for (let rinfo__state = { l: ec.ec_sources, i: 0 } as ForEachState; rinfo__state.l !== null && rinfo__state.i < rinfo__state.l.length && (rinfo = ListCell.at(rinfo__state.l.elements, rinfo__state.i).ptr_value, true); rinfo__state.i++) {
        if (rinfo.left_em === leftem && rinfo.right_em === rightem && rinfo.parent_ec === parent_ec) {
          return rinfo;
        }
        if (rinfo.left_em === rightem && rinfo.right_em === leftem && rinfo.parent_ec === parent_ec) {
          return rinfo;
        }
      }
    }
  }
  // Not found in ec_sources; search derived clauses
  return ec_search_derived_clause_for_ems(root, ec, leftem, rightem, parent_ec);
}

/**
 * ec_search_derived_clause_for_ems
 *   Search for an existing derived clause between two EquivalenceMembers.
 *
 * If the number of derived clauses exceeds a threshold, switch to hash table
 * lookup; otherwise, scan ec_derives_list linearly.
 *
 * Clauses involving constants are looked up by passing the non-constant EM
 * as leftem and setting rightem to NULL. In that case, we expect to find a
 * clause with a constant on the RHS.
 *
 * While searching the list, we compare each given EM with both sides of each
 * clause. But for hash table lookups, we construct a canonicalized key and
 * perform a single lookup.
 */
export function ec_search_derived_clause_for_ems(root: PlannerInfo, ec: EquivalenceClass, leftem: EquivalenceMember, rightem: EquivalenceMember, parent_ec: EquivalenceClass): RestrictInfo {
  // Switch to using hash lookup when list grows "too long".
  if (ec.ec_derives_hash === null && list_length(ec.ec_derives_list) >= EC_DERIVES_HASH_THRESHOLD) {
    ec_build_derives_hash(root, ec);
  }
  // Perform hash table lookup if available
  if (ec.ec_derives_hash) {
    let rinfo: RestrictInfo = null;
    let entry: ECDerivesEntry = null;
    const key = new ECDerivesKey();
    fill_ec_derives_key(key, leftem, rightem, parent_ec);
    entry = derives_lookup(ec.ec_derives_hash, key.$clone());
    if (entry) {
      rinfo = entry.rinfo;
      return rinfo;
    }
  } else {
    // Fallback to linear search over ec_derives_list
    {
      let rinfo: RestrictInfo = null;
      let rinfo__outerloop: RestrictInfo = intPtr(1);
      for (; rinfo__outerloop; rinfo__outerloop = null) {
        for (let rinfo__state = { l: ec.ec_derives_list, i: 0 } as ForEachState; rinfo__state.l !== null && rinfo__state.i < rinfo__state.l.length && (rinfo = ListCell.at(rinfo__state.l.elements, rinfo__state.i).ptr_value, true); rinfo__state.i++) {
          // Handle special case: lookup by non-const EM alone
          if (rightem === null && rinfo.left_em === leftem) {
            return rinfo;
          }
          if (rinfo.left_em === leftem && rinfo.right_em === rightem && rinfo.parent_ec === parent_ec) {
            return rinfo;
          }
          if (rinfo.left_em === rightem && rinfo.right_em === leftem && rinfo.parent_ec === parent_ec) {
            return rinfo;
          }
        }
      }
    }
  }
  return null;
}
