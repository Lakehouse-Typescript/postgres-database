import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export const XLOG_RELMAP_UPDATE = 0;
export const MinSizeOfRelmapUpdate = 12;

export class xl_relmap_update extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** database ID, or 0 for shared map */
  get dbid(): Oid { return this.$m.getU32(this.$o); }
  set dbid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** database's tablespace, or pg_global */
  get tsid(): Oid { return this.$m.getU32(this.$o + 4); }
  set tsid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** size of relmap data */
  get nbytes(): number { return this.$m.getI32(this.$o + 8); }
  set nbytes(v: number) { this.$m.setI32(this.$o + 8, v); }
  data$at(i: number): number { return this.$m.getI8(this.$o + 12 + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + 12 + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o + 12); }
  set data(v: Ptr) { setArr(this.data, v, -1); }
  static of(p: any): xl_relmap_update { return p === null || p.constructor === xl_relmap_update ? p : p.$m !== undefined ? new xl_relmap_update(p.$m, p.$o) : asView(xl_relmap_update, p); }
  static at(p: Ptr, i: number): xl_relmap_update { return new xl_relmap_update(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): xl_relmap_update { return new xl_relmap_update(p.$m, p.$o + n); }
  static alloc(n: number = 12): xl_relmap_update { const o = reserve(n); return new xl_relmap_update(reserved, o); }
  static palloc(n: number = 12): xl_relmap_update { const o = allocator.take(allocator.current(), n); return new xl_relmap_update(reserved, o); }
  static $size = 12;
}
