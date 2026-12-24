import { FileSet } from './fileset.ts';
import { Mem, Ptr, allocator, asView, bare, reserve, reserved } from '../../runtime/c.ts';
import type { slock_t } from './s_lock.ts';

/** A set of temporary files that can be shared by multiple backends. */
export class SharedFileSet extends bare(FileSet) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** mutex protecting the reference count */
  get mutex(): slock_t { return this.$m.getI32(this.$o + 44); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 44, v); }
  /** number of attached backends */
  get refcnt(): number { return this.$m.getI32(this.$o + 48); }
  set refcnt(v: number) { this.$m.setI32(this.$o + 48, v); }
  static of(p: any): SharedFileSet { return p === null || p.constructor === SharedFileSet ? p : p.$m !== undefined ? new SharedFileSet(p.$m, p.$o) : asView(SharedFileSet, p); }
  static at(p: Ptr, i: number): SharedFileSet { return new SharedFileSet(p.$m, p.$o + i * 52); }
  static from(p: Ptr, n: number): SharedFileSet { return new SharedFileSet(p.$m, p.$o + n); }
  static alloc(n: number = 52): SharedFileSet { const o = reserve(n); return new SharedFileSet(reserved, o); }
  static palloc(n: number = 52): SharedFileSet { const o = allocator.take(allocator.current(), n); return new SharedFileSet(reserved, o); }
  static $size = 52;
}
