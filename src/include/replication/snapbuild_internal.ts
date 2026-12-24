import { MemoryContextData } from '../nodes/memnodes.ts';
import { ReorderBuffer } from './reorderbuffer.ts';
import { SnapshotData } from '../utils/snapshot.ts';
import { Arr, Mem, Ptr, View, allocator, asView, getPtr, reserve, reserved, setPtr } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { TransactionId } from '../c.ts';
import type { pg_crc32c } from '../port/pg_crc32c.ts';
import type { SnapBuildState } from './snapbuild.ts';

/**
 * This struct contains the current state of the snapshot building
 * machinery. It is exposed to the public, so pay attention when changing its
 * contents.
 */
export class SnapBuild extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get state(): SnapBuildState { return this.$m.getI32(this.$o); }
  set state(v: SnapBuildState) { this.$m.setI32(this.$o, v); }
  get context(): MemoryContextData { return getPtr(this.$m, this.$o + 8, MemoryContextData) as any; }
  set context(v: MemoryContextData) { setPtr(this.$m, this.$o + 8, v); }
  get xmin(): TransactionId { return this.$m.getU32(this.$o + 16); }
  set xmin(v: TransactionId) { this.$m.setU32(this.$o + 16, v); }
  get xmax(): TransactionId { return this.$m.getU32(this.$o + 20); }
  set xmax(v: TransactionId) { this.$m.setU32(this.$o + 20, v); }
  get start_decoding_at(): XLogRecPtr { return this.$m.getUn64(this.$o + 24); }
  set start_decoding_at(v: XLogRecPtr) { this.$m.setUn64(this.$o + 24, v); }
  get two_phase_at(): XLogRecPtr { return this.$m.getUn64(this.$o + 32); }
  set two_phase_at(v: XLogRecPtr) { this.$m.setUn64(this.$o + 32, v); }
  get initial_xmin_horizon(): TransactionId { return this.$m.getU32(this.$o + 40); }
  set initial_xmin_horizon(v: TransactionId) { this.$m.setU32(this.$o + 40, v); }
  get building_full_snapshot(): boolean { return this.$m.getBool(this.$o + 44); }
  set building_full_snapshot(v: boolean) { this.$m.setBool(this.$o + 44, v); }
  get in_slot_creation(): boolean { return this.$m.getBool(this.$o + 45); }
  set in_slot_creation(v: boolean) { this.$m.setBool(this.$o + 45, v); }
  get snapshot(): SnapshotData { return getPtr(this.$m, this.$o + 48, SnapshotData) as any; }
  set snapshot(v: SnapshotData) { setPtr(this.$m, this.$o + 48, v); }
  get last_serialized_snapshot(): XLogRecPtr { return this.$m.getUn64(this.$o + 56); }
  set last_serialized_snapshot(v: XLogRecPtr) { this.$m.setUn64(this.$o + 56, v); }
  get reorder(): ReorderBuffer { return getPtr(this.$m, this.$o + 64, ReorderBuffer) as any; }
  set reorder(v: ReorderBuffer) { setPtr(this.$m, this.$o + 64, v); }
  get next_phase_at(): TransactionId { return this.$m.getU32(this.$o + 72); }
  set next_phase_at(v: TransactionId) { this.$m.setU32(this.$o + 72, v); }
  get committed(): SnapBuild_committed { return new SnapBuild_committed(this.$m, this.$o + 80); }
  set committed(v: SnapBuild_committed) { this.committed.$set(v); }
  get catchange(): SnapBuild_catchange { return new SnapBuild_catchange(this.$m, this.$o + 112); }
  set catchange(v: SnapBuild_catchange) { this.catchange.$set(v); }
  static of(p: any): SnapBuild { return p === null || p.constructor === SnapBuild ? p : p.$m !== undefined ? new SnapBuild(p.$m, p.$o) : asView(SnapBuild, p); }
  static at(p: Ptr, i: number): SnapBuild { return new SnapBuild(p.$m, p.$o + i * 128); }
  static from(p: Ptr, n: number): SnapBuild { return new SnapBuild(p.$m, p.$o + n); }
  static alloc(n: number = 128): SnapBuild { const o = reserve(n); return new SnapBuild(reserved, o); }
  static palloc(n: number = 128): SnapBuild { const o = allocator.take(allocator.current(), n); return new SnapBuild(reserved, o); }
  static $size = 128;
}

/**
 * Array of transactions which could have catalog changes that committed
 * between xmin and xmax.
 */
