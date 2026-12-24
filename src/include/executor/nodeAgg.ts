import { FmgrInfo } from '../fmgr.ts';
import { tuplehash_iterator } from '../lib/generated_types.ts';
import { Arr, Datum, Layout, Struct, copyNested, elemAt, fieldBox, newArray, newArrays, zeroArr } from '../../runtime/c.ts';
import type { Tuplesortstate } from '../../backend/utils/sort/tuplesort.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { TupleTableSlot } from './tuptable.ts';
import type { FunctionCallInfoBaseData } from '../fmgr.ts';
import type { Bitmapset } from '../nodes/bitmapset.ts';
import type { ExprState, TupleHashTableData } from '../nodes/execnodes.ts';
import type { AggStrategy } from '../nodes/nodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Agg, Sort } from '../nodes/plannodes.ts';
import type { Aggref } from '../nodes/primnodes.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * AggStatePerTransData - per aggregate state value information
 *
 * Working state for updating the aggregate's state value, by calling the
 * transition function with an input row. This struct does not store the
 * information needed to produce the final aggregate result from the transition
 * state, that's stored in AggStatePerAggData instead. This separation allows
 * multiple aggregate results to be produced from a single state value.
 */
export class AggStatePerTransData extends Struct {
  aggref: Aggref = null;
  aggshared: boolean = false;
  aggsortrequired: boolean = false;
  numInputs: number = 0;
  numTransInputs: number = 0;
  transfn_oid: Oid = 0;
  serialfn_oid: Oid = 0;
  deserialfn_oid: Oid = 0;
  aggtranstype: Oid = 0;
  transfn: FmgrInfo = new FmgrInfo();
  serialfn: FmgrInfo = new FmgrInfo();
  deserialfn: FmgrInfo = new FmgrInfo();
  aggCollation: Oid = 0;
  numSortCols: number = 0;
  numDistinctCols: number = 0;
  sortColIdx: Arr<AttrNumber> = null;
  sortOperators: Arr<Oid> = null;
  sortCollations: Arr<Oid> = null;
  sortNullsFirst: Arr<boolean> = null;
  equalfnOne: FmgrInfo = new FmgrInfo();
  equalfnMulti: ExprState = null;
  initValue: Datum = 0;
  initValueIsNull: boolean = false;
  inputtypeLen$v: number = 0;
  inputtypeLen$p: Arr<number> = null;
  get inputtypeLen(): number { const p = this.inputtypeLen$p; return p === null ? this.inputtypeLen$v : p[0]; }
  set inputtypeLen(v: number) { const p = this.inputtypeLen$p; if (p === null) this.inputtypeLen$v = v; else p[0] = v; }
  get inputtypeLen$(): Arr<number> { return (this.inputtypeLen$p ??= fieldBox(this.inputtypeLen$v, "i16")); }
  transtypeLen$v: number = 0;
  transtypeLen$p: Arr<number> = null;
  get transtypeLen(): number { const p = this.transtypeLen$p; return p === null ? this.transtypeLen$v : p[0]; }
  set transtypeLen(v: number) { const p = this.transtypeLen$p; if (p === null) this.transtypeLen$v = v; else p[0] = v; }
  get transtypeLen$(): Arr<number> { return (this.transtypeLen$p ??= fieldBox(this.transtypeLen$v, "i16")); }
  inputtypeByVal$v: boolean = false;
  inputtypeByVal$p: Arr<boolean> = null;
  get inputtypeByVal(): boolean { const p = this.inputtypeByVal$p; return p === null ? this.inputtypeByVal$v : p[0]; }
  set inputtypeByVal(v: boolean) { const p = this.inputtypeByVal$p; if (p === null) this.inputtypeByVal$v = v; else p[0] = v; }
  get inputtypeByVal$(): Arr<boolean> { return (this.inputtypeByVal$p ??= fieldBox(this.inputtypeByVal$v, "bool")); }
  transtypeByVal$v: boolean = false;
  transtypeByVal$p: Arr<boolean> = null;
  get transtypeByVal(): boolean { const p = this.transtypeByVal$p; return p === null ? this.transtypeByVal$v : p[0]; }
  set transtypeByVal(v: boolean) { const p = this.transtypeByVal$p; if (p === null) this.transtypeByVal$v = v; else p[0] = v; }
  get transtypeByVal$(): Arr<boolean> { return (this.transtypeByVal$p ??= fieldBox(this.transtypeByVal$v, "bool")); }
  /** current input tuple */
  sortslot: TupleTableSlot = null;
  /** used for multi-column DISTINCT */
  uniqslot: TupleTableSlot = null;
  /** descriptor of input tuples */
  sortdesc: TupleDescData = null;
  /** used for single-column DISTINCT */
  lastdatum: Datum = 0;
  /** used for single-column DISTINCT */
  lastisnull: boolean = false;
  /** got a last value for DISTINCT check */
  haslast: boolean = false;
  /** sort objects, if DISTINCT or ORDER BY */
  sortstates: Arr<Tuplesortstate> = null;
  transfn_fcinfo: FunctionCallInfoBaseData = null;
  serialfn_fcinfo: FunctionCallInfoBaseData = null;
  deserialfn_fcinfo: FunctionCallInfoBaseData = null;
  $copy(s: any): void { this.aggref = s.aggref; this.aggshared = s.aggshared; this.aggsortrequired = s.aggsortrequired; this.numInputs = s.numInputs; this.numTransInputs = s.numTransInputs; this.transfn_oid = s.transfn_oid; this.serialfn_oid = s.serialfn_oid; this.deserialfn_oid = s.deserialfn_oid; this.aggtranstype = s.aggtranstype; this.transfn.$set(s.transfn); this.serialfn.$set(s.serialfn); this.deserialfn.$set(s.deserialfn); this.aggCollation = s.aggCollation; this.numSortCols = s.numSortCols; this.numDistinctCols = s.numDistinctCols; this.sortColIdx = s.sortColIdx; this.sortOperators = s.sortOperators; this.sortCollations = s.sortCollations; this.sortNullsFirst = s.sortNullsFirst; this.equalfnOne.$set(s.equalfnOne); this.equalfnMulti = s.equalfnMulti; this.initValue = s.initValue; this.initValueIsNull = s.initValueIsNull; this.inputtypeLen = s.inputtypeLen; this.transtypeLen = s.transtypeLen; this.inputtypeByVal = s.inputtypeByVal; this.transtypeByVal = s.transtypeByVal; this.sortslot = s.sortslot; this.uniqslot = s.uniqslot; this.sortdesc = s.sortdesc; this.lastdatum = s.lastdatum; this.lastisnull = s.lastisnull; this.haslast = s.haslast; this.sortstates = s.sortstates; this.transfn_fcinfo = s.transfn_fcinfo; this.serialfn_fcinfo = s.serialfn_fcinfo; this.deserialfn_fcinfo = s.deserialfn_fcinfo; }
  $clear(): void { this.aggref = null; this.aggshared = false; this.aggsortrequired = false; this.numInputs = 0; this.numTransInputs = 0; this.transfn_oid = 0; this.serialfn_oid = 0; this.deserialfn_oid = 0; this.aggtranstype = 0; this.transfn.$zero(); this.serialfn.$zero(); this.deserialfn.$zero(); this.aggCollation = 0; this.numSortCols = 0; this.numDistinctCols = 0; this.sortColIdx = null; this.sortOperators = null; this.sortCollations = null; this.sortNullsFirst = null; this.equalfnOne.$zero(); this.equalfnMulti = null; this.initValue = 0; this.initValueIsNull = false; this.inputtypeLen = 0; this.transtypeLen = 0; this.inputtypeByVal = false; this.transtypeByVal = false; this.sortslot = null; this.uniqslot = null; this.sortdesc = null; this.lastdatum = 0; this.lastisnull = false; this.haslast = false; this.sortstates = null; this.transfn_fcinfo = null; this.serialfn_fcinfo = null; this.deserialfn_fcinfo = null; }
  static at(p: AggStatePerTransData, i: number): AggStatePerTransData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 376;
  static $layout: Layout = [["aggref", 0, "ptr", 0], ["aggshared", 8, "bool", 0], ["aggsortrequired", 9, "bool", 0], ["numInputs", 12, "i32", 0], ["numTransInputs", 16, "i32", 0], ["transfn_oid", 20, "u32", 0], ["serialfn_oid", 24, "u32", 0], ["deserialfn_oid", 28, "u32", 0], ["aggtranstype", 32, "u32", 0], ["transfn", 40, "obj", 0, () => FmgrInfo], ["serialfn", 88, "obj", 0, () => FmgrInfo], ["deserialfn", 136, "obj", 0, () => FmgrInfo], ["aggCollation", 184, "u32", 0], ["numSortCols", 188, "i32", 0], ["numDistinctCols", 192, "i32", 0], ["sortColIdx", 200, "ptr", 0], ["sortOperators", 208, "ptr", 0], ["sortCollations", 216, "ptr", 0], ["sortNullsFirst", 224, "ptr", 0], ["equalfnOne", 232, "obj", 0, () => FmgrInfo], ["equalfnMulti", 280, "ptr", 0], ["initValue", 288, "datum", 0], ["initValueIsNull", 296, "bool", 0], ["inputtypeLen", 298, "i16", 0], ["transtypeLen", 300, "i16", 0], ["inputtypeByVal", 302, "bool", 0], ["transtypeByVal", 303, "bool", 0], ["sortslot", 304, "ptr", 0], ["uniqslot", 312, "ptr", 0], ["sortdesc", 320, "ptr", 0], ["lastdatum", 328, "datum", 0], ["lastisnull", 336, "bool", 0], ["haslast", 337, "bool", 0], ["sortstates", 344, "ptr", 0], ["transfn_fcinfo", 352, "ptr", 0], ["serialfn_fcinfo", 360, "ptr", 0], ["deserialfn_fcinfo", 368, "ptr", 0]];
}

