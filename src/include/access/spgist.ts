import { Arr, Datum, Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { ScanKeyData } from './skey.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Oid } from '../postgres_ext.ts';

export const SPGIST_PICKSPLIT_PROC = 3;
export const SPGIST_CHOOSE_PROC = 2;
export const SPGIST_COMPRESS_PROC = 6;
export const SPGIST_INNER_CONSISTENT_PROC = 4;
export const SPGIST_LEAF_CONSISTENT_PROC = 5;
export const SPGISTNProc = 7;
export const SPGIST_OPTIONS_PROC = 7;
export const SPGIST_CONFIG_PROC = 1;
export const spgMatchNode: number = 1;
export const spgAddNode: number = 2;
export const spgSplitTuple: number = 3;
export type spgChooseResultType = number;

/** Argument structs for spg_config method */
export class spgConfigIn extends Struct {
  /** Data type to be indexed */
  attType: Oid = 0;
  $copy(s: any): void { this.attType = s.attType; }
  $clear(): void { this.attType = 0; }
  static at(p: spgConfigIn, i: number): spgConfigIn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["attType", 0, "u32", 0]];
}

export class spgConfigOut extends Struct {
  /** Data type of inner-tuple prefixes */
  prefixType: Oid = 0;
  /** Data type of inner-tuple node labels */
  labelType: Oid = 0;
  /** Data type of leaf-tuple values */
  leafType: Oid = 0;
  /** Opclass can reconstruct original data */
  canReturnData: boolean = false;
  /** Opclass can cope with values > 1 page */
  longValuesOK: boolean = false;
  $copy(s: any): void { this.prefixType = s.prefixType; this.labelType = s.labelType; this.leafType = s.leafType; this.canReturnData = s.canReturnData; this.longValuesOK = s.longValuesOK; }
  $clear(): void { this.prefixType = 0; this.labelType = 0; this.leafType = 0; this.canReturnData = false; this.longValuesOK = false; }
  static at(p: spgConfigOut, i: number): spgConfigOut { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["prefixType", 0, "u32", 0], ["labelType", 4, "u32", 0], ["leafType", 8, "u32", 0], ["canReturnData", 12, "bool", 0], ["longValuesOK", 13, "bool", 0]];
}

/** Argument structs for spg_choose method */
export class spgChooseIn extends Struct {
  /** original datum to be indexed */
  datum: Datum = 0;
  /** current datum to be stored at leaf */
  leafDatum: Datum = 0;
  /** current level (counting from zero) */
  level: number = 0;
  /** tuple is marked all-the-same? */
  allTheSame: boolean = false;
  /** tuple has a prefix? */
  hasPrefix: boolean = false;
  /** if so, the prefix value */
  prefixDatum: Datum = 0;
  /** number of nodes in the inner tuple */
  nNodes: number = 0;
  /** node label values (NULL if none) */
  nodeLabels: Arr<Datum> = null;
  $copy(s: any): void { this.datum = s.datum; this.leafDatum = s.leafDatum; this.level = s.level; this.allTheSame = s.allTheSame; this.hasPrefix = s.hasPrefix; this.prefixDatum = s.prefixDatum; this.nNodes = s.nNodes; this.nodeLabels = s.nodeLabels; }
  $clear(): void { this.datum = 0; this.leafDatum = 0; this.level = 0; this.allTheSame = false; this.hasPrefix = false; this.prefixDatum = 0; this.nNodes = 0; this.nodeLabels = null; }
  static at(p: spgChooseIn, i: number): spgChooseIn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["datum", 0, "datum", 0], ["leafDatum", 8, "datum", 0], ["level", 16, "i32", 0], ["allTheSame", 20, "bool", 0], ["hasPrefix", 21, "bool", 0], ["prefixDatum", 24, "datum", 0], ["nNodes", 32, "i32", 0], ["nodeLabels", 40, "ptr", 0]];
}

export class spgChooseOut extends Struct {
  /** action code, see above */
  resultType: spgChooseResultType = 0;
  result: spgChooseOut_result = new spgChooseOut_result();
  $copy(s: any): void { this.resultType = s.resultType; this.result.$set(s.result); }
  $clear(): void { this.resultType = 0; this.result.$zero(); }
  static at(p: spgChooseOut, i: number): spgChooseOut { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["resultType", 0, "e32", 0], ["result", 8, "obj", 0, () => spgChooseOut_result]];
}

