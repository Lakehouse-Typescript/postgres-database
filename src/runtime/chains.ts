// The buckets of a hash join that is not shared. Tuples lie in blocks, as in C,
// and have a number: the block (a chunk), and the place in it counted in 8 bytes. A chain
// is made of these numbers, 4 bytes at the start of each tuple.
import type { Mem, Ptr } from './c.ts';
import { HASH_CHUNK_HEADER_SIZE } from '../include/executor/hashjoin.ts';
import { ereport } from './error.ts';
import { errcode, errmsg } from '../backend/utils/error/elog.ts';
import { ERRCODE_PROGRAM_LIMIT_EXCEEDED } from '../include/utils/errcodes.ts';

const PLACES = 4096;

export class TupleChains {
  /** The first tuple of each bucket, 0 for none. */
  heads: Int32Array;
  /** Where the tuples of a block start. Block 0 stays empty. */
  mems: Mem[] = [null!];
  starts: number[] = [0];
  /** Number of the tuple that was placed last. */
  last = 0;
  constructor(buckets: number) { this.heads = new Int32Array(buckets); }
  /** Empties the buckets and makes it that many. The tuples keep their numbers. */
  empty(buckets: number): void { if (buckets === this.heads.length) this.heads.fill(0); else this.heads = new Int32Array(buckets); }
  /** Forgets all blocks. */
  forget(): void { this.mems = [null!]; this.starts = [0]; }
  /** The number of a chunk of tuples that was added. */
  static numberOf(chunk: Ptr): number { return chunk.$m.dv.getInt32(chunk.$o + 4, true); }
  /** Adds a chunk, and writes its number into the gap behind the count of its tuples. */
  number(chunk: Ptr): number {
    const n = this.mems.length;
    if (n * PLACES >= 2 ** 32) ereport(21)!(errcode(ERRCODE_PROGRAM_LIMIT_EXCEEDED), errmsg('hash table is too large'));
    this.mems.push(chunk.$m); this.starts.push(chunk.$o + HASH_CHUNK_HEADER_SIZE); chunk.$m.dv.setInt32(chunk.$o + 4, n, true); return n;
  }
  /** Puts the tuple with this number in front of the others of a bucket. */
  add(bucket: number, id: number): void {
    const b = id >>> 12, h = this.heads; this.mems[b].dv.setInt32(this.starts[b] + (id & (PLACES - 1)) * 8, h[bucket], true); h[bucket] = id;
  }
}
