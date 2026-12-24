// predtest.c
//   Routines to attempt to prove logical implications between predicate
//   expressions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/predtest.c
import { ExecInitExpr } from '../../executor/execExpr.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../../executor/execUtils.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { list_copy, list_free, list_free_deep } from '../../nodes/list.ts';
import { make_opclause } from '../../nodes/makefuncs.ts';
import { fix_opfuncids } from '../../nodes/nodeFuncs.ts';
import { deconstruct_array } from '../../utils/adt/arrayfuncs.ts';
import { ArrayGetNItems } from '../../utils/adt/arrayutils.ts';
import { CacheRegisterSyscacheCallback } from '../../utils/cache/inval.ts';
import { func_strict, get_commutator, get_negator, get_op_index_interpretation, get_opfamily_member_for_cmptype, get_typlenbyvalalign, op_strict, op_volatile } from '../../utils/cache/lsyscache.ts';
import { pg_detoast_datum } from '../../utils/fmgr/fmgr.ts';
import { COMPARE_EQ } from '../../../include/access/cmptype.ts';
import { BooleanEqualOperator } from '../../../include/catalog/pg_operator_d.ts';
import { PROVOLATILE_IMMUTABLE } from '../../../include/catalog/pg_proc_d.ts';
import { BOOLOID } from '../../../include/catalog/pg_type_d.ts';
import { AMOPOPID } from '../../../include/catalog/syscache_ids.ts';
import { ExecEvalExprSwitchContext } from '../../../include/executor/executor.inline.ts';
import { get_notclausearg, is_andclause, is_funcclause, is_notclause, is_opclause, is_orclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { T_ArrayCoerceExpr, T_ArrayExpr, T_BoolExpr, T_BooleanTest, T_CoerceToDomain, T_CoerceViaIO, T_Const, T_ConvertRowtypeExpr, T_List, T_NullTest, T_OpExpr, T_RelabelType, T_RestrictInfo, T_ScalarArrayOpExpr } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_head, list_length, list_nth_cell, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { Const, IS_FALSE, IS_NOT_NULL, IS_NOT_TRUE, IS_NULL, IS_UNKNOWN, NOT_EXPR, OpExpr } from '../../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Struct, arrAt, bare, byteBox, elemAt, fieldBox, sizeof, typed } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetPointer } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { CompareType } from '../../../include/access/cmptype.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { EState, ExprState } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { RestrictInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { ArrayCoerceExpr, ArrayExpr, BoolExpr, BooleanTest, CoerceToDomain, CoerceViaIO, ConvertRowtypeExpr, Expr, FuncExpr, NullTest, RelabelType, ScalarArrayOpExpr } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { OpIndexInterpretation } from '../../../include/utils/lsyscache.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const MAX_SAOP_ARRAY_SIZE = 100;
export const none = 0;
export const RCGE = 4;
export const RCGT = 5;
export const RCEQ = 3;
export const RCLE = 2;
export const RCLT = 1;
export const RCNE = 6;

/**
 * To avoid redundant coding in predicate_implied_by_recurse and
 * predicate_refuted_by_recurse, we need to abstract out the notion of
 * iterating over the components of an expression that is logically an AND
 * or OR structure.  There are multiple sorts of expression nodes that can
 * be treated as ANDs or ORs, and we don't want to code each one separately.
 * Hence, these types and support routines.
 */

export const CLASS_ATOM: number = 0;
export const CLASS_AND: number = 1;
export const CLASS_OR: number = 2;

export type PredClass = number;

export class PredIterInfoData extends Struct {
  state: any = null;
  state_list: List = null;
  startup_fn: (a0: Node, a1: PredIterInfoData) => void = null;
  next_fn: (a0: PredIterInfoData) => Node = null;
  cleanup_fn: (a0: PredIterInfoData) => void = null;
  $copy(s: any): void { this.state = s.state; this.state_list = s.state_list; this.startup_fn = s.startup_fn; this.next_fn = s.next_fn; this.cleanup_fn = s.cleanup_fn; }
  $clear(): void { this.state = null; this.state_list = null; this.startup_fn = null; this.next_fn = null; this.cleanup_fn = null; }
  static at(p: PredIterInfoData, i: number): PredIterInfoData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["state", 0, "ptr", 0], ["state_list", 8, "ptr", 0], ["startup_fn", 16, "ptr", 0], ["next_fn", 24, "ptr", 0], ["cleanup_fn", 32, "ptr", 0]];
}

/**
 * PredIterInfo routines for iterating over a ScalarArrayOpExpr with a
 * constant array operand.
 */
export class ArrayConstIterState extends bare(OpExpr) {
  const_expr: Const = new Const();
  next_elem: number = 0;
  num_elems$v: number = 0;
  num_elems$p: Arr<number> = null;
  get num_elems(): number { const p = this.num_elems$p; return p === null ? this.num_elems$v : p[0]; }
  set num_elems(v: number) { const p = this.num_elems$p; if (p === null) this.num_elems$v = v; else p[0] = v; }
  get num_elems$(): Arr<number> { return (this.num_elems$p ??= fieldBox(this.num_elems$v, "i32")); }
  elem_values$v: Arr<Datum> = null;
  elem_values$p: Arr<Arr<Datum>> = null;
  get elem_values(): Arr<Datum> { const p = this.elem_values$p; return p === null ? this.elem_values$v : p[0]; }
  set elem_values(v: Arr<Datum>) { const p = this.elem_values$p; if (p === null) this.elem_values$v = v; else p[0] = v; }
  get elem_values$(): Arr<Arr<Datum>> { return (this.elem_values$p ??= fieldBox(this.elem_values$v, "ptr")); }
  elem_nulls$v: Arr<boolean> = null;
  elem_nulls$p: Arr<Arr<boolean>> = null;
  get elem_nulls(): Arr<boolean> { const p = this.elem_nulls$p; return p === null ? this.elem_nulls$v : p[0]; }
  set elem_nulls(v: Arr<boolean>) { const p = this.elem_nulls$p; if (p === null) this.elem_nulls$v = v; else p[0] = v; }
  get elem_nulls$(): Arr<Arr<boolean>> { return (this.elem_nulls$p ??= fieldBox(this.elem_nulls$v, "ptr")); }
  constructor() { super(); this.type = 0; this.opno$v = 0; this.opno$p = null; this.opfuncid = 0; this.opresulttype = 0; this.opretset = false; this.opcollid = 0; this.inputcollid = 0; this.args = null; this.location = 0; }
  $copy(s: any): void { super.$copy(s); this.const_expr.$set(s.const_expr); this.next_elem = s.next_elem; this.num_elems = s.num_elems; this.elem_values = s.elem_values; this.elem_nulls = s.elem_nulls; }
  $clear(): void { super.$clear(); this.const_expr.$zero(); this.next_elem = 0; this.num_elems = 0; this.elem_values = null; this.elem_nulls = null; }
  static at(p: ArrayConstIterState, i: number): ArrayConstIterState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["const_expr", 48, "obj", 0, () => Const], ["next_elem", 88, "i32", 0], ["num_elems", 92, "i32", 0], ["elem_values", 96, "ptr", 0], ["elem_nulls", 104, "ptr", 0]];
}

/**
 * PredIterInfo routines for iterating over a ScalarArrayOpExpr with a
 * one-dimensional ArrayExpr array operand.
 */
export class ArrayExprIterState extends bare(OpExpr) {
  next: ListCell = null;
  constructor() { super(); this.type = 0; this.opno$v = 0; this.opno$p = null; this.opfuncid = 0; this.opresulttype = 0; this.opretset = false; this.opcollid = 0; this.inputcollid = 0; this.args = null; this.location = 0; }
  $copy(s: any): void { super.$copy(s); this.next = s.next; }
  $clear(): void { super.$clear(); this.next = null; }
  static at(p: ArrayExprIterState, i: number): ArrayExprIterState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["next", 48, "ptr", 0]];
}

/**
 * We use a lookaside table to cache the result of btree proof operator
 * lookups, since the actual lookup is pretty expensive and doesn't change
 * for any given pair of operators (at least as long as pg_amop doesn't
 * change).  A single hash entry stores both implication and refutation
 * results for a given pair of operators; but note we may have determined
 * only one of those sets of results as yet.
 */
export class OprProofCacheKey extends Struct {
  /** predicate operator */
  pred_op: Oid = 0;
  /** clause operator */
  clause_op: Oid = 0;
  $copy(s: any): void { this.pred_op = s.pred_op; this.clause_op = s.clause_op; }
  $clear(): void { this.pred_op = 0; this.clause_op = 0; }
  static at(p: OprProofCacheKey, i: number): OprProofCacheKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["pred_op", 0, "u32", 0], ["clause_op", 4, "u32", 0]];
}

export class OprProofCacheEntry extends bare(OprProofCacheKey) {
  /** do we know the implication result? */
  have_implic: boolean = false;
  /** do we know the refutation result? */
  have_refute: boolean = false;
  /** X clause_op Y implies X pred_op Y? */
  same_subexprs_implies: boolean = false;
  /** X clause_op Y refutes X pred_op Y? */
  same_subexprs_refutes: boolean = false;
  /** OID of the test operator, or 0 if none */
  implic_test_op: Oid = 0;
  /** OID of the test operator, or 0 if none */
  refute_test_op: Oid = 0;
  constructor() { super(); this.pred_op = 0; this.clause_op = 0; }
  $copy(s: any): void { super.$copy(s); this.have_implic = s.have_implic; this.have_refute = s.have_refute; this.same_subexprs_implies = s.same_subexprs_implies; this.same_subexprs_refutes = s.same_subexprs_refutes; this.implic_test_op = s.implic_test_op; this.refute_test_op = s.refute_test_op; }
  $clear(): void { super.$clear(); this.have_implic = false; this.have_refute = false; this.same_subexprs_implies = false; this.same_subexprs_refutes = false; this.implic_test_op = 0; this.refute_test_op = 0; }
  static at(p: OprProofCacheEntry, i: number): OprProofCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["have_implic", 8, "bool", 0], ["have_refute", 9, "bool", 0], ["same_subexprs_implies", 10, "bool", 0], ["same_subexprs_refutes", 11, "bool", 0], ["implic_test_op", 12, "u32", 0], ["refute_test_op", 16, "u32", 0]];
}

