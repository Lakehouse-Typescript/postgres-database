import { Layout, Mem, Ptr, Struct, View, allocator, asView, bare, elemAt, getPtr, reserve, reserved, setPtr } from '../../runtime/c.ts';

/**
 * Node of a doubly linked list.
 *
 * Embed this in structs that need to be part of a doubly linked list.
 */
export class dlist_node extends Struct {
  prev: dlist_node = null;
  next: dlist_node = null;
  $copy(s: any): void { this.prev = s.prev; this.next = s.next; }
  $clear(): void { this.prev = null; this.next = null; }
  static at(p: dlist_node, i: number): dlist_node { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["prev", 0, "ptr", 0], ["next", 8, "ptr", 0]];
}
export class dlist_node$V extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get prev(): dlist_node { return getPtr(this.$m, this.$o, dlist_node$V) as any; }
  set prev(v: dlist_node) { setPtr(this.$m, this.$o, v); }
  get next(): dlist_node { return getPtr(this.$m, this.$o + 8, dlist_node$V) as any; }
  set next(v: dlist_node) { setPtr(this.$m, this.$o + 8, v); }
  static of(p: any): dlist_node$V { return p === null || p.constructor === dlist_node$V ? p : p.$m !== undefined ? new dlist_node$V(p.$m, p.$o) : asView(dlist_node$V, p); }
  static at(p: Ptr, i: number): dlist_node$V { return new dlist_node$V(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): dlist_node$V { return new dlist_node$V(p.$m, p.$o + n); }
  static alloc(n: number = 16): dlist_node$V { const o = reserve(n); return new dlist_node$V(reserved, o); }
  static palloc(n: number = 16): dlist_node$V { const o = allocator.take(allocator.current(), n); return new dlist_node$V(reserved, o); }
  static $size = 16;
}

/**
 * Head of a doubly linked list.
 *
 * Non-empty lists are internally circularly linked.  Circular lists have the
 * advantage of not needing any branches in the most common list manipulations.
 * An empty list can also be represented as a pair of NULL pointers, making
 * initialization easier.
 */
export class dlist_head extends bare(dlist_node) {
  constructor() { super(); this.prev = null; this.next = null; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: dlist_head, i: number): dlist_head { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [];
}
export class dlist_head$V extends bare(dlist_node$V) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }

  static of(p: any): dlist_head$V { return p === null || p.constructor === dlist_head$V ? p : p.$m !== undefined ? new dlist_head$V(p.$m, p.$o) : asView(dlist_head$V, p); }
  static at(p: Ptr, i: number): dlist_head$V { return new dlist_head$V(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): dlist_head$V { return new dlist_head$V(p.$m, p.$o + n); }
  static alloc(n: number = 16): dlist_head$V { const o = reserve(n); return new dlist_head$V(reserved, o); }
  static palloc(n: number = 16): dlist_head$V { const o = allocator.take(allocator.current(), n); return new dlist_head$V(reserved, o); }
  static $size = 16;
}

/**
 * Doubly linked list iterator type for dlist_head and dclist_head types.
 *
 * Used as state in dlist_foreach() and dlist_reverse_foreach() (and the
 * dclist variant thereof).
 *
 * To get the current element of the iteration use the 'cur' member.
 *
 * Iterations using this are *not* allowed to change the list while iterating!
 *
 * NB: We use an extra "end" field here to avoid multiple evaluations of
 * arguments in the dlist_foreach() and dclist_foreach() macros.
 */
export class dlist_iter extends Struct {
  /** current element */
  cur: dlist_node = null;
  /** last node we'll iterate to */
  end: dlist_node = null;
  $copy(s: any): void { this.cur = s.cur; this.end = s.end; }
  $clear(): void { this.cur = null; this.end = null; }
  static at(p: dlist_iter, i: number): dlist_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cur", 0, "ptr", 0], ["end", 8, "ptr", 0]];
}

/**
 * Doubly linked list iterator for both dlist_head and dclist_head types.
 * This iterator type allows some modifications while iterating.
 *
 * Used as state in dlist_foreach_modify() and dclist_foreach_modify().
 *
 * To get the current element of the iteration use the 'cur' member.
 *
 * Iterations using this are only allowed to change the list at the current
 * point of iteration. It is fine to delete the current node, but it is *not*
 * fine to insert or delete adjacent nodes.
 *
 * NB: We need a separate type for mutable iterations so that we can store
 * the 'next' node of the current node in case it gets deleted or modified.
 */
export class dlist_mutable_iter extends Struct {
  /** current element */
  cur: dlist_node = null;
  /** next node we'll iterate to */
  next: dlist_node = null;
  /** last node we'll iterate to */
  end: dlist_node = null;
  $copy(s: any): void { this.cur = s.cur; this.next = s.next; this.end = s.end; }
  $clear(): void { this.cur = null; this.next = null; this.end = null; }
  static at(p: dlist_mutable_iter, i: number): dlist_mutable_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["cur", 0, "ptr", 0], ["next", 8, "ptr", 0], ["end", 16, "ptr", 0]];
}

/**
 * Head of a doubly linked list with a count of the number of items
 *
 * This internally makes use of a dlist to implement the actual list.  When
 * items are added or removed from the list the count is updated to reflect
 * the current number of items in the list.
 */
