import { LWLock } from '../storage/lwlock.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocArray, allocator, arrIn, asView, bare, elemAt, fieldBox, newArray, reserve, reserved, setArr, zeroArr } from '../../runtime/c.ts';
import { GroupTable } from '../../runtime/groups.ts';
import type { backup_file_entry } from '../../backend/backup/basebackup_incremental.ts';
import type { SearchPathCacheEntry } from '../../backend/catalog/namespace.ts';
import type { ScalarArrayOpExprHashEntry } from '../../backend/executor/execExprInterp.ts';
import type { MemoizeEntry } from '../../backend/executor/nodeMemoize.ts';
import type { HostCacheEntry } from '../../backend/libpq/be-secure-openssl.ts';
import type { PagetableEntry } from '../../backend/nodes/tidbitmap.ts';
import type { ECDerivesEntry } from '../../backend/optimizer/path/equivclass.ts';
import type { PrivateRefCountEntry } from '../../backend/storage/buffer/bufmgr.ts';
import type { PgStat_SnapshotEntry } from '../../backend/utils/activity/pgstat.ts';
import type { PgStat_EntryRefHashEntry } from '../../backend/utils/activity/pgstat_shmem.ts';
import type { collation_cache_entry } from '../../backend/utils/adt/pg_locale.ts';
import type { MCVHashEntry } from '../../backend/utils/adt/selfuncs.ts';
import type { dsa_area } from '../../backend/utils/mmgr/dsa.ts';
import type { Tuplesortstate } from '../../backend/utils/sort/tuplesort.ts';
import type { BlockRefTableEntry } from '../../common/blkreftable.ts';
import type { bitmapword } from '../nodes/bitmapset.ts';
import type { TupleHashEntryData } from '../nodes/execnodes.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { dsa_pointer } from '../utils/dsa.ts';
import type { SortTuple } from '../utils/tuplesort.ts';

/**
 * Node size classes
 *
 * Nodes of different kinds necessarily belong to different size classes.
 * One innovation in our implementation compared to the ART paper is
 * decoupling the notion of size class from kind.
 *
 * The size classes within a given node kind have the same underlying
 * type, but a variable number of children/values. This is possible
 * because each type (except node256) contains metadata that work the
 * same way regardless of how many child slots there are. The nodes
 * can introspect their allocated capacity at runtime.
 */

export const local_ts_class_4: number = 0;
export const local_ts_class_32_min: number = 1;
export const local_ts_class_32_max: number = 2;
export const local_ts_class_48: number = 3;
export const local_ts_class_256: number = 4;

/**
 * Node size classes
 *
 * Nodes of different kinds necessarily belong to different size classes.
 * One innovation in our implementation compared to the ART paper is
 * decoupling the notion of size class from kind.
 *
 * The size classes within a given node kind have the same underlying
 * type, but a variable number of children/values. This is possible
 * because each type (except node256) contains metadata that work the
 * same way regardless of how many child slots there are. The nodes
 * can introspect their allocated capacity at runtime.
 */

export const shared_ts_class_4: number = 0;
export const shared_ts_class_32_min: number = 1;
export const shared_ts_class_32_max: number = 2;
export const shared_ts_class_48: number = 3;
export const shared_ts_class_256: number = 4;
export type memoize_status = number;
export const memoize_SH_EMPTY: number = 0;
export const memoize_SH_IN_USE: number = 1;

/**
 * Node size classes
 *
 * Nodes of different kinds necessarily belong to different size classes.
 * One innovation in our implementation compared to the ART paper is
 * decoupling the notion of size class from kind.
 *
 * The size classes within a given node kind have the same underlying
 * type, but a variable number of children/values. This is possible
 * because each type (except node256) contains metadata that work the
 * same way regardless of how many child slots there are. The nodes
 * can introspect their allocated capacity at runtime.
 */

export const rt_class_4: number = 0;
export const rt_class_32_min: number = 1;
export const rt_class_32_max: number = 2;
export const rt_class_48: number = 3;
export const rt_class_256: number = 4;
export type shared_ts_handle = number;
export type local_ts_size_class = number;
export type shared_ts_size_class = number;
export type qsort_tuple_compare_function = (a0: SortTuple, a1: SortTuple, a2: Tuplesortstate) => number;
export type rt_size_class = number;

/** type definitions */
export class backup_file_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: backup_file_entry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: backup_file_hash, i: number): backup_file_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class nsphash_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: SearchPathCacheEntry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: nsphash_hash, i: number): nsphash_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class memoize_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: MemoizeEntry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: memoize_hash, i: number): memoize_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class tuplehash_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: GroupTable = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: tuplehash_hash, i: number): tuplehash_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class saophash_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: ScalarArrayOpExprHashEntry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: saophash_hash, i: number): saophash_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class host_cache_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: HostCacheEntry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: host_cache_hash, i: number): host_cache_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class derives_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: ECDerivesEntry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: derives_hash, i: number): derives_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class pagetable_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: PagetableEntry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: pagetable_hash, i: number): pagetable_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class refcount_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: PrivateRefCountEntry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: refcount_hash, i: number): refcount_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class pgstat_snapshot_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: PgStat_SnapshotEntry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: pgstat_snapshot_hash, i: number): pgstat_snapshot_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class pgstat_entry_ref_hash_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: PgStat_EntryRefHashEntry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: pgstat_entry_ref_hash_hash, i: number): pgstat_entry_ref_hash_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class collation_cache_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: collation_cache_entry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: collation_cache_hash, i: number): collation_cache_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class MCVHashTable_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: MCVHashEntry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: MCVHashTable_hash, i: number): MCVHashTable_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