/** For error reports. */
const $c = 'predtest.c';

// Proof attempts involving large arrays in ScalarArrayOpExpr nodes are
// likely to require O(N^2) time, and more often than not fail anyway.
// So we set an arbitrary limit on the number of array elements that
// we will allow to be treated as an AND or OR clause.
// XXX is it worth exposing this as a GUC knob?

// To avoid redundant coding in predicate_implied_by_recurse and
// predicate_refuted_by_recurse, we need to abstract out the notion of
// iterating over the components of an expression that is logically an AND
// or OR structure.  There are multiple sorts of expression nodes that can
// be treated as ANDs or ORs, and we don't want to code each one separately.
// Hence, these types and support routines.

// expression that's not AND or OR

// expression with AND semantics

// expression with OR semantics

// node-type-specific iteration state

// initialize to do the iteration

// next-component iteration function

// release resources when done with iteration

/**
 * predicate_implied_by
 *   Recursively checks whether the clauses in clause_list imply that the
 *   given predicate is true.
 *
 * We support two definitions of implication:
 *
 * "Strong" implication: A implies B means that truth of A implies truth of B.
 * We use this to prove that a row satisfying one WHERE clause or index
 * predicate must satisfy another one.
 *
 * "Weak" implication: A implies B means that non-falsity of A implies
 * non-falsity of B ("non-false" means "either true or NULL").  We use this to
 * prove that a row satisfying one CHECK constraint must satisfy another one.
 *
 * Strong implication can also be used to prove that a WHERE clause implies a
 * CHECK constraint, although it will fail to prove a few cases where we could
 * safely conclude that the implication holds.  There's no support for proving
 * the converse case, since only a few kinds of CHECK constraint would allow
 * deducing anything.
 *
 * The top-level List structure of each list corresponds to an AND list.
 * We assume that eval_const_expressions() has been applied and so there
 * are no un-flattened ANDs or ORs (e.g., no AND immediately within an AND,
 * including AND just below the top-level List structure).
 * If this is not true we might fail to prove an implication that is
 * valid, but no worse consequences will ensue.
 *
 * We assume the predicate has already been checked to contain only
 * immutable functions and operators.  (In many current uses this is known
 * true because the predicate is part of an index predicate that has passed
 * CheckPredicate(); otherwise, the caller must check it.)  We dare not make
 * deductions based on non-immutable functions, because they might change
 * answers between the time we make the plan and the time we execute the plan.
 * Immutability of functions in the clause_list is checked here, if necessary.
 */
export function predicate_implied_by(predicate_list: List, clause_list: List, weak: boolean): boolean {
  let p: Node = null;
  let c: Node = null;
  if (predicate_list === null) {
    return true; // no predicate: implication is vacuous
  }
  if (clause_list === null) {
    return false; // no restriction: implication must fail
  }
  // If either input is a single-element list, replace it with its lone
  // member; this avoids one useless level of AND-recursion.  We only need
  // to worry about this at top level, since eval_const_expressions should
  // have gotten rid of any trivial ANDs or ORs below that.
  if (list_length(predicate_list) === 1) {
    p = list_nth_cell(predicate_list, 0).ptr_value;
  } else {
    p = predicate_list as any as Node;
  }
  if (list_length(clause_list) === 1) {
    c = list_nth_cell(clause_list, 0).ptr_value;
  } else {
    c = clause_list as any as Node;
  }
  // And away we go ...
  return predicate_implied_by_recurse(c, p, weak);
}

/**
 * predicate_refuted_by
 *   Recursively checks whether the clauses in clause_list refute the given
 *   predicate (that is, prove it false).
 *
 * This is NOT the same as !(predicate_implied_by), though it is similar
 * in the technique and structure of the code.
 *
 * We support two definitions of refutation:
 *
 * "Strong" refutation: A refutes B means truth of A implies falsity of B.
 * We use this to disprove a CHECK constraint given a WHERE clause, i.e.,
 * prove that any row satisfying the WHERE clause would violate the CHECK
 * constraint.  (Observe we must prove B yields false, not just not-true.)
 *
 * "Weak" refutation: A refutes B means truth of A implies non-truth of B
 * (i.e., B must yield false or NULL).  We use this to detect mutually
 * contradictory WHERE clauses.
 *
 * Weak refutation can be proven in some cases where strong refutation doesn't
 * hold, so it's useful to use it when possible.  We don't currently have
 * support for disproving one CHECK constraint based on another one, nor for
 * disproving WHERE based on CHECK.  (As with implication, the last case
 * doesn't seem very practical.  CHECK-vs-CHECK might be useful, but isn't
 * currently needed anywhere.)
 *
 * The top-level List structure of each list corresponds to an AND list.
 * We assume that eval_const_expressions() has been applied and so there
 * are no un-flattened ANDs or ORs (e.g., no AND immediately within an AND,
 * including AND just below the top-level List structure).
 * If this is not true we might fail to prove an implication that is
 * valid, but no worse consequences will ensue.
 *
 * We assume the predicate has already been checked to contain only
 * immutable functions and operators.  We dare not make deductions based on
 * non-immutable functions, because they might change answers between the
 * time we make the plan and the time we execute the plan.
 * Immutability of functions in the clause_list is checked here, if necessary.
 */
export function predicate_refuted_by(predicate_list: List, clause_list: List, weak: boolean): boolean {
  let p: Node = null;
  let c: Node = null;
  if (predicate_list === null) {
    return false; // no predicate: no refutation is possible
  }
  if (clause_list === null) {
    return false; // no restriction: refutation must fail
  }
  // If either input is a single-element list, replace it with its lone
  // member; this avoids one useless level of AND-recursion.  We only need
  // to worry about this at top level, since eval_const_expressions should
  // have gotten rid of any trivial ANDs or ORs below that.
  if (list_length(predicate_list) === 1) {
    p = list_nth_cell(predicate_list, 0).ptr_value;
  } else {
    p = predicate_list as any as Node;
  }
  if (list_length(clause_list) === 1) {
    c = list_nth_cell(clause_list, 0).ptr_value;
  } else {
    c = clause_list as any as Node;
  }
  // And away we go ...
  return predicate_refuted_by_recurse(c, p, weak);
}

/**
 * predicate_implied_by_recurse
 *   Does the predicate implication test for non-NULL restriction and
 *   predicate clauses.
 *
 * The logic followed here is ("=>" means "implies"):
 * atom A => atom B iff:      predicate_implied_by_simple_clause says so
 * atom A => AND-expr B iff:    A => each of B's components
 * atom A => OR-expr B iff:    A => any of B's components
 * AND-expr A => atom B iff:    any of A's components => B
 * AND-expr A => AND-expr B iff:  A => each of B's components
 * AND-expr A => OR-expr B iff:  A => any of B's components,
 *                 *or* any of A's components => B
 * OR-expr A => atom B iff:    each of A's components => B
 * OR-expr A => AND-expr B iff:  A => each of B's components
 * OR-expr A => OR-expr B iff:    each of A's components => any of B's
 *
 * An "atom" is anything other than an AND or OR node.  Notice that we don't
 * have any special logic to handle NOT nodes; these should have been pushed
 * down or eliminated where feasible during eval_const_expressions().
 *
 * All of these rules apply equally to strong or weak implication.
 *
 * We can't recursively expand either side first, but have to interleave
 * the expansions per the above rules, to be sure we handle all of these
 * examples:
 *   (x OR y) => (x OR y OR z)
 *   (x AND y AND z) => (x AND y)
 *   (x AND y) => ((x AND y) OR z)
 *   ((x OR y) AND z) => (x OR y)
 * This is still not an exhaustive test, but it handles most normal cases
 * under the assumption that both inputs have been AND/OR flattened.
 *
 * We have to be prepared to handle RestrictInfo nodes in the restrictinfo
 * tree, though not in the predicate tree.
 */
