import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, reserve, reserved } from '../../runtime/c.ts';
import type { BufferAccessStrategyData } from '../../backend/storage/buffer/freelist.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { ItemPointerData } from '../storage/itemptr.ts';
import type { RelationData } from '../utils/rel.ts';

/**
 * Enumeration specifying the type of uniqueness check to perform in
 * index_insert().
 *
 * UNIQUE_CHECK_YES is the traditional Postgres immediate check, possibly
 * blocking to see if a conflicting transaction commits.
 *
 * For deferrable unique constraints, UNIQUE_CHECK_PARTIAL is specified at
 * insertion time.  The index AM should test if the tuple is unique, but
 * should not throw error, block, or prevent the insertion if the tuple
 * appears not to be unique.  We'll recheck later when it is time for the
 * constraint to be enforced.  The AM must return true if the tuple is
 * known unique, false if it is possibly non-unique.  In the "true" case
 * it is safe to omit the later recheck.
 *
 * When it is time to recheck the deferred constraint, a pseudo-insertion
 * call is made with UNIQUE_CHECK_EXISTING.  The tuple is already in the
 * index in this case, so it should not be inserted again.  Rather, just
 * check for conflicting live tuples (possibly blocking).
 */

export const UNIQUE_CHECK_NO: number = 0;
export const UNIQUE_CHECK_YES: number = 1;
export const UNIQUE_CHECK_PARTIAL: number = 2;
export const UNIQUE_CHECK_EXISTING: number = 3;
export type IndexUniqueCheck = number;
export type IndexBulkDeleteCallback = (a0: ItemPointerData, a1: any) => boolean;

/** Struct for statistics returned by ambuild */
export class IndexBuildResult extends Struct {
  /** # of tuples seen in parent table */
  heap_tuples: number = 0;
  /** # of tuples inserted into index */
  index_tuples: number = 0;
  $copy(s: any): void { this.heap_tuples = s.heap_tuples; this.index_tuples = s.index_tuples; }
  $clear(): void { this.heap_tuples = 0; this.index_tuples = 0; }
  static at(p: IndexBuildResult, i: number): IndexBuildResult { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["heap_tuples", 0, "f64", 0], ["index_tuples", 8, "f64", 0]];
}

/**
 * Struct for input arguments passed to ambulkdelete and amvacuumcleanup
 *
 * num_heap_tuples is accurate only when estimated_count is false;
 * otherwise it's just an estimate (currently, the estimate is the
 * prior value of the relation's pg_class.reltuples field, so it could
 * even be -1).  It will always just be an estimate during ambulkdelete.
 */
export class IndexVacuumInfo extends Struct {
  /** the index being vacuumed */
  index: RelationData = null;
  /** the heap relation the index belongs to */
  heaprel: RelationData = null;
  /** ANALYZE (without any actual vacuum) */
  analyze_only: boolean = false;
  /** VACUUM/ANALYZE initiated by autovacuum */
  is_autovacuum: boolean = false;
  /** emit progress.h status reports */
  report_progress: boolean = false;
  /** num_heap_tuples is an estimate */
  estimated_count: boolean = false;
  /** ereport level for progress messages */
  message_level: number = 0;
  /** tuples remaining in heap */
  num_heap_tuples: number = 0;
  /** access strategy for reads */
  strategy: BufferAccessStrategyData = null;
  $copy(s: any): void { this.index = s.index; this.heaprel = s.heaprel; this.analyze_only = s.analyze_only; this.is_autovacuum = s.is_autovacuum; this.report_progress = s.report_progress; this.estimated_count = s.estimated_count; this.message_level = s.message_level; this.num_heap_tuples = s.num_heap_tuples; this.strategy = s.strategy; }
  $clear(): void { this.index = null; this.heaprel = null; this.analyze_only = false; this.is_autovacuum = false; this.report_progress = false; this.estimated_count = false; this.message_level = 0; this.num_heap_tuples = 0; this.strategy = null; }
  static at(p: IndexVacuumInfo, i: number): IndexVacuumInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["index", 0, "ptr", 0], ["heaprel", 8, "ptr", 0], ["analyze_only", 16, "bool", 0], ["is_autovacuum", 17, "bool", 0], ["report_progress", 18, "bool", 0], ["estimated_count", 19, "bool", 0], ["message_level", 20, "i32", 0], ["num_heap_tuples", 24, "f64", 0], ["strategy", 32, "ptr", 0]];
}