/** type definitions */
export class blockreftable_hash extends Struct {
  size: bigint = 0n;
  members: number = 0;
  sizemask: number = 0;
  grow_threshold: number = 0;
  data: BlockRefTableEntry = null;
  ctx: MemoryContextData = null;
  private_data: any = null;
  $copy(s: any): void { this.size = s.size; this.members = s.members; this.sizemask = s.sizemask; this.grow_threshold = s.grow_threshold; this.data = s.data; this.ctx = s.ctx; this.private_data = s.private_data; }
  $clear(): void { this.size = 0n; this.members = 0; this.sizemask = 0; this.grow_threshold = 0; this.data = null; this.ctx = null; this.private_data = null; }
  static at(p: blockreftable_hash, i: number): blockreftable_hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["size", 0, "u64", 0], ["members", 8, "u32", 0], ["sizemask", 12, "u32", 0], ["grow_threshold", 16, "u32", 0], ["data", 24, "ptr", 0], ["ctx", 32, "ptr", 0], ["private_data", 40, "ptr", 0]];
}

export class tuplehash_iterator extends Struct {
  /** current element */
  cur: number = 0;
  end: number = 0;
  /** iterator exhausted? */
  done: boolean = false;
  $copy(s: any): void { this.cur = s.cur; this.end = s.end; this.done = s.done; }
  $clear(): void { this.cur = 0; this.end = 0; this.done = false; }
  static at(p: tuplehash_iterator, i: number): tuplehash_iterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["cur", 0, "u32", 0], ["end", 4, "u32", 0], ["done", 8, "bool", 0]];
}

export class pagetable_iterator extends Struct {
  /** current element */
  cur: number = 0;
  end: number = 0;
  /** iterator exhausted? */
  done: boolean = false;
  $copy(s: any): void { this.cur = s.cur; this.end = s.end; this.done = s.done; }
  $clear(): void { this.cur = 0; this.end = 0; this.done = false; }
  static at(p: pagetable_iterator, i: number): pagetable_iterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["cur", 0, "u32", 0], ["end", 4, "u32", 0], ["done", 8, "bool", 0]];
}

export class pgstat_entry_ref_hash_iterator extends Struct {
  /** current element */
  cur: number = 0;
  end: number = 0;
  /** iterator exhausted? */
  done: boolean = false;
  $copy(s: any): void { this.cur = s.cur; this.end = s.end; this.done = s.done; }
  $clear(): void { this.cur = 0; this.end = 0; this.done = false; }
  static at(p: pgstat_entry_ref_hash_iterator, i: number): pgstat_entry_ref_hash_iterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["cur", 0, "u32", 0], ["end", 4, "u32", 0], ["done", 8, "bool", 0]];
}

export class blockreftable_iterator extends Struct {
  /** current element */
  cur: number = 0;
  end: number = 0;
  /** iterator exhausted? */
  done: boolean = false;
  $copy(s: any): void { this.cur = s.cur; this.end = s.end; this.done = s.done; }
  $clear(): void { this.cur = 0; this.end = 0; this.done = false; }
  static at(p: blockreftable_iterator, i: number): blockreftable_iterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["cur", 0, "u32", 0], ["end", 4, "u32", 0], ["done", 8, "bool", 0]];
}

/** Common header for all nodes */
export class local_ts_node extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get kind(): number { return this.$m.getU8(this.$o); }
  set kind(v: number) { this.$m.setU8(this.$o, v); }
  get fanout(): number { return this.$m.getU8(this.$o + 1); }
  set fanout(v: number) { this.$m.setU8(this.$o + 1, v); }
  get count(): number { return this.$m.getU8(this.$o + 2); }
  set count(v: number) { this.$m.setU8(this.$o + 2, v); }
  static of(p: any): local_ts_node { return p === null || p.constructor === local_ts_node ? p : p.$m !== undefined ? new local_ts_node(p.$m, p.$o) : asView(local_ts_node, p); }
  static at(p: Ptr, i: number): local_ts_node { return new local_ts_node(p.$m, p.$o + i * 3); }
  static from(p: Ptr, n: number): local_ts_node { return new local_ts_node(p.$m, p.$o + n); }
  static alloc(n: number = 3): local_ts_node { const o = reserve(n); return new local_ts_node(reserved, o); }
  static palloc(n: number = 3): local_ts_node { const o = allocator.take(allocator.current(), n); return new local_ts_node(reserved, o); }
  static $size = 3;
}

/** Common header for all nodes */
export class shared_ts_node extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get kind(): number { return this.$m.getU8(this.$o); }
  set kind(v: number) { this.$m.setU8(this.$o, v); }
  get fanout(): number { return this.$m.getU8(this.$o + 1); }
  set fanout(v: number) { this.$m.setU8(this.$o + 1, v); }
  get count(): number { return this.$m.getU8(this.$o + 2); }
  set count(v: number) { this.$m.setU8(this.$o + 2, v); }
  static of(p: any): shared_ts_node { return p === null || p.constructor === shared_ts_node ? p : p.$m !== undefined ? new shared_ts_node(p.$m, p.$o) : asView(shared_ts_node, p); }
  static at(p: Ptr, i: number): shared_ts_node { return new shared_ts_node(p.$m, p.$o + i * 3); }
  static from(p: Ptr, n: number): shared_ts_node { return new shared_ts_node(p.$m, p.$o + n); }
  static alloc(n: number = 3): shared_ts_node { const o = reserve(n); return new shared_ts_node(reserved, o); }
  static palloc(n: number = 3): shared_ts_node { const o = allocator.take(allocator.current(), n); return new shared_ts_node(reserved, o); }
  static $size = 3;
}