export class SnapBuild_committed extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xcnt(): number { return this.$m.getUn64(this.$o); }
  set xcnt(v: number) { this.$m.setUn64(this.$o, v); }
  get xcnt_space(): number { return this.$m.getUn64(this.$o + 8); }
  set xcnt_space(v: number) { this.$m.setUn64(this.$o + 8, v); }
  get includes_all_transactions(): boolean { return this.$m.getBool(this.$o + 16); }
  set includes_all_transactions(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  get xip(): Arr<TransactionId> { return getPtr(this.$m, this.$o + 24, "u32") as any; }
  set xip(v: Arr<TransactionId>) { setPtr(this.$m, this.$o + 24, v); }
  static of(p: any): SnapBuild_committed { return p === null || p.constructor === SnapBuild_committed ? p : p.$m !== undefined ? new SnapBuild_committed(p.$m, p.$o) : asView(SnapBuild_committed, p); }
  static at(p: Ptr, i: number): SnapBuild_committed { return new SnapBuild_committed(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): SnapBuild_committed { return new SnapBuild_committed(p.$m, p.$o + n); }
  static alloc(n: number = 32): SnapBuild_committed { const o = reserve(n); return new SnapBuild_committed(reserved, o); }
  static palloc(n: number = 32): SnapBuild_committed { const o = allocator.take(allocator.current(), n); return new SnapBuild_committed(reserved, o); }
  static $size = 32;
}

/**
 * Array of transactions and subtransactions that had modified catalogs
 * and were running when the snapshot was serialized.
 *
 * We normally rely on some WAL record types such as HEAP2_NEW_CID to know
 * if the transaction has changed the catalog. But it could happen that
 * the logical decoding decodes only the commit record of the transaction
 * after restoring the previously serialized snapshot in which case we
 * will miss adding the xid to the snapshot and end up looking at the
 * catalogs with the wrong snapshot.
 *
 * Now to avoid the above problem, we serialize the transactions that had
 * modified the catalogs and are still running at the time of snapshot
 * serialization. We fill this array while restoring the snapshot and then
 * refer it while decoding commit to ensure if the xact has modified the
 * catalog. We discard this array when all the xids in the list become old
 * enough to matter. See SnapBuildPurgeOlderTxn for details.
 */
export class SnapBuild_catchange extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xcnt(): number { return this.$m.getUn64(this.$o); }
  set xcnt(v: number) { this.$m.setUn64(this.$o, v); }
  get xip(): Arr<TransactionId> { return getPtr(this.$m, this.$o + 8, "u32") as any; }
  set xip(v: Arr<TransactionId>) { setPtr(this.$m, this.$o + 8, v); }
  static of(p: any): SnapBuild_catchange { return p === null || p.constructor === SnapBuild_catchange ? p : p.$m !== undefined ? new SnapBuild_catchange(p.$m, p.$o) : asView(SnapBuild_catchange, p); }
  static at(p: Ptr, i: number): SnapBuild_catchange { return new SnapBuild_catchange(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): SnapBuild_catchange { return new SnapBuild_catchange(p.$m, p.$o + n); }
  static alloc(n: number = 16): SnapBuild_catchange { const o = reserve(n); return new SnapBuild_catchange(reserved, o); }
  static palloc(n: number = 16): SnapBuild_catchange { const o = allocator.take(allocator.current(), n); return new SnapBuild_catchange(reserved, o); }
  static $size = 16;
}

/**
 * We store current state of struct SnapBuild on disk in the following manner:
 *
 * struct SnapBuildOnDisk;
 * TransactionId * committed.xcnt; (*not xcnt_space*)
 * TransactionId * catchange.xcnt;
 *
 * Check if the SnapBuildOnDiskConstantSize and SnapBuildOnDiskNotChecksummedSize
 * macros need to be updated when modifying the SnapBuildOnDisk struct.
 */
export class SnapBuildOnDisk extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get magic(): number { return this.$m.getU32(this.$o); }
  set magic(v: number) { this.$m.setU32(this.$o, v); }
  get checksum(): pg_crc32c { return this.$m.getU32(this.$o + 4); }
  set checksum(v: pg_crc32c) { this.$m.setU32(this.$o + 4, v); }
  get version(): number { return this.$m.getU32(this.$o + 8); }
  set version(v: number) { this.$m.setU32(this.$o + 8, v); }
  get length(): number { return this.$m.getU32(this.$o + 12); }
  set length(v: number) { this.$m.setU32(this.$o + 12, v); }
  get builder(): SnapBuild { return new SnapBuild(this.$m, this.$o + 16); }
  set builder(v: SnapBuild) { this.builder.$set(v); }
  static of(p: any): SnapBuildOnDisk { return p === null || p.constructor === SnapBuildOnDisk ? p : p.$m !== undefined ? new SnapBuildOnDisk(p.$m, p.$o) : asView(SnapBuildOnDisk, p); }
  static at(p: Ptr, i: number): SnapBuildOnDisk { return new SnapBuildOnDisk(p.$m, p.$o + i * 144); }
  static from(p: Ptr, n: number): SnapBuildOnDisk { return new SnapBuildOnDisk(p.$m, p.$o + n); }
  static alloc(n: number = 144): SnapBuildOnDisk { const o = reserve(n); return new SnapBuildOnDisk(reserved, o); }
  static palloc(n: number = 144): SnapBuildOnDisk { const o = allocator.take(allocator.current(), n); return new SnapBuildOnDisk(reserved, o); }
  static $size = 144;
}
