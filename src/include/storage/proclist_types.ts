import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { ProcNumber } from './procnumber.ts';

/**
 * A node in a doubly-linked list of processes.  The link fields contain
 * the 0-based PGPROC indexes of the next and previous process, or
 * INVALID_PROC_NUMBER in the next-link of the last node and the prev-link
 * of the first node.  A node that is currently not in any list
 * should have next == prev == 0; this is not a possible state for a node
 * that is in a list, because we disallow circularity.
 */
export class proclist_node extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** pgprocno of the next PGPROC */
  get next(): ProcNumber { return this.$m.getI32(this.$o); }
  set next(v: ProcNumber) { this.$m.setI32(this.$o, v); }
  /** pgprocno of the prev PGPROC */
  get prev(): ProcNumber { return this.$m.getI32(this.$o + 4); }
  set prev(v: ProcNumber) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): proclist_node { return p === null || p.constructor === proclist_node ? p : p.$m !== undefined ? new proclist_node(p.$m, p.$o) : asView(proclist_node, p); }
  static at(p: Ptr, i: number): proclist_node { return new proclist_node(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): proclist_node { return new proclist_node(p.$m, p.$o + n); }
  static alloc(n: number = 8): proclist_node { const o = reserve(n); return new proclist_node(reserved, o); }
  static palloc(n: number = 8): proclist_node { const o = allocator.take(allocator.current(), n); return new proclist_node(reserved, o); }
  static $size = 8;
}

/**
 * Header of a doubly-linked list of PGPROCs, identified by pgprocno.
 * An empty list is represented by head == tail == INVALID_PROC_NUMBER.
 */
export class proclist_head extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** pgprocno of the head PGPROC */
  get head(): ProcNumber { return this.$m.getI32(this.$o); }
  set head(v: ProcNumber) { this.$m.setI32(this.$o, v); }
  /** pgprocno of the tail PGPROC */
  get tail(): ProcNumber { return this.$m.getI32(this.$o + 4); }
  set tail(v: ProcNumber) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): proclist_head { return p === null || p.constructor === proclist_head ? p : p.$m !== undefined ? new proclist_head(p.$m, p.$o) : asView(proclist_head, p); }
  static at(p: Ptr, i: number): proclist_head { return new proclist_head(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): proclist_head { return new proclist_head(p.$m, p.$o + n); }
  static alloc(n: number = 8): proclist_head { const o = reserve(n); return new proclist_head(reserved, o); }
  static palloc(n: number = 8): proclist_head { const o = allocator.take(allocator.current(), n); return new proclist_head(reserved, o); }
  static $size = 8;
}

/** List iterator allowing some modifications while iterating. */
export class proclist_mutable_iter extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** pgprocno of the current PGPROC */
  get cur(): ProcNumber { return this.$m.getI32(this.$o); }
  set cur(v: ProcNumber) { this.$m.setI32(this.$o, v); }
  /** pgprocno of the next PGPROC */
  get next(): ProcNumber { return this.$m.getI32(this.$o + 4); }
  set next(v: ProcNumber) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): proclist_mutable_iter { return p === null || p.constructor === proclist_mutable_iter ? p : p.$m !== undefined ? new proclist_mutable_iter(p.$m, p.$o) : asView(proclist_mutable_iter, p); }
  static at(p: Ptr, i: number): proclist_mutable_iter { return new proclist_mutable_iter(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): proclist_mutable_iter { return new proclist_mutable_iter(p.$m, p.$o + n); }
  static alloc(n: number = 8): proclist_mutable_iter { const o = reserve(n); return new proclist_mutable_iter(reserved, o); }
  static palloc(n: number = 8): proclist_mutable_iter { const o = allocator.take(allocator.current(), n); return new proclist_mutable_iter(reserved, o); }
  static $size = 8;
}
