import { Layout, Struct, elemAt } from '../../runtime/c.ts';

export const CLUOPT_VERBOSE = 1;
export const CLUOPT_ANALYZE = 8;
export const CLUOPT_CONCURRENT = 16;
export const CLUOPT_RECHECK = 2;
export const CLUOPT_RECHECK_ISCLUSTERED = 4;

/** options for CLUSTER */
export class ClusterParams extends Struct {
  /** bitmask of CLUOPT_* */
  options: number = 0;
  $copy(s: any): void { this.options = s.options; }
  $clear(): void { this.options = 0; }
  static at(p: ClusterParams, i: number): ClusterParams { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["options", 0, "u32", 0]];
}
