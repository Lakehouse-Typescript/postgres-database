import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { IndexElem } from '../nodes/parsenodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';

/** Token kinds. */

export type yytokentype = number;
export const YYEMPTY: number = -2;
export const YYEOF: number = 0;
export const YYerror: number = 256;
export const YYUNDEF: number = 257;
export const ID: number = 258;
export const COMMA: number = 259;
export const EQUALS: number = 260;
export const LPAREN: number = 261;
export const RPAREN: number = 262;
export const NULLVAL: number = 263;
export const OPEN: number = 264;
export const XCLOSE: number = 265;
export const XCREATE: number = 266;
export const INSERT_TUPLE: number = 267;
export const XDECLARE: number = 268;
export const INDEX: number = 269;
export const ON: number = 270;
export const USING: number = 271;
export const XBUILD: number = 272;
export const INDICES: number = 273;
export const UNIQUE: number = 274;
export const XTOAST: number = 275;
export const OBJ_ID: number = 276;
export const XBOOTSTRAP: number = 277;
export const XSHARED_RELATION: number = 278;
export const XROWTYPE_OID: number = 279;
export const XFORCE: number = 280;
export const XNOT: number = 281;
export const XNULL: number = 282;

/** Value type. */
export class YYSTYPE extends Struct {
  list: List = null;
  ielem: IndexElem = null;
  str: Ptr = null;
  get kw(): Ptr { return this.str; }
  set kw(v: Ptr) { this.str = v; }
  ival: number = 0;
  oidval: Oid = 0;
  $copy(s: any): void { this.list = s.list; this.ielem = s.ielem; this.str = s.str; this.ival = s.ival; this.oidval = s.oidval; }
  $clear(): void { this.list = null; this.ielem = null; this.str = null; this.ival = 0; this.oidval = 0; }
  static at(p: YYSTYPE, i: number): YYSTYPE { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["list", 0, "ptr", 0], ["ielem", 0, "ptr", 0], ["str", 0, "ptr", 0], ["ival", 0, "i32", 0], ["oidval", 0, "u32", 0]];
}
