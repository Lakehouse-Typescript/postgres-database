import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

/**
 * The approach tuplesort.c takes to parallel external sorts is that workers,
 * whose state is almost the same as independent serial sorts, are made to
 * produce a final materialized tape of sorted output in all cases.  This is
 * frozen, just like any case requiring a final materialized tape.  However,
 * there is one difference, which is that freezing will also export an
 * underlying shared fileset BufFile for sharing.  Freezing produces TapeShare
 * metadata for the worker when this happens, which is passed along through
 * shared memory to leader.
 *
 * The leader process can then pass an array of TapeShare metadata (one per
 * worker participant) to LogicalTapeSetCreate(), alongside a handle to a
 * shared fileset, which is sufficient to construct a new logical tapeset that
 * consists of each of the tapes materialized by workers.
 *
 * Note that while logtape.c does create an empty leader tape at the end of the
 * tapeset in the leader case, it can never be written to due to a restriction
 * in the shared buffile infrastructure.
 */
export class TapeShare extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get firstblocknumber(): bigint { return this.$m.getI64(this.$o); }
  set firstblocknumber(v: bigint) { this.$m.setI64(this.$o, v); }
  static of(p: any): TapeShare { return p === null || p.constructor === TapeShare ? p : p.$m !== undefined ? new TapeShare(p.$m, p.$o) : asView(TapeShare, p); }
  static at(p: Ptr, i: number): TapeShare { return new TapeShare(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): TapeShare { return new TapeShare(p.$m, p.$o + n); }
  static alloc(n: number = 8): TapeShare { const o = reserve(n); return new TapeShare(reserved, o); }
  static palloc(n: number = 8): TapeShare { const o = allocator.take(allocator.current(), n); return new TapeShare(reserved, o); }
  static $size = 8;
}
