import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { Bitmapset } from '../nodes/bitmapset.ts';
import type { Oid } from '../postgres_ext.ts';

export const EVT_DDLCommandStart: number = 0;
export const EVT_DDLCommandEnd: number = 1;
export const EVT_SQLDrop: number = 2;
export const EVT_TableRewrite: number = 3;
export const EVT_Login: number = 4;
export type EventTriggerEvent = number;

export class EventTriggerCacheItem extends Struct {
  /** function to be called */
  fnoid: Oid = 0;
  /** as SESSION_REPLICATION_ROLE_* */
  enabled: number = 0;
  /** command tags, or NULL if empty */
  tagset: Bitmapset = null;
  $copy(s: any): void { this.fnoid = s.fnoid; this.enabled = s.enabled; this.tagset = s.tagset; }
  $clear(): void { this.fnoid = 0; this.enabled = 0; this.tagset = null; }
  static at(p: EventTriggerCacheItem, i: number): EventTriggerCacheItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["fnoid", 0, "u32", 0], ["enabled", 4, "i8", 0], ["tagset", 8, "ptr", 0]];
}