export class spgChooseOut_result extends Struct {
  $matchNode: spgChooseOut_result_matchNode = undefined;
  get matchNode(): spgChooseOut_result_matchNode { return (this.$matchNode ??= new spgChooseOut_result_matchNode()); }
  set matchNode(v: spgChooseOut_result_matchNode) { this.matchNode.$set(v); }
  $addNode: spgChooseOut_result_addNode = undefined;
  get addNode(): spgChooseOut_result_addNode { return (this.$addNode ??= new spgChooseOut_result_addNode()); }
  set addNode(v: spgChooseOut_result_addNode) { this.addNode.$set(v); }
  $splitTuple: spgChooseOut_result_splitTuple = undefined;
  get splitTuple(): spgChooseOut_result_splitTuple { return (this.$splitTuple ??= new spgChooseOut_result_splitTuple()); }
  set splitTuple(v: spgChooseOut_result_splitTuple) { this.splitTuple.$set(v); }
  $copy(s: any): void { if (s.$matchNode !== undefined) this.matchNode.$set(s.$matchNode); if (s.$addNode !== undefined) this.addNode.$set(s.$addNode); if (s.$splitTuple !== undefined) this.splitTuple.$set(s.$splitTuple); }
  $clear(): void { this.$matchNode = undefined; this.$addNode = undefined; this.$splitTuple = undefined; }
  static at(p: spgChooseOut_result, i: number): spgChooseOut_result { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["matchNode", 0, "lazy", 0], ["addNode", 0, "lazy", 0], ["splitTuple", 0, "lazy", 0]];
}

export class spgChooseOut_result_matchNode extends Struct {
  /** descend to this node (index from 0) */
  nodeN: number = 0;
  /** increment level by this much */
  levelAdd: number = 0;
  /** new leaf datum */
  restDatum: Datum = 0;
  $copy(s: any): void { this.nodeN = s.nodeN; this.levelAdd = s.levelAdd; this.restDatum = s.restDatum; }
  $clear(): void { this.nodeN = 0; this.levelAdd = 0; this.restDatum = 0; }
  static at(p: spgChooseOut_result_matchNode, i: number): spgChooseOut_result_matchNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["nodeN", 0, "i32", 0], ["levelAdd", 4, "i32", 0], ["restDatum", 8, "datum", 0]];
}

export class spgChooseOut_result_addNode extends Struct {
  /** new node's label */
  nodeLabel: Datum = 0;
  /** where to insert it (index from 0) */
  nodeN: number = 0;
  $copy(s: any): void { this.nodeLabel = s.nodeLabel; this.nodeN = s.nodeN; }
  $clear(): void { this.nodeLabel = 0; this.nodeN = 0; }
  static at(p: spgChooseOut_result_addNode, i: number): spgChooseOut_result_addNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["nodeLabel", 0, "datum", 0], ["nodeN", 8, "i32", 0]];
}

export class spgChooseOut_result_splitTuple extends Struct {
  /** tuple should have a prefix? */
  prefixHasPrefix: boolean = false;
  /** if so, its value */
  prefixPrefixDatum: Datum = 0;
  /** number of nodes */
  prefixNNodes: number = 0;
  prefixNodeLabels: Arr<Datum> = null;
  /** which node gets child tuple */
  childNodeN: number = 0;
  /** tuple should have a prefix? */
  postfixHasPrefix: boolean = false;
  /** if so, its value */
  postfixPrefixDatum: Datum = 0;
  $copy(s: any): void { this.prefixHasPrefix = s.prefixHasPrefix; this.prefixPrefixDatum = s.prefixPrefixDatum; this.prefixNNodes = s.prefixNNodes; this.prefixNodeLabels = s.prefixNodeLabels; this.childNodeN = s.childNodeN; this.postfixHasPrefix = s.postfixHasPrefix; this.postfixPrefixDatum = s.postfixPrefixDatum; }
  $clear(): void { this.prefixHasPrefix = false; this.prefixPrefixDatum = 0; this.prefixNNodes = 0; this.prefixNodeLabels = null; this.childNodeN = 0; this.postfixHasPrefix = false; this.postfixPrefixDatum = 0; }
  static at(p: spgChooseOut_result_splitTuple, i: number): spgChooseOut_result_splitTuple { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["prefixHasPrefix", 0, "bool", 0], ["prefixPrefixDatum", 8, "datum", 0], ["prefixNNodes", 16, "i32", 0], ["prefixNodeLabels", 24, "ptr", 0], ["childNodeN", 32, "i32", 0], ["postfixHasPrefix", 36, "bool", 0], ["postfixPrefixDatum", 40, "datum", 0]];
}

