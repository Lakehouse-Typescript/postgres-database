import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class Trigger extends Struct {
  /** OID of trigger (pg_trigger row) */
  tgoid: Oid = 0;
  tgname: Ptr = null;
  tgfoid: Oid = 0;
  tgtype: number = 0;
  tgenabled: number = 0;
  tgisinternal: boolean = false;
  tgisclone: boolean = false;
  tgconstrrelid: Oid = 0;
  tgconstrindid: Oid = 0;
  tgconstraint: Oid = 0;
  tgdeferrable: boolean = false;
  tginitdeferred: boolean = false;
  tgnargs: number = 0;
  tgnattr: number = 0;
  tgattr: Arr<number> = null;
  tgargs: Arr<Ptr> = null;
  tgqual: Ptr = null;
  tgoldtable: Ptr = null;
  tgnewtable: Ptr = null;
  $copy(s: any): void { this.tgoid = s.tgoid; this.tgname = s.tgname; this.tgfoid = s.tgfoid; this.tgtype = s.tgtype; this.tgenabled = s.tgenabled; this.tgisinternal = s.tgisinternal; this.tgisclone = s.tgisclone; this.tgconstrrelid = s.tgconstrrelid; this.tgconstrindid = s.tgconstrindid; this.tgconstraint = s.tgconstraint; this.tgdeferrable = s.tgdeferrable; this.tginitdeferred = s.tginitdeferred; this.tgnargs = s.tgnargs; this.tgnattr = s.tgnattr; this.tgattr = s.tgattr; this.tgargs = s.tgargs; this.tgqual = s.tgqual; this.tgoldtable = s.tgoldtable; this.tgnewtable = s.tgnewtable; }
  $clear(): void { this.tgoid = 0; this.tgname = null; this.tgfoid = 0; this.tgtype = 0; this.tgenabled = 0; this.tgisinternal = false; this.tgisclone = false; this.tgconstrrelid = 0; this.tgconstrindid = 0; this.tgconstraint = 0; this.tgdeferrable = false; this.tginitdeferred = false; this.tgnargs = 0; this.tgnattr = 0; this.tgattr = null; this.tgargs = null; this.tgqual = null; this.tgoldtable = null; this.tgnewtable = null; }
  static at(p: Trigger, i: number): Trigger { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["tgoid", 0, "u32", 0], ["tgname", 8, "ptr", 0], ["tgfoid", 16, "u32", 0], ["tgtype", 20, "i16", 0], ["tgenabled", 22, "i8", 0], ["tgisinternal", 23, "bool", 0], ["tgisclone", 24, "bool", 0], ["tgconstrrelid", 28, "u32", 0], ["tgconstrindid", 32, "u32", 0], ["tgconstraint", 36, "u32", 0], ["tgdeferrable", 40, "bool", 0], ["tginitdeferred", 41, "bool", 0], ["tgnargs", 42, "i16", 0], ["tgnattr", 44, "i16", 0], ["tgattr", 48, "ptr", 0], ["tgargs", 56, "ptr", 0], ["tgqual", 64, "ptr", 0], ["tgoldtable", 72, "ptr", 0], ["tgnewtable", 80, "ptr", 0]];
}

