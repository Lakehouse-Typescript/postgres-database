import { RelFileLocator } from './relfilelocator.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

/**
 * Which set of functions to use to handle a given request.  The values of
 * the enumerators must match the indexes of the function table in sync.c.
 */

export const SYNC_HANDLER_MD: number = 0;
export const SYNC_HANDLER_CLOG: number = 1;
export const SYNC_HANDLER_COMMIT_TS: number = 2;
export const SYNC_HANDLER_MULTIXACT_OFFSET: number = 3;
export const SYNC_HANDLER_MULTIXACT_MEMBER: number = 4;
export const SYNC_HANDLER_NONE: number = 5;

/**
 * Type of sync request.  These are used to manage the set of pending
 * requests to call a sync handler's sync or unlink functions at the next
 * checkpoint.
 */

export const SYNC_REQUEST: number = 0;
export const SYNC_UNLINK_REQUEST: number = 1;
export const SYNC_FORGET_REQUEST: number = 2;
export const SYNC_FILTER_REQUEST: number = 3;
export type SyncRequestHandler = number;
export type SyncRequestType = number;

/**
 * A tag identifying a file.  Currently it has the members required for md.c's
 * usage, but sync.c has no knowledge of the internal structure, and it is
 * liable to change as required by future handlers.
 */
export class FileTag extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** SyncRequestHandler value, saving space */
  get handler(): number { return this.$m.getI16(this.$o); }
  set handler(v: number) { this.$m.setI16(this.$o, v); }
  /** ForkNumber, saving space */
  get forknum(): number { return this.$m.getI16(this.$o + 2); }
  set forknum(v: number) { this.$m.setI16(this.$o + 2, v); }
  get rlocator(): RelFileLocator { return new RelFileLocator(this.$m, this.$o + 4); }
  set rlocator(v: RelFileLocator) { this.rlocator.$set(v); }
  get segno(): bigint { return this.$m.getU64(this.$o + 16); }
  set segno(v: bigint) { this.$m.setU64(this.$o + 16, v); }
  static of(p: any): FileTag { return p === null || p.constructor === FileTag ? p : p.$m !== undefined ? new FileTag(p.$m, p.$o) : asView(FileTag, p); }
  static at(p: Ptr, i: number): FileTag { return new FileTag(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): FileTag { return new FileTag(p.$m, p.$o + n); }
  static alloc(n: number = 24): FileTag { const o = reserve(n); return new FileTag(reserved, o); }
  static palloc(n: number = 24): FileTag { const o = allocator.take(allocator.current(), n); return new FileTag(reserved, o); }
  static $size = 24;
}
