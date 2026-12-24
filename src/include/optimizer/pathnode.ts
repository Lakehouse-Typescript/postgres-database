import { Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { RangeTblEntry } from '../nodes/parsenodes.ts';
import type { PlannerInfo, RelOptInfo, SpecialJoinInfo } from '../nodes/pathnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Arr } from '../../runtime/c.ts';

export type build_simple_rel_hook_type = (a0: PlannerInfo, a1: RelOptInfo, a2: RangeTblEntry) => void;
export type joinrel_setup_hook_type = (a0: PlannerInfo, a1: RelOptInfo, a2: RelOptInfo, a3: RelOptInfo, a4: SpecialJoinInfo, a5: List) => void;

/**
 * Everything in subpaths or partial_subpaths will become part of the
 * Append node's subpaths list. Partial and non-partial subpaths can be
 * mixed in the same Append node only if it is parallel-aware.
 *
 * See the comments for AppendPath for the meaning and purpose of the
 * child_append_relid_sets field.
 */
export class AppendPathInput extends Struct {
  subpaths$v: List = null;
  subpaths$p: Arr<List> = null;
  get subpaths(): List { const p = this.subpaths$p; return p === null ? this.subpaths$v : p[0]; }
  set subpaths(v: List) { const p = this.subpaths$p; if (p === null) this.subpaths$v = v; else p[0] = v; }
  get subpaths$(): Arr<List> { return (this.subpaths$p ??= fieldBox(this.subpaths$v, "ptr")); }
  partial_subpaths$v: List = null;
  partial_subpaths$p: Arr<List> = null;
  get partial_subpaths(): List { const p = this.partial_subpaths$p; return p === null ? this.partial_subpaths$v : p[0]; }
  set partial_subpaths(v: List) { const p = this.partial_subpaths$p; if (p === null) this.partial_subpaths$v = v; else p[0] = v; }
  get partial_subpaths$(): Arr<List> { return (this.partial_subpaths$p ??= fieldBox(this.partial_subpaths$v, "ptr")); }
  child_append_relid_sets$v: List = null;
  child_append_relid_sets$p: Arr<List> = null;
  get child_append_relid_sets(): List { const p = this.child_append_relid_sets$p; return p === null ? this.child_append_relid_sets$v : p[0]; }
  set child_append_relid_sets(v: List) { const p = this.child_append_relid_sets$p; if (p === null) this.child_append_relid_sets$v = v; else p[0] = v; }
  get child_append_relid_sets$(): Arr<List> { return (this.child_append_relid_sets$p ??= fieldBox(this.child_append_relid_sets$v, "ptr")); }
  $copy(s: any): void { this.subpaths = s.subpaths; this.partial_subpaths = s.partial_subpaths; this.child_append_relid_sets = s.child_append_relid_sets; }
  $clear(): void { this.subpaths = null; this.partial_subpaths = null; this.child_append_relid_sets = null; }
  static at(p: AppendPathInput, i: number): AppendPathInput { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["subpaths", 0, "ptr", 0], ["partial_subpaths", 8, "ptr", 0], ["child_append_relid_sets", 16, "ptr", 0]];
}