/**
 * AggStatePerAggData - per-aggregate information
 *
 * This contains the information needed to call the final function, to produce
 * a final aggregate result from the state value. If there are multiple
 * identical Aggrefs in the query, they can all share the same per-agg data.
 *
 * These values are set up during ExecInitAgg() and do not change thereafter.
 */
export class AggStatePerAggData extends Struct {
  aggref: Aggref = null;
  transno: number = 0;
  finalfn_oid: Oid = 0;
  finalfn: FmgrInfo = new FmgrInfo();
  numFinalArgs: number = 0;
  aggdirectargs: List = null;
  resulttypeLen$v: number = 0;
  resulttypeLen$p: Arr<number> = null;
  get resulttypeLen(): number { const p = this.resulttypeLen$p; return p === null ? this.resulttypeLen$v : p[0]; }
  set resulttypeLen(v: number) { const p = this.resulttypeLen$p; if (p === null) this.resulttypeLen$v = v; else p[0] = v; }
  get resulttypeLen$(): Arr<number> { return (this.resulttypeLen$p ??= fieldBox(this.resulttypeLen$v, "i16")); }
  resulttypeByVal$v: boolean = false;
  resulttypeByVal$p: Arr<boolean> = null;
  get resulttypeByVal(): boolean { const p = this.resulttypeByVal$p; return p === null ? this.resulttypeByVal$v : p[0]; }
  set resulttypeByVal(v: boolean) { const p = this.resulttypeByVal$p; if (p === null) this.resulttypeByVal$v = v; else p[0] = v; }
  get resulttypeByVal$(): Arr<boolean> { return (this.resulttypeByVal$p ??= fieldBox(this.resulttypeByVal$v, "bool")); }
  shareable: boolean = false;
  $copy(s: any): void { this.aggref = s.aggref; this.transno = s.transno; this.finalfn_oid = s.finalfn_oid; this.finalfn.$set(s.finalfn); this.numFinalArgs = s.numFinalArgs; this.aggdirectargs = s.aggdirectargs; this.resulttypeLen = s.resulttypeLen; this.resulttypeByVal = s.resulttypeByVal; this.shareable = s.shareable; }
  $clear(): void { this.aggref = null; this.transno = 0; this.finalfn_oid = 0; this.finalfn.$zero(); this.numFinalArgs = 0; this.aggdirectargs = null; this.resulttypeLen = 0; this.resulttypeByVal = false; this.shareable = false; }
  static at(p: AggStatePerAggData, i: number): AggStatePerAggData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["aggref", 0, "ptr", 0], ["transno", 8, "i32", 0], ["finalfn_oid", 12, "u32", 0], ["finalfn", 16, "obj", 0, () => FmgrInfo], ["numFinalArgs", 64, "i32", 0], ["aggdirectargs", 72, "ptr", 0], ["resulttypeLen", 80, "i16", 0], ["resulttypeByVal", 82, "bool", 0], ["shareable", 83, "bool", 0]];
}

