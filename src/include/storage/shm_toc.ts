import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

/**
 * Tools for estimating how large a chunk of shared memory will be needed
 * to store a TOC and its dependent objects.  Note: we don't really support
 * large numbers of keys, but it's convenient to declare number_of_keys
 * as a Size anyway.
 */
export class shm_toc_estimator extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get space_for_chunks(): number { return this.$m.getUn64(this.$o); }
  set space_for_chunks(v: number) { this.$m.setUn64(this.$o, v); }
  get number_of_keys(): number { return this.$m.getUn64(this.$o + 8); }
  set number_of_keys(v: number) { this.$m.setUn64(this.$o + 8, v); }
  static of(p: any): shm_toc_estimator { return p === null || p.constructor === shm_toc_estimator ? p : p.$m !== undefined ? new shm_toc_estimator(p.$m, p.$o) : asView(shm_toc_estimator, p); }
  static at(p: Ptr, i: number): shm_toc_estimator { return new shm_toc_estimator(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): shm_toc_estimator { return new shm_toc_estimator(p.$m, p.$o + n); }
  static alloc(n: number = 16): shm_toc_estimator { const o = reserve(n); return new shm_toc_estimator(reserved, o); }
  static palloc(n: number = 16): shm_toc_estimator { const o = allocator.take(allocator.current(), n); return new shm_toc_estimator(reserved, o); }
  static $size = 16;
}
