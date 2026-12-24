import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, fieldBox, reserve, reserved } from '../../runtime/c.ts';
import type { ReplOriginId, XLogRecPtr } from '../access/xlogdefs.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { Arr } from '../../runtime/c.ts';

export const XLOG_REPLORIGIN_SET = 0;
export const XLOG_REPLORIGIN_DROP = 16;
export const InvalidReplOriginId = 0;
export const DoNotReplicateId = 65535;
export const MAX_RONAME_LEN = 512;

export class xl_replorigin_set extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get remote_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o); }
  set remote_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o, v); }
  get node_id(): ReplOriginId { return this.$m.getU16(this.$o + 8); }
  set node_id(v: ReplOriginId) { this.$m.setU16(this.$o + 8, v); }
  get force(): boolean { return this.$m.getBool(this.$o + 10); }
  set force(v: boolean) { this.$m.setBool(this.$o + 10, v); }
  static of(p: any): xl_replorigin_set { return p === null || p.constructor === xl_replorigin_set ? p : p.$m !== undefined ? new xl_replorigin_set(p.$m, p.$o) : asView(xl_replorigin_set, p); }
  static at(p: Ptr, i: number): xl_replorigin_set { return new xl_replorigin_set(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_replorigin_set { return new xl_replorigin_set(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_replorigin_set { const o = reserve(n); return new xl_replorigin_set(reserved, o); }
  static palloc(n: number = 16): xl_replorigin_set { const o = allocator.take(allocator.current(), n); return new xl_replorigin_set(reserved, o); }
  static $size = 16;
}

export class xl_replorigin_drop extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get node_id(): ReplOriginId { return this.$m.getU16(this.$o); }
  set node_id(v: ReplOriginId) { this.$m.setU16(this.$o, v); }
  static of(p: any): xl_replorigin_drop { return p === null || p.constructor === xl_replorigin_drop ? p : p.$m !== undefined ? new xl_replorigin_drop(p.$m, p.$o) : asView(xl_replorigin_drop, p); }
  static at(p: Ptr, i: number): xl_replorigin_drop { return new xl_replorigin_drop(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): xl_replorigin_drop { return new xl_replorigin_drop(p.$m, p.$o + n); }
  static alloc(n: number = 2): xl_replorigin_drop { const o = reserve(n); return new xl_replorigin_drop(reserved, o); }
  static palloc(n: number = 2): xl_replorigin_drop { const o = allocator.take(allocator.current(), n); return new xl_replorigin_drop(reserved, o); }
  static $size = 2;
}

export class ReplOriginXactState extends Struct {
  origin$v: ReplOriginId = 0;
  origin$p: Arr<ReplOriginId> = null;
  get origin(): ReplOriginId { const p = this.origin$p; return p === null ? this.origin$v : p[0]; }
  set origin(v: ReplOriginId) { const p = this.origin$p; if (p === null) this.origin$v = v; else p[0] = v; }
  get origin$(): Arr<ReplOriginId> { return (this.origin$p ??= fieldBox(this.origin$v, "u16")); }
  origin_lsn: XLogRecPtr = 0;
  origin_timestamp: TimestampTz = 0n;
  $copy(s: any): void { this.origin = s.origin; this.origin_lsn = s.origin_lsn; this.origin_timestamp = s.origin_timestamp; }
  $clear(): void { this.origin = 0; this.origin_lsn = 0; this.origin_timestamp = 0n; }
  static at(p: ReplOriginXactState, i: number): ReplOriginXactState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["origin", 0, "u16", 0], ["origin_lsn", 8, "un64", 0], ["origin_timestamp", 16, "i64", 0]];
}
