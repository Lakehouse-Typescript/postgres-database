import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { FmgrInfo } from '../fmgr.ts';
import type { PartitionStrategy } from '../nodes/parsenodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';

/** Information about the partition key of a relation */
export class PartitionKeyData extends Struct {
  /** partitioning strategy */
  strategy: PartitionStrategy = 0;
  /** number of columns in the partition key */
  partnatts: number = 0;
  partattrs: Arr<AttrNumber> = null;
  partexprs: List = null;
  /** OIDs of operator families */
  partopfamily: Arr<Oid> = null;
  /** OIDs of opclass declared input data types */
  partopcintype: Arr<Oid> = null;
  /** lookup info for support funcs */
  partsupfunc: FmgrInfo = null;
  partcollation: Arr<Oid> = null;
  parttypid: Arr<Oid> = null;
  parttypmod: Arr<number> = null;
  parttyplen: Arr<number> = null;
  parttypbyval: Arr<boolean> = null;
  parttypalign: Ptr = null;
  parttypcoll: Arr<Oid> = null;
  $copy(s: any): void { this.strategy = s.strategy; this.partnatts = s.partnatts; this.partattrs = s.partattrs; this.partexprs = s.partexprs; this.partopfamily = s.partopfamily; this.partopcintype = s.partopcintype; this.partsupfunc = s.partsupfunc; this.partcollation = s.partcollation; this.parttypid = s.parttypid; this.parttypmod = s.parttypmod; this.parttyplen = s.parttyplen; this.parttypbyval = s.parttypbyval; this.parttypalign = s.parttypalign; this.parttypcoll = s.parttypcoll; }
  $clear(): void { this.strategy = 0; this.partnatts = 0; this.partattrs = null; this.partexprs = null; this.partopfamily = null; this.partopcintype = null; this.partsupfunc = null; this.partcollation = null; this.parttypid = null; this.parttypmod = null; this.parttyplen = null; this.parttypbyval = null; this.parttypalign = null; this.parttypcoll = null; }
  static at(p: PartitionKeyData, i: number): PartitionKeyData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["strategy", 0, "e32", 0], ["partnatts", 4, "i16", 0], ["partattrs", 8, "ptr", 0], ["partexprs", 16, "ptr", 0], ["partopfamily", 24, "ptr", 0], ["partopcintype", 32, "ptr", 0], ["partsupfunc", 40, "ptr", 0], ["partcollation", 48, "ptr", 0], ["parttypid", 56, "ptr", 0], ["parttypmod", 64, "ptr", 0], ["parttyplen", 72, "ptr", 0], ["parttypbyval", 80, "ptr", 0], ["parttypalign", 88, "ptr", 0], ["parttypcoll", 96, "ptr", 0]];
}