/** Common header for all nodes */
export class rt_node extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get kind(): number { return this.$m.getU8(this.$o); }
  set kind(v: number) { this.$m.setU8(this.$o, v); }
  get fanout(): number { return this.$m.getU8(this.$o + 1); }
  set fanout(v: number) { this.$m.setU8(this.$o + 1, v); }
  get count(): number { return this.$m.getU8(this.$o + 2); }
  set count(v: number) { this.$m.setU8(this.$o + 2, v); }
  static of(p: any): rt_node { return p === null || p.constructor === rt_node ? p : p.$m !== undefined ? new rt_node(p.$m, p.$o) : asView(rt_node, p); }
  static at(p: Ptr, i: number): rt_node { return new rt_node(p.$m, p.$o + i * 3); }
  static from(p: Ptr, n: number): rt_node { return new rt_node(p.$m, p.$o + n); }
  static alloc(n: number = 3): rt_node { const o = reserve(n); return new rt_node(reserved, o); }
  static palloc(n: number = 3): rt_node { const o = allocator.take(allocator.current(), n); return new rt_node(reserved, o); }
  static $size = 3;
}

/**
 * A convenience type used when we need to work with a DSA pointer as well
 * as its local pointer. For local memory, both members are the same, so
 * we use a union.
 */
export class shared_ts_child_ptr extends Struct {
  alloc: dsa_pointer = 0;
  local: shared_ts_node = null;
  $copy(s: any): void { this.alloc = s.alloc; this.local = s.local; }
  $clear(): void { this.alloc = 0; this.local = null; }
  static at(p: shared_ts_child_ptr, i: number): shared_ts_child_ptr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["alloc", 0, "u32", 0], ["local", 8, "ptr", 0]];
}

export class local_ts_child_ptr extends Struct {
  alloc: local_ts_node = null;
  get local(): local_ts_node { return this.alloc; }
  set local(v: local_ts_node) { this.alloc = v; }
  $copy(s: any): void { this.alloc = s.alloc; }
  $clear(): void { this.alloc = null; }
  static at(p: local_ts_child_ptr, i: number): local_ts_child_ptr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["alloc", 0, "ptr", 0]];
}

export class rt_child_ptr extends Struct {
  alloc: rt_node = null;
  get local(): rt_node { return this.alloc; }
  set local(v: rt_node) { this.alloc = v; }
  $copy(s: any): void { this.alloc = s.alloc; }
  $clear(): void { this.alloc = null; }
  static at(p: rt_child_ptr, i: number): rt_child_ptr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["alloc", 0, "ptr", 0]];
}

