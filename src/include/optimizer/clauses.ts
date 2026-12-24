import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { Index } from '../c.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Var } from '../nodes/primnodes.ts';
import type { Oid } from '../postgres_ext.ts';

export type grouping_eqop_callback = (a0: Var, a1: any) => Oid;

export class WindowFuncLists extends Struct {
  /** total number of WindowFuncs found */
  numWindowFuncs: number = 0;
  /** windowFuncs[] is indexed 0 .. maxWinRef */
  maxWinRef: Index = 0;
  /** lists of WindowFuncs for each winref */
  windowFuncs: Arr<List> = null;
  $copy(s: any): void { this.numWindowFuncs = s.numWindowFuncs; this.maxWinRef = s.maxWinRef; this.windowFuncs = s.windowFuncs; }
  $clear(): void { this.numWindowFuncs = 0; this.maxWinRef = 0; this.windowFuncs = null; }
  static at(p: WindowFuncLists, i: number): WindowFuncLists { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["numWindowFuncs", 0, "i32", 0], ["maxWinRef", 4, "u32", 0], ["windowFuncs", 8, "ptr", 0]];
}
