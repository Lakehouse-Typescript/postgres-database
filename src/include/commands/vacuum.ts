import { Arr, Datum, Layout, Mem, Ptr, Struct, View, allocator, asView, bare, elemAt, fieldBox, newArray, newBytes, reserve, reserved, setArr, zeroArr } from '../../runtime/c.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { MultiXactId, TransactionId } from '../c.ts';
import type { FormData_pg_type } from '../catalog/pg_type.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Oid } from '../postgres_ext.ts';

export const VACUUM_OPTION_PARALLEL_CLEANUP = 4;
export const VACUUM_OPTION_PARALLEL_BULKDEL = 1;
export const VACUUM_OPTION_PARALLEL_COND_CLEANUP = 2;
export const VACOPT_VERBOSE = 4;
export const VACOPT_DISABLE_PAGE_SKIPPING = 256;
export const VACOPT_VACUUM = 1;
export const VACOPT_ANALYZE = 2;
export const MAX_STATISTICS_TARGET = 10000;
export const VACOPT_SKIP_LOCKED = 32;
export const VACOPT_FREEZE = 8;
export const VACOPT_FULL = 16;
export const VACOPT_PROCESS_MAIN = 64;
export const VACOPT_PROCESS_TOAST = 128;
export const VACOPT_SKIP_DATABASE_STATS = 512;
export const VACOPT_ONLY_DATABASE_STATS = 1024;
export const VACUUM_OPTION_NO_PARALLEL = 0;

/**
 * Values used by index_cleanup and truncate params.
 *
 * VACOPTVALUE_UNSPECIFIED is used as an initial placeholder when VACUUM
 * command has no explicit value.  When that happens the final usable value
 * comes from the corresponding reloption (though the reloption default is
 * usually used).
 */

export const VACOPTVALUE_UNSPECIFIED: number = 0;
export const VACOPTVALUE_AUTO: number = 1;
export const VACOPTVALUE_DISABLED: number = 2;
export const VACOPTVALUE_ENABLED: number = 3;
export type VacOptValue = number;
export type AnalyzeAttrComputeStatsFunc = (a0: VacAttrStats, a1: AnalyzeAttrFetchFunc, a2: number, a3: number) => void;
export type AnalyzeAttrFetchFunc = (a0: VacAttrStats, a1: number, a2: Arr<boolean>) => Datum;

