// tsquery_cleanup.c
//  Cleanup query from NOT values and/or stopword
//  Utility functions to correct work.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsquery_cleanup.c
import { errmsg } from '../error/elog.ts';
import { HDRSIZETQ, OP_NOT, OP_OR, OP_PHRASE, QI_OPR, QI_VAL, QI_VALSTOP, QueryItem, QueryOperand, TSQueryData } from '../../../include/tsearch/ts_type.ts';
import { Arr, Layout, Mem, Ptr, Struct, elemAt, memOf, memcpy, offOf, ptrTo, reallocOf, toInt16 } from '../../../runtime/c.ts';
import { SET_VARSIZE } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';

export class NODE extends Struct {
  left: NODE = null;
  right: NODE = null;
  valnode: QueryItem = null;
  $copy(s: any): void { this.left = s.left; this.right = s.right; this.valnode = s.valnode; }
  $clear(): void { this.left = null; this.right = null; this.valnode = null; }
  static at(p: NODE, i: number): NODE { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["left", 0, "ptr", 0], ["right", 8, "ptr", 0], ["valnode", 16, "ptr", 0]];
}

/** Internal state for plaintree and plainnode */
export class PLAINTREE extends Struct {
  ptr: QueryItem = null;
  /** allocated size of ptr */
  len: number = 0;
  /** number of elements in ptr */
  cur: number = 0;
  $copy(s: any): void { this.ptr = s.ptr; this.len = s.len; this.cur = s.cur; }
  $clear(): void { this.ptr = null; this.len = 0; this.cur = 0; }
  static at(p: PLAINTREE, i: number): PLAINTREE { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["ptr", 0, "ptr", 0], ["len", 8, "i32", 0], ["cur", 12, "i32", 0]];
}

/** For error reports. */
const $c = 'tsquery_cleanup.c';

/** make query tree from plain view of query */
export function maketree(in_: QueryItem): NODE {
  const node: NODE = new NODE();
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  node.valnode = in_;
  node.right = node.left = null;
  if (in_.type === QI_OPR) {
    node.right = maketree(QueryItem.at(in_, 1));
    if (in_.$m.getI8(in_.$o + 1 /* qoperator.oper */) !== OP_NOT) {
      node.left = maketree(QueryItem.at(in_, in_.$m.getU32(in_.$o + 4 /* qoperator.left */)));
    }
  }
  return node;
}

// Internal state for plaintree and plainnode

// allocated size of ptr

/** number of elements in ptr */
export function plainnode(state_: PLAINTREE, node: NODE): void {
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (state_.cur === state_.len) {
    state_.len = state_.len * 2;
    state_.ptr = reallocOf(state_.ptr, QueryItem, state_.len * QueryItem.$size);
  }
  memcpy(QueryItem.at(state_.ptr, state_.cur), node.valnode, QueryItem.$size);
  if (node.valnode.type === QI_VAL) {
    state_.cur++;
  } else if (node.valnode.qoperator.oper === OP_NOT) {
    QueryItem.at(state_.ptr, state_.cur).qoperator.left = 1;
    state_.cur++;
    plainnode(state_, node.right);
  } else {
    const cur: number = state_.cur;
    state_.cur++;
    plainnode(state_, node.right);
    QueryItem.at(state_.ptr, cur).qoperator.left = state_.cur - cur >>> 0;
    plainnode(state_, node.left);
  }
  pfree(node);
}

/** make plain view of tree from a NODE-tree representation */
export function plaintree(root: NODE, len: Arr<number>): QueryItem {
  const pl = new PLAINTREE();
  pl.cur = 0;
  pl.len = 16;
  if (root !== null && (root.valnode.type === QI_VAL || root.valnode.type === QI_OPR)) {
    pl.ptr = QueryItem.palloc(pl.len * QueryItem.$size);
    plainnode(pl, root);
  } else {
    pl.ptr = null;
  }
  len[0] = pl.cur;
  return pl.ptr;
}

export function freetree(node: NODE): void {
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (node === null) {
    return;
  }
  if (node.left) {
    freetree(node.left);
  }
  if (node.right) {
    freetree(node.right);
  }
  pfree(node);
}

/**
 * clean tree for ! operator.
 * It's useful for debug, but in
 * other case, such view is used with search in index.
 * Operator ! always return TRUE
 */