export function predicate_implied_by_recurse(clause: Node, predicate: Node, weak: boolean): boolean {
  let pclass: number = 0;
  let result: boolean = false;
  // skip through RestrictInfo
  if (clause.type === T_RestrictInfo) {
    clause = (clause as any as RestrictInfo).clause as any as Node;
  }
  const pred_info = new PredIterInfoData();
  pclass = predicate_classify(predicate, pred_info);
  const clause_info = new PredIterInfoData();
  switch (predicate_classify(clause, clause_info)) {
    case CLASS_AND:
      switch (pclass) {
        case CLASS_AND:
          // AND-clause => AND-clause if A implies each of B's items
          result = true;
          {
            let pitem: Node = null;
            pred_info.startup_fn(predicate, pred_info);
            while ((pitem = pred_info.next_fn(pred_info)) !== null) {
              if (!predicate_implied_by_recurse(clause, pitem, weak)) {
                result = false;
                break;
              }
            }
            pred_info.cleanup_fn(pred_info);
          }
          return result;
        case CLASS_OR:
          // AND-clause => OR-clause if A implies any of B's items
          //
          // Needed to handle (x AND y) => ((x AND y) OR z)
          result = false;
          {
            let pitem: Node = null;
            pred_info.startup_fn(predicate, pred_info);
            while ((pitem = pred_info.next_fn(pred_info)) !== null) {
              if (predicate_implied_by_recurse(clause, pitem, weak)) {
                result = true;
                break;
              }
            }
            pred_info.cleanup_fn(pred_info);
          }
          if (result) {
            return result;
          }
          // Also check if any of A's items implies B
          //
          // Needed to handle ((x OR y) AND z) => (x OR y)
          {
            let citem: Node = null;
            clause_info.startup_fn(clause, clause_info);
            while ((citem = clause_info.next_fn(clause_info)) !== null) {
              if (predicate_implied_by_recurse(citem, predicate, weak)) {
                result = true;
                break;
              }
            }
            clause_info.cleanup_fn(clause_info);
          }
          return result;
        case CLASS_ATOM:
          // AND-clause => atom if any of A's items implies B
          result = false;
          {
            let citem: Node = null;
            clause_info.startup_fn(clause, clause_info);
            while ((citem = clause_info.next_fn(clause_info)) !== null) {
              if (predicate_implied_by_recurse(citem, predicate, weak)) {
                result = true;
                break;
              }
            }
            clause_info.cleanup_fn(clause_info);
          }
          return result;
      }
      break;
    case CLASS_OR:
      switch (pclass) {
        case CLASS_OR:
          // OR-clause => OR-clause if each of A's items implies any
          // of B's items.  Messy but can't do it any more simply.
          result = true;
          {
            let citem: Node = null;
            clause_info.startup_fn(clause, clause_info);
            while ((citem = clause_info.next_fn(clause_info)) !== null) {
              let presult: boolean = false;
              {
                let pitem: Node = null;
                pred_info.startup_fn(predicate, pred_info);
                while ((pitem = pred_info.next_fn(pred_info)) !== null) {
                  if (predicate_implied_by_recurse(citem, pitem, weak)) {
                    presult = true;
                    break;
                  }
                }
                pred_info.cleanup_fn(pred_info);
              }
              if (!presult) {
                result = false; // doesn't imply any of B's
                break;
              }
            }
            clause_info.cleanup_fn(clause_info);
          }
          return result;
        case CLASS_AND:
        case CLASS_ATOM:
          // OR-clause => AND-clause if each of A's items implies B
          //
          // OR-clause => atom if each of A's items implies B
          result = true;
          {
            let citem: Node = null;
            clause_info.startup_fn(clause, clause_info);
            while ((citem = clause_info.next_fn(clause_info)) !== null) {
              if (!predicate_implied_by_recurse(citem, predicate, weak)) {
                result = false;
                break;
              }
            }
            clause_info.cleanup_fn(clause_info);
          }
          return result;
      }
      break;
    case CLASS_ATOM:
      switch (pclass) {
        case CLASS_AND:
          // atom => AND-clause if A implies each of B's items
          result = true;
          {
            let pitem: Node = null;
            pred_info.startup_fn(predicate, pred_info);
            while ((pitem = pred_info.next_fn(pred_info)) !== null) {
              if (!predicate_implied_by_recurse(clause, pitem, weak)) {
                result = false;
                break;
              }
            }
            pred_info.cleanup_fn(pred_info);
          }
          return result;
        case CLASS_OR:
          // atom => OR-clause if A implies any of B's items
          result = false;
          {
            let pitem: Node = null;
            pred_info.startup_fn(predicate, pred_info);
            while ((pitem = pred_info.next_fn(pred_info)) !== null) {
              if (predicate_implied_by_recurse(clause, pitem, weak)) {
                result = true;
                break;
              }
            }
            pred_info.cleanup_fn(pred_info);
          }
          return result;
        case CLASS_ATOM:
          // atom => atom is the base case
          return predicate_implied_by_simple_clause(predicate as any as Expr, clause, weak);
      }
      break;
  }
  // can't get here
  throw elog(21, $c, 497, 'predicate_implied_by_recurse')("predicate_classify returned a bogus value");
  return false;
}

/**
 * predicate_refuted_by_recurse
 *   Does the predicate refutation test for non-NULL restriction and
 *   predicate clauses.
 *
 * The logic followed here is ("R=>" means "refutes"):
 * atom A R=> atom B iff:      predicate_refuted_by_simple_clause says so
 * atom A R=> AND-expr B iff:    A R=> any of B's components
 * atom A R=> OR-expr B iff:    A R=> each of B's components
 * AND-expr A R=> atom B iff:    any of A's components R=> B
 * AND-expr A R=> AND-expr B iff:  A R=> any of B's components,
 *                 *or* any of A's components R=> B
 * AND-expr A R=> OR-expr B iff:  A R=> each of B's components
 * OR-expr A R=> atom B iff:    each of A's components R=> B
 * OR-expr A R=> AND-expr B iff:  each of A's components R=> any of B's
 * OR-expr A R=> OR-expr B iff:  A R=> each of B's components
 *
 * All of the above rules apply equally to strong or weak refutation.
 *
 * In addition, if the predicate is a NOT-clause then we can use
 * A R=> NOT B if:          A => B
 * This works for several different SQL constructs that assert the non-truth
 * of their argument, ie NOT, IS FALSE, IS NOT TRUE, IS UNKNOWN, although some
 * of them require that we prove strong implication.  Likewise, we can use
 * NOT A R=> B if:          B => A
 * but here we must be careful about strong vs. weak refutation and make
 * the appropriate type of implication proof (weak or strong respectively).
 *
 * Other comments are as for predicate_implied_by_recurse().
 */
export function predicate_refuted_by_recurse(clause: Node, predicate: Node, weak: boolean): boolean {
  let pclass: number = 0;
  let not_arg: Node = null;
  let result: boolean = false;
  // skip through RestrictInfo
  if (clause.type === T_RestrictInfo) {
    clause = (clause as any as RestrictInfo).clause as any as Node;
  }
  const pred_info = new PredIterInfoData();
  pclass = predicate_classify(predicate, pred_info);
  const clause_info = new PredIterInfoData();
  switch (predicate_classify(clause, clause_info)) {
    case CLASS_AND:
      switch (pclass) {
        case CLASS_AND:
          // AND-clause R=> AND-clause if A refutes any of B's items
          //
          // Needed to handle (x AND y) R=> ((!x OR !y) AND z)
          result = false;
          {
            let pitem: Node = null;
            pred_info.startup_fn(predicate, pred_info);
            while ((pitem = pred_info.next_fn(pred_info)) !== null) {
              if (predicate_refuted_by_recurse(clause, pitem, weak)) {
                result = true;
                break;
              }
            }
            pred_info.cleanup_fn(pred_info);
          }
          if (result) {
            return result;
          }
          // Also check if any of A's items refutes B
          //
          // Needed to handle ((x OR y) AND z) R=> (!x AND !y)
          {
            let citem: Node = null;
            clause_info.startup_fn(clause, clause_info);
            while ((citem = clause_info.next_fn(clause_info)) !== null) {
              if (predicate_refuted_by_recurse(citem, predicate, weak)) {
                result = true;
                break;
              }
            }
            clause_info.cleanup_fn(clause_info);
          }
          return result;
        case CLASS_OR:
          // AND-clause R=> OR-clause if A refutes each of B's items
          result = true;
          {
            let pitem: Node = null;
            pred_info.startup_fn(predicate, pred_info);
            while ((pitem = pred_info.next_fn(pred_info)) !== null) {
              if (!predicate_refuted_by_recurse(clause, pitem, weak)) {
                result = false;
                break;
              }
            }
            pred_info.cleanup_fn(pred_info);
          }
          return result;
        case CLASS_ATOM:
          // If B is a NOT-type clause, A R=> B if A => B's arg
          //
          // Since, for either type of refutation, we are starting
          // with the premise that A is true, we can use a strong
          // implication test in all cases.  That proves B's arg is
          // true, which is more than we need for weak refutation if
          // B is a simple NOT, but it allows not worrying about
          // exactly which kind of negation clause we have.
          not_arg = extract_not_arg(predicate);
          if (not_arg !== null && predicate_implied_by_recurse(clause, not_arg, false)) {
            return true;
          }
          // AND-clause R=> atom if any of A's items refutes B
          result = false;
          {
            let citem: Node = null;
            clause_info.startup_fn(clause, clause_info);
            while ((citem = clause_info.next_fn(clause_info)) !== null) {
              if (predicate_refuted_by_recurse(citem, predicate, weak)) {
                result = true;
                break;
              }
            }
            clause_info.cleanup_fn(clause_info);
          }
          return result;
      }
      break;
    case CLASS_OR:
      switch (pclass) {
        case CLASS_OR:
          // OR-clause R=> OR-clause if A refutes each of B's items
          result = true;
          {
            let pitem: Node = null;
            pred_info.startup_fn(predicate, pred_info);
            while ((pitem = pred_info.next_fn(pred_info)) !== null) {
              if (!predicate_refuted_by_recurse(clause, pitem, weak)) {
                result = false;
                break;
              }
            }
            pred_info.cleanup_fn(pred_info);
          }
          return result;
        case CLASS_AND:
          // OR-clause R=> AND-clause if each of A's items refutes
          // any of B's items.
          result = true;
          {
            let citem: Node = null;
            clause_info.startup_fn(clause, clause_info);
            while ((citem = clause_info.next_fn(clause_info)) !== null) {
              let presult: boolean = false;
              {
                let pitem: Node = null;
                pred_info.startup_fn(predicate, pred_info);
                while ((pitem = pred_info.next_fn(pred_info)) !== null) {
                  if (predicate_refuted_by_recurse(citem, pitem, weak)) {
                    presult = true;
                    break;
                  }
                }
                pred_info.cleanup_fn(pred_info);
              }
              if (!presult) {
                result = false; // citem refutes nothing
                break;
              }
            }
            clause_info.cleanup_fn(clause_info);
          }
          return result;
        case CLASS_ATOM:
          // If B is a NOT-type clause, A R=> B if A => B's arg
          //
          // Same logic as for the AND-clause case above.
          not_arg = extract_not_arg(predicate);
          if (not_arg !== null && predicate_implied_by_recurse(clause, not_arg, false)) {
            return true;
          }
          // OR-clause R=> atom if each of A's items refutes B
          result = true;
          {
            let citem: Node = null;
            clause_info.startup_fn(clause, clause_info);
            while ((citem = clause_info.next_fn(clause_info)) !== null) {
              if (!predicate_refuted_by_recurse(citem, predicate, weak)) {
                result = false;
                break;
              }
            }
            clause_info.cleanup_fn(clause_info);
          }
          return result;
      }
      break;
    case CLASS_ATOM:
      // If A is a strong NOT-clause, A R=> B if B => A's arg
      //
      // Since A is strong, we may assume A's arg is false (not just
      // not-true).  If B weakly implies A's arg, then B can be neither
      // true nor null, so that strong refutation is proven.  If B
      // strongly implies A's arg, then B cannot be true, so that weak
      // refutation is proven.
      not_arg = extract_strong_not_arg(clause);
      if (not_arg !== null && predicate_implied_by_recurse(predicate, not_arg, !weak)) {
        return true;
      }
      switch (pclass) {
        case CLASS_AND:
          // atom R=> AND-clause if A refutes any of B's items
          result = false;
          {
            let pitem: Node = null;
            pred_info.startup_fn(predicate, pred_info);
            while ((pitem = pred_info.next_fn(pred_info)) !== null) {
              if (predicate_refuted_by_recurse(clause, pitem, weak)) {
                result = true;
                break;
              }
            }
            pred_info.cleanup_fn(pred_info);
          }
          return result;
        case CLASS_OR:
          // atom R=> OR-clause if A refutes each of B's items
          result = true;
          {
            let pitem: Node = null;
            pred_info.startup_fn(predicate, pred_info);
            while ((pitem = pred_info.next_fn(pred_info)) !== null) {
              if (!predicate_refuted_by_recurse(clause, pitem, weak)) {
                result = false;
                break;
              }
            }
            pred_info.cleanup_fn(pred_info);
          }
          return result;
        case CLASS_ATOM:
          // If B is a NOT-type clause, A R=> B if A => B's arg
          //
          // Same logic as for the AND-clause case above.
          not_arg = extract_not_arg(predicate);
          if (not_arg !== null && predicate_implied_by_recurse(clause, not_arg, false)) {
            return true;
          }
          // atom R=> atom is the base case
          return predicate_refuted_by_simple_clause(predicate as any as Expr, clause, weak);
      }
      break;
  }
  // can't get here
  throw elog(21, $c, 808, 'predicate_refuted_by_recurse')("predicate_classify returned a bogus value");
  return false;
}

