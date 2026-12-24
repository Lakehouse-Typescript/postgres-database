import { Layout, Ptr, Struct, elemAt } from '../../../runtime/c.ts';

export const RNHDRSZ = 16;
export const RSF_ONEOF = 1;
export const RSF_NONEOF = 2;

export class RegisNode extends Struct {
  type: number = 0;
  len: number = 0;
  unused: number = 0;
  next: RegisNode = null;
  data: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.len = s.len; this.unused = s.unused; this.next = s.next; }
  $clear(): void { this.type = 0; this.len = 0; this.unused = 0; this.next = null; }
  static at(p: RegisNode, i: number): RegisNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "u32", 0], ["len", 0.25, "u32", 0], ["unused", 2.25, "u32", 0], ["next", 8, "ptr", 0], ["data", 16, "mem[]", -1]];
}

export class Regis extends Struct {
  node: RegisNode = null;
  issuffix: number = 0;
  nchar: number = 0;
  unused: number = 0;
  $copy(s: any): void { this.node = s.node; this.issuffix = s.issuffix; this.nchar = s.nchar; this.unused = s.unused; }
  $clear(): void { this.node = null; this.issuffix = 0; this.nchar = 0; this.unused = 0; }
  static at(p: Regis, i: number): Regis { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["node", 0, "ptr", 0], ["issuffix", 8, "u32", 0], ["nchar", 8.125, "u32", 0], ["unused", 10.125, "u32", 0]];
}
