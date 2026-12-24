import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { PartitionBoundInfoData } from './partbounds.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * Information about partitions of a partitioned table.
 *
 * For partitioned tables where detached partitions exist, we only cache
 * descriptors that include all partitions, including detached; when we're
 * requested a descriptor without the detached partitions, we create one
 * afresh each time.  (The reason for this is that the set of detached
 * partitions that are visible to each caller depends on the snapshot it has,
 * so it's pretty much impossible to evict a descriptor from cache at the
 * right time.)
 */
export class PartitionDescData extends Struct {
  /** Number of partitions */
  nparts: number = 0;
  /** Are there any detached partitions? */
  detached_exist: boolean = false;
  oids: Arr<Oid> = null;
  is_leaf: Arr<boolean> = null;
  /** collection of partition bounds */
  boundinfo: PartitionBoundInfoData = null;
  last_found_datum_index: number = 0;
  last_found_part_index: number = 0;
  last_found_count: number = 0;
  $copy(s: any): void { this.nparts = s.nparts; this.detached_exist = s.detached_exist; this.oids = s.oids; this.is_leaf = s.is_leaf; this.boundinfo = s.boundinfo; this.last_found_datum_index = s.last_found_datum_index; this.last_found_part_index = s.last_found_part_index; this.last_found_count = s.last_found_count; }
  $clear(): void { this.nparts = 0; this.detached_exist = false; this.oids = null; this.is_leaf = null; this.boundinfo = null; this.last_found_datum_index = 0; this.last_found_part_index = 0; this.last_found_count = 0; }
  static at(p: PartitionDescData, i: number): PartitionDescData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["nparts", 0, "i32", 0], ["detached_exist", 4, "bool", 0], ["oids", 8, "ptr", 0], ["is_leaf", 16, "ptr", 0], ["boundinfo", 24, "ptr", 0], ["last_found_datum_index", 32, "i32", 0], ["last_found_part_index", 36, "i32", 0], ["last_found_count", 40, "i32", 0]];
}