/**
 * predicate_classify
 *   Classify an expression node as AND-type, OR-type, or neither (an atom).
 *
 * If the expression is classified as AND- or OR-type, then *info is filled
 * in with the functions needed to iterate over its components.
 *
 * This function also implements enforcement of MAX_SAOP_ARRAY_SIZE: if a
 * ScalarArrayOpExpr's array has too many elements, we just classify it as an
 * atom.  (This will result in its being passed as-is to the simple_clause
 * functions, many of which will fail to prove anything about it.) Note that we
 * cannot just stop after considering MAX_SAOP_ARRAY_SIZE elements; in general
 * that would result in wrong proofs, rather than failing to prove anything.
 */
export function predicate_classify(clause: Node, info: PredIterInfoData): number {
  // Caller should not pass us NULL, nor a RestrictInfo clause
  // If we see a List, assume it's an implicit-AND list; this is the correct
  // semantics for lists of RestrictInfo nodes.
  if (clause.type === T_List) {
    info.startup_fn = list_startup_fn;
    info.next_fn = list_next_fn;
    info.cleanup_fn = list_cleanup_fn;
    return CLASS_AND;
  }
  // Handle normal AND and OR boolean clauses
  if (is_andclause(clause)) {
    info.startup_fn = boolexpr_startup_fn;
    info.next_fn = list_next_fn;
    info.cleanup_fn = list_cleanup_fn;
    return CLASS_AND;
  }
  if (is_orclause(clause)) {
    info.startup_fn = boolexpr_startup_fn;
    info.next_fn = list_next_fn;
    info.cleanup_fn = list_cleanup_fn;
    return CLASS_OR;
  }
  // Handle ScalarArrayOpExpr
  if (clause.type === T_ScalarArrayOpExpr) {
    const saop: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
    const arraynode: Node = list_nth_cell(saop.args, 1).ptr_value;
    // We can break this down into an AND or OR structure, but only if we
    // know how to iterate through expressions for the array's elements.
    // We can do that if the array operand is a non-null constant or a
    // simple ArrayExpr.
    if (arraynode !== null && arraynode.type === T_Const && !(arraynode as any as Const).constisnull) {
      let arrayval: ArrayType = null;
      let nelems: number = 0;
      arrayval = ArrayType.of(pg_detoast_datum(DatumGetPointer((arraynode as any as Const).constvalue)));
      nelems = ArrayGetNItems(arrayval.ndim, arrAt(arrayval.$add(ArrayType.$size), "i32"));
      if (nelems <= MAX_SAOP_ARRAY_SIZE) {
        info.startup_fn = arrayconst_startup_fn;
        info.next_fn = arrayconst_next_fn;
        info.cleanup_fn = arrayconst_cleanup_fn;
        return (saop.useOr ? CLASS_OR : CLASS_AND) >>> 0;
      }
    } else if (arraynode !== null && arraynode.type === T_ArrayExpr && !(arraynode as any as ArrayExpr).multidims && list_length((arraynode as any as ArrayExpr).elements) <= MAX_SAOP_ARRAY_SIZE) {
      info.startup_fn = arrayexpr_startup_fn;
      info.next_fn = arrayexpr_next_fn;
      info.cleanup_fn = arrayexpr_cleanup_fn;
      return (saop.useOr ? CLASS_OR : CLASS_AND) >>> 0;
    }
  }
  // None of the above, so it's an atom
  return CLASS_ATOM;
}

/**
 * PredIterInfo routines for iterating over regular Lists.  The iteration
 * state variable is the next ListCell to visit.
 */
export function list_startup_fn(clause: Node, info: PredIterInfoData): void {
  info.state_list = clause as any as List;
  info.state = list_head(info.state_list);
}

export function list_next_fn(info: PredIterInfoData): Node {
  const l: ListCell = info.state;
  let n: Node = null;
  if (l === null) {
    return null;
  }
  n = l.ptr_value;
  info.state = lnext(info.state_list, l);
  return n;
}

export function list_cleanup_fn(info: PredIterInfoData): void {
  // Nothing to clean up
}

/**
 * BoolExpr needs its own startup function, but can use list_next_fn and
 * list_cleanup_fn.
 */
export function boolexpr_startup_fn(clause: Node, info: PredIterInfoData): void {
  info.state_list = (clause as any as BoolExpr).args;
  info.state = list_head(info.state_list);
}

/**
 * PredIterInfo routines for iterating over a ScalarArrayOpExpr with a
 * constant array operand.
 */
export function arrayconst_startup_fn(clause: Node, info: PredIterInfoData): void {
  const saop: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
  let state_: ArrayConstIterState = null;
  let arrayconst: Const = null;
  let arrayval: ArrayType = null;
  const elmlen = [0];
  const elmbyval = [false];
  const elmalign = byteBox(0);
  // Create working state struct
  state_ = new ArrayConstIterState();
  info.state = state_;
  // Deconstruct the array literal
  arrayconst = list_nth_cell(saop.args, 1).ptr_value;
  arrayval = ArrayType.of(pg_detoast_datum(DatumGetPointer(arrayconst.constvalue)));
  get_typlenbyvalalign(arrayval.elemtype, elmlen, elmbyval, elmalign);
  deconstruct_array(arrayval, arrayval.elemtype, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o], state_.elem_values$, state_.elem_nulls$, state_.num_elems$);
  // Set up a dummy OpExpr to return as the per-item node
  state_.type = T_OpExpr;
  state_.opno = saop.opno;
  state_.opfuncid = saop.opfuncid;
  state_.opresulttype = BOOLOID;
  state_.opretset = false;
  state_.opcollid = InvalidOid;
  state_.inputcollid = saop.inputcollid;
  state_.args = list_copy(saop.args);
  // Set up a dummy Const node to hold the per-element values
  state_.const_expr.type = T_Const;
  state_.const_expr.consttype = arrayval.elemtype;
  state_.const_expr.consttypmod = -1;
  state_.const_expr.constcollid = arrayconst.constcollid;
  state_.const_expr.constlen = elmlen[0];
  state_.const_expr.constbyval = elmbyval[0];
  list_nth_cell(state_.args, 1).ptr_value = state_.const_expr;
  // Initialize iteration state
  state_.next_elem = 0;
}

export function arrayconst_next_fn(info: PredIterInfoData): Node {
  const state_: ArrayConstIterState = info.state;
  if (state_.next_elem >= state_.num_elems) {
    return null;
  }
  state_.const_expr.constvalue = state_.elem_values[state_.next_elem];
  state_.const_expr.constisnull = state_.elem_nulls[state_.next_elem];
  state_.next_elem++;
  return state_ as any as Node;
}

export function arrayconst_cleanup_fn(info: PredIterInfoData): void {
  const state_: ArrayConstIterState = info.state;
  pfree(state_.elem_values);
  pfree(typed(state_.elem_nulls, "bool"));
  list_free(state_.args);
  pfree(state_);
}

/**
 * PredIterInfo routines for iterating over a ScalarArrayOpExpr with a
 * one-dimensional ArrayExpr array operand.
 */
export function arrayexpr_startup_fn(clause: Node, info: PredIterInfoData): void {
  const saop: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
  let state_: ArrayExprIterState = null;
  let arrayexpr: ArrayExpr = null;
  // Create working state struct
  state_ = new ArrayExprIterState();
  info.state = state_;
  // Set up a dummy OpExpr to return as the per-item node
  state_.type = T_OpExpr;
  state_.opno = saop.opno;
  state_.opfuncid = saop.opfuncid;
  state_.opresulttype = BOOLOID;
  state_.opretset = false;
  state_.opcollid = InvalidOid;
  state_.inputcollid = saop.inputcollid;
  state_.args = list_copy(saop.args);
  // Initialize iteration variable to first member of ArrayExpr
  arrayexpr = list_nth_cell(saop.args, 1).ptr_value;
  info.state_list = arrayexpr.elements;
  state_.next = list_head(arrayexpr.elements);
}

export function arrayexpr_next_fn(info: PredIterInfoData): Node {
  const state_: ArrayExprIterState = info.state;
  if (state_.next === null) {
    return null;
  }
  list_nth_cell(state_.args, 1).ptr_value = state_.next.ptr_value;
  state_.next = lnext(info.state_list, state_.next);
  return state_ as any as Node;
}

export function arrayexpr_cleanup_fn(info: PredIterInfoData): void {
  const state_: ArrayExprIterState = info.state;
  list_free(state_.args);
  pfree(state_);
}

