import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { SubTransactionId } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';
import type { SnapshotData } from '../utils/snapshot.ts';

export const LOBLKSIZE = 2048;
export const IFS_RDLOCK = 1;
export const IFS_WRLOCK = 2;
export const MAX_LARGE_OBJECT_SIZE = 4398046509056;

/**
 * Data about a currently-open large object.
 *
 * id is the logical OID of the large object
 * snapshot is the snapshot to use for read/write operations
 * subid is the subtransaction that opened the desc (or currently owns it)
 * offset is the current seek offset within the LO
 * flags contains some flag bits
 *
 * NOTE: as of v11, permission checks are made when the large object is
 * opened; therefore IFS_RDLOCK/IFS_WRLOCK indicate that read or write mode
 * has been requested *and* the corresponding permission has been checked.
 *
 * NOTE: before 7.1, we also had to store references to the separate table
 * and index of a specific large object.  Now they all live in pg_largeobject
 * and are accessed via a common relation descriptor.
 */
export class LargeObjectDesc extends Struct {
  /** LO's identifier */
  id: Oid = 0;
  /** snapshot to use */
  snapshot: SnapshotData = null;
  /** owning subtransaction ID */
  subid: SubTransactionId = 0;
  /** current seek pointer */
  offset: bigint = 0n;
  /** see flag bits below */
  flags: number = 0;
  $copy(s: any): void { this.id = s.id; this.snapshot = s.snapshot; this.subid = s.subid; this.offset = s.offset; this.flags = s.flags; }
  $clear(): void { this.id = 0; this.snapshot = null; this.subid = 0; this.offset = 0n; this.flags = 0; }
  static at(p: LargeObjectDesc, i: number): LargeObjectDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["id", 0, "u32", 0], ["snapshot", 8, "ptr", 0], ["subid", 16, "u32", 0], ["offset", 24, "u64", 0], ["flags", 32, "i32", 0]];
}