export class shared_ts_node_4 extends bare(shared_ts_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  chunks$at(i: number): number { return this.$m.getU8(this.$o + 3 + i); }
  chunks$put(i: number, v: number): number { this.$m.setU8(this.$o + 3 + i, v); return v; }
  get chunks(): Ptr { return new Ptr(this.$m, this.$o + 3); }
  set chunks(v: Ptr) { setArr(this.chunks, v, 5); }
  children$at(i: number): dsa_pointer { return this.$m.getU32(this.$o + 8 + i * 4); }
  children$put(i: number, v: dsa_pointer): dsa_pointer { this.$m.setU32(this.$o + 8 + i * 4, v); return v; }
  get children(): Arr<dsa_pointer> { return arrIn(this.$m, this.$o + 8, "u32", -1) as any; }
  set children(v: Arr<dsa_pointer>) { setArr(this.children, v, -1); }
  static of(p: any): shared_ts_node_4 { return p === null || p.constructor === shared_ts_node_4 ? p : p.$m !== undefined ? new shared_ts_node_4(p.$m, p.$o) : asView(shared_ts_node_4, p); }
  static at(p: Ptr, i: number): shared_ts_node_4 { return new shared_ts_node_4(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): shared_ts_node_4 { return new shared_ts_node_4(p.$m, p.$o + n); }
  static alloc(n: number = 8): shared_ts_node_4 { const o = reserve(n); return new shared_ts_node_4(reserved, o); }
  static palloc(n: number = 8): shared_ts_node_4 { const o = allocator.take(allocator.current(), n); return new shared_ts_node_4(reserved, o); }
  static $size = 8;
}

export class local_ts_node_4 extends bare(local_ts_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  chunks$at(i: number): number { return this.$m.getU8(this.$o + 3 + i); }
  chunks$put(i: number, v: number): number { this.$m.setU8(this.$o + 3 + i, v); return v; }
  get chunks(): Ptr { return new Ptr(this.$m, this.$o + 3); }
  set chunks(v: Ptr) { setArr(this.chunks, v, 5); }
  get children(): Arr<local_ts_node> { return arrIn(this.$m, this.$o + 8, "ptr", -1, local_ts_node) as any; }
  set children(v: Arr<local_ts_node>) { setArr(this.children, v, -1); }
  static of(p: any): local_ts_node_4 { return p === null || p.constructor === local_ts_node_4 ? p : p.$m !== undefined ? new local_ts_node_4(p.$m, p.$o) : asView(local_ts_node_4, p); }
  static at(p: Ptr, i: number): local_ts_node_4 { return new local_ts_node_4(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): local_ts_node_4 { return new local_ts_node_4(p.$m, p.$o + n); }
  static alloc(n: number = 8): local_ts_node_4 { const o = reserve(n); return new local_ts_node_4(reserved, o); }
  static palloc(n: number = 8): local_ts_node_4 { const o = allocator.take(allocator.current(), n); return new local_ts_node_4(reserved, o); }
  static $size = 8;
}

export class rt_node_4 extends bare(rt_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  chunks$at(i: number): number { return this.$m.getU8(this.$o + 3 + i); }
  chunks$put(i: number, v: number): number { this.$m.setU8(this.$o + 3 + i, v); return v; }
  get chunks(): Ptr { return new Ptr(this.$m, this.$o + 3); }
  set chunks(v: Ptr) { setArr(this.chunks, v, 5); }
  get children(): Arr<rt_node> { return arrIn(this.$m, this.$o + 8, "ptr", -1, rt_node) as any; }
  set children(v: Arr<rt_node>) { setArr(this.children, v, -1); }
  static of(p: any): rt_node_4 { return p === null || p.constructor === rt_node_4 ? p : p.$m !== undefined ? new rt_node_4(p.$m, p.$o) : asView(rt_node_4, p); }
  static at(p: Ptr, i: number): rt_node_4 { return new rt_node_4(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): rt_node_4 { return new rt_node_4(p.$m, p.$o + n); }
  static alloc(n: number = 8): rt_node_4 { const o = reserve(n); return new rt_node_4(reserved, o); }
  static palloc(n: number = 8): rt_node_4 { const o = allocator.take(allocator.current(), n); return new rt_node_4(reserved, o); }
  static $size = 8;
}

export class local_ts_node_16 extends bare(local_ts_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  chunks$at(i: number): number { return this.$m.getU8(this.$o + 3 + i); }
  chunks$put(i: number, v: number): number { this.$m.setU8(this.$o + 3 + i, v); return v; }
  get chunks(): Ptr { return new Ptr(this.$m, this.$o + 3); }
  set chunks(v: Ptr) { setArr(this.chunks, v, 32); }
  get children(): Arr<local_ts_node> { return arrIn(this.$m, this.$o + 40, "ptr", -1, local_ts_node) as any; }
  set children(v: Arr<local_ts_node>) { setArr(this.children, v, -1); }
  static of(p: any): local_ts_node_16 { return p === null || p.constructor === local_ts_node_16 ? p : p.$m !== undefined ? new local_ts_node_16(p.$m, p.$o) : asView(local_ts_node_16, p); }
  static at(p: Ptr, i: number): local_ts_node_16 { return new local_ts_node_16(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): local_ts_node_16 { return new local_ts_node_16(p.$m, p.$o + n); }
  static alloc(n: number = 40): local_ts_node_16 { const o = reserve(n); return new local_ts_node_16(reserved, o); }
  static palloc(n: number = 40): local_ts_node_16 { const o = allocator.take(allocator.current(), n); return new local_ts_node_16(reserved, o); }
  static $size = 40;
}

export class shared_ts_node_16 extends bare(shared_ts_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  chunks$at(i: number): number { return this.$m.getU8(this.$o + 3 + i); }
  chunks$put(i: number, v: number): number { this.$m.setU8(this.$o + 3 + i, v); return v; }
  get chunks(): Ptr { return new Ptr(this.$m, this.$o + 3); }
  set chunks(v: Ptr) { setArr(this.chunks, v, 32); }
  children$at(i: number): dsa_pointer { return this.$m.getU32(this.$o + 36 + i * 4); }
  children$put(i: number, v: dsa_pointer): dsa_pointer { this.$m.setU32(this.$o + 36 + i * 4, v); return v; }
  get children(): Arr<dsa_pointer> { return arrIn(this.$m, this.$o + 36, "u32", -1) as any; }
  set children(v: Arr<dsa_pointer>) { setArr(this.children, v, -1); }
  static of(p: any): shared_ts_node_16 { return p === null || p.constructor === shared_ts_node_16 ? p : p.$m !== undefined ? new shared_ts_node_16(p.$m, p.$o) : asView(shared_ts_node_16, p); }
  static at(p: Ptr, i: number): shared_ts_node_16 { return new shared_ts_node_16(p.$m, p.$o + i * 36); }
  static from(p: Ptr, n: number): shared_ts_node_16 { return new shared_ts_node_16(p.$m, p.$o + n); }
  static alloc(n: number = 36): shared_ts_node_16 { const o = reserve(n); return new shared_ts_node_16(reserved, o); }
  static palloc(n: number = 36): shared_ts_node_16 { const o = allocator.take(allocator.current(), n); return new shared_ts_node_16(reserved, o); }
  static $size = 36;
}

export class rt_node_16 extends bare(rt_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  chunks$at(i: number): number { return this.$m.getU8(this.$o + 3 + i); }
  chunks$put(i: number, v: number): number { this.$m.setU8(this.$o + 3 + i, v); return v; }
  get chunks(): Ptr { return new Ptr(this.$m, this.$o + 3); }
  set chunks(v: Ptr) { setArr(this.chunks, v, 32); }
  get children(): Arr<rt_node> { return arrIn(this.$m, this.$o + 40, "ptr", -1, rt_node) as any; }
  set children(v: Arr<rt_node>) { setArr(this.children, v, -1); }
  static of(p: any): rt_node_16 { return p === null || p.constructor === rt_node_16 ? p : p.$m !== undefined ? new rt_node_16(p.$m, p.$o) : asView(rt_node_16, p); }
  static at(p: Ptr, i: number): rt_node_16 { return new rt_node_16(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): rt_node_16 { return new rt_node_16(p.$m, p.$o + n); }
  static alloc(n: number = 40): rt_node_16 { const o = reserve(n); return new rt_node_16(reserved, o); }
  static palloc(n: number = 40): rt_node_16 { const o = allocator.take(allocator.current(), n); return new rt_node_16(reserved, o); }
  static $size = 40;
}

/**
 * node48 uses a 256-element array indexed by key chunks. This array
 * stores indexes into a second array containing the children.
 */
export class local_ts_node_48 extends bare(local_ts_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  isset$at(i: number): bitmapword { return this.$m.getU32(this.$o + 4 + i * 4); }
  isset$put(i: number, v: bitmapword): bitmapword { this.$m.setU32(this.$o + 4 + i * 4, v); return v; }
  get isset(): Arr<bitmapword> { return arrIn(this.$m, this.$o + 4, "u32", 2) as any; }
  set isset(v: Arr<bitmapword>) { setArr(this.isset, v, 2); }
  slot_idxs$at(i: number): number { return this.$m.getU8(this.$o + 12 + i); }
  slot_idxs$put(i: number, v: number): number { this.$m.setU8(this.$o + 12 + i, v); return v; }
  get slot_idxs(): Ptr { return new Ptr(this.$m, this.$o + 12); }
  set slot_idxs(v: Ptr) { setArr(this.slot_idxs, v, 256); }
  get children(): Arr<local_ts_node> { return arrIn(this.$m, this.$o + 272, "ptr", -1, local_ts_node) as any; }
  set children(v: Arr<local_ts_node>) { setArr(this.children, v, -1); }
  static of(p: any): local_ts_node_48 { return p === null || p.constructor === local_ts_node_48 ? p : p.$m !== undefined ? new local_ts_node_48(p.$m, p.$o) : asView(local_ts_node_48, p); }
  static at(p: Ptr, i: number): local_ts_node_48 { return new local_ts_node_48(p.$m, p.$o + i * 272); }
  static from(p: Ptr, n: number): local_ts_node_48 { return new local_ts_node_48(p.$m, p.$o + n); }
  static alloc(n: number = 272): local_ts_node_48 { const o = reserve(n); return new local_ts_node_48(reserved, o); }
  static palloc(n: number = 272): local_ts_node_48 { const o = allocator.take(allocator.current(), n); return new local_ts_node_48(reserved, o); }
  static $size = 272;
}

/**
 * node48 uses a 256-element array indexed by key chunks. This array
 * stores indexes into a second array containing the children.
 */
export class shared_ts_node_48 extends bare(shared_ts_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  isset$at(i: number): bitmapword { return this.$m.getU32(this.$o + 4 + i * 4); }
  isset$put(i: number, v: bitmapword): bitmapword { this.$m.setU32(this.$o + 4 + i * 4, v); return v; }
  get isset(): Arr<bitmapword> { return arrIn(this.$m, this.$o + 4, "u32", 2) as any; }
  set isset(v: Arr<bitmapword>) { setArr(this.isset, v, 2); }
  slot_idxs$at(i: number): number { return this.$m.getU8(this.$o + 12 + i); }
  slot_idxs$put(i: number, v: number): number { this.$m.setU8(this.$o + 12 + i, v); return v; }
  get slot_idxs(): Ptr { return new Ptr(this.$m, this.$o + 12); }
  set slot_idxs(v: Ptr) { setArr(this.slot_idxs, v, 256); }
  children$at(i: number): dsa_pointer { return this.$m.getU32(this.$o + 268 + i * 4); }
  children$put(i: number, v: dsa_pointer): dsa_pointer { this.$m.setU32(this.$o + 268 + i * 4, v); return v; }
  get children(): Arr<dsa_pointer> { return arrIn(this.$m, this.$o + 268, "u32", -1) as any; }
  set children(v: Arr<dsa_pointer>) { setArr(this.children, v, -1); }
  static of(p: any): shared_ts_node_48 { return p === null || p.constructor === shared_ts_node_48 ? p : p.$m !== undefined ? new shared_ts_node_48(p.$m, p.$o) : asView(shared_ts_node_48, p); }
  static at(p: Ptr, i: number): shared_ts_node_48 { return new shared_ts_node_48(p.$m, p.$o + i * 268); }
  static from(p: Ptr, n: number): shared_ts_node_48 { return new shared_ts_node_48(p.$m, p.$o + n); }
  static alloc(n: number = 268): shared_ts_node_48 { const o = reserve(n); return new shared_ts_node_48(reserved, o); }
  static palloc(n: number = 268): shared_ts_node_48 { const o = allocator.take(allocator.current(), n); return new shared_ts_node_48(reserved, o); }
  static $size = 268;
}

/**
 * node48 uses a 256-element array indexed by key chunks. This array
 * stores indexes into a second array containing the children.
 */
export class rt_node_48 extends bare(rt_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  isset$at(i: number): bitmapword { return this.$m.getU32(this.$o + 4 + i * 4); }
  isset$put(i: number, v: bitmapword): bitmapword { this.$m.setU32(this.$o + 4 + i * 4, v); return v; }
  get isset(): Arr<bitmapword> { return arrIn(this.$m, this.$o + 4, "u32", 2) as any; }
  set isset(v: Arr<bitmapword>) { setArr(this.isset, v, 2); }
  slot_idxs$at(i: number): number { return this.$m.getU8(this.$o + 12 + i); }
  slot_idxs$put(i: number, v: number): number { this.$m.setU8(this.$o + 12 + i, v); return v; }
  get slot_idxs(): Ptr { return new Ptr(this.$m, this.$o + 12); }
  set slot_idxs(v: Ptr) { setArr(this.slot_idxs, v, 256); }
  get children(): Arr<rt_node> { return arrIn(this.$m, this.$o + 272, "ptr", -1, rt_node) as any; }
  set children(v: Arr<rt_node>) { setArr(this.children, v, -1); }
  static of(p: any): rt_node_48 { return p === null || p.constructor === rt_node_48 ? p : p.$m !== undefined ? new rt_node_48(p.$m, p.$o) : asView(rt_node_48, p); }
  static at(p: Ptr, i: number): rt_node_48 { return new rt_node_48(p.$m, p.$o + i * 272); }
  static from(p: Ptr, n: number): rt_node_48 { return new rt_node_48(p.$m, p.$o + n); }
  static alloc(n: number = 272): rt_node_48 { const o = reserve(n); return new rt_node_48(reserved, o); }
  static palloc(n: number = 272): rt_node_48 { const o = allocator.take(allocator.current(), n); return new rt_node_48(reserved, o); }
  static $size = 272;
}

/**
 * node256 is the largest node type. This node has an array of
 * children directly indexed by chunk.  Unlike other node kinds,
 * its array size is by definition fixed.
 */
export class local_ts_node_256 extends bare(local_ts_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  isset$at(i: number): bitmapword { return this.$m.getU32(this.$o + 4 + i * 4); }
  isset$put(i: number, v: bitmapword): bitmapword { this.$m.setU32(this.$o + 4 + i * 4, v); return v; }
  get isset(): Arr<bitmapword> { return arrIn(this.$m, this.$o + 4, "u32", 8) as any; }
  set isset(v: Arr<bitmapword>) { setArr(this.isset, v, 8); }
  get children(): Arr<local_ts_node> { return arrIn(this.$m, this.$o + 40, "ptr", 256, local_ts_node) as any; }
  set children(v: Arr<local_ts_node>) { setArr(this.children, v, 256); }
  static of(p: any): local_ts_node_256 { return p === null || p.constructor === local_ts_node_256 ? p : p.$m !== undefined ? new local_ts_node_256(p.$m, p.$o) : asView(local_ts_node_256, p); }
  static at(p: Ptr, i: number): local_ts_node_256 { return new local_ts_node_256(p.$m, p.$o + i * 2088); }
  static from(p: Ptr, n: number): local_ts_node_256 { return new local_ts_node_256(p.$m, p.$o + n); }
  static alloc(n: number = 2088): local_ts_node_256 { const o = reserve(n); return new local_ts_node_256(reserved, o); }
  static palloc(n: number = 2088): local_ts_node_256 { const o = allocator.take(allocator.current(), n); return new local_ts_node_256(reserved, o); }
  static $size = 2088;
}

/**
 * node256 is the largest node type. This node has an array of
 * children directly indexed by chunk.  Unlike other node kinds,
 * its array size is by definition fixed.
 */
export class shared_ts_node_256 extends bare(shared_ts_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  isset$at(i: number): bitmapword { return this.$m.getU32(this.$o + 4 + i * 4); }
  isset$put(i: number, v: bitmapword): bitmapword { this.$m.setU32(this.$o + 4 + i * 4, v); return v; }
  get isset(): Arr<bitmapword> { return arrIn(this.$m, this.$o + 4, "u32", 8) as any; }
  set isset(v: Arr<bitmapword>) { setArr(this.isset, v, 8); }
  children$at(i: number): dsa_pointer { return this.$m.getU32(this.$o + 36 + i * 4); }
  children$put(i: number, v: dsa_pointer): dsa_pointer { this.$m.setU32(this.$o + 36 + i * 4, v); return v; }
  get children(): Arr<dsa_pointer> { return arrIn(this.$m, this.$o + 36, "u32", 256) as any; }
  set children(v: Arr<dsa_pointer>) { setArr(this.children, v, 256); }
  static of(p: any): shared_ts_node_256 { return p === null || p.constructor === shared_ts_node_256 ? p : p.$m !== undefined ? new shared_ts_node_256(p.$m, p.$o) : asView(shared_ts_node_256, p); }
  static at(p: Ptr, i: number): shared_ts_node_256 { return new shared_ts_node_256(p.$m, p.$o + i * 1060); }
  static from(p: Ptr, n: number): shared_ts_node_256 { return new shared_ts_node_256(p.$m, p.$o + n); }
  static alloc(n: number = 1060): shared_ts_node_256 { const o = reserve(n); return new shared_ts_node_256(reserved, o); }
  static palloc(n: number = 1060): shared_ts_node_256 { const o = allocator.take(allocator.current(), n); return new shared_ts_node_256(reserved, o); }
  static $size = 1060;
}

/**
 * node256 is the largest node type. This node has an array of
 * children directly indexed by chunk.  Unlike other node kinds,
 * its array size is by definition fixed.
 */
export class rt_node_256 extends bare(rt_node) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  isset$at(i: number): bitmapword { return this.$m.getU32(this.$o + 4 + i * 4); }
  isset$put(i: number, v: bitmapword): bitmapword { this.$m.setU32(this.$o + 4 + i * 4, v); return v; }
  get isset(): Arr<bitmapword> { return arrIn(this.$m, this.$o + 4, "u32", 8) as any; }
  set isset(v: Arr<bitmapword>) { setArr(this.isset, v, 8); }
  get children(): Arr<rt_node> { return arrIn(this.$m, this.$o + 40, "ptr", 256, rt_node) as any; }
  set children(v: Arr<rt_node>) { setArr(this.children, v, 256); }
  static of(p: any): rt_node_256 { return p === null || p.constructor === rt_node_256 ? p : p.$m !== undefined ? new rt_node_256(p.$m, p.$o) : asView(rt_node_256, p); }
  static at(p: Ptr, i: number): rt_node_256 { return new rt_node_256(p.$m, p.$o + i * 2088); }
  static from(p: Ptr, n: number): rt_node_256 { return new rt_node_256(p.$m, p.$o + n); }
  static alloc(n: number = 2088): rt_node_256 { const o = reserve(n); return new rt_node_256(reserved, o); }
  static palloc(n: number = 2088): rt_node_256 { const o = allocator.take(allocator.current(), n); return new rt_node_256(reserved, o); }
  static $size = 2088;
}

/** Information for each size class */
export class local_ts_size_class_elem extends Struct {
  name: Ptr = null;
  fanout: number = 0;
  allocsize: number = 0;
  $copy(s: any): void { this.name = s.name; this.fanout = s.fanout; this.allocsize = s.allocsize; }
  $clear(): void { this.name = null; this.fanout = 0; this.allocsize = 0; }
  static at(p: local_ts_size_class_elem, i: number): local_ts_size_class_elem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["name", 0, "ptr", 0], ["fanout", 8, "i32", 0], ["allocsize", 16, "un64", 0]];
}

/** Information for each size class */
export class shared_ts_size_class_elem extends Struct {
  name: Ptr = null;
  fanout: number = 0;
  allocsize: number = 0;
  $copy(s: any): void { this.name = s.name; this.fanout = s.fanout; this.allocsize = s.allocsize; }
  $clear(): void { this.name = null; this.fanout = 0; this.allocsize = 0; }
  static at(p: shared_ts_size_class_elem, i: number): shared_ts_size_class_elem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["name", 0, "ptr", 0], ["fanout", 8, "i32", 0], ["allocsize", 16, "un64", 0]];
}

/** Information for each size class */
export class rt_size_class_elem extends Struct {
  name: Ptr = null;
  fanout: number = 0;
  allocsize: number = 0;
  $copy(s: any): void { this.name = s.name; this.fanout = s.fanout; this.allocsize = s.allocsize; }
  $clear(): void { this.name = null; this.fanout = 0; this.allocsize = 0; }
  static at(p: rt_size_class_elem, i: number): rt_size_class_elem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["name", 0, "ptr", 0], ["fanout", 8, "i32", 0], ["allocsize", 16, "un64", 0]];
}

/** Contains the actual tree, plus ancillary info */
export class local_ts_radix_tree_control extends Struct {
  root$v: local_ts_node = null;
  root$p: Arr<local_ts_node> = null;
  get root(): local_ts_node { const p = this.root$p; return p === null ? this.root$v : p[0]; }
  set root(v: local_ts_node) { const p = this.root$p; if (p === null) this.root$v = v; else p[0] = v; }
  get root$(): Arr<local_ts_node> { return (this.root$p ??= fieldBox(this.root$v, "ptr")); }
  max_val: bigint = 0n;
  num_keys: bigint = 0n;
  start_shift: number = 0;
  $copy(s: any): void { this.root = s.root; this.max_val = s.max_val; this.num_keys = s.num_keys; this.start_shift = s.start_shift; }
  $clear(): void { this.root = null; this.max_val = 0n; this.num_keys = 0n; this.start_shift = 0; }
  static at(p: local_ts_radix_tree_control, i: number): local_ts_radix_tree_control { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["root", 0, "ptr", 0], ["max_val", 8, "u64", 0], ["num_keys", 16, "i64", 0], ["start_shift", 24, "i32", 0]];
}

/** Contains the actual tree, plus ancillary info */
export class shared_ts_radix_tree_control extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get handle(): number { return this.$m.getU32(this.$o); }
  set handle(v: number) { this.$m.setU32(this.$o, v); }
  get magic(): number { return this.$m.getU32(this.$o + 4); }
  set magic(v: number) { this.$m.setU32(this.$o + 4, v); }
  get lock(): LWLock { return new LWLock(this.$m, this.$o + 8); }
  set lock(v: LWLock) { this.lock.$set(v); }
  get root(): dsa_pointer { return this.$m.getU32(this.$o + 24); }
  set root(v: dsa_pointer) { this.$m.setU32(this.$o + 24, v); }
  get max_val(): bigint { return this.$m.getU64(this.$o + 32); }
  set max_val(v: bigint) { this.$m.setU64(this.$o + 32, v); }
  get num_keys(): bigint { return this.$m.getI64(this.$o + 40); }
  set num_keys(v: bigint) { this.$m.setI64(this.$o + 40, v); }
  get start_shift(): number { return this.$m.getI32(this.$o + 48); }
  set start_shift(v: number) { this.$m.setI32(this.$o + 48, v); }
  static of(p: any): shared_ts_radix_tree_control { return p === null || p.constructor === shared_ts_radix_tree_control ? p : p.$m !== undefined ? new shared_ts_radix_tree_control(p.$m, p.$o) : asView(shared_ts_radix_tree_control, p); }
  static at(p: Ptr, i: number): shared_ts_radix_tree_control { return new shared_ts_radix_tree_control(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): shared_ts_radix_tree_control { return new shared_ts_radix_tree_control(p.$m, p.$o + n); }
  static alloc(n: number = 56): shared_ts_radix_tree_control { const o = reserve(n); return new shared_ts_radix_tree_control(reserved, o); }
  static palloc(n: number = 56): shared_ts_radix_tree_control { const o = allocator.take(allocator.current(), n); return new shared_ts_radix_tree_control(reserved, o); }
  static $size = 56;
}

/** Contains the actual tree, plus ancillary info */
export class rt_radix_tree_control extends Struct {
  root$v: rt_node = null;
  root$p: Arr<rt_node> = null;
  get root(): rt_node { const p = this.root$p; return p === null ? this.root$v : p[0]; }
  set root(v: rt_node) { const p = this.root$p; if (p === null) this.root$v = v; else p[0] = v; }
  get root$(): Arr<rt_node> { return (this.root$p ??= fieldBox(this.root$v, "ptr")); }
  max_val: bigint = 0n;
  num_keys: bigint = 0n;
  start_shift: number = 0;
  num_nodes: Arr<bigint> = new BigInt64Array(5);
  num_leaves: bigint = 0n;
  $copy(s: any): void { this.root = s.root; this.max_val = s.max_val; this.num_keys = s.num_keys; this.start_shift = s.start_shift; setArr(this.num_nodes, s.num_nodes, 5); this.num_leaves = s.num_leaves; }
  $clear(): void { this.root = null; this.max_val = 0n; this.num_keys = 0n; this.start_shift = 0; zeroArr(this.num_nodes, "i64", 5, null); this.num_leaves = 0n; }
  static at(p: rt_radix_tree_control, i: number): rt_radix_tree_control { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["root", 0, "ptr", 0], ["max_val", 8, "u64", 0], ["num_keys", 16, "i64", 0], ["start_shift", 24, "i32", 0], ["num_nodes", 32, "i64[]", 5], ["num_leaves", 72, "i64", 0]];
}

/** Entry point for allocating and accessing the tree */
export class local_ts_radix_tree extends Struct {
  ctl: local_ts_radix_tree_control = null;
  node_slabs: Arr<MemoryContextData> = newArray(5, null);
  leaf_context: MemoryContextData = null;
  $copy(s: any): void { this.ctl = s.ctl; setArr(this.node_slabs, s.node_slabs, 5); this.leaf_context = s.leaf_context; }
  $clear(): void { this.ctl = null; zeroArr(this.node_slabs, "ptr", 5, null); this.leaf_context = null; }
  static at(p: local_ts_radix_tree, i: number): local_ts_radix_tree { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["ctl", 0, "ptr", 0], ["node_slabs", 8, "ptr[]", 5], ["leaf_context", 48, "ptr", 0]];
}

/** Entry point for allocating and accessing the tree */
export class shared_ts_radix_tree extends Struct {
  ctl: shared_ts_radix_tree_control = null;
  dsa: dsa_area = null;
  $copy(s: any): void { this.ctl = s.ctl; this.dsa = s.dsa; }
  $clear(): void { this.ctl = null; this.dsa = null; }
  static at(p: shared_ts_radix_tree, i: number): shared_ts_radix_tree { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["ctl", 0, "ptr", 0], ["dsa", 8, "ptr", 0]];
}

/** Entry point for allocating and accessing the tree */
export class rt_radix_tree extends Struct {
  ctl: rt_radix_tree_control = null;
  node_slabs: Arr<MemoryContextData> = newArray(5, null);
  leaf_context: MemoryContextData = null;
  $copy(s: any): void { this.ctl = s.ctl; setArr(this.node_slabs, s.node_slabs, 5); this.leaf_context = s.leaf_context; }
  $clear(): void { this.ctl = null; zeroArr(this.node_slabs, "ptr", 5, null); this.leaf_context = null; }
  static at(p: rt_radix_tree, i: number): rt_radix_tree { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["ctl", 0, "ptr", 0], ["node_slabs", 8, "ptr[]", 5], ["leaf_context", 48, "ptr", 0]];
}

/** state for iterating over a single node */
export class shared_ts_node_iter extends bare(shared_ts_child_ptr) {
  idx: number = 0;
  constructor() { super(); this.alloc = 0; this.local = null; }
  $copy(s: any): void { super.$copy(s); this.idx = s.idx; }
  $clear(): void { super.$clear(); this.idx = 0; }
  static at(p: shared_ts_node_iter, i: number): shared_ts_node_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["idx", 16, "i32", 0]];
}