/**
 * predicate_implied_by_simple_clause
 *   Does the predicate implication test for a "simple clause" predicate
 *   and a "simple clause" restriction.
 *
 * We return true if able to prove the implication, false if not.
 */
export function predicate_implied_by_simple_clause(predicate: Expr, clause: Node, weak: boolean): boolean {
  // Allow interrupting long proof attempts
  CHECK_FOR_INTERRUPTS();
  // A simple and general rule is that a clause implies itself, hence we
  // check if they are equal(); this works for any kind of expression, and
  // for either implication definition.  (Actually, there is an implied
  // assumption that the functions in the expression are immutable --- but
  // this was checked for the predicate by the caller.)
  if (equal(predicate as any as Node, clause)) {
    return true;
  }
  // Next we have some clause-type-specific strategies
  switch (clause.type) {
    case T_OpExpr:
      {
        const op: OpExpr = clause as any as OpExpr;
        // For boolean x, "x = TRUE" is equivalent to "x", likewise
        // "x = FALSE" is equivalent to "NOT x".  These can be worth
        // checking because, while we preferentially simplify boolean
        // comparisons down to "x" and "NOT x", the other form has to
        // be dealt with anyway in the context of index conditions.
        //
        // We could likewise check whether the predicate is boolean
        // equality to a constant; but there are no known use-cases
        // for that at the moment, assuming that the predicate has
        // been through constant-folding.
        if (op.opno === BooleanEqualOperator) {
          let rightop: Node = null;
          rightop = list_nth_cell(op.args, 1).ptr_value;
          // We might never see null Consts here, but better check
          if (rightop !== null && rightop.type === T_Const && !(rightop as any as Const).constisnull) {
            const leftop: Node = list_nth_cell(op.args, 0).ptr_value;
            if (DatumGetBool((rightop as any as Const).constvalue)) {
              // X = true implies X
              if (equal(predicate, leftop)) {
                return true;
              }
            } else {
              // X = false implies NOT X
              if (is_notclause(predicate) && equal(get_notclausearg(predicate), leftop)) {
                return true;
              }
            }
          }
        }
      }
      break;
    default:
      break;
  }
  // ... and some predicate-type-specific ones
  switch ((predicate as any as Node).type) {
    case T_NullTest:
      {
        const predntest: NullTest = predicate as any as NullTest;
        switch (predntest.nulltesttype) {
          case IS_NOT_NULL:
            // If the predicate is of the form "foo IS NOT NULL",
            // and we are considering strong implication, we can
            // conclude that the predicate is implied if the
            // clause is strict for "foo", i.e., it must yield
            // false or NULL when "foo" is NULL.  In that case
            // truth of the clause ensures that "foo" isn't NULL.
            // (Again, this is a safe conclusion because "foo"
            // must be immutable.)  This doesn't work for weak
            // implication, though.  Also, "row IS NOT NULL" does
            // not act in the simple way we have in mind.
            if (!weak && !predntest.argisrow && clause_is_strict_for(clause, predntest.arg as any as Node, true)) {
              return true;
            }
            break;
          case IS_NULL:
            break;
        }
      }
      break;
    default:
      break;
  }
  // Finally, if both clauses are binary operator expressions, we may be
  // able to prove something using the system's knowledge about operators;
  // those proof rules are encapsulated in operator_predicate_proof().
  return operator_predicate_proof(predicate, clause, false, weak);
}

/**
 * predicate_refuted_by_simple_clause
 *   Does the predicate refutation test for a "simple clause" predicate
 *   and a "simple clause" restriction.
 *
 * We return true if able to prove the refutation, false if not.
 *
 * The main motivation for covering IS [NOT] NULL cases is to support using
 * IS NULL/IS NOT NULL as partition-defining constraints.
 */
export function predicate_refuted_by_simple_clause(predicate: Expr, clause: Node, weak: boolean): boolean {
  // Allow interrupting long proof attempts
  CHECK_FOR_INTERRUPTS();
  // A simple clause can't refute itself, so unlike the implication case,
  // checking for equal() clauses isn't helpful.
  //
  // But relation_excluded_by_constraints() checks for self-contradictions
  // in a list of clauses, so that we may get here with predicate and clause
  // being actually pointer-equal, and that is worth eliminating quickly.
  if (predicate as any as Node === clause) {
    return false;
  }
  // Next we have some clause-type-specific strategies
  switch (clause.type) {
    case T_NullTest:
      {
        const clausentest: NullTest = clause as any as NullTest;
        // row IS NULL does not act in the simple way we have in mind
        if (clausentest.argisrow) {
          return false;
        }
        switch (clausentest.nulltesttype) {
          case IS_NULL:
            {
              switch ((predicate as any as Node).type) {
                case T_NullTest:
                  {
                    const predntest: NullTest = predicate as any as NullTest;
                    // row IS NULL does not act in the
                    // simple way we have in mind
                    if (predntest.argisrow) {
                      return false;
                    }
                    // foo IS NULL refutes foo IS NOT
                    // NULL, at least in the non-row case,
                    // for both strong and weak refutation
                    if (predntest.nulltesttype === IS_NOT_NULL && equal(predntest.arg, clausentest.arg)) {
                      return true;
                    }
                  }
                  break;
                default:
                  break;
              }
              // foo IS NULL weakly refutes any predicate that
              // is strict for foo, since then the predicate
              // must yield false or NULL (and since foo appears
              // in the predicate, it's known immutable).
              if (weak && clause_is_strict_for(predicate as any as Node, clausentest.arg as any as Node, true)) {
                return true;
              }
              return false; // we can't succeed below...
            }
            break;
          case IS_NOT_NULL:
            break;
        }
      }
      break;
    default:
      break;
  }
  // ... and some predicate-type-specific ones
  switch ((predicate as any as Node).type) {
    case T_NullTest:
      {
        const predntest: NullTest = predicate as any as NullTest;
        // row IS NULL does not act in the simple way we have in mind
        if (predntest.argisrow) {
          return false;
        }
        switch (predntest.nulltesttype) {
          case IS_NULL:
            {
              switch (clause.type) {
                case T_NullTest:
                  {
                    const clausentest: NullTest = clause as any as NullTest;
                    // row IS NULL does not act in the
                    // simple way we have in mind
                    if (clausentest.argisrow) {
                      return false;
                    }
                    // foo IS NOT NULL refutes foo IS NULL
                    // for both strong and weak refutation
                    if (clausentest.nulltesttype === IS_NOT_NULL && equal(clausentest.arg, predntest.arg)) {
                      return true;
                    }
                  }
                  break;
                default:
                  break;
              }
              // When the predicate is of the form "foo IS
              // NULL", we can conclude that the predicate is
              // refuted if the clause is strict for "foo" (see
              // notes for implication case).  That works for
              // either strong or weak refutation.
              if (clause_is_strict_for(clause, predntest.arg as any as Node, true)) {
                return true;
              }
            }
            break;
          case IS_NOT_NULL:
            break;
        }
        return false; // we can't succeed below...
      }
      break;
    default:
      break;
  }
  // Finally, if both clauses are binary operator expressions, we may be
  // able to prove something using the system's knowledge about operators.
  return operator_predicate_proof(predicate, clause, true, weak);
}

/**
 * If clause asserts the non-truth of a subclause, return that subclause;
 * otherwise return NULL.
 */
export function extract_not_arg(clause: Node): Node {
  if (clause === null) {
    return null;
  }
  if (clause.type === T_BoolExpr) {
    const bexpr: BoolExpr = clause as any as BoolExpr;
    if (bexpr.boolop === NOT_EXPR) {
      return list_nth_cell(bexpr.args, 0).ptr_value;
    }
  } else if (clause.type === T_BooleanTest) {
    const btest: BooleanTest = clause as any as BooleanTest;
    if (btest.booltesttype === IS_NOT_TRUE || btest.booltesttype === IS_FALSE || btest.booltesttype === IS_UNKNOWN) {
      return btest.arg as any as Node;
    }
  }
  return null;
}

/**
 * If clause asserts the falsity of a subclause, return that subclause;
 * otherwise return NULL.
 */
export function extract_strong_not_arg(clause: Node): Node {
  if (clause === null) {
    return null;
  }
  if (clause.type === T_BoolExpr) {
    const bexpr: BoolExpr = clause as any as BoolExpr;
    if (bexpr.boolop === NOT_EXPR) {
      return list_nth_cell(bexpr.args, 0).ptr_value;
    }
  } else if (clause.type === T_BooleanTest) {
    const btest: BooleanTest = clause as any as BooleanTest;
    if (btest.booltesttype === IS_FALSE) {
      return btest.arg as any as Node;
    }
  }
  return null;
}

/**
 * Can we prove that "clause" returns NULL (or FALSE) if "subexpr" is
 * assumed to yield NULL?
 *
 * In most places in the planner, "strictness" refers to a guarantee that
 * an expression yields NULL output for a NULL input, and that's mostly what
 * we're looking for here.  However, at top level where the clause is known
 * to yield boolean, it may be sufficient to prove that it cannot return TRUE
 * when "subexpr" is NULL.  The caller should pass allow_false = true when
 * this weaker property is acceptable.  (When this function recurses
 * internally, we pass down allow_false = false since we need to prove actual
 * nullness of the subexpression.)
 *
 * We assume that the caller checked that least one of the input expressions
 * is immutable.  All of the proof rules here involve matching "subexpr" to
 * some portion of "clause", so that this allows assuming that "subexpr" is
 * immutable without a separate check.
 *
 * The base case is that clause and subexpr are equal().
 *
 * We can also report success if the subexpr appears as a subexpression
 * of "clause" in a place where it'd force nullness of the overall result.
 */