export function clean_NOT_intree(node: NODE): NODE {
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (node.valnode.type === QI_VAL) {
    return node;
  }
  if (node.valnode.qoperator.oper === OP_NOT) {
    freetree(node);
    return null;
  }
  // operator & or |
  if (node.valnode.qoperator.oper === OP_OR) {
    if ((node.left = clean_NOT_intree(node.left)) === null || (node.right = clean_NOT_intree(node.right)) === null) {
      freetree(node);
      return null;
    }
  } else {
    let res: NODE = node;
    node.left = clean_NOT_intree(node.left);
    node.right = clean_NOT_intree(node.right);
    if (node.left === null && node.right === null) {
      pfree(node);
      res = null;
    } else if (node.left === null) {
      res = node.right;
      pfree(node);
    } else if (node.right === null) {
      res = node.left;
      pfree(node);
    }
    return res;
  }
  return node;
}

export function clean_NOT(ptr: QueryItem, len: Arr<number>): QueryItem {
  const root: NODE = maketree(ptr);
  return plaintree(clean_NOT_intree(root), len);
}

/**
 * Remove QI_VALSTOP (stopword) nodes from query tree.
 *
 * Returns NULL if the query degenerates to nothing.  Input must not be NULL.
 *
 * When we remove a phrase operator due to removing one or both of its
 * arguments, we might need to adjust the distance of a parent phrase
 * operator.  For example, 'a' is a stopword, so:
 *   (b <-> a) <-> c  should become  b <2> c
 *   b <-> (a <-> c)  should become  b <2> c
 *   (b <-> (a <-> a)) <-> c  should become  b <3> c
 *   b <-> ((a <-> a) <-> c)  should become  b <3> c
 * To handle that, we define two output parameters:
 *   ladd: amount to add to a phrase distance to the left of this node
 *   radd: amount to add to a phrase distance to the right of this node
 * We need two outputs because we could need to bubble up adjustments to two
 * different parent phrase operators.  Consider
 *   w <-> (((a <-> x) <2> (y <3> a)) <-> z)
 * After we've removed the two a's and are considering the <2> node (which is
 * now just x <2> y), we have an ladd distance of 1 that needs to propagate
 * up to the topmost (leftmost) <->, and an radd distance of 3 that needs to
 * propagate to the rightmost <->, so that we'll end up with
 *   w <2> ((x <2> y) <4> z)
 * Near the bottom of the tree, we may have subtrees consisting only of
 * stopwords.  The distances of any phrase operators within such a subtree are
 * summed and propagated to both ladd and radd, since we don't know which side
 * of the lowest surviving phrase operator we are in.  The rule is that any
 * subtree that degenerates to NULL must return equal values of ladd and radd,
 * and the parent node dealing with it should incorporate only one of those.
 *
 * Currently, we only implement this adjustment for adjacent phrase operators.
 * Thus for example 'x <-> ((a <-> y) | z)' will become 'x <-> (y | z)', which
 * isn't ideal, but there is no way to represent the really desired semantics
 * without some redesign of the tsquery structure.  Certainly it would not be
 * any better to convert that to 'x <2> (y | z)'.  Since this is such a weird
 * corner case, let it go for now.  But we can fix it in cases where the
 * intervening non-phrase operator also gets removed, for example
 * '((x <-> a) | a) <-> y' will become 'x <2> y'.
 */