/** state for iterating over a single node */
export class local_ts_node_iter extends Struct {
  node: local_ts_child_ptr = new local_ts_child_ptr();
  idx: number = 0;
  $copy(s: any): void { this.node.$set(s.node); this.idx = s.idx; }
  $clear(): void { this.node.$zero(); this.idx = 0; }
  static at(p: local_ts_node_iter, i: number): local_ts_node_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["node", 0, "obj", 0, () => local_ts_child_ptr], ["idx", 8, "i32", 0]];
}

/** state for iterating over a single node */
export class rt_node_iter extends Struct {
  node: rt_child_ptr = new rt_child_ptr();
  idx: number = 0;
  $copy(s: any): void { this.node.$set(s.node); this.idx = s.idx; }
  $clear(): void { this.node.$zero(); this.idx = 0; }
  static at(p: rt_node_iter, i: number): rt_node_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["node", 0, "obj", 0, () => rt_child_ptr], ["idx", 8, "i32", 0]];
}

/** state for iterating over the whole radix tree */
export class shared_ts_iter extends Struct {
  tree: shared_ts_radix_tree = null;
  node_iters: shared_ts_node_iter[] = allocArray(shared_ts_node_iter, 8);
  top_level: number = 0;
  cur_level: number = 0;
  key: bigint = 0n;
  $copy(s: any): void { this.tree = s.tree; setArr(this.node_iters, s.node_iters, 8); this.top_level = s.top_level; this.cur_level = s.cur_level; this.key = s.key; }
  $clear(): void { this.tree = null; zeroArr(this.node_iters, "obj", 8, null); this.top_level = 0; this.cur_level = 0; this.key = 0n; }
  static at(p: shared_ts_iter, i: number): shared_ts_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 216;
  static $layout: Layout = [["tree", 0, "ptr", 0], ["node_iters", 8, "obj[]", 8, () => shared_ts_node_iter], ["top_level", 200, "i32", 0], ["cur_level", 204, "i32", 0], ["key", 208, "u64", 0]];
}