export function clause_is_strict_for(clause: Node, subexpr: Node, allow_false: boolean): boolean {
  let lc: ListCell = null;
  // safety checks
  if (clause === null || subexpr === null) {
    return false;
  }
  // Look through any RelabelType nodes, so that we can match, say,
  // varcharcol with lower(varcharcol::text).  (In general we could recurse
  // through any nullness-preserving, immutable operation.)  We should not
  // see stacked RelabelTypes here.
  if (clause.type === T_RelabelType) {
    clause = (clause as any as RelabelType).arg as any as Node;
  }
  if (subexpr.type === T_RelabelType) {
    subexpr = (subexpr as any as RelabelType).arg as any as Node;
  }
  // Base case
  if (equal(clause, subexpr)) {
    return true;
  }
  // If we have a strict operator or function, a NULL result is guaranteed
  // if any input is forced NULL by subexpr.  This is OK even if the op or
  // func isn't immutable, since it won't even be called on NULL input.
  if (is_opclause(clause) && op_strict((clause as any as OpExpr).opno)) {
    for (let lc__state = { l: (clause as any as OpExpr).args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      if (clause_is_strict_for(lc.ptr_value, subexpr, false)) {
        return true;
      }
    }
    return false;
  }
  if (is_funcclause(clause) && func_strict((clause as any as FuncExpr).funcid)) {
    for (let lc__state = { l: (clause as any as FuncExpr).args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      if (clause_is_strict_for(lc.ptr_value, subexpr, false)) {
        return true;
      }
    }
    return false;
  }
  // CoerceViaIO is strict (whether or not the I/O functions it calls are).
  // Likewise, ArrayCoerceExpr is strict for its array argument (regardless
  // of what the per-element expression is), ConvertRowtypeExpr is strict at
  // the row level, and CoerceToDomain is strict too.  These are worth
  // checking mainly because it saves us having to explain to users why some
  // type coercions are known strict and others aren't.
  if (clause.type === T_CoerceViaIO) {
    return clause_is_strict_for((clause as any as CoerceViaIO).arg as any as Node, subexpr, false);
  }
  if (clause.type === T_ArrayCoerceExpr) {
    return clause_is_strict_for((clause as any as ArrayCoerceExpr).arg as any as Node, subexpr, false);
  }
  if (clause.type === T_ConvertRowtypeExpr) {
    return clause_is_strict_for((clause as any as ConvertRowtypeExpr).arg as any as Node, subexpr, false);
  }
  if (clause.type === T_CoerceToDomain) {
    return clause_is_strict_for((clause as any as CoerceToDomain).arg as any as Node, subexpr, false);
  }
  // ScalarArrayOpExpr is a special case.  Note that we'd only reach here
  // with a ScalarArrayOpExpr clause if we failed to deconstruct it into an
  // AND or OR tree, as for example if it has too many array elements.
  if (clause.type === T_ScalarArrayOpExpr) {
    const saop: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
    const scalarnode: Node = list_nth_cell(saop.args, 0).ptr_value;
    const arraynode: Node = list_nth_cell(saop.args, 1).ptr_value;
    // If we can prove the scalar input to be null, and the operator is
    // strict, then the SAOP result has to be null --- unless the array is
    // empty.  For an empty array, we'd get either false (for ANY) or true
    // (for ALL).  So if allow_false = true then the proof succeeds anyway
    // for the ANY case; otherwise we can only make the proof if we can
    // prove the array non-empty.
    if (clause_is_strict_for(scalarnode, subexpr, false) && op_strict(saop.opno)) {
      let nelems: number = 0;
      if (allow_false && saop.useOr) {
        return true; // can succeed even if array is empty
      }
      if (arraynode !== null && arraynode.type === T_Const) {
        const arrayconst: Const = arraynode as any as Const;
        let arrval: ArrayType = null;
        // If array is constant NULL then we can succeed, as in the
        // case below.
        if (arrayconst.constisnull) {
          return true;
        }
        // Otherwise, we can compute the number of elements.
        arrval = ArrayType.of(pg_detoast_datum(DatumGetPointer(arrayconst.constvalue)));
        nelems = ArrayGetNItems(arrval.ndim, arrAt(arrval.$add(ArrayType.$size), "i32"));
      } else if (arraynode !== null && arraynode.type === T_ArrayExpr && !(arraynode as any as ArrayExpr).multidims) {
        // We can also reliably count the number of array elements if
        // the input is a non-multidim ARRAY[] expression.
        nelems = list_length((arraynode as any as ArrayExpr).elements);
      }
      // Proof succeeds if array is definitely non-empty
      if (nelems > 0) {
        return true;
      }
    }
    // If we can prove the array input to be null, the proof succeeds in
    // all cases, since ScalarArrayOpExpr will always return NULL for a
    // NULL array.  Otherwise, we're done here.
    return clause_is_strict_for(arraynode, subexpr, false);
  }
  // When recursing into an expression, we might find a NULL constant.
  // That's certainly NULL, whether it matches subexpr or not.
  if (clause.type === T_Const) {
    return (clause as any as Const).constisnull;
  }
  return false;
}

//     The predicate operator:
//  LT    LE   EQ    GE   GT    NE
// LT
// LE
// EQ
// GE
// GT
// NE
export const RC_refutes_table: Arr<Arr<boolean>> = [[false, false, true, true, true, false], [false, false, false, false, true, false], [true, false, false, false, true, true], [true, false, false, false, false, false], [true, true, true, false, false, false], [false, false, true, false, false, false]];

//     The predicate operator:
//  LT    LE   EQ    GE   GT    NE
// LT
// LE
// EQ
// GE
// GT
// NE
export const RC_implic_table: Arr<Arr<CompareType>> = [new Int32Array([RCGE, RCGE, none, none, none, RCGE]), new Int32Array([RCGT, RCGE, none, none, none, RCGT]), new Int32Array([RCGT, RCGE, RCEQ, RCLE, RCLT, RCNE]), new Int32Array([none, none, none, RCLE, RCLT, RCLT]), new Int32Array([none, none, none, RCLE, RCLE, RCLE]), new Int32Array([none, none, none, none, none, RCEQ])];

//     The predicate operator:
//  LT    LE   EQ    GE   GT    NE
// LT
// LE
// EQ
// GE
// GT
// NE
export const RC_refute_table: Arr<Arr<CompareType>> = [new Int32Array([none, none, RCGE, RCGE, RCGE, none]), new Int32Array([none, none, RCGT, RCGT, RCGE, none]), new Int32Array([RCLE, RCLT, RCNE, RCGT, RCGE, RCEQ]), new Int32Array([RCLE, RCLT, RCLT, none, none, none]), new Int32Array([RCLE, RCLE, RCLE, none, none, none]), new Int32Array([none, none, RCEQ, none, none, none])];

// Define "operator implication tables" for index operators ("cmptypes"),
// and similar tables for refutation.
//
// The row compare numbers defined by indexes (see access/cmptype.h) are:
//   1 <    2 <=  3 =    4 >=  5 >    6 <>
// and in addition we use 6 to represent <>.  <> is not a btree-indexable
// operator, but we assume here that if an equality operator of a btree
// opfamily has a negator operator, the negator behaves as <> for the opfamily.
// (This convention is also known to get_op_index_interpretation().)
//
// RC_implies_table[] and RC_refutes_table[] are used for cases where we have
// two identical subexpressions and we want to know whether one operator
// expression implies or refutes the other.  That is, if the "clause" is
// EXPR1 clause_op EXPR2 and the "predicate" is EXPR1 pred_op EXPR2 for the
// same two (immutable) subexpressions:
//   RC_implies_table[clause_op-1][pred_op-1]
//     is true if the clause implies the predicate
//   RC_refutes_table[clause_op-1][pred_op-1]
//     is true if the clause refutes the predicate
// where clause_op and pred_op are cmptype numbers (from 1 to 6) in the
// same opfamily.  For example, "x < y" implies "x <= y" and refutes
// "x > y".
//
// RC_implic_table[] and RC_refute_table[] are used where we have two
// constants that we need to compare.  The interpretation of:
//
//   test_op = RC_implic_table[clause_op-1][pred_op-1]
//
// where test_op, clause_op and pred_op are cmptypes (from 1 to 6)
// of index operators, is as follows:
//
//  If you know, for some EXPR, that "EXPR clause_op CONST1" is true, and you
//  want to determine whether "EXPR pred_op CONST2" must also be true, then
//  you can use "CONST2 test_op CONST1" as a test.  If this test returns true,
//  then the predicate expression must be true; if the test returns false,
//  then the predicate expression may be false.
//
// For example, if clause is "Quantity > 10" and pred is "Quantity > 5"
// then we test "5 <= 10" which evals to true, so clause implies pred.
//
// Similarly, the interpretation of a RC_refute_table entry is:
//
//  If you know, for some EXPR, that "EXPR clause_op CONST1" is true, and you
//  want to determine whether "EXPR pred_op CONST2" must be false, then
//  you can use "CONST2 test_op CONST1" as a test.  If this test returns true,
//  then the predicate expression must be false; if the test returns false,
//  then the predicate expression may be true.
//
// For example, if clause is "Quantity > 10" and pred is "Quantity < 5"
// then we test "5 <= 10" which evals to true, so clause refutes pred.
//
// An entry where test_op == 0 means the implication cannot be determined.
// We use "none" for 0/false to make the tables align nicely
export const RC_implies_table: Arr<Arr<boolean>> = [[true, true, false, false, false, true], [false, true, false, false, false, false], [false, true, true, true, false, false], [false, false, false, true, false, false], [false, false, false, true, true, true], [false, false, false, false, false, true]];

//     The predicate operator:
//  LT    LE   EQ    GE   GT    NE

// LT

// LE

// EQ

// GE

// GT

// NE

/**
 * operator_predicate_proof
 *   Does the predicate implication or refutation test for a "simple clause"
 *   predicate and a "simple clause" restriction, when both are operator
 *   clauses using related operators and identical input expressions.
 *
 * When refute_it == false, we want to prove the predicate true;
 * when refute_it == true, we want to prove the predicate false.
 * (There is enough common code to justify handling these two cases
 * in one routine.)  We return true if able to make the proof, false
 * if not able to prove it.
 *
 * We mostly need not distinguish strong vs. weak implication/refutation here.
 * This depends on the assumption that a pair of related operators (i.e.,
 * commutators, negators, or btree opfamily siblings) will not return one NULL
 * and one non-NULL result for the same inputs.  Then, for the proof types
 * where we start with an assumption of truth of the clause, the predicate
 * operator could not return NULL either, so it doesn't matter whether we are
 * trying to make a strong or weak proof.  For weak implication, it could be
 * that the clause operator returned NULL, but then the predicate operator
 * would as well, so that the weak implication still holds.  This argument
 * doesn't apply in the case where we are considering two different constant
 * values, since then the operators aren't being given identical inputs.  But
 * we only support that for btree operators, for which we can assume that all
 * non-null inputs result in non-null outputs, so that it doesn't matter which
 * two non-null constants we consider.  If either constant is NULL, we have
 * to think harder, but sometimes the proof still works, as explained below.
 *
 * We can make proofs involving several expression forms (here "foo" and "bar"
 * represent subexpressions that are identical according to equal()):
 * "foo op1 bar" refutes "foo op2 bar" if op1 is op2's negator
 * "foo op1 bar" implies "bar op2 foo" if op1 is op2's commutator
 * "foo op1 bar" refutes "bar op2 foo" if op1 is negator of op2's commutator
 * "foo op1 bar" can imply/refute "foo op2 bar" based on btree semantics
 * "foo op1 bar" can imply/refute "bar op2 foo" based on btree semantics
 * "foo op1 const1" can imply/refute "foo op2 const2" based on btree semantics
 *
 * For the last three cases, op1 and op2 have to be members of the same btree
 * operator family.  When both subexpressions are identical, the idea is that,
 * for instance, x < y implies x <= y, independently of exactly what x and y
 * are.  If we have two different constants compared to the same expression
 * foo, we have to execute a comparison between the two constant values
 * in order to determine the result; for instance, foo < c1 implies foo < c2
 * if c1 <= c2.  We assume it's safe to compare the constants at plan time
 * if the comparison operator is immutable.
 *
 * Note: all the operators and subexpressions have to be immutable for the
 * proof to be safe.  We assume the predicate expression is entirely immutable,
 * so no explicit check on the subexpressions is needed here, but in some
 * cases we need an extra check of operator immutability.  In particular,
 * btree opfamilies can contain cross-type operators that are merely stable,
 * and we dare not make deductions with those.
 */
export function operator_predicate_proof(predicate: Expr, clause: Node, refute_it: boolean, weak: boolean): boolean {
  let pred_opexpr: OpExpr = null;
  let clause_opexpr: OpExpr = null;
  let pred_collation: Oid = 0;
  let clause_collation: Oid = 0;
  let pred_op: Oid = 0;
  let clause_op: Oid = 0;
  let test_op: Oid = 0;
  let pred_leftop: Node = null;
  let pred_rightop: Node = null;
  let clause_leftop: Node = null;
  let clause_rightop: Node = null;
  let pred_const: Const = null;
  let clause_const: Const = null;
  let test_expr: Expr = null;
  let test_exprstate: ExprState = null;
  let test_result: Datum = 0;
  const isNull = [false];
  let estate: EState = null;
  let oldcontext: MemoryContextData = null;
  // Both expressions must be binary opclauses, else we can't do anything.
  //
  // Note: in future we might extend this logic to other operator-based
  // constructs such as DistinctExpr.  But the planner isn't very smart
  // about DistinctExpr in general, and this probably isn't the first place
  // to fix if you want to improve that.
  if (!is_opclause(predicate)) {
    return false;
  }
  pred_opexpr = predicate as any as OpExpr;
  if (list_length(pred_opexpr.args) !== 2) {
    return false;
  }
  if (!is_opclause(clause)) {
    return false;
  }
  clause_opexpr = clause as any as OpExpr;
  if (list_length(clause_opexpr.args) !== 2) {
    return false;
  }
  // If they're marked with different collations then we can't do anything.
  // This is a cheap test so let's get it out of the way early.
  pred_collation = pred_opexpr.inputcollid;
  clause_collation = clause_opexpr.inputcollid;
  if (pred_collation !== clause_collation) {
    return false;
  }
  // Grab the operator OIDs now too.  We may commute these below.
  pred_op = pred_opexpr.opno;
  clause_op = clause_opexpr.opno;
  // We have to match up at least one pair of input expressions.
  pred_leftop = list_nth_cell(pred_opexpr.args, 0).ptr_value;
  pred_rightop = list_nth_cell(pred_opexpr.args, 1).ptr_value;
  clause_leftop = list_nth_cell(clause_opexpr.args, 0).ptr_value;
  clause_rightop = list_nth_cell(clause_opexpr.args, 1).ptr_value;
  if (equal(pred_leftop, clause_leftop)) {
    if (equal(pred_rightop, clause_rightop)) {
      // We have x op1 y and x op2 y
      return operator_same_subexprs_proof(pred_op, clause_op, refute_it);
    } else {
      // Fail unless rightops are both Consts
      if (pred_rightop === null || pred_rightop.type !== T_Const) {
        return false;
      }
      pred_const = pred_rightop as any as Const;
      if (clause_rightop === null || clause_rightop.type !== T_Const) {
        return false;
      }
      clause_const = clause_rightop as any as Const;
    }
  } else if (equal(pred_rightop, clause_rightop)) {
    // Fail unless leftops are both Consts
    if (pred_leftop === null || pred_leftop.type !== T_Const) {
      return false;
    }
    pred_const = pred_leftop as any as Const;
    if (clause_leftop === null || clause_leftop.type !== T_Const) {
      return false;
    }
    clause_const = clause_leftop as any as Const;
    // Commute both operators so we can assume Consts are on the right
    pred_op = get_commutator(pred_op);
    if (pred_op === 0) {
      return false;
    }
    clause_op = get_commutator(clause_op);
    if (clause_op === 0) {
      return false;
    }
  } else if (equal(pred_leftop, clause_rightop)) {
    if (equal(pred_rightop, clause_leftop)) {
      // We have x op1 y and y op2 x
      // Commute pred_op that we can treat this like a straight match
      pred_op = get_commutator(pred_op);
      if (pred_op === 0) {
        return false;
      }
      return operator_same_subexprs_proof(pred_op, clause_op, refute_it);
    } else {
      // Fail unless pred_rightop/clause_leftop are both Consts
      if (pred_rightop === null || pred_rightop.type !== T_Const) {
        return false;
      }
      pred_const = pred_rightop as any as Const;
      if (clause_leftop === null || clause_leftop.type !== T_Const) {
        return false;
      }
      clause_const = clause_leftop as any as Const;
      // Commute clause_op so we can assume Consts are on the right
      clause_op = get_commutator(clause_op);
      if (clause_op === 0) {
        return false;
      }
    }
  } else if (equal(pred_rightop, clause_leftop)) {
    // Fail unless pred_leftop/clause_rightop are both Consts
    if (pred_leftop === null || pred_leftop.type !== T_Const) {
      return false;
    }
    pred_const = pred_leftop as any as Const;
    if (clause_rightop === null || clause_rightop.type !== T_Const) {
      return false;
    }
    clause_const = clause_rightop as any as Const;
    // Commute pred_op so we can assume Consts are on the right
    pred_op = get_commutator(pred_op);
    if (pred_op === 0) {
      return false;
    }
  } else {
    // Failed to match up any of the subexpressions, so we lose
    return false;
  }
  // We have two identical subexpressions, and two other subexpressions that
  // are not identical but are both Consts; and we have commuted the
  // operators if necessary so that the Consts are on the right.  We'll need
  // to compare the Consts' values.  If either is NULL, we can't do that, so
  // usually the proof fails ... but in some cases we can claim success.
  if (clause_const.constisnull) {
    // If clause_op isn't strict, we can't prove anything
    if (!op_strict(clause_op)) {
      return false;
    }
    // At this point we know that the clause returns NULL.  For proof
    // types that assume truth of the clause, this means the proof is
    // vacuously true (a/k/a "false implies anything").  That's all proof
    // types except weak implication.
    if (!(weak && !refute_it)) {
      return true;
    }
    // For weak implication, it's still possible for the proof to succeed,
    // if the predicate can also be proven NULL.  In that case we've got
    // NULL => NULL which is valid for this proof type.
    if (pred_const.constisnull && op_strict(pred_op)) {
      return true;
    }
    // Else the proof fails
    return false;
  }
  if (pred_const.constisnull) {
    // If the pred_op is strict, we know the predicate yields NULL, which
    // means the proof succeeds for either weak implication or weak
    // refutation.
    if (weak && op_strict(pred_op)) {
      return true;
    }
    // Else the proof fails
    return false;
  }
  // Lookup the constant-comparison operator using the system catalogs and
  // the operator implication tables.
  test_op = get_btree_test_op(pred_op, clause_op, refute_it);
  if (test_op === 0) {
    // couldn't find a suitable comparison operator
    return false;
  }
  // Evaluate the test.  For this we need an EState.
  estate = CreateExecutorState();
  // We can use the estate's working context to avoid memory leaks.
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  // Build expression tree
  test_expr = make_opclause(test_op, BOOLOID, false, pred_const, clause_const, InvalidOid, pred_collation);
  // Fill in opfuncids
  fix_opfuncids(test_expr as any as Node);
  // Prepare it for execution
  test_exprstate = ExecInitExpr(test_expr, null);
  // And execute it.
  test_result = ExecEvalExprSwitchContext(test_exprstate, estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate), isNull);
  // Get back to outer memory context
  MemoryContextSwitchTo(oldcontext);
  // Release all the junk we just created
  FreeExecutorState(estate);
  if (isNull[0]) {
    // Treat a null result as non-proof ... but it's a tad fishy ...
    elog(13, $c, 2019, 'operator_predicate_proof')?.("null predicate test result");
    return false;
  }
  return DatumGetBool(test_result);
}

/**
 * operator_same_subexprs_proof
 *   Assuming that EXPR1 clause_op EXPR2 is true, try to prove or refute
 *   EXPR1 pred_op EXPR2.
 *
 * Return true if able to make the proof, false if not able to prove it.
 */
export function operator_same_subexprs_proof(pred_op: Oid, clause_op: Oid, refute_it: boolean): boolean {
  // A simple and general rule is that the predicate is proven if clause_op
  // and pred_op are the same, or refuted if they are each other's negators.
  // We need not check immutability since the pred_op is already known
  // immutable.  (Actually, by this point we may have the commutator of a
  // known-immutable pred_op, but that should certainly be immutable too.
  // Likewise we don't worry whether the pred_op's negator is immutable.)
  //
  // Note: the "same" case won't get here if we actually had EXPR1 clause_op
  // EXPR2 and EXPR1 pred_op EXPR2, because the overall-expression-equality
  // test in predicate_implied_by_simple_clause would have caught it.  But
  // we can see the same operator after having commuted the pred_op.
  if (refute_it) {
    if (get_negator(pred_op) === clause_op) {
      return true;
    }
  } else {
    if (pred_op === clause_op) {
      return true;
    }
  }
  // Otherwise, see if we can determine the implication by finding the
  // operators' relationship via some btree opfamily.
  return operator_same_subexprs_lookup(pred_op, clause_op, refute_it);
}

// We use a lookaside table to cache the result of btree proof operator
// lookups, since the actual lookup is pretty expensive and doesn't change
// for any given pair of operators (at least as long as pg_amop doesn't
// change).  A single hash entry stores both implication and refutation
// results for a given pair of operators; but note we may have determined
// only one of those sets of results as yet.
// predicate operator
// clause operator
// the hash lookup key MUST BE FIRST
// do we know the implication result?
// do we know the refutation result?
// X clause_op Y implies X pred_op Y?
// X clause_op Y refutes X pred_op Y?
// OID of the test operator, or 0 if none
// OID of the test operator, or 0 if none
export let OprProofCacheHash: HTAB = null;
export function set_OprProofCacheHash(v: HTAB): HTAB { return (OprProofCacheHash = v); }

/**
 * lookup_proof_cache
 *   Get, and fill in if necessary, the appropriate cache entry.
 */
export function lookup_proof_cache(pred_op: Oid, clause_op: Oid, refute_it: boolean): OprProofCacheEntry {
  let cache_entry: OprProofCacheEntry = null;
  const cfound = [false];
  let same_subexprs: boolean = false;
  let test_op: Oid = InvalidOid;
  let found: boolean = false;
  let pred_op_infos: List = null;
  let clause_op_infos: List = null;
  let lcp: ListCell = null;
  let lcc: ListCell = null;
  // Find or make a cache entry for this pair of operators.
  if (OprProofCacheHash === null) {
    // First time through: initialize the hash table
    const ctl = new HASHCTL();
    ctl.keysize = OprProofCacheKey.$size;
    ctl.entrysize = sizeof(OprProofCacheEntry), ctl.$entry = OprProofCacheEntry;
    OprProofCacheHash = hash_create($("Btree proof lookup cache"), 256n, ctl, HASH_ELEM | HASH_BLOBS);
    // Arrange to flush cache on pg_amop changes
    CacheRegisterSyscacheCallback(AMOPOPID, InvalidateOprProofCacheCallBack, 0);
  }
  const key = new OprProofCacheKey();
  key.pred_op = pred_op;
  key.clause_op = clause_op;
  cache_entry = hash_search(OprProofCacheHash, key, HASH_ENTER, cfound);
  if (!cfound[0]) {
    // new cache entry, set it invalid
    cache_entry.have_implic = false;
    cache_entry.have_refute = false;
  } else {
    // pre-existing cache entry, see if we know the answer yet
    if (refute_it ? cache_entry.have_refute : cache_entry.have_implic) {
      return cache_entry;
    }
  }
  // Try to find a btree opfamily containing the given operators.
  //
  // We must find a btree opfamily that contains both operators, else the
  // implication can't be determined.  Also, the opfamily must contain a
  // suitable test operator taking the operators' righthand datatypes.
  //
  // If there are multiple matching opfamilies, assume we can use any one to
  // determine the logical relationship of the two operators and the correct
  // corresponding test operator.  This should work for any logically
  // consistent opfamilies.
  //
  // Note that we can determine the operators' relationship for
  // same-subexprs cases even from an opfamily that lacks a usable test
  // operator.  This can happen in cases with incomplete sets of cross-type
  // comparison operators.
  clause_op_infos = get_op_index_interpretation(clause_op);
  if (clause_op_infos) {
    pred_op_infos = get_op_index_interpretation(pred_op);
  } else {
    // no point in looking
    pred_op_infos = null;
  }
  for (let lcp__state = { l: pred_op_infos, i: 0 } as ForEachState; lcp__state.l !== null && lcp__state.i < lcp__state.l.length ? (lcp = ListCell.at(lcp__state.l.elements, lcp__state.i), 1) : (lcp = null, 0); lcp__state.i++) {
    const pred_op_info: OpIndexInterpretation = lcp.ptr_value;
    const opfamily_id: Oid = pred_op_info.opfamily_id;
    for (let lcc__state = { l: clause_op_infos, i: 0 } as ForEachState; lcc__state.l !== null && lcc__state.i < lcc__state.l.length ? (lcc = ListCell.at(lcc__state.l.elements, lcc__state.i), 1) : (lcc = null, 0); lcc__state.i++) {
      const clause_op_info: OpIndexInterpretation = lcc.ptr_value;
      let pred_cmptype: CompareType = 0;
      let clause_cmptype: CompareType = 0;
      let test_cmptype: CompareType = 0;
      // Must find them in same opfamily
      if (opfamily_id !== clause_op_info.opfamily_id) {
        continue;
      }
      // Lefttypes should match
      pred_cmptype = pred_op_info.cmptype;
      clause_cmptype = clause_op_info.cmptype;
      // Check to see if we can make a proof for same-subexpressions
      // cases based on the operators' relationship in this opfamily.
      if (refute_it) {
        same_subexprs = (+same_subexprs | +RC_refutes_table[(clause_cmptype - 1) >>> 0][(pred_cmptype - 1) >>> 0]) !== 0;
      } else {
        same_subexprs = (+same_subexprs | +RC_implies_table[(clause_cmptype - 1) >>> 0][(pred_cmptype - 1) >>> 0]) !== 0;
      }
      // Look up the "test" cmptype number in the implication table
      if (refute_it) {
        test_cmptype = RC_refute_table[(clause_cmptype - 1) >>> 0][(pred_cmptype - 1) >>> 0];
      } else {
        test_cmptype = RC_implic_table[(clause_cmptype - 1) >>> 0][(pred_cmptype - 1) >>> 0];
      }
      if (test_cmptype === 0) {
        // Can't determine implication using this interpretation
        continue;
      }
      // See if opfamily has an operator for the test cmptype and the
      // datatypes.
      if (test_cmptype === RCNE) {
        test_op = get_opfamily_member_for_cmptype(opfamily_id, pred_op_info.oprighttype, clause_op_info.oprighttype, COMPARE_EQ);
        if (test_op !== 0) {
          test_op = get_negator(test_op);
        }
      } else {
        test_op = get_opfamily_member_for_cmptype(opfamily_id, pred_op_info.oprighttype, clause_op_info.oprighttype, test_cmptype);
      }
      if (test_op === 0) {
        continue;
      }
      // Last check: test_op must be immutable.
      //
      // Note that we require only the test_op to be immutable, not the
      // original clause_op.  (pred_op is assumed to have been checked
      // immutable by the caller.)  Essentially we are assuming that the
      // opfamily is consistent even if it contains operators that are
      // merely stable.
      if (op_volatile(test_op) === PROVOLATILE_IMMUTABLE) {
        found = true;
        break;
      }
    }
    if (found) {
      break;
    }
  }
  list_free_deep(pred_op_infos);
  list_free_deep(clause_op_infos);
  if (!found) {
    // couldn't find a suitable comparison operator
    test_op = InvalidOid;
  }
  // If we think we were able to prove something about same-subexpressions
  // cases, check to make sure the clause_op is immutable before believing
  // it completely.  (Usually, the clause_op would be immutable if the
  // pred_op is, but it's not entirely clear that this must be true in all
  // cases, so let's check.)
  if (same_subexprs && op_volatile(clause_op) !== PROVOLATILE_IMMUTABLE) {
    same_subexprs = false;
  }
  // Cache the results, whether positive or negative
  if (refute_it) {
    cache_entry.refute_test_op = test_op;
    cache_entry.same_subexprs_refutes = same_subexprs;
    cache_entry.have_refute = true;
  } else {
    cache_entry.implic_test_op = test_op;
    cache_entry.same_subexprs_implies = same_subexprs;
    cache_entry.have_implic = true;
  }
  return cache_entry;
}

/**
 * operator_same_subexprs_lookup
 *   Convenience subroutine to look up the cached answer for
 *   same-subexpressions cases.
 */
export function operator_same_subexprs_lookup(pred_op: Oid, clause_op: Oid, refute_it: boolean): boolean {
  let cache_entry: OprProofCacheEntry = null;
  cache_entry = lookup_proof_cache(pred_op, clause_op, refute_it);
  if (refute_it) {
    return cache_entry.same_subexprs_refutes;
  } else {
    return cache_entry.same_subexprs_implies;
  }
}

/**
 * get_btree_test_op
 *   Identify the comparison operator needed for a btree-operator
 *   proof or refutation involving comparison of constants.
 *
 * Given the truth of a clause "var clause_op const1", we are attempting to
 * prove or refute a predicate "var pred_op const2".  The identities of the
 * two operators are sufficient to determine the operator (if any) to compare
 * const2 to const1 with.
 *
 * Returns the OID of the operator to use, or InvalidOid if no proof is
 * possible.
 */
export function get_btree_test_op(pred_op: Oid, clause_op: Oid, refute_it: boolean): Oid {
  let cache_entry: OprProofCacheEntry = null;
  cache_entry = lookup_proof_cache(pred_op, clause_op, refute_it);
  if (refute_it) {
    return cache_entry.refute_test_op;
  } else {
    return cache_entry.implic_test_op;
  }
}

/** Callback for pg_amop inval events */
export function InvalidateOprProofCacheCallBack(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  let hentry: OprProofCacheEntry = null;
  const status = new HASH_SEQ_STATUS();
  // Currently we just reset all entries; hard to be smarter ...
  hash_seq_init(status, OprProofCacheHash);
  while ((hentry = hash_seq_search(status)) !== null) {
    hentry.have_implic = false;
    hentry.have_refute = false;
  }
}
