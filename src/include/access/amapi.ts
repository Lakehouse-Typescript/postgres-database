import { Arr, Datum, Layout, Ptr, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { TIDBitmap } from '../../backend/nodes/tidbitmap.ts';
import type { CompareType } from './cmptype.ts';
import type { IndexBuildResult, IndexBulkDeleteCallback, IndexBulkDeleteResult, IndexUniqueCheck, IndexVacuumInfo } from './genam.ts';
import type { IndexScanDescData } from './relscan.ts';
import type { ScanDirection } from './sdir.ts';
import type { ScanKeyData } from './skey.ts';
import type { StrategyNumber } from './stratnum.ts';
import type { IndexInfo } from '../nodes/execnodes.ts';
import type { Cost, NodeTag, Selectivity } from '../nodes/nodes.ts';
import type { IndexPath, PlannerInfo } from '../nodes/pathnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';
import type { ItemPointerData } from '../storage/itemptr.ts';
import type { RelationData } from '../utils/rel.ts';

/**
 * Properties for amproperty API.  This list covers properties known to the
 * core code, but an index AM can define its own properties, by matching the
 * string property name.
 */

export const AMPROP_UNKNOWN: number = 0;
export const AMPROP_ASC: number = 1;
export const AMPROP_DESC: number = 2;
export const AMPROP_NULLS_FIRST: number = 3;
export const AMPROP_NULLS_LAST: number = 4;
export const AMPROP_ORDERABLE: number = 5;
export const AMPROP_DISTANCE_ORDERABLE: number = 6;
export const AMPROP_RETURNABLE: number = 7;
export const AMPROP_SEARCH_ARRAY: number = 8;
export const AMPROP_SEARCH_NULLS: number = 9;
export const AMPROP_CLUSTERABLE: number = 10;
export const AMPROP_INDEX_SCAN: number = 11;
export const AMPROP_BITMAP_SCAN: number = 12;
export const AMPROP_BACKWARD_SCAN: number = 13;
export const AMPROP_CAN_ORDER: number = 14;
export const AMPROP_CAN_UNIQUE: number = 15;
export const AMPROP_CAN_MULTI_COL: number = 16;
export const AMPROP_CAN_EXCLUDE: number = 17;
export const AMPROP_CAN_INCLUDE: number = 18;
export type amcanreturn_function = (a0: RelationData, a1: number) => boolean;
export type amgettreeheight_function = (a0: RelationData) => number;
export type amproperty_function = (a0: Oid, a1: number, a2: IndexAMProperty, a3: Ptr, a4: Arr<boolean>, a5: Arr<boolean>) => boolean;
export type IndexAMProperty = number;
export type ambuildphasename_function = (a0: bigint) => Ptr;
export type amadjustmembers_function = (a0: Oid, a1: Oid, a2: List, a3: List) => void;
export type amgettuple_function = (a0: IndexScanDescData, a1: ScanDirection) => boolean;
export type ammarkpos_function = (a0: IndexScanDescData) => void;
export type amrestrpos_function = (a0: IndexScanDescData) => void;
export type amestimateparallelscan_function = (a0: RelationData, a1: number, a2: number) => number;
export type aminitparallelscan_function = (a0: any) => void;
export type amparallelrescan_function = (a0: IndexScanDescData) => void;
export type amtranslate_strategy_function = (a0: StrategyNumber, a1: Oid) => CompareType;
export type amtranslate_cmptype_function = (a0: CompareType, a1: Oid) => StrategyNumber;
export type ambuild_function = (a0: RelationData, a1: RelationData, a2: IndexInfo) => IndexBuildResult;
export type ambuildempty_function = (a0: RelationData) => void;
export type aminsert_function = (a0: RelationData, a1: Arr<Datum>, a2: Arr<boolean>, a3: ItemPointerData, a4: RelationData, a5: IndexUniqueCheck, a6: boolean, a7: IndexInfo) => boolean;
export type aminsertcleanup_function = (a0: RelationData, a1: IndexInfo) => void;
export type ambulkdelete_function = (a0: IndexVacuumInfo, a1: IndexBulkDeleteResult, a2: IndexBulkDeleteCallback, a3: any) => IndexBulkDeleteResult;
export type amvacuumcleanup_function = (a0: IndexVacuumInfo, a1: IndexBulkDeleteResult) => IndexBulkDeleteResult;
export type amcostestimate_function = (a0: PlannerInfo, a1: IndexPath, a2: number, a3: Arr<Cost>, a4: Arr<Cost>, a5: Arr<Selectivity>, a6: Arr<number>, a7: Arr<number>) => void;
export type amoptions_function = (a0: Datum, a1: boolean) => Ptr;
export type amvalidate_function = (a0: Oid) => boolean;
export type ambeginscan_function = (a0: RelationData, a1: number, a2: number) => IndexScanDescData;
export type amrescan_function = (a0: IndexScanDescData, a1: ScanKeyData, a2: number, a3: ScanKeyData, a4: number) => void;
export type amgetbitmap_function = (a0: IndexScanDescData, a1: TIDBitmap) => bigint;
export type amendscan_function = (a0: IndexScanDescData) => void;

/**
 * We use lists of this struct type to keep track of both operators and
 * support functions while building or adding to an opclass or opfamily.
 * amadjustmembers functions receive lists of these structs, and are allowed
 * to alter their "ref" fields.
 *
 * The "ref" fields define how the pg_amop or pg_amproc entry should depend
 * on the associated objects (that is, which dependency type to use, and
 * which opclass or opfamily it should depend on).
 *
 * If ref_is_hard is true, the entry will have a NORMAL dependency on the
 * operator or support func, and an INTERNAL dependency on the opclass or
 * opfamily.  This forces the opclass or opfamily to be dropped if the
 * operator or support func is dropped, and requires the CASCADE option
 * to do so.  Nor will ALTER OPERATOR FAMILY DROP be allowed.  This is
 * the right behavior for objects that are essential to an opclass.
 *
 * If ref_is_hard is false, the entry will have an AUTO dependency on the
 * operator or support func, and also an AUTO dependency on the opclass or
 * opfamily.  This allows ALTER OPERATOR FAMILY DROP, and causes that to
 * happen automatically if the operator or support func is dropped.  This
 * is the right behavior for inessential ("loose") objects.
 *
 * We also make dependencies on lefttype/righttype, of the same strength as
 * the dependency on the operator or support func, unless these dependencies
 * are redundant with the dependency on the operator or support func.
 */
export class OpFamilyMember extends Struct {
  /** is this an operator, or support func? */
  is_func: boolean = false;
  /** operator or support func's OID */
  object: Oid = 0;
  /** strategy or support func number */
  number: number = 0;
  /** lefttype */
  lefttype$v: Oid = 0;
  lefttype$p: Arr<Oid> = null;
  get lefttype(): Oid { const p = this.lefttype$p; return p === null ? this.lefttype$v : p[0]; }
  set lefttype(v: Oid) { const p = this.lefttype$p; if (p === null) this.lefttype$v = v; else p[0] = v; }
  get lefttype$(): Arr<Oid> { return (this.lefttype$p ??= fieldBox(this.lefttype$v, "u32")); }
  /** righttype */
  righttype$v: Oid = 0;
  righttype$p: Arr<Oid> = null;
  get righttype(): Oid { const p = this.righttype$p; return p === null ? this.righttype$v : p[0]; }
  set righttype(v: Oid) { const p = this.righttype$p; if (p === null) this.righttype$v = v; else p[0] = v; }
  get righttype$(): Arr<Oid> { return (this.righttype$p ??= fieldBox(this.righttype$v, "u32")); }
  /** ordering operator's sort opfamily, or 0 */
  sortfamily: Oid = 0;
  /** hard or soft dependency? */
  ref_is_hard: boolean = false;
  /** is dependency on opclass or opfamily? */
  ref_is_family: boolean = false;
  /** OID of opclass or opfamily */
  refobjid: Oid = 0;
  $copy(s: any): void { this.is_func = s.is_func; this.object = s.object; this.number = s.number; this.lefttype = s.lefttype; this.righttype = s.righttype; this.sortfamily = s.sortfamily; this.ref_is_hard = s.ref_is_hard; this.ref_is_family = s.ref_is_family; this.refobjid = s.refobjid; }
  $clear(): void { this.is_func = false; this.object = 0; this.number = 0; this.lefttype = 0; this.righttype = 0; this.sortfamily = 0; this.ref_is_hard = false; this.ref_is_family = false; this.refobjid = 0; }
  static at(p: OpFamilyMember, i: number): OpFamilyMember { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["is_func", 0, "bool", 0], ["object", 4, "u32", 0], ["number", 8, "i32", 0], ["lefttype", 12, "u32", 0], ["righttype", 16, "u32", 0], ["sortfamily", 20, "u32", 0], ["ref_is_hard", 24, "bool", 0], ["ref_is_family", 25, "bool", 0], ["refobjid", 28, "u32", 0]];
}

/**
 * API struct for an index AM.  Note we expect index AMs to allocate these
 * structs statically; the core code never copies nor frees them.
 */
export class IndexAmRoutine extends Struct {
  type: NodeTag = 0;
  amstrategies: number = 0;
  amsupport: number = 0;
  amoptsprocnum: number = 0;
  amcanorder: boolean = false;
  amcanorderbyop: boolean = false;
  amcanhash: boolean = false;
  amconsistentequality: boolean = false;
  amconsistentordering: boolean = false;
  amcanbackward: boolean = false;
  amcanunique: boolean = false;
  amcanmulticol: boolean = false;
  amoptionalkey: boolean = false;
  amsearcharray: boolean = false;
  amsearchnulls: boolean = false;
  amstorage: boolean = false;
  amclusterable: boolean = false;
  ampredlocks: boolean = false;
  amcanparallel: boolean = false;
  amcanbuildparallel: boolean = false;
  amcaninclude: boolean = false;
  amusemaintenanceworkmem: boolean = false;
  amsummarizing: boolean = false;
  amparallelvacuumoptions: number = 0;
  amkeytype: Oid = 0;
  ambuild: ambuild_function = null;
  ambuildempty: ambuildempty_function = null;
  aminsert: aminsert_function = null;
  /** can be NULL */
  aminsertcleanup: aminsertcleanup_function = null;
  ambulkdelete: ambulkdelete_function = null;
  amvacuumcleanup: amvacuumcleanup_function = null;
  /** can be NULL */
  amcanreturn: amcanreturn_function = null;
  amcostestimate: amcostestimate_function = null;
  /** can be NULL */
  amgettreeheight: amgettreeheight_function = null;
  amoptions: amoptions_function = null;
  /** can be NULL */
  amproperty: amproperty_function = null;
  /** can be NULL */
  ambuildphasename: ambuildphasename_function = null;
  amvalidate: amvalidate_function = null;
  /** can be NULL */
  amadjustmembers: amadjustmembers_function = null;
  ambeginscan: ambeginscan_function = null;
  amrescan: amrescan_function = null;
  /** can be NULL */
  amgettuple: amgettuple_function = null;
  /** can be NULL */
  amgetbitmap: amgetbitmap_function = null;
  amendscan: amendscan_function = null;
  /** can be NULL */
  ammarkpos: ammarkpos_function = null;
  /** can be NULL */
  amrestrpos: amrestrpos_function = null;
  /** can be NULL */
  amestimateparallelscan: amestimateparallelscan_function = null;
  /** can be NULL */
  aminitparallelscan: aminitparallelscan_function = null;
  /** can be NULL */
  amparallelrescan: amparallelrescan_function = null;
  /** can be NULL */
  amtranslatestrategy: amtranslate_strategy_function = null;
  /** can be NULL */
  amtranslatecmptype: amtranslate_cmptype_function = null;
  $copy(s: any): void { this.type = s.type; this.amstrategies = s.amstrategies; this.amsupport = s.amsupport; this.amoptsprocnum = s.amoptsprocnum; this.amcanorder = s.amcanorder; this.amcanorderbyop = s.amcanorderbyop; this.amcanhash = s.amcanhash; this.amconsistentequality = s.amconsistentequality; this.amconsistentordering = s.amconsistentordering; this.amcanbackward = s.amcanbackward; this.amcanunique = s.amcanunique; this.amcanmulticol = s.amcanmulticol; this.amoptionalkey = s.amoptionalkey; this.amsearcharray = s.amsearcharray; this.amsearchnulls = s.amsearchnulls; this.amstorage = s.amstorage; this.amclusterable = s.amclusterable; this.ampredlocks = s.ampredlocks; this.amcanparallel = s.amcanparallel; this.amcanbuildparallel = s.amcanbuildparallel; this.amcaninclude = s.amcaninclude; this.amusemaintenanceworkmem = s.amusemaintenanceworkmem; this.amsummarizing = s.amsummarizing; this.amparallelvacuumoptions = s.amparallelvacuumoptions; this.amkeytype = s.amkeytype; this.ambuild = s.ambuild; this.ambuildempty = s.ambuildempty; this.aminsert = s.aminsert; this.aminsertcleanup = s.aminsertcleanup; this.ambulkdelete = s.ambulkdelete; this.amvacuumcleanup = s.amvacuumcleanup; this.amcanreturn = s.amcanreturn; this.amcostestimate = s.amcostestimate; this.amgettreeheight = s.amgettreeheight; this.amoptions = s.amoptions; this.amproperty = s.amproperty; this.ambuildphasename = s.ambuildphasename; this.amvalidate = s.amvalidate; this.amadjustmembers = s.amadjustmembers; this.ambeginscan = s.ambeginscan; this.amrescan = s.amrescan; this.amgettuple = s.amgettuple; this.amgetbitmap = s.amgetbitmap; this.amendscan = s.amendscan; this.ammarkpos = s.ammarkpos; this.amrestrpos = s.amrestrpos; this.amestimateparallelscan = s.amestimateparallelscan; this.aminitparallelscan = s.aminitparallelscan; this.amparallelrescan = s.amparallelrescan; this.amtranslatestrategy = s.amtranslatestrategy; this.amtranslatecmptype = s.amtranslatecmptype; }
  $clear(): void { this.type = 0; this.amstrategies = 0; this.amsupport = 0; this.amoptsprocnum = 0; this.amcanorder = false; this.amcanorderbyop = false; this.amcanhash = false; this.amconsistentequality = false; this.amconsistentordering = false; this.amcanbackward = false; this.amcanunique = false; this.amcanmulticol = false; this.amoptionalkey = false; this.amsearcharray = false; this.amsearchnulls = false; this.amstorage = false; this.amclusterable = false; this.ampredlocks = false; this.amcanparallel = false; this.amcanbuildparallel = false; this.amcaninclude = false; this.amusemaintenanceworkmem = false; this.amsummarizing = false; this.amparallelvacuumoptions = 0; this.amkeytype = 0; this.ambuild = null; this.ambuildempty = null; this.aminsert = null; this.aminsertcleanup = null; this.ambulkdelete = null; this.amvacuumcleanup = null; this.amcanreturn = null; this.amcostestimate = null; this.amgettreeheight = null; this.amoptions = null; this.amproperty = null; this.ambuildphasename = null; this.amvalidate = null; this.amadjustmembers = null; this.ambeginscan = null; this.amrescan = null; this.amgettuple = null; this.amgetbitmap = null; this.amendscan = null; this.ammarkpos = null; this.amrestrpos = null; this.amestimateparallelscan = null; this.aminitparallelscan = null; this.amparallelrescan = null; this.amtranslatestrategy = null; this.amtranslatecmptype = null; }
  static at(p: IndexAmRoutine, i: number): IndexAmRoutine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 248;
  static $layout: Layout = [["type", 0, "e32", 0], ["amstrategies", 4, "u16", 0], ["amsupport", 6, "u16", 0], ["amoptsprocnum", 8, "u16", 0], ["amcanorder", 10, "bool", 0], ["amcanorderbyop", 11, "bool", 0], ["amcanhash", 12, "bool", 0], ["amconsistentequality", 13, "bool", 0], ["amconsistentordering", 14, "bool", 0], ["amcanbackward", 15, "bool", 0], ["amcanunique", 16, "bool", 0], ["amcanmulticol", 17, "bool", 0], ["amoptionalkey", 18, "bool", 0], ["amsearcharray", 19, "bool", 0], ["amsearchnulls", 20, "bool", 0], ["amstorage", 21, "bool", 0], ["amclusterable", 22, "bool", 0], ["ampredlocks", 23, "bool", 0], ["amcanparallel", 24, "bool", 0], ["amcanbuildparallel", 25, "bool", 0], ["amcaninclude", 26, "bool", 0], ["amusemaintenanceworkmem", 27, "bool", 0], ["amsummarizing", 28, "bool", 0], ["amparallelvacuumoptions", 29, "u8", 0], ["amkeytype", 32, "u32", 0], ["ambuild", 40, "ptr", 0], ["ambuildempty", 48, "ptr", 0], ["aminsert", 56, "ptr", 0], ["aminsertcleanup", 64, "ptr", 0], ["ambulkdelete", 72, "ptr", 0], ["amvacuumcleanup", 80, "ptr", 0], ["amcanreturn", 88, "ptr", 0], ["amcostestimate", 96, "ptr", 0], ["amgettreeheight", 104, "ptr", 0], ["amoptions", 112, "ptr", 0], ["amproperty", 120, "ptr", 0], ["ambuildphasename", 128, "ptr", 0], ["amvalidate", 136, "ptr", 0], ["amadjustmembers", 144, "ptr", 0], ["ambeginscan", 152, "ptr", 0], ["amrescan", 160, "ptr", 0], ["amgettuple", 168, "ptr", 0], ["amgetbitmap", 176, "ptr", 0], ["amendscan", 184, "ptr", 0], ["ammarkpos", 192, "ptr", 0], ["amrestrpos", 200, "ptr", 0], ["amestimateparallelscan", 208, "ptr", 0], ["aminitparallelscan", 216, "ptr", 0], ["amparallelrescan", 224, "ptr", 0], ["amtranslatestrategy", 232, "ptr", 0], ["amtranslatecmptype", 240, "ptr", 0]];
}
