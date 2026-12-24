import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { dsm_handle } from './dsm_impl.ts';

export const DEFAULT_SHARED_MEMORY_TYPE = 1;

/** Possible values for huge_pages and huge_pages_status */

export type HugePagesType = number;
export const HUGE_PAGES_OFF: number = 0;
export const HUGE_PAGES_ON: number = 1;
export const HUGE_PAGES_TRY: number = 2;
export const HUGE_PAGES_UNKNOWN: number = 3;

/** Possible values for shared_memory_type */

export type PGShmemType = number;
export const SHMEM_TYPE_WINDOWS: number = 0;
export const SHMEM_TYPE_SYSV: number = 1;
export const SHMEM_TYPE_MMAP: number = 2;

export class PGShmemHeader extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** magic # to identify Postgres segments */
  get magic(): number { return this.$m.getI32(this.$o); }
  set magic(v: number) { this.$m.setI32(this.$o, v); }
  /** PID of creating process (set but unread) */
  get creatorPID(): number { return this.$m.getI32(this.$o + 4); }
  set creatorPID(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** total size of segment */
  get totalsize(): number { return this.$m.getUn64(this.$o + 8); }
  set totalsize(v: number) { this.$m.setUn64(this.$o + 8, v); }
  get content_offset(): number { return this.$m.getUn64(this.$o + 16); }
  set content_offset(v: number) { this.$m.setUn64(this.$o + 16, v); }
  /** ID of dynamic shared memory control seg */
  get dsm_control(): dsm_handle { return this.$m.getU32(this.$o + 24); }
  set dsm_control(v: dsm_handle) { this.$m.setU32(this.$o + 24, v); }
  /** device data directory is on */
  get device(): number { return this.$m.getUn64(this.$o + 32); }
  set device(v: number) { this.$m.setUn64(this.$o + 32, v); }
  /** inode number of data directory */
  get inode(): number { return this.$m.getUn64(this.$o + 40); }
  set inode(v: number) { this.$m.setUn64(this.$o + 40, v); }
  static of(p: any): PGShmemHeader { return p === null || p.constructor === PGShmemHeader ? p : p.$m !== undefined ? new PGShmemHeader(p.$m, p.$o) : asView(PGShmemHeader, p); }
  static at(p: Ptr, i: number): PGShmemHeader { return new PGShmemHeader(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): PGShmemHeader { return new PGShmemHeader(p.$m, p.$o + n); }
  static alloc(n: number = 48): PGShmemHeader { const o = reserve(n); return new PGShmemHeader(reserved, o); }
  static palloc(n: number = 48): PGShmemHeader { const o = allocator.take(allocator.current(), n); return new PGShmemHeader(reserved, o); }
  static $size = 48;
}
