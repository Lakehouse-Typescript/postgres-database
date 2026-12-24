import { HASHCTL } from '../utils/hsearch.ts';
import { Arr, Layout, Ptr, Struct, bare, elemAt } from '../../runtime/c.ts';
import type { HTAB } from '../../runtime/hash.ts';

export const SHMEM_CALLBACKS_ALLOW_AFTER_STARTUP = 1;
export type ShmemAttachCallback = (a0: any) => void;
export type ShmemRequestCallback = (a0: any) => void;
export type ShmemInitCallback = (a0: any) => void;

/**
 * Options for ShmemRequestStruct()
 *
 * 'name' and 'size' are required.  Initialize any optional fields that you
 * don't use to zeros.
 *
 * After registration, the shmem machinery reserves memory for the area, sets
 * '*ptr' to point to the allocation, and calls the callbacks at the right
 * moments.
 */
export class ShmemStructOpts extends Struct {
  name: Ptr = null;
  size: number = 0;
  alignment: number = 0;
  ptr: Arr<any> = null;
  $copy(s: any): void { this.name = s.name; this.size = s.size; this.alignment = s.alignment; this.ptr = s.ptr; }
  $clear(): void { this.name = null; this.size = 0; this.alignment = 0; this.ptr = null; }
  static at(p: ShmemStructOpts, i: number): ShmemStructOpts { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["name", 0, "ptr", 0], ["size", 8, "n64", 0], ["alignment", 16, "un64", 0], ["ptr", 24, "ptr", 0]];
}

/**
 * Options for ShmemRequestHash()
 *
 * Each hash table is backed by a contiguous shmem area.
 */
export class ShmemHashOpts extends bare(ShmemStructOpts) {
  name_: Ptr = null;
  nelems: bigint = 0n;
  hash_info: HASHCTL = new HASHCTL();
  hash_flags: number = 0;
  ptr_: Arr<HTAB> = null;
  constructor() { super(); this.name = null; this.size = 0; this.alignment = 0; this.ptr = null; }
  $copy(s: any): void { super.$copy(s); this.name_ = s.name_; this.nelems = s.nelems; this.hash_info.$set(s.hash_info); this.hash_flags = s.hash_flags; this.ptr_ = s.ptr_; }
  $clear(): void { super.$clear(); this.name_ = null; this.nelems = 0n; this.hash_info.$zero(); this.hash_flags = 0; this.ptr_ = null; }
  static at(p: ShmemHashOpts, i: number): ShmemHashOpts { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["name_", 32, "ptr", 0], ["nelems", 40, "i64", 0], ["hash_info", 48, "obj", 0, () => HASHCTL], ["hash_flags", 128, "i32", 0], ["ptr_", 136, "ptr", 0]];
}

/**
 * Shared memory is reserved and allocated in stages at postmaster startup,
 * and in EXEC_BACKEND mode, there's some extra work done to "attach" to them
 * at backend startup.  ShmemCallbacks holds callback functions that are
 * called at different stages.
 */
export class ShmemCallbacks extends Struct {
  flags: number = 0;
  request_fn: ShmemRequestCallback = null;
  init_fn: ShmemInitCallback = null;
  attach_fn: ShmemAttachCallback = null;
  opaque_arg: any = null;
  $copy(s: any): void { this.flags = s.flags; this.request_fn = s.request_fn; this.init_fn = s.init_fn; this.attach_fn = s.attach_fn; this.opaque_arg = s.opaque_arg; }
  $clear(): void { this.flags = 0; this.request_fn = null; this.init_fn = null; this.attach_fn = null; this.opaque_arg = null; }
  static at(p: ShmemCallbacks, i: number): ShmemCallbacks { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["flags", 0, "i32", 0], ["request_fn", 8, "ptr", 0], ["init_fn", 16, "ptr", 0], ["attach_fn", 24, "ptr", 0], ["opaque_arg", 32, "ptr", 0]];
}
