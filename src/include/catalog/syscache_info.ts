import { Arr, Layout, Struct, elemAt, setArr, zeroArr } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

/** struct cachedesc: information defining a single syscache */
export class cachedesc extends Struct {
  /** OID of the relation being cached */
  reloid: Oid = 0;
  /** OID of index relation for this cache */
  indoid: Oid = 0;
  /** # of keys needed for cache lookup */
  nkeys: number = 0;
  /** attribute numbers of key attrs */
  key: Arr<number> = new Int32Array(4);
  /** number of hash buckets for this cache */
  nbuckets: number = 0;
  $copy(s: any): void { this.reloid = s.reloid; this.indoid = s.indoid; this.nkeys = s.nkeys; setArr(this.key, s.key, 4); this.nbuckets = s.nbuckets; }
  $clear(): void { this.reloid = 0; this.indoid = 0; this.nkeys = 0; zeroArr(this.key, "i32", 4, null); this.nbuckets = 0; }
  static at(p: cachedesc, i: number): cachedesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["reloid", 0, "u32", 0], ["indoid", 4, "u32", 0], ["nkeys", 8, "i32", 0], ["key", 12, "i32[]", 4], ["nbuckets", 28, "i32", 0]];
}
