import { RelFileLocator } from '../storage/relfilelocator.ts';
import { Mem, Ptr, View, allocator, asView, bare, reserve, reserved } from '../../runtime/c.ts';

export const XLOG_SEQ_LOG = 0;
export const SEQ_MAGIC = 5911;

export class sequence_magic extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get magic(): number { return this.$m.getU32(this.$o); }
  set magic(v: number) { this.$m.setU32(this.$o, v); }
  static of(p: any): sequence_magic { return p === null || p.constructor === sequence_magic ? p : p.$m !== undefined ? new sequence_magic(p.$m, p.$o) : asView(sequence_magic, p); }
  static at(p: Ptr, i: number): sequence_magic { return new sequence_magic(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): sequence_magic { return new sequence_magic(p.$m, p.$o + n); }
  static alloc(n: number = 4): sequence_magic { const o = reserve(n); return new sequence_magic(reserved, o); }
  static palloc(n: number = 4): sequence_magic { const o = allocator.take(allocator.current(), n); return new sequence_magic(reserved, o); }
  static $size = 4;
}

/** Sequence WAL record */
export class xl_seq_rec extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }

  static of(p: any): xl_seq_rec { return p === null || p.constructor === xl_seq_rec ? p : p.$m !== undefined ? new xl_seq_rec(p.$m, p.$o) : asView(xl_seq_rec, p); }
  static at(p: Ptr, i: number): xl_seq_rec { return new xl_seq_rec(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): xl_seq_rec { return new xl_seq_rec(p.$m, p.$o + n); }
  static alloc(n: number = 12): xl_seq_rec { const o = reserve(n); return new xl_seq_rec(reserved, o); }
  static palloc(n: number = 12): xl_seq_rec { const o = allocator.take(allocator.current(), n); return new xl_seq_rec(reserved, o); }
  static $size = 12;
}
