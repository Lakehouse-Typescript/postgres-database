import { LogicalRepRelation } from './logicalproto.ts';
import { Layout, bare, elemAt, fieldBox } from '../../runtime/c.ts';
import type { AttrMap } from '../access/attmap.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { Oid } from '../postgres_ext.ts';
import type { RelationData } from '../utils/rel.ts';
import type { Arr } from '../../runtime/c.ts';

export class LogicalRepRelMapEntry extends bare(LogicalRepRelation) {
  localrelvalid: boolean = false;
  /** local relation id */
  localreloid: Oid = 0;
  /** relcache entry (NULL when closed) */
  localrel: RelationData = null;
  /** map of local attributes to remote ones */
  attrmap: AttrMap = null;
  /** Can apply updates/deletes? */
  updatable: boolean = false;
  /** which index to use, or InvalidOid if none */
  localindexoid: Oid = 0;
  idxisreplident$v: boolean = false;
  idxisreplident$p: Arr<boolean> = null;
  get idxisreplident(): boolean { const p = this.idxisreplident$p; return p === null ? this.idxisreplident$v : p[0]; }
  set idxisreplident(v: boolean) { const p = this.idxisreplident$p; if (p === null) this.idxisreplident$v = v; else p[0] = v; }
  get idxisreplident$(): Arr<boolean> { return (this.idxisreplident$p ??= fieldBox(this.idxisreplident$v, "bool")); }
  state: number = 0;
  statelsn$v: XLogRecPtr = 0;
  statelsn$p: Arr<XLogRecPtr> = null;
  get statelsn(): XLogRecPtr { const p = this.statelsn$p; return p === null ? this.statelsn$v : p[0]; }
  set statelsn(v: XLogRecPtr) { const p = this.statelsn$p; if (p === null) this.statelsn$v = v; else p[0] = v; }
  get statelsn$(): Arr<XLogRecPtr> { return (this.statelsn$p ??= fieldBox(this.statelsn$v, "un64")); }
  constructor() { super(); this.remoteid$v = 0; this.remoteid$p = null; this.nspname = null; this.relname = null; this.natts = 0; this.attnames = null; this.atttyps = null; this.replident = 0; this.relkind = 0; this.attkeys = null; }
  $copy(s: any): void { super.$copy(s); this.localrelvalid = s.localrelvalid; this.localreloid = s.localreloid; this.localrel = s.localrel; this.attrmap = s.attrmap; this.updatable = s.updatable; this.localindexoid = s.localindexoid; this.idxisreplident = s.idxisreplident; this.state = s.state; this.statelsn = s.statelsn; }
  $clear(): void { super.$clear(); this.localrelvalid = false; this.localreloid = 0; this.localrel = null; this.attrmap = null; this.updatable = false; this.localindexoid = 0; this.idxisreplident = false; this.state = 0; this.statelsn = 0; }
  static at(p: LogicalRepRelMapEntry, i: number): LogicalRepRelMapEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["localrelvalid", 64, "bool", 0], ["localreloid", 68, "u32", 0], ["localrel", 72, "ptr", 0], ["attrmap", 80, "ptr", 0], ["updatable", 88, "bool", 0], ["localindexoid", 92, "u32", 0], ["idxisreplident", 96, "bool", 0], ["state", 97, "i8", 0], ["statelsn", 104, "un64", 0]];
}
