import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { Node } from '../nodes/nodes.ts';
import type { DefElem } from '../nodes/parsenodes.ts';
import type { List } from '../nodes/pg_list.ts';

/** Token kinds. */

export type yytokentype = number;
export const YYEMPTY: number = -2;
export const YYEOF: number = 0;
export const YYerror: number = 256;
export const YYUNDEF: number = 257;
export const SCONST: number = 258;
export const IDENT: number = 259;
export const UCONST: number = 260;
export const RECPTR: number = 261;
export const K_BASE_BACKUP: number = 262;
export const K_IDENTIFY_SYSTEM: number = 263;
export const K_READ_REPLICATION_SLOT: number = 264;
export const K_SHOW: number = 265;
export const K_START_REPLICATION: number = 266;
export const K_CREATE_REPLICATION_SLOT: number = 267;
export const K_DROP_REPLICATION_SLOT: number = 268;
export const K_ALTER_REPLICATION_SLOT: number = 269;
export const K_TIMELINE_HISTORY: number = 270;
export const K_WAIT: number = 271;
export const K_TIMELINE: number = 272;
export const K_PHYSICAL: number = 273;
export const K_LOGICAL: number = 274;
export const K_SLOT: number = 275;
export const K_RESERVE_WAL: number = 276;
export const K_TEMPORARY: number = 277;
export const K_TWO_PHASE: number = 278;
export const K_EXPORT_SNAPSHOT: number = 279;
export const K_NOEXPORT_SNAPSHOT: number = 280;
export const K_USE_SNAPSHOT: number = 281;
export const K_UPLOAD_MANIFEST: number = 282;

/** Value type. */
export class YYSTYPE extends Struct {
  str: Ptr = null;
  boolval: boolean = false;
  uintval: number = 0;
  recptr: XLogRecPtr = 0;
  node: Node = null;
  list: List = null;
  defelt: DefElem = null;
  $copy(s: any): void { this.str = s.str; this.boolval = s.boolval; this.uintval = s.uintval; this.recptr = s.recptr; this.node = s.node; this.list = s.list; this.defelt = s.defelt; }
  $clear(): void { this.str = null; this.boolval = false; this.uintval = 0; this.recptr = 0; this.node = null; this.list = null; this.defelt = null; }
  static at(p: YYSTYPE, i: number): YYSTYPE { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["str", 0, "ptr", 0], ["boolval", 0, "bool", 0], ["uintval", 0, "u32", 0], ["recptr", 0, "un64", 0], ["node", 0, "ptr", 0], ["list", 0, "ptr", 0], ["defelt", 0, "ptr", 0]];
}