/**
 * AggStatePerGroupData - per-aggregate-per-group working state
 *
 * These values are working state that is initialized at the start of
 * an input tuple group and updated for each input tuple.
 *
 * In AGG_PLAIN and AGG_SORTED modes, we have a single array of these
 * structs (pointed to by aggstate->pergroup); we re-use the array for
 * each input group, if it's AGG_SORTED mode.  In AGG_HASHED mode, the
 * hash table contains an array of these structs for each tuple group.
 *
 * Logically, the sortstate field belongs in this struct, but we do not
 * keep it here for space reasons: we don't support DISTINCT aggregates
 * in AGG_HASHED mode, so there's no reason to use up a pointer field
 * in every entry of the hashtable.
 */
export class AggStatePerGroupData extends Struct {
  /** current transition value */
  transValue: Datum = 0;
  transValueIsNull: boolean = false;
  /** true if transValue not set yet */
  noTransValue: boolean = false;
  $copy(s: any): void { this.transValue = s.transValue; this.transValueIsNull = s.transValueIsNull; this.noTransValue = s.noTransValue; }
  $clear(): void { this.transValue = 0; this.transValueIsNull = false; this.noTransValue = false; }
  static at(p: AggStatePerGroupData, i: number): AggStatePerGroupData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["transValue", 0, "datum", 0], ["transValueIsNull", 8, "bool", 0], ["noTransValue", 9, "bool", 0]];
}

