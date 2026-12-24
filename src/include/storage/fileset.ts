import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

/** A set of temporary files. */
export class FileSet extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** PID of the creating process */
  get creator_pid(): number { return this.$m.getI32(this.$o); }
  set creator_pid(v: number) { this.$m.setI32(this.$o, v); }
  /** per-PID identifier */
  get number(): number { return this.$m.getU32(this.$o + 4); }
  set number(v: number) { this.$m.setU32(this.$o + 4, v); }
  /** number of tablespaces to use */
  get ntablespaces(): number { return this.$m.getI32(this.$o + 8); }
  set ntablespaces(v: number) { this.$m.setI32(this.$o + 8, v); }
  tablespaces$at(i: number): Oid { return this.$m.getU32(this.$o + 12 + i * 4); }
  tablespaces$put(i: number, v: Oid): Oid { this.$m.setU32(this.$o + 12 + i * 4, v); return v; }
  get tablespaces(): Arr<Oid> { return arrIn(this.$m, this.$o + 12, "u32", 8) as any; }
  set tablespaces(v: Arr<Oid>) { setArr(this.tablespaces, v, 8); }
  static of(p: any): FileSet { return p === null || p.constructor === FileSet ? p : p.$m !== undefined ? new FileSet(p.$m, p.$o) : asView(FileSet, p); }
  static at(p: Ptr, i: number): FileSet { return new FileSet(p.$m, p.$o + i * 44); }
  static from(p: Ptr, n: number): FileSet { return new FileSet(p.$m, p.$o + n); }
  static alloc(n: number = 44): FileSet { const o = reserve(n); return new FileSet(reserved, o); }
  static palloc(n: number = 44): FileSet { const o = allocator.take(allocator.current(), n); return new FileSet(reserved, o); }
  static $size = 44;
}
