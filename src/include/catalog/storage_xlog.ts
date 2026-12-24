import { RelFileLocator } from '../storage/relfilelocator.ts';
import { Mem, Ptr, View, allocator, asView, bare, reserve, reserved } from '../../runtime/c.ts';
import type { ForkNumber } from '../common/relpath.ts';
import type { BlockNumber } from '../storage/block.ts';

export const XLOG_SMGR_CREATE = 16;
export const XLOG_SMGR_TRUNCATE = 32;
export const SMGR_TRUNCATE_ALL = 7;
export const SMGR_TRUNCATE_HEAP = 1;
export const SMGR_TRUNCATE_FSM = 4;
export const SMGR_TRUNCATE_VM = 2;

export class xl_smgr_create extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get forkNum(): ForkNumber { return this.$m.getI32(this.$o + 12); }
  set forkNum(v: ForkNumber) { this.$m.setI32(this.$o + 12, v); }
  static of(p: any): xl_smgr_create { return p === null || p.constructor === xl_smgr_create ? p : p.$m !== undefined ? new xl_smgr_create(p.$m, p.$o) : asView(xl_smgr_create, p); }
  static at(p: Ptr, i: number): xl_smgr_create { return new xl_smgr_create(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_smgr_create { return new xl_smgr_create(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_smgr_create { const o = reserve(n); return new xl_smgr_create(reserved, o); }
  static palloc(n: number = 16): xl_smgr_create { const o = allocator.take(allocator.current(), n); return new xl_smgr_create(reserved, o); }
  static $size = 16;
}

export class xl_smgr_truncate extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get blkno(): BlockNumber { return this.$m.getU32(this.$o); }
  set blkno(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get rlocator(): RelFileLocator { return new RelFileLocator(this.$m, this.$o + 4); }
  set rlocator(v: RelFileLocator) { this.rlocator.$set(v); }
  get flags(): number { return this.$m.getI32(this.$o + 16); }
  set flags(v: number) { this.$m.setI32(this.$o + 16, v); }
  static of(p: any): xl_smgr_truncate { return p === null || p.constructor === xl_smgr_truncate ? p : p.$m !== undefined ? new xl_smgr_truncate(p.$m, p.$o) : asView(xl_smgr_truncate, p); }
  static at(p: Ptr, i: number): xl_smgr_truncate { return new xl_smgr_truncate(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): xl_smgr_truncate { return new xl_smgr_truncate(p.$m, p.$o + n); }
  static alloc(n: number = 20): xl_smgr_truncate { const o = reserve(n); return new xl_smgr_truncate(reserved, o); }
  static palloc(n: number = 20): xl_smgr_truncate { const o = allocator.take(allocator.current(), n); return new xl_smgr_truncate(reserved, o); }
  static $size = 20;
}
