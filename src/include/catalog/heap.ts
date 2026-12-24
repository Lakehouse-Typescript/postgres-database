import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { Node } from '../nodes/nodes.ts';
import type { ConstrType } from '../nodes/parsenodes.ts';
import type { Oid } from '../postgres_ext.ts';

export const CHKATYPE_IS_VIRTUAL = 8;
export const CHKATYPE_ANYARRAY = 1;
export const CHKATYPE_ANYRECORD = 2;
export const CHKATYPE_IS_PARTKEY = 4;

export class RawColumnDefault extends Struct {
  /** attribute to attach default to */
  attnum: AttrNumber = 0;
  /** default value (untransformed parse tree) */
  raw_default: Node = null;
  /** attgenerated setting */
  generated: number = 0;
  $copy(s: any): void { this.attnum = s.attnum; this.raw_default = s.raw_default; this.generated = s.generated; }
  $clear(): void { this.attnum = 0; this.raw_default = null; this.generated = 0; }
  static at(p: RawColumnDefault, i: number): RawColumnDefault { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["attnum", 0, "i16", 0], ["raw_default", 8, "ptr", 0], ["generated", 16, "i8", 0]];
}

export class CookedConstraint extends Struct {
  contype: ConstrType = 0;
  /** constr OID if created, otherwise Invalid */
  conoid: Oid = 0;
  /** name, or NULL if none */
  name: Ptr = null;
  /** which attr (only for NOTNULL, DEFAULT) */
  attnum: AttrNumber = 0;
  /** transformed default or check expr */
  expr: Node = null;
  /** is enforced? (only for CHECK) */
  is_enforced: boolean = false;
  /** skip validation? (only for CHECK) */
  skip_validation: boolean = false;
  /** constraint has local (non-inherited) def */
  is_local: boolean = false;
  /** number of times constraint is inherited */
  inhcount: number = 0;
  is_no_inherit: boolean = false;
  $copy(s: any): void { this.contype = s.contype; this.conoid = s.conoid; this.name = s.name; this.attnum = s.attnum; this.expr = s.expr; this.is_enforced = s.is_enforced; this.skip_validation = s.skip_validation; this.is_local = s.is_local; this.inhcount = s.inhcount; this.is_no_inherit = s.is_no_inherit; }
  $clear(): void { this.contype = 0; this.conoid = 0; this.name = null; this.attnum = 0; this.expr = null; this.is_enforced = false; this.skip_validation = false; this.is_local = false; this.inhcount = 0; this.is_no_inherit = false; }
  static at(p: CookedConstraint, i: number): CookedConstraint { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["contype", 0, "e32", 0], ["conoid", 4, "u32", 0], ["name", 8, "ptr", 0], ["attnum", 16, "i16", 0], ["expr", 24, "ptr", 0], ["is_enforced", 32, "bool", 0], ["skip_validation", 33, "bool", 0], ["is_local", 34, "bool", 0], ["inhcount", 36, "i16", 0], ["is_no_inherit", 38, "bool", 0]];
}
