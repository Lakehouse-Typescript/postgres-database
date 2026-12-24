// bernoulli.c
//   support routines for BERNOULLI tablesample method
//
// To ensure repeatability of samples, it is necessary that selection of a
// given tuple be history-independent; otherwise syncscanning would break
// repeatability, to say nothing of logically-irrelevant maintenance such
// as physical extension or shortening of the relation.
//
// To achieve that, we proceed by hashing each candidate TID together with
// the active seed, and then selecting it if the hash is less than the
// cutoff value computed from the selection probability by BeginSampleScan.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/tablesample/bernoulli.c
import { list_make1_impl } from '../../nodes/list.ts';
import { clamp_row_est } from '../../optimizer/path/costsize.ts';
import { estimate_expression_value } from '../../optimizer/util/clauses.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { TsmRoutine } from '../../../include/access/tsmapi.ts';
import { PG_UINT32_MAX } from '../../../include/c.ts';
import { hash_any } from '../../../include/common/hashfn.inline.ts';
import { T_Const, T_OidList, T_TsmRoutine } from '../../../include/nodes/nodes.ts';
import { list_make_oid_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { Arr, Datum, Layout, Struct, bytesOf, elemAt, makeNode } from '../../../runtime/c.ts';
import { DatumGetFloat4, DatumGetUInt32 } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { rint } from '../../../runtime/libc.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { SampleScanState } from '../../../include/nodes/execnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { PlannerInfo, RelOptInfo } from '../../../include/nodes/pathnodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Const } from '../../../include/nodes/primnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/** Private state */
export class BernoulliSamplerData extends Struct {
  /** select tuples with hash less than this */
  cutoff: bigint = 0n;
  /** random seed */
  seed: number = 0;
  /** last tuple returned from current block */
  lt: OffsetNumber = 0;
  $copy(s: any): void { this.cutoff = s.cutoff; this.seed = s.seed; this.lt = s.lt; }
  $clear(): void { this.cutoff = 0n; this.seed = 0; this.lt = 0; }
  static at(p: BernoulliSamplerData, i: number): BernoulliSamplerData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cutoff", 0, "u64", 0], ["seed", 8, "u32", 0], ["lt", 12, "u16", 0]];
}

/** For error reports. */
const $c = 'bernoulli.c';

// Private state

// select tuples with hash less than this

// random seed

// last tuple returned from current block

/** Create a TsmRoutine descriptor for the BERNOULLI method. */
export function tsm_bernoulli_handler(fcinfo: FunctionCallInfoBaseData): Datum {
  const tsm: TsmRoutine = makeNode(TsmRoutine, T_TsmRoutine);
  tsm.parameterTypes = list_make1_impl(T_OidList, list_make_oid_cell(700));
  tsm.repeatable_across_queries = true;
  tsm.repeatable_across_scans = true;
  tsm.SampleScanGetSampleSize = bernoulli_samplescangetsamplesize;
  tsm.InitSampleScan = bernoulli_initsamplescan;
  tsm.BeginSampleScan = bernoulli_beginsamplescan;
  tsm.NextSampleBlock = null;
  tsm.NextSampleTuple = bernoulli_nextsampletuple;
  tsm.EndSampleScan = null;
  return tsm ?? 0;
}

/** Sample size estimation. */
export function bernoulli_samplescangetsamplesize(root: PlannerInfo, baserel: RelOptInfo, paramexprs: List, pages: Arr<BlockNumber>, tuples: Arr<number>): void {
  let pctnode: Node = null;
  let samplefract: number = 0;
  // Try to extract an estimate for the sample percentage
  pctnode = list_nth_cell(paramexprs, 0).ptr_value;
  pctnode = estimate_expression_value(root, pctnode);
  if (pctnode.type === T_Const && !(pctnode as any as Const).constisnull) {
    samplefract = DatumGetFloat4((pctnode as any as Const).constvalue);
    if (samplefract >= Math.fround(0) && samplefract <= Math.fround(100) && !Number.isNaN(samplefract)) {
      samplefract = Math.fround(samplefract / 100);
    } else {
      // Default samplefract if the value is bogus
      samplefract = 0.10000000149011612;
    }
  } else {
    // Default samplefract if we didn't obtain a non-null Const
    samplefract = 0.10000000149011612;
  }
  // We'll visit all pages of the baserel
  pages[0] = baserel.pages;
  tuples[0] = clamp_row_est(baserel.tuples * samplefract);
}

/** Initialize during executor setup. */
export function bernoulli_initsamplescan(node: SampleScanState, eflags: number): void {
  node.tsm_state = new BernoulliSamplerData();
}

/** Examine parameters and prepare for a sample scan. */
export function bernoulli_beginsamplescan(node: SampleScanState, params: Arr<Datum>, nparams: number, seed: number): void {
  const sampler: BernoulliSamplerData = node.tsm_state;
  const percent: number = DatumGetFloat4(params[0]);
  let dcutoff: number = 0;
  if (percent < 0 || percent > 100 || Number.isNaN(percent)) {
    throw ereport(21, $c, 146, 'bernoulli_beginsamplescan')(errcode(403177602), errmsg("sample percentage must be between 0 and 100"));
  }
  // The cutoff is sample probability times (PG_UINT32_MAX + 1); we have to
  // store that as a uint64, of course.  Note that this gives strictly
  // correct behavior at the limits of zero or one probability.
  dcutoff = rint((PG_UINT32_MAX + 1) * percent / 100);
  sampler.cutoff = BigInt(Math.trunc(dcutoff));
  sampler.seed = seed;
  sampler.lt = InvalidOffsetNumber;
  // Use bulkread, since we're scanning all pages.  But pagemode visibility
  // checking is a win only at larger sampling fractions.  The 25% cutoff
  // here is based on very limited experimentation.
  node.use_bulkread = true;
  node.use_pagemode = percent >= 25;
}

/**
 * Select next sampled tuple in current block.
 *
 * It is OK here to return an offset without knowing if the tuple is visible
 * (or even exists).  The reason is that we do the coinflip for every tuple
 * offset in the table.  Since all tuples have the same probability of being
 * returned, it doesn't matter if we do extra coinflips for invisible tuples.
 *
 * When we reach end of the block, return InvalidOffsetNumber which tells
 * SampleScan to go to next block.
 */
export function bernoulli_nextsampletuple(node: SampleScanState, blockno: BlockNumber, maxoffset: OffsetNumber): OffsetNumber {
  const sampler: BernoulliSamplerData = node.tsm_state;
  let tupoffset: OffsetNumber = sampler.lt;
  // Advance to first/next tuple in block
  if (tupoffset === InvalidOffsetNumber) {
    tupoffset = FirstOffsetNumber;
  } else {
    tupoffset++;
  }
  const hashinput = new Uint32Array(3);
  // We compute the hash by applying hash_any to an array of 3 uint32's
  // containing the block, offset, and seed.  This is efficient to set up,
  // and with the current implementation of hash_any, it gives
  // machine-independent results, which is a nice property for regression
  // testing.
  //
  // These words in the hash input are the same throughout the block:
  hashinput[0] = blockno;
  hashinput[2] = sampler.seed;
  // Loop over tuple offsets until finding suitable TID or reaching end of
  // block.
  for (; tupoffset <= maxoffset; tupoffset++) {
    let hash: number = 0;
    hashinput[1] = tupoffset;
    hash = DatumGetUInt32(hash_any(bytesOf(hashinput, "u32"), 12));
    if (BigInt(hash) < sampler.cutoff) {
      break;
    }
  }
  if (tupoffset > maxoffset) {
    tupoffset = InvalidOffsetNumber;
  }
  sampler.lt = tupoffset;
  return tupoffset;
}
