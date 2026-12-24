import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { CmdType, Node } from '../nodes/nodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * RewriteRule -
 *   holds an info for a rewrite rule
 */
export class RewriteRule extends Struct {
  ruleId: Oid = 0;
  event: CmdType = 0;
  qual: Node = null;
  actions: List = null;
  enabled: number = 0;
  isInstead: boolean = false;
  $copy(s: any): void { this.ruleId = s.ruleId; this.event = s.event; this.qual = s.qual; this.actions = s.actions; this.enabled = s.enabled; this.isInstead = s.isInstead; }
  $clear(): void { this.ruleId = 0; this.event = 0; this.qual = null; this.actions = null; this.enabled = 0; this.isInstead = false; }
  static at(p: RewriteRule, i: number): RewriteRule { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["ruleId", 0, "u32", 0], ["event", 4, "e32", 0], ["qual", 8, "ptr", 0], ["actions", 16, "ptr", 0], ["enabled", 24, "i8", 0], ["isInstead", 25, "bool", 0]];
}

/**
 * RuleLock -
 *   all rules that apply to a particular relation. Even though we only
 *   have the rewrite rule system left and these are not really "locks",
 *   the name is kept for historical reasons.
 */
export class RuleLock extends Struct {
  numLocks: number = 0;
  rules: Arr<RewriteRule> = null;
  $copy(s: any): void { this.numLocks = s.numLocks; this.rules = s.rules; }
  $clear(): void { this.numLocks = 0; this.rules = null; }
  static at(p: RuleLock, i: number): RuleLock { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["numLocks", 0, "i32", 0], ["rules", 8, "ptr", 0]];
}
