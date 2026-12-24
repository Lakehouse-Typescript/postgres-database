import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { List } from '../nodes/pg_list.ts';
import type { SyncRepConfigData } from './syncrep.ts';

/** Token kinds. */

export type yytokentype = number;
export const YYEMPTY: number = -2;
export const YYEOF: number = 0;
export const YYerror: number = 256;
export const YYUNDEF: number = 257;
export const NAME: number = 258;
export const NUM: number = 259;
export const JUNK: number = 260;
export const ANY: number = 261;
export const FIRST: number = 262;

/** Value type. */
export class YYSTYPE extends Struct {
  str: Ptr = null;
  list: List = null;
  config: SyncRepConfigData = null;
  $copy(s: any): void { this.str = s.str; this.list = s.list; this.config = s.config; }
  $clear(): void { this.str = null; this.list = null; this.config = null; }
  static at(p: YYSTYPE, i: number): YYSTYPE { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["str", 0, "ptr", 0], ["list", 0, "ptr", 0], ["config", 0, "ptr", 0]];
}
