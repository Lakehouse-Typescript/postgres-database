// hashsort.c
//   Sort tuples for insertion into a new hash index.
//
// When building a very large hash index, we pre-sort the tuples by bucket
// number to improve locality of access to the index, and thereby avoid
// thrashing.  We use tuplesort.c to sort the given index tuples into order.
//
// Note: if the number of rows in the table has been underestimated,
// bucket splits may occur during the index build.  In that case we'd
// be inserting into two or more buckets for each possible masked-off
// hash code value.  That's no big problem though, since we'll still have
// plenty of locality of access.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/hash/hashsort.c
import { _hash_doinsert } from './hashinsert.ts';
import { pgstat_progress_update_param } from '../../utils/activity/backend_progress.ts';
import { maintenance_work_mem } from '../../utils/init/globals.ts';
import { tuplesort_end, tuplesort_performsort } from '../../utils/sort/tuplesort.ts';
import { tuplesort_begin_index_hash, tuplesort_getindextuple, tuplesort_putindextuplevalues } from '../../utils/sort/tuplesortvariants.ts';
import { PROGRESS_CREATEIDX_TUPLES_DONE } from '../../../include/commands/progress.ts';
import { pg_nextpower2_32 } from '../../../include/port/pg_bitutils.inline.ts';
import { TUPLESORT_NONE } from '../../../include/utils/tuplesort.ts';
import { Arr, Datum, Layout, Struct, elemAt } from '../../../runtime/c.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { Tuplesortstate } from '../../utils/sort/tuplesort.ts';
import type { IndexTupleData } from '../../../include/access/itup.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** Status record for spooling/sorting phase. */
export class HSpool extends Struct {
  /** state data for tuplesort.c */
  sortstate: Tuplesortstate = null;
  index: RelationData = null;
  high_mask: number = 0;
  low_mask: number = 0;
  max_buckets: number = 0;
  $copy(s: any): void { this.sortstate = s.sortstate; this.index = s.index; this.high_mask = s.high_mask; this.low_mask = s.low_mask; this.max_buckets = s.max_buckets; }
  $clear(): void { this.sortstate = null; this.index = null; this.high_mask = 0; this.low_mask = 0; this.max_buckets = 0; }
  static at(p: HSpool, i: number): HSpool { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["sortstate", 0, "ptr", 0], ["index", 8, "ptr", 0], ["high_mask", 16, "u32", 0], ["low_mask", 20, "u32", 0], ["max_buckets", 24, "u32", 0]];
}

// Status record for spooling/sorting phase.

// state data for tuplesort.c

// We sort the hash keys based on the buckets they belong to, then by the
// hash values themselves, to optimize insertions onto hash pages.  The
// masks below are used in _hash_hashkey2bucket to determine the bucket of
// a given hash key.

/** create and initialize a spool structure */
export function _h_spoolinit(heap: RelationData, index: RelationData, num_buckets: number): HSpool {
  const hspool: HSpool = new HSpool();
  hspool.index = index;
  // Determine the bitmask for hash code values.  Since there are currently
  // num_buckets buckets in the index, the appropriate mask can be computed
  // as follows.
  //
  // NOTE : This hash mask calculation should be in sync with similar
  // calculation in _hash_init_metabuffer.
  hspool.high_mask = (pg_nextpower2_32((num_buckets + 1) >>> 0) - 1) >>> 0;
  hspool.low_mask = hspool.high_mask >>> 1;
  hspool.max_buckets = (num_buckets - 1) >>> 0;
  // We size the sort area as maintenance_work_mem rather than work_mem to
  // speed index creation.  This should be OK since a single backend can't
  // run multiple index creations in parallel.
  hspool.sortstate = tuplesort_begin_index_hash(heap, index, hspool.high_mask, hspool.low_mask, hspool.max_buckets, maintenance_work_mem, null, TUPLESORT_NONE);
  return hspool;
}

/** clean up a spool structure and its substructures. */
export function _h_spooldestroy(hspool: HSpool): void {
  tuplesort_end(hspool.sortstate);
  pfree(hspool);
}

/** spool an index entry into the sort file. */
export function _h_spool(hspool: HSpool, self: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>): void {
  tuplesort_putindextuplevalues(hspool.sortstate, hspool.index, self, values, isnull);
}

/**
 * given a spool loaded by successive calls to _h_spool,
 * create an entire index.
 */
export function _h_indexbuild(hspool: HSpool, heapRel: RelationData): void {
  let itup: IndexTupleData = null;
  let tups_done: bigint = 0n;
  tuplesort_performsort(hspool.sortstate);
  while ((itup = tuplesort_getindextuple(hspool.sortstate, true)) !== null) {
    // Technically, it isn't critical that hash keys be found in sorted
    // order, since this sorting is only used to increase locality of
    // access as a performance optimization.  It still seems like a good
    // idea to test tuplesort.c's handling of hash index tuple sorts
    // through an assertion, though.
    // the tuples are sorted by hashkey, so pass 'sorted' as true
    _hash_doinsert(hspool.index, itup, heapRel, true);
    // allow insertion phase to be interrupted, and track progress
    CHECK_FOR_INTERRUPTS();
    pgstat_progress_update_param(PROGRESS_CREATEIDX_TUPLES_DONE, ++tups_done);
  }
}
