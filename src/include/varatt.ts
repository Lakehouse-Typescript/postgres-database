import { ExpandedObjectHeader } from './utils/expandeddatum.ts';
import { Mem, Ptr, View, allocator, asView, getPtr, reserve, reserved, setPtr } from '../runtime/c.ts';
import type { Oid } from './postgres_ext.ts';

export const VARHDRSZ_EXTERNAL = 2;
export const VARHDRSZ_SHORT = 1;
export const VARLENA_EXTSIZE_MASK = 1073741823;
export const VARLENA_EXTSIZE_BITS = 30;
export const VARATT_SHORT_MAX = 127;
export const VARHDRSZ_COMPRESSED = 8;

/**
 * Type tag for the various sorts of "TOAST pointer" datums.  The peculiar
 * value for VARTAG_ONDISK comes from a requirement for on-disk compatibility
 * with a previous notion that the tag field was the pointer datum's length.
 */

export const VARTAG_INDIRECT: number = 1;
export const VARTAG_EXPANDED_RO: number = 2;
export const VARTAG_EXPANDED_RW: number = 3;
export const VARTAG_ONDISK: number = 18;
export type vartag_external = number;

/**
 * varatt_external is a traditional "TOAST pointer", that is, the
 * information needed to fetch a Datum stored out-of-line in a TOAST table.
 * The data is compressed if and only if the external size stored in
 * va_extinfo is less than va_rawsize - VARHDRSZ.
 *
 * This struct must not contain any padding, because we sometimes compare
 * these pointers using memcmp.
 *
 * Note that this information is stored unaligned within actual tuples, so
 * you need to memcpy from the tuple into a local struct variable before
 * you can look at these fields!  (The reason we use memcmp is to avoid
 * having to do that just to detect equality of two TOAST pointers...)
 */
export class varatt_external extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Original data size (includes header) */
  get va_rawsize(): number { return this.$m.getI32(this.$o); }
  set va_rawsize(v: number) { this.$m.setI32(this.$o, v); }
  get va_extinfo(): number { return this.$m.getU32(this.$o + 4); }
  set va_extinfo(v: number) { this.$m.setU32(this.$o + 4, v); }
  /** Unique ID of value within TOAST table */
  get va_valueid(): Oid { return this.$m.getU32(this.$o + 8); }
  set va_valueid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  /** RelID of TOAST table containing it */
  get va_toastrelid(): Oid { return this.$m.getU32(this.$o + 12); }
  set va_toastrelid(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  static of(p: any): varatt_external { return p === null || p.constructor === varatt_external ? p : p.$m !== undefined ? new varatt_external(p.$m, p.$o) : asView(varatt_external, p); }
  static at(p: Ptr, i: number): varatt_external { return new varatt_external(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): varatt_external { return new varatt_external(p.$m, p.$o + n); }
  static alloc(n: number = 16): varatt_external { const o = reserve(n); return new varatt_external(reserved, o); }
  static palloc(n: number = 16): varatt_external { const o = allocator.take(allocator.current(), n); return new varatt_external(reserved, o); }
  static $size = 16;
}

/**
 * varatt_indirect is a "TOAST pointer" representing an out-of-line
 * Datum that's stored in memory, not in an external toast relation.
 * The creator of such a Datum is entirely responsible that the referenced
 * storage survives for as long as referencing pointer Datums can exist.
 *
 * Note that just as for varatt_external, this struct is stored
 * unaligned within any containing tuple.
 */
export class varatt_indirect extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Pointer to in-memory varlena */
  get pointer(): Ptr { return getPtr(this.$m, this.$o, Ptr) as any; }
  set pointer(v: Ptr) { setPtr(this.$m, this.$o, v); }
  static of(p: any): varatt_indirect { return p === null || p.constructor === varatt_indirect ? p : p.$m !== undefined ? new varatt_indirect(p.$m, p.$o) : asView(varatt_indirect, p); }
  static at(p: Ptr, i: number): varatt_indirect { return new varatt_indirect(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): varatt_indirect { return new varatt_indirect(p.$m, p.$o + n); }
  static alloc(n: number = 8): varatt_indirect { const o = reserve(n); return new varatt_indirect(reserved, o); }
  static palloc(n: number = 8): varatt_indirect { const o = allocator.take(allocator.current(), n); return new varatt_indirect(reserved, o); }
  static $size = 8;
}

export class varatt_expanded extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get eohptr(): ExpandedObjectHeader { return getPtr(this.$m, this.$o, ExpandedObjectHeader) as any; }
  set eohptr(v: ExpandedObjectHeader) { setPtr(this.$m, this.$o, v); }
  static of(p: any): varatt_expanded { return p === null || p.constructor === varatt_expanded ? p : p.$m !== undefined ? new varatt_expanded(p.$m, p.$o) : asView(varatt_expanded, p); }
  static at(p: Ptr, i: number): varatt_expanded { return new varatt_expanded(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): varatt_expanded { return new varatt_expanded(p.$m, p.$o + n); }
  static alloc(n: number = 8): varatt_expanded { const o = reserve(n); return new varatt_expanded(reserved, o); }
  static palloc(n: number = 8): varatt_expanded { const o = allocator.take(allocator.current(), n); return new varatt_expanded(reserved, o); }
  static $size = 8;
}










