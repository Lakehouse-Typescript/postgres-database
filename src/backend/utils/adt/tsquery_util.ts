// tsquery_util.c
//   Utilities for tsquery datatype
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsquery_util.c
import { tsCompareString } from './tsvector_op.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { MAXSTRPOS, OP_AND, OP_NOT, OP_OR, OP_PHRASE, QI_OPR, QI_VAL, QueryItem, QueryOperand, QueryOperator, TSQueryData } from '../../../include/tsearch/ts_type.ts';
import { QTN_NEEDFREE, QTN_WORDFREE, QTNode } from '../../../include/tsearch/ts_utils.ts';
import { Arr, Layout, Ptr, Struct, copyAs, elemAt, memcpy, newArray, reallocArr, setPlain, subArr } from '../../../runtime/c.ts';
import { SET_VARSIZE } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';

export class QTN2QTState extends Struct {
  curitem: QueryItem = null;
  operand: Ptr = null;
  curoperand: Ptr = null;
  $copy(s: any): void { this.curitem = s.curitem; this.operand = s.operand; this.curoperand = s.curoperand; }
  $clear(): void { this.curitem = null; this.operand = null; this.curoperand = null; }
  static at(p: QTN2QTState, i: number): QTN2QTState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["curitem", 0, "ptr", 0], ["operand", 8, "ptr", 0], ["curoperand", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'tsquery_util.c';

/** Build QTNode tree for a tsquery given in QueryItem array format. */
export function QT2QTN(in_: QueryItem, operand: Ptr): QTNode {
  const node: QTNode = new QTNode();
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  node.valnode = in_;
  if (in_.type === QI_OPR) {
    node.child = newArray(2, null);
    node.child[0] = QT2QTN(QueryItem.at(in_, 1), operand);
    node.sign = node.child[0].sign;
    if (in_.$m.getI8(in_.$o + 1 /* qoperator.oper */) === OP_NOT) {
      node.nchild = 1;
    } else {
      node.nchild = 2;
      node.child[1] = QT2QTN(QueryItem.at(in_, in_.$m.getU32(in_.$o + 4 /* qoperator.left */)), operand);
      node.sign = (node.sign | node.child[1].sign) >>> 0;
    }
  } else if (operand) {
    node.word = operand.$add(in_.qoperand.distance | 0);
    node.sign = (1 << (in_.$m.getI32(in_.$o + 4 /* qoperand.valcrc */) >>> 0) % 32) >>> 0;
  }
  return node;
}

/**
 * Free a QTNode tree.
 *
 * Referenced "word" and "valnode" items are freed if marked as transient
 * by flags.
 */
export function QTNFree(in_: QTNode): void {
  if (in_ === null) {
    return;
  }
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (in_.valnode.type === QI_VAL && in_.word !== null && (in_.flags & QTN_WORDFREE) !== 0) {
    pfree(in_.word);
  }
  if (in_.valnode.type === QI_OPR) {
    let i: number = 0;
    for (i = 0; i < in_.nchild; i++) {
      QTNFree(in_.child[i]);
    }
  }
  if (in_.child) {
    pfree(in_.child);
  }
  if (in_.flags & QTN_NEEDFREE) {
    pfree(in_.valnode);
  }
  pfree(in_);
}

/**
 * Sort comparator for QTNodes.
 *
 * The sort order is somewhat arbitrary.
 */
export function QTNodeCompare(an: QTNode, bn: QTNode): number {
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (an.valnode.type !== bn.valnode.type) {
    return an.valnode.type > bn.valnode.type ? -1 : 1;
  }
  if (an.valnode.type === QI_OPR) {
    const ao: QueryOperator = an.valnode.qoperator;
    const bo: QueryOperator = bn.valnode.qoperator;
    if (ao.oper !== bo.oper) {
      return ao.oper > bo.oper ? -1 : 1;
    }
    if (an.nchild !== bn.nchild) {
      return an.nchild > bn.nchild ? -1 : 1;
    }
    {
      let i: number = 0;
      let res: number = 0;
      for (i = 0; i < an.nchild; i++) {
        if ((res = QTNodeCompare(an.child[i], bn.child[i])) !== 0) {
          return res;
        }
      }
    }
    if (ao.oper === OP_PHRASE && ao.distance !== bo.distance) {
      return ao.distance > bo.distance ? -1 : 1;
    }
    return 0;
  } else if (an.valnode.type === QI_VAL) {
    const ao: QueryOperand = an.valnode.qoperand;
    const bo: QueryOperand = bn.valnode.qoperand;
    if (ao.valcrc !== bo.valcrc) {
      return ao.valcrc > bo.valcrc ? -1 : 1;
    }
    return tsCompareString(an.word, ao.length | 0, bn.word, bo.length | 0, false);
  } else {
    throw elog(21, $c, 144, 'QTNodeCompare')("unrecognized QueryItem type: %d", an.valnode.type);
    return 0; // keep compiler quiet
  }
}

/** qsort comparator for QTNode pointers. */
export function cmpQTN(a: any, b: any): number {
  return QTNodeCompare(a[0], b[0]);
}

/**
 * Canonicalize a QTNode tree by sorting the children of AND/OR nodes
 * into an arbitrary but well-defined order.
 */
export function QTNSort(in_: QTNode): void {
  let i: number = 0;
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (in_.valnode.type !== QI_OPR) {
    return;
  }
  for (i = 0; i < in_.nchild; i++) {
    QTNSort(in_.child[i]);
  }
  if (in_.nchild > 1 && in_.valnode.qoperator.oper !== OP_PHRASE) {
    pg_qsort(in_.child, in_.nchild, 8, cmpQTN);
  }
}

/** Are two QTNode trees equal according to QTNodeCompare? */
export function QTNEq(a: QTNode, b: QTNode): boolean {
  const sign: number = (a.sign & b.sign) >>> 0;
  if (!(sign === a.sign && sign === b.sign)) {
    return false;
  }
  return QTNodeCompare(a, b) === 0;
}

/**
 * Remove unnecessary intermediate nodes. For example:
 *
 * OR      OR
 * a  OR  -> a b c
 *  b  c
 */
export function QTNTernary(in_: QTNode): void {
  let i: number = 0;
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (in_.valnode.type !== QI_OPR) {
    return;
  }
  for (i = 0; i < in_.nchild; i++) {
    QTNTernary(in_.child[i]);
  }
  // Only AND and OR are associative, so don't flatten other node types
  if (in_.valnode.qoperator.oper !== OP_AND && in_.valnode.qoperator.oper !== OP_OR) {
    return;
  }
  for (i = 0; i < in_.nchild; i++) {
    const cc: QTNode = in_.child[i];
    if (cc.valnode.type === QI_OPR && in_.valnode.qoperator.oper === cc.valnode.qoperator.oper) {
      const oldnchild: number = in_.nchild;
      in_.nchild += cc.nchild - 1;
      in_.child = reallocArr(in_.child, "ptr", 8 * in_.nchild);
      if (i + 1 !== oldnchild) {
        copyAs(subArr(subArr(in_.child, i), cc.nchild), "ptr", subArr(subArr(in_.child, i), 1), "ptr", (oldnchild - i - 1) * 8);
      }
      copyAs(subArr(in_.child, i), "ptr", cc.child, "ptr", cc.nchild * 8);
      i += cc.nchild - 1;
      if (cc.flags & QTN_NEEDFREE) {
        pfree(cc.valnode);
      }
      pfree(cc);
    }
  }
}

/**
 * Convert a tree to binary tree by inserting intermediate nodes.
 * (Opposite of QTNTernary)
 */
export function QTNBinary(in_: QTNode): void {
  let i: number = 0;
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (in_.valnode.type !== QI_OPR) {
    return;
  }
  for (i = 0; i < in_.nchild; i++) {
    QTNBinary(in_.child[i]);
  }
  while (in_.nchild > 2) {
    const nn: QTNode = new QTNode();
    nn.valnode = QueryItem.palloc();
    nn.child = newArray(2, null);
    nn.nchild = 2;
    nn.flags = QTN_NEEDFREE;
    nn.child[0] = in_.child[0];
    nn.child[1] = in_.child[1];
    nn.sign = (nn.child[0].sign | nn.child[1].sign) >>> 0;
    nn.valnode.type = in_.valnode.type;
    nn.valnode.qoperator.oper = in_.valnode.qoperator.oper;
    in_.child[0] = nn;
    in_.child[1] = in_.child[in_.nchild - 1];
    in_.nchild--;
  }
}

/**
 * Count the total length of operand strings in tree (including '\0'-
 * terminators) and the total number of nodes.
 * Caller must initialize *sumlen and *nnode to zeroes.
 */
export function cntsize(in_: QTNode, sumlen: Arr<number>, nnode: Arr<number>): void {
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  nnode[0] += 1;
  if (in_.valnode.type === QI_OPR) {
    let i: number = 0;
    for (i = 0; i < in_.nchild; i++) {
      cntsize(in_.child[i], sumlen, nnode);
    }
  } else {
    sumlen[0] += (in_.valnode.qoperand.length | 0) + 1;
  }
}

/**
 * Recursively convert a QTNode tree into flat tsquery format.
 * Caller must have allocated arrays of the correct size.
 */
export function fillQT(state_: QTN2QTState, in_: QTNode): void {
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  if (in_.valnode.type === QI_VAL) {
    let distance: number = 0;
    memcpy(state_.curitem, in_.valnode, QueryOperand.$size);
    memcpy(state_.curoperand, in_.word, in_.valnode.qoperand.length);
    distance = state_.curoperand.$o - state_.operand.$o;
    if (distance > MAXSTRPOS) {
      throw ereport(21, $c, 337, 'fillQT')(errcode(261), errmsg("tsquery is too large"));
    }
    state_.curitem.qoperand.distance = distance >>> 0;
    state_.curoperand.$put(in_.valnode.qoperand.length, 0 /* \x0 */);
    state_.curoperand = state_.curoperand.$add((in_.valnode.qoperand.length | 0) + 1);
    state_.curitem = QueryItem.at(state_.curitem, 1);
  } else {
    const curitem: QueryItem = state_.curitem;
    memcpy(state_.curitem, in_.valnode, QueryOperator.$size);
    state_.curitem = QueryItem.at(state_.curitem, 1);
    fillQT(state_, in_.child[0]);
    if (in_.nchild === 2) {
      curitem.$m.setU32(curitem.$o + 4 /* qoperator.left */, (state_.curitem.$o - curitem.$o) / 12 >>> 0);
      fillQT(state_, in_.child[1]);
    }
  }
}

/** Build flat tsquery from a QTNode tree. */
export function QTN2QT(in_: QTNode): TSQueryData {
  let out: TSQueryData = null;
  let len: number = 0;
  const sumlen = [0];
  const nnode = [0];
  cntsize(in_, sumlen, nnode);
  if (sumlen[0] > 1073741815 || nnode[0] > Math.trunc((1073741815 - sumlen[0]) / QueryItem.$size)) {
    throw ereport(21, $c, 381, 'QTN2QT')(errcode(261), errmsg("tsquery is too large"));
  }
  len = 8 + nnode[0] * QueryItem.$size + sumlen[0] | 0;
  out = TSQueryData.palloc(len);
  SET_VARSIZE(out, len);
  out.size = nnode[0] | 0;
  const state_ = new QTN2QTState();
  state_.curitem = QueryItem.from(out, 8);
  state_.operand = state_.curoperand = QueryItem.from(out, 8).$add(out.size * QueryItem.$size);
  fillQT(state_, in_);
  return out;
}

/**
 * Copy a QTNode tree.
 *
 * Modifiable copies of the words and valnodes are made, too.
 */
export function QTNCopy(in_: QTNode): QTNode {
  let out: QTNode = null;
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  out = new QTNode();
  out.$set(in_);
  out.valnode = QueryItem.palloc();
  setPlain(out.valnode, in_.valnode, 12);
  out.flags = (out.flags | QTN_NEEDFREE) >>> 0;
  if (in_.valnode.type === QI_VAL) {
    out.word = palloc((in_.valnode.qoperand.length | 0) + 1);
    memcpy(out.word, in_.word, in_.valnode.qoperand.length);
    out.word.$put(in_.valnode.qoperand.length, 0 /* \x0 */);
    out.flags = (out.flags | QTN_WORDFREE) >>> 0;
  } else {
    let i: number = 0;
    out.child = newArray(in_.nchild, null);
    for (i = 0; i < in_.nchild; i++) {
      out.child[i] = QTNCopy(in_.child[i]);
    }
  }
  return out;
}

/** Clear the specified flag bit(s) in all nodes of a QTNode tree. */
export function QTNClearFlags(in_: QTNode, flags: number): void {
  // since this function recurses, it could be driven to stack overflow.
  check_stack_depth();
  in_.flags = (in_.flags & ~flags >>> 0) >>> 0;
  if (in_.valnode.type !== QI_VAL) {
    let i: number = 0;
    for (i = 0; i < in_.nchild; i++) {
      QTNClearFlags(in_.child[i], flags);
    }
  }
}
