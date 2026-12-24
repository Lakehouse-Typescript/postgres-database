import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

/**
 * HyperLogLog is an approximate technique for computing the number of distinct
 * entries in a set.  Importantly, it does this by using a fixed amount of
 * memory.  See the 2007 paper "HyperLogLog: the analysis of a near-optimal
 * cardinality estimation algorithm" for more.
 *
 * hyperLogLogState
 *
 *   registerWidth    register width, in bits ("k")
 *   nRegisters      number of registers
 *   alphaMM        alpha * m ^ 2 (see initHyperLogLog())
 *   hashesArr      array of hashes
 *   arrSize        size of hashesArr
 */
export class hyperLogLogState extends Struct {
  registerWidth: number = 0;
  nRegisters: number = 0;
  alphaMM: number = 0;
  hashesArr: Ptr = null;
  arrSize: number = 0;
  $copy(s: any): void { this.registerWidth = s.registerWidth; this.nRegisters = s.nRegisters; this.alphaMM = s.alphaMM; this.hashesArr = s.hashesArr; this.arrSize = s.arrSize; }
  $clear(): void { this.registerWidth = 0; this.nRegisters = 0; this.alphaMM = 0; this.hashesArr = null; this.arrSize = 0; }
  static at(p: hyperLogLogState, i: number): hyperLogLogState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["registerWidth", 0, "u8", 0], ["nRegisters", 8, "un64", 0], ["alphaMM", 16, "f64", 0], ["hashesArr", 24, "ptr", 0], ["arrSize", 32, "un64", 0]];
}