/** Argument structs for spg_picksplit method */
export class spgPickSplitIn extends Struct {
  /** number of leaf tuples */
  nTuples: number = 0;
  /** their datums (array of length nTuples) */
  datums: Arr<Datum> = null;
  /** current level (counting from zero) */
  level: number = 0;
  $copy(s: any): void { this.nTuples = s.nTuples; this.datums = s.datums; this.level = s.level; }
  $clear(): void { this.nTuples = 0; this.datums = null; this.level = 0; }
  static at(p: spgPickSplitIn, i: number): spgPickSplitIn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["nTuples", 0, "i32", 0], ["datums", 8, "ptr", 0], ["level", 16, "i32", 0]];
}

export class spgPickSplitOut extends Struct {
  /** new inner tuple should have a prefix? */
  hasPrefix: boolean = false;
  /** if so, its value */
  prefixDatum: Datum = 0;
  /** number of nodes for new inner tuple */
  nNodes: number = 0;
  /** their labels (or NULL for no labels) */
  nodeLabels: Arr<Datum> = null;
  /** node index for each leaf tuple */
  mapTuplesToNodes: Arr<number> = null;
  /** datum to store in each new leaf tuple */
  leafTupleDatums: Arr<Datum> = null;
  $copy(s: any): void { this.hasPrefix = s.hasPrefix; this.prefixDatum = s.prefixDatum; this.nNodes = s.nNodes; this.nodeLabels = s.nodeLabels; this.mapTuplesToNodes = s.mapTuplesToNodes; this.leafTupleDatums = s.leafTupleDatums; }
  $clear(): void { this.hasPrefix = false; this.prefixDatum = 0; this.nNodes = 0; this.nodeLabels = null; this.mapTuplesToNodes = null; this.leafTupleDatums = null; }
  static at(p: spgPickSplitOut, i: number): spgPickSplitOut { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["hasPrefix", 0, "bool", 0], ["prefixDatum", 8, "datum", 0], ["nNodes", 16, "i32", 0], ["nodeLabels", 24, "ptr", 0], ["mapTuplesToNodes", 32, "ptr", 0], ["leafTupleDatums", 40, "ptr", 0]];
}

/** Argument structs for spg_inner_consistent method */
export class spgInnerConsistentIn extends Struct {
  /** array of operators and comparison values */
  scankeys: ScanKeyData = null;
  orderbys: ScanKeyData = null;
  /** length of scankeys array */
  nkeys: number = 0;
  /** length of orderbys array */
  norderbys: number = 0;
  /** value reconstructed at parent */
  reconstructedValue: Datum = 0;
  /** opclass-specific traverse value */
  traversalValue: any = null;
  /** put new traverse values here */
  traversalMemoryContext: MemoryContextData = null;
  /** current level (counting from zero) */
  level: number = 0;
  /** original data must be returned? */
  returnData: boolean = false;
  /** tuple is marked all-the-same? */
  allTheSame: boolean = false;
  /** tuple has a prefix? */
  hasPrefix: boolean = false;
  /** if so, the prefix value */
  prefixDatum: Datum = 0;
  /** number of nodes in the inner tuple */
  nNodes: number = 0;
  /** node label values (NULL if none) */
  nodeLabels: Arr<Datum> = null;
  $copy(s: any): void { this.scankeys = s.scankeys; this.orderbys = s.orderbys; this.nkeys = s.nkeys; this.norderbys = s.norderbys; this.reconstructedValue = s.reconstructedValue; this.traversalValue = s.traversalValue; this.traversalMemoryContext = s.traversalMemoryContext; this.level = s.level; this.returnData = s.returnData; this.allTheSame = s.allTheSame; this.hasPrefix = s.hasPrefix; this.prefixDatum = s.prefixDatum; this.nNodes = s.nNodes; this.nodeLabels = s.nodeLabels; }
  $clear(): void { this.scankeys = null; this.orderbys = null; this.nkeys = 0; this.norderbys = 0; this.reconstructedValue = 0; this.traversalValue = null; this.traversalMemoryContext = null; this.level = 0; this.returnData = false; this.allTheSame = false; this.hasPrefix = false; this.prefixDatum = 0; this.nNodes = 0; this.nodeLabels = null; }
  static at(p: spgInnerConsistentIn, i: number): spgInnerConsistentIn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["scankeys", 0, "ptr", 0], ["orderbys", 8, "ptr", 0], ["nkeys", 16, "i32", 0], ["norderbys", 20, "i32", 0], ["reconstructedValue", 24, "datum", 0], ["traversalValue", 32, "ptr", 0], ["traversalMemoryContext", 40, "ptr", 0], ["level", 48, "i32", 0], ["returnData", 52, "bool", 0], ["allTheSame", 53, "bool", 0], ["hasPrefix", 54, "bool", 0], ["prefixDatum", 56, "datum", 0], ["nNodes", 64, "i32", 0], ["nodeLabels", 72, "ptr", 0]];
}