export class TriggerDesc extends Struct {
  /** array of Trigger structs */
  triggers: Trigger = null;
  /** number of array entries */
  numtriggers: number = 0;
  trig_insert_before_row: boolean = false;
  trig_insert_after_row: boolean = false;
  trig_insert_instead_row: boolean = false;
  trig_insert_before_statement: boolean = false;
  trig_insert_after_statement: boolean = false;
  trig_update_before_row: boolean = false;
  trig_update_after_row: boolean = false;
  trig_update_instead_row: boolean = false;
  trig_update_before_statement: boolean = false;
  trig_update_after_statement: boolean = false;
  trig_delete_before_row: boolean = false;
  trig_delete_after_row: boolean = false;
  trig_delete_instead_row: boolean = false;
  trig_delete_before_statement: boolean = false;
  trig_delete_after_statement: boolean = false;
  trig_truncate_before_statement: boolean = false;
  trig_truncate_after_statement: boolean = false;
  trig_insert_new_table: boolean = false;
  trig_update_old_table: boolean = false;
  trig_update_new_table: boolean = false;
  trig_delete_old_table: boolean = false;
  $copy(s: any): void { this.triggers = s.triggers; this.numtriggers = s.numtriggers; this.trig_insert_before_row = s.trig_insert_before_row; this.trig_insert_after_row = s.trig_insert_after_row; this.trig_insert_instead_row = s.trig_insert_instead_row; this.trig_insert_before_statement = s.trig_insert_before_statement; this.trig_insert_after_statement = s.trig_insert_after_statement; this.trig_update_before_row = s.trig_update_before_row; this.trig_update_after_row = s.trig_update_after_row; this.trig_update_instead_row = s.trig_update_instead_row; this.trig_update_before_statement = s.trig_update_before_statement; this.trig_update_after_statement = s.trig_update_after_statement; this.trig_delete_before_row = s.trig_delete_before_row; this.trig_delete_after_row = s.trig_delete_after_row; this.trig_delete_instead_row = s.trig_delete_instead_row; this.trig_delete_before_statement = s.trig_delete_before_statement; this.trig_delete_after_statement = s.trig_delete_after_statement; this.trig_truncate_before_statement = s.trig_truncate_before_statement; this.trig_truncate_after_statement = s.trig_truncate_after_statement; this.trig_insert_new_table = s.trig_insert_new_table; this.trig_update_old_table = s.trig_update_old_table; this.trig_update_new_table = s.trig_update_new_table; this.trig_delete_old_table = s.trig_delete_old_table; }
  $clear(): void { this.triggers = null; this.numtriggers = 0; this.trig_insert_before_row = false; this.trig_insert_after_row = false; this.trig_insert_instead_row = false; this.trig_insert_before_statement = false; this.trig_insert_after_statement = false; this.trig_update_before_row = false; this.trig_update_after_row = false; this.trig_update_instead_row = false; this.trig_update_before_statement = false; this.trig_update_after_statement = false; this.trig_delete_before_row = false; this.trig_delete_after_row = false; this.trig_delete_instead_row = false; this.trig_delete_before_statement = false; this.trig_delete_after_statement = false; this.trig_truncate_before_statement = false; this.trig_truncate_after_statement = false; this.trig_insert_new_table = false; this.trig_update_old_table = false; this.trig_update_new_table = false; this.trig_delete_old_table = false; }
  static at(p: TriggerDesc, i: number): TriggerDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["triggers", 0, "ptr", 0], ["numtriggers", 8, "i32", 0], ["trig_insert_before_row", 12, "bool", 0], ["trig_insert_after_row", 13, "bool", 0], ["trig_insert_instead_row", 14, "bool", 0], ["trig_insert_before_statement", 15, "bool", 0], ["trig_insert_after_statement", 16, "bool", 0], ["trig_update_before_row", 17, "bool", 0], ["trig_update_after_row", 18, "bool", 0], ["trig_update_instead_row", 19, "bool", 0], ["trig_update_before_statement", 20, "bool", 0], ["trig_update_after_statement", 21, "bool", 0], ["trig_delete_before_row", 22, "bool", 0], ["trig_delete_after_row", 23, "bool", 0], ["trig_delete_instead_row", 24, "bool", 0], ["trig_delete_before_statement", 25, "bool", 0], ["trig_delete_after_statement", 26, "bool", 0], ["trig_truncate_before_statement", 27, "bool", 0], ["trig_truncate_after_statement", 28, "bool", 0], ["trig_insert_new_table", 29, "bool", 0], ["trig_update_old_table", 30, "bool", 0], ["trig_update_new_table", 31, "bool", 0], ["trig_delete_old_table", 32, "bool", 0]];
}
