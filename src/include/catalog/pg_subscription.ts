import { NameData } from '../c.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, reserve, reserved } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_subscription extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get subdbid(): Oid { return this.$m.getU32(this.$o + 4); }
  set subdbid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get subskiplsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 8); }
  set subskiplsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 8, v); }
  /** Name of the subscription */
  get subname(): NameData { return new NameData(this.$m, this.$o + 16); }
  set subname(v: NameData) { this.subname.$set(v); }
  /** Owner of the subscription */
  get subowner(): Oid { return this.$m.getU32(this.$o + 80); }
  set subowner(v: Oid) { this.$m.setU32(this.$o + 80, v); }
  get subenabled(): boolean { return this.$m.getBool(this.$o + 84); }
  set subenabled(v: boolean) { this.$m.setBool(this.$o + 84, v); }
  get subbinary(): boolean { return this.$m.getBool(this.$o + 85); }
  set subbinary(v: boolean) { this.$m.setBool(this.$o + 85, v); }
  get substream(): number { return this.$m.getI8(this.$o + 86); }
  set substream(v: number) { this.$m.setI8(this.$o + 86, v); }
  /** Stream two-phase transactions */
  get subtwophasestate(): number { return this.$m.getI8(this.$o + 87); }
  set subtwophasestate(v: number) { this.$m.setI8(this.$o + 87, v); }
  get subdisableonerr(): boolean { return this.$m.getBool(this.$o + 88); }
  set subdisableonerr(v: boolean) { this.$m.setBool(this.$o + 88, v); }
  /** Must connection use a password? */
  get subpasswordrequired(): boolean { return this.$m.getBool(this.$o + 89); }
  set subpasswordrequired(v: boolean) { this.$m.setBool(this.$o + 89, v); }
  get subrunasowner(): boolean { return this.$m.getBool(this.$o + 90); }
  set subrunasowner(v: boolean) { this.$m.setBool(this.$o + 90, v); }
  get subfailover(): boolean { return this.$m.getBool(this.$o + 91); }
  set subfailover(v: boolean) { this.$m.setBool(this.$o + 91, v); }
  get subretaindeadtuples(): boolean { return this.$m.getBool(this.$o + 92); }
  set subretaindeadtuples(v: boolean) { this.$m.setBool(this.$o + 92, v); }
  get submaxretention(): number { return this.$m.getI32(this.$o + 96); }
  set submaxretention(v: number) { this.$m.setI32(this.$o + 96, v); }
  get subretentionactive(): boolean { return this.$m.getBool(this.$o + 100); }
  set subretentionactive(v: boolean) { this.$m.setBool(this.$o + 100, v); }
  get subserver(): Oid { return this.$m.getU32(this.$o + 104); }
  set subserver(v: Oid) { this.$m.setU32(this.$o + 104, v); }
  static of(p: any): FormData_pg_subscription { return p === null || p.constructor === FormData_pg_subscription ? p : p.$m !== undefined ? new FormData_pg_subscription(p.$m, p.$o) : asView(FormData_pg_subscription, p); }
  static at(p: Ptr, i: number): FormData_pg_subscription { return new FormData_pg_subscription(p.$m, p.$o + i * 112); }
  static from(p: Ptr, n: number): FormData_pg_subscription { return new FormData_pg_subscription(p.$m, p.$o + n); }
  static alloc(n: number = 112): FormData_pg_subscription { const o = reserve(n); return new FormData_pg_subscription(reserved, o); }
  static palloc(n: number = 112): FormData_pg_subscription { const o = allocator.take(allocator.current(), n); return new FormData_pg_subscription(reserved, o); }
  static $size = 112;
}

export class Subscription extends Struct {
  /** mem cxt containing this subscription */
  cxt: MemoryContextData = null;
  /** Oid of the subscription */
  oid: Oid = 0;
  dbid: Oid = 0;
  skiplsn: XLogRecPtr = 0;
  /** Name of the subscription */
  name: Ptr = null;
  /** Oid of the subscription owner */
  owner: Oid = 0;
  /** Is the subscription owner a superuser? */
  ownersuperuser: boolean = false;
  /** Indicates if the subscription is enabled */
  enabled: boolean = false;
  binary: boolean = false;
  stream: number = 0;
  /** Allow streaming two-phase transactions */
  twophasestate: number = 0;
  disableonerr: boolean = false;
  /** Must connection use a password? */
  passwordrequired: boolean = false;
  /** Run replication as subscription owner */
  runasowner: boolean = false;
  failover: boolean = false;
  retaindeadtuples: boolean = false;
  maxretention: number = 0;
  retentionactive: boolean = false;
  /** Name of the replication slot */
  slotname: Ptr = null;
  /** Synchronous commit setting for worker */
  synccommit: Ptr = null;
  /** wal_receiver_timeout setting for worker */
  walrcvtimeout: Ptr = null;
  /** List of publication names to subscribe to */
  publications: List = null;
  origin: Ptr = null;
  $copy(s: any): void { this.cxt = s.cxt; this.oid = s.oid; this.dbid = s.dbid; this.skiplsn = s.skiplsn; this.name = s.name; this.owner = s.owner; this.ownersuperuser = s.ownersuperuser; this.enabled = s.enabled; this.binary = s.binary; this.stream = s.stream; this.twophasestate = s.twophasestate; this.disableonerr = s.disableonerr; this.passwordrequired = s.passwordrequired; this.runasowner = s.runasowner; this.failover = s.failover; this.retaindeadtuples = s.retaindeadtuples; this.maxretention = s.maxretention; this.retentionactive = s.retentionactive; this.slotname = s.slotname; this.synccommit = s.synccommit; this.walrcvtimeout = s.walrcvtimeout; this.publications = s.publications; this.origin = s.origin; }
  $clear(): void { this.cxt = null; this.oid = 0; this.dbid = 0; this.skiplsn = 0; this.name = null; this.owner = 0; this.ownersuperuser = false; this.enabled = false; this.binary = false; this.stream = 0; this.twophasestate = 0; this.disableonerr = false; this.passwordrequired = false; this.runasowner = false; this.failover = false; this.retaindeadtuples = false; this.maxretention = 0; this.retentionactive = false; this.slotname = null; this.synccommit = null; this.walrcvtimeout = null; this.publications = null; this.origin = null; }
  static at(p: Subscription, i: number): Subscription { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["cxt", 0, "ptr", 0], ["oid", 8, "u32", 0], ["dbid", 12, "u32", 0], ["skiplsn", 16, "un64", 0], ["name", 24, "ptr", 0], ["owner", 32, "u32", 0], ["ownersuperuser", 36, "bool", 0], ["enabled", 37, "bool", 0], ["binary", 38, "bool", 0], ["stream", 39, "i8", 0], ["twophasestate", 40, "i8", 0], ["disableonerr", 41, "bool", 0], ["passwordrequired", 42, "bool", 0], ["runasowner", 43, "bool", 0], ["failover", 44, "bool", 0], ["retaindeadtuples", 45, "bool", 0], ["maxretention", 48, "i32", 0], ["retentionactive", 52, "bool", 0], ["slotname", 56, "ptr", 0], ["synccommit", 64, "ptr", 0], ["walrcvtimeout", 72, "ptr", 0], ["publications", 80, "ptr", 0], ["origin", 88, "ptr", 0]];
}
