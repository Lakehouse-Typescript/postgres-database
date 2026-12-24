import { NameData } from '../c.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, bare, elemAt, reserve, reserved } from '../../runtime/c.ts';
import type { PublishGencolsType } from './pg_publication_d.ts';
import type { Node } from '../nodes/nodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';
import type { RelationData } from '../utils/rel.ts';

/**
 * Expected values for pub_partopt parameter of
 * GetIncludedPublicationRelations(), which allows callers to specify which
 * partitions of partitioned tables mentioned in the publication they expect to
 * see.
 *
 * ROOT:  only the table explicitly mentioned in the publication
 * LEAF:  only leaf partitions in given tree
 * ALL:  all partitions in given tree
 */

export const PUBLICATION_PART_ROOT: number = 0;
export const PUBLICATION_PART_LEAF: number = 1;
export const PUBLICATION_PART_ALL: number = 2;
export type PublicationPartOpt = number;

export class FormData_pg_publication extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** name of the publication */
  get pubname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set pubname(v: NameData) { this.pubname.$set(v); }
  /** publication owner */
  get pubowner(): Oid { return this.$m.getU32(this.$o + 68); }
  set pubowner(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get puballtables(): boolean { return this.$m.getBool(this.$o + 72); }
  set puballtables(v: boolean) { this.$m.setBool(this.$o + 72, v); }
  get puballsequences(): boolean { return this.$m.getBool(this.$o + 73); }
  set puballsequences(v: boolean) { this.$m.setBool(this.$o + 73, v); }
  get pubinsert(): boolean { return this.$m.getBool(this.$o + 74); }
  set pubinsert(v: boolean) { this.$m.setBool(this.$o + 74, v); }
  get pubupdate(): boolean { return this.$m.getBool(this.$o + 75); }
  set pubupdate(v: boolean) { this.$m.setBool(this.$o + 75, v); }
  get pubdelete(): boolean { return this.$m.getBool(this.$o + 76); }
  set pubdelete(v: boolean) { this.$m.setBool(this.$o + 76, v); }
  get pubtruncate(): boolean { return this.$m.getBool(this.$o + 77); }
  set pubtruncate(v: boolean) { this.$m.setBool(this.$o + 77, v); }
  get pubviaroot(): boolean { return this.$m.getBool(this.$o + 78); }
  set pubviaroot(v: boolean) { this.$m.setBool(this.$o + 78, v); }
  get pubgencols(): number { return this.$m.getI8(this.$o + 79); }
  set pubgencols(v: number) { this.$m.setI8(this.$o + 79, v); }
  static of(p: any): FormData_pg_publication { return p === null || p.constructor === FormData_pg_publication ? p : p.$m !== undefined ? new FormData_pg_publication(p.$m, p.$o) : asView(FormData_pg_publication, p); }
  static at(p: Ptr, i: number): FormData_pg_publication { return new FormData_pg_publication(p.$m, p.$o + i * 80); }
  static from(p: Ptr, n: number): FormData_pg_publication { return new FormData_pg_publication(p.$m, p.$o + n); }
  static alloc(n: number = 80): FormData_pg_publication { const o = reserve(n); return new FormData_pg_publication(reserved, o); }
  static palloc(n: number = 80): FormData_pg_publication { const o = allocator.take(allocator.current(), n); return new FormData_pg_publication(reserved, o); }
  static $size = 80;
}

export class PublicationActions extends Struct {
  pubinsert: boolean = false;
  pubupdate: boolean = false;
  pubdelete: boolean = false;
  pubtruncate: boolean = false;
  $copy(s: any): void { this.pubinsert = s.pubinsert; this.pubupdate = s.pubupdate; this.pubdelete = s.pubdelete; this.pubtruncate = s.pubtruncate; }
  $clear(): void { this.pubinsert = false; this.pubupdate = false; this.pubdelete = false; this.pubtruncate = false; }
  static at(p: PublicationActions, i: number): PublicationActions { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["pubinsert", 0, "bool", 0], ["pubupdate", 1, "bool", 0], ["pubdelete", 2, "bool", 0], ["pubtruncate", 3, "bool", 0]];
}

export class PublicationDesc extends bare(PublicationActions) {
  rf_valid_for_update: boolean = false;
  rf_valid_for_delete: boolean = false;
  cols_valid_for_update: boolean = false;
  cols_valid_for_delete: boolean = false;
  gencols_valid_for_update: boolean = false;
  gencols_valid_for_delete: boolean = false;
  constructor() { super(); this.pubinsert = false; this.pubupdate = false; this.pubdelete = false; this.pubtruncate = false; }
  $copy(s: any): void { super.$copy(s); this.rf_valid_for_update = s.rf_valid_for_update; this.rf_valid_for_delete = s.rf_valid_for_delete; this.cols_valid_for_update = s.cols_valid_for_update; this.cols_valid_for_delete = s.cols_valid_for_delete; this.gencols_valid_for_update = s.gencols_valid_for_update; this.gencols_valid_for_delete = s.gencols_valid_for_delete; }
  $clear(): void { super.$clear(); this.rf_valid_for_update = false; this.rf_valid_for_delete = false; this.cols_valid_for_update = false; this.cols_valid_for_delete = false; this.gencols_valid_for_update = false; this.gencols_valid_for_delete = false; }
  static at(p: PublicationDesc, i: number): PublicationDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 10;
  static $layout: Layout = [["rf_valid_for_update", 4, "bool", 0], ["rf_valid_for_delete", 5, "bool", 0], ["cols_valid_for_update", 6, "bool", 0], ["cols_valid_for_delete", 7, "bool", 0], ["gencols_valid_for_update", 8, "bool", 0], ["gencols_valid_for_delete", 9, "bool", 0]];
}

export class Publication extends Struct {
  oid: Oid = 0;
  name: Ptr = null;
  alltables: boolean = false;
  allsequences: boolean = false;
  pubviaroot: boolean = false;
  pubgencols_type: PublishGencolsType = 0;
  pubactions: PublicationActions = new PublicationActions();
  $copy(s: any): void { this.oid = s.oid; this.name = s.name; this.alltables = s.alltables; this.allsequences = s.allsequences; this.pubviaroot = s.pubviaroot; this.pubgencols_type = s.pubgencols_type; this.pubactions.$set(s.pubactions); }
  $clear(): void { this.oid = 0; this.name = null; this.alltables = false; this.allsequences = false; this.pubviaroot = false; this.pubgencols_type = 0; this.pubactions.$zero(); }
  static at(p: Publication, i: number): Publication { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["oid", 0, "u32", 0], ["name", 8, "ptr", 0], ["alltables", 16, "bool", 0], ["allsequences", 17, "bool", 0], ["pubviaroot", 18, "bool", 0], ["pubgencols_type", 20, "e32", 0], ["pubactions", 24, "obj", 0, () => PublicationActions]];
}

export class PublicationRelInfo extends Struct {
  relation: RelationData = null;
  whereClause: Node = null;
  columns: List = null;
  except: boolean = false;
  $copy(s: any): void { this.relation = s.relation; this.whereClause = s.whereClause; this.columns = s.columns; this.except = s.except; }
  $clear(): void { this.relation = null; this.whereClause = null; this.columns = null; this.except = false; }
  static at(p: PublicationRelInfo, i: number): PublicationRelInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["relation", 0, "ptr", 0], ["whereClause", 8, "ptr", 0], ["columns", 16, "ptr", 0], ["except", 24, "bool", 0]];
}
