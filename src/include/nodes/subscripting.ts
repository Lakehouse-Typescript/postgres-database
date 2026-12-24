import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { SubscriptExecSteps, SubscriptingRefState } from '../executor/execExpr.ts';
import type { List } from './pg_list.ts';
import type { SubscriptingRef } from './primnodes.ts';
import type { ParseState } from '../parser/parse_node.ts';

export type SubscriptExecSetup = (a0: SubscriptingRef, a1: SubscriptingRefState, a2: SubscriptExecSteps) => void;
export type SubscriptTransform = (a0: SubscriptingRef, a1: List, a2: ParseState, a3: boolean, a4: boolean) => void;

/** Struct returned by the SQL-visible subscript handler function */
export class SubscriptRoutines extends Struct {
  /** parse analysis function */
  transform: SubscriptTransform = null;
  /** expression compilation function */
  exec_setup: SubscriptExecSetup = null;
  /** is fetch SubscriptingRef strict? */
  fetch_strict: boolean = false;
  /** is fetch SubscriptingRef leakproof? */
  fetch_leakproof: boolean = false;
  store_leakproof: boolean = false;
  $copy(s: any): void { this.transform = s.transform; this.exec_setup = s.exec_setup; this.fetch_strict = s.fetch_strict; this.fetch_leakproof = s.fetch_leakproof; this.store_leakproof = s.store_leakproof; }
  $clear(): void { this.transform = null; this.exec_setup = null; this.fetch_strict = false; this.fetch_leakproof = false; this.store_leakproof = false; }
  static at(p: SubscriptRoutines, i: number): SubscriptRoutines { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["transform", 0, "ptr", 0], ["exec_setup", 8, "ptr", 0], ["fetch_strict", 16, "bool", 0], ["fetch_leakproof", 17, "bool", 0], ["store_leakproof", 18, "bool", 0]];
}
