import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

/** Struct returned (in a list) by identify_opfamily_groups() */
export class OpFamilyOpFuncGroup extends Struct {
  /** amoplefttype/amproclefttype */
  lefttype: Oid = 0;
  /** amoprighttype/amprocrighttype */
  righttype: Oid = 0;
  /** bitmask of operators with these types */
  operatorset: bigint = 0n;
  /** bitmask of support funcs with these types */
  functionset: bigint = 0n;
  $copy(s: any): void { this.lefttype = s.lefttype; this.righttype = s.righttype; this.operatorset = s.operatorset; this.functionset = s.functionset; }
  $clear(): void { this.lefttype = 0; this.righttype = 0; this.operatorset = 0n; this.functionset = 0n; }
  static at(p: OpFamilyOpFuncGroup, i: number): OpFamilyOpFuncGroup { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["lefttype", 0, "u32", 0], ["righttype", 4, "u32", 0], ["operatorset", 8, "u64", 0], ["functionset", 16, "u64", 0]];
}
