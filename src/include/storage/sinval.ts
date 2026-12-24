import { RelFileLocator } from './relfilelocator.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export const SHAREDINVALCATALOG_ID = -1;
export const SHAREDINVALRELCACHE_ID = -2;
export const SHAREDINVALSMGR_ID = -3;
export const SHAREDINVALRELMAP_ID = -4;
export const SHAREDINVALSNAPSHOT_ID = -5;
export const SHAREDINVALRELSYNC_ID = -6;

export class SharedInvalCatcacheMsg extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** cache ID --- must be first */
  get id(): number { return this.$m.getI8(this.$o); }
  set id(v: number) { this.$m.setI8(this.$o, v); }
  /** database ID, or 0 if a shared relation */
  get dbId(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbId(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** hash value of key for this catcache */
  get hashValue(): number { return this.$m.getU32(this.$o + 8); }
  set hashValue(v: number) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): SharedInvalCatcacheMsg { return p === null || p.constructor === SharedInvalCatcacheMsg ? p : p.$m !== undefined ? new SharedInvalCatcacheMsg(p.$m, p.$o) : asView(SharedInvalCatcacheMsg, p); }
  static at(p: Ptr, i: number): SharedInvalCatcacheMsg { return new SharedInvalCatcacheMsg(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): SharedInvalCatcacheMsg { return new SharedInvalCatcacheMsg(p.$m, p.$o + n); }
  static alloc(n: number = 12): SharedInvalCatcacheMsg { const o = reserve(n); return new SharedInvalCatcacheMsg(reserved, o); }
  static palloc(n: number = 12): SharedInvalCatcacheMsg { const o = allocator.take(allocator.current(), n); return new SharedInvalCatcacheMsg(reserved, o); }
  static $size = 12;
}

export class SharedInvalCatalogMsg extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** type field --- must be first */
  get id(): number { return this.$m.getI8(this.$o); }
  set id(v: number) { this.$m.setI8(this.$o, v); }
  /** database ID, or 0 if a shared catalog */
  get dbId(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbId(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** ID of catalog whose contents are invalid */
  get catId(): Oid { return this.$m.getU32(this.$o + 8); }
  set catId(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): SharedInvalCatalogMsg { return p === null || p.constructor === SharedInvalCatalogMsg ? p : p.$m !== undefined ? new SharedInvalCatalogMsg(p.$m, p.$o) : asView(SharedInvalCatalogMsg, p); }
  static at(p: Ptr, i: number): SharedInvalCatalogMsg { return new SharedInvalCatalogMsg(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): SharedInvalCatalogMsg { return new SharedInvalCatalogMsg(p.$m, p.$o + n); }
  static alloc(n: number = 12): SharedInvalCatalogMsg { const o = reserve(n); return new SharedInvalCatalogMsg(reserved, o); }
  static palloc(n: number = 12): SharedInvalCatalogMsg { const o = allocator.take(allocator.current(), n); return new SharedInvalCatalogMsg(reserved, o); }
  static $size = 12;
}

export class SharedInvalRelcacheMsg extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** type field --- must be first */
  get id(): number { return this.$m.getI8(this.$o); }
  set id(v: number) { this.$m.setI8(this.$o, v); }
  /** database ID, or 0 if a shared relation */
  get dbId(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbId(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** relation ID, or 0 if whole relcache */
  get relId(): Oid { return this.$m.getU32(this.$o + 8); }
  set relId(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): SharedInvalRelcacheMsg { return p === null || p.constructor === SharedInvalRelcacheMsg ? p : p.$m !== undefined ? new SharedInvalRelcacheMsg(p.$m, p.$o) : asView(SharedInvalRelcacheMsg, p); }
  static at(p: Ptr, i: number): SharedInvalRelcacheMsg { return new SharedInvalRelcacheMsg(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): SharedInvalRelcacheMsg { return new SharedInvalRelcacheMsg(p.$m, p.$o + n); }
  static alloc(n: number = 12): SharedInvalRelcacheMsg { const o = reserve(n); return new SharedInvalRelcacheMsg(reserved, o); }
  static palloc(n: number = 12): SharedInvalRelcacheMsg { const o = allocator.take(allocator.current(), n); return new SharedInvalRelcacheMsg(reserved, o); }
  static $size = 12;
}

export class SharedInvalSmgrMsg extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** type field --- must be first */
  get id(): number { return this.$m.getI8(this.$o); }
  set id(v: number) { this.$m.setI8(this.$o, v); }
  /** high bits of backend procno, if temprel */
  get backend_hi(): number { return this.$m.getI8(this.$o + 1); }
  set backend_hi(v: number) { this.$m.setI8(this.$o + 1, v); }
  /** low bits of backend procno, if temprel */
  get backend_lo(): number { return this.$m.getU16(this.$o + 2); }
  set backend_lo(v: number) { this.$m.setU16(this.$o + 2, v); }
  /** spcOid, dbOid, relNumber */
  get rlocator(): RelFileLocator { return new RelFileLocator(this.$m, this.$o + 4); }
  set rlocator(v: RelFileLocator) { this.rlocator.$set(v); }
  static of(p: any): SharedInvalSmgrMsg { return p === null || p.constructor === SharedInvalSmgrMsg ? p : p.$m !== undefined ? new SharedInvalSmgrMsg(p.$m, p.$o) : asView(SharedInvalSmgrMsg, p); }
  static at(p: Ptr, i: number): SharedInvalSmgrMsg { return new SharedInvalSmgrMsg(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): SharedInvalSmgrMsg { return new SharedInvalSmgrMsg(p.$m, p.$o + n); }
  static alloc(n: number = 16): SharedInvalSmgrMsg { const o = reserve(n); return new SharedInvalSmgrMsg(reserved, o); }
  static palloc(n: number = 16): SharedInvalSmgrMsg { const o = allocator.take(allocator.current(), n); return new SharedInvalSmgrMsg(reserved, o); }
  static $size = 16;
}

export class SharedInvalRelmapMsg extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** type field --- must be first */
  get id(): number { return this.$m.getI8(this.$o); }
  set id(v: number) { this.$m.setI8(this.$o, v); }
  /** database ID, or 0 for shared catalogs */
  get dbId(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbId(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): SharedInvalRelmapMsg { return p === null || p.constructor === SharedInvalRelmapMsg ? p : p.$m !== undefined ? new SharedInvalRelmapMsg(p.$m, p.$o) : asView(SharedInvalRelmapMsg, p); }
  static at(p: Ptr, i: number): SharedInvalRelmapMsg { return new SharedInvalRelmapMsg(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedInvalRelmapMsg { return new SharedInvalRelmapMsg(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedInvalRelmapMsg { const o = reserve(n); return new SharedInvalRelmapMsg(reserved, o); }
  static palloc(n: number = 8): SharedInvalRelmapMsg { const o = allocator.take(allocator.current(), n); return new SharedInvalRelmapMsg(reserved, o); }
  static $size = 8;
}

export class SharedInvalSnapshotMsg extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** type field --- must be first */
  get id(): number { return this.$m.getI8(this.$o); }
  set id(v: number) { this.$m.setI8(this.$o, v); }
  /** database ID, or 0 if a shared relation */
  get dbId(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbId(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** relation ID */
  get relId(): Oid { return this.$m.getU32(this.$o + 8); }
  set relId(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): SharedInvalSnapshotMsg { return p === null || p.constructor === SharedInvalSnapshotMsg ? p : p.$m !== undefined ? new SharedInvalSnapshotMsg(p.$m, p.$o) : asView(SharedInvalSnapshotMsg, p); }
  static at(p: Ptr, i: number): SharedInvalSnapshotMsg { return new SharedInvalSnapshotMsg(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): SharedInvalSnapshotMsg { return new SharedInvalSnapshotMsg(p.$m, p.$o + n); }
  static alloc(n: number = 12): SharedInvalSnapshotMsg { const o = reserve(n); return new SharedInvalSnapshotMsg(reserved, o); }
  static palloc(n: number = 12): SharedInvalSnapshotMsg { const o = allocator.take(allocator.current(), n); return new SharedInvalSnapshotMsg(reserved, o); }
  static $size = 12;
}

export class SharedInvalRelSyncMsg extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** type field --- must be first */
  get id(): number { return this.$m.getI8(this.$o); }
  set id(v: number) { this.$m.setI8(this.$o, v); }
  /** database ID */
  get dbId(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbId(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get relid(): Oid { return this.$m.getU32(this.$o + 8); }
  set relid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): SharedInvalRelSyncMsg { return p === null || p.constructor === SharedInvalRelSyncMsg ? p : p.$m !== undefined ? new SharedInvalRelSyncMsg(p.$m, p.$o) : asView(SharedInvalRelSyncMsg, p); }
  static at(p: Ptr, i: number): SharedInvalRelSyncMsg { return new SharedInvalRelSyncMsg(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): SharedInvalRelSyncMsg { return new SharedInvalRelSyncMsg(p.$m, p.$o + n); }
  static alloc(n: number = 12): SharedInvalRelSyncMsg { const o = reserve(n); return new SharedInvalRelSyncMsg(reserved, o); }
  static palloc(n: number = 12): SharedInvalRelSyncMsg { const o = allocator.take(allocator.current(), n); return new SharedInvalRelSyncMsg(reserved, o); }
  static $size = 12;
}

export class SharedInvalidationMessage extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** type field --- must be first */
  get id(): number { return this.$m.getI8(this.$o); }
  set id(v: number) { this.$m.setI8(this.$o, v); }
  get cc(): SharedInvalCatcacheMsg { return new SharedInvalCatcacheMsg(this.$m, this.$o); }
  set cc(v: SharedInvalCatcacheMsg) { this.cc.$set(v); }
  get cat(): SharedInvalCatalogMsg { return new SharedInvalCatalogMsg(this.$m, this.$o); }
  set cat(v: SharedInvalCatalogMsg) { this.cat.$set(v); }
  get rc(): SharedInvalRelcacheMsg { return new SharedInvalRelcacheMsg(this.$m, this.$o); }
  set rc(v: SharedInvalRelcacheMsg) { this.rc.$set(v); }
  get sm(): SharedInvalSmgrMsg { return new SharedInvalSmgrMsg(this.$m, this.$o); }
  set sm(v: SharedInvalSmgrMsg) { this.sm.$set(v); }
  get rm(): SharedInvalRelmapMsg { return new SharedInvalRelmapMsg(this.$m, this.$o); }
  set rm(v: SharedInvalRelmapMsg) { this.rm.$set(v); }
  get sn(): SharedInvalSnapshotMsg { return new SharedInvalSnapshotMsg(this.$m, this.$o); }
  set sn(v: SharedInvalSnapshotMsg) { this.sn.$set(v); }
  get rs(): SharedInvalRelSyncMsg { return new SharedInvalRelSyncMsg(this.$m, this.$o); }
  set rs(v: SharedInvalRelSyncMsg) { this.rs.$set(v); }
  static of(p: any): SharedInvalidationMessage { return p === null || p.constructor === SharedInvalidationMessage ? p : p.$m !== undefined ? new SharedInvalidationMessage(p.$m, p.$o) : asView(SharedInvalidationMessage, p); }
  static at(p: Ptr, i: number): SharedInvalidationMessage { return new SharedInvalidationMessage(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): SharedInvalidationMessage { return new SharedInvalidationMessage(p.$m, p.$o + n); }
  static alloc(n: number = 16): SharedInvalidationMessage { const o = reserve(n); return new SharedInvalidationMessage(reserved, o); }
  static palloc(n: number = 16): SharedInvalidationMessage { const o = allocator.take(allocator.current(), n); return new SharedInvalidationMessage(reserved, o); }
  static $size = 16;
}
