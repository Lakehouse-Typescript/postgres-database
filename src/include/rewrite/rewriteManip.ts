import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { Node } from '../nodes/nodes.ts';
import type { Var } from '../nodes/primnodes.ts';

export const REPLACEVARS_REPORT_ERROR: number = 0;
export const REPLACEVARS_CHANGE_VARNO: number = 1;
export const REPLACEVARS_SUBSTITUTE_NULL: number = 2;
export type ReplaceVarsNoMatchOption = number;
export type replace_rte_variables_callback = (a0: Var, a1: replace_rte_variables_context) => Node;

export class replace_rte_variables_context extends Struct {
  /** callback function */
  callback: replace_rte_variables_callback = null;
  /** context data for callback function */
  callback_arg: any = null;
  /** RTE index to search for */
  target_varno: number = 0;
  /** (current) nesting depth */
  sublevels_up: number = 0;
  /** have we inserted a SubLink? */
  inserted_sublink: boolean = false;
  $copy(s: any): void { this.callback = s.callback; this.callback_arg = s.callback_arg; this.target_varno = s.target_varno; this.sublevels_up = s.sublevels_up; this.inserted_sublink = s.inserted_sublink; }
  $clear(): void { this.callback = null; this.callback_arg = null; this.target_varno = 0; this.sublevels_up = 0; this.inserted_sublink = false; }
  static at(p: replace_rte_variables_context, i: number): replace_rte_variables_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["callback", 0, "ptr", 0], ["callback_arg", 8, "ptr", 0], ["target_varno", 16, "i32", 0], ["sublevels_up", 20, "i32", 0], ["inserted_sublink", 24, "bool", 0]];
}