/** state for iterating over the whole radix tree */
export class local_ts_iter extends Struct {
  tree: local_ts_radix_tree = null;
  node_iters: local_ts_node_iter[] = allocArray(local_ts_node_iter, 8);
  top_level: number = 0;
  cur_level: number = 0;
  key: bigint = 0n;
  $copy(s: any): void { this.tree = s.tree; setArr(this.node_iters, s.node_iters, 8); this.top_level = s.top_level; this.cur_level = s.cur_level; this.key = s.key; }
  $clear(): void { this.tree = null; zeroArr(this.node_iters, "obj", 8, null); this.top_level = 0; this.cur_level = 0; this.key = 0n; }
  static at(p: local_ts_iter, i: number): local_ts_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["tree", 0, "ptr", 0], ["node_iters", 8, "obj[]", 8, () => local_ts_node_iter], ["top_level", 136, "i32", 0], ["cur_level", 140, "i32", 0], ["key", 144, "u64", 0]];
}

/** state for iterating over the whole radix tree */
export class rt_iter extends Struct {
  tree: rt_radix_tree = null;
  node_iters: rt_node_iter[] = allocArray(rt_node_iter, 8);
  top_level: number = 0;
  cur_level: number = 0;
  key: bigint = 0n;
  $copy(s: any): void { this.tree = s.tree; setArr(this.node_iters, s.node_iters, 8); this.top_level = s.top_level; this.cur_level = s.cur_level; this.key = s.key; }
  $clear(): void { this.tree = null; zeroArr(this.node_iters, "obj", 8, null); this.top_level = 0; this.cur_level = 0; this.key = 0n; }
  static at(p: rt_iter, i: number): rt_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["tree", 0, "ptr", 0], ["node_iters", 8, "obj[]", 8, () => rt_node_iter], ["top_level", 136, "i32", 0], ["cur_level", 140, "i32", 0], ["key", 144, "u64", 0]];
}