/**
 * AggStatePerPhaseData - per-grouping-set-phase state
 *
 * Grouping sets are divided into "phases", where a single phase can be
 * processed in one pass over the input. If there is more than one phase, then
 * at the end of input from the current phase, state is reset and another pass
 * taken over the data which has been re-sorted in the mean time.
 *
 * Accordingly, each phase specifies a list of grouping sets and group clause
 * information, plus each phase after the first also has a sort order.
 */
export class AggStatePerPhaseData extends Struct {
  /** strategy for this phase */
  aggstrategy: AggStrategy = 0;
  /** number of grouping sets (or 0) */
  numsets: number = 0;
  /** lengths of grouping sets */
  gset_lengths: Arr<number> = null;
  /** column groupings for rollup */
  grouped_cols: Arr<Bitmapset> = null;
  eqfunctions: Arr<ExprState> = null;
  /** Agg node for phase data */
  aggnode: Agg = null;
  /** Sort node for input ordering for phase */
  sortnode: Sort = null;
  /** evaluation of transition functions */
  evaltrans: ExprState = null;
  evaltrans_cache: Arr<Arr<ExprState>> = newArrays(2, () => newArray(2, null));
  $copy(s: any): void { this.aggstrategy = s.aggstrategy; this.numsets = s.numsets; this.gset_lengths = s.gset_lengths; this.grouped_cols = s.grouped_cols; this.eqfunctions = s.eqfunctions; this.aggnode = s.aggnode; this.sortnode = s.sortnode; this.evaltrans = s.evaltrans; copyNested(this.evaltrans_cache, s.evaltrans_cache); }
  $clear(): void { this.aggstrategy = 0; this.numsets = 0; this.gset_lengths = null; this.grouped_cols = null; this.eqfunctions = null; this.aggnode = null; this.sortnode = null; this.evaltrans = null; zeroArr(this.evaltrans_cache, "arr", 2, null); }
  static at(p: AggStatePerPhaseData, i: number): AggStatePerPhaseData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["aggstrategy", 0, "e32", 0], ["numsets", 4, "i32", 0], ["gset_lengths", 8, "ptr", 0], ["grouped_cols", 16, "ptr", 0], ["eqfunctions", 24, "ptr", 0], ["aggnode", 32, "ptr", 0], ["sortnode", 40, "ptr", 0], ["evaltrans", 48, "ptr", 0], ["evaltrans_cache", 56, "arr[]", 2, () => [[2,2], "ptr"]]];
}

