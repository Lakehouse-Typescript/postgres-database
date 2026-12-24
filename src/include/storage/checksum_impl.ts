import { PageHeaderData } from './bufpage.ts';
import { Arr, Mem, Ptr, View, allocator, arrOfArr, asView, reserve, reserved, setArr } from '../../runtime/c.ts';

export const N_SUMS = 32;

/** Use a union so that this code is valid under strict aliasing */
export class PGChecksummablePage extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get phdr(): PageHeaderData { return new PageHeaderData(this.$m, this.$o); }
  set phdr(v: PageHeaderData) { this.phdr.$set(v); }
  data$at(i: number, j: number): number { return this.$m.getU32(this.$o + (i * 32 + j) * 4); }
  data$put(i: number, j: number, v: number): number { this.$m.setU32(this.$o + (i * 32 + j) * 4, v); return v; }
  get data(): Arr<Arr<number>> { return arrOfArr(this, 0, [64,32], "u32") as any; }
  set data(v: Arr<Arr<number>>) { setArr(this.data, v, 64); }
  static of(p: any): PGChecksummablePage { return p === null || p.constructor === PGChecksummablePage ? p : p.$m !== undefined ? new PGChecksummablePage(p.$m, p.$o) : asView(PGChecksummablePage, p); }
  static at(p: Ptr, i: number): PGChecksummablePage { return new PGChecksummablePage(p.$m, p.$o + i * 8192); }
  static from(p: Ptr, n: number): PGChecksummablePage { return new PGChecksummablePage(p.$m, p.$o + n); }
  static alloc(n: number = 8192): PGChecksummablePage { const o = reserve(n); return new PGChecksummablePage(reserved, o); }
  static palloc(n: number = 8192): PGChecksummablePage { const o = allocator.take(allocator.current(), n); return new PGChecksummablePage(reserved, o); }
  static $size = 8192;
}
