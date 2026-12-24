import { ObjectAddress } from '../catalog/objectaddress.ts';
import { Arr, Layout, Struct, bare, elemAt } from '../../runtime/c.ts';
import type { Node } from '../nodes/nodes.ts';
import type { ObjectType } from '../nodes/parsenodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';
import type { InternalGrant } from '../utils/aclchk_internal.ts';

/** Support for keeping track of collected commands. */

export const SCT_Simple: number = 0;
export const SCT_AlterTable: number = 1;
export const SCT_Grant: number = 2;
export const SCT_AlterOpFamily: number = 3;
export const SCT_AlterDefaultPrivileges: number = 4;
export const SCT_CreateOpClass: number = 5;
export const SCT_AlterTSConfig: number = 6;
export type CollectedCommandType = number;

/** For ALTER TABLE commands, we keep a list of the subcommands therein. */
export class CollectedATSubcmd extends bare(ObjectAddress) {
  parsetree: Node = null;
  constructor() { super(); this.classId = 0; this.objectId = 0; this.objectSubId = 0; }
  $copy(s: any): void { super.$copy(s); this.parsetree = s.parsetree; }
  $clear(): void { super.$clear(); this.parsetree = null; }
  static at(p: CollectedATSubcmd, i: number): CollectedATSubcmd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["parsetree", 16, "ptr", 0]];
}

export class CollectedCommand extends Struct {
  type: CollectedCommandType = 0;
  in_extension: boolean = false;
  parsetree: Node = null;
  d: CollectedCommand_d = new CollectedCommand_d();
  /** when nested */
  parent: CollectedCommand = null;
  $copy(s: any): void { this.type = s.type; this.in_extension = s.in_extension; this.parsetree = s.parsetree; this.d.$set(s.d); this.parent = s.parent; }
  $clear(): void { this.type = 0; this.in_extension = false; this.parsetree = null; this.d.$zero(); this.parent = null; }
  static at(p: CollectedCommand, i: number): CollectedCommand { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["in_extension", 4, "bool", 0], ["parsetree", 8, "ptr", 0], ["d", 16, "obj", 0, () => CollectedCommand_d], ["parent", 48, "ptr", 0]];
}

export class CollectedCommand_d extends Struct {
  $simple: CollectedCommand_d_simple = undefined;
  get simple(): CollectedCommand_d_simple { return (this.$simple ??= new CollectedCommand_d_simple()); }
  set simple(v: CollectedCommand_d_simple) { this.simple.$set(v); }
  $alterTable: CollectedCommand_d_alterTable = undefined;
  get alterTable(): CollectedCommand_d_alterTable { return (this.$alterTable ??= new CollectedCommand_d_alterTable()); }
  set alterTable(v: CollectedCommand_d_alterTable) { this.alterTable.$set(v); }
  $grant: CollectedCommand_d_grant = undefined;
  get grant(): CollectedCommand_d_grant { return (this.$grant ??= new CollectedCommand_d_grant()); }
  set grant(v: CollectedCommand_d_grant) { this.grant.$set(v); }
  $opfam: CollectedCommand_d_opfam = undefined;
  get opfam(): CollectedCommand_d_opfam { return (this.$opfam ??= new CollectedCommand_d_opfam()); }
  set opfam(v: CollectedCommand_d_opfam) { this.opfam.$set(v); }
  $createopc: CollectedCommand_d_createopc = undefined;
  get createopc(): CollectedCommand_d_createopc { return (this.$createopc ??= new CollectedCommand_d_createopc()); }
  set createopc(v: CollectedCommand_d_createopc) { this.createopc.$set(v); }
  $atscfg: CollectedCommand_d_atscfg = undefined;
  get atscfg(): CollectedCommand_d_atscfg { return (this.$atscfg ??= new CollectedCommand_d_atscfg()); }
  set atscfg(v: CollectedCommand_d_atscfg) { this.atscfg.$set(v); }
  $defprivs: CollectedCommand_d_defprivs = undefined;
  get defprivs(): CollectedCommand_d_defprivs { return (this.$defprivs ??= new CollectedCommand_d_defprivs()); }
  set defprivs(v: CollectedCommand_d_defprivs) { this.defprivs.$set(v); }
  $copy(s: any): void { if (s.$simple !== undefined) this.simple.$set(s.$simple); if (s.$alterTable !== undefined) this.alterTable.$set(s.$alterTable); if (s.$grant !== undefined) this.grant.$set(s.$grant); if (s.$opfam !== undefined) this.opfam.$set(s.$opfam); if (s.$createopc !== undefined) this.createopc.$set(s.$createopc); if (s.$atscfg !== undefined) this.atscfg.$set(s.$atscfg); if (s.$defprivs !== undefined) this.defprivs.$set(s.$defprivs); }
  $clear(): void { this.$simple = undefined; this.$alterTable = undefined; this.$grant = undefined; this.$opfam = undefined; this.$createopc = undefined; this.$atscfg = undefined; this.$defprivs = undefined; }
  static at(p: CollectedCommand_d, i: number): CollectedCommand_d { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["simple", 0, "lazy", 0], ["alterTable", 0, "lazy", 0], ["grant", 0, "lazy", 0], ["opfam", 0, "lazy", 0], ["createopc", 0, "lazy", 0], ["atscfg", 0, "lazy", 0], ["defprivs", 0, "lazy", 0]];
}