export class dclist_head extends bare(dlist_head) {
  /** the number of items in the list */
  count: number = 0;
  constructor() { super(); this.prev = null; this.next = null; }
  $copy(s: any): void { super.$copy(s); this.count = s.count; }
  $clear(): void { super.$clear(); this.count = 0; }
  static at(p: dclist_head, i: number): dclist_head { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["count", 16, "u32", 0]];
}
export class dclist_head$V extends bare(dlist_head$V) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** the number of items in the list */
  get count(): number { return this.$m.getU32(this.$o + 16); }
  set count(v: number) { this.$m.setU32(this.$o + 16, v); }
  static of(p: any): dclist_head$V { return p === null || p.constructor === dclist_head$V ? p : p.$m !== undefined ? new dclist_head$V(p.$m, p.$o) : asView(dclist_head$V, p); }
  static at(p: Ptr, i: number): dclist_head$V { return new dclist_head$V(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): dclist_head$V { return new dclist_head$V(p.$m, p.$o + n); }
  static alloc(n: number = 24): dclist_head$V { const o = reserve(n); return new dclist_head$V(reserved, o); }
  static palloc(n: number = 24): dclist_head$V { const o = allocator.take(allocator.current(), n); return new dclist_head$V(reserved, o); }
  static $size = 24;
}

/**
 * Node of a singly linked list.
 *
 * Embed this in structs that need to be part of a singly linked list.
 */
export class slist_node extends Struct {
  next: slist_node = null;
  $copy(s: any): void { this.next = s.next; }
  $clear(): void { this.next = null; }
  static at(p: slist_node, i: number): slist_node { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["next", 0, "ptr", 0]];
}
export class slist_node$V extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get next(): slist_node { return getPtr(this.$m, this.$o, slist_node$V) as any; }
  set next(v: slist_node) { setPtr(this.$m, this.$o, v); }
  static of(p: any): slist_node$V { return p === null || p.constructor === slist_node$V ? p : p.$m !== undefined ? new slist_node$V(p.$m, p.$o) : asView(slist_node$V, p); }
  static at(p: Ptr, i: number): slist_node$V { return new slist_node$V(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): slist_node$V { return new slist_node$V(p.$m, p.$o + n); }
  static alloc(n: number = 8): slist_node$V { const o = reserve(n); return new slist_node$V(reserved, o); }
  static palloc(n: number = 8): slist_node$V { const o = allocator.take(allocator.current(), n); return new slist_node$V(reserved, o); }
  static $size = 8;
}

/**
 * Head of a singly linked list.
 *
 * Singly linked lists are not circularly linked, in contrast to doubly linked
 * lists; we just set head.next to NULL if empty.  This doesn't incur any
 * additional branches in the usual manipulations.
 */
export class slist_head extends bare(slist_node) {
  constructor() { super(); this.next = null; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: slist_head, i: number): slist_head { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [];
}
export class slist_head$V extends bare(slist_node$V) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }

  static of(p: any): slist_head$V { return p === null || p.constructor === slist_head$V ? p : p.$m !== undefined ? new slist_head$V(p.$m, p.$o) : asView(slist_head$V, p); }
  static at(p: Ptr, i: number): slist_head$V { return new slist_head$V(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): slist_head$V { return new slist_head$V(p.$m, p.$o + n); }
  static alloc(n: number = 8): slist_head$V { const o = reserve(n); return new slist_head$V(reserved, o); }
  static palloc(n: number = 8): slist_head$V { const o = allocator.take(allocator.current(), n); return new slist_head$V(reserved, o); }
  static $size = 8;
}

/**
 * Singly linked list iterator.
 *
 * Used as state in slist_foreach(). To get the current element of the
 * iteration use the 'cur' member.
 *
 * It's allowed to modify the list while iterating, with the exception of
 * deleting the iterator's current node; deletion of that node requires
 * care if the iteration is to be continued afterward.  (Doing so and also
 * deleting or inserting adjacent list elements might misbehave; also, if
 * the user frees the current node's storage, continuing the iteration is
 * not safe.)
 *
 * NB: this wouldn't really need to be an extra struct, we could use an
 * slist_node * directly. We prefer a separate type for consistency.
 */
export class slist_iter extends Struct {
  cur: slist_node = null;
  $copy(s: any): void { this.cur = s.cur; }
  $clear(): void { this.cur = null; }
  static at(p: slist_iter, i: number): slist_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["cur", 0, "ptr", 0]];
}

/**
 * Singly linked list iterator allowing some modifications while iterating.
 *
 * Used as state in slist_foreach_modify(). To get the current element of the
 * iteration use the 'cur' member.
 *
 * The only list modification allowed while iterating is to remove the current
 * node via slist_delete_current() (*not* slist_delete()).  Insertion or
 * deletion of nodes adjacent to the current node would misbehave.
 */
export class slist_mutable_iter extends Struct {
  /** current element */
  cur: slist_node = null;
  /** next node we'll iterate to */
  next: slist_node = null;
  /** prev node, for deletions */
  prev: slist_node = null;
  $copy(s: any): void { this.cur = s.cur; this.next = s.next; this.prev = s.prev; }
  $clear(): void { this.cur = null; this.next = null; this.prev = null; }
  static at(p: slist_mutable_iter, i: number): slist_mutable_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["cur", 0, "ptr", 0], ["next", 8, "ptr", 0], ["prev", 16, "ptr", 0]];
}
