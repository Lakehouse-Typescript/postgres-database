import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { Node, NodeTag } from '../nodes/nodes.ts';
import type { CommandTag } from '../tcop/cmdtag.ts';

export const AT_REWRITE_DEFAULT_VAL = 2;
export const AT_REWRITE_COLUMN_REWRITE = 4;
export const AT_REWRITE_ACCESS_METHOD = 8;
export const AT_REWRITE_ALTER_PERSISTENCE = 1;

export class EventTriggerData extends Struct {
  type: NodeTag = 0;
  /** event name */
  event: Ptr = null;
  /** parse tree */
  parsetree: Node = null;
  tag: CommandTag = 0;
  $copy(s: any): void { this.type = s.type; this.event = s.event; this.parsetree = s.parsetree; this.tag = s.tag; }
  $clear(): void { this.type = 0; this.event = null; this.parsetree = null; this.tag = 0; }
  static at(p: EventTriggerData, i: number): EventTriggerData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["event", 8, "ptr", 0], ["parsetree", 16, "ptr", 0], ["tag", 24, "e32", 0]];
}