/** most commands */
export class CollectedCommand_d_simple extends bare(ObjectAddress) {
  secondaryObject: ObjectAddress = new ObjectAddress();
  constructor() { super(); this.classId = 0; this.objectId = 0; this.objectSubId = 0; }
  $copy(s: any): void { super.$copy(s); this.secondaryObject.$set(s.secondaryObject); }
  $clear(): void { super.$clear(); this.secondaryObject.$zero(); }
  static at(p: CollectedCommand_d_simple, i: number): CollectedCommand_d_simple { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["secondaryObject", 12, "obj", 0, () => ObjectAddress]];
}

/** ALTER TABLE, and internal uses thereof */
export class CollectedCommand_d_alterTable extends Struct {
  objectId: Oid = 0;
  classId: Oid = 0;
  subcmds: List = null;
  $copy(s: any): void { this.objectId = s.objectId; this.classId = s.classId; this.subcmds = s.subcmds; }
  $clear(): void { this.objectId = 0; this.classId = 0; this.subcmds = null; }
  static at(p: CollectedCommand_d_alterTable, i: number): CollectedCommand_d_alterTable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["objectId", 0, "u32", 0], ["classId", 4, "u32", 0], ["subcmds", 8, "ptr", 0]];
}

/** GRANT / REVOKE */
export class CollectedCommand_d_grant extends Struct {
  istmt: InternalGrant = null;
  $copy(s: any): void { this.istmt = s.istmt; }
  $clear(): void { this.istmt = null; }
  static at(p: CollectedCommand_d_grant, i: number): CollectedCommand_d_grant { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["istmt", 0, "ptr", 0]];
}

/** ALTER OPERATOR FAMILY */
export class CollectedCommand_d_opfam extends bare(ObjectAddress) {
  operators: List = null;
  procedures: List = null;
  constructor() { super(); this.classId = 0; this.objectId = 0; this.objectSubId = 0; }
  $copy(s: any): void { super.$copy(s); this.operators = s.operators; this.procedures = s.procedures; }
  $clear(): void { super.$clear(); this.operators = null; this.procedures = null; }
  static at(p: CollectedCommand_d_opfam, i: number): CollectedCommand_d_opfam { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["operators", 16, "ptr", 0], ["procedures", 24, "ptr", 0]];
}

/** CREATE OPERATOR CLASS */
export class CollectedCommand_d_createopc extends bare(ObjectAddress) {
  operators: List = null;
  procedures: List = null;
  constructor() { super(); this.classId = 0; this.objectId = 0; this.objectSubId = 0; }
  $copy(s: any): void { super.$copy(s); this.operators = s.operators; this.procedures = s.procedures; }
  $clear(): void { super.$clear(); this.operators = null; this.procedures = null; }
  static at(p: CollectedCommand_d_createopc, i: number): CollectedCommand_d_createopc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["operators", 16, "ptr", 0], ["procedures", 24, "ptr", 0]];
}

/** ALTER TEXT SEARCH CONFIGURATION ADD/ALTER/DROP MAPPING */
export class CollectedCommand_d_atscfg extends bare(ObjectAddress) {
  dictIds: Arr<Oid> = null;
  ndicts: number = 0;
  constructor() { super(); this.classId = 0; this.objectId = 0; this.objectSubId = 0; }
  $copy(s: any): void { super.$copy(s); this.dictIds = s.dictIds; this.ndicts = s.ndicts; }
  $clear(): void { super.$clear(); this.dictIds = null; this.ndicts = 0; }
  static at(p: CollectedCommand_d_atscfg, i: number): CollectedCommand_d_atscfg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["dictIds", 16, "ptr", 0], ["ndicts", 24, "i32", 0]];
}

/** ALTER DEFAULT PRIVILEGES */
export class CollectedCommand_d_defprivs extends Struct {
  objtype: ObjectType = 0;
  $copy(s: any): void { this.objtype = s.objtype; }
  $clear(): void { this.objtype = 0; }
  static at(p: CollectedCommand_d_defprivs, i: number): CollectedCommand_d_defprivs { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["objtype", 0, "e32", 0]];
}
