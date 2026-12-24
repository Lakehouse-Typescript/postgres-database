import { Layout, Struct, elemAt, fieldRef } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';
import type { NodeTag } from './nodes.ts';
import type { Oid } from '../postgres_ext.ts';

export type list_sort_comparator = (a0: ListCell, a1: ListCell) => number;

export class ListCell extends Struct {
  /** Every member is the same storage. */
  $v: any = null;
  get ptr_value(): any { return this.$v; }
  set ptr_value(v: any) { this.$v = v; }
  get int_value(): number { return this.$v ?? 0; }
  set int_value(v: number) { this.$v = v; }
  get int_value$(): any { return fieldRef(this, "$v", "i32"); }
  get oid_value(): Oid { return this.$v ?? 0; }
  set oid_value(v: Oid) { this.$v = v; }
  get oid_value$(): any { return fieldRef(this, "$v", "u32"); }
  get xid_value(): TransactionId { return this.$v ?? 0; }
  set xid_value(v: TransactionId) { this.$v = v; }
  get xid_value$(): any { return fieldRef(this, "$v", "u32"); }
  $copy(s: any): void { this.$v = s.$v; }
  $clear(): void { this.$v = null; }
  static at(p: ListCell, i: number): ListCell { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["$v", 0, "ptr", 0]];
}

export class List extends Struct {
  /** T_List, T_IntList, T_OidList, or T_XidList */
  type: NodeTag = 0;
  /** number of elements currently present */
  length: number = 0;
  /** allocated length of elements[] */
  max_length: number = 0;
  /** re-allocatable array of cells */
  elements: ListCell = null;
  initial_elements: ListCell[] = null;
  $copy(s: any): void { this.type = s.type; this.length = s.length; this.max_length = s.max_length; this.elements = s.elements; }
  $clear(): void { this.type = 0; this.length = 0; this.max_length = 0; this.elements = null; }
  static at(p: List, i: number): List { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["length", 4, "i32", 0], ["max_length", 8, "i32", 0], ["elements", 16, "ptr", 0], ["initial_elements", 24, "obj[]", -1, () => ListCell]];
}

/** State structs for various looping macros below. */
export class ForEachState extends Struct {
  /** list we're looping through */
  l: List = null;
  /** current element index */
  i: number = 0;
  $copy(s: any): void { this.l = s.l; this.i = s.i; }
  $clear(): void { this.l = null; this.i = 0; }
  static at(p: ForEachState, i: number): ForEachState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["l", 0, "ptr", 0], ["i", 8, "i32", 0]];
}

export class ForBothState extends Struct {
  /** lists we're looping through */
  l1: List = null;
  l2: List = null;
  /** common element index */
  i: number = 0;
  $copy(s: any): void { this.l1 = s.l1; this.l2 = s.l2; this.i = s.i; }
  $clear(): void { this.l1 = null; this.l2 = null; this.i = 0; }
  static at(p: ForBothState, i: number): ForBothState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["l1", 0, "ptr", 0], ["l2", 8, "ptr", 0], ["i", 16, "i32", 0]];
}

export class ForBothCellState extends Struct {
  /** lists we're looping through */
  l1: List = null;
  l2: List = null;
  /** current element indexes */
  i1: number = 0;
  i2: number = 0;
  $copy(s: any): void { this.l1 = s.l1; this.l2 = s.l2; this.i1 = s.i1; this.i2 = s.i2; }
  $clear(): void { this.l1 = null; this.l2 = null; this.i1 = 0; this.i2 = 0; }
  static at(p: ForBothCellState, i: number): ForBothCellState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["l1", 0, "ptr", 0], ["l2", 8, "ptr", 0], ["i1", 16, "i32", 0], ["i2", 20, "i32", 0]];
}

export class ForThreeState extends Struct {
  /** lists we're looping through */
  l1: List = null;
  l2: List = null;
  l3: List = null;
  /** common element index */
  i: number = 0;
  $copy(s: any): void { this.l1 = s.l1; this.l2 = s.l2; this.l3 = s.l3; this.i = s.i; }
  $clear(): void { this.l1 = null; this.l2 = null; this.l3 = null; this.i = 0; }
  static at(p: ForThreeState, i: number): ForThreeState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["l1", 0, "ptr", 0], ["l2", 8, "ptr", 0], ["l3", 16, "ptr", 0], ["i", 24, "i32", 0]];
}

export class ForFourState extends Struct {
  /** lists we're looping through */
  l1: List = null;
  l2: List = null;
  l3: List = null;
  l4: List = null;
  /** common element index */
  i: number = 0;
  $copy(s: any): void { this.l1 = s.l1; this.l2 = s.l2; this.l3 = s.l3; this.l4 = s.l4; this.i = s.i; }
  $clear(): void { this.l1 = null; this.l2 = null; this.l3 = null; this.l4 = null; this.i = 0; }
  static at(p: ForFourState, i: number): ForFourState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["l1", 0, "ptr", 0], ["l2", 8, "ptr", 0], ["l3", 16, "ptr", 0], ["l4", 24, "ptr", 0], ["i", 32, "i32", 0]];
}

export class ForFiveState extends Struct {
  /** lists we're looping through */
  l1: List = null;
  l2: List = null;
  l3: List = null;
  l4: List = null;
  l5: List = null;
  /** common element index */
  i: number = 0;
  $copy(s: any): void { this.l1 = s.l1; this.l2 = s.l2; this.l3 = s.l3; this.l4 = s.l4; this.l5 = s.l5; this.i = s.i; }
  $clear(): void { this.l1 = null; this.l2 = null; this.l3 = null; this.l4 = null; this.l5 = null; this.i = 0; }
  static at(p: ForFiveState, i: number): ForFiveState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["l1", 0, "ptr", 0], ["l2", 8, "ptr", 0], ["l3", 16, "ptr", 0], ["l4", 24, "ptr", 0], ["l5", 32, "ptr", 0], ["i", 40, "i32", 0]];
}
