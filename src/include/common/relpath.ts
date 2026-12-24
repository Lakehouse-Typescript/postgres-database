import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';

export const InvalidRelFileNumber = 0;
export const MAX_FORKNUM = 3;
export const OIDCHARS = 10;
export const FORKNAMECHARS = 4;
export const PROCNUMBER_CHARS = 6;
export const REL_PATH_STR_MAXLEN = 71;

/**
 * Stuff for fork names.
 *
 * The physical storage of a relation consists of one or more forks.
 * The main fork is always created, but in addition to that there can be
 * additional forks for storing various metadata. ForkNumber is used when
 * we need to refer to a specific fork in a relation.
 */

export const InvalidForkNumber: number = -1;
export const MAIN_FORKNUM: number = 0;
export const FSM_FORKNUM: number = 1;
export const VISIBILITYMAP_FORKNUM: number = 2;
export const INIT_FORKNUM: number = 3;
export type ForkNumber = number;
export type RelFileNumber = number;

/**
 * String of the exact length required to represent a relation path. We return
 * this struct, instead of char[REL_PATH_STR_MAXLEN + 1], as the pointer would
 * decay to a plain char * too easily, possibly preventing the compiler from
 * detecting invalid references to the on-stack return value of
 * GetRelationPath().
 */
export class RelPathStr extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  str$at(i: number): number { return this.$m.getI8(this.$o + i); }
  str$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get str(): Ptr { return new Ptr(this.$m, this.$o); }
  set str(v: Ptr) { setArr(this.str, v, 72); }
  static of(p: any): RelPathStr { return p === null || p.constructor === RelPathStr ? p : p.$m !== undefined ? new RelPathStr(p.$m, p.$o) : asView(RelPathStr, p); }
  static at(p: Ptr, i: number): RelPathStr { return new RelPathStr(p.$m, p.$o + i * 72); }
  static from(p: Ptr, n: number): RelPathStr { return new RelPathStr(p.$m, p.$o + n); }
  static alloc(n: number = 72): RelPathStr { const o = reserve(n); return new RelPathStr(reserved, o); }
  static palloc(n: number = 72): RelPathStr { const o = allocator.take(allocator.current(), n); return new RelPathStr(reserved, o); }
  static $size = 72;
}