export function clean_stopword_intree(node: NODE, ladd: Arr<number>, radd: Arr<number>): NODE {
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  // default output parameters indicate no change in parent distance
  ladd[0] = radd[0] = 0;
  if (node.valnode.type === QI_VAL) {
    return node;
  } else if (node.valnode.type === QI_VALSTOP) {
    pfree(node);
    return null;
  }
  if (node.valnode.qoperator.oper === OP_NOT) {
    // NOT doesn't change pattern width, so just report child distances
    node.right = clean_stopword_intree(node.right, ladd, radd);
    if (node.right === null) {
      freetree(node);
      return null;
    }
  } else {
    let res: NODE = node;
    let isphrase: boolean = false;
    let ndistance: number = 0;
    const lladd = [0];
    const lradd = [0];
    const rladd = [0];
    const rradd = [0];
    // First, recurse
    node.left = clean_stopword_intree(node.left, lladd, lradd);
    node.right = clean_stopword_intree(node.right, rladd, rradd);
    // Check if current node is OP_PHRASE, get its distance
    isphrase = node.valnode.qoperator.oper === OP_PHRASE;
    ndistance = isphrase ? node.valnode.qoperator.distance : 0;
    if (node.left === null && node.right === null) {
      // When we collapse out a phrase node entirely, propagate its own
      // distance into both *ladd and *radd; it is the responsibility of
      // the parent node to count it only once.  Also, for a phrase
      // node, distances coming from children are summed and propagated
      // up to parent (we assume lladd == lradd and rladd == rradd, else
      // rule was broken at a lower level).  But if this isn't a phrase
      // node, take the larger of the two child distances; that
      // corresponds to what TS_execute will do in non-stopword cases.
      if (isphrase) {
        ladd[0] = radd[0] = lladd[0] + ndistance + rladd[0];
      } else {
        ladd[0] = radd[0] = lladd[0] > rladd[0] ? lladd[0] : rladd[0];
      }
      freetree(node);
      return null;
    } else if (node.left === null) {
      // Removing this operator and left subnode
      // lladd and lradd are equal/redundant, don't count both
      if (isphrase) {
        // operator's own distance must propagate to left
        ladd[0] = lladd[0] + ndistance + rladd[0];
        radd[0] = rradd[0];
      } else {
        // at non-phrase op, just forget the left subnode entirely
        ladd[0] = rladd[0];
        radd[0] = rradd[0];
      }
      res = node.right;
      pfree(node);
    } else if (node.right === null) {
      // Removing this operator and right subnode
      // rladd and rradd are equal/redundant, don't count both
      if (isphrase) {
        // operator's own distance must propagate to right
        ladd[0] = lladd[0];
        radd[0] = lradd[0] + ndistance + rradd[0];
      } else {
        // at non-phrase op, just forget the right subnode entirely
        ladd[0] = lladd[0];
        radd[0] = lradd[0];
      }
      res = node.left;
      pfree(node);
    } else if (isphrase) {
      // Absorb appropriate corrections at this level
      node.valnode.qoperator.distance = toInt16(node.valnode.qoperator.distance + (lradd[0] + rladd[0]));
      // Propagate up any unaccounted-for corrections
      ladd[0] = lladd[0];
      radd[0] = rradd[0];
    }
    // We're keeping a non-phrase operator, so ladd/radd remain 0
    return res;
  }
  return node;
}

/** Number of elements in query tree */
export function calcstrlen(node: NODE): number {
  let size: number = 0;
  if (node.valnode.type === QI_VAL) {
    size = (node.valnode.qoperand.length | 0) + 1;
  } else {
    size = calcstrlen(node.right);
    if (node.valnode.qoperator.oper !== OP_NOT) {
      size += calcstrlen(node.left);
    }
  }
  return size;
}

/** Remove QI_VALSTOP (stopword) nodes from TSQuery. */
export function cleanup_tsquery_stopwords(in_: TSQueryData, noisy: boolean): TSQueryData {
  let $tmp: Ptr;
  const len = [0];
  let lenstr: number = 0;
  let commonlen: number = 0;
  let i: number = 0;
  let root: NODE = null;
  const ladd = [0];
  const radd = [0];
  let out: TSQueryData = null;
  let items: QueryItem = null;
  let operands$: Mem = null, operands = 0;
  if (in_.size === 0) {
    return in_;
  }
  // eliminate stop words
  root = clean_stopword_intree(maketree(QueryItem.from(in_, 8)), ladd, radd);
  if (root === null) {
    if (noisy) {
      ereport(18, $c, 408, 'cleanup_tsquery_stopwords')?.(errmsg("text-search query contains only stop words or doesn't contain lexemes, ignored"));
    }
    out = TSQueryData.palloc(HDRSIZETQ);
    out.size = 0;
    SET_VARSIZE(out, HDRSIZETQ);
    return out;
  }
  // Build TSQuery from plain view
  lenstr = calcstrlen(root);
  items = plaintree(root, len);
  commonlen = 8 + len[0] * QueryItem.$size + lenstr | 0;
  out = TSQueryData.palloc(commonlen);
  SET_VARSIZE(out, commonlen);
  out.size = len[0];
  memcpy(QueryItem.from(out, 8), items, len[0] * QueryItem.$size);
  items = QueryItem.from(out, 8);
  operands$ = memOf($tmp = QueryItem.from(out, 8).$add(out.size * QueryItem.$size)), operands = offOf($tmp);
  for (i = 0; i < out.size; i++) {
    const op: QueryOperand = QueryOperand.of(QueryItem.at(items, i));
    if (op.type !== QI_VAL) {
      continue;
    }
    memcpy(ptrTo(operands$, operands), QueryItem.from(in_, 8).$add((in_.size * QueryItem.$size) + (op.distance | 0)), op.length);
    operands$.i8[operands + op.length] = 0 /* \x0 */;
    op.distance = operands - QueryItem.from(out, 8).$add(out.size * QueryItem.$size).$o >>> 0;
    operands += (op.length | 0) + 1;
  }
  return out;
}