/**
 * AggStatePerHashData - per-hashtable state
 *
 * When doing grouping sets with hashing, we have one of these for each
 * grouping set. (When doing hashing without grouping sets, we have just one of
 * them.)
 */
export class AggStatePerHashData extends Struct {
  /** hash table with one entry per group */
  hashtable: TupleHashTableData = null;
  /** for iterating through hash table */
  hashiter: tuplehash_iterator = new tuplehash_iterator();
  /** slot for loading hash table */
  hashslot: TupleTableSlot = null;
  /** per-grouping-field hash fns */
  hashfunctions$v: FmgrInfo = null;
  hashfunctions$p: Arr<FmgrInfo> = null;
  get hashfunctions(): FmgrInfo { const p = this.hashfunctions$p; return p === null ? this.hashfunctions$v : p[0]; }
  set hashfunctions(v: FmgrInfo) { const p = this.hashfunctions$p; if (p === null) this.hashfunctions$v = v; else p[0] = v; }
  get hashfunctions$(): Arr<FmgrInfo> { return (this.hashfunctions$p ??= fieldBox(this.hashfunctions$v, "ptr")); }
  /** per-grouping-field equality fns */
  eqfuncoids$v: Arr<Oid> = null;
  eqfuncoids$p: Arr<Arr<Oid>> = null;
  get eqfuncoids(): Arr<Oid> { const p = this.eqfuncoids$p; return p === null ? this.eqfuncoids$v : p[0]; }
  set eqfuncoids(v: Arr<Oid>) { const p = this.eqfuncoids$p; if (p === null) this.eqfuncoids$v = v; else p[0] = v; }
  get eqfuncoids$(): Arr<Arr<Oid>> { return (this.eqfuncoids$p ??= fieldBox(this.eqfuncoids$v, "ptr")); }
  /** number of hash key columns */
  numCols: number = 0;
  /** number of columns in hash table */
  numhashGrpCols: number = 0;
  /** largest col required for hashing */
  largestGrpColIdx: number = 0;
  /** hash col indices in input slot */
  hashGrpColIdxInput: Arr<AttrNumber> = null;
  /** indices in hash table tuples */
  hashGrpColIdxHash: Arr<AttrNumber> = null;
  /** original Agg node, for numGroups etc. */
  aggnode: Agg = null;
  $copy(s: any): void { this.hashtable = s.hashtable; this.hashiter.$set(s.hashiter); this.hashslot = s.hashslot; this.hashfunctions = s.hashfunctions; this.eqfuncoids = s.eqfuncoids; this.numCols = s.numCols; this.numhashGrpCols = s.numhashGrpCols; this.largestGrpColIdx = s.largestGrpColIdx; this.hashGrpColIdxInput = s.hashGrpColIdxInput; this.hashGrpColIdxHash = s.hashGrpColIdxHash; this.aggnode = s.aggnode; }
  $clear(): void { this.hashtable = null; this.hashiter.$zero(); this.hashslot = null; this.hashfunctions = null; this.eqfuncoids = null; this.numCols = 0; this.numhashGrpCols = 0; this.largestGrpColIdx = 0; this.hashGrpColIdxInput = null; this.hashGrpColIdxHash = null; this.aggnode = null; }
  static at(p: AggStatePerHashData, i: number): AggStatePerHashData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["hashtable", 0, "ptr", 0], ["hashiter", 8, "obj", 0, () => tuplehash_iterator], ["hashslot", 24, "ptr", 0], ["hashfunctions", 32, "ptr", 0], ["eqfuncoids", 40, "ptr", 0], ["numCols", 48, "i32", 0], ["numhashGrpCols", 52, "i32", 0], ["largestGrpColIdx", 56, "i32", 0], ["hashGrpColIdxInput", 64, "ptr", 0], ["hashGrpColIdxHash", 72, "ptr", 0], ["aggnode", 80, "ptr", 0]];
}
