import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

export const USER_LOCKMETHOD = 2;
export const DEFAULT_LOCKMETHOD = 1;
export const LOCKTAG_LAST_TYPE = 11;

/**
 * LOCKTAG is the key information needed to look up a LOCK item in the
 * lock hashtable.  A LOCKTAG value uniquely identifies a lockable object.
 *
 * The LockTagType enum defines the different kinds of objects we can lock.
 * We can handle up to 256 different LockTagTypes.
 */

export const LOCKTAG_RELATION: number = 0;
export const LOCKTAG_RELATION_EXTEND: number = 1;
export const LOCKTAG_DATABASE_FROZEN_IDS: number = 2;
export const LOCKTAG_PAGE: number = 3;
export const LOCKTAG_TUPLE: number = 4;
export const LOCKTAG_TRANSACTION: number = 5;
export const LOCKTAG_VIRTUALTRANSACTION: number = 6;
export const LOCKTAG_SPECULATIVE_TOKEN: number = 7;
export const LOCKTAG_OBJECT: number = 8;
export const LOCKTAG_USERLOCK: number = 9;
export const LOCKTAG_ADVISORY: number = 10;
export const LOCKTAG_APPLY_TRANSACTION: number = 11;
export type LOCKMETHODID = number;
export type LockTagType = number;

/**
 * The LOCKTAG struct is defined with malice aforethought to fit into 16
 * bytes with no padding.  Note that this would need adjustment if we were
 * to widen Oid, BlockNumber, or TransactionId to more than 32 bits.
 *
 * We include lockmethodid in the locktag so that a single hash table in
 * shared memory can store locks of different lockmethods.
 */
export class LOCKTAG extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** a 32-bit ID field */
  get locktag_field1(): number { return this.$m.getU32(this.$o); }
  set locktag_field1(v: number) { this.$m.setU32(this.$o, v); }
  /** a 32-bit ID field */
  get locktag_field2(): number { return this.$m.getU32(this.$o + 4); }
  set locktag_field2(v: number) { this.$m.setU32(this.$o + 4, v); }
  /** a 32-bit ID field */
  get locktag_field3(): number { return this.$m.getU32(this.$o + 8); }
  set locktag_field3(v: number) { this.$m.setU32(this.$o + 8, v); }
  /** a 16-bit ID field */
  get locktag_field4(): number { return this.$m.getU16(this.$o + 12); }
  set locktag_field4(v: number) { this.$m.setU16(this.$o + 12, v); }
  /** see enum LockTagType */
  get locktag_type(): number { return this.$m.getU8(this.$o + 14); }
  set locktag_type(v: number) { this.$m.setU8(this.$o + 14, v); }
  /** lockmethod indicator */
  get locktag_lockmethodid(): number { return this.$m.getU8(this.$o + 15); }
  set locktag_lockmethodid(v: number) { this.$m.setU8(this.$o + 15, v); }
  static of(p: any): LOCKTAG { return p === null || p.constructor === LOCKTAG ? p : p.$m !== undefined ? new LOCKTAG(p.$m, p.$o) : asView(LOCKTAG, p); }
  static at(p: Ptr, i: number): LOCKTAG { return new LOCKTAG(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): LOCKTAG { return new LOCKTAG(p.$m, p.$o + n); }
  static alloc(n: number = 16): LOCKTAG { const o = reserve(n); return new LOCKTAG(reserved, o); }
  static palloc(n: number = 16): LOCKTAG { const o = allocator.take(allocator.current(), n); return new LOCKTAG(reserved, o); }
  static $size = 16;
}
