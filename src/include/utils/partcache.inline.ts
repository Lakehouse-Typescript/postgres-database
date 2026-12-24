import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';
import type { PartitionKeyData } from './partcache.ts';

/** PartitionKey inquiry functions */
export function get_partition_strategy(key: PartitionKeyData): number {
  return key.strategy | 0;
}

export function get_partition_natts(key: PartitionKeyData): number {
  return key.partnatts;
}

export function get_partition_exprs(key: PartitionKeyData): List {
  return key.partexprs;
}

/** PartitionKey inquiry functions - one column */
export function get_partition_col_attnum(key: PartitionKeyData, col: number): number {
  return key.partattrs[col];
}

export function get_partition_col_typid(key: PartitionKeyData, col: number): Oid {
  return key.parttypid[col];
}

export function get_partition_col_typmod(key: PartitionKeyData, col: number): number {
  return key.parttypmod[col];
}

export function get_partition_col_collation(key: PartitionKeyData, col: number): Oid {
  return key.partcollation[col];
}
