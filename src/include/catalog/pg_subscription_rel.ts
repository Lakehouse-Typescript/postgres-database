import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, fieldBox, reserve, reserved } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Arr } from '../../runtime/c.ts';

export class FormData_pg_subscription_rel extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Oid of subscription */
  get srsubid(): Oid { return this.$m.getU32(this.$o); }
  set srsubid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** Oid of relation */
  get srrelid(): Oid { return this.$m.getU32(this.$o + 4); }
  set srrelid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** state of the relation in subscription */
  get srsubstate(): number { return this.$m.getI8(this.$o + 8); }
  set srsubstate(v: number) { this.$m.setI8(this.$o + 8, v); }
  static of(p: any): FormData_pg_subscription_rel { return p === null || p.constructor === FormData_pg_subscription_rel ? p : p.$m !== undefined ? new FormData_pg_subscription_rel(p.$m, p.$o) : asView(FormData_pg_subscription_rel, p); }
  static at(p: Ptr, i: number): FormData_pg_subscription_rel { return new FormData_pg_subscription_rel(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): FormData_pg_subscription_rel { return new FormData_pg_subscription_rel(p.$m, p.$o + n); }
  static alloc(n: number = 12): FormData_pg_subscription_rel { const o = reserve(n); return new FormData_pg_subscription_rel(reserved, o); }
  static palloc(n: number = 12): FormData_pg_subscription_rel { const o = allocator.take(allocator.current(), n); return new FormData_pg_subscription_rel(reserved, o); }
  static $size = 12;
}

export class SubscriptionRelState extends Struct {
  relid$v: Oid = 0;
  relid$p: Arr<Oid> = null;
  get relid(): Oid { const p = this.relid$p; return p === null ? this.relid$v : p[0]; }
  set relid(v: Oid) { const p = this.relid$p; if (p === null) this.relid$v = v; else p[0] = v; }
  get relid$(): Arr<Oid> { return (this.relid$p ??= fieldBox(this.relid$v, "u32")); }
  lsn: XLogRecPtr = 0;
  state: number = 0;
  $copy(s: any): void { this.relid = s.relid; this.lsn = s.lsn; this.state = s.state; }
  $clear(): void { this.relid = 0; this.lsn = 0; this.state = 0; }
  static at(p: SubscriptionRelState, i: number): SubscriptionRelState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["relid", 0, "u32", 0], ["lsn", 8, "un64", 0], ["state", 16, "i8", 0]];
}

/**
 * Holds local sequence identity and corresponding publisher values used during
 * sequence synchronization.
 */
export class LogicalRepSequenceInfo extends Struct {
  seqname: Ptr = null;
  nspname: Ptr = null;
  localrelid: Oid = 0;
  page_lsn: XLogRecPtr = 0;
  last_value: bigint = 0n;
  is_called: boolean = false;
  found_on_pub: boolean = false;
  $copy(s: any): void { this.seqname = s.seqname; this.nspname = s.nspname; this.localrelid = s.localrelid; this.page_lsn = s.page_lsn; this.last_value = s.last_value; this.is_called = s.is_called; this.found_on_pub = s.found_on_pub; }
  $clear(): void { this.seqname = null; this.nspname = null; this.localrelid = 0; this.page_lsn = 0; this.last_value = 0n; this.is_called = false; this.found_on_pub = false; }
  static at(p: LogicalRepSequenceInfo, i: number): LogicalRepSequenceInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["seqname", 0, "ptr", 0], ["nspname", 8, "ptr", 0], ["localrelid", 16, "u32", 0], ["page_lsn", 24, "un64", 0], ["last_value", 32, "i64", 0], ["is_called", 40, "bool", 0], ["found_on_pub", 41, "bool", 0]];
}