export class spgInnerConsistentOut extends Struct {
  /** number of child nodes to be visited */
  nNodes: number = 0;
  /** their indexes in the node array */
  nodeNumbers: Arr<number> = null;
  /** increment level by this much for each */
  levelAdds: Arr<number> = null;
  /** associated reconstructed values */
  reconstructedValues: Arr<Datum> = null;
  /** opclass-specific traverse values */
  traversalValues: Arr<any> = null;
  /** associated distances */
  distances: Arr<Arr<number>> = null;
  $copy(s: any): void { this.nNodes = s.nNodes; this.nodeNumbers = s.nodeNumbers; this.levelAdds = s.levelAdds; this.reconstructedValues = s.reconstructedValues; this.traversalValues = s.traversalValues; this.distances = s.distances; }
  $clear(): void { this.nNodes = 0; this.nodeNumbers = null; this.levelAdds = null; this.reconstructedValues = null; this.traversalValues = null; this.distances = null; }
  static at(p: spgInnerConsistentOut, i: number): spgInnerConsistentOut { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["nNodes", 0, "i32", 0], ["nodeNumbers", 8, "ptr", 0], ["levelAdds", 16, "ptr", 0], ["reconstructedValues", 24, "ptr", 0], ["traversalValues", 32, "ptr", 0], ["distances", 40, "ptr", 0]];
}

/** Argument structs for spg_leaf_consistent method */
export class spgLeafConsistentIn extends Struct {
  /** array of operators and comparison values */
  scankeys: ScanKeyData = null;
  orderbys: ScanKeyData = null;
  /** length of scankeys array */
  nkeys: number = 0;
  /** length of orderbys array */
  norderbys: number = 0;
  /** value reconstructed at parent */
  reconstructedValue: Datum = 0;
  /** opclass-specific traverse value */
  traversalValue: any = null;
  /** current level (counting from zero) */
  level: number = 0;
  /** original data must be returned? */
  returnData: boolean = false;
  /** datum in leaf tuple */
  leafDatum: Datum = 0;
  $copy(s: any): void { this.scankeys = s.scankeys; this.orderbys = s.orderbys; this.nkeys = s.nkeys; this.norderbys = s.norderbys; this.reconstructedValue = s.reconstructedValue; this.traversalValue = s.traversalValue; this.level = s.level; this.returnData = s.returnData; this.leafDatum = s.leafDatum; }
  $clear(): void { this.scankeys = null; this.orderbys = null; this.nkeys = 0; this.norderbys = 0; this.reconstructedValue = 0; this.traversalValue = null; this.level = 0; this.returnData = false; this.leafDatum = 0; }
  static at(p: spgLeafConsistentIn, i: number): spgLeafConsistentIn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["scankeys", 0, "ptr", 0], ["orderbys", 8, "ptr", 0], ["nkeys", 16, "i32", 0], ["norderbys", 20, "i32", 0], ["reconstructedValue", 24, "datum", 0], ["traversalValue", 32, "ptr", 0], ["level", 40, "i32", 0], ["returnData", 44, "bool", 0], ["leafDatum", 48, "datum", 0]];
}

export class spgLeafConsistentOut extends Struct {
  /** reconstructed original data, if any */
  leafValue: Datum = 0;
  /** set true if operator must be rechecked */
  recheck$v: boolean = false;
  recheck$p: Arr<boolean> = null;
  get recheck(): boolean { const p = this.recheck$p; return p === null ? this.recheck$v : p[0]; }
  set recheck(v: boolean) { const p = this.recheck$p; if (p === null) this.recheck$v = v; else p[0] = v; }
  get recheck$(): Arr<boolean> { return (this.recheck$p ??= fieldBox(this.recheck$v, "bool")); }
  /** set true if distances must be rechecked */
  recheckDistances: boolean = false;
  /** associated distances */
  distances: Arr<number> = null;
  $copy(s: any): void { this.leafValue = s.leafValue; this.recheck = s.recheck; this.recheckDistances = s.recheckDistances; this.distances = s.distances; }
  $clear(): void { this.leafValue = 0; this.recheck = false; this.recheckDistances = false; this.distances = null; }
  static at(p: spgLeafConsistentOut, i: number): spgLeafConsistentOut { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["leafValue", 0, "datum", 0], ["recheck", 8, "bool", 0], ["recheckDistances", 9, "bool", 0], ["distances", 16, "ptr", 0]];
}
