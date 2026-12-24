import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';

export const SlotsPerFSMPage = 4069;
export const NonLeafNodesPerPage = 4095;
export const NodesPerPage = 8164;
export const LeafNodesPerPage = 4069;

/**
 * Structure of a FSM page. See src/backend/storage/freespace/README for
 * details.
 */
export class FSMPageData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get fp_next_slot(): number { return this.$m.getI32(this.$o); }
  set fp_next_slot(v: number) { this.$m.setI32(this.$o, v); }
  fp_nodes$at(i: number): number { return this.$m.getU8(this.$o + 4 + i); }
  fp_nodes$put(i: number, v: number): number { this.$m.setU8(this.$o + 4 + i, v); return v; }
  get fp_nodes(): Ptr { return new Ptr(this.$m, this.$o + 4); }
  set fp_nodes(v: Ptr) { setArr(this.fp_nodes, v, -1); }
  static of(p: any): FSMPageData { return p === null || p.constructor === FSMPageData ? p : p.$m !== undefined ? new FSMPageData(p.$m, p.$o) : asView(FSMPageData, p); }
  static at(p: Ptr, i: number): FSMPageData { return new FSMPageData(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): FSMPageData { return new FSMPageData(p.$m, p.$o + n); }
  static alloc(n: number = 4): FSMPageData { const o = reserve(n); return new FSMPageData(reserved, o); }
  static palloc(n: number = 4): FSMPageData { const o = allocator.take(allocator.current(), n); return new FSMPageData(reserved, o); }
  static $size = 4;
}
