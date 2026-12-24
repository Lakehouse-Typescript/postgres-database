import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { BlockNumber } from '../storage/block.ts';

export const GIN_SEARCH_MODE_DEFAULT = 0;
export const GIN_SEARCH_MODE_ALL = 2;
export const GIN_SEARCH_MODE_INCLUDE_EMPTY = 1;
export const GIN_FALSE = 0;
export const GIN_TRUE = 1;
export const GIN_MAYBE = 2;
export const PROGRESS_GIN_PHASE_INDEXBUILD_TABLESCAN = 2;
export const GIN_COMPARE_PROC = 1;
export const PROGRESS_GIN_PHASE_PERFORMSORT_2 = 5;
export const PROGRESS_GIN_PHASE_MERGE_2 = 6;
export const PROGRESS_GIN_PHASE_PERFORMSORT_1 = 3;
export const PROGRESS_GIN_PHASE_MERGE_1 = 4;
export const GIN_SEARCH_MODE_EVERYTHING = 3;
export const GINNProcs = 7;
export const GIN_OPTIONS_PROC = 7;
export const GIN_EXTRACTVALUE_PROC = 2;
export const GIN_EXTRACTQUERY_PROC = 3;
export const GIN_TRICONSISTENT_PROC = 6;
export const GIN_CONSISTENT_PROC = 4;
export const GIN_COMPARE_PARTIAL_PROC = 5;
export type GinTernaryValue = number;

/** GinStatsData represents stats data for planner use */
export class GinStatsData extends Struct {
  nPendingPages: BlockNumber = 0;
  nTotalPages: BlockNumber = 0;
  nEntryPages: BlockNumber = 0;
  nDataPages: BlockNumber = 0;
  nEntries: bigint = 0n;
  ginVersion: number = 0;
  $copy(s: any): void { this.nPendingPages = s.nPendingPages; this.nTotalPages = s.nTotalPages; this.nEntryPages = s.nEntryPages; this.nDataPages = s.nDataPages; this.nEntries = s.nEntries; this.ginVersion = s.ginVersion; }
  $clear(): void { this.nPendingPages = 0; this.nTotalPages = 0; this.nEntryPages = 0; this.nDataPages = 0; this.nEntries = 0n; this.ginVersion = 0; }
  static at(p: GinStatsData, i: number): GinStatsData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["nPendingPages", 0, "u32", 0], ["nTotalPages", 4, "u32", 0], ["nEntryPages", 8, "u32", 0], ["nDataPages", 12, "u32", 0], ["nEntries", 16, "i64", 0], ["ginVersion", 24, "i32", 0]];
}
