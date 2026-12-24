import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';

/**
 * Per-attribute versions, as they were in the old cluster, for a row-type
 * bearing relation.
 */
export class BinaryUpgradeAttributeVersions extends Struct {
  natts: number = 0;
  versions: Arr<XLogRecPtr> = null;
  $copy(s: any): void { this.natts = s.natts; }
  $clear(): void { this.natts = 0; }
  static at(p: BinaryUpgradeAttributeVersions, i: number): BinaryUpgradeAttributeVersions { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["natts", 0, "i32", 0], ["versions", 8, "un64[]", -1]];
}
