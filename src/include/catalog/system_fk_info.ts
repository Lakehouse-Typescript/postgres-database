import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class SysFKRelationship extends Struct {
  /** referencing catalog */
  fk_table: Oid = 0;
  /** referenced catalog */
  pk_table: Oid = 0;
  /** referencing column name(s) */
  fk_columns: Ptr = null;
  /** referenced column name(s) */
  pk_columns: Ptr = null;
  /** if true, last fk_column is an array */
  is_array: boolean = false;
  /** if true, fk_column can be zero */
  is_opt: boolean = false;
  $copy(s: any): void { this.fk_table = s.fk_table; this.pk_table = s.pk_table; this.fk_columns = s.fk_columns; this.pk_columns = s.pk_columns; this.is_array = s.is_array; this.is_opt = s.is_opt; }
  $clear(): void { this.fk_table = 0; this.pk_table = 0; this.fk_columns = null; this.pk_columns = null; this.is_array = false; this.is_opt = false; }
  static at(p: SysFKRelationship, i: number): SysFKRelationship { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["fk_table", 0, "u32", 0], ["pk_table", 4, "u32", 0], ["fk_columns", 8, "ptr", 0], ["pk_columns", 16, "ptr", 0], ["is_array", 24, "bool", 0], ["is_opt", 25, "bool", 0]];
}
