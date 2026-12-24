import { dlist_head, dlist_head$V } from '../lib/ilist.ts';
import { ConditionVariable } from '../storage/condition_variable.ts';
import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr, viewArray } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { TimeOffset, TimestampTz } from '../datatype/timestamp.ts';
import type { ReplicationKind } from '../nodes/replnodes.ts';
import type { slock_t } from '../storage/s_lock.ts';

export const SYNC_STANDBY_INIT = 1;
export const SYNC_STANDBY_DEFINED = 2;
export const WALSNDSTATE_STARTUP: number = 0;
export const WALSNDSTATE_BACKUP: number = 1;
export const WALSNDSTATE_CATCHUP: number = 2;
export const WALSNDSTATE_STREAMING: number = 3;
export const WALSNDSTATE_STOPPING: number = 4;
export type WalSndState = number;

/**
 * Each walsender has a WalSnd struct in shared memory.
 *
 * This struct is protected by its 'mutex' spinlock field, except that some
 * members are only written by the walsender process itself, and thus that
 * process is free to read those members without holding spinlock.  pid and
 * needreload always require the spinlock to be held for all accesses.
 */
export class WalSnd extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** this walsender's PID, or 0 if not active */
  get pid(): number { return this.$m.getI32(this.$o); }
  set pid(v: number) { this.$m.setI32(this.$o, v); }
  /** this walsender's state */
  get state(): WalSndState { return this.$m.getI32(this.$o + 4); }
  set state(v: WalSndState) { this.$m.setI32(this.$o + 4, v); }
  /** WAL has been sent up to this point */
  get sentPtr(): XLogRecPtr { return this.$m.getUn64(this.$o + 8); }
  set sentPtr(v: XLogRecPtr) { this.$m.setUn64(this.$o + 8, v); }
  get needreload(): boolean { return this.$m.getBool(this.$o + 16); }
  set needreload(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  get write(): XLogRecPtr { return this.$m.getUn64(this.$o + 24); }
  set write(v: XLogRecPtr) { this.$m.setUn64(this.$o + 24, v); }
  get flush(): XLogRecPtr { return this.$m.getUn64(this.$o + 32); }
  set flush(v: XLogRecPtr) { this.$m.setUn64(this.$o + 32, v); }
  get apply(): XLogRecPtr { return this.$m.getUn64(this.$o + 40); }
  set apply(v: XLogRecPtr) { this.$m.setUn64(this.$o + 40, v); }
  get writeLag(): TimeOffset { return this.$m.getI64(this.$o + 48); }
  set writeLag(v: TimeOffset) { this.$m.setI64(this.$o + 48, v); }
  get flushLag(): TimeOffset { return this.$m.getI64(this.$o + 56); }
  set flushLag(v: TimeOffset) { this.$m.setI64(this.$o + 56, v); }
  get applyLag(): TimeOffset { return this.$m.getI64(this.$o + 64); }
  set applyLag(v: TimeOffset) { this.$m.setI64(this.$o + 64, v); }
  get sync_standby_priority(): number { return this.$m.getI32(this.$o + 72); }
  set sync_standby_priority(v: number) { this.$m.setI32(this.$o + 72, v); }
  get mutex(): slock_t { return this.$m.getI32(this.$o + 76); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 76, v); }
  get replyTime(): TimestampTz { return this.$m.getI64(this.$o + 80); }
  set replyTime(v: TimestampTz) { this.$m.setI64(this.$o + 80, v); }
  get kind(): ReplicationKind { return this.$m.getI32(this.$o + 88); }
  set kind(v: ReplicationKind) { this.$m.setI32(this.$o + 88, v); }
  static of(p: any): WalSnd { return p === null || p.constructor === WalSnd ? p : p.$m !== undefined ? new WalSnd(p.$m, p.$o) : asView(WalSnd, p); }
  static at(p: Ptr, i: number): WalSnd { return new WalSnd(p.$m, p.$o + i * 96); }
  static from(p: Ptr, n: number): WalSnd { return new WalSnd(p.$m, p.$o + n); }
  static alloc(n: number = 96): WalSnd { const o = reserve(n); return new WalSnd(reserved, o); }
  static palloc(n: number = 96): WalSnd { const o = allocator.take(allocator.current(), n); return new WalSnd(reserved, o); }
  static $size = 96;
}

/** There is one WalSndCtl struct for the whole database cluster */
export class WalSndCtlData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get SyncRepQueue(): dlist_head[] { return viewArray(dlist_head$V, this.$m, this.$o, 3) as any; }
  /** One of them. */
  SyncRepQueue$at(i: number): dlist_head { return new dlist_head$V(this.$m, this.$o + i * dlist_head$V.$size) as any; }
  set SyncRepQueue(v: dlist_head[]) { setArr(this.SyncRepQueue, v, 3); }
  lsn$at(i: number): XLogRecPtr { return this.$m.getUn64(this.$o + 48 + i * 8); }
  lsn$put(i: number, v: XLogRecPtr): XLogRecPtr { this.$m.setUn64(this.$o + 48 + i * 8, v); return v; }
  get lsn(): Arr<XLogRecPtr> { return arrIn(this.$m, this.$o + 48, "un64", 3) as any; }
  set lsn(v: Arr<XLogRecPtr>) { setArr(this.lsn, v, 3); }
  get sync_standbys_status(): number { return this.$m.getU8(this.$o + 72); }
  set sync_standbys_status(v: number) { this.$m.setU8(this.$o + 72, v); }
  get wal_flush_cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 76); }
  set wal_flush_cv(v: ConditionVariable) { this.wal_flush_cv.$set(v); }
  get wal_replay_cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 88); }
  set wal_replay_cv(v: ConditionVariable) { this.wal_replay_cv.$set(v); }
  get wal_confirm_rcv_cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 100); }
  set wal_confirm_rcv_cv(v: ConditionVariable) { this.wal_confirm_rcv_cv.$set(v); }
  get walsnds(): WalSnd { return new WalSnd(this.$m, this.$o + 112); }
  set walsnds(v: WalSnd) { setArr(this.walsnds, v, -1); }
  static of(p: any): WalSndCtlData { return p === null || p.constructor === WalSndCtlData ? p : p.$m !== undefined ? new WalSndCtlData(p.$m, p.$o) : asView(WalSndCtlData, p); }
  static at(p: Ptr, i: number): WalSndCtlData { return new WalSndCtlData(p.$m, p.$o + i * 112); }
  static from(p: Ptr, n: number): WalSndCtlData { return new WalSndCtlData(p.$m, p.$o + n); }
  static alloc(n: number = 112): WalSndCtlData { const o = reserve(n); return new WalSndCtlData(reserved, o); }
  static palloc(n: number = 112): WalSndCtlData { const o = allocator.take(allocator.current(), n); return new WalSndCtlData(reserved, o); }
  static $size = 112;
}