/**
 * Struct for statistics returned by ambulkdelete and amvacuumcleanup
 *
 * This struct is normally allocated by the first ambulkdelete call and then
 * passed along through subsequent ones until amvacuumcleanup; however,
 * amvacuumcleanup must be prepared to allocate it in the case where no
 * ambulkdelete calls were made (because no tuples needed deletion).
 * Note that an index AM could choose to return a larger struct
 * of which this is just the first field; this provides a way for ambulkdelete
 * to communicate additional private data to amvacuumcleanup.
 *
 * Note: pages_newly_deleted is the number of pages in the index that were
 * deleted by the current vacuum operation.  pages_deleted and pages_free
 * refer to free space within the index file.
 *
 * Note: Some index AMs may compute num_index_tuples by reference to
 * num_heap_tuples, in which case they should copy the estimated_count field
 * from IndexVacuumInfo.
 */
export class IndexBulkDeleteResult extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** pages remaining in index */
  get num_pages(): BlockNumber { return this.$m.getU32(this.$o); }
  set num_pages(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  /** num_index_tuples is an estimate */
  get estimated_count(): boolean { return this.$m.getBool(this.$o + 4); }
  set estimated_count(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  /** tuples remaining */
  get num_index_tuples(): number { return this.$m.getF64(this.$o + 8); }
  set num_index_tuples(v: number) { this.$m.setF64(this.$o + 8, v); }
  /** # removed during vacuum operation */
  get tuples_removed(): number { return this.$m.getF64(this.$o + 16); }
  set tuples_removed(v: number) { this.$m.setF64(this.$o + 16, v); }
  /** # pages marked deleted by us */
  get pages_newly_deleted(): BlockNumber { return this.$m.getU32(this.$o + 24); }
  set pages_newly_deleted(v: BlockNumber) { this.$m.setU32(this.$o + 24, v); }
  /** # pages marked deleted (could be by us) */
  get pages_deleted(): BlockNumber { return this.$m.getU32(this.$o + 28); }
  set pages_deleted(v: BlockNumber) { this.$m.setU32(this.$o + 28, v); }
  /** # pages available for reuse */
  get pages_free(): BlockNumber { return this.$m.getU32(this.$o + 32); }
  set pages_free(v: BlockNumber) { this.$m.setU32(this.$o + 32, v); }
  static of(p: any): IndexBulkDeleteResult { return p === null || p.constructor === IndexBulkDeleteResult ? p : p.$m !== undefined ? new IndexBulkDeleteResult(p.$m, p.$o) : asView(IndexBulkDeleteResult, p); }
  static at(p: Ptr, i: number): IndexBulkDeleteResult { return new IndexBulkDeleteResult(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): IndexBulkDeleteResult { return new IndexBulkDeleteResult(p.$m, p.$o + n); }
  static alloc(n: number = 40): IndexBulkDeleteResult { const o = reserve(n); return new IndexBulkDeleteResult(reserved, o); }
  static palloc(n: number = 40): IndexBulkDeleteResult { const o = allocator.take(allocator.current(), n); return new IndexBulkDeleteResult(reserved, o); }
  static $size = 40;
}

/** Nullable "ORDER BY col op const" distance */
export class IndexOrderByDistance extends Struct {
  value: number = 0;
  isnull: boolean = false;
  $copy(s: any): void { this.value = s.value; this.isnull = s.isnull; }
  $clear(): void { this.value = 0; this.isnull = false; }
  static at(p: IndexOrderByDistance, i: number): IndexOrderByDistance { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["value", 0, "f64", 0], ["isnull", 8, "bool", 0]];
}
