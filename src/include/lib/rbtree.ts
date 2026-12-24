import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { RBTree } from '../../backend/lib/rbtree.ts';

/** Available tree iteration orderings */

export const LeftRightWalk: number = 0;
export const RightLeftWalk: number = 1;
export type rbt_comparator = (a0: RBTNode, a1: RBTNode, a2: any) => number;
export type rbt_combiner = (a0: RBTNode, a1: RBTNode, a2: any) => void;
export type rbt_allocfunc = (a0: any) => RBTNode;
export type rbt_freefunc = (a0: RBTNode, a1: any) => void;
export type RBTOrderControl = number;

/**
 * RBTNode is intended to be used as the first field of a larger struct,
 * whose additional fields carry whatever payload data the caller needs
 * for a tree entry.  (The total size of that larger struct is passed to
 * rbt_create.)  RBTNode is declared here to support this usage, but
 * callers must treat it as an opaque struct.
 */
export class RBTNode extends Struct {
  /** node's current color, red or black */
  color: number = 0;
  /** left child, or RBTNIL if none */
  left: RBTNode = null;
  /** right child, or RBTNIL if none */
  right: RBTNode = null;
  /** parent, or NULL (not RBTNIL!) if none */
  parent: RBTNode = null;
  $copy(s: any): void { this.color = s.color; this.left = s.left; this.right = s.right; this.parent = s.parent; }
  $clear(): void { this.color = 0; this.left = null; this.right = null; this.parent = null; }
  static at(p: RBTNode, i: number): RBTNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["color", 0, "i8", 0], ["left", 8, "ptr", 0], ["right", 16, "ptr", 0], ["parent", 24, "ptr", 0]];
}

export class RBTreeIterator extends Struct {
  rbt: RBTree = null;
  iterate: (a0: RBTreeIterator) => RBTNode = null;
  last_visited: RBTNode = null;
  is_over: boolean = false;
  $copy(s: any): void { this.rbt = s.rbt; this.iterate = s.iterate; this.last_visited = s.last_visited; this.is_over = s.is_over; }
  $clear(): void { this.rbt = null; this.iterate = null; this.last_visited = null; this.is_over = false; }
  static at(p: RBTreeIterator, i: number): RBTreeIterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["rbt", 0, "ptr", 0], ["iterate", 8, "ptr", 0], ["last_visited", 16, "ptr", 0], ["is_over", 24, "bool", 0]];
}
