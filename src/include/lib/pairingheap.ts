import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, fieldBox, getPtr, refAt, reserve, reserved, setPtr } from '../../runtime/c.ts';
import type { Arr } from '../../runtime/c.ts';

export type pairingheap_comparator = (a0: pairingheap_node, a1: pairingheap_node, a2: any) => number;

/**
 * This represents an element stored in the heap. Embed this in a larger
 * struct containing the actual data you're storing.
 *
 * A node can have multiple children, which form a double-linked list.
 * first_child points to the node's first child, and the subsequent children
 * can be found by following the next_sibling pointers. The last child has
 * next_sibling == NULL. The prev_or_parent pointer points to the node's
 * previous sibling, or if the node is its parent's first child, to the
 * parent.
 */
export class pairingheap_node extends Struct {
  first_child$v: pairingheap_node = null;
  first_child$p: Arr<pairingheap_node> = null;
  get first_child(): pairingheap_node { const p = this.first_child$p; return p === null ? this.first_child$v : p[0]; }
  set first_child(v: pairingheap_node) { const p = this.first_child$p; if (p === null) this.first_child$v = v; else p[0] = v; }
  get first_child$(): Arr<pairingheap_node> { return (this.first_child$p ??= fieldBox(this.first_child$v, "ptr")); }
  next_sibling$v: pairingheap_node = null;
  next_sibling$p: Arr<pairingheap_node> = null;
  get next_sibling(): pairingheap_node { const p = this.next_sibling$p; return p === null ? this.next_sibling$v : p[0]; }
  set next_sibling(v: pairingheap_node) { const p = this.next_sibling$p; if (p === null) this.next_sibling$v = v; else p[0] = v; }
  get next_sibling$(): Arr<pairingheap_node> { return (this.next_sibling$p ??= fieldBox(this.next_sibling$v, "ptr")); }
  prev_or_parent: pairingheap_node = null;
  $copy(s: any): void { this.first_child = s.first_child; this.next_sibling = s.next_sibling; this.prev_or_parent = s.prev_or_parent; }
  $clear(): void { this.first_child = null; this.next_sibling = null; this.prev_or_parent = null; }
  static at(p: pairingheap_node, i: number): pairingheap_node { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["first_child", 0, "ptr", 0], ["next_sibling", 8, "ptr", 0], ["prev_or_parent", 16, "ptr", 0]];
}
export class pairingheap_node$V extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get first_child$(): any { return refAt(this, 0, "ptr"); }
  get first_child(): pairingheap_node { return getPtr(this.$m, this.$o, pairingheap_node$V) as any; }
  set first_child(v: pairingheap_node) { setPtr(this.$m, this.$o, v); }
  get next_sibling$(): any { return refAt(this, 8, "ptr"); }
  get next_sibling(): pairingheap_node { return getPtr(this.$m, this.$o + 8, pairingheap_node$V) as any; }
  set next_sibling(v: pairingheap_node) { setPtr(this.$m, this.$o + 8, v); }
  get prev_or_parent(): pairingheap_node { return getPtr(this.$m, this.$o + 16, pairingheap_node$V) as any; }
  set prev_or_parent(v: pairingheap_node) { setPtr(this.$m, this.$o + 16, v); }
  static of(p: any): pairingheap_node$V { return p === null || p.constructor === pairingheap_node$V ? p : p.$m !== undefined ? new pairingheap_node$V(p.$m, p.$o) : asView(pairingheap_node$V, p); }
  static at(p: Ptr, i: number): pairingheap_node$V { return new pairingheap_node$V(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): pairingheap_node$V { return new pairingheap_node$V(p.$m, p.$o + n); }
  static alloc(n: number = 24): pairingheap_node$V { const o = reserve(n); return new pairingheap_node$V(reserved, o); }
  static palloc(n: number = 24): pairingheap_node$V { const o = allocator.take(allocator.current(), n); return new pairingheap_node$V(reserved, o); }
  static $size = 24;
}

/**
 * A pairing heap.
 *
 * You can use pairingheap_allocate() to create a new palloc'd heap, or embed
 * this in a larger struct, set ph_compare and ph_arg directly and initialize
 * ph_root to NULL.
 */
export class pairingheap extends Struct {
  /** comparison function */
  ph_compare: pairingheap_comparator = null;
  /** opaque argument to ph_compare */
  ph_arg: any = null;
  /** current root of the heap */
  ph_root: pairingheap_node = null;
  $copy(s: any): void { this.ph_compare = s.ph_compare; this.ph_arg = s.ph_arg; this.ph_root = s.ph_root; }
  $clear(): void { this.ph_compare = null; this.ph_arg = null; this.ph_root = null; }
  static at(p: pairingheap, i: number): pairingheap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["ph_compare", 0, "ptr", 0], ["ph_arg", 8, "ptr", 0], ["ph_root", 16, "ptr", 0]];
}
export class pairingheap$V extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** comparison function */
  get ph_compare(): pairingheap_comparator { return getPtr(this.$m, this.$o, null) as any; }
  set ph_compare(v: pairingheap_comparator) { setPtr(this.$m, this.$o, v); }
  /** opaque argument to ph_compare */
  get ph_arg(): any { return getPtr(this.$m, this.$o + 8, null) as any; }
  set ph_arg(v: any) { setPtr(this.$m, this.$o + 8, v); }
  /** current root of the heap */
  get ph_root(): pairingheap_node { return getPtr(this.$m, this.$o + 16, pairingheap_node$V) as any; }
  set ph_root(v: pairingheap_node) { setPtr(this.$m, this.$o + 16, v); }
  static of(p: any): pairingheap$V { return p === null || p.constructor === pairingheap$V ? p : p.$m !== undefined ? new pairingheap$V(p.$m, p.$o) : asView(pairingheap$V, p); }
  static at(p: Ptr, i: number): pairingheap$V { return new pairingheap$V(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): pairingheap$V { return new pairingheap$V(p.$m, p.$o + n); }
  static alloc(n: number = 24): pairingheap$V { const o = reserve(n); return new pairingheap$V(reserved, o); }
  static palloc(n: number = 24): pairingheap$V { const o = allocator.take(allocator.current(), n); return new pairingheap$V(reserved, o); }
  static $size = 24;
}
