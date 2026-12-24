import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { AfterTriggersTableData } from '../../backend/commands/trigger.ts';
import type { Tuplestorestate } from '../../backend/utils/sort/tuplestore.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { TupleTableSlot } from '../executor/tuptable.ts';
import type { Bitmapset } from '../nodes/bitmapset.ts';
import type { NodeTag } from '../nodes/nodes.ts';
import type { RelationData } from '../utils/rel.ts';
import type { Trigger } from '../utils/reltrigger.ts';

export const TRIGGER_FIRES_ON_ORIGIN = 79;
export const TRIGGER_DISABLED = 68;
export const SESSION_REPLICATION_ROLE_REPLICA = 1;
export const TRIGGER_FIRES_ON_REPLICA = 82;
export const TRIGGER_FIRES_ALWAYS = 65;
export const RI_TRIGGER_PK = 1;
export const RI_TRIGGER_FK = 2;
export const TRIGGER_EVENT_INSERT = 0;
export const TRIGGER_EVENT_ROW = 4;
export const SESSION_REPLICATION_ROLE_ORIGIN = 0;
export const TRIGGER_EVENT_BEFORE = 8;
export const TRIGGER_EVENT_INSTEAD = 16;
export const TRIGGER_EVENT_DELETE = 1;
export const TRIGGER_EVENT_UPDATE = 2;
export const TRIGGER_EVENT_TRUNCATE = 3;
export const AFTER_TRIGGER_DEFERRABLE = 32;
export const AFTER_TRIGGER_INITDEFERRED = 64;
export const TRIGGER_EVENT_OPMASK = 3;
export const RI_TRIGGER_NONE = 0;
export const SESSION_REPLICATION_ROLE_LOCAL = 2;
export type TriggerEvent = number;

export class TriggerData extends Struct {
  type: NodeTag = 0;
  tg_event: TriggerEvent = 0;
  tg_relation: RelationData = null;
  tg_trigtuple: HeapTupleData = null;
  tg_newtuple: HeapTupleData = null;
  tg_trigger: Trigger = null;
  tg_trigslot: TupleTableSlot = null;
  tg_newslot: TupleTableSlot = null;
  tg_oldtable: Tuplestorestate = null;
  tg_newtable: Tuplestorestate = null;
  tg_updatedcols: Bitmapset = null;
  $copy(s: any): void { this.type = s.type; this.tg_event = s.tg_event; this.tg_relation = s.tg_relation; this.tg_trigtuple = s.tg_trigtuple; this.tg_newtuple = s.tg_newtuple; this.tg_trigger = s.tg_trigger; this.tg_trigslot = s.tg_trigslot; this.tg_newslot = s.tg_newslot; this.tg_oldtable = s.tg_oldtable; this.tg_newtable = s.tg_newtable; this.tg_updatedcols = s.tg_updatedcols; }
  $clear(): void { this.type = 0; this.tg_event = 0; this.tg_relation = null; this.tg_trigtuple = null; this.tg_newtuple = null; this.tg_trigger = null; this.tg_trigslot = null; this.tg_newslot = null; this.tg_oldtable = null; this.tg_newtable = null; this.tg_updatedcols = null; }
  static at(p: TriggerData, i: number): TriggerData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["type", 0, "e32", 0], ["tg_event", 4, "u32", 0], ["tg_relation", 8, "ptr", 0], ["tg_trigtuple", 16, "ptr", 0], ["tg_newtuple", 24, "ptr", 0], ["tg_trigger", 32, "ptr", 0], ["tg_trigslot", 40, "ptr", 0], ["tg_newslot", 48, "ptr", 0], ["tg_oldtable", 56, "ptr", 0], ["tg_newtable", 64, "ptr", 0], ["tg_updatedcols", 72, "ptr", 0]];
}

export class TransitionCaptureState extends Struct {
  tcs_delete_old_table: boolean = false;
  tcs_update_old_table: boolean = false;
  tcs_update_new_table: boolean = false;
  tcs_insert_new_table: boolean = false;
  tcs_original_insert_tuple: TupleTableSlot = null;
  tcs_insert_private: AfterTriggersTableData = null;
  tcs_update_private: AfterTriggersTableData = null;
  tcs_delete_private: AfterTriggersTableData = null;
  $copy(s: any): void { this.tcs_delete_old_table = s.tcs_delete_old_table; this.tcs_update_old_table = s.tcs_update_old_table; this.tcs_update_new_table = s.tcs_update_new_table; this.tcs_insert_new_table = s.tcs_insert_new_table; this.tcs_original_insert_tuple = s.tcs_original_insert_tuple; this.tcs_insert_private = s.tcs_insert_private; this.tcs_update_private = s.tcs_update_private; this.tcs_delete_private = s.tcs_delete_private; }
  $clear(): void { this.tcs_delete_old_table = false; this.tcs_update_old_table = false; this.tcs_update_new_table = false; this.tcs_insert_new_table = false; this.tcs_original_insert_tuple = null; this.tcs_insert_private = null; this.tcs_update_private = null; this.tcs_delete_private = null; }
  static at(p: TransitionCaptureState, i: number): TransitionCaptureState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["tcs_delete_old_table", 0, "bool", 0], ["tcs_update_old_table", 1, "bool", 0], ["tcs_update_new_table", 2, "bool", 0], ["tcs_insert_new_table", 3, "bool", 0], ["tcs_original_insert_tuple", 8, "ptr", 0], ["tcs_insert_private", 16, "ptr", 0], ["tcs_update_private", 24, "ptr", 0], ["tcs_delete_private", 32, "ptr", 0]];
}