export class VacAttrStats extends Struct {
  /** -1 to use default */
  attstattarget: number = 0;
  /** type of data being analyzed */
  attrtypid: Oid = 0;
  /** typmod of data being analyzed */
  attrtypmod: number = 0;
  /** copy of pg_type row for attrtypid */
  attrtype: FormData_pg_type = null;
  /** collation of data being analyzed */
  attrcollid: Oid = 0;
  /** where to save long-lived data */
  anl_context: MemoryContextData = null;
  /** function pointer */
  compute_stats: AnalyzeAttrComputeStatsFunc = null;
  /** Minimum # of rows wanted for stats */
  minrows: number = 0;
  /** for extra type-specific data */
  extra_data: any = null;
  stats_valid: boolean = false;
  /** fraction of entries that are NULL */
  stanullfrac: number = 0;
  /** average width of column values */
  stawidth: number = 0;
  /** # distinct values */
  stadistinct: number = 0;
  stakind: Arr<number> = new Int16Array(5);
  staop: Arr<Oid> = new Uint32Array(5);
  stacoll: Arr<Oid> = new Uint32Array(5);
  numnumbers: Arr<number> = new Int32Array(5);
  stanumbers: Arr<Arr<number>> = newArray(5, null);
  numvalues: Arr<number> = new Int32Array(5);
  stavalues: Arr<Arr<Datum>> = newArray(5, null);
  statypid: Arr<Oid> = new Uint32Array(5);
  statyplen: Arr<number> = new Int16Array(5);
  statypbyval: Arr<boolean> = newArray(5, false);
  statypalign: Ptr = newBytes(5);
  /** attribute number within tuples */
  tupattnum: number = 0;
  /** access info for std fetch function */
  rows: Arr<HeapTupleData> = null;
  tupDesc: TupleDescData = null;
  /** access info for index fetch function */
  exprvals: Arr<Datum> = null;
  exprnulls: Arr<boolean> = null;
  rowstride: number = 0;
  $copy(s: any): void { this.attstattarget = s.attstattarget; this.attrtypid = s.attrtypid; this.attrtypmod = s.attrtypmod; this.attrtype = s.attrtype; this.attrcollid = s.attrcollid; this.anl_context = s.anl_context; this.compute_stats = s.compute_stats; this.minrows = s.minrows; this.extra_data = s.extra_data; this.stats_valid = s.stats_valid; this.stanullfrac = s.stanullfrac; this.stawidth = s.stawidth; this.stadistinct = s.stadistinct; setArr(this.stakind, s.stakind, 5); setArr(this.staop, s.staop, 5); setArr(this.stacoll, s.stacoll, 5); setArr(this.numnumbers, s.numnumbers, 5); setArr(this.stanumbers, s.stanumbers, 5); setArr(this.numvalues, s.numvalues, 5); setArr(this.stavalues, s.stavalues, 5); setArr(this.statypid, s.statypid, 5); setArr(this.statyplen, s.statyplen, 5); setArr(this.statypbyval, s.statypbyval, 5); setArr(this.statypalign, s.statypalign, 5); this.tupattnum = s.tupattnum; this.rows = s.rows; this.tupDesc = s.tupDesc; this.exprvals = s.exprvals; this.exprnulls = s.exprnulls; this.rowstride = s.rowstride; }
  $clear(): void { this.attstattarget = 0; this.attrtypid = 0; this.attrtypmod = 0; this.attrtype = null; this.attrcollid = 0; this.anl_context = null; this.compute_stats = null; this.minrows = 0; this.extra_data = null; this.stats_valid = false; this.stanullfrac = 0; this.stawidth = 0; this.stadistinct = 0; zeroArr(this.stakind, "i16", 5, null); zeroArr(this.staop, "u32", 5, null); zeroArr(this.stacoll, "u32", 5, null); zeroArr(this.numnumbers, "i32", 5, null); zeroArr(this.stanumbers, "ptr", 5, null); zeroArr(this.numvalues, "i32", 5, null); zeroArr(this.stavalues, "ptr", 5, null); zeroArr(this.statypid, "u32", 5, null); zeroArr(this.statyplen, "i16", 5, null); zeroArr(this.statypbyval, "bool", 5, null); zeroArr(this.statypalign, "mem", 5, null); this.tupattnum = 0; this.rows = null; this.tupDesc = null; this.exprvals = null; this.exprnulls = null; this.rowstride = 0; }
  static at(p: VacAttrStats, i: number): VacAttrStats { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 344;
  static $layout: Layout = [["attstattarget", 0, "i32", 0], ["attrtypid", 4, "u32", 0], ["attrtypmod", 8, "i32", 0], ["attrtype", 16, "ptr", 0], ["attrcollid", 24, "u32", 0], ["anl_context", 32, "ptr", 0], ["compute_stats", 40, "ptr", 0], ["minrows", 48, "i32", 0], ["extra_data", 56, "ptr", 0], ["stats_valid", 64, "bool", 0], ["stanullfrac", 68, "f32", 0], ["stawidth", 72, "i32", 0], ["stadistinct", 76, "f32", 0], ["stakind", 80, "i16[]", 5], ["staop", 92, "u32[]", 5], ["stacoll", 112, "u32[]", 5], ["numnumbers", 132, "i32[]", 5], ["stanumbers", 152, "ptr[]", 5], ["numvalues", 192, "i32[]", 5], ["stavalues", 216, "ptr[]", 5], ["statypid", 256, "u32[]", 5], ["statyplen", 276, "i16[]", 5], ["statypbyval", 286, "bool[]", 5], ["statypalign", 291, "mem[]", 5], ["tupattnum", 296, "i32", 0], ["rows", 304, "ptr", 0], ["tupDesc", 312, "ptr", 0], ["exprvals", 320, "ptr", 0], ["exprnulls", 328, "ptr", 0], ["rowstride", 336, "i32", 0]];
}

/**
 * Parameters customizing behavior of VACUUM and ANALYZE.
 *
 * Note that at least one of VACOPT_VACUUM and VACOPT_ANALYZE must be set
 * in options.
 *
 * When adding a new VacuumParam member, consider adding it to vacuumdb as
 * well.
 */
export class VacuumParams extends Struct {
  /** bitmask of VACOPT_* */
  options: number = 0;
  /** min freeze age, -1 to use default */
  freeze_min_age: number = 0;
  /** age at which to scan whole table */
  freeze_table_age: number = 0;
  multixact_freeze_min_age: number = 0;
  multixact_freeze_table_age: number = 0;
  /** force a for-wraparound vacuum */
  is_wraparound: boolean = false;
  log_vacuum_min_duration: number = 0;
  log_analyze_min_duration: number = 0;
  /** Do index vacuum and cleanup */
  index_cleanup: VacOptValue = 0;
  /** Truncate empty pages at the end */
  truncate: VacOptValue = 0;
  /** for privilege checks when recursing */
  toast_parent: Oid = 0;
  max_eager_freeze_failure_rate: number = 0;
  nworkers: number = 0;
  $copy(s: any): void { this.options = s.options; this.freeze_min_age = s.freeze_min_age; this.freeze_table_age = s.freeze_table_age; this.multixact_freeze_min_age = s.multixact_freeze_min_age; this.multixact_freeze_table_age = s.multixact_freeze_table_age; this.is_wraparound = s.is_wraparound; this.log_vacuum_min_duration = s.log_vacuum_min_duration; this.log_analyze_min_duration = s.log_analyze_min_duration; this.index_cleanup = s.index_cleanup; this.truncate = s.truncate; this.toast_parent = s.toast_parent; this.max_eager_freeze_failure_rate = s.max_eager_freeze_failure_rate; this.nworkers = s.nworkers; }
  $clear(): void { this.options = 0; this.freeze_min_age = 0; this.freeze_table_age = 0; this.multixact_freeze_min_age = 0; this.multixact_freeze_table_age = 0; this.is_wraparound = false; this.log_vacuum_min_duration = 0; this.log_analyze_min_duration = 0; this.index_cleanup = 0; this.truncate = 0; this.toast_parent = 0; this.max_eager_freeze_failure_rate = 0; this.nworkers = 0; }
  static at(p: VacuumParams, i: number): VacuumParams { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["options", 0, "u32", 0], ["freeze_min_age", 4, "i32", 0], ["freeze_table_age", 8, "i32", 0], ["multixact_freeze_min_age", 12, "i32", 0], ["multixact_freeze_table_age", 16, "i32", 0], ["is_wraparound", 20, "bool", 0], ["log_vacuum_min_duration", 24, "i32", 0], ["log_analyze_min_duration", 28, "i32", 0], ["index_cleanup", 32, "e32", 0], ["truncate", 36, "e32", 0], ["toast_parent", 40, "u32", 0], ["max_eager_freeze_failure_rate", 48, "f64", 0], ["nworkers", 56, "i32", 0]];
}

/**
 * VacuumCutoffs is immutable state that describes the cutoffs used by VACUUM.
 * Established at the beginning of each VACUUM operation.
 */
export class VacuumCutoffs extends Struct {
  relfrozenxid: TransactionId = 0;
  relminmxid: MultiXactId = 0;
  OldestXmin: TransactionId = 0;
  OldestMxact: MultiXactId = 0;
  FreezeLimit$v: TransactionId = 0;
  FreezeLimit$p: Arr<TransactionId> = null;
  get FreezeLimit(): TransactionId { const p = this.FreezeLimit$p; return p === null ? this.FreezeLimit$v : p[0]; }
  set FreezeLimit(v: TransactionId) { const p = this.FreezeLimit$p; if (p === null) this.FreezeLimit$v = v; else p[0] = v; }
  get FreezeLimit$(): Arr<TransactionId> { return (this.FreezeLimit$p ??= fieldBox(this.FreezeLimit$v, "u32")); }
  MultiXactCutoff$v: MultiXactId = 0;
  MultiXactCutoff$p: Arr<MultiXactId> = null;
  get MultiXactCutoff(): MultiXactId { const p = this.MultiXactCutoff$p; return p === null ? this.MultiXactCutoff$v : p[0]; }
  set MultiXactCutoff(v: MultiXactId) { const p = this.MultiXactCutoff$p; if (p === null) this.MultiXactCutoff$v = v; else p[0] = v; }
  get MultiXactCutoff$(): Arr<MultiXactId> { return (this.MultiXactCutoff$p ??= fieldBox(this.MultiXactCutoff$v, "u32")); }
  $copy(s: any): void { this.relfrozenxid = s.relfrozenxid; this.relminmxid = s.relminmxid; this.OldestXmin = s.OldestXmin; this.OldestMxact = s.OldestMxact; this.FreezeLimit = s.FreezeLimit; this.MultiXactCutoff = s.MultiXactCutoff; }
  $clear(): void { this.relfrozenxid = 0; this.relminmxid = 0; this.OldestXmin = 0; this.OldestMxact = 0; this.FreezeLimit = 0; this.MultiXactCutoff = 0; }
  static at(p: VacuumCutoffs, i: number): VacuumCutoffs { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["relfrozenxid", 0, "u32", 0], ["relminmxid", 4, "u32", 0], ["OldestXmin", 8, "u32", 0], ["OldestMxact", 12, "u32", 0], ["FreezeLimit", 16, "u32", 0], ["MultiXactCutoff", 20, "u32", 0]];
}

/**
 * VacDeadItemsInfo stores supplemental information for dead tuple TID
 * storage (i.e. TidStore).
 */
export class VacDeadItemsInfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** the maximum bytes TidStore can use */
  get max_bytes(): number { return this.$m.getUn64(this.$o); }
  set max_bytes(v: number) { this.$m.setUn64(this.$o, v); }
  /** current # of entries */
  get num_items(): bigint { return this.$m.getI64(this.$o + 8); }
  set num_items(v: bigint) { this.$m.setI64(this.$o + 8, v); }
  static of(p: any): VacDeadItemsInfo { return p === null || p.constructor === VacDeadItemsInfo ? p : p.$m !== undefined ? new VacDeadItemsInfo(p.$m, p.$o) : asView(VacDeadItemsInfo, p); }
  static at(p: Ptr, i: number): VacDeadItemsInfo { return new VacDeadItemsInfo(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): VacDeadItemsInfo { return new VacDeadItemsInfo(p.$m, p.$o + n); }
  static alloc(n: number = 16): VacDeadItemsInfo { const o = reserve(n); return new VacDeadItemsInfo(reserved, o); }
  static palloc(n: number = 16): VacDeadItemsInfo { const o = allocator.take(allocator.current(), n); return new VacDeadItemsInfo(reserved, o); }
  static $size = 16;
}

/** Statistics for parallel vacuum workers (planned vs. actual) */
export class PVWorkerStats extends Struct {
  nplanned: number = 0;
  nlaunched: number = 0;
  $copy(s: any): void { this.nplanned = s.nplanned; this.nlaunched = s.nlaunched; }
  $clear(): void { this.nplanned = 0; this.nlaunched = 0; }
  static at(p: PVWorkerStats, i: number): PVWorkerStats { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["nplanned", 0, "i32", 0], ["nlaunched", 4, "i32", 0]];
}

/**
 * PVWorkerUsage stores information about total number of launched and
 * planned workers during parallel vacuum (both for index vacuum and cleanup).
 */
export class PVWorkerUsage extends bare(PVWorkerStats) {
  cleanup: PVWorkerStats = new PVWorkerStats();
  constructor() { super(); this.nplanned = 0; this.nlaunched = 0; }
  $copy(s: any): void { super.$copy(s); this.cleanup.$set(s.cleanup); }
  $clear(): void { super.$clear(); this.cleanup.$zero(); }
  static at(p: PVWorkerUsage, i: number): PVWorkerUsage { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cleanup", 8, "obj", 0, () => PVWorkerStats]];
}
